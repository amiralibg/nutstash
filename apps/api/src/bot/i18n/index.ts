import en from "./en.json" with { type: "json" };

export type MessageKey = keyof typeof en;

const locales: Record<string, Record<MessageKey, string>> = { en };

/** Escape a value for Telegram's HTML parse mode. Every interpolated value goes through this. */
export const escapeHtml = (value: string) =>
  value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/**
 * Translate a key. Values are HTML-escaped, so user text can't inject markup.
 * Falls back to English for missing languages or keys.
 */
function render(
  key: MessageKey,
  vars: Record<string, string | number>,
  language: string,
  encode: (value: string) => string,
): string {
  const template = locales[language]?.[key] ?? en[key];
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? encode(String(vars[name])) : match,
  );
}

export const t = (key: MessageKey, vars: Record<string, string | number> = {}, language = "en") =>
  render(key, vars, language, escapeHtml);

/** Same as t, without HTML escaping: for text that is stored, not sent. */
export const tPlain = (
  key: MessageKey,
  vars: Record<string, string | number> = {},
  language = "en",
) => render(key, vars, language, (value) => value);
