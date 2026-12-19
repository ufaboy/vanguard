/** 3D Codex viewer, catalog inspections, and rig previews. */

import {
  APS,
  ARTILLERY,
  BASE_REPAIR,
  FLAME_STREAM,
  KAMIKAZE_BLAST,
  MISSILE,
  WEAPON,
  computeTankStats,
} from '../public/src/game/constants.js';

/** Armour for UI: "24%" when every side is equal, else "59 / 36 / 36 / 29% (F / L / R / Rear)". */
function formatArmor(stats) {
  if (!stats?.directionalArmor) return `${stats?.armor ?? 0}%`;
  const a = stats.armorByAspect;
  return `${a.front} / ${a.left} / ${a.right} / ${a.rear}% (F / L / R / Rear)`;
}
import {
  PLAYER_TANK_CONFIG,
  TANK_CONFIGS,
  TANK_TYPES,
} from '../public/src/game/vehicles/tanks.js';
import { SECTOR_BOSS_CONFIGS } from '../public/src/game/vehicles/bosses.js';
import { TRAIN_UNIT_CONFIGS, TRAIN_UNIT_TYPES } from '../public/src/game/vehicles/trains.js';
import { SHIP_CONFIGS } from '../public/src/game/vehicles/ships.js';
import { AIRCRAFT_CONFIGS } from '../public/src/game/vehicles/aircraft.js';
import { DRONE_CONFIGS } from '../public/src/game/vehicles/drones.js';
import { SURFACE_CATALOG, SURFACE_CONFIGS, SURFACE_TYPES } from '../public/src/game/terrains/surfaces.js';
import { CAR_PAINT_COLORS } from '../public/src/game/terrains/tactical-models.js';
import { LANDMARK_SPECS } from '../public/src/game/terrains/landmarks.js';
import { POWERUP_TYPES } from '../public/src/game/powerups.js';

/** Codex firepower line, described by weapon type (flame stream and contact warhead have no shell stats). */
function firepowerSpec(st) {
  if (st.weapon === WEAPON.FLAME) {
    const dps = FLAME_STREAM.DAMAGE_PER_PUFF / FLAME_STREAM.PUFF_INTERVAL;
    return {
      label: 'FIREPOWER / RANGE',
      value: `Napalm stream ~${Math.round(dps)} DMG/s · ${(FLAME_STREAM.RANGE / 2).toFixed(1)} cells · ignores APS`,
    };
  }
  if (st.weapon === WEAPON.NONE || !(st.damage > 0)) {
    return {
      label: 'FIREPOWER / RADIUS',
      value: `${KAMIKAZE_BLAST.DAMAGE} DMG Contact Warhead · ${(KAMIKAZE_BLAST.RADIUS / 2).toFixed(1)} cells`,
    };
  }
  return {
    label: 'FIREPOWER / RELOAD',
    value: `${st.damage} DMG (${st.penetration}% PEN · ${st.fireCooldown.toFixed(2)}s)`,
  };
}

const NON_BOSS_TANK_KEYS = [
  TANK_TYPES.SCOUT,
  TANK_TYPES.STANDARD,
  TANK_TYPES.HOWITZER,
  TANK_TYPES.ARMOR,
  TANK_TYPES.SAPPER,
  TANK_TYPES.HOVER,
  TANK_TYPES.KAMIKAZE,
  TANK_TYPES.FLAMETHROWER,
  TANK_TYPES.JAMMER,
  TANK_TYPES.ENGINEER,
  TANK_TYPES.STRIKER,
  TANK_TYPES.STEALTH,
];

