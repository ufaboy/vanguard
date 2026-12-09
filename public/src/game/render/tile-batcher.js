/** Static arena map tile instanced batch renderer. */

import * as THREE from 'three';

/** TileBatcher draws the static map tiles (brick, concrete, forest, water, ice) through a. */

const HIDDEN_LAYER = 31;
const ZERO_MATRIX = new THREE.Matrix4().makeScale(0, 0, 0);
const WHITE = new THREE.Color(1, 1, 1);
const MIN_CAPACITY = 32;

function geometryKey(geometry) {
  if (geometry.userData.batchGeometryKey) return geometry.userData.batchGeometryKey;
  if (!geometry.parameters) return geometry.uuid;
  const key = `${geometry.type}:${JSON.stringify(geometry.parameters)}`;
  geometry.userData.batchGeometryKey = key;
  return key;
}

function materialKey(material) {
  return material.userData.batchKey || material.uuid;
}

function cloneForBatch(material) {
  const clone = material.clone();
  if (clone.color) clone.color.copy(WHITE);
  clone.onBeforeCompile = material.onBeforeCompile;
  clone.customProgramCacheKey = material.customProgramCacheKey;
  return clone;
}

function skipMatrixWorldUpdate() {}

const _normalMatrix = new THREE.Matrix3();

function isEffectivelyVisible(mesh, root) {
  for (let o = mesh; o; o = o.parent) {
    if (!o.visible) return false;
    if (o === root) return true;
  }
  return true;
}

export class TileBatcher {
  /** @param {THREE.Group} sourceGroup group whose direct children are tile roots */
  constructor(sourceGroup) {
    this.source = sourceGroup;
    this.root = new THREE.Group();
    this.root.name = 'TileBatches';
    /** @type {Map<string, object>} */
    this.batches = new Map();
    /** @type {Map<THREE.Object3D, Array<{mesh: THREE.Mesh, batch: object, slot: number}>>} */
    this.records = new Map();
    this.dirty = new Set();
    /**
     * Merged layers: meshes tagged `userData.batchMerge = '<name>'` are baked into one plain mesh
     * per name and material instead of an instanced batch. For small, highly varied pieces (hipped
     * roofs, chimneys) one draw beats a batch per geometry.
     * @type {Map<string, object>}
     */
    this.merged = new Map();
  }

  markDirty(tileRoot) {
    if (tileRoot) this.dirty.add(tileRoot);
  }

  /** Reads the current batched world matrix for a registered tile root. */
  getInstanceMatrix(tileRoot, index = 0, target = new THREE.Matrix4()) {
    const entry = this.records.get(tileRoot)?.[index];
    if (!entry) return null;
    entry.batch.mesh.getMatrixAt(entry.slot, target);
    return target;
  }

  /** Drop every batch (call after the source group was cleared for a new sector). */
  reset() {
    for (const batch of this.batches.values()) this.disposeBatch(batch);
    this.batches.clear();
    this.records.clear();
    this.dirty.clear();
    for (const layer of this.merged.values()) this.disposeMerged(layer);
    this.merged.clear();
  }

  disposeMerged(layer) {
    this.root.remove(layer.mesh);
    layer.mesh.geometry.dispose();
    layer.mesh.material.dispose();
  }

  disposeBatch(batch) {
    this.root.remove(batch.mesh);
    batch.mesh.dispose();
    batch.geometry.dispose();
    const mats = Array.isArray(batch.material) ? batch.material : [batch.material];
    mats.forEach((m) => m.dispose());
  }

  sync() {
    this.root.visible = this.source.visible;

    for (const [tileRoot, entries] of this.records) {
      if (tileRoot.parent !== this.source) {
        this.release(entries);
        this.records.delete(tileRoot);
        this.dirty.delete(tileRoot);
      }
    }

    for (const child of this.source.children) {
      const current = this.records.get(child);
      if (current && current.revision !== (child.userData.batchRevision || 0)) {
        this.release(current);
        this.records.delete(child);
      }
      if (child.userData.batchTile && !this.records.has(child)) {
        this.register(child);
      }
    }

    if (this.dirty.size > 0) {
      for (const tileRoot of this.dirty) {
        const entries = this.records.get(tileRoot);
        if (entries) this.write(tileRoot, entries);
      }
      this.dirty.clear();
    }

    for (const [key, batch] of this.batches) {
      if (!batch.needsUpload) continue;
      // An emptied batch keeps its cloned material (and so its compiled GL program) until
      // reset(): the same tile kind often comes back (a crater, a damage stage), and disposing
      // would release the program and recompile it mid-fight. Batches keyed by a per-tile
      // (owned) geometry or material can never be reused, so those are still dropped.
      if (batch.used === 0 && batch.transient) {
        this.disposeBatch(batch);
        this.batches.delete(key);
        continue;
      }
      batch.needsUpload = false;
      batch.mesh.count = batch.used;
      // Hidden while empty so the render and shadow passes skip it entirely.
      batch.mesh.visible = batch.used > 0;
      batch.mesh.instanceMatrix.needsUpdate = true;
      batch.mesh.instanceColor.needsUpdate = true;
    }

    for (const layer of this.merged.values()) {
      if (layer.dirty) this.rebuildMerged(layer);
    }
  }

