import type { ItemPatchInput, ItemsResponse, SnoozeOption, Task } from "@nutstash/shared";
import clsx from "clsx";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { formatDue, fromZonedInput, toZonedInput } from "../lib/format.js";
import { useAccept, usePatchItem, useTodayAction } from "../lib/inbox.js";
import { useMe } from "../lib/session.js";
import { useDelete, useDone, useDrop, useReopen, useSnooze } from "../lib/tasks.js";
import { DatePicker, type DateValue } from "./DatePicker.js";
import { Select } from "./Select.js";
import { SplitSheet } from "./SplitSheet.js";
import { useToast } from "./Toast.js";
import { Button } from "./ui.js";

const ENERGY = ["low", "med", "high"] as const;
const SNOOZE: SnoozeOption[] = ["1h", "tonight", "tomorrow", "week"];
const NONE = "none";
/** A date with no time is stored at 23:59 local, like the bot does, and shown without a clock. */
const DAY_ONLY = "23:59";

const field =
  "min-h-11 w-full rounded-card border border-line bg-canvas px-3 text-body placeholder:text-ink-3";
const label = "mb-1.5 block text-micro uppercase tracking-wide text-ink-3";

function Row({ id, text, children }: { id?: string; text: string; children: ReactNode }) {
  return (
    <div>
      {id ? (
        <label htmlFor={id} className={label}>
          {text}
        </label>
      ) : (
        <p className={label}>{text}</p>
      )}
      {children}
    </div>
  );
}

