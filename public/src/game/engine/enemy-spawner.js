import * as THREE from 'three';
import { createEnemyAIState } from '../../sim/ai.js';
import { createEnemySubsystems } from '../../sim/subsystems.js';
import {
  createBrain,
  createGunnerState,
  resolveBehaviorActions,
  resolveBehaviorMode,
} from '../../sim/behavior/index.js';
import { ARMOR_PANEL_CATALOG, HULL_CATALOG, TURRET_CATALOG } from '../../sim/catalog.js';
import { SeededRng } from '../../sim/rng.js';
import { equipAbilities } from '../abilities/index.js';
import { analyticsManager } from '../../app/analyticsManager.js';
import { findBorderIngressCell } from '../campaign-navigation.js';
import { factoryExit } from '../terrains/factory-layout.js';
import {
  ARTILLERY,
  BOSS_APPROACH,
  BOSS_APS,
  TANK_HIT_RADIUS,
  computeTankStats,
  TANK_RIDE_HEIGHT,
} from '../constants.js';
import { createEncounterState, remainingEncounterEnemies, updateEncounters } from '../encounters.js';
import { scaleEncounterGroups } from '../difficulty.js';
import { GRID_SIZE, SECTORS, TILE_SIZE } from '../levels.js';
import { sound } from '../sound.js';
import { SECTOR_BOSS_CONFIGS } from '../vehicles/tanks.js';
import {
  EnemyClass,
  GameStatus,
  SPECIAL_ENEMY_CATALOG,
  TANK_CONFIGS,
  TANK_TYPES,
  TileType,
} from '../types.js';
import { t } from '../../i18n/index.js';

const WAVE_EDGE_ENTRIES = Object.freeze({
  north: [
    { row: 2, col: 7 },
    { row: 2, col: 20 },
    { row: 2, col: 33 },
  ],
  east: [
    { row: 7, col: 37 },
    { row: 19, col: 37 },
    { row: 32, col: 37 },
  ],
  south: [
    { row: 37, col: 33 },
    { row: 37, col: 20 },
    { row: 37, col: 7 },
  ],
  west: [
    { row: 32, col: 2 },
    { row: 19, col: 2 },
    { row: 7, col: 2 },
  ],
});

/** Manages enemy/boss spawning, border ingress, wave/encounter scheduling, and enemy factory setup. */
export class EnemySpawnerController {
  constructor(engine) {
    this.engine = engine;
  }

  getSpawnPosition() {
    const { engine } = this;
    const safeMinDist = 14.0;
    const pickSafePosition = (positions) => {
      if (!positions.length) return null;
      const far = positions.filter(
        (p) => Math.hypot(p.x - engine.playerX, p.z - engine.playerZ) >= safeMinDist
      );
      if (far.length > 0) {
        const idx = (engine.spawnerRoundRobinIdx || 0) % far.length;
        engine.spawnerRoundRobinIdx = (engine.spawnerRoundRobinIdx || 0) + 1;
        return far[idx];
      }
      let farthest = positions[0];
      let maxDist = -1;
      for (const p of positions) {
        const d = Math.hypot(p.x - engine.playerX, p.z - engine.playerZ);
        if (d > maxDist) {
          maxDist = d;
          farthest = p;
        }
      }
      engine.spawnerRoundRobinIdx = (engine.spawnerRoundRobinIdx || 0) + 1;
      return farthest;
    };

    const configuredEntrances = engine.sectorEntrances;
    if (Array.isArray(configuredEntrances) && configuredEntrances.length > 0) {
      const freePositions = configuredEntrances
        .map((entry) => engine.gridToWorld(entry.row, entry.col))
        .filter((pos) => !engine.enemies.some((e) => Math.hypot(e.x - pos.x, e.z - pos.z) < 1.8));
      return pickSafePosition(freePositions);
    }
    const waveEdge = engine.waveState?.edge ?? null;
    const fallbackEntries = waveEdge
      ? WAVE_EDGE_ENTRIES[waveEdge] || WAVE_EDGE_ENTRIES.north
      : [
          { row: 2, col: 5 },
          { row: 2, col: 13 },
          { row: 2, col: 22 },
          { row: 2, col: 30 },
        ];
    const freeFallbacks = fallbackEntries
      .map((entry) => engine.gridToWorld(entry.row, entry.col))
      .filter((pos) => !engine.enemies.some((e) => Math.hypot(e.x - pos.x, e.z - pos.z) < 1.8));
    return pickSafePosition(freeFallbacks) || engine.gridToWorld(2, 17);
  }

