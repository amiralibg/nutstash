import { describe, expect, it } from "vitest";
import { at } from "./day.js";
import {
  blockText,
  extractRemember,
  linesFromText,
  parseLine,
  reconcileLines,
  toggleTaskText,
} from "./lines.js";

const TZ = "UTC";
let n = 0;
const opts = (now: number) => ({ now, timeZone: TZ, newId: () => `id${++n}` });
const T0 = at(TZ, "2026-12-09", 10);

describe("parseLine", () => {
  it("knows tasks, headings, steps and text", () => {
    expect(parseLine("[ ] buy milk")).toEqual({
      kind: "task",
      done: false,
      indent: 0,
      body: "buy milk",
    });
    expect(parseLine("  [x] done")).toEqual({ kind: "task", done: true, indent: 1, body: "done" });
    expect(parseLine("[] quick")).toMatchObject({ kind: "task", done: false, body: "quick" });
    expect(parseLine("# Work")).toEqual({ kind: "heading", done: false, indent: 0, body: "Work" });
    expect(parseLine("  → open the doc")).toMatchObject({
      kind: "step",
      indent: 1,
      body: "open the doc",
    });
    expect(parseLine("just words")).toMatchObject({ kind: "text", body: "just words" });
  });

  it("accepts a task box at the start of a right-to-left line", () => {
    expect(parseLine("[ ] خرید نان")).toMatchObject({ kind: "task", body: "خرید نان" });
  });

  it("toggles a task box in place", () => {
    expect(toggleTaskText("  [ ] a @3pm")).toBe("  [x] a @3pm");
    expect(toggleTaskText("[X] a")).toBe("[ ] a");
  });
});

describe("reconcileLines", () => {
  it("keeps ids through edits, inserts, deletes and ticks", () => {
    const first = linesFromText("# Trip\n[ ] book flight\n[ ] pack", opts(T0));
    const [h, flight, pack] = first.map((l) => l.id);
    const later = T0 + 3600_000;
    const next = reconcileLines(
      first,
      "# Trip\n[x] book flight\n[ ] renew passport\n[ ] pack bags",
      opts(later),
    );
    expect(next.map((l) => l.id).slice(0, 2)).toEqual([h, flight]);
    expect(next[1]).toMatchObject({ doneAt: later, touched: later });
    // "pack" → "pack bags" is an edit of the same line, and a new line was inserted before it
    expect(next[3]!.id).toBe(pack);
    expect(next[2]!.id).not.toBe(pack);
    expect(next[0]!.touched).toBe(T0); // untouched line keeps its time
    expect(blockText(next)).toBe("# Trip\n[x] book flight\n[ ] renew passport\n[ ] pack bags");
  });

  it("resolves @time when written and counts pushing it later", () => {
    const a = linesFromText("[ ] send invoice @3pm", opts(T0));
    expect(a[0]!.due).toBe(at(TZ, "2026-12-09", 15));
    const b = reconcileLines(a, "[ ] send invoice @5pm", opts(T0 + 60_000));
    expect(b[0]!).toMatchObject({ id: a[0]!.id, due: at(TZ, "2026-12-09", 17), postpones: 1 });
    const c = reconcileLines(b, "[ ] send invoice @4pm", opts(T0 + 120_000));
    expect(c[0]!.postpones).toBe(1); // earlier is not a postponement
    const d = reconcileLines(c, "[ ] send invoice to Sam @4pm", opts(T0 + 180_000));
    expect(d[0]!.due).toBe(c[0]!.due); // token unchanged → due unchanged
  });

  it("returns the same record for unchanged lines", () => {
    const a = linesFromText("one\ntwo", opts(T0));
    const b = reconcileLines(a, "one\ntwo", opts(T0 + 1));
    expect(b[0]).toBe(a[0]);
    expect(b[1]).toBe(a[1]);
  });
});

describe("extractRemember", () => {
  it("pulls remember: lines out of the text", () => {
    expect(extractRemember("[ ] a\nremember: I work best before noon\nb")).toEqual({
      text: "[ ] a\nb",
      facts: ["I work best before noon"],
    });
    expect(extractRemember("[ ] remember: tea, not coffee").facts).toEqual(["tea, not coffee"]);
  });
});
