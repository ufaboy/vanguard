/**
 * Domain 1: Schema, terrain integrity, entity catalogs, layer compatibility, and footprint overlaps.
 * All checks in this module produce Errors.
 */
import { TileType } from '../../public/src/game/terrains/surfaces.js';
import { canPlaceOnSurface } from '../../public/src/game/terrains/layers.js';
import { LANDMARK_SPECS, landmarkBlockedCells } from '../../public/src/game/terrains/landmarks.js';
import { WORLD_OBJECT_SPECS, worldObjectBlockedCells } from '../../public/src/game/terrains/scenery-catalog.js';
import { unpackTerrain, railCurveCells, railTJunctionCells, railTJunctionLeftCells } from '../../public/src/game/terrains/terrain-format.js';
import { TRAIN_FACTIONS, TRAIN_UNIT_TYPES } from '../../public/src/game/vehicles/trains.js';
import { POWERUP_TYPES } from '../../public/src/game/powerups.js';
import { normalizeDecoration } from '../../public/src/game/render/decoration.js';
import { toTerrainMap } from '../../.agents/skills/create-map/scripts/layered-layout.mjs';

const VALID_TERRAIN_KEYS = new Set([
  'ground', 'road', 'deep_water', 'ice', 'sand', 'stone', 'grass', 'swamp',
  'rail', 'trench', 'snow', 'gravel', 'mud', 'pavers', 'oil', 'ash',
  'brick', 'concrete', 'forest', 'hedgehog', 'barrel', 'boxes', 'crater',
  'rubble', 'water_tower', 'bridge', 'house1', 'house2', 'enemy_base',
  'container', 'rail_car', 'locomotive', 'rail_bridge',
  'fixed_object', 'landmark', 'structure',
  'rail_curve', 'rail_t_junction', 'rail_t_junction_left',
  'powerup', 'mine', 'mine_sign', 'rotations', 'decal', 'prop', 'turret',
]);

const PROP_KINDS = new Set(['lamp', 'fence', 'car', 'car_wreck', 'shrub', 'barricade']);
const DECAL_KINDS = new Set([
  'crosswalk', 'parking', 'loading', 'hazard_zone',
  'helipad', 'gravel_road', 'label', 'shallow_water',
  'tram_track', 'roundabout',
]);
const TURRET_KINDS = new Set(['CANNON', 'HOWITZER', 'MLRS']);
const VALID_FACTION_SET = new Set(Object.values(TRAIN_FACTIONS));
const VALID_TRAIN_UNIT_SET = new Set(Object.values(TRAIN_UNIT_TYPES));
const VALID_POWERUP_SET = new Set(Object.keys(POWERUP_TYPES));

const RECT_TERRAIN_KEYS = new Set([
  'ground', 'road', 'deep_water', 'ice', 'sand', 'stone', 'grass', 'swamp',
  'rail', 'trench', 'snow', 'gravel', 'mud', 'pavers', 'oil', 'ash',
  'brick', 'concrete', 'forest', 'hedgehog', 'barrel', 'boxes', 'crater',
  'rubble', 'water_tower', 'bridge', 'house1', 'house2', 'enemy_base',
  'container', 'rail_car', 'locomotive', 'rail_bridge',
]);

function inBounds(r, c, size) {
  return Number.isFinite(r) && Number.isFinite(c) && r >= 0 && r < size && c >= 0 && c < size;
}

function isQuarterRot(rot) {
  if (rot == null) return true;
  const n = Number(rot);
  return Number.isFinite(n) && ((n % 90) + 90) % 90 === 0;
}

function rotatedDims(spec, rot = 0) {
  const q = ((Math.round((Number(rot) || 0) / 90) % 4) + 4) % 4;
  return q % 2 === 1
    ? { rows: spec.cols, cols: spec.rows }
    : { rows: spec.rows, cols: spec.cols };
}

/**
 * Validates Domain 1 (Schema, terrain integrity, entity catalogs, layer compatibility, overlaps).
 * @param {object} rawMap
 * @returns {Array<{ code: string, message: string }>}
 */
