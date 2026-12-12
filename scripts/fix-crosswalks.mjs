#!/usr/bin/env node
/**
 * Validates and fixes `crosswalk` decals across all map JSON files:
 * - Removes crosswalks not on passable ROAD cells
 * - Moves crosswalks out of intersection interiors onto adjacent straight road segments
 * - Expands crosswalks on 2-lane roads to cover both lanes with `size: 1`
 * - Sets proper orientation (`0` for N-S roads, `90` for E-W roads)
 *
 * Usage:
 *   node scripts/fix-crosswalks.mjs [files...]
 *   node scripts/fix-crosswalks.mjs --check [files...]
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TileType } from '../public/src/game/terrains/surfaces.js';
import { unpackTerrain } from '../public/src/game/terrains/terrain-format.js';
import { packTerrain, formatMapJson } from '../public/editor/src/terrain-pack.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAP_DIRS = [
  path.join(ROOT, 'public/maps/campaign'),
  path.join(ROOT, 'public/maps/contracts'),
  path.join(ROOT, 'public/maps/survival'),
];

function parseArgs(argv) {
  let checkOnly = false;
  const targets = [];
  for (const arg of argv) {
    if (arg === '--check') checkOnly = true;
    else targets.push(arg);
  }
  return { checkOnly, targets };
}

async function collectMapFiles(targets) {
  if (targets.length > 0) return targets.map((t) => path.resolve(t));
  const files = [];
  for (const dir of MAP_DIRS) {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (entry.isFile() && entry.name.endsWith('.json')) {
        files.push(path.join(dir, entry.name));
      }
    }
  }
  return files.sort();
}

/**
 * Classifies a ROAD cell as a straight N-S or E-W segment (1 or 2 lanes wide),
 * returning `{ axis: 'ns'|'ew', rotation: 0|90, cells: [{row, col}, ...] }` or `null` if it is an intersection/stub.
 */
function classifyStraightRoad(surfaceGrid, objectGrid, r, c) {
  const size = surfaceGrid.length;
  const isRoad = (rr, cc) =>
    rr >= 0 &&
    rr < size &&
    cc >= 0 &&
    cc < size &&
    surfaceGrid[rr][cc] === TileType.ROAD &&
    objectGrid[rr][cc] == null;

  if (!isRoad(r, c)) return null;

  // Check if N-S road (1 or 2 lanes wide)
  const nsClear = isRoad(r - 1, c) && isRoad(r + 1, c);
  if (nsClear) {
    const leftLane = isRoad(r, c - 1) && isRoad(r - 1, c - 1) && isRoad(r + 1, c - 1) && !isRoad(r, c - 2);
    const rightLane = isRoad(r, c + 1) && isRoad(r - 1, c + 1) && isRoad(r + 1, c + 1) && !isRoad(r, c + 2);
    if (leftLane && !isRoad(r, c + 1)) {
      return { axis: 'ns', rotation: 0, cells: [{ row: r, col: c - 1 }, { row: r, col: c }] };
    }
    if (rightLane && !isRoad(r, c - 1)) {
      return { axis: 'ns', rotation: 0, cells: [{ row: r, col: c }, { row: r, col: c + 1 }] };
    }
    if (!isRoad(r, c - 1) && !isRoad(r, c + 1)) {
      return { axis: 'ns', rotation: 0, cells: [{ row: r, col: c }] };
    }
  }

  // Check if E-W road (1 or 2 lanes wide)
  const ewClear = isRoad(r, c - 1) && isRoad(r, c + 1);
  if (ewClear) {
    const topLane = isRoad(r - 1, c) && isRoad(r - 1, c - 1) && isRoad(r - 1, c + 1) && !isRoad(r - 2, c);
    const botLane = isRoad(r + 1, c) && isRoad(r + 1, c - 1) && isRoad(r + 1, c + 1) && !isRoad(r + 2, c);
    if (topLane && !isRoad(r + 1, c)) {
      return { axis: 'ew', rotation: 90, cells: [{ row: r - 1, col: c }, { row: r, col: c }] };
    }
    if (botLane && !isRoad(r - 1, c)) {
      return { axis: 'ew', rotation: 90, cells: [{ row: r, col: c }, { row: r + 1, col: c }] };
    }
    if (!isRoad(r - 1, c) && !isRoad(r + 1, c)) {
      return { axis: 'ew', rotation: 90, cells: [{ row: r, col: c }] };
    }
  }

  return null;
}

