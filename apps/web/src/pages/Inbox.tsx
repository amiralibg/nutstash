import type { InboxResponse, Task } from "@nutstash/shared";
import clsx from "clsx";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Button, Chip, Pill, Skeleton } from "../components/ui.js";
import { formatDue, formatMinutes } from "../lib/format.js";
import { useAccept, useCapture, useInbox, usePatchItem } from "../lib/inbox.js";
import { useDesktop } from "../lib/layout.js";
import { useMe } from "../lib/session.js";
import { haptic } from "../lib/telegram.js";

const typing = (el: EventTarget | null) =>
  el instanceof HTMLElement &&
  (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));

const kbd = "rounded-md border border-line px-1.5 py-0.5 font-mono text-micro text-ink-2";

export function Inbox() {
  const { t } = useTranslation();
  const inbox = useInbox();
  const desktop = useDesktop();
  const count = inbox.data?.items.length ?? 0;

  if (desktop) {
    return (
      <>
        <header className="flex items-end justify-between gap-4 pt-8">
          <h1 className="text-title font-semibold">{t("inbox.heading")}</h1>
          {count > 0 && <Pill>{t("inbox.toSort", { count })}</Pill>}
        </header>
        {inbox.isPending && <Skeleton className="mt-6 h-64" />}
        {inbox.isError && <p className="mt-6 text-body">{t("inbox.error")}</p>}
        {inbox.data &&
          (count === 0 ? (
            <div className="max-w-xl">
              <QuickAdd />
              <Empty />
            </div>
          ) : (
            <TriageList data={inbox.data} desktop />
          ))}
      </>
    );
  }

  return (
    <>
      <header className="flex items-center justify-between pt-2 text-ui text-ink-2">
        <span>{t("inbox.title")}</span>
        {count > 0 && <Pill>{t("inbox.toSort", { count })}</Pill>}
      </header>
      <h1 className="mt-5 text-title font-semibold">{t("inbox.heading")}</h1>
      <QuickAdd />
      {inbox.isPending && <Skeleton className="mt-6 h-40" />}
      {inbox.isError && <p className="mt-6 text-body">{t("inbox.error")}</p>}
      {inbox.data && (count === 0 ? <Empty /> : <TriageList data={inbox.data} desktop={false} />)}
    </>
  );
}

function QuickAdd() {
  const { t } = useTranslation();
  const capture = useCapture();
  const [text, setText] = useState("");
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (!text.trim()) return;
    capture.mutate(text, { onSuccess: () => setText("") });
  };
  return (
    <form onSubmit={submit} className="mt-4 flex gap-2">
      <label htmlFor="capture" className="sr-only">
        {t("inbox.addLabel")}
      </label>
      <input
        id="capture"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={t("inbox.addPlaceholder")}
        enterKeyHint="send"
        autoComplete="off"
        className="min-h-11 min-w-0 flex-1 rounded-card border border-line bg-surface px-3 text-body placeholder:text-ink-3"
      />
      <Button type="submit" disabled={capture.isPending}>
        {t("inbox.add")}
      </Button>
    </form>
  );
}

