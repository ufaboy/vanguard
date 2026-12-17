import * as THREE from 'three';
import {
  AIR_SUPPORT,
  APS,
  ARTILLERY,
  BASE_REPAIR,
  BULLET_POWER,
  CANNON_AMMO,
  DURABILITY,
  MISSILE,
  PLAYER_UPGRADES,
  RADAR_RANGE_CELLS,
  REPAIR_KIT,
  SMOKE,
  TANK_HIT_RADIUS,
  TILE_SIZE,
  UPGRADE,
  computeTankStats,
  getMaxApsAmmo,
  getMaxCannonAmmo,
  getMaxMissileAmmo,
  getMaxSmokeCharges,
  TANK_RIDE_HEIGHT,
} from '../constants.js';
import { PLAYER_TANK_CONFIG } from '../vehicles/tanks.js';
import { GameStatus, TileType } from '../types.js';
import { SECTORS } from '../levels.js';
import { sound } from '../sound.js';
import { createMissileVisual } from '../effects/index.js';
import {
  getTankDamageTier,
  stepTankDamageParticles,
  syncTankDamageMaterials,
} from '../effects/tank-damage-fx.js';
import { WRECK_SLOW_DURATION, WRECK_SLOW_MULTIPLIER } from './wreck-controller.js';
import { HEDGEHOG_CRUSH_SLOW_DURATION, HEDGEHOG_CRUSH_SLOW_MULT } from './enemy-combat.js';
import { markMaterialOwned, markOwned } from '../render/dispose.js';
import { cellMovement } from '../terrains/layers.js';
import { deckClearance } from '../render/models.js';
import { apsInterceptCost } from '../../sim/aps.js';
import { selectInitialAtgmTarget } from '../../sim/atgm.js';
import { JAMMER_ECM, isPointWithinJammerRadius } from '../../sim/jammer.js';
import { resetBrain } from '../../sim/behavior/index.js';
import { TERRAIN_SURFACES } from '../../sim/catalog.js';
import { sampleMissionTerrain } from '../../sim/missions.js';
import {
  computeSubsystemModifiers,
  stepAutomaticTrackRepair,
} from '../../sim/subsystems.js';
import {
  normalizeAngleSigned,
  stepAngleTowards,
  updatePlayerSensorContacts,
} from '../../sim/ai.js';
import { t } from '../../i18n/index.js';

const DEFAULT_SENSOR_TURRET = Object.freeze({ visionRange: 75 });

/**
 * Touch aiming. A mouse keeps the turret on the cursor, so a click fires at once. A tap sets the
 * aim point and the turret still has to traverse to it, so touch shots wait until the turret is
 * within ALIGN_RAD of the aim point. A tap queues one shot for up to TAP_TIMEOUT_SEC (covers the
 * traverse and a reload in progress); a held finger keeps firing while aligned.
 */
const TOUCH_FIRE = Object.freeze({
  ALIGN_RAD: (4 * Math.PI) / 180,
  TAP_TIMEOUT_SEC: 2.0,
});

/** Distributes up to `count` APS rounds across launchers in fill order without exceeding `maxTotal`. */
export function distributeApsRounds(apsAmmo, count, maxTotal) {
  const maxPerLauncher = Math.ceil(maxTotal / APS.LAUNCHERS.length);
  let currentTotal = apsAmmo.reduce((a, b) => a + b, 0);
  let remaining = count;
  while (remaining > 0 && currentTotal < maxTotal) {
    let addedAny = false;
    for (const launcherIdx of APS.FILL_ORDER) {
      if (currentTotal < maxTotal && apsAmmo[launcherIdx] < maxPerLauncher) {
        apsAmmo[launcherIdx]++;
        currentTotal++;
        remaining--;
        addedAny = true;
        if (remaining <= 0 || currentTotal >= maxTotal) break;
      }
    }
    if (!addedAny) break;
  }
}

export class PlayerController {
  constructor(engine) {
    this.tapShotTimer = 0;
    this.engine = engine;
  }

  syncPlayerVisuals(wheelDelta = 0, elapsed = 0) {
    const engine = this.engine;
    if (!engine.playerRig || !engine.modelFactory) return;
    engine.modelFactory.updatePlayerTankVisuals(
      engine.playerRig,
      engine.effectiveUpgrades,
      Boolean(engine.playerStats?.canHover),
      engine.missileAmmo,
      engine.apsAmmo,
      wheelDelta,
      elapsed,
      {
        atgm: Boolean(engine.atgmOwned),
        smoke: Boolean(engine.smokeOwned),
        recon: Boolean(engine.reconDroneOwned),
        reconDocked: !engine.reconDroneMission,
      }
    );
  }

  recomputePlayerStats(preserveRatio = true) {
    const engine = this.engine;
    const prevMax = engine.playerMaxHp || PLAYER_TANK_CONFIG.base.hp;
    const gun = PLAYER_UPGRADES[UPGRADE.CANNON][(engine.effectiveUpgrades.cannon || 1) - 1];
    const baseChassis =
      PLAYER_UPGRADES[UPGRADE.CHASSIS][(engine.effectiveUpgrades.chassis || 1) - 1];
    const chassis = baseChassis;
    const frame = PLAYER_UPGRADES[UPGRADE.FRAME][(engine.effectiveUpgrades.frame || 1) - 1];
    const engineComp = PLAYER_UPGRADES[UPGRADE.ENGINE][(engine.effectiveUpgrades.engine || 1) - 1];
    const armor = PLAYER_UPGRADES[UPGRADE.ARMOR][(engine.effectiveUpgrades.armor || 1) - 1];
    const radar = PLAYER_UPGRADES[UPGRADE.RADAR][(engine.effectiveUpgrades.radar || 1) - 1];

    const optEquip = [];
    if (engine.atgmOwned) {
      optEquip.push('ROCKET_LAUNCHER');
    }
    if (engine.apsOwned) {
      optEquip.push('APS_MODULE');
    }
    if (engine.reconDroneOwned) {
      optEquip.push('RECON_DRONE');
    }

    engine.playerStats = computeTankStats({
      gun,
      chassis,
      frame,
      engine: engineComp,
      armor,
      radar,
      optionalEquipment: optEquip,
    }, PLAYER_TANK_CONFIG.base);

    engine.playerMaxHp = engine.playerStats.maxHP;
    if (preserveRatio) {
      const delta = engine.playerMaxHp - prevMax;
      if (delta > 0) {
        engine.playerHp = Math.min(engine.playerMaxHp, engine.playerHp + delta);
      } else {
        engine.playerHp = Math.min(engine.playerMaxHp, engine.playerHp);
      }
    } else {
      engine.playerHp = engine.playerMaxHp;
    }

    if (engine.playerStats?.barrels !== 2) {
      engine.playerSalvoShot = 0;
      engine.playerSalvoResetTimer = 0;
    }

    if (engine.repairKitState) {
      engine.repairKitState.maxCharges = engine.getPlayerMaxRepairKitCharges();
    }

    engine.playerController.syncPlayerVisuals(0, engine.clock ? engine.clock.getElapsed() : 0);
  }

  getPlayerMaxCannonAmmo() {
    return getMaxCannonAmmo(this.engine.upgrades?.frame || 1);
  }

  getPlayerMaxApsAmmo() {
    return getMaxApsAmmo(this.engine.upgrades?.frame || 1);
  }

  getPlayerMaxMissileAmmo() {
    return getMaxMissileAmmo(this.engine.upgrades?.frame || 1);
  }

  getPlayerMaxRepairKitCharges() {
    return this.engine.getHqBonuses?.()?.repairMaxCharges ?? AIR_SUPPORT.REPAIR.defaultMaxCharges;
  }

  getPlayerMaxSmokeCharges() {
    return getMaxSmokeCharges(this.engine.upgrades?.frame || 1);
  }

  initApsLaunchers(rounds) {
    this.engine.apsAmmo = [0, 0, 0, 0];
    if (this.engine.addApsRounds) {
      this.engine.addApsRounds(rounds);
    } else {
      this.addApsRounds(rounds);
    }
  }

  addApsRounds(count) {
    const engine = this.engine;
    if (!engine.apsOwned) return;
    const maxTotal = engine.getPlayerMaxApsAmmo ? engine.getPlayerMaxApsAmmo() : this.getPlayerMaxApsAmmo();
    distributeApsRounds(engine.apsAmmo, count, maxTotal);
    engine.syncApsVisuals?.();
  }

  syncApsVisuals() {
    const engine = this.engine;
    engine.playerController.syncPlayerVisuals(0, engine.clock ? engine.clock.getElapsed() : 0);
  }

  persistRepairKitCharges() {
    const engine = this.engine;
    if (!engine.playerSave) return;
    engine.playerSave.repairKitCharges = engine.repairKitState?.charges ?? 0;
    engine.saveRepo?.savePlayerSave?.(engine.playerSave, { defer: engine.status === GameStatus.PLAYING });
  }

