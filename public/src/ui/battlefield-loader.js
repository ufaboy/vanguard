import { GRID_SIZE, SECTORS, isContractMap } from '../game/levels.js';
import {
  EnemyClass,
  SECTOR_BOSS_CONFIGS,
  TANK_CONFIGS,
  TileType,
  resolveMapRules,
} from '../game/types.js';
import { N_, t } from '../i18n/index.js';
import { scenarioForSector } from '../scenarios/registry.js';
import { escapeHtml, setHtml } from './dom-helpers.js';

const LOADER_STAGES = Object.freeze([
  Object.freeze({ id: 'init', num: '01', label: N_('ENGINE'), pct: 18 }),
  Object.freeze({ id: 'assets', num: '02', label: N_('3D ASSETS'), pct: 58 }),
  Object.freeze({ id: 'sector', num: '03', label: N_('TERRAIN'), pct: 80 }),
  Object.freeze({ id: 'shaders', num: '04', label: N_('SHADERS'), pct: 96 }),
]);

const STAGE_INDEX = Object.freeze({
  init: 0,
  assets: 1,
  sector: 2,
  shaders: 3,
  ready: 4,
});

const STAGE_RADIO_LINES = Object.freeze({
  init: Object.freeze([
    N_('HQ uplink established. Decrypting sector coordinates…'),
    N_('Wiping periscope lenses and securing the coffee thermos…'),
    N_('Booting tactical fire-control computer…'),
  ]),
  assets: Object.freeze([
    N_('Syncing Vanguard hull, turret, and armor schematics…'),
    N_('Receiving enemy silhouettes from forward recon…'),
    N_('Polishing reactive armor tiles until they shine…'),
    N_('Bribing the loader with extra espresso…'),
  ]),
  sector: Object.freeze([
    N_('Constructing 40×40 tactical grid and fortifications…'),
    N_('Placing destructible cover. Try not to shoot your own HQ…'),
    N_('Marking minefields and enemy approach vectors…'),
  ]),
  shaders: Object.freeze([
    N_('Calibrating optics and pre-compiling combat shaders…'),
    N_('Spinning up turbine cooling fans. Almost combat-ready…'),
  ]),
  ready: Object.freeze([
    N_('All systems green. Commander, you have the conn!'),
  ]),
});

const ROMAN_TIERS = Object.freeze(['I', 'II', 'III', 'IV', 'V']);

function tierLabel(level) {
  const idx = Math.max(0, Math.min(4, (Number(level) || 1) - 1));
  return ROMAN_TIERS[idx];
}

function pickRadioLines(stage, usedKeys, count = 2) {
  const pool = STAGE_RADIO_LINES[stage] || [];
  const available = pool.filter((k) => !usedKeys.has(k));
  const source = available.length > 0 ? available : pool;
  const picked = [];
  const copy = [...source];
  while (picked.length < count && copy.length > 0) {
    const idx = Math.floor(Math.random() * copy.length);
    const [key] = copy.splice(idx, 1);
    usedKeys.add(key);
    picked.push(key);
  }
  return picked;
}

export function createLoaderState(sectorIndex = null, earlyBoot = null) {
  const state = {
    stage: 'init',
    progress: Math.max(12, Math.min(18, Number(earlyBoot?.progress) || 12)),
    sectorIndex: Number.isInteger(sectorIndex) ? sectorIndex : null,
    log: [],
    usedKeys: new Set(),
  };
  const seeded = Array.isArray(earlyBoot?.lines) ? earlyBoot.lines : [];
  if (seeded.length > 0) {
    for (const key of seeded) {
      state.usedKeys.add(key);
      state.log.push({ stage: 'init', key });
    }
  } else {
    const initialLines = pickRadioLines('init', state.usedKeys, 2);
    for (const key of initialLines) {
      state.log.push({ stage: 'init', key });
    }
  }
  return state;
}

export function advanceLoaderStage(loaderState, stage, sectorIndex = undefined) {
  if (!loaderState) return;
  if (sectorIndex !== undefined && Number.isInteger(sectorIndex)) {
    if (loaderState.sectorIndex !== sectorIndex) {
      loaderState.sectorIndex = sectorIndex;
    }
  }
  loaderState.stage = stage;
  if (stage === 'ready') {
    loaderState.progress = 100;
  } else {
    const spec = LOADER_STAGES.find((s) => s.id === stage);
    if (spec) loaderState.progress = spec.pct;
  }
  const lines = pickRadioLines(stage, loaderState.usedKeys, stage === 'ready' ? 1 : 2);
  for (const key of lines) {
    loaderState.log.push({ stage, key });
  }
  if (loaderState.log.length > 6) {
    loaderState.log = loaderState.log.slice(-6);
  }
}

