"use client";

import { useRef, useState, type ReactNode } from "react";
import { GripVertical, Layers, Loader2 } from "lucide-react";
import { clampShare, GazeRing } from "./GazeRing";
import { HeatmapCanvas, useDecodedMap, useGazeMap } from "./HeatmapCanvas";
import { HeatmapScale } from "./HeatmapScale";
import { InfoTip } from "./InfoTip";
import { IntervalSlider } from "./IntervalSlider";
import { SegmentedControl } from "./SegmentedControl";
import { shareOfWidth } from "@/lib/gaze";
import { jodAt } from "@/lib/heatmap";
import type {
  CompareResult,
  CompareStage,
  GazePoint,
  HeatmapMode,
  MediaAsset,
} from "@/lib/types";

export type ViewMode = "wipe" | "side-by-side" | "reference" | "test";

interface ComparisonViewerProps {
  reference: MediaAsset | null;
  test: MediaAsset | null;
  result: CompareResult | null;
  heatmapMode: HeatmapMode;
  /** Null while the score covers looking everywhere. */
  gaze: GazePoint | null;
  gazeJod: number | null;
  onGazeToggle: (on: boolean) => void;
  onGazeMove: (gaze: GazePoint) => void;
  viewMode: ViewMode;
  onViewModeChange: (mode: ViewMode) => void;
  onLoadSample: () => void;
  isLoadingSample: boolean;
  isRunning: boolean;
  compareStage: CompareStage | null;
  elapsedMs: number;
}

// The sharpest part of vision spans about this many degrees.
const RING_DEGREES = 2;
const DEFAULT_RING_SHARE = 0.08;

const SLIDER_LABELS = [0, 25, 50, 75, 100];

const STAGE_LABELS: Record<CompareStage, string> = {
  uploading: "Uploading",
  waking: "Waking worker",
  scoring: "Scoring",
};

// Viewport height minus everything stacked around the image on desktop:
// header, score, toolbar, heatmap bar, page footer and their gaps.
const FRAME_CLASS =
  "relative max-w-full inline-flex items-center justify-center bg-zinc-950 select-none";
const IMAGE_CLASS =
  "block max-w-full max-h-[max(280px,calc(100vh-306px))] object-contain";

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

function ImageTag({
  side = "left",
  children,
}: {
  side?: "left" | "right";
  children: ReactNode;
}) {
  return (
    <span
      className={`absolute bottom-2 ${side === "left" ? "left-2" : "right-2"} px-1.5 py-0.5 text-[11px] rounded bg-zinc-950/85 text-zinc-200 pointer-events-none z-10`}
    >
      {children}
    </span>
  );
}

function withScore(label: string, jod: number | null | undefined) {
  return jod == null ? label : `${label} ${jod.toFixed(2)}`;
}

function clampPct(value: number) {
  return Math.max(0, Math.min(100, value));
}

