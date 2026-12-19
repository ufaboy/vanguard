# Vanguard · Scenario API reference

[Plan](plan.en.md) · [Phase 0 audit](phase-0-audit.md) · [Ship design](ships-plan.en.md)

**Complete as of Phase 7, 13 December 2026.** Campaign, Survival, every contract and every Workshop map run as scenarios on this API. The typedefs in `public/src/scenario-api/index.js` are the source of truth; this page explains them. A capability the API lacks is added only after the user approves it (plan, section 4); the change history at the end of this page records each approval. To write or change a scenario, follow the `scenario-authoring` skill (`.agents/skills/scenario-authoring/`).

## Layout

| Path | Role | May import |
|---|---|---|
| `public/src/scenario-api/index.js` | Public API: `defineScenario`, `validateManifest`, `isCancellation`, typedefs | itself, `i18n/index.js` |
| `public/src/scenarios/registry.js` | Explicit list of manifests; `scenarioForMap(mapId)`, `scenarioForSector(sector)` | manifests |
| `public/src/scenarios/<campaign\|survival\|workshop>/`, `scenarios/contracts/<id>/` | One scenario each: `manifest.js`, `index.js` and private files | API, `i18n/index.js`, own directory, `scenarios/shared/` |
| `public/src/scenarios/shared/` | Shared modules (`skirmish.js`, `patrol.js`, `sabotage.js`) | API, `i18n/index.js`, `scenarios/shared/` |
| `public/src/game/scenario-runtime/` | Runtime: attempt lifecycle, events, clock, scopes, the `ctx` object | API |
| `public/src/game/engine/scenario-host.js` | Engine services behind `ctx` (zones, enemy handles, cargo, HUD, map rules) | engine |

`pnpm run lint` enforces the boundaries (`scripts/lint-rules.mjs`, rule 8):
- Imports follow the table above. Another scenario's private files are never imported; a mechanic two scenarios need moves to `scenarios/shared/`.
- Scenario code, the API and the runtime use no timers or wall clocks (`setTimeout`, `setInterval`, `requestAnimationFrame`, `Date.now`, `performance.now`).
- Scenario code never touches the DOM or browser storage.
- Engine modules under `game/` and `sim/` never import `scenarios/`; the application looks manifests up and passes them in (`resolveScenario` engine option).
- `game/engine/` and the runtime never name a scenario ID such as `'contract-italian-job'`: what a scenario needs goes in its manifest or through the API.
- Every `manifest.js` under `scenarios/` is listed in `scenarios/registry.js`.

## Manifest

```js
// scenarios/contracts/italian-job/manifest.js
import { N_ } from '../../../i18n/index.js';

export default {
  id: 'contract-italian-job',     // stable; route and save IDs
  category: 'contract',           // 'campaign' | 'survival' | 'contract' | 'workshop'
  profile: 'contract',            // save slot and garage of the attempt
  title: N_('The Italian Job'),   // English source text; translated on display
  objective: N_('Lure the Mammoth to the vault. Tow gold to the quay and extract with at least one crate.'),
  maps: ['contract-italian-job'],
  reward: { credits: 4000, medalMultiplier: { 2: 1.25, 3: 1.5 }, objectives: { cargo: 1500 } },
  assets: { enemies: ['SCOUT', 'STANDARD', 'ARMOR', 'HOVER', 'JAMMER', 'STRIKER', 'HOWITZER', 'BOSS_MAMMOTH'] },
  entry: () => import('./index.js'),
};
```

| Field | Meaning |
|---|---|
| `id`, `category`, `profile`, `title`, `maps` | Required. `maps` is empty only for the Workshop scenario, which runs every custom map. A map belongs to one scenario. |
| `entry` | The lazy gameplay module. Every built-in scenario has one. |
| `objective`, `description` | `N_()` text. The results screen shows the objective; maps in the contract mode also open with it. |
| `reward` | What progression pays: `credits` on victory, `medalMultiplier` per medal, `objectives` credits per reported fact kind. |
| `sectors` | Per-map data by map ID, e.g. Campaign's `{ 'campaign-01': { reward: { credits: 240 } } }`; a map's `reward` replaces the manifest's. |
| `rules` | Engine rules for the attempt: `fieldRearm: 'survival'`, `noVictoryShot`, `airDropRepairKits`. No other keys. |
| `assets.enemies` | Enemy types the scenario spawns itself; the loader preloads them with the map and lists them on the loading screen. Encounter enemies authored in the map are added automatically. |

- A manifest imports only the API and `i18n/index.js`, plus `import()` of its own entry.
- The registry validates every manifest when it loads and throws one error that lists every problem: missing or wrong fields, a duplicate ID, a map claimed twice, `sectors` for an unlisted map.
- With a registry, a map without a scenario fails to load. The showcase runs the engine without a registry and stages its own scene.

## Gameplay module

```js
// scenarios/contracts/<id>/index.js
import { defineScenario } from '../../../scenario-api/index.js';

export default defineScenario({
  setup(ctx) {
    // Build the attempt. Play starts when setup returns or its promise resolves.
  },
  update(ctx, dt) {
    // Optional: every simulation step. dt is simulation seconds: pause never counts.
  },
  dispose(ctx) {
    // Optional: release anything created outside the context.
  },
});
```

## Context

**Core** (every scenario)

| Member | Meaning |
|---|---|
| `ctx.attempt` | Frozen `{ id, scenarioId, mapId, difficulty }`. A restart is a new attempt with a new `id`. |
| `ctx.state` | Mutable object owned by this attempt only. Keep attempt state here, never in module globals. |
| `ctx.events.on / once / emit / next` | Attempt-local events; handlers run synchronously in subscription order. Engine events below arrive here too. |
| `ctx.time.now / after / every / wait` | Simulation time and timers. Timers due on one step fire in due-time order, then creation order; one created while timers fire waits for the next step. |
| `ctx.onUpdate(fn)` | Per-step callback `(ctx, dt)` for the life of the current scope. |
| `ctx.run(async (ctx) => …)` | A sequence. An error ends the attempt in the error state; cancellation is silent (`isCancellation(error)`). |
| `ctx.scope()` | Child context for a phase; `close()` removes everything it registered. |
| `ctx.random()` | A number in [0, 1) for this attempt. |
| `ctx.finish({ outcome, banner?, reason?, medal?, focus? })` | Ends the attempt once. A victory reported inside an `enemy:killed` or `enemyBase:destroyed` handler focuses that kill and explodes it in the victory shot. |

**World and actors**

| Area | Members | Used by |
|---|---|---|
| Map rules and encounters | `map.rules()`, `encounters.start()`, `encounters.status()`, `enemies.spawnBoss()` | `shared/skirmish.js`, Vltava |
| World | `world.point`, `require` (load-time location check), `surface`, `setSurface`, `nearest`, `clear`, `reinforceBase` | The Flood, Survival |
| Player | `player.pose()` (live view), `damage`, `moveTo` | most contracts |
| Zones | `zones.define(id, spec)` → handle with `showDamage`, `destroy`; events `zone:hit`, `zone:damaged` | The Italian Job |
| Enemies | `enemies.spawn(type, cell, { boss })` → `EnemyHandle` (`setGoal`, `setArmed`, `mark`, `leaveTracks`); `enemies.each` | The Italian Job, Black Box |
| Enemy groups | `groups.setup`, `define`, `queue`, `setLiveCap`: gate-and-packet scheduler | every cargo contract |
| Waves | `waves.start(spec)`, `preload`, `status`; events `wave:started`, `wave:cleared` | Survival |
| Cargo and pad | `pad.set`, `playerOn`; `cargo.start`, `reveal`, `strain`, `status`, `each`, `destroy`, `revealReal`; events `cargo:*` | Last Cargo, The Italian Job, The Flood |
| Controls and markers | `controls.add(cell, { label, model })` → handle (`setLook`), event `control:use`; `markers.add('pod', point)` | The Flood, Dead Man's Train, Black Box |
| Rail | `rail.track(spec)`, `rail.train()` → `TrainHandle` | Dead Man's Train |
| Ships | `ships.*` (section below) | map ships |
| Factories | `factories.list()` | Iron Factory placements |
| Air and economy | `air.raid`, `air.drop`; `economy.grant` (run credits); `stats.set` (run records) | Survival |

