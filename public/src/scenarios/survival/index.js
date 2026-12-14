/**
 * Survival "Paris: Last Stand": endless armored waves against central Paris.
 *
 * Rules:
 * - The run ends only when the player tank is destroyed or the player ends it from the menu; the
 *   field garage in the centre is invulnerable (map mode) and rearms fully (manifest rules).
 * - A wave every 70 s from a rotating edge (north, east, south, west). A due wave waits while a
 *   boss is alive or more than 8 enemies are active. [N] calls the next wave early during the
 *   intermission, or after all regular units spawn and any required boss is defeated.
 * - Hand-made waves 1-13 and 15; from wave 14 a boss every 5 waves (Mammoth, Hydra, Cerberus,
 *   Supreme Dreadnought) with an escort that grows by 3 per full boss cycle; generated waves after
 *   wave 15 grow by one tank per wave. The wave service scales rosters, spawn interval and live
 *   cap by difficulty.
 * - Wave cleared: pays 400 + 75 per wave (+600 on a boss wave), plus 500 + 75 per wave while the
 *   wave timer still runs; one free supply drop (two after a boss wave); a boss wave also rebuilds
 *   the base perimeter in concrete. A wave starting before the last one was cleared pays the last
 *   one's base reward and counts it cleared.
 * - Helicopter raids at 6:00, then every 3:00, skipped while a boss is alive or its wave is
 *   unfinished, or when a boss wave starts within 10 s.
 * - Run credits stay in the run garage. Records (wave, waves cleared, kills, time, bosses) are
 *   written by progression from `ctx.stats` when the run ends.
 */
import { N_ } from '../../i18n/index.js';
import { defineScenario } from '../../scenario-api/index.js';
import { runFactories } from '../shared/factories.js';

const WAVE_SEC = 70;
const OVERLAP_MAX_ACTIVE = 8;
const LIVE_CAP = 30;
const FIRST_BOSS_WAVE = 14;
const BOSS_EVERY = 5;
const BOSS_ESCORT_STEP = 3;
const RAID_FIRST_SEC = 360;
const RAID_EVERY_SEC = 180;
const RAID_BOSS_GUARD_SEC = 10;
const PANEL_STEP_SEC = 0.1;
const EDGES = ['north', 'east', 'south', 'west'];

const PAY = { base: 400, perWave: 75, boss: 600, clearBase: 500, clearPerWave: 75 };
const DROPS = { wave: 1, bossWave: 2, repairKits: 1, smoke: 1 };

const BOSSES = [
  { type: 'BOSS_MAMMOTH', name: 'MAMMOTH MK-V', title: N_('Super-Heavy Siege Dreadnought'), wave: N_('SIEGE DREADNOUGHT ASSAULT'), escort: ['STANDARD', 'ENGINEER'] },
  { type: 'BOSS_HYDRA', name: 'HYDRA MLRS-X', title: N_('Amphibious Rocket-Artillery Cruiser'), wave: N_('AMPHIBIOUS ROCKET BARRAGE'), escort: ['HOVER', 'HOWITZER', 'ENGINEER'] },
  { type: 'BOSS_INFERNO', name: 'CERBERUS-T', title: N_('Thermobaric Siege Leviathan'), wave: N_('THERMOBARIC LEVIATHAN ASSAULT'), escort: ['FLAMETHROWER', 'KAMIKAZE', 'SAPPER'] },
  { type: 'BOSS_TITAN', name: 'SUPREME DREADNOUGHT', title: N_('Twin-Turret Supreme Dreadnought'), wave: N_('SUPREME DREADNOUGHT SPEARHEAD'), escort: ['ENGINEER', 'STEALTH'] },
];

