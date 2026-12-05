import clsx from "clsx";
import { CalendarDays, CircleDot, Folder, Inbox, ListChecks, Plus, Settings } from "lucide-react";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, NavLink } from "react-router";
import { useInbox, useToday } from "../lib/inbox.js";
import { useDesktop } from "../lib/layout.js";
import { useTelegramBackButton } from "../lib/miniapp.js";

const TABS = [
  { to: "/", key: "now", Icon: CircleDot },
  { to: "/inbox", key: "inbox", Icon: Inbox },
  { to: "/today", key: "today", Icon: CalendarDays },
  { to: "/tasks", key: "tasks", Icon: ListChecks },
  { to: "/projects", key: "projects", Icon: Folder },
  { to: "/settings", key: "settings", Icon: Settings },
] as const;

export function Shell({ children }: { children: ReactNode }) {
  const { t } = useTranslation();
  const desktop = useDesktop();
  useTelegramBackButton();
  return (
    <div className="mx-auto flex min-h-dvh max-w-xl flex-col desk:grid desk:max-w-none desk:grid-cols-[15rem_minmax(0,1fr)]">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:absolute focus:start-4 focus:top-4 focus:z-30"
      >
        {t("skip")}
      </a>
      {desktop && <SideNav />}
      <main id="main" className="safe-top flex flex-1 flex-col px-5 desk:min-h-dvh desk:px-10">
        {children}
      </main>
      {!desktop && (
        <nav
          aria-label="Main"
          className="safe-bottom sticky bottom-0 grid grid-cols-6 border-t border-line bg-canvas/95 px-1 pt-2 backdrop-blur"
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
      )}
    </div>
  );
}

/** Desktop navigation: a quiet column with the counts that matter at a glance. */
function SideNav() {
  const { t } = useTranslation();
  const inbox = useInbox();
  const today = useToday();
  const picks = today.data?.picks ?? [];
  const counts: Record<string, string | undefined> = {
    inbox: inbox.data?.items.length ? String(inbox.data.items.length) : undefined,
    today: picks.length
      ? `${picks.filter((p) => p.status === "done").length} / ${picks.length}`
      : undefined,
  };

  return (
    <aside className="sticky top-0 flex h-dvh flex-col border-e border-line px-4 pb-5 pt-7">
      <div className="flex items-center gap-2.5 px-3 pb-6">
        <img src="/favicon.svg" alt="" width={26} height={26} />
        <span className="text-[1.0625rem] font-semibold tracking-tight">nutstash</span>
      </div>
      <Link
        to="/tasks#new"
        className="mb-4 flex min-h-10 items-center gap-2.5 rounded-card border border-line px-3 text-ui font-medium transition-colors duration-150 hover:bg-tint"
      >
        <Plus aria-hidden size={16} strokeWidth={1.8} />
        {t("nav.newTask")}
      </Link>
      <nav aria-label="Main" className="flex flex-1 flex-col gap-0.5">
        {TABS.map(({ to, key, Icon }) => (
          <NavLink
            key={to}
            to={to}
            end
            className={({ isActive }) =>
              clsx(
                "flex min-h-10 items-center gap-3 rounded-card px-3 text-ui transition-colors duration-150",
                key === "settings" && "mt-auto",
                isActive ? "bg-tint font-semibold text-ink" : "text-ink-2 hover:text-ink",
              )
            }
          >
            <Icon aria-hidden size={18} strokeWidth={1.6} className="shrink-0" />
            {t(`nav.${key}`)}
            {counts[key] && (
              <span className="ms-auto text-micro font-normal tabular-nums text-ink-3">
                {counts[key]}
              </span>
            )}
          </NavLink>
        ))}
      </nav>
    </aside>
  );
}
