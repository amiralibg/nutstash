import { keepArrowsAttached } from "./bindings.js";
import { Reshape } from "./reshape.js";
import type { ShapeKind } from "./shapes.js";
import * as Y from "yjs";
import type { BlobStore } from "./blobs.js";
import { Camera, type CameraStore, type FitOptions } from "./camera.js";
import { Emitter } from "./emitter.js";
import { keyBetween, keysBetween } from "./fractional-index.js";
import { History } from "./history.js";
import type { InkPoint } from "./ink-codec.js";
import { inkType } from "./ink.js";
import { InputController } from "./input.js";
import type { AnyItemType, ItemContext, ItemSnapshot } from "./item-type.js";
import { boxContainsPoint, expandBox, unionBoxes, type Box, type Point } from "./math.js";
import { domAdapter, type RenderAdapter } from "./render-adapter.js";
import { Renderer, type Decorate } from "./renderer.js";
import { Selection } from "./selection.js";
import { nearestInDirection, Snapping, type Direction, type SnappingOptions } from "./snap.js";
import { Store, type CreateItemInput, type StoreChange, type UpdateItemInput } from "./store.js";
import { ToolManager, type ToolDefinition } from "./tools/tool.js";
import { coreTools } from "./tools/index.js";

/**
 * An opt-in extension of the editor (layout rules, behaviours). Plugins are passed to
 * {@link createEditor} and set up once, after the editor's own parts exist; each lives in
 * its own module so apps that don't use it don't ship it.
 *
 * @example
 * const logger: EditorPlugin<{ count(): number }> = {
 *   name: "logger",
 *   setup(editor) {
 *     let n = 0;
 *     const off = editor.on("change", () => n++);
 *     return { api: { count: () => n }, dispose: off };
 *   },
 * };
 * const editor = createEditor({ plugins: [logger] });
 */
export interface EditorPlugin<Api = unknown> {
  /** Unique per editor; {@link Editor.plugin} finds the plugin's API by it. */
  readonly name: string;
  setup(editor: Editor): PluginInstance<Api>;
}

/** What a plugin's `setup` returns. */
export interface PluginInstance<Api = unknown> {
  /** Methods the host can call, through {@link Editor.plugin} or the plugin's own helper. */
  readonly api: Api;
  /** Called by `editor.destroy()`. */
  dispose?(): void;
}

/** Keeps a Y.Doc somewhere durable (IndexedDB, a server). */
export interface Persistence {
  /** Resolves once stored content has been loaded into the doc. */
  readonly whenSynced: Promise<unknown>;
  destroy(): void | Promise<void>;
}

export interface EditorOptions {
  doc?: Y.Doc;
  /** Item types besides the built-in `ink`. */
  types?: readonly AnyItemType[];
  /** Tools besides the core Select, Draw, Erase and Pan. */
  tools?: readonly ToolDefinition<string, never, Editor>[] | readonly ToolDefinition[];
  initialTool?: string;
  persistence?: (doc: Y.Doc) => Persistence;
  blobs?: BlobStore;
  camera?: CameraStore;
  /** Visual tweaks per item (fading, spotlight). Re-run with `editor.redecorate()`. */
  decorate?: Decorate;
  /** Renders item content. Defaults to the DOM adapter (render functions). */
  adapter?: (editor: Editor) => RenderAdapter;
  /** Long-press duration for the `hold` event. */
  holdMs?: number;
  /** Pen size for the Draw tool, in world pixels. */
  inkSize?: number;
  /** Snapping and alignment guides while moving items. On by default; `false` turns it off. */
  snapping?: boolean | SnappingOptions;
  /** Which items the Erase tool removes. Default: everything it touches. */
  erasable?: (item: ItemSnapshot) => boolean;
  /** Opt-in extensions, set up in order once the editor is built. */
  plugins?: readonly EditorPlugin<unknown>[];
}

