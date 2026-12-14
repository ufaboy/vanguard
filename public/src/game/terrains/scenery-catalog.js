/** Shared map data available without loading the 3D renderer. */
const ALL = (cols, rows) => {
  const cells = [];
  for (let dr = 0; dr < rows; dr++) for (let dc = 0; dc < cols; dc++) cells.push([dr, dc]);
  return cells;
};

export const WORLD_OBJECT_SPECS = Object.freeze({
  iron_factory: Object.freeze({ cols: 3, rows: 5, blocked: ALL(3, 5), height: 6.53, hp: 150, archetype: 'collapse', label: 'Iron Factory' }),
  port_crane: Object.freeze({ cols: 3, rows: 1, blocked: [[0, 0], [0, 2]], height: 10.5, hp: 35, archetype: 'collapse', label: 'Port Gantry Crane' }),
  lighthouse: Object.freeze({ cols: 1, rows: 1, blocked: [[0, 0]], height: 9.4, hp: 35, archetype: 'topple', fallLength: 4, label: 'Coastal Lighthouse' }),
  windmill: Object.freeze({ cols: 1, rows: 1, blocked: [[0, 0]], height: 7.2, hp: 25, archetype: 'topple', fallLength: 3, label: 'Windmill' }),
  field_radar: Object.freeze({ cols: 1, rows: 1, blocked: [[0, 0]], height: 6.0, hp: 25, archetype: 'topple', fallLength: 3, label: 'Field Radar Tower' }),
  smokestack: Object.freeze({ cols: 1, rows: 1, blocked: [[0, 0]], height: 9.8, hp: 35, archetype: 'topple', fallLength: 4, label: 'Industrial Smokestack' }),
  pumpjack: Object.freeze({ cols: 2, rows: 1, blocked: [[0, 0], [0, 1]], height: 3.2, hp: 10, archetype: 'oil_blast', label: 'Oil Pumpjack' }),
  city_fountain: Object.freeze({ cols: 2, rows: 2, blocked: ALL(2, 2), height: 2.8, hp: 30, archetype: 'water_burst', label: 'City Fountain' }),
  obelisk_monument: Object.freeze({ cols: 1, rows: 1, blocked: [[0, 0]], height: 6.7, hp: 30, archetype: 'topple', fallLength: 3, label: 'Obelisk Monument' }),
});

/** Kinds that may be authored in a map's `landmarks3d` list. */
export function normalizeQuarterTurns(rotation = 0) {
  return ((Math.round((Number(rotation) || 0) / 90) % 4) + 4) % 4;
}

/** Grid cells blocked by a `{ kind, row, col, rotation? }` world object entry. */
export function worldObjectBlockedCells(entry) {
  const spec = WORLD_OBJECT_SPECS[entry?.kind];
  if (!spec) throw new Error(`Unknown world object kind: ${entry?.kind}`);
  const q = normalizeQuarterTurns(entry?.rotation);
  return spec.blocked.map(([dr, dc]) => {
    let rOff = dr;
    let cOff = dc;
    if (q === 1) {
      rOff = spec.cols - 1 - dc;
      cOff = dr;
    } else if (q === 2) {
      rOff = spec.rows - 1 - dr;
      cOff = spec.cols - 1 - dc;
    } else if (q === 3) {
      rOff = dc;
      cOff = spec.rows - 1 - dr;
    }
    return { row: entry.row + rOff, col: entry.col + cOff };
  });
}

export const PLACEABLE_LANDMARKS = Object.freeze([
  'EIFFEL_TOWER',
  'ARC_DE_TRIOMPHE',
  'NOTRE_DAME',
  'LOUVRE_PYRAMID',
  'SACRE_COEUR',
  'CONCORDE_OBELISK',
  'BRANDENBURG_GATE',
  'VICTORY_COLUMN',
  'VERSAILLES_PALACE',
  'LATONA_FOUNTAIN',
  'APOLLO_FOUNTAIN',
  'ATOMIUM',
  'CINQUANTENAIRE_ARCH',
  'BRUSSELS_TOWN_HALL',
  'MANNEKEN_PIS',
  'COLOSSEUM',
  'ARCH_OF_CONSTANTINE',
  'FORUM_COLUMNS',
  'HOFBURG_PALACE',
  'ST_STEPHENS_CATHEDRAL',
  'MICHAELERTRAKT',
  'BURGTOR',
  'HELDENPLATZ_STATUE',
  'AMSTERDAM_CANAL_HOUSES',
  'WESTERKERK',
  'SAGRADA_FAMILIA',
  'BARCELONA_CATHEDRAL',
  'MONTJUIC_CASTLE',
  'COLUMBUS_MONUMENT',
  'W_HOTEL_BARCELONA',
  'NEUSCHWANSTEIN',
  'HOHENSALZBURG',
  'MONTSERRAT_MONASTERY',
  'MILAN_DUOMO',
  'VERONA_ARENA',
  'PANTHEON',
  'REICHSTAG_DOME',
  'FRAUENKIRCHE',
  'ZOLLVEREIN_TOWER',
  'ERASMUS_BRIDGE',
]);
