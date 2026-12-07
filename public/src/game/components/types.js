export const BULLET_POWER = Object.freeze({
  NONE: 0,
  NORMAL: 1,
  HEAVY: 2,
});

export const WEAPON = Object.freeze({
  NONE: 'none',
  CANNON: 'cannon',
  ARTILLERY: 'artillery',
  FLAME: 'flame',
});

export const UPGRADE = Object.freeze({
  CANNON: 'cannon',
  CHASSIS: 'chassis',
  FRAME: 'frame',
  ENGINE: 'engine',
  ARMOR: 'armor',
  RADAR: 'radar',
});

export const UPGRADE_TIERS = Object.freeze([
  Object.freeze({ tier: 1, roman: 'I', color: '#94a3b8', bg: '#1e293b', bar: '#94a3b8' }),
  Object.freeze({ tier: 2, roman: 'II', color: '#4ade80', bg: 'rgba(22, 101, 52, 0.45)', bar: '#22c55e' }),
  Object.freeze({ tier: 3, roman: 'III', color: '#38bdf8', bg: 'rgba(12, 74, 110, 0.55)', bar: '#38bdf8' }),
  Object.freeze({ tier: 4, roman: 'IV', color: '#c084fc', bg: 'rgba(88, 28, 135, 0.5)', bar: '#a855f7' }),
  Object.freeze({ tier: 5, roman: 'V', color: '#fbbf24', bg: 'rgba(146, 64, 14, 0.55)', bar: '#fbbf24' }),
]);

/** Returns tier visual metadata (roman numeral and rarity colors) for a 1..5 tier. */
export function getUpgradeTierMeta(tier = 1) {
  const idx = Math.max(0, Math.min(UPGRADE_TIERS.length - 1, Math.floor(tier || 1) - 1));
  return UPGRADE_TIERS[idx];
}

