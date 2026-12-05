import type { ItemsResponse, Task } from "@nutstash/shared";
import clsx from "clsx";
import { ArrowRight, Check, RefreshCw, Search, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Link, useLocation } from "react-router";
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

type Section = { key: string; title: string; items: Task[]; today?: boolean };

/**
 * Everything in one place: today's plan on top, then what still needs sorting, then the
 * rest by area, then what's snoozed. Search or an area filter flattens it into one list.
 */
export function Inbox() {
  const { t } = useTranslation();
  const desktop = useDesktop();
  const [view, setView] = useState<ItemsView>("open");
  const [query, setQuery] = useState("");
  const [areaId, setAreaId] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const items = useItems(view);
  const today = useToday();
  const patch = usePatchItem();
  const accept = useAccept();
  const data = items.data;

  // Read once per mount: whether something is snoozed doesn't need to tick.
  const [now] = useState(() => Date.now());
  const q = query.trim().toLowerCase();
  const filtered = q !== "" || areaId !== null || view === "done";
  const all = data?.items ?? [];
  const picks = view === "open" ? (today.data?.picks ?? []) : [];
  const picked = new Set(picks.map((p) => p.id));
  const snoozed = (i: Task) => Boolean(i.snoozedUntil && Date.parse(i.snoozedUntil) > now);

  const sections: Section[] = [];
  if (filtered) {
    sections.push({
      key: "matches",
      title: "",
      items: all.filter(
        (i) =>
          (areaId === null || i.area?.id === areaId) &&
          (!q || i.title.toLowerCase().includes(q) || i.project?.name.toLowerCase().includes(q)),
      ),
    });
  } else if (data) {
    const rest = all.filter((i) => !picked.has(i.id));
    sections.push({ key: "today", title: t("inbox.today"), items: picks, today: true });
    sections.push({
      key: "sort",
      title: t("inbox.toSortTitle"),
      items: rest.filter((i) => !i.confirmed && !snoozed(i)),
    });
    for (const area of data.areas) {
      sections.push({
        key: `area-${area.id}`,
        title: `${area.emoji} ${area.name}`,
        items: rest.filter((i) => i.confirmed && !snoozed(i) && i.area?.id === area.id),
      });
    }
    sections.push({
      key: "none",
      title: t("tasks.noArea"),
      items: rest.filter((i) => i.confirmed && !snoozed(i) && !i.area),
    });
    sections.push({ key: "snoozed", title: t("tasks.snoozedGroup"), items: rest.filter(snoozed) });
  }
  const order = sections.flatMap((s) => s.items.filter((i) => i.status !== "done"));
  const selected =
    all.find((i) => i.id === selectedId) ?? picks.find((i) => i.id === selectedId) ?? null;

  // Desktop triage: j/k move, 1–9 file into an area, Enter accepts a guess.
  useEffect(() => {
    if (!desktop || !data) return;
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (document.querySelector("[data-radix-popper-content-wrapper]")) return;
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

  const row = (task: Task, n?: number) => (
    <TaskRow
      key={task.id}
      task={task}
      n={n}
      sleeping={snoozed(task)}
      selected={task.id === selectedId}
      onOpen={() => setSelectedId(task.id)}
    />
  );

  const list = data && (
    <>
      {filtered && sections[0]?.items.length === 0 && (
        <p className="mt-8 max-w-[44ch] text-body text-ink-2">
          {view === "done" && !q && areaId === null ? t("tasks.emptyDone") : t("tasks.noMatch")}
        </p>
      )}
      {!filtered && all.length === 0 && picks.length === 0 && (
        <p className="mt-8 max-w-[44ch] text-body text-ink-2">{t("tasks.empty")}</p>
      )}
      {sections.map((s) =>
        s.today ? (
          <TodaySection key={s.key} picks={s.items} energy={today.data?.energy ?? null}>
            {s.items.map((p, i) => row(p, i + 1))}
          </TodaySection>
        ) : s.items.length ? (
          <Group key={s.key} title={s.title}>
            {s.items.map((i) => row(i))}
          </Group>
        ) : null,
      )}
    </>
  );

  const controls = (
    <>
      {view === "open" && <AddTask />}
      <Filters
        data={data}
        view={view}
        onView={(v) => {
          setView(v);
          setSelectedId(null);
        }}
        query={query}
        onQuery={setQuery}
        areaId={areaId}
        onArea={setAreaId}
      />
    </>
  );

  if (desktop) {
    return (
      <>
        <header className="flex items-end justify-between gap-4 pt-8">
          <h1 className="text-title font-semibold">{t("nav.inbox")}</h1>
          <KeyHints areas={data?.areas.length ?? 0} />
        </header>
        <div className="-mx-10 mt-6 grid flex-1 grid-cols-[minmax(0,1fr)_28rem] border-t border-line">
          <div className="border-e border-line px-10 pb-10 pt-1">
            {controls}
            {items.isPending && <Skeleton className="mt-6 h-64" />}
            {items.isError && <p className="mt-6 text-body">{t("tasks.error")}</p>}
            {list}
          </div>
          <aside
            aria-label={t("tasks.edit")}
            className="sticky top-0 max-h-dvh self-start overflow-y-auto px-8 pb-10 pt-7"
          >
            {selected && data ? (
              <TaskEditor
                key={`${selected.id}-${selected.status}-${selected.confirmed}`}
                task={selected}
                data={data}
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
      <h1 className="mt-7 text-title font-semibold">{t("nav.inbox")}</h1>
      {controls}
      {items.isPending && <Skeleton className="mt-6 h-40" />}
      {items.isError && <p className="mt-6 text-body">{t("tasks.error")}</p>}
      {list}
      {selected && data && (
        <EditorSheet
          key={`${selected.id}-${selected.status}`}
          task={selected}
          data={data}
          onClose={() => setSelectedId(null)}
        />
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

/** Today's plan, in order, with energy, the way into Now, and re-planning. */
function TodaySection({
  picks,
  energy,
  children,
}: {
  picks: Task[];
  energy: "low" | "med" | "high" | null;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const action = useTodayAction();
  const done = picks.filter((p) => p.status === "done").length;
  const nextIndex = picks.findIndex((p) => p.status !== "done");

  return (
    <section
      aria-labelledby="today-title"
      className="mt-6 rounded-card border border-line bg-surface p-2"
    >
      <div className="flex items-center justify-between gap-3 px-2 pb-1 pt-1.5">
        <h2 id="today-title" className="text-ui font-semibold">
          {t("inbox.today")}
          {picks.length > 0 && (
            <span className="ms-2 font-normal tabular-nums text-ink-3">
              {t("today.progressCount", { done, total: picks.length })}
            </span>
          )}
        </h2>
        <Button
          variant="quiet"
          className="min-h-9 gap-1.5 px-2"
          onClick={() => action.mutate({ kind: "plan" })}
          disabled={action.isPending}
        >
          <RefreshCw aria-hidden size={14} strokeWidth={1.8} />
          {t("today.replan")}
        </Button>
      </div>
      {picks.length === 0 ? (
        <p className="px-2 pb-2 text-ui text-ink-3">{t("inbox.todayEmpty")}</p>
      ) : (
        <ul className="flex flex-col gap-0.5">{children}</ul>
      )}
      {nextIndex !== -1 && (
        <div className="mt-1 flex flex-wrap items-center justify-between gap-2 border-t border-line px-2 pt-2">
          <div role="group" aria-label={t("energy.ask")} className="flex gap-1">
            {ENERGY.map((level) => (
              <button
                key={level}
                type="button"
                aria-pressed={energy === level}
                onClick={() => action.mutate({ kind: "energy", energy: level })}
                className={clsx(
                  "min-h-9 rounded-pill border px-2.5 text-caption transition-colors duration-150",
                  energy === level ? "border-ink bg-ink text-canvas" : "border-line hover:bg-tint",
                )}
              >
                {t(`energy.${level}`)}
              </button>
            ))}
          </div>
          <Link
            to="/"
            className="inline-flex min-h-9 items-center gap-1.5 rounded-card px-2 text-ui font-medium hover:bg-tint"
          >
            {t("today.start", { n: nextIndex + 1 })}
            <ArrowRight aria-hidden size={15} className="rtl:rotate-180" />
          </Link>
        </div>
      )}
    </section>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-6">
      {title && <h2 className={clsx("mb-1.5 ms-1", label)}>{title}</h2>}
      <ul className="flex flex-col gap-0.5">{children}</ul>
    </section>
  );
}

function TaskRow({
  task,
  selected,
  onOpen,
  n,
  sleeping = false,
}: {
  task: Task;
  selected: boolean;
  onOpen: () => void;
  /** Position in today's plan. */
  n?: number | undefined;
  sleeping?: boolean;
}) {
  const { t } = useTranslation();
  const me = useMe().data!;
  const toast = useToast();
  const done = useDone();
  const swap = useTodayAction();
  const finished = task.status === "done";

  return (
    <li
      id={`row-${task.id}`}
      className={clsx(
        "flex items-start gap-1 rounded-card border transition-colors duration-150",
        selected ? "border-line bg-canvas" : "border-transparent hover:bg-tint",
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
              : "border-ink-3 text-transparent group-hover:border-done group-hover:text-done",
          )}
        >
          <Check aria-hidden size={12} strokeWidth={3} />
        </span>
      </button>
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 py-2.5 pe-2 text-start">
        <span
          className={clsx("block text-body leading-snug", finished && "text-ink-3 line-through")}
        >
          {n !== undefined && <span className="me-1.5 tabular-nums text-ink-3">{n}.</span>}
          {task.title}
        </span>
        {!finished && (
          <span className="mt-1 flex flex-wrap gap-1.5 empty:hidden">
            {!task.confirmed && task.area && (
              <Chip>
                {task.area.emoji} {task.area.name}{" "}
                <span className="text-ink-3">{t("inbox.guessed")}</span>
              </Chip>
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
            {task.firstStep && <Chip>👣 {task.firstStep}</Chip>}
          </span>
        )}
      </button>
      {n !== undefined && !finished && (
        <button
          type="button"
          aria-label={t("today.swap", { title: task.title })}
          onClick={() => swap.mutate({ kind: "swap", id: task.id })}
          className="grid size-11 shrink-0 place-items-center rounded-card text-ink-3 hover:text-ink"
        >
          <RefreshCw aria-hidden size={16} strokeWidth={1.6} />
        </button>
      )}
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

  // "New task" in the side nav links to /inbox#new.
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
          placeholder={t("tasks.addPlaceholder")}
          enterKeyHint="send"
          autoComplete="off"
          className="min-h-11 min-w-0 flex-1 rounded-card border border-line bg-surface px-3 text-body placeholder:text-ink-3"
        />
        <Button type="submit" disabled={capture.isPending}>
          {t("inbox.add")}
        </Button>
      </div>
      <p className="ms-1 mt-1.5 text-micro text-ink-3">{t("tasks.addHint")}</p>
    </form>
  );
}

function Filters({
  data,
  view,
  onView,
  query,
  onQuery,
  areaId,
  onArea,
}: {
  data: ItemsResponse | undefined;
  view: ItemsView;
  onView: (v: ItemsView) => void;
  query: string;
  onQuery: (q: string) => void;
  areaId: number | null;
  onArea: (id: number | null) => void;
}) {
  const { t } = useTranslation();
  const searchId = useId();
  const pill = (on: boolean) =>
    clsx(
      "min-h-9 shrink-0 rounded-pill border px-3 text-caption transition-colors duration-150",
      on ? "border-ink bg-ink text-canvas" : "border-line hover:bg-tint",
    );
  return (
    <div className="mt-5 flex flex-col gap-3">
      <div className="flex items-center gap-2">
        <div role="group" aria-label={t("tasks.show")} className="flex shrink-0 gap-1">
          {(["open", "done"] as const).map((v) => (
            <button
              key={v}
              type="button"
              aria-pressed={view === v}
              onClick={() => onView(v)}
              className={pill(view === v)}
            >
              {t(`tasks.view.${v}`)}
            </button>
          ))}
        </div>
        <div className="relative min-w-0 flex-1">
          <label htmlFor={searchId} className="sr-only">
            {t("tasks.search")}
          </label>
          <Search
            aria-hidden
            size={15}
            className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-ink-3"
          />
          <input
            id={searchId}
            type="search"
            value={query}
            onChange={(e) => onQuery(e.target.value)}
            placeholder={t("tasks.search")}
            className="min-h-9 w-full rounded-pill border border-line bg-transparent pe-8 ps-8 text-ui placeholder:text-ink-3 [&::-webkit-search-cancel-button]:hidden"
          />
          {query && (
            <button
              type="button"
              aria-label={t("tasks.clearSearch")}
              onClick={() => onQuery("")}
              className="absolute end-1 top-1/2 grid size-7 -translate-y-1/2 place-items-center text-ink-3"
            >
              <X aria-hidden size={14} />
            </button>
          )}
        </div>
      </div>
      {data && data.areas.length > 1 && (
        <div
          role="group"
          aria-label={t("tasks.area")}
          className="-mx-5 flex gap-1.5 overflow-x-auto px-5 [scrollbar-width:none] desk:mx-0 desk:flex-wrap desk:px-0"
        >
          <button
            type="button"
            aria-pressed={areaId === null}
            onClick={() => onArea(null)}
            className={pill(areaId === null)}
          >
            {t("tasks.allAreas")}
          </button>
          {data.areas.map((a) => (
            <button
              key={a.id}
              type="button"
              aria-pressed={areaId === a.id}
              onClick={() => onArea(areaId === a.id ? null : a.id)}
              className={pill(areaId === a.id)}
            >
              {a.emoji} {a.name}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Phone: the editor slides up as a native modal sheet. */
function EditorSheet({
  task,
  data,
  onClose,
}: {
  task: Task;
  data: ItemsResponse;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby={titleId}
      className="m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-[20px] border border-line bg-canvas p-5 text-ink backdrop:bg-black/40 sm:m-auto sm:max-w-md sm:rounded-card"
    >
      <div className="mb-4 flex items-center justify-between">
        <h2 id={titleId} className="text-body font-semibold">
          {t("tasks.edit")}
        </h2>
        <button
          type="button"
          aria-label={t("tasks.close")}
          onClick={() => dialog.current?.close()}
          className="grid size-11 place-items-center rounded-card text-ink-2 hover:bg-tint"
        >
          <X aria-hidden size={18} />
        </button>
      </div>
      <TaskEditor task={task} data={data} onDone={() => dialog.current?.close()} />
    </dialog>
  );
}
