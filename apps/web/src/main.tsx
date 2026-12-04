import "@fontsource-variable/inter";
import "./styles.css";
import "./i18n/index.js";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "./App.js";
import { trackInputMode } from "./lib/input-mode.js";
import { markClient } from "./lib/layout.js";
import { restoreFullscreen } from "./lib/miniapp.js";
import { applyTheme } from "./lib/theme.js";
import { telegram } from "./lib/telegram.js";

applyTheme();
trackInputMode();
markClient();
const tg = telegram();
tg?.ready();
tg?.expand();
void restoreFullscreen();

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
