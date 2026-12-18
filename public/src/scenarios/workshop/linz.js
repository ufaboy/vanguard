/** Linz preview. The factory redirects ground units. Four more tanks travel on the Danube. */
import { N_ } from '../../i18n/index.js';
import { runSkirmish } from '../shared/skirmish.js';
import { startLanding } from '../shared/landing.js';

const cell = (row, col) => ({ row, col });

// Ship orders use hull centres. Leave clearance for braking against the quay.
const LANDINGS = [
  {
    wave: 1, id: 'ore-barge', start: cell(-6, 16), rotation: 180, berth: cell(12.8, 16),
    tanks: [
      { type: 'armor', route: [cell(18.5, 15), cell(33, 15), cell(33, 19), cell(34.5, 19)] },
      { type: 'standard', route: [cell(18.5, 17), cell(19.5, 17), cell(19.5, 15), cell(22, 15), cell(22, 14), cell(33, 14), cell(33, 18), cell(35, 18)] },
    ],
  },
  {
    wave: 2, id: 'coal-barge', start: cell(21.8, 45), rotation: 90, berth: cell(21.8, 29.5),
    tanks: [
      { type: 'armor', route: [cell(24.5, 26), cell(28.5, 26), cell(28.5, 25), cell(33, 25), cell(33, 21), cell(35, 21)] },
      { type: 'armor', route: [cell(24.5, 33), cell(28.5, 33), cell(28.5, 35), cell(36, 35), cell(36, 23)] },
    ],
  },
];

export function runLinz(ctx) {
  let remaining = LANDINGS.length;
  ctx.events.on('encounters:cleared', () => {
    if (remaining) ctx.hud.banner(N_('Eliminate the remaining landing force'), 5);
  });
  ctx.events.on('encounters:wave', ({ index }) => {
    const plan = LANDINGS.find(item => item.wave === index);
    if (plan) startLanding(ctx.scope(), plan, () => {
      remaining--;
      checkVictory();
    });
  });
  const checkVictory = runSkirmish(ctx, {
    victoryBanner: N_('Victory'),
    factoryWaves: { min: 1, max: 3, fallbackSec: 5 },
    canWin: () => remaining === 0,
  });
}