  /**
   * Resolves a clear, unoccupied border spawn position and straight entry target
   * for an enemy heading toward `targetCell`.
   */
  resolveBorderSpawn(
    targetCell,
    {
      enemyClass = null,
      isBoss = false,
      canCrossWater = null,
      outsideMargin = null,
      minPlayerDist = 10,
      losAvoidDist = 0,
    } = {}
  ) {
    const { engine } = this;
    const radius = isBoss ? 1.12 : 0.72;
    const margin = outsideMargin ?? (isBoss ? 3.6 : 2.8);
    const halfArena = (GRID_SIZE * TILE_SIZE) / 2;
    const waterAllowed =
      canCrossWater ??
      Boolean(
        isBoss || (enemyClass && engine.getEnemyLoadoutStats(enemyClass)?.canCrossWater)
      );
    const toSpawnCoords = (edge, entryX, entryZ) => {
      const inset = isBoss ? 1.35 : TILE_SIZE * 0.5;
      if (edge === 'west') {
        return {
          spawnPos: { x: -halfArena - margin, z: entryZ },
          entryTarget: { x: -halfArena + inset, z: entryZ },
        };
      }
      if (edge === 'east') {
        return {
          spawnPos: { x: halfArena + margin, z: entryZ },
          entryTarget: { x: halfArena - inset, z: entryZ },
        };
      }
      if (edge === 'south') {
        return {
          spawnPos: { x: entryX, z: halfArena + margin },
          entryTarget: { x: entryX, z: halfArena - inset },
        };
      }
      return {
        spawnPos: { x: entryX, z: -halfArena - margin },
        entryTarget: { x: entryX, z: -halfArena + inset },
      };
    };

    const allEdges = Boolean(engine.waveState);
    const waveEdge = engine.waveState?.edge ?? null;
    const findIngressForEdges = (edges) =>
      findBorderIngressCell(engine.grid, targetCell, waterAllowed, {
        radius,
        tileSize: TILE_SIZE,
        ...(edges
          ? {
              edges,
              maxEdgeRow: GRID_SIZE - 1,
              maxSearchRow: GRID_SIZE - 1,
            }
          : {}),
        isOccupied: (wx, wz, info) => {
          const { spawnPos } = toSpawnCoords(info.edge, wx, wz);
          return engine.enemies.some((e) => {
            const minSep = radius + (e.isBoss ? 1.12 : 0.72) + 0.65;
            return (
              Math.hypot(e.x - wx, e.z - wz) < minSep ||
              Math.hypot(e.x - spawnPos.x, e.z - spawnPos.z) < minSep
            );
          });
        },
        isCrowded: (wx, wz, info) => {
          const { spawnPos } = toSpawnCoords(info.edge, wx, wz);
          return engine.enemies.some(
            (e) =>
              Math.hypot(e.x - wx, e.z - wz) < 4.6 ||
              Math.hypot(e.x - spawnPos.x, e.z - spawnPos.z) < 4.6
          );
        },
        isSafeFromPlayer: (wx, wz) => {
          if (engine.playerX === undefined || engine.playerZ === undefined) return true;
          const d = Math.hypot(engine.playerX - wx, engine.playerZ - wz);
          if (d < minPlayerDist) return false;
          if (
            losAvoidDist > 0 &&
            d < losAvoidDist &&
            engine.hasLineOfSight?.(engine.playerX, engine.playerZ, wx, wz)
          ) {
            return false;
          }
          return true;
        },
      });

    const ingress = allEdges
      ? findIngressForEdges([waveEdge]) ||
        findIngressForEdges(['north', 'east', 'south', 'west'])
      : findIngressForEdges(null);

    if (!ingress) return null;
    return {
      ingress,
      ...toSpawnCoords(ingress.edge, ingress.entryX, ingress.entryZ),
    };
  }

  spawnEnemy() {
    const { engine } = this;
    const sector = SECTORS[engine.currentSectorIndex];
    const maxConcurrent =
      engine.waveState?.liveCap ??
      engine.effectiveMaxConcurrentEnemies ??
      sector?.maxConcurrentEnemies ??
      8;
    if (
      engine.enemiesRemainingToSpawn <= 0 ||
      engine.enemies.length >= maxConcurrent
    ) {
      return false;
    }

    const targetPos = engine.getSpawnPosition();
    if (!targetPos) return false;
    const cell = engine.worldToGrid(targetPos.x, targetPos.z);
    // The wave service fills the queue; nothing else spawns through here.
    const enemyClass = engine.enemySpawnQueue?.[0];
    if (!enemyClass) return false;
    const spawn = engine.resolveBorderSpawn(cell, { enemyClass });
    if (!spawn) return false;

    engine.enemySpawnQueue.shift();
    engine.createEnemyAt(enemyClass, spawn.spawnPos.x, spawn.spawnPos.z, false, spawn.entryTarget);
    engine.enemiesRemainingToSpawn = engine.enemySpawnQueue.length;
    return true;
  }

  spawnSpecificEnemy(enemyClass) {
    const { engine } = this;
    if (engine.status !== GameStatus.PLAYING) {
      engine.startMission(engine.currentSectorIndex);
    }
    const sector = SECTORS[engine.currentSectorIndex];
    const maxConcurrent = sector?.maxConcurrentEnemies ?? 8;
    if (engine.enemies.length >= maxConcurrent) {
      engine.setStatusBanner(
        t('MAX CONCURRENT HOSTILES ({maxConcurrent}) REACHED ON BATTLEFIELD', { maxConcurrent }),
        2.2
      );
      return;
    }
    const { x, z } = engine.getSpawnPosition();
    engine.createEnemyAt(enemyClass, x + (Math.random() - 0.5) * 1.5, z, false);
    const meta =
      TANK_CONFIGS[enemyClass] ||
      SPECIAL_ENEMY_CATALOG.find((m) => m.id === enemyClass);
    if (meta) {
      engine.setStatusBanner(
        t('DEPLOYED: {name} ({loadoutSummary})', { name: t(meta.name).toUpperCase(), loadoutSummary: meta.loadoutSummary }),
        2.6
      );
    }
    engine.emitHudUpdate();
  }

