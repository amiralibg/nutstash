import {
  captureItem,
  deleteItem,
  getArea,
  getProject,
  listAreas,
  listArchived,
  listDoneItems,
  listNotes,
  listOpenItems,
  listOpenProjects,
  listUnconfirmed,
  patchItem,
  reopenItem,
  setArchived,
  type Db,
  type Item,
  type ItemPatch,
} from "@nutstash/db";
import { inboxSchema, itemKindSchema, itemPatchSchema, itemsSchema } from "@nutstash/shared";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { learnFromCorrection, triageText } from "../services/triage.js";
import { toTask } from "./dto.js";
import { requireUser } from "./session.js";
import type { AppEnv } from "./types.js";

export const inboxRoutes = new Hono<AppEnv>();
inboxRoutes.use(requireUser);

const clock = (c: Context<AppEnv>) => c.get("deps").now?.() ?? new Date();

/** A list of items plus the areas and projects they can be filed into. */
async function withRefs(db: Db, userId: number, list: Item[]) {
  const [areas, projects] = await Promise.all([
    listAreas(db, userId),
    listOpenProjects(db, userId),
  ]);
  return {
    items: await Promise.all(list.map((i) => toTask(db, userId, i))),
    areas: areas.map((a) => ({ id: a.id, name: a.name, emoji: a.emoji })),
    projects: projects.map((p) => ({ id: p.id, name: p.name, areaId: p.areaId })),
  };
}

inboxRoutes.get("/inbox", async (c) => {
  const { db } = c.get("deps");
  const user = c.get("user");
  const list = await listUnconfirmed(db, user.id);
  return c.json(inboxSchema.parse(await withRefs(db, user.id, list)));
});

/**
 * The list: every open task, `?view=done` for recently finished ones,
 * `?view=notes` for notes, `?view=archived` for everything put away.
 */
inboxRoutes.get("/items", async (c) => {
  const { db } = c.get("deps");
  const user = c.get("user");
  const view = c.req.query("view");
  const list =
    view === "done"
      ? await listDoneItems(db, user.id)
      : view === "notes"
        ? await listNotes(db, user.id)
        : view === "archived"
          ? await listArchived(db, user.id)
          : await listOpenItems(db, user.id);
  return c.json(itemsSchema.parse(await withRefs(db, user.id, list)));
});

/** Capture from the web panel: same triage as the bot, then AI in the background. */
inboxRoutes.post("/items", async (c) => {
  const body = z
    .object({ text: z.string().trim().min(1).max(4000), kind: itemKindSchema.optional() })
    .safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "Write something first" }, 400);
  const { db, jobs, logger } = c.get("deps");
  const user = c.get("user");
  const fields = await triageText(db, user, body.data.text, clock(c));
  if (body.data.kind) fields.kind = body.data.kind;
  const item = await captureItem(db, user.id, { rawText: body.data.text, source: "web", fields });
  if (jobs && user.aiEnabled && item.kind === "task") {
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
  const { dueAt, ...rest } = body.data;
  const patch = Object.fromEntries(
    Object.entries(rest).filter(([, v]) => v !== undefined),
  ) as ItemPatch;
  if (patch.firstStep === "") patch.firstStep = null;
  if (patch.notes !== undefined) patch.notes = patch.notes?.trim() || null;
  // A date without a kind is a soft date; clearing the date clears the kind.
  if (dueAt !== undefined) {
    patch.dueAt = dueAt === null ? null : new Date(dueAt);
    if (dueAt === null) patch.dueKind = null;
    else if (patch.dueKind === undefined) patch.dueKind = "soft";
  }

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

/** Undo a Done or a Let go from the Tasks screen. */
inboxRoutes.post("/items/:id/reopen", async (c) => {
  const id = z.coerce.number().int().positive().safeParse(c.req.param("id"));
  if (!id.success) return c.json({ error: "Invalid item" }, 400);
  const { db } = c.get("deps");
  const user = c.get("user");
  const item = await reopenItem(db, user.id, id.data);
  if (!item) return c.json({ error: "That item isn't there anymore." }, 404);
  return c.json(await toTask(db, user.id, item));
});

/** Put an item away, out of every list and the plan. Restorable from Archived. */
inboxRoutes.post("/items/:id/archive", async (c) => {
  const id = z.coerce.number().int().positive().safeParse(c.req.param("id"));
  if (!id.success) return c.json({ error: "Invalid item" }, 400);
  const { db } = c.get("deps");
  const user = c.get("user");
  const item = await setArchived(db, user.id, id.data, clock(c));
  if (!item) return c.json({ error: "That item isn't there anymore." }, 404);
  return c.json(await toTask(db, user.id, item));
});

inboxRoutes.post("/items/:id/unarchive", async (c) => {
  const id = z.coerce.number().int().positive().safeParse(c.req.param("id"));
  if (!id.success) return c.json({ error: "Invalid item" }, 400);
  const { db } = c.get("deps");
  const user = c.get("user");
  const item = await setArchived(db, user.id, id.data, null);
  if (!item) return c.json({ error: "That item isn't there anymore." }, 404);
  return c.json(await toTask(db, user.id, item));
});

/** Delete for real (a typo, a duplicate). "Let it go" is the gentle version. */
inboxRoutes.delete("/items/:id", async (c) => {
  const id = z.coerce.number().int().positive().safeParse(c.req.param("id"));
  if (!id.success) return c.json({ error: "Invalid item" }, 400);
  const { db } = c.get("deps");
  if (!(await deleteItem(db, c.get("user").id, id.data))) {
    return c.json({ error: "That item isn't there anymore." }, 404);
  }
  return c.json({ ok: true });
});
