import { Signal } from "./emitter.js";
import { clamp, type Box, type Point, type Size } from "./math.js";

/** Screen = world × z + (x, y). */
export interface CameraState {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** Where the camera is persisted between sessions. Not part of the document. */
export interface CameraStore {
  load(): CameraState | null;
  save(state: CameraState): void;
}

export const MIN_ZOOM = 0.04;
export const MAX_ZOOM = 8;

/** A CameraStore on localStorage. Survives a blocked or missing storage silently. */
export function localStorageCameraStore(key = "canvas:camera"): CameraStore {
  return {
    load() {
      try {
        const raw = globalThis.localStorage?.getItem(key);
        if (!raw) return null;
        const v = JSON.parse(raw) as Partial<CameraState>;
        if (typeof v.x === "number" && typeof v.y === "number" && typeof v.z === "number") {
          return { x: v.x, y: v.y, z: clamp(v.z, MIN_ZOOM, MAX_ZOOM) };
        }
      } catch {
        /* storage unavailable */
      }
      return null;
    },
    save(state) {
      try {
        globalThis.localStorage?.setItem(key, JSON.stringify(state));
      } catch {
        /* storage unavailable */
      }
    },
  };
}

export interface FitOptions {
  /** Screen pixels kept free around the content. */
  padding?: number;
  maxZoom?: number;
  minZoom?: number;
  /** Screen space covered by floating UI, kept clear of content. */
  insets?: { top?: number; right?: number; bottom?: number; left?: number };
  animate?: boolean;
}

const reducedMotion = (): boolean =>
  typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The camera. Lives in memory; changes are coalesced by the renderer into one transform
 * per animation frame, so calling `set` many times per frame is cheap.
 */
export class Camera {
  private state: CameraState = { x: 0, y: 0, z: 1 };
  private size: Size = { w: 1, h: 1 };
  private readonly signal = new Signal();
  private anim = 0;
  private saveTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(private readonly store?: CameraStore) {
    const saved = store?.load();
    if (saved) this.state = saved;
  }

  get(): CameraState {
    return this.state;
  }

  /** Size of the viewport element in screen pixels. */
  get viewportSize(): Size {
    return this.size;
  }

  setViewportSize(size: Size): void {
    this.size = { w: Math.max(1, size.w), h: Math.max(1, size.h) };
    this.signal.notify();
  }

  set(next: Partial<CameraState>): void {
    const z = clamp(next.z ?? this.state.z, MIN_ZOOM, MAX_ZOOM);
    const x = next.x ?? this.state.x;
    const y = next.y ?? this.state.y;
    if (x === this.state.x && y === this.state.y && z === this.state.z) return;
    this.state = { x, y, z };
    this.signal.notify();
    if (this.store) {
      clearTimeout(this.saveTimer);
      this.saveTimer = setTimeout(() => this.store?.save(this.state), 300);
    }
  }

  /** Moves the view by a screen-space delta. */
  panBy(dx: number, dy: number): void {
    this.stop();
    this.set({ x: this.state.x + dx, y: this.state.y + dy });
  }

  /** Zooms by `factor`, keeping the world point under `screen` fixed. */
  zoomAt(screen: Point, factor: number): void {
    this.stop();
    const { x, y, z } = this.state;
    const z1 = clamp(z * factor, MIN_ZOOM, MAX_ZOOM);
    this.set({
      x: screen.x - ((screen.x - x) * z1) / z,
      y: screen.y - ((screen.y - y) * z1) / z,
      z: z1,
    });
  }

  /** Zooms to an absolute level around the viewport centre (or `screen`). */
  zoomTo(z: number, screen: Point = { x: this.size.w / 2, y: this.size.h / 2 }): void {
    this.zoomAt(screen, z / this.state.z);
  }

  screenToWorld(p: Point): Point {
    const { x, y, z } = this.state;
    return { x: (p.x - x) / z, y: (p.y - y) / z };
  }

  worldToScreen(p: Point): Point {
    const { x, y, z } = this.state;
    return { x: p.x * z + x, y: p.y * z + y };
  }

  /** The visible world rectangle. */
  viewport(): Box {
    const { x, y, z } = this.state;
    return { x: -x / z, y: -y / z, w: this.size.w / z, h: this.size.h / z };
  }

  /** The camera that frames `box` inside the viewport minus `insets`. */
  fitState(box: Box, opts: FitOptions = {}): CameraState {
    const pad = opts.padding ?? 40;
    const i = { top: 0, right: 0, bottom: 0, left: 0, ...opts.insets };
    const w = Math.max(1, this.size.w - i.left - i.right - 2 * pad);
    const h = Math.max(1, this.size.h - i.top - i.bottom - 2 * pad);
    const z = clamp(
      Math.min(w / Math.max(box.w, 1), h / Math.max(box.h, 1)),
      opts.minZoom ?? MIN_ZOOM,
      opts.maxZoom ?? 1,
    );
    return {
      x: i.left + pad + (w - box.w * z) / 2 - box.x * z,
      y: i.top + pad + (h - box.h * z) / 2 - box.y * z,
      z,
    };
  }

  fit(box: Box, opts: FitOptions = {}): void {
    const target = this.fitState(box, opts);
    if (opts.animate) this.animateTo(target);
    else {
      this.stop();
      this.set(target);
    }
  }

  /** Eases to `target`. Jumps straight there when the user prefers reduced motion. */
  animateTo(target: CameraState, duration = 450): Promise<void> {
    this.stop();
    if (reducedMotion() || duration <= 0 || typeof requestAnimationFrame !== "function") {
      this.set(target);
      return Promise.resolve();
    }
    const from = this.state;
    const t0 = performance.now();
    // Interpolate zoom in log space so it feels even at every scale.
    const lz0 = Math.log(from.z),
      lz1 = Math.log(target.z);
    // Interpolate the world point at the viewport centre, not the raw offset.
    const c = { x: this.size.w / 2, y: this.size.h / 2 };
    const w0 = { x: (c.x - from.x) / from.z, y: (c.y - from.y) / from.z };
    const w1 = { x: (c.x - target.x) / target.z, y: (c.y - target.y) / target.z };
    return new Promise((resolve) => {
      const step = (now: number) => {
        const t = clamp((now - t0) / duration, 0, 1);
        const e = 1 - Math.pow(1 - t, 3);
        const z = Math.exp(lz0 + (lz1 - lz0) * e);
        const wx = w0.x + (w1.x - w0.x) * e,
          wy = w0.y + (w1.y - w0.y) * e;
        this.set({ x: c.x - wx * z, y: c.y - wy * z, z });
        if (t < 1) this.anim = requestAnimationFrame(step);
        else {
          this.anim = 0;
          this.set(target);
          resolve();
        }
      };
      this.anim = requestAnimationFrame(step);
    });
  }

  /** Cancels a running animation. */
  stop(): void {
    if (this.anim) cancelAnimationFrame(this.anim);
    this.anim = 0;
  }

  subscribe = (cb: () => void): (() => void) => this.signal.subscribe(cb);

  destroy(): void {
    this.stop();
    clearTimeout(this.saveTimer);
    this.store?.save(this.state);
  }
}
