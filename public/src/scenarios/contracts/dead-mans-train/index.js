/**
 * Dead Man's Train: escort a brakeless armoured train around the loop until its brakes are
 * repaired, setting three switches on the way.
 *
 * Rules:
 * - Each switch locks as the train reaches its junction and takes the branch if set then.
 *   SW-1 (tunnel): repair runs 35 % faster inside and enemies cannot reach the train; 45 s
 *   cooldown. SW-2 (depot): the yard slows the train (× 0.68) and heals the locomotive by 20 %
 *   of its hull; 35 s cooldown. SW-3 (spur): leads into the station buffers; the train crashes
 *   4 s later and the contract fails.
 * - Brake repair needs 230 points: one per second, paused 2 s after the locomotive loses more
 *   than 4 % of its hull at once.
 * - Scouts go for SW-3, engineers for SW-2 (SW-3 after 160 s). After 3 s at a switch they flip
 *   it on; at the depot they jam it (25 s cooldown).
 * - A new group joins every 36 s. Losing the locomotive fails the contract.
 * - Medal: gold with 85 % hull, no sabotage and the depot unused; silver with 50 % hull and no
 *   depot jam; otherwise bronze.
 * - Pay (manifest): 4000 on victory.
 *
 * The map keeps terrain, rails, gates, the train and the player spawn; everything below is
 * scenario data.
 */
import { N_ } from '../../../i18n/index.js';
import { defineScenario } from '../../../scenario-api/index.js';
import { runFactories } from '../../shared/factories.js';
import { createSabotage } from '../../shared/sabotage.js';

const NAME = N_('Dead Man’s Train');
const TRAIN_NAME = 'Eisenbahn-04';

const ROUTES = [
  [[32, 8], [32, 4], [9, 4]],
  [[9, 4], [7, 4], [7, 30]],
  [[7, 30], [7, 32], [32, 32], [32, 23]],
  [[32, 23], [32, 8]],
];
const BRANCHES = [
  [[9, 4], [1, 4], [1, 24], [7, 24], [7, 30]],
  [[7, 30], [7, 38], [24, 38], [24, 32], [32, 32], [32, 23]],
  [[32, 23], [32, 21], [39, 21]],
];
const INTERCEPTS = [{ row: 11, col: 8 }, { row: 29, col: 24 }, { row: 18, col: 29 }];
const SWITCHES = [{ row: 9, col: 6 }, { row: 9, col: 30 }, { row: 30, col: 21 }];
const WAVES = [
  ['SCOUT', 'ENGINEER', 'STANDARD'],
  ['HOWITZER', 'SCOUT'],
  ['HOWITZER', 'HOVER', 'SAPPER'],
  ['SCOUT', 'ENGINEER', 'HOWITZER'],
  ['STRIKER', 'SCOUT', 'ARMOR'],
  ['ENGINEER', 'SCOUT'],
];

const WAVE_SEC = 36;
const REPAIR_NEEDED = 230;
const TUNNEL_REPAIR = 1.35;
const TUNNEL_COOLDOWN_SEC = 45;
const DEPOT_HEAL = 0.2;
const DEPOT_COOLDOWN_SEC = 35;
const DEPOT_SPEED = 0.68;
const DEPOT_SERVICE_DIST = 26;
const JAM_COOLDOWN_SEC = 25;
const CRASH_SEC = 4;
const STALL_SEC = 2;
const STALL_HIT = 0.04;
const ENGINEER_SPUR_AFTER_SEC = 160;
const REACH = 3.4;
const ICONS = ['◉', '✚', '⛔'];
const HEADINGS = { on: [2, 1, 0], off: [1, 2, -1] };

