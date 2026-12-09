/**
 * Survival Mode: "Paris: Last Stand" — Timed Holdout, Overtime & Survival Records.
 *
 * Rules:
 * - Every Survival run deploys in central Paris on a stock Tier I tank with `STARTING_CREDITS` session
 *   credits and the Supply Air Drop HQ node at its maximum level.
 * - Objective: survive for `HOLD_DURATION_SEC`. Only the loss of the player tank causes defeat; the field
 *   garage in the city centre repairs and rearms, and losing it only takes repairs and the Garage offline.
 * - Every cleared wave earns free max-level supply air drops (`WAVE_AIR_DROPS`, `BOSS_WAVE_AIR_DROPS`).
 * - Waves arrive on a `WAVE_INTERVAL_SEC` timer, held back if a Sector Boss is alive or more than
 *   `OVERLAP_GUARD_MAX_ACTIVE` enemies are still active on the field. There is no hard field cap
 *   besides `MAX_FIELD_ENEMIES` for performance, and no attack-token limit.
 * - Sector Bosses lead the waves in `HOLD_BOSS_WAVES`; in Overtime a boss comes every
 *   `OVERTIME_BOSS_EVERY` waves, cycling through `OVERTIME_BOSS_ORDER` with a growing escort.
 * - Attack-helicopter raids are timed: first at `HELICOPTER_RAID_FIRST_SEC`, then every
 *   `HELICOPTER_RAID_INTERVAL_SEC`, skipped while a Sector Boss is on the field or its wave is about to
 *   start (read from the live wave state, since early wave calls move boss waves off their minute).
 * - Reaching the hold time achieves Victory; the player may Extract or continue into Endless Overtime.
 * - Credits earned in Survival are spent in the field Garage [G] during the run and never carry over
 *   to the main Campaign/Contracts profile.
 */

import { EnemyClass } from '../game/vehicles/tanks.js';
import {
  DEFAULT_DIFFICULTY,
  resolveMaxConcurrent,
  scaleRegularEnemyList,
  scaleSpawnInterval,
} from '../game/difficulty.js';
import { N_, t } from '../i18n/index.js';
import { HQ_TREE_MAX_LEVEL, createDefaultHqTree } from './hq-tree.js';

export const SURVIVAL_CONFIG = Object.freeze({
  MAP_ID: 'survival-paris-last-stand',
  CODE: 'SURVIVAL S-01 // PARIS: LAST STAND',
  NAME: 'Paris: Last Stand',
  SUBTITLE: 'HOLD CENTRAL PARIS',
  STARTING_CREDITS: 1500,
  HOLD_DURATION_SEC: 1200.0,
  WAVE_INTERVAL_SEC: 70.0,
  OVERLAP_GUARD_MAX_ACTIVE: 8, // next timed wave waits while a boss is alive or more than this many enemies are active
  // Boss waves at 8, 14, and 20.
  HOLD_BOSS_WAVES: Object.freeze({ 8: 'MAMMOTH', 14: 'HYDRA', 20: 'TITAN' }),
  OVERTIME_FIRST_BOSS_WAVE: 25,
  OVERTIME_BOSS_EVERY: 5,
  OVERTIME_BOSS_ORDER: Object.freeze(['INFERNO', 'MAMMOTH', 'HYDRA', 'TITAN']),
  OVERTIME_ESCORT_STEP: 3, // extra escorts per Overtime boss cycle
  OVERTIME_WAVE_GROWTH: 1, // extra tanks per regular Overtime wave
  MAX_FIELD_ENEMIES: 30, // performance guard only; waves are otherwise uncapped
  HELICOPTER_RAID_FIRST_SEC: 360.0,
  HELICOPTER_RAID_INTERVAL_SEC: 180.0,
  HELICOPTER_RAID_BOSS_GUARD_SEC: 10.0, // a due raid is skipped when a boss wave starts within this time
  INTERMISSION_SEC: 15.0,
  EARLY_CALL_BONUS: 400,
  WAVE_BASE_REWARD: 400,
  WAVE_STEP_REWARD: 75,
  BOSS_WAVE_BONUS: 600,
  WAVE_AIR_DROPS: 1,
  BOSS_WAVE_AIR_DROPS: 2,
  AIR_DROP_REPAIR_KITS: 1,
});

