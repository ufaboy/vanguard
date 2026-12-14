/**
 * The Italian Job ("Vault"): the pilot scenario of the scenario system and the reference for
 * agents writing new ones (docs/scenario-system/plan.en.md, Phase 3). Everything goes through
 * the public Scenario API: no engine imports, no grid writes, simulation time only.
 *
 * Rules:
 * - The Mammoth patrols a ring around the bank, unarmed, until the player comes within 24 or
 *   hurts it. Then it fights, and its salvos or dual cannon (`BOSS_DUAL`) crack the vault door:
 *   3 hits, 2 per hit while enraged. Reaching the door also breaks it. Player fire never does.
 * - Losing the Mammoth before the breach fails the contract.
 * - Before the breach, enemies hold the outer boulevards until they come within 18 of the player.
 * - The breach reveals the gold (4 crates) and calls group G1; towing calls G2; each delivery
 *   calls the next group. Sharp turns while towing strain the cable.
 * - Extract on the pad with at least one crate. Medal 1 if crates were left behind; otherwise
 *   gold if the Mammoth lives and the bank is undamaged, else silver.
 * - Pay (manifest): 1500 per crate when delivered, 4000 on victory × the medal multiplier.
 *
 * The map keeps terrain, gates and the player spawn; everything below is scenario data.
 */
import { N_ } from '../../../i18n/index.js';
import { defineScenario } from '../../../scenario-api/index.js';
import { runFactories } from '../../shared/factories.js';
import { createRingPatrol } from '../../shared/patrol.js';

const NAME = N_('The Italian Job');
const BOSS = N_('Mammoth');

const BOSS_SPAWN = { row: 5, col: 30 };
const PATROL_RING = [{ row: 5, col: 7 }, { row: 19, col: 7 }, { row: 19, col: 31 }, { row: 5, col: 31 }];
const BOULEVARDS = [{ row: 6, col: 7 }, { row: 6, col: 31 }];
const DOOR_CELLS = [{ row: 16, col: 18 }, { row: 16, col: 19 }, { row: 16, col: 20 }];
const DOOR_CENTER = { row: 16, col: 19 };
const BANK = { rows: [9, 16], cols: [12, 26], kinds: ['CONCRETE', 'HOUSE_2'] };

const CONTAINERS = [{ row: 11, col: 17 }, { row: 11, col: 21 }, { row: 14, col: 17 }, { row: 14, col: 21 }];
const PAD = { rowMin: 32, rowMax: 34, colMin: 28, colMax: 31 };
const INTERCEPTS = [{ row: 18, col: 7 }, { row: 18, col: 31 }, { row: 24, col: 19 }];

const GROUPS = [
  ['SCOUT', 'STANDARD'],
  ['ARMOR', 'SCOUT', 'STANDARD'],
  ['HOVER', 'JAMMER'],
  ['STRIKER', 'HOWITZER', 'ARMOR'],
  ['HOVER', 'STRIKER'],
];

const ALERT_DISTANCE = 24;
const HOLD_DISTANCE = 18;
const DOOR_REACH = 2.9;
const DOOR_HITS = 3;
const TOW_TURN_SPEED = 2;
const TOW_TURN_LIMIT = Math.PI * 0.72;
const TOW_TURN_STRAIN = 0.16;

