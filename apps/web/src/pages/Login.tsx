import type { Me } from "@nutstash/shared";
import { useEffect, useRef, useState } from "react";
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

  const devLogin = () =>
    api<Me>("/auth/dev", { method: "POST", body: {} })
      .then(signedIn)
      .catch(() => setError(t("login.failed")));

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-6 px-6">
      <img src="/favicon.svg" alt="" width={56} height={56} className="rounded-card" />
      <h1 className="text-display font-semibold">{t("login.title")}</h1>
      <p className="text-body text-ink-2 text-pretty">{t("login.body")}</p>
      <div ref={widget} className="min-h-12" />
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
