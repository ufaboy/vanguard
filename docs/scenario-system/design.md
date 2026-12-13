# Vanguard scenario system

Design for review · 13 December 2026 · No implementation or public API changes authorized

Migration plan: [English](plan.en.md) · [Russian](plan.ru.md)

## Goal and approach

An agent should be able to add a contract by writing its directory, registering its manifest and updating locale dictionaries. The editor, engine and other scenarios remain unchanged when existing capabilities suffice. Campaign, Survival, Workshop maps and each contract ultimately run through the same runtime.

Today game/engine/contract-scenario.js branches on mission kind for assignments, interactions and updates. Shared movement interprets contractGoal and enemy-combat.js recognizes a specific contract character. About 17 engine files read contractState, survivalState, activeMissionRun or profileMode, for example rearm rules in player-controller.js and loading branches in sector-loader.js. Scenario data such as objectives, rules, rewards, enemies and contract waves lives in map JSON. Moving update functions alone would leave dependencies in the engine and the maps. Paths here are relative to public/src.

| Decision | Trade-off |
| --- | --- |
| Compose native JavaScript modules | More freedom than configuration or inheritance. AI agents use ordinary imports without a DSL, visual editor or bundler. |
| Full modes through a strict public API | Mission hooks alone limit new rules. Direct engine access breaks isolation. New capabilities require approval. Third-party mods are outside scope. |
| Presets plus independent behavior components | Preserve reusable defaults while allowing partial and full replacement. Extract them on demand, not in advance. |
| Events, scheduler, async sequences and simulation steps | Support reactive and linear logic together. Runtime owns timing, cancellation and error handling. |
| Maps hold only the physical world | Scenario data moves out of built-in map JSON. Authors maintain coordinates, validated on load. No overlay format or editor changes. |
| Default scenario for Workshop maps | Editor-authored waves and spawn stay in the map and feed one skirmish scenario built from Campaign modules. |
| Standard HUD with widgets | Extend the shared layout without replacing it. |
| Explicit manifest registry | One central edit avoids file discovery and generation. Lazy imports keep scenario logic out of menus. |
| Central progression without checkpoints | Preserve permanent results without serializing arbitrary running JavaScript. Progression is the only profile writer. |
| Migrate every mode incrementally | Temporary adapters keep the game playable. A skeleton contract proves the plumbing before the Vault pilot. Fix verified defects during migration and separate design changes. |

## Ownership and mandatory approval

The application reads lightweight manifests with stable identity, localized metadata, preview, map selection, difficulty, starting loadout and credits, availability references, asset metadata and a lazy entry point. Manifests import no three, DOM or engine modules and are validated on load. Resolve unlocks centrally. Keep existing routes and IDs. Only load the selected implementation and required assets, and include those assets in the loading-screen preload and shader warmup.

Each scenario owns objectives, phases, temporary economy, supported rule changes, player action permissions, camera requests and outcome facts. It may use shared templates, tasks, mechanics and behaviors or implement its own logic. Internal structure is optional. Shared modules cannot depend on scenarios. Never import another scenario's private files. When a second scenario needs a mechanic from one contract, move it into shared modules and switch both to the shared copy.

The runtime bridges the public context and engine services. Offer lazy read-only queries, opaque handles and explicit commands, without copying the world every step or allocating per-step garbage in hot paths. No mutable engine objects, internal imports, scene graph, global DOM or profile access. Describe public signatures with JSDoc. Preserve pure simulation in sim and integration in game. The target engine has no concrete mode imports or mode ID checks.

**Agent rule.** Check documented capabilities and public modules first. If insufficient, stop dependent work. Explain the use case, proposed general capability, affected layers and compatibility impact to the user. Wait for explicit approval before extending the public API. No private workaround, even temporarily. After approval, implement and document the extension and resume through the public surface. Submit the initial API inventory for approval too. Local events and compositions within approved capabilities need no extension.

## Attempt lifecycle

Load, initialize fresh state, start play, step, finish once and dispose. Failed setup, restart and exit must also release resources. Keep shared module state immutable. Optional nested scopes may own resources for a phase or sequence.

