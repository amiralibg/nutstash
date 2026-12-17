import type { Point } from "@wisp/canvas-core";
import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";
import { ui, useUi } from "../ui.js";
import { Icon, icons } from "./icons.js";
import { useGrowFrom, usePresence } from "./motion.js";

export interface AddActions {
  text(at: Point): void;
  task(at: Point): void;
  habit(at: Point): void;
  image(): void;
  link(at: Point): void;
  timer(at: Point): void;
  /** Picks a shape tool. */
  tool(id: "rect" | "ellipse" | "arrow"): void;
  /** Tidies the selected loop (or the one at `at`); false when there is none. */
  tidy(at: Point): boolean;
  /** Tidies every loop. */
  tidyAll(): void;
  /** Pins or unpins the selection (pinned things are never pushed aside). */
  pin(): void;
  /** Turns the selected loop (or the one at `at`) into a list, or back. */
  stack(at: Point): void;
  /** Archives all checked `[x]` tasks. */
  archiveDone(): void;
}

const ENTRIES = [
  { key: "text", icon: icons.text },
  { key: "task", icon: icons.task },
  { key: "habit", icon: icons.habit },
  { key: "image", icon: icons.image },
  { key: "timer", icon: icons.timer },
  { key: "link", icon: icons.link },
  { key: "rect", icon: icons.rect },
  { key: "ellipse", icon: icons.ellipse },
  { key: "arrow", icon: icons.arrow },
  { key: "tidy", icon: icons.tidy },
  { key: "tidyAll", icon: icons.tidy },
  { key: "pin", icon: icons.pin },
  { key: "stack", icon: icons.stack },
  { key: "archiveDone", icon: icons.archive },
  { key: "voice", icon: icons.voice, soon: true },
  { key: "calendar", icon: icons.calendar, soon: true },
] as const;

export function AddMenu({ actions, center }: { actions: AddActions; center: () => Point }) {
  const { t } = useTranslation();
  const open = useUi("addOpen");
  const ref = useRef<HTMLDivElement>(null);
  const { mounted, leaving } = usePresence(open);
  useGrowFrom(ref, open);
  useEffect(() => {
    if (!open) return;
    const close = (e: PointerEvent) => {
      if (!(e.target as Element).closest(".addmenu, .toolbar")) ui.set({ addOpen: false });
    };
    document.addEventListener("pointerdown", close);
    ref.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    return () => document.removeEventListener("pointerdown", close);
  }, [open]);
  if (!mounted) return null;
  return (
    <div
      ref={ref}
      className={`wisp-glass addmenu wisp-pop${leaving ? " leaving" : ""}`}
      role="menu"
      aria-label={t("canvas.add.title")}
    >
      <div className="cap">{t("canvas.add.title")}</div>
      {ENTRIES.map((e) => (
        <button
          key={e.key}
          type="button"
          role="menuitem"
          disabled={"soon" in e}
          onClick={() => {
            ui.set({ addOpen: false });
            // The menu is going away: give the keyboard back to the canvas (⌘Z, arrows…).
            document.querySelector<HTMLElement>(".cv-root")?.focus({ preventScroll: true });
            const at = center();
            if (e.key === "text") actions.text(at);
            else if (e.key === "task") actions.task(at);
            else if (e.key === "habit") actions.habit(at);
            else if (e.key === "image") actions.image();
            else if (e.key === "timer") actions.timer(at);
            else if (e.key === "link") actions.link(at);
            else if (e.key === "tidy") actions.tidy(at);
            else if (e.key === "tidyAll") actions.tidyAll();
            else if (e.key === "pin") actions.pin();
            else if (e.key === "stack") actions.stack(at);
            else if (e.key === "archiveDone") actions.archiveDone();
            else if (e.key === "rect" || e.key === "ellipse" || e.key === "arrow")
              actions.tool(e.key);
          }}
        >
          <Icon size={18}>{e.icon}</Icon>
          <span>
            <b>{t(`canvas.add.${e.key}`)}</b>
            <small>{"soon" in e ? t("canvas.add.soon") : t(`canvas.add.${e.key}Desc`)}</small>
          </span>
        </button>
      ))}
    </div>
  );
}
