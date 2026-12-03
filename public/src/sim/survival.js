/**
 * Survival Mode: "Paris: Last Stand" — Timed Holdout, Overtime & Survival Records.
 *
 * Rules:
 * - Every Survival run deploys in central Paris on a stock Tier I tank with $500 session credits and the
 *   Supply Air Drop HQ node at its maximum level.
 * - Objective: survive for `HOLD_DURATION_SEC`. Only the loss of the player tank causes defeat; the field
 *   garage in the city centre repairs and rearms, and losing it only takes repairs and the Garage offline.
 * - Every cleared wave earns free max-level supply air drops (`WAVE_AIR_DROPS`, `BOSS_WAVE_AIR_DROPS`).
 * - Waves arrive on a strict 60s timer (0:00, 1:00, ..., 5:00) even if prior waves are still active.
 * - Wave 7 at 6:00 deploys the Finale Sector Boss (MAMMOTH MK-V) with an armored escort.
 * - Reaching the hold time achieves Victory; the player may Extract or continue into Endless
 *   Overtime (rotating Sector Bosses every 5th wave: waves 10, 15, 20, 25...) to set higher records.
 * - Credits earned in Survival are spent in the field Garage [G] during the run and never carry over
 *   to the main Campaign/Contracts profile.
 */

import { EnemyClass } from '../game/vehicles/tanks.js';
import { N_, t } from '../i18n/index.js';
import { HQ_TREE_MAX_LEVEL, createDefaultHqTree } from './hq-tree.js';

export const SURVIVAL_CONFIG = Object.freeze({
  MAP_ID: 'survival-paris-last-stand',
  CODE: 'SURVIVAL S-01 // PARIS: LAST STAND',
  NAME: 'Paris: Last Stand',
  SUBTITLE: 'HOLD CENTRAL PARIS',
  STARTING_CREDITS: 500,
  HOLD_DURATION_SEC: 1200.0,
  WAVE_INTERVAL_SEC: 60.0,
  FINALE_WAVE: 7,
  INTERMISSION_SEC: 15.0,
  EARLY_CALL_BONUS: 150,
  WAVE_BASE_REWARD: 250,
  WAVE_STEP_REWARD: 50,
  BOSS_WAVE_BONUS: 600,
  WAVE_AIR_DROPS: 1,
  BOSS_WAVE_AIR_DROPS: 2,
  AIR_DROP_REPAIR_KITS: 1,
});

/** HQ tree a Survival run starts with: stock nodes, Supply Air Drop at its maximum level. */
export function createSurvivalHqTree() {
  return { ...createDefaultHqTree(), AIRDROP: HQ_TREE_MAX_LEVEL };
}

const BOSS_ROTATION = Object.freeze([
  Object.freeze({
    bossClass: EnemyClass.BOSS_MAMMOTH,
    bossName: 'MAMMOTH MK-V',
    bossTitle: N_('Super-Heavy Siege Dreadnought'),
    title: N_('FINAL ASSAULT // SIEGE DREADNOUGHT'),
    escortBase: [
      EnemyClass.STANDARD,
      EnemyClass.ARMOR,
      EnemyClass.ENGINEER,
      EnemyClass.SAPPER,
      EnemyClass.STANDARD,
      EnemyClass.SCOUT,
    ],
  }),
  Object.freeze({
    bossClass: EnemyClass.BOSS_HYDRA,
    bossName: 'HYDRA MLRS-X',
    bossTitle: N_('Amphibious Rocket-Artillery Cruiser'),
    title: N_('SEINE FLOTILLA // ROCKET BARRAGE'),
    escortBase: [
      EnemyClass.HOVER,
      EnemyClass.STRIKER,
      EnemyClass.HOVER,
      EnemyClass.HOWITZER,
      EnemyClass.ENGINEER,
      EnemyClass.FLAMETHROWER,
      EnemyClass.SCOUT,
    ],
  }),
  Object.freeze({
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
      EnemyClass.SCOUT,
      EnemyClass.STANDARD,
    ],
  }),
  Object.freeze({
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
      EnemyClass.ARMOR,
      EnemyClass.HOWITZER,
      EnemyClass.FLAMETHROWER,
    ],
  }),
]);

