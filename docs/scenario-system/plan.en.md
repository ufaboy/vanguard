# Vanguard · Scenario system and migration plan

[Russian version](plan.ru.md) · [Specification](design.md)

**13 December 2026 · Design for review.** This plan covers all modes. Implementation and the initial public API require separate approval.

## 1. Goal and success criterion

Campaign, Survival and each contract run as independent modules on a common platform. Scenarios define match rules, objectives and events. The engine executes general operations without knowing individual contracts. An AI agent can compose existing modules, replace selected parts or write custom logic from scratch.

**Success criterion.** When public capabilities and existing progression policy suffice, a new contract requires only its own directory, a registry entry and translations. The engine, map editor and other scenarios stay unchanged.

## 2. What needs to move

Paths below are relative to `public/src/`. These are audit starting points. Runtime behavior takes precedence over outdated documentation.

- `game/engine/contract-scenario.js` selects assignments, interactions and events by mission kind. Some logic already lives in `contract-beacon.js`, `contract-flood.js` and `contract-rail.js`.
- `game/engine/enemy-ai.js` interprets `contractGoal`, and `game/engine/enemy-combat.js` handles Harbor Master explicitly. These decisions belong in scenarios.
- Review `game/engine/mode-directors.js`, `game/scenario/director.js`, `sim/behavior/`, `sim/contract.js` and `sim/survival.js`. Identify reusable mechanics, separate events from payouts and preserve existing rules.
- Mode checks are spread across the engine, not only the contract files. About 17 files under `game/engine/` read `contractState`, `survivalState`, `activeMissionRun` or `profileMode`. Examples: `player-controller.js` rearm caps and intervals depend on Survival, `sector-loader.js` branches loading on `isContractMap` and `gameMode`, and `engineCore.js` settles each mode differently. Also check `projectiles.js`, `explosions.js`, `terrain-destruction.js`, `air-support-controller.js`, `helicopter-controller.js`, `input-camera.js`, `garage-ops.js` and `hud-snapshot.js`. Each check becomes a rule the scenario sets through the API or a mode setting in the manifest.
- Scenario data lives in map JSON today. Contract maps carry `objective`, `rules`, `completionReward`, `enemies`, `enemyPool`, `playerSpawnCell` and `contract` (`containers`, `deliveryPad`, `intercepts`, `waves`, `controls`). Campaign and Survival maps carry enemies and rewards too. Moving this data into scenarios is part of the migration (see section 8).
- Vault writes flags straight into grid cells (`cell.vaultDoor`, `cell.bankWing`) and hardcodes coordinates in code. The API needs zones or cell tags in the live match instead of cell mutation.
- `app/custom-battle.js` launches Workshop maps through a separate path with `customBattle` branches in the engine. It also needs a scenario (see section 8).

## 3. Layers and dependencies

- **Application** loads the registry, selects a mode and map, and owns navigation, system UI and the profile.
- **Scenario** controls objectives, phases, events, available actions, supported rule changes, camera requests, temporary economy and completion conditions.
- **Shared modules** provide behaviors, tasks, waves, escort, extraction and other mechanics. They are independent of concrete scenarios. Never import another contract’s private files.
- **Public Scenario API** exposes world queries, events and commands. **Scenario Runtime** connects the API to engine services and owns the match lifecycle.
- **Engine** owns simulation, physics, collisions, movement and rendering. Pure computation stays in `sim/` and integration in `game/`. The target engine never imports modes or branches on their IDs.

**Promoting a mechanic.** When a second scenario needs a mechanic that lives inside one contract, move it into shared modules, generalize it there and switch the original contract to the shared copy. Never import it from the first contract's directory.

Use vanilla JavaScript and native ES modules. Composition supports reuse without mandatory inheritance. A custom language, visual scripting editor, game bundler and third-party mod execution are outside scope.

## 4. Mandatory public API approval

Scenarios and shared modules use only public exports, read-only snapshots, object handles and commands. Direct access to `TankGameEngine`, controllers, mutable internals, the scene graph, global DOM and profile is prohibited.

1. Check documentation and shared modules. If capabilities fall short, pause the dependent work.
2. Explain the use case, missing capability, proposed general extension, affected layers and compatibility impact to the user.
3. **Wait for explicit user approval.** Temporary workarounds and hidden access through helpers are prohibited even for defect fixes.
4. After approval, implement and document the extension. Resume scenario work through the public interface.

Submit the initial capability inventory separately in Phase 0. Topics include world queries, entities, behavior, time, events, zones and cell tags, objectives, rules, camera, audio, HUD and results. Names and signatures remain open. Local events and composition within the approved API require no extension.

Describe public signatures with JSDoc `@typedef` and `@param` so agents can read them without TypeScript. Queries are lazy and return handles or small values. The runtime must not copy the world into a snapshot every step, and it must not allocate per-step garbage in hot paths.

## 5. Registry and scenario layout

