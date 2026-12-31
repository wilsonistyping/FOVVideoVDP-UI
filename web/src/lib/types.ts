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

export interface CompareResult {
  jod: number;
  jodDrop: number;
  refPreferencePct: number;
  width: number;
  height: number;
  map: DifferenceMap;
  device: string;
  elapsedMs: number;
}
