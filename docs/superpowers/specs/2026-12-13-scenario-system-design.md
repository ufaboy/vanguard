# Vanguard scenario system

Design for review · 13 December 2026 · No implementation or public API changes authorized

## Goal and approach

An agent should be able to add a contract by writing its directory, registering its manifest and updating locale dictionaries. The editor, engine and other scenarios remain unchanged when existing capabilities suffice. Campaign, Survival and each contract ultimately run through the same runtime.

Today game/engine/contract-scenario.js branches on mission kind for assignments, interactions and updates. Shared movement interprets contractGoal and enemy-combat.js recognizes a specific contract character. Moving update functions alone would leave dependencies in the engine. Paths here are relative to public/src.

| Decision | Trade-off |
| --- | --- |
| Compose native JavaScript modules | More freedom than configuration or inheritance. AI agents use ordinary imports without a DSL, visual editor or bundler. |
| Full modes through a strict public API | Mission hooks alone limit new rules. Direct engine access breaks isolation. New capabilities require approval. Third-party mods are outside scope. |
| Presets plus independent behavior components | Preserve reusable defaults while allowing partial and full replacement. |
| Events, scheduler, async sequences and simulation steps | Support reactive and linear logic together. Runtime owns timing and cancellation. |
| Independent maps and local entities | Authors maintain coordinates. No scenario metadata, overlay format or editor changes. |
| Standard HUD with widgets | Extend the shared layout without replacing it. |
| Explicit manifest registry | One central edit avoids file discovery and generation. Lazy imports keep scenario logic out of menus. |
| Central progression without checkpoints | Preserve permanent results without serializing arbitrary running JavaScript. |
| Migrate every mode incrementally | Temporary adapters keep the game playable. Fix verified defects during migration and separate design changes. |

## Ownership and mandatory approval

The application reads lightweight manifests with stable identity, localized metadata, preview, map selection, difficulty, availability references and a lazy entry point. Resolve unlocks centrally. Keep existing routes and IDs. Only load the selected implementation and required assets.

Each scenario owns objectives, phases, temporary economy, supported rule changes, player action permissions, camera requests and outcome facts. It may use shared templates, tasks, mechanics and behaviors or implement its own logic. Internal structure is optional. Shared modules cannot depend on scenarios. Never import another scenario's private files.

The runtime bridges the public context and engine services. Offer read-only queries, opaque handles and explicit commands. No mutable engine objects, internal imports, scene graph, global DOM or profile access. Preserve pure simulation in sim and integration in game. The target engine has no concrete mode imports or mode ID checks.

**Agent rule.** Check documented capabilities and public modules first. If insufficient, stop dependent work. Explain the use case, proposed general capability, affected layers and compatibility impact to the user. Wait for explicit approval before extending the public API. No private workaround, even temporarily. After approval, implement and document the extension and resume through the public surface. Submit the initial API inventory for approval too. Local events and compositions within approved capabilities need no extension.

## Attempt lifecycle

Load, initialize fresh state, start play, step, finish once and dispose. Failed setup, restart and exit must also release resources. Keep shared module state immutable. Optional nested scopes may own resources for a phase or sequence.

- Deliver world events as facts. Keep local events inside the attempt. Define command ordering and simultaneous result priority against existing behavior before each port.
- Drive timers, periodic work, async waits and updates with simulation time. No independent gameplay clocks. Pause freezes progress. Resume world-changing continuations on active simulation steps. Invalidate pending work and stale handles on disposal, including late promise resolutions.
- Remove owned subscriptions, temporary rules, tasks, widgets and asset references. Retain shared cache entries according to existing ownership rules.
- Separate definition, model, behavior, task and instance state. Support global defaults, local definitions from scratch for supported types and individual overrides. Never mutate catalogs. Preserve computeTankStats and existing component and model rules.
- Presets create isolated instances. Allow configuration, composition, temporary suspension, resumption and complete replacement. Give each action one owner. Cancel stale tasks when entities disappear. Preserve shared physical constraints and the no-lead invariant.
- Maps supply the physical world. Scenarios own spawn locations, routes, zones and triggers. Extract existing mission data without changing geometry. Validate locations on load. Dynamic edits affect only the live world.
- Widgets render from public data in designated containers with scoped styles. Allow supported visibility changes and actions. Gameplay runs without widgets. Preserve global navigation, pause, localization, desktop and landscape tablet layouts and both WebGL paths.

## Outcomes and saves

Scenarios report objective facts, medal, elapsed time, waves and outcome. Only central progression determines amounts, modifiers, records, achievements, unlocks and profile writes. No match restoration.

Preserve when progress is earned. In sim/contract.js, commitContractCargoDelivery and commitManifestBonus pay once during play. Defeat retains earned credits. Report those facts when earned, deduplicate per attempt and objective, and settle once without paying twice. Audit Survival wave rewards similarly.

## Migration gates

1. Inventory dependencies, current behavior, scenario/director.js, engine/mode-directors.js, map data, loading, UI and profile writes. Establish baselines and submit the initial API for approval.
2. Add approved runtime and registry alongside legacy modes. Document capabilities and check import boundaries early. Route each attempt through exactly one implementation.
3. Extract behavior components while preserving defaults. Verify independent instances, interruption and restoration.
4. Vault is the proposed pilot because its rules cross shared branches. Confirm pilot selection at planning. Exercise completion, failure, pause, restart, exit and switching modes. Verify no leftover rules, tasks, handlers or widgets.
5. Move remaining contracts individually. Remove old branches after their final consumers migrate.
6. Move Survival with wave timing, rewards and records intact. Move Campaign last, preserving sector IDs and unlocks.
7. Remove adapters and residual mode assumptions. Finish import enforcement, API documentation, agent guidance and a reference example based on the pilot.

Keep each stage playable. After code changes run the repository build, existing checks and representative baseline comparisons. Check save compatibility, loading and frame performance. Do not add tests without explicit permission.

## Defect policy

Fix clear technical errors in the migrated path. Record each separately with location, reproduction, expected behavior and evidence, actual behavior, correction and verification. Keep fixes distinguishable from mechanical moves. Preserve runtime tuning over stale docs. Ask before altering design, balance, objectives, payout policy or ambiguous behavior. A confirmed defect never waives API approval.

Audit candidate only: engine/contract-scenario.js calls updateBeacon without the time step consumed by engine/contract-beacon.js for particle movement. Verify impact before recording a fix.

Exact directory names, internal file splits, adapter mechanics and data structures are implementation choices. Public signatures and gameplay changes remain subject to review.
