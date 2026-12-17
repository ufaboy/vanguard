import { blastRepairStations, hitStationArm } from './repair-station-hits.js';
import * as THREE from 'three';
import { computeBallisticLaunch, determineHitAspect, resolveArmorHit } from '../../sim/ballistics.js';
import {
  resolveHardModeMissileGuidance,
  resolveNormalModeMissileGuidance,
} from '../../sim/atgm.js';
import { HULL_CATALOG, TURRET_CATALOG } from '../../sim/catalog.js';
import {
  applyEnemyDirectionalSubsystemDamage,
  applySubsystemDamage,
} from '../../sim/subsystems.js';
import {
  JAMMER_ECM,
  computeJammedMissileTarget,
  isPointWithinJammerRadius,
} from '../../sim/jammer.js';
import {
  BULLET_POWER,
  CIVILIAN_CAR_EXPLOSION,
  DURABILITY,
  ENEMY_MISSILE,
  FLAME_STREAM,
  INFERNO,
  MISSILE,
  PROJECTILE_BALLISTICS,
  TANK_HIT_RADIUS,
  computeEffectiveDamage,
} from '../constants.js';
import { animateMissileVisual, createMissileVisual, createProjectileVisual } from '../effects/index.js';
import { GRID_SIZE, SECTORS, TILE_SIZE } from '../levels.js';
import { sound } from '../sound.js';
import { breachEntryOffset } from '../terrains/breach-models.js';
import { EnemyClass, GameStatus, TileType, checkMapVictory } from '../types.js';
import { t } from '../../i18n/index.js';

const MISSILE_CRUISE_Y = 5.0;
const MISSILE_START_Y = 1.45;
const MISSILE_IMPACT_Y = 0.85;
const MISSILE_VLS_EJECT_SEC = 0.22;
const MISSILE_LAUNCH_TOTAL_SEC = 0.50;
const MISSILE_DIVE_DIST = 3.0;
const MISSILE_MAX_DIVE_PITCH = 1.26;
const LANDMARK_LOOKAHEAD = 8.0;
const LANDMARK_CLEARANCE = 1.2;
const LANDMARK_TILES = new Set([TileType.LANDMARK]);
const ENEMY_MISSILE_BLOCKERS = new Set([
  TileType.BRICK,
  TileType.CONCRETE,
  TileType.HOUSE_1,
  TileType.HOUSE_2,
  TileType.LANDMARK,
  TileType.WATER_TOWER,
  TileType.CONTAINER,
  TileType.RAIL_CAR,
  TileType.LOCOMOTIVE,
]);

/** Returns true if any cell near (wx, wz) belongs to `tileSet`. */
function isNearTileSet(engine, wx, wz, tileSet, clearance, ignoreStructure = null) {
  if (!engine.grid || !engine.worldToGrid) return false;
  for (const [ox, oz] of [[0, 0], [clearance, 0], [-clearance, 0], [0, clearance], [0, -clearance]]) {
    const { row, col } = engine.worldToGrid(wx + ox, wz + oz);
    const cell = engine.grid[row]?.[col];
    if (ignoreStructure && cell?.worldStructure === ignoreStructure) continue;
    if (tileSet.has(cell?.type)) return true;
  }
  return false;
}

/** True when a ray along `angle` hits a tile in `tileSet` within `maxDist` world units. */
function rayHitsTileSet(engine, x, z, angle, maxDist, tileSet, clearance, ignoreStructure = null) {
  const dx = Math.sin(angle);
  const dz = Math.cos(angle);
  for (let d = 1.0; d <= maxDist; d += 1.0) {
    if (isNearTileSet(engine, x + dx * d, z + dz * d, tileSet, clearance, ignoreStructure)) return true;
  }
  return false;
}

/** Steers `desiredAngle` left or right around blocking tiles while staying as close as possible to the target bearing. */
function avoidTileHeading(engine, x, z, curAngle, desiredAngle, tileSet, lookahead, clearance, ignoreStructure = null) {
  if (!engine.grid || !engine.worldToGrid) return desiredAngle;
  if (!rayHitsTileSet(engine, x, z, desiredAngle, lookahead, tileSet, clearance, ignoreStructure) &&
      !rayHitsTileSet(engine, x, z, curAngle, lookahead * 0.6, tileSet, clearance, ignoreStructure)) {
    return desiredAngle;
  }
  const offsets = [0.3, 0.55, 0.85, 1.15, 1.45, 1.8];
  for (const off of offsets) {
    const left = desiredAngle + off;
    const right = desiredAngle - off;
    const leftOk = !rayHitsTileSet(engine, x, z, left, lookahead, tileSet, clearance, ignoreStructure);
    const rightOk = !rayHitsTileSet(engine, x, z, right, lookahead, tileSet, clearance, ignoreStructure);
    if (leftOk && rightOk) {
      const diffL = Math.abs(Math.atan2(Math.sin(left - curAngle), Math.cos(left - curAngle)));
      const diffR = Math.abs(Math.atan2(Math.sin(right - curAngle), Math.cos(right - curAngle)));
      return diffL <= diffR ? left : right;
    }
    if (leftOk) return left;
    if (rightOk) return right;
  }
  return desiredAngle;
}

/** Steers `desiredAngle` left or right around tall landmarks while staying as close as possible to the target bearing. */
function avoidLandmarkHeading(engine, x, z, curAngle, desiredAngle, ignoreStructure = null) {
  return avoidTileHeading(engine, x, z, curAngle, desiredAngle, LANDMARK_TILES, LANDMARK_LOOKAHEAD, LANDMARK_CLEARANCE, ignoreStructure);
}

/** Steps 3D position, speed profile, and pitch for player ATGM: vertical cold launch, cruise at 5.0, and ~70° terminal dive. */
function stepPlayerMissileFlight(p, targetX, targetZ, hasTarget, dt, targetY = MISSILE_IMPACT_Y) {
  p.age = (p.age || 0) + dt;
  p.yaw = p.yaw ?? Math.atan2(p.vx, p.vz);
  const prevY = p.flightY ?? MISSILE_START_Y;

  let curSpeed = p.speed;
  if (p.age < MISSILE_VLS_EJECT_SEC) {
    curSpeed = p.speed * THREE.MathUtils.lerp(0.45, 0.6, p.age / MISSILE_VLS_EJECT_SEC);
  } else if (p.age < MISSILE_LAUNCH_TOTAL_SEC) {
    const t = (p.age - MISSILE_VLS_EJECT_SEC) / (MISSILE_LAUNCH_TOTAL_SEC - MISSILE_VLS_EJECT_SEC);
    const smooth = t * t * (3 - 2 * t);
    curSpeed = p.speed * THREE.MathUtils.lerp(0.6, 1.0, smooth);
  }

  const horizDist = Math.hypot(targetX - p.x, targetZ - p.z);
  let desiredPitch;
  if (p.guidanceLost) {
    desiredPitch = 0.4;
  } else if (p.age < MISSILE_VLS_EJECT_SEC) {
    if (p.age < 0.15) {
      desiredPitch = -Math.PI / 2;
    } else {
      const tiltT = (p.age - 0.15) / (MISSILE_VLS_EJECT_SEC - 0.15);
      desiredPitch = THREE.MathUtils.lerp(-Math.PI / 2, -1.35, tiltT);
    }
  } else if (hasTarget && targetY > 2.5) {
    desiredPitch = THREE.MathUtils.clamp(
      Math.atan2(-(targetY - prevY), Math.max(0.5, horizDist)),
      -1.2,
      1.2
    );
  } else if (hasTarget && (p._inTerminalDive || horizDist <= MISSILE_DIVE_DIST)) {
    p._inTerminalDive = true;
    const rawDive = Math.atan2(-(targetY - prevY), Math.max(0.25, horizDist));
    const diveBias = THREE.MathUtils.clamp(1 - horizDist / MISSILE_DIVE_DIST, 0, 1);
    const targetDive = THREE.MathUtils.lerp(rawDive, 1.22, diveBias * 0.65);
    desiredPitch = THREE.MathUtils.clamp(targetDive, 0.35, MISSILE_MAX_DIVE_PITCH);
  } else {
    const altErr = MISSILE_CRUISE_Y - prevY;
    desiredPitch = THREE.MathUtils.clamp(-Math.atan2(altErr, 1.6), -Math.PI / 2, 0.25);
  }

  const slew = p._inTerminalDive ? 12 : 9;
  p.pitch = THREE.MathUtils.lerp(p.pitch ?? -Math.PI / 2, desiredPitch, Math.min(1, dt * slew));
  const cosP = Math.cos(p.pitch);
  const sinP = Math.sin(p.pitch);
  const horizSpeed = Math.max(0.01, curSpeed * Math.max(0, cosP));
  p.vx = Math.sin(p.yaw) * horizSpeed;
  p.vz = Math.cos(p.yaw) * horizSpeed;
  p.vy = -curSpeed * sinP;
  p.x += p.vx * dt;
  p.z += p.vz * dt;
  const nextY = Math.max(MISSILE_IMPACT_Y, prevY + p.vy * dt);
  p.flightY = nextY;
  if (p.mesh) {
    p.mesh.rotation.order = 'YXZ';
    p.mesh.rotation.y = p.yaw;
    p.mesh.rotation.x = p.pitch;
  }
  return nextY;
}

/** Where shell `p` met the wall of `cell`, so the hit is reported on the face it struck. */
function wallEntryPoint(engine, cell, p) {
  const centre = engine.gridToWorld(cell.row, cell.col);
  const entry = breachEntryOffset(p.x - centre.x, p.z - centre.z, p.vx, p.vz);
  return { x: centre.x + entry.dx, z: centre.z + entry.dz };
}

/** Applies a short hull-local pitch/roll rock impulse on a penetrating tank hit. */
function applyHullRockImpulse(target, hullAngle, vx, vz, isHeavy, xKey, zKey) {
  if (!target) return;
  const speed = Math.hypot(vx || 0, vz || 0);
  if (!(speed > 0)) return;
  const dx = vx / speed;
  const dz = vz / speed;
  const cos = Math.cos(hullAngle || 0);
  const sin = Math.sin(hullAngle || 0);
  const localX = dx * cos - dz * sin;
  const localZ = dx * sin + dz * cos;
  const amp = isHeavy ? 0.085 : 0.05;
  const clampRock = (v) => Math.max(-0.11, Math.min(0.11, v));
  target[xKey] = clampRock((target[xKey] || 0) + localZ * amp);
  target[zKey] = clampRock((target[zKey] || 0) - localX * amp);
}

const HOMING_SEEKER_HALF_ANGLE = Math.PI * 0.55;
const PLAYER_ATGM_CLOSE_SEEKER_DIST = 5.5;
const PLAYER_ATGM_MAX_POST_ACQUIRE_TURN = Math.PI * 1.15;

