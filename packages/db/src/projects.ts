import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "./client.js";
import { liveTask } from "./items.js";
import {
  areas,
  items,
  projectNotes,
  projects,
  ritualLogs,
  users,
  wins,
  dayPlans,
  dayPlanItems,
} from "./schema.js";

export type ProjectSummary = typeof projects.$inferSelect & {
  openCount: number;
  lastNote: { body: string; createdAt: Date } | null;
};

/** Every project with its open item count and the latest "where I left off" note. */
export async function listProjectSummaries(db: Db, userId: number): Promise<ProjectSummary[]> {
  const rows = await db
    .select()
    .from(projects)
    .where(eq(projects.userId, userId))
    .orderBy(asc(projects.name));
  if (rows.length === 0) return [];
  const ids = rows.map((p) => p.id);
  const [counts, notes] = await Promise.all([
    db
      .select({ projectId: items.projectId, n: sql<number>`count(*)::int` })
      .from(items)
      .where(
        and(
          inArray(items.projectId, ids),
          inArray(items.status, ["inbox", "next", "doing"]),
          liveTask(),
        ),
      )
      .groupBy(items.projectId),
    db
      .selectDistinctOn([projectNotes.projectId], {
        projectId: projectNotes.projectId,
        body: projectNotes.body,
        createdAt: projectNotes.createdAt,
      })
      .from(projectNotes)
      .where(inArray(projectNotes.projectId, ids))
      .orderBy(projectNotes.projectId, desc(projectNotes.createdAt)),
  ]);
  return rows.map((p) => {
    const note = notes.find((n) => n.projectId === p.id);
    return {
      ...p,
      openCount: counts.find((c) => c.projectId === p.id)?.n ?? 0,
      lastNote: note ? { body: note.body, createdAt: note.createdAt } : null,
    };
  });
}

export async function addProjectNote(db: Db, userId: number, projectId: number, body: string) {
  const [note] = await db.insert(projectNotes).values({ userId, projectId, body }).returning();
  return note!;
}

/** Everything the user owns, for "Export everything". */
export async function exportUserData(db: Db, userId: number) {
  const [user] = await db.select().from(users).where(eq(users.id, userId));
  const plans = await db.select().from(dayPlans).where(eq(dayPlans.userId, userId));
  const planIds = plans.map((p) => p.id);
  const [userAreas, userProjects, notes, userItems, rituals, userWins, planItems] =
    await Promise.all([
      db.select().from(areas).where(eq(areas.userId, userId)),
      db.select().from(projects).where(eq(projects.userId, userId)),
      db.select().from(projectNotes).where(eq(projectNotes.userId, userId)),
      db.select().from(items).where(eq(items.userId, userId)).orderBy(asc(items.id)),
      db.select().from(ritualLogs).where(eq(ritualLogs.userId, userId)),
      db.select().from(wins).where(eq(wins.userId, userId)),
      planIds.length
        ? db.select().from(dayPlanItems).where(inArray(dayPlanItems.planId, planIds))
        : [],
    ]);
  const { pendingAction: _pending, ...profile } = user!;
  return {
    format: "nutstash-export",
    version: 1,
    exportedAt: new Date().toISOString(),
    profile,
    areas: userAreas,
    projects: userProjects,
    projectNotes: notes,
    items: userItems,
    dayPlans: plans.map((p) => ({
      ...p,
      itemIds: planItems.filter((i) => i.planId === p.id).map((i) => i.itemId),
    })),
    ritualLogs: rituals,
    wins: userWins,
  };
}
