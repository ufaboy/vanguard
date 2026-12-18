import { battlefieldUrl, pageUrl } from '../app/routes.js';
import { t } from '../i18n/index.js';
import { attachSettingsModal } from '../app/shell.js';
import { mountDifficultySelectors } from '../ui/difficulty-selector.js';
import { renderChallengeBannerIfPresent } from '../ui/challenge-banner.js';
import { loadPlayerSave } from '../app/state.js';
import { CAMPAIGN_CHAPTERS, CAMPAIGN_MISSIONS, isCampaignMissionUnlocked } from '../game/campaign.js';
import { getEnemyDisplayInfo } from '../game/vehicles/tanks.js';
import {
  getCampaignMissionAssets,
  getCoreAssets,
  preloadBattlefieldAssets,
} from '../app/asset-preloader.js';

const NAV_ICONS = Object.freeze({
  completed:
    '<svg class="nav-status-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>',
  available:
    '<svg class="nav-status-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.5 17.5L3 6V3h3l11.5 11.5"/><path d="M13 19l6-6"/><path d="M16 16l4 4"/><path d="M19 21l2-2"/><path d="M9.5 17.5L21 6V3h-3L6.5 14.5"/><path d="M11 19l-6-6"/><path d="M8 16l-4 4"/><path d="M5 21l-2-2"/></svg>',
  locked:
    '<svg class="nav-status-icon" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M17 10h-1V7a4 4 0 0 0-8 0v3H7a2 2 0 0 0-2 2v7a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-7a2 2 0 0 0-2-2zm-7-3a2 2 0 1 1 4 0v3h-4V7zm3 8.73V17a1 1 0 1 1-2 0v-1.27a1.5 1.5 0 1 1 2 0z"/></svg>',
});

const GAME_MODE_LABELS = Object.freeze({
  extermination: 'Extermination',
  stronghold_assault: 'Stronghold Assault',
  base_defense: 'Base Defense',
});

let mapViewMode = 'region';
let currentViewBox = null;
let viewBoxAnimId = 0;

function applyMapViewBox(mapCard, svg, markers, vb) {
  svg.setAttribute('viewBox', `${vb.x.toFixed(1)} ${vb.y.toFixed(1)} ${vb.w.toFixed(1)} ${vb.h.toFixed(1)}`);
  mapCard.style.setProperty('--map-text-scale', (vb.w / 1000).toFixed(3));
  for (const markerEl of markers) {
    const mx = Number(markerEl.dataset.x);
    const my = Number(markerEl.dataset.y);
    if (!Number.isFinite(mx) || !Number.isFinite(my)) continue;
    markerEl.style.left = `${(((mx - vb.x) / vb.w) * 100).toFixed(2)}%`;
    markerEl.style.top = `${(((my - vb.y) / vb.h) * 100).toFixed(2)}%`;
  }
}

