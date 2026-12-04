import type { Task } from "@nutstash/shared";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { ApiError } from "../lib/api.js";
import { suggestSteps, useSplit } from "../lib/tasks.js";
import { Button } from "./ui.js";

/** "Too big": write tiny steps, or let AI suggest them (when the server has AI). */
export function SplitSheet({
  task,
  aiAvailable,
  onClose,
}: {
  task: Task;
  aiAvailable: boolean;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const split = useSplit();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const fieldId = useId();

  useEffect(() => {
    dialog.current?.showModal(); // native modal: focus trap, Escape and inert background
  }, []);

  const suggest = async () => {
    setBusy(true);
    setError("");
    try {
      setText((await suggestSteps(task.id)).steps.join("\n"));
    } catch (e) {
      setError(e instanceof ApiError ? e.message : t("now.error"));
    } finally {
      setBusy(false);
    }
  };

  const steps = text
    .split("\n")
    .map((l) => l.replace(/^\s*(?:[-*•]|\d+[.)])\s*/, "").trim())
    .filter(Boolean);

  return (
    <dialog
      ref={dialog}
      onClose={onClose}
      aria-labelledby={`${fieldId}-title`}
      className="m-0 mt-auto w-full max-w-none rounded-t-[20px] border border-line bg-canvas p-5 text-ink backdrop:bg-black/30 sm:m-auto sm:max-w-md sm:rounded-card"
    >
      <h2 id={`${fieldId}-title`} className="text-title font-semibold">
        {t("split.title")}
      </h2>
      <p className="mt-1 text-ui text-ink-2">{task.title}</p>
      <label htmlFor={fieldId} className="mt-5 block text-ui text-ink-2">
        {t("split.body")}
      </label>
      <textarea
        id={fieldId}
        rows={5}
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder={t("split.placeholder")}
        className="mt-2 w-full rounded-card border border-line bg-surface p-3 text-body"
      />
      {error && (
        <p role="alert" className="mt-2 text-ui">
          {error}
        </p>
      )}
      <div className="mt-4 flex flex-wrap gap-2">
        <Button
          variant="primary"
          className="flex-1"
          disabled={steps.length === 0 || split.isPending}
          onClick={() =>
            split.mutate({ id: task.id, steps }, { onSuccess: () => dialog.current?.close() })
          }
        >
          {t("split.save")}
        </Button>
        {aiAvailable && (
          <Button onClick={suggest} disabled={busy}>
            {busy ? t("split.suggesting") : t("split.suggest")}
          </Button>
        )}
        <Button variant="quiet" onClick={() => dialog.current?.close()}>
          {t("split.cancel")}
        </Button>
      </div>
    </dialog>
  );
}