**Presentation and results**

| Area | Members |
|---|---|
| HUD | `hud.banner(text, seconds, params)`, `hud.telemetry(panel)` (contract panel and minimap marks), `hud.hostiles({ total })` (hostile counter total for scenarios that spawn their own enemies), `hud.wavePanel(panel)` (Survival) |
| Input | `input.enable('call-wave')` → event `input:call-wave` |
| Audio and effects | `audio.play(name, at)`; `fx.sparks`, `smoke`, `weather`, `wreck` |
| Facts | `objectives.complete(kind, id)` reports a fact once per attempt and returns what progression paid for it. Medals and the outcome go through `finish`. |

**Engine events**

| Event | Payload | When |
|---|---|---|
| `enemy:spawned` | `{ enemy, group }` | An enemy appears (`group`: its group ID or null). |
| `enemy:killed` | `{ enemy }` | An enemy dies, after its bounty. |
| `enemyBase:destroyed` | `{ x, z }` | The enemy stronghold falls. |
| `base:destroyed` | `{}` | The player's base is lost. |
| `player:destroyed` | `{}` | Before the engine ends the attempt as a defeat. |
| `player:interact` | `{}` | [F] on a map without cargo, away from controls. |
| `train:destroyed` | `{ id, faction, defeatOnLoss }` | A locomotive is destroyed. |
| `train:wrecked` | `{ id, faction, requiredForVictory }` | Every car of a train is gone (once). |
| `encounters:wave`, `encounters:cleared` | `{ index, label }`, `{}` | A map encounter wave starts; the field becomes clear (re-fires after hostiles return). |
| `ship:*` | `{ id, kind, … }` | See Ships. |

## Factories

The editor saves each plant in `terrain.structure` as
`["iron_factory", row, col, rotation, intervalSeconds, tankTypes]`. The anchor is the NW cell.
The default 3×5 footprint faces south. Rotations 90, 180 and 270 face east, north and west.
Keep the first cell beyond the center of the gate free. Intervals are integers from 1 to 3600.
Select one or more distinct regular tank types using lowercase catalog IDs.

`ctx.factories.list()` returns scoped handles with `row`, `col`, `interval`, frozen `tanks`,
live `alive` and `busy` flags. `gate(fraction, warning)` sets the opening from 0 to 1 and the lights.
`deploy(type)` returns an EnemyHandle or null if the exit is blocked, the type is unavailable
or the handle is inactive. Deployment emits `enemy:spawned`. Destruction emits
`factory:destroyed` with the anchor `{row, col}`. The scenario owns timing and live limits.
Use `runFactories(ctx)` from `shared/factories.js` once in setup for independent timer-based
production (Workshop, contracts). Alternatively, `ctx.encounters.start({ factoryWaves: { min, max, fallbackSec } })`
routes `min..max` random tanks from each encounter wave through live factories, which Campaign uses.
Only tank types a live factory lists in `tanks` are routed, and only through such a factory; the
wave's spawn interval paces them, not the factory's `interval`. A tank whose factories are all
destroyed leaves from the border at once; one whose capable factories stay busy or blocked for
`fallbackSec` falls back to the border. When every factory is destroyed, queued factory tanks are cancelled.
A clear-all victory requires all plants and remaining enemies to be gone.

## Ships

Use `ctx.ships` in a live scenario or child scope. Editor entries use the **top-left cell** of the occupied rectangle. All scenario points use the **center** in fractional grid coordinates `{ row, col }`. Rotation is in degrees. Zero faces decreasing rows and +90 faces decreasing columns. A ship starts neutral, stationary and passive unless the scenario gives it orders. See [ship design](ships-plan.en.md) and [ShipCommands](../../public/src/scenario-api/index.js).

### Identity and movement

- `spawn({ kind, row, col, id?, rotation?, faction? })` returns the new ID or `null`. Use `BARGE` or `CORVETTE`. The entire footprint must fit in navigable water or start completely outside the map. Use `moveTo` to enter. Coordinates are bounded to four map widths from the origin.
- `get(id)` returns a frozen snapshot or `null`. It includes the center, heading, speed in cells per second, faction, visibility, boss flag, HP, armor, effects, cargo, turret states, motion mode and state. Read again for updates. IDs are case-sensitive and start with an ASCII letter or digit. The remaining characters may also include underscores and hyphens. Maximum length is 64. Legacy entries receive deterministic IDs such as `barge-1`.
- Commands below return a boolean indicating acceptance. Completion is asynchronous. Invalid orders leave the current route intact. Closing a scope or ending the attempt makes commands return `false` and reads and spawns return `null`. Restart restores map state. A ship ID remains reserved for the attempt after exit or sinking.
- `moveTo(id, point)` and `route(id, points)` end at the last point. `patrol(id, points)` repeats two or more distinct points. `stop(id)` cancels the order and brakes. Supply waypoints around islands and allow room for turns. These commands steer directly between points.
- Both ship types automatically back up when a target is less than 45 degrees off the stern. They brake before changing direction and keep backing until the target is beside or ahead of the hull. The reported rotation follows the bow and speed remains a non-negative magnitude.
- `follow(id, leaderId)` follows the leader's trail with a nominal 1.5-cell gap between hulls. Cycles are rejected. Loss of the leader cancels the order and brakes the follower. A corvette waits at a bridge even if its leader has passed under it. A pinned tank also blocks progress. A blocked ship keeps its order and retries automatically.
- `exit(id, outsidePoint)` steers toward a point outside the arena and continues until the entire hull clears the map. Departure removes the ship and its remaining cargo without a kill.

### Deck

`addCargo(id, item)` and `replaceCargo(id, cargoId, item)` take a complete item `{ id, kind, x, z, rotation?, faction?, tankType? }`. Cargo IDs must be unique among active items, including landed objects. The names `bow` and `aft` are reserved. Coordinates are fractional cells measured from the usable deck center. Positive X points to starboard, negative Z toward the bow. The deck measures approximately 2.42 × 6.78 cells. The cabin is outside it. The rotated item must fit without overlapping any other item or wreck.

| Category | Kinds |
| --- | --- |
| CARGO | `CONTAINER` |
| PROPS | `BOXES`, `BARREL` |
| VEHICLES | `TANK` with `tankType` of `standard` (default), `armor`, `scout` or `hover` |
| TURRETS | `TURRET` |
| STRUCTURES | `WATER_TOWER` |

- `getCargo(cargoId)` returns a frozen snapshot with world row and column, deck offsets, rotation, faction, HP, effects and wreck status. `shipId` and local offsets become `null` on unloading. Rotation then uses world degrees.
- `removeCargo(id, cargoId)` frees an attachment or wreck. A destroyed item's wreck otherwise holds its space until it fades. Power-ups are excluded.
- `unloadCargo(id, cargoId, { row, col, rotation? })` transfers a live attachment to a free, compatible footprint. The default preserves world orientation. Identity, faction, cooldown, effects and HP travel with the object. Invalid placement, replacement or unloading leaves the original item intact.
- `moveCargo(cargoId, point)` moves an unloaded tank directly toward a free destination. Send intermediate points around obstacles. Mounted vehicles remain fixed. Unless released, landed objects stay under scenario control and do not join encounter counts.
- `releaseTank(cargoId, { patrolRoute? } = {})` transfers a surviving hostile tank to normal enemy AI once it clears the ramp. Returns a live enemy handle, or null for invalid cargo, an unfinished landing, an invalid route or a repeated release. Route points snap to grid cells. The tank retains HP, orientation, cooldown and effects and counts as a reinforcement. Track its handle instead of issuing cargo orders.
- Contract towing continues to use `ctx.cargo`. Older decorative map props and initial turret poses are visual data. The editor places ships and edits IDs. The scenario supplies interactive cargo.

