/** Settings screen: audio, graphics quality, frame-rate cap, camera and touch preferences. */
import { LOCALE_NAMES, N_, SUPPORTED_LOCALES, getPreferredLocale, t } from '../i18n/index.js';
import { getDifficultyConfig } from '../game/difficulty.js';
const QUALITY_LABELS = Object.freeze({ low: N_('Low'), medium: N_('Medium'), high: N_('High') });
const TOUCH_MODE_LABELS = Object.freeze({ auto: N_('Auto'), on: N_('Always On'), off: N_('Off') });

function escapeAttr(text) {
  return String(text || '').replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

function settingRow(heading, description, control) {
  const tip = escapeAttr(description);
  return `<div class="menu-settings" title="${tip}"><div class="settings-row-label"><span>${heading}</span></div>${control}</div>`;
}

export function renderSettings(state, cameraLabels) {
  const diffCfg = getDifficultyConfig(state.difficulty, Boolean(state.hardMode));
  const diffLocked = Boolean(state.difficultyLocked);
  const diffDesc = diffLocked
    ? `${t(diffCfg.summary)} · ${t('Locked during combat — change in the pre-battle menu before deploying.')}`
    : t(diffCfg.summary);

  return [
    settingRow(
      t('Language'),
      t('Language of the game interface. The page reloads to apply it.'),
      `<select class="menu-secondary menu-select" data-setting="language" aria-label="${t('Language')}">${SUPPORTED_LOCALES.map((code) =>
        `<option value="${code}" lang="${code}"${code === getPreferredLocale() ? ' selected' : ''}>${code.toUpperCase()} · ${LOCALE_NAMES[code]}</option>`).join('')}</select>`
    ),
    settingRow(
      t('Audio'),
      t('Weapon fire, impacts, and battlefield effects.'),
      `<button class="menu-secondary" data-action="toggle-sound" aria-pressed="${state.soundEnabled}">${state.soundEnabled ? t('On') : t('Off')}</button>`
    ),
    settingRow(
      t('Graphics'),
      t('Low: fastest, no shadows. Medium: balanced. High: full detail. Anti-aliasing changes apply after a reload; water, ice, and terrain detail on the next mission.'),
      `<button class="menu-secondary" data-action="cycle-quality">${t(QUALITY_LABELS[state.graphicsQuality] || 'High')} ↻</button>`
    ),
    settingRow(
      t('Frame rate'),
      t('Caps rendering to save power and heat. Unlimited follows your display refresh rate (120/144 Hz uses more GPU).'),
      `<button class="menu-secondary" data-action="cycle-fps">${state.fpsCap ? `${state.fpsCap} FPS` : t('Unlimited')} ↻</button>`
    ),
    settingRow(
      t('Camera'),
      t('Choose your starting perspective. Press C during combat to cycle views.'),
      `<button class="menu-secondary" data-action="cycle-camera">${t(cameraLabels[state.cameraPreset])} ↻</button>`
    ),
    settingRow(
      t('FPV Display'),
      t('Show a live side monitor for ATGM, airstrikes, attack helicopter, AC-130, and recon drone on desktop. Press V during combat to toggle.'),
      `<button class="menu-secondary" data-action="toggle-missile-fpv" aria-pressed="${Boolean(state.missileFpvEnabled)}">${state.missileFpvEnabled ? t('On') : t('Off')}</button>`
    ),
    settingRow(
      t('Difficulty'),
      diffDesc,
      `<button class="menu-secondary" data-action="cycle-difficulty"${diffLocked ? ' disabled' : ''}>${t(diffCfg.label)}${diffLocked ? ' 🔒' : ' ↻'}</button>`
    ),
    settingRow(
      t('Touch controls'),
      t('On-screen virtual joystick and fire buttons for landscape tablets. Auto enables on touch devices.'),
      `<button class="menu-secondary" data-action="cycle-touch-controls">${t(TOUCH_MODE_LABELS[state.touchControlsMode] || 'Auto')} ↻</button>`
    ),
    settingRow(
      t('Reset all data'),
      t('Clears all campaign progress, credits, upgrades, records, medals, and settings on this device.'),
      state.confirmReset
        ? `<div class="menu-actions"><button class="menu-secondary menu-reset-confirm" data-action="confirm-reset-progress">${t('Confirm')}</button><button class="menu-secondary" data-action="cancel-reset-progress">${t('Cancel')}</button></div>`
        : `<button class="menu-secondary menu-reset-btn" data-action="request-reset-progress">${t('Reset')}</button>`
    ),
  ].join('');
}
