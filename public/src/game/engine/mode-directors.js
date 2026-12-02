/** Survival wave director and Contract mission director (cargo, sabotage, extraction). */

import { DURABILITY, HYDRA, INFERNO, MAMMOTH, TITAN } from '../constants.js';
import { EnemyClass, GameStatus, TileType } from '../types.js';
import { GRID_SIZE, TILE_SIZE } from '../levels.js';
import { sound } from '../sound.js';
import { breachPointToward } from '../terrains/breach-models.js';
import { setCellObject } from '../terrains/layers.js';
import { createSquadDirector } from '../../sim/behavior/index.js';
import {
  CARGO_STATUS,
  CONTRACT_TIMING,
  CONTRACT_TYPES,
  LAST_CARGO_GATES,
  buildContractHudSnapshot,
  commitContractCargoDelivery,
  startCargoLoading,
  startContractExtraction,
  stepContractCargo,
  stepContractScheduler,
} from '../../sim/contract.js';
import {
  SURVIVAL_CONFIG,
  buildSurvivalWaveSpec,
  recordSurvivalRun,
} from '../../sim/survival.js';
import { t } from '../../i18n/index.js';

/** Escorts a Sector Boss may call mid-fight; preloaded with Survival boss waves. */
const SURVIVAL_BOSS_ESCORT_CLASSES = Object.freeze({
  [EnemyClass.BOSS_MAMMOTH]: MAMMOTH.ESCORT_CLASSES,
  [EnemyClass.BOSS_HYDRA]: HYDRA.ESCORT_CLASSES,
  [EnemyClass.BOSS_INFERNO]: INFERNO.ESCORT_CLASSES,
  [EnemyClass.BOSS_TITAN]: TITAN.ESCORT_CLASSES,
});

/** Longest a due wave waits for its tank models to finish loading and shader warmup (seconds). */
const WAVE_MODEL_MAX_WAIT_SEC = 4;

/** Every enemy class a Survival wave can put on the field (roster, boss and the boss's escorts). */
function survivalWaveEnemyClasses(spec) {
  if (!spec) return [];
  const classes = new Set(spec.roster || []);
  if (spec.bossClass) {
    classes.add(spec.bossClass);
    for (const escort of SURVIVAL_BOSS_ESCORT_CLASSES[spec.bossClass] || []) classes.add(escort);
  }
  return [...classes];
}

export class SurvivalDirector {
  constructor(engine) {
    this.engine = engine;
    /** { state, wave, ready } for the wave whose models are loading / loaded. */
    this.wavePreload = null;
    /** { state, waveNumber, isEarlyCall, waitSec } while a due wave waits for its models. */
    this.pendingWave = null;
  }

  /**
   * Loads the GLBs of the given wave and waits for their shader / texture warmup
   * (engine.warmupTankShaders via onModelReady). Runs during the intermission so
   * no model is parsed or compiled in the middle of combat. Returns true once ready.
   */
  preloadWave(waveNumber) {
    const e = this.engine;
    const state = e.survivalState;
    if (!state) return true;
    const wave = Math.max(1, Math.floor(waveNumber));
    const current = this.wavePreload;
    if (current && current.state === state && current.wave === wave) return current.ready;

    const entry = { state, wave, ready: false };
    this.wavePreload = entry;
    const classes = survivalWaveEnemyClasses(buildSurvivalWaveSpec(wave));
    if (buildSurvivalWaveSpec(wave).helicopterRaid) {
      e.helicopterController?.preloadGlbModel?.();
    }
    const loading = e.modelFactory?.ensureEnemyModels?.(classes);
    if (!loading || e.isSoftwareGl) {
      entry.ready = true;
      return true;
    }
    Promise.resolve(loading)
      .then(() => Promise.all(
        classes.map((enemyClass) => e._tankWarmupPromises?.get(enemyClass)).filter(Boolean)
      ))
      .catch(() => {})
      .finally(() => {
        entry.ready = true;
      });
    return false;
  }