/** Events the editor emits. */
export interface EditorEvents {
  change: StoreChange;
  unknownType: string;
  /** A stroke was drawn; `points` are the raw world points. */
  /** A stroke or shape was drawn. `shape` says which shape, when it is one. */
  strokeCommit: { id: string; points: readonly InkPoint[]; shape?: ShapeKind };
  itemCreate: { ids: readonly string[] };
  itemDelete: { ids: readonly string[]; items: readonly ItemSnapshot[] };
  /** Long press on an item without moving. */
  hold: { id: string };
  /** An item was opened (double-click, Enter). */
  open: { id: string };
  /** A drag or resize of these items finished. Changes made here join its undo step. */
  transformEnd: { ids: readonly string[]; kind: "move" | "resize" };
  /** A click on empty canvas. */
  canvasClick: { world: Point; screen: Point; pointerType: string };
  /** Pasted content the engine couldn't turn into items itself. */
  paste: { text: string; html: string; files: readonly File[]; world: Point };
  toolChange: string;
  [key: string]: unknown;
}

/** Serialised items on the clipboard. */
interface ClipPayload {
  canvas: 1;
  items: {
    type: string;
    x: number;
    y: number;
    w: number;
    h: number;
    rotation: number;
    scale: number;
    data: Record<string, unknown>;
    meta: Record<string, unknown>;
  }[];
}

const CLIP_MARKER = "data-canvas-clip";

function toBase64(text: string): string {
  let s = "";
  for (const b of new TextEncoder().encode(text)) s += String.fromCharCode(b);
  return btoa(s);
}

function fromBase64(b64: string): string {
  return new TextDecoder().decode(Uint8Array.from(atob(b64), (c) => c.charCodeAt(0)));
}

function encodeValue(v: unknown): unknown {
  if (v instanceof Uint8Array) {
    let s = "";
    for (const b of v) s += String.fromCharCode(b);
    return { $bytes: btoa(s) };
  }
  return v;
}

function decodeValue(v: unknown): unknown {
  if (
    v &&
    typeof v === "object" &&
    "$bytes" in v &&
    typeof (v as { $bytes: unknown }).$bytes === "string"
  ) {
    const s = atob((v as { $bytes: string }).$bytes);
    return Uint8Array.from(s, (c) => c.charCodeAt(0));
  }
  return v;
}

/**
 * The canvas editor: one object that owns the document, camera, selection, undo history,
 * tools and (once mounted) the renderer and input.
 *
 * @example
 * const editor = createEditor({ types: [noteType] });
 * editor.mount(document.getElementById("canvas")!);
 * editor.store.create({ type: "note", x: 0, y: 0, data: { text: "hi" } });
 */
export class Editor {
  readonly doc: Y.Doc;
  readonly types: ReadonlyMap<string, AnyItemType>;
  readonly store: Store;
  readonly camera: Camera;
  readonly selection = new Selection();
  readonly history: History;
  readonly snapping: Snapping;
  /** Point editing for strokes, loops and shapes (double-click or Enter on one). */
  readonly reshape: Reshape;
  readonly tools: ToolManager<Editor>;
  readonly blobs: BlobStore | undefined;
  readonly persistence: Persistence | undefined;
  readonly options: Readonly<EditorOptions>;
  private readonly emitter = new Emitter<EditorEvents>();
  private renderer: Renderer | null = null;
  private input: InputController | null = null;
  private clip: ClipPayload | null = null;
  private pasteCount = 0;
  private readonly plugins = new Map<string, PluginInstance>();

