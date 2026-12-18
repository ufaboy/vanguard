/** Enemy tank component & module durability: hits, degraded stats, module gates and repair. */

import { computeTankStats } from '../constants.js';
import { PLAYER_UPGRADES, UPGRADE } from '../components/index.js';
import { TANK_CONFIGS } from '../vehicles/tanks.js';
import { TileType } from '../types.js';
import {
  applyDurabilityDamage,
  createDurability,
  durabilityModifiers,
  effectiveTier,
  hitDamageAmount,
  isItemOperational,
  pickHitTarget,
  repairFraction,
} from '../../sim/component-durability.js';

/** Durability component key → loadout field and tier ladder. */
const COMPONENT_SLOTS = Object.freeze({
  cannon: { field: 'gun', track: UPGRADE.CANNON },
  chassis: { field: 'chassis', track: UPGRADE.CHASSIS },
  frame: { field: 'frame', track: UPGRADE.FRAME },
  engine: { field: 'engine', track: UPGRADE.ENGINE },
  armor: { field: 'armor', track: UPGRADE.ARMOR },
});

/** Non-boss enemies get a durability record for every component they carry and every module. */
export function createEnemyDurability(loadout) {
  if (!loadout) return null;
  const components = Object.entries(COMPONENT_SLOTS)
    .filter(([, slot]) => loadout[slot.field] && loadout[slot.field] !== 'NONE')
    .map(([key]) => key);
  return createDurability({ components, modules: [...(loadout.optionalEquipment || [])] });
}

/** A ladder component (I..V) drops to its lower tier; exclusive components keep their id. */
function degradedId(key, id, durability) {
  const ladder = PLAYER_UPGRADES[COMPONENT_SLOTS[key].track] || [];
  const idx = ladder.findIndex((item) => item.id === id);
  if (idx < 0) return id;
  return ladder[effectiveTier(idx + 1, durability) - 1].id;
}

/** Recomputes an enemy's stats from its installed loadout and its degraded components. */
function recomputeEnemyStats(enemy) {
  const record = enemy.durability;
  const cfg = TANK_CONFIGS[enemy.enemyClass];
  if (!record || !cfg) return;
  const c = record.components;
  const pick = (key) => (Object.hasOwn(c, key) ? degradedId(key, enemy.loadout[COMPONENT_SLOTS[key].field], c[key]) : undefined);
  enemy.stats = computeTankStats(enemy.loadout, cfg.base, {
    gun: pick('cannon'),
    chassis: pick('chassis'),
    engine: pick('engine'),
    armor: durabilityModifiers(record).armorDisabled ? null : pick('armor'),
  });
}

export function enemyDurabilityModifiers(enemy) {
  return durabilityModifiers(enemy?.durability);
}

/** True when the enemy carries the module and it still works (bosses: carried is enough). */
export function enemyHasWorkingModule(enemy, id) {
  if (!enemy?.loadout?.optionalEquipment?.includes(id)) return false;
  return !enemy.durability || isItemOperational(enemy.durability, 'module', id);
}

/** Damages one component or module of a living non-boss enemy. */
export function applyEnemyDurabilityHit(engine, enemy, hit) {
  if (!enemy?.durability || !hit || enemy.hp <= 0) return;
  const target = pickHitTarget(enemy.durability, hit);
  if (!target) return;
  const res = applyDurabilityDamage(enemy.durability, target, hitDamageAmount(hit));
  if (!res || (res.bandsLost <= 0 && !res.disabled)) return;
  if (res.kind === 'component') recomputeEnemyStats(enemy);
  if (res.disabled) engine.spawnSparks?.(enemy.x, 0.72, enemy.z, 0xf97316, 12);
  // A hover chassis that fails over deep water sinks the tank.
  if (res.disabled && res.key === 'chassis' && enemy.stats.canHover) {
    const { row, col } = engine.worldToGrid(enemy.x, enemy.z);
    if (engine.grid[row]?.[col]?.type === TileType.DEEP_WATER) {
      engine.damageEnemy(enemy, enemy.hp + 1, { aspect: hit.aspect || 'front' });
    }
  }
}

/** Engineer repair: restores `fraction` of max to every component and module. */
export function repairEnemyDurability(enemy, fraction) {
  if (!enemy?.durability) return;
  repairFraction(enemy.durability, fraction);
  recomputeEnemyStats(enemy);
}
