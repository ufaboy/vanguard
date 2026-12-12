// Shared map reader for the create-map scripts and scripts/audit-maps.mjs.
//
// Maps ship in the compact `terrain` format (the only format the game loads). While authoring, a draft may
// instead hold `surfaceLayout` / `objectLayout` (40 strings of 40 tokens each); `pack-map.mjs` turns a draft
// into a shipped map. Every reader here accepts both, and judges cells with the game's own tile catalog
// (`isTilePassable`, `SURFACE_CONFIGS`) instead of hard-coded token lists.
import { TileType, SURFACE_CONFIGS } from '../../../../public/src/game/terrains/surfaces.js';
import { isTilePassable } from '../../../../public/src/game/terrains/layers.js';
import { landmarkBlockedCells } from '../../../../public/src/game/terrains/landmarks.js';
import { worldObjectBlockedCells } from '../../../../public/src/game/terrains/world-objects.js';
import { unpackTerrain } from '../../../../public/src/game/terrains/terrain-format.js';
import { packTerrain } from '../../../../public/editor/src/terrain-pack.js';
import { computeBridgeLayout } from '../../../../public/editor/src/bridge-layout.js';
import { computeBuildingLayout } from '../../../../public/editor/src/building-layout.js';

/** Draft `surfaceLayout` tokens (same letters as the map editor). */
export const SURFACE_TOKENS = Object.freeze({
  '.': TileType.GROUND, G: TileType.GROUND, _: TileType.GROUND, ' ': TileType.GROUND,
  R: TileType.ROAD, P: TileType.PAVERS, g: TileType.GRAVEL, V: TileType.GRASS,
  S: TileType.SAND, N: TileType.SAND, '*': TileType.SNOW, m: TileType.MUD, '^': TileType.STONE,
  M: TileType.SWAMP, t: TileType.TRENCH, I: TileType.ICE, L: TileType.OIL_SLICK, W: TileType.DEEP_WATER,
  '#': TileType.RAIL,
});

/** Draft `objectLayout` tokens (same letters as the map editor). `H` marks the HQ (stored as `baseCell`). */
export const OBJECT_TOKENS = Object.freeze({
  B: TileType.BRICK, C: TileType.CONCRETE, F: TileType.FOREST, X: TileType.HEDGEHOG, Z: TileType.HEDGEHOG,
  D: TileType.BARREL, O: TileType.BARREL, Q: TileType.BOXES, K: TileType.CRATER, T: TileType.WATER_TOWER,
  '=': TileType.BRIDGE, A: TileType.HOUSE_1, P: TileType.HOUSE_2, J: TileType.CONTAINER,
  V: TileType.RAIL_CAR, M: TileType.LOCOMOTIVE,
  U: TileType.RUBBLE, L: TileType.OIL_SLICK, H: TileType.BASE, E: TileType.ENEMY_BASE,
});
const EMPTY_OBJECT_TOKENS = new Set(['.', '_', ' ']);

// Merged one-character view (`effectiveLayout`). Tokens are unique across both layers so the grid reads
// unambiguously: a draft's `P` pavers become `p`, rail-car `V` `v`, locomotive `M` `n`, etc.
const EFFECTIVE_SURFACE = new Map([
  [TileType.EMPTY, '.'], [TileType.GROUND, '.'], [TileType.ROAD, 'R'], [TileType.PAVERS, 'p'],
  [TileType.GRAVEL, 'g'], [TileType.GRASS, 'V'], [TileType.SAND, 'S'], [TileType.SNOW, '*'], [TileType.MUD, 'm'],
  [TileType.STONE, '^'], [TileType.SWAMP, 'M'], [TileType.TRENCH, 't'], [TileType.ICE, 'I'],
  [TileType.OIL_SLICK, 'L'], [TileType.DEEP_WATER, 'W'], [TileType.RAIL, 'r'],
]);
const EFFECTIVE_OBJECT = new Map([
  [TileType.BRICK, 'B'], [TileType.CONCRETE, 'C'], [TileType.FOREST, 'F'], [TileType.HEDGEHOG, 'X'],
  [TileType.BARREL, 'D'], [TileType.BOXES, 'Q'], [TileType.CRATER, 'K'], [TileType.WATER_TOWER, 'T'],
  [TileType.BRIDGE, '='], [TileType.RAIL_BRIDGE, '='], [TileType.HOUSE_1, 'A'], [TileType.HOUSE_2, 'P'],
  [TileType.CONTAINER, 'J'], [TileType.RAIL_CAR, 'v'],
  [TileType.LOCOMOTIVE, 'n'], [TileType.OIL_SLICK, 'L'], [TileType.RUBBLE, 'U'], [TileType.BASE, 'H'],
  [TileType.ENEMY_BASE, 'E'],
]);
/** Token for cells blocked by a `landmarks3d` monument (an indestructible wall at runtime). */
export const LANDMARK_TOKEN = '#';

