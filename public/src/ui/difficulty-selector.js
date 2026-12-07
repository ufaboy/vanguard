/** Pre-battle 4-tier difficulty selector mounted on Campaign, Contracts, and Survival screens. */
import {
  DIFFICULTY_CONFIGS,
  DIFFICULTY_ORDER,
  getDifficultyConfig,
  isHardModeDifficulty,
  normalizeDifficulty,
} from '../game/difficulty.js';
import { loadPreferences, savePreferences } from '../app/state.js';
import { analyticsManager } from '../app/analyticsManager.js';
import { t } from '../i18n/index.js';

function renderPickerHtml(activeDifficulty) {
  const cfg = getDifficultyConfig(activeDifficulty);
  const pills = DIFFICULTY_ORDER.map((id) => {
    const item = DIFFICULTY_CONFIGS[id];
    const isActive = id === cfg.id;
    return `<button type="button" class="difficulty-pill${isActive ? ' is-active' : ''}" data-action="select-difficulty" data-difficulty="${id}" aria-pressed="${isActive}">${t(item.label)}</button>`;
  }).join('');

  return `
    <div class="difficulty-picker" data-selected-difficulty="${cfg.id}">
      <div class="difficulty-picker-header">
        <span class="difficulty-picker-label">${t('Difficulty')}</span>
        <div class="difficulty-picker-pills" role="group" aria-label="${t('Difficulty')}">
          ${pills}
        </div>
      </div>
      <p class="difficulty-picker-summary">${t(cfg.summary)}</p>
    </div>
  `;
}

/**
 * Mounts interactive difficulty pickers on every `[data-difficulty-picker]` element inside `root`
 * and keeps them synchronized with Settings modal changes.
 */
export function mountDifficultySelectors(root = document) {
  if (!root) return;
  const slots = Array.from(root.querySelectorAll('[data-difficulty-picker]'));
  if (slots.length === 0) return;

  const syncAll = (difficulty) => {
    const normalized = normalizeDifficulty(difficulty);
    const html = renderPickerHtml(normalized);
    for (const slot of slots) {
      slot.innerHTML = html;
    }
  };

  const initialPrefs = loadPreferences();
  syncAll(initialPrefs.difficulty);

  if (root.dataset.difficultyPickerBound !== '1') {
    root.dataset.difficultyPickerBound = '1';
    root.addEventListener('click', (event) => {
      const btn = event.target.closest('[data-action="select-difficulty"]');
      if (!btn) return;
      const next = normalizeDifficulty(btn.dataset.difficulty);
      const prefs = loadPreferences();
      if (prefs.difficulty === next) return;
      prefs.difficulty = next;
      prefs.hardMode = isHardModeDifficulty(next);
      savePreferences(prefs);
      analyticsManager.trackEvent('setting_change', { setting: 'difficulty', value: next });
      syncAll(next);
      window.dispatchEvent(new CustomEvent('bt:difficulty-change', { detail: { difficulty: next } }));
    });
  }

  window.addEventListener('bt:difficulty-change', (event) => {
    const next = normalizeDifficulty(event?.detail?.difficulty ?? loadPreferences().difficulty);
    syncAll(next);
  });
}
