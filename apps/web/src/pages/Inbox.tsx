import type { ItemsResponse, Task } from "@nutstash/shared";
import clsx from "clsx";
import { Check, RefreshCw, Search, SlidersHorizontal, X } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";
import { Select } from "../components/Select.js";
import { Sheet } from "../components/Sheet.js";
import { TaskEditor } from "../components/TaskEditor.js";
import { useToast } from "../components/Toast.js";
import { Button, Chip, Skeleton } from "../components/ui.js";
import { formatDue, formatMinutes } from "../lib/format.js";
import { useAccept, useCapture, usePatchItem, useToday, useTodayAction } from "../lib/inbox.js";
import { useDesktop } from "../lib/layout.js";
import { useMe } from "../lib/session.js";
import { haptic } from "../lib/telegram.js";
import { useDone, useItems, type ItemsView } from "../lib/tasks.js";

const label = "text-micro uppercase tracking-wide text-ink-3";
const kbd = "rounded-md border border-line px-1.5 py-0.5 font-mono text-micro text-ink-2";
const ENERGY = ["low", "med", "high"] as const;

const typing = (el: EventTarget | null) =>
  el instanceof HTMLElement &&
  (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));

type Filter = { view: ItemsView; areaId: number | null; query: string };
const NO_FILTER: Filter = { view: "open", areaId: null, query: "" };
type Group = { key: string; title: string; items: Task[] };

/**
 * Every task under its area, today's first (marked "Today"), snoozed ones last.
 * A slim line on top shows today's progress, energy and Re-plan.
 * Filters live in a sheet so they take no room until you want them.
 */
