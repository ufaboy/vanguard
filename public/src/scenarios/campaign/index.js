/**
 * Campaign sector: the map's own encounters and rules decide the outcome (shared skirmish
 * module). Progression pays the sector's completion reward (`manifest.sectors`) on victory and
 * records completion on the career save.
 */
import { defineScenario } from '../../scenario-api/index.js';
import { runSkirmish } from '../shared/skirmish.js';

export default defineScenario({
  setup(ctx) {
    runSkirmish(ctx);
  },
});
