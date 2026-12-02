import berlinMap from '../public/maps/campaign/mission-16-berlin-brandenburg-gate.json' with { type: 'json' };

/** Row of the showcase railway: the Stadtbahn line along the north edge of the Tiergarten. */
export const SHOWCASE_RAIL_ROW = 0;

/**
 * Drops `row` from every rectangle `[row, col, rows?, cols?, ...style]` of a terrain layer, so the
 * railway owns that row. Entries that are not plain number rectangles (landmarks, decals, props,
 * fixed objects) are kept as they are.
 */
function clipRow(entries, row) {
  if (!Array.isArray(entries)) return entries;
  const out = [];
  for (const entry of entries) {
    if (!Array.isArray(entry) || typeof entry[0] !== 'number' || typeof entry[1] !== 'number' || entry.slice(2).some((v) => typeof v !== 'number')) {
      out.push(entry);
      continue;
    }
    const [r, c, rows = 1, cols = 1, ...style] = entry;
    if (row < r || row >= r + rows) {
      out.push(entry);
      continue;
    }
    if (row > r) out.push([r, c, row - r, cols, ...style]);
    if (row < r + rows - 1) out.push([row + 1, c, r + rows - 1 - row, cols, ...style]);
  }
  return out;
}

/**
 * Builds the 40x40 Showcase Map on top of Mission 16 (Berlin: Brandenburg Gate): Tiergarten
 * forest & lake, wide avenues and a railway along the north edge for the showcase highlights.
 * The mission's landmarks (Brandenburg Gate, Victory Column) are left out.
 */
export function buildShowcaseMapDefinition() {
  const terrain = {};
  for (const [key, entries] of Object.entries(berlinMap.terrain)) {
    terrain[key] = clipRow(entries, SHOWCASE_RAIL_ROW);
  }
  // No sandbags: two of the mission's sandbag walls sit on the scene 1 convoy avenue (row 18).
  terrain.sandbags = [];
  // No landmarks: the showcase map keeps only ordinary city blocks, parks and roads.
  terrain.landmark = [];
  // An edge-to-edge railway is a transit track: the armored train enters from one map edge and
  // leaves through the other (TrainController).
  terrain.rail = [[SHOWCASE_RAIL_ROW, 0, 1, 40]];

  return {
    ...berlinMap,
    id: 999,
    mapId: 'showcase-demo',
    code: 'SHOWCASE // 40×40',
    name: 'Berlin: Tactical Showcase',
    subtitle: 'SHOWCASE // FULL ARSENAL DEMONSTRATION',
    objective: 'Demonstrate all tactical systems',
    gameMode: 'extermination',
    // The director moves on to the next scene; the mission itself never ends (mapRules.js).
    rules: {
      spawnSectorBossOnClear: false,
      disableVictory: true,
      disableDefeat: true,
    },
    completionReward: { credits: 0 },
    terrain,
    // Enemy armored train. Only the armored train scene lets it run; every other scene keeps it
    // offscreen (ShowcaseDirector.loadScene).
    trains: [{ armored: true, faction: 'enemy', direction: 1, respawnSec: 2 }],
    enemies: {
      ...berlinMap.enemies,
      totalCount: 0,
      maxConcurrent: 0,
      spawnDelaySec: 999,
      enemyPool: ['SCOUT', 'STANDARD', 'ARMOR', 'FLAMETHROWER', 'HOWITZER', 'STRIKER', 'SAPPER', 'BOSS_MAMMOTH'],
      encounters: [],
    },
    boss: {
      enemyClass: 'BOSS_MAMMOTH',
      name: 'MAMMOTH MK-V',
      title: 'Super-Heavy Command Dreadnought',
      spawnCell: { row: 26, col: 28 },
    },
  };
}
