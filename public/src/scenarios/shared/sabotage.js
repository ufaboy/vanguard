/**
 * Control sabotage (shared scenario behavior): enemies sent to a control channel there for a few
 * seconds, then the scenario decides what the sabotage does (break a pump, flip a switch).
 * Written only against the public Scenario API.
 *
 * A target is the scenario's own state object for a control: `{ control, channel }`, where
 * `control` is the handle from `ctx.controls.add()`. `step()` writes `channel` (seconds of the
 * longest-running sabotage there this step, 0 when none) for the HUD.
 *
 * @param {object} [options]
 * @param {number} [options.seconds=3]  channel time that completes a sabotage
 * @param {number} [options.reach=3]  world distance from the control at which enemies channel
 */
export function createSabotage({ seconds = 3, reach = 3 } = {}) {
  const goals = new Map();
  const channels = new Map();
  return {
    /** Sends an enemy handle to a target. */
    send(enemy, target) {
      goals.set(enemy, target);
      channels.delete(enemy);
      enemy.setGoal(target.control);
    },

    /**
     * @param {number} dt
     * @param {Iterable<{ channel: number }>} targets  every target, reset to 0 first
     * @param {object} rules
     * @param {(target: object) => boolean} rules.abandon  the enemy gives up (goal cleared)
     * @param {(target: object) => boolean} [rules.blocked]  no progress this step
     * @param {(target: object) => void} rules.done  the sabotage completed
     */
    step(dt, targets, { abandon, blocked = () => false, done }) {
      for (const target of targets) target.channel = 0;
      for (const [enemy, target] of goals) {
        if (!enemy.alive) {
          goals.delete(enemy);
          channels.delete(enemy);
          continue;
        }
        if (abandon(target)) {
          enemy.setGoal(null);
          goals.delete(enemy);
          channels.delete(enemy);
          continue;
        }
        const { control } = target;
        if (blocked(target) || Math.hypot(enemy.x - control.x, enemy.z - control.z) > reach) {
          channels.set(enemy, 0);
          continue;
        }
        const channel = (channels.get(enemy) || 0) + dt;
        channels.set(enemy, channel);
        target.channel = Math.max(target.channel, channel);
        if (channel < seconds) continue;
        enemy.setGoal(null);
        goals.delete(enemy);
        channels.delete(enemy);
        done(target);
      }
    },
  };
}