- Deliver world events as facts. Keep local events inside the attempt. Define command ordering and simultaneous result priority against existing behavior before each port.
- Drive timers, periodic work, async waits and updates with simulation time. Scenarios and new shared modules use no independent gameplay clocks. Legacy wall-clock gameplay timing in the engine is inventoried and moved to simulation time as its consumers migrate. Pause freezes progress. Resume world-changing continuations on active simulation steps. Invalidate pending work and stale handles on disposal, including late promise resolutions.
- An exception in setup, an update, a handler or a continuation ends the attempt in an error state: log the scenario, phase and stack, dispose, return to the menu with a localized message and write no progress.
- Remove owned subscriptions, temporary rules, tasks, widgets and asset references. Retain shared cache entries according to existing ownership rules.
- Separate definition, model, behavior, task and instance state. Support global defaults, local definitions from scratch for supported types and individual overrides. Never mutate catalogs. Preserve computeTankStats and existing component and model rules.
- Presets create isolated instances. Allow configuration, composition, temporary suspension, resumption and complete replacement. Give each action one owner. Cancel stale tasks when entities disappear. Preserve shared physical constraints and the no-lead invariant.
- Maps supply the physical world. Scenarios own spawn locations, routes, zones, triggers and interaction areas. Move existing scenario data out of map JSON without changing geometry, and remove the JSON fields only after the scenario reads its copy. Wrap moved map strings in N_() so the i18n key check still sees them. On load, validate that each location is inside the grid and its cell still fits its purpose. Dynamic edits, including zones and cell tags that replace direct cell flags, affect only the live world.
- Widgets render from public data in designated containers with scoped styles. Allow supported visibility changes and actions. Gameplay runs without widgets. Preserve global navigation, pause, localization, desktop and landscape tablet layouts and both WebGL paths.

## Outcomes and saves

Scenarios report objective facts, medal, elapsed time, waves and outcome. Only central progression determines amounts, modifiers, records, achievements, unlocks and profile writes. No match restoration.

The career save in localStorage holds permanent progress, including contract completion and best medal. Survival and contracts run on per-session saves in sessionStorage that start from a stock tank, mode starting credits and their own HQ tree. That run garage belongs to the temporary economy. Keep every storage key and field name. Today the engine and main.js both write the career save. Progression becomes the only writer.

Preserve when progress is earned. In sim/contract.js, commitContractCargoDelivery and commitManifestBonus pay once during play. Defeat retains earned credits. Report those facts when earned, deduplicate per attempt and objective, and settle once without paying twice. Audit Survival wave rewards similarly.

Results also reach analytics, the share card, the medals modal, achievements and the contract HUD. Keep analytics event names and mode values stable. The static site does not read the registry.

## Migration gates

1. Inventory dependencies, engine mode checks, scenario fields in map JSON, wall-clock timing, scenario/director.js, engine/mode-directors.js, loading, UI and profile writes. Establish baselines and submit the initial API for approval.
2. Add approved runtime and registry alongside legacy modes. Document capabilities and check import boundaries early. Route each attempt through exactly one implementation.
3. Run the simplest existing contract end to end through the new path as a skeleton. Exercise completion, failure, pause, restart, exit and switching modes. Verify no leftover rules, tasks, handlers or widgets.
4. Port Vault as the pilot and API stress test, because its rules cross shared branches. Extract behavior components as Vault needs them while preserving defaults. Verify independent instances, interruption and restoration.
5. Move remaining contracts individually. Remove old branches after their final consumers migrate.
6. Move Survival with wave timing, rewards and records intact. Move Campaign last, preserving sector IDs and unlocks. Then run Workshop maps through the default skirmish scenario and retire customBattle branches.
7. Remove adapters and residual mode assumptions. Finish import enforcement, API documentation, agent guidance and a reference example based on the pilot.

Keep each stage playable. After code changes run the repository build, existing checks and baseline comparisons. Check save compatibility, loading and frame performance. Do not add tests without explicit permission.

**Baselines.** Exact replay is impossible because gameplay uses Math.random and wall clocks. Compare facts: a rules sheet per mode read from code, a temporary dev-only log of scenario events and payouts on the legacy and new paths, throwaway comparisons of pure sim functions outside the repository, written save fields before and after a match, and average FPS and load time on both WebGL paths.

## Defect policy

Fix clear technical errors in the migrated path. Record each separately with location, reproduction, expected behavior and evidence, actual behavior, correction and verification. Keep fixes distinguishable from mechanical moves. Preserve runtime tuning over stale docs. Ask before altering design, balance, objectives, payout policy or ambiguous behavior. A confirmed defect never waives API approval.

Audit candidates only, verify before recording a fix:

- engine/contract-scenario.js calls updateBeacon without the time step consumed by engine/contract-beacon.js for particle movement.
- Contract completion may be written to the per-session contract save instead of the career save.

Exact directory names, internal file splits, adapter mechanics and data structures are implementation choices. Public signatures and gameplay changes remain subject to review.