/** Hand-made regular waves; later regular waves draw from `ESCALATION_POOL`. */
const PRESETS = {
  1: [N_('RECON PROBE'), ['SCOUT', 'STANDARD', 'SAPPER']],
  2: [N_('ARMORED BRIDGEHEAD'), ['STANDARD', 'ARMOR', 'ENGINEER', 'SAPPER']],
  3: [N_('AMPHIBIOUS RAIDERS'), ['HOVER', 'HOVER', 'STANDARD', 'FLAMETHROWER', 'SAPPER']],
  4: [N_('HEAVY BREACHERS'), ['ARMOR', 'STANDARD', 'KAMIKAZE', 'SAPPER', 'ENGINEER', 'HOWITZER']],
  5: [N_('SHOCK SPEARHEAD'), ['STRIKER', 'ARMOR', 'STANDARD', 'HOWITZER', 'ENGINEER', 'HOVER', 'SAPPER']],
  6: [N_('GRAND PINCER'), ['ARMOR', 'JAMMER', 'HOVER', 'FLAMETHROWER', 'STRIKER', 'KAMIKAZE', 'HOWITZER', 'ENGINEER']],
  7: [N_('ARMORED PUSH'), ['ARMOR', 'STEALTH', 'STRIKER', 'HOVER', 'ENGINEER', 'FLAMETHROWER', 'KAMIKAZE', 'SAPPER', 'HOWITZER']],
  8: [N_('IRON PHALANX'), ['ARMOR', 'STRIKER', 'HOVER', 'JAMMER', 'ENGINEER', 'FLAMETHROWER', 'HOWITZER', 'KAMIKAZE', 'SAPPER', 'STEALTH']],
  9: [N_('SHOCK SPEARHEAD'), ['ARMOR', 'STRIKER', 'JAMMER', 'HOVER', 'ENGINEER', 'HOWITZER', 'FLAMETHROWER', 'STANDARD', 'KAMIKAZE', 'SAPPER']],
  10: [N_('MISSILE BATTERY'), ['STRIKER', 'HOWITZER', 'ARMOR', 'JAMMER', 'ENGINEER', 'HOVER', 'STRIKER', 'FLAMETHROWER', 'KAMIKAZE', 'HOWITZER', 'SAPPER']],
  11: [N_('PHANTOM OVERWATCH'), ['STEALTH', 'STRIKER', 'ARMOR', 'JAMMER', 'HOVER', 'ENGINEER', 'STEALTH', 'FLAMETHROWER', 'HOWITZER', 'STRIKER', 'KAMIKAZE']],
  12: [N_('IRON PHALANX'), ['ARMOR', 'ENGINEER', 'STRIKER', 'JAMMER', 'HOWITZER', 'STEALTH', 'FLAMETHROWER', 'HOVER', 'ENGINEER', 'KAMIKAZE', 'STRIKER', 'SAPPER']],
  13: [N_('COMBINED ARMS BLITZ'), ['STRIKER', 'STEALTH', 'HOVER', 'FLAMETHROWER', 'JAMMER', 'ARMOR', 'HOWITZER', 'ENGINEER', 'KAMIKAZE', 'STEALTH', 'ARMOR', 'HOVER', 'SAPPER']],
  15: [N_('CITADEL VANGUARD'), ['ARMOR', 'STRIKER', 'STEALTH', 'JAMMER', 'ENGINEER', 'HOWITZER', 'FLAMETHROWER', 'HOVER', 'ARMOR', 'STRIKER', 'KAMIKAZE', 'ENGINEER', 'STEALTH', 'HOWITZER']],
};

const ESCALATION_POOL = ['ARMOR', 'STRIKER', 'STEALTH', 'HOVER', 'HOWITZER', 'FLAMETHROWER', 'JAMMER', 'ENGINEER', 'KAMIKAZE', 'SAPPER', 'STANDARD', 'SCOUT'];
const ESCALATION_TITLE = N_('COMBINED ARMS ESCALATION');

