import clsx from "clsx";
import { CalendarDays, CircleDot, Folder, Inbox, Settings } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { NavLink } from "react-router";
import { useTelegramBackButton } from "../lib/miniapp.js";

const TABS = [
  { to: "/", key: "now", Icon: CircleDot },
  { to: "/inbox", key: "inbox", Icon: Inbox },
  { to: "/today", key: "today", Icon: CalendarDays },
  { to: "/projects", key: "projects", Icon: Folder },
  { to: "/settings", key: "settings", Icon: Settings },
] as const;

export function Shell({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  useTelegramBackButton();
  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-4"
      >
        {t("skip")}
      </a>
      <main id="main" className="safe-top flex flex-1 flex-col px-5">
        {children}
      </main>
      <nav
        aria-label="Main"
        className="safe-bottom sticky bottom-0 grid grid-cols-5 border-t border-line bg-canvas/95 px-1 pt-2 backdrop-blur"
      >
        {TABS.map(({ to, key, Icon }) => (
          <NavLink
            key={to}
            to={to}
            end
            className={({ isActive }) =>
              clsx(
                "flex min-h-11 flex-col items-center justify-center gap-1 text-micro",
                isActive ? "font-semibold text-ink" : "text-ink-3",
              )
            }
          >
            <Icon aria-hidden size={20} strokeWidth={1.6} />
            {t(`nav.${key}`)}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
