import { blastRepairStations } from './repair-station-hits.js';
import * as THREE from 'three';
import { determineHitAspect } from '../../sim/ballistics.js';
import { applySubsystemDamage } from '../../sim/subsystems.js';
import {
  CIVILIAN_CAR_EXPLOSION,
  DURABILITY,
  ENEMY_VISIBILITY,
  TANK_HIT_RADIUS,
  computeEffectiveDamage,
} from '../constants.js';
import { disposeOwned, markOwned } from '../render/dispose.js';
import { GRID_SIZE, SECTORS, TILE_SIZE } from '../levels.js';
import { sound } from '../sound.js';
import { rollBoxLoot } from '../terrains/boxes-loot.js';
import { breachPointToward } from '../terrains/breach-models.js';
import { buildingDamageState } from '../terrains/building-models.js';
import { HIP_ROOF_MIN_STATE, roofCapSides } from '../terrains/house-roofs.js';
import { canPlaceOnSurface, setCellObject, syncCellType } from '../terrains/layers.js';
import { GameStatus, TileType } from '../types.js';
import { t } from '../../i18n/index.js';

/** Facilities a sand conversion (thermobaric blast, boss dozer) must never erase. */
const SAND_PROOF_OBJECTS = new Set([
  TileType.BASE,
  TileType.ENEMY_BASE,
  TileType.LANDMARK,
  TileType.BRIDGE,
  TileType.RAIL_BRIDGE,
  TileType.WATER_TOWER,
]);

/**
 * Cells that a toppling tall structure (smokestack, lighthouse, obelisk) must never fall onto.
 * Water and trenches are included: rubble left on them would open a passable crossing.
 */
const TOPPLING_PROTECTED_TILES = new Set([
  TileType.LANDMARK,
  TileType.BASE,
  TileType.ENEMY_BASE,
  TileType.BRIDGE,
  TileType.RAIL_BRIDGE,
  TileType.DEEP_WATER,
  TileType.WATER,
  TileType.TRENCH,
]);

/** Decoration path surfaces that represent hard paving rather than porous soil. */
const HARD_DECORATION_SURFACES = new Set(['asphalt', 'pavers', 'concrete', 'gravel']);

/** Porous/soft surfaces that turn into MUD when flooded by a water tower. */
const POROUS_FLOOD_SURFACES = new Set([
  TileType.EMPTY,
  TileType.SAND,
  TileType.GRASS,
  TileType.ASH,
  TileType.GRAVEL,
  TileType.OIL_SLICK,
]);

/** Hard surfaces that hold a SHALLOW_WATER overlay without altering cell.surface. */
const HARD_FLOOD_SURFACES = new Set([
  TileType.ROAD,
  TileType.STONE,
  TileType.PAVERS,
  TileType.RAIL,
]);

/** Surfaces a thermobaric blast on DEEP_WATER can turn into SWAMP. */
const FLOODABLE_SURFACES = new Set([
  TileType.EMPTY,
  TileType.SAND,
  TileType.ASH,
  TileType.ROAD,
  TileType.GRASS,
  TileType.STONE,
  TileType.OIL_SLICK,
]);

function pointToSegmentDistCells(pr, pc, ar, ac, br, bc) {
  const dr = br - ar;
  const dc = bc - ac;
  const lenSq = dr * dr + dc * dc;
  if (lenSq <= 1e-6) return Math.hypot(pr - ar, pc - ac);
  const t = Math.max(0, Math.min(1, ((pr - ar) * dr + (pc - ac) * dc) / lenSq));
  return Math.hypot(pr - (ar + t * dr), pc - (ac + t * dc));
}

/** True when (row, col) lies under a hard decoration path or landmark baked into urban-ground. */
function isHardDecorationCell(sector, row, col) {
  const deco = sector?.decoration;
  if (!deco) return false;
  for (const road of deco.paths || []) {
    if (!HARD_DECORATION_SURFACES.has(road.surface)) continue;
    const halfW = (road.width || 1) * 0.5 + 0.35;
    const pts = road.points || [];
    for (let i = 0; i < pts.length - 1; i++) {
      const [ar, ac] = pts[i];
      const [br, bc] = pts[i + 1];
      if (pointToSegmentDistCells(row, col, ar, ac, br, bc) <= halfW) return true;
    }
  }
  for (const lm of deco.landmarks || []) {
    if (lm.kind === 'shallow_water') continue;
    const r = (lm.size || 1) * 0.5 + 0.35;
    const colRadius = lm.kind === 'label' ? Math.max(r, (lm.text?.length || 0) * 0.14 + 0.35) : r;
    if (Math.abs(row - lm.row) <= r && Math.abs(col - lm.col) <= colRadius) return true;
  }
  return false;
}

/** Applies the pure HQ restoration state transition onto `state.grid` cells. */
function applyBaseRestoration(state, layout, { mesh = null, onDestroyCell = null } = {}) {
  if (state.baseAlive || state.status !== GameStatus.PLAYING) return false;
  const cells = layout.cells.map(({ row, col }) => state.grid[row]?.[col]);
  if (!cells.length || cells.some((cell) => !cell)) return false;
  const maxHp = state.baseMaxHp || 1;
  cells.forEach((cell, i) => {
    if (cell.type !== TileType.EMPTY) onDestroyCell?.(cell);
    setCellObject(cell, TileType.BASE);
    Object.assign(cell, { hp: maxHp, maxHp, mesh: i === 0 ? mesh : null });
  });
  state.baseAlive = true;
  state.baseHp = maxHp;
  return true;
}

/** Manages terrain cell destruction, HQ/enemy base destruction & restoration, rubble, and barrel chains. */
export class TerrainDestructionController {
  constructor(engine) {
    this.engine = engine;
  }

  /** Clears persistent building rubble into passable flat ground (Dozer Blade or heavy HE blast). */
  clearRubbleCell(cell) {
    const { engine } = this;
    if (!cell || cell.type !== TileType.RUBBLE) return false;
    if (cell.mesh && cell.mesh !== cell.surfaceMesh) {
      disposeOwned(cell.mesh);
      engine.mapGroup?.remove(cell.mesh);
    }
    cell.mesh = cell.surfaceMesh || null;
    cell.object = cell.railBridge ? TileType.RAIL_BRIDGE : null;
    syncCellType(cell);
    cell.hp = 0;
    cell.maxHp = 0;
    const pos = engine.gridToWorld(cell.row, cell.col);
    engine.fx?.masonryHit?.(pos.x, 0.25, pos.z, { concrete: true, heavy: false });
    return true;
  }

  /**
   * Converts a terrain/obstacle cell (FOREST, BRICK, CONCRETE, HOUSE, RUBBLE, ICE, WATER) into scorched SAND.
   * The object goes with it, so houses and rubble burn away too; bases, landmarks, bridges and towers stay.
   */
  convertCellToSand(cell) {
    const { engine } = this;
    if (!cell || engine.scenarioHost.isIndestructible(cell)) return;
    syncCellType(cell);
    if (cell.surface === TileType.ASH && cell.object == null) return;
    if (SAND_PROOF_OBJECTS.has(cell.object) || cell.railWreck) return;
    if (cell.type === TileType.FOREST && engine.burningForests?.length) {
      const idx = engine.burningForests.findIndex((bf) => bf.cell === cell);
      if (idx >= 0) engine.burningForests.splice(idx, 1);
    }
    cell.isBurning = false;
    if (cell.mesh) {
      engine.mapGroup?.remove(cell.mesh);
      cell.mesh = null;
    }
    if (cell.surfaceMesh) {
      engine.mapGroup?.remove(cell.surfaceMesh);
      cell.surfaceMesh = null;
    }
    if (cell.shallowWaterMesh) {
      engine.mapGroup?.remove(cell.shallowWaterMesh);
      cell.shallowWaterMesh = null;
    }
    cell.shallowWater = false;
    if (
      cell.type === TileType.BRICK ||
      cell.type === TileType.CONCRETE ||
      cell.type === TileType.HOUSE_1 ||
      cell.type === TileType.HOUSE_2 ||
      cell.type === TileType.FOREST
    ) {
      engine.blocksDestroyed = (engine.blocksDestroyed || 0) + 1;
    }
    cell.object = null;
    cell.surface = TileType.ASH;
    syncCellType(cell);
    cell.hp = 0;
    cell.subMeshes = undefined;
    engine.setGroundSplatCell?.(cell.row, cell.col, TileType.ASH);
  }

  damageEnemyBase(cell, dmg, hitX, hitZ) {
    const { engine } = this;
    if (!engine.enemyBaseAlive || cell.type !== TileType.ENEMY_BASE) return;
    cell.hp = Math.max(0, cell.hp - dmg);
    engine.enemyBaseHp = cell.hp;
    sound.playObjectHit({ x: hitX, z: hitZ });
    engine.fx.armorHit(hitX, 0.95, hitZ, { scale: dmg >= 8 ? 1.2 : 0.9 });

    let staggerIdx = 0;
    for (const ally of engine.enemies) {
      ally.alertTarget = { x: engine.playerX, z: engine.playerZ };
      ally.alertTimer = ENEMY_VISIBILITY.ALERT_PURSUIT_DURATION_SEC;
      ally.aiTimer = staggerIdx++ * 0.035;
    }

    if (cell.hp <= 0) {
      engine.enemyBaseAlive = false;
      engine.enemyBaseHp = 0;
      engine._enemyBaseCell = null;
      const { x, z } = engine.gridToWorld(cell.row, cell.col);
      const detonateEnemyBase = () => {
        engine.destroyTileCell(cell);
        sound.playExplosion(2.0);
        engine.screenShake = Math.max(engine.screenShake, 1.0);
        engine.fx.tankDestroyed(x, z, { boss: true, tint: 0xff5a2a });
      };

      // The scenario decides the outcome; a win here explodes the stronghold during the victory shot.
      if (engine.scenarioHost.emitWithKillFocus('enemyBase:destroyed', { x, z }, { x, z, onDetonate: detonateEnemyBase })) return;
    }
    engine.emitHudUpdate();
  }

  damageCommandBase(dmg = 1, hitX = null, hitZ = null) {
    const { engine } = this;
    if (!engine.baseAlive) return;
    if (engine.activeMapRules?.baseInvulnerable) {
      const basePos = engine.sectorLoader.getCommandBaseCenter();
      const hx = hitX ?? basePos.x;
      const hz = hitZ ?? basePos.z;
      sound.playBrickHit({ x: hx, z: hz });
      engine.fx.masonryHit(hx, 0.9, hz, { concrete: true, heavy: false });
      return;
    }
    const maxHp = engine.baseMaxHp || 1;
    if (maxHp <= 1) {
      this.destroyCommandBase();
      return;
    }
    engine.baseHp = Math.max(0, (engine.baseHp ?? maxHp) - Math.max(0, dmg));
    const basePos = engine.sectorLoader.getCommandBaseCenter();
    const hx = hitX ?? basePos.x;
    const hz = hitZ ?? basePos.z;
    sound.playBrickHit({ x: hx, z: hz });
    engine.fx.masonryHit(hx, 0.9, hz, { concrete: true, heavy: dmg >= 15 });
    if (engine.baseHp <= 0) {
      this.destroyCommandBase();
      return;
    }
    engine.emitHudUpdate();
  }

