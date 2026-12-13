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
