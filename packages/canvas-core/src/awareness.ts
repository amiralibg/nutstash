/**
 * @packageDocumentation
 * Awareness: an opt-in layout plugin that keeps items from landing on each other. When this
 * client changes an item (drops it, resizes it, or its content grows), siblings it now
 * overlaps are pushed out of the way, and the containers around it grow to hold the result.
 * Import it from `@wisp/canvas-core/awareness`; apps that don't use it don't ship it.
 *
 * @example
 * import { awareness } from "@wisp/canvas-core/awareness";
 * const editor = createEditor({
 *   types,
 *   plugins: [awareness({ container: (it) => it.type === "frame", gap: 24 })],
 * });
 */
import type { Editor, EditorPlugin } from "./editor.js";
import type { ItemSnapshot } from "./item-type.js";
import { boxContains, unionBoxes, type Box, type Point } from "./math.js";
import type { MeasureChange, StoreChange, UpdateItemInput } from "./store.js";

/** The name the plugin registers under; see {@link awarenessOf}. */
export const AWARENESS = "awareness";

/** A change to fit a container around its content, as a store update. */
export type ContainerPatch = UpdateItemInput<Record<string, unknown>>;

/** Options for {@link awareness}. Every callback reads snapshots; none may write. */
export interface AwarenessOptions {
  /**
   * Items that take up room: they push and get pushed. Default: everything outside the
   * ink layer (strokes and arrows pass over things).
   */
  solid?: (item: ItemSnapshot) => boolean;
  /**
   * Items that hold others (frames, areas). An item belongs to the smallest bigger container
   * that {@link AwarenessOptions.contains} it; pushes only happen between siblings, and a
   * pushed container carries everything inside it. Default: none.
   */
  container?: (item: ItemSnapshot) => boolean;
  /**
   * Whether `container` holds an item whose world box is `box`. Default: a container must
   * hold another container's whole box, and any other item's centre.
   */
  contains?: (container: ItemSnapshot, box: Box, item: ItemSnapshot) => boolean;
  /**
   * The change that makes `container` hold `content` (a world box) with `padding` of air,
   * or null when it already does. Only ever grows. Default: the container's box grows to the
   * union, through its type's `resizeTo` when it has one.
   */
  grow?: (
    container: ItemSnapshot,
    content: Box,
    padding: number,
    editor: Editor,
  ) => ContainerPatch | null;
  /**
   * Items being edited in place (an open text box). Their size changes while typing are held
   * back and resolved once the edit lands in the document, so nothing jumps mid-sentence.
   * Default: none.
   */
  editing?: (item: ItemSnapshot) => boolean;
  /**
   * While this returns true, changes are left exactly where they land and nothing is pushed
   * (for example while a modifier key is held during a drop). Default: never.
   */
  bypass?: () => boolean;
  /**
   * Items that are never pushed. They still take up room: pushed items move past them.
   * Default: none.
   */
  pinned?: (item: ItemSnapshot) => boolean;
  /**
   * Containers that keep their items as a vertical list: after any change inside, every
   * member (except pinned ones) is laid out top to bottom in its current order, `gap`
   * apart, from where the first one starts. Default: none.
   */
  stack?: (container: ItemSnapshot) => boolean;
  /** World pixels kept between a pushed item and what pushed it. Default 24. */
  gap?: number;
  /** Air between a container's edge and its content when it grows. Default: `gap`. */
  padding?: number;
  /**
   * How many items deep a push may cascade (A pushes B pushes C …). Past it, the rest of the
   * column moves down together, so the work stays bounded and nothing ends up overlapping.
   * Default 3.
   */
  maxCascade?: number;
  /** Duration of the glide of pushed items, in ms; 0 turns it off. Default 200. */
  glideMs?: number;
  /**
   * How long after this client changes an item a new measured size of it (text that
   * re-wraps once rendered) still counts as part of that change. Default 1500 ms.
   */
  watchMs?: number;
  /**
   * While a drag or resize is in progress, show where neighbours will be pushed as dashed
   * ghosts (`.cv-ghost`), refreshed at most every `previewMs`; applied on drop. Default true.
   */
  preview?: boolean;
  /** Minimum time between two drag previews, in ms. Default 80. */
  previewMs?: number;
  /** Changes touching more items than this (a load or a big paste) are left alone. Default 200. */
  maxBatch?: number;
}

