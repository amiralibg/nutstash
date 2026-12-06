import { EventEmitter } from "node:events";
import { canvasDocs, canvasUpdates, memoryEntries, reminders, type Db } from "@wisp/db";
import { and, asc, eq, gt, lte, sql } from "drizzle-orm";
import type { Logger } from "pino";
import * as Y from "yjs";
import { remindersOf, snapshotOf } from "./derive.js";

/** Fold appended updates into the stored state past this many. */
export const COMPACT_AFTER = 500;
/** Recompute reminders this long after the last change. */
export const REMINDER_DELAY_MS = 10_000;
/** Refresh the JSON snapshot after this much activity. */
export const SNAPSHOT_DELAY_MS = 5 * 60_000;
/** Drop documents from memory after this long without use. */
const IDLE_MS = 10 * 60_000;
/** Largest accepted update. */
export const MAX_UPDATE_BYTES = 8 * 1024 * 1024;

/** An update as broadcast to live subscribers. */
export interface CanvasEvent {
  docId: string;
  seq: number;
  update: Uint8Array;
  /** The client that sent it, so it can skip its own echo. */
  clientId: string | null;
}

interface Loaded {
  doc: Y.Doc;
  userId: number;
  lastUsed: number;
  reminderTimer?: ReturnType<typeof setTimeout> | undefined;
  snapshotTimer?: ReturnType<typeof setTimeout> | undefined;
}

export class CanvasError extends Error {
  constructor(
    message: string,
    readonly status: 400 | 404 | 413,
  ) {
    super(message);
  }
}

/**
 * Server side of canvas sync. Documents live in Postgres as a compacted state plus appended
 * updates; loaded documents are cached in memory so merges, diffs and derived data are cheap.
 * One API process is assumed (Compose runs one); live updates fan out through an in-process
 * emitter to SSE streams.
 */
export class CanvasService {
  private readonly loaded = new Map<string, Promise<Loaded>>();
  private readonly events = new EventEmitter();
  private readonly sweeper: ReturnType<typeof setInterval>;

  constructor(
    private readonly db: Db,
    private readonly logger: Logger,
    private readonly opts: { reminderDelayMs?: number; snapshotDelayMs?: number } = {},
  ) {
    this.events.setMaxListeners(0);
    this.sweeper = setInterval(() => this.evictIdle(), 60_000);
    this.sweeper.unref();
  }

  /** The user's main canvas, created empty on first use. */
  async docIdFor(userId: number, name = "main"): Promise<string> {
    const [row] = await this.db
      .select({ id: canvasDocs.id })
      .from(canvasDocs)
      .where(and(eq(canvasDocs.userId, userId), eq(canvasDocs.name, name)));
    if (row) return row.id;
    const [created] = await this.db
      .insert(canvasDocs)
      .values({ userId, name, state: Y.encodeStateAsUpdate(new Y.Doc()) })
      .onConflictDoNothing()
      .returning({ id: canvasDocs.id });
    return created?.id ?? this.docIdFor(userId, name);
  }

  /** Throws 404 unless the document belongs to the user. */
  async assertOwner(docId: string, userId: number): Promise<void> {
    if (!/^[0-9a-f-]{36}$/i.test(docId)) throw new CanvasError("Not found", 404);
    const [row] = await this.db
      .select({ userId: canvasDocs.userId })
      .from(canvasDocs)
      .where(eq(canvasDocs.id, docId));
    if (!row || row.userId !== userId) throw new CanvasError("Not found", 404);
  }

  /** The live Y.Doc for a document. Callers must not keep it past the request. */
  async doc(docId: string): Promise<Y.Doc> {
    return (await this.load(docId)).doc;
  }

  /** Everything the client is missing, given its state vector (empty for all). */
  async diff(
    docId: string,
    stateVector?: Uint8Array,
  ): Promise<{ update: Uint8Array; seq: number }> {
    const l = await this.load(docId);
    const [row] = await this.db
      .select({ seq: canvasDocs.seq })
      .from(canvasDocs)
      .where(eq(canvasDocs.id, docId));
    return { update: Y.encodeStateAsUpdate(l.doc, stateVector), seq: row?.seq ?? 0 };
  }

  async stateVector(docId: string): Promise<Uint8Array> {
    return Y.encodeStateVector((await this.load(docId)).doc);
  }

