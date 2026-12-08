/**
 * @packageDocumentation
 * A fast, framework-agnostic infinite canvas engine on Yjs. See README.md.
 */
export { createEditor, Editor } from "./editor.js";
export type {
  EditorEvents,
  EditorOptions,
  EditorPlugin,
  Persistence,
  PluginInstance,
} from "./editor.js";
export { Camera, localStorageCameraStore, MAX_ZOOM, MIN_ZOOM } from "./camera.js";
export type { CameraState, CameraStore, FitOptions } from "./camera.js";
export { LOCAL_ORIGIN, MIGRATION_ORIGIN, SCHEMA_VERSION, Store } from "./store.js";
export type {
  CreateItemInput,
  ItemGeometry,
  MeasureChange,
  StoreChange,
  UpdateItemInput,
} from "./store.js";
export { Selection } from "./selection.js";
export { nearestInDirection, snapMove, snapResize, Snapping } from "./snap.js";
export {
  bendPoints,
  MAX_RESHAPE_POINTS,
  Reshape,
  reshapeHandles,
  worldInkPoints,
} from "./reshape.js";
export { HANDLES, handleAxes, handlePoint, mapBox, resizeBox } from "./resize.js";
export type { Handle, ResizeOptions } from "./resize.js";
export type { Direction, Guide, SnapResult, SnappingOptions } from "./snap.js";
export { CAPTURE_TIMEOUT, History } from "./history.js";
export { anyObject, defineItemType, validateSync } from "./item-type.js";
export type {
  AnyItemType,
  ItemContext,
  ItemLayer,
  ItemSnapshot,
  ItemType,
  Lod,
  ResizePatch,
  ValidationResult,
  Validator,
} from "./item-type.js";
export {
  hitTestInk,
  INK_TOLERANCE,
  inkFromPoints,
  inkFromShape,
  redrawShape,
  shapeEnds,
  inkPath,
  inkPoints,
  inkType,
  resizeInk,
} from "./ink.js";
export type { InkData } from "./ink.js";
export { constrainShape, seededRandom, shapePoints } from "./shapes.js";
export type { ShapeBinding, ShapeData, ShapeKind } from "./shapes.js";
export { bindingAt, keepArrowsAttached } from "./bindings.js";
export { decodePoints, encodePoints, pointsBounds, simplify } from "./ink-codec.js";
export type { InkPoint } from "./ink-codec.js";
export { keyBetween, keysBetween } from "./fractional-index.js";
export { LOD_FULL, LOD_HYSTERESIS, LOD_SIMPLE, pickLod } from "./lod.js";
export * from "./math.js";
export { CORE_CSS, CULL_MARGIN, MOUNT_BUDGET_MS, Renderer } from "./renderer.js";
export type { Decorate, Decoration, RenderStats } from "./renderer.js";
export { domAdapter, renderFor } from "./render-adapter.js";
export type { DomRender, DomRenderContext, RenderAdapter } from "./render-adapter.js";
export { memoryBlobStore } from "./blobs.js";
export type { BlobStore } from "./blobs.js";
export {
  arrowTool,
  coreTools,
  defineTool,
  ellipseTool,
  rectTool,
  shapeTool,
  drawTool,
  DRAG_THRESHOLD,
  ERASER_RADIUS,
  eraseTool,
  panTool,
  selectTool,
  ToolManager,
} from "./tools/index.js";
export type {
  CanvasPointer,
  ShapeToolData,
  ToolContext,
  ToolDefinition,
  ToolState,
} from "./tools/index.js";
export { Emitter, Signal } from "./emitter.js";
