/** Decide whether a field supply can currently benefit the player. */
import { POWERUP } from './powerups.js';
import { APS, MISSILE, CANNON_AMMO, getMaxApsAmmo, getMaxMissileAmmo, getMaxCannonAmmo, AIR_SUPPORT } from './constants.js';

export function isUsefulPowerUp(type, state, pending = []) {
  const count = pending.filter((item) => item.type === type).length;
  switch (type) {
    case POWERUP.AMMO: {
      const maxAmmo = state.cannonMaxAmmo ?? getMaxCannonAmmo(state.upgrades?.frame || 1);
      return (state.cannonAmmo ?? 0) + count * CANNON_AMMO.PICKUP_AMMO < maxAmmo;
    }
    case POWERUP.MISSILE: {
      if (!state.atgmOwned) return false;
      const maxMissiles = state.missileMaxAmmo ?? getMaxMissileAmmo(state.upgrades?.frame || 1);
      return state.missileAmmo + count * MISSILE.PICKUP_AMMO < maxMissiles;
    }
    case POWERUP.APS: {
      if (!state.apsOwned) return false;
      const maxAps = state.apsMaxAmmo ?? getMaxApsAmmo(state.upgrades?.frame || 1);
      return state.apsAmmo.reduce((sum, n) => sum + n, 0) + count * APS.PICKUP_ROUNDS < maxAps;
    }
    case POWERUP.REPAIR:
      return count === 0 && (state.playerHp < state.playerMaxHp || (state.repairDroneState?.charges ?? 0) < (state.repairDroneState?.maxCharges ?? AIR_SUPPORT.REPAIR.defaultMaxCharges));
    case POWERUP.BASE_RESTORE:
      return count === 0 && state.baseAlive === false;
    case POWERUP.EMP:
      return count === 0 && state.empTimer <= 0;
    default:
      return false;
  }
}

