/**
 * Contract services (pure, no rendering): containers, hook, tow, cable and delivery pad, and the
 * gate-and-packet enemy scheduler. Contract scenarios (scenarios/contracts/) drive them through
 * the Scenario API; scenario-host.js owns the per-attempt state built here.
 * - Cargo identity: with decoys, `real` of the containers are real (weighted random per
 *   attempt); the rest are booby-trapped decoys. The scan pulse, the recon drone and
 *   `revealNearestReal` reveal them. Without decoys every container is real.
 * - Towing: stop within HOOK_RANGE_CELLS, hold [F] for HOOK_SEC; a towed container follows
 *   the tank's trail on a cable. A decoy explodes when the hook completes.
 * - Cable strain: heavy damage within SNAP_WINDOW_SEC or an enemy blast on the container
 *   snaps the cable; the container drops where it is and can be hooked again.
 * - Delivery: hold still on the pad for DELIVER_SEC while towing.
 * - Finite encounter scheduler: gate warning, packets, live cap, post-delivery pause.
 * Payment and win rules belong to the scenarios and sim/progression.js.
 */

import { GRID_SIZE, TILE_SIZE } from '../game/constants.js';
import {
  DEFAULT_DIFFICULTY,
  normalizeDifficulty,
  resolveMaxConcurrent,
  scaleRegularEnemyList,
  scaleSpawnInterval,
} from '../game/difficulty.js';
import { EnemyClass } from '../game/vehicles/tanks.js';
import { N_ } from '../i18n/index.js';

export const CARGO_STATUS = Object.freeze({
  AVAILABLE: 'available',
  HOOKING: 'hooking',
  TOWED: 'towed',
  DELIVERED: 'delivered',
  DESTROYED: 'destroyed',
});

const CARGO_INTEL = Object.freeze({
  UNKNOWN: 'unknown',
  REAL: 'real',
  DECOY: 'decoy',
});

export const CONTRACT_CONFIG = Object.freeze({
  STARTING_CREDITS: 500,
});

export const CONTRACT_TUNING = Object.freeze({
  HOOK_SEC: 2.0,
  HOOK_RANGE_CELLS: 1.5,
  DELIVER_SEC: 2.0,
  SCAN_RADIUS_CELLS: 6,
  SCAN_COOLDOWN_SEC: 20,
  /** Cable length between the tank centre and the container centre, in cells. */
  TOW_CABLE_CELLS: 1.3,
  TOW_SPEED_MULT: 0.7,
  TOW_TURN_MULT: 0.75,
  /** Damage to tank + container within SNAP_WINDOW_SEC, as a share of player max HP, that snaps the cable. */
  SNAP_DAMAGE_RATIO: 0.3,
  SNAP_WINDOW_SEC: 5,
  /** World radius in which enemy shells hit the towed container instead of passing it. */
  CONTAINER_HIT_RADIUS: 0.85,
  TRAP_DAMAGE_RATIO: 0.35,
  TRAP_STUN_SEC: 1.5,
  TRAP_RADIUS_CELLS: 2,
  GATE_WARNING_SEC: 6,
  PACKET_INTERVAL_SEC: 4,
  POST_DELIVERY_PAUSE_SEC: 8,
  MAX_PACKET_SIZE: 2,
  MAX_LIVE_ENEMIES: 6,
});

/** Contracts listed in the contract menu (the scenarios hold their rules). */
export const CONTRACTS_CATALOG = Object.freeze([
  { id: 'contract-last-cargo', name: N_('Last Cargo'), code: 'CONTRACT-01 // RECON & TOW RAID' },
  { id: 'contract-italian-job', name: N_('The Italian Job'), code: 'CONTRACT-08' },
  { id: 'contract-dead-mans-train', name: N_('Dead Man’s Train'), code: 'CONTRACT-09' },
  { id: 'contract-the-flood', name: N_('The Flood'), code: 'CONTRACT-10' },
  { id: 'contract-black-box', name: N_('Black Box'), code: 'CONTRACT-11' },
]);

/** Enemy group routes (`buildUnitAssignment`). */
export const GROUP_ASSIGNMENTS = Object.freeze(['bridge_intercept', 'yard_patrol', 'tow_hunt', 'alarm_search']);

const CONTAINER_CODES = 'ABCDEFGHJK';

