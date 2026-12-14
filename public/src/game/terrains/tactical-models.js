/** Procedural 3D builders for rail tracks, containers, rail cars, and crushable props. */

import * as THREE from 'three';
import { TILE_SIZE } from '../levels.js';
import { markOwned } from '../render/dispose.js';
import { getSharedGltfLoader } from '../render/gltf-loader.js';
import { applyPropMicroFinish } from '../render/prop-finish.js';

const RAIL_CAR_BODY_HEXES = Object.freeze([0xb43c28, 0x2563eb, 0x2e6f40, 0xca8a04]);

const CAR_MODEL_KEYS = Object.freeze(['CAR_SEDAN', 'CAR_SUV', 'CAR_VAN']);
const CAR_WRECK_MODEL_KEYS = Object.freeze([
  'CAR_SEDAN_WRECK',
  'CAR_SUV_WRECK',
  'CAR_VAN_WRECK',
]);
export const CAR_PAINT_COLORS = Object.freeze([
  0xe2e8f0, // Pearl Silver
  0xf8fafc, // Alpine White
  0x64748b, // Slate Grey
  0x334155, // Graphite Charcoal
  0x1e293b, // Obsidian Black
  0x991b1b, // Crimson Red
  0x7f1d1d, // Burgundy Wine
  0xdc2626, // Signal Red
  0x1e3a8a, // Midnight Navy
  0x2563eb, // Cobalt Blue
  0x0284c7, // Azure Blue
  0x166534, // Racing Green
  0x3f6212, // Olive Moss
  0x0f766e, // Deep Teal
  0xd97706, // Amber Ochre
  0xeab308, // Mustard Yellow
  0xc2410c, // Burnt Terracotta
  0xd6d3d1, // Champagne Stone
  0x78350f, // Espresso Bronze
  0x581c87, // Plum Metallic
]);

/** Blender tactical terrain GLB pack loader (single mesh per geometry + cached Three.js color materials). */
export class TacticalModels {
  constructor(renderer = null) {
    this.url = new URL('../../../models/terrain/tactical.glb', import.meta.url).href;
    this.railBridgeUrl = new URL('../../../models/terrain/railway_bridge.glb', import.meta.url).href;
    this.prefix = 'TACTICAL';
    this.renderer = renderer;
    this.templates = new Map();
    this.tintedMaterials = new Map();
    this.ready = false;
    this.disposed = false;
  }

  loadFromScene(scene) {
    if (!scene) return false;
    scene.updateMatrixWorld(true);
    for (const root of scene.children || []) {
      if (!root.name) continue;
      const parts = [];
      root.traverse((node) => {
        if (!node.isMesh || !node.geometry) return;
        const geo = node.geometry.clone();
        geo.applyMatrix4(node.matrixWorld);
        // Every placed copy reuses this template: markOwned must never hand it to one tile
        geo.userData.shared = true;
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        for (const m of mats) {
          if (m) {
            m.userData.batchKey ||= `tactical-${m.name || 'mat'}`;
            applyPropMicroFinish(m);
          }
        }
        parts.push({ geometry: geo, material: node.material });
      });
      if (parts.length > 0) {
        this.templates.set(root.name, parts);
      }
    }
    this.ready = this.templates.size > 0;
    return this.ready;
  }

  async load() {
    const loader = getSharedGltfLoader(this.renderer);
    const [gltf, bridgeGltf] = await Promise.all([
      loader.loadAsync(this.url),
      loader.loadAsync(this.railBridgeUrl).catch(() => null),
    ]);
    this.loadFromScene(gltf.scene);
    if (bridgeGltf) this.loadFromScene(bridgeGltf.scene);
    if (this.disposed) {
      this.dispose();
      return false;
    }
    return this.ready;
  }