/**
 * Steers a homing missile toward `(tx, tz)` while the target remains within its
 * forward seeker cone; drops homing lock on overshoot so missed missiles fly
 * straight past instead of orbiting the target.
 */
function steerHomingProjectile(engine, p, tx, tz, dt, turnGain = ENEMY_MISSILE.TURN_RATE, { avoidObstacles = false } = {}) {
  const curAngle = Math.atan2(p.vx, p.vz);
  const targetAngle = Math.atan2(tx - p.x, tz - p.z);
  const diff = Math.atan2(Math.sin(targetAngle - curAngle), Math.cos(targetAngle - curAngle));
  if (Math.abs(diff) > HOMING_SEEKER_HALF_ANGLE) {
    p.isHoming = false;
    return;
  }
  const steeredAngle = avoidObstacles
    ? avoidTileHeading(
        engine,
        p.x,
        p.z,
        curAngle,
        targetAngle,
        ENEMY_MISSILE_BLOCKERS,
        ENEMY_MISSILE.OBSTACLE_LOOKAHEAD,
        ENEMY_MISSILE.OBSTACLE_CLEARANCE
      )
    : targetAngle;
  const nextAngle = engine.lerpAngle(curAngle, steeredAngle, turnGain * dt);
  p.vx = Math.sin(nextAngle) * p.speed;
  p.vz = Math.cos(nextAngle) * p.speed;
  p.mesh.rotation.y = nextAngle;
}

/** Manages projectiles, homing missiles, trails, impact resolution, and laser fadeout. */
export class ProjectilesController {
  constructor(engine) {
    this.engine = engine;
  }

  /** Shell spawn point `dist` along (dirX, dirZ) from a tank centre, shifted sideways by. */
  traceMuzzle(x, z, dirX, dirZ, dist, fromPlayer, latX = 0, latZ = 0) {
    const { engine } = this;
    const STEP = 0.2;
    const MIN = 0.6;
    let safeX = x + dirX * MIN + latX;
    let safeZ = z + dirZ * MIN + latZ;
    for (let t = MIN; t <= dist + 1e-6; t += STEP) {
      const px = x + dirX * t + latX;
      const pz = z + dirZ * t + latZ;
      if (engine.checkTankWallCollision(px, pz, 0.05, true)) return { x: safeX, z: safeZ };
      if (fromPlayer) {
        if (
          engine.enemies.some(
            (en) => Math.hypot(en.x - px, en.z - pz) <= (en.hitRadius ?? TANK_HIT_RADIUS.DEFAULT)
          )
        ) {
          return { x: px, z: pz };
        }
      } else if (Math.hypot(engine.playerX - px, engine.playerZ - pz) <= TANK_HIT_RADIUS.PLAYER) {
        return { x: px, z: pz };
      }
      safeX = px;
      safeZ = pz;
    }
    return { x: x + dirX * dist + latX, z: z + dirZ * dist + latZ };
  }

  spawnProjectile(
    x,
    z,
    dirX,
    dirZ,
    fromPlayer,
    damage,
    penetration,
    bulletPower,
    speed,
    isHeavy,
    weaponId = null,
    opts = {}
  ) {
    const { engine } = this;
    const isMissile = Boolean(opts.isMissile);
    const isThermobaric = Boolean(opts.isThermobaric);
    const color = isThermobaric ? 0xff4500 : fromPlayer ? 0xffb030 : isHeavy ? 0xff4a2a : 0xff7a1e;
    const radius = isMissile ? 0.22 : isThermobaric ? 0.28 : isHeavy ? 0.19 : 0.14;
    const spawnGroundY = engine.getGroundHeightAt?.(x, z, { ramp: 0.85 }) ?? 0;
    const startFlightY =
      opts.flightY ?? (isMissile ? spawnGroundY + 0.9 : spawnGroundY + PROJECTILE_BALLISTICS.START_Y);
    const isBallistic =
      !isMissile &&
      !opts.isFlame &&
      !opts.targetAlliedAir &&
      !opts.targetEnemyHeli &&
      !(opts.flightDist > 0) &&
      speed > 0;
    const aimX = opts.targetX ?? (fromPlayer ? engine.aimWorld?.x : null);
    const aimZ = opts.targetZ ?? (fromPlayer ? engine.aimWorld?.z : null);
    const aimDist =
      aimX != null && aimZ != null
        ? Math.hypot(aimX - x, aimZ - z)
        : PROJECTILE_BALLISTICS.DEFAULT_ZERO_DIST;
    const ballisticLaunch = isBallistic
      ? computeBallisticLaunch({
          startY: Math.max(0.1, startFlightY - spawnGroundY),
          targetDist: aimDist,
          speed,
          gravity: PROJECTILE_BALLISTICS.GRAVITY,
          maxApexY: PROJECTILE_BALLISTICS.MAX_APEX_Y,
          minZeroDist: PROJECTILE_BALLISTICS.MIN_ZERO_DIST,
        })
      : null;

    const mesh = isMissile
      ? createMissileVisual(fromPlayer ? 'player' : 'enemy', 0.9)
      : createProjectileVisual(color, {
          radius,
          length: isThermobaric ? 0.62 : isHeavy ? 0.5 : 0.38,
          glow: isThermobaric ? 1.55 : isHeavy ? 1.15 : 1,
        });
    mesh.position.set(x, startFlightY, z);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = Math.atan2(dirX, dirZ);
    if (ballisticLaunch) {
      mesh.rotation.x = -Math.atan2(ballisticLaunch.vy, speed);
    }
    engine.fxGroup.add(mesh);

    let soundHandle = null;
    if (isMissile) {
      engine.fx?.missileLaunch?.(x - dirX * 0.35, startFlightY, z - dirZ * 0.35, dirX, dirZ, {
        enemy: !fromPlayer,
        scale: 0.7,
        light: false,
      });
      soundHandle = sound.startMissileLoop?.({ x, z }) ?? null;
    }

    const proj = {
      x,
      z,
      vx: dirX * speed,
      vz: dirZ * speed,
      fromPlayer,
      damage,
      penetration,
      bulletPower,
      speed,
      radius,
      life: isMissile
        ? 3.4
        : ballisticLaunch
        ? Math.max(2.4, ballisticLaunch.groundFlightSec + (spawnGroundY > 0 ? 1.0 : 0.5))
        : 2.4,
      traveled: 0,
      isBallistic,
      vy: ballisticLaunch ? ballisticLaunch.vy : 0,
      gravity: ballisticLaunch ? ballisticLaunch.gravity : 0,
      maxGroundRange: ballisticLaunch ? ballisticLaunch.groundRange : 0,
      isHeavy,
      isMissile,
      isHoming: Boolean(opts.isHoming),
      targetX: opts.targetX ?? null,
      targetZ: opts.targetZ ?? null,
      soundHandle,
      isThermobaric,
      blastCells: opts.blastCells || 0,
      detonateDist: opts.detonateDist || 0,
      flightY: startFlightY,
      startFlightY,
      targetFlightY: opts.targetFlightY ?? startFlightY,
      flightDist: opts.flightDist || 0,
      canHitPlayer: Boolean(opts.canHitPlayer),
      isAirSupport: Boolean(opts.isAirSupport),
      airStrikeId: opts.airStrikeId ?? null,
      targetAlliedAir: opts.targetAlliedAir ?? null,
      targetEnemyHeli: opts.targetEnemyHeli ?? null,
      trainFaction: opts.trainFaction || null,
      sourceShip: opts.sourceShip,
      sourceCargo: opts.sourceCargo,
      aimX,
      aimZ,
      weaponId,
      mesh,
      trailColor: color,
      trailWidth: isThermobaric ? 0.32 : isHeavy ? 0.2 : 0.15,
      trailLife: isThermobaric ? 0.22 : isHeavy ? 0.16 : 0.12,
    };
    if (fromPlayer && !isMissile && !isThermobaric && !opts.trainFaction) {
      const victoryTarget = this.predictVictoryShotTarget(proj);
      if (victoryTarget) {
        proj.isVictoryFpvShot = true;
      }
    }
    engine.projectiles.push(proj);
  }