function getSectorIntel(sector) {
  if (!sector) {
    return {
      title: t('DEPLOYING UNIT'),
      modeLabel: t('BATTLEFIELD'),
      enemies: [],
      bossLabel: null,
    };
  }
  const modeLabel = sector.isCustomMap ? t('Workshop') :
    sector.gameMode === 'survival'
      ? t('SURVIVAL')
      : isContractMap(sector)
        ? t('CONTRACT')
        : t('CAMPAIGN');

  const classes = new Set([
    ...(sector.enemyPool || []),
    ...(scenarioForSector(sector)?.assets?.enemies || []).map((type) => EnemyClass[type]).filter(Boolean),
  ]);
  const enemies = [...classes]
    .map((cls) => {
      const cfg = TANK_CONFIGS[cls];
      return cfg ? { id: cls, label: cfg.code || cls.toUpperCase() } : null;
    })
    .filter(Boolean);

  const rules = sector.rules || resolveMapRules(sector);
  let bossLabel = null;
  if (rules?.spawnSectorBossOnClear) {
    const bossCfg = SECTOR_BOSS_CONFIGS[sector.bossClass];
    bossLabel = sector.bossName || bossCfg?.code || bossCfg?.name || t('SECTOR BOSS');
  }

  return {
    title: sector.isCustomMap ? sector.name || t('Untitled map') : sector.name ? t(sector.name) : t('DEPLOYING UNIT'),
    modeLabel,
    enemies,
    bossLabel,
  };
}

function renderVanguardSpecsHtml(upgrades = {}) {
  const tracks = [
    { label: t('GUN'), val: tierLabel(upgrades.cannon) },
    { label: t('CHAS'), val: tierLabel(upgrades.chassis) },
    { label: t('FRAM'), val: tierLabel(upgrades.frame) },
    { label: t('ENG'), val: tierLabel(upgrades.engine) },
    { label: t('ARM'), val: tierLabel(upgrades.armor) },
  ];
  const modules = [];
  if ((upgrades.aps || 0) > 0) modules.push('APS');
  if ((upgrades.missile || 0) > 0) modules.push('ATGM');
  if ((upgrades.repairKit || 0) > 0) modules.push(t('REPAIR'));

  return `
    <div class="bf-term-specs-grid">
      ${tracks
        .map(
          (tr) => `
        <div class="bf-term-spec-pill">
          <span class="bf-term-spec-k">${escapeHtml(tr.label)}</span>
          <span class="bf-term-spec-v">${escapeHtml(tr.val)}</span>
        </div>`
        )
        .join('')}
    </div>
    ${
      modules.length > 0
        ? `<div class="bf-term-modules">${t('MODULES')}: <span>${modules.map(escapeHtml).join(' · ')}</span></div>`
        : ''
    }
  `;
}

function renderIntelHtml(intel) {
  const enemyBadges =
    intel.enemies.length > 0
      ? intel.enemies
          .slice(0, 8)
          .map((e) => `<span class="bf-term-enemy-badge">${escapeHtml(e.label)}</span>`)
          .join('')
      : `<span class="bf-term-muted">${t('Scanning hostile signatures…')}</span>`;

  const bossBadge = intel.bossLabel
    ? `<div class="bf-term-boss-alert">⚠ ${t('BOSS THREAT')}: <strong>${escapeHtml(intel.bossLabel)}</strong></div>`
    : '';

  return `${bossBadge}<div class="bf-term-enemy-list">${enemyBadges}</div>`;
}

function renderRadioLogHtml(log = []) {
  if (!log.length) {
    return `<div class="bf-term-log-line is-latest"><span class="bf-term-log-prefix">&gt;</span> ${escapeHtml(t('Initializing 3D tactical arena…'))}</div>`;
  }
  return log
    .map((entry, idx) => {
      const isLatest = idx === log.length - 1;
      return `<div class="bf-term-log-line ${isLatest ? 'is-latest' : ''}"><span class="bf-term-log-prefix">&gt;</span> ${escapeHtml(t(entry.key))}</div>`;
    })
    .join('');
}

function renderStepsHtml(currentStage) {
  const activeIdx = STAGE_INDEX[currentStage] ?? 0;
  return LOADER_STAGES.map((step, idx) => {
    const stateClass = idx < activeIdx ? 'is-done' : idx === activeIdx ? 'is-active' : 'is-pending';
    const icon = idx < activeIdx ? '✓' : idx === activeIdx ? '●' : '○';
    return `
      <div class="bf-term-step ${stateClass}" data-step="${step.id}">
        <span class="bf-term-step-icon">${icon}</span>
        <span class="bf-term-step-num">${step.num}</span>
        <span class="bf-term-step-label">${escapeHtml(t(step.label))}</span>
      </div>
    `;
  }).join('');
}

