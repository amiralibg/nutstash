import { bindingAt } from "../bindings.js";
import type { Editor } from "../editor.js";
import { inkFromShape } from "../ink.js";
import type { Point } from "../math.js";
import { constrainShape, shapePoints, type ShapeKind } from "../shapes.js";
import { screenPath } from "./draw.js";
import { defineTool } from "./tool.js";

export interface ShapeToolData {
  from: Point | null;
  to: Point | null;
  seed: number;
  frame: number;
}

/** Screen pixels a drag must cover before it makes a shape. */
const MIN_DRAG = 6;

/**
 * A tool that drags out a hand-drawn rectangle, ellipse or arrow. Shift makes a square or
 * circle, or snaps an arrow to 15°. Commits one `ink` item with its `shape` set and emits
 * `strokeCommit` with `shape`. An arrow whose end lands on an item is attached to it.
 */
export function shapeTool(kind: ShapeKind) {
  return defineTool<"idle" | "dragging", ShapeToolData, Editor>({
    id: kind,
    cursor: "crosshair",
    usesShift: true,
    initial: "idle",
    context: () => ({ from: null, to: null, seed: 0, frame: 0 }),
    states: {
      idle: {
        pointerDown(e, ctx) {
          ctx.data.from = e.world;
          ctx.data.to = e.world;
          ctx.data.seed = Math.floor(Math.random() * 1e9);
          return "dragging";
        },
      },
      dragging: {
        pointerMove(e, ctx) {
          const { editor } = ctx;
          const from = ctx.data.from!;
          ctx.data.to = e.shift ? constrainShape(kind, from, e.world) : e.world;
          if (ctx.data.frame) return;
          ctx.data.frame = requestAnimationFrame(() => {
            ctx.data.frame = 0;
            const pts = shapePoints(kind, from, ctx.data.to!, ctx.data.seed);
            editor.view?.setLiveStroke(screenPath(editor, pts, editor.options.inkSize ?? 3, false));
          });
        },
        pointerUp(e, ctx) {
          const { editor } = ctx;
          const from = ctx.data.from!;
          const to = e.shift ? constrainShape(kind, from, e.world) : e.world;
          const z = editor.camera.get().z;
          const span = (kind === "arrow" ? Math.hypot : Math.min)(
            Math.abs(to.x - from.x) * z,
            Math.abs(to.y - from.y) * z,
          );
          if (span < MIN_DRAG) return "idle";
          const ink = inkFromShape(kind, from, to, {
            seed: ctx.data.seed,
            size: editor.options.inkSize ?? 3,
            ...(kind === "arrow"
              ? { start: bindingAt(editor, from), end: bindingAt(editor, to) }
              : {}),
          });
          const [id] = editor.createItems([{ type: "ink", ...ink, data: { ...ink.data } }]);
          if (id)
            editor.emit("strokeCommit", {
              id,
              points: shapePoints(kind, from, to, ctx.data.seed),
              shape: kind,
            });
          return "idle";
        },
        cancel: () => "idle",
        exit(ctx) {
          cancelAnimationFrame(ctx.data.frame);
          ctx.data.frame = 0;
          ctx.data.from = ctx.data.to = null;
          ctx.editor.view?.setLiveStroke("");
        },
      },
    },
  });
}

export const rectTool = shapeTool("rect");
export const ellipseTool = shapeTool("ellipse");
export const arrowTool = shapeTool("arrow");
