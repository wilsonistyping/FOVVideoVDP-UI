export type HeatmapMode = "threshold" | "supra-threshold";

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
