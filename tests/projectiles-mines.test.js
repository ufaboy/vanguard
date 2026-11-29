import test from 'node:test';
import assert from 'node:assert/strict';
import { ProjectilesController } from '../public/src/game/engine/projectiles.js';

test('ATGM flying over chain-detonating mines does not crash when mines array shrinks', () => {
  const mines = [
    { x: 0, z: 0 },
    { x: 0.2, z: 0 },
    { x: 0.4, z: 0 },
  ];
  let detonatedCount = 0;
  let mineShotsRecorded = 0;

  const engine = {
    elapsed: 1,
    halfArena: 40,
    grid: [],
    enemies: [],
    mines,
    defenseTurrets: [],
    projectiles: [
      {
        x: 0,
        y: 0.85,
        z: 0,
        vx: 0,
        vz: 1,
        speed: 1,
        fromPlayer: true,
        isMissile: true,
        life: 5,
        damage: 30,
        penetration: 50,
        mesh: { position: { set() {} }, rotation: { set() {} } },
      },
    ],
    playerHp: 22,
    playerX: -10,
    playerZ: -10,
    lerpAngle: (a) => a,
    emitProjectileTrail: () => {},
    tryBossApsIntercept: () => false,
    tryTurretApsIntercept: () => false,
    fx: {},
    worldToGrid: () => ({ row: 0, col: 0 }),
    getCellAt: () => null,
    isOutOfBounds: () => false,
    detonateMine(index) {
      const m = this.mines[index];
      if (!m) return;
      this.mines.splice(index, 1);
      detonatedCount++;
      // Simulate chain detonation removing adjacent mines from the array.
      for (let i = this.mines.length - 1; i >= 0; i--) {
        if (Math.hypot(this.mines[i].x - m.x, this.mines[i].z - m.z) <= 1.0) {
          this.detonateMine(i);
          i = Math.min(i, this.mines.length);
        }
      }
    },
    medalTracker: {
      recordMineShot() {
        mineShotsRecorded++;
      },
    },
    removeProjectile(idx) {
      this.projectiles.splice(idx, 1);
    },
  };

  const controller = new ProjectilesController(engine);
  assert.doesNotThrow(() => controller.updateProjectiles(0.016));
  assert.equal(mines.length, 0);
  assert.equal(detonatedCount, 3);
  assert.equal(mineShotsRecorded, 1);
});
