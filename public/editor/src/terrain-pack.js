/**
 * Packs 2D editor grids and entity lists into a grouped compact `terrain` object
 * of tuples and formats map JSON cleanly with single-line tuples/short structures.
 */

import { TileType } from '../../src/game/terrains/surfaces.js';
import { railCurveCells, railTJunctionCells, railTJunctionLeftCells } from '../../src/game/terrains/terrain-format.js';

const TILE_TO_SURFACE_NAME = new Map([
  [TileType.ROAD, 'road'],
  [TileType.DEEP_WATER, 'deep_water'],
  [TileType.ICE, 'ice'],
  [TileType.SAND, 'sand'],
  [TileType.STONE, 'stone'],
  [TileType.GRASS, 'grass'],
  [TileType.SWAMP, 'swamp'],
  [TileType.RAIL, 'rail'],
  [TileType.TRENCH, 'trench'],
  [TileType.SNOW, 'snow'],
  [TileType.GRAVEL, 'gravel'],
  [TileType.MUD, 'mud'],
  [TileType.PAVERS, 'pavers'],
  [TileType.OIL_SLICK, 'oil'],
  [TileType.ASH, 'ash'],
]);

const TILE_TO_OBJECT_NAME = new Map([
  [TileType.BRICK, 'brick'],
  [TileType.CONCRETE, 'concrete'],
  [TileType.FOREST, 'forest'],
  [TileType.HEDGEHOG, 'hedgehog'],
  [TileType.BARREL, 'barrel'],
  [TileType.BOXES, 'boxes'],
  [TileType.CRATER, 'crater'],
  [TileType.RUBBLE, 'rubble'],
  [TileType.WATER_TOWER, 'water_tower'],
  [TileType.BRIDGE, 'bridge'],
  [TileType.HOUSE_1, 'house1'],
  [TileType.HOUSE_2, 'house2'],
  [TileType.CONTAINER, 'container'],
  [TileType.RAIL_CAR, 'rail_car'],
  [TileType.LOCOMOTIVE, 'locomotive'],
  [TileType.RAIL_BRIDGE, 'rail_bridge'],
  [TileType.ENEMY_BASE, 'enemy_base'],
]);

function packRects(rows, cols, getKey) {
  const visited = Array.from({ length: rows }, () => new Uint8Array(cols));
  const rects = [];

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (visited[r][c]) continue;
      const key = getKey(r, c);
      if (key == null) continue;

      let w = 1;
      while (c + w < cols && !visited[r][c + w] && getKey(r, c + w) === key) w++;

      let h = 1;
      while (r + h < rows) {
        let ok = true;
        for (let dc = 0; dc < w; dc++) {
          if (visited[r + h][c + dc] || getKey(r + h, c + dc) !== key) {
            ok = false;
            break;
          }
        }
        if (!ok) break;
        h++;
      }

      for (let dr = 0; dr < h; dr++) {
        for (let dc = 0; dc < w; dc++) visited[r + dr][c + dc] = 1;
      }

      rects.push({ key, r, c, h, w });
    }
  }
  return rects;
}

function pushGroup(terrain, key, tuple) {
  if (!terrain[key]) terrain[key] = [];
  terrain[key].push(tuple);
}

/**
 * Packs grids and cell entities into a grouped `terrain` object:
 * `{ water: [[r,c,h,w], ...], bridge: [[r,c,h,w,dir]], house2: [[r,c,h,w,style]], ... }`.
 */
