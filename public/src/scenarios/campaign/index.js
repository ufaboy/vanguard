/**
 * Campaign sector: the map's own encounters and rules decide the outcome (shared skirmish
 * module). Progression pays the sector's completion reward (`manifest.sectors`) on victory and
 * records completion on the career save.
 */
import { defineScenario } from '../../scenario-api/index.js';
import { runSkirmish } from '../shared/skirmish.js';
import { runLinz } from './linz.js';
import { runHoekVanHolland } from './hoek-van-holland.js';

const GARDA_CHANNEL_COL = 2;
const GARDA_PASS_INTERVAL = 75;
const NICE_CORVETTE_ID = 'corvette-1';
const NICE_CORVETTE_ROUTE = [{ row: 7, col: 37.5 }, { row: 33, col: 37.5 }];

function loadGardaBarge(ctx, bargeId) {
  // Two lanes of three containers, with clearance around each slot.
  const slots = [-2.1, 0, 2.1].flatMap(z => [{ x: -0.55, z }, { x: 0.55, z }]);
  const count = 1 + Math.floor(ctx.random() * slots.length);
  for (let i = 0; i < count; i++) {
    const [slot] = slots.splice(Math.floor(ctx.random() * slots.length), 1);
    ctx.ships.addCargo(bargeId, { id: `${bargeId}-cargo-${i}`, kind: 'CONTAINER', ...slot });
  }
}

function startGardaTraffic(ctx) {
  const north = { row: -6, col: GARDA_CHANNEL_COL };
  const south = { row: 45, col: GARDA_CHANNEL_COL };
  let southbound = true;
  let bargeId;

  // The exit order is valid only after the bow crosses the map boundary.
  ctx.events.on('ship:entered', ({ id }) => {
    if (id !== bargeId) return;
    ctx.ships.exit(id, southbound ? south : north);
    southbound = !southbound;
  });

  function sail() {
    if (bargeId && ctx.ships.get(bargeId)) return;
    const start = southbound ? north : south;
    bargeId = ctx.ships.spawn({ kind: 'BARGE', ...start, rotation: southbound ? 180 : 0 });
    if (!bargeId) return;
    loadGardaBarge(ctx, bargeId);
    ctx.ships.moveTo(bargeId, { row: 20, col: GARDA_CHANNEL_COL });
  }

  sail();
  ctx.time.every(GARDA_PASS_INTERVAL, sail);
}

function startNiceCorvette(ctx) {
  ctx.ships.setFaction(NICE_CORVETTE_ID, 'ENEMY');
  ctx.ships.setBoss(NICE_CORVETTE_ID, true);
  ctx.ships.setTurretEnabled(NICE_CORVETTE_ID, 'bow', true);
  ctx.ships.setTurretEnabled(NICE_CORVETTE_ID, 'aft', true);
  ctx.ships.patrol(NICE_CORVETTE_ID, NICE_CORVETTE_ROUTE);
}

export default defineScenario({
  setup(ctx) {
    if (ctx.attempt.mapId === 'campaign-09') return runLinz(ctx);
    if (ctx.attempt.mapId === 'campaign-25') return runHoekVanHolland(ctx);
    const requiredShips = ctx.attempt.mapId === 'campaign-34' ? [NICE_CORVETTE_ID] : [];
    runSkirmish(ctx, { factoryWaves: { min: 1, max: 3, fallbackSec: 5 }, requiredShips });
    if (ctx.attempt.mapId === 'campaign-04') startGardaTraffic(ctx);
    if (ctx.attempt.mapId === 'campaign-34') startNiceCorvette(ctx);
  },
});