export function Inbox() {
  const { t } = useTranslation();
  const desktop = useDesktop();
  const [filter, setFilter] = useState<Filter>(NO_FILTER);
  const [filtering, setFiltering] = useState(false);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const items = useItems(filter.view);
  const today = useToday();
  const patch = usePatchItem();
  const accept = useAccept();
  const data = items.data;

  // Read once per mount: whether something is snoozed doesn't need to tick.
  const [now] = useState(() => Date.now());
  const q = filter.query.trim().toLowerCase();
  const all = (data?.items ?? []).filter(
    (i) =>
      (filter.areaId === null || i.area?.id === filter.areaId) &&
      (!q || i.title.toLowerCase().includes(q) || i.project?.name.toLowerCase().includes(q)),
  );
  const picks = filter.view === "open" ? (today.data?.picks ?? []) : [];
  const planNo = new Map(picks.map((p, i) => [p.id, i + 1]));
  const snoozed = (i: Task) => Boolean(i.snoozedUntil && Date.parse(i.snoozedUntil) > now);
  const activeFilters =
    (filter.view === "done" ? 1 : 0) + (filter.areaId !== null ? 1 : 0) + (q ? 1 : 0);

  // Today's tasks first inside each area, in plan order; the rest keep the server's order.
  const byPlan = (list: Task[]) =>
    [...list].sort((a, b) => (planNo.get(a.id) ?? 99) - (planNo.get(b.id) ?? 99));
  const groups: Group[] = [];
  if (data) {
    const awake = all.filter((i) => !snoozed(i));
    for (const area of data.areas) {
      groups.push({
        key: `area-${area.id}`,
        title: `${area.emoji} ${area.name}`,
        items: byPlan(awake.filter((i) => i.area?.id === area.id)),
      });
    }
    groups.push({
      key: "none",
      title: t("tasks.noArea"),
      // Also catches an area missing from the list, so no task can disappear.
      items: byPlan(awake.filter((i) => !data.areas.some((a) => a.id === i.area?.id))),
    });
    groups.push({ key: "snoozed", title: t("tasks.snoozedGroup"), items: all.filter(snoozed) });
  }
  const order = groups.flatMap((g) => g.items.filter((i) => i.status !== "done"));
  const selected = data?.items.find((i) => i.id === selectedId) ?? null;

  // Desktop triage: j/k move, 1–9 file into an area, Enter accepts a guess.
  useEffect(() => {
    if (!desktop || !data) return;
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector("[data-radix-popper-content-wrapper], dialog[open]")) return;
      const at = order.findIndex((i) => i.id === selectedId);
      if (e.key === "j" || e.key === "ArrowDown") {
        const next = order[Math.min(at + 1, order.length - 1)];
        if (next) setSelectedId(next.id);
      } else if (e.key === "k" || e.key === "ArrowUp") {
        const prev = order[Math.max(at - 1, 0)];
        if (prev) setSelectedId(prev.id);
      } else if (/^[1-9]$/.test(e.key) && selected) {
        const area = data.areas[Number(e.key) - 1];
        if (area) patch.mutate({ id: selected.id, patch: { areaId: area.id } });
      } else if (e.key === "Enter" && selected && !selected.confirmed) {
        accept.mutate(selected.id);
      } else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [desktop, data, order, selected, selectedId, patch, accept]);

  useEffect(() => {
    if (desktop && selectedId)
      document.getElementById(`row-${selectedId}`)?.scrollIntoView({ block: "nearest" });
  }, [desktop, selectedId]);

  const header = (
    <header className={clsx("flex items-center justify-between gap-3", desktop ? "pt-8" : "pt-7")}>
      <h1 className="text-title font-semibold">{t("nav.inbox")}</h1>
      <div className="flex items-center gap-3">
        {desktop && <KeyHints areas={data?.areas.length ?? 0} />}
        <button
          type="button"
          onClick={() => setFiltering(true)}
          aria-haspopup="dialog"
          className={clsx(
            "inline-flex min-h-10 items-center gap-2 rounded-pill border px-3.5 text-ui transition-colors duration-150",
            activeFilters ? "border-ink bg-ink text-canvas" : "border-line hover:bg-tint",
          )}
        >
          <SlidersHorizontal aria-hidden size={15} strokeWidth={1.8} />
          {t("inbox.filter")}
          {activeFilters > 0 && <span className="tabular-nums">· {activeFilters}</span>}
        </button>
      </div>
    </header>
  );

  const body = (
    <>
      {filter.view === "open" && <AddTask />}
      {activeFilters > 0 && (
        <ActiveFilters filter={filter} data={data} onClear={() => setFilter(NO_FILTER)} />
      )}
      {filter.view === "open" && !activeFilters && (
        <TodayLine picks={picks} energy={today.data?.energy ?? null} />
      )}
      {items.isPending && <Skeleton className="mt-6 h-48" />}
      {items.isError && <p className="mt-6 text-body">{t("tasks.error")}</p>}
      {data && order.length === 0 && groups.every((g) => g.items.length === 0) && (
        <p className="mt-8 max-w-[44ch] text-body text-ink-2">
          {activeFilters
            ? filter.view === "done" && !q && filter.areaId === null
              ? t("tasks.emptyDone")
              : t("tasks.noMatch")
            : t("tasks.empty")}
        </p>
      )}
      {groups.map((g) =>
        g.items.length ? (
          <section key={g.key} className="mt-6">
            <h2 className={clsx("mb-1 ms-1", label)}>{g.title}</h2>
            <ul className="flex flex-col">
              {g.items.map((task) => (
                <TaskRow
                  key={task.id}
                  task={task}
                  today={planNo.has(task.id)}
                  sleeping={snoozed(task)}
                  selected={task.id === selectedId}
                  onOpen={() => setSelectedId(task.id)}
                />
              ))}
            </ul>
          </section>
        ) : null,
      )}
      {filtering && (
        <FilterSheet
          data={data}
          filter={filter}
          onApply={(f) => {
            if (f.view !== filter.view) setSelectedId(null);
            setFilter(f);
          }}
          onClose={() => setFiltering(false)}
        />
      )}
    </>
  );

  if (desktop) {
    return (
      <>
        {header}
        <div className="-mx-10 mt-6 grid flex-1 grid-cols-[minmax(0,1fr)_28rem] border-t border-line">
          <div className="border-e border-line px-10 pb-10 pt-1">{body}</div>
          <aside
            aria-label={t("tasks.edit")}
            className="sticky top-0 max-h-dvh self-start overflow-y-auto px-8 pb-10 pt-7"
          >
            {selected && data ? (
              <TaskEditor
                key={`${selected.id}-${selected.status}-${selected.confirmed}`}
                task={selected}
                data={data}
                planned={planNo.has(selected.id)}
                onDone={() => setSelectedId(null)}
              />
            ) : (
              <p className="mt-2 max-w-[32ch] text-body text-ink-3">{t("tasks.pick")}</p>
            )}
          </aside>
        </div>
      </>
    );
  }

  return (
    <div className="pb-8">
      {header}
      {body}
      {selected && data && (
        <Sheet
          key={`${selected.id}-${selected.status}`}
          title={t("tasks.edit")}
          onClose={() => setSelectedId(null)}
        >
          {(close) => (
            <TaskEditor
              task={selected}
              data={data}
              planned={planNo.has(selected.id)}
              onDone={close}
            />
          )}
        </Sheet>
      )}
    </div>
  );
}

