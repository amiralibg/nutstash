/**
 * The desktop app's side of things: talking to the Tauri shell. Everything here is a no-op
 * (or answers "not desktop") in a plain browser, and `@tauri-apps/api` is loaded lazily so
 * the web bundle doesn't carry it.
 */

export type Platform = "macos" | "windows" | "linux" | "other";

/** True inside the Tauri webview. */
export const isDesktop = (): boolean =>
  typeof window !== "undefined" && "__TAURI_INTERNALS__" in window;

/** Which desktop: the webview's user agent is the only signal without the OS plugin. */
export function detectPlatform(): Platform {
  const ua = navigator.userAgent.toLowerCase();
  if (ua.includes("android")) return "other";
  if (ua.includes("win")) return "windows";
  if (ua.includes("mac")) return "macos";
  if (ua.includes("linux")) return "linux";
  return "other";
}

async function invoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const core = await import("@tauri-apps/api/core");
  return core.invoke<T>(cmd, args);
}

export interface SavedConnection {
  origin: string;
  token: string | null;
}

export const getConnection = () => invoke<SavedConnection | null>("get_connection");
export const saveConnection = (origin: string, token: string) =>
  invoke<void>("save_connection", { origin, token });
export const clearConnection = () => invoke<void>("clear_connection");

/** Menu bar title / tray tooltip: the one thing and how many things are due. */
export function setTrayStatus(oneThing: string | null, nowCount: number): void {
  if (isDesktop()) void invoke("set_tray_status", { oneThing, nowCount }).catch(() => {});
}

export const hideCapture = () => invoke<void>("hide_capture");
export const openMain = () => invoke<void>("open_main");
export const getHotkey = () => invoke<string>("get_hotkey");
export const autostartState = () =>
  invoke<{ enabled: boolean; offered: boolean }>("autostart_state");
export const setAutostart = (enabled: boolean) => invoke<void>("set_autostart", { enabled });

/** Runs `cb` whenever the hotkey opens the capture window. */
export async function onCaptureOpen(cb: () => void): Promise<() => void> {
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  return getCurrentWindow().listen("capture-open", cb);
}

/** The current window's controls, for the custom title bar on Windows and Linux. */
export async function windowControls() {
  const { getCurrentWindow } = await import("@tauri-apps/api/window");
  return getCurrentWindow();
}
