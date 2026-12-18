/**
 * Skirmish: the outcome of a map's own encounters and rules, as the map editor authors them.
 * Runs Campaign sectors and Workshop maps.
 *
 * - The map's encounters spawn (entrances, patrol routes, boss sequence).
 * - With `bossOnClear`, clearing the field (or destroying the enemy base) brings the sector boss
 *   with its approach warning; the boss and every boss-sequence stage must die.
 * - Destroy all: everything spawned and nobody left. Enemy base: the stronghold is destroyed.
 *   Either way every train marked `requiredForVictory` must be wrecked.
 * - Defeat: the player is destroyed (engine), the base is lost where `defeatOnBaseLoss` is set,
 *   or an allied train marked `defeatOnLoss` loses its locomotive.
 * - A victory reported on a kill or on the stronghold focuses it for the victory shot.
 */
import { N_ } from '../../i18n/index.js';
import { runFactories } from './factories.js';

const BOSS_DOWN = N_('SECTOR BOSS DESTROYED! CREDITS SECURED!');
const CORE_DOWN = N_('ENEMY COMMAND CORE DESTROYED! ELIMINATE THE SECTOR BOSS!');
const TRAIN_LOST = N_('ALLIED ARMORED TRAIN DESTROYED! MISSION FAILED!');

/**
 * @param {import('../../scenario-api/index.js').ScenarioContext} ctx
 * @param {{ victoryBanner?: string, factoryWaves?: { min: number, max: number, fallbackSec?: number } | null, requiredShips?: string[], canWin?: () => boolean }} [options]
 * @returns {() => void} Recheck victory when a scenario-owned objective changes.
 *   `victoryBanner` replaces every victory banner (`N_()` text); `factoryWaves` routes wave tanks
 *   through live factories instead of running timer-based factory production; `requiredShips` lists
 *   ship IDs that must be destroyed before victory.
 */
export function runSkirmish(ctx, { victoryBanner = null, factoryWaves = null, requiredShips = [], canWin } = {}) {
  const rules = ctx.map.rules();
  const factories = factoryWaves ? ctx.factories.list() : runFactories(ctx);
  const ships = new Set(requiredShips);
  let baseDown = false;
  let trainsLeft = rules.requiredTrains;

  const bossDone = (status) =>
    !rules.bossOnClear || (status.bossSpawned && !status.bossAlive && status.bossStagesLeft === 0);

  const tryWin = (banner) => {
    if (trainsLeft > 0 || ships.size > 0 || (canWin && !canWin())) return;
    const status = ctx.encounters.status();
    if (!bossDone(status)) return;
    const cleared = status.toSpawn === 0 && status.live === 0 && !factories.some(factory => factory.alive);
    if ((rules.baseToWin && baseDown) || (rules.clearToWin && cleared)) {
      ctx.finish({ outcome: 'victory', banner: victoryBanner || banner });
    }
  };

  const callBoss = () => {
    if (!rules.bossOnClear || ctx.encounters.status().bossSpawned) return false;
    ctx.enemies.spawnBoss();
    return true;
  };

  ctx.events.on('enemy:killed', ({ enemy }) => tryWin(enemy.boss ? BOSS_DOWN : rules.victoryBanner));

  ctx.events.on('encounters:cleared', () => {
    if (!callBoss()) tryWin(rules.victoryBanner);
  });

  ctx.events.on('factory:destroyed', () => {
    if (!rules.clearToWin || factories.some(factory => factory.alive)) return;
    const status = ctx.encounters.status();
    if (!status.live && !status.toSpawn && !callBoss()) tryWin(rules.victoryBanner);
  });

  ctx.events.on('enemyBase:destroyed', () => {
    baseDown = true;
    if (callBoss()) ctx.hud.banner(CORE_DOWN, 4);
    else tryWin(rules.victoryBanner);
  });

  ctx.events.on('base:destroyed', () => {
    if (rules.defeatOnBaseLoss) ctx.finish({ outcome: 'defeat', reason: rules.baseLostBanner });
  });

  ctx.events.on('train:destroyed', ({ defeatOnLoss }) => {
    if (defeatOnLoss) ctx.finish({ outcome: 'defeat', reason: TRAIN_LOST });
  });

  ctx.events.on('train:wrecked', ({ requiredForVictory }) => {
    if (!requiredForVictory) return;
    trainsLeft--;
    tryWin(rules.victoryBanner);
  });

  ctx.events.on('ship:destroyed', ({ id }) => {
    if (!ships.delete(id)) return;
    tryWin(BOSS_DOWN);
  });

  ctx.encounters.start(factoryWaves ? { factoryWaves } : undefined);
  return () => tryWin(rules.victoryBanner);
}
