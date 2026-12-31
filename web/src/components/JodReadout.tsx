"use client";

import { InfoTip } from "./InfoTip";
import { jodTier, referencePreferencePct, type JodTone } from "@/lib/jod";

const SCALE_TICKS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

const TONE_CLASSES: Record<JodTone, string> = {
  identical: "text-emerald-300",
  subtle: "text-lime-300",
  mild: "text-amber-300",
  noticeable: "text-orange-300",
  heavy: "text-red-300",
  severe: "text-red-300",
};

const JOD_LANDMARKS = ["10", "9", "8", "7", "6"];

/** The landmark scores with the current one slotted in, highest first. */
function preferenceRows(jod: number | null) {
  const current = jod === null ? null : String(Number(jod.toFixed(2)));
  const scores = new Set(
    current === null ? JOD_LANDMARKS : [...JOD_LANDMARKS, current],
  );
  return [...scores]
    .sort((a, b) => Number(b) - Number(a))
    .map((score) => ({
      score,
      pct: referencePreferencePct(Number(score)),
      isCurrent: score === current,
    }));
}

/**
 * Always rendered, with an empty scale before the first comparison, so the
 * image below stays put when a score arrives or is cleared.
 */
export function JodReadout({
  jod: nonFoveatedJod,
  foveatedJod,
}: {
  jod: number | null;
  /** Null while the score is non-foveated. Takes over as the main score. */
  foveatedJod: number | null;
}) {
  const isFoveated = foveatedJod !== null;
  const jod = foveatedJod ?? nonFoveatedJod;
  const scorePct = Math.max(0, Math.min(100, (jod ?? 0) * 10));
  const tier = jod === null ? null : jodTier(jod);
  const refPct = jod === null ? 50 : referencePreferencePct(jod);

  return (
    <section
      aria-label="Score"
      className="rounded-md bg-zinc-950 border border-zinc-800/90 shrink-0 grid grid-cols-1 xl:grid-cols-2 divide-y xl:divide-y-0 xl:divide-x divide-zinc-800/90"
    >
      <p role="status" className="sr-only">
        {jod !== null && tier
          ? `${isFoveated ? "Foveated score" : "Score"} ${jod.toFixed(2)} out of 10, ${tier.label}. ${refPct.toFixed(0)}% of viewers would prefer the reference.`
          : ""}
      </p>

      <div className="px-3 py-2 flex items-center gap-4">
        <div className="w-[152px] shrink-0">
          <div className="h-6 flex items-center gap-1.5">
            {jod !== null && (
              <span className="text-xl font-semibold tabular-nums text-zinc-100 leading-none">
                {jod.toFixed(2)}
              </span>
            )}
            <span className="text-xs whitespace-nowrap text-zinc-400">
              {isFoveated ? "JOD foveated" : "JOD"}
            </span>
            <InfoTip label="About the JOD score">
              <p>
                Just-Objectionable-Difference: how close Test (B) looks to
                Reference (A). 10 is identical. The lower it goes, the more
                viewers pick A over B.
              </p>
              <table className="w-full tabular-nums">
                <thead>
                  <tr className="text-left text-zinc-500">
                    <th className="font-normal">JOD</th>
                    <th className="font-normal text-right">Viewers picking A</th>
                  </tr>
                </thead>
                <tbody className="text-zinc-200">
                  {preferenceRows(jod).map((row) => (
                    <tr
                      key={row.score}
                      aria-current={row.isCurrent || undefined}
                      className={
                        row.isCurrent ? "font-medium text-amber-300" : ""
                      }
                    >
                      <td>{row.score}</td>
                      <td className="text-right">{row.pct.toFixed(1)}%</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </InfoTip>
          </div>
          <div
            className={`h-4 text-xs whitespace-nowrap ${tier ? TONE_CLASSES[tier.tone] : "text-zinc-500"}`}
          >
            {tier?.label ?? "Not scored"}
          </div>
        </div>

        {isFoveated && nonFoveatedJod !== null && (
          <div className="shrink-0 text-xs whitespace-nowrap text-zinc-400">
            <div className="h-6 flex items-center text-sm font-medium tabular-nums text-zinc-200">
              {nonFoveatedJod.toFixed(2)}
            </div>
            <div className="h-4">Non-foveated</div>
          </div>
        )}

        <div aria-hidden="true" className="flex-1 min-w-0 px-1.5 pt-1">
          <div className="relative h-2 rounded-full bg-zinc-800">
            {jod !== null && (
              <>
                <div
                  className="h-full rounded-full bg-amber-400"
                  style={{ width: `${scorePct}%` }}
                />
                <div
                  className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2 h-3.5 rounded-[2px] bg-zinc-100 border border-zinc-950"
                  style={{ left: `${scorePct}%` }}
                />
              </>
            )}
          </div>
          <div className="relative h-5 mt-1">
            {SCALE_TICKS.map((tick) => (
              <div
                key={tick}
                className="absolute top-0 -translate-x-1/2 flex flex-col items-center"
                style={{ left: `${tick * 10}%` }}
              >
                <span
                  className={
                    tick % 5 === 0
                      ? "w-px h-1.5 bg-zinc-500"
                      : "w-px h-1 bg-zinc-700"
                  }
                />
                {tick % 5 === 0 && (
                  <span className="text-[10px] leading-tight tabular-nums text-zinc-500">
                    {tick}
                  </span>
                )}
              </div>
            ))}
          </div>
        </div>
      </div>

      <div className="px-3 py-2 flex flex-col justify-center gap-1.5">
        <div className="h-5 flex items-center justify-between gap-1.5 text-xs">
          <PreferenceShare
            label="Reference (A)"
            pct={jod !== null ? refPct : null}
          />
          <span className="flex items-center gap-1.5 whitespace-nowrap text-zinc-400">
            Viewer preference
            <InfoTip label="About viewer preference">
              <p>
                The share of people expected to pick each image as the better
                one, without knowing which is which. It is calculated from the
                JOD score.
              </p>
              <p>50/50 means they are guessing because A and B look the same.</p>
            </InfoTip>
          </span>
          <PreferenceShare
            label="Test (B)"
            pct={jod !== null ? 100 - refPct : null}
            alignRight
          />
        </div>
        <div aria-hidden="true" className="relative h-2">
          <div className="h-full rounded-full bg-zinc-700 overflow-hidden">
            {jod !== null && (
              <div
                className="h-full bg-amber-400"
                style={{ width: `${refPct}%` }}
              />
            )}
          </div>
          <div className="absolute -inset-y-1 left-1/2 -translate-x-1/2 w-0.5 bg-zinc-100" />
        </div>
      </div>
    </section>
  );
}

function PreferenceShare({
  label,
  pct,
  alignRight = false,
}: {
  label: string;
  pct: number | null;
  alignRight?: boolean;
}) {
  return (
    <span
      className={`sm:w-[128px] whitespace-nowrap text-zinc-400 ${alignRight ? "text-right" : ""}`}
    >
      {label}
      {pct !== null && (
        <span className="ml-1.5 font-medium tabular-nums text-zinc-100">
          {pct.toFixed(1)}%
        </span>
      )}
    </span>
  );
}