  constructor(options: EditorOptions = {}) {
    this.options = options;
    this.doc = options.doc ?? new Y.Doc();
    const types = new Map<string, AnyItemType>([[inkType.type, inkType as AnyItemType]]);
    for (const t of options.types ?? []) types.set(t.type, t);
    this.types = types;
    this.store = new Store(types, this.doc);
    this.camera = new Camera(options.camera);
    this.history = new History(this.store.items, this.selection);
    this.snapping = new Snapping(this.store, this.camera, options.snapping);
    this.reshape = new Reshape(this.store, this.selection);
    this.tools = new ToolManager<Editor>(this);
    this.tools.register(
      ...coreTools,
      ...((options.tools ?? []) as ToolDefinition<string, unknown, Editor>[]),
    );
    this.tools.set(options.initialTool ?? "select");
    this.tools.subscribe(() => {
      this.emitter.emit("toolChange", this.tools.current);
      if (this.renderer) this.renderer.root.style.cursor = this.tools.cursor;
    });
    this.blobs = options.blobs;
    this.persistence = options.persistence?.(this.doc);
    this.store.events.on("change", (c) => {
      // Drop deleted ids from the selection.
      if (c.removed.size && this.selection.ids.some((id) => c.removed.has(id))) {
        this.selection.remove(c.removed);
      }
      this.emitter.emit("change", c);
    });
    this.store.events.on("unknownType", (t) => this.emitter.emit("unknownType", t));
    keepArrowsAttached(this);
    for (const p of options.plugins ?? []) {
      if (this.plugins.has(p.name)) throw new Error(`Plugin "${p.name}" is added twice`);
      this.plugins.set(p.name, p.setup(this));
    }
  }

  /** The API of a plugin by name, or undefined when it isn't installed. */
  plugin(name: string): unknown {
    return this.plugins.get(name)?.api;
  }

  // ---- lifecycle ----

  /** Attaches the renderer and input to `el`. Call once. */
  mount(el: HTMLElement): void {
    if (this.renderer) throw new Error("Editor is already mounted");
    this.renderer = new Renderer(
      {
        store: this.store,
        camera: this.camera,
        selection: this.selection,
        types: this.types,
        adapter: (this.options.adapter ?? domAdapter)(this),
        decorate: this.options.decorate,
        label: (id) => this.label(id),
        snapping: this.snapping,
        reshape: this.reshape,
      },
      el,
    );
    this.renderer.root.style.cursor = this.tools.cursor;
    this.input = new InputController(this, this.renderer);
  }

  /** Detaches the renderer and input; the document, camera and history stay. */
  unmount(): void {
    this.tools.cancel();
    this.input?.destroy();
    this.renderer?.destroy();
    this.input = null;
    this.renderer = null;
  }

  /** Detaches from the DOM and releases everything. */
  destroy(): void {
    for (const p of this.plugins.values()) p.dispose?.();
    this.plugins.clear();
    this.unmount();
    this.camera.destroy();
    this.history.destroy();
    this.store.destroy();
    void this.persistence?.destroy();
    this.emitter.clear();
  }

  /** The renderer, once mounted. */
  get view(): Renderer | null {
    return this.renderer;
  }

  on<K extends keyof EditorEvents>(event: K, cb: (payload: EditorEvents[K]) => void): () => void {
    return this.emitter.on(event, cb);
  }

  /** For tools and the input layer. Hosts listen with `on`. */
  emit<K extends keyof EditorEvents>(event: K, payload: EditorEvents[K]): void {
    this.emitter.emit(event, payload);
  }

  // ---- coordinates and hit testing ----

  screenToWorld(p: Point): Point {
    return this.camera.screenToWorld(p);
  }

  worldToScreen(p: Point): Point {
    return this.camera.worldToScreen(p);
  }

  /** Topmost item at a screen point, or null. `tolerance` is in screen pixels. */
  hitTest(screen: Point, tolerance = 4): string | null {
    const ids = this.hitTestAll(screen, tolerance);
    return ids[0] ?? null;
  }

  /** Every item at a screen point, topmost first. */
  hitTestAll(screen: Point, tolerance = 4): string[] {
    const w = this.screenToWorld(screen);
    const tol = tolerance / this.camera.get().z;
    const ids = this.store.query(expandBox({ x: w.x, y: w.y, w: 0, h: 0 }, tol));
    const hits: ItemSnapshot[] = [];
    for (const id of ids) {
      const item = this.store.get(id);
      if (!item) continue;
      const type = this.types.get(item.type);
      if (!type) continue;
      const ok = type.hitTest
        ? type.hitTest(item, w, tol)
        : boxContainsPoint(this.store.bounds(id) as Box, w, tol);
      if (ok) hits.push(item);
    }
    hits.sort((a, b) => (a.z < b.z ? 1 : a.z > b.z ? -1 : 0));
    return hits.map((h) => h.id);
  }

