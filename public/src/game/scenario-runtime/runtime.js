/**
 * Scenario Runtime: owns the lifecycle of one attempt on the new scenario path
 * (load → setup → play → finish once → dispose) and connects it to its host (the engine).
 * Pure: no engine, DOM or three; the host supplies every engine effect.
 *
 * Errors in loading, setup, an update, an event handler, a timer or a sequence end the attempt
 * in the error state: the runtime logs scenario, phase and stack, disposes the attempt and calls
 * `host.onError`. A failed attempt never reports a result, so it can never write progress.
 */
import { defineScenario } from '../../scenario-api/index.js';
import { createContext } from './context.js';
import { EventBus } from './events.js';
import { SimClock } from './clock.js';
import { Scope } from './scope.js';

/**
 * @typedef {object} ScenarioHost
 * @property {(result: import('../../scenario-api/index.js').ScenarioResult, info: object) => void} onFinish
 * @property {(info: { scenarioId: string, category: string, phase: string, error: unknown }) => void} onError
 *   The other methods are the engine services the context calls (zones, enemies, groups, cargo,
 *   HUD, audio, objectives); the engine implements them in game/engine/scenario-host.js.
 */

const OUTCOMES = ['victory', 'defeat'];

class Attempt {
  constructor(runtime, manifest, definition, launch, serial) {
    this.runtime = runtime;
    this.manifest = manifest;
    this.definition = definition;
    this.info = Object.freeze({
      id: `${manifest.id}#${serial}`,
      scenarioId: manifest.id,
      mapId: launch.mapId,
      difficulty: launch.difficulty,
    });
    this.state = {};
    this.status = 'setup'; // setup → running → finished | failed; any → disposed
    this.phase = 'setup';
    this.scope = new Scope();
    this.bus = new EventBus((error, type) => this.fail(error, `event "${type}"`));
    this.clock = new SimClock((error) => this.fail(error, 'timer'));
    this.updates = [];
    this.updatesDirty = false;
    this.ctx = createContext(this, this.scope);
  }

  isLive() {
    return this.status === 'setup' || this.status === 'running';
  }

  step(dt) {
    this.phase = 'timer';
    this.clock.advance(dt);
    if (this.status !== 'running') return;
    this.phase = 'update';
    this.definition.update?.(this.ctx, dt);
    // Callbacks added during this pass start next step; removed ones are skipped, then dropped.
    const updates = this.updates;
    for (let i = 0, n = updates.length; i < n && this.status === 'running'; i++) {
      const entry = updates[i];
      if (entry.active) entry.fn(entry.ctx, dt);
    }
    if (this.updatesDirty) {
      this.updatesDirty = false;
      this.updates = this.updates.filter((entry) => entry.active);
    }
  }

  finish(result) {
    if (!this.isLive()) return;
    if (!result || !OUTCOMES.includes(result.outcome)) {
      this.fail(new TypeError(`finish(): outcome must be one of ${OUTCOMES.join(', ')}`), this.phase);
      return;
    }
    if (result.medal !== undefined && ![1, 2, 3].includes(result.medal)) {
      this.fail(new TypeError('finish(): medal must be 1, 2 or 3'), this.phase);
      return;
    }
    if (result.focus !== undefined && !(Number.isFinite(result.focus?.x) && Number.isFinite(result.focus?.z))) {
      this.fail(new TypeError('finish(): focus must be { x, z }'), this.phase);
      return;
    }
    this.status = 'finished';
    this.stopLogic();
    this.runtime.host.onFinish(Object.freeze({ ...result }), this.info);
  }

  fail(error, phase) {
    if (!this.isLive()) return;
    this.status = 'failed';
    console.error(`[scenario] "${this.info.scenarioId}" failed during ${phase}`, error);
    this.dispose();
    this.runtime.host.onError({ scenarioId: this.info.scenarioId, category: this.manifest.category, phase, error });
  }

  /** Stops scenario logic: closes the scope (subscriptions, timers, waits, phases), bus and clock. */
  stopLogic() {
    try {
      this.scope.close();
    } catch (error) {
      console.error(`[scenario] "${this.info.scenarioId}" cleanup failed`, error);
    }
    this.bus.close();
    this.clock.close();
    this.updates.length = 0;
  }

  dispose() {
    if (this.status === 'disposed') return;
    const wasFinished = this.status === 'finished';
    this.status = 'disposed';
    if (!wasFinished) this.stopLogic();
    try {
      this.definition.dispose?.(this.ctx);
    } catch (error) {
      console.error(`[scenario] "${this.info.scenarioId}" dispose failed`, error);
    }
  }
}

export class ScenarioRuntime {
  /** @param {ScenarioHost} host */
  constructor(host) {
    this.host = host;
    this.attempt = null;
    this.token = 0;
    this.serial = 0;
  }

  /**
   * Starts an attempt: lazy-loads the manifest's entry, then runs `setup`. A newer `start` or an
   * `end` during loading or setup discards this one, so late results never reach a new match.
   * @param {import('../../scenario-api/index.js').ScenarioManifest} manifest
   * @param {{ mapId: string, difficulty: string }} launch
   */
  async start(manifest, launch) {
    this.end();
    const token = this.token;
    let definition;
    try {
      definition = defineScenario((await manifest.entry()).default);
    } catch (error) {
      if (token !== this.token) return;
      console.error(`[scenario] "${manifest.id}" failed during load`, error);
      this.host.onError({ scenarioId: manifest.id, category: manifest.category, phase: 'load', error });
      return;
    }
    if (token !== this.token) return;
    const attempt = (this.attempt = new Attempt(this, manifest, definition, launch, ++this.serial));
    try {
      const setup = definition.setup(attempt.ctx);
      if (attempt.isLive()) this.host.announceShips?.();
      await setup;
    } catch (error) {
      attempt.fail(error, 'setup');
      return;
    }
    if (attempt.status !== 'setup' || attempt !== this.attempt) return;
    attempt.status = 'running';
    return attempt;
  }

  /** Advances the live attempt by one simulation step; the engine calls it only while playing. */
  step(dt) {
    const attempt = this.attempt;
    if (attempt?.status !== 'running') return;
    try {
      attempt.step(dt);
    } catch (error) {
      attempt.fail(error, attempt.phase);
    }
  }

  /** Delivers an engine event (`train:destroyed`, `encounters:cleared`, …) to the live attempt. */
  emit(type, payload) {
    const attempt = this.attempt;
    if (attempt?.isLive()) attempt.bus.emit(type, payload);
  }

  /** Ends and disposes the current attempt (exit, restart, map change, engine disposal). */
  end() {
    this.token++;
    const attempt = this.attempt;
    this.attempt = null;
    attempt?.dispose();
  }
}
