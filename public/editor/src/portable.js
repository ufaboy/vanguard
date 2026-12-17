import { normalizeRepairStations } from '../../src/game/terrains/station-layout.js';
import { identifyShips, normalizeShips } from '../../src/game/vehicles/ships.js';
import { unpackTerrain } from '../../src/game/terrains/terrain-format.js';
import { WORLD_OBJECT_SPECS } from '../../src/game/terrains/scenery-catalog.js';
import { LANDMARKS, PROPS, DECORATIONS, GRID_SIZE } from './catalog.js';
import { portableEnemies } from './waves.js';
import { factorySettings, validFactoryLayout } from '../../src/game/terrains/factory-layout.js';
import { landmarkBlockedCells } from '../../src/game/terrains/landmarks.js';

export function createBlankMap() {
  return {
    id: 999,
    mapId: 'custom-map',
    code: 'CUSTOM // 40×40',
    name: 'Untitled Sector',
    subtitle: 'Custom tactical sector.',
    gameMode: 'extermination',
    gridSize: GRID_SIZE,
    tileSize: 2,
    baseCell: { row: 39, col: 19 },
    playerSpawnCell: { row: 35, col: 19 },
    environment: {
      theme: 'urban',
      tint: '#d6e7a0',
      fogColor: '#18212a',
      groundColor: '#687478',
    },
    defaultSurface: 'asphalt',
    terrain: {},
  };
}

export const MAX_BYTES = 128 * 1024;
const MAX_LINK = 32768;
const groups = new Set((
  'road deep_water ice sand stone grass swamp rail trench snow gravel mud pavers oil ash ' +
  'brick concrete forest hedgehog barrel boxes crater rubble water_tower bridge house1 house2 ' +
  'container rail_car locomotive rail_bridge enemy_base rotations'
).split(' '));
const points = new Set(['rail_curve', 'rail_t_junction', 'rail_t_junction_left', 'mine', 'mine_sign']);
const kinds = new Map([
  ['fixed_object', ['container', 'locomotive']],
  ['structure', Object.keys(WORLD_OBJECT_SPECS)],
  ['turret', ['cannon', 'howitzer', 'mlrs']],
  ['prop', [...PROPS.map(item => item.kind), 'car_wreck']],
  ['landmark', LANDMARKS.map(item => item.kind)],
  ['decal', DECORATIONS.map(item => item.kind).filter(Boolean)],
  ['powerup', ['REPAIR', 'EMP', 'BASE_RESTORE', 'APS', 'MISSILE', 'AMMO']],
]);

function check(ok) {
  if (!ok) throw new Error('Invalid map');
}

function coordinate(n, fractional = false) {
  check(typeof n === 'number' && Number.isInteger(fractional ? n * 2 : n) && n >= 0 && n < GRID_SIZE);
  return n;
}

function cell({ row, col }) {
  return { row: coordinate(row), col: coordinate(col) };
}

const UNSAFE_TEXT = /[<>\u0000-\u001f]/g;

/** Removes the characters `portableMap` refuses in names and labels. */
export function cleanText(value) {
  return String(value ?? '').replace(UNSAFE_TEXT, '');
}

function label(value, max) {
  check(typeof value === 'string' && value.length <= max && !/[<>\u0000-\u001f]/.test(value));
  return value;
}

function rotation(value = 0) {
  check([0, 90, 180, 270].includes(value));
}

function checkTuple(key, tuple) {
  check(Array.isArray(tuple));
  const allowed = kinds.get(key);
  const offset = allowed ? 1 : 0;
  if (allowed) check(allowed.includes(tuple[0]));
  const row = coordinate(tuple[offset], key === 'decal');
  const col = coordinate(tuple[offset + 1], key === 'decal');
  const extra = tuple.slice(offset + 2);
  if (groups.has(key)) {
    if (key === 'rotations' && extra.length === 1) {
      rotation(extra[0]);
      return 1;
    }
    if (!extra.length) return 1;
    check(extra.length === 2 || extra.length === 3);
    const [h, w, value] = extra;
    check(Number.isInteger(h) && h > 0 && row + h <= GRID_SIZE);
    check(Number.isInteger(w) && w > 0 && col + w <= GRID_SIZE);
    if (key === 'bridge') check(['ns', 'ew'].includes(value));
    else if (key === 'rotations') rotation(value);
    else if (value !== undefined) check(Number.isInteger(value) && value >= -1 && value <= 255);
    return h * w;
  }
  if (key === 'structure' && tuple[0] === 'iron_factory') {
    check(extra.length === 3);
    rotation(extra[0]);
    factorySettings(extra[1], extra[2]);
  } else if (key === 'fixed_object') {
    check(extra.length <= 2 && ['ew', 'ns'].includes(extra[0]));
    coordinate(extra[0] === 'ew' ? col + 1 : row + 1);
    if (extra.length === 2) coordinate(extra[1]);
  } else if (key === 'decal') {
    check(extra.length <= 3);
    if (extra.length) check(Number.isFinite(extra[0]) && extra[0] > 0 && extra[0] <= GRID_SIZE);
    if (extra[1] != null) label(extra[1], 80);
    rotation(extra[2]);
  } else {
    if (key.startsWith('rail_')) check(row <= GRID_SIZE - 3 && col <= GRID_SIZE - 3);
    check(extra.length <= 1);
    // Authored scenery and signs can have fractional or non-cardinal angles.
    if (extra.length && (key === 'prop' || key === 'mine_sign' || key === 'turret')) {
      check(Number.isFinite(extra[0]) && Math.abs(extra[0]) <= 360);
    } else {
      rotation(extra[0]);
    }
  }
  return 1;
}

