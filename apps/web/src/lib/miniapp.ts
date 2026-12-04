import { useEffect, useLayoutEffect, useRef } from "react";
import { useLocation, useNavigate } from "react-router";
import { telegram } from "./telegram.js";

/** Telegram's native Back button on every screen except the first one. */
export function useTelegramBackButton() {
  const location = useLocation();
  const navigate = useNavigate();
  useEffect(() => {
    const tg = telegram();
    if (!tg || !tg.isVersionAtLeast("6.1")) return;
    const back = () => void navigate("/");
    if (location.pathname === "/") {
      tg.BackButton.hide();
      return;
    }
    tg.BackButton.show();
    tg.BackButton.onClick(back);
    return () => tg.BackButton.offClick(back);
  }, [location.pathname, navigate]);
}

/**
 * Show Telegram's native main button while the calling screen is mounted.
 * Returns true when it is in use, so the screen can hide its own button.
 */
export function useMainButton(
  options: { text: string; onClick: () => void; enabled?: boolean } | null,
) {
  const tg = telegram();
  const handler = useRef(options?.onClick);
  useLayoutEffect(() => {
    handler.current = options?.onClick; // always call the latest callback
  });
  const active = Boolean(tg && options);

  useEffect(() => {
    if (!tg || !options) return;
    const click = () => handler.current?.();
    const accent = getComputedStyle(document.documentElement).getPropertyValue("--accent").trim();
    const onAccent = getComputedStyle(document.documentElement)
      .getPropertyValue("--on-accent")
      .trim();
    tg.MainButton.setParams({
      text: options.text,
      is_visible: true,
      is_active: options.enabled ?? true,
      ...(accent && { color: accent }),
      ...(onAccent && { text_color: onAccent }),
    });
    tg.MainButton.onClick(click);
    return () => {
      tg.MainButton.offClick(click);
      tg.MainButton.hide();
    };
  }, [tg, options?.text, options?.enabled, Boolean(options)]); // eslint-disable-line react-hooks/exhaustive-deps

  return active;
}

const FULLSCREEN_KEY = "fullscreen";

/** UI prefs live in Telegram's CloudStorage, so they follow the user across devices. */
export function readPref(key: string): Promise<string | undefined> {
  const storage = telegram()?.CloudStorage;
  if (!storage) {
    try {
      return Promise.resolve(localStorage.getItem(`ns.${key}`) ?? undefined);
    } catch {
      return Promise.resolve(undefined);
    }
  }
  return new Promise((resolve) =>
    storage.getItem(key, (err, value) => resolve(err ? undefined : value)),
  );
}

export function writePref(key: string, value: string) {
  const storage = telegram()?.CloudStorage;
  if (storage) storage.setItem(key, value);
  else {
    try {
      localStorage.setItem(`ns.${key}`, value);
    } catch {
      // private mode: the preference just isn't remembered
    }
  }
}

export const canFullscreen = () =>
  Boolean(telegram()?.isVersionAtLeast("8.0") && telegram()?.requestFullscreen);

export async function restoreFullscreen() {
  const tg = telegram();
  if (canFullscreen() && (await readPref(FULLSCREEN_KEY)) === "on") tg?.requestFullscreen?.();
}

export function setFullscreen(on: boolean) {
  const tg = telegram();
  writePref(FULLSCREEN_KEY, on ? "on" : "off");
  if (on) tg?.requestFullscreen?.();
  else tg?.exitFullscreen?.();
}

export async function fullscreenPref() {
  return (await readPref(FULLSCREEN_KEY)) === "on";
}

/** "Add to Home Screen" (Bot API 8.0). Resolves whether the button makes sense. */
export function homeScreenStatus(): Promise<"unsupported" | "unknown" | "added" | "missed"> {
  const tg = telegram();
  if (!tg?.checkHomeScreenStatus || !tg.isVersionAtLeast("8.0"))
    return Promise.resolve("unsupported");
  return new Promise((resolve) => tg.checkHomeScreenStatus!(resolve));
}
