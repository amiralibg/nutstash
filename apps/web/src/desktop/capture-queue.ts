import type { CaptureRequest } from "@wisp/shared";
import { api, ApiError } from "../lib/api.js";

const KEY = "wisp:captureQueue";

function read(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "[]") as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

function write(list: string[]): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(list));
  } catch {
    /* storage blocked: the capture is lost only if the send failed too */
  }
}

const send = (text: string) =>
  api("/capture", {
    method: "POST",
    body: { kind: "text", text, source: "desktop" } satisfies CaptureRequest,
  });

/**
 * Sends a capture, or keeps it for later when the server can't be reached. Resolves to
 * "sent" or "queued". A rejection by the server (4xx) is thrown, not queued.
 */
export async function capture(text: string): Promise<"sent" | "queued"> {
  try {
    await send(text);
    return "sent";
  } catch (err) {
    if (err instanceof ApiError && err.status < 500) throw err;
    write([...read(), text]);
    return "queued";
  }
}

/** Sends what was captured offline, oldest first. Stops at the first failure. */
export async function flushQueue(): Promise<number> {
  const list = read();
  let sent = 0;
  for (const text of list) {
    try {
      await send(text);
      sent++;
    } catch (err) {
      // A capture the server rejects would block the queue forever; drop it.
      if (err instanceof ApiError && err.status < 500) {
        sent++;
        continue;
      }
      break;
    }
  }
  write(list.slice(sent));
  return sent;
}

export const queued = (): number => read().length;
