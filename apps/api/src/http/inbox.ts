import {
  captureItem,
  getArea,
  getProject,
  listAreas,
  listOpenProjects,
  listUnconfirmed,
  patchItem,
  type ItemPatch,
} from "@nutstash/db";
import { inboxSchema, itemPatchSchema } from "@nutstash/shared";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { learnFromCorrection, triageText } from "../services/triage.js";
import { toTask } from "./dto.js";
import { requireUser } from "./session.js";
import type { AppEnv } from "./types.js";

export const inboxRoutes = new Hono<AppEnv>();
inboxRoutes.use(requireUser);

const clock = (c: Context<AppEnv>) => c.get("deps").now?.() ?? new Date();

inboxRoutes.get("/inbox", async (c) => {
  const { db } = c.get("deps");
  const user = c.get("user");
  const [list, areas, projects] = await Promise.all([
    listUnconfirmed(db, user.id),
    listAreas(db, user.id),
    listOpenProjects(db, user.id),
  ]);
  return c.json(
    inboxSchema.parse({
      items: await Promise.all(list.map((i) => toTask(db, user.id, i))),
      areas: areas.map((a) => ({ id: a.id, name: a.name, emoji: a.emoji })),
      projects: projects.map((p) => ({ id: p.id, name: p.name, areaId: p.areaId })),
    }),
  );
});

/** Capture from the web panel: same triage as the bot, then AI in the background. */
inboxRoutes.post("/items", async (c) => {
  const body = z
    .object({ text: z.string().trim().min(1).max(4000) })
    .safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "Write something first" }, 400);
  const { db, jobs, logger } = c.get("deps");
  const user = c.get("user");
  const fields = await triageText(db, user, body.data.text, clock(c));
  const item = await captureItem(db, user.id, { rawText: body.data.text, source: "web", fields });
  if (jobs && user.aiEnabled) {
    await jobs.triageItem({ itemId: item.id, userId: user.id }).catch((err: unknown) => {
      logger.error({ err, itemId: item.id }, "could not enqueue triage");
    });
  }
  return c.json(await toTask(db, user.id, item), 201);
});

inboxRoutes.patch("/items/:id", async (c) => {
  const id = z.coerce.number().int().positive().safeParse(c.req.param("id"));
  const body = itemPatchSchema.safeParse(await c.req.json().catch(() => null));
  if (!id.success || !body.success) return c.json({ error: "Invalid change" }, 400);
  const { db } = c.get("deps");
  const user = c.get("user");
  // Drop keys that are absent (exactOptionalPropertyTypes): undefined means "leave as is".
  const patch = Object.fromEntries(
    Object.entries(body.data).filter(([, v]) => v !== undefined),
  ) as ItemPatch;

  // Area and project must be the user's own; a project brings its area along.
  if (patch.areaId != null && !(await getArea(db, user.id, patch.areaId))) {
    return c.json({ error: "Unknown area" }, 400);
  }
  if (patch.projectId) {
    const project = await getProject(db, user.id, patch.projectId);
    if (!project) return c.json({ error: "Unknown project" }, 400);
    patch.areaId = project.areaId;
  } else if (patch.areaId !== undefined && patch.projectId === undefined) {
    patch.projectId = null; // moving areas drops a project from elsewhere
  }
  const filing = patch.areaId !== undefined;
  if (filing && patch.confirmed === undefined) patch.confirmed = true;

  const item = await patchItem(db, user.id, id.data, patch);
  if (!item) return c.json({ error: "That item isn't there anymore." }, 404);
  if (filing && item.areaId) {
    await learnFromCorrection(db, user.id, item.title, item.areaId, item.projectId);
  }
  return c.json(await toTask(db, user.id, item));
});

/** Enter in the Inbox: keep what's there (rule or AI guesses) and mark it sorted. */
inboxRoutes.post("/items/:id/accept", async (c) => {
  const id = z.coerce.number().int().positive().safeParse(c.req.param("id"));
  if (!id.success) return c.json({ error: "Invalid item" }, 400);
  const { db } = c.get("deps");
  const user = c.get("user");
  const item = await patchItem(db, user.id, id.data, { confirmed: true });
  if (!item) return c.json({ error: "That item isn't there anymore." }, 404);
  if (item.areaId) await learnFromCorrection(db, user.id, item.title, item.areaId, item.projectId);
  return c.json(await toTask(db, user.id, item));
});