/** The base (difficulty-free) plan of a wave; the wave service scales it. */
function planWave(number) {
  const sinceFirstBoss = number - FIRST_BOSS_WAVE;
  const plan = {
    number,
    edge: EDGES[(number - 1) % EDGES.length],
    spawnInterval: Math.max(1.05, Number((2.25 - number * 0.065).toFixed(2))),
    boss: null,
    title: ESCALATION_TITLE,
    roster: [],
    reward: PAY.base + number * PAY.perWave,
  };
  if (sinceFirstBoss >= 0 && sinceFirstBoss % BOSS_EVERY === 0) {
    const slot = sinceFirstBoss / BOSS_EVERY;
    const boss = BOSSES[slot % BOSSES.length];
    const tier = Math.floor(slot / BOSSES.length);
    plan.boss = { type: boss.type, name: boss.name, title: boss.title };
    plan.title = boss.wave;
    plan.roster = [...boss.escort];
    for (let i = 0; i < tier * BOSS_ESCORT_STEP; i++) plan.roster.push(ESCALATION_POOL[(number + i * 3) % ESCALATION_POOL.length]);
    plan.reward += PAY.boss;
  } else if (PRESETS[number]) {
    [plan.title, plan.roster] = [PRESETS[number][0], [...PRESETS[number][1]]];
  } else {
    const count = 13 + Math.max(0, number - 15);
    for (let i = 0; i < count; i++) plan.roster.push(ESCALATION_POOL[(number * 5 + i * 7) % ESCALATION_POOL.length]);
  }
  return plan;
}

const TEXT = {
  bossWave: N_('⚠ BOSS WAVE {wave}: {bossName} & ESCORT INBOUND!'),
  wave: N_('WAVE {wave}: {title} ({totalHostiles} HOSTILES)'),
  clearedBonus: N_('WAVE {wave} CLEARED! +${reward} (+${clearBonus} CLEAR BONUS) · NEXT WAVE IN {waveTimer}s ([N] CALL NOW)'),
  cleared: N_('WAVE {wave} CLEARED! +${reward} CREDITS · NEXT WAVE IN {waveTimer}s ([N] CALL NOW)'),
};

const clearBonus = (number) => PAY.clearBase + number * PAY.clearPerWave;
const waveTypes = (plan) => [...plan.roster, ...(plan.boss ? [plan.boss.type] : [])];

