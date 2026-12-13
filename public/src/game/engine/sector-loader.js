import * as THREE from 'three';
import { ARMOR_PANEL_CATALOG } from '../../sim/catalog.js';
import { CONTRACTS_CATALOG, LAST_CARGO_CONTRACT, createContractState, normalizeContractLayout, stepContractScheduler } from '../../sim/contract.js';
import { resolveAssembledTank } from '../../sim/garage.js';
import { createRepairKitState, createTankSubsystems } from '../../sim/subsystems.js';
import { buildSurvivalWaveSpec, createSurvivalState } from '../../sim/survival.js';
import {
  HYDRA,
  INFERNO,
  MAMMOTH,
  TITAN,
  TANK_RIDE_HEIGHT,
  BRIDGE_DECK_SURFACE_Y,
} from '../constants.js';
import { createEncounterState, remainingEncounterEnemies } from '../encounters.js';
import {
  isHardModeDifficulty,
  normalizeDifficulty,
  resolveHelicopterRaid,
  resolveMaxConcurrent,
  scaleEncounterGroups,
  scaleRegularEnemyList,
  scaleSpawnInterval,
} from '../difficulty.js';
import { DEFAULT_CAMERA_AZIMUTH } from './input-camera.js';
import { BASE_CELL, GRID_SIZE, SECTORS, TILE_SIZE, getBaseLayout, isContractMap } from '../levels.js';
import { sound } from '../sound.js';
import { BoxPowerUpPool } from '../terrains/boxes-loot.js';
import { BUILDING_MAX_HP } from '../terrains/building-models.js';
import { landmarkFootprintCenter } from '../terrains/landmarks.js';
import { WORLD_OBJECT_SPECS, worldObjectBlockedCells, worldObjectFootprintCenter } from '../terrains/world-objects.js';
import { railCurveCells, railTJunctionCells, railTJunctionLeftCells, resolveBuildingCell } from '../terrains/terrain-format.js';
import { computeRoadCellMasks, withRailCrossings } from '../render/models.js';
import { createAmbientBirds } from '../render/ambient-birds.js';
import { updateGroundSurfaceFinish } from '../terrains/ground-finish.js';
import { updateMountainPerimeterQuality } from '../terrains/mountains.js';
import { isSurfaceType, setCellObject } from '../terrains/layers.js';
import { createUrbanGroundTexture } from '../terrains/urban-ground.js';
import { EnemyClass, GameStatus, TileType, resolveMapRules } from '../types.js';
import { t } from '../../i18n/index.js';

const BOSS_ESCORT_CLASSES = Object.freeze({
  [EnemyClass.BOSS_MAMMOTH]: MAMMOTH.ESCORT_CLASSES,
  [EnemyClass.BOSS_HYDRA]: HYDRA.ESCORT_CLASSES,
  [EnemyClass.BOSS_INFERNO]: INFERNO.ESCORT_CLASSES,
  [EnemyClass.BOSS_TITAN]: TITAN.ESCORT_CLASSES,
});

/** Loads sector maps, initializes grid/player/mode state, and handles grid-world coordinate helpers. */
/** Collects all enemy and boss classes needed at the start of a sector. */
export function getSectorEnemyClasses(sector) {
  if (!sector) return [];
  if (sector.gameMode === 'survival') {
    const wave1 = buildSurvivalWaveSpec(1);
    return [...new Set([
      ...wave1.roster,
      ...(wave1.bossClass ? [wave1.bossClass] : []),
    ])];
  }
  const classes = new Set([
    ...(sector.enemyPool || []),
    ...(sector.fixedSpawns || []).map((sp) => sp.enemyClass),
  ]);
  if (sector.contractId === 'contract-italian-job') classes.add(EnemyClass.BOSS_MAMMOTH);
  if (sector.contractId === 'contract-the-flood') classes.add(EnemyClass.BOSS_HYDRA);
  if (sector.contractId === 'contract-black-box') classes.add(EnemyClass.ARMOR);
  if (sector.rules?.spawnSectorBossOnClear) {
    const bosses = [
      ...(sector.bossClass ? [sector.bossClass] : []),
      ...(sector.bossSequence ? sector.bossSequence.flat().map((b) => b.enemyClass) : []),
    ];
    for (const bossClass of bosses) {
      classes.add(bossClass);
      for (const escort of BOSS_ESCORT_CLASSES[bossClass] || []) {
        classes.add(escort);
      }
    }
  }
  return [...classes];
}

/** True when a sector uses 3D landmarks (Élysée HQ, Paris monuments, bridges, or mine signs). */
/** Landmark kinds whose GLB templates a sector needs (3D landmarks, model HQ, mine signs). */
export function sectorLandmarkKinds(sector) {
  if (!sector) return [];
  const kinds = (sector.landmarks3d || []).map((entry) => entry.kind);
  if (sector.baseModel) kinds.push(sector.baseModel);
  if (sector.mineSigns?.length) kinds.push('MINE_SIGN');
  return [...new Set(kinds)];
}

function sectorUsesLandmarks(sector) {
  if (!sector) return false;
  return Boolean(
    sector.baseModel ||
      sector.landmarks3d?.length ||
      sector.bridges?.length ||
      sector.mineSigns?.length
  );
}

export class SectorLoaderController {
  constructor(engine) {
    this.engine = engine;
  }

  gridToWorld(row, col) {
    const half = (GRID_SIZE * TILE_SIZE) / 2;
    return {
      x: col * TILE_SIZE - half + TILE_SIZE / 2,
      z: row * TILE_SIZE - half + TILE_SIZE / 2,
    };
  }

  worldToGrid(x, z) {
    const half = (GRID_SIZE * TILE_SIZE) / 2;
    const col = Math.floor((x + half) / TILE_SIZE);
    const row = Math.floor((z + half) / TILE_SIZE);
    return { row, col };
  }

  getBaseLayout() {
    const { engine } = this;
    const sector = SECTORS[engine.currentSectorIndex];
    return getBaseLayout(sector?.baseCell || BASE_CELL, GRID_SIZE, {
      footprint: sector?.baseFootprint,
      baseDefense: sector?.baseDefense,
    });
  }

  /** World centre of the Allied HQ footprint. */
  getCommandBaseCenter() {
    const { engine } = this;
    const sector = SECTORS[engine.currentSectorIndex];
    const baseCell = sector?.baseCell || BASE_CELL;
    const fp = sector?.baseFootprint || { cols: 2, rows: 1 };
    const pos = this.gridToWorld(baseCell.row, baseCell.col);
    return {
      x: pos.x + ((fp.cols - 1) * TILE_SIZE) / 2,
      z: pos.z + ((fp.rows - 1) * TILE_SIZE) / 2,
    };
  }

  /** Restores the HQ cover row, but only the cells the map itself authored as concrete. */
  setBasePerimeterMaterial(targetType) {
    const { engine } = this;
    const sector = SECTORS[engine.currentSectorIndex];
    const authored = this.getBaseLayout().wall.filter(
      (p) => sector?.objectGrid?.[p.row]?.[p.col] === TileType.CONCRETE
    );
    for (const p of authored) {
      const cell = engine.grid[p.row]?.[p.col];
      if (!cell) continue;
      if (cell.mesh) {
        engine.mapGroup.remove(cell.mesh);
        cell.mesh = null;
      }
      const { x, z } = this.gridToWorld(p.row, p.col);
      if (targetType === TileType.CONCRETE) {
        const concrete = engine.modelFactory.createConcreteBlock();
        concrete.position.set(x, 0, z);
        engine.mapGroup.add(concrete);
        setCellObject(cell, TileType.CONCRETE);
        cell.hp = 16;
        cell.maxHp = 16;
        cell.mesh = concrete;
        cell.subMeshes = undefined;
      } else {
        const brick = engine.modelFactory.createBrickBlock();
        brick.group.position.set(x, 0, z);
        engine.mapGroup.add(brick.group);
        setCellObject(cell, TileType.BRICK);
        cell.hp = 4;
        cell.maxHp = 4;
        cell.mesh = brick.group;
        cell.subMeshes = brick.subMeshes;
      }
    }
  }