  destroyCommandBase() {
    const { engine } = this;
    if (!engine.baseAlive || engine.activeMapRules?.baseInvulnerable) return;
    engine.baseAlive = false;
    engine.baseHp = 0;
    const basePos = engine.sectorLoader.getCommandBaseCenter();
    for (const { row, col } of engine.getBaseLayout().cells) {
      const baseCell = engine.grid[row]?.[col];
      if (baseCell?.type === TileType.BASE) {
        if (engine.baseLandmarkMesh && baseCell.mesh === engine.baseLandmarkMesh) {
          engine.modelFactory.landmarkModels?.setKind(engine.baseLandmarkMesh, 'ELYSEE_RUINED');
          setCellObject(baseCell, null);
          baseCell.hp = 0;
        } else {
          engine.destroyTileCell(baseCell);
        }
      }
    }
    engine.fx.tankDestroyed(basePos.x, basePos.z, { boss: true, tint: 0xff7a2a });
    sound.playExplosion(1.6);

    engine.setStatusBanner(
      t(engine.activeMapRules?.baseLostBanner || 'ALLIED HQ DESTROYED!'),
      4.5
    );
    // The scenario decides what losing the base means (defeat on base-defense maps).
    engine.scenarioHost.emit('base:destroyed', {});
    engine.saveProgress();
    engine.emitHudUpdate();
  }

  restoreCommandBase() {
    const { engine } = this;
    if (engine.baseAlive || engine.status !== GameStatus.PLAYING) return;
    const layout = engine.getBaseLayout();
    const cells = layout.cells.map(({ row, col }) => engine.grid[row]?.[col]);
    if (!cells.length || cells.some((cell) => !cell)) return;
    const pos = engine.sectorLoader.getCommandBaseCenter();
    const sector = SECTORS[engine.currentSectorIndex];
    let mesh = engine.baseLandmarkMesh;
    if (mesh && sector?.baseModel && engine.modelFactory.landmarkModels) {
      engine.modelFactory.landmarkModels.setKind(mesh, sector.baseModel);
    } else {
      mesh = engine.modelFactory.createCommandBaseBlock();
      mesh.position.set(pos.x, 0, pos.z);
      engine.mapGroup.add(mesh);
    }
    if (!applyBaseRestoration(engine, layout, { mesh, onDestroyCell: (cell) => engine.destroyTileCell(cell) })) {
      return;
    }
    engine.tileBatcher.sync();
    engine.setStatusBanner(t('ALLIED HQ REBUILT!'), 3);
    engine.saveProgress();
  }

  /** `fromPlayer`: only crates the player breaks yield loot; enemy fire just destroys their contents. */
  damageTileCell(cell, dmg, hitX, hitZ, fromPlayer = false, hitDir = null) {
    const { engine } = this;
    if (engine.scenarioHost.isIndestructible(cell)) return;
    if (dmg > 0) engine.scenarioHost.onCellDamaged(cell, fromPlayer);
    // The concrete under a live turret is its barbette; only the turret itself takes damage.
    if (cell.defenseTurret?.alive) return;
    const dirX = hitDir?.vx || 0;
    const dirZ = hitDir?.vz || 0;
    const isLight = Boolean(hitDir?.light);
    const hasHeavyFlag = hitDir?.heavy != null;
    const heavyFrom = (fallback) => (hasHeavyFlag ? Boolean(hitDir.heavy) : fallback);
    // A burnt rolling-stock hulk is permanent cover: hits only spark off it.
    if (cell.railWreck) {
      sound.playObjectHit({ x: hitX, z: hitZ });
      engine.fx.armorHit(hitX, 0.85, hitZ, { scale: 0.8, colorHex: 0x78716c, dirX, dirZ });
      return;
    }
    if (cell.type === TileType.BOXES) {
      if (cell.hp <= 0 || dmg <= 0) return;
      cell.hp = Math.max(0, cell.hp - 1);
      engine.modelFactory.updateBoxesDamage(cell.mesh, cell.hp);
      engine.tileBatcher.markDirty(cell.mesh);
      sound.playObjectHit({ x: hitX, z: hitZ });
      if (cell.hp === 0) {
        engine.destroyTileCell(cell);
      } else if (engine.fx?.woodHit) {
        engine.fx.woodHit(hitX, 0.65, hitZ, { heavy: heavyFrom(false), light: isLight, dirX, dirZ });
      } else {
        engine.fx.blockDestroyed(hitX, hitZ, 'boxes');
      }
      engine.emitHudUpdate();
      return;
    }
    cell.hp -= dmg;
    if (cell.pairPartner) {
      cell.pairPartner.hp = cell.hp;
    }

    if (cell.type === TileType.HOUSE_1 || cell.type === TileType.HOUSE_2) {
      sound.playBrickHit({ x: hitX, z: hitZ });
      engine.fx.masonryHit(hitX, 0.78, hitZ, {
        concrete: cell.type === TileType.HOUSE_2,
        heavy: heavyFrom(dmg >= 5),
        light: isLight,
        dirX,
        dirZ,
      });
      if (cell.mesh) {
        engine.modelFactory.updateBuildingBlockDamage(
          cell.mesh,
          cell.hp,
          cell.maxHp || (cell.type === TileType.HOUSE_2 ? 70 : 25)
        );
      }
      if (cell.type === TileType.HOUSE_1) this.refreshRoofCaps(cell);
    } else if (cell.type === TileType.CONCRETE) {
      sound.playBrickHit({ x: hitX, z: hitZ });
      engine.fx.masonryHit(hitX, 0.78, hitZ, {
        concrete: true,
        heavy: heavyFrom(dmg >= 4),
        light: isLight,
        dirX,
        dirZ,
      });
      if (cell.mesh) {
        engine.modelFactory.updateConcreteBlockDamage(
          cell.mesh,
          cell.hp,
          cell.maxHp || 16,
          this.hitOffset(cell, hitX, hitZ)
        );
      }
    } else if (cell.type === TileType.WATER_TOWER) {
      sound.playObjectHit({ x: hitX, z: hitZ });
      if (engine.fx?.waterTowerHit) {
        engine.fx.waterTowerHit(hitX, 0.85, hitZ, { dirX, dirZ });
      } else {
        engine.fx.armorHit(hitX, 0.85, hitZ, { scale: 0.9, colorHex: 0x38bdf8, dirX, dirZ });
      }
    } else if (cell.type === TileType.CONTAINER || cell.type === TileType.RAIL_CAR || cell.type === TileType.LOCOMOTIVE) {
      sound.playObjectHit({ x: hitX, z: hitZ });
      const metalColor =
        cell.type === TileType.CONTAINER ? 0xf59e0b : cell.type === TileType.RAIL_CAR ? 0xf97316 : 0x38bdf8;
      if (engine.fx?.metalHit) {
        engine.fx.metalHit(hitX, 0.8, hitZ, {
          colorHex: metalColor,
          heavy: heavyFrom(dmg >= 2),
          light: isLight,
          dirX,
          dirZ,
        });
      } else {
        engine.fx.armorHit(hitX, 0.85, hitZ, { scale: 0.95, colorHex: metalColor, dirX, dirZ });
      }
    } else {
      const masonry = cell.type === TileType.BRICK || cell.type === TileType.LANDMARK;
      if (masonry) sound.playBrickHit({ x: hitX, z: hitZ });
      else sound.playObjectHit({ x: hitX, z: hitZ });
      engine.fx.masonryHit(hitX, 0.7, hitZ, {
        concrete: false,
        heavy: heavyFrom(dmg >= 2),
        light: isLight,
        dirX,
        dirZ,
      });
    }

    if (cell.type === TileType.BRICK) {
      engine.modelFactory.updateBrickBlockDamage(cell.mesh, cell.hp, this.hitOffset(cell, hitX, hitZ));
    } else if (cell.type === TileType.CONTAINER) {
      engine.modelFactory.updateContainerDamage?.(cell.mesh, cell.hp, cell.maxHp || 2);
    } else if (cell.type === TileType.RAIL_CAR) {
      engine.modelFactory.updateRailCarDamage?.(cell.mesh, cell.hp, cell.maxHp || 10);
    } else if (cell.type === TileType.LOCOMOTIVE) {
      engine.modelFactory.updateLocomotiveDamage?.(cell.mesh, cell.hp, cell.maxHp || 16);
    }
    engine.tileBatcher.markDirty(cell.mesh);

    if (cell.hp <= 0) {
      engine.destroyTileCell(cell);
    }
  }

