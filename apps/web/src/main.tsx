import "@fontsource-variable/inter";
import "./styles.css";
import "./i18n/index.js";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import { trackInputMode } from "./lib/input-mode.js";
import { isDesktop } from "./desktop/bridge.js";
import { applyTheme } from "./lib/theme.js";

applyTheme();
trackInputMode();

// Only for the share target (see public/sw.js). Not in dev, where it would get in the way,
// and not in the desktop app, which has its own capture.
if (import.meta.env.PROD && "serviceWorker" in navigator && !isDesktop()) {
  void navigator.serviceWorker.register("/sw.js").catch(() => {});
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

// The desktop shell first loads the paired server and token from the keychain.
if (isDesktop()) await (await import("./desktop/init.js")).initDesktop();

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
