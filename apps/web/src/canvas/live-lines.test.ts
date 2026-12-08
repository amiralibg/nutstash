import { describe, expect, it } from "vitest";
import {
  getCaret,
  insertLines,
  lineShape,
  paintAll,
  readLines,
  repaint,
  setCaret,
  unmarkAtStart,
} from "./live-lines.js";

const editor = (text: string) => {
  const root = document.createElement("div");
  root.contentEditable = "true";
  document.body.append(root);
  paintAll(root, text);
  return root;
};
const type = (root: HTMLElement, s: string) => {
  // What the browser does: text goes in at the caret, then the input event repaints.
  const sel = document.getSelection()!;
  const r = sel.getRangeAt(0);
  const node = r.startContainer;
  if (node.nodeType === Node.TEXT_NODE) {
    (node as Text).insertData(r.startOffset, s);
    setCaretIn(node as Text, r.startOffset + s.length);
  } else {
    const t = document.createTextNode(s);
    const div = node as HTMLElement;
    if (div.firstChild?.nodeName === "BR") div.replaceChildren(t);
    else div.append(t);
    setCaretIn(t, s.length);
  }
  repaint(root);
};
const setCaretIn = (t: Text, o: number) => {
  const r = document.createRange();
  r.setStart(t, o);
  document.getSelection()!.removeAllRanges();
  document.getSelection()!.addRange(r);
};

describe("live-lines", () => {
  it("knows each line's kind and its syntax", () => {
    expect(lineShape("[ ] call mom")).toMatchObject({ cls: "task", mark: "[ ] " });
    expect(lineShape("  [x] done")).toMatchObject({ cls: "task done", mark: "  [x] ", indent: 1 });
    expect(lineShape("# Work")).toMatchObject({ cls: "h", mark: "# " });
    expect(lineShape("→ open it")).toMatchObject({ cls: "step", mark: "" });
  });

  it("paints one styled line per line, keeps the syntax out of the text, reads it back", () => {
    const text = "# Errands\n[ ] milk\n  → the shop\n\nnotes";
    const root = editor(text);
    expect([...root.children].map((c) => c.className)).toEqual([
      "ln h",
      "ln task",
      "ln step",
      "ln",
      "ln",
    ]);
    expect(root.children[1]!.textContent).toBe("milk");
    expect(readLines(root).join("\n")).toBe(text);
  });

  it("turns '[ ] ' and '# ' typed at the start into a task and a heading", () => {
    const root = editor("");
    setCaret(root, 0, 0);
    for (const ch of "[ ] buy milk") type(root, ch);
    expect(root.children[0]!.className).toBe("ln task");
    expect(root.children[0]!.textContent).toBe("buy milk");
    expect(getCaret(root)).toEqual({ line: 0, offset: 8 });
    const h = editor("");
    setCaret(h, 0, 0);
    for (const ch of "# Work") type(h, ch);
    expect(readLines(h)).toEqual(["# Work"]);
    expect(h.children[0]!.className).toBe("ln h");
  });

  it("Enter carries the task box over; Backspace at the start drops it", () => {
    const root = editor("[ ] milk");
    setCaret(root, 0, 4);
    insertLines(root, [], "[ ] ");
    expect(readLines(root)).toEqual(["[ ] milk", "[ ] "]);
    expect(getCaret(root)).toEqual({ line: 1, offset: 0 });
    expect(unmarkAtStart(root)).toBe(true);
    expect(readLines(root)).toEqual(["[ ] milk", ""]);
  });

  it("pastes several lines at the caret", () => {
    const root = editor("ab");
    setCaret(root, 0, 1);
    insertLines(root, ["1", "[ ] 2"]);
    expect(readLines(root)).toEqual(["a1", "[ ] 2b"]);
    expect(getCaret(root)).toEqual({ line: 1, offset: 1 });
  });

  it("rebuilds text typed straight into the editor", () => {
    const root = editor("x");
    root.append(document.createTextNode("stray"));
    repaint(root);
    expect([...root.children].every((c) => c.tagName === "DIV")).toBe(true);
    expect(readLines(root)).toEqual(["x", "stray"]);
  });
});
