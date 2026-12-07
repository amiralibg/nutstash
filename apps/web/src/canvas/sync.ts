import * as Y from "yjs";

export type SyncStatus = "connecting" | "synced" | "offline";

export interface SyncOptions {
  /** API origin + prefix, e.g. "/api" or "https://wisp.example.com/api" (desktop). */
  base?: string;
  /** Extra headers, e.g. a device bearer token. */
  headers?: () => Record<string, string>;
  /** Batch local edits for this long before sending. */
  debounceMs?: number;
}

const b64 = (u: Uint8Array) => {
  let s = "";
  for (const b of u) s += String.fromCharCode(b);
  return btoa(s);
};
const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
/** An update with nothing in it encodes as two zero bytes. */
const isEmpty = (u: Uint8Array) => u.byteLength <= 2;

/**
 * Keeps a Y.Doc in sync with the server over HTTP and SSE. Local state (IndexedDB) stays the
 * source of truth while offline; on every (re)connect both sides exchange what the other lacks.
 */
export class HttpSync {
  status: SyncStatus = "connecting";
  private docId: string | null = null;
  private pending: Uint8Array | null = null;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private stream: AbortController | null = null;
  private retry = 0;
  private destroyed = false;
  private readonly clientId = crypto.randomUUID();
  private readonly listeners = new Set<(s: SyncStatus) => void>();

  constructor(
    private readonly doc: Y.Doc,
    private readonly opts: SyncOptions = {},
  ) {
    doc.on("update", this.onLocal);
    addEventListener("online", this.reconnect);
    addEventListener("pagehide", this.onHide);
  }

  onStatus(cb: (s: SyncStatus) => void): () => void {
    this.listeners.add(cb);
    return () => this.listeners.delete(cb);
  }

  /** Starts syncing. Call after local persistence has loaded. */
  start(): void {
    void this.connect();
  }

  destroy(): void {
    this.destroyed = true;
    this.doc.off("update", this.onLocal);
    removeEventListener("online", this.reconnect);
    removeEventListener("pagehide", this.onHide);
    clearTimeout(this.timer);
    this.stream?.abort();
    void this.flush();
  }

  private setStatus(s: SyncStatus): void {
    if (s === this.status) return;
    this.status = s;
    for (const cb of this.listeners) cb(s);
  }

  private url(path: string): string {
    return `${this.opts.base ?? "/api"}${path}`;
  }

  private req(path: string, init: RequestInit = {}): Promise<Response> {
    return fetch(this.url(path), {
      // The desktop app talks to another origin with a token, never cookies.
      credentials: this.opts.base?.startsWith("http") ? "omit" : "same-origin",
      ...init,
      headers: { ...this.opts.headers?.(), ...(init.headers as Record<string, string>) },
    });
  }

  /** Leaving the page: send pending edits with keepalive so the request outlives it. */
  private readonly onHide = () => {
    const u = this.pending;
    if (!u || !this.docId) return;
    this.pending = null;
    void this.req(`/canvas/${this.docId}/updates`, {
      method: "POST",
      body: u as BufferSource,
      keepalive: true,
      headers: { "content-type": "application/octet-stream", "x-client-id": this.clientId },
    }).catch(() => {});
  };

  private readonly reconnect = () => {
    if (this.status === "offline") void this.connect();
  };

  private async connect(): Promise<void> {
    if (this.destroyed) return;
    this.setStatus("connecting");
    try {
      if (!this.docId) {
        const r = await this.req("/canvas");
        if (!r.ok) throw new Error(`canvas ${r.status}`);
        this.docId = ((await r.json()) as { id: string }).id;
      }
      // Send what the server lacks, then take what we lack.
      const sv = new Uint8Array(
        await (await this.ok(this.req(`/canvas/${this.docId}/sv`))).arrayBuffer(),
      );
      const mine = Y.encodeStateAsUpdate(this.doc, sv);
      if (!isEmpty(mine)) await this.post(mine);
      const since = encodeURIComponent(b64(Y.encodeStateVector(this.doc)));
      const diff = new Uint8Array(
        await (await this.ok(this.req(`/canvas/${this.docId}?since=${since}`))).arrayBuffer(),
      );
      if (!isEmpty(diff)) Y.applyUpdate(this.doc, diff, this);
      this.retry = 0;
      this.setStatus("synced");
      void this.listen();
    } catch {
      this.scheduleReconnect();
    }
  }

  private async ok(p: Promise<Response>): Promise<Response> {
    const r = await p;
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return r;
  }

  private scheduleReconnect(): void {
    if (this.destroyed) return;
    this.setStatus("offline");
    const delay = Math.min(30_000, 1000 * 2 ** this.retry++) * (0.8 + Math.random() * 0.4);
    setTimeout(() => void this.connect(), delay);
  }

  /** SSE over fetch, so bearer headers work too. */
  private async listen(): Promise<void> {
    this.stream?.abort();
    const ctrl = new AbortController();
    this.stream = ctrl;
    try {
      const r = await this.req(`/canvas/${this.docId}/events`, {
        signal: ctrl.signal,
        headers: { accept: "text/event-stream" },
      });
      if (!r.ok || !r.body) throw new Error("no stream");
      const reader = r.body.pipeThrough(new TextDecoderStream()).getReader();
      let buf = "";
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        buf += value;
        let i: number;
        while ((i = buf.indexOf("\n\n")) >= 0) {
          const chunk = buf.slice(0, i);
          buf = buf.slice(i + 2);
          const event = /^event: (.*)$/m.exec(chunk)?.[1];
          const data = /^data: (.*)$/m.exec(chunk)?.[1];
          if (event === "update" && data) {
            const msg = JSON.parse(data) as { update: string; clientId: string | null };
            if (msg.clientId !== this.clientId) Y.applyUpdate(this.doc, fromB64(msg.update), this);
          }
        }
      }
    } catch {
      /* aborted or dropped */
    }
    if (!ctrl.signal.aborted) this.scheduleReconnect();
  }

  private readonly onLocal = (update: Uint8Array, origin: unknown) => {
    if (origin === this) return;
    this.pending = this.pending ? Y.mergeUpdates([this.pending, update]) : update;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.flush(), this.opts.debounceMs ?? 250);
  };

  private async flush(): Promise<void> {
    const u = this.pending;
    if (!u || !this.docId || this.status !== "synced") return;
    this.pending = null;
    try {
      await this.post(u);
    } catch {
      // Keep it; the next connect sends the full difference anyway.
      this.pending = this.pending ? Y.mergeUpdates([u, this.pending]) : u;
      this.stream?.abort();
      this.scheduleReconnect();
    }
  }

  private async post(u: Uint8Array): Promise<void> {
    await this.ok(
      this.req(`/canvas/${this.docId}/updates`, {
        method: "POST",
        body: u as BufferSource,
        headers: { "content-type": "application/octet-stream", "x-client-id": this.clientId },
      }),
    );
  }
}