/** HQ tree a Survival run starts with: stock nodes, Supply Air Drop at its maximum level. */
export function createSurvivalHqTree() {
  return { ...createDefaultHqTree(), AIRDROP: HQ_TREE_MAX_LEVEL };
}

const SURVIVAL_BOSSES = Object.freeze({
  MAMMOTH: Object.freeze({
    bossClass: EnemyClass.BOSS_MAMMOTH,
    bossName: 'MAMMOTH MK-V',
    bossTitle: N_('Super-Heavy Siege Dreadnought'),
    title: N_('SIEGE DREADNOUGHT ASSAULT'),
    escortBase: [
      EnemyClass.STANDARD,
      EnemyClass.ARMOR,
      EnemyClass.ENGINEER,
      EnemyClass.SAPPER,
      EnemyClass.STANDARD,
    ],
  }),
  HYDRA: Object.freeze({
    bossClass: EnemyClass.BOSS_HYDRA,
    bossName: 'HYDRA MLRS-X',
    bossTitle: N_('Amphibious Rocket-Artillery Cruiser'),
    title: N_('AMPHIBIOUS ROCKET BARRAGE'),
    escortBase: [
      EnemyClass.HOVER,
      EnemyClass.STRIKER,
      EnemyClass.HOVER,
      EnemyClass.HOWITZER,
      EnemyClass.ENGINEER,
      EnemyClass.FLAMETHROWER,
    ],
  }),
  INFERNO: Object.freeze({
    bossClass: EnemyClass.BOSS_INFERNO,
    bossName: 'CERBERUS-T',
    bossTitle: N_('Thermobaric Siege Leviathan'),
    title: N_('THERMOBARIC LEVIATHAN ASSAULT'),
    escortBase: [
      EnemyClass.FLAMETHROWER,
      EnemyClass.KAMIKAZE,
      EnemyClass.ARMOR,
      EnemyClass.SAPPER,
      EnemyClass.FLAMETHROWER,
      EnemyClass.STANDARD,
    ],
  }),
  TITAN: Object.freeze({
    bossClass: EnemyClass.BOSS_TITAN,
    bossName: 'SUPREME DREADNOUGHT',
    bossTitle: N_('Twin-Turret Supreme Dreadnought'),
    title: N_('SUPREME DREADNOUGHT SPEARHEAD'),
    escortBase: [
      EnemyClass.ARMOR,
      EnemyClass.JAMMER,
      EnemyClass.ENGINEER,
      EnemyClass.STRIKER,
      EnemyClass.STEALTH,
      EnemyClass.HOWITZER,
      EnemyClass.FLAMETHROWER,
    ],
  }),
});

