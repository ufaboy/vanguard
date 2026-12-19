# Gameplay & Systems Reference

**BATTLE TANK** (https://battletank.online; repository and package name `battle-tank`, player tank `VANGUARD`) is a free single-player 3D isometric tactical tank game for the browser, inspired by *Battle City*, built with Three.js and Vanilla JavaScript.

> **Note on tuning values**: The runtime constants and catalogs (`public/src/game/constants.js`, `public/src/game/vehicles/tanks.js`, `public/src/game/components/*.js`, `public/src/game/terrains/surfaces.js`, `public/src/game/powerups.js`) are the sole source of truth for all gameplay numbers (HP, armour, damage, reload, speeds, prices, drop rates). This reference describes mechanics and points to where values live rather than duplicating tunable numbers.

## Game Modes

- **Campaign**: 38-mission campaign across 7 European regions (missions in `public/maps/campaign/`, briefing data in `public/src/game/campaign.js`).
- **Survival**: Endless mode (`public/maps/survival/paris-last-stand.json`, Paris Last Stand).
- **Contracts**: Special operations (`public/maps/contracts/`): cargo / sabotage raids (`Blackout Protocol`, `Last Cargo`) with `gameMode: "contract"`, plus operation contracts (`Vltava Rail Escort`, `Brandenburg Gate`, `Versailles`, `Brussels`, `Remagen Bridgehead`) that keep their own `gameMode` win rules and are marked by `contractId`; `isContractMap` in `public/src/game/levels.js` covers both, while only `gameMode: "contract"` runs the cargo mechanics.
- Map win rules come from `gameMode` (`extermination`, `stronghold_assault`, `base_defense`; see `public/src/game/mapRules.js`).

## 40×40 Destructible Isometric Arena

- Tactical grid `GRID_SIZE = 40` (`constants.js` / `levels.js`), `TILE_SIZE = 2`, 1,600 cells per map.
- Terrain types: Destructible Brick (4 sub-blocks per cell), Hard-to-Destroy Reinforced Concrete (`CONCRETE`; craters open on the faces that were hit and expose the steel rebar), Stealth Forest Canopy, Impassable Water (only true `canHover` enemies like `CH_HOVER` and `CH_HYDRA` can cross water), Low-Friction Ice, and the Command Base HQ. Enemies enter through each map's `enemies.entrances` (there are no spawner pads).

## Modular Tank Engineering & Physics (`public/src/game/constants.js`)

- Dynamic calculation of **Total Mass**, **Engine Power-to-Weight Ratio**, **Move Speed**, **Armor Reduction (%)**, **Armor Penetration (%)**, and **Effective Damage**:
  $$\text{EffectiveArmor} = \text{Armor} \times \left(1 - \frac{\text{Penetration}}{100}\right), \quad \text{FinalDamage} = \text{Damage} \times \left(1 - \frac{\text{EffectiveArmor}}{100}\right)$$
- **Stat assembly** (`computeTankStats(loadout, base, effective)` is the only place final stats are computed; `effective` holds the durability-degraded cannon, chassis, engine and armour, see below):
  1. **HP** = `base.hp` + `hpBonus` of every component and module.
  2. **Mass** = `base.mass` + component masses + module masses; **speed** follows total mass and engine power. A damaged chassis only scales speed down by its degraded / installed `speedMultiplier` ratio.
  3. **Armour always works per side**: `base.armor[side]` + armour component (`armorByAspect` or uniform `reductionPct`) + module `armorBonusByAspect`, capped at `DURABILITY.MAX_ARMOR`. Shell hits and blast splash use the hit side; `stats.armor` is the weakest side.
  4. **Damage, penetration, and reload** come from the cannon alone.
  5. **Sight and radio** come from the base; modules may add `sightBonus` / `radioBonus`.
- Player Tier-1 durability comes from the player base hull (`tankBase` in `public/src/game/vehicles/tanks.js`); Tier-1 components add no `hpBonus`.
- Low-HP penalty: below the low-HP threshold (`DURABILITY` in `constants.js`), movement speed is reduced and the hull emits damage sparks.

## 5-Track × 5-Level Modular Upgrades with Live 3D Visuals (`public/src/game/render/models.js`)

Catalog definitions live in `public/src/game/components/`:
- **Cannon (`CANNON_Mk1`..`CANNON_Mk5` / `Cannon Mk1`..`Cannon Mk5` / `I`..`V`, `components/cannons.js`)**: Reload is governed strictly by each cannon's time-based `fireCooldown` in seconds (no active-projectile wait cap). Progresses from `CANNON_Mk1` (`I`) through `CANNON_Mk2` (`II`, laser rangefinder), `CANNON_Mk3` (`III`, thermal shroud), `CANNON_Mk4` (`IV`, heavy siege gun with hydro-recoil cylinders & rails), to `CANNON_Mk5` (`V`, Twin-Linked Heavy AP dual barrels firing a rapid double salvo with an inter-barrel delay and full reload after the salvo).
- **Chassis (`CH1`..`CH5`, `components/chassis.js`)**: `CH1` 5-roadwheel steel tracks -> `CH2` wide chevron treads + blue hydro-shocks -> `CH3` 7-roadwheel heavy torsion tracks -> `CH4` Active all-terrain tracks (extra-wide grouser tracks on hydropneumatic struts with gold height adjusters and cyan terrain scanners; prevents slip on ice/oil and softens difficult-terrain slowdowns; cannot cross water) -> `CH5` Articulated quad-track bogies (full all-terrain mobility with no slowdown or slip on difficult terrain; cannot cross water).
- **Hull Frame (`F1`..`F5`, `components/frames.js`)**: `F1` welded monocoque + tow shackles -> `F2` tubular front bull-bar -> `F3` reinforced heavy frame (front armor beam, side frame rails, corner gussets) -> `F4` external composite exo-truss roll-cage -> `F5` Titan serrated siege ram prow + armored sponsons.
- **Engine (`E1`..`E5`, `components/engines.js`)**: `E1` standard diesel louvers -> `E2` V8 turbo hood + air filters & side mufflers -> `E3` V12 twin-intercooler + 4 exhaust stacks + rear fuel drums -> `E4` gas-turbine nacelle with glowing jet nozzle & intake rotor -> `E5` Twin-core fusion reactor domes + dual plasma thrusters.
- **Armor (`A1`..`A5`, `components/armors.js`)**: `A1` rolled homogeneous hull -> `A2` bolted appliqué armor + side skirts -> `A3` *Kontakt-5* ERA wedges + 6 smoke launchers -> `A4` *Chobham* arrowhead cheeks + roof ERA + rear slat screens -> `A5` Super-heavy *Relikt* V-glacis citadel + wrap-around reactive pods.

## Standalone Non-Leveled Modules (`OPTIONAL_EQUIPMENT`, `components/modules.js`)

- **4-Corner Active Protection System (`APS_MODULE`)**: Intercepts Cannon Mk1–Mk3 shells and all missiles for 1 charge each; Cannon Mk4/Mk5, `HOWITZER` and each `BOSS_DUAL` shell cost 2 charges. Requires the full charge cost before interception. Cannot stop `FLAMETHROWER`. Rules live in `public/src/sim/aps.js`.
- **Turret Homing ATGM Pod (`ROCKET_LAUNCHER`)**: Player-fired guided missiles (`Space` / `Right Click`) with visible warheads on the turret pod.
- **Enemy Specialized Modules**: `MINE_LAYER`, `WARHEAD`, `JAMMER` (passive ECM from any living carrier, `public/src/sim/jammer.js`: within outer radius it hides half of the player's radar contacts and adds false blips; within inner radius it disables APS interception, blocks ATGM launch and makes in-flight player ATGMs lose lock and fly straight ahead), `BUILDER_KIT`, `DOZER_BLADE` (front mine-dozer blade, no HP bonus), `CLOAK`.

## Component Durability, Damage & Repair (`public/src/sim/component-durability.js`)

Tuning lives in `COMPONENT_DURABILITY` (`constants.js`). The player runs it through `game/engine/player-durability.js`, non-boss enemies through `game/engine/enemy-durability.js`. Bosses have no durability. Durability is not saved between battles.

- **Durability 0–100** on every component (cannon, chassis, frame, engine, armour, radar) and every installed module.
- **Tier loss**: each full 20% lost drops the effective tier by one, floored at I. The cannon loses damage, penetration, reload and module damage; the chassis its speed multiplier; the engine its power; the armour its per-side armour; the radar its range. Mass, HP bonus, max HP and ammo capacity always use the installed tier. Enemy-exclusive components keep their stats until they fail.
- **Frame** never drops a tier. Its 20% bands slow turret traverse and widen the spread of shots fired on the move (`FRAME_BANDS`, `MOVING_SPREAD_RAD`); at 0 reload takes twice as long.
- **At 0**: the cannon cannot fire; a chassis or engine immobilises the tank; armour leaves only `base.armor`; the radar sees no further than sight radius; a module stops working. A hover chassis that fails over deep water sinks the tank. An enemy whose cannon fails retreats to cover through its role brain and still fires an ATGM pod. Enemy abilities with a `module` stop while that module is at 0.
- **Hits**: each hit damages exactly one item, picked by zone weights (`ZONE_WEIGHTS`; a module weighs 0.4 × the heaviest component in its zone, `MODULE_ZONES`). Non-penetrating shells deal 35% of their module damage, mines always hit the chassis, splash deals 50% to one random item, rams never damage components.
- **Repair**: at a repair station every item recovers 4% per second in parallel, free. The repair drone restores +20 / 35 / 50% (HQ `REPAIR` level) of hull HP and of every item; an enemy engineer restores +50% to every item of an ally. In the Garage a repair costs the full price × the missing share (component: 300 × tier, module: 30% of its install price), item by item or with **Repair all**. A damaged component cannot be upgraded.
- **HUD**: the silhouette is coloured by component durability; installed modules show a bar beside it. Enemies show no indicators beyond their damage effects.

## Enemy Tank Types & Sector Bosses

`public/src/game/vehicles/tanks.js` defines regular tanks. `public/src/game/vehicles/bosses.js` defines the four sector bosses, the corvette and the enemy helicopter overrides.

- **12 Enemy Tank Types (`TANK_TYPES` & `TANK_CONFIGS`)**: `SCOUT`, `STANDARD`, `HOWITZER`, `ARMOR`, `SAPPER`, `HOVER`, `KAMIKAZE`, `FLAMETHROWER`, `JAMMER`, `ENGINEER`, `STRIKER`, and `STEALTH`.
- **4 Sector Bosses (`SECTOR_BOSS_CONFIGS`)**: `BOSS_MAMMOTH`, `BOSS_HYDRA`, `BOSS_INFERNO`, `BOSS_TITAN`, each with its own full loadout (there is no shared generic `BOSS` type). Each config's `loadoutSummary` and `base` in `vehicles/bosses.js` are the source of truth.
- Sector Bosses close regions in the Campaign (Mammoth, Hydra, Cerberus-T, and the All-Boss Escalation ending with Titan):
  - `BOSS_MAMMOTH` (`BOSS_DUAL · CH_TITAN · F_TITAN · E_OMEGA · A_OMEGA + ROCKET_LAUNCHER`): brawler siege dreadnought with dual siege AP guns, homing ATGM salvos, onboard APS, and a phase shield plus armoured escort at its phase threshold.
  - `BOSS_HYDRA` (`HYDRA_MLRS · CH_HYDRA · F_HYDRA · E_OMEGA · A_HYDRA + ROCKET_LAUNCHER`): amphibious stand-off rocket-artillery cruiser; keeps `HYDRA.PREFERRED_MIN_CELLS`..`PREFERRED_MAX_CELLS` away, fires telegraphed 3-rocket triangle salvos at `SALVO_MIN_CELLS`..`SALVO_MAX_CELLS`, answers close intruders with a homing ATGM salvo, and in phase 2 reloads faster and presses closer.
  - `BOSS_INFERNO` / Cerberus-T (`INFERNO_THERMO · CH_INFERNO · F_INFERNO · E_INFERNO · A_INFERNO + DOZER_BLADE, MINE_LAYER, ROCKET_LAUNCHER`): thermobaric siege leviathan with fuel-air shells that turn forest, walls, ice and water into scorched sand, telegraphed overdrive rams through brick, homing ATGMs and mines, and a phase shield, faster weapon cycles and escort in phase 2 (tuning in `INFERNO`, `constants.js`).
  - `BOSS_TITAN` (`BOSS_DUAL · CH_COLOSSUS · F_BASTION · E_SINGULARITY · A_AEGIS`): final super-heavy dreadnought with two independent twin-cannon turrets (4 barrels); Aegis armour is directional (`A_AEGIS.armorByAspect`, judged on the hull) so it must be flanked; calls an escort and enters overload in later phases (tuning in `TITAN`, `constants.js`).

## Enemy AI, Behavior, Abilities & Combat Rules

- **Enemy Behavior Actions & Luck (`public/src/sim/behavior/actions.js`)**: Every enemy tank config in `vehicles/tanks.js` and `vehicles/bosses.js` declares `behavior: defineBehavior(role, actions)`. `actions` is an ordered priority list; whenever the tank needs a movement order, a shot or a special, it takes the first listed action of that kind whose condition holds. Each action has its own `luck` in `[0, 1]` rolled once when assigned.
  - Move actions: `move_to_player`, `move_to_player_base`, `defend_enemy_base` (`DEFEND_TRIGGER_CELLS`), `move_to_zone`, `follow_route` (map `patrolRoute`, once), `patrol_zone`, `take_cover` (`afterHitSec` or `hpBelow`, holds for `COVER_HOLD_SEC`), `ambush` (hides in forest/chokepoints/player trail until `triggerCells`); cover and ambush orders stay active until they end even when their trigger has passed; a failed move roll drives to a random cell in another zone. The 40×40 arena is split into zones (`ACTION_TUNING.ZONE_CELLS`). Orders are re-rolled when they end, after `MOVE_PLAN_SEC` (failed: `FAILED_MOVE_SEC`), or when a higher-priority action becomes available.
  - Shoot actions: `shoot_player`, `shoot_player_base`, `shoot_obstacle`, `shoot_random` (rolled per shot; misses aim deliberately beside the target, indirect fire outside splash, missed missiles never home).
  - Specials: `set_mine` (miss: mine lands off the planned spot), `build_brick`, `repair_ally`; unlisted specials always succeed.
  - Luck values come only from the tank config (no map-level scaling, no spawn jitter). Crew timing (`GUNNER` in `gunner.js`) is shared across enemies. Per-tank weapon settings next to `behavior`: `artillery: { aimSec, flightSec }` (defaults `ARTILLERY.AIM_TIME` / `FLIGHT_TIME`) and `missile: { homing }`.
- **Enemy Role Brains (`public/src/sim/behavior/brain.js`, `ROLE_CONFIGS`)**: Controls movement during a successful `move_to_player` order while the enemy sees, remembers, or was radioed the player's position (artillery and jammer also while any ally spots the player; engineer also while an ally needs repair). Uses `findTacticalCells` and A* pathing.
  - Tank roles: `line` (`STANDARD`), `flanker` (`SCOUT` with `AUTOCANNON`), `spearhead` (`ARMOR`), `artillery` (`HOWITZER`), `minelayer` (`SAPPER`), `raider` (`HOVER`), `hunter` (`KAMIKAZE`), `ambusher` (`FLAMETHROWER`), `ewar` (`JAMMER`), `support` (`ENGINEER`), `standoff` (`STRIKER`), `sniper` (`STEALTH`).
  - Boss roles: `dreadnought` (`BOSS_MAMMOTH`), `cruiser` (`BOSS_HYDRA`), `juggernaut` (`BOSS_INFERNO`), `fortress` (`BOSS_TITAN`). Boss bands are defined in `vehicles/bosses.js` and passed via `bossBrainOverrides` in `public/src/game/engine/`.
- **Enemy Abilities (`public/src/game/abilities/`)**: Special mechanics plugged into tank configs via `abilities: [...]` (specials roll action luck via `rollTankSpecial`). Each ability module has `id` and optional hooks (`init`, `tryUse`, `fire`, `unarmed`, `contactRange` + `onContact`). `equipAbilities` resolves them at spawn and caches `tank.armed`, `tank.weaponAbility`, and `tank.contactAbility`. Current abilities: `mineLayer`, `engineerSupport`, `flameStream`, `contactWarhead`. New special mechanics go here as abilities, not as `enemyClass` branches in the engine; unknown ability ids throw at spawn.
- **AI Telemetry Overlay (F3)**: `aiDebugMode` shows exact HP bars, a floating label per enemy (role, tactic, `FIRE` token, current movement/shot orders with dice results), and its remaining A* path (or direct charge line). Built in `updateAiDebugOverlay` only while active and disposed when turned off.
- **Squad Director (`public/src/sim/behavior/squad.js`)**: At most `maxAttackers` enemies (map JSON `enemies.maxAttackers`, default 3) may shoot at the player at once; tokens go to the closest tanks and rotate when others wait. Bosses are exempt. Fighting tanks receive evenly spread bearing slots around the player. Artillery fires on spotter data while any ally sees the player.
- **No-lead rule**: Enemies never lead their shots. `computeAimPoint` in `public/src/sim/behavior/gunner.js` reads only the target's current position; do not add target velocity to enemy aiming.
- **Hits-to-kill & directional durability**: Always compute from `computeTankStats` and the combat damage functions in `constants.js` / `sim/ballistics.js`.

## Surfaces & Layered Terrain

- **Catalog (`public/src/game/terrains/surfaces.js`)**: `TileType`, `SURFACE_TYPES`, `SURFACE_CONFIGS` (`EMPTY`, `ROAD`, `GRASS`, `STONE`, `SAND`, `WATER`, `ICE`, `SWAMP`, `OIL_SLICK`, `BRICK`, `CONCRETE`, `FOREST`, `BASE`, ...).
- **Layered Terrain (`public/src/game/terrains/layers.js`)**: Every cell has a flat `surface` and an optional `object` (decoration, facility, or wall). `cell.type` is the top layer (`object ?? surface`) and is what gameplay code reads.
  - **Mutate cells at runtime only through `setCellObject` / `setCellSurface`; never write `cell.type` directly**, or the next `syncCellType` restores the stale layer.
  - `SURFACE_CONFIGS` is the single source for driving rules: `isTilePassable` reads `passableByTracks`, and `cellMovement` / `combineCellMovement` multiply speed / accel / turn / brake multipliers of both layers (`maxSpeedCells` caps top speed in cells/sec). All-terrain and hover chassis keep bonuses and ignore penalties/caps except `affectsAllTerrain` (rubble); `playerOnlyTraction` (ice) does not slow enemies. Water speed stays per chassis in the movement code. Tune terrain traction in `SURFACE_CONFIGS`, not in controllers.
  - Map ASCII legend: `surfaceLayout` (`G`/`.` ground, `R` road, `W` water, `I` ice, `S`/`N` sand, `^` stone, `V` grass, `M` swamp, `L` oil) + `objectLayout` (`B` brick, `C` concrete, `F` forest, `X`/`Z` hedgehog, `D`/`O` barrel, `Q` boxes, `K` crater, `T` water tower, `=` bridge, `U` rubble, `A`/`P` houses, `H` HQ, `E` enemy base). `canPlaceOnSurface` defines valid placements.

## Power-Ups, Economy & Base

- **5 Tactical Field Power-Ups (`public/src/game/powerups.js`)**: `REPAIR`, `EMP`, `BASE_RESTORE`, `APS`, `MISSILE`.
- **BOX Supply Rules (`public/src/game/powerup-drops.js`)**: Tanks award credits; fully opened BOX caches roll `BOX_POWERUP_DROP_CHANCE` (`constants.js`). Successful drops draw from the match's shuffled pool without replacement; exhausted pools reshuffle without adjacent repeats. `BASE_RESTORE` has priority while HQ is destroyed and no reconstruction pickup is pending. Legacy map pickup types do not predetermine BOX contents.
- **Garage Supplies, Repairs & Upgrades (`public/src/garage-ui.js`, `public/src/sim/garage.js`)**: APS charges (`APS.CHARGE_CREDIT_PRICE`), missiles (`MISSILE.CREDIT_PRICE`), and component / module repairs (`componentRepairCost`, `moduleRepairCost` in `sim/component-durability.js`) are priced via constants/sim helpers. Core tracks (`CANNON_Mk1..CANNON_Mk5`, `CH1..CH5`, `F1..F5`, `E1..E5`, `A1..A5`) are upgraded in the Garage (`[G]`) on either cell of an operational repair station (or from the menu); entering the Garage in combat pauses simulation. Credits (`$`) are the sole upgrade currency (Alloys and Lv.0–Lv.3 sub-levels were removed).
- **Repair stations** occupy two adjacent cells. Each map may define zero or more entries in `repairStations` with a top-left `row` and `col`, optional `vertical` and `destructible` flags (both default to false), and optional positive integer `hp`. Place them on clear, driveable tiles. The editor exposes them under Objects. Shipped maps have one destructible station near HQ.
- **Service** starts after half a second on the same deck. The tank may move between its two cells. Repairs and ammunition feed run in parallel. The field repair drone remains a separate air support option. Workshop battle credits and garage purchases last for the current attempt only.
- **Station damage** comes from blasts on the deck or direct hits to raised arms, including friendly fire. Default durability equals six standard cannon hits. After 30 seconds without damage, a surviving station recovers 2% of its maximum HP per second. A destroyed station remains passable. Press G there and confirm to spend 500 credits on a five-second autonomous rebuild. HQ destruction and reconstruction are independent of station damage.

## Cinematics & Cameras

- **Victory Cinematics (`VICTORY_CINEMATICS`, `constants.js`)**: `triggerMissionVictory(banner, focusTarget)` sets `GameStatus.VICTORY` immediately (rewards, medals, and stats settle at once) and holds the results modal for `DURATION_SEC` (`victoryCinematicsTimer`, `hud.victoryCinematicsActive`). `InputCameraController.updateCamera` focuses the final destroyed tank or enemy HQ, pushes in (`ZOOM_FACTOR`), and orbits `ORBIT_ANGLE_RAD`; the target is removed from `engine.enemies` right away while its explosion (`onDetonate`) fires `DETONATE_DELAY_SEC` into the orbit. Contract extraction has no target and orbits the player. Zoom changes go through `engine.updateCameraProjection()`; `handleResize()` is reserved for real viewport resizes.
- **Missile FPV Chase Camera (`MISSILE.FPV_*`, `constants.js`)**: Optional (`V`, HUD `FPV [V]` button, Settings toggle; saved as `missileFpvEnabled`). While a player ATGM is in flight, the engine renders `fpvCamera` trailing the missile, runs simulation at `MISSILE.FPV_TIME_SCALE` (`getTimeScale()`), and holds after impact for `FPV_POST_EXPLOSION_DELAY`. Mouse aim updates are paused while active. Tune all distance, height, smoothing, and FOV values in `MISSILE.FPV_*`, never inline.
