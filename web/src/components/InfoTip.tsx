"use client";

import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { HelpCircle } from "lucide-react";

interface InfoTipProps {
  /** Accessible name, e.g. "About JOD". */
  label: string;
  children: ReactNode;
}

const PANEL_WIDTH = 288;
const VIEWPORT_MARGIN = 8;
const OPEN_DELAY_MS = 120;
const CLOSE_DELAY_MS = 120;

/**
 * Opens on hover or keyboard focus, and stays open after a click until the
 * person clicks elsewhere or presses Escape.
 */
export function InfoTip({ label, children }: InfoTipProps) {
  const [open, setOpen] = useState(false);
  const pinnedRef = useRef(false);
  const timerRef = useRef<number | undefined>(undefined);
  const rootRef = useRef<HTMLSpanElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const panelId = useId();

  function schedule(next: boolean, delay: number) {
    window.clearTimeout(timerRef.current);
    timerRef.current = window.setTimeout(() => setOpen(next), delay);
  }

  function close() {
    window.clearTimeout(timerRef.current);
    pinnedRef.current = false;
    setOpen(false);
  }

  useEffect(() => () => window.clearTimeout(timerRef.current), []);

  // Fixed positioning escapes the clipped panels these sit in, so the
  // coordinates come from the button and are kept inside the viewport.
  useLayoutEffect(() => {
    const panel = panelRef.current;
    const anchor = rootRef.current?.getBoundingClientRect();
    if (!open || !panel || !anchor) return;
    const { width, height } = panel.getBoundingClientRect();
    const left = Math.min(
      Math.max(VIEWPORT_MARGIN, anchor.left + anchor.width / 2 - width / 2),
      document.documentElement.clientWidth - width - VIEWPORT_MARGIN,
    );
    const fitsBelow =
      anchor.bottom + height + VIEWPORT_MARGIN <= window.innerHeight;
    const top = fitsBelow
      ? anchor.bottom
      : Math.max(VIEWPORT_MARGIN, anchor.top - height);
    panel.style.left = `${left}px`;
    panel.style.top = `${top}px`;
  }, [open]);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) close();
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") close();
    }
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open]);

  return (
    <span
      ref={rootRef}
      className="inline-flex"
      onPointerEnter={(e) => {
        if (e.pointerType === "mouse") schedule(true, OPEN_DELAY_MS);
      }}
      onPointerLeave={(e) => {
        if (e.pointerType === "mouse" && !pinnedRef.current) {
          schedule(false, CLOSE_DELAY_MS);
        }
      }}
    >
      <button
        type="button"
        aria-label={label}
        aria-expanded={open}
        aria-describedby={open ? panelId : undefined}
        onFocus={(e) => {
          if (e.currentTarget.matches(":focus-visible")) schedule(true, 0);
        }}
        onBlur={close}
        onClick={() => {
          if (pinnedRef.current) {
            close();
            return;
          }
          window.clearTimeout(timerRef.current);
          pinnedRef.current = true;
          setOpen(true);
        }}
        className={`p-1 -m-1 rounded transition-colors focus-visible:outline focus-visible:outline-1 focus-visible:outline-amber-400 ${
          open ? "text-zinc-100" : "text-zinc-500 hover:text-zinc-200"
        }`}
      >
        <HelpCircle className="w-3.5 h-3.5" />
      </button>

      {open && (
        <div
          ref={panelRef}
          id={panelId}
          role="tooltip"
          // Keeps focus on the button so selecting text here doesn't close it.
          onPointerDown={(e) => e.preventDefault()}
          onMouseDown={(e) => e.preventDefault()}
          className="fixed z-50 py-2"
          style={{ width: PANEL_WIDTH, left: 0, top: 0 }}
        >
          <div className="rounded-md bg-zinc-900 border border-zinc-700 p-3 flex flex-col gap-2 text-xs font-normal text-left whitespace-normal text-zinc-300 leading-relaxed">
            {children}
          </div>
        </div>
      )}
    </span>
  );
}