  /** Activates installed player tactical module in slot 1, 2, or 3 (Section 7.2 & 11.4). */
  activateModuleSlot(slotNumber) {
    const engine = this.engine;
    if (engine.status !== GameStatus.PLAYING) return;

    if (slotNumber === 1) {
      engine.callAirRepair();
      return;
    }

    if (slotNumber === 2) {
      if (!engine.smokeOwned) {
        engine.setStatusBanner(t('[2] SMOKE: INSTALL MODULE IN GARAGE'), 2.0);
        return;
      }
      if (engine.smokeCharges <= 0 || engine.smokeCooldown > 0) {
        engine.setStatusBanner(
          engine.smokeCharges <= 0 ? t('[2] TUCHA-S SMOKE: NO CHARGES REMAINING') : t('[2] TUCHA-S SMOKE ON COOLDOWN ({smokeCooldown}s)', { smokeCooldown: engine.smokeCooldown.toFixed(1) }),
          2.0
        );
        return;
      }
      engine.smokeCharges--;
      engine.smokeCooldown = SMOKE.COOLDOWN_SEC;
      engine.deploySmokeCloud(engine.playerX, engine.playerZ, 9.5, 8.0);
      sound.playFlamethrower();
      engine.setStatusBanner(
        t('[2] TUCHA-S AEROSOL SMOKE SCREEN DEPLOYED (OPTICAL LOS BLOCKED FOR 8s)'),
        2.6
      );
      engine.emitHudUpdate();
      return;
    }
  }

  deploySmokeCloud(x, z, radius = 9.5, duration = 8.0) {
    const engine = this.engine;
    engine.fx?.smokeScreen?.(x, z, {
      radius,
      duration,
      dirX: Math.sin(engine.playerTurretAngle || 0),
      dirZ: Math.cos(engine.playerTurretAngle || 0),
    });
    engine.smokeClouds.push({
      x,
      z,
      radius,
      remaining: duration,
      maxDuration: duration,
    });
    engine.playerController.breakEnemyLockInSmoke();
  }

  /** Checks whether world point `(x, z)` lies inside an active smoke screen. */
  isPointInSmoke(x, z) {
    const engine = this.engine;
    if (!Array.isArray(engine.smokeClouds) || engine.smokeClouds.length === 0) return false;
    for (const cloud of engine.smokeClouds) {
      if (!cloud || cloud.remaining <= 0) continue;
      const radius = cloud.radius || 4.75;
      if (Math.hypot(x - cloud.x, z - cloud.z) <= radius) {
        return true;
      }
    }
    return false;
  }

  /** Checks whether segment `(x0, z0) -> (x1, z1)` intersects any active smoke screen. */
  isSegmentInSmoke(x0, z0, x1, z1) {
    const engine = this.engine;
    if (!Array.isArray(engine.smokeClouds) || engine.smokeClouds.length === 0) return false;
    const dx = x1 - x0;
    const dz = z1 - z0;
    const distSq = dx * dx + dz * dz;
    for (const cloud of engine.smokeClouds) {
      if (!cloud || cloud.remaining <= 0) continue;
      const radius = cloud.radius || 4.75;
      let t = 0;
      if (distSq > 1e-6) {
        t = Math.max(0, Math.min(1, ((cloud.x - x0) * dx + (cloud.z - z0) * dz) / distSq));
      }
      const projX = x0 + t * dx;
      const projZ = z0 + t * dz;
      if (Math.hypot(cloud.x - projX, cloud.z - projZ) <= radius) {
        return true;
      }
    }
    return false;
  }

  /** Clears active enemy target locks, alerts, aims, and pursuit blocked by smoke. */
  breakEnemyLockInSmoke() {
    const engine = this.engine;
    engine.inSmoke = engine.isPointInSmoke(engine.playerX, engine.playerZ);
    if (engine.inSmoke) {
      engine.playerSpottedByEnemies = false;
    }
    if (!Array.isArray(engine.enemies)) return;
    for (const e of engine.enemies) {
      const blocked =
        engine.inSmoke ||
        !engine.hasLineOfSight(e.x, e.z, engine.playerX, engine.playerZ) ||
        (e.alertTarget && engine.isPointInSmoke(e.alertTarget.x, e.alertTarget.z));
      if (!blocked) continue;

      e.hasDetectedPlayer = false;
      e.alertTarget = null;
      e.alertTimer = 0;
      e.indirectAim = null;
      e.bossBarrage = null;
      e.movePlan = null;
      e.breachTarget = null;
      e.aiTimer = 0;
      e.brainCharging = false;
      if (e.infernoDashWindup > 0) {
        e.infernoDashWindup = 0;
        engine.clearInfernoDashBeam?.(e);
      }
      if (e.ai) {
        e.ai.state = 'patrol';
        e.ai.lastKnownTargetPos = null;
      }
      if (e.brain) resetBrain(e.brain);
      if (e.gunner) {
        e.gunner.contactTime = 0;
        e.gunner.lostTime = 999;
        e.gunner.shot = null;
      }
      if (Array.isArray(e.turrets)) {
        for (const t of e.turrets) {
          if (t.gunner) {
            t.gunner.contactTime = 0;
            t.gunner.lostTime = 999;
            t.gunner.shot = null;
          }
        }
      }
    }
  }

  firePlayerHomingMissile() {
    const engine = this.engine;
    if (engine.status !== GameStatus.PLAYING) return;
    if (!engine.atgmOwned) {
      engine.setStatusBanner(t('ATGM POD NOT INSTALLED — BUY IN GARAGE'), 2.0);
      return;
    }
    if (engine.missileAmmo <= 0 || engine.missileCooldown > 0) return;
    if (this.isInsideJammerSystemRadius()) {
      // A missile launched inside the ECM bubble would lose lock at the muzzle; keep it.
      sound.playJammerPulse();
      engine.setStatusBanner(t('ECM JAMMING ACTIVE! ATGM LOCK UNAVAILABLE!'), 2.0);
      return;
    }

    const initialSelection = selectInitialAtgmTarget({
      hardMode: engine.hardMode,
      playerX: engine.playerX,
      playerZ: engine.playerZ,
      enemies: engine.enemies,
      helicopters: engine.enemyHelicopters,
      trains: engine.trainController?.trains || [],
      ships: engine.ships || [],
      turrets: engine.defenseTurrets || [],
      factories: engine.worldStructures || [],
      enemyBaseAlive: engine.enemyBaseAlive,
      enemyBaseCenter: engine.getEnemyBaseCenter?.() || null,
      hasLineOfSight: (x0, z0, x1, z1) =>
        engine.enemyAi?.hasEnemyBaseLineOfSight?.(x0, z0) ??
        engine.hasLineOfSight?.(x0, z0, x1, z1) ??
        true,
      isEnemyVisible: (e) => engine.isEnemyVisibleToPlayer?.(e) ?? true,
      isHelicopterVisible: (h) => engine.helicopterController?.isVisibleToPlayer?.(h) ?? false,
      isTrainUnitVisible: (train, unit) =>
        engine.enemyAi?.isPointVisibleToPlayer?.(unit.x, unit.z, { ignoreTrain: train }) ?? true,
      isShipTargetVisible: () => true,
      isTurretVisible: (turret) =>
        engine.enemyAi?.isPointVisibleToPlayer?.(turret.x, turret.z) ?? true,
      isFactoryVisible: (factory) =>
        engine.enemyAi?.isFactoryVisibleToPlayer?.(factory) ?? true,
      isBaseRevealed: (x, z) =>
        Boolean(
          engine.isPointRevealedByPlayerBase?.(x, z) ||
          engine.isPointRevealedByReconDrone?.(x, z) ||
          engine.isPointRevealedByRadar?.(x, z)
        ),
    });
    if (!initialSelection.allowed) {
      engine.setStatusBanner(t('NO VISIBLE TARGET FOR ATGM'), 2.0);
      return;
    }

    engine.missileAmmo--;
    engine.medalTracker?.recordPlayerMissileFired();
    engine.playerSave.missileAmmo = engine.missileAmmo;
    engine.saveRepo.savePlayerSave(engine.playerSave, { defer: true });
    engine.missileCooldown = MISSILE.COOLDOWN;
    engine.recomputePlayerStats(true);
    sound.playMissileLaunch();

    const dirX = Math.sin(engine.playerTurretAngle);
    const dirZ = Math.cos(engine.playerTurretAngle);
    const startX = engine.playerX + dirX * 0.35;
    const startZ = engine.playerZ + dirZ * 0.35;
    const startY = 1.45;
    const soundHandle = sound.startMissileLoop({ x: startX, z: startZ });

    const mesh = createMissileVisual('player', 1.15);
    mesh.position.set(startX, startY, startZ);
    mesh.rotation.order = 'YXZ';
    mesh.rotation.y = engine.playerTurretAngle;
    mesh.rotation.x = -Math.PI / 2;
    engine.fxGroup.add(mesh);
    engine.fx.missileLaunch(startX, startY - 0.25, startZ, dirX, dirZ, { scale: 1, vertical: true });

    const worldSpeed = MISSILE.SPEED * TILE_SIZE;
    engine.projectiles.push({
      x: startX,
      z: startZ,
      vx: dirX * 0.01,
      vz: dirZ * 0.01,
      vy: worldSpeed * 0.45,
      yaw: engine.playerTurretAngle,
      pitch: -Math.PI / 2,
      flightY: startY,
      age: 0,
      fromPlayer: true,
      damage: MISSILE.DAMAGE,
      penetration: MISSILE.PENETRATION,
      bulletPower: BULLET_POWER.HEAVY,
      speed: worldSpeed,
      radius: MISSILE.HIT_RADIUS * TILE_SIZE * 0.5,
      life: MISSILE.MAX_LIFETIME,
      isHeavy: true,
      isMissile: true,
      targetHelicopter: initialSelection.targetHelicopter || null,
      targetEnemy: initialSelection.targetEnemy || null,
      targetTrainUnit: initialSelection.targetTrainUnit || null,
      targetShip: initialSelection.targetShip || null,
      targetTurret: initialSelection.targetTurret || null,
      targetFactory: initialSelection.targetFactory || null,
      targetBase: Boolean(initialSelection.targetBase),
      lastKnownTarget: initialSelection.lastKnownTarget || null,
      soundHandle,
      mesh,
    });

    engine.emitHudUpdate();
  }