  /**
   * Starts a wave once its models are ready; otherwise holds it for at most
   * WAVE_MODEL_MAX_WAIT_SEC (see stepPendingWave) instead of spawning
   * placeholder rigs that hot-swap their model mid-fight.
   */
  requestWave(waveNumber, isEarlyCall = false) {
    const e = this.engine;
    if (!e.survivalState) return;
    if (this.preloadWave(waveNumber)) {
      this.pendingWave = null;
      this.startWave(waveNumber, isEarlyCall);
      return;
    }
    this.pendingWave = { state: e.survivalState, waveNumber, isEarlyCall, waitSec: 0 };
  }

  /** Advances a held wave start. Returns true while the wave is still waiting for its models. */
  stepPendingWave(dt) {
    const e = this.engine;
    const pending = this.pendingWave;
    if (!pending) return false;
    if (pending.state !== e.survivalState) {
      this.pendingWave = null;
      return false;
    }
    pending.waitSec += dt;
    if (!this.preloadWave(pending.waveNumber) && pending.waitSec < WAVE_MODEL_MAX_WAIT_SEC) {
      return true;
    }
    this.pendingWave = null;
    this.startWave(pending.waveNumber, pending.isEarlyCall);
    return false;
  }

  startWave(waveNumber = 1, isEarlyCall = false) {
    const e = this.engine;
    if (!e.survivalState) return;
    if (waveNumber > 1 && !e.survivalState.currentWaveCleared) {
      const prevReward = e.survivalState.waveSpec?.waveRewardCredits || 300;
      if (e.addBattleCredits) {
        e.addBattleCredits(prevReward);
      } else {
        if (e.playerSave) {
          e.playerSave.credits = (e.playerSave.credits || 0) + prevReward;
        }
        e.creditsEarnedThisMission = (e.creditsEarnedThisMission || 0) + prevReward;
      }
      e.survivalState.lastWaveReward = prevReward;
      e.survivalState.wavesCleared = Math.max(
        e.survivalState.wavesCleared || 0,
        waveNumber - 1
      );
    }

    const spec = buildSurvivalWaveSpec(waveNumber);
    e.survivalState.wave = spec.wave;
    e.survivalState.phase = 'combat';
    e.survivalState.currentWaveCleared = false;
    e.survivalState.waveTimer = SURVIVAL_CONFIG.WAVE_INTERVAL_SEC;
    e.survivalState.waveDuration = SURVIVAL_CONFIG.WAVE_INTERVAL_SEC;
    e.survivalState.intermissionTimer = 0;
    e.survivalState.waveSpec = spec;
    e.survivalState.nextWaveSpec = buildSurvivalWaveSpec(spec.wave + 1);
    this.pendingWave = null;
    // Normally loaded during the intermission; this only catches waves started without one.
    this.preloadWave(spec.wave);

    e.enemySpawnQueue =
      spec.wave === 1
        ? [...spec.roster]
        : [...(e.enemySpawnQueue || []), ...spec.roster];
    e.enemiesRemainingToSpawn = e.enemySpawnQueue.length;
    e.bossSpawned = false;
    e.bossSequenceStarted = false;
    e.spawnTimer = 0.7;
    e.squadDirector = createSquadDirector({ maxAttackers: spec.maxAttackers });

    if (spec.wave >= 2) {
      this.spawnWaveSupplies(
        SURVIVAL_CONFIG.SUPPLY_CRATES_PER_WAVE,
        SURVIVAL_CONFIG.BARRELS_PER_WAVE
      );
    }

    if (spec.helicopterRaid) {
      e.helicopterController?.configureRaid?.({
        enabled: true,
        firstDelaySec: 8,
        repeatIntervalSec: 0,
        maxRaids: 1,
      });
    }

    const openingBatch = Math.min(3, spec.maxConcurrentEnemies, e.enemiesRemainingToSpawn);
    for (let i = 0; i < openingBatch; i++) {
      e.spawnEnemy();
    }

    if (isEarlyCall) {
      e.setStatusBanner(
        t('WAVE {wave}: {title} (+${EARLY_CALL_BONUS} EARLY CALL BONUS)', { wave: spec.wave, title: t(spec.title), EARLY_CALL_BONUS: SURVIVAL_CONFIG.EARLY_CALL_BONUS }),
        3.6
      );
    } else if (spec.isBossWave) {
      sound.playBossAlarm();
      e.setStatusBanner(
        t('⚠ BOSS WAVE {wave}: {bossName} & ESCORT INBOUND!', { wave: spec.wave, bossName: spec.bossName }),
        4.2
      );
    } else {
      e.setStatusBanner(
        t('WAVE {wave}: {title} ({totalHostiles} HOSTILES)', { wave: spec.wave, title: t(spec.title), totalHostiles: spec.totalHostiles }),
        3.4
      );
    }
    e.emitHudUpdate();
  }

