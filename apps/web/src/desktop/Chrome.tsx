import { useEffect, useState, type MouseEvent } from "react";
import { useTranslation } from "react-i18next";
import { windowControls } from "./bridge.js";
import "./desktop.css";

type Controls = Awaited<ReturnType<typeof windowControls>>;

/**
 * The desktop window's title bar, which isn't a bar: the canvas runs under a transparent
 * drag strip (52px on macOS, under the native traffic lights; 48px elsewhere) that shows the
 * one thing as a quiet centred label. Windows and Linux get small glass window controls.
 */
export function DesktopChrome({ label }: { label: string | null }) {
  const { t } = useTranslation();
  const [win, setWin] = useState<Controls | null>(null);
  const [maximized, setMaximized] = useState(false);
  const mac = document.documentElement.dataset.platform === "macos";

  useEffect(() => {
    let off: (() => void) | undefined;
    void windowControls()
      .then(async (w) => {
        setWin(w);
        setMaximized(await w.isMaximized());
        off = await w.onResized(() => void w.isMaximized().then(setMaximized));
      })
      .catch(() => {});
    return () => off?.();
  }, []);

  const onMouseDown = (e: MouseEvent) => {
    if (e.buttons !== 1 || !win) return;
    if ((e.target as Element).closest("button, [data-no-drag]")) return;
    if (e.detail === 2) void win.toggleMaximize();
    else void win.startDragging();
  };

  return (
    <div className="desk-strip" onMouseDown={onMouseDown}>
      {label && (
        <span className="desk-label" title={t("canvas.one.title")}>
          {label}
        </span>
      )}
      {!mac && win && (
        <div className="desk-controls" data-no-drag>
          <button
            type="button"
            aria-label={t("desktop.minimize")}
            onClick={() => void win.minimize()}
          >
            <svg viewBox="0 0 12 12" aria-hidden>
              <path d="M2 6h8" />
            </svg>
          </button>
          <button
            type="button"
            aria-label={maximized ? t("desktop.restore") : t("desktop.maximize")}
            onClick={() => void win.toggleMaximize()}
          >
            <svg viewBox="0 0 12 12" aria-hidden>
              {maximized ? <path d="M3.5 4.5h4v4h-4zM4.5 3.5h4v4" /> : <path d="M3 3h6v6H3z" />}
            </svg>
          </button>
          <button
            type="button"
            className="close"
            aria-label={t("desktop.close")}
            onClick={() => void win.close()}
          >
            <svg viewBox="0 0 12 12" aria-hidden>
              <path d="M3 3l6 6M9 3L3 9" />
            </svg>
          </button>
        </div>
      )}
    </div>
  );
}
