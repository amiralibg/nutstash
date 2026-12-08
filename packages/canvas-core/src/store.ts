import RBush from "rbush";
import * as Y from "yjs";
import { Emitter, Signal } from "./emitter.js";
import { keyBetween } from "./fractional-index.js";
import type { AnyItemType, ItemSnapshot } from "./item-type.js";
import { validateSync } from "./item-type.js";
import type { Box, Size } from "./math.js";

/** Transaction origin for edits made on this client. Only these are undoable. */
export const LOCAL_ORIGIN: unique symbol = Symbol("canvas-local");
/** Origin for schema migrations; never undoable. */
export const MIGRATION_ORIGIN: unique symbol = Symbol("canvas-migration");

export const SCHEMA_VERSION = 1;

/** Geometry an item can be created or updated with. */
export interface ItemGeometry {
  x: number;
  y: number;
  w: number;
  h: number;
  rotation: number;
  scale: number;
  z: string;
}

export interface CreateItemInput<D extends object> extends Partial<ItemGeometry> {
  type: string;
  id?: string;
  data?: Partial<D>;
  meta?: Record<string, unknown>;
}

export interface UpdateItemInput<D extends object> extends Partial<ItemGeometry> {
  data?: Partial<D>;
  meta?: Record<string, unknown>;
}

/** What changed in one Yjs transaction. */
export interface StoreChange {
  readonly added: ReadonlySet<string>;
  readonly updated: ReadonlySet<string>;
  readonly removed: ReadonlySet<string>;
  /** True when the change came from this client. */
  readonly local: boolean;
  /**
   * World bounds that updated and removed items had just before this change (indexed items
   * only). Lets listeners tell a move from a resize, or where something used to be.
   */
  readonly before: ReadonlyMap<string, Box>;
}

/** A measured DOM size changed (see {@link Store.setMeasured}). */
export interface MeasureChange {
  readonly id: string;
  /** The item's world bounds before the new size, if it was indexed. */
  readonly before: Box | undefined;
}

interface IndexEntry {
  minX: number;
  minY: number;
  maxX: number;
  maxY: number;
  id: string;
}

type StoreEvents = { change: StoreChange; unknownType: string; measure: MeasureChange };

const randomId = (): string =>
  typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : Math.random().toString(36).slice(2) + Date.now().toString(36);

function plain(value: unknown): unknown {
  if (value instanceof Y.Text) return value.toString();
  if (value instanceof Y.AbstractType) return value.toJSON();
  return value;
}

function toYValue(value: unknown): unknown {
  // Plain arrays and objects are stored as-is (Yjs JSON content); Uint8Array stays binary.
  return value === undefined ? null : value;
}

/**
 * The item store: reads and writes items in a Y.Doc, keeps immutable snapshots cached until
 * an item changes, and maintains an R-tree of item bounds for viewport queries.
 */
export class Store {
  readonly doc: Y.Doc;
  readonly items: Y.Map<Y.Map<unknown>>;
  readonly meta: Y.Map<unknown>;

  private readonly cache = new Map<string, ItemSnapshot>();
  /** Previous snapshots whose data and meta are still valid (geometry-only changes). */
  private readonly reuse = new Map<string, ItemSnapshot>();
  private readonly tree = new RBush<IndexEntry>();
  private readonly entries = new Map<string, IndexEntry>();
  private readonly measured = new Map<string, Size>();
  private readonly itemSignals = new Map<string, Signal>();
  private readonly reportedUnknown = new Set<string>();
  private sorted: string[] | null = null;
  private maxZ: string | null = null;
  private readonly signal = new Signal();
  readonly events = new Emitter<StoreEvents>();
  /** Bumps on every change; handy for `useSyncExternalStore`. */
  version = 0;

  constructor(
    private readonly types: ReadonlyMap<string, AnyItemType>,
    doc?: Y.Doc,
  ) {
    this.doc = doc ?? new Y.Doc();
    this.items = this.doc.getMap("items");
    this.meta = this.doc.getMap("meta");
    if (!this.meta.has("schemaVersion")) {
      this.doc.transact(() => {
        this.meta.set("schemaVersion", SCHEMA_VERSION);
        this.meta.set("createdAt", Date.now());
      }, MIGRATION_ORIGIN);
    }
    this.migrateAll();
    this.rebuildIndex();
    this.items.observeDeep(this.onDeep);
  }

