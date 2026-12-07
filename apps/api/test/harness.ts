import type { AiProvider, Transcriber } from "@wisp/ai";
import { createDb } from "@wisp/db";
import type { BotConfig } from "grammy";
import type { Update } from "grammy/types";
import pino from "pino";
import { inject } from "vitest";
import { createBot } from "../src/bot/bot.js";
import { CanvasService } from "../src/canvas/service.js";
import type { BotContext } from "../src/bot/context.js";
import type { JobQueue } from "../src/jobs/queue.js";

export type ApiCall = { method: string; payload: Record<string, unknown> };

const BOT_INFO = {
  id: 42,
  is_bot: true,
  first_name: "Wisp",
  username: "wisp_test_bot",
  can_join_groups: false,
  can_read_all_group_messages: false,
  supports_inline_queries: false,
  can_connect_to_business: false,
  has_main_web_app: false,
  has_topics_enabled: false,
} as NonNullable<BotConfig<BotContext>["botInfo"]>;

let updateId = 1;
let messageId = 1000;

/**
 * A bot wired to a real database but a fake Telegram API: every API call is
 * recorded instead of sent, and answered with a plausible result.
 */
export function createTestBot(
  options: {
    allowed?: number[];
    now?: () => Date;
    jobs?: JobQueue;
    ai?: AiProvider;
    canvas?: boolean;
    transcriber?: Transcriber;
    blobsDir?: string;
  } = {},
) {
  const { db, pool } = createDb(inject("databaseUrl"));
  const canvas = options.canvas ? new CanvasService(db, pino({ level: "silent" })) : undefined;
  const calls: ApiCall[] = [];
  const bot = createBot(
    "1:test",
    {
      db,
      logger: pino({ level: "silent" }),
      allowedTelegramIds: options.allowed ?? [],
      defaultTimezone: "UTC",
      ...(options.now && { now: options.now }),
      ...(options.jobs && { jobs: options.jobs }),
      ...(options.ai && { ai: options.ai }),
      ...(canvas && { canvas, publicUrl: "https://wisp.example.com" }),
      ...(options.transcriber && { transcriber: options.transcriber }),
      ...(options.blobsDir && { blobsDir: options.blobsDir }),
    },
    { botInfo: BOT_INFO },
  );

  bot.api.config.use(async (_prev, method, payload) => {
    calls.push({ method, payload: payload as Record<string, unknown> });
    const result =
      method === "sendMessage"
        ? { message_id: messageId++, date: 0, chat: { id: 0, type: "private" }, text: "" }
        : method === "getFile"
          ? { file_id: "f", file_unique_id: "u", file_path: "voice/file_1.oga" }
          : true;
    return { ok: true, result } as never;
  });

  const from = (id: number) => ({ id, is_bot: false, first_name: "Sam" });
  const chat = (id: number) => ({ id, type: "private" as const, first_name: "Sam" });

  return {
    db,
    calls,
    canvas,
    close: () => {
      canvas?.close();
      return pool.end();
    },
    lastCall: (method: string) => calls.filter((c) => c.method === method).at(-1),
    clear: () => calls.splice(0),

    sendText: (userId: number, text: string) =>
      bot.handleUpdate({
        update_id: updateId++,
        message: {
          message_id: messageId++,
          date: Math.floor(Date.now() / 1000),
          chat: chat(userId),
          from: from(userId),
          text,
          ...(text.startsWith("/") && {
            entities: [{ type: "bot_command", offset: 0, length: text.split(" ")[0]!.length }],
          }),
        },
      } as Update),

    /** Send any message shape, e.g. a forward or a photo with a caption. */
    sendMessage: (userId: number, fields: Record<string, unknown>) =>
      bot.handleUpdate({
        update_id: updateId++,
        message: {
          message_id: messageId++,
          date: Math.floor(Date.now() / 1000),
          chat: chat(userId),
          from: from(userId),
          ...fields,
        },
      } as Update),

    press: (userId: number, data: string, onMessageId = 1) =>
      bot.handleUpdate({
        update_id: updateId++,
        callback_query: {
          id: String(updateId),
          from: from(userId),
          chat_instance: "x",
          data,
          message: { message_id: onMessageId, date: 0, chat: chat(userId), text: "" },
        },
      } as Update),
  };
}
