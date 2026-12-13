/**
 * Attempt-local event bus. Handlers run synchronously in subscription order; emitting allocates
 * nothing. A handler error goes to `onError` (which ends the attempt) and stops the dispatch.
 * Pure: no engine, DOM or three.
 */
export class EventBus {
  /** @param {(error: unknown, type: string) => void} onError */
  constructor(onError) {
    this.onError = onError;
    this.lists = new Map();
    this.depth = 0;
    this.dirty = false;
    this.closed = false;
  }

  /**
   * @param {string} type
   * @param {(payload: unknown) => void} handler
   * @returns {() => void} unsubscribe
   */
  on(type, handler) {
    if (this.closed) return () => {};
    let list = this.lists.get(type);
    if (!list) this.lists.set(type, (list = []));
    const entry = { handler, active: true };
    list.push(entry);
    return () => {
      if (!entry.active) return;
      entry.active = false;
      this.dirty = true;
      if (!this.depth) this.compact();
    };
  }

  emit(type, payload) {
    if (this.closed) return;
    const list = this.lists.get(type);
    if (!list) return;
    this.depth++;
    try {
      // Handlers added during dispatch wait for the next emit.
      for (let i = 0, n = list.length; i < n && !this.closed; i++) {
        const entry = list[i];
        if (!entry.active) continue;
        try {
          entry.handler(payload);
        } catch (error) {
          this.onError(error, type);
          break;
        }
      }
    } finally {
      this.depth--;
      if (!this.depth && this.dirty) this.compact();
    }
  }

  compact() {
    this.dirty = false;
    for (const [type, list] of this.lists) {
      const live = list.filter((entry) => entry.active);
      if (live.length) this.lists.set(type, live);
      else this.lists.delete(type);
    }
  }

  close() {
    this.closed = true;
    this.lists.clear();
  }
}