function KeyHints({ areas }: { areas: number }) {
  const { t } = useTranslation();
  return (
    <p
      className="flex flex-wrap items-center gap-1.5 text-micro text-ink-3"
      aria-label={t("inbox.keys")}
    >
      <kbd className={kbd}>j</kbd>
      <kbd className={kbd}>k</kbd> {t("inbox.keyMove")}
      {areas > 0 && (
        <>
          <kbd className={clsx(kbd, "ms-2")}>1</kbd>–<kbd className={kbd}>{Math.min(areas, 9)}</kbd>{" "}
          {t("inbox.keyArea")}
        </>
      )}
      <kbd className={clsx(kbd, "ms-2")}>↵</kbd> {t("inbox.keyAccept")}
    </p>
  );
}

/** One quiet line: how today is going, energy, and Re-plan. The tasks stay in their areas. */
function TodayLine({ picks, energy }: { picks: Task[]; energy: "low" | "med" | "high" | null }) {
  const { t } = useTranslation();
  const action = useTodayAction();
  const done = picks.filter((p) => p.status === "done").length;

  return (
    <div className="mt-4 flex items-center gap-2 rounded-card border border-line bg-surface py-1 pe-1 ps-3.5">
      <span aria-hidden className="size-2 shrink-0 rounded-pill bg-accent" />
      <p className="min-w-0 flex-1 truncate text-ui">
        <span className="font-semibold">{t("inbox.today")}</span>{" "}
        <span className="tabular-nums text-ink-2">
          {picks.length
            ? t("today.progressCount", { done, total: picks.length })
            : t("inbox.nothingPlanned")}
        </span>
      </p>
      <label htmlFor="energy" className="sr-only">
        {t("energy.ask")}
      </label>
      <Select
        id="energy"
        variant="inline"
        className="min-h-10 text-ui"
        value={energy ?? ""}
        placeholder={t("energy.unset")}
        options={ENERGY.map((level) => ({ value: level, label: t(`energy.${level}`) }))}
        onChange={(v) => action.mutate({ kind: "energy", energy: v as (typeof ENERGY)[number] })}
      />
      <button
        type="button"
        aria-label={t("today.replan")}
        title={t("today.replan")}
        disabled={action.isPending}
        onClick={() => action.mutate({ kind: "plan" })}
        className="grid size-10 shrink-0 place-items-center rounded-card text-ink-2 transition-colors duration-150 hover:bg-tint hover:text-ink disabled:opacity-50"
      >
        <RefreshCw aria-hidden size={16} strokeWidth={1.7} />
      </button>
    </div>
  );
}