const cellZone = (cell) => ({ row: Math.floor(cell.row / 6), col: Math.floor(cell.col / 6) });
const cellDist = (a, b) => Math.hypot(a.row - b.row, a.col - b.col);
const HALF_ARENA = (GRID_SIZE * TILE_SIZE) / 2;
/** Grid cell under a world position (row from z, col from x). */
const worldCell = (x, z) => ({
  row: Math.max(0, Math.min(GRID_SIZE - 1, Math.floor((z + HALF_ARENA) / TILE_SIZE))),
  col: Math.max(0, Math.min(GRID_SIZE - 1, Math.floor((x + HALF_ARENA) / TILE_SIZE))),
});

/** Picks `count` distinct indices, weighted by `weights` (non-positive weights count as 1). */
function pickWeighted(weights, count, rng) {
  const pool = weights.map((w, idx) => ({ idx, w: w > 0 ? w : 1 }));
  const picked = [];
  while (picked.length < count && pool.length > 0) {
    const total = pool.reduce((sum, item) => sum + item.w, 0);
    let roll = rng() * total;
    let chosen = pool.length - 1;
    for (let i = 0; i < pool.length; i++) {
      roll -= pool[i].w;
      if (roll <= 0) {
        chosen = i;
        break;
      }
    }
    picked.push(pool[chosen].idx);
    pool.splice(chosen, 1);
  }
  return picked;
}

const unitCount = (group) => group.packets.reduce((n, packet) => n + packet.length, 0);

function scaleContractGroup(group, difficulty) {
  const flatUnits = group.packets.flat();
  const scaledUnits = scaleRegularEnemyList(flatUnits, difficulty);
  if (scaledUnits.length === flatUnits.length) return group;
  return { ...group, packets: chunk(scaledUnits, Math.max(2, group.packets[0]?.length || 2)) };
}

/**
 * Fresh per-attempt contract state with no groups, pad or cargo yet. `gates` are the map
 * entrances `{ id, row, col, label }`.
 */
export function createRuntimeContractState({ id, name, gates, difficulty = DEFAULT_DIFFICULTY }) {
  const normalizedDifficulty = normalizeDifficulty(difficulty);
  return {
    contractId: id,
    kind: 'runtime',
    name,
    code: '',
    groupsCatalog: {},
    gates,
    intercepts: [],
    containers: [],
    decoys: false,
    requiredDeliveries: 0,
    extractAfter: Infinity,
    towedId: null,
    hookingId: null,
    deliverProgress: 0,
    deliveredCount: 0,
    completed: false,
    scanCooldown: 0,
    stunTimer: 0,
    strain: [],
    trail: [],
    cargoHidden: false,
    manifest: { recovered: false },
    deliveryPad: null,
    padVisible: false,
    telemetry: { kind: 'runtime', lines: [], marks: [], action: null, bearing: null, cargoRows: true },
    scheduler: {
      difficulty: normalizedDifficulty,
      maxLiveEnemies: resolveMaxConcurrent(CONTRACT_TUNING.MAX_LIVE_ENEMIES, normalizedDifficulty, { isContract: true }),
      packetIntervalSec: scaleSpawnInterval(CONTRACT_TUNING.PACKET_INTERVAL_SEC, normalizedDifficulty),
      triggered: [],
      queue: [],
      postDeliveryPause: 0,
      totalBudget: 0,
      authoredBudget: 0,
      totalSpawned: 0,
      waitingAtCap: false,
    },
  };
}

/** Adds an enemy group from enemy class keys, scaled by the attempt's difficulty. */
export function addContractGroup(state, id, unitKeys, label, assignment = 'bridge_intercept') {
  const group = scaleContractGroup(
    { id, label, assignment, authoredCount: unitKeys.length, packets: [unitKeys.map((key) => EnemyClass[key])] },
    state.scheduler.difficulty
  );
  const previous = state.groupsCatalog[id];
  state.groupsCatalog[id] = group;
  state.scheduler.authoredBudget += unitKeys.length - (previous?.authoredCount ?? 0);
  state.scheduler.totalBudget += unitCount(group) - (previous ? unitCount(previous) : 0);
}