const CONFIG_BY_TILE = new Map(Object.values(SURFACE_CONFIGS).map((cfg) => [cfg.tileId, cfg]));

const hasDraftLayers = (map) => Array.isArray(map.surfaceLayout) && Array.isArray(map.objectLayout);
const hasTerrain = (map) => map.terrain && typeof map.terrain === 'object' && !Array.isArray(map.terrain);

function parseDraft(map, size) {
  const errors = [];
  const rowsOk = (rows) => rows.length === size && rows.every((row) => typeof row === 'string' && row.length === size);
  if (!rowsOk(map.surfaceLayout) || !rowsOk(map.objectLayout)) {
    throw new Error(`${map.mapId || 'map'}: surfaceLayout and objectLayout must each be ${size} strings of ${size} tokens`);
  }
  const surfaceGrid = map.surfaceLayout.map((row, r) => [...row].map((ch, c) => {
    if (!(ch in SURFACE_TOKENS)) errors.push(`unknown surface token '${ch}' at (${r},${c})`);
    return SURFACE_TOKENS[ch] ?? TileType.GROUND;
  }));
  const hqCells = [];
  const objectGrid = map.objectLayout.map((row, r) => [...row].map((ch, c) => {
    if (EMPTY_OBJECT_TOKENS.has(ch)) return null;
    if (!(ch in OBJECT_TOKENS)) { errors.push(`unknown object token '${ch}' at (${r},${c})`); return null; }
    if (ch === 'H') { hqCells.push({ row: r, col: c }); return null; }
    return OBJECT_TOKENS[ch];
  }));
  if (errors.length) throw new Error(`${map.mapId || 'map'}: ${errors.slice(0, 8).join('; ')}${errors.length > 8 ? ` (+${errors.length - 8} more)` : ''}`);
  // The shipped format stores oil slicks in the object layer (`terrain.oil`): move a surface `L` there
  // (under a barrel or another object the oil is dropped, as the game cannot hold both).
  for (let r = 0; r < size; r++) for (let c = 0; c < size; c++) {
    if (surfaceGrid[r][c] !== TileType.OIL_SLICK) continue;
    surfaceGrid[r][c] = TileType.GROUND;
    if (objectGrid[r][c] == null && !hqCells.some((h) => h.row === r && h.col === c)) objectGrid[r][c] = TileType.OIL_SLICK;
  }
  return { surfaceGrid, objectGrid, hqCells, landmarks3d: map.landmarks3d || [] };
}

/**
 * Both layers of a map as TileType grids, from `terrain` or from a draft's layouts.
 * `objectGrid` includes the HQ (`BASE`) at `baseCell` + its right neighbour; `landmarkCells` holds blocked monument cells.
 */
export function mapGrids(map) {
  const size = map.gridSize || 40;
  let grids;
  if (hasDraftLayers(map)) {
    grids = parseDraft(map, size);
  } else if (hasTerrain(map)) {
    const u = unpackTerrain(map.terrain, size);
    grids = { surfaceGrid: u.surfaceGrid, objectGrid: u.objectGrid.map((row) => [...row]), hqCells: null, landmarks3d: u.landmarks3d, structures: u.structures || [] };
  } else {
    throw new Error(`${map.mapId || 'map'}: needs a terrain object (shipped map) or surfaceLayout/objectLayout (draft)`);
  }
  const base = map.baseCell || { row: 39, col: 19 };
  for (const col of [base.col, base.col + 1]) {
    if (base.row >= 0 && base.row < size && col >= 0 && col < size) grids.objectGrid[base.row][col] = TileType.BASE;
  }
  const landmarkCells = new Set([
    ...grids.landmarks3d.flatMap((entry) => landmarkBlockedCells(entry).map(({ row, col }) => `${row},${col}`)),
    ...(grids.structures || []).flatMap((entry) => worldObjectBlockedCells(entry).map(({ row, col }) => `${row},${col}`)),
  ]);
  return { size, ...grids, landmarkCells };
}

