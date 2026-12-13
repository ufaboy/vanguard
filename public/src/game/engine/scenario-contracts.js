/** Scenario services for contract groups, cargo, controls and the contract HUD. */
import * as THREE from 'three';
import { N_ } from '../../i18n/index.js';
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
import { SECTORS } from '../levels.js';
import { EnemyClass, GameStatus } from '../types.js';

/** [F] reaches a control within this distance (world units). */
const CONTROL_REACH = 3.4;
const CONTROL_COLORS = { idle: 0x37ffad, active: 0x26bcff, danger: 0xff3030 };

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
export class ScenarioContracts {
  constructor(host) {
    this.host = host;
    this.engine = host.engine;
    this.cargoView = { delivered: 0, total: 0, towing: false };
    this.containerView = { id: '', code: '', x: 0, z: 0, status: '' };
  }

  reset() {
    this.telemetry = { lines: [], marks: [], action: null, bearing: null, cargoRows: true };
    this.controls = [];
  }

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
    for (const c of intercepts) this.host.gridCell(c, 'groups.setup()');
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
    this.host.gridCell(cell, 'controls.add()');
    this.contract();
    const pos = this.host.point(cell);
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
        this.host.emit('cargo:extract', { delivered: state.deliveredCount, total: state.requiredDeliveries });
      }
      return;
    }
    if (!busy) {
      const control = this.controls.find((c) => Math.hypot(c.x - engine.playerX, c.z - engine.playerZ) <= CONTROL_REACH);
      if (control) {
        this.host.emit('control:use', { control: control.handle });
        return;
      }
    }
    if (state.containers.length) {
      // Hidden cargo swallows the key: there is nothing to hook yet.
      if (!state.cargoHidden) director.interactCargo();
      return;
    }
    this.host.emit('player:interact', {});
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
    this.host.emit('cargo:hooked', { id: container.id, code: container.code });
  }

  cargoTrap(container) {
    this.host.emit('cargo:trap', { id: container.id, code: container.code });
  }

  cargoRevealed(revealed) {
    this.host.emit('cargo:revealed', {
      real: revealed.filter((c) => c.isReal).map((c) => c.code),
      decoys: revealed.filter((c) => !c.isReal).map((c) => c.code),
    });
  }

  cargoDelivered(container) {
    const state = this.engine.contractState;
    this.host.emit('cargo:delivered', {
      id: container.id, code: container.code, x: container.x, z: container.z,
      delivered: state.deliveredCount, total: state.requiredDeliveries,
    });
  }

  cargoSnapped() {
    this.host.emit('cargo:snapped', {});
  }

  setTelemetry({ lines = [], marks = [], action = null, bearing = null, cargoRows = true } = {}) {
    this.telemetry = { lines, marks, action, bearing, cargoRows: cargoRows !== false };
  }
}
