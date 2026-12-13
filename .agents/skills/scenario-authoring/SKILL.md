---
name: scenario-authoring
description: Write or change a BATTLE TANK (Vanguard) scenario on the Scenario API (public/src/scenarios/): a new contract, the rules, objectives, payouts or events of Campaign, Survival, a contract or the Workshop, a shared mechanic, or enemy behavior a scenario drives. Use when the user asks for a new contract or mission logic, to change a mode's rules, to reuse a mechanic across scenarios, or invokes /scenario-authoring.
---

# Scenario authoring

Every mode runs as a scenario: a lazy module that the engine runs through the public Scenario API. The engine never knows which scenario is running. Follow the repository's `AGENTS.md`; treat current code as the source of truth.

## Read first

1. `docs/scenario-system/api.md`: the reference (manifest fields, every `ctx` member, engine events, lifecycle) and the table of reference scenarios.
2. The typedefs in `public/src/scenario-api/index.js`: the exact signatures.
3. The closest existing scenario under `public/src/scenarios/`. Each `index.js` opens with its rules. `contracts/italian-job/` is the pilot and the fullest example; `contracts/vltava-rail-escort/` is the smallest.

## Layers: what you may touch

| You are changing | Files |
|---|---|
| A scenario | `scenarios/<campaign\|survival\|workshop>/` or `scenarios/contracts/<id>/`: `manifest.js`, `index.js`, private files |
| A mechanic two scenarios need | `scenarios/shared/<name>.js`, then switch both scenarios to it |
| The registry | `scenarios/registry.js`: one import and one `MANIFESTS` entry per manifest |
| Engine services, the API, the runtime | Only after the user approves an API extension (see "Missing capability") |

Lint rule 8 (`scripts/lint-rules.mjs`) enforces these boundaries:
- a scenario imports only the API, `i18n/index.js`, its own directory and `scenarios/shared/`;
- a manifest imports only the API and `i18n/index.js`, plus `import()` of its own entry;
- the registry lists every manifest;
- the engine never imports scenarios and never names a scenario ID.

Never import another scenario's private files: promote the mechanic to `scenarios/shared/` instead.

## New scenario (a contract)

1. **Directory:** `public/src/scenarios/contracts/<id>/`, where `<id>` is the slug of the map ID `contract-<id>`.
2. **Map:** `public/maps/contracts/<id>.json` holds the physical world (terrain, gates and entrances, player spawn, base, trains, ships) and `gameMode: "contract"`. It holds no objectives, rewards, enemy lists or scenario coordinates; those live in the scenario. Register the map in `public/src/game/levels.js` the way the other contract maps are.
3. **Manifest** (`manifest.js`):
   - required fields: `id`, `category: 'contract'`, `profile: 'contract'`, `title` and `objective` in `N_()`, `maps`, `entry: () => import('./index.js')`;
   - `reward`: `credits`, an optional `medalMultiplier`, and `objectives` credits per fact kind;
   - `assets.enemies`: every enemy type the scenario spawns itself, so the loader preloads them.
4. **Registry:** import the manifest in `scenarios/registry.js` and add it to `MANIFESTS`.
5. **Gameplay** (`index.js`): `export default defineScenario({ setup(ctx) { … }, update(ctx, dt) { … } })`.
   - Build everything in `setup`. Register event listeners before the first `await`.
   - Check required locations with `ctx.world.require(cells, 'passable')`, so a map edit fails loading instead of breaking the match.
   - If the scenario spawns its own enemies, report the hostile counter total with `ctx.hud.hostiles({ total })`.
   - End the attempt with `ctx.finish({ outcome, banner | reason, medal })`.