export default defineScenario({
  setup(ctx) {
    runFactories(ctx);
    const state = ctx.state;
    Object.assign(state, {
      wave: 1,
      plan: planWave(1),
      next: planWave(2),
      hostiles: 0,
      wavesCleared: 0,
      cleared: false,
      phase: 'combat',
      timerEnd: WAVE_SEC,
      intermissionDuration: 15,
      requested: null,
      bossesDefeated: 0,
      bossPending: false,
      recordSecond: 0,
      nextRaid: RAID_FIRST_SEC,
      panelTick: -1,
    });

    const waveTimer = () => Math.max(0, state.timerEnd - ctx.time.now());

    // Kills and clears can happen after the panel refresh in the same simulation step.
    const reportStats = () => ctx.stats.set({
      wave: state.wave,
      wavesCleared: state.wavesCleared,
      timeSec: ctx.time.now(),
      bossesDefeated: state.bossesDefeated,
    });

    const request = (number) => {
      // The required boss is outside the regular spawn queue, even during its approach.
      if (state.requested || state.bossPending) return false;
      const plan = planWave(number);
      state.requested = plan;
      ctx.waves.start({ ...plan, liveCap: LIVE_CAP });
      return true;
    };

    ctx.events.on('wave:started', ({ number, hostiles }) => {
      const plan = state.requested;
      if (!plan || plan.number !== number) return;
      if (number > 1 && !state.cleared) {
        ctx.economy.grant(state.plan.reward);
        state.wavesCleared = Math.max(state.wavesCleared, number - 1);
      }
      Object.assign(state, {
        wave: number,
        plan,
        bossPending: Boolean(plan.boss),
        next: planWave(number + 1),
        hostiles,
        cleared: false,
        phase: 'combat',
        timerEnd: ctx.time.now() + WAVE_SEC,
        requested: null,
      });
      reportStats();
      // Wave 1 keeps the mission header the loader shows.
      if (number === 1) return;
      if (plan.boss) {
        ctx.audio.play('alarm');
        ctx.hud.banner(TEXT.bossWave, 4.2, { wave: number, bossName: plan.boss.name });
      } else {
        ctx.hud.banner(TEXT.wave, 3.4, { wave: number, title: plan.title, totalHostiles: state.hostiles });
      }
    });

    ctx.events.on('wave:cleared', ({ number }) => {
      if (number !== state.wave || state.cleared) return;
      const { plan } = state;
      const timeLeft = waveTimer();
      const bonus = timeLeft > 0 ? clearBonus(number) : 0;
      state.cleared = true;
      state.wavesCleared = Math.max(state.wavesCleared, number);
      reportStats();
      ctx.economy.grant(plan.reward + bonus);
      if (plan.boss) ctx.world.reinforceBase('concrete');
      for (let i = 0; i < (plan.boss ? DROPS.bossWave : DROPS.wave); i++) {
        ctx.air.drop({ repairKits: DROPS.repairKits, smoke: DROPS.smoke });
      }
      state.phase = 'intermission';
      state.intermissionDuration = Math.max(1, Math.max(0.5, timeLeft));
      // Load and warm the next wave's models while the field is quiet.
      ctx.waves.preload(waveTypes(state.next));
      ctx.audio.play('power-up');
      const params = { wave: number, reward: plan.reward, clearBonus: bonus, waveTimer: Math.ceil(timeLeft) };
      ctx.hud.banner(bonus > 0 ? TEXT.clearedBonus : TEXT.cleared, 4.5, params);
    });

    ctx.events.on('enemy:killed', ({ enemy }) => {
      if (!enemy.boss) return;
      state.bossPending = false;
      state.bossesDefeated++;
      reportStats();
    });

    ctx.input.enable('call-wave');
    ctx.events.on('input:call-wave', () => {
      if (state.phase !== 'intermission' && ctx.waves.status().toSpawn > 0) return;
      if (request(state.wave + 1)) ctx.audio.play('power-up');
    });

    const updatePanel = () => {
      const { plan, next } = state;
      const timer = waveTimer();
      ctx.hud.wavePanel({
        wave: state.wave,
        attackEdge: plan.edge,
        wavesCleared: state.wavesCleared,
        phase: state.phase,
        title: plan.title,
        isBossWave: Boolean(plan.boss),
        bossName: plan.boss?.name ?? null,
        waveTimer: timer,
        waveDuration: WAVE_SEC,
        nextWaveCountdown: timer,
        intermissionTimer: timer,
        intermissionDuration: state.intermissionDuration,
        waveClearBonus: clearBonus(state.wave),
        elapsedSec: Math.floor(ctx.time.now()),
        bossesDefeated: state.bossesDefeated,
        totalWaveHostiles: state.hostiles || 1,
        waveRewardCredits: plan.reward,
        nextWaveNumber: next.number,
        nextWaveEdge: next.edge,
        nextWaveTitle: next.title,
        nextWaveIsBoss: Boolean(next.boss),
        nextWaveBossName: next.boss?.name ?? null,
      });
    };

    ctx.onUpdate(() => {
      const now = ctx.time.now();
      const status = ctx.waves.status();

      if (now >= state.nextRaid) {
        state.nextRaid += RAID_EVERY_SEC;
        const bossWaveOpen = state.plan.boss && !state.cleared;
        const bossWaveSoon = state.next.boss && waveTimer() <= RAID_BOSS_GUARD_SEC;
        if (!status.bossAlive && !bossWaveOpen && !bossWaveSoon) ctx.air.raid();
      }

      if (!state.requested && waveTimer() <= 0 && !status.bossAlive && status.live <= OVERLAP_MAX_ACTIVE) {
        request(state.wave + 1);
      }

      // Record time at the precision used by progression.
      const second = Math.round(now);
      if (second !== state.recordSecond) {
        state.recordSecond = second;
        reportStats();
      }
      const tick = Math.floor(now / PANEL_STEP_SEC);
      if (tick !== state.panelTick) {
        state.panelTick = tick;
        updatePanel();
      }
    });

    request(1);
    updatePanel();
    reportStats();
  },
});
