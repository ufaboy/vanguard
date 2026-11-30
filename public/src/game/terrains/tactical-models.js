/** Procedural 3D builders for rail tracks, containers, transformers, sandbags, rail cars, and crushable props. */

import * as THREE from 'three';
import { TILE_SIZE } from '../levels.js';
import { markOwned } from '../render/dispose.js';
import { getSharedGltfLoader } from '../render/gltf-loader.js';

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
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        for (const m of mats) {
          if (m) m.userData.batchKey ||= `tactical-${m.name || 'mat'}`;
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

const CONTAINER_COLORS = Object.freeze([0x1d4ed8, 0xb91c1c, 0x15803d, 0xeab308]);

function ensureTacticalMaterials(factory) {
  if (factory._tacticalMats) return factory._tacticalMats;
  factory._tacticalMats = {
    ballast: new THREE.MeshStandardMaterial({ color: 0x57534e, roughness: 0.96, metalness: 0.04 }),
    sleeper: new THREE.MeshStandardMaterial({ color: 0x451a03, roughness: 0.9, metalness: 0.05 }),
    railSteel: new THREE.MeshStandardMaterial({ color: 0x94a3b8, roughness: 0.35, metalness: 0.85 }),
    concretePad: new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.88, metalness: 0.1 }),
    containerHulls: CONTAINER_COLORS.map(
      (hex) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.62, metalness: 0.35 })
    ),
    containerDamaged: new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.78, metalness: 0.45 }),
    containerTrim: new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.65 }),
    transformerBody: new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.55, metalness: 0.65 }),
    transformerFins: new THREE.MeshStandardMaterial({ color: 0x475569, roughness: 0.48, metalness: 0.72 }),
    ceramic: new THREE.MeshStandardMaterial({ color: 0xe2e8f0, roughness: 0.32, metalness: 0.15 }),
    copper: new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.35, metalness: 0.8 }),
    hazardYellow: new THREE.MeshStandardMaterial({ color: 0xfacc15, roughness: 0.5, metalness: 0.15 }),
    empGlow: new THREE.MeshStandardMaterial({
      color: 0x38bdf8,
      emissive: 0x0ea5e9,
      emissiveIntensity: 1.1,
      roughness: 0.25,
      metalness: 0.2,
    }),
    empGlowWarn: new THREE.MeshStandardMaterial({
      color: 0xf97316,
      emissive: 0xea580c,
      emissiveIntensity: 1.4,
      roughness: 0.25,
      metalness: 0.2,
    }),
    burlap: new THREE.MeshStandardMaterial({ color: 0xc2a67d, roughness: 0.92, metalness: 0.02 }),
    burlapDark: new THREE.MeshStandardMaterial({ color: 0xa3855c, roughness: 0.94, metalness: 0.02 }),
    railCarBodyColors: RAIL_CAR_BODY_HEXES.map(
      (hex) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.72, metalness: 0.25 })
    ),
    railCarBody: new THREE.MeshStandardMaterial({ color: 0x7c2d12, roughness: 0.72, metalness: 0.25 }),
    railCarDamaged: new THREE.MeshStandardMaterial({ color: 0x44403c, roughness: 0.85, metalness: 0.3 }),
    railCarRoof: new THREE.MeshStandardMaterial({ color: 0x52525b, roughness: 0.65, metalness: 0.45 }),
    railCarDoor: new THREE.MeshStandardMaterial({ color: 0x9a3412, roughness: 0.68, metalness: 0.3 }),
    darkIron: new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.75 }),
    lampGlow: new THREE.MeshStandardMaterial({
      color: 0xfef08a,
      emissive: 0xfde047,
      emissiveIntensity: 0.85,
      roughness: 0.2,
    }),
    fenceWood: new THREE.MeshStandardMaterial({ color: 0x4a2f1d, roughness: 0.92, metalness: 0.02 }),
    carBodyColors: CAR_PAINT_COLORS.map(
      (hex) => new THREE.MeshStandardMaterial({ color: hex, roughness: 0.45, metalness: 0.45 })
    ),
    carGlass: new THREE.MeshStandardMaterial({ color: 0x0f172a, roughness: 0.2, metalness: 0.8 }),
    tireRubber: new THREE.MeshStandardMaterial({ color: 0x18181b, roughness: 0.9, metalness: 0.08 }),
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

  const ballast = new THREE.Mesh(
    factory.sharedGeometry('BoxGeometry', S, 0.035, S),
    mats.ballast
  );
  ballast.position.y = 0.018;
  ballast.receiveShadow = true;
  group.add(ballast);

  const addAxisTrack = (alongX) => {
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
  if (factory.useBlenderTactical && factory.tacticalModels?.ready && factory.tacticalModels.apply(group, 'RAIL_BRIDGE_SEGMENT')) {
    if (alongEW) group.rotation.y = Math.PI / 2;
    group.position.set(x, 0, z);
    group.userData.batchTile = true;
    return markOwned(group, { geometries: false, materials: false });
  }

  factory._railBridgeMats ||= {
    steel: new THREE.MeshStandardMaterial({ color: 0x46515b, roughness: 0.72, metalness: 0.72 }),
    deck: new THREE.MeshStandardMaterial({ color: 0x343b40, roughness: 0.93, metalness: 0.08 }),
    ballast: new THREE.MeshStandardMaterial({ color: 0x5a554d, roughness: 0.98, metalness: 0.02 }),
    rail: new THREE.MeshStandardMaterial({ color: 0x9aa2a8, roughness: 0.38, metalness: 0.86 }),
    timber: new THREE.MeshStandardMaterial({ color: 0x49372b, roughness: 0.92, metalness: 0.04 }),
  };
  const { steel, deck, ballast, rail, timber } = factory._railBridgeMats;
  const addBox = (w, h, d, mat, px, py, pz, yaw = 0) => {
    const mesh = new THREE.Mesh(factory.sharedGeometry('BoxGeometry', w, h, d), mat);
    mesh.position.set(px, py, pz);
    mesh.rotation.y = yaw;
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
    return mesh;
  };
  const addBeam = (a, b, thickness, mat) => {
    const start = new THREE.Vector3(...a);
    const end = new THREE.Vector3(...b);
    const delta = end.clone().sub(start);
    const mesh = new THREE.Mesh(factory.sharedGeometry('BoxGeometry', thickness, delta.length(), thickness), mat);
    mesh.position.copy(start.add(end).multiplyScalar(0.5));
    mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), delta.normalize());
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  addBox(1.96, 0.20, 2.0, deck, 0, -0.02, 0);
  addBox(1.82, 0.08, 1.94, ballast, 0, 0.12, 0);
  for (const xOffset of [-0.46, 0.46]) addBox(0.085, 0.055, 2.02, rail, xOffset, 0.20, 0);
  for (let i = -2; i <= 2; i++) addBox(1.48, 0.05, 0.12, timber, 0, 0.17, i * 0.38);
  for (const side of [-1, 1]) {
    const xSide = side * 0.88;
    addBox(0.10, 0.12, 2.0, steel, xSide, -0.23, 0);
    addBox(0.10, 0.12, 2.0, steel, xSide, 1.28, 0);
    for (let i = -1; i <= 1; i++) {
      const zSide = i * 0.66;
      addBox(0.09, 1.48, 0.09, steel, xSide, 0.51, zSide);
    }
    for (const [aZ, bZ] of [[-1, -0.33], [-0.33, 0.33], [0.33, 1]]) {
      addBeam([xSide, -0.25, aZ], [xSide, 1.25, bZ], 0.075, steel);
    }
    addBox(0.12, 0.16, 0.18, steel, xSide, 0.00, -0.93);
    addBox(0.12, 0.16, 0.18, steel, xSide, 0.00, 0.93);
  }
  if (alongEW) group.rotation.y = Math.PI / 2;
  group.position.set(x, 0, z);
  group.userData.batchTile = true;
  group.userData.railBridge = true;
  return markOwned(group, { geometries: false, materials: false });
}