/** Sets the delivery pad from a cell rectangle `{ rowMin, rowMax, colMin, colMax }`. */
export function setContractPad(state, pad, gridToWorld) {
  if (!pad || ![pad.rowMin, pad.rowMax, pad.colMin, pad.colMax].every(Number.isInteger)) {
    throw new TypeError('pad needs integer rowMin/rowMax/colMin/colMax');
  }
  const a = gridToWorld(pad.rowMin, pad.colMin);
  const b = gridToWorld(pad.rowMax, pad.colMax);
  const half = TILE_SIZE / 2;
  state.deliveryPad = {
    rowMin: pad.rowMin, rowMax: pad.rowMax, colMin: pad.colMin, colMax: pad.colMax,
    minX: Math.min(a.x, b.x) - half,
    maxX: Math.max(a.x, b.x) + half,
    minZ: Math.min(a.z, b.z) - half,
    maxZ: Math.max(a.z, b.z) + half,
    centerX: (a.x + b.x) / 2,
    centerZ: (a.z + b.z) / 2,
  };
}

/**
 * Places the containers. `spots` are `{ row, col, id?, realWeight? }`; with `real` set, that
 * many are picked as real (weighted by `realWeight`) and the rest are unknown decoys.
 */
export function addContractCargo(state, spots, { real = null, gridToWorld, rng = Math.random }) {
  if (!Array.isArray(spots) || !spots.length) throw new TypeError('cargo needs at least one container');
  for (const [idx, spot] of spots.entries()) {
    if (!Number.isInteger(spot.row) || !Number.isInteger(spot.col)) throw new TypeError(`container ${idx} needs integer row/col`);
  }
  if (real !== null && !(Number.isInteger(real) && real > 0 && real < spots.length)) {
    throw new RangeError('decoys.real must be a positive integer below the container count');
  }
  const realIdx = real === null ? null : new Set(pickWeighted(spots.map((c) => Number(c.realWeight ?? 1)), real, rng));
  state.decoys = real !== null;
  state.requiredDeliveries = real ?? spots.length;
  state.containers = spots.map((def, idx) => {
    const pos = gridToWorld(def.row, def.col);
    const isReal = !realIdx || realIdx.has(idx);
    return {
      id: def.id || `cargo-${idx + 1}`,
      code: CONTAINER_CODES[idx] || String(idx + 1),
      homeRow: def.row,
      homeCol: def.col,
      x: pos.x,
      z: pos.z,
      heading: 0,
      isReal,
      intel: realIdx ? CARGO_INTEL.UNKNOWN : CARGO_INTEL.REAL,
      status: CARGO_STATUS.AVAILABLE,
      progress: 0,
    };
  });
}

export function getTowedContainer(state) {
  return state?.towedId ? state.containers.find((c) => c.id === state.towedId) || null : null;
}

function getHookingContainer(state) {
  return state?.hookingId ? state.containers.find((c) => c.id === state.hookingId) || null : null;
}

export function isOnDeliveryPad(state, x, z) {
  const pad = state?.deliveryPad;
  return Boolean(pad && x >= pad.minX && x <= pad.maxX && z >= pad.minZ && z <= pad.maxZ);
}

/** Nearest hookable container within hook range, or null. */
function findHookableContainer(state, x, z) {
  if (!state || state.towedId || state.cargoHidden) return null;
  const maxDist = CONTRACT_TUNING.HOOK_RANGE_CELLS * TILE_SIZE;
  let best = null;
  let bestDist = Infinity;
  for (const c of state.containers) {
    if (c.status !== CARGO_STATUS.AVAILABLE && c.status !== CARGO_STATUS.HOOKING) continue;
    const d = Math.hypot(x - c.x, z - c.z);
    if (d <= maxDist && d < bestDist) {
      best = c;
      bestDist = d;
    }
  }
  return best;
}

/** Marks a container's real / decoy identity as known. Returns true when it was unknown. */
function revealContainer(c) {
  if (!c || c.intel !== CARGO_INTEL.UNKNOWN) return false;
  c.intel = c.isReal ? CARGO_INTEL.REAL : CARGO_INTEL.DECOY;
  return true;
}

/** Reveals every container inside `radius` of (x, z). Returns the newly revealed containers. */
function revealContainersInRadius(state, x, z, radius) {
  const revealed = [];
  for (const c of state?.containers || []) {
    if (c.status === CARGO_STATUS.DELIVERED || c.status === CARGO_STATUS.DESTROYED) continue;
    if (Math.hypot(c.x - x, c.z - z) <= radius && revealContainer(c)) revealed.push(c);
  }
  return revealed;
}

