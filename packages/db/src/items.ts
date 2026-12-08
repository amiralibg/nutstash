import { and, asc, desc, eq, inArray, isNotNull, isNull, ne, sql } from "drizzle-orm";
import type { Db } from "./client.js";
import { areas, items, projects, type SourceRef } from "./schema.js";

export type Item = typeof items.$inferSelect;
export type Area = typeof areas.$inferSelect;
export type Project = typeof projects.$inferSelect;

export type CaptureInput = {
  rawText: string;
  source: Item["source"];
  sourceRef?: SourceRef;
  /** Triage results known at capture time. Area defaults to Inbox. */
  fields?: Partial<
    Pick<
      Item,
      | "title"
      | "areaId"
      | "projectId"
      | "estimateMin"
      | "energy"
      | "dueAt"
      | "dueKind"
      | "tags"
      | "confirmed"
      | "kind"
    >
  >;
};

const TITLE_MAX = 200;

/** A task that is still on the board: not a note and not archived. */
export const liveTask = () => and(eq(items.kind, "task"), isNull(items.archivedAt));

/** First non-empty line, trimmed to a readable length. Triage may replace it later. */
export function titleFrom(rawText: string): string {
  const line = rawText
    .split("\n")
    .map((l) => l.trim())
    .find((l) => l.length > 0);
  if (!line) return "(empty)";
  return line.length > TITLE_MAX ? `${line.slice(0, TITLE_MAX - 1)}…` : line;
}

export async function captureItem(db: Db, userId: number, input: CaptureInput): Promise<Item> {
  const areaId = input.fields?.areaId ?? (await findArea(db, userId, "Inbox"))?.id ?? null;
  const [item] = await db
    .insert(items)
    .values({
      userId,
      rawText: input.rawText,
      source: input.source,
      sourceRef: input.sourceRef ?? null,
      ...input.fields,
      title: titleFrom(input.fields?.title || input.rawText),
      areaId,
    })
    .returning();
  if (!item) throw new Error("Insert returned no item");
  return item;
}

/** Every item query is scoped by user: a forged id from another user finds nothing. */
export async function getItem(db: Db, userId: number, itemId: number): Promise<Item | undefined> {
  const [item] = await db
    .select()
    .from(items)
    .where(and(eq(items.id, itemId), eq(items.userId, userId)));
  return item;
}

export async function updateItem(
  db: Db,
  userId: number,
  itemId: number,
  patch: Partial<Pick<Item, "areaId" | "projectId" | "confirmed" | "botMessageId" | "kind">>,
): Promise<Item | undefined> {
  const [item] = await db
    .update(items)
    .set(patch)
    .where(and(eq(items.id, itemId), eq(items.userId, userId)))
    .returning();
  return item;
}

export async function deleteItem(db: Db, userId: number, itemId: number): Promise<boolean> {
  const deleted = await db
    .delete(items)
    .where(and(eq(items.id, itemId), eq(items.userId, userId)))
    .returning({ id: items.id });
  return deleted.length > 0;
}

export async function listAreas(db: Db, userId: number): Promise<Area[]> {
  return db
    .select()
    .from(areas)
    .where(and(eq(areas.userId, userId), isNull(areas.archivedAt)))
    .orderBy(asc(areas.sort), asc(areas.id));
}

export async function findArea(db: Db, userId: number, name: string): Promise<Area | undefined> {
  const [area] = await db
    .select()
    .from(areas)
    .where(and(eq(areas.userId, userId), eq(areas.name, name)));
  return area;
}

export async function getArea(db: Db, userId: number, areaId: number): Promise<Area | undefined> {
  const [area] = await db
    .select()
    .from(areas)
    .where(and(eq(areas.id, areaId), eq(areas.userId, userId)));
  return area;
}

/** Projects that are not finished, optionally limited to one area. */
export async function listOpenProjects(
  db: Db,
  userId: number,
  areaId?: number,
): Promise<Project[]> {
  const conditions = [eq(projects.userId, userId), ne(projects.status, "done")];
  if (areaId !== undefined) conditions.push(eq(projects.areaId, areaId));
  return db
    .select()
    .from(projects)
    .where(and(...conditions))
    .orderBy(asc(projects.name));
}

