import type { AiConfig } from "@wisp/ai";
import { parseEnv } from "@wisp/shared";
import { z } from "zod";

const isTimezone = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

const telegramIds = z
  .string()
  .transform((raw) =>
    raw
      .split(",")
      .map((s) => s.trim())
      .filter(Boolean),
  )
  .pipe(
    z
      .array(z.string().regex(/^\d+$/, "Telegram user IDs are numbers").transform(Number))
      .min(1, "List at least one Telegram user ID, comma-separated"),
  );

export const envSchema = z
  .object({
    NODE_ENV: z.enum(["development", "test", "production"]).default("production"),
    PORT: z.coerce.number().int().min(1).max(65535).default(8000),
    LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace"]).default("info"),
    DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),

    /** Optional: the bot and Telegram login are on when set. */
    TELEGRAM_BOT_TOKEN: z
      .string()
      .regex(/^\d+:[\w-]+$/, "Expected a token from @BotFather")
      .optional(),
    /** Required with TELEGRAM_BOT_TOKEN. */
    ALLOWED_TELEGRAM_IDS: telegramIds.optional(),
    /** Owner sign-in with email and password. */
    OWNER_EMAIL: z
      .email()
      .transform((e) => e.toLowerCase())
      .optional(),
    /** argon2id hash: docker compose run --rm api node dist/hash-password.mjs */
    OWNER_PASSWORD_HASH: z
      .string()
      .startsWith("$argon2id$", "Expected an argon2id hash from hash-password")
      .optional(),
    /** Where image bytes are stored. A volume in Compose. */
    BLOBS_DIR: z.string().optional(),
    /** webhook in production, polling for local development. Defaults by NODE_ENV. */
    TELEGRAM_MODE: z.enum(["webhook", "polling"]).optional(),
    /** Public https origin of this instance, e.g. https://wisp.example.com */
    PUBLIC_URL: z.url({ protocol: /^https$/ }).optional(),
    TELEGRAM_WEBHOOK_SECRET: z
      .string()
      .regex(/^[A-Za-z0-9_-]{32,256}$/, "Use 32+ letters, digits, _ or -")
      .optional(),
    DEFAULT_TIMEZONE: z.string().refine(isTimezone, "Not an IANA timezone").default("UTC"),
    /** Signs web sessions. Generate with: openssl rand -hex 32 */
    SESSION_SECRET: z.string().min(32, "Use at least 32 characters: openssl rand -hex 32"),

    /** none (default) | anthropic | openai (any OpenAI-compatible server). */
    AI_PROVIDER: z.enum(["none", "anthropic", "openai"]).default("none"),
    /** Brief lines, notes beside items, patterns. */
    AI_MODEL_SMART: z.string().optional(),
    /** "Start here" steps and fuzzy dates. */
    AI_MODEL_FAST: z.string().optional(),
    /** v0.1 name: used for both slots when they aren't set. */
    AI_MODEL: z.string().optional(),
    /** Model calls per user per day. */
    AI_DAILY_CAP: z.coerce.number().int().min(0).default(200),
    ANTHROPIC_API_KEY: z.string().optional(),
    OPENAI_BASE_URL: z.url().default("https://api.openai.com/v1"),
    OPENAI_API_KEY: z.string().optional(),
    /** Web push for reminders. Generate a pair with: npx web-push generate-vapid-keys */
    VAPID_PUBLIC_KEY: z.string().optional(),
    VAPID_PRIVATE_KEY: z.string().optional(),
    /** A mailto: or https: contact for push services. Defaults to PUBLIC_URL. */
    VAPID_SUBJECT: z.string().optional(),
    /** Turns on voice transcription, e.g. whisper-1. Off when unset. */
    WHISPER_MODEL: z.string().optional(),
    /** Defaults to OPENAI_BASE_URL. */
    WHISPER_BASE_URL: z.url().optional(),
    /** Defaults to OPENAI_API_KEY. */
    WHISPER_API_KEY: z.string().optional(),
  })
  .transform((env) => ({
    ...env,
    ALLOWED_TELEGRAM_IDS: env.ALLOWED_TELEGRAM_IDS ?? [],
    BLOBS_DIR: env.BLOBS_DIR ?? (env.NODE_ENV === "production" ? "/data/blobs" : ".data/blobs"),
    TELEGRAM_MODE:
      env.TELEGRAM_MODE ?? (env.NODE_ENV === "production" ? "webhook" : ("polling" as const)),
  }))
  .superRefine((env, ctx) => {
    if (!env.TELEGRAM_BOT_TOKEN && !env.OWNER_EMAIL)
      ctx.addIssue({
        code: "custom",
        path: ["OWNER_EMAIL"],
        message:
          "Set OWNER_EMAIL and OWNER_PASSWORD_HASH, or TELEGRAM_BOT_TOKEN, so someone can sign in",
      });
    if (env.OWNER_EMAIL && !env.OWNER_PASSWORD_HASH)
      ctx.addIssue({
        code: "custom",
        path: ["OWNER_PASSWORD_HASH"],
        message: "Required with OWNER_EMAIL. Generate it with hash-password",
      });
    if (env.TELEGRAM_BOT_TOKEN && !env.ALLOWED_TELEGRAM_IDS.length)
      ctx.addIssue({
        code: "custom",
        path: ["ALLOWED_TELEGRAM_IDS"],
        message: "List at least one Telegram user ID, comma-separated",
      });
    if (env.AI_PROVIDER === "anthropic" && !env.ANTHROPIC_API_KEY)
      ctx.addIssue({
        code: "custom",
        path: ["ANTHROPIC_API_KEY"],
        message: "Required when AI_PROVIDER=anthropic",
      });
    if (env.AI_PROVIDER === "openai" && !env.AI_MODEL_SMART && !env.AI_MODEL)
      ctx.addIssue({
        code: "custom",
        path: ["AI_MODEL_SMART"],
        message: "Required when AI_PROVIDER=openai, e.g. gpt-5 or qwen3:14b",
      });
    if (!env.TELEGRAM_BOT_TOKEN || env.TELEGRAM_MODE !== "webhook") return;
    if (!env.PUBLIC_URL)
      ctx.addIssue({ code: "custom", path: ["PUBLIC_URL"], message: "Required in webhook mode" });
    if (!env.TELEGRAM_WEBHOOK_SECRET)
      ctx.addIssue({
        code: "custom",
        path: ["TELEGRAM_WEBHOOK_SECRET"],
        message: "Required in webhook mode. Generate with: openssl rand -hex 32",
      });
  });

