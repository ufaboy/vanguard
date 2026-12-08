/**
 * Reusable 3D world objects (`terrain.structure`): port cranes, lighthouses,
 * windmills, field radars, smokestacks, pumpjacks, city fountains, and obelisks.
 *
 * Footprints: 1 cell = 2 world units, +X east, +Z south, model origin at the
 * footprint centre on the ground. Blocked cells become solid TileType.LANDMARK
 * cells until the structure's HP runs out; `damageWorldStructure`
 * (engine/terrain-destruction.js) then collapses, topples, bursts or blasts it
 * by its spec `archetype` and turns the footprint into rubble. Open cells (such
 * as the centre bay under a PORT_CRANE) stay drivable.
 */

import * as THREE from 'three';
import { getSharedGltfLoader } from '../render/gltf-loader.js';
import { autoDisposeOwned, disposeOwned, markOwned } from '../render/dispose.js';
import { applyPropMicroFinish } from '../render/prop-finish.js';

const ALL = (cols, rows) => {
  const cells = [];
  for (let dr = 0; dr < rows; dr++) for (let dc = 0; dc < cols; dc++) cells.push([dr, dc]);
  return cells;
};

export const WORLD_OBJECT_SPECS = Object.freeze({
  port_crane: Object.freeze({ cols: 3, rows: 1, blocked: [[0, 0], [0, 2]], height: 10.5, hp: 35, archetype: 'collapse', label: 'Port Gantry Crane' }),
  lighthouse: Object.freeze({ cols: 1, rows: 1, blocked: [[0, 0]], height: 9.4, hp: 35, archetype: 'topple', fallLength: 4, label: 'Coastal Lighthouse' }),
  windmill: Object.freeze({ cols: 1, rows: 1, blocked: [[0, 0]], height: 7.2, hp: 25, archetype: 'topple', fallLength: 3, label: 'Windmill' }),
  field_radar: Object.freeze({ cols: 1, rows: 1, blocked: [[0, 0]], height: 6.0, hp: 25, archetype: 'topple', fallLength: 3, label: 'Field Radar Tower' }),
  smokestack: Object.freeze({ cols: 1, rows: 1, blocked: [[0, 0]], height: 9.8, hp: 35, archetype: 'topple', fallLength: 4, label: 'Industrial Smokestack' }),
  pumpjack: Object.freeze({ cols: 2, rows: 1, blocked: [[0, 0], [0, 1]], height: 3.2, hp: 10, archetype: 'oil_blast', label: 'Oil Pumpjack' }),
  city_fountain: Object.freeze({ cols: 2, rows: 2, blocked: ALL(2, 2), height: 2.8, hp: 30, archetype: 'water_burst', label: 'City Fountain' }),
  obelisk_monument: Object.freeze({ cols: 1, rows: 1, blocked: [[0, 0]], height: 6.7, hp: 30, archetype: 'topple', fallLength: 3, label: 'Obelisk Monument' }),
});

const WORLD_OBJECT_KINDS = Object.freeze(Object.keys(WORLD_OBJECT_SPECS));

function normalizeQuarterTurns(rotation = 0) {
  return ((Math.round((Number(rotation) || 0) / 90) % 4) + 4) % 4;
}

/** Grid cells blocked by a `{ kind, row, col, rotation? }` world object entry. */
export function worldObjectBlockedCells(entry) {
  const spec = WORLD_OBJECT_SPECS[entry?.kind];
  if (!spec) throw new Error(`Unknown world object kind: ${entry?.kind}`);
  const q = normalizeQuarterTurns(entry?.rotation);
  return spec.blocked.map(([dr, dc]) => {
    let rOff = dr;
    let cOff = dc;
    if (q === 1) {
      rOff = spec.cols - 1 - dc;
      cOff = dr;
    } else if (q === 2) {
      rOff = spec.rows - 1 - dr;
      cOff = spec.cols - 1 - dc;
    } else if (q === 3) {
      rOff = dc;
      cOff = spec.rows - 1 - dr;
    }
    return { row: entry.row + rOff, col: entry.col + cOff };
  });
}

/** World-space centre of a world object footprint whose top-left cell is (row, col). */
export function worldObjectFootprintCenter(kind, row, col, gridToWorld, rotation = 0) {
  const spec = WORLD_OBJECT_SPECS[kind];
  if (!spec) throw new Error(`Unknown world object kind: ${kind}`);
  const q = normalizeQuarterTurns(rotation);
  const effCols = q % 2 === 1 ? spec.rows : spec.cols;
  const effRows = q % 2 === 1 ? spec.cols : spec.rows;
  const topLeft = gridToWorld(row, col);
  const cell = 2.0;
  return {
    x: topLeft.x + ((effCols - 1) * cell) / 2,
    z: topLeft.z + ((effRows - 1) * cell) / 2,
  };
}

export class WorldObjectModels {
  constructor(renderer = null) {
    this.url = new URL('../../../models/terrain/world_objects.glb', import.meta.url).href;
    this.renderer = renderer;
    this.templates = new Map();
    this.sharedMaterials = new Set();
    this.fallbackMat = null;
    this.liveGroups = new Set();
    this.animatedParts = [];
    this.loadPromise = null;
    this.disposed = false;
  }

