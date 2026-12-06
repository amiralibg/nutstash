# @wisp/canvas-react

React bindings for [`@wisp/canvas-core`](../canvas-core). Item types render React components; panning and zooming never re-render React, because the engine moves one transformed layer and mounts items through portals in per-frame batches.

## Use

```tsx
import { anyObject, defineItemType } from "@wisp/canvas-core";
import { Canvas, useCanvasEditor, useSelection, type ItemComponent } from "@wisp/canvas-react";

const NoteView: ItemComponent<{ text: string }> = ({ item, lod }) =>
  lod === "full" ? <p>{item.data.text}</p> : <b>{item.data.text.slice(0, 20)}</b>;

const note = defineItemType({
  type: "note",
  version: 1,
  schema: anyObject<{ text: string }>(),
  create: (i) => ({ text: i.text ?? "" }),
  bounds: (it, m) => ({ x: it.x, y: it.y, w: m?.w ?? 100, h: m?.h ?? 30 }),
  measure: "auto",
  render: NoteView,
});

function Board() {
  const editor = useCanvasEditor({ types: [note] });
  return (
    <Canvas editor={editor} label="Board" style={{ position: "fixed", inset: 0 }}>
      <Toolbar />
    </Canvas>
  );
}

function Toolbar() {
  const selected = useSelection();
  return <div className="toolbar">{selected.length} selected</div>;
}
```

`useCanvasEditor` passes `reactAdapter` for you. To create the editor yourself, pass `adapter: reactAdapter` to `createEditor`.

## API

| Export                                  | What it does                                                          |
| --------------------------------------- | --------------------------------------------------------------------- |
| `<Canvas editor label annotations>`     | Mounts the editor, renders item portals, provides the editor to hooks |
| `<EditorProvider editor>`               | Provides an editor to hooks outside `<Canvas>`                        |
| `useCanvasEditor(options)`              | Creates an editor with `reactAdapter`; destroys it on unmount         |
| `useSelection`, `useTool`, `useHistory` | Selection ids, active tool, `canUndo`/`canRedo`                       |
| `useItem(id)`, `useItemBounds(id)`      | One item's snapshot or world bounds                                   |
| `useCamera`                             | The camera; re-renders on every move, so keep it to small chrome      |
| `annotations` prop                      | React nodes in the world-space layer above items (notes beside items) |

Each item component receives `{ item, editor, lod }` and re-renders only when that item changes or the level of detail does.
