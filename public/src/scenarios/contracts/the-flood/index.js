/**
 * The Flood: tow assets to the dike while the water rises.
 *
 * Rules:
 * - The water rises every 30 s, 5 stages, from the northern fields toward the southern dike.
 *   Each field section floods at its surge time (shallow), then turns deep 10 s later. Bridges,
 *   raised lanes and the pump approaches stay dry. The Hydra joins at stage 5.
 * - Pumps P1 (west) and P2 (east) start after 2 s at them and keep their side dry for 45 s.
 *   Sluices S-A and S-B divert the water from one side for 45 s and flip side on each use.
 * - Sappers and hovers go for the pumps and break them after 3 s there.
 * - A container on deep water loses its seal in 20 s (not while towed). Losing three fails.
 * - The player on deep water without a water-crossing chassis is pushed to dry ground and
 *   takes 3 damage.
 * - Extract on the pad with at least 3 assets. Medal 1 if assets were left; otherwise gold
 *   if the Hydra is dead and no control is broken, else silver.
 * - Pay (manifest): 1500 per asset when delivered, 4000 on victory.
 *
 * The map keeps terrain, gates and the player spawn; everything below is scenario data.
 */
import { N_ } from '../../../i18n/index.js';
import { defineScenario } from '../../../scenario-api/index.js';
import { runFactories } from '../../shared/factories.js';
import { createSabotage } from '../../shared/sabotage.js';

const NAME = N_('The Flood');
const HYDRA = N_('Hydra MLRS-9 Artillery Boss');
const MAP_SIZE = 40;

const CONTAINERS = [{ row: 5, col: 7 }, { row: 14, col: 7 }, { row: 20, col: 29 }, { row: 28, col: 9 }, { row: 28, col: 30 }];
const PAD = { rowMin: 34, rowMax: 36, colMin: 3, colMax: 6 };
const INTERCEPTS = [{ row: 19, col: 4 }, { row: 24, col: 20 }, { row: 20, col: 35 }];
const CONTROLS = [
  { cell: { row: 18, col: 11 }, label: 'P1' },
  { cell: { row: 20, col: 34 }, label: 'P2' },
  { cell: { row: 32, col: 15 }, label: 'S-A' },
  { cell: { row: 12, col: 24 }, label: 'S-B' },
];
const WAVES = [
  ['STANDARD', 'SCOUT', 'SAPPER'],
  ['SAPPER', 'STANDARD'],
  ['HOVER', 'HOVER'],
  ['HOVER', 'SAPPER'],
  ['HOVER', 'HOVER'],
];
const HYDRA_SPAWN = { row: 9, col: 36 };

const STAGE_SEC = 30;
const DEEP_AFTER_SEC = 10;
const RUN_SEC = 45;
const PUMP_START_SEC = 2;
const SEAL_SEC = 20;
const MAX_LOST = 2;
const EXTRACT_AFTER = 3;
const REACH = 3.4;

/** Field cells that flood: everything but the dike, raised lanes, bridges and pump approaches. */
function floodSections(ctx) {
  const sections = [];
  for (let r = 0; r < MAP_SIZE; r++) {
    for (let c = 0; c < MAP_SIZE; c++) {
      const pumpAccess = (r === 18 && c >= 4 && c <= 11) || (r === 20 && c === 34);
      if (r >= 32 || r === 12 || r === 13 || r === 23 || r === 24 || [4, 19, 20, 35].includes(c) || pumpAccess) continue;
      const surface = ctx.world.surface({ row: r, col: c });
      if (surface === 'bridge' || surface === 'deep_water') continue;
      const east = c >= 20;
      const surge = r <= 11 ? 1 : r >= 25 ? 4 : east ? 3 : 2;
      sections.push({ cell: { row: r, col: c }, surge, east, tier: [0, 0, 1, 1, 2][surge], since: null, wet: false });
    }
  }
  return sections;
}

