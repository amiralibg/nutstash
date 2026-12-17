import { now as clockNow } from "../clock.js";
import { defineItemType, type ItemSnapshot, type Validator } from "@wisp/canvas-core";
import type { ItemComponent } from "@wisp/canvas-react";
import {
  blockText,
  completeRecurringLine,
  extractRemember,
  fadeAmount,
  findAtTime,
  lineLabel,
  lineStaleness,
  parseLine,
  reconcileLines,
  blockTouched,
  toggleTaskText,
  type LineRecord,
} from "@wisp/shared";
import {
  Fragment,
  useEffect,
  useLayoutEffect,
  useRef,
  type ClipboardEvent,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { resolveFuzzyDate } from "../ai.js";
import { useMinute, useWisp } from "../context.js";
import {
  getCaret,
  insertLines,
  paintAll,
  readLines,
  repaint,
  setCaret,
  unmarkAtStart,
} from "../live-lines.js";
import { ui, useUi } from "../ui.js";

/** A text block: lines of loose text, `[ ]` tasks, `# headings` and `→ steps`. */
export interface TextData {
  lines: LineRecord[];
}

const schema: Validator<TextData> = {
  "~standard": {
    version: 1,
    vendor: "wisp",
    validate: (v) =>
      typeof v === "object" && v !== null && Array.isArray((v as TextData).lines)
        ? { value: v as TextData }
        : { issues: [{ message: "text needs lines[]" }] },
  },
};

export const newLineId = () => crypto.randomUUID().slice(0, 12);

const TASK_CONTINUE = /^(\s*)\[( |x|X)?\]\s*(.*)$/;

function Check({ done, onToggle }: { done: boolean; onToggle: (x: number, y: number) => void }) {
  return (
    <button
      type="button"
      className="chk"
      data-canvas-interactive
      aria-pressed={done}
      aria-label={done ? "Mark as not done" : "Mark as done"}
      onClick={(e) => onToggle(e.clientX, e.clientY)}
    >
      <svg viewBox="0 0 20 20" aria-hidden>
        <circle cx="10" cy="10" r="8.2" className="ring" />
        {done && <path d="M6.2 10.4l2.6 2.6 5-5.4" className="tick" />}
      </svg>
    </button>
  );
}

/** Line body with its `@time` drawn as a chip (hot when due, dim with "?" when unread). */
function Body({
  line,
  now,
  timeZone,
  onMenu,
}: {
  line: LineRecord;
  now: number;
  timeZone: string;
  /** Opens the task popover (dates, move to, done) at the clicked chip. */
  onMenu: (at: { x: number; y: number }) => void;
}) {
  const p = parseLine(line.text);
  const tok = findAtTime(p.body, line.created, timeZone);
  const open = (e: { currentTarget: Element }) => {
    const r = e.currentTarget.getBoundingClientRect();
    onMenu({ x: r.left, y: r.bottom + 6 });
  };
  if (!tok)
    return (
      <>
        {p.body || " "}
        {p.kind === "task" && !p.done && (
          <button
            type="button"
            data-canvas-interactive
            className="addat"
            aria-label="Add a date"
            onClick={open}
          >
            <svg viewBox="0 0 20 20" aria-hidden>
              <rect x="3.5" y="4.5" width="13" height="12" rx="2.5" />
              <path d="M3.5 8.5h13M7 2.8v3.4M13 2.8v3.4" />
            </svg>
          </button>
        )}
      </>
    );
  const before = p.body.slice(0, tok.index);
  const after = p.body.slice(tok.index + tok.raw.length);
  const due = line.due ?? tok.due;
  const hot = !!due && due <= now && !p.done && !(line.snoozeUntil && line.snoozeUntil > now);
  // The chip opens the popover; an unread token stays dimmed with "?" until a time is set.
  const unknown = tok.kind === "unknown" && !line.due;
  const chip: ReactNode = (
    <button
      type="button"
      data-canvas-interactive
      className={unknown ? "at unknown" : hot ? "at due" : "at"}
      aria-label={`${tok.raw}: change the date`}
      onClick={open}
    >
      {tok.repeat && (
        <span className="rep" aria-hidden>
          ↻
        </span>
      )}
      {tok.raw}
      {unknown && <span className="pick">?</span>}
    </button>
  );
  return (
    <>
      {before}
      {chip}
      {after}
    </>
  );
}

/** Places the caret at a viewport point inside `root`, returning false if unavailable. */
function placeCaretAtPoint(root: HTMLElement, x: number, y: number): boolean {
  const doc = root.ownerDocument as Document & {
    caretPositionFromPoint?: (
      cx: number,
      cy: number,
    ) => { offsetNode: Node; offset: number } | null;
    caretRangeFromPoint?: (cx: number, cy: number) => Range | null;
  };
  let range: Range | null = null;
  if (typeof doc.caretPositionFromPoint === "function") {
    const pos = doc.caretPositionFromPoint(x, y);
    if (pos && root.contains(pos.offsetNode)) {
      range = doc.createRange();
      range.setStart(pos.offsetNode, pos.offset);
      range.collapse(true);
    }
  } else if (typeof doc.caretRangeFromPoint === "function") {
    const r = doc.caretRangeFromPoint(x, y);
    if (r && root.contains(r.startContainer)) {
      range = r;
      range.collapse(true);
    }
  }
  if (!range) return false;
  const sel = doc.getSelection();
  sel?.removeAllRanges();
  sel?.addRange(range);
  return true;
}

function TextEditor({ item }: { item: ItemSnapshot<TextData> }) {
  const { editor, timeZone, onRemember } = useWisp();
  const ref = useRef<HTMLDivElement>(null);
  const committed = useRef(false);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    paintAll(el, blockText(item.data.lines));
    el.focus({ preventScroll: true });
    const click = ui.get().editClick;
    if (click) ui.set({ editClick: null });
    const rect = editor.view?.root.getBoundingClientRect();
    const placed =
      click && rect ? placeCaretAtPoint(el, click.x + rect.left, click.y + rect.top) : false;
    if (!placed) setCaret(el, el.children.length - 1, Infinity);
    // Only on mount: the editor owns the text while it is open.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const commit = () => {
    if (committed.current) return;
    committed.current = true;
    const el = ref.current;
    if (ui.get().editingId === item.id) ui.set({ editingId: null });
    if (!el) return;
    const raw = readLines(el).join("\n").replace(/\n+$/, "");
    const { text, facts } = extractRemember(raw);
    if (facts.length) onRemember(facts, el.getBoundingClientRect());
    if (!text.trim()) {
      editor.store.delete(item.id); // an empty block simply disappears, no archive entry
      return;
    }
    const lines = reconcileLines(item.data.lines, text, {
      now: clockNow(),
      timeZone,
      newId: newLineId,
    });
    if (
      blockText(lines) !== blockText(item.data.lines) ||
      lines.some((l, i) => l !== item.data.lines[i])
    ) {
      // Once measured, awareness makes room for it (see ../awareness.ts).
      editor.store.update<TextData>(item.id, { data: { lines } });
    }
  };

  const onKeyDown = (e: KeyboardEvent<HTMLDivElement>) => {
    const root = ref.current;
    if (e.key === "Escape") {
      e.preventDefault();
      (e.target as HTMLElement).blur();
      return;
    }
    if (!root || e.nativeEvent.isComposing) return;
    if (e.key === "Backspace" && unmarkAtStart(root)) return void e.preventDefault();
    if (e.key !== "Enter") return;
    e.preventDefault();
    const caret = getCaret(root);
    const line = caret ? (readLines(root)[caret.line] ?? "") : "";
    const m = TASK_CONTINUE.exec(line);
    if (!m || e.shiftKey) return insertLines(root, []);
    if (m[3]!.trim()) return insertLines(root, [], `${m[1]}[ ] `);
    // Enter on an empty task line ends the list.
    unmarkAtStart(root);
    root.blur();
  };

  const onPaste = (e: ClipboardEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (!ref.current) return;
    const text = e.clipboardData.getData("text/plain").replace(/\r\n?/g, "\n");
    insertLines(ref.current, text.split("\n"));
  };

  return (
    <div
      ref={ref}
      className="text text-edit"
      contentEditable
      suppressContentEditableWarning
      spellCheck
      dir="auto"
      role="textbox"
      aria-multiline
      aria-label="Edit text"
      onKeyDown={onKeyDown}
      onInput={(e) => repaint(e.currentTarget)}
      onPaste={onPaste}
      onBlur={commit}
    />
  );
}

