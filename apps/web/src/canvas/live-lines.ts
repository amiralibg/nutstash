import { parseLine } from "@wisp/shared";

/**
 * The text editor as a live preview, the way Notion or Typora edit: one `div.ln` per line,
 * styled with the classes the finished block uses (`h`, `task`, `step`), so typing looks
 * like the block itself. The syntax at the start of a line (`[ ] `, `# `, an indent) is not
 * editable text: it lives in `data-mark`, and CSS draws it (the task ring, a dim `#` in the
 * margin, the indent). Typing `[ ] ` or `# ` at the start of a line turns it into a task or
 * heading; Backspace at the start turns it back.
 */

const nbsp = /\u00a0/g;

/** How a line starts: its kind, and the characters that are syntax rather than text. */
export function lineShape(text: string): {
  cls: string;
  mark: string;
  indent: number;
} {
  const p = parseLine(text);
  if (p.kind === "task") {
    const mark = /^\s*\[( |x|X)?\]\s?/.exec(text)![0];
    return { cls: p.done ? "task done" : "task", mark, indent: p.indent };
  }
  if (p.kind === "heading") return { cls: "h", mark: /^#\s+/.exec(text)![0], indent: 0 };
  return { cls: p.kind === "step" ? "step" : "", mark: "", indent: p.indent };
}

const bodyOf = (div: Element) => (div.textContent ?? "").replace(nbsp, " ");
const markOf = (div: Element) => (div as HTMLElement).dataset.mark ?? "";

/** The full text of a line: its mark and its body. */
export const lineText = (div: Element) => markOf(div) + bodyOf(div);

/** Draws one line from its full text. */
export function paintLine(div: HTMLElement, text: string): void {
  const s = lineShape(text);
  div.className = s.cls ? `ln ${s.cls}` : "ln";
  div.dataset.mark = s.mark;
  div.style.paddingInlineStart = s.indent && s.mark ? `${s.indent * 1.2}em` : "";
  const body = text.slice(s.mark.length);
  div.replaceChildren(body ? document.createTextNode(body) : document.createElement("br"));
}

/** A new painted line. */
export function makeLine(text: string): HTMLDivElement {
  const div = document.createElement("div");
  paintLine(div, text);
  return div;
}

/** Fills the editor with one painted line per line of `text`. */
export function paintAll(root: HTMLElement, text: string): void {
  root.replaceChildren(...text.split("\n").map(makeLine));
}

/** The text of the editor, one entry per line. */
export function readLines(root: HTMLElement): string[] {
  return [...root.children].map(lineText);
}

/** The caret as (line, offset within the line's body), or null when it's elsewhere. */
export function getCaret(root: HTMLElement): { line: number; offset: number } | null {
  const sel = root.ownerDocument.getSelection();
  if (!sel?.rangeCount || !root.contains(sel.focusNode)) return null;
  let node: Node | null = sel.focusNode;
  if (node === root) {
    const line = Math.min(sel.focusOffset, root.children.length - 1);
    return { line: Math.max(0, line), offset: 0 };
  }
  while (node && node.parentNode !== root) node = node.parentNode;
  if (!node) return null;
  const line = [...root.childNodes].indexOf(node as ChildNode);
  const r = root.ownerDocument.createRange();
  r.selectNodeContents(node);
  r.setEnd(sel.focusNode!, sel.focusOffset);
  return { line, offset: r.toString().length };
}

/** Puts the caret at (line, offset within the body). */
export function setCaret(root: HTMLElement, line: number, offset: number): void {
  const div = root.children[Math.max(0, Math.min(line, root.children.length - 1))];
  if (!div) return;
  const doc = root.ownerDocument;
  const walker = doc.createTreeWalker(div, NodeFilter.SHOW_TEXT);
  let left = Math.max(0, offset);
  let target: Text | null = null;
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    target = n as Text;
    if (left <= target.length) break;
    left -= target.length;
  }
  const r = doc.createRange();
  if (target) r.setStart(target, Math.min(left, target.length));
  else r.setStart(div, 0);
  r.collapse(true);
  const sel = doc.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(r);
}

/**
 * After an edit: keeps one painted `div.ln` per line, and re-reads each line's kind from its
 * full text (so `[ ] ` typed at the start becomes the ring), moving the caret by however much
 * of the body became mark. Plain typing touches nothing.
 */
