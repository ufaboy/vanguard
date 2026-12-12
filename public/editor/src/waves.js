/**
 * Enemy waves for Workshop maps: the editor's wave model, the strict public `enemies`
 * format checked by `portableMap`, and conversion of campaign templates into it.
 *
 * Waves are stored in the engine's own format (`enemies.encounters`), restricted to fixed
 * entry points on the four map edges so a shared map can only describe where tanks enter.
 */
import { TANK_TYPES, TANK_CONFIGS } from '../../src/game/vehicles/tanks.js';
import { GRID_SIZE } from './catalog.js';

export const ENEMY_TYPES = Object.freeze(Object.values(TANK_TYPES));
export const enemyName = type => TANK_CONFIGS[type]?.name || type;

export const EDGES = Object.freeze(['north', 'west', 'east', 'south']);
const LAST = GRID_SIZE - 1;
// South points stay clear of the default base cell in the middle of the bottom edge.
const EDGE_CELLS = Object.freeze({
  north: [[0, 6], [0, 19], [0, 33]],
  west: [[6, 0], [19, 0], [30, 0]],
  east: [[6, LAST], [19, LAST], [30, LAST]],
  south: [[LAST, 4], [LAST, 35]],
});
export const ENTRANCES = Object.freeze(EDGES.flatMap(edge =>
  EDGE_CELLS[edge].map(([row, col], i) => Object.freeze({ id: `${edge}-${i + 1}`, row, col }))));
const ENTRANCE_IDS = new Set(ENTRANCES.map(entry => entry.id));
const edgeOf = id => id.split('-')[0];
const edgeIds = edge => ENTRANCES.filter(entry => edgeOf(entry.id) === edge).map(entry => entry.id);

export const BOSSES = Object.freeze({
  BOSS_MAMMOTH: 'MAMMOTH MK-V',
  BOSS_HYDRA: 'HYDRA MLRS-9',
  BOSS_INFERNO: 'CERBERUS-T',
  BOSS_TITAN: 'TITAN',
});

export const LIMITS = Object.freeze({
  waves: 20,
  perWave: 40,
  total: 200,
  maxConcurrent: [1, 12],
  spawnIntervalSec: [0.5, 20],
  delaySec: [0, 120],
});

const DEFAULTS = Object.freeze({ maxConcurrent: 6, spawnIntervalSec: 3, delaySec: 3 });

const clamp = (value, [min, max], fallback) => {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
};

export function newWave() {
  return { edges: ['north'], delaySec: DEFAULTS.delaySec, enemies: { scout: 2, standard: 2 } };
}

/** The editor model: map-wide settings plus waves with per-type counts. */
export function emptyWaves() {
  return {
    maxConcurrent: DEFAULTS.maxConcurrent,
    spawnIntervalSec: DEFAULTS.spawnIntervalSec,
    boss: 'BOSS_MAMMOTH',
    list: [],
  };
}

function bossOf(map) {
  if (map.rules?.spawnSectorBossOnClear === false || map.boss?.enabled === false) return 'none';
  const key = String(map.boss?.enemyClass || 'BOSS_MAMMOTH').toUpperCase();
  return Object.hasOwn(BOSSES, key) ? key : 'BOSS_MAMMOTH';
}

/**
 * Reads the wave model from a map, or returns null when its `enemies` block uses anything
 * beyond the public format (campaign maps in the producer editor keep their own waves).
 */
export function wavesFromMap(map) {
  const model = emptyWaves();
  model.boss = bossOf(map);
  const enemies = map.enemies;
  if (!enemies) return model;
  const encounters = enemies.encounters || [];
  const portable = encounters.every(group =>
    Array.isArray(group.entrances) && group.entrances.every(id => ENTRANCE_IDS.has(id))
    && Array.isArray(group.enemies) && group.enemies.every(type => ENEMY_TYPES.includes(type)));
  if (!portable || enemies.fixedSpawns || enemies.enemyPool) return null;
  model.maxConcurrent = clamp(enemies.maxConcurrent, LIMITS.maxConcurrent, DEFAULTS.maxConcurrent);
  model.spawnIntervalSec = clamp(enemies.spawnIntervalSec, LIMITS.spawnIntervalSec, DEFAULTS.spawnIntervalSec);
  model.list = encounters.map(group => {
    const counts = {};
    for (const type of group.enemies) counts[type] = (counts[type] || 0) + 1;
    return {
      edges: EDGES.filter(edge => group.entrances.some(id => edgeOf(id) === edge)),
      delaySec: clamp(group.delaySec, LIMITS.delaySec, DEFAULTS.delaySec),
      enemies: counts,
    };
  });
  return model;
}

/** Writes the wave model into a serialized map, replacing its `enemies`, `boss` and boss rule. */
export function applyWaves(out, model) {
  const rules = { ...(out.rules || {}) };
  delete rules.spawnSectorBossOnClear;
  delete out.boss;
  if (model.boss === 'none') rules.spawnSectorBossOnClear = false;
  else if (model.boss !== 'BOSS_MAMMOTH') out.boss = { enemyClass: model.boss, name: BOSSES[model.boss] };
  if (Object.keys(rules).length) out.rules = rules;
  else delete out.rules;
  const waves = model.list.filter(wave => wave.edges.length && Object.values(wave.enemies).some(n => n > 0));
  if (!waves.length) {
    delete out.enemies;
    return out;
  }
  out.enemies = {
    initialSpawnCount: 0,
    maxConcurrent: model.maxConcurrent,
    spawnIntervalSec: model.spawnIntervalSec,
    nextWave: { when: 'cleared', delaySec: DEFAULTS.delaySec },
    entrances: ENTRANCES.map(entry => ({ ...entry })),
    encounters: waves.map(wave => ({
      entrances: wave.edges.flatMap(edgeIds),
      delaySec: wave.delaySec,
      enemies: ENEMY_TYPES.flatMap(type => Array(Math.max(0, wave.enemies[type] | 0)).fill(type)),
    })),
  };
  return out;
}

