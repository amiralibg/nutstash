import { now as clockNow } from "./clock.js";
import type { Editor, ItemSnapshot } from "@wisp/canvas-core";
import { DAY, lineLabel, sameDay, type LineRecord } from "@wisp/shared";
import type * as Y from "yjs";

/** A fact the canvas remembers about its owner. */
export interface MemoryEntry {
  id: string;
  text: string;
  at: number;
}

/**
 * An item off the canvas. Let go: kept for 30 days, then purged. Archived (`kept`): put away
 * on purpose and kept until restored or deleted.
 */
export interface ArchivedItem {
  item: Omit<ItemSnapshot, "id"> & { id: string };
  archivedAt: number;
  kept?: boolean;
}

/** Today's focus: either a whole item (long-press) or one task line inside it. Clears at 4am. */
export interface OneThing {
  itemId: string;
  lineId?: string | null;
  setAt: number;
}

/** Label for today's one thing: the specific task line when set, else the item's label. */
export function oneThingLabel(editor: Editor, one: OneThing): string {
  const it = editor.store.get(one.itemId);
  if (one.lineId && it?.type === "text") {
    const lines = (it.data as { lines?: LineRecord[] }).lines ?? [];
    const line = lines.find((l) => l.id === one.lineId);
    if (line) return lineLabel(line.text).slice(0, 60);
  }
  return editor.label(one.itemId);
}

/** Let-go items older than this are purged on load. */
export const ARCHIVE_DAYS = 30;

const newId = () => crypto.randomUUID();

/**
 * Wisp's own top-level maps in the canvas Y.Doc, next to the engine's `items`.
 * All writes use the engine's local origin, so they share its undo history only when
 * they touch `items`; these maps are outside undo on purpose.
 */
export class WispDoc {
  readonly memory: Y.Array<MemoryEntry>;
  readonly archive: Y.Map<ArchivedItem>;
  readonly state: Y.Map<unknown>;

  /** Items about to be deleted that should be archived (kept), not let go. */
  private readonly keeping = new Set<string>();

  constructor(readonly doc: Y.Doc) {
    this.memory = doc.getArray("memory");
    this.archive = doc.getMap("archive");
    this.state = doc.getMap("wisp");
  }

  remember(text: string, at = clockNow()): void {
    this.memory.push([{ id: newId(), text, at }]);
  }

  forget(id: string): void {
    const i = this.memory.toArray().findIndex((m) => m.id === id);
    if (i >= 0) this.memory.delete(i, 1);
  }

  /** The next delete of these items archives them (kept) instead of letting them go. */
  keepOnDelete(ids: readonly string[]): void {
    for (const id of ids) this.keeping.add(id);
  }

  /** Keeps a deleted item: in Let go, or archived for good when `kept`. */
  archiveItems(items: readonly ItemSnapshot[], at = clockNow(), kept = false): void {
    this.doc.transact(() => {
      for (const it of items) {
        const keep = kept || this.keeping.delete(it.id);
        this.archive.set(it.id, {
          item: { ...it, data: { ...it.data }, meta: { ...it.meta } },
          archivedAt: at,
          ...(keep && { kept: true }),
        });
      }
    });
  }

  /** Removes an archive entry for good. */
  forgetArchived(id: string): void {
    this.archive.delete(id);
  }

  /** Puts an archived item back on the canvas, where it was. */
  restore(editor: Editor, id: string): string | null {
    const entry = this.archive.get(id);
    if (!entry || !editor.types.has(entry.item.type)) return null;
    const { item } = entry;
    this.archive.delete(id);
    const [newIdOut] = editor.createItems([
      {
        id: editor.store.has(item.id) ? undefined : item.id,
        type: item.type,
        x: item.x,
        y: item.y,
        w: item.w,
        h: item.h,
        rotation: item.rotation,
        scale: item.scale,
        data: item.data as Record<string, unknown>,
        meta: { ...item.meta, touched: clockNow() },
      } as Parameters<Editor["createItems"]>[0][number],
    ]);
    return newIdOut ?? null;
  }

  /** Drops Let go entries older than 30 days. Archived ones stay. */
  purgeArchive(now = clockNow()): void {
    const old = [...this.archive.entries()]
      .filter(([, v]) => !v.kept && now - v.archivedAt > ARCHIVE_DAYS * DAY)
      .map(([k]) => k);
    if (old.length) this.doc.transact(() => old.forEach((k) => this.archive.delete(k)));
  }

  get oneThing(): OneThing | null {
    return (this.state.get("oneThing") as OneThing | undefined) ?? null;
  }

  /** The one thing if it was picked today (4am to 4am). */
  todaysOneThing(timeZone: string, now = clockNow()): OneThing | null {
    const o = this.oneThing;
    return o && sameDay(timeZone, o.setAt, now) ? o : null;
  }

  setOneThing(itemId: string | null, now = clockNow(), lineId: string | null = null): void {
    if (itemId)
      this.state.set("oneThing", {
        itemId,
        ...(lineId ? { lineId } : {}),
        setAt: now,
      } satisfies OneThing);
    else this.state.delete("oneThing");
  }

  pref<T>(key: string, fallback: T): T {
    return (this.state.get(`pref:${key}`) as T | undefined) ?? fallback;
  }

  setPref(key: string, value: unknown): void {
    this.state.set(`pref:${key}`, value);
  }
}