function animateMapViewBox(mapCard, targetVb, instant = false) {
  const svg = mapCard.querySelector('.region-map-svg');
  if (!svg || !targetVb) return;
  const markers = mapCard.querySelectorAll('.region-map-marker');

  if (viewBoxAnimId) {
    cancelAnimationFrame(viewBoxAnimId);
    viewBoxAnimId = 0;
  }

  const prefersReduced =
    typeof window !== 'undefined' &&
    window.matchMedia &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  if (instant || !currentViewBox || prefersReduced) {
    currentViewBox = { ...targetVb };
    applyMapViewBox(mapCard, svg, markers, currentViewBox);
    return;
  }

  const from = { ...currentViewBox };
  if (
    Math.abs(from.x - targetVb.x) < 0.2 &&
    Math.abs(from.y - targetVb.y) < 0.2 &&
    Math.abs(from.w - targetVb.w) < 0.2
  ) {
    currentViewBox = { ...targetVb };
    applyMapViewBox(mapCard, svg, markers, currentViewBox);
    return;
  }

  const duration = 220;
  const start = performance.now();

  const step = (now) => {
    const raw = Math.min(1, (now - start) / duration);
    const ease = 1 - Math.pow(1 - raw, 3);
    currentViewBox = {
      x: from.x + (targetVb.x - from.x) * ease,
      y: from.y + (targetVb.y - from.y) * ease,
      w: from.w + (targetVb.w - from.w) * ease,
      h: from.h + (targetVb.h - from.h) * ease,
    };
    applyMapViewBox(mapCard, svg, markers, currentViewBox);
    if (raw < 1) {
      viewBoxAnimId = requestAnimationFrame(step);
    } else {
      viewBoxAnimId = 0;
    }
  };

  viewBoxAnimId = requestAnimationFrame(step);
}

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function getNextPlayableMissionId(completed) {
  // Keep an existing campaign moving forward. Return to newly added gaps after the finale.
  const frontier = CAMPAIGN_MISSIONS.findLastIndex(m => completed[m.id]) + 1;
  const next = CAMPAIGN_MISSIONS[frontier];
  if (next && isCampaignMissionUnlocked(next.id, completed)) return next.id;
  const nextUncompleted = CAMPAIGN_MISSIONS.find(
    (m) =>
      m.status === 'available' &&
      isCampaignMissionUnlocked(m.id, completed) &&
      !completed[m.id]
  );
  if (nextUncompleted) return nextUncompleted.id;

  const lastUnlocked = [...CAMPAIGN_MISSIONS]
    .reverse()
    .find((m) => m.status === 'available' && isCampaignMissionUnlocked(m.id, completed));
  return lastUnlocked?.id || CAMPAIGN_MISSIONS[0].id;
}

function getCurrentChapterIndex(completed) {
  const nextId = getNextPlayableMissionId(completed);
  // An inserted mission can be unfinished well behind a returning player's front line.
  const idx = CAMPAIGN_CHAPTERS.findLastIndex((ch) => ch.missions.some((m) =>
    m.id === nextId || completed[m.id]
  ));
  return idx >= 0 ? idx : 0;
}

function areAllRegionsCompleted(completed) {
  return CAMPAIGN_MISSIONS.every((m) => Boolean(completed[m.id]));
}

function isMissionVisible(mission, completed, currentChapterIdx) {
  if (completed[mission.id]) return true;
  const chIdx = CAMPAIGN_CHAPTERS.findIndex((ch) => ch.id === mission.chapterId);
  return chIdx >= 0 && chIdx <= currentChapterIdx;
}

function getVisibleMissions(completed, currentChapterIdx) {
  return CAMPAIGN_MISSIONS.filter((m) => isMissionVisible(m, completed, currentChapterIdx));
}

function getMissionStatus(mission, completed) {
  if (completed[mission.id]) return 'completed';
  if (mission.status === 'available' && isCampaignMissionUnlocked(mission.id, completed)) return 'available';
  return 'locked';
}

function aggregateRoster(roster = []) {
  const counts = new Map();
  for (const entry of roster) {
    counts.set(entry.type, (counts.get(entry.type) || 0) + entry.count);
  }
  return [...counts.entries()];
}

function syncMissionUrl(missionId) {
  try {
    const url = new URL(location.href);
    url.searchParams.set('mission', missionId);
    history.replaceState(null, '', url.pathname + url.search + url.hash);
  } catch {
    // Ignore history errors in restricted contexts.
  }
}

function renderActionHtml(selected, status, playable) {
  if (status === 'completed' && playable) {
    return `
      <button type="button" class="brief-start-btn" data-action="start-campaign-mission" data-mission="${selected.id}">
        <span class="start-content">
          <svg class="start-tank-icon" viewBox="0 0 48 22" fill="currentColor" aria-hidden="true">
            <path d="M18 4h11l2 4h14v2.5H31l1.5 3.5H13l3-6h2V4zm-8 10h28l4 4H6l4-4zm2 4.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm7 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm7 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm7 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4z"/>
          </svg>
          <span class="start-text">${escapeHtml(t('REPLAY'))}</span>
        </span>
        <span class="start-glow" aria-hidden="true"></span>
      </button>
    `;
  }
  if (playable) {
    return `
      <button type="button" class="brief-start-btn" data-action="start-campaign-mission" data-mission="${selected.id}">
        <span class="start-content">
          <svg class="start-tank-icon" viewBox="0 0 48 22" fill="currentColor" aria-hidden="true">
            <path d="M18 4h11l2 4h14v2.5H31l1.5 3.5H13l3-6h2V4zm-8 10h28l4 4H6l4-4zm2 4.5a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm7 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm7 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4zm7 0a2 2 0 1 0 0 4 2 2 0 0 0 0-4z"/>
          </svg>
          <span class="start-text">${escapeHtml(t('START MISSION »'))}</span>
        </span>
        <span class="start-glow" aria-hidden="true"></span>
      </button>
    `;
  }
  return `
    <button type="button" class="brief-start-btn is-locked" disabled>
      <span class="start-text">${escapeHtml(t('LOCKED'))}</span>
      <small class="locked-sub">${escapeHtml(t('Pass Sector {n}', { n: selected.number - 1 }))}</small>
    </button>
  `;
}

