"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  AlertCircle,
  ArrowLeftRight,
  Loader2,
  Play,
} from "lucide-react";
import { ComparisonViewer, type ViewMode } from "./ComparisonViewer";
import { DegradeControls } from "./DegradeControls";
import { DisplayPresetPicker } from "./DisplayPresetPicker";
import { HeatmapScale } from "./HeatmapScale";
import { InfoTip } from "./InfoTip";
import { JodReadout } from "./JodReadout";
import { MediaDropzone } from "./MediaDropzone";
import { SegmentedControl } from "./SegmentedControl";
import { ViewingControls } from "./ViewingControls";
import {
  checkWebpEncodingSupport,
  DEFAULT_DEGRADATION,
  degradeImage,
  summarizeDegradation,
  type DegradationConfig,
} from "@/lib/degrade";
import { BUILD_HEADER, BUILD_ID } from "@/lib/build";
import { scoreAt, unpackGaze } from "@/lib/gaze";
import type {
  CompareResult,
  CompareStage,
  CompareStreamEvent,
  GazePoint,
  HeatmapMode,
  MediaAsset,
  ViewingSetup,
} from "@/lib/types";

type TestSourceMode = "degrade" | "upload";

// On the Test side, clear of the wipe handle in the middle.
const FIRST_GAZE: GazePoint = { x: 0.75, y: 0.5 };

const HEATMAP_OPTIONS = [
  { id: "threshold", label: "Threshold" },
  { id: "supra-threshold", label: "Supra-threshold" },
] as const;

/** Scores for the current image pair, by setup, so going back costs no run. */
type Results = ReadonlyMap<string, CompareResult>;
const NO_RESULTS: Results = new Map();
const MAX_RESULTS = 12;

function setupKey({ displayName, distanceM, fitScreen }: ViewingSetup) {
  return `${displayName}|${distanceM ?? ""}|${fitScreen}`;
}

function loadImageElement(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Could not decode image."));
    img.src = src;
  });
}

function loadAssetFromFile(file: File): Promise<MediaAsset> {
  return new Promise((resolve, reject) => {
    const objectUrl = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      resolve({
        file,
        objectUrl,
        width: img.naturalWidth,
        height: img.naturalHeight,
      });
    };
    img.onerror = () => {
      URL.revokeObjectURL(objectUrl);
      reject(new Error(`Could not read ${file.name} as an image.`));
    };
    img.src = objectUrl;
  });
}

async function fetchSampleReference(): Promise<MediaAsset> {
  const refRes = await fetch("/samples/reference.png");
  if (!refRes.ok) {
    throw new Error("Sample image unavailable.");
  }
  const refBlob = await refRes.blob();
  const refFile = new File([refBlob], "bridge-reference.png", {
    type: "image/png",
  });
  return loadAssetFromFile(refFile);
}

