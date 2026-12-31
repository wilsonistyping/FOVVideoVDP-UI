import { NextResponse } from "next/server";
import { BUILD_HEADER, BUILD_ID } from "@/lib/build";
import { VALID_DISPLAY_IDS } from "@/lib/presets";
import { reserveSlot, takeSiteRun, takeTry, type RateLimitRejection } from "@/lib/rateLimit";
import type { CompareStreamEvent } from "@/lib/types";

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
// Two images plus the form's own text.
const MAX_BODY_BYTES = 2 * MAX_UPLOAD_BYTES + 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/bmp",
  "image/tiff",
]);

// An upload holds one of the few running slots, so a stalled one has to end.
const UPLOAD_IDLE_TIMEOUT_MS = 15_000;
const UPLOAD_TIMEOUT_MS = 120_000;

const WORKER_WAKE_TIMEOUT_MS = 60_000;
const WORKER_RETRY_DELAY_MS = 500;

function sleepAbortable(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason ?? new DOMException("Aborted", "AbortError"));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    function onAbort() {
      clearTimeout(timer);
      reject(signal?.reason ?? new DOMException("Aborted", "AbortError"));
    }
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

// The hosted worker sleeps when idle and drops connections until it has booted, so
// a health check does the retrying. Resending the comparison itself could score it
// again and again, because a connection can also drop after the worker has it.
async function wakeWorker(
  workerUrl: string,
  signal?: AbortSignal,
  onStage?: (stage: "waking" | "scoring") => void,
): Promise<void> {
  const deadline = Date.now() + WORKER_WAKE_TIMEOUT_MS;

  for (;;) {
    try {
      const health = await fetch(`${workerUrl}/health`, { cache: "no-store", signal });
      await health.arrayBuffer();
      onStage?.("scoring");
      return;
    } catch (err) {
      if (signal?.aborted || Date.now() >= deadline) throw err;
      onStage?.("waking");
    }
    await sleepAbortable(WORKER_RETRY_DELAY_MS, signal);
  }
}

class BodyTooLargeError extends Error {}
class UploadTimeoutError extends Error {}

/** Parses the form, giving up once the body is too large, stalls or takes too long. */
async function readForm(request: Request): Promise<FormData> {
  if (Number(request.headers.get("content-length")) > MAX_BODY_BYTES) {
    throw new BodyTooLargeError();
  }
  // Content-Length can be missing, so count what arrives too.
  let received = 0;
  let failure: Error | undefined;
  let idleTimer: ReturnType<typeof setTimeout> | undefined;
  let totalTimer: ReturnType<typeof setTimeout> | undefined;
  const counted = request.body?.pipeThrough(
    new TransformStream<Uint8Array, Uint8Array>({
      start(controller) {
        const stop = () => {
          failure = new UploadTimeoutError();
          controller.error(failure);
        };
        idleTimer = setTimeout(stop, UPLOAD_IDLE_TIMEOUT_MS);
        totalTimer = setTimeout(stop, UPLOAD_TIMEOUT_MS);
      },
      transform(chunk, controller) {
        idleTimer?.refresh();
        received += chunk.byteLength;
        if (received > MAX_BODY_BYTES) {
          failure = new BodyTooLargeError();
          controller.error(failure);
        } else {
          controller.enqueue(chunk);
        }
      },
    }),
  );
  try {
    return await new Response(counted, {
      headers: { "Content-Type": request.headers.get("content-type") ?? "" },
    }).formData();
  } catch (err) {
    throw failure ?? err;
  } finally {
    clearTimeout(idleTimer);
    clearTimeout(totalTimer);
  }
}

function validateFile(entry: FormDataEntryValue | null, label: string): File {
  if (!(entry instanceof File) || entry.size === 0) {
    throw new Error(`${label} image is required.`);
  }
  if (entry.size > MAX_UPLOAD_BYTES) {
    throw new Error(`${label} exceeds the 20 MB upload limit.`);
  }
  if (entry.type && !ALLOWED_MIME_TYPES.has(entry.type)) {
    throw new Error(`${label} must be PNG, JPEG, WebP, BMP, or TIFF.`);
  }
  return entry;
}

export async function POST(request: Request) {
  const wantsStream =
    request.headers.get("accept")?.includes("application/x-ndjson") ?? false;

  // Only the page asks for a stream. A tab left open across a deploy can't read the
  // new response, so refuse before it spends a run and shows wrong numbers.
  if (wantsStream && (request.headers.get(BUILD_HEADER) ?? "") !== BUILD_ID) {
    return NextResponse.json(
      { error: "The app was updated. Reload the page to compare." },
      { status: 409 },
    );
  }

  // The Cloud Run path assumes the edge puts the visitor last. An extra
  // proxy can change that position. Railway supplies X-Real-IP instead.
  const visitorIp = process.env.K_SERVICE
    ? request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown"
    : request.headers.get("x-real-ip");

  const release = visitorIp ? reserveSlot(visitorIp) : () => {};
  if (!release) {
    return NextResponse.json(
      { error: "Too many comparisons are running. Try again in a minute." },
      { status: 429, headers: { "Retry-After": "60" } },
    );
  }

  // A streamed response outlives this function and releases the slot when it ends.
  let streaming = false;
  try {
    return await compare(request, visitorIp, wantsStream, () => {
      streaming = true;
      return release;
    });
  } finally {
    if (!streaming) release();
  }
}

