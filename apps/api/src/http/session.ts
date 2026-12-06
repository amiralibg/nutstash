import { users } from "@wisp/db";
import { eq } from "drizzle-orm";
import type { Context, MiddlewareHandler } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { sign, verify } from "hono/jwt";
import { userForToken } from "../auth/devices.js";
import type { AppEnv, User, WebDeps } from "./types.js";

export const SESSION_COOKIE = "ns_session";
const SESSION_DAYS = 30;

export async function startSession(c: Context, deps: WebDeps, userId: number) {
  const now = Math.floor((deps.now?.() ?? new Date()).getTime() / 1000);
  const token = await sign(
    { sub: String(userId), iat: now, exp: now + SESSION_DAYS * 86_400 },
    deps.sessionSecret,
    "HS256",
  );
  // httpOnly: scripts can't read it. SameSite=Lax: same-origin API calls only.
  setCookie(c, SESSION_COOKIE, token, {
    httpOnly: true,
    secure: deps.secureCookies,
    sameSite: "Lax",
    path: "/",
    maxAge: SESSION_DAYS * 86_400,
  });
}

export function endSession(c: Context, deps: WebDeps) {
  deleteCookie(c, SESSION_COOKIE, { path: "/", secure: deps.secureCookies });
}

/** Whether a user may use this instance: the owner, or an allowed Telegram account. */
export function isAllowed(user: User, deps: WebDeps): boolean {
  if (deps.owner && user.email === deps.owner.email) return true;
  return user.telegramId !== null && deps.allowedTelegramIds.includes(user.telegramId);
}

/**
 * Loads the signed-in user from the session cookie or a device bearer token, or answers 401.
 * Users removed from the allow-list lose access.
 */
export const requireUser: MiddlewareHandler<AppEnv> = async (c, next) => {
  const deps = c.get("deps");
  const bearer = /^Bearer (\S+)$/.exec(c.req.header("authorization") ?? "")?.[1];
  if (bearer) {
    const user = await userForToken(deps.db, bearer, deps.now?.());
    if (!user || !isAllowed(user, deps)) return c.json({ error: "This device is not paired" }, 401);
    c.set("user", user);
    return next();
  }
  const token = getCookie(c, SESSION_COOKIE);
  if (!token) return c.json({ error: "Not signed in" }, 401);
  let userId: number;
  try {
    const payload = await verify(token, deps.sessionSecret, "HS256");
    userId = Number(payload.sub);
  } catch {
    return c.json({ error: "Session expired" }, 401);
  }
  const [user] = await deps.db.select().from(users).where(eq(users.id, userId));
  if (!user || !isAllowed(user, deps)) {
    endSession(c, deps);
    return c.json({ error: "Not signed in" }, 401);
  }
  c.set("user", user);
  await next();
};
