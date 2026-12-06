import type { Editor } from "../editor.js";
import type { Point } from "../math.js";
import { defineTool } from "./tool.js";

export interface EraseData {
  last: Point | null;
}

/** Screen-pixel radius of the eraser. */
export const ERASER_RADIUS = 8;

function sweep(editor: Editor, from: Point, to: Point): void {
  const steps = Math.max(1, Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 4));
  const hits = new Set<string>();
  for (let i = 0; i <= steps; i++) {
    const p = {
      x: from.x + ((to.x - from.x) * i) / steps,
      y: from.y + ((to.y - from.y) * i) / steps,
    };
    for (const id of editor.hitTestAll(p, ERASER_RADIUS)) hits.add(id);
  }
  const filter = editor.options.erasable;
  const ids = [...hits].filter((id) => {
    const it = editor.store.get(id);
    return it && (!filter || filter(it));
  });
  if (ids.length) editor.deleteItems(ids);
}

/** Removes whatever it touches. One sweep is one undo step. */
export const eraseTool = defineTool<"idle" | "erasing", EraseData, Editor>({
  id: "erase",
  cursor: "cell",
  initial: "idle",
  context: () => ({ last: null }),
  states: {
    idle: {
      pointerDown(e, ctx) {
        ctx.editor.history.begin();
        ctx.data.last = e.screen;
        sweep(ctx.editor, e.screen, e.screen);
        return "erasing";
      },
    },
    erasing: {
      pointerMove(e, ctx) {
        sweep(ctx.editor, ctx.data.last ?? e.screen, e.screen);
        ctx.data.last = e.screen;
      },
      pointerUp: () => "idle",
      cancel: () => "idle",
      exit(ctx) {
        ctx.editor.history.end();
        ctx.data.last = null;
      },
    },
  },
});
