import type { Editor } from "@wisp/canvas-core";
import { DAY, ago, lineLabel } from "@wisp/shared";
import { useRef, useState, useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { now } from "../clock.js";
import { ARCHIVE_DAYS, type ArchivedItem, type WispDoc } from "../doc.js";
import { ui, useUi } from "../ui.js";
import { Icon, icons } from "./icons.js";
import { useGrowFrom, usePresence } from "./motion.js";

type Entry = { id: string; label: string; kind: string; at: number; kept: boolean };

/** First words of an archived item, the way a person would name it. */
function labelOf(a: ArchivedItem): { label: string; kind: string } {
  const it = a.item;
  const lines = (it.data as { lines?: { text: string }[] }).lines;
  const first = lines?.find((l) => l.text.trim());
  if (first) return { label: lineLabel(first.text), kind: "text" };
  const d = it.data as { title?: string; alt?: string; transcript?: string | null };
  return { label: d.title || d.alt || d.transcript || "", kind: it.type };
}

function snapshot(wisp: WispDoc) {
  let cache: Entry[] = [];
  let seen = -1;
  return () => {
    // Y.Map has no version number; size plus the newest stamp is enough to notice a change.
    let newest = 0;
    for (const v of wisp.archive.values()) newest = Math.max(newest, v.archivedAt);
    const key = wisp.archive.size * 1e13 + newest;
    if (key === seen) return cache;
    seen = key;
    cache = [...wisp.archive.entries()]
      .map(([id, a]) => ({ id, ...labelOf(a), at: a.archivedAt, kept: Boolean(a.kept) }))
      .sort((x, y) => y.at - x.at);
    return cache;
  };
}

/**
 * The Archive: what you put away on purpose (kept until you restore it) and what you let go
 * (gone after 30 days). Restore puts it back where it was.
 */
export function Archive({
  editor,
  wisp,
  onGo,
}: {
  editor: Editor;
  wisp: WispDoc;
  onGo: (id: string) => void;
}) {
  const open = useUi("archiveOpen");
  const { mounted, leaving } = usePresence(open);
  return mounted ? (
    <ArchivePanel editor={editor} wisp={wisp} onGo={onGo} open={open} leaving={leaving} />
  ) : null;
}

function ArchivePanel({
  editor,
  wisp,
  onGo,
  open,
  leaving,
}: {
  editor: Editor;
  wisp: WispDoc;
  onGo: (id: string) => void;
  open: boolean;
  leaving: boolean;
}) {
  const { t } = useTranslation();
  const ref = useRef<HTMLElement>(null);
  useGrowFrom(ref, open);
  const [tab, setTab] = useState<"kept" | "gone">("kept");
  const [get] = useState(() => snapshot(wisp));
  const all = useSyncExternalStore(
    (cb) => (wisp.archive.observe(cb), () => wisp.archive.unobserve(cb)),
    get,
  );
  const list = all.filter((e) => e.kept === (tab === "kept"));
  const close = () => {
    ui.set({ archiveOpen: false });
    editor.view?.root.focus({ preventScroll: true });
  };
  const t0 = now();

  return (
    <aside
      ref={ref}
      className={`wisp-glass archive wisp-pop${leaving ? " leaving" : ""}`}
      aria-label={t("canvas.archive.title")}
      onKeyDown={(e) => e.key === "Escape" && close()}
    >
      <div className="ar-hd">
        <h2>{t("canvas.archive.title")}</h2>
        <button
          type="button"
          className="ar-x"
          aria-label={t("canvas.archive.close")}
          onClick={close}
        >
          <Icon size={16}>{icons.close}</Icon>
        </button>
      </div>
      <div className="ar-tabs" role="tablist">
        {(["kept", "gone"] as const).map((k) => (
          <button
            key={k}
            type="button"
            role="tab"
            aria-selected={tab === k}
            className={tab === k ? "on" : ""}
            onClick={() => setTab(k)}
          >
            {t(`canvas.archive.${k}`)}
            <span className="n">{all.filter((e) => e.kept === (k === "kept")).length}</span>
          </button>
        ))}
      </div>
      <p className="ar-sub">{t(`canvas.archive.${tab}Sub`, { days: ARCHIVE_DAYS })}</p>
      {list.length === 0 ? (
        <p className="ar-none">{t(`canvas.archive.${tab}Empty`)}</p>
      ) : (
        <ul>
          {list.map((e, i) => (
            <li key={e.id} style={{ animationDelay: `${Math.min(i, 10) * 25}ms` }}>
              <span className="ar-l">
                <span className="ar-t">{e.label || t(`canvas.archive.kind.${e.kind}`)}</span>
                <span className="ar-s">
                  {e.kept
                    ? t("canvas.archive.when", { ago: ago(t0 - e.at) })
                    : t("canvas.archive.left", {
                        count: Math.max(1, Math.ceil((e.at + ARCHIVE_DAYS * DAY - t0) / DAY)),
                      })}
                </span>
              </span>
              <button
                type="button"
                className="ar-go"
                onClick={() => {
                  const id = wisp.restore(editor, e.id);
                  if (id) requestAnimationFrame(() => onGo(id));
                }}
              >
                {t("canvas.archive.restore")}
              </button>
              <button
                type="button"
                className="ar-del"
                aria-label={t("canvas.archive.forget", { label: e.label })}
                title={t("canvas.archive.forgetShort")}
                onClick={() => wisp.forgetArchived(e.id)}
              >
                <Icon size={15}>{icons.trash}</Icon>
              </button>
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
