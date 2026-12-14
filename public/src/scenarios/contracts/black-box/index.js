/**
 * Black Box: find the crashed recorder by its pulses before the enemy carrier loads it.
 *
 * Rules:
 * - The pod lies at one of four sites, picked per attempt, under a debris fan. It pulses every
 *   7 s (every 2 s while the carrier loads it); a jammer near the player makes the bearing wobble.
 * - The carrier (an armour tank) searches the sites in turn. It heads for the pod once a scout
 *   found it or after 75 s, and from 90 s loads it on arrival (5 s), then drives for the exit.
 *   Reaching the exit fails the contract; destroying the carrier drops the pod where it stands.
 * - Group G1 joins at 35 s; the intercept or securing the pod calls G2.
 * - Recover the pod [F] and return to the landing zone. Medal 1 if the carrier loaded it;
 *   otherwise gold within 240 s with 75 % hull or no jammer left, else silver.
 * - Pay (manifest): 4000 on victory.
 *
 * The map keeps terrain, gates and the player spawn; everything below is scenario data.
 */
import { N_ } from '../../../i18n/index.js';
import { defineScenario } from '../../../scenario-api/index.js';
import { runFactories } from '../../shared/factories.js';

const NAME = N_('Black Box');
const PAD = { rowMin: 34, rowMax: 36, colMin: 5, colMax: 8 };
const INTERCEPTS = [{ row: 15, col: 8 }, { row: 25, col: 27 }, { row: 34, col: 18 }];
const SITES = [{ row: 10, col: 9 }, { row: 9, col: 28 }, { row: 23, col: 7 }, { row: 23, col: 30 }];
const WAVES = [
  ['SCOUT', 'JAMMER', 'STEALTH'],
  ['SCOUT', 'JAMMER'],
  ['HOVER', 'SCOUT', 'HOVER'],
];
const CARRIER_SPAWN = { row: 3, col: 19 };
const LANDING_ZONE = { row: 35, col: 6 };

const G1_AFTER_SEC = 35;
const HUNT_AFTER_SEC = 75;
const LOAD_AFTER_SEC = 90;
const LOAD_SEC = 5;
const GOLD_WITHIN_SEC = 240;
const REACH = 3.4;

const distance = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);