  /** Returns a cached tinted clone for `Tactical_Painted` / `Tactical_Glow`, or the shared base material. */
  resolveMaterial(baseMaterial, { paintHex = null, glowHex = null } = {}) {
    if (Array.isArray(baseMaterial)) {
      return baseMaterial.map((m) => this.resolveMaterial(m, { paintHex, glowHex }));
    }
    if (!baseMaterial) return baseMaterial;
    const matName = baseMaterial.name || '';
    if (paintHex != null && matName.startsWith('Tactical_Painted')) {
      const key = `paint:${paintHex}`;
      let mat = this.tintedMaterials.get(key);
      if (!mat) {
        mat = baseMaterial.clone();
        mat.color.setHex(paintHex);
        delete mat.userData.propFinishApplied;
        applyPropMicroFinish(mat);
        mat.userData.batchKey = `tactical-paint-${paintHex.toString(16)}`;
        this.tintedMaterials.set(key, mat);
      }
      return mat;
    }
    if (glowHex != null && matName.startsWith('Tactical_Glow')) {
      const key = `glow:${glowHex}`;
      let mat = this.tintedMaterials.get(key);
      if (!mat) {
        mat = baseMaterial.clone();
        mat.color.setHex(glowHex);
        if (mat.emissive) mat.emissive.setHex(glowHex);
        mat.userData.batchKey = `tactical-glow-${glowHex.toString(16)}`;
        this.tintedMaterials.set(key, mat);
      }
      return mat;
    }
    return baseMaterial;
  }

  apply(group, name, { castShadow = true, receiveShadow = true, paintHex = null, glowHex = null } = {}) {
    const parts = this.templates.get(name);
    if (!parts?.length) return false;
    group.clear();
    const liveParts = [];
    for (const part of parts) {
      const mat = this.resolveMaterial(part.material, { paintHex, glowHex });
      const mesh = new THREE.Mesh(part.geometry, mat);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      group.add(mesh);
      liveParts.push({ mesh, baseMaterial: part.material });
    }
    group.userData.tacticalGlbKey = name;
    group.userData.tacticalParts = liveParts;
    return true;
  }

  recolor(group, { paintHex = null, glowHex = null } = {}) {
    const liveParts = group?.userData?.tacticalParts;
    if (!liveParts?.length) return false;
    for (const { mesh, baseMaterial } of liveParts) {
      mesh.material = this.resolveMaterial(baseMaterial, { paintHex, glowHex });
    }
    return true;
  }

  dispose() {
    this.disposed = true;
    this.ready = false;
    const disposedMats = new Set();
    for (const mat of this.tintedMaterials.values()) {
      if (mat && !disposedMats.has(mat)) {
        disposedMats.add(mat);
        mat.dispose?.();
      }
    }
    this.tintedMaterials.clear();
    for (const parts of this.templates.values()) {
      for (const part of parts) {
        part.geometry?.dispose?.();
        const mats = Array.isArray(part.material) ? part.material : [part.material];
        for (const m of mats) {
          if (m && !disposedMats.has(m)) {
            disposedMats.add(m);
            m.dispose?.();
          }
        }
      }
    }
    this.templates.clear();
  }
}

export const CONTAINER_COLORS = Object.freeze([0x45627c, 0x8a3e31, 0x4f6a52, 0xb08f4a]);