export async function getProject(
  db: Db,
  userId: number,
  projectId: number,
): Promise<Project | undefined> {
  const [project] = await db
    .select()
    .from(projects)
    .where(and(eq(projects.id, projectId), eq(projects.userId, userId)));
  return project;
}

/** Items by id for one user, in the order of the ids given. */
export async function listItemsByIds(db: Db, userId: number, ids: number[]): Promise<Item[]> {
  if (ids.length === 0) return [];
  const rows = await db
    .select()
    .from(items)
    .where(and(eq(items.userId, userId), inArray(items.id, ids)));
  const byId = new Map(rows.map((r) => [r.id, r]));
  return ids.flatMap((id) => byId.get(id) ?? []);
}

/** Open items the user hasn't confirmed yet: what the Inbox screen sorts. */
export async function listUnconfirmed(db: Db, userId: number): Promise<Item[]> {
  return db
    .select()
    .from(items)
    .where(
      and(
        eq(items.userId, userId),
        eq(items.confirmed, false),
        inArray(items.status, ["inbox", "next", "doing"]),
        liveTask(),
      ),
    )
    .orderBy(asc(items.createdAt));
}

export type ItemPatch = Partial<
  Pick<
    Item,
    | "title"
    | "areaId"
    | "projectId"
    | "estimateMin"
    | "energy"
    | "confirmed"
    | "firstStep"
    | "dueAt"
    | "dueKind"
    | "kind"
    | "notes"
  >
>;

/** Every open item, snoozed ones included: what the Tasks screen manages. Due first. */
export async function listOpenItems(db: Db, userId: number): Promise<Item[]> {
  return db
    .select()
    .from(items)
    .where(
      and(eq(items.userId, userId), inArray(items.status, ["inbox", "next", "doing"]), liveTask()),
    )
    .orderBy(sql`${items.dueAt} asc nulls last`, desc(items.createdAt));
}

/** Recently finished items, newest first. */
export async function listDoneItems(db: Db, userId: number, limit = 100): Promise<Item[]> {
  return db
    .select()
    .from(items)
    .where(and(eq(items.userId, userId), eq(items.status, "done"), liveTask()))
    .orderBy(desc(items.doneAt))
    .limit(limit);
}

/** Notes that aren't archived, most recently touched first. */
export async function listNotes(db: Db, userId: number): Promise<Item[]> {
  return db
    .select()
    .from(items)
    .where(and(eq(items.userId, userId), eq(items.kind, "note"), isNull(items.archivedAt)))
    .orderBy(desc(items.updatedAt));
}

/** Everything put away, tasks and notes, most recent first. */
export async function listArchived(db: Db, userId: number, limit = 200): Promise<Item[]> {
  return db
    .select()
    .from(items)
    .where(and(eq(items.userId, userId), isNotNull(items.archivedAt)))
    .orderBy(desc(items.archivedAt))
    .limit(limit);
}

/** Archive (a date) or restore (null). The item keeps its status, kind and fields. */
export async function setArchived(db: Db, userId: number, itemId: number, at: Date | null) {
  const [item] = await db
    .update(items)
    .set({ archivedAt: at })
    .where(and(eq(items.id, itemId), eq(items.userId, userId)))
    .returning();
  return item;
}

/** Undo a Done or a Let go: the item is open again. */
export async function reopenItem(db: Db, userId: number, itemId: number) {
  const [item] = await db
    .update(items)
    .set({ status: "next", doneAt: null, snoozedUntil: null })
    .where(and(eq(items.id, itemId), eq(items.userId, userId)))
    .returning();
  return item;
}

export async function patchItem(db: Db, userId: number, itemId: number, patch: ItemPatch) {
  const [item] = await db
    .update(items)
    .set(patch)
    .where(and(eq(items.id, itemId), eq(items.userId, userId)))
    .returning();
  return item;
}
