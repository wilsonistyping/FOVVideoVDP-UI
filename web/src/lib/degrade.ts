export type CompressionCodec = "none" | "jpeg" | "webp";

export interface DegradationConfig {
  compression: CompressionCodec;
  quality: number;
  grain: number;
  blur: number;
  scale: number;
}

export const DEFAULT_DEGRADATION: DegradationConfig = {
  compression: "jpeg",
  quality: 25,
  grain: 0,
  blur: 0,
  scale: 100,
};

export const CLEAN_DEGRADATION: DegradationConfig = {
  compression: "none",
  quality: 75,
  grain: 0,
  blur: 0,
  scale: 100,
};

export function hasActiveDegradation(config: DegradationConfig): boolean {
  return (
    config.compression !== "none" ||
    config.grain > 0 ||
    config.blur > 0 ||
    config.scale < 100
  );
}

export function summarizeDegradation(config: DegradationConfig): string {
  const parts: string[] = [];
  if (config.compression === "jpeg") parts.push(`JPEG Q${config.quality}`);
  if (config.compression === "webp") parts.push(`WebP Q${config.quality}`);
  if (config.grain > 0) parts.push(`Grain ${config.grain}%`);
  if (config.blur > 0) parts.push(`Blur ${config.blur}px`);
  if (config.scale < 100) parts.push(`Scale ${config.scale}%`);
  return parts.length > 0 ? parts.join(" · ") : "Unmodified copy";
}

export function checkWebpEncodingSupport(): boolean {
  if (typeof document === "undefined") return true;
  try {
    const canvas = document.createElement("canvas");
    canvas.width = 1;
    canvas.height = 1;
    return canvas.toDataURL("image/webp").startsWith("data:image/webp");
  } catch {
    return false;
  }
}

function buildDegradedFilename(
  sourceName: string,
  config: DegradationConfig,
  mimeType: string,
): string {
  const stem = sourceName.replace(/\.[^.]+$/, "") || "image";
  const tags: string[] = [];
  if (config.scale < 100) tags.push(`s${config.scale}`);
  if (config.blur > 0) tags.push(`b${config.blur}`);
  if (config.grain > 0) tags.push(`g${config.grain}`);
  if (config.compression !== "none") {
    tags.push(`${config.compression}-q${config.quality}`);
  }
  const suffix = tags.length > 0 ? `-${tags.join("-")}` : "-copy";
  const ext =
    mimeType === "image/jpeg"
      ? "jpg"
      : mimeType === "image/webp"
        ? "webp"
        : "png";
  return `${stem}${suffix}.${ext}`;
}

function applyEdgeSafeBlur(
  source: HTMLCanvasElement,
  blurPx: number,
): HTMLCanvasElement {
  const w = source.width;
  const h = source.height;
  const pad = Math.ceil(blurPx * 3);

  const padded = document.createElement("canvas");
  padded.width = w + pad * 2;
  padded.height = h + pad * 2;
  const pCtx = padded.getContext("2d");
  if (!pCtx) return source;

  // Clamp borders into the pad margin so Canvas blur does not bleed transparency.
  pCtx.drawImage(source, pad, pad);
  // Top & bottom edge strips
  pCtx.drawImage(source, 0, 0, w, 1, pad, 0, w, pad);
  pCtx.drawImage(source, 0, h - 1, w, 1, pad, pad + h, w, pad);
  // Left & right edge strips
  pCtx.drawImage(source, 0, 0, 1, h, 0, pad, pad, h);
  pCtx.drawImage(source, w - 1, 0, 1, h, pad + w, pad, pad, h);
  // Four corners
  pCtx.drawImage(source, 0, 0, 1, 1, 0, 0, pad, pad);
  pCtx.drawImage(source, w - 1, 0, 1, 1, pad + w, 0, pad, pad);
  pCtx.drawImage(source, 0, h - 1, 1, 1, 0, pad + h, pad, pad);
  pCtx.drawImage(source, w - 1, h - 1, 1, 1, pad + w, pad + h, pad, pad);

  const out = document.createElement("canvas");
  out.width = w;
  out.height = h;
  const oCtx = out.getContext("2d");
  if (!oCtx) return source;

  oCtx.filter = `blur(${blurPx}px)`;
  oCtx.drawImage(padded, -pad, -pad);
  oCtx.filter = "none";
  return out;
}