### Behavior, visibility and outcomes

- `setFaction(id, faction)` accepts `NEUTRAL`, `ALLY` or `ENEMY`. Attached items inherit changes unless given an explicit faction. Neutral units do not attack.
- `setTurretEnabled(id, 'bow' | 'aft', enabled)` overrides each corvette turret independently. Both start enabled and fire automatically once the ship has a non-neutral faction and a valid target. A destroyed turret cannot be reactivated. A marked attack already in flight still resolves.
- `setVisible(id, true)` reveals the entire vessel. Pass `false` to restore normal detection. A ship has one radar silhouette including its cargo.
- `setBoss(id, enabled, name?)` only controls the HUD panel and its display name. The panel shows a visible corvette's hull and turret HP, combat phase and APS charges. A filled circle means enabled, an open circle means disabled and a cross means destroyed. Every corvette has APS and damage-based combat phases even when the panel is hidden. The scenario decides victory.
- `applyEffect(id, effect, amount, partOrCargoId?)` targets the hull by default. Use `emp`, `stun` or `fire` with a positive duration in seconds, `repair` with HP or `damage` with raw damage before armor. Ships ignore slow and knockback. Repairs cannot revive destroyed components.

Subscribe with `ctx.events.on(type, handler)`. Every payload includes `{ id, kind }`. Map ships are announced once after the synchronous part of `setup`, so register listeners before the first await. Runtime spawns emit immediately. Handlers only receive events while their scope and attempt are active.

| Event | Meaning |
| --- | --- |
| `ship:spawned` | The instance is available to read. |
| `ship:entered` | An incoming hull first crosses the boundary. |
| `ship:blocked`, `ship:unblocked` | The current order was obstructed or resumed. |
| `ship:arrived` | A finite route completed. |
| `ship:leaderLost` | The follower lost its leader. The payload also includes `leaderId`. |
| `ship:exited` | The whole ship left. Reads now return `null`. |
| `ship:destroyed`, `ship:sinking` | HP reached zero. Count destruction on the first event. The hull still occupies space. |
| `ship:sunk` | Submersion ended and the hull and attachments were removed. |

Example for a map with an open channel and two editor placements, with the corvette behind the barge.

```js
const { ships, events } = ctx;
ships.setFaction('barge-1', 'ENEMY');
ships.addCargo('barge-1', { id: 'escort', kind: 'TANK', x: 0, z: -1.5 });
ships.addCargo('barge-1', { id: 'crate', kind: 'CONTAINER', x: 0, z: 1.5, rotation: 90 });
ships.setFaction('corvette-1', 'ENEMY');
ships.setBoss('corvette-1', true);
events.on('ship:leaderLost', ({ id, leaderId }) => {
  if (id === 'corvette-1' && leaderId === 'barge-1') ships.moveTo(id, { row: 16, col: 18 });
});
ships.follow('corvette-1', 'barge-1');
ships.moveTo('barge-1', { row: 12, col: 18 });
```

## Lifecycle and errors

1. **Start.** On map load the engine ends any previous attempt and resolves the map's manifest (`resolveScenario(sector)`). The save profile comes from `manifest.profile`. The runtime lazy-loads `entry`, checks the default export with `defineScenario`, creates the attempt and runs `setup`. A newer start or an `end()` during loading or setup discards the older attempt, so its late results never reach the new match.
2. **Play.** The engine calls `runtime.step(dt)` only while the match is playing, so pause, the garage and ads freeze scenario time.
3. **Finish.** `ctx.finish(result)` closes the attempt's scope and hands the result to the engine: the victory flow (cinematics, banner) or the defeat flow. Central progression (`sim/progression.js`, `settleScenarioAttempt`) settles the attempt once: reward, medal, reported facts, records, completion. Player death and exit to the menu settle as a defeat. Workshop attempts have no mission run and settle nothing.
4. **Errors.** An exception in loading, setup, an update, an event handler, a timer or a sequence ends the attempt in the error state:
   - the runtime logs the scenario ID, phase and stack, and disposes the attempt;
   - the engine stops play without settling, so a failed attempt never writes progress;
   - the application shows "Mission aborted: scenario error." and returns to that mode's menu.
5. **Dispose.** Exit, restart, map change and engine disposal call `runtime.end()`. It closes the scope (subscriptions, timers, waits, phases) and calls the module's `dispose`.

## Reference scenarios

Read the closest existing scenario before writing a new one. Each file opens with its rules.

| Scenario | Shows |
|---|---|
| `contracts/italian-job/` (the pilot) | Zones on map cells, enemy handles and goals, a boss with its own rules, groups, hidden cargo, objective facts, medals. The agent reference. |
| `contracts/vltava-rail-escort/` | The smallest scenario: map encounters, a train event, victory and defeat. |
| `contracts/last-cargo/` | Decoy cargo, a marked enemy with a drop, repeatable alarm groups. |
| `contracts/the-flood/` | Timed stages, live surface changes, controls, a late boss. |
| `contracts/black-box/` | Markers, jammers and a carrier race. |
| `contracts/dead-mans-train/` | Rail track, junction switches, train handle. |
| `survival/` | Waves, intermissions, call-wave input, air raids and drops, run credits, records. |
| `shared/skirmish.js` (Campaign, Workshop) | Map rules and encounters turned into the outcome; a shared module two scenarios use. |

## Change history

- Approved by the project owner: `ships.releaseTank` for campaign landings. Existing cargo stays under scenario control until explicitly released. Hostile tank losses on deck and during unloading receive normal kill credit, including survivors lost with the ship.

- 2026-12-14 — Approved Iron Factory placement, production handles and destruction event.
  Existing maps without factories return an empty list and keep their previous rules.
- 2026-12-14 — Approved `encounters.start({ factoryWaves: { min, max, fallbackSec } })` option
  for routing wave tanks through live factories (used by Campaign; existing callers unchanged).

Each section below is the approval record of one phase: the use case, what was approved and what changed while implementing it. The reference above is the current state; where they differ, the reference and the typedefs win.

## Phase 1 status

All eight built-in scenarios are registered (Campaign, Survival, six contracts) without `entry`, so every attempt still runs on its legacy path. Workshop maps have no manifest and keep the legacy custom-battle path. Vltava Rail Escort is the first to get an `entry`, in Phase 2.

## Phase 2 extensions (approved 13 December 2026, implemented)

**Use case:** run Vltava Rail Escort end to end on the runtime, as the plan's skeleton contract: start, encounter waves, allied train, victory and defeat, settlement, restart, exit. The goal is to prove the plumbing, so the extensions are coarse and wrap existing engine mechanics. Campaign and Workshop reuse them in Phase 6.

### A. Scenario API (public)

1. **`ctx.encounters.start()`**
   - Runs the map's authored encounter waves through the engine's existing encounter spawner (the waves, entrances and patrols from `enemies.encounters`).
   - Emits `'encounters:wave'` `{ index, label }` when a wave enters, and `'encounters:cleared'` once every wave has spawned and no enemy is alive.
   - Vltava's waves stay in the map JSON for now: they are authored in the map editor's format, which Workshop maps also use.
2. **`'train:destroyed'` event** `{ id, faction, defeatOnLoss }`, sent when a train's locomotive is destroyed. The scenario decides what losing a train means.
3. **`'player:destroyed'` event.** Player destruction stays a defeat in every mode: the engine ends the attempt as a defeat, and the event tells the scenario (for example, for its statistics).
4. **`ctx.finish({ outcome, banner?, reason?, medal? })`** gains optional `medal` (1-3). It is a fact; progression decides what it is worth.
5. **`ctx.hud.banner(text, seconds)`**: the standard status banner (English source text in `N_()`, translated on display).
6. **Manifest:** `reward: { credits }` (the completion payout, moved out of the map's `completionReward`) and `objective` (moved out of the map's `objective`).