/** Edit everything about one task, then finish it, snooze it, let it go or delete it. */
export function TaskEditor({
  task,
  data,
  onDone,
  planned = false,
}: {
  task: Task;
  data: ItemsResponse;
  /** In today's plan: offers "Not today", which swaps it for the next best task. */
  planned?: boolean;
  /** Called after an action that takes the task off the list (done, snoozed, deleted). */
  onDone?: () => void;
}) {
  const { t } = useTranslation();
  const me = useMe().data!;
  const toast = useToast();
  const patch = usePatchItem();
  const accept = useAccept();
  const swap = useTodayAction();
  const done = useDone();
  const drop = useDrop();
  const snooze = useSnooze();
  const reopen = useReopen();
  const remove = useDelete();

  const [title, setTitle] = useState(task.title);
  const [areaId, setAreaId] = useState(task.area?.id ?? data.areas[0]?.id);
  const [projectId, setProjectId] = useState<number | null>(task.project?.id ?? null);
  const [estimate, setEstimate] = useState(task.estimateMin ? String(task.estimateMin) : "");
  const [energy, setEnergy] = useState(task.energy);
  const [due, setDue] = useState<DateValue | null>(() => {
    if (!task.dueAt) return null;
    const [date, time] = toZonedInput(task.dueAt, me.timezone).split("T") as [string, string];
    return { date, time: time === DAY_ONLY ? null : time };
  });
  const [dueKind, setDueKind] = useState(task.dueKind ?? "soft");
  const [firstStep, setFirstStep] = useState(task.firstStep ?? "");
  const [snoozing, setSnoozing] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [splitting, setSplitting] = useState(false);

  const projects = data.projects.filter((p) => p.areaId === areaId);
  const finished = task.status === "done" || task.status === "dropped";
  const busy = patch.isPending || done.isPending || drop.isPending || snooze.isPending;

  // Only what changed goes to the server.
  const changes: ItemPatchInput = {};
  if (title.trim() && title.trim() !== task.title) changes.title = title.trim();
  if (areaId && areaId !== task.area?.id) changes.areaId = areaId;
  if (projectId !== (task.project?.id ?? null)) changes.projectId = projectId;
  const minutes = estimate ? Number(estimate) : null;
  if (minutes !== task.estimateMin) changes.estimateMin = minutes && minutes > 0 ? minutes : null;
  if (energy !== task.energy) changes.energy = energy;
  const dueIso = due ? fromZonedInput(`${due.date}T${due.time ?? DAY_ONLY}`, me.timezone) : null;
  if (dueIso !== task.dueAt) changes.dueAt = dueIso;
  if (dueIso && dueKind !== task.dueKind) changes.dueKind = dueKind;
  if ((firstStep.trim() || null) !== task.firstStep) changes.firstStep = firstStep.trim() || null;
  const dirty = Object.keys(changes).length > 0;

  const save = () =>
    patch.mutate(
      { id: task.id, patch: changes },
      {
        onSuccess: () => toast(`✓ ${t("tasks.saved")}`),
        onError: (e) => toast(e.message),
      },
    );

  return (
    <form
      className="flex flex-col gap-5"
      onSubmit={(e) => {
        e.preventDefault();
        if (dirty) save();
      }}
    >
      {!task.confirmed && !finished && (
        <div className="flex items-center justify-between gap-3 rounded-card bg-accent-soft px-3.5 py-2.5">
          <p className="text-ui text-pretty">{t("tasks.guessNote")}</p>
          <Button
            className="min-h-9 shrink-0 border-ink/20"
            disabled={accept.isPending}
            onClick={() => accept.mutate(task.id)}
          >
            {t("tasks.looksRight")}
          </Button>
        </div>
      )}
      <Row id={`title-${task.id}`} text={t("tasks.title")}>
        <textarea
          id={`title-${task.id}`}
          rows={2}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          className={clsx(field, "resize-none py-2.5 font-medium leading-snug")}
        />
      </Row>

      <div className="grid grid-cols-2 gap-3">
        <Row id={`area-${task.id}`} text={t("tasks.area")}>
          <Select
            id={`area-${task.id}`}
            className="w-full"
            value={String(areaId ?? "")}
            options={data.areas.map((a) => ({
              value: String(a.id),
              label: `${a.emoji} ${a.name}`,
            }))}
            onChange={(v) => {
              setAreaId(Number(v));
              setProjectId(null);
            }}
          />
        </Row>
        <Row id={`project-${task.id}`} text={t("tasks.project")}>
          <Select
            id={`project-${task.id}`}
            className="w-full"
            value={projectId ? String(projectId) : NONE}
            options={[
              { value: NONE, label: t("inbox.noProject") },
              ...projects.map((p) => ({ value: String(p.id), label: p.name })),
            ]}
            onChange={(v) => setProjectId(v === NONE ? null : Number(v))}
          />
        </Row>
      </div>

      <Row id={`step-${task.id}`} text={t("now.firstStep")}>
        <input
          id={`step-${task.id}`}
          value={firstStep}
          onChange={(e) => setFirstStep(e.target.value)}
          placeholder={t("now.firstStepPlaceholder")}
          className={field}
        />
      </Row>

      <Row id={`due-${task.id}`} text={t("tasks.due")}>
        <DatePicker
          id={`due-${task.id}`}
          value={due}
          onChange={setDue}
          today={toZonedInput(new Date().toISOString(), me.timezone).slice(0, 10)}
        />
      </Row>
      {due && (
        <div role="group" aria-label={t("tasks.dueKind")} className="-mt-2 flex gap-1.5">
          {(["soft", "deadline"] as const).map((kind) => (
            <button
              key={kind}
              type="button"
              aria-pressed={dueKind === kind}
              onClick={() => setDueKind(kind)}
              className={clsx(
                "min-h-9 rounded-pill border px-3 text-caption transition-colors duration-150",
                dueKind === kind ? "border-ink bg-ink text-canvas" : "border-line hover:bg-tint",
              )}
            >
              {t(`tasks.kind.${kind}`)}
            </button>
          ))}
        </div>
      )}

      <div className="flex flex-col gap-5">
        <Row id={`est-${task.id}`} text={t("tasks.estimate")}>
          <input
            id={`est-${task.id}`}
            inputMode="numeric"
            value={estimate}
            onChange={(e) => setEstimate(e.target.value.replace(/\D/g, ""))}
            placeholder={t("tasks.minutes")}
            className={clsx(field, "w-28 tabular-nums")}
          />
        </Row>
        <Row text={t("tasks.energy")}>
          <div role="group" aria-label={t("tasks.energy")} className="flex flex-wrap gap-1.5">
            {[null, ...ENERGY].map((level) => (
              <button
                key={level ?? "any"}
                type="button"
                aria-pressed={energy === level}
                onClick={() => setEnergy(level)}
                className={clsx(
                  "min-h-11 rounded-pill border px-3 text-caption transition-colors duration-150",
                  energy === level ? "border-ink bg-ink text-canvas" : "border-line hover:bg-tint",
                )}
              >
                {level ? t(`energy.${level}`) : t("tasks.anyEnergy")}
              </button>
            ))}
          </div>
        </Row>
      </div>

      <Button type="submit" variant="primary" disabled={!dirty || busy} className="w-full">
        {t("tasks.save")}
      </Button>

      <div className="flex flex-col gap-2 border-t border-line pt-4">
        {finished ? (
          <Button
            onClick={() =>
              reopen.mutate(task.id, { onSuccess: () => toast(`↩︎ ${t("tasks.reopened")}`) })
            }
          >
            {t("tasks.reopen")}
          </Button>
        ) : snoozing ? (
          <div role="group" aria-label={t("now.snooze")} className="grid grid-cols-2 gap-2">
            {SNOOZE.map((option) => (
              <Button
                key={option}
                disabled={busy}
                onClick={() =>
                  snooze.mutate(
                    { id: task.id, option },
                    {
                      onSuccess: (r) => {
                        toast(
                          `💤 ${t("now.snoozed", { when: formatDue(r.snoozedUntil, me.timezone) })}`,
                        );
                        setSnoozing(false);
                      },
                    },
                  )
                }
              >
                {t(`now.snoozeOptions.${option}`)}
              </Button>
            ))}
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2">
            <Button
              disabled={busy}
              onClick={() =>
                done.mutate(task.id, {
                  onSuccess: () => {
                    toast(`✅ ${t("tasks.doneToast")}`);
                    onDone?.();
                  },
                })
              }
            >
              {t("now.done")}
            </Button>
            <Button onClick={() => setSnoozing(true)}>{t("now.snooze")}</Button>
            <Button
              disabled={busy}
              onClick={() =>
                drop.mutate(task.id, {
                  onSuccess: () => {
                    toast(`🗑 ${t("now.dropped")}`);
                    onDone?.();
                  },
                })
              }
            >
              {t("now.letGo")}
            </Button>
          </div>
        )}
        {planned && !finished && (
          <Button
            variant="quiet"
            className="self-center"
            disabled={swap.isPending}
            onClick={() =>
              swap.mutate(
                { kind: "swap", id: task.id },
                { onSuccess: () => toast(t("tasks.notTodayDone")) },
              )
            }
          >
            🔄 {t("tasks.notToday")}
          </Button>
        )}
        {!finished && (
          <Button variant="quiet" className="self-center" onClick={() => setSplitting(true)}>
            ✂️ {t("tasks.split")}
          </Button>
        )}
        <Button
          variant="quiet"
          className="self-center"
          onClick={() => {
            if (!confirmDelete) return setConfirmDelete(true);
            remove.mutate(task.id, {
              onSuccess: () => {
                toast(t("tasks.deleted"));
                onDone?.();
              },
            });
          }}
        >
          {confirmDelete ? t("tasks.deleteConfirm") : t("tasks.delete")}
        </Button>
      </div>
      {splitting && (
        <SplitSheet
          task={task}
          aiAvailable={Boolean(me.aiProvider && me.aiEnabled)}
          onClose={() => setSplitting(false)}
        />
      )}
    </form>
  );
}