  destroy(): void {
    this.items.unobserveDeep(this.onDeep);
    this.events.clear();
  }

  // ---- reads ----

  get<D extends object = Record<string, unknown>>(id: string): ItemSnapshot<D> | undefined {
    let snap = this.cache.get(id);
    if (!snap) {
      const y = this.items.get(id);
      if (!y) return undefined;
      snap = this.snapshot(id, y, this.reuse.get(id));
      this.reuse.delete(id);
      this.cache.set(id, snap);
    }
    return snap as ItemSnapshot<D>;
  }

  has(id: string): boolean {
    return this.items.has(id);
  }

  get size(): number {
    return this.items.size;
  }

  /** All ids in z order, bottom first. */
  ids(): readonly string[] {
    if (!this.sorted) {
      const all = [...this.items.keys()];
      const zs = new Map(all.map((id) => [id, this.get(id)?.z ?? ""]));
      all.sort((a, b) => {
        const za = zs.get(a) as string,
          zb = zs.get(b) as string;
        return za < zb ? -1 : za > zb ? 1 : a < b ? -1 : 1;
      });
      this.sorted = all;
    }
    return this.sorted;
  }

  /** All snapshots in z order, bottom first. */
  all(): ItemSnapshot[] {
    return this.ids().map((id) => this.get(id) as ItemSnapshot);
  }

  /** Ids of indexed items whose bounds intersect `box`. Unsorted. */
  query(box: Box): string[] {
    return this.tree
      .search({ minX: box.x, minY: box.y, maxX: box.x + box.w, maxY: box.y + box.h })
      .map((e) => e.id);
  }

  /** World bounds of an item, using its type and any measured DOM size. */
  bounds(id: string): Box | undefined {
    const snap = this.get(id);
    if (!snap) return undefined;
    const type = this.types.get(snap.type);
    if (!type) return { x: snap.x, y: snap.y, w: snap.w, h: snap.h };
    return type.bounds(snap, this.measured.get(id));
  }

  /** Bounds of every indexed item together. */
  contentBounds(): Box | null {
    if (this.entries.size === 0) return null;
    const d = this.tree.toJSON() as { minX: number; minY: number; maxX: number; maxY: number };
    return { x: d.minX, y: d.minY, w: d.maxX - d.minX, h: d.maxY - d.minY };
  }

  /** The highest z key in use. */
  topZ(): string | null {
    if (this.maxZ === null) {
      for (const id of this.items.keys()) {
        const z = this.get(id)?.z ?? null;
        if (z !== null && (this.maxZ === null || z > this.maxZ)) this.maxZ = z;
      }
    }
    return this.maxZ;
  }

  /** The Y.Map holding an item's data, for types that keep Y.Text or Y.Array inside. */
  yData(id: string): Y.Map<unknown> | undefined {
    return this.items.get(id)?.get("data") as Y.Map<unknown> | undefined;
  }

  /** Records the DOM size of an `measure: "auto"` item and re-indexes it. */
  setMeasured(id: string, size: Size): void {
    const prev = this.measured.get(id);
    if (prev && Math.abs(prev.w - size.w) < 0.5 && Math.abs(prev.h - size.h) < 0.5) return;
    const before = this.indexedBox(id);
    this.measured.set(id, size);
    this.reindex(id);
    this.itemSignals.get(id)?.notify();
    this.events.emit("measure", { id, before });
  }

  private indexedBox(id: string): Box | undefined {
    const e = this.entries.get(id);
    return e ? { x: e.minX, y: e.minY, w: e.maxX - e.minX, h: e.maxY - e.minY } : undefined;
  }

  getMeasured(id: string): Size | undefined {
    return this.measured.get(id);
  }

  // ---- writes ----

  /** Runs `fn` in one Yjs transaction. Local edits are undoable. */
  transact(fn: () => void, origin: unknown = LOCAL_ORIGIN): void {
    this.doc.transact(fn, origin);
  }

