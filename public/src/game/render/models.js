/** 3D procedural meshes, texture application, and tank rigs. */

import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { POWERUP, POWERUP_TYPES } from '../constants.js';
import { disposeOwned, markMaterialOwned, markOwned } from './dispose.js';
import { getSharedGltfLoader, resolvePublicUrl } from './gltf-loader.js';
import { useMissileGlb } from '../effects/projectile-visuals.js';
import { EnemyClass } from '../types.js';
import { GRID_SIZE, TILE_SIZE } from '../levels.js';
import { TextureGenerator, mulberry32 } from './texture-gen.js';
import { breachYaw, nextBreach } from '../terrains/breach-models.js';
import { BrickModels } from '../terrains/brick-models.js';
import { BuildingModels, buildingDamageState } from '../terrains/building-models.js';
import { ConcreteModels, concreteDamageState } from '../terrains/concrete-models.js';
import { HqModels } from '../terrains/hq-models.js';
import { ShipModels } from './ship-models.js';
import { PropModels } from '../terrains/prop-models.js';
import { LandmarkModels } from '../terrains/landmarks.js';
import { WorldObjectModels } from '../terrains/world-objects.js';
import { applyPropMicroFinish } from './prop-finish.js';
import { createWaterSurface } from '../terrains/water.js';
import { createIceSurface } from '../terrains/ice.js';
import { createMountainPerimeter } from '../terrains/mountains.js';
import {
  PerimeterBuildingCatalog,
  ALL_URBAN_BUILDING_KINDS,
  CIVIC_INDUSTRIAL_BUILDING_KINDS,
} from '../terrains/perimeter-buildings.js';
import { createSandCanvas, createSandPatchMask } from '../terrains/sand.js';
import {
  TacticalModels,
  createContainerBlock as buildContainerBlock,
  createCrushableProp as buildCrushableProp,
  createLocomotiveBlock as buildLocomotiveBlock,
  createRailBlock as buildRailBlock,
  createRailBridgeBlock as buildRailBridgeBlock,
  createRailCarBlock as buildRailCarBlock,
  createRailStockWreckBlock as buildRailStockWreckBlock,
  createArmoredLocomotiveBlock as buildArmoredLocomotiveBlock,
  createArmoredRailCarBlock as buildArmoredRailCarBlock,
  createArmoredTrainWreckBlock as buildArmoredTrainWreckBlock,
  createRailCurveBlock as buildRailCurveBlock,
  createRailTJunctionBlock as buildRailTJunctionBlock,
  createRailTJunctionLeftBlock as buildRailTJunctionLeftBlock,
  updateContainerDamage as refreshContainerDamage,
  updateLocomotiveDamage as refreshLocomotiveDamage,
  updateRailCarDamage as refreshRailCarDamage,
} from '../terrains/tactical-models.js';

/** Runtime sand patches: rim variants, share of the patch the cell occupies, and pattern repeat in cells. */
const SAND_PATCH_VARIANTS = 6;
const SAND_PATCH_CELL_FRACTION = 0.6;
const SAND_PATTERN_CELLS = 4;

/** Samples a material's colour map in world XZ (one texture repeat per SAND_PATTERN_CELLS tiles); works instanced. */
function applyWorldSurfaceUv(material) {
  const span = (TILE_SIZE * SAND_PATTERN_CELLS).toFixed(3);
  material.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <uv_vertex>',
      `#include <uv_vertex>
      #if defined(USE_MAP) || defined(USE_BUMPMAP)
        vec4 surfaceWorld = vec4(position, 1.0);
        #ifdef USE_INSTANCING
          surfaceWorld = instanceMatrix * surfaceWorld;
        #endif
        surfaceWorld = modelMatrix * surfaceWorld;
        vec3 surfaceWorldCoord = vec3(surfaceWorld.x / ${span}, surfaceWorld.z / ${span}, 1.0);
      #endif
      #ifdef USE_MAP
        vMapUv = (mapTransform * surfaceWorldCoord).xy;
      #endif
      #ifdef USE_BUMPMAP
        vBumpMapUv = (bumpMapTransform * surfaceWorldCoord).xy;
      #endif`
    );
  };
  material.customProgramCacheKey = () => `world-surface-uv-${span}`;
  return material;
}

const HYDRA_GLB_MODEL = Object.freeze({
  url: './models/tank_boss_hydra.glb',
  scale: 0.28,
  turretY: 1.55,
  gunY: 2.55,
  muzzleX: 2.23,
  muzzleY: 3.0,
  barrelBaseZ: 0.68,
});
const TITAN_GLB_MODEL = Object.freeze({
  url: './models/tank_boss_titan.glb',
  scale: 0.33,
  turretY: 2.15,
  gunY: 2.62,
  muzzleX: 7.55,
  barrelBaseZ: 0.38,
  turrets: Object.freeze([
    Object.freeze({
      turretPrefix: 'Turret_Front',
      gunPrefix: 'Gun_Front',
      pivotX: 3.10,
      gunX: 4.25,
      turretY: 2.15,
      gunY: 2.62,
      muzzleX: 7.55,
      bakedDir: 1,
      defaultYawOffset: 0,
    }),
    Object.freeze({
      turretPrefix: 'Turret_Rear',
      gunPrefix: 'Gun_Rear',
      pivotX: -3.10,
      gunX: -4.25,
      turretY: 2.15,
      gunY: 2.62,
      muzzleX: -7.55,
      bakedDir: -1,
      defaultYawOffset: Math.PI,
    }),
  ]),
});
const MAMMOTH_GLB_MODEL = Object.freeze({
  url: './models/tank_boss_mammoth.glb',
  scale: 0.3,
  turretY: 2.05,
  gunY: 2.62,
  muzzleX: 9.75,
  barrelBaseZ: 0.68,
});
const INFERNO_GLB_MODEL = Object.freeze({
  url: './models/tank_boss_inferno.glb',
  scale: 0.33,
  turretY: 2.02,
  gunY: 3.16,
  muzzleX: 6.33,
  barrelBaseZ: 0.66,
});
const GLB_TANK_MODELS = Object.freeze({
  [EnemyClass.STANDARD]: { url: './models/tank_standard.glb', scale: 0.26, turretY: 1.55, gunY: 1.94, muzzleX: 7.25 },
  [EnemyClass.SCOUT]: { url: './models/tank_scout.glb', scale: 0.29, turretY: 1.36, gunY: 1.68, muzzleX: 4.92 },
  [EnemyClass.HOWITZER]: { url: './models/tank_howitzer.glb', scale: 0.26, turretY: 1.55, gunY: 2.2, muzzleX: 6.91, muzzleY: 4.84 },
  [EnemyClass.ARMOR]: { url: './models/tank_armor.glb', scale: 0.29, turretY: 1.78, gunY: 2.3, muzzleX: 8.27 },
  [EnemyClass.SAPPER]: { url: './models/tank_sapper.glb', scale: 0.26, turretY: 2.32, gunY: 2.58, muzzleX: 5.12 },
  [EnemyClass.HOVER]: { url: './models/tank_hover.glb', scale: 0.26, turretY: 1.3, gunY: 1.62, muzzleX: 6.49 },
  [EnemyClass.FLAMETHROWER]: { url: './models/tank_flamethrower.glb', scale: 0.27, turretY: 1.62, gunY: 2.05, muzzleX: 4.9 },
  [EnemyClass.KAMIKAZE]: { url: './models/tank_kamikaze.glb', scale: 0.25, turretY: 1.3, gunY: 1.3, muzzleX: 4.6 },
  [EnemyClass.JAMMER]: { url: './models/tank_jammer.glb', scale: 0.26, turretY: 1.55, gunY: 1.94, muzzleX: 7.21 },
  [EnemyClass.ENGINEER]: { url: './models/tank_engineer.glb', scale: 0.23, turretY: 1.55, gunY: 1.92, muzzleX: 5.93, glow: { value: 0.66 } },
  [EnemyClass.STRIKER]: {
    url: './models/tank_striker.glb',
    scale: 0.28,
    turretY: 1.55,
    gunY: 1.94,
    muzzleX: 7.21,
    missileMounts: [[0.43, 1.72], [0.43, -1.72]],
  },
  [EnemyClass.STEALTH]: { url: './models/tank_stealth.glb', scale: 0.26, turretY: 1.36, gunY: 1.62, muzzleX: 8.07, stealth: true },
  [EnemyClass.BOSS_MAMMOTH]: MAMMOTH_GLB_MODEL,
  [EnemyClass.BOSS_HYDRA]: HYDRA_GLB_MODEL,
  [EnemyClass.BOSS_INFERNO]: INFERNO_GLB_MODEL,
  [EnemyClass.BOSS_TITAN]: TITAN_GLB_MODEL,
});
const ENEMY_BARREL_BASE_Z = 0.46;

const PLAYER_GLB_MODEL = Object.freeze({
  url: './models/tank_player.glb',
  radarUrl: './models/player_radar.glb',
  scale: 0.26,
  turretY: 1.55,
  gunY: 1.94,
  muzzleX: Object.freeze([6.52, 7.21, 7.67, 7.9, 7.92]),
  glow: { sat: 0.76 },
});
const PLAYER_BARREL_BASE_Z = 0.46;

/** Removes the legacy commander optics mast and center-rear antenna from Turret_Base so Radar R1-R5 mount cleanly while keeping the left-rear antenna. */
function stripTurretMastAndAntennas(geometry) {
  const pos = geometry?.attributes?.position;
  const idx = geometry?.index;
  if (!pos || !idx) return geometry;
  const isCleared = (vi) => {
    const x = pos.getX(vi);
    const y = pos.getY(vi);
    const z = pos.getZ(vi);
    if (y <= 2.265) return false;
    const inMast = x >= -1.36 && x <= -0.94 && z >= 0.34 && z <= 0.76;
    const inAnt2 = x >= -1.72 && x <= -1.48 && z >= 0.08 && z <= 0.32;
    return inMast || inAnt2;
  };
  const next = [];
  for (let i = 0; i < idx.count; i += 3) {
    const a = idx.getX(i);
    const b = idx.getX(i + 1);
    const c = idx.getX(i + 2);
    if (!isCleared(a) && !isCleared(b) && !isCleared(c)) {
      next.push(a, b, c);
    }
  }
  const cloned = geometry.clone();
  cloned.setIndex(next);
  return cloned;
}

const GLB_DEFENSE_TURRETS = Object.freeze({
  CANNON: Object.freeze({ url: './models/turret_cannon.glb', scale: 1.0, turretY: 0.62, muzzleDist: 1.6 }),
  HOWITZER: Object.freeze({ url: './models/turret_howitzer.glb', scale: 1.0, turretY: 0.62, muzzleDist: 1.4 }),
  MLRS: Object.freeze({ url: './models/turret_mlrs.glb', scale: 1.0, turretY: 0.62, muzzleDist: 1.4 }),
});

/** The GLB bakes every part into one colour texture, so lights, lenses and nozzles lose their. */
function addBakedGlow(material, { value = 0.8, sat = 0.6, intensity = 1.6 } = {}) {
  if (!material?.map) return material;
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      {
        vec3 glowTexel = texture2D( map, vMapUv ).rgb;
        float glowMax = max( glowTexel.r, max( glowTexel.g, glowTexel.b ) );
        float glowSat = ( glowMax - min( glowTexel.r, min( glowTexel.g, glowTexel.b ) ) ) / max( glowMax, 1e-4 );
        totalEmissiveRadiance += glowTexel * ${intensity.toFixed(2)}
          * smoothstep( ${value.toFixed(3)}, ${(value + 0.06).toFixed(3)}, glowMax )
          * smoothstep( ${sat.toFixed(3)}, ${(sat + 0.04).toFixed(3)}, glowSat );
      }`
    );
  };
  material.customProgramCacheKey = () => `baked-glow-${value}-${sat}-${intensity}`;
  material.needsUpdate = true;
  return material;
}

/** Running-gear animation baked into the GLBs (assets/blender/common/tankkit.py + bake_export.py):. */
const GEAR_ATTRIBUTES = Object.freeze({ _whl: 3, _trk: 3, _trkstep: 1 });

function hasGearData(geometry) {
  return !!(geometry?.attributes?._whl || geometry?.attributes?._trk);
}

function completeGearAttributes(geometry) {
  if (!hasGearData(geometry)) return;
  const count = geometry.attributes.position.count;
  Object.entries(GEAR_ATTRIBUTES).forEach(([name, size]) => {
    if (!geometry.attributes[name]) {
      geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(count * size), size));
    }
  });
}

const UNMERGED_PARTS = new Set(['Turret_Dish']);

/** One shared request for the flight-model ATGM GLB across every ModelFactory. */
let missileGlbRequested = false;

/** Merges the meshes of one pivot group (hull, turret or gun) into a single mesh when they. */
function mergePivotGroup(meshes) {
  const pool = meshes.filter((m) => !UNMERGED_PARTS.has(m.name));
  const kept = meshes.filter((m) => UNMERGED_PARTS.has(m.name));
  if (pool.length < 2) return meshes;
  const [ref] = pool;
  const sameMaterial = pool.every((m) => m.material === ref.material);
  const sameTransform = pool.every(
    (m) => m.position.equals(ref.position) && m.quaternion.equals(ref.quaternion) && m.scale.equals(ref.scale)
  );
  if (!sameMaterial || !sameTransform) return meshes;
  if (pool.some((m) => hasGearData(m.geometry))) {
    pool.forEach((m) => {
      const count = m.geometry.attributes.position.count;
      Object.entries(GEAR_ATTRIBUTES).forEach(([name, size]) => {
        if (!m.geometry.attributes[name]) {
          m.geometry.setAttribute(name, new THREE.BufferAttribute(new Float32Array(count * size), size));
        }
      });
    });
  }
  const geometry = mergeGeometries(pool.map((m) => m.geometry));
  if (!geometry) return meshes;
  const merged = new THREE.Mesh(geometry, ref.material);
  merged.name = pool.map((m) => m.name).join('+');
  merged.position.copy(ref.position);
  merged.quaternion.copy(ref.quaternion);
  merged.scale.copy(ref.scale);
  merged.castShadow = true;
  merged.receiveShadow = true;
  pool.forEach((m) => m.geometry.dispose());
  return [merged, ...kept];
}

function createGearUniforms(scale) {
  return { left: { value: 0 }, right: { value: 0 }, scale };
}

function addGearMotion(material, gear) {
  const prevCompile = material.onBeforeCompile;
  const prevKey = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    prevCompile?.call(material, shader, renderer);
    shader.uniforms.uGearLeft = gear.left;
    shader.uniforms.uGearRight = gear.right;
    shader.vertexShader =
      `attribute vec3 _whl;
      attribute vec3 _trk;
      attribute float _trkstep;
      uniform float uGearLeft;
      uniform float uGearRight;
      ` +
      shader.vertexShader
        .replace(
          '#include <beginnormal_vertex>',
          `#include <beginnormal_vertex>
          float gearDist = position.z < 0.0 ? uGearLeft : uGearRight;
          // Draco quantization can leave "zero" as a tiny value: real wheels and links are > 1 cm
          float gearAng = _whl.z > 0.01 ? -gearDist / _whl.z : 0.0;
          mat2 gearRot = mat2( cos( gearAng ), sin( gearAng ), -sin( gearAng ), cos( gearAng ) );
          objectNormal.xy = gearRot * objectNormal.xy;
          #ifdef USE_TANGENT
            objectTangent.xy = gearRot * objectTangent.xy;
          #endif`
        )
        .replace(
          '#include <begin_vertex>',
          `#include <begin_vertex>
          if ( _whl.z > 0.01 ) transformed.xy = _whl.xy + gearRot * ( transformed.xy - _whl.xy );
          if ( abs( _trkstep ) > 0.01 ) transformed += _trk * fract( gearDist / _trkstep );`
        );
  };
  material.customProgramCacheKey = () => `${prevKey()}|gear`;
  material.needsUpdate = true;
  return material;
}

const CLEARANCE_BUCKETS = 72;
const CLEARANCE_MAX_ELEV = 0.6;
const BARREL_RADIUS_M = 0.16;
const _clearVec = new THREE.Vector3();

/** Builds a clearance profile from GLB-space meshes (metres, +X forward, Y up). */
function buildClearanceProfile(meshes, gunY, muzzleReach, trunnionOffset, turretCenterX = 0) {
  const profile = new Float32Array(CLEARANCE_BUCKETS);
  let any = false;
  const bucketSize = (Math.PI * 2) / CLEARANCE_BUCKETS;
  meshes.forEach((mesh) => {
    const pos = mesh.geometry?.attributes?.position;
    if (!pos) return;
    mesh.updateMatrix();
    for (let i = 0; i < pos.count; i++) {
      _clearVec.fromBufferAttribute(pos, i).applyMatrix4(mesh.matrix);
      const dx = _clearVec.x - turretCenterX;
      const dz = _clearVec.z;
      const r = Math.hypot(dx, dz);
      const d = r - trunnionOffset;
      const rise = _clearVec.y + BARREL_RADIUS_M - gunY;
      if (d < 0.3 || r > muzzleReach + 0.1 || rise <= 0) continue;
      const elev = Math.min(CLEARANCE_MAX_ELEV, Math.atan2(rise, d));
      const yaw = Math.atan2(-dz, dx);
      const span = Math.atan2(BARREL_RADIUS_M * 1.5, r) + bucketSize * 0.5;
      const b0 = Math.floor((yaw - span) / bucketSize);
      const b1 = Math.floor((yaw + span) / bucketSize);
      for (let b = b0; b <= b1; b++) {
        const idx = ((b % CLEARANCE_BUCKETS) + CLEARANCE_BUCKETS) % CLEARANCE_BUCKETS;
        if (elev > profile[idx]) profile[idx] = elev;
      }
      any = true;
    }
  });
  return any ? profile : null;
}

/** Barrel elevation (rad, positive = up) a rig needs so its gun clears the hull at turret yaw. */
export function deckClearance(rig, relYaw) {
  const sources = rig?.clearanceSources;
  if (!sources?.length) return 0;
  const bucketSize = (Math.PI * 2) / CLEARANCE_BUCKETS;
  const b = ((Math.floor(relYaw / bucketSize) % CLEARANCE_BUCKETS) + CLEARANCE_BUCKETS) % CLEARANCE_BUCKETS;
  let elev = 0;
  for (const src of sources) {
    if (src.group && !src.group.visible) continue;
    if (src.profile[b] > elev) elev = src.profile[b];
  }
  return elev;
}

function skipMatrixWorldUpdate() {}

/** Shows or hides a tier variant. While hidden, the per-frame matrix pass skips its whole. */
function setPartActive(group, active) {
  group.visible = active;
  const skipping = Object.hasOwn(group, 'updateMatrixWorld');
  if (active && skipping) {
    delete group.updateMatrixWorld;
    group.matrixWorldNeedsUpdate = true;
  } else if (!active && !skipping) {
    group.updateMatrixWorld = skipMatrixWorldUpdate;
  }
}

function getTankGltfLoader(renderer) {
  return getSharedGltfLoader(renderer);
}

/** Longest run of parallel tracks a road may cross and still join up on the far side. */
const MAX_CROSSING_TRACKS = 3;

/**
 * Wraps a road test so level crossings count as road: a rail cell joins the road network when
 * the road runs straight into the track from both sides along the same row or column (the road
 * cell next to the track and the one behind it, on each side). Junctions beside a crossing then
 * keep the arm that continues over the track instead of rounding into a turn.
 * @param {(r: number, c: number) => boolean} isRoadCell road or road bridge (false off the grid)
 * @param {(r: number, c: number) => boolean} isRailCell rail surface (false off the grid)
 * @returns {(r: number, c: number) => boolean}
 */
export function withRailCrossings(isRoadCell, isRailCell) {
  const roadArmBeyond = (r, c, dr, dc) => {
    let rr = r;
    let cc = c;
    for (let i = 0; i < MAX_CROSSING_TRACKS && isRailCell(rr, cc); i++) {
      rr += dr;
      cc += dc;
    }
    return isRoadCell(rr, cc) && isRoadCell(rr + dr, cc + dc);
  };
  return (r, c) =>
    isRoadCell(r, c) ||
    (isRailCell(r, c) &&
      ((roadArmBeyond(r, c, -1, 0) && roadArmBeyond(r, c, 1, 0)) ||
        (roadArmBeyond(r, c, 0, -1) && roadArmBeyond(r, c, 0, 1))));
}

/**
 * Computes road connectivity, 2-lane divider mask, and corner rounding type for a road cell.
 * @param {(r: number, c: number) => boolean} isRoad
 * @param {number} r
 * @param {number} c
 * @param {number} [gridSize=40]
 * @returns {{ roadMask: number, doubleLaneMask: number, cornerType: 'none'|'std'|'wide' }}
 */
export function computeRoadCellMasks(isRoad, r, c, gridSize = 40) {
  const rawN = isRoad(r - 1, c);
  const rawE = isRoad(r, c + 1);
  const rawS = isRoad(r + 1, c);
  const rawW = isRoad(r, c - 1);
  const n = r === 0 ? rawN || rawS : rawN;
  const s = r === gridSize - 1 ? rawS || rawN : rawS;
  const w = c === 0 ? rawW || rawE : rawW;
  const e = c === gridSize - 1 ? rawE || rawW : rawE;
  const roadMask = (n ? 1 : 0) | (e ? 2 : 0) | (s ? 4 : 0) | (w ? 8 : 0);
  const doubleLaneMask =
    (n && e && w && !s && (isRoad(r - 1, c + 1) || isRoad(r - 1, c - 1)) ? 1 : 0) |
    (e && n && s && !w && (isRoad(r - 1, c + 1) || isRoad(r + 1, c + 1)) ? 2 : 0) |
    (s && e && w && !n && (isRoad(r + 1, c + 1) || isRoad(r + 1, c - 1)) ? 4 : 0) |
    (w && n && s && !e && (isRoad(r - 1, c - 1) || isRoad(r + 1, c - 1)) ? 8 : 0);

  let cornerType = 'none';
  const isCorner =
    (n && e && !s && !w) ||
    (n && w && !s && !e) ||
    (s && e && !n && !w) ||
    (s && w && !n && !e);
  if (isCorner) {
    const dr = n ? -1 : 1;
    const dc = e ? 1 : -1;
    const diag = isRoad(r + dr, c + dc);
    if (!diag) {
      cornerType = 'std';
    } else {
      const armV = (r + dr * 2 < 0 || r + dr * 2 >= gridSize) || isRoad(r + dr * 2, c) || isRoad(r + dr * 2, c + dc);
      const armH = (c + dc * 2 < 0 || c + dc * 2 >= gridSize) || isRoad(r, c + dc * 2) || isRoad(r + dr, c + dc * 2);
      if (armV && armH) cornerType = 'wide';
    }
  }
  return { roadMask, doubleLaneMask, cornerType };
}

/**
 * Compute 4-bit neighbor mask (1=N, 2=E, 4=S, 8=W) for a gravel_road cell,
 * continuing straight off the map boundary when approaching an edge.
 * @param {(r: number, c: number) => boolean} isGravelLink
 * @param {number} row
 * @param {number} col
 * @param {number} [rows=40]
 * @param {number} [cols=rows]
 * @returns {number}
 */
export function computeGravelRoadMask(isGravelLink, row, col, rows = 40, cols = rows) {
  const rawN = isGravelLink(row - 1, col);
  const rawE = isGravelLink(row, col + 1);
  const rawS = isGravelLink(row + 1, col);
  const rawW = isGravelLink(row, col - 1);
  const hasN = row === 0 ? rawN || rawS : rawN;
  const hasS = row === rows - 1 ? rawS || rawN : rawS;
  const hasW = col === 0 ? rawW || rawE : rawW;
  const hasE = col === cols - 1 ? rawE || rawW : rawE;
  return (hasN ? 1 : 0) | (hasE ? 2 : 0) | (hasS ? 4 : 0) | (hasW ? 8 : 0);
}

export class ModelFactory extends TextureGenerator {
  /** @param {object} [pregenerated] results of texture-worker.js keyed by generator name;. */
  constructor(renderer, isSoftwareGl, pregenerated = null, options = {}) {
    const headless = Boolean(options.headless);
    super({ maxAnisotropy: renderer?.capabilities?.getMaxAnisotropy?.() ?? 1 });
    this.pregenerated = pregenerated || {};
    this.renderer = renderer;
    this.maxAnisotropy = renderer?.capabilities?.getMaxAnisotropy?.() ?? 1;
    this.isSoftwareGl = isSoftwareGl;
    this.brickModels = options.brickModels || new BrickModels(renderer);
    this.landmarkModels = options.landmarkModels || new LandmarkModels(renderer);
    this.worldObjectModels = options.worldObjectModels || new WorldObjectModels(renderer);
    this.useBlenderBricks = options.useBlenderBricks ?? !isSoftwareGl;
    this.brickModelsPromise = options.brickModelsPromise ?? (
      !headless && this.useBlenderBricks
        ? this.loadTileModels(this.brickModels, () => this.onBrickModelsReady?.())
        : Promise.resolve(false)
    );
    this.concreteModels = options.concreteModels || new ConcreteModels(renderer);
    this.useBlenderConcrete = options.useBlenderConcrete ?? !isSoftwareGl;
    this.concreteModelsPromise = options.concreteModelsPromise ?? (
      !headless && this.useBlenderConcrete
        ? this.loadTileModels(this.concreteModels, () => this.onConcreteModelsReady?.())
        : Promise.resolve(false)
    );
    this.buildingModels = options.buildingModels || new BuildingModels(renderer);
    this.useBlenderBuildings = options.useBlenderBuildings ?? !isSoftwareGl;
    this.buildingModelsPromise = options.buildingModelsPromise ?? (
      !headless && this.useBlenderBuildings
        ? this.loadTileModels(this.buildingModels, () => this.onBuildingModelsReady?.())
        : Promise.resolve(false)
    );
    this.hqModels = options.hqModels || new HqModels(renderer);
    // HQ bases, arena props and rail stock exist only as GLBs: they load on every renderer,
    // software GL included (Draco and KTX2 decode on the CPU).
    this.hqModelsPromise = options.hqModelsPromise ?? (
      !headless
        ? this.loadTileModels(this.hqModels)
        : Promise.resolve(false)
    );
    this.shipModels = new ShipModels(renderer, headless);
    this.propModels = options.propModels || new PropModels(renderer);
    this.propModelsPromise = options.propModelsPromise ?? (
      !headless
        ? this.loadTileModels(this.propModels)
        : Promise.resolve(false)
    );
    this.tacticalModels = options.tacticalModels || new TacticalModels(renderer);
    this.tacticalModelsPromise = options.tacticalModelsPromise ?? (
      !headless
        ? this.loadTileModels(this.tacticalModels)
        : Promise.resolve(false)
    );
    if (!headless) {
      this.groundTex = this.generated('createGroundTexture');
      this.iceTex = this.generated('createIceTextures');
      this.waterTex = this.generated('createWaterTextures');
      this.shadowTex = this.generated('createShadowTexture');
    } else {
      this.shadowTex = null;
    }
    this.powerUpTexCache = new Map();
    this.glbTankParts = new Map();
    this.playerGlbParts = null;
    this.pendingPlayerRigs = [];
    this.playerClearance = null;
    this.pendingEnemyRigs = new Map();
    this.onModelReady = null;
    this.glbClassesByUrl = new Map();
    Object.entries(GLB_TANK_MODELS).forEach(([enemyClass, cfg]) => {
      this.glbClassesByUrl.set(cfg.url, [...(this.glbClassesByUrl.get(cfg.url) || []), enemyClass]);
    });
    this.glbRequestedUrls = new Set();
    this.glbLoadPromises = new Map();
    this.glbTurretParts = new Map();
    this.pendingTurretRigs = new Map();
    this.glbTurretRequestedUrls = new Set();
    this.playerRadarGlbParts = null;
    this.pendingPlayerRadarRigs = [];
    this.playerGlbPromise = options.playerGlbPromise ?? (
      !headless && !isSoftwareGl ? this.loadPlayerGlbModel() : Promise.resolve()
    );
    this.playerRadarGlbPromise = options.playerRadarGlbPromise ?? (
      !headless && !isSoftwareGl ? this.loadPlayerRadarGlbModel() : Promise.resolve()
    );
    if (!headless && !isSoftwareGl) this.loadMissileGlbModel();
    if (options.loadGlbTankModel) {
      this.loadGlbTankModel = options.loadGlbTankModel;
    }
    if (options.ensureEnemyModels) {
      this.ensureEnemyModels = options.ensureEnemyModels;
    }
  }