  updateSmokeAndLoot(dt) {
    const engine = this.engine;
    for (let i = engine.smokeClouds.length - 1; i >= 0; i--) {
      const s = engine.smokeClouds[i];
      s.remaining -= dt;
      if (s.remaining <= 0) engine.smokeClouds.splice(i, 1);
    }
    engine.inSmoke = engine.isPointInSmoke(engine.playerX, engine.playerZ);

    const radarSpec = PLAYER_UPGRADES[UPGRADE.RADAR][(engine.effectiveUpgrades?.radar || 1) - 1];
    const radarRangeWorld = (radarSpec?.radarRangeCells ?? RADAR_RANGE_CELLS) * TILE_SIZE;
    const sp = (engine._sensorParams ||= {
      player: { x: 0, z: 0, turret: null },
      obstacles: [],
      fadeDuration: 5.0,
      isDetected: null,
    });
    sp.contactMap = engine.sensorContacts;
    sp.player.x = engine.playerX;
    sp.player.z = engine.playerZ;
    sp.player.turret = engine.assembledTank?.turret || DEFAULT_SENSOR_TURRET;
    sp.enemies = engine.enemies;
    sp.smokeClouds = engine.smokeClouds;
    sp.dt = dt;
    sp.isDetected = (e, dist) => {
      if (engine.hardMode) {
        return Boolean(engine.isEnemyVisibleToPlayer?.(e));
      }
      return (
        dist <= radarRangeWorld ||
        Boolean(engine.isPointRevealedByPlayerBase?.(e.x, e.z)) ||
        Boolean(engine.isPointRevealedByReconDrone?.(e.x, e.z))
      );
    };
    updatePlayerSensorContacts(sp);
  }

