/**
 * Public Scenario API: the only module scenarios and shared scenario modules import from the game
 * (besides `N_` from i18n). Scenarios receive everything else through the context passed to
 * `setup` and `update`. Reference: docs/scenario-system/api.md.
 *
 * Approved surface: lifecycle, attempt-local events, simulation time, sequences, scopes and
 * finishing an attempt (Phase 1); encounter waves, train and player events, status banners,
 * medals and manifest reward and objective (Phase 2); world and player reads, location checks,
 * zones, enemy handles and behavior, enemy groups, cargo, telemetry, sounds, objective facts and
 * the victory camera focus (Phase 3); groups without cargo, the delivery pad, decoy cargo and cargo
 * reads, controls, enemy markers and tracks, player commands, live surfaces, rail, effects,
 * markers and attempt randomness (Phase 4); waves and the wave panel, the call-wave input, air
 * raids and drops, run credits, base reinforcement, run statistics and manifest rules and assets
 * (Phase 5); map rules, encounter status, the sector boss, base, enemy-base and train-wreck
 * events, the victory focus on a kill, per-map manifest data and the Workshop profile (Phase 6);
 * the HUD hostile total (Phase 7).
 * Every further capability needs the user's approval first (plan, section 4).
 */

/**
 * @typedef {'campaign' | 'survival' | 'contract' | 'workshop'} ScenarioCategory
 * @typedef {'campaign' | 'survival' | 'contract' | 'workshop'} ScenarioProfile  Save slot and garage
 *   of the attempt. `'workshop'`: a stock tank with no saves, settlement, medals, garage or credit
 *   banners.
 */

/**
 * Lightweight description of a scenario, listed in `scenarios/registry.js`. Imports no `three`,
 * DOM or engine modules: menus may load it without the scenario's gameplay code.
 *
 * @typedef {object} ScenarioManifest
 * @property {string} id  Stable ID (existing route and save IDs are kept).
 * @property {ScenarioCategory} category
 * @property {string} title  English source text wrapped in `N_()`.
 * @property {string[]} maps  Map IDs (`mapId`) this scenario runs on (empty only for the Workshop
 *   scenario, which runs every custom map).
 * @property {ScenarioProfile} profile
 * @property {string} [description]  English source text wrapped in `N_()`.
 * @property {string} [objective]  English source text wrapped in `N_()`, shown on the results screen.
 * @property {ScenarioReward} [reward]  What progression pays for this scenario's facts.
 * @property {Record<string, { reward?: ScenarioReward }>} [sectors]  Per-map data by map ID; a
 *   map's `reward` replaces the manifest's.
 * @property {ScenarioRules} [rules]  Engine rules the attempt runs under.
 * @property {{ enemies?: string[] }} [assets]  Enemy types (`'SCOUT'`, …) preloaded with the map.
 * @property {() => Promise<{ default: ScenarioDefinition }>} [entry]  Lazy gameplay module. Without
 *   it the scenario still runs on its legacy engine path.
 */