const LANDMARK_META = Object.freeze({
  ELYSEE: { name: 'Élysée Palace', region: 'Paris', accentHex: '#E2E8F0', summary: 'Presidential palace compound with classical stonework and courtyard facade.' },
  ELYSEE_RUINED: { name: 'Élysée Palace (Ruined)', region: 'Paris', accentHex: '#94A3B8', summary: 'Shell-torn ruins of the Élysée Palace; passable debris footprint for Last Cargo.' },
  EIFFEL_TOWER: { name: 'Eiffel Tower', region: 'Paris', accentHex: '#F59E0B', summary: 'Wrought-iron lattice tower; its four corner piers block movement while the central span remains open.' },
  ARC_DE_TRIOMPHE: { name: 'Arc de Triomphe', region: 'Paris', accentHex: '#E2E8F0', summary: 'Triumphal monument with massive side piers and an open central archway for tanks and fire.' },
  NOTRE_DAME: { name: 'Notre-Dame Cathedral', region: 'Paris', accentHex: '#CBD5E1', summary: 'Twin-towered Gothic cathedral with flying buttresses and central spire.' },
  LOUVRE_PYRAMID: { name: 'Louvre Pyramid', region: 'Paris', accentHex: '#38BDF8', summary: 'Steel-and-glass courtyard pyramid acting as solid tactical cover.' },
  SACRE_COEUR: { name: 'Sacré-Cœur Basilica', region: 'Paris', accentHex: '#F8FAFC', summary: 'Romano-Byzantine white travertine basilica crowned by tiered domes.' },
  CONCORDE_OBELISK: { name: 'Luxor Obelisk (Concorde)', region: 'Paris', accentHex: '#FBBF24', summary: 'Gilded-tip red granite obelisk on Place de la Concorde.' },
  MINE_SIGN: { name: 'Minefield Warning Sign', region: 'Paris', accentHex: '#EF4444', summary: 'Roadside hazard marker indicating live anti-tank minefields; fully passable.' },
  BRANDENBURG_GATE: { name: 'Brandenburg Gate', region: 'Berlin', accentHex: '#E2E8F0', summary: 'Neoclassical Quadriga gatehouse with four pylon walls and three drivable passages.' },
  VICTORY_COLUMN: { name: 'Berlin Victory Column', region: 'Berlin', accentHex: '#FBBF24', summary: 'Tiered sandstone column topped with the gilded Victoria statue.' },
  VERSAILLES_PALACE: { name: 'Palace of Versailles', region: 'Versailles', accentHex: '#FDE047', summary: 'Expansive 16×3-cell royal palace facade forming an impenetrable northern bastion.' },
  LATONA_FOUNTAIN: { name: 'Latona Fountain', region: 'Versailles', accentHex: '#38BDF8', summary: 'Tiered marble garden fountain in the Versailles parterre.' },
  APOLLO_FOUNTAIN: { name: 'Apollo Fountain', region: 'Versailles', accentHex: '#38BDF8', summary: 'Sculpted gilded chariot fountain basin anchoring the Grand Canal axis.' },
  ATOMIUM: { name: 'Atomium', region: 'Brussels', accentHex: '#93C5FD', summary: 'Nine interconnected stainless-steel spheres supported on bipod struts.' },
  CINQUANTENAIRE_ARCH: { name: 'Cinquantenaire Arch', region: 'Brussels', accentHex: '#CBD5E1', summary: 'Triple-arch colonnade monument with three open north-south firing lanes.' },
  BRUSSELS_TOWN_HALL: { name: 'Brussels Town Hall', region: 'Brussels', accentHex: '#D6D3D1', summary: 'Brabantine Gothic town hall with an ornate central belfry spire.' },
  MANNEKEN_PIS: { name: 'Manneken Pis', region: 'Brussels', accentHex: '#60A5FA', summary: 'Compact corner fountain monument marking the Brussels sector.' },
  COLOSSEUM: { name: 'Colosseum', region: 'Rome', accentHex: '#D6D3D1', summary: 'Elliptical travertine amphitheatre with open axial gates and a playable inner arena.' },
  ARCH_OF_CONSTANTINE: { name: 'Arch of Constantine', region: 'Rome', accentHex: '#E7E5E4', summary: 'Triple-bay Roman triumphal arch with three passable central corridors.' },
  FORUM_COLUMNS: { name: 'Roman Forum Columns', region: 'Rome', accentHex: '#D6D3D1', summary: 'Corinthian colonnade remnant from the ancient Roman Forum.' },
  HOFBURG_PALACE: { name: 'Hofburg Palace', region: 'Vienna', accentHex: '#FDE68A', summary: 'Imperial Habsburg palace wing with mansard roofs and classical facade.' },
  ST_STEPHENS_CATHEDRAL: { name: "St. Stephen's Cathedral", region: 'Vienna', accentHex: '#CBD5E1', summary: 'Gothic cathedral featuring a polychrome tiled roof and towering south spire.' },
  MICHAELERTRAKT: { name: 'Hofburg Michaelertrakt', region: 'Vienna', accentHex: '#FDE68A', summary: 'Curved imperial rotunda wing with a central domed gate passage.' },
  BURGTOR: { name: 'Äußeres Burgtor', region: 'Vienna', accentHex: '#E7E5E4', summary: 'Neoclassical Heldenplatz gatehouse with three drivable archways.' },
  HELDENPLATZ_STATUE: { name: 'Heldenplatz Equestrian Statue', region: 'Vienna', accentHex: '#FBBF24', summary: 'Bronze equestrian monument on a tall stone plinth.' },
  AMSTERDAM_CANAL_HOUSES: { name: 'Amsterdam Canal Houses', region: 'Amsterdam', accentHex: '#F97316', summary: 'Row of narrow gabled Dutch brick townhouses lining the canal.' },
  WESTERKERK: { name: 'Westerkerk', region: 'Amsterdam', accentHex: '#93C5FD', summary: 'Renaissance Protestant church topped by the Imperial Crown spire.' },
  SAGRADA_FAMILIA: { name: 'Sagrada Família', region: 'Barcelona', accentHex: '#FDBA74', summary: 'Monumental Modernista basilica with towering sculpted bell spires.' },
  BARCELONA_CATHEDRAL: { name: 'Barcelona Cathedral', region: 'Barcelona', accentHex: '#D6D3D1', summary: 'Catalan Gothic cathedral with twin octagonal bell towers and central cimborio.' },
  MONTJUIC_CASTLE: { name: 'Montjuïc Castle', region: 'Barcelona', accentHex: '#A8A29E', summary: 'Star-fortress coastal bastion overlooking Barcelona harbor.' },
  COLUMBUS_MONUMENT: { name: 'Columbus Monument', region: 'Barcelona', accentHex: '#FBBF24', summary: 'Tall cast-iron Corinthian column at the foot of La Rambla.' },
  W_HOTEL_BARCELONA: { name: 'W Barcelona (Sail Tower)', region: 'Barcelona', accentHex: '#38BDF8', summary: 'Iconic sail-shaped beachfront glass skyscraper on Barceloneta.' },
  NEUSCHWANSTEIN: { name: 'Neuschwanstein Castle', region: 'Alps', accentHex: '#F8FAFC', summary: 'Romanesque Revival cliffside palace with slate turrets and courtyard keep.' },
  HOHENSALZBURG: { name: 'Hohensalzburg Fortress', region: 'Alps', accentHex: '#E2E8F0', summary: 'Hilltop medieval fortress complex with bastions and high citadel keep.' },
  MONTSERRAT_MONASTERY: { name: 'Montserrat Monastery', region: 'Alps', accentHex: '#D6D3D1', summary: 'Mountain-ridge Benedictine abbey nestled against serrated rock.' },
  MILAN_DUOMO: { name: 'Milan Cathedral (Duomo)', region: 'Italy', accentHex: '#F8FAFC', summary: 'Flamboyant Gothic marble cathedral bristling with pinnacles and flying buttresses.' },
  VERONA_ARENA: { name: 'Verona Arena', region: 'Italy', accentHex: '#FCA5A5', summary: 'Pink-marble Roman amphitheatre with open axial entrances and central arena.' },
  PANTHEON: { name: 'Pantheon', region: 'Italy', accentHex: '#E7E5E4', summary: 'Ancient Roman rotunda with a Corinthian portico and coffered oculus dome.' },
  REICHSTAG_DOME: { name: 'Reichstag Building', region: 'Germany', accentHex: '#38BDF8', summary: 'Neoclassical parliament building crowned by a modern glass-and-steel dome.' },
  FRAUENKIRCHE: { name: 'Dresden Frauenkirche', region: 'Germany', accentHex: '#FDE68A', summary: 'Baroque sandstone church topped by the iconic bell-shaped stone dome.' },
  ZOLLVEREIN_TOWER: { name: 'Zollverein Shaft XII', region: 'Germany', accentHex: '#EF4444', summary: 'Bauhaus industrial coal-mine winding tower and brick boiler hall.' },
  ERASMUS_BRIDGE: { name: 'Erasmus Bridge', region: 'Rotterdam', accentHex: '#38BDF8', summary: 'Asymmetric cable-stayed harp bridge spanning the Nieuwe Maas; fully drivable.' },
});