  register(tileRoot) {
    tileRoot.updateMatrixWorld = skipMatrixWorldUpdate;
    const entries = [];
    entries.revision = tileRoot.userData.batchRevision || 0;
    tileRoot.traverse((node) => {
      if (!node.isMesh || node.isInstancedMesh) return;
      if (node.userData.batchMerge) {
        const layer = this.getMergedLayer(node);
        const part = { mesh: node, layer, baked: null };
        layer.parts.add(part);
        (entries.merged ||= []).push(part);
        node.layers.set(HIDDEN_LAYER);
        return;
      }
      const batch = this.getBatch(node);
      const entry = { mesh: node, batch, slot: this.allocSlot(batch) };
      entries.push(entry);
      batch.entries[entry.slot] = entry;
      node.layers.set(HIDDEN_LAYER);
    });
    this.records.set(tileRoot, entries);
    this.write(tileRoot, entries);
  }

  release(entries) {
    for (const part of entries.merged || []) {
      part.layer.parts.delete(part);
      part.layer.dirty = true;
    }
    for (const entry of entries) {
      const { batch, slot } = entry;
      const last = --batch.used;
      if (slot !== last) {
        batch.mesh.instanceMatrix.array.copyWithin(slot * 16, last * 16, (last + 1) * 16);
        batch.mesh.instanceColor.array.copyWithin(slot * 3, last * 3, (last + 1) * 3);
        const moved = batch.entries[last];
        moved.slot = slot;
        batch.entries[slot] = moved;
      }
      batch.entries.pop();
      batch.needsUpload = true;
    }
  }

  write(tileRoot, entries) {
    THREE.Object3D.prototype.updateMatrixWorld.call(tileRoot, true);
    for (const { mesh, batch, slot } of entries) {
      const visible = isEffectivelyVisible(mesh, tileRoot);
      batch.mesh.setMatrixAt(slot, visible ? mesh.matrixWorld : ZERO_MATRIX);
      const mat = Array.isArray(mesh.material) ? mesh.material[0] : mesh.material;
      const color = mesh.userData?.instanceColor || tileRoot.userData?.instanceColor || mat.color || WHITE;
      batch.mesh.setColorAt(slot, color);
      batch.needsUpload = true;
    }
    for (const part of entries.merged || []) {
      part.baked = isEffectivelyVisible(part.mesh, tileRoot) ? this.bakePart(part) : null;
      part.layer.dirty = true;
    }
  }

  getMergedLayer(mesh) {
    const key = `${mesh.userData.batchMerge}|${materialKey(mesh.material)}|${mesh.castShadow ? 'c' : '-'}${mesh.receiveShadow ? 'r' : '-'}`;
    let layer = this.merged.get(key);
    if (layer) return layer;
    const merged = new THREE.Mesh(new THREE.BufferGeometry(), cloneForBatch(mesh.material));
    merged.name = `Merged:${mesh.userData.batchMerge}`;
    merged.castShadow = mesh.castShadow;
    merged.receiveShadow = mesh.receiveShadow;
    merged.frustumCulled = false;
    merged.matrixAutoUpdate = false;
    layer = { mesh: merged, parts: new Set(), dirty: true };
    this.merged.set(key, layer);
    this.root.add(merged);
    return layer;
  }

