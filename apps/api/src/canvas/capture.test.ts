import { decodePoints } from "@wisp/canvas-core/headless";
import {
  at,
  boxesOverlap,
  HOUR,
  boxInside,
  estimateTextSize,
  parseLine,
  type LineRecord,
} from "@wisp/shared";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import {
  captureInto,
  findInbox,
  makeNote,
  makeTask,
  readsLikeTask,
  snoozeLine,
  tickLine,
  undoCapture,
} from "./capture.js";

const TZ = "UTC";
const NOW = at(TZ, "2026-12-09", 10);
const opts = { now: NOW, timeZone: TZ };
const items = (d: Y.Doc) => d.getMap<Y.Map<unknown>>("items");
const lines = (d: Y.Doc, id: string) =>
  (items(d).get(id)!.get("data") as Y.Map<unknown>).get("lines") as LineRecord[];
const texts = (d: Y.Doc, id: string) => lines(d, id).map((l) => l.text);

describe("captureInto", () => {
  it("creates the Inbox loop on an empty canvas and lands the capture under it", () => {
    const d = new Y.Doc();
    const r = captureInto(d, { kind: "text", text: "buy oat milk", source: "tg:1" }, opts);
    const inbox = findInbox(d)!;
    expect(inbox).toBeTruthy();
    const loop = [...items(d).values()].find(
      (y) => (y.get("meta") as Y.Map<unknown>).get("loop") === true,
    );
    expect(loop).toBeTruthy();
    const block = items(d).get(r.itemId)!;
    expect(block.get("x")).toBe(inbox.x);
    expect(Number(block.get("y"))).toBe(inbox.y + 80);
    expect(texts(d, r.itemId)).toEqual(["buy oat milk"]);
    expect(r).toMatchObject({ merged: false, task: false, onlyMemory: false });
  });

  it("puts the newest capture at the top of the Inbox list", () => {
    const d = new Y.Doc();
    const a = captureInto(d, { kind: "text", text: "first", source: "tg:1" }, opts);
    const b = captureInto(
      d,
      { kind: "text", text: "second\nmore", source: "tg:1" },
      { ...opts, now: NOW + 10 * 60_000 },
    );
    expect(b.itemId).toBe(a.itemId);
    expect(b.merged).toBe(false); // not a burst: ten minutes apart
    expect(texts(d, a.itemId)).toEqual(["second", "more", "first"]);
  });

  it("joins the tasks already in the Inbox and moves everything else down", () => {
    const d = new Y.Doc();
    captureInto(d, { kind: "text", text: "seed", source: "tg:1" }, opts);
    const inbox = findInbox(d)!;
    // The owner's Inbox: their own list (not a capture) and a note below it.
    const list = [...items(d).entries()].find(
      ([, y]) => y.get("type") === "text" && y !== items(d).get(inbox.id),
    )![0];
    const mine = (text: string) => ({ id: text, text, created: NOW, touched: NOW, postpones: 0 });
    const listY = items(d).get(list)!;
    (listY.get("data") as Y.Map<unknown>).set("lines", [
      mine("[ ] call the dentist @tomorrow"),
      mine("[ ] reply to Sara about the trip"),
    ]);
    (listY.get("meta") as Y.Map<unknown>).delete("capture");
    const note = new Y.Map<unknown>();
    const noteData = new Y.Map<unknown>();
    noteData.set("lines", [mine("a note under the list")]);
    note.set("type", "text");
    note.set("x", inbox.x);
    note.set("y", Number(listY.get("y")) + 90);
    note.set("w", 0);
    note.set("h", 0);
    note.set("scale", 1);
    note.set("z", "a9");
    note.set("data", noteData);
    note.set("meta", new Y.Map());
    items(d).set("note", note);
    const noteTop = Number(note.get("y"));

    const r = captureInto(
      d,
      { kind: "text", text: "Starting landin custom script style @3pm", source: "tg:9" },
      { ...opts, now: NOW + HOUR },
    );
    expect(r.itemId).toBe(list);
    expect(texts(d, list)[0]).toMatch(/^\[ \] Starting landin/);
    expect(texts(d, list).slice(1)).toEqual([
      "[ ] call the dentist @tomorrow",
      "[ ] reply to Sara about the trip",
    ]);
    // The note moved down by the new line, so nothing overlaps.
    const listBox = { x: inbox.x, y: Number(listY.get("y")), ...estimateTextSize(lines(d, list)) };
    const noteBox = { x: inbox.x, y: Number(note.get("y")), ...estimateTextSize(lines(d, "note")) };
    expect(Number(note.get("y"))).toBeGreaterThan(noteTop);
    expect(boxesOverlap(listBox, noteBox)).toBe(false);

    // A burst keeps its order; undo takes out just its lines.
    const r2 = captureInto(
      d,
      { kind: "text", text: "and a second thought", source: "tg:9" },
      { ...opts, now: NOW + HOUR + 30_000 },
    );
    expect(r2.merged).toBe(true);
    expect(texts(d, list)[1]).toBe("and a second thought");
    undoCapture(d, r);
    expect(texts(d, list)).toEqual([
      "and a second thought",
      "[ ] call the dentist @tomorrow",
      "[ ] reply to Sara about the trip",
    ]);
  });

  it("keeps every capture inside the Inbox loop, apart, growing the loop as they pile up", () => {
    const d = new Y.Doc();
    const ids: string[] = [];
    const long = "an idea that runs on for a while, long enough to wrap onto a few lines here";
    for (let k = 0; k < 30; k++) {
      const r = captureInto(
        d,
        { kind: "text", text: k % 3 ? `thing ${k}` : long, source: `tg:${k % 2}` },
        { ...opts, now: NOW + k * 5 * 60_000 },
      );
      ids.push(r.itemId);
    }
    // A burst that grows the top block pushes the rest down.
    captureInto(
      d,
      { kind: "text", text: `${long}\n${long}`, source: "tg:1" },
      { ...opts, now: NOW + 29 * 5 * 60_000 + 1000 },
    );
    const loop = [...items(d).values()].find(
      (y) => (y.get("meta") as Y.Map<unknown>).get("loop") === true,
    )!;
    const s = Number(loop.get("scale"));
    const outline = decodePoints(
      (loop.get("data") as Y.Map<unknown>).get("points") as Uint8Array,
    ).points.map((p) => ({
      x: Number(loop.get("x")) + p.x * s,
      y: Number(loop.get("y")) + p.y * s,
    }));
    const boxes = [...new Set(ids)].map((id) => {
      const y = items(d).get(id)!;
      return {
        id,
        x: Number(y.get("x")),
        y: Number(y.get("y")),
        ...estimateTextSize(lines(d, id)),
      };
    });
    for (const b of boxes) expect(boxInside(b, outline), b.id).toBe(true);
    for (const a of boxes)
      for (const b of boxes) if (a !== b) expect(boxesOverlap(a, b), `${a.id}/${b.id}`).toBe(false);
  });

  it("joins a burst within two minutes from the same source", () => {
    const d = new Y.Doc();
    const a = captureInto(d, { kind: "text", text: "one", source: "tg:1" }, opts);
    const b = captureInto(
      d,
      { kind: "text", text: "two", source: "tg:1" },
      { ...opts, now: NOW + 60_000 },
    );
    expect(b).toMatchObject({ itemId: a.itemId, merged: true });
    expect(texts(d, a.itemId)).toEqual(["one", "two"]);
    const c = captureInto(
      d,
      { kind: "text", text: "three", source: "tg:2" },
      { ...opts, now: NOW + 90_000 },
    );
    expect(c.merged).toBe(false);
  });

  it("turns '@time' captures that read like tasks into tasks, and keeps remember: in memory", () => {
    const d = new Y.Doc();
    const r = captureInto(
      d,
      { kind: "text", text: "call the bank @3pm\nremember: banks close at 4", source: "x" },
      opts,
    );
    expect(r.task).toBe(true);
    expect(texts(d, r.itemId)).toEqual(["[ ] call the bank @3pm"]);
    expect(lines(d, r.itemId)[0]!.due).toBe(at(TZ, "2026-12-09", 15));
    expect(r.remembered).toEqual(["banks close at 4"]);
    expect(d.getArray("memory").length).toBe(1);
    const only = captureInto(
      d,
      { kind: "text", text: "remember: tea, not coffee", source: "x" },
      opts,
    );
    expect(only.onlyMemory).toBe(true);
    expect(readsLikeTask("is this a question @3pm?", TZ, NOW)).toBe(false);
    expect(readsLikeTask("lunch thoughts @someday", TZ, NOW)).toBe(false);
  });

  it("places photos with their caption below, and voice and links as their own items", () => {
    const d = new Y.Doc();
    const img = captureInto(
      d,
      {
        kind: "image",
        variants: [{ px: 256, key: "k1" }],
        w: 800,
        h: 600,
        caption: "the whiteboard",
        source: "s",
      },
      opts,
    );
    expect(items(d).get(img.itemId)!.get("type")).toBe("image");
    const caption = [...items(d).values()].find(
      (y) => (y.get("meta") as Y.Map<unknown>).get("captionOf") === img.itemId,
    );
    expect(caption).toBeTruthy();
    const v = captureInto(
      d,
      { kind: "voice", key: "k2", mime: "audio/ogg", seconds: 12, caption: "", source: "s" },
      opts,
    );
    expect(items(d).get(v.itemId)!.get("type")).toBe("voice");
    const l = captureInto(
      d,
      {
        kind: "link",
        url: "https://example.com",
        title: "Example",
        description: "",
        site: "example.com",
        image: null,
        source: "s",
      },
      opts,
    );
    expect((items(d).get(l.itemId)!.get("data") as Y.Map<unknown>).get("url")).toBe(
      "https://example.com",
    );
  });
});

