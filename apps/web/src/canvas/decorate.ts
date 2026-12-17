import type { Decoration, ItemSnapshot } from "@wisp/canvas-core";
import { blockTouched, fadeAmount, fadeStyle, isOpenTask, type LineRecord } from "@wisp/shared";

export interface DecorateState {
  now: number;
  /** The one thing's item id, when spotlit. */
  spotlight: string | null;
  oneThing: string | null;
  flashId: string | null;
}

/** The latest touch of any item. */
export function touchedOf(item: ItemSnapshot): number {
  const own = Number(item.meta.touched ?? 0);
  if (item.type === "text")
    return blockTouched((item.data as { lines?: LineRecord[] }).lines ?? [], own);
  return own;
}

/**
 * Only text blocks with open tasks fade by neglect. Loops, section headings, reference notes,
 * images, links, voice notes, timers and ink stay crisp so durable life-hub material doesn't rot.
 */
function canFade(item: ItemSnapshot): boolean {
  if (item.meta.loop === true || item.meta.pinned === true) return false;
  if (item.type !== "text") return false;
  const lines = (item.data as { lines?: LineRecord[] }).lines ?? [];
  return lines.some(isOpenTask);
}

/** Fading by neglect, the spotlight on the one thing, and a flash after flying to an item. */
export function wispDecorate(state: () => DecorateState) {
  return (id: string, item: ItemSnapshot): Decoration | null => {
    const s = state();
    const classes: string[] = [];
    if (s.oneThing === id) classes.push("is-one");
    if (s.flashId === id) classes.push("is-flash");
    if (item.meta.pinned === true) classes.push("is-pinned");
    if (s.spotlight) {
      if (s.spotlight === id) return { className: [...classes, "is-focus"].join(" ") };
      return { opacity: 0.07, className: [...classes, "is-dimmed"].join(" ") };
    }
    if (!canFade(item)) return classes.length ? { className: classes.join(" ") } : null;
    const touched = touchedOf(item);
    const k = touched ? fadeAmount(touched, s.now) : 0;
    if (!k && !classes.length) return null;
    const f = fadeStyle(k);
    return {
      opacity: f.opacity,
      ...(f.transform ? { transform: f.transform } : {}),
      ...(classes.length ? { className: classes.join(" ") } : {}),
    };
  };
}
