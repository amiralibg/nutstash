import { parseLine, type LineRecord } from "@wisp/shared";
import type * as Y from "yjs";

/** One line of the JSON snapshot. */
export interface SnapshotLine {
  id: string;
  text: string;
  kind: string;
  done: boolean;
  due: number | null;
  /** +1h: hidden from Now until then; reminders fire again at this time. */
  snooze: number | null;
  touched: number;
}

/** A plain, Yjs-free view of the canvas for AI and backups. */
export interface CanvasSnapshot {
  version: 1;
  items: {
    id: string;
    type: string;
    x: number;
    y: number;
    lines?: SnapshotLine[];
    loop?: { hue: number };
    label?: string;
    touched: number | null;
  }[];
  memory: { id: string; text: string; at: number }[];
  oneThing: { itemId: string; setAt: number } | null;
}

/** A due line or timer end, as stored in `reminders`. */
export interface DerivedReminder {
  itemId: string;
  lineId: string;
  dueAt: number;
  label: string;
  isTask: boolean;
  kind: "line" | "timer";
}

const num = (v: unknown, d = 0) => (typeof v === "number" ? v : d);

/** Reads the canvas document into plain data. Unknown item types are kept with their geometry. */
export function snapshotOf(doc: Y.Doc): CanvasSnapshot {
  const items: CanvasSnapshot["items"] = [];
  for (const [id, y] of doc.getMap<Y.Map<unknown>>("items").entries()) {
    const type = String(y.get("type") ?? "");
    const data = y.get("data") as Y.Map<unknown> | undefined;
    const meta = y.get("meta") as Y.Map<unknown> | undefined;
    const base = {
      id,
      type,
      x: num(y.get("x")),
      y: num(y.get("y")),
      touched: (meta?.get("touched") as number | undefined) ?? null,
    };
    if (type === "text") {
      const lines = (data?.get("lines") as LineRecord[] | undefined) ?? [];
      items.push({
        ...base,
        lines: lines.map((l) => {
          const p = parseLine(l.text);
          return {
            id: l.id,
            text: l.text,
            kind: p.kind,
            done: p.done,
            due: l.due ?? null,
            snooze: l.snoozeUntil ?? null,
            touched: l.touched,
          };
        }),
      });
    } else if (type === "ink" && meta?.get("loop") === true)
      items.push({ ...base, loop: { hue: num(meta.get("hue")) } });
    else if (type === "timer") items.push({ ...base, label: String(data?.get("label") ?? "") });
    else items.push(base);
  }
  const memory = doc.getArray<{ id: string; text: string; at: number }>("memory").toArray();
  const one = doc.getMap("wisp").get("oneThing") as { itemId: string; setAt: number } | undefined;
  return { version: 1, items, memory, oneThing: one ?? null };
}

/** Open due lines (not done) and running timers: what notifications and /now look at. */
export function remindersOf(snap: CanvasSnapshot, doc: Y.Doc): DerivedReminder[] {
  const out: DerivedReminder[] = [];
  for (const it of snap.items) {
    for (const l of it.lines ?? []) {
      if (!l.due || l.done) continue;
      out.push({
        itemId: it.id,
        lineId: l.id,
        // A snoozed line is due again when the snooze ends: a new reminder, sent once more.
        dueAt: l.snooze && l.snooze > l.due ? l.snooze : l.due,
        label: parseLine(l.text)
          .body.replace(/(^|\s)@\S+/g, "")
          .trim(),
        isTask: l.kind === "task",
        kind: "line",
      });
    }
    if (it.type === "timer") {
      const data = doc.getMap<Y.Map<unknown>>("items").get(it.id)?.get("data") as
        Y.Map<unknown> | undefined;
      const end = data?.get("end");
      if (typeof end === "number")
        out.push({
          itemId: it.id,
          lineId: "timer",
          dueAt: end,
          label: it.label ?? "Focus block",
          isTask: false,
          kind: "timer",
        });
    }
  }
  return out;
}