  updatePlayer(dt, elapsed) {
    const engine = this.engine;
    const subMods = computeSubsystemModifiers(engine.subsystems);
    if (engine.playerFireCooldown > 0) engine.playerFireCooldown -= dt;
    if (engine.playerSalvoResetTimer > 0) {
      engine.playerSalvoResetTimer -= dt;
      if (engine.playerSalvoResetTimer <= 0) {
        engine.playerSalvoShot = 0;
      }
    }
    if (engine.missileCooldown > 0)
      engine.missileCooldown = Math.max(0, engine.missileCooldown - dt);
    if (engine.reconDroneCooldown > 0)
      engine.reconDroneCooldown = Math.max(0, engine.reconDroneCooldown - dt);
    if (engine.apsRearmTimer > 0)
      engine.apsRearmTimer = Math.max(0, engine.apsRearmTimer - dt);
    if (engine.empTimer > 0) engine.empTimer = Math.max(0, engine.empTimer - dt);
    if (engine.playerEmpDisruptTimer > 0) {
      engine.playerEmpDisruptTimer = Math.max(0, engine.playerEmpDisruptTimer - dt);
    }
    const radarJammed = isPointWithinJammerRadius(
      engine.playerX,
      engine.playerZ,
      engine.enemies,
      JAMMER_ECM.RADAR_RADIUS_CELLS * TILE_SIZE
    );
    const apsJammed = this.isInsideJammerSystemRadius();
    if (apsJammed && !engine._prevApsJammed) {
      sound.playEcmStatic?.(true);
    } else if (radarJammed && !engine._prevRadarJammed && !apsJammed) {
      sound.playEcmStatic?.(false);
    }
    engine._prevRadarJammed = radarJammed;
    engine._prevApsJammed = apsJammed;
    if (apsJammed) {
      engine._playerEcmSparkTimer = (engine._playerEcmSparkTimer || 0) - dt;
      if (engine._playerEcmSparkTimer <= 0) {
        engine._playerEcmSparkTimer = 0.38 + Math.random() * 0.25;
        engine.fx?.electric?.(engine.playerX, 1.45, engine.playerZ, 0xfbbf24, 2, 0.65);
        engine.spawnSparks?.(engine.playerX, 1.45, engine.playerZ, 0xfde68a, 3);
      }
    } else {
      engine._playerEcmSparkTimer = 0;
    }
    if (engine.smokeCooldown > 0) engine.smokeCooldown = Math.max(0, engine.smokeCooldown - dt);

    stepAutomaticTrackRepair(engine.subsystems, dt);

    const canHover = engine.playerStats.canHover;
    const allTerrain = Boolean(engine.playerStats.allTerrain);

    const { row, col } = engine.worldToGrid(engine.playerX, engine.playerZ);
    const currentCell = engine.grid[row]?.[col];
    // A damaged amphibious chassis may leave its current water crossing without becoming trapped.
    if (engine.componentWaterEgress && !engine.checkTankWallCollision(
      engine.playerX, engine.playerZ, TANK_HIT_RADIUS.PLAYER, false
    )) engine.componentWaterEgress = false;
    const canCrossWater = engine.playerStats.canCrossWater || engine.componentWaterEgress;
    const playerHasDozer = Boolean(engine.playerLoadout?.optionalEquipment?.includes('DOZER_BLADE'));
    if (currentCell?.type === TileType.RUBBLE && playerHasDozer) {
      engine.terrainDestruction?.clearRubbleCell?.(currentCell);
    }
    const propHit = engine.terrainDestruction?.crushPropsNear?.(engine.playerX, engine.playerZ, 0.95, {
      rammerAngle: engine.playerHullAngle,
      rammerX: engine.playerX,
      rammerZ: engine.playerZ,
    });
    if (propHit?.crushedCarWreck && !playerHasDozer) {
      engine.playerWreckSlowTimer = Math.max(engine.playerWreckSlowTimer || 0, WRECK_SLOW_DURATION);
      engine.playerVx *= 0.65;
      engine.playerVz *= 0.65;
    }
    engine.onWater = currentCell?.type === TileType.DEEP_WATER;
    engine.onIce = !canHover && !allTerrain && currentCell?.type === TileType.ICE;
    engine.onSand = !canHover && !allTerrain && (currentCell?.type === TileType.SAND || currentCell?.type === TileType.ASH);
    // Traction of the cell's surface and object layers (SURFACE_CONFIGS), e.g. a crater on a road.
    const allTerrainSpeedMultiplier = engine.playerStats.allTerrainSpeedMultiplier ?? 1.0;
    const tileMove = cellMovement(currentCell, { allTerrain, allTerrainSpeedMultiplier, canHover });
    engine.inForest = currentCell?.type === TileType.FOREST && !currentCell?.isBurning;
    engine.inSmoke =
      engine.isPointInSmoke(engine.playerX, engine.playerZ) ||
      ((currentCell?.surface === TileType.OIL_SLICK || currentCell?.type === TileType.OIL_SLICK) &&
        Boolean(currentCell?.isBurning));

    const waterSpeedMult = engine.onWater && !canHover
      ? (engine.playerStats.canCrossWater ? (engine.playerStats.waterSpeedMultiplier || 1.0) : 0.6)
      : 1.0;

    const authoredMission = SECTORS[engine.currentSectorIndex];
    const terrainSample = sampleMissionTerrain(authoredMission, engine.playerX, engine.playerZ);
    engine.currentSurface = engine.onWater
      ? {
          ...TERRAIN_SURFACES.dirt,
          id: 'water',
          label: 'Deep Water',
          speedMultiplier: waterSpeedMult,
        }
      : tileMove
      ? { ...terrainSample.surface, ...tileMove }
      : terrainSample.surface;

    let inFwd = Number(engine.touchMoveY) || 0;
    let inRight = Number(engine.touchMoveX) || 0;
    if (engine.keys['KeyW'] || engine.keys['ArrowUp']) inFwd += 1;
    if (engine.keys['KeyS'] || engine.keys['ArrowDown']) inFwd -= 1;
    if (engine.keys['KeyA'] || engine.keys['ArrowLeft']) inRight -= 1;
    if (engine.keys['KeyD'] || engine.keys['ArrowRight']) inRight += 1;

    const len = Math.hypot(inFwd, inRight);
    if (len > 1) {
      inFwd /= len;
      inRight /= len;
    }

    const hpRatio = engine.playerHp / engine.playerMaxHp;
    const lowHpMult = hpRatio <= DURABILITY.LOW_RATIO ? DURABILITY.LOW_SPEED_MULT : 1.0;
    const rawSurfMult = engine.currentSurface?.speedMultiplier || 1.0;
    const surfMult = engine.onWater && !canHover
      ? waterSpeedMult
      : allTerrain && !tileMove?.affectsAllTerrain
        ? Math.max(allTerrainSpeedMultiplier, rawSurfMult)
        : rawSurfMult;
    // Rough ground (STONE) caps the top speed in cells per second instead of scaling it.
    const terrainSpeedCap = (tileMove?.maxSpeedCells ?? Infinity) * TILE_SIZE;
    // Contract towing slows the tank; a booby-trap blast stuns it briefly.
    const contractMods = engine.contractState ? engine.cargoServices.movementModifiers() : null;
    engine.playerWreckSlowTimer = Math.max(0, (engine.playerWreckSlowTimer || 0) - dt);
    const wreckSlowMult = engine.playerWreckSlowTimer > 0 ? WRECK_SLOW_MULTIPLIER : 1.0;
    engine.playerHedgehogSlowTimer = Math.max(0, (engine.playerHedgehogSlowTimer || 0) - dt);
    const hedgehogSlowMult = engine.playerHedgehogSlowTimer > 0 ? HEDGEHOG_CRUSH_SLOW_MULT : 1.0;
    const maxSpeed = Math.min(
      terrainSpeedCap,
      engine.playerStats.moveSpeed *
        TILE_SIZE *
        lowHpMult *
        surfMult *
        subMods.speedMultiplier *
        wreckSlowMult *
        hedgehogSlowMult *
        (contractMods?.speedMultiplier ?? 1)
    );

    const playerDamageTier = getTankDamageTier(engine.playerHp, engine.playerMaxHp);
    syncTankDamageMaterials(engine.playerRig, playerDamageTier);
    stepTankDamageParticles(engine.fx, this, dt, {
      x: engine.playerX,
      y: engine.playerRig?.root?.position?.y ?? TANK_RIDE_HEIGHT,
      z: engine.playerZ,
      hullAngle: engine.playerHullAngle,
      tier: playerDamageTier,
      scale: 1.0,
      subsystems: engine.subsystems,
    });

    const surfAccel = engine.currentSurface?.accelMultiplier || 1.0;
    const surfBrake = engine.currentSurface?.brakeMultiplier || 1.0;
    const lowTraction = Boolean(tileMove?.lowTraction);
    const accel = (lowTraction ? 4.5 : 22.0) * (allTerrain ? Math.max(1.0, surfAccel) : surfAccel);
    const drag = (lowTraction ? 1.8 : 20.0) * (allTerrain ? Math.max(1.0, surfBrake) : surfBrake);

    if (!subMods.immobilized && !contractMods?.stunned && len > 0) {
      const activeAzimuth = Number.isFinite(engine.targetCameraAzimuth)
        ? engine.targetCameraAzimuth
        : engine.cameraAzimuth;
      const quadrantOffset =
        Math.round((activeAzimuth - Math.PI * 0.25) / (Math.PI * 0.5)) *
        (Math.PI * 0.5);
      const rawX = inRight;
      const rawZ = -inFwd;
      const cosA = Math.cos(quadrantOffset);
      const sinA = Math.sin(quadrantOffset);
      const moveX = rawX * cosA + rawZ * sinA;
      const moveZ = -rawX * sinA + rawZ * cosA;

      const desiredHullAngle = Math.atan2(moveX, moveZ);
      const surfTurn = !canHover && !allTerrain ? (engine.currentSurface?.turnMultiplier || 1.0) : 1.0;
      const maxHullTurnStep =
        (((engine.assembledTank?.hull?.turnRate || 160) * Math.PI) / 180) *
        subMods.turnMultiplier *
        surfTurn *
        (contractMods?.turnMultiplier ?? 1) *
        dt *
        4.2;
      engine.playerHullAngle = stepAngleTowards(
        engine.playerHullAngle,
        desiredHullAngle,
        maxHullTurnStep
      );

      if (subMods.asymmetricPull !== 0) {
        engine.playerHullAngle = normalizeAngleSigned(
          engine.playerHullAngle + subMods.asymmetricPull * 0.45 * dt
        );
      }

      engine.playerVx = THREE.MathUtils.damp(
        engine.playerVx,
        moveX * maxSpeed,
        accel,
        dt
      );
      engine.playerVz = THREE.MathUtils.damp(
        engine.playerVz,
        moveZ * maxSpeed,
        accel,
        dt
      );
    } else {
      engine.playerVx = THREE.MathUtils.damp(engine.playerVx, 0, drag, dt);
      engine.playerVz = THREE.MathUtils.damp(engine.playerVz, 0, drag, dt);
    }

    const playerSpeed = Math.hypot(engine.playerVx, engine.playerVz);
    const speedRatio = maxSpeed > 0 ? Math.min(1.0, playerSpeed / maxSpeed) : 0;
    sound.updateEngineLoop(speedRatio, engine.garageOpen || engine.status !== GameStatus.PLAYING);

    const radius = 0.72;
    const playerMass = engine.playerStats?.totalMass ?? 90;
    const playerCanHover = Boolean(engine.playerStats?.canHover);
    const canCrushHedgehog = Boolean(engine.playerStats?.canCrushHedgehog);
    const isMoving = Math.abs(engine.playerVx) > 0.05 || Math.abs(engine.playerVz) > 0.05;
    const nextX = engine.playerX + engine.playerVx * dt;
    if (isMoving) {
      engine.enemyCombat.crushBoxObstacles(nextX, engine.playerZ, radius, true);
      const contX = engine.enemyCombat.crushContainerObstacles(nextX, engine.playerZ, radius, {
        mass: playerMass,
        hasDozer: playerHasDozer,
        isBoss: false,
        canHover: playerCanHover,
      });
      if (contX.slow) {
        engine.playerWreckSlowTimer = WRECK_SLOW_DURATION;
        engine.playerVx *= 0.65;
        engine.playerVz *= 0.65;
      }
      if (canCrushHedgehog && engine.enemyCombat.crushHedgehogObstacles(nextX, engine.playerZ, radius)) {
        engine.playerHedgehogSlowTimer = HEDGEHOG_CRUSH_SLOW_DURATION;
        engine.playerVx *= HEDGEHOG_CRUSH_SLOW_MULT;
        engine.playerVz *= HEDGEHOG_CRUSH_SLOW_MULT;
      }
    }
    const wreckX = engine.wreckController?.resolveTankInteraction?.(nextX, engine.playerZ, radius, {
      mass: playerMass,
      hasDozer: playerHasDozer,
      isBoss: false,
      curX: engine.playerX,
      curZ: engine.playerZ,
    });
    if (wreckX?.slow) {
      engine.playerWreckSlowTimer = WRECK_SLOW_DURATION;
      engine.playerVx *= 0.65;
      engine.playerVz *= 0.65;
    }
    const tryCornerSlide = (axis, blockedCoord, delta) => {
      const targetCoord = engine.physics?.findCornerSlideTarget?.(
        axis === 'x' ? blockedCoord : engine.playerX,
        axis === 'z' ? blockedCoord : engine.playerZ,
        radius,
        canCrossWater,
        axis
      );
      if (targetCoord == null) return false;
      const curPerp = axis === 'x' ? engine.playerZ : engine.playerX;
      const diff = targetCoord - curPerp;
      if (Math.abs(diff) <= 1e-4) return false;
      const slideStep = Math.min(Math.abs(diff), Math.max(Math.abs(delta), 2.5 * dt));
      const nudgedPerp = curPerp + Math.sign(diff) * slideStep;
      const testX = axis === 'x' ? engine.playerX : nudgedPerp;
      const testZ = axis === 'z' ? engine.playerZ : nudgedPerp;
      const wreckPerp = engine.wreckController?.resolveTankInteraction?.(testX, testZ, radius, {
        mass: playerMass,
        hasDozer: playerHasDozer,
        isBoss: false,
        curX: engine.playerX,
        curZ: engine.playerZ,
      });
      if (wreckPerp?.blocked || engine.checkTankWallCollision(testX, testZ, radius, canCrossWater)) {
        return false;
      }
      if (axis === 'x') engine.playerZ = nudgedPerp;
      else engine.playerX = nudgedPerp;
      const finalX = axis === 'x' ? blockedCoord : engine.playerX;
      const finalZ = axis === 'z' ? blockedCoord : engine.playerZ;
      if (!engine.checkTankWallCollision(finalX, finalZ, radius, canCrossWater)) {
        if (axis === 'x') engine.playerX = blockedCoord;
        else engine.playerZ = blockedCoord;
      }
      return true;
    };

    if (
      !wreckX?.blocked &&
      !engine.checkTankWallCollision(
        nextX,
        engine.playerZ,
        radius,
        canCrossWater
      )
    ) {
      engine.playerX = nextX;
    } else if (wreckX?.blocked || !tryCornerSlide('x', nextX, engine.playerVx * dt)) {
      engine.playerVx = 0;
    }

    const nextZ = engine.playerZ + engine.playerVz * dt;
    if (isMoving) {
      engine.enemyCombat.crushBoxObstacles(engine.playerX, nextZ, radius, true);
      const contZ = engine.enemyCombat.crushContainerObstacles(engine.playerX, nextZ, radius, {
        mass: playerMass,
        hasDozer: playerHasDozer,
        isBoss: false,
        canHover: playerCanHover,
      });
      if (contZ.slow) {
        engine.playerWreckSlowTimer = WRECK_SLOW_DURATION;
        engine.playerVx *= 0.65;
        engine.playerVz *= 0.65;
      }
      if (canCrushHedgehog && engine.enemyCombat.crushHedgehogObstacles(engine.playerX, nextZ, radius)) {
        engine.playerHedgehogSlowTimer = HEDGEHOG_CRUSH_SLOW_DURATION;
        engine.playerVx *= HEDGEHOG_CRUSH_SLOW_MULT;
        engine.playerVz *= HEDGEHOG_CRUSH_SLOW_MULT;
      }
    }
    const wreckZ = engine.wreckController?.resolveTankInteraction?.(engine.playerX, nextZ, radius, {
      mass: playerMass,
      hasDozer: playerHasDozer,
      isBoss: false,
      curX: engine.playerX,
      curZ: engine.playerZ,
    });
    if (wreckZ?.slow) {
      engine.playerWreckSlowTimer = WRECK_SLOW_DURATION;
      engine.playerVx *= 0.65;
      engine.playerVz *= 0.65;
    }
    if (
      !wreckZ?.blocked &&
      !engine.checkTankWallCollision(
        engine.playerX,
        nextZ,
        radius,
        canCrossWater
      )
    ) {
      engine.playerZ = nextZ;
    } else if (wreckZ?.blocked || !tryCornerSlide('z', nextZ, engine.playerVz * dt)) {
      engine.playerVz = 0;
    }

    const enemiesSnapshot = [...engine.enemies];
    for (let i = enemiesSnapshot.length - 1; i >= 0; i--) {
      const e = enemiesSnapshot[i];
      if (!e || e.hp <= 0 || !engine.enemies.includes(e)) continue;
      const eRadius = e.isBoss ? 1.12 : 0.72;
      const minDist = radius + eRadius;
      const dxE = engine.playerX - e.x;
      const dzE = engine.playerZ - e.z;
      const distE = Math.hypot(dxE, dzE);

      if (distE < minDist) {
        if (e.contactAbility && engine.enemyCombat.spendContactEnemy(e)) continue;

        const nx = distE > 1e-4 ? dxE / distE : Math.sin(engine.playerHullAngle);
        const nz = distE > 1e-4 ? dzE / distE : Math.cos(engine.playerHullAngle);
        const overlap = minDist - distE;

        const pushedX = engine.playerX + nx * overlap;
        const pushedZ = engine.playerZ + nz * overlap;
        if (
          !engine.checkTankWallCollision(
            pushedX,
            pushedZ,
            radius,
            canCrossWater
          )
        ) {
          engine.playerX = pushedX;
          engine.playerZ = pushedZ;
        }

        engine.playerVx *= 0.25;
        engine.playerVz *= 0.25;
      }
    }

    const dx = engine.aimWorld.x - engine.playerX;
    const dz = engine.aimWorld.z - engine.playerZ;
    let turretAligned = true;
    if (dx * dx + dz * dz > 0.01) {
      const targetTurretAngle = Math.atan2(dx, dz);
      const maxTurretStep =
        (((engine.assembledTank?.turret?.turnRate || 240) * Math.PI) / 180) *
        subMods.turretTurnMultiplier *
        dt *
        4.0;
      engine.playerTurretAngle = stepAngleTowards(
        engine.playerTurretAngle,
        targetTurretAngle,
        maxTurretStep
      );
      turretAligned =
        Math.abs(normalizeAngleSigned(targetTurretAngle - engine.playerTurretAngle)) <= TOUCH_FIRE.ALIGN_RAD;
    }

    engine.playerRecoil = THREE.MathUtils.damp(engine.playerRecoil, 0, 14, dt);
    engine.playerBarrelRecoils[0] = THREE.MathUtils.damp(
      engine.playerBarrelRecoils[0],
      0,
      16,
      dt
    );
    engine.playerBarrelRecoils[1] = THREE.MathUtils.damp(
      engine.playerBarrelRecoils[1],
      0,
      16,
      dt
    );
    engine.playerRig.barrelPivot.position.z = 0.46 - engine.playerRecoil;
    engine.playerGunElevation = THREE.MathUtils.damp(
      engine.playerGunElevation || 0,
      deckClearance(engine.playerRig, engine.playerTurretAngle - engine.playerHullAngle),
      10,
      dt
    );
    engine.playerRig.barrelPivot.rotation.x = -engine.playerGunElevation;
    if (engine.playerRig.c5Barrels) {
      engine.playerRig.c5Barrels[0].position.z = -engine.playerBarrelRecoils[0];
      engine.playerRig.c5Barrels[1].position.z = -engine.playerBarrelRecoils[1];
    }

    if (engine.playerFlashTimer > 0) {
      engine.playerFlashTimer -= dt;
      engine.playerRig.muzzleFlash.material.opacity = 0;
    }

    const groundY = engine.getGroundHeightAt?.(engine.playerX, engine.playerZ, { ramp: 0.85 }) || 0;
    const hoverY = groundY + (canHover ? 0.05 + Math.sin(elapsed * 4.0) * 0.012 : TANK_RIDE_HEIGHT);
    engine.playerRig.root.position.set(engine.playerX, hoverY, engine.playerZ);
    engine.playerRig.hull.rotation.order = 'YXZ';
    engine.playerRig.hull.rotation.y = engine.playerHullAngle;
    if (engine.playerHp > 0) {
      const rockDecay = Math.exp(-12 * dt);
      engine.playerHitRockX = (engine.playerHitRockX || 0) * rockDecay;
      engine.playerHitRockZ = (engine.playerHitRockZ || 0) * rockDecay;
      if (Math.abs(engine.playerHitRockX) < 1e-4) engine.playerHitRockX = 0;
      if (Math.abs(engine.playerHitRockZ) < 1e-4) engine.playerHitRockZ = 0;
      engine.playerRig.hull.rotation.x = engine.playerHitRockX;
      engine.playerRig.hull.rotation.z = engine.playerHitRockZ;
    }
    engine.playerGearState = engine.playerGearState || {};
    engine.driveGear(engine.playerRig, engine.playerGearState, engine.playerX, engine.playerZ, engine.playerHullAngle);
    engine.playerRig.turret.rotation.y = engine.playerTurretAngle;

    const speedMag = Math.hypot(engine.playerVx, engine.playerVz);
    engine.playerForwardSpeed = speedMag;
    engine.playerController.syncPlayerVisuals(speedMag * dt * 2.5, elapsed);

    const touchAim = engine.aimPointerType === 'touch';
    if (engine.isMouseDown && (!touchAim || turretAligned)) {
      engine.tryPlayerFire();
    } else if (this.tapShotTimer > 0) {
      this.tapShotTimer = Math.max(0, this.tapShotTimer - dt);
      if (turretAligned && engine.playerFireCooldown <= 0) engine.tryPlayerFire();
    }
  }

