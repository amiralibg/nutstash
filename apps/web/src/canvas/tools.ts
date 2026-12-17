import { now as clockNow } from "./clock.js";
import {
  DRAG_THRESHOLD,
  defineTool,
  type CanvasPointer,
  type Editor,
  type Point,
} from "@wisp/canvas-core";
import { ui } from "./ui.js";

interface WriteData {
  down: CanvasPointer | null;
  origin: Point | null;
  cam: Point | null;
}

/**
 * Write and Task: click empty canvas to start a block there, click a block to edit it.
 * Dragging a block moves it; dragging empty canvas pans.
 */
function writeLike(id: "write" | "task", prefix: string) {
  return defineTool<
    "idle" | "pointingItem" | "pointingCanvas" | "dragging" | "panning",
    WriteData,
    Editor
  >({
    id,
    cursor: id === "write" ? "text" : "copy",
    initial: "idle",
    context: () => ({ down: null, origin: null, cam: null }),
    states: {
      idle: {
        pointerDown(e, ctx) {
          ctx.data.down = e;
          if (e.itemId) return "pointingItem";
          return "pointingCanvas";
        },
      },
      pointingItem: {
        pointerMove(e, ctx) {
          const d = ctx.data.down;
          if (d && Math.hypot(e.screen.x - d.screen.x, e.screen.y - d.screen.y) > DRAG_THRESHOLD)
            return "dragging";
        },
        pointerUp(e, ctx) {
          const id = ctx.data.down?.itemId;
          if (id) {
            ui.set({ editClick: e.screen });
            ctx.editor.open(id);
          }
          return "idle";
        },
        cancel: () => "idle",
      },
      dragging: {
        enter(ctx) {
          const id = ctx.data.down?.itemId;
          const it = id ? ctx.editor.store.get(id) : undefined;
          ctx.data.origin = it ? { x: it.x, y: it.y } : null;
          ctx.editor.history.begin();
        },
        pointerMove(e, ctx) {
          const d = ctx.data.down,
            o = ctx.data.origin;
          if (!d?.itemId || !o) return;
          ctx.editor.store.update(d.itemId, {
            x: o.x + e.world.x - d.world.x,
            y: o.y + e.world.y - d.world.y,
          });
        },
        pointerUp: () => "idle",
        cancel: () => "idle",
        exit(ctx) {
          const id = ctx.data.down?.itemId;
          if (id) ctx.editor.emit("transformEnd", { ids: [id], kind: "move" });
          ctx.editor.history.end();
        },
      },
      pointingCanvas: {
        pointerMove(e, ctx) {
          const d = ctx.data.down;
          if (d && Math.hypot(e.screen.x - d.screen.x, e.screen.y - d.screen.y) > DRAG_THRESHOLD)
            return "panning";
        },
        pointerUp(e, ctx) {
          // A click while a block is open just closes it.
          if (ui.get().editingId) return "idle";
          startBlock(ctx.editor, { x: e.world.x, y: e.world.y - 14 }, prefix);
          return "idle";
        },
        cancel: () => "idle",
      },
      panning: {
        enter(ctx) {
          ctx.data.cam = ctx.data.down?.screen ?? null;
        },
        pointerMove(e, ctx) {
          const last = ctx.data.cam ?? e.screen;
          ctx.editor.camera.panBy(e.screen.x - last.x, e.screen.y - last.y);
          ctx.data.cam = e.screen;
        },
        pointerUp: () => "idle",
        cancel: () => "idle",
      },
    },
  });
}

/** Creates a text block at a world point and opens it for typing. */
export function startBlock(editor: Editor, at: Point, prefix = ""): string | undefined {
  const now = clockNow();
  const lines = prefix
    ? [
        {
          id: crypto.randomUUID().slice(0, 12),
          text: prefix,
          created: now,
          touched: now,
          postpones: 0,
        },
      ]
    : [];
  const [id] = editor.createItems([
    { type: "text", x: at.x, y: at.y, data: { lines }, meta: { touched: now } },
  ]);
  if (id) {
    ui.set({ editingId: id });
    // Mount now rather than next frame, so the first keystrokes land in the new block.
    editor.view?.flushNow();
  }
  return id;
}

export const writeTool = writeLike("write", "");
export const taskTool = writeLike("task", "[ ] ");
