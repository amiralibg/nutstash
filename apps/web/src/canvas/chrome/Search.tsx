import type { Editor } from "@wisp/canvas-core";
import { searchLines, type SearchEntry, type SearchHit } from "@wisp/shared";
import { useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { WispDoc } from "../doc.js";
import { canvasSections } from "../sections.js";
import type { TextData } from "../types/text.js";
import { ui, useUi } from "../ui.js";
import { Icon, icons } from "./icons.js";
import { usePresence } from "./motion.js";

export interface SearchActions {
  toggleView(): void;
  archiveDone(): void;
  tidyAll(): void;
  toggleTheme(): void;
  openSettings(): void;
}

type PaletteItem =
  | { kind: "line"; key: string; hit: SearchHit }
  | { kind: "section"; key: string; id: string; label: string }
  | { kind: "action"; key: string; label: string; run: () => void };

function entries(editor: Editor, wisp: WispDoc): SearchEntry[] {
  const out: SearchEntry[] = [];
  for (const it of editor.store.all()) {
    if (it.type !== "text") continue;
    for (const l of (it.data as unknown as TextData).lines)
      if (l.text.trim()) out.push({ itemId: it.id, lineId: l.id, text: l.text, archived: false });
  }
  for (const [id, a] of wisp.archive.entries()) {
    if (a.item.type !== "text") continue;
    for (const l of (a.item.data as unknown as TextData).lines ?? [])
      if (l.text.trim()) out.push({ itemId: id, lineId: l.id, text: l.text, archived: true });
  }
  return out;
}

function Highlight({ hit }: { hit: SearchHit }) {
  const parts: ReactNode[] = [];
  let at = 0;
  for (const [a, b] of [...hit.ranges].sort((x, y) => x[0] - y[0])) {
    if (a < at) continue;
    parts.push(hit.text.slice(at, a), <mark key={a}>{hit.text.slice(a, b)}</mark>);
    at = b;
  }
  parts.push(hit.text.slice(at));
  return <>{parts}</>;
}

/** ⌘K: every line on the canvas and in Archive/Let go, plus sections and quick actions. */
export function Search(props: {
  editor: Editor;
  wisp: WispDoc;
  theme: string;
  onGo: (id: string) => void;
  actions: SearchActions;
}) {
  const open = useUi("searchOpen");
  const { mounted, leaving } = usePresence(open, 160);
  // Mounted only while open (and while it plays out), so every open starts empty.
  return mounted ? <SearchPanel {...props} leaving={leaving} /> : null;
}

function SearchPanel({
  editor,
  wisp,
  theme,
  onGo,
  actions,
  leaving,
}: {
  editor: Editor;
  wisp: WispDoc;
  theme: string;
  onGo: (id: string) => void;
  actions: SearchActions;
  leaving: boolean;
}) {
  const { t } = useTranslation();
  const view = useUi("view");
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const all = useMemo(() => entries(editor, wisp), [editor, wisp]);
  const sections = useMemo(() => canvasSections(editor), [editor]);
  const commandList = useMemo<PaletteItem[]>(
    () => [
      {
        kind: "action",
        key: "act:view",
        label: t(view === "canvas" ? "canvas.search.actList" : "canvas.search.actCanvas"),
        run: actions.toggleView,
      },
      {
        kind: "action",
        key: "act:archiveDone",
        label: t("canvas.search.actArchiveDone"),
        run: actions.archiveDone,
      },
      {
        kind: "action",
        key: "act:tidyAll",
        label: t("canvas.search.actTidyAll"),
        run: actions.tidyAll,
      },
      {
        kind: "action",
        key: "act:theme",
        label: t(theme === "dark" ? "canvas.search.actThemeLight" : "canvas.search.actThemeDark"),
        run: actions.toggleTheme,
      },
      {
        kind: "action",
        key: "act:settings",
        label: t("canvas.search.actSettings"),
        run: actions.openSettings,
      },
    ],
    [actions, t, theme, view],
  );

  const items = useMemo<PaletteItem[]>(() => {
    const query = q.trim().toLowerCase();
    if (!query) {
      const secItems: PaletteItem[] = sections.slice(0, 6).map((s) => ({
        kind: "section",
        key: `sec:${s.id}`,
        id: s.id,
        label: s.path.join(" › "),
      }));
      return [...secItems, ...commandList];
    }
    const secHits: PaletteItem[] = sections
      .filter((s) => s.path.join(" ").toLowerCase().includes(query))
      .slice(0, 4)
      .map((s) => ({
        kind: "section",
        key: `sec:${s.id}`,
        id: s.id,
        label: s.path.join(" › "),
      }));
    const lineHits: PaletteItem[] = searchLines(all, q, 12).map((hit) => ({
      kind: "line",
      key: `${hit.itemId}:${hit.lineId}`,
      hit,
    }));
    const actHits = commandList.filter(
      (a) => a.kind === "action" && a.label.toLowerCase().includes(query),
    );
    return [...secHits, ...lineHits, ...actHits];
  }, [all, commandList, q, sections]);

  const close = () => {
    ui.set({ searchOpen: false });
    editor.view?.root.focus({ preventScroll: true });
  };
  const choose = (item: PaletteItem) => {
    close();
    if (item.kind === "action") {
      item.run();
      return;
    }
    if (item.kind === "section") {
      ui.set({ view: "canvas" });
      requestAnimationFrame(() => onGo(item.id));
      return;
    }
    const h = item.hit;
    ui.set({ view: "canvas" });
    if (h.archived) {
      const id = wisp.restore(editor, h.itemId);
      if (id) requestAnimationFrame(() => onGo(id));
    } else requestAnimationFrame(() => onGo(h.itemId));
  };
  return (
    <>
      <div className={`search-scrim${leaving ? " leaving" : ""}`} onPointerDown={() => close()} />
      <div
        className={`wisp-glass search${leaving ? " leaving" : ""}`}
        role="dialog"
        aria-label={t("canvas.search.title")}
      >
        <div className="search-head">
          <span className="search-ico" aria-hidden>
            <Icon size={17}>{icons.search}</Icon>
          </span>
          <input
            autoFocus
            value={q}
            placeholder={t("canvas.search.placeholder")}
            aria-label={t("canvas.search.title")}
            role="combobox"
            aria-expanded={items.length > 0}
            aria-controls="search-results"
            onChange={(e) => {
              setQ(e.target.value);
              setSel(0);
            }}
            onKeyDown={(e) => {
              if (e.key === "Escape") close();
              else if (e.key === "ArrowDown") setSel((s) => Math.min(items.length - 1, s + 1));
              else if (e.key === "ArrowUp") setSel((s) => Math.max(0, s - 1));
              else if (e.key === "Enter" && items[sel]) choose(items[sel]);
              else return;
              e.preventDefault();
            }}
          />
        </div>
        <ul id="search-results" role="listbox">
          {items.map((item, i) => (
            <li
              key={item.key}
              role="option"
              aria-selected={i === sel}
              className={i === sel ? "on" : ""}
              onPointerEnter={() => setSel(i)}
              onClick={() => choose(item)}
            >
              <span className="rt">
                {item.kind === "line" ? <Highlight hit={item.hit} /> : item.label}
              </span>
              {item.kind === "line" && item.hit.archived && (
                <span className="tag rest">{t("canvas.search.restore")}</span>
              )}
              {item.kind === "section" && (
                <span className="tag sec">{t("canvas.search.section")}</span>
              )}
              {item.kind === "action" && (
                <span className="tag act">{t("canvas.search.action")}</span>
              )}
            </li>
          ))}
          {q && !items.length && <li className="none">{t("canvas.search.none")}</li>}
        </ul>
        <div className="foot">{t("canvas.search.foot")}</div>
      </div>
    </>
  );
}
