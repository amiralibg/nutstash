import { inkFromPoints, type Editor, type InkData, type ItemSnapshot } from "@wisp/canvas-core";
import {
  boxInside,
  estimateTextSize,
  growOutlineToFit,
  inPolygon,
  LOOP_PAD,
  parseLine,
  tidyLayout,
  type Box,
} from "@wisp/shared";
import { isLoop, loopAt, loopOutline } from "./loops.js";
import type { TextData } from "./types/text.js";

const center = (b: Box) => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });

/**
 * An item's box. Text that hasn't been measured yet (just created, or off screen) is
 * estimated from its lines, so tidying right after adding blocks lays them out properly.
 */
export function boxOf(editor: Editor, id: string): Box | undefined {
  const it = editor.store.get<TextData>(id);
  if (it?.type === "text" && !editor.store.getMeasured(id))
    return { x: it.x, y: it.y, ...estimateTextSize(it.data.lines, it.scale) };
  return editor.store.bounds(id);
}

/**
 * The loop an imported block belongs to, by id: the migration names a project's blocks
 * `legacy-project-N`, `legacy-note-N`, `legacy-project-items-N` and its loop
 * `legacy-loop-project-N` (areas likewise). Text that spilled out of its loop under the old
 * layout still goes back in.
 */
export function legacyHome(id: string): string | null {
  const p = /^legacy-(?:project|note|project-items)-(\d+)$/.exec(id);
  if (p) return `legacy-loop-project-${p[1]}`;
  const a = /^legacy-area(?:-items)?-(\d+)$/.exec(id);
  return a ? `legacy-loop-area-${a[1]}` : null;
}

const areaOf = (l: ItemSnapshot) => l.w * l.h * l.scale * l.scale;

/**
 * The innermost loop an item sits in, other than itself. For text and images that's the
 * smallest loop around its centre. A loop only sits in a bigger loop that holds all of its
 * box: otherwise a large project could "own" the area around it, and tidying the project
 * would drag the whole area along.
 */
function ownerOf(editor: Editor, id: string, loops: ItemSnapshot[]): ItemSnapshot | null {
  const home = legacyHome(id);
  if (home && loops.some((l) => l.id === home)) return editor.store.get(home) ?? null;
  const b = boxOf(editor, id);
  if (!b) return null;
  const c = center(b);
  const self = editor.store.get(id);
  const selfLoop = self && isLoop(self) ? self : null;
  let best: ItemSnapshot | null = null;
  let bestArea = Infinity;
  for (const l of loops) {
    if (l.id === id) continue;
    const area = areaOf(l);
    if (selfLoop && (area <= areaOf(selfLoop) || !boxInside(b, loopOutline(l)))) continue;
    if (area < bestArea && inPolygon(c, loopOutline(l))) {
      best = l;
      bestArea = area;
    }
  }
  return best;
}

/** Replaces a loop's outline, keeping its pen width, colour and fill. */
export function setLoopOutline(
  editor: Editor,
  loop: ItemSnapshot,
  pts: readonly { x: number; y: number }[],
): void {
  const data = loop.data as unknown as InkData;
  const ink = inkFromPoints(
    pts.map((p) => ({ x: p.x, y: p.y, p: 0.5 })),
    { size: data.size * loop.scale, pressure: false, color: data.color, fill: data.fill },
  );
  editor.store.update<InkData>(loop.id, {
    x: ink.x,
    y: ink.y,
    w: ink.w,
    h: ink.h,
    scale: 1,
    data: { points: ink.data.points, size: ink.data.size },
  });
}

/** Grows a loop just enough to hold `content` with some air, if it doesn't already. */
export function growLoopTo(editor: Editor, loop: ItemSnapshot, content: Box, pad = 24): boolean {
  const grown = growOutlineToFit(loopOutline(loop), content, pad);
  if (!grown) return false;
  setLoopOutline(editor, loop, grown);
  return true;
}

/** Smallest loop Tidy will shrink to, so an empty project stays something you can write in. */
const MIN_LOOP = { w: 220, h: 110 };

/**
 * Stretches (or shrinks) an outline from its top-left so its box becomes w × h. Points near
 * the left/top edge stay, points near the right/bottom edge move by the whole difference,
 * and the ones between follow in proportion, so the drawn corners keep their shape and no
 * part of the line crosses another.
 */
export function resizeOutline(
  outline: readonly { x: number; y: number }[],
  w: number,
  h: number,
): { x: number; y: number }[] {
  const xs = outline.map((p) => p.x),
    ys = outline.map((p) => p.y);
  const x0 = Math.min(...xs),
    x1 = Math.max(...xs),
    y0 = Math.min(...ys),
    y1 = Math.max(...ys);
  const axis = (v: number, lo: number, hi: number, size: number) => {
    const old = hi - lo;
    const d = size - old;
    const r = Math.min(48, old / 4); // corner band that moves as one piece
    if (v <= lo + r) return v;
    if (v >= hi - r) return v + d;
    return v + (d * (v - lo - r)) / Math.max(1, old - 2 * r);
  };
  return outline.map((p) => ({ x: axis(p.x, x0, x1, w), y: axis(p.y, y0, y1, h) }));
}

/**
 * Makes a loop snug around content laid out from its top-left: `pad` of air on every side,
 * never smaller than MIN_LOOP. Grows or shrinks; does nothing when it already fits exactly,
 * so tidying twice changes nothing the second time.
 */
