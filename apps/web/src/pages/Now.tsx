import type { NowResponse, SnoozeOption, Task } from "@nutstash/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { SplitSheet } from "../components/SplitSheet.js";
import { useToast } from "../components/Toast.js";
import { Button, Chip, Pill, Skeleton } from "../components/ui.js";
import { formatDue, formatMinutes, formatToday } from "../lib/format.js";
import { useMe } from "../lib/session.js";
import { useMainButton } from "../lib/miniapp.js";
import { haptic } from "../lib/telegram.js";
import {
  useDone,
  useDrop,
  useEnergy,
  useFirstStep,
  useNow,
  useSkip,
  useSnooze,
} from "../lib/tasks.js";

const ENERGY = ["low", "med", "high"] as const;
const SNOOZE: SnoozeOption[] = ["1h", "tonight", "tomorrow", "week"];

export function Now() {
  const { t } = useTranslation();
  const me = useMe().data!;
  const now = useNow();

  return (
    <>
      <header className="flex items-center justify-between pt-2 text-ui text-ink-2 desk:pt-6">
        <span>{formatToday(me.timezone)}</span>
        <EnergyPicker current={now.data?.energy ?? null} />
      </header>
      <h1 className="sr-only">{t("nav.now")}</h1>
      {now.isPending && <NowSkeleton />}
      {now.isError && (
        <div className="my-auto flex flex-col items-start gap-3">
          <p className="text-body">{t("now.error")}</p>
          <Button onClick={() => void now.refetch()}>{t("now.retry")}</Button>
        </div>
      )}
      {now.data && !now.data.task && <Empty />}
      {now.data?.task && <TaskCard key={now.data.task.id} data={now.data} task={now.data.task} />}
    </>
  );
}

function EnergyPicker({ current }: { current: NowResponse["energy"] }) {
  const { t } = useTranslation();
  const energy = useEnergy();
  const [open, setOpen] = useState(false);
  if (!open) {
    return (
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="min-h-11"
        aria-expanded={false}
      >
        <Pill>{current ? t(`energy.${current}`) : t("energy.unset")}</Pill>
      </button>
    );
  }
  return (
    <div role="group" aria-label={t("energy.ask")} className="flex gap-1">
      {ENERGY.map((level) => (
        <button
          key={level}
          type="button"
          aria-pressed={current === level}
          className="min-h-11"
          onClick={() => {
            haptic.select();
            energy.mutate(level);
            setOpen(false);
          }}
        >
          <Pill tone={current === level ? "accent" : "plain"}>{t(`energy.${level}`)}</Pill>
        </button>
      ))}
    </div>
  );
}

