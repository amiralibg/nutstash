import type { Editor } from "@wisp/canvas-core";
import { useItem } from "@wisp/canvas-react";
import { useSyncExternalStore } from "react";
import { useTranslation } from "react-i18next";
import { oneThingLabel, type WispDoc } from "../doc.js";
import { useMinute } from "../context.js";
import { ui, useUi } from "../ui.js";

function useOneThing(wisp: WispDoc) {
  return useSyncExternalStore(
    (cb) => {
      wisp.state.observe(cb);
      return () => wisp.state.unobserve(cb);
    },
    () => wisp.oneThing,
  );
}

/** Today's one thing as a quiet pill; yesterday's offered again after 4am. */
export function OneThingPill({
  editor,
  wisp,
  timeZone,
  onGo,
}: {
  editor: Editor;
  wisp: WispDoc;
  timeZone: string;
  onGo: (id: string) => void;
}) {
  const { t } = useTranslation();
  const one = useOneThing(wisp);
  const now = useMinute();
  const spotlight = useUi("spotlight");
  const item = useItem(one?.itemId ?? "", editor);
  if (!one || !item) return null;
  const today = wisp.todaysOneThing(timeZone, now);
  const label = oneThingLabel(editor, one);
  if (!today) {
    return (
      <div className="wisp-glass onething yesterday" role="status">
        <span>{t("canvas.one.yesterday", { label })}</span>
        <button type="button" onClick={() => wisp.setOneThing(item.id, undefined, one.lineId)}>
          {t("canvas.one.again")}
        </button>
        <button type="button" className="quiet" onClick={() => wisp.setOneThing(null)}>
          {t("canvas.one.notToday")}
        </button>
      </div>
    );
  }
  return (
    <div className={spotlight ? "wisp-glass onething lit" : "wisp-glass onething"}>
      <button type="button" className="go" onClick={() => onGo(item.id)}>
        <span className="cap">{t("canvas.one.title")}</span>
        <span className="lbl">{label}</span>
      </button>
      <button type="button" className="quiet" onClick={() => ui.set({ spotlight: !spotlight })}>
        {spotlight ? t("canvas.one.exit") : t("canvas.one.focus")}
      </button>
      <button
        type="button"
        className="quiet"
        aria-label={t("canvas.one.release")}
        onClick={() => (wisp.setOneThing(null), ui.set({ spotlight: false }))}
      >
        ×
      </button>
    </div>
  );
}