function applyFilmGrain(canvas: HTMLCanvasElement, amountPct: number): void {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return;

  const { width, height } = canvas;
  const imageData = ctx.getImageData(0, 0, width, height);
  const data = imageData.data;

  // Fixed seed keeps grain reproducible across slider tweaks.
  let state = 0x6d2b79f5;
  function nextUniform(): number {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return (state >>> 0) / 4294967296;
  }

  const sigma = (amountPct / 100) * 48;
  const lumaScale = sigma * 2;
  const chromaScale = sigma * 0.45;

  for (let i = 0; i < data.length; i += 4) {
    // Sum of 3 uniforms centered at 0 approximates Gaussian noise (std ~ 0.5).
    const luma = (nextUniform() + nextUniform() + nextUniform() - 1.5) * lumaScale;
    const dr = (nextUniform() - 0.5) * chromaScale;
    const dg = (nextUniform() - 0.5) * chromaScale;
    const db = (nextUniform() - 0.5) * chromaScale;

    const r = data[i] + luma + dr;
    const g = data[i + 1] + luma + dg;
    const b = data[i + 2] + luma + db;

    data[i] = r < 0 ? 0 : r > 255 ? 255 : r;
    data[i + 1] = g < 0 ? 0 : g > 255 ? 255 : g;
    data[i + 2] = b < 0 ? 0 : b > 255 ? 255 : b;
  }

  ctx.putImageData(imageData, 0, 0);
}

function canvasToBlob(
  canvas: HTMLCanvasElement,
  mimeType: string,
  quality?: number,
): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error("Could not encode degraded image."));
          return;
        }
        resolve(blob);
      },
      mimeType,
      quality,
    );
  });
}

export async function degradeImage(
  source: HTMLImageElement,
  sourceName: string,
  config: DegradationConfig,
): Promise<File> {
  const width = source.naturalWidth;
  const height = source.naturalHeight;

  let working = document.createElement("canvas");
  working.width = width;
  working.height = height;
  const ctx = working.getContext("2d", { willReadFrequently: true });
  if (!ctx) {
    throw new Error("Canvas 2D context unavailable.");
  }

  if (config.scale < 100) {
    const sw = Math.max(1, Math.round((width * config.scale) / 100));
    const sh = Math.max(1, Math.round((height * config.scale) / 100));
    const down = document.createElement("canvas");
    down.width = sw;
    down.height = sh;
    const downCtx = down.getContext("2d");
    if (downCtx) {
      downCtx.imageSmoothingEnabled = true;
      downCtx.imageSmoothingQuality = "medium";
      downCtx.drawImage(source, 0, 0, sw, sh);
      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(down, 0, 0, width, height);
    } else {
      ctx.drawImage(source, 0, 0, width, height);
    }
  } else {
    ctx.drawImage(source, 0, 0, width, height);
  }

  if (config.blur > 0) {
    working = applyEdgeSafeBlur(working, config.blur);
  }

  if (config.grain > 0) {
    applyFilmGrain(working, config.grain);
  }

  const mimeType =
    config.compression === "jpeg"
      ? "image/jpeg"
      : config.compression === "webp"
        ? "image/webp"
        : "image/png";
  const encodeQuality =
    config.compression === "none" ? undefined : config.quality / 100;

  const blob = await canvasToBlob(working, mimeType, encodeQuality);
  const fileName = buildDegradedFilename(sourceName, config, blob.type);
  return new File([blob], fileName, { type: blob.type });
}