function check(ok) {
  if (!ok) throw new Error('Invalid map');
}

const inRange = (value, [min, max]) => typeof value === 'number' && Number.isFinite(value) && value >= min && value <= max;

/**
 * Projects `enemies`, `boss` and the boss rule onto the public format. Entry points are
 * always the fixed edge list; anything else in the input is dropped or rejected.
 */
export function portableEnemies(input) {
  const result = {};
  const boss = bossOf(input);
  if (boss === 'none') result.rules = { spawnSectorBossOnClear: false };
  else if (boss !== 'BOSS_MAMMOTH') result.boss = { enemyClass: boss, name: BOSSES[boss] };
  const enemies = input.enemies;
  if (enemies == null) return result;
  check(typeof enemies === 'object' && Array.isArray(enemies.encounters));
  check(enemies.encounters.length >= 1 && enemies.encounters.length <= LIMITS.waves);
  check(inRange(enemies.maxConcurrent, LIMITS.maxConcurrent) && Number.isInteger(enemies.maxConcurrent));
  check(inRange(enemies.spawnIntervalSec, LIMITS.spawnIntervalSec));
  let total = 0;
  const encounters = enemies.encounters.map(group => {
    check(group && Array.isArray(group.enemies) && Array.isArray(group.entrances));
    check(group.enemies.length >= 1 && group.enemies.length <= LIMITS.perWave);
    check(group.enemies.every(type => ENEMY_TYPES.includes(type)));
    check(group.entrances.length >= 1 && group.entrances.every(id => ENTRANCE_IDS.has(id)));
    check(inRange(group.delaySec, LIMITS.delaySec));
    total += group.enemies.length;
    return { entrances: [...new Set(group.entrances)], delaySec: group.delaySec, enemies: [...group.enemies] };
  });
  check(total <= LIMITS.total);
  result.enemies = {
    initialSpawnCount: 0,
    maxConcurrent: enemies.maxConcurrent,
    spawnIntervalSec: enemies.spawnIntervalSec,
    nextWave: { when: 'cleared', delaySec: DEFAULTS.delaySec },
    entrances: ENTRANCES.map(entry => ({ ...entry })),
    encounters,
  };
  return result;
}

function nearestEdge(row, col) {
  const distances = { north: row, south: LAST - row, west: col, east: LAST - col };
  return EDGES.reduce((best, edge) => (distances[edge] < distances[best] ? edge : best));
}

const ALIASES = { SNIPER: 'standard', HEAVY: 'armor', ARTILLERY: 'howitzer', MINE_LAYER: 'sapper', MISSILES: 'striker' };
const enemyType = raw => {
  const key = String(raw);
  const type = ALIASES[key.toUpperCase()] || key.toLowerCase();
  return ENEMY_TYPES.includes(type) ? type : null;
};

/**
 * Converts a campaign, contract or survival map's waves into the public format so it can be
 * opened as a Workshop template. Waves with no usable enemies or entry points are dropped.
 */
export function templateWaves(map) {
  const model = emptyWaves();
  model.boss = bossOf(map);
  const enemies = map.enemies || {};
  const cells = new Map((enemies.entrances || []).map(entry => [entry.id, entry]));
  model.maxConcurrent = Math.round(clamp(enemies.maxConcurrent, LIMITS.maxConcurrent, DEFAULTS.maxConcurrent));
  model.spawnIntervalSec = clamp(enemies.spawnIntervalSec, LIMITS.spawnIntervalSec, DEFAULTS.spawnIntervalSec);
  let total = 0;
  for (const group of (enemies.encounters || []).slice(0, LIMITS.waves)) {
    const counts = {};
    let size = 0;
    for (const raw of group.enemies || []) {
      const type = enemyType(raw);
      if (!type || size >= LIMITS.perWave || total >= LIMITS.total) continue;
      counts[type] = (counts[type] || 0) + 1;
      size++;
      total++;
    }
    const edges = new Set();
    for (const id of group.entrances || []) {
      const cell = cells.get(id);
      if (cell) edges.add(nearestEdge(Number(cell.row), Number(cell.col)));
    }
    if (!size) continue;
    model.list.push({
      edges: edges.size ? EDGES.filter(edge => edges.has(edge)) : ['north'],
      delaySec: Math.round(clamp(enemies.nextWave?.delaySec ?? (group.recoverySec || 0) * 0.5, LIMITS.delaySec, DEFAULTS.delaySec)),
      enemies: counts,
    });
  }
  const { enemies: _enemies, boss: _boss, ...rest } = map;
  const rules = { ...(map.rules || {}) };
  delete rules.spawnSectorBossOnClear;
  return applyWaves({ ...rest, ...(Object.keys(rules).length ? { rules } : {}) }, model);
}