describe("actions on captures", () => {
  it("undo removes just the lines of a merged capture, or the whole block", () => {
    const d = new Y.Doc();
    const a = captureInto(d, { kind: "text", text: "one", source: "s" }, opts);
    const b = captureInto(d, { kind: "text", text: "two", source: "s" }, opts);
    undoCapture(d, b);
    expect(texts(d, a.itemId)).toEqual(["one"]);
    undoCapture(d, a);
    expect(items(d).has(a.itemId)).toBe(false);
  });

  it("asTask boxes the first plain line; make it a note takes the box off again", () => {
    const d = new Y.Doc();
    const r = captureInto(
      d,
      { kind: "text", text: "renew passport\nform is in the drawer", source: "s" },
      { ...opts, asTask: true },
    );
    expect(r.task).toBe(true);
    expect(texts(d, r.itemId)).toEqual(["[ ] renew passport", "form is in the drawer"]);
    const ids = lines(d, r.itemId).map((l) => l.id);
    makeNote(d, r, opts);
    expect(texts(d, r.itemId)).toEqual(["renew passport", "form is in the drawer"]);
    expect(lines(d, r.itemId).map((l) => l.id)).toEqual(ids);
    // A heading or a task someone typed stays as written.
    const h = captureInto(
      d,
      { kind: "text", text: "# Trip", source: "t" },
      { ...opts, asTask: true },
    );
    expect(h.task).toBe(false);
  });

  it("make it a task, tick and snooze keep line ids", () => {
    const d = new Y.Doc();
    const r = captureInto(d, { kind: "text", text: "renew passport", source: "s" }, opts);
    makeTask(d, r, opts);
    expect(texts(d, r.itemId)).toEqual(["[ ] renew passport"]);
    const id = lines(d, r.itemId)[0]!.id;
    expect(id).toBe(r.lineIds[0]);
    expect(snoozeLine(d, r.itemId, id, NOW)).toBe(true);
    expect(lines(d, r.itemId)[0]!).toMatchObject({ postpones: 1, snoozeUntil: NOW + 3600_000 });
    expect(tickLine(d, r.itemId, id, opts)).toBe("done");
    expect(parseLine(texts(d, r.itemId)[0]!).done).toBe(true);
    expect(tickLine(d, r.itemId, id, opts)).toBe("already");
    expect(tickLine(d, "nope", id, opts)).toBe("gone");
  });

  it("ticking a repeating task logs doneAt and advances its due time", () => {
    const d = new Y.Doc();
    const r = captureInto(
      d,
      { kind: "text", text: "take meds @daily 8am", source: "s" },
      { ...opts, asTask: true },
    );
    const before = lines(d, r.itemId)[0]!;
    expect(before.due).toBeGreaterThan(0);
    expect(tickLine(d, r.itemId, before.id, { ...opts, now: before.due! })).toBe("done");
    const after = lines(d, r.itemId)[0]!;
    expect(parseLine(after.text).done).toBe(false);
    expect(after.doneAt).toBe(before.due);
    expect(after.due).toBeGreaterThan(before.due!);
  });
});
