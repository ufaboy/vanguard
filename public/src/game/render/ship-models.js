import * as THREE from 'three';
import { SHIP_CONFIGS } from '../vehicles/ships.js';
import { TILE_SIZE } from '../levels.js';
import { getSharedGltfLoader, resolvePublicUrl } from './gltf-loader.js';

/** One shared geometry per hull or moving part. Instances own only their transforms. */
export class ShipModels {
  constructor(renderer, headless) {
    this.renderer = renderer;
    this.headless = headless;
    this.clipped = new Map();
    this.damaged = new THREE.MeshStandardMaterial({ color: 0x363331, roughness: 1 });
  }

  load() {
    if (this.headless || this.disposed) return Promise.resolve(null);
    return this.pending ??= getSharedGltfLoader(this.renderer).loadAsync(resolvePublicUrl('models/ships.glb'))
      .then(({ scene }) => {
        this.scene = scene;
        if (this.disposed) {
          this.dispose();
          return null;
        }
        scene.traverse(node => {
          if (!node.isMesh) return;
          node.geometry.userData.shared = true;
          node.castShadow = node.receiveShadow = true;
        });
        return scene;
      })
      .catch(error => {
        this.pending = null;
        console.warn('Ship models unavailable', error);
        return null;
      });
  }

  create(entry, props) {
    const { kind, cargo = [], turretYaw = 0 } = entry;
    const spec = SHIP_CONFIGS[kind];
    const root = new THREE.Group();
    root.name = kind;
    const scale = TILE_SIZE * (entry.lengthCells ?? spec.lengthCells) / spec.metres;
    const mount = new THREE.Group();
    mount.rotation.y = Math.PI / 2; // Blender +X bow points up the map (-Z).
    mount.scale.setScalar(scale);
    mount.position.z = spec.center * scale;
    root.add(mount);
    const populate = scene => {
      if (this.disposed) return;
      const model = scene?.getObjectByName(kind)?.clone();
      if (!model) {
        if (spec.deck) {
          const fallback = new THREE.Group();
          props.apply(fallback, 'CARGO_BARGE');
          fallback.scale.set((entry.widthCells ?? spec.widthCells) * TILE_SIZE / 3.6, 1, scale * spec.metres / 12);
          root.add(fallback);
        }
        return;
      }
      mount.add(model);
      const turret = model.getObjectByName('SalvoYaw');
      if (turret) turret.rotation.y = THREE.MathUtils.degToRad(turretYaw);
    };
    if (this.scene) populate(this.scene);
    else this.load().then(populate);

    if (spec.deck) {
      const deck = new THREE.Group();
      deck.name = 'CargoDeck';
      deck.position.set(0, spec.deck.height * scale, (spec.center - spec.deck.x) * scale);
      root.add(deck);
      for (const { model, x = 0, z = 0, rotation = 0 } of cargo) {
        const item = new THREE.Group();
        if (!props.apply(item, model)) continue;
        item.position.set(x * TILE_SIZE, 0, z * TILE_SIZE);
        item.rotation.y = THREE.MathUtils.degToRad(rotation);
        deck.add(item);
      }
    }
    return root;
  }

  // Low map bridges represent an upper layer. Mask only the portion of the loaded
  // barge below the span. Never edit shared GLB materials or a tank's original material.
  clipBridge(root, span) {
    if (!this.renderer || (!span && !this.clipped.size)) return;
    if (span && !this.clipped.size) {
      this.previousClipping = this.renderer.localClippingEnabled;
      this.renderer.localClippingEnabled = true;
    }
    root.traverse(node => {
      if (!node.isMesh || !node.material) return;
      let saved = this.clipped.get(node);
      if (!span) {
        if (!saved) return;
        node.material = saved.original;
        for (const m of saved.copies) m.dispose();
        this.clipped.delete(node);
        return;
      }
      if (!saved) {
        const original = node.material;
        const planes = [[-1,0],[1,0],[0,-1],[0,1]].map(([x,z]) => new THREE.Plane(new THREE.Vector3(x,0,z)));
        const copies = [original].flat().map(m => {
          const copy = m.clone();
          copy.clippingPlanes = planes;
          copy.clipIntersection = true;
          copy.clipShadows = true;
          return copy;
        });
        node.material = Array.isArray(original) ? copies : copies[0];
        saved = { original, planes, copies };
        this.clipped.set(node,saved);
      }
      const [left,right,top,bottom] = saved.planes;
      left.constant = span.left;
      right.constant = -span.right;
      top.constant = span.top;
      bottom.constant = -span.bottom;
    });
    if (!this.clipped.size) this.renderer.localClippingEnabled = this.previousClipping;
  }

  dispose() {
    this.disposed = true;
    this.damaged.dispose();
    const materials = new Set();
    this.scene?.traverse(node => {
      if (!node.isMesh) return;
      node.geometry.dispose();
      materials.add(node.material);
    });
    for (const material of materials) material.dispose();
    this.scene = this.pending = null;
  }
}
