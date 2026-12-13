/**
 * Central progression for attempts on the scenario runtime (docs/scenario-system/plan.en.md,
 * section 9). Scenarios report facts (outcome, medal); only this module turns them into credits,
 * completion and medals, and it settles each attempt once. Pure: callers load and save the saves.
 *
 * - The mode save (career save in Campaign, session save in Survival and contracts) receives the
 *   completion payout and the attempt's completion record, as the legacy path did.
 * - The career save always receives completion and the best medal, so a contract finished in its
 *   session profile still shows as done (fixes D1 for migrated scenarios).
 */

/**
 * @param {object} args
 * @param {object} args.modeSave  save of the attempt's profile (credits are paid here)
 * @param {object | null} args.careerSave  career save; the same object as `modeSave` in Campaign
 * @param {object} args.missionRun  the engine's attempt record (`activeMissionRun`)
 * @param {{ outcome: 'victory' | 'defeat', medal?: number }} args.result  scenario facts
 * @param {{ credits?: number } | undefined} args.reward  manifest completion reward
 * @param {number} args.now  timestamp for completion records (metadata only)
 */
export function settleScenarioAttempt({ modeSave, careerSave, missionRun, result, reward, now }) {
  if (missionRun.rewardsCommitted && missionRun.lastSettlement) return missionRun.lastSettlement;
  const victory = result.outcome === 'victory';
  const medal = victory && Number.isInteger(result.medal) ? result.medal : null;
  const creditsGained = victory ? Math.max(0, Math.floor(reward?.credits ?? 0)) : 0;

  modeSave.credits = (modeSave.credits || 0) + creditsGained;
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
  const summary = {
    outcome: result.outcome,
    creditsGained,
    difficulty: missionRun.difficulty || 'normal',
    hardMode: Boolean(missionRun.hardMode),
    hardModeBonus: 0,
    medal,
    autoCollectedCount: 0,
    lostCount: 0,
    settledByProgression: true,
  };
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