function drawSectorMinimap(canvas, sector) {
  if (!canvas || typeof canvas.getContext !== 'function') return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const size = canvas.width;
  const cellPx = size / GRID_SIZE;

  ctx.fillStyle = '#0d1422';
  ctx.fillRect(0, 0, size, size);

  if (!sector) {
    // Subtle standby grid before sector data resolves
    ctx.strokeStyle = 'rgba(245, 158, 11, 0.14)';
    ctx.lineWidth = 1;
    for (let i = 4; i < GRID_SIZE; i += 4) {
      const p = Math.round(i * cellPx) + 0.5;
      ctx.beginPath();
      ctx.moveTo(p, 0);
      ctx.lineTo(p, size);
      ctx.moveTo(0, p);
      ctx.lineTo(size, p);
      ctx.stroke();
    }
    return;
  }

  const grid = sector.grid;
  const surfaceGrid = sector.surfaceGrid;
  for (let r = 0; r < GRID_SIZE; r++) {
    for (let c = 0; c < GRID_SIZE; c++) {
      const surf = surfaceGrid?.[r]?.[c] ?? TileType.EMPTY;
      const obj = grid?.[r]?.[c] ?? TileType.EMPTY;
      let color = null;

      if (surf === TileType.DEEP_WATER) color = '#1d4ed8';
      else if (surf === TileType.ICE) color = '#38bdf8';
      else if (surf === TileType.SNOW) color = '#cbd5e1';
      else if (surf === TileType.ROAD) color = '#293548';
      else if (surf === TileType.PAVERS) color = '#64748b';
      else if (surf === TileType.GRAVEL) color = '#78716c';
      else if (surf === TileType.SAND) color = '#856434';
      else if (surf === TileType.ASH) color = '#3f3a36';
      else if (surf === TileType.MUD) color = '#713f12';
      else if (surf === TileType.TRENCH) color = '#1c1917';
      else if (surf === TileType.SWAMP) color = '#3f6212';
      else if (surf === TileType.BRIDGE || surf === TileType.RAIL_BRIDGE) color = '#d97706';

      if (obj === TileType.FOREST) color = '#166534';
      else if (obj === TileType.BRICK || obj === TileType.HOUSE_1 || obj === TileType.HOUSE_2) color = '#c2593f';
      else if (obj === TileType.CONCRETE || obj === TileType.STONE) color = '#94a3b8';
      else if (obj === TileType.LANDMARK) color = '#a855f7';
      else if (obj === TileType.BASE) color = '#10b981';
      else if (obj === TileType.ENEMY_BASE) color = '#ef4444';

      if (color) {
        ctx.fillStyle = color;
        ctx.fillRect(c * cellPx, r * cellPx, Math.ceil(cellPx), Math.ceil(cellPx));
      }
    }
  }

  // Highlight player HQ
  if (sector.baseCell) {
    const bx = sector.baseCell.col * cellPx;
    const by = sector.baseCell.row * cellPx;
    ctx.fillStyle = '#10b981';
    ctx.fillRect(bx - cellPx, by - cellPx, cellPx * 3, cellPx * 3);
    ctx.strokeStyle = '#ecfdf5';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(bx - cellPx, by - cellPx, cellPx * 3, cellPx * 3);
  }

  // Highlight enemy entrances
  if (Array.isArray(sector.entrances)) {
    ctx.fillStyle = '#f59e0b';
    for (const ent of sector.entrances) {
      const ex = (ent.col ?? 0) * cellPx;
      const ey = (ent.row ?? 0) * cellPx;
      ctx.fillRect(ex - 1, ey - 1, Math.max(4, cellPx + 2), Math.max(4, cellPx + 2));
    }
  }
}