function addRailCurveArc(group, factory, mats, cx = 3.0, cz = 3.0, R = 5.0, a0 = Math.PI, a1 = Math.PI * 1.5) {
  const segs = 16;

  const sleeperGeo = factory.sharedGeometry('BoxGeometry', 1.44, 0.045, 0.14);
  for (let i = 0; i < segs; i++) {
    const t = (i + 0.5) / segs;
    const ang = a0 + (a1 - a0) * t;
    const sleeper = new THREE.Mesh(sleeperGeo, mats.sleeper);
    sleeper.position.set(cx + R * Math.cos(ang), 0.045, cz + R * Math.sin(ang));
    sleeper.rotation.y = -ang;
    sleeper.receiveShadow = true;
    group.add(sleeper);
  }

  const segArcLen = (R * (Math.PI / 2)) / segs + 0.06;
  const ballastSegGeo = factory.sharedGeometry('BoxGeometry', 1.76, 0.038, segArcLen);
  const railSegGeo = factory.sharedGeometry('BoxGeometry', 0.13, 0.07, segArcLen);
  for (let i = 0; i < segs; i++) {
    const t = (i + 0.5) / segs;
    const ang = a0 + (a1 - a0) * t;
    const ballast = new THREE.Mesh(ballastSegGeo, mats.ballast);
    ballast.position.set(cx + R * Math.cos(ang), 0.019, cz + R * Math.sin(ang));
    ballast.rotation.y = -ang;
    ballast.receiveShadow = true;
    group.add(ballast);

    for (const offset of [-0.46, 0.46]) {
      const rr = R + offset;
      const rail = new THREE.Mesh(railSegGeo, mats.railSteel);
      rail.position.set(cx + rr * Math.cos(ang), 0.085, cz + rr * Math.sin(ang));
      rail.rotation.y = -ang;
      rail.receiveShadow = true;
      group.add(rail);
    }
  }
}