export type Env = z.infer<typeof envSchema>;

export const loadEnv = (source: Record<string, string | undefined> = process.env): Env =>
  parseEnv(envSchema, source);

/** VAPID keys for web push, or null when push is off on this server. */
export function vapidConfig(
  env: Env,
): { publicKey: string; privateKey: string; subject: string } | null {
  const subject = env.VAPID_SUBJECT ?? env.PUBLIC_URL;
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY || !subject) return null;
  return { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject };
}

/** Voice transcription settings, or null when WHISPER_MODEL is unset. */
export function whisperConfig(
  env: Env,
): { baseUrl: string; apiKey: string | undefined; model: string } | null {
  if (!env.WHISPER_MODEL) return null;
  return {
    baseUrl: env.WHISPER_BASE_URL ?? env.OPENAI_BASE_URL,
    apiKey: env.WHISPER_API_KEY ?? env.OPENAI_API_KEY,
    model: env.WHISPER_MODEL,
  };
}

/** Default models on the Anthropic API. */
export const DEFAULT_ANTHROPIC_MODELS = { smart: "claude-sonnet-5-5", fast: "claude-haiku-5-5" };

export function aiConfig(env: Env): AiConfig {
  switch (env.AI_PROVIDER) {
    case "none":
      return { provider: "none" };
    case "anthropic": {
      const d = DEFAULT_ANTHROPIC_MODELS;
      return {
        provider: "anthropic",
        apiKey: env.ANTHROPIC_API_KEY!,
        models: {
          smart: env.AI_MODEL_SMART ?? env.AI_MODEL ?? d.smart,
          fast: env.AI_MODEL_FAST ?? env.AI_MODEL ?? d.fast,
        },
      };
    }
    case "openai": {
      const smart = (env.AI_MODEL_SMART ?? env.AI_MODEL)!;
      return {
        provider: "openai",
        baseUrl: env.OPENAI_BASE_URL,
        apiKey: env.OPENAI_API_KEY,
        models: { smart, fast: env.AI_MODEL_FAST ?? env.AI_MODEL ?? smart },
      };
    }
  }
}
