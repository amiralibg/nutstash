import { useRef } from "react";
import { useTranslation } from "react-i18next";
import { ui, useUi } from "../ui.js";
import { useGrowFrom, usePresence } from "./motion.js";

export function Tips({
  onDone,
  onImport,
  importing,
  theme,
  onTheme,
}: {
  onDone: () => void;
  onImport: (() => void) | null;
  importing: boolean;
  theme: string;
  onTheme: () => void;
}) {
  const { t } = useTranslation();
  const open = useUi("tipsOpen");
  const ref = useRef<HTMLDivElement>(null);
  const { mounted, leaving } = usePresence(open);
  useGrowFrom(ref, open);
  if (!mounted) return null;
  const lines = t("canvas.tips.lines", { returnObjects: true }) as string[];
  return (
    <div
      ref={ref}
      className={`wisp-glass tips wisp-pop${leaving ? " leaving" : ""}`}
      role="dialog"
      aria-label={t("canvas.tips.title")}
    >
      {lines.map((l) => (
        <div key={l} dangerouslySetInnerHTML={{ __html: l }} />
      ))}
      <div className="tips-actions">
        <button
          type="button"
          className="primary"
          onClick={() => (ui.set({ tipsOpen: false }), onDone())}
        >
          {t("canvas.tips.done")}
        </button>
        {onImport && (
          <button type="button" disabled={importing} onClick={onImport}>
            {importing ? t("canvas.import.running") : t("canvas.import.button")}
          </button>
        )}
        <button type="button" onClick={onTheme}>
          {theme === "dark" ? t("canvas.theme.light") : t("canvas.theme.dark")}
        </button>
        <a href="/settings">{t("canvas.settings")}</a>
      </div>
    </div>
  );
}