function renderNavTrack(completed, currentChapterIdx, expandedRegions, selectedId) {
  const parts = [];
  for (let i = 0; i <= currentChapterIdx; i++) {
    const ch = CAMPAIGN_CHAPTERS[i];
    const isCompletedChapter = ch.missions.every((m) => Boolean(completed[m.id]));
    const isCurrent = i === currentChapterIdx;
    const isExpanded = isCurrent || expandedRegions.has(ch.id);

    if (isCompletedChapter && !isExpanded) {
      const hasSelected = ch.missions.some((m) => m.id === selectedId);
      parts.push(`
        <button
          type="button"
          class="campaign-region-chip is-completed${hasSelected ? ' has-selected' : ''}"
          style="--region-accent:${ch.color};"
          data-action="toggle-campaign-region"
          data-region="${ch.id}"
          aria-expanded="false"
        ><span>✓ ${escapeHtml(t(ch.name))}</span><span class="region-chip-count">${ch.missions.length}/${ch.missions.length}</span><span class="region-toggle-chevron" aria-hidden="true">▸</span></button>
      `);
      continue;
    }

    const buttonsHtml = ch.missions
      .map((m) => {
        const status = getMissionStatus(m, completed);
        const num = String(m.number).padStart(2, '0');
        const nameText = t(m.name);
        const isSelected = m.id === selectedId;
        const statusLabel =
          status === 'completed' ? t('completed') : status === 'available' ? t('available') : t('locked');
        const label = `${num}. ${nameText}`;
        return `
          <button
            type="button"
            class="campaign-mission-btn is-${status}${isSelected ? ' is-selected' : ''}"
            style="--region-accent:${ch.color};"
            data-action="select-campaign-mission"
            data-mission="${m.id}"
            aria-pressed="${isSelected}"
            aria-label="${escapeHtml(t('Mission {n}: {name}. {status}.', { n: m.number, name: nameText, status: statusLabel }))}"
            title="${escapeHtml(label)}"
          >${status === 'available' ? '<span class="nav-pulse" aria-hidden="true"></span>' : ''}${NAV_ICONS[status]}<span class="nav-num">${num}</span></button>
        `;
      })
      .join('');

    const regionHeader = isCompletedChapter
      ? `<button type="button" class="campaign-region-label is-collapsible" style="--region-accent:${ch.color};" data-action="toggle-campaign-region" data-region="${ch.id}" aria-expanded="true"><span>✓ ${escapeHtml(t(ch.name))}</span><span class="region-toggle-chevron" aria-hidden="true">▾</span></button>`
      : `<span class="campaign-region-label" style="--region-accent:${ch.color};">${escapeHtml(t(ch.name))}</span>`;

    parts.push(`
      <div class="campaign-region-group" style="--region-accent:${ch.color};">
        ${regionHeader}
        <div class="campaign-region-missions">${buttonsHtml}</div>
      </div>
    `);
  }

  if (!areAllRegionsCompleted(completed) && currentChapterIdx < CAMPAIGN_CHAPTERS.length - 1) {
    const nextCh = CAMPAIGN_CHAPTERS[currentChapterIdx + 1];
    parts.push(`
      <span class="campaign-next-region" aria-disabled="true">
        ${NAV_ICONS.locked}
        <span>${escapeHtml(t('Next: {region} · {n}/7', { region: t(nextCh.name), n: currentChapterIdx + 2 }))}</span>
      </span>
    `);
  }

  return parts.join('');
}

