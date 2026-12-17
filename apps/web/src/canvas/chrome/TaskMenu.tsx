import type { Editor } from "@wisp/canvas-core";
import {
  blockText,
  dueToken,
  findAtTime,
  lineLabel,
  parseLine,
  reconcileLines,
  stripAtTime,
} from "@wisp/shared";
import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { archiveTask, letGoTask, toggleLine } from "../actions.js";
import { now as clockNow } from "../clock.js";
import type { WispDoc } from "../doc.js";
import { canvasSections, moveTask, sectionOfItem } from "../sections.js";
import { newLineId, type TextData } from "../types/text.js";
import { ui, useUi } from "../ui.js";
import { useGrowFrom, usePresence } from "./motion.js";

/** Quick dates: the `@token` each one writes. */
const QUICK = [
  { key: "today", token: "@today" },
  { key: "tonight", token: "@tonight" },
  { key: "tomorrow", token: "@tomorrow" },
  { key: "weekend", token: "@sat" },
  { key: "nextWeek", token: "@mon" },
] as const;

const REPEAT = [
  { key: "daily", token: "@daily" },
  { key: "weekdays", token: "@weekdays" },
  { key: "weekly", token: "@weekly" },
  { key: "monthly", token: "@monthly" },
] as const;

/** Rewrites a line's `@time` (or adds one, or clears it) and lets the line work out its due. */
export function setLineDate(
  editor: Editor,
  itemId: string,
  lineId: string,
  token: string | null,
  timeZone: string,
): void {
  const it = editor.store.get<TextData>(itemId);
  const line = it?.data.lines.find((l) => l.id === lineId);
  if (!it || !line) return;
  const p = parseLine(line.text);
  const tok = findAtTime(p.body, line.created, timeZone);
  const prefix = line.text.slice(0, line.text.length - p.body.length);
  let body = tok
    ? stripAtTime(p.body, tok)
        .replace(/\s{2,}/g, " ")
        .trimEnd()
    : p.body.trimEnd();
  if (token) body = `${body} ${token}`;
  const text = prefix + body;
  const lines = reconcileLines(
    it.data.lines,
    blockText(it.data.lines.map((l) => (l.id === lineId ? { ...l, text, due: null } : l))),
    { now: clockNow(), timeZone, newId: newLineId },
  );
  editor.store.update<TextData>(itemId, { data: { lines } });
}

/**
 * The task popover: opens from a task's date chip (or its "add a date" button) with quick
 * dates, a date and time of your own, Clear, Move to any section, Done and Let go.
 */
