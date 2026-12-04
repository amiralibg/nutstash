import type { AiProvider, TriageSuggestion } from "@nutstash/ai";
import {
  getItem,
  items,
  listAreas,
  listOpenProjects,
  users,
  type AiSuggestion,
  type Db,
  type Item,
} from "@nutstash/db";
import { zonedTime } from "@nutstash/shared";
import { and, eq } from "drizzle-orm";
import type { Api } from "grammy";
import type { Logger } from "pino";
import { captureKeyboard, captureText, loadItemView } from "../bot/keyboards.js";
import type { ItemJob } from "./queue.js";

export type JobDeps = {
  db: Db;
  logger: Logger;
  ai: AiProvider | undefined;
  telegram: Pick<Api, "editMessageText" | "editMessageReplyMarkup" | "sendMessage">;
  now?: () => Date;
};

const sameName = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

function localNow(timezone: string, now: Date) {
  const fmt = (o: Intl.DateTimeFormatOptions) =>
    new Intl.DateTimeFormat("en-CA", { timeZone: timezone, ...o }).format(now);
  return `${fmt({ dateStyle: "short" })} (${fmt({ weekday: "long" })}) ${fmt({ hour: "2-digit", minute: "2-digit", hourCycle: "h23" })}`;
}

/**
 * Merge an AI suggestion into an item. The user's own words and choices always win:
 * explicit hints and confirmed area/project stay; the AI only fills gaps.
 */
export function mergeSuggestion(
  item: Item,
  suggestion: TriageSuggestion,
  context: {
    areas: Array<{ id: number; name: string }>;
    projects: Array<{ id: number; name: string; areaId: number }>;
    timezone: string;
    model: string;
  },
): { patch: Partial<Item>; stored: AiSuggestion } {
  const area = suggestion.area
    ? context.areas.find((a) => sameName(a.name, suggestion.area!))
    : undefined;
  const project = suggestion.project
    ? context.projects.find((p) => sameName(p.name, suggestion.project!))
    : undefined;
  const dueAt = suggestion.due
    ? zonedTime(context.timezone, suggestion.due.date, suggestion.due.time ?? "23:59")
    : undefined;
  const validDue = dueAt && !Number.isNaN(dueAt.getTime()) ? dueAt : undefined;

  const stored: AiSuggestion = {
    model: context.model,
    title: suggestion.title,
    ...(area && { areaId: area.id }),
    ...(project && { projectId: project.id }),
    ...(suggestion.firstStep && { firstStep: suggestion.firstStep }),
    ...(suggestion.estimateMinutes && { estimateMin: suggestion.estimateMinutes }),
    ...(suggestion.energy && { energy: suggestion.energy }),
    ...(validDue && { dueAt: validDue.toISOString(), dueKind: suggestion.due!.kind }),
  };

  const patch: Partial<Item> = { aiSuggestion: stored };
  if (!item.confirmed) {
    // A project implies its area; otherwise take the suggested area.
    if (project) {
      patch.projectId = project.id;
      patch.areaId = project.areaId;
    } else if (area) {
      patch.areaId = area.id;
    }
  }
  if (!item.firstStep && suggestion.firstStep) patch.firstStep = suggestion.firstStep;
  if (!item.estimateMin && suggestion.estimateMinutes && suggestion.estimateMinutes > 0) {
    patch.estimateMin = Math.min(suggestion.estimateMinutes, 24 * 60);
  }
  if (!item.energy && suggestion.energy) patch.energy = suggestion.energy;
  if (!item.dueAt && validDue) {
    patch.dueAt = validDue;
    patch.dueKind = suggestion.due!.kind;
  }
  return { patch, stored };
}

/** Background triage for one item, then refresh the bot's confirmation message. */
export async function runTriage(deps: JobDeps, job: ItemJob) {
  const { db, ai, logger } = deps;
  if (!ai) return;
  const [user] = await db.select().from(users).where(eq(users.id, job.userId));
  const item = user ? await getItem(db, user.id, job.itemId) : undefined;
  if (!user || !item || !user.aiEnabled || item.aiSuggestion) return;

  const now = deps.now?.() ?? new Date();
  const [areas, projects] = await Promise.all([
    listAreas(db, user.id),
    listOpenProjects(db, user.id),
  ]);
  const suggestion = await ai.triage({
    text: item.rawText,
    areas: areas.map((a) => a.name),
    projects: projects.map((p) => ({
      name: p.name,
      area: areas.find((a) => a.id === p.areaId)?.name ?? "",
    })),
    now: localNow(user.timezone, now),
    timezone: user.timezone,
  });

  const { patch } = mergeSuggestion(item, suggestion, {
    areas,
    projects,
    timezone: user.timezone,
    model: ai.model,
  });
  // Re-check confirmed in the WHERE: the user may have tapped a button meanwhile.
  const [updated] = await db
    .update(items)
    .set(patch)
    .where(
      and(eq(items.id, item.id), eq(items.userId, user.id), eq(items.confirmed, item.confirmed)),
    )
    .returning();
  if (!updated) return;
  logger.info({ itemId: item.id, model: ai.model }, "item triaged by AI");

  const chatId = updated.sourceRef?.chatId;
  if (!updated.botMessageId || !chatId) return;
  const view = await loadItemView(db, user, updated, now);
  try {
    await deps.telegram.editMessageText(chatId, updated.botMessageId, captureText(view), {
      parse_mode: "HTML",
      reply_markup: captureKeyboard(view, { showUndo: false }),
      link_preview_options: { is_disabled: true },
    });
  } catch (err) {
    // The message may be deleted or unchanged; the item is updated either way.
    logger.debug({ err, itemId: item.id }, "could not refresh capture message");
  }
}