function ActiveFilters({
  filter,
  data,
  onClear,
}: {
  filter: Filter;
  data: ItemsResponse | undefined;
  onClear: () => void;
}) {
  const { t } = useTranslation();
  const area = data?.areas.find((a) => a.id === filter.areaId);
  const parts = [
    filter.view === "done" && t("tasks.view.done"),
    area && `${area.emoji} ${area.name}`,
    filter.query.trim() && `“${filter.query.trim()}”`,
  ].filter(Boolean);
  return (
    <div className="mt-4 flex items-center justify-between gap-3 text-ui text-ink-2">
      <span className="min-w-0 truncate">{parts.join(" · ")}</span>
      <Button variant="quiet" className="min-h-9 shrink-0 px-2" onClick={onClear}>
        {t("inbox.clearFilters")}
      </Button>
    </div>
  );
}

function TaskRow({
  task,
  selected,
  onOpen,
  today = false,
  sleeping = false,
}: {
  task: Task;
  selected: boolean;
  onOpen: () => void;
  today?: boolean;
  sleeping?: boolean;
}) {
  const { t } = useTranslation();
  const me = useMe().data!;
  const toast = useToast();
  const done = useDone();
  const finished = task.status === "done";

  return (
    <li
      id={`row-${task.id}`}
      className={clsx(
        "flex items-start rounded-card transition-colors duration-150",
        selected ? "bg-surface" : "hover:bg-tint",
      )}
    >
      <button
        type="button"
        disabled={finished || done.isPending}
        aria-label={t("tasks.markDone", { title: task.title })}
        onClick={() => {
          haptic.success();
          done.mutate(task.id, { onSuccess: () => toast(`✅ ${t("tasks.doneToast")}`) });
        }}
        className="group grid size-11 shrink-0 place-items-center"
      >
        <span
          className={clsx(
            "grid size-5 place-items-center rounded-pill border-[1.5px] transition-colors duration-150",
            finished
              ? "border-done bg-done text-canvas"
              : today
                ? "border-accent text-transparent group-hover:bg-accent-soft group-hover:text-ink"
                : "border-ink-3 text-transparent group-hover:border-done group-hover:text-done",
          )}
        >
          <Check aria-hidden size={12} strokeWidth={3} />
        </span>
      </button>
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 py-2.5 pe-3 text-start">
        <span
          className={clsx("block text-body leading-snug", finished && "text-ink-3 line-through")}
        >
          {task.title}
        </span>
        {!finished && (
          <span className="mt-1 flex flex-wrap gap-1.5 empty:hidden">
            {today && (
              <span className="inline-flex items-center rounded-pill bg-accent-soft px-2.5 py-0.5 text-micro text-ink">
                {t("inbox.today")}
              </span>
            )}
            {!task.confirmed && task.area && task.area.name !== "Inbox" && (
              <Chip>{t("inbox.guessed")}</Chip>
            )}
            {task.project && <Chip>📁 {task.project.name}</Chip>}
            {task.dueAt && (
              <Chip>
                {task.dueKind === "deadline" ? "⏰" : "📅"} {formatDue(task.dueAt, me.timezone)}
              </Chip>
            )}
            {task.estimateMin && <Chip>⏱ {formatMinutes(task.estimateMin)}</Chip>}
            {sleeping && task.snoozedUntil && (
              <Chip>💤 {formatDue(task.snoozedUntil, me.timezone)}</Chip>
            )}
          </span>
        )}
      </button>
    </li>
  );
}

function AddTask() {
  const { t } = useTranslation();
  const capture = useCapture();
  const toast = useToast();
  const location = useLocation();
  const input = useRef<HTMLInputElement>(null);
  const [text, setText] = useState("");
  const [focused, setFocused] = useState(false);

  // "New task" in the side nav links to /#new.
  useEffect(() => {
    if (location.hash === "#new") input.current?.focus();
  }, [location]);

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    capture.mutate(text, {
      onSuccess: (task) => {
        setText("");
        toast(`✓ ${t("tasks.added", { title: task.title })}`);
      },
      onError: (err) => toast(err.message),
    });
  };
  return (
    <form onSubmit={submit} className="mt-4">
      <div className="flex gap-2">
        <label htmlFor="new-task" className="sr-only">
          {t("tasks.addLabel")}
        </label>
        <input
          ref={input}
          id="new-task"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onFocus={() => setFocused(true)}
          onBlur={() => setFocused(false)}
          // The hint lives in the placeholder while focused: no extra line, no layout jump.
          placeholder={focused ? t("tasks.addPlaceholderHint") : t("tasks.addPlaceholder")}
          enterKeyHint="send"
          autoComplete="off"
          aria-describedby="new-task-hint"
          className="min-h-11 min-w-0 flex-1 rounded-card border border-line bg-surface px-3 text-body placeholder:text-ink-3"
        />
        {text.trim() && (
          <Button type="submit" disabled={capture.isPending}>
            {t("inbox.add")}
          </Button>
        )}
      </div>
      <p id="new-task-hint" className="sr-only">
        {t("tasks.addHint")}
      </p>
    </form>
  );
}

