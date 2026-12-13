import { GameStatus } from '../game/types.js';
import { setHidden, setHtml } from './dom-helpers.js';
import { t } from '../i18n/index.js';

function renderContractProgressRingSvg(ratio, strokeColor = '#38bdf8', label = '', size = 34) {
  const clamped = Math.max(0, Math.min(1, ratio || 0));
  const cx = size / 2;
  const r = cx - 4;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - clamped);
  const fontSize = size >= 40 ? 11.5 : 8.5;
  return `
    <svg width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" class="shrink-0">
      <circle cx="${cx}" cy="${cx}" r="${r}" fill="#020617" stroke="#1e293b" stroke-width="3.2" />
      <circle
        cx="${cx}"
        cy="${cx}"
        r="${r}"
        fill="none"
        stroke="${strokeColor}"
        stroke-width="3.2"
        stroke-linecap="round"
        stroke-dasharray="${c.toFixed(1)}"
        stroke-dashoffset="${offset.toFixed(1)}"
        transform="rotate(-90 ${cx} ${cx})"
      />
      <text x="${cx}" y="${(cx + fontSize * 0.4).toFixed(1)}" text-anchor="middle" fill="#f8fafc" font-size="${fontSize}" font-family="monospace" font-weight="bold">${label}</text>
    </svg>
  `;
}

export function formatSurvivalDuration(totalSec = 0) {
  const sec = Math.max(0, Math.floor(totalSec));
  const mins = Math.floor(sec / 60);
  const rem = sec % 60;
  return `${String(mins).padStart(2, '0')}:${String(rem).padStart(2, '0')}`;
}

