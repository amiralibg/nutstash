import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export interface LinkPreview {
  url: string;
  title: string;
  description: string;
  site: string;
  image: string | null;
}

const MAX_BYTES = 512 * 1024;
const TIMEOUT_MS = 4000;

/** True for loopback, private, link-local and other non-public addresses. */
export function isPrivateAddress(ip: string): boolean {
  if (isIP(ip) === 6) {
    const v = ip.toLowerCase();
    if (
      v === "::1" ||
      v === "::" ||
      v.startsWith("fc") ||
      v.startsWith("fd") ||
      v.startsWith("fe80")
    )
      return true;
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(v);
    return mapped ? isPrivateAddress(mapped[1]!) : false;
  }
  const [a, b] = ip.split(".").map(Number) as [number, number];
  return (
    a === 10 ||
    a === 127 ||
    a === 0 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127) ||
    a >= 224
  );
}

const decode = (s: string) =>
  s
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Number(n)))
    .trim();

function meta(html: string, names: string[]): string | null {
  for (const name of names) {
    const re = new RegExp(`<meta[^>]+(?:property|name)=["']${name}["'][^>]*>`, "i");
    const tag = re.exec(html)?.[0];
    const content = tag && /content=["']([^"']*)["']/i.exec(tag)?.[1];
    if (content) return decode(content);
  }
  return null;
}

/** A single URL with nothing else, as a link capture. */
export function bareUrl(text: string): string | null {
  const t = text.trim();
  if (!/^https?:\/\/\S+$/i.test(t)) return null;
  try {
    return new URL(t).toString();
  } catch {
    return null;
  }
}

/**
 * Reads a page's title and Open Graph tags. Only http(s) to public addresses, at most 512 KB,
 * 4 seconds, no more than 3 redirects (each re-checked). Returns null when anything is off.
 */
export async function fetchPreview(
  raw: string,
  fetchImpl: typeof fetch = fetch,
): Promise<LinkPreview | null> {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return null;
  }
  for (let hop = 0; hop < 4; hop++) {
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (url.username || url.password) return null;
    const host = url.hostname.replace(/^\[|\]$/g, "");
    const addrs = isIP(host)
      ? [host]
      : (await lookup(host, { all: true }).catch(() => [])).map((a) => a.address);
    if (!addrs.length || addrs.some(isPrivateAddress)) return null;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const res = await fetchImpl(url, {
        redirect: "manual",
        signal: ctrl.signal,
        headers: { "user-agent": "WispLinkPreview/1.0", accept: "text/html" },
      });
      if (res.status >= 300 && res.status < 400) {
        const next = res.headers.get("location");
        if (!next) return null;
        url = new URL(next, url);
        continue;
      }
      if (!res.ok || !(res.headers.get("content-type") ?? "").includes("html") || !res.body)
        return null;
      const reader = res.body.getReader();
      const chunks: Uint8Array[] = [];
      let size = 0;
      while (size < MAX_BYTES) {
        const { value, done } = await reader.read();
        if (done) break;
        chunks.push(value);
        size += value.byteLength;
      }
      void reader.cancel().catch(() => {});
      const html = new TextDecoder().decode(Buffer.concat(chunks)).slice(0, MAX_BYTES);
      const title =
        meta(html, ["og:title", "twitter:title"]) ??
        decode(/<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] ?? "") ??
        "";
      const image = meta(html, ["og:image", "twitter:image"]);
      return {
        url: url.toString(),
        title: (title || url.hostname).slice(0, 200),
        description: (
          meta(html, ["og:description", "description", "twitter:description"]) ?? ""
        ).slice(0, 300),
        site: (meta(html, ["og:site_name"]) ?? url.hostname.replace(/^www\./, "")).slice(0, 80),
        image: image && /^https:\/\//.test(image) ? new URL(image, url).toString() : null,
      };
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }
  return null;
}
