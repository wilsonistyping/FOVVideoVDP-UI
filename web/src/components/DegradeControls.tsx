"use client";

import { RotateCcw } from "lucide-react";
import { IntervalSlider } from "./IntervalSlider";
import {
  CLEAN_DEGRADATION,
  hasActiveDegradation,
  type CompressionCodec,
  type DegradationConfig,
} from "@/lib/degrade";

interface DegradeControlsProps {
  config: DegradationConfig;
  onChange: (next: DegradationConfig) => void;
  disabled?: boolean;
  supportsWebp: boolean;
}

const QUALITY_LABELS = [5, 25, 50, 75, 95];
const GRAIN_LABELS = [0, 25, 50, 75, 100];
const BLUR_LABELS = [0, 2, 4, 6, 8];
const SCALE_LABELS = [20, 40, 60, 80, 100];

const CODEC_OPTIONS: { id: CompressionCodec; label: string }[] = [
  { id: "none", label: "None" },
  { id: "jpeg", label: "JPEG" },
  { id: "webp", label: "WebP" },
];

export function DegradeControls({
  config,
  onChange,
  disabled = false,
  supportsWebp,
}: DegradeControlsProps) {
  const isActive = hasActiveDegradation(config);

  return (
    <div className="rounded-md bg-zinc-900/60 border border-zinc-800/80 p-2.5 flex flex-col gap-1.5 [--slider-label:42px]">
      <div className="pb-0.5">
        <div className="flex items-center justify-between text-xs mb-1">
          <span className="text-zinc-400">Compression</span>
          <button
            type="button"
            disabled={disabled || !isActive}
            onClick={() => onChange(CLEAN_DEGRADATION)}
            className="inline-flex items-center gap-1 text-[11px] text-zinc-400 hover:text-zinc-200 transition-colors disabled:opacity-35 disabled:cursor-not-allowed"
          >
            <RotateCcw className="w-3 h-3" />
            Reset
          </button>
        </div>

        <div
          role="radiogroup"
          aria-label="Lossy compression"
          className="grid grid-cols-3 p-0.5 rounded-md bg-zinc-950 border border-zinc-800"
        >
          {CODEC_OPTIONS.map((option) => {
            const active = config.compression === option.id;
            const optionDisabled =
              disabled || (option.id === "webp" && !supportsWebp);
            return (
              <button
                key={option.id}
                type="button"
                role="radio"
                aria-checked={active}
                disabled={optionDisabled}
                onClick={() => onChange({ ...config, compression: option.id })}
                className={`py-1 text-xs rounded-[4px] transition-colors disabled:opacity-35 disabled:cursor-not-allowed ${
                  active
                    ? "bg-zinc-800 text-zinc-100 font-medium"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>

      {config.compression !== "none" && (
        <IntervalSlider
          inline
          id="degrade-quality"
          label="Quality"
          value={config.quality}
          min={5}
          max={95}
          step={5}
          labeledValues={QUALITY_LABELS}
          formatValue={(v) => `${v}`}
          onChange={(quality) => onChange({ ...config, quality })}
          disabled={disabled}
          className="w-full"
        />
      )}

      <IntervalSlider
        inline
        id="degrade-grain"
        label="Grain"
        value={config.grain}
        min={0}
        max={100}
        step={5}
        labeledValues={GRAIN_LABELS}
        formatValue={(v) => `${v}%`}
        formatTick={(v) => `${v}`}
        onChange={(grain) => onChange({ ...config, grain })}
        disabled={disabled}
        className="w-full"
      />

      <IntervalSlider
        inline
        id="degrade-blur"
        label="Blur"
        value={config.blur}
        min={0}
        max={8}
        step={0.5}
        labeledValues={BLUR_LABELS}
        formatValue={(v) => `${v} px`}
        formatTick={(v) => `${v}`}
        onChange={(blur) => onChange({ ...config, blur })}
        disabled={disabled}
        className="w-full"
      />

      <IntervalSlider
        inline
        id="degrade-scale"
        label="Scale"
        value={config.scale}
        min={20}
        max={100}
        step={10}
        labeledValues={SCALE_LABELS}
        formatValue={(v) => `${v}%`}
        formatTick={(v) => `${v}`}
        onChange={(scale) => onChange({ ...config, scale })}
        disabled={disabled}
        className="w-full"
      />
    </div>
  );
}
