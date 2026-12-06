import {
  createEditor,
  type Box,
  type CameraState,
  type Editor,
  type EditorOptions,
  type ItemSnapshot,
} from "@wisp/canvas-core";
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { reactAdapter } from "./adapter.js";
import { useEditorOr } from "./context.js";

/**
 * Creates an editor whose item types render React components, and destroys it on unmount.
 * Options are read once.
 */
export function useCanvasEditor(options: EditorOptions = {}): Editor {
  const [editor] = useState(() => createEditor({ adapter: reactAdapter, ...options }));
  const pending = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => {
    // StrictMode unmounts and remounts once; only a real unmount destroys.
    clearTimeout(pending.current);
    return () => {
      pending.current = setTimeout(() => editor.destroy(), 0);
    };
  }, [editor]);
  return editor;
}

/** Selected ids. Re-renders only when the selection changes. */
export function useSelection(editorArg?: Editor): readonly string[] {
  const editor = useEditorOr(editorArg);
  return useSyncExternalStore(editor.selection.subscribe, () => editor.selection.ids);
}

/** Active tool id. */
export function useTool(editorArg?: Editor): string {
  const editor = useEditorOr(editorArg);
  return useSyncExternalStore(editor.tools.subscribe, () => editor.tools.current);
}

/** Whether undo and redo are possible. */
export function useHistory(editorArg?: Editor): { canUndo: boolean; canRedo: boolean } {
  const editor = useEditorOr(editorArg);
  const canUndo = useSyncExternalStore(editor.history.subscribe, () => editor.history.canUndo);
  const canRedo = useSyncExternalStore(editor.history.subscribe, () => editor.history.canRedo);
  return { canUndo, canRedo };
}

/** One item's snapshot, or undefined once deleted. */
export function useItem<D extends object = Record<string, unknown>>(
  id: string,
  editorArg?: Editor,
): ItemSnapshot<D> | undefined {
  const editor = useEditorOr(editorArg);
  const subscribe = useCallback(
    (cb: () => void) => editor.store.subscribeItem(id, cb),
    [editor, id],
  );
  return useSyncExternalStore(subscribe, () => editor.store.get<D>(id));
}

/** World bounds of an item; follows moves and measured size changes. */
export function useItemBounds(id: string, editorArg?: Editor): Box | undefined {
  const editor = useEditorOr(editorArg);
  const subscribe = useCallback(
    (cb: () => void) => editor.store.subscribeItem(id, cb),
    [editor, id],
  );
  const ref = useRef<Box | undefined>(undefined);
  return useSyncExternalStore(subscribe, () => {
    const b = editor.store.bounds(id);
    const prev = ref.current;
    if (prev && b && prev.x === b.x && prev.y === b.y && prev.w === b.w && prev.h === b.h)
      return prev;
    ref.current = b;
    return b;
  });
}

/**
 * The camera. Every pan and zoom re-renders the caller, so use it for chrome that must
 * follow the camera (a zoom label), never for items.
 */
export function useCamera(editorArg?: Editor): CameraState {
  const editor = useEditorOr(editorArg);
  return useSyncExternalStore(editor.camera.subscribe, () => editor.camera.get());
}

/** Bumps on every document change. */
export function useStoreVersion(editorArg?: Editor): number {
  const editor = useEditorOr(editorArg);
  return useSyncExternalStore(editor.store.subscribe, () => editor.store.version);
}
