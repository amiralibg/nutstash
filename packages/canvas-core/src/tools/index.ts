import { drawTool } from "./draw.js";
import { eraseTool } from "./erase.js";
import { panTool } from "./pan.js";
import { selectTool } from "./select.js";
import { arrowTool, ellipseTool, rectTool } from "./shape.js";

export { drawTool, eraseTool, panTool, selectTool };
export { arrowTool, ellipseTool, rectTool, shapeTool } from "./shape.js";
export type { ShapeToolData } from "./shape.js";
export { DRAG_THRESHOLD } from "./select.js";
export { ERASER_RADIUS } from "./erase.js";
export * from "./tool.js";

/** The tools every editor starts with. */
export const coreTools = [
  selectTool,
  drawTool,
  eraseTool,
  panTool,
  rectTool,
  ellipseTool,
  arrowTool,
] as const;
