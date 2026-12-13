/**
 * Survival records, run start and HQ tree. The rules of "Paris: Last Stand" (waves, schedule,
 * payouts, raids, air drops) live in scenarios/survival/index.js on the scenario runtime;
 * progression writes the records below when a run ends.
 */

import { HQ_TREE_MAX_LEVEL, createDefaultHqTree } from './hq-tree.js';

export const SURVIVAL_CONFIG = Object.freeze({
  /** Run credits a Survival run starts with (stock Tier I tank). */
  STARTING_CREDITS: 1500,
});

/** HQ tree a Survival run starts with: stock nodes, Supply Air Drop at its maximum level. */
export function createSurvivalHqTree() {
  return { ...createDefaultHqTree(), AIRDROP: HQ_TREE_MAX_LEVEL };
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

/** Updates persistent Survival Records in `playerSave` without modifying campaign credits or upgrades. */
export function recordSurvivalRun(playerSave, run, kills = 0) {
  const prev = {
    ...createDefaultSurvivalRecords(),
    ...(playerSave?.survivalRecords || {}),
  };
  const waveReached = run?.wave || 1;
  const wavesCleared = run?.wavesCleared || 0;
  const timeSec = Math.round(run?.elapsedSec || 0);
  const bosses = run?.bossesDefeated || 0;

  const isNewWaveRecord = waveReached > prev.bestWave || wavesCleared > prev.bestWavesCleared;
  const isNewKillRecord = kills > prev.bestKills;
  const isNewTimeRecord = timeSec > prev.bestTimeSec;

  const updated = {
    bestWave: Math.max(prev.bestWave, waveReached),
    bestWavesCleared: Math.max(prev.bestWavesCleared, wavesCleared),
    bestKills: Math.max(prev.bestKills, kills),
    bestTimeSec: Math.max(prev.bestTimeSec, timeSec),
    bestHoldSec: Math.max(prev.bestHoldSec || 0, timeSec),
    parisVictories: prev.parisVictories || 0,
    totalRuns: (prev.totalRuns || 0) + 1,
    totalKills: (prev.totalKills || 0) + kills,
    bossesDefeated: (prev.bossesDefeated || 0) + bosses,
    lastRun: {
      waveReached,
      wavesCleared,
      kills,
      timeSec,
      bossesDefeated: bosses,
      recordedAt: Date.now(),
    },
  };

  if (playerSave) {
    playerSave.survivalRecords = updated;
  }

  return {
    waveReached,
    wavesCleared,
    kills,
    timeSec,
    bossesDefeated: bosses,
    isNewWaveRecord,
    isNewKillRecord,
    isNewTimeRecord,
    records: updated,
  };
}
