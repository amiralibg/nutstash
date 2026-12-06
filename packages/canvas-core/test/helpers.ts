import {
  anyObject,
  createEditor,
  defineItemType,
  type DomRender,
  type EditorOptions,
  type InkPoint,
} from "../src/index.js";
import type { CanvasPointer } from "../src/tools/tool.js";
import type { Editor } from "../src/editor.js";

export interface NoteData {
  text: string;
}

export const noteType = defineItemType<NoteData, DomRender<NoteData>>({
  type: "note",
  version: 1,
  schema: anyObject<NoteData>(),
  create: (init) => ({ text: init.text ?? "" }),
  bounds: (it) => ({ x: it.x, y: it.y, w: (it.w || 100) * it.scale, h: (it.h || 40) * it.scale }),
  render: (el, it) => {
    el.textContent = it.data.text;
  },
  label: (it) => it.data.text,
  clipboard: { toText: (d) => d.text },
});

export function makeEditor(opts: EditorOptions = {}): Editor {
  return createEditor({ types: [noteType], ...opts });
}

export function pointer(
  editor: Editor,
  x: number,
  y: number,
  extra: Partial<CanvasPointer> = {},
): CanvasPointer {
  const screen = { x, y };
  const world = editor.screenToWorld(screen);
  const samples: InkPoint[] = [{ ...world, p: 0.5 }];
  return {
    id: 1,
    screen,
    world,
    samples,
    pressure: 0.5,
    pointerType: "mouse",
    button: 0,
    shift: false,
    alt: false,
    mod: false,
    itemId: extra.handle ? null : editor.hitTest(screen),
    handle: null,
    target: null,
    time: 0,
    ...extra,
  };
}
