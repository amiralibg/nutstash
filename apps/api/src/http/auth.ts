import { ensureUser } from "@nutstash/db";
import { configSchema } from "@nutstash/shared";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { verifyInitData, verifyLoginWidget, type TelegramIdentity } from "../auth/telegram.js";
import { toMe } from "./dto.js";
import { endSession, startSession } from "./session.js";
import type { AppEnv } from "./types.js";

export const authRoutes = new Hono<AppEnv>();

authRoutes.get("/config", (c) => {
  const deps = c.get("deps");
  return c.json(configSchema.parse({ botUsername: deps.botUsername, devLogin: deps.devLogin }));
});

async function signIn(c: Context<AppEnv>, identity: TelegramIdentity | undefined) {
  const deps = c.get("deps");
  if (!identity) return c.json({ error: "Telegram could not confirm this login. Try again." }, 401);
  if (!deps.allowedTelegramIds.includes(identity.id)) {
    deps.logger.warn({ telegramId: identity.id }, "web login refused: not in ALLOWED_TELEGRAM_IDS");
    return c.json({ error: "This Nutstash belongs to someone else." }, 403);
  }
  const { user } = await ensureUser(
    deps.db,
    { telegramId: identity.id, firstName: identity.firstName },
    deps.defaultTimezone,
  );
  await startSession(c, deps, user.id);
  return c.json(toMe(user, deps));
}

const widgetSchema = z.record(z.string(), z.union([z.string(), z.number()]));

authRoutes.post("/auth/widget", async (c) => {
  const deps = c.get("deps");
  const body = widgetSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "Invalid login data" }, 400);
  return signIn(c, verifyLoginWidget(body.data, deps.botToken, deps.now?.()));
});

authRoutes.post("/auth/mini-app", async (c) => {
  const deps = c.get("deps");
  const body = z
    .object({ initData: z.string().min(1) })
    .safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "Invalid login data" }, 400);
  return signIn(c, verifyInitData(body.data.initData, deps.botToken, deps.now?.()));
});

/** Local development only: sign in as the first allowed user without Telegram. */
authRoutes.post("/auth/dev", async (c) => {
  const deps = c.get("deps");
  if (!deps.devLogin) return c.json({ error: "Not found" }, 404);
  const id = deps.allowedTelegramIds[0]!;
  return signIn(c, { id, firstName: "Developer" });
});

authRoutes.post("/auth/logout", (c) => {
  endSession(c, c.get("deps"));
  return c.json({ ok: true });
});