  spawnWaveSupplies(crateCount = 3, barrelCount = 2) {
    const e = this.engine;
    let cratesPlaced = 0;
    for (let attempt = 0; attempt < 60 && cratesPlaced < crateCount; attempt++) {
      const r = 4 + Math.floor(Math.random() * (GRID_SIZE - 8));
      const c = 4 + Math.floor(Math.random() * (GRID_SIZE - 8));
      const cell = e.grid[r]?.[c];
      if (!cell || cell.type !== TileType.EMPTY) continue;
      const { x, z } = e.gridToWorld(r, c);
      if (Math.hypot(e.playerX - x, e.playerZ - z) < 3.5) continue;
      if (e.enemies.some((enemy) => Math.hypot(enemy.x - x, enemy.z - z) < 3.0)) continue;
      const mesh = e.modelFactory.createBoxesBlock();
      mesh.position.set(x, 0, z);
      e.mapGroup.add(mesh);
      setCellObject(cell, TileType.BOXES);
      cell.hp = 2;
      cell.maxHp = 2;
      cell.mesh = mesh;
      cell.subMeshes = undefined;
      cratesPlaced++;
    }

    let barrelsPlaced = 0;
    for (let attempt = 0; attempt < 40 && barrelsPlaced < barrelCount; attempt++) {
      const r = 4 + Math.floor(Math.random() * (GRID_SIZE - 8));
      const c = 4 + Math.floor(Math.random() * (GRID_SIZE - 8));
      const cell = e.grid[r]?.[c];
      if (!cell || cell.type !== TileType.EMPTY) continue;
      const { x, z } = e.gridToWorld(r, c);
      if (Math.hypot(e.playerX - x, e.playerZ - z) < 4.5) continue;
      if (e.enemies.some((enemy) => Math.hypot(enemy.x - x, enemy.z - z) < 3.0)) continue;
      const barrel = e.modelFactory.createBarrelBlock();
      barrel.position.set(x, 0, z);
      e.mapGroup.add(barrel);
      setCellObject(cell, TileType.BARREL);
      cell.hp = 1;
      cell.maxHp = 1;
      cell.mesh = barrel;
      cell.subMeshes = undefined;
      cell._exploding = false;
      barrelsPlaced++;
    }
    e.tileBatcher?.sync();
  }

