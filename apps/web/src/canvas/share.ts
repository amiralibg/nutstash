import type { CaptureRequest, CaptureResponse } from "@wisp/shared";
import { api } from "../lib/api.js";
import { prepareImage } from "./types/image.js";

const SHARE_CACHE = "wisp-share";

interface Shared {
  title: string;
  text: string;
  url: string;
  files: { key: string; name: string }[];
}

/**
 * One text capture from a share: the text with the link on its own line. A page shared as
 * just a title and a link sends the bare link, which the server turns into a link card.
 */
export function shareText(s: Pick<Shared, "title" | "text" | "url">): string {
  const body = s.text.trim();
  const url = s.url.trim();
  if (!url) return body || s.title.trim();
  if (body.includes(url)) return body;
  return body ? `${body}\n${url}` : url;
}

/** The share id in the address (`/?share=…`), if this page was opened by the share target. */
export function pendingShare(): string | null {
  return new URLSearchParams(location.search).get("share");
}

/**
 * Sends what the service worker stashed to `/api/capture`, then clears it and the address.
 * Returns the item ids that received something (empty when nothing was there).
 */
export async function consumeShare(id: string): Promise<string[]> {
  const clean = () => {
    const u = new URL(location.href);
    u.searchParams.delete("share");
    history.replaceState(history.state, "", u.pathname + u.search + u.hash);
  };
  if (id === "failed" || !("caches" in window)) {
    clean();
    return [];
  }
  const cache = await caches.open(SHARE_CACHE);
  const metaRes = await cache.match(`/share-inbox/${id}`);
  if (!metaRes) {
    clean();
    return [];
  }
  const meta = (await metaRes.json()) as Shared;
  const send = (body: CaptureRequest) => api<CaptureResponse>("/capture", { method: "POST", body });
  const ids: string[] = [];
  const text = shareText(meta);
  for (const f of meta.files) {
    const res = await cache.match(f.key);
    const img = res && (await prepareImage(await res.blob()));
    if (img) {
      const r = await send({
        kind: "image",
        variants: img.variants,
        w: img.width,
        h: img.height,
        caption: meta.files.length === 1 ? text : "",
        source: "share",
      });
      ids.push(r.itemId);
    }
    await cache.delete(f.key);
  }
  if (text && meta.files.length !== 1) {
    const r = await send({ kind: "text", text, source: "share" });
    if (!r.onlyMemory) ids.push(r.itemId);
  }
  await cache.delete(`/share-inbox/${id}`);
  clean();
  return ids;
}