  async load() {
    const gltf = await getSharedGltfLoader(this.renderer).loadAsync(this.url);
    if (this.disposed) return false;
    gltf.scene.updateMatrixWorld(true);
    for (const child of gltf.scene.children) {
      const kind = child.name;
      if (!WORLD_OBJECT_SPECS[kind]) continue;
      const root = child.clone(true);
      root.position.set(0, 0, 0);
      root.traverse((node) => {
        if (!node.isMesh) return;
        node.castShadow = true;
        node.receiveShadow = true;
        if (node.material) {
          const mats = Array.isArray(node.material) ? node.material : [node.material];
          for (const mat of mats) {
            applyPropMicroFinish(mat);
            this.sharedMaterials.add(mat);
          }
        }
      });
      this.templates.set(kind, root);
    }
    for (const group of this.liveGroups) {
      // A structure destroyed before the pack arrived has already been removed and disposed.
      if (!group.parent) continue;
      const kind = group.userData?.worldObjectKind;
      if (kind && this.templates.has(kind)) {
        this.populateFromTemplate(group, kind);
      }
    }
    this.liveGroups.clear();
    return this.templates.size > 0;
  }

  ensureLoaded() {
    if (!this.loadPromise) {
      this.loadPromise = this.load().catch((error) => {
        console.warn('World objects GLB pack unavailable; using fallback meshes.', error);
        return false;
      });
    }
    return this.loadPromise;
  }

  populateFromTemplate(group, kind) {
    const template = this.templates.get(kind);
    if (!template) return false;
    // Keep battle damage (scorch patches) attached before the GLB pack finished loading.
    for (const child of [...group.children]) {
      if (!child.userData?.structureDamageMark) group.remove(child);
    }
    const clone = template.clone(true);
    const phaseBase = (this.animatedParts.length * 1.37) % (Math.PI * 2);
    clone.traverse((node) => {
      if (node.isMesh) {
        node.castShadow = true;
        node.receiveShadow = true;
      }
      const name = node.name || '';
      if (name.startsWith('Anim_SpinY')) {
        this.animatedParts.push({ group, node, mode: 'spinY', speed: 0.9, phase: phaseBase });
      } else if (name.startsWith('Anim_SpinZ')) {
        this.animatedParts.push({ group, node, mode: 'spinZ', speed: 0.65, phase: phaseBase });
      } else if (name.startsWith('Anim_RockZ')) {
        this.animatedParts.push({ group, node, mode: 'rockZ', base: node.rotation.z, amp: 0.24, speed: 1.4, phase: phaseBase });
      } else if (name.startsWith('Anim_Beacon') && node.isMesh && node.material && !Array.isArray(node.material)) {
        node.material = node.material.clone();
        markOwned(node, { geometries: false, materials: true });
        this.animatedParts.push({ group, node, mode: 'beacon', speed: 3.0, phase: phaseBase });
      }
    });
    group.add(clone);
    group.userData.worldObjectKind = kind;
    return true;
  }

  /** Updates lightweight animated sub-parts (windmill sails, radar dishes, pumpjacks, beacons). */
  update(elapsed = 0) {
    if (!this.animatedParts.length) return;
    for (let i = this.animatedParts.length - 1; i >= 0; i--) {
      const part = this.animatedParts[i];
      if (!part.group?.parent) {
        this.animatedParts.splice(i, 1);
        continue;
      }
      if (part.group.userData?.animStopped) continue;
      if (part.mode === 'spinY') {
        part.node.rotation.y = elapsed * part.speed + part.phase;
      } else if (part.mode === 'spinZ') {
        part.node.rotation.z = elapsed * part.speed + part.phase;
      } else if (part.mode === 'rockZ') {
        part.node.rotation.z = part.base + Math.sin(elapsed * part.speed + part.phase) * part.amp;
      } else if (part.mode === 'beacon') {
        const mat = part.node.material;
        if (mat && 'emissiveIntensity' in mat) {
          mat.emissiveIntensity = 0.6 + 1.4 * Math.max(0, Math.sin(elapsed * part.speed + part.phase));
        }
      }
    }
  }

  create(kind) {
    const spec = WORLD_OBJECT_SPECS[kind];
    if (!spec) throw new Error(`Unknown world object kind: ${kind}`);
    const group = new THREE.Group();
    group.userData.worldObjectKind = kind;
    autoDisposeOwned(group);
    if (!this.populateFromTemplate(group, kind)) {
      this.populateFallback(group, kind);
      this.liveGroups.add(group);
    }
    return group;
  }

  populateFallback(group, kind) {
    for (const child of [...group.children]) {
      if (!child.userData?.structureDamageMark) group.remove(child);
    }
    const spec = WORLD_OBJECT_SPECS[kind] || { cols: 1, rows: 1, height: 2 };
    this.fallbackMat ||= new THREE.MeshStandardMaterial({ color: 0x7a8490, roughness: 0.75, metalness: 0.25 });
    const w = Math.max(1.0, spec.cols * 2 - 0.4);
    const d = Math.max(1.0, spec.rows * 2 - 0.4);
    const h = Math.max(0.8, spec.height * 0.5);
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), this.fallbackMat);
    mesh.position.set(0, h * 0.5, 0);
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    group.add(markOwned(mesh, { geometries: true, materials: false }));
  }

  clearLiveGroups() {
    this.liveGroups.clear();
    this.animatedParts = [];
  }

  unload() {
    for (const group of this.liveGroups) disposeOwned(group);
    this.liveGroups.clear();
    this.animatedParts = [];
    this.loadPromise = null;
    for (const template of this.templates.values()) {
      template.traverse((node) => {
        node.geometry?.dispose?.();
      });
    }
    this.templates.clear();
    for (const mat of this.sharedMaterials) mat.dispose?.();
    this.sharedMaterials.clear();
    this.fallbackMat?.dispose?.();
    this.fallbackMat = null;
  }

  dispose() {
    this.disposed = true;
    this.unload();
  }
}
