/**
 * Blender 1-story (5 damage stages) and 2-story (7 damage stages) modular building models.
 * Intact state uses 12 distinct facade/roof styles per tier (0..7 residential, 8..11 industrial/warehouse/office);
 * damaged states share inner concrete geometry.
 */

import * as THREE from 'three';
import { getSharedGltfLoader } from '../render/gltf-loader.js';
import {
  HIP_ROOF_MIN_STATE,
  canonicalRoof,
  chimneyPlacement,
  createChimneyGeometry,
  createRoofGeometry,
  stripBakedRoof,
} from './house-roofs.js';

const ROOF_MERGE_LAYER = 'house-roofs';

export const BUILDING_MAX_HP = Object.freeze({
  house1: 25,
  house2: 70,
});

/**
 * Maps current HP to building visual state:
 * - house1: 5 (intact), 4..1 (4 standing damage stages), 0 (rubble)
 * - house2: 7 (intact), 6..1 (6 standing damage stages), 0 (rubble)
 * @param {number} hp
 * @param {number} maxHp
 * @param {'house1'|'house2'} kind
 * @returns {number}
 */
export function buildingDamageState(hp, maxHp = 25, kind = 'house1') {
  const intact = kind === 'house2' ? 7 : 5;
  if (hp <= 0) return 0;
  if (hp >= maxHp) return intact;
  const damagedSteps = intact - 1;
  const ratio = Math.max(0, Math.min(1, hp / Math.max(1, maxHp)));
  return Math.max(1, Math.min(damagedSteps, Math.ceil(ratio * damagedSteps)));
}

export class BuildingModels {
  constructor(renderer = null) {
    this.renderer = renderer;
    this.url = new URL('../../../models/terrain/buildings.glb', import.meta.url).href;
    /** Geometries keyed by `house1_s{0..11}_{part}_5`, `house1_r{0..7}_{part}_{3..4}`, `house1_{part}_{1..2}`, `house1_0`, etc. */
    this.geometries = new Map();
    /** Roofless modules, hipped roof pieces and chimneys, built on demand. */
    this.derived = new Map();
    this.material = null;
    this.disposed = false;
  }

  get ready() {
    return this.geometries.size > 0 && Boolean(this.material) && !this.disposed;
  }

  async load() {
    const gltf = await getSharedGltfLoader(this.renderer).loadAsync(this.url);
    const pattern = /^house([12])_(?:([sr]\d+)_)?(?:(corner|edge|core)_)?hp_(\d)$/i;
    gltf.scene.updateMatrixWorld(true);
    gltf.scene.traverse((node) => {
      if (!node.isMesh) return;
      const match = node.name.match(pattern);
      if (!match) return;
      const [, tier, variantStr, part, stateStr] = match;
      const kind = `house${tier}`;
      const state = Number(stateStr);
      let key;
      if (state === 0) {
        key = `${kind}_0`;
      } else if (variantStr !== undefined) {
        key = `${kind}_${variantStr.toLowerCase()}_${(part || 'core').toLowerCase()}_${state}`;
      } else {
        key = `${kind}_${(part || 'core').toLowerCase()}_${state}`;
      }
      node.geometry.applyMatrix4(node.matrixWorld);
      this.geometries.set(key, node.geometry);
      this.material ||= node.material;
    });
    if (this.disposed) {
      this.dispose();
      return false;
    }
    if (this.geometries.size < 146 || !this.material) {
      this.dispose();
      throw new Error(`Incomplete building model states (${this.geometries.size}/146).`);
    }
    this.material.userData.batchKey = 'buildings-atlas';
    return true;
  }