function renderBattlefieldLoaderHtml(loaderState = null, upgrades = {}) {
  const st = loaderState || createLoaderState();
  const sector = Number.isInteger(st.sectorIndex) ? SECTORS[st.sectorIndex] : null;
  const intel = getSectorIntel(sector);
  const pct = Math.max(0, Math.min(100, Math.round(st.progress ?? 12)));

  return `
    <div class="battlefield-loader battlefield-terminal" role="status" aria-live="polite" data-sector-idx="${st.sectorIndex ?? ''}">
      <span class="btn-rivet top-left" aria-hidden="true"></span>
      <span class="btn-rivet top-right" aria-hidden="true"></span>
      <span class="btn-rivet bottom-left" aria-hidden="true"></span>
      <span class="btn-rivet bottom-right" aria-hidden="true"></span>

      <header class="bf-term-header">
        <div class="bf-term-header-left">
          <div class="bf-term-kicker">${t('BATTLEFIELD DEPLOYMENT')} // MBT-VANGUARD</div>
          <h1 class="bf-term-title">${escapeHtml(intel.title)}</h1>
        </div>
        <div class="bf-term-mode-badge">${escapeHtml(intel.modeLabel)}</div>
      </header>

      <div class="bf-term-body">
        <aside class="bf-term-left">
          <div class="bf-term-panel">
            <div class="bf-term-panel-label">${t('TACTICAL SECTOR GRID')} · 40×40</div>
            <div class="bf-term-minimap-wrap">
              <canvas class="bf-term-minimap" width="240" height="240" aria-hidden="true"></canvas>
              <div class="bf-term-scanline" aria-hidden="true"></div>
            </div>
            <div class="bf-term-legend">
              <span><i style="background:#10b981"></i>${t('HQ')}</span>
              <span><i style="background:#f59e0b"></i>${t('ENTRY')}</span>
              <span><i style="background:#c2593f"></i>${t('COVER')}</span>
              <span><i style="background:#1d4ed8"></i>${t('WATER')}</span>
            </div>
          </div>

          <div class="bf-term-panel">
            <div class="bf-term-panel-label">${t('VANGUARD TELEMETRY')}</div>
            <div class="bf-term-vanguard-specs">${renderVanguardSpecsHtml(upgrades)}</div>
          </div>
        </aside>

        <section class="bf-term-right">
          <div class="bf-term-panel">
            <div class="bf-term-panel-label">${t('SECTOR RECON')}</div>
            <div class="bf-term-intel">${renderIntelHtml(intel)}</div>
          </div>

          <div class="bf-term-panel bf-term-log-panel">
            <div class="bf-term-panel-label">${t('CREW & HQ RADIO LOG')}</div>
            <div class="bf-term-log">${renderRadioLogHtml(st.log)}</div>
          </div>
        </section>
      </div>

      <footer class="bf-term-footer">
        <div class="bf-term-progress-row">
          <div class="bf-term-steps">${renderStepsHtml(st.stage)}</div>
          <div class="bf-term-pct">${pct}%</div>
        </div>
        <div class="battlefield-loader-track bf-term-track" aria-hidden="true">
          <div class="battlefield-loader-bar bf-term-bar" style="width:${pct}%"></div>
        </div>
      </footer>
    </div>
  `;
}

export function updateBattlefieldLoader(container, loaderState, upgrades = {}) {
  if (!container) return;
  const root = container.querySelector('.battlefield-terminal');
  if (!root) {
    setHtml(container, renderBattlefieldLoaderHtml(loaderState, upgrades));
    const canvas = container.querySelector('.bf-term-minimap');
    const sector = Number.isInteger(loaderState?.sectorIndex) ? SECTORS[loaderState.sectorIndex] : null;
    drawSectorMinimap(canvas, sector);
    return;
  }

  const st = loaderState || createLoaderState();
  const sector = Number.isInteger(st.sectorIndex) ? SECTORS[st.sectorIndex] : null;
  const intel = getSectorIntel(sector);
  const pct = Math.max(0, Math.min(100, Math.round(st.progress ?? 12)));

  const titleEl = root.querySelector('.bf-term-title');
  if (titleEl && titleEl.textContent !== intel.title) titleEl.textContent = intel.title;

  const modeEl = root.querySelector('.bf-term-mode-badge');
  if (modeEl && modeEl.textContent !== intel.modeLabel) modeEl.textContent = intel.modeLabel;

  const intelEl = root.querySelector('.bf-term-intel');
  if (intelEl) setHtml(intelEl, renderIntelHtml(intel));

  const specsEl = root.querySelector('.bf-term-vanguard-specs');
  if (specsEl) setHtml(specsEl, renderVanguardSpecsHtml(upgrades));

  const logEl = root.querySelector('.bf-term-log');
  if (logEl) setHtml(logEl, renderRadioLogHtml(st.log));

  const stepsEl = root.querySelector('.bf-term-steps');
  if (stepsEl) setHtml(stepsEl, renderStepsHtml(st.stage));

  const pctEl = root.querySelector('.bf-term-pct');
  if (pctEl) pctEl.textContent = `${pct}%`;

  const barEl = root.querySelector('.bf-term-bar');
  if (barEl) barEl.style.width = `${pct}%`;

  const prevIdx = root.getAttribute('data-sector-idx');
  const nextIdx = st.sectorIndex != null ? String(st.sectorIndex) : '';
  if (prevIdx !== nextIdx || !root.dataset.minimapDrawn) {
    root.setAttribute('data-sector-idx', nextIdx);
    root.dataset.minimapDrawn = nextIdx ? '1' : '';
    drawSectorMinimap(root.querySelector('.bf-term-minimap'), sector);
  }
}
