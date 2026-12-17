import type { Editor } from "@wisp/canvas-core";
import {
  extractRemember,
  findAtTime,
  lineLabel,
  parseLine,
  sectionOf,
  sectionsOf,
  type Brief,
  type LineRecord,
  type Section,
} from "@wisp/shared";
import { useEffect, useMemo, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { archiveDoneTasks, snoozeLine, toggleLine } from "../actions.js";
import { now as clockNow } from "../clock.js";
import { useWisp } from "../context.js";
import type { WispDoc } from "../doc.js";
import { addTaskToSection, canvasItems } from "../sections.js";
import { ui } from "../ui.js";
import { pop } from "./effects.js";

type Filter = "today" | "inbox" | "upcoming" | "all" | `sec:${string}`;

interface TaskRow {
  itemId: string;
  line: LineRecord;
  label: string;
  done: boolean;
  due: number | null;
  repeat: boolean;
  atRaw: string | null;
  section: Section | null;
}

const fmtDue = (t: number, timeZone: string) => {
  const d = new Date(t);
  const same =
    new Intl.DateTimeFormat("en-CA", { timeZone }).format(d) ===
    new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date(clockNow()));
  const tm = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZone });
  return same
    ? tm
    : `${d.toLocaleDateString([], { weekday: "short", month: "short", day: "numeric", timeZone })} · ${tm}`;
};

function useAllTasks(editor: Editor, timeZone: string) {
  const compute = () => {
    const items = canvasItems(editor);
    const sections = sectionsOf(items);
    const tasks: TaskRow[] = [];
    for (const it of items) {
      if (it.type !== "text" || !it.lines?.length) continue;
      const section = sectionOf(items, sections, it.id);
      for (const line of it.lines) {
        const p = parseLine(line.text);
        if (p.kind !== "task") continue;
        const tok = findAtTime(p.body, line.created, timeZone);
        const lbl = lineLabel(line.text, tok);
        if (!lbl) continue;
        tasks.push({
          itemId: it.id,
          line,
          label: lbl,
          done: p.done,
          due: line.due ?? tok?.due ?? null,
          repeat: !!tok?.repeat,
          atRaw: tok?.raw ?? null,
          section,
        });
      }
    }
    return { sections, tasks };
  };

  const [snap, setSnap] = useState(compute);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setSnap(compute()), 120);
    };
    const off = editor.store.subscribe(later);
    return () => {
      clearTimeout(timer);
      off();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, timeZone]);
  return snap;
}

/**
 * Fast, zero-panning Hub / List lens over the exact same canvas Y.Doc.
 * Lets you capture, check off, schedule, move sections and focus on desktop or phone,
 * and jump back to any item on the canvas in one click.
 */
