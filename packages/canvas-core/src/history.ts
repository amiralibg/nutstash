import * as Y from "yjs";
import { Signal } from "./emitter.js";
import type { Selection } from "./selection.js";
import { LOCAL_ORIGIN } from "./store.js";

/** Typing pauses longer than this start a new undo step. */
export const CAPTURE_TIMEOUT = 600;

/**
 * Undo and redo of this client's own edits (remote edits are never undone). A gesture
 * (one drag, one marquee move, one erase sweep) is wrapped in `begin`/`end` so it
 * becomes exactly one step, however long it takes.
 */
export class History {
  private readonly um: Y.UndoManager;
  private readonly signal = new Signal();
  private depth = 0;

  constructor(
    scope: ConstructorParameters<typeof Y.UndoManager>[0],
    private readonly selection: Selection,
  ) {
    this.um = new Y.UndoManager(scope, {
      trackedOrigins: new Set([LOCAL_ORIGIN]),
      captureTimeout: CAPTURE_TIMEOUT,
    });
    this.um.on("stack-item-added", (e: { stackItem: { meta: Map<string, unknown> } }) => {
      if (!e.stackItem.meta.has("selection")) e.stackItem.meta.set("selection", this.selection.ids);
      this.signal.notify();
    });
    this.um.on("stack-item-popped", (e: { stackItem: { meta: Map<string, unknown> } }) => {
      const sel = e.stackItem.meta.get("selection");
      if (Array.isArray(sel)) this.selection.set(sel as string[]);
      this.signal.notify();
    });
  }

  undo(): void {
    this.end(true);
    this.um.undo();
  }

  redo(): void {
    this.end(true);
    this.um.redo();
  }

  get canUndo(): boolean {
    return this.um.canUndo();
  }

  get canRedo(): boolean {
    return this.um.canRedo();
  }

  /** Starts a gesture: everything until the matching `end()` is one undo step. */
  begin(): void {
    if (this.depth++ === 0) {
      this.um.stopCapturing();
      this.um.captureTimeout = Number.MAX_SAFE_INTEGER;
    }
  }

  end(all = false): void {
    if (this.depth === 0) return;
    this.depth = all ? 0 : this.depth - 1;
    if (this.depth === 0) {
      this.um.captureTimeout = CAPTURE_TIMEOUT;
      this.um.stopCapturing();
    }
  }

  /** Runs `fn` as one undo step. */
  group(fn: () => void): void {
    this.begin();
    try {
      fn();
    } finally {
      this.end();
    }
  }

  /** The next edit starts a new step even within the typing timeout. */
  stopCapturing(): void {
    this.um.stopCapturing();
  }

  clear(): void {
    this.um.clear();
    this.signal.notify();
  }

  subscribe = (cb: () => void): (() => void) => this.signal.subscribe(cb);

  destroy(): void {
    this.um.destroy();
  }
}
