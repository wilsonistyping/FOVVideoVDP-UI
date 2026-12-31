"use client";

import { InfoTip } from "./InfoTip";
import { IntervalSlider } from "./IntervalSlider";
import { SegmentedControl } from "./SegmentedControl";
import { distanceStops, findPreset, formatMeters } from "@/lib/presets";
import type { ViewingSetup } from "@/lib/types";

const SIZE_OPTIONS = [
  { id: "actual", label: "Actual size" },
  { id: "fit", label: "Fit screen" },
] as const;

export function ViewingControls({
  setup,
  onChange,
  disabled = false,
}: {
  setup: ViewingSetup;
  onChange: (setup: ViewingSetup) => void;
  disabled?: boolean;
}) {
  const preset = findPreset(setup.displayName);
  const stops = distanceStops(preset);
  const defaultIndex = stops.indexOf(preset.distanceM ?? stops[0]);
  const index = setup.distanceM
    ? stops.indexOf(setup.distanceM)
    : defaultIndex;
  const isHeadset = preset.distanceM === null;

  return (
    <>
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-xs text-zinc-400">
          Image size
          <InfoTip label="About image size">
            <p>
              Actual size shows each image pixel on one screen pixel, so a small
              image covers only part of a 4K screen.
            </p>
            <p>
              Fit screen scales the image until it reaches the screen edges.
              Enlarged flaws are easier to see.
            </p>
          </InfoTip>
        </span>
        <SegmentedControl
          label="Image size"
          options={SIZE_OPTIONS}
          value={setup.fitScreen ? "fit" : "actual"}
          onChange={(id) => onChange({ ...setup, fitScreen: id === "fit" })}
          disabled={disabled}
          className="inline-flex bg-zinc-900"
          optionClassName="px-2 py-1"
        />
      </div>

      <div className="flex items-start gap-2">
        <IntervalSlider
          id="viewing-distance"
          label="Viewing distance"
          value={index}
          min={0}
          max={stops.length - 1}
          step={1}
          labeledValues={stops
            .map((_, i) => i)
            .filter((i) => i % 2 === defaultIndex % 2)}
          formatValue={(i) => (isHeadset ? "Fixed" : `${formatMeters(stops[i])} m`)}
          formatTick={(i) => (isHeadset ? "" : formatMeters(stops[i]))}
          onChange={(i) =>
            onChange({
              ...setup,
              distanceM: i === defaultIndex ? null : stops[i],
            })
          }
          disabled={disabled || isHeadset}
          className="flex-1 min-w-0"
        />
        <span className="h-5 flex items-center">
          <InfoTip label="About viewing distance">
            <p>
              How far the eyes are from the screen. Fine flaws blend together
              from farther away.
            </p>
            <p>A headset&apos;s distance is fixed by its lenses.</p>
          </InfoTip>
        </span>
      </div>
    </>
  );
}