function ensureTacticalMaterials(factory) {
  if (factory._tacticalMats) return factory._tacticalMats;
  factory._tacticalMats = {
    ballast: new THREE.MeshStandardMaterial({ color: 0x57534e, roughness: 0.96, metalness: 0.04 }),
    sleeper: new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.9, metalness: 0.05 }),
    railSteel: applyPropMicroFinish(
      new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.42, metalness: 0.65 })
    ),
    concretePad: new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.88, metalness: 0.1 }),
    darkIron: new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.75 }),
    lampGlow: new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xfde047,
      emissiveIntensity: 0.85,
      roughness: 0.2,
    }),
    fenceWood: new THREE.MeshStandardMaterial({ color: 0x4a2f1d, roughness: 0.92, metalness: 0.02 }),
    shrubStem: new THREE.MeshStandardMaterial({ color: 0x3f2e21, roughness: 0.94, metalness: 0.02 }),
    shrubGreen: new THREE.MeshStandardMaterial({ color: 0x2f5218, roughness: 0.88, metalness: 0.02 }),
    shrubGreenLight: new THREE.MeshStandardMaterial({ color: 0x4d7c1f, roughness: 0.85, metalness: 0.02 }),
    shrubLavenderLeaf: new THREE.MeshStandardMaterial({ color: 0x5c7252, roughness: 0.9, metalness: 0.02 }),
    shrubLavender: new THREE.MeshStandardMaterial({ color: 0x7e22ce, roughness: 0.82, metalness: 0.02 }),
    shrubLavenderLight: new THREE.MeshStandardMaterial({ color: 0xa855f7, roughness: 0.8, metalness: 0.02 }),
    shrubDesert: new THREE.MeshStandardMaterial({ color: 0x85662b, roughness: 0.92, metalness: 0.02 }),
    shrubDesertLight: new THREE.MeshStandardMaterial({ color: 0xa68746, roughness: 0.9, metalness: 0.02 }),
    shrubAlpine: new THREE.MeshStandardMaterial({ color: 0x144524, roughness: 0.88, metalness: 0.02 }),
    shrubAlpineLight: new THREE.MeshStandardMaterial({ color: 0x1e6b38, roughness: 0.85, metalness: 0.02 }),
    barricadeRed: new THREE.MeshStandardMaterial({ color: 0xdc2626, roughness: 0.55, metalness: 0.15 }),
    barricadeWhite: new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.55, metalness: 0.1 }),
  };
  return factory._tacticalMats;
}

/** Flat ballasted railway track tile with N/E/S/W auto-connecting sleepers and steel rails. */
export function createRailBlock(factory, x = 0, z = 0, neighborMask = 5) {
  const n = Boolean(neighborMask & 1);
  const e = Boolean(neighborMask & 2);
  const s = Boolean(neighborMask & 4);
  const w = Boolean(neighborMask & 8);
  const hasEW = e || w;
  const hasNS = n || s || !hasEW;

  const mats = ensureTacticalMaterials(factory);
  const group = new THREE.Group();
  const S = TILE_SIZE;
  const BALLAST_W = 1.76;

  const addAxisTrack = (alongX) => {
    const ballast = new THREE.Mesh(
      factory.sharedGeometry('BoxGeometry', alongX ? S : BALLAST_W, 0.035, alongX ? BALLAST_W : S),
      mats.ballast
    );
    ballast.position.y = 0.018;
    ballast.receiveShadow = true;
    group.add(ballast);

    const sleeperGeo = factory.sharedGeometry('BoxGeometry', alongX ? 0.14 : 1.38, 0.045, alongX ? 1.38 : 0.14);
    for (let i = -2; i <= 2; i++) {
      const sleeper = new THREE.Mesh(sleeperGeo, mats.sleeper);
      sleeper.position.set(alongX ? i * 0.38 : 0, 0.045, alongX ? 0 : i * 0.38);
      sleeper.receiveShadow = true;
      group.add(sleeper);
    }
    const railGeo = factory.sharedGeometry('BoxGeometry', alongX ? S : 0.13, 0.07, alongX ? 0.13 : S);
    for (const offset of [-0.46, 0.46]) {
      const rail = new THREE.Mesh(railGeo, mats.railSteel);
      rail.position.set(alongX ? 0 : offset, 0.085, alongX ? offset : 0);
      rail.receiveShadow = true;
      group.add(rail);
    }
  };

  if (hasNS) addAxisTrack(false);
  if (hasEW) addAxisTrack(true);

  group.position.set(x, 0, z);
  group.userData.batchTile = true;
  return markOwned(group, { geometries: false, materials: false });
}

/** Steel truss railway bridge segment; local track runs north-south and joins on tile edges. */
export function createRailBridgeBlock(factory, x = 0, z = 0, neighborMask = 5) {
  const hasNS = Boolean(neighborMask & 5) || !(neighborMask & 10);
  const alongEW = !hasNS;
  const group = new THREE.Group();
  factory.tacticalModels?.apply(group, 'RAIL_BRIDGE_SEGMENT');
  if (alongEW) group.rotation.y = Math.PI / 2;
  group.position.set(x, 0, z);
  group.userData.batchTile = true;
  group.userData.railBridge = true;
  return markOwned(group, { geometries: false, materials: false });
}

