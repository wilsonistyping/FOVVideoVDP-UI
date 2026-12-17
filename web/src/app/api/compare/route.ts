import { NextResponse } from "next/server";
import { VALID_DISPLAY_IDS } from "@/lib/presets";
import { takeComparison } from "@/lib/rateLimit";

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const ALLOWED_MIME_TYPES = new Set([
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/bmp",
  "image/tiff",
]);

const WORKER_WAKE_TIMEOUT_MS = 60_000;
const HEALTH_ATTEMPT_TIMEOUT_MS = 5_000;
const HEALTH_RETRY_DELAY_MS = 500;

// The hosted worker sleeps when idle, and requests fail until it has booted.
async function waitForWorker(workerUrl: string): Promise<void> {
  const deadline = Date.now() + WORKER_WAKE_TIMEOUT_MS;
  for (;;) {
    let failure: unknown;
    try {
      const response = await fetch(`${workerUrl}/health`, {
        cache: "no-store",
        signal: AbortSignal.timeout(HEALTH_ATTEMPT_TIMEOUT_MS),
      });
      if (response.ok) return;
      failure = new Error(`Health check returned HTTP ${response.status}.`);
    } catch (err) {
      failure = err;
    }
    if (Date.now() >= deadline) throw failure;
    await new Promise((resolve) => setTimeout(resolve, HEALTH_RETRY_DELAY_MS));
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
  // Railway's edge sets X-Real-IP on every public request; local dev has none.
  const visitorIp = request.headers.get("x-real-ip");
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

  const outbound = new FormData();
  outbound.append("reference", reference, reference.name);
  outbound.append("test", test, test.name);
  outbound.append("display_name", displayName);
  outbound.append("heatmap", heatmap);

  const headers: HeadersInit = {};
  if (process.env.WORKER_AUTH_TOKEN) {
    headers["X-Worker-Token"] = process.env.WORKER_AUTH_TOKEN;
  }

  let workerResponse: Response;
  try {
    await waitForWorker(workerUrl);
    workerResponse = await fetch(`${workerUrl}/compare`, {
      method: "POST",
      body: outbound,
      headers,
      cache: "no-store",
    });
  } catch (err) {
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
