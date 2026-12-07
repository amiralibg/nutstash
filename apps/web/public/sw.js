/* global self, caches */
// Wisp's service worker. It does one thing: catch the share target's POST, keep what was
// shared in Cache Storage, and open the canvas, which sends it to /api/capture.
// Nothing else is cached; the app itself always comes from the network.

const SHARE_CACHE = "wisp-share";

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("fetch", (event) => {
  const url = new URL(event.request.url);
  if (event.request.method === "POST" && url.pathname === "/share") {
    event.respondWith(stash(event.request));
  }
});

async function stash(request) {
  const id = crypto.randomUUID();
  try {
    const form = await request.formData();
    const cache = await caches.open(SHARE_CACHE);
    const text = (name) => String(form.get(name) ?? "");
    const meta = { title: text("title"), text: text("text"), url: text("url"), files: [] };
    let i = 0;
    for (const file of form.getAll("files")) {
      if (!(file instanceof File) || !file.size || !file.type.startsWith("image/")) continue;
      const key = `/share-inbox/${id}/${i++}`;
      await cache.put(key, new Response(file, { headers: { "content-type": file.type } }));
      meta.files.push({ key, name: file.name });
    }
    await cache.put(`/share-inbox/${id}`, Response.json(meta));
    return Response.redirect(`/?share=${id}`, 303);
  } catch {
    return Response.redirect("/?share=failed", 303);
  }
}