/** Hand-authored regular waves of the hold; later regular waves use `ESCALATION_POOL`. */
const WAVE_PRESETS = Object.freeze({
  1: {
    title: N_('RECON PROBE'),
    roster: [
      EnemyClass.SCOUT,
      EnemyClass.STANDARD,
      EnemyClass.SAPPER,
      EnemyClass.STANDARD,
      EnemyClass.SCOUT,
    ],
  },
  2: {
    title: N_('ARMORED BRIDGEHEAD'),
    roster: [
      EnemyClass.STANDARD,
      EnemyClass.ARMOR,
      EnemyClass.ENGINEER,
      EnemyClass.STANDARD,
      EnemyClass.SAPPER,
      EnemyClass.SCOUT,
    ],
  },
  3: {
    title: N_('AMPHIBIOUS RAIDERS'),
    roster: [
      EnemyClass.HOVER,
      EnemyClass.HOVER,
      EnemyClass.STANDARD,
      EnemyClass.FLAMETHROWER,
      EnemyClass.SCOUT,
      EnemyClass.STANDARD,
      EnemyClass.SAPPER,
    ],
  },
  4: {
    title: N_('HEAVY BREACHERS'),
    roster: [
      EnemyClass.ARMOR,
      EnemyClass.STANDARD,
      EnemyClass.KAMIKAZE,
      EnemyClass.SAPPER,
      EnemyClass.STANDARD,
      EnemyClass.SCOUT,
      EnemyClass.ENGINEER,
      EnemyClass.HOWITZER,
    ],
  },
  5: {
    title: N_('SHOCK SPEARHEAD'),
    roster: [
      EnemyClass.STRIKER,
      EnemyClass.ARMOR,
      EnemyClass.STANDARD,
      EnemyClass.HOWITZER,
      EnemyClass.ENGINEER,
      EnemyClass.HOVER,
      EnemyClass.SAPPER,
      EnemyClass.STANDARD,
      EnemyClass.SCOUT,
    ],
  },
  6: {
    title: N_('GRAND PINCER'),
    roster: [
      EnemyClass.ARMOR,
      EnemyClass.JAMMER,
      EnemyClass.HOVER,
      EnemyClass.FLAMETHROWER,
      EnemyClass.STRIKER,
      EnemyClass.KAMIKAZE,
      EnemyClass.STANDARD,
      EnemyClass.SAPPER,
      EnemyClass.HOWITZER,
      EnemyClass.ENGINEER,
    ],
  },
  7: {
    title: N_('ARMORED PUSH'),
    roster: [
      EnemyClass.ARMOR,
      EnemyClass.STEALTH,
      EnemyClass.STRIKER,
      EnemyClass.HOVER,
      EnemyClass.ENGINEER,
      EnemyClass.FLAMETHROWER,
      EnemyClass.STANDARD,
      EnemyClass.KAMIKAZE,
      EnemyClass.SAPPER,
      EnemyClass.HOWITZER,
      EnemyClass.STANDARD,
    ],
  },
  9: {
    title: N_('SHOCK SPEARHEAD'),
    roster: [
      EnemyClass.ARMOR,
      EnemyClass.STRIKER,
      EnemyClass.JAMMER,
      EnemyClass.HOVER,
      EnemyClass.ENGINEER,
      EnemyClass.HOWITZER,
      EnemyClass.FLAMETHROWER,
      EnemyClass.STANDARD,
      EnemyClass.KAMIKAZE,
      EnemyClass.SAPPER,
      EnemyClass.STANDARD,
      EnemyClass.HOVER,
    ],
  },
  10: {
    title: N_('MISSILE BATTERY'),
    roster: [
      EnemyClass.STRIKER,
      EnemyClass.HOWITZER,
      EnemyClass.ARMOR,
      EnemyClass.JAMMER,
      EnemyClass.ENGINEER,
      EnemyClass.HOVER,
      EnemyClass.STRIKER,
      EnemyClass.FLAMETHROWER,
      EnemyClass.STANDARD,
      EnemyClass.KAMIKAZE,
      EnemyClass.HOWITZER,
      EnemyClass.SAPPER,
      EnemyClass.STANDARD,
    ],
  },
  11: {
    title: N_('PHANTOM OVERWATCH'),
    roster: [
      EnemyClass.STEALTH,
      EnemyClass.STRIKER,
      EnemyClass.ARMOR,
      EnemyClass.JAMMER,
      EnemyClass.HOVER,
      EnemyClass.ENGINEER,
      EnemyClass.STEALTH,
      EnemyClass.FLAMETHROWER,
      EnemyClass.HOWITZER,
      EnemyClass.STANDARD,
      EnemyClass.SAPPER,
      EnemyClass.STRIKER,
      EnemyClass.KAMIKAZE,
    ],
  },
  12: {
    title: N_('IRON PHALANX'),
    roster: [
      EnemyClass.ARMOR,
      EnemyClass.ENGINEER,
      EnemyClass.STANDARD,
      EnemyClass.STRIKER,
      EnemyClass.JAMMER,
      EnemyClass.HOWITZER,
      EnemyClass.STEALTH,
      EnemyClass.FLAMETHROWER,
      EnemyClass.HOVER,
      EnemyClass.STANDARD,
      EnemyClass.ENGINEER,
      EnemyClass.KAMIKAZE,
      EnemyClass.STRIKER,
      EnemyClass.SAPPER,
    ],
  },
  13: {
    title: N_('COMBINED ARMS BLITZ'),
    roster: [
      EnemyClass.STRIKER,
      EnemyClass.STEALTH,
      EnemyClass.HOVER,
      EnemyClass.FLAMETHROWER,
      EnemyClass.JAMMER,
      EnemyClass.ARMOR,
      EnemyClass.HOWITZER,
      EnemyClass.ENGINEER,
      EnemyClass.KAMIKAZE,
      EnemyClass.STEALTH,
      EnemyClass.ARMOR,
      EnemyClass.HOVER,
      EnemyClass.SAPPER,
      EnemyClass.FLAMETHROWER,
      EnemyClass.HOWITZER,
    ],
  },
  15: {
    title: N_('CITADEL VANGUARD'),
    roster: [
      EnemyClass.ARMOR,
      EnemyClass.STRIKER,
      EnemyClass.STEALTH,
      EnemyClass.JAMMER,
      EnemyClass.ENGINEER,
      EnemyClass.HOWITZER,
      EnemyClass.FLAMETHROWER,
      EnemyClass.HOVER,
      EnemyClass.ARMOR,
      EnemyClass.STRIKER,
      EnemyClass.KAMIKAZE,
      EnemyClass.ENGINEER,
      EnemyClass.STEALTH,
      EnemyClass.HOWITZER,
      EnemyClass.HOVER,
      EnemyClass.SAPPER,
    ],
  },
});

