import { Signal } from "../emitter.js";
import type { InkPoint } from "../ink-codec.js";
import type { Point } from "../math.js";

/** A pointer event translated into canvas terms. */
export interface CanvasPointer {
  readonly id: number;
  readonly screen: Point;
  readonly world: Point;
  /** Coalesced world points since the last event, for ink. Always includes the current one. */
  readonly samples: readonly InkPoint[];
  readonly pressure: number;
  readonly pointerType: string;
  readonly button: number;
  readonly shift: boolean;
  readonly alt: boolean;
  /** Cmd on macOS, Ctrl elsewhere. */
  readonly mod: boolean;
  /** Topmost item under the pointer, if any. */
  readonly itemId: string | null;
  /** Resize handle under the pointer (`nw`, `ne`, `se`, `sw`), if any. */
  readonly handle: string | null;
  readonly target: Element | null;
  readonly time: number;
}

/** What a state handler gets: the editor and the tool's own scratch data. */
export interface ToolContext<C, E> {
  readonly editor: E;
  data: C;
}

/** Handlers for one state. Return the next state's name to transition. */
export interface ToolState<S extends string, C, E> {
  enter?(ctx: ToolContext<C, E>): void;
  exit?(ctx: ToolContext<C, E>): void;
  pointerDown?(e: CanvasPointer, ctx: ToolContext<C, E>): S | void;
  pointerMove?(e: CanvasPointer, ctx: ToolContext<C, E>): S | void;
  pointerUp?(e: CanvasPointer, ctx: ToolContext<C, E>): S | void;
  /** The gesture was interrupted (pointercancel, a second finger, Escape). */
  cancel?(ctx: ToolContext<C, E>): S | void;
  /** Return true when the key was handled. */
  keyDown?(e: KeyboardEvent, ctx: ToolContext<C, E>): boolean | void;
}

/** A tool: a small state machine (`idle → pointing → dragging | drawing | …`). */
export interface ToolDefinition<S extends string = string, C = unknown, E = unknown> {
  readonly id: string;
  /** CSS cursor while the tool is active. */
  readonly cursor?: string;
  /** The tool reads Shift itself, so Shift+drag doesn't hand the gesture to Draw. */
  readonly usesShift?: boolean;
  readonly initial: S;
  /** Fresh scratch data, created when the tool is activated. */
  context(): C;
  readonly states: { readonly [K in S]: ToolState<S, C, E> };
}

/** Keeps `S` and `C` inferred. */
export function defineTool<S extends string, C, E>(
  def: ToolDefinition<S, C, E>,
): ToolDefinition<S, C, E> {
  return def;
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- tools are stored heterogeneously; each keeps its own S and C.
type AnyTool<E> = ToolDefinition<any, any, E>;

/** A running instance of a tool definition. */
class ToolRun<E> {
  state: string;
  ctx: ToolContext<unknown, E>;
  constructor(
    readonly def: AnyTool<E>,
    editor: E,
  ) {
    this.state = def.initial;
    this.ctx = { editor, data: def.context() };
    this.handlers()?.enter?.(this.ctx);
  }
  handlers(): ToolState<string, unknown, E> | undefined {
    return (this.def.states as Record<string, ToolState<string, unknown, E>>)[this.state];
  }
  go(next: string | void): void {
    if (next === undefined || next === this.state) return;
    this.handlers()?.exit?.(this.ctx);
    this.state = next;
    this.handlers()?.enter?.(this.ctx);
  }
}

type PointerHook = "pointerDown" | "pointerMove" | "pointerUp";

/** Registers tools, tracks the current one and routes input to it. */
export class ToolManager<E> {
  private readonly defs = new Map<string, AnyTool<E>>();
  private run: ToolRun<E> | null = null;
  /** A tool borrowed for one gesture (space-pan, shift-draw), then dropped. */
  private temp: ToolRun<E> | null = null;
  private readonly signal = new Signal();

  constructor(private readonly editor: E) {}

  register(...defs: AnyTool<E>[]): void {
    for (const d of defs) this.defs.set(d.id, d);
  }

  has(id: string): boolean {
    return this.defs.has(id);
  }

  /** Activates a tool by id. */
  set(id: string): void {
    const def = this.defs.get(id);
    if (!def) throw new Error(`Unknown tool "${id}"`);
    if (this.run?.def.id === id) return;
    this.cancel();
    this.run?.handlers()?.exit?.(this.run.ctx);
    this.run = new ToolRun(def, this.editor);
    this.signal.notify();
  }

  /** Id of the active tool. */
  get current(): string {
    return this.run?.def.id ?? "";
  }

  /** State of the tool receiving input right now. */
  get state(): string {
    return (this.temp ?? this.run)?.state ?? "";
  }

  /** Whether the active tool reads Shift itself. */
  get usesShift(): boolean {
    return this.run?.def.usesShift === true;
  }

  get cursor(): string {
    return (this.temp ?? this.run)?.def.cursor ?? "default";
  }

  /** True while a temporary tool owns the current gesture. */
  get borrowed(): boolean {
    return this.temp !== null;
  }

  /** Routes the rest of the current gesture to another tool. */
  borrow(id: string): void {
    const def = this.defs.get(id);
    if (!def) return;
    this.temp = new ToolRun(def, this.editor);
  }

  dispatch(hook: PointerHook, e: CanvasPointer): void {
    const r = this.temp ?? this.run;
    if (!r) return;
    const before = r.state;
    r.go(r.handlers()?.[hook]?.(e, r.ctx));
    // The move that starts a drag also counts as the drag's first move.
    if (hook === "pointerMove" && r.state !== before) r.go(r.handlers()?.pointerMove?.(e, r.ctx));
    if (this.temp && hook === "pointerUp" && this.temp.state === this.temp.def.initial)
      this.temp = null;
  }

  /** Moves the tool receiving input to `state`, for transitions driven by timers. */
  transition(state: string): void {
    (this.temp ?? this.run)?.go(state);
  }

  keyDown(e: KeyboardEvent): boolean {
    const r = this.temp ?? this.run;
    return !!r?.handlers()?.keyDown?.(e, r.ctx);
  }

  /** Interrupts the current gesture and returns the tool to its initial state. */
  cancel(): void {
    for (const r of [this.temp, this.run]) {
      if (!r) continue;
      r.go(r.handlers()?.cancel?.(r.ctx));
      if (r.state !== r.def.initial) r.go(r.def.initial);
    }
    this.temp = null;
  }

  subscribe = (cb: () => void): (() => void) => this.signal.subscribe(cb);
}