  /** World-space copy of one merged part (non-indexed): baked once per write, concatenated on rebuild. */
  bakePart(part) {
    const g = part.mesh.geometry;
    const m = part.mesh.matrixWorld.elements;
    const n = _normalMatrix.getNormalMatrix(part.mesh.matrixWorld).elements;
    const pos = g.attributes.position.array;
    const nrm = g.attributes.normal.array;
    const tex = g.attributes.uv?.array;
    const index = g.index?.array;
    const count = index ? index.length : pos.length / 3;
    const position = new Float32Array(count * 3);
    const normal = new Float32Array(count * 3);
    const uv = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      const v = index ? index[i] : i;
      const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
      position[i * 3] = m[0] * x + m[4] * y + m[8] * z + m[12];
      position[i * 3 + 1] = m[1] * x + m[5] * y + m[9] * z + m[13];
      position[i * 3 + 2] = m[2] * x + m[6] * y + m[10] * z + m[14];
      const a = nrm[v * 3], b = nrm[v * 3 + 1], c = nrm[v * 3 + 2];
      const nx = n[0] * a + n[3] * b + n[6] * c;
      const ny = n[1] * a + n[4] * b + n[7] * c;
      const nz = n[2] * a + n[5] * b + n[8] * c;
      const len = Math.hypot(nx, ny, nz) || 1;
      normal[i * 3] = nx / len;
      normal[i * 3 + 1] = ny / len;
      normal[i * 3 + 2] = nz / len;
      if (tex) {
        uv[i * 2] = tex[v * 2];
        uv[i * 2 + 1] = tex[v * 2 + 1];
      }
    }
    return { position, normal, uv, count };
  }

  /**
   * Concatenates the baked parts of a merged layer into its buffers. The buffers grow with headroom
   * and are reused, so a hit that changes one roof costs a copy, not a new GPU buffer.
   */
  rebuildMerged(layer) {
    let vertexCount = 0;
    for (const part of layer.parts) if (part.baked) vertexCount += part.baked.count;
    let geometry = layer.mesh.geometry;
    const capacity = geometry.attributes.position ? geometry.attributes.position.count : 0;
    if (vertexCount > capacity) {
      const size = Math.ceil(vertexCount * 1.25);
      geometry.dispose();
      geometry = new THREE.BufferGeometry();
      for (const [name, itemSize] of [['position', 3], ['normal', 3], ['uv', 2]]) {
        const attribute = new THREE.BufferAttribute(new Float32Array(size * itemSize), itemSize);
        attribute.setUsage(THREE.DynamicDrawUsage);
        geometry.setAttribute(name, attribute);
      }
      layer.mesh.geometry = geometry;
    }
    const { position, normal, uv } = geometry.attributes;
    let o = 0;
    for (const { baked } of layer.parts) {
      if (!baked) continue;
      position.array.set(baked.position, o * 3);
      normal.array.set(baked.normal, o * 3);
      uv.array.set(baked.uv, o * 2);
      o += baked.count;
    }
    for (const attribute of [position, normal, uv]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, vertexCount * attribute.itemSize);
      attribute.needsUpdate = true;
    }
    geometry.setDrawRange(0, vertexCount);
    layer.mesh.visible = vertexCount > 0;
    layer.dirty = false;
  }

  getBatch(mesh) {
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    const key = [
      geometryKey(mesh.geometry),
      mats.map(materialKey).join(','),
      mesh.castShadow ? 'c' : '-',
      mesh.receiveShadow ? 'r' : '-',
    ].join('|');
    let batch = this.batches.get(key);
    if (batch) return batch;

    const material = Array.isArray(mesh.material)
      ? mesh.material.map(cloneForBatch)
      : cloneForBatch(mesh.material);
    batch = {
      geometry: mesh.geometry.clone(),
      material,
      castShadow: mesh.castShadow,
      receiveShadow: mesh.receiveShadow,
      renderOrder: mesh.renderOrder,
      mesh: null,
      capacity: 0,
      used: 0,
      entries: [],
      needsUpload: true,
      // Per-tile resources give the batch a unique key; see sync().
      transient: Boolean(mesh.geometry.userData.owned && !mesh.geometry.parameters) ||
        mats.some((m) => m.userData.owned && !m.userData.batchKey),
    };
    this.createInstancedMesh(batch, MIN_CAPACITY);
    this.batches.set(key, batch);
    return batch;
  }

  createInstancedMesh(batch, capacity) {
    const mesh = new THREE.InstancedMesh(batch.geometry, batch.material, capacity);
    mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(
      new Float32Array(capacity * 3).fill(1),
      3
    );
    mesh.instanceColor.setUsage(THREE.DynamicDrawUsage);
    mesh.castShadow = batch.castShadow;
    mesh.receiveShadow = batch.receiveShadow;
    mesh.renderOrder = batch.renderOrder;
    mesh.frustumCulled = false;
    mesh.count = batch.used;

    const old = batch.mesh;
    if (old) {
      mesh.instanceMatrix.array.set(old.instanceMatrix.array.subarray(0, batch.capacity * 16));
      mesh.instanceColor.array.set(old.instanceColor.array.subarray(0, batch.capacity * 3));
      this.root.remove(old);
      old.dispose();
    }
    batch.mesh = mesh;
    batch.capacity = capacity;
    batch.needsUpload = true;
    this.root.add(mesh);
  }

  allocSlot(batch) {
    if (batch.used >= batch.capacity) {
      this.createInstancedMesh(batch, Math.max(MIN_CAPACITY, batch.capacity * 2));
    }
    return batch.used++;
  }
}