/** What one resolution did (or, from {@link AwarenessApi.preview}, would do). */
export interface AwarenessResult {
  /** Items moved, by how much (pushed items and what they carry). */
  readonly moved: ReadonlyMap<string, Point>;
  /** Containers grown, with their new world bounds. */
  readonly grown: ReadonlyMap<string, Box>;
  /** Items pushed directly (not carried), with their new world bounds. */
  readonly pushed: ReadonlyMap<string, Box>;
}

/**
 * Running totals, for benchmarks and debugging. Times are in ms: `plan` is finding what to
 * move; `write` is the store update and everything listening to it (rendering, sync).
 */
export interface AwarenessStats {
  resolves: number;
  totalMs: number;
  lastMs: number;
  maxMs: number;
  lastWriteMs: number;
  /** Items moved or grown by the last resolution. */
  lastMoved: number;
}

/** What the plugin offers the host, from {@link awarenessOf}. */
export interface AwarenessApi {
  readonly enabled: boolean;
  /** Pauses or resumes reacting to changes (pending work is dropped when paused). */
  setEnabled(on: boolean): void;
  /**
   * Resolves clashes around `ids` now, as if they had just changed. The edits are one local
   * transaction: inside a gesture or `history.group` they join its undo step.
   */
  resolve(ids: Iterable<string>): AwarenessResult;
  /**
   * Lays out a stack container now (after it becomes one), growing what holds it as needed.
   * One local transaction.
   */
  arrange(containerId: string): AwarenessResult;
  /** What {@link AwarenessApi.resolve} would do, without writing anything. */
  preview(ids: Iterable<string>): AwarenessResult;
  readonly stats: Readonly<AwarenessStats>;
}

/** The plugin's API on an editor, if it was installed. */
export function awarenessOf(editor: Editor): AwarenessApi | undefined {
  return editor.plugin(AWARENESS) as AwarenessApi | undefined;
}

const EMPTY: AwarenessResult = { moved: new Map(), grown: new Map(), pushed: new Map() };
/** Push lengths below this are noise. */
const EPS = 0.5;
const area = (b: Box) => b.w * b.h;
const overlaps = (a: Box, b: Box) =>
  a.x + EPS < b.x + b.w && b.x + EPS < a.x + a.w && a.y + EPS < b.y + b.h && b.y + EPS < a.y + a.h;
const sameBox = (a: Box, b: Box) =>
  Math.abs(a.x - b.x) < EPS &&
  Math.abs(a.y - b.y) < EPS &&
  Math.abs(a.w - b.w) < EPS &&
  Math.abs(a.h - b.h) < EPS;
const shift = (b: Box, d: Point): Box => ({ ...b, x: b.x + d.x, y: b.y + d.y });

type Resolved = Required<AwarenessOptions>;

function defaults(editor: Editor, o: AwarenessOptions): Resolved {
  const gap = o.gap ?? 24;
  return {
    solid: o.solid ?? ((it) => editor.types.get(it.type)?.layer !== "ink"),
    container: o.container ?? (() => false),
    contains:
      o.contains ??
      ((c, box, it) => {
        const cb = editor.store.bounds(c.id);
        if (!cb) return false;
        if (o.container?.(it)) return boxContains(cb, box);
        const cx = box.x + box.w / 2,
          cy = box.y + box.h / 2;
        return cx >= cb.x && cx <= cb.x + cb.w && cy >= cb.y && cy <= cb.y + cb.h;
      }),
    grow: o.grow ?? growBox,
    pinned: o.pinned ?? (() => false),
    stack: o.stack ?? (() => false),
    editing: o.editing ?? (() => false),
    bypass: o.bypass ?? (() => false),
    gap,
    padding: o.padding ?? gap,
    maxCascade: o.maxCascade ?? 3,
    glideMs: o.glideMs ?? 200,
    watchMs: o.watchMs ?? 1500,
    maxBatch: o.maxBatch ?? 200,
    preview: o.preview ?? true,
    previewMs: o.previewMs ?? 80,
  };
}

