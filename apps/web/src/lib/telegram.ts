// Minimal typing for the parts of Telegram's Mini App bridge we use.
// https://core.telegram.org/bots/webapps
type BottomButton = {
  setParams(params: {
    text?: string;
    color?: string;
    text_color?: string;
    is_visible?: boolean;
    is_active?: boolean;
    has_shine_effect?: boolean;
  }): void;
  onClick(cb: () => void): void;
  offClick(cb: () => void): void;
  show(): void;
  hide(): void;
};

export type TelegramWebApp = {
  initData: string;
  version: string;
  platform: string;
  colorScheme: "light" | "dark";
  themeParams: Record<string, string | undefined>;
  isFullscreen?: boolean;
  ready(): void;
  expand(): void;
  requestFullscreen?: () => void;
  exitFullscreen?: () => void;
  isVersionAtLeast(version: string): boolean;
  onEvent(event: string, cb: () => void): void;
  offEvent(event: string, cb: () => void): void;
  setHeaderColor?: (color: string) => void;
  setBackgroundColor?: (color: string) => void;
  setBottomBarColor?: (color: string) => void;
  MainButton: BottomButton;
  SecondaryButton?: BottomButton & {
    setParams(params: { position?: "left" | "right" | "top" | "bottom" }): void;
  };
  BackButton: {
    show(): void;
    hide(): void;
    onClick(cb: () => void): void;
    offClick(cb: () => void): void;
  };
  HapticFeedback?: {
    impactOccurred(style: "light" | "medium" | "heavy" | "rigid" | "soft"): void;
    notificationOccurred(type: "error" | "success" | "warning"): void;
    selectionChanged(): void;
  };
  addToHomeScreen?: () => void;
  checkHomeScreenStatus?: (
    cb: (status: "unsupported" | "unknown" | "added" | "missed") => void,
  ) => void;
  CloudStorage?: {
    getItem(key: string, cb: (err: string | null, value?: string) => void): void;
    setItem(key: string, value: string, cb?: (err: string | null, ok?: boolean) => void): void;
  };
};

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

/** The Mini App bridge, only when actually running inside Telegram. */
export function telegram(): TelegramWebApp | undefined {
  const app = window.Telegram?.WebApp;
  return app && app.initData ? app : undefined;
}

export const haptic = {
  success: () => telegram()?.HapticFeedback?.notificationOccurred("success"),
  tap: () => telegram()?.HapticFeedback?.impactOccurred("light"),
  select: () => telegram()?.HapticFeedback?.selectionChanged(),
};
