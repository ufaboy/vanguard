/** Blender small arena props GLB loader (models/terrain/props.glb) with Prop_Painted runtime tinting. */

import * as THREE from 'three';
import { getSharedGltfLoader } from '../render/gltf-loader.js';
import { applyPropMicroFinish } from '../render/prop-finish.js';

export class PropModels {
  constructor(renderer = null) {
    this.url = new URL('../../../models/terrain/props.glb', import.meta.url).href;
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
            m.userData.batchKey ||= `prop-${m.name || 'mat'}`;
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

  resolveMaterial(baseMaterial, { paintHex = null } = {}) {
    if (Array.isArray(baseMaterial)) {
      return baseMaterial.map((m) => this.resolveMaterial(m, { paintHex }));
    }
    if (!baseMaterial) return baseMaterial;
    const matName = baseMaterial.name || '';
    if (paintHex != null && matName.startsWith('Prop_Painted')) {
      const key = `paint:${paintHex}`;
      let mat = this.tintedMaterials.get(key);
      if (!mat) {
        mat = baseMaterial.clone();
        mat.color.setHex(paintHex);
        delete mat.userData.propFinishApplied;
        applyPropMicroFinish(mat);
        mat.userData.batchKey = `prop-paint-${paintHex.toString(16)}`;
        this.tintedMaterials.set(key, mat);
      }
      return mat;
    }
    return baseMaterial;
  }

  apply(group, name, { castShadow = true, receiveShadow = true, paintHex = null } = {}) {
    const parts = this.templates.get(name);
    if (!parts?.length) return false;
    group.clear();
    const liveParts = [];
    for (const part of parts) {
      const mat = this.resolveMaterial(part.material, { paintHex });
      const mesh = new THREE.Mesh(part.geometry, mat);
      mesh.castShadow = castShadow;
      mesh.receiveShadow = receiveShadow;
      group.add(mesh);
      liveParts.push({ mesh, baseMaterial: part.material });
    }
    group.userData.propGlbParts = liveParts;
    return true;
  }

  recolor(group, { paintHex = null } = {}) {
    const liveParts = group?.userData?.propGlbParts;
    if (!liveParts?.length) return false;
    for (const { mesh, baseMaterial } of liveParts) {
      mesh.material = this.resolveMaterial(baseMaterial, { paintHex });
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
