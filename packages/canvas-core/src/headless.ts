/**
 * @packageDocumentation
 * The parts of the engine that need no DOM, for servers and workers that edit canvas
 * documents directly: z-order keys and ink encoding.
 */
export { keyBetween, keysBetween } from "./fractional-index.js";
export { decodePoints, encodePoints, pointsBounds, simplify } from "./ink-codec.js";
export type { InkPoint } from "./ink-codec.js";
export { inkFromPoints, inkFromShape, INK_TOLERANCE } from "./ink.js";
export { shapePoints } from "./shapes.js";
export type { ShapeData, ShapeKind } from "./shapes.js";
export type { InkData } from "./ink.js";
