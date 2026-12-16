import * as THREE from 'three';
import { t } from '../../i18n/index.js';
import { apsInterceptCost } from '../../sim/aps.js';
import { determineHitAspect } from '../../sim/ballistics.js';
import {
  getAirStrikeRequiredRank,
  getRankProgress,
  isAirStrikeVariantUnlocked,
} from '../../sim/medals.js';
import { JAMMER_ECM, isPointWithinJammerRadius } from '../../sim/jammer.js';
import { isLocalDevHost } from '../campaign.js';
import { AIR_ORDNANCE, CANNONS } from '../components/ordnance.js';
import {
  AIR_SUPPORT,
  ARTILLERY,
  BULLET_POWER,
  DURABILITY,
  INFERNO,
  LAND_MINE,
  TANK_HIT_RADIUS,
  computeAirDropCost,
  computeEffectiveDamage,
} from '../constants.js';
import { GRID_SIZE, TILE_SIZE } from '../levels.js';
import { disposeOwned, markMaterialOwned, markOwned } from '../render/dispose.js';
import { getSharedGltfLoader } from '../render/gltf-loader.js';
import { warmupObject } from './gpu-warmup.js';
import { sound } from '../sound.js';
import { GameStatus, TileType } from '../types.js';
import { AIRCRAFT_CONFIGS } from '../vehicles/aircraft.js';
import { DRONE_CONFIGS } from '../vehicles/drones.js';
import { TRAIN_FACTIONS } from '../vehicles/trains.js';
import { gap, localPoint } from './ship-movement.js';

const STRIKE_VARIANTS = Object.freeze({
  STRIKE_BOMBS: AIR_SUPPORT.STRIKE_BOMBS,
  STRIKE_MINES: AIR_SUPPORT.MINES,
  STRIKE_HELI: AIR_SUPPORT.STRIKE_HELI,
  STRIKE_THERMO: AIR_SUPPORT.STRIKE_THERMO,
  STRIKE_AC130: AIR_SUPPORT.STRIKE_AC130,
});

const STRIKE_MISSION_KINDS = new Set(['BOMBER_FLYBY', 'AIR_ORDNANCE', 'AIR_MINE', 'ALLIED_HELI', 'AC130']);

/** Normalizes an angle in radians to [-PI, PI]. */
function wrapAngle(rad) {
  return Math.atan2(Math.sin(rad), Math.cos(rad));
}

/** Returns true when an airborne mission belongs to one of the STRIKE_VARIANTS. */
export function isActiveAirStrikeMission(mission) {
  if (!mission || !STRIKE_MISSION_KINDS.has(mission.kind)) return false;
  if (mission.kind === 'BOMBER_FLYBY' && mission.isAirDrop) return false;
  return true;
}

/**
 * Generates checkerboard-pattern offsets inside [-half, half]^2 while
 * guaranteeing nearest diagonal neighbors stay at least `minSafeDist` apart.
 */
function computeAirMineOffsets(count, half, minSafeDist) {
  if (count <= 1) return [{ dx: 0, dz: 0 }];
  let n = 2;
  while (Math.ceil((n * n) / 2) < count) n++;
  const minStep = minSafeDist / Math.SQRT2;
  const bound = Math.max(half * 0.94, ((n - 1) * minStep) / 2);
  const step = (2 * bound) / (n - 1);
  const parity = Math.floor((n * n) / 2) >= count && Math.random() < 0.5 ? 1 : 0;
  const slots = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      if ((r + c) % 2 !== parity) continue;
      const dx = (c - (n - 1) / 2) * step;
      const dz = (r - (n - 1) / 2) * step;
      slots.push({ dx, dz, distSq: dx * dx + dz * dz, tie: Math.random() });
    }
  }
  slots.sort((a, b) => (Math.abs(a.distSq - b.distSq) > 1e-4 ? a.distSq - b.distSq : a.tie - b.tie));
  return slots.slice(0, count).map(({ dx, dz }) => ({ dx, dz }));
}

const EMPTY_MINE_SURFACES = new Set([
  TileType.EMPTY,
  TileType.ROAD,
  TileType.SAND,
  TileType.ASH,
  TileType.GRASS,
  TileType.ICE,
  TileType.STONE,
  TileType.RUBBLE,
  TileType.CRATER,
  TileType.SNOW,
  TileType.GRAVEL,
  TileType.PAVERS,
]);

const AC130_DESTRUCTIBLE_TILES = new Set([
  TileType.BOXES,
  TileType.BARREL,
  TileType.BRICK,
  TileType.CONCRETE,
  TileType.HOUSE_1,
  TileType.HOUSE_2,
]);

const AIR_GLB_URLS = Object.freeze({
  bomber: AIRCRAFT_CONFIGS.STRATEGIC_BOMBER.modelUrl,
  ac130: AIRCRAFT_CONFIGS.AC130_SPOOKY.modelUrl,
  helicopter: AIRCRAFT_CONFIGS.ALLIED_HELICOPTER.modelUrl,
  repairDrone: DRONE_CONFIGS.REPAIR_DRONE.modelUrl,
});

/** Longest the preload waits for the model factory's air drop crate GLB (ms). */
const AIR_DROP_MODEL_WAIT_MS = 15000;
const AIR_DROP_MODEL_POLL_MS = 100;

/**
 * Manages tactical Air Support calls (Air Strike, Air Repair, Air Mines, Air Drop),
 * paused map-targeting UI state, and active airborne entities.
 */
export class AirSupportController {
  constructor(engine) {
    this.engine = engine;
    this.glbCache = new Map();
    /** Shared Promise of the running / finished preload (see preloadGlbModels). */
    this.preloadPromise = null;
    /** Identifies the current preload so a dispose() mid-load drops its late results. */
    this.preloadToken = null;
    /** Off-scene ordnance meshes whose materials keep the warmed shader programs alive. */
    this.warmupGroup = null;
  }

  /**
   * Loads the aircraft / drone GLBs and the air drop crate, then compiles their shaders
   * and uploads their textures off-screen (with bombs, missiles and target rings), so the
   * first air support call does not stall the fight. Returns a Promise that resolves
   * (never rejects) once everything is warm; repeated calls share the same Promise.
   */
  preloadGlbModels() {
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
    const loads = Object.entries(AIR_GLB_URLS).map(([key, relPath]) => {
      if (this.glbCache.has(key)) return Promise.resolve();
      const url = document.baseURI ? new URL(relPath, document.baseURI).href : relPath;
      return new Promise((resolve) => {
        loader.load(
          url,
          (gltf) => {
            if (gltf?.scene && token === this.preloadToken) {
              this.glbCache.set(key, gltf.scene);
            }
            resolve();
          },
          undefined,
          () => resolve()
        );
      });
    });
    loads.push(this.waitForAirDropModel());
    this.preloadPromise = Promise.all(loads)
      .then(() => this.warmupVisuals(token))
      .catch(() => {});
    return this.preloadPromise;
  }

  /** Starts the model factory's air drop crate GLB load and resolves once it is parsed (or gives up). */
  waitForAirDropModel() {
    const factory = this.engine?.modelFactory;
    if (!factory?.loadAirDropGlbModel) return Promise.resolve();
    factory.loadAirDropGlbModel();
    return new Promise((resolve) => {
      const startedAt = Date.now();
      const poll = () => {
        if (
          factory.glbAirDropParts ||
          this.engine?.isDisposed ||
          Date.now() - startedAt >= AIR_DROP_MODEL_WAIT_MS
        ) {
          resolve();
          return;
        }
        setTimeout(poll, AIR_DROP_MODEL_POLL_MS);
      };
      poll();
    });
  }

