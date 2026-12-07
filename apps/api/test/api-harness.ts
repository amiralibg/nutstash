import { createHash, createHmac } from "node:crypto";
import { createDb } from "@wisp/db";
import pino from "pino";
import { inject } from "vitest";
import type { AiProvider } from "@wisp/ai";
import { AiService } from "../src/ai/service.js";
import { createApp } from "../src/app.js";
import { CanvasService } from "../src/canvas/service.js";

export const TOKEN = "123456:TEST-token";

/** The web API on the shared test database, plus helpers to sign in and call it. */
export function createTestApi(
  allowed: number[],
  now = new Date("2026-12-04T10:00:00Z"),
  opts: {
    canvas?: boolean;
    owner?: { email: string; passwordHash: string };
    blobsDir?: string;
    ai?: AiProvider;
    aiCap?: number;
  } = {},
) {
  const { db, pool } = createDb(inject("databaseUrl"));
  const canvas = opts.canvas ? new CanvasService(db, pino({ level: "silent" })) : undefined;
  const logger = pino({ level: "silent" });
  const aiService = new AiService(db, opts.ai, opts.aiCap ?? 200, logger, () => now);
  const app = createApp({
    web: {
      db,
      logger: pino({ level: "silent" }),
      botToken: TOKEN,
      botUsername: "b",
      allowedTelegramIds: allowed,
      defaultTimezone: "UTC",
      sessionSecret: "x".repeat(32),
      secureCookies: false,
      devLogin: false,
      aiProvider: opts.ai?.label ?? null,
      ai: opts.ai,
      aiService,
      now: () => now,
      canvas,
      owner: opts.owner ?? null,
      blobsDir: opts.blobsDir,
    },
  });

  async function login(id: number) {
    const fields: Record<string, string | number> = {
      id,
      first_name: "Sam",
      auth_date: Math.floor(now.getTime() / 1000),
    };
    const dcs = Object.keys(fields)
      .sort()
      .map((k) => `${k}=${fields[k]}`)
      .join("\n");
    const hash = createHmac("sha256", createHash("sha256").update(TOKEN).digest())
      .update(dcs)
      .digest("hex");
    const res = await app.request("/api/auth/widget", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ ...fields, hash }),
    });
    return res.headers.get("set-cookie")!.split(";")[0]!;
  }

  // eslint-disable-next-line @typescript-eslint/no-explicit-any -- loose JSON in tests
  async function call<T = any>(cookie: string, method: string, path: string, body?: unknown) {
    const res = await app.request(`/api${path}`, {
      method,
      headers: { cookie, ...(body !== undefined && { "content-type": "application/json" }) },
      ...(body !== undefined && { body: JSON.stringify(body) }),
    });
    return { status: res.status, headers: res.headers, body: (await res.json()) as T };
  }

  return {
    db,
    app,
    login,
    call,
    close: () => {
      canvas?.close();
      return pool.end();
    },
  };
}
