import { RefreshCw } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import { Button, Pill, Skeleton } from "../components/ui.js";
import { formatDue, formatMinutes, formatToday } from "../lib/format.js";
import { useToday, useTodayAction } from "../lib/inbox.js";
import { useMainButton } from "../lib/miniapp.js";
import { useMe } from "../lib/session.js";

const ENERGY = ["low", "med", "high"] as const;

export function Today() {
  const { t } = useTranslation();
  const me = useMe().data!;
  const today = useToday();
  const action = useTodayAction();
  const navigate = useNavigate();
  const picks = today.data?.picks ?? [];
  const done = picks.filter((p) => p.status === "done").length;
  const nextIndex = picks.findIndex((p) => p.status !== "done");
  const native = useMainButton(
    nextIndex === -1
      ? null
      : { text: t("today.start", { n: nextIndex + 1 }), onClick: () => void navigate("/") },
  );

  return (
    <>
      <header className="flex items-center justify-between pt-2 text-ui text-ink-2">
        <span>{formatToday(me.timezone)}</span>
        {done > 0 && <Pill tone="done">{t("today.doneCount", { count: done })}</Pill>}
      </header>
      <h1 className="mt-5 text-title font-semibold">{t("today.title")}</h1>
      {today.isPending && <Skeleton className="mt-6 h-48" />}
      {today.isError && <p className="mt-6 text-body">{t("today.error")}</p>}
      {today.data && picks.length === 0 && (
        <p className="mt-6 max-w-[44ch] text-body text-ink-2">{t("today.empty")}</p>
      )}

      {picks.length > 0 && (
        <ol className="mt-4">
          {picks.map((task, i) => (
            <li key={task.id} className="flex items-start gap-4 border-b border-line py-4">
              <span
                aria-hidden
                className={
                  task.status === "done"
                    ? "w-6 text-title font-semibold text-done"
                    : "w-6 text-title font-semibold tabular-nums text-ink-3"
                }
              >
                {task.status === "done" ? "✓" : i + 1}
              </span>
              <div className="flex-1">
                <p
                  className={
                    task.status === "done" ? "text-body text-ink-3 line-through" : "text-body"
                  }
                >
                  {task.title}
                </p>
                {task.status !== "done" && (task.dueAt || task.estimateMin) && (
                  <p className="mt-1 text-caption text-ink-3">
                    {[
                      task.dueAt &&
                        `${task.dueKind === "deadline" ? "⏰" : "📅"} ${formatDue(task.dueAt, me.timezone)}`,
                      task.estimateMin && `⏱ ${formatMinutes(task.estimateMin)}`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </p>
                )}
              </div>
              {task.status !== "done" && (
                <button
                  type="button"
                  aria-label={t("today.swap", { title: task.title })}
                  onClick={() => action.mutate({ kind: "swap", id: task.id })}
                  className="grid size-11 place-items-center rounded-card text-ink-3 hover:bg-tint hover:text-ink"
                >
                  <RefreshCw aria-hidden size={18} strokeWidth={1.6} />
                </button>
              )}
            </li>
          ))}
        </ol>
      )}

      {picks.length > 0 && nextIndex === -1 && (
        <p className="mt-6 text-body">🎉 {t("today.allDone")}</p>
      )}

      {nextIndex !== -1 && (
        <>
          <p className="mt-6 text-ui text-ink-2">{t("energy.ask")}</p>
          <div role="group" aria-label={t("energy.ask")} className="mt-2 grid grid-cols-3 gap-2">
            {ENERGY.map((level) => (
              <Button
                key={level}
                aria-pressed={today.data?.energy === level}
                className={today.data?.energy === level ? "border-ink" : ""}
                onClick={() => action.mutate({ kind: "energy", energy: level })}
              >
                {t(`energy.${level}`)}
              </Button>
            ))}
          </div>
        </>
      )}

      <div className="flex-1" />
      {nextIndex !== -1 && !native && (
        <Button variant="primary" className="mt-8 w-full" onClick={() => void navigate("/")}>
          {t("today.start", { n: nextIndex + 1 })}
        </Button>
      )}
      <Button variant="quiet" className="mb-4 mt-1" onClick={() => action.mutate({ kind: "plan" })}>
        {t("today.replan")}
      </Button>
    </>
  );
}
