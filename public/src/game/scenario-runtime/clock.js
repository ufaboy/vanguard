/**
 * Simulation clock and timer queue of one attempt. Time moves only through `advance(dt)`, which
 * the runtime calls on active simulation steps, so pause freezes it and game speed scales it.
 * Never reads wall clocks. Pure: no engine, DOM or three.
 */

/** Tolerance for summed step times (ten 0.1 s steps add up to 0.999…, which must reach 1 s). */
const DUE_EPSILON = 1e-6;
export class SimClock {
  /** @param {(error: unknown) => void} onError */
  constructor(onError) {
    this.onError = onError;
    this.now = 0;
    this.queue = []; // sorted by due time, then creation order
    this.added = []; // timers created while advancing; they join the queue after the pass
    this.advancing = false;
    this.seq = 0;
    this.closed = false;
  }

  /**
   * @param {number} delay  seconds from now (>= 0)
   * @param {() => void} fn
   * @param {number} [interval]  seconds between repeats (> 0) for a recurring timer
   */
  schedule(delay, fn, interval = 0) {
    const timer = { due: this.now + Math.max(0, delay), seq: this.seq++, fn, interval, active: !this.closed };
    if (timer.active) (this.advancing ? this.added : this.queue).push(timer);
    if (!this.advancing) this.sort();
    return timer;
  }

  cancel(timer) {
    timer.active = false;
  }

  sort() {
    this.queue.sort((a, b) => a.due - b.due || a.seq - b.seq);
  }

  /** Moves time forward and fires due timers in order; a timer error stops the pass. */
  advance(dt) {
    if (this.closed) return;
    this.now += dt;
    this.advancing = true;
    try {
      while (this.queue.length && this.queue[0].due <= this.now + DUE_EPSILON && !this.closed) {
        const timer = this.queue.shift();
        if (!timer.active) continue;
        if (timer.interval > 0) {
          timer.due += timer.interval;
          this.added.push(timer);
        } else {
          timer.active = false;
        }
        try {
          timer.fn();
        } catch (error) {
          this.onError(error);
          break;
        }
      }
    } finally {
      this.advancing = false;
      if (this.added.length) {
        this.queue.push(...this.added.splice(0));
        this.sort();
      }
    }
  }

  close() {
    this.closed = true;
    for (const timer of this.queue) timer.active = false;
    this.queue.length = 0;
    this.added.length = 0;
  }
}
