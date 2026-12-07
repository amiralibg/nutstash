import { setConnection } from "../lib/server.js";
import { detectPlatform, getConnection } from "./bridge.js";

/**
 * Runs before the app renders inside the desktop shell: marks `<html>` for the stylesheet
 * and points the API at the paired server with the device token from the keychain.
 */
export async function initDesktop(): Promise<void> {
  const root = document.documentElement;
  root.dataset.platform = detectPlatform();
  root.dataset.desktop = "";
  const saved = await getConnection().catch(() => null);
  // No server yet: keep a sentinel origin so nothing calls the webview's own origin.
  setConnection(saved ?? { origin: "http://wisp.invalid", token: null });
}
