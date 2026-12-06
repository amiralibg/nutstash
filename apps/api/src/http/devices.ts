import { devices, users } from "@wisp/db";
import { and, desc, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { createPairingCode, pairDevice } from "../auth/devices.js";
import { RateLimiter } from "../auth/password.js";
import { toMe } from "./dto.js";
import { isAllowed, requireUser } from "./session.js";
import type { AppEnv } from "./types.js";

/**
 * Device pairing: Settings → Add a device shows a code; the new device (desktop app, another
 * browser) trades it for a long-lived bearer token, which it keeps in the OS keychain.
 */
export const deviceRoutes = new Hono<AppEnv>();
const pairLimiter = new RateLimiter(10, 15 * 60_000);

deviceRoutes.post("/devices/pair", async (c) => {
  const deps = c.get("deps");
  const ip = c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? "local";
  if (!pairLimiter.take(ip)) return c.json({ error: "Too many tries. Wait a few minutes." }, 429);
  const body = z
    .object({ code: z.string().min(8).max(20), name: z.string().trim().min(1).max(80) })
    .safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "Enter the code shown in Settings" }, 400);
  const paired = await pairDevice(deps.db, body.data.code, body.data.name, deps.now?.());
  if (!paired)
    return c.json({ error: "That code is wrong or expired. Make a new one in Settings." }, 401);
  const [user] = await deps.db.select().from(users).where(eq(users.id, paired.userId));
  if (!user || !isAllowed(user, deps))
    return c.json({ error: "This account can't use this server" }, 403);
  return c.json({ token: paired.token, me: toMe(user, deps) });
});

deviceRoutes.use("/devices", requireUser);
deviceRoutes.use("/devices/code", requireUser);
deviceRoutes.use("/devices/:id{[0-9]+}", requireUser);

deviceRoutes.post("/devices/code", async (c) => {
  const { code, expiresAt } = await createPairingCode(
    c.get("deps").db,
    c.get("user").id,
    c.get("deps").now?.(),
  );
  return c.json({ code, expiresAt: expiresAt.toISOString() });
});

deviceRoutes.get("/devices", async (c) => {
  const rows = await c
    .get("deps")
    .db.select({
      id: devices.id,
      name: devices.name,
      createdAt: devices.createdAt,
      lastSeenAt: devices.lastSeenAt,
    })
    .from(devices)
    .where(eq(devices.userId, c.get("user").id))
    .orderBy(desc(devices.createdAt));
  return c.json({ devices: rows });
});

deviceRoutes.delete("/devices/:id{[0-9]+}", async (c) => {
  const id = Number(c.req.param("id"));
  const [gone] = await c
    .get("deps")
    .db.delete(devices)
    .where(and(eq(devices.id, id), eq(devices.userId, c.get("user").id)))
    .returning({ id: devices.id });
  if (!gone) return c.json({ error: "Not found" }, 404);
  return c.json({ ok: true });
});