/** Gentle 3x3 90-degree railway curve (`0° = S->E`, `90° = E->N`, `180° = N->W`, `270° = W->S`). */
export function createRailCurveBlock(factory, x = 0, z = 0, rotationDeg = 0) {
  const rotRad = (rotationDeg * Math.PI) / 180;
  const mats = ensureTacticalMaterials(factory);
  const group = new THREE.Group();
  addRailCurveArc(group, factory, mats);

  group.rotation.y = rotRad;
  group.position.set(x, 0, z);
  group.userData.batchTile = true;
  return markOwned(group, { geometries: false, materials: false });
}

function buildRailTJunction(factory, x, z, rotationDeg, glbKey, cx, cz, a0, a1) {
  const rotRad = (rotationDeg * Math.PI) / 180;
  if (factory.useBlenderTactical && factory.tacticalModels?.ready) {
    const group = new THREE.Group();
    if (factory.tacticalModels.apply(group, glbKey, { castShadow: false, receiveShadow: true })) {
      group.rotation.y = rotRad;
      group.position.set(x, 0, z);
      group.userData.batchTile = true;
      return markOwned(group, { geometries: false, materials: false });
    }
  }

  const mats = ensureTacticalMaterials(factory);
  const group = new THREE.Group();
  const straightZ = -TILE_SIZE;
  const spanLen = TILE_SIZE * 3;

  const ballast = new THREE.Mesh(
    factory.sharedGeometry('BoxGeometry', spanLen, 0.036, 1.76),
    mats.ballast
  );
  ballast.position.set(0, 0.018, straightZ);
  ballast.receiveShadow = true;
  group.add(ballast);

  const sleeperGeo = factory.sharedGeometry('BoxGeometry', 0.14, 0.044, 1.38);
  for (let i = -7; i <= 7; i++) {
    const sleeper = new THREE.Mesh(sleeperGeo, mats.sleeper);
    sleeper.position.set(i * 0.38, 0.044, straightZ);
    sleeper.receiveShadow = true;
    group.add(sleeper);
  }

  const railGeo = factory.sharedGeometry('BoxGeometry', spanLen, 0.068, 0.13);
  for (const offset of [-0.46, 0.46]) {
    const rail = new THREE.Mesh(railGeo, mats.railSteel);
    rail.position.set(0, 0.084, straightZ + offset);
    rail.receiveShadow = true;
    group.add(rail);
  }

  addRailCurveArc(group, factory, mats, cx, cz, 5.0, a0, a1);

  group.rotation.y = rotRad;
  group.position.set(x, 0, z);
  group.userData.batchTile = true;
  return markOwned(group, { geometries: false, materials: false });
}