  /**
   * Predicts at muzzle exit whether a straight-flying player cannon shell will strike and destroy
   * the final enemy tank or Enemy Command Base HQ needed to trigger mission victory.
   * Accounts for enemy velocity during shell flight so shots against moving targets are detected.
   */
  predictVictoryShotTarget(p) {
    const { engine } = this;
    if (
      !engine ||
      engine.status !== GameStatus.PLAYING ||
      engine.modeRules?.noVictoryShot ||
      !engine.activeMapRules ||
      !(p.speed > 0)
    ) {
      return null;
    }

    const sector = SECTORS[engine.currentSectorIndex];
    const canWinByEnemyKill = (() => {
      if (engine.enemiesRemainingToSpawn > 0) return false;
      const aliveEnemies = Array.isArray(engine.enemies)
        ? engine.enemies.filter((e) => e && e.hp > DURABILITY.ZERO_HP)
        : [];
      if (aliveEnemies.length !== 1) return false;
      const lastEnemy = aliveEnemies[0];
      const maxAspectBonus = lastEnemy.enemyClass === EnemyClass.BOSS_TITAN ? 1.0 : 1.35;
      if (lastEnemy.hp - (p.damage ?? 0) * maxAspectBonus > DURABILITY.ZERO_HP) return false;
      const hasPendingBossStage =
        lastEnemy.isBoss &&
        Array.isArray(sector?.bossSequence) &&
        engine.bossStageIndex + 1 < sector.bossSequence.length;
      if (hasPendingBossStage) return false;
      const allSequenceStagesDone =
        !Array.isArray(sector?.bossSequence) ||
        sector.bossSequence.length === 0 ||
        (engine.bossSequenceStarted && engine.bossStageIndex + 1 >= sector.bossSequence.length);
      const victoryRes = checkMapVictory(engine.activeMapRules, {
        enemyBaseDestroyed: !engine.enemyBaseAlive,
        enemiesRemainingToSpawn: 0,
        activeEnemiesCount: 0,
        bossDefeated: allSequenceStagesDone && engine.bossSpawned,
      });
      return Boolean(victoryRes.isVictory);
    })();

    const canWinByBaseDestroy = (() => {
      if (!engine.enemyBaseAlive) return false;
      if ((engine.enemyBaseHp ?? 1) > (p.damage ?? 0)) return false;
      if (engine.activeMapRules.spawnSectorBossOnClear && !engine.bossSpawned) return false;
      const aliveEnemies = Array.isArray(engine.enemies)
        ? engine.enemies.filter((e) => e && e.hp > DURABILITY.ZERO_HP)
        : [];
      const victoryRes = checkMapVictory(engine.activeMapRules, {
        enemyBaseDestroyed: true,
        enemiesRemainingToSpawn: engine.enemiesRemainingToSpawn,
        activeEnemiesCount: aliveEnemies.length,
        bossDefeated: engine.bossSpawned && !aliveEnemies.some((u) => u.isBoss),
      });
      return Boolean(victoryRes.isVictory);
    })();

    if (!canWinByEnemyKill && !canWinByBaseDestroy) return null;

    const halfArena = (GRID_SIZE * TILE_SIZE) / 2;
    const stepDist = 0.25;
    const maxDist =
      p.isBallistic && p.maxGroundRange > 0
        ? Math.min(p.speed * (p.life || 2.4), p.maxGroundRange)
        : p.speed * (p.life || 2.4);
    const dirX = p.vx / p.speed;
    const dirZ = p.vz / p.speed;
    const ebCenter = canWinByBaseDestroy ? engine.getEnemyBaseCenter?.() : null;
    const ebCellCoords = canWinByBaseDestroy ? engine.enemyBaseCell?.() : null;

    const estimateEnemyVelocity = (enemy) => {
      const rawSpd = (enemy.stats?.moveSpeed || 0) * TILE_SIZE;
      if (!(rawSpd > 0)) return { vx: 0, vz: 0 };
      if (enemy.entryTarget) {
        const tx = enemy.entryTarget.x - enemy.x;
        const tz = enemy.entryTarget.z - enemy.z;
        const d = Math.hypot(tx, tz) || 1;
        return { vx: (tx / d) * rawSpd, vz: (tz / d) * rawSpd };
      }
      const moveMag = Math.hypot(enemy.targetDirX || 0, enemy.targetDirZ || 0);
      if (moveMag <= 0.1) return { vx: 0, vz: 0 };
      return {
        vx: Math.sin(enemy.hullAngle || 0) * rawSpd,
        vz: Math.cos(enemy.hullAngle || 0) * rawSpd,
      };
    };

    for (let dist = 0; dist <= maxDist; dist += stepDist) {
      const sx = p.x + dirX * dist;
      const sz = p.z + dirZ * dist;
      if (sx < -halfArena || sx > halfArena || sz < -halfArena || sz > halfArena) {
        return null;
      }

      const { row, col } = engine.worldToGrid ? engine.worldToGrid(sx, sz) : { row: -1, col: -1 };
      const cell = engine.grid?.[row]?.[col];

      if (engine.enemyBaseAlive) {
        const inCell = cell && cell.type === TileType.ENEMY_BASE;
        const inRadius = ebCenter && Math.hypot(ebCenter.x - sx, ebCenter.z - sz) <= 1.0;
        if (inCell || inRadius) {
          if (!canWinByBaseDestroy) return null;
          const targetCell =
            (inCell ? cell : null) || engine.grid?.[ebCellCoords?.row]?.[ebCellCoords?.col];
          if (!targetCell || targetCell.type !== TileType.ENEMY_BASE) return null;
          const citadelDmg = p.bulletPower === BULLET_POWER.HEAVY ? 8 : 4;
          return (targetCell.hp ?? engine.enemyBaseHp ?? 1) - citadelDmg <= 0
            ? { base: true }
            : null;
        }
      }

      if (
        cell &&
        (cell.type === TileType.BOXES ||
          cell.type === TileType.BARREL ||
          cell.type === TileType.WATER_TOWER ||
          cell.type === TileType.CONTAINER ||
          cell.type === TileType.RAIL_CAR ||
          cell.type === TileType.LOCOMOTIVE ||
          (cell.type === TileType.BRICK && !p.pierceBricks) ||
          cell.type === TileType.CONCRETE ||
          cell.type === TileType.TURRET ||
          cell.type === TileType.HOUSE_1 ||
          cell.type === TileType.HOUSE_2 ||
          cell.type === TileType.LANDMARK ||
          cell.type === TileType.BASE)
      ) {
        return null;
      }

      if (Array.isArray(engine.mines)) {
        for (const mine of engine.mines) {
          if (Math.hypot(mine.x - sx, mine.z - sz) <= 0.65) return null;
        }
      }

      if (Array.isArray(engine.defenseTurrets)) {
        for (const turret of engine.defenseTurrets) {
          if (turret.alive && Math.hypot(turret.x - sx, turret.z - sz) <= turret.radius) {
            return null;
          }
        }
      }

      if (Array.isArray(engine.enemies)) {
        const tFlight = dist / p.speed;
        for (const enemy of engine.enemies) {
          if (!enemy || enemy.hp <= DURABILITY.ZERO_HP) continue;
          const hitR =
            enemy.hitRadius ??
            (enemy.isBoss ? TANK_HIT_RADIUS.DEFAULT_BOSS : TANK_HIT_RADIUS.DEFAULT);
          const vel = estimateEnemyVelocity(enemy);
          const predX = enemy.x + vel.vx * tFlight;
          const predZ = enemy.z + vel.vz * tFlight;
          const hitStatic = Math.hypot(enemy.x - sx, enemy.z - sz) <= hitR;
          const hitMoving = Math.hypot(predX - sx, predZ - sz) <= hitR;
          if (hitStatic || hitMoving) {
            if (!canWinByEnemyKill) return null;
            if (enemy.isBoss && (enemy.phaseShieldTimer || 0) > 0) return null;
            if (engine.bossCombat?.nextPhaseGate?.(enemy)) return null;

            const hitCenterX = hitMoving && !hitStatic ? predX : enemy.x;
            const hitCenterZ = hitMoving && !hitStatic ? predZ : enemy.z;
            const targetProxy = {
              ...enemy,
              x: hitCenterX,
              z: hitCenterZ,
              hullYaw: enemy.hullAngle,
              turretYaw: enemy.turretAngle,
            };
            const cannonTier = engine.effectiveUpgrades?.cannon || 1;
            const armorRes = resolveArmorHit({
              projectile: {
                vx: p.vx,
                vz: p.vz,
                penetration: 140 + cannonTier * 35,
                baseDamage: p.damage * 3.2,
                moduleDamage: 24 + cannonTier * 8,
                ricochetAngleDeg: 80,
              },
              target: targetProxy,
              hitPoint: { x: sx, y: 0.72, z: sz },
              hitZone: 'hull',
            });
            const outcome = String(armorRes?.outcome || 'penetration').toLowerCase();
            const aspectStr = String(armorRes?.aspect || armorRes?.zone || 'front');
            const angleDeg = Number(armorRes?.impactAngleDeg ?? 0);
            if (
              enemy.isBoss &&
              (outcome === 'panel_stopped' ||
                outcome === 'stopped_by_panel' ||
                (outcome === 'ricochet' && angleDeg >= 78))
            ) {
              return null;
            }
            const isTitan = enemy.enemyClass === EnemyClass.BOSS_TITAN;
            const armorVal = isTitan
              ? engine.titanAspectArmor(enemy, aspectStr)
              : enemy.stats?.armorByAspect?.[aspectStr] ?? enemy.stats?.armor ?? 0;
            const legacyScaleDmg = computeEffectiveDamage(p.damage, p.penetration, armorVal);
            const aspectBonus = isTitan
              ? 1.0
              : aspectStr === 'rear'
              ? 1.35
              : aspectStr === 'left' || aspectStr === 'right'
              ? 1.15
              : 1.0;
            return enemy.hp - legacyScaleDmg * aspectBonus <= DURABILITY.ZERO_HP
              ? { enemy }
              : null;
          }
        }
      }
    }

    return null;
  }

  /** Unit flight direction of a projectile as [dx, dz]. */
  missileDir(p) {
    const len = Math.hypot(p.vx, p.vz) || 1;
    return [p.vx / len, p.vz / len];
  }

  /** Detonates a missile on contact with an obstacle, tank, or at end-of-life. */
  detonateMissile(p, separateBlast = false) {
    const { engine } = this;
    if (!p.isMissile) return;
    if (!separateBlast) blastRepairStations(engine, p.x, p.z, p.blastRadius ?? 1.5, () => p.damage);
    engine.scenarioHost.onMissileBlast(p);
    const [dirX, dirZ] = this.missileDir(p);
    const scale = p.fromPlayer ? 0.85 : 0.75;
    if (engine.fx?.missileImpact) {
      engine.fx.missileImpact(p.x, 0.85, p.z, dirX, dirZ, { enemy: !p.fromPlayer, scale });
    }
    sound.playExplosion(1.1, { x: p.x, z: p.z });
    engine.screenShake = Math.max(engine.screenShake || 0, 0.35);
  }

  /** Detonates a missile that lost lock or was jammed, applying splash & building damage. */
  detonateLostMissile(p) {
    const { engine } = this;
    this.detonateMissile(p, true);
    if (typeof engine.detonateExplosionAt === 'function') {
      engine.detonateExplosionAt(
        p.x,
        p.z,
        1.5,
        p.damage,
        p.fromPlayer,
        null,
        false,
        p.penetration,
        'ROCKET_LAUNCHER'
      );
    }
  }

  /** Per-frame flight effects for a projectile moving from (px,pz) to its current position. */
  emitProjectileTrail(p, prevX, prevZ, y, prevY = y) {
    const { engine } = this;
    if (p.isThermobaric) {
      engine.fx.shellTrail(prevX, prevY, prevZ, p.x, y, p.z, 0xff5a14, 0.34, 0.22);
      if (engine.fx.q >= 1 || Math.random() < 0.7) {
        engine.fx.flameJet(p.x, y, p.z, -p.vx * 0.25, -p.vz * 0.25, 0.25);
        engine.fx.shellSmokeTrail(p.x, y, p.z, true);
      }
      return;
    }
    if (p.isFlame) {
      const age01 = 1 - p.life / (p.maxLife || FLAME_STREAM.PUFF_LIFE);
      if (engine.fx.q >= 1 || Math.random() < 0.6) {
        engine.fx.flameJet(p.x, y, p.z, p.vx, p.vz, THREE.MathUtils.clamp(age01, 0, 1));
      }
      return;
    }
    if (p.isMissile) {
      const yaw = p.yaw ?? Math.atan2(p.vx, p.vz);
      const pitch = p.pitch ?? 0;
      const cosP = Math.cos(pitch);
      const dx = Math.sin(yaw) * cosP;
      const dy = -Math.sin(pitch);
      const dz = Math.cos(yaw) * cosP;
      p.smokeAcc = (p.smokeAcc || 0) + Math.hypot(p.x - prevX, y - prevY, p.z - prevZ);
      const smoke = p.smokeAcc >= 0.24;
      if (smoke) p.smokeAcc = 0;
      engine.fx.missileExhaust(p.x, y, p.z, dx, dz, {
        enemy: !p.fromPlayer,
        smokeEvery: smoke,
        prevX,
        prevY,
        prevZ,
        dy,
      });
      return;
    }
    if (p.trailColor != null) {
      engine.fx.shellTrail(prevX, prevY, prevZ, p.x, y, p.z, p.trailColor, p.trailWidth, p.trailLife);
    }
  }

