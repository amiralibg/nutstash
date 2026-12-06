import type { BlobStore } from "@wisp/canvas-core";

const DB = "wisp-blobs";
const STORE = "blobs";

function open(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(STORE);
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

let dbp: Promise<IDBDatabase> | null = null;
const db = () => (dbp ??= open());

function tx<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const req = fn(d.transaction(STORE, mode).objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      }),
  );
}

async function upload(key: string, blob: Blob): Promise<void> {
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      const r = await fetch(`/api/blobs/${key}`, {
        method: "PUT",
        body: blob,
        headers: { "content-type": blob.type || "image/webp" },
        credentials: "same-origin",
      });
      if (r.ok || r.status === 409 || r.status === 415 || r.status === 413) return;
    } catch {
      /* offline: retry */
    }
    await new Promise((r) => setTimeout(r, 2000 * 2 ** attempt));
  }
}

/**
 * Image bytes: IndexedDB on this device first, uploaded to `/api/blobs` in the background so
 * other devices can fetch them; a miss locally falls back to the server and caches the result.
 */
export const idbBlobStore: BlobStore = {
  async put(blob, key) {
    const k = key ?? crypto.randomUUID();
    await tx("readwrite", (s) => s.put(blob, k));
    void upload(k, blob);
    return k;
  },
  async get(key) {
    const local = ((await tx("readonly", (s) => s.get(key))) as Blob | undefined) ?? null;
    if (local) return local;
    try {
      const r = await fetch(`/api/blobs/${key}`, { credentials: "same-origin" });
      if (!r.ok) return null;
      const blob = await r.blob();
      await tx("readwrite", (s) => s.put(blob, key));
      return blob;
    } catch {
      return null;
    }
  },
  async delete(key) {
    await tx("readwrite", (s) => s.delete(key));
  },
};

const urls = new Map<string, Promise<string | null>>();
/** An object URL for a stored blob, cached for the page's lifetime. */
export function blobUrl(key: string): Promise<string | null> {
  let p = urls.get(key);
  if (!p) {
    p = idbBlobStore.get(key).then((b) => (b ? URL.createObjectURL(b) : null));
    urls.set(key, p);
  }
  return p;
}
