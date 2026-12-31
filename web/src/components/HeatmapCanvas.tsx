"use client";

import { useEffect, useRef, useState } from "react";
import { decodeMap, paintMap, type DecodedMap } from "@/lib/heatmap";
import type { DifferenceMap, HeatmapMode } from "@/lib/types";

/** Decodes a result's map once, so color changes and hovering need no server. */
export function useDecodedMap(
  source: DifferenceMap | null,
  testUrl: string | null,
): DecodedMap | null {
  const [decoded, setDecoded] = useState<DecodedMap | null>(null);

  useEffect(() => {
    if (!source || !testUrl) return;
    let cancelled = false;
    decodeMap(source, testUrl)
      .then((next) => {
        if (!cancelled) setDecoded(next);
      })
      .catch((err) => {
        if (!cancelled) console.error("Could not decode the heatmap", err);
      });
    return () => {
      cancelled = true;
    };
  }, [source, testUrl]);

  return decoded?.source === source ? decoded : null;
}

export function HeatmapCanvas({
  map,
  mode,
  opacity,
}: {
  map: DecodedMap;
  mode: HeatmapMode;
  opacity: number;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    if (canvasRef.current) paintMap(canvasRef.current, map, mode);
  }, [map, mode]);

  return (
    <canvas
      ref={canvasRef}
      width={map.width}
      height={map.height}
      role="img"
      aria-label="Heatmap of visible differences from the reference"
      style={{ opacity: opacity / 100 }}
      className="absolute inset-0 w-full h-full object-contain pointer-events-none"
    />
  );
}