  /**
   * Closes the hipped roofs around `cell` with broken gables where a neighbouring cell of the
   * same house has lost its roof (heavy damage or destroyed), so no roof ends in a hollow cut.
   */
  refreshRoofCaps(cell) {
    const { engine } = this;
    const hasRoof = (row, col) => {
      const other = engine.grid[row]?.[col];
      const info = other?.mesh?.userData?.building;
      if (!other || other.type !== TileType.HOUSE_1 || !info) return false;
      return buildingDamageState(info.hp, info.maxHp, 'house1') >= HIP_ROOF_MIN_STATE;
    };
    for (const [dr, dc] of [[0, 0], [-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const row = cell.row + dr;
      const col = cell.col + dc;
      const mesh = engine.grid[row]?.[col]?.mesh;
      const roof = mesh?.userData?.building?.roof;
      if (!roof || !hasRoof(row, col)) continue;
      const capSides = roofCapSides(roof.roofMask, (r, c) => hasRoof(row + r, col + c));
      if (capSides === (roof.capSides || 0)) continue;
      roof.capSides = capSides;
      engine.modelFactory.updateBuildingBlockDamage(mesh, mesh.userData.building.hp, mesh.userData.building.maxHp);
      engine.tileBatcher.markDirty(mesh);
    }
  }

  /** Offset of a hit from the centre of `cell`: it tells the tile model which face to breach. */
  hitOffset(cell, hitX, hitZ) {
    const centre = this.engine.gridToWorld(cell.row, cell.col);
    return { dx: hitX - centre.x, dz: hitZ - centre.z };
  }

  destroyTileCell(cell, { _fromPartner = false } = {}) {
    const { engine } = this;
    if (!cell || engine.scenarioHost.isIndestructible(cell) || cell.type === TileType.EMPTY || cell.railWreck) return;
    engine.scenarioHost.onCellDamaged(cell, false);
    if (cell.type === TileType.BARREL) {
      engine.explodeBarrel(cell, true);
      return;
    }
    if (cell.type === TileType.WATER_TOWER) {
      this.ruptureWaterTower(cell);
      return;
    }
    if ((cell.type === TileType.RAIL_CAR || cell.type === TileType.LOCOMOTIVE) && this.wreckRailStockCell(cell)) {
      return;
    }
    const { x, z } = engine.gridToWorld(cell.row, cell.col);

    const factory = engine.modelFactory;
    const prevMesh = cell.mesh;
    const buildingInfo = prevMesh?.userData?.building;
    const partner = cell.pairPartner || null;
    const wasContainer = cell.type === TileType.CONTAINER;
    let lootX = x;
    let lootZ = z;
    if (wasContainer && !_fromPartner && partner) {
      const partnerPos = engine.gridToWorld(partner.row, partner.col);
      lootX = (x + partnerPos.x) * 0.5;
      lootZ = (z + partnerPos.z) * 0.5;
    }
    if (partner) {
      cell.pairPartner = null;
      partner.pairPartner = null;
      if (partner.mesh === cell.mesh) partner.mesh = null;
    }
    if (cell.mesh) {
      engine.mapGroup.remove(cell.mesh);
      cell.mesh = null;
    }

    const wasBoxes = cell.type === TileType.BOXES;
    const wasConcrete = cell.type === TileType.CONCRETE;
    const wasForest = cell.type === TileType.FOREST;
    const wasBrick = cell.type === TileType.BRICK;
    const wasRailCar = cell.type === TileType.RAIL_CAR || cell.type === TileType.LOCOMOTIVE;
    if (wasConcrete) {
      engine.medalTracker?.recordConcreteDestroyed();
    }

    if (buildingInfo || wasConcrete || wasRailCar) {
      // Destroyed buildings and reinforced concrete walls collapse into persistent concrete rubble (passable with severe speed penalty).
      cell.object = TileType.RUBBLE;
      syncCellType(cell);
      cell.hp = 1;
      cell.maxHp = 1;
      if (factory?.createRubbleBlock && engine.mapGroup) {
        const rubble = factory.createRubbleBlock(buildingInfo ? buildingInfo.kind : 'house2');
        rubble.position.set(x, wasRailCar && cell.railBridge ? 0.20 : 0, z);
        rubble.rotation.y = prevMesh?.userData?.breach
          ? prevMesh.rotation.y
          : ((cell.row * 7 + cell.col * 13) % 4) * (Math.PI / 2);
        engine.mapGroup.add(rubble);
        cell.mesh = rubble;
        engine.tileBatcher?.markDirty(rubble);
      }
    } else {
      const rubbleModels = cell.type === TileType.BRICK && factory.useBlenderBricks ? factory.brickModels : null;
      if (rubbleModels?.states.size) {
        const rubble = new THREE.Group();
        rubble.userData.batchTile = true;
        rubbleModels.apply(rubble, 0);
        rubble.position.set(x, 0, z);
        // Debris stays where the wall was breached; an untouched wall gets a varied scatter.
        rubble.rotation.y = prevMesh?.userData?.breach
          ? prevMesh.rotation.y
          : ((cell.row * 7 + cell.col * 13) % 4) * (Math.PI / 2);
        engine.mapGroup.add(rubble);
        engine.brickRubble.push({ mesh: rubble, life: 12 });
        if (engine.brickRubble.length > 32) engine.mapGroup.remove(engine.brickRubble.shift().mesh);
      }
      cell.object = null;
      syncCellType(cell);
      cell.hp = 0;
    }
    engine.blocksDestroyed++;
    if (buildingInfo?.kind === 'house1') this.refreshRoofCaps(cell);
    if (buildingInfo || wasConcrete || wasBrick) sound.playBuildingCollapse({ x, z });

    engine.fx.blockDestroyed(
      x,
      z,
      wasBoxes ? 'boxes' : wasContainer ? 'container' : wasConcrete ? 'concrete' : wasForest ? 'forest' : 'brick'
    );
    if (wasContainer && !_fromPartner) {
      sound.playObjectHit({ x: lootX, z: lootZ });
      engine.fx.armorHit(lootX, 0.75, lootZ, { scale: 1.15, colorHex: 0xf59e0b });
    }

    if ((wasBoxes || (wasContainer && !_fromPartner)) && engine.boxPowerUpPool && engine.createPowerUpEntity) {
      const type = rollBoxLoot(engine.boxPowerUpPool, Math.random, engine);
      if (type) engine.createPowerUpEntity(type, wasContainer ? lootX : x, wasContainer ? lootZ : z);
    }

    if (partner && partner.type !== TileType.EMPTY) {
      this.destroyTileCell(partner, { _fromPartner: true });
    }
  }

  /**
   * Burns a parked wagon or locomotive (and its pair cell) out into a permanent hulk: the cells keep
   * their RAIL_CAR / LOCOMOTIVE object, so they still block tracks, shells and line of sight, and
   * `railWreck` makes them indestructible. Returns false when no wreck model can be built.
   */
  wreckRailStockCell(cell) {
    const { engine } = this;
    const prevMesh = cell.mesh;
    const kind = prevMesh?.userData?.railStockKind ?? (cell.type === TileType.LOCOMOTIVE ? 'locomotive' : 'closed');
    const wreck = engine.modelFactory?.createRailStockWreckBlock?.(kind);
    if (!wreck || !engine.mapGroup) return false;
    const partner = cell.pairPartner || null;
    const { x, z } = engine.gridToWorld(cell.row, cell.col);
    if (prevMesh) {
      wreck.position.copy(prevMesh.position);
      wreck.rotation.copy(prevMesh.rotation);
      wreck.scale.copy(prevMesh.scale);
      engine.mapGroup.remove(prevMesh);
    } else {
      wreck.position.set(x, cell.railBridge ? 0.2 : 0, z);
    }
    engine.mapGroup.add(wreck);
    engine.tileBatcher?.markDirty(wreck);
    for (const c of partner ? [cell, partner] : [cell]) {
      c.railWreck = true;
      c.mesh = wreck;
      c.hp = 1;
      c.maxHp = 1;
    }
    engine.blocksDestroyed++;
    engine.fx?.explosion?.(wreck.position.x, 0.9, wreck.position.z, { scale: 1.6, tint: 0xff7a2a });
    sound.playExplosion?.(1.4, { x: wreck.position.x, z: wreck.position.z });
    engine.screenShake = Math.max(engine.screenShake || 0, 0.35);
    return true;
  }

  updateBrickRubble(dt) {
    const { engine } = this;
    for (let i = engine.brickRubble.length - 1; i >= 0; i--) {
      const item = engine.brickRubble[i];
      item.life -= dt;
      if (item.life <= 0) {
        engine.mapGroup.remove(item.mesh);
        const last = engine.brickRubble.length - 1;
        if (i !== last) engine.brickRubble[i] = engine.brickRubble[last];
        engine.brickRubble.pop();
      }
    }
  }

  explodeBarrel(cell, fromPlayer = true) {
    const { engine } = this;
    if (!cell || cell.type !== TileType.BARREL || cell._exploding) return;
    cell._exploding = true;
    const { x, z } = engine.gridToWorld(cell.row, cell.col);

    if (cell.mesh) {
      engine.mapGroup.remove(cell.mesh);
      cell.mesh = null;
    }
    setCellObject(cell, null);
    cell.hp = 0;
    engine.blocksDestroyed++;
    this.convertCellToCrater(cell);
    if (cell.surface === TileType.OIL_SLICK && !cell.isBurning) {
      this.igniteOilSlick(cell);
    }

    sound.playEnvironmentalExplosion({ x, z });
    engine.screenShake = Math.max(engine.screenShake, 0.75);

    engine.fx.explosion(x, 0.45, z, { scale: 2.15, boss: false, tint: 0xff3b14 });
    engine.fx.shockwave(x, 0.1, z, 0.4, 6.4, 0xff5500, 0.5);
    engine.fx.scorch(x, z, 3.2);
    engine.fx.sparks(x, 0.5, z, 0xffa040, 28, { speed: 2.8, up: 1.6 });

    const blastRadius = 3.8 * TILE_SIZE;
    const pointBlankRadius = 1.2 * TILE_SIZE;
    const maxDamage = 41;
    const barrelFalloff = (d) => 1 - 0.6 * Math.max(0, (d - pointBlankRadius) / Math.max(0.1, blastRadius - pointBlankRadius));
    blastRepairStations(engine, x, z, blastRadius, (d) => Math.round(maxDamage * barrelFalloff(d)));

    const targets = [...engine.enemies];
    for (let i = targets.length - 1; i >= 0; i--) {
      const enemy = targets[i];
      if (!enemy || enemy.hp <= 0) continue;
      const dist = Math.hypot(enemy.x - x, enemy.z - z);
      if (dist <= blastRadius) {
        const falloff = barrelFalloff(dist);
        const dmg = Math.round(maxDamage * falloff);
        engine.damageEnemy(enemy, dmg, x, z);
        engine.fx.armorHit(enemy.x, 0.5, enemy.z, { scale: 1.3, colorHex: 0xff4500 });
      }
    }

    if (engine.playerHp > DURABILITY.ZERO_HP) {
      const pDist = Math.hypot(engine.playerX - x, engine.playerZ - z);
      if (pDist <= blastRadius) {
        const falloff = barrelFalloff(pDist);
        const sideArmor = engine.explosions?.blastSideArmor?.(
          engine.playerStats || {},
          engine.playerX,
          engine.playerZ,
          engine.playerHullAngle || 0,
          x,
          z
        ) ?? engine.playerStats?.armor ?? 0;
        const dmg = computeEffectiveDamage(maxDamage * falloff, 0, sideArmor);
        const trackDmg = Math.round(75 * falloff);
        applySubsystemDamage(engine.subsystems, 'leftTrack', trackDmg);
        applySubsystemDamage(engine.subsystems, 'rightTrack', trackDmg);
        // Barrel blasts bypass APS directly and strike the hull/chassis.
        engine.damagePlayer(dmg, { zone: 'hull', aspect: 'left' });
        engine.emitHudUpdate?.();
        engine.fx.armorHit(engine.playerX, 0.5, engine.playerZ, { scale: 1.4, colorHex: 0xff2200 });
      }
    }

    const row = cell.row;
    const col = cell.col;
    const chainBarrels = [];
    const damagedPairs = new Set();

    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const neighbor = engine.grid[row + dr]?.[col + dc];
        if (!neighbor || neighbor.type === TileType.EMPTY) continue;
        const nPos = engine.gridToWorld(neighbor.row, neighbor.col);

        if (neighbor.type === TileType.BOXES) {
          engine.damageTileCell(neighbor, 1, nPos.x, nPos.z, fromPlayer);
        } else if (neighbor.type === TileType.BRICK) {
          engine.destroyTileCell(neighbor);
        } else if (neighbor.type === TileType.CONCRETE) {
          const hit = breachPointToward(nPos.x, nPos.z, x, z);
          engine.damageTileCell(neighbor, 6, hit.x, hit.z);
        } else if (neighbor.type === TileType.HOUSE_1 || neighbor.type === TileType.HOUSE_2) {
          const hit = breachPointToward(nPos.x, nPos.z, x, z);
          engine.damageTileCell(neighbor, neighbor.type === TileType.HOUSE_1 ? 10 : 14, hit.x, hit.z, fromPlayer);
        } else if (neighbor.type === TileType.FOREST) {
          engine.destroyTileCell(neighbor);
        } else if (neighbor.type === TileType.BARREL && !neighbor._exploding) {
          chainBarrels.push(neighbor);
        } else if (neighbor.type === TileType.WATER_TOWER) {
          engine.damageTileCell(neighbor, 2, nPos.x, nPos.z, fromPlayer);
        } else if (neighbor.type === TileType.CONTAINER || neighbor.type === TileType.RAIL_CAR || neighbor.type === TileType.LOCOMOTIVE) {
          if (!damagedPairs.has(neighbor)) {
            damagedPairs.add(neighbor);
            if (neighbor.pairPartner) damagedPairs.add(neighbor.pairPartner);
            engine.damageTileCell(neighbor, 4, nPos.x, nPos.z, fromPlayer);
          }
        }
        if ((neighbor.surface === TileType.OIL_SLICK || neighbor.type === TileType.OIL_SLICK) && !neighbor.isBurning) {
          this.igniteOilSlick(neighbor);
        }
      }
    }

    if (chainBarrels.length > 0) {
      engine.pendingBarrelExplosions ||= [];
      chainBarrels.forEach((b, idx) => {
        engine.pendingBarrelExplosions.push({ cell: b, fromPlayer, remaining: 0.075 * (idx + 1) });
      });
    }
    this.crushPropsNear(x, z, blastRadius);
    if (engine.trainController) {
      for (const train of engine.trainController.trains || []) {
        if (train.offscreen || train.destroyed) continue;
        for (const unit of train.units) {
          if (!unit.alive) continue;
          if (Math.hypot(unit.x - x, unit.z - z) <= blastRadius + unit.hitRadius) {
            engine.trainController.damageUnit(train, unit, 4, unit.x, unit.z, 0, {
              fromPlayer: Boolean(fromPlayer),
            });
          }
        }
      }
    }
  }

