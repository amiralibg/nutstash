import { HANDLES } from "./resize.js";
import type { Reshape } from "./reshape.js";
import type { Camera } from "./camera.js";
import { inkPath, inkPoints, type InkData } from "./ink.js";
import type { AnyItemType, ItemSnapshot, Lod } from "./item-type.js";
import { pickLod } from "./lod.js";
import { boxContains, expandBox, type Box, type Point } from "./math.js";
import type { RenderAdapter } from "./render-adapter.js";
import type { Selection } from "./selection.js";
import type { Snapping } from "./snap.js";
import type { Store, StoreChange } from "./store.js";

/** Visual tweaks the host applies to an item without changing the document. */
export interface Decoration {
  opacity?: number;
  filter?: string;
  /** Appended after the item's own transform, in item space. */
  transform?: string;
  className?: string;
}

export type Decorate = (id: string, item: ItemSnapshot) => Decoration | null | undefined;

/** Everything the renderer reads from the editor. */
export interface RendererHost {
  readonly store: Store;
  readonly camera: Camera;
  readonly selection: Selection;
  readonly types: ReadonlyMap<string, AnyItemType>;
  readonly adapter: RenderAdapter;
  readonly decorate: Decorate | undefined;
  /** Accessible label for an item. */
  label(id: string): string;
  /** Alignment guides to draw while moving items. */
  readonly snapping?: Snapping;
  /** Points to drag while reshaping a stroke. */
  readonly reshape?: Reshape;
}

/** Per-frame budget for mounting and unmounting item DOM. */
export const MOUNT_BUDGET_MS = 4;
/** The culling query covers the viewport plus this fraction on each side. */
export const CULL_MARGIN = 0.5;

const SVG_NS = "http://www.w3.org/2000/svg";

interface Mounted {
  id: string;
  z: string;
  el: HTMLElement | SVGGElement;
  ink: boolean;
  /** Snapshot last rendered; compared by identity to skip no-op updates. */
  item: ItemSnapshot;
  lod: Lod;
  deco: string;
}

/** Frame counters, exposed for tests and the playground's HUD. */
export interface RenderStats {
  frames: number;
  mounted: number;
  mountsLastFrame: number;
  cullQueries: number;
  lod: Lod;
}

/**
 * The DOM renderer. One world layer carries a single `translate3d() scale()`, written in a
 * requestAnimationFrame only when the camera changed. Items are culled against an R-tree
 * query of the viewport plus a 50 % margin, and mounted in batches capped at 4 ms.
 */
export class Renderer {
  readonly root: HTMLElement;
  readonly world: HTMLDivElement;
  readonly itemsLayer: HTMLDivElement;
  /** World-space layer above items for host annotations (notes beside items). */
  readonly annotations: HTMLDivElement;
  readonly inkLayer: SVGSVGElement;
  readonly inkGroup: SVGGElement;
  readonly overlay: HTMLDivElement;
  readonly liveStroke: SVGPathElement;
  readonly blockCanvas: HTMLCanvasElement;
  readonly liveRegion: HTMLDivElement;
  private readonly marquee: HTMLDivElement;
  private readonly selectionLayer: HTMLDivElement;
  private readonly reshapeLayer: HTMLDivElement;
  private readonly guidesLayer: HTMLDivElement;
  /** Item to focus as soon as it is mounted. */
  private pendingFocus: string | null = null;

  private readonly mounted = new Map<string, Mounted>();
  /** Mounted ids sorted by z, per layer, for ordered insertion. */
  private readonly orderDom: Mounted[] = [];
  private readonly orderInk: Mounted[] = [];
  private readonly mountQueue = new Set<string>();
  private readonly unmountQueue = new Set<string>();
  private readonly dirty = new Set<string>();
  private queryBox: Box | null = null;
  private needCull = true;
  private cameraDirty = true;
  private overlayDirty = true;
  private redecorateAll = false;
  private raf = 0;
  private lod: Lod = "full";
  private settleTimer: ReturnType<typeof setTimeout> | undefined;
  private readonly offs: (() => void)[] = [];
  private readonly resizeObs: ResizeObserver | null;
  private readonly measureIds = new WeakMap<Element, string>();
  readonly stats: RenderStats = {
    frames: 0,
    mounted: 0,
    mountsLastFrame: 0,
    cullQueries: 0,
    lod: "full",
  };

