import * as THREE from 'three';
import { t } from '../../i18n/index.js';
import { bossApsCanIntercept } from '../../sim/aps.js';
import {
  BULLET_POWER,
  PLAYER_UPGRADES,
  RADAR_RANGE_CELLS,
  UPGRADE,
} from '../constants.js';
import { GRID_SIZE, TILE_SIZE } from '../levels.js';
import { disposeOwned, markOwned } from '../render/dispose.js';
import { getSharedGltfLoader } from '../render/gltf-loader.js';
import { sound } from '../sound.js';
import { GameStatus } from '../types.js';
import { AIRCRAFT_CONFIGS } from '../vehicles/aircraft.js';
import { warmupObject } from './gpu-warmup.js';

const HELI_SHADOW_Y = 0.06;
const HELI_TELEGRAPH_Y = 0.08;
const HELI_CRASH_DESCENT_SPEED = 6.5;
// Lifts the wreck's flat ash / melted-alloy patches just off the ground (below TANK_RIDE_HEIGHT)
const HELI_WRECK_Y = 0.012;
const PROJECT = new THREE.Matrix4();

/** Finds the rotor nodes of a gunship clone (or its shadow) for spinRotors. */
function collectRotors(root) {
  const mainRotors = [];
  const tailRotors = [];
  root.traverse((node) => {
    const name = node.name || '';
    if (name === 'MainRotor' || name.startsWith('MainRotor_') || name.startsWith('Rotor_')) {
      mainRotors.push(node);
    } else if (name === 'TailRotor' || name.startsWith('TailRotor_')) {
      tailRotors.push(node);
    }
  });
  root.userData.mainRotors = mainRotors;
  root.userData.tailRotors = tailRotors;
}

function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/**
 * Manages Enemy Attack Helicopter miniboss raids:
 * raid scheduling, GLB loading & warmup, rotor/tilt animation,
 * hover-and-telegraph rocket/autocannon attacks, 2-charge APS, 2-hit hull damage,
 * crash sequence (with no item drop), and cleanup.
 */
export class HelicopterController {
  constructor(engine) {
    this.engine = engine;
    this.glbTemplate = null;
    this.wreckTemplate = null;
    /** Burnt-out wrecks left at crash sites: { mesh, x, z, burnTimer, fxTimer } */
    this.wrecks = [];
    this.preloadPromise = null;
    this.preloadToken = null;
    this.raidScheduler = null;
  }

  /**
   * Loads the attack helicopter GLB and warms up its shaders off-screen.
   * Resolves cleanly (never rejects) even if the GLB asset is absent.
   */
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
    const cfg = AIRCRAFT_CONFIGS.ATTACK_HELICOPTER;
    const loadScene = (relPath, has, store) => {
      if (has || !relPath) return Promise.resolve();
      const url = document.baseURI ? new URL(relPath, document.baseURI).href : relPath;
      return new Promise((resolve) => {
        loader.load(
          url,
          (gltf) => {
            if (gltf?.scene && token === this.preloadToken) store(gltf.scene);
            resolve();
          },
          undefined,
          () => resolve()
        );
      });
    };
    const load = Promise.all([
      loadScene(cfg.modelUrl, this.glbTemplate, (scene) => (this.glbTemplate = scene)),
      loadScene(cfg.wreckModelUrl, this.wreckTemplate, (scene) => (this.wreckTemplate = scene)),
    ]);