  updateBarrelExplosions(dt) {
    const { engine } = this;
    if (engine.isDisposed || engine.isGaragePaused || engine.isAdPaused || engine.status !== GameStatus.PLAYING) return;
    this.updateCarWreckFlights(dt);
    const pending = engine.pendingBarrelExplosions || [];
    engine.enemySpawner.clearPendingTimeouts();
    engine.pendingBarrelExplosions = [];
    for (const event of pending) {
      const { cell } = event;
      if (engine.grid[cell.row]?.[cell.col] !== cell || cell.type !== TileType.BARREL) continue;
      event.remaining -= dt;
      if (event.remaining > 0 || engine.status !== GameStatus.PLAYING) {
        engine.pendingBarrelExplosions.push(event);
      } else {
        engine.explodeBarrel(cell, event.fromPlayer);
      }
    }
  }

  /** Converts passable dry ground into a dynamic blast crater decoration (preserving underlying surface). */
  convertCellToCrater(cell) {
    const { engine } = this;
    if (!cell) return;
    syncCellType(cell);
    if (cell.object != null || !canPlaceOnSurface(TileType.CRATER, cell.surface)) {
      return;
    }
    // The ruined HQ landmark stays on its (now passable) cells until the base is rebuilt.
    if (cell.mesh && cell.mesh === engine.baseLandmarkMesh) {
      return;
    }
    // The crater decal sits on top of the surface patch (road, grass, sand), which stays in place.
    if (cell.mesh && cell.mesh !== cell.surfaceMesh) {
      engine.mapGroup?.remove(cell.mesh);
    }
    cell.mesh = null;
    cell.object = TileType.CRATER;
    syncCellType(cell);
    cell.hp = 0;
    cell.isBurning = false;
    if (engine.modelFactory?.createCraterBlock && engine.mapGroup) {
      const pos = engine.gridToWorld(cell.row, cell.col);
      const craterMesh = engine.modelFactory.createCraterBlock(pos.x, pos.z);
      engine.mapGroup.add(craterMesh);
      cell.mesh = craterMesh;
    }
  }

  /** Converts passable ground into deep swamp/mud (respecting facility surface lock). */
  convertCellToSwamp(cell, { allowWater = false } = {}) {
    const { engine } = this;
    if (!cell) return;
    syncCellType(cell);
    if (!FLOODABLE_SURFACES.has(cell.surface) && !(allowWater && cell.surface === TileType.DEEP_WATER)) {
      return;
    }
    if (cell.object != null && cell.object !== TileType.CRATER) {
      return;
    }
    this.extinguishOilCell(cell);
    if (cell.shallowWaterMesh) {
      engine.mapGroup?.remove(cell.shallowWaterMesh);
      cell.shallowWaterMesh = null;
    }
    cell.shallowWater = false;
    if (cell.object === TileType.CRATER && cell.mesh) {
      engine.mapGroup?.remove(cell.mesh);
      cell.mesh = null;
      cell.object = null;
    }
    if (cell.surfaceMesh) {
      engine.mapGroup?.remove(cell.surfaceMesh);
      cell.surfaceMesh = null;
    } else if (cell.mesh) {
      engine.mapGroup?.remove(cell.mesh);
      cell.mesh = null;
    }
    cell.surface = TileType.SWAMP;
    syncCellType(cell);
    cell.hp = 0;
    engine.setGroundSplatCell?.(cell.row, cell.col, TileType.SWAMP);
  }

  /** Applies a visual SHALLOW_WATER overlay on top of a cell without overwriting its surface. */
  applyShallowWaterOverlay(cell) {
    const { engine } = this;
    if (!cell) return;
    if (cell.type === TileType.OIL_SLICK && cell.isBurning) {
      this.extinguishOilCell(cell);
    }
    if (cell.type === TileType.FOREST && cell.isBurning) {
      cell.isBurning = false;
      if (engine.burningForests?.length) {
        const fIdx = engine.burningForests.findIndex((bf) => bf.cell === cell);
        if (fIdx >= 0) engine.burningForests.splice(fIdx, 1);
      }
    }
    if (cell.shallowWater) return;
    cell.shallowWater = true;
    if (engine.modelFactory?.createShallowWaterOverlay && engine.mapGroup) {
      const pos = engine.gridToWorld(cell.row, cell.col);
      const mesh = engine.modelFactory.createShallowWaterOverlay(pos.x, pos.z);
      engine.mapGroup.add(mesh);
      cell.shallowWaterMesh = mesh;
    }
  }

  /** Converts porous ground into MUD surface when flooded by a water tower. */
  convertCellToMud(cell) {
    const { engine } = this;
    if (!cell) return;
    this.extinguishOilCell(cell);
    if (cell.shallowWaterMesh) {
      engine.mapGroup?.remove(cell.shallowWaterMesh);
      cell.shallowWaterMesh = null;
    }
    cell.shallowWater = false;
    if (cell.object === TileType.CRATER && cell.mesh) {
      engine.mapGroup?.remove(cell.mesh);
      cell.mesh = null;
      cell.object = null;
    }
    if (cell.surfaceMesh) {
      engine.mapGroup?.remove(cell.surfaceMesh);
      cell.surfaceMesh = null;
    } else if (cell.mesh) {
      engine.mapGroup?.remove(cell.mesh);
      cell.mesh = null;
    }
    cell.surface = TileType.MUD;
    syncCellType(cell);
    cell.hp = 0;
    engine.setGroundSplatCell?.(cell.row, cell.col, TileType.MUD);
  }

  /** Routes a water-tower spill to SHALLOW_WATER overlay (hard surfaces/roads) or MUD (porous soil). */
  floodCellFromWaterTower(cell) {
    const { engine } = this;
    if (!cell) return;
    syncCellType(cell);
    if (cell.object != null && cell.object !== TileType.CRATER) return;
    if (
      HARD_FLOOD_SURFACES.has(cell.surface) ||
      (cell.surface === TileType.EMPTY && isHardDecorationCell(SECTORS[engine.currentSectorIndex], cell.row, cell.col))
    ) {
      this.applyShallowWaterOverlay(cell);
    } else if (POROUS_FLOOD_SURFACES.has(cell.surface)) {
      this.convertCellToMud(cell);
    }
  }

  /** Melts an ICE cell into GROUND covered by a SHALLOW_WATER overlay. */
  meltIceCell(cell) {
    const { engine } = this;
    if (!cell) return;
    if (cell.surfaceMesh) {
      engine.mapGroup?.remove(cell.surfaceMesh);
      cell.surfaceMesh = null;
    } else if (cell.mesh) {
      engine.mapGroup?.remove(cell.mesh);
      cell.mesh = null;
    }
    cell.surface = TileType.GROUND;
    syncCellType(cell);
    cell.hp = 0;
    engine.setGroundSplatCell?.(cell.row, cell.col, TileType.EMPTY);
    this.applyShallowWaterOverlay(cell);
  }

  /** Rebuilds the continuous water / ice surface meshes after thermobaric phase changes. */
  rebuildWaterAndIceSurfaces(rebuildWater, rebuildIce) {
    const { engine } = this;
    if (!engine.mapGroup || !engine.modelFactory) return;
    if (rebuildWater) {
      const waterGrid = engine.grid.map((row) =>
        row.map((cell) => (cell.type === TileType.BRIDGE ? TileType.DEEP_WATER : cell.type))
      );
      if (engine.waterSurfaceMesh) {
        engine.mapGroup.remove(engine.waterSurfaceMesh);
        disposeOwned(engine.waterSurfaceMesh);
      }
      engine.waterSurfaceMesh = engine.modelFactory.createWaterBlock(waterGrid, TileType.DEEP_WATER);
      engine.mapGroup.add(engine.waterSurfaceMesh);
    }
    if (rebuildIce) {
      const iceGrid = engine.grid.map((row) => row.map((cell) => cell.type));
      if (engine.iceSurfaceMesh) {
        engine.mapGroup.remove(engine.iceSurfaceMesh);
        disposeOwned(engine.iceSurfaceMesh);
      }
      engine.iceSurfaceMesh = engine.modelFactory.createIceBlock(iceGrid, TileType.ICE);
      engine.mapGroup.add(engine.iceSurfaceMesh);
    }
  }

  /** Ignites an OIL_SLICK cell so it burns for 7 seconds with fire damage and smoke. */
  igniteOilSlick(cell) {
    const { engine } = this;
    if (!cell || (cell.surface !== TileType.OIL_SLICK && cell.type !== TileType.OIL_SLICK) || cell.isBurning) return;
    cell.isBurning = true;
    cell.burnTimer = 7.0;
    cell.burnElapsed = 0;
    cell.burnFxCooldown = 0;
    cell.houseBurnCooldown = 0.7;
    cell.hasSpreadFire = false;
    engine.burningOilCells ||= [];
    if (!engine.burningOilCells.includes(cell)) {
      engine.burningOilCells.push(cell);
    }
    const pos = engine.gridToWorld(cell.row, cell.col);
    sound.playFlamethrower?.({ x: pos.x, z: pos.z });
    const oilMesh = cell.surfaceMesh || cell.mesh;
    engine.modelFactory?.updateOilSlickBurn?.(oilMesh, true, 1.0, 0);
    engine.fx?.explosion?.(pos.x, 0.25, pos.z, { scale: 0.9, boss: false, tint: 0xff5a00 });
    engine.fx?.shockwave?.(pos.x, 0.08, pos.z, 0.22, 2.3, 0xff6a00, 0.3, 0.72);
    engine.fx?.oilFire?.(pos.x, pos.z, 1.1);
  }

