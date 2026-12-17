"use client";

import { useEffect, useRef } from "react";
import { X } from "lucide-react";
import { JOD_PAPER_DEFINITION } from "@/lib/jod";

export type GuideSection = "workflow" | "jod" | "heatmap" | "display";

interface GuideDrawerProps {
  open: boolean;
  initialSection: GuideSection;
  onClose: () => void;
}

const JOD_LANDMARKS = [
  { jod: "10.0", split: "50% A / 50% B", meaning: "Identical (coin flip)" },
  { jod: "9.0 (−1 JOD)", split: "75% A / 25% B", meaning: "Noticeable to most" },
  { jod: "8.0 (−2 JOD)", split: "91% A / 9% B", meaning: "Clearly degraded" },
  { jod: "7.0 (−3 JOD)", split: "98% A / 2% B", meaning: "Heavy artifacts" },
  { jod: "< 6.0", split: "~100% A", meaning: "Severe distortion" },
];

export function GuideDrawer({
  open,
  initialSection,
  onClose,
}: GuideDrawerProps) {
  const sectionRefs = useRef<Record<GuideSection, HTMLElement | null>>({
    workflow: null,
    jod: null,
    heatmap: null,
    display: null,
  });

  useEffect(() => {
    if (!open) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onClose();
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, onClose]);

  useEffect(() => {
    if (!open) return;
    const target = sectionRefs.current[initialSection];
    if (target) {
      target.scrollIntoView({ behavior: "smooth", block: "start" });
    }
  }, [open, initialSection]);

  if (!open) return null;

  function sectionHighlight(id: GuideSection): string {
    return id === initialSection
      ? "border-amber-400/45 bg-zinc-900/90"
      : "border-zinc-800/90 bg-zinc-900/45";
  }

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end"
      role="dialog"
      aria-modal="true"
      aria-label="Guide"
    >
      {/* Backdrop */}
      <button
        type="button"
        aria-label="Close guide"
        onClick={onClose}
        className="fixed inset-0 bg-black/60 backdrop-blur-[1px]"
      />

      {/* Drawer panel */}
      <div className="relative z-10 w-full max-w-[440px] h-full bg-zinc-950 border-l border-zinc-800 shadow-2xl flex flex-col">
        <div className="h-11 px-4 border-b border-zinc-800 flex items-center justify-between gap-2 shrink-0">
          <h2 className="text-sm font-semibold text-zinc-100">Guide</h2>
          <button
            type="button"
            aria-label="Close guide"
            onClick={onClose}
            className="p-1 rounded text-zinc-400 hover:text-zinc-100 hover:bg-zinc-800 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-4 flex flex-col gap-3 text-xs text-zinc-300 leading-relaxed">
          {/* 1. Workflow */}
          <section
            ref={(el) => {
              sectionRefs.current.workflow = el;
            }}
            className={`rounded-md border p-3 flex flex-col gap-2 transition-colors ${sectionHighlight("workflow")}`}
          >
            <h3 className="text-xs font-semibold text-zinc-100">
              How to compare
            </h3>
            <ol className="flex flex-col gap-1.5 text-zinc-300">
              <li className="grid grid-cols-[18px_1fr] gap-1">
                <span className="font-mono text-amber-400">1.</span>
                <span>
                  <strong className="font-medium text-zinc-100">
                    Reference (A):
                  </strong>{" "}
                  Starts with the sample photo, or upload your own PNG, JPEG, or
                  WebP.
                </span>
              </li>
              <li className="grid grid-cols-[18px_1fr] gap-1">
                <span className="font-mono text-amber-400">2.</span>
                <span>
                  <strong className="font-medium text-zinc-100">
                    Test (B):
                  </strong>{" "}
                  Use <strong className="font-medium text-zinc-100">Degrade</strong>{" "}
                  to simulate compression or blur, or switch to{" "}
                  <strong className="font-medium text-zinc-100">Upload</strong>{" "}
                  for a second image of the same pixel size.
                </span>
              </li>
              <li className="grid grid-cols-[18px_1fr] gap-1">
                <span className="font-mono text-amber-400">3.</span>
                <span>
                  <strong className="font-medium text-zinc-100">
                    Compare &amp; inspect:
                  </strong>{" "}
                  Click <strong className="font-medium text-zinc-100">Compare</strong>,
                  then hover either pane in{" "}
                  <strong className="font-medium text-zinc-100">Side-by-side</strong>{" "}
                  mode to trace matching pixels with the synced crosshair.
                </span>
              </li>
            </ol>
          </section>

          {/* 2. JOD */}
          <section
            ref={(el) => {
              sectionRefs.current.jod = el;
            }}
            className={`rounded-md border p-3 flex flex-col gap-2.5 transition-colors ${sectionHighlight("jod")}`}
          >
            <h3 className="text-xs font-semibold text-zinc-100">
              Just-Objectionable-Difference (JOD)
            </h3>
            <p className="text-zinc-300">{JOD_PAPER_DEFINITION}</p>
            <p className="text-zinc-400">
              <strong className="font-medium text-zinc-200">
                Why 50% means identical:
              </strong>{" "}
              When two images look the same, viewers guess at random—half pick A
              and half pick B. Only percentages above 50% indicate a visible
              preference for Reference (A).
            </p>

            <table className="w-full text-[11px] border-t border-zinc-800/90">
              <thead>
                <tr className="text-left text-zinc-500 border-b border-zinc-800/90">
                  <th className="py-1.5 font-medium">JOD</th>
                  <th className="py-1.5 font-medium">Blind A/B</th>
                  <th className="py-1.5 font-medium">Meaning</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-zinc-800/60">
                {JOD_LANDMARKS.map((row) => (
                  <tr key={row.jod}>
                    <td className="py-1.5 font-mono tabular-nums text-zinc-200">
                      {row.jod}
                    </td>
                    <td className="py-1.5 font-mono tabular-nums text-zinc-300">
                      {row.split}
                    </td>
                    <td className="py-1.5 text-zinc-400">{row.meaning}</td>
                  </tr>
                ))}
              </tbody>
            </table>

            <a
              href="https://github.com/gfxdisp/FovVideoVDP"
              target="_blank"
              rel="noreferrer"
              className="text-[11px] text-amber-300/90 hover:text-amber-200 underline underline-offset-2 self-start"
            >
              Mantiuk et al., FovVideoVDP (ACM TOG / SIGGRAPH 2021)
            </a>
          </section>

          {/* 3. Threshold vs Supra-threshold */}
          <section
            ref={(el) => {
              sectionRefs.current.heatmap = el;
            }}
            className={`rounded-md border p-3 flex flex-col gap-2.5 transition-colors ${sectionHighlight("heatmap")}`}
          >
            <h3 className="text-xs font-semibold text-zinc-100">
              Threshold vs. Supra-threshold heatmaps
            </h3>

            <div className="flex flex-col gap-1">
              <div className="font-medium text-zinc-100">
                Threshold — &ldquo;Can you spot any difference?&rdquo;
              </div>
              <p className="text-zinc-400">
                Shows the probability (0% to 100%) that a viewer notices any
                difference at each spot. Best for subtle flaws like faint sky
                banding or light compression.
              </p>
              <div className="mt-1 flex items-center gap-2 font-mono text-[10px] text-zinc-500">
                <span>Not visible</span>
                <span
                  aria-hidden="true"
                  className="flex-1 h-2 rounded-sm border border-zinc-700/80"
                  style={{
                    background:
                      "linear-gradient(90deg, #3333ff 0%, #33ffff 25%, #33ff33 50%, #ffff33 75%, #ff3333 100%)",
                  }}
                />
                <span>Clearly visible</span>
              </div>
            </div>

            <div className="flex flex-col gap-1 border-t border-zinc-800/80 pt-2.5">
              <div className="font-medium text-zinc-100">
                Supra-threshold — &ldquo;How strong is the distortion?&rdquo;
              </div>
              <p className="text-zinc-400">
                On heavily degraded images, Threshold saturates in red across
                large areas. Supra-threshold scales with distortion intensity so
                you can see where the worst damage sits.
              </p>
              <div className="mt-1 flex items-center gap-2 font-mono text-[10px] text-zinc-500">
                <span>Low</span>
                <span
                  aria-hidden="true"
                  className="flex-1 h-2 rounded-sm border border-zinc-700/80"
                  style={{
                    background:
                      "linear-gradient(90deg, #33ffff 0%, #ffffff 50%, #ffff33 100%)",
                  }}
                />
                <span>Strong</span>
              </div>
            </div>
          </section>

          {/* 4. Display preset */}
          <section
            ref={(el) => {
              sectionRefs.current.display = el;
            }}
            className={`rounded-md border p-3 flex flex-col gap-1.5 transition-colors ${sectionHighlight("display")}`}
          >
            <h3 className="text-xs font-semibold text-zinc-100">
              Display presets &amp; field of view
            </h3>
            <p className="text-zinc-400">
              FovVideoVDP models human contrast sensitivity across screen
              brightness, viewing distance, and pixel density (pixels per
              degree).
            </p>
            <p className="text-zinc-400">
              The same artifact scores lower on a wide-FOV{" "}
              <strong className="font-medium text-zinc-200">VR Headset</strong>{" "}
              than on a{" "}
              <strong className="font-medium text-zinc-200">Smartphone</strong>{" "}
              because each pixel spans a wider angle of your vision.
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
