/**
 * Contract "Last Cargo" — recon and tow raid simulation (pure, no rendering).
 *
 * The map JSON (`contract` block) owns the geometry: container spots, barge delivery pad,
 * intercept cells (bridges). This module owns the rules:
 * - Container recon: of N authored spots, REAL_CONTAINERS are real (weighted random per run);
 *   the rest are booby-trapped decoys. A scan pulse, the recon drone or the harbour master's
 *   manifest reveal them.
 * - Towing: stop within HOOK_RANGE_CELLS, hold [F] for HOOK_SEC; a towed container follows
 *   the tank's trail on a cable. A decoy explodes when the hook completes and raises an alarm.
 * - Cable strain: heavy damage within SNAP_WINDOW_SEC or an enemy blast on the container
 *   snaps the cable; the container drops where it is and can be hooked again.
 * - Delivery: hold still on the barge quay for DELIVER_SEC while towing. The last real
 *   container completes the contract.
 * - Event-triggered finite encounter scheduler (gate warning, packets, live cap, alarms).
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

const CONTRACT_PAYOUTS = Object.freeze({
  PER_CARGO: 1500,
  COMPLETION: 4000,
  MANIFEST: 500,
});

export const CONTRACT_TUNING = Object.freeze({
  REAL_CONTAINERS: 3,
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
  MAX_ALARMS: 2,
  GATE_WARNING_SEC: 6,
  PACKET_INTERVAL_SEC: 4,
  POST_DELIVERY_PAUSE_SEC: 8,
  MAX_PACKET_SIZE: 2,
  MAX_LIVE_ENEMIES: 6,
});

/** Event-triggered enemy groups. Every group is queued at most once; alarms are capped by MAX_ALARMS. */
const LAST_CARGO_GROUPS = Object.freeze({
  G0: Object.freeze({
    id: 'G0',
    label: N_('G0 // WAREHOUSE PATROL DEPLOYED'),
    assignment: 'yard_patrol',
    packets: Object.freeze([
      Object.freeze([EnemyClass.STANDARD, EnemyClass.SCOUT, EnemyClass.ENGINEER]),
      Object.freeze([EnemyClass.STANDARD, EnemyClass.HOWITZER]),
    ]),
  }),
  G1: Object.freeze({
    id: 'G1',
    label: N_('G1 // CARGO MISSING — HUNTERS INBOUND'),
    assignment: 'tow_hunt',
    packets: Object.freeze([
      Object.freeze([EnemyClass.SCOUT, EnemyClass.HOVER]),
      Object.freeze([EnemyClass.STANDARD, EnemyClass.ARMOR]),
    ]),
  }),
  G2: Object.freeze({
    id: 'G2',
    label: N_('G2 // BRIDGE BLOCKADE INBOUND'),
    assignment: 'bridge_intercept',
    packets: Object.freeze([
      Object.freeze([EnemyClass.ARMOR, EnemyClass.STANDARD]),
      Object.freeze([EnemyClass.JAMMER, EnemyClass.STRIKER]),
    ]),
  }),
  G3: Object.freeze({
    id: 'G3',
    label: N_('G3 // QUAYSIDE STRIKE GROUP INBOUND'),
    assignment: 'bridge_intercept',
    packets: Object.freeze([
      Object.freeze([EnemyClass.ARMOR, EnemyClass.STRIKER]),
      Object.freeze([EnemyClass.HOVER]),
    ]),
  }),
  ALARM: Object.freeze({
    id: 'ALARM',
    label: N_('ALARM // BOOBY TRAP TRIPPED — RESPONSE TEAM INBOUND'),
    assignment: 'alarm_search',
    packets: Object.freeze([Object.freeze([EnemyClass.SCOUT, EnemyClass.HOVER])]),
  }),
});

const MAX_TOTAL_ENEMIES = Object.values(LAST_CARGO_GROUPS).reduce(
  (sum, group) =>
    sum +
    group.packets.reduce((n, packet) => n + packet.length, 0) *
      (group.id === 'ALARM' ? CONTRACT_TUNING.MAX_ALARMS : 1),
  0
);

export const LAST_CARGO_CONTRACT = Object.freeze({
  id: 'contract-last-cargo',
  code: 'CONTRACT-01 // RECON & TOW RAID',
  name: N_('Last Cargo'),
  groups: LAST_CARGO_GROUPS,
});

