import type { Area, Item, Project } from "@nutstash/db";
import type { Reason } from "@nutstash/shared";
import { InlineKeyboard } from "grammy";
import { formatDue, formatMinutes } from "../../services/format.js";
import { nowCb, SNOOZE_OPTIONS, type SnoozeOption } from "../callbacks.js";
import { t, type MessageKey } from "../i18n/index.js";

export type TaskCard = {
  item: Item;
  reasons: Reason[];
  parent: Item | undefined;
  area: Area | undefined;
  project: Project | undefined;
  timezone: string;
  now: Date;
};

export function taskText(card: TaskCard): string {
  const { item, reasons, parent, area, project, timezone, now } = card;
  const lines = [t("now.title", { title: item.title })];
  if (parent) lines.push(t("now.partOf", { parent: parent.title }));
  if (item.firstStep) lines.push(t("now.firstStep", { step: item.firstStep }));

  const meta = [];
  if (area && area.name !== "Inbox") meta.push(`${area.emoji} ${area.name}`);
  if (project) meta.push(`📁 ${project.name}`);
  if (item.estimateMin) meta.push(`⏱ ${formatMinutes(item.estimateMin)}`);
  if (item.dueAt) {
    const when = formatDue(item.dueAt, timezone, now);
    meta.push(item.dueKind === "deadline" ? `⏰ ${when}` : `📅 ${when}`);
  }
  if (meta.length > 0) lines.push(meta.join(" · "));

  const top = reasons[0];
  if (top === "overdueDeadline") lines.push("", t("now.overdue"));
  else if (top) lines.push("", `<i>${t(`reason.${top}` as MessageKey)}</i>`);
  return lines.join("\n");
}

export function taskKeyboard({ item, reasons }: TaskCard): InlineKeyboard {
  const kb = new InlineKeyboard().text(t("btn.done"), nowCb.done(item.id));
  if (item.skipCount >= 3) {
    // Skipped again and again: usually too big or not important. Offer a way out.
    return kb
      .row()
      .text(t("btn.split"), nowCb.tooBig(item.id))
      .text(t("btn.notThisWeek"), nowCb.notThisWeek(item.id))
      .row()
      .text(t("btn.letGo"), nowCb.letGo(item.id));
  }
  kb.text(t("btn.skip"), nowCb.skip(item.id))
    .row()
    .text(t("btn.tooBig"), nowCb.tooBig(item.id))
    .text(t("btn.snooze"), nowCb.snoozeMenu(item.id));
  if (reasons[0] === "overdueDeadline") kb.row().text(t("btn.letGo"), nowCb.letGo(item.id));
  else if (!item.firstStep) kb.row().text(t("btn.addFirstStep"), nowCb.firstStep(item.id));
  return kb;
}

const SNOOZE_LABEL: Record<SnoozeOption, MessageKey> = {
  "1h": "btn.snooze1h",
  tonight: "btn.snoozeTonight",
  tomorrow: "btn.snoozeTomorrow",
  week: "btn.snoozeWeek",
};

export function snoozeKeyboard(itemId: number): InlineKeyboard {
  const kb = new InlineKeyboard();
  SNOOZE_OPTIONS.forEach((option, i) => {
    kb.text(t(SNOOZE_LABEL[option]), nowCb.snooze(itemId, option));
    if (i % 2 === 1) kb.row();
  });
  return kb.text(t("btn.back"), nowCb.back(itemId));
}

export const nextKeyboard = () => new InlineKeyboard().text(t("btn.next"), nowCb.next());

const PRAISE: MessageKey[] = ["done.1", "done.2", "done.3", "done.4", "done.5"];
export const praise = (random = Math.random) => t(PRAISE[Math.floor(random() * PRAISE.length)]!);
