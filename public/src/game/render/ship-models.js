import * as THREE from 'three';
import { SHIP_CONFIGS } from '../vehicles/ships.js';
import { TILE_SIZE } from '../levels.js';
import { getSharedGltfLoader, resolvePublicUrl } from './gltf-loader.js';

/** One shared geometry per hull or moving part. Instances own only their transforms. */
export class ShipModels {
  constructor(renderer, headless) {
    this.renderer = renderer;
    this.headless = headless;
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

  dispose() {
    this.disposed = true;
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
