import * as Popover from "@radix-ui/react-popover";
import clsx from "clsx";
import { CalendarDays, ChevronLeft, ChevronRight, Clock, X } from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";
import { useTranslation } from "react-i18next";

/** A day (YYYY-MM-DD) and, only if the person wants one, a time (HH:MM). */
export type DateValue = { date: string; time: string | null };

// Dates are plain YYYY-MM-DD strings; arithmetic goes through UTC so no timezone leaks in.
const toDate = (s: string) => new Date(`${s}T00:00:00Z`);
const toKey = (d: Date) => d.toISOString().slice(0, 10);
export const addDays = (s: string, n: number) => toKey(new Date(toDate(s).getTime() + n * 864e5));
const weekday = (s: string) => (toDate(s).getUTCDay() + 6) % 7; // Monday = 0

const fmt = (s: string, o: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...o }).format(toDate(s));

/** "Today", "Tomorrow", "Tue 8 Dec", plus ", 17:00" when there is a time. */
export function dateLabel(value: DateValue, today: string): string {
  const day =
    value.date === today
      ? "Today"
      : value.date === addDays(today, 1)
        ? "Tomorrow"
        : fmt(value.date, {
            weekday: "short",
            day: "numeric",
            month: "short",
            ...(value.date.slice(0, 4) !== today.slice(0, 4) && { year: "numeric" }),
          });
  return value.time ? `${day}, ${value.time}` : day;
}

/** Six weeks starting on the Monday on or before the 1st, so every month has the same height. */
function monthGrid(month: string) {
  const first = `${month}-01`;
  const start = addDays(first, -weekday(first));
  return Array.from({ length: 42 }, (_, i) => addDays(start, i));
}

