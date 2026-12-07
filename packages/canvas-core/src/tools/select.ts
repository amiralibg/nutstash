import type { Editor } from "../editor.js";
import type { ItemSnapshot } from "../item-type.js";
import { boxesIntersect, boxFromPoints, unionBoxes, type Box, type Point } from "../math.js";
import { defineTool, type CanvasPointer } from "./tool.js";

/** Screen pixels a pointer may wander before a press becomes a drag. */
export const DRAG_THRESHOLD = 4;

export interface SelectData {
  down: CanvasPointer | null;
  origins: Map<string, Point>;
  /** Union of the dragged items' bounds when the drag started. */
  originBox: Box | null;
  holdTimer: ReturnType<typeof setTimeout> | undefined;
  /** Selection before a shift-marquee started, kept in the result. */
  base: string[];
  resize: { handle: string; box: Box; items: ItemSnapshot[] } | null;
  /** Whether the press selected the item (so a click shouldn't toggle it back). */
  justSelected: boolean;
}

const moved = (a: CanvasPointer, b: CanvasPointer) =>
  Math.hypot(a.screen.x - b.screen.x, a.screen.y - b.screen.y) > DRAG_THRESHOLD;

/** Select, move, marquee and resize. Long press emits `hold`. */
export const selectTool = defineTool<
  "idle" | "pointingItem" | "pointingCanvas" | "dragging" | "marquee" | "resizing" | "held",
  SelectData,
  Editor