// Project onto the public schema. Campaign scripts, rewards and external references never cross it.
export function portableMap(input) {
  check(input.gridSize === GRID_SIZE && input.terrain && !Array.isArray(input.terrain)
    && typeof input.terrain === 'object');
  const map = createBlankMap();
  map.name = label(input.name, 100);
  map.subtitle = label(input.subtitle ?? '', 256);
  map.code = label(input.code ?? '', 80);
  map.baseCell = cell(input.baseCell);
  map.playerSpawnCell = cell(input.playerSpawnCell);
  const env = input.environment;
  check(['urban', 'forest', 'desert', 'coastal', 'arctic', 'industrial', 'capital', 'coast', 'alpine'].includes(env.theme));
  map.environment.theme = env.theme;
  for (const key of ['tint', 'fogColor', 'groundColor']) {
    if (env[key] == null) continue;
    check(typeof env[key] === 'string' && /^#[a-f0-9]{6}$/i.test(env[key]));
    map.environment[key] = env[key];
  }
  let budget = GRID_SIZE ** 2 * 4;
  for (const [key, tuples] of Object.entries(input.terrain)) {
    check(groups.has(key) || points.has(key) || kinds.has(key));
    check(Array.isArray(tuples));
    const max = kinds.has(key) || points.has(key) ? 256 : 1600;
    // The editor does not cap every placement list, so name the list that overflowed.
    if (tuples.length > max) throw Object.assign(new Error('Invalid map'), { limit: { kind: key, max } });
    for (const tuple of tuples) {
      budget -= checkTuple(key, tuple);
      check(budget >= 0);
    }
    map.terrain[key] = tuples;
  }
  Object.assign(map, portableEnemies(input));
  if (map.terrain.structure?.some(t => t[0] === 'iron_factory')) {
    const terrain = unpackTerrain(map.terrain);
    check(validFactoryLayout({
      ...terrain, baseCell: map.baseCell, playerSpawnCell: map.playerSpawnCell,
      landmarkCells: terrain.landmarks3d.flatMap(landmarkBlockedCells),
    }));
  }
  if (input.repairStations !== undefined) {
    map.repairStations = normalizeRepairStations(input.repairStations, {
      ...unpackTerrain(map.terrain, GRID_SIZE), baseCell: map.baseCell,
    });
  }
  if (input.ships?.length) {
    check(Array.isArray(input.ships) && input.ships.length <= GRID_SIZE ** 2 / 24);
    map.ships = identifyShips(input.ships).map(({ id, kind, row, col, rotation, turretYaw, cargo }) => {
      const entry = { id, kind, row, col, rotation, turretYaw };
      if (cargo) {
        check(Array.isArray(cargo) && cargo.length <= 24);
        entry.cargo = cargo.map(({ model, x = 0, z = 0, rotation = 0 }) => {
          check(typeof model === 'string' && /^[A-Z0-9_]{1,64}$/.test(model));
          check([x, z, rotation].every(Number.isFinite) && Math.abs(x) <= 1.2 && Math.abs(z) <= 3.4);
          return { model, x, z, rotation };
        });
      }
      return entry;
    });
    const { surfaceGrid, objectGrid } = unpackTerrain(map.terrain, GRID_SIZE);
    normalizeShips(map.ships, surfaceGrid, map.mapId, objectGrid);
  }
  if (input.trains) {
    check(Array.isArray(input.trains) && input.trains.length <= 16);
    map.trains = input.trains.map(train => {
      const { armored, faction, requiredForVictory, defeatOnLoss, direction, startDist } = train;
      check([undefined, 'enemy', 'neutral', 'ally', 'allied'].includes(faction));
      check([undefined, -1, 1].includes(direction));
      check(startDist === undefined || (Number.isFinite(startDist) && Math.abs(startDist) <= 10000));
      return { armored: !!armored, faction, requiredForVictory: !!requiredForVictory,
        defeatOnLoss: !!defeatOnLoss, direction, startDist };
    });
  }
  return map;
}

export function exportMap(map) {
  const text = JSON.stringify({ version: 1, map: portableMap(map) });
  check(new Blob([text]).size <= MAX_BYTES);
  return text;
}

export function importMap(text) {
  const data = JSON.parse(text);
  if (data.version === undefined) return portableMap(data);
  check(data.version === 1);
  return portableMap(data.map);
}

export async function shareUrl(map) {
  const stream = new Blob([exportMap(map)]).stream().pipeThrough(new CompressionStream('gzip'));
  const bytes = new Uint8Array(await new Response(stream).arrayBuffer());
  check(bytes.length <= MAX_LINK * 3 / 4);
  const token = btoa(String.fromCharCode(...bytes)).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
  return location.origin + '/workshop#map=v1.' + token;
}

export async function fromFragment(hash) {
  check(hash.length <= MAX_LINK + 8 && /^#map=v1\.[\w-]+$/.test(hash));
  const raw = atob(hash.slice(8).replaceAll('-', '+').replaceAll('_', '/'));
  const bytes = Uint8Array.from(raw, c => c.charCodeAt(0));
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
  const reader = stream.getReader();
  const chunks = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.length;
    if (size > MAX_BYTES) {
      await reader.cancel();
      throw new Error('Invalid map');
    }
    chunks.push(value);
  }
  return importMap(await new Blob(chunks).text());
}