function limitResponse(rejection: RateLimitRejection): Response {
  return NextResponse.json(
    { error: rejection.message },
    {
      status: 429,
      headers: { "Retry-After": String(rejection.retryAfterSeconds) },
    },
  );
}

async function compare(
  request: Request,
  visitorIp: string | null,
  wantsStream: boolean,
  holdSlot: () => () => void,
): Promise<Response> {
  const rejection = visitorIp ? takeTry(visitorIp) : null;
  if (rejection) return limitResponse(rejection);

  let incoming: FormData;
  try {
    incoming = await readForm(request);
  } catch (err) {
    if (err instanceof BodyTooLargeError) {
      return NextResponse.json(
        { error: "Each image must be 20 MB or smaller." },
        { status: 413 },
      );
    }
    if (err instanceof UploadTimeoutError) {
      return NextResponse.json(
        { error: "The upload took too long. Try again, or use smaller images." },
        { status: 408, headers: { Connection: "close" } },
      );
    }
    return NextResponse.json(
      { error: "Request must be multipart/form-data." },
      { status: 400 },
    );
  }

  let reference: File;
  let test: File;
  try {
    reference = validateFile(incoming.get("reference"), "Reference");
    test = validateFile(incoming.get("test"), "Test");
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Invalid image upload." },
      { status: 400 },
    );
  }

  const displayName = String(incoming.get("display_name") ?? "standard_4k");
  // The worker checks these and explains any value it refuses.
  const viewing = ["distance_m", "fit_screen", "gaze"].flatMap((name) => {
    const value = incoming.get(name);
    return typeof value === "string" ? [[name, value] as const] : [];
  });

  if (!VALID_DISPLAY_IDS.has(displayName)) {
    return NextResponse.json(
      { error: `Unsupported display preset '${displayName}'.` },
      { status: 400 },
    );
  }

  const workerUrl = (
    process.env.WORKER_URL ?? "http://127.0.0.1:8000"
  ).replace(/\/+$/, "");

  const headers: HeadersInit = {};
  if (process.env.WORKER_AUTH_TOKEN) {
    headers["X-Worker-Token"] = process.env.WORKER_AUTH_TOKEN;
  }

  function sendToWorker(): Promise<Response> {
    const outbound = new FormData();
    outbound.append("reference", reference, reference.name);
    outbound.append("test", test, test.name);
    outbound.append("display_name", displayName);
    for (const [name, value] of viewing) outbound.append(name, value);
    return fetch(`${workerUrl}/compare`, {
      method: "POST",
      body: outbound,
      headers,
      cache: "no-store",
      signal: request.signal,
    });
  }

  const siteRun = visitorIp ? takeSiteRun() : { refund: () => {} };
  if (!("refund" in siteRun)) return limitResponse(siteRun);
  const { refund } = siteRun;

  async function score(onStage?: (stage: "waking" | "scoring") => void) {
    try {
      await wakeWorker(workerUrl, request.signal, onStage);
    } catch (err) {
      refund();
      throw err;
    }
    const response = await sendToWorker();
    // The worker refuses images it can't read before it scores anything.
    if (response.status >= 400 && response.status < 500) refund();
    return response;
  }

  if (!wantsStream) {
    let workerResponse: Response;
    try {
      workerResponse = await score();
    } catch (err) {
      if (request.signal.aborted) {
        return new Response(null, { status: 499 });
      }
      console.error(`Worker unreachable at ${workerUrl}`, err);
      return NextResponse.json(
        { error: "Comparison service unavailable. Try again in a minute." },
        { status: 502 },
      );
    }

    const payload = await workerResponse.json().catch(() => null);
    if (!workerResponse.ok) {
      const detail =
        (payload && typeof payload.detail === "string" && payload.detail) ||
        `Worker returned HTTP ${workerResponse.status}.`;
      return NextResponse.json({ error: detail }, { status: workerResponse.status });
    }

    return NextResponse.json(payload);
  }

  const encoder = new TextEncoder();
  const releaseSlot = holdSlot();
  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      let lastStage: "waking" | "scoring" | null = null;

      function emit(event: CompareStreamEvent) {
        if (request.signal.aborted) return;
        try {
          controller.enqueue(encoder.encode(`${JSON.stringify(event)}\n`));
        } catch {
          // Stream closed by client disconnect
        }
      }

      function emitStage(stage: "waking" | "scoring") {
        if (stage === lastStage) return;
        lastStage = stage;
        emit({ type: "status", stage });
      }

      emitStage("scoring");

      try {
        let workerResponse: Response;
        try {
          workerResponse = await score(emitStage);
        } catch (err) {
          if (!request.signal.aborted) {
            console.error(`Worker unreachable at ${workerUrl}`, err);
            emit({
              type: "error",
              error: "Comparison service unavailable. Try again in a minute.",
              status: 502,
            });
          }
          return;
        }

        const payload = await workerResponse.json().catch(() => null);
        if (!workerResponse.ok) {
          const detail =
            (payload && typeof payload.detail === "string" && payload.detail) ||
            `Worker returned HTTP ${workerResponse.status}.`;
          emit({ type: "error", error: detail, status: workerResponse.status });
        } else {
          emit({ type: "result", data: payload });
        }
      } finally {
        releaseSlot();
        try {
          controller.close();
        } catch {}
      }
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "application/x-ndjson; charset=utf-8",
      "Cache-Control": "no-store",
      "X-Accel-Buffering": "no",
    },
  });
}