  onWaveCleared() {
    const e = this.engine;
    if (!e.survivalState || e.survivalState.currentWaveCleared) return;
    const spec = e.survivalState.waveSpec;
    e.survivalState.currentWaveCleared = true;
    e.survivalState.wavesCleared = Math.max(
      e.survivalState.wavesCleared || 0,
      e.survivalState.wave
    );
    const reward = spec?.waveRewardCredits || 300;
    if (e.addBattleCredits) {
      e.addBattleCredits(reward);
    } else {
      if (e.playerSave) {
        e.playerSave.credits = (e.playerSave.credits || 0) + reward;
      }
      e.creditsEarnedThisMission = (e.creditsEarnedThisMission || 0) + reward;
    }
    e.survivalState.lastWaveReward = reward;

    if (spec?.isBossWave && e.baseAlive) {
      e.setBasePerimeterMaterial(TileType.CONCRETE);
    }

    e.survivalState.phase = 'intermission';
    e.survivalState.intermissionTimer = Math.max(0.5, e.survivalState.waveTimer || 0);
    e.survivalState.intermissionDuration = Math.max(
      1,
      e.survivalState.intermissionTimer
    );
    // Load and warm the next wave's tank models while the field is quiet.
    this.preloadWave(e.survivalState.wave + 1);
    sound.playPowerUp();
    e.setStatusBanner(
      t('WAVE {wave} CLEARED! +${reward} CREDITS · NEXT WAVE IN {waveTimer}s ([N] CALL NOW +${EARLY_CALL_BONUS})', { wave: e.survivalState.wave, reward, waveTimer: Math.ceil(
        e.survivalState.waveTimer || 0
      ), EARLY_CALL_BONUS: SURVIVAL_CONFIG.EARLY_CALL_BONUS }),
      4.5
    );
    e.emitHudUpdate();
  }

  callNextWave() {
    const e = this.engine;
    if (
      !e.survivalState ||
      this.pendingWave?.state === e.survivalState ||
      e.status !== GameStatus.PLAYING ||
      (e.survivalState.phase !== 'intermission' && e.enemiesRemainingToSpawn > 0)
    ) {
      return false;
    }
    const bonus = SURVIVAL_CONFIG.EARLY_CALL_BONUS;
    if (e.addBattleCredits) {
      e.addBattleCredits(bonus);
    } else {
      if (e.playerSave) {
        e.playerSave.credits = (e.playerSave.credits || 0) + bonus;
      }
      e.creditsEarnedThisMission = (e.creditsEarnedThisMission || 0) + bonus;
    }
    e.survivalState.earlyWaveCalls = (e.survivalState.earlyWaveCalls || 0) + 1;
    sound.playPowerUp();
    this.requestWave(e.survivalState.wave + 1, true);
    return true;
  }

  onHoldVictory() {
    const e = this.engine;
    if (!e.survivalState || e.survivalState.victoryAchieved || !e.baseAlive) return;
    e.survivalState.victoryAchieved = true;
    const campaignSave = e.campaignSaveRepo?.loadPlayerSave();
    if (campaignSave) {
      e.survivalState.recordSummary = recordSurvivalRun(
        campaignSave,
        e.survivalState,
        e.kills
      );
      e.campaignSaveRepo.savePlayerSave(campaignSave);
    }
    e.status = GameStatus.SECTOR_CLEAR;
    sound.stopEngineLoop();
    sound.playPowerUp();
    e.setStatusBanner(
      t('ÉLYSÉE PALACE HELD FOR 7:00! PARIS SECURED — EXTRACT OR CONTINUE IN OVERTIME!'),
      5.0
    );
    e.emitHudUpdate();
  }

  enterOvertime() {
    const e = this.engine;
    if (!e.survivalState) return false;
    e.survivalState.overtime = true;
    e.survivalState.victoryAchieved = true;
    e.status = GameStatus.PLAYING;
    if (e.survivalState.wave < 8 && e.enemies.length === 0 && e.enemiesRemainingToSpawn === 0) {
      this.requestWave(8, false);
    } else {
      e.setStatusBanner(
        t('OVERTIME ENGAGED! HOLD THE ÉLYSÉE PALACE FOR A NEW SURVIVAL RECORD!'),
        4.0
      );
      e.emitHudUpdate();
    }
    return true;
  }
}

export class ContractDirector {
  constructor(engine) {
    this.engine = engine;
  }