### B. Engine and progression (not public API)

7. **The runtime owns the outcome.** On a runtime attempt, the legacy automatic victory (all enemies cleared), the train-loss defeat and the sector boss on clear are switched off, so only the scenario finishes the attempt. Player death still ends it as a defeat.
8. **Central progression** (`sim/progression.js`) settles runtime attempts once:
   - it commits battle credits and pays `reward.credits` on victory;
   - it records `completedMissions` and the best medal in the **career save** (fixes D1 for migrated contracts);
   - the mode save keeps its run credits.
   - `main.js` picks the career save by profile instead of `gameMode`, which fixes D2: Vltava's career stats, achievements and medals go to the career save.
   - Analytics event names and `mode` values stay the same.
9. **Facts.** The fact log reads the new path the same way it reads the legacy one. Without play baselines, the comparison is limited to the rules sheet, a scripted check of the flow, and short browser runs.

**Compatibility:** no save keys or fields change, except that completion of a migrated contract now also lands in the career save, which was intended. Other modes are untouched.

**Found while tracing: D4.** On legacy Vltava, losing the train set `GAME_OVER` without rolling back battle purchases or settling the attempt; settlement only happened later, on exit. Vltava now runs on the runtime, which settles on the spot. The legacy branch in `trains-controller.js` is unchanged for maps not yet migrated.

**As implemented**
- **Host services:** the runtime host (in `engineCore.js`) adds `startEncounters()` and `showBanner(text, seconds)`. `ScenarioRuntime.emit(type, payload)` delivers engine events to the live attempt only.
- **Engine flags:** a runtime attempt sets `scenarioOwnsOutcome` and `activeScenario` (in `sector-loader.js`). With the flag on:
  - the default enemy pool does not spawn;
  - the sector boss and the automatic victory are off;
  - the train-loss and base-loss defeats are off.
- **Encounter setup:** `enemySpawner.startSectorEncounters()` serves both the legacy path and `ctx.encounters.start()`, and runs once per attempt.
- **One defeat settlement:** `engine.settleMissionDefeat()` serves player death, abort and `triggerMissionDefeat`. On runtime attempts it goes through `sim/progression.js`.
- **Results screen:** the objective comes from the manifest (`scenarioForMap(mapId).objective`). Maps not yet migrated fall back to the map field.

## Phase 3 extensions (approved 13 December 2026, implemented)

**Use case:** port The Italian Job ("Vault") to the runtime as the pilot and API stress test, then keep it as the reference scenario for agents. Today its logic is spread across `ContractScenario` (the `vault` branch), `ContractDirector`, `sim/contract.js`, `projectiles.js`, `terrain-destruction.js`, `enemy-ai.js` and the contract HUD. Every capability below is something Vault does today; nothing is added in advance.

**Vault rules to keep (read from code):**
- The Mammoth spawns at cell (5, 30), unarmed, and patrols the ring (5,7) → (19,7) → (19,31) → (5,31).
- Alert (player within 24 world units, or boss damaged) arms the boss and drops its patrol goal. Health warnings show at 50 % and 25 %.
- The vault door is cells row 16, cols 18-20, and nothing can destroy it. It opens after 3 hits (2 per hit while the boss is enraged) from `BOSS_DUAL` fire or a Mammoth salvo landing near it. It also opens if the boss gets within 2.9 of the door.
- Player shells on the door show a hint banner and do nothing.
- Breach: the boss is armed, all enemy goals are cleared, G1 is queued and an alarm sounds. The cargo appears and becomes hookable.
- Before the breach, enemies stay on the outer boulevards (goal (6,7) or (6,31) by side) until they come within 18 of the player. Losing the boss before the breach fails ("Mammoth lost").
- Hooking a container queues G2; each delivery queues G(delivered + 2).
- **Correction to the rules sheet:** sharp turns while towing above speed 2 add 16 % of max HP as **cable strain**; they do not damage the hull.
- Live enemy cap: 4, then 5 after the breach, 6 while towing or after one delivery, 7 after two deliveries.
- Extraction: at least 1 delivery, standing still on the pad, then [F].
  - Medal 1 if not every container was delivered.
  - Otherwise medal 3 (gold) if the boss is alive and the bank is undamaged, else medal 2.
  - Bank wing: concrete and house cells in rows 9-16, cols 12-26.
- Pay: 1500 per delivery, paid at the moment of delivery and kept on defeat; 4000 on victory, × 1 / 1.25 / 1.5 for medal 1 / 2 / 3.

### A. Scenario API (public)

1. **World and player reads**
   - `ctx.world.point(cell)` returns the world `{ x, z }` of a cell.
   - `ctx.player.pose()` returns a read-only view: `x`, `z`, `hullAngle`, `forwardSpeed`, `moving`, `hp`, `maxHp`. It is one reused object, so reading it allocates nothing.
2. **Location validation:** `ctx.world.require(cells, purpose)` with `purpose` set to `'passable'` or `'solid'`. A failed check stops the attempt in the error state, so a map edit that blocks a spawn fails at load instead of breaking the match.
3. **Zones (cell tags in the live match):** replace `cell.vaultDoor` and `cell.bankWing`, so no scenario writes to grid cells.
   - **Create:** `ctx.zones.tag(id, { cells } | { rows, cols, kinds }, { indestructible })` returns a zone handle. `kinds` filters cells by object, for example `['concrete', 'house']`.
   - **Hit event:** `'zone:hit'` `{ zone, row, col, fromPlayer, weaponId, salvo }` fires when a shell hits a zone cell, or a missile blast lands within 2.5 of the zone's cells.
   - **Damage event:** `'zone:damaged'` `{ zone, row, col, fromPlayer }` fires the first time any zone cell takes damage or is destroyed.
   - **Handle commands:** `zone.showDamage(fraction)` (cracked visuals) and `zone.destroy()` (removes the indestructible flag and destroys the cells). Tags end with the attempt.
4. **Enemy handles:** `ctx.enemies.spawn(type, cell, { boss })` and the `'enemy:spawned'` `{ enemy, group }` event give a handle. The optional spawn flag `{ boss: true }` shows the tank's HUD panel. The class determines `enemy.boss`, APS, phases and reinforcements independently. Sector and wave boss entries request the panel automatically.
   - Live reads: `alive`, `x`, `z`, `hp`, `maxHp`, `boss`, `enraged`, `type`.
   - `ctx.enemies.each(fn)` walks live enemies without building arrays.
   - Handles are cached per enemy and never reach engine objects.
5. **Behavior control on a handle**
   - `enemy.setGoal(cell | null)` sends it to a cell; `null` hands it back to default AI. This replaces `contractGoal`.
   - `enemy.setArmed(bool)` makes it hold or resume fire.
   - Scenario changes end with the attempt.
   - The no-lead rule and shared physics stay in the engine.
6. **Enemy groups:** the gate-and-packet scheduler from `sim/contract.js`, now usable by any scenario.
   - `ctx.groups.define(id, { units, label })` sets a group's units, scaled by difficulty as today.
   - `ctx.groups.queue(id, { near })` queues a group once.
   - `ctx.groups.setLiveCap(n)` sets the live enemy cap.
   - Gates come from the map's `enemies.entrances`, and the gate warnings stay the same.
7. **Cargo:** the container, hook, tow, cable and delivery pad mechanics, as one engine service.
   - `ctx.cargo.start({ containers, pad, barge, intercepts, hidden, extractAfter })` starts it.
   - `ctx.cargo.reveal()` makes hidden cargo visible and hookable.
   - `ctx.cargo.strain(amount)` adds cable strain.
   - `ctx.cargo.status()` returns `{ delivered, total, towing }`.
   - Events: `'cargo:hooked'`, `'cargo:delivered'` `{ delivered, total }`, `'cargo:snapped'`, and `'cargo:extract'` `{ delivered, total }` when the player presses [F] standing still on the pad with enough deliveries.
   - The service pays nothing; payment comes from item 9.