export function ComparisonViewer({
  reference,
  test,
  result,
  heatmapMode,
  gaze,
  gazeJod,
  onGazeToggle,
  onGazeMove,
  viewMode,
  onViewModeChange,
  onLoadSample,
  isLoadingSample,
  isRunning,
  compareStage,
  elapsedMs,
}: ComparisonViewerProps) {
  const [showHeatmap, setShowHeatmap] = useState(true);
  const [heatmapOpacity, setHeatmapOpacity] = useState(75);
  const [splitPct, setSplitPct] = useState(50);
  const [hoverPos, setHoverPos] = useState<{ xPct: number; yPct: number } | null>(
    null,
  );
  const draggingRef = useRef(false);

  const hasBoth = Boolean(reference && test);
  const hasAny = Boolean(reference || test);

  // Also called from the divider handle, so measure the frame rather than the target.
  function moveSplit(event: React.PointerEvent<HTMLDivElement>) {
    const frame = event.currentTarget.closest("[data-frame]");
    if (!frame) return;
    const rect = frame.getBoundingClientRect();
    if (rect.width === 0) return;
    const raw = ((event.clientX - rect.left) / rect.width) * 100;
    setSplitPct(Math.round(clampPct(raw) / 5) * 5);
  }

  function moveGaze(event: React.PointerEvent<HTMLDivElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    onGazeMove({
      x: clampShare((event.clientX - rect.left) / rect.width),
      y: clampShare((event.clientY - rect.top) / rect.height),
    });
  }

  /** Press and drag that keeps following the pointer outside the element. */
  function dragHandlers(
    onDrag: (event: React.PointerEvent<HTMLDivElement>) => void,
  ) {
    return {
      onPointerDown: (event: React.PointerEvent<HTMLDivElement>) => {
        if (event.button !== 0) return;
        event.stopPropagation();
        draggingRef.current = true;
        event.currentTarget.setPointerCapture(event.pointerId);
        onDrag(event);
      },
      onPointerMove: (event: React.PointerEvent<HTMLDivElement>) => {
        // Keeps a drag on the divider handle from also moving the gaze.
        event.stopPropagation();
        if (draggingRef.current) onDrag(event);
        handlePanePointerMove(event);
      },
      onLostPointerCapture: () => {
        draggingRef.current = false;
      },
      onPointerLeave: () => setHoverPos(null),
    };
  }

  function handlePanePointerMove(event: React.PointerEvent<HTMLDivElement>) {
    const frame = event.currentTarget.closest("[data-frame]");
    if (!frame) return;
    const rect = frame.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    setHoverPos({
      xPct: clampPct(((event.clientX - rect.left) / rect.width) * 100),
      yPct: clampPct(((event.clientY - rect.top) / rect.height) * 100),
    });
  }

  const tabs: { id: ViewMode; label: string; disabled: boolean }[] = [
    { id: "wipe", label: "Wipe", disabled: !hasBoth },
    { id: "side-by-side", label: "Side by side", disabled: !hasBoth },
    { id: "reference", label: "Reference (A)", disabled: !reference },
    { id: "test", label: "Test (B)", disabled: !test },
  ];

  const activeMode: ViewMode =
    tabs.find((t) => t.id === viewMode && !t.disabled)?.id ??
    (reference ? "reference" : "test");

  const heatmapAvailable = Boolean(result) && activeMode !== "reference";
  const heatmapVisible =
    heatmapAvailable && showHeatmap && heatmapOpacity > 0;
  const baseMap = useDecodedMap(result?.map ?? null, test?.objectUrl ?? null);
  const gazeMap = useGazeMap(
    baseMap,
    gaze && result ? result.gaze : null,
    heatmapVisible ? gaze : null,
  );
  const map = gaze ? gazeMap : baseMap;
  const ring = gaze && (
    <GazeRing
      gaze={gaze}
      widthShare={
        result?.gaze
          ? shareOfWidth(result.gaze, RING_DEGREES)
          : DEFAULT_RING_SHARE
      }
      onChange={onGazeMove}
    />
  );
  const hoverJod =
    map && hoverPos && heatmapVisible
      ? jodAt(map, hoverPos.xPct / 100, hoverPos.yPct / 100)
      : null;
  const testTag = heatmapVisible ? "Test (B) + heatmap" : "Test (B)";

  const paneHandlers = gaze
    ? dragHandlers(moveGaze)
    : {
        onPointerMove: handlePanePointerMove,
        onPointerLeave: () => setHoverPos(null),
      };

  // The heatmap is a layer on Test (B), so every view draws the two together.
  const testImage = test && (
    <>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img
        src={test.objectUrl}
        alt="Test image (B)"
        className={IMAGE_CLASS}
        draggable={false}
      />
      {heatmapVisible && map && (
        <HeatmapCanvas map={map} mode={heatmapMode} opacity={heatmapOpacity} />
      )}
    </>
  );

  const referenceImage = reference && (
    /* eslint-disable-next-line @next/next/no-img-element */
    <img
      src={reference.objectUrl}
      alt="Reference image (A)"
      className={IMAGE_CLASS}
      draggable={false}
    />
  );

  return (
    <section className="flex-1 min-w-0 flex flex-col rounded-md bg-zinc-950 border border-zinc-800/90 overflow-hidden">
      <div className="relative flex flex-wrap items-center justify-between gap-x-6 gap-y-1 px-3 py-1.5 bg-zinc-900/75 border-b border-zinc-800">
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
                className={`px-2.5 py-1 text-xs whitespace-nowrap rounded-[4px] transition-colors disabled:opacity-35 disabled:cursor-not-allowed ${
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

        <div className="flex items-center gap-2 text-xs text-zinc-400">
          Gaze
          <SegmentedControl
            label="Gaze"
            options={[
              { id: "everywhere", label: withScore("Everywhere", result?.jod) },
              { id: "point", label: withScore("One point", gazeJod) },
            ]}
            value={gaze ? "point" : "everywhere"}
            onChange={(id) => onGazeToggle(id === "point")}
            disabled={!hasBoth || isRunning}
            className="inline-flex bg-zinc-950"
            optionClassName="px-2.5 py-1 tabular-nums"
          />
          <InfoTip label="About gaze">
            <p>
              <strong className="font-medium text-zinc-100">Everywhere</strong>{" "}
              scores every spot as if someone looks straight at it.
            </p>
            <p>
              <strong className="font-medium text-zinc-100">One point</strong>{" "}
              scores the image for someone looking at the ring. Vision gets less
              sharp away from it, so flaws there count less.
            </p>
            <p>
              The ring is 2° wide, about the area seen sharply. Drag it or use
              the arrow keys.
            </p>
          </InfoTip>
        </div>

        {/* Hidden rather than removed outside Wipe, so the image never moves. */}
        <IntervalSlider
          inline
          id="wipe-split"
          label="Split"
          value={splitPct}
          min={0}
          max={100}
          step={5}
          labeledValues={SLIDER_LABELS}
          formatTick={(v) => `${v}`}
          onChange={setSplitPct}
          disabled={!hasBoth}
          className={`w-[280px] ${activeMode === "wipe" ? "" : "invisible"}`}
        />

        {isRunning && (
          <div
            aria-hidden="true"
            className="absolute inset-x-0 bottom-0 h-[2px] bg-zinc-800 overflow-hidden"
          >
            <div className="animate-progress-indeterminate h-full w-1/3 bg-amber-400" />
          </div>
        )}
      </div>

      <div className="flex-1 min-h-[300px] flex items-center justify-center p-3 bg-[#0d0e10] relative overflow-hidden">
        {!hasAny ? (
          isLoadingSample ? (
            <div className="flex items-center gap-2 text-xs text-zinc-400">
              <Loader2 className="w-4 h-4 animate-spin text-amber-400" />
              <span>Loading sample…</span>
            </div>
          ) : (
            <button
              type="button"
              onClick={onLoadSample}
              className="inline-flex items-center gap-2 px-3 py-1.5 text-xs font-medium rounded-md bg-zinc-800 hover:bg-zinc-700 text-zinc-100 border border-zinc-700 transition-colors"
            >
              <Layers className="w-3.5 h-3.5 text-zinc-400" />
              Load sample
            </button>
          )
        ) : activeMode === "wipe" ? (
          <div
            data-frame
            {...dragHandlers(gaze ? moveGaze : moveSplit)}
            className={`${FRAME_CLASS} ${gaze ? "cursor-crosshair touch-none" : "cursor-ew-resize touch-pan-y"}`}
          >
            {testImage}
            <div
              className="absolute inset-0"
              style={{ clipPath: `inset(0 ${100 - splitPct}% 0 0)` }}
            >
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img
                src={reference?.objectUrl}
                alt="Reference image (A)"
                className="w-full h-full object-contain"
                draggable={false}
              />
            </div>

            {isRunning && <ScanOverlay />}

            <div
              aria-hidden="true"
              className="absolute top-0 bottom-0 w-px bg-amber-400 pointer-events-none z-20"
              style={{ left: `${splitPct}%` }}
            >
              <div
                {...dragHandlers(moveSplit)}
                className="absolute top-1/2 -translate-x-1/2 -translate-y-1/2 w-5 h-8 rounded bg-zinc-950/90 border border-amber-400/80 flex items-center justify-center text-amber-400 pointer-events-auto cursor-ew-resize touch-none"
              >
                <GripVertical className="w-3 h-3" />
              </div>
            </div>

            {ring}
            {splitPct > 0 && <ImageTag>Reference (A)</ImageTag>}
            {splitPct < 100 && <ImageTag side="right">{testTag}</ImageTag>}
          </div>
        ) : activeMode === "side-by-side" ? (
          <div className="w-full grid grid-cols-1 md:grid-cols-2 gap-3 items-center justify-items-center">
            {[
              { image: referenceImage, tag: "Reference (A)" },
              { image: testImage, tag: testTag },
            ].map(({ image, tag }, index) => (
              <div
                key={index}
                data-frame
                {...paneHandlers}
                className={`${FRAME_CLASS} cursor-crosshair ${gaze ? "touch-none" : ""}`}
              >
                {image}
                {hoverPos && !gaze && <SyncCrosshair {...hoverPos} />}
                {ring}
                {isRunning && <ScanOverlay />}
                <ImageTag>{tag}</ImageTag>
              </div>
            ))}
          </div>
        ) : (
          <div
            data-frame
            {...paneHandlers}
            className={`${FRAME_CLASS} ${gaze ? "cursor-crosshair touch-none" : ""}`}
          >
            {activeMode === "reference" ? referenceImage : testImage}
            {ring}
            {isRunning && <ScanOverlay />}
          </div>
        )}

        {isRunning && (
          <div
            role="status"
            className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 inline-flex items-center gap-2 px-3 py-1.5 rounded-md bg-zinc-950/95 border border-zinc-700/90 text-xs text-zinc-100"
          >
            <Loader2 className="w-3.5 h-3.5 text-amber-400 animate-spin shrink-0" />
            <span className="font-medium">
              {STAGE_LABELS[compareStage ?? "scoring"]}
            </span>
            <span aria-hidden="true" className="tabular-nums text-zinc-300">
              {(elapsedMs / 1000).toFixed(1)} s
            </span>
          </div>
        )}
      </div>

      <div className="px-3 py-1.5 bg-zinc-900/75 border-t border-zinc-800 flex flex-wrap items-center justify-between gap-x-6 gap-y-1">
        <div className="flex items-center gap-2 text-xs">
          <button
            type="button"
            role="switch"
            aria-checked={heatmapVisible}
            aria-label="Heatmap on Test (B)"
            disabled={!heatmapAvailable}
            onClick={() => {
              if (heatmapOpacity === 0) {
                setHeatmapOpacity(75);
                setShowHeatmap(true);
              } else {
                setShowHeatmap(!showHeatmap);
              }
            }}
            className="group inline-flex items-center gap-2 text-zinc-200 disabled:text-zinc-500 disabled:cursor-not-allowed"
          >
            <span
              className={`w-7 h-4 p-0.5 rounded-full transition-colors ${
                heatmapVisible ? "bg-amber-400" : "bg-zinc-700"
              }`}
            >
              <span
                className={`block w-3 h-3 rounded-full transition-transform ${
                  heatmapVisible
                    ? "translate-x-3 bg-zinc-950"
                    : "bg-zinc-300 group-disabled:bg-zinc-500"
                }`}
              />
            </span>
            Heatmap on Test (B)
          </button>
          <InfoTip label="About the heatmap">
            <p>
              Colors each spot on Test (B) by how much it visibly differs from
              the same spot on Reference (A).
            </p>
            <p>
              Point at the image to read the difference there, in JOD. The
              colors stop changing at 1.
            </p>
            <HeatmapScale mode={heatmapMode} />
          </InfoTip>
        </div>

        <div
          className={`flex items-center gap-2.5 text-[11px] ${heatmapVisible ? "" : "opacity-40"}`}
        >
          <HeatmapScale mode={heatmapMode} jod={hoverJod} className="w-[230px]" />
          <span className="w-14 tabular-nums text-zinc-200">
            {hoverJod !== null && `${hoverJod.toFixed(2)} JOD`}
          </span>
        </div>

        <IntervalSlider
          inline
          id="heatmap-opacity"
          label="Opacity"
          value={heatmapOpacity}
          min={0}
          max={100}
          step={5}
          labeledValues={SLIDER_LABELS}
          formatTick={(v) => `${v}`}
          onChange={setHeatmapOpacity}
          disabled={!heatmapAvailable || !showHeatmap}
          className="w-[280px]"
        />
      </div>
    </section>
  );
}