const LANDMARK_CATALOG = Object.freeze(
  Object.entries(LANDMARK_SPECS).map(([kind, spec]) => {
    const meta = LANDMARK_META[kind] || {};
    const totalCells = spec.cols * spec.rows;
    const blockedCount = spec.blocked.length;
    const collisionText =
      blockedCount === 0
        ? 'Passable (0 blocked)'
        : blockedCount === totalCells
        ? `Solid (${blockedCount}/${totalCells} blocked)`
        : `Partial (${blockedCount}/${totalCells} blocked)`;
    const tacticalNotes =
      blockedCount === 0
        ? 'Non-blocking landmark: tanks can drive across its entire footprint.'
        : blockedCount < totalCells
        ? 'Open archway/gate cells allow tank passage and direct line of fire; piers act as indestructible cover.'
        : 'All footprint cells act as indestructible LANDMARK cover blocking shells and movement.';
    const packLabel = (spec.pack || 'paris').toUpperCase();
    return Object.freeze({
      id: `lm_${kind.toLowerCase()}`,
      category: 'LANDMARKS',
      code: `LM-${packLabel}`,
      name: meta.name || kind.replace(/_/g, ' '),
      badge: `${meta.region || packLabel} Landmark`,
      accentHex: meta.accentHex || '#E2E8F0',
      landmarkKind: kind,
      summary: meta.summary || `${meta.region || packLabel} 3D battlefield landmark.`,
      tacticalNotes,
      specs: [
        { label: 'FOOTPRINT', value: `${spec.cols}×${spec.rows} cells (${spec.cols * 2}×${spec.rows * 2}m)` },
        { label: 'HEIGHT', value: `${spec.height.toFixed(1)}m` },
        { label: 'COLLISION', value: collisionText },
        { label: 'GLB PACK', value: packLabel },
      ],
    });
  })
);

const SURFACE_CATEGORY_TYPES = new Set([
  SURFACE_TYPES.GRASS,
  SURFACE_TYPES.SAND,
  SURFACE_TYPES.STONE,
  SURFACE_TYPES.ROAD,
  SURFACE_TYPES.RAIL,
  SURFACE_TYPES.DEEP_WATER,
  SURFACE_TYPES.ICE,
  SURFACE_TYPES.SWAMP,
  SURFACE_TYPES.OIL_SLICK,
  SURFACE_TYPES.CRATER,
  SURFACE_TYPES.FOREST,
  SURFACE_TYPES.RUBBLE,
]);

const SURFACE_ITEMS = Object.freeze([
  SURFACE_CONFIGS[SURFACE_TYPES.GRASS],
  SURFACE_CONFIGS[SURFACE_TYPES.SAND],
  SURFACE_CONFIGS[SURFACE_TYPES.STONE],
  SURFACE_CONFIGS[SURFACE_TYPES.ROAD],
  SURFACE_CONFIGS[SURFACE_TYPES.RAIL],
  SURFACE_CONFIGS[SURFACE_TYPES.DEEP_WATER],
  SURFACE_CONFIGS[SURFACE_TYPES.ICE],
  SURFACE_CONFIGS[SURFACE_TYPES.SWAMP],
  SURFACE_CONFIGS[SURFACE_TYPES.OIL_SLICK],
  SURFACE_CONFIGS[SURFACE_TYPES.CRATER],
  SURFACE_CONFIGS[SURFACE_TYPES.FOREST],
  SURFACE_CONFIGS[SURFACE_TYPES.RUBBLE],
]);

const OBJECT_ITEMS = Object.freeze([
  ...SURFACE_CATALOG.filter((s) => !SURFACE_CATEGORY_TYPES.has(s.surfaceType)),
  SURFACE_CONFIGS[SURFACE_TYPES.BRIDGE],
]);