  spawnEnemy(enemyClass, assignment, groupEntry) {
    const e = this.engine;
    const gateIds = [
      assignment?.gateId,
      groupEntry?.primaryGateId,
      groupEntry?.secondaryGateId,
    ].filter(Boolean);
    const uniqueGateIds = [...new Set(gateIds)];

    for (const gateId of uniqueGateIds) {
      const gate = LAST_CARGO_GATES[gateId];
      if (!gate) continue;
      for (const dc of [0, -1, 1]) {
        const col = gate.col + dc;
        const entryRow = gate.entryTarget?.row ?? 3;
        const cell = e.grid[0]?.[col];
        if (!cell || cell.type !== TileType.EMPTY) continue;
        const borderPos = e.gridToWorld(0, col);
        // Never spawn near the player or on top of an existing enemy
        if (Math.hypot(e.playerX - borderPos.x, e.playerZ - borderPos.z) < 10.0) continue;
        if (e.enemies.some((enemy) => Math.hypot(enemy.x - borderPos.x, enemy.z - borderPos.z) < 2.3)) continue;

        const targetPos = e.gridToWorld(entryRow, col);
        const spawnZ = -((GRID_SIZE * TILE_SIZE) / 2) - 2.8;
        e.createEnemyAt(enemyClass, borderPos.x, spawnZ, false, targetPos);
        const spawned = e.enemies.at(-1);
        if (spawned) {
          spawned.campaignPatrolRoute = assignment?.patrolRoute || [{ row: entryRow, col }];
          spawned.contractHomeZone = assignment?.homeZone || null;
          spawned.contractAssignment = assignment || null;
        }
        return true;
      }
    }
    return false;
  }

  isPlayerMoving() {
    const e = this.engine;
    const moveKeysPressed = Boolean(
      e.keys.KeyW ||
        e.keys.ArrowUp ||
        e.keys.KeyS ||
        e.keys.ArrowDown ||
        e.keys.KeyA ||
        e.keys.ArrowLeft ||
        e.keys.KeyD ||
        e.keys.ArrowRight
    );
    return moveKeysPressed || Math.abs(e.playerForwardSpeed || 0) > 0.15;
  }

  startCargoLoad() {
    const e = this.engine;
    if (!e.contractState || e.status !== GameStatus.PLAYING) return false;
    const isSabotage = e.contractState.contractType === CONTRACT_TYPES.SABOTAGE_PROTOCOL;
    const res = startCargoLoading(
      e.contractState,
      e.playerX,
      e.playerZ,
      this.isPlayerMoving(),
      TILE_SIZE
    );
    if (res.started && !res.alreadyLoading) {
      sound.playCargoLoad();
      e.setStatusBanner(
        isSabotage ? t('ARMING DEMOLITION CHARGE — HOLD POSITION FOR 2.5s!') : t('LOADING DATA CONTAINER — HOLD POSITION FOR 2.0s'),
        2.2
      );
      e.emitHudUpdate();
      return true;
    }
    if (!res.started && res.reason) {
      e.setStatusBanner(t(res.reason).toUpperCase(), 2.0);
    }
    return false;
  }

  startExtract() {
    const e = this.engine;
    if (!e.contractState || e.status !== GameStatus.PLAYING) return false;
    const res = startContractExtraction(e.contractState, e.playerX, e.playerZ);
    if (res.started && !res.alreadyActive) {
      sound.playContractExtract();
      e.setStatusBanner(t('EXTRACTION INITIATED — STAY ON PAD FOR 3.0s!'), 3.0);
      e.emitHudUpdate();
      return true;
    }
    if (!res.started && res.reason) {
      e.setStatusBanner(t(res.reason).toUpperCase(), 2.0);
    }
    return false;
  }