export const CONTRACTS_CATALOG = Object.freeze([
  LAST_CARGO_CONTRACT,
  { id: 'contract-italian-job', name: N_('The Italian Job'), code: 'CONTRACT-08' },
  { id: 'contract-dead-mans-train', name: N_('Dead Man’s Train'), code: 'CONTRACT-09', kind: 'rail' },
  { id: 'contract-the-flood', name: N_('The Flood'), code: 'CONTRACT-10', kind: 'flood' },
  { id: 'contract-black-box', name: N_('Black Box'), code: 'CONTRACT-11', kind: 'beacon' },
]);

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

/**
 * Validates and normalizes the map's `contract` block. Throws on authoring errors so a broken
 * map fails loudly at load instead of producing an unwinnable contract.
 */
export function normalizeContractLayout(rawContract, mapId = 'contract') {
  if (!rawContract || !Array.isArray(rawContract.containers)) {
    throw new Error(`${mapId}: missing contract.containers`);
  }
  const containers = rawContract.containers.map((spot, idx) => {
    if (!Number.isInteger(spot.row) || !Number.isInteger(spot.col)) {
      throw new Error(`${mapId}: contract container ${idx} needs integer row/col`);
    }
    return {
      id: spot.id || `cargo-${idx + 1}`,
      code: CONTAINER_CODES[idx] || String(idx + 1),
      row: spot.row,
      col: spot.col,
      realWeight: Number(spot.realWeight ?? 1),
    };
  });
  if (!rawContract.waves && containers.length <= CONTRACT_TUNING.REAL_CONTAINERS) {
    throw new Error(`${mapId}: contract needs more than ${CONTRACT_TUNING.REAL_CONTAINERS} container spots`);
  }
  const pad = rawContract.deliveryPad;
  if (!pad || ![pad.rowMin, pad.rowMax, pad.colMin, pad.colMax].every(Number.isInteger)) {
    throw new Error(`${mapId}: contract.deliveryPad needs integer rowMin/rowMax/colMin/colMax`);
  }
  const intercepts = Array.isArray(rawContract.intercepts) ? rawContract.intercepts : [];
  if (intercepts.length === 0) {
    throw new Error(`${mapId}: contract.intercepts needs at least one cell`);
  }
  return Object.freeze({
    scenario: rawContract.waves ? rawContract : null,
    containers: Object.freeze(containers.map(Object.freeze)),
    deliveryPad: Object.freeze({ ...pad }),
    barge: rawContract.barge ? Object.freeze({ ...rawContract.barge }) : null,
    intercepts: Object.freeze(intercepts.map((c) => Object.freeze({ row: c.row, col: c.col }))),
  });
}

function scaleContractGroupsCatalog(groupsCatalog, difficulty) {
  const scaled = {};
  for (const [id, group] of Object.entries(groupsCatalog || {})) {
    const flatUnits = group.packets.flat();
    const scaledUnits = scaleRegularEnemyList(flatUnits, difficulty);
    if (scaledUnits.length === flatUnits.length) {
      scaled[id] = group;
    } else {
      const packets = chunk(scaledUnits, Math.max(2, group.packets[0]?.length || 2));
      scaled[id] = { ...group, packets };
    }
  }
  return scaled;
}

function computeContractTotalBudget(groupsCatalog) {
  return Object.values(groupsCatalog || {}).reduce(
    (sum, group) =>
      sum +
      group.packets.reduce((n, packet) => n + packet.length, 0) *
        (group.id === 'ALARM' ? CONTRACT_TUNING.MAX_ALARMS : 1),
    0
  );
}

