import { ensureOwner, ensureUser } from "@wisp/db";
import { RateLimiter, verifyPassword } from "../auth/password.js";
import { configSchema } from "@wisp/shared";
import { Hono, type Context } from "hono";
import { z } from "zod";
import { verifyInitData, verifyLoginWidget, type TelegramIdentity } from "../auth/telegram.js";
import { toMe } from "./dto.js";
import { endSession, startSession } from "./session.js";
import type { AppEnv } from "./types.js";

export const authRoutes = new Hono<AppEnv>();

authRoutes.get("/config", (c) => {
  const deps = c.get("deps");
  return c.json(
    configSchema.parse({
      botUsername: deps.botUsername,
      devLogin: deps.devLogin,
      ownerLogin: !!deps.owner,
    }),
  );
});

async function signIn(c: Context<AppEnv>, identity: TelegramIdentity | undefined) {
  const deps = c.get("deps");
  if (!identity || !deps.botToken)
    return c.json({ error: "Telegram could not confirm this login. Try again." }, 401);
  if (!deps.allowedTelegramIds.includes(identity.id)) {
    deps.logger.warn({ telegramId: identity.id }, "web login refused: not in ALLOWED_TELEGRAM_IDS");
    return c.json({ error: "This Wisp belongs to someone else." }, 403);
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
  if (!deps.botToken) return c.json({ error: "Telegram login is off" }, 404);
  return signIn(c, verifyLoginWidget(body.data, deps.botToken, deps.now?.()));
});

authRoutes.post("/auth/mini-app", async (c) => {
  const deps = c.get("deps");
  const body = z
    .object({ initData: z.string().min(1) })
    .safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "Invalid login data" }, 400);
  if (!deps.botToken) return c.json({ error: "Telegram login is off" }, 404);
  return signIn(c, verifyInitData(body.data.initData, deps.botToken, deps.now?.()));
});

const loginLimiter = new RateLimiter(5, 15 * 60_000);
const passwordSchema = z.object({
  email: z.string().trim().toLowerCase().max(200),
  password: z.string().min(1).max(500),
});

/** Owner sign-in with email and password. Five tries per 15 minutes per address and IP. */
authRoutes.post("/auth/password", async (c) => {
  const deps = c.get("deps");
  if (!deps.owner) return c.json({ error: "Email sign-in is off on this server" }, 404);
  const body = passwordSchema.safeParse(await c.req.json().catch(() => null));
  if (!body.success) return c.json({ error: "Enter your email and password" }, 400);
  const ip =
    c.req.header("x-forwarded-for")?.split(",")[0]?.trim() ?? c.req.header("x-real-ip") ?? "local";
  const key = `${ip}|${body.data.email}`;
  if (!loginLimiter.take(key))
    return c.json({ error: "Too many tries. Wait 15 minutes and try again." }, 429);
  const ok =
    body.data.email === deps.owner.email &&
    (await verifyPassword(deps.owner.passwordHash, body.data.password));
  if (!ok) {
    deps.logger.warn({ ip }, "owner sign-in failed");
    return c.json({ error: "That email and password don't match." }, 401);
  }
  loginLimiter.reset(key);
  const { user } = await ensureOwner(
    deps.db,
    { email: deps.owner.email, firstName: deps.owner.email.split("@")[0] ?? "Owner" },
    deps.defaultTimezone,
    deps.allowedTelegramIds[0],
  );
  await startSession(c, deps, user.id);
  return c.json(toMe(user, deps));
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