/** 3x3 railway T-junction / turnout (right): straight W-E main line + gentle 90-degree S->E branch (`0°`). */
export function createRailTJunctionBlock(factory, x = 0, z = 0, rotationDeg = 0) {
  return buildRailTJunction(factory, x, z, rotationDeg, 'RAIL_T_JUNCTION_3X3', 3.0, 3.0, Math.PI, Math.PI * 1.5);
}

/** 3x3 railway T-junction / turnout (left / mirrored): straight W-E main line + gentle 90-degree S->W branch (`0°`). */
export function createRailTJunctionLeftBlock(factory, x = 0, z = 0, rotationDeg = 0) {
  return buildRailTJunction(factory, x, z, rotationDeg, 'RAIL_T_JUNCTION_LEFT_3X3', -3.0, 3.0, Math.PI * 1.5, Math.PI * 2.0);
}

/** Corrugated steel shipping container (8 HP), authored as a fixed two-cell object. */
export function createContainerBlock(factory, colorIndex = 0, orientation = 'ns', spanCells = 2) {
  const isPair = spanCells >= 2;
  const paintHex = CONTAINER_COLORS[Math.abs(colorIndex) % CONTAINER_COLORS.length];
  if (factory.useBlenderTactical && factory.tacticalModels?.ready) {
    const group = new THREE.Group();
    if (factory.tacticalModels.apply(group, 'CONTAINER', { castShadow: true, receiveShadow: true, paintHex })) {
      if (!isPair) group.scale.z = 0.5;
      if (orientation === 'ew') group.rotation.y = Math.PI / 2;
      group.userData.containerPaintHex = paintHex;
      group.userData.batchTile = true;
      return markOwned(group, { geometries: false, materials: false });
    }
  }

  const mats = ensureTacticalMaterials(factory);
  const group = new THREE.Group();
  const hullMat = mats.containerHulls[Math.abs(colorIndex) % mats.containerHulls.length];

  const lenZ = isPair ? TILE_SIZE * 1.92 : TILE_SIZE * 0.9;
  const widthX = TILE_SIZE * 0.72;
  const height = 1.38;

  const body = new THREE.Mesh(
    factory.sharedGeometry('BoxGeometry', widthX, height, lenZ),
    hullMat
  );
  body.position.y = height / 2;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  // Corrugation ribs along side walls
  const ribGeo = factory.sharedGeometry('BoxGeometry', widthX + 0.06, height - 0.12, 0.09);
  for (let i = -2; i <= 2; i++) {
    const rib = new THREE.Mesh(ribGeo, hullMat);
    rib.position.set(0, height / 2, i * 0.3);
    group.add(rib);
  }

  // Steel corner frame & door lock bars
  const frameCapGeo = factory.sharedGeometry('BoxGeometry', widthX + 0.04, 0.1, lenZ + 0.04);
  const topCap = new THREE.Mesh(frameCapGeo, mats.containerTrim);
  topCap.position.y = height - 0.05;
  group.add(topCap);

  const lockGeo = factory.sharedGeometry('BoxGeometry', 0.06, height - 0.2, 0.06);
  for (const lx of [-0.22, 0.22]) {
    const lock = new THREE.Mesh(lockGeo, mats.railSteel);
    lock.position.set(lx, height / 2, lenZ / 2 + 0.02);
    group.add(lock);
  }

  if (orientation === 'ew') group.rotation.y = Math.PI / 2;
  group.userData.containerBody = body;
  group.userData.containerHullMat = hullMat;
  group.userData.batchTile = true;
  return markOwned(group, { geometries: false, materials: false });
}

