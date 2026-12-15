/**
 * Domain 3: Gameplay invariants, connectivity, mines, breaches, HQ cover, and tactical heuristics.
 * Mode-aware for campaign, contract, stronghold_assault, and survival.
 */
import { TileType } from '../../public/src/game/terrains/surfaces.js';
import { LAND_MINE } from '../../public/src/game/constants.js';
import { EnemyClass } from '../../public/src/game/vehicles/tanks.js';
import { normalizeMapDefinition } from '../../public/src/game/levels.js';
import { cellInfo, effectiveLayout, toTerrainMap } from '../../.agents/skills/create-map/scripts/layered-layout.mjs';

const SIGHT_CELLS = 14;
const FOREST_SIGHT_CELLS = 4;
const OPEN_SQUARE_LIMIT = 7;
const OVERWATCH_LIMIT = 0.5;

/**
 * Validates Domain 3 (Gameplay, Connectivity & Tactics).
 * @param {object} rawMap
 * @returns {{ errors: Array<{ code: string, message: string }>, warnings: Array<{ code: string, message: string }>, metrics: object }}
 */
export function validateGameplay(rawMap) {
  const errors = [];
  const warnings = [];
  const addErr = (code, message) => errors.push({ code, message });
  const addWarn = (code, message) => warnings.push({ code, message });

  const size = rawMap.gridSize ?? 40;
  const map = toTerrainMap(rawMap);
  const layout = effectiveLayout(rawMap);
  const info = cellInfo(rawMap);
  const runtime = normalizeMapDefinition(map);

  const isSurvival = rawMap.gameMode === 'survival' || rawMap.design?.enemySide === 'all';
  const enemySide = rawMap.design?.enemySide || (isSurvival ? 'all' : 'north');

  const inside = (c) => c && Number.isInteger(c.row) && Number.isInteger(c.col) && c.row >= 0 && c.col >= 0 && c.row < size && c.col < size;
  const key = (c) => `${c.row},${c.col}`;
  const passable = (c) => inside(c) && info[c.row][c.col].passable;
  const breachable = (c) => inside(c) && (info[c.row][c.col].passable || info[c.row][c.col].destructible);

  // 1. Player spawn & HQ baseCell
  if (!passable(rawMap.playerSpawnCell)) {
    addErr('gameplay_spawn', `playerSpawnCell must be a passable stock-track cell: ${JSON.stringify(rawMap.playerSpawnCell)}`);
  }
  if (!inside(rawMap.baseCell) || layout[rawMap.baseCell.row].slice(rawMap.baseCell.col, rawMap.baseCell.col + 2) !== 'HH') {
    addErr('gameplay_base', `baseCell and its right neighbour must be HH: ${JSON.stringify(rawMap.baseCell)}`);
  }

  // 2. BFS connectivity from playerSpawnCell
  const reached = new Set();
  const reachedBreach = new Set();
  if (passable(rawMap.playerSpawnCell)) {
    const q = [rawMap.playerSpawnCell];
    reached.add(key(rawMap.playerSpawnCell));
    for (let i = 0; i < q.length; i++) {
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const next = { row: q[i].row + dr, col: q[i].col + dc };
        if (passable(next) && !reached.has(key(next))) {
          reached.add(key(next));
          q.push(next);
        }
      }
    }

    const bq = [rawMap.playerSpawnCell];
    reachedBreach.add(key(rawMap.playerSpawnCell));
    for (let i = 0; i < bq.length; i++) {
      for (const [dr, dc] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
        const next = { row: bq[i].row + dr, col: bq[i].col + dc };
        if (breachable(next) && !reachedBreach.has(key(next))) {
          reachedBreach.add(key(next));
          bq.push(next);
        }
      }
    }
  }

  // 3. Enemies config, entrances, patrols, initialCells
  const cfg = rawMap.enemies || {};
  const groups = cfg.encounters || [];
  const entrances = cfg.entrances || [];
  const entranceIds = new Set(entrances.map((e) => e.id));
  if (entranceIds.size !== entrances.length) {
    addErr('gameplay_duplicate_entrance', 'Entrance IDs must be unique');
  }

  const targets = [...entrances, ...groups.flatMap((g) => [...(g.initialCells || []), ...(g.patrolRoute || [])])];
  for (const cell of targets) {
    if (!passable(cell)) {
      addErr('gameplay_target_blocked', `Entrance/patrol/opening cell must be passable: ${JSON.stringify(cell)}`);
    } else if (!reached.has(key(cell))) {
      if (!reachedBreach.has(key(cell))) {
        addErr('gameplay_target_unreachable', `Entrance/patrol/opening cell is cut off by impassable terrain: ${JSON.stringify(cell)}`);
      } else {
        addWarn('gameplay_breach_only_target', `Target cell requires breaching walls to reach from player spawn: ${JSON.stringify(cell)}`);
      }
    }
  }

  if (enemySide === 'north') {
    const spawnPoints = [...entrances, ...groups.flatMap((g) => g.initialCells || [])];
    for (const cell of spawnPoints) {
      if (!inside(cell) || cell.row > 13) {
        addErr('gameplay_north_spawn', `Spawn/opening cell outside northern third (row 0..13): ${JSON.stringify(cell)}`);
      }
    }
    const row0Open = Array.from({ length: size }, (_, c) => passable({ row: 0, col: c })).some(Boolean);
    if (!row0Open) {
      addErr('gameplay_sealed_north', 'Row 0 has no open passable entry cell on north-entry map');
    }
  }

  if (rawMap.enemies) {
    const initial = cfg.initialSpawnCount ?? 4;
    const cap = cfg.maxConcurrent ?? 8;
    if (!Number.isInteger(initial) || initial <= 0 || !Number.isInteger(cap) || cap < initial) {
      addErr('gameplay_spawn_limits', 'Initial/live enemy limits must be positive integers and initial <= live cap');
    }
    const canonical = (type) => EnemyClass[type] || (Object.values(EnemyClass).includes(type) ? type : null);
    const pool = groups.length ? groups.flatMap((g) => g.enemies || []) : (rawMap.enemyPool || cfg.enemyPool || []);
    for (const type of pool) {
      if (!canonical(type)) addErr('gameplay_unknown_enemy', `Unknown enemy type: ${type}`);
    }
    if (groups.length > 0) {
      if (rawMap.enemyPool || cfg.enemyPool) {
        addErr('gameplay_redundant_pool', 'Redundant enemyPool when enemies.encounters is defined');
      }
      if (cfg.fixedSpawns) {
        addErr('gameplay_unused_fixed_spawns', 'fixedSpawns is not read by the game; scenarios spawn fixed enemies themselves');
      }
      if (groups[0].initialCells?.length !== initial) {
        addErr('gameplay_initial_cells', `Opening initialCells (${groups[0].initialCells?.length ?? 0}) must match initialSpawnCount (${initial})`);
      }
      if ((groups[0].enemies?.length ?? 0) < initial) {
        addErr('gameplay_opening_roster', 'Opening roster must include all initial tanks');
      }
      for (const group of groups) {
        if (!Array.isArray(group.enemies) || group.enemies.length === 0) {
          addErr('gameplay_empty_encounter', `Encounter ${group.id} has no roster`);
        }
        if (!Number.isFinite(group.recoverySec) || group.recoverySec < 0) {
          addErr('gameplay_invalid_recovery', `Encounter ${group.id} has invalid recovery time`);
        }
        if (!group.entrances?.length || !group.entrances.every((id) => entranceIds.has(id))) {
          addErr('gameplay_missing_entrance_ref', `Encounter ${group.id} references missing entrances`);
        }
      }
    }
  }

  // 4. Powerups & BOXES reachability
  for (const pickup of runtime.powerups || []) {
    if (!reached.has(key(pickup))) {
      addErr('gameplay_unreachable_powerup', `Unreachable authored powerup: ${JSON.stringify(pickup)}`);
    }
  }
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (info[r][c].object === TileType.BOXES && !reachedBreach.has(`${r},${c}`)) {
        addErr('gameplay_unreachable_box', `Unreachable supply BOX at (${r},${c})`);
      }
    }
  }

  // 5. Mines: passable, no chain detonation
  const chainCells = LAND_MINE.BLAST_RADIUS_CELLS * 0.85;
  const mines = runtime.mines || [];
  for (const m of mines) {
    if (!passable(m)) {
      addErr('gameplay_mine_blocked', `Mine must sit on an open stock-track cell: ${JSON.stringify(m)}`);
    }
  }
  for (let i = 0; i < mines.length; i++) {
    for (let j = i + 1; j < mines.length; j++) {
      const dist = Math.hypot(mines[i].row - mines[j].row, mines[i].col - mines[j].col);
      if (dist <= chainCells) {
        addErr('gameplay_mine_chain', `Mines chain-detonate (${dist.toFixed(2)} <= ${chainCells.toFixed(2)} cells): ${JSON.stringify(mines[i])} ${JSON.stringify(mines[j])}`);
      }
    }
  }

  // 6. Enemy command base / stronghold_assault
  const enemyBaseCell = runtime.enemyBase?.cell || rawMap.enemyBase?.cell;
  if (enemyBaseCell) {
    if (!inside(enemyBaseCell)) {
      addErr('gameplay_enemy_base_bounds', `Enemy base cell outside bounds: ${JSON.stringify(enemyBaseCell)}`);
    } else {
      if (enemyBaseCell.row > 8) {
        addErr('gameplay_enemy_base_row', `Enemy command base must be in north (row 0..8), got row ${enemyBaseCell.row}`);
      }
      if (!reachedBreach.has(key(enemyBaseCell))) {
        addErr('gameplay_enemy_base_unreachable', `Enemy command base is cut off by impassable WATER: ${JSON.stringify(enemyBaseCell)}`);
      }
    }
  }

  // 7. HQ cover (standard southern HQ unless baseDefense === 'authored' or defeatOnBaseLoss === false)
  if (
    inside(rawMap.baseCell) &&
    rawMap.baseCell.row === size - 1 &&
    rawMap.baseDefense !== 'authored' &&
    rawMap.rules?.defeatOnBaseLoss !== false
  ) {
    const { row: br, col: bc } = rawMap.baseCell;
    const span = [bc - 1, bc, bc + 1, bc + 2];
    const missingWall = span.filter((c) => c >= 0 && c < size && info[br - 2][c].object !== TileType.CONCRETE);
    if (missingWall.length) {
      addErr('gameplay_hq_cover', `HQ shield row ${br - 2} needs CONCRETE at cols ${missingWall.join(', ')}`);
    }
    const blockedGap = span.filter((c) => c >= 0 && c < size && !passable({ row: br - 1, col: c }));
    if (blockedGap.length) {
      addErr('gameplay_hq_cover', `HQ drive-up row ${br - 1} is blocked at cols ${blockedGap.join(', ')}`);
    }
    if (!passable({ row: br - 1, col: bc - 2 }) && !passable({ row: br - 1, col: bc + 3 })) {
      addErr('gameplay_hq_cover', `HQ drive-up row ${br - 1} has no open side entry (cols ${bc - 2} / ${bc + 3})`);
    }
  }

  // 9. Warnings: isolated cells, concrete frame, and tactical heuristics
  let open = 0, isolated = 0, edgeC = 0;
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (info[r][c].passable) {
        open++;
        if (!reached.has(`${r},${c}`)) isolated++;
      }
      if ((r === 0 || r === size - 1 || c === 0 || c === size - 1) && layout[r][c] === 'C') edgeC++;
    }
  }
  if (isolated > 0) {
    addWarn('tactics_isolated_cells', `${isolated} disconnected stock-track cell(s)`);
  }
  if (edgeC >= (size * 4 - 4) * 0.35) {
    addWarn('tactics_concrete_frame', `Outer perimeter has ${edgeC} Concrete (C) cells (>= 35%)`);
  }

  // 9a. Open object-free squares >= 7x7
  const dp = Array.from({ length: size }, () => new Array(size).fill(0));
  const openAreas = [];
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      if (!info[r][c].empty) continue;
      dp[r][c] = r && c ? 1 + Math.min(dp[r - 1][c], dp[r][c - 1], dp[r - 1][c - 1]) : 1;
    }
  }
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) {
      const n = dp[r][c];
      if (n >= OPEN_SQUARE_LIMIT && (r + 1 >= size || dp[r + 1][c] < n + 1) && (c + 1 >= size || dp[r][c + 1] < n + 1)) {
        openAreas.push({ size: n, rows: [r - n + 1, r], cols: [c - n + 1, c] });
      }
    }
  }
  const dedupOpen = openAreas
    .sort((a, b) => b.size - a.size)
    .filter((a, i, arr) => !arr.slice(0, i).some(
      (b) => a.rows[0] >= b.rows[0] - 2 && a.rows[1] <= b.rows[1] + 2 && a.cols[0] >= b.cols[0] - 2 && a.cols[1] <= b.cols[1] + 2
    ));
  for (const a of dedupOpen) {
    addWarn('tactics_open_area', `${a.size}x${a.size} object-free square at rows ${a.rows.join('-')}, cols ${a.cols.join('-')}`);
  }

  // 9b. Overwatch & ambush along entrance->HQ routes
  let bestOverwatch = null;
  if (entrances.length > 0 && inside(rawMap.baseCell)) {
    const goal = new Set();
    const { row: br, col: bc } = rawMap.baseCell;
    const cellKey = (r, c) => r * size + c;
    for (let dr = -3; dr <= 0; dr++) {
      for (let dc = -2; dc <= 3; dc++) {
        if (passable({ row: br + dr, col: bc + dc })) goal.add(cellKey(br + dr, bc + dc));
      }
    }
    const routes = [];
    for (const e of entrances) {
      const prev = new Map([[cellKey(e.row, e.col), -1]]);
      const q = [[e.row, e.col]];
      let end = null;
      for (let i = 0; i < q.length && end == null; i++) {
        const [r, c] = q[i];
        if (goal.has(cellKey(r, c))) { end = cellKey(r, c); break; }
        for (const [dr, dc] of [[1, 0], [0, 1], [0, -1], [-1, 0]]) {
          const nr = r + dr, nc = c + dc;
          if (passable({ row: nr, col: nc }) && !prev.has(cellKey(nr, nc))) {
            prev.set(cellKey(nr, nc), cellKey(r, c));
            q.push([nr, nc]);
          }
        }
      }
      const cells = [];
      for (let k = end; k != null && k !== -1; k = prev.get(k)) cells.push(k);
      routes.push({ id: e.id, cells: new Set(cells), length: cells.length, reachesBase: end != null });
      if (end == null) addWarn('tactics_breach_only_route', `Entrance '${e.id}' has no open path to HQ (breach-only)`);
    }

    const routeCells = [...new Set(routes.flatMap((rt) => [...rt.cells]))];
    if (routeCells.length > 0) {
      const sees = (r0, c0, r1, c1) => {
        const d = Math.hypot(r1 - r0, c1 - c0);
        if (d > SIGHT_CELLS) return false;
        const steps = Math.ceil(d * 2);
        let inForest = info[r1][c1].forest;
        for (let s = 1; s < steps; s++) {
          const r = Math.round(r0 + ((r1 - r0) * s) / steps);
          const c = Math.round(c0 + ((c1 - c0) * s) / steps);
          if ((r === r0 && c === c0) || (r === r1 && c === c1)) continue;
          if (info[r][c].blocksShots) return false;
          if (info[r][c].forest) inForest = true;
        }
        return !inForest || d <= FOREST_SIGHT_CELLS;
      };
      for (let r = size / 2; r < size; r++) {
        for (let c = 0; c < size; c++) {
          if (!info[r][c].passable) continue;
          let seen = 0;
          const perRoute = routes.map((rt) =>
            rt.length ? [...rt.cells].filter((k) => sees(r, c, Math.floor(k / size), k % size)).length / rt.length : 0
          );
          for (const k of routeCells) if (sees(r, c, Math.floor(k / size), k % size)) seen++;
          const share = seen / routeCells.length;
          if (!bestOverwatch || share > bestOverwatch.share) bestOverwatch = { row: r, col: c, share, perRoute };
        }
      }
      if (bestOverwatch && bestOverwatch.share >= OVERWATCH_LIMIT) {
        addWarn('tactics_overwatch', `Cell (${bestOverwatch.row},${bestOverwatch.col}) sees ${Math.round(bestOverwatch.share * 100)}% of all route cells`);
      }
      if (bestOverwatch && bestOverwatch.perRoute.every((s) => s >= 0.25)) {
        addWarn('tactics_overwatch_all', `Cell (${bestOverwatch.row},${bestOverwatch.col}) covers >= 25% of every route`);
      }

      const sectorOf = (r, c) => `${r < 14 ? 'north' : r < 26 ? 'middle' : 'south'}-${c < 13 ? 'west' : c < 27 ? 'centre' : 'east'}`;
      const routeSectors = new Set(routeCells.map((k) => sectorOf(Math.floor(k / size), k % size)));
      const sectors = {};
      for (let r = 0; r < size; r++) {
        for (let c = 0; c < size; c++) {
          if (!info[r][c].passable) continue;
          if (!routeCells.some((k) => Math.abs(Math.floor(k / size) - r) + Math.abs((k % size) - c) <= 4)) continue;
          const hugsCover = [[1, 0], [-1, 0], [0, 1], [0, -1]].some(([dr, dc]) => info[r + dr]?.[c + dc]?.blocksShots);
          if (!info[r][c].forest && !hugsCover) continue;
          const name = sectorOf(r, c);
          sectors[name] = (sectors[name] || 0) + 1;
        }
      }
      for (const s of routeSectors) {
        if ((sectors[s] || 0) < 4) addWarn('tactics_ambush', `Sector ${s} has only ${sectors[s] || 0} cover/forest cells near routes`);
      }
    }
  }

  return {
    errors,
    warnings,
    metrics: { openCells: open, reachableCells: reached.size, bestOverwatch },
  };
}
