/**
 * Engine side of the scenario runtime: implements the host services behind the public Scenario
 * API (docs/scenario-system/api.md). Scenarios never see this object or any engine data; the
 * context (game/scenario-runtime/context.js) calls these methods and hands scenarios handles
 * and small values only.
 *
 * Per-attempt state (zones, enemy handles, pending groups, telemetry) is cleared by `reset()`
 * whenever a sector loads, so nothing leaks from one attempt into the next.
 */
import { t } from '../../i18n/index.js';
import { payObjective } from '../../sim/progression.js';
import { buildContractGroup, createContractState, isOnDeliveryPad, normalizeContractLayout, queueContractGroup } from '../../sim/contract.js';
import { SECTORS } from '../levels.js';
import { sound } from '../sound.js';
import { isTilePassable } from '../terrains/layers.js';
import { EnemyClass, GameStatus, TileType } from '../types.js';

/** Missile blasts within this distance (world units) of an indestructible zone hit it. */
const ZONE_BLAST_RADIUS = 2.5;

const ENEMY_TYPE_BY_CLASS = new Map(Object.entries(EnemyClass).map(([key, value]) => [value, key]));

const SOUNDS = {
  alarm: (at) => sound.playBossAlarm(at),
  'cargo-load': () => sound.playCargoLoad(),
  extract: () => sound.playContractExtract(),
  'object-hit': (at) => sound.playObjectHit(at),
};

/** Scenario-facing view of one enemy. Reads are live; the engine object stays private. */
class EnemyHandle {
  #engine;
  #enemy;

  constructor(engine, enemy) {
    this.#engine = engine;
    this.#enemy = enemy;
  }

