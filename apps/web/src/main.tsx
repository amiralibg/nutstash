import "@fontsource-variable/inter";
import "./styles.css";
import "./i18n/index.js";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import { trackInputMode } from "./lib/input-mode.js";
import { applyTheme } from "./lib/theme.js";

applyTheme();
trackInputMode();

// Only for the share target (see public/sw.js). Not in dev, where it would get in the way.
if (import.meta.env.PROD && "serviceWorker" in navigator) {
  void navigator.serviceWorker.register("/sw.js").catch(() => {});
}

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
