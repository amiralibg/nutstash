import {
  addProjectNote,
  areas,
  getArea,
  listAreas,
  listProjectSummaries,
  projects,
  type ProjectSummary,
} from "@nutstash/db";
import { areaInputSchema, projectInputSchema, projectsSchema } from "@nutstash/shared";
import { and, eq } from "drizzle-orm";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { requireUser } from "./session.js";
import type { AppEnv } from "./types.js";

export const projectRoutes = new Hono<AppEnv>();
projectRoutes.use(requireUser);

const idOf = (c: Context<AppEnv>) =>
  z.coerce.number().int().positive().safeParse(c.req.param("id")).data;
const bodyOf = async <S extends z.ZodType>(c: Context<AppEnv>, schema: S) =>
  schema.safeParse(await c.req.json().catch(() => null));

async function listResponse(c: Context<AppEnv>) {
  const { db } = c.get("deps");
  const user = c.get("user");
  const [list, userAreas] = await Promise.all([
    listProjectSummaries(db, user.id),
    listAreas(db, user.id),
  ]);
  const toDto = (p: ProjectSummary) => ({
    id: p.id,
    name: p.name,
    status: p.status,
    areaId: p.areaId,
    keywords: p.keywords,
    openCount: p.openCount,
    lastNote: p.lastNote && {
      body: p.lastNote.body,
      createdAt: p.lastNote.createdAt.toISOString(),
    },
  });
  return c.json(
    projectsSchema.parse({
      projects: list.map(toDto),
      areas: userAreas.map((a) => ({
        id: a.id,
        name: a.name,
        emoji: a.emoji,
        keywords: a.keywords,
      })),
    }),
  );
}

projectRoutes.get("/projects", listResponse);

projectRoutes.post("/projects", async (c) => {
  const body = await bodyOf(c, projectInputSchema.pick({ name: true, areaId: true }));
  if (!body.success) return c.json({ error: "Give the project a name and an area" }, 400);
  const { db } = c.get("deps");
  const user = c.get("user");
  if (!(await getArea(db, user.id, body.data.areaId)))
    return c.json({ error: "Unknown area" }, 400);
  const [created] = await db
    .insert(projects)
    .values({ userId: user.id, ...body.data })
    .onConflictDoNothing()
    .returning();
  if (!created) return c.json({ error: "You already have a project with that name" }, 409);
  return listResponse(c);
});

projectRoutes.patch("/projects/:id", async (c) => {
  const id = idOf(c);
  const body = await bodyOf(c, projectInputSchema.partial());
  if (!id || !body.success) return c.json({ error: "Invalid change" }, 400);
  const { db } = c.get("deps");
  const user = c.get("user");
  if (body.data.areaId && !(await getArea(db, user.id, body.data.areaId))) {
    return c.json({ error: "Unknown area" }, 400);
  }
  const [updated] = await db
    .update(projects)
    .set(body.data)
    .where(and(eq(projects.id, id), eq(projects.userId, user.id)))
    .returning();
  if (!updated) return c.json({ error: "That project isn't there anymore." }, 404);
  return listResponse(c);
});

/** "Where I left off": notes are kept as history; the newest is shown. */
projectRoutes.post("/projects/:id/notes", async (c) => {
  const id = idOf(c);
  const body = await bodyOf(c, z.object({ body: z.string().trim().min(1).max(2000) }));
  if (!id || !body.success) return c.json({ error: "Write a short note first" }, 400);
  const { db } = c.get("deps");
  const user = c.get("user");
  const [project] = await db
    .select()
    .from(projects)
    .where(and(eq(projects.id, id), eq(projects.userId, user.id)));
  if (!project) return c.json({ error: "That project isn't there anymore." }, 404);
  await addProjectNote(db, user.id, id, body.data.body);
  return listResponse(c);
});

projectRoutes.post("/areas", async (c) => {
  const body = await bodyOf(c, areaInputSchema);
  if (!body.success) return c.json({ error: "Give the area a name and an emoji" }, 400);
  const { db } = c.get("deps");
  const user = c.get("user");
  const count = (await listAreas(db, user.id)).length;
  const [created] = await db
    .insert(areas)
    .values({ userId: user.id, ...body.data, sort: count })
    .onConflictDoNothing()
    .returning();
  if (!created) return c.json({ error: "You already have an area with that name" }, 409);
  return listResponse(c);
});

projectRoutes.patch("/areas/:id", async (c) => {
  const id = idOf(c);
  const body = await bodyOf(c, areaInputSchema.partial());
  if (!id || !body.success) return c.json({ error: "Invalid change" }, 400);
  const { db } = c.get("deps");
  const user = c.get("user");
  const area = await getArea(db, user.id, id);
  if (!area) return c.json({ error: "That area isn't there anymore." }, 404);
  // Inbox is where captures land; renaming it would break that.
  if (area.name === "Inbox" && body.data.name && body.data.name !== "Inbox") {
    return c.json({ error: "The Inbox area can't be renamed" }, 400);
  }
  await db
    .update(areas)
    .set(body.data)
    .where(and(eq(areas.id, id), eq(areas.userId, user.id)));
  return listResponse(c);
});
