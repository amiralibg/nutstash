import type { AiProvider } from "@wisp/ai";
import { aiCache, aiUsage, type Db } from "@wisp/db";
import {
  MINUTE,
  zonedTime,
  type AiBrief,
  type AiBriefRequest,
  type AiBriefResponse,
  type AiDateResponse,
  type AiStartHereResponse,
  type AiUnavailable,
  type AiUsage,
} from "@wisp/shared";
import { and, eq, lt, sql } from "drizzle-orm";
import { createHash } from "node:crypto";
import type { Logger } from "pino";
import { briefSummary, localNow } from "./summary.js";

/** The AI brief is reused for this long unless forced. */
export const BRIEF_REUSE_MS = 30 * MINUTE;
/** Cached steps and dates are dropped after this long. */
export const CACHE_TTL_MS = 7 * 24 * 60 * MINUTE;

export interface AiUser {
  id: number;
  timezone: string;
  aiEnabled: boolean;
  aiBrief: boolean;
}

const hash = (s: string) => createHash("sha256").update(s).digest("hex").slice(0, 32);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * Every model call goes through here: the per-user switches, the daily cap, the cache and
 * error handling. Without a provider every method answers "unavailable" and the app falls
 * back to its rules.
 */
export class AiService {
  constructor(
    private readonly db: Db,
    private readonly provider: AiProvider | undefined,
    private readonly cap: number,
    private readonly logger: Logger,
    private readonly now: () => Date = () => new Date(),
  ) {}

  get available(): boolean {
    return !!this.provider;
  }

  async usage(userId: number): Promise<AiUsage> {
    const [row] = await this.db
      .select({ calls: aiUsage.calls })
      .from(aiUsage)
      .where(and(eq(aiUsage.userId, userId), eq(aiUsage.day, this.today())));
    return { used: Math.min(row?.calls ?? 0, this.cap), cap: this.cap };
  }

  async brief(user: AiUser, req: AiBriefRequest): Promise<AiBriefResponse> {
    const gate = this.gate(user, user.aiBrief);
    if (gate) return { brief: null, reason: gate };
    if (!req.force) {
      const cached = await this.cached<AiBrief>(user.id, "brief", "latest", BRIEF_REUSE_MS);
      if (cached) return { brief: cached };
    }
    const now = this.now().getTime();
    const { input, refs } = briefSummary(req, now, user.timezone);
    if (!input.blocks.length && !input.memory.length) {
      const empty: AiBrief = { says: [], notes: [], patterns: [], at: now };
      return { brief: empty };
    }
    const out = await this.call(user.id, "brief", (p) => p.brief(input));
    if (typeof out === "string") return { brief: null, reason: out };
    const brief: AiBrief = {
      says: out.says,
      patterns: out.patterns,
      notes: out.notes.flatMap((n) => {
        const target = refs.get(n.ref);
        return target ? [{ ...target, text: n.text }] : [];
      }),
      at: now,
    };
    await this.store(user.id, "brief", "latest", brief);
    return { brief };
  }

  async startHere(
    user: AiUser,
    req: { task: string; context: string[] },
  ): Promise<AiStartHereResponse> {
    const gate = this.gate(user, true);
    if (gate) return { step: null, reason: gate };
    const key = hash(`${req.task}\n${req.context.join("\n")}`);
    const cached = await this.cached<{ step: string }>(user.id, "start", key, CACHE_TTL_MS);
    if (cached) return { step: cached.step };
    const out = await this.call(user.id, "start here", (p) => p.startHere(req));
    if (typeof out === "string") return { step: null, reason: out };
    await this.store(user.id, "start", key, out);
    return { step: out.step };
  }

  /** Reads a fuzzy `@date` that chrono-node couldn't. Date-only answers land at 9:00. */
  async date(user: AiUser, text: string): Promise<AiDateResponse> {
    const gate = this.gate(user, true);
    if (gate) return { at: null, reason: gate };
    const nowStr = localNow(user.timezone, this.now().getTime());
    // The answer depends on today's date, so it's part of the key.
    const key = hash(`${user.timezone}\n${nowStr.slice(0, 10)}\n${text.toLowerCase()}`);
    const cached = await this.cached<{ at: number | null }>(user.id, "date", key, CACHE_TTL_MS);
    if (cached) return { at: cached.at };
    const out = await this.call(user.id, "date", (p) =>
      p.parseDate({ text, now: nowStr, timezone: user.timezone }),
    );
    if (typeof out === "string") return { at: null, reason: out };
    const at =
      out.date && DATE_RE.test(out.date)
        ? zonedTime(
            user.timezone,
            out.date,
            out.time && TIME_RE.test(out.time) ? out.time : "09:00",
          ).getTime()
        : null;
    await this.store(user.id, "date", key, { at });
    return { at };
  }

  /** Drops cached answers past their lifetime. */
  async purge(): Promise<number> {
    const cutoff = new Date(this.now().getTime() - CACHE_TTL_MS);
    const rows = await this.db
      .delete(aiCache)
      .where(lt(aiCache.createdAt, cutoff))
      .returning({ k: aiCache.key });
    return rows.length;
  }

  private gate(user: AiUser, feature: boolean): AiUnavailable | null {
    if (!this.provider) return "unavailable";
    if (!user.aiEnabled || !feature) return "off";
    return null;
  }

  /** Reserves one call against today's cap, runs it, and logs failures. */
  private async call<T>(
    userId: number,
    what: string,
    fn: (p: AiProvider) => Promise<T>,
  ): Promise<T | AiUnavailable> {
    if (!(await this.reserve(userId))) return "cap";
    try {
      return await fn(this.provider!);
    } catch (err) {
      this.logger.warn({ err, userId, what }, "AI call failed");
      return "error";
    }
  }

  /** Counts a call; false once today's cap is reached. Also used for transcription. */
  async reserve(userId: number): Promise<boolean> {
    if (this.cap <= 0) return false;
    const rows = await this.db
      .insert(aiUsage)
      .values({ userId, day: this.today(), calls: 1 })
      .onConflictDoUpdate({
        target: [aiUsage.userId, aiUsage.day],
        set: { calls: sql`${aiUsage.calls} + 1` },
        setWhere: sql`${aiUsage.calls} < ${this.cap}`,
      })
      .returning({ calls: aiUsage.calls });
    return rows.length > 0;
  }

  private async cached<T>(
    userId: number,
    kind: string,
    key: string,
    maxAgeMs: number,
  ): Promise<T | null> {
    const [row] = await this.db
      .select()
      .from(aiCache)
      .where(and(eq(aiCache.userId, userId), eq(aiCache.kind, kind), eq(aiCache.key, key)));
    if (!row || this.now().getTime() - row.createdAt.getTime() > maxAgeMs) return null;
    return row.value as T;
  }

  private async store(userId: number, kind: string, key: string, value: unknown): Promise<void> {
    const createdAt = this.now();
    await this.db
      .insert(aiCache)
      .values({ userId, kind, key, value, createdAt })
      .onConflictDoUpdate({
        target: [aiCache.userId, aiCache.kind, aiCache.key],
        set: { value, createdAt },
      });
  }

  private today(): string {
    return this.now().toISOString().slice(0, 10);
  }
}