/** Reveals containers whose position passes `isRevealed(x, z)` (recon drone footprint). */
export function revealContainersWhere(state, isRevealed) {
  const revealed = [];
  for (const c of state?.containers || []) {
    if (c.intel !== CARGO_INTEL.UNKNOWN || c.status === CARGO_STATUS.DESTROYED) continue;
    if (isRevealed(c.x, c.z) && revealContainer(c)) revealed.push(c);
  }
  return revealed;
}

/** Fires the scan pulse. Returns { fired, revealed, cooldown }. */
export function fireScanPulse(state, x, z) {
  if (!state || state.completed) return { fired: false, revealed: [], cooldown: 0 };
  if (state.scanCooldown > 0) return { fired: false, revealed: [], cooldown: state.scanCooldown };
  state.scanCooldown = CONTRACT_TUNING.SCAN_COOLDOWN_SEC;
  const revealed = revealContainersInRadius(
    state,
    x,
    z,
    CONTRACT_TUNING.SCAN_RADIUS_CELLS * TILE_SIZE
  );
  return { fired: true, revealed, cooldown: state.scanCooldown };
}

/**
 * Reveals the unknown real container nearest the pad (the one the player most needs) and marks
 * the manifest as recovered for the HUD. Returns the container or null.
 */
export function revealNearestReal(state) {
  state.manifest.recovered = true;
  const pad = state.deliveryPad;
  const hidden = state.containers
    .filter((c) => c.isReal && c.intel === CARGO_INTEL.UNKNOWN && c.status === CARGO_STATUS.AVAILABLE)
    .sort((a, b) => Math.hypot(a.x - pad.centerX, a.z - pad.centerZ) - Math.hypot(b.x - pad.centerX, b.z - pad.centerZ));
  const target = hidden[0] || null;
  if (target) revealContainer(target);
  return target;
}

/** Loses a container (it is gone for this attempt). */
export function destroyContainer(state, id) {
  const c = state.containers.find((item) => item.id === id);
  if (!c || c.status === CARGO_STATUS.DELIVERED || c.status === CARGO_STATUS.DESTROYED) return false;
  if (state.towedId === id) releaseTowedContainer(state);
  if (state.hookingId === id) state.hookingId = null;
  c.status = CARGO_STATUS.DESTROYED;
  c.progress = 0;
  return true;
}

/** [F]: hooks a nearby container (starts the hold) or releases the towed one. */
export function interactContainer(state, { x, z, isMoving }) {
  if (!state || state.completed) return { action: 'none' };
  const towed = getTowedContainer(state);
  if (towed) {
    releaseTowedContainer(state);
    return { action: 'released', container: towed };
  }
  const target = findHookableContainer(state, x, z);
  if (!target) return { action: 'none', reason: 'no_container' };
  if (isMoving) return { action: 'none', reason: 'moving' };
  if (target.status === CARGO_STATUS.HOOKING) return { action: 'hooking', container: target };
  target.status = CARGO_STATUS.HOOKING;
  target.progress = 0;
  state.hookingId = target.id;
  return { action: 'hooking', container: target };
}

/** Drops the towed container where it stands. */
export function releaseTowedContainer(state) {
  const towed = getTowedContainer(state);
  if (!towed) return null;
  towed.status = CARGO_STATUS.AVAILABLE;
  towed.progress = 0;
  state.towedId = null;
  state.deliverProgress = 0;
  state.trail.length = 0;
  state.strain.length = 0;
  return towed;
}

/** Records damage that loads the cable (tank or container hit). Returns true when the cable snaps. */
export function addCableStrain(state, amount, elapsedSec, playerMaxHp) {
  if (!state?.towedId || !(amount > 0)) return false;
  state.strain.push({ t: elapsedSec, amount });
  const since = elapsedSec - CONTRACT_TUNING.SNAP_WINDOW_SEC;
  while (state.strain.length && state.strain[0].t < since) state.strain.shift();
  const total = state.strain.reduce((sum, s) => sum + s.amount, 0);
  return total >= playerMaxHp * CONTRACT_TUNING.SNAP_DAMAGE_RATIO;
}

/** Movement modifiers applied to the player tank by the contract. */
export function getContractMovementModifiers(state) {
  return {
    speedMultiplier: state?.towedId ? CONTRACT_TUNING.TOW_SPEED_MULT : 1,
    turnMultiplier: state?.towedId ? CONTRACT_TUNING.TOW_TURN_MULT : 1,
    stunned: (state?.stunTimer ?? 0) > 0,
  };
}