export function DatePicker({
  id,
  value,
  onChange,
  today,
}: {
  id: string;
  value: DateValue | null;
  onChange: (value: DateValue | null) => void;
  /** Today in the user's timezone (YYYY-MM-DD). */
  today: string;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState((value?.date ?? today).slice(0, 7));
  const [focus, setFocus] = useState(value?.date ?? today);
  const grid = useRef<HTMLDivElement>(null);
  // Inside a modal <dialog> everything outside it is inert, so the popover renders in the dialog.
  const [container, setContainer] = useState<HTMLElement | null>(null);
  const days = monthGrid(month);

  const pick = (date: string) => onChange({ date, time: value?.time ?? null });
  const shiftMonth = (n: number) => {
    const d = toDate(`${month}-01`);
    d.setUTCMonth(d.getUTCMonth() + n);
    setMonth(toKey(d).slice(0, 7));
  };
  const moveFocus = (next: string) => {
    setFocus(next);
    if (next.slice(0, 7) !== month) setMonth(next.slice(0, 7));
    requestAnimationFrame(() =>
      grid.current?.querySelector<HTMLButtonElement>(`[data-day="${next}"]`)?.focus(),
    );
  };
  const onGridKey = (e: KeyboardEvent) => {
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: -7, ArrowDown: 7 }[e.key];
    if (step === undefined) return;
    e.preventDefault();
    moveFocus(addDays(focus, step));
  };

  const saturday = addDays(today, (5 - weekday(today) + 7) % 7); // today, if it is Saturday
  const monday = addDays(today, 7 - weekday(today));
  const quick = [
    { key: "today", date: today },
    { key: "tomorrow", date: addDays(today, 1) },
    { key: "weekend", date: saturday },
    { key: "nextWeek", date: monday },
  ] as const;

  return (
    <Popover.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (o) {
          setMonth((value?.date ?? today).slice(0, 7));
          setFocus(value?.date ?? today);
        }
      }}
    >
      <div className="flex items-center gap-1">
        <Popover.Trigger
          ref={(el) => setContainer(el?.closest("dialog") ?? null)}
          id={id}
          className={clsx(
            "flex min-h-11 min-w-0 flex-1 items-center gap-2.5 rounded-card border border-line bg-canvas px-3 text-start text-body",
            "transition-colors duration-150 hover:bg-tint data-[state=open]:bg-tint",
          )}
        >
          <CalendarDays aria-hidden size={17} strokeWidth={1.7} className="shrink-0 text-ink-3" />
          <span className={clsx("truncate", !value && "text-ink-3")}>
            {value ? dateLabel(value, today) : t("date.none")}
          </span>
        </Popover.Trigger>
        {value && (
          <button
            type="button"
            aria-label={t("date.clear")}
            onClick={() => onChange(null)}
            className="grid size-11 shrink-0 place-items-center rounded-card text-ink-3 hover:bg-tint hover:text-ink"
          >
            <X aria-hidden size={16} />
          </button>
        )}
      </div>
      <Popover.Portal container={container ?? undefined}>
        <Popover.Content
          align="start"
          sideOffset={6}
          collisionPadding={12}
          className="z-50 w-[19.5rem] rounded-card border border-line bg-surface p-3 text-ink motion-safe:animate-[select-in_140ms_ease-out]"
        >
          <div className="flex flex-wrap gap-1.5">
            {quick.map((q) => (
              <button
                key={q.key}
                type="button"
                onClick={() => {
                  pick(q.date);
                  setOpen(false);
                }}
                className={clsx(
                  "min-h-8 rounded-pill border px-2.5 text-caption transition-colors duration-150",
                  value?.date === q.date
                    ? "border-ink bg-ink text-canvas"
                    : "border-line hover:bg-tint",
                )}
              >
                {t(`date.quick.${q.key}`)}
              </button>
            ))}
          </div>

          <div className="mt-3 flex items-center justify-between">
            <button
              type="button"
              aria-label={t("date.prevMonth")}
              onClick={() => shiftMonth(-1)}
              className="grid size-9 place-items-center rounded-pill text-ink-2 hover:bg-tint"
            >
              <ChevronLeft aria-hidden size={17} className="rtl:rotate-180" />
            </button>
            <span className="text-ui font-semibold" aria-live="polite">
              {fmt(`${month}-01`, { month: "long", year: "numeric" })}
            </span>
            <button
              type="button"
              aria-label={t("date.nextMonth")}
              onClick={() => shiftMonth(1)}
              className="grid size-9 place-items-center rounded-pill text-ink-2 hover:bg-tint"
            >
              <ChevronRight aria-hidden size={17} className="rtl:rotate-180" />
            </button>
          </div>

          <div className="mt-1 grid grid-cols-7 text-center text-micro text-ink-3" aria-hidden>
            {days.slice(0, 7).map((d) => (
              <span key={d} className="py-1">
                {fmt(d, { weekday: "narrow" })}
              </span>
            ))}
          </div>
          <div ref={grid} role="grid" className="grid grid-cols-7 gap-y-0.5" onKeyDown={onGridKey}>
            {days.map((d) => {
              const selected = value?.date === d;
              const isToday = d === today;
              const outside = d.slice(0, 7) !== month;
              return (
                <button
                  key={d}
                  type="button"
                  data-day={d}
                  tabIndex={d === focus ? 0 : -1}
                  aria-label={fmt(d, { weekday: "long", day: "numeric", month: "long" })}
                  aria-pressed={selected}
                  aria-current={isToday ? "date" : undefined}
                  onClick={() => {
                    setFocus(d);
                    pick(d);
                  }}
                  className={clsx(
                    "mx-auto grid size-9 place-items-center rounded-pill text-ui tabular-nums transition-colors duration-150",
                    selected
                      ? "bg-ink font-semibold text-canvas"
                      : isToday
                        ? "bg-accent-soft font-semibold text-ink hover:bg-accent/30"
                        : outside
                          ? "text-ink-3 hover:bg-tint"
                          : "hover:bg-tint",
                  )}
                >
                  {Number(d.slice(8))}
                </button>
              );
            })}
          </div>

          <div className="mt-3 flex items-center gap-2 border-t border-line pt-3">
            {value?.time ? (
              <>
                <Clock aria-hidden size={16} strokeWidth={1.7} className="text-ink-3" />
                <label htmlFor={`${id}-time`} className="sr-only">
                  {t("date.time")}
                </label>
                <input
                  id={`${id}-time`}
                  type="time"
                  value={value.time}
                  onChange={(e) => e.target.value && onChange({ ...value, time: e.target.value })}
                  className="min-h-9 rounded-card border border-line bg-canvas px-2 text-ui tabular-nums"
                />
                <button
                  type="button"
                  onClick={() => onChange({ ...value, time: null })}
                  className="min-h-9 px-1 text-caption text-ink-2 hover:text-ink"
                >
                  {t("date.removeTime")}
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={!value}
                onClick={() => value && onChange({ ...value, time: "09:00" })}
                className="flex min-h-9 items-center gap-2 text-caption text-ink-2 hover:text-ink disabled:opacity-40"
              >
                <Clock aria-hidden size={16} strokeWidth={1.7} />
                {t("date.addTime")}
              </button>
            )}
            <Popover.Close className="ms-auto min-h-9 rounded-card border border-line px-3 text-caption font-medium hover:bg-tint">
              {t("date.done")}
            </Popover.Close>
          </div>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