  /** Result of a texture generator: precomputed by the worker when available, else built now. */
  generated(name) {
    const pre = this.pregenerated[name];
    if (pre) {
      delete this.pregenerated[name];
      return pre;
    }
    return this[name]();
  }

  /** Quality switches that take effect the next time the affected materials are built. */
  setQuality({ physicalWater = true } = {}) {
    if (this.physicalWater === physicalWater) return;
    this.physicalWater = physicalWater;
    this.waterMat = null;
    this.iceMat = null;
  }

  /** Starts loading the GLBs of the given enemy classes (no-op for loaded or loading ones). */
  ensureEnemyModels(enemyClasses) {
    if (this.isSoftwareGl) return Promise.resolve([]);
    const promises = [];
    for (const enemyClass of enemyClasses) {
      const url = GLB_TANK_MODELS[enemyClass]?.url;
      if (!url) continue;
      if (!this.glbRequestedUrls.has(url)) {
        this.glbRequestedUrls.add(url);
        this.glbLoadPromises.set(
          url,
          this.loadGlbTankModel(this.glbClassesByUrl.get(url), url)
        );
      }
      const pending = this.glbLoadPromises.get(url);
      if (pending) promises.push(pending);
    }
    return Promise.all(promises);
  }

  /** Releases cached GLB geometries/textures/materials for enemy classes not used on the active map. */
  pruneEnemyModels(keepEnemyClasses = []) {
    if (!this.glbTankParts || this.glbTankParts.size === 0) return 0;
    const keepUrls = new Set();
    for (const enemyClass of keepEnemyClasses) {
      const url = GLB_TANK_MODELS[enemyClass]?.url;
      if (url) keepUrls.add(url);
    }

    const disposePartsList = (meshes) => {
      if (!Array.isArray(meshes)) return;
      for (const mesh of meshes) {
        mesh?.geometry?.dispose?.();
        const mats = Array.isArray(mesh?.material) ? mesh.material : [mesh?.material];
        for (const mat of mats) {
          if (!mat) continue;
          mat.map?.dispose?.();
          mat.normalMap?.dispose?.();
          mat.roughnessMap?.dispose?.();
          mat.metalnessMap?.dispose?.();
          mat.dispose?.();
        }
      }
    };

    let pruned = 0;
    for (const [enemyClass, classParts] of [...this.glbTankParts.entries()]) {
      const url = GLB_TANK_MODELS[enemyClass]?.url;
      if (url && keepUrls.has(url)) continue;
      disposePartsList(classParts?.hull);
      disposePartsList(classParts?.turret);
      disposePartsList(classParts?.gun);
      if (Array.isArray(classParts?.turrets)) {
        for (const entry of classParts.turrets) {
          disposePartsList(entry?.turret);
          disposePartsList(entry?.gun);
        }
      }
      this.glbTankParts.delete(enemyClass);
      if (url) {
        this.glbRequestedUrls?.delete(url);
        this.glbLoadPromises?.delete(url);
      }
      pruned += 1;
    }
    return pruned;
  }

  /** Loads Blender tile models; tiles keep their procedural version if the asset is unavailable. */
  loadTileModels(models, onReady) {
    return models.load()
      .then(ready => {
        if (ready) onReady?.();
        return Boolean(ready);
      })
      .catch(error => {
        console.warn(`${models.prefix} models unavailable; using procedural fallback.`, error);
        return false;
      });
  }

  /** Resolves once the player GLB, brick and concrete models, requested enemy GLBs, and optional sector landmarks settle. */
  waitForModels(enemyClasses = [], options = {}) {
    // HQ bases, arena props and rail stock exist only as GLBs, so every renderer waits for them.
    const tasks = [this.hqModelsPromise, this.propModelsPromise, this.tacticalModelsPromise];
    if (options.ships) tasks.push(this.shipModels.load());
    if (this.isSoftwareGl) return Promise.all(tasks);
    tasks.push(
      this.playerGlbPromise,
      this.playerRadarGlbPromise,
      this.brickModelsPromise,
      this.concreteModelsPromise,
      this.buildingModelsPromise,
      this.ensureEnemyModels(enemyClasses),
    );
    // `options.landmarks`: the sector's landmark kinds (only their GLB packs load), or true for every pack.
    const landmarkKinds = Array.isArray(options.landmarks) ? options.landmarks : options.landmarks ? undefined : [];
    if (landmarkKinds?.length !== 0 && this.landmarkModels?.ensureLoaded) {
      tasks.push(this.landmarkModels.ensureLoaded(landmarkKinds));
    }
    if (options.structures?.length && this.worldObjectModels?.ensureLoaded) {
      tasks.push(this.worldObjectModels.ensureLoaded(options.structures));
    }
    return Promise.all(tasks);
  }

  loadPlayerGlbModel() {
    return new Promise((resolve) => {
      getTankGltfLoader(this.renderer).load(
        resolvePublicUrl(PLAYER_GLB_MODEL.url),
        (gltf) => {
          gltf.scene.updateMatrixWorld(true);
          const parts = new Map();
          gltf.scene.traverse((node) => {
            if (!node.isMesh) return;
            const mesh = node.clone();
            if (node.name === 'Turret_Base') {
              mesh.geometry = stripTurretMastAndAntennas(mesh.geometry);
            }
            node.matrixWorld.decompose(mesh.position, mesh.quaternion, mesh.scale);
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            addBakedGlow(mesh.material, PLAYER_GLB_MODEL.glow);
            completeGearAttributes(mesh.geometry);
            parts.set(node.name, mesh);
          });
          this.playerGlbParts = parts;
          const cfg = PLAYER_GLB_MODEL;
          const pivotX = PLAYER_BARREL_BASE_Z / cfg.scale;
          const muzzleX = Math.max(...cfg.muzzleX);
          this.playerClearance = new Map();
          parts.forEach((mesh, name) => {
            if (!/^(Hull_Base|CH\d|F\d|E\d|A\d_Hull)/.test(name)) return;
            const profile = buildClearanceProfile([mesh], cfg.gunY, muzzleX, pivotX);
            if (profile) this.playerClearance.set(name, profile);
          });
          this.pendingPlayerRigs.forEach((rig) => this.applyPlayerGlb(rig));
          this.pendingPlayerRigs = [];
          this.onModelReady?.('player');
          resolve();
        },
        undefined,
        (err) => {
          this.pendingPlayerRigs = [];
          console.warn('Player tank GLB unavailable, using procedural rig.', err);
          resolve();
        }
      );
    });
  }

  /** Flight-model ATGMs; projectile visuals use the procedural airframes until this resolves. */
  loadMissileGlbModel() {
    if (missileGlbRequested) return;
    missileGlbRequested = true;
    getTankGltfLoader(this.renderer).load(
      resolvePublicUrl('./models/missiles.glb'),
      (gltf) => useMissileGlb(gltf.scene),
      undefined,
      (err) => console.warn('[models] missiles.glb failed to load, keeping procedural missiles', err)
    );
  }

  loadPlayerRadarGlbModel() {
    return new Promise((resolve) => {
      getTankGltfLoader(this.renderer).load(
        resolvePublicUrl(PLAYER_GLB_MODEL.radarUrl),
        (gltf) => {
          gltf.scene.updateMatrixWorld(true);
          const parts = new Map();
          for (let i = 1; i <= 5; i += 1) {
            const key = `R${i}`;
            const node = gltf.scene.getObjectByName(key);
            if (!node) continue;
            const clone = node.clone(true);
            clone.traverse((child) => {
              if (!child.isMesh) return;
              child.castShadow = true;
              child.receiveShadow = true;
              addBakedGlow(child.material, PLAYER_GLB_MODEL.glow);
            });
            parts.set(key, clone);
          }
          this.playerRadarGlbParts = parts;
          this.pendingPlayerRadarRigs.forEach((rig) => this.applyPlayerRadarGlb(rig));
          this.pendingPlayerRadarRigs = [];
          this.onModelReady?.('player_radar');
          resolve();
        },
        undefined,
        (err) => {
          this.pendingPlayerRadarRigs = [];
          console.warn('Player radar GLB unavailable.', err);
          resolve();
        }
      );
    });
  }

  applyPlayerRadarGlb(rig) {
    if (!rig?.radarGroups || !this.playerRadarGlbParts) return;
    const cfg = PLAYER_GLB_MODEL;
    const s = cfg.scale;
    const turretY = cfg.turretY * s;
    rig.radarGroups.forEach((g, i) => {
      g.children.slice().forEach((c) => {
        disposeOwned(c);
        g.remove(c);
      });
      const obj = this.playerRadarGlbParts.get(`R${i + 1}`)?.clone(true);
      if (!obj) return;
      const group = new THREE.Group();
      group.rotation.y = -Math.PI / 2;
      group.scale.setScalar(s);
      group.position.set(0, -turretY, 0);
      group.add(obj);
      g.add(group);
    });
  }

  applyPlayerGlb(rig) {
    const cfg = PLAYER_GLB_MODEL;
    const parts = this.playerGlbParts;
    const s = cfg.scale;
    const turretY = cfg.turretY * s;
    const gunY = cfg.gunY * s;
    const gunZ = PLAYER_BARREL_BASE_Z;
    rig.gear = createGearUniforms(s);
    const part = (name) => {
      const mesh = parts.get(name)?.clone();
      if (mesh && hasGearData(mesh.geometry)) {
        mesh.material = markMaterialOwned(
          addGearMotion(addBakedGlow(mesh.material.clone(), cfg.glow), rig.gear)
        );
      }
      return mesh;
    };
    const wrap = (names, offsetY = 0, offsetZ = 0) => {
      const group = new THREE.Group();
      group.rotation.y = -Math.PI / 2;
      group.scale.setScalar(s);
      group.position.set(0, offsetY, offsetZ);
      names.forEach((name) => {
        const mesh = part(name);
        if (mesh) group.add(mesh);
      });
      return group;
    };
    const drop = (parent, child) => {
      disposeOwned(child);
      parent.remove(child);
    };
    const refill = (group, child) => {
      group.children.slice().forEach((c) => drop(group, c));
      group.add(child);
    };

    const hullTierGroups = new Set([
      ...rig.chassisGroups,
      ...rig.frameHullGroups,
      ...rig.engineGroups,
      ...rig.hullArmorGroups,
    ]);
    rig.hull.children.filter((c) => !hullTierGroups.has(c)).forEach((c) => drop(rig.hull, c));
    rig.hull.add(wrap(['Hull_Base']));
    rig.chassisGroups.forEach((g, i) => {
      refill(g, wrap([`CH${i + 1}`]));
    });
    rig.frameHullGroups.forEach((g, i) => refill(g, wrap([`F${i + 1}`])));
    rig.engineGroups.forEach((g, i) => refill(g, wrap([`E${i + 1}`, ...(i === 3 ? ['E4_Rotor'] : [])])));
    rig.hullArmorGroups.forEach((g, i) => refill(g, wrap([`A${i + 1}_Hull`])));
    const apsWrap = wrap(['APS_Pod_0', 'APS_Pod_1', 'APS_Pod_2', 'APS_Pod_3']);
    rig.hull.add(apsWrap);
    rig.apsPods = [...apsWrap.children];
    rig.engineFan = rig.engineGroups[3].children[0].children.find((m) => m.name === 'E4_Rotor') || null;

    const turretKeep = new Set([...rig.turretArmorGroups, ...(rig.radarGroups || []), rig.barrelPivot]);
    rig.turret.children.filter((c) => !turretKeep.has(c)).forEach((c) => drop(rig.turret, c));
    rig.turret.position.set(0, turretY, 0);
    const turretWrap = wrap(
      [
        'Turret_Base',
        'Missile_Pod',
        'Missile_Warhead_0',
        'Missile_Warhead_1',
        'Recon_Bay',
        'Recon_Drone_Docked',
        'Smoke_Launcher',
      ],
      -turretY
    );
    rig.turret.add(turretWrap);
    const turretPart = (name) => turretWrap.children.find((m) => m.name === name) || null;
    rig.missilePod = turretPart('Missile_Pod');
    rig.reconBay = turretPart('Recon_Bay');
    rig.reconDroneDocked = turretPart('Recon_Drone_Docked');
    rig.smokeLauncher = turretPart('Smoke_Launcher');
    rig.missileWarheads = turretWrap.children.filter((m) => m.name.startsWith('Missile_Warhead'));
    rig.turretArmorGroups.forEach((g, i) => refill(g, wrap([`A${i + 1}_Turret`], -turretY)));

    const gunKeep = new Set([...rig.cannonGroups, rig.muzzleFlash]);
    rig.barrelPivot.children.filter((c) => !gunKeep.has(c)).forEach((c) => drop(rig.barrelPivot, c));
    rig.barrelPivot.position.set(0, gunY - turretY, gunZ);
    rig.barrelPivot.add(wrap(['Gun_Base'], -gunY, -gunZ));
    rig.cannonGroups.forEach((g, i) => {
      if (i < 4) refill(g, wrap([`C${i + 1}`], -gunY, -gunZ));
    });
    const c5 = rig.cannonGroups[4];
    refill(c5, wrap(['C5_Housing'], -gunY, -gunZ));
    rig.c5Barrels = ['C5_Barrel_R', 'C5_Barrel_L'].map((name) => {
      const recoilGroup = new THREE.Group();
      recoilGroup.add(wrap([name], -gunY, -gunZ));
      c5.add(recoilGroup);
      return recoilGroup;
    });
    rig.flashOffsets = cfg.muzzleX.map((x) => x * s - gunZ);

    const clearance = this.playerClearance || new Map();
    const source = (group, name) => (clearance.has(name) ? { group, profile: clearance.get(name) } : null);
    rig.clearanceSources = [
      source(null, 'Hull_Base'),
      ...rig.chassisGroups.map((g, i) => source(g, `CH${i + 1}`)),
      ...rig.frameHullGroups.map((g, i) => source(g, `F${i + 1}`)),
      ...rig.engineGroups.map((g, i) => source(g, `E${i + 1}`)),
      ...rig.hullArmorGroups.map((g, i) => source(g, `A${i + 1}_Hull`)),
    ].filter(Boolean);
  }

  loadGlbTankModel(enemyClasses, url) {
    return new Promise((resolve) => {
      getTankGltfLoader(this.renderer).load(
        resolvePublicUrl(url),
        (gltf) => {
        gltf.scene.updateMatrixWorld(true);
        const rawMeshes = [];
        gltf.scene.traverse((node) => {
          if (!node.isMesh) return;
          const mesh = node.clone();
          node.matrixWorld.decompose(mesh.position, mesh.quaternion, mesh.scale);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          completeGearAttributes(mesh.geometry);
          rawMeshes.push(mesh);
        });
        enemyClasses.forEach((enemyClass) => {
          const cfg = GLB_TANK_MODELS[enemyClass];
          rawMeshes.forEach((m) => addBakedGlow(m.material, cfg.glow));
          let classParts;
          if (cfg.turrets?.length) {
            const hullMeshes = mergePivotGroup(
              rawMeshes.filter((m) => !m.name.startsWith('Turret') && !m.name.startsWith('Gun')).map((m) => m.clone())
            );
            const turretEntries = cfg.turrets.map((tCfg) => ({
              turret: mergePivotGroup(
                rawMeshes.filter((m) => m.name.startsWith(tCfg.turretPrefix)).map((m) => m.clone())
              ),
              gun: mergePivotGroup(
                rawMeshes.filter((m) => m.name.startsWith(tCfg.gunPrefix)).map((m) => m.clone())
              ),
              clearance: buildClearanceProfile(
                hullMeshes,
                tCfg.gunY ?? cfg.gunY,
                Math.abs(tCfg.muzzleX - tCfg.pivotX),
                Math.abs(tCfg.gunX - tCfg.pivotX),
                tCfg.pivotX
              ),
            }));
            classParts = {
              hull: hullMeshes,
              turret: turretEntries[0]?.turret || [],
              gun: turretEntries[0]?.gun || [],
              turrets: turretEntries,
              clearance: null,
            };
          } else {
            const hullMeshes = mergePivotGroup(
              rawMeshes.filter((m) => !m.name.startsWith('Turret') && !m.name.startsWith('Gun')).map((m) => m.clone())
            );
            const turretMeshes = mergePivotGroup(
              rawMeshes.filter((m) => m.name.startsWith('Turret')).map((m) => m.clone())
            );
            const gunMeshes = mergePivotGroup(
              rawMeshes.filter((m) => m.name.startsWith('Gun')).map((m) => m.clone())
            );
            classParts = {
              hull: hullMeshes,
              turret: turretMeshes,
              gun: gunMeshes,
              clearance: buildClearanceProfile(
                hullMeshes,
                cfg.gunY,
                cfg.muzzleX,
                (cfg.barrelBaseZ ?? ENEMY_BARREL_BASE_Z) / cfg.scale
              ),
            };
          }
          this.glbTankParts.set(enemyClass, classParts);
          (this.pendingEnemyRigs.get(enemyClass) || []).forEach((rig) => this.applyGlbTankModel(enemyClass, rig));
          this.pendingEnemyRigs.delete(enemyClass);
          this.onModelReady?.(enemyClass);
        });
        resolve();
      },
      undefined,
      (err) => {
        enemyClasses.forEach((enemyClass) => this.pendingEnemyRigs.delete(enemyClass));
        console.warn(`${enemyClasses.join(', ')} tank GLB unavailable, using procedural rig.`, err);
        resolve();
      }
    );
    });
  }

  applyGlbTankModel(enemyClass, rig) {
    const { hull, turret, barrelPivot, muzzleFlash } = rig;
    const cfg = GLB_TANK_MODELS[enemyClass];
    const parts = this.glbTankParts.get(enemyClass);
    const s = cfg.scale;
    const turretY = cfg.turretY * s;
    const gunY = cfg.gunY * s;
    const gunZ = cfg.barrelBaseZ ?? ENEMY_BARREL_BASE_Z;
    const stealthMaterials = cfg.stealth ? [] : null;
    const fadeMaterials = [];
    const gear = createGearUniforms(s);
    rig.gear = gear;
    const wrap = (meshes, offsetY, offsetZ, bakedDir = 1) => {
      const group = new THREE.Group();
      group.rotation.y = -bakedDir * (Math.PI / 2);
      group.scale.setScalar(s);
      group.position.set(0, offsetY, offsetZ);
      meshes.forEach((mesh) => {
        const copy = mesh.clone();
        const gearMesh = hasGearData(copy.geometry);
        copy.material = markMaterialOwned(addBakedGlow(copy.material.clone(), cfg.glow));
        if (gearMesh) addGearMotion(copy.material, gear);
        if (stealthMaterials) {
          copy.material.transparent = true;
          copy.material.opacity = 0.22;
          copy.castShadow = false;
          stealthMaterials.push(copy.material);
        } else {
          copy.material.opacity = 1.0;
        }
        fadeMaterials.push(copy.material);
        group.add(copy);
      });
      return group;
    };

    hull.children.forEach(disposeOwned);
    hull.clear();
    hull.add(wrap(parts.hull, 0, 0));

    if (cfg.turrets?.length && parts.turrets?.length && rig.turrets?.length) {
      cfg.turrets.forEach((tCfg, idx) => {
        const slot = rig.turrets[idx];
        const tParts = parts.turrets[idx];
        if (!slot || !tParts) return;
        const bakedDir = tCfg.bakedDir ?? 1;
        const slotTurretY = (tCfg.turretY ?? cfg.turretY) * s;
        const slotGunY = (tCfg.gunY ?? cfg.gunY) * s;
        const pivotZ = tCfg.pivotX * s;
        const baseBarrelZ = Math.abs(tCfg.gunX - tCfg.pivotX) * s;
        const muzzleLocalZ = Math.abs(tCfg.muzzleX - tCfg.gunX) * s;

        slot.turret.children.filter((c) => c !== slot.barrelPivot).forEach(disposeOwned);
        slot.barrelPivot.children.filter((c) => c !== slot.muzzleFlash).forEach(disposeOwned);
        slot.turret.children.filter((c) => c !== slot.barrelPivot).forEach((c) => slot.turret.remove(c));
        slot.barrelPivot.children.filter((c) => c !== slot.muzzleFlash).forEach((c) => slot.barrelPivot.remove(c));

        slot.pivotZ = pivotZ;
        slot.turretY = slotTurretY;
        slot.baseBarrelZ = baseBarrelZ;
        slot.muzzleDist = baseBarrelZ + muzzleLocalZ;
        slot.defaultYawOffset = tCfg.defaultYawOffset ?? 0;
        slot.clearanceSources = tParts.clearance ? [{ group: null, profile: tParts.clearance }] : [];

        const hullYaw = hull.rotation.y || 0;
        slot.turret.position.set(Math.sin(hullYaw) * pivotZ, slotTurretY, Math.cos(hullYaw) * pivotZ);
        slot.barrelPivot.position.set(0, slotGunY - slotTurretY, baseBarrelZ);
        slot.turret.add(wrap(tParts.turret, -slotTurretY, -bakedDir * tCfg.pivotX * s, bakedDir));
        slot.barrelPivot.add(wrap(tParts.gun, -slotGunY, -bakedDir * tCfg.gunX * s, bakedDir));
        slot.muzzleFlash.position.set(0, 0, muzzleLocalZ);
      });
      rig.muzzleDist = rig.turrets[0].muzzleDist;
      rig.radarDish = null;
      rig.missileMounts = null;
      rig.clearanceSources = [];
      rig.fadeMaterials = fadeMaterials;
      if (rig.root.userData) delete rig.root.userData.damageTier;
      return;
    }

    turret.children.filter((c) => c !== barrelPivot).forEach(disposeOwned);
    barrelPivot.children.filter((c) => c !== muzzleFlash).forEach(disposeOwned);
    turret.children.filter((c) => c !== barrelPivot).forEach((c) => turret.remove(c));
    barrelPivot.children.filter((c) => c !== muzzleFlash).forEach((c) => barrelPivot.remove(c));

    turret.position.set(0, turretY, 0);
    barrelPivot.position.set(0, gunY - turretY, gunZ);
    const turretWrap = wrap(parts.turret, -turretY, 0);
    turret.add(turretWrap);
    barrelPivot.add(wrap(parts.gun, -gunY, -gunZ));
    muzzleFlash.position.set(0, ((cfg.muzzleY ?? cfg.gunY) - cfg.gunY) * s, cfg.muzzleX * s - gunZ);
    rig.radarDish = turretWrap.children.find((m) => m.name === 'Turret_Dish') || null;
    if (stealthMaterials) {
      if (rig.stealthMaterials) {
        rig.stealthMaterials.splice(0, rig.stealthMaterials.length, ...stealthMaterials);
      } else {
        rig.stealthMaterials = stealthMaterials;
      }
    }
    rig.fadeMaterials = fadeMaterials;
    if (rig.root.userData) delete rig.root.userData.damageTier;
    rig.muzzleDist = cfg.muzzleX * s;
    rig.missileMounts = cfg.missileMounts
      ? cfg.missileMounts.map(([fwd, left]) => ({ forward: fwd * s, left: left * s }))
      : null;
    rig.clearanceSources = parts.clearance ? [{ group: null, profile: parts.clearance }] : [];
  }

