/* global self, caches */
// Wisp's service worker. Two jobs: catch the share target's POST (keep what was shared in
// Cache Storage and open the canvas, which sends it to /api/capture), and show reminders
// sent by web push. Nothing else is cached; the app itself always comes from the network.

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

// Reminders: { title, body, tag, url } from the server's notifier.
self.addEventListener("push", (event) => {
  let data;
  try {
    data = event.data ? event.data.json() : {};
  } catch {
    data = { body: event.data ? event.data.text() : "" };
  }
  event.waitUntil(
    self.registration.showNotification(data.title || "Wisp", {
      body: data.body || "",
      tag: data.tag,
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      data: { url: data.url || "/" },
    }),
  );
});

// A click opens the canvas on that item, in an open Wisp tab if there is one.
self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = new URL(event.notification.data?.url || "/", self.location.origin).href;
  event.waitUntil(
    self.clients.matchAll({ type: "window", includeUncontrolled: true }).then((tabs) => {
      const tab = tabs.find((c) => new URL(c.url).origin === self.location.origin);
      if (tab) return tab.navigate(url).then((c) => (c || tab).focus());
      return self.clients.openWindow(url);
    }),
  );
});