/**
 * Moves the towed container along the tank's trail: the cable stays slack while the tank is
 * closer than the cable length, otherwise the container advances along the recorded path.
 * Following the path the tank actually drove keeps the container out of walls and water.
 */
function stepTow(state, x, z) {
  const towed = getTowedContainer(state);
  if (!towed) return;
  const trail = state.trail;
  const last = trail.at(-1);
  if (!last || Math.hypot(last.x - x, last.z - z) >= 0.25) trail.push({ x, z });
  const cable = CONTRACT_TUNING.TOW_CABLE_CELLS * TILE_SIZE;
  let excess = Math.hypot(towed.x - x, towed.z - z) - cable;
  while (excess > 0.001 && trail.length > 0) {
    const next = trail[0];
    const dx = next.x - towed.x;
    const dz = next.z - towed.z;
    const seg = Math.hypot(dx, dz);
    if (seg <= excess) {
      towed.x = next.x;
      towed.z = next.z;
      if (seg > 0.01) towed.heading = Math.atan2(dx, dz);
      trail.shift();
      excess = Math.hypot(towed.x - x, towed.z - z) - cable;
      continue;
    }
    towed.x += (dx / seg) * excess;
    towed.z += (dz / seg) * excess;
    towed.heading = Math.atan2(dx, dz);
    break;
  }
}

/**
 * Steps hooking, towing, delivery and timers. Returns the discrete events of this step:
 * hookCancelled, hooked (real), trapTriggered (decoy), delivered.
 */
export function stepContract(state, dt, { playerX, playerZ, isMoving }) {
  const events = {
    hookCancelled: null,
    hooked: null,
    trapTriggered: null,
    delivered: null,
  };
  if (!state || dt <= 0 || state.completed) return events;
  state.scanCooldown = Math.max(0, state.scanCooldown - dt);
  state.stunTimer = Math.max(0, state.stunTimer - dt);

  const hooking = getHookingContainer(state);
  if (hooking) {
    const inRange =
      Math.hypot(playerX - hooking.x, playerZ - hooking.z) <=
      CONTRACT_TUNING.HOOK_RANGE_CELLS * TILE_SIZE;
    if (isMoving || !inRange || hooking.status !== CARGO_STATUS.HOOKING) {
      if (hooking.status === CARGO_STATUS.HOOKING) hooking.status = CARGO_STATUS.AVAILABLE;
      hooking.progress = 0;
      state.hookingId = null;
      events.hookCancelled = hooking;
    } else {
      hooking.progress = Math.min(CONTRACT_TUNING.HOOK_SEC, hooking.progress + dt);
      if (hooking.progress >= CONTRACT_TUNING.HOOK_SEC) {
        hooking.progress = 0;
        state.hookingId = null;
        if (hooking.isReal) {
          hooking.status = CARGO_STATUS.TOWED;
          revealContainer(hooking);
          state.towedId = hooking.id;
          state.trail.length = 0;
          state.strain.length = 0;
          events.hooked = hooking;
        } else {
          hooking.status = CARGO_STATUS.DESTROYED;
          revealContainer(hooking);
          state.stunTimer = CONTRACT_TUNING.TRAP_STUN_SEC;
          events.trapTriggered = hooking;
        }
      }
    }
  }

  const towed = getTowedContainer(state);
  if (towed) {
    stepTow(state, playerX, playerZ);
    if (isOnDeliveryPad(state, playerX, playerZ) && !isMoving) {
      state.deliverProgress = Math.min(CONTRACT_TUNING.DELIVER_SEC, state.deliverProgress + dt);
      if (state.deliverProgress >= CONTRACT_TUNING.DELIVER_SEC) {
        towed.status = CARGO_STATUS.DELIVERED;
        state.towedId = null;
        state.deliverProgress = 0;
        state.trail.length = 0;
        state.strain.length = 0;
        state.deliveredCount++;
        state.scheduler.postDeliveryPause = CONTRACT_TUNING.POST_DELIVERY_PAUSE_SEC;
        events.delivered = towed;
      }
    } else if (!isOnDeliveryPad(state, playerX, playerZ)) {
      state.deliverProgress = 0;
    }
  }
  return events;
}

/** Splits a list into packets of at most `size`. */
function chunk(list, size) {
  const out = [];
  for (let i = 0; i < list.length; i += size) out.push(list.slice(i, i + size));
  return out;
}

