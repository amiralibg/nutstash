import type { Editor } from "@wisp/canvas-core";
import { createContext, useContext } from "react";

export const EditorContext = createContext<Editor | null>(null);

/** The editor from the nearest `<Canvas>` or `<EditorProvider>`. */
export function useEditor(): Editor {
  const editor = useContext(EditorContext);
  if (!editor) throw new Error("useEditor must be used inside <Canvas> or <EditorProvider>");
  return editor;
}

/** The given editor, else the one from context. Always calls the same hooks. */
export function useEditorOr(editor?: Editor): Editor {
  const ctx = useContext(EditorContext);
  const e = editor ?? ctx;
  if (!e) throw new Error("Pass an editor or render inside <Canvas> or <EditorProvider>");
  return e;
}