  /** Accessible name of an item. */
  label(id: string): string {
    const item = this.store.get(id);
    if (!item) return "";
    return this.types.get(item.type)?.label?.(item) ?? item.type;
  }

  // ---- item helpers ----

  /** Creates items in one undo step and emits `itemCreate`. Returns their ids. */
  createItems(inputs: readonly CreateItemInput<Record<string, unknown>>[]): string[] {
    const ids: string[] = [];
    this.store.transact(() => {
      let z = this.store.topZ();
      for (const input of inputs) {
        z = input.z ?? keyBetween(z, null);
        ids.push(this.store.create({ ...input, z }));
      }
    });
    if (ids.length) this.emit("itemCreate", { ids });
    return ids;
  }

  /** Deletes items in one undo step and emits `itemDelete`. */
  deleteItems(ids: Iterable<string>): void {
    const list = [...ids].filter((id) => this.store.has(id));
    if (!list.length) return;
    const items = list.map((id) => this.store.get(id) as ItemSnapshot);
    this.store.delete(list);
    this.emit("itemDelete", { ids: list, items });
    this.view?.announce(list.length === 1 ? "Deleted 1 item" : `Deleted ${list.length} items`);
  }

  updateItem<D extends object>(id: string, patch: UpdateItemInput<D>): void {
    this.store.update(id, patch);
  }

  /** A context object for item-type callbacks. */
  itemContext<D extends object>(id: string): ItemContext<D> | null {
    const item = this.store.get<D>(id);
    if (!item) return null;
    return {
      id,
      item,
      editor: this,
      updateData: (patch) => this.store.update<D>(id, { data: patch }),
    };
  }

  /** Runs the item type's `open` and emits `open`. Ink opens into reshaping. */
  open(id: string): void {
    const item = this.store.get(id);
    if (!item) return;
    if (item.type === "ink") {
      this.selection.set([id]);
      this.reshape.start(id);
    }
    const ctx = this.itemContext(id);
    if (ctx) this.types.get(item.type)?.open?.(ctx);
    this.emit("open", { id });
  }

  /** Runs one of an item type's named actions. */
  action(id: string, name: string, arg?: unknown): void {
    const item = this.store.get(id);
    const fn = item && this.types.get(item.type)?.actions?.[name];
    const ctx = this.itemContext(id);
    if (fn && ctx) fn(ctx, arg);
  }

  /** Re-applies the `decorate` option (all items, or some). */
  redecorate(ids?: Iterable<string>): void {
    this.renderer?.redecorate(ids);
  }

  // ---- commands ----