export function TaskMenu({
  editor,
  wisp,
  timeZone,
}: {
  editor: Editor;
  wisp: WispDoc;
  timeZone: string;
}) {
  const { t } = useTranslation();
  const current = useUi("taskMenu");
  // The last menu stays on screen while it plays out.
  const [kept, setKept] = useState(current);
  if (current && current !== kept) setKept(current);
  const { mounted, leaving } = usePresence(current !== null, 160);
  const menu = mounted ? (current ?? kept) : null;
  const ref = useRef<HTMLDivElement>(null);
  useGrowFrom(ref, current !== null, current && { x: current.x, y: current.y });
  const close = () => {
    ui.set({ taskMenu: null });
    // Its buttons are going away: the keyboard goes back to the canvas (⌘Z and the rest).
    document.querySelector<HTMLElement>(".cv-root")?.focus({ preventScroll: true });
  };

  useEffect(() => {
    if (!current) return;
    const out = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) close();
    };
    const esc = (e: KeyboardEvent) => e.key === "Escape" && close();
    document.addEventListener("pointerdown", out, true);
    document.addEventListener("keydown", esc);
    ref.current?.querySelector<HTMLButtonElement>("button")?.focus({ preventScroll: true });
    return () => {
      document.removeEventListener("pointerdown", out, true);
      document.removeEventListener("keydown", esc);
    };
  }, [current]);

  const info = useMemo(() => {
    if (!menu) return null;
    const it = editor.store.get<TextData>(menu.itemId);
    const line = it?.data.lines.find((l) => l.id === menu.lineId);
    if (!it || !line) return null;
    const p = parseLine(line.text);
    const tok = findAtTime(p.body, line.created, timeZone);
    const one = wisp.todaysOneThing(timeZone);
    const isOne =
      !!one && one.itemId === menu.itemId && (!one.lineId || one.lineId === menu.lineId);
    return {
      label: lineLabel(line.text, tok),
      token: tok?.raw ?? null,
      done: p.done,
      isOne,
      sections: canvasSections(editor),
      here: sectionOfItem(editor, menu.itemId)?.id ?? null,
    };
  }, [menu, editor, wisp, timeZone]);
  if (!menu || !info) return null;

  const date = (token: string | null) => {
    setLineDate(editor, menu.itemId, menu.lineId, token, timeZone);
    close();
  };
  const pickOwn = (value: string) => {
    const at = new Date(value).getTime();
    if (Number.isFinite(at)) date(dueToken(at, clockNow(), timeZone));
  };
  // Keep the popover on screen.
  const left = Math.max(12, Math.min(menu.x, innerWidth - 292));
  const top = Math.min(menu.y, innerHeight - 440);

  return (
    <div
      ref={ref}
      className={`wisp-glass taskmenu wisp-pop${leaving ? " leaving" : ""}`}
      role="dialog"
      aria-label={t("canvas.task.title")}
      style={{ left, top: Math.max(12, top) }}
    >
      <div className="tm-label">{info.label}</div>
      <div className="tm-cap">{t("canvas.task.when")}</div>
      <div className="tm-dates">
        {QUICK.map((q) => (
          <button
            key={q.key}
            type="button"
            className={info.token === q.token ? "on" : ""}
            onClick={() => date(q.token)}
          >
            {t(`canvas.task.${q.key}`)}
          </button>
        ))}
        <label className="tm-own">
          {t("canvas.task.pick")}
          <input type="datetime-local" onChange={(e) => pickOwn(e.currentTarget.value)} />
        </label>
        {info.token && (
          <button type="button" className="quiet" onClick={() => date(null)}>
            {t("canvas.task.clear")}
          </button>
        )}
      </div>
      <div className="tm-cap">{t("canvas.task.repeat")}</div>
      <div className="tm-dates">
        {REPEAT.map((q) => (
          <button
            key={q.key}
            type="button"
            className={info.token === q.token ? "on" : ""}
            onClick={() => date(q.token)}
          >
            ↻ {t(`canvas.task.${q.key}`)}
          </button>
        ))}
      </div>
      {info.sections.length > 0 && (
        <>
          <div className="tm-cap">{t("canvas.task.moveTo")}</div>
          <div className="tm-sections">
            {info.sections.map((s) => (
              <button
                key={s.id}
                type="button"
                disabled={s.id === info.here}
                className={s.id === info.here ? "here" : ""}
                style={{ paddingInlineStart: `${10 + (s.path.length - 1) * 14}px` }}
                onClick={() => {
                  moveTask(editor, menu.itemId, menu.lineId, s.id);
                  close();
                }}
              >
                {s.name}
                {s.id === info.here && <small>{t("canvas.task.here")}</small>}
              </button>
            ))}
          </div>
        </>
      )}
      <div className="tm-one">
        <button
          type="button"
          className={info.isOne ? "on" : ""}
          onClick={() => {
            if (info.isOne) {
              wisp.setOneThing(null);
              ui.set({ spotlight: false });
            } else {
              wisp.setOneThing(menu.itemId, undefined, menu.lineId);
              editor.store.update(menu.itemId, { meta: { touched: clockNow() } });
            }
            close();
          }}
        >
          {info.isOne ? t("canvas.task.releaseOne") : t("canvas.task.makeOne")}
        </button>
      </div>
      <div className="tm-foot">
        <button
          type="button"
          onClick={() => {
            toggleLine(editor, menu.itemId, menu.lineId, timeZone);
            close();
          }}
        >
          {info.done ? t("canvas.task.undone") : t("canvas.task.done")}
        </button>
        <button
          type="button"
          onClick={() => {
            archiveTask(editor, wisp, menu.itemId, menu.lineId);
            close();
          }}
        >
          {t("canvas.task.archive")}
        </button>
        <button
          type="button"
          className="quiet"
          onClick={() => {
            letGoTask(editor, wisp, menu.itemId, menu.lineId);
            close();
          }}
        >
          {t("canvas.task.letGo")}
        </button>
      </div>
    </div>
  );
}
