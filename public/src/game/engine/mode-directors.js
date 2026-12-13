/** Survival wave director and Contract mission director (recon, towing, barge delivery). */

import { ContractScenario } from './contract-scenario.js';
import { ENEMY_VISIBILITY, HYDRA, INFERNO, MAMMOTH, TITAN } from '../constants.js';
import { EnemyClass, GameStatus, TileType } from '../types.js';
import { GRID_SIZE, TILE_SIZE } from '../levels.js';
import { sound } from '../sound.js';
import { isTilePassable } from '../terrains/layers.js';
import { createSquadDirector } from '../../sim/behavior/index.js';
import {
  CARGO_STATUS,
  CONTRACT_TUNING,
  addCableStrain,
  commitContractCargoDelivery,
  commitManifestBonus,
  contractEnemiesRemaining,
  fireScanPulse,
  getContractMovementModifiers,
  getTowedContainer,
  interactContainer,
  recoverManifest,
  releaseTowedContainer,
  revealContainersWhere,
  stepContract,
  stepContractScheduler,
} from '../../sim/contract.js';
import {
  SURVIVAL_CONFIG,
  buildSurvivalWaveSpec,
  canLaunchSurvivalHelicopterRaid,
  getSurvivalWaveClearBonus,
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
    const classes = survivalWaveEnemyClasses(buildSurvivalWaveSpec(wave, e.activeMissionDifficulty));
    const nextRaidSec = state.nextHelicopterRaidSec ?? Infinity;
    if (nextRaidSec - state.elapsedSec <= SURVIVAL_CONFIG.WAVE_INTERVAL_SEC * 2) {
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

    const spec = buildSurvivalWaveSpec(waveNumber, e.activeMissionDifficulty);
    e.survivalState.wave = spec.wave;
    e.survivalState.phase = 'combat';
    e.survivalState.currentWaveCleared = false;
    e.survivalState.waveTimer = SURVIVAL_CONFIG.WAVE_INTERVAL_SEC;
    e.survivalState.waveDuration = SURVIVAL_CONFIG.WAVE_INTERVAL_SEC;
    e.survivalState.intermissionTimer = 0;
    e.survivalState.waveSpec = spec;
    e.survivalState.nextWaveSpec = buildSurvivalWaveSpec(spec.wave + 1, e.activeMissionDifficulty);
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
    e.enemySpawner.cancelBossApproach();
    e.spawnTimer = 0.7;
    e.squadDirector = createSquadDirector({ maxAttackers: spec.maxAttackers });

    const openingBatch = Math.min(3, spec.maxConcurrentEnemies, e.enemiesRemainingToSpawn);
    for (let i = 0; i < openingBatch; i++) {
      e.spawnEnemy();
    }

    if (spec.isBossWave) {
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
    const clearBonus =
      (e.survivalState.waveTimer || 0) > 0
        ? getSurvivalWaveClearBonus(e.survivalState.wave)
        : 0;
    const totalReward = reward + clearBonus;
    if (e.addBattleCredits) {
      e.addBattleCredits(totalReward);
    } else {
      if (e.playerSave) {
        e.playerSave.credits = (e.playerSave.credits || 0) + totalReward;
      }
      e.creditsEarnedThisMission = (e.creditsEarnedThisMission || 0) + totalReward;
    }
    e.survivalState.lastWaveReward = totalReward;

    if (spec?.isBossWave && e.baseAlive) {
      e.setBasePerimeterMaterial(TileType.CONCRETE);
    }
    this.dropWaveAirSupply(spec);

    e.survivalState.phase = 'intermission';
    e.survivalState.intermissionTimer = Math.max(0.5, e.survivalState.waveTimer || 0);
    e.survivalState.intermissionDuration = Math.max(
      1,
      e.survivalState.intermissionTimer
    );
    // Load and warm the next wave's tank models while the field is quiet.
    this.preloadWave(e.survivalState.wave + 1);
    sound.playPowerUp();
    const waveTimerSec = Math.ceil(e.survivalState.waveTimer || 0);
    e.setStatusBanner(
      clearBonus > 0
        ? t('WAVE {wave} CLEARED! +${reward} (+${clearBonus} CLEAR BONUS) · NEXT WAVE IN {waveTimer}s ([N] CALL NOW)', {
            wave: e.survivalState.wave,
            reward,
            clearBonus,
            waveTimer: waveTimerSec,
          })
        : t('WAVE {wave} CLEARED! +${reward} CREDITS · NEXT WAVE IN {waveTimer}s ([N] CALL NOW)', {
            wave: e.survivalState.wave,
            reward,
            waveTimer: waveTimerSec,
          }),
      4.5
    );
    e.emitHudUpdate();
  }

  /** Launches the timed helicopter raid when it is due, unless a boss is on the field or about to arrive. */
  stepHelicopterRaids() {
    const e = this.engine;
    const state = e.survivalState;
    if (!state || state.elapsedSec < (state.nextHelicopterRaidSec ?? Infinity)) return;
    state.nextHelicopterRaidSec += SURVIVAL_CONFIG.HELICOPTER_RAID_INTERVAL_SEC;
    const bossAlive = e.enemies.some((enemy) => enemy.isBoss && enemy.hp > 0 && !enemy._removed);
    if (!canLaunchSurvivalHelicopterRaid(state, { bossAlive })) return;
    e.helicopterController?.configureRaid?.({
      enabled: true,
      firstDelaySec: 0,
      repeatIntervalSec: 0,
      maxRaids: 1,
    });
  }

  /** Free max-level supply air drops for a cleared wave (more after a boss wave). */
  dropWaveAirSupply(spec) {
    const e = this.engine;
    const shells = e.getHqBonuses?.()?.airdropShells ?? 0;
    const count = spec?.isBossWave
      ? SURVIVAL_CONFIG.BOSS_WAVE_AIR_DROPS
      : SURVIVAL_CONFIG.WAVE_AIR_DROPS;
    for (let i = 0; i < count; i++) {
      e.powerupsController?.spawnAirDrop({
        shells,
        repairKits: SURVIVAL_CONFIG.AIR_DROP_REPAIR_KITS,
        smoke: 1,
      });
    }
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
    e.survivalState.earlyWaveCalls = (e.survivalState.earlyWaveCalls || 0) + 1;
    sound.playPowerUp();
    this.requestWave(e.survivalState.wave + 1, true);
    return true;
  }
}

export class ContractDirector {
  constructor(engine) {
    this.engine = engine;
  }

  setupScenario() {
    this.scenario = new ContractScenario(this.engine);
  }

  /** Spawns a contract unit at its gate (or a neighbouring gate column) on the north edge. */
  spawnEnemy(enemyClass, assignment, group) {
    const e = this.engine;
    const state = e.contractState;
    const gates = [
      state.gates.find((g) => g.id === assignment?.gateId),
      ...state.gates,
    ].filter(Boolean);
    for (const gate of [...new Set(gates)]) {
      for (const dc of [0, -1, 1]) {
        const col = gate.col + dc;
        const cell = e.grid[gate.row]?.[col];
        if (!cell || !isTilePassable(cell.type)) continue;
        const borderPos = e.gridToWorld(gate.row, col);
        if (Math.hypot(e.playerX - borderPos.x, e.playerZ - borderPos.z) < 10.0) continue;
        if (e.enemies.some((enemy) => Math.hypot(enemy.x - borderPos.x, enemy.z - borderPos.z) < 2.3)) continue;
        const entryRow = Math.min(GRID_SIZE - 1, gate.row + 3);
        const targetPos = e.gridToWorld(entryRow, col);
        const spawnZ = -((GRID_SIZE * TILE_SIZE) / 2) - 2.8;
        e.createEnemyAt(enemyClass, borderPos.x, spawnZ, false, targetPos);
        const spawned = e.enemies.at(-1);
        if (spawned) {
          spawned.campaignPatrolRoute = assignment?.patrolRoute || [{ row: entryRow, col }];
          spawned.contractHomeZone = assignment?.homeZone || null;
          spawned.contractAssignment = assignment || null;
          if (state.kind === 'runtime') e.scenarioHost.enemySpawned(spawned, group);
          else if (state.kind) this.scenario.assign(spawned);
          else if (
            group?.id === 'G0' &&
            enemyClass === EnemyClass.ENGINEER &&
            !state.manifest.harborMasterSpawned
          ) {
            state.manifest.harborMasterSpawned = true;
            spawned.isHarborMaster = true;
            const marker = e.modelFactory.createHarborMasterMarker();
            spawned.rig?.root?.add(marker);
          }
        }
        return true;
      }
    }
    return false;
  }

  isPlayerMoving() {
    const e = this.engine;
    const moveKeysPressed = Boolean(
      e.keys.KeyW || e.keys.ArrowUp || e.keys.KeyS || e.keys.ArrowDown ||
        e.keys.KeyA || e.keys.ArrowLeft || e.keys.KeyD || e.keys.ArrowRight
    );
    return moveKeysPressed || Math.abs(e.playerForwardSpeed || 0) > 0.15;
  }

  /** Speed / turn multipliers and stun the contract applies to the player tank. */
  movementModifiers() {
    return getContractMovementModifiers(this.engine.contractState);
  }

  /** [F]: hook the nearby container or drop the towed one. */
  interactObjective() {
    const e = this.engine;
    if (!e.contractState || e.status !== GameStatus.PLAYING) return false;
    const kind = e.contractState.kind;
    if (kind === 'runtime' ? e.scenarioHost.cargoInteract() : kind && this.scenario.interact()) return true;
    const res = interactContainer(e.contractState, {
      x: e.playerX,
      z: e.playerZ,
      isMoving: this.isPlayerMoving(),
    });
    if (res.action === 'released') {
      e.setStatusBanner(t('CONTAINER {code} UNHOOKED', { code: res.container.code }), 2.0);
    } else if (res.action === 'hooking') {
      sound.playCargoLoad();
      e.setStatusBanner(t('HOOKING CONTAINER {code} — HOLD POSITION FOR 2s', { code: res.container.code }), 2.2);
    } else if (res.reason === 'moving') {
      e.setStatusBanner(t('STOP THE TANK TO HOOK THE CONTAINER'), 2.0);
    } else {
      e.setStatusBanner(t('STOP WITHIN 1.5 CELLS OF A CONTAINER AND PRESS [F] TO HOOK IT'), 2.4);
    }
    e.emitHudUpdate();
    return res.action !== 'none';
  }

  /** [T]: scan pulse that reveals real containers and decoys nearby. */
  scan() {
    const e = this.engine;
    if (!e.contractState || e.status !== GameStatus.PLAYING) return false;
    if (e.contractState.kind) return false;
    const res = fireScanPulse(e.contractState, e.playerX, e.playerZ);
    if (!res.fired) {
      e.setStatusBanner(t('SCANNER RECHARGING — {sec}s', { sec: Math.ceil(res.cooldown) }), 1.6);
      return false;
    }
    sound.playJammerPulse({ x: e.playerX, z: e.playerZ });
    const radius = CONTRACT_TUNING.SCAN_RADIUS_CELLS * TILE_SIZE;
    e.fx.shockwave(e.playerX, 0.15, e.playerZ, 0.5, radius, 0x38bdf8, 0.45);
    this.announceReveals(res.revealed, t('SCAN: NO CONTAINERS IN RANGE'));
    e.emitHudUpdate();
    return true;
  }

  announceReveals(revealed, emptyText = null) {
    const e = this.engine;
    if (!revealed.length) {
      if (emptyText) e.setStatusBanner(emptyText, 1.8);
      return;
    }
    const real = revealed.filter((c) => c.isReal).map((c) => c.code);
    const decoys = revealed.filter((c) => !c.isReal).map((c) => c.code);
    const parts = [];
    if (real.length) parts.push(t('REAL CARGO: {codes}', { codes: real.join(', ') }));
    if (decoys.length) parts.push(t('BOOBY-TRAPPED: {codes}', { codes: decoys.join(', ') }));
    e.setStatusBanner(parts.join(' · '), 2.8);
  }

  /** Called when the harbour master tank is destroyed: recover the manifest. */
  onHarborMasterKilled(enemy) {
    const e = this.engine;
    const res = recoverManifest(e.contractState);
    if (!res.recovered) return;
    const payout = commitManifestBonus(e.playerSave, e.activeMissionRun);
    if (payout.paid) this.creditPayout(payout.amount);
    sound.playPowerUp();
    e.spawnSparks(enemy.x, 1.2, enemy.z, 0xfbbf24, 16);
    e.setStatusBanner(
      res.revealed
        ? t('MANIFEST RECOVERED (+\${amount}) — CONTAINER {code} IS REAL CARGO', { amount: payout.amount, code: res.revealed.code })
        : t('MANIFEST RECOVERED (+\${amount})', { amount: payout.amount }),
      3.6
    );
    e.emitHudUpdate();
  }

  creditPayout(amount) {
    const e = this.engine;
    e.temporaryCredits = Math.max(0, Math.floor(e.temporaryCredits ?? 0)) + amount;
    e.creditsEarnedThisMission = (e.creditsEarnedThisMission || 0) + amount;
    e.saveRepo.savePlayerSave(e.playerSave);
    e.syncCampaignCredits();
  }

  /** Player hull damage loads the tow cable. */
  onPlayerDamaged(dmg) {
    const e = this.engine;
    if (!e.contractState?.towedId || e.playerHp <= 0) return;
    if (addCableStrain(e.contractState, dmg, e.contractElapsed || 0, e.playerMaxHp)) {
      this.snapCable(t('TOW CABLE SNAPPED UNDER FIRE'));
    }
  }

  /** An enemy explosion (artillery, missile, mine) that catches the towed container snaps the cable. */
  onEnemyBlast(x, z, radius) {
    const towed = getTowedContainer(this.engine.contractState);
    if (!towed) return;
    if (Math.hypot(towed.x - x, towed.z - z) <= radius + CONTRACT_TUNING.CONTAINER_HIT_RADIUS) {
      this.snapCable(t('DIRECT HIT ON THE CONTAINER — TOW CABLE SNAPPED'));
    }
  }

  /**
   * Enemy shell reaching the towed container: shells load the cable, missiles detonate on it.
   * Returns true when the projectile was stopped by the container.
   */
  tryProjectileHitContainer(p) {
    const e = this.engine;
    const towed = getTowedContainer(e.contractState);
    if (!towed || p.fromPlayer || p.isFlame) return false;
    if (Math.hypot(towed.x - p.x, towed.z - p.z) > CONTRACT_TUNING.CONTAINER_HIT_RADIUS) return false;
    if (p.isMissile) {
      e.detonateMissile(p);
      this.snapCable(t('DIRECT HIT ON THE CONTAINER — TOW CABLE SNAPPED'));
      return true;
    }
    e.fx.armorHit(p.x, 0.7, p.z, { scale: 0.8 });
    sound.playObjectHit({ x: p.x, z: p.z });
    if (addCableStrain(e.contractState, p.damage || 0, e.contractElapsed || 0, e.playerMaxHp)) {
      this.snapCable(t('TOW CABLE SNAPPED UNDER FIRE'));
    }
    return true;
  }

  /** Drops the towed container and pulls nearby enemies towards it. */
  snapCable(reason) {
    const e = this.engine;
    const dropped = releaseTowedContainer(e.contractState);
    if (!dropped) return;
    if (e.contractState.kind === 'runtime') e.scenarioHost.cargoSnapped();
    sound.playObjectHit({ x: dropped.x, z: dropped.z });
    e.spawnSparks(dropped.x, 0.8, dropped.z, 0xfbbf24, 18);
    e.screenShake = Math.max(e.screenShake, 0.5);
    for (const enemy of e.enemies) {
      if (enemy.hp <= 0 || enemy.isBoss || enemy.hasDetectedPlayer) continue;
      enemy.alertTarget = { x: dropped.x, z: dropped.z };
      enemy.alertTimer = ENEMY_VISIBILITY.ALERT_PURSUIT_DURATION_SEC;
      if (enemy.ai) {
        enemy.ai.state = 'alert_move';
        enemy.ai.lastKnownTargetPos = { x: dropped.x, z: dropped.z };
      }
    }
    e.setStatusBanner(t('{reason} — RE-HOOK CONTAINER {code} [F]', { reason, code: dropped.code }), 3.2);
    e.emitHudUpdate();
  }

  /** A decoy blows up on the hook: fixed share of max HP, short stun, blast on nearby enemies. */
  detonateTrap(container) {
    const e = this.engine;
    const { x, z } = container;
    sound.playEnvironmentalExplosion({ x, z });
    e.screenShake = Math.max(e.screenShake, 0.9);
    e.fx.explosion(x, 0.7, z, { scale: 1.8, tint: 0xf97316 });
    e.fx.shockwave(x, 0.12, z, 0.5, CONTRACT_TUNING.TRAP_RADIUS_CELLS * TILE_SIZE, 0xf97316, 0.55);
    e.fx.scorch(x, z, 2.4);
    const radius = CONTRACT_TUNING.TRAP_RADIUS_CELLS * TILE_SIZE;
    for (const enemy of [...e.enemies]) {
      if (enemy.hp > 0 && Math.hypot(enemy.x - x, enemy.z - z) <= radius) {
        e.damageEnemy(enemy, e.playerMaxHp * CONTRACT_TUNING.TRAP_DAMAGE_RATIO);
      }
    }
    if (Math.hypot(e.playerX - x, e.playerZ - z) <= radius + 0.7) {
      e.damagePlayer(e.playerMaxHp * CONTRACT_TUNING.TRAP_DAMAGE_RATIO, { zone: 'hull', aspect: 'front' });
      e.fx.armorHit(e.playerX, 0.6, e.playerZ, { scale: 1.35, colorHex: 0xef4444 });
    }
  }

  update(dt, elapsed) {
    const e = this.engine;
    const state = e.contractState;
    if (!state) return;
    e.contractElapsed = (e.contractElapsed || 0) + dt;

    if (state.kind === 'runtime') {
      if (e.status !== GameStatus.PLAYING) return;
      e.scenarioHost.composeTelemetry();
    } else if (state.kind && this.scenario.update(dt)) return;
    const droneRevealed = revealContainersWhere(state, (x, z) => Boolean(e.isPointRevealedByReconDrone?.(x, z)));
    if (droneRevealed.length) {
      this.announceReveals(droneRevealed);
      e.emitHudUpdate();
    }

    const events = stepContract(state, dt, {
      playerX: e.playerX,
      playerZ: e.playerZ,
      isMoving: this.isPlayerMoving(),
    });

    if (events.hookCancelled) {
      e.setStatusBanner(t('HOOKING CANCELLED — STAY STILL WITHIN 1.5 CELLS'), 2.0);
      e.emitHudUpdate();
    }
    if (events.hooked) {
      if (state.kind === 'runtime') e.scenarioHost.cargoHooked(events.hooked);
      sound.playCargoLoad();
      e.setStatusBanner(
        state.kind ? t(state.name) + ' · ' + t('TOWING') : events.triggeredGroup === 'G1'
          ? t('CONTAINER {code} HOOKED — REAL CARGO! TOW IT TO THE BARGE · HUNTERS ALERTED', { code: events.hooked.code })
          : t('CONTAINER {code} HOOKED — TOW IT TO THE BARGE', { code: events.hooked.code }),
        3.4
      );
      e.emitHudUpdate();
    }
    if (events.trapTriggered) {
      this.detonateTrap(events.trapTriggered);
      sound.playBossAlarm();
      e.setStatusBanner(
        events.triggeredGroup === 'ALARM'
          ? t('BOOBY TRAP! CONTAINER {code} WAS A DECOY · ALARM RAISED', { code: events.trapTriggered.code })
          : t('BOOBY TRAP! CONTAINER {code} WAS A DECOY', { code: events.trapTriggered.code }),
        3.4
      );
      e.emitHudUpdate();
    }
    if (events.delivered && state.kind === 'runtime') {
      // The scenario reports the delivery; progression pays it.
      sound.playCargoDeliver();
      e.scenarioHost.cargoDelivered(events.delivered);
      e.emitHudUpdate();
    } else if (events.delivered) {
      sound.playCargoDeliver();
      const payout = commitContractCargoDelivery(e.playerSave, e.activeMissionRun, events.delivered.id);
      if (payout.paid) this.creditPayout(payout.amount);
      if (state.kind) {
        e.setStatusBanner(t(state.name) + ' · ' + state.deliveredCount + '/' + state.containers.length + '  +$' + payout.amount, 2);
      } else if (!events.completed) {
        e.setStatusBanner(
          t('CARGO {code} LOADED ON THE BARGE (+\${amount}) — {done}/{total}', {
            code: events.delivered.code,
            amount: payout.amount,
            done: state.deliveredCount,
            total: CONTRACT_TUNING.REAL_CONTAINERS,
          }),
          3.6
        );
      }
      e.emitHudUpdate();
    }
    this.syncVisuals(elapsed);
    if (events.completed) {
      sound.playContractExtract();
      e.triggerMissionVictory('ALL CARGO ON THE BARGE — CONTRACT COMPLETE!', {
        x: state.deliveryPad.centerX,
        z: state.deliveryPad.centerZ,
      });
      return;
    }

    stepContractScheduler(
      state,
      dt,
      e.enemies.length,
      (unitType, assignment, group) => this.spawnEnemy(unitType, assignment, group),
      (group) => {
        sound.playBossAlarm();
        const gate = state.gates.find((g) => g.id === group.primaryGateId);
        e.setStatusBanner(t('{label} · {gateLabel} IN 6s', { label: t(group.label), gateLabel: t(gate?.label || 'NORTH GATE') }), 3.6);
      }
    );
    e.enemiesRemainingToSpawn = contractEnemiesRemaining(state);
  }

  /** Delivery pad, barge, container meshes and tow cable of the contract in `engine.contractState`. */
  buildContractScene(layout) {
    const e = this.engine;
    const state = e.contractState;
    if (state.kind !== 'rail') {
      e.contractPadMesh = e.modelFactory.createDeliveryPadMesh(state.deliveryPad);
      e.mapGroup.add(e.contractPadMesh);
    }
    if (layout.barge) {
      e.mapGroup.add(e.modelFactory.createCargoBargeMesh(layout.barge, (r, c) => e.gridToWorld(r, c)));
    }
    e.contractCargoMeshes = new Map();
    for (const c of state.containers) {
      const mesh = e.modelFactory.createTowContainerMesh(c.code);
      mesh.position.set(c.x, 0, c.z);
      mesh.visible = !state.cargoHidden;
      e.entityGroup.add(mesh);
      e.contractCargoMeshes.set(c.id, mesh);
    }
    e.contractTowCable = e.modelFactory.createTowCableMesh();
    e.entityGroup.add(e.contractTowCable);
  }

  /** Container meshes (position, heading, intel tint), tow cable and delivery pad colour. */
  syncVisuals(elapsed) {
    const e = this.engine;
    const state = e.contractState;
    const towed = getTowedContainer(state);
    for (const c of state.containers) {
      const mesh = e.contractCargoMeshes?.get(c.id);
      if (!mesh) continue;
      const visible = !state.cargoHidden && c.status !== CARGO_STATUS.DELIVERED && c.status !== CARGO_STATUS.DESTROYED;
      mesh.visible = visible;
      if (!visible) continue;
      mesh.position.set(c.x, 0, c.z);
      mesh.rotation.y = c.heading;
      mesh.userData.setIntel?.(c.intel, c.status === CARGO_STATUS.HOOKING ? 0.55 + Math.sin(elapsed * 16) * 0.4 : 0.85);
    }
    const cable = e.contractTowCable;
    if (cable) {
      cable.visible = Boolean(towed);
      if (towed) {
        const hx = e.playerX - Math.sin(e.playerHullAngle) * 0.9;
        const hz = e.playerZ - Math.cos(e.playerHullAngle) * 0.9;
        const tx = towed.x + Math.sin(towed.heading) * 0.75;
        const tz = towed.z + Math.cos(towed.heading) * 0.75;
        const len = Math.max(0.05, Math.hypot(tx - hx, tz - hz));
        cable.position.set((hx + tx) / 2, 0.55, (hz + tz) / 2);
        cable.rotation.set(0, Math.atan2(tx - hx, tz - hz), 0);
        cable.scale.set(1, 1, len);
      }
    }
    const mat = e.contractPadMesh?.userData?.borderMat;
    if (mat) {
      const hex = towed ? 0xf59e0b : 0x38bdf8;
      mat.color.setHex(hex);
      mat.emissive.setHex(hex);
    }
  }
}