  spawnBossEntry(sector, bossClass, bossCell) {
    const { engine } = this;
    const bossPos = engine.gridToWorld(bossCell.row, bossCell.col);
    const bRow = bossCell.row;
    const bCol = bossCell.col;
    const breachCells = [];

    if (Array.isArray(sector.bossBreachCells)) {
      breachCells.push(...sector.bossBreachCells);
    } else if (Array.isArray(sector.boss?.breachCells)) {
      breachCells.push(...sector.boss.breachCells);
    } else {
      const rMin = Math.max(1, bRow - 2);
      const rMax = Math.min(GRID_SIZE - 2, bRow <= 12 ? bRow + 6 : bRow + 2);
      const cMin = Math.max(1, bCol - 3);
      const cMax = Math.min(GRID_SIZE - 2, bCol + 3);

      for (let r = rMin; r <= rMax; r++) {
        for (let c = cMin; c <= cMax; c++) {
          breachCells.push({ row: r, col: c });
        }
      }
    }

    for (const b of breachCells) {
      const cell = engine.grid[b.row]?.[b.col];
      if (!cell || cell.type === TileType.EMPTY) continue;
      if (
        cell.type === TileType.BOXES ||
        cell.type === TileType.BRICK ||
        cell.type === TileType.CONCRETE ||
        cell.type === TileType.HOUSE_1 ||
        cell.type === TileType.HOUSE_2 ||
        cell.type === TileType.HEDGEHOG
      ) {
        engine.destroyTileCell(cell);
      } else if (cell.type === TileType.BARREL) {
        engine.explodeBarrel(cell, false);
      }
    }

    const fallbackBossPos = { x: bossPos.x + TILE_SIZE * 0.5, z: bossPos.z };
    const spawn = engine.resolveBorderSpawn(bossCell, {
      enemyClass: bossClass,
      isBoss: true,
      canCrossWater: true,
      outsideMargin: 3.6,
    });
    const spawnBossPos = spawn
      ? spawn.spawnPos
      : { x: fallbackBossPos.x, z: -((GRID_SIZE * TILE_SIZE) / 2) - 3.6 };
    const entryTarget = spawn ? spawn.entryTarget : fallbackBossPos;

    engine.createEnemyAt(
      bossClass,
      spawnBossPos.x,
      spawnBossPos.z,
      true,
      entryTarget
    );
    analyticsManager.trackEvent('boss_encounter', {
      boss_id: bossClass,
      sector_id: engine.currentSectorIndex,
    });
  }

  /**
   * Boss approach phase: when a boss is due, warn the player with a countdown and let the boss
   * enter BOSS_APPROACH.WARNING_SEC later. Listeners (e.g. audio) hear 'boss-approach' events;
   * further requests are ignored while an approach is running.
   */
  beginBossApproach(spawnFn) {
    const { engine } = this;
    if (engine.bossApproach) return;
    const seconds = BOSS_APPROACH.WARNING_SEC;
    engine.bossApproach = { timer: seconds, spawnFn, shownSec: null };
    engine.events?.dispatchEvent(new CustomEvent('boss-approach', { detail: { seconds } }));
    this.showBossApproachCountdown();
  }

  showBossApproachCountdown() {
    const { engine } = this;
    const sec = Math.ceil(engine.bossApproach.timer);
    if (sec === engine.bossApproach.shownSec) return;
    engine.bossApproach.shownSec = sec;
    engine.setStatusBanner(t('WARNING: ENEMY BOSS APPROACHING — CONTACT IN {seconds}s', { seconds: sec }), 1.2);
  }

  /** Counts the approach down in game time (it freezes while the game is paused). */
  tickBossApproach(dt) {
    const { engine } = this;
    if (!engine.bossApproach) return;
    engine.bossApproach.timer -= dt;
    if (engine.bossApproach.timer > 0) {
      this.showBossApproachCountdown();
      return;
    }
    const { spawnFn } = engine.bossApproach;
    engine.bossApproach = null;
    spawnFn();
  }

  /** Drops a running approach (sector reset, new wave). */
  cancelBossApproach() {
    const { engine } = this;
    if (!engine.bossApproach) return;
    engine.bossApproach = null;
    engine.events?.dispatchEvent(new CustomEvent('boss-approach-cancelled'));
  }

  spawnBossStage(stageIndex) {
    const { engine } = this;
    const sector = SECTORS[engine.currentSectorIndex];
    const sequence = sector?.bossSequence;
    if (!Array.isArray(sequence) || !sequence[stageIndex]) return false;
    this.beginBossApproach(() => this.spawnBossStageNow(stageIndex));
    return true;
  }