export function updateContainerDamage(factory, mesh, hp, maxHp = 8) {
  if (!mesh) return;
  if (mesh.userData?.tacticalGlbKey && factory.tacticalModels?.ready) {
    const paintHex = hp <= maxHp * 0.5 ? 0x334155 : (mesh.userData.containerPaintHex ?? CONTAINER_COLORS[0]);
    factory.tacticalModels.recolor(mesh, { paintHex });
    return;
  }
  const body = mesh.userData?.containerBody;
  if (!body) return;
  const mats = ensureTacticalMaterials(factory);
  body.material = hp <= maxHp * 0.5 ? mats.containerDamaged : (mesh.userData.containerHullMat || mats.containerHulls[0]);
}

/** High-voltage electrical substation transformer (2 HP, EMP surge on destruction). */
export function createTransformerBlock(factory) {
  if (factory.useBlenderTactical && factory.tacticalModels?.ready) {
    const group = new THREE.Group();
    if (factory.tacticalModels.apply(group, 'TRANSFORMER', { castShadow: true, receiveShadow: true, paintHex: 0x334155, glowHex: 0x38bdf8 })) {
      group.userData.batchTile = true;
      return markOwned(group, { geometries: false, materials: false });
    }
  }

  const mats = ensureTacticalMaterials(factory);
  const group = new THREE.Group();

  const pad = new THREE.Mesh(
    factory.sharedGeometry('BoxGeometry', 1.65, 0.12, 1.65),
    mats.concretePad
  );
  pad.position.y = 0.06;
  pad.receiveShadow = true;
  group.add(pad);

  const tank = new THREE.Mesh(
    factory.sharedGeometry('BoxGeometry', 1.05, 1.05, 0.92),
    mats.transformerBody
  );
  tank.position.y = 0.64;
  tank.castShadow = true;
  tank.receiveShadow = true;
  group.add(tank);

  // Cooling fins on left and right
  const finGeo = factory.sharedGeometry('BoxGeometry', 0.14, 0.82, 0.08);
  for (const side of [-0.58, 0.58]) {
    for (let i = -2; i <= 2; i++) {
      const fin = new THREE.Mesh(finGeo, mats.transformerFins);
      fin.position.set(side, 0.62, i * 0.16);
      group.add(fin);
    }
  }

  // Three ceramic high-voltage bushings on top
  const bushGeo = factory.sharedGeometry('CylinderGeometry', 0.09, 0.12, 0.42, 8);
  const capGeo = factory.sharedGeometry('CylinderGeometry', 0.04, 0.04, 0.14, 6);
  for (const bx of [-0.3, 0, 0.3]) {
    const bushing = new THREE.Mesh(bushGeo, mats.ceramic);
    bushing.position.set(bx, 1.37, 0);
    bushing.castShadow = true;
    group.add(bushing);

    const tip = new THREE.Mesh(capGeo, mats.copper);
    tip.position.set(bx, 1.62, 0);
    group.add(tip);
  }

  // High-voltage warning plate + glowing EMP indicator
  const warnPlate = new THREE.Mesh(
    factory.sharedGeometry('BoxGeometry', 0.45, 0.24, 0.05),
    mats.hazardYellow
  );
  warnPlate.position.set(0, 0.62, 0.47);
  group.add(warnPlate);

  const indicator = new THREE.Mesh(
    factory.sharedGeometry('BoxGeometry', 0.24, 0.12, 0.06),
    mats.empGlow
  );
  indicator.position.set(0, 0.94, 0.47);
  group.add(indicator);

  group.userData.transformerIndicator = indicator;
  group.userData.batchTile = true;
  return markOwned(group, { geometries: false, materials: false });
}

export function updateTransformerDamage(factory, mesh, hp) {
  if (!mesh) return;
  if (mesh.userData?.tacticalGlbKey && factory.tacticalModels?.ready) {
    factory.tacticalModels.recolor(
      mesh,
      hp <= 1 ? { paintHex: 0x1e293b, glowHex: 0xf97316 } : { paintHex: 0x334155, glowHex: 0x38bdf8 }
    );
    return;
  }
  const ind = mesh.userData?.transformerIndicator;
  if (!ind) return;
  const mats = ensureTacticalMaterials(factory);
  ind.material = hp <= 1 ? mats.empGlowWarn : mats.empGlow;
}