export function packTerrain({
  surfaceGrid,
  objectGrid,
  bridges = [],
  railCurves = [],
  railTJunctions = [],
  railTJunctionsLeft = [],
  buildingLayout = new Map(),
  tacticalStyles = null,
  objectRotations = null,
  landmarks3d = [],
  structures = [],
  powerups = [],
  mines = [],
  mineSigns = [],
  decals = [],
  props = [],
  turrets = [],
  railBridges = [],
  fixedObjects = [],
}) {
  const rows = surfaceGrid?.length || objectGrid?.length || 0;
  const cols = surfaceGrid?.[0]?.length || objectGrid?.[0]?.length || 0;
  const terrain = {};

  const railCurveCellSet = new Set();
  for (const rc of railCurves) {
    for (const cell of railCurveCells(rc.row, rc.col, rc.rotation || 0)) {
      railCurveCellSet.add(`${cell.row},${cell.col}`);
    }
  }
  for (const rt of railTJunctions) {
    for (const cell of railTJunctionCells(rt.row, rt.col, rt.rotation || 0)) {
      railCurveCellSet.add(`${cell.row},${cell.col}`);
    }
  }
  for (const rt of railTJunctionsLeft) {
    for (const cell of railTJunctionLeftCells(rt.row, rt.col, rt.rotation || 0)) {
      railCurveCellSet.add(`${cell.row},${cell.col}`);
    }
  }

  // 1. Surfaces
  for (const rect of packRects(rows, cols, (r, c) => {
    const t = surfaceGrid[r][c];
    if (t === TileType.RAIL && railCurveCellSet.has(`${r},${c}`)) return null;
    return t === TileType.EMPTY ? null : TILE_TO_SURFACE_NAME.get(t) ?? null;
  })) {
    pushGroup(
      terrain,
      rect.key,
      rect.h === 1 && rect.w === 1 ? [rect.r, rect.c] : [rect.r, rect.c, rect.h, rect.w]
    );
  }

  // 2. Standard objects (excluding BASE, LANDMARK, BRIDGE, HOUSE_1, HOUSE_2)
  for (const rect of packRects(rows, cols, (r, c) => {
    const t = objectGrid[r][c];
    if (
      t == null ||
      t === TileType.BASE ||
      t === TileType.LANDMARK ||
      t === TileType.BRIDGE ||
      t === TileType.RAIL_BRIDGE ||
      t === TileType.CONTAINER ||
      t === TileType.LOCOMOTIVE ||
      t === TileType.HOUSE_1 ||
      t === TileType.HOUSE_2
    ) {
      return null;
    }
    const name = TILE_TO_OBJECT_NAME.get(t);
    if (!name) return null;
    if ((t === TileType.CONTAINER || t === TileType.RAIL_CAR) && tacticalStyles?.[r]?.[c] >= 0) {
      return `${name}:${tacticalStyles[r][c]}`;
    }
    return name;
  })) {
    const [name, styleStr] = rect.key.split(':');
    if (styleStr !== undefined) {
      pushGroup(terrain, name, [rect.r, rect.c, rect.h, rect.w, Number(styleStr)]);
    } else {
      pushGroup(
        terrain,
        name,
        rect.h === 1 && rect.w === 1 ? [rect.r, rect.c] : [rect.r, rect.c, rect.h, rect.w]
      );
    }
  }

  // 3. Bridges
  for (const b of bridges) {
    pushGroup(terrain, 'bridge', [
      b.row,
      b.col,
      b.rows,
      b.cols,
      b.orientation === 'ew' ? 'ew' : 'ns',
    ]);
  }

  // Railroad bridges are object overlays, stored separately so trains can occupy their cells.
  const railBridgeCells = new Set(railBridges.map(({ row, col }) => `${row},${col}`));
  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      if (objectGrid[r][c] === TileType.RAIL_BRIDGE) railBridgeCells.add(`${r},${c}`);
    }
  }
  for (const key of railBridgeCells) {
    const [row, col] = key.split(',').map(Number);
    pushGroup(terrain, 'rail_bridge', [row, col]);
  }

  // 4. Houses (grouped by tile + baked style)
  for (const rect of packRects(rows, cols, (r, c) => {
    const t = objectGrid[r][c];
    if (t !== TileType.HOUSE_1 && t !== TileType.HOUSE_2) return null;
    const style = buildingLayout.get(`${r},${c}`)?.style ?? 0;
    return `${t}:${style}`;
  })) {
    const [tileStr, styleStr] = rect.key.split(':');
    const name = Number(tileStr) === TileType.HOUSE_2 ? 'house2' : 'house1';
    pushGroup(terrain, name, [rect.r, rect.c, rect.h, rect.w, Number(styleStr)]);
  }

  // 5. Point entities (fixed_object before rotations so orientation & defaults are clear)
  for (const rc of railCurves) {
    pushGroup(
      terrain,
      'rail_curve',
      rc.rotation ? [rc.row, rc.col, rc.rotation] : [rc.row, rc.col]
    );
  }
  for (const rt of railTJunctions) {
    pushGroup(
      terrain,
      'rail_t_junction',
      rt.rotation ? [rt.row, rt.col, rt.rotation] : [rt.row, rt.col]
    );
  }
  for (const rt of railTJunctionsLeft) {
    pushGroup(
      terrain,
      'rail_t_junction_left',
      rt.rotation ? [rt.row, rt.col, rt.rotation] : [rt.row, rt.col]
    );
  }
  const ewFixedCells = new Set();
  for (const item of fixedObjects) {
    if (item.orientation === 'ew') {
      ewFixedCells.add(`${item.row},${item.col}`);
      ewFixedCells.add(`${item.row},${item.col + 1}`);
    }
    const colorIndex = item.colorIndex ?? tacticalStyles?.[item.row]?.[item.col] ?? -1;
    pushGroup(terrain, 'fixed_object', [
      item.kind,
      item.row,
      item.col,
      item.orientation === 'ew' ? 'ew' : 'ns',
      ...(item.kind === 'container' && colorIndex >= 0 ? [colorIndex] : []),
    ]);
  }
  for (const lm of landmarks3d) {
    pushGroup(
      terrain,
      'landmark',
      lm.rotation ? [lm.kind, lm.row, lm.col, lm.rotation] : [lm.kind, lm.row, lm.col]
    );
  }
  for (const st of structures) {
    if (st.kind === 'iron_factory') {
      pushGroup(terrain, 'structure', [st.kind, st.row, st.col, st.rotation || 0, st.interval, st.tanks]);
      continue;
    }
    pushGroup(
      terrain,
      'structure',
      st.rotation ? [st.kind, st.row, st.col, st.rotation] : [st.kind, st.row, st.col]
    );
  }
  for (const pw of powerups) {
    pushGroup(terrain, 'powerup', [pw.type, pw.row, pw.col]);
  }

  // 6. Non-zero grid object rotations (90 / 180 / 270; skip default 90° on 'ew' fixed_object)
  if (objectRotations) {
    for (const rect of packRects(rows, cols, (r, c) => {
      const t = objectGrid[r][c];
      if (t == null || t === TileType.BASE || t === TileType.LANDMARK || t === TileType.BRIDGE || t === TileType.RAIL_BRIDGE) {
        return null;
      }
      const deg = objectRotations[r]?.[c] || 0;
      if (!deg) return null;
      if (deg === 90 && ewFixedCells.has(`${r},${c}`)) return null;
      return String(deg);
    })) {
      const deg = Number(rect.key);
      pushGroup(
        terrain,
        'rotations',
        rect.h === 1 && rect.w === 1 ? [rect.r, rect.c, deg] : [rect.r, rect.c, rect.h, rect.w, deg]
      );
    }
  }
  for (const m of mines) {
    pushGroup(terrain, 'mine', [m.row, m.col]);
  }
  for (const ms of mineSigns) {
    pushGroup(
      terrain,
      'mine_sign',
      ms.rotation ? [ms.row, ms.col, ms.rotation] : [ms.row, ms.col]
    );
  }
  for (const d of decals) {
    if (d.rotation) {
      pushGroup(terrain, 'decal', [d.kind, d.row, d.col, d.size || 1, d.text ?? null, d.rotation]);
    } else if (d.text != null) {
      pushGroup(terrain, 'decal', [d.kind, d.row, d.col, d.size || 1, d.text]);
    } else if (d.size && d.size !== 1) {
      pushGroup(terrain, 'decal', [d.kind, d.row, d.col, d.size]);
    } else {
      pushGroup(terrain, 'decal', [d.kind, d.row, d.col]);
    }
  }
  for (const p of props) {
    pushGroup(
      terrain,
      'prop',
      p.rotation ? [p.kind, p.row, p.col, p.rotation] : [p.kind, p.row, p.col]
    );
  }
  for (const tur of turrets) {
    const kind = String(tur.type || '').toLowerCase();
    pushGroup(
      terrain,
      'turret',
      tur.rotation ? [kind, tur.row, tur.col, tur.rotation] : [kind, tur.row, tur.col]
    );
  }

  return terrain;
}