/** Gentle 3x3 90-degree railway curve (`0° = S->E`, `90° = E->N`, `180° = N->W`, `270° = W->S`). */
export function createRailCurveBlock(factory, x = 0, z = 0, rotationDeg = 0) {
  const group = new THREE.Group();
  factory.tacticalModels?.apply(group, 'RAIL_CURVE_3X3', { castShadow: false, receiveShadow: true });
  group.rotation.y = (rotationDeg * Math.PI) / 180;
  group.position.set(x, 0, z);
  group.userData.batchTile = true;
  return markOwned(group, { geometries: false, materials: false });
}

function ensureMirroredRailCurveTemplate(tacticalModels) {
  if (!tacticalModels?.templates) return false;
  if (tacticalModels.templates.has('RAIL_CURVE_LEFT_3X3')) return true;
  const src = tacticalModels.templates.get('RAIL_CURVE_3X3');
  if (!src?.length) return false;
  const mirrored = src.map((part) => {
    const geo = part.geometry.clone();
    delete geo.userData.batchGeometryKey;
    geo.scale(-1, 1, 1);
    if (geo.index) {
      const idx = geo.index.array;
      for (let i = 0; i < idx.length; i += 3) {
        const tmp = idx[i + 1];
        idx[i + 1] = idx[i + 2];
        idx[i + 2] = tmp;
      }
      geo.index.needsUpdate = true;
    } else if (geo.attributes.position) {
      const pos = geo.attributes.position;
      const norm = geo.attributes.normal;
      for (let i = 0; i < pos.count; i += 3) {
        for (const attr of [pos, norm]) {
          if (!attr) continue;
          for (let k = 0; k < 3; k++) {
            const a = attr.array[(i + 1) * 3 + k];
            attr.array[(i + 1) * 3 + k] = attr.array[(i + 2) * 3 + k];
            attr.array[(i + 2) * 3 + k] = a;
          }
        }
      }
      pos.needsUpdate = true;
      if (norm) norm.needsUpdate = true;
    }
    geo.userData.shared = true;
    return { geometry: geo, material: part.material };
  });
  tacticalModels.templates.set('RAIL_CURVE_LEFT_3X3', mirrored);
  return true;
}

function buildRailTJunction(factory, x, z, rotationDeg, glbKey) {
  const group = new THREE.Group();
  const applied = factory.tacticalModels?.apply(group, glbKey, { castShadow: false, receiveShadow: true });
  if (!applied && factory.tacticalModels?.ready) {
    const isLeft = glbKey === 'RAIL_T_JUNCTION_LEFT_3X3';
    const curveKey = isLeft && ensureMirroredRailCurveTemplate(factory.tacticalModels)
      ? 'RAIL_CURVE_LEFT_3X3'
      : 'RAIL_CURVE_3X3';
    const curveGroup = new THREE.Group();
    factory.tacticalModels.apply(curveGroup, curveKey, { castShadow: false, receiveShadow: true });
    group.add(curveGroup);

    for (const dc of [-1, 0, 1]) {
      const seg = new THREE.Group();
      factory.tacticalModels.apply(seg, 'RAIL_STRAIGHT', { castShadow: false, receiveShadow: true });
      seg.rotation.y = Math.PI / 2;
      seg.position.set(dc * TILE_SIZE, 0, -TILE_SIZE);
      group.add(seg);
    }
  }
  group.rotation.y = (rotationDeg * Math.PI) / 180;
  group.position.set(x, 0, z);
  group.userData.batchTile = true;
  return markOwned(group, { geometries: false, materials: false });
}

/** 3x3 railway T-junction / turnout (right). */
export function createRailTJunctionBlock(factory, x = 0, z = 0, rotationDeg = 0) {
  return buildRailTJunction(factory, x, z, rotationDeg, 'RAIL_T_JUNCTION_3X3');
}

/** 3x3 railway T-junction / turnout (left / mirrored). */
export function createRailTJunctionLeftBlock(factory, x = 0, z = 0, rotationDeg = 0) {
  return buildRailTJunction(factory, x, z, rotationDeg, 'RAIL_T_JUNCTION_LEFT_3X3');
}

