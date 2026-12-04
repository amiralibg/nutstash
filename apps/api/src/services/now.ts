import { getDayPlan, getItem, listCandidates, type Db, type Item } from "@nutstash/db";
import {
  localDate,
  rankCandidates,
  zonedTime,
  type Energy,
  type Reason,
  type Scored,
} from "@nutstash/shared";

export type UserClock = { id: number; timezone: string; morningAt: string };

const DAY = 86_400_000;

export const today = (user: { timezone: string }, now: Date) => localDate(user.timezone, now);
export const yesterday = (user: { timezone: string }, now: Date) =>
  localDate(user.timezone, new Date(now.getTime() - DAY));

export type Pick = { item: Item; reasons: Reason[]; score: number };

/**
 * Rank every open task for the user, best first.
 * When re-planning, today's current picks must not vote for themselves: ignorePlan.
 */
export async function rankTasks(
  db: Db,
  user: UserClock,
  now: Date,
  options: { ignorePlan?: boolean } = {},
): Promise<Array<Scored & { item: Item }>> {
  const [candidates, plan, previous] = await Promise.all([
    listCandidates(db, user.id, now),
    getDayPlan(db, user.id, today(user, now)),
    getDayPlan(db, user.id, yesterday(user, now)),
  ]);
  const byId = new Map(candidates.map((c) => [c.id, c]));
  const ranked = rankCandidates(
    candidates.map((c) => ({ ...c, status: c.status as "inbox" | "next" | "doing" })),
    {
      now,
      energy: (plan?.energy ?? undefined) as Energy | undefined,
      planned: new Set(options.ignorePlan ? [] : (plan?.itemIds ?? [])),
      rolledOver: new Set(previous?.itemIds ?? []),
    },
  );
  return ranked.map((r) => ({ ...r, item: byId.get(r.candidate.id)! }));
}

/** The one task to show now, optionally avoiding the one just skipped. */
export async function pickNext(
  db: Db,
  user: UserClock,
  now: Date,
  avoidId?: number,
): Promise<Pick | undefined> {
  const ranked = await rankTasks(db, user, now);
  const best = ranked.find((r) => r.item.id !== avoidId) ?? ranked[0];
  return best && { item: best.item, reasons: best.reasons, score: best.score };
}

export async function parentOf(db: Db, userId: number, item: Item) {
  return item.parentId ? getItem(db, userId, item.parentId) : undefined;
}

/** Wake-up time for a snooze option, in the user's timezone. */
export function snoozeUntil(
  option: "1h" | "tonight" | "tomorrow" | "week",
  user: { timezone: string; morningAt: string },
  now: Date,
): Date {
  const morning = user.morningAt.slice(0, 5);
  const dayOffset = (days: number) =>
    localDate(user.timezone, new Date(now.getTime() + days * DAY));
  switch (option) {
    case "1h":
      return new Date(now.getTime() + 3_600_000);
    case "tonight": {
      const tonight = zonedTime(user.timezone, dayOffset(0), "19:00");
      return tonight.getTime() > now.getTime() + 30 * 60_000
        ? tonight
        : zonedTime(user.timezone, dayOffset(1), "19:00");
    }
    case "tomorrow":
      return zonedTime(user.timezone, dayOffset(1), morning);
    case "week":
      return zonedTime(user.timezone, dayOffset(7), morning);
  }
}
