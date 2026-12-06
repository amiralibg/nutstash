import type { Lod } from "./item-type.js";

/** Screen-scale thresholds for each level, with a band of hysteresis around each. */
export const LOD_FULL = 0.5;
export const LOD_SIMPLE = 0.2;
export const LOD_HYSTERESIS = 0.04;

/** Picks the level for zoom `z`, staying at `prev` while inside the hysteresis band. */
export function pickLod(z: number, prev: Lod): Lod {
  const h = LOD_HYSTERESIS;
  if (prev === "full") return z >= LOD_FULL - h ? "full" : z >= LOD_SIMPLE ? "simple" : "block";
  if (prev === "simple") {
    if (z >= LOD_FULL + h) return "full";
    if (z < LOD_SIMPLE - h) return "block";
    return "simple";
  }
  return z >= LOD_FULL ? "full" : z >= LOD_SIMPLE + h ? "simple" : "block";
}
