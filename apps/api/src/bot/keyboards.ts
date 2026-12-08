import { getArea, getProject, type Area, type Db, type Item, type Project } from "@nutstash/db";
import { InlineKeyboard } from "grammy";
import { cb } from "./callbacks.js";
import { formatDue, formatMinutes } from "../services/format.js";
import { t } from "./i18n/index.js";

export const UNDO_WINDOW_MS = 60_000;

export type ItemView = {
  item: Item;
  area: Area | undefined;
  project: Project | undefined;
  timezone: string;
  now: Date;
};

/** Loads what the capture message shows about an item. */
export async function loadItemView(
  db: Db,
  user: { id: number; timezone: string },
  item: Item,
  now: Date,
): Promise<ItemView> {
  const [area, project] = await Promise.all([
    item.areaId ? getArea(db, user.id, item.areaId) : undefined,
    item.projectId ? getProject(db, user.id, item.projectId) : undefined,
  ]);
  return { item, area, project, timezone: user.timezone, now };
}

/** Text of the capture confirmation, refreshed whenever the item changes. */
export function captureText({ item, area, project, timezone, now }: ItemView): string {
  const lines = [
    t(item.kind === "note" ? "capture.savedNote" : "capture.saved", { title: item.title }),
  ];

  const where = [];
  if (area) {
    const guessed = !item.confirmed && area.name !== "Inbox";
    where.push(
      t(guessed ? "capture.guessed" : "capture.area", { emoji: area.emoji, area: area.name }),
    );
  }
  if (project) where.push(t("capture.project", { project: project.name }));
  if (where.length > 0) lines.push(where.join(" · "));

  const details = [];
  if (item.dueAt) {
    const when = formatDue(item.dueAt, timezone, now);
    details.push(
      t(item.dueKind === "deadline" ? "capture.dueDeadline" : "capture.dueSoft", { when }),
    );
  }
  if (item.estimateMin && item.kind === "task")
    details.push(t("capture.estimate", { minutes: formatMinutes(item.estimateMin) }));
  if (item.energy) details.push(t("capture.energy", { energy: item.energy }));
  if (item.tags.length > 0)
    details.push(t("capture.tags", { tags: item.tags.map((x) => `#${x}`).join(" ") }));
  if (details.length > 0) lines.push(details.join(" · "));
  if (item.firstStep) lines.push(t("capture.firstStep", { step: item.firstStep }));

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
  kb.row().text(t(item.kind === "note" ? "btn.makeTask" : "btn.makeNote"), cb.kind(item.id));
  if (options.showUndo) kb.text(t("btn.undo"), cb.undo(item.id));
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