/**
 * @typedef {object} ScenarioRules
 * @property {'survival'} [fieldRearm]  The field garage refills cannon and missiles fully, twice as
 *   fast, and rearms APS.
 * @property {boolean} [noVictoryShot]  No slow-motion shot camera (the attempt has no final kill).
 * @property {number} [airDropRepairKits]  Repair kits in every supply drop, the player's included.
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
 * @property {() => number} random  A number in [0, 1) for this attempt.
 * @property {object} encounters
 * @property {(options?: { factoryWaves?: { min: number, max: number, fallbackSec?: number } }) => void} encounters.start
 *   Starts the map's authored encounter waves (once). When `factoryWaves` is set and the map has
 *   at least one live `iron_factory`, each wave routes `min..max` random tanks (for Wave 1, from the
 *   post-opening pool) of types some live factory lists in `tanks` through such a factory instead of
 *   border entrances; if every capable factory stays busy or blocked longer than `fallbackSec`
 *   (default 5), that tank falls back to a border entrance, and
 *   if all factories are destroyed, remaining factory-assigned tanks are cancelled.
 *   Emits `encounters:wave` `{ index, label }` per wave and `encounters:cleared` each time the
 *   field becomes clear: every wave has spawned, every boss-sequence stage is dead and no enemy is
 *   left (again after a boss that came in later).
 * @property {() => Readonly<{ toSpawn: number, live: number, bossSpawned: boolean, bossAlive: boolean, bossStagesLeft: number }>} encounters.status
 *   One reused view. `bossSpawned`: the sector boss (or the first boss-sequence stage) came in.
 * @property {object} map
 * @property {() => Readonly<MapRules>} map.rules  The map's resolved rules, as the editor authors them.
 * @property {object} world
 * @property {(cell: Cell) => { x: number, z: number }} world.point  World position of a cell.
 * @property {(cells: Cell[], purpose: 'passable' | 'solid') => void} world.require  Load-time
 *   location check; a mismatch ends the attempt in the error state.
 * @property {(cell: Cell) => string | null} world.surface  Surface name of a cell in lower case
 *   (`'grass'`, `'bridge'`, `'swamp'`, `'deep_water'`, …).
 * @property {(cell: Cell, kind: 'swamp' | 'deep_water' | null) => void} world.setSurface  Changes a
 *   cell's surface for this attempt and draws the water overlay; `null` restores the map's.
 * @property {(point: { x: number, z: number }, purpose: 'dry') => { x: number, z: number } | null} world.nearest
 *   Centre of the nearest passable cell that is not deep water.
 * @property {(cell: Cell) => void} world.clear  Removes forest from a cell.
 * @property {(material: 'concrete') => void} world.reinforceBase  Rebuilds the base perimeter.
 * @property {object} player
 * @property {() => Readonly<PlayerPose>} player.pose  One live, reused read-only view.
 * @property {(amount: number) => void} player.damage  Hull damage (front).
 * @property {(point: { x: number, z: number }) => void} player.moveTo  Places the tank.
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
 *   `boss` only shows the HUD panel. The tank class determines combat abilities and EnemyHandle.boss.
 *   `type` is an enemy class key (`'BOSS_MAMMOTH'`, `'SCOUT'`, …).
 * @property {(fn: (enemy: EnemyHandle) => void) => void} enemies.each  Walks live enemies.
 * @property {() => void} enemies.spawnBoss  Brings in the map's sector boss (or its boss sequence)
 *   with the approach warning; its kill arrives as `enemy:killed` with `enemy.boss`.
 * @property {object} groups  Gate-and-packet enemy scheduler (contract style) at the map's gates.
 * @property {(spec: { intercepts: Cell[] }) => void} groups.setup  Cells that `'bridge_intercept'`
 *   and `'tow_hunt'` groups patrol between the objective and the pad.
 * @property {(id: string, spec: { units: string[], label: string, assignment?: GroupAssignment }) => void} groups.define
 *   Units are scaled by difficulty. Spawned units emit `enemy:spawned` `{ enemy, group }`.
 * @property {(id: string, options?: { near?: { x: number, z: number }, repeatable?: boolean }) => boolean} groups.queue
 *   Queues a group (gate nearest to `near`); once, unless `repeatable`. The first group `G0`
 *   enters without warning.
 * @property {(n: number) => void} groups.setLiveCap
 * @property {object} pad  Delivery pad / landing zone.
 * @property {(rect: CellRect, options?: { visible?: boolean }) => void} pad.set  Once per attempt;
 *   `visible` (default) draws it and shows it on the minimap.
 * @property {() => boolean} pad.playerOn
 * @property {object} cargo  Containers, hook, tow and cable, delivered on the pad.
 * @property {(spec: CargoSpec) => void} cargo.start  After `pad.set()`.
 * @property {() => void} cargo.reveal  Hidden cargo becomes visible and hookable.
 * @property {(amount: number) => void} cargo.strain  Adds cable strain (may snap the cable).
 * @property {() => Readonly<{ delivered: number, total: number, towing: boolean }>} cargo.status
 *   `total` is the deliveries the cargo needs (the real containers with decoys).
 * @property {(fn: (container: Readonly<ContainerView>) => void) => void} cargo.each  Walks the
 *   containers; the view is reused, copy what you keep.
 * @property {(id: string) => boolean} cargo.destroy  Loses a container for this attempt.
 * @property {() => string | null} cargo.revealReal  Reveals the unknown real container nearest the
 *   pad; returns its code.
 *   Emits `cargo:hooked` `{ id, code }`, `cargo:trap` `{ id, code }` (a decoy blew up on the hook),
 *   `cargo:revealed` `{ real, decoys }` (code lists, scan or recon drone),
 *   `cargo:delivered` `{ id, code, x, z, delivered, total }`, `cargo:snapped` `{}` and
 *   `cargo:extract` `{ delivered, total }` ([F] while standing still on the pad with enough
 *   deliveries). The service pays nothing: report objectives.
 * @property {object} controls
 * @property {(cell: Cell, options: { label: string, model?: 'beacon' | 'switch' }) => ControlHandle} controls.add
 *   An interaction point with a lamp and a minimap mark. [F] within 3.4 emits `control:use`
 *   `{ control }`. [F] goes to extraction first, then a control, then cargo; otherwise it emits
 *   `player:interact` `{}`.
 * @property {ShipCommands} ships  Attempt-scoped vessels and deck objects.
 * @property {{list: () => FactoryHandle[]}} factories  Placed production buildings.
 * @property {object} rail
 * @property {(spec: { routes: number[][][], branches?: number[][][] }) => void} rail.track  Replaces
 *   the map's track with route legs `[[row, col], …]`; junction i may divert onto branch i.
 * @property {() => TrainHandle} rail.train  The map's first train, on that track.
 * @property {object} fx
 * @property {(point: { x: number, z: number, y?: number }, color: number, count?: number) => void} fx.sparks
 * @property {(point: { x: number, z: number }) => void} fx.smoke
 * @property {(kind: 'snow') => void} fx.weather  Snowfall and thicker haze for the attempt.
 * @property {(cell: Cell) => void} fx.wreck  A scorched debris fan trailing from a cell.
 * @property {object} markers
 * @property {(kind: 'pod', point: { x: number, z: number }) => MarkerHandle} markers.add
 * @property {object} waves  Attack-edge waves (Survival style); the roster joins the unspawned rest.
 * @property {(spec: WaveSpec) => { hostiles: number }} waves.start  Scales the wave by difficulty and
 *   starts it: an opening batch of up to 3, then one per interval up to the live cap, the boss once
 *   at most 2 are left to spawn. Waits up to 4 s for the wave's models. Returns the scaled hostile
 *   count (boss included). Emits `wave:started` `{ number, hostiles }` and, once everything spawned, the boss
 *   came in and nobody is left, `wave:cleared` `{ number }`.
 * @property {(types: string[]) => boolean} waves.preload  Loads and warms tank models (a boss
 *   brings its escorts); true once ready.
 * @property {() => Readonly<{ number: number, toSpawn: number, live: number, bossAlive: boolean, starting: boolean }>} waves.status
 *   One reused view.
 * @property {object} input
 * @property {(name: 'call-wave') => void} input.enable  [N] and the HUD button emit
 *   `input:call-wave` `{}`.
 * @property {object} air
 * @property {() => void} air.raid  One helicopter raid now.
 * @property {(options?: { repairKits?: number, smoke?: number }) => void} air.drop  One supply crate
 *   (shells from the HQ tree).
 * @property {object} economy
 * @property {(amount: number) => number} economy.grant  Run credits for the run garage; never the
 *   career save. Returns the amount added.
 * @property {object} stats
 * @property {(stats: { wave: number, wavesCleared: number, timeSec: number, bossesDefeated: number }) => void} stats.set
 *   Run statistics progression records when the attempt ends (Survival records); kills come from
 *   the engine.
 * @property {object} hud
 * @property {(text: string, seconds?: number, params?: Record<string, string | number>) => void} hud.banner
 *   Standard status banner. `text` and string `params` are English source text (`N_()`),
 *   translated on display.
 * @property {(panel: Telemetry) => void} hud.telemetry
 * @property {(counter: { total: number }) => void} hud.hostiles  Total of the HUD hostile counter
 *   ("HOSTILES live/total") for scenarios that spawn their own enemies; maps with encounters count
 *   them by themselves. `total` is a non-negative integer.
 * @property {(panel: object) => void} hud.wavePanel  The Survival wave panel (`hud.survival`):
 *   wave, attackEdge, wavesCleared, phase, title, isBossWave, bossName, waveTimer, waveDuration,
 *   nextWaveCountdown, intermissionTimer, intermissionDuration, waveClearBonus, elapsedSec,
 *   bossesDefeated, totalWaveHostiles, waveRewardCredits and the nextWave* fields; titles are
 *   `N_()` text. The engine adds live hostile counts and the record summary.
 * @property {object} audio
 * @property {(name: SoundName, at?: { x: number, z: number }) => void} audio.play
 * @property {object} objectives
 * @property {(kind: string, id: string) => number} objectives.complete  Reports a fact once per
 *   attempt; returns the credits progression paid for it (0 on a repeat).
 *
 * Engine events: `train:destroyed` `{ id, faction, defeatOnLoss }` when a locomotive is destroyed;
 * `train:wrecked` `{ id, faction, requiredForVictory }` once every car of a train is gone;
 * `player:destroyed` `{}` before the engine ends the attempt as a defeat; `enemy:killed`
 * `{ enemy }` when an enemy is destroyed; `enemyBase:destroyed` `{ x, z }` when the enemy
 * stronghold falls; `base:destroyed` `{}` when the player's base is lost.
 * A victory `finish()` inside an `enemy:killed` or `enemyBase:destroyed` handler focuses that
 * kill (or the stronghold) and explodes it during the victory shot.
 */