  removeProjectile(index) {
    const { engine } = this;
    const p = engine.projectiles[index];
    if (!p) return;
    if (p.soundHandle) {
      sound.stopMissileLoop(p.soundHandle);
      p.soundHandle = null;
    }
    engine.fxGroup.remove(p.mesh);
    engine.projectiles.splice(index, 1);
  }

  updateProjectiles(dt) {
    const { engine } = this;
    for (let i = engine.projectiles.length - 1; i >= 0; i--) {
      const p = engine.projectiles[i];
      p.life -= dt;
      if (p.life <= 0) {
        if (p.isThermobaric) {
          engine.detonateThermobaricAt(
            p.x,
            p.z,
            (p.blastCells || INFERNO.BLAST_CELLS) * TILE_SIZE,
            p.damage,
            p.fromPlayer
          );
        } else if (p.isMissile) {
          engine.detonateMissile(p);
        }
        engine.removeProjectile(i);
        continue;
      }

      let missileTargetX = engine.aimWorld?.x ?? p.x;
      let missileTargetZ = engine.aimWorld?.z ?? p.z;
      let missileTargetY = MISSILE_IMPACT_Y;
      let hasMissileTarget = false;
      if (p.isMissile) {
        if (p.soundHandle) {
          sound.updateMissileLoop(p.soundHandle, { x: p.x, z: p.z });
        }
        const headingBefore = Math.atan2(p.vx, p.vz);
        if (p.fromPlayer && !p.trainFaction && !p.isAirSupport) {
          if (
            !p.jammedTarget &&
            !p.guidanceLost &&
            isPointWithinJammerRadius(
              p.x,
              p.z,
              engine.enemies,
              JAMMER_ECM.SYSTEM_RADIUS_CELLS * TILE_SIZE
            )
          ) {
            // Lost lock: the missile stops steering and flies straight to a scattered
            // impact point ahead of it (steering at a nearby point would make it orbit).
            p.jammedTarget = computeJammedMissileTarget(
              p.x,
              p.z,
              Math.atan2(p.vx, p.vz),
              JAMMER_ECM.MISSILE_SCATTER_CELLS * TILE_SIZE,
              (GRID_SIZE * TILE_SIZE) / 2,
              Math.random
            );
            const jamHeading = Math.atan2(p.jammedTarget.x - p.x, p.jammedTarget.z - p.z);
            p.yaw = jamHeading;
            const horizSpeed = Math.hypot(p.vx, p.vz) || p.speed;
            p.vx = Math.sin(jamHeading) * horizSpeed;
            p.vz = Math.cos(jamHeading) * horizSpeed;
            p.mesh.rotation.y = jamHeading;
            if (engine.fx?.missileJammed) {
              engine.fx.missileJammed(p.x, p.flightY ?? 1.5, p.z);
            } else {
              engine.spawnSparks?.(p.x, p.flightY ?? 1.5, p.z, 0xfbbf24, 8);
            }
            sound.playJammerPulse?.({ x: p.x, z: p.z });
          }

          let detonateAtFallback = false;
          if (p.jammedTarget) {
            missileTargetX = p.jammedTarget.x;
            missileTargetZ = p.jammedTarget.z;
            hasMissileTarget = true;
            p._jamTrailTimer = (p._jamTrailTimer || 0) - dt;
            if (p._jamTrailTimer <= 0) {
              p._jamTrailTimer = 0.08;
              const fy = p.flightY ?? 1.5;
              engine.spawnSparks?.(p.x, fy, p.z, 0xfbbf24, 2);
              engine.fx?.damageSmoke?.(p.x, fy, p.z);
            }
          } else if (p.guidanceLost) {
            hasMissileTarget = false;
            detonateAtFallback = false;
          } else if (engine.hardMode) {
            const guidance = resolveHardModeMissileGuidance(p, {
              enemies: engine.enemies,
              helicopters: engine.enemyHelicopters,
              trains: engine.trainController?.trains || [],
              ships: engine.ships || [],
              turrets: engine.defenseTurrets || [],
              factories: engine.worldStructures || [],
              enemyBaseAlive: engine.enemyBaseAlive,
              enemyBaseCenter: engine.getEnemyBaseCenter?.() || null,
              isEnemyVisible: (e) => engine.isEnemyVisibleToPlayer?.(e) ?? true,
              isHelicopterVisible: (h) => engine.helicopterController?.isVisibleToPlayer?.(h) ?? false,
              isTrainUnitVisible: (train, unit) =>
                engine.enemyAi?.isPointVisibleToPlayer?.(unit.x, unit.z, { ignoreTrain: train }) ?? true,
              isShipTargetVisible: () => true,
              isTurretVisible: (turret) =>
                engine.enemyAi?.isPointVisibleToPlayer?.(turret.x, turret.z) ?? true,
              isFactoryVisible: (factory) =>
                engine.enemyAi?.isFactoryVisibleToPlayer?.(factory) ?? true,
              seekRadiusWorld: MISSILE.SEEK_RADIUS_CELLS * TILE_SIZE,
            });
            missileTargetX = guidance.x;
            missileTargetZ = guidance.z;
            if (guidance.targetHelicopter) missileTargetY = guidance.y;
            hasMissileTarget = guidance.hasTarget;
            detonateAtFallback = guidance.detonateAtPoint;
          } else {
            const guidance = resolveNormalModeMissileGuidance(p, {
              enemies: engine.enemies,
              helicopters: engine.enemyHelicopters,
              trains: engine.trainController?.trains || [],
              ships: engine.ships || [],
              turrets: engine.defenseTurrets || [],
              factories: engine.worldStructures || [],
              enemyBaseAlive: engine.enemyBaseAlive,
              enemyBaseCenter: engine.getEnemyBaseCenter?.() || null,
              isHelicopterVisible: (h) => engine.helicopterController?.isVisibleToPlayer?.(h) ?? false,
            });
            missileTargetX = guidance.x;
            missileTargetZ = guidance.z;
            if (guidance.targetHelicopter) missileTargetY = guidance.y;
            hasMissileTarget = guidance.hasTarget;
          }
          p._detonateAtFallbackPoint = detonateAtFallback;
          p._fallbackTargetX = missileTargetX;
          p._fallbackTargetZ = missileTargetZ;
          if (!p.jammedTarget && !p.guidanceLost && hasMissileTarget) {
            const curAngle = p.yaw ?? Math.atan2(p.vx, p.vz);
            const rawAngle = Math.atan2(missileTargetX - p.x, missileTargetZ - p.z);
            const rawDiff = Math.atan2(Math.sin(rawAngle - curAngle), Math.cos(rawAngle - curAngle));
            const absRawDiff = Math.abs(rawDiff);
            const distToTarget = Math.hypot(missileTargetX - p.x, missileTargetZ - p.z);
            const canCheckOvershoot = (p.age || 0) >= MISSILE_LAUNCH_TOTAL_SEC;
            if (canCheckOvershoot && absRawDiff <= HOMING_SEEKER_HALF_ANGLE) {
              p._seekerAcquired = true;
            }
            const lostByOvershoot =
              canCheckOvershoot &&
              absRawDiff > HOMING_SEEKER_HALF_ANGLE &&
              (p._seekerAcquired || distToTarget <= PLAYER_ATGM_CLOSE_SEEKER_DIST);
            if (lostByOvershoot || (p._postAcquireTurnRad || 0) >= PLAYER_ATGM_MAX_POST_ACQUIRE_TURN) {
              p.guidanceLost = true;
              p.targetHelicopter = null;
              p.targetEnemy = null;
              p.targetTrainUnit = null;
              p.targetShip = null;
              p.targetTurret = null;
              p.targetFactory = null;
              p.targetBase = false;
              p._detonateAtFallbackPoint = false;
              hasMissileTarget = false;
            } else {
              const targetAngle = avoidLandmarkHeading(engine, p.x, p.z, curAngle, rawAngle, p.targetFactory || null);
              const turnRate = targetAngle !== rawAngle ? MISSILE.TURN_RATE * 1.35 : MISSILE.TURN_RATE;
              const nextAngle = engine.lerpAngle(
                curAngle,
                targetAngle,
                turnRate * dt
              );
              if (canCheckOvershoot && p._seekerAcquired) {
                const stepTurn = Math.atan2(Math.sin(nextAngle - curAngle), Math.cos(nextAngle - curAngle));
                p._postAcquireTurnRad = (p._postAcquireTurnRad || 0) + Math.abs(stepTurn);
              }
              p.yaw = nextAngle;
              const horizSpeed = Math.hypot(p.vx, p.vz) || 0.01;
              p.vx = Math.sin(nextAngle) * horizSpeed;
              p.vz = Math.cos(nextAngle) * horizSpeed;
              p.mesh.rotation.y = nextAngle;
            }
          }
        } else if (
          p.trainFaction === 'ally' &&
          p.isHoming &&
          p.targetX != null &&
          p.targetZ != null
        ) {
          steerHomingProjectile(engine, p, p.targetX, p.targetZ, dt);
        } else if (
          !p.fromPlayer &&
          p.isHoming &&
          p.targetAlliedAir
        ) {
          const tgt = p.targetAlliedAir;
          if (tgt.kind !== 'ALLIED_HELI' || (tgt.phase !== 'approach' && tgt.phase !== 'patrol')) {
            engine.fx?.explosion?.(p.x, p.flightY ?? 1.2, p.z, { scale: 0.65 });
            engine.removeProjectile(i);
            continue;
          }
          const ax = tgt.x;
          const ay = tgt.y;
          const az = tgt.z;
          const curY = p.flightY ?? 0.9;
          const dx = ax - p.x;
          const dy = ay - curY;
          const dz = az - p.z;
          const d3 = Math.hypot(dx, dy, dz) || 1;
          const turnGain = 4.5;
          const desiredVx = (dx / d3) * p.speed;
          const desiredVy = (dy / d3) * p.speed;
          const desiredVz = (dz / d3) * p.speed;
          p.vx = THREE.MathUtils.lerp(p.vx, desiredVx, Math.min(1, turnGain * dt));
          p.vy = THREE.MathUtils.lerp(p.vy || 0, desiredVy, Math.min(1, turnGain * dt));
          p.vz = THREE.MathUtils.lerp(p.vz, desiredVz, Math.min(1, turnGain * dt));
          const mag = Math.hypot(p.vx, p.vy, p.vz) || 1;
          p.vx = (p.vx / mag) * p.speed;
          p.vy = (p.vy / mag) * p.speed;
          p.vz = (p.vz / mag) * p.speed;
          if (p.mesh) {
            p.mesh.rotation.y = Math.atan2(p.vx, p.vz);
            p.mesh.rotation.x = -Math.asin(THREE.MathUtils.clamp(p.vy / p.speed, -0.95, 0.95));
          }
        } else if (
          !p.fromPlayer &&
          p.isHoming &&
          !engine.inSmoke &&
          !engine.isPointInSmoke(p.x, p.z)
        ) {
          const distToPlayer = Math.hypot(engine.playerX - p.x, engine.playerZ - p.z);
          const inForest = Boolean(engine.inForest);
          if (!inForest || distToPlayer <= ENEMY_MISSILE.FOREST_SEEK_CELLS * TILE_SIZE) {
            const turnGain = inForest
              ? ENEMY_MISSILE.TURN_RATE * ENEMY_MISSILE.FOREST_TURN_MULT
              : ENEMY_MISSILE.TURN_RATE;
            steerHomingProjectile(engine, p, engine.playerX, engine.playerZ, dt, turnGain, {
              avoidObstacles: true,
            });
          }
        }
        let turn = Math.atan2(p.vx, p.vz) - headingBefore;
        turn = Math.atan2(Math.sin(turn), Math.cos(turn));
        animateMissileVisual(p.mesh, dt, dt > 0 ? turn / dt : 0);
      }

      const prevX = p.x;
      const prevY = p.flightY ?? (p.isMissile ? MISSILE_START_Y : 0.52);
      const prevZ = p.z;
      const isPlayerAtgm = p.isMissile && p.fromPlayer && !p.trainFaction && !p.isAirSupport;
      let flightY;
      if (isPlayerAtgm) {
        flightY = stepPlayerMissileFlight(p, missileTargetX, missileTargetZ, hasMissileTarget, dt, missileTargetY);
        p.traveled = (p.traveled || 0) + Math.hypot(p.x - prevX, flightY - prevY, p.z - prevZ);
      } else if (!p.fromPlayer && p.isMissile && p.targetAlliedAir) {
        p.x += p.vx * dt;
        p.z += p.vz * dt;
        flightY = Math.max(0.4, (p.flightY ?? 0.9) + (p.vy || 0) * dt);
        p.flightY = flightY;
        p.traveled = (p.traveled || 0) + Math.hypot(p.x - prevX, flightY - prevY, p.z - prevZ);
      } else if (p.isBallistic) {
        p.x += p.vx * dt;
        p.z += p.vz * dt;
        p.traveled = (p.traveled || 0) + Math.hypot(p.x - prevX, p.z - prevZ);
        flightY = prevY + p.vy * dt - 0.5 * p.gravity * dt * dt;
        p.vy -= p.gravity * dt;
        p.flightY = flightY;
        if (p.mesh) {
          p.mesh.rotation.order = 'YXZ';
          p.mesh.rotation.y = Math.atan2(p.vx, p.vz);
          p.mesh.rotation.x = -Math.atan2(p.vy, Math.hypot(p.vx, p.vz) || 1);
        }
      } else {
        p.x += p.vx * dt;
        p.z += p.vz * dt;
        p.traveled = (p.traveled || 0) + Math.hypot(p.x - prevX, p.z - prevZ);
        flightY = p.isMissile
          ? (p.flightDist > 0
              ? THREE.MathUtils.lerp(
                  p.startFlightY ?? 0.9,
                  p.targetFlightY ?? 0.25,
                  Math.min(1, p.traveled / p.flightDist)
                )
              : 0.9)
          : p.isFlame
          ? 0.72
          : p.flightDist > 0
          ? THREE.MathUtils.lerp(
              p.startFlightY ?? 0.52,
              p.targetFlightY ?? 0.52,
              Math.min(1, p.traveled / p.flightDist)
            )
          : 0.52;
        p.flightY = flightY;
      }
      p.mesh.position.set(p.x, Math.max(0, flightY), p.z);
      engine.emitProjectileTrail(p, prevX, prevZ, Math.max(0, flightY), prevY);

      const groundY = engine.getGroundHeightAt?.(p.x, p.z) ?? 0;
      if (p.isBallistic && flightY <= groundY) {
        this.handleBallisticGroundImpact(p, groundY);
        engine.removeProjectile(i);
        continue;
      }

      if (isPlayerAtgm && p.guidanceLost && flightY <= MISSILE_IMPACT_Y + 0.02) {
        this.detonateLostMissile(p);
        engine.removeProjectile(i);
        continue;
      }

      if (p.fromPlayer && p.isMissile && !p.isAirSupport) {
        if (engine.helicopterController?.tryApsIntercept?.(p)) {
          engine.removeProjectile(i);
          continue;
        }
        if (engine.helicopterController?.checkAtgmHit?.(p)) {
          engine.fx.explosion(p.x, flightY, p.z, { scale: 1.15 });
          engine.removeProjectile(i);
          continue;
        }
      }

      if (p.fromPlayer && p.targetEnemyHeli) {
        const heli = p.targetEnemyHeli;
        if (heli.hullHitsRemaining > 0 && heli.phase !== 'crashing' && heli.phase !== 'depart') {
          const dist2d = Math.hypot(heli.x - p.x, heli.z - p.z);
          if (dist2d <= 2.3 + (p.radius || 0) && Math.abs(flightY - heli.y) <= 2.5) {
            engine.helicopterController?.damageFromAlliedFire?.(heli, p);
            engine.removeProjectile(i);
            continue;
          }
        }
      }

      if (!p.fromPlayer && p.targetAlliedAir) {
        const tgt = p.targetAlliedAir;
        if (tgt.kind === 'ALLIED_HELI' && (tgt.phase === 'approach' || tgt.phase === 'patrol')) {
          const d3 = Math.hypot(tgt.x - p.x, tgt.y - flightY, tgt.z - p.z);
          const hitR = 2.1;
          const apsR = 3.2 * TILE_SIZE;
          if (p.isMissile && (tgt.apsCharges || 0) > 0 && (tgt.apsRearmTimer || 0) <= 0 && d3 <= apsR) {
            engine.airSupportController?.damageAlliedAircraft?.(tgt, { isMissile: true });
            engine.removeProjectile(i);
            continue;
          }
          if (d3 <= hitR + (p.radius || 0)) {
            engine.airSupportController?.damageAlliedAircraft?.(tgt, { isMissile: p.isMissile });
            engine.removeProjectile(i);
            continue;
          }
        }
      }

      const tallObsH = flightY > 2.2 ? (engine.getTallObstacleHeightAt?.(p.x, p.z) || 0) : 0;
      if (tallObsH > 2.2 && flightY <= tallObsH) {
        const obsGp = engine.worldToGrid?.(p.x, p.z);
        const obsCell = obsGp ? engine.grid?.[obsGp.row]?.[obsGp.col] : null;
        if (p.isThermobaric) {
          engine.detonateThermobaricAt(
            p.x,
            p.z,
            (p.blastCells || INFERNO.BLAST_CELLS) * TILE_SIZE,
            p.damage,
            p.fromPlayer
          );
        } else if (p.isMissile) {
          if (p.weaponId === 'HELI_ROCKET') {
            engine.detonateExplosionAt(
              p.x,
              p.z,
              p.blastRadius ?? 1.35,
              p.damage,
              p.fromPlayer,
              null,
              false,
              p.penetration,
              p.weaponId,
              p.airStrikeId ?? null
            );
          } else {
            if (p.fromPlayer && engine.enemyBaseAlive && obsCell?.type === TileType.ENEMY_BASE) {
              if (!p.trainFaction) engine.shotsHit++;
              engine.damageEnemyBase(obsCell, 16, p.x, p.z);
            } else if (obsCell?.worldStructure?.state === 'intact') {
              if (p.fromPlayer && !p.trainFaction) engine.shotsHit++;
              engine.terrainDestruction?.damageWorldStructure?.(
                obsCell.worldStructure,
                25,
                p.x,
                p.z,
                p.vx || 0,
                p.vz || 0,
                Boolean(p.fromPlayer)
              );
            } else if (!p.fromPlayer && obsCell?.type === TileType.BASE) {
              engine.terrainDestruction.damageCommandBase(p.damage || 12, p.x, p.z);
            }
            engine.detonateMissile(p);
          }
          engine.fx?.explosion?.(p.x, flightY, p.z, { scale: 1.0 });
        } else {
          engine.fx?.explosion?.(p.x, flightY, p.z, { scale: 0.7 });
          engine.spawnSparks?.(p.x, flightY, p.z, 0xf97316, 6);
          sound.playArmorHit?.({ x: p.x, z: p.z });
          if (obsCell?.worldStructure?.state === 'intact') {
            engine.terrainDestruction?.damageWorldStructure?.(
              obsCell.worldStructure,
              p.bulletPower === BULLET_POWER.HEAVY ? 10 : 4,
              p.x,
              p.z,
              p.vx || 0,
              p.vz || 0
            );
          } else if (p.fromPlayer && engine.enemyBaseAlive && obsCell?.type === TileType.ENEMY_BASE) {
            const citadelDmg = p.bulletPower === BULLET_POWER.HEAVY ? 8 : 4;
            engine.damageEnemyBase(obsCell, citadelDmg, p.x, p.z);
          } else if (!p.fromPlayer && obsCell?.type === TileType.BASE) {
            engine.terrainDestruction.damageCommandBase(p.damage || 12, p.x, p.z);
          } else if (
            obsCell &&
            (obsCell.type === TileType.HOUSE_1 ||
              obsCell.type === TileType.HOUSE_2 ||
              obsCell.type === TileType.WATER_TOWER)
          ) {
            engine.damageTileCell(obsCell, p.bulletPower === BULLET_POWER.HEAVY ? 8 : 3, p.x, p.z, p.fromPlayer);
          }
        }
        engine.removeProjectile(i);
        continue;
      }

      if ((p.flightDist > 0 || p.targetAlliedAir) && flightY > 2.2) {
        continue;
      }

      if (p.flightDist > 0 && p.traveled >= p.flightDist) {
        const speed = Math.hypot(p.vx, p.vz) || 1;
        const overshoot = p.traveled - p.flightDist;
        const hitX = p.x - (p.vx / speed) * overshoot;
        const hitZ = p.z - (p.vz / speed) * overshoot;
        engine.detonateExplosionAt(
          hitX,
          hitZ,
          p.blastRadius ?? 1.35,
          p.damage * (p.weaponId === 'HELI_ROCKET' ? 1 : 0.5),
          p.fromPlayer,
          null,
          false,
          p.penetration,
          p.weaponId,
          p.airStrikeId ?? null
        );
        engine.removeProjectile(i);
        continue;
      }

      if (
        p.isMissile &&
        p.fromPlayer &&
        p.jammedTarget &&
        // Reached or flew past the impact point.
        ((p.jammedTarget.x - p.x) * p.vx + (p.jammedTarget.z - p.z) * p.vz <= 0 ||
          Math.hypot(p.jammedTarget.x - p.x, p.jammedTarget.z - p.z) <= 0.45)
      ) {
        p.x = p.jammedTarget.x;
        p.z = p.jammedTarget.z;
        this.detonateLostMissile(p);
        engine.removeProjectile(i);
        continue;
      }

      if (
        p.isMissile &&
        p.fromPlayer &&
        !p.jammedTarget &&
        p._detonateAtFallbackPoint &&
        ((p._fallbackTargetX - p.x) * p.vx + (p._fallbackTargetZ - p.z) * p.vz <= 0 ||
          Math.hypot(p._fallbackTargetX - p.x, p._fallbackTargetZ - p.z) <= 0.45)
      ) {
        p.x = p._fallbackTargetX;
        p.z = p._fallbackTargetZ;
        this.detonateLostMissile(p);
        engine.removeProjectile(i);
        continue;
      }

      if (p.isThermobaric && p.detonateDist > 0 && p.traveled >= p.detonateDist) {
        engine.detonateThermobaricAt(
          p.x,
          p.z,
          (p.blastCells || INFERNO.BLAST_CELLS) * TILE_SIZE,
          p.damage,
          p.fromPlayer
        );
        engine.removeProjectile(i);
        continue;
      }

      if (engine.tryBossApsIntercept(p) || engine.trainController?.tryApsIntercept?.(p)) {
        engine.removeProjectile(i);
        continue;
      }

      const halfArena = (GRID_SIZE * TILE_SIZE) / 2;
      if (
        p.x < -halfArena ||
        p.x > halfArena ||
        p.z < -halfArena ||
        p.z > halfArena
      ) {
        if (p.isMissile) engine.detonateMissile(p);
        engine.removeProjectile(i);
        continue;
      }

      const { row, col } = engine.worldToGrid(p.x, p.z);
      const cell = engine.grid[row]?.[col];

      if (p.fromPlayer && engine.enemyBaseAlive && (!isPlayerAtgm || flightY <= 2.4)) {
        const inCell = cell && cell.type === TileType.ENEMY_BASE;
        const ebCenter = engine.getEnemyBaseCenter();
        const inRadius = ebCenter && Math.hypot(ebCenter.x - p.x, ebCenter.z - p.z) <= 1.0;
        if (inCell || inRadius) {
          const ebCell = engine.enemyBaseCell();
          const targetCell = (inCell ? cell : null) || engine.grid[ebCell?.row]?.[ebCell?.col];
          if (targetCell && targetCell.type === TileType.ENEMY_BASE) {
            if (p.isMissile) engine.detonateMissile(p);
            const citadelDmg = p.isMissile
              ? 16
              : p.bulletPower === BULLET_POWER.HEAVY
              ? 8
              : 4;
            engine.damageEnemyBase(targetCell, citadelDmg, p.x, p.z);
            engine.removeProjectile(i);
            continue;
          }
        }
      }

      if (p.isThermobaric && cell) {
        const hitsBlocking =
          [
            TileType.BOXES,
            TileType.BARREL,
            TileType.WATER_TOWER,
            TileType.CONTAINER,
            TileType.RAIL_CAR,
            TileType.LOCOMOTIVE,
            TileType.BRICK,
            TileType.CONCRETE,
            TileType.TURRET,
            TileType.HOUSE_1,
            TileType.HOUSE_2,
            TileType.LANDMARK,
            TileType.BASE,
            TileType.ENEMY_BASE,
          ].includes(cell.type);
        if (hitsBlocking) {
          engine.detonateThermobaricAt(
            p.x,
            p.z,
            (p.blastCells || INFERNO.BLAST_CELLS) * TILE_SIZE,
            p.damage,
            p.fromPlayer
          );
          engine.removeProjectile(i);
          continue;
        }
      }

      // A live turret owns its whole cell: player rounds hit the turret, enemy rounds stop on it.
      if (cell?.defenseTurret?.alive && (!p.isMissile || !p.fromPlayer)) {
        if (p.fromPlayer) {
          if (!p.trainFaction) engine.shotsHit++;
          engine.defenseTurretsCtrl.damage(cell.defenseTurret, p);
        }
        if (p.isMissile) engine.detonateMissile(p);
        engine.removeProjectile(i);
        continue;
      }

      // Player missiles cruise above every tile while aloft; once diving without a live lock,
      // they collide with obstacles and buildings like any other ordnance.
      const playerMissileAloft =
        isPlayerAtgm &&
        (flightY > 2.2 ||
          (!p.guidanceLost &&
            ((p.age || 0) < MISSILE_LAUNCH_TOTAL_SEC ||
              (!p.jammedTarget &&
                !p._inTerminalDive &&
                Boolean(
                  p.targetHelicopter ||
                    p.targetEnemy ||
                    p.targetTrainUnit ||
                    p.targetShip ||
                    p.targetTurret ||
                    p.targetFactory ||
                    p.targetBase
                )))));
      if (cell?.type === TileType.FOREST && !p.isFlame && !playerMissileAloft && p._lastForestCell !== cell) {
        p._lastForestCell = cell;
        engine.fx?.foliageRustle?.(p.x, Math.max(0.6, flightY), p.z, { dirX: p.vx, dirZ: p.vz });
      }
      const isAutocannon = p.weaponId === 'AUTOCANNON' || p.weaponId === 'HELI_AUTOCANNON';
      const hitDir = {
        vx: p.vx,
        vz: p.vz,
        heavy: p.bulletPower === BULLET_POWER.HEAVY,
        light: isAutocannon,
      };
      if (cell?.type === TileType.BOXES && !playerMissileAloft) {
        if (p.isMissile) engine.detonateMissile(p);
        engine.damageTileCell(cell, 1, p.x, p.z, p.fromPlayer, hitDir);
        engine.removeProjectile(i);
        continue;
      }
      if (cell && !playerMissileAloft) {
        if (cell.type === TileType.BARREL) {
          if (p.isMissile) engine.detonateMissile(p);
          engine.explodeBarrel(cell, p.fromPlayer);
          engine.removeProjectile(i);
          continue;
        } else if (cell.type === TileType.WATER_TOWER) {
          if (p.isMissile) engine.detonateMissile(p);
          const wtDmg = p.isMissile || p.bulletPower === BULLET_POWER.HEAVY ? 2 : 1;
          engine.damageTileCell(cell, wtDmg, p.x, p.z, p.fromPlayer, hitDir);
          engine.removeProjectile(i);
          continue;
        } else if (cell.type === TileType.CONTAINER || cell.type === TileType.RAIL_CAR || cell.type === TileType.LOCOMOTIVE) {
          if (p.isMissile) engine.detonateMissile(p);
          const cargoDmg = p.isMissile
            ? 4
            : p.bulletPower === BULLET_POWER.HEAVY
            ? 2
            : cell.type === TileType.CONTAINER && isAutocannon
            ? 0.5
            : 1;
          engine.damageTileCell(cell, cargoDmg, p.x, p.z, p.fromPlayer, hitDir);
          engine.removeProjectile(i);
          continue;
        } else if ((cell.surface === TileType.OIL_SLICK || cell.type === TileType.OIL_SLICK) && p.isFlame) {
          engine.terrainDestruction.igniteOilSlick(cell);
        } else if (p.isFlame && cell.type === TileType.FOREST) {
          engine.destroyTileCell(cell);
        } else if (cell.type === TileType.BRICK) {
          if (p.isMissile) engine.detonateMissile(p);
          if (p.pierceBricks) {
            engine.destroyTileCell(cell);
          } else {
            const brickDmg = p.isMissile ? 4 : p.bulletPower === BULLET_POWER.HEAVY ? 2 : 1;
            const entry = wallEntryPoint(engine, cell, p);
            engine.damageTileCell(cell, brickDmg, entry.x, entry.z, false, hitDir);
            engine.removeProjectile(i);
            continue;
          }
        } else if (cell.type === TileType.CONCRETE) {
          if (p.isMissile) engine.detonateMissile(p);
          const concreteDmg = p.isFlame
            ? 0.35
            : p.isMissile || p.bulletPower === BULLET_POWER.HEAVY
            ? 4
            : 1;
          const entry = wallEntryPoint(engine, cell, p);
          // A shell on an indestructible scenario zone only reports the hit; missiles report
          // zone hits from their blast (detonateMissile above).
          const zoneBlocked = !p.isMissile && engine.scenarioHost.onShellHitCell(cell, p);
          if (!zoneBlocked) engine.damageTileCell(cell, concreteDmg, entry.x, entry.z, false, hitDir);
          engine.removeProjectile(i);
          continue;
        } else if (cell.type === TileType.HOUSE_1 || cell.type === TileType.HOUSE_2) {
          if (p.isMissile) engine.detonateMissile(p);
          const buildingDmg = p.isFlame
            ? 0.5
            : p.isMissile
            ? 25
            : p.weaponId === 'AUTOCANNON'
            ? 1
            : p.bulletPower === BULLET_POWER.HEAVY
            ? 12
            : 5;
          const entry = wallEntryPoint(engine, cell, p);
          engine.damageTileCell(cell, buildingDmg, entry.x, entry.z, false, hitDir);
          engine.removeProjectile(i);
          continue;
        } else if (cell.type === TileType.LANDMARK) {
          if (p.isMissile) engine.detonateMissile(p);
          if (cell.worldStructure && cell.worldStructure.state === 'intact') {
            if (p.fromPlayer && !p.trainFaction) engine.shotsHit++;
            const stDmg = p.isFlame
              ? 0.5
              : p.isMissile
              ? 25
              : p.weaponId === 'AUTOCANNON'
              ? 1
              : p.bulletPower === BULLET_POWER.HEAVY
              ? 12
              : 5;
            const entry = wallEntryPoint(engine, cell, p);
            engine.terrainDestruction.damageWorldStructure(
              cell.worldStructure,
              stDmg,
              entry.x,
              entry.z,
              p.vx || 0,
              p.vz || 0,
              Boolean(p.fromPlayer)
            );
          } else {
            sound.playBrickHit({ x: p.x, z: p.z });
            engine.fx.masonryHit(p.x, 0.85, p.z, {
              concrete: true,
              heavy: hitDir.heavy,
              light: hitDir.light,
              dirX: p.vx,
              dirZ: p.vz,
            });
          }
          engine.removeProjectile(i);
          continue;
        } else if (cell.type === TileType.BASE) {
          if (p.isMissile) engine.detonateMissile(p);
          if (p.fromPlayer) {
            sound.playBrickHit({ x: p.x, z: p.z });
            engine.fx.masonryHit(p.x, 0.85, p.z, {
              concrete: true,
              heavy: hitDir.heavy,
              light: hitDir.light,
              dirX: p.vx,
              dirZ: p.vz,
            });
          } else {
            const baseDmg = p.isFlame ? (p.damage || 1.2) * 0.5 : p.damage || 12;
            engine.terrainDestruction.damageCommandBase(baseDmg, p.x, p.z);
          }
          engine.removeProjectile(i);
          continue;
        } else if (cell.type === TileType.ENEMY_BASE && !p.fromPlayer) {
          if (p.isMissile) engine.detonateMissile(p);
          engine.removeProjectile(i);
          continue;
        }
      }

      if (!playerMissileAloft && hitStationArm(engine, p, prevX, prevZ)) {
        if (p.isThermobaric) {
          engine.detonateThermobaricAt(p.x, p.z, (p.blastCells || INFERNO.BLAST_CELLS) * TILE_SIZE, p.damage, p.fromPlayer);
        } else if (p.isMissile) {
          engine.detonateMissile(p);
        } else {
          engine.fx?.armorHit?.(p.x, flightY, p.z, { scale: 0.8, dirX: p.vx, dirZ: p.vz });
          sound.playArmorHit?.(p);
        }
        engine.removeProjectile(i);
        continue;
      }

      if (!playerMissileAloft && engine.crushableProps?.length) {
        let hitCar = null;
        for (let k = 0; k < engine.crushableProps.length; k++) {
          const prop = engine.crushableProps[k];
          if (!prop?.alive || prop.kind !== 'car') continue;
          if (Math.hypot(prop.x - p.x, prop.z - p.z) <= CIVILIAN_CAR_EXPLOSION.HIT_RADIUS + (p.radius || 0)) {
            hitCar = prop;
            break;
          }
        }
        if (hitCar) {
          if (p.isThermobaric) {
            engine.detonateThermobaricAt(
              p.x,
              p.z,
              (p.blastCells || INFERNO.BLAST_CELLS) * TILE_SIZE,
              p.damage,
              p.fromPlayer
            );
          } else {
            if (p.isMissile) engine.detonateMissile(p);
            engine.terrainDestruction?.explodeCarProp?.(hitCar, { fromPlayer: p.fromPlayer });
          }
          engine.removeProjectile(i);
          continue;
        }
      }

      if (!playerMissileAloft && engine.shipController?.damage.projectile(p, prevX, prevZ)) {
        if (p.fromPlayer && !p.trainFaction) engine.shotsHit++;
        if (p.isThermobaric) {
          engine.detonateThermobaricAt(p.x, p.z, (p.blastCells || INFERNO.BLAST_CELLS) * TILE_SIZE, p.damage, p.fromPlayer);
        } else if (p.isMissile) engine.detonateMissile(p);
        else engine.fx.armorHit(p.x, 0.85, p.z, { scale: 0.9, colorHex: 0xf97316, dirX: p.vx, dirZ: p.vz });
        engine.removeProjectile(i);
        continue;
      }

      const trainHit = !playerMissileAloft ? engine.trainController?.findUnitAtPoint?.(p.x, p.z) : null;
      if (trainHit) {
        const { train, unit } = trainHit;
        if (!unit.alive) {
          if (p.isMissile) engine.detonateMissile(p);
          engine.fx?.armorHit?.(p.x, 0.85, p.z, { scale: 0.9, colorHex: 0xf97316, dirX: p.vx, dirZ: p.vz });
          sound.playObjectHit?.({ x: p.x, z: p.z });
          engine.removeProjectile(i);
          continue;
        }
        const isFriendlyTrain =
          (p.trainFaction && p.trainFaction === train.faction) ||
          (p.fromPlayer && train.faction === 'ally') ||
          (!p.fromPlayer && train.faction === 'enemy');
        if (!isFriendlyTrain) {
          const isHeavy = p.isMissile || p.isArtillery || p.bulletPower === BULLET_POWER.HEAVY;
          const dmg = unit.cfg.isArmored
            ? (p.damage || 10)
            : p.isMissile || p.isArtillery
            ? unit.cfg.artilleryDamage
            : isHeavy
            ? unit.cfg.heavyShellDamage
            : unit.cfg.normalShellDamage;
          if (p.fromPlayer && !p.trainFaction) engine.shotsHit++;
          if (p.isMissile) engine.detonateMissile(p);
          engine.trainController.damageUnit(train, unit, dmg, p.x, p.z, p.penetration || 0, {
            fromPlayer: Boolean(p.fromPlayer && !p.trainFaction),
          });
          engine.removeProjectile(i);
          continue;
        }
      }

      if (p.fromPlayer) {
        if (p.isMissile && (!isPlayerAtgm || flightY <= 2.4) && engine.mines && engine.mines.length > 0) {
          const mineTriggerDist = MISSILE.MINE_TRIGGER_RADIUS * TILE_SIZE;
          for (let m = engine.mines.length - 1; m >= 0; m--) {
            const mine = engine.mines[m];
            if (!mine) continue;
            if (Math.hypot(mine.x - p.x, mine.z - p.z) <= mineTriggerDist) {
              engine.detonateMine(m, { triggeredByPlayer: true });
              engine.medalTracker?.recordMineShot();
              m = Math.min(m, engine.mines.length);
            }
          }
        }

        let hitTurret = false;
        if ((!isPlayerAtgm || flightY <= 2.4) && engine.defenseTurrets && engine.defenseTurrets.length > 0) {
          for (const turret of engine.defenseTurrets) {
            if (!turret.alive) continue;
            if (Math.hypot(turret.x - p.x, turret.z - p.z) <= turret.radius) {
              hitTurret = true;
              if (!p.trainFaction) engine.shotsHit++;
              engine.defenseTurretsCtrl.damage(turret, p);
              if (p.isMissile) engine.detonateMissile(p);
              break;
            }
          }
        }
        if (hitTurret) {
          engine.removeProjectile(i);
          continue;
        }

        if (
          p.canHitPlayer &&
          engine.playerHp > 0 &&
          Math.hypot(engine.playerX - p.x, engine.playerZ - p.z) <= TANK_HIT_RADIUS.PLAYER
        ) {
          const eff = computeEffectiveDamage(
            p.damage,
            p.penetration,
            engine.playerStats?.armor ?? 0
          );
          engine.damagePlayer(eff, { zone: 'hull', aspect: 'front' }, p.weaponId);
          engine.fx.armorHit(p.x, 0.85, p.z, { scale: 0.9, dirX: p.vx, dirZ: p.vz });
          sound.playArmorHit({ x: p.x, z: p.z });
          engine.removeProjectile(i);
          continue;
        }

        let hitEnemy = false;
        if (!isPlayerAtgm || flightY <= 2.4) {
          for (const enemy of engine.enemies) {
          const hitR = enemy.hitRadius ?? (enemy.isBoss ? TANK_HIT_RADIUS.DEFAULT_BOSS : TANK_HIT_RADIUS.DEFAULT);
          if (Math.hypot(enemy.x - p.x, enemy.z - p.z) <= hitR) {
            if (!p.trainFaction) engine.shotsHit++;
            enemy.stealthRevealTimer = 2.0;

            enemy.hullYaw = enemy.hullAngle;
            enemy.turretYaw = enemy.turretAngle;
            const isTitan = enemy.enemyClass === EnemyClass.BOSS_TITAN;
            // Directional reinforcement follows the hull, regardless of turret rotation.
            const hitZone =
              enemy.stats.directionalArmor || p.isVictoryFpvShot
                ? 'hull'
                : Math.random() < 0.35
                ? 'turret'
                : 'hull';
            const armorRes = resolveArmorHit({
              projectile: {
                vx: p.vx,
                vz: p.vz,
                penetration: p.isMissile ? 240 : 140 + (engine.effectiveUpgrades.cannon || 1) * 35,
                baseDamage: p.damage * 3.2,
                moduleDamage: 24 + (engine.effectiveUpgrades.cannon || 1) * 8,
                ricochetAngleDeg: 80,
              },
              target: enemy,
              hitPoint: { x: p.x, y: hitZone === 'turret' ? 1.35 : 0.72, z: p.z },
              hitZone,
            });

            const outcome = String(armorRes?.outcome || 'penetration').toLowerCase();
            const aspectStr = String(armorRes?.aspect || armorRes?.zone || 'front');
            const angleDeg = Number(armorRes?.impactAngleDeg ?? 0);

            if (
              enemy.isBoss &&
              !p.isMissile &&
              (outcome === 'panel_stopped' || outcome === 'stopped_by_panel')
            ) {
              sound.playObjectHit({ x: p.x, z: p.z });
              if (engine.fx?.ricochet) {
                engine.fx.ricochet(p.x, 0.9, p.z, { dirX: p.vx, dirZ: p.vz });
              } else {
                engine.spawnSparks(p.x, 0.9, p.z, 0x38bdf8, 10);
              }
              engine.setStatusBanner(
                t('{name}: STOPPED BY DREADNOUGHT CITADEL PANEL ({aspectStr})', { name: t(enemy.name).toUpperCase(), aspectStr: t(aspectStr.toUpperCase()) }),
                1.6
              );
            } else if (
              enemy.isBoss &&
              !p.isMissile &&
              outcome === 'ricochet' &&
              angleDeg >= 78
            ) {
              sound.playObjectHit({ x: p.x, z: p.z });
              if (engine.fx?.ricochet) {
                engine.fx.ricochet(p.x, 0.9, p.z, { dirX: p.vx, dirZ: p.vz });
              } else {
                engine.spawnSparks(p.x, 0.9, p.z, 0x38bdf8, 10);
              }
              engine.setStatusBanner(
                t('{name}: RICOCHET ({angleDeg}°)', { name: t(enemy.name).toUpperCase(), angleDeg: angleDeg.toFixed(0) }),
                1.6
              );
            } else {
              const legacyScaleDmg = computeEffectiveDamage(
                p.damage,
                p.penetration,
                isTitan
                  ? engine.titanAspectArmor(enemy, aspectStr)
                  : enemy.stats.armorByAspect[aspectStr] ?? enemy.stats.armor
              );
              const aspectBonus = isTitan
                ? 1.0
                : aspectStr === 'rear'
                ? 1.35
                : aspectStr === 'left' || aspectStr === 'right'
                ? 1.15
                : 1.0;
              engine.medalTracker?.recordEnemyHit();
              const inflictedDmg = legacyScaleDmg * aspectBonus;
              const subRes = applyEnemyDirectionalSubsystemDamage(enemy, aspectStr, inflictedDmg);
              engine.damageEnemy(enemy, inflictedDmg, {
                aspect: aspectStr,
                salvoId: p.salvoId ?? null,
                isAirSupport: Boolean(p.isAirSupport),
                airStrikeId: p.airStrikeId ?? null,
                isDirectCannon: Boolean(!p.isMissile && !p.isAirSupport && !p.trainFaction),
              });
              if (enemy.hp > DURABILITY.ZERO_HP && subRes.destroyed) {
                engine.spawnSparks(p.x, 0.72, p.z, 0xf97316, 12);
              }
              if (p.isMissile) {
                engine.detonateMissile(p);
              } else {
                engine.fx.armorHit(p.x, 0.85, p.z, { scale: p.isHeavy ? 1.15 : 0.9, dirX: p.vx, dirZ: p.vz });
                sound.playArmorHit({ x: p.x, z: p.z });
              }
              applyHullRockImpulse(enemy, enemy.hullAngle, p.vx, p.vz, p.isHeavy || p.isMissile, 'hitRockX', 'hitRockZ');
            }
            hitEnemy = true;
            break;
          }
        }
        }
        if (hitEnemy) {
          engine.terrainDestruction?.igniteOilAt?.(p.x, p.z, 1.25);
          engine.removeProjectile(i);
          continue;
        }
      } else {
        if (engine.contractState && engine.cargoServices.tryProjectileHitContainer(p)) {
          engine.removeProjectile(i);
          continue;
        }
        if (Math.hypot(engine.playerX - p.x, engine.playerZ - p.z) <= TANK_HIT_RADIUS.PLAYER) {
          if (p.isThermobaric) {
            engine.detonateThermobaricAt(
              p.x,
              p.z,
              (p.blastCells || INFERNO.BLAST_CELLS) * TILE_SIZE,
              p.damage,
              p.fromPlayer
            );
            engine.removeProjectile(i);
            continue;
          }
          const playerTarget = {
            x: engine.playerX,
            z: engine.playerZ,
            hullYaw: engine.playerHullAngle,
            turretYaw: engine.playerTurretAngle,
            hull: engine.assembledTank?.hull || HULL_CATALOG.bars_m1,
            turret: engine.assembledTank?.turret || TURRET_CATALOG.t_01,
            armorPanels: engine.playerArmorPanels,
          };
          const hitZone = p.isFlame ? 'hull' : Math.random() < 0.3 ? 'turret' : 'hull';
          const armorRes = resolveArmorHit({
            projectile: {
              vx: p.vx,
              vz: p.vz,
              penetration: p.isFlame ? 65 : 85 + (p.penetration || 0) * 1.35,
              baseDamage: p.damage * 10,
              moduleDamage: p.isFlame ? 8 : 34,
              ricochetAngleDeg: 70,
            },
            target: playerTarget,
            hitPoint: { x: p.x, y: hitZone === 'turret' ? 1.35 : 0.72, z: p.z },
            hitZone,
          });

          // Flame does not pierce armour, it burns through it: a puff is never stopped or
          // deflected; the side's armour still reduces its damage via computeEffectiveDamage.
          const outcome = p.isFlame
            ? 'penetration'
            : String(armorRes?.outcome || 'penetration').toLowerCase();
          const aspectStr = String(armorRes?.aspect || armorRes?.zone || 'front');
          const angleDeg = Number(armorRes?.impactAngleDeg ?? 0);
          const effArmor = Number(armorRes?.effectiveArmor ?? 100);
          const subTarget = armorRes?.subsystemTarget || armorRes?.subsystemHit || null;
          const modDmg = Number(armorRes?.moduleDamage ?? armorRes?.subsystemDamage ?? 0);

          if (
            outcome === 'ricochet' ||
            outcome === 'non_penetration' ||
            outcome === 'panel_stopped' ||
            outcome === 'stopped_by_panel'
          ) {
            sound.playObjectHit({ x: p.x, z: p.z });
            if (engine.fx?.ricochet) {
              engine.fx.ricochet(p.x, 0.9, p.z, { dirX: p.vx, dirZ: p.vz });
            } else {
              engine.spawnSparks(p.x, 0.9, p.z, 0x38bdf8, 9);
            }
            if (subTarget && modDmg > 0) {
              applySubsystemDamage(engine.subsystems, subTarget, modDmg * 0.45);
            }
            const msg =
              outcome === 'panel_stopped' || outcome === 'stopped_by_panel'
                ? `${t('ADD-ON ARMOR PANEL ABSORBED HIT!')}${armorRes?.panelBroke ? ` ${t('(PANEL SHATTERED!)')}` : ''}`
                : outcome === 'ricochet'
                ? t('SHELL RICOCHETED OFF {aspect} ARMOR ({angle}°)!', { aspect: t(aspectStr.toUpperCase()), angle: angleDeg.toFixed(0) })
                : t('ARMOR STOPPED SHELL ({aspect} {mm}mm)!', { aspect: t(aspectStr.toUpperCase()), mm: effArmor.toFixed(0) });
            engine.setStatusBanner(msg, 2.0);
            engine.emitHudUpdate();
          } else {
            if (subTarget && modDmg > 0) {
              const subRes = applySubsystemDamage(
                engine.subsystems,
                subTarget,
                modDmg
              );
              if (subRes?.destroyed) {
                engine.setStatusBanner(
                  t('CRITICAL HIT: {subTarget} DISABLED! AUTO-REPAIR IN 7s OR PRESS [1] REPAIR', { subTarget: t(subTarget.toUpperCase()) }),
                  2.8
                );
              }
            }
            const effDamage = computeEffectiveDamage(
              p.damage,
              p.penetration,
              engine.playerStats.armorByAspect[aspectStr] ?? engine.playerStats.armor
            );
            engine.damagePlayer(
              effDamage,
              p.isFlame ? null : { zone: hitZone, aspect: aspectStr },
              p.sourceWeapon || null
            );
            if (p.isFlame) {
              engine.fx.flameJet(p.x, 0.8, p.z, p.vx * 0.3, p.vz * 0.3, 1);
            } else if (p.isMissile) {
              engine.detonateMissile(p);
              applyHullRockImpulse(engine, engine.playerHullAngle, p.vx, p.vz, true, 'playerHitRockX', 'playerHitRockZ');
            } else {
              engine.fx.armorHit(p.x, 0.85, p.z, { scale: p.isHeavy ? 1.1 : 0.85, colorHex: 0xff6a30, dirX: p.vx, dirZ: p.vz });
              applyHullRockImpulse(engine, engine.playerHullAngle, p.vx, p.vz, p.isHeavy, 'playerHitRockX', 'playerHitRockZ');
            }
          }

          engine.terrainDestruction?.igniteOilAt?.(p.x, p.z, 1.25);
          engine.removeProjectile(i);
          continue;
        }
      }
    }
  }

