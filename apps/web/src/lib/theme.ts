const KEY = "wisp:theme";

/** "dark" unless light was picked on the canvas (the system setting is ignored on purpose). */
export function preferredTheme(): "dark" | "light" {
  try {
    return localStorage.getItem(KEY) === "light" ? "light" : "dark";
  } catch {
    return "dark";
  }
}

export function applyTheme(): void {
  document.documentElement.dataset.theme = preferredTheme();
}