  createDefenseTurretRig(turretType = 'CANNON') {
    const root = new THREE.Group();
    const hull = new THREE.Group();
    const turret = new THREE.Group();
    const barrelPivot = new THREE.Group();
    turret.position.set(0, 0.62, 0);
    // Minimal placeholder while turret_*.glb loads
    const placeholder = new THREE.Mesh(
      this.sharedGeometry('BoxGeometry', 1.1, 0.5, 1.1),
      new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.7, metalness: 0.4 })
    );
    placeholder.position.y = 0.25;
    hull.add(placeholder);
    turret.add(barrelPivot);

    root.add(hull);
    root.add(turret);

    // Health bar above turret
    const hpBarBg = new THREE.Mesh(
      new THREE.BoxGeometry(1.2, 0.1, 0.04),
      new THREE.MeshBasicMaterial({ color: 0x111827 })
    );
    hpBarBg.position.set(0, 1.45, 0);

    const hpBarFill = new THREE.Mesh(
      new THREE.BoxGeometry(1.18, 0.08, 0.05),
      new THREE.MeshBasicMaterial({ color: 0x22c55e })
    );
    hpBarFill.position.set(0, 1.45, 0.01);
    root.add(hpBarBg);
    root.add(hpBarFill);

    markOwned(root);
    const rig = {
      root,
      hull,
      turret,
      barrelPivot,
      hpBarBg,
      hpBarFill,
      muzzleDist: turretType === 'HOWITZER' ? 1.4 : turretType === 'MLRS' ? 1.4 : 1.6,
    };

    if (this.glbTurretParts.has(turretType)) {
      this.applyGlbDefenseTurretModel(turretType, rig);
    } else if (!this.isSoftwareGl) {
      const pending = this.pendingTurretRigs.get(turretType) || [];
      pending.push(rig);
      this.pendingTurretRigs.set(turretType, pending);
      this.loadDefenseTurretGlbModel(turretType);
    }

    return rig;
  }

  loadDefenseTurretGlbModel(turretType) {
    const cfg = GLB_DEFENSE_TURRETS[turretType];
    if (!cfg || this.glbTurretRequestedUrls.has(cfg.url)) return;
    this.glbTurretRequestedUrls.add(cfg.url);

    getTankGltfLoader(this.renderer).load(
      resolvePublicUrl(cfg.url),
      (gltf) => {
        gltf.scene.updateMatrixWorld(true);
        const parts = { hull: [], turret: [], gun: [] };
        gltf.scene.traverse((node) => {
          if (!node.isMesh) return;
          const mesh = node.clone();
          node.matrixWorld.decompose(mesh.position, mesh.quaternion, mesh.scale);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
          for (const mat of mats) applyPropMicroFinish(mat);
          if (node.name.startsWith('Turret')) parts.turret.push(mesh);
          else if (node.name.startsWith('Gun')) parts.gun.push(mesh);
          else parts.hull.push(mesh);
        });
        this.glbTurretParts.set(turretType, parts);
        const pending = this.pendingTurretRigs.get(turretType) || [];
        pending.forEach((rig) => this.applyGlbDefenseTurretModel(turretType, rig));
        this.pendingTurretRigs.delete(turretType);
      },
      undefined,
      (err) => {
        this.pendingTurretRigs.delete(turretType);
        console.warn(`Defense turret GLB ${turretType} unavailable, using procedural rig.`, err);
      }
    );
  }

  applyGlbDefenseTurretModel(turretType, rig) {
    const { hull, turret, barrelPivot } = rig;
    const parts = this.glbTurretParts.get(turretType);
    if (!parts) return;

    hull.children.forEach(disposeOwned);
    turret.children.filter((c) => c !== barrelPivot).forEach(disposeOwned);
    barrelPivot.children.forEach(disposeOwned);
    hull.clear();
    turret.children.filter((c) => c !== barrelPivot).forEach((c) => turret.remove(c));
    barrelPivot.clear();

    const wrap = (meshes, offsetY = 0) => {
      const group = new THREE.Group();
      group.rotation.y = -Math.PI / 2;
      group.position.set(0, offsetY, 0);
      meshes.forEach((mesh) => {
        group.add(mesh.clone());
      });
      return group;
    };

    turret.position.set(0, 0.62, 0);
    barrelPivot.position.set(0, 0, 0);
    hull.add(wrap(parts.hull, 0));
    turret.add(wrap(parts.turret, -0.62));
    barrelPivot.add(wrap(parts.gun, -0.62));
  }

  createGroundDecalMesh(span) {
    const size = this.isSoftwareGl ? 512 : 1024;
    const px = size / span;
    const rand = mulberry32(7777);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');
    const TAU = Math.PI * 2;

    for (let i = 0; i < 70; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = (2 + rand() * 6) * px;
      const dust = rand() < 0.45;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, dust ? 'rgba(120, 130, 150, 0.09)' : 'rgba(64, 48, 32, 0.16)');
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }

    const gauge = 0.95 * px;
    for (let t = 0; t < 14; t++) {
      const x = rand() * size;
      const y = rand() * size;
      const heading = Math.floor(rand() * 4) * (Math.PI / 2);
      const steps = 40 + Math.floor(rand() * 60);
      ctx.lineWidth = 0.32 * px;
      ctx.strokeStyle = 'rgba(4, 6, 10, 0.42)';
      ctx.setLineDash([0.12 * px, 0.1 * px]);
      for (const side of [-1, 1]) {
        let sx = x;
        let sy = y;
        let h = heading;
        const r2 = mulberry32(t * 97 + 13);
        ctx.beginPath();
        ctx.moveTo(sx + Math.cos(h + Math.PI / 2) * gauge * side, sy + Math.sin(h + Math.PI / 2) * gauge * side);
        for (let s = 0; s < steps; s++) {
          if (r2() < 0.06) h += (r2() < 0.5 ? -1 : 1) * (Math.PI / 2) * 0.25;
          sx += Math.cos(h) * px * 0.6;
          sy += Math.sin(h) * px * 0.6;
          ctx.lineTo(sx + Math.cos(h + Math.PI / 2) * gauge * side, sy + Math.sin(h + Math.PI / 2) * gauge * side);
        }
        ctx.stroke();
      }
      ctx.setLineDash([]);
    }

    for (let i = 0; i < 22; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = (0.6 + rand() * 1.4) * px;
      const burn = ctx.createRadialGradient(x, y, 0, x, y, r * 2.2);
      burn.addColorStop(0, 'rgba(2, 2, 4, 0.55)');
      burn.addColorStop(0.45, 'rgba(10, 8, 8, 0.3)');
      burn.addColorStop(1, 'rgba(10, 8, 8, 0)');
      ctx.fillStyle = burn;
      ctx.fillRect(x - r * 2.2, y - r * 2.2, r * 4.4, r * 4.4);
      ctx.strokeStyle = 'rgba(110, 120, 140, 0.08)';
      for (let k = 0; k < 5; k++) {
        const a0 = rand() * TAU;
        ctx.lineWidth = (0.06 + rand() * 0.1) * px;
        ctx.beginPath();
        ctx.arc(x, y, r * (0.9 + rand() * 0.25), a0, a0 + 0.4 + rand() * 0.8);
        ctx.stroke();
      }
      for (let k = 0; k < 14; k++) {
        const a = rand() * TAU;
        const d = r * (1.1 + rand() * 1.4);
        ctx.fillStyle = 'rgba(6, 6, 8, 0.45)';
        ctx.fillRect(x + Math.cos(a) * d, y + Math.sin(a) * d, 0.1 * px, 0.1 * px);
      }
    }

    for (let i = 0; i < 12; i++) {
      const x = rand() * size;
      const y = rand() * size;
      const rx = (0.4 + rand() * 0.9) * px;
      const ry = rx * (0.5 + rand() * 0.4);
      const a = rand() * Math.PI;
      ctx.fillStyle = 'rgba(2, 3, 6, 0.4)';
      ctx.beginPath();
      ctx.ellipse(x, y, rx, ry, a, 0, TAU);
      ctx.fill();
      ctx.strokeStyle = 'rgba(90, 70, 140, 0.16)';
      ctx.lineWidth = 0.06 * px;
      ctx.beginPath();
      ctx.ellipse(x, y, rx * 0.8, ry * 0.8, a, 0, TAU);
      ctx.stroke();
    }

    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAnisotropy;
    tex.needsUpdate = true;
    const mesh = new THREE.Mesh(
      new THREE.PlaneGeometry(span, span),
      new THREE.MeshStandardMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        roughness: 0.9,
        metalness: 0,
        polygonOffset: true,
        polygonOffsetUnits: -0.5,
      })
    );
    mesh.position.z = 0.004;
    mesh.receiveShadow = true;
    return mesh;
  }

  updateAnimatedTextures(dt) {
    const water = this.waterTex;
    if (water) {
      water.color.offset.x = (water.color.offset.x + dt * 0.012) % 1;
      water.color.offset.y = (water.color.offset.y + dt * 0.02) % 1;
      water.normal.offset.x = (water.normal.offset.x - dt * 0.03) % 1;
      water.normal.offset.y = (water.normal.offset.y + dt * 0.045) % 1;
    }
    if (this.repairZoneTex) {
      this.repairZoneTex.rotation = (this.repairZoneTex.rotation - dt * 0.08) % (Math.PI * 2);
    }
  }

  /**
   * Creates a minimal tank rig skeleton (with a single placeholder box while GLB 3D models download).
   */
  createLoadingTankRig({ isPlayer = false, enemyClass = null, skeletonOnly = false } = {}) {
    const root = new THREE.Group();
    const hull = new THREE.Group();
    const turret = new THREE.Group();
    const barrelPivot = new THREE.Group();

    const isBoss =
      enemyClass === EnemyClass.BOSS_MAMMOTH ||
      enemyClass === EnemyClass.BOSS_HYDRA ||
      enemyClass === EnemyClass.BOSS_INFERNO ||
      enemyClass === EnemyClass.BOSS_TITAN;

    const scale = isBoss
      ? 1.48
      : enemyClass === EnemyClass.SCOUT || enemyClass === EnemyClass.KAMIKAZE
      ? 0.86
      : 1.0;

    // Ground shadow plane
    const shadowMat = new THREE.MeshBasicMaterial({
      map: this.shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: 0.55,
    });
    const shadowMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(2.4 * scale, 2.6 * scale),
      shadowMat
    );
    shadowMesh.rotation.x = -Math.PI / 2;
    shadowMesh.position.y = 0.02;
    root.add(shadowMesh);

    let holoStealthMaterials = null;
    let holoFadeMaterials = null;

    if (!skeletonOnly) {
      const holoMat = new THREE.MeshStandardMaterial({
        color: 0x0f2b3c,
        roughness: 0.35,
        metalness: 0.7,
        transparent: true,
        opacity: 0.58,
        emissive: 0x0284c7,
        emissiveIntensity: 0.35,
      });
      if (!isPlayer) {
        holoFadeMaterials = [holoMat];
        if (enemyClass === EnemyClass.STEALTH) {
          holoStealthMaterials = [holoMat];
        }
      }
      const placeholder = new THREE.Mesh(new THREE.BoxGeometry(1.2 * scale, 0.5 * scale, 1.8 * scale), holoMat);
      placeholder.position.y = 0.3 * scale;
      placeholder.castShadow = true;
      hull.add(placeholder);
    }
    root.add(hull);

    // Turret & Gun Barrel
    turret.position.set(0, 0.46 * scale, 0);
    barrelPivot.position.set(0, 0.14 * scale, 0.55 * scale);

    const flashMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0,
    });
    const muzzleFlash = new THREE.Mesh(new THREE.SphereGeometry(0.22 * scale, 8, 8), flashMat);
    muzzleFlash.visible = false;
    muzzleFlash.castShadow = false;
    muzzleFlash.receiveShadow = false;
    muzzleFlash.position.set(0, 0, 1.35 * scale);
    barrelPivot.add(muzzleFlash);
    turret.add(barrelPivot);
    root.add(turret);

    let turrets = null;
    let hpBarBg = null;
    let hpBarFill = null;

    if (!isPlayer) {
      // Enemy HP bar meshes
      const hpBgMat = new THREE.MeshBasicMaterial({
        color: 0x0f172a,
        transparent: true,
        opacity: 0.85,
        depthTest: false,
      });
      hpBarBg = new THREE.Mesh(new THREE.PlaneGeometry(1.2 * scale, 0.12 * scale), hpBgMat);
      hpBarBg.rotation.x = -Math.PI / 2;
      hpBarBg.position.set(0, 1.65 * scale, 0);
      hpBarBg.visible = false;

      const hpFillMat = new THREE.MeshBasicMaterial({
        color: 0xef4444,
        transparent: true,
        opacity: 0.95,
        depthTest: false,
      });
      hpBarFill = new THREE.Mesh(new THREE.PlaneGeometry(1.16 * scale, 0.08 * scale), hpFillMat);
      hpBarFill.rotation.x = -Math.PI / 2;
      hpBarFill.position.set(0, 1.66 * scale, 0);
      hpBarFill.visible = false;

      root.add(hpBarBg);
      root.add(hpBarFill);

      if (enemyClass === EnemyClass.BOSS_TITAN) {
        const frontPivotZ = 1.023;
        const rearPivotZ = -1.023;
        turret.position.set(0, 0.46 * scale, frontPivotZ);

        const rearTurret = new THREE.Group();
        rearTurret.position.set(0, 0.46 * scale, rearPivotZ);
        rearTurret.rotation.y = Math.PI;

        const rearBarrelPivot = new THREE.Group();
        rearBarrelPivot.position.set(0, 0.14 * scale, 0.55 * scale);

        const rearFlash = new THREE.Mesh(new THREE.SphereGeometry(0.22 * scale, 8, 8), flashMat);
        rearFlash.visible = false;
        rearFlash.castShadow = false;
        rearFlash.receiveShadow = false;
        rearFlash.position.set(0, 0, 1.35 * scale);
        rearBarrelPivot.add(rearFlash);
        rearTurret.add(rearBarrelPivot);
        root.add(rearTurret);

        turrets = [
          {
            turret,
            barrelPivot,
            muzzleFlash,
            pivotZ: frontPivotZ,
            turretY: turret.position.y,
            baseBarrelZ: barrelPivot.position.z,
            muzzleDist: barrelPivot.position.z + muzzleFlash.position.z,
            defaultYawOffset: 0,
            clearanceSources: [],
          },
          {
            turret: rearTurret,
            barrelPivot: rearBarrelPivot,
            muzzleFlash: rearFlash,
            pivotZ: rearPivotZ,
            turretY: rearTurret.position.y,
            baseBarrelZ: rearBarrelPivot.position.z,
            muzzleDist: rearBarrelPivot.position.z + rearFlash.position.z,
            defaultYawOffset: Math.PI,
            clearanceSources: [],
          },
        ];
      }
    }

    // Player-specific upgrade track slot groups
    const chassisGroups = isPlayer ? Array.from({ length: 5 }, () => new THREE.Group()) : null;
    const frameHullGroups = isPlayer ? Array.from({ length: 5 }, () => new THREE.Group()) : null;
    const engineGroups = isPlayer ? Array.from({ length: 5 }, () => new THREE.Group()) : null;
    const hullArmorGroups = isPlayer ? Array.from({ length: 5 }, () => new THREE.Group()) : null;
    const turretArmorGroups = isPlayer ? Array.from({ length: 5 }, () => new THREE.Group()) : null;
    const radarGroups = isPlayer ? Array.from({ length: 5 }, () => new THREE.Group()) : null;
    const cannonGroups = isPlayer ? Array.from({ length: 5 }, () => new THREE.Group()) : null;

    if (isPlayer) {
      chassisGroups.forEach((g) => hull.add(g));
      frameHullGroups.forEach((g) => hull.add(g));
      engineGroups.forEach((g) => hull.add(g));
      hullArmorGroups.forEach((g) => hull.add(g));
      turretArmorGroups.forEach((g) => turret.add(g));
      radarGroups.forEach((g) => turret.add(g));
      cannonGroups.forEach((g) => barrelPivot.add(g));
    }

    const rig = {
      root,
      hull,
      turret,
      barrelPivot,
      muzzleFlash,
      shadowMesh,
      turrets,
      hpBarBg,
      hpBarFill,
      radarDish: null,
      stealthMaterials: holoStealthMaterials,
      fadeMaterials: holoFadeMaterials,
      muzzleDist: barrelPivot.position.z + muzzleFlash.position.z,
      missileMounts: null,
      clearanceSources: [],
      flashOffsets: isPlayer ? [1.25, 1.44, 1.62, 1.74, 1.82] : null,
      chassisGroups,
      frameHullGroups,
      engineGroups,
      hullArmorGroups,
      turretArmorGroups,
      radarGroups,
      cannonGroups,
      c5Barrels: null,
      engineFan: null,
      missilePod: null,
      reconBay: null,
      reconDroneDocked: null,
      smokeLauncher: null,
      missileWarheads: [],
      apsPods: [],
    };

    return rig;
  }

  /**
   * Creates a player tank rig. While the player GLB is loading, uses the lightweight holographic loading proxy.
   */
  createPlayerTank() {
    const hasGlb = Boolean(this.playerGlbParts);
    const rig = this.createLoadingTankRig({ isPlayer: true, skeletonOnly: hasGlb });
    markOwned(rig.root);
    if (hasGlb) {
      this.applyPlayerGlb(rig);
    } else if (!this.isSoftwareGl) {
      this.pendingPlayerRigs.push(rig);
    }
    if (this.playerRadarGlbParts) {
      this.applyPlayerRadarGlb(rig);
    } else if (!this.isSoftwareGl) {
      this.pendingPlayerRadarRigs.push(rig);
    }

    this.updatePlayerTankVisuals(
      rig,
      { cannon: 1, chassis: 1, frame: 1, engine: 1, armor: 1, radar: 1 },
      false,
      2,
      [1, 0, 0, 1],
      0,
      0
    );

    return rig;
  }

  /**
   * Synchronizes the player tank's 3D meshes with current upgrade levels (1..5) and installed
   * modules: `modules.atgm` shows the ATGM pod, `modules.smoke` the Tucha-S smoke dischargers,
   * `modules.recon` the recon drone bay, and `modules.reconDocked` the drone parked on it (false
   * while the drone is out on a mission).
   */
  updatePlayerTankVisuals(
    rig,
    upgrades,
    hoverActive = false,
    missileAmmo = 0,
    apsAmmo = [0, 0, 0, 0],
    wheelDelta = 0,
    elapsed = 0,
    modules = {}
  ) {
    if (!rig) return;
    void hoverActive;
    void wheelDelta;

    const cannonIdx = Math.max(0, Math.min(4, (upgrades?.cannon || 1) - 1));
    const rawChassisLvl = upgrades?.chassis || 1;
    const chassisIdx = Math.max(0, Math.min(4, rawChassisLvl - 1));
    const rawFrameLvl = upgrades?.frame || 1;
    const frameIdx = Math.max(0, Math.min(4, rawFrameLvl - 1));
    const engineIdx = Math.max(0, Math.min(4, (upgrades?.engine || 1) - 1));
    const armorIdx = Math.max(0, Math.min(4, (upgrades?.armor || 1) - 1));
    const radarIdx = Math.max(0, Math.min(4, (upgrades?.radar || 1) - 1));

    if (rig.cannonGroups) {
      rig.cannonGroups.forEach((g, idx) => {
        setPartActive(g, idx === cannonIdx);
      });
      const flashOffsets = rig.flashOffsets || [1.25, 1.44, 1.62, 1.74, 1.82];
      rig.muzzleFlash.position.z = flashOffsets[cannonIdx] || 1.35;
    }

    if (rig.chassisGroups) {
      rig.chassisGroups.forEach((g, idx) => {
        setPartActive(g, idx === chassisIdx);
      });
    }

    if (rig.frameHullGroups) {
      rig.frameHullGroups.forEach((g, idx) => {
        setPartActive(g, idx === frameIdx);
      });
    }

    if (rig.engineGroups) {
      rig.engineGroups.forEach((g, idx) => {
        setPartActive(g, idx === engineIdx);
      });
    }

    if (rig.hullArmorGroups) {
      rig.hullArmorGroups.forEach((g, idx) => {
        setPartActive(g, idx === armorIdx);
      });
    }

    if (rig.turretArmorGroups) {
      rig.turretArmorGroups.forEach((g, idx) => {
        setPartActive(g, idx === armorIdx);
      });
    }

    if (rig.radarGroups) {
      rig.radarGroups.forEach((g, idx) => {
        setPartActive(g, idx === radarIdx);
      });
    }

    if (rig.apsPods && Array.isArray(apsAmmo)) {
      rig.apsPods.forEach((pod, idx) => {
        pod.visible = (apsAmmo[idx] || 0) > 0;
        pod.rotation.y = elapsed * 1.8 + idx * 1.5;
      });
    }

    const atgmInstalled = Boolean(modules.atgm);
    if (rig.missilePod) rig.missilePod.visible = atgmInstalled;
    if (rig.missileWarheads) {
      rig.missileWarheads.forEach((wh, idx) => {
        wh.visible = atgmInstalled && idx < missileAmmo;
      });
    }
    if (rig.smokeLauncher) rig.smokeLauncher.visible = Boolean(modules.smoke);
    const reconInstalled = Boolean(modules.recon);
    if (rig.reconBay) rig.reconBay.visible = reconInstalled;
    if (rig.reconDroneDocked) rig.reconDroneDocked.visible = reconInstalled && modules.reconDocked !== false;

    if (rig.engineFan && engineIdx === 3) {
      rig.engineFan.rotation.y = -elapsed * 15.0;
    }
  }

  /**
   * Creates an enemy tank rig. While the enemy GLB is loading, uses the lightweight holographic loading proxy.
   */
  createEnemyTank(enemyClass) {
    const hasGlb = this.glbTankParts.has(enemyClass);
    const rig = this.createLoadingTankRig({ isPlayer: false, enemyClass, skeletonOnly: hasGlb });
    markOwned(rig.root);
    if (hasGlb) {
      this.applyGlbTankModel(enemyClass, rig);
    } else if (!this.isSoftwareGl && GLB_TANK_MODELS[enemyClass]) {
      const pending = this.pendingEnemyRigs.get(enemyClass) || [];
      pending.push(rig);
      this.pendingEnemyRigs.set(enemyClass, pending);
      this.ensureEnemyModels([enemyClass]);
    }
    return rig;
  }

  createLandMineMesh() {
    const group = new THREE.Group();
    const applied = this.propModels?.apply(group, 'LAND_MINE');
    if (applied) {
      group.scale.setScalar(0.5);
      // Clone shared PropModels materials per mine so per-instance edits never clobber other mines or props.
      group.traverse((child) => {
        if (!child.isMesh || !child.material) return;
        if (Array.isArray(child.material)) {
          child.material = child.material.map((m) => (m ? m.clone() : m));
        } else {
          child.material = child.material.clone();
        }
      });
    } else {
      const bodyGeo = new THREE.CylinderGeometry(0.21, 0.24, 0.07, 12);
      const bodyMat = new THREE.MeshStandardMaterial({
        color: 0x334155,
        roughness: 0.55,
        metalness: 0.65,
      });
      const body = new THREE.Mesh(bodyGeo, bodyMat);
      body.position.y = 0.035;
      body.castShadow = true;
      body.receiveShadow = true;
      group.add(body);
    }

    return markOwned(group, { geometries: true, materials: true });
  }

  getMineZoneMaterial(kind = 'detected') {
    const key = kind === 'allied' ? 'allied' : 'detected';
    this.mineZoneMats ||= {};
    if (this.mineZoneMats[key]) return this.mineZoneMats[key];

    const color = key === 'allied' ? 0xf59e0b : 0xef4444;
    if (typeof document === 'undefined') {
      this.mineZoneMats[key] = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.22,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      return this.mineZoneMats[key];
    }

    if (!this.mineZoneTex) {
      const c = document.createElement('canvas');
      c.width = c.height = 512;
      const ctx = c.getContext('2d');

      ctx.save();
      ctx.beginPath();
      ctx.arc(256, 256, 236, 0, Math.PI * 2);
      ctx.clip();

      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(0, 0, 512, 512);

      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 8;
      for (let d = -512; d <= 1024; d += 28) {
        ctx.beginPath();
        ctx.moveTo(d, 0);
        ctx.lineTo(d - 512, 512);
        ctx.stroke();
      }
      ctx.restore();

      ctx.strokeStyle = 'rgba(255,255,255,0.85)';
      ctx.lineWidth = 7;
      ctx.setLineDash([22, 14]);
      ctx.beginPath();
      ctx.arc(256, 256, 236, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      const tex = new THREE.CanvasTexture(c);
      tex.center.set(0.5, 0.5);
      this.mineZoneTex = tex;
    }

    this.mineZoneMats[key] = new THREE.MeshBasicMaterial({
      map: this.mineZoneTex,
      color,
      transparent: true,
      opacity: key === 'allied' ? 0.48 : 0.52,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    return this.mineZoneMats[key];
  }

  createMineZoneMesh(radius, kind = 'detected') {
    const geo = new THREE.PlaneGeometry(radius * 2, radius * 2);
    geo.rotateX(-Math.PI / 2);
    const mesh = new THREE.Mesh(geo, this.getMineZoneMaterial(kind));
    mesh.renderOrder = 3;
    return markOwned(mesh, { geometries: true, materials: false });
  }

  getRepairZoneMaterial() {
    if (this.repairZoneMat) return this.repairZoneMat;
    if (typeof document === 'undefined') {
      this.repairZoneMat = new THREE.MeshBasicMaterial({
        color: 0x10b981,
        transparent: true,
        opacity: 0.25,
        side: THREE.DoubleSide,
        depthWrite: false,
      });
      return this.repairZoneMat;
    }
    const c = document.createElement('canvas');
    c.width = c.height = 512;
    const ctx = c.getContext('2d');
    ctx.strokeStyle = 'rgba(255,255,255,0.6)';
    ctx.lineWidth = 4;
    ctx.setLineDash([20, 12]);
    ctx.beginPath();
    ctx.arc(256, 256, 240, 0, Math.PI * 2);
    ctx.stroke();
    ctx.setLineDash([]);
    const grad = ctx.createRadialGradient(256, 256, 40, 256, 256, 250);
    grad.addColorStop(0, 'rgba(255,255,255,0.0)');
    grad.addColorStop(0.75, 'rgba(255,255,255,0.08)');
    grad.addColorStop(1, 'rgba(255,255,255,0.32)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 512, 512);
    const tex = new THREE.CanvasTexture(c);
    tex.center.set(0.5, 0.5);
    this.repairZoneTex = tex;
    this.repairZoneMat = new THREE.MeshBasicMaterial({
      map: tex,
      color: 0x10b981,
      transparent: true,
      opacity: 0.55,
      side: THREE.DoubleSide,
      depthWrite: false,
    });
    return this.repairZoneMat;
  }

  createCommandBaseBlock() {
    const group = new THREE.Group();
    this.hqModels?.apply(group, 'PLAYER_HQ');

    const repairGeo = new THREE.CircleGeometry(7.0, 64);
    repairGeo.rotateX(-Math.PI / 2);
    const repairZone = new THREE.Mesh(repairGeo, this.getRepairZoneMaterial());
    repairZone.position.y = 0.03;
    repairZone.renderOrder = 1;
    group.add(markOwned(repairZone, { materials: false }));
    return group;
  }

  createEnemyBaseBlock() {
    const group = new THREE.Group();
    this.hqModels?.apply(group, 'ENEMY_HQ');
    const dish = new THREE.Group();
    if (this.hqModels?.apply(dish, 'ENEMY_HQ_DISH')) {
      group.dish = dish;
      group.add(dish);
    }
    return markOwned(group, { materials: false });
  }

  /**
   * Creates a 1-story (house1) or 2-story (house2) modular building tile.
   * `roofCell` (`{ roofMask, chimney }` from `resolveBuildingCell`) gives residential houses a hipped roof.
   */
  createBuildingBlock(kind, part, yaw, hp, maxHp, style = 0, roofCell = null) {
    const state = buildingDamageState(hp, maxHp, kind);
    const roof = roofCell ? { roofMask: roofCell.roofMask, chimney: roofCell.chimney, yaw } : null;
    let group;
    let subMeshes;
    if (this.useBlenderBuildings && this.buildingModels.ready) {
      group = new THREE.Group();
      this.buildingModels.apply(group, kind, part, state, style, null, roof);
    } else if (kind === 'house2') {
      group = this.createConcreteBlock();
    } else {
      const brick = this.createBrickBlock();
      group = brick.group;
      subMeshes = brick.subMeshes;
    }
    group.rotation.y = yaw;
    group.userData.batchTile = true;
    group.userData.building = { kind, part, yaw, style, hp, maxHp, roof };
    return { group, subMeshes };
  }

  /** Creates persistent concrete, masonry, and rock rubble for a destroyed building or rubble cell. */
  createRubbleBlock(kind = 'house1') {
    const group = new THREE.Group();
    group.userData.batchTile = true;
    const key =
      kind === 'house2'
        ? 'RUBBLE_HOUSE2'
        : kind === 'industrial'
          ? 'RUBBLE_INDUSTRIAL'
          : 'RUBBLE_HOUSE1';
    this.propModels?.apply(group, key);
    return markOwned(group, { geometries: false, materials: false });
  }

  /** Updates a modular building tile to match its current HP. */
  updateBuildingBlockDamage(group, hp, maxHp) {
    const info = group?.userData?.building;
    if (!info) return;
    info.hp = hp;
    info.maxHp = maxHp;
    const state = buildingDamageState(hp, maxHp, info.kind);
    if (this.useBlenderBuildings && this.buildingModels.ready) {
      if (group.userData.slabMesh || group.userData.brickHp !== undefined) {
        disposeOwned(group);
        group.userData.slabMesh = group.userData.capMesh = group.userData.crackGroup = group.userData.rebarGroup = group.userData.concreteMat = null;
        delete group.userData.brickHp;
        delete group.userData.isConcreteBlock;
      }
      group.rotation.y = info.yaw;
      this.buildingModels.apply(group, info.kind, info.part, state, info.style || 0, null, info.roof);
      return;
    }
    if (info.kind === 'house2') {
      this.updateConcreteBlockDamage(group, hp, maxHp);
    } else {
      this.updateBrickBlockDamage(group, (hp / Math.max(1, maxHp)) * 4);
    }
  }

  createBrickBlock() {
    const group = new THREE.Group();
    group.userData.brickHp = 4;
    group.userData.batchTile = true;
    if (this.useBlenderBricks && this.brickModels.apply(group, 4)) return { group };
    const placeholder = new THREE.Mesh(
      this.sharedGeometry('BoxGeometry', TILE_SIZE - 0.1, 1.35, TILE_SIZE - 0.1),
      new THREE.MeshStandardMaterial({ color: 0x993e28, roughness: 0.88 })
    );
    placeholder.position.y = 0.675;
    placeholder.castShadow = true;
    placeholder.receiveShadow = true;
    group.add(placeholder);
    return { group, subMeshes: [placeholder] };
  }

  /** `hit`: offset `{ dx, dz }` of the damaging hit from the tile centre; it shapes the breach. */
  updateBrickBlockDamage(group, hp, hit = null) {
    if (!group) return;
    const state = Math.max(0, Math.min(4, Math.ceil(hp)));
    const data = group.userData;
    data.brickHp = hp;
    if (state >= 4) data.breach = null;
    else if (hit) data.breach = nextBreach(data.breach, hit.dx, hit.dz, state);
    if (data.breach) group.rotation.y = breachYaw(data.breach);
    if (this.useBlenderBricks && this.brickModels.states.size) {
      this.brickModels.apply(group, hp, data.breach?.variant);
    } else {
      group.visible = state > 0;
      group.userData.batchRevision = (group.userData.batchRevision || 0) + 1;
    }
  }

  createBoxesBlock() {
    const group = new THREE.Group();
    group.userData.batchTile = true;
    // Four freestanding crates; the front pair breaks before the rear pair.
    for (let i = 0; i < 4; i++) {
      const crate = new THREE.Group();
      crate.position.set(i % 2 ? 0.49 : -0.49, 0, i < 2 ? 0.49 : -0.49);
      crate.scale.setScalar(0.95);
      const key = i < 2 ? 'CRATE_LOW' : 'CRATE_TALL';
      this.propModels?.apply(crate, key);
      group.add(crate);
    }
    return group;
  }

  updateBoxesDamage(group, hp) {
    if (!group) return;
    group.children.forEach((crate, index) => { crate.visible = hp > 1 || (hp > 0 && index >= 2); });
  }

  createConcreteBlock() {
    const group = new THREE.Group();
    if (this.useBlenderConcrete && this.concreteModels.apply(group, 4)) {
      Object.assign(group.userData, { batchTile: true, isConcreteBlock: true });
      return group;
    }
    const placeholder = new THREE.Mesh(
      this.sharedGeometry('BoxGeometry', TILE_SIZE - 0.06, 1.48, TILE_SIZE - 0.06),
      new THREE.MeshStandardMaterial({ color: 0x8c96a3, roughness: 0.9 })
    );
    placeholder.position.y = 0.74;
    placeholder.castShadow = true;
    placeholder.receiveShadow = true;
    group.add(placeholder);
    Object.assign(group.userData, { batchTile: true, isConcreteBlock: true });
    return group;
  }

  /** `hit`: offset `{ dx, dz }` of the damaging hit from the tile centre; it shapes the breach. */
  updateConcreteBlockDamage(blockGroup, hp, maxHp = 16, hit = null) {
    if (!blockGroup?.userData?.isConcreteBlock) return;
    const data = blockGroup.userData;
    const ratio = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
    const state = concreteDamageState(hp, maxHp);
    data.concreteHp = hp;
    data.concreteMaxHp = maxHp;
    if (state >= 4) data.breach = null;
    else if (hit) data.breach = nextBreach(data.breach, hit.dx, hit.dz, state);
    if (data.breach) blockGroup.rotation.y = breachYaw(data.breach);
    const shade = Math.round(104 + ratio * 36);

    if (this.useBlenderConcrete && this.concreteModels.states.size) {
      if (ratio < 1) {
        blockGroup.userData.instanceColor ||= new THREE.Color();
        blockGroup.userData.instanceColor.setRGB(shade / 255, (shade + 10) / 255, (shade + 23) / 255, THREE.SRGBColorSpace);
      } else {
        blockGroup.userData.instanceColor = null;
      }
      this.concreteModels.apply(blockGroup, state, data.breach?.variant);
    }
  }

  /** Geometry shared by every tile built with the same parameters (map tiles are thousands of. */
  sharedGeometry(kind, ...args) {
    this.geometryCache ||= new Map();
    const key = `${kind}:${args.join(',')}`;
    let geometry = this.geometryCache.get(key);
    if (!geometry) {
      geometry = new THREE[kind](...args);
      geometry.userData.shared = true;
      this.geometryCache.set(key, geometry);
    }
    return geometry;
  }

  /** Round contract badge: a large glyph over a short caption, cached per glyph / caption / colour. */
  getContractBadgeTexture(glyph, caption, accentHex) {
    this.contractBadgeTexCache ||= new Map();
    const key = `${glyph}:${caption}:${accentHex}`;
    if (this.contractBadgeTexCache.has(key)) return this.contractBadgeTexCache.get(key);
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    if (ctx) {
      ctx.fillStyle = 'rgba(11, 15, 23, 0.92)';
      ctx.beginPath();
      ctx.arc(64, 64, 52, 0, Math.PI * 2);
      ctx.fill();
      ctx.lineWidth = 6;
      ctx.strokeStyle = accentHex;
      ctx.stroke();
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillStyle = accentHex;
      ctx.font = 'bold 46px monospace';
      ctx.fillText(glyph, 64, 56);
      ctx.fillStyle = '#e2e8f0';
      ctx.font = 'bold 20px monospace';
      ctx.fillText(caption, 64, 92);
    }
    const tex = new THREE.CanvasTexture(canvas);
    this.contractBadgeTexCache.set(key, tex);
    return tex;
  }

  clearPendingRigs() {
    this.pendingPlayerRigs.length = 0;
    this.pendingEnemyRigs.clear();
    this.pendingTurretRigs?.clear?.();
    if (this.pendingPowerUpRigs) this.pendingPowerUpRigs.length = 0;
  }

  dispose() {
    this.clearPendingRigs();
    const disposedGeos = new Set();
    const disposedMats = new Set();
    const disposedTex = new Set();
    const disposeGeo = (geo) => {
      if (!geo || disposedGeos.has(geo)) return;
      disposedGeos.add(geo);
      geo.dispose?.();
    };
    const disposeTex = (tex) => {
      if (!tex || !tex.isTexture || disposedTex.has(tex)) return;
      disposedTex.add(tex);
      tex.dispose?.();
    };
    const disposeMat = (mat) => {
      if (!mat) return;
      if (Array.isArray(mat)) {
        mat.forEach(disposeMat);
        return;
      }
      if (!mat.isMaterial || disposedMats.has(mat)) return;
      disposedMats.add(mat);
      for (const val of Object.values(mat)) {
        if (val?.isTexture) disposeTex(val);
      }
      mat.dispose?.();
    };
    const disposeMeshList = (list) => {
      if (!Array.isArray(list)) return;
      for (const m of list) {
        if (!m) continue;
        disposeGeo(m.geometry);
        disposeMat(m.material);
      }
    };
    const disposeBag = (bag) => {
      if (!bag) return;
      if (bag.isTexture) {
        disposeTex(bag);
      } else if (bag.isMaterial) {
        disposeMat(bag);
      } else if (bag.isBufferGeometry) {
        disposeGeo(bag);
      } else if (Array.isArray(bag)) {
        bag.forEach(disposeBag);
      } else if (bag instanceof Map) {
        for (const val of bag.values()) disposeBag(val);
        bag.clear();
      } else if (typeof bag === 'object') {
        for (const val of Object.values(bag)) disposeBag(val);
      }
    };

    if (this.geometryCache) {
      for (const geo of this.geometryCache.values()) disposeGeo(geo);
      this.geometryCache.clear();
    }
    disposeGeo(this.surfacePatchGeometry);
    this.surfacePatchGeometry = null;
    disposeGeo(this.craterRimGeo);
    this.craterRimGeo = null;
    if (this.rubbleGeos) {
      for (const geo of Object.values(this.rubbleGeos)) disposeGeo(geo);
      this.rubbleGeos = null;
    }

    if (this.playerGlbParts) {
      for (const mesh of this.playerGlbParts.values()) {
        disposeGeo(mesh?.geometry);
        disposeMat(mesh?.material);
      }
      this.playerGlbParts.clear();
      this.playerGlbParts = null;
    }
    if (this.glbTankParts) {
      for (const parts of this.glbTankParts.values()) {
        disposeMeshList(parts?.hull);
        disposeMeshList(parts?.turret);
        disposeMeshList(parts?.gun);
        if (Array.isArray(parts?.turrets)) {
          for (const t of parts.turrets) {
            disposeMeshList(t?.turret);
            disposeMeshList(t?.gun);
          }
        }
      }
      this.glbTankParts.clear();
    }
    if (this.glbTurretParts) {
      for (const parts of this.glbTurretParts.values()) {
        disposeMeshList(parts?.hull);
        disposeMeshList(parts?.turret);
        disposeMeshList(parts?.gun);
      }
      this.glbTurretParts.clear();
    }
    if (this.glbAirDropParts) {
      disposeMeshList(this.glbAirDropParts.crate);
      disposeMeshList(this.glbAirDropParts.chute);
      this.glbAirDropParts = null;
    }
    if (this.playerRadarGlbParts) {
      for (const obj of this.playerRadarGlbParts.values()) {
        disposeOwned(obj);
      }
      this.playerRadarGlbParts.clear();
      this.playerRadarGlbParts = null;
    }

    disposeBag(this.craterMats);
    disposeBag(this.roadMats);
    disposeBag(this.grassPatchMats);
    disposeBag(this.stonePatchMats);
    disposeBag(this.sandPatchMats);
    disposeBag(this.swampPatchMats);
    disposeBag(this.shallowWaterPatchMats);
    disposeBag(this.oilPatchMats);
    disposeBag(this.oilFireBedMat);
    disposeBag(this.oilFlameSheetMat);
    disposeBag(this.oilBoilRingMat);
    disposeBag(this.themePropMats);
    disposeBag(this._railBridgeMats);
    disposeBag(this._tacticalMats);
    this._tacticalMats = null;
    disposeBag(this.perimeterBuildingCatalog);
    disposeBag(this.powerUpMatCache);
    disposeBag(this.powerUpSpriteMatCache);
    disposeBag(this.powerUpTexCache);
    disposeBag(this.contractBadgeTexCache);
    disposeMat(this.repairZoneMat);
    this.repairZoneMat = null;
    disposeTex(this.repairZoneTex);
    this.repairZoneTex = null;
    disposeTex(this.powerUpBeamTex);
    this.powerUpBeamTex = null;

    this.hqModels?.dispose?.();
    this.shipModels.dispose();
    this.propModels?.dispose?.();
    this.tacticalModels?.dispose?.();
    disposeBag(this.groundTex);
    disposeBag(this.iceTex);
    disposeBag(this.waterTex);
    disposeBag(this.shadowTex);
  }

  createForestBlock() {
    const group = new THREE.Group();
    const positions = [
      [-0.45, -0.42, 1.0, 'FOREST_TREE_A'],
      [0.48, -0.35, 0.88, 'FOREST_TREE_B'],
      [0.0, 0.45, 1.08, 'FOREST_TREE_A'],
    ];

    for (const [px, pz, s, key] of positions) {
      const tree = new THREE.Group();
      tree.position.set(px, 0, pz);
      tree.rotation.y = Math.random() * Math.PI * 2;
      tree.scale.setScalar(s);
      this.propModels?.apply(tree, key);
      group.add(tree);
    }

    group.userData.batchTile = true;
    return group;
  }

  /**
   * Seamless surface patch at world (x, z). All patches share one plane geometry and a few mask
   * materials, so the TileBatcher draws them as instances; the colour map is sampled in world space
   * (see applyWorldSurfaceUv), which keeps neighbouring patches seamless.
   */
  createSeamlessSurfacePatch(x, z, mats, y = 0.011) {
    if (!this.surfacePatchGeometry) {
      const span = TILE_SIZE / SAND_PATCH_CELL_FRACTION;
      const geometry = new THREE.PlaneGeometry(span, span);
      geometry.setAttribute('uv1', geometry.attributes.uv.clone());
      geometry.userData.batchGeometryKey = 'surface-patch';
      this.surfacePatchGeometry = geometry;
    }

    const cellHash = Math.abs(Math.round(x / TILE_SIZE) * 73856093 ^ Math.round(z / TILE_SIZE) * 19349663);
    const floor = new THREE.Mesh(this.surfacePatchGeometry, mats[cellHash % SAND_PATCH_VARIANTS]);
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = y;
    floor.receiveShadow = true;

    const group = new THREE.Group();
    group.position.set(x, 0, z);
    group.add(floor);
    group.userData.batchTile = true;
    return group;
  }

  /** Seamless natural grass & meadow turf surface patch at world (x, z). */
  createGrassBlock(x = 0, z = 0) {
    if (!this.grassPatchMats) {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#334d2b';
      ctx.fillRect(0, 0, 256, 256);
      let seed = 7711;
      const rand = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      for (let i = 0; i < 90; i++) {
        const px = rand() * 256;
        const py = rand() * 256;
        const r = 10 + rand() * 24;
        const inner = i % 2 === 0 ? 'rgba(66, 98, 48, 0.35)' : 'rgba(38, 58, 30, 0.35)';
        for (const ox of [-256, 0, 256]) {
          for (const oy of [-256, 0, 256]) {
            const cx = px + ox;
            const cy = py + oy;
            if (cx + r < 0 || cx - r > 256 || cy + r < 0 || cy - r > 256) continue;
            const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
            g.addColorStop(0, inner);
            g.addColorStop(1, 'rgba(0, 0, 0, 0)');
            ctx.fillStyle = g;
            ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
          }
        }
      }
      for (let i = 0; i < 160; i++) {
        const px = rand() * 256;
        const py = rand() * 256;
        ctx.fillStyle = i % 3 === 0 ? 'rgba(94, 134, 62, 0.45)' : 'rgba(54, 82, 42, 0.4)';
        for (const ox of [-256, 0, 256]) {
          for (const oy of [-256, 0, 256]) {
            const cx = px + ox;
            const cy = py + oy;
            if (cx + 2 < 0 || cx > 256 || cy + 4 < 0 || cy > 256) continue;
            ctx.fillRect(cx, cy, 2, 4);
          }
        }
      }
      const grassTex = this.configureColorTexture(new THREE.CanvasTexture(c));
      grassTex.wrapS = THREE.RepeatWrapping;
      grassTex.wrapT = THREE.RepeatWrapping;

      this.grassPatchMats = Array.from({ length: SAND_PATCH_VARIANTS }, (_, variant) => {
        const mask = new THREE.CanvasTexture(createSandPatchMask(128, variant, SAND_PATCH_CELL_FRACTION));
        mask.channel = 1;
        return applyWorldSurfaceUv(new THREE.MeshStandardMaterial({
          map: grassTex,
          alphaMap: mask,
          transparent: true,
          depthWrite: false,
          roughness: 0.92,
          metalness: 0.02,
          polygonOffset: true,
          polygonOffsetUnits: -1,
        }));
      });
    }
    return this.createSeamlessSurfacePatch(x, z, this.grassPatchMats, 0.007);
  }

  /** Interlocking cobblestone & urban paver plaza tile at world (x, z). */
  createPaversBlock(x = 0, z = 0) {
    if (!this.paversMat) {
      const size = 256;
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      const ctx = c.getContext('2d');

      const bumpCanvas = document.createElement('canvas');
      bumpCanvas.width = size;
      bumpCanvas.height = size;
      const bCtx = bumpCanvas.getContext('2d');

      // Dark recessed mortar joints
      ctx.fillStyle = '#323533';
      ctx.fillRect(0, 0, size, size);
      bCtx.fillStyle = '#282828';
      bCtx.fillRect(0, 0, size, size);

      const rows = 16;
      const cols = 8;
      const bh = size / rows;
      const bw = size / cols;
      let seed = 9187;
      const rand = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      };

      for (let r = 0; r < rows; r++) {
        const offset = (r % 2) * (bw * 0.5);
        for (let col = -1; col <= cols; col++) {
          const px = col * bw + offset + 1.2;
          const py = r * bh + 1.2;
          const pw = bw - 2.4;
          const ph = bh - 2.4;
          const shade = 88 + Math.floor(rand() * 28);
          const warm = Math.floor((rand() - 0.5) * 10);

          // Main stone face
          ctx.fillStyle = `rgb(${shade + 2 + warm}, ${shade}, ${shade - 4 - warm})`;
          ctx.fillRect(px, py, pw, ph);

          // Top-left bevel highlight & bottom-right shadow
          ctx.fillStyle = 'rgba(220, 225, 228, 0.22)';
          ctx.fillRect(px, py, pw, 1.5);
          ctx.fillRect(px, py, 1.5, ph);
          ctx.fillStyle = 'rgba(20, 22, 24, 0.32)';
          ctx.fillRect(px, py + ph - 1.5, pw, 1.5);
          ctx.fillRect(px + pw - 1.5, py, 1.5, ph);

          // Bump: raised face with chamfered edges
          const bVal = 192 + Math.floor(rand() * 32);
          bCtx.fillStyle = `rgb(${bVal}, ${bVal}, ${bVal})`;
          bCtx.fillRect(px + 1, py + 1, pw - 2, ph - 2);
          bCtx.strokeStyle = 'rgb(140, 140, 140)';
          bCtx.lineWidth = 1.2;
          bCtx.strokeRect(px + 0.5, py + 0.5, pw - 1, ph - 1);
        }
      }

      // Fine granite speckle + subtle moss/dust in joints
      for (let i = 0; i < 420; i++) {
        const sx = rand() * size;
        const sy = rand() * size;
        ctx.fillStyle = i % 3 === 0 ? 'rgba(180, 184, 180, 0.22)' : 'rgba(28, 30, 32, 0.25)';
        ctx.fillRect(sx, sy, 1.5, 1.5);
      }
      for (let i = 0; i < 24; i++) {
        const mx = rand() * size;
        const my = Math.floor(rand() * rows) * bh;
        ctx.fillStyle = i % 2 === 0 ? 'rgba(66, 86, 52, 0.38)' : 'rgba(118, 108, 92, 0.28)';
        ctx.fillRect(mx, my - 1, 4 + rand() * 8, 2);
      }

      const paversTex = this.configureColorTexture(new THREE.CanvasTexture(c));
      paversTex.wrapS = THREE.RepeatWrapping;
      paversTex.wrapT = THREE.RepeatWrapping;
      const paversBump = new THREE.CanvasTexture(bumpCanvas);
      paversBump.wrapS = THREE.RepeatWrapping;
      paversBump.wrapT = THREE.RepeatWrapping;
      paversBump.anisotropy = this.maxAnisotropy;
      paversBump.needsUpdate = true;

      this.paversMat = applyWorldSurfaceUv(new THREE.MeshStandardMaterial({
        map: paversTex,
        bumpMap: this.isSoftwareGl ? null : paversBump,
        bumpScale: 0.035,
        roughness: 0.85,
        metalness: 0.05,
        polygonOffset: true,
        polygonOffsetUnits: -1,
      }));
    }
    if (!this.paversGeo) {
      this.paversGeo = new THREE.PlaneGeometry(TILE_SIZE, TILE_SIZE);
      this.paversGeo.rotateX(-Math.PI / 2);
      this.paversGeo.setAttribute('uv1', this.paversGeo.attributes.uv);
    }
    const mesh = new THREE.Mesh(this.paversGeo, this.paversMat);
    mesh.position.set(x, 0.01, z);
    mesh.receiveShadow = true;
    mesh.userData.batchKey = 'pavers';
    // One draw call per tile: the small PiP feed skips this ground detail (see TacticalPipController).
    mesh.userData.pipHidden = true;
    return mesh;
  }

  /** Anti-tank trench / deep ditch tile at world (x, z) with neighbor connection mask (1=N, 2=E, 4=S, 8=W). */
  createTrenchBlock(x = 0, z = 0, mask = 0) {
    if (!this.trenchBedMats) {
      this.trenchBedMats = Array.from({ length: 16 }, (_, m) => {
        const c = document.createElement('canvas');
        c.width = 128;
        c.height = 128;
        const ctx = c.getContext('2d');

        // Outer rim earth + seeded soil grain
        ctx.fillStyle = '#3b3026';
        ctx.fillRect(0, 0, 128, 128);
        const rand = mulberry32(4919 + m * 37);
        for (let i = 0; i < 420; i++) {
          ctx.fillStyle = i % 2 === 0 ? 'rgba(84, 68, 52, 0.35)' : 'rgba(20, 15, 11, 0.38)';
          ctx.fillRect(rand() * 128, rand() * 128, 1 + rand() * 2, 1 + rand() * 2);
        }

        const hasN = Boolean(m & 1);
        const hasE = Boolean(m & 2);
        const hasS = Boolean(m & 4);
        const hasW = Boolean(m & 8);

        const paintCut = (inset, color) => {
          const x0 = hasW ? 0 : inset;
          const y0 = hasN ? 0 : inset;
          const x1 = hasE ? 128 : 128 - inset;
          const y1 = hasS ? 128 : 128 - inset;
          ctx.fillStyle = color;
          ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
        };

        // Stepped inner slope shadow down to deep ravine floor
        paintCut(10, 'rgba(38, 29, 21, 0.9)');
        paintCut(18, 'rgba(24, 18, 13, 0.94)');
        paintCut(27, 'rgba(13, 10, 8, 0.96)');
        paintCut(36, '#070605');

        // Damp soil mottling inside trench
        for (let i = 0; i < 18; i++) {
          const mx = 20 + rand() * 88;
          const my = 20 + rand() * 88;
          const mr = 6 + rand() * 12;
          const mg = ctx.createRadialGradient(mx, my, 0, mx, my, mr);
          mg.addColorStop(0, 'rgba(42, 32, 24, 0.28)');
          mg.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = mg;
          ctx.fillRect(mx - mr, my - mr, mr * 2, mr * 2);
        }

        // Sunken wooden cross-ties / duckboards with wood grain & nail heads
        const drawPlank = (px, py, pw, ph) => {
          ctx.fillStyle = '#362314';
          ctx.fillRect(px, py, pw, ph);
          ctx.fillStyle = 'rgba(255, 220, 180, 0.08)';
          ctx.fillRect(px, py, pw, 1);
          ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
          ctx.fillRect(px, py + ph - 1, pw, 1);
          ctx.fillStyle = '#1a120b';
          ctx.fillRect(px + 2, py + 1.5, 1.5, 1.5);
          ctx.fillRect(px + pw - 3.5, py + ph - 3, 1.5, 1.5);
        };
        if ((hasN || hasS) && !(hasE || hasW)) {
          for (let py = 8; py < 128; py += 18) drawPlank(42, py, 44, 6);
        } else if ((hasE || hasW) && !(hasN || hasS)) {
          for (let px = 8; px < 128; px += 18) drawPlank(px, 42, 6, 44);
        } else {
          for (let py = 42; py <= 80; py += 16) drawPlank(42, py, 44, 6);
        }

        const tex = this.configureColorTexture(new THREE.CanvasTexture(c));
        return new THREE.MeshStandardMaterial({
          map: tex,
          roughness: 0.96,
          metalness: 0.02,
          polygonOffset: true,
          polygonOffsetUnits: -1,
        });
      });

      this.trenchBankMat = new THREE.MeshStandardMaterial({
        color: 0x5c4b3a,
        roughness: 0.93,
        metalness: 0.03,
      });
      this.trenchInnerWallMat = new THREE.MeshStandardMaterial({
        color: 0x2a1f16,
        roughness: 0.95,
        metalness: 0.02,
      });
      this.trenchTimberMat = new THREE.MeshStandardMaterial({
        color: 0x452d1a,
        roughness: 0.88,
        metalness: 0.05,
      });
      this.trenchBedGeo = new THREE.PlaneGeometry(TILE_SIZE, TILE_SIZE);
      this.trenchBedGeo.rotateX(-Math.PI / 2);
      this.trenchBankNSGeo = new THREE.BoxGeometry(TILE_SIZE, 0.32, 0.24);
      this.trenchBankEWGeo = new THREE.BoxGeometry(0.24, 0.32, TILE_SIZE);
      this.trenchWallNSGeo = new THREE.BoxGeometry(TILE_SIZE * 0.94, 0.36, 0.1);
      this.trenchWallEWGeo = new THREE.BoxGeometry(0.1, 0.36, TILE_SIZE * 0.94);
      this.trenchPostGeo = new THREE.BoxGeometry(0.09, 0.42, 0.09);
    }

    const group = new THREE.Group();
    group.position.set(x, 0, z);

    const bed = new THREE.Mesh(this.trenchBedGeo, this.trenchBedMats[mask & 15]);
    bed.position.y = 0.008;
    bed.receiveShadow = true;
    group.add(bed);

    const edge = TILE_SIZE * 0.5 - 0.12;
    const wallEdge = TILE_SIZE * 0.5 - 0.27;
    const addSide = (isNS, sign) => {
      const bank = new THREE.Mesh(
        isNS ? this.trenchBankNSGeo : this.trenchBankEWGeo,
        this.trenchBankMat
      );
      bank.position.set(isNS ? 0 : sign * edge, 0.16, isNS ? sign * edge : 0);
      bank.castShadow = true;
      bank.receiveShadow = true;
      group.add(bank);

      const wall = new THREE.Mesh(
        isNS ? this.trenchWallNSGeo : this.trenchWallEWGeo,
        this.trenchInnerWallMat
      );
      wall.position.set(isNS ? 0 : sign * wallEdge, 0.18, isNS ? sign * wallEdge : 0);
      wall.castShadow = true;
      wall.receiveShadow = true;
      group.add(wall);

      for (const offset of [-0.55, 0, 0.55]) {
        const post = new THREE.Mesh(this.trenchPostGeo, this.trenchTimberMat);
        post.position.set(
          isNS ? offset : sign * (wallEdge - 0.04),
          0.21,
          isNS ? sign * (wallEdge - 0.04) : offset
        );
        post.castShadow = true;
        group.add(post);
      }
    };

    if (!(mask & 1)) addSide(true, -1);
    if (!(mask & 4)) addSide(true, 1);
    if (!(mask & 2)) addSide(false, 1);
    if (!(mask & 8)) addSide(false, -1);
    return group;
  }

  /** Flat zebra-stripe crosswalk decal overlay for ROAD cells at world (x, z). */
  createCrosswalkOverlay(x = 0, z = 0, rotationDeg = 0) {
    if (!this.crosswalkOverlayMat) {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const ctx = c.getContext('2d');
      ctx.clearRect(0, 0, 128, 128);
      ctx.fillStyle = 'rgba(232, 236, 240, 0.88)';
      const stripes = 5;
      const pad = 10;
      const span = (128 - pad * 2) / stripes;
      const rand = mulberry32(2027);
      for (let i = 0; i < stripes; i++) {
        const bx = pad + i * span + 3;
        const bw = span - 6;
        ctx.fillStyle = 'rgba(232, 236, 240, 0.86)';
        ctx.fillRect(bx, 18, bw, 92);
        // Tire-wear scuffs across stripes
        ctx.fillStyle = 'rgba(32, 38, 44, 0.24)';
        ctx.fillRect(bx, 40, bw, 12);
        ctx.fillRect(bx, 74, bw, 10);
      }
      // Chipped paint speckles along stripe edges
      ctx.globalCompositeOperation = 'destination-out';
      for (let i = 0; i < 95; i++) {
        ctx.fillStyle = `rgba(0, 0, 0, ${0.25 + rand() * 0.45})`;
        ctx.fillRect(pad + rand() * (128 - pad * 2), 18 + rand() * 92, 1.5 + rand() * 2.5, 1 + rand() * 2);
      }
      ctx.globalCompositeOperation = 'source-over';
      const tex = this.configureColorTexture(new THREE.CanvasTexture(c));
      this.crosswalkOverlayMat = new THREE.MeshStandardMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        roughness: 0.85,
        metalness: 0.02,
        polygonOffset: true,
        polygonOffsetUnits: -2,
      });
      this.overlayPlaneGeo ||= new THREE.PlaneGeometry(TILE_SIZE, TILE_SIZE);
    }
    const mesh = new THREE.Mesh(this.overlayPlaneGeo, this.crosswalkOverlayMat);
    mesh.rotation.x = -Math.PI / 2;
    if (rotationDeg) mesh.rotation.z = (rotationDeg * Math.PI) / 180;
    mesh.position.set(x, 0.015, z);
    mesh.renderOrder = 2;
    mesh.receiveShadow = true;
    return mesh;
  }

  /** Flat 2x2 helipad landing-zone overlay at world (x, z). */
  createHelipadOverlay(x = 0, z = 0, sizeCells = 2, rotationDeg = 0) {
    if (!this.helipadOverlayMat) {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const ctx = c.getContext('2d');
      ctx.clearRect(0, 0, 256, 256);

      const cx = 128;
      const cy = 128;
      const r = 108;

      ctx.fillStyle = 'rgba(20, 26, 30, 0.42)';
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.08, 0, Math.PI * 2);
      ctx.fill();

      ctx.strokeStyle = 'rgba(234, 179, 8, 0.85)';
      ctx.lineWidth = 8;
      ctx.setLineDash([18, 10]);
      ctx.beginPath();
      ctx.arc(cx, cy, r, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      ctx.strokeStyle = 'rgba(234, 179, 8, 0.5)';
      ctx.lineWidth = 4;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.78, 0, Math.PI * 2);
      ctx.stroke();

      ctx.font = 'bold 116px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.lineWidth = 7;
      ctx.strokeStyle = 'rgba(15, 20, 24, 0.75)';
      ctx.strokeText('H', cx, cy + 3);
      ctx.fillStyle = 'rgba(234, 179, 8, 0.9)';
      ctx.fillText('H', cx, cy + 3);

      const tex = this.configureColorTexture(new THREE.CanvasTexture(c));
      this.helipadOverlayMat = new THREE.MeshStandardMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        roughness: 0.85,
        metalness: 0.04,
        polygonOffset: true,
        polygonOffsetUnits: -2,
      });
      this.overlayPlaneGeo ||= new THREE.PlaneGeometry(TILE_SIZE, TILE_SIZE);
    }
    const mesh = new THREE.Mesh(this.overlayPlaneGeo, this.helipadOverlayMat);
    mesh.scale.set(sizeCells, sizeCells, 1);
    mesh.rotation.x = -Math.PI / 2;
    if (rotationDeg) mesh.rotation.z = (rotationDeg * Math.PI) / 180;
    mesh.position.set(x, 0.015, z);
    mesh.renderOrder = 2;
    mesh.receiveShadow = true;
    return mesh;
  }

  /** Flat twin-rail urban tram track overlay for ROAD/PAVERS cells at world (x, z). */
  createTramTrackOverlay(x = 0, z = 0, rotationDeg = 0) {
    if (!this.tramTrackOverlayMat) {
      const c = document.createElement('canvas');
      c.width = 128;
      c.height = 128;
      const ctx = c.getContext('2d');
      ctx.clearRect(0, 0, 128, 128);
      // Subtle recessed cobblestone/grout strip between rails
      ctx.fillStyle = 'rgba(46, 52, 58, 0.36)';
      ctx.fillRect(36, 0, 56, 128);
      // Faint tie seams
      ctx.fillStyle = 'rgba(26, 30, 34, 0.25)';
      for (let y = 6; y < 128; y += 16) {
        ctx.fillRect(38, y, 52, 3);
      }
      // Twin steel tram rails (embedded flush in street)
      for (const rx of [42, 82]) {
        ctx.fillStyle = 'rgba(20, 24, 28, 0.72)';
        ctx.fillRect(rx - 2, 0, 8, 128);
        ctx.fillStyle = 'rgba(182, 194, 206, 0.9)';
        ctx.fillRect(rx, 0, 4, 128);
      }
      const tex = this.configureColorTexture(new THREE.CanvasTexture(c));
      this.tramTrackOverlayMat = new THREE.MeshStandardMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        roughness: 0.55,
        metalness: 0.45,
        polygonOffset: true,
        polygonOffsetUnits: -2,
      });
      this.overlayPlaneGeo ||= new THREE.PlaneGeometry(TILE_SIZE, TILE_SIZE);
    }
    const mesh = new THREE.Mesh(this.overlayPlaneGeo, this.tramTrackOverlayMat);
    mesh.rotation.x = -Math.PI / 2;
    if (rotationDeg) mesh.rotation.z = (rotationDeg * Math.PI) / 180;
    mesh.position.set(x, 0.015, z);
    mesh.renderOrder = 2;
    mesh.receiveShadow = true;
    return mesh;
  }

  /** Flat 2x2 European traffic roundabout overlay at world (x, z). */
  createRoundaboutOverlay(x = 0, z = 0, sizeCells = 2, rotationDeg = 0) {
    if (!this.roundaboutOverlayMat) {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const ctx = c.getContext('2d');
      ctx.clearRect(0, 0, 256, 256);
      const cx = 128;
      const cy = 128;

      // Outer circular lane markings
      ctx.strokeStyle = 'rgba(226, 232, 240, 0.72)';
      ctx.lineWidth = 6;
      ctx.setLineDash([16, 12]);
      ctx.beginPath();
      ctx.arc(cx, cy, 114, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);

      // Stone curb ring
      ctx.fillStyle = 'rgba(156, 163, 175, 0.92)';
      ctx.beginPath();
      ctx.arc(cx, cy, 66, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(55, 65, 81, 0.65)';
      ctx.lineWidth = 3;
      ctx.stroke();

      // Inner manicured grass / cobblestone medallion
      ctx.fillStyle = 'rgba(72, 112, 68, 0.92)';
      ctx.beginPath();
      ctx.arc(cx, cy, 52, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(180, 174, 156, 0.85)';
      ctx.beginPath();
      ctx.arc(cx, cy, 18, 0, Math.PI * 2);
      ctx.fill();

      const tex = this.configureColorTexture(new THREE.CanvasTexture(c));
      this.roundaboutOverlayMat = new THREE.MeshStandardMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        roughness: 0.86,
        metalness: 0.04,
        polygonOffset: true,
        polygonOffsetUnits: -2,
      });
      this.overlayPlaneGeo ||= new THREE.PlaneGeometry(TILE_SIZE, TILE_SIZE);
    }
    const mesh = new THREE.Mesh(this.overlayPlaneGeo, this.roundaboutOverlayMat);
    mesh.scale.set(sizeCells, sizeCells, 1);
    mesh.rotation.x = -Math.PI / 2;
    if (rotationDeg) mesh.rotation.z = (rotationDeg * Math.PI) / 180;
    mesh.position.set(x, 0.015, z);
    mesh.renderOrder = 2;
    mesh.receiveShadow = true;
    return mesh;
  }

  /** Connected gravel road overlay for Ground/Sand/Grass/Pavers/Swamp/Mud cells at world (x, z) with neighbor mask (1=N, 2=E, 4=S, 8=W). */
  createGravelRoadOverlay(x = 0, z = 0, mask = 0) {
    if (!this.gravelRoadOverlayMats) {
      const maskCanvas = document.createElement('canvas');
      maskCanvas.width = 128;
      maskCanvas.height = 128;
      const maskCtx = maskCanvas.getContext('2d');

      this.gravelRoadOverlayMats = Array.from({ length: 16 }, (_, m) => {
        const c = document.createElement('canvas');
        c.width = 128;
        c.height = 128;
        const ctx = c.getContext('2d');
        ctx.clearRect(0, 0, 128, 128);

        const pad = 22;
        const span = 128 - pad * 2;
        const roadW = 58;
        const hasN = Boolean(m & 1);
        const hasE = Boolean(m & 2);
        const hasS = Boolean(m & 4);
        const hasW = Boolean(m & 8);
        const count = (hasN ? 1 : 0) + (hasE ? 1 : 0) + (hasS ? 1 : 0) + (hasW ? 1 : 0);

        // Pass 1: Draw unified roadbed into an offscreen mask canvas per layer so straights,
        // curved 90-degree turns, T-junctions, and crossroads never show overlapping alpha seams.
        const drawRoadLayer = (width, color, alpha) => {
          maskCtx.clearRect(0, 0, 128, 128);
          maskCtx.fillStyle = color;
          maskCtx.strokeStyle = color;
          maskCtx.lineWidth = width;
          maskCtx.lineCap = count === 1 ? 'round' : 'butt';

          const strokeSeg = (x1, y1, x2, y2) => {
            maskCtx.beginPath();
            maskCtx.moveTo(x1, y1);
            maskCtx.lineTo(x2, y2);
            maskCtx.stroke();
          };
          const strokeArc = (cx, cy, startA, endA) => {
            maskCtx.beginPath();
            maskCtx.arc(cx, cy, 64, startA, endA, false);
            maskCtx.stroke();
          };

          if (count === 0) {
            maskCtx.beginPath();
            maskCtx.arc(64, 64, width / 2, 0, Math.PI * 2);
            maskCtx.fill();
          } else if (count === 1) {
            if (hasN) strokeSeg(64, 0, 64, 64);
            else if (hasS) strokeSeg(64, 128, 64, 64);
            else if (hasW) strokeSeg(0, 64, 64, 64);
            else if (hasE) strokeSeg(128, 64, 64, 64);
          } else {
            if (hasN && hasS) strokeSeg(64, 0, 64, 128);
            if (hasW && hasE) strokeSeg(0, 64, 128, 64);
            if (hasN && hasE) strokeArc(128, 0, Math.PI / 2, Math.PI);
            if (hasE && hasS) strokeArc(128, 128, Math.PI, Math.PI * 1.5);
            if (hasS && hasW) strokeArc(0, 128, Math.PI * 1.5, Math.PI * 2);
            if (hasW && hasN) strokeArc(0, 0, 0, Math.PI / 2);
          }

          ctx.save();
          ctx.globalAlpha = alpha;
          ctx.drawImage(maskCanvas, 0, 0);
          ctx.restore();
        };

        drawRoadLayer(roadW + 11, 'rgb(92, 86, 76)', 0.22);
        drawRoadLayer(roadW + 5, 'rgb(104, 97, 86)', 0.45);
        drawRoadLayer(roadW, 'rgb(122, 115, 102)', 0.88);

        // Pass 2: Continuous wheel ruts tailored to straight, corner, T-junction, and crossroad topologies.
        const rutW = span * 0.14;
        const rut1 = pad + span * 0.31; // 48.04
        const rut2 = pad + span * 0.69; // 79.96
        const rutColor = 'rgba(82, 76, 67, 0.42)';

        const strokeRutArc = (cx, cy, radius, startA, endA) => {
          ctx.beginPath();
          ctx.arc(cx, cy, radius, startA, endA, false);
          ctx.stroke();
        };

        ctx.save();
        ctx.strokeStyle = rutColor;
        ctx.fillStyle = rutColor;
        ctx.lineWidth = rutW;
        ctx.lineCap = 'butt';

        if (count === 1) {
          // Dead-end stub
          if (hasN) {
            ctx.fillRect(rut1 - rutW / 2, 0, rutW, 64);
            ctx.fillRect(rut2 - rutW / 2, 0, rutW, 64);
          } else if (hasS) {
            ctx.fillRect(rut1 - rutW / 2, 64, rutW, 64);
            ctx.fillRect(rut2 - rutW / 2, 64, rutW, 64);
          } else if (hasW) {
            ctx.fillRect(0, rut1 - rutW / 2, 64, rutW);
            ctx.fillRect(0, rut2 - rutW / 2, 64, rutW);
          } else if (hasE) {
            ctx.fillRect(64, rut1 - rutW / 2, 64, rutW);
            ctx.fillRect(64, rut2 - rutW / 2, 64, rutW);
          }
        } else if (hasN && hasS && !hasE && !hasW) {
          // Straight N-S
          ctx.fillRect(rut1 - rutW / 2, 0, rutW, 128);
          ctx.fillRect(rut2 - rutW / 2, 0, rutW, 128);
        } else if (hasW && hasE && !hasN && !hasS) {
          // Straight W-E
          ctx.fillRect(0, rut1 - rutW / 2, 128, rutW);
          ctx.fillRect(0, rut2 - rutW / 2, 128, rutW);
        } else if (count === 2) {
          // 90-degree turns: smooth concentric arcs connecting vertical and horizontal ruts
          if (hasN && hasE) {
            strokeRutArc(128, 0, rut1, Math.PI / 2, Math.PI);
            strokeRutArc(128, 0, rut2, Math.PI / 2, Math.PI);
          } else if (hasE && hasS) {
            strokeRutArc(128, 128, rut1, Math.PI, Math.PI * 1.5);
            strokeRutArc(128, 128, rut2, Math.PI, Math.PI * 1.5);
          } else if (hasS && hasW) {
            strokeRutArc(0, 128, rut1, Math.PI * 1.5, Math.PI * 2);
            strokeRutArc(0, 128, rut2, Math.PI * 1.5, Math.PI * 2);
          } else if (hasW && hasN) {
            strokeRutArc(0, 0, rut1, 0, Math.PI / 2);
            strokeRutArc(0, 0, rut2, 0, Math.PI / 2);
          }
        } else if (count >= 3) {
          // T-junctions and 4-way crossroads: draw arm ruts cleanly to the hub + curved turn blends
          if (hasN) {
            ctx.fillRect(rut1 - rutW / 2, 0, rutW, pad + 10);
            ctx.fillRect(rut2 - rutW / 2, 0, rutW, pad + 10);
          }
          if (hasS) {
            ctx.fillRect(rut1 - rutW / 2, 128 - pad - 10, rutW, pad + 10);
            ctx.fillRect(rut2 - rutW / 2, 128 - pad - 10, rutW, pad + 10);
          }
          if (hasW) {
            ctx.fillRect(0, rut1 - rutW / 2, pad + 10, rutW);
            ctx.fillRect(0, rut2 - rutW / 2, pad + 10, rutW);
          }
          if (hasE) {
            ctx.fillRect(128 - pad - 10, rut1 - rutW / 2, pad + 10, rutW);
            ctx.fillRect(128 - pad - 10, rut2 - rutW / 2, pad + 10, rutW);
          }
          if (hasN && hasS) {
            ctx.fillRect(rut1 - rutW / 2, 0, rutW, 128);
            ctx.fillRect(rut2 - rutW / 2, 0, rutW, 128);
          }
          if (hasW && hasE) {
            ctx.fillRect(0, rut1 - rutW / 2, 128, rutW);
            ctx.fillRect(0, rut2 - rutW / 2, 128, rutW);
          }
          if (hasN && hasE) strokeRutArc(128, 0, rut1, Math.PI / 2, Math.PI);
          if (hasE && hasS) strokeRutArc(128, 128, rut1, Math.PI, Math.PI * 1.5);
          if (hasS && hasW) strokeRutArc(0, 128, rut1, Math.PI * 1.5, Math.PI * 2);
          if (hasW && hasN) strokeRutArc(0, 0, rut1, 0, Math.PI / 2);
        }
        ctx.restore();

        // Speckled gravel aggregate
        let seed = 3141 + m * 97;
        const rand = () => {
          seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
          return seed / 4294967296;
        };
        ctx.globalCompositeOperation = 'source-atop';
        for (let i = 0; i < 420; i++) {
          const px = rand() * 128;
          const py = rand() * 128;
          const rx = 1.2 + rand() * 1.8;
          const ry = 0.9 + rand() * 1.4;
          ctx.fillStyle = 'rgba(28, 25, 22, 0.35)';
          ctx.beginPath();
          ctx.ellipse(px + 0.6, py + 0.6, rx, ry, 0, 0, Math.PI * 2);
          ctx.fill();
          ctx.fillStyle = i % 3 === 0 ? 'rgba(176, 168, 152, 0.65)' : i % 3 === 1 ? 'rgba(136, 128, 114, 0.58)' : 'rgba(72, 68, 60, 0.55)';
          ctx.beginPath();
          ctx.ellipse(px, py, rx, ry, 0, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalCompositeOperation = 'source-over';

        const tex = this.configureColorTexture(new THREE.CanvasTexture(c));
        return new THREE.MeshStandardMaterial({
          map: tex,
          transparent: true,
          depthWrite: false,
          roughness: 0.94,
          metalness: 0.03,
          polygonOffset: true,
          polygonOffsetUnits: -2,
        });
      });
      this.overlayPlaneGeo ||= new THREE.PlaneGeometry(TILE_SIZE, TILE_SIZE);
    }
    const mesh = new THREE.Mesh(this.overlayPlaneGeo, this.gravelRoadOverlayMats[mask & 15]);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, 0.016, z);
    mesh.renderOrder = 2;
    mesh.receiveShadow = true;
    return mesh;
  }

  /** Seamless compacted stone & rocky bedrock surface patch at world (x, z). */
  createStoneBlock(x = 0, z = 0) {
    if (!this.stonePatchMats) {
      const size = 256;
      const c = document.createElement('canvas');
      c.width = size;
      c.height = size;
      const ctx = c.getContext('2d');

      const bumpCanvas = document.createElement('canvas');
      bumpCanvas.width = size;
      bumpCanvas.height = size;
      const bCtx = bumpCanvas.getContext('2d');

      let seed = 8822;
      const rand = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      };

      // Tileable Voronoi rock-plate grid (6x6 jittered cells) for fractured bedrock slabs
      const cells = 6;
      const cellSize = size / cells;
      const pts = [];
      for (let gy = 0; gy < cells; gy++) {
        for (let gx = 0; gx < cells; gx++) {
          pts.push({
            x: (gx + 0.15 + rand() * 0.7) * cellSize,
            y: (gy + 0.15 + rand() * 0.7) * cellSize,
            tone: (rand() - 0.5) * 26,
            warm: (rand() - 0.5) * 10,
          });
        }
      }

      const img = ctx.createImageData(size, size);
      const bImg = bCtx.createImageData(size, size);
      const data = img.data;
      const bData = bImg.data;

      for (let py = 0; py < size; py++) {
        const gy = Math.floor(py / cellSize);
        for (let px = 0; px < size; px++) {
          const gx = Math.floor(px / cellSize);
          let d1 = 1e9;
          let d2 = 1e9;
          let best = pts[0];
          for (let oy = -1; oy <= 1; oy++) {
            const ny = (gy + oy + cells) % cells;
            for (let ox = -1; ox <= 1; ox++) {
              const nx = (gx + ox + cells) % cells;
              const p = pts[ny * cells + nx];
              let dx = p.x - px;
              let dy = p.y - py;
              if (dx > size * 0.5) dx -= size;
              else if (dx < -size * 0.5) dx += size;
              if (dy > size * 0.5) dy -= size;
              else if (dy < -size * 0.5) dy += size;
              const d = Math.hypot(dx, dy);
              if (d < d1) {
                d2 = d1;
                d1 = d;
                best = p;
              } else if (d < d2) {
                d2 = d;
              }
            }
          }

          // Deterministic high-frequency rock grain & micro-pitting
          let h = Math.imul(px * 374761393 + py * 668265263, 1274126177) >>> 0;
          h ^= h >>> 13;
          const grain = ((h & 255) / 255 - 0.5) * 22;
          const edge = d2 - d1;
          // Crisp dark fracture seam between rock slabs
          const seam = edge < 2.2 ? (edge / 2.2) : 1;
          const bevel = Math.min(1, edge / 9);
          const base = 94 + best.tone + grain * 0.75 + (bevel - 0.5) * 14;
          const seamShade = 0.42 + 0.58 * seam;

          const idx = (py * size + px) * 4;
          data[idx] = Math.max(24, Math.min(220, (base + best.warm) * seamShade));
          data[idx + 1] = Math.max(24, Math.min(220, (base + 2) * seamShade));
          data[idx + 2] = Math.max(26, Math.min(225, (base + 5 - best.warm * 0.5) * seamShade));
          data[idx + 3] = 255;

          const bumpVal = Math.max(10, Math.min(245, (115 + best.tone * 1.4 + grain * 1.2) * seam + bevel * 38));
          bData[idx] = bumpVal;
          bData[idx + 1] = bumpVal;
          bData[idx + 2] = bumpVal;
          bData[idx + 3] = 255;
        }
      }
      ctx.putImageData(img, 0, 0);
      bCtx.putImageData(bImg, 0, 0);

      // Subtle jagged hairline cracks across bedrock plates
      for (let i = 0; i < 14; i++) {
        let sx = rand() * size;
        let sy = rand() * size;
        let ang = rand() * Math.PI * 2;
        ctx.strokeStyle = 'rgba(28, 30, 34, 0.48)';
        bCtx.strokeStyle = 'rgba(25, 25, 25, 0.65)';
        ctx.lineWidth = 1.1;
        bCtx.lineWidth = 1.4;
        ctx.beginPath();
        bCtx.beginPath();
        ctx.moveTo(sx, sy);
        bCtx.moveTo(sx, sy);
        for (let s = 0; s < 4; s++) {
          ang += (rand() - 0.5) * 0.9;
          sx += Math.cos(ang) * (7 + rand() * 10);
          sy += Math.sin(ang) * (7 + rand() * 10);
          ctx.lineTo(sx, sy);
          bCtx.lineTo(sx, sy);
        }
        ctx.stroke();
        bCtx.stroke();
      }

      const stoneTex = this.configureColorTexture(new THREE.CanvasTexture(c));
      stoneTex.wrapS = THREE.RepeatWrapping;
      stoneTex.wrapT = THREE.RepeatWrapping;
      const stoneBump = new THREE.CanvasTexture(bumpCanvas);
      stoneBump.wrapS = THREE.RepeatWrapping;
      stoneBump.wrapT = THREE.RepeatWrapping;
      stoneBump.anisotropy = this.maxAnisotropy;
      stoneBump.needsUpdate = true;

      this.stonePatchMats = Array.from({ length: SAND_PATCH_VARIANTS }, (_, variant) => {
        const mask = new THREE.CanvasTexture(createSandPatchMask(128, variant, SAND_PATCH_CELL_FRACTION));
        mask.channel = 1;
        return applyWorldSurfaceUv(new THREE.MeshStandardMaterial({
          map: stoneTex,
          bumpMap: stoneBump,
          bumpScale: 0.045,
          alphaMap: mask,
          transparent: true,
          depthWrite: false,
          roughness: 0.9,
          metalness: 0.05,
          polygonOffset: true,
          polygonOffsetUnits: -1,
        }));
      });
    }
    return this.createSeamlessSurfacePatch(x, z, this.stonePatchMats, 0.011);
  }

  /** Pre-builds shared sand patch textures and materials. */
  ensureSandPatchMats() {
    if (this.sandPatchMats) return;
    // sRGB colour space like every other colour map; without it the sand washes out to white.
    const sandTex = this.configureColorTexture(new THREE.CanvasTexture(createSandCanvas(256, SAND_PATTERN_CELLS, 42)));
    sandTex.wrapS = THREE.RepeatWrapping;
    sandTex.wrapT = THREE.RepeatWrapping;
    this.sandPatchMats = Array.from({ length: SAND_PATCH_VARIANTS }, (_, variant) => {
      const mask = new THREE.CanvasTexture(createSandPatchMask(128, variant, SAND_PATCH_CELL_FRACTION));
      mask.channel = 1;
      return applyWorldSurfaceUv(new THREE.MeshStandardMaterial({
        map: sandTex,
        alphaMap: mask,
        transparent: true,
        depthWrite: false,
        // Same response as the ground plane, so a patch matches sand painted into the map ground.
        roughness: 0.85,
        metalness: 0.1,
        polygonOffset: true,
        polygonOffsetUnits: -1,
      }));
    });
  }

  /**
   * Runtime sand patch for one cell (burned forest, destroyed turret) centred at world (x, z).
   * The rim is ragged and feathered through an alpha mask (uv1), while the sand pattern is
   * world-aligned (uv) so neighbouring patches merge into one continuous sand field.
   */
  createSandBlock(x = 0, z = 0) {
    this.ensureSandPatchMats();
    return this.createSeamlessSurfacePatch(x, z, this.sandPatchMats, 0.012);
  }

  /** Water / ice material: physically based clearcoat on the High preset, plain standard. */
  createSurfaceMaterial(params, clearcoatParams) {
    return this.physicalWater === false
      ? new THREE.MeshStandardMaterial(params)
      : new THREE.MeshPhysicalMaterial({ ...params, ...clearcoatParams });
  }

  createWaterBlock(grid = [[1]], waterType = 1) {
    if (!this.waterMat) {
      const ripples = this.isSoftwareGl ? null : this.waterTex.normal;
      this.waterMat = this.createSurfaceMaterial(
        {
          map: this.waterTex.color,
          normalMap: ripples,
          normalScale: new THREE.Vector2(0.3, 0.3),
          color: 0xffffff,
          roughness: 0.18,
          metalness: 0.1,
          polygonOffset: true,
          polygonOffsetUnits: -1,
        },
        {
          clearcoat: 1.0,
          clearcoatRoughness: 0.06,
          clearcoatNormalMap: ripples,
          clearcoatNormalScale: new THREE.Vector2(0.35, 0.35),
        }
      );
    }
    return createWaterSurface(grid, waterType, TILE_SIZE, this.waterMat, {
      lowQuality: this.isSoftwareGl || this.physicalWater === false,
    });
  }

  createIceBlock(grid = [[1]], iceType = 1) {
    if (!this.iceMat) {
      const tex = this.iceTex;
      this.iceMat = this.createSurfaceMaterial(
        {
          map: tex.color,
          roughnessMap: tex.rough,
          roughness: 1,
          bumpMap: this.isSoftwareGl ? null : tex.bump,
          bumpScale: 0.055,
          color: 0xffffff,
          metalness: 0.05,
          polygonOffset: true,
          polygonOffsetUnits: -1,
        },
        { clearcoat: 0.7, clearcoatRoughness: 0.08 }
      );
    }
    return createIceSurface(grid, iceType, TILE_SIZE, this.iceMat, {
      lowQuality: this.isSoftwareGl || this.physicalWater === false,
    });
  }

  createHedgehogBlock() {
    const group = new THREE.Group();
    this.propModels?.apply(group, 'HEDGEHOG');
    group.userData.batchTile = true;
    return markOwned(group, { materials: false });
  }

  createBarrelBlock() {
    const group = new THREE.Group();
    this.propModels?.apply(group, 'BARREL', { paintHex: 0xdc2626 });
    group.userData.batchTile = true;
    return markOwned(group, { materials: false });
  }

  /**
   * High-traction military asphalt road tile at world (x, z).
   * @param {number} x
   * @param {number} z
   * @param {number} neighborMask Bitmask of adjacent ROAD tiles (N=1, E=2, S=4, W=8).
   * @param {number} doubleLaneMask Bitmask indicating parallel second-lane direction (N=1, E=2, S=4, W=8).
   * @param {'none'|'std'|'wide'} cornerType Corner rounding mode for 90-degree turns.
   */
  createRoadBlock(x = 0, z = 0, neighborMask = 5, doubleLaneMask = 0, cornerType = 'std') {
    if (!this.roadMats) {
      // Ground layers stack by height plus a tiny polygonOffsetUnits tie-break. Never use
      // polygonOffsetFactor here: it scales with the steep isometric depth slope and pulls the
      // layer over anything standing just above it (tank tracks sank into the asphalt).
      const size = 256;
      let seed = 5150;
      const rand = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      };

      // 1. Weathered military asphalt + subtle bump
      const aCan = document.createElement('canvas');
      aCan.width = aCan.height = size;
      const aCtx = aCan.getContext('2d');
      const abCan = document.createElement('canvas');
      abCan.width = abCan.height = size;
      const abCtx = abCan.getContext('2d');

      aCtx.fillStyle = '#2a313c';
      aCtx.fillRect(0, 0, size, size);
      abCtx.fillStyle = '#808080';
      abCtx.fillRect(0, 0, size, size);

      for (let i = 0; i < 45; i++) {
        const px = rand() * size;
        const py = rand() * size;
        const r = 10 + rand() * 24;
        const inner = i % 2 === 0 ? 'rgba(54, 62, 74, 0.22)' : 'rgba(28, 33, 41, 0.24)';
        for (const ox of [-size, 0, size]) {
          for (const oy of [-size, 0, size]) {
            const cx = px + ox;
            const cy = py + oy;
            if (cx + r < 0 || cx - r > size || cy + r < 0 || cy - r > size) continue;
            const g = aCtx.createRadialGradient(cx, cy, 0, cx, cy, r);
            g.addColorStop(0, inner);
            g.addColorStop(1, 'rgba(0, 0, 0, 0)');
            aCtx.fillStyle = g;
            aCtx.fillRect(cx - r, cy - r, r * 2, r * 2);
          }
        }
      }
      for (let i = 0; i < 2400; i++) {
        const px = rand() * size;
        const py = rand() * size;
        const s = 1 + rand() * 1.4;
        const bright = i % 3 === 0;
        aCtx.fillStyle = bright ? 'rgba(110, 122, 138, 0.24)' : 'rgba(18, 22, 28, 0.30)';
        aCtx.fillRect(px, py, s, s);
        abCtx.fillStyle = bright ? 'rgba(210, 210, 210, 0.35)' : 'rgba(45, 45, 45, 0.35)';
        abCtx.fillRect(px, py, s, s);
      }
      // Subtle hairline tar-sealed cracks (wrapped across tile borders)
      for (let i = 0; i < 6; i++) {
        const pts = [[rand() * size, rand() * size]];
        let ang = rand() * Math.PI * 2;
        for (let k = 0; k < 5; k++) {
          ang += (rand() - 0.5) * 0.85;
          const [lx, ly] = pts[pts.length - 1];
          pts.push([lx + Math.cos(ang) * (8 + rand() * 14), ly + Math.sin(ang) * (8 + rand() * 14)]);
        }
        aCtx.strokeStyle = 'rgba(14, 17, 22, 0.55)';
        aCtx.lineWidth = 1.1;
        for (const ox of [-size, 0, size]) {
          for (const oy of [-size, 0, size]) {
            aCtx.beginPath();
            pts.forEach(([px, py], idx) => (idx ? aCtx.lineTo(px + ox, py + oy) : aCtx.moveTo(px + ox, py + oy)));
            aCtx.stroke();
          }
        }
      }

      const asphaltTex = this.configureColorTexture(new THREE.CanvasTexture(aCan));
      asphaltTex.wrapS = THREE.RepeatWrapping;
      asphaltTex.wrapT = THREE.RepeatWrapping;
      const asphaltBump = new THREE.CanvasTexture(abCan);
      asphaltBump.wrapS = THREE.RepeatWrapping;
      asphaltBump.wrapT = THREE.RepeatWrapping;
      asphaltBump.anisotropy = this.maxAnisotropy;
      asphaltBump.needsUpdate = true;

      // 2. Concrete curb / shoulder texture
      const sCan = document.createElement('canvas');
      sCan.width = sCan.height = size;
      const sCtx = sCan.getContext('2d');
      sCtx.fillStyle = '#4b586b';
      sCtx.fillRect(0, 0, size, size);
      for (let i = 0; i < 24; i++) {
        const sx = rand() * size;
        const sy = rand() * size;
        const sr = 8 + rand() * 18;
        const sg = sCtx.createRadialGradient(sx, sy, 0, sx, sy, sr);
        sg.addColorStop(0, i % 2 === 0 ? 'rgba(28, 34, 44, 0.16)' : 'rgba(135, 148, 168, 0.12)');
        sg.addColorStop(1, 'rgba(0, 0, 0, 0)');
        sCtx.fillStyle = sg;
        sCtx.fillRect(sx - sr, sy - sr, sr * 2, sr * 2);
      }
      for (let i = 0; i < 900; i++) {
        const px = rand() * size;
        const py = rand() * size;
        sCtx.fillStyle = i % 2 === 0 ? 'rgba(130, 145, 165, 0.22)' : 'rgba(42, 50, 62, 0.24)';
        sCtx.fillRect(px, py, 1.8, 1.8);
      }
      for (let g = 0; g < size; g += 32) {
        sCtx.fillStyle = 'rgba(28, 34, 44, 0.35)';
        sCtx.fillRect(g, 0, 1.5, size);
        sCtx.fillRect(0, g, size, 1.5);
        sCtx.fillStyle = 'rgba(180, 195, 215, 0.12)';
        sCtx.fillRect(g + 1.5, 0, 1, size);
        sCtx.fillRect(0, g + 1.5, size, 1);
      }
      const shoulderTex = this.configureColorTexture(new THREE.CanvasTexture(sCan));
      shoulderTex.wrapS = THREE.RepeatWrapping;
      shoulderTex.wrapT = THREE.RepeatWrapping;

      // 3. Worn amber road paint texture
      const stCan = document.createElement('canvas');
      stCan.width = stCan.height = size;
      const stCtx = stCan.getContext('2d');
      stCtx.fillStyle = '#d97706';
      stCtx.fillRect(0, 0, size, size);
      for (let i = 0; i < 16; i++) {
        const sx = rand() * size;
        const sy = rand() * size;
        const sr = 6 + rand() * 14;
        const sg = stCtx.createRadialGradient(sx, sy, 0, sx, sy, sr);
        sg.addColorStop(0, 'rgba(54, 46, 38, 0.24)');
        sg.addColorStop(1, 'rgba(0, 0, 0, 0)');
        stCtx.fillStyle = sg;
        stCtx.fillRect(sx - sr, sy - sr, sr * 2, sr * 2);
      }
      for (let i = 0; i < 550; i++) {
        const px = rand() * size;
        const py = rand() * size;
        stCtx.fillStyle = i % 3 === 0 ? 'rgba(251, 191, 36, 0.25)' : 'rgba(54, 46, 38, 0.24)';
        stCtx.fillRect(px, py, 2, 2);
      }
      const stripeTex = this.configureColorTexture(new THREE.CanvasTexture(stCan));
      stripeTex.wrapS = THREE.RepeatWrapping;
      stripeTex.wrapT = THREE.RepeatWrapping;

      this.roadMats = {
        asphalt: applyWorldSurfaceUv(new THREE.MeshStandardMaterial({
          map: asphaltTex,
          bumpMap: this.isSoftwareGl ? null : asphaltBump,
          bumpScale: 0.025,
          roughness: 0.78,
          metalness: 0.08,
          polygonOffset: true,
          polygonOffsetUnits: -1,
        })),
        shoulder: applyWorldSurfaceUv(new THREE.MeshStandardMaterial({
          map: shoulderTex,
          roughness: 0.85,
          metalness: 0.05,
          polygonOffset: true,
          polygonOffsetUnits: -2,
        })),
        stripe: applyWorldSurfaceUv(new THREE.MeshStandardMaterial({
          map: stripeTex,
          roughness: 0.65,
          metalness: 0.05,
          polygonOffset: true,
          polygonOffsetUnits: -3,
        })),
      };
    }
    const { asphalt, shoulder, stripe } = this.roadMats;
    const group = new THREE.Group();
    group.position.set(x, 0, z);

    const hasN = (neighborMask & 1) !== 0;
    const hasE = (neighborMask & 2) !== 0;
    const hasS = (neighborMask & 4) !== 0;
    const hasW = (neighborMask & 8) !== 0;
    const count = (hasN ? 1 : 0) + (hasE ? 1 : 0) + (hasS ? 1 : 0) + (hasW ? 1 : 0);
    const isCornerTurn = count === 2 && !(hasN && hasS) && !(hasE && hasW);
    const wideTurn = cornerType === 'wide';

    const dashVGeo = this.sharedGeometry('PlaneGeometry', 0.1, 0.52);
    const dashHGeo = this.sharedGeometry('PlaneGeometry', 0.52, 0.1);
    const addDash = (geo, dx, dz, ry = 0, parent = group) => {
      const dash = new THREE.Mesh(geo, stripe);
      dash.rotation.order = 'YXZ';
      dash.rotation.x = -Math.PI / 2;
      dash.rotation.y = ry;
      dash.position.set(dx, 0.015, dz);
      parent.add(dash);
    };

    if (isCornerTurn && cornerType !== 'none') {
      const cornerKey = wideTurn ? 'wide' : 'std';
      this.roadCornerGeos ||= {};
      if (!this.roadCornerGeos[cornerKey]) {
        const half = TILE_SIZE * 0.5;
        const r = wideTurn ? 1.85 : 0.9;
        const cw = 0.1;
        const curveSegs = wideTurn ? 16 : 10;

        // Canonical SW outer corner (hasN && hasE): arc at (-half + r, -half + r) in 2D Shape space.
        const slabShape = new THREE.Shape();
        slabShape.moveTo(-half, half);
        slabShape.lineTo(-half, -half + r);
        slabShape.absarc(-half + r, -half + r, r, Math.PI, Math.PI * 1.5, false);
        slabShape.lineTo(half, -half);
        slabShape.lineTo(half, half);
        slabShape.closePath();

        const curbShape = new THREE.Shape();
        curbShape.moveTo(-half, half);
        curbShape.lineTo(-half, -half + r);
        curbShape.absarc(-half + r, -half + r, r, Math.PI, Math.PI * 1.5, false);
        curbShape.lineTo(half, -half);
        curbShape.lineTo(half, -half + cw);
        curbShape.lineTo(-half + r, -half + cw);
        curbShape.absarc(-half + r, -half + r, r - cw, Math.PI * 1.5, Math.PI, true);
        curbShape.lineTo(-half + cw, half);
        curbShape.closePath();

        this.roadCornerGeos[cornerKey] = {
          slab: new THREE.ShapeGeometry(slabShape, curveSegs),
          curb: new THREE.ShapeGeometry(curbShape, curveSegs),
        };
      }
      const { slab: slabGeo, curb: curbGeo } = this.roadCornerGeos[cornerKey];
      const cornerYaw =
        hasN && hasE ? 0 : hasN && hasW ? Math.PI / 2 : hasS && hasW ? Math.PI : -Math.PI / 2;

      const cornerGroup = new THREE.Group();
      cornerGroup.rotation.y = cornerYaw;

      const slab = new THREE.Mesh(slabGeo, asphalt);
      slab.rotation.x = -Math.PI / 2;
      slab.position.y = 0.01;
      slab.receiveShadow = true;
      cornerGroup.add(slab);

      const curb = new THREE.Mesh(curbGeo, shoulder);
      curb.rotation.x = -Math.PI / 2;
      curb.position.y = 0.013;
      curb.receiveShadow = true;
      cornerGroup.add(curb);

      if (!wideTurn) {
        // Curved centerline dashes for 1-lane 90-degree turn (centered at inner corner (1, -1)).
        for (const frac of [0.24, 0.76]) {
          const t = frac * (Math.PI / 2);
          addDash(dashVGeo, 1 - Math.cos(t), -1 + Math.sin(t), t, cornerGroup);
        }
      }

      group.add(cornerGroup);
      group.userData.batchTile = true;
      return markOwned(group, { geometries: false, materials: false });
    }

    const slab = new THREE.Mesh(this.sharedGeometry('PlaneGeometry', TILE_SIZE, TILE_SIZE), asphalt);
    slab.rotation.x = -Math.PI / 2;
    slab.position.y = 0.01;
    slab.receiveShadow = true;
    group.add(slab);

    // Draw curbs only along edges without an adjacent road tile.
    const curbHGeo = this.sharedGeometry('PlaneGeometry', TILE_SIZE, 0.1);
    const curbVGeo = this.sharedGeometry('PlaneGeometry', 0.1, TILE_SIZE);
    if (!hasN) {
      const curb = new THREE.Mesh(curbHGeo, shoulder);
      curb.rotation.x = -Math.PI / 2;
      curb.position.set(0, 0.013, -0.95);
      curb.receiveShadow = true;
      group.add(curb);
    }
    if (!hasS) {
      const curb = new THREE.Mesh(curbHGeo, shoulder);
      curb.rotation.x = -Math.PI / 2;
      curb.position.set(0, 0.013, 0.95);
      curb.receiveShadow = true;
      group.add(curb);
    }
    if (!hasW) {
      const curb = new THREE.Mesh(curbVGeo, shoulder);
      curb.rotation.x = -Math.PI / 2;
      curb.position.set(-0.95, 0.013, 0);
      curb.receiveShadow = true;
      group.add(curb);
    }
    if (!hasE) {
      const curb = new THREE.Mesh(curbVGeo, shoulder);
      curb.rotation.x = -Math.PI / 2;
      curb.position.set(0.95, 0.013, 0);
      curb.receiveShadow = true;
      group.add(curb);
    }

    // Centerline / divider markings aligned to actual road width and connectivity.
    if (doubleLaneMask !== 0) {
      // Wide 2-lane avenue: place dashed divider along the shared seam between lanes.
      if ((doubleLaneMask & 4) !== 0 && !hasN) {
        addDash(dashHGeo, -0.52, 0.92);
        addDash(dashHGeo, 0.52, 0.92);
      } else if ((doubleLaneMask & 1) !== 0 && !hasS) {
        addDash(dashHGeo, -0.52, -0.92);
        addDash(dashHGeo, 0.52, -0.92);
      } else if ((doubleLaneMask & 2) !== 0 && !hasW) {
        addDash(dashVGeo, 0.92, -0.52);
        addDash(dashVGeo, 0.92, 0.52);
      } else if ((doubleLaneMask & 8) !== 0 && !hasE) {
        addDash(dashVGeo, -0.92, -0.52);
        addDash(dashVGeo, -0.92, 0.52);
      }
    } else if (count === 0) {
      addDash(dashVGeo, 0, -0.52);
      addDash(dashVGeo, 0, 0.52);
    } else if (count === 1) {
      if (hasN) addDash(dashVGeo, 0, -0.52);
      if (hasS) addDash(dashVGeo, 0, 0.52);
      if (hasW) addDash(dashHGeo, -0.52, 0);
      if (hasE) addDash(dashHGeo, 0.52, 0);
    } else if (count === 2 && hasN && hasS) {
      addDash(dashVGeo, 0, -0.52);
      addDash(dashVGeo, 0, 0.52);
    } else if (count === 2 && hasE && hasW) {
      addDash(dashHGeo, -0.52, 0);
      addDash(dashHGeo, 0.52, 0);
    }
    // T- and X-junctions (count >= 3, non-double-lane) stay clean inside the intersection box.
    group.userData.batchTile = true;
    return markOwned(group, { geometries: false, materials: false });
  }

  /** Pre-builds shared swamp patch textures and materials. */
  ensureSwampPatchMats() {
    if (this.swampPatchMats) return;
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#33291d';
    ctx.fillRect(0, 0, 256, 256);

    // Organic wet mud mottling + standing water pools + ripple highlights
    let seed = 1337;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 65; i++) {
      const px = rand() * 256;
      const py = rand() * 256;
      const r = 14 + rand() * 28;
      const inner = i % 2 === 0 ? 'rgba(35, 27, 18, 0.45)' : 'rgba(62, 50, 34, 0.35)';
      for (const ox of [-256, 0, 256]) {
        for (const oy of [-256, 0, 256]) {
          const cx = px + ox;
          const cy = py + oy;
          if (cx + r < 0 || cx - r > 256 || cy + r < 0 || cy - r > 256) continue;
          const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
          g.addColorStop(0, inner);
          g.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = g;
          ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
        }
      }
    }
    for (let i = 0; i < 18; i++) {
      const px = rand() * 256;
      const py = rand() * 256;
      const rx = 18 + rand() * 34;
      const ry = 12 + rand() * 24;
      const rot = rand() * Math.PI;
      const bound = Math.max(rx, ry);
      for (const ox of [-256, 0, 256]) {
        for (const oy of [-256, 0, 256]) {
          const cx = px + ox;
          const cy = py + oy;
          if (cx + bound < 0 || cx - bound > 256 || cy + bound < 0 || cy - bound > 256) continue;
          ctx.fillStyle = 'rgba(26, 62, 74, 0.72)';
          ctx.beginPath();
          ctx.ellipse(cx, cy, rx, ry, rot, 0, Math.PI * 2);
          ctx.fill();
          ctx.strokeStyle = 'rgba(105, 165, 182, 0.28)';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.ellipse(cx - 2, cy - 2, rx * 0.72, ry * 0.65, rot, 0.2, Math.PI * 1.1);
          ctx.stroke();
        }
      }
    }

    const swampTex = this.configureColorTexture(new THREE.CanvasTexture(c));
    swampTex.wrapS = THREE.RepeatWrapping;
    swampTex.wrapT = THREE.RepeatWrapping;

    this.swampPatchMats = Array.from({ length: SAND_PATCH_VARIANTS }, (_, variant) => {
      const mask = new THREE.CanvasTexture(createSandPatchMask(128, variant, SAND_PATCH_CELL_FRACTION));
      mask.channel = 1;
      return applyWorldSurfaceUv(new THREE.MeshStandardMaterial({
        map: swampTex,
        alphaMap: mask,
        transparent: true,
        depthWrite: false,
        roughness: 0.28,
        metalness: 0.25,
        polygonOffset: true,
        polygonOffsetUnits: -1,
      }));
    });
  }

  /** Seamless wet mud & flooded puddle patch at world (x, z). */
  createSwampBlock(x = 0, z = 0) {
    this.ensureSwampPatchMats();
    this.ensureShallowWaterPatchMats();
    // Keep strictly above road curb (0.013) and stripe (0.015) so adjacent swamp bleed never z-fights.
    return this.createSeamlessSurfacePatch(x, z, this.swampPatchMats, 0.017);
  }

  /** Pre-builds shared translucent shallow-water puddle textures and materials. */
  ensureShallowWaterPatchMats() {
    if (this.shallowWaterPatchMats) return;
    const c = document.createElement('canvas');
    c.width = 256;
    c.height = 256;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#1d627e';
    ctx.fillRect(0, 0, 256, 256);

    let seed = 2049;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    for (let i = 0; i < 40; i++) {
      const px = rand() * 256;
      const py = rand() * 256;
      const r = 16 + rand() * 32;
      const inner = i % 2 === 0 ? 'rgba(14, 58, 78, 0.45)' : 'rgba(56, 148, 178, 0.32)';
      for (const ox of [-256, 0, 256]) {
        for (const oy of [-256, 0, 256]) {
          const cx = px + ox;
          const cy = py + oy;
          if (cx + r < 0 || cx - r > 256 || cy + r < 0 || cy - r > 256) continue;
          const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
          g.addColorStop(0, inner);
          g.addColorStop(1, 'rgba(0, 0, 0, 0)');
          ctx.fillStyle = g;
          ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
        }
      }
    }
    for (let i = 0; i < 20; i++) {
      const px = rand() * 256;
      const py = rand() * 256;
      const rx = 14 + rand() * 28;
      const ry = 10 + rand() * 20;
      const rot = rand() * Math.PI;
      const bound = Math.max(rx, ry);
      for (const ox of [-256, 0, 256]) {
        for (const oy of [-256, 0, 256]) {
          const cx = px + ox;
          const cy = py + oy;
          if (cx + bound < 0 || cx - bound > 256 || cy + bound < 0 || cy - bound > 256) continue;
          ctx.strokeStyle = 'rgba(175, 232, 250, 0.36)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.ellipse(cx - 2, cy - 2, rx * 0.72, ry * 0.65, rot, 0.2, Math.PI * 1.1);
          ctx.stroke();
        }
      }
    }

    const shallowTex = this.configureColorTexture(new THREE.CanvasTexture(c));
    shallowTex.wrapS = THREE.RepeatWrapping;
    shallowTex.wrapT = THREE.RepeatWrapping;

    this.shallowWaterPatchMats = Array.from({ length: SAND_PATCH_VARIANTS }, (_, variant) => {
      const mask = new THREE.CanvasTexture(createSandPatchMask(128, variant, SAND_PATCH_CELL_FRACTION));
      mask.channel = 1;
      return applyWorldSurfaceUv(new THREE.MeshStandardMaterial({
        map: shallowTex,
        alphaMap: mask,
        transparent: true,
        opacity: 0.54,
        depthWrite: false,
        roughness: 0.14,
        metalness: 0.25,
        polygonOffset: true,
        polygonOffsetUnits: -1,
      }));
    });
  }

  /** Semi-transparent shallow-water puddle overlay at world (x, z), preserving underlying roads & markings. */
  createShallowWaterOverlay(x = 0, z = 0) {
    this.ensureShallowWaterPatchMats();
    return this.createSeamlessSurfacePatch(x, z, this.shallowWaterPatchMats, 0.017);
  }

  /** Seamless glossy crude oil slick patch at world (x, z) with a 3D burning inferno rig. */
  createOilSlickBlock(x = 0, z = 0) {
    if (!this.oilPatchMats) {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#050609';
      ctx.fillRect(0, 0, 256, 256);
      let seed = 4242;
      const rand = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      };
      // Deep viscous tar swirls and iridescent hydrocarbon sheen
      for (let i = 0; i < 32; i++) {
        const px = rand() * 256;
        const py = rand() * 256;
        const r = 16 + rand() * 34;
        const grad = ctx.createRadialGradient(px, py, 2, px, py, r);
        if (i % 3 === 0) {
          grad.addColorStop(0, 'rgba(72, 42, 18, 0.42)');
          grad.addColorStop(0.6, 'rgba(32, 20, 12, 0.24)');
        } else if (i % 3 === 1) {
          grad.addColorStop(0, 'rgba(24, 54, 78, 0.38)');
          grad.addColorStop(0.6, 'rgba(38, 28, 64, 0.25)');
        } else {
          grad.addColorStop(0, 'rgba(14, 16, 22, 0.75)');
          grad.addColorStop(0.6, 'rgba(8, 10, 14, 0.35)');
        }
        grad.addColorStop(1, 'rgba(5, 6, 9, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(px, py, r, 0, Math.PI * 2);
        ctx.fill();
      }
      // Glossy petroleum contour bands
      for (let i = 0; i < 14; i++) {
        const px = rand() * 256;
        const py = rand() * 256;
        const rx = 18 + rand() * 36;
        const ry = 10 + rand() * 22;
        ctx.strokeStyle = i % 2 === 0 ? 'rgba(96, 68, 38, 0.26)' : 'rgba(56, 88, 112, 0.24)';
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.ellipse(px, py, rx, ry, rand() * Math.PI, 0.2, Math.PI * 1.35);
        ctx.stroke();
      }
      const oilTex = this.configureColorTexture(new THREE.CanvasTexture(c));
      oilTex.wrapS = THREE.RepeatWrapping;
      oilTex.wrapT = THREE.RepeatWrapping;

      this.oilPatchMats = Array.from({ length: SAND_PATCH_VARIANTS }, (_, variant) => {
        const mask = new THREE.CanvasTexture(createSandPatchMask(128, variant, SAND_PATCH_CELL_FRACTION));
        mask.channel = 1;
        return applyWorldSurfaceUv(new THREE.MeshStandardMaterial({
          map: oilTex,
          alphaMap: mask,
          transparent: true,
          depthWrite: false,
          roughness: 0.08,
          metalness: 0.82,
          polygonOffset: true,
          polygonOffsetUnits: -2,
        }));
      });
    }

    if (!this.oilFireBedMat) {
      // 1. Incandescent boiling napalm / magma fire-bed texture
      const bedCanvas = document.createElement('canvas');
      bedCanvas.width = 256;
      bedCanvas.height = 256;
      const bctx = bedCanvas.getContext('2d');
      bctx.clearRect(0, 0, 256, 256);

      const cx = 128;
      const cy = 128;
      const baseGrad = bctx.createRadialGradient(cx, cy, 6, cx, cy, 122);
      baseGrad.addColorStop(0, 'rgba(255, 245, 190, 0.98)');
      baseGrad.addColorStop(0.26, 'rgba(255, 175, 35, 0.92)');
      baseGrad.addColorStop(0.55, 'rgba(255, 78, 10, 0.82)');
      baseGrad.addColorStop(0.8, 'rgba(185, 20, 4, 0.45)');
      baseGrad.addColorStop(1, 'rgba(80, 5, 0, 0)');
      bctx.fillStyle = baseGrad;
      bctx.fillRect(0, 0, 256, 256);

      let fSeed = 918273;
      const fRand = () => {
        fSeed = (Math.imul(fSeed, 1664525) + 1013904223) >>> 0;
        return fSeed / 4294967296;
      };
      // Boiling fiery pockets & white-hot magma fissures
      for (let i = 0; i < 36; i++) {
        const ang = fRand() * Math.PI * 2;
        const dist = Math.sqrt(fRand()) * 84;
        const px = cx + Math.cos(ang) * dist;
        const py = cy + Math.sin(ang) * dist;
        const r = 10 + fRand() * 24;
        const g = bctx.createRadialGradient(px, py, 0, px, py, r);
        if (i % 3 === 0) {
          g.addColorStop(0, 'rgba(255, 252, 225, 0.95)');
          g.addColorStop(0.45, 'rgba(255, 196, 55, 0.7)');
        } else {
          g.addColorStop(0, 'rgba(255, 140, 20, 0.88)');
          g.addColorStop(0.55, 'rgba(235, 45, 8, 0.5)');
        }
        g.addColorStop(1, 'rgba(200, 20, 0, 0)');
        bctx.fillStyle = g;
        bctx.beginPath();
        bctx.arc(px, py, r, 0, Math.PI * 2);
        bctx.fill();
      }

      const bedTex = this.configureColorTexture(new THREE.CanvasTexture(bedCanvas));
      this.oilFireBedMat = new THREE.MeshBasicMaterial({
        map: bedTex,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        polygonOffset: true,
        polygonOffsetUnits: -3,
      });

      // 2. 3D Volumetric multi-tongue flame sheet texture
      const flameCanvas = document.createElement('canvas');
      flameCanvas.width = 256;
      flameCanvas.height = 256;
      const fctx = flameCanvas.getContext('2d');
      fctx.clearRect(0, 0, 256, 256);

      const drawFlameTongue = (tx, baseW, topY, lean) => {
        // Outer crimson-orange roaring envelope
        const outerG = fctx.createLinearGradient(tx, 252, tx + lean, topY);
        outerG.addColorStop(0, 'rgba(255, 110, 15, 0.95)');
        outerG.addColorStop(0.35, 'rgba(255, 82, 10, 0.92)');
        outerG.addColorStop(0.72, 'rgba(235, 32, 6, 0.65)');
        outerG.addColorStop(1, 'rgba(160, 10, 0, 0)');
        fctx.fillStyle = outerG;
        fctx.beginPath();
        fctx.moveTo(tx - baseW, 254);
        fctx.quadraticCurveTo(tx - baseW * 0.85 + lean * 0.3, (254 + topY) * 0.52, tx + lean, topY);
        fctx.quadraticCurveTo(tx + baseW * 0.85 + lean * 0.3, (254 + topY) * 0.52, tx + baseW, 254);
        fctx.closePath();
        fctx.fill();

        // Mid golden-amber flame body
        const midTop = topY + (254 - topY) * 0.18;
        const midG = fctx.createLinearGradient(tx, 252, tx + lean * 0.8, midTop);
        midG.addColorStop(0, 'rgba(255, 230, 110, 0.98)');
        midG.addColorStop(0.45, 'rgba(255, 165, 30, 0.92)');
        midG.addColorStop(0.85, 'rgba(255, 75, 12, 0.45)');
        midG.addColorStop(1, 'rgba(255, 50, 0, 0)');
        fctx.fillStyle = midG;
        fctx.beginPath();
        fctx.moveTo(tx - baseW * 0.65, 254);
        fctx.quadraticCurveTo(tx - baseW * 0.5 + lean * 0.25, (254 + midTop) * 0.55, tx + lean * 0.8, midTop);
        fctx.quadraticCurveTo(tx + baseW * 0.5 + lean * 0.25, (254 + midTop) * 0.55, tx + baseW * 0.65, 254);
        fctx.closePath();
        fctx.fill();

        // Inner white-hot core tongue
        const coreTop = topY + (254 - topY) * 0.44;
        const coreG = fctx.createLinearGradient(tx, 254, tx + lean * 0.5, coreTop);
        coreG.addColorStop(0, 'rgba(255, 255, 240, 1)');
        coreG.addColorStop(0.55, 'rgba(255, 238, 155, 0.9)');
        coreG.addColorStop(1, 'rgba(255, 180, 40, 0)');
        fctx.fillStyle = coreG;
        fctx.beginPath();
        fctx.moveTo(tx - baseW * 0.36, 254);
        fctx.quadraticCurveTo(tx - baseW * 0.24, (254 + coreTop) * 0.58, tx + lean * 0.5, coreTop);
        fctx.quadraticCurveTo(tx + baseW * 0.24, (254 + coreTop) * 0.58, tx + baseW * 0.36, 254);
        fctx.closePath();
        fctx.fill();
      };

      drawFlameTongue(72, 46, 42, -10);
      drawFlameTongue(184, 44, 48, 12);
      drawFlameTongue(128, 62, 14, 4);

      const flameTex = this.configureColorTexture(new THREE.CanvasTexture(flameCanvas));
      this.oilFlameSheetMat = new THREE.MeshBasicMaterial({
        map: flameTex,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
        side: THREE.DoubleSide,
      });

      // 3. Boiling bubble ring texture
      const ringCanvas = document.createElement('canvas');
      ringCanvas.width = 128;
      ringCanvas.height = 128;
      const rctx = ringCanvas.getContext('2d');
      const rg = rctx.createRadialGradient(64, 64, 10, 64, 64, 60);
      rg.addColorStop(0, 'rgba(255, 120, 10, 0)');
      rg.addColorStop(0.55, 'rgba(255, 140, 20, 0.25)');
      rg.addColorStop(0.82, 'rgba(255, 235, 140, 0.95)');
      rg.addColorStop(0.94, 'rgba(255, 90, 10, 0.6)');
      rg.addColorStop(1, 'rgba(200, 20, 0, 0)');
      rctx.fillStyle = rg;
      rctx.fillRect(0, 0, 128, 128);
      const ringTex = this.configureColorTexture(new THREE.CanvasTexture(ringCanvas));
      this.oilBoilRingMat = new THREE.MeshBasicMaterial({
        map: ringTex,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      });
    }

    const group = this.createSeamlessSurfacePatch(x, z, this.oilPatchMats, 0.019);
    group.userData.oilCellHash = Math.abs(Math.round(x / TILE_SIZE) * 73856093 ^ Math.round(z / TILE_SIZE) * 19349663);
    return group;
  }

  /** Lazily creates and caches shared geometries for burning oil slick rigs. */
  ensureOilBurnGeometries() {
    if (this.oilFireBedGeo) return;
    const bedSpan = TILE_SIZE * 1.18;
    this.oilFireBedGeo = new THREE.PlaneGeometry(bedSpan, bedSpan);
    this.oilFireWaveGeo = new THREE.PlaneGeometry(bedSpan * 0.84, bedSpan * 0.84);
    this.oilFlameTongueGeo = new THREE.PlaneGeometry(1, 1);
    this.oilFlameTongueGeo.translate(0, 0.48, 0);
    this.oilBoilRingGeo = new THREE.PlaneGeometry(0.75, 0.75);
  }

  /** Lazily attaches a 3D burning inferno rig when an oil slick tile ignites. */
  attachOilBurnRig(group) {
    if (group.userData.burnRig) return group.userData.burnRig;
    if (!this.oilFireBedMat) {
      this.createOilSlickBlock(0, 0);
    }
    this.ensureOilBurnGeometries();

    const burnGroup = new THREE.Group();
    burnGroup.visible = false;

    const fireBed = new THREE.Mesh(this.oilFireBedGeo, this.oilFireBedMat);
    fireBed.rotation.x = -Math.PI / 2;
    fireBed.position.y = 0.024;
    burnGroup.add(fireBed);

    const fireWave = new THREE.Mesh(this.oilFireWaveGeo, this.oilFireBedMat);
    fireWave.rotation.x = -Math.PI / 2;
    fireWave.rotation.z = 1.1;
    fireWave.position.y = 0.03;
    burnGroup.add(fireWave);

    const tongueSpecs = [
      { x: 0.0, z: 0.0, yaw: 0.25, w: 1.45, h: 1.15, phase: 0.0 },
      { x: 0.0, z: 0.0, yaw: 1.82, w: 1.38, h: 1.08, phase: 1.4 },
      { x: -0.38, z: -0.32, yaw: 0.78, w: 1.05, h: 0.88, phase: 2.3 },
      { x: 0.4, z: -0.28, yaw: 2.15, w: 1.02, h: 0.84, phase: 3.6 },
      { x: -0.32, z: 0.38, yaw: 1.35, w: 1.08, h: 0.9, phase: 4.8 },
      { x: 0.36, z: 0.34, yaw: 2.72, w: 1.0, h: 0.82, phase: 5.7 },
    ];
    const flameTongues = tongueSpecs.map((spec) => {
      const mesh = new THREE.Mesh(this.oilFlameTongueGeo, this.oilFlameSheetMat);
      mesh.position.set(spec.x, 0.02, spec.z);
      mesh.rotation.y = spec.yaw;
      mesh.scale.set(spec.w, spec.h, 1);
      burnGroup.add(mesh);
      return { mesh, ...spec };
    });

    const boilSpecs = [
      { x: -0.28, z: 0.18, phase: 0.0 },
      { x: 0.32, z: -0.22, phase: 0.35 },
      { x: 0.05, z: 0.34, phase: 0.68 },
    ];
    const boilRings = boilSpecs.map((spec) => {
      const rMesh = new THREE.Mesh(this.oilBoilRingGeo, this.oilBoilRingMat);
      rMesh.rotation.x = -Math.PI / 2;
      rMesh.position.set(spec.x, 0.034, spec.z);
      burnGroup.add(rMesh);
      return { mesh: rMesh, ...spec };
    });

    markOwned(burnGroup, { geometries: false, materials: false });
    group.userData.batchTile = false;
    delete group.updateMatrixWorld;
    group.add(burnGroup);
    group.updateMatrixWorld(true);
    const rig = {
      burnGroup,
      fireBed,
      fireWave,
      flameTongues,
      boilRings,
      phaseOffset: ((group.userData.oilCellHash ?? 0) % 100) * 0.0628,
    };
    group.userData.burnRig = rig;
    return rig;
  }

  /** Dynamically animates the 3D burning oil slick fire-bed, boiling rings, and flame crown. */
  updateOilSlickBurn(mesh, isBurning, intensity = 1, time = 0) {
    if (!isBurning || intensity <= 0.01) {
      if (mesh?.userData?.burnRig) {
        mesh.userData.burnRig.burnGroup.visible = false;
      }
      return;
    }
    const rig = mesh?.userData?.burnRig || (mesh ? this.attachOilBurnRig(mesh) : null);
    if (!rig) return;
    rig.burnGroup.visible = true;
    const s = Math.max(0.25, Math.min(1.15, intensity));
    const t = time + rig.phaseOffset;

    const pulseA = 1 + Math.sin(t * 11.5) * 0.07 + Math.cos(t * 19.0) * 0.04;
    const pulseB = 1 + Math.cos(t * 14.2) * 0.09 + Math.sin(t * 23.5) * 0.05;
    rig.fireBed.scale.setScalar((0.72 + 0.28 * s) * pulseA);
    rig.fireBed.rotation.z = t * 0.35;
    rig.fireWave.scale.setScalar((0.68 + 0.32 * s) * pulseB);
    rig.fireWave.rotation.z = -t * 0.55 + 1.1;

    for (const tongue of rig.flameTongues) {
      const p = t * 13.0 + tongue.phase;
      const stretchY = 0.78 + 0.26 * Math.sin(p) + 0.14 * Math.cos(p * 1.65);
      const stretchX = 0.88 + 0.15 * Math.cos(p * 0.85);
      tongue.mesh.scale.set(
        tongue.w * stretchX * (0.65 + 0.35 * s),
        tongue.h * stretchY * (0.55 + 0.45 * s),
        1
      );
      tongue.mesh.rotation.z = Math.sin(p * 0.7) * 0.12;
      tongue.mesh.rotation.x = Math.cos(p * 0.55) * 0.09;
    }

    for (const ring of rig.boilRings) {
      const cycle = (t * 1.45 + ring.phase) % 1;
      const ringScale = (0.22 + cycle * 0.78) * (0.6 + 0.4 * s);
      ring.mesh.scale.setScalar(ringScale);
      ring.mesh.rotation.z = t * 1.2 + ring.phase * 6.28;
    }
  }

  /** Pre-builds shared crater decal textures, materials, and sculpted rim geometry. */
  ensureCraterAssets() {
    if (this.craterMats && this.craterRimGeo) return;
    if (!this.craterMats) {
      const c = document.createElement('canvas');
      c.width = 256;
      c.height = 256;
      const ctx = c.getContext('2d');
      ctx.clearRect(0, 0, 256, 256);

      const cx = 128;
      const cy = 128;

      let seed = 4242;
      const rand = () => {
        seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
        return seed / 4294967296;
      };

      // 1. Star-shaped soot / blast scorch rays radiating outward
      for (let i = 0; i < 22; i++) {
        const ang = (i / 22) * Math.PI * 2 + (rand() - 0.5) * 0.22;
        const len = 76 + rand() * 44;
        const spread = 0.08 + rand() * 0.14;
        const grad = ctx.createRadialGradient(cx, cy, 10, cx, cy, len);
        grad.addColorStop(0, 'rgba(12, 10, 9, 0.85)');
        grad.addColorStop(0.55, 'rgba(28, 22, 18, 0.52)');
        grad.addColorStop(1, 'rgba(28, 22, 18, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(cx + Math.cos(ang - spread) * len, cy + Math.sin(ang - spread) * len);
        ctx.lineTo(cx + Math.cos(ang + spread) * len, cy + Math.sin(ang + spread) * len);
        ctx.closePath();
        ctx.fill();
      }

      // 2. Deep bowl gradient: charred pit -> churned earth -> faded edge
      const bowlGrad = ctx.createRadialGradient(cx, cy, 6, cx, cy, 98);
      bowlGrad.addColorStop(0, 'rgba(10, 9, 8, 1.0)');
      bowlGrad.addColorStop(0.38, 'rgba(24, 19, 15, 0.98)');
      bowlGrad.addColorStop(0.65, 'rgba(58, 45, 34, 0.82)');
      bowlGrad.addColorStop(0.84, 'rgba(72, 58, 44, 0.42)');
      bowlGrad.addColorStop(1, 'rgba(72, 58, 44, 0)');
      ctx.fillStyle = bowlGrad;
      ctx.beginPath();
      ctx.arc(cx, cy, 98, 0, Math.PI * 2);
      ctx.fill();

      // 3. Radial fracture cracks in surrounding ground/asphalt
      ctx.strokeStyle = 'rgba(15, 13, 12, 0.72)';
      for (let i = 0; i < 11; i++) {
        let ang = (i / 11) * Math.PI * 2 + (rand() - 0.5) * 0.3;
        let dist = 46;
        ctx.lineWidth = 1.6 + rand() * 1.4;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(ang) * dist, cy + Math.sin(ang) * dist);
        for (let s = 0; s < 3; s++) {
          dist += 16 + rand() * 14;
          ang += (rand() - 0.5) * 0.35;
          ctx.lineTo(cx + Math.cos(ang) * dist, cy + Math.sin(ang) * dist);
        }
        ctx.stroke();
      }

      // 4. Scattered blast gravel & ash flecks
      for (let i = 0; i < 55; i++) {
        const ang = rand() * Math.PI * 2;
        const dist = 20 + rand() * 88;
        const r = 1.2 + rand() * 2.8;
        ctx.fillStyle = i % 3 === 0 ? 'rgba(92, 78, 62, 0.65)' : 'rgba(20, 18, 16, 0.65)';
        ctx.beginPath();
        ctx.arc(cx + Math.cos(ang) * dist, cy + Math.sin(ang) * dist, r, 0, Math.PI * 2);
        ctx.fill();
      }

      const decalTex = new THREE.CanvasTexture(c);
      decalTex.colorSpace = THREE.SRGBColorSpace;
      decalTex.needsUpdate = true;

      this.craterMats = {
        decal: new THREE.MeshStandardMaterial({
          map: decalTex,
          transparent: true,
          depthWrite: false,
          roughness: 0.96,
          metalness: 0.02,
          polygonOffset: true,
          polygonOffsetUnits: -2,
        }),
        earth: new THREE.MeshStandardMaterial({
          color: 0xffffff,
          vertexColors: true,
          roughness: 0.98,
          metalness: 0.02,
        }),
        rubble: new THREE.MeshStandardMaterial({
          color: 0x1c1917,
          roughness: 0.95,
          metalness: 0.05,
        }),
        rubbleDark: new THREE.MeshStandardMaterial({
          color: 0x110f0e,
          roughness: 0.97,
          metalness: 0.04,
        }),
      };

      // Continuous 3D sculpted dark blast crater funnel + jagged scorched rim (linear RGB vertex colors)
      const angSegs = 28;
      const ringRadii = [0.06, 0.28, 0.48, 0.62, 0.78, 0.96];
      const ringHeights = [0.018, 0.022, 0.068, 0.098, 0.042, 0.016];
      const ringWeights = [0.05, 0.25, 0.85, 1.0, 0.5, 0.05];
      const ringColors = [
        [0.008, 0.007, 0.006], // deep charred pit center
        [0.012, 0.010, 0.009], // soot pit wall
        [0.028, 0.022, 0.017], // scorched inner lip
        [0.045, 0.035, 0.026], // dark churned earth / charred asphalt crest
        [0.026, 0.021, 0.017], // dark soot slope
        [0.014, 0.012, 0.010], // ash fade to ground
      ];
      const positions = [];
      const colors = [];
      const indices = [];

      for (let r = 0; r < ringRadii.length; r++) {
        const baseR = ringRadii[r];
        const baseY = ringHeights[r];
        const w = ringWeights[r];
        const [cr, cg, cb] = ringColors[r];
        for (let a = 0; a < angSegs; a++) {
          const ang = (a / angSegs) * Math.PI * 2;
          const n1 = Math.sin(ang * 3 + 0.7) * 0.55 + Math.cos(ang * 5 - 1.1) * 0.4;
          const n2 = Math.sin(ang * 11 + 2.3 + r * 0.9) * 0.3;
          const rad = Math.max(0.02, baseR + (n1 * 0.085 + n2 * 0.035) * (r === 0 ? 0.3 : 1.0));
          const y = Math.max(0.016, baseY + (n1 * 0.026 + n2 * 0.016) * w);
          positions.push(Math.cos(ang) * rad, y, Math.sin(ang) * rad);
          const shade = 0.85 + (n1 + n2) * 0.16;
          colors.push(cr * shade, cg * shade, cb * shade);
        }
      }

      // Close the inner pit floor with an opaque center vertex so ground never shows through
      const centerIdx = positions.length / 3;
      positions.push(0, 0.018, 0);
      colors.push(0.008, 0.007, 0.006);
      for (let a = 0; a < angSegs; a++) {
        const aNext = (a + 1) % angSegs;
        indices.push(centerIdx, aNext, a);
      }

      for (let r = 0; r < ringRadii.length - 1; r++) {
        for (let a = 0; a < angSegs; a++) {
          const aNext = (a + 1) % angSegs;
          const i0 = r * angSegs + a;
          const i1 = r * angSegs + aNext;
          const i2 = (r + 1) * angSegs + a;
          const i3 = (r + 1) * angSegs + aNext;
          indices.push(i0, i1, i2, i1, i3, i2);
        }
      }

      const rimGeo = new THREE.BufferGeometry();
      rimGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      rimGeo.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
      rimGeo.setIndex(indices);
      rimGeo.computeVertexNormals();
      rimGeo.userData.batchGeometryKey = 'crater-rim';
      this.craterRimGeo = rimGeo;
    }
  }

  /** Pre-warms lazy procedural combat/destruction assets during sector load. */
  prewarmCombatAssets() {
    if (!this.isSoftwareGl) {
      this.loadPowerUpsGlbModel();
    }
    if (typeof document === 'undefined') return;
    this.ensureSandPatchMats();
    this.ensureSwampPatchMats();
    this.ensureShallowWaterPatchMats();
    this.ensureCraterAssets();
  }

  /** Naturalistic blast crater with scorch rays, radial cracks, and jagged dirt rim. */
  createCraterBlock(x = 0, z = 0) {
    this.ensureCraterAssets();

    const { decal, earth, rubble, rubbleDark } = this.craterMats;
    const group = new THREE.Group();
    group.position.set(x, 0, z);

    // Deterministic per-cell orientation so neighboring craters don't look cloned
    const hash = (Math.imul(Math.round(x * 13), 73856093) ^ Math.imul(Math.round(z * 17), 19349663)) >>> 0;
    group.rotation.y = ((hash % 360) * Math.PI) / 180;

    // Textured blast scorch + outward soot rays
    const pitDecal = new THREE.Mesh(
      this.sharedGeometry('PlaneGeometry', TILE_SIZE * 1.24, TILE_SIZE * 1.24),
      decal
    );
    pitDecal.rotation.x = -Math.PI / 2;
    pitDecal.position.y = 0.017;
    pitDecal.receiveShadow = true;
    group.add(pitDecal);

    // Sculpted 3D dark crater funnel & blast rim
    const rimMesh = new THREE.Mesh(this.craterRimGeo, earth);
    rimMesh.castShadow = true;
    rimMesh.receiveShadow = true;
    group.add(rimMesh);

    // Scattered charred debris & ejected chunks around the rim and outer blast zone
    const chunkGeo = this.sharedGeometry('DodecahedronGeometry', 0.085, 0);
    const chunkPlacements = [
      { ang: 0.38, rad: 0.66, sx: 1.4, sy: 0.45, sz: 0.9, dark: false },
      { ang: 0.92, rad: 0.92, sx: 0.85, sy: 0.5, sz: 0.75, dark: true },
      { ang: 1.55, rad: 0.76, sx: 1.15, sy: 0.6, sz: 1.25, dark: false },
      { ang: 2.15, rad: 0.98, sx: 0.7, sy: 0.4, sz: 0.9, dark: true },
      { ang: 2.75, rad: 0.62, sx: 1.5, sy: 0.42, sz: 0.85, dark: true },
      { ang: 3.45, rad: 0.84, sx: 1.0, sy: 0.55, sz: 1.1, dark: false },
      { ang: 4.18, rad: 0.71, sx: 1.3, sy: 0.48, sz: 0.8, dark: true },
      { ang: 4.82, rad: 0.95, sx: 0.8, sy: 0.38, sz: 0.7, dark: false },
      { ang: 5.35, rad: 0.68, sx: 1.25, sy: 0.52, sz: 0.95, dark: true },
      { ang: 5.88, rad: 0.88, sx: 0.95, sy: 0.44, sz: 1.15, dark: false },
    ];
    chunkPlacements.forEach((c, i) => {
      const chunk = new THREE.Mesh(chunkGeo, c.dark ? rubbleDark : rubble);
      chunk.position.set(Math.cos(c.ang) * c.rad, 0.036, Math.sin(c.ang) * c.rad);
      chunk.scale.set(c.sx, c.sy, c.sz);
      chunk.rotation.set(i * 0.7, c.ang + i * 0.9, i * 0.5);
      chunk.castShadow = true;
      chunk.receiveShadow = true;
      group.add(chunk);
    });

    group.userData.batchTile = true;
    return markOwned(group, { geometries: false, materials: false });
  }

  /** Destructible steel pressurized water tower structure. */
  createWaterTowerBlock() {
    const group = new THREE.Group();
    this.propModels?.apply(group, 'WATER_TOWER');
    group.userData.batchTile = true;
    return markOwned(group, { materials: false });
  }

  createRailBlock(x = 0, z = 0, neighborMask = 5) {
    return buildRailBlock(this, x, z, neighborMask);
  }

  createRailBridgeBlock(x = 0, z = 0, neighborMask = 5) {
    return buildRailBridgeBlock(this, x, z, neighborMask);
  }

  createRailCurveBlock(x = 0, z = 0, rotationDeg = 0) {
    return buildRailCurveBlock(this, x, z, rotationDeg);
  }

  createRailTJunctionBlock(x = 0, z = 0, rotationDeg = 0) {
    return buildRailTJunctionBlock(this, x, z, rotationDeg);
  }

  createRailTJunctionLeftBlock(x = 0, z = 0, rotationDeg = 0) {
    return buildRailTJunctionLeftBlock(this, x, z, rotationDeg);
  }

  createContainerBlock(colorIndex = 0, orientation = 'ns', spanCells = 1) {
    return buildContainerBlock(this, colorIndex, orientation, spanCells);
  }

  updateContainerDamage(mesh, hp, maxHp = 8) {
    refreshContainerDamage(this, mesh, hp, maxHp);
  }

  createRailCarBlock(orientation = 'ns', variant = 'closed', spanCells = 1, colorIndex = 0) {
    return buildRailCarBlock(this, orientation, variant, spanCells, colorIndex);
  }

  createArmoredLocomotiveBlock(paintHex = 0x4c403c, glowHex = 0xfef08a) {
    return buildArmoredLocomotiveBlock(this, paintHex, glowHex);
  }

  createArmoredRailCarBlock(kind = 'ARMORED_TURRET_CAR', paintHex = 0x4c403c) {
    return buildArmoredRailCarBlock(this, kind, paintHex);
  }

  createArmoredTrainWreckBlock(kind = 'ARMORED_TURRET_CAR') {
    return buildArmoredTrainWreckBlock(this, kind);
  }

  /** Burnt wreck of a freight wagon or locomotive; `kind` is the intact mesh's `railStockKind`. */
  createRailStockWreckBlock(kind = 'closed') {
    return buildRailStockWreckBlock(this, kind);
  }

  updateRailCarDamage(mesh, hp, maxHp = 10) {
    refreshRailCarDamage(this, mesh, hp, maxHp);
  }

  createLocomotiveBlock(orientation = 'ns', spanCells = 1) {
    return buildLocomotiveBlock(this, orientation, spanCells);
  }

  updateLocomotiveDamage(mesh, hp, maxHp = 16) {
    refreshLocomotiveDamage(this, mesh, hp, maxHp);
  }

  createCrushableProp(kind, theme = 'urban', seed = 0) {
    return buildCrushableProp(this, kind, theme, seed);
  }

  loadPowerUpsGlbModel() {
    if (this.isSoftwareGl || this.glbPowerUpsRequested || this.glbPowerUpParts) return;
    this.glbPowerUpsRequested = true;
    getTankGltfLoader(this.renderer).load(
      resolvePublicUrl('./models/powerups.glb'),
      (gltf) => {
        gltf.scene.updateMatrixWorld(true);
        const partsByType = {};
        for (const type of Object.values(POWERUP)) {
          const rootNode = gltf.scene.getObjectByName(`Powerup_${type}`);
          if (!rootNode) continue;
          const entries = [];
          rootNode.traverse((node) => {
            if (!node.isMesh) return;
            const mesh = node.clone();
            node.matrixWorld.decompose(mesh.position, mesh.quaternion, mesh.scale);
            mesh.castShadow = true;
            mesh.receiveShadow = true;
            let animKind = null;
            if (node.name.startsWith('Anim_Pulse_')) animKind = 'pulse';
            else if (node.name.startsWith('Anim_Led_')) animKind = 'led';
            else if (node.name.startsWith('Anim_Beacon_')) animKind = 'beacon';
            else if (node.name.startsWith('Anim_Dish_')) animKind = 'dish';
            entries.push({ mesh, animKind });
          });
          partsByType[type] = entries;
        }
        this.glbPowerUpParts = partsByType;
        const pending = this.pendingPowerUpRigs || [];
        pending.forEach(({ group, type }) => this.applyGlbPowerUpModel(group, type));
        this.pendingPowerUpRigs = [];
      },
      undefined,
      (err) => {
        this.pendingPowerUpRigs = [];
        console.warn('PowerUps GLB unavailable, using grounded procedural fallback.', err);
      }
    );
  }

  applyGlbPowerUpModel(group, type) {
    const entries = this.glbPowerUpParts?.[type];
    if (!entries || !group || group.userData.disposed) return;

    while (group.children.length > 0) {
      const ch = group.children[0];
      group.remove(ch);
      disposeOwned(ch);
    }

    const animParts = [];
    for (const { mesh: src, animKind } of entries) {
      const clone = src.clone();
      if (animKind === 'pulse' || animKind === 'led' || animKind === 'beacon') {
        const clonedMat = clone.material?.clone?.();
        if (clonedMat) {
          markMaterialOwned(clonedMat);
          clone.material = clonedMat;
          animParts.push({
            kind: animKind,
            mesh: clone,
            mat: clonedMat,
            baseIntensity: clonedMat.emissiveIntensity ?? 1.0,
          });
        }
      } else if (animKind === 'dish') {
        animParts.push({
          kind: 'dish',
          mesh: clone,
          baseRotY: clone.rotation.y,
        });
      }
      group.add(clone);
    }
    group.userData.animParts = animParts;
  }

  loadAirDropGlbModel() {
    if (this.isSoftwareGl || this.glbAirDropRequested || this.glbAirDropParts) return;
    this.glbAirDropRequested = true;
    getTankGltfLoader(this.renderer).load(
      resolvePublicUrl('./models/air_drop.glb'),
      (gltf) => {
        gltf.scene.updateMatrixWorld(true);
        const parts = { crate: [], chute: [] };
        const chuteNode = gltf.scene.getObjectByName('AirDropChute');
        gltf.scene.traverse((node) => {
          if (!node.isMesh) return;
          const mesh = node.clone();
          node.matrixWorld.decompose(mesh.position, mesh.quaternion, mesh.scale);
          mesh.castShadow = true;
          mesh.receiveShadow = true;
          let inChute = false;
          for (let cur = node; cur; cur = cur.parent) {
            if (cur === chuteNode || cur.name === 'AirDropChute') {
              inChute = true;
              break;
            }
          }
          if (inChute) parts.chute.push(mesh);
          else parts.crate.push(mesh);
        });
        this.glbAirDropParts = parts;
        const pending = this.pendingAirDropRigs || [];
        pending.forEach((rig) => this.applyGlbAirDropModel(rig));
        this.pendingAirDropRigs = [];
      },
      undefined,
      (err) => {
        this.pendingAirDropRigs = [];
        console.warn('Air drop GLB unavailable, using procedural rig.', err);
      }
    );
  }

  applyGlbAirDropModel(rig) {
    const parts = this.glbAirDropParts;
    if (!parts || !rig?.crateGroup || !rig?.chuteGroup) return;
    const clearChildren = (grp) => {
      while (grp.children.length > 0) {
        const ch = grp.children[0];
        if (ch === rig.chuteGroup) break;
        grp.remove(ch);
        disposeOwned(ch);
      }
    };
    // Remove fallback crate children while keeping chuteGroup
    for (let i = rig.crateGroup.children.length - 1; i >= 0; i--) {
      const ch = rig.crateGroup.children[i];
      if (ch === rig.chuteGroup) continue;
      rig.crateGroup.remove(ch);
      disposeOwned(ch);
    }
    clearChildren(rig.chuteGroup);

    for (const src of parts.crate) {
      rig.crateGroup.add(src.clone());
    }
    for (const src of parts.chute) {
      rig.chuteGroup.add(src.clone());
    }
  }

  createAirDropRig() {
    const root = new THREE.Group();

    // Ground landing zone marker (stays at y = 0.05 while the crate descends)
    const ringGeo = new THREE.RingGeometry(0.95, 1.18, 40);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    });
    const landingRing = new THREE.Mesh(ringGeo, ringMat);
    landingRing.position.y = 0.05;
    root.add(landingRing);

    const crateGroup = new THREE.Group();
    root.add(crateGroup);

    const chuteGroup = new THREE.Group();
    crateGroup.add(chuteGroup);

    const rig = { root, landingRing, crateGroup, chuteGroup };

    if (this.glbAirDropParts) {
      this.applyGlbAirDropModel(rig);
      markOwned(landingRing);
      return rig;
    }

    // Minimal placeholder while air_drop.glb loads (or in software GL mode)
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(1.5, 1.15, 1.5),
      new THREE.MeshStandardMaterial({ color: 0x3b4d36, roughness: 0.7, metalness: 0.25 })
    );
    body.position.y = 0.65;
    body.castShadow = true;
    crateGroup.add(body);

    markOwned(root);
    if (!this.isSoftwareGl) {
      this.pendingAirDropRigs ||= [];
      this.pendingAirDropRigs.push(rig);
      this.loadAirDropGlbModel();
    }
    return rig;
  }

  createPowerUpMesh(type) {
    const group = new THREE.Group();
    group.userData.powerUpType = type;
    group.userData.phase = Math.random() * Math.PI * 2;
    group.userData.animParts = [];

    if (this.glbPowerUpParts?.[type]) {
      this.applyGlbPowerUpModel(group, type);
      return group;
    }

    const color = POWERUP_TYPES[type]?.colorHex ?? 0xf59e0b;
    const core = new THREE.Mesh(
      new THREE.BoxGeometry(0.8, 0.5, 0.8),
      new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.5, roughness: 0.35, metalness: 0.5 })
    );
    core.position.y = 0.3;
    core.castShadow = true;
    group.add(core);

    markOwned(group);
    if (!this.isSoftwareGl) {
      this.pendingPowerUpRigs ||= [];
      this.pendingPowerUpRigs.push({ group, type });
      this.loadPowerUpsGlbModel();
    }
    return group;
  }

  createOutdoorPerimeter({ quality = 'high' } = {}) {
    const effectiveQuality = this.isSoftwareGl ? 'low' : quality;
    const anisotropy = Math.min(4, this.renderer?.capabilities?.getMaxAnisotropy?.() || 1);
    return createMountainPerimeter((GRID_SIZE * TILE_SIZE) / 2, {
      lowQuality: effectiveQuality === 'low',
      quality: effectiveQuality,
      anisotropy,
    });
  }

  /** Lightweight thematic 3D silhouettes placed behind the far edges of the arena. */
  createThemePerimeterProps(theme = 'urban', halfSpan = 40, seed = 1) {
    const group = new THREE.Group();
    if (this.isSoftwareGl) return markOwned(group, { materials: false });

    const rng = mulberry32((seed ^ 0x9e3779b9) >>> 0);

    if (!this.themePropMats) {
      const makeTex = (drawFn, w = 256, h = 256) => {
        const c = document.createElement('canvas');
        c.width = w;
        c.height = h;
        drawFn(c.getContext('2d'), w, h);
        const tex = this.configureColorTexture(new THREE.CanvasTexture(c));
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        return tex;
      };

      const facadeTex = makeTex((ctx, w, h) => {
        ctx.fillStyle = '#384152';
        ctx.fillRect(0, 0, w, h);
        const r = mulberry32(101);
        for (let i = 0; i < 650; i++) {
          ctx.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.06)';
          ctx.fillRect(r() * w, r() * h, 2, 1.5);
        }
        ctx.fillStyle = '#2d3544';
        for (let y = 0; y < h; y += 64) ctx.fillRect(0, y, w, 5);
        for (let y = 14; y < h; y += 48) {
          for (let x = 14; x < w; x += 44) {
            const lit = ((x * 7 + y * 13) % 11) < 4;
            ctx.fillStyle = 'rgba(10, 14, 20, 0.5)';
            ctx.fillRect(x - 2, y - 2, 28, 32);
            const wg = ctx.createLinearGradient(0, y, 0, y + 28);
            if (lit) {
              wg.addColorStop(0, '#fef08a');
              wg.addColorStop(1, '#ca8a04');
            } else {
              wg.addColorStop(0, '#2a374b');
              wg.addColorStop(1, '#111827');
            }
            ctx.fillStyle = wg;
            ctx.fillRect(x, y, 24, 28);
          }
        }
        const ao = ctx.createLinearGradient(0, h * 0.72, 0, h);
        ao.addColorStop(0, 'rgba(0,0,0,0)');
        ao.addColorStop(1, 'rgba(0,0,0,0.38)');
        ctx.fillStyle = ao;
        ctx.fillRect(0, h * 0.72, w, h * 0.28);
      });

      const siloTex = makeTex((ctx, w, h) => {
        ctx.fillStyle = '#4b5563';
        ctx.fillRect(0, 0, w, h);
        const r = mulberry32(202);
        for (let i = 0; i < 500; i++) {
          ctx.fillStyle = r() > 0.5 ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.06)';
          ctx.fillRect(r() * w, r() * h, 2, 2);
        }
        for (let y = 0; y < h; y += 64) {
          ctx.fillStyle = '#334155';
          ctx.fillRect(0, y, w, 5);
          ctx.fillStyle = 'rgba(255,255,255,0.08)';
          ctx.fillRect(0, y + 5, w, 2);
          for (let x = 8; x < w; x += 24) {
            ctx.fillStyle = '#1e293b';
            ctx.fillRect(x, y + 8, 3, 3);
          }
        }
        ctx.fillStyle = '#d97706';
        ctx.fillRect(0, h * 0.42, w, 26);
        ctx.fillStyle = '#1f2937';
        for (let x = 0; x < w; x += 48) ctx.fillRect(x, h * 0.42, 24, 26);
        for (let i = 0; i < 16; i++) {
          ctx.fillStyle = 'rgba(20, 24, 28, 0.25)';
          ctx.fillRect(r() * w, r() * h, 2 + r() * 4, 14 + r() * 34);
        }
      });

      const rockTex = makeTex((ctx, w, h) => {
        const r = mulberry32(303);
        const img = ctx.createImageData(w, h);
        const d = img.data;
        const bands = [
          [124, 97, 60],
          [156, 126, 84],
          [109, 84, 51],
          [166, 137, 94],
        ];
        for (let y = 0; y < h; y++) {
          for (let x = 0; x < w; x++) {
            const u = (x / w) * Math.PI * 2;
            const v = (y / h) * Math.PI * 2;
            const wave = Math.sin(u * 2 + 0.6 * Math.sin(v * 3)) * 10 + Math.sin(u * 5) * 4;
            const sy = ((y + wave) % h + h) % h;
            const b = bands[Math.floor(sy / 24) % bands.length];
            const grain = (r() - 0.5) * 22 + Math.sin(u * 3 + v * 2) * 8;
            const idx = (y * w + x) * 4;
            d[idx] = Math.max(0, Math.min(255, b[0] + grain));
            d[idx + 1] = Math.max(0, Math.min(255, b[1] + grain * 0.85));
            d[idx + 2] = Math.max(0, Math.min(255, b[2] + grain * 0.65));
            d[idx + 3] = 255;
          }
        }
        ctx.putImageData(img, 0, 0);
        ctx.strokeStyle = 'rgba(38, 28, 16, 0.45)';
        ctx.lineWidth = 1.5;
        for (let i = 0; i < 8; i++) {
          let fx = r() * w;
          let fy = r() * h;
          ctx.beginPath();
          ctx.moveTo(fx, fy);
          for (let s = 0; s < 5; s++) {
            fx += (r() - 0.5) * 14;
            fy += 10 + r() * 14;
            ctx.lineTo(fx, fy);
          }
          ctx.stroke();
        }
      });

      this.themePropMats = {
        facade: new THREE.MeshStandardMaterial({ map: facadeTex, roughness: 0.82, metalness: 0.15 }),
        roof: new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.9, metalness: 0.1 }),
        curb: new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.88, metalness: 0.1 }),
        silo: new THREE.MeshStandardMaterial({ map: siloTex, roughness: 0.55, metalness: 0.55 }),
        sandstone: new THREE.MeshStandardMaterial({ map: rockTex, roughness: 0.92 }),
        beacon: new THREE.MeshStandardMaterial({
          color: 0xef4444,
          emissive: 0xef4444,
          emissiveIntensity: 0.75,
        }),
      };
    }

    const m = this.themePropMats;
    if (!this.perimeterBuildingCatalog) {
      this.perimeterBuildingCatalog = new PerimeterBuildingCatalog(
        (type, ...args) => this.sharedGeometry(type, ...args),
        (tex) => this.configureColorTexture(tex)
      );
    }

    // Irregular, map-seeded offsets along the far North (pz < 0) and West (px < 0) edges,
    // seated on the flat apron between the arena border and the mountain slope.
    const farSlots = [];
    for (let pos = -halfSpan + 4.5 + rng() * 3.0; pos <= halfSpan - 4.5; pos += 7.2 + rng() * 6.8) {
      const depthN = halfSpan + 3.1 + rng() * 2.2;
      const rotN = (Math.floor(rng() * 4) * Math.PI) / 2;
      farSlots.push({ px: pos, pz: -depthN, rot: rotN });
    }
    for (let pos = -halfSpan + 4.5 + rng() * 3.0; pos <= halfSpan - 4.5; pos += 7.2 + rng() * 6.8) {
      const depthW = halfSpan + 3.1 + rng() * 2.2;
      const rotW = (Math.floor(rng() * 4) * Math.PI) / 2;
      farSlots.push({ px: -depthW, pz: pos, rot: rotW });
    }

    farSlots.forEach(({ px, pz, rot }, idx) => {
      if (theme === 'urban' || theme === 'capital') {
        const kind = ALL_URBAN_BUILDING_KINDS[Math.floor(rng() * ALL_URBAN_BUILDING_KINDS.length)];
        const bldg = this.perimeterBuildingCatalog.build(kind);
        bldg.position.set(px, 0, pz);
        bldg.rotation.y = rot;
        group.add(bldg);
      } else if (theme === 'industrial') {
        if (rng() < 0.32) {
          const silo = new THREE.Mesh(this.sharedGeometry('CylinderGeometry', 1.55, 1.55, 4.0, 12), m.silo);
          silo.position.set(px, 1.8, pz);
          group.add(silo);
          const dome = new THREE.Mesh(this.sharedGeometry('SphereGeometry', 1.5, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), m.roof);
          dome.position.set(px, 3.8, pz);
          group.add(dome);
        } else {
          const kind = CIVIC_INDUSTRIAL_BUILDING_KINDS[Math.floor(rng() * CIVIC_INDUSTRIAL_BUILDING_KINDS.length)];
          const bldg = this.perimeterBuildingCatalog.build(kind);
          bldg.position.set(px, 0, pz);
          bldg.rotation.y = rot;
          group.add(bldg);
        }
      } else if (theme === 'desert') {
        const mesa = new THREE.Group();
        const baseMesa = new THREE.Mesh(this.sharedGeometry('CylinderGeometry', 2.2, 3.1, 1.6 + (idx % 2) * 0.8, 7), m.sandstone);
        baseMesa.position.y = 0.7;
        mesa.add(baseMesa);
        const capMesa = new THREE.Mesh(this.sharedGeometry('CylinderGeometry', 1.2, 1.9, 1.1, 7), m.sandstone);
        capMesa.position.set(0.3, 1.9, -0.2);
        mesa.add(capMesa);
        mesa.scale.setScalar(0.75 + rng() * 0.55);
        mesa.rotation.y = rng() * Math.PI * 2;
        mesa.position.set(px, 0, pz);
        group.add(mesa);
      } else if (theme === 'coast') {
        const bollard = new THREE.Mesh(this.sharedGeometry('CylinderGeometry', 0.32, 0.42, 0.9, 8), m.silo);
        bollard.position.set(px, 0.35, pz);
        group.add(bollard);
        if (rng() < 0.4) {
          const light = new THREE.Mesh(this.sharedGeometry('SphereGeometry', 0.24, 8, 8), m.beacon);
          light.position.set(px, 0.95, pz);
          group.add(light);
        }
      }
    });

    return markOwned(group, { materials: false });
  }

  /**
   * Contract cargo: TOW_CONTAINER from props.glb with runtime Prop_Painted tinting, ground ring, and floating badge.
   */
  createTowContainerMesh(code = 'A') {
    const group = new THREE.Group();
    const ringMat = markMaterialOwned(
      new THREE.MeshBasicMaterial({ color: 0x94a3b8, transparent: true, opacity: 0.85, side: THREE.DoubleSide })
    );
    const ring = new THREE.Mesh(new THREE.RingGeometry(1.02, 1.18, 28), ringMat);
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.04;
    group.add(ring);

    const bodyGroup = new THREE.Group();
    this.propModels?.apply(bodyGroup, 'TOW_CONTAINER', { paintHex: 0x94a3b8 });
    group.add(bodyGroup);

    const spriteMat = markMaterialOwned(
      new THREE.SpriteMaterial({ transparent: true, depthTest: true, depthWrite: false })
    );
    const sprite = new THREE.Sprite(spriteMat);
    sprite.position.set(0, 1.85, 0);
    sprite.scale.set(1.35, 1.35, 1);
    sprite.renderOrder = 3;
    group.add(sprite);

    let current = null;
    const badges = {
      unknown: ['?', `CARGO ${code}`, '#94a3b8', 0x94a3b8],
      real: ['★', `CARGO ${code}`, '#f59e0b', 0xf59e0b],
      decoy: ['✕', 'DECOY', '#ef4444', 0xdc2626],
    };
    group.userData.setIntel = (intel, ringOpacity = 0.85) => {
      ringMat.opacity = ringOpacity;
      if (intel === current) return;
      current = intel;
      const [glyph, caption, hex, paintHex] = badges[intel] || badges.unknown;
      this.propModels?.recolor(bodyGroup, { paintHex });
      ringMat.color.set(hex);
      spriteMat.map = this.getContractBadgeTexture(glyph, caption, hex);
      spriteMat.needsUpdate = true;
    };
    group.userData.setIntel('unknown');
    return markOwned(group, { materials: false });
  }

  /** Tow cable: a unit-length steel rod along +Z, scaled to the hitch-to-container distance. */
  createTowCableMesh() {
    const mat = markMaterialOwned(
      new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.6, metalness: 0.7 })
    );
    const geo = new THREE.CylinderGeometry(0.045, 0.045, 1, 6);
    geo.rotateX(Math.PI / 2);
    const cable = new THREE.Mesh(geo, mat);
    cable.visible = false;
    return markOwned(cable);
  }

  /** Floating amber badge over the harbour master tank that carries the manifest. */
  createHarborMasterMarker() {
    const spriteMat = markMaterialOwned(
      new THREE.SpriteMaterial({
        map: this.getContractBadgeTexture('⚑', 'MANIFEST', '#fbbf24'),
        transparent: true,
        depthTest: true,
        depthWrite: false,
      })
    );
    const sprite = new THREE.Sprite(spriteMat);
    sprite.position.set(0, 2.6, 0);
    sprite.scale.set(1.3, 1.3, 1);
    sprite.renderOrder = 3;
    return markOwned(sprite, { geometries: false });
  }

  /**
   * Non-destructible Southern Delivery & Extraction Pad visual framing.
   */
  createDeliveryPadMesh(pad) {
    const group = new THREE.Group();
    const width = pad.maxX - pad.minX;
    const depth = pad.maxZ - pad.minZ;
    group.position.set(pad.centerX, 0.03, pad.centerZ);

    const borderMat = markMaterialOwned(
      new THREE.MeshStandardMaterial({
        color: 0x38bdf8,
        emissive: 0x0284c7,
        emissiveIntensity: 0.55,
        roughness: 0.35,
        metalness: 0.5,
      })
    );
    const cornerMat = markMaterialOwned(
      new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.8 })
    );

    const thickness = 0.22;
    const northBar = new THREE.Mesh(new THREE.BoxGeometry(width, 0.06, thickness), borderMat);
    northBar.position.set(0, 0.02, -depth / 2 + thickness / 2);
    group.add(northBar);

    const southBar = new THREE.Mesh(new THREE.BoxGeometry(width, 0.06, thickness), borderMat);
    southBar.position.set(0, 0.02, depth / 2 - thickness / 2);
    group.add(southBar);

    const westBar = new THREE.Mesh(new THREE.BoxGeometry(thickness, 0.06, depth), borderMat);
    westBar.position.set(-width / 2 + thickness / 2, 0.02, 0);
    group.add(westBar);

    const eastBar = new THREE.Mesh(new THREE.BoxGeometry(thickness, 0.06, depth), borderMat);
    eastBar.position.set(width / 2 - thickness / 2, 0.02, 0);
    group.add(eastBar);

    for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) {
      const pylon = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.22, 0.42, 8), cornerMat);
      pylon.position.set(sx * (width / 2 - 0.2), 0.2, sz * (depth / 2 - 0.2));
      group.add(pylon);

      const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.13, 8, 8), borderMat);
      beacon.position.set(sx * (width / 2 - 0.2), 0.46, sz * (depth / 2 - 0.2));
      group.add(beacon);
    }

    group.userData = { borderMat };
    return markOwned(group);
  }
}