function formatCompactValue(val, indent = 0, forceSingleLineArray = false) {
  if (val === null || typeof val !== 'object') {
    return JSON.stringify(val);
  }
  const pad = ' '.repeat(indent);
  const childPad = ' '.repeat(indent + 2);

  if (Array.isArray(val)) {
    if (val.length === 0) return '[]';
    const inline = JSON.stringify(val);
    if (forceSingleLineArray || inline.length <= 120) {
      return inline;
    }
    const items = val.map((item) => `${childPad}${formatCompactValue(item, indent + 2)}`);
    return `[\n${items.join(',\n')}\n${pad}]`;
  }

  const entries = Object.entries(val).filter(([, v]) => v !== undefined);
  if (entries.length === 0) return '{}';
  const inline = JSON.stringify(val);
  if (inline.length <= 120 && indent > 0) {
    return inline;
  }
  const lines = entries.map(([k, v]) => {
    const isTerrainRoot = indent === 0 && k === 'terrain' && v && typeof v === 'object' && !Array.isArray(v);
    if (isTerrainRoot) {
      const tEntries = Object.entries(v).filter(([, tv]) => Array.isArray(tv) && tv.length > 0);
      if (tEntries.length === 0) return `${childPad}${JSON.stringify(k)}: {}`;
      const tLines = tEntries.map(([tk, tv]) => `    ${JSON.stringify(tk)}: ${JSON.stringify(tv)}`);
      return `${childPad}${JSON.stringify(k)}: {\n${tLines.join(',\n')}\n${childPad}}`;
    }
    return `${childPad}${JSON.stringify(k)}: ${formatCompactValue(v, indent + 2)}`;
  });
  return `{\n${lines.join(',\n')}\n${pad}}`;
}

/**
 * Formats a map object with 2-space indentation, single-line `terrain` type groups,
 * and compact single-line formatting for short objects/arrays (<= 120 chars).
 */
export function formatMapJson(mapObj) {
  return formatCompactValue(mapObj, 0) + '\n';
}