/** The default `grow`: the container's bounds become the union with the padded content. */
function growBox(
  c: ItemSnapshot,
  content: Box,
  padding: number,
  editor: Editor,
): ContainerPatch | null {
  const b = editor.store.bounds(c.id);
  if (!b) return null;
  const need = {
    x: content.x - padding,
    y: content.y - padding,
    w: content.w + 2 * padding,
    h: content.h + 2 * padding,
  };
  if (boxContains(b, need)) return null;
  const to = unionBoxes([b, need])!;
  // The item's own box sits inside its bounds by fixed margins (an ink pen's half-width).
  const l = c.x - b.x,
    t = c.y - b.y;
  const r = b.x + b.w - (c.x + c.w * c.scale),
    btm = b.y + b.h - (c.y + c.h * c.scale);
  const inner = {
    x: to.x + l,
    y: to.y + t,
    w: Math.max(0, to.w - l - r),
    h: Math.max(0, to.h - t - btm),
  };
  const type = editor.types.get(c.type);
  if (type?.resizeTo) return type.resizeTo(c, inner) as ContainerPatch;
  return { x: inner.x, y: inner.y, w: inner.w / c.scale, h: inner.h / c.scale };
}

/**
 * One resolution: reads the store as it was before any of its own edits, plans moves and
 * container growth, and writes nothing until {@link Plan.commit}.
 */
class Plan {
  private readonly parent = new Map<string, string | null>();
  private readonly depths = new Map<string | null, number>();
  private readonly contents = new Map<string, string[]>();
  /** Planned boxes of items that moved or grew. */
  private readonly boxes = new Map<string, Box>();
  /** Per container, its members that were pushed or grew (carried contents aren't listed). */
  private readonly movedIn = new Map<string | null, Set<string>>();
  readonly moved = new Map<string, Point>();
  readonly pushed = new Map<string, Box>();
  readonly grown = new Map<string, { box: Box; patch: ContainerPatch }>();
  private readonly changed = new Set<string>();
  /** Boxes of changed items before they grew or shrank in place. */
  private readonly was = new Map<string, Box>();

  constructor(
    private readonly editor: Editor,
    private readonly o: Resolved,
  ) {}

  private snap(id: string): ItemSnapshot | undefined {
    return this.editor.store.get(id);
  }

  private orig(id: string): Box | undefined {
    return this.editor.store.bounds(id);
  }

  box(id: string): Box | undefined {
    return this.boxes.get(id) ?? this.orig(id);
  }

  private isSolid(it: ItemSnapshot | undefined): it is ItemSnapshot {
    return !!it && this.editor.types.has(it.type) && this.o.solid(it);
  }

  private isContainer(it: ItemSnapshot | undefined): it is ItemSnapshot {
    return !!it && this.editor.types.has(it.type) && this.o.container(it);
  }

  /** The smallest bigger container holding the item (with its box at `at`, if given). */
  containerOf(id: string, at?: Box): string | null {
    if (!at && this.parent.has(id)) return this.parent.get(id)!;
    const b = at ?? this.orig(id);
    const it = this.snap(id);
    let best: string | null = null;
    if (b && it) {
      const own = area(b);
      let bestArea = Infinity;
      for (const cid of this.editor.store.query(b)) {
        if (cid === id) continue;
        const c = this.snap(cid);
        if (!this.isContainer(c)) continue;
        const cb = this.orig(cid);
        if (!cb) continue;
        const a = area(cb);
        if (a <= own || a >= bestArea) continue;
        if (this.o.contains(c, b, it)) {
          best = cid;
          bestArea = a;
        }
      }
    }
    if (!at) this.parent.set(id, best);
    return best;
  }

  private depth(k: string | null): number {
    if (k === null) return -1;
    let d = this.depths.get(k);
    if (d === undefined) {
      d = this.depth(this.containerOf(k)) + 1;
      this.depths.set(k, d);
    }
    return d;
  }

  private isInside(id: string, k: string): boolean {
    for (let p = this.containerOf(id), n = 0; p !== null && n < 64; p = this.containerOf(p), n++)
      if (p === k) return true;
    return false;
  }

  /** Everything inside a container, at any depth (it moves along with it). */
  private contentsOf(k: string): string[] {
    let list = this.contents.get(k);
    if (!list) {
      const b = this.orig(k);
      list = b ? this.editor.store.query(b).filter((id) => id !== k && this.isInside(id, k)) : [];
      this.contents.set(k, list);
    }
    return list;
  }

