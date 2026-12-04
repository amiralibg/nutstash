/**
 * Track whether the person last used a keyboard or a pointer, as `data-input` on <html>.
 * Focus rings show only in keyboard mode: browsers (and Telegram's webviews) disagree on
 * when `:focus-visible` matches, especially after a tap or programmatic focus.
 */
export function trackInputMode(root: HTMLElement = document.documentElement) {
  const set = (mode: "keyboard" | "pointer") => {
    if (root.dataset.input !== mode) root.dataset.input = mode;
  };
  const onKey = (e: KeyboardEvent) => {
    if (!["Shift", "Control", "Alt", "Meta"].includes(e.key)) set("keyboard");
  };
  const onPointer = () => set("pointer");
  window.addEventListener("keydown", onKey, true);
  window.addEventListener("pointerdown", onPointer, true);
  return () => {
    window.removeEventListener("keydown", onKey, true);
    window.removeEventListener("pointerdown", onPointer, true);
  };
}
