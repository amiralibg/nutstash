import type { Direction } from "./snap.js";
import type { Editor } from "./editor.js";
import type { InkPoint } from "./ink-codec.js";
import type { Point } from "./math.js";
import type { Renderer } from "./renderer.js";
import { DRAG_THRESHOLD } from "./tools/select.js";
import type { CanvasPointer } from "./tools/tool.js";

const EDITABLE =
  "input,textarea,select,[contenteditable]:not([contenteditable=false]),[data-canvas-interactive]";
const isMac =
  typeof navigator !== "undefined" &&
  /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent);

interface GestureEventLike extends UIEvent {
  scale: number;
  clientX: number;
  clientY: number;
}

/**
 * Turns DOM input into tool events and camera moves. In-house gestures: pinch, Safari
 * gesture events, ctrl/⌘+wheel zoom at the cursor, wheel pan, Alt+wheel resizes the item
 * under the cursor, space- or middle-drag pans, Shift+drag draws from any tool.
 */
export class InputController {
  private readonly root: HTMLElement;
  private readonly touches = new Map<number, Point>();
  private pinch: { dist: number; mid: Point } | null = null;
  private active: number | null = null;
  private captured = false;
  private downAt: Point | null = null;
  private space = false;
  private lastWorld: Point = { x: 0, y: 0 };
  private wheelGroup: ReturnType<typeof setTimeout> | undefined;
  private gestureScale = 1;
  private readonly offs: (() => void)[] = [];

  constructor(
    private readonly editor: Editor,
    private readonly view: Renderer,
  ) {
    this.root = view.root;
    const on = <K extends keyof HTMLElementEventMap>(
      target: HTMLElement | Window,
      type: K,
      fn: (e: HTMLElementEventMap[K]) => void,
      opts?: AddEventListenerOptions,
    ) => {
      target.addEventListener(type, fn as EventListener, opts);
      this.offs.push(() => target.removeEventListener(type, fn as EventListener, opts));
    };
    on(this.root, "pointerdown", this.onDown);
    on(this.root, "pointermove", this.onMove);
    on(this.root, "pointerup", this.onUp);
    on(this.root, "pointercancel", this.onCancel);
    on(this.root, "lostpointercapture", (e) => {
      if (e.pointerId === this.active && this.captured) this.onCancel(e);
    });
    on(this.root, "wheel", this.onWheel, { passive: false });
    on(this.root, "dblclick", this.onDblClick);
    on(this.root, "keydown", this.onKeyDown);
    on(window, "keyup", this.onKeyUp);
    on(window, "blur", () => this.setSpace(false));
    on(this.root, "focusin", this.onFocusIn);
    on(this.root, "copy", (e) => this.onClipboard(e, "copy"));
    on(this.root, "cut", (e) => this.onClipboard(e, "cut"));
    on(this.root, "paste", this.onPaste);
    on(this.root, "contextmenu", (e) => {
      if (!(e.target as Element).closest(EDITABLE)) e.preventDefault();
    });
    const gs = (e: Event) => {
      e.preventDefault();
      this.gestureScale = (e as GestureEventLike).scale;
    };
    const gc = (e: Event) => {
      e.preventDefault();
      const g = e as GestureEventLike;
      const rect = this.root.getBoundingClientRect();
      this.editor.camera.zoomAt(
        { x: g.clientX - rect.left, y: g.clientY - rect.top },
        g.scale / this.gestureScale,
      );
      this.gestureScale = g.scale;
    };
    this.root.addEventListener("gesturestart", gs);
    this.root.addEventListener("gesturechange", gc);
    this.root.addEventListener("gestureend", gs);
    this.offs.push(() => {
      this.root.removeEventListener("gesturestart", gs);
      this.root.removeEventListener("gesturechange", gc);
      this.root.removeEventListener("gestureend", gs);
    });
  }

  destroy(): void {
    for (const off of this.offs) off();
    clearTimeout(this.wheelGroup);
  }

  /** World point under the pointer the last time it moved over the canvas. */
  get pointerWorld(): Point {
    return this.lastWorld;
  }

