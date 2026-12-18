# Component & Module Durability — Implementation Plan

Status: design agreed 2026-12-18 (grilling session); all six phases implemented on `feat/component-durability` (v6.13.0).

Replaces the binary component faults (`sim/component-damage.js`) and the six HP subsystems
(`sim/subsystems.js`) with one durability model shared by the player and enemy tanks.

## 1. Agreed design

### Model
- Every core component (cannon, chassis, frame, engine, armor — and radar, see §4) and every
  installed module has durability `0..100`. Max is 100 for every tier and every item.
- Applies to the player **and** non-boss enemy tanks. Bosses are excluded.
- Durability is **not** persisted between battles: every battle starts at 100%.
- Subsystems disappear: no separate left/right tracks, no asymmetric pull, no crew field repair.

### Degradation
- **Cannon, chassis, engine, armor (leveled):** every full 20% lost drops one tier, floored at I.
  No extra penalty below I.
  - Cannon → damage, penetration, reload, `moduleDamage`. Ammo capacity unchanged.
  - Chassis → `speedMultiplier` only.
  - Engine → `power` only.
  - Armor → per-aspect armor (`reductionPct` / `armor`) only.
  - Mass, mass-derived speed, `hpBonus`, max HP and ammo capacity always use the **purchased**
    tier ("durability only changes the useful effect").
- **Frame:** never drops tier (missile/APS caps stay). Uses a band table instead:

  | Frame durability | Turret traverse | Moving spread | Reload |
  |---|---|---|---|
  | 100–81 | ×1.0 | ×1.0 | ×1.0 |
  | 80–61 | ×0.9 | ×1.15 | ×1.0 |
  | 60–41 | ×0.8 | ×1.3 | ×1.0 |
  | 40–21 | ×0.65 | ×1.5 | ×1.0 |
  | 20–1 | ×0.5 | ×1.75 | ×1.0 |
  | 0 | ×0.25 | ×2.0 | ×2.0 |

- **Modules and enemy-exclusive components** (`AUTOCANNON`, `CH_SCOUT`, `CH_HOVER`, `CH_HYDRA`,
  `HOWITZER`, `A0`, …): full effect while durability > 0, off at 0.

### Failure at 0
- Cannon: cannot fire.
- Chassis or engine: immobilized (turret still traverses and fires).
- Frame: band table row "0".
- Armor: per-aspect armor = `base.armor` only (no component contribution).
- Hover chassis at 0 while over water: the tank sinks and is destroyed.
- Enemy with cannon at 0: switches to retreat/cover behavior; keeps firing any other weapon
  (e.g. ATGM pod). Immobilized enemy keeps traversing and firing in place.

### Damage
- Exactly **one** target (component or module) per hit.
- Amount = ballistics `moduleDamage`; non-penetrating hit = 35% of it.
- Target picked by weighted table by hit zone/aspect; a module weighs ~40% of a component in
  the same zone:
  - Turret: cannon, ATGM pod, APS, jammer, recon drone (+ smoke discharger, §4).
  - Hull front: frame, armor, dozer blade, warhead.
  - Hull sides: chassis, armor, builder kit.
  - Hull rear: engine, mine layer, cloak.
- Mines → chassis, 100% of the mine's `moduleDamage`.
- Splash (artillery, air strikes, explosions) that damaged the hull → one random component or
  module, 50%.
- Ramming does not damage components.
- The 25% chance and 8 s cooldown are removed.

### Repair
- **Base (repair station / HQ):** free, all components and modules in parallel, 4% of max per
  second, alongside hull repair.
- **Repair drone** (HQ `REPAIR` node levels 1/2/3): restores 20/35/50% of max to the hull **and**
  each component and module, over the drone's work duration. No more instant full restore.
