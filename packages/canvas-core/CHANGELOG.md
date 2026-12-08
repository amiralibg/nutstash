# Changelog

## 0.1.0 (unreleased)

- Plugins: `createEditor({ plugins })` sets up opt-in extensions (`EditorPlugin`, `PluginInstance`); `editor.plugin(name)` returns a plugin's API, and `editor.destroy()` disposes them.
- Awareness plugin (`@wisp/canvas-core/awareness`, its own entry point): pushes overlapped siblings out of the way of a changed item (down or right, cascading up to `maxCascade`, then sliding the rest of the column), carries a pushed container's contents, grows containers up the chain, joins the change's undo step and glides. Local changes only. Options: `solid`, `container`, `contains`, `grow`, `editing`, `bypass`, `pinned`, `gap`, `padding`, `maxCascade`, `glideMs`, `watchMs`, `maxBatch`; API: `resolve`, `preview`, `setEnabled`, `stats`.
- Awareness drag preview: during a gesture, a throttled dry run (`previewMs`, default 80) draws dashed `.cv-ghost` boxes where neighbours will be pushed and containers will grow; cleared on drop. A drag that ends where it started pushes nothing.
- Awareness `pinned` items act as obstacles (pushed items move past them), and `stack` containers keep their members as a vertical list after every change inside them; `api.arrange(id)` lays one out now.
- `StoreChange.before`: the bounds updated and removed items had before the change. The store emits `measure` when a measured DOM size changes.
- `history.inGesture`, `history.onSettle(cb)` (runs as the outermost gesture or group closes, still inside its undo step) and `history.amend(fn)` (edits join the latest undo step).
- `renderer.itemElement(id)`.
- Reshape: `editor.reshape` shows draggable points along an ink item (double-click or Enter; `reshapeHandles` simplifies to at most 24), and a drag bends the outline around the point with a cosine falloff between its neighbours (`bendPoints`), one undo step per drag. Escape, a press elsewhere or a different selection leaves. A reshaped shape becomes a freehand stroke drawn with the same even pen (`even`).
- Hand-drawn shapes: `rect`, `ellipse` and `arrow` tools (`shapeTool`), drawn as `ink` with a `shape` record and seeded, jittered points (`shapePoints`, `inkFromShape`, `redrawShape`). Shift makes squares and circles or snaps arrows to 15°. Shapes redraw on resize instead of stretching. An arrow end that lands on an item is bound to it and follows it (`keepArrowsAttached`, on by default); moving the arrow alone lets go. Tools can set `usesShift` so Shift+drag doesn't switch to Draw.
- Resize from eight handles: edges change one dimension, corners both. Shift keeps the ratio, Alt resizes from the centre, and the moving edges snap to neighbours (`resizeBox`, `snapResize`, `snapping.resize`). Item types choose `resize: "scale" | "box" | "none"`; `box` types can define `resizeTo`, which ink uses to move its points so the pen keeps its width. Ink now resizes as a box.
- `transformEnd` fires inside the gesture's undo step, so edits made by listeners undo with it.
- Snapping with alignment guides while moving (`editor.snapping`, `snapMove`); ⌘/Ctrl skips it.
- Keyboard navigation between items: `commands.selectInDirection`, Alt+arrows.

First version: Yjs document and item-type registry, camera, culling and level of detail, Select/Draw/Erase/Pan tools, ink, undo, clipboard, commands, accessibility basics.
