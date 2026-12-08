import type { Editor } from "./editor.js";
import { redrawShape, shapeEnds, type InkData } from "./ink.js";
import type { ItemSnapshot } from "./item-type.js";
import type { Point } from "./math.js";
import type { ShapeBinding } from "./shapes.js";
import type { StoreChange } from "./store.js";

const boundArrow = (it: ItemSnapshot | undefined): it is ItemSnapshot<InkData> => {
  const sh = it?.type === "ink" ? (it.data as unknown as InkData).shape : null;
  return !!sh && sh.kind === "arrow" && !!(sh.start || sh.end);
};

/** Where a binding points now, or null when its item is gone. */
function anchor(editor: Editor, b: ShapeBinding | null | undefined): Point | null {
  if (!b) return null;
  const box = editor.store.bounds(b.id);
  return box ? { x: box.x + b.u * box.w, y: box.y + b.v * box.h } : null;
}

/** A binding for an arrow end at `p`: the topmost other item there, and where on it. */
export function bindingAt(editor: Editor, p: Point, skip?: string): ShapeBinding | null {
  const screen = editor.worldToScreen(p);
  for (const id of editor.hitTestAll(screen, 2)) {
    if (id === skip) continue;
    const box = editor.store.bounds(id);
    if (!box || box.w <= 0 || box.h <= 0) continue;
    return { id, u: (p.x - box.x) / box.w, v: (p.y - box.y) / box.h };
  }
  return null;
}

/**
 * Keeps arrows attached: when an item an arrow end is bound to changes (this client's own
 * edits only; others redraw on their side), the arrow is redrawn to the new anchor. Moving
 * an arrow on its own lets go of its bindings. Returns an unsubscribe function.
 */
export function keepArrowsAttached(editor: Editor): () => void {
  // target id → arrows bound to it, built on first use and kept up to date from changes.
  let index: Map<string, Set<string>> | null = null;
  const forget = (arrow: string) => {
    for (const set of index!.values()) set.delete(arrow);
  };
  const learn = (it: ItemSnapshot<InkData>) => {
    const sh = it.data.shape!;
    for (const b of [sh.start, sh.end]) {
      if (!b) continue;
      let set = index!.get(b.id);
      if (!set) index!.set(b.id, (set = new Set()));
      set.add(it.id);
    }
  };
  const build = () => {
    index = new Map();
    for (const it of editor.store.all()) if (boundArrow(it)) learn(it);
  };
  let busy = false;

  const onChange = (c: StoreChange) => {
    if (!index) build();
    for (const id of c.removed) forget(id);
    for (const id of [...c.added, ...c.updated]) {
      const it = editor.store.get(id);
      forget(id);
      if (boundArrow(it)) learn(it);
    }
    if (busy || !c.local) return;
    const todo = new Set<string>();
    for (const id of c.updated)
      for (const a of index!.get(id) ?? []) if (!c.updated.has(a)) todo.add(a);
    if (!todo.size) return;
    busy = true;
    try {
      editor.store.transact(() => {
        for (const id of todo) {
          const it = editor.store.get<InkData>(id);
          const ends = it && shapeEnds(it);
          if (!it || !ends) continue;
          const sh = it.data.shape!;
          const from = anchor(editor, sh.start) ?? ends.from;
          const to = anchor(editor, sh.end) ?? ends.to;
          editor.store.update<InkData>(id, redrawShape(it, from, to));
        }
      });
    } finally {
      busy = false;
    }
  };

  const onTransform = ({ ids }: { ids: readonly string[] }) => {
    const moving = new Set(ids);
    editor.store.transact(() => {
      for (const id of ids) {
        const it = editor.store.get<InkData>(id);
        if (!boundArrow(it)) continue;
        const sh = it.data.shape!;
        // An arrow dragged away from what it points at lets go; dragged along with it, it stays.
        const keep = (b: ShapeBinding | null | undefined) => (b && moving.has(b.id) ? b : null);
        const start = keep(sh.start),
          end = keep(sh.end);
        if (start !== sh.start || end !== sh.end)
          editor.store.update<InkData>(id, { data: { shape: { ...sh, start, end } } });
      }
    });
  };

  const offs = [editor.on("change", onChange), editor.on("transformEnd", onTransform)];
  return () => offs.forEach((off) => off());
}
