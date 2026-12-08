import { getStroke } from "perfect-freehand";
import type { Editor } from "../editor.js";
import type { InkPoint } from "../ink-codec.js";
import { inkFromPoints } from "../ink.js";
import { defineTool } from "./tool.js";

export interface DrawData {
  points: InkPoint[];
  pressure: boolean;
  /** Item under the press, for shift-click toggling instead of drawing a dot. */
  itemId: string | null;
  frame: number;
}

/** A live stroke's outline in screen space, for the overlay while drawing. */
export function screenPath(
  editor: Editor,
  pts: readonly InkPoint[],
  size: number,
  pressure: boolean,
): string {
  const outline = getStroke(
    pts.map((p) => {
      const s = editor.worldToScreen(p);
      return [s.x, s.y, p.p];
    }),
    {
      size: size * editor.camera.get().z,
      thinning: 0.5,
      smoothing: 0.5,
      streamline: 0.4,
      simulatePressure: !pressure,
    },
  );
  if (outline.length < 2) return "";
  return (
    "M" +
    outline.map((q) => `${(q[0] as number).toFixed(1)} ${(q[1] as number).toFixed(1)}`).join("L") +
    "Z"
  );
}

/** Freehand ink. Commits one `ink` item per stroke and emits `strokeCommit`. */
export const drawTool = defineTool<"idle" | "drawing", DrawData, Editor>({
  id: "draw",
  cursor: "crosshair",
  initial: "idle",
  context: () => ({ points: [], pressure: false, itemId: null, frame: 0 }),
  states: {
    idle: {
      pointerDown(e, ctx) {
        // Real pressure only from pens; mice and fingers report a constant 0.5.
        ctx.data.pressure = e.pointerType === "pen" && e.pressure > 0 && e.pressure !== 0.5;
        ctx.data.points = [...e.samples];
        ctx.data.itemId = e.itemId;
        return "drawing";
      },
    },
    drawing: {
      pointerMove(e, ctx) {
        ctx.data.points.push(...e.samples);
        const { editor } = ctx;
        if (!ctx.data.frame) {
          ctx.data.frame = requestAnimationFrame(() => {
            ctx.data.frame = 0;
            editor.view?.setLiveStroke(
              screenPath(editor, ctx.data.points, editor.options.inkSize ?? 3, ctx.data.pressure),
            );
          });
        }
      },
      pointerUp(e, ctx) {
        const { editor } = ctx;
        const pts = ctx.data.points;
        const first = pts[0];
        const span = first
          ? Math.max(...pts.map((p) => Math.hypot(p.x - first.x, p.y - first.y))) *
            editor.camera.get().z
          : 0;
        if (e.shift && ctx.data.itemId && span < 3) {
          editor.selection.toggle(ctx.data.itemId);
          return "idle";
        }
        if (pts.length === 0) return "idle";
        const ink = inkFromPoints(pts, {
          size: editor.options.inkSize ?? 3,
          pressure: ctx.data.pressure,
          zoom: editor.camera.get().z,
        });
        const [id] = editor.createItems([{ type: "ink", ...ink, data: { ...ink.data } }]);
        if (id) editor.emit("strokeCommit", { id, points: pts });
        return "idle";
      },
      cancel: () => "idle",
      exit(ctx) {
        cancelAnimationFrame(ctx.data.frame);
        ctx.data.frame = 0;
        ctx.data.points = [];
        ctx.editor.view?.setLiveStroke("");
      },
    },
  },
});
