export type JodTone =
  | "identical"
  | "subtle"
  | "mild"
  | "noticeable"
  | "heavy"
  | "severe";

const JOD_TIERS: { min: number; label: string; tone: JodTone }[] = [
  { min: 9.95, label: "Indistinguishable", tone: "identical" },
  { min: 9.5, label: "Barely perceptible", tone: "subtle" },
  { min: 9, label: "Slightly noticeable", tone: "mild" },
  { min: 8, label: "Clearly noticeable", tone: "noticeable" },
  { min: 6, label: "Heavy degradation", tone: "heavy" },
  { min: -Infinity, label: "Severe distortion", tone: "severe" },
];

export function jodTier(jod: number) {
  return JOD_TIERS.find((tier) => jod >= tier.min) ?? JOD_TIERS[5];
}