/** Corrugated steel shipping container (8 HP), authored as a fixed two-cell object. */
export function createContainerBlock(factory, colorIndex = 0, orientation = 'ns', spanCells = 2) {
  const isPair = spanCells >= 2;
  const paintHex = CONTAINER_COLORS[Math.abs(colorIndex) % CONTAINER_COLORS.length];
  const group = new THREE.Group();
  factory.tacticalModels?.apply(group, 'CONTAINER', { castShadow: true, receiveShadow: true, paintHex });
  if (!isPair) group.scale.z = 0.5;
  if (orientation === 'ew') group.rotation.y = Math.PI / 2;
  group.userData.containerPaintHex = paintHex;
  group.userData.batchTile = true;
  return markOwned(group, { geometries: false, materials: false });
}

export function updateContainerDamage(factory, mesh, hp, maxHp = 8) {
  if (!mesh) return;
  if (mesh.userData?.tacticalGlbKey && factory.tacticalModels?.ready) {
    const paintHex = hp <= maxHp * 0.5 ? 0x334155 : (mesh.userData.containerPaintHex ?? CONTAINER_COLORS[0]);
    factory.tacticalModels.recolor(mesh, { paintHex });
  }
}

/** Armored assault locomotive from Blender tactical GLB pack. */
export function createArmoredLocomotiveBlock(factory, paintHex = 0x4c403c, glowHex = 0xfef08a) {
  const group = new THREE.Group();
  factory.tacticalModels?.apply(group, 'ARMORED_LOCOMOTIVE', { castShadow: true, receiveShadow: true, paintHex, glowHex });
  group.userData.batchTile = true;
  return markOwned(group, { geometries: false, materials: false });
}

/** Burnt, blown-up wreck variant of an armored train locomotive or combat car. */
export function createArmoredTrainWreckBlock(factory, kind = 'ARMORED_TURRET_CAR') {
  const key =
    kind === 'ARMORED_LOCOMOTIVE'
      ? 'ARMORED_LOCOMOTIVE_WRECK'
      : kind === 'ARMORED_ROCKET_CAR'
      ? 'ARMORED_ROCKET_CAR_WRECK'
      : 'ARMORED_TURRET_CAR_WRECK';
  const group = new THREE.Group();
  factory.tacticalModels?.apply(group, key, { castShadow: true, receiveShadow: true });
  group.userData.batchTile = true;
  return markOwned(group, { geometries: false, materials: false });
}

/** Armored combat rail car (turret or rocket/APS) with independently rotatable turret child. */
export function createArmoredRailCarBlock(factory, kind = 'ARMORED_TURRET_CAR', paintHex = 0x4c403c) {
  const isRocket = kind === 'ARMORED_ROCKET_CAR';
  const hullKey = isRocket ? 'ARMORED_ROCKET_CAR' : 'ARMORED_TURRET_CAR';
  const turretKey = isRocket ? 'ARMORED_ROCKET_TURRET' : 'ARMORED_TURRET_HEAD';
  const turretY = isRocket ? 1.13 : 1.18;

  const group = new THREE.Group();
  if (factory.tacticalModels?.apply(group, hullKey, { castShadow: true, receiveShadow: true, paintHex })) {
    const turretGroup = new THREE.Group();
    if (factory.tacticalModels.apply(turretGroup, turretKey, { castShadow: true, receiveShadow: true, paintHex })) {
      turretGroup.position.set(0, turretY, 0);
      group.add(turretGroup);
      group.userData.turret = turretGroup;
    }
  }
  group.userData.batchTile = true;
  return markOwned(group, { geometries: false, materials: false });
}

/** Armored freight rail car sitting on bogies (10 HP, closed boxcar or open gondola, 1 or 2 cells). */
export function createRailCarBlock(factory, orientation = 'ns', variant = 'closed', spanCells = 1, colorIndex = 0) {
  const isOpen = variant === 'open';
  const isPair = spanCells >= 2;
  const cIdx = Math.abs(colorIndex) % RAIL_CAR_BODY_HEXES.length;
  const paintHex = RAIL_CAR_BODY_HEXES[cIdx];
  const group = new THREE.Group();
  const key = isOpen ? 'RAIL_CAR_OPEN' : 'RAIL_CAR_CLOSED';
  factory.tacticalModels?.apply(group, key, { castShadow: true, receiveShadow: true, paintHex });
  if (!isPair) group.scale.z = 0.5;
  if (orientation === 'ew') group.rotation.y = Math.PI / 2;
  group.userData.railCarPaintHex = paintHex;
  group.userData.railStockKind = isOpen ? 'open' : 'closed';
  group.userData.batchTile = true;
  return markOwned(group, { geometries: false, materials: false });
}

