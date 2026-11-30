import test from 'node:test';
import assert from 'node:assert/strict';
import { EnemyAiController } from '../public/src/game/engine/enemy-ai.js';
import { ENEMY_VISIBILITY, PLAYER_UPGRADES, UPGRADE } from '../public/src/game/constants.js';
import { EnemyClass } from '../public/src/game/types.js';
import { resolveHardModeMissileGuidance } from '../public/src/sim/atgm.js';
import { TileType } from '../public/src/game/terrains/surfaces.js';
import { GRID_SIZE, TILE_SIZE } from '../public/src/game/levels.js';

function createVisibilityEngine({ radarLevel = 1, jammerActive = false } = {}) {
  const grid = Array.from({ length: GRID_SIZE }, (_, r) =>
    Array.from({ length: GRID_SIZE }, (_, c) => ({
      row: r,
      col: c,
      type: TileType.EMPTY,
      surface: TileType.EMPTY,
      object: null,
    }))
  );
  const wallCol = Math.floor((2 + (GRID_SIZE * TILE_SIZE) / 2) / TILE_SIZE);
  const centerRow = Math.floor((GRID_SIZE * TILE_SIZE) / 2 / TILE_SIZE);
  grid[centerRow][wallCol].type = TileType.BRICK;

  return {
    hardMode: true,
    playerX: 0,
    playerZ: 0,
    baseAlive: false,
    jammerActive,
    effectiveUpgrades: { [UPGRADE.RADAR]: radarLevel },
    grid,
    enemies: [],
    isPointRevealedByReconDrone: () => false,
    isSegmentInSmoke: () => false,
  };
}

test('isEnemyVisibleToPlayer includes radar through-obstacle reveal matching player visibility', () => {
  const proxRadius = ENEMY_VISIBILITY.PLAYER_PROXIMITY_RADIUS_CELLS * TILE_SIZE;
  const radarLvl = PLAYER_UPGRADES[UPGRADE.RADAR].length;
  const radarCells = PLAYER_UPGRADES[UPGRADE.RADAR][radarLvl - 1].throughObstacleCells;
  const distInside = radarCells * TILE_SIZE - 0.5;
  assert.ok(distInside > proxRadius, 'Expected top radar tier to exceed proximity sight radius');

  const engine = createVisibilityEngine({ radarLevel: radarLvl, jammerActive: false });
  const ai = new EnemyAiController(engine);
  const hiddenBehindWall = {
    hp: 10,
    x: distInside,
    z: 0,
    enemyClass: EnemyClass.STANDARD,
  };
  const stealthBehindWall = {
    hp: 10,
    x: distInside,
    z: 0,
    enemyClass: EnemyClass.STEALTH,
    stealthRevealTimer: 0,
  };

  assert.equal(ai.hasPlayerLineOfSight(hiddenBehindWall), false);
  assert.equal(ai.isEnemyVisibleToPlayer(hiddenBehindWall), true);
  assert.equal(ai.isEnemyVisibleToPlayer(stealthBehindWall), true);

  engine.jammerActive = true;
  assert.equal(ai.isEnemyVisibleToPlayer(hiddenBehindWall), false);
  assert.equal(ai.isEnemyVisibleToPlayer(stealthBehindWall), false);
});

test('Hard Mode ATGM seeker does not re-acquire enemies hidden from the player', () => {
  const hiddenStandard = { hp: 10, x: 5, z: 0, enemyClass: EnemyClass.STANDARD };
  const visibleStandard = { hp: 10, x: 8, z: 0, enemyClass: EnemyClass.STANDARD };
  const missile = {
    x: 4,
    z: 0,
    targetEnemy: null,
    targetBase: false,
    lastKnownTarget: { x: 4, z: 0 },
  };

  const guidance = resolveHardModeMissileGuidance(missile, {
    enemies: [hiddenStandard, visibleStandard],
    isEnemyVisible: (e) => e === visibleStandard,
    seekRadiusWorld: 10,
  });

  assert.equal(missile.targetEnemy, visibleStandard);
  assert.equal(guidance.x, visibleStandard.x);
  assert.equal(guidance.z, visibleStandard.z);
});
