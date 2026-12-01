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
    const clone = this.wreckTemplate.clone(true);
    clone.traverse((node) => {
      if (!node.isMesh) return;
      node.castShadow = true;
      node.receiveShadow = true;
    });
    const scale = AIRCRAFT_CONFIGS.ATTACK_HELICOPTER.scale ?? 1;
    if (scale !== 1) clone.scale.setScalar(scale);
    markOwned(clone);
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
    const clone = this.glbTemplate.clone(true);
    const mainRotors = [];
    const tailRotors = [];
    clone.traverse((node) => {
      const name = node.name || '';
      if (name === 'MainRotor' || name.startsWith('MainRotor_') || name.startsWith('Rotor_')) {
        mainRotors.push(node);
      } else if (name === 'TailRotor' || name.startsWith('TailRotor_')) {
        tailRotors.push(node);
      }
      if (!node.isMesh) return;
      node.castShadow = true;
      node.receiveShadow = true;
    });
    clone.userData.mainRotors = mainRotors;
    clone.userData.tailRotors = tailRotors;
    const scale = AIRCRAFT_CONFIGS.ATTACK_HELICOPTER.scale ?? 1;
    if (scale !== 1) clone.scale.setScalar(scale);
    markOwned(clone);
    return clone;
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
      sound.stopHelicopterLoop?.(heli.soundHandle);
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
    const shadowMesh = this.createShadowDisc();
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
    const heli = {
      id: `heli_${Date.now()}_${Math.floor(Math.random() * 1000)}`,
      x: startX,
      y: cfg.approachAltitude,
      z: startZ,
      vx: 0,
      vz: 0,
      yaw: Math.atan2(target.x - startX, target.z - startZ),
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
      smokeTimer: 0,
      mesh,
      shadowMesh,
      soundHandle: sound.startHelicopterLoop?.({ x: startX, z: startZ }) || null,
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
    const hqBonuses = engine.getHqBonuses?.();
    const radarSpec = PLAYER_UPGRADES[UPGRADE.RADAR][(engine.effectiveUpgrades?.radar || 1) - 1];
    const radarRangeCells = (radarSpec?.radarRangeCells ?? RADAR_RANGE_CELLS) + (hqBonuses?.radarBonusCells || 0);
    const sightCells = Math.max(engine.playerStats?.sightRadius ?? 14, radarRangeCells);
    const dist = Math.hypot(heli.x - (engine.playerX ?? 0), heli.z - (engine.playerZ ?? 0));
    if (dist <= sightCells * TILE_SIZE) return true;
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
        if (engine.survivalState) {
          engine.survivalState.score = (engine.survivalState.score || 0) + cfg.rewardScore;
        }
        engine.fx?.explosion?.(heli.x, heli.y, heli.z, { scale: 1.5 });
        sound.playExplosion?.(1.3, { x: heli.x, z: heli.z });
        engine.setStatusBanner?.(t('ENEMY GUNSHIP SHOT DOWN! +{credits} CR', { credits: reward }), 2.8);
      }

      engine.emitHudUpdate?.();
      return true;
    }
    return false;
  }

  fireRocketSalvo(heli) {
    const { engine } = this;
    const cfg = AIRCRAFT_CONFIGS.ATTACK_HELICOPTER;
    const spreadWorld = cfg.rocketSpreadCells * TILE_SIZE;
    sound.playRocketSalvo?.({ x: heli.x, z: heli.z });

    for (let i = 0; i < cfg.rocketSalvoCount; i++) {
      const angle = (i / cfg.rocketSalvoCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.5;
      const rad = Math.random() * spreadWorld * 0.85;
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
        BULLET_POWER.STANDARD,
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
    const tx = (engine.playerX ?? heli.telegraphX) + (Math.random() - 0.5) * 0.9;
    const tz = (engine.playerZ ?? heli.telegraphZ) + (Math.random() - 0.5) * 0.9;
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
      BULLET_POWER.STANDARD,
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
      if (heli.soundHandle) {
        sound.updateHelicopterLoop?.(heli.soundHandle, { x: heli.x, z: heli.z });
      }

      if (heli.hullHitsRemaining === 1 && heli.phase !== 'crashing') {
        heli.smokeTimer += dt;
        if (heli.smokeTimer >= 0.08) {
          heli.smokeTimer = 0;
          engine.fx?.shellSmokeTrail?.(heli.x, heli.y, heli.z, true);
        }
      }

      if (heli.phase === 'approach') {
        const dx = heli.targetX - heli.x;
        const dz = heli.targetZ - heli.z;
        const dist = Math.hypot(dx, dz);
        const speed = cfg.cruiseSpeed;
        if (dist <= 1.2) {
          heli.phase = 'hover_telegraph';
          heli.phaseTimer = cfg.telegraphSec;
          heli.telegraphX = engine.playerX ?? 0;
          heli.telegraphZ = engine.playerZ ?? 0;
          heli.telegraphMesh = this.createTelegraphZone(cfg.rocketSpreadCells * TILE_SIZE);
          if (heli.telegraphMesh && engine.fxGroup) {
            heli.telegraphMesh.position.set(heli.telegraphX, HELI_TELEGRAPH_Y, heli.telegraphZ);
            engine.fxGroup.add(heli.telegraphMesh);
          }
        } else {
          const step = Math.min(dist, speed * dt);
          heli.vx = (dx / dist) * speed;
          heli.vz = (dz / dist) * speed;
          heli.x += (dx / dist) * step;
          heli.z += (dz / dist) * step;
          heli.y = THREE.MathUtils.lerp(heli.y, cfg.hoverAltitude, Math.min(1, dt * 2.2));
          heli.yaw = engine.lerpAngle?.(heli.yaw, Math.atan2(dx, dz), 4 * dt) ?? Math.atan2(dx, dz);
        }
      } else if (heli.phase === 'reposition') {
        heli.phaseTimer += dt;
        const dx = heli.targetX - heli.x;
        const dz = heli.targetZ - heli.z;
        const dist = Math.hypot(dx, dz);
        const speed = heli.enraged ? cfg.enragedSpeed : cfg.cruiseSpeed;
        if (dist <= 1.0 || heli.phaseTimer >= cfg.repositionSec + 1.5) {
          heli.vx = 0;
          heli.vz = 0;
          heli.phase = 'hover_telegraph';
          heli.phaseTimer = cfg.telegraphSec;
          heli.telegraphX = engine.playerX ?? 0;
          heli.telegraphZ = engine.playerZ ?? 0;
          heli.telegraphMesh = this.createTelegraphZone(cfg.rocketSpreadCells * TILE_SIZE);
          if (heli.telegraphMesh && engine.fxGroup) {
            heli.telegraphMesh.position.set(heli.telegraphX, HELI_TELEGRAPH_Y, heli.telegraphZ);
            engine.fxGroup.add(heli.telegraphMesh);
          }
        } else {
          const step = Math.min(dist, speed * dt);
          heli.vx = (dx / dist) * speed;
          heli.vz = (dz / dist) * speed;
          heli.x += (dx / dist) * step;
          heli.z += (dz / dist) * step;
          heli.y = cfg.hoverAltitude + Math.sin(elapsed * 3.2) * 0.16;
          heli.yaw = engine.lerpAngle?.(heli.yaw, Math.atan2(dx, dz), 5 * dt) ?? Math.atan2(dx, dz);
        }
      } else if (heli.phase === 'hover_telegraph') {
        heli.vx = 0;
        heli.vz = 0;
        heli.y = cfg.hoverAltitude + Math.sin(elapsed * 4.0) * 0.14;
        const aimAngle = Math.atan2((engine.playerX ?? 0) - heli.x, (engine.playerZ ?? 0) - heli.z);
        heli.yaw = engine.lerpAngle?.(heli.yaw, aimAngle, 6 * dt) ?? aimAngle;
        heli.phaseTimer -= dt;

        if (heli.telegraphMesh?.userData) {
          const pulse = 0.5 + 0.5 * Math.sin(elapsed * 14);
          heli.telegraphMesh.userData.fillMat.opacity = 0.16 + pulse * 0.16;
          heli.telegraphMesh.userData.ringMat.opacity = 0.55 + pulse * 0.35;
        }

        if (heli.phaseTimer <= 0) {
          this.clearTelegraph(heli);
          this.fireRocketSalvo(heli);
          heli.phase = 'firing';
          heli.burstRemaining = cfg.autocannonBursts;
          heli.burstTimer = 0.05;
        }
      } else if (heli.phase === 'firing') {
        heli.y = cfg.hoverAltitude + Math.sin(elapsed * 4.0) * 0.14;
        const aimAngle = Math.atan2((engine.playerX ?? 0) - heli.x, (engine.playerZ ?? 0) - heli.z);
        heli.yaw = engine.lerpAngle?.(heli.yaw, aimAngle, 6 * dt) ?? aimAngle;
        heli.burstTimer -= dt;
        if (heli.burstRemaining > 0 && heli.burstTimer <= 0) {
          this.fireAutocannonRound(heli);
          heli.burstRemaining -= 1;
          heli.burstTimer = cfg.autocannonIntervalSec;
        }
        if (heli.burstRemaining <= 0) {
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
        heli.y -= HELI_CRASH_DESCENT_SPEED * dt;
        heli.yaw += 7.5 * dt;
        heli.x += Math.sin(heli.yaw) * 2.5 * dt;
        heli.z += Math.cos(heli.yaw) * 2.5 * dt;
        if (Math.random() < 0.85) {
          engine.fx?.flameJet?.(heli.x, heli.y, heli.z, 0, 2, 0.3);
          engine.fx?.shellSmokeTrail?.(heli.x, heli.y, heli.z, true);
        }
        if (heli.y <= 0.6) {
          engine.fx?.explosion?.(heli.x, 0.7, heli.z, { scale: 2.2 });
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
          this.spawnWreck(heli.x, heli.z, heli.yaw);
          this.disposeHelicopterVisuals(heli);
          list.splice(i, 1);
          engine.emitHudUpdate?.();
          continue;
        }
      } else if (heli.phase === 'depart') {
        const dx = heli.targetX - heli.x;
        const dz = heli.targetZ - heli.z;
        const dist = Math.hypot(dx, dz);
        if (dist <= 1.5 || Math.abs(heli.x) > halfArena + 14 || Math.abs(heli.z) > halfArena + 14) {
          this.disposeHelicopterVisuals(heli);
          list.splice(i, 1);
          engine.emitHudUpdate?.();
          continue;
        }
        const step = Math.min(dist, cfg.departSpeed * dt);
        heli.vx = (dx / dist) * cfg.departSpeed;
        heli.vz = (dz / dist) * cfg.departSpeed;
        heli.x += (dx / dist) * step;
        heli.z += (dz / dist) * step;
        heli.y = THREE.MathUtils.lerp(heli.y, cfg.approachAltitude + 5, Math.min(1, dt * 1.8));
        heli.yaw = engine.lerpAngle?.(heli.yaw, Math.atan2(dx, dz), 4 * dt) ?? Math.atan2(dx, dz);
      }

      if (heli.mesh) {
        heli.mesh.position.set(heli.x, heli.y, heli.z);
        heli.mesh.rotation.order = 'YXZ';
        heli.mesh.rotation.y = heli.yaw;
        const horizSpeed = Math.hypot(heli.vx || 0, heli.vz || 0);
        heli.mesh.rotation.x = heli.phase === 'crashing' ? 0.35 : Math.min(0.22, horizSpeed * 0.012);
      }
      if (heli.shadowMesh) {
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