  constructor(
    private readonly host: RendererHost,
    container: HTMLElement,
  ) {
    this.root = container;
    container.classList.add("cv-root");
    container.setAttribute("role", "application");
    container.setAttribute("aria-roledescription", "canvas");
    if (!container.hasAttribute("tabindex")) container.tabIndex = 0;

    this.world = div("cv-world");
    this.inkLayer = document.createElementNS(SVG_NS, "svg");
    this.inkLayer.setAttribute("class", "cv-ink");
    this.inkLayer.setAttribute("aria-hidden", "true");
    this.inkGroup = document.createElementNS(SVG_NS, "g");
    this.inkLayer.append(this.inkGroup);
    this.itemsLayer = div("cv-items");
    this.annotations = div("cv-annotations");
    this.world.append(this.inkLayer, this.itemsLayer, this.annotations);

    this.blockCanvas = document.createElement("canvas");
    this.blockCanvas.className = "cv-block";
    this.blockCanvas.setAttribute("aria-hidden", "true");
    this.blockCanvas.hidden = true;

    this.overlay = div("cv-overlay");
    this.selectionLayer = div("cv-selection");
    this.reshapeLayer = div("cv-reshape");
    this.guidesLayer = div("cv-guides");
    this.marquee = div("cv-marquee");
    this.marquee.hidden = true;
    const liveSvg = document.createElementNS(SVG_NS, "svg");
    liveSvg.setAttribute("class", "cv-live");
    this.liveStroke = document.createElementNS(SVG_NS, "path");
    liveSvg.append(this.liveStroke);
    this.overlay.append(
      this.guidesLayer,
      this.selectionLayer,
      this.reshapeLayer,
      this.marquee,
      liveSvg,
    );

    this.liveRegion = div("cv-sr");
    this.liveRegion.setAttribute("aria-live", "polite");
    this.liveRegion.setAttribute("role", "status");

    container.append(this.world, this.blockCanvas, this.overlay, this.liveRegion);
    injectStyles(container.ownerDocument);

    this.resizeObs =
      typeof ResizeObserver === "function"
        ? new ResizeObserver((entries) => {
            for (const e of entries) {
              if (e.target === this.root) {
                const r = e.contentRect;
                this.host.camera.setViewportSize({ w: r.width, h: r.height });
                continue;
              }
              const id = this.measureIds.get(e.target);
              if (!id) continue;
              const el = e.target as HTMLElement;
              this.host.store.setMeasured(id, { w: el.offsetWidth, h: el.offsetHeight });
              this.overlayDirty = true;
              this.needCull = true;
              this.schedule();
            }
          })
        : null;
    this.resizeObs?.observe(container);
    const r = container.getBoundingClientRect();
    this.host.camera.setViewportSize({ w: r.width || 800, h: r.height || 600 });

    this.offs.push(
      host.camera.subscribe(() => {
        this.cameraDirty = true;
        this.schedule();
      }),
      host.store.events.on("change", this.onStoreChange),
      host.selection.subscribe(() => {
        this.overlayDirty = true;
        this.schedule();
      }),
    );
    for (const source of [host.snapping, host.reshape])
      if (source)
        this.offs.push(
          source.subscribe(() => {
            this.overlayDirty = true;
            this.schedule();
          }),
        );
    this.schedule();
  }

  /** Current level of detail. */
  get currentLod(): Lod {
    return this.lod;
  }

  /** The element of a mounted DOM item, if any. */
  elementFor(id: string): HTMLElement | undefined {
    const m = this.mounted.get(id);
    return m && !m.ink ? (m.el as HTMLElement) : undefined;
  }

  isMounted(id: string): boolean {
    return this.mounted.has(id);
  }

  /** The mounted element of an item (a DOM node, or an SVG group for ink), else null. */
  itemElement(id: string): HTMLElement | SVGGElement | null {
    return this.mounted.get(id)?.el ?? null;
  }

