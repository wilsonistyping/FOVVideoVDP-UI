import type { DisplayPreset } from "./types";

export const DISPLAY_PRESETS: DisplayPreset[] = [
  {
    id: "standard_4k",
    label: "4K Monitor",
    category: "Desktop",
    spec: "30 in, 3840×2160, 200 cd/m²",
  },
  {
    id: "standard_fhd",
    label: "Full HD Monitor",
    category: "Desktop",
    spec: "24 in, 1920×1080, 200 cd/m²",
  },
  {
    id: "macbook_pro_16",
    label: "MacBook Pro 16",
    category: "Desktop",
    spec: "16 in Retina, SDR",
  },
  {
    id: "lg_oled_2017_sdr",
    label: "LG OLED TV",
    category: "Desktop",
    spec: "4K OLED, SDR",
  },
  {
    id: "standard_phone",
    label: "Smartphone",
    category: "Mobile",
    spec: "Mobile display, close viewing",
  },
  {
    id: "iphone_12_pro",
    label: "iPhone 12 Pro",
    category: "Mobile",
    spec: "6.1 in OLED",
  },
  {
    id: "ipad_pro_12_9",
    label: "iPad Pro 12.9",
    category: "Mobile",
    spec: "12.9 in tablet",
  },
  {
    id: "standard_hmd",
    label: "VR Headset",
    category: "VR",
    spec: "110° FOV, 1440×1600 per eye",
  },
  {
    id: "htc_vive_pro",
    label: "HTC Vive Pro",
    category: "VR",
    spec: "Wide-FOV HMD",
  },
];

export const VALID_DISPLAY_IDS = new Set(DISPLAY_PRESETS.map((d) => d.id));
