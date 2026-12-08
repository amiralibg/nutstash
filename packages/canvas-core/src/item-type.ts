import type { Box, Point, Size } from "./math.js";

/**
 * The subset of Standard Schema (https://standardschema.dev) the engine relies on.
 * Zod, Valibot and ArkType schemas all satisfy it.
 */
export interface Validator<T> {
  readonly "~standard": {
    readonly version: 1;
    readonly vendor: string;
    readonly validate: (value: unknown) => ValidationResult<T> | Promise<ValidationResult<T>>;
    readonly types?: { readonly input: unknown; readonly output: T } | undefined;
  };
}

export type ValidationResult<T> =
  | { readonly value: T; readonly issues?: undefined }
  | { readonly issues: ReadonlyArray<{ readonly message: string }> };

/** Level of detail, picked from the on-screen scale with hysteresis. */
export type Lod = "full" | "simple" | "block";

/** Plain, immutable view of one item. Cached by the store until the item changes. */
export interface ItemSnapshot<D extends object = Record<string, unknown>> {
  readonly id: string;
  readonly type: string;
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly rotation: number;
  readonly scale: number;
  /** Fractional index; higher draws on top. */
  readonly z: string;
  readonly data: Readonly<D>;
  /** Owned by the host app. The engine copies it but never reads it. */
  readonly meta: Readonly<Record<string, unknown>>;
}

/** Handed to item-type callbacks that act on one item. */
export interface ItemContext<D extends object> {
  readonly id: string;
  readonly item: ItemSnapshot<D>;
  /** Shallow-merges `patch` into the item's data in one undoable step. */
  updateData(patch: Partial<D>): void;
  /** The editor, typed loosely to keep this module free of a cycle. */
  readonly editor: unknown;
}

/** Where an item is drawn. `ink` items are drawn by the engine in its SVG layer. */
export type ItemLayer = "dom" | "ink";

/**
 * Describes one kind of canvas item. `R` is whatever the renderer adapter understands:
 * a DOM render function for the plain adapter, a React component for canvas-react.
 */
export interface ItemType<D extends object = Record<string, unknown>, R = unknown> {
  readonly type: string;
  readonly version: number;
  readonly schema: Validator<D>;
  readonly layer?: ItemLayer;
  create(init: Partial<D>): D;
  migrate?(data: unknown, fromVersion: number): D;
  /** World-space bounds. `measured` is the DOM size when `measure` is "auto". */
  bounds(item: ItemSnapshot<D>, measured?: Size): Box;
  readonly measure?: "auto" | "none";
  readonly render: R;
  readonly lod?: { readonly simple?: R; readonly block?: false };
  /** Accessible name for the item, e.g. its first line. */
  label?(item: ItemSnapshot<D>): string;
  open?(ctx: ItemContext<D>): void;
  readonly actions?: Readonly<Record<string, (ctx: ItemContext<D>, arg?: unknown) => void>>;
  hitTest?(item: ItemSnapshot<D>, p: Point, tolerance: number): boolean;
  /**
   * How resize handles change the item: `scale` (uniformly, the default), `box` (width and
   * height on their own, through {@link ItemType.resizeTo}) or `none` (it only moves).
   */
  readonly resize?: "scale" | "box" | "none";
  /**
   * For `resize: "box"`: the change that fits the item to `to`, its new world box (where
   * `x`/`y` and `w`/`h` times `scale` land). Default: `{ x, y, w, h }` with scale undone.
   * Ink uses it to move its points, so the pen keeps its width.
   */
  resizeTo?(item: ItemSnapshot<D>, to: Box): ResizePatch<D>;
  readonly clipboard?: { toText?(d: D): string; toHtml?(d: D): string };
}

/** What {@link ItemType.resizeTo} returns: new geometry, and data when the shape changes. */
export interface ResizePatch<D extends object> {
  x: number;
  y: number;
  w?: number;
  h?: number;
  scale?: number;
  data?: Partial<D>;
}

/** Any item type, for collections. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any -- variance escape hatch for heterogeneous registries; public APIs stay typed through ItemType<D, R>.
export type AnyItemType<R = unknown> = ItemType<any, R>;

/** Synchronous validation; async validators are rejected because writes are synchronous. */
export function validateSync<T>(schema: Validator<T>, value: unknown): T {
  const result = schema["~standard"].validate(value);
  if (result instanceof Promise) throw new TypeError("Item schemas must validate synchronously");
  if (result.issues) {
    throw new TypeError(`Invalid item data: ${result.issues.map((i) => i.message).join("; ")}`);
  }
  return result.value;
}

/** Identity helper that keeps `D` inferred from the definition. */
export function defineItemType<D extends object, R>(t: ItemType<D, R>): ItemType<D, R> {
  return t;
}

/** Minimal validator for types that need none: accepts any object. */
export function anyObject<D extends object>(): Validator<D> {
  return {
    "~standard": {
      version: 1,
      vendor: "wisp",
      validate: (value) =>
        typeof value === "object" && value !== null
          ? { value: value as D }
          : { issues: [{ message: "expected an object" }] },
    },
  };
}