- **Enemy engineer ability:** +50% of max to each component and module of the ally.
- **Garage quick repair:** `fullPrice × missingFraction`; component full price = 300 × purchased
  tier, module full price ≈ 30% of its install price. Per-item buttons plus "Repair all".
  In battle the charge is deferred until victory (existing `spendForPurchase`). A damaged
  component cannot be upgraded until repaired.

### UI
- Player silhouette colored by each component's durability; module list with bars beneath.
- Banners on tier drop ("ENGINE: V → IV") and on failure ("CANNON DISABLED").
- No durability indicators on enemies (existing damage FX are enough).

## 2. Code map (current state)

| Concern | Today | Files |
|---|---|---|
| Binary faults | `componentDamage[track] = bool`, tier −1 | `sim/component-damage.js`, `game/engine/garage-ops.js` |
| Subsystems | 6 HP subsystems (player), 3 (enemy) | `sim/subsystems.js` |
| Modifiers | `computeSubsystemModifiers` | `game/engine/player-controller.js:512`, `game/engine/enemy-ai.js:1634` |
| Hit → subsystem | `subsystemTarget` from ballistics | `sim/ballistics.js`, `game/engine/projectiles.js:1740-1770` |
| Mines → tracks | `applySubsystemDamage(...Track)` | `game/engine/terrain-destruction.js:686` |
| Base repair | hull 3/s, subsystems 10/s | `game/engine/player-controller.js:984-1030`, `BASE_REPAIR` in `constants.js` |
| Drone | full subsystem/fault restore + flat HP | `game/engine/air-support-controller.js:674-737, 1296-1390`, `sim/hq-tree.js:100-110` |
| Engineer | `repairEnemySubsystems(…, 0.5)` | `game/abilities/engineer-support.js` |
| Enemy init | `createEnemySubsystems` | `game/engine/enemy-spawner.js:636` |
| Stats | `computeTankStats`, `effectiveUpgrades` | `game/constants.js:199+`, `engineCore.js:1040`, `player-controller.js:120` |
| HUD | `componentDamage`, `subsystems` in snapshot | `hud-snapshot.js`, `ui/tank-silhouette.js`, `ui/battle-hud.js` |
| Garage | fault repair button | `garage-ui.js:176, 324-336` |
| Damage FX | engine/track HP < 50% | `game/effects/tank-damage-fx.js:300` |

No scenario touches these (`scenario-api/`, `scenarios/` are clean), so **no new Scenario API
capability** is needed.

## 3. Phases

### Phase 1 — Pure core (`public/src/sim/component-durability.js`)
Replaces `component-damage.js` and the damage/repair half of `subsystems.js`.
- `createDurability({ components, modules })` → `{ components: {cannon: 100, …}, modules: {APS_MODULE: 100, …} }`.
- `pickHitTarget(durability, { zone, aspect, cause }, random)` — weighted table from §1; only
  installed modules are eligible; mines force `chassis`; splash picks uniformly.
- `applyDurabilityDamage(durability, target, amount)` → `{ target, before, after, tierDropped, disabled }`.
- `tierDrop(durability)` = `floor((100 - d) / 20)` for `d > 0`.
- `effectiveTier(purchasedTier, d)` = `max(1, purchasedTier - tierDrop(d))`.
- `frameBandModifiers(d)` → `{ turretTraverse, movingSpread, reload }` (table in constants).
- `isOperational(d)` = `d > 0`.
- `repairFraction(durability, fraction)`, `repairTick(durability, pctPerSec, dt)`.
- `repairCost(entry)` helpers for components and modules.
- All tunables in a new `COMPONENT_DURABILITY` block in `game/constants.js` (max, band size,
  zone weights, module weight ratio 0.4, non-pen 0.35, splash 0.5, base rate 4%/s,
  module repair price ratio 0.3, frame band table). Drone percentages live on the HQ node levels.

### Phase 2 — Stat assembly
- `computeTankStats(loadout, base, { effectiveLoadout })`: cannon/chassis `speedMultiplier`/
  engine `power`/armor aspects come from `effectiveLoadout`; mass, `hpBonus`, ammo caps from
  `loadout`. Leveled downgrade = same track one tier lower in the catalog; exclusive
  components are never downgraded.
