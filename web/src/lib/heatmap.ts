import type { DifferenceMap, GazePass, HeatmapMode } from "./types";

/** Turns a packed level back into JOD. */
export type LevelScale = Pick<DifferenceMap, "peak" | "exponent">;

/** A difference map decoded for painting, with the test image's shading. */
export interface DecodedMap {
  source: DifferenceMap;
  scale: LevelScale;
  width: number;
  height: number;
  /** Difference per pixel, packed as in `DifferenceMap`. */
  levels: Uint8Array;
  /** Brightness of the test image, flattened so its shapes stay readable under color. */
  shade: Uint8Array;
}

const COLOR_STOPS: Record<HeatmapMode, [number, number, number][]> = {
  threshold: [
    [0.2, 0.2, 1],
    [0.2, 1, 1],
    [0.2, 1, 0.2],
    [1, 1, 0.2],
    [1, 0.2, 0.2],
  ],
  "supra-threshold": [
    [0.2, 1, 1],
    [1, 1, 1],
    [1, 1, 0.2],
  ],
};

const SHADE_RANGE = 0.6;
const SHADE_BINS = 256;

function luminance(r: number, g: number, b: number) {
  return r * 0.212656 + g * 0.715158 + b * 0.072186;
}

async function readPixels(url: string, width: number, height: number) {
  const image = new Image();
  image.src = url;
  await image.decode();
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext("2d", { willReadFrequently: true });
  if (!context) throw new Error("Canvas 2D context unavailable.");
  context.drawImage(image, 0, 0, width, height);
  return context.getImageData(0, 0, width, height).data;
}

/** Histogram-based shading, after pyfvvdp's `vis_tonemap`. */
function shadeFrom(pixels: Uint8ClampedArray): Uint8Array {
  const count = pixels.length / 4;
  const tones = new Uint8Array(count);
  const histogram = new Float64Array(SHADE_BINS);
  for (let i = 0; i < count; i += 1) {
    const at = i * 4;
    const tone = Math.round(
      luminance(pixels[at], pixels[at + 1], pixels[at + 2]),
    );
    tones[i] = tone;
    histogram[tone] += 1;
  }

  const weights = histogram.map((n) => Math.cbrt(n / count));
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  const curve = new Uint8Array(SHADE_BINS);
  let running = 0;
  for (let bin = 0; bin < SHADE_BINS; bin += 1) {
    running += weights[bin];
    curve[bin] = Math.round(
      255 * ((running / total) * SHADE_RANGE + (1 - SHADE_RANGE) / 2),
    );
  }
  return tones.map((tone) => curve[tone]);
}

async function readLevels(url: string, width: number, height: number) {
  const pixels = await readPixels(url, width, height);
  const levels = new Uint8Array(width * height);
  for (let i = 0; i < levels.length; i += 1) levels[i] = pixels[i * 4];
  return levels;
}

export function decodeGazeMaps(pass: GazePass, width: number, height: number) {
  return Promise.all(pass.mapUrls.map((url) => readLevels(url, width, height)));
}

export async function decodeMap(
  source: DifferenceMap,
  testUrl: string,
): Promise<DecodedMap> {
  const { width, height } = source;
  const [levels, testPixels] = await Promise.all([
    readLevels(source.dataUrl, width, height),
    readPixels(testUrl, width, height),
  ]);
  return {
    source,
    scale: source,
    width,
    height,
    levels,
    shade: shadeFrom(testPixels),
  };
}

function levelToJod(level: number, { peak, exponent }: LevelScale) {
  return peak * (level / 255) ** (1 / exponent);
}

/** Local difference in JOD at a position given as fractions of the image. */
export function jodAt(map: DecodedMap, x: number, y: number): number {
  const column = Math.min(map.width - 1, Math.floor(x * map.width));
  const row = Math.min(map.height - 1, Math.floor(y * map.height));
  return levelToJod(map.levels[row * map.width + column], map.scale);
}

/** Color for each packed level, scaled so every color has the same brightness. */
function colorTable(mode: HeatmapMode, scale: LevelScale): Float32Array {
  const stops = COLOR_STOPS[mode];
  const table = new Float32Array(256 * 3);
  for (let level = 0; level < 256; level += 1) {
    const at =
      Math.min(1, levelToJod(level, scale)) * (stops.length - 1);
    const from = Math.min(stops.length - 2, Math.floor(at));
    const mix = at - from;
    const [a, b] = [stops[from], stops[from + 1]];
    const [lumA, lumB] = [luminance(...a), luminance(...b)];
    for (let channel = 0; channel < 3; channel += 1) {
      table[level * 3 + channel] =
        (a[channel] / lumA) * (1 - mix) + (b[channel] / lumB) * mix;
    }
  }
  return table;
}

export function paintMap(
  canvas: HTMLCanvasElement,
  map: DecodedMap,
  mode: HeatmapMode,
) {
  const context = canvas.getContext("2d");
  if (!context) return;
  const image = context.createImageData(map.width, map.height);
  const colors = colorTable(mode, map.scale);
  const { data } = image;
  for (let i = 0; i < map.levels.length; i += 1) {
    const color = map.levels[i] * 3;
    const shade = map.shade[i];
    const at = i * 4;
    data[at] = colors[color] * shade;
    data[at + 1] = colors[color + 1] * shade;
    data[at + 2] = colors[color + 2] * shade;
    data[at + 3] = 255;
  }
  context.putImageData(image, 0, 0);
}
