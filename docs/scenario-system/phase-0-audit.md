# Vanguard · Scenario system · Phase 0 audit

[Plan](plan.en.md) · [Specification](design.md)

**13 December 2026 · For review.** Phase 0 of the plan: an audit by code reading, with no game code changed. Paths are relative to `public/src/`. Implementation (Phase 1 onward) and the initial public API wait for approval.

Not done yet (needs play sessions or temporary dev-only code, see section 9): the event-log baseline, save diffs and FPS and load-time baselines.

## 1. Summary

- Mode logic is spread across **19 files in `game/engine/`** (the plan estimated about 17). `mode-directors.js` (60 hits), `engineCore.js` (36), `enemy-spawner.js` (22) and `sector-loader.js` (19) hold most of it.
- Six maps are launched from the Contracts board. Five are cargo contracts (`gameMode: 'contract'`). One, **Vltava Rail Escort**, is an "operation contract": `gameMode: 'extermination'` plus a `contractId`. It runs on campaign rules but in the contract profile.
- Four contracts (`vault`, `rail`, `flood`, `beacon`) branch on `state.kind` inside one `ContractScenario` class. Last Cargo runs on the generic `ContractDirector` flow in `sim/contract.js`.
- **The plan's save assumption is wrong:** contract completion never reaches the career save (section 6). It is a confirmed defect, found by code reading.
- **Skeleton contract: Vltava Rail Escort** (approved, section 8).

## 2. Dependency map: loading to profile write

```text
pages/contracts.js ── link ──▶ battlefield.html ▶ main.js
  main.js ─ new TankGameEngine(mount, onHud)
    engineCore.loadSector(i) ▶ sector-loader.js
      isContractMap / gameMode ─▶ setProfileMode('survival' | 'contract' | 'campaign')
                                   ▶ profile-save.js picks saveRepo + tank-config key
      activeMissionRun = { missionId, isContract, isSurvival, contractId, ... }
      survival: createSurvivalState()        ─▶ SurvivalDirector (mode-directors.js)
      contract: createContractState(layout)  ─▶ ContractDirector.setupScenario()
                                                ▶ ContractScenario (contract-scenario.js)
                                                  ▶ contract-{beacon,flood,rail}.js
    engineCore tick (dt from THREE.Clock) ─▶ player / enemies / projectiles / world
      ContractDirector.update(dt) ─ contractElapsed += dt ─▶ scenario.update ▶ stepContract ▶ scheduler
      enemy-spawner.update ─ survival wave timers
    victory: engineCore.triggerMissionVictory ─▶ settleMission (sim/garage.js)
                                                 ▶ settleContractMission (sim/contract.js)
             ─▶ playerSave.completedMissions[...] ─▶ saveRepo (mode save)
    defeat:  player-controller.js / terrain-destruction.js / ContractScenario.fail
             ─▶ settleMission(outcome: 'defeat') + recordSurvivalRun
    abort:   engineCore (≈1228-1267) settles, then setProfileMode('campaign')
  main.js onHud(status change) ─▶ career save: contractMedals, careerStats, achievements,
                                  live medals; analytics; share card; medals modal
```

Hooks from shared engine systems into contracts, all guarded by `engine.contractState`:

| Caller | Call | Purpose |
|---|---|---|
| `player-controller.js:642` | `contractDirector.movementModifiers()` | tow speed and turn penalty |
| `player-controller.js:1313` | `contractDirector.onPlayerDamaged` | cable strain |
| `projectiles.js:530, 1086` | `contractState.kind === 'vault'`, `scenario.hitDoor` | Mammoth salvo against the vault door |
| `projectiles.js:1363` | `tryProjectileHitContainer` | shells hit the towed container |
| `explosions.js:639` | `onEnemyBlast` | blast snaps the cable |
| `enemy-combat.js:914` | `onHarborMasterKilled` | manifest bonus |
| `enemy-ai.js:506, 932` | reads `e.contractGoal`; skips default logic in contracts | scenario-driven goals |
| `terrain-destruction.js:159, 379, 490` | `cell.vaultDoor`, `cell.bankWing` | indestructible door, bank-damage flag |
| `input-camera.js:145-155` | interact / scan keys, [N] for Survival | mode input |
| `hud-snapshot.js:156` | `buildContractHudSnapshot` | contract HUD and telemetry |

## 3. Mode checks in the engine

Each line becomes a scenario rule set through the API or a manifest setting (`R` = rule, `M` = manifest, `E` = event the scenario reacts to, `S` = settlement or progression).

| File | Check | Kind |
|---|---|---|
| `air-support-controller.js:337, 370, 930` | `profileMode` for availability; `customBattle` disables; Survival air-drop repair kits | R |
| `defense-turrets.js:273`, `enemy-combat.js:958`, `helicopter-controller.js:534`, `trains-controller.js:1074` | `customBattle` hides bounty banners | R (economy display) |
| `enemy-combat.js:986-991`, `helicopter-controller.js:529` | Survival boss count and score | E, S |
| `enemy-spawner.js:101-234, 462-477, 619, 757-809` | Survival attack edge, live cap, boss class and name, wave timer, early call, overlap guard; contracts skip the default spawner | R (waves module) |
| `engineCore.js:139-140, 334, 1180, 1358, 1387` | `customBattle`: no persistence, no medals, no garage, no credits | M |
| `engineCore.js:1194, 1228-1267, 1435, 2056-2090` | settlement and profile switch per mode | S |
| `engineCore.js:1312-1314` | when to reload a sector across modes | M |
| `engineCore.js:1696, 1823, 1825` | contract update, interact, scan | runtime |
| `garage-ops.js:500, 521` | garage profile, Survival restrictions | M |
| `hud-snapshot.js:156-280` | contract and Survival HUD fields, enemy counts, boss labels, `baseInvulnerable` | HUD API |
| `player-controller.js:980-1015` | Survival rearm caps and intervals; career credits only outside Survival and contracts | R, M |
| `player-controller.js:1358-1379`, `terrain-destruction.js:317-338` | defeat settlement duplicated in two places | S |
| `profile-save.js:17-165` | storage key, HQ tree and stock tank per mode | M (starting loadout) |
| `projectiles.js:310` | Survival projectile rule | R |
| `sector-loader.js:53, 926-1147, 1207` | loading branches by `gameMode`, `isContractMap`, `customBattle` | M + scenario setup |
| `terrain-destruction.js:259, 287` | Survival makes the base invulnerable | R |
| `enemy-ai.js:932` | no default AI decisions in `scriptedMode` or contracts | behavior API |

