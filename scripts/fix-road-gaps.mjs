#!/usr/bin/env node
/**
 * Finds and fixes 1-cell gaps in ROAD surfaces across map JSON files.
 *
 * A cell (r, c) is treated as a 1-cell ROAD gap when:
 * - Its surface is not ROAD, WATER, RAIL, or OIL_SLICK
 * - It has no object (objectGrid[r][c] == null)
 * - It bridges ROAD on opposite sides horizontally or vertically, without
 *   being a median between two perpendicular 1-cell-wide parallel roads.
 *
 * Usage:
 *   node scripts/fix-road-gaps.mjs [files...]
 *   node scripts/fix-road-gaps.mjs --check [files...]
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

const SKIP_SURFACES = new Set([
  TileType.ROAD,
  TileType.DEEP_WATER,
  TileType.RAIL,
  TileType.OIL_SLICK,
]);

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
  if (targets.length > 0) {
    return targets.map((t) => path.resolve(t));
  }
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

export function findRoadGaps(surfaceGrid, objectGrid) {
  const size = surfaceGrid.length;
  const isRoad = (r, c) =>
    r >= 0 && r < size && c >= 0 && c < size && surfaceGrid[r][c] === TileType.ROAD;

  const gaps = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (SKIP_SURFACES.has(surfaceGrid[r][c]) || objectGrid[r][c] != null) continue;

      const horiz =
        isRoad(r, c - 1) &&
        isRoad(r, c + 1) &&
        (isRoad(r, c - 2) ||
          isRoad(r, c + 2) ||
          (!isRoad(r - 1, c - 1) && !isRoad(r + 1, c - 1)) ||
          (!isRoad(r - 1, c + 1) && !isRoad(r + 1, c + 1)));

      const vert =
        isRoad(r - 1, c) &&
        isRoad(r + 1, c) &&
        (isRoad(r - 2, c) ||
          isRoad(r + 2, c) ||
          (!isRoad(r - 1, c - 1) && !isRoad(r - 1, c + 1)) ||
          (!isRoad(r + 1, c - 1) && !isRoad(r + 1, c + 1)));

      if (horiz || vert) {
        gaps.push({ r, c, dir: horiz && vert ? 'HV' : horiz ? 'H' : 'V' });
      }
    }
  }
  return gaps;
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
    return [];
  }

  const size = Number(map.gridSize) || 40;
  const unpacked = unpackTerrain(map.terrain, size);
  const initialGaps = findRoadGaps(unpacked.surfaceGrid, unpacked.objectGrid);
  if (initialGaps.length === 0 || checkOnly) return initialGaps;

  const allFixed = [];
  for (let pass = 0; pass < size; pass++) {
    const gaps = findRoadGaps(unpacked.surfaceGrid, unpacked.objectGrid);
    if (gaps.length === 0) break;
    for (const g of gaps) {
      unpacked.surfaceGrid[g.r][g.c] = TileType.ROAD;
      allFixed.push(g);
    }
  }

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
    decals: unpacked.decals,
    props: unpacked.props,
  });

  const nextRaw = formatMapJson({ ...map, terrain: nextTerrain });
  await fs.writeFile(filePath, nextRaw, 'utf8');
  return allFixed;
}

async function main() {
  const { checkOnly, targets } = parseArgs(process.argv.slice(2));
  const files = await collectMapFiles(targets);

  let mapsWithGaps = 0;
  let totalGaps = 0;

  for (const filePath of files) {
    const gaps = await processMapFile(filePath, checkOnly);
    if (gaps.length === 0) continue;
    mapsWithGaps++;
    totalGaps += gaps.length;
    const rel = path.relative(ROOT, filePath);
    const coords = gaps.map((g) => `[${g.r},${g.c}:${g.dir}]`).join(', ');
    console.log(`${checkOnly ? 'Found' : 'Fixed'} ${gaps.length} gap(s) in ${rel}: ${coords}`);
  }

  if (totalGaps === 0) {
    console.log(`No 1-cell ROAD gaps found across ${files.length} maps.`);
    return;
  }

  console.log(
    `${checkOnly ? 'Total found' : 'Total fixed'}: ${totalGaps} gap(s) across ${mapsWithGaps} map(s).`
  );
  if (checkOnly) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
