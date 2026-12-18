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

    /** A number in [0, 1) for this attempt. */
    random() {
      return Math.random();
    },

    encounters: {
      start(options) {
        if (live()) host.startEncounters(options);
      },
      status() {
        return host.encountersStatus();
      },
    },

    map: {
      rules() {
        return host.mapRules();
      },
    },

    world: {
      point(cell) {
        return host.point(cell);
      },
      require(cells, purpose) {
        if (live()) host.requireCells(cells, purpose);
      },
      surface(cell) {
        return host.surfaceOf(cell);
      },
      setSurface(cell, kind) {
        if (live()) host.setSurface(cell, kind);
      },
      nearest(point, purpose) {
        if (purpose !== 'dry') throw new TypeError(`world.nearest(): unknown purpose "${purpose}"`);
        return host.nearestDry(point);
      },
      clear(cell) {
        if (live()) host.clearCell(cell);
      },
      reinforceBase(material) {
        if (live()) host.reinforceBase(material);
      },
    },

    player: {
      pose() {
        return host.pose;
      },
      damage(amount) {
        if (live()) host.damagePlayer(amount);
      },
      moveTo(point) {
        if (live()) host.movePlayer(point);
      },
    },

    zones: {
      tag(id, spec, options) {
        return live() ? host.tagZone(id, spec, options) : null;
      },
    },

    factories: {
      list: () => live() ? host.factories(live) : [],
    },

    enemies: {
      spawn(type, cell, options) {
        return live() ? host.spawnEnemy(type, cell, options) : null;
      },
      each(fn) {
        if (live()) host.eachEnemy(fn);
      },
      spawnBoss() {
        if (live()) host.spawnBoss();
      },
    },

    groups: {
      setup(spec) {
        if (live()) host.contracts.setupGroups(spec);
      },
      define(id, spec) {
        if (live()) host.contracts.defineGroup(id, spec);
      },
      queue(id, options) {
        return live() ? host.contracts.queueGroup(id, { near: options?.near ?? null, repeatable: options?.repeatable }) : false;
      },
      setLiveCap(n) {
        if (live()) host.contracts.setLiveCap(n);
      },
    },

    pad: {
      set(rect, options) {
        if (live()) host.contracts.setPad(rect, options);
      },
      playerOn() {
        return host.contracts.playerOnPad();
      },
    },

    cargo: {
      start(spec) {
        if (live()) host.contracts.startCargo(spec);
      },
      each(fn) {
        if (live()) host.contracts.eachCargo(fn);
      },
      destroy(id) {
        return live() ? host.contracts.destroyCargo(id) : false;
      },
      revealReal() {
        return live() ? host.contracts.revealRealCargo() : null;
      },
      reveal() {
        if (live()) host.contracts.revealCargo();
      },
      strain(amount) {
        if (live()) host.contracts.strainCargo(amount);
      },
      status() {
        return host.contracts.cargoStatus();
      },
    },

    controls: {
      add(cell, options) {
        return live() ? host.contracts.addControl(cell, options) : null;
      },
    },

    ships: {
      get: id => live() ? host.ships.get(id) : null,
      spawn: spec => live() ? host.ships.spawn(spec) : null,
      moveTo: (id, cell) => live() && host.ships.order(id, 'ROUTE', [cell]),
      route: (id, path) => live() && host.ships.order(id, 'ROUTE', path),
      patrol: (id, path) => live() && host.ships.order(id, 'PATROL', path),
      exit: (id, cell) => live() && host.ships.order(id, 'ROUTE', [cell], true),
      follow: (id, leader) => live() && host.ships.follow(id, leader),
      stop: id => live() && host.ships.stop(id),
      setFaction: (id, faction) => live() && host.ships.configure(id, 'faction', faction),
      setVisible: (id, visible) => live() && host.ships.configure(id, 'visible', visible),
      setBoss: (id, boss, name) => live() && host.ships.configure(id, 'boss', boss, name),
      setTurretEnabled: (id, part, enabled) => live() && host.ships.configure(id, 'turret', part, enabled),
      addCargo: (id, spec) => live() && host.ships.deck.place(id, spec),
      replaceCargo: (id, cargoId, spec) => live() && host.ships.deck.place(id, spec, cargoId),
      removeCargo: (id, cargoId) => live() && host.ships.deck.remove(id, cargoId),
      unloadCargo: (id, cargoId, cell) => live() && host.ships.deck.unload(id, cargoId, cell),
      getCargo: cargoId => live() ? host.ships.deck.get(cargoId) : null,
      moveCargo: (cargoId, cell) => live() && host.ships.deck.move(cargoId, cell),
      releaseTank: (cargoId, options) => live() ? host.ships.deck.releaseTank(cargoId, options) : null,
      applyEffect: (id, effect, amount, part) => live() && host.ships.damage.effect(id, effect, amount, part),
    },

    rail: {
      track(spec) {
        if (live()) host.railTrack(spec);
      },
      train() {
        return live() ? host.railTrain() : null;
      },
    },

    fx: {
      sparks(point, color, count = 8) {
        if (live()) host.sparks(point, color, count);
      },
      smoke(point) {
        if (live()) host.smoke(point);
      },
      weather(kind) {
        if (live()) host.weather(kind);
      },
      wreck(cell) {
        if (live()) host.wreck(cell);
      },
    },

    markers: {
      add(kind, point) {
        return live() ? host.addMarker(kind, point) : null;
      },
    },

    waves: {
      start(spec) {
        return live() ? host.startWave(spec) : { hostiles: 0 };
      },
      preload(types) {
        return live() ? host.preloadWave(types) : false;
      },
      status() {
        return host.waveStatus();
      },
    },

    input: {
      enable(name) {
        if (live()) host.enableInput(name);
      },
    },

    air: {
      raid() {
        if (live()) host.airRaid();
      },
      drop(options) {
        if (live()) host.airDrop(options);
      },
    },

    economy: {
      grant(amount) {
        return live() ? host.grantCredits(amount) : 0;
      },
    },

    stats: {
      set(stats) {
        if (live()) host.setStats(stats);
      },
    },

    hud: {
      banner(text, seconds = 3, params = null) {
        if (live()) host.showBanner(String(text), seconds, params);
      },
      wavePanel(panel) {
        if (live()) host.setWavePanel(panel);
      },
      telemetry(panel) {
        if (live()) host.contracts.setTelemetry(panel);
      },
      hostiles({ total } = {}) {
        if (!Number.isInteger(total) || total < 0) throw new TypeError('hud.hostiles(): total must be a non-negative integer');
        if (live()) host.hostilesTotal = total;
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
