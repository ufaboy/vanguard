import test from 'node:test';
import assert from 'node:assert/strict';
import { isAutonomous, resolveBehaviorMode } from '../public/src/sim/behavior/index.js';
import { checkMapDefeat, checkMapVictory, resolveMapRules } from '../public/src/game/mapRules.js';
import { equipAbilities, performAbilitySpecial } from '../public/src/game/abilities/index.js';
import { MINE_LAYER } from '../public/src/game/abilities/mine-layer.js';
import { PlayerController } from '../public/src/game/engine/player-controller.js';
import { TankGameEngine } from '../public/src/game/engine/engineCore.js';

test('behavior modes: default is autonomous, actor is a puppet, unknown modes throw', () => {
  assert.equal(resolveBehaviorMode().id, 'default');
  assert.equal(isAutonomous({ behaviorMode: resolveBehaviorMode('default') }), true);
  assert.equal(isAutonomous({ behaviorMode: resolveBehaviorMode('actor') }), false);
  assert.equal(isAutonomous({}), true, 'tanks without a mode run their own AI');
  assert.throws(() => resolveBehaviorMode('puppet'), /Unknown behavior mode/);
});

test('map rules: disableVictory / disableDefeat keep a staged map running', () => {
  const allClear = { enemiesRemainingToSpawn: 0, activeEnemiesCount: 0, bossDefeated: true };
  const normal = resolveMapRules({ gameMode: 'extermination', rules: { spawnSectorBossOnClear: false } });
  assert.equal(checkMapVictory(normal, allClear).isVictory, true);

  const staged = resolveMapRules({
    gameMode: 'extermination',
    rules: { spawnSectorBossOnClear: false, disableVictory: true, disableDefeat: true },
  });
  assert.equal(checkMapVictory(staged, allClear).isVictory, false);

  const baseLost = { playerHp: 10, baseAlive: false };
  const defense = resolveMapRules({ gameMode: 'base_defense' });
  assert.equal(checkMapDefeat(defense, baseLost).isDefeat, true);
  const stagedDefense = resolveMapRules({ gameMode: 'base_defense', rules: { disableDefeat: true } });
  assert.equal(checkMapDefeat(stagedDefense, baseLost).isDefeat, false);
});

function mineGame() {
  const planted = [];
  return {
    planted,
    mines: [],
    grid: [],
    worldToGrid: () => ({ row: 0, col: 0 }),
    plantMineAt(x, z) {
      planted.push({ x, z });
      this.mines.push({ x, z, mapMine: false });
    },
  };
}

test('set_mine scenario command drops a mine behind the hull, spends ammo, respects the map limit', () => {
  const game = mineGame();
  const tank = { id: 1, x: 4, z: 6, hullAngle: 0, brain: null, actions: [] };
  equipAbilities(tank, ['mineLayer'], game);
  const ammo = tank.minesRemaining;
  assert.ok(ammo > 0);

  assert.equal(performAbilitySpecial(tank, game, 'set_mine'), true);
  assert.equal(tank.minesRemaining, ammo - 1);
  assert.deepEqual(game.planted[0], { x: tank.x, z: tank.z - MINE_LAYER.DROP_OFFSET });

  assert.equal(performAbilitySpecial(tank, game, 'build_brick'), false, 'a minelayer cannot build');

  game.mines = Array.from({ length: MINE_LAYER.MAP_LIMIT }, () => ({ mapMine: false }));
  const before = tank.minesRemaining;
  assert.equal(performAbilitySpecial(tank, game, 'set_mine'), false, 'no mine past the map limit');
  assert.equal(tank.minesRemaining, before);

  tank.minesRemaining = 0;
  game.mines = [];
  assert.equal(performAbilitySpecial(tank, game, 'set_mine'), false, 'no mine without ammunition');
});

test('repair_ally scenario command welds a damaged ally in range', () => {
  const engineer = { id: 1, x: 0, z: 0, hullAngle: 0, actions: [] };
  const ally = { id: 2, x: 1, z: 0, hp: 10, maxHp: 40, subsystems: null };
  const game = { enemies: [engineer, ally], spawnSparks() {} };
  equipAbilities(engineer, ['engineerSupport'], game);

  assert.equal(performAbilitySpecial(engineer, game, 'repair_ally'), true);
  assert.ok(ally.hp > 10 && ally.hp <= ally.maxHp);
  assert.equal(performAbilitySpecial(engineer, game, 'set_mine'), false, 'an engineer has no mines');
});

test('player HP floor: damage never takes the player below the configured share', () => {
  const engine = {
    playerHp: 50,
    playerMaxHp: 50,
    playerHpFloorRatio: 0.3,
    repairKitCount: 0,
    screenShake: 0,
  };
  const controller = new PlayerController(engine);
  controller.damagePlayer(1000, null, 'fire');
  assert.equal(engine.playerHp, engine.playerMaxHp * engine.playerHpFloorRatio);

  engine.playerHpFloorRatio = 0;
  engine.playerHp = 50;
  controller.damagePlayer(10, null, 'fire');
  assert.equal(engine.playerHp, 40, 'without a floor damage applies in full');
});

test('persistence off: the engine hands out no browser storage', () => {
  assert.equal(TankGameEngine.prototype.getStorage.call({ persistence: false }, 'local'), null);
  assert.equal(TankGameEngine.prototype.getStorage.call({ persistence: false }, 'session'), null);
});
