import type { Editor } from "@wisp/canvas-core";
import { parseLine, stripAtTime, findAtTime } from "@wisp/shared";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { insertStep } from "../actions.js";
import { startHere } from "../ai.js";
import type { TextData } from "../types/text.js";

const words = (text: string, timeZone: string) => {
  const body = parseLine(text).body;
  return stripAtTime(body, findAtTime(body, 0, timeZone)).trim();
};

/** Asks the fast model for a first step and writes it as `→ step` under the task. */
export function StartHere({
  editor,
  itemId,
  lineId,
  timeZone,
}: {
  editor: Editor;
  itemId: string;
  lineId: string;
  timeZone: string;
}) {
  const { t } = useTranslation();
  const [state, setState] = useState<"idle" | "busy" | "none">("idle");
  const it = editor.store.get<TextData>(itemId);
  const lines = it?.type === "text" ? it.data.lines : [];
  const i = lines.findIndex((l) => l.id === lineId);
  // Already has a step under it: nothing to ask.
  if (i < 0 || parseLine(lines[i + 1]?.text ?? "").kind === "step") return null;
  const run = async () => {
    setState("busy");
    const context = lines
      .filter((l) => l.id !== lineId && l.text.trim())
      .map((l) => words(l.text, timeZone));
    const step = await startHere(words(lines[i]!.text, timeZone), context).catch(() => null);
    if (step) {
      insertStep(editor, itemId, lineId, step, timeZone);
      setState("idle");
    } else setState("none");
  };
  return (
    <button type="button" disabled={state === "busy"} onClick={() => void run()}>
      {state === "busy"
        ? t("canvas.ai.thinking")
        : state === "none"
          ? t("canvas.ai.noStep")
          : t("canvas.ai.startHere")}
    </button>
  );
}
