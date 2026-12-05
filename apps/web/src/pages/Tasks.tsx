import type { ItemsResponse, Task } from "@nutstash/shared";
import clsx from "clsx";
import { Check, Search, X } from "lucide-react";
import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router";
import { TaskEditor } from "../components/TaskEditor.js";
import { useToast } from "../components/Toast.js";
import { Button, Chip, Skeleton } from "../components/ui.js";
import { formatDue, formatMinutes } from "../lib/format.js";
import { useCapture } from "../lib/inbox.js";
import { useDesktop } from "../lib/layout.js";
import { useMe } from "../lib/session.js";
import { haptic } from "../lib/telegram.js";
import { useDone, useItems, type ItemsView } from "../lib/tasks.js";

const label = "text-micro uppercase tracking-wide text-ink-3";

export function Tasks() {
  const { t } = useTranslation();
  const desktop = useDesktop();
  const [view, setView] = useState<ItemsView>("open");
  const [query, setQuery] = useState("");
  const [areaId, setAreaId] = useState<number | null>(null);
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const items = useItems(view);
  const data = items.data;

  // Read once per mount: whether something is snoozed doesn't need to tick.
  const [now] = useState(() => Date.now());
  const q = query.trim().toLowerCase();
  const visible = (data?.items ?? []).filter(
    (i) =>
      (areaId === null || i.area?.id === areaId) &&
      (!q || i.title.toLowerCase().includes(q) || i.project?.name.toLowerCase().includes(q)),
  );
  const snoozed = (i: Task) => Boolean(i.snoozedUntil && Date.parse(i.snoozedUntil) > now);
  const awake = visible.filter((i) => !snoozed(i));
  const sleeping = visible.filter(snoozed);
  const selected = data?.items.find((i) => i.id === selectedId) ?? null;

  const list = data && (
    <>
      {visible.length === 0 && (
        <p className="mt-8 max-w-[44ch] text-body text-ink-2">
          {q || areaId !== null
            ? t("tasks.noMatch")
            : view === "done"
              ? t("tasks.emptyDone")
              : t("tasks.empty")}
        </p>
      )}
      {view === "open" && areaId === null && !q ? (
        <>
          {data.areas.map((area) => {
            const group = awake.filter((i) => i.area?.id === area.id);
            return group.length ? (
              <Group key={area.id} title={`${area.emoji} ${area.name}`}>
                {group.map((i) => (
                  <TaskRow
                    key={i.id}
                    task={i}
                    selected={i.id === selectedId}
                    onOpen={() => setSelectedId(i.id)}
                  />
                ))}
              </Group>
            ) : null;
          })}
          {awake.some((i) => !i.area) && (
            <Group title={t("tasks.noArea")}>
              {awake
                .filter((i) => !i.area)
                .map((i) => (
                  <TaskRow
                    key={i.id}
                    task={i}
                    selected={i.id === selectedId}
                    onOpen={() => setSelectedId(i.id)}
                  />
                ))}
            </Group>
          )}
        </>
      ) : (
        <Group title="">
          {awake.map((i) => (
            <TaskRow
              key={i.id}
              task={i}
              selected={i.id === selectedId}
              onOpen={() => setSelectedId(i.id)}
            />
          ))}
        </Group>
      )}
      {sleeping.length > 0 && (
        <Group title={t("tasks.snoozedGroup")}>
          {sleeping.map((i) => (
            <TaskRow
              key={i.id}
              sleeping
              task={i}
              selected={i.id === selectedId}
              onOpen={() => setSelectedId(i.id)}
            />
          ))}
        </Group>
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
          <h1 className="text-title font-semibold">{t("tasks.heading")}</h1>
          {data && (
            <span className="text-caption text-ink-3">
              {t(view === "done" ? "tasks.countDone" : "tasks.countOpen", {
                count: data.items.length,
              })}
            </span>
          )}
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
                key={`${selected.id}-${selected.status}`}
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
      <h1 className="mt-7 text-title font-semibold">{t("tasks.heading")}</h1>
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

function Group({ title, children }: { title: string; children: React.ReactNode }) {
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
  sleeping = false,
}: {
  task: Task;
  selected: boolean;
  onOpen: () => void;
  sleeping?: boolean;
}) {
  const { t } = useTranslation();
  const me = useMe().data!;
  const toast = useToast();
  const done = useDone();
  const finished = task.status === "done";

  return (
    <li
      className={clsx(
        "flex items-start gap-1 rounded-card border transition-colors duration-150",
        selected ? "border-line bg-surface" : "border-transparent hover:bg-tint",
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
      <button type="button" onClick={onOpen} className="min-w-0 flex-1 py-2.5 pe-3 text-start">
        <span
          className={clsx("block text-body leading-snug", finished && "text-ink-3 line-through")}
        >
          {task.title}
        </span>
        <span className="mt-1 flex flex-wrap gap-1.5 empty:hidden">
          {!task.confirmed && <Chip>{t("tasks.unsorted")}</Chip>}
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

  // "New task" in the side nav links to /tasks#new.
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