const TextView: ItemComponent<TextData> = ({ item, lod }) => {
  const { editor, timeZone, onTick, ai } = useWisp();
  const editing = useUi("editingId") === item.id;
  const lines0 = item.data.lines;
  useEffect(() => {
    if (!ai.on) return;
    for (const line of lines0) {
      if (line.due) continue;
      const tok = findAtTime(parseLine(line.text).body, line.created, timeZone);
      if (tok?.kind === "unknown") resolveFuzzyDate(editor, item.id, line, tok.raw);
    }
  }, [ai.on, lines0, editor, item.id, timeZone]);
  const now = useMinute();
  if (editing) return <TextEditor item={item} />;

  const lines = item.data.lines;
  const blockFade = fadeAmount(blockTouched(lines, Number(item.meta.touched ?? 0)), now);

  const toggle = (i: number, x: number, y: number) => {
    const line = lines[i]!;
    const rolled = completeRecurringLine(line, clockNow(), timeZone);
    if (rolled) {
      editor.store.update<TextData>(item.id, {
        data: { lines: lines.map((l, k) => (k === i ? rolled : l)) },
        meta: { touched: rolled.touched },
      });
      onTick(x, y);
      return;
    }
    const text = toggleTaskText(line.text);
    const next = reconcileLines(
      lines,
      blockText(lines.map((l, k) => (k === i ? { ...l, text } : l))),
      {
        now: clockNow(),
        timeZone,
        newId: newLineId,
      },
    );
    editor.store.update<TextData>(item.id, { data: { lines: next } });
    if (!parseLine(line.text).done) onTick(x, y);
  };

  if (lod === "simple") {
    // Zoomed out: the same lines at the same size and place, without the buttons and chips,
    // so you can still read what's there and nothing changes shape as you zoom.
    return (
      <div className="text simple" dir="auto">
        {lines.map((l) => {
          const p = parseLine(l.text);
          const style = { paddingInlineStart: p.indent ? `${p.indent * 1.2}em` : undefined };
          if (p.kind === "heading")
            return (
              <div key={l.id} className="h">
                {p.body}
              </div>
            );
          if (p.kind === "task")
            return (
              <div key={l.id} className={p.done ? "task done" : "task"} style={style}>
                <i className="ring" aria-hidden />
                <span className="tt">{p.body}</span>
              </div>
            );
          return (
            <div key={l.id} className={p.kind === "step" ? "step" : undefined} style={style}>
              {p.kind === "step" ? `→ ${p.body}` : p.body || " "}
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div className="text">
      {lines.map((line, i) => {
        const p = parseLine(line.text);
        const stale = Math.max(0, lineStaleness(line, now) - blockFade);
        const style = {
          opacity: stale ? 1 - 0.6 * stale : undefined,
          paddingInlineStart: p.indent ? `${p.indent * 1.2}em` : undefined,
        };
        const body = (
          <Body
            line={line}
            now={now}
            timeZone={timeZone}
            onMenu={(at) => ui.set({ taskMenu: { itemId: item.id, lineId: line.id, ...at } })}
          />
        );
        return (
          <Fragment key={line.id}>
            {p.kind === "heading" ? (
              <div className="h" dir="auto">
                {body}
              </div>
            ) : p.kind === "task" ? (
              <div
                className={p.done ? "task done" : "task"}
                dir="auto"
                style={style}
                data-line={line.id}
              >
                <Check done={p.done} onToggle={(x, y) => toggle(i, x, y)} />
                <span className="tt">{body}</span>
              </div>
            ) : p.kind === "step" ? (
              <div className="step" dir="auto" style={style}>
                → {body}
              </div>
            ) : (
              <div dir="auto" style={style}>
                {body}
              </div>
            )}
          </Fragment>
        );
      })}
      {lines.length === 0 && <div className="placeholder">Type…</div>}
    </div>
  );
};

/** First meaningful line, for labels and search. */
export function textLabel(item: ItemSnapshot<TextData>): string {
  const l =
    item.data.lines.find(
      (x) => x.text.trim() && !(parseLine(x.text).kind === "task" && parseLine(x.text).done),
    ) ?? item.data.lines[0];
  return l ? lineLabel(l.text).slice(0, 60) : "Empty text";
}

export const textType = defineItemType<TextData, ItemComponent<TextData>>({
  type: "text",
  version: 1,
  schema,
  create: (init) => ({ lines: init.lines ?? [] }),
  bounds: (it, m) => ({
    x: it.x,
    y: it.y,
    w: (m?.w ?? 240) * it.scale,
    h: (m?.h ?? 30) * it.scale,
  }),
  measure: "auto",
  render: TextView,
  lod: { simple: TextView },
  label: textLabel,
  open: (ctx) => ui.set({ editingId: ctx.id }),
  resize: "scale",
  clipboard: { toText: (d) => blockText(d.lines) },
});