8. **Finish and HUD**
   - `finish({ ..., focus })` points the victory camera at `focus`, `{ x, z }`.
   - `ctx.hud.banner(text, seconds, params)` gains `params` for `t(text, params)`.
   - `ctx.hud.telemetry({ lines, marks, action })` fills the contract panel: lines are `[label, value]` pairs with labels in `N_()`, marks are `{ x, z, label, danger }`.
   - `ctx.audio.play(name)` plays named sounds: `'alarm'`, `'cargo-load'`, `'extract'`, `'object-hit'`.
9. **Objective facts:** `ctx.objectives.complete(kind, id)`, for example `('cargo', 'cargo-2')`, reports a fact once per attempt. Progression pays for it at once, using the manifest.
10. **Manifest:** `reward: { credits, medalMultiplier, objectives }`, for example `{ credits: 4000, medalMultiplier: { 2: 1.25, 3: 1.5 }, objectives: { cargo: 1500 } }`. This removes the hardcoded `contract-italian-job` check from `sim/contract.js`.

### B. Engine and progression (not public API)

11. On a runtime attempt the legacy `ContractScenario` and `ContractDirector` do not run for that map. The cargo and group services run instead, driven by the scenario.
12. **Shared code reuse**
    - The `projectiles.js` and `terrain-destruction.js` checks for `vaultDoor`, `bankWing` and `kind === 'vault'` become generic zone checks.
    - The cargo and group services reuse the `sim/contract.js` functions unchanged, so Last Cargo, Flood, Rail and Black Box keep running on the legacy director with identical behavior. Phase 4 moves them onto these services one at a time.
13. **Progression**
    - It pays objective facts immediately into the mode save, deduplicated per attempt, and keeps them on defeat, as today.
    - On victory it pays `reward.credits × medalMultiplier[medal]`.
    - The settlement summary keeps the contract fields that the results screen, the share card and analytics read: `deliveredCount`, `cargoCreditsSecured`, `completionBonus` and `medal`.
14. **Map data:** Vault's `objective`, `completionReward` and `contract` block (containers, pad, barge, intercepts, waves) move into the scenario module with the same coordinates. The map keeps terrain, entrances and the player spawn.
15. **Shared behavior module:** `scenarios/shared/patrol.js` is the first shared behavior module, written only against the public API: a ring patrol that stops on alert and can be resumed.

**Compatibility:**
- No save keys or fields change. Payout amounts and timing stay the same: deliveries are paid on the spot, completion on victory.
- Other contracts stay on the legacy path.
- Analytics event names and `mode` values stay the same.

**Decision:** you chose "Approve all": the cargo and group mechanics stay engine services in Phase 3 (items 6-7). They are about 500 lines shared by four contracts, so moving them into scenario modules now would turn the pilot into a rewrite of all four contracts. The alternative is to move them now, as shared scenario modules built on finer API (spawn at gate, projectile events, per-step player modifiers).

**As implemented**
- **Host:** `game/engine/scenario-host.js` (`ScenarioHost`) is the runtime host and implements every service; `engine.scenarioHost` is reset on each sector load. Enemy and zone handles keep the engine objects in private fields.
- **Zones:** the host keeps a cell → zone map; no grid cell is written. `projectiles.js` and `terrain-destruction.js` ask `scenarioHost.isIndestructible(cell)`, `onShellHitCell`, `onMissileBlast` and `onCellDamaged`. Shell hits are reported on concrete cells (the only cell type the door uses); other cell types still take or ignore damage as before.
- **Groups and cargo** reuse `createContractState` (new options `groups`, `openingGroup`, `cargoHidden`) with `kind: 'runtime'`. `ContractDirector` branches on that kind: enemy spawns emit `enemy:spawned`, [F] goes to `scenarioHost.cargoInteract()`, deliveries emit `cargo:delivered` instead of paying, and the contract scene (pad, barge, containers, cable) is built by the shared `buildContractScene()`.
- **Limit:** `groups.define()` must come before `cargo.start()`, and groups need cargo started (they run on the contract scheduler and patrol the cargo intercepts). Contracts without containers (Rail, Black Box) need this lifted when they migrate in Phase 4.
- **Banner params:** string params are translated like the text itself, so a banner can be composed from existing keys (`'{name} · {boss}'` with `N_()` names) without new locale entries.
- **Victory banner:** the engine appends the medal (🥉 🥈 🥇) to the scenario's `banner`, as the legacy contracts did.
- **Removed legacy:** the `vault` branch of `ContractScenario`, `cell.vaultDoor` and `cell.bankWing`, the `kind === 'vault'` checks in projectiles, terrain, `sim/contract.js` and the director, and the hardcoded Italian Job medal multiplier in `settleContractMission`.

## Phase 4 extensions (approved 13 December 2026, implemented)

**Use case:** port Last Cargo, The Flood, Dead Man's Train and Black Box onto the runtime, one at a time, then retire `ContractScenario`, `contract-rail.js`, `contract-flood.js`, `contract-beacon.js` and the legacy branches of `ContractDirector` (plan, phase 4). Every capability below is something one of these contracts does today. Heavy visuals and physics (train, water overlay, snow, traps) stay engine services that the scenario switches on, as cargo and groups did in Phase 3; the rules move into the scenario modules.

**Port order:** Last Cargo (closest to the Phase 3 services), The Flood, Black Box, Dead Man's Train.

### A. Scenario API (public)

1. **Enemy groups without cargo** (lifts the Phase 3 limit; Rail and Black Box have no containers)
   - `ctx.groups.setup({ intercepts })` starts the scheduler with the map's gates and the intercept cells. `cargo.start()` no longer takes `intercepts`; Vault moves to `groups.setup`.
   - `ctx.groups.define(id, { units, label, assignment })` gains `assignment`: `'bridge_intercept'` (default), `'yard_patrol'`, `'tow_hunt'`, `'alarm_search'`. These are today's Last Cargo routes.
   - `ctx.groups.queue(id, { near, repeatable })` gains `repeatable`, for Last Cargo's alarm group.
2. **Delivery pad as its own service:** `ctx.pad.set(rect, { visible })` and `ctx.pad.playerOn()` (standing on it). Cargo uses the pad set here; the minimap shows it when `visible`. Black Box returns to a pad without any cargo; Rail has none.
3. **Cargo identity (Last Cargo)**
   - `cargo.start({ containers, decoys: { real: 3 } })`: containers carry `realWeight`; the engine picks the real ones per attempt as today. Without `decoys`, every container is real (Vault, Flood).
   - With decoys, the engine keeps scan [T], recon-drone reveal and the trap blast (damage, stun, effects) with today's tuning.
   - Events: `'cargo:trap'` `{ code }` when a decoy blows up, `'cargo:revealed'` `{ real, decoys }` code lists.
   - `cargo.revealReal()` reveals the unknown real container nearest the pad and returns its code (the manifest).
   - `cargo.extractAfter` stays for Vault and Flood; Last Cargo finishes on its third delivery from its own `cargo:delivered` handler.
