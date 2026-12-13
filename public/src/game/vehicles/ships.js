import { TileType } from '../terrains/surfaces.js';

// Source lengths are in Blender metres. Keep uniform scale so rotating parts stay rigid.
export const SHIP_CONFIGS = Object.freeze({
  BARGE: Object.freeze({ lengthCells: 9, widthCells: 3, metres: 67, center: 0.5, deck: { x: 3, height: 3.13 } }),
  CORVETTE: Object.freeze({ lengthCells: 12, widthCells: 2, metres: 84, center: 1 }),
});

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
  return entries.map(({ kind, row, col, rotation = 0, cargo = [], turretYaw = 0 }) => {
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
    return { kind, ...shipCenter({ kind, row, col, rotation }), rotDeg: rotation, cargo, turretYaw };
  });
}
