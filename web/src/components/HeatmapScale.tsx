import type { HeatmapMode } from "@/lib/types";

const SCALES: Record<
  HeatmapMode,
  { low: string; high: string; gradient: string }
> = {
  threshold: {
    low: "Not visible",
    high: "Clearly visible",
    gradient:
      "linear-gradient(90deg, #3333ff 0%, #33ffff 25%, #33ff33 50%, #ffff33 75%, #ff3333 100%)",
  },
  "supra-threshold": {
    low: "Weak",
    high: "Strong",
    gradient: "linear-gradient(90deg, #33ffff 0%, #ffffff 50%, #ffff33 100%)",
  },
};

export function HeatmapScale({
  mode,
  jod = null,
  className = "",
}: {
  mode: HeatmapMode;
  /** Local difference to point at. The colors end at 1 JOD. */
  jod?: number | null;
  className?: string;
}) {
  const scale = SCALES[mode];
  return (
    <div
      className={`flex items-center gap-2 text-[11px] text-zinc-400 whitespace-nowrap ${className}`}
    >
      <span>{scale.low}</span>
      <span
        aria-hidden="true"
        className="relative flex-1 h-2 rounded-sm"
        style={{ background: scale.gradient }}
      >
        {jod !== null && (
          <span
            className="absolute -inset-y-1 w-1 -translate-x-1/2 rounded-[1px] bg-zinc-100 border border-zinc-950"
            style={{ left: `${Math.min(1, jod) * 100}%` }}
          />
        )}
      </span>
      <span>{scale.high}</span>
    </div>
  );
}