export default defineScenario({
  setup(ctx) {
    runFactories(ctx);
    ctx.world.require([BOSS_SPAWN, ...PATROL_RING, ...BOULEVARDS, ...INTERCEPTS], 'passable');
    ctx.world.require(DOOR_CELLS, 'solid');

    const state = ctx.state;
    Object.assign(state, { breached: false, alert: false, warning: 0, hits: 0, bankDamaged: false, turnStrain: 0, lastAngle: null });

    const boss = ctx.enemies.spawn('BOSS_MAMMOTH', BOSS_SPAWN, { boss: true });
    boss.setArmed(false);
    const patrol = createRingPatrol(ctx, boss, PATROL_RING);
    const player = ctx.player.pose();
    const doorPoint = ctx.world.point(DOOR_CENTER);

    // Tag the door first: a cell belongs to one zone, and door hits must not mark the bank.
    const door = ctx.zones.tag('door', { cells: DOOR_CELLS }, { indestructible: true });
    ctx.zones.tag('bank', BANK);

    ctx.groups.setup({ intercepts: INTERCEPTS });
    GROUPS.forEach((units, i) => ctx.groups.define('G' + i, { units, label: NAME }));
    ctx.hud.hostiles({ total: GROUPS.flat().length + 1 }); // the groups and the Mammoth
    ctx.pad.set(PAD);
    ctx.cargo.start({ containers: CONTAINERS, hidden: true, extractAfter: 1 });
    ctx.groups.queue('G0');

    const breach = () => {
      state.breached = true;
      door.destroy();
      boss.setArmed(true);
      ctx.cargo.reveal();
      ctx.hud.banner('{vault} ✓ · {cargo} ×{n}', 3, { vault: N_('Vault'), cargo: N_('CARGO'), n: CONTAINERS.length });
      ctx.enemies.each((enemy) => enemy.setGoal(null));
      ctx.groups.queue('G1');
      ctx.audio.play('alarm');
    };

    const hitDoor = ({ fromPlayer, weaponId, salvo }) => {
      ctx.audio.play('object-hit', doorPoint);
      if (state.breached) return;
      if (fromPlayer || (weaponId !== 'BOSS_DUAL' && !salvo)) {
        if (fromPlayer) ctx.hud.banner('{name} · {boss}', 2, { name: NAME, boss: BOSS });
        return;
      }
      state.hits += boss.enraged ? 2 : 1;
      if (state.hits >= DOOR_HITS) breach();
      else door.showDamage(state.hits / DOOR_HITS);
    };

    ctx.events.on('zone:hit', (hit) => {
      if (hit.zone === 'door') hitDoor(hit);
    });
    ctx.events.on('zone:damaged', ({ zone }) => {
      if (zone === 'bank') state.bankDamaged = true;
    });

    // Before the breach the guards hold the outer boulevards and never path to the sealed gold.
    ctx.events.on('enemy:spawned', ({ enemy }) => {
      if (!state.breached) enemy.setGoal(BOULEVARDS[enemy.x < -10 ? 0 : 1]);
    });

    ctx.events.on('cargo:hooked', () => ctx.groups.queue('G2'));
    ctx.events.on('cargo:delivered', ({ id, x, z, delivered, total }) => {
      const amount = ctx.objectives.complete('cargo', id);
      ctx.hud.banner('{name} · {done}/{total}  +${amount}', 2, { name: NAME, done: delivered, total, amount });
      const next = delivered + 2;
      if (next < GROUPS.length) ctx.groups.queue('G' + next, { near: { x, z } });
    });
    ctx.events.on('cargo:extract', ({ delivered, total }) => {
      const gold = boss.alive && !state.bankDamaged;
      ctx.audio.play('extract');
      ctx.finish({ outcome: 'victory', banner: NAME, medal: delivered < total ? 1 : gold ? 3 : 2 });
    });

    ctx.onUpdate(() => {
      const alive = boss.alive;
      const marks = [];
      if (alive) marks.push({ x: boss.x, z: boss.z, label: 'M', danger: true });

      if (!state.breached) {
        if (!alive) {
          ctx.finish({ outcome: 'defeat', reason: N_('Mammoth lost') });
          return;
        }
        ctx.enemies.each((enemy) => {
          if (!enemy.boss && Math.hypot(enemy.x - player.x, enemy.z - player.z) < HOLD_DISTANCE) enemy.setGoal(null);
        });
        marks.push({ x: doorPoint.x, z: doorPoint.z, label: '◆' });
        if (Math.hypot(player.x - boss.x, player.z - boss.z) < ALERT_DISTANCE || boss.hp < boss.maxHp) state.alert = true;
        if (state.alert) {
          boss.setArmed(true);
          patrol.stop();
          const warning = boss.hp <= boss.maxHp / 4 ? 2 : boss.hp <= boss.maxHp / 2 ? 1 : 0;
          if (warning > state.warning) {
            state.warning = warning;
            ctx.hud.banner('⚠ {boss} {pct}%', 3, { boss: BOSS, pct: Math.ceil((100 * boss.hp) / boss.maxHp) });
          }
        } else {
          patrol.step();
        }
        if (Math.hypot(boss.x - doorPoint.x, boss.z - doorPoint.z) < DOOR_REACH) {
          // The Mammoth rams the door: one more hit always opens it.
          state.hits = DOOR_HITS - 1;
          hitDoor({ fromPlayer: false, weaponId: 'BOSS_DUAL', salvo: false });
        }
      }

      const cargo = ctx.cargo.status();
      if (cargo.towing) {
        ctx.groups.queue('G2');
        const delta = player.hullAngle - (state.lastAngle ?? player.hullAngle);
        state.lastAngle = player.hullAngle;
        if (Math.abs(player.forwardSpeed) > TOW_TURN_SPEED) {
          state.turnStrain += Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta)));
          if (state.turnStrain > TOW_TURN_LIMIT) {
            ctx.cargo.strain(player.maxHp * TOW_TURN_STRAIN);
            state.turnStrain = 0;
          }
        } else state.turnStrain = 0;
      } else {
        state.lastAngle = null;
        state.turnStrain = 0;
      }

      ctx.groups.setLiveCap(cargo.delivered >= 2 ? 7 : cargo.towing || cargo.delivered ? 6 : state.breached ? 5 : 4);
      ctx.hud.telemetry({
        lines: [
          [N_('Vault'), Math.min(DOOR_HITS, state.hits) + '/' + DOOR_HITS],
          [BOSS, alive ? Math.ceil((100 * boss.hp) / boss.maxHp) + '%' : '✕'],
          [N_('Bank'), state.bankDamaged ? '✕' : '✓'],
        ],
        marks,
      });
    });
  },
});
