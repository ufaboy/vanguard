/** 4-tier mission difficulty configuration, scaling helpers, and legacy hardMode migration. */
import { N_ } from '../i18n/index.js';

export const DIFFICULTY_ORDER = Object.freeze(['easy', 'normal', 'hard', 'brutal']);
export const DEFAULT_DIFFICULTY = 'normal';

const BRUTAL_HELICOPTER_MIN_MISSION = 8;
const BRUTAL_DEFAULT_HELICOPTER_RAID = Object.freeze({
  enabled: true,
  firstDelaySec: 25,
  repeatIntervalSec: 0,
  maxRaids: 1,
});

export const DIFFICULTY_CONFIGS = Object.freeze({
  easy: Object.freeze({
    id: 'easy',
    label: N_('Easy'),
    summary: N_('Full enemy roster · up to 6 active · slower spawns · full visibility'),
    enemyCountMult: 1.0,
    spawnIntervalMult: 1.25,
    strictVisibility: false,
    countsAsHardMode: false,
  }),
  normal: Object.freeze({
    id: 'normal',
    label: N_('Normal'),
    summary: N_('Standard enemy roster · up to 8 active · base spawns · full visibility'),
    enemyCountMult: 1.0,
    spawnIntervalMult: 1.0,
    strictVisibility: false,
    countsAsHardMode: false,
  }),
  hard: Object.freeze({
    id: 'hard',
    label: N_('Hard'),
    summary: N_('~120% regular enemies · up to 9 active · faster spawns · LoS fog & manual ATGM'),
    enemyCountMult: 1.2,
    spawnIntervalMult: 0.85,
    strictVisibility: true,
    countsAsHardMode: true,
  }),
  brutal: Object.freeze({
    id: 'brutal',
    label: N_('Brutal'),
    summary: N_('~140% regular enemies · up to 11 active · rapid spawns · LoS fog & manual ATGM · gunship raids (M8+)'),
    enemyCountMult: 1.4,
    spawnIntervalMult: 0.7,
    strictVisibility: true,
    countsAsHardMode: true,
  }),
});

/** Normalizes a difficulty id, falling back to legacy boolean `hardMode` when missing/invalid. */
export function normalizeDifficulty(value, legacyHardMode = false) {
  if (typeof value === 'string' && DIFFICULTY_ORDER.includes(value)) {
    return value;
  }
  return legacyHardMode ? 'hard' : DEFAULT_DIFFICULTY;
}

/** Returns the frozen config object for a difficulty id. */
export function getDifficultyConfig(difficulty, legacyHardMode = false) {
  return DIFFICULTY_CONFIGS[normalizeDifficulty(difficulty, legacyHardMode)];
}

/** Whether the difficulty enables strict LoS fog, manual ATGM, and Hard Mode medals. */
export function isHardModeDifficulty(difficulty, legacyHardMode = false) {
  return Boolean(getDifficultyConfig(difficulty, legacyHardMode).countsAsHardMode);
}

/** Resolves the concurrent active enemy cap for a sector, contract, or survival wave. */
export function resolveMaxConcurrent(
  baseMax = 8,
  difficulty = DEFAULT_DIFFICULTY,
  { isSurvival = false, isContract = false } = {}
) {
  const base = Math.max(1, Number(baseMax) || 8);
  const id = normalizeDifficulty(difficulty);
  if (id === 'easy') return Math.max(1, Math.min(base, 6));
  if (id === 'normal') return base;
  if (id === 'hard') return isSurvival ? base : base + 1;
  return isSurvival ? base : isContract ? base + 2 : base + 3;
}

/** Scales a spawn interval in seconds according to difficulty. */
export function scaleSpawnInterval(baseIntervalSec, difficulty = DEFAULT_DIFFICULTY) {
  const base = Math.max(0.2, Number(baseIntervalSec) || 2.0);
  const cfg = getDifficultyConfig(difficulty);
  return Math.max(0.45, Number((base * cfg.spawnIntervalMult).toFixed(2)));
}

/** Scales regular (non-boss) enemies in a roster array without mutating the input. */
export function scaleRegularEnemyList(list, difficulty = DEFAULT_DIFFICULTY) {
  if (!Array.isArray(list) || list.length === 0) return [];
  const cfg = getDifficultyConfig(difficulty);
  if (cfg.enemyCountMult <= 1) return [...list];

  const regulars = list.filter((c) => !String(c || '').startsWith('BOSS_'));
  if (regulars.length === 0) return [...list];

  const extraCount = Math.round(regulars.length * (cfg.enemyCountMult - 1));
  if (extraCount <= 0) return [...list];

  const result = [...list];
  for (let i = 0; i < extraCount; i++) {
    const pickIdx = Math.floor((i * regulars.length) / extraCount) % regulars.length;
    result.push(regulars[pickIdx]);
  }
  return result;
}

/** Returns cloned encounter groups with regular enemy rosters scaled for difficulty. */
export function scaleEncounterGroups(groups, difficulty = DEFAULT_DIFFICULTY) {
  if (!Array.isArray(groups)) return [];
  return groups.map((group) => ({
    ...group,
    enemies: scaleRegularEnemyList(group.enemies, difficulty),
  }));
}

/**
 * Resolves the helicopter raid configuration for a sector and difficulty.
 * On Brutal difficulty, enables a single gunship raid on all non-boss campaign missions from Mission 8 onward.
 */
export function resolveHelicopterRaid(
  sector,
  difficulty = DEFAULT_DIFFICULTY,
  { isSurvival = false, isContract = false } = {}
) {
  if (sector?.helicopterRaid?.enabled) return sector.helicopterRaid;
  if (normalizeDifficulty(difficulty) !== 'brutal') return null;
  if (!sector || isSurvival || isContract) return null;
  const missionId = Number(sector.id);
  if (!Number.isFinite(missionId) || missionId < BRUTAL_HELICOPTER_MIN_MISSION) return null;
  if (sector.rules?.spawnSectorBossOnClear || sector.bossSequence?.length) return null;
  return BRUTAL_DEFAULT_HELICOPTER_RAID;
}
