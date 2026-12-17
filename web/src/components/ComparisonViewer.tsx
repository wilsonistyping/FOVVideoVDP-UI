"use client";

import { useRef, useState } from "react";
import { GripVertical, Layers, Loader2 } from "lucide-react";
import { IntervalSlider } from "./IntervalSlider";
import type {
  CompareResult,
  CompareStage,
  HeatmapMode,
  MediaAsset,
} from "@/lib/types";

export type ViewMode =
  | "side-by-side"
  | "heatmap"
  | "wipe"
  | "reference"
  | "test";

interface ComparisonViewerProps {
  reference: MediaAsset | null;
  test: MediaAsset | null;
  result: CompareResult | null;
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  onLoadSample: () => void;
  isLoadingSample: boolean;
  isRunning: boolean;
  compareStage: CompareStage | null;
  elapsedMs: number;
}

const SLIDER_LABELS = [0, 25, 50, 75, 100];

const STAGE_LABELS: Record<CompareStage, string> = {
  uploading: "Uploading",
  waking: "Waking worker",
  scoring: "Scoring",
};

function ScanOverlay() {
  return (
    <div
      aria-hidden="true"
      className="absolute inset-0 overflow-hidden pointer-events-none z-10 bg-zinc-950/20"
    >
      <div className="animate-scan-sweep absolute inset-0">
        <div className="absolute inset-x-0 bottom-0 h-14 bg-gradient-to-t from-amber-400/20 to-transparent border-b border-amber-400/80" />
      </div>
    </div>
  );
}

function SyncCrosshair({ xPct, yPct }: { xPct: number; yPct: number }) {
  return (
    <div aria-hidden="true" className="absolute inset-0 pointer-events-none z-20">
      <div
        className="absolute top-0 bottom-0 w-px bg-amber-300/65"
        style={{ left: `${xPct}%` }}
      />
      <div
        className="absolute left-0 right-0 h-px bg-amber-300/65"
        style={{ top: `${yPct}%` }}
      />
      <div
        className="absolute w-3.5 h-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border border-amber-300 shadow-[0_0_0_1px_rgba(0,0,0,0.6)]"
        style={{ left: `${xPct}%`, top: `${yPct}%` }}
      />
    </div>
  );
}

function HeatmapLegend({ mode }: { mode: HeatmapMode }) {
  const isThreshold = mode === "threshold";
  const gradient = isThreshold
    ? "linear-gradient(90deg, #3333ff 0%, #33ffff 25%, #33ff33 50%, #ffff33 75%, #ff3333 100%)"
    : "linear-gradient(90deg, #33ffff 0%, #ffffff 50%, #ffff33 100%)";

  return (
    <div className="px-3 py-1.5 bg-zinc-900/75 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[11px] text-zinc-400">
      <span className="text-zinc-300 font-medium">
        {isThreshold
          ? "Threshold heatmap (detection probability)"
          : "Supra-threshold heatmap (distortion strength)"}
      </span>
      <div className="flex items-center gap-2 font-mono tabular-nums text-[10px]">
        <span>{isThreshold ? "Not visible" : "Low"}</span>
        <span
          aria-hidden="true"
          className="inline-block w-28 sm:w-36 h-2 rounded-sm border border-zinc-700/80"
          style={{ background: gradient }}
        />
        <span>{isThreshold ? "Clearly visible" : "Strong"}</span>
      </div>
    </div>
  );
}

