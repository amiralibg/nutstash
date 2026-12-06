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

/** Image bytes in IndexedDB. The server store (`/api/blobs`) arrives with sync in Phase 4. */
export const idbBlobStore: BlobStore = {
  async put(blob, key) {
    const k = key ?? crypto.randomUUID();
    await tx("readwrite", (s) => s.put(blob, k));
    return k;
  },
  async get(key) {
    return ((await tx("readonly", (s) => s.get(key))) as Blob | undefined) ?? null;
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