  private local(e: { clientX: number; clientY: number }): Point {
    const r = this.root.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private toCanvas(e: PointerEvent, withSamples: boolean): CanvasPointer {
    const screen = this.local(e);
    const world = this.editor.screenToWorld(screen);
    let samples: InkPoint[] = [{ ...world, p: e.pressure || 0.5 }];
    if (withSamples && typeof e.getCoalescedEvents === "function") {
      const co = e.getCoalescedEvents();
      if (co.length > 1) {
        samples = co.map((c) => ({
          ...this.editor.screenToWorld(this.local(c)),
          p: c.pressure || 0.5,
        }));
      }
    }
    const target = e.target instanceof Element ? e.target : null;
    const handle = target?.closest<HTMLElement>("[data-handle]")?.dataset.handle ?? null;
    return {
      id: e.pointerId,
      screen,
      world,
      samples,
      pressure: e.pressure,
      pointerType: e.pointerType,
      button: e.button,
      shift: e.shiftKey,
      alt: e.altKey,
      mod: isMac ? e.metaKey : e.ctrlKey,
      itemId: handle ? null : this.editor.hitTest(screen),
      handle,
      target,
      time: e.timeStamp,
    };
  }

  private readonly onDown = (e: PointerEvent): void => {
    const target = e.target as Element;
    if (target.closest(EDITABLE)) return;
    if (e.pointerType === "touch") {
      this.touches.set(e.pointerId, this.local(e));
      if (this.touches.size === 2) {
        // A second finger turns whatever started into a pinch.
        this.editor.tools.cancel();
        this.active = null;
        this.startPinch();
        return;
      }
      if (this.touches.size > 2) return;
    }
    if (this.active !== null) return;
    if (e.button !== 0 && e.button !== 1) return;
    if (document.activeElement !== this.root && !this.root.contains(document.activeElement)) {
      this.root.focus({ preventScroll: true });
    } else if (
      document.activeElement !== this.root &&
      !(document.activeElement as Element).closest(EDITABLE)
    ) {
      this.root.focus({ preventScroll: true });
    }
    this.active = e.pointerId;
    this.captured = false;
    this.downAt = { x: e.clientX, y: e.clientY };
    const tools = this.editor.tools;
    const current = tools.current;
    const p = this.toCanvas(e, true);
    if (e.button === 1 || this.space) tools.borrow("pan");
    else if (
      e.shiftKey &&
      current !== "draw" &&
      !tools.usesShift &&
      e.pointerType !== "touch" &&
      !p.handle &&
      !(current === "select" && p.itemId)
    ) {
      tools.borrow("draw");
    } else if (e.pointerType === "touch" && current === "select" && !p.itemId && !p.handle)
      tools.borrow("pan");
    // Drawing, erasing and panning own the pointer from the start; select waits for a drag
    // so that plain clicks still reach buttons inside items.
    const borrowedOrInk =
      tools.borrowed || current === "draw" || current === "erase" || current === "pan";
    if (borrowedOrInk) this.capture(e.pointerId);
    if (e.button === 1) e.preventDefault();
    tools.dispatch("pointerDown", p);
  };

  private capture(id: number): void {
    try {
      this.root.setPointerCapture(id);
      this.captured = true;
    } catch {
      /* pointer already gone */
    }
  }

  private readonly onMove = (e: PointerEvent): void => {
    if (e.pointerType === "touch" && this.touches.has(e.pointerId)) {
      this.touches.set(e.pointerId, this.local(e));
      if (this.pinch) return this.updatePinch();
    }
    const screen = this.local(e);
    this.lastWorld = this.editor.screenToWorld(screen);
    if (e.pointerId !== this.active) return;
    if (
      !this.captured &&
      this.downAt &&
      Math.hypot(e.clientX - this.downAt.x, e.clientY - this.downAt.y) > DRAG_THRESHOLD
    ) {
      this.capture(e.pointerId);
    }
    this.editor.tools.dispatch("pointerMove", this.toCanvas(e, true));
  };

  private readonly onUp = (e: PointerEvent): void => {
    this.touches.delete(e.pointerId);
    if (this.pinch) {
      if (this.touches.size < 2) this.pinch = null;
      return;
    }
    if (e.pointerId !== this.active) return;
    this.active = null;
    this.downAt = null;
    this.editor.tools.dispatch("pointerUp", this.toCanvas(e, true));
    if (this.captured && this.root.hasPointerCapture(e.pointerId))
      this.root.releasePointerCapture(e.pointerId);
    this.captured = false;
  };

  private readonly onCancel = (e: PointerEvent): void => {
    this.touches.delete(e.pointerId);
    if (this.touches.size < 2) this.pinch = null;
    if (e.pointerId !== this.active) return;
    this.active = null;
    this.captured = false;
    this.editor.tools.cancel();
  };

  private startPinch(): void {
    const [a, b] = [...this.touches.values()] as [Point, Point];
    this.pinch = {
      dist: Math.hypot(a.x - b.x, a.y - b.y),
      mid: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
    };
  }

  private updatePinch(): void {
    const pinch = this.pinch;
    if (!pinch || this.touches.size < 2) return;
    const [a, b] = [...this.touches.values()] as [Point, Point];
    const dist = Math.hypot(a.x - b.x, a.y - b.y);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
    const cam = this.editor.camera;
    cam.panBy(mid.x - pinch.mid.x, mid.y - pinch.mid.y);
    if (pinch.dist > 0) cam.zoomAt(mid, dist / pinch.dist);
    this.pinch = { dist, mid };
  }

  private readonly onWheel = (e: WheelEvent): void => {
    const target = e.target as Element;
    const inEditable = target.closest(EDITABLE);
    if (inEditable && !e.ctrlKey && !e.metaKey && !e.altKey) {
      // Let editable content scroll itself when it can.
      const el = inEditable as HTMLElement;
      if (el.scrollHeight > el.clientHeight) return;
    }
    e.preventDefault();
    const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? this.root.clientHeight : 1;
    const dx = e.deltaX * unit,
      dy = e.deltaY * unit;
    const screen = this.local(e);
    if (e.altKey) return this.wheelResize(screen, dy || dx);
    if (e.ctrlKey || e.metaKey) {
      // Trackpad pinch arrives as ctrl+wheel with small deltas; mice give larger steps.
      const k = Math.exp(-dy * (Math.abs(dy) < 50 ? 0.01 : 0.002));
      this.editor.camera.zoomAt(screen, k);
      return;
    }
    if (e.shiftKey && !dx) this.editor.camera.panBy(-dy, 0);
    else this.editor.camera.panBy(-dx, -dy);
  };

  private wheelResize(screen: Point, delta: number): void {
    const id = this.editor.hitTest(screen);
    if (!id) return;
    const item = this.editor.store.get(id);
    const type = item && this.editor.types.get(item.type);
    if (!item || !type || type.resize === "none") return;
    if (!this.wheelGroup) this.editor.history.begin();
    clearTimeout(this.wheelGroup);
    this.wheelGroup = setTimeout(() => {
      this.wheelGroup = undefined;
      this.editor.history.end();
    }, 300);
    const k = Math.exp(-delta * 0.0025);
    if (type.resize === "box" && item.w > 0) {
      this.editor.store.update(id, { w: Math.max(8, item.w * k), h: Math.max(8, item.h * k) });
    } else {
      this.editor.store.update(id, { scale: Math.min(12, Math.max(0.1, item.scale * k)) });
    }
  }

  private readonly onDblClick = (e: MouseEvent): void => {
    if ((e.target as Element).closest(EDITABLE)) return;
    if (this.editor.tools.current !== "select") return;
    const id = this.editor.hitTest(this.local(e));
    if (id) this.editor.open(id);
  };

  private readonly onFocusIn = (e: FocusEvent): void => {
    const el = (e.target as Element).closest<HTMLElement>(".cv-item");
    // Keyboard focus on an item selects it; pointer presses select through the tool.
    if (el?.dataset.id && this.active === null && !el.matches(":focus-within " + EDITABLE)) {
      if (el === e.target && !this.editor.selection.has(el.dataset.id))
        this.editor.selection.set([el.dataset.id]);
    }
  };

  private setSpace(on: boolean): void {
    this.space = on;
    this.root.classList.toggle("cv-space", on);
  }

  private readonly onKeyUp = (e: KeyboardEvent): void => {
    if (e.key === " ") this.setSpace(false);
  };

  private readonly onKeyDown = (e: KeyboardEvent): void => {
    if ((e.target as Element).closest(EDITABLE)) return;
    if (this.editor.tools.keyDown(e)) return void e.preventDefault();
    const ed = this.editor;
    const mod = isMac ? e.metaKey : e.ctrlKey;
    const key = e.key.toLowerCase();
    const step = e.shiftKey ? 10 : 1;
    const handled = (() => {
      if (e.key === " ") {
        if (!e.repeat) this.setSpace(true);
        return true;
      }
      if (mod && key === "z") {
        if (e.shiftKey) ed.history.redo();
        else ed.history.undo();
        ed.view?.announce(e.shiftKey ? "Redo" : "Undo");
        return true;
      }
      if (mod && key === "y") return (ed.history.redo(), true);
      if (mod && key === "a") return (ed.commands.selectAll(), true);
      if (mod && key === "d") return (ed.clipboard.duplicate(), true);
      if (mod) return false;
      if (e.key === "Escape") {
        if (ed.tools.state !== "idle") ed.tools.cancel();
        else if (ed.reshape.id) ed.reshape.stop();
        else ed.selection.clear();
        return true;
      }
      if (e.key === "Delete" || e.key === "Backspace") return (ed.commands.deleteSelection(), true);
      if (e.key === "Enter") {
        const id =
          (document.activeElement as HTMLElement | null)?.closest<HTMLElement>(".cv-item")?.dataset
            .id ?? ed.selection.ids[0];
        if (id) ed.open(id);
        return !!id;
      }
      if (e.key.startsWith("Arrow") && (e.altKey || !ed.selection.ids.length)) {
        const dir = e.key.slice(5).toLowerCase() as Direction;
        ed.commands.selectInDirection(dir);
        return true;
      }
      if (e.key.startsWith("Arrow") && ed.selection.ids.length) {
        const z = ed.camera.get().z;
        const d = step / z;
        if (e.key === "ArrowLeft") ed.commands.nudge(-d, 0);
        if (e.key === "ArrowRight") ed.commands.nudge(d, 0);
        if (e.key === "ArrowUp") ed.commands.nudge(0, -d);
        if (e.key === "ArrowDown") ed.commands.nudge(0, d);
        return true;
      }
      if (e.key === "=" || e.key === "+") return (ed.camera.zoomTo(ed.camera.get().z * 1.25), true);
      if (e.key === "-") return (ed.camera.zoomTo(ed.camera.get().z / 1.25), true);
      if (e.key === "!" || (e.shiftKey && e.code === "Digit1"))
        return (ed.commands.fitContent(), true);
      if (e.key === "@" || (e.shiftKey && e.code === "Digit2"))
        return (ed.commands.zoomToSelection(), true);
      if (e.key === "]") return (ed.commands.bringToFront(), true);
      if (e.key === "[") return (ed.commands.sendToBack(), true);
      return false;
    })();
    if (handled) e.preventDefault();
  };

  private onClipboard(e: ClipboardEvent, kind: "copy" | "cut"): void {
    if ((e.target as Element).closest(EDITABLE) || !this.editor.selection.ids.length) return;
    e.preventDefault();
    void (kind === "copy" ? this.editor.clipboard.copy() : this.editor.clipboard.cut());
  }

  private readonly onPaste = (e: ClipboardEvent): void => {
    if ((e.target as Element).closest(EDITABLE) || !e.clipboardData) return;
    e.preventDefault();
    this.editor.pasteFrom(e.clipboardData, this.lastWorld);
  };
}