  /** A canvas tap: fire one shot at the tapped point once the turret is on it (see TOUCH_FIRE). */
  queueTapShot() {
    this.tapShotTimer = TOUCH_FIRE.TAP_TIMEOUT_SEC;
  }

  needsBaseMaintenance() {
    const engine = this.engine;
    if (engine.playerHp < engine.playerMaxHp) return true;
    for (const sub of Object.values(engine.subsystems || {})) {
      if (sub && typeof sub.hp === 'number' && sub.hp < sub.maxHp) return true;
    }
    for (const panel of Object.values(engine.playerArmorPanels || {})) {
      if (panel && typeof panel.integrity === 'number' && panel.integrity < (panel.maxIntegrity || 100)) {
        return true;
      }
    }
    const isSurvival = engine.modeRules?.fieldRearm === 'survival';
    const maxCannon = engine.getPlayerMaxCannonAmmo ? engine.getPlayerMaxCannonAmmo() : this.getPlayerMaxCannonAmmo();
    const baseRearmCap = isSurvival ? maxCannon : Math.min(maxCannon, CANNON_AMMO.BASE_REARM_CAP);
    if (engine.cannonAmmo < baseRearmCap) return true;

    const maxMissiles = engine.getPlayerMaxMissileAmmo
      ? engine.getPlayerMaxMissileAmmo()
      : getMaxMissileAmmo(engine.effectiveUpgrades?.frame || engine.upgrades?.frame || 1);
    const missileRearmCap = isSurvival ? maxMissiles : Math.min(maxMissiles, MISSILE.BASE_REARM_CAP);
    if (engine.atgmOwned && engine.missileAmmo < missileRearmCap) return true;

    const maxAps = engine.getPlayerMaxApsAmmo
      ? engine.getPlayerMaxApsAmmo()
      : getMaxApsAmmo(engine.effectiveUpgrades?.frame || engine.upgrades?.frame || 1);
    const apsRearmCap = isSurvival ? Math.min(maxAps, APS.SURVIVAL_BASE_REARM_CAP) : 0;
    const curAps = (engine.apsAmmo || []).reduce((sum, r) => sum + r, 0);
    if (isSurvival && engine.apsOwned && curAps < apsRearmCap) return true;

    return false;
  }

