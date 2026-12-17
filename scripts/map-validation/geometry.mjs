/**
 * Domain 2: Geometry, roads, bridges, railroads, and strict `decorate-map` rules.
 * Errors: broken geometry, forbidden placements, strict prop/decal rules.
 * Warnings: 3x3 road patches, enclosed non-industrial house cores, high prop/decal density.
 */
import { TileType } from '../../public/src/game/terrains/surfaces.js';
import { unpackTerrain } from '../../public/src/game/terrains/terrain-format.js';
import { validateRailroadLayout } from '../../public/src/game/terrains/rail-rules.js';
import { cellInfo, effectiveLayout, toTerrainMap } from '../../.agents/skills/create-map/scripts/layered-layout.mjs';

const DECAL_GROUND_TOKENS = new Set(['.', 'R', 'p', 'g', 'K', 'L', 'M', 'I', 'S', '^', '*', 'm']);
const SHRUB_SURFACES = new Set([
  TileType.GROUND, TileType.EMPTY, TileType.GRASS, TileType.SAND, TileType.SNOW,
]);
const GRAVEL_SURFACES = new Set([
  TileType.GROUND, TileType.EMPTY, TileType.SAND, TileType.ASH,
  TileType.GRASS, TileType.PAVERS, TileType.SWAMP, TileType.MUD,
]);
const PROP_FORBIDDEN_SURFACES = new Set([
  TileType.DEEP_WATER, TileType.ICE, TileType.BRIDGE,
  TileType.RAIL_BRIDGE, TileType.RAIL, TileType.TRENCH,
]);
const DECAL_FORBIDDEN_SURFACES = new Set([
  TileType.DEEP_WATER, TileType.ICE, TileType.BRIDGE, TileType.RAIL_BRIDGE,
]);
const HAZARD_OBJECTS = new Set([
  TileType.BARREL, TileType.WATER_TOWER, TileType.OIL_SLICK,
  TileType.HEDGEHOG, TileType.CONTAINER,
]);
const ROAD_ALLOWED_OBJECTS = new Set([
  TileType.BRICK, TileType.CONCRETE, TileType.HEDGEHOG,
  TileType.BOXES, TileType.BARREL, TileType.OIL_SLICK, TileType.RUBBLE, TileType.ENEMY_BASE,
]);
const ROADBLOCK_OBJECTS = new Set([
  TileType.BRICK, TileType.CONCRETE, TileType.HEDGEHOG,
  TileType.BOXES, TileType.BARREL, TileType.ENEMY_BASE,
]);
const ROAD_ALLOWED_PROPS = new Set(['barricade', 'car']);

function traceSegmentCells(r0, c0, r1, c1) {
  const cells = [];
  const steps = Math.max(Math.abs(r1 - r0), Math.abs(c1 - c0));
  for (let i = 0; i <= steps; i++) {
    const r = Math.round(r0 + ((r1 - r0) * i) / Math.max(1, steps));
    const c = Math.round(c0 + ((c1 - c0) * i) / Math.max(1, steps));
    cells.push([r, c]);
  }
  return cells;
}

function findConnectedComponents(cells) {
  const set = new Set(cells.map(([r, c]) => `${r},${c}`));
  const visited = new Set();
  const comps = [];
  for (const [r, c] of cells) {
    const startKey = `${r},${c}`;
    if (visited.has(startKey)) continue;
    const queue = [[r, c]];
    visited.add(startKey);
    const comp = [];
    for (let i = 0; i < queue.length; i++) {
      const [cr, cc] = queue[i];
      comp.push([cr, cc]);
      for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const nr = cr + dr;
        const nc = cc + dc;
        const nk = `${nr},${nc}`;
        if (set.has(nk) && !visited.has(nk)) {
          visited.add(nk);
          queue.push([nr, nc]);
        }
      }
    }
    comps.push(comp);
  }
  return comps;
}