const DECORATION_CATALOG = Object.freeze([
  Object.freeze({
    id: 'prop_car_sedan',
    category: 'DECORATIONS',
    code: 'PROP-CAR-SEDAN',
    name: 'Civilian Sedan',
    badge: 'Crushable Urban Prop',
    accentHex: '#38BDF8',
    propKind: 'car',
    tacticalModelKey: 'CAR_SEDAN',
    paintHex: CAR_PAINT_COLORS[9],
    summary: 'Parked European C-class passenger sedan placed along city streets and boulevards. Crushed on tank contact or blast.',
    tacticalNotes: 'Decorative crushable prop: offers no cover and is flattened when driven over by any tank.',
    specs: [
      { label: 'COLLISION', value: 'Crushable on tank contact or splash' },
      { label: 'GLB MODEL', value: 'CAR_SEDAN (tactical.glb)' },
      { label: 'PAINT POOL', value: `${CAR_PAINT_COLORS.length} runtime color variants` },
    ],
  }),
  Object.freeze({
    id: 'prop_car_suv',
    category: 'DECORATIONS',
    code: 'PROP-CAR-SUV',
    name: 'Civilian 4x4 SUV',
    badge: 'Crushable Urban Prop',
    accentHex: '#0F766E',
    propKind: 'car',
    tacticalModelKey: 'CAR_SUV',
    paintHex: CAR_PAINT_COLORS[13],
    summary: 'Parked 4x4 utility SUV with roof rack and rear spare wheel. Crushed on tank contact or blast.',
    tacticalNotes: 'Decorative crushable prop: offers no cover and is flattened when driven over by any tank.',
    specs: [
      { label: 'COLLISION', value: 'Crushable on tank contact or splash' },
      { label: 'GLB MODEL', value: 'CAR_SUV (tactical.glb)' },
      { label: 'PAINT POOL', value: `${CAR_PAINT_COLORS.length} runtime color variants` },
    ],
  }),
  Object.freeze({
    id: 'prop_car_van',
    category: 'DECORATIONS',
    code: 'PROP-CAR-VAN',
    name: 'Commercial Utility Van',
    badge: 'Crushable Urban Prop',
    accentHex: '#F59E0B',
    propKind: 'car',
    tacticalModelKey: 'CAR_VAN',
    paintHex: CAR_PAINT_COLORS[14],
    summary: 'Parked commercial delivery van lining industrial yards and city avenues. Crushed on tank contact or blast.',
    tacticalNotes: 'Decorative crushable prop: offers no cover and is flattened when driven over by any tank.',
    specs: [
      { label: 'COLLISION', value: 'Crushable on tank contact or splash' },
      { label: 'GLB MODEL', value: 'CAR_VAN (tactical.glb)' },
      { label: 'PAINT POOL', value: `${CAR_PAINT_COLORS.length} runtime color variants` },
    ],
  }),
  Object.freeze({
    id: 'prop_car_sedan_wreck',
    category: 'DECORATIONS',
    code: 'PROP-WRECK-SEDAN',
    name: 'Burnt Sedan Wreck',
    badge: 'Battlefield Debris Prop',
    accentHex: '#78716C',
    propKind: 'car_wreck',
    tacticalModelKey: 'CAR_SEDAN_WRECK',
    summary: 'Charred, rusted sedan hulk with buckled hood and gutted cabin from earlier shelling.',
    tacticalNotes: 'Decorative crushable prop: flattened on tank contact or explosion.',
    specs: [
      { label: 'COLLISION', value: 'Crushable on tank contact or splash' },
      { label: 'GLB MODEL', value: 'CAR_SEDAN_WRECK (tactical.glb)' },
    ],
  }),
  Object.freeze({
    id: 'prop_car_suv_wreck',
    category: 'DECORATIONS',
    code: 'PROP-WRECK-SUV',
    name: 'Burnt SUV Wreck',
    badge: 'Battlefield Debris Prop',
    accentHex: '#78716C',
    propKind: 'car_wreck',
    tacticalModelKey: 'CAR_SUV_WRECK',
    summary: 'Scorched 4x4 SUV wreck with warped roof and missing wheel.',
    tacticalNotes: 'Decorative crushable prop: flattened on tank contact or explosion.',
    specs: [
      { label: 'COLLISION', value: 'Crushable on tank contact or splash' },
      { label: 'GLB MODEL', value: 'CAR_SUV_WRECK (tactical.glb)' },
    ],
  }),
  Object.freeze({
    id: 'prop_car_van_wreck',
    category: 'DECORATIONS',
    code: 'PROP-WRECK-VAN',
    name: 'Burnt Van Wreck',
    badge: 'Battlefield Debris Prop',
    accentHex: '#78716C',
    propKind: 'car_wreck',
    tacticalModelKey: 'CAR_VAN_WRECK',
    summary: 'Gutted commercial van shell with buckled cargo walls and ajar rear door.',
    tacticalNotes: 'Decorative crushable prop: flattened on tank contact or explosion.',
    specs: [
      { label: 'COLLISION', value: 'Crushable on tank contact or splash' },
      { label: 'GLB MODEL', value: 'CAR_VAN_WRECK (tactical.glb)' },
    ],
  }),
  Object.freeze({
    id: 'prop_lamp',
    category: 'DECORATIONS',
    code: 'PROP-LAMP',
    name: 'Street Lamp Post',
    badge: 'Crushable Roadside Prop',
    accentHex: '#FDE047',
    propKind: 'lamp',
    summary: 'Urban steel street lamp with glowing sodium luminaire.',
    tacticalNotes: 'Decorative crushable prop: snaps when run over by tanks or hit by blast splash.',
    specs: [
      { label: 'COLLISION', value: 'Crushable on tank contact or splash' },
      { label: 'PLACEMENT', value: 'Sidewalks, plazas, and bridge approaches' },
    ],
  }),
  Object.freeze({
    id: 'prop_fence',
    category: 'DECORATIONS',
    code: 'PROP-FENCE',
    name: 'Wooden Fence',
    badge: 'Crushable Perimeter Prop',
    accentHex: '#A16207',
    propKind: 'fence',
    summary: 'Light timber post-and-rail fence bordering rural roads and yards.',
    tacticalNotes: 'Decorative crushable prop: offers no ballistic protection and splinters on contact.',
    specs: [
      { label: 'COLLISION', value: 'Crushable on tank contact or splash' },
      { label: 'PLACEMENT', value: 'Rural compounds, farms, and gardens' },
    ],
  }),
  Object.freeze({
    id: 'prop_shrub',
    category: 'DECORATIONS',
    code: 'PROP-SHRUB',
    name: 'Ornamental Shrub & Hedge',
    badge: 'Biome Foliage Prop',
    accentHex: '#4ADE80',
    propKind: 'shrub',
    summary: 'Biome-tinted roadside shrubs (urban green, Provence lavender, desert scrub, alpine pine).',
    tacticalNotes: 'Decorative crushable prop: unlike Forest tiles, shrubs do not conceal tanks.',
    specs: [
      { label: 'COLLISION', value: 'Crushable on tank contact or splash' },
      { label: 'VARIANTS', value: 'Urban, Provence Lavender, Desert, Alpine' },
    ],
  }),
  Object.freeze({
    id: 'prop_barricade',
    category: 'DECORATIONS',
    code: 'PROP-BARRICADE',
    name: 'Road Hazard Barricade',
    badge: 'Crushable Roadside Prop',
    accentHex: '#EF4444',
    propKind: 'barricade',
    summary: 'Red-and-white striped portable traffic sawhorse barrier.',
    tacticalNotes: 'Decorative crushable prop: easily flattened by any armored vehicle.',
    specs: [
      { label: 'COLLISION', value: 'Crushable on tank contact or splash' },
      { label: 'PLACEMENT', value: 'Road checkpoints and construction zones' },
    ],
  }),
]);

const SHIP_CATALOG = Object.freeze([
  (() => {
    const b = SHIP_CONFIGS.BARGE;
    return Object.freeze({
      id: 'ship_barge',
      category: 'SHIPS',
      shipKind: 'BARGE',
      code: 'NAVAL-01 // BARGE',
      name: 'Cargo Barge',
      badge: 'River & Coastal Freighter',
      accentHex: '#0EA5E9',
      summary:
        'Flat-decked heavy coastal cargo barge capable of transporting shipping containers, fuel barrels, supply crates, turrets, and armored vehicles across waterways.',
      specs: [
        { label: 'FOOTPRINT', value: `${b.lengthCells}×${b.widthCells} cells (${b.metres}m)` },
        { label: 'MAX HP / ARMOR', value: `${b.hp} HP / ${b.armor}% Armor` },
        { label: 'CRUISE SPEED', value: `${b.speed} c/s` },
        { label: 'CARGO DECK', value: `${b.deck.length}×${b.deck.width}m` },
      ],
    });
  })(),
  (() => {
    const c = SHIP_CONFIGS.CORVETTE;
    return Object.freeze({
      id: 'ship_corvette',
      category: 'SHIPS',
      shipKind: 'CORVETTE',
      code: 'NAVAL-02 // CORVETTE',
      name: 'Missile Corvette',
      badge: 'Armed Naval Escort',
      accentHex: '#38BDF8',
      summary:
        'Fast patrol corvette armed with an independent bow naval cannon turret and an aft multi-tube missile salvo launcher for coastal fire support.',
      specs: [
        { label: 'FOOTPRINT', value: `${c.lengthCells}×${c.widthCells} cells (${c.metres}m)` },
        { label: 'MAX HP', value: `${c.hp} HP` },
        { label: 'CRUISE SPEED', value: `${c.speed} c/s` },
        { label: 'BOW TURRET', value: `${c.turrets.bow.hp} HP · ${c.turrets.bow.range}m range` },
        { label: 'AFT SALVO', value: `${c.turrets.aft.count}×${c.turrets.aft.damage} DMG · ${c.turrets.aft.range}m range` },
      ],
    });
  })(),
]);