  updateBaseMaintenance(dt) {
    const engine = this.engine;
    if (!engine.baseAlive) {
      engine.inBaseRepairZone = false;
      engine.hqAutoRepairSparkTimer = 0;
      this._baseRepairBannerShown = false;
      return false;
    }

    const baseWorld = engine.sectorLoader.getCommandBaseCenter();
    engine.hqAutoRepairSparkTimer = 0;
    const distCells =
      Math.hypot(engine.playerX - baseWorld.x, engine.playerZ - baseWorld.z) /
      TILE_SIZE;

    const sector = SECTORS[engine.currentSectorIndex];
    const fpBonus = Math.max(0, ((sector?.baseFootprint?.cols || 2) - 2) * 0.5);
    engine.inBaseRepairZone = distCells <= BASE_REPAIR.RADIUS_CELLS + 1.0 + fpBonus;

    if (engine.inBaseRepairZone) {
      const needsService = this.needsBaseMaintenance();
      if (!engine.isGaragePaused && engine.airSupportController?.syncHqRepairDrone) {
        const droneOnStation = engine.airSupportController.syncHqRepairDrone(needsService);
        if (!needsService) {
          this._baseRepairBannerShown = false;
          return false;
        }
        if (!droneOnStation) return false;
      } else if (!needsService) {
        this._baseRepairBannerShown = false;
        return false;
      }

      let repairedAny = false;

      if (engine.playerHp < engine.playerMaxHp) {
        engine.playerHp = Math.min(
          engine.playerMaxHp,
          engine.playerHp + BASE_REPAIR.RATE * dt
        );
        repairedAny = true;
      }

      const subRate = (BASE_REPAIR.SUBSYSTEM_RATE || 10.0) * dt;
      if (engine.subsystems) {
        for (const sub of Object.values(engine.subsystems)) {
          if (sub && typeof sub.hp === 'number' && sub.hp < sub.maxHp) {
            sub.hp = Math.min(sub.maxHp, sub.hp + subRate);
            sub.repairProgress = 0;
            sub.repairDelayTimer = 0;
            sub.status =
              sub.hp >= sub.maxHp * 0.5
                ? 'normal'
                : sub.hp > 0
                  ? 'damaged'
                  : 'destroyed';
            repairedAny = true;
          }
        }
      }

      if (engine.playerArmorPanels) {
        for (const panel of Object.values(engine.playerArmorPanels)) {
          const maxInt = panel?.maxIntegrity || 100;
          if (panel && typeof panel.integrity === 'number' && panel.integrity < maxInt) {
            panel.integrity = Math.min(maxInt, panel.integrity + 4.5 * dt);
            if (panel.integrity >= 15) {
              panel.destroyed = false;
            }
            repairedAny = true;
          }
        }
      }

      // Manifest rule `fieldRearm: 'survival'`: the field garage refills fully, faster, with APS.
      const isSurvival = engine.modeRules?.fieldRearm === 'survival';
      const maxCannon = engine.getPlayerMaxCannonAmmo ? engine.getPlayerMaxCannonAmmo() : this.getPlayerMaxCannonAmmo();
      const baseRearmCap = isSurvival
        ? maxCannon
        : Math.min(maxCannon, CANNON_AMMO.BASE_REARM_CAP);
      const rearmInterval = isSurvival
        ? CANNON_AMMO.BASE_REARM_INTERVAL_SEC * 0.5
        : CANNON_AMMO.BASE_REARM_INTERVAL_SEC;
      if (engine.cannonAmmo < baseRearmCap) {
        engine.cannonBaseRearmTimer += dt;
        if (engine.cannonBaseRearmTimer >= rearmInterval) {
          engine.cannonBaseRearmTimer = 0;
          engine.cannonAmmo = Math.min(baseRearmCap, engine.cannonAmmo + 1);
          engine.spawnSparks?.(engine.playerX, 0.7, engine.playerZ, 0xf59e0b, 2);
          repairedAny = true;
          engine.emitHudUpdate?.();
        }
      } else {
        engine.cannonBaseRearmTimer = 0;
      }

      const maxMissiles = engine.getPlayerMaxMissileAmmo
        ? engine.getPlayerMaxMissileAmmo()
        : getMaxMissileAmmo(engine.effectiveUpgrades?.frame || engine.upgrades?.frame || 1);
      const missileRearmCap = isSurvival
        ? maxMissiles
        : Math.min(maxMissiles, MISSILE.BASE_REARM_CAP);
      const missileRearmInterval = isSurvival
        ? MISSILE.BASE_REARM_INTERVAL_SEC * 0.5
        : MISSILE.BASE_REARM_INTERVAL_SEC;
      if (engine.atgmOwned && engine.missileAmmo < missileRearmCap) {
        engine.missileBaseRearmTimer += dt;
        if (engine.missileBaseRearmTimer >= missileRearmInterval) {
          engine.missileBaseRearmTimer = 0;
          engine.missileAmmo = Math.min(missileRearmCap, engine.missileAmmo + 1);
          if (engine.playerSave && !isSurvival && !engine.contractState) {
            engine.playerSave.missileAmmo = engine.missileAmmo;
            engine.saveRepo?.savePlayerSave?.(engine.playerSave, { defer: true });
          }
          engine.recomputePlayerStats?.(true);
          engine.spawnSparks?.(engine.playerX, 0.7, engine.playerZ, 0x38bdf8, 2);
          repairedAny = true;
          engine.emitHudUpdate?.();
        }
      } else {
        engine.missileBaseRearmTimer = 0;
      }

      const maxAps = engine.getPlayerMaxApsAmmo
        ? engine.getPlayerMaxApsAmmo()
        : getMaxApsAmmo(engine.effectiveUpgrades?.frame || engine.upgrades?.frame || 1);
      const apsRearmCap = isSurvival ? Math.min(maxAps, APS.SURVIVAL_BASE_REARM_CAP) : 0;
      const curAps = (engine.apsAmmo || []).reduce((sum, r) => sum + r, 0);
      if (isSurvival && engine.apsOwned && curAps < apsRearmCap) {
        engine.apsBaseRearmTimer = (engine.apsBaseRearmTimer || 0) + dt;
        if (engine.apsBaseRearmTimer >= missileRearmInterval) {
          engine.apsBaseRearmTimer = 0;
          if (engine.addApsRounds) {
            engine.addApsRounds(1);
          } else {
            this.addApsRounds(1);
          }
          engine.recomputePlayerStats?.(true);
          engine.spawnSparks?.(engine.playerX, 0.7, engine.playerZ, 0x38bdf8, 2);
          repairedAny = true;
          engine.emitHudUpdate?.();
        }
      } else {
        engine.apsBaseRearmTimer = 0;
      }

      if (repairedAny) {
        if (!this._baseRepairBannerShown && !engine.statusMessage) {
          this._baseRepairBannerShown = true;
          engine.setStatusBanner?.(
            t('ALLIED BASE REPAIR & REARM BAY ACTIVE'),
            2.2
          );
        }
        engine.baseRepairSparkTimer -= dt;
        if (engine.baseRepairSparkTimer <= 0) {
          engine.baseRepairSparkTimer = BASE_REPAIR.SPARK_INTERVAL;
          engine.spawnSparks?.(engine.playerX, 0.7, engine.playerZ, 0x10b981, 2);
        }
      }
      return repairedAny;
    }
    this._baseRepairBannerShown = false;
    return false;
  }

  /** True while the player is inside the close-range APS / ATGM disruption radius of a living JAMMER or EMP surge. */
  isInsideJammerSystemRadius() {
    const engine = this.engine;
    if ((engine.playerEmpDisruptTimer || 0) > 0) return true;
    return isPointWithinJammerRadius(
      engine.playerX,
      engine.playerZ,
      engine.enemies,
      JAMMER_ECM.SYSTEM_RADIUS_CELLS * TILE_SIZE
    );
  }

  updateApsInterception() {
    const engine = this.engine;
    if (!engine.apsOwned || engine.apsRearmTimer > 0 || this.isInsideJammerSystemRadius()) return;
    const totalAmmo = engine.apsAmmo.reduce((a, b) => a + b, 0);
    if (totalAmmo <= 0) return;

    const detectWorldRadius = APS.DETECT_RADIUS * TILE_SIZE;
    // Player hull collision radius is TANK_HIT_RADIUS.PLAYER (0.85). Add safety margin for projectile & hull boundaries.
    const directHitThreatMargin = TANK_HIT_RADIUS.PLAYER + 0.45; // ~1.30m

    // 1. Direct-fire projectiles (shells, missiles, rockets)
    for (let i = engine.projectiles.length - 1; i >= 0; i--) {
      const p = engine.projectiles[i];
      const cost = apsInterceptCost(p);
      if (!cost || totalAmmo < cost) continue;

      const toPlayerX = engine.playerX - p.x;
      const toPlayerZ = engine.playerZ - p.z;
      const dist = Math.hypot(toPlayerX, toPlayerZ);
      if (dist > detectWorldRadius) continue;

      // Check if projectile is moving towards the player
      const speed = Math.hypot(p.vx, p.vz);
      const dot = toPlayerX * p.vx + toPlayerZ * p.vz;

      // If moving away and already beyond player hit boundary, ignore it
      if (dot <= 0 && dist > TANK_HIT_RADIUS.PLAYER + 0.2) continue;

      // Trajectory closest approach distance check for straight-flying projectiles
      if (speed > 0.1 && !p.isHoming) {
        // Cross product / speed gives perpendicular distance to the line of flight
        const cross = Math.abs(toPlayerX * p.vz - toPlayerZ * p.vx);
        const closestDistance = cross / speed;
        // If projectile line of flight does not intersect player's threat radius, ignore it
        if (closestDistance > directHitThreatMargin) continue;
      }

      // Check if an impassable obstacle (Brick or Concrete) stands between projectile and player
      if (!engine.hasLineOfSight(p.x, p.z, engine.playerX, engine.playerZ)) continue;

      if (engine.playerController.consumeApsLauncherTowards(p.x, p.z, 0.95, cost)) {
        engine.removeProjectile(i);
        return;
      }
    }

    // 2. Incoming artillery hazard zones (Howitzer, MLRS, Boss barrages)
    // Only intercept if the impact area will actually splash/damage the player
    const maxArtilleryThreatRadius = (ARTILLERY.SPLASH_RADIUS || 1.5) * TILE_SIZE + TANK_HIT_RADIUS.PLAYER + 0.25; // ~3.75 - 4.10m
    for (let i = engine.hazardZones.length - 1; i >= 0; i--) {
      const hz = engine.hazardZones[i];
      const cost = apsInterceptCost(hz);
      if (!cost || totalAmmo < cost) continue;
      const progress = 1 - hz.timer / hz.maxTimer;
      if (progress >= APS.ARTILLERY_ENGAGE_PROGRESS) {
        const dist = Math.hypot(hz.x - engine.playerX, hz.z - engine.playerZ);
        if (dist <= maxArtilleryThreatRadius && dist <= detectWorldRadius) {
          const shell = hz.shellMesh.position;
          if (engine.playerController.consumeApsLauncherTowards(shell.x, shell.z, shell.y, cost)) {
            engine.fxGroup.remove(hz.ringMesh);
            engine.fxGroup.remove(hz.fillMesh);
            engine.fxGroup.remove(hz.shellMesh);
            engine.hazardZones.splice(i, 1);
            return;
          }
        }
      }
    }
  }