  /** Compiles and uploads every air support visual off-screen; keeps the meshes for their programs. */
  warmupVisuals(token) {
    const { engine } = this;
    if (token !== this.preloadToken || engine.isDisposed) return Promise.resolve();
    const group = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(0.8, 1, 28),
      new THREE.MeshBasicMaterial({ color: 0xef4444, side: THREE.DoubleSide, transparent: true, opacity: 0.85 })
    );
    markOwned(ring);
    const factory = engine.modelFactory;
    const airDropRig = factory?.glbAirDropParts ? factory.createAirDropRig?.() : null;
    for (const mesh of [
      this.createBomberMesh(),
      this.createAc130Mesh(),
      this.createAlliedHelicopterMesh(),
      this.createRepairDroneMesh(),
      this.createBombMesh(),
      this.createThermobaricMissileMesh(),
      ring,
      airDropRig?.root,
    ]) {
      if (mesh) group.add(mesh);
    }
    if (this.warmupGroup) disposeOwned(this.warmupGroup);
    this.warmupGroup = group;
    return warmupObject(engine, group);
  }

  cloneGlbRig(key) {
    const template = this.glbCache.get(key);
    if (!template) {
      this.preloadGlbModels();
      return null;
    }
    const clone = template.clone(true);
    const rotors = [];
    const propellers = [];
    clone.traverse((node) => {
      if (node.name?.startsWith('Rotor_')) rotors.push(node);
      if (node.name?.startsWith('Propeller_')) propellers.push(node);
      if (!node.isMesh) return;
      node.castShadow = true;
      node.receiveShadow = true;
    });
    if (rotors.length) clone.userData.rotors = rotors;
    if (propellers.length) clone.userData.propellers = propellers;
    return clone;
  }

  getTargetingConfig(type, strikeVariant = 'STRIKE_BOMBS') {
    if (type === 'STRIKE') {
      return STRIKE_VARIANTS[strikeVariant] || AIR_SUPPORT.STRIKE_BOMBS;
    }
    if (type === 'MINES') return AIR_SUPPORT.MINES;
    if (type === 'AIRDROP') return AIR_SUPPORT.AIRDROP;
    return null;
  }

  getTargetingRadiusWorld(type, strikeVariant) {
    const hq = this.engine.getHqBonuses?.();
    if (type === 'STRIKE') {
      if (strikeVariant === 'STRIKE_BOMBS' && hq) return hq.bombRadiusCells * TILE_SIZE;
      if (strikeVariant === 'STRIKE_MINES' && hq) return hq.mineZoneHalfCells * TILE_SIZE;
      if (strikeVariant === 'STRIKE_HELI' && hq) return hq.heliRadiusCells * TILE_SIZE;
      if (strikeVariant === 'STRIKE_THERMO' && hq) return hq.thermoRadiusCells * TILE_SIZE;
      if (strikeVariant === 'STRIKE_AC130' && hq) return hq.ac130RadiusCells * TILE_SIZE;
      const cfg = this.getTargetingConfig('STRIKE', strikeVariant);
      return (cfg.radiusCells || 2) * TILE_SIZE;
    }
    if (type === 'MINES') return (hq ? hq.mineZoneHalfCells : AIR_SUPPORT.MINES.zoneHalfCells) * TILE_SIZE;
    return 1.3 * TILE_SIZE;
  }

  canAfford(cost) {
    const available = this.engine.getAvailableCredits
      ? this.engine.getAvailableCredits()
      : (this.engine.playerSave?.credits ?? 0);
    return available >= cost;
  }

  spendCredits(cost) {
    const { engine } = this;
    if (engine.spendBattleCredits) {
      const ok = engine.spendBattleCredits(cost);
      if (ok) engine.emitHudUpdate?.();
      return ok;
    }
    if (!engine.playerSave || (engine.playerSave.credits ?? 0) < cost) return false;
    engine.playerSave.credits -= cost;
    engine.saveRepo?.savePlayerSave?.(engine.playerSave);
    return true;
  }

  /** Returns an off-map launch coordinate on the player's base side. */
  getAlliedSideLaunchPos(targetX) {
    const { engine } = this;
    const halfSpan = (GRID_SIZE * TILE_SIZE) / 2;
    const baseCell = engine.baseCell || { row: GRID_SIZE - 1, col: Math.floor(GRID_SIZE / 2) };
    const baseWorld = engine.gridToWorld
      ? engine.gridToWorld(baseCell.row, baseCell.col)
      : { x: 0, z: halfSpan - TILE_SIZE };
    const edgeZ = baseCell.row < GRID_SIZE / 2 ? -halfSpan - 12 : halfSpan + 12;
    const startX = THREE.MathUtils.clamp((baseWorld.x + targetX) * 0.5, -halfSpan, halfSpan);
    return { x: startX, z: edgeZ };
  }

  hasActiveStrike() {
    return (this.engine.airSupportMissions || []).some(isActiveAirStrikeMission);
  }

  hasActiveRepairDrone() {
    return (this.engine.airSupportMissions || []).some((m) => m.kind === 'REPAIR_DRONE');
  }

  /** Returns the live Allied HQ world center `{ x, z }`, or `null` if no live HQ exists. */
  getLivePlayerHqPos() {
    const { engine } = this;
    if (engine.baseAlive === false) return null;
    if (engine.grid?.length && engine.getBaseLayout) {
      const cells = engine.getBaseLayout()?.cells || [];
      const hasBaseTile = cells.some(({ row, col }) => engine.grid[row]?.[col]?.type === TileType.BASE);
      if (!hasBaseTile) return null;
    }
    const center = engine.sectorLoader?.getCommandBaseCenter?.();
    if (!center || !Number.isFinite(center.x) || !Number.isFinite(center.z)) return null;
    return { x: center.x, z: center.z };
  }

  getAirDropCost() {
    const hq = this.engine.getHqBonuses?.();
    const shells = hq?.airdropShells ?? AIR_SUPPORT.AIRDROP.shells;
    return computeAirDropCost(shells);
  }

  getPlayerRankId() {
    if (this.engine.playerRankOverride) return this.engine.playerRankOverride;
    const save = this.engine.campaignSaveRepo?.loadPlayerSave?.();
    return getRankProgress(save).currentRank.id;
  }

  isStrikeVariantUnlocked(variant) {
    return isAirStrikeVariantUnlocked(
      variant,
      this.getPlayerRankId(),
      this.engine.profileMode || 'campaign'
    );
  }

  startTargeting(type, strikeVariant = 'STRIKE_BOMBS') {
    const { engine } = this;
    if (engine.status !== GameStatus.PLAYING && !engine.airSupportTargeting) return false;
    if (engine.playerHp <= DURABILITY.ZERO_HP || engine.isGarageOpen || engine.isAdPaused) {
      return false;
    }

    const cfg = this.getTargetingConfig(type, strikeVariant);
    if (!cfg) return false;

    if (type === 'STRIKE' && !this.isStrikeVariantUnlocked(strikeVariant)) {
      const reqRank = getAirStrikeRequiredRank(strikeVariant);
      engine.setStatusBanner(t('REQUIRES RANK: {rank}', { rank: t(reqRank.title) }), 2.0);
      return false;
    }

    if (type === 'STRIKE' || type === 'MINES') {
      if (this.hasActiveStrike()) {
        engine.setStatusBanner(t('AIR STRIKE ALREADY IN PROGRESS'), 2.0);
        return false;
      }
      if ((engine.airStrikeCooldown || 0) > 0) {
        engine.setStatusBanner(
          t('AIR STRIKE ON COOLDOWN ({sec}s)', { sec: Math.ceil(engine.airStrikeCooldown) }),
          2.0
        );
        return false;
      }
    } else if (type === 'AIRDROP') {
      if (engine.workshopRun) return false;
      const dropCost = this.getAirDropCost();
      if (!this.canAfford(dropCost)) {
        engine.setStatusBanner(t('INSUFFICIENT CREDITS (${cost})', { cost: dropCost }), 2.0);
        return false;
      }
    }

    if (!engine.airSupportTargeting) {
      engine.airSupportPrePauseStatus = engine.status;
      engine.status = GameStatus.PAUSED;
      engine.keys = {};
      engine.isMouseDown = false;
      engine.airCamTarget = {
        x: engine.camCurrentLook?.x ?? engine.playerX,
        z: engine.camCurrentLook?.z ?? engine.playerZ,
      };
      engine.syncAudioPauseState?.();
    }

    engine.airSupportTargeting = {
      type,
      strikeVariant: type === 'STRIKE' ? (STRIKE_VARIANTS[strikeVariant] ? strikeVariant : 'STRIKE_BOMBS') : 'STRIKE_BOMBS',
    };
    this.createOrUpdateReticle(engine.aimWorld?.x ?? engine.playerX, engine.aimWorld?.z ?? engine.playerZ);
    engine.emitHudUpdate?.();
    return true;
  }

  setStrikeVariant(variant) {
    const { engine } = this;
    if (!engine.airSupportTargeting || engine.airSupportTargeting.type !== 'STRIKE') return false;
    if (!STRIKE_VARIANTS[variant]) return false;
    if (!this.isStrikeVariantUnlocked(variant)) {
      const reqRank = getAirStrikeRequiredRank(variant);
      engine.setStatusBanner(t('REQUIRES RANK: {rank}', { rank: t(reqRank.title) }), 2.0);
      return false;
    }
    engine.airSupportTargeting.strikeVariant = variant;
    if (variant === 'STRIKE_HELI') {
      return this.confirmTargeting(engine.playerX ?? 0, engine.playerZ ?? 0);
    }
    this.createOrUpdateReticle(engine.aimWorld?.x ?? engine.playerX, engine.aimWorld?.z ?? engine.playerZ);
    engine.emitHudUpdate?.();
    return true;
  }

  cancelTargeting() {
    const { engine } = this;
    if (!engine.airSupportTargeting) return false;
    engine.airSupportTargeting = null;
    engine.airCamTarget = null;
    this.removeReticle();
    if (engine.airSupportPrePauseStatus === GameStatus.PLAYING && engine.status === GameStatus.PAUSED) {
      engine.status = GameStatus.PLAYING;
      engine.syncAudioPauseState?.();
    }
    engine.airSupportPrePauseStatus = null;
    engine.emitHudUpdate?.();
    return true;
  }

  confirmTargeting(x, z) {
    const { engine } = this;
    const targeting = engine.airSupportTargeting;
    if (!targeting) return false;
    const cfg = this.getTargetingConfig(targeting.type, targeting.strikeVariant);
    if (!cfg) return false;

    if (targeting.type === 'STRIKE' && !this.isStrikeVariantUnlocked(targeting.strikeVariant)) {
      const reqRank = getAirStrikeRequiredRank(targeting.strikeVariant);
      engine.setStatusBanner(t('REQUIRES RANK: {rank}', { rank: t(reqRank.title) }), 2.0);
      return false;
    }

    if (targeting.type === 'STRIKE' || targeting.type === 'MINES') {
      if (this.hasActiveStrike()) {
        engine.setStatusBanner(t('AIR STRIKE ALREADY IN PROGRESS'), 2.0);
        return false;
      }
      if ((engine.airStrikeCooldown || 0) > 0) {
        engine.setStatusBanner(
          t('AIR STRIKE ON COOLDOWN ({sec}s)', { sec: Math.ceil(engine.airStrikeCooldown) }),
          2.0
        );
        return false;
      }
    } else if (targeting.type === 'AIRDROP') {
      const dropCost = this.getAirDropCost();
      if (!this.canAfford(dropCost)) {
        engine.setStatusBanner(t('INSUFFICIENT CREDITS (${cost})', { cost: dropCost }), 2.0);
        return false;
      }
      this.spendCredits(dropCost);
    }
    const { type, strikeVariant } = targeting;
    engine.airSupportTargeting = null;
    engine.airCamTarget = null;
    this.removeReticle();
    if (engine.airSupportPrePauseStatus === GameStatus.PLAYING && engine.status === GameStatus.PAUSED) {
      engine.status = GameStatus.PLAYING;
      engine.syncAudioPauseState?.();
    }
    engine.airSupportPrePauseStatus = null;

    if (type === 'STRIKE') {
      if (strikeVariant === 'STRIKE_MINES') {
        this.launchAirMines(x, z);
      } else {
        this.launchAirStrike(strikeVariant, x, z);
      }
    } else if (type === 'MINES') {
      this.launchAirMines(x, z);
    } else if (type === 'AIRDROP') {
      this.launchAirDropAt(x, z);
    }
    engine.emitHudUpdate?.();
    return true;
  }

  createOrUpdateReticle(x, z) {
    const { engine } = this;
    const targeting = engine.airSupportTargeting;
    if (!targeting || !engine.fxGroup) return;
    this.removeReticle();

    const radius = this.getTargetingRadiusWorld(targeting.type, targeting.strikeVariant);
    const color =
      targeting.type === 'STRIKE'
        ? targeting.strikeVariant === 'STRIKE_THERMO'
          ? 0xf97316
          : targeting.strikeVariant === 'STRIKE_AC130'
          ? 0x38bdf8
          : targeting.strikeVariant === 'STRIKE_HELI'
          ? 0x10b981
          : targeting.strikeVariant === 'STRIKE_MINES'
          ? 0xf59e0b
          : 0xef4444
        : targeting.type === 'MINES'
        ? 0xf59e0b
        : 0x10b981;

    const group = new THREE.Group();
    if (targeting.type === 'MINES' || (targeting.type === 'STRIKE' && targeting.strikeVariant === 'STRIKE_MINES')) {
      const outer = radius * Math.SQRT2;
      const boxGeo = new THREE.RingGeometry(outer - 0.16, outer, 4);
      boxGeo.rotateX(-Math.PI / 2);
      boxGeo.rotateY(Math.PI / 4);
      const fillGeo = new THREE.CircleGeometry(outer, 4);
      fillGeo.rotateX(-Math.PI / 2);
      fillGeo.rotateY(Math.PI / 4);
      group.add(
        new THREE.Mesh(
          boxGeo,
          new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
        ),
        new THREE.Mesh(
          fillGeo,
          new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.18 })
        )
      );
    } else {
      const ringGeo = new THREE.RingGeometry(Math.max(0.2, radius - 0.16), radius, 36);
      ringGeo.rotateX(-Math.PI / 2);
      const fillGeo = new THREE.CircleGeometry(radius, 36);
      fillGeo.rotateX(-Math.PI / 2);
      group.add(
        new THREE.Mesh(
          ringGeo,
          new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.9 })
        ),
        new THREE.Mesh(
          fillGeo,
          new THREE.MeshBasicMaterial({ color, side: THREE.DoubleSide, transparent: true, opacity: 0.18 })
        )
      );
    }

    group.position.set(x, 0.1, z);
    markOwned(group);
    engine.fxGroup.add(group);
    this._reticleGroup = group;
  }

  updateReticlePosition(x, z) {
    if (this._reticleGroup) {
      this._reticleGroup.position.set(x, 0.1, z);
    }
  }

  removeReticle() {
    if (this._reticleGroup) {
      this.engine.fxGroup?.remove?.(this._reticleGroup);
      disposeOwned(this._reticleGroup);
      this._reticleGroup = null;
    }
  }

  /** Spawns an invulnerable repair drone that restores all damaged subsystems/components and +HP. */
  callAirRepair() {
    const { engine } = this;
    if (engine.status !== GameStatus.PLAYING) return false;
    if (engine.playerHp <= DURABILITY.ZERO_HP || engine.isGarageOpen || engine.isAdPaused) {
      return false;
    }
    if (this.hasActiveRepairDrone()) {
      engine.setStatusBanner(t('REPAIR DRONE ALREADY ACTIVE'), 2.0);
      return false;
    }
    const hqPos = this.getLivePlayerHqPos();
    if (!hqPos) {
      engine.setStatusBanner(t('NO ALLIED HQ — REPAIR DRONE UNAVAILABLE'), 2.4);
      return false;
    }
    if ((engine.airRepairCooldown || 0) > 0) {
      engine.setStatusBanner(
        t('REPAIR DRONE ON COOLDOWN ({sec}s)', { sec: Math.ceil(engine.airRepairCooldown) }),
        2.0
      );
      return false;
    }

    const hasDamagedComponent = Object.values(engine.componentDamage || {}).some(Boolean);
    const hasDamagedSubsystem = Object.values(engine.subsystems || {}).some(
      (s) => s && s.hp < s.maxHp
    );
    const hasDamagedPanel = Object.values(engine.playerArmorPanels || {}).some(
      (p) => p && (p.destroyed || p.integrity < (p.maxIntegrity || 100))
    );
    if (
      engine.playerHp >= engine.playerMaxHp &&
      !hasDamagedComponent &&
      !hasDamagedSubsystem &&
      !hasDamagedPanel
    ) {
      engine.setStatusBanner(t('HULL & MODULES AT 100%'), 2.0);
      return false;
    }

    const cfg = AIR_SUPPORT.REPAIR;
    const droneCfg = DRONE_CONFIGS.REPAIR_DRONE;
    const hq = engine.getHqBonuses?.();
    const healAmount = hq?.repairHealAmount ?? droneCfg.healAmount;
    const durationSec = hq?.repairDurationSec ?? droneCfg.durationSec;

    const charges = engine.repairKitState?.charges ?? 0;
    if (charges > 0) {
      engine.repairKitState.charges = charges - 1;
      engine.playerController?.persistRepairKitCharges?.();
    } else {
      if (!this.canAfford(cfg.cost)) {
        engine.setStatusBanner(t('INSUFFICIENT CREDITS (${cost})', { cost: cfg.cost }), 2.0);
        return false;
      }
      this.spendCredits(cfg.cost);
    }

    const hqDrone = (engine.airSupportMissions || []).find((m) => m?.kind === 'HQ_REPAIR_DRONE');
    if (hqDrone) {
      const alreadyOnStation = hqDrone.phase === 'servicing';
      hqDrone.kind = 'REPAIR_DRONE';
      hqDrone.phase = alreadyOnStation ? 'repairing' : 'approach';
      hqDrone.timer = 0;
      hqDrone.duration = durationSec;
      hqDrone.totalHeal = healAmount;
      hqDrone.healRemaining = healAmount;
      hqDrone.subsystemsRepaired = false;
      hqDrone.sparkAcc = 0;
      if (alreadyOnStation && engine.playerHp > DURABILITY.ZERO_HP) {
        this.repairPlayerSubsystems();
        hqDrone.subsystemsRepaired = true;
      }
      engine.setStatusBanner(t('REPAIR DRONE DISPATCHED — INBOUND TO YOUR POSITION'), 2.8);
      engine.emitHudUpdate?.();
      return true;
    }

    const takeoffY = droneCfg.takeoffAltitude ?? 2.2;
    const droneRig = this.createRepairDroneMesh();
    if (droneRig && engine.fxGroup) {
      droneRig.position.set(hqPos.x, takeoffY, hqPos.z);
      engine.fxGroup.add(droneRig);
    }

    engine.airSupportMissions ||= [];
    engine.airSupportMissions.push({
      kind: 'REPAIR_DRONE',
      x: hqPos.x,
      y: takeoffY,
      z: hqPos.z,
      exitX: hqPos.x,
      exitZ: hqPos.z,
      fromHq: true,
      phase: 'approach',
      timer: 0,
      duration: durationSec,
      totalHeal: healAmount,
      healRemaining: healAmount,
      subsystemsRepaired: false,
      sparkAcc: 0,
      mesh: droneRig,
    });
    engine.setStatusBanner(t('REPAIR DRONE DISPATCHED — INBOUND TO YOUR POSITION'), 2.8);
    engine.emitHudUpdate?.();
    return true;
  }

  isPointRevealedByAirSupport(x, z) {
    const missions = this.engine.airSupportMissions;
    if (!missions || missions.length === 0) return false;
    for (const m of missions) {
      if (m.kind === 'BOMBER_FLYBY') {
        const r = (AIRCRAFT_CONFIGS.STRATEGIC_BOMBER.reconRadiusCells ?? 0) * TILE_SIZE;
        if (r > 0 && Math.hypot(x - m.x, z - m.z) <= r) {
          return true;
        }
      } else if (m.kind === 'AC130') {
        const r = (AIRCRAFT_CONFIGS.AC130_SPOOKY.reconRadiusCells ?? 0) * TILE_SIZE;
        const ax = m.gunshipX ?? m.x;
        const az = m.gunshipZ ?? m.z;
        if (r > 0 && Math.hypot(x - ax, z - az) <= r) {
          return true;
        }
      }
    }
    return false;
  }

  /** Spawns a STRATEGIC_BOMBER flyby from `launch` across `(targetX, targetZ)` and returns its flight kinematics. */
  spawnStrategicBomberFlyby(launch, targetX, targetZ, flightSec, options = {}) {
    const { engine } = this;
    const bomberCfg = AIRCRAFT_CONFIGS.STRATEGIC_BOMBER;
    const halfSpan = (GRID_SIZE * TILE_SIZE) / 2;
    const dx = targetX - launch.x;
    const dz = targetZ - launch.z;
    const len = Math.hypot(dx, dz) || 1;
    const dirX = dx / len;
    const dirZ = dz / len;
    const bomberSpeed = bomberCfg.speed;
    const altitude = bomberCfg.altitude;
    const leadDist = bomberSpeed * flightSec * bomberCfg.leadFactor;

    // High-altitude bomber spawns off-map on the allied side and flies across the arena
    const bomberStartX = launch.x - dirX * 10;
    const bomberStartZ = launch.z - dirZ * 10;
    const distToTarget = Math.hypot(targetX - bomberStartX, targetZ - bomberStartZ);
    const flybySec = Math.max(
      bomberCfg.flybySec,
      (distToTarget + halfSpan + 28) / bomberSpeed
    );
    const bomberMesh = this.createBomberMesh();
    if (bomberMesh && engine.fxGroup) {
      bomberMesh.position.set(bomberStartX, altitude, bomberStartZ);
      bomberMesh.rotation.y = Math.atan2(dirX, dirZ);
      engine.fxGroup.add(bomberMesh);
    }
    engine.airSupportMissions.push({
      kind: 'BOMBER_FLYBY',
      isAirDrop: Boolean(options.isAirDrop),
      x: bomberStartX,
      y: altitude,
      z: bomberStartZ,
      targetX,
      targetZ,
      vx: dirX * bomberSpeed,
      vz: dirZ * bomberSpeed,
      life: flybySec,
      mesh: bomberMesh,
      flybySound: sound.playJetFlyby({ startX: bomberStartX, startZ: bomberStartZ, dirX, dirZ, speed: bomberSpeed }),
    });

    return { dirX, dirZ, bomberSpeed, altitude, leadDist, bomberStartX, bomberStartZ };
  }

  /** Computes the release point and delay for ordnance dropped from a flying bomber onto `(dropX, dropZ)`. */
  computeBomberRelease(flyby, dropX, dropZ) {
    const releaseX = dropX - flyby.dirX * flyby.leadDist;
    const releaseZ = dropZ - flyby.dirZ * flyby.leadDist;
    const distToRelease =
      (releaseX - flyby.bomberStartX) * flyby.dirX +
      (releaseZ - flyby.bomberStartZ) * flyby.dirZ;
    const releaseDelay = Math.max(0.05, distToRelease / flyby.bomberSpeed);
    return { releaseX, releaseZ, releaseDelay };
  }

  launchAirStrike(variant, targetX, targetZ) {
    const { engine } = this;
    engine.airSupportMissions ||= [];
    const launch = this.getAlliedSideLaunchPos(targetX);
    const hq = engine.getHqBonuses?.();
    const airStrikeId = `air_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

    if (variant === 'STRIKE_BOMBS') {
      const cfg = AIR_SUPPORT.STRIKE_BOMBS;
      const bombCount = hq?.bombCount ?? cfg.bombCount;
      const radiusCells = hq?.bombRadiusCells ?? cfg.radiusCells;
      const damage = hq?.bombDamage ?? cfg.damage;
      const flyby = this.spawnStrategicBomberFlyby(launch, targetX, targetZ, cfg.flightSec);

      let lastBomb = null;
      for (let i = 0; i < bombCount; i++) {
        const dropOffset = (i - (bombCount - 1) * 0.5) * cfg.scatterCells * TILE_SIZE * 0.85;
        const lateral = (Math.random() - 0.5) * cfg.scatterCells * TILE_SIZE * 0.7;
        const bx = targetX + flyby.dirX * dropOffset - flyby.dirZ * lateral;
        const bz = targetZ + flyby.dirZ * dropOffset + flyby.dirX * lateral;
        // Bomb releases from the bomber as it passes over the release point ahead of the target
        const { releaseX, releaseZ, releaseDelay } = this.computeBomberRelease(flyby, bx, bz);
        const bombMission = {
          kind: 'AIR_ORDNANCE',
          ordnanceType: 'BOMB',
          airStrikeId,
          startX: releaseX,
          startY: flyby.altitude - 0.5,
          startZ: releaseZ,
          targetX: bx,
          targetZ: bz,
          radius: radiusCells * TILE_SIZE,
          damage,
          penetration: cfg.penetration,
          delay: releaseDelay,
          timer: cfg.flightSec,
          maxTimer: cfg.flightSec,
          spawned: false,
          mesh: null,
          ringMesh: null,
        };
        engine.airSupportMissions.push(bombMission);
        if (!lastBomb || releaseDelay >= lastBomb.delay) lastBomb = bombMission;
      }
      if (lastBomb) lastBomb.isPipTracked = true;
      engine.setStatusBanner(t('AIR STRIKE INBOUND — {n}× BOMBS ON TARGET', { n: bombCount }), 2.8);
    } else if (variant === 'STRIKE_THERMO') {
      const cfg = AIR_SUPPORT.STRIKE_THERMO;
      const thermoCfg = AIR_ORDNANCE.THERMOBARIC_MISSILE;
      const radiusCells = hq?.thermoRadiusCells ?? cfg.radiusCells;
      const damage = hq?.thermoDamage ?? cfg.damage;
      const penetration = hq?.thermoPenetration ?? thermoCfg.penetration;
      engine.airSupportMissions.push({
        kind: 'AIR_ORDNANCE',
        ordnanceType: 'THERMO',
        airStrikeId,
        startX: launch.x,
        startY: thermoCfg.launchAltitude,
        startZ: launch.z,
        targetX,
        targetZ,
        radius: radiusCells * TILE_SIZE,
        damage,
        penetration,
        delay: 0,
        timer: cfg.flightSec,
        maxTimer: cfg.flightSec,
        spawned: false,
        mesh: null,
        ringMesh: null,
      });
      engine.setStatusBanner(t('THERMOBARIC MISSILE LAUNCHED — STAND CLEAR'), 2.8);
    } else if (variant === 'STRIKE_HELI') {
      this.launchAlliedHelicopter(targetX, targetZ, airStrikeId, launch);
    } else if (variant === 'STRIKE_AC130') {
      const cfg = AIR_SUPPORT.STRIKE_AC130;
      const acCfg = AIRCRAFT_CONFIGS.AC130_SPOOKY;
      const radiusCells = hq?.ac130RadiusCells ?? cfg.radiusCells;
      const durationSec = hq?.ac130DurationSec ?? acCfg.durationSec;
      const fireIntervalSec = hq?.ac130FireIntervalSec ?? acCfg.fireIntervalSec;
      const zoneMesh = this.createAc130ZoneRing(targetX, targetZ, radiusCells * TILE_SIZE);
      const orbitRadius = (GRID_SIZE * TILE_SIZE) * acCfg.orbitRadiusRatio;
      const orbitHeight = acCfg.orbitHeight;
      let startX = launch.x;
      let startZ = launch.z + (launch.z >= 0 ? 10 : -10);
      const rx = startX - targetX;
      const rz = startZ - targetZ;
      let distFromTarget = Math.hypot(rx, rz);
      const minDist = orbitRadius * 1.35;
      if (distFromTarget < minDist) {
        const nx = distFromTarget > 1e-3 ? rx / distFromTarget : 0;
        const nz = distFromTarget > 1e-3 ? rz / distFromTarget : (launch.z >= 0 ? 1 : -1);
        startX = targetX + nx * minDist;
        startZ = targetZ + nz * minDist;
        distFromTarget = minDist;
      }
      const alpha = Math.atan2(startZ - targetZ, startX - targetX);
      const entryAngle = alpha + Math.acos(THREE.MathUtils.clamp(orbitRadius / distFromTarget, -1, 1));
      const entryX = targetX + Math.cos(entryAngle) * orbitRadius;
      const entryZ = targetZ + Math.sin(entryAngle) * orbitRadius;
      const heading = Math.atan2(entryX - startX, entryZ - startZ);
      const aimDx = targetX - startX;
      const aimDz = targetZ - startZ;
      const aimHorizDist = Math.hypot(aimDx, aimDz) || 1e-4;
      const aimYaw = Math.atan2(aimDx, aimDz);
      const aimPitch = Math.atan2(0.6 - orbitHeight, aimHorizDist);
      const gunshipMesh = this.createAc130Mesh();
      if (gunshipMesh && engine.fxGroup) {
        gunshipMesh.position.set(startX, orbitHeight, startZ);
        gunshipMesh.rotation.order = 'YXZ';
        gunshipMesh.rotation.y = heading;
        gunshipMesh.rotation.z = 0;
        engine.fxGroup.add(gunshipMesh);
      }
      engine.airSupportMissions.push({
        kind: 'AC130',
        airStrikeId,
        engineSound: sound.startAircraftLoop('turboprop_loop', { x: startX, z: startZ }, 0.6),
        phase: 'approach',
        x: targetX,
        z: targetZ,
        gunshipX: startX,
        gunshipZ: startZ,
        exitX: startX,
        exitZ: startZ,
        entryX,
        entryZ,
        heading,
        yawRate: 0,
        bankAngle: 0,
        speed: acCfg.approachSpeed,
        departHeading: heading,
        departElapsed: 0,
        radius: radiusCells * TILE_SIZE,
        orbitRadius,
        orbitHeight,
        duration: durationSec,
        elapsed: 0,
        fireTimer: 0.25,
        fireInterval: fireIntervalSec,
        orbitAngle: entryAngle,
        aimYaw,
        aimPitch,
        aimX: targetX,
        aimZ: targetZ,
        lockedTarget: null,
        zoneMesh,
        mesh: gunshipMesh,
      });
      engine.setStatusBanner(t('AC-130 SPOOKY ON STATION — {sec}s FIRE SUPPORT', { sec: durationSec }), 3.0);
    }
  }

  launchAlliedHelicopter(targetX, targetZ, airStrikeId, launch) {
    const { engine } = this;
    const cfg = AIR_SUPPORT.STRIKE_HELI;
    const heliCfg = AIRCRAFT_CONFIGS.ALLIED_HELICOPTER;
    const hq = engine.getHqBonuses?.();
    const radiusCells = hq?.heliRadiusCells ?? cfg.radiusCells;
    const durationSec = hq?.heliDurationSec ?? cfg.durationSec;
    const rocketSalvoCount = hq?.heliRocketSalvoCount ?? cfg.rocketSalvoCount;
    const apsCharges = hq?.heliApsCharges ?? cfg.apsCharges;
    const radius = radiusCells * TILE_SIZE;
    const zoneMesh = this.createAc130ZoneRing(targetX, targetZ, radius, 0x10b981);
    const startX = launch.x;
    const startZ = launch.z;
    const startY = heliCfg.approachAltitude;
    const yaw = Math.atan2(targetX - startX, targetZ - startZ);
    const mesh = this.createAlliedHelicopterMesh();
    if (mesh && engine.fxGroup) {
      mesh.position.set(startX, startY, startZ);
      mesh.rotation.order = 'YXZ';
      mesh.rotation.y = yaw;
      engine.fxGroup.add(mesh);
    }
    engine.airSupportMissions.push({
      kind: 'ALLIED_HELI',
      airStrikeId,
      engineSound: sound.startAircraftLoop('helicopter_loop', { x: startX, z: startZ }, 0.6),
      phase: 'approach',
      x: startX,
      y: startY,
      z: startZ,
      vx: 0,
      vz: 0,
      yaw,
      yawRate: 0,
      pitch: 0,
      bank: 0,
      targetX,
      targetZ,
      patrolAngle: Math.atan2(startZ - targetZ, startX - targetX),
      radius,
      duration: durationSec,
      elapsed: 0,
      departElapsed: 0,
      hp: heliCfg.hullHitsToDestroy ?? 2,
      maxHp: heliCfg.hullHitsToDestroy ?? 2,
      apsCharges,
      maxApsCharges: apsCharges,
      apsRearmTimer: 0,
      ecmJammed: false,
      autocannonCooldown: 0.4,
      autocannonBurstRemaining: 0,
      autocannonBurstTimer: 0,
      rocketCooldown: 1.6,
      rocketSalvoCount,
      rocketPending: 0,
      rocketStaggerTimer: 0,
      rocketTarget: null,
      currentTarget: null,
      crashPitch: 0,
      crashTimer: 0,
      smokeTimer: 0,
      zoneMesh,
      mesh,
    });
    engine.setStatusBanner(t('ALLIED GUNSHIP ON STATION — {sec}s SUPPORT', { sec: durationSec }), 3.0);
  }

  launchAirMines(targetX, targetZ) {
    const { engine } = this;
    const cfg = AIR_SUPPORT.MINES;
    const hq = engine.getHqBonuses?.();
    const launch = this.getAlliedSideLaunchPos(targetX);
    const half = (hq?.mineZoneHalfCells ?? cfg.zoneHalfCells) * TILE_SIZE;
    engine.airSupportMissions ||= [];
    const flyby = this.spawnStrategicBomberFlyby(launch, targetX, targetZ, cfg.flightSec);

    // Distribute mines across the 2D zone so every pair stays outside chain-detonation range
    const count = Math.max(1, hq?.mineCount ?? cfg.mineCount ?? 7);
    const blastRadius = LAND_MINE.BLAST_RADIUS_CELLS * TILE_SIZE;
    const minSafeDist = Math.max(blastRadius * 1.05, blastRadius * LAND_MINE.CHAIN_RADIUS_RATIO + 0.9);
    const airStrikeId = `air_mines_${engine.nextEnemyId++}`;
    const offsets = computeAirMineOffsets(count, half, minSafeDist);
    let lastMine = null;
    for (const { dx, dz } of offsets) {
      const mx = targetX + dx;
      const mz = targetZ + dz;
      const { releaseX, releaseZ, releaseDelay } = this.computeBomberRelease(flyby, mx, mz);
      const mineMission = {
        kind: 'AIR_MINE',
        airStrikeId,
        zoneX: targetX,
        zoneZ: targetZ,
        zoneRadius: half,
        startX: releaseX,
        startY: flyby.altitude - 0.5,
        startZ: releaseZ,
        targetX: mx,
        targetZ: mz,
        delay: releaseDelay,
        timer: cfg.flightSec,
        maxTimer: cfg.flightSec,
        mesh: null,
      };
      engine.airSupportMissions.push(mineMission);
      if (!lastMine || releaseDelay >= lastMine.delay) lastMine = mineMission;
    }
    if (lastMine) lastMine.isPipTracked = true;
    engine.setStatusBanner(t('AIR MINES DEPLOYED — CARPET MINEFIELD INBOUND'), 2.8);
  }

  launchAirDropAt(targetX, targetZ) {
    const { engine } = this;
    const cfg = AIR_SUPPORT.AIRDROP;
    const ctrl = engine.powerupsController;
    let dropPos = { x: targetX, z: targetZ };
    let gridPos = engine.worldToGrid ? engine.worldToGrid(targetX, targetZ) : null;
    const cell =
      gridPos && gridPos.row >= 0 && gridPos.row < GRID_SIZE && gridPos.col >= 0 && gridPos.col < GRID_SIZE
        ? engine.grid?.[gridPos.row]?.[gridPos.col]
        : null;
    if (ctrl && (!cell || !ctrl.isAirDropLandingCell(cell) || !ctrl.isAirDropPosFree(targetX, targetZ))) {
      const shifted = ctrl.findNearestFreeAirDropPos?.(targetX, targetZ);
      if (shifted) {
        dropPos = shifted;
        gridPos = engine.worldToGrid ? engine.worldToGrid(shifted.x, shifted.z) : gridPos;
      }
    }
    const hq = engine.getHqBonuses?.();
    const launch = this.getAlliedSideLaunchPos(dropPos.x);
    engine.airSupportMissions ||= [];
    const flyby = this.spawnStrategicBomberFlyby(launch, dropPos.x, dropPos.z, 0.25, { isAirDrop: true });
    const { releaseDelay } = this.computeBomberRelease(flyby, dropPos.x, dropPos.z);
    engine.airSupportMissions.push({
      kind: 'BOMBER_AIRDROP',
      delay: releaseDelay,
      dropPos,
      gridPos,
      altitude: flyby.altitude,
      shells: hq?.airdropShells ?? cfg.shells,
      aps: 0,
      missiles: 0,
      repairKits: engine.modeRules?.airDropRepairKits ?? cfg.repairKits ?? 0,
      smoke: cfg.smoke ?? 1,
    });
  }

  update(dt, elapsed) {
    const { engine } = this;
    if (!this.hasActiveStrike() && (engine.airStrikeCooldown || 0) > 0) {
      engine.airStrikeCooldown = Math.max(0, engine.airStrikeCooldown - dt);
    }
    if (!this.hasActiveRepairDrone() && (engine.airRepairCooldown || 0) > 0) {
      engine.airRepairCooldown = Math.max(0, engine.airRepairCooldown - dt);
    }

    const missions = engine.airSupportMissions;
    if (!missions || missions.length === 0) return;

    const wasStrikeActive = this.hasActiveStrike();

    for (let i = missions.length - 1; i >= 0; i--) {
      const m = missions[i];
      if (m.kind === 'REPAIR_DRONE') {
        if (this.updateRepairDrone(m, dt, elapsed)) {
          this.disposeMissionVisuals(m);
          missions.splice(i, 1);
        }
      } else if (m.kind === 'HQ_REPAIR_DRONE') {
        if (this.updateHqRepairDrone(m, dt, elapsed)) {
          this.disposeMissionVisuals(m);
          missions.splice(i, 1);
        }
      } else if (m.kind === 'AIR_ORDNANCE') {
        if (this.updateAirOrdnance(m, dt, elapsed)) {
          this.disposeMissionVisuals(m);
          missions.splice(i, 1);
        }
      } else if (m.kind === 'AC130') {
        sound.updateAircraftLoop(m.engineSound, { x: m.gunshipX, z: m.gunshipZ });
        if (this.updateAc130(m, dt, elapsed)) {
          this.disposeMissionVisuals(m);
          missions.splice(i, 1);
        }
      } else if (m.kind === 'ALLIED_HELI') {
        sound.updateAircraftLoop(m.engineSound, { x: m.x, z: m.z });
        if (this.updateAlliedHelicopter(m, dt, elapsed)) {
          this.disposeMissionVisuals(m);
          missions.splice(i, 1);
        }
      } else if (m.kind === 'AIR_MINE') {
        if (this.updateAirMine(m, dt)) {
          this.disposeMissionVisuals(m);
          missions.splice(i, 1);
        }
      } else if (m.kind === 'BOMBER_AIRDROP') {
        m.delay -= dt;
        if (m.delay <= 0) {
          const drop = engine.powerupsController?.spawnAirDrop({
            shells: m.shells,
            aps: m.aps,
            missiles: m.missiles,
            repairKits: m.repairKits,
            smoke: m.smoke,
            spawnCell: m.gridPos,
          });
          if (drop) {
            drop.x = m.dropPos.x;
            drop.z = m.dropPos.z;
            drop.targetX = m.dropPos.x;
            drop.targetZ = m.dropPos.z;
            drop.rig?.root?.position?.set?.(m.dropPos.x, 0, m.dropPos.z);
            if (drop.rig?.crateGroup) {
              drop.rig.crateGroup.position.y = Math.max(8, (m.altitude || 18) - 1);
            }
          }
          missions.splice(i, 1);
        }
      } else if (m.kind === 'BOMBER_FLYBY') {
        m.life -= dt;
        m.x += m.vx * dt;
        m.z += m.vz * dt;
        if (m.mesh) {
          m.mesh.position.set(m.x, m.y, m.z);
          this.spinAircraftProps(m.mesh, dt);
        }
        if (m.life <= 0) {
          this.disposeMissionVisuals(m);
          missions.splice(i, 1);
        }
      }
    }

    if (wasStrikeActive && !this.hasActiveStrike()) {
      engine.airStrikeCooldown = isLocalDevHost() ? 0 : AIR_SUPPORT.STRIKE_COOLDOWN_SEC;
      engine.emitHudUpdate?.();
    }
  }

  spinDroneRotors(mesh, dt) {
    if (!mesh?.userData?.rotors) return;
    for (let i = 0; i < mesh.userData.rotors.length; i++) {
      const dir = i % 2 === 0 ? 1 : -1;
      mesh.userData.rotors[i].rotation.y += dir * dt * 32;
    }
  }

  spinAircraftProps(mesh, dt) {
    if (!mesh?.userData?.propellers) return;
    for (let i = 0; i < mesh.userData.propellers.length; i++) {
      const dir = i % 2 === 0 ? 1 : -1;
      mesh.userData.propellers[i].rotation.z += dir * dt * 36;
    }
  }

  setDroneDepartTarget(m) {
    m.phase = 'depart';
    m.timer = 0;
    if (m.fromHq) {
      const liveHq = this.getLivePlayerHqPos();
      if (liveHq) {
        m.exitX = liveHq.x;
        m.exitZ = liveHq.z;
      } else {
        m.fromHq = false;
        const fallback = this.getAlliedSideLaunchPos(m.x);
        m.exitX = fallback.x;
        m.exitZ = fallback.z;
      }
    }
  }

  stepRepairDroneDepart(m, dt, droneCfg) {
    m.timer += dt;
    const dx = m.exitX - m.x;
    const dz = m.exitZ - m.z;
    const dist = Math.hypot(dx, dz);
    if (m.fromHq) {
      const takeoffY = droneCfg.takeoffAltitude ?? 2.2;
      if (dist > 0.6) {
        const step = Math.min(dist, droneCfg.departSpeed * dt);
        m.x += (dx / dist) * step;
        m.z += (dz / dist) * step;
        const targetY = dist > 5 ? Math.max(droneCfg.hoverAltitude, 3.5) : takeoffY;
        m.y = THREE.MathUtils.lerp(m.y, targetY, Math.min(1, dt * 5));
        if (m.mesh) {
          m.mesh.position.set(m.x, m.y, m.z);
          m.mesh.rotation.y = Math.atan2(dx, dz);
        }
        return m.timer >= 12;
      }
      m.y = Math.max(takeoffY - 0.3, m.y - droneCfg.departClimbSpeed * dt);
      if (m.mesh) {
        m.mesh.position.set(m.x, m.y, m.z);
      }
      return m.y <= takeoffY || m.timer >= 12;
    }
    const safeDist = dist || 1;
    m.x += (dx / safeDist) * droneCfg.departSpeed * dt;
    m.z += (dz / safeDist) * droneCfg.departSpeed * dt;
    m.y += droneCfg.departClimbSpeed * dt;
    if (m.mesh) {
      m.mesh.position.set(m.x, m.y, m.z);
      m.mesh.rotation.y = Math.atan2(dx, dz);
    }
    return m.timer >= 1.8 || dist < 1.5;
  }

  syncHqRepairDrone(needsService) {
    const { engine } = this;
    const missions = (engine.airSupportMissions ||= []);
    const existing = missions.find((m) => m?.kind === 'HQ_REPAIR_DRONE') || null;
    const shouldServe = Boolean(
      needsService &&
        engine.inBaseRepairZone &&
        engine.baseAlive &&
        engine.playerHp > DURABILITY.ZERO_HP &&
        !this.hasActiveRepairDrone()
    );

    if (shouldServe) {
      if (!existing) {
        const hqPos = this.getLivePlayerHqPos();
        if (!hqPos) return true;
        const droneCfg = DRONE_CONFIGS.REPAIR_DRONE;
        const hqDrone = (engine.airSupportMissions || []).find((m) => m?.kind === 'HQ_REPAIR_DRONE');
    if (hqDrone) {
      const alreadyOnStation = hqDrone.phase === 'servicing';
      hqDrone.kind = 'REPAIR_DRONE';
      hqDrone.phase = alreadyOnStation ? 'repairing' : 'approach';
      hqDrone.timer = 0;
      hqDrone.duration = durationSec;
      hqDrone.totalHeal = healAmount;
      hqDrone.healRemaining = healAmount;
      hqDrone.subsystemsRepaired = false;
      hqDrone.sparkAcc = 0;
      if (alreadyOnStation && engine.playerHp > DURABILITY.ZERO_HP) {
        this.repairPlayerSubsystems();
        hqDrone.subsystemsRepaired = true;
      }
      engine.setStatusBanner(t('REPAIR DRONE DISPATCHED — INBOUND TO YOUR POSITION'), 2.8);
      engine.emitHudUpdate?.();
      return true;
    }

    const takeoffY = droneCfg.takeoffAltitude ?? 2.2;
        const droneRig = this.createRepairDroneMesh();
        if (droneRig && engine.fxGroup) {
          droneRig.position.set(hqPos.x, takeoffY, hqPos.z);
          engine.fxGroup.add(droneRig);
        }
        missions.push({
          kind: 'HQ_REPAIR_DRONE',
          x: hqPos.x,
          y: takeoffY,
          z: hqPos.z,
          exitX: hqPos.x,
          exitZ: hqPos.z,
          fromHq: true,
          phase: 'approach',
          timer: 0,
          sparkAcc: 0,
          mesh: droneRig,
        });
        return false;
      }
      if (existing.phase === 'depart') {
        existing.phase = 'approach';
        existing.timer = 0;
        return false;
      }
      return existing.phase === 'servicing';
    }

    if (existing && existing.phase !== 'depart') {
      this.setDroneDepartTarget(existing);
    }
    return false;
  }

  updateHqRepairDrone(m, dt, elapsed) {
    const { engine } = this;
    const droneCfg = DRONE_CONFIGS.REPAIR_DRONE;
    this.spinDroneRotors(m.mesh, dt);

    if (
      m.phase !== 'depart' &&
      (!engine.inBaseRepairZone ||
        !engine.baseAlive ||
        engine.playerHp <= DURABILITY.ZERO_HP ||
        this.hasActiveRepairDrone())
    ) {
      this.setDroneDepartTarget(m);
    }

    if (m.phase === 'approach') {
      const dx = engine.playerX - m.x;
      const dz = engine.playerZ - m.z;
      const dist = Math.hypot(dx, dz);
      if (dist <= 1.2) {
        m.phase = 'servicing';
        m.timer = 0;
      } else {
        const step = Math.min(dist, droneCfg.approachSpeed * dt);
        m.x += (dx / dist) * step;
        m.z += (dz / dist) * step;
        const targetY = m.fromHq && dist > 6 ? Math.max(droneCfg.hoverAltitude, 3.5) : droneCfg.hoverAltitude;
        m.y = THREE.MathUtils.lerp(m.y, targetY, Math.min(1, dt * 4));
        if (m.mesh) {
          m.mesh.position.set(m.x, m.y, m.z);
          m.mesh.rotation.y = Math.atan2(dx, dz);
        }
      }
      return false;
    }

    if (m.phase === 'servicing') {
      m.x = engine.playerX;
      m.z = engine.playerZ;
      m.y = droneCfg.hoverAltitude + Math.sin(elapsed * 5) * 0.15;
      if (m.mesh) {
        m.mesh.position.set(m.x, m.y, m.z);
        m.mesh.rotation.y = elapsed * 2.5;
      }
      m.sparkAcc += dt;
      if (m.sparkAcc >= 0.25) {
        m.sparkAcc = 0;
        engine.fx?.repair?.(engine.playerX, 0.9, engine.playerZ, 2);
      }
      return false;
    }

    return this.stepRepairDroneDepart(m, dt, droneCfg);
  }

  updateRepairDrone(m, dt, elapsed) {
    const { engine } = this;
    const droneCfg = DRONE_CONFIGS.REPAIR_DRONE;
    this.spinDroneRotors(m.mesh, dt);
    if (m.phase === 'approach') {
      const dx = engine.playerX - m.x;
      const dz = engine.playerZ - m.z;
      const dist = Math.hypot(dx, dz);
      const speed = droneCfg.approachSpeed;
      if (dist <= 1.2 || engine.playerHp <= DURABILITY.ZERO_HP) {
        m.phase = 'repairing';
        m.timer = 0;
        if (!m.subsystemsRepaired && engine.playerHp > DURABILITY.ZERO_HP) {
          this.repairPlayerSubsystems();
          m.subsystemsRepaired = true;
        }
      } else {
        const step = Math.min(dist, speed * dt);
        m.x += (dx / dist) * step;
        m.z += (dz / dist) * step;
        const targetY = m.fromHq && dist > 6 ? Math.max(droneCfg.hoverAltitude, 3.5) : droneCfg.hoverAltitude;
        m.y = THREE.MathUtils.lerp(m.y, targetY, Math.min(1, dt * 4));
        if (m.mesh) {
          m.mesh.position.set(m.x, m.y, m.z);
          m.mesh.rotation.y = Math.atan2(dx, dz);
        }
      }
      return false;
    }

    if (m.phase === 'repairing') {
      m.timer += dt;
      if (engine.playerHp > DURABILITY.ZERO_HP) {
        const healStep = Math.min(
          m.healRemaining,
          ((m.totalHeal ?? droneCfg.healAmount) / m.duration) * dt
        );
        if (healStep > 0) {
          m.healRemaining -= healStep;
          engine.playerHp = Math.min(engine.playerMaxHp, engine.playerHp + healStep);
        }
        m.x = engine.playerX;
        m.z = engine.playerZ;
        m.y = droneCfg.hoverAltitude + Math.sin(elapsed * 5) * 0.15;
        if (m.mesh) {
          m.mesh.position.set(m.x, m.y, m.z);
          m.mesh.rotation.y = elapsed * 2.5;
        }
        m.sparkAcc += dt;
        if (m.sparkAcc >= 0.16) {
          m.sparkAcc = 0;
          engine.fx?.repair?.(engine.playerX, 0.9, engine.playerZ, 4);
        }
      }
      if (m.timer >= m.duration || engine.playerHp <= DURABILITY.ZERO_HP) {
        if (engine.playerHp > DURABILITY.ZERO_HP && m.healRemaining > 0) {
          engine.playerHp = Math.min(engine.playerMaxHp, engine.playerHp + m.healRemaining);
          m.healRemaining = 0;
        }
        if (
          engine.inBaseRepairZone &&
          engine.baseAlive &&
          engine.playerHp > DURABILITY.ZERO_HP &&
          engine.playerController?.needsBaseMaintenance?.()
        ) {
          m.kind = 'HQ_REPAIR_DRONE';
          m.phase = 'servicing';
          m.timer = 0;
          m.sparkAcc = 0;
        } else {
          this.setDroneDepartTarget(m);
        }
        engine.airRepairCooldown = isLocalDevHost() ? 0 : AIR_SUPPORT.REPAIR.cooldownSec;
        engine.emitHudUpdate?.();
      }
      return false;
    }

    // Depart phase
    return this.stepRepairDroneDepart(m, dt, droneCfg);
  }

  repairPlayerSubsystems() {
    const { engine } = this;
    for (const sub of Object.values(engine.subsystems || {})) {
      sub.hp = sub.maxHp;
      sub.status = 'normal';
      sub.fieldRepairState = 'idle';
      sub.fieldRepairTimer = 0;
      sub.fieldRepairProgress = 0;
    }
    for (const panel of Object.values(engine.playerArmorPanels || {})) {
      if (!panel) continue;
      panel.integrity = panel.maxIntegrity || 100;
      panel.destroyed = false;
    }
    if (engine.restoreAllComponents) {
      const hp = engine.playerHp;
      engine.restoreAllComponents();
      engine.playerHp = hp;
    } else if (engine.componentDamage) {
      for (const key of Object.keys(engine.componentDamage)) {
        engine.componentDamage[key] = false;
      }
      engine.emitHudUpdate?.();
    }
  }

  updateAirOrdnance(m, dt, elapsed) {
    const { engine } = this;
    if (m.delay > 0) {
      m.delay -= dt;
      return false;
    }

    if (!m.spawned) {
      m.spawned = true;
      if (engine.fxGroup) {
        const isThermo = m.ordnanceType === 'THERMO';
        const ringGeo = new THREE.RingGeometry(Math.max(0.2, m.radius - 0.14), m.radius, 28);
        ringGeo.rotateX(-Math.PI / 2);
        m.ringMesh = new THREE.Mesh(
          ringGeo,
          new THREE.MeshBasicMaterial({
            color: isThermo ? 0xf97316 : 0xef4444,
            side: THREE.DoubleSide,
            transparent: true,
            opacity: 0.85,
          })
        );
        m.ringMesh.position.set(m.targetX, 0.08, m.targetZ);
        markOwned(m.ringMesh);
        engine.fxGroup.add(m.ringMesh);

        m.mesh = isThermo
          ? this.createThermobaricMissileMesh()
          : this.createBombMesh();
        m.mesh.position.set(m.startX, m.startY, m.startZ);
        markOwned(m.mesh);
        engine.fxGroup.add(m.mesh);
      }
    }

    m.timer -= dt;
    const progress = Math.min(1, Math.max(0, 1 - m.timer / m.maxTimer));
    const isBomb = m.ordnanceType === 'BOMB';
    // Bombs decelerate slightly horizontally and accelerate downward under gravity (y = y0 - g*t^2/2)
    const curX = THREE.MathUtils.lerp(m.startX, m.targetX, isBomb ? Math.pow(progress, 0.85) : progress);
    const curZ = THREE.MathUtils.lerp(m.startZ, m.targetZ, isBomb ? Math.pow(progress, 0.85) : progress);
    const curY = THREE.MathUtils.lerp(m.startY, 0.35, progress * progress);
    m.curX = curX;
    m.curY = curY;
    m.curZ = curZ;

    if (m.mesh) {
      m.mesh.position.set(curX, curY, curZ);
      m.mesh.rotation.order = 'YXZ';
      m.mesh.rotation.y = Math.atan2(m.targetX - m.startX, m.targetZ - m.startZ);
      if (isBomb) {
        // Pitch gradually from horizontal at release toward near-vertical at impact
        m.mesh.rotation.x = THREE.MathUtils.lerp(0.15, Math.PI * 0.44, progress);
      } else {
        const horizDist = Math.hypot(m.targetX - m.startX, m.targetZ - m.startZ) || 1;
        const dy = -2 * (m.startY - 0.35) * progress;
        m.mesh.rotation.x = Math.atan2(-dy, horizDist);
      }
    }
    if (m.ringMesh) {
      m.ringMesh.visible = Math.floor(elapsed * ARTILLERY.MARKER_BLINK_RATE * 2) % 2 === 0;
    }
    if (!isBomb && progress > 0.05) {
      engine.fx?.shellSmokeTrail?.(curX, curY, curZ, true);
    }

    const obsH = engine.getTallObstacleHeightAt?.(curX, curZ) || 0;
    const hitObstacle = obsH > 0 && curY <= obsH;
    if (m.timer <= 0 || hitObstacle) {
      const hitX = hitObstacle ? curX : m.targetX;
      const hitZ = hitObstacle ? curZ : m.targetZ;
      if (hitObstacle) {
        engine.fx?.explosion?.(hitX, Math.max(0.4, curY), hitZ, { scale: isBomb ? 1.3 : 1.7 });
      }
      if (m.ordnanceType === 'THERMO') {
        engine.explosions?.detonateThermobaricAt(hitX, hitZ, m.radius, m.damage, true, m.airStrikeId || null);
        this.applyFriendlyFireBlast(hitX, hitZ, m.radius, m.damage, 25, INFERNO.EDGE_DAMAGE_RATIO);
      } else {
        engine.detonateExplosionAt(
          hitX,
          hitZ,
          m.radius,
          m.damage,
          true,
          null,
          false,
          m.penetration,
          'AIR_BOMB',
          m.airStrikeId || null
        );
        this.applyFriendlyFireBlast(
          hitX,
          hitZ,
          m.radius,
          m.damage,
          m.penetration,
          ARTILLERY.EDGE_DAMAGE_RATIO
        );
      }
      return true;
    }
    return false;
  }

  /** Friendly fire blast check for Air Strike ordnance and surface-detonated Air Mines. */
  applyFriendlyFireBlast(x, z, radius, damage, penetration, edgeDamageRatio) {
    const { engine } = this;
    if (engine.playerHp <= DURABILITY.ZERO_HP) return;
    const dist = Math.hypot(engine.playerX - x, engine.playerZ - z);
    if (dist <= radius + TANK_HIT_RADIUS.PLAYER) {
      const edgeRatio = dist > radius * 0.5 ? edgeDamageRatio : 1.0;
      const eff = computeEffectiveDamage(
        damage * edgeRatio,
        penetration,
        engine.explosions?.blastSideArmor(
          engine.playerStats,
          engine.playerX,
          engine.playerZ,
          engine.playerHullAngle,
          x,
          z
        ) ?? 0
      );
      engine.damagePlayer(eff, { zone: 'hull', aspect: determineHitAspect(
        { x: engine.playerX, z: engine.playerZ, hullYaw: engine.playerHullAngle || 0 },
        { x, z },
        'hull'
      ) });
    }
  }

  getActiveAlliedAirTargets() {
    const targets = [];
    for (const m of this.engine.airSupportMissions || []) {
      if (m?.kind === 'ALLIED_HELI' && (m.phase === 'approach' || m.phase === 'patrol')) {
        targets.push({
          mission: m,
          kind: 'ALLIED_HELI',
          x: m.x,
          y: m.y,
          z: m.z,
          hitRadiusWorld: AIRCRAFT_CONFIGS.ALLIED_HELICOPTER.hitRadiusWorld,
          apsDetectRadiusWorld: AIRCRAFT_CONFIGS.ALLIED_HELICOPTER.apsDetectRadiusCells * TILE_SIZE,
        });
      }
    }
    return targets;
  }

  damageAlliedAircraft(mission, { isMissile = false } = {}) {
    const { engine } = this;
    if (!mission || mission.kind !== 'ALLIED_HELI' || mission.phase === 'crashing' || mission.phase === 'depart') {
      return 'ignored';
    }
    const ax = mission.x;
    const ay = mission.y;
    const az = mission.z;
    const cfg = AIRCRAFT_CONFIGS.ALLIED_HELICOPTER;

    if (isMissile && (mission.apsCharges || 0) > 0 && (mission.apsRearmTimer || 0) <= 0) {
      mission.apsCharges -= 1;
      mission.apsRearmTimer = cfg.apsRearmSec ?? 0.35;
      engine.fx?.apsIntercept?.(ax, ay, az, ax, ay - 0.5, az);
      sound.playApsIntercept?.({ x: ax, z: az });
      return 'intercepted';
    }

    mission.hp = Math.max(0, (mission.hp ?? 1) - 1);
    engine.fx?.explosion?.(ax, ay, az, { scale: 1.15 });
    engine.spawnSparks?.(ax, ay, az, 0xf97316, 10);
    sound.playExplosion?.(1.1, { x: ax, z: az });

    if (mission.hp <= 0) {
      mission.phase = 'crashing';
      mission.crashTimer = 0;
      mission.crashPitch = 0;
      if (mission.zoneMesh) {
        engine.fxGroup?.remove?.(mission.zoneMesh);
        disposeOwned(mission.zoneMesh);
        mission.zoneMesh = null;
      }
      engine.setStatusBanner?.(t('ALLIED GUNSHIP SHOT DOWN!'), 2.8);
      engine.emitHudUpdate?.();
      return 'destroyed';
    }

    engine.setStatusBanner?.(
      t('ALLIED GUNSHIP DAMAGED ({hp}/{maxHp} HP)', { hp: mission.hp, maxHp: mission.maxHp }),
      2.2
    );
    return 'hit';
  }

  updateAc130(m, dt) {
    const acCfg = AIRCRAFT_CONFIGS.AC130_SPOOKY;
    const orbitR = m.orbitRadius ?? (GRID_SIZE * TILE_SIZE) * acCfg.orbitRadiusRatio;
    const orbitH = m.orbitHeight ?? acCfg.orbitHeight;
    const orbitSpeed = orbitR * acCfg.orbitAngularSpeed;
    let gunshipX = m.gunshipX ?? (m.x + Math.cos(m.orbitAngle) * orbitR);
    let gunshipZ = m.gunshipZ ?? (m.z + Math.sin(m.orbitAngle) * orbitR);

    if (m.heading === undefined) {
      const ex = (m.entryX ?? m.x) - gunshipX;
      const ez = (m.entryZ ?? m.z) - gunshipZ;
      m.heading = Math.atan2(ex, ez);
    }
    if (m.yawRate === undefined) m.yawRate = 0;
    if (m.bankAngle === undefined) m.bankAngle = 0;
    if (m.speed === undefined) m.speed = acCfg.approachSpeed;

    let desiredHeading = m.heading;
    let desiredSpeed = m.speed;
    let feedforwardYawRate = 0;

    if (m.phase === 'approach') {
      const entryX = m.entryX ?? (m.x + Math.cos(m.orbitAngle) * orbitR);
      const entryZ = m.entryZ ?? (m.z + Math.sin(m.orbitAngle) * orbitR);
      const ex = entryX - gunshipX;
      const ez = entryZ - gunshipZ;
      const distToEntry = Math.hypot(ex, ez);
      const tanX = -Math.sin(m.orbitAngle);
      const tanZ = Math.cos(m.orbitAngle);
      const along = ex * tanX + ez * tanZ;
      desiredHeading = distToEntry > 0.5 ? Math.atan2(ex, ez) : Math.atan2(tanX, tanZ);
      const decelT = THREE.MathUtils.clamp(distToEntry / 12, 0, 1);
      desiredSpeed = THREE.MathUtils.lerp(orbitSpeed, acCfg.approachSpeed, decelT);
      if (distToEntry <= 3.0 || along <= 2.5) {
        m.phase = 'orbit';
      }
    } else if (m.phase === 'orbit') {
      m.elapsed += dt;
      const rx = gunshipX - m.x;
      const rz = gunshipZ - m.z;
      const r = Math.hypot(rx, rz) || 1;
      const theta = Math.atan2(rz, rx);
      m.orbitAngle = theta;
      const tanHeading = Math.atan2(-Math.sin(theta), Math.cos(theta));
      const radialErr = r - orbitR;
      desiredHeading = wrapAngle(
        tanHeading - Math.atan((radialErr / orbitR) * (acCfg.orbitRadialGain ?? 2.0))
      );
      feedforwardYawRate = -m.speed / Math.max(r, orbitR * 0.5);
      desiredSpeed = orbitSpeed;
      if (m.elapsed >= m.duration) {
        m.phase = 'depart';
        m.departHeading = m.heading;
        m.departElapsed = 0;
        if (m.zoneMesh) {
          this.engine.fxGroup?.remove?.(m.zoneMesh);
          disposeOwned(m.zoneMesh);
          m.zoneMesh = null;
        }
      }
    } else {
      m.departElapsed = (m.departElapsed || 0) + dt;
      desiredHeading = m.departHeading ?? m.heading;
      desiredSpeed = acCfg.departSpeed;
    }

    const headingErr = wrapAngle(desiredHeading - m.heading);
    const maxTurnRate = acCfg.maxTurnRate ?? 1.1;
    const targetYawRate = THREE.MathUtils.clamp(
      feedforwardYawRate + headingErr * (acCfg.turnGain ?? 2.2),
      -maxTurnRate,
      maxTurnRate
    );
    m.yawRate = THREE.MathUtils.lerp(m.yawRate, targetYawRate, Math.min(1, dt * (acCfg.turnResponse ?? 4.5)));
    m.heading = wrapAngle(m.heading + m.yawRate * dt);

    const maxSpeedDelta = (acCfg.speedAccel ?? 8.0) * dt;
    const speedDiff = desiredSpeed - m.speed;
    m.speed += THREE.MathUtils.clamp(speedDiff, -maxSpeedDelta, maxSpeedDelta);

    gunshipX += Math.sin(m.heading) * m.speed * dt;
    gunshipZ += Math.cos(m.heading) * m.speed * dt;

    const nominalRate = acCfg.orbitAngularSpeed || 0.55;
    const maxBank = acCfg.maxBankAngleRad ?? acCfg.bankAngleRad * 1.45;
    const targetBank = THREE.MathUtils.clamp(
      (-m.yawRate / nominalRate) * acCfg.bankAngleRad,
      -maxBank,
      maxBank
    );
    m.bankAngle = THREE.MathUtils.lerp(m.bankAngle, targetBank, Math.min(1, dt * (acCfg.bankResponse ?? 4.0)));

    m.gunshipX = gunshipX;
    m.gunshipZ = gunshipZ;
    m.altitude = orbitH;
    m.recoil = Math.max(0, (m.recoil || 0) - dt * 7.5);
    if (m.mesh) {
      m.mesh.position.set(gunshipX, orbitH, gunshipZ);
      m.mesh.rotation.order = 'YXZ';
      m.mesh.rotation.y = m.heading;
      m.mesh.rotation.z = m.bankAngle;
      this.spinAircraftProps(m.mesh, dt);
    }

    let target = null;
    let desiredX = m.x;
    let desiredZ = m.z;
    if (m.phase === 'orbit' && m.elapsed < m.duration) {
      target = this.resolveAc130Target(m);
      if (target) {
        desiredX = target.x;
        desiredZ = target.z;
      }
    } else {
      m.lockedTarget = null;
    }

    const aimDx = desiredX - gunshipX;
    const aimDz = desiredZ - gunshipZ;
    const aimHorizDist = Math.hypot(aimDx, aimDz) || 1e-4;
    const desiredYaw = Math.atan2(aimDx, aimDz);
    const desiredPitch = Math.atan2(0.6 - orbitH, aimHorizDist);
    if (m.aimYaw === undefined) m.aimYaw = desiredYaw;
    if (m.aimPitch === undefined) m.aimPitch = desiredPitch;

    const slewRate = acCfg.gunSlewRate ?? 3.0;
    const dYaw = wrapAngle(desiredYaw - m.aimYaw);
    const dPitch = desiredPitch - m.aimPitch;
    const cosP = Math.max(0.25, Math.cos(m.aimPitch));
    const angErr = Math.hypot(dYaw * cosP, dPitch);
    const maxStep = slewRate * dt;
    let angErrAfter = 0;
    if (angErr <= maxStep || angErr <= 1e-6) {
      m.aimYaw = desiredYaw;
      m.aimPitch = desiredPitch;
    } else {
      const ratio = maxStep / angErr;
      m.aimYaw = wrapAngle(m.aimYaw + dYaw * ratio);
      m.aimPitch += dPitch * ratio;
      angErrAfter = angErr - maxStep;
    }

    const clampedPitch = Math.min(-0.08, m.aimPitch);
    const groundDist = Math.min(80, (orbitH - 0.6) / Math.tan(-clampedPitch));
    m.aimX = gunshipX + Math.sin(m.aimYaw) * groundDist;
    m.aimZ = gunshipZ + Math.cos(m.aimYaw) * groundDist;

    if (m.phase === 'depart') {
      const exitLimit = (GRID_SIZE * TILE_SIZE) / 2 + 24;
      if (
        Math.abs(gunshipX) > exitLimit ||
        Math.abs(gunshipZ) > exitLimit ||
        m.departElapsed > 12
      ) {
        return true;
      }
    }

    if (m.phase === 'orbit') {
      m.fireTimer = Math.max(0, m.fireTimer - dt);
      if (
        m.fireTimer <= 0 &&
        m.elapsed < m.duration &&
        target &&
        angErrAfter <= (acCfg.gunFireToleranceRad ?? 0.05)
      ) {
        m.fireTimer = m.fireInterval;
        m.lastFireTarget = { x: target.x, z: target.z };
        m.lastFireElapsed = m.elapsed;
        m.recoil = 1.0;
        this.fireAc130Shell(gunshipX, gunshipZ, target.x, target.z, orbitH, m.airStrikeId || null);
      }
    }

    return false;
  }

  updateAlliedHelicopter(m, dt) {
    const { engine } = this;
    const cfg = AIRCRAFT_CONFIGS.ALLIED_HELICOPTER;
    if ((m.apsRearmTimer || 0) > 0) m.apsRearmTimer = Math.max(0, m.apsRearmTimer - dt);

    if (m.phase === 'crashing') {
      m.crashTimer = (m.crashTimer || 0) + dt;
      m.y = Math.max(0, m.y - 6.5 * dt);
      m.x += m.vx * 0.5 * dt;
      m.z += m.vz * 0.5 * dt;
      m.yaw = wrapAngle(m.yaw + dt * 5.2);
      m.crashPitch = Math.min(0.45, (m.crashPitch || 0) + dt * 0.5);
      m.smokeTimer = (m.smokeTimer || 0) - dt;
      if (m.smokeTimer <= 0) {
        m.smokeTimer = 0.06;
        engine.fx?.damageSmoke?.(m.x, m.y, m.z);
        engine.fx?.flameJet?.(m.x, m.y, m.z, 0, 0, 0.7);
      }
      if (m.mesh) {
        m.mesh.position.set(m.x, m.y, m.z);
        m.mesh.rotation.order = 'YXZ';
        m.mesh.rotation.y = m.yaw;
        m.mesh.rotation.x = m.crashPitch;
        m.mesh.rotation.z = 0.35;
        this.spinHelicopterRotors(m.mesh, dt * 0.4);
      }
      const crashLmH = engine.getLandmarkHeightAt?.(m.x, m.z, 0.3) || 0;
      if (m.y <= 0.35 || m.crashTimer >= 3.0 || (crashLmH > 0 && m.y <= crashLmH)) {
        const blastR = (cfg.crashBlastCells ?? 2.0) * TILE_SIZE;
        engine.fx?.explosion?.(m.x, Math.max(0.4, m.y), m.z, { scale: 1.6 });
        engine.fx?.shockwave?.(m.x, 0.1, m.z, 0.4, blastR, 0xf97316, 0.48);
        sound.playExplosion?.(1.3, { x: m.x, z: m.z });
        engine.detonateExplosionAt?.(
          m.x,
          m.z,
          blastR,
          cfg.crashBlastDamage ?? 20,
          true,
          null,
          false,
          30,
          'ALLIED_HELI_CRASH',
          m.airStrikeId || null
        );
        if (m.y <= 1.2) engine.helicopterController?.spawnWreck?.(m.x, m.z, m.yaw);
        return true;
      }
      return false;
    }

    if (m.phase === 'approach' || m.phase === 'patrol') {
      if (Number.isFinite(engine.playerX) && Number.isFinite(engine.playerZ)) {
        m.targetX = engine.playerX;
        m.targetZ = engine.playerZ;
        m.zoneMesh?.position?.set(m.targetX, 0.08, m.targetZ);
      }
    }

    const ecmRadius = JAMMER_ECM.SYSTEM_RADIUS_CELLS * 2 * TILE_SIZE;
    m.ecmJammed = isPointWithinJammerRadius(m.x, m.z, engine.enemies, ecmRadius)
      || isPointWithinJammerRadius(m.targetX, m.targetZ, engine.enemies, ecmRadius);

    // Acquire target in/near zone (visible enemies only)
    const target = m.phase === 'depart' ? null : this.pickAlliedHeliTarget(m.targetX, m.targetZ, m.radius);
    m.currentTarget = target;

    let goalX = m.targetX;
    let goalZ = m.targetZ;
    let goalY = cfg.hoverAltitude;
    let maxSpeed = cfg.cruiseSpeed;
    let desiredYaw = m.yaw;

    if (m.phase === 'approach') {
      const distToZone = Math.hypot(m.targetX - m.x, m.targetZ - m.z);
      if (target) {
        desiredYaw = Math.atan2(target.x - m.x, target.z - m.z);
        goalY = THREE.MathUtils.lerp(cfg.hoverAltitude, cfg.approachAltitude, THREE.MathUtils.clamp(distToZone / 18, 0, 1));
      } else {
        desiredYaw = Math.atan2(m.targetX - m.x, m.targetZ - m.z);
        goalY = THREE.MathUtils.lerp(cfg.hoverAltitude, cfg.approachAltitude, THREE.MathUtils.clamp(distToZone / 18, 0, 1));
      }
      if (distToZone <= m.radius) {
        m.phase = 'patrol';
      }
    } else if (m.phase === 'patrol') {
      m.elapsed += dt;
      if (m.elapsed >= m.duration) {
        m.phase = 'depart';
        m.departElapsed = 0;
        const launch = this.getAlliedSideLaunchPos(m.x);
        m.departTargetX = launch.x;
        m.departTargetZ = launch.z + (launch.z >= 0 ? 18 : -18);
        if (m.zoneMesh) {
          engine.fxGroup?.remove?.(m.zoneMesh);
          disposeOwned(m.zoneMesh);
          m.zoneMesh = null;
        }
      } else if (target) {
        // Hold standoff around target inside/near patrol zone
        const dx = m.x - target.x;
        const dz = m.z - target.z;
        const dist = Math.hypot(dx, dz) || 1;
        const standoff = Math.min(m.radius * 0.72, 6.5);
        const nx = dx / dist;
        const nz = dz / dist;
        goalX = THREE.MathUtils.lerp(m.targetX, target.x + nx * standoff, 0.65);
        goalZ = THREE.MathUtils.lerp(m.targetZ, target.z + nz * standoff, 0.65);
        desiredYaw = Math.atan2(target.x - m.x, target.z - m.z);
      } else {
        // Patrol orbit inside designated zone
        const orbitR = Math.max(2.5, m.radius * 0.62);
        m.patrolAngle = (m.patrolAngle || 0) + dt * 0.65;
        goalX = m.targetX + Math.cos(m.patrolAngle) * orbitR;
        goalZ = m.targetZ + Math.sin(m.patrolAngle) * orbitR;
        const moveDx = goalX - m.x;
        const moveDz = goalZ - m.z;
        if (Math.hypot(moveDx, moveDz) > 0.3) {
          desiredYaw = Math.atan2(moveDx, moveDz);
        }
      }
    } else {
      // depart
      m.departElapsed = (m.departElapsed || 0) + dt;
      goalX = m.departTargetX ?? m.x;
      goalZ = m.departTargetZ ?? (m.z + 40);
      goalY = cfg.approachAltitude + 3.5;
      maxSpeed = cfg.departSpeed;
      desiredYaw = Math.atan2(goalX - m.x, goalZ - m.z);
    }

    // Inertial steering
    const dx = goalX - m.x;
    const dz = goalZ - m.z;
    const dist = Math.hypot(dx, dz);
    const arrive = m.phase !== 'depart';
    let targetSpd = maxSpeed;
    if (arrive) targetSpd = Math.min(maxSpeed, Math.sqrt(2 * cfg.decel * Math.max(0, dist - 0.15)));
    const dvx = dist > 1e-3 ? (dx / dist) * targetSpd - m.vx : -m.vx;
    const dvz = dist > 1e-3 ? (dz / dist) * targetSpd - m.vz : -m.vz;
    const dv = Math.hypot(dvx, dvz);
    const maxDv = (dv > 0 && dvx * m.vx + dvz * m.vz < 0 ? cfg.decel : cfg.accel) * dt;
    const k = dv > maxDv ? maxDv / dv : 1;
    m.vx += dvx * k;
    m.vz += dvz * k;
    m.x += m.vx * dt;
    m.z += m.vz * dt;
    const clearH = Math.max(
      engine.getLandmarkHeightAt?.(m.x, m.z, 2.2) || 0,
      engine.getLandmarkHeightAt?.(m.x + m.vx * 0.9, m.z + m.vz * 0.9, 2.0) || 0
    );
    if (clearH > 0) goalY = Math.max(goalY, clearH + 1.8);
    const yRate = goalY > m.y && clearH > 0 ? 3.8 : 2.2;
    m.y = THREE.MathUtils.lerp(m.y, goalY, Math.min(1, dt * yRate));

    const hitLmH = engine.getLandmarkHeightAt?.(m.x, m.z, 0.3) || 0;
    if (hitLmH > 0 && m.y <= hitLmH) {
      const blastR = (cfg.crashBlastCells ?? 2.0) * TILE_SIZE;
      engine.fx?.explosion?.(m.x, Math.max(0.4, m.y), m.z, { scale: 1.6 });
      engine.fx?.shockwave?.(m.x, 0.1, m.z, 0.4, blastR, 0xf97316, 0.48);
      sound.playExplosion?.(1.3, { x: m.x, z: m.z });
      engine.detonateExplosionAt?.(
        m.x,
        m.z,
        blastR,
        cfg.crashBlastDamage ?? 20,
        true,
        null,
        false,
        30,
        'ALLIED_HELI_CRASH',
        m.airStrikeId || null
      );
      engine.setStatusBanner?.(t('ALLIED GUNSHIP SHOT DOWN!'), 2.8);
      engine.emitHudUpdate?.();
      return true;
    }

    // Yaw & attitude
    const yawErr = wrapAngle(desiredYaw - m.yaw);
    const targetYawRate = THREE.MathUtils.clamp(yawErr * (cfg.turnGain ?? 1.8), -cfg.turnRate, cfg.turnRate);
    m.yawRate = THREE.MathUtils.lerp(m.yawRate, targetYawRate, Math.min(1, dt * (cfg.turnAccel ?? 3.8)));
    m.yaw = wrapAngle(m.yaw + m.yawRate * dt);

    const fwdX = Math.sin(m.yaw);
    const fwdZ = Math.cos(m.yaw);
    const fwdSpeed = m.vx * fwdX + m.vz * fwdZ;
    const sideSpeed = m.vx * fwdZ - m.vz * fwdX;
    const targetPitch = THREE.MathUtils.clamp((fwdSpeed / cfg.cruiseSpeed) * cfg.maxPitchRad, -cfg.maxPitchRad, cfg.maxPitchRad);
    const targetBank = THREE.MathUtils.clamp((-sideSpeed / cfg.cruiseSpeed) * cfg.maxBankRad - m.yawRate * 0.12, -cfg.maxBankRad, cfg.maxBankRad);
    m.pitch = THREE.MathUtils.lerp(m.pitch, targetPitch, Math.min(1, dt * (cfg.attitudeResponse ?? 2.8)));
    m.bank = THREE.MathUtils.lerp(m.bank, targetBank, Math.min(1, dt * (cfg.attitudeResponse ?? 2.8)));

    if (m.mesh) {
      m.mesh.position.set(m.x, m.y, m.z);
      m.mesh.rotation.order = 'YXZ';
      m.mesh.rotation.y = m.yaw;
      m.mesh.rotation.x = m.pitch;
      m.mesh.rotation.z = m.bank;
      this.spinHelicopterRotors(m.mesh, dt);
    }

    if (m.phase === 'depart') {
      const exitLimit = (GRID_SIZE * TILE_SIZE) / 2 + 22;
      if (Math.abs(m.x) > exitLimit || Math.abs(m.z) > exitLimit || m.departElapsed > 10) {
        return true;
      }
      return false;
    }

    // Weapons (engage immediately during approach once in range, and throughout patrol)
    if (target) {
      const distToTgt = Math.hypot(target.x - m.x, target.z - m.z);
      const canEngage = m.phase === 'patrol' || distToTgt <= m.radius + 5 * TILE_SIZE;
      if (canEngage) {
        if (m.autocannonBurstRemaining > 0) {
          m.autocannonBurstTimer -= dt;
          if (m.autocannonBurstTimer <= 0) {
            m.autocannonBurstTimer = cfg.autocannonIntervalSec;
            m.autocannonBurstRemaining -= 1;
            this.fireAlliedHeliAutocannon(m, target);
          }
        } else {
          m.autocannonCooldown -= dt;
          if (m.autocannonCooldown <= 0) {
            m.autocannonCooldown = cfg.autocannonBurstCooldownSec;
            m.autocannonBurstRemaining = cfg.autocannonBursts;
            m.autocannonBurstTimer = 0;
          }
        }

        if (!target.isEnemyHeli) {
          if (m.rocketPending > 0) {
            m.rocketStaggerTimer -= dt;
            if (m.rocketStaggerTimer <= 0) {
              m.rocketStaggerTimer = 0.1;
              m.rocketPending -= 1;
              const rTarget = m.rocketTarget || target;
              this.fireAlliedHeliRocket(m, rTarget);
            }
          } else {
            m.rocketCooldown -= dt;
            if (m.rocketCooldown <= 0) {
              m.rocketCooldown = cfg.rocketSalvoCooldownSec;
              m.rocketPending = m.rocketSalvoCount ?? 4;
              m.rocketStaggerTimer = 0;
              m.rocketTarget = { x: target.x, z: target.z };
              sound.playRocketSalvo?.({ x: m.x, z: m.z });
            }
          }
        }
      }
    }

    return false;
  }

  pickAlliedHeliTarget(zoneX, zoneZ, radius) {
    const { engine } = this;
    const isVisible = (e) => !engine.isEnemyVisibleToPlayer || engine.isEnemyVisibleToPlayer(e);

    if (engine.priorityTargetId != null) {
      const prio = (engine.enemies || []).find((e) => e && e.id === engine.priorityTargetId && e.hp > 0);
      if (prio && isVisible(prio) && Math.hypot(prio.x - zoneX, prio.z - zoneZ) <= radius + TILE_SIZE) {
        return { x: prio.x, y: 0.6, z: prio.z, entity: prio, isEnemyHeli: false };
      }
    }

    let bestTarget = null;
    let bestDist = Infinity;
    for (const e of engine.enemies || []) {
      if (!e || e.hp <= 0 || !isVisible(e)) continue;
      const d = Math.hypot(e.x - zoneX, e.z - zoneZ);
      if (d <= radius && d < bestDist) {
        bestDist = d;
        bestTarget = { x: e.x, y: 0.6, z: e.z, entity: e, isEnemyHeli: false };
      }
    }
    for (const turret of engine.defenseTurrets || []) {
      if (!turret?.alive) continue;
      const d = Math.hypot(turret.x - zoneX, turret.z - zoneZ);
      if (d <= radius && d < bestDist) {
        bestDist = d;
        bestTarget = { x: turret.x, y: 0.7, z: turret.z, entity: turret, isEnemyHeli: false };
      }
    }
    for (const train of engine.trainController?.trains || []) {
      if (!train || train.offscreen || train.inTunnel || train.destroyed || train.faction !== TRAIN_FACTIONS.ENEMY) continue;
      for (const unit of train.units || []) {
        if (!unit?.alive) continue;
        const d = Math.hypot(unit.x - zoneX, unit.z - zoneZ);
        if (d <= radius + (unit.cfg?.hitRadius ?? 0) && d < bestDist) {
          bestDist = d;
          bestTarget = { x: unit.x, y: 0.8, z: unit.z, entity: unit, isEnemyHeli: false };
        }
      }
    }
    for (const ship of engine.ships || []) {
      if (!ship || !ship.inside || ship.hp <= 0 || ship.faction !== 'ENEMY') continue;
      const shipDist = gap(ship, zoneX, zoneZ);
      if (shipDist <= radius && shipDist < bestDist) {
        bestDist = shipDist;
        bestTarget = { x: ship.x, y: 0.9, z: ship.z, entity: ship, isEnemyHeli: false };
      }
    }
    if (bestTarget) return bestTarget;

    // Air-to-air: enemy attack helicopters inside the patrol zone
    for (const h of engine.enemyHelicopters || []) {
      if (!h || h.hullHitsRemaining <= 0 || h.phase === 'crashing' || h.phase === 'depart') continue;
      const d = Math.hypot(h.x - zoneX, h.z - zoneZ);
      if (d <= radius + 2 * TILE_SIZE) {
        return { x: h.x, y: h.y, z: h.z, entity: h, isEnemyHeli: true };
      }
    }
    return null;
  }

  fireAlliedHeliAutocannon(m, target) {
    const { engine } = this;
    const cfg = AIRCRAFT_CONFIGS.ALLIED_HELICOPTER;
    const spread = (cfg.autocannonSpreadWorld ?? 0.5) * (m.ecmJammed ? 3.2 : 1.0);
    const tx = target.x + (Math.random() - 0.5) * spread;
    const tz = target.z + (Math.random() - 0.5) * spread;
    const dx = tx - m.x;
    const dz = tz - m.z;
    const dist = Math.hypot(dx, dz) || 1;
    sound.playCannon?.(false, { x: m.x, z: m.z });
    engine.spawnProjectile?.(
      m.x,
      m.z,
      dx / dist,
      dz / dist,
      true,
      cfg.autocannonDamage,
      cfg.autocannonPenetration,
      BULLET_POWER.NORMAL,
      cfg.autocannonSpeed,
      false,
      'HELI_AUTOCANNON',
      {
        flightY: m.y - 0.45,
        targetFlightY: target.isEnemyHeli ? (target.y ?? 6.0) : 0.5,
        flightDist: dist + 1.5,
        isAirSupport: true,
        airStrikeId: m.airStrikeId || null,
        targetEnemyHeli: target.isEnemyHeli ? target.entity : null,
      }
    );
  }

  fireAlliedHeliRocket(m, target) {
    const { engine } = this;
    const cfg = AIRCRAFT_CONFIGS.ALLIED_HELICOPTER;
    const spread = cfg.rocketSpreadCells * TILE_SIZE * (m.ecmJammed ? 2.1 : 1.0);
    const ang = Math.random() * Math.PI * 2;
    const rad = Math.random() * spread;
    const tx = target.x + Math.cos(ang) * rad;
    const tz = target.z + Math.sin(ang) * rad;
    const dx = tx - m.x;
    const dz = tz - m.z;
    const dist = Math.hypot(dx, dz) || 1;
    engine.spawnProjectile?.(
      m.x,
      m.z,
      dx / dist,
      dz / dist,
      true,
      cfg.rocketDamage,
      cfg.rocketPenetration,
      BULLET_POWER.NORMAL,
      cfg.rocketSpeed,
      false,
      'HELI_ROCKET',
      {
        isMissile: true,
        flightY: m.y - 0.4,
        targetFlightY: 0.25,
        flightDist: dist,
        blastRadius: cfg.rocketBlastCells * TILE_SIZE,
        isAirSupport: true,
        airStrikeId: m.airStrikeId || null,
      }
    );
  }

  validateAc130Target(locked, zoneX, zoneZ, radius) {
    if (!locked) return null;
    const { engine } = this;
    if (locked.kind === 'enemy') {
      const e = locked.ref;
      if (!e || e.hp <= 0) return null;
      if (Math.hypot(e.x - zoneX, e.z - zoneZ) > radius) return null;
      return { ...locked, x: e.x, z: e.z };
    }
    if (locked.kind === 'trainUnit') {
      const { train, unit } = locked.ref || {};
      if (
        !train ||
        train.offscreen ||
        train.inTunnel ||
        train.destroyed ||
        train.faction !== TRAIN_FACTIONS.ENEMY ||
        !unit?.alive
      ) {
        return null;
      }
      if (Math.hypot(unit.x - zoneX, unit.z - zoneZ) > radius + (unit.cfg?.hitRadius ?? 0)) {
        return null;
      }
      return { ...locked, x: unit.x, z: unit.z };
    }
    if (locked.kind === 'ship') {
      const { ship, part } = locked.ref || {};
      if (!ship || !ship.inside || ship.hp <= 0 || ship.faction !== 'ENEMY') return null;
      if (gap(ship, zoneX, zoneZ) > radius) return null;
      if (part) {
        if (part.hp <= 0) return null;
        if (Math.hypot(part.x - zoneX, part.z - zoneZ) > radius + (part.radius ?? 0)) return null;
        return { ...locked, x: part.x, z: part.z };
      }
      const dx = zoneX - ship.x;
      const dz = zoneZ - ship.z;
      const c = Math.cos(ship.yaw);
      const s = Math.sin(ship.yaw);
      const lx = Math.max(-ship.halfWidth * 0.7, Math.min(ship.halfWidth * 0.7, dx * c - dz * s));
      const lz = Math.max(-ship.halfLength * 0.85, Math.min(ship.halfLength * 0.85, dx * s + dz * c));
      const aim = localPoint(ship, lx, lz);
      return { ...locked, x: aim.x, z: aim.z };
    }
    if (locked.kind === 'turret') {
      const turret = locked.ref;
      if (!turret?.alive) return null;
      if (Math.hypot(turret.x - zoneX, turret.z - zoneZ) > radius) return null;
      return { ...locked, x: turret.x, z: turret.z };
    }
    if (locked.kind === 'enemyBase') {
      if (!engine.enemyBaseAlive || !engine._enemyBaseCell) return null;
      const eb = engine.gridToWorld(engine._enemyBaseCell.row, engine._enemyBaseCell.col);
      if (Math.hypot(eb.x - zoneX, eb.z - zoneZ) > radius + TILE_SIZE) return null;
      return { ...locked, x: eb.x, z: eb.z };
    }
    if (locked.kind === 'factory') {
      const st = locked.ref;
      if (!st?.production || st.state !== 'intact' || st.hp <= 0) return null;
      if (Math.hypot(st.x - zoneX, st.z - zoneZ) > radius + TILE_SIZE * 2.5) return null;
      return { ...locked, x: st.x, z: st.z };
    }
    if (locked.kind === 'mine') {
      const mine = locked.ref;
      if (!mine || !(engine.mines || []).includes(mine)) return null;
      if (Math.hypot(mine.x - zoneX, mine.z - zoneZ) > radius) return null;
      return { ...locked, x: mine.x, z: mine.z };
    }
    if (locked.kind === 'tile') {
      const cell = engine.grid?.[locked.row]?.[locked.col];
      if (!cell || !AC130_DESTRUCTIBLE_TILES.has(cell.type)) return null;
      return locked;
    }
    return null;
  }

  resolveAc130Target(m) {
    const preferX = m.aimX ?? m.x;
    const preferZ = m.aimZ ?? m.z;
    const valid = this.validateAc130Target(m.lockedTarget, m.x, m.z, m.radius);
    if (valid) {
      if (valid.priority === 1) {
        m.lockedTarget = valid;
        return valid;
      }
      const higher = this.pickAc130Target(m.x, m.z, m.radius, preferX, preferZ);
      if (higher && higher.priority < valid.priority) {
        m.lockedTarget = higher;
        return higher;
      }
      m.lockedTarget = valid;
      return valid;
    }
    const next = this.pickAc130Target(m.x, m.z, m.radius, preferX, preferZ);
    m.lockedTarget = next;
    return next;
  }

  pickAc130Target(zoneX, zoneZ, radius, preferX = zoneX, preferZ = zoneZ) {
    const { engine } = this;
    // Priority 1: Live hostile combat units in radius (tanks, enemy trains, enemy ships)
    let bestTarget = null;
    let bestDist = Infinity;
    for (const e of engine.enemies || []) {
      if (!e || e.hp <= 0) continue;
      const d = Math.hypot(e.x - zoneX, e.z - zoneZ);
      if (d <= radius && d < bestDist) {
        bestDist = d;
        bestTarget = { priority: 1, kind: 'enemy', ref: e, x: e.x, z: e.z };
      }
    }
    for (const train of engine.trainController?.trains || []) {
      if (!train || train.offscreen || train.inTunnel || train.destroyed || train.faction !== TRAIN_FACTIONS.ENEMY) continue;
      for (const unit of train.units || []) {
        if (!unit?.alive) continue;
        const d = Math.hypot(unit.x - zoneX, unit.z - zoneZ);
        if (d <= radius + (unit.cfg?.hitRadius ?? 0) && d < bestDist) {
          bestDist = d;
          bestTarget = { priority: 1, kind: 'trainUnit', ref: { train, unit }, x: unit.x, z: unit.z };
        }
      }
    }
    for (const ship of engine.ships || []) {
      if (!ship || !ship.inside || ship.hp <= 0 || ship.faction !== 'ENEMY') continue;
      const shipDist = gap(ship, zoneX, zoneZ);
      if (shipDist > radius) continue;
      let aim = null;
      let aimPart = null;
      let aimDist = Infinity;
      for (const part of Object.values(ship.turrets || {})) {
        if (!part || part.hp <= 0) continue;
        const d = Math.hypot(part.x - zoneX, part.z - zoneZ);
        if (d <= radius + (part.radius ?? 0) && d < aimDist) {
          aimDist = d;
          aim = { x: part.x, z: part.z };
          aimPart = part;
        }
      }
      if (!aim) {
        const dx = zoneX - ship.x;
        const dz = zoneZ - ship.z;
        const c = Math.cos(ship.yaw);
        const s = Math.sin(ship.yaw);
        const lx = Math.max(-ship.halfWidth * 0.7, Math.min(ship.halfWidth * 0.7, dx * c - dz * s));
        const lz = Math.max(-ship.halfLength * 0.85, Math.min(ship.halfLength * 0.85, dx * s + dz * c));
        aim = localPoint(ship, lx, lz);
        aimDist = shipDist;
      }
      if (aimDist < bestDist) {
        bestDist = aimDist;
        bestTarget = { priority: 1, kind: 'ship', ref: { ship, part: aimPart }, x: aim.x, z: aim.z };
      }
    }
    if (bestTarget) return bestTarget;

    // Priority 2: Defense turrets in radius
    for (const turret of engine.defenseTurrets || []) {
      if (!turret.alive) continue;
      if (Math.hypot(turret.x - zoneX, turret.z - zoneZ) <= radius) {
        return { priority: 2, kind: 'turret', ref: turret, x: turret.x, z: turret.z };
      }
    }

    // Priority 3: Enemy Base or Iron Factory
    if (engine.enemyBaseAlive && engine._enemyBaseCell) {
      const eb = engine.gridToWorld(engine._enemyBaseCell.row, engine._enemyBaseCell.col);
      if (Math.hypot(eb.x - zoneX, eb.z - zoneZ) <= radius + TILE_SIZE) {
        return { priority: 3, kind: 'enemyBase', x: eb.x, z: eb.z };
      }
    }
    let bestFactory = null;
    let bestFactoryDist = Infinity;
    for (const st of engine.worldStructures || []) {
      if (!st?.production || st.state !== 'intact' || st.hp <= 0) continue;
      const d = Math.hypot(st.x - zoneX, st.z - zoneZ);
      if (d <= radius + TILE_SIZE * 2.5 && d < bestFactoryDist) {
        bestFactoryDist = d;
        bestFactory = st;
      }
    }
    if (bestFactory) return { priority: 3, kind: 'factory', ref: bestFactory, x: bestFactory.x, z: bestFactory.z };

    // Priority 4: Mines or destructible obstacles in radius
    for (const mine of engine.mines || []) {
      if (Math.hypot(mine.x - zoneX, mine.z - zoneZ) <= radius) {
        return { priority: 4, kind: 'mine', ref: mine, x: mine.x, z: mine.z };
      }
    }
    let bestTile = null;
    let bestTileDist = Infinity;
    const minG = engine.worldToGrid(zoneX - radius, zoneZ - radius);
    const maxG = engine.worldToGrid(zoneX + radius, zoneZ + radius);
    const minRow = Math.max(0, minG.row - 1);
    const maxRow = Math.min(GRID_SIZE - 1, maxG.row + 1);
    const minCol = Math.max(0, minG.col - 1);
    const maxCol = Math.min(GRID_SIZE - 1, maxG.col + 1);
    for (let r = minRow; r <= maxRow; r++) {
      for (let c = minCol; c <= maxCol; c++) {
        const cell = engine.grid?.[r]?.[c];
        if (!cell || !AC130_DESTRUCTIBLE_TILES.has(cell.type)) continue;
        const pos = engine.gridToWorld(r, c);
        if (Math.hypot(pos.x - zoneX, pos.z - zoneZ) <= radius) {
          const dPref = Math.hypot(pos.x - preferX, pos.z - preferZ);
          if (dPref < bestTileDist) {
            bestTileDist = dPref;
            bestTile = { priority: 4, kind: 'tile', row: r, col: c, x: pos.x, z: pos.z };
          }
        }
      }
    }
    return bestTile;
  }

  fireAc130Shell(startX, startZ, targetX, targetZ, startHeight = 24, airStrikeId = null) {
    const { engine } = this;
    const weaponId = AIRCRAFT_CONFIGS.AC130_SPOOKY.weaponId;
    const gun = CANNONS[weaponId];
    const dx = targetX - startX;
    const dz = targetZ - startZ;
    const dist = Math.hypot(dx, dz) || 1;
    const dirX = dx / dist;
    const dirZ = dz / dist;

    // Check if an enemy APS intercepts this shell
    const cost = apsInterceptCost({ weaponId, isMissile: false });
    for (const enemy of engine.enemies || []) {
      if (!enemy || enemy.hp <= 0 || !(enemy.apsCharges >= cost)) continue;
      if (Math.hypot(enemy.x - targetX, enemy.z - targetZ) <= 2.8 * TILE_SIZE) {
        enemy.apsCharges -= cost;
        engine.fx?.apsIntercept?.(enemy.x, 1.0, enemy.z, targetX, 1.0, targetZ);
        sound.playApsIntercept?.({ x: targetX, z: targetZ });
        return;
      }
    }

    sound.playCannon?.(false, { x: startX, z: startZ });
    engine.spawnProjectile?.(
      startX,
      startZ,
      dirX,
      dirZ,
      true,
      gun.damage,
      gun.penetration,
      BULLET_POWER.STANDARD,
      Math.max(gun.bulletSpeed, 34),
      false,
      'CANNON_Mk2',
      {
        flightY: startHeight,
        targetFlightY: 0.2,
        flightDist: dist,
        canHitPlayer: true,
        isAirSupport: true,
        airStrikeId,
      }
    );
  }

  updateAirMine(m, dt) {
    const { engine } = this;
    if (m.delay > 0) {
      m.delay -= dt;
      return false;
    }

    if (!m.mesh && engine.modelFactory?.createLandMineMesh && engine.fxGroup) {
      m.mesh = engine.modelFactory.createLandMineMesh();
      m.mesh.position.set(m.startX, m.startY, m.startZ);
      engine.fxGroup.add(m.mesh);
    }

    m.timer -= dt;
    const progress = Math.min(1, Math.max(0, 1 - m.timer / m.maxTimer));
    const curX = THREE.MathUtils.lerp(m.startX, m.targetX, Math.pow(progress, 0.85));
    const curZ = THREE.MathUtils.lerp(m.startZ, m.targetZ, Math.pow(progress, 0.85));
    const curY = THREE.MathUtils.lerp(m.startY, 0.05, progress * progress);
    m.curX = curX;
    m.curY = curY;
    m.curZ = curZ;
    if (m.mesh) {
      m.mesh.position.set(curX, curY, curZ);
      m.mesh.rotation.y += dt * 4;
    }

    const mineObsH = engine.getTallObstacleHeightAt?.(curX, curZ) || 0;
    if (m.timer <= 0 || (mineObsH > 0 && curY <= mineObsH)) {
      const landX = m.timer <= 0 ? m.targetX : curX;
      const landZ = m.timer <= 0 ? m.targetZ : curZ;
      this.resolveAirMineLanding(landX, landZ, m.airStrikeId || null, {
        zoneX: m.zoneX,
        zoneZ: m.zoneZ,
        zoneRadius: m.zoneRadius,
      });
      return true;
    }
    return false;
  }

  isWaterCell(cell) {
    if (!cell || cell.type === TileType.BRIDGE) return false;
    return cell.type === TileType.DEEP_WATER || cell.surface === TileType.DEEP_WATER;
  }

  isWaterAtPoint(x, z) {
    const { engine } = this;
    if (!engine.worldToGrid || !engine.grid) return false;
    const offsets = [
      [0, 0],
      [0.45, 0],
      [-0.45, 0],
      [0, 0.45],
      [0, -0.45],
    ];
    for (const [ox, oz] of offsets) {
      const gp = engine.worldToGrid(x + ox, z + oz);
      if (gp.row < 0 || gp.row >= GRID_SIZE || gp.col < 0 || gp.col >= GRID_SIZE) continue;
      if (this.isWaterCell(engine.grid?.[gp.row]?.[gp.col])) return true;
    }
    return false;
  }

  /**
   * Resolves a falling air mine:
   * - Water: sinks/destroys immediately without planting.
   * - Empty open surface (no tank/turret/base/mine/obstacle): plants neutral mine.
   * - Anything else (wall, box, forest, tank, turret, base, mine): detonates immediately!
   */
  resolveAirMineLanding(x, z, airStrikeId = null, zoneInfo = null) {
    const { engine } = this;
    const gridPos = engine.worldToGrid ? engine.worldToGrid(x, z) : null;
    const cell =
      gridPos && gridPos.row >= 0 && gridPos.row < GRID_SIZE && gridPos.col >= 0 && gridPos.col < GRID_SIZE
        ? engine.grid?.[gridPos.row]?.[gridPos.col]
        : null;

    if (!cell) return;
    if (this.isWaterAtPoint(x, z)) {
      engine.fx?.shockwave?.(x, 0.1, z, 0.2, 1.1, 0x38bdf8, 0.35);
      engine.fx?.shellSmokeTrail?.(x, 0.25, z, false);
      return;
    }

    const occupiedByTank =
      (engine.playerHp > DURABILITY.ZERO_HP &&
        Math.hypot(engine.playerX - x, engine.playerZ - z) <= TANK_HIT_RADIUS.PLAYER + 0.45) ||
      (engine.enemies || []).some(
        (e) =>
          e &&
          e.hp > 0 &&
          Math.hypot(e.x - x, e.z - z) <= (e.hitRadius ?? TANK_HIT_RADIUS.DEFAULT) + 0.45
      );
    const occupiedByMine = (engine.mines || []).some(
      (other) => other && Math.hypot(other.x - x, other.z - z) <= TILE_SIZE * 0.55
    );
    const isEmptyCell =
      EMPTY_MINE_SURFACES.has(cell.type) &&
      !occupiedByTank &&
      !occupiedByMine;

    if (isEmptyCell) {
      engine.explosions?.plantMineAt(x, z, {
        neutral: true,
        armTimer: 0.4,
        discovered: true,
        isAirSupport: true,
        airStrikeId,
        zoneX: zoneInfo?.zoneX ?? x,
        zoneZ: zoneInfo?.zoneZ ?? z,
        zoneRadius: zoneInfo?.zoneRadius,
      });
    } else {
      const blastRadius = LAND_MINE.BLAST_RADIUS_CELLS * TILE_SIZE;
      engine.fx?.shockwave?.(x, 0.1, z, 0.35, blastRadius, 0xff5a14, 0.48);
      engine.detonateExplosionAt(
        x,
        z,
        blastRadius,
        LAND_MINE.DAMAGE,
        true,
        null,
        true,
        LAND_MINE.PENETRATION,
        'AIR_MINE',
        airStrikeId
      );
      this.applyFriendlyFireBlast(
        x,
        z,
        blastRadius,
        LAND_MINE.DAMAGE,
        LAND_MINE.PENETRATION,
        ARTILLERY.EDGE_DAMAGE_RATIO
      );
    }
  }

  createAc130ZoneRing(x, z, radius, color = 0x38bdf8) {
    const { engine } = this;
    if (!engine.fxGroup) return null;
    const ringGeo = new THREE.RingGeometry(Math.max(0.2, radius - 0.14), radius, 40);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMesh = new THREE.Mesh(
      ringGeo,
      new THREE.MeshBasicMaterial({
        color,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.6,
      })
    );
    ringMesh.position.set(x, 0.08, z);
    markOwned(ringMesh);
    engine.fxGroup.add(ringMesh);
    return ringMesh;
  }

  createBombMesh() {
    const group = new THREE.Group();
    const oliveMat = new THREE.MeshStandardMaterial({ color: 0x3f4a3c, roughness: 0.5, metalness: 0.55 });
    const bandMat = new THREE.MeshStandardMaterial({ color: 0xf59e0b, roughness: 0.4, metalness: 0.35 });
    const finMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.55, metalness: 0.65 });

    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.16, 0.72, 10), oliveMat);
    body.rotation.x = Math.PI / 2;

    const nose = new THREE.Mesh(new THREE.SphereGeometry(0.18, 10, 8), oliveMat);
    nose.scale.set(1, 1, 1.3);
    nose.position.z = 0.36;

    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.185, 0.185, 0.09, 10), bandMat);
    band.rotation.x = Math.PI / 2;
    band.position.z = 0.24;

    const tailCone = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.26, 10), finMat);
    tailCone.rotation.x = -Math.PI / 2;
    tailCone.position.z = -0.46;

    group.add(body, nose, band, tailCone);

    for (let i = 0; i < 4; i++) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.28, 0.22), finMat);
      const angle = (i * Math.PI) / 2 + Math.PI / 4;
      fin.position.set(Math.cos(angle) * 0.16, Math.sin(angle) * 0.16, -0.44);
      fin.rotation.z = angle + Math.PI / 2;
      group.add(fin);
    }

    markOwned(group);
    return group;
  }

  /** Clones the Blender-exported strategic jet bomber GLB rig. */
  createBomberMesh() {
    const rig = this.cloneGlbRig('bomber');
    if (rig && AIRCRAFT_CONFIGS.STRATEGIC_BOMBER.scale !== 1) {
      rig.scale.setScalar(AIRCRAFT_CONFIGS.STRATEGIC_BOMBER.scale);
    }
    return rig;
  }

  /** Clones the Blender-exported AC-130 Spooky gunship GLB rig. */
  createAc130Mesh() {
    const rig = this.cloneGlbRig('ac130');
    if (rig && AIRCRAFT_CONFIGS.AC130_SPOOKY.scale !== 1) {
      rig.scale.setScalar(AIRCRAFT_CONFIGS.AC130_SPOOKY.scale);
    }
    return rig;
  }

  /** Clones the helicopter GLB with allied olive-emerald material tinting and rotor refs. */
  createAlliedHelicopterMesh() {
    const template = this.glbCache.get('helicopter') || this.engine?.helicopterController?.glbTemplate;
    if (!template) {
      this.preloadGlbModels();
      return null;
    }
    const clone = template.clone(true);
    const mainRotors = [];
    const tailRotors = [];
    const alliedTint = new THREE.Color(0x4b7f52);
    const matCache = new Map();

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
      const cloneMat = (mat) => {
        if (!mat) return mat;
        if (matCache.has(mat)) return matCache.get(mat);
        const m = mat.clone();
        if (m.color) m.color.lerp(alliedTint, 0.42);
        if (m.emissive && m.emissive.r === 0 && m.emissive.g === 0 && m.emissive.b === 0) {
          m.emissive.setHex(0x0b261c);
          m.emissiveIntensity = 0.25;
        }
        markMaterialOwned(m);
        matCache.set(mat, m);
        return m;
      };
      node.material = Array.isArray(node.material)
        ? node.material.map(cloneMat)
        : cloneMat(node.material);
    });
    clone.userData.mainRotors = mainRotors;
    clone.userData.tailRotors = tailRotors;
    const scale = AIRCRAFT_CONFIGS.ALLIED_HELICOPTER.scale ?? 1;
    if (scale !== 1) clone.scale.setScalar(scale);
    return clone;
  }

  spinHelicopterRotors(mesh, dt) {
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

  createThermobaricMissileMesh() {
    const group = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.4, metalness: 0.65 });
    const warheadMat = new THREE.MeshStandardMaterial({
      color: 0xea580c,
      emissive: 0x7c2d12,
      emissiveIntensity: 0.45,
      roughness: 0.35,
      metalness: 0.4,
    });
    const finMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, roughness: 0.5, metalness: 0.7 });
    const nozzleMat = new THREE.MeshBasicMaterial({ color: 0xff6b1a });

    const body = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 1.15, 12), bodyMat);
    body.rotation.x = Math.PI / 2;

    const cone = new THREE.Mesh(new THREE.ConeGeometry(0.16, 0.42, 12), warheadMat);
    cone.rotation.x = Math.PI / 2;
    cone.position.z = 0.78;

    const band = new THREE.Mesh(new THREE.CylinderGeometry(0.168, 0.168, 0.14, 12), warheadMat);
    band.rotation.x = Math.PI / 2;
    band.position.z = 0.42;

    const nozzle = new THREE.Mesh(new THREE.ConeGeometry(0.13, 0.28, 10), nozzleMat);
    nozzle.rotation.x = -Math.PI / 2;
    nozzle.position.z = -0.68;

    group.add(body, cone, band, nozzle);

    for (let i = 0; i < 4; i++) {
      const fin = new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.34, 0.28), finMat);
      const angle = (i * Math.PI) / 2 + Math.PI / 4;
      fin.position.set(Math.cos(angle) * 0.2, Math.sin(angle) * 0.2, -0.42);
      fin.rotation.z = angle + Math.PI / 2;
      group.add(fin);
    }

    markOwned(group);
    return group;
  }

  /** Clones the Blender-exported tactical repair quadrotor GLB rig. */
  createRepairDroneMesh() {
    if (!this.engine.fxGroup) return null;
    const rig = this.cloneGlbRig('repairDrone');
    if (rig && DRONE_CONFIGS.REPAIR_DRONE.scale !== 1) {
      rig.scale.setScalar(DRONE_CONFIGS.REPAIR_DRONE.scale);
    }
    return rig;
  }

  disposeMissionVisuals(m) {
    const { engine } = this;
    if (m.engineSound) {
      sound.stopAircraftLoop(m.engineSound);
      m.engineSound = null;
    }
    if (m.mesh) {
      engine.fxGroup?.remove?.(m.mesh);
      disposeOwned(m.mesh);
      m.mesh = null;
    }
    if (m.ringMesh) {
      engine.fxGroup?.remove?.(m.ringMesh);
      disposeOwned(m.ringMesh);
      m.ringMesh = null;
    }
    if (m.zoneMesh) {
      engine.fxGroup?.remove?.(m.zoneMesh);
      disposeOwned(m.zoneMesh);
      m.zoneMesh = null;
    }
  }

  clear() {
    const { engine } = this;
    this.removeReticle();
    engine.airSupportTargeting = null;
    engine.airSupportPrePauseStatus = null;
    engine.airCamTarget = null;
    engine.airStrikeCooldown = 0;
    engine.airRepairCooldown = 0;
    for (const m of engine.airSupportMissions || []) {
      // A bomber that simply leaves keeps its flyby tail; only teardown cuts it
      sound.stopJetFlyby(m.flybySound);
      this.disposeMissionVisuals(m);
    }
    engine.airSupportMissions = [];
  }

  dispose() {
    this.clear();
    this.preloadToken = null;
    this.preloadPromise = null;
    if (this.warmupGroup) {
      disposeOwned(this.warmupGroup);
      this.warmupGroup = null;
    }
    const disposedMats = new Set();
    const disposedTex = new Set();
    for (const scene of this.glbCache.values()) {
      scene.traverse((node) => {
        if (!node.isMesh) return;
        node.geometry?.dispose?.();
        const mats = Array.isArray(node.material) ? node.material : [node.material];
        for (const mat of mats) {
          if (!mat || disposedMats.has(mat)) continue;
          disposedMats.add(mat);
          for (const val of Object.values(mat)) {
            if (val?.isTexture && !disposedTex.has(val)) {
              disposedTex.add(val);
              val.dispose();
            }
          }
          mat.dispose();
        }
      });
    }
    this.glbCache.clear();
  }
}
