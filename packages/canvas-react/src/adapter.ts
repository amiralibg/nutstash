import type { AnyItemType, Editor, ItemSnapshot, Lod, RenderAdapter } from "@wisp/canvas-core";
import { renderFor } from "@wisp/canvas-core";
import type { ComponentType } from "react";

/** Props every React item component receives. */
export interface ItemProps<D extends object = Record<string, unknown>> {
  readonly item: ItemSnapshot<D>;
  readonly editor: Editor;
  readonly lod: Lod;
}

/** The render value for item types used with canvas-react. */
export type ItemComponent<D extends object = Record<string, unknown>> = ComponentType<ItemProps<D>>;

/** One mounted item element and what to render into it. */
export interface PortalEntry {
  readonly id: string;
  readonly el: HTMLElement;
  readonly item: ItemSnapshot;
  readonly Component: ItemComponent;
  readonly lod: Lod;
}

/**
 * Holds the item elements the engine mounted and publishes them to `<Canvas>` as portals.
 * Changes are batched: React sees one update per engine frame, and none at all while the
 * camera moves without mounting anything.
 */
export class PortalHost {
  private entries = new Map<string, PortalEntry>();
  private snapshot: readonly PortalEntry[] = [];
  private dirty = false;
  private readonly subs = new Set<() => void>();
  /** Number of times React was asked to re-render the portals. */
  flushes = 0;

  set(entry: PortalEntry): void {
    this.entries.set(entry.id, entry);
    this.dirty = true;
  }

  delete(id: string): void {
    if (this.entries.delete(id)) this.dirty = true;
  }

  flush(): void {
    if (!this.dirty) return;
    this.dirty = false;
    this.snapshot = [...this.entries.values()];
    this.flushes++;
    for (const cb of [...this.subs]) cb();
  }

  subscribe = (cb: () => void): (() => void) => {
    this.subs.add(cb);
    return () => this.subs.delete(cb);
  };

  getSnapshot = (): readonly PortalEntry[] => this.snapshot;
}

const hosts = new WeakMap<Editor, PortalHost>();

/** The portal host of an editor created with {@link reactAdapter}. */
export function portalHostOf(editor: Editor): PortalHost | undefined {
  return hosts.get(editor);
}

function componentFor(type: AnyItemType, lod: Lod): ItemComponent | null {
  const r = renderFor(type, lod);
  return typeof r === "function" || (typeof r === "object" && r !== null)
    ? (r as ItemComponent)
    : null;
}

/** Pass as `adapter` to `createEditor` so item types render with React components. */
export function reactAdapter(editor: Editor): RenderAdapter {
  const host = new PortalHost();
  hosts.set(editor, host);
  const put = (el: HTMLElement, item: ItemSnapshot, type: AnyItemType, lod: Lod) => {
    const Component = componentFor(type, lod);
    if (Component) host.set({ id: item.id, el, item, Component, lod });
  };
  return {
    mount: put,
    update: put,
    unmount: (_el, id) => host.delete(id),
    flush: () => host.flush(),
  };
}