4. **Cargo reads and losses (Flood):** `cargo.each(fn)` walks containers as reused views `{ id, code, x, z, status }`; `cargo.destroy(id)` loses one (drops it from the hook if hooking).
5. **Controls (Flood pumps and sluices, Rail switches)**
   - `ctx.controls.add(cell, { label, model: 'beacon' | 'switch' })` returns a handle: `x`, `z`, `label`, `setLook({ state: 'idle' | 'active' | 'danger', heading })`.
   - [F] order on any runtime attempt: extract on the pad (if allowed), then the nearest control within 3.4 → `'control:use'` `{ control }`, then cargo hook or unhook, then `'player:interact'` `{}` for everything else (Black Box's "Recover").
   - The engine draws a mark for each control on the minimap and telemetry; the scenario still writes the text lines.
6. **Enemy handle additions**
   - `enemy.setGoal(cell | control | null)`: a control handle counts as its cell.
   - `enemy.mark('harbor-master' | 'carrier')` attaches today's marker model; `enemy.leaveTracks(bool)` turns on Black Box tread marks.
   - `enemy.jammer` (has the ECM module) as a read.
   - `'enemy:killed'` `{ enemy }` event, for the harbour master's manifest and Black Box's carrier.
7. **Player commands:** `ctx.player.damage(amount)`, `ctx.player.moveTo(point)`, and `pose.canCrossWater` and `pose.jammed` (inside an enemy jammer radius) as reads. The Flood needs the first three; Black Box needs `jammed`.
8. **Live surface changes (Flood):** `ctx.world.setSurface(cell, 'swamp' | 'deep_water' | null)` changes a cell's surface for this attempt only (`null` restores the map's), and the engine draws the existing water overlay for it. `ctx.world.surface(cell)` and `ctx.world.nearest(point, 'dry')` read back. `ctx.world.clear(cell)` removes forest from a cell (Black Box debris).
9. **Rail (Dead Man's Train)**
   - `ctx.rail.track({ routes, branches })` replaces the map's track with switchable legs (today's `buildContractTrack`). The train itself stays in the map's `trains` list.
   - `ctx.rail.train()` returns a handle: reads `alive`, `x`, `z`, `hp`, `maxHp`, `headDist`, `length`, `trackLength`, `junctions`, `speed`; commands `setRoute(choices)`, `setSpeed(v)`, `heal(amount)`, `setSheltered(bool)` (tunnel: enemies ignore it).
10. **Effects and markers (Black Box, Rail, Flood)**
    - `ctx.fx.sparks(point, color, count)`, `ctx.fx.smoke(point)`.
    - `ctx.fx.weather('snow')` for the attempt.
    - `ctx.fx.wreck(cell)` places today's debris fan.
    - `ctx.markers.add('pod', point)` returns a handle with `moveTo(point, height)` and `show(bool)`.
11. **Sounds:** `ctx.audio.play` gains `'power-up'`, `'jammer-pulse'`, `'train-horn'`, `'cargo-deliver'`.
12. **HUD:** `hud.telemetry({ ..., bearing, cargoRows })`: `bearing` (radians or `null`) drives the minimap pulse; `cargoRows: false` hides the container list (Flood).
13. **Randomness:** `ctx.random()` returns a number in [0, 1) for this attempt. Black Box picks its crash site with it; it is `Math.random` for now, so a seeded replay can come later without touching scenarios.

### B. Engine and progression (not public API)

14. **Manifest rewards:** each of the four gets `reward: { credits: 4000, objectives: { cargo: 1500 } }`; Last Cargo adds `manifest: 500`. Payout amounts and timing stay the same.
15. **Map data:** each map's `objective`, `completionReward` and `contract` block (containers, pad, barge, intercepts, waves, controls, routes, branches, sites) move into its scenario with the same coordinates. Terrain, entrances, `trains` and the player spawn stay.
16. **Retired at the end:** `ContractScenario`, `contract-rail.js`, `contract-flood.js`, `contract-beacon.js` (track building moves into the rail service), the `kind` branches and harbour master branch in `ContractDirector`, `LAST_CARGO_GROUPS` (into the Last Cargo scenario), `kind` in `CONTRACTS_CATALOG`, and `settleContractMission`, `commitContractCargoDelivery` and `commitManifestBonus` once nothing calls them. `ContractDirector` shrinks to the cargo and group services behind `ScenarioHost`.

**Compatibility:** no save keys or fields change. Analytics names and `mode` values stay. Each contract keeps its rules sheet (audit section 7); any difference found while porting is reported, not silently fixed.

### As implemented

