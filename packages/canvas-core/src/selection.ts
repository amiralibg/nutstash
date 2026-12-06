import { Signal } from "./emitter.js";

/** The set of selected item ids, in selection order. */
export class Selection {
  private current: readonly string[] = [];
  private readonly signal = new Signal();

  get ids(): readonly string[] {
    return this.current;
  }

  has(id: string): boolean {
    return this.current.includes(id);
  }

  set(ids: Iterable<string>): void {
    const next = [...new Set(ids)];
    if (next.length === this.current.length && next.every((id, i) => id === this.current[i])) {
      return;
    }
    this.current = next;
    this.signal.notify();
  }

  add(ids: Iterable<string>): void {
    this.set([...this.current, ...ids]);
  }

  remove(ids: Iterable<string>): void {
    const drop = new Set(ids);
    this.set(this.current.filter((id) => !drop.has(id)));
  }

  toggle(id: string): void {
    if (this.has(id)) this.remove([id]);
    else this.add([id]);
  }

  clear(): void {
    this.set([]);
  }

  subscribe = (cb: () => void): (() => void) => this.signal.subscribe(cb);
}
