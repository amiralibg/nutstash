# @wisp/canvas-core

A framework-agnostic infinite canvas engine on [Yjs](https://yjs.dev). It draws your item types on a pan-and-zoom surface, with ink, selection, undo and a clipboard, and keeps the document in a `Y.Doc` so persistence and sync come from the Yjs ecosystem.

It was built for [Wisp](../../README.md) and is MIT licensed. The name stays `@wisp/canvas-core` until it is published under a neutral one.

## Install

```sh
pnpm add @wisp/canvas-core yjs
```

Runtime dependencies: `yjs`, `perfect-freehand`, `rbush`. Core plus the React bindings is under 40 KB gzipped without Yjs (checked by `size-limit` in CI).

## Use

```ts
import { anyObject, createEditor, defineItemType, type DomRender } from "@wisp/canvas-core";

const note = defineItemType<{ text: string }, DomRender<{ text: string }>>({
  type: "note",
  version: 1,
  schema: anyObject(), // any Standard Schema validator works, e.g. a zod object
  create: (init) => ({ text: init.text ?? "" }),
  bounds: (it, measured) => ({ x: it.x, y: it.y, w: measured?.w ?? 100, h: measured?.h ?? 30 }),
  measure: "auto",
  render: (el, it) => (el.textContent = it.data.text),
});

const editor = createEditor({ types: [note] });
editor.mount(document.getElementById("canvas")!);
editor.createItems([{ type: "note", x: 0, y: 0, data: { text: "hello" } }]);
```

A runnable version is in [`examples/basic.ts`](examples/basic.ts). For React, use [`@wisp/canvas-react`](../canvas-react).

## What you get

| Area      | API                                                                                                       |
| --------- | --------------------------------------------------------------------------------------------------------- |
| Camera    | `editor.camera`: `get`, `set`, `panBy`, `zoomAt`, `fit`, `animateTo`, `subscribe`                         |
| Items     | `editor.store`: `get`, `query(box)`, `all`, `transact`, `create`, `update`, `delete`                      |
| Selection | `editor.selection`: `ids`, `set`, `add`, `clear`, `subscribe`                                             |
| Tools     | `editor.tools`: `register`, `set`, `current`; core Select, Draw, Erase, Pan                               |
| Undo      | `editor.history`: `undo`, `redo`, `group`, `stopCapturing`; local edits only                              |
| Clipboard | `editor.clipboard`: `copy`, `cut`, `paste`, `duplicate` (in-app and system)                               |
| Commands  | `editor.commands`: `nudge`, `bringToFront`, `sendToBack`, `zoomToItem`, `fitContent`, `selectInDirection` |
| Events    | `strokeCommit`, `itemCreate`, `itemDelete`, `hold`, `open`, `canvasClick`, `paste`, …                     |

### Document

```
Y.Doc
├─ meta: Y.Map   { schemaVersion, createdAt }
└─ items: Y.Map<id, Y.Map>
     { type, v, x, y, w, h, rotation, scale, z, data: Y.Map, meta: Y.Map }
```

`z` is a fractional index. `data` belongs to the item type and is validated by its schema; `meta` belongs to the host app and the engine never reads it. Unknown item types are kept untouched, skipped by rendering and indexing, and reported once through `unknownType`. Old item data is migrated through the type's `migrate` when its `version` grows.

Ink is the built-in `ink` type: points are simplified (Ramer–Douglas–Peucker) and stored as zigzag-varint deltas in tenths of a pixel in a `Uint8Array`, drawn with perfect-freehand in an SVG layer.

### Rendering

- One world layer with one `translate3d() scale()`, written in `requestAnimationFrame` only when the camera changed.
- Items are culled with an R-tree query of the viewport plus 50 %; mounting happens in batches capped at 4 ms per frame, nearest first.
- Level of detail by on-screen scale with hysteresis: `full` (≥ 0.5), `simple` (0.2 – 0.5, the type's `lod.simple` renderer), `block` (< 0.2, rectangles drawn on a canvas, no item DOM).
- `decorate(id)` lets the host fade, blur or tag items without touching the document.

### Input

Pointer Events with coalesced samples for ink and pen pressure. Ctrl/⌘+wheel and trackpad pinch zoom at the cursor, wheel pans, Alt+wheel resizes the item under the cursor, eight selection handles resize (Shift keeps the ratio, Alt from the centre, edges snap to neighbours), space- or middle-drag pans, Shift+drag draws from any tool, two-finger pinch on touch, Safari gesture events.

Keys (when the canvas has focus): ⌘/Ctrl+Z, ⇧⌘Z, ⌘A, ⌘D, ⌘C/X/V, Delete, arrows nudge (Shift: 10px), Alt+arrows (or arrows with nothing selected) move to the nearest item that way, Enter opens, Escape, `+`/`-`, Shift+1 fit, Shift+2 zoom to selection, `]`/`[` front/back.

### Snapping

Moving items snaps their edges and centres to items around the viewport and draws alignment guides (`.cv-guide`, coloured by `--canvas-guide`, else the accent). Hold ⌘/Ctrl while dragging to skip it. `createEditor({ snapping: false })` turns it off; `{ threshold, targets }` sets the distance in screen pixels and which items count (ink strokes don't by default). `editor.snapping.setEnabled()` switches it at runtime.

### Accessibility

The surface is `role="application"` with `aria-roledescription="canvas"`. Items are focusable groups labelled by their type's `label()`, with a visible focus ring. Deletes and undo are announced in a live region. Camera animations jump when the user prefers reduced motion.

## Develop

```sh
pnpm --filter @wisp/canvas-core test
pnpm --filter @wisp/canvas-core build   # tsdown → dist/ (ESM + .d.ts)
```

Performance is measured by the playground's Playwright suite (`apps/canvas-playground`).
