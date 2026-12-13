/**
 * Ring patrol, the first shared behavior module (docs/scenario-system/plan.en.md, section 7).
 * Built only on the public Scenario API, so any scenario can reuse it: the enemy walks the ring
 * of cells in order until `stop()` hands it back to its default AI; `resume()` restarts the walk
 * from the corner it last headed for.
 */

/**
 * @param {import('../../scenario-api/index.js').ScenarioContext} ctx
 * @param {import('../../scenario-api/index.js').EnemyHandle} enemy
 * @param {{ row: number, col: number }[]} ring  corners, walked in order and looped
 * @param {{ arriveDistance?: number }} [options]  world distance that counts as reaching a corner
 */
export function createRingPatrol(ctx, enemy, ring, { arriveDistance = 3 } = {}) {
  const points = ring.map((cell) => ctx.world.point(cell));
  let index = 0;
  let active = true;
  return {
    get active() {
      return active;
    },
    /** Call every step while the patrol runs. */
    step() {
      if (!active || !enemy.alive) return;
      const p = points[index];
      if (Math.hypot(enemy.x - p.x, enemy.z - p.z) < arriveDistance) index = (index + 1) % ring.length;
      enemy.setGoal(ring[index]);
    },
    stop() {
      if (!active) return;
      active = false;
      if (enemy.alive) enemy.setGoal(null);
    },
    resume() {
      active = true;
    },
  };
}
