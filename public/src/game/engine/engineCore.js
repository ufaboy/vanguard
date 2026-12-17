import { tickStationRecovery } from './repair-stations.js';
import { updateRepairStations, clearRepairStations } from '../render/repair-stations.js';
import { BoxPowerUpPool } from '../terrains/boxes-loot.js';
import { applyGroundSurfaceFinish } from '../terrains/ground-finish.js';
import { setLiteShading } from '../render/lite-shading.js';
import { createGroundSplatAtlas, GroundSplatMap } from '../terrains/ground-splat.js';
import { normalizeComponentDamage, effectiveUpgradeTiers } from '../../sim/component-damage.js';
import { createBattleMedalTracker } from '../../sim/medals.js';
/** Core Three.js WebGL game loop, combat physics, and simulation. */

import { isCampaignMissionUnlocked } from '../campaign.js';
import {
  DEFAULT_DIFFICULTY,
  isHardModeDifficulty,
  normalizeDifficulty,
} from '../difficulty.js';
import * as THREE from 'three';
import { CargoServices } from './cargo-services.js';
import { WaveDirector } from './wave-director.js';
import { AiDebugOverlay } from './ai-debug-overlay.js';
import { getHqBonuses, normalizeHqTree } from '../../sim/hq-tree.js';
import { GarageOps } from './garage-ops.js';
import { PerfMonitor } from './perfMonitor.js';
import { ScenarioRuntime } from '../scenario-runtime/runtime.js';
import { ScenarioHost } from './scenario-host.js';
import { BossCombat } from './boss-combat.js';
import { DefenseTurretsController } from './defense-turrets.js';
import { ShipController } from './ship-controller.js';
import { TrainController } from './trains-controller.js';
import { buildHudSnapshot } from './hud-snapshot.js';
import { ForestFireController } from '../terrains/forest-fire.js';
import { ProfileSaveController } from './profile-save.js';
import { PowerupsController } from './powerups-controller.js';
import { AirSupportController } from './air-support-controller.js';
import { HelicopterController } from './helicopter-controller.js';
import { WreckController } from './wreck-controller.js';
import { ReconDroneController } from './recon-drone-controller.js';
import { TacticalPipController, isDesktopPipViewport } from './tactical-pip.js';
import { DEFAULT_CAMERA_AZIMUTH, InputCameraController } from './input-camera.js';
import { PhysicsController } from './physics.js';
import { ExplosionsController } from './explosions.js';
import { TerrainDestructionController } from './terrain-destruction.js';
import { SectorLoaderController, getSectorEnemyClasses, sectorLandmarkKinds } from './sector-loader.js';
import { ProjectilesController } from './projectiles.js';
import { EnemySpawnerController } from './enemy-spawner.js';
import { EnemyCombatController } from './enemy-combat.js';
import { PlayerController } from './player-controller.js';
import { EnemyAiController } from './enemy-ai.js';
import {
  computeFrameInterval,
  createVictoryCinematics,
  stepVictoryCinematics,
} from './victory-cinematics.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  TITAN,
  CANNON_AMMO,
  MISSILE,
  POWERUP_TYPES,
  PROJECTILE_BALLISTICS,
  TANK_RIDE_HEIGHT,
} from '../constants.js';
import { computeBallisticMaxRange } from '../../sim/ballistics.js';
import { GameStatus, TileType } from '../types.js';
import { PLAYER_TANK_CONFIG } from '../vehicles/tanks.js';
import {
  GRID_SIZE,
  SECTORS,
  TILE_SIZE,
} from '../levels.js';
import { ModelFactory } from '../render/models.js';
import { TileBatcher } from '../render/tile-batcher.js';
import { autoDisposeOwned, disposeOwned } from '../render/dispose.js';
import { FxSystem, createProjectileVisual } from '../effects/index.js';
import { sound } from '../sound.js';
import { analyticsManager } from '../../app/analyticsManager.js';
import { ARMOR_PANEL_CATALOG, TERRAIN_SURFACES } from '../../sim/catalog.js';
import { createRepairKitState, createTankSubsystems } from '../../sim/subsystems.js';
import { getSafeStorage, resolveAssembledTank, SaveRepository } from '../../sim/garage.js';
import { settleScenarioAttempt } from '../../sim/progression.js';
import { t } from '../../i18n/index.js';

/** Upper bound for the loading-screen shader warmup; past it the mission starts anyway. */
const SCENE_PREWARM_TIMEOUT_MS = 12000;

/**
 * Graphics quality presets. Pixel ratio, shadows, IBL, lite shading and particle budget apply
 * immediately. Low is the tablet / weak-GPU preset: besides dropping shadows and IBL it compiles
 * the decorative surface finishes without their noise (`liteShading`), drops the rim light and
 * lowers the 3D render resolution while frames run late (`dynamicResolution`).
 */
export const QUALITY_PRESETS = Object.freeze({
  low: {
    label: 'Low', pixelRatio: 1, shadows: false, fx: 0.45, antialias: false, physicalWater: false, envLighting: false,
    liteShading: true, dynamicResolution: true,
  },
  medium: { label: 'Medium', pixelRatio: 1.5, shadows: true, shadowMapSize: 1024, fx: 0.8, antialias: true, physicalWater: false, envLighting: true },
  high: { label: 'High', pixelRatio: 2, shadows: true, shadowMapSize: 2048, fx: 1, antialias: true, physicalWater: true, envLighting: true },
});
/**
 * Dynamic resolution (presets with `dynamicResolution`): every WINDOW_SEC the average frame time is
 * compared with the frame-rate target. Late frames lower the 3D render scale by STEP_DOWN (down to
 * MIN_SCALE); after GOOD_WINDOWS on-time windows it rises by STEP_UP. If a step down does not speed
 * frames up, the bottleneck is not the GPU fill rate and the scale is restored and left alone.
 * The HUD is DOM and stays sharp.
 *
 * Resizing the canvas clears it, so a new scale is applied at the start of the next frame, right
 * before it is drawn (resizing after the draw presents a black frame). The window after a change
 * is discarded: it contains the buffer reallocation, not the steady frame time.
 */
const DYNAMIC_RESOLUTION = Object.freeze({
  WINDOW_SEC: 1.5,
  MIN_SCALE: 0.6,
  STEP_DOWN: 0.1,
  STEP_UP: 0.05,
  GOOD_WINDOWS: 3,
  LATE_FACTOR: 1.2,
  ON_TIME_FACTOR: 1.08,
  NO_GAIN_RATIO: 0.95,
});

/**
 * Hemisphere fill. With image-based lighting the studio environment carries most of the ambient
 * light, so the hemisphere only adds a cool sky tint. Presets without IBL (Low, software GL) get a
 * strong neutral fill instead: it brings the frame to roughly the brightness of Medium / High at the
 * cost of one cheap light, where the PMREM lookups of IBL cost several texture fetches per pixel.
 */
const HEMI_FILL = Object.freeze({
  IBL: { sky: 0x93c5fd, ground: 0x1e293b, intensity: 0.78 },
  NO_IBL: { sky: 0xe8eef5, ground: 0x8a8274, intensity: 7.5 },
});

/** Half-amplitude (radians) of the KAMIKAZE zigzag during its final charge. */

export class TankGameEngine {
  constructor(container, onHudUpdate, options = {}) {
    this.container = container;
    this.quality = QUALITY_PRESETS[options.quality] ? options.quality : 'high';
    this.fpsCap = options.fpsCap ?? 60;
    this.onHudUpdate = onHudUpdate;
    // Gameplay events other systems can listen to without the game logic knowing about them
    this.events = new EventTarget();
    this.events.addEventListener('boss-approach', () => sound.playBossIntro());
    this.events.addEventListener('boss-approach-cancelled', () => sound.stopBossIntro());
    this.scriptedMode = Boolean(options.scriptedMode);
    // Off for Workshop battles and the showcase: never open career or session storage.
    this.persistence = options.persistence !== false;
    /** True on a Workshop attempt (profile 'workshop'): stock tank, temporary credits and no campaign progression. */
    this.workshopRun = false;
    /** Scenario safety net (showcase): damage never takes the player below this share of max HP; 0 = off. */
    this.playerHpFloorRatio = 0;
    /** Scenario override (showcase): rank id used instead of the saved rank, e.g. to unlock every air strike. */
    this.playerRankOverride = null;
    this.onBeforeStep = typeof options.onBeforeStep === 'function' ? options.onBeforeStep : null;
    /** Application lookup of the scenario manifest for a map ID (scenarios/registry.js); none in dev tools. */
    this.resolveScenario = typeof options.resolveScenario === 'function' ? options.resolveScenario : null;
    /** Application callback when a scenario-runtime attempt fails; it returns the player to the menu. */
    this.onScenarioError = typeof options.onScenarioError === 'function' ? options.onScenarioError : null;
    /** Engine services behind the Scenario API (zones, enemy handles, cargo, HUD, objectives). */
    this.scenarioHost = new ScenarioHost(this);
    this.scenarioRuntime = new ScenarioRuntime(this.scenarioHost);
    /** Manifest of the scenario running the attempt, or null (the showcase runs none). */
    this.activeScenario = null;
    /** Manifest `rules` of the running scenario (field rearm, victory shot, air-drop kits); {} otherwise. */
    this.modeRules = {};
    /** Live wave of the wave service (wave-director.js), or null. */
    this.waveState = null;
    this.encountersClearedSent = false;
    this.frameId = 0;
    this.isDisposed = false;
    this.perfMonitor = new PerfMonitor(options);

    this.cameraPreset = 'ISOMETRIC';
    this.cameraAzimuth = DEFAULT_CAMERA_AZIMUTH;
    this.targetCameraAzimuth = DEFAULT_CAMERA_AZIMUTH;
    this.missileFpvEnabled = true;
    this.missileFpvHoldTimer = 0;
    this.difficulty = DEFAULT_DIFFICULTY;
    this.activeMissionDifficulty = DEFAULT_DIFFICULTY;
    this.hardMode = false;
    this.aiDebugMode = false;
    this.inspectMode = false;
    this.bridgeSurfaces = [];

    this.frustumSize = 32;
    this.camCurrentLook = new THREE.Vector3(0, 0, 0);
    this.screenShake = 0;

    this.keys = {};
    this.touchMoveX = 0;
    this.touchMoveY = 0;
    this.activeAimPointerId = null;
    this.mouseNdc = new THREE.Vector2(0, 0);
    this.aimWorld = new THREE.Vector3(0, 0, 0);
    this.raycaster = new THREE.Raycaster();
    this.isMouseDown = false;
    /** 'mouse' or 'touch': which pointer set the aim point (touch shots wait for the turret). */
    this.aimPointerType = 'mouse';
    this._pendingTimeouts = new Set();

    this.status = GameStatus.MENU;
    this.currentSectorIndex = 0;
    // Rendered frames and seconds spent in active combat since the mission started (for fps_avg).
    this.fpsSampleFrames = 0;
    this.fpsSampleSec = 0;
    this.upgrades = {
      cannon: 1,
      chassis: 1,
      frame: 1,
      engine: 1,
      armor: 1,
    };

    this.campaignSaveRepo = new SaveRepository(
      'battle_tank_player_save',
      this.getStorage('local')
    );
    this.survivalSaveRepo = new SaveRepository(
      'battle_tank_survival_save',
      this.getStorage('session')
    );
    this.contractSaveRepo = new SaveRepository(
      'battle_tank_contract_save',
      this.getStorage('session')
    );
    this.profileMode = 'campaign';
    this.saveRepo = this.campaignSaveRepo;
    this.playerSave = this.saveRepo.loadPlayerSave();
    this.componentDamage = normalizeComponentDamage();
    this.componentDamageCooldown = 0;
    this.wasDefeated = false;
    this.defeatCinematicsTimer = 0;
    this.victoryCinematicsTimer = 0;
    this.victoryCinematics = null;
    this.playerDeathState = null;
    this.assembledTank = resolveAssembledTank();
    this.subsystems = createTankSubsystems();
    this.repairKitState = createRepairKitState(0, this.getPlayerMaxRepairKitCharges());
    this.playerArmorPanels = {
      SOCKET_ARMOR_FRONT: { ...ARMOR_PANEL_CATALOG.sb_40, integrity: 100, destroyed: false },
      SOCKET_ARMOR_LEFT: { ...ARMOR_PANEL_CATALOG.ekran_b25_left, integrity: 70, destroyed: false },
      SOCKET_ARMOR_RIGHT: { ...ARMOR_PANEL_CATALOG.ekran_b25_right, integrity: 70, destroyed: false },
      SOCKET_ARMOR_TURRET: { ...ARMOR_PANEL_CATALOG.turret_cheek_35, integrity: 85, destroyed: false },
    };
    this.smokeClouds = [];
    this.inSmoke = false;
    this.smokeOwned = false;
    this.smokeCharges = 0;
    this.smokeCooldown = 0;
    this.priorityTargetId = null;
    this.sensorContacts = new Map();
    this.lootContainers = [];
    this.activeMissionRun = null;
    this.lastSettlementSummary = null;
    this.currentSurface = TERRAIN_SURFACES.dirt;
    this.playerForwardSpeed = 0;

    this.playerX = 0;
    this.playerZ = 12;
    this.playerVx = 0;
    this.playerVz = 0;
    this.playerHullAngle = Math.PI;
    this.playerTurretAngle = Math.PI;
    this.playerHp = PLAYER_TANK_CONFIG.base.hp;
    this.playerMaxHp = PLAYER_TANK_CONFIG.base.hp;
    this.playerFireCooldown = 0;
    this.playerMaxFireCooldown = 1.25;
    this.playerRecoil = 0;
    this.playerHitRockX = 0;
    this.playerHitRockZ = 0;
    this.playerBarrelRecoils = [0, 0];
    this.playerSalvoShot = 0;
    this.playerSalvoResetTimer = 0;
    this.playerFlashTimer = 0;

    this.apsOwned = false;
    this.atgmOwned = false;
    this.apsAmmo = [0, 0, 0, 0];
    this.apsRearmTimer = 0;
    this.missileAmmo = 0;
    this.cannonAmmo = CANNON_AMMO.START_ROUNDS;
    this.cannonBaseRearmTimer = 0;
    this.missileBaseRearmTimer = 0;
    this.apsBaseRearmTimer = 0;
    this.missileCooldown = 0;
    this.reconDroneOwned = false;
    this.reconDroneCooldown = 0;
    this.reconDroneActiveTimer = 0;
    this.reconDroneMission = null;
    this.repairKitCount = 1;
    this.empTimer = 0;
    this.repairStations = [];
    this.serviceStation = null;
    this.inBaseRepairZone = false;
    this.isGarageOpen = false;
    this.isGaragePaused = false;
    this.isAdPaused = false;
    this.creditsEarnedThisMission = 0;
    this.temporaryCredits = 0;
    this.preBattleUpgrades = null;
    this.preBattleHqTree = null;
    this.preBattleReconDroneOwned = false;
    this.baseAlive = true;
    this.baseHp = 1;
    this.baseMaxHp = 1;
    this.baseLandmarkMesh = null;
    this.landmarkColliders = [];
    this.enemyBaseAlive = false;
    this._enemyBaseCell = null;
    this.inForest = false;
    this.inSmoke = false;
    this.onIce = false;

    this.grid = [];
    this.componentWaterEgress = false;

    this.mapGroup = new THREE.Group();
    this.tileBatcher = new TileBatcher(this.mapGroup);
    this.sceneOccluded = false;
    this.entityGroup = new THREE.Group();
    this.fxGroup = new THREE.Group();
    autoDisposeOwned(this.mapGroup);
    autoDisposeOwned(this.entityGroup);
    autoDisposeOwned(this.fxGroup);

    this.enemies = [];
    this.enemyHelicopters = [];
    this.projectiles = [];
    this.mines = [];
    this.mineZones = [];
    this.mineProximity = null;
    this.lasers = [];
    this.hazardZones = [];
    this.airSupportMissions = [];
    this.airSupportTargeting = null;
    this.airSupportPrePauseStatus = null;
    this.airCamTarget = null;
    this.airStrikeCooldown = 0;
    this.airRepairCooldown = 0;
    this.burningForests = [];
    this.burningOilCells = [];
    this.enemySpawner.clearPendingTimeouts();
    this.pendingBarrelExplosions = [];
    this.particles = [];
    this.powerUps = [];
    this.boxPowerUpPool = new BoxPowerUpPool();

    this.nextEnemyId = 1;
    this.enemiesRemainingToSpawn = 0;
    this._inUpdateStep = false;
    this._hudDirty = false;
    this.spawnTimer = 0;
    this.bossSpawned = false;
    this.bossApproach = null;
    this.statusBannerTimer = 0;
    this.statusMessage = null;

    this.kills = 0;
    this.blocksDestroyed = 0;
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.medalTracker = createBattleMedalTracker();
    this.hudSyncAccumulator = 0;

    this.profileSave.loadSavedProgress();
    this.recomputePlayerStats(false);

    this.isSoftwareGl = (() => {
      const gl = document.createElement('canvas').getContext('webgl2');
      if (!gl) return true;
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    })();
    analyticsManager.trackEvent('webgl_profile', {
      is_software_gl: this.isSoftwareGl,
      quality: this.quality,
      fps_cap: this.fpsCap,
    });

    const initialPreset = QUALITY_PRESETS[this.quality];
    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && initialPreset.antialias,
      powerPreference: 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.12;
    this.renderer.setPixelRatio(
      this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, initialPreset.pixelRatio)
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl && initialPreset.shadows;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.setSize(
      container.clientWidth || window.innerWidth,
      container.clientHeight || window.innerHeight
    );

    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x0b1120);
    this.scene.fog = new THREE.FogExp2(0x0b1120, 0.012);

