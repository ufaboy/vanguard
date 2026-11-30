import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import {
  CIVILIAN_CAR_EXPLOSION,
  computeTankStats,
} from '../public/src/game/constants.js';
import { TANK_CONFIGS, TANK_TYPES } from '../public/src/game/vehicles/tanks.js';
import { TerrainDestructionController } from '../public/src/game/engine/terrain-destruction.js';
import { ProjectilesController } from '../public/src/game/engine/projectiles.js';

function createCarTestHarness({ playerHp = 22, playerArmor = 0, enemies = [], props = [] } = {}) {
  const playerHits = [];
  const enemyHits = [];
  const createdProps = [];
  const addedMeshes = [];
  const removedMeshes = [];

  const engine = {
    playerX: 0,
    playerZ: 0,
    playerHp,
    playerHullAngle: 0,
    playerStats: { armor: playerArmor, directionalArmor: false },
    enemies,
    crushableProps: props,
    screenShake: 0,
    mapGroup: {
      add(m) {
        addedMeshes.push(m);
      },
      remove(m) {
        removedMeshes.push(m);
      },
    },
    modelFactory: {
      createCrushableProp(kind, theme, seed) {
        createdProps.push({ kind, theme, seed });
        const g = new THREE.Group();
        g.userData.propKind = kind;
        return g;
      },
    },
    fx: {},
    damagePlayer(dmg, componentHit, sourceWeapon) {
      this.playerHp = Math.max(0, this.playerHp - dmg);
      playerHits.push({ dmg, componentHit, sourceWeapon });
    },
    damageEnemy(enemy, dmg, hitMeta) {
      enemy.hp = Math.max(0, enemy.hp - dmg);
      enemyHits.push({ enemy, dmg, hitMeta });
    },
  };

  const terrainDestruction = new TerrainDestructionController(engine);
  engine.terrainDestruction = terrainDestruction;

  return {
    engine,
    terrainDestruction,
    playerHits,
    enemyHits,
    createdProps,
    addedMeshes,
    removedMeshes,
  };
}

test('CIVILIAN_CAR_EXPLOSION.DAMAGE equals half of SCOUT maxHP', () => {
  const scoutCfg = TANK_CONFIGS[TANK_TYPES.SCOUT];
  const scoutMaxHp = computeTankStats(scoutCfg.loadout, scoutCfg.base).maxHP;
  assert.equal(CIVILIAN_CAR_EXPLOSION.DAMAGE, Math.max(1, Math.round(scoutMaxHp * 0.5)));
});

test('Driving into a car explodes it for half SCOUT HP, leaves a persistent car_wreck, and crushes normal props', () => {
  const carMesh = new THREE.Group();
  const fenceMesh = new THREE.Group();
  const carProp = {
    kind: 'car',
    row: 5,
    col: 6,
    x: 0.4,
    z: 0,
    rotation: 90,
    theme: 'urban',
    seed: 123,
    alive: true,
    mesh: carMesh,
  };
  const fenceProp = {
    kind: 'fence',
    row: 5,
    col: 7,
    x: 0.6,
    z: 0,
    rotation: 0,
    theme: 'urban',
    seed: 45,
    alive: true,
    mesh: fenceMesh,
  };
  const nearbyEnemy = {
    hp: 20,
    x: 1.0,
    z: 0,
    hullAngle: 0,
    stats: { armor: 0, directionalArmor: false },
  };

  const {
    engine,
    terrainDestruction,
    playerHits,
    enemyHits,
    createdProps,
    removedMeshes,
  } = createCarTestHarness({
    playerHp: 22,
    playerArmor: 0,
    enemies: [nearbyEnemy],
    props: [carProp, fenceProp],
  });

  terrainDestruction.crushPropsNear(0, 0, 0.95);

  assert.equal(playerHits.length, 1);
  assert.equal(playerHits[0].dmg, CIVILIAN_CAR_EXPLOSION.DAMAGE);
  assert.equal(playerHits[0].sourceWeapon, 'CIVILIAN_CAR');

  assert.equal(enemyHits.length, 1);
  assert.equal(enemyHits[0].dmg, CIVILIAN_CAR_EXPLOSION.DAMAGE);

  assert.equal(carProp.kind, 'car_wreck');
  assert.equal(carProp.alive, true);
  assert.equal(carProp.mesh.rotation.y, (90 * Math.PI) / 180);
  assert.deepEqual(createdProps, [{ kind: 'car_wreck', theme: 'urban', seed: 123 }]);
  assert.ok(removedMeshes.includes(carMesh));

  assert.equal(fenceProp.alive, false);
  assert.equal(engine.crushableProps.length, 1);
  assert.equal(engine.crushableProps[0], carProp);

  terrainDestruction.crushPropsNear(0.4, 0, 5.0);
  assert.equal(playerHits.length, 1);
  assert.equal(engine.crushableProps.length, 1);
  assert.equal(carProp.kind, 'car_wreck');
  assert.equal(carProp.alive, true);
});

test('Nearby car props chain-detonate without infinite recursion', () => {
  const carA = { kind: 'car', x: 0, z: 0, rotation: 0, theme: 'urban', seed: 1, alive: true, mesh: null };
  const carB = { kind: 'car', x: 1.5, z: 0, rotation: 180, theme: 'urban', seed: 2, alive: true, mesh: null };

  const { terrainDestruction, playerHits } = createCarTestHarness({
    playerHp: 50,
    props: [carA, carB],
  });

  terrainDestruction.explodeCarProp(carA);

  assert.equal(carA.kind, 'car_wreck');
  assert.equal(carB.kind, 'car_wreck');
  assert.equal(playerHits.length, 2);
});