/** Low stacked sandbag parapet (3 HP, shells fly over, crushable by Dozer/F5/Boss). */
export function createSandbagsBlock(factory, neighborMask = 0) {
  const e = Boolean(neighborMask & 2);
  const w = Boolean(neighborMask & 8);
  const n = Boolean(neighborMask & 1);
  const s = Boolean(neighborMask & 4);
  const alongZ = (n || s) && !(e || w);

  if (factory.useBlenderTactical && factory.tacticalModels?.ready) {
    const group = new THREE.Group();
    if (factory.tacticalModels.apply(group, 'SANDBAGS_STRAIGHT', { castShadow: true, receiveShadow: true })) {
      if (alongZ) group.rotation.y = Math.PI / 2;
      group.userData.batchTile = true;
      return markOwned(group, { geometries: false, materials: false });
    }
  }

  const mats = ensureTacticalMaterials(factory);
  const group = new THREE.Group();
  const bagGeo = factory.sharedGeometry('BoxGeometry', 0.47, 0.25, 0.48);

  for (let row = 0; row < 4; row++) {
    const count = row % 2 === 0 ? 4 : 3;
    for (let i = 0; i < count; i++) {
      const offset = (i - (count - 1) / 2) * 0.49;
      const bag = new THREE.Mesh(bagGeo, (row + i) % 2 === 0 ? mats.burlap : mats.burlapDark);
      bag.position.set(offset, 0.135 + row * 0.225, (row % 2 === 0 ? 0.05 : -0.05));
      bag.rotation.y = ((i + row) % 3 - 1) * 0.06;
      bag.castShadow = true;
      bag.receiveShadow = true;
      group.add(bag);
    }
  }

  if (alongZ) group.rotation.y = Math.PI / 2;
  group.userData.batchTile = true;
  return markOwned(group, { geometries: false, materials: false });
}

/** Armored assault locomotive from Blender tactical GLB pack. */
export function createArmoredLocomotiveBlock(factory, paintHex = 0x4c403c, glowHex = 0xfef08a) {
  const group = new THREE.Group();
  if (factory.useBlenderTactical && factory.tacticalModels?.ready) {
    if (factory.tacticalModels.apply(group, 'ARMORED_LOCOMOTIVE', { castShadow: true, receiveShadow: true, paintHex, glowHex })) {
      group.userData.batchTile = true;
      return markOwned(group, { geometries: false, materials: false });
    }
  }
  return createRailCarBlock(factory, 'ns', 'closed', 2, 0);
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
  if (factory.useBlenderTactical && factory.tacticalModels?.ready) {
    if (factory.tacticalModels.apply(group, key, { castShadow: true, receiveShadow: true })) {
      group.userData.batchTile = true;
      return markOwned(group, { geometries: false, materials: false });
    }
  }
  return createRailCarBlock(factory, 'ns', 'closed', 2, 0);
}

/** Armored combat rail car (turret or rocket/APS) with independently rotatable turret child. */
export function createArmoredRailCarBlock(factory, kind = 'ARMORED_TURRET_CAR', paintHex = 0x4c403c) {
  const isRocket = kind === 'ARMORED_ROCKET_CAR';
  const hullKey = isRocket ? 'ARMORED_ROCKET_CAR' : 'ARMORED_TURRET_CAR';
  const turretKey = isRocket ? 'ARMORED_ROCKET_TURRET' : 'ARMORED_TURRET_HEAD';
  const turretY = isRocket ? 1.13 : 1.18;

  const group = new THREE.Group();
  if (factory.useBlenderTactical && factory.tacticalModels?.ready) {
    if (factory.tacticalModels.apply(group, hullKey, { castShadow: true, receiveShadow: true, paintHex })) {
      const turretGroup = new THREE.Group();
      if (factory.tacticalModels.apply(turretGroup, turretKey, { castShadow: true, receiveShadow: true, paintHex })) {
        turretGroup.position.set(0, turretY, 0);
        group.add(turretGroup);
        group.userData.turret = turretGroup;
      }
      group.userData.batchTile = true;
      return markOwned(group, { geometries: false, materials: false });
    }
  }
  return createRailCarBlock(factory, 'ns', isRocket ? 'open' : 'closed', 2, 0);
}