function TaskCard({ data, task }: { data: NowResponse; task: Task }) {
  const { t } = useTranslation();
  const me = useMe().data!;
  const toast = useToast();
  const done = useDone();
  const skip = useSkip();
  const snooze = useSnooze();
  const drop = useDrop();
  const [snoozing, setSnoozing] = useState(false);
  const [splitting, setSplitting] = useState(false);
  const reason = data.reasons[0];
  const overdue = reason === "overdueDeadline";
  const busy = done.isPending || skip.isPending || snooze.isPending || drop.isPending;

  const markDone = () => {
    haptic.success();
    const praise = t("now.praise", { returnObjects: true }) as unknown as string[];
    done.mutate(task.id, {
      onSuccess: () => toast(`✅ ${praise[Math.floor(Math.random() * praise.length)]}`),
    });
  };
  // Inside Telegram, Done is the native main button at the bottom of the screen.
  const native = useMainButton(
    splitting ? null : { text: t("now.done"), onClick: markDone, enabled: !busy },
  );

  return (
    <article
      className="flex flex-1 flex-col pb-4 desk:mx-auto desk:my-auto desk:w-full desk:max-w-[40rem] desk:flex-none desk:pb-16"
      aria-labelledby="task-title"
    >
      <div className="mt-7">
        {reason && (
          <Pill tone="accent">{overdue ? t("reason.overdueDeadline") : t(`reason.${reason}`)}</Pill>
        )}
      </div>
      <h2 id="task-title" className="mt-3.5 text-display font-semibold desk:mt-4 desk:text-hero">
        {task.title}
      </h2>
      {task.parent && (
        <p className="mt-2 text-ui text-ink-3">↳ {t("now.partOf", { title: task.parent.title })}</p>
      )}
      {overdue && <p className="mt-3 text-body text-ink-2">{t("now.overdue")}</p>}

      <FirstStep task={task} />

      <div className="mt-4 flex flex-wrap gap-2">
        {task.area && task.area.name !== "Inbox" && (
          <Chip>
            {task.area.emoji} {task.area.name}
          </Chip>
        )}
        {task.project && <Chip>📁 {task.project.name}</Chip>}
        {task.estimateMin && <Chip>⏱ {formatMinutes(task.estimateMin)}</Chip>}
        {task.dueAt && (
          <Chip>
            {task.dueKind === "deadline" ? "⏰" : "📅"} {formatDue(task.dueAt, me.timezone)}
          </Chip>
        )}
        {task.sourceUrl && (
          <a
            href={task.sourceUrl}
            target="_blank"
            rel="noreferrer"
            className="underline decoration-line"
          >
            <Chip>↪️ {task.sourceFrom ?? "source"}</Chip>
          </a>
        )}
      </div>

      <div className="flex-1 desk:hidden" />

      {/* Phone: Done full width, the rest in a grid under it. Desktop: one row. */}
      <div className="desk:mt-8 desk:flex desk:flex-wrap desk:items-center desk:gap-2">
        {!native && (
          <Button
            variant="primary"
            className="mt-8 w-full desk:mt-0 desk:w-auto desk:min-w-44"
            onClick={markDone}
            disabled={busy}
          >
            {t("now.done")}
          </Button>
        )}
        {snoozing ? (
          <div
            role="group"
            aria-label={t("now.snooze")}
            className="mt-2.5 grid grid-cols-2 gap-2 desk:mt-0 desk:flex"
          >
            {SNOOZE.map((option) => (
              <Button
                key={option}
                disabled={busy}
                onClick={() =>
                  snooze.mutate(
                    { id: task.id, option },
                    {
                      onSuccess: (r) =>
                        toast(
                          `💤 ${t("now.snoozed", { when: formatDue(r.snoozedUntil, me.timezone) })}`,
                        ),
                    },
                  )
                }
              >
                {t(`now.snoozeOptions.${option}`)}
              </Button>
            ))}
          </div>
        ) : task.skipCount >= 3 ? (
          <div className="mt-2.5 grid grid-cols-3 gap-2 desk:mt-0 desk:flex">
            <Button onClick={() => setSplitting(true)}>{t("now.tooBig")}</Button>
            <Button onClick={() => snooze.mutate({ id: task.id, option: "week" })}>
              {t("now.notThisWeek")}
            </Button>
            <Button
              onClick={() =>
                drop.mutate(task.id, { onSuccess: () => toast(`🗑 ${t("now.dropped")}`) })
              }
            >
              {t("now.letGo")}
            </Button>
          </div>
        ) : (
          <div className="mt-2.5 grid grid-cols-3 gap-2 desk:mt-0 desk:flex">
            <Button disabled={busy} onClick={() => skip.mutate(task.id)}>
              {t("now.skip")}
            </Button>
            <Button onClick={() => setSplitting(true)}>{t("now.tooBig")}</Button>
            <Button onClick={() => setSnoozing(true)}>{t("now.snooze")}</Button>
          </div>
        )}
        {overdue && (
          <Button variant="quiet" className="mt-1 desk:mt-0" onClick={() => drop.mutate(task.id)}>
            {t("now.letGo")}
          </Button>
        )}
      </div>
      <p className="mt-3.5 text-center text-caption text-ink-3 desk:mt-5 desk:text-start">
        {t("now.plannedLeft", { count: data.plannedLeft })}
      </p>
      {splitting && (
        <SplitSheet
          task={task}
          aiAvailable={Boolean(me.aiProvider && me.aiEnabled)}
          onClose={() => setSplitting(false)}
        />
      )}
    </article>
  );
}

function FirstStep({ task }: { task: Task }) {
  const { t } = useTranslation();
  const save = useFirstStep();
  const [editing, setEditing] = useState(false);
  const [value, setValue] = useState(task.firstStep ?? "");

  if (editing) {
    return (
      <form
        className="mt-6 rounded-card border border-line bg-surface p-4"
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate({ id: task.id, firstStep: value }, { onSuccess: () => setEditing(false) });
        }}
      >
        <label htmlFor="first-step" className="text-micro uppercase tracking-wide text-ink-3">
          {t("now.firstStep")}
        </label>
        <input
          id="first-step"
          autoFocus
          value={value}
          onChange={(e) => setValue(e.target.value)}
          placeholder={t("now.firstStepPlaceholder")}
          className="mt-1 w-full bg-transparent text-body"
        />
        <div className="mt-3 flex gap-2">
          <Button type="submit">{t("now.save")}</Button>
          <Button variant="quiet" onClick={() => setEditing(false)}>
            {t("now.cancel")}
          </Button>
        </div>
      </form>
    );
  }
  if (!task.firstStep) {
    return (
      <Button variant="quiet" className="mt-4 self-start px-0" onClick={() => setEditing(true)}>
        ✏️ {t("now.addFirstStep")}
      </Button>
    );
  }
  return (
    <button
      type="button"
      onClick={() => setEditing(true)}
      className="mt-6 rounded-card border border-line bg-surface p-4 text-start"
    >
      <span className="block text-micro uppercase tracking-wide text-ink-3">
        {t("now.firstStep")}
      </span>
      <span className="mt-1 block text-body">{task.firstStep}</span>
    </button>
  );
}

function Empty() {
  const { t } = useTranslation();
  return (
    <div className="my-auto flex flex-col items-start gap-3 py-16 desk:mx-auto desk:w-full desk:max-w-[40rem]">
      <div aria-hidden className="text-4xl">
        🌿
      </div>
      <h2 className="text-title font-semibold">{t("now.emptyTitle")}</h2>
      <p className="max-w-[40ch] text-body text-ink-2">{t("now.emptyBody")}</p>
    </div>
  );
}

function NowSkeleton() {
  return (
    <div
      className="mt-7 flex flex-col gap-4 desk:mx-auto desk:my-auto desk:w-full desk:max-w-[40rem]"
      aria-busy
    >
      <Skeleton className="h-7 w-28" />
      <Skeleton className="h-20 w-full" />
      <Skeleton className="h-16 w-full" />
    </div>
  );
}