const AIRCRAFT_DRONE_CATALOG = Object.freeze([
  (() => {
    const a = AIRCRAFT_CONFIGS.STRATEGIC_BOMBER;
    return Object.freeze({
      id: 'air_strategic_bomber',
      category: 'AIRCRAFT',
      aircraftKey: 'STRATEGIC_BOMBER',
      modelUrl: a.modelUrl,
      code: 'AIR-01 // BOMBER',
      name: 'Strategic Jet Bomber',
      badge: 'Allied Air Strike Aircraft',
      accentHex: '#F59E0B',
      summary:
        'High-speed swept-wing strategic bomber that sweeps across the sector to drop precision heavy bomb salvos or thermobaric ordnance while revealing fog of war.',
      specs: [
        { label: 'AIRSPEED', value: `${a.speed} c/s` },
        { label: 'ALTITUDE', value: `${a.altitude}m` },
        { label: 'FLYBY WINDOW', value: `${a.flybySec}s` },
        { label: 'RECON RADIUS', value: `${a.reconRadiusCells} cells` },
      ],
    });
  })(),
  (() => {
    const a = AIRCRAFT_CONFIGS.AC130_SPOOKY;
    return Object.freeze({
      id: 'air_ac130_spooky',
      category: 'AIRCRAFT',
      aircraftKey: 'AC130_SPOOKY',
      modelUrl: a.modelUrl,
      code: 'AIR-02 // GUNSHIP',
      name: 'AC-130 Spooky Gunship',
      badge: 'Orbital Close Air Support',
      accentHex: '#F97316',
      summary:
        'Four-engine turboprop gunship that orbits a designated target zone, delivering sustained side-mounted cannon fire and wide-area tactical reconnaissance.',
      specs: [
        { label: 'ORBIT ALTITUDE', value: `${a.orbitHeight}m` },
        { label: 'LOITER DURATION', value: `${a.durationSec}s` },
        { label: 'FIRE CADENCE', value: `${a.fireIntervalSec}s (${a.weaponId})` },
        { label: 'RECON RADIUS', value: `${a.reconRadiusCells} cells` },
      ],
    });
  })(),
  (() => {
    const h = AIRCRAFT_CONFIGS.ATTACK_HELICOPTER;
    return Object.freeze({
      id: 'air_attack_helicopter',
      category: 'AIRCRAFT',
      aircraftKey: 'ATTACK_HELICOPTER',
      modelUrl: h.modelUrl,
      code: 'AIR-03 // HELICOPTER',
      name: 'Attack Helicopter Gunship',
      badge: 'Hostile Airborne Miniboss',
      accentHex: '#EF4444',
      summary:
        'Hostile twin-rotor attack gunship equipped with onboard Active Protection System (APS), telegraphed unguided rocket salvos, and a rapid-fire chin autocannon.',
      specs: [
        { label: 'DURABILITY / APS', value: `${h.hullHitsToDestroy} hull hits · ${h.apsCharges}-charge APS` },
        { label: 'SPEED / ALTITUDE', value: `${h.cruiseSpeed} c/s · ${h.hoverAltitude}m hover` },
        { label: 'ROCKET SALVO', value: `${h.rocketSalvoCount}×${h.rocketDamage} DMG` },
        { label: 'CHIN AUTOCANNON', value: `${h.autocannonBursts}×${h.autocannonDamage} DMG` },
        { label: 'BOUNTY REWARD', value: `${h.rewardCredits} CR` },
      ],
    });
  })(),
  (() => {
    const d = DRONE_CONFIGS.REPAIR_DRONE;
    return Object.freeze({
      id: 'drone_repair',
      category: 'AIRCRAFT',
      droneKey: 'REPAIR_DRONE',
      modelUrl: d.modelUrl,
      code: 'UAV-01 // REPAIR',
      name: 'Field-Repair Quadrotor Drone',
      badge: 'Allied Support UAV',
      accentHex: '#10B981',
      summary:
        'Autonomous allied quadrotor UAV dispatched via Air Support to hover over the player MBT and perform rapid nanite hull restoration in the field.',
      specs: [
        { label: 'REPAIR PAYLOAD', value: `+${d.healAmount} HP` },
        { label: 'HOVER DURATION', value: `${d.durationSec}s` },
        { label: 'APPROACH SPEED', value: `${d.approachSpeed} c/s` },
        { label: 'HOVER ALTITUDE', value: `${d.hoverAltitude}m` },
      ],
    });
  })(),
  (() => {
    const d = DRONE_CONFIGS.RECON_DRONE;
    return Object.freeze({
      id: 'drone_recon',
      category: 'AIRCRAFT',
      droneKey: 'RECON_DRONE',
      modelUrl: d.modelUrl,
      code: 'UAV-02 // RECON',
      name: 'Tactical Recon Drone',
      badge: 'Tank-Mounted Recon UAV',
      accentHex: '#06B6D4',
      summary:
        'Tank-launched quadrotor reconnaissance UAV that flies to a target sector, orbits overhead to pierce fog of war, and docks back onto the hull.',
      specs: [
        { label: 'REVEAL RADIUS', value: `${d.revealRadiusCells} cells` },
        { label: 'LOITER / COOLDOWN', value: `${d.durationSec}s / ${d.cooldownSec}s` },
        { label: 'ORBIT RADIUS', value: `${d.orbitRadiusCells} cells` },
        { label: 'GARAGE PRICE', value: `${d.creditPrice} CR` },
      ],
    });
  })(),
]);

