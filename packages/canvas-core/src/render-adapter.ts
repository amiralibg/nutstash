import type { AnyItemType, ItemSnapshot, Lod } from "./item-type.js";

/** What a DOM render function receives besides the element and item. */
export interface DomRenderContext {
  readonly lod: Lod;
  /** The editor, typed loosely here to avoid an import cycle. */
  readonly editor: unknown;
  /** True on the first call for this element. */
  readonly first: boolean;
}

/** The render value understood by the plain DOM adapter. Called on mount and on change. */
export type DomRender<D extends object = Record<string, unknown>> = (
  el: HTMLElement,
  item: ItemSnapshot<D>,
  ctx: DomRenderContext,
) => void;

/**
 * Bridges the engine's item elements to a UI technology. The engine owns each item's
 * element (position, transform, decoration); the adapter owns what is inside it.
 */
export interface RenderAdapter {
  mount(el: HTMLElement, item: ItemSnapshot, type: AnyItemType, lod: Lod): void;
  update(el: HTMLElement, item: ItemSnapshot, type: AnyItemType, lod: Lod): void;
  unmount(el: HTMLElement, id: string): void;
  /** Called once at the end of every frame that mounted, updated or unmounted items. */
  flush?(): void;
  destroy?(): void;
}

/** Picks the render value for a level of detail. */
export function renderFor<R>(type: { render: R; lod?: { simple?: R } }, lod: Lod): R {
  return lod === "simple" && type.lod?.simple !== undefined ? type.lod.simple : type.render;
}

/** The default adapter: item types render with a {@link DomRender} function. */
export function domAdapter(editor: unknown): RenderAdapter {
  const call = (
    el: HTMLElement,
    item: ItemSnapshot,
    type: AnyItemType,
    lod: Lod,
    first: boolean,
  ) => {
    const r = renderFor(type, lod);
    if (typeof r === "function") (r as DomRender)(el, item, { lod, editor, first });
  };
  return {
    mount: (el, item, type, lod) => call(el, item, type, lod, true),
    update: (el, item, type, lod) => call(el, item, type, lod, false),
    unmount: (el) => el.replaceChildren(),
  };
}
