import { getDayPlan, listItemsByIds, setDayPicks, type Db, type Item } from "@nutstash/db";
import { rankTasks, today, type UserClock } from "./now.js";

export type PlanUser = UserClock & { dailyPicks: number };

/** Today's picks, in order, with their current state. */
export async function loadToday(db: Db, user: PlanUser, now: Date) {
  const plan = await getDayPlan(db, user.id, today(user, now));
  // A pick turned into a note or archived since the plan was made is no longer today's.
  const picks = (plan ? await listItemsByIds(db, user.id, plan.itemIds) : []).filter(
    (p) => p.kind === "task" && !p.archivedAt,
  );
  return { plan, picks };
}

/**
 * Pick the day's tasks: the top of the ranking. Picks already done today stay,
 * so re-planning never erases a win.
 */
export async function planDay(db: Db, user: PlanUser, now: Date): Promise<Item[]> {
  const { picks } = await loadToday(db, user, now);
  const kept = picks.filter((p) => p.status === "done");
  const ranked = await rankTasks(db, user, now, { ignorePlan: true });
  const fresh = ranked
    .map((r) => r.item)
    .filter((i) => !kept.some((k) => k.id === i.id))
    .slice(0, Math.max(0, user.dailyPicks - kept.length));
  const all = [...kept, ...fresh];
  await setDayPicks(
    db,
    user.id,
    today(user, now),
    all.map((i) => i.id),
  );
  return all;
}

/** Replace one pick with the best task that is not already planned. */
export async function swapPick(db: Db, user: PlanUser, now: Date, itemId: number) {
  const { picks } = await loadToday(db, user, now);
  const index = picks.findIndex((p) => p.id === itemId);
  if (index === -1) return picks;
  const ranked = await rankTasks(db, user, now, { ignorePlan: true });
  const replacement = ranked.find((r) => !picks.some((p) => p.id === r.item.id))?.item;
  const next = [...picks];
  if (replacement) next[index] = replacement;
  else next.splice(index, 1); // nothing else to offer: just drop it from today
  await setDayPicks(
    db,
    user.id,
    today(user, now),
    next.map((i) => i.id),
  );
  return next;
}
