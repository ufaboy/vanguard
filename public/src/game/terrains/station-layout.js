import { isTilePassable } from './layers.js';
import { worldObjectBlockedCells } from './scenery-catalog.js';
import { landmarkBlockedCells } from './landmarks.js';
import { factoryExit } from './factory-layout.js';

/** Stations overlay two driveable cells. Keep only public map fields on Workshop imports. */
export function normalizeRepairStations(entries = [], {
  surfaceGrid, objectGrid, baseCell, baseFootprint, turrets = [], structures = [],
  landmarks3d = [], mines = [], props = [], mineSigns = [],
}) {
  const size = surfaceGrid.length;
  if (!Array.isArray(entries) || entries.length > size * size / 2) throw new Error('Invalid station list');
  if (!entries.length) return [];

  const occupied = new Set();
  const reserve = ({row, col}) => occupied.add(row * size + col);
  for (const item of [...turrets, ...mines, ...props, ...mineSigns]) reserve(item);
  for (const item of landmarks3d) landmarkBlockedCells(item).forEach(reserve);
  for (const item of structures) {
    worldObjectBlockedCells(item).forEach(reserve);
    if (item.kind === 'iron_factory') reserve(factoryExit(item));
  }
  for (let dr = 0; dr < (baseFootprint?.rows ?? 1); dr++) {
    for (let dc = 0; dc < (baseFootprint?.cols ?? 2); dc++) {
      reserve({row: baseCell.row + dr, col: baseCell.col + dc});
    }
  }
  return entries.map(({row, col, vertical = false, destructible = false, hp}) => {
    if (!Number.isInteger(row) || !Number.isInteger(col) || typeof vertical !== 'boolean'
      || typeof destructible !== 'boolean' || (hp !== undefined && (!Number.isSafeInteger(hp) || hp < 1))) {
      throw new Error('Invalid station settings');
    }
    for (let i = 0; i < 2; i++) {
      const r = row + (vertical ? i : 0);
      const c = col + (vertical ? 0 : i);
      if (r < 0 || c < 0 || r >= size || c >= size || occupied.has(r * size + c)
        || objectGrid[r][c] != null || !isTilePassable(surfaceGrid[r][c])) {
        throw new Error('Station needs two clear cells');
      }
      reserve({row: r, col: c});
    }
    return { row, col, vertical, destructible, ...(hp !== undefined ? { hp } : {}) };
  });
}
