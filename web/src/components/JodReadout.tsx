"use client";

import type { CompareResult } from "@/lib/types";

interface JodReadoutProps {
  result: CompareResult;
}

const SCALE_TICKS = [0, 2.5, 5, 7.5, 9, 10];
const LABELED_TICKS = new Set([0, 5, 7.5, 9, 10]);

export function JodReadout({ result }: JodReadoutProps) {
  const clampedPct = Math.max(0, Math.min(100, (result.jod / 10) * 100));

  return (
    <div className="rounded-md bg-zinc-900 border border-zinc-800 p-2.5 flex flex-col gap-2">
      <div className="flex items-baseline justify-between">
        <span
          className="text-xs text-zinc-400"
          title="Just-Objectionable-Difference score. 10 means indistinguishable from reference; each 1.0 drop means 75% of viewers prefer the reference."
        >
          JOD
        </span>
        <span className="text-2xl font-mono font-semibold tabular-nums tracking-tight text-zinc-100">
          {result.jod.toFixed(2)}
        </span>
      </div>

      {/* Calibrated 0–10 JOD bar */}
      <div className="flex flex-col gap-1">
        <div className="h-1.5 w-full rounded-full bg-zinc-800 overflow-hidden">
          <div
            className="h-full bg-amber-400 transition-all duration-300"
            style={{ width: `${clampedPct}%` }}
          />
        </div>
        <div className="relative h-4">
          {SCALE_TICKS.map((tick) => {
            const pos = (tick / 10) * 100;
            const translate =
              tick === 0
                ? "translate-x-0"
                : tick === 10
                  ? "-translate-x-full"
                  : "-translate-x-1/2";
            return (
              <div
                key={tick}
                className={`absolute top-0 ${translate} flex flex-col items-center`}
                style={{ left: `${pos}%` }}
              >
                <span className="w-px h-1.5 bg-zinc-600" />
                {LABELED_TICKS.has(tick) && (
                  <span className="text-[10px] font-mono tabular-nums text-zinc-500">
                    {tick}
                  </span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Aligned stat rows */}
      <dl className="grid grid-cols-[1fr_auto] gap-y-1.5 text-xs border-t border-zinc-800/90 pt-2.5">
        <dt className="text-zinc-400">Drop</dt>
        <dd className="font-mono tabular-nums text-zinc-200 text-right">
          −{result.jodDrop.toFixed(2)} JOD
        </dd>

        <dt
          className="text-zinc-400"
          title="Predicted share of viewers choosing Reference over Test in a side-by-side forced choice."
        >
          Ref preferred
        </dt>
        <dd className="font-mono tabular-nums text-zinc-200 text-right">
          {result.refPreferencePct.toFixed(1)}%
        </dd>

        <dt className="text-zinc-400">Size</dt>
        <dd className="font-mono tabular-nums text-zinc-200 text-right">
          {result.width}×{result.height}
        </dd>

        <dt className="text-zinc-400">Compute</dt>
        <dd className="font-mono tabular-nums text-zinc-200 text-right">
          {result.elapsedMs} ms · {result.device}
        </dd>
      </dl>
    </div>
  );
}
