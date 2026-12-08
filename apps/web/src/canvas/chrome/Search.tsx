import type { Editor } from "@wisp/canvas-core";
import { searchLines, type SearchEntry, type SearchHit } from "@wisp/shared";
import { useMemo, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import type { WispDoc } from "../doc.js";
import type { TextData } from "../types/text.js";
import { ui, useUi } from "../ui.js";
import { usePresence } from "./motion.js";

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

/** ⌘K: every line on the canvas and in the Let go archive. Enter flies to it. */
export function Search(props: { editor: Editor; wisp: WispDoc; onGo: (id: string) => void }) {
  const open = useUi("searchOpen");
  const { mounted, leaving } = usePresence(open, 160);
  // Mounted only while open (and while it plays out), so every open starts empty.
  return mounted ? <SearchPanel {...props} leaving={leaving} /> : null;
}

function SearchPanel({
  editor,
  wisp,
  onGo,
  leaving,
}: {
  editor: Editor;
  wisp: WispDoc;
  onGo: (id: string) => void;
  leaving: boolean;
}) {
  const { t } = useTranslation();
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const all = useMemo(() => entries(editor, wisp), [editor, wisp]);
  const hits = useMemo(() => searchLines(all, q, 12), [all, q]);
  const close = () => {
    ui.set({ searchOpen: false });
    editor.view?.root.focus({ preventScroll: true });
  };
  const choose = (h: SearchHit) => {
    close();
    if (h.archived) {
      const id = wisp.restore(editor, h.itemId);
      if (id) requestAnimationFrame(() => onGo(id));
    } else onGo(h.itemId);
  };
  return (
    <div
      className={`search-scrim${leaving ? " leaving" : ""}`}
      onPointerDown={(e) => e.target === e.currentTarget && close()}
    >
      <div className="wisp-glass search" role="dialog" aria-label={t("canvas.search.title")}>
        <input
          autoFocus
          value={q}
          placeholder={t("canvas.search.placeholder")}
          aria-label={t("canvas.search.title")}
          role="combobox"
          aria-expanded={hits.length > 0}
          aria-controls="search-results"
          onChange={(e) => {
            setQ(e.target.value);
            setSel(0);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") close();
            else if (e.key === "ArrowDown") setSel((s) => Math.min(hits.length - 1, s + 1));
            else if (e.key === "ArrowUp") setSel((s) => Math.max(0, s - 1));
            else if (e.key === "Enter" && hits[sel]) choose(hits[sel]);
            else return;
            e.preventDefault();
          }}
        />
        <ul id="search-results" role="listbox">
          {hits.map((h, i) => (
            <li
              key={`${h.itemId}:${h.lineId}`}
              role="option"
              aria-selected={i === sel}
              className={i === sel ? "on" : ""}
              onPointerEnter={() => setSel(i)}
              onClick={() => choose(h)}
            >
              <span className="rt">
                <Highlight hit={h} />
              </span>
              {h.archived && <span className="tag">{t("canvas.search.restore")}</span>}
            </li>
          ))}
          {q && !hits.length && <li className="none">{t("canvas.search.none")}</li>}
        </ul>
        <div className="foot">{t("canvas.search.foot")}</div>
      </div>
    </div>
  );
}
