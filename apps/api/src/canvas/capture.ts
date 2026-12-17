import { decodePoints, inkFromPoints, keyBetween, type InkPoint } from "@wisp/canvas-core/headless";
import {
  blockText,
  completeRecurringLine,
  estimateTextSize,
  growOutlineToFit,
  inPolygon,
  LOOP_PAD,
  loopOutline,
  unionBoxes,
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
import { addLinesTo, blockWithLine, docSections, routeByHints } from "./sections.js";
import * as Y from "yjs";

/** Captures arriving this close together from the same chat go into one block. */
export const BURST_MS = 2 * 60_000;
/** Space between capture blocks stacked in the Inbox. */
const CAPTURE_GAP = 32;
const INBOX_W = 1100;
const INBOX_H = 900;

export const newLineId = () => randomUUID().slice(0, 12);

/** What a capture turned into, for the reply's Undo and "Make it a task". */
export interface CaptureResult {
  itemId: string;
  lineIds: string[];
  /** Appended to the previous capture block (a burst). */
  merged: boolean;
  /** Where it landed when `#area` / `+project` sent it somewhere other than the Inbox. */
  section?: string[];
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

export const linesOf = (y: Y.Map<unknown>): LineRecord[] =>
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

/** A hand-drawn-looking loop along a box's edge (the same shape the canvas draws). */
export function loopPoints(x: number, y: number, w: number, h: number, seed = 1): InkPoint[] {
  return loopOutline({ x, y, w, h }, seed);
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
  const ink = inkFromPoints(loopPoints(x - LOOP_PAD, y - LOOP_PAD, INBOX_W, INBOX_H), {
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

/** The innermost loop around the Inbox heading, with its outline in world points. */
function inboxLoop(
  doc: Y.Doc,
  inbox: { x: number; y: number },
): { y: Y.Map<unknown>; pts: InkPoint[] } | null {
  const head = { x: inbox.x + 10, y: inbox.y + 10 };
  let best: { y: Y.Map<unknown>; pts: InkPoint[]; area: number } | null = null;
  for (const y of items(doc).values()) {
    const meta = y.get("meta") as Y.Map<unknown> | undefined;
    if (y.get("type") !== "ink" || meta?.get("loop") !== true) continue;
    const pts = inkWorldPoints(y);
    const area = Number(y.get("w")) * Number(y.get("h"));
    if (inPolygon(head, pts) && (!best || area < best.area)) best = { y, pts, area };
  }
  return best;
}

/**
 * What sits in the Inbox: every item inside its loop except the loop and the heading (or,
 * with no loop, earlier captures near the heading). All of it moves down to make room.
 */
function captureBlocks(doc: Y.Doc, inbox: { id: string; x: number; y: number }) {
  const loop = inboxLoop(doc, inbox);
  const out: { id: string; y: Y.Map<unknown> }[] = [];
  for (const [id, y] of items(doc).entries()) {
    if (id === inbox.id || (loop && y === loop.y)) continue;
    const meta = y.get("meta") as Y.Map<unknown> | undefined;
    const x = Number(y.get("x")),
      yy = Number(y.get("y"));
    const inside = loop
      ? yy > inbox.y && inPolygon({ x: x + 5, y: yy + 5 }, loop.pts)
      : !!meta?.get("capture") &&
        x >= inbox.x - 100 &&
        x <= inbox.x + INBOX_W &&
        yy >= inbox.y &&
        yy <= inbox.y + INBOX_H;
    if (inside) out.push({ id, y });
  }
  return out;
}

/** The Inbox's list: the topmost text block under the heading, lined up with it. */
function inboxList(
  stacked: readonly { id: string; y: Y.Map<unknown> }[],
  inbox: { x: number },
): { id: string; y: Y.Map<unknown> } | null {
  let best: { id: string; y: Y.Map<unknown> } | null = null;
  for (const b of stacked) {
    const meta = b.y.get("meta") as Y.Map<unknown> | undefined;
    if (b.y.get("type") !== "text" || meta?.get("captionOf")) continue;
    if (Math.abs(Number(b.y.get("x")) - inbox.x) > 48) continue;
    if (!best || Number(b.y.get("y")) < Number(best.y.get("y"))) best = b;
  }
  return best;
}

/** Size a block takes, estimated (nothing is rendered here), for stacking captures. */
export const sizeOf = (y: Y.Map<unknown>): { w: number; h: number } => {
  const t = y.get("type");
  const data = y.get("data") as Y.Map<unknown> | undefined;
  if (t === "text") return estimateTextSize(linesOf(y), Number(y.get("scale") ?? 1));
  if (t === "image") return { w: Number(data?.get("w") ?? 260), h: Number(data?.get("h") ?? 180) };
  if (t === "link") return { w: 320, h: 110 };
  return { w: 280, h: 70 };
};
const heightOf = (y: Y.Map<unknown>) => sizeOf(y).h;

/** World points of an ink item's stroke. */
export function inkWorldPoints(y: Y.Map<unknown>): InkPoint[] {
  const data = y.get("data") as Y.Map<unknown>;
  const x = Number(y.get("x")),
    yy = Number(y.get("y")),
    s = Number(y.get("scale") ?? 1);
  return decodePoints(data.get("points") as Uint8Array).points.map((p) => ({
    x: x + p.x * s,
    y: yy + p.y * s,
    p: p.p,
  }));
}

/**
 * Grows the loop around the Inbox heading when the captures stacked in it run past its
 * outline, so new captures never spill out of the Inbox.
 */
function fitInboxLoop(
  doc: Y.Doc,
  inbox: { id: string; x: number; y: number },
  stacked: readonly { y: Y.Map<unknown> }[],
): void {
  const loop = inboxLoop(doc, inbox);
  if (!loop) return;
  const boxes = stacked.map((b) => ({
    x: Number(b.y.get("x")),
    y: Number(b.y.get("y")),
    ...sizeOf(b.y),
  }));
  const content = unionBoxes([{ x: inbox.x, y: inbox.y, w: 200, h: 60 }, ...boxes])!;
  const grown = growOutlineToFit(loop.pts, content, 32);
  if (!grown) return;
  const data = loop.y.get("data") as Y.Map<unknown>;
  const ink = inkFromPoints(
    grown.map((p) => ({ ...p, p: 0.5 })),
    { size: Number(data.get("size") ?? 2.4), pressure: false },
  );
  loop.y.set("x", ink.x);
  loop.y.set("y", ink.y);
  loop.y.set("w", ink.w);
  loop.y.set("h", ink.h);
  loop.y.set("scale", 1);
  data.set("points", ink.data.points);
}

/**
 * Puts a capture into the `# Inbox` loop, newest on top: older capture blocks move down to
 * make room. Text arriving within two minutes of the last capture from the same source joins
 * that block. `remember:` lines go to memory instead.
 */
export function captureInto(
  doc: Y.Doc,
  input: CaptureInput,
  opts: {
    now: number;
    timeZone: string;
    /** Text arrives as a task (`[ ]` on its first line), not only when it reads like one. */
    asTask?: boolean;
  },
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

  // `#area` and `+project` send text straight to that section.
  let routed: ReturnType<typeof routeByHints>["section"] = null;
  if (input.kind === "text" && text) {
    const sections = docSections(doc);
    const r = routeByHints(sections, text);
    const inboxSection = sections.find((s) => s.name.toLowerCase() === "inbox");
    if (r.section && r.section.id !== inboxSection?.id) {
      routed = r.section;
      text = r.text;
    }
  }

  let lines: LineRecord[] = [];
  let task = false;
  if (text) {
    const rows = text.split("\n");
    const first = rows[0] ?? "";
    const plain = first.trim() !== "" && parseLine(first).kind === "text";
    if (plain && ((opts.asTask && input.kind === "text") || readsLikeTask(first, timeZone, now))) {
      rows[0] = `[ ] ${rows[0]}`;
      task = true;
    }
    lines = linesFromText(rows.join("\n"), { now, timeZone, newId: newLineId });
  }

  if (routed) {
    const itemId = addLinesTo(doc, routed.id, lines, {
      touched: now,
      capture: true,
      capturedAt: now,
      source: input.source,
    });
    return {
      itemId: itemId ?? "",
      lineIds: lines.map((l) => l.id),
      merged: false,
      section: routed.path,
      task,
      remembered,
      onlyMemory: false,
    };
  }

  // What is stacked in the Inbox now, before anything moves.
  const stacked = captureBlocks(doc, inbox);

  // Text joins the Inbox's list, newest on top; a burst from the same source (within two
  // minutes) stays together in the order it arrived. Everything below moves down.
  const list = input.kind === "text" ? inboxList(stacked, inbox) : null;
  if (list) {
    const meta = list.y.get("meta") as Y.Map<unknown>;
    const old = linesOf(list.y);
    const last = (meta.get("lastCapture") as string[] | undefined) ?? [];
    const burst =
      meta.get("source") === input.source &&
      now - Number(meta.get("capturedAt") ?? 0) < BURST_MS &&
      last.some((id) => old.some((l) => l.id === id));
    let at = 0;
    if (burst) at = Math.max(...last.map((id) => old.findIndex((l) => l.id === id))) + 1;
    else if (old[0] && parseLine(old[0].text).kind === "heading") at = 1;
    const before = heightOf(list.y);
    setLines(list.y, [...old.slice(0, at), ...lines, ...old.slice(at)]);
    const grew = heightOf(list.y) - before;
    const top = Number(list.y.get("y"));
    if (grew > 0)
      for (const b of stacked)
        if (b.id !== list.id && Number(b.y.get("y")) > top)
          b.y.set("y", Number(b.y.get("y")) + grew);
    meta.set("capturedAt", now);
    meta.set("touched", now);
    meta.set("source", input.source);
    meta.set("lastCapture", burst ? [...last, ...lines.map((l) => l.id)] : lines.map((l) => l.id));
    fitInboxLoop(doc, inbox, stacked);
    return {
      itemId: list.id,
      lineIds: lines.map((l) => l.id),
      merged: burst,
      task,
      remembered,
      onlyMemory: false,
    };
  }

  const x = inbox.x,
    y = inbox.y + 80;
  const meta = { touched: now, capture: true, capturedAt: now, source: input.source };
  let id: string;
  let captionLines: LineRecord[] = [];
  if (input.kind === "text")
    id = addItem(doc, {
      type: "text",
      x,
      y,
      data: { lines },
      meta: { ...meta, lastCapture: lines.map((l) => l.id) },
    });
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
  let pushed = heightOf(created) + CAPTURE_GAP;
  if (captionLines.length) {
    // A photo's caption sits under it as its own text block.
    addItem(doc, {
      type: "text",
      x,
      y: y + heightOf(created),
      data: { lines: captionLines },
      meta: { ...meta, captionOf: id },
    });
    pushed += estimateTextSize(captionLines).h + CAPTURE_GAP;
  }
  for (const b of stacked) b.y.set("y", Number(b.y.get("y")) + pushed);
  const fresh = [...items(doc).entries()]
    .filter(([k, v]) => k === id || (v.get("meta") as Y.Map<unknown>).get("captionOf") === id)
    .map(([k, v]) => ({ id: k, y: v }));
  fitInboxLoop(doc, inbox, [...stacked, ...fresh]);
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
/** The block holding a capture's lines now (they may have been moved to a section since). */
function captureBlock(doc: Y.Doc, r: Pick<CaptureResult, "itemId" | "lineIds">): string {
  const first = r.lineIds[0];
  if (!first) return r.itemId;
  const here = items(doc).get(r.itemId);
  if (here && linesOf(here).some((l) => l.id === first)) return r.itemId;
  return blockWithLine(doc, first) ?? r.itemId;
}

export function undoCapture(
  doc: Y.Doc,
  r: Pick<CaptureResult, "itemId" | "lineIds" | "merged">,
): boolean {
  r = { ...r, itemId: captureBlock(doc, r) };
  const y = items(doc).get(r.itemId);
  if (!y) return false;
  if (y.get("type") !== "text" || !r.lineIds.length) {
    items(doc).delete(r.itemId);
    for (const [id, other] of [...items(doc).entries()])
      if ((other.get("meta") as Y.Map<unknown> | undefined)?.get("captionOf") === r.itemId)
        items(doc).delete(id);
    return true;
  }
  // Text shares the Inbox list: take out just this capture's lines.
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
  const y = items(doc).get(captureBlock(doc, r));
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

/** "Make it a note": takes the box off the captured lines that are still open tasks. */
export function makeNote(
  doc: Y.Doc,
  r: Pick<CaptureResult, "itemId" | "lineIds">,
  opts: { now: number; timeZone: string },
): boolean {
  const y = items(doc).get(captureBlock(doc, r));
  if (!y || y.get("type") !== "text") return false;
  const lines = linesOf(y);
  const text = blockText(
    lines.map((l) => {
      const p = parseLine(l.text);
      return r.lineIds.includes(l.id) && p.kind === "task" && !p.done
        ? { ...l, text: `${"  ".repeat(p.indent)}${p.body}` }
        : l;
    }),
  );
  setLines(y, reconcileLines(lines, text, { ...opts, newId: newLineId }));
  return true;
}

/** Ticks a task line (Done from the bot or a reminder). Repeating tasks roll to next due. */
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
  const rolled = completeRecurringLine(lines[i]!, opts.now, opts.timeZone);
  if (rolled) {
    setLines(
      y,
      lines.map((l, k) => (k === i ? rolled : l)),
    );
    return "done";
  }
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