/** Gate (map entrance) nearest a cell. */
function nearestGate(state, cell) {
  let best = state.gates[0];
  for (const gate of state.gates) {
    if (Math.abs(gate.col - cell.col) < Math.abs(best.col - cell.col)) best = gate;
  }
  return best;
}

/** Queues an enemy group. Non-repeatable groups queue at most once. Returns true when queued. */
export function queueContractGroup(state, groupId, contextContainer = null, { repeatable = false } = {}) {
  const sched = state.scheduler;
  const def = state.groupsCatalog[groupId];
  if (!def) return false;
  const repeat = sched.triggered.includes(groupId);
  if (!repeatable && repeat) return false;
  // A repeated group adds its units to the attempt's spawn budget.
  if (repeat) sched.totalBudget += unitCount(def);
  sched.triggered.push(groupId);
  const context = contextContainer ? worldCell(contextContainer.x, contextContainer.z) : null;
  const isOpening = groupId === 'G0';
  sched.queue.push({
    id: groupId,
    label: def.label,
    assignment: def.assignment,
    context,
    primaryGateId: context ? nearestGate(state, context).id : state.gates[0].id,
    warningTimer: isOpening ? 0 : CONTRACT_TUNING.GATE_WARNING_SEC,
    warned: isOpening,
    packets: def.packets.flatMap((p) => chunk([...p], isOpening ? 3 : CONTRACT_TUNING.MAX_PACKET_SIZE)),
    packetCursor: 0,
    unitCursor: 0,
    unitIndex: 0,
    packetCooldown: 0,
    completed: false,
  });
  return true;
}

/** Builds the patrol route, gate and home zone of one spawned unit. */
function buildUnitAssignment(state, group, unitType, unitIndex) {
  const gates = state.gates;
  const intercepts = state.intercepts;
  const entry = (gate) => ({ row: Math.min(gate.row + 3, 39), col: gate.col });

  if (group.assignment === 'yard_patrol') {
    const gate = gates[unitIndex % gates.length];
    const spots = [...state.containers]
      .sort((a, b) => cellDist({ row: a.homeRow, col: a.homeCol }, gate) - cellDist({ row: b.homeRow, col: b.homeCol }, gate))
      .slice(unitIndex % 2, (unitIndex % 2) + 3)
      .map((c) => ({ row: c.homeRow, col: c.homeCol }));
    const route = [entry(gate), ...spots];
    return { gateId: gate.id, patrolRoute: route, homeZone: cellZone(route.at(-1)) };
  }

  if (group.assignment === 'tow_hunt' || group.assignment === 'alarm_search') {
    const target = group.context || entry(gates[0]);
    const gate = unitIndex % 2 === 0 ? nearestGate(state, target) : gates[(gates.indexOf(nearestGate(state, target)) + 1) % gates.length];
    const route = [entry(gate), { ...target }];
    if (group.assignment === 'tow_hunt') {
      const towardBarge = [...intercepts].sort((a, b) => cellDist(a, target) - cellDist(b, target))[unitIndex % intercepts.length];
      route.push({ ...towardBarge });
    }
    return { gateId: gate.id, patrolRoute: route, homeZone: cellZone(route.at(-1)), alarmTarget: { ...target } };
  }

  // bridge_intercept: spread units over the crossings between the yards and the barge.
  const cross = intercepts[(unitIndex + (group.id === 'G3' ? 1 : 0)) % intercepts.length];
  const gate = group.id === 'G0' ? gates[unitIndex % gates.length] : nearestGate(state, cross);
  const route = [entry(gate), { ...cross }];
  return { gateId: gate.id, patrolRoute: route, homeZone: cellZone(cross) };
}

/**
 * Steps the finite encounter scheduler: gate warning, post-delivery admission pause, packets
 * of at most MAX_PACKET_SIZE (the opening group enters in packets of 3) and the live cap.
 * `trySpawnUnit(unitType, assignment, group)` returns true when the unit entered.
 */
