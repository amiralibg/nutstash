import { parseEnv } from "@nutstash/shared";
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

    TELEGRAM_BOT_TOKEN: z.string().regex(/^\d+:[\w-]+$/, "Expected a token from @BotFather"),
    ALLOWED_TELEGRAM_IDS: telegramIds,
    /** webhook in production, polling for local development. Defaults by NODE_ENV. */
    TELEGRAM_MODE: z.enum(["webhook", "polling"]).optional(),
    /** Public https origin of this instance, e.g. https://nutstash.example.com */
    PUBLIC_URL: z.url({ protocol: /^https$/ }).optional(),
    TELEGRAM_WEBHOOK_SECRET: z
      .string()
      .regex(/^[A-Za-z0-9_-]{32,256}$/, "Use 32+ letters, digits, _ or -")
      .optional(),
    DEFAULT_TIMEZONE: z.string().refine(isTimezone, "Not an IANA timezone").default("UTC"),
  })
  .transform((env) => ({
    ...env,
    TELEGRAM_MODE:
      env.TELEGRAM_MODE ?? (env.NODE_ENV === "production" ? "webhook" : ("polling" as const)),
  }))
  .superRefine((env, ctx) => {
    if (env.TELEGRAM_MODE !== "webhook") return;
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