  /** Re-applies `decorate` to some or all mounted items on the next frame. */
  redecorate(ids?: Iterable<string>): void {
    if (ids) for (const id of ids) this.dirty.add(id);
    else this.redecorateAll = true;
    this.schedule();
  }

  /** Forces a culling pass, e.g. after the host changed what `decorate` hides. */
  invalidate(): void {
    this.needCull = true;
    this.overlayDirty = true;
    this.schedule();
  }

  /** Moves keyboard focus to an item, now or as soon as it is mounted. */
  focusItem(id: string): void {
    const el = this.elementFor(id);
    if (el) {
      this.pendingFocus = null;
      el.focus({ preventScroll: true });
    } else {
      this.pendingFocus = id;
      this.needCull = true;
      this.schedule();
    }
  }

  announce(message: string): void {
    this.liveRegion.textContent = "";
    // A fresh text node makes screen readers repeat identical messages.
    requestAnimationFrame(() => (this.liveRegion.textContent = message));
  }

  /** Marquee in screen space, or null to hide it. */
  setMarquee(b: Box | null): void {
    if (!b) {
      this.marquee.hidden = true;
      return;
    }
    this.marquee.hidden = false;
    const s = this.marquee.style;
    s.transform = `translate(${b.x}px,${b.y}px)`;
    s.width = `${b.w}px`;
    s.height = `${b.h}px`;
  }

  /** Live stroke path in screen space (empty string hides it). */
  setLiveStroke(d: string, color?: string, width?: number): void {
    this.liveStroke.setAttribute("d", d);
    if (color) this.liveStroke.style.fill = color;
    if (width !== undefined) this.liveStroke.dataset.w = String(width);
  }

  schedule(): void {
    if (!this.raf) this.raf = requestAnimationFrame(this.frame);
  }

  /** True while mounts are still queued for later frames. */
  get busy(): boolean {
    return this.mountQueue.size > 0;
  }

  /**
   * Runs frames synchronously until nothing is queued (at most `maxFrames`). Tests use this
   * instead of waiting for requestAnimationFrame.
   */
  flushNow(maxFrames = 50): void {
    for (let i = 0; i < maxFrames; i++) {
      if (this.raf) cancelAnimationFrame(this.raf);
      this.raf = 0;
      this.frame(performance.now());
      if (!this.busy) return;
    }
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    clearTimeout(this.settleTimer);
    for (const off of this.offs) off();
    this.resizeObs?.disconnect();
    for (const m of this.mounted.values())
      if (!m.ink) this.host.adapter.unmount(m.el as HTMLElement, m.id);
    this.host.adapter.flush?.();
    this.mounted.clear();
    this.root.replaceChildren();
    this.root.classList.remove("cv-root");
  }

  // ---- frame ----

  private readonly onStoreChange = (c: StoreChange): void => {
    for (const id of c.removed) {
      this.mountQueue.delete(id);
      if (this.mounted.has(id)) this.unmountQueue.add(id);
    }
    for (const id of c.added) this.dirty.add(id);
    for (const id of c.updated) this.dirty.add(id);
    if (c.added.size || c.updated.size) this.needCull = true;
    this.overlayDirty = true;
    this.schedule();
  };

