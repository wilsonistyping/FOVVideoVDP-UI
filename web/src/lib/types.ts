import type { DegradationConfig } from "./degrade";

export type HeatmapMode = "threshold" | "supra-threshold";

export type CompareStage = "uploading" | "waking" | "scoring";

export type CompareStreamEvent =
  | { type: "status"; stage: Exclude<CompareStage, "uploading"> }
  | { type: "result"; data: CompareResult }
  | { type: "error"; error: string; status?: number };

export type DisplayCategory = "Desktop" | "Mobile" | "VR";

export interface DisplayPreset {
  id: string;
  label: string;
  category: DisplayCategory;
  spec: string;
  /** Eye to screen, or null for headsets, where lenses fix it. */
  distanceM: number | null;
}

/** How the image is shown. A null distance means the preset's own. */
export interface ViewingSetup {
  displayName: string;
  distanceM: number | null;
  fitScreen: boolean;
}

export interface MediaAsset {
  file: File;
  objectUrl: string;
  /** Set on copies the Degrade tab made. */
  madeFrom?: { referenceUrl: string; degradation: DegradationConfig };
  width: number;
  height: number;
}

/**
 * Local difference per pixel in JOD, as an 8-bit gray image where
 * JOD = peak * (level / 255) ** (1 / exponent).
 */
export interface DifferenceMap {
  dataUrl: string;
  width: number;
  height: number;
  peak: number;
  exponent: number;
}

/** Where someone looks, as fractions of the image from the top left. */
export interface GazePoint {
  x: number;
  y: number;
}

/**
 * The pair scored at a few fixed angles from the gaze. `lib/gaze.ts` blends these
 * into the map and score for any gaze point.
 */
export interface GazePass {
  /** One per level, packed like `DifferenceMap` with a shared peak. */
  mapUrls: string[];
  peak: number;
  exponent: number;
  /** Degrees from the gaze at the last level. */
  maxAngle: number;
  /** Image width and height divided by the viewing distance. */
  extent: [number, number];
  /** Base64 of little-endian float32, [band, level, row, column]. */
  table: string;
  bands: number;
  rows: number;
  columns: number;
  beta: number;
  jodScale: number;
  jodExponent: number;
}

export interface CompareResult {
  jod: number;
  width: number;
  height: number;
  map: DifferenceMap;
  /** Present when the run asked for it. */
  gaze: GazePass | null;
  device: string;
  elapsedMs: number;
}
