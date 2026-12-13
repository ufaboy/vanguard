/**
 * Builds the ScenarioContext facade (typedef in scenario-api/index.js) for one scope of an
 * attempt. Every subscription, timer, wait and update callback belongs to that scope and ends
 * with it. Calls on an ended attempt do nothing; waits reject with a cancellation.
 */
import { createCancellation, isCancellation } from '../../scenario-api/index.js';

const DEAD_HANDLE = Object.freeze({ cancel() {} });
const NOOP = () => {};

function requireSeconds(seconds, positive) {
  if (!Number.isFinite(seconds) || seconds < 0 || (positive && seconds === 0)) {
    throw new RangeError(`Scenario time: expected ${positive ? 'positive' : 'non-negative'} seconds, got ${seconds}`);
  }
}

/**
 * @param {object} attempt  the runtime's Attempt (runtime.js)
 * @param {import('./scope.js').Scope} scope
 */
export function createContext(attempt, scope) {
  const live = () => attempt.isLive() && !scope.closed;
  const { bus, clock } = attempt;
  const host = attempt.runtime.host;

  /** Registers `cleanup` with the scope; the returned function runs it early, exactly once. */
  const owned = (cleanup) => {
    const unregister = scope.add(cleanup);
    return () => {
      unregister();
      cleanup();
    };
  };

  const timer = (seconds, fn, recurring) => {
    requireSeconds(seconds, recurring);
    if (!live()) return DEAD_HANDLE;
    let unregister = NOOP;
    const t = clock.schedule(seconds, () => {
      if (!recurring) unregister();
      fn();
    }, recurring ? seconds : 0);
    unregister = scope.add(() => clock.cancel(t));
    return {
      cancel() {
        unregister();
        clock.cancel(t);
      },
    };
  };

  /** A promise settled by `start(resolve)`; closing the scope first rejects it as cancelled. */
  const cancellable = (start, stop) => {
    if (!live()) return Promise.reject(createCancellation());
    return new Promise((resolve, reject) => {
      let unregister = NOOP;
      const handle = start((value) => {
        unregister();
        stop(handle);
        resolve(value);
      });
      unregister = scope.add(() => {
        stop(handle);
        reject(createCancellation());
      });
    });
  };

  const ctx = {
    attempt: attempt.info,
    state: attempt.state,

    events: {
      on(type, handler) {
        if (!live()) return NOOP;
        return owned(bus.on(type, handler));
      },
      once(type, handler) {
        let off = NOOP;
        off = ctx.events.on(type, (payload) => {
          off();
          handler(payload);
        });
        return off;
      },
      emit(type, payload) {
        if (live()) bus.emit(type, payload);
      },
      next(type, filter) {
        return cancellable(
          (done) => bus.on(type, (payload) => {
            if (!filter || filter(payload)) done(payload);
          }),
          (off) => off()
        );
      },
    },

    time: {
      now: () => clock.now,
      after: (seconds, fn) => timer(seconds, fn, false),
      every: (seconds, fn) => timer(seconds, fn, true),
      wait(seconds) {
        requireSeconds(seconds, false);
        return cancellable((done) => clock.schedule(seconds, () => done()), (t) => clock.cancel(t));
      },
    },

    onUpdate(fn) {
      if (!live()) return NOOP;
      const entry = { fn, ctx, active: true };
      attempt.updates.push(entry);
      return owned(() => {
        entry.active = false;
        attempt.updatesDirty = true;
      });
    },

    run(fn) {
      if (!live()) return;
      let sequence;
      try {
        sequence = Promise.resolve(fn(ctx));
      } catch (error) {
        sequence = Promise.reject(error);
      }
      sequence.catch((error) => {
        if (!isCancellation(error)) attempt.fail(error, 'sequence');
      });
    },

    scope() {
      const child = scope.child();
      const childCtx = createContext(attempt, child);
      childCtx.close = () => child.close();
      return childCtx;
    },

    finish(result) {
      attempt.finish(result);
    },

    encounters: {
      start() {
        if (live()) host.startEncounters();
      },
    },

    world: {
      point(cell) {
        return host.point(cell);
      },
      require(cells, purpose) {
        if (live()) host.requireCells(cells, purpose);
      },
    },

    player: {
      pose() {
        return host.pose;
      },
    },

    zones: {
      tag(id, spec, options) {
        return live() ? host.tagZone(id, spec, options) : null;
      },
    },

    enemies: {
      spawn(type, cell, options) {
        return live() ? host.spawnEnemy(type, cell, options) : null;
      },
      each(fn) {
        if (live()) host.eachEnemy(fn);
      },
    },

    groups: {
      define(id, spec) {
        if (live()) host.defineGroup(id, spec);
      },
      queue(id, options) {
        return live() ? host.queueGroup(id, options?.near ?? null) : false;
      },
      setLiveCap(n) {
        if (live()) host.setLiveCap(n);
      },
    },

    cargo: {
      start(spec) {
        if (live()) host.startCargo(spec);
      },
      reveal() {
        if (live()) host.revealCargo();
      },
      strain(amount) {
        if (live()) host.strainCargo(amount);
      },
      status() {
        return host.cargoStatus();
      },
    },

    hud: {
      banner(text, seconds = 3, params = null) {
        if (live()) host.showBanner(String(text), seconds, params);
      },
      telemetry(panel) {
        if (live()) host.setTelemetry(panel);
      },
    },

    audio: {
      play(name, at = null) {
        if (live()) host.playSound(name, at);
      },
    },

    objectives: {
      complete(kind, id) {
        return live() ? host.completeObjective(kind, id) : 0;
      },
    },
  };
  return ctx;
}
