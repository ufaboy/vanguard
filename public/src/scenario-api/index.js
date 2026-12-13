/**
 * Public Scenario API: the only module scenarios and shared scenario modules import from the game
 * (besides `N_` from i18n). Scenarios receive everything else through the context passed to
 * `setup` and `update`. Reference: docs/scenario-system/api.md.
 *
 * Approved surface: lifecycle, attempt-local events, simulation time, sequences, scopes and
 * finishing an attempt (Phase 1); encounter waves, train and player events, status banners,
 * medals and manifest reward and objective (Phase 2). Every further capability needs the user's
 * approval first (plan, section 4).
 */

/**
 * @typedef {'campaign' | 'survival' | 'contract'} ScenarioCategory
 * @typedef {'campaign' | 'survival' | 'contract'} ScenarioProfile  Save slot and garage of the attempt.
 */

/**
 * Lightweight description of a scenario, listed in `scenarios/registry.js`. Imports no `three`,
 * DOM or engine modules: menus may load it without the scenario's gameplay code.
 *
 * @typedef {object} ScenarioManifest
 * @property {string} id  Stable ID (existing route and save IDs are kept).
 * @property {ScenarioCategory} category
 * @property {string} title  English source text wrapped in `N_()`.
 * @property {string[]} maps  Map IDs (`mapId`) this scenario runs on.
 * @property {ScenarioProfile} profile
 * @property {string} [description]  English source text wrapped in `N_()`.
 * @property {string} [objective]  English source text wrapped in `N_()`, shown on the results screen.
 * @property {{ credits: number }} [reward]  Completion payout on victory; progression pays it.
 * @property {() => Promise<{ default: ScenarioDefinition }>} [entry]  Lazy gameplay module. Without
 *   it the scenario still runs on its legacy engine path.
 */

/**
 * Gameplay module of a scenario: the default export of the file `entry` imports.
 *
 * @typedef {object} ScenarioDefinition
 * @property {(ctx: ScenarioContext) => void | Promise<void>} setup  Builds the attempt. Play starts
 *   when it returns (or its promise resolves).
 * @property {(ctx: ScenarioContext, dt: number) => void} [update]  Runs every simulation step;
 *   `dt` is simulation seconds (paused time never counts, game speed applies).
 * @property {(ctx: ScenarioContext) => void} [dispose]  Releases what `setup` created outside the
 *   context. Subscriptions, timers and scopes close on their own.
 */

/**
 * @typedef {object} AttemptInfo
 * @property {string} id  Unique per attempt; a restart is a new attempt.
 * @property {string} scenarioId
 * @property {string} mapId
 * @property {string} difficulty
 */

/**
 * @typedef {object} TimerHandle
 * @property {() => void} cancel
 */

/**
 * @typedef {object} ScenarioResult
 * @property {'victory' | 'defeat'} outcome
 * @property {string} [reason]  English source text wrapped in `N_()`, shown on defeat.
 * @property {string} [banner]  English source text wrapped in `N_()`, shown on victory.
 * @property {1 | 2 | 3} [medal]  Medal earned on victory (a fact; progression decides its worth).
 */

