import { TANK_RIDE_HEIGHT } from '../constants.js';
import { getSharedGltfLoader } from '../render/gltf-loader.js';
import { sound } from '../sound.js';
import { EnemyClass, TileType } from '../types.js';
import { warmupObject } from './gpu-warmup.js';

const TANK_WRECK_MODEL_URL = './models/tank_wreck.glb';
const WRECK_CRUSH_MIN_MASS = 90;

/** Returns true if a tank with the given attributes can crush wrecks on contact. */
export function canTankCrushWreck({ mass = 0, hasDozer = false, isBoss = false } = {}) {
  return Boolean(isBoss || hasDozer || mass >= WRECK_CRUSH_MIN_MASS);
}

/** Returns true if a tank with the given attributes can crush shipping containers on contact. */
export function canTankCrushContainer({ mass = 0, hasDozer = false, isBoss = false, canHover = false } = {}) {
  return Boolean(isBoss || (!canHover && (hasDozer || mass >= WRECK_CRUSH_MIN_MASS)));
}
const WRECK_BURN_SEC = 8.0;
const WRECK_BOSS_BURN_SEC = 10.0;
export const WRECK_SLOW_DURATION = 0.45;
export const WRECK_SLOW_MULTIPLIER = 0.55;

const DEFAULT_WRECK_SCALE = 0.26;
const WRECK_VARIANTS = ['Wreck_Light', 'Wreck_Medium', 'Wreck_Heavy', 'Wreck_Hover'];

/** Maps a tank class to one of the 4 wreck archetypes in `tank_wreck.glb`. */
function getWreckVariant(enemyClass = null, isBoss = false) {
  switch (enemyClass) {
    case EnemyClass.SCOUT:
    case EnemyClass.STEALTH:
      return 'Wreck_Light';
    case EnemyClass.HOVER:
    case EnemyClass.BOSS_HYDRA:
      return 'Wreck_Hover';
    case EnemyClass.ARMOR:
    case EnemyClass.SAPPER:
    case EnemyClass.HOWITZER:
    case EnemyClass.BOSS_MAMMOTH:
    case EnemyClass.BOSS_INFERNO:
    case EnemyClass.BOSS_TITAN:
      return 'Wreck_Heavy';
    default:
      return isBoss ? 'Wreck_Heavy' : 'Wreck_Medium';
  }
}

/** Returns the wreck GLB scale matching a tank class's battlefield footprint. */
function getWreckScale(enemyClass = null, isBoss = false) {
  switch (enemyClass) {
    case EnemyClass.SCOUT:
    case EnemyClass.STEALTH:
      return 0.25;
    case EnemyClass.ARMOR:
    case EnemyClass.SAPPER:
    case EnemyClass.HOWITZER:
      return 0.27;
    case EnemyClass.STRIKER:
      return 0.28;
    case EnemyClass.BOSS_HYDRA:
      return 0.35;
    case EnemyClass.BOSS_MAMMOTH:
      return 0.36;
    case EnemyClass.BOSS_INFERNO:
      return 0.38;
    case EnemyClass.BOSS_TITAN:
      return 0.39;
    default:
      return isBoss ? 0.36 : DEFAULT_WRECK_SCALE;
  }
}

/**
 * Manages burnt, torn-apart tank wrecks left on the battlefield:
 * GLB preload & warmup, procedural Software WebGL fallback, cooling smoke/fire FX,
 * mass-based ramming/crushing interactions, and cleanup.
 */
export class WreckController {
  constructor(engine) {
    this.engine = engine;
    this.glbTemplate = null;
    this.variantTemplates = new Map();
    /** Active wrecks: { mesh, x, z, radius, isBoss, burnTimer, burnDuration, fxTimer } */
    this.wrecks = [];
    this.preloadPromise = null;
    this.preloadToken = null;
  }