const ESCALATION_POOL = Object.freeze([
  EnemyClass.ARMOR,
  EnemyClass.STRIKER,
  EnemyClass.STEALTH,
  EnemyClass.HOVER,
  EnemyClass.HOWITZER,
  EnemyClass.FLAMETHROWER,
  EnemyClass.JAMMER,
  EnemyClass.ENGINEER,
  EnemyClass.KAMIKAZE,
  EnemyClass.SAPPER,
  EnemyClass.STANDARD,
  EnemyClass.SCOUT,
]);

/** Generated regular waves: +2 tanks per wave until the hold ends, then `OVERTIME_WAVE_GROWTH`. */
function escalationWaveSize(wave) {
  const holdWaves = Math.round(SURVIVAL_CONFIG.HOLD_DURATION_SEC / SURVIVAL_CONFIG.WAVE_INTERVAL_SEC);
  const sizeAt = (w) => 15 + (w - 15) * 2;
  if (wave < holdWaves) return sizeAt(wave);
  return sizeAt(holdWaves - 1) + (wave - holdWaves) * SURVIVAL_CONFIG.OVERTIME_WAVE_GROWTH;
}

const SURVIVAL_WAVE_EDGES = Object.freeze(['north', 'east', 'south', 'west']);

/** Returns the clockwise cardinal border edge for a 1-based Survival wave. */
export function getSurvivalWaveEdge(waveNumber = 1) {
  const wave = Math.max(1, Math.floor(waveNumber));
  return SURVIVAL_WAVE_EDGES[(wave - 1) % SURVIVAL_WAVE_EDGES.length];
}

/** Boss and escort tier of a wave, or null for a regular wave. */
function survivalBossFor(wave) {
  const holdBoss = SURVIVAL_CONFIG.HOLD_BOSS_WAVES[wave];
  if (holdBoss) return { boss: SURVIVAL_BOSSES[holdBoss], tier: 0 };
  const sinceFirst = wave - SURVIVAL_CONFIG.OVERTIME_FIRST_BOSS_WAVE;
  if (sinceFirst < 0 || sinceFirst % SURVIVAL_CONFIG.OVERTIME_BOSS_EVERY !== 0) return null;
  const slot = sinceFirst / SURVIVAL_CONFIG.OVERTIME_BOSS_EVERY;
  const order = SURVIVAL_CONFIG.OVERTIME_BOSS_ORDER;
  return {
    boss: SURVIVAL_BOSSES[order[slot % order.length]],
    tier: 1 + Math.floor(slot / order.length),
  };
}

/**
 * Whether a due helicopter raid may launch: not while a Sector Boss is alive or its wave is still being
 * fought, and not when the next wave is a boss wave starting within `HELICOPTER_RAID_BOSS_GUARD_SEC`.
 */
export function canLaunchSurvivalHelicopterRaid(state, { bossAlive = false } = {}) {
  if (!state || bossAlive) return false;
  if (state.waveSpec?.isBossWave && !state.currentWaveCleared) return false;
  const nextIsBoss = Boolean(state.nextWaveSpec?.isBossWave);
  return !(nextIsBoss && (state.waveTimer ?? Infinity) <= SURVIVAL_CONFIG.HELICOPTER_RAID_BOSS_GUARD_SEC);
}