function TriageList({ data, desktop }: { data: InboxResponse; desktop: boolean }) {
  const { t } = useTranslation();
  const [index, setIndex] = useState(0);
  const [estimating, setEstimating] = useState(false);
  const patch = usePatchItem();
  const accept = useAccept();
  const at = Math.min(index, data.items.length - 1);
  const current = data.items[at];
  const rows = useRef<Array<HTMLLIElement | null>>([]);

  useEffect(() => {
    rows.current[index]?.scrollIntoView({ block: "nearest" });
  }, [index]);

  // j/k move, 1–9 file into an area, e estimate, Enter accept.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey || !current) return;
      if (e.key === "j" || e.key === "ArrowDown")
        setIndex((i) => Math.min(i + 1, data.items.length - 1));
      else if (e.key === "k" || e.key === "ArrowUp") setIndex((i) => Math.max(i - 1, 0));
      else if (/^[1-9]$/.test(e.key)) {
        const area = data.areas[Number(e.key) - 1];
        if (area) patch.mutate({ id: current.id, patch: { areaId: area.id } });
      } else if (e.key === "e") setEstimating(true);
      else if (e.key === "Enter") accept.mutate(current.id);
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [current, data, patch, accept]);

  const list = (
    <ul className={clsx("flex flex-col gap-1.5", desktop ? "mt-3 pb-8" : "mt-4 pb-6")}>
      {data.items.map((item, i) => (
        <li key={item.id} ref={(el) => void (rows.current[i] = el)}>
          <Row item={item} selected={item.id === current?.id} onSelect={() => setIndex(i)}>
            {!desktop && item.id === current?.id && (
              <ItemActions
                item={item}
                data={data}
                estimating={estimating}
                onEstimate={() => setEstimating(true)}
                onEstimateDone={() => setEstimating(false)}
              />
            )}
          </Row>
        </li>
      ))}
    </ul>
  );

  if (!desktop || !current) {
    return (
      <>
        <KeyHints areas={data.areas.length} className="mt-4 hidden md:flex" />
        {list}
      </>
    );
  }

  // Desktop: the list on the left, the selected item on the right.
  return (
    <div className="-mx-10 mt-6 grid flex-1 grid-cols-[24rem_minmax(0,1fr)] border-t border-line">
      <div className="border-e border-line px-4 pt-1">
        <QuickAdd />
        {list}
      </div>
      <section
        aria-label={current.title}
        className="sticky top-0 flex max-h-dvh flex-col self-start px-12 pb-8 pt-9"
      >
        <span className="self-start">
          <Pill>{t("inbox.position", { n: at + 1, total: data.items.length })}</Pill>
        </span>
        <h2 className="mt-3 max-w-[28ch] text-display font-semibold">{current.title}</h2>
        {current.rawText.trim() !== current.title && (
          <p className="mt-2 max-w-[60ch] text-ui text-ink-3">“{current.rawText}”</p>
        )}
        <div className="mt-3">
          <Chips item={current} />
        </div>
        <ItemActions
          key={current.id}
          item={current}
          data={data}
          estimating={estimating}
          onEstimate={() => setEstimating(true)}
          onEstimateDone={() => setEstimating(false)}
          desktop
        />
        <KeyHints areas={data.areas.length} className="mt-auto flex pt-10" />
      </section>
    </div>
  );
}

function KeyHints({ areas, className }: { areas: number; className: string }) {
  const { t } = useTranslation();
  return (
    <p
      className={clsx("flex-wrap items-center gap-1.5 text-micro text-ink-3", className)}
      aria-label={t("inbox.keys")}
    >
      <kbd className={kbd}>j</kbd>
      <kbd className={kbd}>k</kbd> {t("inbox.keyMove")}
      <kbd className={clsx(kbd, "ms-2")}>1</kbd>–<kbd className={kbd}>{areas}</kbd>{" "}
      {t("inbox.keyArea")}
      <kbd className={clsx(kbd, "ms-2")}>e</kbd> {t("inbox.keyEstimate")}
      <kbd className={clsx(kbd, "ms-2")}>↵</kbd> {t("inbox.keyAccept")}
    </p>
  );
}

function Chips({ item }: { item: Task }) {
  const { t } = useTranslation();
  const me = useMe().data!;
  const guessed = item.area && item.area.name !== "Inbox";
  return (
    <div className="flex flex-wrap gap-1.5">
      {guessed && (
        <Chip>
          {item.area!.emoji} {item.area!.name}{" "}
          <span className="text-ink-3">{t("inbox.guessed")}</span>
        </Chip>
      )}
      {item.project && <Chip>📁 {item.project.name}</Chip>}
      {item.dueAt && (
        <Chip>
          {item.dueKind === "deadline" ? "⏰" : "📅"} {formatDue(item.dueAt, me.timezone)}
        </Chip>
      )}
      {item.estimateMin && <Chip>⏱ {formatMinutes(item.estimateMin)}</Chip>}
      {item.sourceFrom && <Chip>↪️ {item.sourceFrom}</Chip>}
    </div>
  );
}

function Row({
  item,
  selected,
  onSelect,
  children,
}: {
  item: Task;
  selected: boolean;
  onSelect: () => void;
  children?: ReactNode;
}) {
  return (
    <div
      className={clsx(
        "rounded-card border p-3.5 transition-colors duration-150",
        selected ? "border-line bg-surface" : "border-transparent hover:bg-tint",
      )}
      aria-current={selected || undefined}
    >
      <button type="button" onClick={onSelect} className="w-full text-start text-body leading-snug">
        {item.title}
      </button>
      <div className="mt-1.5">
        <Chips item={item} />
      </div>
      {children}
    </div>
  );
}