  private readonly frame = (start: number): void => {
    this.raf = 0;
    this.stats.frames++;
    let touched = false;
    const cam = this.host.camera.get();

    if (this.cameraDirty) {
      this.cameraDirty = false;
      this.world.style.transform = `translate3d(${cam.x}px,${cam.y}px,0) scale(${cam.z})`;
      // Compositor scaling is blurry; drop will-change after zooming settles so text re-rasters.
      this.world.style.willChange = "transform";
      clearTimeout(this.settleTimer);
      this.settleTimer = setTimeout(() => (this.world.style.willChange = ""), 180);
      const lod = pickLod(cam.z, this.lod);
      if (lod !== this.lod) this.setLod(lod);
      const vp = this.host.camera.viewport();
      const q = this.queryBox;
      // Re-query when the viewport plus 15 % leaves the query box, or after zooming in far
      // enough that the box holds much more than the margin needs.
      if (
        !q ||
        !boxContains(q, expandBox(vp, vp.w * 0.15, vp.h * 0.15)) ||
        q.w * q.h > 9 * vp.w * vp.h
      ) {
        this.needCull = true;
      }
      this.overlayDirty = true;
      if (this.lod === "block") this.drawBlocks();
    }

    if (this.needCull) {
      this.needCull = false;
      this.cull();
    }

    // Updates to mounted items come first: they are what the user is looking at.
    if (this.redecorateAll) {
      this.redecorateAll = false;
      for (const id of this.mounted.keys()) this.dirty.add(id);
    }
    if (this.dirty.size) {
      for (const id of this.dirty) {
        if (this.mounted.has(id)) {
          this.updateMounted(id);
          touched = true;
        } else if (this.lod !== "block" && this.inQuery(id)) this.mountQueue.add(id);
      }
      this.dirty.clear();
      if (this.lod === "block") this.drawBlocks();
    }

    for (const id of this.unmountQueue) this.unmount(id);
    if (this.unmountQueue.size) touched = true;
    this.unmountQueue.clear();

    let n = 0;
    for (const id of this.mountQueue) {
      this.mountQueue.delete(id);
      if (this.mount(id)) n++;
      if (performance.now() - start > MOUNT_BUDGET_MS) break;
    }
    this.stats.mountsLastFrame = n;
    if (n) touched = true;
    if (touched) this.host.adapter.flush?.();
    this.stats.mounted = this.mounted.size;

    if (this.overlayDirty) {
      this.overlayDirty = false;
      this.drawSelection();
      this.drawReshape();
      this.drawGuides();
    }
    if (this.mountQueue.size) this.schedule();
  };

  private inQuery(id: string): boolean {
    const b = this.host.store.bounds(id);
    const q = this.queryBox;
    return (
      !!b && !!q && b.x <= q.x + q.w && q.x <= b.x + b.w && b.y <= q.y + q.h && q.y <= b.y + b.h
    );
  }

  private cull(): void {
    if (this.lod === "block") {
      for (const id of this.mounted.keys()) this.unmountQueue.add(id);
      this.mountQueue.clear();
      this.queryBox = this.host.camera.viewport();
      return;
    }
    const vp = this.host.camera.viewport();
    const q = expandBox(vp, vp.w * CULL_MARGIN, vp.h * CULL_MARGIN);
    this.queryBox = q;
    this.stats.cullQueries++;
    const visible = new Set(this.host.store.query(q));
    for (const id of this.mounted.keys()) if (!visible.has(id)) this.unmountQueue.add(id);
    for (const id of visible) {
      this.unmountQueue.delete(id);
      if (!this.mounted.has(id)) this.mountQueue.add(id);
    }
    for (const id of this.mountQueue) if (!visible.has(id)) this.mountQueue.delete(id);
    // Nearest-first mounting: what's on screen appears before the margin.
    if (this.mountQueue.size > 1) {
      const c = { x: vp.x + vp.w / 2, y: vp.y + vp.h / 2 };
      const sorted = [...this.mountQueue].sort(
        (a, b) => dist(this.host.store.bounds(a), c) - dist(this.host.store.bounds(b), c),
      );
      this.mountQueue.clear();
      for (const id of sorted) this.mountQueue.add(id);
    }
  }

  private setLod(lod: Lod): void {
    const prev = this.lod;
    this.lod = lod;
    this.stats.lod = lod;
    this.root.dataset.lod = lod;
    this.blockCanvas.hidden = lod !== "block";
    this.world.style.visibility = lod === "block" ? "hidden" : "";
    this.needCull = true;
    if (prev === "block" || lod === "block") this.queryBox = null;
    for (const id of this.mounted.keys()) this.dirty.add(id);
  }

  private decoration(item: ItemSnapshot): { d: Decoration | null; key: string } {
    const d = this.host.decorate?.(item.id, item) ?? null;
    return {
      d,
      key: d
        ? `${d.opacity ?? ""}|${d.filter ?? ""}|${d.transform ?? ""}|${d.className ?? ""}`
        : "",
    };
  }