export default defineScenario({
  setup(ctx) {
    runFactories(ctx);
    ctx.world.require([...INTERCEPTS, ...SITES, CARRIER_SPAWN, LANDING_ZONE], 'passable');
    const state = ctx.state;
    const player = ctx.player.pose();

    const site = SITES[Math.floor(ctx.random() * SITES.length)];
    const sitePoint = { ...site, ...ctx.world.point(site) };
    const exitCell = { row: 0, col: site.col < 20 ? 33 : 5 };
    const exit = { ...exitCell, ...ctx.world.point(exitCell) };
    Object.assign(state, {
      box: sitePoint, searchIndex: 0, secured: false, loading: false, intercept: false, reported: false,
      nextSmoke: 0, nextPulse: 0, pulseEnd: 0,
    });

    ctx.groups.setup({ intercepts: INTERCEPTS });
    WAVES.forEach((units, i) => ctx.groups.define('G' + i, { units, label: NAME }));
    ctx.hud.hostiles({ total: WAVES.flat().length + 1 }); // the waves and the carrier
    ctx.pad.set(PAD);
    ctx.groups.queue('G0');

    const carrier = ctx.enemies.spawn('ARMOR', CARRIER_SPAWN);
    carrier.mark('carrier');
    carrier.leaveTracks(true);
    state.carrierGoal = SITES[0];
    carrier.setGoal(SITES[0]);

    // The crash: a debris fan through the tree line, the pod, falling snow.
    for (let i = 0; i < 18; i++) ctx.world.clear({ row: site.row + Math.floor(i / 2), col: site.col + Math.floor(i / 4) });
    ctx.fx.wreck(site);
    ctx.fx.weather('snow');
    const pod = ctx.markers.add('pod', sitePoint);

    const scoutGoal = () => (state.secured ? LANDING_ZONE : state.loading ? exitCell : site);
    ctx.events.on('enemy:spawned', ({ enemy }) => {
      if (enemy.type === 'SCOUT' && !state.secured) enemy.leaveTracks(true);
      if (enemy.type === 'SCOUT' || enemy.type === 'HOVER') enemy.setGoal(scoutGoal());
    });

    ctx.events.on('player:interact', () => {
      if (state.secured || state.loading || distance(state.box, player) > REACH) return;
      state.secured = true;
      state.loading = false;
      ctx.hud.banner(N_('Return to LZ'), 3);
      ctx.groups.queue('G2');
      ctx.enemies.each((enemy) => {
        enemy.setGoal(LANDING_ZONE);
        enemy.leaveTracks(false);
      });
      ctx.audio.play('cargo-load');
    });

    ctx.onUpdate(() => {
      const now = ctx.time.now();
      const marks = [];
      if (now > G1_AFTER_SEC) ctx.groups.queue('G1');
      if (now >= state.nextSmoke) {
        ctx.fx.smoke(sitePoint);
        ctx.fx.sparks(sitePoint, 0xff8731, 3);
        state.nextSmoke = now + 0.32;
      }

      if (state.secured) {
        pod.show(false);
        ctx.hud.telemetry({ lines: [[N_('Return to LZ'), Math.ceil(now) + 's']] });
        if (ctx.pad.playerOn()) {
          let jammers = false;
          ctx.enemies.each((enemy) => {
            if (enemy.jammer) jammers = true;
          });
          const gold = now < GOLD_WITHIN_SEC && (player.hp >= player.maxHp * 0.75 || !jammers);
          ctx.audio.play('extract');
          ctx.finish({ outcome: 'victory', banner: NAME, medal: state.intercept ? 1 : gold ? 3 : 2 });
        }
        return;
      }

      ctx.enemies.each((enemy) => {
        if (!state.loading && enemy.type === 'SCOUT' && distance(enemy, state.box) < 4) {
          state.reported = true;
          enemy.setGoal(null);
        }
      });
      if (!carrier.alive && state.loading) {
        state.box = ctx.world.nearest(carrier, 'dry') ?? { x: carrier.x, z: carrier.z };
        state.loading = false;
      }
      if (carrier.alive) {
        if (state.loading) {
          state.box = { x: carrier.x, z: carrier.z };
          if (now >= state.loading) carrier.setGoal(exitCell);
          if (distance(carrier, exit) < 2.6) {
            ctx.finish({ outcome: 'defeat', reason: N_('Carrier escaped') });
            return;
          }
          marks.push({ x: exit.x, z: exit.z, label: '×', danger: true });
        } else if (now >= LOAD_AFTER_SEC && distance(carrier, state.box) < 3) {
          state.loading = now + LOAD_SEC;
          state.intercept = true;
          ctx.hud.banner('{intercept} · {name}', 4, { intercept: N_('Intercept'), name: NAME });
          carrier.setGoal(site);
          ctx.enemies.each((enemy) => {
            if (enemy.type === 'SCOUT') enemy.setGoal(exitCell);
          });
          ctx.groups.queue('G2');
          ctx.audio.play('alarm');
        } else if (state.reported || now > HUNT_AFTER_SEC) {
          carrier.setGoal(site);
        } else if (distance(carrier, ctx.world.point(state.carrierGoal)) < 3) {
          state.carrierGoal = SITES[++state.searchIndex % SITES.length];
          carrier.setGoal(state.carrierGoal);
        }
      }

      pod.moveTo(state.box, state.loading ? 1.7 : 0);
      const jammed = player.jammed;
      if (now >= state.nextPulse) {
        state.nextPulse = now + (state.loading ? 2 : 7);
        state.pulseEnd = now + 1.8;
        ctx.audio.play('jammer-pulse', state.box);
      }
      const bearing = now < state.pulseEnd
        ? Math.atan2(state.box.z - player.z, state.box.x - player.x) + (jammed ? 0.65 * Math.sin(now * 16) : 0)
        : null;
      ctx.hud.telemetry({
        lines: [[state.loading ? N_('Intercept') : N_('Beacon'), (jammed ? '⚡ ' : '') + Math.ceil(state.nextPulse - now) + 's']],
        marks,
        bearing,
        action: !state.loading && distance(state.box, player) <= REACH ? N_('Recover') : null,
      });
    });
  },
});
