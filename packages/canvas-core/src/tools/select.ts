import type { Editor } from "../editor.js";
import type { ItemSnapshot } from "../item-type.js";
import { boxesIntersect, boxFromPoints, unionBoxes, type Box, type Point } from "../math.js";
import { handleAxes, handlePoint, mapBox, type Handle } from "../resize.js";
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
  resize: { handle: Handle; box: Box; items: ItemSnapshot[]; bounds: Box[] } | null;
  /** Whether the press selected the item (so a click shouldn't toggle it back). */
  justSelected: boolean;
}

const moved = (a: CanvasPointer, b: CanvasPointer) =>
  Math.hypot(a.screen.x - b.screen.x, a.screen.y - b.screen.y) > DRAG_THRESHOLD;

/** Select, move, marquee and resize. Long press emits `hold`. */
export const selectTool = defineTool<
  | "idle"
  | "pointingItem"
  | "pointingCanvas"
  | "dragging"
  | "marquee"
  | "resizing"
  | "reshaping"
  | "held",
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
        if (e.handle?.startsWith("p:")) {
          editor.reshape.beginDrag(Number(e.handle.slice(2)));
          return "reshaping";
        }
        // A press anywhere but on the stroke being reshaped leaves reshaping.
        if (editor.reshape.id && e.itemId !== editor.reshape.id) editor.reshape.stop();
        if (e.handle) {
          const items = editor.selection.ids
            .map((id) => editor.store.get(id))
            .filter((x): x is ItemSnapshot => !!x);
          const box = unionBoxes(items.map((i) => editor.store.bounds(i.id) as Box));
          if (box) {
            const bounds = items.map((i) => editor.store.bounds(i.id) as Box);
            ctx.data.resize = { handle: e.handle as Handle, box, items, bounds };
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
        ctx.editor.view?.root.classList.remove("cv-dragging");
        // Inside the undo step, so what listeners change joins the drag.
        ctx.editor.emit("transformEnd", { ids: [...ctx.data.origins.keys()], kind: "move" });
        ctx.editor.history.end();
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
    reshaping: {
      enter(ctx) {
        ctx.editor.history.begin();
        ctx.editor.view?.root.classList.add("cv-dragging");
      },
      pointerMove(e, ctx) {
        const down = ctx.data.down;
        if (!down) return;
        ctx.editor.reshape.dragBy({ x: e.world.x - down.world.x, y: e.world.y - down.world.y });
      },
      pointerUp: () => "idle",
      cancel(ctx) {
        ctx.editor.reshape.dragBy({ x: 0, y: 0 });
        return "idle";
      },
      exit(ctx) {
        ctx.editor.reshape.endDrag();
        ctx.editor.view?.root.classList.remove("cv-dragging");
        const id = ctx.editor.reshape.id;
        if (id) ctx.editor.emit("transformEnd", { ids: [id], kind: "resize" });
        ctx.editor.history.end();
      },
    },
    resizing: {
      enter(ctx) {
        ctx.editor.history.begin();
        const r = ctx.data.resize;
        if (r) ctx.editor.snapping.begin(r.items.map((i) => i.id));
        ctx.editor.view?.root.classList.add("cv-dragging");
      },
      pointerMove(e, ctx) {
        const r = ctx.data.resize;
        const down = ctx.data.down;
        if (!r || !down) return;
        const { editor } = ctx;
        const { box, handle, items } = r;
        const types = items.map((it) => editor.types.get(it.type));
        // Text and images only scale evenly; a selection of just those keeps its shape.
        const boxy = types.some((t) => t?.resize === "box");
        const grab = handlePoint(box, handle);
        const p = { x: grab.x + e.world.x - down.world.x, y: grab.y + e.world.y - down.world.y };
        const next = editor.snapping.resize(
          box,
          handle,
          p,
          { keepAspect: e.shift || !boxy, fromCenter: e.alt },
          e.mod,
        );
        const sx = next.w / Math.max(box.w, 1e-9),
          sy = next.h / Math.max(box.h, 1e-9);
        const { hx, hy } = handleAxes(handle);
        const even = hx && !hy ? sx : hy && !hx ? sy : Math.sqrt(sx * sy);
        editor.store.transact(() => {
          items.forEach((it, i) => {
            const mode = types[i]?.resize ?? "scale";
            const x = next.x + (it.x - box.x) * sx,
              y = next.y + (it.y - box.y) * sy;
            if (mode === "scale") editor.store.update(it.id, { x, y, scale: it.scale * even });
            else if (mode === "box") {
              // Map the item's bounds, then step back in by its margins (an ink pen's
              // half-width), which don't stretch: the selection edge follows the pointer.
              const b = r.bounds[i]!;
              const l = it.x - b.x,
                t = it.y - b.y;
              const rr = b.x + b.w - (it.x + it.w * it.scale),
                bb = b.y + b.h - (it.y + it.h * it.scale);
              const m = mapBox(b, box, next);
              const to = {
                x: m.x + l,
                y: m.y + t,
                w: Math.max(0, m.w - l - rr),
                h: Math.max(0, m.h - t - bb),
              };
              const type = types[i]!;
              editor.store.update(
                it.id,
                type.resizeTo
                  ? type.resizeTo(it, to)
                  : { x: to.x, y: to.y, w: to.w / it.scale, h: to.h / it.scale },
              );
            } else editor.store.update(it.id, { x, y });
          });
        });
      },
      pointerUp: () => "idle",
      cancel(ctx) {
        const r = ctx.data.resize;
        if (r)
          ctx.editor.store.transact(() => {
            for (const it of r.items) {
              const { x, y, w, h, scale, data } = it;
              ctx.editor.store.update(it.id, { x, y, w, h, scale, data });
            }
          });
        return "idle";
      },
      exit(ctx) {
        ctx.editor.snapping.end();
        ctx.editor.view?.root.classList.remove("cv-dragging");
        if (ctx.data.resize)
          ctx.editor.emit("transformEnd", {
            ids: ctx.data.resize.items.map((i) => i.id),
            kind: "resize",
          });
        ctx.editor.history.end();
        ctx.data.resize = null;
      },
    },
  },
});
