/**
 * Public Scenario API: the only module scenarios and shared scenario modules import from the game
 * (besides `N_` from i18n). Scenarios receive everything else through the context passed to
 * `setup` and `update`. Reference: docs/scenario-system/api.md.
 *
 * Approved surface: lifecycle, attempt-local events, simulation time, sequences, scopes and
 * finishing an attempt (Phase 1); encounter waves, train and player events, status banners,
 * medals and manifest reward and objective (Phase 2); world and player reads, location checks,
 * zones, enemy handles and behavior, enemy groups, cargo, telemetry, sounds, objective facts and
 * the victory camera focus (Phase 3). Every further capability needs the user's approval first
 * (plan, section 4).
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
 * @property {ScenarioReward} [reward]  What progression pays for this scenario's facts.
 * @property {() => Promise<{ default: ScenarioDefinition }>} [entry]  Lazy gameplay module. Without
 *   it the scenario still runs on its legacy engine path.
 */

/**
 * @typedef {object} ScenarioReward
 * @property {number} credits  Completion payout on victory.
 * @property {Record<number, number>} [medalMultiplier]  Completion multiplier per medal, e.g.
 *   `{ 2: 1.25, 3: 1.5 }` (missing medals pay × 1).
 * @property {Record<string, number>} [objectives]  Credits per objective fact kind, paid the
 *   moment `ctx.objectives.complete(kind, id)` reports it and kept on defeat.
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
 * @property {{ x: number, z: number }} [focus]  Victory camera target (default: the cargo pad).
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
 * @property {object} world
 * @property {(cell: Cell) => { x: number, z: number }} world.point  World position of a cell.
 * @property {(cells: Cell[], purpose: 'passable' | 'solid') => void} world.require  Load-time
 *   location check; a mismatch ends the attempt in the error state.
 * @property {object} player
 * @property {() => Readonly<PlayerPose>} player.pose  One live, reused read-only view.
 * @property {object} zones
 * @property {(id: string, spec: { cells: Cell[] } | { rows: [number, number], cols: [number, number], kinds?: string[] },
 *   options?: { indestructible?: boolean }) => ZoneHandle} zones.tag  Tags cells for this attempt.
 *   `kinds` filters by tile type name (`'CONCRETE'`, `'HOUSE_2'`, …). A cell belongs to one zone:
 *   cells already tagged are skipped, so tag the narrower zone first. Emits `zone:hit`
 *   `{ zone, row, col, fromPlayer, weaponId, salvo }` when a shell hits an indestructible zone cell
 *   or a missile blast lands within 2.5 of it, and `zone:damaged` `{ zone, row, col, fromPlayer }`
 *   the first time any of its cells takes damage.
 * @property {object} enemies
 * @property {(type: string, cell: Cell, options?: { boss?: boolean }) => EnemyHandle | null} enemies.spawn
 *   `type` is an enemy class key (`'BOSS_MAMMOTH'`, `'SCOUT'`, …).
 * @property {(fn: (enemy: EnemyHandle) => void) => void} enemies.each  Walks live enemies.
 * @property {object} groups  Gate-and-packet enemy scheduler (contract style).
 * @property {(id: string, spec: { units: string[], label: string }) => void} groups.define
 *   Before `cargo.start()`; units are scaled by difficulty. Spawned units emit `enemy:spawned`
 *   `{ enemy, group }`.
 * @property {(id: string, options?: { near?: { x: number, z: number } }) => boolean} groups.queue
 *   Queues a group once (gate nearest to `near`); the first group `G0` enters without warning.
 * @property {(n: number) => void} groups.setLiveCap
 * @property {object} cargo  Containers, hook, tow, cable and delivery pad.
 * @property {(spec: CargoSpec) => void} cargo.start
 * @property {() => void} cargo.reveal  Hidden cargo becomes visible and hookable.
 * @property {(amount: number) => void} cargo.strain  Adds cable strain (may snap the cable).
 * @property {() => Readonly<{ delivered: number, total: number, towing: boolean }>} cargo.status
 *   Emits `cargo:hooked` `{ id }`, `cargo:delivered` `{ id, x, z, delivered, total }`,
 *   `cargo:snapped` `{}` and `cargo:extract` `{ delivered, total }` ([F] while standing still on
 *   the pad with enough deliveries). The service pays nothing: report objectives.
 * @property {object} hud
 * @property {(text: string, seconds?: number, params?: Record<string, string | number>) => void} hud.banner
 *   Standard status banner. `text` and string `params` are English source text (`N_()`),
 *   translated on display.
 * @property {(panel: { lines?: [string, string][], marks?: MapMark[], action?: string | null }) => void} hud.telemetry
 *   Contract panel: line labels are `N_()` text; marks show on the minimap.
 * @property {object} audio
 * @property {(name: 'alarm' | 'cargo-load' | 'extract' | 'object-hit', at?: { x: number, z: number }) => void} audio.play
 * @property {object} objectives
 * @property {(kind: string, id: string) => number} objectives.complete  Reports a fact once per
 *   attempt; returns the credits progression paid for it (0 on a repeat).
 *
 * Engine events: `train:destroyed` `{ id, faction, defeatOnLoss }` when a locomotive is destroyed;
 * `player:destroyed` `{}` before the engine ends the attempt as a defeat.
 */

/**
 * @typedef {{ row: number, col: number }} Cell
 * @typedef {{ x: number, z: number, label: string, danger?: boolean }} MapMark
 * @typedef {object} PlayerPose
 * @property {number} x
 * @property {number} z
 * @property {number} hullAngle
 * @property {number} forwardSpeed
 * @property {boolean} moving  Moving or a drive key held.
 * @property {number} hp
 * @property {number} maxHp
 * @typedef {object} EnemyHandle  Live view of one enemy; reads are cheap, never cache values.
 * @property {boolean} alive
 * @property {number} x
 * @property {number} z
 * @property {number} hp
 * @property {number} maxHp
 * @property {boolean} boss
 * @property {boolean} enraged
 * @property {string | null} type
 * @property {(cell: Cell | null) => void} setGoal  Move to a cell; `null` returns control to the default AI.
 * @property {(armed: boolean) => void} setArmed  Hold or resume fire.
 * @typedef {object} ZoneHandle
 * @property {string} id
 * @property {number} size  Cells tagged.
 * @property {(fraction: number) => void} showDamage  Cracked visuals, 0 (intact) to 1.
 * @property {() => void} destroy  Untags and destroys the cells.
 * @typedef {object} CargoSpec
 * @property {Cell[]} containers
 * @property {{ rowMin: number, rowMax: number, colMin: number, colMax: number }} pad
 * @property {{ row: number, col: number, lengthCells?: number, widthCells?: number, rotDeg?: number }} [barge]  Barge model placement.
 * @property {Cell[]} intercepts  Cells enemy groups patrol between the cargo and the pad.
 * @property {boolean} [hidden]  Invisible and unhookable until `cargo.reveal()`.
 * @property {number} [extractAfter]  Deliveries needed before extraction (default: all).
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
    const amounts = (record) => record === undefined || (record !== null && typeof record === 'object' &&
      Object.values(record).every((v) => Number.isFinite(v) && v >= 0));
    need(amounts(manifest.reward?.medalMultiplier), '`reward.medalMultiplier` must map medals to non-negative numbers');
    need(amounts(manifest.reward?.objectives), '`reward.objectives` must map objective kinds to non-negative credits');
  }
  return problems;
}
