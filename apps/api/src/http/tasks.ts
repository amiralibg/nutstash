import {
  completeItem,
  dropItem,
  getDayPlan,
  getItem,
  listItemsByIds,
  setDayEnergy,
  skipItem,
  snoozeItem,
  splitItem,
  startItem,
  items,
} from "@nutstash/db";
import { and, eq } from "drizzle-orm";
import { doneSchema, energySchema, nowSchema, snoozeOptionSchema } from "@nutstash/shared";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { pickNext, snoozeUntil, today } from "../services/now.js";
import { toTask } from "./dto.js";
import { requireUser } from "./session.js";
import type { AppEnv } from "./types.js";

export const taskRoutes = new Hono<AppEnv>();
taskRoutes.use(requireUser);

const clock = (c: Context<AppEnv>) => c.get("deps").now?.() ?? new Date();
const idParam = z.coerce.number().int().positive();

/** The one task to show now, why, and how many of today's picks are still open. */
async function nowResponse(c: Context<AppEnv>, avoidId?: number) {
  const { db } = c.get("deps");
  const user = c.get("user");
  const now = clock(c);
  const [pick, plan] = await Promise.all([
    pickNext(db, user, now, avoidId),
    getDayPlan(db, user.id, today(user, now)),
  ]);
  const planned = plan ? await listItemsByIds(db, user.id, plan.itemIds) : [];
  const plannedLeft = planned.filter(
    (p) => p.status !== "done" && p.kind === "task" && !p.archivedAt && p.id !== pick?.item.id,
  ).length;
  return nowSchema.parse({
    task: pick ? await toTask(db, user.id, pick.item) : null,
    reasons: pick?.reasons ?? [],
    plannedLeft,
    energy: plan?.energy ?? null,
  });
}

taskRoutes.get("/now", async (c) => c.json(await nowResponse(c)));

taskRoutes.put("/now/energy", async (c) => {
  const body = z.object({ energy: energySchema }).safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "Pick low, med or high" }, 400);
  const user = c.get("user");
  await setDayEnergy(c.get("deps").db, user.id, today(user, clock(c)), body.data.energy);
  return c.json(await nowResponse(c));
});

/** Resolves :id to one of the signed-in user's items, or a 404. */
async function ownItem(c: Context<AppEnv>) {
  const id = idParam.safeParse(c.req.param("id"));
  if (!id.success) return undefined;
  return getItem(c.get("deps").db, c.get("user").id, id.data);
}
const notFound = (c: Context<AppEnv>) => c.json({ error: "That item isn't there anymore." }, 404);

taskRoutes.post("/items/:id/done", async (c) => {
  const item = await ownItem(c);
  if (!item) return notFound(c);
  const { db } = c.get("deps");
  const { item: done, parent } = await completeItem(db, item.userId, item.id, clock(c));
  return c.json(
    doneSchema.parse({
      task: await toTask(db, item.userId, done ?? item),
      parentDone: Boolean(parent),
    }),
  );
});

taskRoutes.post("/items/:id/skip", async (c) => {
  const item = await ownItem(c);
  if (!item) return notFound(c);
  await skipItem(c.get("deps").db, item.userId, item.id);
  return c.json(await nowResponse(c, item.id));
});

taskRoutes.post("/items/:id/snooze", async (c) => {
  const item = await ownItem(c);
  if (!item) return notFound(c);
  const body = z
    .object({ option: snoozeOptionSchema })
    .safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "Pick 1h, tonight, tomorrow or week" }, 400);
  const until = snoozeUntil(body.data.option, c.get("user"), clock(c));
  await snoozeItem(c.get("deps").db, item.userId, item.id, until);
  return c.json({ ...(await nowResponse(c, item.id)), snoozedUntil: until.toISOString() });
});

taskRoutes.post("/items/:id/drop", async (c) => {
  const item = await ownItem(c);
  if (!item) return notFound(c);
  await dropItem(c.get("deps").db, item.userId, item.id);
  return c.json(await nowResponse(c, item.id));
});

taskRoutes.post("/items/:id/start", async (c) => {
  const item = await ownItem(c);
  if (!item) return notFound(c);
  const started = await startItem(c.get("deps").db, item.userId, item.id);
  return c.json(await toTask(c.get("deps").db, item.userId, started ?? item));
});

const stepsSchema = z.object({
  steps: z.array(z.string().trim().min(1).max(300)).min(1).max(10),
});

taskRoutes.post("/items/:id/split", async (c) => {
  const item = await ownItem(c);
  if (!item) return notFound(c);
  const body = stepsSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "Add at least one step" }, 400);
  const { db } = c.get("deps");
  const [first] = await splitItem(db, item.userId, item.id, body.data.steps);
  return c.json({ first: first ? await toTask(db, item.userId, first) : null });
});

/** AI-suggested steps for "Too big". 404 when AI is off, so the UI just asks instead. */
taskRoutes.post("/items/:id/split/suggest", async (c) => {
  const item = await ownItem(c);
  if (!item) return notFound(c);
  const { ai, logger } = c.get("deps");
  if (!ai || !c.get("user").aiEnabled) return c.json({ error: "AI is off" }, 404);
  try {
    const { steps } = await ai.split(
      { title: item.title, firstStep: item.firstStep },
      AbortSignal.timeout(20_000),
    );
    return c.json({
      steps: steps
        .map((s) => s.trim())
        .filter(Boolean)
        .slice(0, 7),
    });
  } catch (err) {
    logger.warn({ err, itemId: item.id }, "AI split failed");
    return c.json(
      { error: "Couldn't get suggestions right now. Write your own steps instead." },
      503,
    );
  }
});

taskRoutes.put("/items/:id/first-step", async (c) => {
  const item = await ownItem(c);
  if (!item) return notFound(c);
  const body = z
    .object({ firstStep: z.string().trim().max(300) })
    .safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "Keep the first step under 300 characters" }, 400);
  const { db } = c.get("deps");
  const [updated] = await db
    .update(items)
    .set({ firstStep: body.data.firstStep || null })
    .where(and(eq(items.id, item.id), eq(items.userId, item.userId)))
    .returning();
  return c.json(await toTask(db, item.userId, updated!));
});