  loadSector(sectorIdx, startPlaying = true) {
    const { engine } = this;
    if (engine.status === GameStatus.GAME_OVER || engine.wasDefeated) {
      engine.restoreAllComponents();
      engine.wasDefeated = false;
    }
    engine.currentSectorIndex = Math.max(0, Math.min(SECTORS.length - 1, sectorIdx));
    engine.squadDirector = null;
    engine.attackTokens = null;
    engine.squadFrame = null;
    engine.playerTrail = [];
    const sector = SECTORS[engine.currentSectorIndex];
    // Exactly one implementation per attempt: the scenario runtime when the manifest has an
    // `entry`, otherwise the legacy mode code below. Ending first drops any previous attempt.
    engine.scenarioRuntime.end();
    const scenario = engine.resolveScenario?.(sector.mapId) ?? null;
    if (engine.resolveScenario && !scenario && !sector.isCustomMap && !engine.customBattle) {
      console.error(`[scenario] map "${sector.mapId}" is not listed in scenarios/registry.js`);
    }
    const runsOnRuntime = Boolean(scenario?.entry);

    engine.scene.background = new THREE.Color(sector.fogColor);
    engine.scene.fog = new THREE.FogExp2(sector.fogColor, sector.contract?.sites ? 0.02 : 0.012);
    engine.setEnvironmentTint(sector.fogColor);
    const lowQuality = engine.isSoftwareGl || engine.quality === 'low';
    engine.urbanGroundTexture?.dispose();
    engine.urbanGroundTexture = (sector.theme === 'urban' || sector.decoration)
      ? createUrbanGroundTexture(sector, {
          lowQuality,
          maxTextureSize: engine.renderer.capabilities.maxTextureSize,
          anisotropy: Math.min(8, engine.renderer?.capabilities?.getMaxAnisotropy?.() || 1),
        })
      : null;
    if (engine.legacyGroundDecal) engine.legacyGroundDecal.visible = !sector.decoration;
    engine.groundMesh.material.map = engine.urbanGroundTexture || engine.modelFactory.groundTex;
    updateGroundSurfaceFinish(engine.groundMesh.material, { lowQuality });
    engine.groundSplatMap?.setFromSector(sector);
    if (engine.perimeterMesh) {
      updateMountainPerimeterQuality(engine.perimeterMesh, {
        quality: engine.isSoftwareGl ? 'low' : engine.quality,
        lowQuality,
        anisotropy: Math.min(4, engine.renderer?.capabilities?.getMaxAnisotropy?.() || 1),
      });
    }
    engine.groundMesh.material.needsUpdate = true;

    engine.clearGroup(engine.mapGroup);
    engine.tileBatcher.reset();
    engine.airSupportController?.clear?.();
    engine.reconDroneController?.clear?.();
    engine.helicopterController?.clear?.();
    engine.wreckController?.clear?.();
    engine.clearGroup(engine.entityGroup);
    engine.clearGroup(engine.fxGroup);
    engine.fx.clear();

    engine.enemySpawner.clearPendingTimeouts();
    engine.modelFactory?.clearPendingRigs?.();
    engine.pendingBarrelExplosions = [];
    engine.playerEmpDisruptTimer = 0;
    engine._prevRadarJammed = false;
    engine._prevApsJammed = false;
    engine._playerEcmSparkTimer = 0;
    engine.crushableProps = [];
    engine.enemies = [];
    engine.brickRubble = [];
    if (engine.projectiles) {
      for (const p of engine.projectiles) {
        if (p.soundHandle) sound.stopMissileLoop(p.soundHandle);
      }
    }
    sound.stopEngineLoop();
    engine.projectiles = [];
    engine.mines = [];
    engine.lasers = [];
    engine.hazardZones = [];
    engine.burningForests = [];
    engine.burningOilCells = [];
    engine.particles = [];
    engine.powerUps = [];
    engine.boxPowerUpPool = new BoxPowerUpPool();
    if (engine.defenseTurrets) {
      for (const t of engine.defenseTurrets) {
        t.alive = false;
        if (t.rig?.root) engine.mapGroup.remove(t.rig.root);
      }
    }
    engine.defenseTurrets = [];
    engine.activeMapRules = sector.rules || resolveMapRules(sector);
    engine.baseAlive = true;
    if (engine.activeMapRules.baseInvulnerable) {
      engine.baseMaxHp = 1;
      engine.baseHp = 1;
    } else {
      const baseHpMult = engine.getHqBonuses?.().baseHpMultiplier || 1;
      engine.baseMaxHp = Math.max(1, Math.round((sector.baseMaxHp || 1) * baseHpMult));
      engine.baseHp = engine.baseMaxHp;
    }
    engine.hqAutoRepairSparkTimer = 0;
    engine.baseLandmarkMesh = null;
    if (sectorUsesLandmarks(sector)) {
      engine.modelFactory.landmarkModels?.clearLiveGroups?.();
      engine.modelFactory.landmarkModels?.ensureLoaded?.(sectorLandmarkKinds(sector));
    } else {
      engine.modelFactory.landmarkModels?.unload?.();
    }
    if (sector.structures?.length) {
      engine.modelFactory.worldObjectModels?.clearLiveGroups?.();
      engine.modelFactory.worldObjectModels?.ensureLoaded?.();
    } else {
      engine.modelFactory.worldObjectModels?.unload?.();
    }
    engine.empTimer = 0;
    engine.enemyBaseAlive = false;
    engine._enemyBaseCell = null;
    engine.enemyBaseMaxHp = engine.activeMapRules.enemyBaseMaxHp || 48;
    engine.enemyBaseHp = 0;
    engine.enemyBaseName =
      engine.activeMapRules.enemyBaseName || 'Enemy Fortified Citadel';

    engine.grid = [];
    engine.componentWaterEgress = false;
    const pairedCells = new Set();
    const pairLinks = [];
    const fixedObjectByAnchor = new Map();
    const fixedObjectTailSet = new Set();
    const movingTrackCells = engine.trainController?.prepareTracks?.(sector) || new Set();
    for (const instance of sector.fixedObjects || []) {
      const tail = instance.orientation === 'ew'
        ? { row: instance.row, col: instance.col + 1 }
        : { row: instance.row + 1, col: instance.col };
      const isMovingLoco =
        instance.kind === 'locomotive' &&
        (movingTrackCells.has(`${instance.row},${instance.col}`) ||
          movingTrackCells.has(`${tail.row},${tail.col}`));
      if (isMovingLoco) continue;
      fixedObjectByAnchor.set(`${instance.row},${instance.col}`, instance);
      fixedObjectTailSet.add(`${tail.row},${tail.col}`);
      pairLinks.push([instance.row, instance.col, tail.row, tail.col]);
    }
    const railCurveCellSet = new Set();
    const railBridgeCellSet = new Set((sector.railBridges || []).map(({ row, col }) => `${row},${col}`));
    for (const rc of sector.railCurves || []) {
      for (const cell of railCurveCells(rc.row, rc.col, rc.rotation || 0)) {
        railCurveCellSet.add(`${cell.row},${cell.col}`);
      }
    }
    for (const rt of sector.railTJunctions || []) {
      for (const cell of railTJunctionCells(rt.row, rt.col, rt.rotation || 0)) {
        railCurveCellSet.add(`${cell.row},${cell.col}`);
      }
    }
    for (const rt of sector.railTJunctionsLeft || []) {
      for (const cell of railTJunctionLeftCells(rt.row, rt.col, rt.rotation || 0)) {
        railCurveCellSet.add(`${cell.row},${cell.col}`);
      }
    }

    for (let r = 0; r < GRID_SIZE; r++) {
      const rowCells = [];
      for (let c = 0; c < GRID_SIZE; c++) {
        const supply = sector.powerups?.find((item) => item.row === r && item.col === c);
        const rawCell = sector.grid[r][c];
        const surface = sector.surfaceGrid?.[r]?.[c] ?? (isSurfaceType(rawCell) ? rawCell : TileType.EMPTY);
        const rawObject = supply
          ? TileType.BOXES
          : sector.objectGrid?.[r]?.[c] ?? (!isSurfaceType(rawCell) && rawCell !== TileType.EMPTY ? rawCell : null);
        const isMovingStock =
          movingTrackCells.has(`${r},${c}`) &&
          (rawObject === TileType.LOCOMOTIVE || rawObject === TileType.RAIL_CAR);
        const object = isMovingStock
          ? (railBridgeCellSet.has(`${r},${c}`) ? TileType.RAIL_BRIDGE : null)
          : rawObject;
        const type = object ?? surface;
        const { x, z } = this.gridToWorld(r, c);
        let mesh = null;
        let surfaceMesh = null;
        let subMeshes;
        let hp = 1;
        const building =
          !supply && (type === TileType.HOUSE_1 || type === TileType.HOUSE_2)
            ? resolveBuildingCell(sector.objectGrid, sector.buildingStyles, r, c)
            : null;

        // Render flat surface layer underneath any placed object
        if (surface === TileType.ROAD && engine.modelFactory.createRoadBlock) {
          const inGrid = (rr, cc) => rr >= 0 && rr < GRID_SIZE && cc >= 0 && cc < GRID_SIZE;
          const surfaceAt = (rr, cc) => sector.surfaceGrid?.[rr]?.[cc] ?? sector.grid[rr][cc];
          const isRoad = withRailCrossings(
            (rr, cc) =>
              inGrid(rr, cc) &&
              (surfaceAt(rr, cc) === TileType.ROAD ||
                (sector.objectGrid?.[rr]?.[cc] ?? sector.grid[rr][cc]) === TileType.BRIDGE),
            (rr, cc) => inGrid(rr, cc) && surfaceAt(rr, cc) === TileType.RAIL
          );
          const { roadMask, doubleLaneMask, cornerType } = computeRoadCellMasks(isRoad, r, c, GRID_SIZE);
          surfaceMesh = engine.modelFactory.createRoadBlock(x, z, roadMask, doubleLaneMask, cornerType);
          engine.mapGroup.add(surfaceMesh);
        } else if (surface === TileType.PAVERS && engine.modelFactory.createPaversBlock) {
          surfaceMesh = engine.modelFactory.createPaversBlock(x, z);
          engine.mapGroup.add(surfaceMesh);
        } else if (surface === TileType.TRENCH && engine.modelFactory.createTrenchBlock) {
          const isTrench = (rr, cc) =>
            rr >= 0 &&
            rr < GRID_SIZE &&
            cc >= 0 &&
            cc < GRID_SIZE &&
            (sector.surfaceGrid?.[rr]?.[cc] ?? sector.grid[rr][cc]) === TileType.TRENCH;
          const trenchMask =
            (isTrench(r - 1, c) ? 1 : 0) |
            (isTrench(r, c + 1) ? 2 : 0) |
            (isTrench(r + 1, c) ? 4 : 0) |
            (isTrench(r, c - 1) ? 8 : 0);
          surfaceMesh = engine.modelFactory.createTrenchBlock(x, z, trenchMask);
          engine.mapGroup.add(surfaceMesh);
        } else if (surface === TileType.OIL_SLICK && engine.modelFactory.createOilSlickBlock) {
          surfaceMesh = engine.modelFactory.createOilSlickBlock(x, z);
          engine.mapGroup.add(surfaceMesh);
        } else if (surface === TileType.RAIL && !railCurveCellSet.has(`${r},${c}`)) {
          const isRail = (rr, cc) => {
            if (rr < 0 || rr >= GRID_SIZE || cc < 0 || cc >= GRID_SIZE) return false;
            const s = sector.surfaceGrid?.[rr]?.[cc] ?? sector.grid[rr][cc];
            return s === TileType.RAIL || railBridgeCellSet.has(`${rr},${cc}`);
          };
          const railMask =
            (isRail(r - 1, c) ? 1 : 0) |
            (isRail(r, c + 1) ? 2 : 0) |
            (isRail(r + 1, c) ? 4 : 0) |
            (isRail(r, c - 1) ? 8 : 0);
          surfaceMesh = engine.modelFactory.createRailBlock(x, z, railMask);
          engine.mapGroup.add(surfaceMesh);
        }

        const rotDeg = sector.objectRotations?.[r]?.[c] || 0;
        const rotRad = (rotDeg * Math.PI) / 180;

        if (type === TileType.BRICK) {
          hp = 4;
          const brick = engine.modelFactory.createBrickBlock();
          brick.group.position.set(x, 0, z);
          if (rotDeg) brick.group.rotation.y = rotRad;
          engine.mapGroup.add(brick.group);
          mesh = brick.group;
          subMeshes = brick.subMeshes;
        } else if (type === TileType.CONCRETE) {
          hp = 16;
          const concrete = engine.modelFactory.createConcreteBlock();
          concrete.position.set(x, 0, z);
          if (rotDeg) concrete.rotation.y = rotRad;
          engine.mapGroup.add(concrete);
          mesh = concrete;
        } else if (type === TileType.HOUSE_1 || type === TileType.HOUSE_2) {
          if (building) {
            hp = BUILDING_MAX_HP[building.kind];
            const built = engine.modelFactory.createBuildingBlock(
              building.kind, building.part, building.yaw + rotRad, hp, hp, building.style, building
            );
            built.group.position.set(x, 0, z);
            engine.mapGroup.add(built.group);
            mesh = built.group;
            subMeshes = built.subMeshes;
          }
        } else if (type === TileType.FOREST) {
          const forest = engine.modelFactory.createForestBlock();
          forest.position.set(x, 0, z);
          if (rotDeg) forest.rotation.y = rotRad;
          engine.mapGroup.add(forest);
          mesh = forest;
        } else if (type === TileType.DEEP_WATER) {
          // Water is rendered as one continuous sector surface below.
          mesh = null;
        } else if (type === TileType.ICE) {
          // Ice is rendered as one continuous sector surface below.
          mesh = null;
        } else if (type === TileType.BASE) {
          // One HQ model spans all HQ cells; it hangs on the anchor cell.
          const anchor = sector.baseCell || BASE_CELL;
          if (r === anchor.row && c === anchor.col) {
            if (sector.baseModel && engine.modelFactory.landmarkModels) {
              const center = this.getCommandBaseCenter();
              const baseBlock = engine.modelFactory.landmarkModels.create(sector.baseModel);
              baseBlock.position.set(center.x, 0, center.z);
              engine.mapGroup.add(baseBlock);
              mesh = baseBlock;
              engine.baseLandmarkMesh = baseBlock;
            } else {
              const baseBlock = engine.modelFactory.createCommandBaseBlock();
              baseBlock.position.set(x + TILE_SIZE / 2, 0, z);
              engine.mapGroup.add(baseBlock);
              mesh = baseBlock;
            }
          }
          hp = engine.baseMaxHp || 1;
        } else if (type === TileType.ENEMY_BASE) {
          const enemyBaseBlock = engine.modelFactory.createEnemyBaseBlock();
          enemyBaseBlock.position.set(x, 0, z);
          if (rotDeg) enemyBaseBlock.rotation.y = rotRad;
          engine.mapGroup.add(enemyBaseBlock);
          mesh = enemyBaseBlock;
          hp = engine.enemyBaseMaxHp;
          engine.enemyBaseAlive = true;
          engine.enemyBaseHp = hp;
          engine._enemyBaseCell = { row: r, col: c };
        } else if (type === TileType.HEDGEHOG) {
          const hedgehog = engine.modelFactory.createHedgehogBlock();
          hedgehog.position.set(x, 0, z);
          if (rotDeg) hedgehog.rotation.y = rotRad;
          engine.mapGroup.add(hedgehog);
          mesh = hedgehog;
          hp = 1;
        } else if (type === TileType.BOXES) {
          mesh = engine.modelFactory.createBoxesBlock();
          mesh.position.set(x, 0, z);
          if (rotDeg) mesh.rotation.y = rotRad;
          engine.mapGroup.add(mesh);
          hp = 2;
        } else if (type === TileType.BARREL) {
          const barrel = engine.modelFactory.createBarrelBlock();
          barrel.position.set(x, 0, z);
          if (rotDeg) barrel.rotation.y = rotRad;
          engine.mapGroup.add(barrel);
          mesh = barrel;
          hp = 1;
        } else if (type === TileType.CRATER && engine.modelFactory.createCraterBlock) {
          mesh = engine.modelFactory.createCraterBlock(x, z);
          if (rotDeg) mesh.rotation.y = rotRad;
          engine.mapGroup.add(mesh);
        } else if (type === TileType.OIL_SLICK && engine.modelFactory.createOilSlickBlock) {
          mesh = engine.modelFactory.createOilSlickBlock(x, z);
          engine.mapGroup.add(mesh);
          hp = 1;
        } else if (type === TileType.RUBBLE && engine.modelFactory.createRubbleBlock) {
          const rubbleKind = ['house1', 'house2', 'industrial'][(r * 5 + c * 11) % 3];
          mesh = engine.modelFactory.createRubbleBlock(rubbleKind);
          mesh.position.set(x, 0.02, z);
          mesh.rotation.y = rotDeg ? rotRad : ((r * 7 + c * 13) % 4) * (Math.PI / 2);
          engine.mapGroup.add(mesh);
          hp = 1;
        } else if (type === TileType.WATER_TOWER && engine.modelFactory.createWaterTowerBlock) {
          mesh = engine.modelFactory.createWaterTowerBlock();
          mesh.position.set(x, 0, z);
          if (rotDeg) mesh.rotation.y = rotRad;
          engine.mapGroup.add(mesh);
          hp = 2;
        } else if (type === TileType.CONTAINER && engine.modelFactory.createContainerBlock) {
          hp = 8;
          if (!fixedObjectTailSet.has(`${r},${c}`)) {
            const fixed = fixedObjectByAnchor.get(`${r},${c}`);
            const orientation = fixed?.orientation || 'ns';
            const bakedColor = sector.tacticalStyles?.[r]?.[c];
            const colorIdx = bakedColor >= 0 ? bakedColor : (r * 3 + c * 7) % 4;
            mesh = engine.modelFactory.createContainerBlock(colorIdx, orientation, 2);
            mesh.position.set(
              x + (orientation === 'ew' ? TILE_SIZE * 0.5 : 0),
              0,
              z + (orientation === 'ns' ? TILE_SIZE * 0.5 : 0)
            );
            if (rotDeg === 180 || rotDeg === 270) mesh.rotation.y += Math.PI;
            engine.mapGroup.add(mesh);
          }
        } else if (type === TileType.RAIL_CAR && engine.modelFactory.createRailCarBlock) {
          hp = 10;
          if (!pairedCells.has(`${r},${c}`)) {
            const sameCar = (rr, cc) =>
              rr >= 0 && rr < GRID_SIZE && cc >= 0 && cc < GRID_SIZE &&
              !pairedCells.has(`${rr},${cc}`) &&
              (sector.objectGrid?.[rr]?.[cc] ?? sector.grid[rr][cc]) === TileType.RAIL_CAR;
            const pairE = sameCar(r, c + 1);
            const pairS = !pairE && sameCar(r + 1, c);
            const isRailAxis = (rr, cc) =>
              rr >= 0 && rr < GRID_SIZE && cc >= 0 && cc < GRID_SIZE &&
              ((sector.surfaceGrid?.[rr]?.[cc] ?? sector.grid[rr][cc]) === TileType.RAIL || railBridgeCellSet.has(`${rr},${cc}`));
            const orientation = pairE
              ? 'ew'
              : pairS
              ? 'ns'
              : (isRailAxis(r, c - 1) || isRailAxis(r, c + 1)) && !(isRailAxis(r - 1, c) || isRailAxis(r + 1, c))
              ? 'ew'
              : 'ns';
            if (pairE) {
              pairedCells.add(`${r},${c}`);
              pairedCells.add(`${r},${c + 1}`);
              pairLinks.push([r, c, r, c + 1]);
            } else if (pairS) {
              pairedCells.add(`${r},${c}`);
              pairedCells.add(`${r + 1},${c}`);
              pairLinks.push([r, c, r + 1, c]);
            }
            const variant = (r + c) % 2 === 0 ? 'closed' : 'open';
            const bakedColor = sector.tacticalStyles?.[r]?.[c];
            const colorIdx = bakedColor >= 0 ? bakedColor : (r * 5 + c * 11) % 4;
            const spanCells = pairE || pairS ? 2 : 1;
            mesh = engine.modelFactory.createRailCarBlock(spanCells === 1 && rotDeg ? 'ns' : orientation, variant, spanCells, colorIdx);
            mesh.position.set(
              x + (pairE ? TILE_SIZE * 0.5 : 0),
              railBridgeCellSet.has(`${r},${c}`) || (pairE && railBridgeCellSet.has(`${r},${c + 1}`)) || (pairS && railBridgeCellSet.has(`${r + 1},${c}`)) ? 0.20 : 0,
              z + (pairS ? TILE_SIZE * 0.5 : 0)
            );
            if (spanCells === 1 && rotDeg) mesh.rotation.y = rotRad;
            else if (spanCells === 2 && (rotDeg === 180 || rotDeg === 270)) mesh.rotation.y += Math.PI;
            engine.mapGroup.add(mesh);
          }
        } else if (type === TileType.LOCOMOTIVE && engine.modelFactory.createLocomotiveBlock) {
          hp = 16;
          if (!fixedObjectTailSet.has(`${r},${c}`)) {
            const fixed = fixedObjectByAnchor.get(`${r},${c}`);
            const isRailAxis = (rr, cc) =>
              rr >= 0 && rr < GRID_SIZE && cc >= 0 && cc < GRID_SIZE &&
              ((sector.surfaceGrid?.[rr]?.[cc] ?? sector.grid[rr][cc]) === TileType.RAIL || railBridgeCellSet.has(`${rr},${cc}`));
            const railOrientation =
              (isRailAxis(r, c - 1) || isRailAxis(r, c + 1)) && !(isRailAxis(r - 1, c) || isRailAxis(r + 1, c))
              ? 'ew'
              : 'ns';
            const orientation = fixed?.orientation || railOrientation;
            mesh = engine.modelFactory.createLocomotiveBlock(orientation, 2);
            mesh.position.set(
              x + (orientation === 'ew' ? TILE_SIZE * 0.5 : 0),
              railBridgeCellSet.has(`${r},${c}`) ||
                (orientation === 'ew' && railBridgeCellSet.has(`${r},${c + 1}`)) ||
                (orientation === 'ns' && railBridgeCellSet.has(`${r + 1},${c}`)) ? 0.20 : 0,
              z + (orientation === 'ns' ? TILE_SIZE * 0.5 : 0)
            );
            if (rotDeg === 180 || rotDeg === 270) mesh.rotation.y += Math.PI;
            engine.mapGroup.add(mesh);
          }
        }

        if (!mesh && surfaceMesh) {
          mesh = surfaceMesh;
        }

        rowCells.push({
          row: r,
          col: c,
          surface,
          object,
          type,
          hp,
          maxHp: hp,
          mesh,
          surfaceMesh,
          subMeshes,
          railBridge: railBridgeCellSet.has(`${r},${c}`),
        });
      }
      engine.grid.push(rowCells);
    }

    for (const [r1, c1, r2, c2] of pairLinks) {
      const a = engine.grid[r1]?.[c1];
      const b = engine.grid[r2]?.[c2];
      if (a && b && a.object && a.object === b.object) {
        a.pairPartner = b;
        b.pairPartner = a;
        b.mesh = a.mesh;
      }
    }

    if (engine.activeMapRules.hasEnemyFortifiedBase && !engine.enemyBaseAlive) {
      const ebCell = engine.activeMapRules.enemyBaseCell || { row: 2, col: 17 };
      const cell = engine.grid[ebCell.row]?.[ebCell.col];
      if (cell) {
        if (cell.mesh) engine.mapGroup.remove(cell.mesh);
        const { x, z } = this.gridToWorld(ebCell.row, ebCell.col);
        const enemyBaseBlock = engine.modelFactory.createEnemyBaseBlock();
        enemyBaseBlock.position.set(x, 0, z);
        engine.mapGroup.add(enemyBaseBlock);
        setCellObject(cell, TileType.ENEMY_BASE);
        cell.hp = engine.enemyBaseMaxHp;
        cell.maxHp = engine.enemyBaseMaxHp;
        cell.mesh = enemyBaseBlock;
        cell.subMeshes = undefined;
        engine.enemyBaseAlive = true;
        engine.enemyBaseHp = engine.enemyBaseMaxHp;
        engine._enemyBaseCell = { row: ebCell.row, col: ebCell.col };
      }
    }
    engine.setupDefenseTurrets();
    engine.trainController?.setup?.(sector);

    if (sector.landmarks3d?.length && engine.modelFactory.landmarkModels) {
      for (const entry of sector.landmarks3d) {
        const lmPos = landmarkFootprintCenter(
          entry.kind,
          entry.row,
          entry.col,
          (rr, cc) => this.gridToWorld(rr, cc),
          entry.rotation || 0
        );
        const lmMesh = engine.modelFactory.landmarkModels.create(entry.kind);
        lmMesh.position.set(lmPos.x, 0, lmPos.z);
        if (entry.rotation) lmMesh.rotation.y = (entry.rotation * Math.PI) / 180;
        engine.mapGroup.add(lmMesh);
      }
    }

    engine.worldStructures = [];
    engine.fallingStructures = [];
    if (sector.structures?.length && engine.modelFactory.worldObjectModels) {
      for (const entry of sector.structures) {
        const spec = WORLD_OBJECT_SPECS[entry.kind];
        if (!spec) continue;
        const pos = worldObjectFootprintCenter(
          entry.kind,
          entry.row,
          entry.col,
          (rr, cc) => this.gridToWorld(rr, cc),
          entry.rotation || 0
        );
        const mesh = engine.modelFactory.worldObjectModels.create(entry.kind);
        mesh.position.set(pos.x, 0, pos.z);
        if (entry.rotation) mesh.rotation.y = (entry.rotation * Math.PI) / 180;
        engine.mapGroup.add(mesh);

        const blockedCells = worldObjectBlockedCells(entry).filter(
          ({ row, col }) => row >= 0 && row < GRID_SIZE && col >= 0 && col < GRID_SIZE
        );
        const record = {
          kind: entry.kind,
          spec,
          row: entry.row,
          col: entry.col,
          rotation: entry.rotation || 0,
          x: pos.x,
          z: pos.z,
          hp: spec.hp ?? 30,
          maxHp: spec.hp ?? 30,
          damageStage: 0,
          state: 'intact',
          mesh,
          blockedCells,
        };
        for (const { row, col } of blockedCells) {
          const cell = engine.grid[row]?.[col];
          if (cell) cell.worldStructure = record;
        }
        engine.worldStructures.push(record);
      }
    }

    if (sector.railCurves?.length && engine.modelFactory.createRailCurveBlock) {
      for (const rc of sector.railCurves) {
        const center = this.gridToWorld(rc.row + 1, rc.col + 1);
        const curveMesh = engine.modelFactory.createRailCurveBlock(center.x, center.z, rc.rotation || 0);
        engine.mapGroup.add(curveMesh);
      }
    }

    if (sector.railTJunctions?.length && engine.modelFactory.createRailTJunctionBlock) {
      for (const rt of sector.railTJunctions) {
        const center = this.gridToWorld(rt.row + 1, rt.col + 1);
        const junctionMesh = engine.modelFactory.createRailTJunctionBlock(center.x, center.z, rt.rotation || 0);
        engine.mapGroup.add(junctionMesh);
      }
    }

    if (sector.railTJunctionsLeft?.length && engine.modelFactory.createRailTJunctionLeftBlock) {
      for (const rt of sector.railTJunctionsLeft) {
        const center = this.gridToWorld(rt.row + 1, rt.col + 1);
        const junctionMesh = engine.modelFactory.createRailTJunctionLeftBlock(center.x, center.z, rt.rotation || 0);
        engine.mapGroup.add(junctionMesh);
      }
    }

    engine.bridgeSurfaces = [];
    if (sector.bridges?.length && engine.modelFactory.landmarkModels) {
      for (const b of sector.bridges) {
        const spanNS = b.orientation !== 'ew';
        const spanCells = spanNS ? b.rows : b.cols;
        const widthCells = spanNS ? b.cols : b.rows;
        const bridgeMesh = spanNS
          ? engine.modelFactory.landmarkModels.createBridge(b.rows, b.cols)
          : engine.modelFactory.landmarkModels.createBridge(b.cols, b.rows);
        if (!spanNS) bridgeMesh.rotation.y = Math.PI / 2;
        const origin = this.gridToWorld(b.row, b.col);
        const cx = origin.x + ((b.cols - 1) * TILE_SIZE) / 2;
        const cz = origin.z + ((b.rows - 1) * TILE_SIZE) / 2;
        bridgeMesh.position.set(cx, 0, cz);
        engine.mapGroup.add(bridgeMesh);
        engine.bridgeSurfaces.push({
          cx,
          cz,
          halfW: (widthCells * TILE_SIZE) / 2,
          halfL: (spanCells * TILE_SIZE + 0.5) / 2,
          spanNS,
          surfaceY: BRIDGE_DECK_SURFACE_Y,
        });
      }
    }

    if (sector.mineSigns?.length && engine.modelFactory.landmarkModels) {
      for (const sign of sector.mineSigns) {
        const signPos = this.gridToWorld(sign.row, sign.col);
        const signMesh = engine.modelFactory.landmarkModels.create('MINE_SIGN');
        signMesh.position.set(signPos.x, 0, signPos.z);
        signMesh.rotation.y = ((sign.rotation || 0) * Math.PI) / 180;
        engine.mapGroup.add(signMesh);
      }
    }

    if (sector.mines?.length) {
      for (const m of sector.mines) {
        const minePos = this.gridToWorld(m.row, m.col);
        engine.explosions.plantMineAt(minePos.x, minePos.z, {
          neutral: true,
          mapMine: true,
          armTimer: 0,
          silent: true,
        });
      }
    }

    if (sector.decoration?.landmarks?.length) {
      const gravelCells = new Set(
        sector.decoration.landmarks
          .filter((lm) => lm.kind === 'gravel_road')
          .map((lm) => `${lm.row},${lm.col}`)
      );
      const isGravelLink = (rr, cc) =>
        gravelCells.has(`${rr},${cc}`) ||
        (sector.surfaceGrid?.[rr]?.[cc] ?? sector.grid[rr]?.[cc]) === TileType.ROAD;

      for (const lm of sector.decoration.landmarks) {
        const pos = this.gridToWorld(lm.row, lm.col);
        if (lm.kind === 'crosswalk' && engine.modelFactory.createCrosswalkOverlay) {
          engine.mapGroup.add(engine.modelFactory.createCrosswalkOverlay(pos.x, pos.z, lm.rotation || 0));
        } else if (lm.kind === 'helipad' && engine.modelFactory.createHelipadOverlay) {
          engine.mapGroup.add(
            engine.modelFactory.createHelipadOverlay(pos.x, pos.z, lm.size || 2, lm.rotation || 0)
          );
        } else if (lm.kind === 'tram_track' && engine.modelFactory.createTramTrackOverlay) {
          engine.mapGroup.add(engine.modelFactory.createTramTrackOverlay(pos.x, pos.z, lm.rotation || 0));
        } else if (lm.kind === 'roundabout' && engine.modelFactory.createRoundaboutOverlay) {
          engine.mapGroup.add(
            engine.modelFactory.createRoundaboutOverlay(pos.x, pos.z, lm.size || 2, lm.rotation || 0)
          );
        } else if (lm.kind === 'gravel_road' && engine.modelFactory.createGravelRoadOverlay) {
          const mask =
            (isGravelLink(lm.row - 1, lm.col) ? 1 : 0) |
            (isGravelLink(lm.row, lm.col + 1) ? 2 : 0) |
            (isGravelLink(lm.row + 1, lm.col) ? 4 : 0) |
            (isGravelLink(lm.row, lm.col - 1) ? 8 : 0);
          engine.mapGroup.add(engine.modelFactory.createGravelRoadOverlay(pos.x, pos.z, mask));
        } else if (lm.kind === 'shallow_water' && engine.modelFactory.createShallowWaterOverlay) {
          const cell = engine.grid[lm.row]?.[lm.col];
          if (cell && !cell.shallowWater) {
            const mesh = engine.modelFactory.createShallowWaterOverlay(pos.x, pos.z);
            engine.mapGroup.add(mesh);
            cell.shallowWater = true;
            cell.shallowWaterMesh = mesh;
          }
        }
      }
    }

    if (sector.props?.length && engine.modelFactory.createCrushableProp) {
      const propTheme =
        sector.mapId?.includes('provence') || sector.name?.toLowerCase().includes('provence')
          ? 'provence'
          : sector.decoration?.theme || sector.theme || 'urban';
      for (let idx = 0; idx < sector.props.length; idx++) {
        const p = sector.props[idx];
        const cell = engine.grid[p.row]?.[p.col];
        if (!cell || cell.object != null || cell.surface === TileType.DEEP_WATER) continue;
        const propPos = this.gridToWorld(p.row, p.col);
        const seed = p.row * 31 + p.col * 17 + idx;
        const propMesh = engine.modelFactory.createCrushableProp(p.kind, propTheme, seed);
        propMesh.position.set(propPos.x, 0, propPos.z);
        if (p.rotation) propMesh.rotation.y = (p.rotation * Math.PI) / 180;
        engine.mapGroup.add(propMesh);
        engine.crushableProps.push({
          kind: p.kind,
          row: p.row,
          col: p.col,
          x: propPos.x,
          z: propPos.z,
          rotation: p.rotation || 0,
          theme: propTheme,
          seed,
          alive: true,
          mesh: propMesh,
        });
      }
    }

    engine.waterSurfaceMesh = engine.modelFactory.createWaterBlock(
      engine.grid.map((row) => row.map((cell) => cell.surface)),
      TileType.DEEP_WATER
    );
    engine.mapGroup.add(engine.waterSurfaceMesh);
    engine._ambientBirds?.dispose?.();
    engine._ambientBirds = null;
    if (!engine.isSoftwareGl) {
      const birdTheme = sector.decoration?.theme || sector.theme || 'urban';
      const birds = createAmbientBirds(birdTheme);
      if (birds) {
        engine.mapGroup.add(birds.mesh);
        engine._ambientBirds = birds;
      }
    }
    for (const { row, col } of sector.railBridges || []) {
      const { x, z } = this.gridToWorld(row, col);
      const isRail = (rr, cc) =>
        rr >= 0 && rr < GRID_SIZE && cc >= 0 && cc < GRID_SIZE &&
        ((sector.surfaceGrid?.[rr]?.[cc] ?? TileType.EMPTY) === TileType.RAIL || railBridgeCellSet.has(`${rr},${cc}`));
      const mask =
        (isRail(row - 1, col) ? 1 : 0) |
        (isRail(row, col + 1) ? 2 : 0) |
        (isRail(row + 1, col) ? 4 : 0) |
        (isRail(row, col - 1) ? 8 : 0);
      engine.mapGroup.add(engine.modelFactory.createRailBridgeBlock(x, z, mask));
    }
    engine.iceSurfaceMesh = engine.modelFactory.createIceBlock(
      engine.grid.map((row) => row.map((cell) => cell.type)),
      TileType.ICE
    );
    engine.mapGroup.add(engine.iceSurfaceMesh);

    if (engine.modelFactory.createThemePerimeterProps) {
      const themeProps = engine.modelFactory.createThemePerimeterProps(
        sector.decoration?.theme || sector.theme || 'urban',
        (GRID_SIZE * TILE_SIZE) / 2,
        sector.decoration?.seed ?? sector.id ?? 1
      );
      engine.mapGroup.add(themeProps);
    }

    engine.playerRig = engine.modelFactory.createPlayerTank();
    engine.defeatCinematicsTimer = 0;
    engine.victoryCinematicsTimer = 0;
    engine.missileFpvHoldTimer = 0;
    engine.cameraAzimuth = DEFAULT_CAMERA_AZIMUTH;
    engine.targetCameraAzimuth = DEFAULT_CAMERA_AZIMUTH;
    if (engine.victoryCinematics?.baseFrustum) {
      engine.frustumSize = engine.victoryCinematics.baseFrustum;
      engine.updateCameraProjection?.();
    }
    engine.victoryCinematics = null;
    engine.playerDeathState = null;
    const pSpawnCell = sector.playerSpawnCell || {
      row: BASE_CELL.row,
      col: BASE_CELL.col - 2,
    };
    const spawnPos = this.gridToWorld(pSpawnCell.row, pSpawnCell.col);
    engine.playerX = spawnPos.x;
    engine.playerZ = spawnPos.z;
    engine.playerVx = 0;
    engine.playerVz = 0;
    engine.playerForwardSpeed = 0;
    engine.playerHullAngle = Math.PI;
    engine.playerTurretAngle = Math.PI;

    // Operation contracts use the contract profile but keep their own win rules.
    const isContractSector = isContractMap(sector);
    const isCargoContract = sector.gameMode === 'contract';
    const isSurvivalSector = sector.gameMode === 'survival';
    const isIsolatedSector = isSurvivalSector || isContractSector;
    if (engine.customBattle) {
      engine.profileSave.resetToStockTank();
      engine.playerSave.credits = 0;
    } else if (isSurvivalSector) {
      engine.setProfileMode('survival', { resetTank: startPlaying });
    } else if (isContractSector) {
      engine.setProfileMode('contract', { resetTank: startPlaying });
    } else {
      engine.setProfileMode('campaign');
    }

    engine.componentDamage = Object.fromEntries(Object.keys(engine.componentDamage || { cannon: false, chassis: false, frame: false, engine: false, armor: false }).map((k) => [k, false]));
    engine.componentDamageCooldown = 0;
    engine.componentWaterEgress = false;
    engine.recomputePlayerStats(false);

    engine.assembledTank = resolveAssembledTank();
    engine.subsystems = createTankSubsystems();
    const maxRepairCharges = engine.getPlayerMaxRepairKitCharges();
    engine.repairKitState = createRepairKitState(maxRepairCharges, maxRepairCharges);
    engine.playerArmorPanels = {
      SOCKET_ARMOR_FRONT: {
        ...ARMOR_PANEL_CATALOG.sb_40,
        ...(engine.assembledTank.armorPanels?.SOCKET_ARMOR_FRONT || {}),
        integrity: engine.assembledTank.armorPanels?.SOCKET_ARMOR_FRONT?.maxIntegrity || 100,
        destroyed: false,
      },
      SOCKET_ARMOR_LEFT: {
        ...ARMOR_PANEL_CATALOG.ekran_b25_left,
        ...(engine.assembledTank.armorPanels?.SOCKET_ARMOR_LEFT || {}),
        integrity: engine.assembledTank.armorPanels?.SOCKET_ARMOR_LEFT?.maxIntegrity || 70,
        destroyed: false,
      },
      SOCKET_ARMOR_RIGHT: {
        ...ARMOR_PANEL_CATALOG.ekran_b25_right,
        ...(engine.assembledTank.armorPanels?.SOCKET_ARMOR_RIGHT || {}),
        integrity: engine.assembledTank.armorPanels?.SOCKET_ARMOR_RIGHT?.maxIntegrity || 70,
        destroyed: false,
      },
      SOCKET_ARMOR_TURRET: {
        ...ARMOR_PANEL_CATALOG.turret_cheek_35,
        ...(engine.assembledTank.armorPanels?.SOCKET_ARMOR_TURRET || {}),
        integrity: engine.assembledTank.armorPanels?.SOCKET_ARMOR_TURRET?.maxIntegrity || 85,
        destroyed: false,
      },
    };
    engine.smokeClouds = [];
    engine.inSmoke = false;
    engine.smokeOwned = isIsolatedSector ? false : Boolean(engine.smokeOwned);
    engine.preBattleSmokeOwned = engine.smokeOwned;
    engine.smokeCharges = engine.smokeOwned ? engine.getPlayerMaxSmokeCharges() : 0;
    engine.smokeCooldown = 0;
    engine.priorityTargetId = null;
    engine.sensorContacts.clear();
    engine.lootContainers = [];
    engine.lastSettlementSummary = null;
    engine.creditsEarnedThisMission = 0;
    engine.syncTemporaryCredits();
    engine.preBattleUpgrades = { ...engine.upgrades };
    engine.preBattleHqTree = { ...engine.getHqTree() };

    const difficulty = normalizeDifficulty(engine.difficulty, engine.hardMode);
    engine.activeMissionDifficulty = difficulty;
    engine.hardMode = isHardModeDifficulty(difficulty);

    const authoredMission = {
      id: sector.mapId,
      code: sector.code,
      title: sector.name,
      subtitle: sector.subtitle,
      completionReward: sector.completionReward,
    };
    // Victory, defeat and abort all require a mission run to settle rewards.
    engine.activeMissionRun = engine.customBattle ? null : {
      runId: `run_${Date.now()}_${engine.currentSectorIndex}`,
      missionId: authoredMission.id,
      isContract: isCargoContract,
      isSurvival: isSurvivalSector,
      difficulty,
      hardMode: Boolean(engine.hardMode),
      contractId: sector.contractId || (isCargoContract ? sector.mapId : null),
      status: 'in_progress',
      rewardsCommitted: false,
      deliveredCargoFlags: {},
      contractCargoCredits: 0,
      completionReward: { ...authoredMission.completionReward },
      lootContainers: engine.lootContainers,
    };

    engine.playerHp = engine.playerMaxHp;

    engine.apsOwned = isIsolatedSector ? false : Boolean(engine.apsOwned);
    engine.atgmOwned = isIsolatedSector ? false : Boolean(engine.atgmOwned);
    engine.preBattleApsOwned = engine.apsOwned;
    engine.preBattleAtgmOwned = engine.atgmOwned;
    if (!engine.apsOwned) {
      engine.apsAmmo = [0, 0, 0, 0];
    } else {
      engine.playerController.initApsLaunchers(engine.getPlayerMaxApsAmmo());
    }
    engine.apsRearmTimer = 0;
    if (!engine.atgmOwned) {
      engine.missileAmmo = 0;
    } else {
      engine.missileAmmo = engine.getPlayerMaxMissileAmmo();
    }
    engine.cannonAmmo = engine.getPlayerMaxCannonAmmo();
    engine.cannonBaseRearmTimer = 0;
    engine.missileBaseRearmTimer = 0;
    engine.apsBaseRearmTimer = 0;
    engine.missileCooldown = 0;
    engine.reconDroneCooldown = 0;
    engine.reconDroneActiveTimer = 0;
    engine.reconDroneOwned = isIsolatedSector ? false : Boolean(engine.reconDroneOwned);
    engine.preBattleReconDroneOwned = engine.reconDroneOwned;
    engine.repairKitCount = engine.getPlayerMaxRepairKitCharges();

    const spawnGroundY = engine.getGroundHeightAt?.(engine.playerX, engine.playerZ, { ramp: 0.85 }) || 0;
    engine.playerRig.root.position.set(engine.playerX, spawnGroundY + TANK_RIDE_HEIGHT, engine.playerZ);
    engine.playerController.syncPlayerVisuals(0, 0);
    engine.entityGroup.add(engine.playerRig.root);

    // Honor previously earned boss reserves without creating new battlefield drops.
    if (startPlaying && !isSurvivalSector && engine.playerSave.pendingBossPowerUps?.length) {
      for (const type of engine.playerSave.pendingBossPowerUps) engine.applyPowerUp(type);
      engine.playerSave.pendingBossPowerUps = [];
      engine.saveRepo.savePlayerSave(engine.playerSave);
    }

    const sectorEnemyClasses = getSectorEnemyClasses(sector);
    engine.modelFactory.pruneEnemyModels?.(sectorEnemyClasses);
    engine.modelFactory.ensureEnemyModels(sectorEnemyClasses);

    engine.enemySpawnQueue = Array.isArray(sector.enemyPool)
      ? scaleRegularEnemyList(sector.enemyPool, difficulty)
      : [];
    engine.enemiesRemainingToSpawn = engine.enemySpawnQueue.length;
    engine.initialEnemyCount = engine.enemiesRemainingToSpawn;
    engine.airDrops = [];
    engine.airDropQueue = Array.isArray(sector.airDrop)
      ? sector.airDrop.map((entry) => ({ ...entry, triggered: false }))
      : [];
    engine.airDropElapsed = 0;
    engine.enemyBaseClearAirDropTriggered = false;
    engine.spawnPoolCursor = 0;
    engine.spawnerRoundRobinIdx = 0;
    engine.sectorEntrances = Array.isArray(sector.entrances) ? sector.entrances : [];
    engine.bossSpawned = false;
    engine.bossSequenceStarted = false;
    engine.bossStageIndex = 0;
    engine.enemySpawner.cancelBossApproach();
    const maxConcurrent = resolveMaxConcurrent(sector.maxConcurrentEnemies ?? 8, difficulty);
    engine.effectiveMaxConcurrentEnemies = maxConcurrent;
    engine.effectiveSpawnIntervalSec = scaleSpawnInterval(sector.spawnIntervalSec ?? 2.6, difficulty);
    engine.spawnTimer = engine.effectiveSpawnIntervalSec;

    engine.encounterState = null;
    engine.contractState = null;
    engine.contractDirector.scenario = null;
    engine.survivalState = null;
    engine.contractCargoMeshes = null;
    engine.contractPadMesh = null;
    engine.contractTowCable = null;
    engine.contractElapsed = 0;

    if (runsOnRuntime) {
      // The scenario sets up its enemies, objectives and rules once the runtime starts it.
    } else if (isSurvivalSector) {
      engine.survivalState = createSurvivalState();
      engine.survivalDirector.startWave(1, false);
    } else if (isCargoContract) {
      const contractDef =
        CONTRACTS_CATALOG.find((item) => item.id === sector.contractId || item.id === sector.mapId) ||
        LAST_CARGO_CONTRACT;
      const gates = (sector.entrances || []).map((entrance, idx) => ({
        id: entrance.id || `gate-${idx}`,
        row: entrance.row ?? 0,
        col: entrance.col,
        label: entrance.label || 'NORTH GATE',
      }));
      const layout = normalizeContractLayout(sector.contract, sector.mapId);
      engine.contractState = createContractState({
        contractDef,
        layout,
        gates,
        gridToWorld: (r, c) => this.gridToWorld(r, c),
        difficulty,
      });
      if (engine.contractState.kind !== 'rail') {
        engine.contractPadMesh = engine.modelFactory.createDeliveryPadMesh(engine.contractState.deliveryPad);
        engine.mapGroup.add(engine.contractPadMesh);
      }
      if (engine.activeMissionRun && layout.scenario) engine.activeMissionRun.cargoTotal = layout.containers.length;
      if (layout.barge) {
        engine.mapGroup.add(engine.modelFactory.createCargoBargeMesh(layout.barge, (r, c) => this.gridToWorld(r, c)));
      }
      engine.contractCargoMeshes = new Map();
      for (const c of engine.contractState.containers) {
        const mesh = engine.modelFactory.createTowContainerMesh(c.code);
        mesh.position.set(c.x, 0, c.z);
        mesh.visible = engine.contractState.kind !== 'vault';
        engine.entityGroup.add(mesh);
        engine.contractCargoMeshes.set(c.id, mesh);
      }
      engine.contractTowCable = engine.modelFactory.createTowCableMesh();
      engine.entityGroup.add(engine.contractTowCable);

      if (layout.scenario) {
        engine.contractDirector.setupScenario();
      }
      // Admit G0's first packet of 3 immediately at contract start
      stepContractScheduler(
        engine.contractState,
        0.01,
        engine.enemies.length,
        (unitType, assignment, groupEntry) =>
          engine.contractDirector.spawnEnemy(unitType, assignment, groupEntry)
      );
      engine.enemiesRemainingToSpawn =
        engine.contractState.scheduler.totalBudget - engine.contractState.scheduler.totalSpawned;
      engine.enemySpawnQueue = [];
    } else if (sector.encounters?.length) {
      const scaledEncounters = scaleEncounterGroups(sector.encounters, difficulty);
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
      engine.encounterState = createEncounterState(scaledEncounters, count, sector.nextWave);
      engine.enemiesRemainingToSpawn = remainingEncounterEnemies(engine.encounterState);
      engine.initialEnemyCount = engine.enemiesRemainingToSpawn + count;
      engine.enemySpawnQueue = [];
    } else {
      if (Array.isArray(sector.fixedSpawns)) {
        for (const fixed of sector.fixedSpawns) {
          if (engine.enemies.length >= maxConcurrent) break;
          const spawn = engine.resolveBorderSpawn(fixed, { enemyClass: fixed.enemyClass });
          if (!spawn) continue;
          engine.createEnemyAt(
            fixed.enemyClass,
            spawn.spawnPos.x,
            spawn.spawnPos.z,
            false,
            spawn.entryTarget
          );
        }
      }

      const initialCount = Math.min(
        sector.initialSpawnCount ?? 4,
        maxConcurrent,
        engine.enemiesRemainingToSpawn
      );
      for (let i = 0; i < initialCount; i++) {
        if (engine.enemies.length >= maxConcurrent) break;
        engine.spawnEnemy();
      }
    }

    if (startPlaying) {
      engine.status = GameStatus.PLAYING;
      engine.syncAudioPauseState();
      sound.startEngineLoop();
      engine.setStatusBanner(
        sector.contract?.waves ? t(sector.objective) : `${t(authoredMission.code)}: ${t(authoredMission.title).toUpperCase()} — ${t(authoredMission.subtitle).toUpperCase()}`,
        sector.contract?.waves ? 7 : 3.2
      );
    } else {
      engine.status = GameStatus.MENU;
      engine.syncAudioPauseState();
    }

    const helicopterRaid = resolveHelicopterRaid(sector, difficulty, {
      isSurvival: isSurvivalSector,
      isContract: isContractMap(sector),
    });
    if (helicopterRaid?.enabled) {
      engine.helicopterController?.configureRaid?.(helicopterRaid);
      engine.helicopterController?.preloadGlbModel?.();
    } else if (isSurvivalSector) {
      engine.helicopterController?.preloadGlbModel?.();
    }

    engine.wreckController?.preloadGlbModel?.();
    engine.modelFactory?.prewarmCombatAssets?.();
    if (runsOnRuntime && startPlaying) engine.scenarioRuntime.start(scenario, { mapId: sector.mapId, difficulty });
    engine.emitHudUpdate();
  }
}

