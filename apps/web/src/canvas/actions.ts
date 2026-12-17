import type { Editor } from "@wisp/canvas-core";
import {
  taskWithChildren,
  blockText,
  completeRecurringLine,
  HOUR,
  parseLine,
  reconcileLines,
  toggleTaskText,
  type LineRecord,
} from "@wisp/shared";
import { now } from "./clock.js";
import type { WispDoc } from "./doc.js";
import type { TextData } from "./types/text.js";
import { newLineId } from "./types/text.js";

function lines(editor: Editor, itemId: string): LineRecord[] | null {
  const it = editor.store.get<TextData>(itemId);
  return it?.type === "text" ? [...it.data.lines] : null;
}

function save(editor: Editor, itemId: string, next: LineRecord[], meta?: Record<string, unknown>) {
  editor.store.update<TextData>(itemId, { data: { lines: next }, ...(meta ? { meta } : {}) });
}

/** Ticks a task line (or unticks it). Repeating tasks roll to their next due time. Returns true when completed. */
export function toggleLine(
  editor: Editor,
  itemId: string,
  lineId: string,
  timeZone: string,
): boolean {
  const ls = lines(editor, itemId);
  const i = ls?.findIndex((l) => l.id === lineId) ?? -1;
  if (!ls || i < 0) return false;
  const line = ls[i]!;
  const rolled = completeRecurringLine(line, now(), timeZone);
  if (rolled) {
    save(
      editor,
      itemId,
      ls.map((l, k) => (k === i ? rolled : l)),
      { touched: rolled.touched },
    );
    return true;
  }
  const wasDone = parseLine(line.text).done;
  const text = toggleTaskText(line.text);
  const next = reconcileLines(ls, blockText(ls.map((l, k) => (k === i ? { ...l, text } : l))), {
    now: now(),
    timeZone,
    newId: newLineId,
  });
  save(editor, itemId, next);
  return !wasDone;
}

/** "+1h": hides the line from Now for an hour and counts a postponement. */
export function snoozeLine(editor: Editor, itemId: string, lineId: string): void {
  const ls = lines(editor, itemId);
  if (!ls) return;
  const t = now();
  save(
    editor,
    itemId,
    ls.map((l) =>
      l.id === lineId ? { ...l, snoozeUntil: t + HOUR, postpones: (l.postpones ?? 0) + 1 } : l,
    ),
  );
}

/** "Keep": the block is fresh again; only dated open tasks count a postponement. */
export function keepBlock(editor: Editor, itemId: string): void {
  const ls = lines(editor, itemId);
  const t = now();
  if (!ls) {
    editor.store.update(itemId, { meta: { touched: t } });
    return;
  }
  const next = ls.map((l) => {
    const p = parseLine(l.text);
    return p.kind === "task" && !p.done
      ? { ...l, touched: t, postpones: l.due ? (l.postpones ?? 0) + 1 : (l.postpones ?? 0) }
      : l;
  });
  save(editor, itemId, next, { touched: t });
}

/** "Let go": out of the canvas, into the archive (via the editor's itemDelete). */
export function letGo(editor: Editor, itemId: string): void {
  fadeOut(editor, itemId, -16);
}

/** "Archive": out of the canvas and into the Archive, kept until restored. */
export function archiveBlock(editor: Editor, wisp: WispDoc, itemId: string): void {
  wisp.keepOnDelete([itemId]);
  fadeOut(editor, itemId, 16);
}

/** Fades an item away (up for Let go, down into the Archive), then deletes it. */
function fadeOut(editor: Editor, itemId: string, dy: number): void {
  const el = editor.view?.elementFor(itemId);
  const done = () => editor.deleteItems([itemId]);
  if (!el || matchMedia("(prefers-reduced-motion: reduce)").matches) return done();
  el.animate(
    [
      { opacity: getComputedStyle(el).opacity, filter: "blur(0)" },
      {
        opacity: 0,
        filter: "blur(8px)",
        transform: `${el.style.transform} translateY(${dy}px) scale(${dy < 0 ? 1.06 : 0.94})`,
      },
    ],
    { duration: 550, easing: "ease-in" },
  ).onfinish = done;
}

/** Puts `→ step` right under a task line, one level deeper. */
export function insertStep(
  editor: Editor,
  itemId: string,
  lineId: string,
  step: string,
  timeZone: string,
): void {
  const ls = lines(editor, itemId);
  const i = ls?.findIndex((l) => l.id === lineId) ?? -1;
  if (!ls || i < 0) return;
  const indent = "  ".repeat(parseLine(ls[i]!.text).indent + 1);
  const texts = ls.map((l) => l.text);
  texts.splice(i + 1, 0, `${indent}→ ${step.trim()}`);
  const next = reconcileLines(ls, texts.join("\n"), { now: now(), timeZone, newId: newLineId });
  save(editor, itemId, next);
}

/**
 * "Let go" of one task (and its steps): into the archive as a block of its own, so search
 * finds it and Restore brings it back; the rest of the block stays.
 */
export function letGoTask(
  editor: Editor,
  wisp: WispDoc,
  itemId: string,
  lineId: string,
  kept = false,
): void {
  const it = editor.store.get<TextData>(itemId);
  if (!it) return;
  const ids = new Set(taskWithChildren(it.data.lines, lineId));
  const keep = it.data.lines.filter((l) => !ids.has(l.id));
  if (!keep.some((l) => l.text.trim()))
    return kept ? archiveBlock(editor, wisp, itemId) : letGo(editor, itemId);
  const gone = it.data.lines.filter((l) => ids.has(l.id));
  editor.history.group(() => {
    wisp.archiveItems(
      [{ ...it, id: `${itemId}:${lineId}`, data: { lines: gone } }],
      undefined,
      kept,
    );
    save(editor, itemId, keep);
  });
}

/** "Archive" one task (and its steps): like Let go, but kept until restored. */
export function archiveTask(editor: Editor, wisp: WispDoc, itemId: string, lineId: string): void {
  letGoTask(editor, wisp, itemId, lineId, true);
}

/**
 * Moves every checked `[x]` task (and its indented steps) off the canvas into Archive so
 * lists stay clear without losing anything. Returns how many tasks were archived.
 */
export function archiveDoneTasks(editor: Editor, wisp: WispDoc): number {
  let count = 0;
  editor.history.group(() => {
    for (const it of editor.store.all()) {
      if (it.type !== "text") continue;
      const ls = (it.data as unknown as TextData).lines ?? [];
      const drop = new Set<string>();
      for (const l of ls) {
        if (drop.has(l.id)) continue;
        const p = parseLine(l.text);
        if (p.kind === "task" && p.done) {
          count++;
          for (const id of taskWithChildren(ls, l.id)) drop.add(id);
        }
      }
      if (!drop.size) continue;
      const keep = ls.filter((l) => !drop.has(l.id));
      const gone = ls.filter((l) => drop.has(l.id));
      if (!keep.some((l) => l.text.trim())) {
        wisp.keepOnDelete([it.id]);
        editor.deleteItems([it.id]);
      } else {
        wisp.archiveItems(
          [{ ...it, id: `${it.id}:done:${now()}`, data: { lines: gone } }],
          undefined,
          true,
        );
        save(editor, it.id, keep);
      }
    }
  });
  return count;
}