  spawnBossStageNow(stageIndex) {
    const { engine } = this;
    const sector = SECTORS[engine.currentSectorIndex];
    const sequence = sector?.bossSequence;
    if (!Array.isArray(sequence) || !sequence[stageIndex]) return false;

    engine.bossStageIndex = stageIndex;
    engine.bossSequenceStarted = true;
    engine.bossSpawned = stageIndex >= sequence.length - 1;

    const entries = sequence[stageIndex];
    const names = [];
    for (const entry of entries) {
      const bossClass = entry.enemyClass || sector.bossClass;
      const bossCell = entry.spawnCell || sector.bossSpawnCell || { row: 3, col: 17 };
      engine.spawnBossEntry(sector, bossClass, bossCell);
      names.push((entry.name || SECTOR_BOSS_CONFIGS[bossClass]?.name || bossClass).toUpperCase());
    }

    sound.playBossAlarm();
    sound.playExplosion(1.6);
    engine.screenShake = 1.35;
    engine.enemySpawner.scheduleBossAftershock();

    engine.setStatusBanner(
      t('BOSS WAVE {stage}/{total}: {names} DEPLOYED!', { stage: stageIndex + 1, total: sequence.length, names: names.join(' & ') }),
      4.8
    );
    engine.emitHudUpdate();
    return true;
  }

  spawnSectorBoss(overrideBossClass = null, overrideBossName = null) {
    const { engine } = this;
    if (engine.bossSequenceStarted || engine.bossSpawned) return;
    this.beginBossApproach(() => this.spawnSectorBossNow(overrideBossClass, overrideBossName));
  }

  spawnSectorBossNow(overrideBossClass = null, overrideBossName = null) {
    const { engine } = this;
    if (engine.bossSequenceStarted || engine.bossSpawned) return;

    const sector = SECTORS[engine.currentSectorIndex];
    if (
      Array.isArray(sector?.bossSequence) &&
      sector.bossSequence.length > 0 &&
      !overrideBossClass &&
      !engine.waveState
    ) {
      this.spawnBossStageNow(0);
      return;
    }

    engine.bossSequenceStarted = true;
    engine.bossSpawned = true;

    const bossClass =
      overrideBossClass ||
      engine.waveState?.boss?.cls ||
      sector.bossClass;
    const bossName =
      overrideBossName ||
      engine.waveState?.boss?.name ||
      SECTOR_BOSS_CONFIGS[bossClass]?.name ||
      sector.bossName;
    const bossCell = sector.bossSpawnCell || { row: 3, col: 17 };
    engine.spawnBossEntry(sector, bossClass, bossCell);

    sound.playBossAlarm();
    sound.playExplosion(1.6);
    engine.screenShake = 1.35;

    engine.enemySpawner.scheduleBossAftershock();

    const bossTitle = (bossName || t('SECTOR COMMANDER')).toUpperCase();
    engine.setStatusBanner(
      t('CRITICAL PERIMETER BREACH! {bossTitle} DEMOLISHED THE BASTION!', { bossTitle }),
      4.8
    );
    engine.emitHudUpdate();
  }

  scheduleBossAftershock() {
    const { engine } = this;
    for (let k = 1; k <= 3; k++) {
      const id = setTimeout(() => {
        engine._pendingTimeouts?.delete(id);
        if (engine.isDisposed) return;
        engine.screenShake = Math.max(engine.screenShake, 0.7);
        sound.playExplosion(1.15);
      }, 140 * k);
      engine._pendingTimeouts?.add(id);
    }
  }

  clearPendingTimeouts() {
    const { engine } = this;
    if (!engine._pendingTimeouts) return;
    for (const id of engine._pendingTimeouts) clearTimeout(id);
    engine._pendingTimeouts.clear();
  }

  getEnemyLoadoutStats(enemyClass) {
    if (
      enemyClass === EnemyClass.BOSS_MAMMOTH ||
      enemyClass === EnemyClass.BOSS_HYDRA ||
      enemyClass === EnemyClass.BOSS_INFERNO ||
      enemyClass === EnemyClass.BOSS_TITAN
    ) {
      const bossCfg = SECTOR_BOSS_CONFIGS[enemyClass];
      return computeTankStats(bossCfg.loadout, bossCfg.base);
    }
    const cfg = TANK_CONFIGS[enemyClass];
    if (cfg && cfg.loadout) {
      return computeTankStats(cfg.loadout, cfg.base);
    }
    const fallback = TANK_CONFIGS[TANK_TYPES.STANDARD];
    return computeTankStats(fallback.loadout, fallback.base);
  }

