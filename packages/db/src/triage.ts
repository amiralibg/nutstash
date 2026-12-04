import { and, eq, inArray, sql } from "drizzle-orm";
import type { Db } from "./client.js";
import { projects, triageWords } from "./schema.js";

/** Count the words of an item the user just filed, so similar items get guessed next time. */
export async function recordCorrection(
  db: Db,
  userId: number,
  words: string[],
  areaId: number,
  projectId: number | null,
) {
  if (words.length === 0) return;
  await db
    .insert(triageWords)
    .values(words.map((word) => ({ userId, word, areaId, projectId })))
    .onConflictDoUpdate({
      target: [triageWords.userId, triageWords.word, triageWords.areaId, triageWords.projectId],
      set: { count: sql`${triageWords.count} + 1` },
    });
}

export async function learnedWords(db: Db, userId: number, words: string[]) {
  if (words.length === 0) return [];
  return db
    .select({
      word: triageWords.word,
      areaId: triageWords.areaId,
      projectId: triageWords.projectId,
      count: triageWords.count,
    })
    .from(triageWords)
    .where(and(eq(triageWords.userId, userId), inArray(triageWords.word, words)));
}

/** `+billing` on a capture: reuse the project with that name, or create it. */
export async function findOrCreateProject(db: Db, userId: number, name: string, areaId: number) {
  const [created] = await db
    .insert(projects)
    .values({ userId, areaId, name })
    .onConflictDoNothing({ target: [projects.userId, projects.name] })
    .returning();
  if (created) return created;
  const [existing] = await db
    .select()
    .from(projects)
    .where(and(eq(projects.userId, userId), eq(projects.name, name)));
  if (!existing) throw new Error(`Project ${name} vanished`);
  return existing;
}