  /** Preloads `tank_wreck.glb` and warms up its shaders off-screen. */
  preloadGlbModel() {
    if (this.preloadPromise) return this.preloadPromise;
    if (
      typeof window === 'undefined' ||
      typeof document === 'undefined' ||
      this.engine?.isSoftwareGl ||
      this.engine?.isDisposed ||
      !this.engine?.fxGroup
    ) {
      return Promise.resolve();
    }
    const token = {};
    this.preloadToken = token;
    const loader = getSharedGltfLoader(this.engine?.renderer);
    const url = document.baseURI
      ? new URL(TANK_WRECK_MODEL_URL, document.baseURI).href
      : TANK_WRECK_MODEL_URL;

    this.preloadPromise = new Promise((resolve) => {
      loader.load(
        url,
        (gltf) => {
          if (gltf?.scene && token === this.preloadToken) {
            this.glbTemplate = gltf.scene;
            this.variantTemplates.clear();
            gltf.scene.traverse((node) => {
              if (WRECK_VARIANTS.includes(node.name)) {
                this.variantTemplates.set(node.name, node);
              }
            });
          }
          resolve();
        },
        undefined,
        () => resolve()
      );
    })
      .then(() => {
        if (token !== this.preloadToken || !this.glbTemplate) return null;
        const mesh = this.createWreckMesh({ variant: 'Wreck_Medium', scale: DEFAULT_WRECK_SCALE });
        return mesh ? warmupObject(this.engine, mesh) : null;
      })
      .catch(() => {});

    return this.preloadPromise;
  }

  /** Creates a wreck mesh for the given archetype from the shared GLB, or null until loaded. */
  createWreckMesh({ variant = 'Wreck_Medium', scale = DEFAULT_WRECK_SCALE } = {}) {
    const tpl =
      this.variantTemplates.get(variant) ||
      this.variantTemplates.get('Wreck_Medium') ||
      this.glbTemplate;
    if (!this.engine?.fxGroup || !tpl) return null;
    const clone = tpl.clone(true);
    clone.position.set(0, 0, 0);
    clone.traverse((node) => {
      if (!node.isMesh) return;
      node.castShadow = true;
      node.receiveShadow = true;
    });
    clone.scale.setScalar(scale);
    return clone;
  }

  /** Spawns a burnt wreck at a destroyed tank's location (skips KAMIKAZE and WATER). */
  spawnTankWreck({
    x,
    z,
    yaw = 0,
    enemyClass = null,
    isBoss = false,
    scale = null,
    radius = null,
  } = {}) {
    const { engine } = this;
    if (!engine || enemyClass === EnemyClass.KAMIKAZE) return null;

    const cellPos = engine.worldToGrid?.(x, z);
    const cell = cellPos ? engine.grid?.[cellPos.row]?.[cellPos.col] : null;
    if (cell?.type === TileType.DEEP_WATER) return null;

    const variant = getWreckVariant(enemyClass, isBoss);
    const resolvedScale = scale ?? getWreckScale(enemyClass, isBoss);
    const mesh = this.createWreckMesh({ variant, scale: resolvedScale });
    if (!mesh) return null;

    mesh.position.set(x, TANK_RIDE_HEIGHT, z);
    mesh.rotation.y = yaw + (Math.random() - 0.5) * 0.16;
    mesh.rotation.x = (Math.random() - 0.5) * 0.07;
    mesh.rotation.z = (Math.random() - 0.5) * 0.07;
    engine.fxGroup.add(mesh);

    const burnDuration = isBoss ? WRECK_BOSS_BURN_SEC : WRECK_BURN_SEC;
    const record = {
      mesh,
      x,
      z,
      radius: radius ?? (isBoss ? 1.05 : 0.68),
      isBoss: Boolean(isBoss),
      burnTimer: burnDuration,
      burnDuration,
      fxTimer: 0,
    };
    this.wrecks.push(record);
    return record;
  }