  createEnemyAt(enemyClass, x, z, isBoss, entryTarget = null, { behavior = 'default' } = {}) {
    const { engine } = this;
    const behaviorMode = resolveBehaviorMode(behavior);
    const rig = engine.modelFactory.createEnemyTank(enemyClass);
    const groundY = engine.getGroundHeightAt?.(x, z, { ramp: 0.85 }) || 0;
    rig.root.position.set(x, groundY + TANK_RIDE_HEIGHT, z);
    if (rig.hpBarBg) rig.hpBarBg.visible = engine.aiDebugMode;
    if (rig.hpBarFill) rig.hpBarFill.visible = engine.aiDebugMode;
    engine.entityGroup.add(rig.root);

    const cfg =
      TANK_CONFIGS[enemyClass] ||
      SECTOR_BOSS_CONFIGS[enemyClass] ||
      (isBoss
        ? SECTOR_BOSS_CONFIGS[EnemyClass.BOSS_MAMMOTH]
        : TANK_CONFIGS[TANK_TYPES.STANDARD]);
    const stats = engine.getEnemyLoadoutStats(enemyClass);
    const { sightRadius, radioAlertRadius } = stats;
    const enemyId = engine.nextEnemyId;
    const behaviorRng = new SeededRng(
      20261105 + engine.currentSectorIndex * 7919 + enemyId * 104729
    );
    const rngNext = () => behaviorRng.next();
    const firstShotDelay =
      enemyClass === EnemyClass.HOWITZER
        ? ARTILLERY.FIRST_SHOT_MIN +
          rngNext() * (ARTILLERY.FIRST_SHOT_MAX - ARTILLERY.FIRST_SHOT_MIN)
        : 0.2 + rngNext() * 0.25;

    const isHeavyUnit =
      isBoss ||
      enemyClass === EnemyClass.ARMOR ||
      enemyClass === EnemyClass.FLAMETHROWER;

    const hullDef = isHeavyUnit ? HULL_CATALOG.bastion_m2 : HULL_CATALOG.bars_m1;
    const turretDef = isHeavyUnit ? TURRET_CATALOG.t_02 : TURRET_CATALOG.t_01;

    const actions = resolveBehaviorActions(cfg?.behavior);

    const patrolWaypoints = [
      { x, z },
      { x: THREE.MathUtils.clamp(x + (rngNext() > 0.5 ? 10 : -10), -28, 28), z },
      { x, z: THREE.MathUtils.clamp(z + 10, -28, 26) },
    ];

    const initialHullAngle = entryTarget
      ? Math.atan2(entryTarget.x - x, entryTarget.z - z)
      : Math.PI;

    const turrets = rig.turrets?.length
      ? rig.turrets.map((slot, idx) => ({
          index: idx,
          slot,
          angle: initialHullAngle + (slot.defaultYawOffset || 0),
          gunner: createGunnerState(rngNext),
          fireCooldown: firstShotDelay + idx * 0.55,
          recoil: 0,
          flashTimer: 0,
          gunElevation: 0,
          randomShotTarget: null,
          randomShotTimer: 4.0 + idx * 2.5 + rngNext() * 5.0,
        }))
      : null;

    engine.enemies.push({
      id: engine.nextEnemyId++,
      behaviorMode,
      actions,
      movePlan: null,
      lastSpecial: null,
      artilleryCfg: {
        aimSec: cfg?.artillery?.aimSec ?? ARTILLERY.AIM_TIME,
        flightSec: cfg?.artillery?.flightSec ?? ARTILLERY.FLIGHT_TIME,
      },
      missileCfg: { homing: cfg?.missile?.homing ?? true },
      indirectAim: null,
      gunner: turrets ? turrets[0].gunner : createGunnerState(rngNext),
      turrets,
      brain: cfg?.behavior
        ? createBrain(cfg.behavior.role, rngNext, engine.bossBrainOverrides(enemyClass))
        : null,
      brainHolding: false,
      behaviorRng: rngNext,
      name: isBoss
        ? engine.waveState?.boss?.name ||
          SECTOR_BOSS_CONFIGS[enemyClass]?.name ||
          SECTORS[engine.currentSectorIndex].bossName
        : cfg?.name || `${enemyClass} Unit`,
      enemyClass,
      loadout: cfg?.loadout || null,
      isBoss,
      hitRadius:
        TANK_HIT_RADIUS[enemyClass] ?? (isBoss ? TANK_HIT_RADIUS.DEFAULT_BOSS : TANK_HIT_RADIUS.DEFAULT),
      gunElevation: 0,
      missileSide: 0,
      stats,
      sightRadius,
      radioAlertRadius,
      hasDetectedPlayer: false,
      alertTarget: null,
      alertTimer: 0,
      radioCooldown: 0,
      entryTarget: entryTarget ? { ...entryTarget } : null,
      x,
      z,
      vx: 0,
      vz: 0,
      hullAngle: initialHullAngle,
      turretAngle: initialHullAngle,
      hullYaw: initialHullAngle,
      turretYaw: initialHullAngle,
      hp: stats.maxHP,
      maxHp: stats.maxHP,
      hullHP: stats.maxHP * 10,
      maxHullHP: stats.maxHP * 10,
      subsystems: isBoss ? null : createEnemySubsystems(stats.maxHP),
      hull: { ...hullDef },
      turret: { ...turretDef },
      armorPanels: isBoss
        ? {
            SOCKET_ARMOR_FRONT: {
              ...ARMOR_PANEL_CATALOG.sb_40,
              integrity: 80,
              destroyed: false,
            },
          }
        : {},
      ai: createEnemyAIState({
        homeX: x,
        homeZ: z,
        patrolWaypoints,
        pursuitLimit: 36,
        hardLimit: 54,
        preferredRange: 22,
      }),
      fireCooldown: firstShotDelay,
      specialCooldown: 2.5 + Math.random(),
      randomShotTimer: 4.0 + Math.random() * 8.0,
      aiTimer: 0.4,
      targetDirX: 0,
      targetDirZ: 1,
      recoil: 0,
      flashTimer: 0,
      stealthRevealTimer: 0,
      minesRemaining: 0,
      hydraMissileCooldown: 3.0,
      mammothMissileCooldown: 4.5,
      infernoMissileCooldown: 3.5,
      strikerMissileCooldown: 1.5,
      infernoDashCooldown: 5.5,
      infernoDashWindup: 0,
      infernoDashTimer: 0,
      infernoDashDirX: 0,
      infernoDashDirZ: 0,
      infernoDashBeam: null,
      infernoDashHitPlayer: false,
      hydraFlameCooldown: 0,
      mammothEnraged: false,
      hydraEnraged: false,
      infernoEnraged: false,
      titanEscortCalled: false,
      titanOverload: false,
      phaseShieldTimer: 0,
      phaseShieldMesh: null,
      apsCharges: isBoss ? BOSS_APS.MAX_CHARGES : 0,
      apsMaxCharges: isBoss ? BOSS_APS.MAX_CHARGES : 0,
      apsRearmTimer: 0,
      apsRechargeTimer: BOSS_APS.RECHARGE_SEC,
      rig,
    });
    const created = engine.enemies[engine.enemies.length - 1];
    engine.syncEnemyTurretVisuals(created, 0);
    equipAbilities(created, cfg?.abilities, engine);
    return created;
  }

