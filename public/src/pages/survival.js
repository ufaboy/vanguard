import { SURVIVAL_MAP_ID, battlefieldUrl } from '../app/routes.js';
import { attachSettingsModal } from '../app/shell.js';
import { mountDifficultySelectors } from '../ui/difficulty-selector.js';
import { loadPlayerSave } from '../app/state.js';
import { createDefaultSurvivalRecords } from '../sim/survival.js';
import survivalManifest from '../scenarios/survival/manifest.js';
import { EnemyClass } from '../game/vehicles/tanks.js';
import { renderChallengeBannerIfPresent } from '../ui/challenge-banner.js';
import {
  getCoreAssets,
  getSurvivalAssets,
  preloadBattlefieldAssets,
} from '../app/asset-preloader.js';

function formatSurvivalTime(totalSec = 0) {
  const sec = Math.max(0, Math.floor(totalSec));
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

const root = document.getElementById('root');
const playerSave = loadPlayerSave();
const rec = {
  ...createDefaultSurvivalRecords(),
  ...(playerSave?.survivalRecords || {}),
};

if (root) {
  attachSettingsModal(root);
  mountDifficultySelectors(root);
  renderChallengeBannerIfPresent({
    container: root.querySelector('main') || root,
    pageHint: 'survival',
    onAccept: () => {
      location.href = battlefieldUrl(SURVIVAL_MAP_ID);
    },
  });

  if (rec.totalRuns > 0) {
    const records = document.querySelector('[data-survival-records]');
    const values = {
      bestWave: rec.bestWave,
      bestKills: rec.bestKills,
      bestTime: formatSurvivalTime(rec.bestTimeSec),
      victories: rec.parisVictories,
    };
    records?.querySelectorAll('[data-rec]').forEach((el) => {
      el.textContent = String(values[el.getAttribute('data-rec')] ?? 0);
    });
    records?.querySelector('.sv-records-list')?.removeAttribute('hidden');
    records?.querySelector('.sv-records-empty')?.setAttribute('hidden', '');
  }

  // Wave 1 tanks, as the scenario manifest declares them for the loading screen.
  const wave1Classes = survivalManifest.assets.enemies.map((type) => EnemyClass[type]);
  preloadBattlefieldAssets([
    ...getCoreAssets({ includeTerrain: true }),
    ...getSurvivalAssets(wave1Classes),
  ]);

  root.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action="start-survival"]');
    if (!btn) return;
    location.href = battlefieldUrl(SURVIVAL_MAP_ID);
  });
}

