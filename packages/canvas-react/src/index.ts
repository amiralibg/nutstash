/**
 * @packageDocumentation
 * React bindings for @wisp/canvas-core. See README.md.
 */
export { Canvas, EditorProvider } from "./Canvas.js";
export type { CanvasProps } from "./Canvas.js";
export { portalHostOf, PortalHost, reactAdapter } from "./adapter.js";
export type { ItemComponent, ItemProps, PortalEntry } from "./adapter.js";
export { useEditor } from "./context.js";
export {
  useCamera,
  useCanvasEditor,
  useHistory,
  useItem,
  useItemBounds,
  useSelection,
  useStoreVersion,
  useTool,
} from "./hooks.js";
