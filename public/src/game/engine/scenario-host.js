/**
 * Engine side of the scenario runtime: implements the host services behind the public Scenario
 * API (docs/scenario-system/api.md). Scenarios never see this object or any engine data; the
 * context (game/scenario-runtime/context.js) calls these methods and hands scenarios handles
 * and small values only.
 *
 * Per-attempt state (zones, enemy handles, controls, surfaces, effects, telemetry) is cleared by
 * `reset()` whenever a sector loads, so nothing leaks from one attempt into the next. The scene
 * objects it creates live in the engine's entity and map groups, which the sector load clears.
 */
import * as THREE from 'three';
import { N_, t } from '../../i18n/index.js';
import { payObjective } from '../../sim/progression.js';
import {
  addContractCargo,
  addContractGroup,
  createRuntimeContractState,
  destroyContainer,
  GROUP_ASSIGNMENTS,
  isOnDeliveryPad,
  queueContractGroup,
  revealNearestReal,
  setContractPad,
} from '../../sim/contract.js';
import { hasJammerModule, isPointWithinJammerRadius, JAMMER_ECM } from '../../sim/jammer.js';
import { SECTORS, TILE_SIZE } from '../levels.js';
import { sound } from '../sound.js';
import { isTilePassable, setCellSurface } from '../terrains/layers.js';
import { EnemyClass, GameStatus, TileType } from '../types.js';
import { buildContractTrack } from './rail-routes.js';

/** Missile blasts within this distance (world units) of an indestructible zone hit it. */
const ZONE_BLAST_RADIUS = 2.5;
/** [F] reaches a control within this distance (world units). */
const CONTROL_REACH = 3.4;
const CONTROL_COLORS = { idle: 0x37ffad, active: 0x26bcff, danger: 0xff3030 };
const SURFACE_KINDS = { swamp: TileType.SWAMP, deep_water: TileType.DEEP_WATER };
const MARKED_ENEMY_KINDS = new Set(['harbor-master', 'carrier']);
const TREAD_PRINTS = 160;

// First key wins: later EnemyClass entries are aliases (MINE_LAYER = SAPPER, HEAVY = ARMOR, …).
const ENEMY_TYPE_BY_CLASS = new Map(Object.entries(EnemyClass).reverse().map(([key, value]) => [value, key]));
const SURFACE_NAMES = new Map(Object.entries(TileType).map(([key, value]) => [value, key.toLowerCase()]));

const SOUNDS = {
  alarm: (at) => sound.playBossAlarm(at),
  'cargo-load': () => sound.playCargoLoad(),
  'cargo-deliver': () => sound.playCargoDeliver(),
  extract: () => sound.playContractExtract(),
  'object-hit': (at) => sound.playObjectHit(at),
  'power-up': () => sound.playPowerUp(),
  'jammer-pulse': (at) => sound.playJammerPulse(at),
  'train-horn': (at) => sound.playTrainHorn(at || {}),
};

/** Scenario-facing view of one enemy. Reads are live; the engine object stays private. */
class EnemyHandle {
  #host;
  #enemy;

  constructor(host, enemy) {
    this.#host = host;
    this.#enemy = enemy;
  }

