import { subscribeClock } from "../context.js";
import type { Editor } from "@wisp/canvas-core";
import { useItemBounds } from "@wisp/canvas-react";
import { ago, notesFor, territoryCheck, type BlockNote } from "@wisp/shared";
import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { keepBlock, letGo, snoozeLine, toggleLine } from "../actions.js";
import { briefBlocks } from "../brief-data.js";
import { now } from "../clock.js";
import type { WispDoc } from "../doc.js";
import { isLoop, loopName } from "../loops.js";
import { ui, useUi } from "../ui.js";
import { pop } from "./effects.js";
import { StartHere } from "./StartHere.js";
import { firstOpenTask, useAiBrief } from "../ai.js";
import { useWisp } from "../context.js";
import type { TextData } from "../types/text.js";

interface Noted {
  id: string;
  notes: BlockNote[];
}

/** Recomputes which blocks have something to say: on edits (throttled) and each minute. */
function useNoted(
  editor: Editor,
  wisp: WispDoc,
  timeZone: string,
): { blocks: Noted[]; territory: ReturnType<typeof territoryCheck> } {
  const compute = () => {
    const t = now();
    const one = wisp.todaysOneThing(timeZone, t)?.itemId;
    const blocks = briefBlocks(editor)
      .map((b) => ({ id: b.id, notes: notesFor(b, t, { isOneThing: b.id === one }) }))
      .filter((b) => b.notes.length);
    const asked = (wisp.state.get("territoryAsked") as string[] | undefined) ?? [];
    const loops = editor.store
      .all()
      .filter(isLoop)
      .map((l) => ({
        id: l.id,
        created: Number(l.meta.created ?? l.meta.touched ?? 0),
        name: loopName(editor, l),
        asked: asked.includes(l.id),
      }));
    return {
      blocks,
      territory: territoryCheck(
        loops,
        wisp.memory.toArray().map((m) => m.text),
        t,
      ),
    };
  };
  const [state, setState] = useState(compute);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const later = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setState(compute()), 300);
    };
    const off = editor.store.subscribe(later);
    wisp.state.observe(later);
    wisp.memory.observe(later);
    const offClock = subscribeClock(() => setState(compute()));
    return () => {
      clearTimeout(timer);
      off();
      wisp.state.unobserve(later);
      wisp.memory.unobserve(later);
      offClock();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editor, wisp]);
  return state;
}

function Beside({ id, children }: { id: string; children: ReactNode }) {
  const b = useItemBounds(id);
  if (!b) return null;
  return (
    <div
      className="notes"
      data-canvas-interactive
      style={{ transform: `translate(${b.x + b.w + 22}px, ${b.y - 4}px)` }}
    >
      {children}
    </div>
  );
}

/** What the canvas says in the margins. Lives in the world layer, so it pans for free. */
export function Notes({
  editor,
  wisp,
  timeZone,
}: {
  editor: Editor;
  wisp: WispDoc;
  timeZone: string;
}) {
  const { t } = useTranslation();
  const { blocks, territory } = useNoted(editor, wisp, timeZone);
  const spotlight = useUi("spotlight");
  const { ai } = useWisp();
  const aiBrief = useAiBrief();
  const [dismissed, setDismissed] = useState<ReadonlySet<string>>(() => new Set());
  const aiNotes = new Map<string, { key: string; text: string }[]>();
  for (const n of aiBrief?.notes ?? []) {
    const key = `${n.itemId}:${n.lineId ?? ""}:${n.text}`;
    if (dismissed.has(key) || !editor.store.has(n.itemId)) continue;
    aiNotes.set(n.itemId, [...(aiNotes.get(n.itemId) ?? []), { key, text: n.text }]);
  }
  const ids = [...new Set([...blocks.map((b) => b.id), ...aiNotes.keys()])];
  const ruleNotes = new Map(blocks.map((b) => [b.id, b.notes]));
  const firstTask = (id: string) => {
    const it = editor.store.get<TextData>(id);
    return it?.type === "text" ? firstOpenTask(it.data.lines) : null;
  };
  const one = wisp.todaysOneThing(timeZone)?.itemId ?? null;
  const dot = <i className="dot" aria-hidden />;
  return (
    <>
      {spotlight && one && (
        <Beside id={one}>
          <div className="whisper focus">
            {dot} {t("canvas.notes.justThis")}
            <button type="button" onClick={() => ui.set({ spotlight: false })}>
              {t("canvas.one.exit")}
            </button>
          </div>
        </Beside>
      )}
      {!spotlight &&
        ids
          .map((id) => ({ id, notes: ruleNotes.get(id) ?? [] }))
          .map((b) => (
            <Beside key={b.id} id={b.id}>
              {b.notes.map((n) =>
                n.kind === "due" ? (
                  <div key="due" className="whisper hot" role="note">
                    {dot} {t("canvas.notes.dueNow")}
                    {n.isTask && (
                      <button
                        type="button"
                        onClick={(e) =>
                          toggleLine(editor, b.id, n.lineId, timeZone) && pop(e.clientX, e.clientY)
                        }
                      >
                        {t("canvas.brief.done")}
                      </button>
                    )}
                    <button type="button" onClick={() => snoozeLine(editor, b.id, n.lineId)}>
                      {t("canvas.brief.plus1h")}
                    </button>
                  </div>
                ) : n.kind === "soon" ? (
                  <div key="soon" className="whisper dim" role="note">
                    {dot} {t("canvas.notes.inTime", { time: ago(n.inMs) })}
                  </div>
                ) : (
                  <div key="quiet" className="whisper" role="note">
                    {dot} {t("canvas.notes.quiet", { ago: ago(n.quietFor) })}
                    <button type="button" onClick={() => keepBlock(editor, b.id)}>
                      {t("canvas.brief.keep")}
                    </button>
                    <button type="button" onClick={() => letGo(editor, b.id)}>
                      {t("canvas.brief.letGo")}
                    </button>
                    {ai.on && firstTask(b.id) && (
                      <StartHere
                        editor={editor}
                        itemId={b.id}
                        lineId={firstTask(b.id)!.id}
                        timeZone={timeZone}
                      />
                    )}
                  </div>
                ),
              )}
              {aiNotes.get(b.id)?.map((n) => (
                <div key={n.key} className="whisper ai" role="note">
                  {dot} {n.text}
                  <button type="button" onClick={() => setDismissed((d) => new Set([...d, n.key]))}>
                    {t("canvas.notes.gotIt")}
                  </button>
                </div>
              ))}
            </Beside>
          ))}
      {!spotlight && territory && (
        <Beside id={territory.loopId}>
          <div className="whisper" role="note">
            {dot}{" "}
            {territory.name
              ? t("canvas.notes.territoryNamed", { count: territory.count, name: territory.name })
              : t("canvas.notes.territory", { count: territory.count })}
            <button
              type="button"
              onClick={() =>
                wisp.state.set("territoryAsked", [
                  ...((wisp.state.get("territoryAsked") as string[] | undefined) ?? []),
                  territory.loopId,
                ])
              }
            >
              {t("canvas.notes.gotIt")}
            </button>
          </div>
        </Beside>
      )}
    </>
  );
}
