import { inkFromPoints, keyBetween, type InkPoint } from "@wisp/canvas-core/headless";
import {
  blockText,
  extractRemember,
  findAtTime,
  HOUR,
  linesFromText,
  parseLine,
  reconcileLines,
  toggleTaskText,
  type LineRecord,
} from "@wisp/shared";
import { randomUUID } from "node:crypto";
import * as Y from "yjs";

/** Captures arriving this close together from the same chat go into one block. */
export const BURST_MS = 2 * 60_000;
const LINE_H = 27;
const INBOX_W = 1100;
const INBOX_H = 900;

export const newLineId = () => randomUUID().slice(0, 12);

/** What a capture turned into, for the reply's Undo and "Make it a task". */
export interface CaptureResult {
  itemId: string;
  lineIds: string[];
  /** Appended to the previous capture block (a burst). */
  merged: boolean;
  /** Arrived as a task (`[ ]`). */
  task: boolean;
  remembered: string[];
  /** Nothing was placed: the capture was only `remember:` lines. */
  onlyMemory: boolean;
}

export type CaptureInput =
  | { kind: "text"; text: string; source: string }
  | {
      kind: "image";
      variants: { px: number; key: string }[];
      w: number;
      h: number;
      caption: string;
      source: string;
    }
  | { kind: "voice"; key: string; mime: string; seconds: number; caption: string; source: string }
  | {
      kind: "link";
      url: string;
      title: string;
      description: string;
      site: string;
      image: string | null;
      source: string;
    };

type ItemMap = Y.Map<Y.Map<unknown>>;
const items = (doc: Y.Doc): ItemMap => doc.getMap("items");

function topZ(doc: Y.Doc): string | null {
  let max: string | null = null;
  for (const y of items(doc).values()) {
    const z = y.get("z");
    if (typeof z === "string" && (max === null || z > max)) max = z;
  }
  return max;
}

/** Adds an item the way the engine's store does. */
export function addItem(
  doc: Y.Doc,
  input: {
    id?: string;
    type: string;
    x: number;
    y: number;
    w?: number;
    h?: number;
    scale?: number;
    data: Record<string, unknown>;
    meta?: Record<string, unknown>;
  },
): string {
  const id = input.id ?? randomUUID();
  const y = new Y.Map<unknown>();
  const data = new Y.Map<unknown>();
  for (const [k, v] of Object.entries(input.data)) data.set(k, v ?? null);
  const meta = new Y.Map<unknown>();
  for (const [k, v] of Object.entries(input.meta ?? {})) meta.set(k, v);
  y.set("type", input.type);
  y.set("v", 1);
  y.set("x", input.x);
  y.set("y", input.y);
  y.set("w", input.w ?? 0);
  y.set("h", input.h ?? 0);
  y.set("rotation", 0);
  y.set("scale", input.scale ?? 1);
  y.set("z", keyBetween(topZ(doc), null));
  y.set("data", data);
  y.set("meta", meta);
  items(doc).set(id, y);
  return id;
}

const linesOf = (y: Y.Map<unknown>): LineRecord[] =>
  ((y.get("data") as Y.Map<unknown> | undefined)?.get("lines") as LineRecord[] | undefined) ?? [];
const setLines = (y: Y.Map<unknown>, lines: LineRecord[]) =>
  (y.get("data") as Y.Map<unknown>).set("lines", lines);

