import { useTool } from "@wisp/canvas-react";
import { useTranslation } from "react-i18next";
import { hint, ui, useUi } from "../ui.js";
import { Icon, icons } from "./icons.js";

export const TOOLS = [
  { id: "select", icon: icons.move, key: "v", name: "move" },
  { id: "write", icon: icons.write, key: "w", name: "write" },
  { id: "task", icon: icons.task, key: "t", name: "task" },
  { id: "draw", icon: icons.draw, key: "i", name: "draw" },
  { id: "rect", icon: icons.rect, key: "r", name: "rect" },
  { id: "ellipse", icon: icons.ellipse, key: "o", name: "ellipse" },
  // A is Add, so arrows take L (for "line"), as in Figma and Excalidraw.
  { id: "arrow", icon: icons.arrow, key: "l", name: "arrow" },
  { id: "erase", icon: icons.erase, key: "e", name: "erase" },
] as const;

/** Picks a tool and shows its one-line hint. */
export function useSetTool(set: (id: string) => void): (id: string) => void {
  const { t } = useTranslation();
  return (id: string) => {
    set(id);
    const tool = TOOLS.find((x) => x.id === id);
    if (tool) hint(t(`canvas.hints.${tool.name}`));
  };
}

export function Toolbar({
  setTool,
  onFit,
  hasBrief = false,
}: {
  setTool: (id: string) => void;
  onFit: () => void;
  hasBrief?: boolean;
}) {
  const { t } = useTranslation();
  const tool = useTool();
  const addOpen = useUi("addOpen");
  const briefOpen = useUi("briefOpen");
  const archiveOpen = useUi("archiveOpen");
  return (
    <nav className="wisp-glass toolbar" aria-label={t("canvas.toolbar")}>
      {TOOLS.map((x) => (
        <button
          key={x.id}
          type="button"
          className={tool === x.id ? "on" : ""}
          aria-pressed={tool === x.id}
          title={`${t(`canvas.tools.${x.name}`)} (${x.key.toUpperCase()})`}
          onClick={() => setTool(x.id)}
        >
          <Icon>{x.icon}</Icon>
          <span className="lbl">{t(`canvas.tools.${x.name}`)}</span>
        </button>
      ))}
      <span className="sep" />
      <button
        type="button"
        className={addOpen ? "on" : ""}
        aria-expanded={addOpen}
        title={`${t("canvas.tools.add")} (A)`}
        onClick={() => ui.set({ addOpen: !addOpen })}
      >
        <Icon>{icons.add}</Icon>
        <span className="lbl">{t("canvas.tools.add")}</span>
      </button>
      <span className="sep" />
      {hasBrief && (
        <button
          type="button"
          className={briefOpen ? "on" : ""}
          aria-pressed={briefOpen}
          title={`${t("canvas.tools.brief")} (B)`}
          onClick={() => ui.set({ briefOpen: !briefOpen })}
        >
          <Icon>{icons.brief}</Icon>
          <span className="lbl">{t("canvas.tools.brief")}</span>
        </button>
      )}
      <button
        type="button"
        title={`${t("canvas.tools.search")} (⌘K)`}
        onClick={() => ui.set({ searchOpen: true })}
      >
        <Icon>{icons.search}</Icon>
      </button>
      <button
        type="button"
        className={archiveOpen ? "on" : ""}
        aria-pressed={archiveOpen}
        title={t("canvas.tools.archive")}
        onClick={() => ui.set({ archiveOpen: !archiveOpen })}
      >
        <Icon>{icons.archive}</Icon>
      </button>
      <button type="button" title={`${t("canvas.tools.fit")} (F)`} onClick={onFit}>
        <Icon>{icons.fit}</Icon>
        <span className="lbl">{t("canvas.tools.fit")}</span>
      </button>
      <button
        type="button"
        title={`${t("canvas.tools.help")} (?)`}
        onClick={() => ui.set({ tipsOpen: !ui.get().tipsOpen })}
      >
        <Icon>{icons.help}</Icon>
      </button>
    </nav>
  );
}

export function Hint() {
  const text = useUi("hint");
  return (
    <div
      className={text ? "wisp-glass hint show" : "wisp-glass hint"}
      role="status"
      aria-live="polite"
    >
      {text}
    </div>
  );
}
