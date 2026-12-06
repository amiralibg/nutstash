import { timingSafeEqual } from "node:crypto";
import { webhookCallback, type Bot } from "grammy";
import { Hono } from "hono";
import { secureHeaders } from "hono/secure-headers";
import type { BotContext } from "./bot/context.js";
import { authRoutes } from "./http/auth.js";
import { blobRoutes } from "./http/blobs.js";
import { canvasRoutes } from "./http/canvas.js";
import { deviceRoutes } from "./http/devices.js";
import { inboxRoutes } from "./http/inbox.js";
import { meRoutes } from "./http/me.js";
import { projectRoutes } from "./http/projects.js";
import { settingsRoutes } from "./http/settings.js";
import { taskRoutes } from "./http/tasks.js";
import { todayRoutes } from "./http/today.js";
import type { AppEnv, WebDeps } from "./http/types.js";

type AppOptions = {
  /** Present in webhook mode: Telegram updates arrive over HTTP. */
  telegram?: { bot: Bot<BotContext>; webhookSecret: string };
  /** The web panel / Mini App API. */
  web?: WebDeps;
};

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
    api.use(secureHeaders());
    api.use(async (c, next) => {
      c.set("deps", deps);
      await next();
    });
    api.route("/", authRoutes);
    // Before meRoutes: its catch-all requireUser would guard /devices/pair too.
    api.route("/", deviceRoutes);
    api.route("/", meRoutes);
    api.route("/", taskRoutes);
    api.route("/", inboxRoutes);
    api.route("/", todayRoutes);
    api.route("/", projectRoutes);
    api.route("/", settingsRoutes);
    api.route("/", canvasRoutes);
    api.route("/", blobRoutes);
    api.onError((err, c) => {
      deps.logger.error({ err, path: c.req.path }, "api request failed");
      return c.json({ error: "Something went wrong on our side. Try again in a moment." }, 500);
    });
    app.route("/api", api);
  }

  app.notFound((c) => c.json({ error: "Not found" }, 404));

  return app;
}