/** The `# Inbox` heading block, if the canvas has one. */
export function findInbox(doc: Y.Doc): { id: string; x: number; y: number } | null {
  for (const [id, y] of items(doc).entries()) {
    if (y.get("type") !== "text") continue;
    const first = linesOf(y)[0];
    if (first && /^#\s+inbox\s*$/i.test(first.text))
      return { id, x: Number(y.get("x")), y: Number(y.get("y")) };
  }
  return null;
}

/** A hand-drawn-looking loop around a box (same shape as the canvas's imported loops). */
export function loopPoints(x: number, y: number, w: number, h: number, seed = 1): InkPoint[] {
  const out: InkPoint[] = [];
  for (let a = -0.25; a <= Math.PI * 2 + 0.2; a += 0.08) {
    const j = 1 + 0.035 * Math.sin(a * 3 + seed) + 0.02 * Math.sin(a * 7 + seed * 2);
    out.push({
      x: x + w / 2 + Math.cos(a) * (w / 2) * j,
      y: y + h / 2 + Math.sin(a) * (h / 2) * j,
      p: 0.5,
    });
  }
  return out;
}

/** Creates the Inbox heading and its loop, above everything else on the canvas. */
export function ensureInbox(doc: Y.Doc, now: number): { id: string; x: number; y: number } {
  const found = findInbox(doc);
  if (found) return found;
  let minX = Infinity,
    minY = Infinity;
  for (const y of items(doc).values()) {
    minX = Math.min(minX, Number(y.get("x")));
    minY = Math.min(minY, Number(y.get("y")));
  }
  const x = Number.isFinite(minX) ? minX : 0;
  const y = Number.isFinite(minY) ? minY - INBOX_H - 200 : 0;
  const ink = inkFromPoints(loopPoints(x - 60, y - 60, INBOX_W, INBOX_H), {
    size: 2.4,
    pressure: false,
    color: "hsl(230 55% 58%)",
    fill: "hsl(230 75% 60% / 0.13)",
  });
  addItem(doc, {
    type: "ink",
    x: ink.x,
    y: ink.y,
    w: ink.w,
    h: ink.h,
    data: { ...ink.data },
    meta: { loop: true, hue: 230, touched: now, created: now },
  });
  const id = addItem(doc, {
    type: "text",
    x,
    y,
    data: {
      lines: [{ id: newLineId(), text: "# Inbox", created: now, touched: now, postpones: 0 }],
    },
    meta: { touched: now },
  });
  return { id, x, y };
}

/** A capture with an `@time` that reads like something to do arrives as a task. */
export function readsLikeTask(line: string, timeZone: string, now: number): boolean {
  const p = parseLine(line);
  if (p.kind !== "text") return false;
  const tok = findAtTime(p.body, now, timeZone);
  if (!tok || tok.kind === "unknown") return false;
  const words = p.body.trim().split(/\s+/).length;
  return words <= 15 && !/\?\s*$/.test(p.body);
}

function captureBlocks(doc: Y.Doc, inbox: { id: string; x: number; y: number }) {
  const out: { id: string; y: Y.Map<unknown> }[] = [];
  for (const [id, y] of items(doc).entries()) {
    const meta = y.get("meta") as Y.Map<unknown> | undefined;
    if (!meta?.get("capture") || id === inbox.id) continue;
    const x = Number(y.get("x")),
      yy = Number(y.get("y"));
    if (
      x >= inbox.x - 100 &&
      x <= inbox.x + INBOX_W &&
      yy >= inbox.y &&
      yy <= inbox.y + INBOX_H * 2
    )
      out.push({ id, y });
  }
  return out;
}

/** Height a block takes, roughly, for pushing older captures down. */
const heightOf = (y: Y.Map<unknown>) => {
  const t = y.get("type");
  if (t === "text") return linesOf(y).length * LINE_H + 24;
  if (t === "image") return Number((y.get("data") as Y.Map<unknown>).get("h") ?? 180) + 24;
  return 90;
};

/**
 * Puts a capture into the `# Inbox` loop, newest on top: older capture blocks move down to
 * make room. Text arriving within two minutes of the last capture from the same source joins
 * that block. `remember:` lines go to memory instead.
 */
export function captureInto(
  doc: Y.Doc,
  input: CaptureInput,
  opts: { now: number; timeZone: string },
): CaptureResult {
  const { now, timeZone } = opts;
  const inbox = ensureInbox(doc, now);
  const remembered: string[] = [];
  let text = input.kind === "text" ? input.text : input.kind === "link" ? "" : input.caption;
  if (text) {
    const r = extractRemember(text.replace(/\r\n?/g, "\n").trim());
    text = r.text.trim();
    remembered.push(...r.facts);
    const memory = doc.getArray<{ id: string; text: string; at: number }>("memory");
    for (const f of r.facts) memory.push([{ id: randomUUID(), text: f, at: now }]);
  }
  if (input.kind === "text" && !text)
    return { itemId: "", lineIds: [], merged: false, task: false, remembered, onlyMemory: true };

  let lines: LineRecord[] = [];
  let task = false;
  if (text) {
    const rows = text.split("\n");
    if (rows.length && readsLikeTask(rows[0]!, timeZone, now)) {
      rows[0] = `[ ] ${rows[0]}`;
      task = true;
    }
    lines = linesFromText(rows.join("\n"), { now, timeZone, newId: newLineId });
  }

  // A burst: join the last capture block from the same source.
  if (input.kind === "text") {
    let last: { id: string; y: Y.Map<unknown>; at: number } | null = null;
    for (const b of captureBlocks(doc, inbox)) {
      const meta = b.y.get("meta") as Y.Map<unknown>;
      const at = Number(meta.get("capturedAt") ?? 0);
      if (
        b.y.get("type") === "text" &&
        meta.get("source") === input.source &&
        now - at < BURST_MS &&
        (!last || at > last.at)
      )
        last = { ...b, at };
    }
    if (last) {
      setLines(last.y, [...linesOf(last.y), ...lines]);
      (last.y.get("meta") as Y.Map<unknown>).set("capturedAt", now);
      (last.y.get("meta") as Y.Map<unknown>).set("touched", now);
      return {
        itemId: last.id,
        lineIds: lines.map((l) => l.id),
        merged: true,
        task,
        remembered,
        onlyMemory: false,
      };
    }
  }

  const x = inbox.x,
    y = inbox.y + 80;
  const meta = { touched: now, capture: true, capturedAt: now, source: input.source };
  let id: string;
  let captionLines: LineRecord[] = [];
  if (input.kind === "text") id = addItem(doc, { type: "text", x, y, data: { lines }, meta });
  else if (input.kind === "image") {
    const w = 260,
      h = Math.round((w * input.h) / Math.max(1, input.w));
    id = addItem(doc, {
      type: "image",
      x,
      y,
      w,
      h,
      data: {
        w,
        h,
        variants: input.variants,
        rot: 0,
        shape: Math.floor(Math.random() * 4),
        alt: input.caption.slice(0, 120),
      },
      meta,
    });
    captionLines = lines;
  } else if (input.kind === "voice") {
    id = addItem(doc, {
      type: "voice",
      x,
      y,
      data: {
        key: input.key,
        mime: input.mime,
        seconds: input.seconds,
        transcript: input.caption || null,
      },
      meta,
    });
  } else {
    id = addItem(doc, {
      type: "link",
      x,
      y,
      data: {
        url: input.url,
        title: input.title,
        description: input.description,
        site: input.site,
        image: input.image,
      },
      meta,
    });
  }
  const created = items(doc).get(id)!;
  let pushed = heightOf(created) + 20;
  if (captionLines.length) {
    // A photo's caption sits under it as its own text block.
    addItem(doc, {
      type: "text",
      x,
      y: y + heightOf(created),
      data: { lines: captionLines },
      meta: { ...meta, captionOf: id },
    });
    pushed += captionLines.length * LINE_H + 24;
  }
  for (const b of captureBlocks(doc, inbox)) {
    if (b.id === id || (b.y.get("meta") as Y.Map<unknown>).get("captionOf") === id) continue;
    b.y.set("y", Number(b.y.get("y")) + pushed);
  }
  return {
    itemId: id,
    lineIds: lines.map((l) => l.id),
    merged: false,
    task,
    remembered,
    onlyMemory: false,
  };
}

/** Undo a capture: drop its lines, or the whole block if nothing else is left. */
export function undoCapture(
  doc: Y.Doc,
  r: Pick<CaptureResult, "itemId" | "lineIds" | "merged">,
): boolean {
  const y = items(doc).get(r.itemId);
  if (!y) return false;
  if (!r.merged || y.get("type") !== "text") {
    items(doc).delete(r.itemId);
    for (const [id, other] of [...items(doc).entries()])
      if ((other.get("meta") as Y.Map<unknown> | undefined)?.get("captionOf") === r.itemId)
        items(doc).delete(id);
    return true;
  }
  const keep = linesOf(y).filter((l) => !r.lineIds.includes(l.id));
  if (keep.length) setLines(y, keep);
  else items(doc).delete(r.itemId);
  return true;
}

/** "Make it a task": puts a box in front of the captured lines. */
export function makeTask(
  doc: Y.Doc,
  r: Pick<CaptureResult, "itemId" | "lineIds">,
  opts: { now: number; timeZone: string },
): boolean {
  const y = items(doc).get(r.itemId);
  if (!y || y.get("type") !== "text") return false;
  const lines = linesOf(y);
  const text = blockText(
    lines.map((l) =>
      r.lineIds.includes(l.id) && parseLine(l.text).kind === "text"
        ? { ...l, text: `[ ] ${l.text}` }
        : l,
    ),
  );
  setLines(y, reconcileLines(lines, text, { ...opts, newId: newLineId }));
  return true;
}

/** Ticks a task line (Done from the bot or a reminder). */
export function tickLine(
  doc: Y.Doc,
  itemId: string,
  lineId: string,
  opts: { now: number; timeZone: string },
): "done" | "already" | "gone" {
  const y = items(doc).get(itemId);
  const lines = y ? linesOf(y) : [];
  const i = lines.findIndex((l) => l.id === lineId);
  if (!y || i < 0) return "gone";
  if (parseLine(lines[i]!.text).done) return "already";
  const text = blockText(
    lines.map((l, k) => (k === i ? { ...l, text: toggleTaskText(l.text) } : l)),
  );
  setLines(y, reconcileLines(lines, text, { ...opts, newId: newLineId }));
  return "done";
}

/** "+1h": hides a line from Now for an hour and counts the postponement. */
export function snoozeLine(doc: Y.Doc, itemId: string, lineId: string, now: number): boolean {
  const y = items(doc).get(itemId);
  if (!y) return false;
  const lines = linesOf(y);
  if (!lines.some((l) => l.id === lineId)) return false;
  setLines(
    y,
    lines.map((l) =>
      l.id === lineId ? { ...l, snoozeUntil: now + HOUR, postpones: (l.postpones ?? 0) + 1 } : l,
    ),
  );
  return true;
}