export function stepContractScheduler(state, dt, liveEnemyCount, trySpawnUnit, onGateWarning = null) {
  const sched = state?.scheduler;
  if (!sched || dt <= 0) return;
  sched.postDeliveryPause = Math.max(0, sched.postDeliveryPause - dt);

  for (const group of sched.queue) {
    if (group.completed) continue;
    group.packetCooldown = Math.max(0, group.packetCooldown - dt);
    if (!group.warned) {
      if (sched.postDeliveryPause > group.warningTimer) continue;
      group.warned = true;
      onGateWarning?.(group);
    }
    group.warningTimer = Math.max(0, group.warningTimer - dt);
  }

  const maxLiveEnemies = sched.maxLiveEnemies ?? CONTRACT_TUNING.MAX_LIVE_ENEMIES;
  const packetIntervalSec = sched.packetIntervalSec ?? CONTRACT_TUNING.PACKET_INTERVAL_SEC;

  const head = sched.queue.find((g) => !g.completed);
  sched.waitingAtCap = false;
  if (!head || head.warningTimer > 0 || sched.postDeliveryPause > 0) return;
  if (liveEnemyCount >= maxLiveEnemies) {
    sched.waitingAtCap = true;
    return;
  }
  if (head.packetCooldown > 0) return;

  const packet = head.packets[head.packetCursor];
  if (!packet) {
    head.completed = true;
    return;
  }
  while (
    head.unitCursor < packet.length &&
    liveEnemyCount < maxLiveEnemies &&
    sched.totalSpawned < sched.totalBudget
  ) {
    const unitType = packet[head.unitCursor];
    const assignment = buildUnitAssignment(state, head, unitType, head.unitIndex);
    if (!trySpawnUnit(unitType, assignment, head)) {
      head.packetCooldown = 0.6;
      return;
    }
    head.unitCursor++;
    head.unitIndex++;
    sched.totalSpawned++;
    liveEnemyCount++;
  }
  if (head.unitCursor >= packet.length) {
    head.packetCursor++;
    head.unitCursor = 0;
    if (head.packetCursor >= head.packets.length) {
      head.completed = true;
      const next = sched.queue.find((g) => !g.completed);
      if (next) next.packetCooldown = Math.max(next.packetCooldown, packetIntervalSec);
    } else {
      head.packetCooldown = packetIntervalSec;
    }
  }
}

/** Enemies still to enter: queued packets plus alarms that may still be raised. */
export function contractEnemiesRemaining(state) {
  const sched = state?.scheduler;
  if (!sched) return 0;
  return Math.max(0, sched.totalBudget - sched.totalSpawned);
}

/** Serializable HUD snapshot of the contract. */
export function buildContractHudSnapshot(state, playerX, playerZ) {
  if (!state) return null;
  const towed = getTowedContainer(state);
  const hooking = getHookingContainer(state);
  const hookable = towed ? null : findHookableContainer(state, playerX, playerZ);
  const head = state.scheduler.queue.find((g) => !g.completed) || null;
  const gate = head ? state.gates.find((g) => g.id === head.primaryGateId) : null;
  const realKnown = state.containers.filter((c) => c.intel === CARGO_INTEL.REAL).length;
  return {
    contractId: state.contractId,
    scenario: state.telemetry,
    failure: state.failure,
    name: state.name,
    code: state.code,
    deliveredCount: state.deliveredCount,
    requiredDeliveries: state.requiredDeliveries,
    decoys: state.decoys,
    realKnown,
    onDeliveryPad: isOnDeliveryPad(state, playerX, playerZ),
    towing: towed ? { id: towed.id, code: towed.code, deliverProgress: state.deliverProgress, deliverDuration: CONTRACT_TUNING.DELIVER_SEC } : null,
    hooking: hooking ? { id: hooking.id, code: hooking.code, progress: hooking.progress, duration: CONTRACT_TUNING.HOOK_SEC } : null,
    hookable: hookable && !hooking ? { id: hookable.id, code: hookable.code, intel: hookable.intel } : null,
    scan: {
      cooldown: state.scanCooldown,
      duration: CONTRACT_TUNING.SCAN_COOLDOWN_SEC,
      ready: state.scanCooldown <= 0,
    },
    manifestRecovered: state.manifest.recovered,
    stunned: state.stunTimer > 0,
    deliveryPad: state.deliveryPad && state.padVisible ? { ...state.deliveryPad } : null,
    containers: (state.cargoHidden ? [] : state.containers).map((c) => ({
      id: c.id,
      code: c.code,
      x: c.x,
      z: c.z,
      intel: c.intel,
      status: c.status,
    })),
    gateWarning: head
      ? {
          label: head.label,
          gateLabel: gate?.label || '',
          gateTimer: head.warningTimer,
          waitingAtCap: state.scheduler.waitingAtCap,
          previewUnits: head.packets[head.packetCursor] || [],
          remainingPackets: head.packets.length - head.packetCursor,
        }
      : null,
  };
}
