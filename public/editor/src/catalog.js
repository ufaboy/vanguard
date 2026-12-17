/** Editor palette catalog and char/TileType mappings matching public/src/game/levels.js. */
import { t } from '../../src/i18n/index.js';
import { SHIP_CONFIGS } from '../../src/game/vehicles/ships.js';
import { TileType } from '../../src/game/terrains/surfaces.js';
import { PLACEABLE_LANDMARKS, WORLD_OBJECT_SPECS } from '../../src/game/terrains/scenery-catalog.js';

export const GRID_SIZE = 40;
export const TILE_SIZE = 2.0;

/** Sort palette entries alphabetically by `name`, keeping `Empty` clearers (`tile === null` / `kind === null`) first. */
function sortPalette(items) {
  return [...items].sort((a, b) => {
    const aEmpty = a.tile === null || a.kind === null;
    const bEmpty = b.tile === null || b.kind === null;
    if (aEmpty !== bEmpty) return aEmpty ? -1 : 1;
    return a.name.localeCompare(b.name, 'en', { sensitivity: 'base' });
  });
}

export const SURFACES = sortPalette([
  { tile: TileType.GROUND, char: '.', name: 'Ground', color: '#64748b' },
  { tile: TileType.SAND, char: 'S', name: 'Sand', color: '#eab308' },
  { tile: TileType.ASH, char: 'a', name: 'Scorched Ash', color: '#3f3a36' },
  { tile: TileType.SNOW, char: '*', name: 'Snow', color: '#e2e8f0' },
  { tile: TileType.DEEP_WATER, char: 'W', name: 'Deep Water', color: '#0284c7' },
  { tile: TileType.ICE, char: 'I', name: 'Ice', color: '#bae6fd' },
  { tile: TileType.MUD, char: 'm', name: 'Mud', color: '#713f12' },
  { tile: TileType.GRASS, char: 'V', name: 'Grassland', color: '#16a34a' },
  { tile: TileType.PAVERS, char: 'P', name: 'Pavers', color: '#9ca3af' },
  { tile: TileType.GRAVEL, char: 'g', name: 'Gravel', color: '#a8a29e' },
  { tile: TileType.STONE, char: '^', name: 'Rock', color: '#78716c' },
  { tile: TileType.SWAMP, char: 'M', name: 'Swamp', color: '#4d7c0f' },
  { tile: TileType.ROAD, char: 'R', name: 'Road', color: '#334155' },
  { tile: TileType.RAIL, char: '#', name: 'Railroad', color: '#52525b' },
  { tile: 'railTJunction', char: 'T3', name: 'Rail T-Junction Right', sub: 'Straight + 90° right turnout (Space to rotate)', color: '#71717a' },
  { tile: 'railTJunctionLeft', char: 'T3L', name: 'Rail T-Junction Left', sub: 'Straight + 90° left turnout (Space to rotate)', color: '#71717a' },
  { tile: TileType.TRENCH, char: 't', name: 'Trench', color: '#292524' },
  { tile: TileType.OIL_SLICK, char: 'L', name: 'Oil', sub: 'Flammable slip hazard', color: '#1e1b4b' },
  { tile: 'railCurve', char: 'C3', name: 'Rail Curve (3×3)', sub: 'Gentle 90° track turn (Space to rotate)', color: '#71717a' },
]);

