import { battlefieldUrl, pageUrl } from '../app/routes.js';
import { t } from '../i18n/index.js';
import { attachSettingsModal } from '../app/shell.js';
import { mountDifficultySelectors } from '../ui/difficulty-selector.js';
import { loadPlayerSave } from '../app/state.js';
import { renderChallengeBannerIfPresent } from '../ui/challenge-banner.js';
import { CONTRACT_OPERATIONS } from '../game/contracts.js';
import {
  getContractAssets,
  getCoreAssets,
  preloadBattlefieldAssets,
} from '../app/asset-preloader.js';

const MEDAL_BADGES = ['', '🥉 ', '🥈 ', '🥇 '];

function syncContractUrl(contractId) {
  try {
    const url = new URL(location.href);
    url.searchParams.set('contract', contractId);
    history.replaceState(null, '', url.pathname + url.search + url.hash);
  } catch {
    // Ignore history errors in restricted contexts.
  }
}

function getCompletionBadge(id, completedMissions, contractMedals) {
  const medal = Number(contractMedals?.[id] || 0);
  const isDone = Boolean(completedMissions?.[id]) || medal > 0;
  if (!isDone) return '';
  return `${MEDAL_BADGES[medal] || ''}${t('Completed')}`;
}

function hydrateCompletion(root, completedMissions, contractMedals) {
  let doneCount = 0;
  for (const op of CONTRACT_OPERATIONS) {
    const medal = Number(contractMedals?.[op.id] || 0);
    const isDone = Boolean(completedMissions?.[op.id]) || medal > 0;
    if (isDone) doneCount++;

    const item = root.querySelector(`[data-action="select-contract"][data-contract="${op.id}"]`);
    if (item) item.classList.toggle('is-done', isDone);

    const statusEl = root.querySelector(`[data-contract-status="${op.id}"]`);
    if (statusEl) {
      statusEl.hidden = !isDone;
      statusEl.textContent = isDone ? (MEDAL_BADGES[medal] ? MEDAL_BADGES[medal].trim() : '✓') : '';
    }
  }

  const progressEl = root.querySelector('[data-contracts-progress]');
  if (progressEl) {
    progressEl.textContent = `${doneCount}/${CONTRACT_OPERATIONS.length}`;
  }
}

function renderContract(root, contractId, completedMissions, contractMedals) {
  const idx = CONTRACT_OPERATIONS.findIndex((op) => op.id === contractId);
  const selected = idx >= 0 ? CONTRACT_OPERATIONS[idx] : CONTRACT_OPERATIONS[0];
  const activeIdx = idx >= 0 ? idx : 0;

  const workspace = root.querySelector('.contracts-workspace');
  if (workspace) workspace.style.setProperty('--region-accent', selected.accent);

  root.querySelectorAll('[data-action="select-contract"]').forEach((btn) => {
    const isSelected = btn.dataset.contract === selected.id;
    btn.classList.toggle('is-selected', isSelected);
    btn.setAttribute('aria-selected', String(isSelected));
  });

  const prevBtn = root.querySelector('[data-action="prev-contract"]');
  const nextBtn = root.querySelector('[data-action="next-contract"]');
  if (prevBtn) prevBtn.disabled = activeIdx <= 0;
  if (nextBtn) nextBtn.disabled = activeIdx >= CONTRACT_OPERATIONS.length - 1;

  const locEl = root.querySelector('[data-contract-location]');
  if (locEl) locEl.textContent = t(selected.location);

  const tagEl = root.querySelector('[data-contract-tag]');
  if (tagEl) tagEl.textContent = t(selected.tag);

  const doneBadge = getCompletionBadge(selected.id, completedMissions, contractMedals);
  const doneEl = root.querySelector('[data-contract-done]');
  if (doneEl) {
    doneEl.hidden = !doneBadge;
    doneEl.textContent = doneBadge ? `✓ ${doneBadge}` : '';
  }

  const titleEl = root.querySelector('[data-contract-title]');
  if (titleEl) titleEl.textContent = t(selected.title);

  const objEl = root.querySelector('[data-contract-objective]');
  if (objEl) objEl.textContent = t(selected.objective);

  const briefEl = root.querySelector('[data-contract-briefing]');
  if (briefEl) briefEl.textContent = t(selected.briefing);

  const artEl = root.querySelector('[data-contract-art]');
  if (artEl) {
    const targetSrc = pageUrl(selected.image);
    artEl.hidden = false;
    if (artEl.getAttribute('src') !== targetSrc) {
      artEl.onload = () => { artEl.hidden = false; };
      artEl.onerror = () => { artEl.hidden = true; };
      artEl.src = targetSrc;
    }
  }

  const watermarkEl = root.querySelector('[data-contract-watermark]');
  if (watermarkEl) watermarkEl.textContent = selected.padded;

  const deployLink = root.querySelector('[data-contract-deploy]');
  if (deployLink) deployLink.setAttribute('href', battlefieldUrl(selected.id));

  const deployLabel = root.querySelector('[data-contract-deploy-label]');
  if (deployLabel) {
    deployLabel.textContent = doneBadge ? t('Play again') : t('Play');
  }

  return selected.id;
}

const root = document.getElementById('root');
const playerSave = loadPlayerSave();
const completedMissions = playerSave?.completedMissions || {};
const contractMedals = playerSave?.contractMedals || {};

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

  hydrateCompletion(root, completedMissions, contractMedals);

  const urlContract = new URLSearchParams(location.search).get('contract');
  const initial = CONTRACT_OPERATIONS.find((op) => op.id === urlContract) || CONTRACT_OPERATIONS[0];
  let selectedContractId = renderContract(root, initial.id, completedMissions, contractMedals);
  if (urlContract) syncContractUrl(selectedContractId);

  preloadBattlefieldAssets(getCoreAssets({ includeTerrain: true }));
  preloadBattlefieldAssets(getContractAssets(selectedContractId));

  const selectContract = (id) => {
    if (!id || !CONTRACT_OPERATIONS.some((op) => op.id === id)) return;
    selectedContractId = renderContract(root, id, completedMissions, contractMedals);
    syncContractUrl(selectedContractId);
    preloadBattlefieldAssets(getContractAssets(selectedContractId));
  };

  const stepContract = (delta) => {
    const idx = CONTRACT_OPERATIONS.findIndex((op) => op.id === selectedContractId);
    if (idx < 0) return;
    const next = CONTRACT_OPERATIONS[idx + delta];
    if (next) selectContract(next.id);
  };

  root.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    switch (btn.dataset.action) {
      case 'select-contract':
        selectContract(btn.dataset.contract);
        break;
      case 'prev-contract':
        stepContract(-1);
        break;
      case 'next-contract':
        stepContract(1);
        break;
    }
  });

  root.querySelectorAll('[data-contract]').forEach((el) => {
    const id = el.dataset.contract;
    if (!id) return;
    const warm = () => preloadBattlefieldAssets(getContractAssets(id));
    el.addEventListener('pointerenter', warm, { once: true });
    el.addEventListener('focusin', warm, { once: true });
  });

  document.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      stepContract(-1);
    } else if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      stepContract(1);
    }
  });
}