test('Projectiles hit intact cars and detonate them, while passing over car wrecks', () => {
  const carProp = {
    kind: 'car',
    x: 2,
    z: 0,
    rotation: 0,
    theme: 'urban',
    seed: 7,
    alive: true,
    mesh: null,
  };
  const wreckProp = {
    kind: 'car_wreck',
    x: 6,
    z: 0,
    rotation: 0,
    theme: 'urban',
    seed: 8,
    alive: true,
    mesh: null,
  };

  const { engine, terrainDestruction } = createCarTestHarness({
    playerHp: 22,
    props: [carProp, wreckProp],
  });
  engine.playerX = -20;
  engine.playerZ = -20;
  engine.grid = [];
  engine.mines = [];
  engine.defenseTurrets = [];
  engine.worldToGrid = () => ({ row: 0, col: 0 });
  engine.lerpAngle = (a) => a;
  engine.emitProjectileTrail = () => {};
  engine.tryBossApsIntercept = () => false;
  engine.removeProjectile = (idx) => engine.projectiles.splice(idx, 1);
  engine.projectiles = [
    {
      x: 1.9,
      z: 0,
      vx: 10,
      vz: 0,
      speed: 10,
      radius: 0.14,
      fromPlayer: true,
      life: 2,
      damage: 20,
      penetration: 0,
      mesh: { position: { set() {} }, rotation: { set() {} } },
    },
    {
      x: 5.9,
      z: 0,
      vx: 10,
      vz: 0,
      speed: 10,
      radius: 0.14,
      fromPlayer: true,
      life: 2,
      damage: 20,
      penetration: 0,
      mesh: { position: { set() {} }, rotation: { set() {} } },
    },
  ];

  const projectilesCtrl = new ProjectilesController(engine);
  projectilesCtrl.updateProjectiles(0.016);

  assert.equal(carProp.kind, 'car_wreck');
  assert.equal(wreckProp.kind, 'car_wreck');
  assert.equal(engine.projectiles.length, 1);
  assert.ok(engine.projectiles[0].x > 5.9);
  assert.ok(terrainDestruction);
});

test('Tank ramming a car tosses the wreck onto an adjacent free side cell and animates flight', () => {
  const TILE = 2;
  const GRID = 40;
  const grid = Array.from({ length: GRID }, (_, r) =>
    Array.from({ length: GRID }, (_, c) => ({
      row: r,
      col: c,
      type: 'empty',
      surface: 'road',
      object: null,
    }))
  );
  const gridToWorld = (r, c) => ({ x: (c - 10) * TILE, z: (r - 10) * TILE });
  const worldToGrid = (x, z) => ({
    row: Math.round(z / TILE) + 10,
    col: Math.round(x / TILE) + 10,
  });

  const carProp = {
    kind: 'car',
    row: 10,
    col: 10,
    x: 0,
    z: 0,
    rotation: 0,
    theme: 'urban',
    seed: 10,
    alive: true,
    mesh: new THREE.Group(),
  };

  const { engine, terrainDestruction } = createCarTestHarness({
    playerHp: 22,
    props: [carProp],
  });
  engine.grid = grid;
  engine.gridToWorld = gridToWorld;
  engine.worldToGrid = worldToGrid;
  engine.playerX = -0.1;
  engine.playerZ = -0.5;

  terrainDestruction.crushPropsNear(engine.playerX, engine.playerZ, 0.95, {
    rammerAngle: 0,
    rammerX: engine.playerX,
    rammerZ: engine.playerZ,
  });

  assert.equal(carProp.kind, 'car_wreck');
  assert.equal(carProp.alive, true);
  assert.equal(carProp.row, 10);
  assert.equal(carProp.col, 11);
  assert.equal(carProp.x, 2);
  assert.equal(carProp.z, 0);
  assert.equal(engine.pendingWreckFlights.length, 1);

  terrainDestruction.updateCarWreckFlights(0.35);
  assert.equal(engine.pendingWreckFlights.length, 0);
  assert.equal(carProp.mesh.position.x, 2);
  assert.equal(carProp.mesh.position.y, 0);
  assert.equal(carProp.mesh.position.z, 0);
});

test('Tank ramming a car spawns no wreck when no adjacent side cell is free', () => {
  const TILE = 2;
  const GRID = 40;
  const grid = Array.from({ length: GRID }, (_, r) =>
    Array.from({ length: GRID }, (_, c) => ({
      row: r,
      col: c,
      type: 'brick',
      surface: 'empty',
      object: 'brick',
    }))
  );
  for (const r of [9, 10, 11]) {
    grid[r][10].type = 'empty';
    grid[r][10].object = null;
  }
  const gridToWorld = (r, c) => ({ x: (c - 10) * TILE, z: (r - 10) * TILE });
  const worldToGrid = (x, z) => ({
    row: Math.round(z / TILE) + 10,
    col: Math.round(x / TILE) + 10,
  });

  const carProp = {
    kind: 'car',
    row: 10,
    col: 10,
    x: 0,
    z: 0,
    rotation: 0,
    theme: 'urban',
    seed: 10,
    alive: true,
    mesh: new THREE.Group(),
  };

  const { engine, terrainDestruction } = createCarTestHarness({
    playerHp: 22,
    props: [carProp],
  });
  engine.grid = grid;
  engine.gridToWorld = gridToWorld;
  engine.worldToGrid = worldToGrid;
  engine.playerX = 0;
  engine.playerZ = -0.5;

  terrainDestruction.crushPropsNear(engine.playerX, engine.playerZ, 0.95, {
    rammerAngle: 0,
    rammerX: engine.playerX,
    rammerZ: engine.playerZ,
  });

  assert.equal(carProp.alive, false);
  assert.equal(engine.crushableProps.length, 0);
});