export const OBJECTS = sortPalette([
  { tile: null, char: '.', name: 'Empty (Clear Object)', color: '#1e293b' },
  { tile: TileType.BRICK, char: 'B', name: 'Brick Wall (4 HP)', color: '#d97706' },
  { tile: TileType.CONCRETE, char: 'C', name: 'Concrete Wall (16 HP)', color: '#94a3b8' },
  { tile: TileType.FOREST, char: 'F', name: 'Forest Canopy', color: '#15803d' },
  { tile: TileType.HEDGEHOG, char: 'X', name: 'Czech Hedgehog', color: '#475569' },
  { tile: TileType.BARREL, char: 'D', name: 'Fuel Barrel', color: '#dc2626' },
  { tile: TileType.BOXES, char: 'Q', name: 'Supply Crates', color: '#ca8a04' },
  { tile: TileType.CRATER, char: 'K', name: 'Shell Crater', color: '#57534e' },
  { tile: TileType.RUBBLE, char: 'U', name: 'Rubble', color: '#71717a' },
  { tile: TileType.WATER_TOWER, char: 'T', name: 'Water Tower', color: '#0ea5e9' },
  { tile: TileType.BRIDGE, char: '=', name: 'Bridge', color: '#a16207' },
  { tile: TileType.RAIL_BRIDGE, char: 'RB', name: 'Railroad Bridge', sub: 'Steel through-truss railway deck', color: '#64748b' },
  { tile: TileType.HOUSE_1, char: 'A', name: 'Building Type 1', color: '#b45309' },
  { tile: TileType.HOUSE_2, char: 'P', name: 'Building Type 2', color: '#9a3412' },
  { tile: TileType.CONTAINER, char: 'J', name: 'Shipping Container (8 HP)', color: '#2563eb' },
  { tile: TileType.RAIL_CAR, char: 'V', name: 'Freight Rail Car (10 HP)', color: '#7c2d12' },
  { tile: TileType.LOCOMOTIVE, char: 'M', name: 'Diesel Locomotive (16 HP)', color: '#1e3a5f' },
  { tile: TileType.ENEMY_BASE, char: 'E', name: 'Enemy Stronghold', color: '#ef4444' },
  { tile: 'baseCell', char: 'H', name: 'Allied HQ (2×1)', sub: 'Sets baseCell anchor', color: '#3b82f6' },
  { tile: 'prop:lamp', char: 'PL', name: 'Prop: Streetlamp', sub: 'Crushable 3D Prop', color: '#fde047' },
  { tile: 'prop:fence', char: 'PF', name: 'Prop: Fence', sub: 'Crushable 3D Prop', color: '#a16207' },
  { tile: 'prop:car', char: 'PC', name: 'Prop: Abandoned Car', sub: 'Crushable 3D Prop', color: '#64748b' },
  { tile: 'prop:shrub', char: 'PS', name: 'Prop: Shrub / Lavender', sub: 'Crushable 3D Prop', color: '#4ade80' },
  { tile: 'prop:barricade', char: 'PB', name: 'Prop: Barricade', sub: 'Crushable 3D Prop', color: '#ef4444' },
  { tile: 'repairStation', char: 'RS', name: t('Repair Station'), sub: t('2×1 · Select to edit station'), color: '#e9ad34' },
  { tile: 'mine', char: 'MN', name: 'Land Mine', sub: 'Hidden mine, click again to remove', color: '#dc2626' },
  { tile: 'mine_sign', char: 'MS', name: 'Mine Warning Sign', sub: 'Rotatable sign, click again to remove', color: '#facc15' },
  { tile: 'turret:CANNON', char: 'TC', name: 'Turret: Cannon Bastion', sub: 'Direct-fire anti-tank turret (Space to rotate)', color: '#ef4444' },
  { tile: 'turret:HOWITZER', char: 'TH', name: 'Turret: Howitzer Redoubt', sub: 'Indirect-fire siege artillery (Space to rotate)', color: '#f97316' },
  { tile: 'turret:MLRS', char: 'TM', name: 'Turret: Hydra MLRS Battery', sub: 'Homing rocket salvo battery (Space to rotate)', color: '#dc2626' },
  ...Object.entries(SHIP_CONFIGS).map(([kind, spec]) => ({
    tile: `ship:${kind}`,
    name: kind === 'BARGE' ? t('Barge') : t('Corvette'),
    sub: `${spec.lengthCells} × ${spec.widthCells}`,
    color: kind === 'BARGE' ? '#327775' : '#a4b3be',
  })),
  ...Object.entries(WORLD_OBJECT_SPECS).map(([kind, spec]) => ({
    tile: `structure:${kind}`,
    char: 'ST',
    name: kind === 'iron_factory' ? t('Iron Factory') : `Object: ${spec.label}`,
    sub: kind === 'iron_factory' ? t('3×5 · Select to edit production') : `Reusable 3D World Object (${spec.cols}×${spec.rows}, Space to rotate)`,
    color: '#f97316',
  })),
]);