  /** Places the opening wave of the sector's authored encounters and starts the wave sequence (once). */
  startSectorEncounters(sector, difficulty, maxConcurrent, options = null) {
    const { engine } = this;
    if (engine.encounterState || !sector.encounters?.length) return;
    let scaledEncounters = scaleEncounterGroups(sector.encounters, difficulty);
    const opening = scaledEncounters[0];
    const count = Math.min(sector.initialSpawnCount, opening.enemies.length, maxConcurrent);
    for (let i = 0; i < count; i++) {
      const cell = opening.initialCells[i];
      const enemyClass = opening.enemies[i];
      const spawn = engine.resolveBorderSpawn(cell, { enemyClass });
      if (!spawn) continue;
      engine.createEnemyAt(enemyClass, spawn.spawnPos.x, spawn.spawnPos.z, false, spawn.entryTarget);
      engine.enemies.at(-1).campaignPatrolRoute = opening.patrolRoute;
    }
    const fwOpt = options?.factoryWaves;
    // Only tank types some live factory is authored to build can leave through a factory.
    const buildable = new Set(
      (engine.worldStructures || [])
        .filter((st) => st.production && st.state === 'intact' && st.hp > 0)
        .flatMap((st) => st.production.tanks)
    );
    let factoryWaves = null;
    if (fwOpt && buildable.size) {
      scaledEncounters = scaledEncounters.map((group, gi) => {
        const startIdx = gi === 0 ? count : 0;
        const pool = [];
        for (let idx = startIdx; idx < group.enemies.length; idx++) {
          if (buildable.has(group.enemies[idx])) pool.push(idx);
        }
        const pickCount = Math.min(
          pool.length,
          fwOpt.min + Math.floor(Math.random() * (fwOpt.max - fwOpt.min + 1))
        );
        if (pickCount <= 0) return { ...group, factoryEnemies: [] };
        const chosen = new Set();
        while (chosen.size < pickCount) {
          chosen.add(pool[Math.floor(Math.random() * pool.length)]);
        }
        const enemies = [];
        const factoryEnemies = [];
        for (let idx = 0; idx < group.enemies.length; idx++) {
          if (chosen.has(idx)) factoryEnemies.push(group.enemies[idx]);
          else enemies.push(group.enemies[idx]);
        }
        return { ...group, enemies, factoryEnemies };
      });
      factoryWaves = {
        fallbackSec: fwOpt.fallbackSec ?? 5,
        spawnTimer: 0,
        blockedTime: 0,
        clock: 0,
        gateOpen: new Map(),
        rrIdx: 0,
      };
    }
    engine.encounterState = createEncounterState(scaledEncounters, count, sector.nextWave);
    if (factoryWaves) engine.encounterState.factoryWaves = factoryWaves;
    engine.enemiesRemainingToSpawn = remainingEncounterEnemies(engine.encounterState);
    engine.initialEnemyCount = engine.enemiesRemainingToSpawn + count;
    engine.enemySpawnQueue = [];
  }