  create<D extends object>(input: CreateItemInput<D>): string {
    const type = this.types.get(input.type);
    if (!type) throw new Error(`Unknown item type "${input.type}"`);
    const data = validateSync(type.schema, type.create(input.data ?? {}));
    const id = input.id ?? randomId();
    const y = new Y.Map<unknown>();
    const yData = new Y.Map<unknown>();
    for (const [k, v] of Object.entries(data)) yData.set(k, toYValue(v));
    const yMeta = new Y.Map<unknown>();
    for (const [k, v] of Object.entries(input.meta ?? {})) yMeta.set(k, toYValue(v));
    const z = input.z ?? keyBetween(this.topZ(), null);
    this.transact(() => {
      y.set("type", input.type);
      y.set("v", type.version);
      y.set("x", input.x ?? 0);
      y.set("y", input.y ?? 0);
      y.set("w", input.w ?? 0);
      y.set("h", input.h ?? 0);
      y.set("rotation", input.rotation ?? 0);
      y.set("scale", input.scale ?? 1);
      y.set("z", z);
      y.set("data", yData);
      y.set("meta", yMeta);
      this.items.set(id, y);
    });
    return id;
  }

  update<D extends object>(id: string, patch: UpdateItemInput<D>): void {
    const y = this.items.get(id);
    if (!y) return;
    this.transact(() => {
      for (const key of ["x", "y", "w", "h", "rotation", "scale", "z"] as const) {
        const v = patch[key];
        if (v !== undefined && y.get(key) !== v) y.set(key, v);
      }
      if (patch.data) {
        const yData = y.get("data") as Y.Map<unknown>;
        for (const [k, v] of Object.entries(patch.data)) {
          const cur = yData.get(k);
          if (cur instanceof Y.AbstractType) continue; // Y types are edited in place
          if (cur !== v) yData.set(k, toYValue(v));
        }
      }
      if (patch.meta) {
        const yMeta = y.get("meta") as Y.Map<unknown>;
        for (const [k, v] of Object.entries(patch.meta)) {
          if (v === undefined) yMeta.delete(k);
          else if (yMeta.get(k) !== v) yMeta.set(k, v);
        }
      }
    });
  }

  delete(ids: string | Iterable<string>): void {
    const list = typeof ids === "string" ? [ids] : [...ids];
    this.transact(() => {
      for (const id of list) this.items.delete(id);
    });
  }

  // ---- subscriptions ----

  /** Called after every change to any item. */
  subscribe = (cb: () => void): (() => void) => this.signal.subscribe(cb);

  /** Called after changes to one item (including its measured size). */
  subscribeItem(id: string, cb: () => void): () => void {
    let s = this.itemSignals.get(id);
    if (!s) this.itemSignals.set(id, (s = new Signal()));
    const off = s.subscribe(cb);
    return () => {
      off();
    };
  }

  // ---- internals ----

  private snapshot(id: string, y: Y.Map<unknown>, prev?: ItemSnapshot): ItemSnapshot {
    const typeName = y.get("type") as string;
    if (prev && prev.type === typeName) {
      // Geometry-only change: keep data and meta identity so renderers can skip work.
      return Object.freeze({ ...prev, ...this.geometry(y) });
    }
    const yData = y.get("data") as Y.Map<unknown> | undefined;
    let data: Record<string, unknown> = {};
    if (yData) for (const [k, v] of yData.entries()) data[k] = plain(v);
    const type = this.types.get(typeName);
    const v = (y.get("v") as number | undefined) ?? 1;
    if (type && type.migrate && v < type.version) data = type.migrate(data, v);
    const yMeta = y.get("meta") as Y.Map<unknown> | undefined;
    return Object.freeze({
      id,
      type: typeName,
      ...this.geometry(y),
      data: Object.freeze(data),
      meta: Object.freeze(yMeta ? (yMeta.toJSON() as Record<string, unknown>) : {}),
    });
  }

  private geometry(y: Y.Map<unknown>) {
    return {
      x: (y.get("x") as number) ?? 0,
      y: (y.get("y") as number) ?? 0,
      w: (y.get("w") as number) ?? 0,
      h: (y.get("h") as number) ?? 0,
      rotation: (y.get("rotation") as number) ?? 0,
      scale: (y.get("scale") as number) ?? 1,
      z: (y.get("z") as string) ?? "a0",
    };
  }

