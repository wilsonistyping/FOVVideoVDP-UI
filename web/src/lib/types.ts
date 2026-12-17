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
}

export interface MediaAsset {
  file: File;
  objectUrl: string;
  width: number;
  height: number;
}

export interface CompareResult {
  jod: number;
  jodDrop: number;
  refPreferencePct: number;
  width: number;
  height: number;
  displayName: string;
  heatmapMode: HeatmapMode;
  heatmapDataUrl: string;
  device: string;
  elapsedMs: number;
}