  private canPush(id: string): boolean {
    const it = this.snap(id);
    return this.isSolid(it) && !this.changed.has(id) && !this.o.pinned(it);
  }

  /** Solid siblings in `k` whose planned box overlaps `b`. */
  private neighbours(k: string | null, b: Box, skip: string): string[] {
    const seen = new Set<string>();
    const out: string[] = [];
    const consider = (id: string) => {
      if (id === skip || seen.has(id)) return;
      seen.add(id);
      if (this.containerOf(id) !== k || !this.canPush(id)) return;
      const nb = this.box(id);
      if (nb && overlaps(b, nb)) out.push(id);
    };
    for (const id of this.editor.store.query(b)) consider(id);
    for (const id of this.movedIn.get(k) ?? []) consider(id);
    return out;
  }

  private move(id: string, d: Point, direct: boolean): void {
    for (const m of [id, ...(this.isContainer(this.snap(id)) ? this.contentsOf(id) : [])]) {
      const prev = this.moved.get(m) ?? { x: 0, y: 0 };
      this.moved.set(m, { x: prev.x + d.x, y: prev.y + d.y });
      const b = this.box(m);
      if (b) this.boxes.set(m, shift(b, d));
    }
    if (direct) {
      this.pushed.set(id, this.boxes.get(id)!);
      this.note(id);
    }
  }

  private note(id: string): void {
    const k = this.containerOf(id);
    let set = this.movedIn.get(k);
    if (!set) this.movedIn.set(k, (set = new Set()));
    set.add(id);
  }

  /**
   * The way out of `p` for `s`: what was below `p` (before it changed) goes down, what was
   * beside it goes right, and anything else takes the shorter of the two, down on a tie.
   */
  private away(p: string, pb: Box, s: Box): Point {
    const dy = pb.y + pb.h + this.o.gap - s.y;
    const dx = pb.x + pb.w + this.o.gap - s.x;
    const was = this.was.get(p) ?? this.orig(p);
    if (was && s.y >= was.y + was.h - EPS) return { x: 0, y: dy };
    if (was && s.x >= was.x + was.w - EPS) return { x: dx, y: 0 };
    return dy <= dx ? { x: 0, y: dy } : { x: dx, y: 0 };
  }

  /**
   * Past the cascade limit: `s` moves by `d`, and whatever it then lands on moves by the
   * same `d`, and so on: the rest of the column slides as one piece, keeping its spacing,
   * and stops where there was room already.
   */
  private band(k: string | null, s: string, d: Point, placed: ReadonlySet<string>): string[] {
    const ids = [s];
    const inBand = new Set(ids);
    const down = d.y > 0;
    for (let i = 0; i < ids.length; i++) {
      const u = ids[i]!;
      const from = this.box(u)!;
      this.move(u, d, true);
      // Everything beyond it in the strip it sweeps through comes along.
      const swept = unionBoxes([from, this.box(u)!])!;
      for (const t of this.neighbours(k, swept, u)) {
        if (inBand.has(t) || placed.has(t)) continue;
        const tb = this.box(t)!;
        if (down ? tb.y < from.y - EPS : tb.x < from.x - EPS) continue;
        inBand.add(t);
        ids.push(t);
      }
    }
    return ids;
  }

  /** The first placed item `b` overlaps. */
  /** The first placed (or pinned) member of `k` that `b` overlaps. */
  private obstacle(k: string | null, b: Box, placed: ReadonlySet<string>): string | null {
    for (const id of placed) {
      const ob = this.box(id);
      if (ob && overlaps(b, ob)) return id;
    }
    for (const id of this.editor.store.query(b)) {
      if (placed.has(id) || !this.isPinned(id) || this.containerOf(id) !== k) continue;
      const ob = this.box(id);
      if (ob && overlaps(b, ob)) return id;
    }
    return null;
  }

  private isPinned(id: string): boolean {
    const it = this.snap(id);
    return this.isSolid(it) && this.o.pinned(it);
  }

