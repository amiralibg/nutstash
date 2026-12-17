import type { Editor } from "@wisp/canvas-core";
import { isOpenTask, sectionOf, sectionsOf, type Section } from "@wisp/shared";
import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { canvasItems } from "../sections.js";
import { ui, useUi } from "../ui.js";
import { Icon, icons } from "./icons.js";

export interface SectionSummary {
  section: Section;
  openTasks: number;
}

/** Named sections on the canvas with their direct open-task counts. */
export function useSectionSummaries(editor: Editor): SectionSummary[] {
  const compute = (): SectionSummary[] => {
    const items = canvasItems(editor);
    const sections = sectionsOf(items);
    if (!sections.length) return [];
    const counts = new Map<string, number>();
    for (const it of items) {
      if (it.type !== "text" || !it.lines?.length) continue;
      const open = it.lines.filter(isOpenTask).length;
      if (!open) continue;
      const sec = sectionOf(items, sections, it.id);
      if (sec) counts.set(sec.id, (counts.get(sec.id) ?? 0) + open);
    }
    return sections.map((section) => ({
      section,
      openTasks: counts.get(section.id) ?? 0,
    }));
  };

  const [list, setList] = useState(compute);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setList(compute()), 250);
    };
    const off = editor.store.subscribe(later);
    return () => {
      clearTimeout(timer);
      off();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor]);
  return list;
}

/**
 * Top-right hub controls: view switcher (Canvas / List), quick section jump pills when on the
 * canvas, and direct Settings access.
 */
export function TopBar({
  editor,
  onJumpSection,
}: {
  editor: Editor;
  onJumpSection: (sectionId: string) => void;
}) {
  const { t } = useTranslation();
  const view = useUi("view");
  const spotlight = useUi("spotlight");
  const sections = useSectionSummaries(editor);

  return (
    <div className="topbar" aria-label={t("canvas.sections.nav")}>
      {view === "canvas" && !spotlight && sections.length > 0 && (
        <nav className="wisp-glass secbar" aria-label={t("canvas.sections.nav")}>
          {sections.map(({ section, openTasks }) => (
            <button
              key={section.id}
              type="button"
              className={section.parent ? "sub" : ""}
              title={section.path.join(" › ")}
              onClick={() => onJumpSection(section.id)}
            >
              <span>{section.name}</span>
              {openTasks > 0 && <span className="cnt">{openTasks}</span>}
            </button>
          ))}
        </nav>
      )}
      <div className="wisp-glass viewbar">
        <button
          type="button"
          className={view === "canvas" ? "on" : ""}
          aria-pressed={view === "canvas"}
          title={`${t("canvas.tools.canvas")} (G)`}
          onClick={() => ui.set({ view: "canvas" })}
        >
          <Icon size={15}>{icons.canvas}</Icon>
          <span>{t("canvas.tools.canvas")}</span>
        </button>
        <button
          type="button"
          className={view === "list" ? "on" : ""}
          aria-pressed={view === "list"}
          title={`${t("canvas.tools.list")} (G)`}
          onClick={() => ui.set({ view: "list" })}
        >
          <Icon size={15}>{icons.list}</Icon>
          <span>{t("canvas.tools.list")}</span>
        </button>
        <a
          href="/settings"
          className="gear"
          title={t("canvas.tools.settings")}
          aria-label={t("canvas.tools.settings")}
        >
          <Icon size={15}>{icons.settings}</Icon>
        </a>
      </div>
    </div>
  );
}