function syncCampaignPage(completedMissions, selectedId, expandedRegions) {
  const currentChapterIdx = getCurrentChapterIndex(completedMissions);
  const visible = getVisibleMissions(completedMissions, currentChapterIdx);
  let selected = visible.find((m) => m.id === selectedId);
  if (!selected) {
    const fallbackId = getNextPlayableMissionId(completedMissions);
    selected = visible.find((m) => m.id === fallbackId) || visible[0];
  }
  selectedId = selected.id;

  const track = document.querySelector('.campaign-nav-track');
  if (track) {
    track.innerHTML = renderNavTrack(completedMissions, currentChapterIdx, expandedRegions, selectedId);
  }

  const selIdx = visible.findIndex((m) => m.id === selectedId);
  const prevBtn = document.querySelector('[data-action="prev-campaign-mission"]');
  const nextBtn = document.querySelector('[data-action="next-campaign-mission"]');
  if (prevBtn) prevBtn.disabled = selIdx <= 0;
  if (nextBtn) nextBtn.disabled = selIdx < 0 || selIdx >= visible.length - 1;

  const chapter = CAMPAIGN_CHAPTERS.find((c) => c.id === selected.chapterId) || CAMPAIGN_CHAPTERS[0];
  const status = getMissionStatus(selected, completedMissions);
  const isClassified = status === 'locked';
  const playable = status !== 'locked' && selected.status === 'available';

  const workspace = document.querySelector('.campaign-workspace');
  if (workspace) workspace.style.setProperty('--region-accent', chapter.color);

  const mapCard = document.querySelector('[data-region-map-unified]');
  if (mapCard) {
    let views = {};
    let regionIsos = {};
    try {
      views = JSON.parse(mapCard.dataset.views || '{}');
      regionIsos = JSON.parse(mapCard.dataset.regionIsos || '{}');
    } catch {
      // ignore malformed JSON
    }

    const isEurope = mapViewMode === 'europe';
    mapCard.classList.toggle('is-europe-view', isEurope);

    for (const viewBtn of mapCard.querySelectorAll('[data-action="set-map-view"]')) {
      const isActive = viewBtn.dataset.view === mapViewMode;
      viewBtn.classList.toggle('is-active', isActive);
      viewBtn.setAttribute('aria-pressed', String(isActive));
    }

    const statusByMission = new Map();
    const missionChapterIdx = new Map();
    CAMPAIGN_CHAPTERS.forEach((ch, idx) => {
      for (const m of ch.missions) {
        statusByMission.set(m.id, getMissionStatus(m, completedMissions));
        missionChapterIdx.set(m.id, idx);
      }
    });

    const regionNameEl = mapCard.querySelector('[data-map-region-name]');
    if (regionNameEl) {
      regionNameEl.textContent = isEurope
        ? t('Europe').toUpperCase()
        : t(chapter.name).toUpperCase();
    }

    const progressEl = mapCard.querySelector('[data-map-progress]');
    if (progressEl) {
      if (isEurope) {
        const totalDone = CAMPAIGN_MISSIONS.filter((m) => Boolean(completedMissions[m.id])).length;
        progressEl.textContent = `${totalDone}/${CAMPAIGN_MISSIONS.length}`;
      } else {
        const chDone = chapter.missions.filter((m) => Boolean(completedMissions[m.id])).length;
        const firstNum = String(chapter.missions[0]?.number || 1).padStart(2, '0');
        const lastNum = String(chapter.missions[chapter.missions.length - 1]?.number || 1).padStart(2, '0');
        progressEl.textContent = `${firstNum}–${lastNum} · ${chDone}/${chapter.missions.length}`;
      }
    }

    const activeIsos = new Set(regionIsos[chapter.id] || []);
    const unlockedChapterIds = new Set(
      CAMPAIGN_CHAPTERS.slice(0, currentChapterIdx + 1).map((c) => c.id)
    );

    for (const countryEl of mapCard.querySelectorAll('.region-map-country')) {
      const iso = countryEl.dataset.iso;
      const chId = countryEl.dataset.chapter;
      countryEl.classList.toggle('is-active-region', activeIsos.has(iso));
      countryEl.classList.toggle('is-unlocked-region', Boolean(chId && unlockedChapterIds.has(chId)));
    }

    const nextPlayableId = getNextPlayableMissionId(completedMissions);

    for (const routeEl of mapCard.querySelectorAll('.region-map-route')) {
      const fromId = routeEl.dataset.routeFrom;
      const toId = routeEl.dataset.routeTo;
      const fromCompleted = Boolean(completedMissions[fromId]);
      const toCompleted = Boolean(completedMissions[toId]);
      const isCompleted = fromCompleted && toCompleted;
      const isActive = !isCompleted && fromCompleted && toId === nextPlayableId;
      routeEl.classList.toggle('is-completed', isCompleted);
      routeEl.classList.toggle('is-active', isActive);
      routeEl.classList.toggle('is-locked', !isCompleted && !isActive);
    }

    const missionById = new Map(CAMPAIGN_MISSIONS.map((m) => [m.id, m]));
    let selectedMarkerEl = null;

    for (const markerEl of mapCard.querySelectorAll('.region-map-marker')) {
      const missionId = markerEl.dataset.mission;
      const m = missionById.get(missionId);
      if (!m) continue;
      const mStatus = statusByMission.get(missionId) || 'locked';
      const isCompleted = Boolean(completedMissions[missionId]);
      const isCurrentFrontier = !isCompleted && missionId === nextPlayableId;
      const isDimmedUncompleted = !isCompleted && !isCurrentFrontier;
      const isSelected = missionId === selected.id;
      if (isSelected) selectedMarkerEl = markerEl;
      const chIdx = missionChapterIdx.get(missionId) ?? 0;
      const isFutureRegion = chIdx > currentChapterIdx;

      markerEl.hidden = !isEurope && m.chapterId !== chapter.id;
      markerEl.disabled = isFutureRegion;
      markerEl.classList.toggle('is-completed', isCompleted);
      markerEl.classList.toggle('is-available', isCurrentFrontier);
      markerEl.classList.toggle('is-locked', isDimmedUncompleted);
      markerEl.classList.toggle('is-future-region', isFutureRegion);
      markerEl.classList.toggle('is-selected', isSelected);
      markerEl.setAttribute('aria-pressed', String(isSelected));

      const nameText = t(m.name);
      const statusLabel = isCompleted
        ? t('completed')
        : isCurrentFrontier
          ? t('available')
          : t('locked');
      markerEl.setAttribute(
        'aria-label',
        t('Mission {n}: {name}. {status}.', { n: m.number, name: nameText, status: statusLabel })
      );

      const tooltipEl = markerEl.querySelector('.region-map-tooltip');
      if (tooltipEl) {
        tooltipEl.textContent = `${String(m.number).padStart(2, '0')} · ${nameText}`;
      }
    }

    const modeEl = mapCard.querySelector('[data-map-mode]');
    if (modeEl) {
      const modeKey = selectedMarkerEl?.dataset.gameMode || 'extermination';
      modeEl.textContent = t(GAME_MODE_LABELS[modeKey] || 'Extermination');
    }

    const diffEl = mapCard.querySelector('[data-map-difficulty]');
    if (diffEl) {
      const isBoss = selectedMarkerEl?.dataset.boss === 'true';
      diffEl.classList.toggle('is-boss', isBoss);
      diffEl.textContent = t(selected.difficulty);
    }

    const sectorProgEl = mapCard.querySelector('[data-map-sector-progress]');
    if (sectorProgEl) {
      sectorProgEl.textContent = t('Sector {n}/{total}', {
        n: String(selected.number).padStart(2, '0'),
        total: CAMPAIGN_MISSIONS.length,
      });
    }

    const targetVb = isEurope ? views.europe : views[chapter.id] || views.italy;
    animateMapViewBox(mapCard, targetVb, !currentViewBox);
  }

  const reconSquare = document.querySelector('.campaign-recon-square');
  const reconImg = document.querySelector('.campaign-recon-img');
  const classifiedSub = document.querySelector('.campaign-classified-sub');

  if (reconSquare) {
    reconSquare.classList.toggle('is-classified', isClassified);
    if (isClassified) {
      reconSquare.classList.remove('is-missing-img');
      if (reconImg) reconImg.removeAttribute('src');
      if (classifiedSub) {
        classifiedSub.textContent = t('Pass Sector {n} to unlock recon imagery', { n: selected.number - 1 });
      }
    } else {
      const imgPrefix = /^\/(es|pt-br|de|fr|ja|ko|pl)(\/|$)/i.test(location.pathname) ? '../' : './';
      const numStr = String(selected.number).padStart(2, '0');
      const targetSrc = `${imgPrefix}images/campaign/mission-${numStr}.webp`;
      const reconSectorTag = reconSquare.querySelector('[data-recon-sector]');
      if (reconSectorTag) reconSectorTag.textContent = `SEC-${numStr}`;
      if (reconImg) {
        reconSquare.classList.add('is-missing-img');
        reconImg.onload = () => {
          reconSquare.classList.toggle('is-missing-img', reconImg.naturalWidth === 0);
        };
        reconImg.onerror = () => {
          reconSquare.classList.add('is-missing-img');
        };
        reconImg.src = targetSrc;
        reconImg.alt = `${t(selected.name)} — ${t('Reconnaissance map')}`;
        if (reconImg.complete && reconImg.naturalWidth > 0) {
          reconSquare.classList.remove('is-missing-img');
        }
      }
    }
  }

  const titleEl = document.querySelector('.campaign-brief-title');
  if (titleEl) titleEl.textContent = t(selected.name);
  const objEl = document.querySelector('.campaign-brief-objective');
  if (objEl) objEl.textContent = t(selected.objective);

  const briefDetails = document.querySelector('.campaign-brief-details');
  const situationBlock = document.querySelector('[data-mission-situation]');
  const briefClassified = document.querySelector('.campaign-brief-classified');
  if (briefDetails) briefDetails.hidden = isClassified;
  if (situationBlock) situationBlock.hidden = isClassified;
  if (briefClassified) {
    briefClassified.hidden = !isClassified;
    if (isClassified) {
      briefClassified.textContent = t('Complete Sector {n} to decrypt tactical briefing and enemy roster.', {
        n: selected.number - 1,
      });
    }
  }

  if (!isClassified) {
    const textEl = document.querySelector('.campaign-brief-text');
    if (textEl) textEl.textContent = t(selected.briefing);
    const layoutEl = document.querySelector('.campaign-brief-layout');
    if (layoutEl) layoutEl.textContent = t(selected.layout);
    const rosterEl = document.querySelector('.campaign-roster-chips');
    if (rosterEl) {
      rosterEl.innerHTML = aggregateRoster(selected.enemyRoster)
        .map(([type, count]) => {
          const { name, anchor } = getEnemyDisplayInfo(type);
          const href = `${pageUrl('enemies')}#${encodeURIComponent(anchor)}`;
          const bossAttr = String(type || '').toUpperCase().startsWith('BOSS_') ? ' data-boss="true"' : '';
          return `<a class="campaign-roster-chip" href="${escapeHtml(href)}"${bossAttr}><span class="campaign-roster-name">${escapeHtml(t(name))}</span><span class="campaign-roster-count">×${count}</span></a>`;
        })
        .join('');
    }
  }

  const actionBlock = document.querySelector('.campaign-brief-actions');
  if (actionBlock) actionBlock.innerHTML = renderActionHtml(selected, status, playable);

  return selectedId;
}