  /** Every solid member of `k`, in reading order (top to bottom, then left to right). */
  private members(k: string): string[] {
    const kb = this.orig(k);
    if (!kb) return [];
    return this.editor.store
      .query(kb)
      .filter((id) => id !== k && this.isSolid(this.snap(id)) && this.containerOf(id) === k)
      .map((id) => ({ id, b: this.box(id)! }))
      .sort((a, c) => a.b.y - c.b.y || a.b.x - c.b.x)
      .map((m) => m.id);
  }

  /** A stack container: its members become a list, `gap` apart, from the first one's corner. */
  private stackLayout(k: string): Set<string> {
    const ids = this.members(k);
    const out = new Set<string>();
    const first = ids.find((id) => !this.isPinned(id));
    if (!first) return out;
    const start = this.box(first)!;
    let y = start.y;
    for (const id of ids) {
      if (this.isPinned(id)) continue;
      let b = shift(this.box(id)!, { x: start.x - this.box(id)!.x, y: y - this.box(id)!.y });
      // Pinned members stay put; the list flows past them.
      for (let n = 0; n < 16; n++) {
        const pin = ids.find((p) => this.isPinned(p) && overlaps(b, this.box(p)!));
        if (!pin) break;
        const pb = this.box(pin)!;
        b = { ...b, y: pb.y + pb.h + this.o.gap };
      }
      const cur = this.box(id)!;
      const d = { x: b.x - cur.x, y: b.y - cur.y };
      if (Math.abs(d.x) > EPS || Math.abs(d.y) > EPS) this.move(id, d, true);
      out.add(id);
      y = b.y + b.h + this.o.gap;
    }
    return out;
  }

  /**
   * Pushes `k`'s members out of the way of `pushers`. Overlapped items are handled top to
   * bottom (then left to right); each moves just far enough to clear everything placed so
   * far, and is then placed itself, so what it lands on is handled next. An item's level is
   * one more than the deepest item it had to clear; past `maxCascade` the rest of its column
   * moves with it instead.
   */
  private cascade(k: string | null, pushers: Iterable<string>): Set<string> {
    const touched = new Set<string>();
    const placed = new Set<string>(pushers);
    const level = new Map<string, number>();
    const frontier = new Set<string>();
    const enqueue = (id: string) => {
      const b = this.box(id);
      if (!b) return;
      for (const s of this.neighbours(k, b, id)) if (!placed.has(s)) frontier.add(s);
    };
    for (const id of placed) enqueue(id);
    while (frontier.size) {
      let s = "";
      let sb: Box | undefined;
      for (const id of frontier) {
        const b = this.box(id)!;
        if (!sb || b.y < sb.y || (b.y === sb.y && b.x < sb.x)) {
          s = id;
          sb = b;
        }
      }
      frontier.delete(s);
      let at = sb!;
      const total = { x: 0, y: 0 };
      let lvl = 0;
      for (let n = 0; n < 64; n++) {
        const o = this.obstacle(k, at, placed);
        if (!o) break;
        const d = this.away(o, this.box(o)!, at);
        total.x += d.x;
        total.y += d.y;
        at = shift(at, d);
        lvl = Math.max(lvl, (level.get(o) ?? 0) + 1);
      }
      if (!total.x && !total.y) continue;
      let ids = [s];
      if (lvl > this.o.maxCascade) ids = this.band(k, s, total, placed);
      else this.move(s, total, true);
      for (const id of ids) {
        placed.add(id);
        level.set(id, lvl);
        touched.add(id);
        frontier.delete(id);
      }
      for (const id of ids) enqueue(id);
    }
    return touched;
  }

  /** Bounds the container would have after a patch. */
  private boundsAfter(c: ItemSnapshot, patch: ContainerPatch): Box | undefined {
    const type = this.editor.types.get(c.type);
    if (!type) return undefined;
    const { data, meta: _meta, ...geo } = patch;
    const next = { ...c, ...geo, data: data ? { ...c.data, ...data } : c.data } as ItemSnapshot;
    return type.bounds(next, this.editor.store.getMeasured(c.id));
  }

