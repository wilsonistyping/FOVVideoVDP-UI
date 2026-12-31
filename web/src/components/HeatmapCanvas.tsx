"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { blendMaps } from "@/lib/gaze";
import {
  decodeGazeMaps,
  decodeMap,
  paintMap,
  type DecodedMap,
} from "@/lib/heatmap";
import type {
  DifferenceMap,
  GazePass,
  GazePoint,
  HeatmapMode,
} from "@/lib/types";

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

/** The map as seen from `gaze`, mixed in the browser. Null inputs cost nothing. */
export function useGazeMap(
  base: DecodedMap | null,
  pass: GazePass | null,
  gaze: GazePoint | null,
): DecodedMap | null {
  const [decoded, setDecoded] = useState<{
    pass: GazePass;
    maps: Uint8Array[];
  } | null>(null);
  const width = base?.width;
  const height = base?.height;

  useEffect(() => {
    if (!pass || !width || !height) return;
    let cancelled = false;
    decodeGazeMaps(pass, width, height)
      .then((maps) => {
        if (!cancelled) setDecoded({ pass, maps });
      })
      .catch((err) => {
        if (!cancelled) console.error("Could not decode the gaze maps", err);
      });
    return () => {
      cancelled = true;
    };
  }, [pass, width, height]);

  return useMemo(() => {
    if (!base || !pass || !gaze || decoded?.pass !== pass) return null;
    return {
      ...base,
      scale: pass,
      levels: blendMaps(pass, decoded.maps, gaze, base.width, base.height),
    };
  }, [base, pass, gaze, decoded]);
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
