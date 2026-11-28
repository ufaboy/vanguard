/**
 * Behavior modes: who makes the decisions for an enemy tank.
 *
 *   default  the tank's own AI (behavior actions, role brain, Gunner, abilities, boss scripts).
 *   actor    a puppet: the tank makes no decisions of its own. A scenario director moves, aims
 *            and fires it; the engine only keeps the passive world running for it (collision,
 *            damage and death, mines and fire, shield / EMP / APS / stealth timers, visibility,
 *            boss HP phases).
 *
 * A tank gets its mode at spawn (`createEnemyAt(..., { behavior })`, default `default`) and can
 * switch at any time through `engine.setEnemyBehavior(tank, mode, { aware })`.
 */
const BEHAVIOR_MODES = Object.freeze({
  default: Object.freeze({ id: 'default', autonomous: true }),
  actor: Object.freeze({ id: 'actor', autonomous: false }),
});

/** Mode object for a mode id; unknown ids throw so a typo in a scenario fails loudly. */
export function resolveBehaviorMode(id = 'default') {
  const mode = BEHAVIOR_MODES[id];
  if (!mode) throw new Error(`Unknown behavior mode "${id}"`);
  return mode;
}

/** True when the tank runs its own AI; tanks without a mode are autonomous. */
export function isAutonomous(tank) {
  return tank?.behaviorMode?.autonomous !== false;
}