  private mount(id: string): boolean {
    if (this.mounted.has(id)) return false;
    const item = this.host.store.get(id);
    if (!item) return false;
    const type = this.host.types.get(item.type);
    if (!type) return false;
    const ink = type.layer === "ink";
    const { d, key } = this.decoration(item);
    let el: HTMLElement | SVGGElement;
    if (ink) {
      el = document.createElementNS(SVG_NS, "g");
      this.paintInk(el, item as ItemSnapshot<InkData>, d);
    } else {
      const h = document.createElement("div");
      h.className = "cv-item";
      h.dataset.id = id;
      h.dataset.type = item.type;
      h.tabIndex = 0;
      h.setAttribute("role", "group");
      h.setAttribute("aria-roledescription", item.type);
      h.setAttribute("aria-label", this.host.label(id));
      placeItem(h, item, d, this.host.selection.has(id));
      this.host.adapter.mount(h, item, type, this.lod);
      if (type.measure === "auto" && this.resizeObs) {
        this.measureIds.set(h, id);
        this.resizeObs.observe(h);
      }
      el = h;
    }
    el.setAttribute("data-id", id);
    const m: Mounted = { id, z: item.z, el, ink, item, lod: this.lod, deco: key };
    this.insertOrdered(m);
    this.mounted.set(id, m);
    if (this.pendingFocus === id && !ink) {
      this.pendingFocus = null;
      (el as HTMLElement).focus({ preventScroll: true });
    }
    return true;
  }

  private updateMounted(id: string): void {
    const m = this.mounted.get(id) as Mounted;
    const item = this.host.store.get(id);
    if (!item) return;
    const type = this.host.types.get(item.type);
    if (!type) return;
    const { d, key } = this.decoration(item);
    if (item === m.item && m.lod === this.lod && m.deco === key) {
      if (!m.ink)
        (m.el as HTMLElement).classList.toggle("cv-selected", this.host.selection.has(id));
      return;
    }
    const zChanged = item.z !== m.z;
    if (m.ink) this.paintInk(m.el as SVGGElement, item as ItemSnapshot<InkData>, d);
    else {
      const el = m.el as HTMLElement;
      placeItem(el, item, d, this.host.selection.has(id));
      if (item.data !== m.item.data || m.lod !== this.lod) {
        el.setAttribute("aria-label", this.host.label(id));
        this.host.adapter.update(el, item, type, this.lod);
      }
    }
    m.item = item;
    m.lod = this.lod;
    m.deco = key;
    if (zChanged) {
      this.removeOrdered(m);
      m.z = item.z;
      this.insertOrdered(m);
    }
  }

  private unmount(id: string): void {
    const m = this.mounted.get(id);
    if (!m) return;
    if (!m.ink) {
      this.resizeObs?.unobserve(m.el);
      this.host.adapter.unmount(m.el as HTMLElement, id);
    }
    this.removeOrdered(m);
    m.el.remove();
    this.mounted.delete(id);
  }