  interactObjective() {
    const e = this.engine;
    if (!e.contractState || e.status !== GameStatus.PLAYING) return false;
    const isSabotage = e.contractState.contractType === CONTRACT_TYPES.SABOTAGE_PROTOCOL;
    const snap = buildContractHudSnapshot(e.contractState, e.playerX, e.playerZ, TILE_SIZE);
    if (snap?.canLoadCargo) {
      return this.startCargoLoad();
    }
    if (snap?.canExtract) {
      return this.startExtract();
    }
    if (snap?.armedCargo) {
      e.setStatusBanner(t('CHARGE ARMED — CLEAR THE 3-CELL BLAST ZONE BEFORE DETONATION!'), 2.4);
    } else if (snap?.carriedCargo) {
      e.setStatusBanner(t('DRIVE ONTO THE SOUTHERN DELIVERY PAD AND HOLD FOR 2.0s TO UNLOAD'), 2.4);
    } else {
      e.setStatusBanner(
        isSabotage ? t('STOP WITHIN 1.5 CELLS OF A RADAR RELAY AND PRESS [F] TO PLANT CHARGE') : t('STOP WITHIN 1.5 CELLS OF A DATA CONTAINER AND PRESS [F] TO LOAD'),
        2.4
      );
    }
    return false;
  }

  detonateSabotageRelay(relay) {
    const e = this.engine;
    if (!relay) return;
    const { x, z, row, col } = relay;
    sound.playEnvironmentalExplosion({ x, z });
    e.screenShake = Math.max(e.screenShake, 0.9);
    e.fx.explosion(x, 0.7, z, { scale: 2.25, boss: true, tint: 0xa855f7 });
    e.fx.shockwave(x, 0.12, z, 0.5, 6.2, 0xc084fc, 0.55);
    e.fx.scorch(x, z, 3.2);
    e.fx.sparks(x, 0.7, z, 0xe879f9, 32, { speed: 2.8, up: 1.8 });

    const blastRadius = CONTRACT_TIMING.BLAST_RADIUS_CELLS * TILE_SIZE;
    const maxDamage = 42;

    const targets = [...e.enemies];
    for (let i = targets.length - 1; i >= 0; i--) {
      const enemy = targets[i];
      if (!enemy || enemy.hp <= 0) continue;
      const dist = Math.hypot(enemy.x - x, enemy.z - z);
      if (dist <= blastRadius) {
        const falloff = 1 - (dist / blastRadius) * 0.45;
        const dmg = Math.round(maxDamage * Math.max(0.45, falloff));
        e.damageEnemy(enemy, dmg, x, z);
        e.fx.armorHit(enemy.x, 0.6, enemy.z, { scale: 1.35, colorHex: 0xc084fc });
      }
    }

    if (e.playerHp > DURABILITY.ZERO_HP) {
      const pDist = Math.hypot(e.playerX - x, e.playerZ - z);
      if (pDist <= blastRadius) {
        const falloff = 1 - (pDist / blastRadius) * 0.5;
        const dmg = Math.round(32 * Math.max(0.35, falloff));
        e.damagePlayer(dmg);
        e.fx.armorHit(e.playerX, 0.6, e.playerZ, { scale: 1.35, colorHex: 0xef4444 });
      }
    }

    for (let dr = -2; dr <= 2; dr++) {
      for (let dc = -2; dc <= 2; dc++) {
        if (Math.hypot(dr, dc) > 2.3) continue;
        const neighbor = e.grid[row + dr]?.[col + dc];
        if (!neighbor || neighbor.type === TileType.EMPTY) continue;
        const nPos = e.gridToWorld(neighbor.row, neighbor.col);
        if (neighbor.type === TileType.BRICK || neighbor.type === TileType.FOREST) {
          e.destroyTileCell(neighbor);
        } else if (neighbor.type === TileType.CONCRETE) {
          const hit = breachPointToward(nPos.x, nPos.z, x, z);
          e.damageTileCell(neighbor, 6, hit.x, hit.z);
        } else if (neighbor.type === TileType.BARREL && !neighbor._exploding) {
          e.explodeBarrel(neighbor, true);
        }
      }
    }
  }