export default defineScenario({
  setup(ctx) {
    runFactories(ctx);
    ctx.world.require(INTERCEPTS, 'passable');
    const state = ctx.state;
    Object.assign(state, {
      repair: 0, crash: 0, lastHp: null, stalledUntil: 0, sabotage: false, usedDepot: false, depotFailure: false,
    });
    const player = ctx.player.pose();
    const tile = ctx.world.point({ row: 0, col: 1 }).x - ctx.world.point({ row: 0, col: 0 }).x;

    ctx.rail.track({ routes: ROUTES, branches: BRANCHES });
    const train = ctx.rail.train();
    const baseSpeed = train.speed;

    ctx.groups.setup({ intercepts: INTERCEPTS });
    WAVES.forEach((units, i) => ctx.groups.define('G' + i, { units, label: NAME }));
    ctx.hud.hostiles({ total: WAVES.flat().length });
    ctx.groups.queue('G0');

    const switches = SWITCHES.map((cell, i) => ({
      control: ctx.controls.add(cell, { label: 'SW-' + (i + 1), model: 'switch' }),
      label: 'SW-' + (i + 1), active: false, locked: false, committed: false, choice: false, cooldown: 0, channel: 0, serviced: false,
    }));
    const [tunnel, depot, spur] = switches;
    const near = (p) => Math.hypot(p.control.x - player.x, p.control.z - player.z) <= REACH;

    const sabotage = createSabotage();
    ctx.events.on('enemy:spawned', ({ enemy }) => {
      if (enemy.type === 'SCOUT') sabotage.send(enemy, spur);
      if (enemy.type === 'ENGINEER') sabotage.send(enemy, ctx.time.now() >= ENGINEER_SPUR_AFTER_SEC ? spur : depot);
    });

    ctx.events.on('control:use', ({ control }) => {
      const p = switches.find((item) => item.control === control);
      if (p.locked || p.cooldown > ctx.time.now()) return;
      p.active = !p.active;
      ctx.audio.play('cargo-load');
    });

    ctx.onUpdate((_, dt) => {
      const now = ctx.time.now();
      const wave = Math.floor(now / WAVE_SEC);
      if (wave >= 1 && wave < WAVES.length) ctx.groups.queue('G' + wave);
      const marks = [{ x: train.x, z: train.z, label: '◆' }];
      if (!train.alive) {
        ctx.finish({ outcome: 'defeat', reason: N_('Train lost') });
        return;
      }
      const hpNow = train.hp / train.maxHp;

      // Switches lock as the train reaches their junction; the setting then picks the leg.
      for (const p of switches) {
        const d = train.junctions[switches.indexOf(p)] - train.headDist;
        p.locked = d <= 4 && d >= -train.length - 4 * tile;
        if (!p.locked) p.committed = false;
        if (!p.locked || p.committed) continue;
        p.committed = true;
        p.choice = Boolean(p.active);
        train.setRoute(switches.map((s) => s.choice));
        if (p === tunnel && p.active) {
          tunnel.active = false;
          tunnel.cooldown = now + TUNNEL_COOLDOWN_SEC;
        }
        if (p === depot) depot.serviced = false;
        if (p === spur && p.active) {
          state.crash = CRASH_SEC;
          ctx.audio.play('train-horn', train);
        }
      }

      const [a, b, c] = train.junctions;
      const inYard = depot.choice && train.headDist >= b && train.headDist < c;
      if (inYard && !depot.serviced && train.headDist >= b + DEPOT_SERVICE_DIST) {
        depot.serviced = true;
        state.usedDepot = true;
        if (!(depot.cooldown > now)) {
          train.heal(train.maxHp * DEPOT_HEAL);
          depot.cooldown = now + DEPOT_COOLDOWN_SEC;
          ctx.audio.play('power-up');
        }
      }
      const hp = train.hp / train.maxHp;
      const inTunnel = tunnel.choice && train.headDist >= a && train.headDist < b;
      train.setSheltered(inTunnel);
      train.setSpeed(state.crash ? (train.trackLength - c + 4) / CRASH_SEC : inYard ? baseSpeed * DEPOT_SPEED : baseSpeed);
      if (state.crash) {
        ctx.fx.sparks({ x: train.x, y: 0.45, z: train.z }, 0xffc763, 2);
        state.crash -= dt;
        if (state.crash <= 0 || train.headDist >= train.trackLength - 0.25) {
          ctx.finish({ outcome: 'defeat', reason: N_('Train lost') });
          return;
        }
      }
      if (state.lastHp !== null && state.lastHp - hpNow > STALL_HIT) state.stalledUntil = now + STALL_SEC;
      state.lastHp = hp;
      if (!(state.stalledUntil > now) && !state.crash) state.repair += dt * (inTunnel ? TUNNEL_REPAIR : 1);

      sabotage.step(dt, switches, {
        abandon: (p) => p === spur && p.active,
        blocked: (p) => p.locked,
        done: (p) => {
          state.sabotage = true;
          if (p === depot) {
            state.depotFailure = true;
            p.active = false;
            p.cooldown = now + JAM_COOLDOWN_SEC;
          } else p.active = true;
          ctx.audio.play('alarm');
        },
      });

      const lines = [
        TRAIN_NAME + '  ' + Math.ceil(hp * 100) + '%',
        [N_('Brake repair'), Math.min(100, Math.floor(state.repair / (REPAIR_NEEDED / 100))) + '%'],
        ...switches.map((p, i) => p.label + '  ' + (p.channel ? '⚠ ' : '') + (p.locked ? '🔒 ' : '') +
          (p.active ? ICONS[i] : '↻') + (p.cooldown > now ? ' ' + Math.ceil(p.cooldown - now) + 's' : '')),
      ];
      if (inTunnel) lines.push('◉  +35%');
      if (spur.active && !state.crash) {
        const remaining = c - train.headDist - 4;
        const approach = remaining > 0 ? remaining : remaining + train.trackLength;
        lines.push('⚠ SW-3  ' + Math.ceil(approach / train.speed) + 's');
      }
      if (state.crash) lines.push('⚠ ' + state.crash.toFixed(1) + 's');

      let action = null;
      for (const [i, p] of switches.entries()) {
        const danger = p.channel > 0 || (p === spur && p.active);
        p.control.setLook({
          state: danger ? 'danger' : p.active ? 'active' : 'idle',
          heading: (p.active ? HEADINGS.on : HEADINGS.off)[i] * Math.PI / 2,
        });
        if (near(p) && !p.locked && !(p.cooldown > now)) action = p.label;
      }
      ctx.hud.telemetry({ lines, marks, action });

      if (state.repair >= REPAIR_NEEDED) {
        train.setSpeed(0);
        const medal = hp >= 0.85 && !state.sabotage && !state.usedDepot ? 3 : hp >= 0.5 && !state.depotFailure ? 2 : 1;
        ctx.audio.play('extract');
        ctx.finish({ outcome: 'victory', banner: NAME, medal, focus: { x: train.x, z: train.z } });
      }
    });
  },
});
