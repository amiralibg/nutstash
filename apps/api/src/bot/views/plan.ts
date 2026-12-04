import type { Item } from "@nutstash/db";
import { InlineKeyboard } from "grammy";
import { formatDue, formatMinutes } from "../../services/format.js";
import { planCb } from "../callbacks.js";
import { t } from "../i18n/index.js";

export type PlanMode = "today" | "plan" | "morning";

function line(item: Item, n: number, timezone: string, now: Date) {
  if (item.status === "done") return t("plan.lineDone", { title: item.title });
  const extras = [];
  if (item.estimateMin) extras.push(`⏱ ${formatMinutes(item.estimateMin)}`);
  if (item.dueAt)
    extras.push(
      `${item.dueKind === "deadline" ? "⏰" : "📅"} ${formatDue(item.dueAt, timezone, now)}`,
    );
  const base = t("plan.line", { n, title: item.title });
  return extras.length ? `${base} <i>· ${extras.join(" · ")}</i>` : base;
}

export function planText(
  picks: Item[],
  options: { mode: PlanMode; name: string; timezone: string; now: Date },
): string {
  if (picks.length === 0) return t("plan.empty");
  const open = picks.filter((p) => p.status !== "done");
  const header =
    options.mode === "morning"
      ? t("plan.headerMorning", { name: options.name, count: picks.length })
      : options.mode === "plan"
        ? t("plan.headerPlan")
        : t("plan.headerToday");
  const lines = picks.map((item, i) => line(item, i + 1, options.timezone, options.now));
  const parts = [header, "", ...lines];
  if (open.length === 0) parts.push("", t("plan.allDone"));
  else if (options.mode !== "today") parts.push("", t("plan.energy"));
  return parts.join("\n");
}

export function planKeyboard(picks: Item[], mode: PlanMode): InlineKeyboard {
  const kb = new InlineKeyboard();
  const open = picks.map((p, i) => ({ p, n: i + 1 })).filter(({ p }) => p.status !== "done");
  if (mode === "today") {
    for (const { p, n } of open) kb.text(t("btn.open", { n }), planCb.open(p.id));
    return kb.row().text(t("btn.replan"), planCb.replan());
  }
  for (const { p, n } of open) kb.text(t("btn.swap", { n }), planCb.swap(p.id));
  if (open.length === 0) return kb;
  return kb
    .row()
    .text(t("btn.energyLow"), planCb.energy("low"))
    .text(t("btn.energyMed"), planCb.energy("med"))
    .text(t("btn.energyHigh"), planCb.energy("high"))
    .row()
    .text(t("btn.go"), planCb.go());
}
