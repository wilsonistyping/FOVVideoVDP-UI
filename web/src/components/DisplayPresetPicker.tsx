"use client";

import { useEffect, useRef, useState } from "react";
import {
  Check,
  ChevronDown,
  Glasses,
  Monitor,
  Smartphone,
} from "lucide-react";
import { InfoTip } from "./InfoTip";
import { DISPLAY_PRESETS } from "@/lib/presets";
import type { DisplayCategory, DisplayPreset } from "@/lib/types";

interface DisplayPresetPickerProps {
  value: string;
  onChange: (presetId: string) => void;
  disabled?: boolean;
}

const CATEGORIES: DisplayCategory[] = ["Desktop", "Mobile", "VR"];

function CategoryIcon({ category }: { category: DisplayCategory }) {
  if (category === "VR") return <Glasses className="w-3.5 h-3.5 text-zinc-400" />;
  if (category === "Mobile") return <Smartphone className="w-3.5 h-3.5 text-zinc-400" />;
  return <Monitor className="w-3.5 h-3.5 text-zinc-400" />;
}

export function DisplayPresetPicker({
  value,
  onChange,
  disabled = false,
}: DisplayPresetPickerProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  const selected: DisplayPreset =
    DISPLAY_PRESETS.find((d) => d.id === value) ?? DISPLAY_PRESETS[0];

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: MouseEvent) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target as Node)
      ) {
        setOpen(false);
      }
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    document.addEventListener("mousedown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("mousedown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={containerRef} className="relative">
      <div className="flex items-center justify-between mb-1">
        <span className="text-xs text-zinc-400">Display</span>
        <InfoTip label="About display presets">
          <p>
            Sets the screen size, brightness and viewing distance the score is
            calculated for.
          </p>
          <p>
            The same flaw is easier to see on a VR headset than on a phone,
            because each pixel covers more of your vision.
          </p>
        </InfoTip>
      </div>
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => setOpen((prev) => !prev)}
        className="w-full flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-md bg-zinc-900 border border-zinc-800 hover:border-zinc-700 focus-visible:outline-none focus-visible:border-amber-400/70 transition-colors text-left disabled:opacity-50"
      >
        <div className="flex items-center gap-2 min-w-0">
          <CategoryIcon category={selected.category} />
          <div className="min-w-0">
            <div className="text-xs font-medium text-zinc-100 truncate">
              {selected.label}
            </div>
            <div className="text-[11px] text-zinc-500 truncate">
              {selected.spec}
            </div>
          </div>
        </div>
        <ChevronDown
          className={`w-3.5 h-3.5 text-zinc-400 shrink-0 transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open && (
        <div
          role="listbox"
          aria-label="Display presets"
          className="absolute z-30 mt-1 w-full max-h-72 overflow-y-auto rounded-md bg-zinc-900 border border-zinc-700 shadow-xl py-1"
        >
          {CATEGORIES.map((category) => {
            const items = DISPLAY_PRESETS.filter(
              (preset) => preset.category === category,
            );
            return (
              <div key={category} className="py-1 first:pt-0.5">
                <div className="px-2.5 py-1 text-[11px] font-medium text-zinc-500 flex items-center gap-1.5">
                  <CategoryIcon category={category} />
                  <span>{category}</span>
                </div>
                {items.map((preset) => {
                  const isSelected = preset.id === selected.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        onChange(preset.id);
                        setOpen(false);
                      }}
                      className={`w-full flex items-center justify-between gap-2 px-2.5 py-1.5 text-left transition-colors ${
                        isSelected
                          ? "bg-amber-400/10 text-amber-200"
                          : "hover:bg-zinc-800/80 text-zinc-200"
                      }`}
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-medium truncate">
                          {preset.label}
                        </div>
                        <div className="text-[11px] text-zinc-500 truncate">
                          {preset.spec}
                        </div>
                      </div>
                      {isSelected && (
                        <Check className="w-3.5 h-3.5 text-amber-400 shrink-0" />
                      )}
                    </button>
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
