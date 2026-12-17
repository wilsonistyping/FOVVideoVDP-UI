"use client";

import { useRef, useState } from "react";
import { GripVertical, Layers } from "lucide-react";
import { IntervalSlider } from "./IntervalSlider";
import type { CompareResult, MediaAsset } from "@/lib/types";

export type ViewMode = "heatmap" | "wipe" | "reference" | "test";

interface ComparisonViewerProps {
  reference: MediaAsset | null;
  test: MediaAsset | null;
  result: CompareResult | null;
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  onLoadSample: () => void;
  isLoadingSample: boolean;
}

const SLIDER_LABELS = [0, 25, 50, 75, 100];

export function ComparisonViewer({
  reference,
  test,
  result,
  viewMode,
  onViewModeChange,
  onLoadSample,
  isLoadingSample,
}: ComparisonViewerProps) {
  const [heatmapOpacity, setHeatmapOpacity] = useState(85);
  const [splitPct, setSplitPct] = useState(50);
  const frameRef = useRef<HTMLDivElement>(null);
  const draggingRef = useRef(false);

  const hasBoth = Boolean(reference && test);
  const hasAny = Boolean(reference || test);

  function updateSplitFromClientX(clientX: number) {
    const rect = frameRef.current?.getBoundingClientRect();
    if (!rect || rect.width === 0) return;
    const raw = ((clientX - rect.left) / rect.width) * 100;
    const snapped = Math.round(Math.max(0, Math.min(100, raw)) / 5) * 5;
    setSplitPct(snapped);
  }

  const tabs: { id: ViewMode; label: string; disabled: boolean }[] = [
    { id: "heatmap", label: "Heatmap", disabled: !result },
    { id: "wipe", label: "Wipe", disabled: !hasBoth },
    { id: "reference", label: "Reference", disabled: !reference },
    { id: "test", label: "Test", disabled: !test },
  ];

  const activeMode: ViewMode =
    tabs.find((t) => t.id === viewMode && !t.disabled)?.id ??
    (result ? "heatmap" : hasBoth ? "wipe" : reference ? "reference" : "test");

  return (
    <section className="flex-1 min-w-0 flex flex-col rounded-md bg-zinc-950 border border-zinc-800/90 overflow-hidden">
      {/* Inspection toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-3 py-2 bg-zinc-900/75 border-b border-zinc-800">
        <div
          role="tablist"
          aria-label="View mode"
          className="inline-flex items-center p-0.5 rounded-md bg-zinc-950 border border-zinc-800"
        >
          {tabs.map((tab) => {
            const isActive = activeMode === tab.id && hasAny;
            return (
              <button
                key={tab.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                disabled={tab.disabled}
                onClick={() => onViewModeChange(tab.id)}
                className={`px-2.5 py-1 text-xs rounded-[4px] transition-colors disabled:opacity-35 disabled:cursor-not-allowed ${
                  isActive
                    ? "bg-zinc-800 text-zinc-100 font-medium"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        {activeMode === "heatmap" && result && (
          <IntervalSlider
            id="heatmap-opacity"
            label="Opacity"
            value={heatmapOpacity}
            min={0}
            max={100}
            step={5}
            labeledValues={SLIDER_LABELS}
            onChange={setHeatmapOpacity}
          />
        )}

        {activeMode === "wipe" && hasBoth && (
          <IntervalSlider
            id="wipe-split"
            label="Split"
            value={splitPct}
            min={0}
            max={100}
            step={5}
            labeledValues={SLIDER_LABELS}
            onChange={setSplitPct}
          />
        )}
      </div>

      {/* Stage canvas */}
      <div className="flex-1 min-h-[380px] flex items-center justify-center p-4 bg-[#0d0e10] relative overflow-hidden">
        {!hasAny ? (
          <div className="flex flex-col items-center gap-3 text-center">
            <div className="w-10 h-10 rounded-md bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-500">
              <Layers className="w-5 h-5" />
            </div>
            <button
              type="button"
              disabled={isLoadingSample}
              onClick={onLoadSample}
              className="px-3 py-1.5 text-xs font-medium rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 transition-colors disabled:opacity-50"
            >
              {isLoadingSample ? "Loading sample…" : "Load sample"}
            </button>
          </div>
        ) : activeMode === "heatmap" && result && test ? (
          <div className="relative max-w-full max-h-[calc(100vh-210px)] inline-flex items-center justify-center border border-zinc-800 bg-zinc-950 shadow-2xl">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={test.objectUrl}
              alt="Test image"
              className="block max-w-full max-h-[calc(100vh-210px)] object-contain select-none"
              draggable={false}
            />
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={result.heatmapDataUrl}
              alt="FovVideoVDP visible difference heatmap"
              style={{ opacity: heatmapOpacity / 100 }}
              className="absolute inset-0 w-full h-full object-contain select-none pointer-events-none"
              draggable={false}
            />
          </div>
        ) : activeMode === "wipe" && reference && test ? (
          <div
            ref={frameRef}
            onPointerDown={(e) => {
              draggingRef.current = true;
              e.currentTarget.setPointerCapture(e.pointerId);
              updateSplitFromClientX(e.clientX);
            }}
            onPointerMove={(e) => {
              if (!draggingRef.current) return;
              updateSplitFromClientX(e.clientX);
            }}
            onPointerUp={() => {
              draggingRef.current = false;
            }}
            className="relative max-w-full max-h-[calc(100vh-210px)] inline-flex items-center justify-center border border-zinc-800 bg-zinc-950 shadow-2xl cursor-ew-resize select-none touch-none"
          >
            {/* Base layer: Test image (visible on right side of split) */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={test.objectUrl}
              alt="Test image"
              className="block max-w-full max-h-[calc(100vh-210px)] object-contain"
              draggable={false}
            />

            {/* Clipped overlay: Reference image (visible on left side of split) */}
            <div
              className="absolute inset-0 overflow-hidden"
              style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={reference.objectUrl}
                alt="Reference image"
                className="w-full h-full object-contain"
                draggable={false}
              />
            </div>

            {/* Split divider */}
            <div
              aria-hidden="true"
              className="absolute top-0 bottom-0 w-px bg-amber-400 pointer-events-none"
              style={{ left: `${splitPct}%` }}
            >
              <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-5 h-8 rounded bg-zinc-950/90 border border-amber-400/80 flex items-center justify-center text-amber-400 shadow">
                <GripVertical className="w-3 h-3" />
              </div>
            </div>

            <span className="absolute bottom-2 left-2 px-1.5 py-0.5 text-[11px] font-mono rounded bg-zinc-950/80 border border-zinc-800 text-zinc-200 pointer-events-none">
              Reference
            </span>
            <span className="absolute bottom-2 right-2 px-1.5 py-0.5 text-[11px] font-mono rounded bg-zinc-950/80 border border-zinc-800 text-zinc-200 pointer-events-none">
              Test
            </span>
          </div>
        ) : (
          <div className="relative max-w-full max-h-[calc(100vh-210px)] inline-flex items-center justify-center border border-zinc-800 bg-zinc-950 shadow-2xl">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={
                activeMode === "reference"
                  ? reference?.objectUrl
                  : test?.objectUrl
              }
              alt={activeMode === "reference" ? "Reference image" : "Test image"}
              className="block max-w-full max-h-[calc(100vh-210px)] object-contain select-none"
              draggable={false}
            />
          </div>
        )}
      </div>
    </section>
  );
}
