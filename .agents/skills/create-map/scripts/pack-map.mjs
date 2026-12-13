#!/usr/bin/env node
// Converts between an authoring draft (surfaceLayout / objectLayout) and the shipped `terrain` map format.
//
//   node .agents/skills/create-map/scripts/pack-map.mjs <draft.json> <map.json>          draft -> shipped map
//   node .agents/skills/create-map/scripts/pack-map.mjs --unpack <map.json> <draft.json> shipped map -> draft
//
// Packing recomputes bridge spans and building styles like the editor. Run `node scripts/bake-map.mjs <map.json>`
// afterwards so the oil / layer-compat / tactical-color passes match every other map.
import fs from 'node:fs';
import path from 'node:path';
import { mapGrids, toTerrainMap } from './layered-layout.mjs';
import { unpackTerrain } from '../../../../public/src/game/terrains/terrain-format.js';
import { formatMapJson } from '../../../../public/editor/src/terrain-pack.js';
import { TileType } from '../../../../public/src/game/terrains/surfaces.js';
import { SURFACE_TOKENS, OBJECT_TOKENS } from './layered-layout.mjs';

const firstToken = (table) => {
  const out = new Map();
  for (const [token, tile] of Object.entries(table)) if (!out.has(tile)) out.set(tile, token);
  return out;
};
const SURFACE_CHAR = firstToken(SURFACE_TOKENS);
SURFACE_CHAR.set(TileType.EMPTY, '.');
const OBJECT_CHAR = firstToken(OBJECT_TOKENS);
OBJECT_CHAR.set(TileType.RAIL_BRIDGE, '=');

function unpack(map) {
  const u = unpackTerrain(map.terrain, map.gridSize || 40);
  const g = mapGrids(map); // adds the HQ cells
  const unknown = [];
  const surfaceLayout = u.surfaceGrid.map((row, r) => row.map((t, c) => {
    const ch = SURFACE_CHAR.get(t);
    if (!ch) unknown.push(`surface ${t} at (${r},${c})`);
    return ch ?? '.';
  }).join(''));
  const objectLayout = g.objectGrid.map((row, r) => row.map((t, c) => {
    if (t == null) return '.';
    const ch = OBJECT_CHAR.get(t);
    if (!ch) unknown.push(`object ${t} at (${r},${c})`);
    return ch ?? '.';
  }).join(''));
  if (u.railBridges.length || u.fixedObjects.length || u.powerups.length) {
    console.warn('warning: rail bridges, containers / locomotives and authored powerups are not round-tripped by --unpack; re-add them after packing.');
  }
  if (unknown.length) console.warn(`warning: no draft token for ${unknown.slice(0, 5).join(', ')}`);
  const draft = { ...map, surfaceLayout, objectLayout, landmarks3d: u.landmarks3d, decals: u.decals, props: u.props,
    mines: u.mines, mineSigns: u.mineSigns, railCurves: u.railCurves, railTJunctions: u.railTJunctions,
    railTJunctionsLeft: u.railTJunctionsLeft };
  delete draft.terrain;
  return draft;
}

const args = process.argv.slice(2);
const unpackMode = args[0] === '--unpack';
const [input, output] = unpackMode ? args.slice(1) : args;
if (!input || !output) {
  console.error('Usage: pack-map.mjs <draft.json> <map.json> | pack-map.mjs --unpack <map.json> <draft.json>');
  process.exit(2);
}
const map = JSON.parse(fs.readFileSync(path.resolve(input), 'utf8'));
if (unpackMode) {
  fs.writeFileSync(path.resolve(output), `${JSON.stringify(unpack(map), null, 2)}\n`, 'utf8');
} else {
  fs.writeFileSync(path.resolve(output), formatMapJson(toTerrainMap(map)), 'utf8');
}
console.log(`Wrote ${output}`);