  /** Ignites any OIL_SLICK cells within `radius` world units of (x, z). */
  igniteOilAt(x, z, radius = TILE_SIZE * 0.9) {
    const { engine } = this;
    if (!engine.grid?.length) return;
    const searchSpan = radius + 0.5;
    let minRow = 0;
    let maxRow = engine.grid.length - 1;
    let minCol = 0;
    let maxColBound = Infinity;
    if (typeof engine.worldToGrid === 'function') {
      const minG = engine.worldToGrid(x - searchSpan, z - searchSpan);
      const maxG = engine.worldToGrid(x + searchSpan, z + searchSpan);
      minRow = Math.max(0, minG.row - 1);
      maxRow = Math.min(engine.grid.length - 1, maxG.row + 1);
      minCol = Math.max(0, minG.col - 1);
      maxColBound = maxG.col + 1;
    }
    for (let r = minRow; r <= maxRow; r++) {
      const row = engine.grid[r];
      if (!row) continue;
      const maxCol = Math.min(row.length - 1, maxColBound);
      for (let c = minCol; c <= maxCol; c++) {
        const cell = row[c];
        if (!cell || (cell.surface !== TileType.OIL_SLICK && cell.type !== TileType.OIL_SLICK) || cell.isBurning) continue;
        const pos = engine.gridToWorld(r, c);
        if (Math.hypot(pos.x - x, pos.z - z) <= searchSpan) {
          this.igniteOilSlick(cell);
        }
      }
    }
  }

  extinguishOilCell(cell) {
    const { engine } = this;
    if (!cell?.isBurning) return;
    cell.isBurning = false;
    cell.burnTimer = 0;
    engine.modelFactory?.updateOilSlickBurn?.(cell.surfaceMesh || cell.mesh, false, 0, 0);
    if (engine.burningOilCells?.length) {
      const idx = engine.burningOilCells.indexOf(cell);
      if (idx >= 0) engine.burningOilCells.splice(idx, 1);
    }
  }

  /** Updates burning oil slick cells: fire/smoke VFX, periodic fire damage, and burnout. */
  updateBurningOil(dt) {
    const { engine } = this;
    if (
      engine.isDisposed ||
      engine.isGaragePaused ||
      engine.isAdPaused ||
      engine.status !== GameStatus.PLAYING ||
      !engine.burningOilCells?.length
    ) {
      return;
    }

    for (let i = engine.burningOilCells.length - 1; i >= 0; i--) {
      const cell = engine.burningOilCells[i];
      if (!cell || (cell.surface !== TileType.OIL_SLICK && cell.type !== TileType.OIL_SLICK) || !cell.isBurning) {
        engine.burningOilCells.splice(i, 1);
        continue;
      }

      cell.burnTimer -= dt;
      cell.burnElapsed = (cell.burnElapsed || 0) + dt;
      cell.burnFxCooldown = (cell.burnFxCooldown || 0) - dt;
      const pos = engine.gridToWorld(cell.row, cell.col);
      const intensity = Math.min(1.05, Math.max(0.28, cell.burnTimer / 1.8));
      const oilMesh = cell.surfaceMesh || cell.mesh;

      engine.modelFactory?.updateOilSlickBurn?.(oilMesh, true, intensity, cell.burnElapsed);

      // Chain-ignite contiguous adjacent oil slick and forest cells after a brief flashover delay
      if (!cell.hasSpreadFire && cell.burnElapsed >= 0.32) {
        cell.hasSpreadFire = true;
        const neighbors = [
          engine.grid?.[cell.row - 1]?.[cell.col],
          engine.grid?.[cell.row + 1]?.[cell.col],
          engine.grid?.[cell.row]?.[cell.col - 1],
          engine.grid?.[cell.row]?.[cell.col + 1],
        ];
        for (const nb of neighbors) {
          if (!nb) continue;
          if ((nb.surface === TileType.OIL_SLICK || nb.type === TileType.OIL_SLICK) && !nb.isBurning) {
            this.igniteOilSlick(nb);
          } else if (nb.type === TileType.FOREST && !nb.isBurning) {
            const nbPos = engine.gridToWorld(nb.row, nb.col);
            engine.forestFire?.startBurning?.(nb, nbPos.x, nbPos.z);
          }
        }
      }

      // Periodically damage adjacent HOUSE_1 / HOUSE_2 cells caught in the oil fire
      cell.houseBurnCooldown = (cell.houseBurnCooldown ?? 0.7) - dt;
      if (cell.houseBurnCooldown <= 0) {
        cell.houseBurnCooldown += 1.0;
        const neighbors = [
          engine.grid?.[cell.row - 1]?.[cell.col],
          engine.grid?.[cell.row + 1]?.[cell.col],
          engine.grid?.[cell.row]?.[cell.col - 1],
          engine.grid?.[cell.row]?.[cell.col + 1],
        ];
        for (const nb of neighbors) {
          if (!nb || (nb.type !== TileType.HOUSE_1 && nb.type !== TileType.HOUSE_2) || nb.hp <= 0) {
            continue;
          }
          const nbPos = engine.gridToWorld(nb.row, nb.col);
          engine.damageTileCell?.(nb, 4, nbPos.x, nbPos.z, false);
        }
      }

      if (cell.burnFxCooldown <= 0) {
        cell.burnFxCooldown = 0.038;
        if (engine.fx?.oilFire) {
          engine.fx.oilFire(pos.x, pos.z, intensity);
        } else {
          engine.fx?.sparks?.(pos.x, 0.2, pos.z, 0xff5500, 4, { speed: 1.5, up: 1.8 });
        }
      }

      const halfCell = TILE_SIZE * 0.52;
      if (
        engine.playerHp > DURABILITY.ZERO_HP &&
        Math.abs(engine.playerX - pos.x) <= halfCell &&
        Math.abs(engine.playerZ - pos.z) <= halfCell
      ) {
        engine.damagePlayer(4.0 * dt, null, 'fire');
        if (Math.random() < 0.28) {
          engine.fx?.sparks?.(engine.playerX, 0.55, engine.playerZ, 0xff6a00, 3, { speed: 1.7, up: 1.8 });
        }
      }

      const targets = [...engine.enemies];
      for (let ei = targets.length - 1; ei >= 0; ei--) {
        const enemy = targets[ei];
        if (!enemy || enemy.hp <= 0) continue;
        if (Math.abs(enemy.x - pos.x) <= halfCell && Math.abs(enemy.z - pos.z) <= halfCell) {
          engine.damageEnemy(enemy, 4.0 * dt);
          if (Math.random() < 0.24) {
            engine.fx?.sparks?.(enemy.x, 0.55, enemy.z, 0xff6a00, 2, { speed: 1.6, up: 1.7 });
          }
        }
      }

      if (cell.burnTimer <= 0) {
        cell.isBurning = false;
        engine.burningOilCells.splice(i, 1);
        const oilMesh = cell.surfaceMesh || cell.mesh;
        if (oilMesh) {
          engine.modelFactory?.updateOilSlickBurn?.(oilMesh, false, 0, 0);
          engine.mapGroup?.remove(oilMesh);
          if (cell.surfaceMesh === oilMesh) cell.surfaceMesh = null;
          if (cell.mesh === oilMesh) cell.mesh = null;
        }
        cell.surface = TileType.EMPTY;
        syncCellType(cell);
        engine.fx?.scorch?.(pos.x, pos.z, 2.1);
        if (cell.object === TileType.BARREL && !cell._exploding) {
          this.explodeBarrel(cell);
        }
      }
    }
  }

