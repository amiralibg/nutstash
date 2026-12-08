import { inkFromPoints } from "@wisp/canvas-core/headless";
import { exportUserData, users, type Db } from "@wisp/db";
import { legacyToCanvas, starterExport, type LegacyExport } from "@wisp/shared";
import { randomUUID } from "node:crypto";
import { eq, isNull } from "drizzle-orm";
import type { Logger } from "pino";
import type * as Y from "yjs";
import { addItem, loopPoints } from "./capture.js";
import type { CanvasService } from "./service.js";

/**
 * Lays one user's v0.1 data out on their canvas (plan section 7), then marks them migrated.
 * Items keep their legacy ids, so a canvas that already ran "Import from Nutstash" in the
 * browser preview isn't doubled: present ids are skipped.
 */
export async function migrateUser(
  db: Db,
  canvas: CanvasService,
  userId: number,
  now = Date.now(),
): Promise<{ placed: number }> {
  const old = (await exportUserData(db, userId)) as unknown as LegacyExport;
  // Someone new (nothing from v0.1 but perhaps its default, empty areas) starts with the
  // starter canvas instead of empty loops, when their canvas is still empty.
  const fresh = !old.items?.length && !old.projects?.length;
  const docId0 = await canvas.docIdFor(userId);
  const empty = (await canvas.doc(docId0)).getMap("items").size === 0;
  const data = fresh && empty ? starterExport(now, old.profile?.timezone || "UTC") : old;
  const layout = legacyToCanvas(data, { now });
  const docId = await canvas.docIdFor(userId);
  let placed = 0;
  await canvas.change(docId, (doc: Y.Doc) => {
    const items = doc.getMap<Y.Map<unknown>>("items");
    let maxX = -Infinity,
      minY = Infinity;
    for (const y of items.values()) {
      maxX = Math.max(maxX, Number(y.get("x")) + Math.max(400, Number(y.get("w") ?? 0)));
      minY = Math.min(minY, Number(y.get("y")));
    }
    const dx = Number.isFinite(maxX) ? maxX + 400 : 0;
    const dy = Number.isFinite(minY) ? minY : 0;
    layout.loops.forEach((l, i) => {
      if (items.has(l.id)) return;
      const ink = inkFromPoints(loopPoints(l.x + dx, l.y + dy, l.w, l.h, i + 1), {
        size: 2.4,
        pressure: false,
        color: `hsl(${l.hue} 55% 58%)`,
        fill: `hsl(${l.hue} 75% 60% / 0.13)`,
      });
      addItem(doc, {
        id: l.id,
        type: "ink",
        x: ink.x,
        y: ink.y,
        w: ink.w,
        h: ink.h,
        data: { ...ink.data },
        meta: { loop: true, hue: l.hue, touched: l.touched, created: now },
      });
      placed++;
    });
    for (const b of layout.blocks) {
      if (items.has(b.id)) continue;
      addItem(doc, {
        id: b.id,
        type: "text",
        x: b.x + dx,
        y: b.y + dy,
        scale: b.scale,
        data: { lines: b.lines },
        meta: { touched: Math.max(0, ...b.lines.map((l) => l.touched)), legacy: b.id },
      });
      placed++;
    }
    const memory = doc.getArray<{ id: string; text: string; at: number }>("memory");
    const known = new Set(memory.toArray().map((m) => m.text));
    for (const m of layout.memory)
      if (!known.has(m)) memory.push([{ id: randomUUID(), text: m, at: now }]);
    doc.getMap("wisp").set("pref:importedAt", now);
  });
  await db
    .update(users)
    .set({ canvasMigratedAt: new Date(now) })
    .where(eq(users.id, userId));
  return { placed };
}

/** v0.2.0: migrates every user not on the canvas yet. Safe to run on every start. */
export async function migrateAllUsers(
  db: Db,
  canvas: CanvasService,
  logger: Logger,
): Promise<number> {
  const pending = await db
    .select({ id: users.id })
    .from(users)
    .where(isNull(users.canvasMigratedAt));
  for (const u of pending) {
    try {
      const { placed } = await migrateUser(db, canvas, u.id);
      logger.info({ userId: u.id, placed }, "user moved to the canvas");
    } catch (err) {
      logger.error({ err, userId: u.id }, "canvas migration failed; will retry on next start");
    }
  }
  return pending.length;
}
