import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { connection } from "../lib/server.js";
import {
  autostartState,
  getHotkey,
  hideCapture,
  onCaptureOpen,
  openMain,
  setAutostart,
} from "./bridge.js";
import { capture, flushQueue } from "./capture-queue.js";
import "./desktop.css";

type Status = "idle" | "sending" | "sent" | "queued" | "error" | "offer";

/** "Control+Alt+Space" → "⌃⌥Space" on macOS, "Ctrl+Alt+Space" elsewhere. */
export function prettyHotkey(accel: string, mac: boolean): string {
  const parts = accel.split("+");
  if (!mac) return parts.map((p) => (p === "Control" ? "Ctrl" : p)).join("+");
  const sym: Record<string, string> = {
    Control: "⌃",
    Alt: "⌥",
    Option: "⌥",
    Shift: "⇧",
    Command: "⌘",
    CommandOrControl: "⌘",
    Super: "⌘",
  };
  return parts.map((p) => sym[p] ?? p).join("");
}

/**
 * The quick-capture window (⌃⌥Space): one box, Enter sends it to the Inbox, Esc closes.
 * Offline captures wait in local storage and go out when the server is back.
 */
export function Capture() {
  const { t } = useTranslation();
  const box = useRef<HTMLTextAreaElement>(null);
  const [text, setText] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState("");
  const [hotkey, setHotkey] = useState("");
  const connected = !!connection().token;
  const mac = document.documentElement.dataset.platform === "macos";

  useEffect(() => {
    void getHotkey().then((h) => setHotkey(prettyHotkey(h, mac)));
    void flushQueue();
    const online = () => void flushQueue();
    addEventListener("online", online);
    let off = () => {};
    void onCaptureOpen(() => {
      setStatus("idle");
      setError("");
      box.current?.focus();
      void flushQueue();
    }).then((u) => (off = u));
    return () => {
      removeEventListener("online", online);
      off();
    };
  }, [mac]);

  const close = () => {
    setStatus("idle");
    void hideCapture();
  };

  const submit = async () => {
    const value = text.trim();
    if (!value || status === "sending") return;
    setStatus("sending");
    try {
      const r = await capture(value);
      setText("");
      const auto = await autostartState().catch(() => ({ enabled: false, offered: true }));
      if (!auto.offered && !auto.enabled) return setStatus("offer");
      setStatus(r);
      setTimeout(close, r === "sent" ? 700 : 1600);
    } catch (err) {
      setError((err as Error).message);
      setStatus("error");
    }
  };

  if (!connected) {
    return (
      <main className="capture">
        <p>{t("desktop.captureConnect")}</p>
        <div className="row">
          <button type="button" className="primary" onClick={() => void openMain()}>
            {t("desktop.openWisp")}
          </button>
        </div>
      </main>
    );
  }

  return (
    <main className="capture" data-tauri-drag-region>
      <textarea
        ref={box}
        autoFocus
        rows={2}
        dir="auto"
        value={text}
        aria-label={t("desktop.captureLabel")}
        placeholder={t("desktop.capturePlaceholder")}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Escape") return close();
          if (e.key === "Enter" && !e.shiftKey) {
            e.preventDefault();
            void submit();
          }
        }}
      />
      <div className="row" role="status">
        {status === "offer" ? (
          <>
            <span>{t("desktop.autostartOffer")}</span>
            <button
              type="button"
              className="primary"
              onClick={() => void setAutostart(true).finally(close)}
            >
              {t("desktop.autostartYes")}
            </button>
            <button type="button" onClick={() => void setAutostart(false).finally(close)}>
              {t("desktop.autostartNo")}
            </button>
          </>
        ) : status === "sent" ? (
          <span>{t("desktop.captured")}</span>
        ) : status === "queued" ? (
          <span>{t("desktop.queued")}</span>
        ) : status === "error" ? (
          <span>{error}</span>
        ) : (
          <span className="hint">{t("desktop.captureHint", { hotkey })}</span>
        )}
      </div>
    </main>
  );
}