  canSpawnEnemyClass(enemyClass) {
    const { engine } = this;
    const liveStealth = engine.enemies.filter((enemy) => enemy.enemyClass === EnemyClass.STEALTH).length;
    const liveJammer = engine.enemies.some((enemy) => enemy.enemyClass === EnemyClass.JAMMER);
    if (enemyClass === EnemyClass.STEALTH && (liveStealth >= 2 || (liveJammer && liveStealth >= 1))) return false;
    if (enemyClass === EnemyClass.JAMMER && liveStealth >= 2) return false;
    if (enemyClass === EnemyClass.JAMMER && engine.enemies.some((enemy) => enemy.enemyClass === EnemyClass.JAMMER)) return false;
    if (enemyClass === EnemyClass.HOWITZER && engine.enemies.filter((enemy) => enemy.enemyClass === EnemyClass.HOWITZER).length >= 2) return false;
    if (enemyClass === EnemyClass.FLAMETHROWER && engine.enemies.filter((enemy) => enemy.enemyClass === EnemyClass.FLAMETHROWER).length >= 2) return false;
    if (enemyClass === EnemyClass.ENGINEER && engine.enemies.filter((enemy) => enemy.enemyClass === EnemyClass.ENGINEER).length >= 2) return false;
    const sector = SECTORS[engine.currentSectorIndex];
    const kamikazeLimit = sector.id >= 33 ? 2 : 1;
    if (enemyClass === EnemyClass.KAMIKAZE && engine.enemies.filter((enemy) => enemy.enemyClass === EnemyClass.KAMIKAZE).length >= kamikazeLimit) return false;
    return true;
  }

  spawnEncounterEnemy(enemyClass, group) {
    const { engine } = this;
    if (!this.canSpawnEnemyClass(enemyClass)) return false;
    const sector = SECTORS[engine.currentSectorIndex];
    const candidates = sector.entrances.filter((entry) => group.entrances.includes(entry.id));
    for (let offset = 0; offset < candidates.length; offset++) {
      const entry = candidates[(engine.spawnerRoundRobinIdx + offset) % candidates.length];
      const pos = engine.gridToWorld(entry.row, entry.col);
      const distance = Math.hypot(engine.playerX - pos.x, engine.playerZ - pos.z);
      if (distance < 14 || (distance < 24 && engine.hasLineOfSight(engine.playerX, engine.playerZ, pos.x, pos.z))) continue;
      if (engine.enemies.some((enemy) => Math.hypot(enemy.x - pos.x, enemy.z - pos.z) < 2.6)) continue;
      const spawn = this.resolveBorderSpawn(entry, { enemyClass, minPlayerDist: 14, losAvoidDist: 24 });
      if (!spawn) continue;
      this.createEnemyAt(enemyClass, spawn.spawnPos.x, spawn.spawnPos.z, false, spawn.entryTarget);
      engine.enemies.at(-1).campaignPatrolRoute = group.patrolRoute;
      engine.spawnerRoundRobinIdx++;
      return true;
    }
    if (candidates.length > 0) {
      const fallbackEntry = candidates[engine.spawnerRoundRobinIdx % candidates.length];
      const spawn = this.resolveBorderSpawn(fallbackEntry, { enemyClass, minPlayerDist: 14, losAvoidDist: 24 });
      if (spawn) {
        engine.createEnemyAt(enemyClass, spawn.spawnPos.x, spawn.spawnPos.z, false, spawn.entryTarget);
        engine.enemies.at(-1).campaignPatrolRoute = group.patrolRoute;
        engine.spawnerRoundRobinIdx++;
        return true;
      }
    }
    return false;
  }

  /** Routes wave-assigned tanks through live iron factories (with border fallback if blocked). */
  stepEncounterFactoryWaves(dt, maxConcurrent, spawnInterval) {
    const { engine } = this;
    const fw = engine.encounterState?.factoryWaves;
    if (!fw) return;
    const liveFactories = (engine.worldStructures || []).filter(
      (st) => st.production && st.state === 'intact' && st.hp > 0
    );
    if (liveFactories.length === 0) {
      for (const g of engine.encounterState.groups) {
        if (g.factoryEnemies?.length) g.factoryEnemies.length = 0;
      }
      fw.blockedTime = 0;
      return;
    }

    const OPEN_SECONDS = 0.8;
    fw.clock += dt;
    fw.spawnTimer = Math.max(0, fw.spawnTimer - dt);

    const group = engine.encounterState.groups[engine.encounterState.index];
    const enemyClass = group?.factoryEnemies?.[0];
    const isBusy = (st) => Boolean(st.departing?.hp > 0 && st.departing.entryTarget);
    // Only factories authored to build this tank type may deploy it.
    const capable = enemyClass ? liveFactories.filter((st) => st.production.tanks.includes(enemyClass)) : [];
    const ready = capable.filter((st) => !isBusy(st));
    const activeFactory = ready.length ? ready[fw.rrIdx % ready.length] : null;
    const canDeploy = Boolean(enemyClass) && engine.enemies.length < maxConcurrent;

    for (const st of liveFactories) {
      const opening = isBusy(st) || (st === activeFactory && canDeploy && fw.spawnTimer <= OPEN_SECONDS);
      const prev = fw.gateOpen.get(st) || 0;
      const open = opening || prev > 0 ? Math.min(1, Math.max(0, prev + (opening ? dt : -dt) / OPEN_SECONDS)) : 0;
      if (open !== prev || open > 0) {
        fw.gateOpen.set(st, open);
        st.mesh?.setGate?.(open, open > 0 && Math.floor(fw.clock * 5) % 2 === 0);
      }
    }

    if (!canDeploy || fw.spawnTimer > 0) return;
    if (!this.canSpawnEnemyClass(enemyClass)) return;
    const spawnAtBorder = () => {
      if (!this.spawnEncounterEnemy(enemyClass, group)) return;
      group.factoryEnemies.shift();
      fw.blockedTime = 0;
      fw.spawnTimer = spawnInterval;
    };
    // No live plant is authored to build this tank: send it from the border now.
    if (!capable.length) {
      spawnAtBorder();
      return;
    }
    // Every capable plant stays busy or its exit stays blocked: fall back to the border.
    const waitOrFallback = () => {
      fw.blockedTime += dt;
      if (fw.blockedTime >= fw.fallbackSec) spawnAtBorder();
    };
    if (!activeFactory) {
      waitOrFallback();
      return;
    }
    if ((fw.gateOpen.get(activeFactory) || 0) < 1) return;

    const { row, col, dx, dz } = factoryExit(activeFactory);
    const exit = engine.gridToWorld(row, col);
    const radius = TANK_HIT_RADIUS[enemyClass] ?? TANK_HIT_RADIUS.DEFAULT;
    const blocked =
      engine.checkTankWallCollision(exit.x, exit.z, radius, false) ||
      Math.hypot(exit.x - engine.playerX, exit.z - engine.playerZ) < radius + TANK_HIT_RADIUS.PLAYER ||
      engine.enemies.some((e) => Math.hypot(exit.x - e.x, exit.z - e.z) < radius + e.hitRadius);
    if (blocked) {
      waitOrFallback();
      return;
    }
    const created = engine.createEnemyAt(
      enemyClass,
      exit.x - dx * 1.6 * TILE_SIZE,
      exit.z - dz * 1.6 * TILE_SIZE,
      false,
      { ...exit, factory: true }
    );
    if (!created) return;
    created.campaignPatrolRoute = group.patrolRoute;
    activeFactory.departing = created;
    engine.scenarioHost?.enemySpawned?.(created, null);
    group.factoryEnemies.shift();
    fw.blockedTime = 0;
    fw.spawnTimer = spawnInterval;
    fw.rrIdx++;
  }