  consumeApsLauncherTowards(threatX, threatZ, threatY = 0.95, cost = 1) {
    const engine = this.engine;
    if (engine.apsAmmo.reduce((sum, rounds) => sum + rounds, 0) < cost) return false;
    let remaining = cost;
    for (const idx of APS.FILL_ORDER) {
      const spent = Math.min(engine.apsAmmo[idx], remaining);
      engine.apsAmmo[idx] -= spent;
      remaining -= spent;
      if (!remaining) break;
    }

    engine.apsRearmTimer = APS.REARM_TIME;
    engine.syncApsVisuals();
    sound.playApsIntercept({ x: threatX, z: threatZ });

    const toX = threatX - engine.playerX;
    const toZ = threatZ - engine.playerZ;
    const toLen = Math.hypot(toX, toZ) || 1;
    engine.fx.apsIntercept(
      engine.playerX + (toX / toLen) * 0.75,
      1.05,
      engine.playerZ + (toZ / toLen) * 0.75,
      threatX,
      threatY,
      threatZ
    );
    engine.emitHudUpdate();
    return true;
  }

  tryPlayerFire() {
    const engine = this.engine;
    if (engine.playerFireCooldown > 0) return;
    this.tapShotTimer = 0;
    if (engine.cannonAmmo <= 0) {
      sound.playDryFire();
      engine.setStatusBanner(t('OUT OF AMMO! REARM AT BASE OR FIND AMMO CRATES'), 2.0);
      return;
    }
    engine.cannonAmmo--;

    engine.playerFlashTimer = 0.06;
    engine.shotsFired++;

    const dirX = Math.sin(engine.playerTurretAngle);
    const dirZ = Math.cos(engine.playerTurretAngle);
    const perpX = Math.cos(engine.playerTurretAngle);
    const perpZ = -Math.sin(engine.playerTurretAngle);
    const cannonIdx = Math.max(0, Math.min(4, (engine.effectiveUpgrades.cannon || 1) - 1));
    const flashOffset = engine.playerRig?.flashOffsets?.[cannonIdx];
    const muzzleDist =
      flashOffset != null ? 0.46 + flashOffset : 1.48 + cannonIdx * 0.14;
    const { x: muzzleX, z: muzzleZ } = engine.traceMuzzle(
      engine.playerX,
      engine.playerZ,
      dirX,
      dirZ,
      muzzleDist,
      true
    );

    const worldSpeed = engine.playerStats.bulletSpeed * TILE_SIZE;
    const isHeavy = engine.playerStats.bulletPower === BULLET_POWER.HEAVY;

    if (engine.playerStats.barrels === 2) {
      const barrelIdx = engine.playerSalvoShot || 0;
      const isSecondShot = barrelIdx === 1;

      if (isSecondShot) {
        const fullCooldown = engine.playerStats.fireCooldown || 0.88;
        engine.playerFireCooldown = fullCooldown;
        engine.playerMaxFireCooldown = fullCooldown;
        engine.playerSalvoShot = 0;
        engine.playerSalvoResetTimer = 0;
      } else {
        const interCooldown = engine.playerStats.interBarrelCooldown || 0.5;
        engine.playerFireCooldown = interCooldown;
        engine.playerMaxFireCooldown = interCooldown;
        engine.playerSalvoShot = 1;
        engine.playerSalvoResetTimer = engine.playerStats.fireCooldown || 0.88;
        engine._currentSalvoId = (engine._currentSalvoId || 0) + 1;
      }

      engine.playerRecoil = 0.07;
      engine.playerBarrelRecoils[barrelIdx] = 0.24;

      const sideSign = barrelIdx === 0 ? -1 : 1;
      const latOffset =
        sideSign * (engine.playerStats.barrelOffset || 0.22) * TILE_SIZE * 0.45;

      if (engine.playerRig?.muzzleFlash) {
        engine.playerRig.muzzleFlash.position.x = sideSign * 0.14;
      }

      const { x: shotX, z: shotZ } = engine.traceMuzzle(
        engine.playerX,
        engine.playerZ,
        dirX,
        dirZ,
        muzzleDist,
        true,
        perpX * latOffset,
        perpZ * latOffset
      );
      engine.spawnProjectile(
        shotX,
        shotZ,
        dirX,
        dirZ,
        true,
        engine.playerStats.damage,
        engine.playerStats.penetration,
        engine.playerStats.bulletPower,
        worldSpeed,
        isHeavy
      );
      const spawned = engine.projectiles?.[engine.projectiles.length - 1];
      if (spawned) spawned.salvoId = engine._currentSalvoId || 1;
      engine.playerController.firePlayerMuzzleFx(shotX, shotZ, dirX, dirZ, isHeavy);
    } else {
      const fullCooldown = engine.playerStats.fireCooldown || 1.25;
      engine.playerFireCooldown = fullCooldown;
      engine.playerMaxFireCooldown = fullCooldown;
      engine.playerRecoil = 0.22;
      if (engine.playerRig?.muzzleFlash) {
        engine.playerRig.muzzleFlash.position.x = 0;
      }
      engine.spawnProjectile(
        muzzleX,
        muzzleZ,
        dirX,
        dirZ,
        true,
        engine.playerStats.damage,
        engine.playerStats.penetration,
        engine.playerStats.bulletPower,
        worldSpeed,
        isHeavy
      );
      engine.playerController.firePlayerMuzzleFx(muzzleX, muzzleZ, dirX, dirZ, isHeavy);
    }
    sound.playCannonShot(isHeavy);
  }

  firePlayerMuzzleFx(x, z, dirX, dirZ, isHeavy) {
    const engine = this.engine;
    const muzzle = engine.physics.getRigMuzzle(engine.playerRig, engine.playerX, engine.playerZ, dirX, dirZ);
    const cannonTier = engine.effectiveUpgrades.cannon || 1;
    engine.fx.muzzleFlash(x, muzzle.y, z, dirX, dirZ, {
      scale: (isHeavy ? 1.15 : 0.9) + cannonTier * 0.05,
      tint: 0xffb347,
    });
  }