6. **Facts, not payments:** report achievements with `ctx.objectives.complete(kind, id)`. Central progression pays from the manifest's `reward`. A scenario never writes saves or credits; the only exception is `ctx.economy.grant` for the run garage.
7. **Application surfaces** (outside the scenario): the contracts menu, share-card and site catalogs list contracts by ID. Find every list with a search for an existing ID outside `scenarios/`, e.g. `rg "contract-black-box" public/src site`. Add the new contract to each one; the static site text goes in `i18n/pages/<locale>/*.mjs`.
8. **Translations:** every `N_()` string needs an entry in every extra locale (`es`, `pt-BR`, `de`, `fr`, `ja`, `ko`, `pl`) under `public/src/i18n/locales/<locale>/`: banners in `banners.js`, map and contract text in `maps.js`. `node scripts/i18n-keys.mjs <locale>` lists missing keys.

Campaign sectors run `shared/skirmish.js` from the map's own rules and encounters. A new Campaign sector needs:
- its payout in the `CREDITS` table of `scenarios/campaign/manifest.js`;
- its catalog entry in `public/src/game/campaign.js`;
- see also `docs/map-integration.md`.

Workshop maps all run `scenarios/workshop/`.

## Rules that keep a scenario correct

- **Time:** use simulation time only: `ctx.time.after`, `every`, `wait`, `ctx.onUpdate`. Never use timers or wall clocks. Pause, the garage and ads freeze scenario time.
- **State:** keep attempt state in `ctx.state` or in closures created inside `setup`, never in module globals. A restart is a new attempt.
- **Phases:** use `ctx.scope()` for a phase and `close()` it when the phase ends. Listeners, timers and update callbacks go with it.
- **Handles:** `ctx.player.pose()`, `EnemyHandle`, `TrainHandle` and `encounters.status()` are live, reused views. Read them when you need a value and never cache their fields.
- **Randomness:** `ctx.random()`.
- **World changes:** only through the API, e.g. `world.setSurface`, `world.clear`, `zones.define(...).destroy()`. Never write grid cells.
- **Text:**
  - English source strings in `N_()`; banner `params` that are text are `N_()` too.
  - Balance numbers (HP, damage, rewards, timers) are scenario constants; users tune them, so keep them named at the top of `index.js`.
- **Enemies never lead shots** (the no-lead rule in `sim/behavior/gunner.js`). A scenario steers enemies with:
  - `setGoal` (a cell, a control, or `null` to return them to their brain);
  - `setArmed`;
  - shared helpers such as `shared/patrol.js` and `shared/sabotage.js`.

## Behaviors and mechanics

- **Compose before you extend.** Combine `EnemyHandle` goals, `groups`, `zones`, `controls` and events inside the scenario.
- **Promote a mechanic** once a second scenario needs it:
  1. Move it to `scenarios/shared/`, generalize its parameters, and write it against the public API only.
  2. Switch the original scenario to the shared copy in the same change.
- **New engine behavior or capability:** a new behavior mode in `sim/behavior/`, a new engine service, event, manifest field or `ctx` member is an API extension. See below.

## Missing capability (mandatory approval)

If the API cannot express what the scenario needs:
1. Stop the dependent work. Do not add a workaround, a hidden helper or a direct engine access.
2. Explain to the user:
   - the use case;
   - the missing capability;
   - the proposed general extension (name, signature);
   - the affected layers (API typedef, `game/scenario-runtime/context.js`, `game/engine/scenario-host.js`, engine);
   - the compatibility impact.
3. Wait for explicit approval.
4. Implement it:
   - add the typedef in `scenario-api/index.js`, validation in `validateManifest` if it is a manifest field, the `ctx` member in `context.js` and the service in `scenario-host.js`;
   - add a row to the `api.md` reference and an approval record under "Change history".

## Verify

- `pnpm run build` (lint, including rule 8, and the site build).
- `node scripts/i18n-keys.mjs <locale>` for each extra locale.
- Run the map in the browser at `/public/battlefield?mission=<mapId>`. Check that:
  - the attempt starts without a console error;
  - victory, defeat, restart and exit work, and exit leaves no stale banners, widgets or timers;
  - the payout and medal are recorded once.

  To drive the match from DevTools, temporarily expose the engine in `public/src/main.js` and call `engine.update(dt)`. Remove that line before committing.
- Do not add tests unless the user asks. Never hardcode tunable balance numbers in assertions.