    this.preloadPromise = load
      .then(() => {
        if (token !== this.preloadToken) return null;
        return Promise.all([
          this.glbTemplate ? warmupObject(this.engine, this.createHelicopterMesh()) : null,
          this.wreckTemplate ? warmupObject(this.engine, this.createWreckMesh()) : null,
        ]);
      })
      .catch(() => {});
    return this.preloadPromise;
  }

  /** Burnt-out wreck clone (static, same scale as the gunship); null until the GLB has loaded. */
  createWreckMesh() {
    if (!this.engine?.fxGroup || !this.wreckTemplate) return null;
    // Shares the template's geometry and materials (not owned)
    const clone = this.wreckTemplate.clone(true);
    clone.traverse((node) => {
      if (!node.isMesh) return;
      node.castShadow = true;
      node.receiveShadow = true;
    });
    const scale = AIRCRAFT_CONFIGS.ATTACK_HELICOPTER.scale ?? 1;
    if (scale !== 1) clone.scale.setScalar(scale);
    return clone;
  }

  /** Leaves a burning wreck at the crash site; it stays until the sector is cleared. */
  spawnWreck(x, z, yaw) {
    const mesh = this.createWreckMesh();
    if (!mesh) return;
    mesh.position.set(x, HELI_WRECK_Y, z);
    mesh.rotation.y = yaw;
    this.engine.fxGroup.add(mesh);
    this.wrecks.push({ mesh, x, z, burnTimer: AIRCRAFT_CONFIGS.ATTACK_HELICOPTER.wreckBurnSec ?? 0, fxTimer: 0 });
  }

  /** Fire and smoke over freshly crashed wrecks, fading out after `wreckBurnSec`. */
  updateWrecks(dt) {
    const fx = this.engine.fx;
    for (const wreck of this.wrecks) {
      if (wreck.burnTimer <= 0) continue;
      wreck.burnTimer -= dt;
      wreck.fxTimer -= dt;
      if (wreck.fxTimer > 0) continue;
      // Thin out the fire as the wreck burns down
      const left = wreck.burnTimer / (AIRCRAFT_CONFIGS.ATTACK_HELICOPTER.wreckBurnSec || 1);
      wreck.fxTimer = 0.07 + (1 - left) * 0.2;
      const ox = (Math.random() - 0.5) * 1.6;
      const oz = (Math.random() - 0.5) * 1.6;
      fx?.damageSmoke?.(wreck.x + ox, 0.6, wreck.z + oz);
      if (Math.random() < left) fx?.flameJet?.(wreck.x + ox * 0.6, 0.35, wreck.z + oz * 0.6, 0, 0, 0.6);
    }
  }

  createHelicopterMesh() {
    if (!this.engine?.fxGroup || !this.glbTemplate) {
      if (!this.glbTemplate) this.preloadGlbModel();
      return null;
    }
    // Clones share geometry and materials with the cached template: nothing here is owned
    const clone = this.glbTemplate.clone(true);
    clone.traverse((node) => {
      if (!node.isMesh) return;
      // The planar silhouette shadow (createPlanarShadow) replaces shadow-map casting
      node.castShadow = false;
      node.receiveShadow = true;
    });
    collectRotors(clone);
    const scale = AIRCRAFT_CONFIGS.ATTACK_HELICOPTER.scale ?? 1;
    if (scale !== 1) clone.scale.setScalar(scale);
    return clone;
  }

  /**
   * Flat silhouette of the gunship projected onto the ground along the key light, with its own
   * spinning rotors. Shares the gunship's geometry; one translucent material for every shadow.
   */
  createPlanarShadow(mesh) {
    if (!this.shadowMaterial) {
      // depthWrite + the default LessEqual test would still let coplanar overlaps blend twice;
      // Less rejects every fragment after the first at the same depth, so overlaps stay one tone
      this.shadowMaterial = new THREE.MeshBasicMaterial({
        color: 0x05080f,
        transparent: true,
        opacity: 0.34,
        depthWrite: true,
        depthFunc: THREE.LessDepth,
      });
    }
    const shadow = mesh.clone(true);
    shadow.traverse((node) => {
      if (!node.isMesh) return;
      node.material = this.shadowMaterial;
      node.castShadow = false;
      node.receiveShadow = false;
    });
    collectRotors(shadow);
    shadow.matrixAutoUpdate = false;
    shadow.userData.planar = true;
    return shadow;
  }

  /** Projects the shadow clone onto the ground plane along the key light direction. */
  syncPlanarShadow(heli) {
    const shadow = heli.shadowMesh;
    const light = this.engine.keyLight;
    const lx = light ? light.position.x - light.target.position.x : 36;
    const ly = light ? light.position.y - light.target.position.y : 56;
    const lz = light ? light.position.z - light.target.position.z : 30;
    const sx = lx / ly;
    const sz = lz / ly;
    const h = HELI_SHADOW_Y;
    // p' = p - L * (p.y - h) / L.y  (L = direction toward the light)
    PROJECT.set(1, -sx, 0, sx * h, 0, 0, 0, h, 0, -sz, 1, sz * h, 0, 0, 0, 1);
    heli.mesh.updateMatrix();
    shadow.matrix.multiplyMatrices(PROJECT, heli.mesh.matrix);
    shadow.matrixWorldNeedsUpdate = true;
  }

  spinRotors(mesh, dt) {
    if (!mesh?.userData) return;
    const main = mesh.userData.mainRotors || [];
    const tail = mesh.userData.tailRotors || [];
    for (let i = 0; i < main.length; i++) {
      main[i].rotation.y += dt * 34;
    }
    for (let i = 0; i < tail.length; i++) {
      tail[i].rotation.x += dt * 42;
    }
  }

  createShadowDisc() {
    const geo = new THREE.CircleGeometry(1.5, 24);
    geo.rotateX(-Math.PI / 2);
    const mat = new THREE.MeshBasicMaterial({
      color: 0x05080f,
      transparent: true,
      opacity: 0.36,
      depthWrite: false,
    });
    const mesh = new THREE.Mesh(geo, mat);
    mesh.position.y = HELI_SHADOW_Y;
    markOwned(mesh);
    return mesh;
  }

  createTelegraphZone(radiusWorld) {
    const group = new THREE.Group();
    const fillGeo = new THREE.CircleGeometry(radiusWorld, 28);
    fillGeo.rotateX(-Math.PI / 2);
    const fillMat = new THREE.MeshBasicMaterial({
      color: 0xef4444,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });
    const fill = new THREE.Mesh(fillGeo, fillMat);

    const ringGeo = new THREE.RingGeometry(Math.max(0.2, radiusWorld - 0.18), radiusWorld, 32);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf87171,
      transparent: true,
      opacity: 0.78,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.005;

    group.add(fill, ring);
    group.userData.fillMat = fillMat;
    group.userData.ringMat = ringMat;
    markOwned(group);
    return group;
  }

  clearTelegraph(heli) {
    if (!heli?.telegraphMesh) return;
    this.engine.fxGroup?.remove(heli.telegraphMesh);
    disposeOwned(heli.telegraphMesh);
    heli.telegraphMesh = null;
  }

  disposeHelicopterVisuals(heli) {
    const { engine } = this;
    this.clearTelegraph(heli);
    if (heli.mesh) {
      engine.fxGroup?.remove(heli.mesh);
      disposeOwned(heli.mesh);
      heli.mesh = null;
    }
    if (heli.shadowMesh) {
      engine.fxGroup?.remove(heli.shadowMesh);
      disposeOwned(heli.shadowMesh);
      heli.shadowMesh = null;
    }
    if (heli.soundHandle) {
      sound.stopAircraftLoop?.(heli.soundHandle);
      heli.soundHandle = null;
    }
  }

  configureRaid(raidCfg) {
    if (!raidCfg || raidCfg.enabled === false) {
      this.raidScheduler = null;
      return;
    }
    this.raidScheduler = {
      enabled: true,
      firstDelaySec: Math.max(0, Number(raidCfg.firstDelaySec ?? 25)),
      repeatIntervalSec: Math.max(0, Number(raidCfg.repeatIntervalSec ?? 0)),
      maxRaids: Math.max(1, Number(raidCfg.maxRaids ?? 1)),
      timer: 0,
      spawnedCount: 0,
    };
  }

  /** Picks a standoff point within [preferredMinCells, preferredMaxCells] from the player inside arena bounds. */
  pickStandoffPoint() {
    const { engine } = this;
    const cfg = AIRCRAFT_CONFIGS.ATTACK_HELICOPTER;
    const halfArena = (GRID_SIZE * TILE_SIZE) / 2 - 3.0;
    const minR = cfg.preferredMinCells * TILE_SIZE;
    const maxR = cfg.preferredMaxCells * TILE_SIZE;
    const px = engine.playerX ?? 0;
    const pz = engine.playerZ ?? 0;
    for (let attempt = 0; attempt < 8; attempt++) {
      const angle = Math.random() * Math.PI * 2;
      const dist = minR + Math.random() * (maxR - minR);
      const tx = THREE.MathUtils.clamp(px + Math.cos(angle) * dist, -halfArena, halfArena);
      const tz = THREE.MathUtils.clamp(pz + Math.sin(angle) * dist, -halfArena, halfArena);
      if (Math.hypot(tx - px, tz - pz) >= minR * 0.65) {
        return { x: tx, z: tz };
      }
    }
    return {
      x: THREE.MathUtils.clamp(px + minR, -halfArena, halfArena),
      z: THREE.MathUtils.clamp(pz - minR, -halfArena, halfArena),
    };
  }

  spawnRaid() {
    const { engine } = this;
    if (!engine || engine.status !== GameStatus.PLAYING) return null;
    if (!engine.enemyHelicopters) engine.enemyHelicopters = [];
    const cfg = AIRCRAFT_CONFIGS.ATTACK_HELICOPTER;
    const halfArena = (GRID_SIZE * TILE_SIZE) / 2;
    const edgeMargin = 8;

    // Spawn from north/east/west perimeter outside arena bounds.
    const edge = Math.floor(Math.random() * 3);
    let startX = 0;
    let startZ = -(halfArena + edgeMargin);
    if (edge === 1) {
      startX = halfArena + edgeMargin;
      startZ = (Math.random() - 0.5) * halfArena;
    } else if (edge === 2) {
      startX = -(halfArena + edgeMargin);
      startZ = (Math.random() - 0.5) * halfArena;
    } else {
      startX = (Math.random() - 0.5) * halfArena;
    }

    const mesh = this.createHelicopterMesh();
    // Silhouette shadow when the model is loaded, plain disc as the fallback
    const shadowMesh = mesh ? this.createPlanarShadow(mesh) : this.createShadowDisc();
    if (engine.fxGroup) {
      if (mesh) {
        mesh.position.set(startX, cfg.approachAltitude, startZ);
        engine.fxGroup.add(mesh);
      }
      if (shadowMesh) {
        shadowMesh.position.set(startX, HELI_SHADOW_Y, startZ);
        engine.fxGroup.add(shadowMesh);
      }
    }

    const target = this.pickStandoffPoint();
    const entryYaw = Math.atan2(target.x - startX, target.z - startZ);
    const heli = {
      id: `heli_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      x: startX,
      y: cfg.approachAltitude,
      z: startZ,
      // Enters the arena already at cruise speed, nose along its course
      vx: Math.sin(entryYaw) * cfg.cruiseSpeed,
      vz: Math.cos(entryYaw) * cfg.cruiseSpeed,
      ax: 0,
      az: 0,
      yaw: entryYaw,
      yawRate: 0,
      pitch: 0,
      roll: 0,
      targetX: target.x,
      targetZ: target.z,
      phase: 'approach',
      phaseTimer: 0,
      raidElapsed: 0,
      cyclesCompleted: 0,
      enraged: false,
      apsCharges: cfg.apsCharges,
      apsMaxCharges: cfg.apsCharges,
      apsRearmTimer: 0,
      hullHitsRemaining: cfg.hullHitsToDestroy,
      hullHitsMax: cfg.hullHitsToDestroy,
      telegraphX: engine.playerX ?? 0,
      telegraphZ: engine.playerZ ?? 0,
      telegraphMesh: null,
      burstRemaining: 0,
      burstTimer: 0,
      // First chin-gun burst comes a moment after the gunship is in range
      gunCooldown: 1.0,
      smokeTimer: 0,
      mesh,
      shadowMesh,
      soundHandle: sound.startAircraftLoop?.('helicopter_loop', { x: startX, z: startZ }) || null,
    };

    engine.enemyHelicopters.push(heli);
    sound.playBossAlarm?.({ x: startX, z: startZ });
    engine.setStatusBanner?.(t('ENEMY ATTACK HELICOPTER INBOUND!'), 2.8);
    engine.emitHudUpdate?.();
    return heli;
  }

  /** Returns true when a helicopter is active and within player sight/radar or drone reveal range. */
  isVisibleToPlayer(heli) {
    const { engine } = this;
    if (!heli || heli.hullHitsRemaining <= 0) return false;
    if (heli.phase === 'crashing' || heli.phase === 'depart') return false;
    const radarSpec = PLAYER_UPGRADES[UPGRADE.RADAR][(engine.effectiveUpgrades?.radar || 1) - 1];
    const radarRangeCells = radarSpec?.radarRangeCells ?? RADAR_RANGE_CELLS;
    const dist = Math.hypot(heli.x - (engine.playerX ?? 0), heli.z - (engine.playerZ ?? 0));
    if (dist <= radarRangeCells * TILE_SIZE) return true;
    if (engine.isPointRevealedByReconDrone?.(heli.x, heli.z)) return true;
    return Boolean(engine.isPointRevealedByPlayerBase?.(heli.x, heli.z));
  }

  /** Helicopter onboard APS intercepts incoming player ATGMs (up to 2 charges, no recharge). */
  tryApsIntercept(projectile) {
    const { engine } = this;
    if (!bossApsCanIntercept(projectile)) return false;
    const list = engine.enemyHelicopters || [];
    const cfg = AIRCRAFT_CONFIGS.ATTACK_HELICOPTER;
    const detectRadius = cfg.apsDetectRadiusCells * TILE_SIZE;

    for (const heli of list) {
      if (!heli || heli.hullHitsRemaining <= 0) continue;
      if (heli.phase === 'crashing' || heli.phase === 'depart') continue;
      if ((heli.apsCharges || 0) <= 0 || (heli.apsRearmTimer || 0) > 0) continue;

      const toHeliX = heli.x - projectile.x;
      const toHeliZ = heli.z - projectile.z;
      const dist = Math.hypot(toHeliX, toHeliZ);
      if (dist > detectRadius) continue;
      if (toHeliX * projectile.vx + toHeliZ * projectile.vz <= 0) continue;

      heli.apsCharges -= 1;
      heli.apsRearmTimer = cfg.apsRearmSec;
      sound.playApsIntercept?.({ x: projectile.x, z: projectile.z });
      const len = dist || 1;
      engine.fx?.apsIntercept?.(
        heli.x - (toHeliX / len) * 0.9,
        heli.y,
        heli.z - (toHeliZ / len) * 0.9,
        projectile.x,
        projectile.flightY ?? heli.y,
        projectile.z
      );
      engine.setStatusBanner?.(
        t('ENEMY GUNSHIP: APS INTERCEPTED ATGM ({apsCharges}/{apsMaxCharges})', {
          apsCharges: heli.apsCharges,
          apsMaxCharges: heli.apsMaxCharges,
        }),
        1.6
      );
      engine.emitHudUpdate?.();
      return true;
    }
    return false;
  }

  /** Checks 3D collision between an incoming player ATGM and active enemy helicopters. */
  checkAtgmHit(projectile) {
    const { engine } = this;
    if (!projectile?.fromPlayer || !projectile?.isMissile) return false;
    const list = engine.enemyHelicopters || [];
    const cfg = AIRCRAFT_CONFIGS.ATTACK_HELICOPTER;
    const projY = projectile.flightY ?? 1.5;

    for (const heli of list) {
      if (!heli || heli.hullHitsRemaining <= 0) continue;
      if (heli.phase === 'crashing' || heli.phase === 'depart') continue;
      const dist2d = Math.hypot(heli.x - projectile.x, heli.z - projectile.z);
      if (dist2d > cfg.hitRadiusWorld + (projectile.radius || 0)) continue;
      if (Math.abs(projY - heli.y) > 3.2) continue;

      heli.hullHitsRemaining -= 1;
      this.clearTelegraph(heli);

      if (heli.hullHitsRemaining > 0) {
        heli.enraged = true;
        heli.phase = 'reposition';
        heli.phaseTimer = 0;
        heli.burstRemaining = 0;
        const nextPos = this.pickStandoffPoint();
        heli.targetX = nextPos.x;
        heli.targetZ = nextPos.z;
        engine.fx?.explosion?.(heli.x, heli.y, heli.z, { scale: 1.25 });
        engine.spawnSparks?.(heli.x, heli.y, heli.z, 0xf97316, 12);
        sound.playExplosion?.(1.15, { x: heli.x, z: heli.z });
        engine.setStatusBanner?.(t('ENEMY GUNSHIP DAMAGED — 1 MORE ATGM TO DOWN!'), 2.2);
      } else {
        heli.phase = 'crashing';
        heli.phaseTimer = 0;
        heli.burstRemaining = 0;
        const reward = cfg.rewardCredits;
        if (engine.addBattleCredits) {
          engine.addBattleCredits(reward);
        } else if (engine.playerSave) {
          engine.playerSave.credits = (engine.playerSave.credits || 0) + reward;
          engine.creditsEarnedThisMission = (engine.creditsEarnedThisMission || 0) + reward;
          engine.syncCampaignCredits?.();
          engine.saveRepo?.savePlayerSave?.(engine.playerSave);
        }
        engine.fx?.explosion?.(heli.x, heli.y, heli.z, { scale: 1.5 });
        sound.playExplosion?.(1.3, { x: heli.x, z: heli.z });
        if (!engine.workshopRun) engine.setStatusBanner?.(t('ENEMY GUNSHIP SHOT DOWN! +{credits} CR', { credits: reward }), 2.8);
      }

      engine.emitHudUpdate?.();
      return true;
    }
    return false;
  }

  /** Applies allied air-to-air autocannon fire to an enemy attack helicopter. */
  damageFromAlliedFire(heli, projectile) {
    const { engine } = this;
    if (!heli || heli.hullHitsRemaining <= 0 || heli.phase === 'crashing' || heli.phase === 'depart') {
      return false;
    }
    const cfg = AIRCRAFT_CONFIGS.ATTACK_HELICOPTER;
    heli._alliedChipDamage = (heli._alliedChipDamage || 0) + 0.2;
    engine.spawnSparks?.(projectile.x, projectile.flightY ?? heli.y, projectile.z, 0xfbbf24, 5);
    if (heli._alliedChipDamage < 1.0) return true;

    heli._alliedChipDamage -= 1.0;
    heli.hullHitsRemaining -= 1;
    this.clearTelegraph(heli);
    if (heli.hullHitsRemaining > 0) {
      heli.enraged = true;
      heli.phase = 'reposition';
      heli.phaseTimer = 0;
      heli.burstRemaining = 0;
      const nextPos = this.pickStandoffPoint();
      heli.targetX = nextPos.x;
      heli.targetZ = nextPos.z;
      engine.fx?.explosion?.(heli.x, heli.y, heli.z, { scale: 1.15 });
      sound.playExplosion?.(1.1, { x: heli.x, z: heli.z });
    } else {
      heli.phase = 'crashing';
      heli.phaseTimer = 0;
      heli.burstRemaining = 0;
      const reward = cfg.rewardCredits;
      if (engine.addBattleCredits) {
        engine.addBattleCredits(reward);
      } else if (engine.playerSave) {
        engine.playerSave.credits = (engine.playerSave.credits || 0) + reward;
        engine.creditsEarnedThisMission = (engine.creditsEarnedThisMission || 0) + reward;
        engine.syncCampaignCredits?.();
        engine.saveRepo?.savePlayerSave?.(engine.playerSave);
      }
      engine.fx?.explosion?.(heli.x, heli.y, heli.z, { scale: 1.5 });
      sound.playExplosion?.(1.3, { x: heli.x, z: heli.z });
      if (!engine.workshopRun) {
        engine.setStatusBanner?.(t('ENEMY GUNSHIP SHOT DOWN! +{credits} CR', { credits: reward }), 2.8);
      }
    }
    engine.emitHudUpdate?.();
    return true;
  }

  /** Predicts the player's position using current velocity and estimated projectile flight time. */
  predictPlayerPoint(heli, projectileSpeed, leadFactor = 0.65) {
    const { engine } = this;
    const px = engine.playerX ?? 0;
    const pz = engine.playerZ ?? 0;
    const pvx = engine.playerVx ?? 0;
    const pvz = engine.playerVz ?? 0;
    const dist = Math.hypot(px - heli.x, pz - heli.z);
    const flightTime = Math.min(1.0, dist / Math.max(1, projectileSpeed));
    const halfArena = (GRID_SIZE * TILE_SIZE) / 2 - 1.5;
    return {
      x: THREE.MathUtils.clamp(px + pvx * flightTime * leadFactor, -halfArena, halfArena),
      z: THREE.MathUtils.clamp(pz + pvz * flightTime * leadFactor, -halfArena, halfArena),
    };
  }

  fireRocketSalvo(heli) {
    const { engine } = this;
    const cfg = AIRCRAFT_CONFIGS.ATTACK_HELICOPTER;
    const spreadWorld = cfg.rocketSpreadCells * TILE_SIZE;
    sound.playRocketSalvo?.({ x: heli.x, z: heli.z });

    const ringCount = Math.max(1, cfg.rocketSalvoCount - 1);
    for (let i = 0; i < cfg.rocketSalvoCount; i++) {
      let angle;
      let rad;
      if (i === 0) {
        angle = Math.random() * Math.PI * 2;
        rad = Math.random() * spreadWorld * 0.25;
      } else {
        angle = ((i - 1) / ringCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
        rad = spreadWorld * (0.35 + Math.random() * 0.55);
      }
      const tx = heli.telegraphX + Math.cos(angle) * rad;
      const tz = heli.telegraphZ + Math.sin(angle) * rad;
      const dx = tx - heli.x;
      const dz = tz - heli.z;
      const dist = Math.hypot(dx, dz) || 1;
      engine.spawnProjectile?.(
        heli.x,
        heli.z,
        dx / dist,
        dz / dist,
        false,
        cfg.rocketDamage,
        cfg.rocketPenetration,
        BULLET_POWER.NORMAL,
        cfg.rocketSpeed,
        false,
        'HELI_ROCKET',
        {
          isMissile: true,
          flightY: heli.y - 0.4,
          targetFlightY: 0.25,
          flightDist: dist,
          blastRadius: cfg.rocketBlastCells * TILE_SIZE,
        }
      );
    }
  }

  fireAutocannonRound(heli) {
    const { engine } = this;
    const cfg = AIRCRAFT_CONFIGS.ATTACK_HELICOPTER;
    const aim = this.predictPlayerPoint(heli, cfg.autocannonSpeed, cfg.autocannonLeadFactor ?? 0.75);
    const spread = cfg.autocannonSpreadWorld ?? 0.65;
    const tx = aim.x + (Math.random() - 0.5) * spread;
    const tz = aim.z + (Math.random() - 0.5) * spread;
    const dx = tx - heli.x;
    const dz = tz - heli.z;
    const dist = Math.hypot(dx, dz) || 1;
    sound.playCannon?.(false, { x: heli.x, z: heli.z });
    engine.spawnProjectile?.(
      heli.x,
      heli.z,
      dx / dist,
      dz / dist,
      false,
      cfg.autocannonDamage,
      cfg.autocannonPenetration,
      BULLET_POWER.NORMAL,
      cfg.autocannonSpeed,
      false,
      'HELI_AUTOCANNON',
      {
        flightY: heli.y - 0.35,
        targetFlightY: 0.52,
        flightDist: dist + 2.0,
      }
    );
  }

  /**
   * Inertial steering toward (tx, tz): accelerates at most `accel`, and with `arrive` brakes
   * with `decel` so it comes to a hover on the point. Returns the remaining distance.
   */
  steer(heli, tx, tz, maxSpeed, dt, arrive = true) {
    const cfg = AIRCRAFT_CONFIGS.ATTACK_HELICOPTER;
    const dx = tx - heli.x;
    const dz = tz - heli.z;
    const dist = Math.hypot(dx, dz);
    let speed = maxSpeed;
    if (arrive) speed = Math.min(maxSpeed, Math.sqrt(2 * cfg.decel * Math.max(0, dist - 0.2)));
    const dvx = dist > 1e-3 ? (dx / dist) * speed - heli.vx : -heli.vx;
    const dvz = dist > 1e-3 ? (dz / dist) * speed - heli.vz : -heli.vz;
    const dv = Math.hypot(dvx, dvz);
    const maxDv = (dv > 0 && dvx * heli.vx + dvz * heli.vz < 0 ? cfg.decel : cfg.accel) * dt;
    const k = dv > maxDv ? maxDv / dv : 1;
    heli.ax = (dvx * k) / Math.max(dt, 1e-4);
    heli.az = (dvz * k) / Math.max(dt, 1e-4);
    heli.vx += dvx * k;
    heli.vz += dvz * k;
    heli.x += heli.vx * dt;
    heli.z += heli.vz * dt;
    return dist;
  }

  /** Bleeds off speed and holds position (hovering over the current spot). */
  hold(heli, dt) {
    this.steer(heli, heli.x, heli.z, 0, dt);
  }

  /** Turns the nose toward `targetYaw` with a capped, gradually building yaw rate. */
  turnTo(heli, targetYaw, dt) {
    const cfg = AIRCRAFT_CONFIGS.ATTACK_HELICOPTER;
    const diff = wrapAngle(targetYaw - heli.yaw);
    const wanted = THREE.MathUtils.clamp(diff * cfg.turnGain, -cfg.turnRate, cfg.turnRate);
    const step = cfg.turnAccel * dt;
    heli.yawRate += THREE.MathUtils.clamp(wanted - heli.yawRate, -step, step);
    heli.yaw = wrapAngle(heli.yaw + heli.yawRate * dt);
  }

  /** Heading while flying: along the course when moving, otherwise toward the player. */
  courseOrAimYaw(heli) {
    const { engine } = this;
    if (Math.hypot(heli.vx, heli.vz) > 1.5) return Math.atan2(heli.vx, heli.vz);
    return Math.atan2((engine.playerX ?? 0) - heli.x, (engine.playerZ ?? 0) - heli.z);
  }

  /** Nose-down pitch with forward speed (flare when braking), bank into turns and side-slips. */
  updateAttitude(heli, dt) {
    const cfg = AIRCRAFT_CONFIGS.ATTACK_HELICOPTER;
    const fx = Math.sin(heli.yaw);
    const fz = Math.cos(heli.yaw);
    // Local +X (port) in world space for a yaw about +Y
    const lx = fz;
    const lz = -fx;
    const fwdVel = heli.vx * fx + heli.vz * fz;
    const fwdAcc = heli.ax * fx + heli.az * fz;
    const latVel = heli.vx * lx + heli.vz * lz;
    let pitchT = (fwdVel / cfg.cruiseSpeed) * cfg.maxPitchRad + fwdAcc * 0.025;
    // Port side down (negative roll) when slipping or turning to port (positive yaw rate)
    let rollT = -(latVel / cfg.cruiseSpeed) * cfg.maxBankRad - heli.yawRate * 0.18;
    if (heli.phase === 'crashing') {
      pitchT = 0.35;
      rollT = 0.25;
    }
    pitchT = THREE.MathUtils.clamp(pitchT, -cfg.maxPitchRad * 0.7, cfg.maxPitchRad * 1.2);
    rollT = THREE.MathUtils.clamp(rollT, -cfg.maxBankRad, cfg.maxBankRad);
    const k = Math.min(1, cfg.attitudeResponse * dt);
    heli.pitch += (pitchT - heli.pitch) * k;
    heli.roll += (rollT - heli.roll) * k;
  }

  /**
   * Burning engine deck after an ATGM hit: flames licking out of both engine bays and a thick
   * black smoke column (the particles stay in world space, so the moving gunship trails it).
   * Emitted on top of the fuselage: the isometric camera looks down, so FX at the model's origin
   * (its belly) would be hidden by the airframe. Heavier while crashing.
   */
  emitDamageFx(heli, dt) {
    const fx = this.engine.fx;
    if (!fx) return;
    const scale = AIRCRAFT_CONFIGS.ATTACK_HELICOPTER.scale ?? 1;
    const crashing = heli.phase === 'crashing';
    const fwdX = Math.sin(heli.yaw);
    const fwdZ = Math.cos(heli.yaw);
    // Engine deck in model metres: 1.6 m aft of the mast, 3.0 m above the belly, bays 0.5 m off centre
    const back = 1.6 * scale;
    const up = 3.0 * scale;
    const side = 0.5 * scale;
    const deckX = heli.x - fwdX * back;
    const deckZ = heli.z - fwdZ * back;
    const deckY = heli.y + up;

    heli.smokeTimer += dt;
    const interval = crashing ? 0.025 : 0.045;
    while (heli.smokeTimer >= interval) {
      heli.smokeTimer -= interval;
      const s = Math.random() < 0.5 ? 1 : -1;
      const bx = deckX + fwdZ * side * s;
      const bz = deckZ - fwdX * side * s;
      fx.damageSmoke?.(bx, deckY, bz);
      fx.flameJet?.(bx, deckY - 0.05, bz, 0, 0, crashing ? 0.9 : 0.55);
    }
  }

  /**
   * Chin gun, independent of the rocket cycle: bursts at the player's current position whenever
   * the player is in range, in any combat phase (moving or hovering), with no aiming delay.
   */
  updateAutocannon(heli, dt) {
    const { engine } = this;
    const cfg = AIRCRAFT_CONFIGS.ATTACK_HELICOPTER;
    if (heli.phase === 'crashing' || heli.phase === 'depart') {
      heli.burstRemaining = 0;
      return;
    }
    if (heli.burstRemaining > 0) {
      heli.burstTimer -= dt;
      if (heli.burstTimer <= 0) {
        this.fireAutocannonRound(heli);
        heli.burstRemaining -= 1;
        heli.burstTimer = cfg.autocannonIntervalSec;
      }
      return;
    }
    heli.gunCooldown = Math.max(0, (heli.gunCooldown ?? 0) - dt);
    if (heli.gunCooldown > 0) return;
    const dist = Math.hypot((engine.playerX ?? 0) - heli.x, (engine.playerZ ?? 0) - heli.z);
    if (dist > cfg.autocannonRangeCells * TILE_SIZE) return;
    heli.burstRemaining = cfg.autocannonBursts;
    heli.burstTimer = 0;
    heli.gunCooldown = cfg.autocannonBurstCooldownSec;
  }

  /** Starts the hover-and-telegraph attack, initially tracking the predicted player position. */
  beginTelegraph(heli) {
    const { engine } = this;
    const cfg = AIRCRAFT_CONFIGS.ATTACK_HELICOPTER;
    const aim = this.predictPlayerPoint(heli, cfg.rocketSpeed, cfg.rocketLeadFactor ?? 0.65);
    heli.phase = 'hover_telegraph';
    heli.phaseTimer = cfg.telegraphSec;
    heli.telegraphX = aim.x;
    heli.telegraphZ = aim.z;
    heli.telegraphLocked = false;
    heli.telegraphMesh = this.createTelegraphZone(cfg.rocketSpreadCells * TILE_SIZE);
    if (heli.telegraphMesh?.userData) {
      heli.telegraphMesh.userData.fillMat.color.setHex(0xf59e0b);
      heli.telegraphMesh.userData.ringMat.color.setHex(0xfbbf24);
    }
    if (heli.telegraphMesh && engine.fxGroup) {
      heli.telegraphMesh.position.set(heli.telegraphX, HELI_TELEGRAPH_Y, heli.telegraphZ);
      engine.fxGroup.add(heli.telegraphMesh);
    }
  }

  update(dt, elapsed) {
    const { engine } = this;
    if (!engine || engine.status !== GameStatus.PLAYING) return;

    // Advance raid scheduler.
    if (this.raidScheduler?.enabled && this.raidScheduler.spawnedCount < this.raidScheduler.maxRaids) {
      this.raidScheduler.timer += dt;
      const dueAt =
        this.raidScheduler.spawnedCount === 0
          ? this.raidScheduler.firstDelaySec
          : this.raidScheduler.repeatIntervalSec;
      if (this.raidScheduler.timer >= dueAt) {
        this.raidScheduler.timer = 0;
        this.raidScheduler.spawnedCount += 1;
        this.spawnRaid();
      }
    }

    if (this.wrecks.length) this.updateWrecks(dt);

    const list = engine.enemyHelicopters;
    if (!list?.length) return;
    const cfg = AIRCRAFT_CONFIGS.ATTACK_HELICOPTER;
    const halfArena = (GRID_SIZE * TILE_SIZE) / 2;

    for (let i = list.length - 1; i >= 0; i--) {
      const heli = list[i];
      heli.raidElapsed += dt;
      if (heli.apsRearmTimer > 0) heli.apsRearmTimer = Math.max(0, heli.apsRearmTimer - dt);

      this.spinRotors(heli.mesh, dt);
      this.spinRotors(heli.shadowMesh, dt);
      if (heli.soundHandle) {
        sound.updateAircraftLoop?.(heli.soundHandle, { x: heli.x, z: heli.z });
      }

      if (heli.hullHitsRemaining < heli.hullHitsMax || heli.phase === 'crashing') {
        this.emitDamageFx(heli, dt);
      }

      this.updateAutocannon(heli, dt);

      const bob = (freq, amp) => cfg.hoverAltitude + Math.sin(elapsed * freq) * amp;
      const easeY = (targetY, rate) => {
        const clearH = Math.max(
          engine.getLandmarkHeightAt?.(heli.x, heli.z, 2.2) || 0,
          engine.getLandmarkHeightAt?.(heli.x + heli.vx * 0.9, heli.z + heli.vz * 0.9, 2.0) || 0
        );
        const finalY = clearH > 0 ? Math.max(targetY, clearH + 1.8) : targetY;
        const climbRate = finalY > heli.y && clearH > 0 ? Math.max(rate, 3.8) : rate;
        heli.y = THREE.MathUtils.lerp(heli.y, finalY, Math.min(1, dt * climbRate));
      };

      if (heli.phase === 'approach') {
        const dist = this.steer(heli, heli.targetX, heli.targetZ, cfg.cruiseSpeed, dt);
        easeY(bob(3.2, 0.16), 1.2);
        this.turnTo(heli, this.courseOrAimYaw(heli), dt);
        if (dist <= 1.2 && Math.hypot(heli.vx, heli.vz) < 1.2) this.beginTelegraph(heli);
      } else if (heli.phase === 'reposition') {
        heli.phaseTimer += dt;
        const speed = heli.enraged ? cfg.enragedSpeed : cfg.cruiseSpeed;
        const dist = this.steer(heli, heli.targetX, heli.targetZ, speed, dt);
        easeY(bob(3.2, 0.16), 1.5);
        this.turnTo(heli, this.courseOrAimYaw(heli), dt);
        const settled = dist <= 1.0 && Math.hypot(heli.vx, heli.vz) < 1.2;
        if (settled || heli.phaseTimer >= cfg.repositionSec + 1.5) this.beginTelegraph(heli);
      } else if (heli.phase === 'hover_telegraph') {
        this.hold(heli, dt);
        easeY(bob(4.0, 0.14), 2.0);
        const aimAngle = Math.atan2((engine.playerX ?? 0) - heli.x, (engine.playerZ ?? 0) - heli.z);
        this.turnTo(heli, aimAngle, dt);
        heli.phaseTimer -= dt;

        const lockThreshold = Math.max(0, cfg.telegraphSec - (cfg.telegraphTrackSec ?? 0));
        if (heli.phaseTimer > lockThreshold) {
          const aim = this.predictPlayerPoint(heli, cfg.rocketSpeed, cfg.rocketLeadFactor ?? 0.65);
          const k = Math.min(1, dt * 8);
          heli.telegraphX += (aim.x - heli.telegraphX) * k;
          heli.telegraphZ += (aim.z - heli.telegraphZ) * k;
          heli.telegraphMesh?.position.set(heli.telegraphX, HELI_TELEGRAPH_Y, heli.telegraphZ);
        } else if (!heli.telegraphLocked) {
          heli.telegraphLocked = true;
          if (heli.telegraphMesh?.userData) {
            heli.telegraphMesh.userData.fillMat.color.setHex(0xef4444);
            heli.telegraphMesh.userData.ringMat.color.setHex(0xf87171);
          }
        }

        if (heli.telegraphMesh?.userData) {
          const pulseFreq = heli.telegraphLocked ? 18 : 10;
          const pulse = 0.5 + 0.5 * Math.sin(elapsed * pulseFreq);
          heli.telegraphMesh.userData.fillMat.opacity = (heli.telegraphLocked ? 0.2 : 0.14) + pulse * 0.16;
          heli.telegraphMesh.userData.ringMat.opacity = (heli.telegraphLocked ? 0.6 : 0.45) + pulse * 0.35;
        }

        if (heli.phaseTimer <= 0) {
          this.clearTelegraph(heli);
          this.fireRocketSalvo(heli);
          heli.phase = 'firing';
          heli.phaseTimer = cfg.postSalvoSec;
        }
      } else if (heli.phase === 'firing') {
        // Short hover after the salvo; the chin gun keeps firing on its own cycle
        this.hold(heli, dt);
        easeY(bob(4.0, 0.14), 2.0);
        const aimAngle = Math.atan2((engine.playerX ?? 0) - heli.x, (engine.playerZ ?? 0) - heli.z);
        this.turnTo(heli, aimAngle, dt);
        heli.phaseTimer -= dt;
        if (heli.phaseTimer <= 0) {
          heli.cyclesCompleted += 1;
          if (heli.cyclesCompleted >= cfg.attackCycles || heli.raidElapsed >= cfg.maxRaidSec) {
            heli.phase = 'depart';
            const outAngle = Math.atan2(heli.x, heli.z);
            heli.targetX = Math.sin(outAngle) * (halfArena + 16);
            heli.targetZ = Math.cos(outAngle) * (halfArena + 16);
            engine.setStatusBanner?.(t('ENEMY GUNSHIP DEPARTING'), 2.0);
            engine.emitHudUpdate?.();
          } else {
            heli.phase = 'reposition';
            heli.phaseTimer = 0;
            const nextPos = this.pickStandoffPoint();
            heli.targetX = nextPos.x;
            heli.targetZ = nextPos.z;
          }
        }
      } else if (heli.phase === 'crashing') {
        // Lost tail rotor: the spin builds up, forward speed bleeds off, the fall accelerates
        heli.phaseTimer += dt;
        heli.yawRate = Math.min(5.5, heli.yawRate + 4.0 * dt);
        heli.yaw = wrapAngle(heli.yaw + heli.yawRate * dt);
        const drag = Math.exp(-0.8 * dt);
        heli.vx *= drag;
        heli.vz *= drag;
        heli.ax = 0;
        heli.az = 0;
        heli.x += heli.vx * dt;
        heli.z += heli.vz * dt;
        heli.y -= Math.min(HELI_CRASH_DESCENT_SPEED, 1.5 + heli.phaseTimer * 5.0) * dt;
        const hitLmH = engine.getLandmarkHeightAt?.(heli.x, heli.z, 0.3) || 0;
        if (heli.y <= 0.6 || (hitLmH > 0 && heli.y <= hitLmH)) {
          engine.fx?.explosion?.(heli.x, Math.max(0.7, heli.y), heli.z, { scale: 2.2 });
          sound.playExplosion?.(1.6, { x: heli.x, z: heli.z });
          engine.screenShake = Math.max(engine.screenShake || 0, 0.9);
          engine.detonateExplosionAt?.(
            heli.x,
            heli.z,
            cfg.crashBlastCells * TILE_SIZE,
            cfg.crashBlastDamage,
            false,
            null,
            false,
            30,
            'HELI_CRASH'
          );
          // Wreckage intentionally drops no item crates.
          if (heli.y <= 1.2) this.spawnWreck(heli.x, heli.z, heli.yaw);
          this.disposeHelicopterVisuals(heli);
          list.splice(i, 1);
          engine.emitHudUpdate?.();
          continue;
        }
      } else if (heli.phase === 'depart') {
        const dist = this.steer(heli, heli.targetX, heli.targetZ, cfg.departSpeed, dt, false);
        if (dist <= 1.5 || Math.abs(heli.x) > halfArena + 14 || Math.abs(heli.z) > halfArena + 14) {
          this.disposeHelicopterVisuals(heli);
          list.splice(i, 1);
          engine.emitHudUpdate?.();
          continue;
        }
        easeY(cfg.approachAltitude + 5, 0.8);
        this.turnTo(heli, this.courseOrAimYaw(heli), dt);
      }

      if (heli.phase !== 'crashing') {
        const hitLmH = engine.getLandmarkHeightAt?.(heli.x, heli.z, 0.3) || 0;
        if (hitLmH > 0 && heli.y <= hitLmH) {
          this.clearTelegraph(heli);
          engine.fx?.explosion?.(heli.x, Math.max(0.7, heli.y), heli.z, { scale: 2.0 });
          sound.playExplosion?.(1.5, { x: heli.x, z: heli.z });
          this.disposeHelicopterVisuals(heli);
          list.splice(i, 1);
          engine.emitHudUpdate?.();
          continue;
        }
      }

      this.updateAttitude(heli, dt);
      if (heli.mesh) {
        heli.mesh.position.set(heli.x, heli.y, heli.z);
        heli.mesh.rotation.order = 'YXZ';
        heli.mesh.rotation.set(heli.pitch, heli.yaw, heli.roll);
      }
      if (heli.shadowMesh?.userData.planar && heli.mesh) {
        this.syncPlanarShadow(heli);
      } else if (heli.shadowMesh) {
        heli.shadowMesh.position.set(heli.x, HELI_SHADOW_Y, heli.z);
      }
    }
  }

  clear() {
    const { engine } = this;
    this.raidScheduler = null;
    if (this.preloadToken) this.preloadToken = {};
    this.preloadPromise = null;
    for (const wreck of this.wrecks) {
      engine?.fxGroup?.remove(wreck.mesh);
      disposeOwned(wreck.mesh);
    }
    this.wrecks.length = 0;
    if (!engine?.enemyHelicopters) return;
    for (const heli of engine.enemyHelicopters) {
      this.disposeHelicopterVisuals(heli);
    }
    engine.enemyHelicopters.length = 0;
  }
}