  get alive() { return this.#enemy.hp > 0 && this.#engine.enemies.includes(this.#enemy); }
  get x() { return this.#enemy.x; }
  get z() { return this.#enemy.z; }
  get hp() { return this.#enemy.hp; }
  get maxHp() { return this.#enemy.maxHp; }
  get boss() { return Boolean(this.#enemy.isBoss); }
  get enraged() { return Boolean(this.#enemy.mammothEnraged); }
  get type() { return ENEMY_TYPE_BY_CLASS.get(this.#enemy.enemyClass) ?? null; }

  /** Sends the enemy to a cell; `null` hands it back to its default AI. */
  setGoal(cell) {
    const e = this.#enemy;
    if (!cell) {
      e.contractGoal = null;
      return;
    }
    // Keep the goal object while it is unchanged: the AI replans when the object changes.
    if (e.contractGoal?.row === cell.row && e.contractGoal?.col === cell.col) return;
    e.contractGoal = { row: cell.row, col: cell.col };
  }

  setArmed(armed) {
    this.#enemy.armed = Boolean(armed);
  }
}

class ZoneHandle {
  #host;
  #zone;

  constructor(host, zone) {
    this.#host = host;
    this.#zone = zone;
  }

  get id() { return this.#zone.id; }
  get size() { return this.#zone.cells.length; }

  /** Cracked visuals on every cell: `fraction` of damage taken, 0 (intact) to 1. */
  showDamage(fraction) {
    if (this.#zone.removed) return;
    const { engine } = this.#host;
    const f = Math.min(1, Math.max(0, fraction));
    for (const cell of this.#zone.cells) {
      if (!cell.mesh) continue;
      engine.modelFactory.updateConcreteBlockDamage(cell.mesh, cell.maxHp * (1 - f), cell.maxHp);
      engine.tileBatcher.markDirty(cell.mesh);
    }
  }

  /** Untags the cells and destroys them (also an indestructible zone). */
  destroy() {
    if (this.#zone.removed) return;
    this.#host.untagZone(this.#zone);
    for (const cell of this.#zone.cells) this.#host.engine.destroyTileCell(cell);
  }
}

export class ScenarioHost {
  constructor(engine) {
    this.engine = engine;
    this.handles = new WeakMap();
    this.pose = this.createPose();
    this.cargoView = { delivered: 0, total: 0, towing: false };
    this.reset();
  }

  /** Drops everything the previous attempt created through the API. */
  reset() {
    this.zones = [];
    this.cellZones = new Map();
    this.groupDefs = new Map();
    this.telemetry = { lines: [], marks: [], action: null };
  }

  emit(type, payload) {
    this.engine.scenarioRuntime.emit(type, payload);
  }

  // ---- Lifecycle callbacks of the runtime ----

  onFinish(result) {
    this.engine.finishScenarioAttempt(result);
  }

  onError(info) {
    this.engine.abortScenarioAttempt(info);
  }

  // ---- World and player ----

  point(cell) {
    const p = this.engine.gridToWorld(cell.row, cell.col);
    return { x: p.x, z: p.z };
  }

  createPose() {
    const engine = this.engine;
    return Object.freeze({
      get x() { return engine.playerX; },
      get z() { return engine.playerZ; },
      get hullAngle() { return engine.playerHullAngle; },
      get forwardSpeed() { return engine.playerForwardSpeed || 0; },
      get moving() { return engine.contractDirector.isPlayerMoving(); },
      get hp() { return engine.playerHp; },
      get maxHp() { return engine.playerMaxHp; },
    });
  }

  /** Load-time location check: throws, which ends the attempt in the error state. */
  requireCells(cells, purpose) {
    if (purpose !== 'passable' && purpose !== 'solid') throw new TypeError(`world.require(): unknown purpose "${purpose}"`);
    const bad = [];
    for (const { row, col } of cells) {
      const cell = this.engine.grid[row]?.[col];
      const passable = Boolean(cell) && isTilePassable(cell.type);
      if (!cell || passable !== (purpose === 'passable')) bad.push(`(${row}, ${col})`);
    }
    if (bad.length) throw new Error(`world.require(): cells not ${purpose}: ${bad.join(', ')}`);
  }

  // ---- Zones ----

  /** Tags cells for this attempt. A cell belongs to one zone: cells already tagged are skipped. */
  tagZone(id, spec, { indestructible = false } = {}) {
    if (typeof id !== 'string' || !id) throw new TypeError('zones.tag(): id must be a non-empty string');
    const cells = [];
    const grid = this.engine.grid;
    const add = (cell) => {
      if (cell && !this.cellZones.has(cell) && !cells.includes(cell)) cells.push(cell);
    };
    if (Array.isArray(spec?.cells)) {
      for (const { row, col } of spec.cells) add(grid[row]?.[col]);
    } else if (Array.isArray(spec?.rows) && Array.isArray(spec?.cols)) {
      const kinds = spec.kinds?.map((kind) => {
        if (!(kind in TileType)) throw new TypeError(`zones.tag(): unknown kind "${kind}"`);
        return TileType[kind];
      });
      for (let row = spec.rows[0]; row <= spec.rows[1]; row++) {
        for (let col = spec.cols[0]; col <= spec.cols[1]; col++) {
          const cell = grid[row]?.[col];
          if (cell && (!kinds || kinds.includes(cell.type))) add(cell);
        }
      }
    } else {
      throw new TypeError('zones.tag(): give { cells } or { rows, cols, kinds }');
    }
    const zone = { id, cells, indestructible: Boolean(indestructible), damaged: false, removed: false, box: null };
    if (cells.length) {
      const points = cells.map((c) => this.engine.gridToWorld(c.row, c.col));
      zone.box = {
        minX: Math.min(...points.map((p) => p.x)), maxX: Math.max(...points.map((p) => p.x)),
        minZ: Math.min(...points.map((p) => p.z)), maxZ: Math.max(...points.map((p) => p.z)),
      };
    }
    for (const cell of cells) this.cellZones.set(cell, zone);
    this.zones.push(zone);
    return new ZoneHandle(this, zone);
  }

  untagZone(zone) {
    zone.removed = true;
    zone.indestructible = false;
    for (const cell of zone.cells) this.cellZones.delete(cell);
  }

  isIndestructible(cell) {
    return this.cellZones.size > 0 && this.cellZones.get(cell)?.indestructible === true;
  }

  /** A shell reached a cell. Returns true when an indestructible zone stopped it. */
  onShellHitCell(cell, p) {
    const zone = this.cellZones.size ? this.cellZones.get(cell) : null;
    if (!zone?.indestructible) return false;
    this.emit('zone:hit', {
      zone: zone.id, row: cell.row, col: cell.col,
      fromPlayer: Boolean(p.fromPlayer), weaponId: p.weaponId ?? null, salvo: Boolean(p.mammothSalvo),
    });
    return true;
  }

  /** A missile detonated: indestructible zones within the blast radius report a hit. */
  onMissileBlast(p) {
    if (!this.cellZones.size) return;
    for (const zone of this.zones) {
      if (!zone.indestructible || !zone.box) continue;
      const { minX, maxX, minZ, maxZ } = zone.box;
      const dx = Math.max(minX - p.x, 0, p.x - maxX);
      const dz = Math.max(minZ - p.z, 0, p.z - maxZ);
      if (Math.hypot(dx, dz) > ZONE_BLAST_RADIUS) continue;
      const cell = this.nearestCell(zone, p.x, p.z);
      this.emit('zone:hit', {
        zone: zone.id, row: cell.row, col: cell.col,
        fromPlayer: Boolean(p.fromPlayer), weaponId: p.weaponId ?? null, salvo: Boolean(p.mammothSalvo),
      });
    }
  }

  nearestCell(zone, x, z) {
    let best = zone.cells[0];
    let bestD = Infinity;
    for (const cell of zone.cells) {
      const p = this.engine.gridToWorld(cell.row, cell.col);
      const d = Math.hypot(p.x - x, p.z - z);
      if (d < bestD) {
        bestD = d;
        best = cell;
      }
    }
    return best;
  }

  /** A cell took damage or was destroyed: its zone reports the first time. */
  onCellDamaged(cell, fromPlayer) {
    const zone = this.cellZones.size ? this.cellZones.get(cell) : null;
    if (!zone || zone.damaged) return;
    zone.damaged = true;
    this.emit('zone:damaged', { zone: zone.id, row: cell.row, col: cell.col, fromPlayer: Boolean(fromPlayer) });
  }

  // ---- Enemies ----

  handle(enemy) {
    let h = this.handles.get(enemy);
    if (!h) {
      h = new EnemyHandle(this.engine, enemy);
      this.handles.set(enemy, h);
    }
    return h;
  }

  spawnEnemy(type, cell, { boss = false } = {}) {
    if (!(type in EnemyClass)) throw new TypeError(`enemies.spawn(): unknown type "${type}"`);
    const p = this.engine.gridToWorld(cell.row, cell.col);
    const enemy = this.engine.createEnemyAt(EnemyClass[type], p.x, p.z, Boolean(boss));
    return enemy ? this.handle(enemy) : null;
  }

  eachEnemy(fn) {
    const list = this.engine.enemies;
    for (let i = 0; i < list.length; i++) fn(this.handle(list[i]));
  }

  /** The contract scheduler admitted an enemy of a scenario group. */
  enemySpawned(enemy, group) {
    this.emit('enemy:spawned', { enemy: this.handle(enemy), group: group?.id ?? null });
  }

  // ---- Enemy groups (contract scheduler) ----

  defineGroup(id, { units, label }) {
    if (this.engine.contractState) throw new Error('groups.define(): define groups before cargo.start()');
    if (!Array.isArray(units) || !units.length) throw new TypeError(`groups.define(${id}): units must be a non-empty array`);
    for (const key of units) {
      if (!(key in EnemyClass)) throw new TypeError(`groups.define(${id}): unknown enemy type "${key}"`);
    }
    this.groupDefs.set(id, buildContractGroup(id, units, label));
  }

  requireContract(call) {
    const state = this.engine.contractState;
    if (state?.kind !== 'runtime') throw new Error(`${call}: call cargo.start() first`);
    return state;
  }

  queueGroup(id, near = null) {
    const state = this.requireContract('groups.queue()');
    if (!state.groupsCatalog[id]) throw new Error(`groups.queue(): unknown group "${id}"`);
    return queueContractGroup(state, id, near ? { x: near.x, z: near.z } : null);
  }

  setLiveCap(n) {
    this.requireContract('groups.setLiveCap()').scheduler.maxLiveEnemies = Math.max(0, Math.floor(n));
  }

  // ---- Cargo ----

  startCargo({ containers, pad, barge = null, intercepts, hidden = false, extractAfter }) {
    const engine = this.engine;
    if (engine.contractState) throw new Error('cargo.start(): cargo already started');
    const sector = SECTORS[engine.currentSectorIndex];
    const scenario = engine.activeScenario;
    const layout = normalizeContractLayout({ containers, deliveryPad: pad, barge, intercepts, waves: [] }, sector.mapId);
    const gates = (sector.entrances || []).map((entrance, idx) => ({
      id: entrance.id || `gate-${idx}`,
      row: entrance.row ?? 0,
      col: entrance.col,
      label: entrance.label || 'NORTH GATE',
    }));
    const state = createContractState({
      contractDef: { id: scenario.id, name: scenario.title, code: '', kind: 'runtime' },
      layout,
      gates,
      gridToWorld: (r, c) => engine.gridToWorld(r, c),
      difficulty: engine.activeMissionDifficulty,
      groups: Object.fromEntries(this.groupDefs),
      openingGroup: null,
      cargoHidden: Boolean(hidden),
    });
    state.extractAfter = Number.isInteger(extractAfter) ? extractAfter : layout.containers.length;
    state.telemetry = { kind: 'runtime', lines: [], marks: [], action: null };
    engine.contractState = state;
    engine.contractDirector.buildContractScene(layout);
    if (engine.activeMissionRun) engine.activeMissionRun.cargoTotal = layout.containers.length;
  }

  revealCargo() {
    this.requireContract('cargo.reveal()').cargoHidden = false;
  }

  strainCargo(amount) {
    this.requireContract('cargo.strain()');
    this.engine.contractDirector.onPlayerDamaged(amount);
  }

  cargoStatus() {
    const state = this.requireContract('cargo.status()');
    const view = this.cargoView;
    view.delivered = state.deliveredCount;
    view.total = state.containers.length;
    view.towing = Boolean(state.towedId);
    return view;
  }

  canExtract(state) {
    return state.deliveredCount >= state.extractAfter;
  }

  /** [F] on a runtime contract. Returns true when it consumed the key (no hook or drop). */
  cargoInteract() {
    const engine = this.engine;
    const state = engine.contractState;
    if (state.towedId || state.hookingId) return false;
    if (this.canExtract(state) && isOnDeliveryPad(state, engine.playerX, engine.playerZ)) {
      if (!engine.contractDirector.isPlayerMoving()) {
        this.emit('cargo:extract', { delivered: state.deliveredCount, total: state.containers.length });
      }
      return true;
    }
    return state.cargoHidden;
  }

  /** Per-step contract panel: the scenario's telemetry plus the extraction line and prompt. */
  composeTelemetry() {
    const engine = this.engine;
    const state = engine.contractState;
    if (engine.status !== GameStatus.PLAYING) return;
    const { lines, marks, action } = this.telemetry;
    const extract = this.canExtract(state);
    const ready = extract && isOnDeliveryPad(state, engine.playerX, engine.playerZ) && !engine.contractDirector.isPlayerMoving();
    state.telemetry = {
      kind: 'runtime',
      lines: extract ? [...lines, ['Extract', '✓']] : lines,
      marks,
      bearing: null,
      action: state.towedId || state.hookingId ? null : ready ? 'Extract' : action,
    };
  }

  cargoHooked(container) {
    this.emit('cargo:hooked', { id: container.id });
  }

  cargoDelivered(container) {
    const state = this.engine.contractState;
    this.emit('cargo:delivered', {
      id: container.id, x: container.x, z: container.z,
      delivered: state.deliveredCount, total: state.containers.length,
    });
  }

  cargoSnapped() {
    this.emit('cargo:snapped', {});
  }

  // ---- HUD, audio, objectives ----

  showBanner(text, seconds, params = null) {
    let shown = params;
    if (params) {
      shown = {};
      for (const [key, value] of Object.entries(params)) shown[key] = typeof value === 'string' ? t(value) : value;
    }
    this.engine.setStatusBanner(t(text, shown), seconds);
  }

  setTelemetry({ lines = [], marks = [], action = null } = {}) {
    this.telemetry = { lines, marks, action };
  }

  playSound(name, at = null) {
    const play = SOUNDS[name];
    if (!play) throw new TypeError(`audio.play(): unknown sound "${name}"`);
    play(at ? { x: at.x, z: at.z } : null);
  }

  /** Pays an objective fact through progression; returns the credits paid (0 on a repeat). */
  completeObjective(kind, id) {
    const engine = this.engine;
    if (!engine.activeMissionRun) return 0;
    const amount = payObjective({
      modeSave: engine.playerSave, missionRun: engine.activeMissionRun,
      reward: engine.activeScenario?.reward, kind: String(kind), id: String(id),
    });
    if (amount > 0) engine.contractDirector.creditPayout(amount);
    return amount;
  }

  startEncounters() {
    const engine = this.engine;
    engine.enemySpawner.startSectorEncounters(
      SECTORS[engine.currentSectorIndex], engine.activeMissionDifficulty, engine.effectiveMaxConcurrentEnemies
    );
  }
}
