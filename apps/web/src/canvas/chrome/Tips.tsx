import { useTranslation } from "react-i18next";
import { ui, useUi } from "../ui.js";

export function Tips({
  onDone,
  onImport,
  importing,
  theme,
  onTheme,
  examples,
}: {
  onDone: () => void;
  onImport: (() => void) | null;
  importing: boolean;
  theme: string;
  onTheme: () => void;
  /** Example content: whether some is on the canvas, and the toggle. */
  examples: { present: () => boolean; toggle: () => void };
}) {
  const { t } = useTranslation();
  const open = useUi("tipsOpen");
  if (!open) return null;
  const lines = t("canvas.tips.lines", { returnObjects: true }) as string[];
  return (
    <div className="wisp-glass tips" role="dialog" aria-label={t("canvas.tips.title")}>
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
        <button
          type="button"
          onClick={() => {
            ui.set({ tipsOpen: false });
            examples.toggle();
          }}
        >
          {examples.present() ? t("canvas.examples.remove") : t("canvas.examples.add")}
        </button>
        <button type="button" onClick={onTheme}>
          {theme === "dark" ? t("canvas.theme.light") : t("canvas.theme.dark")}
        </button>
        <a href="/settings">{t("canvas.settings")}</a>
      </div>
    </div>
  );
}
