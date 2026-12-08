import { api } from "./api.js";

/** Web push works here: a service worker is running and the browser has PushManager. */
export async function pushSupported(): Promise<boolean> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window)) return false;
  return !!(await navigator.serviceWorker.getRegistration().catch(() => undefined));
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = "=".repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

/** Asks for permission, subscribes this browser and registers it. False when refused. */
export async function subscribePush(vapidKey: string): Promise<boolean> {
  if (!(await pushSupported())) return false;
  if ((await Notification.requestPermission()) !== "granted") return false;
  const reg = await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({
      userVisibleOnly: true,
      applicationServerKey: keyBytes(vapidKey),
    }));
  await api("/push/subscriptions", { method: "POST", body: sub.toJSON() });
  return true;
}

/** Stops push on this browser. */
export async function unsubscribePush(): Promise<void> {
  const reg = await navigator.serviceWorker?.getRegistration().catch(() => undefined);
  const sub = await reg?.pushManager.getSubscription();
  if (!sub) return;
  await api("/push/subscriptions", { method: "DELETE", body: { endpoint: sub.endpoint } });
  await sub.unsubscribe();
}
