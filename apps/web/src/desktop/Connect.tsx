import type { Me } from "@wisp/shared";
import { useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui.js";
import { useSignedIn } from "../lib/session.js";
import { setConnection } from "../lib/server.js";
import { detectPlatform, saveConnection } from "./bridge.js";

const NAMES = { macos: "Mac", windows: "Windows PC", linux: "Linux PC", other: "computer" };

/** "https://wisp.example.com/anything" → "https://wisp.example.com"; adds https:// if missing. */
export function normalizeOrigin(raw: string): string | null {
  const t = raw.trim();
  if (!t) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(t) ? t : `https://${t}`);
    return u.origin;
  } catch {
    return null;
  }
}

/**
 * First run of the desktop app: which server, and the pairing code from Settings → Devices
 * on a browser that's already signed in. The token goes to the OS keychain.
 */
export function Connect() {
  const { t } = useTranslation();
  const signedIn = useSignedIn();
  const [server, setServer] = useState("");
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const pair = async (e: FormEvent) => {
    e.preventDefault();
    const origin = normalizeOrigin(server);
    if (!origin) return setError(t("desktop.badServer"));
    setBusy(true);
    setError("");
    try {
      const res = await fetch(`${origin}/api/devices/pair`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          code: code.trim().toUpperCase(),
          name: `Wisp on ${NAMES[detectPlatform()]}`,
        }),
      });
      const data = (await res.json().catch(() => ({}))) as {
        token?: string;
        me?: Me;
        error?: string;
      };
      if (!res.ok || !data.token || !data.me) throw new Error(data.error ?? t("desktop.failed"));
      await saveConnection(origin, data.token);
      setConnection({ origin, token: data.token });
      signedIn(data.me);
    } catch (err) {
      setError(err instanceof TypeError ? t("desktop.unreachable") : (err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-6">
      <img src="/favicon.svg" alt="" width={56} height={56} className="rounded-card" />
      <h1 className="text-display font-semibold">{t("desktop.title")}</h1>
      <p className="text-body text-ink-2 text-pretty">{t("desktop.body")}</p>
      <form onSubmit={(e) => void pair(e)} className="flex flex-col gap-3">
        <label className="flex flex-col gap-1 text-ui text-ink-2">
          {t("desktop.server")}
          <input
            type="url"
            inputMode="url"
            placeholder="https://wisp.example.com"
            required
            autoFocus
            value={server}
            onChange={(e) => setServer(e.target.value)}
            className="min-h-11 rounded-card border border-line bg-surface px-3 text-body text-ink"
          />
        </label>
        <label className="flex flex-col gap-1 text-ui text-ink-2">
          {t("desktop.code")}
          <input
            autoComplete="one-time-code"
            autoCapitalize="characters"
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
            className="min-h-11 rounded-card border border-line bg-surface px-3 text-body tracking-widest text-ink uppercase"
          />
        </label>
        <Button type="submit" disabled={busy}>
          {t("desktop.connect")}
        </Button>
      </form>
      {error && (
        <p role="alert" className="text-ui text-ink">
          {error}
        </p>
      )}
    </main>
  );
}