function FilterSheet({
  data,
  filter,
  onApply,
  onClose,
}: {
  data: ItemsResponse | undefined;
  filter: Filter;
  onApply: (f: Filter) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(filter);
  const pill = (on: boolean) =>
    clsx(
      "min-h-10 rounded-pill border px-3.5 text-ui transition-colors duration-150",
      on ? "border-ink bg-ink text-canvas" : "border-line hover:bg-tint",
    );

  return (
    <Sheet title={t("inbox.filter")} onClose={onClose}>
      {(close) => (
        <form
          className="flex flex-col gap-5"
          onSubmit={(e) => {
            e.preventDefault();
            onApply(draft);
            close();
          }}
        >
          <div className="relative">
            <label htmlFor="filter-search" className="sr-only">
              {t("tasks.search")}
            </label>
            <Search
              aria-hidden
              size={16}
              className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-ink-3"
            />
            <input
              id="filter-search"
              type="search"
              value={draft.query}
              onChange={(e) => setDraft({ ...draft, query: e.target.value })}
              placeholder={t("tasks.search")}
              className="min-h-11 w-full rounded-card border border-line bg-surface pe-9 ps-9 text-body placeholder:text-ink-3 [&::-webkit-search-cancel-button]:hidden"
            />
            {draft.query && (
              <button
                type="button"
                aria-label={t("tasks.clearSearch")}
                onClick={() => setDraft({ ...draft, query: "" })}
                className="absolute end-1 top-1/2 grid size-9 -translate-y-1/2 place-items-center text-ink-3"
              >
                <X aria-hidden size={15} />
              </button>
            )}
          </div>

          <fieldset>
            <legend className={clsx("mb-2", label)}>{t("tasks.show")}</legend>
            <div className="flex gap-1.5">
              {(["open", "done"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={draft.view === v}
                  onClick={() => setDraft({ ...draft, view: v })}
                  className={pill(draft.view === v)}
                >
                  {t(`tasks.view.${v}`)}
                </button>
              ))}
            </div>
          </fieldset>

          {data && data.areas.length > 0 && (
            <fieldset>
              <legend className={clsx("mb-2", label)}>{t("tasks.area")}</legend>
              <div className="flex flex-wrap gap-1.5">
                <button
                  type="button"
                  aria-pressed={draft.areaId === null}
                  onClick={() => setDraft({ ...draft, areaId: null })}
                  className={pill(draft.areaId === null)}
                >
                  {t("tasks.allAreas")}
                </button>
                {data.areas.map((a) => (
                  <button
                    key={a.id}
                    type="button"
                    aria-pressed={draft.areaId === a.id}
                    onClick={() => setDraft({ ...draft, areaId: a.id })}
                    className={pill(draft.areaId === a.id)}
                  >
                    {a.emoji} {a.name}
                  </button>
                ))}
              </div>
            </fieldset>
          )}

          <div className="flex gap-2 pt-1">
            <Button
              className="flex-1"
              onClick={() => {
                onApply(NO_FILTER);
                close();
              }}
            >
              {t("inbox.clearFilters")}
            </Button>
            <Button type="submit" variant="primary" className="flex-1">
              {t("inbox.applyFilters")}
            </Button>
          </div>
        </form>
      )}
    </Sheet>
  );
}
