import { telegram } from "./telegram.js";

/** Telegram's colour scheme inside the Mini App, the system's in a browser. */
export function applyTheme() {
  const root = document.documentElement;
  const tg = telegram();
  const set = () => {
    const dark = tg
      ? tg.colorScheme === "dark"
      : matchMedia("(prefers-color-scheme: dark)").matches;
    root.dataset.theme = dark ? "dark" : "light";
  };
  set();
  if (tg) tg.onEvent("themeChanged", set);
  else matchMedia("(prefers-color-scheme: dark)").addEventListener("change", set);
}