/** Creates a fresh per-attempt runtime state for the contract. */
export function createContractState({
  contractDef = LAST_CARGO_CONTRACT,
  layout,
  gates,
  gridToWorld,
  rng = Math.random,
  difficulty = DEFAULT_DIFFICULTY,
  groups: scenarioGroups = null,
  openingGroup = 'G0',
  cargoHidden = false,
}) {
  const normalizedDifficulty = normalizeDifficulty(difficulty);
  const scenario = layout.scenario;
  const groups = scenarioGroups ? scenarioGroups : scenario ? Object.fromEntries(scenario.waves.map((wave, i) => [
    'G' + i, {
      id: 'G' + i, label: contractDef.name,
      assignment: 'bridge_intercept',
      packets: [wave.map(key => EnemyClass[key])],
    },
  ])) : contractDef.groups;
  const groupsCatalog = scaleContractGroupsCatalog(groups, normalizedDifficulty);
  const totalBudget = computeContractTotalBudget(groupsCatalog);
  const maxLiveEnemies = resolveMaxConcurrent(
    CONTRACT_TUNING.MAX_LIVE_ENEMIES,
    normalizedDifficulty,
    { isContract: true }
  );
  const packetIntervalSec = scaleSpawnInterval(CONTRACT_TUNING.PACKET_INTERVAL_SEC, normalizedDifficulty);
  const realIdx = new Set(
    pickWeighted(
      layout.containers.map((c) => c.realWeight),
      CONTRACT_TUNING.REAL_CONTAINERS,
      rng
    )
  );
  const containers = layout.containers.map((def, idx) => {
    const pos = gridToWorld(def.row, def.col);
    return {
      id: def.id,
      code: def.code,
      homeRow: def.row,
      homeCol: def.col,
      x: pos.x,
      z: pos.z,
      heading: 0,
      isReal: Boolean(scenario) || realIdx.has(idx),
      intel: scenario ? CARGO_INTEL.REAL : CARGO_INTEL.UNKNOWN,
      status: CARGO_STATUS.AVAILABLE,
      progress: 0,
    };
  });

  const pad = layout.deliveryPad;
  const a = gridToWorld(pad.rowMin, pad.colMin);
  const b = gridToWorld(pad.rowMax, pad.colMax);
  const half = TILE_SIZE / 2;

  const state = {
    contractId: contractDef.id,
    kind: contractDef.kind,
    scenario,
    name: contractDef.name,
    code: contractDef.code,
    groupsCatalog,
    gates,
    intercepts: layout.intercepts,
    containers,
    towedId: null,
    hookingId: null,
    deliverProgress: 0,
    deliveredCount: 0,
    completed: false,
    scanCooldown: 0,
    stunTimer: 0,
    strain: [],
    trail: [],
    alarmsRaised: 0,
    cargoHidden,
    manifest: { harborMasterSpawned: false, recovered: false },
    deliveryPad: {
      ...pad,
      minX: Math.min(a.x, b.x) - half,
      maxX: Math.max(a.x, b.x) + half,
      minZ: Math.min(a.z, b.z) - half,
      maxZ: Math.max(a.z, b.z) + half,
      centerX: (a.x + b.x) / 2,
      centerZ: (a.z + b.z) / 2,
    },
    scheduler: {
      difficulty: normalizedDifficulty,
      maxLiveEnemies,
      packetIntervalSec,
      triggered: [],
      queue: [],
      postDeliveryPause: 0,
      totalBudget,
      totalSpawned: 0,
      waitingAtCap: false,
    },
  };
  if (openingGroup) queueContractGroup(state, openingGroup);
  return state;
}

/**
 * Builds an enemy group for `createContractState({ groups })` from enemy class keys. Groups are
 * scaled by difficulty there, like the authored contract waves.
 */
export function buildContractGroup(id, unitKeys, label) {
  return { id, label, assignment: 'bridge_intercept', packets: [unitKeys.map((key) => EnemyClass[key])] };
}

export function getTowedContainer(state) {
  return state?.towedId ? state.containers.find((c) => c.id === state.towedId) || null : null;
}

function getHookingContainer(state) {
  return state?.hookingId ? state.containers.find((c) => c.id === state.hookingId) || null : null;
}

function realRemaining(state) {
  return state.containers.filter((c) => c.isReal && c.status !== CARGO_STATUS.DELIVERED).length;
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
 * Recovers the harbour master's manifest: reveals one unknown real container (nearest the
 * barge first, the one the player most needs). Returns the revealed container or null.
 */
