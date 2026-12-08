import { inkFromPoints } from "@wisp/canvas-core/headless";
import { at, boxInside, type LineRecord } from "@wisp/shared";
import { describe, expect, it } from "vitest";
import * as Y from "yjs";
import { addItem, captureInto, loopPoints, undoCapture } from "./capture.js";
import { docItems, docSections, moveLinesTo, routeByHints } from "./sections.js";

const TZ = "UTC";
const NOW = at(TZ, "2026-12-09", 10);
const opts = { now: NOW, timeZone: TZ };
const line = (text: string, id = text): LineRecord => ({
  id,
  text,
  created: NOW,
  touched: NOW,
  postpones: 0,
});

function loop(doc: Y.Doc, x: number, y: number, w: number, h: number) {
  const ink = inkFromPoints(loopPoints(x, y, w, h, 3), { size: 2.4, pressure: false });
  return addItem(doc, {
    type: "ink",
    x: ink.x,
    y: ink.y,
    w: ink.w,
    h: ink.h,
    data: { ...ink.data },
    meta: { loop: true, hue: 230 },
  });
}
const text = (doc: Y.Doc, x: number, y: number, lines: LineRecord[]) =>
  addItem(doc, { type: "text", x, y, data: { lines }, meta: {} });

/** The owner's canvas: Inbox; Work with Landing page and Wesend inside. */
function canvas() {
  const d = new Y.Doc();
  loop(d, 0, 0, 560, 300);
  text(d, 40, 40, [line("# Inbox")]);
  text(d, 40, 110, [line("[ ] call the dentist", "d")]);
  loop(d, 800, 0, 900, 520);
  text(d, 840, 40, [line("# Work")]);
  loop(d, 840, 180, 420, 260);
  text(d, 880, 220, [line("# Landing page")]);
  text(d, 880, 280, [line("[ ] fix templates", "f")]);
  loop(d, 1300, 180, 360, 200);
  text(d, 1340, 220, [line("# Wesend")]);
  return d;
}
const linesIn = (d: Y.Doc, id: string) =>
  (
    (d.getMap<Y.Map<unknown>>("items").get(id)!.get("data") as Y.Map<unknown>).get(
      "lines",
    ) as LineRecord[]
  ).map((l) => l.text);

describe("sections on the server", () => {
  it("reads #area and +project the way v0.1 did", () => {
    const s = docSections(canvas());
    expect(s.map((x) => x.path.join("/"))).toEqual([
      "Work",
      "Inbox",
      "Work/Landing page",
      "Work/Wesend",
    ]);
    const r = routeByHints(s, "#work +landin new tasks on fire");
    expect(r.section?.name).toBe("Landing page");
    expect(r.text).toBe("new tasks on fire");
    expect(routeByHints(s, "#health stretch").section).toBeNull(); // no such section: stays as typed
    expect(routeByHints(s, "#health stretch").text).toBe("#health stretch");
  });

  it("sends a capture with hints straight to that section", () => {
    const d = canvas();
    const r = captureInto(
      d,
      { kind: "text", text: "#work +landin new tasks on fire @3pm", source: "tg:1" },
      opts,
    );
    expect(r.section).toEqual(["Work", "Landing page"]);
    expect(linesIn(d, r.itemId)).toEqual(["[ ] new tasks on fire @3pm", "[ ] fix templates"]);
  });

  it("moves a capture to a section; undo still finds it", () => {
    const d = canvas();
    const r = captureInto(
      d,
      { kind: "text", text: "draft three post ideas", source: "tg:1" },
      opts,
    );
    const wesend = docSections(d).find((s) => s.name === "Wesend")!;
    const to = moveLinesTo(d, r.lineIds, wesend.id)!;
    expect(linesIn(d, to)).toEqual(["draft three post ideas"]);
    // It sits inside Wesend, which grew to hold it if it had to.
    const items = docItems(d);
    const block = items.find((x) => x.id === to)!;
    const loopNow = docSections(d).find((s) => s.name === "Wesend")!;
    expect(boxInside(block.box, loopNow.outline)).toBe(true);
    expect(undoCapture(d, r)).toBe(true);
    expect(d.getMap("items").has(to)).toBe(false);
  });
});
