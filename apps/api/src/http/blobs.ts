import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { blobs } from "@wisp/db";
import { and, eq } from "drizzle-orm";
import { Hono } from "hono";
import { requireUser } from "./session.js";
import type { AppEnv } from "./types.js";

/** Largest accepted blob (images are resized on the device first). */
export const MAX_BLOB_BYTES = 15 * 1024 * 1024;
const KEY = /^[A-Za-z0-9_-]{8,80}$/;
const TYPES = /^(image\/(png|jpeg|webp|gif|avif)|audio\/(webm|ogg|mpeg|mp4))$/;

/** Image (and later voice) bytes on the blobs volume. The canvas document holds only keys. */
export const blobRoutes = new Hono<AppEnv>();
blobRoutes.use("/blobs/*", requireUser);

const pathFor = (dir: string, userId: number, key: string) => join(dir, String(userId), key);

blobRoutes.put("/blobs/:key", async (c) => {
  const deps = c.get("deps");
  if (!deps.blobsDir) return c.json({ error: "Not found" }, 404);
  const key = c.req.param("key");
  const mime = (c.req.header("content-type") ?? "").split(";")[0]!.trim();
  if (!KEY.test(key)) return c.json({ error: "Bad key" }, 400);
  if (!TYPES.test(mime)) return c.json({ error: "Only images and audio" }, 415);
  const body = new Uint8Array(await c.req.arrayBuffer());
  if (body.byteLength === 0 || body.byteLength > MAX_BLOB_BYTES)
    return c.json({ error: "Too large" }, 413);
  const user = c.get("user");
  const [existing] = await deps.db.select().from(blobs).where(eq(blobs.key, key));
  if (existing && existing.userId !== user.id) return c.json({ error: "Key taken" }, 409);
  const file = pathFor(deps.blobsDir, user.id, key);
  await mkdir(join(deps.blobsDir, String(user.id)), { recursive: true });
  await writeFile(`${file}.tmp`, body);
  await rename(`${file}.tmp`, file);
  await deps.db
    .insert(blobs)
    .values({ key, userId: user.id, mime, size: body.byteLength })
    .onConflictDoNothing();
  return c.json({ key });
});

blobRoutes.get("/blobs/:key", async (c) => {
  const deps = c.get("deps");
  if (!deps.blobsDir) return c.json({ error: "Not found" }, 404);
  const key = c.req.param("key");
  if (!KEY.test(key)) return c.json({ error: "Not found" }, 404);
  const user = c.get("user");
  const [row] = await deps.db
    .select()
    .from(blobs)
    .where(and(eq(blobs.key, key), eq(blobs.userId, user.id)));
  if (!row) return c.json({ error: "Not found" }, 404);
  const data = await readFile(pathFor(deps.blobsDir, user.id, key)).catch(() => null);
  if (!data) return c.json({ error: "Not found" }, 404);
  return c.body(data, 200, {
    "content-type": row.mime,
    "cache-control": "private, max-age=31536000, immutable",
  });
});
