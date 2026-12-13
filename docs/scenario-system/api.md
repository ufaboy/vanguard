# Vanguard · Scenario API reference

[Plan](plan.en.md) · [Phase 0 audit](phase-0-audit.md)

**Phase 1 surface, 13 December 2026.** Lifecycle, attempt-local events, simulation time, sequences, scopes and finishing an attempt. World queries, entities, behavior, zones, rules, camera, audio, HUD and result facts come later. Each one is added only after the user approves it (plan, section 4); [phase-0-audit.md](phase-0-audit.md#10-initial-api-inventory-capabilities-not-signatures) section 10 lists the candidates. The typedefs in `public/src/scenario-api/index.js` are the source of truth; this page explains them.

## Layout

| Path | Role | May import |
|---|---|---|
| `public/src/scenario-api/index.js` | Public API: `defineScenario`, `validateManifest`, `isCancellation`, typedefs | itself, `i18n/index.js` |
| `public/src/scenarios/registry.js` | Explicit list of manifests; `scenarioForMap(mapId)` | manifests |
| `public/src/scenarios/<campaign\|survival>/`, `scenarios/contracts/<id>/` | One scenario each: `manifest.js`, later `index.js` and private files | API, `i18n/index.js`, own directory, `scenarios/shared/` |
| `public/src/scenarios/shared/` | Shared modules, created when a second scenario needs a mechanic | API, `i18n/index.js`, `scenarios/shared/` |
| `public/src/game/scenario-runtime/` | Runtime (engine side): attempt lifecycle, events, clock, scopes | API |

`pnpm run lint` enforces these rules (`scripts/lint-rules.mjs`, rule 8), plus these:
- Scenario code, the API and the runtime use no timers or wall clocks (`setTimeout`, `setInterval`, `requestAnimationFrame`, `Date.now`, `performance.now`).
- Scenario code never touches the DOM or browser storage.
- Engine modules under `game/` never import `scenarios/`. The application looks manifests up and passes them in through the `resolveScenario` engine option.

## Manifest

```js
// scenarios/contracts/vltava-rail-escort/manifest.js
import { N_ } from '../../../i18n/index.js';

export default {
  id: 'contract-vltava-rail-escort', // stable; existing route and save IDs are kept
  category: 'contract',              // 'campaign' | 'survival' | 'contract'
  profile: 'contract',               // save slot and garage of the attempt
  title: N_('Vltava Rail Escort'),   // English source text; translate on display with t()
  maps: ['contract-vltava-rail-escort'],
  // entry: () => import('./index.js'), // add when the scenario moves to the runtime
};
```

- A manifest imports only the API and `i18n/index.js`, plus `import()` of its own entry.
- The registry validates every manifest when it loads and throws one error that lists all problems: missing or wrong fields, a duplicate ID, or a map claimed by two scenarios.
- **Without `entry`, the map keeps its legacy engine path.** With `entry`, the engine skips its legacy mode setup for that map, and the runtime runs the scenario instead: exactly one implementation per attempt.
- Optional fields planned for later phases: `description`, preview, difficulties, availability, assets, starting loadout and credits. Validation accepts `description` now; the others are added when a migrated scenario needs them.

## Gameplay module

```js
// scenarios/contracts/<id>/index.js
import { defineScenario } from '../../../scenario-api/index.js';

export default defineScenario({
  setup(ctx) {
    // Build the attempt. Play starts when setup returns or its promise resolves.
  },
  update(ctx, dt) {
    // Every simulation step. dt is simulation seconds: pause never counts, game speed applies.
  },
  dispose(ctx) {
    // Optional: release anything created outside the context.
  },
});
```

## Context

| Member | Meaning |
|---|---|
| `ctx.attempt` | Frozen `{ id, scenarioId, mapId, difficulty }`. A restart is a new attempt with a new `id`. |
| `ctx.state` | Mutable object owned by this attempt only. Keep attempt state here, never in module globals. |
| `ctx.events.on(type, fn)` | Subscribes for the life of the current scope; returns `off()`. |
| `ctx.events.once(type, fn)` | One call, then unsubscribed. |
| `ctx.events.emit(type, payload)` | Attempt-local custom event. Handlers run synchronously in subscription order; one added during a dispatch starts with the next emit. |
| `ctx.events.next(type, filter?)` | Promise of the next matching payload. |
| `ctx.time.now()` | Simulation seconds since play started. |
| `ctx.time.after(s, fn)` / `every(s, fn)` | Timers on simulation time; return `{ cancel() }`. `every` needs `s > 0` and fires at most once per step. |
| `ctx.time.wait(s)` | Promise resolved on the step that reaches the time. |
| `ctx.onUpdate(fn)` | Per-step callback `(ctx, dt)` for the life of the current scope; returns `off()`. |
| `ctx.run(async (ctx) => …)` | Starts a sequence. An error inside it ends the attempt in the error state; cancellation is silent. |
| `ctx.scope()` | Child context for a phase. `close()` removes its subscriptions, timers, waits, update callbacks and child scopes. |
| `ctx.finish({ outcome, banner?, reason? })` | Ends the attempt once (`'victory'` or `'defeat'`); later calls do nothing. `banner` and `reason` are English source text in `N_()`. |

**Timing rules**
- Timers due on the same step fire in due-time order, then in creation order.
- A timer created while timers are firing waits for the next step.
- Summed step times are compared with a 1e-6 s tolerance.

**Sequences**
- A promise continuation runs right after the frame, not inside the step. Phase 1 has no world commands. When they arrive, a command issued outside a step will be queued for the next step, so world changes always happen on active simulation steps.
- `isCancellation(error)` tells a cancelled wait from a failure, for code that catches errors itself.

## Lifecycle and errors

1. **Start.** On map load the engine ends any previous attempt. If the map's manifest has an `entry`, the runtime lazy-loads it, checks the default export with `defineScenario`, creates the attempt and runs `setup`. A newer start or an `end()` during loading or setup discards the older attempt, so its late results never reach the new match.
2. **Play.** The engine calls `runtime.step(dt)` only while the match is playing, so pause, the garage and ads freeze scenario time.
3. **Finish.** `ctx.finish(result)` closes the attempt's scope, stops its logic and hands the result to the engine. Victory uses the standard victory flow and banner. Defeat uses `triggerMissionDefeat(reason)`, the defeat flow extracted from the legacy contract code. Until Phase 2, settlement still runs through the legacy `settleMission`. Phase 2 moves it to central progression and fixes D1 and D2 there.
4. **Errors.** An exception in loading, setup, an update, an event handler, a timer or a sequence ends the attempt in the error state:
   - the runtime logs the scenario ID, phase and stack, and disposes the attempt;
   - the engine stops play without settling, so a failed attempt never writes progress;
   - the application shows "Mission aborted: scenario error." and returns to that mode's menu.
5. **Dispose.** Exit, restart, map change and engine disposal call `runtime.end()`. It closes the scope (subscriptions, timers, waits, phases) and calls the module's `dispose`.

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
