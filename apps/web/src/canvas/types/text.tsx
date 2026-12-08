import { now as clockNow } from "../clock.js";
import { defineItemType, type ItemSnapshot, type Validator } from "@wisp/canvas-core";
import type { ItemComponent } from "@wisp/canvas-react";
import {
  blockText,
  dueToken,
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
  useState,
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
import { fitLoopAround } from "../tidy.js";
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
  onPick,
}: {
  line: LineRecord;
  now: number;
  timeZone: string;
  onPick: (raw: string) => void;
}) {
  const p = parseLine(line.text);
  const tok = findAtTime(p.body, line.created, timeZone);
  if (!tok) return <>{p.body || " "}</>;
  const before = p.body.slice(0, tok.index);
  const after = p.body.slice(tok.index + tok.raw.length);
  const due = line.due ?? tok.due;
  const hot = !!due && due <= now && !p.done && !(line.snoozeUntil && line.snoozeUntil > now);
  let chip: ReactNode;
  // An unread token stays dimmed with "?" until AI or a pick gives the line a due time.
  if (tok.kind === "unknown" && !line.due) {
    chip = (
      <span className="at unknown">
        {tok.raw}
        <button
          type="button"
          data-canvas-interactive
          className="pick"
          aria-label="Pick a time"
          onClick={() => onPick(tok.raw)}
        >
          ?
        </button>
      </span>
    );
  } else chip = <span className={hot ? "at due" : "at"}>{tok.raw}</span>;
  return (
    <>
      {before}
      {chip}
      {after}
    </>
  );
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
    // The caret goes to the end of the last line.
    setCaret(el, el.children.length - 1, Infinity);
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
      editor.store.update<TextData>(item.id, { data: { lines } });
      // Once the new text is measured, grow its loop if the text now runs past the edge.
      fitLoopAround(editor, item.id);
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
  const [, force] = useState(0);
  if (editing) return <TextEditor item={item} />;

  const lines = item.data.lines;
  const blockFade = fadeAmount(blockTouched(lines, Number(item.meta.touched ?? 0)), now);

  const toggle = (i: number, x: number, y: number) => {
    const line = lines[i]!;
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

  const pick = (i: number, raw: string) => {
    const input = document.createElement("input");
    input.type = "datetime-local";
    input.style.cssText = "position:fixed;opacity:0;pointer-events:none;left:50%;top:50%";
    document.body.append(input);
    input.addEventListener("change", () => {
      const t = new Date(input.value).getTime();
      if (Number.isFinite(t)) {
        const line = lines[i]!;
        const text = line.text.replace(raw, dueToken(t, clockNow(), timeZone));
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
      }
      input.remove();
      force((n) => n + 1);
    });
    input.addEventListener("blur", () => setTimeout(() => input.remove(), 0));
    input.showPicker?.();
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
          <Body line={line} now={now} timeZone={timeZone} onPick={(raw) => pick(i, raw)} />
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