export const PROPS = [
  { kind: 'lamp', name: 'Prop: Streetlamp', color: '#fde047' },
  { kind: 'fence', name: 'Prop: Fence', color: '#a16207' },
  { kind: 'car', name: 'Prop: Abandoned Car', color: '#64748b' },
  { kind: 'shrub', name: 'Prop: Shrub / Lavender', color: '#4ade80' },
  { kind: 'barricade', name: 'Prop: Road Barricade', color: '#ef4444' },
];

export const LANDMARKS = sortPalette(
  PLACEABLE_LANDMARKS.map((kind) => ({
    kind,
    name: kind.replace(/_/g, ' '),
    color: '#f59e0b',
  }))
);

export const DECORATIONS = sortPalette([
  { kind: null, group: 'clear', name: 'Empty (Clear Deco)', sub: 'Clear decal on cell', color: '#1e293b' },
  { kind: 'gravel_road', group: 'decal', name: 'Gravel Road', sub: 'Ground, Sand, Grass, Pavers, Swamp, Mud', color: '#78716c' },
  { kind: 'crosswalk', group: 'decal', name: 'Crosswalk', sub: 'Road only', color: '#e2e8f0' },
  { kind: 'parking', group: 'decal', name: 'Parking Bay', color: '#94a3b8' },
  { kind: 'loading', group: 'decal', name: 'Loading Zone', color: '#f59e0b' },
  { kind: 'helipad', group: 'decal', name: 'Helipad (2×2)', sub: '2×2 landing pad decal', color: '#38bdf8' },
  { kind: 'hazard_zone', group: 'decal', name: 'Hazard Zone', color: '#eab308' },
  { kind: 'shallow_water', group: 'decal', name: 'Shallow Water', sub: 'Translucent puddle overlay', color: '#38bdf8' },
  { kind: 'tram_track', group: 'decal', name: 'Tram Track', sub: 'Embedded street tram rails', color: '#94a3b8' },
  { kind: 'roundabout', group: 'decal', name: 'Roundabout (2×2)', sub: '2×2 European traffic circle', color: '#22c55e' },
  { kind: 'label', group: 'decal', name: 'District Label', color: '#a855f7' },
]);

export const SURFACE_CHAR_TO_TILE = {
  '.': TileType.GROUND,
  _: TileType.GROUND,
  ' ': TileType.GROUND,
  G: TileType.GROUND,
  R: TileType.ROAD,
  P: TileType.PAVERS,
  g: TileType.GRAVEL,
  W: TileType.DEEP_WATER,
  I: TileType.ICE,
  '*': TileType.SNOW,
  S: TileType.SAND,
  N: TileType.SAND,
  a: TileType.ASH,
  '^': TileType.STONE,
  V: TileType.GRASS,
  m: TileType.MUD,
  M: TileType.SWAMP,
  t: TileType.TRENCH,
  L: TileType.OIL_SLICK,
  '#': TileType.RAIL,
};

export const OBJECT_CHAR_TO_TILE = {
  '.': null,
  _: null,
  ' ': null,
  B: TileType.BRICK,
  C: TileType.CONCRETE,
  F: TileType.FOREST,
  X: TileType.HEDGEHOG,
  Z: TileType.HEDGEHOG,
  D: TileType.BARREL,
  O: TileType.BARREL,
  Q: TileType.BOXES,
  K: TileType.CRATER,
  T: TileType.WATER_TOWER,
  '=': TileType.BRIDGE,
  U: TileType.RUBBLE,
  A: TileType.HOUSE_1,
  P: TileType.HOUSE_2,
  J: TileType.CONTAINER,
  V: TileType.RAIL_CAR,
  M: TileType.LOCOMOTIVE,
  H: TileType.BASE,
  E: TileType.ENEMY_BASE,
};

export const SURFACE_TILE_TO_CHAR = new Map(SURFACES.map((s) => [s.tile, s.char]));
export const OBJECT_TILE_TO_CHAR = new Map(OBJECTS.map((o) => [o.tile, o.char]));
export const SURFACE_BY_TILE = new Map(SURFACES.map((s) => [s.tile, s]));
export const OBJECT_BY_TILE = new Map(OBJECTS.map((o) => [o.tile, o]));