  private insertOrdered(m: Mounted): void {
    const order = m.ink ? this.orderInk : this.orderDom;
    let lo = 0,
      hi = order.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      const o = order[mid] as Mounted;
      if (o.z < m.z || (o.z === m.z && o.id < m.id)) lo = mid + 1;
      else hi = mid;
    }
    const next = order[lo];
    order.splice(lo, 0, m);
    const parent = m.ink ? this.inkGroup : this.itemsLayer;
    parent.insertBefore(m.el, next ? next.el : null);
  }

  private removeOrdered(m: Mounted): void {
    const order = m.ink ? this.orderInk : this.orderDom;
    const i = order.indexOf(m);
    if (i >= 0) order.splice(i, 1);
  }

  private paintInk(g: SVGGElement, item: ItemSnapshot<InkData>, d: Decoration | null): void {
    const simple = this.lod !== "full";
    g.setAttribute(
      "transform",
      `translate(${item.x} ${item.y})${item.rotation ? ` rotate(${item.rotation})` : ""}${item.scale !== 1 ? ` scale(${item.scale})` : ""}${d?.transform ? ` ${d.transform}` : ""}`,
    );
    g.style.opacity = d?.opacity !== undefined ? String(d.opacity) : "";
    g.style.filter = d?.filter ?? "";
    g.setAttribute(
      "class",
      `cv-stroke${d?.className ? ` ${d.className}` : ""}${this.host.selection.has(item.id) ? " cv-selected" : ""}`,
    );
    const color = item.data.color ?? "var(--canvas-ink, currentColor)";
    let fillPath = g.firstChild as SVGPathElement | null;
    let strokePath = fillPath?.nextSibling as SVGPathElement | null;
    if (!fillPath) {
      fillPath = document.createElementNS(SVG_NS, "path");
      strokePath = document.createElementNS(SVG_NS, "path");
      g.append(fillPath, strokePath);
    }
    if (item.data.fill) {
      const pts = inkPoints(item.data);
      fillPath.setAttribute(
        "d",
        pts.length ? "M" + pts.map((p) => `${p.x} ${p.y}`).join("L") + "Z" : "",
      );
      fillPath.style.fill = item.data.fill;
    } else fillPath.setAttribute("d", "");
    const sp = strokePath as SVGPathElement;
    sp.setAttribute("d", inkPath(item.data, simple));
    if (simple) {
      sp.style.fill = "none";
      sp.style.stroke = color;
      sp.style.strokeWidth = String(item.data.size);
    } else {
      sp.style.fill = color;
      sp.style.stroke = "none";
    }
  }

  private drawBlocks(): void {
    const c = this.blockCanvas;
    const { w, h } = this.host.camera.viewportSize;
    const dpr = Math.min(2, globalThis.devicePixelRatio || 1);
    if (c.width !== Math.round(w * dpr) || c.height !== Math.round(h * dpr)) {
      c.width = Math.round(w * dpr);
      c.height = Math.round(h * dpr);
      c.style.width = `${w}px`;
      c.style.height = `${h}px`;
    }
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const cam = this.host.camera.get();
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.setTransform(dpr * cam.z, 0, 0, dpr * cam.z, dpr * cam.x, dpr * cam.y);
    const style = getComputedStyle(this.root);
    const block = style.getPropertyValue("--canvas-block").trim() || "rgba(128,128,128,.35)";
    const ink = style.getPropertyValue("--canvas-ink").trim() || "rgba(128,128,128,.8)";
    const ids = this.host.store.query(this.host.camera.viewport());
    ctx.fillStyle = block;
    ctx.strokeStyle = ink;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    for (const id of ids) {
      const item = this.host.store.get(id);
      if (!item) continue;
      const type = this.host.types.get(item.type);
      if (!type) continue;
      const deco = this.host.decorate?.(id, item);
      ctx.globalAlpha = deco?.opacity ?? 1;
      if (type.layer === "ink") {
        const data = item.data as unknown as InkData;
        const pts = inkPoints(data);
        if (pts.length < 2) continue;
        ctx.lineWidth = Math.max(data.size, 1.5 / cam.z) * item.scale;
        ctx.beginPath();
        const step = Math.max(1, Math.floor(pts.length / 24));
        for (let i = 0; i < pts.length; i += step) {
          const p = pts[i] as { x: number; y: number };
          const x = item.x + p.x * item.scale,
            y = item.y + p.y * item.scale;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      } else if (type.lod?.block !== false) {
        const b = this.host.store.bounds(id);
        if (b) ctx.fillRect(b.x, b.y, b.w, Math.max(b.h, 2 / cam.z));
      }
    }
    ctx.globalAlpha = 1;
  }

  private drawGuides(): void {
    const guides = this.host.snapping?.guides ?? [];
    const layer = this.guidesLayer;
    while (layer.children.length > guides.length) layer.lastChild?.remove();
    while (layer.children.length < guides.length) layer.append(div("cv-guide"));
    const cam = this.host.camera;
    guides.forEach((g, i) => {
      const el = layer.children[i] as HTMLElement;
      const a = cam.worldToScreen(g.axis === "x" ? { x: g.at, y: g.from } : { x: g.from, y: g.at });
      const len = (g.to - g.from) * cam.get().z;
      el.dataset.axis = g.axis;
      el.style.transform = `translate(${a.x}px,${a.y}px)`;
      el.style.width = g.axis === "x" ? "1px" : `${len}px`;
      el.style.height = g.axis === "x" ? `${len}px` : "1px";
    });
  }

  private drawReshape(): void {
    const r = this.host.reshape;
    const layer = this.reshapeLayer;
    const pts = r?.id ? r.points : [];
    // While reshaping, the points replace the resize handles.
    this.selectionLayer.classList.toggle("cv-reshaping", pts.length > 0);
    while (layer.children.length > pts.length) layer.lastChild?.remove();
    while (layer.children.length < pts.length) {
      const el = div("cv-point");
      el.dataset.handle = `p:${layer.children.length}`;
      layer.append(el);
    }
    pts.forEach((p, i) => {
      const s = this.host.camera.worldToScreen(p);
      (layer.children[i] as HTMLElement).style.transform = `translate(${s.x}px,${s.y}px)`;
    });
  }

  private drawSelection(): void {
    const ids = this.host.selection.ids;
    const layer = this.selectionLayer;
    const cam = this.host.camera;
    const boxes: Box[] = [];
    for (const id of ids) {
      const b = this.host.store.bounds(id);
      if (b) boxes.push(b);
    }
    // Reuse elements: one box per selected item, plus one group box with handles.
    while (layer.children.length > boxes.length + 1) layer.lastChild?.remove();
    while (layer.children.length < boxes.length + 1) layer.append(div("cv-sel-box"));
    const toScreen = (b: Box) => {
      const p = cam.worldToScreen(b);
      const z = cam.get().z;
      return { x: p.x, y: p.y, w: b.w * z, h: b.h * z };
    };
    boxes.forEach((b, i) => setBox(layer.children[i] as HTMLElement, toScreen(b), "cv-sel-box"));
    const group = layer.children[boxes.length] as HTMLElement;
    const union = boxes.length ? boxes.reduce((a, b) => unionOf(a, b)) : null;
    if (!union) {
      group.hidden = true;
      return;
    }
    group.hidden = false;
    setBox(group, toScreen(union), "cv-sel-group");
    if (!group.firstChild) {
      for (const h of HANDLES) {
        const handle = div("cv-handle");
        handle.dataset.handle = h;
        group.append(handle);
      }
    }
    const modes = ids.map((id) => this.host.types.get(this.host.store.get(id)?.type ?? "")?.resize);
    const resizable = modes.some((m) => m !== "none");
    group.classList.toggle("cv-no-handles", !resizable);
    // Edges change one dimension: only items that resize as a box can do that.
    group.classList.toggle("cv-corners-only", !modes.some((m) => m === "box"));
  }
}

