import { EnvError } from "@wisp/shared";
import { describe, expect, it } from "vitest";
import { aiConfig, loadEnv } from "./env.js";

const base = {
  DATABASE_URL: "postgres://u:p@postgres:5432/db",
  TELEGRAM_BOT_TOKEN: "123456:ABC-def_ghi",
  ALLOWED_TELEGRAM_IDS: "111, 222",
  NODE_ENV: "development",
  SESSION_SECRET: "s".repeat(32),
};

const webhook = {
  ...base,
  NODE_ENV: "production",
  PUBLIC_URL: "https://ns.example.com",
  TELEGRAM_WEBHOOK_SECRET: "a".repeat(32),
};

describe("api env", () => {
  it("parses a valid development config", () => {
    const env = loadEnv(base);
    expect(env.ALLOWED_TELEGRAM_IDS).toEqual([111, 222]);
    expect(env.TELEGRAM_MODE).toBe("polling");
    expect(env.DEFAULT_TIMEZONE).toBe("UTC");
  });

  it("requires a postgres DATABASE_URL", () => {
    expect(() => loadEnv({ ...base, DATABASE_URL: "mysql://x@y/z" })).toThrow(/DATABASE_URL/);
  });

  it("refuses to start without allowed Telegram IDs", () => {
    expect(() => loadEnv({ ...base, ALLOWED_TELEGRAM_IDS: "" })).toThrow(/ALLOWED_TELEGRAM_IDS/);
    expect(() => loadEnv({ ...base, ALLOWED_TELEGRAM_IDS: "abc" })).toThrow(EnvError);
  });

  it("requires PUBLIC_URL and a webhook secret in production", () => {
    const { PUBLIC_URL: _url, TELEGRAM_WEBHOOK_SECRET: _secret, ...bare } = webhook;
    expect(() => loadEnv(bare)).toThrow(/PUBLIC_URL[\s\S]*TELEGRAM_WEBHOOK_SECRET/);
    expect(loadEnv(webhook).TELEGRAM_MODE).toBe("webhook");
  });

  it("defaults to no AI and validates provider settings", () => {
    expect(aiConfig(loadEnv(base))).toEqual({ provider: "none" });
    expect(() => loadEnv({ ...base, AI_PROVIDER: "anthropic" })).toThrow(/ANTHROPIC_API_KEY/);
    expect(() => loadEnv({ ...base, AI_PROVIDER: "openai" })).toThrow(/AI_MODEL_SMART/);
    expect(
      aiConfig(loadEnv({ ...base, AI_PROVIDER: "anthropic", ANTHROPIC_API_KEY: "k" })),
    ).toEqual({
      provider: "anthropic",
      apiKey: "k",
      models: { smart: "claude-sonnet-5-5", fast: "claude-haiku-5-5" },
    });
    expect(
      aiConfig(loadEnv({ ...base, AI_PROVIDER: "openai", AI_MODEL_SMART: "qwen3:14b" })),
    ).toMatchObject({ models: { smart: "qwen3:14b", fast: "qwen3:14b" } });
    expect(loadEnv(base).AI_DAILY_CAP).toBe(200);
  });

  it("runs without Telegram when the owner can sign in by email", () => {
    const owner = {
      DATABASE_URL: base.DATABASE_URL,
      SESSION_SECRET: base.SESSION_SECRET,
      NODE_ENV: "production",
      OWNER_EMAIL: "Me@Example.com",
      OWNER_PASSWORD_HASH: "$argon2id$v=19$m=19456,t=2,p=1$abc$def",
    };
    const env = loadEnv(owner);
    expect(env.OWNER_EMAIL).toBe("me@example.com");
    expect(env.TELEGRAM_BOT_TOKEN).toBeUndefined();
    expect(env.ALLOWED_TELEGRAM_IDS).toEqual([]);
    expect(env.BLOBS_DIR).toBe("/data/blobs");
    expect(() => loadEnv({ ...owner, OWNER_PASSWORD_HASH: undefined })).toThrow(
      /OWNER_PASSWORD_HASH/,
    );
    expect(() =>
      loadEnv({ DATABASE_URL: base.DATABASE_URL, SESSION_SECRET: base.SESSION_SECRET }),
    ).toThrow(/OWNER_EMAIL/);
  });

  it("rejects an unknown timezone", () => {
    expect(() => loadEnv({ ...base, DEFAULT_TIMEZONE: "Mars/Olympus" })).toThrow(
      /DEFAULT_TIMEZONE/,
    );
  });
});
