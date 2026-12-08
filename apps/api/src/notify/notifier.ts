import {
  notificationPrefs,
  notificationsSent,
  pushSubscriptions,
  reminders,
  users,
  type Db,
} from "@wisp/db";
import { HOUR } from "@wisp/shared";
import { and, eq, gt, gte, inArray, lt, lte, or } from "drizzle-orm";
import { InlineKeyboard } from "grammy";
import type { Logger } from "pino";
import { t } from "../bot/i18n/index.js";
import { inQuietHours } from "./quiet.js";
import type { Outgoing, PushSender, TelegramSender } from "./senders.js";

/** Reminders older than this are not sent at all (a server that was down, quiet hours). */
export const LOOKBACK_MS = 12 * HOUR;
/** Sent-notification rows are kept this long, then purged. */
export const SENT_TTL_MS = 30 * 24 * HOUR;

export type Channel = "push" | "telegram";

export interface NotifierDeps {
  db: Db;
  logger: Logger;
  push?: PushSender | undefined;
  telegram?: TelegramSender | undefined;
  /** https origin, for "Open the canvas" and the push click target. */
  publicUrl?: string | undefined;
  now?: () => Date;
}

/** Cuts a label to fit a notification. */
const short = (s: string, n = 120) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/**
 * Sends due reminders (Now items and timer ends) by web push and/or Telegram, as each user
 * chose. Runs every minute in the worker. Quiet hours hold reminders back until they end;
 * a claim row per reminder and channel means none goes out twice on the same channel.
 */
export class Notifier {
  constructor(private readonly deps: NotifierDeps) {}

  private get now(): Date {
    return this.deps.now?.() ?? new Date();
  }

  /** One pass. Returns how many notifications went out. */
  async tick(): Promise<number> {
    const { db } = this.deps;
    const now = this.now;
    const rows = await db
      .select({
        reminder: reminders,
        user: {
          id: users.id,
          telegramId: users.telegramId,
          timezone: users.timezone,
          quietStart: users.quietStart,
          quietEnd: users.quietEnd,
        },
        prefs: notificationPrefs,
      })
      .from(reminders)
      .innerJoin(users, eq(users.id, reminders.userId))
      .innerJoin(notificationPrefs, eq(notificationPrefs.userId, reminders.userId))
      .where(
        and(
          lte(reminders.dueAt, now),
          gt(reminders.dueAt, new Date(now.getTime() - LOOKBACK_MS)),
          gte(reminders.dueAt, notificationPrefs.since),
          or(eq(notificationPrefs.push, true), eq(notificationPrefs.telegram, true)),
        ),
      );

    let sent = 0;
    for (const { reminder: r, user, prefs } of rows) {
      if (inQuietHours(user.timezone, now.getTime(), user.quietStart, user.quietEnd)) continue;
      const channels: Channel[] = [];
      if (prefs.push && this.deps.push) channels.push("push");
      if (prefs.telegram && this.deps.telegram && user.telegramId) channels.push("telegram");
      for (const channel of channels) {
        const [claim] = await db
          .insert(notificationsSent)
          .values({
            userId: user.id,
            itemId: r.itemId,
            lineId: r.lineId,
            dueAt: r.dueAt,
            channel,
          })
          .onConflictDoNothing()
          .returning({ id: notificationsSent.id });
        if (!claim) continue; // already sent on this channel
        const out: Outgoing = {
          sentId: claim.id,
          itemId: r.itemId,
          label: r.label,
          isTask: r.isTask,
          kind: r.kind === "timer" ? "timer" : "line",
        };
        try {
          const ok =
            channel === "push"
              ? await this.sendPush(user.id, out)
              : await this.sendTelegram(user.telegramId!, out);
          if (ok) sent++;
          // Nowhere to deliver (no push endpoints left): free the claim for a later one.
          else await db.delete(notificationsSent).where(eq(notificationsSent.id, claim.id));
        } catch (err) {
          // Let the next tick try again: release the claim.
          await db.delete(notificationsSent).where(eq(notificationsSent.id, claim.id));
          this.deps.logger.warn({ err, channel, userId: user.id }, "reminder not sent");
        }
      }
    }
    return sent;
  }

  /** Drops sent-notification rows past their lifetime. */
  async purge(): Promise<void> {
    await this.deps.db
      .delete(notificationsSent)
      .where(lt(notificationsSent.sentAt, new Date(this.now.getTime() - SENT_TTL_MS)));
  }

  private async sendPush(userId: number, out: Outgoing): Promise<boolean> {
    const push = this.deps.push!;
    const subs = await this.deps.db
      .select()
      .from(pushSubscriptions)
      .where(eq(pushSubscriptions.userId, userId));
    if (!subs.length) return false;
    const payload = JSON.stringify({
      title: out.kind === "timer" ? "Time's up" : "Due now",
      body: short(out.label),
      tag: `wisp:${out.itemId}`,
      url: `/?item=${encodeURIComponent(out.itemId)}`,
    });
    let delivered = 0;
    const gone: number[] = [];
    let lastError: unknown = null;
    for (const s of subs) {
      try {
        if ((await push.send(s, payload)) === "gone") gone.push(s.id);
        else delivered++;
      } catch (err) {
        lastError = err;
      }
    }
    if (gone.length)
      await this.deps.db.delete(pushSubscriptions).where(inArray(pushSubscriptions.id, gone));
    // Nothing got through but some endpoints only failed for now: retry next tick.
    if (!delivered && lastError) throw lastError;
    return delivered > 0;
  }

  private async sendTelegram(chatId: number, out: Outgoing): Promise<boolean> {
    const kb = new InlineKeyboard();
    if (out.kind === "line") {
      if (out.isTask) kb.text(t("notify.btn.done"), `wrd:${out.sentId}`);
      kb.text(t("notify.btn.later"), `wrs:${out.sentId}`);
    }
    if (this.deps.publicUrl) {
      kb.row().url(
        t("canvas.open"),
        `${this.deps.publicUrl.replace(/\/$/, "")}/?item=${encodeURIComponent(out.itemId)}`,
      );
    }
    const text = t(out.kind === "timer" ? "notify.timer" : "notify.due", {
      label: short(out.label),
    });
    await this.deps.telegram!.send(chatId, text, kb);
    return true;
  }
}
