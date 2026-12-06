/** Where image and file bytes live. The document only holds keys. */
export interface BlobStore {
  put(blob: Blob, key?: string): Promise<string>;
  get(key: string): Promise<Blob | null>;
  delete?(key: string): Promise<void>;
}

/** An in-memory BlobStore, for tests and demos. */
export function memoryBlobStore(): BlobStore {
  const map = new Map<string, Blob>();
  let n = 0;
  return {
    put: async (blob, key) => {
      const k = key ?? `blob-${Date.now().toString(36)}-${(n++).toString(36)}`;
      map.set(k, blob);
      return k;
    },
    get: async (key) => map.get(key) ?? null,
    delete: async (key) => {
      map.delete(key);
    },
  };
}
