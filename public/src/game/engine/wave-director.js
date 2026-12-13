/**
 * Wave service: attack-edge waves for a scenario (Survival style). The scenario owns the schedule,
 * rewards and catalog and starts each wave through `ctx.waves.start()`; this service queues the
 * roster, spawns it from the wave's map edge at its interval and live cap, brings the boss in near
 * the end of the queue, and reports the wave cleared.
 *
 * Live state is `engine.waveState` (null when no wave service runs); the spawner, boss entry and
 * HUD read it.
 */
import { createSquadDirector } from '../../sim/behavior/index.js';
import {
  resolveMaxConcurrent,
  scaleRegularEnemyList,
  scaleSpawnInterval,
} from '../difficulty.js';
import { HYDRA, INFERNO, MAMMOTH, TITAN } from '../constants.js';
import { EnemyClass } from '../vehicles/tanks.js';
import { t } from '../../i18n/index.js';

/** A due wave waits at most this long for its tank models before it starts anyway. */
const WAVE_MODEL_MAX_WAIT_SEC = 4;
/** Opening batch spawned at once when a wave starts. */
const OPENING_BATCH = 3;
/** The boss enters once at most this many escorts are left to spawn. */
const BOSS_ENTRY_REMAINING = 2;
const EDGES = new Set(['north', 'east', 'south', 'west']);
/** Escorts a boss may call mid-fight; preloaded with its wave. */
const BOSS_ESCORT_CLASSES = Object.freeze({
  [EnemyClass.BOSS_MAMMOTH]: MAMMOTH.ESCORT_CLASSES,
  [EnemyClass.BOSS_HYDRA]: HYDRA.ESCORT_CLASSES,
  [EnemyClass.BOSS_INFERNO]: INFERNO.ESCORT_CLASSES,
  [EnemyClass.BOSS_TITAN]: TITAN.ESCORT_CLASSES,
});

/** Every enemy class a wave can put on the field: roster, boss and the boss's escorts. */
function waveClasses(wave) {
  const classes = new Set(wave.roster);
  if (wave.boss) {
    classes.add(wave.boss.cls);
    for (const escort of BOSS_ESCORT_CLASSES[wave.boss.cls] || []) classes.add(escort);
  }
  return [...classes];
}

function enemyClassOf(type, where) {
  const cls = EnemyClass[type];
  if (!cls) throw new TypeError(`${where}: unknown enemy type "${type}"`);
  return cls;
}

export class WaveDirector {
  constructor(engine) {
    this.engine = engine;
    /** { key, ready } of the model set loading / loaded last. */
    this.preloading = null;
    /** { wave, waitSec } while a started wave waits for its models. */
    this.pending = null;
    /** Reused view returned by `status()`. */
    this.view = { number: 0, toSpawn: 0, live: 0, bossAlive: false, starting: false };
  }

  reset() {
    this.engine.waveState = null;
    this.pending = null;
  }

  /**
   * Loads and warms the tank models of `classes` (EnemyClass values). Returns true once ready
   * (always on software GL). Repeated calls with the same set reuse the request.
   */
  preloadClasses(classes) {
    const e = this.engine;
    const key = [...new Set(classes)].sort().join(',');
    if (this.preloading?.key === key) return this.preloading.ready;
    const entry = { key, ready: false };
    this.preloading = entry;
    const loading = e.modelFactory?.ensureEnemyModels?.(classes);
    if (!loading || e.isSoftwareGl) {
      entry.ready = true;
      return true;
    }
    Promise.resolve(loading)
      .then(() => Promise.all(classes.map((cls) => e._tankWarmupPromises?.get(cls)).filter(Boolean)))
      .catch(() => {})
      .finally(() => {
        entry.ready = true;
      });
    return false;
  }

  /** `ctx.waves.preload(types)`: roster and boss types; a boss brings its escorts. */
  preload(types) {
    const classes = types.map((type) => enemyClassOf(type, 'waves.preload()'));
    const bosses = classes.filter((cls) => BOSS_ESCORT_CLASSES[cls]);
    return this.preloadClasses([...classes, ...bosses.flatMap((cls) => BOSS_ESCORT_CLASSES[cls])]);
  }