/** Builds the deterministic wave specification for a 1-based Survival wave number. */
export function buildSurvivalWaveSpec(waveNumber = 1, difficulty = DEFAULT_DIFFICULTY) {
  const wave = Math.max(1, Math.floor(waveNumber));
  const bossInfo = survivalBossFor(wave);
  const baseSpawnInterval = Math.max(1.05, Number((2.25 - wave * 0.065).toFixed(2)));
  const base = {
    wave,
    attackEdge: getSurvivalWaveEdge(wave),
    isBossWave: Boolean(bossInfo),
    bossClass: null,
    bossName: null,
    bossTitle: null,
    maxConcurrentEnemies: resolveMaxConcurrent(SURVIVAL_CONFIG.MAX_FIELD_ENEMIES, difficulty, { isSurvival: true }),
    maxAttackers: Number.POSITIVE_INFINITY,
    spawnIntervalSec: scaleSpawnInterval(baseSpawnInterval, difficulty),
    waveRewardCredits:
      SURVIVAL_CONFIG.WAVE_BASE_REWARD +
      wave * SURVIVAL_CONFIG.WAVE_STEP_REWARD +
      (bossInfo ? SURVIVAL_CONFIG.BOSS_WAVE_BONUS : 0),
  };

  if (bossInfo) {
    const { boss, tier } = bossInfo;
    const rawRoster = [...boss.escortBase];
    for (let i = 0; i < tier * SURVIVAL_CONFIG.OVERTIME_ESCORT_STEP; i++) {
      rawRoster.push(ESCALATION_POOL[(wave + i * 3) % ESCALATION_POOL.length]);
    }
    const roster = scaleRegularEnemyList(rawRoster, difficulty);
    return {
      ...base,
      title: boss.title,
      bossClass: boss.bossClass,
      bossName: boss.bossName,
      bossTitle: boss.bossTitle,
      roster,
      totalHostiles: roster.length + 1,
    };
  }

  const preset = WAVE_PRESETS[wave];
  if (preset) {
    const roster = scaleRegularEnemyList(preset.roster, difficulty);
    return { ...base, title: preset.title, roster, totalHostiles: roster.length };
  }

  const count = escalationWaveSize(wave);
  const rawRoster = [];
  for (let i = 0; i < count; i++) {
    rawRoster.push(ESCALATION_POOL[(wave * 5 + i * 7) % ESCALATION_POOL.length]);
  }
  const roster = scaleRegularEnemyList(rawRoster, difficulty);
  return { ...base, title: N_('COMBINED ARMS ESCALATION'), roster, totalHostiles: roster.length };
}

export function createDefaultSurvivalRecords() {
  return {
    bestWave: 0,
    bestWavesCleared: 0,
    bestKills: 0,
    bestTimeSec: 0,
    bestHoldSec: 0,
    parisVictories: 0,
    totalRuns: 0,
    totalKills: 0,
    bossesDefeated: 0,
    lastRun: null,
  };
}

export function createSurvivalState() {
  const waveSpec = buildSurvivalWaveSpec(1);
  return {
    wave: 1,
    wavesCleared: 0,
    phase: 'combat', // 'combat' | 'intermission'
    waveTimer: SURVIVAL_CONFIG.WAVE_INTERVAL_SEC,
    waveDuration: SURVIVAL_CONFIG.WAVE_INTERVAL_SEC,
    intermissionTimer: 0,
    intermissionDuration: SURVIVAL_CONFIG.INTERMISSION_SEC,
    elapsedSec: 0,
    holdTargetSec: SURVIVAL_CONFIG.HOLD_DURATION_SEC,
    nextHelicopterRaidSec: SURVIVAL_CONFIG.HELICOPTER_RAID_FIRST_SEC,
    victoryAchieved: false,
    overtime: false,
    currentWaveCleared: false,
    bossesDefeated: 0,
    earlyWaveCalls: 0,
    lastWaveReward: 0,
    waveSpec,
    nextWaveSpec: buildSurvivalWaveSpec(2),
    recordSummary: null,
  };
}