export function ListView({
  editor,
  wisp,
  brief,
  timeZone,
  onJumpToCanvas,
}: {
  editor: Editor;
  wisp: WispDoc;
  brief: Brief;
  timeZone: string;
  onJumpToCanvas: (itemId: string) => void;
}) {
  const { t } = useTranslation();
  const { onRemember } = useWisp();
  const { sections, tasks } = useAllTasks(editor, timeZone);
  const [filter, setFilter] = useState<Filter>("today");
  const [draft, setDraft] = useState("");
  const [targetSec, setTargetSec] = useState<string>("");
  const [showDone, setShowDone] = useState(false);

  const inboxSec = useMemo(
    () => sections.find((s) => s.name.trim().toLowerCase() === "inbox") ?? null,
    [sections],
  );

  const activeSectionId = filter.startsWith("sec:")
    ? filter.slice(4)
    : targetSec || inboxSec?.id || sections[0]?.id || "";

  const openCounts = useMemo(() => {
    const m = new Map<string, number>();
    for (const r of tasks) {
      if (r.done || !r.section) continue;
      m.set(r.section.id, (m.get(r.section.id) ?? 0) + 1);
    }
    return m;
  }, [tasks]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    const { text, facts } = extractRemember(draft);
    if (facts.length) onRemember(facts, new DOMRect(innerWidth / 2, 120, 0, 0));
    if (text.trim()) {
      addTaskToSection(editor, activeSectionId || null, text, timeZone);
    }
    setDraft("");
  };

  const openTaskMenu = (itemId: string, lineId: string, target: HTMLElement) => {
    const r = target.getBoundingClientRect();
    ui.set({ taskMenu: { itemId, lineId, x: r.left, y: r.bottom + 6 } });
  };

  const now = clockNow();
  const openTasks = useMemo(() => tasks.filter((x) => !x.done), [tasks]);
  const doneTasks = useMemo(() => tasks.filter((x) => x.done), [tasks]);

  const visibleOpen = useMemo(() => {
    if (filter === "inbox") {
      return openTasks.filter((r) => r.section?.name.trim().toLowerCase() === "inbox");
    }
    if (filter === "upcoming") {
      return openTasks.filter((r) => r.due !== null).sort((a, b) => (a.due ?? 0) - (b.due ?? 0));
    }
    if (filter.startsWith("sec:")) {
      const id = filter.slice(4);
      return openTasks.filter((r) => r.section?.id === id);
    }
    if (filter === "all") return openTasks;
    return openTasks;
  }, [filter, openTasks]);

  const renderTaskRow = (r: TaskRow) => {
    const hot = !!r.due && r.due <= now && !(r.line.snoozeUntil && r.line.snoozeUntil > now);
    const isOne =
      brief.oneThing?.itemId === r.itemId &&
      (!brief.oneThing.lineId || brief.oneThing.lineId === r.line.id);
    return (
      <div
        key={`${r.itemId}:${r.line.id}`}
        className={`lv-row${r.done ? " done" : ""}${hot ? " hot" : ""}${isOne ? " one" : ""}`}
      >
        <button
          type="button"
          className="lv-chk"
          aria-pressed={r.done}
          aria-label={r.done ? t("canvas.task.undone") : t("canvas.task.done")}
          onClick={(e) => {
            if (toggleLine(editor, r.itemId, r.line.id, timeZone)) pop(e.clientX, e.clientY);
          }}
        >
          <span className="ring">{r.done ? "✓" : ""}</span>
        </button>
        <button
          type="button"
          className="lv-main"
          onClick={(e) => openTaskMenu(r.itemId, r.line.id, e.currentTarget)}
        >
          <span className="lv-txt">{r.label}</span>
          <span className="lv-meta">
            {r.section && <span className="lv-sec">{r.section.path.join(" › ")}</span>}
            {r.due && (
              <span className={hot ? "lv-due hot" : "lv-due"}>
                {r.repeat ? "↻ " : ""}
                {r.atRaw ?? fmtDue(r.due, timeZone)}
              </span>
            )}
          </span>
        </button>
        <div className="lv-acts">
          {hot && !r.done && (
            <button type="button" onClick={() => snoozeLine(editor, r.itemId, r.line.id)}>
              {t("canvas.brief.plus1h")}
            </button>
          )}
          <button
            type="button"
            className="quiet"
            title={t("canvas.list.showOnCanvas")}
            onClick={() => onJumpToCanvas(r.itemId)}
          >
            ↗
          </button>
        </div>
      </div>
    );
  };

  return (
    <section className="listview" aria-label={t("canvas.list.title")}>
      <div className="lv-inner">
        <header className="lv-head">
          <div>
            <h1>{brief.greeting}</h1>
            {(brief.sub || brief.doneToday > 0) && (
              <p className="lv-sub">
                {[
                  brief.sub,
                  brief.doneToday > 0 &&
                    `✓ ${t("canvas.brief.doneToday", { count: brief.doneToday })}`,
                ]
                  .filter(Boolean)
                  .join(" · ")}
              </p>
            )}
          </div>
        </header>

        {brief.oneThing && (
          <div className="lv-one">
            <div className="lv-one-cap">{t("canvas.one.title")}</div>
            <div className="lv-one-row">
              <button
                type="button"
                className="lv-one-go"
                onClick={() => onJumpToCanvas(brief.oneThing!.itemId)}
              >
                {brief.oneThing.label}
              </button>
              <button
                type="button"
                onClick={() => {
                  onJumpToCanvas(brief.oneThing!.itemId);
                  ui.set({ spotlight: true });
                }}
              >
                {t("canvas.one.focus")}
              </button>
              <button
                type="button"
                className="quiet"
                onClick={() => {
                  wisp.setOneThing(null);
                  ui.set({ spotlight: false });
                }}
              >
                ×
              </button>
            </div>
          </div>
        )}

        <form className="lv-add" onSubmit={submit}>
          <input
            value={draft}
            dir="auto"
            placeholder={t("canvas.list.addPlaceholder")}
            aria-label={t("canvas.list.addPlaceholder")}
            onChange={(e) => setDraft(e.target.value)}
          />
          {sections.length > 0 && (
            <select
              aria-label={t("canvas.task.moveTo")}
              value={activeSectionId}
              onChange={(e) => setTargetSec(e.target.value)}
            >
              {sections.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.path.join(" › ")}
                </option>
              ))}
            </select>
          )}
          <button type="submit" disabled={!draft.trim()}>
            {t("canvas.list.addButton")}
          </button>
        </form>

        <nav className="lv-tabs" aria-label={t("canvas.sections.nav")}>
          <button
            type="button"
            className={filter === "today" ? "on" : ""}
            onClick={() => setFilter("today")}
          >
            {t("canvas.list.today")}
            {brief.now.length + brief.later.length > 0 && (
              <span className="cnt">{brief.now.length + brief.later.length}</span>
            )}
          </button>
          <button
            type="button"
            className={filter === "inbox" ? "on" : ""}
            onClick={() => setFilter("inbox")}
          >
            {t("canvas.list.inbox")}
            {brief.inbox.length > 0 && <span className="cnt">{brief.inbox.length}</span>}
          </button>
          <button
            type="button"
            className={filter === "upcoming" ? "on" : ""}
            onClick={() => setFilter("upcoming")}
          >
            {t("canvas.list.upcoming")}
            {brief.upcoming.length > 0 && <span className="cnt">{brief.upcoming.length}</span>}
          </button>
          <button
            type="button"
            className={filter === "all" ? "on" : ""}
            onClick={() => setFilter("all")}
          >
            {t("canvas.list.all")}
            {openTasks.length > 0 && <span className="cnt">{openTasks.length}</span>}
          </button>
          {sections
            .filter((s) => s.name.trim().toLowerCase() !== "inbox")
            .map((s) => (
              <button
                key={s.id}
                type="button"
                className={filter === `sec:${s.id}` ? "on" : ""}
                onClick={() => setFilter(`sec:${s.id}`)}
              >
                {s.path.join(" › ")}
                {(openCounts.get(s.id) ?? 0) > 0 && (
                  <span className="cnt">{openCounts.get(s.id)}</span>
                )}
              </button>
            ))}
        </nav>

        {filter === "today" ? (
          <div className="lv-groups">
            {[
              {
                key: "now",
                title: t("canvas.brief.now"),
                hot: true,
                rows: openTasks.filter((r) =>
                  brief.now.some((b) => b.itemId === r.itemId && b.lineId === r.line.id),
                ),
              },
              {
                key: "later",
                title: t("canvas.brief.later"),
                rows: openTasks.filter((r) =>
                  brief.later.some((b) => b.itemId === r.itemId && b.lineId === r.line.id),
                ),
              },
              {
                key: "inbox",
                title: t("canvas.brief.inbox"),
                rows: openTasks.filter(
                  (r) =>
                    r.section?.name.trim().toLowerCase() === "inbox" &&
                    !brief.now.some((b) => b.itemId === r.itemId && b.lineId === r.line.id) &&
                    !brief.later.some((b) => b.itemId === r.itemId && b.lineId === r.line.id) &&
                    !brief.upcoming.some((b) => b.itemId === r.itemId && b.lineId === r.line.id),
                ),
              },
              {
                key: "upcoming",
                title: t("canvas.brief.upcoming"),
                rows: openTasks
                  .filter((r) =>
                    brief.upcoming.some((b) => b.itemId === r.itemId && b.lineId === r.line.id),
                  )
                  .sort((a, b) => (a.due ?? 0) - (b.due ?? 0)),
              },
            ].map((g) =>
              g.rows.length > 0 ? (
                <div key={g.key} className="lv-group">
                  <h2 className={g.hot ? "hot" : ""}>
                    {g.title} <span className="cnt">{g.rows.length}</span>
                  </h2>
                  {g.rows.map(renderTaskRow)}
                </div>
              ) : null,
            )}
            {brief.now.length === 0 &&
              brief.later.length === 0 &&
              brief.inbox.length === 0 &&
              brief.upcoming.length === 0 && <p className="lv-empty">{t("canvas.brief.calm")}</p>}
          </div>
        ) : (
          <div className="lv-groups">
            {visibleOpen.length > 0 ? (
              visibleOpen.map(renderTaskRow)
            ) : (
              <p className="lv-empty">{t("canvas.list.noTasks")}</p>
            )}
          </div>
        )}

        {doneTasks.length > 0 && (
          <div className="lv-done">
            <div className="lv-done-hd">
              <button type="button" className="lv-done-tog" onClick={() => setShowDone((s) => !s)}>
                {t("canvas.list.doneSection", { count: doneTasks.length })}
                <span>{showDone ? "▴" : "▾"}</span>
              </button>
              <button
                type="button"
                className="lv-clear"
                onClick={(e) => {
                  const n = archiveDoneTasks(editor, wisp);
                  if (n) pop(e.clientX, e.clientY, t("canvas.add.archiveDoneCount", { count: n }));
                }}
              >
                {t("canvas.list.archiveDone")}
              </button>
            </div>
            {showDone && <div className="lv-done-list">{doneTasks.map(renderTaskRow)}</div>}
          </div>
        )}
      </div>
    </section>
  );
}