  private migrateAll(): void {
    const stale: [string, Y.Map<unknown>, AnyItemType][] = [];
    for (const [id, y] of this.items.entries()) {
      const type = this.types.get(y.get("type") as string);
      const v = (y.get("v") as number | undefined) ?? 1;
      if (type?.migrate && v < type.version) stale.push([id, y, type]);
    }
    if (!stale.length) return;
    this.doc.transact(() => {
      for (const [id, y, type] of stale) {
        const snap = this.snapshot(id, y); // already migrated in memory
        const yData = y.get("data") as Y.Map<unknown>;
        for (const k of [...yData.keys()]) if (!(k in snap.data)) yData.delete(k);
        for (const [k, v] of Object.entries(snap.data)) yData.set(k, toYValue(v));
        y.set("v", type.version);
      }
    }, MIGRATION_ORIGIN);
  }

  private entryFor(id: string): IndexEntry | null {
    const snap = this.get(id);
    if (!snap) return null;
    if (!this.types.has(snap.type)) {
      if (!this.reportedUnknown.has(snap.type)) {
        this.reportedUnknown.add(snap.type);
        this.events.emit("unknownType", snap.type);
      }
      return null;
    }
    const b = this.bounds(id) as Box;
    return { minX: b.x, minY: b.y, maxX: b.x + b.w, maxY: b.y + b.h, id };
  }

  private rebuildIndex(): void {
    this.tree.clear();
    this.entries.clear();
    const all: IndexEntry[] = [];
    for (const id of this.items.keys()) {
      const e = this.entryFor(id);
      if (e) {
        all.push(e);
        this.entries.set(id, e);
      }
    }
    this.tree.load(all);
  }

  private reindex(id: string): void {
    const old = this.entries.get(id);
    if (old) {
      this.tree.remove(old);
      this.entries.delete(id);
    }
    const e = this.items.has(id) ? this.entryFor(id) : null;
    if (e) {
      this.tree.insert(e);
      this.entries.set(id, e);
    }
  }

  private readonly onDeep = (events: Y.YEvent<Y.AbstractType<unknown>>[], tr: Y.Transaction) => {
    const added = new Set<string>(),
      updated = new Set<string>(),
      removed = new Set<string>();
    /** Ids whose data or meta changed (not just geometry). */
    const content = new Set<string>();
    for (const ev of events) {
      if (ev.target === this.items) {
        for (const [key, change] of ev.changes.keys) {
          if (change.action === "add") added.add(key);
          else if (change.action === "delete") removed.add(key);
          else updated.add(key);
        }
      } else {
        const id = ev.path[0];
        if (typeof id !== "string") continue;
        updated.add(id);
        if (
          ev.path.length > 1 ||
          ev.changes.keys.has("data") ||
          ev.changes.keys.has("meta") ||
          ev.changes.keys.has("v")
        ) {
          content.add(id);
        }
      }
    }
    for (const id of added) removed.delete(id);
    for (const id of [...added, ...removed]) updated.delete(id);
    const before = new Map<string, Box>();
    for (const id of [...updated, ...removed]) {
      const b = this.indexedBox(id);
      if (b) before.set(id, b);
    }
    let zChanged = added.size > 0 || removed.size > 0;
    if (added.size > 500) {
      // Loading a document or a big paste: one bulk load beats thousands of inserts.
      for (const id of [...added, ...updated, ...removed]) {
        this.cache.delete(id);
        this.reuse.delete(id);
        this.measured.delete(id);
      }
      this.rebuildIndex();
      zChanged = true;
    } else
      for (const id of [...added, ...updated, ...removed]) {
        const prev = this.cache.get(id);
        const oldZ = prev?.z;
        this.cache.delete(id);
        if (prev && updated.has(id) && !content.has(id)) this.reuse.set(id, prev);
        if (removed.has(id)) this.measured.delete(id);
        else if (updated.has(id) && (oldZ === undefined || this.get(id)?.z !== oldZ))
          zChanged = true;
        this.reindex(id);
      }
    if (zChanged) {
      this.sorted = null;
      this.maxZ = null;
    }
    this.version++;
    const change: StoreChange = {
      added,
      updated,
      removed,
      local: tr.origin === LOCAL_ORIGIN,
      before,
    };
    for (const id of [...added, ...updated, ...removed]) this.itemSignals.get(id)?.notify();
    this.events.emit("change", change);
    this.signal.notify();
  };
}
