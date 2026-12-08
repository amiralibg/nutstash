import type { Decoration, ItemSnapshot } from "@wisp/canvas-core";
import { blockTouched, fadeAmount, fadeStyle, type LineRecord } from "@wisp/shared";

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
    // Loops are places, not things: they don't fade.
    if (item.meta.loop === true) return classes.length ? { className: classes.join(" ") } : null;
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
