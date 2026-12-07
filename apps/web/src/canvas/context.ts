import { now as clockNow } from "./clock.js";
import type { Editor } from "@wisp/canvas-core";
import { createContext, useContext, useSyncExternalStore } from "react";
import type { AiFlags } from "./ai.js";
import type { WispDoc } from "./doc.js";

/** What item components need besides their item: the doc, the user's timezone, the clock. */
export interface WispContextValue {
  editor: Editor;
  wisp: WispDoc;
  timeZone: string;
  /** What AI may do for this user. */
  ai: AiFlags;
  /** Called after an item was edited in a way that should teach memory. */
  onRemember(facts: string[], from: DOMRect | null): void;
  /** Reward feedback for a ticked task at a screen point. */
  onTick(x: number, y: number): void;
}

export const WispContext = createContext<WispContextValue | null>(null);

export function useWisp(): WispContextValue {
  const v = useContext(WispContext);
  if (!v) throw new Error("useWisp outside the canvas page");
  return v;
}

// A shared minute clock, so fading and "due" chips update without per-item timers.
let now = clockNow();
const subs = new Set<() => void>();
setInterval(() => {
  now = clockNow();
  for (const cb of [...subs]) cb();
}, 60_000);

/** The current time, updated once a minute. */
export function useMinute(): number {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => now,
  );
}

/** Forces the minute clock forward (tests and dev controls). */
export function tickClock(t = clockNow()): void {
  now = t;
  for (const cb of [...subs]) cb();
}

/** Called on every clock tick (each minute, and when dev controls move time). */
export function subscribeClock(cb: () => void): () => void {
  subs.add(cb);
  return () => subs.delete(cb);
}