export function CompareWorkbench() {
  const [reference, setReference] = useState<MediaAsset | null>(null);
  const [test, setTest] = useState<MediaAsset | null>(null);
  const [testSource, setTestSource] = useState<TestSourceMode>("degrade");
  const [degradation, setDegradation] =
    useState<DegradationConfig>(DEFAULT_DEGRADATION);
  const [supportsWebp, setSupportsWebp] = useState(true);
  const [isGeneratingTest, setIsGeneratingTest] = useState(false);
  const [testDragging, setTestDragging] = useState(false);
  const [setup, setSetup] = useState<ViewingSetup>({
    displayName: "standard_4k",
    distanceM: null,
    fitScreen: false,
  });
  const [heatmapMode, setHeatmapMode] = useState<HeatmapMode>("threshold");
  const [viewMode, setViewMode] = useState<ViewMode>("wipe");
  const [results, setResults] = useState<Results>(NO_RESULTS);
  const [gazeOn, setGazeOn] = useState(false);
  const [gazePoint, setGazePoint] = useState<GazePoint>(FIRST_GAZE);
  const scored = results.get(setupKey(setup)) ?? null;
  // One gaze pass covers every gaze point, so only a setup without one needs a run.
  const result = gazeOn && !scored?.gaze ? null : scored;
  const gazeTable = useMemo(
    () => (gazeOn && result?.gaze ? unpackGaze(result.gaze) : null),
    [gazeOn, result],
  );
  const gazeJod = useMemo(
    () => (gazeTable ? scoreAt(gazeTable, gazePoint) : null),
    [gazeTable, gazePoint],
  );
  const [error, setError] = useState<string | null>(null);
  const [isRunning, setIsRunning] = useState(false);
  const [compareStage, setCompareStage] = useState<CompareStage | null>(null);
  const [elapsedMs, setElapsedMs] = useState(0);
  const [isLoadingSample, setIsLoadingSample] = useState(true);

  const degradedCopy =
    reference && test?.madeFrom?.referenceUrl === reference.objectUrl
      ? test.madeFrom
      : null;
  const degradedIsCurrent = degradedCopy?.degradation === degradation;

  const objectUrlsRef = useRef<Set<string>>(new Set());
  const compareAbortRef = useRef<AbortController | null>(null);
  const degradeJobRef = useRef(0);
  const cachedRefImageRef = useRef<HTMLImageElement | null>(null);
  const lastDegradedRefUrlRef = useRef<string | null>(null);

  useEffect(() => {
    const urls = objectUrlsRef.current;
    return () => {
      compareAbortRef.current?.abort();
      urls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, []);

  useEffect(() => {
    if (!checkWebpEncodingSupport()) {
      queueMicrotask(() => setSupportsWebp(false));
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetchSampleReference()
      .then((refAsset) => {
        if (cancelled) {
          URL.revokeObjectURL(refAsset.objectUrl);
          return;
        }
        objectUrlsRef.current.add(refAsset.objectUrl);
        setReference(refAsset);
      })
      .catch((err) => {
        if (cancelled) return;
        setError(
          err instanceof Error ? err.message : "Could not load sample image.",
        );
      })
      .finally(() => {
        if (!cancelled) setIsLoadingSample(false);
      });

    return () => {
      cancelled = true;
    };
  }, []);

  /** Call when either image changes. A run still going would score the old pair. */
  const clearResults = useCallback(() => {
    compareAbortRef.current?.abort();
    setResults(NO_RESULTS);
  }, []);

  useEffect(() => {
    if (testSource !== "degrade" || !reference || degradedIsCurrent) return;

    let cancelled = false;
    const jobId = ++degradeJobRef.current;
    const delayMs =
      lastDegradedRefUrlRef.current === reference.objectUrl ? 90 : 0;

    const timer = window.setTimeout(async () => {
      setIsGeneratingTest(true);
      try {
        let sourceImg = cachedRefImageRef.current;
        if (!sourceImg || sourceImg.dataset.url !== reference.objectUrl) {
          sourceImg = await loadImageElement(reference.objectUrl);
          sourceImg.dataset.url = reference.objectUrl;
          cachedRefImageRef.current = sourceImg;
        }
        if (cancelled || jobId !== degradeJobRef.current) return;

        const file = await degradeImage(
          sourceImg,
          reference.file.name,
          degradation,
        );
        const asset = await loadAssetFromFile(file);
        if (cancelled || jobId !== degradeJobRef.current) {
          URL.revokeObjectURL(asset.objectUrl);
          return;
        }

        lastDegradedRefUrlRef.current = reference.objectUrl;
        setTest((prev) => {
          if (prev) {
            URL.revokeObjectURL(prev.objectUrl);
            objectUrlsRef.current.delete(prev.objectUrl);
          }
          objectUrlsRef.current.add(asset.objectUrl);
          return {
            ...asset,
            madeFrom: { referenceUrl: reference.objectUrl, degradation },
          };
        });
        clearResults();
        setError(null);
      } catch (err) {
        if (!cancelled && jobId === degradeJobRef.current) {
          setError(
            err instanceof Error
              ? err.message
              : "Could not generate degraded image.",
          );
        }
      } finally {
        if (!cancelled && jobId === degradeJobRef.current) {
          setIsGeneratingTest(false);
        }
      }
    }, delayMs);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      setIsGeneratingTest(false);
    };
  }, [testSource, reference, degradation, degradedIsCurrent, clearResults]);

  useEffect(() => {
    if (!isRunning) return;
    const started = performance.now();
    const id = window.setInterval(() => {
      setElapsedMs(performance.now() - started);
    }, 100);
    return () => window.clearInterval(id);
  }, [isRunning]);

  function replaceSlot(
    current: MediaAsset | null,
    next: MediaAsset | null,
    setter: (asset: MediaAsset | null) => void,
  ) {
    if (current) {
      URL.revokeObjectURL(current.objectUrl);
      objectUrlsRef.current.delete(current.objectUrl);
    }
    if (next) {
      objectUrlsRef.current.add(next.objectUrl);
    }
    setter(next);
    clearResults();
    setError(null);
  }

  async function handleSelectReference(file: File) {
    try {
      const asset = await loadAssetFromFile(file);
      replaceSlot(reference, asset, setReference);
      // The Degrade tab makes a new copy itself. Elsewhere the old one is stale.
      if (degradedCopy && testSource === "upload") {
        replaceSlot(test, null, setTest);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load image.");
    }
  }

  function handleClearReference() {
    replaceSlot(reference, null, setReference);
    if (testSource === "degrade" || degradedCopy) {
      replaceSlot(test, null, setTest);
    }
  }

  async function handleSelectTest(file: File) {
    try {
      const asset = await loadAssetFromFile(file);
      setTestSource("upload");
      replaceSlot(test, asset, setTest);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load image.");
    }
  }

  function handleTestSourceChange(next: TestSourceMode) {
    if (next === testSource) return;
    lastDegradedRefUrlRef.current = null;
    setTestSource(next);
  }

  function handleSwap() {
    if (!reference && !test) return;
    const prevRef = reference;
    const prevTest = test;
    setTestSource(
      prevTest && prevRef?.madeFrom?.referenceUrl === prevTest.objectUrl
        ? "degrade"
        : "upload",
    );
    setReference(prevTest);
    setTest(prevRef);
    clearResults();
    setError(null);
  }

  async function handleLoadSample() {
    setIsLoadingSample(true);
    setError(null);
    try {
      const refAsset = await fetchSampleReference();
      lastDegradedRefUrlRef.current = null;
      setTestSource("degrade");
      setDegradation(DEFAULT_DEGRADATION);
      replaceSlot(reference, refAsset, setReference);
    } catch (err) {
      setError(
        err instanceof Error ? err.message : "Could not load sample image.",
      );
    } finally {
      setIsLoadingSample(false);
    }
  }

  const dimensionMismatch =
    reference &&
    test &&
    (reference.width !== test.width || reference.height !== test.height)
      ? `Image dimensions must match. Reference is ${reference.width}×${reference.height}, test is ${test.width}×${test.height}.`
      : null;

  const canCompare = Boolean(
    reference &&
      test &&
      !dimensionMismatch &&
      !isRunning &&
      !isGeneratingTest &&
      !result,
  );

  function handleCancelCompare() {
    compareAbortRef.current?.abort();
  }

  function storeResult(next: CompareResult) {
    setResults((prev) => {
      const entries = [...prev].filter(([key]) => key !== setupKey(setup));
      return new Map([
        ...entries.slice(1 - MAX_RESULTS),
        [setupKey(setup), next],
      ]);
    });
  }

  function handleGazeChange(on: boolean) {
    setGazeOn(on);
    if (on && scored && !scored.gaze) handleCompare(true);
  }

  async function handleCompare(withGaze = gazeOn) {
    if (!reference || !test || dimensionMismatch) return;
    compareAbortRef.current?.abort();
    const controller = new AbortController();
    compareAbortRef.current = controller;

    setIsRunning(true);
    setCompareStage("uploading");
    setElapsedMs(0);
    setError(null);

    try {
      const formData = new FormData();
      formData.append("reference", reference.file);
      formData.append("test", test.file);
      formData.append("display_name", setup.displayName);
      if (setup.distanceM) {
        formData.append("distance_m", String(setup.distanceM));
      }
      formData.append("fit_screen", String(setup.fitScreen));
      if (withGaze) formData.append("gaze", "true");

      const response = await fetch("/api/compare", {
        method: "POST",
        body: formData,
        headers: {
          Accept: "application/x-ndjson",
          [BUILD_HEADER]: BUILD_ID,
        },
        signal: controller.signal,
      });

      const contentType = response.headers.get("content-type") ?? "";
      if (!response.ok || !contentType.includes("application/x-ndjson")) {
        const payload = await response.json().catch(() => null);
        if (!response.ok) {
          throw new Error(
            (payload && typeof payload.error === "string" && payload.error) ||
              `Comparison failed (HTTP ${response.status}).`,
          );
        }
        storeResult(payload as CompareResult);
        return;
      }

      if (!response.body) {
        throw new Error("Empty comparison response.");
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let completed: CompareResult | null = null;

      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        let newlineIdx = buffer.indexOf("\n");
        while (newlineIdx !== -1) {
          const line = buffer.slice(0, newlineIdx).trim();
          buffer = buffer.slice(newlineIdx + 1);
          if (line) {
            const event = JSON.parse(line) as CompareStreamEvent;
            if (event.type === "status") {
              setCompareStage(event.stage);
            } else if (event.type === "error") {
              throw new Error(event.error || "Comparison failed.");
            } else if (event.type === "result") {
              completed = event.data;
            }
          }
          newlineIdx = buffer.indexOf("\n");
        }
      }

      const trailing = buffer.trim();
      if (trailing) {
        const event = JSON.parse(trailing) as CompareStreamEvent;
        if (event.type === "error") {
          throw new Error(event.error || "Comparison failed.");
        } else if (event.type === "result") {
          completed = event.data;
        }
      }

      if (!completed) {
        throw new Error("Comparison ended before returning a result.");
      }

      storeResult(completed);
    } catch (err) {
      if (
        controller.signal.aborted ||
        (err instanceof DOMException && err.name === "AbortError")
      ) {
        return;
      }
      setError(err instanceof Error ? err.message : "Comparison failed.");
    } finally {
      if (compareAbortRef.current === controller) {
        compareAbortRef.current = null;
      }
      setIsRunning(false);
      setCompareStage(null);
    }
  }

  return (
    <div className="flex-1 flex flex-col min-h-0">
      {/* Header bar */}
      <header className="h-11 px-4 border-b border-zinc-800/90 bg-zinc-950 flex items-center justify-between gap-4 shrink-0">
        <h1 className="text-sm font-semibold tracking-tight text-zinc-100">
          FOVVideoVDP UI
        </h1>

        <div className="flex items-center gap-2">
          <button
            type="button"
            disabled={(!reference && !test) || isRunning}
            onClick={handleSwap}
            className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs rounded-md bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-800 transition-colors disabled:opacity-40"
          >
            <ArrowLeftRight className="w-3.5 h-3.5 text-zinc-400" />
            Swap
          </button>
        </div>
      </header>

      {/* Main two-column workbench */}
      <main className="flex-1 min-h-0 flex flex-col lg:flex-row gap-3 p-3">
        <aside className="w-full lg:w-[316px] shrink-0 flex flex-col gap-2.5">
          <div className="rounded-md bg-zinc-950 border border-zinc-800/90 p-2.5 flex flex-col gap-2.5">
            <MediaDropzone
              label="Reference"
              asset={reference}
              onSelectFile={handleSelectReference}
              onClear={handleClearReference}
              disabled={isRunning}
            />

            {/* Test slot: degrade from reference or upload a custom test file */}
            <div className="flex flex-col gap-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-zinc-300 font-medium">Test</span>
                <div
                  role="radiogroup"
                  aria-label="Test image source"
                  className="inline-flex p-0.5 rounded bg-zinc-900 border border-zinc-800"
                >
                  {(
                    [
                      { id: "degrade", label: "Degrade" },
                      { id: "upload", label: "Upload" },
                    ] as const
                  ).map((option) => {
                    const active = testSource === option.id;
                    return (
                      <button
                        key={option.id}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        disabled={isRunning}
                        onClick={() => handleTestSourceChange(option.id)}
                        className={`px-2 py-0.5 text-[11px] rounded-[3px] transition-colors disabled:opacity-40 ${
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

              {testSource === "upload" ? (
                <MediaDropzone
                  label="Test"
                  hideHeader
                  asset={degradedCopy ? null : test}
                  onSelectFile={handleSelectTest}
                  onClear={() => replaceSlot(test, null, setTest)}
                  disabled={isRunning}
                />
              ) : (
                <>
                  {test && (
                    <div
                      onDragOver={(e) => {
                        e.preventDefault();
                        if (!isRunning) setTestDragging(true);
                      }}
                      onDragLeave={() => setTestDragging(false)}
                      onDrop={(e) => {
                        e.preventDefault();
                        setTestDragging(false);
                        const file = e.dataTransfer.files?.[0];
                        if (!isRunning && file) handleSelectTest(file);
                      }}
                      className={`flex items-center gap-2.5 p-1.5 rounded-md bg-zinc-900 border transition-colors ${
                        testDragging ? "border-amber-400" : "border-zinc-800"
                      }`}
                    >
                      <div className="relative w-12 h-9 shrink-0">
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={test.objectUrl}
                          alt="Degraded test preview"
                          className="w-12 h-9 object-cover rounded-[3px] bg-zinc-950 border border-zinc-800"
                        />
                        {isGeneratingTest && (
                          <div className="absolute inset-0 bg-zinc-950/65 rounded-[3px] flex items-center justify-center">
                            <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                          </div>
                        )}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs text-zinc-200 truncate">
                          {summarizeDegradation(degradation)}
                        </div>
                        <div className="text-[11px] tabular-nums text-zinc-500">
                          {(test.file.size / 1024).toFixed(0)} KB, {test.width}×
                          {test.height}
                        </div>
                      </div>
                    </div>
                  )}

                  <DegradeControls
                    config={degradation}
                    onChange={setDegradation}
                    disabled={isRunning || !reference}
                    supportsWebp={supportsWebp}
                  />
                </>
              )}
            </div>

            <div className="border-t border-zinc-800/80 pt-2.5 flex flex-col gap-2.5">
              <DisplayPresetPicker
                value={setup.displayName}
                onChange={(id) =>
                  setSetup({ ...setup, displayName: id, distanceM: null })
                }
                disabled={isRunning}
              />
              <ViewingControls
                setup={setup}
                onChange={setSetup}
                disabled={isRunning}
              />

              <div className="flex items-center justify-between gap-2">
                <span className="flex items-center gap-1.5 text-xs text-zinc-400">
                  Heatmap
                  <InfoTip label="About heatmap modes">
                    <p>
                      <strong className="font-medium text-zinc-100">
                        Threshold
                      </strong>{" "}
                      uses five colors, so small steps up from invisible stand
                      out. Best for subtle flaws.
                    </p>
                    <HeatmapScale mode="threshold" />
                    <p>
                      <strong className="font-medium text-zinc-100">
                        Supra-threshold
                      </strong>{" "}
                      runs from cyan through white to yellow. Best when
                      Threshold is red almost everywhere.
                    </p>
                    <HeatmapScale mode="supra-threshold" />
                  </InfoTip>
                </span>
                <SegmentedControl
                  label="Heatmap mode"
                  options={HEATMAP_OPTIONS}
                  value={heatmapMode}
                  onChange={setHeatmapMode}
                  className="inline-flex bg-zinc-900"
                  optionClassName="px-2 py-1"
                />
              </div>
            </div>

            {isRunning ? (
              <div className="flex gap-1.5">
                <button
                  type="button"
                  disabled
                  className="flex-1 h-9 rounded-md bg-amber-400/20 text-amber-200 border border-amber-400/40 font-medium text-xs inline-flex items-center justify-center gap-1.5 cursor-wait"
                >
                  <Loader2 className="w-3.5 h-3.5 animate-spin text-amber-400" />
                  Comparing…
                </button>
                <button
                  type="button"
                  onClick={handleCancelCompare}
                  className="px-3 h-9 rounded-md bg-zinc-900 hover:bg-zinc-800 text-zinc-200 border border-zinc-700/90 text-xs font-medium transition-colors"
                >
                  Cancel
                </button>
              </div>
            ) : (
              <button
                type="button"
                disabled={!canCompare}
                onClick={() => handleCompare()}
                className="w-full h-9 rounded-md bg-amber-400 hover:bg-amber-300 text-zinc-950 font-medium text-xs inline-flex items-center justify-center gap-1.5 transition-colors disabled:opacity-40 disabled:hover:bg-amber-400 disabled:cursor-not-allowed"
              >
                <Play className="w-3.5 h-3.5 fill-current" />
                Compare
              </button>
            )}

            {(dimensionMismatch || error) && (
              <div
                role="alert"
                className="flex items-start gap-2 p-2.5 rounded-md bg-red-950/60 border border-red-900/80 text-xs text-red-200 leading-snug"
              >
                <AlertCircle className="w-3.5 h-3.5 text-red-400 shrink-0 mt-0.5" />
                <span>{dimensionMismatch ?? error}</span>
              </div>
            )}
          </div>
        </aside>

        <div className="flex-1 min-w-0 flex flex-col gap-3">
          <JodReadout jod={result?.jod ?? null} foveatedJod={gazeJod} />

          <ComparisonViewer
            reference={reference}
            test={test}
            result={result}
            heatmapMode={heatmapMode}
            gaze={gazeOn ? gazePoint : null}
            onGazeToggle={handleGazeChange}
            onGazeMove={setGazePoint}
            viewMode={viewMode}
            onViewModeChange={setViewMode}
            onLoadSample={handleLoadSample}
            isLoadingSample={isLoadingSample}
            isRunning={isRunning}
            compareStage={compareStage}
            elapsedMs={elapsedMs}
          />
        </div>
      </main>
    </div>
  );
}