export function repaint(root: HTMLElement): void {
  const caret = getCaret(root);
  const wellFormed =
    root.children.length > 0 &&
    [...root.childNodes].every(
      (n) => n instanceof HTMLElement && n.tagName === "DIV" && !n.querySelector("div"),
    );
  if (!wellFormed) {
    // Typed into the root, or a paste the browser handled: start over from the text.
    const lines: string[] = [];
    let open = false;
    for (const n of root.childNodes) {
      if (n instanceof HTMLElement && n.tagName === "DIV") {
        lines.push(lineText(n));
        open = false;
      } else if (n.nodeName === "BR") open = false;
      else {
        const t = (n.textContent ?? "").replace(nbsp, " ");
        if (open) lines[lines.length - 1] += t;
        else lines.push(t);
        open = true;
      }
    }
    if (!lines.length) lines.push("");
    paintAll(root, lines.join("\n"));
    setCaret(root, caret ? Math.min(caret.line, lines.length - 1) : 0, caret?.offset ?? Infinity);
    return;
  }
  let moveTo: { line: number; offset: number } | null = null;
  [...root.children].forEach((div, i) => {
    const el = div as HTMLElement;
    const full = lineText(el);
    const s = lineShape(full);
    const brOnly = el.childNodes.length === 1 && el.firstChild?.nodeName === "BR";
    const clean = brOnly || [...el.childNodes].every((n) => n.nodeType === Node.TEXT_NODE);
    if (s.mark === markOf(el) && clean && el.dataset.mark !== undefined) {
      const cls = s.cls ? `ln ${s.cls}` : "ln";
      if (el.className !== cls) el.className = cls;
      if (!bodyOf(el) && !brOnly) el.replaceChildren(document.createElement("br"));
      return;
    }
    const shift = markOf(el).length - s.mark.length;
    paintLine(el, full);
    if (caret?.line === i) moveTo = { line: i, offset: Math.max(0, caret.offset + shift) };
  });
  const to = moveTo as { line: number; offset: number } | null;
  if (to) setCaret(root, to.line, to.offset);
}

/**
 * Enter and paste: splits the line at the caret and puts `parts` in between (each one a
 * line; the first joins the text before the caret, what was after the caret joins the last).
 * With no parts it's a plain line break, the new line starting with `prefix`.
 */
export function insertLines(root: HTMLElement, parts: readonly string[], prefix = ""): void {
  const sel = root.ownerDocument.getSelection();
  if (sel && !sel.isCollapsed) {
    sel.deleteFromDocument();
    repaint(root);
  }
  const caret = getCaret(root) ?? { line: root.children.length - 1, offset: Infinity };
  const div = root.children[caret.line] as HTMLElement | undefined;
  if (!div) return;
  const body = bodyOf(div);
  const at = Math.min(caret.offset, body.length);
  const texts = parts.length ? [...parts] : ["", prefix];
  texts[0] = markOf(div) + body.slice(0, at) + texts[0];
  const lastLen = texts[texts.length - 1]!.length;
  texts[texts.length - 1] += body.slice(at);
  paintLine(div, texts[0]!);
  let anchor: Element = div;
  for (const t of texts.slice(1)) {
    const next = makeLine(t);
    anchor.after(next);
    anchor = next;
  }
  const lastIdx = caret.line + texts.length - 1;
  setCaret(root, lastIdx, Math.max(0, lastLen - markOf(root.children[lastIdx]!).length));
}

/** Backspace at the very start of a task or heading: the line becomes plain text. */
export function unmarkAtStart(root: HTMLElement): boolean {
  const caret = getCaret(root);
  const sel = root.ownerDocument.getSelection();
  if (!caret || caret.offset !== 0 || !sel?.isCollapsed) return false;
  const div = root.children[caret.line] as HTMLElement | undefined;
  if (!div || !markOf(div)) return false;
  const body = bodyOf(div);
  div.className = "ln";
  div.dataset.mark = "";
  div.style.paddingInlineStart = "";
  div.replaceChildren(body ? document.createTextNode(body) : document.createElement("br"));
  setCaret(root, caret.line, 0);
  return true;
}
