# Changelog

## 0.1.0 (unreleased)

- Resize from eight handles: edges change one dimension, corners both. Shift keeps the ratio, Alt resizes from the centre, and the moving edges snap to neighbours (`resizeBox`, `snapResize`, `snapping.resize`). Item types choose `resize: "scale" | "box" | "none"`; `box` types can define `resizeTo`, which ink uses to move its points so the pen keeps its width. Ink now resizes as a box.
- `transformEnd` fires inside the gesture's undo step, so edits made by listeners undo with it.
- Snapping with alignment guides while moving (`editor.snapping`, `snapMove`); ⌘/Ctrl skips it.
- Keyboard navigation between items: `commands.selectInDirection`, Alt+arrows.

First version: Yjs document and item-type registry, camera, culling and level of detail, Select/Draw/Erase/Pan tools, ink, undo, clipboard, commands, accessibility basics.
