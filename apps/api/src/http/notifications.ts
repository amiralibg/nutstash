import { notificationPrefs, pushSubscriptions } from "@wisp/db";
import {
  notificationPrefsInputSchema,
  pushSubscriptionInputSchema,
  type NotificationSettings,
} from "@wisp/shared";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { z } from "zod";
import { requireUser } from "./session.js";
import type { AppEnv, User, WebDeps } from "./types.js";

/** Where reminders go: web push on this browser, Telegram, or both. */
export const notificationRoutes = new Hono<AppEnv>();
notificationRoutes.use("/notifications", requireUser);
notificationRoutes.use("/push/*", requireUser);

async function settings(deps: WebDeps, user: User): Promise<NotificationSettings> {
  const [p] = await deps.db
    .select()
    .from(notificationPrefs)
    .where(eq(notificationPrefs.userId, user.id));
  const pushOn = !!deps.vapidPublicKey;
  const telegramOn = !!deps.botToken && !!user.telegramId;
  return {
    push: {
      available: pushOn,
      enabled: pushOn && !!p?.push,
      vapidKey: deps.vapidPublicKey ?? null,
    },
    telegram: { available: telegramOn, enabled: telegramOn && !!p?.telegram },
  };
}

notificationRoutes.get("/notifications", async (c) =>
  c.json(await settings(c.get("deps"), c.get("user"))),
);

notificationRoutes.patch("/notifications", async (c) => {
  const body = notificationPrefsInputSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "Invalid settings" }, 400);
  const { db } = c.get("deps");
  const user = c.get("user");
  const [current] = await db
    .select()
    .from(notificationPrefs)
    .where(eq(notificationPrefs.userId, user.id));
  const next = { push: current?.push ?? false, telegram: current?.telegram ?? false, ...body.data };
  const now = c.get("deps").now?.() ?? new Date();
  // Switching a channel on starts it fresh: nothing that was due before goes out late.
  const turnedOn = (next.push && !current?.push) || (next.telegram && !current?.telegram);
  await db
    .insert(notificationPrefs)
    .values({ userId: user.id, ...next, since: now, updatedAt: now })
    .onConflictDoUpdate({
      target: notificationPrefs.userId,
      set: { ...next, updatedAt: now, ...(turnedOn && { since: now }) },
    });
  return c.json(await settings(c.get("deps"), user));
});

notificationRoutes.post("/push/subscriptions", async (c) => {
  const body = pushSubscriptionInputSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "Invalid subscription" }, 400);
  const { endpoint, keys } = body.data;
  const user = c.get("user");
  // An endpoint belongs to one browser; whoever subscribes it last owns it.
  await c
    .get("deps")
    .db.insert(pushSubscriptions)
    .values({ userId: user.id, endpoint, p256dh: keys.p256dh, auth: keys.auth })
    .onConflictDoUpdate({
      target: pushSubscriptions.endpoint,
      set: { userId: user.id, p256dh: keys.p256dh, auth: keys.auth },
    });
  return c.json({ ok: true });
});

notificationRoutes.delete("/push/subscriptions", async (c) => {
  const body = z
    .object({ endpoint: z.string().max(2000) })
    .safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "Invalid subscription" }, 400);
  await c
    .get("deps")
    .db.delete(pushSubscriptions)
    .where(
      and(
        eq(pushSubscriptions.endpoint, body.data.endpoint),
        eq(pushSubscriptions.userId, c.get("user").id),
      ),
    );
  return c.json({ ok: true });
});
