# Campaign map integration

Notes for wiring a finished map (for example a draft made with the `create-map` skill) into a game mode. Moved here from the retired `vanguard-map-creator` skill; file paths may be stale (the engine now lives in `public/src/game/engine/`, catalogs in `components/` and `vehicles/`), so check the current code first.

This is a navigation guide to the current repository, not a promise that every API remains unchanged. Read implementations before patching them.

| Concern | Inspect |
| --- | --- |
| Mission intent, roster, availability and stable IDs | `public/src/game/campaign.js` |
| Authored map registry and examples | `public/maps/campaign/index.json`, neighboring mission JSON files |
| Native JSON fallback imports, normalization, active SECTORS | `public/src/game/levels.js` |
| Exact finite group accounting and recovery | `public/src/game/encounters.js` |
| Spawn clearance, initial units, live cap, actual victory/defeat | `public/src/game/engine.js` |
| Patrol routing and obstacle handling | `public/src/game/campaign-navigation.js` |
| Campaign buttons, labels, statuses | `public/src/views/campaign.js`, `public/src/main.js`, `public/src/menu.js` |
| Component-defined stats and canonical enemy IDs | `public/src/game/components.js`, `public/src/game/tanks.js` |
| Ground/dressing/FX and batch lifecycle | `urban-ground.js`, `models.js`, `fx.js`, `tile-batcher.js`, `dispose.js` under `public/src/game/` |
| Win and loss rules from the map (shared by Campaign and Workshop) | `public/src/scenarios/shared/skirmish.js` |
| Campaign payout per sector, scenario registry | `public/src/scenarios/campaign/manifest.js`, `public/src/scenarios/registry.js` |
| Completion saves and settlement | `public/src/sim/progression.js` (`settleScenarioAttempt`) |
| Existing behavioral tests | `tests/` |

Initial cells in authored encounter maps consume the first group's roster; do not add their counts again. Authored encounter maps define their roster only in `enemies.encounters` (the loader derives `enemyPool` from it for preloading). The game reads no `enemyPool` or `fixedSpawns` from map JSON: Survival and contract scenarios spawn their own enemies and declare them in their manifest's `assets.enemies`.

A new Campaign sector needs its payout in the `CREDITS` table of `scenarios/campaign/manifest.js` (the registry rejects a map no scenario lists) and its catalog entry in `game/campaign.js`. Maps carry no `objective` or `completionReward`. For contracts, follow the `scenario-authoring` skill.

The catalog's whole-mission budget includes bosses and escorts. Do not copy the default sector boss into ordinary missions. Conversely, do not route a planned boss map through a no-boss encounter-completion branch: implement and test the specific boss phase and reserved escorts when that mission is requested. Stronghold success may occur before all reserved enemies deploy.

Campaign opening is sequential, while inspection of planned mission briefings is allowed. Keep installed-but-locked distinct from not-yet-built. Saved mission IDs, not mutable array positions, define completion. A direct start/restart action must not bypass progression. Generalize totals, victory messages, and replay targets for the selected map.

Keep old sector files archived unless the user requests removal. Never use them as silent fallback content for a new mission. Update both runtime registry loading and built-in module fallback imports if the current architecture retains both.

Preserve the Vanilla JavaScript/native module/static-server stack and the current build scripts. Read AGENTS.md rather than restoring an old `server.js` workflow from memory. Do not change dependencies, tank models, global balance, or unrelated maps to complete ordinary map authoring.
