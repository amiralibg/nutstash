import type { Editor } from "../editor.js";
import type { Point } from "../math.js";
import { defineTool } from "./tool.js";

/** Drags the view. Also borrowed for space-drag, middle-drag and one-finger touch. */
export const panTool = defineTool<"idle" | "panning", { last: Point | null }, Editor>({
  id: "pan",
  cursor: "grab",
  initial: "idle",
  context: () => ({ last: null }),
  states: {
    idle: {
      pointerDown(e, ctx) {
        ctx.data.last = e.screen;
        ctx.editor.view?.root.classList.add("cv-panning");
        return "panning";
      },
    },
    panning: {
      pointerMove(e, ctx) {
        const last = ctx.data.last ?? e.screen;
        ctx.editor.camera.panBy(e.screen.x - last.x, e.screen.y - last.y);
        ctx.data.last = e.screen;
      },
      pointerUp: () => "idle",
      cancel: () => "idle",
      exit(ctx) {
        ctx.data.last = null;
        ctx.editor.view?.root.classList.remove("cv-panning");
      },
    },
  },
});