export function ComparisonViewer({
  reference,
  test,
  result,
  viewMode,
  onViewModeChange,
  onLoadSample,
  isLoadingSample,
  isRunning,
  compareStage,
  elapsedMs,
}: ComparisonViewerProps) {
  const [heatmapOpacity, setHeatmapOpacity] = useState(85);
  const [splitPct, setSplitPct] = useState(50);
  const [hoverPos, setHoverPos] = useState<{ xPct: number; yPct: number } | null>(
    null,
  );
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

  function handlePanePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const xPct = Math.max(
      0,
      Math.min(100, ((event.clientX - rect.left) / rect.width) * 100),
    );
    const yPct = Math.max(
      0,
      Math.min(100, ((event.clientY - rect.top) / rect.height) * 100),
    );
    setHoverPos({ xPct, yPct });
  }

  const tabs: { id: ViewMode; label: string; disabled: boolean }[] = [
    { id: "side-by-side", label: "Side-by-side", disabled: !hasBoth },
    { id: "heatmap", label: "Heatmap", disabled: !result },
    { id: "wipe", label: "Wipe", disabled: !hasBoth },
    { id: "reference", label: "Reference", disabled: !reference },
    { id: "test", label: "Test", disabled: !test },
  ];

  const activeMode: ViewMode =
    tabs.find((t) => t.id === viewMode && !t.disabled)?.id ??
    (hasBoth ? "side-by-side" : reference ? "reference" : "test");

  const showOpacitySlider =
    Boolean(result) &&
    (activeMode === "heatmap" || activeMode === "side-by-side");

  const showHeatmapLegend = showOpacitySlider && heatmapOpacity > 0 && result;

  return (
    <section className="flex-1 min-w-0 flex flex-col rounded-md bg-zinc-950 border border-zinc-800/90 overflow-hidden">
      {/* Inspection toolbar */}
      <div className="relative flex flex-wrap items-center justify-between gap-x-6 gap-y-2 px-3 py-2 bg-zinc-900/75 border-b border-zinc-800">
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

        {showOpacitySlider && (
          <IntervalSlider
            id="heatmap-opacity"
            label="Heatmap opacity"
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

        {isRunning && (
          <div
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-[2px] bg-zinc-800 overflow-hidden"
          >
            <div className="animate-progress-indeterminate h-full w-1/3 bg-amber-400" />
          </div>
        )}
      </div>

      {/* Stage canvas */}
      <div className="flex-1 min-h-[340px] flex items-center justify-center p-3 sm:p-4 bg-[#0d0e10] relative overflow-hidden">
        {!hasAny ? (
          isLoadingSample ? (
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
              <span>Loading sample…</span>
            </div>
          ) : (
            <div className="flex flex-col items-center gap-3 text-center">
              <div className="w-10 h-10 rounded-md bg-zinc-900 border border-zinc-800 flex items-center justify-center text-zinc-500">
                <Layers className="w-5 h-5" />
              </div>
              <button
                type="button"
                onClick={onLoadSample}
                className="px-3 py-1.5 text-xs font-medium rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 transition-colors"
              >
                Load sample
              </button>
            </div>
          )
        ) : activeMode === "side-by-side" && reference && test ? (
          <div className="w-full grid grid-cols-1 md:grid-cols-2 gap-3 items-center justify-items-center">
            {/* Left pane: Reference (A) */}
            <div
              onPointerMove={handlePanePointerMove}
              onPointerLeave={() => setHoverPos(null)}
              className="relative max-w-full max-h-[calc(100vh-290px)] inline-flex items-center justify-center border border-zinc-800 bg-zinc-950 shadow-2xl cursor-crosshair select-none"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={reference.objectUrl}
                alt="Reference image (A)"
                className="block max-w-full max-h-[calc(100vh-290px)] object-contain"
                draggable={false}
              />
              {hoverPos && (
                <SyncCrosshair xPct={hoverPos.xPct} yPct={hoverPos.yPct} />
              )}
              {isRunning && <ScanOverlay />}
              <span className="absolute bottom-2 left-2 px-1.5 py-0.5 text-[11px] font-mono rounded bg-zinc-950/85 border border-zinc-800 text-zinc-200 pointer-events-none z-10">
                Reference (A)
              </span>
            </div>

            {/* Right pane: Test (B) with optional Heatmap overlay */}
            <div
              onPointerMove={handlePanePointerMove}
              onPointerLeave={() => setHoverPos(null)}
              className="relative max-w-full max-h-[calc(100vh-290px)] inline-flex items-center justify-center border border-zinc-800 bg-zinc-950 shadow-2xl cursor-crosshair select-none"
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={test.objectUrl}
                alt="Test image (B)"
                className="block max-w-full max-h-[calc(100vh-290px)] object-contain"
                draggable={false}
              />
              {result && (
                /* eslint-disable-next-line @next/next/no-img-element */
                <img
                  src={result.heatmapDataUrl}
                  alt="FovVideoVDP visible difference heatmap"
                  style={{ opacity: heatmapOpacity / 100 }}
                  className="absolute inset-0 w-full h-full object-contain pointer-events-none"
                  draggable={false}
                />
              )}
              {hoverPos && (
                <SyncCrosshair xPct={hoverPos.xPct} yPct={hoverPos.yPct} />
              )}
              {isRunning && <ScanOverlay />}
              <span className="absolute bottom-2 left-2 px-1.5 py-0.5 text-[11px] font-mono rounded bg-zinc-950/85 border border-zinc-800 text-zinc-200 pointer-events-none z-10">
                {result && heatmapOpacity > 0
                  ? `Test (B) + Heatmap (${heatmapOpacity}%)`
                  : "Test (B)"}
              </span>
            </div>
          </div>
        ) : activeMode === "heatmap" && result && test ? (
          <div className="relative max-w-full max-h-[calc(100vh-290px)] inline-flex items-center justify-center border border-zinc-800 bg-zinc-950 shadow-2xl">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={test.objectUrl}
              alt="Test image"
              className="block max-w-full max-h-[calc(100vh-290px)] object-contain select-none"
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
            {isRunning && <ScanOverlay />}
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
            className="relative max-w-full max-h-[calc(100vh-290px)] inline-flex items-center justify-center border border-zinc-800 bg-zinc-950 shadow-2xl cursor-ew-resize select-none touch-none"
          >
            {/* Base layer: Test image (visible on right side of split) */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={test.objectUrl}
              alt="Test image"
              className="block max-w-full max-h-[calc(100vh-290px)] object-contain"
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

            {isRunning && <ScanOverlay />}

            {/* Split divider */}
            <div
              aria-hidden="true"
              className="absolute top-0 bottom-0 w-px bg-amber-400 pointer-events-none z-10"
              style={{ left: `${splitPct}%` }}
            >
              <div className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-5 h-8 rounded bg-zinc-950/90 border border-amber-400/80 flex items-center justify-center text-amber-400 shadow">
                <GripVertical className="w-3 h-3" />
              </div>
            </div>

            <span className="absolute bottom-2 left-2 px-1.5 py-0.5 text-[11px] font-mono rounded bg-zinc-950/80 border border-zinc-800 text-zinc-200 pointer-events-none z-10">
              Reference (A)
            </span>
            <span className="absolute bottom-2 right-2 px-1.5 py-0.5 text-[11px] font-mono rounded bg-zinc-950/80 border border-zinc-800 text-zinc-200 pointer-events-none z-10">
              Test (B)
            </span>
          </div>
        ) : (
          <div className="relative max-w-full max-h-[calc(100vh-290px)] inline-flex items-center justify-center border border-zinc-800 bg-zinc-950 shadow-2xl">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img
              src={
                activeMode === "reference"
                  ? reference?.objectUrl
                  : test?.objectUrl
              }
              alt={activeMode === "reference" ? "Reference image" : "Test image"}
              className="block max-w-full max-h-[calc(100vh-290px)] object-contain select-none"
              draggable={false}
            />
            {isRunning && <ScanOverlay />}
          </div>
        )}

        {isRunning && (
          <div
            role="status"
            aria-live="polite"
            className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-zinc-950/95 border border-zinc-700/90 shadow-xl text-xs text-zinc-100 backdrop-blur-sm"
          >
            <Loader2 className="w-3.5 h-3.5 text-amber-400 animate-spin shrink-0" />
            <span className="font-medium">
              {STAGE_LABELS[compareStage ?? "scoring"]}
            </span>
            <span className="text-zinc-600">·</span>
            <span className="font-mono tabular-nums text-zinc-300">
              {(elapsedMs / 1000).toFixed(1)} s
            </span>
          </div>
        )}
      </div>

      {showHeatmapLegend && <HeatmapLegend mode={result.heatmapMode} />}
    </section>
  );
}