  /** Destroys a WATER_TOWER, flooding nearby cells into swamp and extinguishing nearby fires. */
  ruptureWaterTower(cell) {
    const { engine } = this;
    if (!cell || cell.type !== TileType.WATER_TOWER) return;
    const { x, z } = engine.gridToWorld(cell.row, cell.col);

    if (cell.mesh) {
      engine.mapGroup?.remove(cell.mesh);
      cell.mesh = null;
    }
    cell.object = cell.railBridge ? TileType.RAIL_BRIDGE : null;
    syncCellType(cell);
    cell.hp = 0;
    engine.blocksDestroyed++;

    sound.playExplosion(1.1, { x, z });
    engine.screenShake = Math.max(engine.screenShake, 0.45);
    engine.fx?.shockwave?.(x, 0.15, z, 0.4, 5.4, 0x0ea5e9, 0.45);
    engine.fx?.sparks?.(x, 0.9, z, 0x38bdf8, 34, { speed: 3.2, up: 2.2 });

    this.floodCellFromWaterTower(cell);

    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        const neighbor = engine.grid[cell.row + dr]?.[cell.col + dc];
        if (!neighbor) continue;
        const distCells = Math.hypot(dr, dc);

        if (distCells <= 2.5) {
          if (neighbor.type === TileType.FOREST && neighbor.isBurning) {
            neighbor.isBurning = false;
            if (engine.burningForests?.length) {
              const fIdx = engine.burningForests.findIndex((bf) => bf.cell === neighbor);
              if (fIdx >= 0) engine.burningForests.splice(fIdx, 1);
            }
          }
          if (neighbor.type === TileType.OIL_SLICK && neighbor.isBurning) {
            this.extinguishOilCell(neighbor);
          }
        }

        if (distCells <= 1.5) {
          this.floodCellFromWaterTower(neighbor);
        }
      }
    }

    if (engine.tileBatcher) {
      engine.tileBatcher.sync();
    }
  }

  /** True when grid cell `(row, col)` is free to hold a car wreck (no object, water, turret, or tank). */
  isCellFreeForWreck(row, col, excludeProp = null) {
    const { engine } = this;
    if (row < 0 || row >= GRID_SIZE || col < 0 || col >= GRID_SIZE) return false;
    const cell = engine.grid?.[row]?.[col];
    if (!cell || cell.object != null || cell.surface === TileType.DEEP_WATER || cell.type === TileType.DEEP_WATER) {
      return false;
    }
    if (engine.worldToGrid) {
      for (const p of engine.crushableProps || []) {
        if (!p || !p.alive || p === excludeProp) continue;
        if (p.kind !== 'car' && p.kind !== 'car_wreck') continue;
        const pg = p.row != null && p.col != null ? { row: p.row, col: p.col } : engine.worldToGrid(p.x, p.z);
        if (pg.row === row && pg.col === col) return false;
      }
    }
    if (engine.gridToWorld) {
      const pos = engine.gridToWorld(row, col);
      if ((engine.playerHp ?? 0) > DURABILITY.ZERO_HP && Math.hypot(engine.playerX - pos.x, engine.playerZ - pos.z) < 0.9) {
        return false;
      }
      for (const e of engine.enemies || []) {
        if (!e || e.hp <= DURABILITY.ZERO_HP) continue;
        if (Math.hypot(e.x - pos.x, e.z - pos.z) < (e.isBoss ? 1.2 : 0.85)) return false;
      }
    }
    return true;
  }

  /**
   * Finds an adjacent free cell to the side of the ramming tank's travel direction (`rammerAngle`).
   * Returns `{ row, col, x, z }` or `null` if no adjacent side cell is free.
   */
  findSideWreckCell(prop, rammerAngle, rammerX = prop.x, rammerZ = prop.z) {
    const { engine } = this;
    if (!engine.grid || !engine.worldToGrid || !engine.gridToWorld) return null;
    const center = prop.row != null && prop.col != null
      ? { row: prop.row, col: prop.col }
      : engine.worldToGrid(prop.x, prop.z);

    // Tank forward is (sin(angle), cos(angle)); perpendicular right-side unit vector is (cos(angle), -sin(angle)).
    const sideX = Math.cos(rammerAngle);
    const sideZ = -Math.sin(rammerAngle);
    const offsetDot = (prop.x - rammerX) * sideX + (prop.z - rammerZ) * sideZ;
    const preferredSign = offsetDot >= 0 ? 1 : -1;

    const candidates = [];
    for (let dr = -1; dr <= 1; dr++) {
      for (let dc = -1; dc <= 1; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = center.row + dr;
        const nc = center.col + dc;
        if (!this.isCellFreeForWreck(nr, nc, prop)) continue;
        const pos = engine.gridToWorld(nr, nc);
        const dx = pos.x - prop.x;
        const dz = pos.z - prop.z;
        const dist = Math.hypot(dx, dz);
        if (dist < 1e-4) continue;
        const sideDot = (dx * sideX + dz * sideZ) / dist;
        const absSide = Math.abs(sideDot);
        // Must be to the side of the tank's heading (not directly ahead or behind).
        if (absSide < 0.45) continue;
        const sameSide = sideDot * preferredSign >= 0 ? 1 : 0;
        candidates.push({ row: nr, col: nc, x: pos.x, z: pos.z, sameSide, absSide, dist });
      }
    }

    if (!candidates.length) return null;
    candidates.sort((a, b) =>
      b.sameSide - a.sameSide || b.absSide - a.absSide || a.dist - b.dist
    );
    return candidates[0];
  }

  /** Animates car wrecks flying off into an adjacent cell after a tank ram. */
  updateCarWreckFlights(dt) {
    const flights = this.engine.pendingWreckFlights;
    if (!flights?.length) return;
    for (let i = flights.length - 1; i >= 0; i--) {
      const f = flights[i];
      f.elapsed += dt;
      const t = Math.min(1, f.elapsed / f.duration);
      const ease = 1 - (1 - t) * (1 - t);
      const y = Math.sin(t * Math.PI) * f.peakHeight;
      if (f.prop?.mesh) {
        f.prop.mesh.position.set(
          f.startX + (f.endX - f.startX) * ease,
          y,
          f.startZ + (f.endZ - f.startZ) * ease
        );
        f.prop.mesh.rotation.y = f.startRotY + f.spinY * ease;
        f.prop.mesh.rotation.z = Math.sin(t * Math.PI) * f.rollZ;
      }
      if (t >= 1) {
        if (f.prop) f.prop._flying = false;
        if (f.prop?.mesh) {
          f.prop.mesh.position.set(f.endX, 0, f.endZ);
          f.prop.mesh.rotation.z = 0;
        }
        this.engine.fx?.masonryHit?.(f.endX, 0.2, f.endZ, { concrete: false, heavy: false });
        flights.splice(i, 1);
      }
    }
  }

  /**
   * Detonates a civilian vehicle (`car` prop), dealing blast damage equal to half of SCOUT's HP.
   * When rammed by a tank (`rammerAngle != null`), the burnt `car_wreck` flies off onto an adjacent
   * free cell to the side of the tank's path — or does not appear if no free side cell exists.
   */
  explodeCarProp(prop, { fromPlayer = false, rammerAngle = null, rammerX = null, rammerZ = null } = {}) {
    const { engine } = this;
    if (!prop || !prop.alive || prop.kind !== 'car' || prop._exploding) return false;
    prop._exploding = true;
    const { x, z } = prop;

    if (prop.mesh) {
      disposeOwned(prop.mesh);
      engine.mapGroup?.remove(prop.mesh);
      prop.mesh = null;
    }

    let wreckTarget = null;
    if (rammerAngle != null) {
      wreckTarget = this.findSideWreckCell(
        prop,
        rammerAngle,
        rammerX ?? x,
        rammerZ ?? z
      );
    } else if (!engine.grid?.length || !engine.worldToGrid) {
      wreckTarget = { row: prop.row ?? 0, col: prop.col ?? 0, x, z };
    } else {
      const center = prop.row != null && prop.col != null
        ? { row: prop.row, col: prop.col }
        : engine.worldToGrid(x, z);
      if (this.isCellFreeForWreck(center.row, center.col, prop)) {
        wreckTarget = { row: center.row, col: center.col, x, z };
      }
    }

    if (wreckTarget) {
      prop.kind = 'car_wreck';
      prop.alive = true;
      prop._exploding = false;
      prop.row = wreckTarget.row;
      prop.col = wreckTarget.col;
      prop.x = wreckTarget.x;
      prop.z = wreckTarget.z;
      const baseRotY = ((prop.rotation || 0) * Math.PI) / 180;
      const spinY = rammerAngle != null ? (((prop.seed ?? 0) % 2 === 0 ? 1 : -1) * 0.65) : 0;
      const endRotY = baseRotY + spinY;
      prop.rotation = (endRotY * 180) / Math.PI;
      if (engine.modelFactory?.createCrushableProp) {
        const wreckMesh = engine.modelFactory.createCrushableProp(
          'car_wreck',
          prop.theme || 'urban',
          prop.seed ?? 0
        );
        wreckMesh.position.set(wreckTarget.x, 0, wreckTarget.z);
        wreckMesh.rotation.y = endRotY;
        engine.mapGroup?.add(wreckMesh);
        prop.mesh = wreckMesh;
        if (rammerAngle != null && (wreckTarget.x !== x || wreckTarget.z !== z)) {
          wreckMesh.position.set(x, 0, z);
          wreckMesh.rotation.y = baseRotY;
          prop._flying = true;
          engine.pendingWreckFlights ||= [];
          engine.pendingWreckFlights.push({
            prop,
            startX: x,
            startZ: z,
            endX: wreckTarget.x,
            endZ: wreckTarget.z,
            startRotY: baseRotY,
            spinY,
            rollZ: ((prop.seed ?? 0) % 2 === 0 ? 1 : -1) * 0.35,
            peakHeight: 0.75,
            elapsed: 0,
            duration: 0.28,
          });
        }
      }
    } else {
      prop.alive = false;
      prop._exploding = false;
      const idx = engine.crushableProps?.indexOf(prop) ?? -1;
      if (idx !== -1) engine.crushableProps.splice(idx, 1);
    }

    sound.playEnvironmentalExplosion({ x, z });
    engine.screenShake = Math.max(engine.screenShake || 0, 0.45);
    engine.fx?.explosion?.(x, 0.4, z, { scale: 1.35, boss: false, tint: 0xff4514 });
    engine.fx?.shockwave?.(x, 0.1, z, 0.3, 3.0, 0xff5500, 0.38);
    engine.fx?.scorch?.(x, z, 1.8);
    engine.fx?.sparks?.(x, 0.45, z, 0xffa040, 18, { speed: 2.2, up: 1.3 });

    const blastRadius = CIVILIAN_CAR_EXPLOSION.BLAST_RADIUS_CELLS * TILE_SIZE;
    const coreRadius = blastRadius * 0.5;
    const baseDamage = CIVILIAN_CAR_EXPLOSION.DAMAGE;

    const blastFalloff = (dist) =>
      dist <= coreRadius
        ? 1.0
        : Math.max(0.5, 1.0 - 0.5 * ((dist - coreRadius) / Math.max(0.01, blastRadius - coreRadius)));
    blastRepairStations(engine, x, z, blastRadius, (d) => baseDamage * blastFalloff(d));

    const enemies = [...(engine.enemies || [])];
    for (let i = enemies.length - 1; i >= 0; i--) {
      const enemy = enemies[i];
      if (!enemy || enemy.hp <= DURABILITY.ZERO_HP) continue;
      const dist = Math.hypot(enemy.x - x, enemy.z - z);
      const hitRadius = enemy.hitRadius ?? (enemy.isBoss ? 1.12 : 0.72);
      if (dist <= blastRadius + hitRadius) {
        const falloff = blastFalloff(Math.max(0, dist - hitRadius * 0.5));
        const sideArmor =
          engine.explosions?.blastSideArmor?.(enemy.stats || {}, enemy.x, enemy.z, enemy.hullAngle || 0, x, z) ??
          enemy.stats?.armor ??
          0;
        const eff = computeEffectiveDamage(baseDamage * falloff, 0, sideArmor);
        const aspect = determineHitAspect(
          { x: enemy.x, z: enemy.z, hullYaw: enemy.hullAngle || 0 },
          { x, z },
          'hull'
        );
        engine.damageEnemy?.(enemy, eff, { aspect, hitX: x, hitZ: z });
        engine.fx?.armorHit?.(enemy.x, 0.5, enemy.z, { scale: 1.1, colorHex: 0xff5500 });
      }
    }

    if ((engine.playerHp ?? 0) > DURABILITY.ZERO_HP) {
      const pDist = Math.hypot(engine.playerX - x, engine.playerZ - z);
      if (pDist <= blastRadius + TANK_HIT_RADIUS.PLAYER) {
        const falloff = blastFalloff(Math.max(0, pDist - TANK_HIT_RADIUS.PLAYER * 0.5));
        const sideArmor =
          engine.explosions?.blastSideArmor?.(
            engine.playerStats || {},
            engine.playerX,
            engine.playerZ,
            engine.playerHullAngle || 0,
            x,
            z
          ) ??
          engine.playerStats?.armor ??
          0;
        const eff = computeEffectiveDamage(baseDamage * falloff, 0, sideArmor);
        const aspect = determineHitAspect(
          { x: engine.playerX, z: engine.playerZ, hullYaw: engine.playerHullAngle || 0 },
          { x, z },
          'hull'
        );
        engine.damagePlayer?.(eff, { zone: 'hull', aspect }, 'CIVILIAN_CAR');
        engine.fx?.armorHit?.(engine.playerX, 0.5, engine.playerZ, { scale: 1.1, colorHex: 0xff5500 });
      }
    }

    if (engine.grid && engine.worldToGrid) {
      const center = engine.worldToGrid(x, z);
      const span = Math.ceil(CIVILIAN_CAR_EXPLOSION.BLAST_RADIUS_CELLS);
      for (let dr = -span; dr <= span; dr++) {
        for (let dc = -span; dc <= span; dc++) {
          const cell = engine.grid[center.row + dr]?.[center.col + dc];
          if (!cell) continue;
          const pos = engine.gridToWorld(cell.row, cell.col);
          if (Math.hypot(pos.x - x, pos.z - z) > blastRadius) continue;
          if (cell.type === TileType.BARREL && !cell._exploding) {
            engine.explodeBarrel?.(cell, fromPlayer);
          } else if ((cell.surface === TileType.OIL_SLICK || cell.type === TileType.OIL_SLICK) && !cell.isBurning) {
            this.igniteOilSlick(cell);
          } else if (cell.type === TileType.FOREST) {
            engine.forestFire?.startBurning?.(cell, pos.x, pos.z);
          }
        }
      }
    }

    this.crushPropsNear(x, z, blastRadius);
    return true;
  }

  /**
   * Handles 3D dressing props within `radius` of `(x, z)`:
   * - `car` props detonate and leave a burnt `car_wreck`
   * - `car_wreck` props are crushed by tanks on contact (returning `{ crushedCarWreck: true }`
   *   so callers can apply wreck slowdown), while blasts leave them intact
   * - other props (`lamp`, `fence`, `shrub`, `barricade`) are crushed with zero speed penalty.
   */
  crushPropsNear(x, z, radius = 0.95, opts = {}) {
    const { engine } = this;
    const props = engine.crushableProps;
    if (!props?.length) return { crushedCarWreck: false };
    const isTankContact = opts.rammerAngle != null || Boolean(opts.crushCarWrecks);
    let crushedCarWreck = false;
    const carsToExplode = [];
    for (let i = props.length - 1; i >= 0; i--) {
      const prop = props[i];
      if (!prop?.alive) continue;
      if (prop.kind === 'car_wreck' && (!isTankContact || prop._flying)) continue;
      if (Math.hypot(prop.x - x, prop.z - z) <= radius) {
        if (prop.kind === 'car') {
          carsToExplode.push(prop);
          continue;
        }
        const isCarWreck = prop.kind === 'car_wreck';
        prop.alive = false;
        if (prop.mesh) {
          disposeOwned(prop.mesh);
          engine.mapGroup?.remove(prop.mesh);
          prop.mesh = null;
        }
        sound.playObjectHit({ x: prop.x, z: prop.z });
        engine.fx?.masonryHit?.(prop.x, isCarWreck ? 0.35 : 0.25, prop.z, {
          concrete: false,
          heavy: false,
        });
        if (isCarWreck) {
          engine.spawnSparks?.(prop.x, 0.35, prop.z, 0xffaa44, 8);
          crushedCarWreck = true;
        }
        props.splice(i, 1);
      }
    }
    for (const car of carsToExplode) {
      this.explodeCarProp(car, opts);
    }
    return { crushedCarWreck };
  }

  /**
   * Converts a cell into passable building/structure rubble over its existing surface.
   * `block: false` skips the rubble model (the structure's own ruins model covers the cell).
   */
  _setCellToRubble(cell, { block = true } = {}) {
    const { engine } = this;
    if (!cell) return;
    if (cell.mesh && cell.mesh !== cell.surfaceMesh) {
      disposeOwned(cell.mesh);
      engine.mapGroup?.remove(cell.mesh);
    }
    cell.mesh = cell.surfaceMesh || null;
    cell.worldStructure = null;
    setCellObject(cell, TileType.RUBBLE);
    cell.hp = 1;
    cell.maxHp = 1;
    const factory = engine.modelFactory;
    if (block && factory?.createRubbleBlock && engine.mapGroup) {
      const { x, z } = engine.gridToWorld(cell.row, cell.col);
      const kind = ['house1', 'house2', 'industrial'][(cell.row * 5 + cell.col * 11) % 3];
      const rubble = factory.createRubbleBlock(kind);
      rubble.position.set(x, 0.02, z);
      rubble.rotation.y = ((cell.row * 7 + cell.col * 13) % 4) * (Math.PI / 2);
      engine.mapGroup.add(rubble);
      cell.mesh = rubble;
      engine.tileBatcher?.markDirty(rubble);
    }
  }

  /** Applies damage to a destructible reusable world structure (`terrain.structure`). */
  damageWorldStructure(st, dmg, hitX, hitZ, dirX = 0, dirZ = 0, fromPlayer = false) {
    const { engine } = this;
    if (!st || st.state !== 'intact') return;
    st.hp = Math.max(0, st.hp - dmg);
    sound.playBrickHit({ x: hitX, z: hitZ });
    engine.fx?.masonryHit?.(hitX, 0.85, hitZ, { concrete: true, heavy: dmg >= 8 });

    const ratio = st.hp / Math.max(1, st.maxHp);
    // Structures with per-state models (the Iron Factory) swap to their damaged model instead.
    const staged = !!st.mesh?.setDamageStage;
    if (st.damageStage < 1 && ratio <= 0.7 && st.hp > 0) {
      st.damageStage = 1;
      if (staged) this._setStructureStage(st, 1);
      else this._attachStructureDamageMarks(st, 2);
      engine.spawnSparks?.(hitX, 0.9, hitZ, 0xffaa44, 6);
    }
    if (st.damageStage < 2 && ratio <= 0.35 && st.hp > 0) {
      st.damageStage = 2;
      if (staged) {
        this._setStructureStage(st, 2);
      } else {
        this._attachStructureDamageMarks(st, 3);
      }
      if (st.mesh && !staged) {
        st.mesh.userData.animStopped = true;
        if (st.spec?.archetype === 'topple' || st.kind === 'windmill' || st.kind === 'field_radar') {
          st.mesh.rotation.z += 0.065;
        }
      }
      engine.spawnSparks?.(st.x, 1.2, st.z, 0xff6622, 10);
    }

    if (st.hp <= 0) {
      this._destroyWorldStructure(st, dirX, dirZ, fromPlayer);
      if (st.production) engine.scenarioRuntime.emit('factory:destroyed', { row: st.row, col: st.col });
    }
  }

  /**
   * Swaps a staged structure to damage state 1 (light) or 2 (heavy): a dust burst over the
   * footprint, falling debris and, for heavy damage, a blast and a short shake.
   */
  _setStructureStage(st, stage) {
    const { engine } = this;
    st.mesh.setDamageStage(stage);
    const heavy = stage >= 2;
    const local = new THREE.Vector3();
    const points = heavy
      ? [[1.0, 3.4, -0.6], [-0.9, 3.4, -1.4], [-2.4, 3.6, -1.9], [1.9, 1.2, -0.8]]
      : [[0.95, 3.5, 0.7], [0.95, 3.5, -2.75]];
    for (const [x, y, z] of points) {
      const p = st.mesh.localToWorld(local.set(x, y, z));
      engine.fx?.masonryHit?.(p.x, p.y, p.z, { concrete: true, heavy: true });
      if (heavy) engine.fx?.blockDestroyed?.(p.x, p.z, 'concrete');
    }
    if (heavy) {
      sound.playExplosion(0.8, { x: st.x, z: st.z });
      engine.fx?.explosion?.(st.x + 0.6, 2.2, st.z, { scale: 0.9 });
      engine.screenShake = Math.max(engine.screenShake, 0.3);
    } else {
      sound.playBrickHit({ x: st.x, z: st.z });
      engine.screenShake = Math.max(engine.screenShake, 0.12);
    }
  }

  /**
   * Leaves a staged structure standing as its ruins model: the footprint turns into passable
   * rubble without per-cell rubble blocks, after a large explosion and dust cloud.
   */
  _ruinWorldStructure(st) {
    const { engine } = this;
    st.state = 'destroyed';
    st.mesh.setDamageStage(3);
    for (const { row, col } of st.blockedCells) {
      const cell = engine.grid[row]?.[col];
      if (!cell) continue;
      this._setCellToRubble(cell, { block: false });
      engine.blocksDestroyed++;
      const { x, z } = engine.gridToWorld(row, col);
      if ((row + col) % 2 === 0) engine.fx?.blockDestroyed?.(x, z, 'concrete');
    }
    sound.playExplosion(1.3, { x: st.x, z: st.z });
    engine.screenShake = Math.max(engine.screenShake, 0.65);
    engine.fx?.explosion?.(st.x, 1.6, st.z, { scale: 1.6 });
    engine.fx?.shockwave?.(st.x, 0.15, st.z, 0.6, 7.5, 0xc2b280, 0.5);
    engine.spawnSparks?.(st.x, 2.0, st.z, 0xffaa44, 22);
    engine.tileBatcher?.sync?.();
  }

  _attachStructureDamageMarks(st, count = 2) {
    if (!st.mesh) return;
    for (let i = 0; i < count; i++) {
      const w = 0.32 + ((i * 17) % 10) * 0.025;
      const h = 0.28 + ((i * 23) % 10) * 0.03;
      const mat = new THREE.MeshStandardMaterial({ color: 0x262626, roughness: 0.95, metalness: 0.05 });
      const patch = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), mat);
      const ang = (st.damageStage * 2.1 + i * 2.09);
      patch.position.set(Math.cos(ang) * 0.55, 0.25 + i * 0.22, Math.sin(ang) * 0.55);
      patch.rotation.y = ang;
      patch.userData.structureDamageMark = true;
      st.mesh.add(markOwned(patch, { geometries: true, materials: true }));
    }
  }

  _pickSafeFallDirection(st) {
    const { engine } = this;
    const len = Math.max(2, Math.round((st.spec?.fallLength || 4) / Math.SQRT2));
    const dirs = [
      { dr: -1, dc: 1, dx: Math.SQRT1_2, dz: -Math.SQRT1_2 },
      { dr: 1, dc: 1, dx: Math.SQRT1_2, dz: Math.SQRT1_2 },
      { dr: 1, dc: -1, dx: -Math.SQRT1_2, dz: Math.SQRT1_2 },
      { dr: -1, dc: -1, dx: -Math.SQRT1_2, dz: -Math.SQRT1_2 },
    ];
    for (let i = dirs.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [dirs[i], dirs[j]] = [dirs[j], dirs[i]];
    }
    for (const d of dirs) {
      const cells = [];
      let safe = true;
      for (let step = 1; step <= len; step++) {
        const r = st.row + d.dr * step;
        const c = st.col + d.dc * step;
        if (r < 0 || r >= GRID_SIZE || c < 0 || c >= GRID_SIZE) {
          safe = false;
          break;
        }
        const cell = engine.grid[r]?.[c];
        if (
          !cell ||
          TOPPLING_PROTECTED_TILES.has(cell.type) ||
          TOPPLING_PROTECTED_TILES.has(cell.surface) ||
          cell.worldStructure
        ) {
          safe = false;
          break;
        }
        cells.push({ row: r, col: c });
      }
      if (safe) return { ...d, cells };
    }
    return null;
  }

  _destroyWorldStructure(st, _dirX, _dirZ, fromPlayer) {
    const { engine } = this;
    if (st.mesh?.setDamageStage) {
      this._ruinWorldStructure(st);
      return;
    }
    const archetype = st.spec?.archetype || 'collapse';
    if (archetype === 'topple') {
      const dir = this._pickSafeFallDirection(st);
      if (dir) {
        this._startToppleStructure(st, dir, fromPlayer);
        return;
      }
      this._startCollapseStructure(st);
      return;
    }
    if (archetype === 'collapse') {
      this._startCollapseStructure(st);
      return;
    }

    st.state = 'destroyed';
    if (st.mesh) {
      disposeOwned(st.mesh);
      engine.mapGroup?.remove(st.mesh);
      st.mesh = null;
    }
    if (archetype === 'water_burst') {
      const first = st.blockedCells[0];
      for (const { row, col } of st.blockedCells) {
        const cell = engine.grid[row]?.[col];
        if (!cell) continue;
        if (first && row === first.row && col === first.col) {
          this._setCellToRubble(cell);
          if (cell.mesh) cell.mesh.position.set(st.x, 0, st.z);
          engine.blocksDestroyed++;
        } else {
          cell.worldStructure = null;
          setCellObject(cell, null);
          cell.hp = 0;
        }
      }
    } else {
      for (const { row, col } of st.blockedCells) {
        const cell = engine.grid[row]?.[col];
        if (cell) {
          this._setCellToRubble(cell);
          engine.blocksDestroyed++;
        }
      }
    }

    if (archetype === 'oil_blast') {
      engine.fx?.shockwave?.(st.x, 0.15, st.z, 0.4, 5.2, 0xff6b00, 0.45);
      // Environmental blast: plays its own sound, fire-ball and shake, and damages tanks and terrain in range.
      engine.detonateExplosionAt(st.x, st.z, 4.2, 24, fromPlayer, null, true);
    } else if (archetype === 'water_burst') {
      sound.playExplosion(1.0, { x: st.x, z: st.z });
      engine.screenShake = Math.max(engine.screenShake, 0.4);
      engine.fx?.shockwave?.(st.x, 0.15, st.z, 0.4, 5.4, 0x0ea5e9, 0.45);
      engine.fx?.sparks?.(st.x, 0.9, st.z, 0x38bdf8, 34, { speed: 3.2, up: 2.2 });

      for (let r = Math.max(0, st.row - 2); r <= Math.min(GRID_SIZE - 1, st.row + 3); r++) {
        for (let c = Math.max(0, st.col - 2); c <= Math.min(GRID_SIZE - 1, st.col + 3); c++) {
          const nb = engine.grid[r]?.[c];
          if (!nb) continue;
          const pos = engine.gridToWorld(r, c);
          const dist = Math.hypot(pos.x - st.x, pos.z - st.z);
          if (dist <= 5.5) {
            if (nb.type === TileType.FOREST && nb.isBurning) {
              nb.isBurning = false;
              if (engine.burningForests?.length) {
                const fIdx = engine.burningForests.findIndex((bf) => bf.cell === nb);
                if (fIdx >= 0) engine.burningForests.splice(fIdx, 1);
              }
            }
            if (nb.type === TileType.OIL_SLICK && nb.isBurning) {
              this.extinguishOilCell(nb);
            }
            if (dist <= 4.4) {
              this.floodCellFromWaterTower(nb);
            }
          }
        }
      }
    } else {
      sound.playBrickHit({ x: st.x, z: st.z });
      engine.screenShake = Math.max(engine.screenShake, 0.35);
      engine.fx?.blockDestroyed?.(st.x, st.z, 'concrete');
      engine.spawnSparks?.(st.x, 1.2, st.z, 0xffaa44, 14);
    }

    engine.tileBatcher?.sync?.();
  }

  _startToppleStructure(st, dir, fromPlayer) {
    const { engine } = this;
    st.state = 'falling';
    if (st.mesh) st.mesh.userData.animStopped = true;
    sound.playBrickHit({ x: st.x, z: st.z });
    engine.spawnSparks?.(st.x, 1.0, st.z, 0xffaa44, 12);
    engine.fallingStructures ||= [];
    engine.fallingStructures.push({
      st,
      mode: 'topple',
      dir,
      fromPlayer,
      elapsed: 0,
      duration: 0.7,
      baseQuat: st.mesh ? st.mesh.quaternion.clone() : new THREE.Quaternion(),
      tiltAxis: new THREE.Vector3(dir.dz, 0, -dir.dx),
    });
  }

  _startCollapseStructure(st) {
    const { engine } = this;
    st.state = 'falling';
    if (st.mesh) st.mesh.userData.animStopped = true;
    sound.playBrickHit({ x: st.x, z: st.z });
    engine.spawnSparks?.(st.x, 1.2, st.z, 0xffaa44, 14);
    let dx = Math.SQRT1_2;
    let dz = Math.SQRT1_2;
    if (st.kind === 'port_crane') {
      const rad = ((st.rotation || 0) * Math.PI) / 180;
      dx = Math.sin(rad);
      dz = Math.cos(rad);
    } else if (Math.random() < 0.5) {
      dx = -dx;
    }
    engine.fallingStructures ||= [];
    engine.fallingStructures.push({
      st,
      mode: 'collapse',
      elapsed: 0,
      duration: 0.65,
      baseQuat: st.mesh ? st.mesh.quaternion.clone() : new THREE.Quaternion(),
      baseY: st.mesh ? st.mesh.position.y : 0,
      maxAngle: 0.95,
      tiltAxis: new THREE.Vector3(dz, 0, -dx),
    });
  }

  updateFallingStructures(dt) {
    const list = this.engine.fallingStructures;
    if (!list?.length) return;
    const qTilt = new THREE.Quaternion();
    for (let i = list.length - 1; i >= 0; i--) {
      const entry = list[i];
      entry.elapsed += dt;
      const t = Math.min(1, entry.elapsed / entry.duration);
      const ease = t * t;
      const maxAngle = entry.mode === 'collapse' ? entry.maxAngle : Math.PI / 2;
      const angle = maxAngle * ease;
      if (entry.st.mesh) {
        qTilt.setFromAxisAngle(entry.tiltAxis, angle);
        entry.st.mesh.quaternion.copy(qTilt).multiply(entry.baseQuat);
        if (entry.mode === 'collapse') {
          entry.st.mesh.position.y = entry.baseY - ease * 1.4;
        }
      }
      if (t >= 1) {
        list.splice(i, 1);
        if (entry.mode === 'collapse') {
          this._resolveCollapseImpact(entry);
        } else {
          this._resolveToppleImpact(entry);
        }
      }
    }
  }

  _resolveCollapseImpact({ st }) {
    const { engine } = this;
    st.state = 'destroyed';
    if (st.mesh) {
      disposeOwned(st.mesh);
      engine.mapGroup?.remove(st.mesh);
      st.mesh = null;
    }
    for (const { row, col } of st.blockedCells) {
      const cell = engine.grid[row]?.[col];
      if (cell) {
        this._setCellToRubble(cell);
        engine.blocksDestroyed++;
      }
    }
    sound.playExplosion(1.0, { x: st.x, z: st.z });
    engine.screenShake = Math.max(engine.screenShake, 0.45);
    engine.fx?.shockwave?.(st.x, 0.15, st.z, 0.4, 4.4, 0xc2b280, 0.35);
    engine.fx?.blockDestroyed?.(st.x, st.z, 'concrete');
    engine.spawnSparks?.(st.x, 1.0, st.z, 0xffaa44, 14);
    engine.tileBatcher?.sync?.();
  }

  _resolveToppleImpact({ st, dir, fromPlayer }) {
    const { engine } = this;
    st.state = 'destroyed';
    if (st.mesh) {
      disposeOwned(st.mesh);
      engine.mapGroup?.remove(st.mesh);
      st.mesh = null;
    }

    for (const { row, col } of st.blockedCells) {
      const cell = engine.grid[row]?.[col];
      if (cell) {
        this._setCellToRubble(cell);
        engine.blocksDestroyed++;
      }
    }

    const midCell = dir.cells[Math.floor(dir.cells.length / 2)] || { row: st.row, col: st.col };
    const midPos = engine.gridToWorld(midCell.row, midCell.col);
    sound.playExplosion(1.1, { x: midPos.x, z: midPos.z });
    engine.screenShake = Math.max(engine.screenShake, 0.55);
    engine.fx?.shockwave?.(midPos.x, 0.15, midPos.z, 0.4, 4.8, 0xc2b280, 0.4);

    const lineCenters = [];
    for (const { row, col } of dir.cells) {
      const cell = engine.grid[row]?.[col];
      if (!cell) continue;
      const pos = engine.gridToWorld(row, col);
      lineCenters.push(pos);
      engine.fx?.blockDestroyed?.(pos.x, pos.z, 'concrete');

      if (cell.type === TileType.BARREL) {
        engine.explodeBarrel(cell, fromPlayer);
      } else if (cell.type === TileType.WATER_TOWER) {
        this.ruptureWaterTower(cell);
      } else if (cell.type === TileType.FOREST) {
        setCellObject(cell, null);
        engine.fx?.blockDestroyed?.(pos.x, pos.z, 'forest');
      } else if (
        cell.type === TileType.BRICK ||
        cell.type === TileType.CONCRETE ||
        cell.type === TileType.HOUSE_1 ||
        cell.type === TileType.HOUSE_2 ||
        cell.type === TileType.BOXES ||
        cell.type === TileType.CONTAINER ||
        cell.type === TileType.HEDGEHOG ||
        cell.type === TileType.RAIL_CAR ||
        cell.type === TileType.LOCOMOTIVE
      ) {
        this.damageTileCell(cell, 45, pos.x, pos.z, fromPlayer);
      }

      if (cell.object == null && canPlaceOnSurface(TileType.RUBBLE, cell.surface)) {
        this._setCellToRubble(cell);
      }
    }

    const isOnFallLine = (tx, tz) => lineCenters.some((p) => Math.hypot(tx - p.x, tz - p.z) <= 1.45);
    const enemies = engine.enemies || [];
    for (let i = enemies.length - 1; i >= 0; i--) {
      const enemy = enemies[i];
      if (!enemy || enemy.hp <= 0) continue;
      if (isOnFallLine(enemy.x, enemy.z)) {
        engine.damageEnemy(enemy, 45, { aspect: 'top' });
        engine.fx?.armorHit?.(enemy.x, 0.5, enemy.z, { scale: 1.3, colorHex: 0xffaa44 });
      }
    }
    if (engine.playerHp > DURABILITY.ZERO_HP && isOnFallLine(engine.playerX, engine.playerZ)) {
      const dmg = computeEffectiveDamage(45, 0, engine.playerStats?.armor ?? 0);
      engine.damagePlayer(dmg, { zone: 'hull', aspect: 'top' });
      engine.emitHudUpdate?.();
      engine.fx?.armorHit?.(engine.playerX, 0.5, engine.playerZ, { scale: 1.3, colorHex: 0xffaa44 });
    }

    engine.tileBatcher?.sync?.();
  }
}

