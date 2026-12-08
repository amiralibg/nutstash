import type { ItemSnapshot, Point } from "@wisp/canvas-core";
import { awareness } from "@wisp/canvas-core/awareness";
import { boxInside, growOutlineToFit, inPolygon } from "@wisp/shared";
import { isLoop, loopOutline } from "./loops.js";
import { loopOutlinePatch } from "./tidy.js";

/** Air kept between pushed blocks, and between a loop's line and what it grows around. */
export const AWARE_GAP = 24;

/** Whether ⌘ (Ctrl elsewhere) is held: dropping with it places a block exactly, like snapping. */
let modHeld = false;
if (typeof window !== "undefined") {
  const track = (e: KeyboardEvent) => (modHeld = e.metaKey || e.ctrlKey);
  window.addEventListener("keydown", track, true);
  window.addEventListener("keyup", track, true);
  window.addEventListener("blur", () => (modHeld = false));
}

/** What takes up room on the canvas. Free ink and arrows pass over things. */
const SOLID = new Set(["text", "image", "voice", "link", "timer"]);

// Snapshots are immutable and cached until the item changes, so outlines can be too.
const outlines = new WeakMap<ItemSnapshot, Point[]>();
function outlineOf(loop: ItemSnapshot): Point[] {
  let o = outlines.get(loop);
  if (!o) outlines.set(loop, (o = loopOutline(loop)));
  return o;
}

/**
 * Awareness for Wisp: blocks and loops are solid, loops are containers (a loop sits in a
 * bigger loop that holds its whole outline; anything else in the loop around its centre),
 * and a loop grows by stretching its drawn line at the middle, so its corners keep their
 * shape. `editing` tells which block is open for typing. Holding ⌘ while dropping skips it.
 */
export function wispAwareness(editing: (id: string) => boolean) {
  return awareness({
    solid: (it) => SOLID.has(it.type) || isLoop(it),
    container: isLoop,
    contains: (loop, box, it) =>
      isLoop(it)
        ? boxInside(box, outlineOf(loop))
        : inPolygon({ x: box.x + box.w / 2, y: box.y + box.h / 2 }, outlineOf(loop)),
    grow: (loop, content, pad) => {
      const pts = growOutlineToFit(outlineOf(loop), content, pad);
      return pts ? loopOutlinePatch(loop, pts) : null;
    },
    editing: (it) => editing(it.id),
    bypass: () => modHeld,
    gap: AWARE_GAP,
  });
}