  /** Validates, stores and broadcasts one update. Returns its sequence number. */
  async append(docId: string, update: Uint8Array, clientId: string | null = null): Promise<number> {
    if (update.byteLength === 0) throw new CanvasError("Empty update", 400);
    if (update.byteLength > MAX_UPDATE_BYTES) throw new CanvasError("Update too large", 413);
    const l = await this.load(docId);
    // Apply to a scratch copy first, so a malformed update can't corrupt the live doc.
    try {
      const probe = new Y.Doc();
      Y.applyUpdate(probe, Y.encodeStateAsUpdate(l.doc));
      Y.applyUpdate(probe, update);
      probe.destroy();
    } catch {
      throw new CanvasError("Not a valid update", 400);
    }
    const seq = await this.db.transaction(async (tx) => {
      const [row] = await tx
        .update(canvasDocs)
        .set({ seq: sqlIncrement(), updatedAt: new Date() })
        .where(eq(canvasDocs.id, docId))
        .returning({ seq: canvasDocs.seq, stateSeq: canvasDocs.stateSeq });
      if (!row) throw new CanvasError("Not found", 404);
      await tx.insert(canvasUpdates).values({ docId, seq: row.seq, update });
      return row;
    });
    Y.applyUpdate(l.doc, update, "server");
    l.lastUsed = Date.now();
    this.events.emit(docId, { docId, seq: seq.seq, update, clientId } satisfies CanvasEvent);
    if (seq.seq - seq.stateSeq > COMPACT_AFTER)
      void this.compact(docId).catch((err) =>
        this.logger.error({ err, docId }, "canvas compaction failed"),
      );
    this.scheduleDerived(docId, l);
    return seq.seq;
  }

  /** Applies a change made on the server (capture, migration) as a regular update. */
  async change(docId: string, fn: (doc: Y.Doc) => void): Promise<number | null> {
    const l = await this.load(docId);
    let update: Uint8Array | null = null;
    const onUpdate = (u: Uint8Array) => {
      update = update ? Y.mergeUpdates([update, u]) : u;
    };
    const scratch = new Y.Doc();
    Y.applyUpdate(scratch, Y.encodeStateAsUpdate(l.doc));
    scratch.on("update", onUpdate);
    scratch.transact(() => fn(scratch), "server");
    scratch.destroy();
    return update ? this.append(docId, update) : null;
  }

  /** Live updates for one document. Returns an unsubscribe function. */
  subscribe(docId: string, cb: (e: CanvasEvent) => void): () => void {
    this.events.on(docId, cb);
    return () => this.events.off(docId, cb);
  }

  /** Folds appended updates into the stored state. Safe to run any time. */
  async compact(docId: string): Promise<void> {
    await this.db.transaction(async (tx) => {
      const [row] = await tx
        .select()
        .from(canvasDocs)
        .where(eq(canvasDocs.id, docId))
        .for("update");
      if (!row) return;
      // Rebuild from what is stored, so an append racing this can't be lost.
      const pending = await tx
        .select({ update: canvasUpdates.update })
        .from(canvasUpdates)
        .where(
          and(
            eq(canvasUpdates.docId, docId),
            gt(canvasUpdates.seq, row.stateSeq),
            lte(canvasUpdates.seq, row.seq),
          ),
        )
        .orderBy(asc(canvasUpdates.seq));
      const doc = new Y.Doc();
      Y.applyUpdate(doc, row.state);
      for (const u of pending) Y.applyUpdate(doc, u.update);
      await tx
        .update(canvasDocs)
        .set({ state: Y.encodeStateAsUpdate(doc), stateSeq: row.seq })
        .where(eq(canvasDocs.id, docId));
      doc.destroy();
      await tx
        .delete(canvasUpdates)
        .where(and(eq(canvasUpdates.docId, docId), lte(canvasUpdates.seq, row.seq)));
    });
    this.logger.debug({ docId }, "canvas compacted");
  }

