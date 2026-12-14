/**
 * Last Cargo: recon and tow raid. Seven container spots, three of them real; the rest are
 * booby-trapped decoys. Scan [T], the recon drone and the harbour master's manifest reveal them.
 *
 * Rules:
 * - Group G0 patrols the yards. Its first engineer is the harbour master: destroying it
 *   recovers the manifest (+500), which reveals the unknown real container nearest the barge.
 * - Hooking the first real container calls the hunters (G1) to it. A decoy blows up on the hook
 *   (engine trap: damage, stun) and calls the alarm group to it, at most twice.
 * - Each delivery pays 1500. The first calls the bridge blockade (G2), the second the quayside
 *   strike group (G3); the third wins the contract. There is no medal.
 * - Pay (manifest): 4000 on victory.
 *
 * The map keeps terrain, gates and the player spawn; everything below is scenario data.
 */
import { N_ } from '../../../i18n/index.js';
import { defineScenario } from '../../../scenario-api/index.js';
import { runFactories } from '../../shared/factories.js';

const CONTAINERS = [
  { id: 'cargo-a', row: 10, col: 8, realWeight: 3 },
  { id: 'cargo-b', row: 10, col: 23, realWeight: 3 },
  { id: 'cargo-c', row: 18, col: 3, realWeight: 2 },
  { id: 'cargo-d', row: 18, col: 33, realWeight: 2 },
  { id: 'cargo-e', row: 19, col: 16, realWeight: 2 },
  { id: 'cargo-f', row: 26, col: 25, realWeight: 1 },
  { id: 'cargo-g', row: 26, col: 9, realWeight: 1 },
];
const PAD = { rowMin: 33, rowMax: 35, colMin: 8, colMax: 11 };
const INTERCEPTS = [{ row: 22, col: 5 }, { row: 22, col: 19 }, { row: 22, col: 31 }, { row: 14, col: 9 }, { row: 14, col: 25 }];
const REAL_CONTAINERS = 3;
const MAX_ALARMS = 2;

const GROUPS = {
  G0: { label: N_('G0 // WAREHOUSE PATROL DEPLOYED'), assignment: 'yard_patrol', units: ['STANDARD', 'SCOUT', 'ENGINEER', 'STANDARD', 'HOWITZER'] },
  G1: { label: N_('G1 // CARGO MISSING — HUNTERS INBOUND'), assignment: 'tow_hunt', units: ['SCOUT', 'HOVER', 'STANDARD', 'ARMOR'] },
  G2: { label: N_('G2 // BRIDGE BLOCKADE INBOUND'), assignment: 'bridge_intercept', units: ['ARMOR', 'STANDARD', 'JAMMER', 'STRIKER'] },
  G3: { label: N_('G3 // QUAYSIDE STRIKE GROUP INBOUND'), assignment: 'bridge_intercept', units: ['ARMOR', 'STRIKER', 'HOVER'] },
};
const ALARM = { label: N_('ALARM // BOOBY TRAP TRIPPED — RESPONSE TEAM INBOUND'), assignment: 'alarm_search', units: ['SCOUT', 'HOVER'] };

const TEXT = {
  hookedHunters: N_('CONTAINER {code} HOOKED — REAL CARGO! TOW IT TO THE BARGE · HUNTERS ALERTED'),
  hooked: N_('CONTAINER {code} HOOKED — TOW IT TO THE BARGE'),
  trapAlarm: N_('BOOBY TRAP! CONTAINER {code} WAS A DECOY · ALARM RAISED'),
  trap: N_('BOOBY TRAP! CONTAINER {code} WAS A DECOY'),
  delivered: N_('CARGO {code} LOADED ON THE BARGE (+${amount}) — {done}/{total}'),
  manifestReveal: N_('MANIFEST RECOVERED (+${amount}) — CONTAINER {code} IS REAL CARGO'),
  manifest: N_('MANIFEST RECOVERED (+${amount})'),
  victory: N_('ALL CARGO ON THE BARGE — CONTRACT COMPLETE!'),
};

export default defineScenario({
  setup(ctx) {
    runFactories(ctx);
    ctx.world.require([...CONTAINERS, ...INTERCEPTS], 'passable');
    const state = ctx.state;
    Object.assign(state, { alarms: 0, harborMaster: null });

    ctx.groups.setup({ intercepts: INTERCEPTS });
    for (const [id, group] of Object.entries(GROUPS)) ctx.groups.define(id, group);
    // Budget each possible alarm team up front so difficulty scales both teams.
    for (let i = 0; i < MAX_ALARMS; i++) ctx.groups.define('ALARM' + i, ALARM);
    const groupUnits = Object.values(GROUPS).reduce((sum, group) => sum + group.units.length, 0);
    ctx.hud.hostiles({ total: groupUnits + MAX_ALARMS * ALARM.units.length });
    ctx.pad.set(PAD);
    ctx.cargo.start({ containers: CONTAINERS, decoys: { real: REAL_CONTAINERS } });
    ctx.groups.queue('G0');

    ctx.events.on('enemy:spawned', ({ enemy, group }) => {
      if (group === 'G0' && enemy.type === 'ENGINEER' && !state.harborMaster) {
        state.harborMaster = enemy;
        enemy.mark('harbor-master');
      }
    });
    ctx.events.on('enemy:killed', ({ enemy }) => {
      if (enemy !== state.harborMaster) return;
      const code = ctx.cargo.revealReal();
      const amount = ctx.objectives.complete('manifest', 'harbor-master');
      ctx.audio.play('power-up');
      ctx.fx.sparks({ x: enemy.x, y: 1.2, z: enemy.z }, 0xfbbf24, 16);
      if (code) ctx.hud.banner(TEXT.manifestReveal, 3.6, { amount, code });
      else ctx.hud.banner(TEXT.manifest, 3.6, { amount });
    });

    ctx.events.on('cargo:hooked', ({ code, id }) => {
      const hunters = ctx.groups.queue('G1', { near: cargoPoint(ctx, id) });
      ctx.hud.banner(hunters ? TEXT.hookedHunters : TEXT.hooked, 3.4, { code });
    });
    ctx.events.on('cargo:trap', ({ id, code }) => {
      ctx.audio.play('alarm');
      const alarm = state.alarms < MAX_ALARMS;
      if (alarm) {
        ctx.groups.queue('ALARM' + state.alarms++, { near: cargoPoint(ctx, id) });
      }
      ctx.hud.banner(alarm ? TEXT.trapAlarm : TEXT.trap, 3.4, { code });
    });
    ctx.events.on('cargo:delivered', ({ id, code, x, z, delivered }) => {
      const amount = ctx.objectives.complete('cargo', id);
      if (delivered >= REAL_CONTAINERS) {
        ctx.audio.play('extract');
        ctx.finish({ outcome: 'victory', banner: TEXT.victory });
        return;
      }
      ctx.hud.banner(TEXT.delivered, 3.6, { code, amount, done: delivered, total: REAL_CONTAINERS });
      ctx.groups.queue(delivered === 1 ? 'G2' : 'G3', { near: { x, z } });
    });
  },
});

/** Current position of a container, for groups sent to it. */
function cargoPoint(ctx, id) {
  let point = null;
  ctx.cargo.each((c) => {
    if (c.id === id) point = { x: c.x, z: c.z };
  });
  return point;
}