Central `registry.js` explicitly lists lightweight `manifest.js` modules. Each manifest provides a stable ID, category, translatable title and description, preview, map selection, difficulties, availability references, asset metadata and a lazy entry point. The application checks eligibility through progression. Preserve existing routes and IDs.

Menus avoid loading contract behavior, models and gameplay code. Load the selected module through `import()` at launch. Manifests import no `three`, DOM or engine modules. Assets declared by the scenario join the existing loading-screen preload and shader warmup (`asset-preloader.js`, `prewarmScene`, `warmupTankShaders`), so the first seconds of play do not stall. Validate manifests and required fields at load with clear errors. The following layout is illustrative. Internal directories are optional.

```text
scenarios/
  registry.js
  campaign/
  survival/
  contracts/
    vault/
      manifest.js
      index.js
      config.js
      locations.js
      objectives.js
      rules.js
      events.js
      phases/
      sequences/
      behaviors/
      tasks/
      mechanics/
      entities/
      assets/
      ui/
```

## 6. Lifecycle, events and time

Load resources, create isolated attempt state, initialize the world, start play, step the simulation, finish once and dispose. Exit, restart and failed setup also require cleanup. Keep mutable attempt state out of module globals.

- **Events** report facts. Commands request changes. Custom events stay inside the attempt. Determine command ordering and simultaneous outcome priority before each port.
- **Scheduler** runs timers and recurring actions on simulation time.
- **Sequences** support serial and parallel actions through `async/await`. Resume world-changing continuations on active simulation steps.
- **Update** runs arbitrary logic each step using elapsed simulation time.

Pause freezes scenario progress and speed changes apply consistently. Scenarios and new shared modules never use `setTimeout`, `setInterval`, `requestAnimationFrame`, `Date.now()` or `performance.now()` for gameplay timing. The legacy engine still uses wall clocks in gameplay code (for example `enemy-spawner.js`, `air-support-controller.js`, `sim/survival.js`). Inventory them in Phase 0 and move each one to simulation time when its consumer migrates.

**Errors.** An exception in scenario setup, an update, an event handler or an async continuation ends the attempt in an error state. The runtime logs the scenario ID, phase and stack, disposes the attempt and returns the player to the menu with a localized message. It never leaves the match half-running and never writes progress from a failed attempt.

Phases and nested scopes are optional. Closing a scope removes its subscriptions, cancels tasks and waits, removes temporary rules and widgets, and releases resources. Late results from an old attempt cannot affect a new match. The shared cache retains resources still in use.

## 7. Behaviors, entities and resources

Separate definition, visual model, behavior, current task, instance state and scenario roles. One model can perform different tasks. Import presets and individual components independently. Components include perception, navigation, decision making, interaction and coordination.

Each instance gets isolated state. Support configuration, extension, partial and full replacement, temporary switching and restoration. Assign one owner per action. Define task completion, failure and cancellation. Cancel stale tasks when an entity disappears. Preserve shared physics constraints and the no-lead rule.

Global defaults, local definitions and instance overrides must leave source catalogs intact. A scenario may define a supported type from scratch and supply local models, textures, music and sounds. Preserve component rules, model authoring requirements and `computeTankStats`. New types or format extensions require approval.

## 8. Maps and interface

Maps describe the physical world. Scenarios own spawn coordinates, routes, zones, triggers and interaction areas. Dynamic changes through the API affect only the live match. Leave the map editor unchanged.

**Moving data out of map JSON.** Move objectives, rules, rewards, enemy lists and contract data from built-in maps into their scenarios without changing coordinates or geometry. Remove the moved fields from the JSON only after the scenario reads its own copy. Strings that `scripts/i18n-keys.mjs` currently collects from map JSON (names, subtitles, encounter and boss labels) must be wrapped in `N_()` in scenario modules, or the key check will flag them as missing or unused.

**Location validation.** At load, check that each required location is inside the grid and that its cell still fits its purpose: passable for spawns and routes, the expected surface or object for interaction areas. A map edit that puts a building on a spawn point must fail loading, not break the match silently.

**Workshop maps.** Maps from the editor keep the data the editor authors (`enemies.encounters` waves, player spawn). A default skirmish scenario, assembled from Campaign modules, runs every Workshop map from that data. The `customBattle` branches in the engine move into that scenario. Workshop-specific scenarios are out of scope for now.

Keep the standard HUD. Allow supported visibility switches and custom widgets in dedicated containers with scoped styles. The application owns system menus, pause, navigation and results. Gameplay runs without widgets. Preserve English source strings, every locale, desktop and landscape tablet layouts and both WebGL paths.

## 9. Progression and persistence

Scenarios report objectives completed, medal, time, waves, statistics and outcome. Central progression alone computes amounts, modifiers and unlocks, records achievements and high scores, and updates profiles. Temporary match economy stays isolated. There are no checkpoints or mid-match restores.