  /** Handles surface VFX, audio, oil ignition, and heavy splash when a ballistic shell hits ground. */
  handleBallisticGroundImpact(p, groundY = 0) {
    const { engine } = this;
    if (p.isThermobaric) {
      engine.detonateThermobaricAt(
        p.x,
        p.z,
        (p.blastCells || INFERNO.BLAST_CELLS) * TILE_SIZE,
        p.damage,
        p.fromPlayer
      );
      return;
    }

    const gp = engine.worldToGrid ? engine.worldToGrid(p.x, p.z) : null;
    const cell = gp ? engine.grid?.[gp.row]?.[gp.col] : null;
    const isBridge = cell?.type === TileType.BRIDGE || cell?.type === TileType.RAIL_BRIDGE;
    const surface = isBridge ? TileType.ROAD : (cell?.surface ?? cell?.type ?? null);
    const isWater =
      !isBridge &&
      (surface === TileType.WATER ||
        surface === TileType.DEEP_WATER ||
        cell?.type === TileType.WATER ||
        cell?.type === TileType.DEEP_WATER);
    const isHeavy = p.bulletPower === BULLET_POWER.HEAVY;

    if (!isWater) {
      engine.terrainDestruction?.igniteOilAt?.(p.x, p.z, 1.25);
    }
    engine.fx?.groundImpact?.(p.x, groundY, p.z, {
      surface,
      isWater,
      isHeavy,
      isLight: p.weaponId === 'AUTOCANNON' || p.weaponId === 'HELI_AUTOCANNON',
      dirX: p.vx,
      dirZ: p.vz,
    });

    if (isHeavy) {
      sound.playExplosion?.(0.55, { x: p.x, z: p.z });
      const distToPlayer = Math.hypot(engine.playerX - p.x, engine.playerZ - p.z);
      if (distToPlayer < 14) {
        engine.screenShake = Math.max(engine.screenShake || 0, 0.18 * (1 - distToPlayer / 14));
      }
      const splashRadius = PROJECTILE_BALLISTICS.HEAVY_GROUND_SPLASH_RADIUS;
      const splashBaseDmg = (p.damage || 0) * PROJECTILE_BALLISTICS.HEAVY_GROUND_SPLASH_DAMAGE_MULT;
      if (splashBaseDmg > 0) {
        blastRepairStations(engine, p.x, p.z, splashRadius, (d) => splashBaseDmg * (1 - 0.5 * d / splashRadius));
        if (p.fromPlayer) {
          for (const enemy of [...(engine.enemies || [])]) {
            if (!enemy || enemy.hp <= DURABILITY.ZERO_HP) continue;
            const hitR = enemy.hitRadius ?? (enemy.isBoss ? TANK_HIT_RADIUS.DEFAULT_BOSS : TANK_HIT_RADIUS.DEFAULT);
            const dist = Math.hypot(enemy.x - p.x, enemy.z - p.z);
            if (dist <= splashRadius + hitR) {
              const falloff = 1 - 0.5 * Math.min(1, dist / (splashRadius + hitR));
              const aspect = determineHitAspect(
                { x: enemy.x, z: enemy.z, hullYaw: enemy.hullAngle },
                { x: p.x, z: p.z },
                'hull'
              );
              const isTitan = enemy.enemyClass === EnemyClass.BOSS_TITAN;
              const armorVal = isTitan
                ? engine.titanAspectArmor(enemy, aspect)
                : enemy.stats?.armorByAspect?.[aspect] ?? enemy.stats?.armor ?? 0;
              const eff = computeEffectiveDamage(splashBaseDmg * falloff, p.penetration, armorVal);
              if (eff > 0) {
                engine.damageEnemy(enemy, eff, { aspect, salvoId: p.salvoId ?? null });
              }
            }
          }
        } else if (engine.playerHp > 0) {
          const dist = Math.hypot(engine.playerX - p.x, engine.playerZ - p.z);
          if (dist <= splashRadius + TANK_HIT_RADIUS.PLAYER) {
            const falloff = 1 - 0.5 * Math.min(1, dist / (splashRadius + TANK_HIT_RADIUS.PLAYER));
            const aspect = determineHitAspect(
              { x: engine.playerX, z: engine.playerZ, hullYaw: engine.playerHullAngle },
              { x: p.x, z: p.z },
              'hull'
            );
            const armorVal = engine.playerStats?.armorByAspect?.[aspect] ?? engine.playerStats?.armor ?? 0;
            const eff = computeEffectiveDamage(splashBaseDmg * falloff, p.penetration, armorVal);
            if (eff > 0) {
              engine.damagePlayer(eff, { zone: 'hull', aspect }, p.weaponId || null);
            }
          }
        }
      }
    } else {
      sound.playObjectHit?.({ x: p.x, z: p.z });
    }
  }

  updateLasers(dt) {
    const { engine } = this;
    for (let i = engine.lasers.length - 1; i >= 0; i--) {
      const l = engine.lasers[i];
      l.life -= dt;
      if (l.life <= 0) {
        engine.fxGroup.remove(l.mesh);
        engine.lasers.splice(i, 1);
      } else {
        const ratio = l.life / l.maxLife;
        l.mesh.material.opacity = ratio;
      }
    }
  }
}

