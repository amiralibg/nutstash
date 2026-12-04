import { useSyncExternalStore } from "react";
import { telegram } from "./telegram.js";

/** Same breakpoint as the `desk:` variant in styles.css. */
const QUERY = "(min-width: 64rem)";

/** Mark the client on <html> so CSS can keep the Mini App on the phone layout. */
export function markClient(root: HTMLElement = document.documentElement) {
  root.dataset.client = telegram() ? "telegram" : "web";
}

function subscribe(onChange: () => void) {
  if (typeof matchMedia !== "function") return () => {};
  const media = matchMedia(QUERY);
  media.addEventListener("change", onChange);
  return () => media.removeEventListener("change", onChange);
}

const snapshot = () => typeof matchMedia === "function" && !telegram() && matchMedia(QUERY).matches;

/**
 * True on a wide screen in a browser. The Mini App always gets the phone layout, even in
 * Telegram Desktop. For styling, prefer the `desk:` variant; use this only when the markup
 * itself changes (a second pane).
 */
export function useDesktop(): boolean {
  return useSyncExternalStore(subscribe, snapshot, () => false);
}