In `sim/contract.js`, `commitContractCargoDelivery` and `commitManifestBonus` pay during play. Defeat retains earned credits. Report facts immediately, deduplicate by attempt and objective, and settle once. Review Survival wave payouts the same way.

**Current saves.** The career save `battle_tank_player_save` (localStorage) holds permanent progress, including contract completion and best medal (`contractMedals`). Survival and contracts run on per-session saves `battle_tank_survival_save` and `battle_tank_contract_save` (sessionStorage). Each run starts from a stock tank with mode starting credits and its own HQ tree. That run garage is part of the temporary economy. The manifest declares the starting loadout and credits, and progression applies them. Keep all storage keys and field names. Today the career save has two writers: the engine marks completion and `main.js` writes the medal. Progression becomes the only writer. In Phase 0, check which save receives contract `completedMissions` while the contract save is active.

**Result consumers.** Besides progression, results reach `analyticsManager.js` (events with a `mode` parameter), `share-card.js`, `medals-modal.js`, achievements and `contract-hud.js` (reads `telemetry`). Keep analytics event names and `mode` values stable so history stays comparable. The static site (`site/`) does not read the registry. Its contracts and survival pages stay hand-written, and updating them is not required to add a contract.

## 10. Phased migration

### 0. Audit without gameplay changes

Trace dependencies from loading to profile writes, locate mode checks in the engine, inventory mechanics, scenario fields in map JSON and wall-clock timing, and record baselines (see section 11). Deliver a dependency map, risks and initial API inventory. Obtain approval before implementation.

### 1. Infrastructure

Introduce the approved context, runtime, registry, events and timing alongside legacy paths. Document the API and begin checking imports. Proceed when each attempt uses exactly one implementation and legacy modes remain playable.

### 2. Skeleton contract

Run the simplest existing contract end to end through the new path: registry, manifest, lazy loading, lifecycle, simulation time, results and settlement. Choose it in Phase 0 by the fewest engine dependencies. The goal is to prove the plumbing, not the API breadth. Exercise victory, defeat, pause, restart, exit and mode switching, and check for leftover handlers, tasks and widgets. Compare against its baseline.

### 3. Pilot contract and modular behavior

Port Vault as the stress test of the API, because its logic crosses shared systems. Extract behavior presets, components and tasks only as Vault needs them, not in advance. Verify unchanged defaults for other modes, independent instances, interruption and control restoration. Repeat the checks from Phase 2, then review API coverage and performance. Keep the pilot as an agent reference.

### 4. Remaining contracts

Port one contract at a time and compare outcomes to baseline. Remove legacy branches after their final consumers migrate. Retire the old shared contract controller at the end.

### 5. Survival

Move waves, scheduling, events, rules and temporary economy. Compare timing, difficulty progression, payouts, statistics and records.

### 6. Campaign

Migrate Campaign last. Preserve sector IDs, availability and existing profile progress. Verify that the engine no longer assumes Campaign as the default mode. Then build the default Workshop scenario from Campaign modules and retire the `customBattle` branches.

### 7. Cleanup and enforcement

Remove adapters and obsolete dependencies. Complete automated import checks, API reference and pilot documentation. Record the rules in `AGENTS.md` and project skills for authoring and modifying scenarios, behaviors and mechanics.

## 11. Verification and defect handling

Keep the game playable after each stage. After code changes run `pnpm run build`, use existing checks and compare representative runs, save compatibility, loading and performance against baseline. Add tests only on explicit request.

**Baseline method.** Exact replay is impossible today: gameplay code calls `Math.random` in about 126 places and also reads wall clocks. Compare facts, not frames:

1. **Rules on paper.** In Phase 0, write a short sheet per mode: objectives, win and loss conditions, timers and wave schedule, payouts with their triggers, medal thresholds, rule changes. Read it from code, not docs.
2. **Event log.** Add a temporary, dev-only log of scenario facts (simulation time, event, objective, payout) to the legacy path, and record a few runs per mode. The new path writes the same log. Compare order, set and amounts of events. Timing may differ within the spread of random rolls. Remove the legacy log when the mode migrates.
3. **Pure functions.** For `sim/` functions such as payouts and wave composition, compare old and new outputs on the same inputs with throwaway scripts outside the repository.
4. **Saves.** Before and after each stage, load an existing career save and session saves, finish a match and diff the written fields.
5. **Performance.** Record average FPS (`perfMonitor.js`) and load time on the same map and machine, on both WebGL paths.

Fix confirmed technical defects in the migrated path. Record location, reproduction steps, expected behavior and evidence, actual result, correction and verification separately for each defect. Keep corrections distinct from mechanical moves. Consult the user about design, balance, objective semantics, payout policy and ambiguous cases.

Audit example. In `game/engine/contract-scenario.js`, the call to `updateBeacon` omits the time step used for particle motion in `game/engine/contract-beacon.js`. Verify the impact before fixing it. This plan changes no game code.
