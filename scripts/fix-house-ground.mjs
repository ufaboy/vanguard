#!/usr/bin/env node
/**
 * Ensures every cell occupied by HOUSE_1, HOUSE_2, or a 3D landmark's blocked footprint
 * has GROUND as its underlying surface across all map JSON files.
 *
 * Usage:
 *   node scripts/fix-house-ground.mjs [files...]
 *   node scripts/fix-house-ground.mjs --check [files...]
 */

import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { TileType } from '../public/src/game/terrains/surfaces.js';
import { landmarkBlockedCells } from '../public/src/game/terrains/landmarks.js';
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

export function findNonGroundBuildingCells(surfaceGrid, objectGrid, landmarks3d = []) {
  const size = surfaceGrid.length;
  const mismatched = [];
  const seen = new Set();

  const checkCell = (r, c) => {
    if (r < 0 || r >= size || c < 0 || c >= size) return;
    const key = `${r},${c}`;
    if (seen.has(key)) return;
    seen.add(key);
    if (surfaceGrid[r][c] !== TileType.GROUND) {
      mismatched.push({ r, c, surface: surfaceGrid[r][c] });
    }
  };

  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const obj = objectGrid[r][c];
      if (obj === TileType.HOUSE_1 || obj === TileType.HOUSE_2) {
        checkCell(r, c);
      }
    }
  }

  for (const lm of landmarks3d) {
    for (const { row, col } of landmarkBlockedCells(lm)) {
      checkCell(row, col);
    }
  }

  return mismatched;
}

async function processMapFile(filePath, checkOnly) {
  const raw = await fs.readFile(filePath, 'utf8');
  const map = JSON.parse(raw);
  if (!map.terrain || typeof map.terrain !== 'object' || Array.isArray(map.terrain)) {
    return [];
  }

  const size = Number(map.gridSize) || 40;
  const unpacked = unpackTerrain(map.terrain, size);
  const mismatched = findNonGroundBuildingCells(
    unpacked.surfaceGrid,
    unpacked.objectGrid,
    unpacked.landmarks3d
  );
  if (mismatched.length === 0 || checkOnly) return mismatched;

  for (const cell of mismatched) {
    unpacked.surfaceGrid[cell.r][cell.c] = TileType.GROUND;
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
  return mismatched;
}

async function main() {
  const { checkOnly, targets } = parseArgs(process.argv.slice(2));
  const files = await collectMapFiles(targets);

  let mapsChanged = 0;
  let totalCells = 0;

  for (const filePath of files) {
    const mismatched = await processMapFile(filePath, checkOnly);
    if (mismatched.length === 0) continue;
    mapsChanged++;
    totalCells += mismatched.length;
    const rel = path.relative(ROOT, filePath);
    console.log(`${checkOnly ? 'Found' : 'Fixed'} ${mismatched.length} cell(s) in ${rel}`);
  }

  if (totalCells === 0) {
    console.log(`All house and landmark cells already have GROUND surface across ${files.length} maps.`);
    return;
  }

  console.log(
    `${checkOnly ? 'Total found' : 'Total fixed'}: ${totalCells} cell(s) across ${mapsChanged} map(s).`
  );
  if (checkOnly) process.exitCode = 1;
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