    this._envTexture = null;
    this._sectorEnv = null;
    this.envTint = null;
    if (initialPreset.envLighting) {
      this.scene.environment = this._getBattlefieldEnvTexture();
    }

    const aspect =
      (container.clientWidth || window.innerWidth) /
      (container.clientHeight || window.innerHeight);
    this.camera = new THREE.OrthographicCamera(
      (-this.frustumSize * aspect) / 2,
      (this.frustumSize * aspect) / 2,
      this.frustumSize / 2,
      -this.frustumSize / 2,
      0.1,
      300
    );
    this.camera.position.set(28, 34, 28);
    this.camera.lookAt(0, 0, 0);
    this.fpvCamera = new THREE.PerspectiveCamera(MISSILE.FPV_FOV, aspect, 0.15, 250);
    this.pipCamera = new THREE.PerspectiveCamera(MISSILE.PIP_FOV, 16 / 9, 0.1, 250);
    this.tacticalPip = new TacticalPipController(this);

    this.modelFactory = new ModelFactory(this.renderer, this.isSoftwareGl, options.pregenerated);
    this.modelFactory.onConcreteModelsReady = () => {
      if (this.isDisposed) return;
      this.mapGroup.traverse(node => {
        if (!node.userData.isConcreteBlock) return;
        const { concreteHp = 1, concreteMaxHp = 1 } = node.userData;
        this.modelFactory.updateConcreteBlockDamage(node, concreteHp, concreteMaxHp);
        this.tileBatcher.markDirty(node);
      });
    };
    this.modelFactory.onBrickModelsReady = () => {
      if (this.isDisposed) return;
      this.mapGroup.traverse(node => {
        if (node.userData.brickHp !== undefined && !node.userData.building) {
          this.modelFactory.updateBrickBlockDamage(node, node.userData.brickHp);
          this.tileBatcher.markDirty(node);
        }
      });
    };
    this.modelFactory.onBuildingModelsReady = () => {
      if (this.isDisposed) return;
      this.mapGroup.traverse(node => {
        const b = node.userData.building;
        if (!b) return;
        this.modelFactory.updateBuildingBlockDamage(node, b.hp, b.maxHp);
        this.tileBatcher.markDirty(node);
      });
    };
    this.setupLighting();
    this.fx = new FxSystem({
      lowQuality: this.isSoftwareGl,
      light: this.explosionLight,
      getGroundHeight: (x, z) => this.getGroundHeightAt(x, z),
    });
    this.applyQuality();
    this.setupStaticEnvironment();
    this.setupAimReticle();

    this.scene.add(this.mapGroup);
    this.scene.add(this.tileBatcher.root);
    this.scene.add(this.entityGroup);
    this.scene.add(this.fxGroup);
    this.scene.add(this.fx.root);

