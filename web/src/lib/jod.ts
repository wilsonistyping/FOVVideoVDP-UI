export type JodTierTone = "identical" | "subtle" | "mild" | "noticeable" | "heavy" | "severe";

export interface JodInterpretation {
  tierLabel: string;
  tierTone: JodTierTone;
  colloquialSummary: string;
  forcedChoiceSummary: string;
  refPct: number;
  testPct: number;
  isCoinFlip: boolean;
}

export interface JodScaleAnchor {
  value: number;
  label: string;
  sublabel?: string;
}

export const JOD_SCALE_ANCHORS: JodScaleAnchor[] = [
  { value: 0, label: "0", sublabel: "Severe" },
  { value: 5, label: "5", sublabel: "Heavy" },
  { value: 7.5, label: "7.5", sublabel: "Noticeable" },
  { value: 9, label: "9", sublabel: "−1 JOD" },
  { value: 10, label: "10", sublabel: "Same" },
];

export const JOD_PAPER_DEFINITION =
  "Just-Objectionable-Difference (JOD) measures perceptual quality on a scale anchored at 10.0 (identical to Reference). Each 1.0 JOD drop means 75% of observers choose Reference over Test in a two-alternative forced-choice (2AFC) test—halfway between random guessing (50/50, indistinguishable) and unanimous preference (100%).";

export function interpretJod(
  jod: number,
  refPreferencePct: number,
): JodInterpretation {
  const refPct = Math.max(50, Math.min(100, Number(refPreferencePct.toFixed(1))));
  const testPct = Math.max(0, Number((100 - refPct).toFixed(1)));
  const isCoinFlip = refPct < 51.0;

  let tierLabel: string;
  let tierTone: JodTierTone;
  let colloquialSummary: string;

  if (jod >= 9.95) {
    tierLabel = "Indistinguishable";
    tierTone = "identical";
    colloquialSummary = "Perceptually identical to the original Reference.";
  } else if (jod >= 9.5) {
    tierLabel = "Barely perceptible";
    tierTone = "subtle";
    colloquialSummary =
      "Very subtle loss; most viewers only spot differences on close inspection.";
  } else if (jod >= 9.0) {
    tierLabel = "Slightly noticeable";
    tierTone = "mild";
    colloquialSummary =
      "Less than 1 JOD of loss; a slight majority favors Reference.";
  } else if (jod >= 8.0) {
    tierLabel = "Clearly noticeable";
    tierTone = "noticeable";
    colloquialSummary =
      "Obvious quality drop; most viewers reliably prefer Reference.";
  } else if (jod >= 6.0) {
    tierLabel = "Heavy degradation";
    tierTone = "heavy";
    colloquialSummary =
      "Strong visible artifacts; nearly all viewers prefer Reference.";
  } else {
    tierLabel = "Severe distortion";
    tierTone = "severe";
    colloquialSummary =
      "Major visual breakdown compared to the original Reference.";
  }

  let forcedChoiceSummary: string;
  if (isCoinFlip) {
    forcedChoiceSummary =
      "50% pick Reference (A) and 50% pick Test (B) — a coin flip, meaning people cannot tell them apart.";
  } else if (refPct >= 99.5) {
    forcedChoiceSummary =
      "Nearly 100% pick Reference (A) over Test (B) in a blind A/B test (50/50 means identical).";
  } else {
    forcedChoiceSummary = `In a blind A/B test, ${refPct.toFixed(1)}% pick Reference (A) and ${testPct.toFixed(1)}% pick Test (B). 50/50 means viewers cannot tell them apart.`;
  }

  return {
    tierLabel,
    tierTone,
    colloquialSummary,
    forcedChoiceSummary,
    refPct,
    testPct,
    isCoinFlip,
  };
}