Outside `game/engine/`, mode branches also live in `game/levels.js` (`isContractMap`), `game/mapRules.js`, `main.js`, `app/routes.js` (`CONTRACT_IDS`), `sim/achievements.js`, `sim/garage.js`, `sim/hq-tree.js`, `sim/medals.js`, `sim/survival.js` and in `ui/` (`air-recon-hud.js`, `battle-events.js`, `battle-hud.js`, `battlefield-loader.js`, `share-card.js`, `status-modal.js`).

**Hardcoded contract IDs and coordinates in code:**

- `sim/contract.js:793` picks the Italian Job medal multiplier by `contractId`.
- `contract-scenario.js` holds Vault cells (`grid[16].slice(18,21)`, rows 9-16 × cols 12-26), the patrol ring, the boulevard goals `{6,7}/{6,31}`, the Black Box exit `{35,6}` and the control labels `P1/P2/S-A/S-B`.
- `contract-flood.js` spawns the Hydra at a fixed cell; `contract-beacon.js` holds its timings in code.

## 4. Scenario fields in map JSON

| Map | Fields that move to the scenario |
|---|---|
| 38 campaign maps (18 extermination, 13 stronghold_assault, 7 base_defense) | `objective`, `subtitle`, `gameMode`, `rules`, `completionReward`, `enemies`, `playerSpawnCell`, `baseCell` |
| `survival/paris-last-stand` | the same plus `baseDefense` |
| `contracts/last-cargo` | the same plus `enemyPool`, `contractId`, `contract` (7 containers, pad, barge, 5 intercepts) |
| `contracts/italian-job` | `contract` (4 containers, pad, barge, 3 intercepts, 5 waves) |
| `contracts/the-flood` | `contract` (5 containers, pad, 3 intercepts, 5 waves, 4 controls) |
| `contracts/dead-mans-train` | `contract` (pad, 3 intercepts, 6 waves, 4 routes, 3 branches, 3 controls) plus `trains` |
| `contracts/black-box` | `contract` (pad, 3 intercepts, 3 waves, 4 sites) |
| `contracts/vltava-rail-escort` | `contractId`, `difficulty`, `trains` (ally, `defeatOnLoss`), `enemies.encounters` |

All cargo contracts share the same `rules` and pay `completionReward.credits: 4000`; Vltava pays 250. Open question for section 8 of the plan: `trains` mixes geometry (track) with scenario roles (`faction`, `defeatOnLoss`, `requiredForVictory`), so it needs a split rule.

## 5. Wall-clock and timer use in gameplay

| Location | Use | Impact | Action |
|---|---|---|---|
| `sim/medals.js:562-663` | `Date.now()` windows (4 s breach-to-hit, 1.2 s salvo, 1.5 s pair) | **Gameplay:** medal awards depend on wall time and ignore pause and speed | move to simulation time with medals |
| `enemy-spawner.js:500` | `setTimeout` boss aftershock (shake + sound, 3 × 140 ms) | Cosmetic; runs during pause | move to scheduler |
| `air-support-controller.js:178-188` | `Date.now` + `setTimeout` waiting for the air-drop model | Loading, not gameplay | leave, or move to the preloader |
| `air-support-controller.js:733`, `helicopter-controller.js:384`, `sector-loader.js:1004`, `medals.js:514` | `Date.now()` in IDs | IDs only | keep, or use an attempt counter |
| `engineCore.js:2072`, `survival.js:488`, `achievements.js:329` | timestamps in saves | metadata | keep |
| `hud-snapshot.js:88` | `clock.elapsedTime` fallback to `performance.now()` | HUD animation | keep |
| `engineCore.js:539, 1527-1566` | prewarm timeout, frame loop, `clock.getDelta()` | the clock source itself | runtime owns it |

