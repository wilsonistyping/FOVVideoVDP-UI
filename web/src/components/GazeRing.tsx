"use client";

import type { GazePoint } from "@/lib/types";

const KEY_STEP = 0.02;
const KEY_MOVES: Record<string, [number, number]> = {
  ArrowLeft: [-KEY_STEP, 0],
  ArrowRight: [KEY_STEP, 0],
  ArrowUp: [0, -KEY_STEP],
  ArrowDown: [0, KEY_STEP],
};

export function clampShare(value: number) {
  return Math.max(0, Math.min(1, value));
}

export function GazeRing({
  gaze,
  widthShare,
  onChange,
}: {
  gaze: GazePoint;
  /** Ring width as a share of the image width. */
  widthShare: number;
  onChange: (gaze: GazePoint) => void;
}) {
  return (
    <div className="absolute inset-0 overflow-hidden pointer-events-none z-10">
      <button
        type="button"
        aria-label={`Gaze point, ${Math.round(gaze.x * 100)}% across and ${Math.round(gaze.y * 100)}% down`}
        aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown"
        onKeyDown={(event) => {
          const move = KEY_MOVES[event.key];
          if (!move) return;
          event.preventDefault();
          onChange({
            x: clampShare(gaze.x + move[0]),
            y: clampShare(gaze.y + move[1]),
          });
        }}
        className="absolute aspect-square min-w-5 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-zinc-100 outline outline-1 outline-zinc-950 focus-visible:border-amber-400 pointer-events-auto cursor-grab active:cursor-grabbing"
        style={{
          left: `${gaze.x * 100}%`,
          top: `${gaze.y * 100}%`,
          width: `${widthShare * 100}%`,
        }}
      >
        <span className="absolute left-1/2 top-1/2 w-1 h-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-zinc-100 outline outline-1 outline-zinc-950" />
      </button>
    </div>
  );
}