export function updateRailCarDamage(factory, mesh, hp, maxHp = 10) {
  if (!mesh) return;
  if (mesh.userData?.tacticalGlbKey && factory.tacticalModels?.ready) {
    const paintHex = hp <= maxHp * 0.5 ? 0x44403c : (mesh.userData.railCarPaintHex ?? RAIL_CAR_BODY_HEXES[0]);
    factory.tacticalModels.recolor(mesh, { paintHex });
  }
}

/** Heavy diesel-electric railway locomotive sitting on bogies (16 HP, fixed two-cell footprint). */
export function createLocomotiveBlock(factory, orientation = 'ns', spanCells = 2) {
  const isPair = spanCells >= 2;
  const group = new THREE.Group();
  factory.tacticalModels?.apply(group, 'LOCOMOTIVE', { castShadow: true, receiveShadow: true, paintHex: 0x2563eb, glowHex: 0xfef08a });
  if (!isPair) group.scale.z = 0.5;
  if (orientation === 'ew') group.rotation.y = Math.PI / 2;
  group.userData.railStockKind = 'locomotive';
  group.userData.batchTile = true;
  return markOwned(group, { geometries: false, materials: false });
}

const RAIL_STOCK_WRECK_KEYS = Object.freeze({
  closed: 'RAIL_CAR_CLOSED_WRECK',
  open: 'RAIL_CAR_OPEN_WRECK',
  locomotive: 'LOCOMOTIVE_WRECK',
});

/** Burnt-out hulk of a freight wagon or locomotive. */
export function createRailStockWreckBlock(factory, kind = 'closed') {
  const key = RAIL_STOCK_WRECK_KEYS[kind] || RAIL_STOCK_WRECK_KEYS.closed;
  const group = new THREE.Group();
  factory.tacticalModels?.apply(group, key, { castShadow: true, receiveShadow: true, glowHex: 0xf97316 });
  group.userData.railStockKind = kind;
  group.userData.batchTile = true;
  return markOwned(group, { geometries: false, materials: false });
}

export function updateLocomotiveDamage(factory, mesh, hp, maxHp = 16) {
  if (!mesh) return;
  if (mesh.userData?.tacticalGlbKey && factory.tacticalModels?.ready) {
    factory.tacticalModels.recolor(
      mesh,
      hp <= maxHp * 0.5 ? { paintHex: 0x334155, glowHex: 0xf97316 } : { paintHex: 0x2563eb, glowHex: 0xfef08a }
    );
  }
}

/**
 * Small crushable 3D dressing props (`lamp`, `fence`, `car`, `shrub`, `barricade`).
 * No shadows, shared geometries/materials, destroyed on tank contact or blast.
 */