export const CODEX_CATEGORIES = Object.freeze([
  Object.freeze({
    id: 'TANKS',
    label: 'TANKS & ARMOR',
    count: 20,
    icon: '◈',
  }),
  Object.freeze({
    id: 'SHIPS',
    label: 'SHIPS & NAVAL',
    count: SHIP_CATALOG.length,
    icon: '⚓',
  }),
  Object.freeze({
    id: 'AIRCRAFT',
    label: 'AIRCRAFT & DRONES',
    count: AIRCRAFT_DRONE_CATALOG.length,
    icon: '✈',
  }),
  Object.freeze({
    id: 'SURFACES',
    label: 'SURFACES & TERRAIN',
    count: SURFACE_ITEMS.length,
    icon: '▣',
  }),
  Object.freeze({
    id: 'OBJECTS',
    label: 'OBJECTS & INFRASTRUCTURE',
    count: OBJECT_ITEMS.length + 1,
    icon: '▤',
  }),
  Object.freeze({
    id: 'DECORATIONS',
    label: 'DECORATIONS & PROPS',
    count: DECORATION_CATALOG.length,
    icon: '✿',
  }),
  Object.freeze({
    id: 'LANDMARKS',
    label: 'LANDMARKS',
    count: LANDMARK_CATALOG.length,
    icon: '❖',
  }),
  Object.freeze({
    id: 'POWERUPS',
    label: 'FIELD POWER-UPS',
    count: Object.keys(POWERUP_TYPES).length,
    icon: '✦',
  }),
  Object.freeze({
    id: 'EFFECTS',
    label: 'COMBAT EFFECTS',
    count: 9,
    icon: '⚡',
  }),
]);

