import type { DisplayPreset } from "./types";

export const DISPLAY_PRESETS: DisplayPreset[] = [
  {
    id: "standard_4k",
    label: "4K Monitor",
    category: "Desktop",
    spec: "30 in, 3840×2160, 200 cd/m²",
    distanceM: 0.7472,
  },
  {
    id: "standard_fhd",
    label: "Full HD Monitor",
    category: "Desktop",
    spec: "24 in, 1920×1080, 200 cd/m²",
    distanceM: 0.6,
  },
  {
    id: "macbook_pro_16",
    label: "MacBook Pro 16",
    category: "Desktop",
    spec: "16 in Retina, SDR",
    distanceM: 0.635,
  },
  {
    id: "lg_oled_2017_sdr",
    label: "LG OLED TV",
    category: "Desktop",
    spec: "4K OLED, SDR",
    distanceM: 2.5654,
  },
  {
    id: "standard_phone",
    label: "Smartphone",
    category: "Mobile",
    spec: "Mobile display, close viewing",
    distanceM: 0.4,
  },
  {
    id: "iphone_12_pro",
    label: "iPhone 12 Pro",
    category: "Mobile",
    spec: "6.1 in OLED",
    distanceM: 0.508,
  },
  {
    id: "ipad_pro_12_9",
    label: "iPad Pro 12.9",
    category: "Mobile",
    spec: "12.9 in tablet",
    distanceM: 0.508,
  },
  {
    id: "standard_hmd",
    label: "VR Headset",
    category: "VR",
    spec: "110° FOV, 1440×1600 per eye",
    distanceM: null,
  },
  {
    id: "htc_vive_pro",
    label: "HTC Vive Pro",
    category: "VR",
    spec: "Wide-FOV HMD",
    distanceM: null,
  },
];

export const VALID_DISPLAY_IDS = new Set(DISPLAY_PRESETS.map((d) => d.id));

export function findPreset(id: string): DisplayPreset {
  return DISPLAY_PRESETS.find((d) => d.id === id) ?? DISPLAY_PRESETS[0];
}

const STOPS_M: Record<DisplayPreset["category"], number[]> = {
  Desktop: [0.35, 0.5, 0.75, 1, 1.5, 2, 3, 4],
  Mobile: [0.15, 0.2, 0.3, 0.4, 0.5, 0.75, 1],
  VR: [0, 1],
};

/** Distances on offer, with the preset's own in place of any stop close to it. */
export function distanceStops({ category, distanceM }: DisplayPreset): number[] {
  if (distanceM === null) return STOPS_M[category];
  return STOPS_M[category]
    .filter((stop) => Math.abs(stop / distanceM - 1) > 0.1)
    .concat(distanceM)
    .sort((a, b) => a - b);
}

export function formatMeters(meters: number): string {
  return String(Number(meters.toFixed(meters < 1 ? 2 : 1)));
}