  /**
   * Plans for items that changed: `before` is each one's box before the change, when it
   * grew or shrank in place (its container is judged from where it was).
   */
  run(changes: ReadonlyMap<string, Box | undefined>, arrange: Iterable<string> = []): void {
    const groups = new Map<string | null, Set<string>>();
    for (const k of arrange) if (this.isContainer(this.snap(k))) groups.set(k, new Set());
    const add = (k: string | null, id: string) => {
      let g = groups.get(k);
      if (!g) groups.set(k, (g = new Set()));
      g.add(id);
    };
    for (const [id, before] of changes) {
      const it = this.snap(id);
      if (!this.isSolid(it)) continue;
      const now = this.orig(id);
      if (!now) continue;
      const resized =
        before && (Math.abs(before.w - now.w) > EPS || Math.abs(before.h - now.h) > EPS);
      this.changed.add(id);
      if (resized) this.was.set(id, before);
      add(this.containerOf(id, resized ? before : undefined), id);
    }
    while (groups.size) {
      // Innermost container first, so each one grows before its own container is fitted.
      let k: string | null = null;
      let deepest = -Infinity;
      for (const key of groups.keys()) {
        const d = this.depth(key);
        if (d > deepest) {
          deepest = d;
          k = key;
        }
      }
      const pushers = groups.get(k)!;
      groups.delete(k);
      const c = k === null ? undefined : this.snap(k);
      const touched = c && this.o.stack(c) ? this.stackLayout(k!) : this.cascade(k, pushers);
      if (k === null || !c) continue;
      const content = unionBoxes(
        [...pushers, ...touched].map((id) => this.box(id)).filter((b): b is Box => !!b),
      );
      if (!content) continue;
      const patch = this.o.grow(c, content, this.o.padding, this.editor);
      const nb = patch && this.boundsAfter(c, patch);
      if (!patch || !nb) continue;
      this.grown.set(k, { box: nb, patch });
      this.boxes.set(k, nb);
      this.note(k);
      this.changed.add(k);
      add(this.containerOf(k), k);
    }
  }

  result(): AwarenessResult {
    return {
      moved: this.moved,
      pushed: this.pushed,
      grown: new Map([...this.grown].map(([id, g]) => [id, g.box])),
    };
  }

  /** Writes the plan in one transaction; returns the ids it wrote. */
  commit(): string[] {
    const store = this.editor.store;
    const ids = new Set([...this.moved.keys(), ...this.grown.keys()]);
    store.transact(() => {
      for (const id of ids) {
        const it = store.get(id);
        if (!it) continue;
        const d = this.moved.get(id) ?? { x: 0, y: 0 };
        const patch = this.grown.get(id)?.patch ?? {};
        store.update(id, {
          ...patch,
          x: (patch.x ?? it.x) + d.x,
          y: (patch.y ?? it.y) + d.y,
        });
      }
    });
    return [...ids];
  }
}

const GHOST_CSS = `.cv-ghosts{position:absolute;inset:0;pointer-events:none}
.cv-ghost{position:absolute;left:0;top:0;transform-origin:0 0;box-sizing:border-box;border:1.5px dashed color-mix(in srgb,var(--canvas-accent,#8d9aff) 70%,transparent);background:color-mix(in srgb,var(--canvas-accent,#8d9aff) 7%,transparent);border-radius:8px;transition:transform .12s ease-out,width .12s ease-out,height .12s ease-out}
.cv-ghost[data-kind=grow]{background:none;border-style:dotted}
@media (prefers-reduced-motion:reduce){.cv-ghost{transition:none}}`;

/**
 * Dashed boxes in the overlay showing where items will go: one per pushed item and grown
 * container, in screen space, kept in place while the camera moves.
 */
class Ghosts {
  private layer: HTMLDivElement | null = null;
  private boxes: { box: Box; kind: "push" | "grow" }[] = [];
  private offCamera: (() => void) | null = null;

  constructor(private readonly editor: Editor) {}

  show(r: AwarenessResult): void {
    this.boxes = [
      ...[...r.pushed.values()].map((box) => ({ box, kind: "push" as const })),
      ...[...r.grown.values()].map((box) => ({ box, kind: "grow" as const })),
    ];
    if (!this.boxes.length) return this.clear();
    const view = this.editor.view;
    if (!view) return;
    if (!this.layer) {
      const doc = view.overlay.ownerDocument;
      if (!doc.getElementById("cv-ghost-styles")) {
        const st = doc.createElement("style");
        st.id = "cv-ghost-styles";
        st.textContent = GHOST_CSS;
        doc.head.append(st);
      }
      this.layer = doc.createElement("div");
      this.layer.className = "cv-ghosts";
      this.layer.setAttribute("aria-hidden", "true");
      view.overlay.append(this.layer);
    }
    this.offCamera ??= this.editor.camera.subscribe(() => this.place());
    this.place();
  }

