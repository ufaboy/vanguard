/** Repair drone charges carried into a mission (HQ REPAIR node sets the cap). */
export function createRepairDroneState(initialCharges = 0, maxCharges = 1) {
  const cap = Math.max(1, Math.floor(maxCharges || 1));
  const charges = Number.isFinite(initialCharges)
    ? Math.max(0, Math.min(cap, Math.floor(initialCharges)))
    : 0;
  return {
    charges, maxCharges: cap, cooldown: 0, cooldownDuration: 32,
    channeling: false, channelProgress: 0, channelDuration: 10,
    restoreAmount: 25,
  };
}