    if (!options.deferInitialLoad) {
      this.loadSector(0, false);
    } else {
      this.sector = SECTORS[0];
    }

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
      this.warmupEffectShaders();
      this.modelFactory.onModelReady = (model) => this.warmupTankShaders(model);
    }

    this.inputCamera.bindEvents();
    this.clock = new THREE.Timer();
    this.clock.connect(document);
    this.emitHudUpdate();
    this.startLoop();
  }

  get profileSave() {
    return (this._profileSave ||= new ProfileSaveController(this));
  }

  /** Browser storage for saves ('local' | 'session'), or null when persistence is off. */
  getStorage(kind) {
    return this.persistence ? getSafeStorage(kind) : null;
  }

  saveProgress() {
    this.profileSave.saveProgress();
  }

  syncCampaignCredits() {
    this.profileSave.syncCampaignCredits();
  }

  setProfileMode(mode = 'campaign', options = {}) {
    this.profileSave.setProfileMode(mode, options);
  }

  applyUpgrades(newUpgrades) {
    this.profileSave.applyUpgrades(newUpgrades);
  }

  waitForSectorModels(sectorIdx) {
    const sector = SECTORS[sectorIdx];
    return this.modelFactory.waitForModels(getSectorEnemyClasses(sector, this.resolveScenario?.(sector)), {
      landmarks: sectorLandmarkKinds(sector),
      structures: sector.structures,
      ships: sector.ships?.length > 0,
    });
  }

  startSector(sectorIdx) {
    this.fpsSampleFrames = 0;
    this.fpsSampleSec = 0;
    // A new map may load the GPU differently: re-measure, but start from the scale that fit last time.
    const keptScale = this.resolutionScale ?? 1;
    this.resetDynamicResolution();
    this.resolutionScale = keptScale;
    return this.startMission(sectorIdx);
  }

  /**
   * Starts a sector behind the loading screen: the simulation and rendering stay on hold
   * (`isWarmingUp`, also reported to the HUD so the loader stays up) until every shader of
   * the freshly built map is compiled and its textures are on the GPU. Without this the
   * first combat frame compiles the whole map synchronously (seconds on ANGLE / D3D).
   */
  async startSectorWarm(sectorIdx, { onStage } = {}) {
    this.isWarmingUp = true;
    try {
      onStage?.('sector');
      if (!await this.startSector(sectorIdx)) return false;
      if (!this.isSoftwareGl) {
        onStage?.('shaders');
        await this.prewarmScene();
      }
      if (this.isDisposed || this.status !== GameStatus.PLAYING) return false;
      onStage?.('ready');
      return true;
    } finally {
      this.isWarmingUp = false;
      this.emitHudUpdate();
    }
  }

  /** Compiles every scene program (including instanced tiles and shadow depth) and uploads scene textures. */
  async prewarmScene() {
    if (this.isDisposed) return;
    // Tiles reach the scene as InstancedMeshes only after the batcher syncs.
    this.tileBatcher.sync();
    const camera = this.getActiveCamera();
    const timeout = new Promise((resolve) => setTimeout(resolve, SCENE_PREWARM_TIMEOUT_MS));
    await Promise.race([this.renderer.compileAsync(this.scene, camera).catch(() => {}), timeout]);
    if (this.isDisposed) return;

    const seen = new Set();
    this.scene.traverse((node) => {
      if (!node.material) return;
      for (const material of Array.isArray(node.material) ? node.material : [node.material]) {
        for (const value of Object.values(material)) {
          if (value?.isTexture && !seen.has(value)) {
            seen.add(value);
            this.renderer.initTexture(value);
          }
        }
      }
    });
    // One hidden frame compiles the shadow-depth programs, which compile() skips.
    this.renderer.render(this.scene, camera);
  }

  /** Average frame rate during combat since the mission started, or undefined below 1 s of data. */
  getAverageFps() {
    if (this.fpsSampleSec < 1) return undefined;
    return Math.round(this.fpsSampleFrames / this.fpsSampleSec);
  }

  setCameraPreset(preset) {
    this.inspectMode = false;
    this.cycleCameraPreset(preset);
  }

  setCameraZoom(zoom) {
    if (typeof zoom !== 'number' || !Number.isFinite(zoom)) return;
    this.frustumSize = THREE.MathUtils.clamp(zoom, 14, 46);
    this.handleResize?.();
  }

  /** Switches the graphics quality preset (see QUALITY_PRESETS). */
  setQuality(quality) {
    if (!QUALITY_PRESETS[quality] || quality === this.quality) return;
    this.quality = quality;
    this.applyQuality();
  }

  /** Lazily generates and caches the neutral PMREM environment (garage interior, menus). */
  _getEnvTexture() {
    if (!this._envTexture) this._envTexture = this._bakeRoomEnvironment(null);
    return this._envTexture;
  }

  /** Environment the garage stage is built with: neutral studio light, or none on presets without IBL. */
  getGarageEnvironment() {
    return QUALITY_PRESETS[this.quality]?.envLighting ? this._getEnvTexture() : null;
  }

  /**
   * Bakes the studio room into a PMREM texture. With a tint, the room walls take a lifted, desaturated
   * version of the sector sky so metal and paint reflect the mission's atmosphere instead of a grey
   * room. One bake per sector load; nothing changes per frame.
   */
  _bakeRoomEnvironment(tintHex) {
    const room = new RoomEnvironment();
    if (tintHex != null) {
      const sky = new THREE.Color(tintHex);
      const hsl = sky.getHSL({});
      sky.setHSL(hsl.h, Math.min(hsl.s, 0.35), 0.72);
      const wall = new THREE.Color(0xffffff).lerp(sky, 0.55);
      room.traverse((node) => {
        const mat = node.material;
        if (node.isMesh && mat?.isMeshStandardMaterial) mat.color.copy(wall);
      });
    }
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    const texture = pmremGenerator.fromScene(room, 0.04).texture;
    pmremGenerator.dispose();
    room.dispose();
    return texture;
  }

  /** Sector-tinted environment for the battlefield; falls back to the neutral room without a tint. */
  _getBattlefieldEnvTexture() {
    if (this.envTint == null) return this._getEnvTexture();
    if (this._sectorEnv?.tint !== this.envTint) {
      this._sectorEnv?.texture.dispose();
      this._sectorEnv = { tint: this.envTint, texture: this._bakeRoomEnvironment(this.envTint) };
    }
    return this._sectorEnv.texture;
  }

  /** Tints image-based lighting with the sector sky (fog) colour; called on every sector load. */
  setEnvironmentTint(hex) {
    this.envTint = hex;
    if (QUALITY_PRESETS[this.quality]?.envLighting) this.scene.environment = this._getBattlefieldEnvTexture();
  }

  /** Applies the preset pixel ratio times the dynamic resolution scale. */
  applyPixelRatio() {
    const preset = QUALITY_PRESETS[this.quality];
    const base = this.isSoftwareGl ? 1 : Math.min(window.devicePixelRatio || 1, preset.pixelRatio);
    const scale = preset.dynamicResolution && !this.isSoftwareGl ? this.resolutionScale : 1;
    const pixelRatio = base * scale;
    if (this.renderer.getPixelRatio() !== pixelRatio) this.renderer.setPixelRatio(pixelRatio);
  }

  /** Starts dynamic resolution over at full scale (new preset or new mission). */
  resetDynamicResolution() {
    this.resolutionScale = 1;
    this.dynamicResolution = { sec: 0, frames: 0, good: 0, lastMs: 0, lastStep: null, prevScale: 1, ceiling: 1, frozen: false, settle: false };
    this.pixelRatioDirty = false;
  }

  /** Feeds one presented frame into dynamic resolution (see DYNAMIC_RESOLUTION). */
  updateDynamicResolution(rawDelta) {
    if (this.isSoftwareGl || !QUALITY_PRESETS[this.quality]?.dynamicResolution) return;
    const dr = this.dynamicResolution;
    if (!dr || dr.frozen || !(rawDelta > 0) || rawDelta > 0.25) return;
    dr.sec += rawDelta;
    dr.frames += 1;
    if (dr.sec < DYNAMIC_RESOLUTION.WINDOW_SEC) return;
    const frameMs = (dr.sec / dr.frames) * 1000;
    dr.sec = 0;
    dr.frames = 0;
    if (dr.settle) {
      dr.settle = false;
      return;
    }
    const targetMs = 1000 / (this.fpsCap > 0 ? Math.min(this.fpsCap, 60) : 60);
    const scale = this.resolutionScale;
    let next = scale;
    if (frameMs > targetMs * DYNAMIC_RESOLUTION.LATE_FACTOR) {
      dr.good = 0;
      if (dr.lastStep === 'down' && frameMs > dr.lastMs * DYNAMIC_RESOLUTION.NO_GAIN_RATIO) {
        // Fewer pixels did not help: the frame is CPU- or vertex-bound. Keep the sharper image.
        next = dr.prevScale;
        dr.frozen = true;
      } else if (dr.lastStep === 'up') {
        // The last step up made frames late again: settle one step below it for this mission.
        next = dr.prevScale;
        dr.ceiling = dr.prevScale;
        dr.lastStep = null;
      } else if (scale > DYNAMIC_RESOLUTION.MIN_SCALE) {
        next = Math.max(DYNAMIC_RESOLUTION.MIN_SCALE, scale - DYNAMIC_RESOLUTION.STEP_DOWN);
        dr.lastStep = 'down';
      }
    } else if (frameMs < targetMs * DYNAMIC_RESOLUTION.ON_TIME_FACTOR && scale < dr.ceiling) {
      dr.good += 1;
      dr.lastStep = null;
      if (dr.good >= DYNAMIC_RESOLUTION.GOOD_WINDOWS) {
        dr.good = 0;
        next = Math.min(dr.ceiling, scale + DYNAMIC_RESOLUTION.STEP_UP);
        dr.lastStep = 'up';
      }
    } else {
      dr.lastStep = null;
    }
    dr.lastMs = frameMs;
    if (next !== scale) {
      dr.prevScale = scale;
      dr.settle = true;
      this.resolutionScale = Math.round(next * 100) / 100;
      this.pixelRatioDirty = true;
    }
  }

  applyQuality() {
    const preset = QUALITY_PRESETS[this.quality];
    this.resetDynamicResolution();
    this.applyPixelRatio();

    let recompile = false;
    const shadows = !this.isSoftwareGl && preset.shadows;
    if (this.renderer.shadowMap.enabled !== shadows) {
      this.renderer.shadowMap.enabled = shadows;
      recompile = true;
    }
    if (this.keyLight) this.keyLight.castShadow = shadows;

    // Lite shading: decorative finishes compile without noise; the rim light goes too (one fewer
    // directional light evaluated per pixel), the neutral hemisphere fill (HEMI_FILL) makes up for it.
    const lite = this.isSoftwareGl || Boolean(preset.liteShading);
    if (setLiteShading(lite)) recompile = true;
    if (this.rimLight && this.rimLight.visible === lite) {
      this.rimLight.visible = !lite;
      recompile = true;
    }
    if (recompile) {
      this.scene.traverse((node) => {
        if (!node.material) return;
        (Array.isArray(node.material) ? node.material : [node.material]).forEach((m) => {
          m.needsUpdate = true;
        });
      });
    }

    // The shadow camera spans the whole arena: 1024 px leaves ~11 texels per tile, 2048 px sharpens
    // tank and prop shadows at the cost of one depth-only pass at higher resolution.
    const shadowMapSize = preset.shadowMapSize || 1024;
    const shadow = this.keyLight?.shadow;
    if (shadow && shadow.mapSize.x !== shadowMapSize) {
      shadow.mapSize.set(shadowMapSize, shadowMapSize);
      shadow.map?.dispose();
      shadow.map = null;
    }

    const useEnv = Boolean(preset.envLighting);
    this.scene.environment = useEnv ? this._getBattlefieldEnvTexture() : null;
    if (this.hemiLight) {
      const fill = useEnv ? HEMI_FILL.IBL : HEMI_FILL.NO_IBL;
      this.hemiLight.color.setHex(fill.sky);
      this.hemiLight.groundColor.setHex(fill.ground);
      this.hemiLight.intensity = fill.intensity;
    }
    if (this.explosionLight) this.explosionLight.visible = useEnv;

    const fxScale = this.isSoftwareGl ? Math.min(0.55, preset.fx) : preset.fx;
    if (this.fx) this.fx.q = fxScale;
    this.modelFactory?.setQuality({ physicalWater: preset.physicalWater });
  }

  /**
   * Compiles the shaders of objects that only appear mid-fight: shells, missiles, howitzer
   * shells, mines, power-ups, craters, rubble, scorched sand, mud, every brick damage stage,
   * burning oil and the per-use telegraph / shield / smoke materials.
   * Everything built here stays referenced in `this.shaderWarmup` and is never added to the
   * scene: disposing a material releases its GL program as soon as no other material shares it,
   * so a throwaway warmup would be undone before the first crater or shell needs the program.
   */
  warmupEffectShaders() {
    const mf = this.modelFactory;
    const warm = (this.shaderWarmup ||= { meshes: new THREE.Group(), tiles: new THREE.Group() });
    // Map tiles render through TileBatcher clones on InstancedMeshes (USE_INSTANCING + instance
    // colour), a different program from a plain Mesh, so batched tiles warm up through a private
    // batcher of their own. Its emptied batches are kept, so the programs stay referenced.
    warm.batcher ||= new TileBatcher(warm.tiles);
    const compile = (root) => this.renderer.compileAsync(root, this.camera, this.scene).catch(() => {});
    const addTile = (tile) => {
      // Batched tiles go to the batcher source; plain ones (burning oil rig) compile as is.
      if (tile) (tile.userData.batchTile ? warm.tiles : warm.meshes).add(tile);
    };

    const { meshes } = warm;
    meshes.add(mf.createLandMineMesh());
    for (const type of Object.keys(POWERUP_TYPES)) meshes.add(mf.createPowerUpMesh(type));
    meshes.add(createProjectileVisual(0xffb030, {}));

    // Effect materials created and disposed per use (artillery target ring / fill and the
    // inferno ram beam, the boss phase shield, smoke puffs, cook-off glow). These templates
    // share their program parameters and keep those programs alive between uses.
    const quad = new THREE.PlaneGeometry(1, 1);
    for (const material of [
      new THREE.MeshBasicMaterial({ transparent: true, side: THREE.DoubleSide, depthWrite: false }),
      new THREE.MeshBasicMaterial({ transparent: true, wireframe: true, depthWrite: false }),
      new THREE.MeshStandardMaterial({ transparent: true, depthWrite: false }),
      new THREE.MeshStandardMaterial({ emissive: 0xff3300 }),
    ]) {
      meshes.add(new THREE.Mesh(quad, material));
    }

    // Destruction tiles (shared cached materials owned by the model factory).
    mf.prewarmCombatAssets?.();
    addTile(mf.createCraterBlock?.(0, 0));
    addTile(mf.createRubbleBlock?.('house1'));
    addTile(mf.createRubbleBlock?.('house2'));
    if (mf.oilFireBedMat && mf.oilFlameSheetMat && mf.oilBoilRingMat) {
      const oil = new THREE.Group();
      mf.attachOilBurnRig(oil);
      meshes.add(oil);
    }
    warm.batcher.sync();

    // Missile and howitzer shell visuals use cached shared resources (dynamic import keeps this
    // warmup self-contained; the module is already loaded, so it resolves immediately).
    const visuals = import('../effects/index.js').then((fxModule) => {
      for (const style of ['player', 'enemy']) {
        meshes.add(fxModule.createMissileVisual(style));
        meshes.add(fxModule.createArtilleryShellVisual(style));
      }
    }).catch(() => {});

    visuals.then(() => {
      if (this.isDisposed) return;
      compile(meshes);
      compile(warm.batcher.root);
      compile(this.fx.root);
    });

    // Every brick damage stage has its own program (`brick-finish-v4-<damage>`). The Blender
    // bricks load asynchronously, so the stages are built once the real brick path is known.
    Promise.resolve(mf.brickModelsPromise)
      .catch(() => false)
      .then(() => {
        if (this.isDisposed || warm.bricksWarmed) return;
        warm.bricksWarmed = true;
        for (let hp = 0; hp <= 4; hp++) {
          const brick = mf.createBrickBlock?.();
          if (!brick?.group) continue;
          mf.updateBrickBlockDamage(brick.group, hp);
          addTile(brick.group);
        }
        warm.batcher.sync();
        compile(warm.batcher.root);
      });
  }

  /** Compiles a freshly loaded tank model's shaders on a throwaway rig (see onModelReady). */
  warmupTankShaders(model) {
    if (this.isDisposed) return Promise.resolve();
    // The radar GLB is a player attachment, not an enemy class: warm the player rig for it.
    const isPlayerModel = model === 'player' || model === 'player_radar';
    const rig = isPlayerModel ? this.playerRig : this.modelFactory.createEnemyTank(model);
    if (!rig) return Promise.resolve();
    let warmRoot = rig.root;
    if (!isPlayerModel) {
      // Hard-mode fog of war fades enemies in with transparent materials, a separate shader
      // variant: compile it on a second rig, or each class's first reveal compiles in battle.
      const fadeRig = this.modelFactory.createEnemyTank(model);
      if (fadeRig?.fadeMaterials?.length) {
        for (const mat of fadeRig.fadeMaterials) mat.transparent = true;
        warmRoot = new THREE.Group();
        warmRoot.add(rig.root, fadeRig.root);
      }
    }
    const warmup = this.renderer
      .compileAsync(warmRoot, this.camera, this.scene)
      .then(() => {
        if (this.isDisposed) return;
        // Upload the rig's textures now so its first on-screen frame does not.
        const textures = new Set();
        warmRoot.traverse((node) => {
          const mats = Array.isArray(node.material) ? node.material : [node.material];
          for (const mat of mats) {
            if (!mat) continue;
            for (const tex of [mat.map, mat.normalMap, mat.roughnessMap, mat.metalnessMap, mat.emissiveMap]) {
              if (tex?.isTexture) textures.add(tex);
            }
          }
        });
        textures.forEach((tex) => this.renderer.initTexture(tex));
      })
      .catch(() => {});
    if (!isPlayerModel) {
      // Keep the warm rigs (off-scene) until this class is warmed again: disposing their
      // per-rig materials would release the freshly compiled programs (three.js frees a
      // program once no material uses it) and the first real spawn would recompile.
      const keepAlive = (this._tankWarmupRigs ||= new Map());
      const previous = keepAlive.get(model);
      if (previous && previous !== warmRoot) disposeOwned(previous);
      keepAlive.set(model, warmRoot);
    }
    // Read by WaveDirector.preloadClasses to hold a wave until its models are warm.
    (this._tankWarmupPromises ||= new Map()).set(model, warmup);
    return warmup;
  }

  setMissileFpvEnabled(enabled) {
    this.missileFpvEnabled = Boolean(enabled);
    if (!this.missileFpvEnabled) {
      this.missileFpvHoldTimer = 0;
    }
  }

  setDifficulty(level) {
    const normalized = normalizeDifficulty(level, this.hardMode);
    this.difficulty = normalized;
    // Difficulty is locked once a mission has started; only update active hardMode in MENU.
    if (this.status === GameStatus.MENU) {
      this.hardMode = isHardModeDifficulty(normalized);
    }
  }

  setHardMode(enabled) {
    this.setDifficulty(enabled ? 'hard' : 'normal');
  }

  getActiveVictoryFpvShot() {
    if (!Array.isArray(this.projectiles)) return null;
    for (let i = this.projectiles.length - 1; i >= 0; i -= 1) {
      const p = this.projectiles[i];
      if (p?.fromPlayer && p?.isVictoryFpvShot) return p;
    }
    return null;
  }

  getActivePlayerAtgm() {
    if (!Array.isArray(this.projectiles)) return null;
    for (let i = this.projectiles.length - 1; i >= 0; i -= 1) {
      const p = this.projectiles[i];
      if (p?.fromPlayer && p?.isMissile && !p?.isVictoryFpvShot && !p?.isAirSupport) return p;
    }
    return null;
  }

  isVictoryFpvActive() {
    return (
      Boolean(this.missileFpvEnabled) &&
      this.status === GameStatus.PLAYING &&
      !this.isGarageOpen &&
      !this.inspectMode &&
      !this.airSupportTargeting &&
      Boolean(this.getActiveVictoryFpvShot() || this.missileFpvHoldTimer > 0)
    );
  }

  isMissileFpvActive() {
    return this.isVictoryFpvActive();
  }

  isMissilePipActive() {
    return (
      isDesktopPipViewport() &&
      Boolean(this.missileFpvEnabled) &&
      this.status === GameStatus.PLAYING &&
      !this.isGarageOpen &&
      !this.inspectMode &&
      !this.airSupportTargeting &&
      !this.isVictoryFpvActive() &&
      Boolean(this.tacticalPip?.hasActiveFeed())
    );
  }

  getActiveCamera() {
    return this.isVictoryFpvActive() && this.fpvCamera ? this.fpvCamera : this.camera;
  }

  /** Slow-motion time scale while riding the final victory shell in fullscreen FPV chase cam. */
  getTimeScale() {
    if (!this.isVictoryFpvActive()) return 1;
    const activeProj = this.getActiveVictoryFpvShot();
    if (activeProj && activeProj.isVictoryFpvShot && !activeProj.isMissile) {
      return MISSILE.FPV_VICTORY_SHELL_TIME_SCALE;
    }
    return MISSILE.FPV_TIME_SCALE;
  }

  hideMissilePip() {
    this.tacticalPip?.hide();
  }

  renderMissilePip() {
    this.tacticalPip?.render();
  }

  /** Frame-rate cap in fps (0 = unlimited, follow the display refresh rate). */
  setFpsCap(fps) {
    this.fpsCap = Math.max(0, Number(fps) || 0);
  }

  /** Minimum time between rendered frames in ms (0 = render every display refresh). */
  getFrameInterval() {
    return computeFrameInterval(this);
  }

  /** The UI reports whether an opaque screen fully hides the 3D canvas. */
  setSceneOccluded(occluded) {
    this.sceneOccluded = Boolean(occluded);
  }

  setInspectMode(enabled) {
    const next = Boolean(enabled);
    if (next === this.inspectMode) return;
    this.inspectMode = next;
    if (this.inspectMode) {
      this._preInspectFrustumSize = this.frustumSize;
      this.frustumSize = 11.5;
      this.handleResize?.();
    } else {
      this.frustumSize = this._preInspectFrustumSize || this.frustumSize;
      this._preInspectFrustumSize = null;
      this.handleResize?.();
    }
  }

  get effectiveUpgrades() {
    return effectiveUpgradeTiers(this.upgrades, this.componentDamage);
  }

  recomputePlayerStats(preserveRatio = true) { this.playerController.recomputePlayerStats(preserveRatio); }

  getPlayerMaxCannonAmmo() { return this.playerController.getPlayerMaxCannonAmmo(); }

  getPlayerMaxApsAmmo() { return this.playerController.getPlayerMaxApsAmmo(); }

  getPlayerMaxMissileAmmo() { return this.playerController.getPlayerMaxMissileAmmo(); }

  getPlayerMaxRepairKitCharges() { return this.playerController.getPlayerMaxRepairKitCharges(); }

  getPlayerMaxSmokeCharges() { return this.playerController.getPlayerMaxSmokeCharges(); }

  addApsRounds(count) { this.playerController.addApsRounds(count); }

  syncApsVisuals() { this.playerController.syncApsVisuals(); }

  setupLighting() {
    this.hemiLight = new THREE.HemisphereLight(HEMI_FILL.IBL.sky, HEMI_FILL.IBL.ground, HEMI_FILL.IBL.intensity);
    this.hemiLight.position.set(0, 60, 0);
    this.scene.add(this.hemiLight);

    this.keyLight = new THREE.DirectionalLight(0xfffbeb, 1.65);
    this.keyLight.position.set(36, 56, 30);
    this.keyLight.castShadow = !this.isSoftwareGl;
    this.keyLight.shadow.mapSize.width = 1024;
    this.keyLight.shadow.mapSize.height = 1024;
    const d = 44;
    this.keyLight.shadow.camera.left = -d;
    this.keyLight.shadow.camera.right = d;
    this.keyLight.shadow.camera.top = d;
    this.keyLight.shadow.camera.bottom = -d;
    this.keyLight.shadow.camera.near = 5;
    this.keyLight.shadow.camera.far = 160;
    this.keyLight.shadow.bias = -0.0005;
    this.keyLight.shadow.normalBias = 0.02;
    this.scene.add(this.keyLight);

    this.rimLight = new THREE.DirectionalLight(0x38bdf8, 0.65);
    this.rimLight.position.set(-38, 30, -34);
    this.scene.add(this.rimLight);

    this.explosionLight = new THREE.PointLight(0xf97316, 0, 20, 2);
    this.explosionLight.position.set(0, 2.5, 0);
    this.scene.add(this.explosionLight);
  }

  setupStaticEnvironment() {
    const arenaSpan = GRID_SIZE * TILE_SIZE;
    this.groundSplatAtlas = createGroundSplatAtlas({
      anisotropy: Math.min(8, this.renderer?.capabilities?.getMaxAnisotropy?.() || 1),
    });
    this.groundSplatMap = new GroundSplatMap(GRID_SIZE);
    const groundMat = applyGroundSurfaceFinish(new THREE.MeshStandardMaterial({
      map: this.modelFactory.groundTex,
      roughness: 0.85,
      metalness: 0.1,
    }), {
      splatAtlas: this.groundSplatAtlas,
      splatA: this.groundSplatMap.splatA,
      splatB: this.groundSplatMap.splatB,
      arenaSpan,
      patternSpan: TILE_SIZE * 4,
      gridSize: GRID_SIZE,
    });
    this.groundMesh = new THREE.Mesh(
      new THREE.PlaneGeometry(arenaSpan, arenaSpan),
      groundMat
    );
    this.groundMesh.rotation.x = -Math.PI / 2;
    this.groundMesh.receiveShadow = true;
    this.legacyGroundDecal = this.modelFactory.createGroundDecalMesh(arenaSpan);
    this.groundMesh.add(this.legacyGroundDecal);
    this.scene.add(this.groundMesh);

    this.perimeterMesh = this.modelFactory.createOutdoorPerimeter({ quality: this.quality });
    this.scene.add(this.perimeterMesh);
  }

  get waveDirector() { return (this._waveDirector ||= new WaveDirector(this)); }
  get cargoServices() { return (this._cargoServices ||= new CargoServices(this)); }
  get aiDebugOverlay() { return (this._aiDebugOverlay ||= new AiDebugOverlay(this)); }
  get garageOps() { return (this._garageOps ||= new GarageOps(this)); }
  get bossCombat() { return (this._bossCombat ||= new BossCombat(this)); }
  get defenseTurretsCtrl() { return (this._defenseTurretsCtrl ||= new DefenseTurretsController(this)); }
  get shipController() { return (this._shipController ||= new ShipController(this)); }
  get trainController() { return (this._trainController ||= new TrainController(this)); }
  get forestFire() { return (this._forestFire ||= new ForestFireController(this)); }

  setupAimReticle() {
    this.aimReticle = new THREE.Group();
    const ringGeo = new THREE.RingGeometry(0.45, 0.58, 24);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    });
    this.aimReticleMat = ringMat;
    const ring = new THREE.Mesh(ringGeo, ringMat);
    ring.position.y = 0.06;
    this.aimReticle.add(ring);

    const dotGeo = new THREE.CircleGeometry(0.12, 12);
    dotGeo.rotateX(-Math.PI / 2);
    const dot = new THREE.Mesh(dotGeo, ringMat);
    dot.position.y = 0.06;
    this.aimReticle.add(dot);

    this.scene.add(this.aimReticle);
  }

  get sectorLoader() {
    return (this._sectorLoader ||= new SectorLoaderController(this));
  }

  gridToWorld(row, col) {
    return this.sectorLoader.gridToWorld(row, col);
  }

  /** Updates a single cell in the GPU ground splatmap (no-op for non-splat surfaces). */
  setGroundSplatCell(row, col, tileType) {
    this.groundSplatMap?.setCell(row, col, tileType);
  }

  worldToGrid(x, z) {
    return this.sectorLoader.worldToGrid(x, z);
  }

  loadSector(sectorIdx, startPlaying = true) {
    this.tacticalPip?.reset();
    return this.sectorLoader.loadSector(sectorIdx, startPlaying);
  }

  clearGroup(group) {
    while (group.children.length > 0) {
      const child = group.children[0];
      group.remove(child);
    }
  }

  setStatusBanner(msg, duration = 2.8) {
    this.statusMessage = msg;
    this.statusBannerTimer = duration;
    this.emitHudUpdate();
  }

  get enemySpawner() {
    return (this._enemySpawner ||= new EnemySpawnerController(this));
  }

  get enemyCombat() {
    return (this._enemyCombat ||= new EnemyCombatController(this));
  }

  get playerController() {
    return (this._playerController ||= new PlayerController(this));
  }

  get enemyAi() {
    return (this._enemyAi ||= new EnemyAiController(this));
  }

  getSpawnPosition() {
    return this.enemySpawner.getSpawnPosition();
  }

  resolveBorderSpawn(targetCell, opts = {}) {
    return this.enemySpawner.resolveBorderSpawn(targetCell, opts);
  }

  spawnEnemy() {
    return this.enemySpawner.spawnEnemy();
  }

  /** [N] or the HUD button: asks the scenario for its next wave, when it enabled the call. */
  callNextWave() { return this.scenarioHost.callWave(); }

  spawnSpecificEnemy(enemyClass) {
    this.enemySpawner.spawnSpecificEnemy(enemyClass);
  }

  spawnBossEntry(sector, bossClass, bossCell) {
    this.enemySpawner.spawnBossEntry(sector, bossClass, bossCell);
  }

  spawnSectorBoss(overrideBossClass = null, overrideBossName = null) {
    this.enemySpawner.spawnSectorBoss(overrideBossClass, overrideBossName);
  }

  getEnemyLoadoutStats(enemyClass) {
    return this.enemySpawner.getEnemyLoadoutStats(enemyClass);
  }

  /** Spawns an enemy and returns it; `options.behavior` picks its behavior mode (default AI). */
  createEnemyAt(enemyClass, x, z, isBoss, entryTarget = null, options = {}) {
    return this.enemySpawner.createEnemyAt(enemyClass, x, z, isBoss, entryTarget, options);
  }

  /** Switches an enemy between its own AI and scenario control (sim/behavior/modes.js). */
  setEnemyBehavior(tank, mode, options) {
    this.enemyAi.setBehavior(tank, mode, options);
  }

  /** Persists RM-1 Field Repair Kit charges to playerSave outside Survival sessions. */

  activateModuleSlot(slotNumber) { this.playerController.activateModuleSlot(slotNumber); }

  deploySmokeCloud(x, z, radius = 9.5, duration = 8.0) { this.playerController.deploySmokeCloud(x, z, radius, duration); }

  isPointInSmoke(x, z) { return this.playerController.isPointInSmoke(x, z); }

  isSegmentInSmoke(x0, z0, x1, z1) { return this.playerController.isSegmentInSmoke(x0, z0, x1, z1); }

  setGarageOpen(open) { return this.garageOps.setOpen(open); }

  preloadGarageStage() { this.garageOps.preloadStageModel(); }

  persistComponentDamage() { this.garageOps.persistComponentDamage(); }

  tryDamageComponent(damage, hit) { this.garageOps.tryDamageComponent(damage, hit); }

  repairComponentInGarage(track) { return this.garageOps.repairComponent(track); }

  restoreAllComponents() { this.garageOps.restoreAllComponents(); }

  upgradeTrackInGarage(track) { return this.garageOps.upgradeTrack(track); }
  getHqTree() {
    if (this.profileMode === 'campaign' && !this.isBattleActive?.()) {
      return normalizeHqTree(this.playerSave?.hqTree || this.hqTree);
    }
    return normalizeHqTree(this.hqTree || this.playerSave?.hqTree);
  }
  getHqBonuses() { return getHqBonuses(this.getHqTree()); }
  upgradeHqNodeInGarage(nodeId) { return this.garageOps.upgradeHqNode(nodeId); }
  buyMaxSupplyInGarage(kind) { return this.garageOps.buyMaxSupply(kind); }
  buyApsModuleInGarage() { return this.garageOps.buyApsModule(); }
  buyAtgmModuleInGarage() { return this.garageOps.buyAtgmModule(); }
  buySmokeModuleInGarage() { return this.garageOps.buySmokeModule(); }


  buyMissileInGarage() { return this.garageOps.buyMissile(); }

  buyApsChargeInGarage() { return this.garageOps.buyApsCharge(); }

  buySmokeChargeInGarage() { return this.garageOps.buySmokeCharge(); }

  buyReconDroneInGarage() { return this.garageOps.buyReconDrone(); }

  activateReconDroneAction() {
    if (!this.reconDroneOwned) {
      this.setStatusBanner(t('[3] RECON DRONE: INSTALL MODULE IN GARAGE'), 2.0);
      return false;
    }
    return this.launchReconDrone(this.aimWorld.x, this.aimWorld.z);
  }

  abortMission() {
    // Players usually quit from the pause menu, so a paused mission counts as an abort too.
    if (this.status === GameStatus.PLAYING || this.status === GameStatus.PAUSED) {
      analyticsManager.trackEvent('mission_abort', {
        mode: this.activeMissionRun?.isSurvival ? 'survival' : (this.activeMissionRun?.mode || 'campaign'),
        sector_id: this.currentSectorIndex,
        fps_avg: this.getAverageFps(),
        fps_cap: this.fpsCap,
      });
    }
    this.rollbackBattlePurchases();
    this.settleMissionDefeat();
    this.scenarioRuntime.end();
    if (this.profileMode !== 'campaign') {
      this.setProfileMode('campaign');
    }
    this.status = GameStatus.MENU;
    sound.stopEngineLoop();
    this.syncAudioPauseState();
    this.emitHudUpdate();
  }

  /** Returns elevated surface height at `(x, z)` (bridges), with optional C1 smoothstep ramp along approach. */
  getGroundHeightAt(x, z, { ramp = 0 } = {}) {
    const bridges = this.bridgeSurfaces;
    if (!bridges || bridges.length === 0) return 0;
    let bestY = 0;
    for (let i = 0; i < bridges.length; i++) {
      const b = bridges[i];
      const along = Math.abs(b.spanNS ? z - b.cz : x - b.cx);
      const across = Math.abs(b.spanNS ? x - b.cx : z - b.cz);
      if (across > b.halfW) continue;
      if (ramp <= 0) {
        if (along <= b.halfL && b.surfaceY > bestY) bestY = b.surfaceY;
      } else {
        const fullHalfL = b.halfL + 0.05;
        if (along <= fullHalfL) {
          if (b.surfaceY > bestY) bestY = b.surfaceY;
        } else if (along < fullHalfL + ramp) {
          const t = 1 - (along - fullHalfL) / ramp;
          const smooth = t * t * (3 - 2 * t);
          const y = b.surfaceY * smooth;
          if (y > bestY) bestY = y;
        }
      }
    }
    return bestY;
  }

  get inputCamera() {
    return (this._inputCamera ||= new InputCameraController(this));
  }

  startMission(sectorIdx) {
    const index = typeof sectorIdx === 'number' ? sectorIdx : this.currentSectorIndex;
    const targetSector = SECTORS[index];
    const scenario = this.resolveScenario?.(targetSector) ?? null;
    if (
      !Number.isInteger(index) ||
      !targetSector ||
      // A Workshop run never touches saves; Campaign sectors must be unlocked.
      (scenario?.profile === 'workshop' && this.persistence) ||
      (scenario?.category === 'campaign' &&
        !isCampaignMissionUnlocked(targetSector.mapId, this.playerSave.completedMissions))
    ) {
      return false;
    }
    if (this.status === GameStatus.GAME_OVER || this.wasDefeated) {
      this.restoreAllComponents();
      this.wasDefeated = false;
    }
    if (typeof sectorIdx === 'number') {
      this.currentSectorIndex = sectorIdx;
    }
    this.kills = 0;
    this.blocksDestroyed = 0;
    this.shotsFired = 0;
    this.shotsHit = 0;
    this.medalTracker = scenario?.profile === 'workshop' ? null : createBattleMedalTracker();
    return this.loadSector(this.currentSectorIndex, true);
  }

  syncAudioPauseState() {
    const audioPaused =
      this.status === GameStatus.PAUSED ||
      Boolean(this.isGaragePaused) ||
      Boolean(this.isAdPaused);
    sound.setPaused(audioPaused);
  }

  /** Pauses or resumes simulation, input, and audio around ad breaks. */
  setAdPaused(paused) {
    const next = Boolean(paused);
    if (this.isAdPaused === next) return;
    this.isAdPaused = next;
    this.keys = {};
    this.isMouseDown = false;
    this.syncAudioPauseState();
    if (!next && this.status === GameStatus.PLAYING) {
      this.renderer?.domElement?.focus?.({ preventScroll: true });
    }
    this.emitHudUpdate();
  }

  /** Grants bonus credits (e.g. from voluntary rewarded ads) and persists to save. */
  grantCredits(amount) {
    if (this.workshopRun) return 0;
    return this.profileSave.grantCredits(amount);
  }

  /** Returns true while a mission/battle is active (not in main menu or already settled). */
  isBattleActive() {
    return (
      this.status !== GameStatus.MENU &&
      this.status !== GameStatus.VICTORY &&
      this.status !== GameStatus.GAME_OVER
    );
  }

  /** Syncs temporaryCredits from the persistent playerSave.credits balance. */
  syncTemporaryCredits() {
    this.temporaryCredits = Math.max(0, Math.floor(this.playerSave?.credits ?? 0));
    return this.temporaryCredits;
  }

  /** Returns spendable credits (temporaryCredits during battle, persistent credits in menu). */
  getAvailableCredits() {
    if (this.isBattleActive()) {
      return Math.max(0, Math.floor(this.temporaryCredits ?? 0));
    }
    return Math.max(0, Math.floor(this.playerSave?.credits ?? 0));
  }

  /** Adds earned battle credits to temporaryCredits without touching persistent credits until victory. */
  addBattleCredits(amount) {
    const delta = Math.max(0, Math.floor(Number(amount) || 0));
    if (!delta) return 0;
    this.temporaryCredits = Math.max(0, Math.floor(this.temporaryCredits ?? 0)) + delta;
    this.creditsEarnedThisMission = (this.creditsEarnedThisMission || 0) + delta;
    return delta;
  }

  /** Deducts an in-battle credit expense from temporaryCredits without touching persistent credits. */
  spendBattleCredits(cost) {
    const amount = Math.max(0, Math.floor(Number(cost) || 0));
    if (this.getAvailableCredits() < amount) return false;
    this.temporaryCredits = Math.max(0, Math.floor(this.temporaryCredits ?? 0) - amount);
    return true;
  }

  /** Copies temporaryCredits into persistent playerSave.credits on victory. */
  commitBattleCredits() {
    if (this.playerSave) {
      this.playerSave.credits = Math.max(0, Math.floor(this.temporaryCredits ?? 0));
    }
    this.preBattleUpgrades = null;
    this.preBattleHqTree = null;
    this.preBattleReconDroneOwned = Boolean(this.reconDroneOwned);
    this.preBattleApsOwned = Boolean(this.apsOwned);
    this.preBattleAtgmOwned = Boolean(this.atgmOwned);
    this.preBattleSmokeOwned = Boolean(this.smokeOwned);
  }

  /** Restores temporaryCredits from persistent playerSave.credits and reverts mid-battle permanent purchases. */
  rollbackBattlePurchases() {
    this.syncTemporaryCredits();
    if (this.preBattleUpgrades) {
      this.upgrades = { ...this.preBattleUpgrades };
      this.preBattleUpgrades = null;
    }
    if (this.preBattleHqTree) {
      this.hqTree = normalizeHqTree(this.preBattleHqTree);
      this.preBattleHqTree = null;
    }
    this.reconDroneOwned = Boolean(this.preBattleReconDroneOwned);
    this.apsOwned = Boolean(this.preBattleApsOwned);
    this.atgmOwned = Boolean(this.preBattleAtgmOwned);
    this.smokeOwned = Boolean(this.preBattleSmokeOwned);
    if (!this.apsOwned) this.apsAmmo = [0, 0, 0, 0];
    if (!this.atgmOwned) this.missileAmmo = 0;
    if (!this.smokeOwned) this.smokeCharges = 0;
    if (this.playerSave) {
      if (this.profileMode === 'campaign') {
        this.playerSave.hqTree = normalizeHqTree(this.hqTree);
      }
    }
    this.recomputePlayerStats?.(true);
  }

  togglePause() {
    if (this.airSupportTargeting) {
      this.airSupportController.cancelTargeting();
      return;
    }
    if (this.status === GameStatus.PLAYING) {
      this.status = GameStatus.PAUSED;
    } else if (this.status === GameStatus.PAUSED) {
      this.status = GameStatus.PLAYING;
    }
    this.syncAudioPauseState();
    this.emitHudUpdate();
  }

  get airSupportController() {
    return (this._airSupportController ||= new AirSupportController(this));
  }

  startAirSupportTargeting(type, variant) {
    return this.airSupportController.startTargeting(type, variant);
  }

  setAirStrikeVariant(variant) {
    return this.airSupportController.setStrikeVariant(variant);
  }

  confirmAirSupportAt(x, z) {
    return this.airSupportController.confirmTargeting(x, z);
  }

  cancelAirSupportTargeting() {
    return this.airSupportController.cancelTargeting();
  }

  callAirRepair() {
    return this.airSupportController.callAirRepair();
  }

  get reconDroneController() {
    return (this._reconDroneController ||= new ReconDroneController(this));
  }
  get helicopterController() {
    return (this._helicopterController ||= new HelicopterController(this));
  }
  get wreckController() {
    return (this._wreckController ||= new WreckController(this));
  }

  launchReconDrone(x, z) {
    return this.reconDroneController.launch(x, z);
  }

  isPointRevealedByReconDrone(x, z) {
    return Boolean(
      this.reconDroneController.isPointRevealed(x, z) ||
        this.airSupportController.isPointRevealedByAirSupport(x, z)
    );
  }

  firePlayerHomingMissile() { this.playerController.firePlayerHomingMissile(); }

  cycleCameraPreset(preset) {
    return this.inputCamera.cycleCameraPreset(preset);
  }

  rotateCameraStep(steps = 1) {
    return this.inputCamera.rotateCameraStep(steps);
  }

  get powerupsController() {
    return (this._powerupsController ||= new PowerupsController(this));
  }

  spawnPowerUpOnField(type) {
    this.powerupsController.spawnPowerUpOnField(type);
  }

  createPowerUpEntity(type, x, z) {
    return this.powerupsController.createPowerUpEntity(type, x, z);
  }

  startLoop() {
    const afterDraw = (cb) => {
      const gl = this.renderer.getContext();
      if (!gl || !gl.fenceSync) {
        this.frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (this.isDisposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (state === gl.UNSIGNALED) {
          this.frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          this.frameId = window.setTimeout(cb, 80);
        }
      };
      this.frameId = window.setTimeout(poll, 5);
    };

    this.lastFrameTime = 0;
    const tick = (now = performance.now()) => {
      if (this.isDisposed) return;

      const interval = this.isSoftwareGl ? 0 : this.getFrameInterval();
      if (interval > 0) {
        const since = now - this.lastFrameTime;
        if (since < interval - 1) {
          this.frameId = requestAnimationFrame(tick);
          return;
        }
        const overshoot = since >= interval ? since % interval : 0;
        this.lastFrameTime = now - Math.min(overshoot, interval / 2);
      } else {
        this.lastFrameTime = now;
      }

      this.clock.update();
      const rawDelta = this.clock.getDelta();
      const dt = Math.min(rawDelta, 0.05);

      if (!this.sceneOccluded && !this.isWarmingUp) {
        const perf = this.perfMonitor.enabled ? this.perfMonitor : null;
        if (perf) perf.startFrame(rawDelta);

        const simDt = dt * this.getTimeScale();
        let t0 = perf ? performance.now() : 0;
        this.update(simDt);
        if (perf) perf.recordPhase('update', performance.now() - t0);

        t0 = perf ? performance.now() : 0;
        this.modelFactory?.updateAnimatedTextures(simDt);
        const base = this._enemyBaseCell;
        const dish = base && this.grid[base.row]?.[base.col]?.mesh?.dish;
        if (dish) dish.rotation.y += simDt * 0.32;
        if (perf) perf.recordPhase('textures', performance.now() - t0);

        if (this.isGarageOpen) {
          this.hideMissilePip();
          if (!this._garageWindowEl?.isConnected) {
            this._garageWindowEl = document.querySelector('.garage-stage-window');
            this._garageWindowRect = null;
            this._garageRectObserver?.disconnect();
            this._garageRectObserver = null;
            if (this._garageWindowEl && typeof ResizeObserver !== 'undefined') {
              this._garageRectObserver = new ResizeObserver(() => {
                this._garageWindowRect = this._garageWindowEl?.getBoundingClientRect() || null;
              });
              this._garageRectObserver.observe(this._garageWindowEl);
            }
          }
          if (!this._garageWindowRect && this._garageWindowEl) {
            this._garageWindowRect = this._garageWindowEl.getBoundingClientRect();
          }
          t0 = perf ? performance.now() : 0;
          this.garageStage.render(this.renderer, this._garageWindowRect);
          if (perf) perf.recordPhase('render', performance.now() - t0);
        } else {
          t0 = perf ? performance.now() : 0;
          this.tileBatcher.sync();
          if (perf) perf.recordPhase('tileBatcher', performance.now() - t0);

          t0 = perf ? performance.now() : 0;
          if (this.pixelRatioDirty) {
            // Resize right before drawing: the resize clears the canvas (see DYNAMIC_RESOLUTION).
            this.pixelRatioDirty = false;
            this.applyPixelRatio();
          }
          this.renderer.render(this.scene, this.getActiveCamera());
          this.renderMissilePip();
          if (perf) perf.recordPhase('render', performance.now() - t0);
          if (this.status === GameStatus.PLAYING) this.updateDynamicResolution(rawDelta);

          // Skip long gaps (hidden tab, debugger) so they don't drag the average down.
          if (this.status === GameStatus.PLAYING && rawDelta > 0 && rawDelta < 1) {
            this.fpsSampleFrames += 1;
            this.fpsSampleSec += rawDelta;
          }
        }

        if (perf) {
          perf.endFrame(this.renderer, {
            enemies: this.enemies?.length ?? 0,
            projectiles: this.projectiles?.length ?? 0,
          });
        }
      }

      if (this.isSoftwareGl) {
        afterDraw(tick);
      } else {
        this.frameId = requestAnimationFrame(tick);
      }
    };

    tick();
  }

  update(dt) {
    const elapsed = this.clock.getElapsed();
    if (this.garageOps.stepOpenFrame(dt, elapsed)) {
      return;
    }

    sound.setListener(this.playerX, this.playerZ, this.playerStats?.sightRadius || 28.0);

    this.inputCamera.flushPointerAim();
    this.aimReticle.position.set(this.aimWorld.x, 0, this.aimWorld.z);
    this.aimReticle.rotation.y = elapsed * 2.2;
    if (this.aimReticleMat) {
      const worldSpeed = (this.playerStats?.bulletSpeed || 8.0) * TILE_SIZE;
      const maxGroundRange = computeBallisticMaxRange({
        startY: PROJECTILE_BALLISTICS.START_Y,
        speed: worldSpeed,
        gravity: PROJECTILE_BALLISTICS.GRAVITY,
        maxApexY: PROJECTILE_BALLISTICS.MAX_APEX_Y,
      }).groundRange;
      const aimDist = Math.hypot(this.aimWorld.x - this.playerX, this.aimWorld.z - this.playerZ);
      const outOfRange =
        this.status === GameStatus.PLAYING &&
        !this.airSupportTargeting &&
        maxGroundRange > 0 &&
        aimDist > maxGroundRange;
      if (outOfRange) {
        this.aimReticleMat.color.setHex(0xef4444);
        this.aimReticleMat.opacity = 0.55 + 0.25 * Math.sin(elapsed * 8);
      } else {
        this.aimReticleMat.color.setHex(0xf59e0b);
        this.aimReticleMat.opacity = 0.85;
      }
    }

    if (this.explosionLight.intensity > 0) {
      this.explosionLight.intensity = THREE.MathUtils.damp(
        this.explosionLight.intensity,
        0,
        10,
        dt
      );
    }

    if (this.statusBannerTimer > 0) {
      this.statusBannerTimer -= dt;
      if (this.statusBannerTimer <= 0) {
        this.statusMessage = null;
        this.emitHudUpdate();
      }
    }

    if (this.isGaragePaused || this.isAdPaused) {
      this.tickGarageBaseMaintenance(dt);
      if (this.playerRig) {
        this.playerRig.turret.rotation.y = this.playerHullAngle + Math.sin(elapsed * 0.85) * 0.55;
        this.playerController.syncPlayerVisuals(dt * 1.2, elapsed);
      }
      this.updateParticles(dt);
      this.inputCamera.updateCamera(dt, elapsed);
      this.fx.update(dt, this.camera, this.renderer);
      return;
    }

    const perf = this.perfMonitor.enabled ? this.perfMonitor : null;
    this._inUpdateStep = true;
    try {
      if (this.status === GameStatus.VICTORY) this._shipController?.update(dt, true);
      if (this.status === GameStatus.PLAYING) {
        let t = perf ? performance.now() : 0;
        this.onBeforeStep?.(dt, elapsed);
        this.componentDamageCooldown = Math.max(0, this.componentDamageCooldown - dt);
        this.updatePlayer(dt, elapsed);
        tickStationRecovery(this.repairStations, dt);
        this.playerController.updateBaseMaintenance(dt);
        updateRepairStations(this, dt);
        this.updateApsInterception(dt);
        if (perf) perf.recordUpdatePhase('player', performance.now() - t);

        t = perf ? performance.now() : 0;
        this.updateSpawnerLogic(dt);
        if (this.contractState) {
          this.cargoServices.update(dt, elapsed);
        }
        this.scenarioHost.update(dt);
        this.scenarioRuntime.step(dt);
        this.updateEnemies(dt, elapsed);
        this.defenseTurretsCtrl.update(dt, elapsed);
        this.trainController.update(dt, elapsed);
        this.shipController.update(dt);
        this.modelFactory?.worldObjectModels?.update?.(elapsed, this.fx);
        this._ambientBirds?.update?.(elapsed);
        if (perf) perf.recordUpdatePhase('enemies', performance.now() - t);

        t = perf ? performance.now() : 0;
        this.updateProjectiles(dt);
        this.updateMines(dt, elapsed);
        this.updateLasers(dt);
        if (perf) perf.recordUpdatePhase('projectiles', performance.now() - t);

        t = perf ? performance.now() : 0;
        this.explosions.updateHazardZones(dt, elapsed);
        this.updatePowerUps(dt, elapsed);
        this.powerupsController.updateAirDrops(dt, elapsed);
        this.airSupportController.update(dt, elapsed);
        this.reconDroneController.update(dt, elapsed);
        this.helicopterController.update(dt, elapsed);
        this.wreckController.update(dt);
        this.playerController.updateSmokeAndLoot(dt);
        this.updateBarrelExplosions(dt);
        this.terrainDestruction.updateBurningOil(dt);
        this.terrainDestruction.updateFallingStructures(dt);
        this.updateBrickRubble(dt);
        this.forestFire.update(dt, elapsed);
        if (perf) perf.recordUpdatePhase('world', performance.now() - t);
      } else if (this.status === GameStatus.VICTORY && this.victoryCinematicsTimer > 0) {
        const { finished, restoredFrustum } = stepVictoryCinematics(this.victoryCinematics, dt, {
          onSpark: (x, z) => this.spawnSparks?.(x, 0.7, z, 0xff8833, 2),
        });
        this.victoryCinematicsTimer = this.victoryCinematics?.remaining ?? 0;
        this.updateProjectiles(dt);
        this.explosions.updateHazardZones(dt, elapsed);
        this.updateBarrelExplosions(dt);
        this.terrainDestruction.updateBurningOil(dt);
        this.terrainDestruction.updateFallingStructures(dt);
        this.updateBrickRubble(dt);
        this.forestFire.update(dt, elapsed);
        if (this.playerRig && !this.playerDeathState) {
          const canHover = Boolean(this.playerStats?.canHover);
          const groundY = this.getGroundHeightAt(this.playerX, this.playerZ, { ramp: 0.85 });
          const hoverY = groundY + (canHover ? 0.05 + Math.sin(elapsed * 4.0) * 0.012 : TANK_RIDE_HEIGHT);
          this.playerRig.root.position.set(this.playerX, hoverY, this.playerZ);
          this.playerController.syncPlayerVisuals(dt * 1.2, elapsed);
        }
        if (finished) {
          if (restoredFrustum) {
            this.frustumSize = restoredFrustum;
            this.updateCameraProjection?.();
          }
          this.victoryCinematics = null;
          this.emitHudUpdate();
        }
      } else if (this.status === GameStatus.GAME_OVER && this.defeatCinematicsTimer > 0) {
        this.defeatCinematicsTimer = Math.max(0, this.defeatCinematicsTimer - dt);
        this.playerController.updatePlayerDeathSequence(dt);
        this.updateProjectiles(dt);
        this.explosions.updateHazardZones(dt, elapsed);
        this.updateBarrelExplosions(dt);
        this.terrainDestruction.updateBurningOil(dt);
        this.terrainDestruction.updateFallingStructures(dt);
        this.updateBrickRubble(dt);
        this.forestFire.update(dt, elapsed);
        if (this.defeatCinematicsTimer <= 0) {
          this.emitHudUpdate();
        }
      } else if (this.playerRig && !this.playerDeathState) {
        const canHover = Boolean(this.playerStats?.canHover);
        const groundY = this.getGroundHeightAt(this.playerX, this.playerZ, { ramp: 0.85 });
        const hoverY = groundY + (canHover ? 0.05 + Math.sin(elapsed * 4.0) * 0.012 : TANK_RIDE_HEIGHT);
        this.playerRig.root.position.set(this.playerX, hoverY, this.playerZ);
        if (this.inspectMode) {
          this.playerRig.turret.rotation.y = this.playerHullAngle + Math.sin(elapsed * 0.85) * 0.55;
        }
        this.playerController.syncPlayerVisuals(dt * 1.2, elapsed);
      }

      const fxStart = perf ? performance.now() : 0;
      this.updateParticles(dt);
      this.inputCamera.updateCamera(dt, elapsed);
      this.fx.update(dt, this.getActiveCamera(), this.renderer);
      if (perf) perf.recordUpdatePhase('fx', performance.now() - fxStart);
    } finally {
      this._inUpdateStep = false;
    }

    if (!(this.status === GameStatus.PAUSED && this.airSupportTargeting)) {
      this.hudSyncAccumulator += dt;
      const hudInterval = this.status === GameStatus.PLAYING ? (this.quality === 'low' ? 0.2 : 0.12) : 0.5;
      if (this._hudDirty || this.hudSyncAccumulator >= hudInterval) {
        this.hudSyncAccumulator = 0;
        this._hudDirty = false;
        const hudStart = perf ? performance.now() : 0;
        this.emitHudUpdate();
        if (perf) perf.recordUpdatePhase('hud', performance.now() - hudStart);
      }
    } else if (this._hudDirty) {
      this.emitHudUpdate();
    }
  }

  tickGarageBaseMaintenance(dt) {
    this.garageOps.tickBaseMaintenance(dt);
  }

  updatePlayer(dt, elapsed) { this.playerController.updatePlayer(dt, elapsed); }

  getBaseLayout() {
    return this.sectorLoader.getBaseLayout();
  }

  /** World centre of the two-cell Allied HQ. */

  setBasePerimeterMaterial(targetType) {
    this.sectorLoader.setBasePerimeterMaterial(targetType);
  }

  updateApsInterception() { this.playerController.updateApsInterception(); }

  tryPlayerFire() { this.playerController.tryPlayerFire(); }
  queueTapShot() { this.playerController.queueTapShot(); }

  contractInteract() { return this.contractState ? this.cargoServices.interactObjective() : false; }

  contractScan() { return this.contractState ? this.cargoServices.scan() : false; }

  updateSpawnerLogic(dt) {
    this.enemySpawner.updateSpawnerLogic(dt);
  }

  /** Checks optical line-of-sight between two world coordinates (x0, z0) and (x1, z1). */

  hasLineOfSight(x0, z0, x1, z1, ignoreTileType = null, ignoreTrain = null) {
    return this.enemyAi.hasLineOfSight(x0, z0, x1, z1, ignoreTileType, ignoreTrain);
  }

  hasPlayerLineOfSight(enemy) { return this.enemyAi.hasPlayerLineOfSight(enemy); }

  isPointRevealedByPlayerBase(x, z) { return this.enemyAi.isPointRevealedByPlayerBase(x, z); }

  isPointRevealedByRadar(x, z) { return this.enemyAi.isWorldPointRevealedByRadar(x, z); }

  isEnemyVisibleToPlayer(enemy) { return this.enemyAi.isEnemyVisibleToPlayer(enemy); }

  broadcastPlayerLocationFrom(spotter, targetX, targetZ) { this.enemyAi.broadcastPlayerLocationFrom(spotter, targetX, targetZ); }

  enemyRoleTarget(e, situation) { return this.enemyAi.enemyRoleTarget(e, situation); }

  enemyBaseCell() { return this.enemyAi.enemyBaseCell(); }

  getEnemyBaseCenter() { return this.enemyAi.getEnemyBaseCenter(); }

  updateEnemyMovement(e, dt, elapsed, situation) { this.enemyAi.updateEnemyMovement(e, dt, elapsed, situation); }

  bossBrainOverrides(enemyClass) { return this.enemyAi.bossBrainOverrides(enemyClass); }

  updateSquadDirector(dt, spottedLastFrame) { this.enemyAi.updateSquadDirector(dt, spottedLastFrame); }

  updateAiDebugOverlay() { this.aiDebugOverlay.update(); }

  enemyActionSummary(e) { return this.aiDebugOverlay.actionSummary(e); }

  isOnPlayerTrail(e) { return this.enemyAi.isOnPlayerTrail(e); }

  syncEnemyTurretVisuals(e, dt) { this.enemyAi.syncEnemyTurretVisuals(e, dt); }

  pickEscapeDirection(e, radius) { return this.enemyAi.pickEscapeDirection(e, radius); }

  updateEnemies(dt, elapsed) { this.enemyAi.updateEnemies(dt, elapsed); }

  get explosions() {
    return (this._explosions ||= new ExplosionsController(this));
  }

  plantMineAt(x, z) {
    this.explosions.plantMineAt(x, z);
  }

  updateMines(dt, elapsed) {
    this.explosions.updateMines(dt, elapsed);
  }

  detonateMine(index, options) {
    this.explosions.detonateMine(index, options);
  }

  /**
   * A contact ability (e.g. the KAMIKAZE warhead) went off. The tank is spent: it leaves the
   * battlefield without a kill reward. Returns false when the ability chose not to trigger.
   */

  enemyShotTarget(e, action, s, turretState = null) { return this.enemyCombat.enemyShotTarget(e, action, s, turretState); }

  updateEnemyGunnery(e, dt, s) { this.enemyCombat.updateEnemyGunnery(e, dt, s); }

  updateBossSecondaryWeapons(e, dt, s) { this.enemyCombat.updateBossSecondaryWeapons(e, dt, s); }

  /** Returns the height of the tallest landmark bounding box covering (x, z), or 0 if clear. */
  getLandmarkHeightAt(x, z, pad = 0) {
    let maxH = 0;
    for (const lm of this.landmarkColliders || []) {
      if (x >= lm.minX - pad && x <= lm.maxX + pad && z >= lm.minZ - pad && z <= lm.maxZ + pad) {
        if (lm.height > maxH) maxH = lm.height;
      }
    }
    return maxH;
  }

  /** Returns the 3D obstacle height at (x, z) across landmarks, intact world structures, and tall buildings. */
  getTallObstacleHeightAt(x, z) {
    let maxH = this.getLandmarkHeightAt(x, z, 0);
    const gp = this.worldToGrid?.(x, z);
    const cell = gp ? this.grid?.[gp.row]?.[gp.col] : null;
    if (cell) {
      if (cell.worldStructure && cell.worldStructure.state === 'intact') {
        maxH = Math.max(maxH, cell.worldStructure.spec?.height ?? 4.5);
      } else if (cell.type === TileType.HOUSE_1 || cell.type === TileType.HOUSE_2) {
        maxH = Math.max(maxH, 3.6);
      } else if (cell.type === TileType.WATER_TOWER) {
        maxH = Math.max(maxH, 4.2);
      } else if (cell.type === TileType.BASE || cell.type === TileType.ENEMY_BASE) {
        maxH = Math.max(maxH, 3.0);
      } else if (cell.type === TileType.LANDMARK) {
        maxH = Math.max(maxH, 6.0);
      }
    }
    return maxH;
  }

  spawnEnemyHomingMissile(x, z, dirX, dirZ, homing = true, mammothSalvo = false, extraOpts = {}) { return this.enemyCombat.spawnEnemyHomingMissile(x, z, dirX, dirZ, homing, mammothSalvo, extraOpts); }

  crushBossObstacles(x, z, radius) { return this.enemyCombat.crushBossObstacles(x, z, radius); }

  titanAspectArmor(e, aspect) { return this.bossCombat.titanAspectArmor(e, aspect); }

  clearInfernoDashBeam(e) { this.bossCombat.clearInfernoDashBeam(e); }

  updateInfernoDash(e, dt, info) { return this.bossCombat.updateInfernoDash(e, dt, info); }

  callBossEscort(e, escortClasses = TITAN.ESCORT_CLASSES) { this.bossCombat.callEscort(e, escortClasses); }

  tryBossApsIntercept(projectile) { return this.bossCombat.tryApsIntercept(projectile); }

  setupDefenseTurrets() { this.defenseTurretsCtrl.setup(); }

  get physics() {
    return (this._physics ||= new PhysicsController(this));
  }

  /** Advances a rig's track and wheel animation (rig.gear uniforms, model metres) from how far the. */
  driveGear(rig, state, x, z, hullAngle) {
    this.physics.driveGear(rig, state, x, z, hullAngle);
  }

  get projectilesController() {
    return (this._projectilesController ||= new ProjectilesController(this));
  }

  /** Shell spawn point `dist` along (dirX, dirZ) from a tank centre, shifted sideways by. */
  traceMuzzle(x, z, dirX, dirZ, dist, fromPlayer, latX = 0, latZ = 0) {
    return this.projectilesController.traceMuzzle(x, z, dirX, dirZ, dist, fromPlayer, latX, latZ);
  }

  spawnProjectile(
    x,
    z,
    dirX,
    dirZ,
    fromPlayer,
    damage,
    penetration,
    bulletPower,
    speed,
    isHeavy,
    weaponId = null,
    opts = {}
  ) {
    this.projectilesController.spawnProjectile(
      x,
      z,
      dirX,
      dirZ,
      fromPlayer,
      damage,
      penetration,
      bulletPower,
      speed,
      isHeavy,
      weaponId,
      opts
    );
  }

  /** Unit flight direction of a projectile as [dx, dz]. */
  missileDir(p) {
    return this.projectilesController.missileDir(p);
  }

  /** Detonates a missile on contact with an obstacle, tank, or at end-of-life. */
  detonateMissile(p) {
    this.projectilesController.detonateMissile(p);
  }

  /** Per-frame flight effects for a projectile moving from (px,pz) to its current position. */
  emitProjectileTrail(p, prevX, prevZ, y) {
    this.projectilesController.emitProjectileTrail(p, prevX, prevZ, y);
  }

  removeProjectile(index) {
    this.projectilesController.removeProjectile(index);
  }

  updateProjectiles(dt) {
    this.projectilesController.updateProjectiles(dt);
  }

  createArtilleryStrike(
    startX,
    startZ,
    targetX,
    targetZ,
    radius,
    duration,
    damage,
    fromPlayer,
    startY = 1.0,
    weaponId = 'HOWITZER'
  ) {
    this.explosions.createArtilleryStrike(
      startX,
      startZ,
      targetX,
      targetZ,
      radius,
      duration,
      damage,
      fromPlayer,
      startY,
      weaponId
    );
  }

  get terrainDestruction() {
    return (this._terrainDestruction ||= new TerrainDestructionController(this));
  }

  /** Converts a terrain/obstacle cell (FOREST, BRICK, CONCRETE, ICE, WATER) into scorched SAND. */
  convertCellToSand(cell) {
    this.terrainDestruction.convertCellToSand(cell);
  }

  /** Rebuilds the continuous water / ice surface meshes after thermobaric phase changes. */
  rebuildWaterAndIceSurfaces(rebuildWater, rebuildIce) {
    this.terrainDestruction.rebuildWaterAndIceSurfaces(rebuildWater, rebuildIce);
  }

  /**
   * Thermobaric shell detonation (radius 3.5 cells = 7.0m):
   * triggers fuel-air blast FX, shatters fortifications, ignites forest/oil,
   * creates a crater at the epicenter, and deals radial blast damage to vehicles.
   */
  detonateThermobaricAt(x, z, radius, damage, fromPlayer = false) {
    this.explosions.detonateThermobaricAt(x, z, radius, damage, fromPlayer);
  }

  detonateExplosionAt(x, z, radius, damage, fromPlayer, componentHit = null, isEnvironmental = false, penetration = 0, sourceWeapon = null, airStrikeId = null, options = null) {
    this.explosions.detonateExplosionAt(x, z, radius, damage, fromPlayer, componentHit, isEnvironmental, penetration, sourceWeapon, airStrikeId, options);
  }

  /** Armour of the hull side facing a blast centre (armour always works per side). */
  blastSideArmor(stats, tankX, tankZ, hullYaw, blastX, blastZ) {
    return this.explosions.blastSideArmor(stats, tankX, tankZ, hullYaw, blastX, blastZ);
  }

  /** Presents and settles the result of a scenario-runtime attempt. */
  finishScenarioAttempt(result) {
    if (this.status === GameStatus.VICTORY || this.status === GameStatus.GAME_OVER) return;
    if (result.outcome === 'victory') {
      const banner = t(result.banner || 'Victory') + (result.medal ? ' ' + ['', '🥉', '🥈', '🥇'][result.medal] : '');
      // A win reported on a kill or the enemy stronghold focuses it and explodes it in the shot.
      const focus = result.focus ? { x: result.focus.x, z: result.focus.z } : this.scenarioHost.killFocus ? { ...this.scenarioHost.killFocus }
        : this.contractState?.deliveryPad
        ? { x: this.contractState.deliveryPad.centerX, z: this.contractState.deliveryPad.centerZ } : null;
      this.triggerMissionVictory(banner, focus, { scenarioResult: result });
    } else {
      // The contract results screen shows the reason as the defeat cause.
      if (this.contractState) this.contractState.failure = result.reason || null;
      this.triggerMissionDefeat(result.reason || 'DEFEAT', result);
    }
  }

  /** Settles a runtime attempt through central progression; returns the settlement summary. */
  settleScenarioResult(result) {
    if (!this.activeMissionRun) return null;
    const careerSave = this.profileMode === 'campaign' ? this.playerSave : this.campaignSaveRepo.loadPlayerSave();
    const summary = settleScenarioAttempt({
      modeSave: this.playerSave,
      careerSave,
      missionRun: this.activeMissionRun,
      result,
      reward: this.activeScenario?.sectors?.[this.activeMissionRun.missionId]?.reward ?? this.activeScenario?.reward,
      stats: this.scenarioHost.stats,
      kills: this.kills,
      now: Date.now(),
    });
    if (careerSave && careerSave !== this.playerSave) this.campaignSaveRepo.savePlayerSave(careerSave);
    return summary;
  }

  /**
   * Settles the current attempt as lost (player destroyed, scenario defeat, abort) through central
   * progression. Battle purchases must be rolled back first.
   */
  settleMissionDefeat(result = { outcome: 'defeat' }) {
    if (this.activeMissionRun && !this.activeMissionRun.rewardsCommitted) {
      this.lastSettlementSummary = this.settleScenarioResult({ ...result, outcome: 'defeat' });
      this.saveRepo.savePlayerSave(this.playerSave);
      this.saveRepo.recordMissionRun(this.activeMissionRun);
    }
    this.syncCampaignCredits();
    this.saveProgress();
  }

  /** The player tank was destroyed on a runtime attempt: tell the scenario, then end its logic. */
  endScenarioOnPlayerDestroyed() {
    this.scenarioRuntime.emit('player:destroyed', {});
    this.scenarioRuntime.end();
  }

  /** A scenario-runtime attempt failed: stop play without settling; the application leaves to the menu. */
  abortScenarioAttempt(info) {
    this.status = GameStatus.MENU;
    sound.stopEngineLoop();
    this.rollbackBattlePurchases();
    this.syncAudioPauseState();
    this.onScenarioError?.(info);
  }

  /** Mission defeat with a reason banner: rolls back battle purchases and settles the attempt as lost. */
  triggerMissionDefeat(reason, scenarioResult = undefined) {
    this.status = GameStatus.GAME_OVER;
    if (this.isGarageOpen) this.setGarageOpen(false);
    this.defeatCinematicsTimer = 2.6;
    this.wasDefeated = true;
    sound.stopEngineLoop();
    this.rollbackBattlePurchases();
    this.restoreAllComponents();
    this.settleMissionDefeat(scenarioResult);
    this.setStatusBanner(t(reason), 4);
    this.emitHudUpdate();
  }

  /** Mission victory reported by the scenario: cinematics, settlement and banner. */
  triggerMissionVictory(bannerText, focusTarget = null, { scenarioResult = null } = {}) {
    if (this.status === GameStatus.VICTORY || !scenarioResult) return;
    this.status = GameStatus.VICTORY;
    if (this.isGarageOpen) this.setGarageOpen(false);
    const baseFrustum = this.victoryCinematics?.baseFrustum ?? (this.frustumSize || 32);
    this.victoryCinematics = createVictoryCinematics({
      x: this.playerX,
      z: this.playerZ,
      baseFrustum,
      cameraAzimuth: this.cameraAzimuth ?? Math.PI * 0.25,
      focusTarget,
    });
    this.victoryCinematicsTimer = this.victoryCinematics.remaining;
    sound.stopEngineLoop();
    if (this.activeMissionRun && !this.activeMissionRun.rewardsCommitted) {
      this.commitBattleCredits();
      if (this.profileMode === 'campaign') {
        this.playerSave.hqTree = normalizeHqTree(this.hqTree);
      }
      this.lastSettlementSummary = this.settleScenarioResult(scenarioResult);
      this.syncTemporaryCredits();
      this.cannonAmmo = this.getPlayerMaxCannonAmmo();
      this.missileAmmo = this.atgmOwned ? this.getPlayerMaxMissileAmmo() : 0;
      this.smokeCharges = this.smokeOwned ? this.getPlayerMaxSmokeCharges() : 0;
      if (this.apsOwned) {
        this.playerController.initApsLaunchers(this.getPlayerMaxApsAmmo());
      } else {
        this.apsAmmo = [0, 0, 0, 0];
      }
      this.garageOps.restoreAllComponents();
      this.playerHp = this.playerMaxHp;
      this.saveRepo.savePlayerSave(this.playerSave);
      this.saveRepo.recordMissionRun(this.activeMissionRun);
    }
    this.syncCampaignCredits();
    this.setStatusBanner(
      t(bannerText || this.activeMapRules?.victoryBanner || 'SECTOR SECURED! REMAINING BATTLEFIELD LOOT AUTO-COLLECTED!'),
      5.0
    );
    this.saveProgress();
    this.emitHudUpdate();
  }

  damageEnemyBase(cell, dmg, hitX, hitZ) {
    this.terrainDestruction.damageEnemyBase(cell, dmg, hitX, hitZ);
  }

  restoreCommandBase() {
    this.terrainDestruction.restoreCommandBase();
  }

  /** `fromPlayer`: only crates the player breaks yield loot; enemy fire just destroys their contents. */
  damageTileCell(cell, dmg, hitX, hitZ, fromPlayer = false, hitDir = null) {
    this.terrainDestruction.damageTileCell(cell, dmg, hitX, hitZ, fromPlayer, hitDir);
  }

  destroyTileCell(cell) {
    this.terrainDestruction.destroyTileCell(cell);
  }

  updateBrickRubble(dt) {
    this.terrainDestruction.updateBrickRubble(dt);
  }

  explodeBarrel(cell, fromPlayer = true) {
    this.terrainDestruction.explodeBarrel(cell, fromPlayer);
  }

  updateBarrelExplosions(dt) {
    this.terrainDestruction.updateBarrelExplosions(dt);
  }

  damageEnemy(enemy, dmg, hitMeta = null) { this.enemyCombat.damageEnemy(enemy, dmg, hitMeta); }

  damagePlayer(dmg, componentHit = null, sourceWeapon = null) { this.playerController.damagePlayer(dmg, componentHit, sourceWeapon); }

  updatePowerUps(dt, elapsed) {
    this.powerupsController.updatePowerUps(dt, elapsed);
  }

  applyPowerUp(type) {
    this.powerupsController.applyPowerUp(type);
  }

  updateLasers(dt) {
    this.projectilesController.updateLasers(dt);
  }

  /** Generic small effect burst. The colour picks the effect family so legacy call. */
  spawnSparks(x, y, z, color, count, fxSystem = this.fx) {
    switch (color) {
      case 0x10b981:
        fxSystem.repair(x, y, z, Math.max(2, count));
        break;
      case 0x475569:
        fxSystem.damageSmoke(x, y, z);
        break;
      case 0x06b6d4:
        fxSystem.electric(x, y, z, 0x38e8ff, Math.max(1, Math.round(count / 2)));
        break;
      case 0x38bdf8:
        fxSystem.ricochet(x, y, z);
        break;
      default:
        fxSystem.sparks(x, y, z, color, count);
    }
  }

  /** World-space muzzle position of a rig (falls back to a forward offset). */

  updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      pt.life -= dt;
      if (pt.life <= 0) {
        this.fxGroup.remove(pt.mesh);
        const last = this.particles.length - 1;
        if (i !== last) this.particles[i] = this.particles[last];
        this.particles.pop();
        continue;
      }

      pt.vy -= pt.gravity * dt;
      pt.mesh.position.x += pt.vx * dt;
      pt.mesh.position.y = Math.max(0.05, pt.mesh.position.y + pt.vy * dt);
      pt.mesh.position.z += pt.vz * dt;
      pt.mesh.rotation.x += pt.rotSpeedX * dt;
      pt.mesh.rotation.y += pt.rotSpeedY * dt;

      const s = Math.max(0.05, pt.life / pt.maxLife);
      pt.mesh.scale.setScalar(s);
    }
  }

  checkTankEnemyCollision(e, testX, testZ, radius) {
    return this.physics.checkTankEnemyCollision(e, testX, testZ, radius);
  }

  resolveEnemyCollisions() {
    this.physics.resolveEnemyCollisions();
  }

  checkTankWallCollision(x, z, radius, canCrossWater = false) {
    return this.physics.checkTankWallCollision(x, z, radius, canCrossWater);
  }

  lerpAngle(current, target, alpha) {
    return this.physics.lerpAngle(current, target, alpha);
  }

  emitHudUpdate() {
    if (this._inUpdateStep && this.status === GameStatus.PLAYING) {
      this._hudDirty = true;
      return;
    }
    this._hudDirty = false;
    this.onHudUpdate?.(buildHudSnapshot(this), { ...this.upgrades });
  }

  checkAndIgniteForestOnEnemyKill(enemy) { this.forestFire.checkAndIgniteOnEnemyKill(enemy); }

  dispose() {
    this.tacticalPip?.reset();
    this._shipController?.reset();
    this.isDisposed = true;
    this.scenarioRuntime.end();
    this._helicopterController?.clear?.();
    this._wreckController?.dispose?.();
    this._ambientBirds?.dispose?.();
    this._ambientBirds = null;
    this.saveRepo?.flushPendingSave?.();
    clearRepairStations(this);
    this.perfMonitor?.dispose();
    // Off-scene objects kept alive only so their shader programs stay compiled.
    if (this.shaderWarmup) {
      this.shaderWarmup.batcher?.reset();
      disposeOwned(this.shaderWarmup.meshes);
      disposeOwned(this.shaderWarmup.tiles);
      this.shaderWarmup = null;
    }
    this._tankWarmupRigs?.forEach((root) => disposeOwned(root));
    this._tankWarmupRigs = null;
    this.garageStage?.dispose();
    this.modelFactory.brickModels.dispose();
    this.modelFactory.concreteModels?.dispose?.();
    this.modelFactory.buildingModels?.dispose?.();
    this.modelFactory.landmarkModels?.dispose?.();
    this.modelFactory.worldObjectModels?.dispose?.();
    this.modelFactory?.dispose?.();
    this.tileBatcher?.reset?.();
    this.enemySpawner.clearPendingTimeouts();
    this._airSupportController?.dispose?.();
    this._reconDroneController?.dispose?.();
    this.pendingBarrelExplosions = [];
    this._aiDebugOverlay?.clear();
    this.clock?.dispose();
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);

    window.removeEventListener('keydown', this.handleKeyDown);
    window.removeEventListener('keyup', this.handleKeyUp);
    window.removeEventListener('resize', this.handleResize);
    this._resizeObserver?.disconnect();
    this._resizeObserver = null;
    this._garageRectObserver?.disconnect();
    this._garageRectObserver = null;
    this._garageWindowRect = null;
    window.removeEventListener('pointerup', this.handlePointerUp);
    window.removeEventListener('pointercancel', this.handlePointerUp);
    if (this.handlePageHide) {
      window.removeEventListener('pagehide', this.handlePageHide);
    }
    if (this.handleVisibilityChange && typeof document !== 'undefined') {
      document.removeEventListener('visibilitychange', this.handleVisibilityChange);
    }

    const canvas = this.renderer.domElement;
    canvas.removeEventListener('pointermove', this.handlePointerMove);
    canvas.removeEventListener('pointerdown', this.handlePointerDown);
    canvas.removeEventListener('wheel', this.handleWheel);
    if (this.handleContextMenu) {
      canvas.removeEventListener('contextmenu', this.handleContextMenu);
    }

    this.clearGroup(this.mapGroup);
    this.clearGroup(this.entityGroup);
    this.clearGroup(this.fxGroup);
    this.fx?.dispose?.();
    if (this.groundMesh) {
      this.scene.remove(this.groundMesh);
      this.groundMesh.geometry?.dispose?.();
      this.groundMesh.material?.dispose?.();
      this.groundMesh = null;
    }
    if (this.groundSplatMap) {
      this.groundSplatMap.dispose();
      this.groundSplatMap = null;
    }
    if (this.groundSplatAtlas) {
      this.groundSplatAtlas.dispose();
      this.groundSplatAtlas = null;
    }
    if (this.legacyGroundDecal) {
      this.scene.remove(this.legacyGroundDecal);
      this.legacyGroundDecal.geometry?.dispose?.();
      this.legacyGroundDecal.material?.map?.dispose?.();
      this.legacyGroundDecal.material?.dispose?.();
      this.legacyGroundDecal = null;
    }
    if (this.aimReticle) {
      this.scene.remove(this.aimReticle);
      this.aimReticle.traverse((node) => {
        node.geometry?.dispose?.();
        if (Array.isArray(node.material)) node.material.forEach((m) => m?.dispose?.());
        else node.material?.dispose?.();
      });
      this.aimReticle = null;
    }

    this._envTexture?.dispose();
    this._envTexture = null;
    this._sectorEnv?.texture.dispose();
    this._sectorEnv = null;
    this.urbanGroundTexture?.dispose();
    if (this.perimeterMesh) {
      this.perimeterMesh.traverse(node => { if (node.isInstancedMesh) node.dispose(); });
      disposeOwned(this.perimeterMesh);
    }
    this.renderer.dispose();
    if (canvas.parentElement === this.container) {
      this.container.removeChild(canvas);
    }
  }
}
