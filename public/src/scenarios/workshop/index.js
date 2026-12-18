/**
 * Workshop map: the map's encounters and rules decide the outcome (shared skirmish module), with
 * a plain "Victory". The 'workshop' profile runs a stock tank with no saves, settlement, medals,
 * garage or credit banners.
 */
import { N_ } from '../../i18n/index.js';
import { defineScenario } from '../../scenario-api/index.js';
import { runSkirmish } from '../shared/skirmish.js';
import { runLinz } from './linz.js';
import { runMarseille } from './marseille.js';

export default defineScenario({
  setup(ctx) {
    if (ctx.attempt.mapId === 'linz-danube-steelworks') return runLinz(ctx);
    if (ctx.attempt.mapId === 'marseille-old-port') return runMarseille(ctx);
    runSkirmish(ctx, { victoryBanner: N_('Victory') });
  },
});