  readonly commands = {
    /** Moves the selection by a world-space delta (one undo step per call). */
    nudge: (dx: number, dy: number, ids: readonly string[] = this.selection.ids): void => {
      if (!ids.length) return;
      this.store.transact(() => {
        for (const id of ids) {
          const it = this.store.get(id);
          if (it) this.store.update(id, { x: it.x + dx, y: it.y + dy });
        }
      });
    },
    bringToFront: (ids: readonly string[] = this.selection.ids): void => {
      const ordered = this.store.ids().filter((id) => ids.includes(id));
      if (!ordered.length) return;
      const keys = keysBetween(this.store.topZ(), null, ordered.length);
      this.store.transact(() =>
        ordered.forEach((id, i) => this.store.update(id, { z: keys[i] as string })),
      );
    },
    sendToBack: (ids: readonly string[] = this.selection.ids): void => {
      const ordered = this.store.ids().filter((id) => ids.includes(id));
      if (!ordered.length) return;
      const first = this.store.ids()[0];
      const bottom = first ? (this.store.get(first)?.z ?? null) : null;
      const keys = keysBetween(null, bottom, ordered.length);
      this.store.transact(() =>
        ordered.forEach((id, i) => this.store.update(id, { z: keys[i] as string })),
      );
    },
    /** Flies the camera to an item, zooming in to at least `minZoom`. */
    zoomToItem: (id: string, opts: { minZoom?: number; animate?: boolean } = {}): void => {
      const b = this.store.bounds(id);
      if (!b) return;
      const cam = this.camera.get();
      const z = Math.max(cam.z, opts.minZoom ?? 0.85);
      const { w, h } = this.camera.viewportSize;
      const target = { x: w / 2 - (b.x + b.w / 2) * z, y: h / 2 - (b.y + b.h / 2) * z, z };
      if (opts.animate === false) this.camera.set(target);
      else void this.camera.animateTo(target);
    },
    /** Frames everything on the canvas. */
    fitContent: (opts: FitOptions = {}): void => {
      const b = this.store.contentBounds();
      if (b) this.camera.fit(b, { animate: true, ...opts });
    },
    /** Frames the selection. */
    zoomToSelection: (opts: FitOptions = {}): void => {
      const b = unionBoxes(
        this.selection.ids.map((id) => this.store.bounds(id)).filter((x): x is Box => !!x),
      );
      if (b) this.camera.fit(b, { animate: true, maxZoom: 2, ...opts });
    },
    selectAll: (): void =>
      this.selection.set(
        this.store.ids().filter((id) => this.types.has(this.store.get(id)?.type ?? "")),
      ),
    deleteSelection: (): void => this.deleteItems(this.selection.ids),
    /**
     * Selects the nearest item in `dir` from the selection (or the viewport centre), focuses
     * it and pans to it when it's off screen. Ink strokes are skipped. Returns its id.
     */
    selectInDirection: (dir: Direction): string | null => {
      const fromId = this.selection.ids[this.selection.ids.length - 1];
      const c = this.viewportCenter();
      const from = (fromId && this.store.bounds(fromId)) || { x: c.x, y: c.y, w: 0, h: 0 };
      const candidates: { id: string; box: Box }[] = [];
      for (const id of this.store.ids()) {
        if (id === fromId) continue;
        const type = this.types.get(this.store.get(id)?.type ?? "");
        const box = this.store.bounds(id);
        if (type && type.layer !== "ink" && box) candidates.push({ id, box });
      }
      const id = nearestInDirection(from, candidates, dir);
      if (!id) return null;
      this.selection.set([id]);
      const b = this.store.bounds(id) as Box;
      const vp = this.camera.viewport();
      const inside =
        b.x >= vp.x && b.y >= vp.y && b.x + b.w <= vp.x + vp.w && b.y + b.h <= vp.y + vp.h;
      if (!inside) this.commands.zoomToItem(id, { minZoom: 0 });
      this.renderer?.focusItem(id);
      this.view?.announce(this.label(id));
      return id;
    },
  };

  // ---- clipboard ----

  readonly clipboard = {
    /** Copies the selection to the in-app buffer and the system clipboard. */
    copy: async (): Promise<void> => {
      const payload = this.serialize(this.selection.ids);
      if (!payload) return;
      this.clip = payload;
      this.pasteCount = 0;
      await this.writeSystemClipboard(payload);
    },
    cut: async (): Promise<void> => {
      await this.clipboard.copy();
      this.commands.deleteSelection();
    },
    /**
     * Pastes at `at` (world). Uses the system clipboard when readable, else the in-app
     * buffer. Content the engine can't handle (plain text, images) goes to the `paste`
     * event for the host.
     */
    paste: async (at?: Point, data?: DataTransfer | null): Promise<void> => {
      const world = at ?? this.viewportCenter();
      if (data) return this.pasteFrom(data, world);
      let html = "",
        text = "";
      const files: File[] = [];
      try {
        const items = await navigator.clipboard.read();
        for (const it of items) {
          for (const t of it.types) {
            const blob = await it.getType(t);
            if (t === "text/html") html = await blob.text();
            else if (t === "text/plain") text = await blob.text();
            else if (t.startsWith("image/")) files.push(new File([blob], "pasted", { type: t }));
          }
        }
      } catch {
        if (this.clip) return void this.insertClip(this.clip, world);
        return;
      }
      this.handlePaste(html, text, files, world);
    },
    /** Duplicates the selection next to itself. */
    duplicate: (): void => {
      const payload = this.serialize(this.selection.ids);
      if (payload) this.insertClip(payload, null, 24);
    },
  };

