import type { InboxResponse, Task } from "@nutstash/shared";
import clsx from "clsx";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { useTranslation } from "react-i18next";
import { Button, Chip, Pill, Skeleton } from "../components/ui.js";
import { formatDue, formatMinutes } from "../lib/format.js";
import { useAccept, useCapture, useInbox, usePatchItem } from "../lib/inbox.js";
import { useMe } from "../lib/session.js";
import { haptic } from "../lib/telegram.js";

const typing = (el: EventTarget | null) =>
  el instanceof HTMLElement &&
  (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));

export function Inbox() {
  const { t } = useTranslation();
  const inbox = useInbox();
  const count = inbox.data?.items.length ?? 0;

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
      {inbox.data && (count === 0 ? <Empty /> : <TriageList data={inbox.data} />)}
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
        className="min-h-11 flex-1 rounded-card border border-line bg-surface px-3 text-body placeholder:text-ink-3"
      />
      <Button type="submit" disabled={capture.isPending}>
        {t("inbox.add")}
      </Button>
    </form>
  );
}

function TriageList({ data }: { data: InboxResponse }) {
  const { t } = useTranslation();
  const [index, setIndex] = useState(0);
  const [estimating, setEstimating] = useState(false);
  const patch = usePatchItem();
  const accept = useAccept();
  const current = data.items[Math.min(index, data.items.length - 1)];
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

  return (
    <>
      <p
        className="mt-4 hidden flex-wrap items-center gap-1.5 text-micro text-ink-3 md:flex"
        aria-label={t("inbox.keys")}
      >
        <kbd className="rounded-md border border-line px-1.5 py-0.5 font-mono">j</kbd>
        <kbd className="rounded-md border border-line px-1.5 py-0.5 font-mono">k</kbd>{" "}
        {t("inbox.keyMove")}
        <kbd className="ms-2 rounded-md border border-line px-1.5 py-0.5 font-mono">1</kbd>–
        <kbd className="rounded-md border border-line px-1.5 py-0.5 font-mono">
          {data.areas.length}
        </kbd>{" "}
        {t("inbox.keyArea")}
        <kbd className="ms-2 rounded-md border border-line px-1.5 py-0.5 font-mono">e</kbd>{" "}
        {t("inbox.keyEstimate")}
        <kbd className="ms-2 rounded-md border border-line px-1.5 py-0.5 font-mono">↵</kbd>{" "}
        {t("inbox.keyAccept")}
      </p>
      <ul className="mt-4 flex flex-col gap-1.5 pb-6">
        {data.items.map((item, i) => (
          <li key={item.id} ref={(el) => void (rows.current[i] = el)}>
            <Row
              item={item}
              data={data}
              selected={item.id === current?.id}
              estimating={estimating && item.id === current?.id}
              onSelect={() => setIndex(i)}
              onEstimateDone={() => setEstimating(false)}
            />
          </li>
        ))}
      </ul>
    </>
  );
}

function Row({
  item,
  data,
  selected,
  estimating,
  onSelect,
  onEstimateDone,
}: {
  item: Task;
  data: InboxResponse;
  selected: boolean;
  estimating: boolean;
  onSelect: () => void;
  onEstimateDone: () => void;
}) {
  const { t } = useTranslation();
  const me = useMe().data!;
  const patch = usePatchItem();
  const accept = useAccept();
  const [estimate, setEstimate] = useState(String(item.estimateMin ?? ""));
  const guessed = item.area && item.area.name !== "Inbox";

  return (
    <div
      className={clsx(
        "rounded-card border p-3.5",
        selected ? "border-line bg-surface" : "border-transparent",
      )}
      aria-current={selected || undefined}
    >
      <button type="button" onClick={onSelect} className="w-full text-start text-body leading-snug">
        {item.title}
      </button>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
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

      {selected && (
        <>
          <div role="group" aria-label={t("inbox.keyArea")} className="mt-3 flex flex-wrap gap-1.5">
            {data.areas.map((area, i) => (
              <button
                key={area.id}
                type="button"
                aria-pressed={item.area?.id === area.id}
                onClick={() => {
                  haptic.select();
                  patch.mutate({ id: item.id, patch: { areaId: area.id } });
                }}
                className={clsx(
                  "min-h-9 rounded-pill border px-3 text-micro",
                  item.area?.id === area.id ? "border-ink bg-ink text-canvas" : "border-line",
                )}
              >
                <span className="hidden text-ink-3 md:inline">{i + 1} </span>
                {area.emoji} {area.name}
              </button>
            ))}
          </div>
          {estimating && (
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
          )}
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
      )}
    </div>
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
