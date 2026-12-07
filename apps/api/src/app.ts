import { timingSafeEqual } from "node:crypto";
import { webhookCallback, type Bot } from "grammy";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { secureHeaders } from "hono/secure-headers";
import type { BotContext } from "./bot/context.js";
import { aiRoutes } from "./http/ai.js";
import { authRoutes } from "./http/auth.js";
import { blobRoutes } from "./http/blobs.js";
import { canvasRoutes } from "./http/canvas.js";
import { captureRoutes } from "./http/capture.js";
import { deviceRoutes } from "./http/devices.js";
import { meRoutes } from "./http/me.js";
import { notificationRoutes } from "./http/notifications.js";
import { settingsRoutes } from "./http/settings.js";
import type { AppEnv, WebDeps } from "./http/types.js";

type AppOptions = {
  /** Present in webhook mode: Telegram updates arrive over HTTP. */
  telegram?: { bot: Bot<BotContext>; webhookSecret: string };
  /** The web panel / Mini App API. */
  web?: WebDeps;
};

/**
 * Origins of the desktop app's webview (macOS/Linux, then Windows). It sends a device token,
 * never cookies, so CORS here needs no credentials.
 */
export const DESKTOP_ORIGINS = [
  "tauri://localhost",
  "http://tauri.localhost",
  "https://tauri.localhost",
];

const sameSecret = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export function createApp(options: AppOptions = {}) {
  const app = new Hono<AppEnv>();

  // Root path for container healthchecks, /api path for checks through the proxy.
  const health = { status: "ok" } as const;
  app.get("/health", (c) => c.json(health));
  app.get("/api/health", (c) => c.json(health));

  if (options.telegram) {
    const { bot, webhookSecret } = options.telegram;
    // grammY also checks the X-Telegram-Bot-Api-Secret-Token header against the same secret.
    const handleUpdate = webhookCallback(bot, "hono", { secretToken: webhookSecret });
    app.post("/api/telegram/webhook/:secret", (c) => {
      if (!sameSecret(c.req.param("secret"), webhookSecret))
        return c.json({ error: "Not found" }, 404);
      return handleUpdate(c);
    });
  }

  if (options.web) {
    const deps = options.web;
    const api = new Hono<AppEnv>();
    // First, so preflights are answered before any route asks for a session.
    api.use(
      cors({
        origin: (origin) => (DESKTOP_ORIGINS.includes(origin) ? origin : null),
        allowHeaders: ["authorization", "content-type", "x-client-id"],
        allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
        exposeHeaders: ["content-disposition"],
        maxAge: 600,
      }),
    );
    api.use(secureHeaders());
    api.use(async (c, next) => {
      c.set("deps", deps);
      await next();
    });
    api.route("/", authRoutes);
    // Before meRoutes: its catch-all requireUser would guard /devices/pair too.
    api.route("/", deviceRoutes);
    api.route("/", meRoutes);
    api.route("/", settingsRoutes);
    api.route("/", canvasRoutes);
    api.route("/", blobRoutes);
    api.route("/", aiRoutes);
    api.route("/", captureRoutes);
    api.route("/", notificationRoutes);
    api.onError((err, c) => {
      deps.logger.error({ err, path: c.req.path }, "api request failed");
      return c.json({ error: "Something went wrong on our side. Try again in a moment." }, 500);
    });
    app.route("/api", api);
  }

  app.notFound((c) => c.json({ error: "Not found" }, 404));

  return app;
}
