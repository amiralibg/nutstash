import { timingSafeEqual } from "node:crypto";
import { webhookCallback, type Bot } from "grammy";
import { Hono } from "hono";
import type { BotContext } from "./bot/context.js";

type AppOptions = {
  /** Present in webhook mode: Telegram updates arrive over HTTP. */
  telegram?: { bot: Bot<BotContext>; webhookSecret: string };
};

const sameSecret = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
};

export function createApp(options: AppOptions = {}) {
  const app = new Hono();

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

  app.notFound((c) => c.json({ error: "Not found" }, 404));

  return app;
}