export function validateSchema(rawMap) {
  const errors = [];
  const add = (code, message) => errors.push({ code, message });

  const size = rawMap.gridSize ?? 40;
  if (size !== 40) add('schema_grid_size', `Expected gridSize === 40, got ${rawMap.gridSize}`);
  if ((rawMap.tileSize ?? 2) !== 2) add('schema_tile_size', `Expected tileSize === 2, got ${rawMap.tileSize}`);

  let map;
  try {
    map = toTerrainMap(rawMap);
  } catch (err) {
    add('schema_draft_parse', err.message);
    return errors;
  }

  const terrain = map.terrain;
  if (!terrain || typeof terrain !== 'object' || Array.isArray(terrain)) {
    add('schema_missing_terrain', 'Map must define a terrain object (or draft surfaceLayout/objectLayout)');
    return errors;
  }

  // 1. Unknown terrain keys & non-array values
  for (const [key, val] of Object.entries(terrain)) {
    if (!VALID_TERRAIN_KEYS.has(key)) {
      add('schema_unknown_terrain_key', `Unknown terrain key '${key}'`);
      continue;
    }
    if (!Array.isArray(val)) {
      add('schema_invalid_terrain_value', `terrain.${key} must be an array`);
      continue;
    }

    // 2. Forbid craters in authored maps
    if (key === 'crater' && val.length > 0) {
      add('schema_authored_crater', `Authored terrain.crater is forbidden (${val.length} entries); craters are dynamic combat effects`);
    }

    // 3. Bounds & tuple checks for rect keys
    if (RECT_TERRAIN_KEYS.has(key)) {
      for (const tup of val) {
        if (!Array.isArray(tup) || tup.length < 2) {
          add('schema_tuple_format', `terrain.${key} has malformed tuple: ${JSON.stringify(tup)}`);
          continue;
        }
        const [r, c, h = 1, w = 1] = tup;
        if (!Number.isInteger(r) || !Number.isInteger(c) || !Number.isInteger(h) || !Number.isInteger(w) || h < 1 || w < 1) {
          add('schema_tuple_coords', `terrain.${key} has non-integer or invalid dimensions: ${JSON.stringify(tup)}`);
          continue;
        }
        if (r < 0 || c < 0 || r + h > size || c + w > size) {
          add('schema_out_of_bounds', `terrain.${key} rectangle out of 0..${size - 1} bounds: ${JSON.stringify(tup)}`);
        }
      }
    }
  }

  // 4. Validate 3x3 rail pieces bounds & rotations
  for (const [key, cellsFn] of [
    ['rail_curve', railCurveCells],
    ['rail_t_junction', railTJunctionCells],
    ['rail_t_junction_left', railTJunctionLeftCells],
  ]) {
    for (const tup of terrain[key] || []) {
      if (!Array.isArray(tup) || tup.length < 2) {
        add('schema_tuple_format', `terrain.${key} malformed tuple: ${JSON.stringify(tup)}`);
        continue;
      }
      const [r, c, rot] = tup;
      if (!Number.isInteger(r) || !Number.isInteger(c) || r < 0 || c < 0 || r > size - 3 || c > size - 3) {
        add('schema_out_of_bounds', `terrain.${key} anchor out of 3x3 bounds (0..${size - 3}): ${JSON.stringify(tup)}`);
      }
      if (!isQuarterRot(rot)) {
        add('schema_invalid_rotation', `terrain.${key} rotation must be a multiple of 90: ${JSON.stringify(tup)}`);
      }
      if (Number.isInteger(r) && Number.isInteger(c)) {
        for (const cell of cellsFn(r, c, rot || 0)) {
          if (!inBounds(cell.row, cell.col, size)) {
            add('schema_out_of_bounds', `terrain.${key} cell out of bounds: (${cell.row},${cell.col})`);
          }
        }
      }
    }
  }

  // 5. fixed_object validation
  for (const tup of terrain.fixed_object || []) {
    if (!Array.isArray(tup) || tup.length < 3) {
      add('schema_tuple_format', `terrain.fixed_object malformed tuple: ${JSON.stringify(tup)}`);
      continue;
    }
    const kind = String(tup[0] || '').toLowerCase();
    const r = tup[1];
    const c = tup[2];
    const orient = tup[3] ?? 'ns';
    if (kind !== 'container' && kind !== 'locomotive') {
      add('schema_unknown_entity', `Unknown fixed_object kind '${tup[0]}'`);
    }
    if (orient !== 'ns' && orient !== 'ew') {
      add('schema_invalid_orientation', `fixed_object orientation must be 'ns' or 'ew', got '${orient}'`);
    }
    if (!Number.isInteger(r) || !Number.isInteger(c)) {
      add('schema_tuple_coords', `fixed_object has non-integer coordinates: ${JSON.stringify(tup)}`);
      continue;
    }
    const tailR = orient === 'ew' ? r : r + 1;
    const tailC = orient === 'ew' ? c + 1 : c;
    if (!inBounds(r, c, size) || !inBounds(tailR, tailC, size)) {
      add('schema_out_of_bounds', `fixed_object extends out of bounds: ${JSON.stringify(tup)}`);
    }
  }

  // 6. landmark validation
  const landmarkOccupied = new Map(); // "r,c" -> label
  for (const tup of terrain.landmark || []) {
    if (!Array.isArray(tup) || tup.length < 3) {
      add('schema_tuple_format', `terrain.landmark malformed tuple: ${JSON.stringify(tup)}`);
      continue;
    }
    const [kind, r, c, rot] = tup;
    const spec = LANDMARK_SPECS[kind];
    if (!spec) {
      add('schema_unknown_entity', `Unknown landmark kind '${kind}'`);
      continue;
    }
    if (!Number.isInteger(r) || !Number.isInteger(c)) {
      add('schema_tuple_coords', `landmark '${kind}' has non-integer coordinates: ${JSON.stringify(tup)}`);
      continue;
    }
    if (!isQuarterRot(rot)) {
      add('schema_invalid_rotation', `landmark '${kind}' rotation must be a multiple of 90: ${rot}`);
    }
    const dims = rotatedDims(spec, rot || 0);
    if (r < 0 || c < 0 || r + dims.rows > size || c + dims.cols > size) {
      add('schema_out_of_bounds', `landmark '${kind}' at (${r},${c}) exceeds 0..${size - 1} bounds`);
    }
    for (const cell of landmarkBlockedCells({ kind, row: r, col: c, rotation: rot || 0 })) {
      if (!inBounds(cell.row, cell.col, size)) continue;
      const k = `${cell.row},${cell.col}`;
      if (landmarkOccupied.has(k)) {
        add('schema_footprint_overlap', `Landmark '${kind}' overlaps '${landmarkOccupied.get(k)}' at (${cell.row},${cell.col})`);
      } else {
        landmarkOccupied.set(k, `landmark:${kind}`);
      }
    }
  }

  // 7. structure validation
  for (const tup of terrain.structure || []) {
    if (!Array.isArray(tup) || tup.length < 3) {
      add('schema_tuple_format', `terrain.structure malformed tuple: ${JSON.stringify(tup)}`);
      continue;
    }
    const kind = String(tup[0] || '').toLowerCase();
    const r = tup[1];
    const c = tup[2];
    const rot = tup[3];
    const spec = WORLD_OBJECT_SPECS[kind];
    if (!spec) {
      add('schema_unknown_entity', `Unknown structure kind '${tup[0]}'`);
      continue;
    }
    if (!Number.isInteger(r) || !Number.isInteger(c)) {
      add('schema_tuple_coords', `structure '${kind}' has non-integer coordinates: ${JSON.stringify(tup)}`);
      continue;
    }
    if (!isQuarterRot(rot)) {
      add('schema_invalid_rotation', `structure '${kind}' rotation must be a multiple of 90: ${rot}`);
    }
    const dims = rotatedDims(spec, rot || 0);
    if (r < 0 || c < 0 || r + dims.rows > size || c + dims.cols > size) {
      add('schema_out_of_bounds', `structure '${kind}' at (${r},${c}) exceeds 0..${size - 1} bounds`);
    }
    for (const cell of worldObjectBlockedCells({ kind, row: r, col: c, rotation: rot || 0 })) {
      if (!inBounds(cell.row, cell.col, size)) continue;
      const k = `${cell.row},${cell.col}`;
      if (landmarkOccupied.has(k)) {
        add('schema_footprint_overlap', `Structure '${kind}' overlaps '${landmarkOccupied.get(k)}' at (${cell.row},${cell.col})`);
      } else {
        landmarkOccupied.set(k, `structure:${kind}`);
      }
    }
  }

  // 8. turret validation + duplicates
  const turretSeen = new Set();
  for (const tup of terrain.turret || []) {
    if (!Array.isArray(tup) || tup.length < 3) {
      add('schema_tuple_format', `terrain.turret malformed tuple: ${JSON.stringify(tup)}`);
      continue;
    }
    const kind = String(tup[0] || '').toUpperCase();
    const r = tup[1];
    const c = tup[2];
    const rot = tup[3];
    if (!TURRET_KINDS.has(kind)) add('schema_unknown_entity', `Unknown turret kind '${tup[0]}'`);
    if (!Number.isInteger(r) || !Number.isInteger(c) || !inBounds(r, c, size)) {
      add('schema_out_of_bounds', `turret out of bounds or non-integer: ${JSON.stringify(tup)}`);
      continue;
    }
    if (!isQuarterRot(rot)) add('schema_invalid_rotation', `turret rotation must be a multiple of 90: ${rot}`);
    const k = `${r},${c}`;
    if (turretSeen.has(k)) add('schema_duplicate_coord', `Duplicate turret at (${r},${c})`);
    turretSeen.add(k);
  }

  // 9. prop validation + duplicates
  const propSeen = new Set();
  for (const tup of terrain.prop || []) {
    if (!Array.isArray(tup) || tup.length < 3) {
      add('schema_tuple_format', `terrain.prop malformed tuple: ${JSON.stringify(tup)}`);
      continue;
    }
    const kind = String(tup[0] || '').toLowerCase();
    const r = tup[1];
    const c = tup[2];
    const rot = tup[3] ?? 0;
    if (!PROP_KINDS.has(kind)) add('schema_unknown_entity', `Unknown prop kind '${tup[0]}'`);
    if (!Number.isInteger(r) || !Number.isInteger(c) || !inBounds(r, c, size)) {
      add('schema_out_of_bounds', `prop out of bounds or non-integer: ${JSON.stringify(tup)}`);
      continue;
    }
    if (![0, 90, 180, 270].includes(Number(rot))) {
      add('schema_invalid_rotation', `prop '${kind}' at (${r},${c}) has invalid rotation ${rot} (expected 0/90/180/270)`);
    }
    const k = `${r},${c}`;
    if (propSeen.has(k)) add('schema_duplicate_coord', `Duplicate prop at (${r},${c})`);
    propSeen.add(k);
  }

  // 10. decal validation + duplicates
  const decalSeen = new Set();
  for (const tup of terrain.decal || []) {
    if (!Array.isArray(tup) || tup.length < 3) {
      add('schema_tuple_format', `terrain.decal malformed tuple: ${JSON.stringify(tup)}`);
      continue;
    }
    const kind = tup[0];
    const r = tup[1];
    const c = tup[2];
    if (!DECAL_KINDS.has(kind)) add('schema_unknown_entity', `Unknown decal kind '${kind}'`);
    if (!inBounds(r, c, size)) {
      add('schema_out_of_bounds', `decal '${kind}' out of bounds: ${JSON.stringify(tup)}`);
      continue;
    }
    const k = `${kind}:${r},${c}`;
    if (decalSeen.has(k)) add('schema_duplicate_coord', `Duplicate decal (${kind}, ${r}, ${c})`);
    decalSeen.add(k);
  }

  // 11. mine & powerup validation + duplicates
  const mineSeen = new Set();
  for (const tup of terrain.mine || []) {
    if (!Array.isArray(tup) || tup.length < 2 || !Number.isInteger(tup[0]) || !Number.isInteger(tup[1]) || !inBounds(tup[0], tup[1], size)) {
      add('schema_out_of_bounds', `mine invalid or out of bounds: ${JSON.stringify(tup)}`);
      continue;
    }
    const k = `${tup[0]},${tup[1]}`;
    if (mineSeen.has(k)) add('schema_duplicate_coord', `Duplicate mine at (${tup[0]},${tup[1]})`);
    mineSeen.add(k);
  }

  const powerupSeen = new Set();
  for (const tup of terrain.powerup || []) {
    if (!Array.isArray(tup) || tup.length < 3) {
      add('schema_tuple_format', `terrain.powerup malformed tuple: ${JSON.stringify(tup)}`);
      continue;
    }
    const [pType, r, c] = tup;
    if (!VALID_POWERUP_SET.has(String(pType).toLowerCase())) {
      add('schema_unknown_entity', `Unknown powerup type '${pType}'`);
    }
    if (!Number.isInteger(r) || !Number.isInteger(c) || !inBounds(r, c, size)) {
      add('schema_out_of_bounds', `powerup out of bounds or non-integer: ${JSON.stringify(tup)}`);
      continue;
    }
    const k = `${r},${c}`;
    if (powerupSeen.has(k)) add('schema_duplicate_coord', `Duplicate powerup at (${r},${c})`);
    powerupSeen.add(k);
  }

  // 12. Layer compatibility (canPlaceOnSurface) & footprint overlaps with grid objects / HQ / spawn
  const unpacked = unpackTerrain(terrain, size);
  const railBridgeSet = new Set(unpacked.railBridges.map((b) => `${b.row},${b.col}`));
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const obj = unpacked.objectGrid[r][c];
      if (obj == null) continue;
      if (
        railBridgeSet.has(`${r},${c}`) &&
        (obj === TileType.RAIL_CAR || obj === TileType.LOCOMOTIVE || obj === TileType.RAIL_BRIDGE)
      ) {
        continue;
      }
      const surf = unpacked.surfaceGrid[r][c];
      if (!canPlaceOnSurface(obj, surf)) {
        add('schema_layer_compat', `Incompatible object (${obj}) on surface (${surf}) at (${r},${c})`);
      }
    }
  }

  // Check landmark/structure blocked cells against solid grid objects, HQ, and playerSpawn
  const base = map.baseCell;
  const hqSet = new Set(base ? [`${base.row},${base.col}`, `${base.row},${base.col + 1}`] : []);
  const spawnKey = map.playerSpawnCell ? `${map.playerSpawnCell.row},${map.playerSpawnCell.col}` : null;
  for (const [cellKey, label] of landmarkOccupied.entries()) {
    const [r, c] = cellKey.split(',').map(Number);
    if (hqSet.has(cellKey)) {
      add('schema_footprint_overlap', `${label} overlaps HQ at (${r},${c})`);
    }
    if (spawnKey && cellKey === spawnKey) {
      add('schema_footprint_overlap', `${label} overlaps playerSpawnCell at (${r},${c})`);
    }
    const gridObj = unpacked.objectGrid[r]?.[c];
    if (gridObj != null) {
      add('schema_footprint_overlap', `${label} overlaps grid object (${gridObj}) at (${r},${c})`);
    }
  }

  // 13. trains[] validation
  if (map.trains !== undefined) {
    if (!Array.isArray(map.trains)) {
      add('schema_invalid_trains', 'trains must be an array');
    } else if (map.trains.length > 0) {
      const hasRail = unpacked.surfaceGrid.some((row) => row.some((s) => s === TileType.RAIL));
      if (!hasRail) {
        add('schema_trains_no_rail', 'Map defines trains[] but has no RAIL surface cells');
      }
      for (let i = 0; i < map.trains.length; i++) {
        const tr = map.trains[i];
        if (!tr || typeof tr !== 'object') {
          add('schema_invalid_trains', `trains[${i}] must be an object`);
          continue;
        }
        if (tr.faction !== undefined && !VALID_FACTION_SET.has(tr.faction)) {
          add('schema_invalid_trains', `trains[${i}] has invalid faction '${tr.faction}'`);
        }
        if (tr.direction !== undefined && tr.direction !== 1 && tr.direction !== -1) {
          add('schema_invalid_trains', `trains[${i}] direction must be 1 or -1, got ${tr.direction}`);
        }
        if (tr.speed !== undefined && (!Number.isFinite(tr.speed) || tr.speed <= 0)) {
          add('schema_invalid_trains', `trains[${i}] speed must be a positive number, got ${tr.speed}`);
        }
        if (tr.consist !== undefined) {
          if (!Array.isArray(tr.consist) || tr.consist.length === 0) {
            add('schema_invalid_trains', `trains[${i}].consist must be a non-empty array`);
          } else {
            for (const unit of tr.consist) {
              if (!VALID_TRAIN_UNIT_SET.has(unit)) {
                add('schema_invalid_trains', `trains[${i}].consist has unknown unit '${unit}'`);
              }
            }
          }
        }
      }
    }
  }

  // 14. decoration validation
  if (map.decoration !== undefined || map.environment?.roads?.length) {
    try {
      normalizeDecoration(map);
    } catch (err) {
      add('schema_decoration', err.message);
    }
  }

  return errors;
}
