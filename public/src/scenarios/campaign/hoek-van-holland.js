/** Storm Fort 1881, then intercept the retreating corvette if it survived. */
import { N_ } from '../../i18n/index.js';
import { startLanding } from '../shared/landing.js';

const GUARD = 'harbour-guard';
const INTERCEPT_SECONDS = 30;
const cell = (row, col) => ({ row, col });
const SOUTH = {
  id: 'south-barge', rotation: 270, start: cell(29.8, -6), berth: cell(29.8, 12),
  warning: N_('Landing barge approaching the south quay!'),
  tanks: [
    { type: 'armor', z: 0.9, route: [cell(32.5, 12), cell(33, 12), cell(33, 30), cell(28, 30)] },
    { type: 'hover', z: -0.6, route: [cell(32.5, 12), cell(33, 12), cell(33, 16), cell(36, 16)] },
  ],
};
const NORTH = {
  shoreHeading: 180,
  id: 'north-barge', rotation: 270, start: cell(10.8, -6), berth: cell(10.8, 8),
  warning: N_('Landing barge approaching Fort 1881!'),
  tanks: [
    { type: 'armor', route: [cell(7.5, 9), cell(5, 9), cell(5, 13)] },
    { type: 'armor', route: [cell(7.5, 7), cell(6, 7)] },
  ],
};

// Rounded turns keep the long hull clear of both landing lanes.
const HARBOUR = [
  cell(16.5, 21), cell(17.6, 23.6), cell(20.2, 24.7), cell(22.8, 23.6),
  cell(23.9, 21), cell(23.9, 10), cell(22.8, 7.4), cell(20.2, 6.3),
  cell(17.6, 7.4), cell(16.5, 10),
];
const FORT_PATROL = [cell(15, 22), cell(15, 7)];
const FORT_TAKEN = N_('Fort captured! Intercept the escaping corvette if you can.');
const SUNK = N_('Fort captured. Corvette sunk!');
const ESCAPED = N_('Fort captured. The corvette escaped.');
const SECURED = N_('Fort captured. The port is secure.');

export function runHoekVanHolland(ctx) {
  const { ships } = ctx;
  const assault = ctx.scope();
  const east = ctx.world.point(cell(39, 29));
  const north = ctx.world.point(cell(9, 39));
  let phase = 0;
  let retreating = false;
  let sunk = false;
  const win = banner => ctx.finish({ outcome: 'victory', banner });

  ships.setFaction(GUARD, 'ENEMY');
  ships.setBoss(GUARD, true);
  ships.setTurretEnabled(GUARD, 'bow', true);
  ships.patrol(GUARD, HARBOUR);

  // A fast advance and the wave clock share one monotonic phase.
  function advance(target) {
    while (phase < target) {
      phase++;
      const plan = phase === 1 ? SOUTH : NORTH;
      startLanding(ctx.scope(), plan);
      ctx.hud.banner(plan.warning, 5);
      if (sunk) continue;
      if (plan === SOUTH) ships.setTurretEnabled(GUARD, 'aft', true);
      else ships.patrol(GUARD, FORT_PATROL);
    }
  }
  assault.events.on('encounters:wave', ({ index }) => advance(Math.min(index, 2)));
  assault.onUpdate(() => {
    if (phase === 2) return;
    const player = ctx.player.pose();
    if (player.z <= north.z) advance(2);
    else if (player.x >= east.x) advance(1);
  });

  ctx.events.on('ship:destroyed', ({ id }) => {
    if (id !== GUARD) return;
    sunk = true;
    if (retreating) win(SUNK);
  });
  ctx.events.on('ship:exited', ({ id }) => {
    if (retreating && id === GUARD) win(ESCAPED);
  });
  assault.events.on('enemyBase:destroyed', () => {
    assault.close();
    if (sunk) return win(SUNK);
    retreating = true;
    const ship = ships.get(GUARD);
    if (!ship || !ships.exit(GUARD, cell(ship.row, -8))) return win(SECURED);
    ships.setVisible(GUARD, true);
    ctx.hud.banner(FORT_TAKEN, 6);
    // A blocked channel must not turn the optional intercept into a required kill.
    ctx.time.after(INTERCEPT_SECONDS, () => win(SECURED));
  });
  ctx.encounters.start();
}