  private place(): void {
    const layer = this.layer;
    if (!layer) return;
    const z = this.editor.camera.get().z;
    while (layer.children.length > this.boxes.length) layer.lastChild?.remove();
    while (layer.children.length < this.boxes.length) {
      const el = layer.ownerDocument.createElement("div");
      el.className = "cv-ghost";
      layer.append(el);
    }
    this.boxes.forEach(({ box, kind }, i) => {
      const el = layer.children[i] as HTMLElement;
      const p = this.editor.worldToScreen(box);
      el.dataset.kind = kind;
      el.style.transform = `translate(${p.x}px,${p.y}px)`;
      el.style.width = `${box.w * z}px`;
      el.style.height = `${box.h * z}px`;
    });
  }

  clear(): void {
    this.boxes = [];
    this.offCamera?.();
    this.offCamera = null;
    this.layer?.remove();
    this.layer = null;
  }

  destroy(): void {
    this.clear();
  }
}

function reducedMotion(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * The awareness plugin. Reacts only to this client's own changes (never to sync, undo or
 * redo, so two clients never fight), once per change: at the end of a transaction, when a
 * drag or resize settles (never mid-drag), and when an item it just saw change is measured
 * at a new size. Its edits join the undo step of the change that caused them.
 *
 * Work is limited to the changed items' neighbourhood, through the store's R-tree.
 */