/**
 * @typedef {object} MapRules
 * @property {'extermination' | 'stronghold_assault' | 'base_defense' | 'contract' | 'survival'} mode
 * @property {boolean} clearToWin  Destroying every enemy wins.
 * @property {boolean} baseToWin  Destroying the enemy stronghold wins (the map has one).
 * @property {boolean} bossOnClear  The sector boss (or boss sequence) must be defeated too.
 * @property {boolean} defeatOnBaseLoss  Losing the player's base loses the attempt.
 * @property {number} requiredTrains  Trains that must be wrecked to win.
 * @property {string} victoryBanner  `N_()` text.
 * @property {string} baseLostBanner  `N_()` text.
 * @property {string} name  The map's name (map text).
 */

/**
 * @typedef {object} FactoryHandle
 * @property {number} row
 * @property {number} col
 * @property {number} interval  Seconds between deployments.
 * @property {readonly string[]} tanks  Allowed tank types.
 * @property {boolean} alive
 * @property {boolean} busy  A tank is crossing the gate.
 * @property {(open: number, warning: boolean) => void} gate  Opening fraction and beacon state.
 * @property {(type: string) => EnemyHandle | null} deploy  Returns null when blocked.
 * @event factory:destroyed  Payload includes the anchor row and col.
 */

/**
 * @typedef {'NEUTRAL' | 'ALLY' | 'ENEMY'} ShipFaction
 * @typedef {'BARGE' | 'CORVETTE'} ShipKind
 * @typedef {'bow' | 'aft'} ShipPart
 * @typedef {Cell & {kind: ShipKind, id?: string, rotation?: number, faction?: ShipFaction}} ShipSpawn
 * @typedef {{id: string, kind: 'TANK' | 'TURRET' | 'CONTAINER' | 'BARREL' | 'BOXES' | 'WATER_TOWER',
 *   x: number, z: number, rotation?: number, faction?: ShipFaction,
 *   tankType?: 'standard' | 'armor' | 'hover' | 'scout'}} ShipCargo
 * @typedef {{hp: number, maxHp: number, enabled: boolean, yaw: number}} ShipTurretState
 * @typedef {{emp: number, stun: number, fire: number}} ShipEffects
 * @typedef {Cell & {id: string, kind: string, shipId: string | null, x: number | null, z: number | null,
 *   rotation: number, faction: ShipFaction, hp: number, maxHp: number, wreck: boolean, effects: ShipEffects}} ShipCargoState
 * @typedef {Cell & {id: string, kind: ShipKind, faction: ShipFaction, hp: number, maxHp: number, armor: number,
 *   boss: boolean, visible: boolean, speed: number, rotation: number, effects: ShipEffects,
 *   state: 'IDLE' | 'BLOCKED' | 'MOVING' | 'STOPPING' | 'SINKING', mode: 'ROUTE' | 'PATROL' | 'FOLLOW' | null,
 *   cargo: readonly ShipCargoState[], turrets: {bow?: ShipTurretState, aft?: ShipTurretState}}} ShipState
 *
 * @typedef {object} ShipCommands
 * @property {(id: string) => ShipState | null} get  Frozen snapshot. Coordinates refer to the center.
 * @property {(spec: ShipSpawn) => string | null} spawn
 * @property {(id: string, destination: Cell) => boolean} moveTo
 * @property {(id: string, points: Cell[]) => boolean} route
 * @property {(id: string, points: Cell[]) => boolean} patrol
 * @property {(id: string, leaderId: string) => boolean} follow
 * @property {(id: string, outside: Cell) => boolean} exit
 * @property {(id: string) => boolean} stop
 * @property {(id: string, faction: ShipFaction) => boolean} setFaction
 * @property {(id: string, visible: boolean) => boolean} setVisible  False restores detection.
 * @property {(id: string, enabled: boolean, name?: string) => boolean} setBoss
 * @property {(id: string, part: ShipPart, enabled: boolean) => boolean} setTurretEnabled
 * @property {(id: string, item: ShipCargo) => boolean} addCargo
 * @property {(id: string, cargoId: string, item: ShipCargo) => boolean} replaceCargo
 * @property {(id: string, cargoId: string) => boolean} removeCargo
 * @property {(id: string, cargoId: string, destination: Cell & {rotation?: number}) => boolean} unloadCargo
 * @property {(cargoId: string) => ShipCargoState | null} getCargo
 * @property {(cargoId: string, destination: Cell) => boolean} moveCargo  Unloaded vehicles only.
 * @property {(cargoId: string, options?: { patrolRoute?: Cell[] }) => EnemyHandle | null} releaseTank  Transfer a landed hostile tank to normal AI once the ramp is clear.
 * @property {(id: string, effect: 'emp' | 'stun' | 'fire' | 'repair' | 'damage', amount: number,
 *   partOrCargoId?: string) => boolean} applyEffect
 *
 * @typedef {{ row: number, col: number }} Cell
 * @typedef {{ x: number, z: number, label: string, danger?: boolean }} MapMark
 * @typedef {object} WaveSpec
 * @property {number} number  1-based wave number.
 * @property {string} [title]  `N_()` text.
 * @property {'north' | 'east' | 'south' | 'west'} edge  Map edge the wave enters from.
 * @property {string[]} roster  Enemy types before difficulty scaling.
 * @property {{ type: string, name?: string, title?: string } | null} [boss]
 * @property {number} spawnInterval  Seconds between spawns before difficulty scaling.
 * @property {number} liveCap  Live enemies at most, before difficulty scaling.
 * @typedef {{ rowMin: number, rowMax: number, colMin: number, colMax: number }} CellRect
 * @typedef {'bridge_intercept' | 'yard_patrol' | 'tow_hunt' | 'alarm_search'} GroupAssignment
 *   Routes: intercept cells, the cargo yards, the towed container then the pad side, a search
 *   around `near`.
 * @typedef {'alarm' | 'cargo-load' | 'cargo-deliver' | 'extract' | 'object-hit' | 'power-up' | 'jammer-pulse' | 'train-horn'} SoundName
 * @typedef {object} Telemetry  Contract panel and minimap.
 * @property {Array<[string, string] | string>} [lines]  `[label, value]` pairs (label in `N_()`) or
 *   preformatted text.
 * @property {MapMark[]} [marks]  Minimap marks (controls add their own).
 * @property {string | null} [action]  [F] prompt, `N_()` text.
 * @property {number | null} [bearing]  Minimap pulse direction in radians, or none.
 * @property {boolean} [cargoRows]  `false` hides the container list.
 * @typedef {object} ContainerView
 * @property {string} id
 * @property {string} code
 * @property {number} x
 * @property {number} z
 * @property {'available' | 'hooking' | 'towed' | 'delivered' | 'destroyed'} status
 * @typedef {object} PlayerPose
 * @property {number} x
 * @property {number} z
 * @property {number} hullAngle
 * @property {number} forwardSpeed
 * @property {boolean} moving  Moving or a drive key held.
 * @property {number} hp
 * @property {number} maxHp
 * @property {boolean} canCrossWater  The chassis crosses deep water.
 * @property {boolean} jammed  Inside an enemy jammer's radius.
 * @typedef {object} EnemyHandle  Live view of one enemy; reads are cheap, never cache values.
 * @property {boolean} alive
 * @property {number} x
 * @property {number} z
 * @property {number} hp
 * @property {number} maxHp
 * @property {boolean} boss
 * @property {boolean} enraged
 * @property {string | null} type
 * @property {boolean} jammer  Carries the ECM jammer module.
 * @property {(target: Cell | ControlHandle | null) => void} setGoal  Move to a cell or control;
 *   `null` returns control to the default AI.
 * @property {(armed: boolean) => void} setArmed  Hold or resume fire.
 * @property {(kind: 'harbor-master' | 'carrier') => void} mark  Role marker model, once.
 * @property {(on: boolean) => void} leaveTracks  Tread marks while it drives.
 * @typedef {object} ControlHandle
 * @property {number} x
 * @property {number} z
 * @property {number} row
 * @property {number} col
 * @property {string} label
 * @property {(look: { state?: 'idle' | 'active' | 'danger', heading?: number }) => void} setLook
 *   Lamp colour (and minimap danger); `heading` turns a switch arrow (radians).
 * @typedef {object} MarkerHandle
 * @property {(point: { x: number, z: number }, height?: number) => void} moveTo
 * @property {(visible: boolean) => void} show
 * @typedef {object} TrainHandle  Live view of the contract train.
 * @property {boolean} alive  Locomotive alive.
 * @property {number} x  Locomotive position.
 * @property {number} z
 * @property {number} hp  Locomotive hull.
 * @property {number} maxHp
 * @property {number} headDist  Distance along the track.
 * @property {number} length  Train length.
 * @property {number} trackLength
 * @property {number[]} junctions  Track distance of each junction.
 * @property {number} speed
 * @property {(choices: boolean[]) => void} setRoute  `choices[i]` takes branch i at junction i.
 * @property {(speed: number) => void} setSpeed
 * @property {(amount: number) => void} heal  Locomotive hull, up to its maximum.
 * @property {(sheltered: boolean) => void} setSheltered  In a tunnel: enemies cannot reach it.
 * @typedef {object} ZoneHandle
 * @property {string} id
 * @property {number} size  Cells tagged.
 * @property {(fraction: number) => void} showDamage  Cracked visuals, 0 (intact) to 1.
 * @property {() => void} destroy  Untags and destroys the cells.
 * @typedef {object} CargoSpec
 * @property {Array<Cell & { id?: string, realWeight?: number }>} containers  `realWeight` biases
 *   which ones are real when there are decoys.
 * @property {{ row: number, col: number, rotDeg?: number, offsetX?: number, offsetZ?: number }} [barge]  Barge placement.
 * @property {{ real: number }} [decoys]  That many containers are real, the rest booby-trapped
 *   decoys; enables scan [T] and recon-drone reveal.
 * @property {boolean} [hidden]  Invisible and unhookable until `cargo.reveal()`.
 * @property {number} [extractAfter]  Deliveries needed before extraction (default: all; none
 *   with decoys).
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

const CATEGORIES = ['campaign', 'survival', 'contract', 'workshop'];
const RULE_KEYS = new Set(['fieldRearm', 'noVictoryShot', 'airDropRepairKits']);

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
    need(Array.isArray(manifest.maps) && (manifest.maps.length > 0 || manifest.category === 'workshop') &&
      manifest.maps.every((m) => typeof m === 'string' && m), '`maps` must be a non-empty list of map IDs');
    need(manifest.entry === undefined || typeof manifest.entry === 'function', '`entry` must be a function returning import()');
    need(manifest.objective === undefined || typeof manifest.objective === 'string', '`objective` must be a string');
    need(manifest.reward === undefined || (Number.isFinite(manifest.reward?.credits) && manifest.reward.credits >= 0),
      '`reward.credits` must be a non-negative number');
    const amounts = (record) => record === undefined || (record !== null && typeof record === 'object' &&
      Object.values(record).every((v) => Number.isFinite(v) && v >= 0));
    need(amounts(manifest.reward?.medalMultiplier), '`reward.medalMultiplier` must map medals to non-negative numbers');
    need(amounts(manifest.reward?.objectives), '`reward.objectives` must map objective kinds to non-negative credits');
    const sectors = manifest.sectors;
    need(sectors === undefined || (sectors !== null && typeof sectors === 'object' && Object.entries(sectors).every(([mapId, data]) =>
      manifest.maps?.includes(mapId) && (data?.reward === undefined || (Number.isFinite(data.reward.credits) && data.reward.credits >= 0)))),
    '`sectors` must map listed map IDs to `{ reward: { credits } }`');
    const rules = manifest.rules;
    need(rules === undefined || (rules !== null && typeof rules === 'object' && Object.keys(rules).every((key) => RULE_KEYS.has(key))),
      `\`rules\` may only set ${[...RULE_KEYS].join(', ')}`);
    const enemies = manifest.assets?.enemies;
    need(enemies === undefined || (Array.isArray(enemies) && enemies.every((type) => typeof type === 'string' && type)),
      '`assets.enemies` must be a list of enemy types');
  }
  return problems;
}