export const CODEX_ITEMS = Object.freeze([
  Object.freeze({
    id: PLAYER_TANK_CONFIG.id,
    category: 'TANKS',
    code: PLAYER_TANK_CONFIG.code,
    name: PLAYER_TANK_CONFIG.name,
    badge: PLAYER_TANK_CONFIG.role,
    accentHex: PLAYER_TANK_CONFIG.accentHex,
    isPlayerMbt: true,
    summary: PLAYER_TANK_CONFIG.description,
    specs: PLAYER_TANK_CONFIG.specs,
  }),

  ...NON_BOSS_TANK_KEYS.map((tankKey) => {
    const cfg = TANK_CONFIGS[tankKey];
    const st = computeTankStats(cfg.loadout, cfg.base);
    return Object.freeze({
      id: `enemy_${cfg.id}`,
      category: 'TANKS',
      code: cfg.code,
      name: cfg.name,
      badge: cfg.role,
      accentHex: cfg.accentHex,
      enemyClass: cfg.id,
      summary: cfg.description,
      specs: [
        { label: 'LOADOUT', value: cfg.loadoutSummary },
        ...(cfg.sizeClass ? [{ label: 'SIZE CLASS', value: cfg.sizeClass }] : []),
        { label: 'DURABILITY (MAX HP)', value: `${st.maxHP} HP` },
        { label: 'ARMOR REDUCTION', value: formatArmor(st) },
        { label: 'MOVE SPEED / MASS', value: `${st.moveSpeed.toFixed(1)} c/s (${st.totalMass} t)` },
        {
          label: 'SIGHT / RADIO RANGE',
          value: `${st.sightRadius}m Sight / ${st.radioAlertRadius}m Radio (50%)`,
        },
        firepowerSpec(st),
      ],
      spawnEnemy: cfg.id,
    });
  }),

  ...Object.values(SECTOR_BOSS_CONFIGS).map((bossCfg) => {
    const bossStats = computeTankStats(bossCfg.loadout, bossCfg.base);
    return Object.freeze({
      id: bossCfg.id,
      category: 'TANKS',
      code: bossCfg.code,
      name: bossCfg.name,
      badge: bossCfg.role,
      accentHex: bossCfg.accentHex,
      enemyClass: bossCfg.enemyClass,
      summary: bossCfg.description,
      specs: [
        { label: 'LOADOUT', value: bossCfg.loadoutSummary },
        ...(bossCfg.sizeClass ? [{ label: 'SIZE CLASS', value: bossCfg.sizeClass }] : []),
        { label: 'MAX HP / ARMOR', value: `${bossStats.maxHP} HP / ${formatArmor(bossStats)}` },
        {
          label: 'SIGHT / RADIO RANGE',
          value: `${bossStats.sightRadius}m Sight / ${bossStats.radioAlertRadius}m Radio`,
        },
        { label: bossCfg.specialFeatureLabel, value: bossCfg.specialFeatureValue },
      ],
      spawnEnemy: bossCfg.enemyClass,
    });
  }),

  ...[
    {
      id: 'armored_locomotive',
      kind: TRAIN_UNIT_TYPES.ARMORED_LOCOMOTIVE,
      code: 'TRAIN-01 // LOCOMOTIVE',
      badge: 'Armored Assault Engine',
      accentHex: '#DC2626',
      summary:
        'Heavily armored diesel assault locomotive with a sloped ram prow. Destroying the locomotive halts the entire armored train in place, while surviving combat cars continue firing as stationary pillboxes.',
      extraSpec: { label: 'RAM & DESTRUCTION', value: '28 Ram DMG · Halts train on 0 HP' },
    },
    {
      id: 'armored_turret_car',
      kind: TRAIN_UNIT_TYPES.ARMORED_TURRET_CAR,
      code: 'TRAIN-02 // ARTILLERY CAR',
      badge: '360° Turret Rail Car',
      accentHex: '#EF4444',
      summary:
        'Sloped armored combat car mounting an independent 360° tank cannon turret. Destroying the car disables its turret while the rest of the train keeps rolling.',
      extraSpec: { label: 'ARMAMENT', value: '22 DMG · 20% Pen · 2.4s Reload' },
    },
    {
      id: 'armored_rocket_car',
      kind: TRAIN_UNIT_TYPES.ARMORED_ROCKET_CAR,
      code: 'TRAIN-03 // ROCKET & APS CAR',
      badge: 'MLRS & Active Protection',
      accentHex: '#F97316',
      summary:
        'Armored support car armed with a rotating twin MLRS pod firing 2-rocket salvos and a 4-charge Active Protection System (APS) that intercepts incoming hostile shells and missiles.',
      extraSpec: { label: 'ARMAMENT & APS', value: '2×16 DMG Rockets · 4-Charge APS (4.8m)' },
    },
  ].map((entry) => {
    const cfg = TRAIN_UNIT_CONFIGS[entry.kind];
    return Object.freeze({
      id: entry.id,
      category: 'TANKS',
      code: entry.code,
      name: cfg.name,
      badge: entry.badge,
      accentHex: entry.accentHex,
      armoredTrainKind: entry.kind,
      summary: entry.summary,
      specs: [
        { label: 'MAX HP / ARMOR', value: `${cfg.maxHP} HP / ${cfg.armor}% Armor` },
        { label: 'FACTIONS', value: 'Enemy Patrols & Allied Escort' },
        entry.extraSpec,
      ],
    });
  }),

  ...SHIP_CATALOG,
  ...AIRCRAFT_DRONE_CATALOG,

  ...SURFACE_ITEMS.map((surface) =>
    Object.freeze({
      id: surface.id,
      category: 'SURFACES',
      code: surface.code,
      name: surface.name,
      role: surface.role,
      badge: surface.role,
      accentHex: surface.accentHex,
      surfaceType: surface.surfaceType,
      turretType: surface.turretType,
      previewType: 'SURFACE',
      description: surface.description,
      summary: surface.description,
      tacticalNotes: surface.description,
      specs: surface.specs,
    })
  ),

  ...OBJECT_ITEMS.map((surface) =>
    Object.freeze({
      id: surface.id,
      category: 'OBJECTS',
      code: surface.code,
      name: surface.name,
      role: surface.role,
      badge: surface.role,
      accentHex: surface.accentHex,
      surfaceType: surface.surfaceType,
      turretType: surface.turretType,
      previewType: surface.turretType ? 'TURRET' : 'OBJECT',
      description: surface.description,
      summary: surface.description,
      tacticalNotes: surface.description,
      specs: surface.specs,
    })
  ),

  ...LANDMARK_CATALOG,
  Object.freeze({
    id: 'object_rail_bridge',
    category: 'OBJECTS',
    code: 'OBJECT-RAIL-BRIDGE',
    name: 'Steel Through-Truss Rail Bridge',
    badge: 'Railway Object',
    accentHex: '#64748B',
    objectType: 'RAIL_BRIDGE',
    previewType: 'OBJECT',
    summary: 'Riveted steel through-truss railway bridge placed as an object over the underlying terrain.',
    tacticalNotes: 'Passable railway deck. Trains may occupy bridge cells while the bridge remains underneath.',
    specs: [
      { label: 'PLACEMENT', value: 'Object layer; overlays any surface' },
      { label: 'RAILWAY', value: 'Connects rail track across water and ground' },
      { label: 'STRUCTURE', value: 'Steel trusses, cross-bracing, ballast, sleepers, and rails' },
    ],
  }),

  ...DECORATION_CATALOG,

  ...Object.values(POWERUP_TYPES).map((p) =>
    Object.freeze({
      id: `pwr_${p.id}`,
      category: 'POWERUPS',
      code: p.code || p.name.toUpperCase(),
      name: p.name,
      badge: p.role || (p.duration > 0 ? `Timed Boost (${p.duration}s)` : 'Permanent / Standalone Module'),
      accentHex: p.accentHex || `#${p.colorHex.toString(16).padStart(6, '0')}`,
      powerupType: p.id,
      summary: p.description,
      specs: p.specs,
      spawnPowerup: p.id,
    })
  ),

  Object.freeze({
    id: 'fx_cannon',
    category: 'EFFECTS',
    code: 'FX-BALLISTICS',
    name: 'APFSDS & Heavy Shell Ballistics',
    badge: 'Direct-Fire Ordnance',
    accentHex: '#FBBF24',
    effectType: 'CANNON',
    summary:
      'Demonstrates standard kinetic shells (Mk1–Mk3) vs Mk4/Mk5 Heavy Armor-Piercing rounds against reinforced concrete, including muzzle flash, hydro-recoil damping, and concrete spalling with exposed rebar.',
    specs: [
      { label: 'NORMAL SHELL (Mk1–Mk3)', value: '1 DMG to Concrete (16 hits) · 1 Brick layer' },
      { label: 'HEAVY AP (Mk4 / Mk5)', value: '4 DMG to Concrete (4 hits) · 2 Brick layers' },
      { label: 'PENETRATION FORMULA', value: 'EffArmor = max(0, Armor% - Pen%)' },
    ],
  }),

  Object.freeze({
    id: 'fx_missile',
    category: 'EFFECTS',
    code: 'FX-ATGM',
    name: 'Homing ATGM Guided Missile',
    badge: 'Standalone Module Ordnance',
    accentHex: '#EF4444',
    effectType: 'MISSILE',
    summary:
      'Fired from the standalone ROCKET_LAUNCHER module. Continuously steers toward the nearest hostile armor signature (7 rad/s turn rate), bypassing 80% of target armor and sweeping proximity mines.',
    specs: [
      { label: 'DAMAGE / PEN', value: `${MISSILE.DAMAGE} DMG / ${MISSILE.PENETRATION}% Penetration` },
      { label: 'FLIGHT SPEED', value: `${MISSILE.SPEED} cells/s (Turn rate ${MISSILE.TURN_RATE} rad/s)` },
      { label: 'MODULE TYPE', value: 'Standalone Non-Leveled Module' },
    ],
  }),

  Object.freeze({
    id: 'fx_artillery',
    category: 'EFFECTS',
    code: 'FX-ARTILLERY',
    name: '152mm Indirect Artillery Barrage',
    badge: 'Ballistic Arc & Danger Ring',
    accentHex: '#F97316',
    effectType: 'ARTILLERY',
    summary:
      'High-trajectory howitzer shell launched over obstacles onto a blinking red target ring. Deals 40 splash damage across a 1.5-cell radius unless intercepted at 72% flight progress by player APS.',
    specs: [
      { label: 'SPLASH DAMAGE', value: `40 DMG (${ARTILLERY.SPLASH_RADIUS} cells radius)` },
      { label: 'FLIGHT TIME', value: `${ARTILLERY.FLIGHT_TIME}s ballistic arc` },
      { label: 'APS INTERCEPT', value: `Interceptable at ${Math.round(APS.ARTILLERY_ENGAGE_PROGRESS * 100)}% arc progress` },
    ],
  }),

  Object.freeze({
    id: 'fx_aps',
    category: 'EFFECTS',
    code: 'FX-APS-ARENA',
    name: '4-Corner "Arena" APS Interception',
    badge: 'Standalone Defense Module',
    accentHex: '#10B981',
    effectType: 'APS',
    summary:
      'Standalone non-leveled active protection module. Four corner-mounted radar pods (FR, FL, RR, RL) scan for incoming threats. Light shells and all missiles cost 1 charge; Cannon Mk4/Mk5, HOWITZER and each BOSS_DUAL shell cost 2. Insufficient charges are preserved. Flames bypass APS.',
    specs: [
      { label: 'DETECTION RADIUS', value: `${APS.DETECT_RADIUS} cells (360° coverage)` },
      { label: 'REARM COOLDOWN', value: `${APS.REARM_TIME}s between intercepts` },
      { label: 'MODULE TYPE', value: 'Standalone Non-Leveled (4–12 max charges by Frame tier)' },
    ],
  }),

  Object.freeze({
    id: 'fx_flame',
    category: 'EFFECTS',
    code: 'FX-THERMAL',
    name: 'Thermal Flamethrower Cone',
    badge: 'Close-Range Incendiary',
    accentHex: '#EF4444',
    effectType: 'FLAME',
    summary:
      'Continuous stream of expanding thermal plasma projected by enemy FLAMETHROWER special weapons. Ignores APS interception and rapidly clears forest camouflage cover.',
    specs: [
      { label: 'APS BYPASS', value: 'Cannot be intercepted by APS' },
      { label: 'TERRAIN EFFECT', value: 'Incinerates Forest tiles on contact' },
    ],
  }),

  Object.freeze({
    id: 'fx_mine',
    category: 'EFFECTS',
    code: 'FX-MINEFIELD',
    name: 'Proximity Landmine & Detonation',
    badge: 'Standalone Minelayer Module',
    accentHex: '#EAB308',
    effectType: 'MINE',
    summary:
      'Deployed by the standalone MINE_LAYER enemy module along flanking avenues. Arms after a short delay with a blinking red beacon and detonates on proximity or when swept by cannon/ATGM fire.',
    specs: [
      { label: 'BLAST DAMAGE', value: '35 DMG in 1.2-cell radius' },
      { label: 'COUNTERPLAY', value: 'Destroy with cannon fire or ATGM sweep' },
    ],
  }),

  Object.freeze({
    id: 'fx_jammer',
    category: 'EFFECTS',
    code: 'FX-ECM-PULSE',
    name: 'ECM Electronic Warfare Field',
    badge: 'Standalone Jammer Module',
    accentHex: '#A855F7',
    effectType: 'JAMMER',
    summary:
      'Electromagnetic interference wave emitted by the standalone JAMMER enemy module within an 11-unit radius. Suppresses player APS radar interception and locks out ATGM missile launches.',
    specs: [
      { label: 'SUPPRESSION RADIUS', value: '5.5 cells around Jammer tank' },
      { label: 'SYSTEMS DISABLED', value: 'APS "Arena" & Homing ATGM Launcher' },
    ],
  }),

  Object.freeze({
    id: 'fx_airdrop',
    category: 'EFFECTS',
    code: 'FX-AIR-DROP',
    name: 'Allied Parachute Air Drop',
    badge: 'Configurable Resupply Crate',
    accentHex: '#F59E0B',
    effectType: 'AIR_DROP',
    summary:
      'Parachute-deployed tactical supply crate that descends onto a marked landing zone. Configurable per sector: on Sector 35 it restores 100% of cannon shells, APS charges, and ATGM missiles.',
    specs: [
      { label: 'SECTOR 35 PAYLOAD', value: 'Full Shells · Full APS · Full ATGM' },
      { label: 'DROP CADENCE', value: 'First drop at 22s, then every 35s' },
    ],
  }),

  Object.freeze({
    id: 'fx_repair',
    category: 'EFFECTS',
    code: 'FX-NANITE-REPAIR',
    name: 'HQ Field Repair & Emergency Kit',
    badge: 'Hull Restoration System',
    accentHex: '#10B981',
    effectType: 'REPAIR',
    summary:
      'Stationing the player tank within 2.5 cells of the Allied Command Base activates passive nanite welding (+3 HP/s with emerald spark emission). Below 33% HP, the standalone Repair Kit module triggers an instant +20 HP burst.',
    specs: [
      { label: 'HQ PASSIVE REPAIR', value: `+${BASE_REPAIR.RATE} HP/s within ${BASE_REPAIR.RADIUS_CELLS} cells` },
      { label: 'AUTO-REPAIR MODULE', value: '+20 HP instant burst at <33% HP' },
    ],
  }),
].map((item) =>
  Object.freeze({
    ...item,
    role: item.role || item.badge || item.category,
    subtitle: item.subtitle || item.badge || item.code,
    description: item.description || item.summary || '',
    tacticalNotes:
      item.tacticalNotes ||
      (item.isPlayerMbt
        ? 'Use the 5×5 Configurator below (Cannon Mk1–Mk5, CH1–CH5, F1–F5, E1–E5, A1–A5) to inspect every 3D component level and standalone module in real time.'
        : item.category === 'POWERUPS'
        ? 'Collect this trophy in the field or click the button below to air-drop it directly into the live combat sector.'
        : item.category === 'TANKS'
        ? 'Rotate the 360° turntable to inspect armor sloping, roadwheels, hull frame, and turret ordnance.'
        : item.category === 'SHIPS'
        ? 'Rotate the 360° turntable to inspect hull geometry, deck layout, and naval weapon mounts.'
        : item.category === 'AIRCRAFT'
        ? 'Rotate the 360° turntable to inspect airframe silhouette, rotors, and ordnance hardpoints.'
        : 'Press SPACE or click Test Fire below to trigger the live 3D demonstration on the stage.'),
    previewType:
      item.previewType ||
      (item.isPlayerMbt
        ? 'PLAYER_TANK'
        : item.category === 'TANKS'
        ? 'ENEMY_TANK'
        : item.category === 'SHIPS'
        ? 'SHIP'
        : item.category === 'AIRCRAFT'
        ? 'AIRCRAFT'
        : item.category === 'POWERUPS'
        ? 'POWERUP'
        : item.category === 'SURFACES'
        ? 'SURFACE'
        : item.category === 'DECORATIONS'
        ? 'DECORATION'
        : item.category === 'LANDMARKS'
        ? 'LANDMARK'
        : item.category === 'OBJECTS'
        ? 'OBJECT'
        : 'EFFECT'),
    isBoss: Boolean(item.id?.startsWith('boss_')),
  })
));
