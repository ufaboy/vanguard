/**
 * Central progression for attempts on the scenario runtime (docs/scenario-system/plan.en.md,
 * section 9). Scenarios report facts (outcome, medal); only this module turns them into credits,
 * completion and medals, and it settles each attempt once. Pure: callers load and save the saves.
 *
 * - The mode save (career save in Campaign, session save in Survival and contracts) receives the
 *   completion payout and the attempt's completion record, as the legacy path did.
 * - The career save always receives completion and the best medal, so a contract finished in its
 *   session profile still shows as done (fixes D1 for migrated scenarios).
 * - Objective facts (`ctx.objectives.complete`) are paid the moment they are reported, once per
 *   attempt, and kept on defeat, like the legacy contract cargo payouts.
 * - Survival runs write their records (`ctx.stats.set` plus kills) on the career save when they end.
 */
import { recordSurvivalRun } from './survival.js';

/**
 * Pays one objective fact into the mode save. Returns the amount paid (0 for a repeat or an
 * objective kind the manifest does not pay).
 *
 * @param {object} args
 * @param {object} args.modeSave
 * @param {object} args.missionRun
 * @param {{ objectives?: Record<string, number> } | undefined} args.reward
 * @param {string} args.kind
 * @param {string} args.id
 */
export function payObjective({ modeSave, missionRun, reward, kind, id }) {
  if (missionRun.rewardsCommitted) return 0;
  missionRun.objectiveFacts ||= {};
  const key = kind + ':' + id;
  if (missionRun.objectiveFacts[key]) return 0;
  const amount = Math.max(0, Math.floor(reward?.objectives?.[kind] ?? 0));
  missionRun.objectiveFacts[key] = { kind, id, amount };
  // Field names shared with the legacy contract settlement (results screen, share card, medals).
  missionRun.contractCargoCredits = (missionRun.contractCargoCredits || 0) + amount;
  if (kind === 'cargo') (missionRun.deliveredCargoFlags ||= {})[id] = true;
  modeSave.credits = (modeSave.credits || 0) + amount;
  return amount;
}

/**
 * @param {object} args
 * @param {object} args.modeSave  save of the attempt's profile (credits are paid here)
 * @param {object | null} args.careerSave  career save; the same object as `modeSave` in Campaign
 * @param {object} args.missionRun  the engine's attempt record (`activeMissionRun`)
 * @param {{ outcome: 'victory' | 'defeat', medal?: number, reason?: string }} args.result  scenario facts
 * @param {{ credits?: number, medalMultiplier?: Record<number, number> } | undefined} args.reward
 *   manifest reward: completion credits, scaled by the multiplier of the medal earned
 * @param {{ wave?: number, wavesCleared?: number, timeSec?: number, bossesDefeated?: number } | null} [args.stats]
 *   run statistics the scenario reported (Survival records)
 * @param {number} [args.kills]  enemies the player destroyed in the attempt
 * @param {number} args.now  timestamp for completion records (metadata only)
 */
export function settleScenarioAttempt({ modeSave, careerSave, missionRun, result, reward, stats = null, kills = 0, now }) {
  if (missionRun.rewardsCommitted && missionRun.lastSettlement) return missionRun.lastSettlement;
  const victory = result.outcome === 'victory';
  const medal = victory && Number.isInteger(result.medal) ? result.medal : null;
  const multiplier = medal ? reward?.medalMultiplier?.[medal] ?? 1 : 1;
  const completionBonus = victory ? Math.max(0, Math.floor((reward?.credits ?? 0) * multiplier)) : 0;
  const objectiveCredits = missionRun.contractCargoCredits || 0;
  const creditsGained = missionRun.isContract ? objectiveCredits + completionBonus : completionBonus;

  modeSave.credits = (modeSave.credits || 0) + completionBonus;
  if (victory) {
    for (const save of new Set([modeSave, careerSave].filter(Boolean))) {
      recordCompletion(save, missionRun, now);
      if (medal) {
        save.contractMedals ||= {};
        save.contractMedals[missionRun.missionId] = Math.max(save.contractMedals[missionRun.missionId] || 0, medal);
      }
    }
  }

  missionRun.status = result.outcome;
  missionRun.rewardsCommitted = true;
  missionRun.committedCreditsGained = creditsGained;
  const deliveredCount = Object.keys(missionRun.deliveredCargoFlags || {}).length;
  const cargoTotal = missionRun.cargoTotal ?? 0;
  // Objective credits include the manifest; the results screen also shows it on its own line.
  const manifestBonus = Object.values(missionRun.objectiveFacts || {})
    .reduce((sum, fact) => sum + (fact.kind === 'manifest' ? fact.amount : 0), 0);
  const summary = {
    outcome: result.outcome,
    reason: result.reason ?? null,
    creditsGained,
    difficulty: missionRun.difficulty || 'normal',
    hardMode: Boolean(missionRun.hardMode),
    hardModeBonus: 0,
    medal,
    autoCollectedCount: 0,
    lostCount: 0,
    // Contract results screen, share card, achievements and medals read these fields.
    ...(missionRun.isContract ? {
      isContract: true,
      deliveredCount,
      cargoTotal,
      cargoCreditsSecured: objectiveCredits,
      manifestBonus,
      completionBonus,
      settlementAddition: completionBonus,
      totalObjectiveCredits: creditsGained,
      lostCount: Math.max(0, cargoTotal - deliveredCount),
    } : {}),
  };
  if (missionRun.isSurvival && careerSave) {
    // Results screen, share card and achievements read it as `hud.survival.recordSummary`.
    summary.survivalRecord = recordSurvivalRun(careerSave, {
      wave: stats?.wave,
      wavesCleared: stats?.wavesCleared,
      elapsedSec: stats?.timeSec,
      bossesDefeated: stats?.bossesDefeated,
    }, kills);
  }
  missionRun.lastSettlement = summary;
  return summary;
}

function recordCompletion(save, missionRun, now) {
  save.completedMissions ||= {};
  const prev = save.completedMissions[missionRun.missionId];
  save.completedMissions[missionRun.missionId] = {
    ...(prev && typeof prev === 'object' ? prev : {}),
    completedAt: now,
    hardMode: Boolean(prev?.hardMode) || Boolean(missionRun.hardMode),
  };
}