  damagePlayer(dmg, componentHit = null, sourceWeapon = null) {
    const engine = this.engine;
    if (!(dmg > 0) || engine.playerHp <= 0) return;
    engine.playerHp -= dmg;
    if (engine.playerHpFloorRatio > 0) {
      engine.playerHp = Math.max(engine.playerHp, engine.playerMaxHp * engine.playerHpFloorRatio);
    }
    engine.medalTracker?.recordPlayerDamage({ amount: dmg, sourceWeapon });
    if (engine.contractState) engine.cargoServices.onPlayerDamaged(dmg);
    if (componentHit) engine.tryDamageComponent(dmg, componentHit);
    if (sourceWeapon !== 'fire') {
      engine.screenShake = Math.max(engine.screenShake, 0.4);
      sound.playArmorHit({ x: engine.playerX, z: engine.playerZ });
    }

    const triggerThreshold = engine.playerMaxHp * REPAIR_KIT.TRIGGER_RATIO;
    if (
      engine.repairKitCount > 0 &&
      engine.playerHp > DURABILITY.ZERO_HP &&
      engine.playerHp <= triggerThreshold
    ) {
      engine.repairKitCount--;
      engine.playerHp = Math.min(engine.playerMaxHp, engine.playerHp + REPAIR_KIT.RESTORE_AMOUNT);
      sound.playPowerUp();
      sound.playEngineerWeld({ x: engine.playerX, z: engine.playerZ });
      engine.spawnSparks(engine.playerX, 0.9, engine.playerZ, 0x10b981, 14);
      engine.setStatusBanner(
        t('EMERGENCY REPAIR KIT TRIGGERED! RESTORED +{RESTORE_AMOUNT} HP', { RESTORE_AMOUNT: REPAIR_KIT.RESTORE_AMOUNT }),
        3.0
      );
      engine.emitHudUpdate();
      return;
    }

    if (engine.playerHp <= DURABILITY.ZERO_HP) {
      engine.playerHp = 0;
      engine.status = GameStatus.GAME_OVER;
      engine.wasDefeated = true;
      engine.defeatCinematicsTimer = 2.8;
      sound.stopEngineLoop();
      sound.playExplosion(2.0, { x: engine.playerX, z: engine.playerZ });
      this.triggerPlayerCatastrophicDestruction();
      const playerWreck = engine.wreckController?.spawnTankWreck?.({
        x: engine.playerX,
        z: engine.playerZ,
        yaw: engine.playerHullAngle ?? 0,
        isBoss: false,
      });
      if (playerWreck && engine.playerRig?.hull) {
        engine.playerRig.hull.visible = false;
      }
      engine.fx?.tankDestroyed?.(engine.playerX, engine.playerZ, { boss: false, player: true });
      engine.terrainDestruction?.igniteOilAt?.(engine.playerX, engine.playerZ, 1.8);
      engine.rollbackBattlePurchases?.();
      engine.restoreAllComponents();
      engine.endScenarioOnPlayerDestroyed();
      engine.settleMissionDefeat();
      engine.setStatusBanner?.(t('CATASTROPHIC AMMO COOK-OFF — TANK DESTROYED!'), 3.2);
      engine.emitHudUpdate();
    }
  }

  triggerPlayerCatastrophicDestruction() {
    const { engine } = this;
    engine.screenShake = Math.max(engine.screenShake || 0, 1.15);
    if (engine.explosionLight) {
      engine.explosionLight.position.set(engine.playerX, 2.8, engine.playerZ);
      engine.explosionLight.intensity = 9.5;
    }

    const rig = engine.playerRig;
    if (rig) {
      if (rig.muzzleFlash) rig.muzzleFlash.visible = false;
      if (rig.root?.traverse) {
        rig.root.traverse((obj) => {
          if (!obj.isMesh || obj === rig.shadowMesh || obj === rig.muzzleFlash) return;
          const scorchMat = (mat) => {
            if (!mat || typeof mat.clone !== 'function') return mat;
            const cloned = markMaterialOwned(mat.clone());
            if (cloned.color) cloned.color.multiplyScalar(0.26);
            if (typeof cloned.roughness === 'number') cloned.roughness = 0.92;
            if (typeof cloned.metalness === 'number') cloned.metalness = 0.35;
            if (cloned.emissive) {
              cloned.emissive.setHex(0x3b1105);
              cloned.emissiveIntensity = 0.55;
            }
            return cloned;
          };
          obj.material = Array.isArray(obj.material)
            ? obj.material.map(scorchMat)
            : scorchMat(obj.material);
        });
      }

      if (rig.hull) {
        rig.hull.position.y = -0.06;
        rig.hull.rotation.x = 0.14;
        rig.hull.rotation.z = -0.11;
        const ringPit = markOwned(
          new THREE.Mesh(
            new THREE.CylinderGeometry(0.46, 0.42, 0.12, 16),
            new THREE.MeshStandardMaterial({
              color: 0xff4500,
              emissive: 0xff3300,
              emissiveIntensity: 1.8,
              roughness: 0.4,
              metalness: 0.2,
            })
          )
        );
        ringPit.position.set(0, 0.42, 0);
        rig.hull.add(ringPit);
        rig.cookOffRingMesh = ringPit;
      }
    }

    const angle = Math.random() * Math.PI * 2;
    const hSpeed = 2.2 + Math.random() * 1.1;
    engine.playerDeathState = {
      elapsed: 0,
      turretVx: Math.cos(angle) * hSpeed,
      turretVy: 9.5 + Math.random() * 1.8,
      turretVz: Math.sin(angle) * hSpeed,
      rotVx: (Math.random() < 0.5 ? 1 : -1) * (6.2 + Math.random() * 2.5),
      rotVy: (Math.random() - 0.5) * 4.5,
      rotVz: (Math.random() < 0.5 ? 1 : -1) * (5.4 + Math.random() * 2.5),
      bounces: 0,
      turretSettled: false,
      secondaryBlast1: false,
      secondaryBlast2: false,
      smokeAcc: 0,
    };

    if (engine.fxGroup && Array.isArray(engine.particles)) {
      for (let i = 0; i < 7; i++) {
        const plateMesh = markOwned(
          new THREE.Mesh(
            new THREE.BoxGeometry(
              0.22 + Math.random() * 0.24,
              0.06 + Math.random() * 0.05,
              0.18 + Math.random() * 0.22
            ),
            new THREE.MeshStandardMaterial({
              color: 0x1f242d,
              emissive: 0x451204,
              emissiveIntensity: 0.65,
              roughness: 0.88,
              metalness: 0.45,
            })
          )
        );
        const a = (i / 7) * Math.PI * 2 + Math.random() * 0.5;
        const spd = 3.2 + Math.random() * 3.8;
        plateMesh.position.set(
          engine.playerX + Math.cos(a) * 0.35,
          0.55 + Math.random() * 0.25,
          engine.playerZ + Math.sin(a) * 0.35
        );
        plateMesh.rotation.set(Math.random() * 3, Math.random() * 3, Math.random() * 3);
        engine.fxGroup.add(plateMesh);
        engine.particles.push({
          mesh: plateMesh,
          life: 1.8 + Math.random() * 0.9,
          maxLife: 2.7,
          vx: Math.cos(a) * spd,
          vy: 5.5 + Math.random() * 4.2,
          vz: Math.sin(a) * spd,
          gravity: 15.5,
          rotSpeedX: (Math.random() - 0.5) * 14,
          rotSpeedY: (Math.random() - 0.5) * 14,
        });
      }
    }
  }

  updatePlayerDeathSequence(dt) {
    const { engine } = this;
    const st = engine.playerDeathState;
    if (!st) return;
    st.elapsed += dt;
    st.smokeAcc += dt;

    const rig = engine.playerRig;
    const turret = rig?.turret;
    if (rig?.cookOffRingMesh?.material) {
      rig.cookOffRingMesh.material.emissiveIntensity =
        1.1 + Math.sin(st.elapsed * 18) * 0.45 + Math.max(0, 1.2 - st.elapsed * 0.4);
    }

    if (turret && !st.turretSettled) {
      turret.position.x += st.turretVx * dt;
      turret.position.z += st.turretVz * dt;
      turret.position.y += st.turretVy * dt;
      st.turretVy -= 18.5 * dt;

      turret.rotation.x += st.rotVx * dt;
      turret.rotation.y += st.rotVy * dt;
      turret.rotation.z += st.rotVz * dt;

      if (st.smokeAcc >= 0.045) {
        st.smokeAcc = 0;
        const tx = engine.playerX + turret.position.x;
        const ty = Math.max(0.2, turret.position.y);
        const tz = engine.playerZ + turret.position.z;
        engine.spawnSparks?.(tx, ty, tz, 0x475569, 2);
        engine.spawnSparks?.(tx, ty, tz, 0xff6b1a, 3);
      }

      if (turret.position.y <= 0.24 && st.turretVy < 0) {
        const impactX = engine.playerX + turret.position.x;
        const impactZ = engine.playerZ + turret.position.z;
        if (st.bounces === 0) {
          turret.position.y = 0.24;
          st.turretVy = -st.turretVy * 0.34;
          st.turretVx *= 0.52;
          st.turretVz *= 0.52;
          st.rotVx *= 0.45;
          st.rotVy *= 0.45;
          st.rotVz *= 0.45;
          st.bounces = 1;
          sound.playObjectHit?.({ x: impactX, z: impactZ });
          engine.screenShake = Math.max(engine.screenShake || 0, 0.42);
          engine.spawnSparks?.(impactX, 0.25, impactZ, 0xffaa33, 14);
          engine.fx?.scorch?.(impactX, impactZ, 0.95);
        } else {
          turret.position.y = 0.18;
          st.turretVy = 0;
          st.turretVx = 0;
          st.turretVz = 0;
          st.turretSettled = true;
          sound.playObjectHit?.({ x: impactX, z: impactZ });
          engine.spawnSparks?.(impactX, 0.2, impactZ, 0xff8822, 8);
        }
      }
    }

    if (!st.secondaryBlast1 && st.elapsed >= 0.28) {
      st.secondaryBlast1 = true;
      sound.playExplosion(1.35, { x: engine.playerX, z: engine.playerZ });
      engine.screenShake = Math.max(engine.screenShake || 0, 0.6);
      engine.spawnSparks?.(engine.playerX, 0.7, engine.playerZ, 0xffaa00, 18);
    }

    if (!st.secondaryBlast2 && st.elapsed >= 0.68) {
      st.secondaryBlast2 = true;
      sound.playExplosion(1.5, { x: engine.playerX, z: engine.playerZ });
      engine.screenShake = Math.max(engine.screenShake || 0, 0.72);
      engine.spawnSparks?.(engine.playerX, 0.85, engine.playerZ, 0xff5500, 22);
    }
  }
}