  /**
   * `ctx.waves.start(spec)`: scales the wave by difficulty and starts it, or holds it until its
   * models are ready. Returns `{ hostiles }`, the scaled hostile count including the boss.
   */
  start({ number, title = null, edge, roster, boss = null, spawnInterval, liveCap }) {
    const e = this.engine;
    if (!Number.isInteger(number) || number < 1) throw new TypeError('waves.start(): `number` must be a positive integer');
    if (!EDGES.has(edge)) throw new TypeError(`waves.start(): unknown edge "${edge}"`);
    if (!Array.isArray(roster)) throw new TypeError('waves.start(): `roster` must be a list of enemy types');
    const difficulty = e.activeMissionDifficulty;
    const classes = scaleRegularEnemyList(roster.map((type) => enemyClassOf(type, 'waves.start()')), difficulty);
    const wave = {
      number,
      title,
      edge,
      roster: classes,
      boss: boss ? { cls: enemyClassOf(boss.type, 'waves.start()'), name: boss.name ?? null, title: boss.title ?? null } : null,
      spawnInterval: scaleSpawnInterval(spawnInterval, difficulty),
      liveCap: resolveMaxConcurrent(liveCap, difficulty, { isSurvival: true }),
      totalHostiles: classes.length + (boss ? 1 : 0),
      cleared: false,
    };
    if (this.preloadClasses(waveClasses(wave))) this.begin(wave);
    else this.pending = { wave, waitSec: 0 };
    return { hostiles: wave.totalHostiles };
  }

  begin(wave) {
    const e = this.engine;
    this.pending = null;
    e.waveState = wave;
    e.enemySpawnQueue = [...(e.enemySpawnQueue || []), ...wave.roster];
    e.enemiesRemainingToSpawn = e.enemySpawnQueue.length;
    e.bossSpawned = false;
    e.bossSequenceStarted = false;
    e.enemySpawner.cancelBossApproach();
    e.spawnTimer = 0.7;
    e.squadDirector = createSquadDirector({ maxAttackers: Number.POSITIVE_INFINITY });
    const opening = Math.min(OPENING_BATCH, wave.liveCap, e.enemiesRemainingToSpawn);
    for (let i = 0; i < opening; i++) e.spawnEnemy();
    e.scenarioHost.emit('wave:started', { number: wave.number, hostiles: wave.totalHostiles });
    e.emitHudUpdate();
  }

  /** Spawner step while a wave service runs. */
  step(dt) {
    const e = this.engine;
    const pending = this.pending;
    if (pending) {
      pending.waitSec += dt;
      const { wave } = pending;
      const ready = this.preloadClasses(waveClasses(wave));
      if (!ready && pending.waitSec < WAVE_MODEL_MAX_WAIT_SEC) return;
      this.begin(wave);
      return;
    }
    const wave = e.waveState;
    if (!wave) return;
    if (e.enemiesRemainingToSpawn > 0 && e.enemies.length < wave.liveCap) {
      e.spawnTimer -= dt;
      if (e.spawnTimer <= 0) {
        const spawned = e.spawnEnemy();
        e.spawnTimer = spawned ? wave.spawnInterval : 0.6;
      }
    }
    if (wave.boss && !e.bossSpawned && e.enemiesRemainingToSpawn <= BOSS_ENTRY_REMAINING && e.enemies.length < wave.liveCap) {
      e.spawnSectorBoss(wave.boss.cls, wave.boss.name);
    }
    this.checkCleared();
  }

  /** Reports the wave cleared once: all spawned, the boss in, nobody left. */
  checkCleared() {
    const e = this.engine;
    const wave = e.waveState;
    if (!wave || wave.cleared || this.pending) return false;
    if (e.enemiesRemainingToSpawn !== 0 || (wave.boss && !e.bossSpawned) || e.enemies.length !== 0) return false;
    wave.cleared = true;
    e.scenarioHost.emit('wave:cleared', { number: wave.number });
    return true;
  }

  /** An enemy of the wave was destroyed (after its removal from `engine.enemies`). */
  enemyDestroyed(enemy, unitName) {
    if (this.checkCleared()) return;
    if (enemy.isBoss) {
      this.engine.setStatusBanner(t('{unitName} DESTROYED! ELIMINATE REMAINING ESCORT!', { unitName: unitName.toUpperCase() }), 3.2);
    }
  }

  status() {
    const e = this.engine;
    const v = this.view;
    v.number = e.waveState?.number ?? 0;
    v.toSpawn = e.enemiesRemainingToSpawn || 0;
    v.live = e.enemies.length;
    v.bossAlive = e.enemies.some((enemy) => enemy.isBoss && enemy.hp > 0 && !enemy._removed);
    v.starting = Boolean(this.pending);
    return v;
  }
}