  /** Recomputes reminders, the memory mirror and the JSON snapshot now. */
  async derive(docId: string): Promise<void> {
    const l = await this.load(docId);
    const snap = snapshotOf(l.doc);
    const due = remindersOf(snap, l.doc);
    await this.db.transaction(async (tx) => {
      await tx.delete(reminders).where(eq(reminders.userId, l.userId));
      if (due.length) {
        await tx
          .insert(reminders)
          .values(
            due.map((r) => ({
              userId: l.userId,
              itemId: r.itemId,
              lineId: r.lineId,
              dueAt: new Date(r.dueAt),
              label: r.label,
              isTask: r.isTask,
              kind: r.kind,
            })),
          )
          .onConflictDoNothing();
      }
      await tx.delete(memoryEntries).where(eq(memoryEntries.userId, l.userId));
      if (snap.memory.length) {
        await tx
          .insert(memoryEntries)
          .values(
            snap.memory.map((m) => ({
              userId: l.userId,
              id: m.id,
              text: m.text,
              at: new Date(m.at),
            })),
          )
          .onConflictDoNothing();
      }
    });
  }

  async writeSnapshot(docId: string): Promise<void> {
    const l = await this.load(docId);
    await this.db
      .update(canvasDocs)
      .set({ snapshotJson: snapshotOf(l.doc), snapshotAt: new Date() })
      .where(eq(canvasDocs.id, docId));
  }

  /** Compacts every document with pending updates (nightly job). */
  async compactAll(): Promise<number> {
    const rows = await this.db
      .select({ id: canvasDocs.id, seq: canvasDocs.seq, stateSeq: canvasDocs.stateSeq })
      .from(canvasDocs);
    let n = 0;
    for (const r of rows) {
      if (r.seq > r.stateSeq) {
        await this.compact(r.id);
        n++;
      }
    }
    return n;
  }

  close(): void {
    clearInterval(this.sweeper);
    for (const p of this.loaded.values()) {
      void p.then((l) => {
        clearTimeout(l.reminderTimer);
        clearTimeout(l.snapshotTimer);
        l.doc.destroy();
      });
    }
    this.loaded.clear();
  }

  private scheduleDerived(docId: string, l: Loaded): void {
    clearTimeout(l.reminderTimer);
    l.reminderTimer = setTimeout(() => {
      l.reminderTimer = undefined;
      void this.derive(docId).catch((err) =>
        this.logger.error({ err, docId }, "canvas derive failed"),
      );
    }, this.opts.reminderDelayMs ?? REMINDER_DELAY_MS);
    l.reminderTimer.unref?.();
    if (!l.snapshotTimer) {
      l.snapshotTimer = setTimeout(() => {
        l.snapshotTimer = undefined;
        void this.writeSnapshot(docId).catch((err) =>
          this.logger.error({ err, docId }, "canvas snapshot failed"),
        );
      }, this.opts.snapshotDelayMs ?? SNAPSHOT_DELAY_MS);
      l.snapshotTimer.unref?.();
    }
  }

  private load(docId: string): Promise<Loaded> {
    let p = this.loaded.get(docId);
    if (!p) {
      p = (async () => {
        const [row] = await this.db.select().from(canvasDocs).where(eq(canvasDocs.id, docId));
        if (!row) throw new CanvasError("Not found", 404);
        const doc = new Y.Doc({ gc: true });
        Y.applyUpdate(doc, row.state);
        const pending = await this.db
          .select({ update: canvasUpdates.update })
          .from(canvasUpdates)
          .where(and(eq(canvasUpdates.docId, docId), gt(canvasUpdates.seq, row.stateSeq)))
          .orderBy(asc(canvasUpdates.seq));
        for (const u of pending) Y.applyUpdate(doc, u.update);
        return { doc, userId: row.userId, lastUsed: Date.now() };
      })();
      this.loaded.set(docId, p);
      p.catch(() => this.loaded.delete(docId));
    }
    return p.then((l) => {
      l.lastUsed = Date.now();
      return l;
    });
  }

  private evictIdle(): void {
    const cutoff = Date.now() - IDLE_MS;
    for (const [id, p] of this.loaded) {
      void p.then((l) => {
        if (
          l.lastUsed < cutoff &&
          !l.reminderTimer &&
          !l.snapshotTimer &&
          this.events.listenerCount(id) === 0
        ) {
          this.loaded.delete(id);
          l.doc.destroy();
        }
      });
    }
  }
}

const sqlIncrement = () => sql`${canvasDocs.seq} + 1`;
