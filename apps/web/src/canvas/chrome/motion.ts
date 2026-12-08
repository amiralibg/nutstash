import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";

/**
 * Panels grow out of whatever opened them and shrink back into it. Two pieces:
 * usePresence keeps a panel mounted while it plays its way out, and useGrowFrom points its
 * transform-origin at the last press (or the opener's centre for the keyboard).
 */

const LEAVE_MS = 200;
let last: { x: number; y: number; at: number } | null = null;
if (typeof window !== "undefined")
  window.addEventListener(
    "pointerdown",
    (e) => (last = { x: e.clientX, y: e.clientY, at: performance.now() }),
    { capture: true, passive: true },
  );

const reduced = () =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Mounted while open, and for a beat after, with `leaving` set so CSS can play it out. */
export function usePresence(open: boolean, ms = LEAVE_MS): { mounted: boolean; leaving: boolean } {
  const [mounted, setMounted] = useState(open);
  if (open && !mounted) setMounted(true);
  useEffect(() => {
    if (open || !mounted) return;
    const t = setTimeout(() => setMounted(false), reduced() ? 0 : ms);
    return () => clearTimeout(t);
  }, [open, mounted, ms]);
  return { mounted: mounted || open, leaving: mounted && !open };
}

/**
 * Sets --ox/--oy on the element to where it should grow from: an explicit point, else a press
 * in the last second, else the focused control. Runs when the panel mounts.
 */
export function useGrowFrom(
  ref: RefObject<HTMLElement | null>,
  open: boolean,
  at?: { x: number; y: number } | null,
): void {
  const was = useRef(false);
  useLayoutEffect(() => {
    if (!open || was.current) {
      was.current = open;
      return;
    }
    was.current = true;
    const el = ref.current;
    if (!el) return;
    let p = at ?? (last && performance.now() - last.at < 1000 ? last : null);
    if (!p && document.activeElement instanceof HTMLElement) {
      const r = document.activeElement.getBoundingClientRect();
      if (r.width) p = { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }
    if (!p) return;
    const r = el.getBoundingClientRect();
    el.style.setProperty("--ox", `${Math.round(p.x - r.left)}px`);
    el.style.setProperty("--oy", `${Math.round(p.y - r.top)}px`);
  });
}