/**
 * Per-cell facts judged by the runtime catalog: `passable` (stock tracks, no water crossing),
 * `blocksShots` (shells stop here), `blocksSight`, `forest`, `water`, `empty` (no object, no landmark, dry land).
 */
export function cellInfo(map) {
  const g = mapGrids(map);
  return g.surfaceGrid.map((row, r) => row.map((surface, c) => {
    const object = g.objectGrid[r][c] ?? null;
    const landmark = g.landmarkCells.has(`${r},${c}`);
    const top = landmark ? TileType.LANDMARK : object ?? surface;
    const cfg = CONFIG_BY_TILE.get(top);
    return {
      surface, object, landmark, top,
      passable: isTilePassable(top),
      blocksShots: Boolean(cfg?.blocksProjectiles),
      blocksSight: Boolean(cfg?.blocksLineOfSight),
      destructible: Boolean(cfg?.destructible) && !landmark,
      forest: object === TileType.FOREST,
      water: surface === TileType.DEEP_WATER && object == null,
      empty: object == null && !landmark && surface !== TileType.DEEP_WATER,
    };
  }));
}

/** Flattens a map into one character per cell: the object token when present, otherwise the surface token. Landmark cells read `#`. */
export function effectiveLayout(map) {
  const g = mapGrids(map);
  return g.surfaceGrid.map((row, r) => row.map((surface, c) => {
    if (g.landmarkCells.has(`${r},${c}`)) return LANDMARK_TOKEN;
    const object = g.objectGrid[r][c];
    if (object != null) return EFFECTIVE_OBJECT.get(object) ?? '?';
    return EFFECTIVE_SURFACE.get(surface) ?? '?';
  }).join(''));
}

/**
 * Returns the map in the shipped `terrain` format. A draft's layouts are packed (bridge spans and building
 * styles recomputed like the editor does) and its `surfaceLayout` / `objectLayout` / `landmarks3d` /
 * `decals` / `props` / `mines` / `mineSigns` / rail-piece keys are folded into `terrain`.
 */
export function toTerrainMap(map) {
  if (!hasDraftLayers(map)) return map;
  const { surfaceGrid, objectGrid, hqCells, landmarks3d } = parseDraft(map, map.gridSize || 40);
  if (hqCells.length) {
    const base = map.baseCell;
    const ok = base && hqCells.length === 2 && hqCells.some((c) => c.row === base.row && c.col === base.col)
      && hqCells.some((c) => c.row === base.row && c.col === base.col + 1);
    if (!ok) throw new Error(`${map.mapId || 'map'}: the H cells ${JSON.stringify(hqCells)} must be baseCell and its right neighbour`);
  }
  const buildingLayout = computeBuildingLayout(objectGrid, map.environment?.theme || 'urban');
  const terrain = packTerrain({
    surfaceGrid,
    objectGrid,
    bridges: computeBridgeLayout(objectGrid, surfaceGrid),
    buildingLayout,
    landmarks3d,
    decals: map.decals || [],
    props: map.props || [],
    mines: map.mines || [],
    mineSigns: map.mineSigns || [],
    railCurves: map.railCurves || [],
    railTJunctions: map.railTJunctions || [],
    railTJunctionsLeft: map.railTJunctionsLeft || [],
  });
  const out = { ...map, terrain };
  for (const key of ['surfaceLayout', 'objectLayout', 'landmarks3d', 'decals', 'props', 'mines', 'mineSigns',
    'railCurves', 'railTJunctions', 'railTJunctionsLeft']) delete out[key];
  return out;
}
