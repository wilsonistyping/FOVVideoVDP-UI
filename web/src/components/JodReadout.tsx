"use client";

import { HelpCircle } from "lucide-react";
import {
  interpretJod,
  JOD_PAPER_DEFINITION,
  JOD_SCALE_ANCHORS,
  type JodTierTone,
} from "@/lib/jod";
import type { CompareResult } from "@/lib/types";

interface JodReadoutProps {
  result: CompareResult;
  onOpenGuide?: () => void;
}

const SCALE_TICKS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10];

const TONE_BADGE_CLASSES: Record<JodTierTone, string> = {
  identical: "bg-emerald-500/12 text-emerald-300 border-emerald-500/30",
  subtle: "bg-lime-500/12 text-lime-300 border-lime-500/30",
  mild: "bg-amber-500/12 text-amber-300 border-amber-500/30",
  noticeable: "bg-orange-500/12 text-orange-300 border-orange-500/30",
  heavy: "bg-red-500/12 text-red-300 border-red-500/30",
  severe: "bg-red-500/15 text-red-200 border-red-500/40",
};

export function JodReadout({ result, onOpenGuide }: JodReadoutProps) {
  const clampedPct = Math.max(0, Math.min(100, (result.jod / 10) * 100));
  const interp = interpretJod(result.jod, result.refPreferencePct);

  return (
    <section
      aria-label="Just-Objectionable-Difference score breakdown"
      className="rounded-md bg-zinc-950 border border-zinc-800/90 overflow-hidden shrink-0"
    >
      <div className="grid grid-cols-1 xl:grid-cols-2 divide-y xl:divide-y-0 xl:divide-x divide-zinc-800/90">
        {/* Left column: JOD score, colloquial tier, and calibrated 0–10 scale */}
        <div className="p-3 flex flex-col gap-2.5">
          <div className="flex items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-xs font-medium text-zinc-200">
                  Just-Objectionable-Difference (JOD)
                </span>
                {onOpenGuide && (
                  <button
                    type="button"
                    aria-label="About Just-Objectionable-Difference"
                    onClick={onOpenGuide}
                    className="text-zinc-500 hover:text-zinc-200 transition-colors"
                  >
                    <HelpCircle className="w-3.5 h-3.5" />
                  </button>
                )}
                <span
                  className={`inline-flex items-center px-1.5 py-0.5 text-[11px] font-medium rounded border ${TONE_BADGE_CLASSES[interp.tierTone]}`}
                >
                  {interp.tierLabel}
                </span>
              </div>
              <p className="mt-1 text-xs text-zinc-400 leading-snug">
                {interp.colloquialSummary}
              </p>
            </div>

            <div className="text-right shrink-0">
              <div className="text-2xl font-mono font-semibold tabular-nums tracking-tight text-zinc-100 leading-none">
                {result.jod.toFixed(2)}
                <span className="text-xs font-normal text-zinc-500"> / 10</span>
              </div>
              <div className="mt-1 text-[11px] font-mono tabular-nums text-zinc-400">
                −{result.jodDrop.toFixed(2)} JOD drop
              </div>
            </div>
          </div>

          {/* Calibrated 0–10 JOD scale with landmark labels */}
          <div className="flex flex-col gap-1 pt-0.5">
            <div className="relative h-2 w-full rounded-full bg-zinc-900 border border-zinc-800 overflow-visible">
              <div
                className="h-full rounded-full bg-amber-400 transition-all duration-300"
                style={{ width: `${clampedPct}%` }}
              />
              <div
                aria-hidden="true"
                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 w-2.5 h-3.5 rounded-[2px] bg-zinc-100 border border-amber-400 shadow"
                style={{ left: `${clampedPct}%` }}
              />
            </div>

            <div className="relative h-7">
              {SCALE_TICKS.map((tick) => {
                const pos = (tick / 10) * 100;
                const anchor = JOD_SCALE_ANCHORS.find((a) => a.value === tick);
                const translate =
                  tick === 0
                    ? "translate-x-0 items-start"
                    : tick === 10
                      ? "-translate-x-full items-end"
                      : "-translate-x-1/2 items-center";
                return (
                  <div
                    key={tick}
                    className={`absolute top-0 flex flex-col ${translate}`}
                    style={{ left: `${pos}%` }}
                  >
                    <span
                      className={
                        anchor
                          ? "w-px h-2 bg-zinc-500"
                          : "w-px h-1 bg-zinc-700/80"
                      }
                    />
                    {anchor && (
                      <>
                        <span className="text-[10px] leading-tight font-mono tabular-nums text-zinc-300">
                          {anchor.label}
                        </span>
                        {anchor.sublabel && (
                          <span className="text-[10px] leading-tight text-zinc-500 whitespace-nowrap">
                            {anchor.sublabel}
                          </span>
                        )}
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        {/* Right column: 50/50 forced-choice split & runtime stats */}
        <div className="p-3 flex flex-col justify-between gap-2.5">
          <div className="flex flex-col gap-1.5">
            <div className="flex items-center justify-between gap-2 text-xs">
              <span className="font-medium text-zinc-200">
                Blind A/B viewer choice
              </span>
              <span className="font-mono tabular-nums text-[11px] text-zinc-400">
                A {interp.refPct.toFixed(1)}% · B {interp.testPct.toFixed(1)}%
              </span>
            </div>

            {/* Two-sided split bar anchored at 50/50 = indistinguishable */}
            <div className="relative pt-0.5 pb-4">
              <div className="relative h-2.5 w-full rounded-full bg-zinc-800 overflow-hidden flex">
                <div
                  className="h-full bg-amber-400 transition-all duration-300"
                  style={{ width: `${interp.refPct}%` }}
                />
                <div
                  className="h-full bg-zinc-700 transition-all duration-300"
                  style={{ width: `${interp.testPct}%` }}
                />
              </div>
              {/* Fixed 50/50 coin-flip center marker */}
              <div
                aria-hidden="true"
                className="absolute top-0 bottom-3.5 left-1/2 -translate-x-1/2 w-[1.5px] bg-zinc-100/90 pointer-events-none"
              />
              <div
                aria-hidden="true"
                className="absolute inset-x-0 bottom-0 flex items-center justify-between text-[10px] font-mono tabular-nums text-zinc-500"
              >
                <span>Reference (A)</span>
                <span className="text-zinc-300">50/50 · identical</span>
                <span>Test (B)</span>
              </div>
            </div>

            <p className="text-xs text-zinc-300 leading-snug">
              {interp.forcedChoiceSummary}
            </p>
          </div>

          <dl className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-mono tabular-nums text-zinc-400 border-t border-zinc-800/80 pt-2">
            <div>
              <dt className="inline text-zinc-500">Size </dt>
              <dd className="inline text-zinc-300">
                {result.width}×{result.height}
              </dd>
            </div>
            <div>
              <dt className="inline text-zinc-500">Compute </dt>
              <dd className="inline text-zinc-300">
                {result.elapsedMs} ms · {result.device}
              </dd>
            </div>
          </dl>
        </div>
      </div>

      {/* Explicit research paper definition of JOD */}
      <div className="px-3 py-2 bg-zinc-900/60 border-t border-zinc-800/90 text-[11px] leading-relaxed text-zinc-400 flex flex-col sm:flex-row sm:items-baseline sm:justify-between gap-x-4 gap-y-1">
        <p className="min-w-0">{JOD_PAPER_DEFINITION}</p>
        <a
          href="https://github.com/gfxdisp/FovVideoVDP"
          target="_blank"
          rel="noreferrer"
          className="text-zinc-300 hover:text-amber-300 underline underline-offset-2 shrink-0"
        >
          Mantiuk et al., SIGGRAPH 2021
        </a>
      </div>
    </section>
  );
}