export function recoverManifest(state) {
  if (!state || state.manifest.recovered) return { recovered: false, revealed: null };
  state.manifest.recovered = true;
  const pad = state.deliveryPad;
  const hidden = state.containers
    .filter((c) => c.isReal && c.intel === CARGO_INTEL.UNKNOWN && c.status === CARGO_STATUS.AVAILABLE)
    .sort((a, b) => Math.hypot(a.x - pad.centerX, a.z - pad.centerZ) - Math.hypot(b.x - pad.centerX, b.z - pad.centerZ));
  const target = hidden[0] || null;
  if (target) revealContainer(target);
  return { recovered: true, revealed: target };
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
 * hookCancelled, hooked (real), trapTriggered (decoy), delivered, completed, triggeredGroup.
 */
export function stepContract(state, dt, { playerX, playerZ, isMoving }) {
  const events = {
    hookCancelled: null,
    hooked: null,
    trapTriggered: null,
    delivered: null,
    completed: false,
    triggeredGroup: null,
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
          if (!state.kind && queueContractGroup(state, 'G1', hooking)) events.triggeredGroup = 'G1';
        } else {
          hooking.status = CARGO_STATUS.DESTROYED;
          revealContainer(hooking);
          state.stunTimer = CONTRACT_TUNING.TRAP_STUN_SEC;
          events.trapTriggered = hooking;
          if (state.alarmsRaised < CONTRACT_TUNING.MAX_ALARMS) {
            state.alarmsRaised++;
            queueContractGroup(state, 'ALARM', hooking, { repeatable: true });
            events.triggeredGroup = 'ALARM';
          }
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
        if (!state.kind && realRemaining(state) === 0) {
          state.completed = true;
          events.completed = true;
        } else if (!state.kind) {
          const groupId = state.deliveredCount === 1 ? 'G2' : 'G3';
          if (queueContractGroup(state, groupId, towed)) events.triggeredGroup = groupId;
        }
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
  if (!repeatable && sched.triggered.includes(groupId)) return false;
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

/** Idempotently pays the per-container delivery credits for this attempt. */
export function commitContractCargoDelivery(playerSave, missionRun, cargoId) {
  if (!playerSave || !missionRun || !cargoId) return { paid: false, amount: 0 };
  missionRun.deliveredCargoFlags ||= {};
  missionRun.contractCargoCredits ||= 0;
  if (missionRun.deliveredCargoFlags[cargoId]) return { paid: false, amount: 0 };
  const amount = CONTRACT_PAYOUTS.PER_CARGO;
  missionRun.deliveredCargoFlags[cargoId] = true;
  missionRun.contractCargoCredits += amount;
  playerSave.credits = (playerSave.credits || 0) + amount;
  return { paid: true, amount };
}

/** Idempotently pays the manifest bonus for this attempt. */
export function commitManifestBonus(playerSave, missionRun) {
  if (!playerSave || !missionRun || missionRun.manifestBonusPaid) return { paid: false, amount: 0 };
  const amount = CONTRACT_PAYOUTS.MANIFEST;
  missionRun.manifestBonusPaid = amount;
  missionRun.contractCargoCredits = (missionRun.contractCargoCredits || 0) + amount;
  playerSave.credits = (playerSave.credits || 0) + amount;
  return { paid: true, amount };
}

/**
 * Idempotently settles a legacy contract attempt. Delivery and manifest credits were paid when
 * earned; a victory adds the completion payout (no hard-mode bonus). Runtime scenarios settle in
 * sim/progression.js, where the manifest's medal multiplier applies.
 * Defeat keeps what was earned.
 */
export function settleContractMission({ playerSave, missionRun, outcome = 'victory' }) {
  const deliveredCount = Object.keys(missionRun?.deliveredCargoFlags || {}).length;
  if (!playerSave || !missionRun) {
    return { isContract: true, outcome, deliveredCount: 0, cargoCreditsSecured: 0, completionBonus: 0, creditsGained: 0, totalObjectiveCredits: 0, lostCount: 0 };
  }
  if (missionRun.rewardsCommitted && missionRun.lastSettlement) return missionRun.lastSettlement;

  const cargoCreditsSecured = missionRun.contractCargoCredits || 0;
  const completionBonus = outcome === 'victory' ? CONTRACT_PAYOUTS.COMPLETION : 0;
  const hardModeBonus = 0;
  const settlementAddition = completionBonus;
  playerSave.credits = (playerSave.credits || 0) + settlementAddition;
  missionRun.status = outcome;
  missionRun.rewardsCommitted = true;

  const totalObjectiveCredits = cargoCreditsSecured + settlementAddition;
  const summary = {
    isContract: true,
    outcome,
    hardMode: Boolean(missionRun.hardMode),
    hardModeBonus,
    deliveredCount,
    cargoCreditsSecured,
    manifestBonus: missionRun.manifestBonusPaid || 0,
    completionBonus,
    creditsGained: totalObjectiveCredits,
    settlementAddition,
    totalObjectiveCredits,
    medal: missionRun.contractMedal,
    cargoTotal: missionRun.cargoTotal ?? CONTRACT_TUNING.REAL_CONTAINERS,
    lostCount: Math.max(0, (missionRun.cargoTotal ?? CONTRACT_TUNING.REAL_CONTAINERS) - deliveredCount),
  };
  missionRun.lastSettlement = summary;
  return summary;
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
    requiredDeliveries: state.kind ? state.containers.length : CONTRACT_TUNING.REAL_CONTAINERS,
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
    deliveryPad: { ...state.deliveryPad },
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