/** Armored freight rail car sitting on bogies (10 HP, closed boxcar or open gondola, 1 or 2 cells). */
export function createRailCarBlock(factory, orientation = 'ns', variant = 'closed', spanCells = 1, colorIndex = 0) {
  const isOpen = variant === 'open';
  const isPair = spanCells >= 2;
  const cIdx = Math.abs(colorIndex) % RAIL_CAR_BODY_HEXES.length;
  const paintHex = RAIL_CAR_BODY_HEXES[cIdx];
  if (factory.useBlenderTactical && factory.tacticalModels?.ready) {
    const group = new THREE.Group();
    const key = isOpen ? 'RAIL_CAR_OPEN' : 'RAIL_CAR_CLOSED';
    if (factory.tacticalModels.apply(group, key, { castShadow: true, receiveShadow: true, paintHex })) {
      if (!isPair) group.scale.z = 0.5;
      if (orientation === 'ew') group.rotation.y = Math.PI / 2;
      group.userData.railCarPaintHex = paintHex;
      group.userData.batchTile = true;
      return markOwned(group, { geometries: false, materials: false });
    }
  }

  const mats = ensureTacticalMaterials(factory);
  const group = new THREE.Group();
  const lenZ = isPair ? 3.84 : 1.88;
  const hullMat = mats.railCarBodyColors?.[cIdx] || mats.railCarBody;

  // Twin bogies / chassis frame (0.00 .. 0.46m)
  const underframe = new THREE.Mesh(
    factory.sharedGeometry('BoxGeometry', 1.32, 0.14, lenZ),
    mats.darkIron
  );
  underframe.position.y = 0.39;
  group.add(underframe);

  const wheelGeo = factory.sharedGeometry('CylinderGeometry', 0.15, 0.15, 1.15, 10);
  const axleOffsets = isPair ? [-1.35, -0.95, 0.95, 1.35] : [-0.62, 0.62];
  for (const wz of axleOffsets) {
    const axle = new THREE.Mesh(wheelGeo, mats.railSteel);
    axle.rotation.z = Math.PI / 2;
    axle.position.set(0, 0.16, wz);
    group.add(axle);
  }

  let body;
  if (isOpen) {
    body = new THREE.Mesh(
      factory.sharedGeometry('BoxGeometry', 1.36, 1.12, lenZ - 0.1),
      hullMat
    );
    body.position.y = 1.02;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);
  } else {
    body = new THREE.Mesh(
      factory.sharedGeometry('BoxGeometry', 1.36, 1.38, lenZ - 0.1),
      hullMat
    );
    body.position.y = 1.15;
    body.castShadow = true;
    body.receiveShadow = true;
    group.add(body);

    const door = new THREE.Mesh(
      factory.sharedGeometry('BoxGeometry', 1.42, 1.18, isPair ? 1.12 : 0.64),
      hullMat
    );
    door.position.y = 1.13;
    group.add(door);

    const roof = new THREE.Mesh(
      factory.sharedGeometry('BoxGeometry', 1.42, 0.14, lenZ - 0.04),
      mats.railCarRoof
    );
    roof.position.y = 1.91;
    roof.castShadow = true;
    group.add(roof);
  }

  if (orientation === 'ew') group.rotation.y = Math.PI / 2;
  group.userData.railCarBody = body;
  group.userData.railCarHullMat = hullMat;
  group.userData.railCarVariant = isOpen ? 'open' : 'closed';
  group.userData.batchTile = true;
  return markOwned(group, { geometries: false, materials: false });
}

