/**
 * KAMIKAZE ability (WARHEAD module): the tank carries no gun and detonates its warhead
 * on contact with the player. The approach and the zigzag charge are the `hunter` role's job.
 */

import { KAMIKAZE_BLAST } from '../constants.js';

const CONTACT_WARHEAD = Object.freeze({
  /** World distance to the player that sets the warhead off (proximity trigger inside blast radius). */
  TRIGGER_RANGE: 3.0,
});

function detonateWarhead(tank, game) {
  game.detonateExplosionAt(
    tank.x,
    tank.z,
    KAMIKAZE_BLAST.RADIUS,
    KAMIKAZE_BLAST.DAMAGE,
    false,
    { forceComponent: 'chassis' },
    false,
    KAMIKAZE_BLAST.PENETRATION,
    'WARHEAD',
    null,
    { damageAll: true, excludeEnemy: tank }
  );
  return true;
}

export const contactWarhead = Object.freeze({
  id: 'contactWarhead',
  module: 'WARHEAD',
  /** No main gun: the engine skips aiming, attack tokens and every shooting branch. */
  unarmed: true,
  contactRange: CONTACT_WARHEAD.TRIGGER_RANGE,

  /** Detonates at the tank; the engine then removes the tank without a kill reward. */
  onContact: detonateWarhead,

  /** Dead-man's switch: detonates when destroyed by gunfire, damaging player, allies, and cover. */
  onDestroyed: detonateWarhead,
});