export function awareness(options: AwarenessOptions = {}): EditorPlugin<AwarenessApi> {
  return {
    name: AWARENESS,
    setup(editor) {
      const o = defaults(editor, options);
      let enabled = true;
      /** Changed ids → their box before the change (the earliest seen this round). */
      const pending = new Map<string, Box | undefined>();
      /** Ids this client changed recently, until when their re-measure still counts. */
      const watch = new Map<string, number>();
      /** Items measured at a new size while being edited → their box before the edit. */
      const held = new Map<string, Box | undefined>();
      /** Ids our own last write touched; its change event is skipped. */
      let own: Set<string> | null = null;
      const stats: AwarenessStats = {
        resolves: 0,
        totalMs: 0,
        lastMs: 0,
        maxMs: 0,
        lastWriteMs: 0,
        lastMoved: 0,
      };
      const now = () => (typeof performance !== "undefined" ? performance.now() : Date.now());

      const mark = (id: string, before: Box | undefined) => {
        if (!pending.has(id)) pending.set(id, before);
      };

      const glide = (moved: ReadonlyMap<string, Point>) => {
        if (!o.glideMs || reducedMotion() || typeof requestAnimationFrame !== "function") return;
        // After the renderer has placed them (its frame callback was queued first).
        requestAnimationFrame(() => {
          for (const [id, d] of moved) {
            const el = editor.view?.itemElement(id);
            if (!el || typeof el.animate !== "function") continue;
            el.animate([{ translate: `${-d.x}px ${-d.y}px` }, { translate: "0px 0px" }], {
              duration: o.glideMs,
              easing: "cubic-bezier(0.2, 0.8, 0.2, 1)",
            });
          }
        });
      };

      const plan = (
        changes: ReadonlyMap<string, Box | undefined>,
        arrange: Iterable<string> = [],
      ): Plan => {
        const p = new Plan(editor, o);
        p.run(changes, arrange);
        return p;
      };

      /** Plans and writes; `write` wraps the write (to join an earlier undo step). */
      const apply = (
        changes: ReadonlyMap<string, Box | undefined>,
        write: (fn: () => void) => void = (fn) => fn(),
        arrange: readonly string[] = [],
      ): AwarenessResult => {
        if ((!changes.size && !arrange.length) || changes.size > o.maxBatch) return EMPTY;
        const t0 = now();
        const p = plan(changes, arrange);
        const ms = now() - t0;
        let wrote: string[] = [];
        if (p.moved.size || p.grown.size) {
          own = new Set(p.moved.keys());
          for (const id of p.grown.keys()) own.add(id);
          write(() => (wrote = p.commit()));
        }
        stats.lastWriteMs = now() - t0 - ms;
        stats.lastMoved = wrote.length;
        stats.resolves++;
        stats.totalMs += ms;
        stats.lastMs = ms;
        stats.maxMs = Math.max(stats.maxMs, ms);
        if (wrote.length) glide(p.moved);
        return p.result();
      };

      /** Pending changes, minus items back where they started (a cancelled drag). */
      const net = (): Map<string, Box | undefined> => {
        const out = new Map<string, Box | undefined>();
        for (const [id, before] of pending) {
          const cur = editor.store.bounds(id);
          if (before && cur && sameBox(before, cur)) continue;
          out.set(id, before);
        }
        return out;
      };

      const ghosts = new Ghosts(editor);
      let previewTimer: ReturnType<typeof setTimeout> | undefined;
      let lastPreview = -Infinity;
      /** Mid-gesture: plan without writing and show the result, throttled. */
      const schedulePreview = () => {
        if (!o.preview || previewTimer !== undefined || !editor.view) return;
        const run = () => {
          previewTimer = undefined;
          if (!editor.history.inGesture || !pending.size || o.bypass()) return ghosts.clear();
          lastPreview = now();
          const batch = net();
          ghosts.show(batch.size && batch.size <= o.maxBatch ? plan(batch).result() : EMPTY);
        };
        previewTimer = setTimeout(run, Math.max(0, lastPreview + o.previewMs - now()));
      };

      const flush = (write?: (fn: () => void) => void): void => {
        if (!enabled || !pending.size) return;
        const batch = net();
        pending.clear();
        ghosts.clear();
        if (o.bypass()) return;
        apply(batch, write);
      };

      const onChange = (c: StoreChange) => {
        if (own && !c.added.size && !c.removed.size && [...c.updated].every((id) => own!.has(id))) {
          own = null;
          return;
        }
        if (!enabled || !c.local) return;
        for (const id of c.removed) {
          pending.delete(id);
          watch.delete(id);
          held.delete(id);
        }
        // A load or a big paste: left alone.
        if (c.added.size + c.updated.size > o.maxBatch) return;
        const t = now();
        const until = t + o.watchMs;
        if (watch.size > 4 * o.maxBatch)
          for (const [id, end] of watch) if (end < t) watch.delete(id);
        for (const id of c.added) {
          watch.set(id, until);
          mark(id, undefined);
        }
        for (const id of c.updated) {
          watch.set(id, until);
          if (held.has(id)) {
            mark(id, held.get(id));
            held.delete(id);
            continue;
          }
          const before = c.before.get(id);
          const cur = editor.store.bounds(id);
          if (!before || !cur || !sameBox(before, cur)) mark(id, before);
        }
        if (!editor.history.inGesture) flush();
        else schedulePreview();
      };

      const onMeasure = ({ id, before }: MeasureChange) => {
        const it = editor.store.get(id);
        if (enabled && it && o.editing(it)) {
          if (!held.has(id)) held.set(id, before);
          return;
        }
        const until = watch.get(id);
        if (until === undefined) return;
        if (until < now()) return void watch.delete(id);
        if (!enabled) return;
        mark(id, before);
        if (editor.history.inGesture) return;
        // Measured after the change that caused it: the pushes undo with that change.
        flush((fn) => editor.history.amend(fn));
      };

      const offs = [
        editor.store.events.on("change", onChange),
        editor.store.events.on("measure", onMeasure),
        editor.history.onSettle(() => {
          clearTimeout(previewTimer);
          previewTimer = undefined;
          flush();
          ghosts.clear();
        }),
        () => {
          clearTimeout(previewTimer);
          ghosts.destroy();
        },
      ];

      const toChanges = (ids: Iterable<string>) => new Map([...ids].map((id) => [id, undefined]));
      const api: AwarenessApi = {
        get enabled() {
          return enabled;
        },
        setEnabled(on) {
          enabled = on;
          if (!on) {
            pending.clear();
            held.clear();
            ghosts.clear();
          }
        },
        resolve: (ids) => apply(toChanges(ids)),
        arrange: (id) => apply(new Map(), undefined, [id]),
        preview: (ids) => plan(toChanges(ids)).result(),
        stats,
      };
      return { api, dispose: () => offs.forEach((off) => off()) };
    },
  };
}