export function renderContractHud(hud) {
  const hudEl = document.getElementById('contract-hud');
  const actionEl = document.getElementById('contract-action-bar');
  if (!hudEl || !actionEl) return;

  if (
    hud.survival &&
    (hud.status === GameStatus.PLAYING || hud.status === GameStatus.PAUSED)
  ) {
    const sv = hud.survival;
    setHidden(hudEl, false);

    const nextWaveSec = Math.ceil(sv.waveTimer);
    const urgentWaveTimer = nextWaveSec <= 10;
    const nextWaveTimerBlock = (borderClass, valueClass) => `
      <div class="ml-auto pl-3 border-l ${borderClass} text-right shrink-0">
        <div class="text-[9px] uppercase tracking-wider opacity-80 leading-none mb-0.5">${t('NEXT WAVE')}</div>
        <div class="text-lg font-extrabold leading-none tabular-nums ${urgentWaveTimer ? 'text-rose-300' : valueClass}">${nextWaveSec}s</div>
      </div>
    `;

    const phaseBadge =
      sv.phase === 'intermission'
        ? `<div class="px-3 py-1.5 rounded border border-teal-400 bg-teal-950/90 text-teal-200 font-mono text-xs flex items-center gap-2.5 font-bold">
             <span class="text-base leading-none">⏱</span>
             <div>
               <div class="text-[11px]">${t('WAVE {wave} CLEARED', { wave: sv.wave })}</div>
               <div class="text-[9px] text-teal-300">${t('REPAIR & UPGRADE AT FIELD GARAGE [G] OR CALL WAVE [N]')}</div>
             </div>
             ${nextWaveTimerBlock('border-teal-400/40', 'text-teal-100')}
           </div>`
        : `<div class="px-3 py-1.5 rounded border ${
            sv.isBossWave
              ? 'border-red-400 bg-red-950/90 text-red-100'
              : 'border-amber-400/80 bg-slate-900/95 text-amber-200'
          } font-mono text-xs flex items-center gap-2.5 font-bold">
             <span class="text-base leading-none">${sv.isBossWave ? '⚠' : '⚔'}</span>
             <div>
               <div class="text-[11px]">${t('WAVE {n}', { n: sv.wave })} // ${t(sv.title)}</div>
               <div class="text-[10px] opacity-85">${t('{left}/{total} HOSTILES · +${reward}', { left: sv.hostilesRemaining, total: sv.totalWaveHostiles, reward: sv.waveRewardCredits })}</div>
             </div>
             ${nextWaveTimerBlock(sv.isBossWave ? 'border-red-400/40' : 'border-amber-400/30', sv.isBossWave ? 'text-red-100' : 'text-amber-200')}
           </div>`;

    const timerLabel = t('TIME');
    const timerValue = formatSurvivalDuration(sv.elapsedSec);
    const timerColor = 'text-sky-300';

    const statsBadge = `
      <div class="px-3 py-1.5 rounded border border-slate-700 bg-slate-900/95 text-slate-200 font-mono text-xs flex items-center gap-3">
        <div>
          <div class="text-[9px] text-slate-400 uppercase">${timerLabel}</div>
          <div class="text-[11px] font-bold ${timerColor} tabular-nums">${timerValue}</div>
        </div>
        <div class="border-l border-slate-700 pl-3">
          <div class="text-[9px] text-slate-400 uppercase">${t('CLEARED')}</div>
          <div class="text-[11px] font-bold text-emerald-400 tabular-nums">${t('{n} WAVES', { n: sv.wavesCleared })}</div>
        </div>
        <div class="border-l border-slate-700 pl-3">
          <div class="text-[9px] text-slate-400 uppercase">${t('KILLS')}</div>
          <div class="text-[11px] font-bold text-amber-300 tabular-nums">${hud.kills || 0}</div>
        </div>
      </div>
    `;

    setHtml(
      hudEl,
      `
        <div class="hud-card hud-objectives-card">
          <div>${phaseBadge}</div>
          <div class="mt-1.5">${statsBadge}</div>
        </div>
      `
    );

    if (hud.status === GameStatus.PLAYING && sv.phase === 'intermission') {
      const ratio = sv.waveTimer / Math.max(1, sv.waveDuration || 60);
      setHidden(actionEl, false);
      setHtml(
        actionEl,
        `
          <div class="flex flex-wrap items-center gap-2.5">
            <div class="bg-[#0B0F17]/95 border border-teal-400/80 px-3.5 py-2 rounded shadow-2xl flex items-center gap-2.5 font-mono text-xs text-teal-100">
              ${renderContractProgressRingSvg(ratio, '#2dd4bf', `${nextWaveSec}s`, 44)}
              <div>
                <div class="font-bold text-xs uppercase text-white">${t('NEXT: WAVE {n} ({edge}) — {title}', { n: sv.nextWaveNumber, edge: t(String(sv.nextWaveEdge || 'north').toUpperCase()), title: t(sv.nextWaveTitle) })}</div>
                <div class="text-[10px] ${sv.nextWaveIsBoss ? 'text-red-300 font-bold' : 'text-teal-300'}">
                  ${sv.nextWaveIsBoss ? `⚠ ${t('SECTOR BOSS WAVE ({name})', { name: sv.nextWaveBossName })}` : t('AIR SUPPLY DROPPED · VISIT FIELD GARAGE [G] TO UPGRADE')}
                </div>
              </div>
            </div>
            <button
              data-action="survival-next-wave"
              class="pointer-events-auto cursor-pointer bg-amber-500 hover:bg-amber-400 text-slate-950 border-2 border-amber-200 px-4 py-2.5 rounded shadow-2xl flex items-center gap-2.5 font-mono text-xs font-bold uppercase tracking-wider"
            >
              <span class="px-2 py-0.5 rounded bg-slate-950 text-amber-300 text-xs">[N]</span>
              <span>${t('CALL WAVE {n} NOW', { n: sv.nextWaveNumber })}</span>
            </button>
          </div>
        `
      );
    } else {
      setHidden(actionEl, true);
    }
    return;
  }

  const contract = hud.contract;
  if (
    !contract ||
    (hud.status !== GameStatus.PLAYING && hud.status !== GameStatus.PAUSED)
  ) {
    setHidden(hudEl, true);
    setHidden(actionEl, true);
    return;
  }

  setHidden(hudEl, false);
  const scenario = contract.scenario;
  // Decoy cargo (Last Cargo) keeps the recon layout: intel line, scan button, barge wording.
  const classic = Boolean(contract.decoys);
  const total = contract.requiredDeliveries ?? 3;
  const done = total > 0 && contract.deliveredCount >= total;
  const cargoRows = contract.containers
    .map((c) => {
      let icon = '?';
      let label = t('UNKNOWN');
      let rowCls = '';
      if (c.status === 'delivered') {
        icon = '✓';
        label = t('ON BARGE');
        rowCls = ' is-done';
      } else if (c.status === 'destroyed') {
        icon = '✕';
        label = t('DECOY · BLOWN');
        rowCls = ' is-done';
      } else if (c.status === 'towed') {
        icon = '⛓';
        label = t('TOWING');
        rowCls = ' is-active';
      } else if (c.status === 'hooking') {
        icon = '⟳';
        label = t('HOOKING');
        rowCls = ' is-active';
      } else if (c.intel === 'real') {
        icon = '★';
        label = t('REAL CARGO');
        rowCls = ' is-active';
      } else if (c.intel === 'decoy') {
        icon = '✕';
        label = t('DECOY');
      }
      return `
        <div class="hud-obj-row${rowCls}">
          <span class="hud-obj-name">${icon} ${t('CONTAINER {code}', { code: c.code })}</span>
          <span class="hud-obj-state">${label}</span>
        </div>
      `;
    })
    .join('');

  const warn = contract.gateWarning;
  const warnHtml = warn
    ? `<div class="hud-card px-2.5 py-1.5 border-l-2 border-red-500 font-mono text-[10px] text-red-200 leading-tight">
         <div class="font-bold text-amber-300">↓ ${t(warn.gateLabel)} · ${warn.waitingAtCap ? t('6/6 ACTIVE') : warn.gateTimer > 0 ? `${Math.ceil(warn.gateTimer)}s` : t('{n} PKT', { n: warn.remainingPackets })}</div>
         <div class="truncate opacity-90">${(warn.previewUnits || []).map((unit) => t(unit)).join(' · ')}</div>
       </div>`
    : '';

  const telemetry = scenario?.lines.map(line => Array.isArray(line)
    ? '<div class="hud-obj-row"><span>' + t(line[0]) + '</span><b>' + line[1] + '</b></div>'
    : '<div class="hud-obj-row">' + line + '</div>').join('');
  const intelLine = `${t('REAL CARGO FOUND: {n}/{total}', { n: contract.realKnown, total })}${contract.manifestRecovered ? ` · ${t('MANIFEST ✓')}` : ` · ${t('⚑ MANIFEST: HARBOUR MASTER')}`}`;
  setHtml(
    hudEl,
    `
      <div class="hud-card hud-objectives-card${done ? ' is-done' : ''}">
        <div class="hud-obj-head">
          <span class="hud-label">${classic ? t('CARGO TO BARGE') : t(contract.name)}</span>
          <span class="hud-obj-count">${total ? contract.deliveredCount + '/' + total + (done ? ' ✓' : '') : ''}</span>
        </div>
        <div class="font-mono text-[10px] text-slate-400 px-0.5 pb-1">${classic ? intelLine : telemetry}</div>
        <div class="hud-obj-list">${scenario?.cargoRows === false ? '' : cargoRows}</div>
      </div>
      ${warnHtml}
    `
  );

  if (hud.status !== GameStatus.PLAYING) {
    setHidden(actionEl, true);
    return;
  }

  const actionsHtml = [];
  if (scenario?.action) {
    actionsHtml.push(`<button data-action="contract-interact" class="pointer-events-auto cursor-pointer bg-emerald-400 text-slate-950 border-2 rounded px-3 py-2 font-bold">[F] ${t(scenario.action)}</button>`);
  }
  const scan = contract.scan;
  if (classic) actionsHtml.push(`
    <button
      data-action="contract-scan"
      class="pointer-events-auto cursor-pointer ${scan.ready ? 'bg-sky-500 hover:bg-sky-400 border-sky-200 text-slate-950' : 'bg-slate-900/95 border-slate-600 text-slate-400'} border-2 px-3.5 py-2 rounded shadow-2xl flex items-center gap-2.5 font-mono text-xs font-bold uppercase tracking-wider"
    >
      ${scan.ready
        ? `<span class="px-2 py-0.5 rounded bg-slate-950 text-sky-300 text-xs">[T]</span><span>${t('SCAN')}</span>`
        : `${renderContractProgressRingSvg(1 - scan.cooldown / Math.max(1, scan.duration), '#38bdf8', `${Math.ceil(scan.cooldown)}s`)}<span>${t('SCAN')}</span>`}
    </button>
  `);

  if (contract.hooking) {
    const h = contract.hooking;
    actionsHtml.push(`
      <div class="bg-sky-950/95 border-sky-400 text-sky-100 border-2 px-4 py-2 rounded shadow-2xl flex items-center gap-3 font-mono text-xs">
        ${renderContractProgressRingSvg(h.progress / Math.max(0.1, h.duration), '#38bdf8', `${h.progress.toFixed(1)}s`)}
        <div>
          <div class="font-bold text-sm uppercase text-white">${t('HOOKING CONTAINER {code}', { code: h.code })}</div>
          <div class="text-[10px] text-sky-300">${t('HOLD TANK STILL · {sec}s REMAINING', { sec: (h.duration - h.progress).toFixed(1) })}</div>
        </div>
      </div>
    `);
  } else if (contract.hookable && !scenario?.action) {
    const c = contract.hookable;
    const warnDecoy = c.intel === 'unknown';
    actionsHtml.push(`
      <button
        data-action="contract-interact"
        class="pointer-events-auto cursor-pointer ${warnDecoy ? 'bg-amber-500 hover:bg-amber-400 border-amber-200' : 'bg-sky-500 hover:bg-sky-400 border-sky-200'} text-slate-950 border-2 px-5 py-2.5 rounded shadow-2xl flex items-center gap-3 font-mono text-xs font-bold uppercase tracking-wider"
      >
        <span class="px-2 py-0.5 rounded bg-slate-950 text-sky-300 text-xs">[F]</span>
        <span>${t('HOOK CONTAINER {code}', { code: c.code })}${warnDecoy ? ` · ${t('UNSCANNED — MAY BE A DECOY')}` : ''}</span>
      </button>
    `);
  }

  if (contract.towing) {
    const tw = contract.towing;
    if (contract.onDeliveryPad) {
      actionsHtml.push(`
        <div class="bg-amber-950/95 border-2 border-amber-400 px-4 py-2 rounded shadow-2xl flex items-center gap-3 font-mono text-xs text-amber-100">
          ${renderContractProgressRingSvg(tw.deliverProgress / Math.max(0.1, tw.deliverDuration), '#fbbf24', `${tw.deliverProgress.toFixed(1)}s`)}
          <div>
            <div class="font-bold text-sm uppercase text-white">${!classic ? t('CARGO') + ' ' + tw.code : t('LOADING CARGO {code} ON THE BARGE', { code: tw.code })}</div>
            <div class="text-[10px] text-amber-300">${!classic ? t('HOLD TANK STILL · {sec}s REMAINING', { sec: (tw.deliverDuration - tw.deliverProgress).toFixed(1) }) : t('HOLD STILL ON THE QUAY')}</div>
          </div>
        </div>
      `);
    } else {
      actionsHtml.push(`
        <button data-action="contract-interact" class="pointer-events-auto cursor-pointer bg-slate-900/95 border border-amber-400/80 px-3.5 py-1.5 rounded shadow-lg font-mono text-xs text-amber-200">
          ⛓ ${!classic ? t('TOWING') + ' ' + tw.code + ' → ◆ · [F] ✕' : t('TOWING CARGO {code} → DRIVE TO THE BARGE QUAY · [F] UNHOOK', { code: tw.code })}
        </button>
      `);
    }
  }

  if (contract.stunned) {
    actionsHtml.push(`
      <div class="bg-red-950/95 border-2 border-red-500 px-3.5 py-1.5 rounded shadow-lg font-mono text-xs font-bold text-red-200">⚠ ${t('STUNNED BY BLAST')}</div>
    `);
  }

  setHidden(actionEl, actionsHtml.length === 0);
  setHtml(actionEl, actionsHtml.join(''));
}
