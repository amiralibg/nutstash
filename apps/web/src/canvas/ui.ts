import { useSyncExternalStore } from "react";

/** Screen state of the canvas page. Not in the document, not synced. */
export interface UiState {
  editingId: string | null;
  /** The one thing is spotlit: everything else dims. */
  spotlight: boolean;
  addOpen: boolean;
  tipsOpen: boolean;
  searchOpen: boolean;
  briefOpen: boolean;
  archiveOpen: boolean;
  hint: string | null;
  /** An item to flash briefly after flying to it. */
  flashId: string | null;
  /** The task popover: which line, and where on screen it opened. */
  taskMenu: { itemId: string; lineId: string; x: number; y: number } | null;
}

let state: UiState = {
  editingId: null,
  spotlight: false,
  addOpen: false,
  tipsOpen: false,
  searchOpen: false,
  briefOpen: true,
  archiveOpen: false,
  hint: null,
  flashId: null,
  taskMenu: null,
};
const subs = new Set<() => void>();

export const ui = {
  get: (): UiState => state,
  set(patch: Partial<UiState>): void {
    state = { ...state, ...patch };
    for (const cb of [...subs]) cb();
  },
  subscribe(cb: () => void): () => void {
    subs.add(cb);
    return () => subs.delete(cb);
  },
};

/** One field of the UI state; re-renders only when it changes. */
export function useUi<K extends keyof UiState>(key: K): UiState[K] {
  return useSyncExternalStore(ui.subscribe, () => state[key]);
}

let hintTimer: ReturnType<typeof setTimeout> | undefined;
/** Shows a short hint above the toolbar. */
export function hint(text: string): void {
  ui.set({ hint: text });
  clearTimeout(hintTimer);
  hintTimer = setTimeout(() => ui.set({ hint: null }), 2400);
}