  update(dt, elapsed) {
    const e = this.engine;
    if (!e.contractState) return;
    const isSabotage = e.contractState.contractType === CONTRACT_TYPES.SABOTAGE_PROTOCOL;
    const isMoving = this.isPlayerMoving();
    const events = stepContractCargo(e.contractState, dt, {
      playerX: e.playerX,
      playerZ: e.playerZ,
      isMoving,
      tileSize: TILE_SIZE,
    });

    if (events.loadCancelled) {
      e.setStatusBanner(
        isSabotage ? t('CHARGE ARMING CANCELLED — REMAIN STATIONARY WITHIN 1.5 CELLS') : t('CARGO LOADING CANCELLED — REMAIN STATIONARY WITHIN 1.5 CELLS'),
        2.2
      );
      e.emitHudUpdate();
    }

    if (events.armedCargo) {
      sound.playBossAlarm();
      const extra =
        events.triggeredGroup === 'G1'
          ? ` · ${t('STEALTH HUNTERS alerted!')}`
          : events.triggeredGroup
          ? ` · ${t('{group} QRF INBOUND!', { group: events.triggeredGroup })}`
          : '';
      e.setStatusBanner(
        t('CHARGE ARMED ON {name} — DETONATION IN 8.0s! CLEAR 3-CELL RADIUS!{extra}', { name: t(events.armedCargo.name).toUpperCase(), extra }),
        4.2
      );
      e.emitHudUpdate();
    }

    if (events.loadedCargo) {
      sound.playCargoLoad();
      const extra =
        events.triggeredGroup === 'G1'
          ? ` · ${t('TERMINAL ALARM TRIGGERED!')}`
          : events.triggeredGroup
          ? ` · ${t('{group} REINFORCEMENTS QUEUED!', { group: events.triggeredGroup })}`
          : '';
      e.setStatusBanner(
        t('{name} LOADED — RETURN TO SOUTH DELIVERY PAD{extra}', { name: t(events.loadedCargo.name).toUpperCase(), extra }),
        3.6
      );
      e.emitHudUpdate();
    }

    if (events.unloadReset) {
      e.setStatusBanner(t('UNLOADING RESET — REMAIN ON DELIVERY PAD FOR 2.0s'), 2.2);
      e.emitHudUpdate();
    }

    if (events.detonatedCargo) {
      this.detonateSabotageRelay(events.detonatedCargo);
    }

    if (events.deliveredCargo) {
      if (!events.detonatedCargo) {
        sound.playCargoDeliver();
      }
      const payout = commitContractCargoDelivery(
        e.playerSave,
        e.activeMissionRun,
        events.deliveredCargo.id
      );
      if (payout.paid) {
        events.deliveredCargo.rewardPaid = true;
        e.temporaryCredits = Math.max(0, Math.floor(e.temporaryCredits ?? 0)) + payout.amount;
        e.creditsEarnedThisMission = (e.creditsEarnedThisMission || 0) + payout.amount;
        e.saveRepo.savePlayerSave(e.playerSave);
        e.syncCampaignCredits();
      }
      const delivered = e.contractState.deliveredCount;
      const params = { code: events.deliveredCargo.code, amount: payout.amount };
      if (delivered === 1) {
        e.setStatusBanner(
          isSabotage
            ? t('RELAY {code} DEMOLISHED (+${amount} SECURED) — 1/2 DEMOLISHED!', params)
            : t('CARGO {code} DELIVERED (+${amount} SECURED) — 1/2 DELIVERED!', params),
          3.6
        );
      } else if (delivered === 2) {
        e.setStatusBanner(
          isSabotage
            ? t('RELAY {code} DEMOLISHED (+${amount} SECURED) — EXTRACTION READY [F] OR RISK 3RD RELAY (+$4,000)!', params)
            : t('CARGO {code} DELIVERED (+${amount} SECURED) — EXTRACTION READY [F] OR RISK 3RD CARGO (+$4,000)!', params),
          4.5
        );
      } else {
        e.setStatusBanner(
          isSabotage
            ? t('ALL 3 RELAYS DEMOLISHED (+${amount} SECURED) — HEAD SOUTH TO EXTRACTION PAD [F]!', params)
            : t('ALL 3 CARGOS DELIVERED (+${amount} SECURED) — HEAD SOUTH TO EXTRACTION PAD [F]!', params),
          4.5
        );
      }
      e.emitHudUpdate();
    }

    if (events.extractCancelled) {
      e.setStatusBanner(t('EXTRACTION CANCELLED — REMAIN ON THE EXTRACTION PAD!'), 2.4);
      e.emitHudUpdate();
    }

    if (events.extracted) {
      sound.playContractExtract();
      e.triggerMissionVictory(
        e.contractState.deliveredCount >= 3
          ? isSabotage
            ? 'BLACKOUT PROTOCOL COMPLETE — ALL 3 RELAYS DEMOLISHED & BONUS SECURED!'
            : 'FULL CONTRACT EXTRACTION COMPLETE — ALL 3 CONTAINERS & BONUS SECURED!'
          : isSabotage
          ? 'BLACKOUT PROTOCOL COMPLETE — RADAR RELAYS DEMOLISHED!'
          : 'CONTRACT EXTRACTION COMPLETE — DATA CONTAINERS SECURED!'
      );
      return;
    }

    stepContractScheduler(
      e.contractState,
      dt,
      e.enemies.length,
      (unitType, assignment, groupEntry) => this.spawnEnemy(unitType, assignment, groupEntry),
      (group) => {
        sound.playBossAlarm();
        const gateLabel = LAST_CARGO_GATES[group.primaryGateId]?.label || 'NORTH GATE';
        e.setStatusBanner(t('{label} · {gateLabel} IN 6s', { label: t(group.label), gateLabel }), 3.6);
      }
    );
    e.enemiesRemainingToSpawn =
      e.contractState.scheduler.totalBudget - e.contractState.scheduler.totalSpawned;

    // Update 3D visuals for containers / relays, carried indicator, and delivery pad
    if (e.contractCargoMeshes) {
      for (const c of e.contractState.containers) {
        const mesh = e.contractCargoMeshes.get(c.id);
        if (!mesh) continue;
        const isArmed = c.status === CARGO_STATUS.ARMED;
        const visible =
          c.status === CARGO_STATUS.AVAILABLE ||
          c.status === CARGO_STATUS.LOADING ||
          isArmed;
        mesh.visible = visible;
        if (visible && mesh.userData) {
          if (mesh.userData.dataCrest) {
            mesh.userData.dataCrest.rotation.y = elapsed * (isArmed ? 9.5 : 2.2);
          }
          if (mesh.userData.ringMat) {
            mesh.userData.ringMat.opacity =
              c.status === CARGO_STATUS.LOADING || isArmed
                ? 0.55 + Math.sin(elapsed * 16) * 0.4
                : 0.85;
          }
          if (mesh.userData.blastRing && mesh.userData.blastRingMat) {
            mesh.userData.blastRing.visible = isArmed;
            if (isArmed) {
              mesh.userData.blastRingMat.opacity = 0.45 + Math.sin(elapsed * 18) * 0.35;
            }
          }
        }
      }
    }

    if (e.carriedCargoIndicator) {
      const isCarrying = Boolean(e.contractState.carriedCargoId);
      e.carriedCargoIndicator.visible = isCarrying;
      if (isCarrying && e.carriedCargoIndicator.userData?.diamond) {
        e.carriedCargoIndicator.userData.diamond.rotation.y = elapsed * 2.6;
      }
    }

    if (e.contractPadMesh?.userData?.borderMat) {
      const mat = e.contractPadMesh.userData.borderMat;
      if (e.contractState.extraction.available) {
        mat.color.setHex(0x10b981);
        mat.emissive.setHex(0x059669);
      } else if (e.contractState.carriedCargoId) {
        mat.color.setHex(0xf59e0b);
        mat.emissive.setHex(0xd97706);
      } else {
        mat.color.setHex(0x38bdf8);
        mat.emissive.setHex(0x0284c7);
      }
    }
  }
}

