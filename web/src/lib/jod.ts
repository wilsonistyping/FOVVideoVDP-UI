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

// Phi^-1(0.75): a drop of 1 JOD means 75% of viewers prefer the reference.
const Z_75 = 0.6744897501960817;

/** Percentage of viewers expected to pick the reference over the test image. */
export function referencePreferencePct(jod: number): number {
  const z = Z_75 * Math.max(0, 10 - jod);
  // Normal CDF, Zelen and Severo's approximation, within 0.00001 percent.
  const t = 1 / (1 + 0.2316419 * z);
  const tail =
    (Math.exp((-z * z) / 2) / Math.sqrt(2 * Math.PI)) *
    t *
    (0.31938153 +
      t *
        (-0.356563782 +
          t * (1.781477937 + t * (-1.821255978 + t * 1.330274429))));
  return 100 * (1 - tail);
}