  /**
   * Applies the requested building module, style (0..11 for intact), and destruction state to `group`.
   * `roof` (`{ roofMask, chimney, yaw, capSides }`, see `describeRoofCell` / `roofCapSides`) swaps the baked per-module roof of
   * residential 1-story buildings for a hipped roof that follows the whole footprint.
   */
  apply(group, kind, part, state, style = 0, materialOverride = null, roof = null) {
    const maxState = kind === 'house2' ? 7 : 5;
    const s = Math.max(0, Math.min(maxState, Math.round(state)));
    const normalizedStyle = ((style % 12) + 12) % 12;
    const rStyle = normalizedStyle >= 8 ? 4 + (normalizedStyle - 8) : normalizedStyle & 3;
    const key =
      s === 0
        ? `${kind}_0`
        : s === maxState
          ? `${kind}_s${normalizedStyle}_${part}_${s}`
          : kind === 'house1' && (s === 4 || s === 3)
            ? `${kind}_r${rStyle}_${part}_${s}`
            : `${kind}_${part}_${s}`;
    const material = materialOverride || this.material;
    // Intact (5) and lightly damaged (4) residential houses: hipped roof over the footprint.
    const hipRoof = Boolean(roof) && kind === 'house1' && s >= HIP_ROOF_MIN_STATE && normalizedStyle < 8;
    const geometry = hipRoof ? this.roofless(key) : this.geometries.get(key);
    if (!geometry || !material || this.disposed) return false;

    // Rotation-canonical roof: cells whose neighbourhoods differ only by a quarter turn share a geometry.
    const canon = hipRoof ? canonicalRoof(roof.roofMask, roof.capSides || 0) : null;
    const roofGeometry = canon
      ? this.roofGeometry(canon.roofMask, 16 + (normalizedStyle % 4), canon.capSides)
      : null;
    const chimney = hipRoof && s === 5 && roof.chimney ? chimneyPlacement(roof.roofMask, roof.chimney) : null;

    const shown = group.userData.tileModel === this && group.children[0];
    if (
      shown &&
      shown.geometry === geometry &&
      shown.material === material &&
      group.children[1]?.geometry === (roofGeometry ?? undefined)
    ) {
      return false;
    }

    group.clear();
    const mesh = new THREE.Mesh(geometry, material);
    mesh.castShadow = s > 0;
    mesh.receiveShadow = true;
    group.add(mesh);
    if (roofGeometry) {
      // The roof is built in map axes: undo the module's yaw, then turn the canonical roof into place.
      const roofMesh = new THREE.Mesh(roofGeometry, material);
      roofMesh.rotation.y = canon.yaw - (roof.yaw || 0);
      roofMesh.castShadow = true;
      roofMesh.receiveShadow = true;
      // The tile batcher bakes every roof and chimney of the map into one mesh (one draw, not one per shape).
      roofMesh.userData.batchMerge = ROOF_MERGE_LAYER;
      group.add(roofMesh);
      if (chimney) {
        // One shared unit box for every chimney: placed and sized by the transform, in map axes.
        const pivot = new THREE.Group();
        pivot.rotation.y = -(roof.yaw || 0);
        const chimneyMesh = new THREE.Mesh(this.chimneyGeometry(), material);
        chimneyMesh.position.set(chimney.x, chimney.y, chimney.z);
        chimneyMesh.scale.set(chimney.size, chimney.height, chimney.size);
        chimneyMesh.castShadow = true;
        chimneyMesh.receiveShadow = true;
        chimneyMesh.userData.batchMerge = ROOF_MERGE_LAYER;
        pivot.add(chimneyMesh);
        group.add(pivot);
      }
    }
    group.userData.tileModel = this;
    group.userData.batchRevision = (group.userData.batchRevision || 0) + 1;
    return true;
  }

  /** Cached copy of a module without its baked roof. */
  roofless(key) {
    const cacheKey = `${key}:roofless`;
    let geometry = this.derived.get(cacheKey);
    if (!geometry) {
      const source = this.geometries.get(key);
      if (!source) return null;
      geometry = stripBakedRoof(source);
      this.derived.set(cacheKey, geometry);
    }
    return geometry;
  }

  roofGeometry(roofMask, roofTid, capSides) {
    const cacheKey = `roof:${roofMask}:${roofTid}:${capSides}`;
    let geometry = this.derived.get(cacheKey);
    if (!geometry) {
      geometry = createRoofGeometry(roofMask, roofTid, capSides);
      this.derived.set(cacheKey, geometry);
    }
    return geometry;
  }

  chimneyGeometry() {
    if (!this.derived.has('chimney')) this.derived.set('chimney', createChimneyGeometry());
    return this.derived.get('chimney');
  }

  dispose() {
    this.disposed = true;
    for (const geometry of this.geometries.values()) geometry.dispose();
    this.geometries.clear();
    for (const geometry of this.derived.values()) geometry?.dispose();
    this.derived.clear();
    this.material?.map?.dispose();
    this.material?.roughnessMap?.dispose();
    this.material?.metalnessMap?.dispose();
    this.material?.aoMap?.dispose();
    this.material?.dispose();
    this.material = null;
  }
}
