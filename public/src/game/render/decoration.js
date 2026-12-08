/** Arena landmark and decorative element placement rules. */

import { TileType } from '../terrains/surfaces.js';

export const DECORATION_THEMES = Object.freeze({
  urban: { ground: '#555b58', accent: '#c1baa0' },
  forest: { ground: '#505143', accent: '#9a9975' },
  desert: { ground: '#a88d62', accent: '#ceba8b' },
  coast: { ground: '#666b62', accent: '#bbbda5' },
  alpine: { ground: '#888e8e', accent: '#c8ceca' },
  industrial: { ground: '#505557', accent: '#b5a276' },
  capital: { ground: '#646866', accent: '#c5bea4' },
});
export const DECORATION_SURFACES = Object.freeze({
  asphalt: '#343e44', pavers: '#696b61', concrete: '#72766e',
  dirt: '#695a43', gravel: '#66665b', sand: '#ae956c', snow: '#b5bfbd',
});
const DECORATION_LANDMARKS = Object.freeze([
  'gravel_road',
  'crosswalk',
  'parking',
  'loading',
  'label',
  'helipad',
  'hazard_zone',
  'shallow_water',
  'tram_track',
  'roundabout',
]);
const has = (catalog, key) => Object.hasOwn(catalog, key);
const fail = message => { throw new Error(`Invalid decoration: ${message}`); };

export function normalizeDecoration(rawMap) {
  let raw = rawMap.decoration;
  if (raw === undefined && rawMap.environment?.roads?.length) {
    raw = { version: 1, seed: 1, theme: 'urban', paths: rawMap.environment.roads.map((road, i) => ({ id: `legacy-road-${i}`, ...road, surface: 'asphalt', marking: 'dashed' })), landmarks: (rawMap.environment.districts || []).map((district, i) => ({ id: `legacy-label-${i}`, kind: 'label', row: district.row, col: district.col, text: district.name, size: 3 })) };
  }
  if (raw === undefined) return null;
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) fail('expected an object');
  for (const key of Object.keys(raw)) if (!['version','seed','theme','paths','landmarks','exclusions'].includes(key)) fail(`unsupported field ${key}`);
  if (raw.version !== 1) fail('version must be 1');
  if (!Number.isInteger(raw.seed) || raw.seed < 0 || raw.seed > 0xffffffff) fail('seed must be an unsigned 32-bit integer');
  if (!has(DECORATION_THEMES, raw.theme)) fail('unknown theme');
  const size = rawMap.gridSize || 40;
  const list = key => {
    const items = raw[key] ?? [];
    if (!Array.isArray(items) || items.length > 256) fail(`${key} must be an array with at most 256 entries`);
    return items;
  };
  const ids = new Set();
  const identity = item => {
    if (!item || typeof item !== 'object' || !/^[a-z0-9-]{1,64}$/.test(item.id) || ids.has(item.id) || item.id.startsWith('automatic-')) fail('entries need unique lowercase IDs');
    ids.add(item.id);
  };
  const fields = (item, allowed) => { for (const key of Object.keys(item)) if (!allowed.includes(key)) fail(`unsupported ${item.id}.${key}`); };
  const coordinate = n => Number.isFinite(n) && n >= 0 && n <= size - 1;
  const bounds = value => {
    if (!Array.isArray(value) || value.length !== 4 || !value.every(n => Number.isInteger(n) && coordinate(n)) || value[0] > value[2] || value[1] > value[3]) fail('bounds must be inclusive [row0,col0,row1,col1] cell coordinates');
    return [...value];
  };
  const paths = list('paths').map(item => {
    identity(item); fields(item,['id','points','width','surface','marking']);
    if (!Array.isArray(item.points) || item.points.length < 2 || item.points.length > 64 || item.points.some(p => !Array.isArray(p) || p.length !== 2 || !p.every(coordinate))) fail(`invalid path ${item.id}`);
    if (!Number.isFinite(item.width) || item.width <= 0 || item.width > 8) fail('path width must be in (0,8] cells');
    if (!has(DECORATION_SURFACES,item.surface)) fail('unknown path surface');
    const marking = item.marking ?? 'none';
    if (!['none','dashed','edges','railway'].includes(marking)) fail('unknown path marking');
    return {id:item.id,points:item.points.map(p=>[...p]),width:item.width,surface:item.surface,marking};
  });
  const landmarks = list('landmarks').map(item => {
    identity(item); fields(item,['id','kind','row','col','size','rotation','text']);
    if (!DECORATION_LANDMARKS.includes(item.kind) || !coordinate(item.row) || !coordinate(item.col)) fail('unknown or out-of-bounds landmark');
    const scale=item.size??1; const rotation=item.rotation??0;
    if (!Number.isFinite(scale) || scale<=0 || scale>8 || !Number.isFinite(rotation) || Math.abs(rotation)>360) fail('invalid landmark size/rotation');
    if (item.kind==='label' && (typeof item.text!=='string' || !/^[\x20-\x7e]{1,40}$/.test(item.text))) fail('labels need 1–40 printable English ASCII characters');
    return {id:item.id,kind:item.kind,row:item.row,col:item.col,size:scale,rotation,text:item.text??''};
  });
  const exclusions = list('exclusions').map(item => {
    identity(item);fields(item,['id','bounds']);return {id:item.id,bounds:bounds(item.bounds)};
  });
  const protect = (cell, radius) => {
    if (!cell || !coordinate(cell.row) || !coordinate(cell.col)) return;
    exclusions.push({id:`automatic-${exclusions.length}`,bounds:[Math.max(0,Math.floor(cell.row-radius)),Math.max(0,Math.floor(cell.col-radius)),Math.min(size-1,Math.ceil(cell.row+radius)),Math.min(size-1,Math.ceil(cell.col+radius))]});
  };
  protect(rawMap.playerSpawnCell,1); protect(rawMap.baseCell,2);
  for (const entry of rawMap.enemies?.entrances || []) protect(entry,1);
  return {version:1,seed:raw.seed,theme:raw.theme,paths,landmarks,exclusions};
}

export function decorationCellAllowed(sector,row,col,details=false) {
  const tile=sector.grid[row]?.[col];
  const surface=sector.surfaceGrid?.[row]?.[col]??tile;
  if (surface!==TileType.EMPTY) return false;
  if (details && tile!==TileType.EMPTY && tile!==TileType.FOREST && tile!==TileType.CRATER) return false;
  return !sector.decoration.exclusions.some(({bounds:[r0,c0,r1,c1]})=>row>=r0&&row<=r1&&col>=c0&&col<=c1);
}
export function buildDecorationPlan(sector) {
  const config=sector.decoration;
  if(!config)return null;
  return {config,details:[]};
}
