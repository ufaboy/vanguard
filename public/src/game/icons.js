/** SVG Trophy Badges and Track Icons. */

import { POWERUP, POWERUP_TYPES } from './powerups.js';

const TRACK_COLORS = {
  cannon: '#F59E0B',
  chassis: '#38BDF8',
  frame: '#10B981',
  engine: '#A855F7',
  armor: '#3B82F6',
};

export function renderTrackBadgeSvg(trackKey, size = 28) {
  const color = TRACK_COLORS[trackKey] || '#F59E0B';
  const label =
    trackKey === 'cannon'
      ? 'C'
      : trackKey === 'chassis'
      ? 'CH'
      : trackKey === 'frame'
      ? 'F'
      : trackKey === 'engine'
      ? 'E'
      : 'A';

  return `
    <svg width="${size}" height="${size}" viewBox="0 0 36 36" fill="none" xmlns="http://www.w3.org/2000/svg" class="shrink-0">
      <rect x="2" y="2" width="32" height="32" rx="5" fill="#0F172A" stroke="${color}" stroke-width="2" />
      <text x="18" y="22.5" text-anchor="middle" fill="${color}" font-family="monospace" font-weight="bold" font-size="13">${label}</text>
    </svg>
  `;
}

export function renderPowerUpBadgeSvg(powerupType, size = 38, showCode = false) {
  const spec = POWERUP_TYPES[powerupType] || POWERUP_TYPES[POWERUP.REPAIR];
  const color = spec?.accentHex || '#F59E0B';
  const code = POWERUP_SHORT_LABEL[powerupType] || (spec?.code || 'PWR').slice(0, 4);
  const upgradeLetter = {
    [POWERUP.UPGRADE_CANNON]: 'C',
    [POWERUP.UPGRADE_CHASSIS]: 'CH',
    [POWERUP.UPGRADE_FRAME]: 'F',
    [POWERUP.UPGRADE_ENGINE]: 'E',
    [POWERUP.UPGRADE_ARMOR]: 'A',
  }[powerupType];

  let glyph = `<circle cx="20" cy="20" r="7" stroke="${color}" stroke-width="2.2" />`;
  if (upgradeLetter) {
    glyph = `<path d="M15 14L20 9L25 14" stroke="#FBBF24" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/>
      <text x="20" y="${showCode ? 24.5 : 26}" text-anchor="middle" fill="${color}" font-family="monospace" font-weight="bold" font-size="${upgradeLetter.length > 1 ? 9.5 : 12}">${upgradeLetter}</text>`;
  } else if (powerupType === POWERUP.REPAIR) {
    glyph = `<path d="M20 12V28M12 20H28" stroke="${color}" stroke-width="3.2" stroke-linecap="round"/>`;
  } else if (powerupType === POWERUP.EMP) {
    glyph = `<path d="M22 10L13 21H20L18 30L27 19H20L22 10Z" fill="${color}"/>`;
  } else if (powerupType === POWERUP.BASE_RESTORE) {
    glyph = `<path d="M10 29V17L20 10L30 17V29H10ZM20 17V26M15.5 21.5H24.5" stroke="${color}" stroke-width="2.2" stroke-linejoin="round"/>`;
  } else if (powerupType === POWERUP.APS) {
    glyph = `<circle cx="20" cy="20" r="8" stroke="${color}" stroke-width="2" stroke-dasharray="4 2"/><circle cx="20" cy="20" r="3" fill="${color}"/>`;
  } else if (powerupType === POWERUP.MISSILE) {
    glyph = `<path d="M20 10L25 22L20 20L15 22L20 10ZM16 26H24" stroke="${color}" stroke-width="2" stroke-linejoin="round"/>`;
  } else if (powerupType === POWERUP.AMMO) {
    glyph = `<path d="M17 12h6v12h-6zM17 24l3 6 3-6" fill="${color}"/><rect x="16" y="8" width="8" height="3" rx="1" fill="${color}"/>`;
  }

  return `
    <svg width="${size}" height="${size}" viewBox="0 0 40 40" fill="none" xmlns="http://www.w3.org/2000/svg" class="shrink-0">
      <polygon points="20,2 36,11 36,29 20,38 4,29 4,11" fill="#0B0F17" stroke="${upgradeLetter ? '#FBBF24' : color}" stroke-width="2.2" />
      ${glyph}
      ${
        showCode
          ? `<text x="20" y="34" text-anchor="middle" fill="#E2E8F0" font-family="monospace" font-weight="bold" font-size="6.5">${code}</text>`
          : ''
      }
    </svg>
  `;
}

const POWERUP_SHORT_LABEL = Object.freeze({
  [POWERUP.UPGRADE_CANNON]: 'C+',
  [POWERUP.UPGRADE_CHASSIS]: 'CH+',
  [POWERUP.UPGRADE_FRAME]: 'F+',
  [POWERUP.UPGRADE_ENGINE]: 'E+',
  [POWERUP.UPGRADE_ARMOR]: 'A+',
  [POWERUP.REPAIR]: 'REPAIR',
  [POWERUP.EMP]: 'EMP',
  [POWERUP.BASE_RESTORE]: 'HQ+',
  [POWERUP.APS]: 'APS',
  [POWERUP.MISSILE]: 'ATGM',
  [POWERUP.AMMO]: 'AMMO',
});