  updateSpawnerLogic(dt) {
    this.tickBossApproach(dt);
    const { engine } = this;
    if (engine.scriptedMode) {
      return;
    }
    if (engine.contractState) {
      return;
    }
    // The wave service of a runtime scenario (Survival) spawns its waves.
    if (engine.waveState || engine.waveDirector.pending) {
      engine.waveDirector.step(dt);
      return;
    }
    // The scenario owns spawning: only the encounters it started run here.
    if (engine.encounterState) {
      const sector = SECTORS[engine.currentSectorIndex];
      const maxConcurrent = engine.effectiveMaxConcurrentEnemies ?? sector.maxConcurrentEnemies;
      const spawnInterval = engine.effectiveSpawnIntervalSec ?? sector.spawnIntervalSec;
      updateEncounters(
        engine.encounterState,
        dt,
        engine.enemies.length,
        maxConcurrent,
        spawnInterval,
        (type, group) => engine.enemySpawner.spawnEncounterEnemy(type, group),
        // Workshop waves have no authored label; announce them by number instead.
        (label, index) => {
          engine.setStatusBanner(label ? t(label) : t('WAVE {n}', { n: index + 1 }), 4);
          engine.scenarioRuntime.emit('encounters:wave', { index, label: label || null });
        }
      );
      this.stepEncounterFactoryWaves(dt, maxConcurrent, spawnInterval);
      engine.enemiesRemainingToSpawn = remainingEncounterEnemies(engine.encounterState);
      this.stepBossSequenceSpawning(sector);
      // Reported each time the field becomes clear: enemies can also leave without a kill
      // (a spent kamikaze), and a sector boss can arrive after the first clear.
      const clear = engine.enemiesRemainingToSpawn === 0 && engine.enemies.length === 0;
      if (clear && !engine.encountersClearedSent) {
        engine.encountersClearedSent = true;
        engine.scenarioRuntime.emit('encounters:cleared', {});
      } else if (!clear) {
        engine.encountersClearedSent = false;
      }
    }
  }

  /** Distributes bossSequence stages evenly across the mission's enemy pool. */
  stepBossSequenceSpawning(sector) {
    const { engine } = this;
    if (
      !Array.isArray(sector?.bossSequence) ||
      sector.bossSequence.length === 0 ||
      engine.activeMapRules?.spawnSectorBossOnClear === false
    ) {
      return;
    }
    const nextStage = engine.bossSequenceStarted ? (engine.bossStageIndex || 0) + 1 : 0;
    if (nextStage >= sector.bossSequence.length || engine.enemies.some((u) => u.isBoss)) {
      return;
    }
    const totalPool = Math.max(1, engine.initialEnemyCount || engine.enemiesRemainingToSpawn || 1);
    const activeNonBoss = engine.enemies.filter((u) => !u.isBoss).length;
    const remaining = engine.enemiesRemainingToSpawn + activeNonBoss;
    const progress = 1 - remaining / totalPool;
    const threshold = (nextStage + 1) / (sector.bossSequence.length + 1);
    if (
      progress >= threshold ||
      (engine.enemiesRemainingToSpawn === 0 && engine.enemies.length === 0)
    ) {
      this.spawnBossStage(nextStage);
    }
  }
}
