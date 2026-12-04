import { telegram, type TelegramWebApp } from "./telegram.js";

/** Telegram theme param → our neutral tokens. The amber accent stays ours. */
const FROM_TELEGRAM: Record<string, string> = {
  bg_color: "--canvas",
  secondary_bg_color: "--surface",
  text_color: "--ink",
  hint_color: "--ink-3",
  subtitle_text_color: "--ink-2",
};

/** Hex colour plus alpha, for hairlines and tints derived from Telegram's text colour. */
export function withAlpha(hex: string, alpha: number): string | undefined {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return undefined;
  const n = parseInt(m[1]!, 16);
  return `rgb(${(n >> 16) & 255} ${(n >> 8) & 255} ${n & 255} / ${alpha})`;
}

/** CSS custom properties to apply for a Telegram theme. Pure, so it can be tested. */
export function telegramThemeVars(
  params: Record<string, string | undefined>,
): Record<string, string> {
  const vars: Record<string, string> = {};
  for (const [param, token] of Object.entries(FROM_TELEGRAM)) {
    const value = params[param];
    if (value) vars[token] = value;
  }
  if (params.text_color) {
    const line = withAlpha(params.text_color, 0.1);
    const tint = withAlpha(params.text_color, 0.05);
    if (line) vars["--line"] = line;
    if (tint) vars["--tint"] = tint;
  }
  return vars;
}

function paintTelegram(tg: TelegramWebApp) {
  const root = document.documentElement;
  root.dataset.theme = tg.colorScheme;
  for (const [token, value] of Object.entries(telegramThemeVars(tg.themeParams))) {
    root.style.setProperty(token, value);
  }
  // Telegram's own header and bottom bar blend into the canvas.
  const canvas = getComputedStyle(root).getPropertyValue("--canvas").trim();
  if (tg.isVersionAtLeast("6.1")) {
    tg.setHeaderColor?.(canvas);
    tg.setBackgroundColor?.(canvas);
  }
  if (tg.isVersionAtLeast("7.10")) tg.setBottomBarColor?.(canvas);
}

/** Telegram's theme inside the Mini App, the system's colour scheme in a browser. */
export function applyTheme() {
  const tg = telegram();
  if (tg) {
    paintTelegram(tg);
    tg.onEvent("themeChanged", () => paintTelegram(tg));
    return;
  }
  const media = matchMedia("(prefers-color-scheme: dark)");
  const set = () => (document.documentElement.dataset.theme = media.matches ? "dark" : "light");
  set();
  media.addEventListener("change", set);
}
