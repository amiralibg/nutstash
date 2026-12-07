import type { Editor } from "@wisp/canvas-core";
import type {
  AiBrief,
  AiBriefResponse,
  AiDateResponse,
  AiStartHereResponse,
  LineRecord,
} from "@wisp/shared";
import { parseLine } from "@wisp/shared";
import { useEffect, useSyncExternalStore } from "react";
import { api } from "../lib/api.js";
import { briefBlocks } from "./brief-data.js";
import { now } from "./clock.js";
import type { WispDoc } from "./doc.js";
import type { TextData } from "./types/text.js";

/** What AI may do for this user. The server checks the same switches. */
export interface AiFlags {
  /** A provider is configured and the user has AI on: start here, fuzzy dates. */
  on: boolean;
  /** The AI brief toggle (off by default). */
  brief: boolean;
}

export const AI_OFF: AiFlags = { on: false, brief: false };

/** The server reuses a brief for 30 minutes; asking more often only returns the same one. */
export const BRIEF_REFRESH_MS = 30 * 60_000;

let current: AiBrief | null = null;
const subs = new Set<() => void>();
const setBrief = (b: AiBrief | null) => {
  current = b;
  for (const cb of [...subs]) cb();
};

/** The latest AI brief, or null when it's off, loading or failed. */
export function useAiBrief(): AiBrief | null {
  return useSyncExternalStore(
    (cb) => {
      subs.add(cb);
      return () => subs.delete(cb);
    },
    () => current,
  );
}

async function loadBrief(editor: Editor, wisp: WispDoc, timeZone: string): Promise<void> {
  const one = wisp.todaysOneThing(timeZone, now());
  const res = await api<AiBriefResponse>("/ai/brief", {
    method: "POST",
    body: {
      blocks: briefBlocks(editor).map((b) => ({
        id: b.id,
        loop: b.loop,
        touched: b.touched,
        lines: b.lines.map((l) => ({
          id: l.id,
          text: l.text,
          due: l.due ?? null,
          postpones: l.postpones ?? 0,
        })),
      })),
      memory: wisp.memory.toArray().map((m) => m.text),
      oneThing: one && editor.store.has(one.itemId) ? editor.label(one.itemId) : null,
    },
  });
  setBrief(res.brief);
}

/** Fetches the AI brief when the canvas opens (once synced) and every 30 minutes after. */
export function useAiBriefLoader(
  flags: AiFlags,
  editor: Editor,
  wisp: WispDoc,
  timeZone: string,
  ready: boolean,
): void {
  useEffect(() => {
    if (!flags.brief || !ready) {
      setBrief(null);
      return;
    }
    const run = () => void loadBrief(editor, wisp, timeZone).catch(() => setBrief(null));
    run();
    const timer = setInterval(run, BRIEF_REFRESH_MS);
    return () => clearInterval(timer);
  }, [flags.brief, ready, editor, wisp, timeZone]);
}

/** A first step under five minutes for a task line, or null. */
export async function startHere(task: string, context: string[]): Promise<string | null> {
  const res = await api<AiStartHereResponse>("/ai/start-here", {
    method: "POST",
    body: { task, context: context.slice(0, 20) },
  });
  return res.step;
}

const tried = new Set<string>();

/**
 * Reads a fuzzy `@token` (one chrono-node couldn't) with the fast model and stores the
 * result as the line's due time. The words stay as typed. Each token is asked once per page.
 */
export function resolveFuzzyDate(editor: Editor, itemId: string, line: LineRecord, raw: string) {
  const key = `${line.id}|${raw}`;
  if (tried.has(key)) return;
  tried.add(key);
  const text = raw.replace(/^@/, "").replace(/[-_]/g, " ");
  void api<AiDateResponse>("/ai/date", { method: "POST", body: { text } })
    .then(({ at }) => {
      if (!at) return;
      const it = editor.store.get<TextData>(itemId);
      if (it?.type !== "text") return;
      const next = it.data.lines.map((l) =>
        l.id === line.id && l.text.includes(raw) && !l.due ? { ...l, due: at } : l,
      );
      editor.store.update<TextData>(itemId, { data: { lines: next } });
    })
    .catch(() => tried.delete(key));
}

/** The first open task in a block, for "Start here" on a block. */
export function firstOpenTask(lines: readonly LineRecord[]): LineRecord | null {
  return (
    lines.find((l) => {
      const p = parseLine(l.text);
      return p.kind === "task" && !p.done;
    }) ?? null
  );
}