  /** Emits fading fire and smoke over freshly destroyed tank wrecks. */
  update(dt) {
    const fx = this.engine?.fx;
    for (let i = 0; i < this.wrecks.length; i++) {
      const w = this.wrecks[i];
      if (w.burnTimer <= 0) continue;
      w.burnTimer = Math.max(0, w.burnTimer - dt);
      w.fxTimer -= dt;
      if (w.fxTimer > 0) continue;

      const left = w.burnDuration > 0 ? Math.max(0, w.burnTimer / w.burnDuration) : 0;
      w.fxTimer = 0.12 + (1 - left) * 0.28;
      const spread = w.isBoss ? 1.15 : 0.72;
      const ox = (Math.random() - 0.5) * spread;
      const oz = (Math.random() - 0.5) * spread;
      fx?.damageSmoke?.(w.x + ox, 0.45, w.z + oz);
      if (Math.random() < left * 0.85) {
        fx?.flameJet?.(w.x + ox * 0.5, 0.28, w.z + oz * 0.5, 0, 0, 0.45);
      }
    }
  }

  /** Returns true if any active wreck overlaps the circle centered at `(x, z)` with `radius`. */
  blocksCircle(x, z, radius) {
    for (let i = 0; i < this.wrecks.length; i++) {
      const w = this.wrecks[i];
      const minDist = radius + w.radius;
      if ((x - w.x) ** 2 + (z - w.z) ** 2 < minDist * minDist) return true;
    }
    return false;
  }

  /**
   * Resolves a tank's interaction with wrecks at `(testX, testZ)`.
   * Heavy/medium tanks and `DOZER_BLADE` carriers crush wrecks on contact;
   * light tanks (`mass < WRECK_CRUSH_MIN_MASS` without dozer) are blocked if moving closer.
   */
  resolveTankInteraction(
    testX,
    testZ,
    radius,
    { mass = 0, hasDozer = false, isBoss = false, curX = null, curZ = null } = {}
  ) {
    let blocked = false;
    let crushed = false;
    let slow = false;
    const canCrush = canTankCrushWreck({ mass, hasDozer, isBoss });

    for (let i = this.wrecks.length - 1; i >= 0; i--) {
      const w = this.wrecks[i];
      const minDist = radius + w.radius;
      const nextDistSq = (testX - w.x) ** 2 + (testZ - w.z) ** 2;
      if (nextDistSq >= minDist * minDist) continue;

      if (canCrush) {
        this.crushWreck(i);
        crushed = true;
        if (!(isBoss || hasDozer)) slow = true;
      } else {
        const curDistSq =
          curX !== null && curZ !== null ? (curX - w.x) ** 2 + (curZ - w.z) ** 2 : Infinity;
        if (nextDistSq < curDistSq) {
          blocked = true;
        }
      }
    }

    return { blocked, crushed, slow };
  }

  removeWreck(w) {
    const index = this.wrecks.indexOf(w);
    if (index < 0) return;
    this.wrecks.splice(index, 1);
    w.mesh?.removeFromParent();
  }

  /** Shatters a wreck into debris/sparks and removes it from the map. */
  crushWreck(index) {
    const w = this.wrecks[index];
    if (!w) return;
    this.removeWreck(w);

    const { engine } = this;
    engine?.fx?.masonryHit?.(w.x, 0.45, w.z, { concrete: false, heavy: w.isBoss });
    engine?.spawnSparks?.(w.x, 0.4, w.z, 0xffaa44, w.isBoss ? 14 : 8);
    sound.playObjectHit?.({ x: w.x, z: w.z });
  }

  /** Removes all active wrecks (called on sector clear/reset). */
  clear() {
    for (const w of this.wrecks) {
      w.mesh?.parent?.remove(w.mesh);
    }
    this.wrecks = [];
  }

  /** Disposes active wrecks and cancels any pending GLB preload. */
  dispose() {
    this.preloadToken = null;
    this.clear();
  }
}