const root = document.getElementById('root');
const playerSave = loadPlayerSave();
const completedMissions = playerSave?.completedMissions || {};
const currentChapterIdx = getCurrentChapterIndex(completedMissions);
const visibleMissions = getVisibleMissions(completedMissions, currentChapterIdx);
const expandedRegions = new Set([CAMPAIGN_CHAPTERS[currentChapterIdx].id]);

const urlMission = new URLSearchParams(location.search).get('mission');
const initialMission = visibleMissions.find((m) => m.id === urlMission);
let selectedMissionId = initialMission ? initialMission.id : getNextPlayableMissionId(completedMissions);

if (initialMission) {
  const ch = CAMPAIGN_CHAPTERS.find((c) => c.id === initialMission.chapterId);
  if (ch) expandedRegions.add(ch.id);
}

if (root) {
  attachSettingsModal(root);
  mountDifficultySelectors(root);
  renderChallengeBannerIfPresent({
    container: root.querySelector('main') || root,
    pageHint: 'campaign',
    onAccept: (challenge) => {
      const targetId = isCampaignMissionUnlocked(challenge.missionId, completedMissions)
        ? challenge.missionId
        : selectedMissionId;
      location.href = battlefieldUrl(targetId);
    },
  });

  const preloadMissionAssets = (missionId) => {
    const mission = CAMPAIGN_MISSIONS.find((m) => m.id === missionId);
    if (!mission || getMissionStatus(mission, completedMissions) === 'locked') return;
    preloadBattlefieldAssets(getCampaignMissionAssets(mission));
  };

  selectedMissionId = syncCampaignPage(completedMissions, selectedMissionId, expandedRegions);
  document.documentElement.classList.remove('campaign-hydrating');
  syncMissionUrl(selectedMissionId);
  preloadBattlefieldAssets(getCoreAssets({ includeTerrain: true }));
  preloadMissionAssets(selectedMissionId);

  const selectMission = (missionId) => {
    if (!missionId || !visibleMissions.some((m) => m.id === missionId)) return;
    selectedMissionId = syncCampaignPage(completedMissions, missionId, expandedRegions);
    syncMissionUrl(selectedMissionId);
    preloadMissionAssets(selectedMissionId);
  };

  const stepMission = (delta) => {
    const idx = visibleMissions.findIndex((m) => m.id === selectedMissionId);
    if (idx < 0) return;
    const next = visibleMissions[idx + delta];
    if (next) selectMission(next.id);
  };

  root.addEventListener('click', (e) => {
    const countryEl = e.target.closest('.region-map-country.is-unlocked-region[data-chapter]');
    if (countryEl && mapViewMode === 'europe') {
      const ch = CAMPAIGN_CHAPTERS.find((c) => c.id === countryEl.dataset.chapter);
      if (ch) {
        const target =
          ch.missions.find((m) => !completedMissions[m.id] && isCampaignMissionUnlocked(m.id, completedMissions)) ||
          ch.missions[0];
        if (target) {
          mapViewMode = 'region';
          selectMission(target.id);
          return;
        }
      }
    }

    const btn = e.target.closest('[data-action]');
    if (!btn) return;
    const action = btn.getAttribute('data-action');

    switch (action) {
      case 'set-map-view':
        mapViewMode = btn.dataset.view === 'europe' ? 'europe' : 'region';
        syncCampaignPage(completedMissions, selectedMissionId, expandedRegions);
        break;
      case 'select-campaign-mission':
        selectMission(btn.dataset.mission);
        break;
      case 'prev-campaign-mission':
        stepMission(-1);
        break;
      case 'next-campaign-mission':
        stepMission(1);
        break;
      case 'toggle-campaign-region': {
        const regionId = btn.dataset.region;
        if (!regionId) break;
        if (expandedRegions.has(regionId)) expandedRegions.delete(regionId);
        else expandedRegions.add(regionId);
        syncCampaignPage(completedMissions, selectedMissionId, expandedRegions);
        break;
      }
      case 'start-campaign-mission': {
        const missionId = btn.dataset.mission || selectedMissionId;
        const mission = CAMPAIGN_MISSIONS.find(
          (item) => item.id === missionId && item.status === 'available'
        );
        if (mission && isCampaignMissionUnlocked(mission.id, completedMissions)) {
          location.href = battlefieldUrl(mission.id);
        }
        break;
      }
    }
  });

  document.addEventListener('keydown', (e) => {
    if (e.altKey || e.ctrlKey || e.metaKey) return;
    const tag = e.target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      stepMission(-1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      stepMission(1);
    }
  });
}
