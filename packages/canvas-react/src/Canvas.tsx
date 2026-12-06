import type { Editor } from "@wisp/canvas-core";
import {
  memo,
  useLayoutEffect,
  useRef,
  useState,
  useSyncExternalStore,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";
import { portalHostOf, type PortalEntry, type PortalHost } from "./adapter.js";
import { EditorContext } from "./context.js";

export interface CanvasProps {
  editor: Editor;
  className?: string;
  style?: CSSProperties;
  /** Accessible name of the canvas. */
  label?: string;
  /** Rendered into the world-space annotation layer (moves with the camera, no re-renders). */
  annotations?: ReactNode;
  /** Screen-space UI on top of the canvas (toolbars, panels). */
  children?: ReactNode;
}

const Slot = memo(function Slot({ entry, editor }: { entry: PortalEntry; editor: Editor }) {
  const { Component } = entry;
  return createPortal(
    <Component item={entry.item} editor={editor} lod={entry.lod} />,
    entry.el,
    entry.id,
  );
});

function Portals({ host, editor }: { host: PortalHost; editor: Editor }) {
  const entries = useSyncExternalStore(host.subscribe, host.getSnapshot);
  return entries.map((e) => <Slot key={e.id} entry={e} editor={editor} />);
}

/**
 * Mounts an editor into a div and renders its items' React components through portals.
 * Pan and zoom never re-render this tree: the engine moves one transformed layer.
 */
export function Canvas({ editor, className, style, label, annotations, children }: CanvasProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [annotationLayer, setAnnotationLayer] = useState<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    editor.mount(el);
    setAnnotationLayer(editor.view?.annotations ?? null);
    return () => {
      setAnnotationLayer(null);
      editor.unmount();
    };
  }, [editor]);
  const host = portalHostOf(editor);
  return (
    <EditorContext.Provider value={editor}>
      <div ref={ref} className={className} style={style} aria-label={label} />
      {host && <Portals host={host} editor={editor} />}
      {annotationLayer && annotations ? createPortal(annotations, annotationLayer) : null}
      {children}
    </EditorContext.Provider>
  );
}

/** Provides an editor to hooks outside `<Canvas>` (toolbars rendered elsewhere). */
export function EditorProvider({ editor, children }: { editor: Editor; children: ReactNode }) {
  return <EditorContext.Provider value={editor}>{children}</EditorContext.Provider>;
}
