import * as THREE from 'three';
import { getSharedGltfLoader, resolvePublicUrl } from './gltf-loader.js';
import { disposeOwned } from './dispose.js';

const GARAGE_STAGE_URL = './models/garage_stage.glb';
let pendingStageModel = null;

/**
 * Starts fetching and decoding garage_stage.glb ahead of the first garage visit (the battlefield
 * calls it once a mission is running). The next GarageStage takes the decoded scene.
 */
export function preloadGarageStageModel(renderer) {
  if (!pendingStageModel) {
    pendingStageModel = getSharedGltfLoader(renderer).loadAsync(resolvePublicUrl(GARAGE_STAGE_URL));
    // Failures are reported by the GarageStage that consumes the promise
    pendingStageModel.catch(() => {});
  }
  return pendingStageModel;
}

/** Hands the preloaded (or a fresh) load to one GarageStage; it then owns the scene. */
function takeGarageStageModel(renderer) {
  const promise = preloadGarageStageModel(renderer);
  pendingStageModel = null;
  return promise;
}

// A separate workshop scene keeps inspection and refitting out of battlefield state.
export class GarageStage {
  constructor(factory, environment, lowQuality = false) {
    this.factory = factory;
    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#151d21');
    this.scene.environment = environment;
    this.camera = new THREE.PerspectiveCamera(38, 1, 0.1, 70);
    this.angle = 0.67;
    this.targetAngle = this.angle;
    this.disposed = false;
    this.resources = new Set();
    this.rearBackdrop = new THREE.Group();
    this.scene.add(this.rearBackdrop);

    this.scene.add(new THREE.HemisphereLight('#d6e7e9', '#6c6251', 0.7));
    const key = new THREE.DirectionalLight('#fff1d2', 2.2);
    key.position.set(2, 6, 4);
    key.castShadow = !lowQuality;
    key.shadow.mapSize.set(1024, 1024);
    Object.assign(key.shadow.camera, { left: -6, right: 6, top: 6, bottom: -6, near: 0.1, far: 20 });
    key.shadow.bias = -0.001;
    this.scene.add(key);
    const fill = new THREE.DirectionalLight('#a3cad8', 1.0);
    fill.position.set(-4, 3, -3);
    this.scene.add(fill);

    this.rig = factory.createPlayerTank();
    // Presentation scale only; the battlefield rig and collision footprint stay unchanged.
    this.rig.root.scale.setScalar(1.3);
    this.rig.root.position.set(0, 0.035, 0);
    this.scene.add(this.rig.root);

    this.loadStageModel();
  }

  loadStageModel() {
    takeGarageStageModel(this.factory?.renderer).then(
      (gltf) => {
        if (this.disposed) {
          this.disposeGltfScene(gltf.scene);
          return;
        }
        const root = gltf.scene;
        const mainGroup = root.getObjectByName('Garage_Main');
        const rearGroup = root.getObjectByName('Garage_Rear');

        root.traverse((node) => {
          if (!node.isMesh) return;
          node.castShadow = true;
          node.receiveShadow = true;
          if (node.geometry) this.resources.add(node.geometry);
          const mats = Array.isArray(node.material) ? node.material : [node.material];
          for (const mat of mats) {
            if (!mat) continue;
            this.resources.add(mat);
            for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap']) {
              if (mat[key]) this.resources.add(mat[key]);
            }
          }
        });

        if (rearGroup) this.rearBackdrop.add(rearGroup);
        if (mainGroup) this.scene.add(mainGroup);
        else if (!rearGroup) this.scene.add(root);
      },
      (err) => {
        console.warn('[garage] Failed to load garage_stage.glb:', err);
      }
    );
  }

  disposeGltfScene(root) {
    root?.traverse((node) => {
      if (!node.isMesh) return;
      node.geometry?.dispose?.();
      const mats = Array.isArray(node.material) ? node.material : [node.material];
      for (const mat of mats) {
        if (!mat) continue;
        for (const key of ['map', 'normalMap', 'roughnessMap', 'metalnessMap', 'emissiveMap']) {
          mat[key]?.dispose?.();
        }
        mat.dispose?.();
      }
    });
  }

  setView(view) {
    this.targetAngle = ({ front: 0.67, side: 1.48, rear: 2.8 })[view] ?? 0.67;
  }

  getComponentStageCoords(track, rect) {
    if (!rect || rect.width < 1 || rect.height < 1) return null;
    const anchors = {
      cannon: [0, 1.02, 1.35],
      armor: [0.48, 0.86, 0.55],
      engine: [0, 0.74, -0.95],
      frame: [-0.55, 0.52, 0.25],
      chassis: [0.78, 0.26, 0.35],
      radar: [0, 0.78, -0.35],
    };
    const pt = anchors[track] || anchors.cannon;
    const vec = (this._projVec ||= new THREE.Vector3()).set(pt[0], pt[1], pt[2]);
    vec.project(this.camera);
    const x = (vec.x * 0.5 + 0.5) * rect.width;
    const y = (-vec.y * 0.5 + 0.5) * rect.height;
    return {
      x: Math.max(16, Math.min(rect.width - 16, x)),
      y: Math.max(16, Math.min(rect.height - 16, y)),
    };
  }

  update(dt, upgrades, missileAmmo, apsAmmo, elapsed, modules = {}) {
    this.angle = THREE.MathUtils.damp(this.angle, this.targetAngle, 5, dt);
    this.factory.updatePlayerTankVisuals(this.rig, upgrades, false, missileAmmo, apsAmmo, 0, elapsed, modules);
    this.rig.hull.rotation.y = 0;
    this.rig.turret.rotation.y = 0;
  }

  render(renderer, rect) {
    if (!rect || rect.width < 1 || rect.height < 1) return;
    this.camera.aspect = rect.width / rect.height;
    this.camera.updateProjectionMatrix();
    const radius = this.camera.aspect < 1 ? 7.2 : 5.7;
    this.camera.position.set(Math.sin(this.angle) * radius, 3.4, Math.cos(this.angle) * radius);
    // Cut away the rear assembly before the orbit enters the workshop furniture.
    this.rearBackdrop.visible = this.camera.position.z > -3;
    this.camera.lookAt(0, 0.35, -0.25);
    const size = renderer.getSize((this._sizeVec ||= new THREE.Vector2()));
    renderer.setViewport(rect.left, size.y - rect.bottom, rect.width, rect.height);
    renderer.setScissor(rect.left, size.y - rect.bottom, rect.width, rect.height);
    renderer.setScissorTest(true);
    renderer.render(this.scene, this.camera);
    renderer.setScissorTest(false);
    renderer.setViewport(0, 0, size.x, size.y);
  }

  dispose() {
    this.disposed = true;
    this.factory.pendingPlayerRigs = this.factory.pendingPlayerRigs.filter((rig) => rig !== this.rig);
    disposeOwned(this.rig.root);
    this.scene.traverse((node) => {
      if (node.isLight) node.dispose?.();
    });
    for (const resource of this.resources) resource.dispose();
    this.resources.clear();
    this.scene.clear();
  }
}
