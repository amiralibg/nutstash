import { describe, expect, it } from "vitest";
import { bareUrl, fetchPreview, isPrivateAddress } from "./link-preview.js";

describe("link previews", () => {
  it("knows private addresses", () => {
    for (const ip of [
      "127.0.0.1",
      "10.1.2.3",
      "192.168.0.1",
      "172.20.0.1",
      "169.254.1.1",
      "::1",
      "fd00::1",
      "::ffff:127.0.0.1",
      "100.64.0.1",
    ])
      expect(isPrivateAddress(ip)).toBe(true);
    for (const ip of ["1.1.1.1", "93.184.216.34", "2606:4700::1111"])
      expect(isPrivateAddress(ip)).toBe(false);
  });

  it("refuses local targets before fetching", async () => {
    let called = false;
    const f = (async () => {
      called = true;
      return new Response("");
    }) as unknown as typeof fetch;
    expect(await fetchPreview("http://127.0.0.1/admin", f)).toBeNull();
    expect(await fetchPreview("http://localhost:8000/health", f)).toBeNull();
    expect(await fetchPreview("file:///etc/passwd", f)).toBeNull();
    expect(called).toBe(false);
  });

  it("reads Open Graph tags from a public page", async () => {
    const html = `<html><head><title>Fallback</title><meta property="og:title" content="Tea &amp; biscuits"><meta name="description" content="A guide"><meta property="og:image" content="https://cdn.example/x.png"></head></html>`;
    const f = (async () =>
      new Response(html, {
        headers: { "content-type": "text/html; charset=utf-8" },
      })) as unknown as typeof fetch;
    expect(await fetchPreview("https://1.1.1.1/post", f)).toEqual({
      url: "https://1.1.1.1/post",
      title: "Tea & biscuits",
      description: "A guide",
      site: "1.1.1.1",
      image: "https://cdn.example/x.png",
    });
  });

  it("re-checks redirects", async () => {
    const f = (async () =>
      new Response(null, {
        status: 302,
        headers: { location: "http://10.0.0.5/" },
      })) as unknown as typeof fetch;
    expect(await fetchPreview("https://1.1.1.1/r", f)).toBeNull();
  });

  it("spots a bare URL", () => {
    expect(bareUrl(" https://example.com/a?b=1 ")).toBe("https://example.com/a?b=1");
    expect(bareUrl("read https://example.com later")).toBeNull();
  });
});
