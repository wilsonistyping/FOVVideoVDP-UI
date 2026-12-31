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
  className = "",
}: {
  mode: HeatmapMode;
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
        className="flex-1 h-2 rounded-sm"
        style={{ background: scale.gradient }}
      />
      <span>{scale.high}</span>
    </div>
  );
}
