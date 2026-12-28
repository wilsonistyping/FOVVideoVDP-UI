import { NextResponse } from "next/server";
import { VALID_DISPLAY_IDS } from "@/lib/presets";
import { takeComparison } from "@/lib/rateLimit";
import type { CompareStreamEvent } from "@/lib/types";

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/bmp",
  "image/tiff",
]);

const WORKER_WAKE_TIMEOUT_MS = 60_000;
const WORKER_RETRY_DELAY_MS = 500;
const SCORING_CONFIRM_DELAY_MS = 1_200;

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

// The hosted worker sleeps when idle and refuses connections until it has booted.
// A busy worker accepts the connection and queues, so only failed requests retry.
async function fetchWhenAwake(
  url: string,
  buildInit: () => RequestInit,
  signal?: AbortSignal,
  onStage?: (stage: "waking" | "scoring") => void,
): Promise<Response> {
  const deadline = Date.now() + WORKER_WAKE_TIMEOUT_MS;
  let wokeBefore = false;

  for (;;) {
    if (signal?.aborted) {
      throw signal.reason ?? new DOMException("Aborted", "AbortError");
    }

    // After a wake retry, a fetch that stays open past a brief window has connected
    // to the now-awake worker and is waiting on scoring (or queued behind another job).
    let scoringTimer: ReturnType<typeof setTimeout> | undefined;
    if (wokeBefore && onStage) {
      scoringTimer = setTimeout(() => {
        onStage("scoring");
      }, SCORING_CONFIRM_DELAY_MS);
    }

    try {
      return await fetch(url, { ...buildInit(), signal });
    } catch (err) {
      if (signal?.aborted) throw err;
      if (Date.now() >= deadline) throw err;
      if (!wokeBefore) {
        wokeBefore = true;
        onStage?.("waking");
      }
    } finally {
      if (scoringTimer !== undefined) clearTimeout(scoringTimer);
    }

    await sleepAbortable(WORKER_RETRY_DELAY_MS, signal);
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
  // Cloud Run (which sets K_SERVICE) appends the visitor's address last in
  // X-Forwarded-For; earlier entries can be faked. Railway's edge sets X-Real-IP.
  // Local dev has neither.
  const visitorIp = process.env.K_SERVICE
    ? request.headers.get("x-forwarded-for")?.split(",").at(-1)?.trim() || "unknown"
    : request.headers.get("x-real-ip");
  const rejection = visitorIp ? takeComparison(visitorIp) : null;
  if (rejection) {
    return NextResponse.json(
      { error: rejection.message },
      {
        status: 429,
        headers: { "Retry-After": String(rejection.retryAfterSeconds) },
      },
    );
  }

  let incoming: FormData;
  try {
    incoming = await request.formData();
  } catch {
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
  const heatmap = String(incoming.get("heatmap") ?? "threshold");

  if (!VALID_DISPLAY_IDS.has(displayName)) {
    return NextResponse.json(
      { error: `Unsupported display preset '${displayName}'.` },
      { status: 400 },
    );
  }
  if (heatmap !== "threshold" && heatmap !== "supra-threshold") {
    return NextResponse.json(
      { error: `Unsupported heatmap mode '${heatmap}'.` },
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

  function buildWorkerInit(): RequestInit {
    const outbound = new FormData();
    outbound.append("reference", reference, reference.name);
    outbound.append("test", test, test.name);
    outbound.append("display_name", displayName);
    outbound.append("heatmap", heatmap);
    return {
      method: "POST",
      body: outbound,
      headers,
      cache: "no-store",
    };
  }

  const wantsStream =
    request.headers.get("accept")?.includes("application/x-ndjson") ?? false;

  if (!wantsStream) {
    let workerResponse: Response;
    try {
      workerResponse = await fetchWhenAwake(
        `${workerUrl}/compare`,
        buildWorkerInit,
        request.signal,
      );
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

      let workerResponse: Response;
      try {
        workerResponse = await fetchWhenAwake(
          `${workerUrl}/compare`,
          buildWorkerInit,
          request.signal,
          emitStage,
        );
      } catch (err) {
        if (!request.signal.aborted) {
          console.error(`Worker unreachable at ${workerUrl}`, err);
          emit({
            type: "error",
            error: "Comparison service unavailable. Try again in a minute.",
            status: 502,
          });
        }
        try {
          controller.close();
        } catch {}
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

      try {
        controller.close();
      } catch {}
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