  /** @internal Handles a native paste event's DataTransfer. */
  pasteFrom(data: DataTransfer, world: Point): void {
    this.handlePaste(data.getData("text/html"), data.getData("text/plain"), [...data.files], world);
  }

  private handlePaste(html: string, text: string, files: File[], world: Point): void {
    const m = html.match(new RegExp(`${CLIP_MARKER}="([^"]+)"`));
    if (m?.[1]) {
      try {
        const payload = JSON.parse(fromBase64(m[1])) as ClipPayload;
        if (payload.canvas === 1) return void this.insertClip(payload, world);
      } catch {
        /* not ours after all */
      }
    }
    this.emit("paste", { text, html, files, world });
  }

  private serialize(ids: readonly string[]): ClipPayload | null {
    const items = ids
      .map((id) => this.store.get(id))
      .filter((it): it is ItemSnapshot => !!it && this.types.has(it.type))
      .map((it) => ({
        type: it.type,
        x: it.x,
        y: it.y,
        w: it.w,
        h: it.h,
        rotation: it.rotation,
        scale: it.scale,
        data: Object.fromEntries(Object.entries(it.data).map(([k, v]) => [k, encodeValue(v)])),
        meta: { ...it.meta },
      }));
    return items.length ? { canvas: 1, items } : null;
  }

  private insertClip(payload: ClipPayload, at: Point | null, offset = 0): void {
    const minX = Math.min(...payload.items.map((i) => i.x));
    const minY = Math.min(...payload.items.map((i) => i.y));
    const shift = at
      ? { x: at.x - minX + this.pasteCount * 16, y: at.y - minY + this.pasteCount * 16 }
      : { x: offset, y: offset };
    this.pasteCount++;
    const ids = this.createItems(
      payload.items
        .filter((i) => this.types.has(i.type))
        .map((i) => ({
          type: i.type,
          x: i.x + shift.x,
          y: i.y + shift.y,
          w: i.w,
          h: i.h,
          rotation: i.rotation,
          scale: i.scale,
          data: Object.fromEntries(Object.entries(i.data).map(([k, v]) => [k, decodeValue(v)])),
          meta: i.meta,
        })),
    );
    this.selection.set(ids);
  }

  private async writeSystemClipboard(payload: ClipPayload): Promise<void> {
    const texts: string[] = [];
    const htmls: string[] = [];
    for (const it of payload.items) {
      const type = this.types.get(it.type);
      const data = Object.fromEntries(Object.entries(it.data).map(([k, v]) => [k, decodeValue(v)]));
      const t = type?.clipboard?.toText?.(data);
      if (t) texts.push(t);
      const h = type?.clipboard?.toHtml?.(data);
      if (h) htmls.push(h);
    }
    const encoded = toBase64(JSON.stringify(payload));
    const html = `<meta ${CLIP_MARKER}="${encoded}">${htmls.join("") || texts.map((t) => `<p>${t.replace(/[&<>]/g, (c) => `&#${c.charCodeAt(0)};`)}</p>`).join("")}`;
    try {
      await navigator.clipboard.write([
        new ClipboardItem({
          "text/plain": new Blob([texts.join("\n\n")], { type: "text/plain" }),
          "text/html": new Blob([html], { type: "text/html" }),
        }),
      ]);
    } catch {
      /* the in-app buffer still works */
    }
  }

  /** World point at the centre of the viewport. */
  viewportCenter(): Point {
    const { w, h } = this.camera.viewportSize;
    return this.screenToWorld({ x: w / 2, y: h / 2 });
  }
}

/** Creates an editor. See {@link EditorOptions}. */
export function createEditor(options: EditorOptions = {}): Editor {
  return new Editor(options);
}
