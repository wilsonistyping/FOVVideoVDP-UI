import type { GazePass, GazePoint } from "./types";

/** A gaze pass with its score table unpacked. */
export interface GazeTable {
  pass: GazePass;
  /** [band, level, row, column], each stored as share ** exponent. */
  values: Float32Array;
}

export function unpackGaze(pass: GazePass): GazeTable {
  const bytes = Uint8Array.from(atob(pass.table), (c) => c.charCodeAt(0));
  return { pass, values: new Float32Array(bytes.buffer) };
}

function toDegrees(position: number, extent: number) {
  return (Math.atan((position - 0.5) * extent) * 180) / Math.PI;
}

/** Squared degrees from the gaze for each step along one side of the image. */
function squaredAngles(steps: number, extent: number, gaze: number) {
  const from = toDegrees(gaze, extent);
  return Float32Array.from({ length: steps }, (_, i) => {
    const angle = toDegrees((i + 0.5) / steps, extent) - from;
    return angle * angle;
  });
}

/**
 * Position between levels for every cell of a grid over the image. Levels are
 * spaced by the square root of the angle, so they sit closest near the gaze.
 */
function levelPositions(
  { extent, maxAngle, mapUrls }: GazePass,
  gaze: GazePoint,
  columns: number,
  rows: number,
) {
  const across = squaredAngles(columns, extent[0], gaze.x);
  const down = squaredAngles(rows, extent[1], gaze.y);
  const scale = (mapUrls.length - 1) / Math.sqrt(maxAngle);
  const positions = new Float32Array(columns * rows);
  for (let row = 0, i = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1, i += 1) {
      positions[i] = Math.sqrt(Math.sqrt(across[column] + down[row])) * scale;
    }
  }
  return positions;
}

/** JOD score for someone looking at `gaze`. */
export function scoreAt({ pass, values }: GazeTable, gaze: GazePoint): number {
  const { bands, rows, columns, exponent, beta, jodScale, jodExponent } = pass;
  const levels = pass.mapUrls.length;
  const tiles = rows * columns;
  const positions = levelPositions(pass, gaze, columns, rows);
  let total = 0;
  for (let band = 0; band < bands; band += 1) {
    let pooled = 0;
    for (let tile = 0; tile < tiles; tile += 1) {
      const low = Math.min(levels - 2, Math.floor(positions[tile]));
      const mix = positions[tile] - low;
      const at = (band * levels + low) * tiles + tile;
      pooled +=
        (values[at] * (1 - mix) + values[at + tiles] * mix) ** (1 / exponent);
    }
    total += pooled ** (1 / beta);
  }
  return 10 - jodScale * total ** jodExponent;
}

/** Mixes the per-level maps into the one seen from `gaze`. */
export function blendMaps(
  pass: GazePass,
  maps: Uint8Array[],
  gaze: GazePoint,
  width: number,
  height: number,
): Uint8Array {
  const positions = levelPositions(pass, gaze, width, height);
  const blended = new Uint8Array(positions.length);
  for (let i = 0; i < blended.length; i += 1) {
    const low = Math.min(maps.length - 2, Math.floor(positions[i]));
    const near = maps[low][i];
    blended[i] = near + (maps[low + 1][i] - near) * (positions[i] - low) + 0.5;
  }
  return blended;
}

/** Width of a spot `degrees` wide at the image center, as a share of the image. */
export function shareOfWidth({ extent }: GazePass, degrees: number): number {
  return (2 * Math.tan((degrees * Math.PI) / 360)) / extent[0];
}
