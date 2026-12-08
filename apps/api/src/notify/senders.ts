import { Api, type InlineKeyboard } from "grammy";
import webpush from "web-push";

/** A reminder as it goes out. */
export interface Outgoing {
  /** notifications_sent row: Telegram buttons carry it. */
  sentId: number;
  itemId: string;
  label: string;
  isTask: boolean;
  kind: "line" | "timer";
}

export interface PushTarget {
  endpoint: string;
  p256dh: string;
  auth: string;
}

export interface PushSender {
  /** Resolves "gone" when the browser dropped the subscription (404/410). */
  send(target: PushTarget, payload: string): Promise<"ok" | "gone">;
}

export interface TelegramSender {
  send(chatId: number, html: string, keyboard: InlineKeyboard): Promise<void>;
}

/** Web push with VAPID keys. */
export function webPushSender(vapid: {
  publicKey: string;
  privateKey: string;
  subject: string;
}): PushSender {
  webpush.setVapidDetails(vapid.subject, vapid.publicKey, vapid.privateKey);
  return {
    async send(target, payload) {
      try {
        await webpush.sendNotification(
          { endpoint: target.endpoint, keys: { p256dh: target.p256dh, auth: target.auth } },
          payload,
          { TTL: 3600, urgency: "high" },
        );
        return "ok";
      } catch (err) {
        const status = (err as { statusCode?: number }).statusCode;
        if (status === 404 || status === 410) return "gone";
        throw err;
      }
    },
  };
}

/** Messages through the Bot API, without running the bot itself (the worker has no bot). */
export function telegramSender(token: string): TelegramSender {
  const api = new Api(token);
  return {
    async send(chatId, html, keyboard) {
      await api.sendMessage(chatId, html, { parse_mode: "HTML", reply_markup: keyboard });
    },
  };
}
