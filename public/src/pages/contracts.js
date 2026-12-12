import { battlefieldUrl } from '../app/routes.js';
import { t } from '../i18n/index.js';
import { attachSettingsModal } from '../app/shell.js';
import { mountDifficultySelectors } from '../ui/difficulty-selector.js';
import { loadPlayerSave } from '../app/state.js';
import { renderChallengeBannerIfPresent } from '../ui/challenge-banner.js';
import {
  getContractAssets,
  getCoreAssets,
  preloadBattlefieldAssets,
} from '../app/asset-preloader.js';

const root = document.getElementById('root');
const playerSave = loadPlayerSave();
const completedMissions = playerSave?.completedMissions || {};

if (root) {
  attachSettingsModal(root);
  mountDifficultySelectors(root);
  renderChallengeBannerIfPresent({
    container: root.querySelector('main') || root,
    pageHint: 'contracts',
    onAccept: (challenge) => {
      location.href = battlefieldUrl(challenge.missionId || 'contract-last-cargo');
    },
  });

  preloadBattlefieldAssets(getCoreAssets({ includeTerrain: true }));

  // Warm the contract's battlefield assets when the player points at a deploy link.
  document.querySelectorAll('[data-contract-card]').forEach((link) => {
    const id = link.getAttribute('data-contract-card');
    if (!id) return;
    const warmContract = () => preloadBattlefieldAssets(getContractAssets(id));
    link.addEventListener('pointerenter', warmContract, { once: true });
    link.addEventListener('focusin', warmContract, { once: true });
    const medal = playerSave?.contractMedals?.[id];
    if (!completedMissions[id] && !medal) return;
    link.classList.add('is-done');
    const tag = link.querySelector('[data-contract-tag]');
    if (tag) tag.textContent = (medal ? ['', '🥉 ', '🥈 ', '🥇 '][medal] : '') + t('✓ Completed');
  });
  document.querySelectorAll('[data-contract-done]').forEach((note) => {
    note.hidden = !completedMissions[note.getAttribute('data-contract-done')];
  });
}

