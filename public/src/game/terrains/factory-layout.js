import { TANK_TYPES } from '../vehicles/tanks.js';
import { isTilePassable } from './layers.js';
import { WORLD_OBJECT_SPECS, worldObjectBlockedCells } from './scenery-catalog.js';

const types = new Set(Object.values(TANK_TYPES));

export function factorySettings(interval = 30, tanks = ['standard']) {
  if (!Number.isInteger(interval) || interval < 1 || interval > 3600 ||
      !Array.isArray(tanks) || !tanks.length || tanks.length > types.size ||
      new Set(tanks).size !== tanks.length || !tanks.every(type => types.has(type))) {
    throw new Error('Invalid Iron Factory production settings');
  }
  return { interval, tanks: [...tanks] };
}

// The GLB faces south at zero rotation. The anchor is always the NW corner.
export function factoryExit({row, col, rotation = 0}) {
  const { rows, cols } = WORLD_OBJECT_SPECS.iron_factory;
  const middle = Math.floor(cols / 2);
  switch (rotation) {
    case 0: return { row: row + rows, col: col + middle, dx: 0, dz: 1 };
    case 90: return { row: row + middle, col: col + rows, dx: 1, dz: 0 };
    case 180: return { row: row - 1, col: col + middle, dx: 0, dz: -1 };
    case 270: return { row: row + middle, col: col - 1, dx: -1, dz: 0 };
    default: throw new Error('Invalid Iron Factory rotation');
  }
}

/**
 * Whether every Iron Factory footprint and the first cell beyond its gate are free.
 * `landmarkCells` lists every cell landmarks block (whole footprints, not anchors);
 * `baseFootprint` is the map's HQ footprint (default 2×1 from `baseCell`).
 */
export function validFactoryLayout({
  structures, surfaceGrid, objectGrid, baseCell, baseFootprint, playerSpawnCell, landmarkCells = [], turrets = [],
}) {
  if (!structures.some(s => s.kind === 'iron_factory')) return true;
  const reserved = new Set();
  const key = (r, c) => r + ':' + c;
  for (const item of [...landmarkCells, ...turrets, playerSpawnCell]) {
    if (item) reserved.add(key(item.row, item.col));
  }
  if (baseCell) {
    for (let dr = 0; dr < (baseFootprint?.rows ?? 1); dr++) {
      for (let dc = 0; dc < (baseFootprint?.cols ?? 2); dc++) reserved.add(key(baseCell.row + dr, baseCell.col + dc));
    }
  }
  const exits = [];
  const factories = new Set();
  for (const item of structures) {
    const factory = item.kind === 'iron_factory';
    if (factory) exits.push(factoryExit(item));
    for (const {row, col} of worldObjectBlockedCells(item)) {
      const id = key(row, col);
      if (factories.has(id)) return false;
      if (factory) {
        if (reserved.has(id) || objectGrid[row]?.[col] != null || !isTilePassable(surfaceGrid[row]?.[col])) return false;
        factories.add(id);
      }
      reserved.add(id);
    }
  }
  return exits.every(({row, col}) => !reserved.has(key(row, col)) &&
    isTilePassable(objectGrid[row]?.[col] ?? surfaceGrid[row]?.[col]));
}
