import type { Editor } from "@wisp/canvas-core";
import { ago, type Brief as BriefData, type BriefRow } from "@wisp/shared";
import { useState, useSyncExternalStore, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import {
  archiveBlock,
  archiveDoneTasks,
  keepBlock,
  letGo,
  snoozeLine,
  toggleLine,
} from "../actions.js";
import { firstOpenTask, useAiBrief } from "../ai.js";
import { now } from "../clock.js";
import type { MemoryEntry, WispDoc } from "../doc.js";
import { ui, useUi } from "../ui.js";
import { pop } from "./effects.js";
import { usePresence } from "./motion.js";
import { StartHere } from "./StartHere.js";
import { useWisp } from "../context.js";
import type { TextData } from "../types/text.js";

const timeStr = (t: number, timeZone: string) => {
  const d = new Date(t);
  const same =
    new Intl.DateTimeFormat("en-CA", { timeZone }).format(d) ===
    new Intl.DateTimeFormat("en-CA", { timeZone }).format(new Date(now()));
  const tm = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit", timeZone });
  return same ? tm : `${d.toLocaleDateString([], { weekday: "short", timeZone })} ${tm}`;
};

/** useSyncExternalStore needs a stable snapshot: cache toArray() per Y.Array version. */
function stableMemory(wisp: WispDoc) {
  let cache: MemoryEntry[] = [];
  let len = -1;
  let last: MemoryEntry | undefined;
  return () => {
    const arr = wisp.memory;
    const tail = arr.length ? arr.get(arr.length - 1) : undefined;
    if (arr.length !== len || tail !== last) {
      cache = arr.toArray();
      len = arr.length;
      last = tail;
    }
    return cache;
  };
}

function Section({
  title,
  rows,
  hot,
  render,
}: {
  title: string;
  rows: BriefRow[];
  hot?: boolean;
  render: (r: BriefRow) => ReactNode;
}) {
  const { t } = useTranslation();
  const [all, setAll] = useState(false);
  if (!rows.length) return null;
  const shown = all ? rows : rows.slice(0, 3);
  return (
    <section>
      <h3 className={hot ? "hot" : ""}>
        {title}
        <span className="n">{rows.length}</span>
      </h3>
      {shown.map(render)}
      {rows.length > shown.length && (
        <button type="button" className="more" onClick={() => setAll(true)}>
          {t("canvas.brief.more", { count: rows.length - shown.length })}
        </button>
      )}
    </section>
  );
}

export interface BriefProps {
  brief: BriefData;
  editor: Editor;
  wisp: WispDoc;
  timeZone: string;
  onGo: (id: string) => void;
  dev: { skewDays: number; skip: () => void; real: () => void; reset: () => void } | null;
}

/** The brief: only what needs showing. Folds to a pill (B). A bottom sheet on phones. */
export function Brief({ brief, editor, wisp, timeZone, onGo, dev }: BriefProps) {
  const { t } = useTranslation();
  const open = useUi("briefOpen");
  // Folding plays the panel back into the pill before the pill comes back.
  const { mounted, leaving } = usePresence(open, 240);
  const [memOpen, setMemOpen] = useState(false);
  const [draft, setDraft] = useState("");
  const [memSnap] = useState(() => stableMemory(wisp));
  const { ai } = useWisp();
  const aiBrief = useAiBrief();
  const startFor = (itemId: string, lineId: string | null) => {
    if (!ai.on) return null;
    const it = editor.store.get<TextData>(itemId);
    const id = lineId ?? (it?.type === "text" ? (firstOpenTask(it.data.lines)?.id ?? null) : null);
    return id ? (
      <StartHere editor={editor} itemId={itemId} lineId={id} timeZone={timeZone} />
    ) : null;
  };
  const memory = useSyncExternalStore((cb) => {
    wisp.memory.observe(cb);
    return () => wisp.memory.unobserve(cb);
  }, memSnap);

  if (!mounted) {
    const parts = [
      brief.now.length && t("canvas.brief.pillNow", { count: brief.now.length }),
      brief.inbox.length && t("canvas.brief.pillInbox", { count: brief.inbox.length }),
      brief.quiet.length && t("canvas.brief.pillQuiet", { count: brief.quiet.length }),
    ].filter(Boolean);
    return (
      <button
        type="button"
        className="wisp-glass brief mini wisp-pill-in"
        onClick={() => ui.set({ briefOpen: true })}
        aria-expanded={false}
      >
        <span className="greet">{brief.greeting}</span>
        <span className="c">{parts.join(" · ") || t("canvas.brief.allCalm")}</span>
      </button>
    );
  }

  const row = (r: BriefRow, sub: string, actions: ReactNode, cls = "") => (
    <div key={`${r.itemId}:${r.lineId}`} className={`row ${cls}`}>
      <button type="button" className="go" onClick={() => onGo(r.itemId)}>
        <span className="rt">{r.label}</span>
        <span className="rs">{[sub, r.loop].filter(Boolean).join(" · ")}</span>
      </button>
      {actions && <div className="ra">{actions}</div>}
    </div>
  );

  return (
    <aside
      className={`wisp-glass brief${leaving ? " fold" : ""}`}
      aria-label={t("canvas.brief.title")}
    >
      <div className="hd">
        <h2 className="greet">{brief.greeting}</h2>
        <button
          type="button"
          className="min"
          aria-label={t("canvas.brief.fold")}
          title={`${t("canvas.brief.fold")} (B)`}
          onClick={() => ui.set({ briefOpen: false })}
        >
          –
        </button>
      </div>
      {brief.sub && <div className="sub">{brief.sub}</div>}
      {brief.says.map((s) => (
        <div key={s} className="say">
          {s}
        </div>
      ))}
      {aiBrief?.says.map((s) => (
        <div key={`ai:${s}`} className="say ai">
          {s}
        </div>
      ))}

      <h3>{t("canvas.one.title")}</h3>
      {brief.oneThing ? (
        <div className="row one">
          <button type="button" className="go" onClick={() => onGo(brief.oneThing!.itemId)}>
            <span className="rt">{brief.oneThing.label}</span>
            <span className="rs">{t("canvas.brief.holdAgain")}</span>
          </button>
          <div className="ra">
            <button type="button" onClick={() => ui.set({ spotlight: !ui.get().spotlight })}>
              {t("canvas.one.focus")}
            </button>
            <button
              type="button"
              onClick={() => {
                wisp.setOneThing(null);
                ui.set({ spotlight: false });
              }}
            >
              ×
            </button>
          </div>
        </div>
      ) : (
        <div className="empty">{t("canvas.brief.noOne")}</div>
      )}

      <Section
        title={t("canvas.brief.now")}
        hot
        rows={brief.now}
        render={(r) =>
          row(
            r,
            [
              t("canvas.brief.due", { time: timeStr(r.due ?? 0, timeZone) }),
              r.moved ? t("canvas.brief.moved", { count: r.moved }) : "",
            ]
              .filter(Boolean)
              .join(" · "),
            <>
              {r.isTask && r.lineId && (
                <button
                  type="button"
                  className="hot"
                  onClick={(e) => {
                    if (toggleLine(editor, r.itemId, r.lineId!, timeZone))
                      pop(e.clientX, e.clientY);
                  }}
                >
                  {t("canvas.brief.done")}
                </button>
              )}
              {r.lineId && (
                <button type="button" onClick={() => snoozeLine(editor, r.itemId, r.lineId!)}>
                  {t("canvas.brief.plus1h")}
                </button>
              )}
              {r.lineId && (
                <button
                  type="button"
                  onClick={() => {
                    wisp.setOneThing(r.itemId, undefined, r.lineId);
                    ui.set({ spotlight: true });
                  }}
                >
                  {t("canvas.brief.focus")}
                </button>
              )}
              {r.isTask && startFor(r.itemId, r.lineId)}
            </>,
            "now",
          )
        }
      />
      <Section
        title={t("canvas.brief.later")}
        rows={brief.later}
        render={(r) =>
          row(
            r,
            timeStr(r.due ?? 0, timeZone),
            r.isTask && r.lineId ? (
              <button
                type="button"
                onClick={(e) => {
                  if (toggleLine(editor, r.itemId, r.lineId!, timeZone)) pop(e.clientX, e.clientY);
                }}
              >
                {t("canvas.brief.done")}
              </button>
            ) : null,
          )
        }
      />
      <Section
        title={t("canvas.brief.inbox")}
        rows={brief.inbox.filter(
          (r) =>
            !brief.later.some((x) => x.itemId === r.itemId && x.lineId === r.lineId) &&
            !brief.upcoming.some((x) => x.itemId === r.itemId && x.lineId === r.lineId),
        )}
        render={(r) =>
          row(
            r,
            r.due ? timeStr(r.due, timeZone) : "",
            <>
              {r.isTask && r.lineId && (
                <button
                  type="button"
                  onClick={(e) => {
                    if (toggleLine(editor, r.itemId, r.lineId!, timeZone))
                      pop(e.clientX, e.clientY);
                  }}
                >
                  {t("canvas.brief.done")}
                </button>
              )}
              {r.lineId && (
                <button
                  type="button"
                  onClick={(e) => {
                    const rect = e.currentTarget.getBoundingClientRect();
                    ui.set({
                      taskMenu: {
                        itemId: r.itemId,
                        lineId: r.lineId!,
                        x: rect.left,
                        y: rect.bottom + 6,
                      },
                    });
                  }}
                >
                  {t("canvas.brief.move")}
                </button>
              )}
            </>,
          )
        }
      />
      <Section
        title={t("canvas.brief.upcoming")}
        rows={brief.upcoming}
        render={(r) => row(r, timeStr(r.due ?? 0, timeZone), null)}
      />
      <Section
        title={t("canvas.brief.quiet")}
        rows={brief.quiet}
        render={(r) =>
          row(
            r,
            t("canvas.brief.untouched", { ago: ago(r.quietFor ?? 0) }),
            <>
              <button type="button" onClick={() => keepBlock(editor, r.itemId)}>
                {t("canvas.brief.keep")}
              </button>
              <button type="button" onClick={() => archiveBlock(editor, wisp, r.itemId)}>
                {t("canvas.brief.archive")}
              </button>
              <button type="button" onClick={() => letGo(editor, r.itemId)}>
                {t("canvas.brief.letGo")}
              </button>
              {startFor(r.itemId, null)}
            </>,
          )
        }
      />
      {!!aiBrief?.patterns.length && (
        <section>
          <h3>{t("canvas.ai.noticed")}</h3>
          {aiBrief.patterns.map((p) => (
            <div key={p} className="say ai">
              {p}
            </div>
          ))}
        </section>
      )}
      {brief.calm && <div className="calm">{t("canvas.brief.calm")}</div>}
      {(brief.doneToday > 0 || brief.doneCount > 0) && (
        <div className="brief-done">
          {brief.doneToday > 0 && (
            <span className="bd-cnt">
              ✓ {t("canvas.brief.doneToday", { count: brief.doneToday })}
            </span>
          )}
          {brief.doneCount > 0 && (
            <button
              type="button"
              onClick={(e) => {
                const n = archiveDoneTasks(editor, wisp);
                if (n) pop(e.clientX, e.clientY, t("canvas.add.archiveDoneCount", { count: n }));
              }}
            >
              {t("canvas.brief.archiveDone", { count: brief.doneCount })}
            </button>
          )}
        </div>
      )}

      <h3 className="memh">
        <button type="button" onClick={() => setMemOpen((o) => !o)} aria-expanded={memOpen}>
          {t("canvas.brief.memory")} <span className="n">{memory.length}</span>
          <span className="toggle">
            {memOpen ? t("canvas.brief.hide") : t("canvas.brief.show")}
          </span>
        </button>
      </h3>
      {memOpen && (
        <>
          <ul>
            {memory.map((m) => (
              <li key={m.id}>
                <span>{m.text}</span>
                <button type="button" className="x" onClick={() => wisp.forget(m.id)}>
                  {t("canvas.brief.forget")}
                </button>
              </li>
            ))}
          </ul>
          <input
            value={draft}
            placeholder={t("canvas.brief.teach")}
            aria-label={t("canvas.brief.teach")}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && draft.trim()) {
                wisp.remember(draft.trim());
                setDraft("");
              } else if (e.key === "Escape") (e.target as HTMLInputElement).blur();
            }}
          />
        </>
      )}
      {dev && (
        <div className="knobs" aria-label="Dev controls">
          <button type="button" onClick={dev.skip}>
            {t("canvas.dev.skip")}
          </button>
          <button type="button" onClick={dev.real}>
            {t("canvas.dev.real")}
          </button>
          <button type="button" onClick={dev.reset}>
            {t("canvas.dev.reset")}
          </button>
          {dev.skewDays > 0 && <span>+{dev.skewDays}d</span>}
        </div>
      )}
    </aside>
  );
}
