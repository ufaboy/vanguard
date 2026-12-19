import { AIR_SUPPORT, POWERUP, getMaxMissileAmmo } from '../game/constants.js';
import { isAirStrikeVariantUnlocked } from '../sim/medals.js';
import { renderPowerUpBadgeSvg } from '../game/icons.js';
import { GameStatus } from '../game/types.js';
import { formatNumber, t } from '../i18n/index.js';
import { escapeHtml, setHidden, setHtml } from './dom-helpers.js';
import { renderModuleBars, renderTankSilhouette } from './tank-silhouette.js';

export function renderBattlefieldHud({
  state,
  hud,
  upgrades,
  currentSector,
  cameraLabels,
  hpPercent,
  isLowHp,
}) {
  const topTelemetry = document.getElementById('top-telemetry');
  const topCompass = document.getElementById('top-compass');
  const mineProximityHud = document.getElementById('mine-proximity-hud');
  const topControls = document.getElementById('top-controls');
  const atgmPip = document.getElementById('atgm-pip-hud');
  const bossBanner = document.getElementById('boss-banner');
  const helicopterBanner = document.getElementById('helicopter-banner');
  const targetBadge = document.getElementById('target-badge');
  const statusToast = document.getElementById('status-toast');
  const modifiersStrip = document.getElementById('modifiers-strip');
  const ecmVignette = document.getElementById('ecm-vignette');
  const garagePrompt = document.getElementById('garage-prompt');
  const bottomHud = document.getElementById('bottom-hud');

  // 1. Top-Left Telemetry (Compact Sector Strip)
  const turretAzimuthDeg =
    ((Math.round((-(hud.playerTurretAngle || 0) * 180) / Math.PI + 180) % 360) + 360) % 360;

  if (topTelemetry) {
    const totalHostiles = Math.max(0, hud.totalEnemiesInSector || 0);
    const remainingHostiles = Math.max(0, hud.enemiesRemaining || 0);
    const citadelMax = hud.enemyBaseAlive ? Math.max(1, hud.enemyBaseMaxHp || 1) : 0;
    const citadelHp = hud.enemyBaseAlive ? Math.max(0, Math.ceil(hud.enemyBaseHp || 0)) : 0;
    const telemetryKey = `${currentSector.id}|${currentSector.code}|${currentSector.gameMode}|${currentSector.contractId || ''}|${remainingHostiles}/${totalHostiles}|${hud.activeFactories}|${hud.credits ?? 0}|${hud.enemyBaseAlive ? `${citadelHp}/${citadelMax}` : ''}`;
    if (topTelemetry.__telemetryKey !== telemetryKey) {
      topTelemetry.__telemetryKey = telemetryKey;
      const hostilesPct = totalHostiles > 0
        ? Math.max(0, Math.min(100, (remainingHostiles / totalHostiles) * 100))
        : 0;
      const creditsFormatted = formatNumber(hud.credits ?? 0);

      let enemyCitadelHtml = '';
      if (hud.enemyBaseAlive) {
        const citadelPct = Math.max(0, Math.min(100, (citadelHp / citadelMax) * 100));
        enemyCitadelHtml = `
        <div class="hud-sector-stat is-citadel">
          <span class="hud-label">${t('CITADEL')}</span>
          <div class="hud-sector-val text-red-400">${citadelHp}<small>/${citadelMax}</small></div>
          <div class="hud-sector-bar" aria-hidden="true"><span class="bg-red-400" style="width:${citadelPct.toFixed(1)}%"></span></div>
        </div>
      `;
      }

      const isCampaignSector =
        currentSector.gameMode !== 'contract' &&
        currentSector.gameMode !== 'survival' &&
        !currentSector.contractId;
      const sectorTitle = currentSector.isCustomMap
        ? escapeHtml(currentSector.name || t('Untitled map'))
        : isCampaignSector
        ? t('MISSION {n}', { n: String(currentSector.id).padStart(2, '0') })
        : `${t(currentSector.code)} · ${t(currentSector.name)}`;

      setHtml(topTelemetry, `
      <div class="hud-card hud-sector-strip">
        <div class="hud-sector-head">
          <span class="hud-sector-pip" aria-hidden="true"></span>
          <strong>${sectorTitle}</strong>
        </div>
        <div class="hud-sector-metrics">
          <div class="hud-sector-stat">
            <span class="hud-label">${t('HOSTILES')}</span>
            <div class="hud-sector-val text-emerald-400">${remainingHostiles}<small>/${totalHostiles}</small></div>
            <div class="hud-sector-bar" aria-hidden="true"><span class="bg-emerald-400" style="width:${hostilesPct.toFixed(1)}%"></span></div>
          </div>
          <div class="hud-sector-stat">
            <span class="hud-label">${t('CREDITS')}</span>
            <div class="hud-sector-val text-emerald-400">$${creditsFormatted}</div>
          </div>
          ${enemyCitadelHtml}
          ${hud.activeFactories ? `<div class="hud-sector-stat">
            <span class="hud-label">${t('FACTORIES')}</span>
            <div class="hud-sector-val text-red-400">${hud.activeFactories}</div>
          </div>` : ''}
        </div>
      </div>
    `);
    }
  }

  // 1b. Top-Center Live Compass (quantized to 2° steps to avoid redundant DOM rebuilds)
  if (topCompass) {
    const compassHeading = Math.round(turretAzimuthDeg / 2) * 2;
    if (topCompass.__compassHeading !== compassHeading) {
      topCompass.__compassHeading = compassHeading;
      const compassLabels = { 0: t('N'), 45: t('NE'), 90: t('E'), 135: t('SE'), 180: t('S'), 225: t('SW'), 270: t('W'), 315: t('NW') };
      const ticks = [];
      for (let offset = -75; offset <= 75; offset += 15) {
        const snapped = Math.round((compassHeading + offset) / 15) * 15;
        const deg = ((snapped % 360) + 360) % 360;
        const diff = snapped - compassHeading;
        const pct = 50 + (diff / 150) * 100;
        if (pct < 4 || pct > 96) continue;
        const lbl = compassLabels[deg] || (deg % 30 === 0 ? String(deg).padStart(3, '0') : '');
        const isCard = Boolean(compassLabels[deg]);
        const isNorth = deg === 0;
        ticks.push(
          `<span class="hud-compass-tick${isCard ? ' is-cardinal' : ''}${isNorth ? ' is-north' : ''}" style="left:${pct.toFixed(1)}%">${lbl || '&nbsp;'}<i></i></span>`
        );
      }
      setHtml(
        topCompass,
        `<div class="hud-card hud-compass"><div class="hud-compass-track">${ticks.join('')}</div><span class="hud-compass-pointer"></span></div>`
      );
    }
  }

  // 2. Top-Right Compact Utility Controls
  if (topControls) {
    const controlsKey = `${state.cameraPreset}|${Boolean(state.missileFpvEnabled)}|${Boolean(state.soundEnabled)}|${hud.status}`;
    if (topControls.__controlsKey !== controlsKey) {
      topControls.__controlsKey = controlsKey;
      const cameraModeLabel = t(cameraLabels[state.cameraPreset]);
      const pauseBtnHtml =
        hud.status === GameStatus.PLAYING || hud.status === GameStatus.PAUSED
          ? `<button
              type="button"
              data-action="toggle-pause"
              aria-pressed="${hud.status === GameStatus.PAUSED}"
              class="hud-util-btn is-amber${hud.status === GameStatus.PAUSED ? ' is-active-amber' : ''}"
              title="${t('Pause [ESC / P]')}"
              aria-label="${t('Pause [ESC / P]')}"
            >
              ${
                hud.status === GameStatus.PAUSED
                  ? `<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true">
                      <path d="M8 5.5v13l10.5-6.5L8 5.5z"/>
                    </svg>`
                  : `<svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor" aria-hidden="true">
                      <rect x="6" y="5" width="4" height="14" rx="1"/>
                      <rect x="14" y="5" width="4" height="14" rx="1"/>
                    </svg>`
              }
              <span class="hud-util-key" aria-hidden="true">P</span>
            </button>`
          : '';

      setHtml(topControls, `
      <div class="hud-card hud-util-row" role="toolbar">
        <button
          type="button"
          data-action="rotate-camera"
          data-dir="-1"
          class="hud-util-btn"
          title="${t('Rotate Camera Left 90° [Q]')}"
          aria-label="${t('Rotate Camera Left 90° [Q]')}"
        >
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M3 12a9 9 0 1 0 3-6.7L3 8"/>
            <path d="M3 3v5h5"/>
          </svg>
          <span class="hud-util-key" aria-hidden="true">Q</span>
        </button>

        <button
          type="button"
          data-action="cycle-camera"
          class="hud-util-btn is-amber"
          title="${t('Cycle Camera Angle [C]')} · ${cameraModeLabel}"
          aria-label="${t('Cycle Camera Angle [C]')}: ${cameraModeLabel}"
        >
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M14.5 4h-5L7 7H4a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2V9a2 2 0 0 0-2-2h-3l-2.5-3z"/>
            <circle cx="12" cy="13" r="3.25"/>
          </svg>
          <span class="hud-util-key" aria-hidden="true">C</span>
        </button>

        <button
          type="button"
          data-action="rotate-camera"
          data-dir="1"
          class="hud-util-btn"
          title="${t('Rotate Camera Right 90° [E]')}"
          aria-label="${t('Rotate Camera Right 90° [E]')}"
        >
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M21 12a9 9 0 1 1-3-6.7L21 8"/>
            <path d="M21 3v5h-5"/>
          </svg>
          <span class="hud-util-key" aria-hidden="true">E</span>
        </button>

        <span class="hud-util-sep" aria-hidden="true"></span>

        <button
          type="button"
          data-action="toggle-missile-fpv"
          aria-pressed="${Boolean(state.missileFpvEnabled)}"
          class="hud-util-btn${state.missileFpvEnabled ? ' is-active-cyan' : ''}"
          title="${t('Tactical Camera Feed [V]')}"
          aria-label="${t('Tactical Camera Feed [V]')}"
        >
          <svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <circle cx="12" cy="12" r="7"/>
            <circle cx="12" cy="12" r="2.2" fill="currentColor" stroke="none"/>
            <path d="M12 2v3M12 19v3M2 12h3M19 12h3"/>
          </svg>
          <span class="hud-util-key" aria-hidden="true">V</span>
        </button>

        <span class="hud-util-sep" aria-hidden="true"></span>

        <button
          type="button"
          data-action="toggle-sound"
          aria-pressed="${state.soundEnabled}"
          class="hud-util-btn${state.soundEnabled ? '' : ' is-muted'}"
          title="${t('Toggle Combat Audio')}"
          aria-label="${t('Toggle Combat Audio')}"
        >
          ${
            state.soundEnabled
              ? `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" fill-opacity="0.22"/>
                  <path d="M15.54 8.46a5 5 0 0 1 0 7.07"/>
                  <path d="M19.07 4.93a10 10 0 0 1 0 14.14"/>
                </svg>`
              : `<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                  <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" fill-opacity="0.22"/>
                  <line x1="22" y1="9" x2="16" y2="15"/>
                  <line x1="16" y1="9" x2="22" y2="15"/>
                </svg>`
          }
        </button>

        ${pauseBtnHtml}
      </div>
    `);
    }
  }

  // 2b. Tactical PiP Monitor (shown/positioned on desktop by TacticalPipController)
  if (atgmPip && !atgmPip.__rendered) {
    atgmPip.__rendered = true;
    setHtml(atgmPip, `
      <div class="atgm-pip-frame">
        <div class="atgm-pip-viewport">
          <div class="atgm-pip-scanlines" aria-hidden="true"></div>
          <div class="atgm-pip-vignette" aria-hidden="true"></div>
          <div class="atgm-pip-corners" aria-hidden="true">
            <span class="atgm-pip-corner tl"></span>
            <span class="atgm-pip-corner tr"></span>
            <span class="atgm-pip-corner bl"></span>
            <span class="atgm-pip-corner br"></span>
          </div>
          <div class="atgm-pip-targets" aria-hidden="true"></div>
          <svg class="atgm-pip-reticle" viewBox="0 0 64 64" fill="none" aria-hidden="true">
            <circle cx="32" cy="32" r="14" stroke="currentColor" stroke-width="1.25" stroke-opacity="0.7" stroke-dasharray="4 3"/>
            <path d="M32 6v10M32 48v10M6 32h10M48 32h10" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/>
            <circle cx="32" cy="32" r="1.8" fill="currentColor"/>
          </svg>
          <svg class="atgm-pip-reticle-gunship" viewBox="0 0 80 80" fill="none" aria-hidden="true">
            <path d="M22 22h10M22 22v10M58 22H48M58 22v10M22 58h10M22 58V48M58 58H48M58 58V48" stroke="currentColor" stroke-width="1.6" stroke-linecap="square"/>
            <path d="M40 12v14M40 54v14M12 40h14M54 40h14" stroke="currentColor" stroke-width="1.4" stroke-opacity="0.85"/>
            <circle cx="40" cy="40" r="2" fill="currentColor"/>
          </svg>
          <div class="atgm-pip-header">
            <span class="atgm-pip-title"><i class="atgm-pip-dot" aria-hidden="true"></i><span class="atgm-pip-title-text">${t('ATGM SEEKER')}</span></span>
            <span class="atgm-pip-badge">${t('LIVE')}</span>
          </div>
          <div class="atgm-pip-battery" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="100">
            <span class="atgm-pip-battery-body">
              <span class="atgm-pip-battery-fill" data-pip-battery-fill style="width:100%"></span>
            </span>
            <span class="atgm-pip-battery-cap"></span>
          </div>
        </div>
      </div>
    `);
  }

  // 3. Boss Condition Banner
  if (bossBanner) {
    const fleet = (hud.ships || []).filter(s => s.boss).map(({ boss, displayName, apsCharges, apsMaxCharges, phase }) => {
      const status = part => part.hp ? (part.enabled ? '● ' : '○ ') + Math.ceil(part.hp) : '×';
      return `<div class="text-xs font-mono font-bold">
        <div class="flex justify-between gap-2 text-red-400">
          <span>⚠ ${escapeHtml(displayName || t('Corvette'))}</span>
          <span>${Math.ceil(boss.hp)}/${boss.maxHp}</span>
        </div>
        <div class="w-full h-1.5 bg-slate-800 rounded overflow-hidden">
          <div class="h-full bg-red-500" style="width:${100 * boss.hp / boss.maxHp}%"></div>
        </div>
        <div class="flex justify-between text-slate-300">
          <span>${t('Bow')} ${status(boss.turrets.bow)}</span>
          <span class="text-cyan-300">${['I','II','III','IV'][phase]} · ${t('APS')} ${apsCharges}/${apsMaxCharges}</span>
          <span>${t('Stern')} ${status(boss.turrets.aft)}</span>
        </div>
      </div>`;
    }).join('');
    if (hud.bossActive) {
      setHidden(bossBanner, false);
      const cond = hud.bossCondition || 'INTACT';
      const condColor =
        cond === 'CRITICAL'
          ? 'text-red-400'
          : cond === 'DAMAGED'
          ? 'text-amber-400'
          : 'text-emerald-400';
      const hpPct = Math.max(0, Math.min(100, (hud.bossHp / Math.max(1, hud.bossMaxHp)) * 100));
      const shieldActive = (hud.bossPhaseShield || 0) > 0;
      const barColor = shieldActive
        ? 'bg-sky-400'
        : cond === 'CRITICAL'
        ? 'bg-red-500'
        : cond === 'DAMAGED'
        ? 'bg-amber-400'
        : 'bg-emerald-500';
      const phaseLabel = hud.bossPhaseLabel || 'PHASE 1';
      const phaseBadgeClass =
        phaseLabel === 'OVERLOAD'
          ? 'bg-red-500/20 text-red-300 border-red-500/60'
          : phaseLabel === 'PHASE 2'
          ? 'bg-amber-500/20 text-amber-300 border-amber-500/60'
          : 'bg-slate-800 text-slate-300 border-slate-600/70';
      const apsMax = hud.bossApsMaxCharges || 0;
      const apsCur = hud.bossApsCharges || 0;
      const apsPips = apsMax > 0
        ? Array.from({ length: apsMax }, (_, idx) =>
            idx < apsCur
              ? '<span class="text-cyan-400">●</span>'
              : '<span class="text-slate-600">○</span>'
          ).join('')
        : '';
      setHtml(bossBanner, fleet + `
        <div class="flex flex-col gap-1.5 text-xs font-mono uppercase tracking-wider">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-2 text-red-400 font-bold">
              <span>⚠ ${hud.bossName}</span>
              <span class="px-1.5 py-0.5 text-[10px] rounded border ${phaseBadgeClass}">${t(phaseLabel)}</span>
            </div>
            <span class="font-bold ${condColor}">
              ${t(cond)}${hud.aiDebugMode ? ` (${hud.bossHp}/${hud.bossMaxHp} HP)` : ''}
            </span>
          </div>
          <div class="w-full h-1.5 bg-slate-800 rounded overflow-hidden">
            <div class="h-full ${barColor} transition-all duration-150" style="width: ${hpPct.toFixed(1)}%"></div>
          </div>
          <div class="flex items-center justify-between text-[10px] text-slate-400">
            <span>${t(hud.bossTitle)}</span>
            <div class="flex items-center gap-3">
              ${shieldActive ? `<span class="text-sky-300 font-bold">${t('SHIELD {sec}s', { sec: hud.bossPhaseShield.toFixed(1) })}</span>` : ''}
              ${apsMax > 0 ? `<span>APS ${apsPips} <span class="text-cyan-300">${apsCur}/${apsMax}</span></span>` : ''}
            </div>
          </div>
        </div>
      `);
    } else {
      setHidden(bossBanner, !fleet);
      setHtml(bossBanner, fleet);
    }
  }

  // 3a. Enemy Attack Helicopter Air-Threat Badge
  if (helicopterBanner) {
    if (hud.status === GameStatus.PLAYING && hud.helicopterActive) {
      setHidden(helicopterBanner, false);
      const apsCur = hud.helicopterAps || 0;
      const apsMax = hud.helicopterApsMax || 2;
      const hpCur = hud.helicopterHp || 0;
      const hpMax = hud.helicopterMaxHp || 2;
      const apsPips = Array.from({ length: apsMax }, (_, idx) =>
        idx < apsCur ? '<span class="text-cyan-400">●</span>' : '<span class="text-slate-600">○</span>'
      ).join('');
      const hullPips = Array.from({ length: hpMax }, (_, idx) =>
        idx < hpCur ? '<span class="text-red-400">■</span>' : '<span class="text-slate-600">□</span>'
      ).join('');
      setHtml(helicopterBanner, `
        <div class="flex items-center gap-4 text-[11px] font-mono uppercase tracking-wider">
          <span class="text-amber-400 font-bold">✦ ${t('GUNSHIP')}</span>
          <span class="text-slate-300">APS ${apsPips} <span class="text-cyan-300">${apsCur}/${apsMax}</span></span>
          <span class="text-slate-300">${t('HULL')} ${hullPips} <span class="text-red-300">${hpCur}/${hpMax}</span></span>
        </div>
      `);
    } else {
      setHidden(helicopterBanner, true);
    }
  }

  // 3b. Observed Target Condition Badge
  if (targetBadge) {
    if (hud.status === GameStatus.PLAYING && hud.observedTarget) {
      setHidden(targetBadge, false);
      const target = hud.observedTarget;
      const targetName = t(target.name).toUpperCase();
      const condColor =
        target.condition === 'CRITICAL'
          ? 'text-red-400'
          : target.condition === 'DAMAGED'
          ? 'text-amber-400'
          : 'text-emerald-400';
      setHtml(targetBadge, `
        <span class="text-slate-300">${target.isPriority ? t('⌖ PRIORITY TARGET: {name}', { name: targetName }) : t('TARGET: {name}', { name: targetName })}</span>
        <span class="ml-2 font-bold ${condColor}">[${t(target.condition)}]</span>
        ${target.aiState ? `<span class="ml-2 text-purple-300">AI: ${target.aiState.toUpperCase()}</span>` : ''}
        ${target.aiActions ? `<span class="ml-2 text-purple-300">${target.aiActions.move} / ${target.aiActions.shot}</span>` : ''}
      `);
    } else {
      setHidden(targetBadge, true);
    }
  }

  // 4. Status Toast
  if (statusToast) {
    if (hud.statusMessage) {
      setHidden(statusToast, false);
      if (statusToast.textContent !== hud.statusMessage) statusToast.textContent = hud.statusMessage;
    } else {
      setHidden(statusToast, true);
    }
  }

  if (ecmVignette) {
    setHidden(ecmVignette, !(hud.status === GameStatus.PLAYING && Boolean(hud.apsJammed)));
  }

  // 4b. Mine Proximity Detector Widget
  if (mineProximityHud) {
    const prox =
      (hud.status === GameStatus.PLAYING || hud.status === GameStatus.BOSS_INTRO)
        ? hud.mineProximity
        : null;
    if (prox) {
      const tier = prox.tier === 'critical' ? 'critical' : prox.tier === 'near' ? 'near' : 'far';
      const distLabel =
        tier === 'critical'
          ? t('DANGER (<4m)')
          : tier === 'near'
            ? t('NEAR (~4–7m)')
            : t('FAR (~8–10m)');
      const activeBars = tier === 'critical' ? 3 : tier === 'near' ? 2 : 1;
      const proxKey = `${tier}|${distLabel}`;
      if (mineProximityHud.__proxKey !== proxKey) {
        mineProximityHud.__proxKey = proxKey;
        setHtml(
          mineProximityHud,
          `<div class="mine-prox-card mine-prox-${tier}">
            <svg class="mine-prox-icon" viewBox="0 0 24 24" fill="none" aria-hidden="true">
              <circle cx="12" cy="12" r="6" fill="currentColor" fill-opacity="0.22" stroke="currentColor" stroke-width="1.8" />
              <circle cx="12" cy="12" r="2.1" fill="currentColor" />
              <path d="M12 2v3.2M12 18.8V22M2 12h3.2M18.8 12H22M4.9 4.9l2.3 2.3M16.8 16.8l2.3 2.3M19.1 4.9l-2.3 2.3M7.2 16.8l-2.3 2.3" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
            </svg>
            <div class="mine-prox-text">
              <span class="mine-prox-title">${t('MINE PROXIMITY')}</span>
              <span class="mine-prox-dist">${distLabel}</span>
            </div>
            <div class="mine-prox-bars" aria-hidden="true">
              <span class="mine-prox-bar ${activeBars >= 1 ? 'is-on' : ''}"></span>
              <span class="mine-prox-bar ${activeBars >= 2 ? 'is-on' : ''}"></span>
              <span class="mine-prox-bar ${activeBars >= 3 ? 'is-on' : ''}"></span>
            </div>
          </div>`
        );
      }
      setHidden(mineProximityHud, false);
    } else {
      mineProximityHud.__proxKey = '';
      setHidden(mineProximityHud, true);
    }
  }

  // 5. Active Modifiers Strip
  if (modifiersStrip) {
    const items = [];
    if (hud.status === GameStatus.PLAYING) {
      if (hud.apsJammed) {
        items.push(`
          <div class="hud-ecm-pill is-intense">
            <span class="hud-ecm-dot" aria-hidden="true"></span>
            <span>${t('ECM JAMMING: APS & ATGM DISRUPTED')}</span>
          </div>
        `);
      } else if (hud.radarJammed) {
        items.push(`
          <div class="hud-ecm-pill">
            <span class="hud-ecm-dot" aria-hidden="true"></span>
            <span>${t('ECM RADAR INTERFERENCE')}</span>
          </div>
        `);
      }
      if (hud.empTimer > 0) {
        items.push(`
          <div class="bg-cyan-950/95 border border-cyan-500/80 px-3 py-1 rounded flex items-center gap-2 text-xs font-mono text-cyan-200 shadow-lg">
            ${renderPowerUpBadgeSvg(POWERUP.EMP, 26, false)}
            <span>${t('EMP PULSE: HOSTILES STUNNED ({sec}s)', { sec: hud.empTimer.toFixed(1) })}</span>
          </div>
        `);
      }
      const html = items.join('');
      if (modifiersStrip.__stripKey !== html) {
        modifiersStrip.__stripKey = html;
        setHtml(modifiersStrip, html);
      }
    } else if (modifiersStrip.__stripKey !== '') {
      modifiersStrip.__stripKey = '';
      setHtml(modifiersStrip, '');
    }
  }

  // 5b. Prominent Garage Entry Prompt
  if (garagePrompt) {
    const showGaragePrompt =
      (hud.inBaseRepairZone || hud.canRebuildStation) &&
      !state.showUpgradeDrawer &&
      (hud.status === GameStatus.PLAYING || hud.status === GameStatus.BOSS_INTRO);
    if (showGaragePrompt) {
      const promptHtml = `
        <button
          type="button"
          data-action="toggle-upgrades"
          class="pointer-events-auto cursor-pointer flex items-center gap-3 bg-[#0B0F17]/95 hover:bg-teal-950/95 border-2 border-teal-400 px-6 py-3 rounded-md shadow-2xl transition-colors"
        >
          <span class="px-3 py-1 bg-teal-400 text-slate-950 text-xl font-mono font-black rounded leading-none">G</span>
          <span class="text-base sm:text-lg font-mono font-extrabold uppercase tracking-[0.14em] text-teal-200">${hud.canRebuildStation ? t('Rebuild repair station') : t('PRESS [G] TO OPEN GARAGE')}</span>
        </button>
      `;
      if (garagePrompt.__promptKey !== promptHtml) {
        garagePrompt.__promptKey = promptHtml;
        setHtml(garagePrompt, promptHtml);
      }
      setHidden(garagePrompt, false);
    } else {
      setHidden(garagePrompt, true);
    }
  }

  // 6. Bottom Docked Tactical HUD
  if (bottomHud) {
    if (state.hudCollapsed) {
      setHidden(bottomHud, true);
    } else {
      setHidden(bottomHud, false);
      const reloadRemaining = hud.playerFireCooldown || 0;
      const reloadMax = hud.playerMaxFireCooldown || 0.55;
      const reloadPct = reloadRemaining <= 0
        ? 100
        : Math.max(0, Math.min(100, Math.round((1 - reloadRemaining / reloadMax) * 100)));
      const reloadReady = reloadRemaining <= 0;
      const filledReloadSegs = reloadReady ? 8 : Math.max(0, Math.min(8, Math.floor((reloadPct / 100) * 8)));
      const reloadSegsHtml = Array.from(
        { length: 8 },
        (_, idx) => `<span class="${idx < filledReloadSegs ? 'is-filled' : ''}"></span>`
      ).join('');

      const cannonAmmo = hud.cannonAmmo ?? 15;
      const cannonMax = hud.cannonMaxAmmo ?? 15;

      const rk = hud.repairDroneState;
      const rkCharges = rk?.charges ?? 0;
      const rkActive = Boolean(hud.airRepairActive);
      const rkCd = Math.ceil(hud.airRepairCooldown || 0);
      const rkOnCd = !rkActive && rkCd > 0;
      const rkNoHq = hud.baseAlive === false;
      const credits = hud.credits ?? 0;
      const rkDroneCost = AIR_SUPPORT.REPAIR.cost;
      const rkCanDrone = !rkNoHq && rkCharges <= 0 && credits >= rkDroneCost;
      const rkValue = rkNoHq
        ? '—'
        : rkActive
        ? t('FLY')
        : rkOnCd
        ? `${rkCd}s`
        : rkCharges > 0
        ? `${rkCharges}`
        : `$${rkDroneCost}`;
      const rkStateClass = rkNoHq
        ? 'is-empty'
        : rkActive
        ? 'is-channeling animate-pulse'
        : rkOnCd
        ? 'is-cooldown'
        : rkCharges > 0 || rkCanDrone
        ? 'tone-emerald is-ready'
        : 'is-empty';
      const rkIconColor = rkNoHq
        ? '#64748b'
        : rkActive
        ? '#5eead4'
        : rkOnCd
        ? '#fbbf24'
        : rkCharges > 0 || rkCanDrone
        ? '#34d399'
        : '#64748b';
      const rkTitle = rkNoHq
        ? t('Allied HQ destroyed — Repair Drone unavailable [Key 1]')
        : rkCharges > 0
        ? t('Deploy Air Repair Drone ({charges} left) [Key 1]', { charges: rkCharges })
        : t('Call Emergency Air Repair Drone (${cost}) [Key 1]', { cost: rkDroneCost });

      const smokeOwned = Boolean(hud.smokeOwned);
      const smokeCharges = hud.smokeCharges ?? 0;
      const smokeOnCd = smokeOwned && (hud.smokeCooldown || 0) > 0;
      const smokeValue = !smokeOwned
        ? '—'
        : smokeOnCd
        ? `${Math.ceil(hud.smokeCooldown)}s`
        : `${smokeCharges}`;
      const smokeStateClass = !smokeOwned
        ? 'is-empty'
        : smokeOnCd
        ? 'is-cooldown'
        : smokeCharges > 0
        ? 'tone-sky is-ready'
        : 'is-empty';
      const smokeIconColor = !smokeOwned
        ? '#64748b'
        : smokeOnCd
        ? '#fbbf24'
        : smokeCharges > 0
        ? '#38bdf8'
        : '#64748b';
      const smokeTitle = smokeOwned
        ? t('Deploy Aerosol Smoke Screen [Key 2]')
        : t('Install Smoke Screen module in Garage [G]');

      const atgmOwned = Boolean(hud.atgmOwned);
      const atgmJammed = atgmOwned && Boolean(hud.apsJammed);
      const canFireMissile = atgmOwned && !atgmJammed && hud.missileAmmo > 0 && hud.missileCooldown <= 0;
      const missileMax = hud.missileMaxAmmo ?? getMaxMissileAmmo(upgrades.frame);
      const missileStateClass = atgmJammed
        ? 'is-jammed'
        : canFireMissile
        ? 'tone-amber is-ready'
        : 'is-empty';
      const missileValueText = atgmJammed ? t('JAM') : `${hud.missileAmmo}<small>/${missileMax}</small>`;

      const reconOwned = Boolean(hud.reconDroneOwned);
      const reconCd = hud.reconDroneCooldown || 0;
      const reconPhase = hud.reconDronePhase || null;
      const reconDeployed = Boolean(reconPhase);
      const reconActive = reconPhase === 'orbit' && (hud.reconDroneActiveTimer || 0) > 0;
      const reconReady = reconOwned && !reconDeployed && reconCd <= 0;
      const reconValue = !reconOwned
        ? '—'
        : reconPhase === 'approach'
        ? t('FLY')
        : reconActive
        ? `${Math.ceil(hud.reconDroneActiveTimer)}s`
        : reconPhase === 'return'
        ? t('RTB')
        : reconCd > 0
        ? `${Math.ceil(reconCd)}s`
        : t('RDY');
      const reconStateClass = !reconOwned
        ? 'is-empty'
        : reconDeployed || reconCd > 0
        ? 'is-cooldown'
        : 'tone-sky is-ready';
      const reconIconColor = !reconOwned
        ? '#64748b'
        : reconDeployed
        ? '#22d3ee'
        : reconCd > 0
        ? '#fbbf24'
        : '#38bdf8';
      const reconTitle = reconOwned
        ? t('Launch Tactical Recon Drone to cursor [Key 3 / R]')
        : t('Install Tactical Recon Drone in Garage [G]');

      const apsOwned = Boolean(hud.apsOwned);
      const apsTotal = apsOwned ? (hud.apsTotal ?? 0) : 0;
      const apsMax = apsOwned ? (hud.apsMaxAmmo ?? 0) : 0;
      const apsJammed = apsOwned && Boolean(hud.apsJammed);
      const apsReady = apsOwned && apsTotal > 0 && !apsJammed;
      const apsValueText = !apsOwned
        ? t('OFF')
        : apsJammed
        ? t('JAM')
        : apsMax <= 0
        ? t('OFF')
        : `${apsTotal}<small>/${apsMax}</small>`;
      const apsStateClass = !apsOwned
        ? 'is-empty'
        : apsJammed
        ? 'is-jammed'
        : apsReady
        ? 'tone-emerald is-ready'
        : 'is-empty';
      const apsStroke = apsJammed ? '#f87171' : apsReady ? '#4ade80' : '#64748b';
      const apsFill = apsJammed
        ? 'rgba(239, 68, 68, 0.2)'
        : apsReady
        ? 'rgba(74, 222, 128, 0.18)'
        : 'rgba(100, 116, 139, 0.15)';

      if (!bottomHud.__sections) {
        bottomHud.innerHTML =
          '<div class="hud-bottom-left"><div style="display: contents"></div><div class="hud-left-rows"><div class="hud-left-row"><div style="display: contents"></div><div style="display: contents"></div></div><div class="hud-left-row"><div style="display: contents"></div></div></div></div><div class="hud-bottom-center"></div>';
        const leftRoot = bottomHud.children[0];
        const rowsRoot = leftRoot.children[1];
        const topRow = rowsRoot.children[0];
        const botRow = rowsRoot.children[1];
        bottomHud.__sections = [
          leftRoot.children[0],
          topRow.children[0],
          topRow.children[1],
          botRow.children[0],
          bottomHud.children[1],
        ];
      }
      const [silhouetteSlot, hpSlot, weaponSlot, defenseSlot, centerSection] = bottomHud.__sections;
      const activeHpSegs = Math.max(0, Math.min(8, Math.ceil((hpPercent / 100) * 8)));
      const hpSegsHtml = Array.from(
        { length: 8 },
        (_, idx) => `<span class="${idx < activeHpSegs ? 'is-on' : ''}"></span>`
      ).join('');
      const durPart = Object.entries(hud.durability?.components || {})
        .map(([k, d]) => `${k}:${Math.ceil(d / 20)}`)
        .join(',');
      const panelPart = hud.playerArmorPanels
        ? Object.entries(hud.playerArmorPanels)
            .map(([k, p]) => `${k}:${p?.destroyed ? 2 : (p?.integrity ?? 100) < (p?.maxIntegrity || 100) * 0.7 ? 1 : 0}`)
            .join(',')
        : '';
      const modPart = Object.entries(hud.durability?.modules || {})
        .map(([k, d]) => `${k}:${Math.ceil(d / 10)}`)
        .join(',');
      const subKey = `${durPart}|${modPart}|${panelPart}`;
      if (silhouetteSlot.__subKey !== subKey) {
        silhouetteSlot.__subKey = subKey;
        setHtml(silhouetteSlot, `
          <div class="hud-card hud-silhouette-frame">
            <div class="hud-hp-segs${isLowHp ? ' is-low' : ''}" aria-hidden="true">${hpSegsHtml}</div>
            ${renderTankSilhouette(hud)}
            <div class="hud-reload-segs${reloadReady ? ' is-ready' : ''}" aria-hidden="true">${reloadSegsHtml}</div>
            ${renderModuleBars(hud)}
          </div>
        `);
      } else {
        const hpSegsEl = silhouetteSlot.querySelector('.hud-hp-segs');
        if (hpSegsEl) {
          hpSegsEl.className = `hud-hp-segs${isLowHp ? ' is-low' : ''}`;
          for (let idx = 0; idx < hpSegsEl.children.length; idx += 1) {
            hpSegsEl.children[idx].className = idx < activeHpSegs ? 'is-on' : '';
          }
        }
        const reloadSegsEl = silhouetteSlot.querySelector('.hud-reload-segs');
        if (reloadSegsEl) {
          reloadSegsEl.className = `hud-reload-segs${reloadReady ? ' is-ready' : ''}`;
          for (let idx = 0; idx < reloadSegsEl.children.length; idx += 1) {
            reloadSegsEl.children[idx].className = idx < filledReloadSegs ? 'is-filled' : '';
          }
        }
      }

      const hpKey = `${Math.ceil(hud.playerHp)}|${hud.playerMaxHp}|${isLowHp}`;
      if (hpSlot.__hpKey !== hpKey) {
        hpSlot.__hpKey = hpKey;
        setHtml(hpSlot, `
          <div class="hud-card hud-hp-card${isLowHp ? ' is-low' : ''}">
            <div class="hud-hp-val">${Math.ceil(hud.playerHp)} <small>/ ${hud.playerMaxHp}</small></div>
          </div>
        `);
      }

      const weaponKey = `${cannonAmmo}|${cannonMax}`;
      if (weaponSlot.__weaponKey !== weaponKey) {
        weaponSlot.__weaponKey = weaponKey;
        setHtml(weaponSlot, `
          <div class="hud-card hud-weapon-card">
            <svg viewBox="0 0 24 24" width="18" height="18" fill="none" aria-hidden="true">
              <path d="M7 20V9l2-5 2 5v11H7zM13 20V9l2-5 2 5v11h-4z" fill="#cbd5e1" fill-opacity="0.9"/>
            </svg>
            <div class="hud-ammo-val"><span class="${cannonAmmo <= 5 ? 'text-amber-400 animate-pulse' : ''}">${cannonAmmo}</span> <small>/ ${cannonMax}</small></div>
          </div>
        `);
      }

      const defenseKey = `${canFireMissile}|${atgmJammed}|${missileStateClass}|${hud.missileAmmo}|${missileMax}|${apsOwned}|${apsValueText}|${apsStateClass}`;
      if (defenseSlot.__defenseKey !== defenseKey) {
        defenseSlot.__defenseKey = defenseKey;
        const apsInnerPath = apsJammed
          ? '<path d="M5 5l14 14" stroke="#f87171" stroke-width="1.8" stroke-linecap="round"/>'
          : `<path d="M9 12l2 2 4-4" stroke="${apsStroke}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;
        setHtml(defenseSlot, `
          <div class="hud-card hud-modules-card">
            <button
              data-action="fire-missile"
              ${canFireMissile ? '' : 'disabled'}
              class="hud-mod-tile ${missileStateClass}"
              title="${t('Launch Homing ATGM Missile [Space]')}"
            >
              <div class="hud-mod-top">
                <span class="hud-mod-key">SPC</span>
                <span class="hud-mod-name">ATGM</span>
              </div>
              <div class="hud-mod-val-row">
                ${renderPowerUpBadgeSvg(POWERUP.MISSILE, 16, false)}
                <span class="hud-mod-val">${missileValueText}</span>
              </div>
            </button>

            <div
              class="hud-mod-tile is-passive ${apsStateClass}"
              title="${t('Active Protection System (Automatic)')}"
            >
              <div class="hud-mod-top">
                <span class="hud-mod-key is-auto">${t('AUTO')}</span>
                <span class="hud-mod-name">APS</span>
              </div>
              <div class="hud-mod-val-row">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
                  <path d="M12 3l7 3v5c0 4.8-3 8.6-7 10-4-1.4-7-5.2-7-10V6l7-3z" fill="${apsFill}" stroke="${apsStroke}" stroke-width="1.8"/>
                  ${apsInnerPath}
                </svg>
                <span class="hud-mod-val">${apsValueText}</span>
              </div>
            </div>
          </div>
        `);
      }

      const airTargetingType = hud.airSupportTargeting?.type || '';
      const profileMode = hud.profileMode || 'campaign';
      const playerRankId = hud.playerRankId || 'recruit';
      const strikeEntries = [
        'STRIKE_BOMBS',
        'STRIKE_MINES',
        'STRIKE_HELI',
        'STRIKE_THERMO',
        'STRIKE_AC130',
      ].filter((id) => isAirStrikeVariantUnlocked(id, playerRankId, profileMode));
      const strikeBusy = Boolean(hud.airStrikeActive);
      const strikeCd = Math.ceil(hud.airStrikeCooldown || 0);
      const canStrike = !strikeBusy && strikeCd <= 0 && strikeEntries.length > 0;
      const dropCost = hud.airDropCost ?? AIR_SUPPORT.AIRDROP.cost;
      const dropShells = hud.airDropShells ?? AIR_SUPPORT.AIRDROP.shells;
      const canDrop = credits >= dropCost;
      const staticKey = `${rkValue}|${rkStateClass}|${rkTitle}|${rkActive}|${rkCd}|${smokeOwned}|${smokeValue}|${smokeStateClass}|${reconValue}|${reconStateClass}|${reconReady}|${canStrike}|${strikeBusy}|${strikeCd}|${canDrop}|${dropCost}|${dropShells}|${airTargetingType}|${profileMode}|${playerRankId}`;

      if (centerSection.__staticKey === staticKey) {
        return;
      }
      centerSection.__staticKey = staticKey;

      const strikeStateClass = airTargetingType === 'STRIKE'
        ? 'is-channeling'
        : strikeBusy
        ? 'is-channeling animate-pulse'
        : strikeCd > 0
        ? 'is-cooldown'
        : canStrike
        ? 'tone-red is-ready'
        : 'is-empty';
      const strikeValue = strikeBusy
        ? t('ACT')
        : strikeCd > 0
        ? `${strikeCd}s`
        : t('RDY');
      const strikeTitle = strikeBusy
        ? t('Air strike already in progress')
        : strikeCd > 0
        ? t('Air Strike on cooldown ({sec}s)', { sec: strikeCd })
        : t('Call Air Strike (Bombs, Mines, Helicopter, Thermobaric, AC-130) [Key 4]');
      const dropStateClass = airTargetingType === 'AIRDROP'
        ? 'is-channeling'
        : canDrop
        ? 'tone-emerald is-ready'
        : 'is-empty';
      const dropTitle = t('Call Supply Air Drop (+{shells} shells, ${cost}) [Key 5]', {
        shells: dropShells,
        cost: dropCost,
      });

      setHtml(centerSection, `
        <div class="hud-center-bar">
          <div class="hud-card hud-modules-card">
            <button
              data-action="activate-module-slot"
              data-slot="1"
              class="hud-mod-tile ${rkStateClass}"
              title="${rkTitle}"
            >
              <div class="hud-mod-top">
                <span class="hud-mod-key">1</span>
                <span class="hud-mod-name">${t('REPAIR')}</span>
              </div>
              <div class="hud-mod-val-row">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
                  <path d="M9 4h6v5h5v6h-5v5H9v-5H4V9h5V4z" fill="${rkIconColor}" fill-opacity="0.22" stroke="${rkIconColor}" stroke-width="1.8" stroke-linejoin="round"/>
                </svg>
                <span class="hud-mod-val">${rkValue}</span>
              </div>
            </button>

            <button
              data-action="activate-module-slot"
              data-slot="2"
              ${smokeOwned ? '' : 'disabled'}
              class="hud-mod-tile ${smokeStateClass}"
              title="${smokeTitle}"
            >
              <div class="hud-mod-top">
                <span class="hud-mod-key">2</span>
                <span class="hud-mod-name">${t('SMOKE')}</span>
              </div>
              <div class="hud-mod-val-row">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
                  <path d="M6.5 18h11a3.5 3.5 0 0 0 .4-6.98A5 5 0 0 0 8.2 9.5 3.5 3.5 0 0 0 6.5 18z" fill="${smokeIconColor}" fill-opacity="0.22" stroke="${smokeIconColor}" stroke-width="1.8" stroke-linejoin="round"/>
                </svg>
                <span class="hud-mod-val">${smokeValue}</span>
              </div>
            </button>

            <button
              data-action="launch-recon-drone"
              ${reconReady ? '' : 'disabled'}
              class="hud-mod-tile ${reconStateClass}"
              title="${reconTitle}"
            >
              <div class="hud-mod-top">
                <span class="hud-mod-key">3</span>
                <span class="hud-mod-name">${t('RECON')}</span>
              </div>
              <div class="hud-mod-val-row">
                <svg viewBox="0 0 24 24" width="16" height="16" fill="none" aria-hidden="true">
                  <circle cx="12" cy="12" r="2.5" fill="${reconIconColor}" fill-opacity="0.25" stroke="${reconIconColor}" stroke-width="1.8"/>
                  <path d="M5 5l3.5 3.5M19 5l-3.5 3.5M5 19l3.5-3.5M19 19l-3.5-3.5" stroke="${reconIconColor}" stroke-width="1.8" stroke-linecap="round"/>
                </svg>
                <span class="hud-mod-val">${reconValue}</span>
              </div>
            </button>

            <button
              data-action="air-support-select"
              data-air-type="STRIKE"
              ${canStrike ? '' : 'disabled'}
              class="hud-mod-tile ${strikeStateClass}"
              title="${strikeTitle}"
            >
              <div class="hud-mod-top">
                <span class="hud-mod-key">4</span>
                <span class="hud-mod-name">${t('STRIKE')}</span>
              </div>
              <div class="hud-mod-val-row">
                <span class="hud-mod-val">${strikeValue}</span>
              </div>
            </button>

            ${state.customBattle ? '' : `<button
              data-action="air-support-select"
              data-air-type="AIRDROP"
              ${canDrop ? '' : 'disabled'}
              class="hud-mod-tile ${dropStateClass}"
              title="${dropTitle}"
            >
              <div class="hud-mod-top">
                <span class="hud-mod-key">5</span>
                <span class="hud-mod-name">${t('DROP')}</span>
              </div>
              <div class="hud-mod-val-row">
                <span class="hud-mod-val">$${dropCost}</span>
              </div>
            </button>`}
          </div>
        </div>
      `);
    }
  }
}

