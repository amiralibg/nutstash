import type { Area, Item, Project } from "@nutstash/db";
import { InlineKeyboard } from "grammy";
import { cb } from "./callbacks.js";
import { t } from "./i18n/index.js";

export const UNDO_WINDOW_MS = 60_000;

export type ItemView = { item: Item; area: Area | undefined; project: Project | undefined };

/** Text of the capture confirmation, refreshed whenever the item changes. */
export function captureText({ item, area, project }: ItemView): string {
  const lines = [t("capture.saved", { title: item.title })];
  const meta = [];
  if (area) meta.push(t("capture.area", { emoji: area.emoji, area: area.name }));
  if (project) meta.push(t("capture.project", { project: project.name }));
  if (meta.length > 0) lines.push(meta.join(" · "));
  const ref = item.sourceRef;
  if (item.source === "forward" && ref?.fromName) {
    lines.push(
      ref.url
        ? t("capture.fromLink", { from: ref.fromName, url: ref.url })
        : t("capture.from", { from: ref.fromName }),
    );
  }
  return lines.join("\n");
}

export function captureKeyboard(
  { item, area, project }: ItemView,
  options: { showUndo: boolean },
): InlineKeyboard {
  const kb = new InlineKeyboard()
    .text(
      area
        ? t("btn.area", { emoji: area.emoji, area: area.name })
        : t("btn.area", { emoji: "📥", area: "Inbox" }),
      cb.areaMenu(item.id),
    )
    .text(
      project ? t("btn.project", { project: project.name }) : t("btn.noProject"),
      cb.projectMenu(item.id),
    );
  if (options.showUndo) kb.row().text(t("btn.undo"), cb.undo(item.id));
  return kb;
}

export function areaMenu(itemId: number, areas: Area[]): InlineKeyboard {
  const kb = new InlineKeyboard();
  areas.forEach((area, i) => {
    kb.text(`${area.emoji} ${area.name}`, cb.setArea(itemId, area.id));
    if (i % 2 === 1) kb.row();
  });
  return kb.row().text(t("btn.back"), cb.back(itemId));
}

export function projectMenu(itemId: number, projects: Project[]): InlineKeyboard {
  const kb = new InlineKeyboard();
  for (const project of projects)
    kb.text(`📁 ${project.name}`, cb.setProject(itemId, project.id)).row();
  return kb.text(t("btn.none"), cb.setProject(itemId, 0)).text(t("btn.back"), cb.back(itemId));
}
