import { TileType } from '../terrains/surfaces.js';

// Source lengths are in Blender metres. Keep uniform scale so rotating parts stay rigid.
export const SHIP_CONFIGS = Object.freeze({
  BARGE: Object.freeze({ lengthCells: 9, widthCells: 3, metres: 67, center: 0.5,
    hp: 100, armor: 0, sinkTime: 4, speed: 0.85, acceleration: 0.32, braking: 0.55, turnRate: 0.32,
    deck: { x: 3, height: 3.13, width: 18, length: 50.5 } }),
  CORVETTE: Object.freeze({ lengthCells: 12, widthCells: 2, metres: 84, center: 1,
    hp: 850, armorFrom: 'standard', sinkTime: 7, speed: 1.45, acceleration: 0.55, braking: 0.85, turnRate: 0.43,
    aps: true,
    phases: [
      { hpRatio: 0.7, reload: 0.9 },
      { hpRatio: 0.4, reload: 0.8 },
      { hpRatio: 0.15, reload: 0.7 },
    ],
    turrets: {
      bow: { node: 'BowYaw', x: 23, hp: 160, armor: 8, radius: 0.85, range: 30, turnRate: 1.1,
        count: 3, interval: 0.25, cooldown: 3, speedMultiplier: 1.25, spread: 0.025 },
      aft: { node: 'SalvoYaw', x: -15.4, hp: 140, armor: 8, radius: 0.88, range: 36, turnRate: 1.4,
        pattern: [[0,-0.5], [-1,-0.5], [1,-0.5], [0,0.5], [-1,0.5], [1,0.5]],
        interval: 0.18, warning: 1.5, cooldown: 6, blast: 3, spacing: 1.35, damage: 24 },
    },
  }),
});

export const SHIP_RULES = Object.freeze({
  convoyGapCells: 1.5, fireDamagePerSecond: 3, wreckLifetime: 8,
  deckTurnRate: 1.8, deckSightRadius: 22,
});

export const DECK_TYPES = Object.freeze({
  CONTAINER: { category: 'CARGO', width: 0.85, length: 1.8, hp: 40 },
  BOXES: { category: 'PROPS', width: 1, length: 1, hp: 12 },
  BARREL: { category: 'PROPS', width: 0.65, length: 0.65, hp: 8 },
  TANK: { category: 'VEHICLES', width: 1, length: 1.3, types: ['standard','armor','scout','hover'] },
  TURRET: { category: 'TURRETS', width: 1, length: 1, hp: 60, armor: 8 },
  WATER_TOWER: { category: 'STRUCTURES', width: 1, length: 1, hp: 45 },
});

export function validShipId(id) {
  return typeof id === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(id);
}

// Reserve explicit names first so legacy entries never take a later entry's ID.
export function identifyShips(entries = [], reserved = []) {
  const used = new Set(reserved);
  for (const { id } of entries) {
    if (id === undefined) continue;
    if (!validShipId(id) || used.has(id)) throw new Error('Invalid or duplicate ship ID');
    used.add(id);
  }
  return entries.map(entry => {
    if (!Object.hasOwn(SHIP_CONFIGS, entry.kind)) throw new Error('Unknown ship kind');
    if (entry.id !== undefined) return { ...entry };
    let suffix = 1;
    const prefix = entry.kind.toLowerCase() + '-';
    while (used.has(prefix + suffix)) suffix++;
    const id = prefix + suffix;
    used.add(id);
    return { ...entry, id };
  });
}

export function shipExtent({ kind, rotation = 0 }) {
  const { lengthCells, widthCells } = SHIP_CONFIGS[kind];
  return rotation % 180 ? { rows: widthCells, cols: lengthCells } : { rows: lengthCells, cols: widthCells };
}

export function shipCenter(entry) {
  const { rows, cols } = shipExtent(entry);
  return { row: entry.row + (rows - 1) / 2, col: entry.col + (cols - 1) / 2 };
}

/** Map anchors are the top-left occupied cell. Contract berths already use center coordinates. */
export function normalizeShips(entries = [], grid, mapId, objectGrid) {
  const occupied = new Set();
  return identifyShips(entries).map(({ id, kind, row, col, rotation = 0, cargo = [], turretYaw = 0 }) => {
    const spec = Object.hasOwn(SHIP_CONFIGS, kind) && SHIP_CONFIGS[kind];
    if (!spec || !Number.isInteger(row) || !Number.isInteger(col) || ![0, 90, 180, 270].includes(rotation)
        || !Number.isFinite(turretYaw) || !Array.isArray(cargo) || (cargo.length && !spec.deck)) {
      throw new Error(`${mapId}: invalid ship ${kind} at ${row},${col}`);
    }
    const { rows, cols } = shipExtent({ kind, rotation });
    for (let r = row; r < row + rows; r++) {
      for (let c = col; c < col + cols; c++) {
        const key = `${r},${c}`;
        if (grid[r]?.[c] !== TileType.DEEP_WATER || objectGrid?.[r]?.[c] != null || occupied.has(key)) {
          throw new Error(`${mapId}: ${kind} needs clear water at ${key}`);
        }
        occupied.add(key);
      }
    }
    return { id, kind, ...shipCenter({ kind, row, col, rotation }), rotDeg: rotation, cargo, turretYaw };
  });
}
