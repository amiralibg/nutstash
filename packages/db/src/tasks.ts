import { and, asc, eq, inArray, isNull, lte, ne, notExists, or, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db } from "./client.js";
import { liveTask, type Item } from "./items.js";
import { dayPlanItems, dayPlans, items, users, type PendingAction } from "./schema.js";

const OPEN = ["inbox", "next", "doing"] as const;

/**
 * Items that could be the next task: open, not snoozed, and not a parent
 * that still has open sub-tasks (the sub-tasks are what you do).
 */
export async function listCandidates(db: Db, userId: number, now: Date): Promise<Item[]> {
  const child = alias(items, "child");
  return db
    .select()
    .from(items)
    .where(
      and(
        eq(items.userId, userId),
        inArray(items.status, [...OPEN]),
        liveTask(),
        or(isNull(items.snoozedUntil), lte(items.snoozedUntil, now)),
        notExists(
          db
            .select({ one: sql`1` })
            .from(child)
            .where(and(eq(child.parentId, items.id), inArray(child.status, [...OPEN]))),
        ),
      ),
    );
}

export async function countOpen(db: Db, userId: number): Promise<number> {
  const [row] = await db
    .select({ n: sql<number>`count(*)::int` })
    .from(items)
    .where(and(eq(items.userId, userId), inArray(items.status, [...OPEN]), liveTask()));
  return row?.n ?? 0;
}

export type DayPlan = typeof dayPlans.$inferSelect & { itemIds: number[] };

export async function getDayPlan(
  db: Db,
  userId: number,
  date: string,
): Promise<DayPlan | undefined> {
  const [plan] = await db
    .select()
    .from(dayPlans)
    .where(and(eq(dayPlans.userId, userId), eq(dayPlans.date, date)));
  if (!plan) return undefined;
  const rows = await db
    .select({ itemId: dayPlanItems.itemId })
    .from(dayPlanItems)
    .where(eq(dayPlanItems.planId, plan.id))
    .orderBy(asc(dayPlanItems.position));
  return { ...plan, itemIds: rows.map((r) => r.itemId) };
}

async function ensurePlan(db: Db, userId: number, date: string) {
  const [plan] = await db
    .insert(dayPlans)
    .values({ userId, date })
    .onConflictDoUpdate({ target: [dayPlans.userId, dayPlans.date], set: { userId } })
    .returning();
  return plan!;
}

/** "/now low" or the morning energy tap. */
export async function setDayEnergy(
  db: Db,
  userId: number,
  date: string,
  energy: "low" | "med" | "high",
) {
  const plan = await ensurePlan(db, userId, date);
  await db.update(dayPlans).set({ energy }).where(eq(dayPlans.id, plan.id));
}

/** Replace the day's picks, keeping their order. */
export async function setDayPicks(db: Db, userId: number, date: string, itemIds: number[]) {
  const plan = await ensurePlan(db, userId, date);
  await db.transaction(async (tx) => {
    await tx.delete(dayPlanItems).where(eq(dayPlanItems.planId, plan.id));
    if (itemIds.length > 0) {
      await tx
        .insert(dayPlanItems)
        .values(itemIds.map((itemId, position) => ({ planId: plan.id, itemId, position })));
    }
  });
}

const scoped = (userId: number, itemId: number) =>
  and(eq(items.id, itemId), eq(items.userId, userId));

/**
 * Mark an item done. When it was the last open sub-task, the parent is done too.
 * Returns the updated item and whether the parent finished with it.
 */
export async function completeItem(db: Db, userId: number, itemId: number, now: Date) {
  return db.transaction(async (tx) => {
    const [item] = await tx
      .update(items)
      .set({ status: "done", doneAt: now })
      .where(and(scoped(userId, itemId), ne(items.status, "done")))
      .returning();
    if (!item?.parentId) return { item, parent: undefined };

    const [openSibling] = await tx
      .select({ id: items.id })
      .from(items)
      .where(and(eq(items.parentId, item.parentId), inArray(items.status, [...OPEN])))
      .limit(1);
    if (openSibling) return { item, parent: undefined };
    const [parent] = await tx
      .update(items)
      .set({ status: "done", doneAt: now })
      .where(scoped(userId, item.parentId))
      .returning();
    return { item, parent };
  });
}

export async function skipItem(db: Db, userId: number, itemId: number) {
  const [item] = await db
    .update(items)
    .set({ skipCount: sql`${items.skipCount} + 1` })
    .where(scoped(userId, itemId))
    .returning();
  return item;
}

export async function snoozeItem(db: Db, userId: number, itemId: number, until: Date) {
  const [item] = await db
    .update(items)
    .set({ snoozedUntil: until, skipCount: 0 })
    .where(scoped(userId, itemId))
    .returning();
  return item;
}

export async function dropItem(db: Db, userId: number, itemId: number) {
  const [item] = await db
    .update(items)
    .set({ status: "dropped" })
    .where(scoped(userId, itemId))
    .returning();
  return item;
}

export async function startItem(db: Db, userId: number, itemId: number) {
  const [item] = await db
    .update(items)
    .set({ status: "doing" })
    .where(and(scoped(userId, itemId), inArray(items.status, ["inbox", "next"])))
    .returning();
  return item;
}

/** Split an item into sub-tasks. They inherit area and project; the first is next. */
export async function splitItem(db: Db, userId: number, parentId: number, steps: string[]) {
  return db.transaction(async (tx) => {
    const [parent] = await tx.select().from(items).where(scoped(userId, parentId));
    if (!parent || steps.length === 0) return [];
    const children = await tx
      .insert(items)
      .values(
        steps.map((title, i) => ({
          userId,
          parentId,
          rawText: title,
          title,
          source: parent.source,
          areaId: parent.areaId,
          projectId: parent.projectId,
          status: i === 0 ? ("next" as const) : ("inbox" as const),
          confirmed: true,
          energy: parent.energy,
          dueAt: parent.dueAt,
          dueKind: parent.dueKind,
          createdAt: new Date(parent.createdAt.getTime() + i), // keeps their order on ties
        })),
      )
      .returning();
    await tx.update(items).set({ skipCount: 0, firstStep: null }).where(scoped(userId, parentId));
    return children;
  });
}

export async function setPendingAction(db: Db, userId: number, action: PendingAction | null) {
  await db.update(users).set({ pendingAction: action }).where(eq(users.id, userId));
}