**Defect D3 (the plan's audit example, confirmed): Black Box snow never renders.** `contract-scenario.js` calls `updateBeacon(this)` without `dt`; `contract-beacon.js:86-87` adds `dt * 2.8` to particle positions, so every flake becomes `NaN` on the first step. Expected: drifting snow. Actual: no visible snow. Gameplay is unaffected, because beacon timing reads `contractElapsed`. Fix: pass `dt`. Not applied, since Phase 0 changes no code.

Correction to the plan: `sim/survival.js` uses the wall clock only for `recordedAt`; its wave timers already run on `dt`. The contract clock `contractElapsed` also runs on `dt`. `Math.random` appears in **205** places in `game/` and `sim/` outside `render/` (the plan says about 126).

## 6. Saves and results

**Which save gets contract `completedMissions`.** During a contract `engine.playerSave` is the contract session save (`battle_tank_contract_save`, sessionStorage). `engineCore.js:2067-2075` writes `completedMissions[missionId]` there, not into the career save. The Contracts page (`pages/contracts.js:14-37`) reads completion from the career save (`loadPlayerSave()`), so completion survives only through `contractMedals`, which `main.js:399-403` writes only when the settlement carries a medal.

**Defect D1: completion of Last Cargo and Vltava Rail Escort is never shown as done.**
- Reproduction (by code reading): win Last Cargo, reload the Contracts page.
- Expected: the card shows "✓ Completed".
- Actual: `completedMissions` lands in sessionStorage; Last Cargo sets no `contractMedal` (only the four `kind` contracts call `win(medal)`), so nothing reaches the career save.
- Evidence: `engineCore.js:2067`, `profile-save.js:163-172`, `main.js:399`, `pages/contracts.js:37`.
- Needs a play check before fixing. The fix (who writes completion) is the plan's "progression is the only writer", so it belongs to Phase 1 settlement.

**Defect D2: Vltava Rail Escort writes career data into the contract session save.** `main.js:336` decides between career and mode save by `snapshot.gameMode`. Vltava reports `'extermination'`, so `careerSave` resolves to `engine.playerSave`, which is the contract session save. Career stats, achievements and live medals from Vltava are lost when the session ends. Same evidence chain; needs a play check.

**Payouts during play.** `commitContractCargoDelivery` (+1500 per cargo) and `commitManifestBonus` (+500) add to `playerSave.credits` immediately and are deduplicated per attempt through `missionRun` flags. `settleContractMission` adds 4000 on victory (× 1/1/1.25/1.5 by medal for Italian Job only). Contracts pay no hard-mode bonus (`hardModeBonus = 0`, confirmed as intended; the comment that promised +25 % was corrected). Survival pays each wave on clear (`onWaveCleared`: `400 + 75·wave` (+600 on boss waves), plus a clear bonus `500 + 75·wave` if the wave timer has not run out).

**Defeat settlement is duplicated** in `player-controller.js:1358`, `terrain-destruction.js:317` and `ContractScenario.fail`. Each copy must keep running once; the runtime's "finish once" replaces all three.

## 7. Rules sheets (from code)

### Contracts, shared

- Defeat: player destroyed. Base loss never defeats. No victory on clearing enemies.
- Extraction: stand still on the delivery pad and press interact after `canExtract()`: at least 3 deliveries (Vault: 1).
- Medal: 1 if not all containers were delivered, otherwise 3 (gold) or 2 by the per-contract gold rule.
- Enemies come in event-triggered groups G0-G3 (Vault, Beacon) or timed groups: Rail every 36 s, Flood every 30 s.
- Enemies sent to a control channel for 3 s, then break it (Flood) or flip it (Rail) and set `sabotage`.

### Last Cargo

Recon and tow: 7 spots, 3 real, the rest booby-trapped decoys (35 % max-HP damage, 1.5 s stun, alarm up to 2 times). Scan every 20 s within 6 cells; the recon drone and the Harbor Master's manifest also reveal. Hook: hold still 2 s within 1.5 cells. Tow: speed × 0.7, turn × 0.75; 30 % max HP of damage within 5 s or an enemy blast snaps the cable. Deliver: hold 2 s on the barge. The third real container wins. Live cap 6, packets of up to 2 every 4 s, 6 s gate warning, 8 s pause after a delivery. Pays 1500 per cargo, 500 for the manifest, 4000 on victory.

### The Italian Job (vault)

The Mammoth patrols a 4-corner ring unarmed. Alert (player within 24 or boss damaged) arms it. Only its salvo or `BOSS_DUAL` fire opens the door (3 hits, 2 when enraged); it also opens if the boss reaches the door. The player's shells do not. Losing the boss before the breach fails ("Mammoth lost"). The breach queues G1; towing queues G2. Sharp turns while towing above speed 2 deal 16 % max HP. Live cap grows 4 → 7. Gold: boss alive and bank undamaged. Completion pay × medal multiplier.

### Dead Man's Train (rail)

Escort train; three switches (tunnel, depot, spur) lock as the train approaches. Tunnel: brake repair + 35 %, 45 s cooldown. Depot: +20 % loco HP, 35 s cooldown, speed × 0.68 in the yard. Spur leads to a crash and failure after 4 s. Brake repair 230 wins. Gold: HP ≥ 85 %, no sabotage, depot unused; silver: HP ≥ 50 % and no depot failure.

### The Flood (flood)

Water rises every 30 s, 5 stages; Hydra spawns at stage 5. Pumps start after 2 s near them and run 45 s; sluices last 45 s. Containers on deep water lose their seal over 20 s. Losing more than 2 fails. The player on deep water without water crossing is moved to the nearest dry cell and takes 3 damage. Gold: Hydra dead and no broken controls.

### Black Box (beacon)

Find the pod by pulses (every 7 s, 2 s while loading; the bearing wobbles under a jammer). G1 at 35 s. The carrier searches sites, heads for the pod after 75 s or a scout report, and loads it after 90 s (5 s). If it reaches the exit, the contract fails ("Carrier escaped"); killing it drops the pod. Securing the pod queues G2; return to the pad. Medal 1 if the carrier loaded it, gold if under 240 s and HP ≥ 75 % or no jammer alive.

### Vltava Rail Escort (operation)

Campaign extermination rules: clear all encounter waves; allied armored train, losing it defeats. 250 credits. No medal.

### Survival (Paris: Last Stand)

Endless; ends when the player dies. Base invulnerable. 1500 starting credits, stock tank, Survival HQ tree. Waves every 70 s, 15 s intermission, [N] calls early; the next timed wave waits while a boss lives or more than 8 enemies are active. Edges rotate clockwise. Bosses from wave 14 every 5 waves (Mammoth, Hydra, Inferno, Titan), +3 escorts per cycle; regular waves grow by 1 after wave 15. Field cap 30. Helicopter raids from 360 s every 180 s, skipped within 10 s of a boss wave. Air drops: 1 per wave, 2 per boss wave. Records are kept by `recordSurvivalRun`.

### Campaign

Rules per `gameMode` from `mapRules.js`: extermination (destroy all, Sector Commander on clear), stronghold_assault (destroy the enemy base), base_defense (player or base loss defeats). Pays `completionReward` and settles via `settleMission`; writes career `completedMissions` with `hardMode`.

## 8. Skeleton contract choice

**Vltava Rail Escort (approved).** It has no `kind`, no `ContractScenario` branch and no contract hooks in shared systems; its rules are data (`enemies.encounters`, `trains`). Porting it exercises registry, manifest, lazy load, contract profile, results and settlement, and it is the direct test for D1 and D2.

Cost: it needs the campaign "clear encounters" objective and the train role rules as early shared modules, before Campaign migrates. Alternative: **Black Box** (152 lines, no grid mutation), if you prefer a skeleton on the cargo path.

Vault for Phase 3 is confirmed as the right stress test: grid flags, projectile and terrain hooks, boss behavior override, towing, medal multiplier.

## 9. Mechanics inventory (candidates for shared modules)

| Mechanic | Lives in | Used by |
|---|---|---|
| Event-triggered group scheduler (gates, packets, live cap, warnings) | `sim/contract.js` | all cargo contracts |
| Containers: recon, decoys, hook, tow, cable strain, delivery pad | `sim/contract.js`, `ContractDirector` | Last Cargo, Vault, Flood |
| Channelled sabotage of control points | `ContractScenario.orders` | Flood, Rail |
| Toggle controls with cooldowns | `ContractScenario.interact` | Flood, Rail |
| Patrol ring, goal assignment (`contractGoal`) | `contract-scenario.js`, `enemy-ai.js:506` | Vault, Beacon, Flood, Rail |
| Rising water by surface layers | `contract-flood.js` | Flood |
| Track switching and train speed | `contract-rail.js` | Rail (Vltava uses `trains-controller.js` directly) |
| Directional pulse with jammer noise | `contract-beacon.js` | Beacon |
| Extract on pad and medal tiers | `ContractScenario.win` | 4 contracts |
| Wave spec, timers, intermission, early call, overlap guard | `sim/survival.js`, `enemy-spawner.js`, `SurvivalDirector` | Survival |
| Helicopter raids, air drops | `SurvivalDirector`, `air-support-controller.js` | Survival |
| Encounter waves and sector boss on clear | `enemy-spawner.js`, `mapRules.js` | Campaign, Vltava, Workshop |
| Staged actors (`actor` behavior mode) | `game/scenario/director.js` | showcase reel; basis for the behavior API |

## 10. Initial API inventory (capabilities, not signatures)

Each item names the legacy use that needs it.

1. **World queries:** grid to world and back, cell surface and object, passability, nearest cell matching a predicate (Flood, Beacon), player pose and speed, live enemies and trains by role.
2. **Entities:** spawn enemy or boss at a cell or gate with a role; mark roles (`isHarborMaster`); allied trains with roles; removal and liveness handles.
3. **Behavior:** set a goal (replaces `contractGoal`), patrol route, arm and disarm, hand back to default AI, suppress default decisions (`enemy-ai.js:932`).
4. **Time:** scenario clock (pausable), scheduler, sequences.
5. **Events:** player damaged, enemy killed (with role), blast at point, projectile hit cell or entity, cell destroyed, player interact and scan input, wave cleared, train lost.
6. **Zones and cell tags:** tag cells (vault door, bank wing) in the live match; indestructible tag; damage-to-tagged-zone event. Replaces `cell.vaultDoor` and `cell.bankWing`.
7. **World changes:** set cell surface (Flood), destroy cell (Vault door, Beacon forest), damage visuals, teleport player to a safe cell (Flood), train track and speed control (Rail).
8. **Objectives and results:** report objective facts and medal; win and fail with a reason; per-attempt fact deduplication.
9. **Rules:** movement modifiers (tow), base invulnerability, defeat on base loss, rearm caps, air support availability, bounty display, garage access, live enemy cap.
10. **Camera:** focus point for victory cinematics.
11. **Audio:** named sounds (alarm, cargo load, extract, horn).
12. **HUD:** status banner, telemetry lines, map marks and action prompt (today `state.telemetry` read by `contract-hud.js`), bearing indicator.
13. **Scenario visuals:** markers and lamps on the entity layer, particle FX (smoke, sparks, snow), model attachments (Harbor Master marker).
14. **Manifest settings:** profile (save slot), starting loadout and credits, HQ tree, persistence and medal tracking off (Workshop).

## 11. Risks

- **Hidden coupling through `engine` fields.** Scenarios write `engine.playerX`, train speed, grid cells and enemy fields directly. Each needs a command; the API surface may grow larger than planned.
- **Defeat and settlement run from three places.** Moving them to one owner can double-pay or skip settlement on edge cases (death during the victory cinematic, abort during defeat).
- **Medal timing on wall clock** changes when it moves to simulation time; medal rates may shift.
- **Randomness (205 call sites)** limits baselines to fact logs, as the plan states.
- **`trains` in map JSON** mixes geometry and roles; the split must keep the editor unchanged.
- **Hot-path cost:** contract hooks run per projectile and per blast; the event bus must not allocate per call.
- **D1 and D2** change what players see once fixed (contracts newly marked complete). That is a progression decision for you.

## 12. Decisions needed before Phase 1

1. ~~Approve the skeleton contract.~~ **Approved 13 December 2026: Vltava Rail Escort.**
2. ~~D1 and D2: fix now or in the migration?~~ **Decided 13 December 2026: fix within the migration**, when progression becomes the only writer of the career save (Phase 1 settlement, verified on Vltava in Phase 2).
3. ~~Contract hard-mode bonus?~~ **Decided 13 December 2026: no bonus.** The code (0) is correct; the comment on `settleContractMission` was corrected.
4. ~~Approve the temporary dev-only event log.~~ **Approved and added 13 December 2026** (section 13).
5. Review the capability inventory in section 10 as the starting point for the API proposal.

## 13. Baseline fact log (temporary)

`game/engine/fact-log.js`, called once per frame from the top of `TankGameEngine.update` in `engineCore.js`. Turn it on with `?factlog=1`; without the parameter it does nothing. It only reads engine state and changes no gameplay. It applies to all modes, so each mode keeps it until that mode migrates. Remove the module and its two lines in `engineCore.js` in Phase 7.

- **Clock:** simulation seconds since the attempt started. It advances only while playing (not paused, not in the garage, not during ads) and follows game speed.
- **Facts:** `start` (mission, mode), `credits` (change in `creditsEarnedThisMission`), `kills`, `group` (contract groups in trigger order), `contract` flag changes (`breached`, `loading`, `alert`, `secured`, `intercept`, `reported`, `stage`, `sabotage`, `depotFailure`, `usedDepot`, `bankDamaged`, `completed`, `failure`, `deliveredCount`), `survival` changes (`wave`, `phase`, `wavesCleared`, `bossesDefeated`), and `victory` or `defeat` with medal and settlement summary.
- **DevTools:** `__factLog.attempts`, `__factLog.dump()` (JSON), `__factLog.download()` (saves `factlog-<mission>.json`). Every fact is also printed as `[fact]` in the console.
- **Limits:** facts are sampled once per frame, so two payouts in one step merge into one `credits` fact, and kill bounties merge with wave rewards. Compare totals and order, not single amounts. A completion bonus paid at settlement shows only in the `victory` settlement, not as a `credits` fact.

Checked in the browser on 13 December 2026:
- **Vltava:** attempt start, and the clock advancing on simulation time.
- **The Flood:** G0 at 0 s, `sabotage` at 15 s, G1 and stage 1 at 30.01 s.
- **Survival:** wave 1 cleared at 2.85 s; the last step paid 1125 = 75 bounty + 475 wave reward + 575 clear bonus.

The `victory` and `defeat` facts were not reached in those runs.

**Recording baselines (next step, needs play):** per mode, play a few runs with `?factlog=1` and save `__factLog.download()` output. Keep the files outside the repository and share them, or say where they are kept.

## 14. Phase 1 status (13 December 2026)

You asked to run Phase 1 without play baselines. That request is taken as approval of the Phase 1 surface only: lifecycle, events, time, sequences, scopes and finish. It does not approve the rest of the section 10 inventory, which still needs approval capability by capability. The reference is [api.md](api.md).

**Delivered**
- **Scenario API:** `scenario-api/index.js`.
- **Runtime:** `game/scenario-runtime/` (`runtime.js`, `context.js`, `events.js`, `clock.js`, `scope.js`).
- **Registry:** `scenarios/registry.js`, with manifests for Campaign, Survival and all six contracts, none with `entry` yet.
- **Engine wiring:**
  - `resolveScenario` and `onScenarioError` options;
  - the runtime is stepped only while playing and ended on load and on dispose;
  - in `sector-loader.js`, a map whose manifest has an `entry` skips the legacy mode setup, so each attempt runs exactly one implementation;
  - `triggerMissionDefeat(reason)` is the defeat flow moved out of `ContractScenario.fail`, a mechanical move.
- **Error message:** "Mission aborted: scenario error." in all locales.
- **Lint rule 8:** scenario import boundaries, manifest imports, no wall clocks in scenario code and the runtime, no DOM in scenarios, and no engine imports of `scenarios/`.

**Verified**
- `pnpm run build` passes.
- A throwaway runtime script outside the repository passed all 16 checks:
  - timer order, repeats and pause;
  - waits, filtered `events.next` and scope cancellation;
  - handler, setup and load errors, with no finish after a failure;
  - finish once, discarding stale starts, removal during an update pass, and `dispose`.
- A planted file confirmed that every lint-rule-8 violation is reported.
- In the browser, Vltava, The Flood, Survival and Campaign sector 1 load and play with no scenario errors. The Survival fact log matches the pre-Phase-1 run.

**Not verified:** the new-path code in the engine (it can't run until a manifest has an `entry`, from Phase 2), the error alert and redirect, and `triggerMissionDefeat` in play (the contract defeats that now go through it).

## 15. Phase 2 status (13 December 2026)

You approved the Phase 2 extensions as proposed ([api.md](api.md), "Phase 2 extensions"). Vltava Rail Escort now runs on the scenario runtime end to end.

**Delivered**
- **Vltava scenario:** `scenarios/contracts/vltava-rail-escort/index.js`. It starts the encounters, wins on `'encounters:cleared'` and loses on `'train:destroyed'` with `defeatOnLoss`.
  - The manifest gains `entry`, `reward: { credits: 250 }` and `objective` (translated into all locales).
  - The map JSON loses `completionReward` and `objective`.
- **API:** `ctx.encounters.start()`, `ctx.hud.banner()`, `medal` in `finish` (validated as 1-3), and the manifest's `reward` and `objective` (validated).
- **Runtime:** `ScenarioRuntime.emit()` and the host services `startEncounters` and `showBanner`.
- **Progression:** `sim/progression.js` settles runtime attempts once. It pays the reward into the mode save, and writes completion and the best medal to both the mode save and the career save (fixes D1 for Vltava).
- **Engine:**
  - `scenarioOwnsOutcome` turns off the legacy outcome paths on runtime attempts;
  - encounter setup is extracted into `enemySpawner.startSectorEncounters()`;
  - `settleMissionDefeat()` is shared by player death, abort and defeat;
  - player death emits `'player:destroyed'` and ends the runtime.
- **`main.js`:**
  - the career save is picked by `profileMode` (fixes D2);
  - the legacy medal write is skipped when progression has settled.

**Verified**
- `pnpm run build` passes, and no locale is missing a key.
- A throwaway progression and runtime script passed all 17 checks:
  - settling once;
  - credits paid to the right save;
  - career completion and the best medal;
  - a defeat pays nothing;
  - manifest validation;
  - Vltava's victory and defeat;
  - events ignored after finish;
  - the HUD banner reaching the host;
  - an invalid medal treated as an error.
- The Phase 1 runtime script still passes 16 of 16.
- In the browser, with enemies killed by script:
  - Vltava starts on the runtime with the same opening as before (4 enemies on the field, 10 queued).
  - It ends in victory after all three waves, with no sector boss, +$250 on the results screen, and completion in the career save.
  - Destroying the locomotive ends in a defeat that is settled on the spot, so D4 is gone for Vltava.
  - Player death emits the event, settles a defeat and disposes the attempt.
  - Pause freezes the scenario clock.
  - An in-place restart is a fresh attempt.
  - Abort settles a defeat and disposes the attempt.
- The Flood, Campaign sector 1 and Survival still run on their legacy paths.

**Not verified:** a full manual playthrough, the wave banners as a player sees them, medals (Vltava awards none), and the error alert and redirect.

## 16. Phase 3 status (13 December 2026)

You approved the Phase 3 extensions as proposed ([api.md](api.md), "Phase 3 extensions"), with cargo and enemy groups kept as engine services. The Italian Job ("Vault") now runs on the scenario runtime and is the reference scenario for agents.

**Delivered**
- **Vault scenario:** `scenarios/contracts/italian-job/index.js`, written only against the public API, with every rule from section 7. The manifest gains `entry`, `objective` and `reward: { credits: 4000, medalMultiplier: { 2: 1.25, 3: 1.5 }, objectives: { cargo: 1500 } }`. The map JSON loses `objective`, `completionReward` and the `contract` block (same coordinates, now in the module).
- **First shared behavior module:** `scenarios/shared/patrol.js`, a ring patrol with stop and resume.
- **API:** world and player reads, `world.require`, zones, enemy handles with `setGoal` and `setArmed`, enemy groups, cargo, `hud.telemetry`, banner params, `audio.play`, `objectives.complete`, and `focus` in `finish`.
- **Engine:** `ScenarioHost` implements the services. Zone checks replace the Vault flags in projectiles and terrain. `ContractDirector` drives runtime cargo. The legacy Vault code is removed.
- **Progression:** `payObjective()` pays facts at once, deduplicated per attempt and kept on defeat. Completion pays `reward.credits × medalMultiplier`. The summary carries the contract fields the results screen, share card, achievements and medals read.
- **Results screen:** cargo contracts are recognised from the live contract when the map has no `contract` block.

**Correction to section 7:** sharp turns while towing add cable strain (16 % of max HP); they do not damage the hull.

**Verified**
- `pnpm run build` passes, and no locale is missing a key.
- Throwaway scripts:
  - progression and manifest: 7 of 7 (medal 1, 2 and 3 completion; per-crate pay once; defeat keeps cargo and refuses late pay; non-contract summary unchanged);
  - Phase 2: 17 of 17;
  - Phase 1: 16 of 16.
- In the browser, driving `engine.update()` directly because the pane was hidden:
  - start: boss unarmed and patrolling, G0 holding the boulevards, live cap 4, hidden cargo, telemetry panel and the 7 s objective banner;
  - door: player shells and door damage don't count, `BOSS_DUAL` and nearby salvos do, distant salvos don't, the ram breaches;
  - breach: door destroyed, cargo revealed, G1, goals cleared, boss armed;
  - hook queues G2; each delivery pays 1500 once and queues the next group; caps 6 and 7;
  - extraction:
    - medal 2 pays 4000 × 1.25 = 5000, and the career save gets completion and medal;
    - medal 3 with the bank intact pays 4000 × 1.5 = 6000;
  - defeats:
    - "Mammoth lost" before the breach is shown as the defeat reason;
    - player death keeps delivered crates;
  - restart is a fresh attempt with fresh zones; pause freezes the clock; abort settles a defeat.
- Last Cargo, The Flood, Dead Man's Train, Black Box, Vltava, Campaign sector 1 and Survival all step without errors on their own paths.
- **Performance:** the Vault scenario step costs about 0.004 ms. A full engine update on Vault is 0.8-1.0 ms, against 1.1-1.3 ms on Last Cargo, which had more enemies.

**Gameplay note:** once armed, the Mammoth's own fire often hits the bank, which costs the gold medal. The legacy rule counted any bank damage too, so this is unchanged; whether gold should ignore the boss's own fire is a design question.

**Not verified:**
- a manual playthrough, and the scene as rendered (the pane was hidden, so no screenshots);
- the fact log for Vault-specific flags (`bankDamaged` now lives in scenario state, which the fact log does not read);
- the error alert and redirect.

## 17. Phase 4 status (13 December 2026)

You approved the Phase 4 extensions as proposed ([api.md](api.md), "Phase 4 extensions"). Every contract now runs on the scenario runtime; the legacy contract path is gone.

**Delivered**
- **Scenarios:** `scenarios/contracts/last-cargo`, `the-flood`, `black-box` and `dead-mans-train` each gain an `index.js` written only against the public API, with the rules from section 7 and the data (containers, pad, barge, intercepts, waves, controls, routes, sites) that left the map JSON. The manifests gain `entry`, `objective` and `reward` (4000 on victory; cargo 1500 for Last Cargo and The Flood; manifest 500 for Last Cargo).
- **Shared module:** `scenarios/shared/sabotage.js`.
- **API:** groups without cargo, the pad, decoys and cargo reads, controls, enemy markers, tracks and jammer reads, player damage and moves, live surfaces, rail track and train, effects and markers, `random()`, new sounds and telemetry fields.
- **Retired:** `contract-scenario.js`, `contract-rail.js` (track building now in `rail-routes.js`), `contract-flood.js`, `contract-beacon.js`, the legacy branch in the sector loader, the `kind` and harbour-master branches in `ContractDirector`, and the legacy settlement and catalog code in `sim/contract.js` and `sim/garage.js`.
- **Progression:** the summary's manifest bonus now comes from `manifest` objective facts.

**Fixed while porting:** `enemy.type` returned alias names (`MINE_LAYER` for a sapper). It now returns the canonical key.

**Verified**
- `pnpm run lint` and `pnpm run build` pass; no locale is missing a key.
- In the browser, driving `engine.update()` directly:
  - **Last Cargo:** harbour master marked and its kill pays 500 and reveals a real container; a decoy blows up and queues ALARM; G1-G3 queue on hook and delivery; three real deliveries win, paying 3 × 1500 + 4000, with no medal as before.
  - **The Flood:** water rises per stage and turns deep 10 s later; pumps (2 s start, 45 s run) and sluices keep sections dry; a sapper breaks a pump after 3 s and [F] then does nothing; the player is pushed off deep water and takes 3 damage; seals count down and losing three containers fails with "Cargo lost"; the Hydra joins at stage 5; five deliveries plus a broken pump win with silver.
  - **Black Box:** snow and 0.02 fog, carrier searching with tread marks, 7 s pulse with bearing; at 90 s the carrier loads the pod, G2 is queued and reaching the exit fails with "Carrier escaped"; recovering the pod sends every enemy to the LZ and the pad wins with gold, paying 4000.
  - **Dead Man's Train:** track and train rebuilt from scenario data; switches lock at their junctions; the tunnel shelters the train and adds 35 % repair; the depot heals and slows it; a big hit stalls repair 2 s; full repair wins with silver after a depot visit; an engineer jams the depot (25 s cooldown); a scout flips SW-3 and the spur crash fails with "Train lost".
  - Vltava, Campaign sector 1 and Survival run without errors on their own paths.

**Not verified:** a manual playthrough and the scenes as rendered (the pane was hidden, so no screenshots); the Black Box gold condition with jammers alive; the Flood gold medal.

## 18. Phase 5 status (13 December 2026)

You approved the Phase 5 extensions as proposed ([api.md](api.md), "Phase 5 extensions"), and decided that Survival stays endless with its objective text rewritten to match. Survival ("Paris: Last Stand") now runs on the scenario runtime; the legacy Survival path is gone.

**Delivered**
- **Scenario:** `scenarios/survival/index.js` holds the rules from section 7: presets, bosses and escalation, edge rotation, the 70 s timer, the overlap guard, the early call, payouts, intermission, air drops, base reinforcement, raids, banners and sounds. The manifest gains `entry`, the new objective, `rules` and `assets.enemies`.
- **API:** `ctx.waves`, `ctx.hud.wavePanel`, `ctx.input.enable('call-wave')`, `ctx.air`, `ctx.economy.grant`, `ctx.world.reinforceBase`, `ctx.stats.set`, and manifest `rules` and `assets`.
- **Engine:** `wave-director.js` (`WaveDirector`, `engine.waveState`). `engine.modeRules` replaces the `survivalState` checks for field rearm, the victory shot and drop repair kits. `engine.callNextWave()` replaces `callNextSurvivalWave()`.
- **Progression:** `settleScenarioAttempt` writes the Survival records from the reported stats and kills, on death and on menu exit.
- **Retired:** `SurvivalDirector`, `engine.survivalState` and every branch on it, and the wave catalog and HUD/raid helpers in `sim/survival.js`. The map lost `objective`, `rules`, `completionReward` and `enemies`.

**Fixed while porting:** the opening `wave:started` fired before `ctx.waves.start()` returned, so the banner showed the previous wave's hostile count. The event now carries `hostiles`.

**Verified**
- `pnpm run lint` and `pnpm run build` pass; no locale is missing a key.
- In the browser, driving `engine.update()` directly (player damage switched off for the long runs):
  - Wave 1 opens with scout, standard and sapper from the north (interval 2.19 s, cap 30). Clearing it pays 475 + 575 and drops a crate (shells 50, 1 repair kit, 1 smoke).
  - [N] calls wave 2 from the intermission; a second press while it spawns does nothing. A cleared wave 2 pays 550 + 650.
  - The timer starts the next wave while the last is uncleared, paying its base reward (625 for wave 3) and counting it cleared.
  - With 16 live enemies the due wave waits at timer 0; it starts once 8 are left.
  - The first raid comes at 6:00 of run time; the next is due at 9:00.
  - Boss wave 14: Mammoth with standard and engineer from the east. The boss comes in once nothing is left to spawn. Its kill counts as a boss defeated, and the clear pays 2050 + 1550, drops two crates and turns the perimeter to concrete.
  - Player death and menu exit both write `survivalRecords` (wave, cleared, kills, time, bosses, new-best flags). The panel and record summary stay for the results screen.
  - Last Cargo, Vltava and Campaign sector 1 run without errors; the Survival page preload reads the manifest.

**Not verified:** a manual playthrough and the HUD as rendered (the pane was hidden); difficulty levels other than Normal; a full natural run past wave 15.

## 19. Phase 6 status (13 December 2026)

You approved the Phase 6 extensions ([api.md](api.md), "Phase 6 extensions"), decided that only the objective and reward leave the maps, and asked to fix the Vltava last-kill defect here. All 38 Campaign sectors and every Workshop map now run on the scenario runtime. The engine has no legacy outcome path and no `customBattle` branches.

**Delivered**
- **Scenarios:**
  - `scenarios/shared/skirmish.js` turns a map's rules and encounters into the outcome: destroy all, enemy base, boss on clear, boss sequences, required trains, base-loss defeat and train-loss defeat.
  - `scenarios/campaign/` runs it with the per-sector payout table.
  - `scenarios/workshop/` runs it with the "Victory" banner.
- **API:** `ctx.map.rules()`, `ctx.encounters.status()`, `ctx.enemies.spawnBoss()`; events `enemyBase:destroyed`, `base:destroyed` and `train:wrecked`; victory focus on the reported kill; manifest `sectors`; category and profile `'workshop'`.
- **Engine:** every attempt runs its scenario, and the profile comes from the manifest. The Workshop is isolated through `engine.workshopRun` plus `persistence: false`. Settlement always goes through `settleScenarioAttempt`, with the reward from `sectors[mapId]`.
- **Retired:** the legacy victory and defeat triggers in `enemy-spawner.js`, `enemy-combat.js`, `terrain-destruction.js` and `trains-controller.js`; `scenarioOwnsOutcome`; `settleMission`; the legacy enemy start in the loader; the engine's `customBattle` option; and `objective` / `completionReward` in the 38 Campaign maps.
- **Fixed:** on Vltava (and every runtime win on a kill) the last enemy now explodes in the victory shot instead of staying on the field.

**Verified**
- `pnpm run lint` and `pnpm run build` pass.
- In the browser, driving `engine.update()` directly with player damage off:
  - **Sector 01** (extermination) wins on the last kill with the mode banner. The camera focuses that kill, the model is removed, and the sector pays 240 and records `completedMissions`.
  - **Sector 02** (base defense) loses on base loss with the HQ banner, pays nothing and records nothing.
  - **Sector 21** keeps playing after losing its repair base.
  - **Sector 03** (stronghold) does not win when the field is cleared; destroying the stronghold wins and pays 320.
  - **Sector 15:** clearing the field brings the Mammoth with its warning. Its kill shows the boss banner, and the sector wins once the late escort is cleared (pays 750).
  - **Sector 38:** all four boss stages come and die in order, then the last escort kill wins (pays 1600).
  - **Sector 18:** the enemy train fires `train:wrecked` (not required), and the stronghold wins (pays 420).
  - **Vltava:** the last kill explodes; no ghost model.
  - **A Workshop map** (Campaign 01 waves through the editor format) runs the workshop scenario with a stock tank and 0 credits; it has no garage, medals, bounty banners or settlement, wins with "Victory", and writes nothing to localStorage.
  - **Survival** opens wave 1 and advances through waves 2 and 3. All five cargo contracts start and run without errors.
  - **The showcase** loads and stages its scene.

**Not verified:** a manual playthrough and the rendered results screens; difficulty levels other than Normal; Campaign sectors other than those listed; the Workshop and editor "Play" buttons clicked from their own pages (the battle was opened by URL).

## 20. Phase 7 status (13 December 2026)

You approved `ctx.hud.hostiles({ total })` and one combined skill. The migration plan is complete: no legacy mode path, adapter or temporary log remains, and lint enforces the boundaries.

**Delivered**
- **API:** `ctx.hud.hostiles({ total })`. The five cargo contracts report everything they spawn. This fixes The Italian Job's opening "13/12": the old total left the Mammoth out.
- **Removed:**
  - the fact log (`fact-log.js`, `?factlog=1`), so the baseline method of section 13 is retired;
  - the loader's contract-ID preload branches (now each manifest's `assets.enemies`);
  - the map `enemyPool` of the five contracts;
  - `fixedSpawns` and the raw-map `enemyPool` in `levels.js`;
  - the pool fallback in `spawnEnemy`;
  - the contract check in the ship preload.
- **Renamed:** `mode-directors.js` / `ContractDirector` → `cargo-services.js` / `CargoServices`.
- **Enforcement:** lint rule 8 also rejects scenario IDs in `game/engine/` and the runtime, `scenarios/` imports from `sim/`, and manifests missing from the registry. Both new checks were seen to fire on a planted violation.
- **Documentation:**
  - `api.md` now opens with the complete reference: layout, lint rules, manifest fields, every `ctx` area, engine events, lifecycle and a table of reference scenarios, with Italian Job as the pilot. The phase sections follow as the change history.
  - New skill `scenario-authoring` (`.agents/skills/`, with the `.claude/skills/` pointer).
  - AGENTS.md rule 11 (Scenario System).
  - `create-map` and `map-integration.md` no longer put objectives, rewards or enemy pools in maps.
- **Loading screen:** the recon list reads the manifest's `assets.enemies`, so contracts and Survival list their real enemy types.

**Verified**
- `pnpm run build` passes.
- In the browser: all six contracts, Survival and Campaign 01 start on the runtime without errors.
  - Contract HUD totals: Italian Job 13/13, Black Box 9/9, The Flood 11/12 before Hydra arrives, Dead Man's Train 16, Last Cargo 20; a kill lowers the count.
  - Contracts preload their declared enemies, and the Italian Job loading screen lists its seven enemy types.
  - The showcase runs.

**Not verified:** a manual playthrough; the rendered HUD of every contract to the end.