Items 1-16 are in place as proposed. Typedefs for every new member are in `scenario-api/index.js`. Notes on how the build differs from the proposal, or adds to it:
- **Group budget:** a repeatable group (Last Cargo's ALARM) adds its units to the HUD's total budget when it is queued, not in advance.
- **Default hook banner:** when a container is hooked the engine shows "{contract} · TOWING" first; a `cargo:hooked` handler may replace it with its own banner.
- **Objective banner:** Last Cargo shows its objective as the 7 s intro banner, like every runtime contract, instead of the mission header it used before.
- **`fx.weather('snow')`** also sets the fog density to 0.02. The sector loader now always uses 0.012 (it read `contract.sites` before).
- **`rail.track()`** replaces the map's tracks and respawns the map's first train on the new track; Vltava still takes its rails from the map.
- **Enemy type names:** `enemy.type` returns the canonical key (`SAPPER`, `ARMOR`, `STANDARD`, `HOWITZER`, `STRIKER`), never an alias (`MINE_LAYER`, `HEAVY`, …). Phase 3 returned the alias by mistake; The Italian Job did not depend on it.
- **Shared module:** `scenarios/shared/sabotage.js` (enemies channel at a control for 3 s) is used by The Flood and Dead Man's Train.
- **Engine-side `[F]` order:** extract → nearest control within 3.4 → cargo hook or release → `player:interact`.

## Phase 5 extensions (approved 13 December 2026, implemented)

**Use case:** move Survival ("Paris: Last Stand") onto the runtime. Today its rules live in `sim/survival.js` (wave catalog, rewards, records) and `SurvivalDirector` (schedule, payouts, raids, air drops), and about 15 engine files branch on `engine.survivalState`. As in Phases 3 and 4, the rules move into `scenarios/survival/index.js`; spawning, the boss entry, helicopters, air drops and the HUD panel stay engine services the scenario drives.

**Survival rules to keep (read from code, audit section 7):**
- Endless; the run ends only when the player tank is destroyed, or when the player ends it from the menu. The base is invulnerable. Stock Tier I tank, 1500 starting credits, Survival HQ tree (Supply Air Drop at max).
- Waves every 70 s. Edges rotate north → east → south → west. Wave 1 opens with 3 tanks; a new wave's roster is appended to the unspawned rest of the last one. Spawn interval `max(1.05, 2.25 − 0.065·wave)` (difficulty-scaled); live cap 30 (difficulty-scaled).
- A due wave waits while a boss is alive or more than 8 enemies are active, and up to a few seconds for its tank models.
- Presets for waves 1-13 and 15; bosses from wave 14 every 5 waves (Mammoth, Hydra, Cerberus, Supreme Dreadnought) with escorts (+3 per full boss cycle), the boss entering when at most 2 escorts are left to spawn; generated waves after 15 grow by 1.
- Wave cleared (all spawned, boss in, nobody left): pays `400 + 75·wave` (+600 boss wave), plus `500 + 75·wave` if the wave timer has not run out; intermission until the timer ends; 1 free air drop (2 after a boss wave, 1 repair kit each); after a boss wave the base perimeter turns to concrete. A wave that starts before the last one was cleared pays the last one's base reward and counts it cleared.
- [N] calls the next wave early during the intermission, or once the current wave has finished spawning.
- Helicopter raids at 360 s, then every 180 s; a due raid is skipped while a boss is alive or its wave unfinished, or when a boss wave starts within 10 s.
- Records: best wave, waves cleared, kills, time, bosses; totals; last run. Written on the career save when the run ends. Run credits never reach the career profile.

**Mismatch found:** the map's `objective` text promised "Survive 20:00 … extract or push into endless Overtime", and `parisVictories` and the `survivalVictory` achievement exist, but the code has no 20-minute victory. Decision: keep the code's behavior (endless) and rewrite the text (see "As implemented").

### A. Scenario API (public)

1. **`ctx.waves`**, a wave service (the attack-edge spawner behind the Survival panel):
   - `waves.start({ number, title, edge, roster, boss?: { type, name, title }, spawnInterval, liveCap })` appends the roster to the unspawned rest, opens with up to 3 tanks when nothing is left, brings the boss in when at most 2 escorts are left to spawn, and holds the start for up to the current model wait while the wave's models load. Emits `wave:started` `{ number }` and `wave:cleared` `{ number }` (everything spawned, the boss in, nobody left).
   - `waves.preload(types)` loads and warms tank models ahead of time (called during the intermission).
   - `waves.status()` → `{ number, toSpawn, live, bossAlive, starting }`, one reused view.
2. **`ctx.hud.wavePanel(panel)`**: the existing Survival panel (`hud.survival`) with the fields it shows today (wave, phase, timers, titles, next wave, boss names, reward and clear bonus, elapsed, cleared, bosses). Titles are `N_()` text.
3. **Call wave:** `ctx.input.enable('call-wave')` turns [N] on; each press emits `input:call-wave` `{}`.
4. **`ctx.air.raid()`** launches one helicopter raid now. **`ctx.air.drop({ repairKits, smoke })`** drops one supply crate; shells come from the HQ tree as today.
5. **`ctx.economy.grant(amount)`**: temporary match credits for the run garage (the run save's credits and the mission's credits earned). Never touches the career save. Survival wave payouts use it.
6. **`ctx.world.reinforceBase('concrete')`**: rebuilds the base perimeter in that material.
7. **`ctx.stats.set({ wave, wavesCleared, timeSec, bossesDefeated })`**: run statistics that progression reads however the attempt ends (death, menu exit). Kills come from the engine.
8. Enemy handles gain nothing new; boss kills arrive through `enemy:killed` (handle `.boss`).

### B. Engine and progression (not public API)

9. **Manifest `rules`** (read by the engine instead of `survivalState`): `baseInvulnerable`, `fieldRearm: 'survival'` (rearm caps and intervals in `player-controller.js`, APS rearm), `noVictoryShot` (the slow-motion victory shot prediction in `projectiles.js`), `airDropRepairKits`. The Survival map's `rules`, `objective`, `completionReward` and `enemies` blocks move into the manifest and scenario; terrain, `baseCell`, `baseDefense` and the player spawn stay in the map.
10. **Progression:** `settleScenarioAttempt` for `category: 'survival'` calls `recordSurvivalRun` on the career save with the reported stats and kills, once, on death or menu exit, and puts the record summary where the results screen and share card read it today. Battle purchases are rolled back as now.
11. **Retired at the end:** `SurvivalDirector`, `createSurvivalState` and the `survivalState` branches in `enemy-spawner.js`, `enemy-combat.js`, `engineCore.js`, `player-controller.js`, `terrain-destruction.js`, `hud-snapshot.js`, `projectiles.js`, `garage-ops.js`, `input-camera.js`, `air-support-controller.js` and `helicopter-controller.js`; the wave catalog moves from `sim/survival.js` into the scenario. `sim/survival.js` keeps the records code (`recordSurvivalRun`, `createDefaultSurvivalRecords`) and the Survival HQ tree.

**Compatibility:** save keys and fields stay (`battle_tank_survival_save`, `survivalRecords`); analytics `mode: 'survival'` stays; the HUD, results screen, share card, achievements and medals keep reading the same fields. Timing, payouts, wave contents and records are compared to the fact-log baseline (audit section 13).

### As implemented

- **Objective:** rewritten to match the code (user decision): "Hold central Paris against endless armored waves from every side. Rearm at the field garage and survive as long as you can." It lives in the manifest with translations in all 7 locales. `parisVictories` and the `survivalVictory` achievement stay as they are.
- **`ctx.waves.start(spec)`** returns `{ hostiles }` and scales the roster, spawn interval and live cap by difficulty itself, because scenarios may not import `game/difficulty.js` (lint rule 8). The opening batch is always `min(3, live cap, left to spawn)`, as in the legacy code, not only when the queue was empty. `wave:started` carries `{ number, hostiles }`: when the models are ready, it fires inside `start()`, before `start()` returns. Engine: `game/engine/wave-director.js` (`WaveDirector`, `engine.waveState`).
- **`ctx.hud.wavePanel(panel)`**: the engine adds `hostilesRemaining` and `recordSummary` (from the settlement) to make `hud.survival`. The panel stays after the run ends, so the results screen still shows it.
- **`ctx.input.enable('call-wave')`**: [N], the HUD button and the touch button all call `engine.callNextWave()`, which emits `input:call-wave` only while the attempt is playing.
- **Manifest `rules`:** only `fieldRearm`, `noVictoryShot` and `airDropRepairKits` (`validateManifest` rejects other keys). `baseInvulnerable` already comes from the Survival mode config (`MAP_MODES.SURVIVAL`), so the map's `rules` block was redundant. The engine reads the rules as `engine.modeRules`.
- **Manifest `assets.enemies`** (enemy type keys) replaces the map's `enemies` block. The loader and the Survival page preload the wave 1 models from it.
- **Records:** `settleScenarioAttempt` takes `stats` (from `ctx.stats.set`) and `kills`. For a Survival run it calls `recordSurvivalRun` on the career save and puts the summary in `summary.survivalRecord`. Death and menu exit both settle through `settleMissionDefeat`.
- **Retired:** `SurvivalDirector`, `engine.survivalState`, `engine.callNextSurvivalWave`, the wave catalog, `buildSurvivalHudSnapshot` and the raid helpers in `sim/survival.js`. The Survival map lost `objective`, `rules`, `completionReward` and `enemies`. The temporary fact log reads the wave panel.

## Phase 6 extensions (approved 13 December 2026, implemented)

**Use case:** move Campaign (38 sectors) onto the runtime. Then run every Workshop map through a default scenario built from the same modules, and retire the engine's `customBattle` branches. Today Campaign has no scenario code: the engine decides victory in four places (`enemy-spawner.js`, `enemy-combat.js`, `terrain-destruction.js`, `trains-controller.js`) from `checkMapVictory`, and decides defeat in two (`player-controller.js`, `terrain-destruction.js`). The legacy `settleMission` settles the attempt.

**Campaign rules to keep (read from code):**
- Every sector runs the encounters authored in its map (`enemies.encounters`, entrances, patrol routes, boss sequence). The modes are extermination (18), stronghold assault (13) and base defense (7). The map's own `rules` override the mode defaults (for example, 14 extermination sectors lose on base loss).
- **Destroy all:** everything spawned and nobody left. If the map has `spawnSectorBossOnClear` (5 sectors), clearing the field brings the sector boss with its approach warning, and the boss must die too. On a boss sequence (sector 38), every stage must die.
- **Enemy base:** the stronghold is destroyed (plus the boss on a boss map: destroying the base then brings the boss), and no required enemy train is left (sector 18).
- **Defeat:** the player is destroyed, or the base is lost where `defeatOnBaseLoss` is set (the base-lost banner). Otherwise losing the base only shows the repair-bay banner.
- **Victory:** shows the mode banner, the boss banner or "{SECTOR} COMPLETE — ALL n HOSTILES ELIMINATED". The camera focuses the last kill or the destroyed stronghold, which explodes during the victory shot.
- **Pays** the map's `completionReward.credits` on victory only and writes career `completedMissions` (`hardMode` kept once earned). On victory, the career save also stores the HQ tree. Kill bounties, boss reserves and air drops are unchanged.
- **Workshop maps:** the same rules from the map. Stock tank, no saves, no settlement, no medals, no garage, no credit banners; the victory banner reads "Victory".

**Shared module:** `scenarios/shared/skirmish.js` turns a map's encounters and rules into the outcome above. Campaign is skirmish plus the Campaign objective and reward; the default Workshop scenario is skirmish alone.

### A. Scenario API (public)

1. **`ctx.map.rules()`**: the map's resolved rules, read-only: `{ mode, bossOnClear, defeatOnBaseLoss, hasEnemyBase, requiredTrains, victoryBanner, baseLostBanner, name }` (banners are `N_()` text). These rules come from the map the editor authors, like the encounters.
2. **`ctx.encounters.status()`** → `{ toSpawn, live, bossStagesLeft }`, one reused view. `encounters:cleared` keeps its meaning (everything spawned, every boss stage dead, nobody left).
3. **`ctx.enemies.spawnBoss()`**: brings in the map's sector boss with its approach warning (map boss, or the difficulty default). Its kill arrives through `enemy:killed` (handle `.boss`).
4. **Events:** `enemyBase:destroyed` `{ x, z }`; `base:destroyed` `{}` (the player's base); `train:wrecked` `{ id, faction, requiredForVictory }` when every car of a train is gone.
5. **Victory focus:** a `ctx.finish({ outcome: 'victory' })` called inside an `enemy:killed` or `enemyBase:destroyed` handler focuses that kill and explodes it during the victory shot. Without a handler, the kill explodes at once. This fixes a latent Phase 2 defect: on Vltava the last enemy's explosion and wreck are skipped and its model stays on the field.

### B. Engine and progression (not public API)

6. **Manifest `sectors`** (per-map scenario data): `{ [mapId]: { objective, reward } }`. The Campaign objective and `completionReward.credits` move out of the 38 map files into `scenarios/campaign/sectors.js` (objectives wrapped in `N_()`, the same English keys, so translations stay). Progression pays `sectors[mapId].reward ?? reward.credits`. The Campaign page reads the objective from the manifest.
7. **Profile `'workshop'`** and a registry default: `scenarioForMap()` returns the Workshop manifest for Editor and Workshop maps. Profile `'workshop'` means a stock tank, no saves, no settlement, no medals, no garage and no credit banners. The engine reads it from the active scenario instead of `options.customBattle`. The application keeps `state.customBattle` for its own navigation and results screen.
8. **Profile from the manifest:** the loader picks the save profile from `manifest.profile`, not from `gameMode` / `isContractMap`. The engine no longer falls back to Campaign.
9. **Kept as engine presentation:** the slow-motion victory-shot prediction (`projectiles.js`) still reads the map rules. Helicopter raids and air drops configured in a map stay engine services. Bounties, boss reserves and boss-kill banners are unchanged.
10. **Retired at the end:** the legacy victory and defeat triggers in the four engine files, `scenarioOwnsOutcome` (every attempt is a runtime attempt), legacy `settleMission`, the non-runtime encounter start, and the engine's `customBattle` branches.

**Map data that stays in the map** (the map editor authors it, and Workshop maps need it): `gameMode`, `rules`, `boss`, `bossSequence`, `enemies`, `enemyBase`, `trains`, `helicopterRaid`, `airDrop`, `baseCell`, `playerSpawnCell`, `name`, `subtitle`. Only `objective` and `completionReward` move.

**Compatibility:** sector IDs, routes, unlocks, `completedMissions`, HQ tree storage, analytics `mode` values (the map's `gameMode`, `'custom'` for Workshop) and the results screens stay the same. Verification: Campaign sectors of each mode (01, 02, 03, 15 with boss, 18 with train, 38 with boss sequence), a Workshop map, and re-checks of Survival and the contracts.

### As implemented

- **Objective not moved:** the map `objective` field was dead data (only 2 of 38 matched what the game shows). The Campaign catalog (`game/campaign.js`) keeps the real objectives and briefings for the game and the site. Both `objective` and `completionReward` were removed from the 38 maps, and `manifest.sectors` holds only `{ reward: { credits } }`. The Campaign manifest keeps the payout table inline, because manifests may import only the Scenario API and i18n.
- **`ctx.map.rules()`** → `{ mode, clearToWin, baseToWin, bossOnClear, defeatOnBaseLoss, requiredTrains, victoryBanner, baseLostBanner, name }`, frozen and cached for the attempt. `requiredTrains` counts the map's trains marked `requiredForVictory`; today no Campaign map has one.
- **`ctx.encounters.status()`** → `{ toSpawn, live, bossSpawned, bossAlive, bossStagesLeft }`. `encounters:cleared` fires each time the field becomes empty with nothing left to spawn and re-arms when hostiles return. A kamikaze that detonates leaves without a kill, so a one-shot event could have missed the last clear.
- **Victory focus:** the engine emits `enemy:killed` and `enemyBase:destroyed` inside `ScenarioHost.emitWithKillFocus`. When the handler finishes the attempt with a win, `finishScenarioAttempt` focuses that kill (`result.focus` still takes priority) and the cinematics explode it; otherwise the kill explodes at once. The kill is now reported after its bounty and analytics, so the last bounty is committed before settlement.
- **`train:wrecked`** fires once per train (`train.wreckReported`). `train:destroyed` (the locomotive) always fires. Defeat on loss is now the scenario's decision, through `defeatOnLoss` in the payload.
- **Banners:** the old fallback "{SECTOR} COMPLETE — ALL n HOSTILES ELIMINATED" was never translated and is gone. Every map mode defines its victory and base-lost banners (`game/mapRules.js`). Workshop wins show "Victory".
- **Registry:** `scenarioForSector(sector)` returns the Workshop manifest for `sector.isCustomMap` and `scenarioForMap(mapId)` otherwise. The engine calls it as `resolveScenario(sector)`. With a resolver, a map without a scenario throws at load; without one (the showcase), no scenario runs and the director stages the scene.
- **Workshop:** profile `'workshop'` sets `engine.workshopRun`. The run starts with a stock tank and 0 credits and has no mission run (so no settlement), no medals, no garage and no credit banners. `main.js` turns persistence off for Workshop battles (`persistence: !state.customBattle`), and `startMission` refuses a Workshop scenario while persistence is on. The engine has no `customBattle` option any more.
- **Profiles:** the loader takes the save profile from `manifest.profile`. Survival and contract runs still start from their own stock tank. The showcase keeps its current profile.
- **Retired:** legacy `settleMission` (and its hard-mode bonus constant) from `sim/garage.js`; `scenarioOwnsOutcome`; `checkMapVictory`/`checkMapDefeat` in the engine (the projectile victory-shot prediction still reads the map rules); `countRequiredActiveTrains`; the legacy encounter, `fixedSpawns` and `enemyPool` start in the loader, and the legacy boss/victory spawner block; `completionReward` in `levels.js` and the Workshop override in `app/custom-battle.js`.

## Phase 7 extensions (approved 13 December 2026, implemented)

**Use case:** cleanup. The contract HUD's "HOSTILES live/total" read its total from each contract map's `enemyPool`, a list no scenario used any more (they spawn their own groups). Removing that map data needed a way for a scenario to state its total.

### A. Scenario API (public)

1. **`ctx.hud.hostiles({ total })`**: the total of the HUD hostile counter, a non-negative integer. Maps with encounters, and Survival waves, count by themselves. The five cargo contracts report everything they spawn: their group rosters plus the Mammoth (The Italian Job, 13), the carrier (Black Box, 9) and Hydra (The Flood, 12); Dead Man's Train has 16 and Last Cargo 20 (four groups plus two alarm teams). The old map totals left the boss and carrier out, so The Italian Job opened at "13/12".

### B. Engine and cleanup (not public API)

2. **Preload from the manifest:** contract manifests declare `assets.enemies` (approved in Phase 5); the loader's contract-ID branches (Mammoth, Hydra, carrier) are gone. The loading screen's recon list reads the same field.
3. **Map data removed:** `enemyPool` from the five contract maps. `levels.js` keeps `enemyPool` only as the list of encounter enemies and no longer reads `fixedSpawns`; the queue-less spawn fallback is gone.
4. **Retired:** the temporary fact log (`game/engine/fact-log.js`, `?factlog=1`). `mode-directors.js` / `ContractDirector` is now `cargo-services.js` / `CargoServices` (`engine.cargoServices`), the services behind `ctx.cargo` and `ctx.groups`. The ship preload no longer checks for contract maps; maps declare their ships.
5. **Enforcement:** lint rule 8 also forbids scenario IDs in `game/engine/` and the runtime, imports of `scenarios/` from `sim/`, and manifests missing from the registry.