export function createCrushableProp(factory, kind, theme = 'urban', seed = 0) {
  const mats = ensureTacticalMaterials(factory);
  const group = new THREE.Group();

  if (kind === 'lamp') {
    const pole = new THREE.Mesh(
      factory.sharedGeometry('CylinderGeometry', 0.04, 0.055, 1.65, 6),
      mats.darkIron
    );
    pole.position.y = 0.825;
    group.add(pole);

    const arm = new THREE.Mesh(
      factory.sharedGeometry('BoxGeometry', 0.34, 0.04, 0.04),
      mats.darkIron
    );
    arm.position.set(0.15, 1.62, 0);
    group.add(arm);

    const head = new THREE.Mesh(
      factory.sharedGeometry('BoxGeometry', 0.18, 0.1, 0.14),
      mats.lampGlow
    );
    head.position.set(0.28, 1.57, 0);
    group.add(head);

    if (!factory._lampPoolMat) {
      const c = document.createElement('canvas');
      c.width = 64;
      c.height = 64;
      const ctx = c.getContext('2d');
      const grad = ctx.createRadialGradient(32, 32, 2, 32, 32, 32);
      grad.addColorStop(0, 'rgba(254, 240, 170, 0.34)');
      grad.addColorStop(0.5, 'rgba(253, 224, 120, 0.12)');
      grad.addColorStop(1, 'rgba(253, 224, 120, 0.0)');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 64, 64);
      const tex = new THREE.CanvasTexture(c);
      tex.colorSpace = THREE.SRGBColorSpace;
      factory._lampPoolMat = new THREE.MeshBasicMaterial({
        map: tex,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        polygonOffset: true,
        polygonOffsetUnits: -2,
      });
    }
    const pool = new THREE.Mesh(
      factory.sharedGeometry('PlaneGeometry', 1.75, 1.75),
      factory._lampPoolMat
    );
    pool.rotation.x = -Math.PI / 2;
    pool.position.set(0.28, 0.02, 0);
    pool.castShadow = false;
    pool.receiveShadow = false;
    pool.renderOrder = 3;
    group.add(pool);
  } else if (kind === 'fence') {
    const postGeo = factory.sharedGeometry('BoxGeometry', 0.09, 0.55, 0.09);
    for (const px of [-0.72, 0, 0.72]) {
      const post = new THREE.Mesh(postGeo, mats.fenceWood);
      post.position.set(px, 0.275, 0);
      group.add(post);
    }
    const railGeo = factory.sharedGeometry('BoxGeometry', 1.72, 0.07, 0.05);
    for (const ry of [0.22, 0.44]) {
      const rail = new THREE.Mesh(railGeo, mats.fenceWood);
      rail.position.set(0, ry, 0);
      group.add(rail);
    }
  } else if (kind === 'car' || kind === 'car_wreck') {
    const isWreck = kind === 'car_wreck';
    const s = Math.abs(seed | 0);
    const modelKeys = isWreck ? CAR_WRECK_MODEL_KEYS : CAR_MODEL_KEYS;
    const modelKey = modelKeys[s % modelKeys.length];
    const colorIdx = (Math.imul(s + 1, 2654435761) >>> 0) % CAR_PAINT_COLORS.length;
    const paintHex = isWreck ? null : CAR_PAINT_COLORS[colorIdx];

    factory.tacticalModels?.apply(group, modelKey, { castShadow: false, receiveShadow: true, paintHex });
    return group;
  } else if (kind === 'shrub') {
    const isLavender = theme === 'lavender' || theme === 'provence';
    if (isLavender) {
      // Twin Provence lavender rows: silvery-sage foliage mounds topped with violet flower spikes
      const leafGeo = factory.sharedGeometry('IcosahedronGeometry', 0.20, 1);
      const spikeGeo = factory.sharedGeometry('ConeGeometry', 0.045, 0.22, 6);
      for (const rx of [-0.42, 0.42]) {
        for (let i = -2; i <= 2; i++) {
          const pz = i * 0.31;
          const mound = new THREE.Mesh(leafGeo, mats.shrubLavenderLeaf);
          mound.position.set(rx, 0.12, pz);
          mound.scale.set(1.05, 0.72, 1.15);
          group.add(mound);

          for (const [sx, sz, hScale] of [[-0.07, -0.06, 1.0], [0.06, 0.04, 1.15], [0.0, 0.11, 0.9]]) {
            const spike = new THREE.Mesh(spikeGeo, (i + (sx > 0 ? 1 : 0)) % 2 === 0 ? mats.shrubLavender : mats.shrubLavenderLight);
            spike.position.set(rx + sx, 0.26 + (hScale - 1) * 0.06, pz + sz);
            spike.scale.set(1, hScale, 1);
            spike.rotation.z = sx * 0.8;
            group.add(spike);
          }
        }
      }
    } else if (theme === 'alpine') {
      // Compact dwarf mountain pine / juniper with woody base and layered evergreen needle tiers
      const trunkGeo = factory.sharedGeometry('CylinderGeometry', 0.05, 0.08, 0.18, 6);
      const tierGeo = factory.sharedGeometry('ConeGeometry', 0.34, 0.34, 7);
      const trunk = new THREE.Mesh(trunkGeo, mats.shrubStem);
      trunk.position.y = 0.09;
      group.add(trunk);

      const clusters = [
        [0, 0.22, 0, 1.05, 0.9, mats.shrubAlpine],
        [-0.22, 0.18, 0.16, 0.72, 0.75, mats.shrubAlpine],
        [0.21, 0.17, -0.14, 0.68, 0.72, mats.shrubAlpine],
        [0, 0.38, 0, 0.74, 0.88, mats.shrubAlpineLight],
      ];
      for (const [cx, cy, cz, sxz, sy, mat] of clusters) {
        const tier = new THREE.Mesh(tierGeo, mat);
        tier.position.set(cx, cy, cz);
        tier.scale.set(sxz, sy, sxz);
        tier.rotation.y = cx * 2.1;
        group.add(tier);
      }
    } else {
      const darkMat = theme === 'desert' ? mats.shrubDesert : mats.shrubGreen;
      const lightMat = theme === 'desert' ? mats.shrubDesertLight : mats.shrubGreenLight;
      const stemGeo = factory.sharedGeometry('CylinderGeometry', 0.035, 0.055, 0.20, 5);
      for (const [sx, sz, rz] of [[-0.08, 0.04, 0.22], [0.09, -0.05, -0.24], [0.0, 0.08, 0.08]]) {
        const stem = new THREE.Mesh(stemGeo, mats.shrubStem);
        stem.position.set(sx, 0.10, sz);
        stem.rotation.z = rz;
        group.add(stem);
      }
      const clumpGeo = factory.sharedGeometry('IcosahedronGeometry', 0.22, 1);
      const clumps = [
        [0.0, 0.22, 0.0, 1.18, 0.86, darkMat],
        [-0.24, 0.17, 0.14, 0.88, 0.76, darkMat],
        [0.24, 0.18, -0.12, 0.92, 0.78, darkMat],
        [-0.10, 0.19, -0.22, 0.80, 0.74, lightMat],
        [0.14, 0.26, 0.16, 0.76, 0.72, lightMat],
        [-0.04, 0.34, -0.02, 0.68, 0.70, lightMat],
      ];
      for (const [px, py, pz, sxz, sy, mat] of clumps) {
        const puff = new THREE.Mesh(clumpGeo, mat);
        puff.position.set(px, py, pz);
        puff.scale.set(sxz, sy, sxz);
        puff.rotation.set(pz, px * 2.5, 0);
        group.add(puff);
      }
    }
  } else {
    // 'barricade' — twin-board road hazard barrier with steel uprights and top warning beacons
    const footGeo = factory.sharedGeometry('BoxGeometry', 0.18, 0.10, 0.46);
    const postGeo = factory.sharedGeometry('BoxGeometry', 0.06, 0.62, 0.06);
    const beaconGeo = factory.sharedGeometry('BoxGeometry', 0.08, 0.08, 0.08);
    for (const fx of [-0.58, 0.58]) {
      const foot = new THREE.Mesh(footGeo, mats.concretePad);
      foot.position.set(fx, 0.05, 0);
      group.add(foot);

      const post = new THREE.Mesh(postGeo, mats.darkIron);
      post.position.set(fx, 0.36, -0.02);
      group.add(post);

      const beacon = new THREE.Mesh(beaconGeo, mats.lampGlow);
      beacon.position.set(fx, 0.71, -0.02);
      group.add(beacon);
    }

    const segGeo = factory.sharedGeometry('BoxGeometry', 0.24, 0.14, 0.05);
    for (const [boardY, offset] of [[0.56, 0], [0.32, 1]]) {
      for (let i = 0; i < 6; i++) {
        const seg = new THREE.Mesh(segGeo, (i + offset) % 2 === 0 ? mats.barricadeRed : mats.barricadeWhite);
        seg.position.set((i - 2.5) * 0.24, boardY, 0.03);
        group.add(seg);
      }
    }
  }

  return markOwned(group, { geometries: false, materials: false });
}