export default defineScenario({
  setup(ctx) {
    runFactories(ctx);
    ctx.world.require([...CONTAINERS, ...INTERCEPTS, HYDRA_SPAWN], 'passable');
    const state = ctx.state;
    Object.assign(state, { stage: 0, tick: -1, boss: null, seals: new Map() });
    const player = ctx.player.pose();

    // World position → cell, from the API's cell centres.
    const origin = ctx.world.point({ row: 0, col: 0 });
    const tile = ctx.world.point({ row: 0, col: 1 }).x - origin.x;
    const clamp = (v) => Math.max(0, Math.min(MAP_SIZE - 1, v));
    const cellAt = (x, z) => ({ row: clamp(Math.floor((z - origin.z) / tile + 0.5)), col: clamp(Math.floor((x - origin.x) / tile + 0.5)) });
    const deepAt = (x, z) => ctx.world.surface(cellAt(x, z)) === 'deep_water';

    const sections = floodSections(ctx);
    const tiers = new Map(sections.map((s) => [s.cell.row * MAP_SIZE + s.cell.col, s.tier]));

    ctx.groups.setup({ intercepts: INTERCEPTS });
    WAVES.forEach((units, i) => ctx.groups.define('G' + i, { units, label: NAME }));
    ctx.hud.hostiles({ total: WAVES.flat().length + 1 }); // the waves and Hydra
    ctx.pad.set(PAD);
    ctx.cargo.start({ containers: CONTAINERS, extractAfter: EXTRACT_AFTER });
    ctx.groups.queue('G0');

    const controls = CONTROLS.map(({ cell, label }) => ({
      control: ctx.controls.add(cell, { label, model: 'beacon' }),
      label, active: false, broken: false, starting: null, until: 0, east: false, channel: 0,
    }));
    const [westPump, eastPump] = controls;
    const pumps = controls.slice(0, 2);
    const sluices = controls.slice(2);
    const near = (p) => Math.hypot(p.control.x - player.x, p.control.z - player.z) <= REACH;

    const sabotage = createSabotage();
    ctx.events.on('enemy:spawned', ({ enemy }) => {
      if (enemy.type === 'SAPPER' || enemy.type === 'HOVER') sabotage.send(enemy, enemy.x > 0 ? eastPump : westPump);
    });

    ctx.events.on('control:use', ({ control }) => {
      const p = controls.find((item) => item.control === control);
      const now = ctx.time.now();
      if (p.starting || p.broken) return;
      if (pumps.includes(p)) p.starting = now + PUMP_START_SEC;
      else {
        p.active = true;
        p.east = !p.east;
        p.until = now + RUN_SEC;
      }
      ctx.audio.play('cargo-load');
    });

    ctx.events.on('cargo:delivered', ({ id, delivered, total }) => {
      const amount = ctx.objectives.complete('cargo', id);
      ctx.hud.banner('{name} · {done}/{total}  +${amount}', 2, { name: NAME, done: delivered, total, amount });
    });
    ctx.events.on('cargo:extract', ({ delivered }) => {
      const gold = state.boss !== null && state.boss.hp <= 0 && !controls.some((p) => p.broken);
      ctx.audio.play('extract');
      ctx.finish({ outcome: 'victory', banner: NAME, medal: delivered < CONTAINERS.length ? 1 : gold ? 3 : 2 });
    });

    const refreshWater = (now) => {
      for (const section of sections) {
        const pump = controls[Number(section.east)];
        const sluice = controls[section.surge === 4 ? 2 : 3];
        const diverted = sluice.active && sluice.east === section.east;
        const rising = !pump.active && !diverted && now >= section.surge * STAGE_SEC - (sluice.active ? 15 : 0);
        if (rising) section.since ??= now;
        else section.since = null;
        if (rising) ctx.world.setSurface(section.cell, now - section.since >= DEEP_AFTER_SEC ? 'deep_water' : 'swamp');
        else if (section.wet) ctx.world.setSurface(section.cell, null);
        section.wet = rising;
      }
    };

    ctx.onUpdate((_, dt) => {
      const now = ctx.time.now();
      const stage = Math.min(5, Math.floor(now / STAGE_SEC));
      const wave = Math.floor(now / STAGE_SEC);
      if (wave >= 1 && wave < WAVES.length) ctx.groups.queue('G' + wave);

      sabotage.step(dt, controls, {
        abandon: (p) => p.broken,
        done: (p) => {
          p.broken = true;
          ctx.audio.play('alarm');
        },
      });
      for (const sluice of sluices) if (sluice.until <= now) sluice.active = false;
      for (const pump of pumps) {
        if (pump.starting && (!near(pump) || pump.broken)) pump.starting = null;
        if (pump.starting && now >= pump.starting) {
          pump.until = now + RUN_SEC;
          pump.starting = null;
          ctx.audio.play('power-up');
        }
        pump.active = !pump.broken && pump.until > now;
      }
      if (stage !== state.stage) {
        if (stage) ctx.audio.play('alarm');
        state.stage = stage;
        if (stage === 5) {
          state.boss = ctx.enemies.spawn('BOSS_HYDRA', HYDRA_SPAWN, { boss: true });
          ctx.hud.banner('⚠ {boss}', 4, { boss: HYDRA });
        }
      }
      if (state.tick !== Math.floor(now * 4)) {
        state.tick = Math.floor(now * 4);
        refreshWater(now);
      }

      if (!player.canCrossWater && deepAt(player.x, player.z)) {
        const dry = ctx.world.nearest(player, 'dry');
        if (dry) ctx.player.moveTo(dry);
        ctx.player.damage(3);
        if (player.hp <= 0) return;
      }

      const lines = [[N_('Flood'), stage + '/5' + (stage < 5 ? ' · ' + Math.ceil(STAGE_SEC - (now % STAGE_SEC)) + 's' : '')]];
      for (const [i, p] of controls.entries()) {
        lines.push(p.label + '  ' + (p.broken ? '✕' : p.channel ? '⚠' :
          p.starting ? '⟳ ' + (p.starting - now).toFixed(1) + 's' : !p.active ? '–' : i < 2 ? Math.ceil(p.until - now) + 's' : p.east ? '→' : '←'));
      }

      let lost = 0;
      const doomed = [];
      ctx.cargo.each((c) => {
        if (c.status === 'delivered') return;
        const cell = cellAt(c.x, c.z);
        const deep = ctx.world.surface(cell) === 'deep_water';
        if (c.status !== 'destroyed') {
          const seal = deep && c.status !== 'towed' ? (state.seals.get(c.id) ?? SEAL_SEC) - dt : SEAL_SEC;
          state.seals.set(c.id, seal);
          if (seal <= 0) doomed.push(c.id);
          else {
            const shallow = ctx.world.surface(cell) === 'swamp';
            lines.push(c.code + ' · T' + (tiers.get(cell.row * MAP_SIZE + cell.col) ?? 3) +
              (seal < SEAL_SEC ? ' ⚠ ' + Math.ceil(seal) + 's' : shallow ? ' ⚠' : ''));
            return;
          }
        }
        lost++;
      });
      for (const id of doomed) ctx.cargo.destroy(id);

      let action = null;
      for (const p of controls) {
        p.control.setLook({ state: p.broken || p.channel > 0 ? 'danger' : p.active ? 'active' : 'idle' });
        if (near(p) && !p.starting && !p.broken) action = p.label;
      }
      ctx.hud.telemetry({ lines, action, cargoRows: false });
      if (lost > MAX_LOST) ctx.finish({ outcome: 'defeat', reason: N_('Cargo lost') });
    });
  },
});