function findNearestStraightRoad(surfaceGrid, objectGrid, r, c) {
  const direct = classifyStraightRoad(surfaceGrid, objectGrid, r, c);
  if (direct) return direct;
  const size = surfaceGrid.length;
  for (let dist = 1; dist <= 2; dist++) {
    for (const [dr, dc] of [[-dist, 0], [dist, 0], [0, -dist], [0, dist]]) {
      const rr = r + dr;
      const cc = c + dc;
      if (rr < 0 || rr >= size || cc < 0 || cc >= size) continue;
      const cand = classifyStraightRoad(surfaceGrid, objectGrid, rr, cc);
      if (cand) return cand;
    }
  }
  return null;
}

function buildBuildingLayoutMap(buildingStyles) {
  const layout = new Map();
  const size = buildingStyles.length;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (buildingStyles[r][c] >= 0) {
        layout.set(`${r},${c}`, { style: buildingStyles[r][c] });
      }
    }
  }
  return layout;
}

async function processMapFile(filePath, checkOnly) {
  const raw = await fs.readFile(filePath, 'utf8');
  const map = JSON.parse(raw);
  if (!map.terrain || typeof map.terrain !== 'object' || Array.isArray(map.terrain)) {
    return null;
  }

  const size = Number(map.gridSize) || 40;
  const unpacked = unpackTerrain(map.terrain, size);
  const existingCrosswalks = unpacked.decals.filter((d) => d.kind === 'crosswalk');
  if (existingCrosswalks.length === 0) return null;

  const otherDecals = unpacked.decals.filter((d) => d.kind !== 'crosswalk');
  const nextCrosswalks = [];
  const seenCells = new Set();

  for (const cw of existingCrosswalks) {
    const r = Math.round(cw.row);
    const c = Math.round(cw.col);
    const seg = findNearestStraightRoad(unpacked.surfaceGrid, unpacked.objectGrid, r, c);
    if (!seg) continue;
    for (const cell of seg.cells) {
      const key = `${cell.row},${cell.col}`;
      if (seenCells.has(key)) continue;
      seenCells.add(key);
      nextCrosswalks.push({
        id: `deco-crosswalk-${cell.row}-${cell.col}`,
        kind: 'crosswalk',
        row: cell.row,
        col: cell.col,
        size: 1,
        ...(seg.rotation ? { rotation: seg.rotation } : {}),
      });
    }
  }

  const normalizeKey = (list) =>
    list
      .map((d) => `${d.row},${d.col},${d.size || 1},${d.rotation || 0}`)
      .sort()
      .join('|');

  if (normalizeKey(existingCrosswalks) === normalizeKey(nextCrosswalks)) {
    return null;
  }

  const summary = {
    before: existingCrosswalks.length,
    after: nextCrosswalks.length,
  };

  if (!checkOnly) {
    const nextTerrain = packTerrain({
      surfaceGrid: unpacked.surfaceGrid,
      objectGrid: unpacked.objectGrid,
      bridges: unpacked.bridges,
      railBridges: unpacked.railBridges,
      railCurves: unpacked.railCurves,
      railTJunctions: unpacked.railTJunctions,
      railTJunctionsLeft: unpacked.railTJunctionsLeft,
      fixedObjects: unpacked.fixedObjects,
      buildingLayout: buildBuildingLayoutMap(unpacked.buildingStyles),
      tacticalStyles: unpacked.tacticalStyles,
      objectRotations: unpacked.objectRotations,
      landmarks3d: unpacked.landmarks3d,
      structures: unpacked.structures,
      powerups: unpacked.powerups,
      mines: unpacked.mines,
      mineSigns: unpacked.mineSigns,
      decals: [...otherDecals, ...nextCrosswalks],
      props: unpacked.props,
    });
    await fs.writeFile(filePath, formatMapJson({ ...map, terrain: nextTerrain }), 'utf8');
  }

  return summary;
}

async function main() {
  const { checkOnly, targets } = parseArgs(process.argv.slice(2));
  const files = await collectMapFiles(targets);
  let changed = 0;

  for (const filePath of files) {
    const res = await processMapFile(filePath, checkOnly);
    if (!res) continue;
    changed++;
    const rel = path.relative(ROOT, filePath);
    console.log(`${checkOnly ? 'Needs fix' : 'Fixed'} ${rel}: ${res.before} -> ${res.after} crosswalk(s)`);
  }

  if (changed === 0) {
    console.log(`All crosswalks valid across ${files.length} maps.`);
  } else if (checkOnly) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