/** Area buttons, estimate and Accept. Inline under the row on a phone, in the side pane on desktop. */
function ItemActions({
  item,
  data,
  estimating,
  onEstimate,
  onEstimateDone,
  desktop = false,
}: {
  item: Task;
  data: InboxResponse;
  estimating: boolean;
  onEstimate: () => void;
  onEstimateDone: () => void;
  desktop?: boolean;
}) {
  const { t } = useTranslation();
  const patch = usePatchItem();
  const accept = useAccept();
  const [estimate, setEstimate] = useState(String(item.estimateMin ?? ""));

  const areas = (
    <div
      role="group"
      aria-label={t("inbox.keyArea")}
      className={clsx("flex flex-wrap", desktop ? "mt-2.5 gap-2" : "mt-3 gap-1.5")}
    >
      {data.areas.map((area, i) => {
        const on = item.area?.id === area.id;
        return (
          <button
            key={area.id}
            type="button"
            aria-pressed={on}
            onClick={() => {
              haptic.select();
              patch.mutate({ id: item.id, patch: { areaId: area.id } });
            }}
            className={clsx(
              "inline-flex items-center gap-2 rounded-pill border transition-colors duration-150",
              desktop ? "min-h-10 ps-2 pe-3.5 text-ui" : "min-h-9 px-3 text-micro",
              on ? "border-ink bg-ink text-canvas" : "border-line hover:bg-tint",
            )}
          >
            {desktop ? (
              <kbd
                className={clsx(
                  "min-w-5 rounded-pill border px-1 text-center font-mono text-micro",
                  on ? "border-canvas/30 text-canvas" : "border-line text-ink-3",
                )}
              >
                {i + 1}
              </kbd>
            ) : (
              <span className="hidden text-ink-3 md:inline">{i + 1} </span>
            )}
            {area.emoji} {area.name}
          </button>
        );
      })}
    </div>
  );

  const estimateForm = estimating && (
    <form
      className="mt-3 flex items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        const minutes = Number(estimate);
        patch.mutate({ id: item.id, patch: { estimateMin: minutes > 0 ? minutes : null } });
        onEstimateDone();
      }}
    >
      <label htmlFor={`est-${item.id}`} className="text-caption text-ink-2">
        {t("inbox.estimate")}
      </label>
      <input
        id={`est-${item.id}`}
        autoFocus
        inputMode="numeric"
        value={estimate}
        onChange={(e) => setEstimate(e.target.value.replace(/\D/g, ""))}
        onKeyDown={(e) => e.key === "Escape" && onEstimateDone()}
        className="w-20 rounded-card border border-line bg-canvas px-2 py-1 text-body"
      />
    </form>
  );

  if (!desktop) {
    return (
      <>
        {areas}
        {estimateForm}
        <div className="mt-3 flex items-center justify-between gap-3">
          <span className="text-caption text-ink-3">
            {item.firstStep && `👣 ${item.firstStep}`}
          </span>
          <button
            type="button"
            onClick={() => accept.mutate(item.id)}
            className="min-h-9 shrink-0 rounded-pill bg-accent px-4 text-ui font-semibold text-on-accent"
          >
            {t("inbox.accept")} ↵
          </button>
        </div>
      </>
    );
  }

  return (
    <>
      <h3 className="mt-8 text-micro uppercase tracking-wide text-ink-3">{t("inbox.area")}</h3>
      {areas}
      <h3 className="mt-7 text-micro uppercase tracking-wide text-ink-3">{t("inbox.details")}</h3>
      <dl className="mt-2.5 grid max-w-xl grid-cols-[8.5rem_1fr] gap-y-3 rounded-card border border-line bg-surface px-4 py-3.5 text-ui">
        <dt className="text-ink-3">{t("inbox.estimateLabel")}</dt>
        <dd>
          {estimating ? (
            estimateForm
          ) : (
            <button type="button" onClick={onEstimate} className="text-start hover:underline">
              {item.estimateMin ? (
                `⏱ ${formatMinutes(item.estimateMin)}`
              ) : (
                <span className="text-ink-3">
                  {t("inbox.noEstimate")} · <kbd className={kbd}>e</kbd>
                </span>
              )}
            </button>
          )}
        </dd>
        <dt className="text-ink-3">{t("inbox.firstStep")}</dt>
        <dd className={item.firstStep ? "" : "text-ink-3"}>
          {item.firstStep ?? t("inbox.noFirstStep")}
        </dd>
      </dl>
      <div className="mt-7">
        <Button
          variant="primary"
          className="min-w-40"
          onClick={() => accept.mutate(item.id)}
          disabled={accept.isPending}
        >
          {t("inbox.accept")}
          <kbd className="rounded-md border border-on-accent/25 px-1.5 py-0.5 font-mono text-micro">
            ↵
          </kbd>
        </Button>
      </div>
    </>
  );
}

function Empty() {
  const { t } = useTranslation();
  return (
    <div className="mt-10 flex flex-col gap-2">
      <div aria-hidden className="text-3xl">
        ✨
      </div>
      <h2 className="text-body font-semibold">{t("inbox.emptyTitle")}</h2>
      <p className="max-w-[44ch] text-ui text-ink-2">{t("inbox.emptyBody")}</p>
    </div>
  );
}