>({
  id: "select",
  cursor: "default",
  initial: "idle",
  context: () => ({
    down: null,
    origins: new Map(),
    originBox: null,
    holdTimer: undefined,
    base: [],
    resize: null,
    justSelected: false,
  }),
  states: {
    idle: {
      pointerDown(e, ctx) {
        const { editor } = ctx;
        ctx.data.down = e;
        if (e.handle) {
          const items = editor.selection.ids
            .map((id) => editor.store.get(id))
            .filter((x): x is ItemSnapshot => !!x);
          const box = unionBoxes(items.map((i) => editor.store.bounds(i.id) as Box));
          if (box) {
            ctx.data.resize = { handle: e.handle, box, items };
            return "resizing";
          }
        }
        if (e.itemId) {
          ctx.data.justSelected = false;
          if (e.shift) {
            ctx.data.justSelected = !editor.selection.has(e.itemId);
            if (ctx.data.justSelected) editor.selection.add([e.itemId]);
          } else if (!editor.selection.has(e.itemId)) {
            editor.selection.set([e.itemId]);
            ctx.data.justSelected = true;
          }
          const id = e.itemId;
          ctx.data.holdTimer = setTimeout(() => {
            editor.emit("hold", { id });
            editor.tools.transition("held");
          }, editor.options.holdMs ?? 550);
          return "pointingItem";
        }
        ctx.data.base = e.shift ? [...editor.selection.ids] : [];
        return "pointingCanvas";
      },
    },
    pointingItem: {
      pointerMove(e, ctx) {
        if (ctx.data.down && moved(ctx.data.down, e)) return "dragging";
      },
      pointerUp(e, ctx) {
        const id = ctx.data.down?.itemId;
        if (id && e.shift && !ctx.data.justSelected) ctx.editor.selection.remove([id]);
        else if (id && !e.shift && ctx.editor.selection.ids.length > 1)
          ctx.editor.selection.set([id]);
        return "idle";
      },
      cancel: () => "idle",
      exit(ctx) {
        clearTimeout(ctx.data.holdTimer);
      },
    },
    held: {
      pointerUp: () => "idle",
      cancel: () => "idle",
    },
    pointingCanvas: {
      pointerMove(e, ctx) {
        if (ctx.data.down && moved(ctx.data.down, e)) return "marquee";
      },
      pointerUp(e, ctx) {
        if (!e.shift) ctx.editor.selection.clear();
        ctx.editor.emit("canvasClick", {
          world: e.world,
          screen: e.screen,
          pointerType: e.pointerType,
        });
        return "idle";
      },
      cancel: () => "idle",
    },
    dragging: {
      enter(ctx) {
        const { editor } = ctx;
        editor.history.begin();
        ctx.data.origins = new Map();
        for (const id of editor.selection.ids) {
          const it = editor.store.get(id);
          if (it) ctx.data.origins.set(id, { x: it.x, y: it.y });
        }
        const ids = [...ctx.data.origins.keys()];
        ctx.data.originBox = unionBoxes(
          ids.map((id) => editor.store.bounds(id)).filter((b): b is Box => !!b),
        );
        editor.snapping.begin(ids);
        editor.view?.root.classList.add("cv-dragging");
      },
      pointerMove(e, ctx) {
        const down = ctx.data.down;
        if (!down) return;
        let dx = e.world.x - down.world.x,
          dy = e.world.y - down.world.y;
        const o = ctx.data.originBox;
        if (o) {
          const snap = ctx.editor.snapping.move({ ...o, x: o.x + dx, y: o.y + dy }, e.mod);
          dx += snap.dx;
          dy += snap.dy;
        }
        ctx.editor.store.transact(() => {
          for (const [id, o] of ctx.data.origins)
            ctx.editor.store.update(id, { x: o.x + dx, y: o.y + dy });
        });
      },
      pointerUp: () => "idle",
      cancel(ctx) {
        ctx.editor.store.transact(() => {
          for (const [id, o] of ctx.data.origins) ctx.editor.store.update(id, o);
        });
        return "idle";
      },
      exit(ctx) {
        ctx.editor.snapping.end();
        ctx.editor.history.end();
        ctx.editor.view?.root.classList.remove("cv-dragging");
        ctx.editor.emit("transformEnd", { ids: [...ctx.data.origins.keys()], kind: "move" });
      },
    },
    marquee: {
      pointerMove(e, ctx) {
        const down = ctx.data.down;
        if (!down) return;
        const { editor } = ctx;
        editor.view?.setMarquee(boxFromPoints(down.screen, e.screen));
        const box = boxFromPoints(down.world, e.world);
        const hit = editor.store.query(box).filter((id) => {
          const b = editor.store.bounds(id);
          return b && boxesIntersect(b, box);
        });
        editor.selection.set([...ctx.data.base, ...hit]);
      },
      pointerUp: () => "idle",
      cancel: () => "idle",
      exit(ctx) {
        ctx.editor.view?.setMarquee(null);
      },
    },
    resizing: {
      enter(ctx) {
        ctx.editor.history.begin();
      },
      pointerMove(e, ctx) {
        const r = ctx.data.resize;
        if (!r) return;
        const { box, handle } = r;
        const ax = handle.includes("w") ? box.x + box.w : box.x;
        const ay = handle.includes("n") ? box.y + box.h : box.y;
        const sx = Math.abs(e.world.x - ax) / Math.max(box.w, 1);
        const sy = Math.abs(e.world.y - ay) / Math.max(box.h, 1);
        const s = Math.max(0.05, Math.max(sx, sy));
        const { editor } = ctx;
        editor.store.transact(() => {
          for (const it of r.items) {
            const type = editor.types.get(it.type);
            const mode = type?.resize ?? "scale";
            const x = ax + (it.x - ax) * s,
              y = ay + (it.y - ay) * s;
            if (mode === "scale") editor.store.update(it.id, { x, y, scale: it.scale * s });
            else if (mode === "box") editor.store.update(it.id, { x, y, w: it.w * s, h: it.h * s });
            else editor.store.update(it.id, { x, y });
          }
        });
      },
      pointerUp: () => "idle",
      cancel: () => "idle",
      exit(ctx) {
        ctx.editor.history.end();
        if (ctx.data.resize)
          ctx.editor.emit("transformEnd", {
            ids: ctx.data.resize.items.map((i) => i.id),
            kind: "resize",
          });
        ctx.data.resize = null;
      },
    },
  },
});
