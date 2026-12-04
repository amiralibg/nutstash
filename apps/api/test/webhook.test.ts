import { afterAll, describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { createBot } from "../src/bot/bot.js";
import { createDb } from "@nutstash/db";
import pino from "pino";
import { inject } from "vitest";

const SECRET = "s".repeat(40);
const { db, pool } = createDb(inject("databaseUrl"));
afterAll(() => pool.end());

const bot = createBot(
  "1:test",
  { db, logger: pino({ level: "silent" }), allowedTelegramIds: [], defaultTimezone: "UTC" },
  { botInfo: { id: 1, is_bot: true, first_name: "x", username: "x_bot" } as never },
);
bot.api.config.use(async () => ({ ok: true, result: true }) as never);
const app = createApp({ telegram: { bot, webhookSecret: SECRET } });

const post = (path: string, headers: Record<string, string> = {}) =>
  app.request(path, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ update_id: 1 }),
  });

describe("telegram webhook", () => {
  it("rejects a wrong path secret", async () => {
    const res = await post(`/api/telegram/webhook/${"x".repeat(40)}`, {
      "x-telegram-bot-api-secret-token": SECRET,
    });
    expect(res.status).toBe(404);
  });

  it("rejects a missing secret header", async () => {
    const res = await post(`/api/telegram/webhook/${SECRET}`);
    expect(res.status).toBe(401);
  });

  it("accepts an update with both secrets", async () => {
    const res = await post(`/api/telegram/webhook/${SECRET}`, {
      "x-telegram-bot-api-secret-token": SECRET,
    });
    expect(res.status).toBe(200);
  });
});
