import { now as clockNow } from "./clock.js";
import type { Editor, ItemSnapshot } from "@wisp/canvas-core";
import { DAY, sameDay } from "@wisp/shared";
import type * as Y from "yjs";

/** A fact the canvas remembers about its owner. */
export interface MemoryEntry {
  id: string;
  text: string;
  at: number;
}

/** An item that was let go, kept for 30 days. */
export interface ArchivedItem {
  item: Omit<ItemSnapshot, "id"> & { id: string };
  archivedAt: number;
}

/** Today's focus. Clears at 4am local. */
export interface OneThing {
  itemId: string;
  setAt: number;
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

  /** Keeps a deleted item in the Let go archive. */
  archiveItems(items: readonly ItemSnapshot[], at = clockNow()): void {
    this.doc.transact(() => {
      for (const it of items)
        this.archive.set(it.id, {
          item: { ...it, data: { ...it.data }, meta: { ...it.meta } },
          archivedAt: at,
        });
    });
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

  /** Drops archive entries older than 30 days. */
  purgeArchive(now = clockNow()): void {
    const old = [...this.archive.entries()]
      .filter(([, v]) => now - v.archivedAt > ARCHIVE_DAYS * DAY)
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

  setOneThing(itemId: string | null, now = clockNow()): void {
    if (itemId) this.state.set("oneThing", { itemId, setAt: now } satisfies OneThing);
    else this.state.delete("oneThing");
  }

  pref<T>(key: string, fallback: T): T {
    return (this.state.get(`pref:${key}`) as T | undefined) ?? fallback;
  }

  setPref(key: string, value: unknown): void {
    this.state.set(`pref:${key}`, value);
  }
}
