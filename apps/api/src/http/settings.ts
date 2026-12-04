import { exportUserData, users } from "@nutstash/db";
import { settingsInputSchema } from "@nutstash/shared";
import { eq } from "drizzle-orm";
import { Hono } from "hono";
import { toMe } from "./dto.js";
import { requireUser } from "./session.js";
import type { AppEnv } from "./types.js";

export const settingsRoutes = new Hono<AppEnv>();
settingsRoutes.use(requireUser);

const ZONES = new Set(["UTC", ...Intl.supportedValuesOf("timeZone")]);

settingsRoutes.patch("/me", async (c) => {
  const body = settingsInputSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success)
    return c.json({ error: body.error.issues[0]?.message ?? "Invalid settings" }, 400);
  if (body.data.timezone && !ZONES.has(body.data.timezone)) {
    return c.json({ error: "Pick a timezone from the list" }, 400);
  }
  const { db } = c.get("deps");
  const patch = Object.fromEntries(Object.entries(body.data).filter(([, v]) => v !== undefined));
  const [user] = await db
    .update(users)
    .set({ ...patch, ...(body.data.timezone && { timezoneConfirmed: true }) })
    .where(eq(users.id, c.get("user").id))
    .returning();
  return c.json(toMe(user!, c.get("deps")));
});

settingsRoutes.get("/export", async (c) => {
  const data = await exportUserData(c.get("deps").db, c.get("user").id);
  const date = new Date().toISOString().slice(0, 10);
  c.header("content-disposition", `attachment; filename="nutstash-export-${date}.json"`);
  return c.json(data);
});