function dist(b: Box | undefined, c: Point): number {
  if (!b) return Infinity;
  const dx = b.x + b.w / 2 - c.x,
    dy = b.y + b.h / 2 - c.y;
  return dx * dx + dy * dy;
}

function unionOf(a: Box, b: Box): Box {
  const x = Math.min(a.x, b.x),
    y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

function setBox(el: HTMLElement, b: Box, cls: string): void {
  el.className = cls;
  el.style.transform = `translate(${b.x}px,${b.y}px)`;
  el.style.width = `${b.w}px`;
  el.style.height = `${b.h}px`;
}

function placeItem(
  el: HTMLElement,
  item: ItemSnapshot,
  d: Decoration | null,
  selected: boolean,
): void {
  let t = `translate3d(${item.x}px,${item.y}px,0)`;
  if (item.rotation) t += ` rotate(${item.rotation}deg)`;
  if (item.scale !== 1) t += ` scale(${item.scale})`;
  if (d?.transform) t += ` ${d.transform}`;
  const s = el.style;
  s.transform = t;
  if (item.w > 0) s.width = `${item.w}px`;
  else s.removeProperty("width");
  if (item.h > 0) s.height = `${item.h}px`;
  else s.removeProperty("height");
  s.opacity = d?.opacity !== undefined ? String(d.opacity) : "";
  s.filter = d?.filter ?? "";
  el.className = `cv-item${d?.className ? ` ${d.className}` : ""}${selected ? " cv-selected" : ""}`;
}

function div(cls: string): HTMLDivElement {
  const d = document.createElement("div");
  d.className = cls;
  return d;
}

const STYLE_ID = "cv-core-styles";
/** Structural CSS only; colours come from the host through custom properties. */
export const CORE_CSS = `
:where(.cv-root){position:relative;overflow:hidden;touch-action:none;user-select:none;-webkit-user-select:none;outline:none;contain:layout paint}
.cv-world{position:absolute;left:0;top:0;transform-origin:0 0}
.cv-ink{position:absolute;left:0;top:0;width:1px;height:1px;overflow:visible;pointer-events:none}
.cv-items,.cv-annotations{position:absolute;left:0;top:0}
.cv-item{position:absolute;left:0;top:0;transform-origin:0 0;contain:layout style}
.cv-item:focus-visible{outline:2px solid var(--canvas-accent,#8d9aff);outline-offset:6px;border-radius:6px}
.cv-block{position:absolute;inset:0;pointer-events:none}
.cv-overlay{position:absolute;inset:0;pointer-events:none;overflow:hidden}
.cv-sel-box,.cv-sel-group,.cv-marquee{position:absolute;left:0;top:0;transform-origin:0 0}
.cv-sel-box{outline:1px solid color-mix(in srgb,var(--canvas-accent,#8d9aff) 70%,transparent);outline-offset:4px;border-radius:4px}
.cv-sel-group{outline:1px dashed color-mix(in srgb,var(--canvas-accent,#8d9aff) 45%,transparent);outline-offset:8px}
.cv-sel-group[hidden]{display:none}
.cv-reshaping .cv-handle{display:none}
.cv-point{position:absolute;left:0;top:0;width:11px;height:11px;margin:-5.5px;border-radius:50%;background:var(--canvas-bg,#000);border:1.5px solid var(--canvas-accent,#8d9aff);pointer-events:auto;cursor:move;box-sizing:border-box}
.cv-point:hover{background:var(--canvas-accent,#8d9aff)}
.cv-handle{position:absolute;width:10px;height:10px;margin:-5px;border-radius:3px;background:var(--canvas-bg,#000);border:1.5px solid var(--canvas-accent,#8d9aff);pointer-events:auto}
.cv-no-handles .cv-handle{display:none}
.cv-handle[data-handle=nw]{left:-8px;top:-8px;cursor:nwse-resize}
.cv-handle[data-handle=ne]{right:-8px;top:-8px;cursor:nesw-resize}
.cv-handle[data-handle=se]{right:-8px;bottom:-8px;cursor:nwse-resize}
.cv-handle[data-handle=sw]{left:-8px;bottom:-8px;cursor:nesw-resize}
.cv-handle[data-handle=n]{left:50%;top:-8px;cursor:ns-resize}
.cv-handle[data-handle=s]{left:50%;bottom:-8px;cursor:ns-resize}
.cv-handle[data-handle=e]{right:-8px;top:50%;cursor:ew-resize}
.cv-handle[data-handle=w]{left:-8px;top:50%;cursor:ew-resize}
.cv-corners-only .cv-handle[data-handle=n],.cv-corners-only .cv-handle[data-handle=s],.cv-corners-only .cv-handle[data-handle=e],.cv-corners-only .cv-handle[data-handle=w]{display:none}
.cv-marquee{background:color-mix(in srgb,var(--canvas-accent,#8d9aff) 10%,transparent);border:1px solid color-mix(in srgb,var(--canvas-accent,#8d9aff) 55%,transparent);border-radius:2px}
.cv-marquee[hidden]{display:none}
.cv-guide{position:absolute;left:0;top:0;background:var(--canvas-guide,var(--canvas-accent,#8d9aff))}
.cv-live{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.cv-live path{fill:var(--canvas-ink,currentColor)}
.cv-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
@media (prefers-reduced-motion:reduce){.cv-item,.cv-stroke{transition:none!important}}
`;

function injectStyles(doc: Document): void {
  if (doc.getElementById(STYLE_ID)) return;
  const s = doc.createElement("style");
  s.id = STYLE_ID;
  s.textContent = CORE_CSS;
  doc.head.append(s);
}
