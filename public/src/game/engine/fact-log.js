/**
 * TEMPORARY dev-only log of scenario facts for the scenario-system migration baselines
 * (docs/scenario-system/plan.en.md, section 11). Remove each mode's use once that mode migrates.
 *
 * Disabled by default with no per-step work; enable with `?factlog=1`. It only observes engine
 * state once per frame and never changes gameplay. Facts carry simulation time since the attempt
 * started (advanced only while playing, scaled by game speed).
 *
 * DevTools: `__factLog.attempts` (all attempts), `__factLog.dump()` (JSON), `__factLog.download()`.
 */

const CONTRACT_FLAGS = ['breached', 'loading', 'alert', 'secured', 'intercept', 'reported', 'stage', 'sabotage',
  'depotFailure', 'usedDepot', 'bankDamaged', 'completed', 'failure'];
const SURVIVAL_FLAGS = ['wave', 'phase', 'wavesCleared', 'bossesDefeated'];

function isEnabled() {
  if (typeof location === 'undefined') return false;
  const raw = new URLSearchParams(location.search).get('factlog');
  return raw === '1' || raw === 'true';
}

function roundTime(t) {
  return Math.round(t * 100) / 100;
}

class FactLog {
  constructor() {
    this.enabled = isEnabled();
    this.attempts = [];
    this.current = null;
    if (this.enabled && typeof window !== 'undefined') window.__factLog = this;
  }

  /** Called once per frame from the engine before the step runs. */
  step(engine, dt) {
    const run = engine.activeMissionRun;
    const runId = run?.runId ?? null;
    if (runId !== this.current?.runId) this.begin(engine, runId);
    const a = this.current;
    if (!a) return;
    this.observe(engine, a);
    if (engine.status === 'PLAYING' && !engine.isGaragePaused && !engine.isAdPaused) a.time += dt;
  }

  begin(engine, runId) {
    if (!runId) {
      this.current = null;
      return;
    }
    const run = engine.activeMissionRun;
    const mode = run.isSurvival ? 'survival' : run.contractId ? 'contract' : 'campaign';
    this.current = {
      runId,
      missionId: run.missionId,
      mode,
      kind: engine.contractState?.kind || null,
      difficulty: run.difficulty,
      time: 0,
      facts: [],
      prev: { status: engine.status, credits: 0, kills: 0, contract: {}, survival: {}, groups: 0 },
    };
    this.attempts.push(this.current);
    this.add('start', { missionId: run.missionId, mode });
  }

  add(type, data = {}) {
    const fact = { t: roundTime(this.current.time), type, ...data };
    this.current.facts.push(fact);
    console.info('[fact]', fact);
  }

  observe(engine, a) {
    const p = a.prev;
    const credits = engine.creditsEarnedThisMission || 0;
    if (credits !== p.credits) {
      this.add('credits', { amount: credits - p.credits, total: credits });
      p.credits = credits;
    }
    const kills = engine.kills || 0;
    if (kills !== p.kills) {
      this.add('kills', { count: kills - p.kills, total: kills });
      p.kills = kills;
    }
    const contract = engine.contractState;
    if (contract) {
      const triggered = contract.scheduler?.triggered || [];
      for (let i = p.groups; i < triggered.length; i++) this.add('group', { id: triggered[i] });
      p.groups = triggered.length;
      this.diffFlags('contract', contract, CONTRACT_FLAGS, p.contract);
      this.diffFlags('contract', contract, ['deliveredCount'], p.contract);
    }
    const survival = engine.scenarioHost.wavePanel;
    if (survival) this.diffFlags('survival', survival, SURVIVAL_FLAGS, p.survival);
    if (engine.status !== p.status) {
      p.status = engine.status;
      if (engine.status === 'VICTORY' || engine.status === 'GAME_OVER') {
        const s = engine.lastSettlementSummary;
        this.add(engine.status === 'VICTORY' ? 'victory' : 'defeat', {
          medal: engine.activeMissionRun?.contractMedal ?? s?.medal ?? null,
          creditsGained: s?.creditsGained ?? s?.totalCredits ?? null,
          settlement: s ? { ...s } : null,
        });
      }
    }
  }

  diffFlags(scope, state, keys, prev) {
    for (const key of keys) {
      const raw = state[key];
      // Beacon stores `loading` as a deadline; log only whether loading is on.
      const value = key === 'loading' ? Boolean(raw) : raw ?? null;
      if (value === (prev[key] ?? null)) continue;
      prev[key] = value;
      this.add(scope, { key, value });
    }
  }

  dump() {
    return JSON.stringify(this.attempts.map(({ prev: _prev, ...a }) => a), null, 2);
  }

  download() {
    const blob = new Blob([this.dump()], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(blob);
    link.download = `factlog-${this.attempts.at(-1)?.missionId || 'none'}.json`;
    link.click();
    URL.revokeObjectURL(link.href);
  }
}

export const factLog = new FactLog();