/**
 * Validates Domain 2 (Geometry & Visual Hygiene).
 * @param {object} rawMap
 * @returns {{ errors: Array<{ code: string, message: string }>, warnings: Array<{ code: string, message: string }> }}
 */
export function validateGeometry(rawMap) {
  const errors = [];
  const warnings = [];
  const addErr = (code, message) => errors.push({ code, message });
  const addWarn = (code, message) => warnings.push({ code, message });

  const size = rawMap.gridSize ?? 40;
  const map = toTerrainMap(rawMap);
  const layout = effectiveLayout(rawMap);
  const info = cellInfo(rawMap);
  const terrain = unpackTerrain(map.terrain, size);

  const inBounds = (r, c) => r >= 0 && c >= 0 && r < size && c < size;
  const passable = (r, c) => inBounds(r, c) && info[r][c].passable;
  const solidAt = (r, c) => inBounds(r, c) && !info[r][c].passable;
  const roadAt = (r, c) => inBounds(r, c) && info[r][c].surface === TileType.ROAD;

  // 1. Road cleanliness: allow destructible roadblocks/crates/barricades/cars/mines/mobile enemy HQ; flag houses, landmarks, forests, allied bases, lamps, fences, shrubs, fixedObjects, turrets
  const wideRoadCenters = [];
  const roadCells = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!roadAt(r, c)) continue;
      roadCells.push([r, c]);
      if (info[r][c].landmark || (info[r][c].object != null && !ROAD_ALLOWED_OBJECTS.has(info[r][c].object))) {
        addErr('road_object', `${info[r][c].landmark ? 'Landmark' : `Object '${layout[r][c]}'`} on ROAD at (${r},${c})`);
      }
      if ([-1, 0, 1].every((dr) => [-1, 0, 1].every((dc) => roadAt(r + dr, c + dc)))) {
        wideRoadCenters.push(`(${r},${c})`);
      }
    }
  }
  if (wideRoadCenters.length > 0) {
    addWarn('road_width', `3x3 ROAD patches centered at ${wideRoadCenters.join(', ')} (verify 3-cell-wide road is intentional)`);
  }

  for (const item of terrain.props || []) {
    if (roadAt(item.row, item.col) && !ROAD_ALLOWED_PROPS.has(item.kind)) {
      addErr('road_object', `${item.kind} on ROAD at (${item.row},${item.col})`);
    }
  }
  for (const key of ['fixedObjects', 'turrets']) {
    for (const item of terrain[key] || []) {
      if (roadAt(item.row, item.col)) {
        addErr('road_object', `${item.kind || item.type || key} on ROAD at (${item.row},${item.col})`);
      }
    }
  }

  // 2. Road stubs (<= 2 cells)
  for (const comp of findConnectedComponents(roadCells)) {
    if (comp.length <= 2) {
      addErr('road_stub', `Isolated ROAD stub of length ${comp.length} at (${comp[0][0]},${comp[0][1]})`);
    }
  }

  // 3. Road interrupted along its direction of travel by 1-2 non-roadblock solid tiles
  const isBlockingNonRoadblock = (r, c) => solidAt(r, c) && !ROADBLOCK_OBJECTS.has(info[r][c].object);
  const isPerpDoubleLane = (r, c, dr, dc) => {
    const [pr, pc] = [dc, dr]; // perpendicular axis: (0,1) for NS, (1,0) for EW
    return (
      (roadAt(r + pr, c + pc) && roadAt(r - dr + pr, c - dc + pc)) ||
      (roadAt(r - pr, c - pc) && roadAt(r - dr - pr, c - dc - pc))
    );
  };
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (layout[r]?.[c] !== 'R') continue;
      for (const [dr, dc] of [[0, 1], [1, 0]]) {
        if (isPerpDoubleLane(r, c, dr, dc)) continue;
        const r1 = r + dr, c1 = c + dc;
        const r2 = r + 2 * dr, c2 = c + 2 * dc;
        const r3 = r + 3 * dr, c3 = c + 3 * dc;
        if (isBlockingNonRoadblock(r1, c1) && layout[r2]?.[c2] === 'R' && roadAt(r - dr, c - dc) && roadAt(r3, c3)) {
          addErr('road_blocked', `ROAD (${r},${c})->(${r2},${c2}) blocked by '${layout[r1][c1]}' at (${r1},${c1})`);
        } else if (
          isBlockingNonRoadblock(r1, c1) && isBlockingNonRoadblock(r2, c2) && layout[r3]?.[c3] === 'R' &&
          roadAt(r - dr, c - dc) && roadAt(r + 4 * dr, c + 4 * dc)
        ) {
          addErr('road_blocked', `ROAD (${r},${c})->(${r3},${c3}) blocked by '${layout[r1][c1]}${layout[r2][c2]}' at (${r1},${c1})`);
        }
      }
    }
  }

  // 4. Bridge approach connectivity: each bridge end must touch map boundary OR have a passable/destructible approach
  const approachOk = (r, c) => inBounds(r, c) && (info[r][c].passable || info[r][c].destructible);
  for (const br of terrain.bridges || []) {
    const isEW = br.orientation === 'ew';
    let hasStartApproach = isEW ? br.col === 0 : br.row === 0;
    let hasEndApproach = isEW ? br.col + br.cols === size : br.row + br.rows === size;
    if (isEW) {
      for (let dr = 0; dr < br.rows; dr++) {
        if (approachOk(br.row + dr, br.col - 1)) hasStartApproach = true;
        if (approachOk(br.row + dr, br.col + br.cols)) hasEndApproach = true;
      }
    } else {
      for (let dc = 0; dc < br.cols; dc++) {
        if (approachOk(br.row - 1, br.col + dc)) hasStartApproach = true;
        if (approachOk(br.row + br.rows, br.col + dc)) hasEndApproach = true;
      }
    }
    if (!hasStartApproach || !hasEndApproach) {
      addErr('bridge_disconnected', `Bridge (${br.orientation}) at (${br.row},${br.col}) ${br.rows}x${br.cols} lacks passable approach on ${!hasStartApproach && !hasEndApproach ? 'both ends' : !hasStartApproach ? 'start end' : 'far end'}`);
    }
  }

  // 5. Railroad rules
  const railCheck = validateRailroadLayout(terrain);
  for (const iss of railCheck.issues) {
    if (iss.code === 'rail_missing_train') continue;
    addErr(iss.code, iss.message);
  }

  // 6. Strict `decorate-map` rules for `terrain.prop`
  const base = rawMap.baseCell;
  const spawn = rawMap.playerSpawnCell;
  const entrances = rawMap.enemies?.entrances || [];
  const nearBase = (r, c, margin) => {
    if (!base) return false;
    const d1 = Math.max(Math.abs(r - base.row), Math.abs(c - base.col));
    const d2 = Math.max(Math.abs(r - base.row), Math.abs(c - (base.col + 1)));
    return Math.min(d1, d2) <= margin;
  };
  const nearCell = (cell, r, c, margin) =>
    cell && Math.max(Math.abs(r - cell.row), Math.abs(c - cell.col)) <= margin;

  // Build decal lookup for lamp / car checks
  const decalAt = new Map();
  for (const d of terrain.decals || []) {
    const key = `${Math.round(d.row)},${Math.round(d.col)}`;
    if (!decalAt.has(key)) decalAt.set(key, []);
    decalAt.get(key).push(d);
  }

  const fenceCells = [];
  let carCount = 0;
  for (const prop of terrain.props || []) {
    const { kind, row: r, col: c, rotation = 0 } = prop;
    const cell = info[r]?.[c];
    if (!cell) continue;

    if (kind === 'car_wreck') {
      addErr('prop_car_wreck', `Authored car_wreck at (${r},${c}) is forbidden (wrecks are created dynamically)`);
      continue;
    }
    if (cell.object != null || cell.landmark) {
      addErr('prop_occupied', `Prop '${kind}' at (${r},${c}) overlaps existing object or landmark`);
    }
    if (PROP_FORBIDDEN_SURFACES.has(cell.surface)) {
      addErr('prop_bad_surface', `Prop '${kind}' at (${r},${c}) on forbidden surface (${cell.surface})`);
    }
    if (nearBase(r, c, 2)) {
      addErr('prop_safe_zone', `Prop '${kind}' at (${r},${c}) intrudes on HQ +2 safe zone`);
    }
    if (nearCell(spawn, r, c, 1)) {
      addErr('prop_safe_zone', `Prop '${kind}' at (${r},${c}) intrudes on playerSpawnCell +1 margin`);
    }
    if (entrances.some((e) => nearCell(e, r, c, 1))) {
      addErr('prop_safe_zone', `Prop '${kind}' at (${r},${c}) intrudes on enemy entrance +1 margin`);
    }

    // Narrow 1-cell corridor check: opposite pair passable while perpendicular pair is impassable
    const nPass = passable(r - 1, c), sPass = passable(r + 1, c);
    const wPass = passable(r, c - 1), ePass = passable(r, c + 1);
    if ((nPass && sPass && !wPass && !ePass) || (wPass && ePass && !nPass && !sPass)) {
      addErr('prop_blocks_corridor', `Prop '${kind}' at (${r},${c}) blocks a 1-cell corridor`);
    }

    if (kind === 'car') {
      carCount++;
      if (nearBase(r, c, 4) || nearCell(spawn, r, c, 4)) {
        addErr('prop_car_too_close', `Explosive car at (${r},${c}) must be >= 5 cells from HQ and playerSpawnCell`);
      }
    } else if (kind === 'fence') {
      fenceCells.push([r, c]);
    } else if (kind === 'shrub') {
      if (!SHRUB_SURFACES.has(cell.surface)) {
        addErr('prop_shrub_surface', `Shrub at (${r},${c}) must sit on natural ground (GRASS/GROUND/SAND/SNOW), got surface ${cell.surface}`);
      }
    } else if (kind === 'lamp') {
      const rot = (((Number(rotation) || 0) % 360) + 360) % 360;
      const [dr, dc] = rot === 0 ? [0, 1] : rot === 90 ? [-1, 0] : rot === 180 ? [0, -1] : [1, 0];
      const tr = r + dr, tc = c + dc;
      const target = info[tr]?.[tc];
      const targetDecals = decalAt.get(`${tr},${tc}`) || [];
      const facesValidTarget = target && (
        target.surface === TileType.ROAD ||
        target.surface === TileType.PAVERS ||
        target.object === TileType.BRIDGE ||
        targetDecals.some((d) => d.kind === 'parking' || d.kind === 'loading')
      );
      if (!facesValidTarget) {
        addErr('prop_lamp_orientation', `Lamp at (${r},${c}) rot=${rot} arm points to (${tr},${tc}) which is not ROAD/PAVERS/BRIDGE/parking/loading`);
      }
    }
  }

  if (carCount > 4) {
    addErr('prop_car_limit', `Too many intact cars (${carCount} > 4 max)`);
  }
  for (const comp of findConnectedComponents(fenceCells)) {
    if (comp.length < 2) {
      addErr('prop_stray_fence', `Single-cell stray fence at (${comp[0][0]},${comp[0][1]}); fences must be lines of >= 2 cells`);
    }
  }

  // 7. Strict `decorate-map` rules for `terrain.decal`
  let helipadCount = 0;
  const gravelCells = [];
  let nonGravelDecalCount = 0;
  const mineSet = new Set((terrain.mines || []).map((m) => `${m.row},${m.col}`));

  for (const d of terrain.decals || []) {
    const { kind, row, col, rotation = 0, text } = d;
    const r = Math.round(row);
    const c = Math.round(col);
    const cell = info[r]?.[c];
    if (kind !== 'gravel_road') nonGravelDecalCount++;

    if (kind === 'crosswalk') {
      if (!roadAt(r, c)) {
        addErr('decal_crosswalk_surface', `Crosswalk at (${row},${col}) must be on ROAD`);
      } else {
        const ns = roadAt(r - 1, c) && roadAt(r + 1, c);
        const ew = roadAt(r, c - 1) && roadAt(r, c + 1);
        const rot = (((Number(rotation) || 0) % 180) + 180) % 180;
        if (ns && ew) {
          addErr('decal_crosswalk_junction', `Crosswalk at (${row},${col}) is on an intersection, not a straight road`);
        } else if (!ns && !ew) {
          addErr('decal_crosswalk_junction', `Crosswalk at (${row},${col}) is on a corner/dead-end, not a straight road`);
        } else if (ns && rot !== 0) {
          addErr('decal_crosswalk_rotation', `Crosswalk on NS road at (${row},${col}) must have rotation 0, got ${rotation}`);
        } else if (ew && rot !== 90) {
          addErr('decal_crosswalk_rotation', `Crosswalk on EW road at (${row},${col}) must have rotation 90, got ${rotation}`);
        }
      }
    } else if (kind === 'helipad') {
      helipadCount++;
      const r0 = Math.floor(row - 0.5);
      const c0 = Math.floor(col - 0.5);
      const cells = Number.isInteger(row) && Number.isInteger(col)
        ? [[r, c]]
        : [[r0, c0], [r0, c0 + 1], [r0 + 1, c0], [r0 + 1, c0 + 1]];
      for (const [hr, hc] of cells) {
        const hCell = info[hr]?.[hc];
        if (!hCell || hCell.object != null || hCell.landmark || DECAL_FORBIDDEN_SURFACES.has(hCell.surface)) {
          addErr('decal_helipad_blocked', `Helipad at (${row},${col}) overlaps blocked/water/ice cell (${hr},${hc})`);
          break;
        }
      }
    } else if (kind === 'hazard_zone') {
      const allowedUnderHazard = cell && (cell.object === TileType.BARREL || cell.object === TileType.WATER_TOWER);
      if (cell && (cell.landmark || DECAL_FORBIDDEN_SURFACES.has(cell.surface) || (cell.object != null && !allowedUnderHazard))) {
        addErr('decal_blocked', `hazard_zone at (${row},${col}) is on solid object, water, or ice`);
      }
      let hasHazard = false;
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const nCell = info[r + dr]?.[c + dc];
          if (!nCell) continue;
          if (
            HAZARD_OBJECTS.has(nCell.object) ||
            nCell.surface === TileType.RAIL ||
            nCell.surface === TileType.OIL_SLICK ||
            mineSet.has(`${r + dr},${c + dc}`)
          ) {
            hasHazard = true;
          }
        }
      }
      if (!hasHazard) {
        addErr('decal_hazard_orphan', `hazard_zone at (${row},${col}) has no nearby hazard (BARREL/WATER_TOWER/OIL/RAIL/HEDGEHOG/CONTAINER/MINE)`);
      }
    } else if (kind === 'gravel_road') {
      if (cell && !GRAVEL_SURFACES.has(cell.surface)) {
        addErr('decal_gravel_surface', `gravel_road at (${row},${col}) on disallowed surface (${cell.surface})`);
      }
      gravelCells.push([r, c]);
    } else if (kind === 'label') {
      if (typeof text !== 'string' || !/^[\x20-\x7e]{1,40}$/.test(text)) {
        addErr('decal_label_text', `Label at (${row},${col}) must be 1-40 printable ASCII chars`);
      }
      if (cell && !cell.passable && !cell.water) {
        addErr('decal_label_blocked', `Label "${text}" at (${row},${col}) is under solid tile '${layout[r][c]}'`);
      }
    } else if (kind === 'shallow_water' || kind === 'parking' || kind === 'loading') {
      if (cell && (cell.object != null || cell.landmark || DECAL_FORBIDDEN_SURFACES.has(cell.surface))) {
        addErr('decal_blocked', `Decal '${kind}' at (${row},${col}) is on solid object, water, or ice`);
      }
    }
  }

  if (helipadCount > 1) {
    addErr('decal_helipad_limit', `At most 1 helipad allowed per map (found ${helipadCount})`);
  }
  for (const comp of findConnectedComponents(gravelCells)) {
    if (comp.length < 3) {
      addWarn('decal_gravel_stub', `gravel_road stub of length ${comp.length} at (${comp[0][0]},${comp[0][1]}); must be >= 3 connected cells`);
    }
  }

  // 8. Check decoration.paths & decoration.landmarks (2D layer)
  for (const p of rawMap.decoration?.paths || []) {
    const blocked = [];
    for (let i = 0; i < (p.points?.length || 0) - 1; i++) {
      const [r0, c0] = p.points[i];
      const [r1, c1] = p.points[i + 1];
      for (const [r, c] of traceSegmentCells(r0, c0, r1, c1)) {
        if (solidAt(r, c)) blocked.push(`(${r},${c}):'${layout[r][c]}'`);
      }
    }
    if (blocked.length > 0) {
      addErr('path_blocked', `2D path '${p.id}' crosses solid tiles: ${blocked.slice(0, 6).join(', ')}${blocked.length > 6 ? ` (+${blocked.length - 6} more)` : ''}`);
    }
  }

  for (const lm of rawMap.decoration?.landmarks || []) {
    const r = Math.round(lm.row);
    const c = Math.round(lm.col);
    const ch = layout[r]?.[c];
    if (lm.kind === 'helipad') {
      const bad = [];
      for (let dr = -1; dr <= 1; dr++) {
        for (let dc = -1; dc <= 1; dc++) {
          const cellCh = layout[r + dr]?.[c + dc];
          if (cellCh !== '.' && cellCh !== 'p') bad.push(`(${r + dr},${c + dc}):'${cellCh}'`);
        }
      }
      if (bad.length > 0) addErr('landmark_helipad', `Helipad '${lm.id}' 3x3 pad overlaps non-clear tiles: ${bad.join(', ')}`);
    } else if (lm.kind === 'label') {
      if (ch && solidAt(r, c)) addErr('landmark_on_solid', `Label '${lm.id}' ("${lm.text}") at (${r},${c}) is under solid tile '${ch}'`);
    } else if (ch && !DECAL_GROUND_TOKENS.has(ch)) {
      addErr('landmark_on_solid', `Landmark '${lm.id}' (${lm.kind}) at (${r},${c}) is on '${ch}'`);
    }
  }

  // 9. Warnings: enclosed non-industrial house cores & decor density
  if ((rawMap.environment?.theme || 'urban') !== 'industrial') {
    const isHouse = (r, c) => {
      const o = info[r]?.[c]?.object;
      return o === TileType.HOUSE_1 || o === TileType.HOUSE_2;
    };
    let coreCount = 0;
    const coreCells = [];
    for (let r = 1; r < size - 1; r++) {
      for (let c = 1; c < size - 1; c++) {
        if (isHouse(r, c) && isHouse(r - 1, c) && isHouse(r + 1, c) && isHouse(r, c - 1) && isHouse(r, c + 1)) {
          coreCount++;
          coreCells.push(`(${r},${c})`);
        }
      }
    }
    if (coreCount > 0) {
      addWarn('building_core', `${coreCount} enclosed interior building cell(s) on non-industrial map at (row,col): ${coreCells.join(' ')}`);
    }
  }

  const propCount = terrain.props?.length || 0;
  if (propCount > 40 || nonGravelDecalCount > 25) {
    addWarn('decor_density', `High decor density: ${propCount} props, ${nonGravelDecalCount} non-gravel decals`);
  }

  return { errors, warnings };
}
