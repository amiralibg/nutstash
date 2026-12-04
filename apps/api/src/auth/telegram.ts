import { createHash, createHmac, timingSafeEqual } from "node:crypto";

/** Login data older than this is refused, so a leaked payload can't be replayed later. */
export const MAX_AUTH_AGE_SECONDS = 24 * 60 * 60;

export type TelegramIdentity = {
  id: number;
  firstName: string;
  username?: string;
  languageCode?: string;
};

const safeEqualHex = (a: string, b: string) => {
  const x = Buffer.from(a, "hex");
  const y = Buffer.from(b, "hex");
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
};

const dataCheckString = (fields: Array<[string, string]>) =>
  fields
    .filter(([key]) => key !== "hash")
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([key, value]) => `${key}=${value}`)
    .join("\n");

const fresh = (authDate: number, now: Date) => {
  const age = now.getTime() / 1000 - authDate;
  return Number.isFinite(authDate) && age >= -60 && age <= MAX_AUTH_AGE_SECONDS;
};

/**
 * Telegram Login Widget: hash = HMAC-SHA256(data_check_string, key = SHA256(bot_token)).
 * https://core.telegram.org/widgets/login#checking-authorization
 */
export function verifyLoginWidget(
  payload: Record<string, string | number>,
  botToken: string,
  now = new Date(),
): TelegramIdentity | undefined {
  const hash = String(payload.hash ?? "");
  const fields = Object.entries(payload).map(([k, v]) => [k, String(v)] as [string, string]);
  const secret = createHash("sha256").update(botToken).digest();
  const expected = createHmac("sha256", secret).update(dataCheckString(fields)).digest("hex");
  if (!safeEqualHex(hash, expected) || !fresh(Number(payload.auth_date), now)) return undefined;
  return {
    id: Number(payload.id),
    firstName: String(payload.first_name ?? ""),
    ...(payload.username && { username: String(payload.username) }),
  };
}

/**
 * Mini App initData: hash = HMAC-SHA256(data_check_string, key = HMAC-SHA256(bot_token, "WebAppData")).
 * https://core.telegram.org/bots/webapps#validating-data-received-via-the-mini-app
 */
export function verifyInitData(
  initData: string,
  botToken: string,
  now = new Date(),
): TelegramIdentity | undefined {
  const params = new URLSearchParams(initData);
  const hash = params.get("hash") ?? "";
  const secret = createHmac("sha256", "WebAppData").update(botToken).digest();
  const expected = createHmac("sha256", secret)
    .update(dataCheckString([...params.entries()]))
    .digest("hex");
  if (!safeEqualHex(hash, expected) || !fresh(Number(params.get("auth_date")), now))
    return undefined;
  try {
    const user = JSON.parse(params.get("user") ?? "") as {
      id: number;
      first_name: string;
      username?: string;
      language_code?: string;
    };
    if (!Number.isInteger(user.id)) return undefined;
    return {
      id: user.id,
      firstName: user.first_name,
      ...(user.username && { username: user.username }),
      ...(user.language_code && { languageCode: user.language_code }),
    };
  } catch {
    return undefined;
  }
}