const WAVE_PRESETS = Object.freeze({
  1: {
    title: N_('RECON PROBE'),
    roster: [
      EnemyClass.SCOUT,
      EnemyClass.STANDARD,
      EnemyClass.SCOUT,
      EnemyClass.SAPPER,
      EnemyClass.STANDARD,
      EnemyClass.SCOUT,
    ],
  },
  2: {
    title: N_('BOULEVARD BRIDGEHEAD'),
    roster: [
      EnemyClass.STANDARD,
      EnemyClass.ARMOR,
      EnemyClass.SCOUT,
      EnemyClass.ENGINEER,
      EnemyClass.STANDARD,
      EnemyClass.SAPPER,
      EnemyClass.SCOUT,
    ],
  },
  3: {
    title: N_('SEINE RIVER RAIDERS'),
    roster: [
      EnemyClass.HOVER,
      EnemyClass.HOVER,
      EnemyClass.HOWITZER,
      EnemyClass.STANDARD,
      EnemyClass.FLAMETHROWER,
      EnemyClass.SCOUT,
      EnemyClass.STANDARD,
      EnemyClass.SAPPER,
    ],
  },
  4: {
    title: N_('CHAMPS-ÉLYSÉES BREACHERS'),
    roster: [
      EnemyClass.ARMOR,
      EnemyClass.ARMOR,
      EnemyClass.KAMIKAZE,
      EnemyClass.SAPPER,
      EnemyClass.STRIKER,
      EnemyClass.STANDARD,
      EnemyClass.ENGINEER,
      EnemyClass.HOWITZER,
      EnemyClass.SCOUT,
    ],
  },
  5: {
    title: N_('ELECTRONIC SIEGE'),
    roster: [
      EnemyClass.JAMMER,
      EnemyClass.STEALTH,
      EnemyClass.STRIKER,
      EnemyClass.ARMOR,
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
      EnemyClass.HOVER,
      EnemyClass.FLAMETHROWER,
      EnemyClass.STRIKER,
      EnemyClass.KAMIKAZE,
      EnemyClass.STANDARD,
      EnemyClass.SAPPER,
      EnemyClass.HOWITZER,
      EnemyClass.ENGINEER,
      EnemyClass.ARMOR,
      EnemyClass.SCOUT,
    ],
  },
  8: {
    title: N_('OVERTIME // SHOCK SPEARHEAD'),
    roster: [
      EnemyClass.ARMOR,
      EnemyClass.STRIKER,
      EnemyClass.JAMMER,
      EnemyClass.HOVER,
      EnemyClass.ENGINEER,
      EnemyClass.HOWITZER,
      EnemyClass.FLAMETHROWER,
      EnemyClass.ARMOR,
      EnemyClass.KAMIKAZE,
      EnemyClass.SAPPER,
      EnemyClass.STANDARD,
      EnemyClass.HOVER,
      EnemyClass.SCOUT,
    ],
  },
  9: {
    title: N_('OVERTIME // MISSILE BATTERY'),
    roster: [
      EnemyClass.STRIKER,
      EnemyClass.HOWITZER,
      EnemyClass.ARMOR,
      EnemyClass.JAMMER,
      EnemyClass.ENGINEER,
      EnemyClass.HOVER,
      EnemyClass.STRIKER,
      EnemyClass.FLAMETHROWER,
      EnemyClass.ARMOR,
      EnemyClass.KAMIKAZE,
      EnemyClass.HOWITZER,
      EnemyClass.SAPPER,
      EnemyClass.STANDARD,
      EnemyClass.ENGINEER,
    ],
  },
  11: {
    title: N_('OVERTIME // PHANTOM OVERWATCH'),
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
      EnemyClass.ARMOR,
      EnemyClass.SAPPER,
      EnemyClass.STRIKER,
      EnemyClass.KAMIKAZE,
      EnemyClass.HOVER,
    ],
  },
  12: {
    title: N_('OVERTIME // IRON PHALANX'),
    roster: [
      EnemyClass.ARMOR,
      EnemyClass.ENGINEER,
      EnemyClass.ARMOR,
      EnemyClass.STRIKER,
      EnemyClass.JAMMER,
      EnemyClass.HOWITZER,
      EnemyClass.STEALTH,
      EnemyClass.FLAMETHROWER,
      EnemyClass.HOVER,
      EnemyClass.ARMOR,
      EnemyClass.ENGINEER,
      EnemyClass.KAMIKAZE,
      EnemyClass.STRIKER,
      EnemyClass.SAPPER,
      EnemyClass.HOWITZER,
    ],
  },
  13: {
    title: N_('OVERTIME // COMBINED ARMS BLITZ'),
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
      EnemyClass.STRIKER,
      EnemyClass.STEALTH,
      EnemyClass.ARMOR,
      EnemyClass.HOVER,
      EnemyClass.SAPPER,
      EnemyClass.FLAMETHROWER,
      EnemyClass.HOWITZER,
    ],
  },
  14: {
    title: N_('OVERTIME // CITADEL VANGUARD'),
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
      EnemyClass.ARMOR,
      EnemyClass.HOVER,
      EnemyClass.SAPPER,
    ],
  },
});

