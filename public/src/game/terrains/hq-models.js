/** Blender HQ bases GLB loader: PLAYER_HQ, ENEMY_HQ, and ENEMY_HQ_CRYSTAL from models/terrain/hq_bases.glb. */

import * as THREE from 'three';
import { getSharedGltfLoader } from '../render/gltf-loader.js';
import { applyPropMicroFinish } from '../render/prop-finish.js';

export class HqModels {
  constructor(renderer = null) {
    this.url = new URL('../../../models/terrain/hq_bases.glb', import.meta.url).href;
    this.renderer = renderer;
    this.templates = new Map();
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
            m.userData.batchKey ||= `hq-${m.name || 'mat'}`;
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
    const gltf = await loader.loadAsync(this.url);
    this.loadFromScene(gltf.scene);
    if (this.disposed) {
      this.dispose();
      return false;
    }
    return this.ready;
  }

  apply(group, name, { castShadow = true, receiveShadow = true } = {}) {
    const parts = this.templates.get(name);
    if (!parts?.length) return false;
    group.clear();
    for (const part of parts) {
      const mesh = new THREE.Mesh(part.geometry, part.material);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      group.add(mesh);
    }
    return true;
  }

  dispose() {
    this.disposed = true;
    this.ready = false;
    const disposedMats = new Set();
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