/** Updates persistent Survival Records in `playerSave` without modifying campaign credits or upgrades. */
export function recordSurvivalRun(playerSave, survivalState, kills = 0) {
  const prev = {
    ...createDefaultSurvivalRecords(),
    ...(playerSave?.survivalRecords || {}),
  };
  const waveReached = survivalState?.wave || 1;
  const wavesCleared = survivalState?.wavesCleared || 0;
  const timeSec = Math.round(survivalState?.elapsedSec || 0);
  const bosses = survivalState?.bossesDefeated || 0;
  const victoryAchieved = Boolean(
    survivalState?.victoryAchieved || timeSec >= SURVIVAL_CONFIG.HOLD_DURATION_SEC
  );
  const alreadyRecordedVictory = Boolean(survivalState?._victoryCounted);

  const isNewWaveRecord = waveReached > prev.bestWave || wavesCleared > prev.bestWavesCleared;
  const isNewKillRecord = kills > prev.bestKills;
  const isNewTimeRecord = timeSec > prev.bestTimeSec;

  const updated = {
    bestWave: Math.max(prev.bestWave, waveReached),
    bestWavesCleared: Math.max(prev.bestWavesCleared, wavesCleared),
    bestKills: Math.max(prev.bestKills, kills),
    bestTimeSec: Math.max(prev.bestTimeSec, timeSec),
    bestHoldSec: Math.max(prev.bestHoldSec || 0, timeSec),
    parisVictories:
      (prev.parisVictories || 0) + (victoryAchieved && !alreadyRecordedVictory ? 1 : 0),
    totalRuns: (prev.totalRuns || 0) + (alreadyRecordedVictory ? 0 : 1),
    totalKills: (prev.totalKills || 0) + (alreadyRecordedVictory ? 0 : kills),
    bossesDefeated: (prev.bossesDefeated || 0) + (alreadyRecordedVictory ? 0 : bosses),
    lastRun: {
      waveReached,
      wavesCleared,
      kills,
      timeSec,
      victoryAchieved,
      bossesDefeated: bosses,
      recordedAt: Date.now(),
    },
  };

  if (survivalState && victoryAchieved) {
    survivalState._victoryCounted = true;
  }

  if (playerSave) {
    playerSave.survivalRecords = updated;
  }

  return {
    waveReached,
    wavesCleared,
    kills,
    timeSec,
    victoryAchieved,
    bossesDefeated: bosses,
    isNewWaveRecord,
    isNewKillRecord,
    isNewTimeRecord,
    records: updated,
  };
}

export function buildSurvivalHudSnapshot(
  survivalState,
  activeEnemiesCount = 0,
  enemiesRemaining = 0
) {
  if (!survivalState) return null;
  const spec = survivalState.waveSpec;
  const nextSpec = survivalState.nextWaveSpec;
  const bossPending = spec?.isBossWave && enemiesRemaining === 0 && activeEnemiesCount === 0 ? 1 : 0;
  const elapsedSec = Math.floor(survivalState.elapsedSec || 0);
  const holdTargetSec = survivalState.holdTargetSec || SURVIVAL_CONFIG.HOLD_DURATION_SEC;
  const holdRemainingSec = Math.max(0, Math.ceil(holdTargetSec - (survivalState.elapsedSec || 0)));
  const waveTimer = Math.max(0, survivalState.waveTimer ?? survivalState.intermissionTimer ?? 0);
  const waveDuration = survivalState.waveDuration || SURVIVAL_CONFIG.WAVE_INTERVAL_SEC;
  return {
    wave: survivalState.wave,
    attackEdge: spec?.attackEdge || getSurvivalWaveEdge(survivalState.wave),
    wavesCleared: survivalState.wavesCleared,
    phase: survivalState.phase,
    title: spec?.title || t('WAVE {wave}', { wave: survivalState.wave }),
    isBossWave: Boolean(spec?.isBossWave),
    bossName: spec?.bossName || null,
    waveTimer,
    waveDuration,
    nextWaveCountdown: waveTimer,
    intermissionTimer: Math.max(0, survivalState.intermissionTimer || waveTimer),
    intermissionDuration: survivalState.intermissionDuration || SURVIVAL_CONFIG.INTERMISSION_SEC,
    earlyCallBonus: SURVIVAL_CONFIG.EARLY_CALL_BONUS,
    elapsedSec,
    holdTargetSec,
    holdRemainingSec,
    victoryAchieved: Boolean(survivalState.victoryAchieved),
    overtime: Boolean(survivalState.overtime),
    bossesDefeated: survivalState.bossesDefeated || 0,
    hostilesRemaining: activeEnemiesCount + enemiesRemaining + bossPending,
    totalWaveHostiles: spec?.totalHostiles || 1,
    waveRewardCredits: spec?.waveRewardCredits || 300,
    nextWaveNumber: nextSpec?.wave || survivalState.wave + 1,
    nextWaveEdge: nextSpec?.attackEdge || getSurvivalWaveEdge((survivalState.wave || 1) + 1),
    nextWaveTitle: nextSpec?.title || '',
    nextWaveIsBoss: Boolean(nextSpec?.isBossWave),
    nextWaveBossName: nextSpec?.bossName || null,
    recordSummary: survivalState.recordSummary || null,
  };
}
