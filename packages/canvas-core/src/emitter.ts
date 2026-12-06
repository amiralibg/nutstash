/** Tiny typed event emitter. Listeners run synchronously in registration order. */
export class Emitter<Events extends Record<string, unknown>> {
  private readonly listeners = new Map<keyof Events, Set<(payload: never) => void>>();

  on<K extends keyof Events>(event: K, cb: (payload: Events[K]) => void): () => void {
    let set = this.listeners.get(event);
    if (!set) this.listeners.set(event, (set = new Set()));
    set.add(cb as (payload: never) => void);
    return () => set.delete(cb as (payload: never) => void);
  }

  emit<K extends keyof Events>(event: K, payload: Events[K]): void {
    const set = this.listeners.get(event);
    if (!set) return;
    for (const cb of [...set]) (cb as (p: Events[K]) => void)(payload);
  }

  clear(): void {
    this.listeners.clear();
  }
}

/** A set of listeners with no payload, for `subscribe()` style APIs. */
export class Signal {
  private readonly subs = new Set<() => void>();
  subscribe = (cb: () => void): (() => void) => {
    this.subs.add(cb);
    return () => this.subs.delete(cb);
  };
  notify(): void {
    for (const cb of [...this.subs]) cb();
  }
}