/**
 * Everything a scenario may touch. Calls on a finished or disposed attempt do nothing (waits
 * reject with a cancellation, see `isCancellation`).
 *
 * @typedef {object} ScenarioContext
 * @property {Readonly<AttemptInfo>} attempt
 * @property {Record<string, unknown>} state  Mutable state owned by this attempt only.
 * @property {object} events
 * @property {(type: string, handler: (payload: unknown) => void) => () => void} events.on
 *   Subscribes for the life of the current scope; returns an unsubscribe function.
 * @property {(type: string, handler: (payload: unknown) => void) => () => void} events.once
 * @property {(type: string, payload?: unknown) => void} events.emit  Attempt-local event;
 *   handlers run synchronously in subscription order.
 * @property {(type: string, filter?: (payload: unknown) => boolean) => Promise<unknown>} events.next
 *   Resolves with the next matching payload.
 * @property {object} time
 * @property {() => number} time.now  Simulation seconds since play started.
 * @property {(seconds: number, fn: () => void) => TimerHandle} time.after
 * @property {(seconds: number, fn: () => void) => TimerHandle} time.every
 * @property {(seconds: number) => Promise<void>} time.wait
 * @property {(fn: (ctx: ScenarioContext, dt: number) => void) => () => void} onUpdate
 *   Per-step callback for the life of the current scope.
 * @property {(fn: (ctx: ScenarioContext) => Promise<void>) => void} run  Starts a sequence. An
 *   error inside it ends the attempt in the error state; cancellation is silent.
 * @property {() => ScenarioContext & { close: () => void }} scope  Child context for a phase:
 *   `close()` removes its subscriptions, timers, waits and update callbacks.
 * @property {(result: ScenarioResult) => void} finish  Ends the attempt once; later calls do nothing.
 *   Player destruction always ends the attempt as a defeat, after the `player:destroyed` event.
 * @property {object} encounters
 * @property {() => void} encounters.start  Starts the map's authored encounter waves (once).
 *   Emits `encounters:wave` `{ index, label }` per wave and `encounters:cleared` once every
 *   wave has spawned and no enemy is left.
 * @property {object} hud
 * @property {(text: string, seconds?: number) => void} hud.banner  Standard status banner; `text`
 *   is English source text wrapped in `N_()`.
 *
 * Engine events: `train:destroyed` `{ id, faction, defeatOnLoss }` when a locomotive is destroyed;
 * `player:destroyed` `{}` before the engine ends the attempt as a defeat.
 */

const CANCELLED = Symbol('scenario-cancelled');

/** The rejection value of a wait whose scope closed or whose attempt ended. */
export function createCancellation() {
  const error = new Error('Scenario wait cancelled');
  error[CANCELLED] = true;
  return error;
}

/** True when an error is a cancelled wait rather than a failure. */
export function isCancellation(error) {
  return Boolean(error && error[CANCELLED]);
}

/**
 * Checks and freezes a gameplay module definition.
 * @param {ScenarioDefinition} definition
 * @returns {Readonly<ScenarioDefinition>}
 */
export function defineScenario(definition) {
  if (!definition || typeof definition.setup !== 'function') {
    throw new TypeError('defineScenario: `setup(ctx)` is required');
  }
  for (const key of ['update', 'dispose']) {
    if (definition[key] !== undefined && typeof definition[key] !== 'function') {
      throw new TypeError(`defineScenario: \`${key}\` must be a function`);
    }
  }
  return Object.freeze({ ...definition });
}

const CATEGORIES = ['campaign', 'survival', 'contract'];

/**
 * Checks a manifest and returns the list of problems (empty when valid).
 * @param {ScenarioManifest} manifest
 * @returns {string[]}
 */
export function validateManifest(manifest) {
  const problems = [];
  const where = typeof manifest?.id === 'string' && manifest.id ? `"${manifest.id}"` : '(no id)';
  const need = (ok, message) => { if (!ok) problems.push(`${where}: ${message}`); };
  need(manifest && typeof manifest === 'object', 'manifest must be an object');
  if (!problems.length) {
    need(typeof manifest.id === 'string' && /^[a-z0-9-]+$/.test(manifest.id), '`id` must be a lowercase kebab-case string');
    need(CATEGORIES.includes(manifest.category), `\`category\` must be one of ${CATEGORIES.join(', ')}`);
    need(CATEGORIES.includes(manifest.profile), `\`profile\` must be one of ${CATEGORIES.join(', ')}`);
    need(typeof manifest.title === 'string' && manifest.title.length > 0, '`title` is required');
    need(manifest.description === undefined || typeof manifest.description === 'string', '`description` must be a string');
    need(Array.isArray(manifest.maps) && manifest.maps.length > 0 && manifest.maps.every((m) => typeof m === 'string' && m),
      '`maps` must be a non-empty list of map IDs');
    need(manifest.entry === undefined || typeof manifest.entry === 'function', '`entry` must be a function returning import()');
    need(manifest.objective === undefined || typeof manifest.objective === 'string', '`objective` must be a string');
    need(manifest.reward === undefined || (Number.isFinite(manifest.reward?.credits) && manifest.reward.credits >= 0),
      '`reward.credits` must be a non-negative number');
  }
  return problems;
}