- Remove `canHover` / `canCrossWater` from `components/frames.js`; `computeTankStats` reads
  hover only from the chassis.
- Armor at 0 → aspect armor from `base.armor` only.
- Missile/APS caps read the purchased frame tier (`player-controller.js:993-997`).

### Phase 3 — Player wiring
- `engineCore` / `sector-loader`: `engine.durability = createDurability(...)` at battle start;
  drop `componentDamage`, `componentDamageCooldown`, `persistComponentDamage`, `subsystems`.
- `effectiveUpgrades` getter derives from durability; recompute stats only when a tier band
  changes (not every tick).
- `player-controller`: movement gate (chassis/engine at 0), fire gate (cannon at 0), frame
  bands for turret traverse / spread / reload; module gates (APS, ATGM, smoke …) via
  `isOperational`.
- `projectiles.js`: replace subsystem block with `pickHitTarget` + `applyDurabilityDamage`;
  splash path calls it at 50% when hull damage > 0.
- `terrain-destruction.js` mines → chassis.
- Base maintenance: durability repair at 4%/s, parallel with hull; `needsRepair` includes it.
- Drone: `healPct` per HQ level (20/35/50) applied to hull max HP and to every entry over the
  work duration; remove `repairPlayerSubsystems` full restore. Update HQ node labels/summary.
- Garage ops: per-item repair (component or module), "Repair all", proportional pricing,
  upgrade blocked while damaged.
- Banners for tier drop and failure.

### Phase 4 — Enemies
- `enemy-spawner`: `durability` from the enemy loadout + modules (non-boss only).
- Enemy hits in `projectiles.js`: replace `applyEnemyDirectionalSubsystemDamage` with the same
  core; on band change recompute that enemy's stats via `computeTankStats` with an effective
  loadout.
- `enemy-ai`: movement/fire/turret gates from durability; frame bands.
- `sim/behavior/brain.js`: cannon-disabled → retreat/cover state (reuse existing `retreat`
  scoring); still fires other weapons.
- Hover chassis at 0 over water → destroy.
- Module behaviors (mine layer, dozer blade, jammer, cloak, builder kit, warhead, recon drone,
  APS, ATGM) check `isOperational`.
- `engineer-support.js`: `repairFraction(ally.durability, 0.5)`.
- `tank-damage-fx.js`: engine smoke from engine durability < 50%; drop track-HP check.

### Phase 5 — UI & i18n
- `hud-snapshot`: expose `durability` + effective tiers; drop `componentDamage`/`subsystems`.
- `ui/tank-silhouette.js`: color by component durability; module bars.
- `ui/battle-hud.js`: replace fault/subsystem summary.
- `garage-ui.js`: durability bars, per-item repair, "Repair all".
- Every new string through `t()` / `N_()` with translations in all 7 locales
  (`node scripts/i18n-keys.mjs <locale>`); remove unused keys.

### Phase 6 — Cleanup, docs, release
- Delete `REPAIR_KIT_MOD` from `components/modules.js` and its translations.
- Rename `repairKitState` / `createRepairKitState` → repair drone charges.
- Delete `sim/component-damage.js` and the remaining `sim/subsystems.js` code once unused.
- Update `docs/gameplay-reference.md` (damage & repair section).
- `pnpm run build`; bump `--minor` + changelog entry in the PR.

## 4. Open points (defaults assumed, confirm before Phase 1)
1. **Radar (`R1..R5`)** is a sixth leveled track today. Default: same tier-drop rule; at 0 the
   radar gives no detection beyond sight radius; sits in the turret zone.
2. **Smoke discharger** (garage module, `smokeOwned`) is not in `OPTIONAL_EQUIPMENT`. Default:
   treated as a damageable module in the turret zone.
