import type { Me } from "@wisp/shared";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "../components/ui.js";
import { api, ApiError } from "../lib/api.js";
import { useConfig, useSignedIn } from "../lib/session.js";

declare global {
  interface Window {
    onTelegramAuth?: (user: Record<string, string | number>) => void;
  }
}

export function Login() {
  const { t } = useTranslation();
  const config = useConfig();
  const signedIn = useSignedIn();
  const widget = useRef<HTMLDivElement>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    const username = config.data?.botUsername;
    const host = widget.current;
    // Telegram only shows the widget on the domain set with /setdomain, never on localhost.
    const local = ["localhost", "127.0.0.1"].includes(location.hostname);
    if (!username || !host || (local && config.data?.devLogin)) return;
    window.onTelegramAuth = (user) => {
      api<Me>("/auth/widget", { method: "POST", body: user })
        .then(signedIn)
        .catch((e: unknown) => setError(e instanceof ApiError ? e.message : t("login.failed")));
    };
    const script = document.createElement("script");
    script.src = "https://telegram.org/js/telegram-widget.js?22";
    script.async = true;
    script.dataset.telegramLogin = username;
    script.dataset.size = "large";
    script.dataset.radius = "14";
    script.dataset.onauth = "onTelegramAuth(user)";
    script.dataset.requestAccess = "write";
    script.onerror = () => setError(t("login.widgetMissing"));
    host.replaceChildren(script);
    return () => host.replaceChildren();
  }, [config.data?.botUsername, config.data?.devLogin, signedIn, t]);

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const passwordLogin = (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    api<Me>("/auth/password", { method: "POST", body: { email, password } })
      .then(signedIn)
      .catch((err: unknown) => setError(err instanceof ApiError ? err.message : t("login.failed")))
      .finally(() => setBusy(false));
  };
  const owner = config.data?.ownerLogin;

  const devLogin = () =>
    api<Me>("/auth/dev", { method: "POST", body: {} })
      .then(signedIn)
      .catch(() => setError(t("login.failed")));

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-6">
      <img src="/favicon.svg" alt="" width={56} height={56} className="rounded-card" />
      <h1 className="text-display font-semibold">{t("login.title")}</h1>
      <p className="text-body text-ink-2 text-pretty">
        {owner ? t("login.bodyOwner") : t("login.body")}
      </p>
      {owner && (
        <form onSubmit={passwordLogin} className="flex flex-col gap-3">
          <label className="flex flex-col gap-1 text-ui text-ink-2">
            {t("login.email")}
            <input
              type="email"
              autoComplete="username"
              required
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="min-h-11 rounded-card border border-line bg-surface px-3 text-body text-ink"
            />
          </label>
          <label className="flex flex-col gap-1 text-ui text-ink-2">
            {t("login.password")}
            <input
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="min-h-11 rounded-card border border-line bg-surface px-3 text-body text-ink"
            />
          </label>
          <Button type="submit" disabled={busy}>
            {t("login.signIn")}
          </Button>
        </form>
      )}
      {owner && config.data?.botUsername && (
        <p className="text-caption text-ink-3">{t("login.or")}</p>
      )}
      <div ref={widget} className={config.data?.botUsername ? "min-h-12" : "hidden"} />
      {error && (
        <p role="alert" className="text-ui text-ink">
          {error}
        </p>
      )}
      {config.data?.devLogin && (
        <div className="flex flex-col gap-2 border-t border-line pt-6">
          <Button onClick={devLogin}>{t("login.dev")}</Button>
          <p className="text-caption text-ink-3">{t("login.devNote")}</p>
        </div>
      )}
    </main>
  );
}