  get alive() { return this.#enemy.hp > 0 && this.#host.engine.enemies.includes(this.#enemy); }
  get x() { return this.#enemy.x; }
  get z() { return this.#enemy.z; }
  get hp() { return this.#enemy.hp; }
  get maxHp() { return this.#enemy.maxHp; }
  get boss() { return Boolean(this.#enemy.isBoss); }
  get enraged() { return Boolean(this.#enemy.mammothEnraged); }
  get type() { return ENEMY_TYPE_BY_CLASS.get(this.#enemy.enemyClass) ?? null; }
  get jammer() { return hasJammerModule(this.#enemy); }

  /** Sends the enemy to a cell or control; `null` hands it back to its default AI. */
  setGoal(target) {
    const e = this.#enemy;
    if (!target) {
      e.contractGoal = null;
      return;
    }
    // Keep the goal object while it is unchanged: the AI replans when the object changes.
    if (e.contractGoal?.row === target.row && e.contractGoal?.col === target.col) return;
    e.contractGoal = { row: target.row, col: target.col };
  }

  setArmed(armed) {
    this.#enemy.armed = Boolean(armed);
  }

  /** Attaches a role marker model (once). */
  mark(kind) {
    if (!MARKED_ENEMY_KINDS.has(kind)) throw new TypeError(`enemy.mark(): unknown marker "${kind}"`);
    const e = this.#enemy;
    if (e.scenarioMarker) return;
    e.scenarioMarker = this.#host.engine.modelFactory.createHarborMasterMarker();
    e.rig?.root?.add(e.scenarioMarker);
  }

  /** Leaves tread marks on the ground while it drives. */
  leaveTracks(on) {
    if (on) this.#host.trackedEnemies.add(this.#enemy);
    else this.#host.trackedEnemies.delete(this.#enemy);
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

/** An interaction point: pump, sluice, rail switch. */
class ControlHandle {
  #control;

  constructor(control) {
    this.#control = control;
  }

  get x() { return this.#control.x; }
  get z() { return this.#control.z; }
  get row() { return this.#control.row; }
  get col() { return this.#control.col; }
  get label() { return this.#control.label; }

  /** Lamp colour by state, and an optional heading (radians) for switch arrows. */
  setLook({ state = 'idle', heading = null } = {}) {
    const color = CONTROL_COLORS[state];
    if (color === undefined) throw new TypeError(`control.setLook(): unknown state "${state}"`);
    const control = this.#control;
    control.mark.danger = state === 'danger';
    control.lamp.material.color.setHex(color);
    if (heading !== null) control.lamp.rotation.y = heading;
  }
}

class MarkerHandle {
  #mesh;

  constructor(mesh) {
    this.#mesh = mesh;
  }

  moveTo(point, height = 0) {
    this.#mesh.position.set(point.x, height, point.z);
  }

  show(visible) {
    this.#mesh.visible = Boolean(visible);
  }
}

/** The contract train (first train of the map), on the switchable track of `rail.track()`. */
class TrainHandle {
  #host;
  #train;

  constructor(host, train) {
    this.#host = host;
    this.#train = train;
  }

  get #loco() { return this.#train.units[0]; }
  get alive() { return Boolean(this.#train.locomotiveAlive); }
  get x() { return this.#loco.x; }
  get z() { return this.#loco.z; }
  get hp() { return this.#loco.hp; }
  get maxHp() { return this.#loco.maxHp; }
  get headDist() { return this.#train.headDist; }
  get length() { return this.#train.totalTrainLength; }
  get trackLength() { return this.#train.track.totalLength; }
  get junctions() { return this.#train.track.junctions; }
  get speed() { return this.#train.speed; }

  /** Rebuilds the track ahead: `choices[i]` true takes branch i at junction i. */
  setRoute(choices) {
    this.#train.track = buildContractTrack(this.#host.railLayout, choices.map(Boolean));
  }

  setSpeed(speed) {
    this.#train.speed = Math.max(0, Number(speed) || 0);
  }

  heal(amount) {
    const loco = this.#loco;
    loco.hp = Math.min(loco.maxHp, loco.hp + Math.max(0, amount));
  }

  /** Sheltered (in a tunnel): enemies neither target nor hit the train. */
  setSheltered(sheltered) {
    this.#train.inTunnel = Boolean(sheltered);
  }
}

export class ScenarioHost {
  constructor(engine) {
    this.engine = engine;
    this.handles = new WeakMap();
    this.pose = this.createPose();
    this.cargoView = { delivered: 0, total: 0, towing: false };
    this.containerView = { id: '', code: '', x: 0, z: 0, status: '' };
    this.reset();
  }

  /** Drops everything the previous attempt created through the API. */
  reset() {
    this.zones = [];
    this.cellZones = new Map();
    this.telemetry = { lines: [], marks: [], action: null, bearing: null, cargoRows: true };
    this.controls = [];
    this.trackedEnemies = new Set();
    this.treadPrints = new WeakMap();
    this.treads = null;
    this.snow = null;
    this.surfaces = new Map();
    this.water = null;
    this.waterDirty = false;
    this.railLayout = null;
    this._mapRules = null;
    /** Victory focus while a kill-type event is being handled (`emitWithKillFocus`). */
    this.killFocus = null;
    /** Survival HUD panel set through `ctx.hud.wavePanel()`, or null. */
    this.wavePanel = null;
    /** HUD hostile total set through `ctx.hud.hostiles()`, or null (count the map's encounters). */
    this.hostilesTotal = null;
    /** Run statistics for progression (`ctx.stats.set()`), or null. */
    this.stats = null;
    /** [N] call-wave input enabled by the scenario. */
    this.callWaveEnabled = false;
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

  /** Per-step upkeep of attempt effects (tread marks, snow, water overlay). */
  update(dt) {
    if (this.trackedEnemies.size) this.stepTreads();
    if (this.snow) this.stepSnow(dt);
    if (this.waterDirty) this.drawWater();
  }

  // ---- World and player ----

  point(cell) {
    const p = this.engine.gridToWorld(cell.row, cell.col);
    return { x: p.x, z: p.z };
  }

  gridCell(cell, call) {
    const found = this.engine.grid[cell?.row]?.[cell?.col];
    if (!found) throw new RangeError(`${call}: no cell at (${cell?.row}, ${cell?.col})`);
    return found;
  }

  createPose() {
    const engine = this.engine;
    return Object.freeze({
      get x() { return engine.playerX; },
      get z() { return engine.playerZ; },
      get hullAngle() { return engine.playerHullAngle; },
      get forwardSpeed() { return engine.playerForwardSpeed || 0; },
      get moving() { return engine.cargoServices.isPlayerMoving(); },
      get hp() { return engine.playerHp; },
      get maxHp() { return engine.playerMaxHp; },
      get canCrossWater() { return Boolean(engine.playerStats?.canCrossWater); },
      get jammed() {
        return isPointWithinJammerRadius(engine.playerX, engine.playerZ, engine.enemies, JAMMER_ECM.RADAR_RADIUS_CELLS * TILE_SIZE);
      },
    });
  }

  damagePlayer(amount) {
    if (amount > 0) this.engine.damagePlayer(amount, { zone: 'hull', aspect: 'front' });
  }

  movePlayer(point) {
    this.engine.playerX = point.x;
    this.engine.playerZ = point.z;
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

  surfaceOf(cell) {
    return SURFACE_NAMES.get(this.gridCell(cell, 'world.surface()').surface) ?? null;
  }

  /** Live surface change: `null` restores the map's surface. Flooded cells get the water overlay. */
  setSurface(cell, kind) {
    const c = this.gridCell(cell, 'world.setSurface()');
    let entry = this.surfaces.get(c);
    if (kind === null) {
      if (!entry) return;
      this.surfaces.delete(c);
      if (c.surface !== entry.original) setCellSurface(c, entry.original);
      this.waterDirty = true;
      return;
    }
    const surface = SURFACE_KINDS[kind];
    if (surface === undefined) throw new TypeError(`world.setSurface(): unknown surface "${kind}"`);
    if (!entry) {
      entry = { original: c.surface, kind: null, pos: this.engine.gridToWorld(c.row, c.col) };
      this.surfaces.set(c, entry);
    }
    if (entry.kind === kind) return;
    entry.kind = kind;
    if (c.surface !== surface) setCellSurface(c, surface);
    this.waterDirty = true;
  }

  drawWater() {
    this.waterDirty = false;
    let water = this.water;
    if (!water) {
      const grid = this.engine.grid;
      water = new THREE.InstancedMesh(
        new THREE.PlaneGeometry(2, 2).rotateX(-Math.PI / 2),
        new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.73, depthWrite: false }),
        grid.length * grid[0].length
      );
      water.frustumCulled = false;
      this.engine.entityGroup.add(water);
      this.water = water;
      this.waterMatrix = new THREE.Matrix4();
      this.waterColor = new THREE.Color();
    }
    water.count = 0;
    for (const { kind, pos } of this.surfaces.values()) {
      const deep = kind === 'deep_water';
      const i = water.count++;
      water.setMatrixAt(i, this.waterMatrix.makeTranslation(pos.x, deep ? 0.17 : 0.08, pos.z));
      water.setColorAt(i, this.waterColor.setHex(deep ? 0x12558c : 0x61c9cd));
    }
    water.instanceMatrix.needsUpdate = true;
    if (water.instanceColor) water.instanceColor.needsUpdate = true;
  }

  /** Nearest dry, passable cell to a point (world position). */
  nearestDry(point) {
    let best = Infinity;
    let target = null;
    for (const row of this.engine.grid) {
      for (const c of row) {
        if (c.surface === TileType.DEEP_WATER || !isTilePassable(c.type)) continue;
        const p = this.engine.gridToWorld(c.row, c.col);
        const d = Math.hypot(p.x - point.x, p.z - point.z);
        if (d < best) {
          best = d;
          target = p;
        }
      }
    }
    return target ? { x: target.x, z: target.z } : null;
  }

  /** Removes forest from a cell. */
  clearCell(cell) {
    const c = this.gridCell(cell, 'world.clear()');
    if (c.type === TileType.FOREST) this.engine.destroyTileCell(c);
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
      h = new EnemyHandle(this, enemy);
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

  /** An enemy was destroyed during a runtime attempt. */
  /**
   * An enemy died: emits `enemy:killed` with the kill as the victory focus (`detonate` explodes
   * it). Returns true when the scenario won on this kill (the victory shot then explodes it).
   */
  enemyKilled(enemy, detonate) {
    this.trackedEnemies.delete(enemy);
    return this.emitWithKillFocus('enemy:killed', { enemy: this.handle(enemy) },
      { x: enemy.x, z: enemy.z, onDetonate: detonate });
  }

  stepTreads() {
    const engine = this.engine;
    for (const enemy of this.trackedEnemies) {
      if (enemy.hp <= 0 || !engine.enemies.includes(enemy)) {
        this.trackedEnemies.delete(enemy);
        continue;
      }
      if (enemy.entryTarget) continue;
      const prev = this.treadPrints.get(enemy);
      if (prev && Math.hypot(prev.x - enemy.x, prev.z - enemy.z) < 1) continue;
      this.treadPrints.set(enemy, { x: enemy.x, z: enemy.z });
      if (!prev) continue;
      const treads = this.treads || this.createTreads();
      const yaw = Math.atan2(enemy.x - prev.x, enemy.z - prev.z);
      for (const side of [-0.48, 0.48]) {
        const matrix = treads.matrix.makeRotationY(yaw);
        matrix.setPosition(enemy.x + side * Math.cos(yaw), 0.065, enemy.z - side * Math.sin(yaw));
        treads.mesh.setMatrixAt(treads.cursor++, matrix);
        treads.mesh.count = Math.max(treads.cursor, treads.mesh.count);
        treads.cursor %= TREAD_PRINTS;
      }
      treads.mesh.instanceMatrix.needsUpdate = true;
    }
  }

  createTreads() {
    const mesh = new THREE.InstancedMesh(
      new THREE.BoxGeometry(0.2, 0.02, 0.68), new THREE.MeshBasicMaterial({ color: 0x899aa7 }), TREAD_PRINTS
    );
    mesh.count = 0;
    mesh.frustumCulled = false;
    this.engine.entityGroup.add(mesh);
    this.treads = { mesh, cursor: 0, matrix: new THREE.Matrix4() };
    return this.treads;
  }

  // ---- Contract state: enemy groups, pad, cargo, controls ----

  /** The attempt's contract state, created on first use with the map's gates. */
  contract() {
    const engine = this.engine;
    if (engine.contractState) return engine.contractState;
    const sector = SECTORS[engine.currentSectorIndex];
    const gates = (sector.entrances || []).map((entrance, idx) => ({
      id: entrance.id || `gate-${idx}`,
      row: entrance.row ?? 0,
      col: entrance.col,
      label: entrance.label || 'NORTH GATE',
    }));
    engine.contractState = createRuntimeContractState({
      id: engine.activeScenario.id,
      name: engine.activeScenario.title,
      gates,
      difficulty: engine.activeMissionDifficulty,
    });
    return engine.contractState;
  }

  setupGroups({ intercepts } = {}) {
    if (!Array.isArray(intercepts) || !intercepts.length) throw new TypeError('groups.setup(): intercepts needs at least one cell');
    for (const c of intercepts) this.gridCell(c, 'groups.setup()');
    this.contract().intercepts = Object.freeze(intercepts.map((c) => Object.freeze({ row: c.row, col: c.col })));
  }

  defineGroup(id, { units, label, assignment = 'bridge_intercept' }) {
    if (!Array.isArray(units) || !units.length) throw new TypeError(`groups.define(${id}): units must be a non-empty array`);
    for (const key of units) {
      if (!(key in EnemyClass)) throw new TypeError(`groups.define(${id}): unknown enemy type "${key}"`);
    }
    if (!GROUP_ASSIGNMENTS.includes(assignment)) throw new TypeError(`groups.define(${id}): unknown assignment "${assignment}"`);
    addContractGroup(this.contract(), id, units, label, assignment);
  }

  queueGroup(id, { near = null, repeatable = false } = {}) {
    const state = this.contract();
    const def = state.groupsCatalog[id];
    if (!def) throw new Error(`groups.queue(): unknown group "${id}"`);
    if (!state.intercepts.length && (def.assignment === 'bridge_intercept' || def.assignment === 'tow_hunt')) {
      throw new Error(`groups.queue(${id}): call groups.setup({ intercepts }) first`);
    }
    if (def.assignment === 'yard_patrol' && !state.containers.length) {
      throw new Error(`groups.queue(${id}): 'yard_patrol' needs cargo.start() first`);
    }
    return queueContractGroup(state, id, near ? { x: near.x, z: near.z } : null, { repeatable: Boolean(repeatable) });
  }

  setLiveCap(n) {
    this.contract().scheduler.maxLiveEnemies = Math.max(0, Math.floor(n));
  }

  setPad(rect, { visible = true } = {}) {
    const engine = this.engine;
    const state = this.contract();
    if (state.deliveryPad) throw new Error('pad.set(): the pad is already set');
    setContractPad(state, rect, (r, c) => engine.gridToWorld(r, c));
    state.padVisible = Boolean(visible);
    if (state.padVisible) {
      engine.contractPadMesh = engine.modelFactory.createDeliveryPadMesh(state.deliveryPad);
      engine.mapGroup.add(engine.contractPadMesh);
    }
  }

  playerOnPad() {
    const engine = this.engine;
    return isOnDeliveryPad(engine.contractState, engine.playerX, engine.playerZ);
  }

  startCargo({ containers, barge = null, hidden = false, extractAfter, decoys = null }) {
    const engine = this.engine;
    const state = this.contract();
    if (state.containers.length) throw new Error('cargo.start(): cargo already started');
    if (!state.deliveryPad) throw new Error('cargo.start(): call pad.set() first');
    addContractCargo(state, containers, {
      real: decoys ? decoys.real : null,
      gridToWorld: (r, c) => engine.gridToWorld(r, c),
    });
    state.cargoHidden = Boolean(hidden);
    state.extractAfter = Number.isInteger(extractAfter) ? extractAfter : decoys ? Infinity : containers.length;
    engine.cargoServices.buildCargoScene(barge);
    if (engine.activeMissionRun) engine.activeMissionRun.cargoTotal = state.requiredDeliveries;
  }

  requireCargo(call) {
    const state = this.engine.contractState;
    if (!state?.containers.length) throw new Error(`${call}: call cargo.start() first`);
    return state;
  }

  revealCargo() {
    this.requireCargo('cargo.reveal()').cargoHidden = false;
  }

  strainCargo(amount) {
    this.requireCargo('cargo.strain()');
    this.engine.cargoServices.onPlayerDamaged(amount);
  }

  cargoStatus() {
    const state = this.requireCargo('cargo.status()');
    const view = this.cargoView;
    view.delivered = state.deliveredCount;
    view.total = state.requiredDeliveries;
    view.towing = Boolean(state.towedId);
    return view;
  }

  eachCargo(fn) {
    const view = this.containerView;
    for (const c of this.requireCargo('cargo.each()').containers) {
      view.id = c.id;
      view.code = c.code;
      view.x = c.x;
      view.z = c.z;
      view.status = c.status;
      fn(view);
    }
  }

  destroyCargo(id) {
    return destroyContainer(this.requireCargo('cargo.destroy()'), String(id));
  }

  revealRealCargo() {
    return revealNearestReal(this.requireCargo('cargo.revealReal()'))?.code ?? null;
  }

  canExtract(state) {
    return state.containers.length > 0 && state.deliveredCount >= state.extractAfter;
  }

  addControl(cell, { label, model = 'beacon' } = {}) {
    if (model !== 'beacon' && model !== 'switch') throw new TypeError(`controls.add(): unknown model "${model}"`);
    this.gridCell(cell, 'controls.add()');
    this.contract();
    const pos = this.point(cell);
    const geometry = model === 'switch'
      ? new THREE.ConeGeometry(0.52, 1.5, 4).rotateX(Math.PI / 2)
      : new THREE.OctahedronGeometry(0.65);
    const lamp = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({ color: CONTROL_COLORS.idle }));
    lamp.position.set(pos.x, 1.8, pos.z);
    this.engine.entityGroup.add(lamp);
    const text = String(label ?? '');
    const control = { row: cell.row, col: cell.col, x: pos.x, z: pos.z, label: text, lamp, mark: { x: pos.x, z: pos.z, label: text, danger: false } };
    control.handle = new ControlHandle(control);
    this.controls.push(control);
    return control.handle;
  }

  /** [F] on a runtime attempt: extract, then a control in reach, then cargo, then the scenario. */
  interact() {
    const engine = this.engine;
    const state = engine.contractState;
    const director = engine.cargoServices;
    const busy = state.towedId || state.hookingId;
    if (!busy && this.canExtract(state) && isOnDeliveryPad(state, engine.playerX, engine.playerZ)) {
      if (!director.isPlayerMoving()) {
        this.emit('cargo:extract', { delivered: state.deliveredCount, total: state.requiredDeliveries });
      }
      return;
    }
    if (!busy) {
      const control = this.controls.find((c) => Math.hypot(c.x - engine.playerX, c.z - engine.playerZ) <= CONTROL_REACH);
      if (control) {
        this.emit('control:use', { control: control.handle });
        return;
      }
    }
    if (state.containers.length) {
      // Hidden cargo swallows the key: there is nothing to hook yet.
      if (!state.cargoHidden) director.interactCargo();
      return;
    }
    this.emit('player:interact', {});
  }

  /** Per-step contract panel: the scenario's telemetry plus controls, extraction line and prompt. */
  composeTelemetry() {
    const engine = this.engine;
    const state = engine.contractState;
    if (engine.status !== GameStatus.PLAYING) return;
    const { lines, marks, action, bearing, cargoRows } = this.telemetry;
    const extract = this.canExtract(state);
    const ready = extract && isOnDeliveryPad(state, engine.playerX, engine.playerZ) && !engine.cargoServices.isPlayerMoving();
    state.telemetry = {
      kind: 'runtime',
      lines: extract ? [...lines, [N_('Extract'), '✓']] : lines,
      marks: this.controls.length ? [...marks, ...this.controls.map((c) => c.mark)] : marks,
      bearing,
      cargoRows,
      action: state.towedId || state.hookingId ? null : ready ? N_('Extract') : action,
    };
  }

  cargoHooked(container) {
    this.emit('cargo:hooked', { id: container.id, code: container.code });
  }

  cargoTrap(container) {
    this.emit('cargo:trap', { id: container.id, code: container.code });
  }

  cargoRevealed(revealed) {
    this.emit('cargo:revealed', {
      real: revealed.filter((c) => c.isReal).map((c) => c.code),
      decoys: revealed.filter((c) => !c.isReal).map((c) => c.code),
    });
  }

  cargoDelivered(container) {
    const state = this.engine.contractState;
    this.emit('cargo:delivered', {
      id: container.id, code: container.code, x: container.x, z: container.z,
      delivered: state.deliveredCount, total: state.requiredDeliveries,
    });
  }

  cargoSnapped() {
    this.emit('cargo:snapped', {});
  }

  // ---- Rail ----

  get ships() { return this.engine.shipController; }

  announceShips() { this.ships.announce(); }

  railTrack({ routes, branches = [] } = {}) {
    if (this.railLayout) throw new Error('rail.track(): the track is already set');
    if (!Array.isArray(routes) || !routes.length) throw new TypeError('rail.track(): routes needs at least one leg');
    if (!Array.isArray(branches) || branches.length >= routes.length) throw new TypeError('rail.track(): one branch per junction at most');
    const engine = this.engine;
    this.railLayout = { routes, branches };
    engine.trainController.replaceTracks([buildContractTrack(this.railLayout, [])], SECTORS[engine.currentSectorIndex]);
  }

  railTrain() {
    if (!this.railLayout) throw new Error('rail.train(): call rail.track() first');
    const train = this.engine.trainController.trains[0];
    if (!train) throw new Error('rail.train(): the map has no train');
    return new TrainHandle(this, train);
  }

  // ---- Effects and markers ----

  sparks(point, color, count) {
    this.engine.spawnSparks(point.x, point.y ?? 0.6, point.z, color, count);
  }

  smoke(point) {
    this.engine.fx.damageSmoke?.(point.x, 0.8, point.z);
  }

  weather(kind) {
    if (kind !== 'snow') throw new TypeError(`fx.weather(): unknown weather "${kind}"`);
    if (this.snow) return;
    // Snowfall thickens the haze (the sector load resets the fog).
    if (this.engine.scene.fog) this.engine.scene.fog.density = 0.02;
    const flakes = new Float32Array((this.engine.isSoftwareGl ? 360 : 1800) * 3);
    for (let i = 0; i < flakes.length; i += 3) {
      flakes[i] = Math.random() * 86 - 43;
      flakes[i + 1] = Math.random() * 16;
      flakes[i + 2] = Math.random() * 86 - 43;
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(flakes, 3));
    const snow = new THREE.Points(geometry, new THREE.PointsMaterial({
      color: 0xf0faff, size: 0.1, opacity: 0.8, transparent: true, depthWrite: false,
    }));
    snow.frustumCulled = false;
    this.engine.entityGroup.add(snow);
    this.snow = geometry.attributes.position;
  }

  stepSnow(dt) {
    const flakes = this.snow.array;
    for (let i = 0; i < flakes.length; i += 3) {
      flakes[i] += dt * 2.8;
      flakes[i + 1] -= dt * 3.4;
      if (flakes[i] > 43) flakes[i] -= 86;
      if (flakes[i + 1] < 0) flakes[i + 1] += 16;
    }
    this.snow.needsUpdate = true;
  }

  /** A scorched debris fan trailing south of a cell. */
  wreck(cell) {
    const at = this.point(cell);
    const scrap = new THREE.InstancedMesh(
      new THREE.BoxGeometry(1, 1, 1), new THREE.MeshStandardMaterial({ color: 0x384453 }), 18
    );
    const part = new THREE.Object3D();
    for (let i = 0; i < 18; i++) {
      part.position.set(at.x + i * 0.5 + Math.sin(i * 7), 0.24, at.z + i);
      part.rotation.y = i * 1.7;
      part.scale.set(i < 3 ? 3 : 0.65, i < 3 ? 0.7 : 0.3, 0.5);
      part.updateMatrix();
      scrap.setMatrixAt(i, part.matrix);
    }
    this.engine.entityGroup.add(scrap);
  }

  addMarker(kind, point) {
    if (kind !== 'pod') throw new TypeError(`markers.add(): unknown marker "${kind}"`);
    const mesh = this.engine.modelFactory.createTowContainerMesh('X');
    mesh.scale.setScalar(0.45);
    mesh.position.set(point.x, 0, point.z);
    this.engine.entityGroup.add(mesh);
    return new MarkerHandle(mesh);
  }

  // ---- HUD, audio, objectives ----

  // ---- Waves, input, air support, run economy, base, statistics (Phase 5) ----

  startWave(spec) {
    return this.engine.waveDirector.start(spec);
  }

  preloadWave(types) {
    return this.engine.waveDirector.preload(types);
  }

  waveStatus() {
    return this.engine.waveDirector.status();
  }

  setWavePanel(panel) {
    this.wavePanel = panel ? { ...panel } : null;
  }

  /** `hud.survival`: the scenario's panel plus live hostile counts and the run's record summary. */
  wavePanelSnapshot() {
    const panel = this.wavePanel;
    if (!panel) return null;
    const e = this.engine;
    const live = e.enemies.length;
    const toSpawn = e.enemiesRemainingToSpawn || 0;
    const bossPending = panel.isBossWave && toSpawn === 0 && live === 0 ? 1 : 0;
    return {
      ...panel,
      hostilesRemaining: live + toSpawn + bossPending,
      recordSummary: e.lastSettlementSummary?.survivalRecord ?? null,
    };
  }

  enableInput(name) {
    if (name !== 'call-wave') throw new TypeError(`input.enable(): unknown input "${name}"`);
    this.callWaveEnabled = true;
  }

  /** [N] or the HUD button: emits `input:call-wave` while enabled and playing. */
  callWave() {
    if (!this.callWaveEnabled || this.engine.status !== GameStatus.PLAYING) return false;
    this.emit('input:call-wave', {});
    return true;
  }

  airRaid() {
    this.engine.helicopterController?.configureRaid?.({ enabled: true, firstDelaySec: 0, repeatIntervalSec: 0, maxRaids: 1 });
  }

  airDrop({ repairKits = 0, smoke = 1 } = {}) {
    const e = this.engine;
    const shells = e.getHqBonuses?.()?.airdropShells ?? 0;
    e.powerupsController?.spawnAirDrop({ shells, repairKits, smoke });
  }

  /** Temporary match credits (the run garage); never the career save. */
  grantCredits(amount) {
    const n = Math.floor(Number(amount));
    if (!Number.isFinite(n) || n < 0) throw new TypeError('economy.grant(): `amount` must be a non-negative number');
    return n > 0 ? this.engine.addBattleCredits(n) : 0;
  }

  reinforceBase(material) {
    if (material !== 'concrete') throw new TypeError(`world.reinforceBase(): unknown material "${material}"`);
    if (this.engine.baseAlive) this.engine.setBasePerimeterMaterial(TileType.CONCRETE);
  }

  setStats(stats) {
    this.stats = { ...stats };
  }

  showBanner(text, seconds, params = null) {
    let shown = params;
    if (params) {
      shown = {};
      for (const [key, value] of Object.entries(params)) shown[key] = typeof value === 'string' ? t(value) : value;
    }
    this.engine.setStatusBanner(t(text, shown), seconds);
  }

  setTelemetry({ lines = [], marks = [], action = null, bearing = null, cargoRows = true } = {}) {
    this.telemetry = { lines, marks, action, bearing, cargoRows: cargoRows !== false };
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
    if (amount > 0) engine.cargoServices.creditPayout(amount);
    return amount;
  }

  startEncounters() {
    const engine = this.engine;
    engine.enemySpawner.startSectorEncounters(
      SECTORS[engine.currentSectorIndex], engine.activeMissionDifficulty, engine.effectiveMaxConcurrentEnemies
    );
  }

  // ---- Map rules, encounter status, sector boss, victory focus (Phase 6) ----

  /** The map's resolved rules for `ctx.map.rules()`, built once per attempt. */
  mapRules() {
    if (this._mapRules) return this._mapRules;
    const engine = this.engine;
    const rules = engine.activeMapRules || {};
    const sector = SECTORS[engine.currentSectorIndex];
    this._mapRules = Object.freeze({
      mode: rules.gameMode,
      clearToWin: Boolean(rules.victoryOnAllEnemiesDestroyed) && !rules.disableVictory,
      baseToWin: Boolean(rules.victoryOnEnemyBaseDestroyed && rules.hasEnemyFortifiedBase) && !rules.disableVictory,
      bossOnClear: Boolean(rules.spawnSectorBossOnClear),
      defeatOnBaseLoss: Boolean(rules.defeatOnBaseLoss) && !rules.disableDefeat,
      requiredTrains: (sector?.trains || []).filter((train) => train.requiredForVictory).length,
      // Every map mode defines both banners (game/mapRules.js).
      victoryBanner: rules.victoryBanner,
      baseLostBanner: rules.baseLostBanner,
      name: sector?.name || '',
    });
    return this._mapRules;
  }

  encountersStatus() {
    const engine = this.engine;
    const view = (this._encounterView ||= {});
    const sequence = SECTORS[engine.currentSectorIndex]?.bossSequence;
    const stages = Array.isArray(sequence) ? sequence.length : 0;
    view.toSpawn = engine.enemiesRemainingToSpawn || 0;
    view.live = engine.enemies.length;
    view.bossSpawned = Boolean(engine.bossSpawned || engine.bossSequenceStarted);
    view.bossAlive = engine.enemies.some((enemy) => enemy.isBoss);
    view.bossStagesLeft = stages && engine.bossSequenceStarted
      ? Math.max(0, stages - (engine.bossStageIndex || 0) - 1)
      : stages;
    return view;
  }

  spawnBoss() {
    this.engine.spawnSectorBoss();
  }

  /**
   * Emits a kill-type event (`enemy:killed`, `enemyBase:destroyed`) with the kill as the victory
   * focus: if the scenario wins inside a handler, the victory shot explodes it; otherwise
   * `detonate` runs at once. Returns true when the scenario won on this kill.
   */
  emitWithKillFocus(type, payload, focus) {
    this.killFocus = focus;
    try {
      this.emit(type, payload);
    } finally {
      this.killFocus = null;
    }
    if (this.engine.status === GameStatus.VICTORY) return true;
    focus.onDetonate?.();
    return false;
  }
}