export function updateRailCarDamage(factory, mesh, hp, maxHp = 10) {
  if (!mesh) return;
  if (mesh.userData?.tacticalGlbKey && factory.tacticalModels?.ready) {
    const paintHex = hp <= maxHp * 0.5 ? 0x44403c : (mesh.userData.railCarPaintHex ?? RAIL_CAR_BODY_HEXES[0]);
    factory.tacticalModels.recolor(mesh, { paintHex });
    return;
  }
  const body = mesh.userData?.railCarBody;
  if (!body) return;
  const mats = ensureTacticalMaterials(factory);
  body.material = hp <= maxHp * 0.5 ? mats.railCarDamaged : (mesh.userData.railCarHullMat || mats.railCarBody);
}

/** Heavy diesel-electric railway locomotive sitting on bogies (16 HP, fixed two-cell footprint). */
export function createLocomotiveBlock(factory, orientation = 'ns', spanCells = 2) {
  const isPair = spanCells >= 2;
  if (factory.useBlenderTactical && factory.tacticalModels?.ready) {
    const group = new THREE.Group();
    if (factory.tacticalModels.apply(group, 'LOCOMOTIVE', { castShadow: true, receiveShadow: true, paintHex: 0x2563eb, glowHex: 0xfef08a })) {
      if (!isPair) group.scale.z = 0.5;
      if (orientation === 'ew') group.rotation.y = Math.PI / 2;
      group.userData.batchTile = true;
      return markOwned(group, { geometries: false, materials: false });
    }
  }

  const mats = ensureTacticalMaterials(factory);
  const group = new THREE.Group();
  const lenZ = isPair ? 3.88 : 1.9;

  const underframe = new THREE.Mesh(
    factory.sharedGeometry('BoxGeometry', 1.38, 0.14, lenZ),
    mats.darkIron
  );
  underframe.position.y = 0.39;
  group.add(underframe);

  const body = new THREE.Mesh(
    factory.sharedGeometry('BoxGeometry', 1.44, 1.32, lenZ - 0.1),
    mats.darkIron
  );
  body.position.y = 1.12;
  body.castShadow = true;
  body.receiveShadow = true;
  group.add(body);

  const cab = new THREE.Mesh(
    factory.sharedGeometry('BoxGeometry', 1.46, 0.36, isPair ? 1.1 : 0.6),
    mats.transformerBody
  );
  cab.position.set(0, 1.86, isPair ? -1.1 : -0.5);
  cab.castShadow = true;
  group.add(cab);

  if (orientation === 'ew') group.rotation.y = Math.PI / 2;
  group.userData.locomotiveBody = body;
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
    return;
  }
  const body = mesh.userData?.locomotiveBody;
  if (!body) return;
  const mats = ensureTacticalMaterials(factory);
  body.material = hp <= maxHp * 0.5 ? mats.railCarDamaged : mats.darkIron;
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

    if (factory.useBlenderTactical && factory.tacticalModels?.ready) {
      if (factory.tacticalModels.apply(group, modelKey, { castShadow: false, receiveShadow: true, paintHex })) {
        return group;
      }
    }

    const bodyMat = isWreck ? mats.railCarDamaged : mats.carBodyColors[colorIdx % mats.carBodyColors.length];
    const chassis = new THREE.Mesh(
      factory.sharedGeometry('BoxGeometry', 0.84, 0.34, 1.56),
      bodyMat
    );
    chassis.position.y = 0.25;
    group.add(chassis);

    const cabin = new THREE.Mesh(
      factory.sharedGeometry('BoxGeometry', 0.72, 0.26, 0.82),
      isWreck ? mats.darkIron : mats.carGlass
    );
    cabin.position.set(0, 0.52, -0.08);
    group.add(cabin);

    const wheelGeo = factory.sharedGeometry('CylinderGeometry', 0.14, 0.14, 0.12, 8);
    for (const [wx, wz] of [[-0.42, -0.46], [0.42, -0.46], [-0.42, 0.46], [0.42, 0.46]]) {
      const wheel = new THREE.Mesh(wheelGeo, mats.tireRubber);
      wheel.rotation.z = Math.PI / 2;
      wheel.position.set(wx, 0.14, wz);
      group.add(wheel);
    }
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
