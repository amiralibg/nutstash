import type { Editor } from "@wisp/canvas-core";
import {
  linesFromText,
  planAddLines,
  planMoveLines,
  sectionsOf,
  sectionOf,
  taskWithChildren,
  type DocItem,
  type Section,
  type SectionOp,
} from "@wisp/shared";
import { now as clockNow } from "./clock.js";
import { isLoop, loopOutline } from "./loops.js";
import { boxOf, setLoopOutline } from "./tidy.js";
import { newLineId, type TextData } from "./types/text.js";

/**
 * The canvas's side of sections (see `@wisp/shared` sections): the store as the planners
 * read it, with measured sizes, and their operations applied as one undo step.
 */
export function canvasItems(editor: Editor): DocItem[] {
  const out: DocItem[] = [];
  for (const it of editor.store.all()) {
    if (it.type === "ink" && !isLoop(it)) continue;
    const box = boxOf(editor, it.id);
    if (!box) continue;
    out.push({
      id: it.id,
      type: it.type,
      x: it.x,
      y: it.y,
      box,
      ...(it.type === "text" ? { lines: (it.data as unknown as TextData).lines } : {}),
      ...(isLoop(it) ? { outline: loopOutline(it) } : {}),
    });
  }
  return out;
}

export const canvasSections = (editor: Editor): Section[] => sectionsOf(canvasItems(editor));

/** The section a block is in, if any. */
export function sectionOfItem(editor: Editor, itemId: string): Section | null {
  const items = canvasItems(editor);
  return sectionOf(items, sectionsOf(items), itemId);
}

export function applyOps(editor: Editor, ops: readonly SectionOp[]): void {
  const t = clockNow();
  for (const op of ops) {
    if (op.op === "create")
      editor.createItems([
        {
          type: "text",
          x: op.x,
          y: op.y,
          data: { lines: op.lines },
          meta: { touched: t, created: t },
        },
      ]);
    else if (op.op === "lines") editor.store.update<TextData>(op.id, { data: { lines: op.lines } });
    else if (op.op === "move") {
      const it = editor.store.get(op.id);
      if (it) editor.store.update(op.id, { y: it.y + op.dy });
    } else if (op.op === "outline") {
      const it = editor.store.get(op.id);
      if (it) setLoopOutline(editor, it, op.points);
    } else {
      // Emptied first: a block whose tasks moved away isn't something to keep in Let go.
      editor.store.update<TextData>(op.id, { data: { lines: [] } });
      editor.store.delete(op.id);
    }
  }
}

/** Moves a task (with its steps and sub-tasks) to the top of a section's list. */
export function moveTask(editor: Editor, itemId: string, lineId: string, sectionId: string): void {
  const it = editor.store.get<TextData>(itemId);
  if (!it) return;
  const ids = taskWithChildren(it.data.lines, lineId);
  editor.history.group(() =>
    editor.store.transact(() =>
      applyOps(editor, planMoveLines(canvasItems(editor), itemId, ids, sectionId)),
    ),
  );
}

/**
 * Adds a new task line into a named section's list (top of the list), or onto the canvas
 * center if no section is given. Respects `@time` tokens.
 */
export function addTaskToSection(
  editor: Editor,
  sectionId: string | null,
  rawText: string,
  timeZone: string,
): void {
  const t = clockNow();
  const trimmed = rawText.trim();
  if (!trimmed) return;
  const lineText = /^\s*\[[ xX]?\]/.test(trimmed) ? trimmed : `[ ] ${trimmed}`;
  const lines = linesFromText(lineText, { now: t, timeZone, newId: newLineId });
  if (!lines.length) return;
  editor.history.group(() =>
    editor.store.transact(() => {
      if (sectionId) {
        const ops = planAddLines(canvasItems(editor), sectionId, lines, { top: true });
        if (ops.length) {
          applyOps(editor, ops);
          return;
        }
      }
      const c = editor.viewportCenter();
      editor.createItems([
        {
          type: "text",
          x: c.x - 100,
          y: c.y - 40,
          data: { lines },
          meta: { touched: t, created: t },
        },
      ]);
    }),
  );
}
