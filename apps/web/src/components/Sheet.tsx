import { X } from "lucide-react";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

/**
 * A bottom sheet on phones, a centred dialog on wider screens. Native modal <dialog>:
 * focus trap, Escape and an inert background for free. Mount it to open it.
 */
export function Sheet({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  /** Gets `close`, so actions inside can dismiss the sheet. */
  children: (close: () => void) => ReactNode;
}) {
  const { t } = useTranslation();
  const dialog = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const dialogId = useId();
  // Looked up by id, not through the ref, so children can get it during render.
  const close = () => (document.getElementById(dialogId) as HTMLDialogElement | null)?.close();
  return (
    <dialog
      ref={dialog}
      id={dialogId}
      onClose={onClose}
      onClick={(e) => {
        // Tap on the backdrop (outside the sheet's box) closes it; taps on its padding don't.
        const r = e.currentTarget.getBoundingClientRect();
        const outside =
          e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
        if (e.target === e.currentTarget && outside) close();
      }}
      aria-labelledby={titleId}
      className="m-0 mt-auto max-h-[92dvh] w-full max-w-none overflow-y-auto rounded-t-[20px] border border-line bg-canvas p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-ink backdrop:bg-black/40 sm:m-auto sm:max-w-md sm:rounded-card"
    >
      <div className="mb-3 flex items-center justify-between">
        <h2 id={titleId} className="text-body font-semibold">
          {title}
        </h2>
        <button
          type="button"
          aria-label={t("tasks.close")}
          onClick={close}
          className="-me-2 grid size-11 place-items-center rounded-card text-ink-2 hover:bg-tint"
        >
          <X aria-hidden size={18} />
        </button>
      </div>
      {children(close)}
    </dialog>
  );
}
