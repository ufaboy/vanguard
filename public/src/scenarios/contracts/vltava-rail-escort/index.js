/**
 * Vltava Rail Escort: escort the allied armored train IRON EXPRESS across Prague while ambush
 * waves come in. The skeleton contract of the scenario system (docs/scenario-system/plan.en.md,
 * Phase 2): it proves registry, lazy loading, lifecycle, simulation time, results and settlement.
 *
 * Rules (from the legacy path, see phase-0-audit.md section 7):
 * - victory: every authored encounter wave has spawned and no enemy is left;
 * - defeat: the allied train's locomotive is destroyed (player destruction is always a defeat).
 * The waves, entrances and the train itself stay in the map JSON, in the map editor's format.
 */
import { N_ } from '../../../i18n/index.js';
import { defineScenario } from '../../../scenario-api/index.js';

const VICTORY_BANNER = N_('ALL HOSTILE FORCES ELIMINATED! REMAINING BATTLEFIELD LOOT AUTO-COLLECTED!');
const TRAIN_LOST = N_('ALLIED ARMORED TRAIN DESTROYED! MISSION FAILED!');

export default defineScenario({
  setup(ctx) {
    const win = () => ctx.finish({ outcome: 'victory', banner: VICTORY_BANNER });
    // Finish while the last kill still owns the camera focus. A unit can also leave without a kill.
    ctx.events.on('enemy:killed', () => {
      const { live, toSpawn } = ctx.encounters.status();
      if (!live && !toSpawn) win();
    });
    ctx.events.once('encounters:cleared', win);
    ctx.events.on('train:destroyed', ({ defeatOnLoss }) => {
      if (defeatOnLoss) ctx.finish({ outcome: 'defeat', reason: TRAIN_LOST });
    });
    ctx.encounters.start();
  },
});