function fitLoopTo(editor: Editor, loop: ItemSnapshot, content: Box, pad: number): void {
  const outline = loopOutline(loop);
  const xs = outline.map((p) => p.x),
    ys = outline.map((p) => p.y);
  const x0 = Math.min(...xs),
    y0 = Math.min(...ys);
  const w = Math.max(MIN_LOOP.w, content.x + content.w + pad - x0);
  const h = Math.max(MIN_LOOP.h, content.y + content.h + pad - y0);
  const oldW = Math.max(...xs) - x0,
    oldH = Math.max(...ys) - y0;
  if (Math.abs(w - oldW) < 1 && Math.abs(h - oldH) < 1) return;
  setLoopOutline(editor, loop, resizeOutline(outline, w, h));
}

/**
 * "Tidy this loop": lays out what is directly inside a loop without overlaps (its heading
 * first, then the rest in reading order, in rows as wide as the loop) and grows the loop
 * snug around it. Loops inside it move as a unit with everything in them. One undo step.
 */
export function tidyLoop(editor: Editor, loopId: string): boolean {
  let done = false;
  editor.history.group(() => {
    done = tidyOne(editor, loopId);
  });
  return done;
}

/**
 * "Tidy all loops": every loop (or those in `only`), the innermost first, so projects fit
 * their text before their area makes room for them. One undo step.
 */
export function tidyAll(editor: Editor, only?: ReadonlySet<string>): number {
  const loops = editor.store
    .all()
    .filter((l) => isLoop(l) && (!only || only.has(l.id)))
    .sort((a, b) => a.w * a.h * a.scale * a.scale - b.w * b.h * b.scale * b.scale);
  let n = 0;
  editor.history.group(() => {
    for (const l of loops) if (tidyOne(editor, l.id)) n++;
  });
  return n;
}

function tidyOne(editor: Editor, loopId: string): boolean {
  const loop = editor.store.get(loopId);
  if (!loop || !isLoop(loop)) return false;
  const loops = editor.store.all().filter(isLoop);
  const box = editor.store.bounds(loopId);
  if (!box) return false;
  // Measure from the drawn line, not the item's bounds (those include the pen's width).
  const outline = loopOutline(loop);
  const inner = {
    x: Math.min(...outline.map((p) => p.x)) + LOOP_PAD,
    y: Math.min(...outline.map((p) => p.y)) + LOOP_PAD,
    w: Math.max(...outline.map((p) => p.x)) - Math.min(...outline.map((p) => p.x)) - 2 * LOOP_PAD,
  };

  // Direct children (by place, or by import id), and what each nested loop carries.
  const near = new Set(editor.store.query(box));
  for (const it of editor.store.all()) if (legacyHome(it.id) === loopId) near.add(it.id);
  const kids: string[] = [];
  const carried = new Map<string, string[]>();
  for (const id of near) {
    if (id === loopId) continue;
    if (ownerOf(editor, id, loops)?.id === loopId) kids.push(id);
  }
  for (const id of kids) {
    const it = editor.store.get(id);
    if (!it || !isLoop(it)) continue;
    const outline = loopOutline(it);
    carried.set(
      id,
      editor.store.all().flatMap((o) => {
        if (o.id === id) return [];
        // A loop rides along only if it's smaller (it sits inside this one).
        if (isLoop(o) && areaOf(o) >= areaOf(it)) return [];
        if (legacyHome(o.id) === id) return [o.id];
        const b = boxOf(editor, o.id);
        return b && inPolygon(center(b), outline) ? [o.id] : [];
      }),
    );
  }
  if (!kids.length) return false;

  const headingId = kids.find((id) => {
    const it = editor.store.get<TextData>(id);
    return it?.type === "text" && parseLine(it.data.lines[0]?.text ?? "").kind === "heading";
  });
  const children = kids.map((id) => ({
    id,
    box: boxOf(editor, id)!,
    heading: id === headingId,
  }));
  const { pos, content } = tidyLayout(children, {
    origin: { x: inner.x, y: inner.y },
    maxW: inner.w,
    gap: 32,
  });

  editor.store.transact(() => {
    for (const c of children) {
      const to = pos.get(c.id)!;
      const dx = to.x - c.box.x,
        dy = to.y - c.box.y;
      if (!dx && !dy) continue;
      for (const id of [c.id, ...(carried.get(c.id) ?? [])]) {
        const it = editor.store.get(id)!;
        editor.store.update(id, { x: it.x + dx, y: it.y + dy });
      }
    }
    fitLoopTo(editor, editor.store.get(loopId)!, content, LOOP_PAD);
  });
  return true;
}

/** The loop to tidy: the selected one, else the innermost one at a world point. */
export function loopToTidy(editor: Editor, at: { x: number; y: number }): ItemSnapshot | null {
  const sel = editor.selection.ids;
  if (sel.length === 1) {
    const it = editor.store.get(sel[0]!);
    if (it && isLoop(it)) return it;
    if (it) {
      const b = editor.store.bounds(it.id);
      if (b) return loopAt(editor, center(b));
    }
  }
  return loopAt(editor, at);
}

/**
 * When a text block has grown past the edge of the loop it starts in, grow the loop around
 * it rather than letting the text spill out. The block is re-measured after it renders, so
 * this checks now and again on each size change for a moment.
 */
export function fitLoopAround(editor: Editor, itemId: string, watchMs = 1500): void {
  const check = () => {
    const b = editor.store.bounds(itemId);
    if (!b) return;
    const loop = loopAt(editor, { x: b.x + 8, y: b.y + 8 });
    if (loop) growLoopTo(editor, loop, b, 16);
  };
  check();
  const off = editor.store.subscribeItem(itemId, check);
  setTimeout(off, watchMs);
}
