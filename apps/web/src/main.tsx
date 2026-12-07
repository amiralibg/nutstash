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

const root = document.getElementById("root");
if (!root) throw new Error("Missing #root element");

createRoot(root).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