const ENDLESS_CYCLE_POOL = Object.freeze([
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

/**
 * Boss waves occur on Wave 7 (the 6:00 Finale) and then every 5th wave in Overtime (10, 15, 20, 25...).
 */
const SURVIVAL_WAVE_EDGES = Object.freeze(['north', 'east', 'south', 'west']);

/** Returns the clockwise cardinal border edge for a 1-based Survival wave. */
export function getSurvivalWaveEdge(waveNumber = 1) {
  const wave = Math.max(1, Math.floor(waveNumber));
  return SURVIVAL_WAVE_EDGES[(wave - 1) % SURVIVAL_WAVE_EDGES.length];
}

function isSurvivalBossWave(waveNumber = 1) {
  const wave = Math.max(1, Math.floor(waveNumber));
  return wave === SURVIVAL_CONFIG.FINALE_WAVE || (wave >= 10 && wave % 5 === 0);
}

/** Builds the deterministic wave specification for a 1-based Survival wave number. */
export function buildSurvivalWaveSpec(waveNumber = 1) {
  const wave = Math.max(1, Math.floor(waveNumber));
  const attackEdge = getSurvivalWaveEdge(wave);
  const isBossWave = isSurvivalBossWave(wave);
  const helicopterRaid = wave >= 4 && (wave - 4) % 3 === 0;
  const maxConcurrentEnemies = Math.min(9, 4 + Math.floor(wave / 2));
  const maxAttackers = wave <= 2 ? 2 : wave <= 6 ? 3 : wave <= 14 ? 4 : 5;
  const spawnIntervalSec = Math.max(1.05, Number((2.25 - wave * 0.065).toFixed(2)));
  const waveRewardCredits =
    SURVIVAL_CONFIG.WAVE_BASE_REWARD +
    wave * SURVIVAL_CONFIG.WAVE_STEP_REWARD +
    (isBossWave ? SURVIVAL_CONFIG.BOSS_WAVE_BONUS : 0);

  if (isBossWave) {
    const bossSlot = wave === SURVIVAL_CONFIG.FINALE_WAVE ? 0 : Math.floor(wave / 5) - 1;
    const bossIndex = bossSlot % BOSS_ROTATION.length;
    const cycleTier = Math.floor(bossSlot / BOSS_ROTATION.length);
    const bossEntry = BOSS_ROTATION[bossIndex];
    const extraEscortCount = cycleTier * 3;
    const roster = [...bossEntry.escortBase];
    for (let i = 0; i < extraEscortCount; i++) {
      roster.push(ENDLESS_CYCLE_POOL[(wave + i * 3) % ENDLESS_CYCLE_POOL.length]);
    }
    return {
      wave,
      attackEdge,
      title: bossEntry.title,
      isBossWave: true,
      bossClass: bossEntry.bossClass,
      bossName: bossEntry.bossName,
      bossTitle: bossEntry.bossTitle,
      roster,
      totalHostiles: roster.length + 1,
      maxConcurrentEnemies,
      maxAttackers,
      spawnIntervalSec,
      waveRewardCredits,
      helicopterRaid,
    };
  }

  if (WAVE_PRESETS[wave]) {
    const preset = WAVE_PRESETS[wave];
    return {
      wave,
      attackEdge,
      title: preset.title,
      isBossWave: false,
      bossClass: null,
      bossName: null,
      bossTitle: null,
      roster: [...preset.roster],
      totalHostiles: preset.roster.length,
      maxConcurrentEnemies,
      maxAttackers,
      spawnIntervalSec,
      waveRewardCredits,
      helicopterRaid,
    };
  }

  // Wave 16+ endless combined-arms escalation (stats stay canonical; volume & composition scale)
  const count = 16 + (wave - 15) * 2;
  const roster = [];
  for (let i = 0; i < count; i++) {
    const idx = (wave * 5 + i * 7) % ENDLESS_CYCLE_POOL.length;
    roster.push(ENDLESS_CYCLE_POOL[idx]);
  }
  return {
    wave,
    attackEdge,
    title: t('OVERTIME ASSAULT // ECHELON {wave}', { wave }),
    isBossWave: false,
    bossClass: null,
    bossName: null,
    bossTitle: null,
    roster,
    totalHostiles: roster.length,
    maxConcurrentEnemies,
    maxAttackers,
    spawnIntervalSec,
    waveRewardCredits,
    helicopterRaid,
  };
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
