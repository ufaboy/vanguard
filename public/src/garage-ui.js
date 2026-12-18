import {
  HQ_TREE_BRANCHES,
  HQ_TREE_MAX_LEVEL,
  HQ_TREE_NODES,
  canUpgradeHqNode,
  createDefaultHqTree,
  getHqNodeLevel,
} from './sim/hq-tree.js';
import { PLAYER_UPGRADES, getUpgradeTierMeta } from './game/components/index.js';
import {
  APS,
  MISSILE,
  RADAR_RANGE_CELLS,
  SMOKE,
  computeTankStats,
  getMaxApsAmmo,
  getMaxCannonAmmo,
  getMaxMissileAmmo,
  getMaxSmokeCharges,
} from './game/constants.js';
import { DRONE_CONFIGS } from './game/vehicles/drones.js';
import { PLAYER_TANK_CONFIG } from './game/vehicles/tanks.js';
import { N_, formatNumber, t } from './i18n/index.js';
import { setAttr, setHtml } from './ui/dom-helpers.js';
import { STRIKE_SILHOUETTES } from './ui/air-recon-hud.js';
import { BLUEPRINT_RADAR_ANCHOR, blueprintCannonAnchorX, renderBlueprintTank } from './garage-blueprint.js';

const HQ_NODE_SILHOUETTES = Object.freeze({
  ...STRIKE_SILHOUETTES,
  REPAIR: `
    <svg viewBox="0 0 120 72" class="hq-node-svg" aria-hidden="true">
      <!-- Repair beam cone -->
      <path d="M51 34 L34 67 L86 67 L69 34 Z" fill="#34d399" opacity="0.16"/>
      <!-- Quadrotor arms & rotors -->
      <line x1="28" y1="22" x2="92" y2="22" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>
      <line x1="36" y1="15" x2="84" y2="29" stroke="currentColor" stroke-width="1.8" opacity="0.7"/>
      <line x1="84" y1="15" x2="36" y2="29" stroke="currentColor" stroke-width="1.8" opacity="0.7"/>
      <ellipse cx="26" cy="18" rx="13" ry="3.2" fill="none" stroke="#94a3b8" stroke-width="1.6"/>
      <ellipse cx="94" cy="18" rx="13" ry="3.2" fill="none" stroke="#94a3b8" stroke-width="1.6"/>
      <ellipse cx="38" cy="29" rx="11" ry="2.6" fill="none" stroke="#94a3b8" stroke-width="1.4" opacity="0.85"/>
      <ellipse cx="82" cy="29" rx="11" ry="2.6" fill="none" stroke="#94a3b8" stroke-width="1.4" opacity="0.85"/>
      <!-- Drone fuselage -->
      <rect x="48" y="18" width="24" height="12" rx="4" fill="currentColor"/>
      <circle cx="60" cy="31" r="4" fill="#34d399"/>
      <!-- Repair cross -->
      <path d="M56 44 h8 v6 h6 v8 h-6 v6 h-8 v-6 h-6 v-8 h6 Z" fill="#34d399"/>
    </svg>
  `,
  HQ_RADAR: `
    <svg viewBox="0 0 120 72" class="hq-node-svg" aria-hidden="true">
      <!-- Command base plinth & mast -->
      <path d="M22 62 L30 48 L58 48 L66 62 Z" fill="currentColor" opacity="0.85"/>
      <rect x="41" y="30" width="6" height="18" fill="currentColor"/>
      <!-- Parabolic radar dish -->
      <path d="M35 16 C45 14, 54 22, 50 32 L32 24 Z" fill="currentColor"/>
      <line x1="43" y1="22" x2="54" y2="17" stroke="#38bdf8" stroke-width="1.8" stroke-linecap="round"/>
      <circle cx="55" cy="16" r="2.5" fill="#38bdf8"/>
      <!-- Radar sweep arcs -->
      <path d="M63 14 A14 14 0 0 1 67 34" fill="none" stroke="#38bdf8" stroke-width="2" stroke-linecap="round"/>
      <path d="M72 9 A22 22 0 0 1 78 40" fill="none" stroke="#38bdf8" stroke-width="1.8" stroke-linecap="round" opacity="0.75"/>
      <path d="M82 5 A30 30 0 0 1 89 46" fill="none" stroke="#38bdf8" stroke-width="1.6" stroke-linecap="round" opacity="0.45"/>
    </svg>
  `,
  HQ_FORTIFICATION: `
    <svg viewBox="0 0 120 72" class="hq-node-svg" aria-hidden="true">
      <!-- Reinforced sloped bunker silhouette -->
      <path d="M18 62 L26 32 L40 24 L80 24 L94 32 L102 62 Z" fill="currentColor" opacity="0.88"/>
      <!-- Battlements / roof armor -->
      <rect x="34" y="18" width="14" height="6" rx="1" fill="currentColor"/>
      <rect x="53" y="18" width="14" height="6" rx="1" fill="currentColor"/>
      <rect x="72" y="18" width="14" height="6" rx="1" fill="currentColor"/>
      <!-- Armored blast door & slits -->
      <rect x="28" y="36" width="12" height="5" rx="1" fill="#0b0f17" opacity="0.65"/>
      <rect x="80" y="36" width="12" height="5" rx="1" fill="#0b0f17" opacity="0.65"/>
      <!-- Shield crest emblem -->
      <path d="M60 30 L74 35 L74 47 C74 55, 67 60, 60 63 C53 60, 46 55, 46 47 L46 35 Z" fill="#0b0f17" stroke="#38bdf8" stroke-width="2"/>
      <path d="M60 35 L69 38 L69 47 C69 52, 65 56, 60 58 Z" fill="#38bdf8" opacity="0.35"/>
    </svg>
  `,
});

/** Wrench glyph on component repair buttons. */
const REPAIR_ICON = '<svg class="garage-repair-icon" viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14.7 6.3a4 4 0 0 0-5.4 5.4L3 18l3 3 6.3-6.3a4 4 0 0 0 5.4-5.4l-2.6 2.6-2.4-.6-.6-2.4z"/></svg>';

const TRACK_ICON_ATTRS = 'viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round"';
const TRACK_ICONS = Object.freeze({
  cannon: `<svg ${TRACK_ICON_ATTRS}><rect x="3" y="12" width="9" height="6" rx="1.5"/><path d="M12 14h9M12 16h9"/><path d="M5 12V9h5v3"/><circle cx="7.5" cy="20" r="1"/></svg>`,
  armor: `<svg ${TRACK_ICON_ATTRS}><path d="M12 3l7 3v5c0 4.6-3 8.3-7 10-4-1.7-7-5.4-7-10V6z"/><path d="M12 7v10M8.5 9.5h7"/></svg>`,
  chassis: `<svg ${TRACK_ICON_ATTRS}><rect x="2.5" y="8" width="19" height="9" rx="4.5"/><circle cx="7" cy="12.5" r="1.6"/><circle cx="12" cy="12.5" r="1.6"/><circle cx="17" cy="12.5" r="1.6"/></svg>`,
  radar: `<svg ${TRACK_ICON_ATTRS}><path d="M5 19l3-6"/><path d="M4 8a9 9 0 0 0 9 9"/><path d="M4 8l9 9"/><path d="M15 4a5 5 0 0 1 5 5M15 7a2 2 0 0 1 2 2"/><path d="M3 21h8"/></svg>`,
  frame: `<svg ${TRACK_ICON_ATTRS}><rect x="3" y="6" width="18" height="12" rx="1"/><path d="M3 6l18 12M21 6L3 18"/></svg>`,
  engine: `<svg ${TRACK_ICON_ATTRS}><path d="M5 9h3V6h6v3h3l2 3v4h-2v2H8l-3-3z"/><path d="M2 11v4M10 4h2"/></svg>`,
});

const HQ_LOCK_ICON =`<svg viewBox="0 0 16 16" class="garage-hq-lock-icon" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.4" fill="none" stroke="currentColor" stroke-width="1.5"/><path d="M5 7 V5 a3 3 0 0 1 6 0 V7" fill="none" stroke="currentColor" stroke-width="1.5"/></svg>`;

export const GARAGE_TRACKS = [
  { key: 'cannon', label: N_('Cannon'), role: N_('Firepower'), summary: N_('Hit harder. Defeat heavier armor.') },
  { key: 'chassis', label: N_('Chassis'), role: N_('Mobility'), summary: N_('Improve traction and cross difficult terrain.') },
  { key: 'frame', label: N_('Frame'), role: N_('Structure'), summary: N_('Strengthen the foundation of your tank.') },
  { key: 'engine', label: N_('Engine'), role: N_('Powerplant'), summary: N_('Move heavy armor with greater power.') },
  { key: 'armor', label: N_('Armor'), role: N_('Protection'), summary: N_('Reduce incoming damage and survive longer.') },
  { key: 'radar', label: N_('Radar'), role: N_('Sensors'), summary: N_('Detect enemies at longer range, even behind obstacles.') },
];

const money = value => formatNumber(Math.round(value));
const number = value => Number(value.toFixed(2)).toString();
const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

function currentNodeSummary(trackKey, spec, tier) {
  if (trackKey === 'cannon') {
    return `${spec.damage} DMG · ${number(spec.fireCooldown)}s`;
  }
  if (trackKey === 'chassis') {
    return spec.allTerrain ? t('All-Terrain') : `${spec.mass} t`;
  }
  if (trackKey === 'frame') {
    const ammo = `${getMaxCannonAmmo(tier)} ${t('Shells')}`;
    return spec.hpBonus > 0 ? `${ammo} · +${spec.hpBonus} HP` : ammo;
  }
  if (trackKey === 'engine') {
    return `${spec.power} HP · ${spec.mass} t`;
  }
  if (trackKey === 'armor') {
    return `${spec.reductionPct}%`;
  }
  if (trackKey === 'radar') {
    return spec.throughObstacleCells > 0
      ? `${spec.radarRangeCells}c · +${spec.throughObstacleCells}c`
      : `${spec.radarRangeCells}c`;
  }
  return '';
}

function garageStats(upgrades, hud = {}) {
  const part = key => PLAYER_UPGRADES[key][(upgrades[key] || 1) - 1];
  const optEquip = [];
  if (hud.atgmOwned) optEquip.push('ROCKET_LAUNCHER');
  if (hud.apsOwned) optEquip.push('APS_MODULE');
  if (hud.reconDroneOwned) optEquip.push('RECON_DRONE');
  return computeTankStats({
    gun: part('cannon'),
    chassis: part('chassis'),
    frame: part('frame'),
    engine: part('engine'),
    armor: part('armor'),
    radar: part('radar'),
    optionalEquipment: optEquip,
  }, PLAYER_TANK_CONFIG.base);
}

// Changing prices must not replace the drawer between pointerdown and pointerup.
export function updateGarage(drawer, hud, upgrades, selected, view) {
  setHtml(drawer, renderGarage(hud, upgrades, selected, view));
  const quotes = hud.durabilityRepairQuote;
  if (!quotes?.length || selected === 'hq') return;

  for (const button of drawer.querySelectorAll('[data-action="repair-component"]')) {
    const { kind, track } = button.dataset;
    const quote = kind && quotes.find(q => q.kind === kind && q.key === track);
    const cost = quote ? quote.cost : quotes.reduce((sum, q) => sum + q.cost, 0);
    const price = '$' + money(cost);
    let label = quote ? `${Math.floor(quote.durability)}% · ${price}` : `${t('Repair all')} · ${price}`;
    if (kind === 'module') label = `${t('Repair')} ${quote.label} ${label}`;
    if (kind === 'component') {
      const description = `${t('Repair')} ${label}`;
      setAttr(button, 'title', description);
      setAttr(button, 'aria-label', description);
    }
    const caption = button.lastElementChild;
    if (caption.textContent !== label) caption.textContent = label;
    const disabled = (hud.credits ?? 0) < cost;
    if (button.disabled !== disabled) button.disabled = disabled;
  }
}

function renderGarage(hud, upgrades, selected = 'cannon', view = 'front') {
  const isHqTab = selected === 'hq';
  const isComponentsTab = !isHqTab;
  const track = GARAGE_TRACKS.find(item => item.key === selected) || GARAGE_TRACKS[0];
  const tier = upgrades[track.key] || 1;
  const maxed = tier >= 5;
  const current = PLAYER_UPGRADES[track.key][tier - 1];
  const next = PLAYER_UPGRADES[track.key][Math.min(tier, 4)];
  const credits = hud.credits ?? 0;
  const apsPrice = APS.CHARGE_CREDIT_PRICE || 1000;
  const apsTotal = hud.apsTotal ?? 0;
  const purchasedFrame = upgrades.frame || 1;
  const apsMax = hud.apsMaxAmmo ?? getMaxApsAmmo(purchasedFrame);
  const missileTotal = hud.missileAmmo || 0;
  const missileMax = hud.missileMaxAmmo ?? getMaxMissileAmmo(purchasedFrame);
  const apsOwned = Boolean(hud.apsOwned);
  const atgmOwned = Boolean(hud.atgmOwned);
  const reconDroneOwned = Boolean(hud.reconDroneOwned);
  const smokeOwned = Boolean(hud.smokeOwned);
  const smokeTotal = hud.smokeCharges ?? 0;
  const smokeMax = hud.smokeMaxCharges ?? getMaxSmokeCharges(purchasedFrame);
  const smokePrice = SMOKE.CHARGE_CREDIT_PRICE || 300;
  const apsModulePrice = APS.MODULE_CREDIT_PRICE || 3000;
  const atgmModulePrice = MISSILE.MODULE_CREDIT_PRICE || 3500;
  const reconDronePrice = DRONE_CONFIGS.RECON_DRONE.creditPrice;
  const smokeModulePrice = SMOKE.MODULE_CREDIT_PRICE || 500;

  // Upgrade preview compares installed tiers; a damaged component must be repaired first.
  const nextUpgrades = { ...upgrades, [track.key]: Math.min(5, tier + 1) };
  const before = garageStats(upgrades, hud);
  const after = garageStats(nextUpgrades, hud);
  before.apsMaxAmmo = getMaxApsAmmo(purchasedFrame);
  after.apsMaxAmmo = getMaxApsAmmo(Math.min(5, purchasedFrame + 1));
  before.missileMaxAmmo = getMaxMissileAmmo(purchasedFrame);
  after.missileMaxAmmo = getMaxMissileAmmo(Math.min(5, purchasedFrame + 1));
  before.cannonMaxAmmo = getMaxCannonAmmo(purchasedFrame);
  after.cannonMaxAmmo = getMaxCannonAmmo(Math.min(5, purchasedFrame + 1));
  before.smokeMaxCharges = getMaxSmokeCharges(purchasedFrame);
  after.smokeMaxCharges = getMaxSmokeCharges(Math.min(5, purchasedFrame + 1));

  const bars = level => `<span class="garage-tier-bars" aria-label="${t('Tier {n} of 5', { n: level })}">${[1, 2, 3, 4, 5].map(i => `<i class="${i <= level ? 'filled' : ''}"></i>`).join('')}</span>`;
  const hqTree = hud.hqTree || createDefaultHqTree();
  // Damaged items with their quick-repair price; `faults` marks damaged components on the blueprint.
  const repairQuote = hud.durabilityRepairQuote || [];
  const componentQuote = Object.fromEntries(repairQuote.filter((q) => q.kind === 'component').map((q) => [q.key, q]));
  const faults = Object.fromEntries(Object.keys(componentQuote).map((key) => [key, true]));
  const radarBeforeSpec = PLAYER_UPGRADES.radar[(upgrades.radar || 1) - 1];
  const radarAfterSpec = PLAYER_UPGRADES.radar[(nextUpgrades.radar || 1) - 1];
  const radarRangeBefore = radarBeforeSpec?.radarRangeCells ?? RADAR_RANGE_CELLS;
  const radarRangeAfter = radarAfterSpec?.radarRangeCells ?? RADAR_RANGE_CELLS;
  const throughCoverBefore = radarBeforeSpec?.throughObstacleCells || 0;
  const throughCoverAfter = radarAfterSpec?.throughObstacleCells || 0;
  const profileMode = hud.profileMode || 'campaign';
  const playerRankId = hud.playerRankId || 'recruit';
  const visibleHqNodes = profileMode === 'survival'
    ? HQ_TREE_NODES.filter(n => n.id !== 'HQ_FORTIFICATION')
    : HQ_TREE_NODES;
  const hqTotalLevels = visibleHqNodes.reduce((sum, n) => sum + getHqNodeLevel(hqTree, n.id), 0);
  const hqMaxLevels = visibleHqNodes.length * HQ_TREE_MAX_LEVEL;

  const supplyDesc = {
    aps: N_('Auto-intercepts incoming shells & missiles'),
    missile: N_('Fires homing rockets at enemy tanks'),
    recon: N_('Scouts terrain and reveals hidden enemies'),
    smoke: N_('Deploys smoke cloud to break enemy aim'),
  };

  const supplyCard = (kind, sourceLabel, count, max, unitPrice, action, amountLabel) => {
    const label = t(sourceLabel);
    const descText = t(supplyDesc[kind]);
    const full = count >= max;
    const affordable = credits >= unitPrice;
    const pct = max > 0 ? Math.min(100, Math.round((count / max) * 100)) : 0;
    const icon = kind === 'aps'
      ? '<path d="M32 6L52 14V29C52 43 43.2 53.5 32 58C20.8 53.5 12 43 12 29V14L32 6Z" fill="#0e2a3a" stroke="#38bdf8" stroke-width="2.5"/><path d="M32 11L47 17V29C47 39.8 40.3 48.2 32 52C23.7 48.2 17 39.8 17 29V17L32 11Z" fill="#164e63" opacity="0.75"/><path d="M23 32L29.5 38.5L42 25" fill="none" stroke="#7dd3fc" stroke-width="3.5" stroke-linecap="round" stroke-linejoin="round"/><path d="M48 16L58 8M51 22L60 20M45 11L49 4" stroke="#fbbf24" stroke-width="2.5" stroke-linecap="round"/><circle cx="51" cy="14" r="3.5" fill="#fef08a"/>'
      : kind === 'missile'
      ? '<path d="M49 15C44 12 34 15 26 23L19 30L34 45L41 38C49 30 52 20 49 15Z" fill="#334155" stroke="#e2e8f0" stroke-width="2.2"/><path d="M49 15C45 13 39 14 35 17L47 29C50 25 51 19 49 15Z" fill="#f97316"/><path d="M28 21L43 36" stroke="#fbbf24" stroke-width="3"/><path d="M23 26L12 27L17 35M38 41L37 52L29 47" fill="#64748b" stroke="#cbd5e1" stroke-width="2" stroke-linejoin="round"/><path d="M19 40L9 53L18 47L14 55L24 45Z" fill="#f59e0b"/><path d="M19 41L14 49L23 44Z" fill="#fef08a"/>'
      : kind === 'recon'
      ? '<circle cx="15" cy="15" r="9" fill="#064e3b" fill-opacity="0.55" stroke="#34d399" stroke-width="2"/><circle cx="49" cy="15" r="9" fill="#064e3b" fill-opacity="0.55" stroke="#34d399" stroke-width="2"/><circle cx="15" cy="49" r="9" fill="#064e3b" fill-opacity="0.55" stroke="#34d399" stroke-width="2"/><circle cx="49" cy="49" r="9" fill="#064e3b" fill-opacity="0.55" stroke="#34d399" stroke-width="2"/><path d="M15 15L26 26M49 15L38 26M15 49L26 38M49 49L38 38" stroke="#94a3b8" stroke-width="3.5" stroke-linecap="round"/><rect x="24" y="24" width="16" height="16" rx="4" fill="#1e293b" stroke="#34d399" stroke-width="2.2"/><circle cx="32" cy="32" r="4.5" fill="#10b981"/><circle cx="33.5" cy="30.5" r="1.5" fill="#ecfdf5"/><circle cx="15" cy="15" r="2.5" fill="#6ee7b7"/><circle cx="49" cy="15" r="2.5" fill="#6ee7b7"/><circle cx="15" cy="49" r="2.5" fill="#6ee7b7"/><circle cx="49" cy="49" r="2.5" fill="#6ee7b7"/>'
      : kind === 'smoke'
      ? '<path d="M17 31C11 31 7 26.5 8 21C9 16 13.5 13 18.5 14C21.5 8.5 28.5 7 34 10.5C39.5 8 46.5 10.5 48.5 16C53.5 17 56.5 21.5 55.5 26.5C54.5 31 50 33.5 45 33.5H17Z" fill="#cbd5e1" fill-opacity="0.88" stroke="#f8fafc" stroke-width="2"/><path d="M22 28C18 28 15 25 16 21.5C17 18.5 20.5 17 24 18C26.5 14.5 32 14 36 16.5C40 15 44.5 17.5 45.5 21.5C48.5 22 50 25 49 27.5C48 29.5 45.5 30.5 42.5 30.5H22Z" fill="#f1f5f9" opacity="0.65"/><rect x="22" y="34" width="20" height="22" rx="3" fill="#334155" stroke="#94a3b8" stroke-width="2.2"/><rect x="26" y="30" width="12" height="4" rx="1" fill="#64748b" stroke="#cbd5e1" stroke-width="1.5"/><rect x="22" y="42" width="20" height="5" fill="#eab308"/><circle cx="18" cy="34" r="3" fill="none" stroke="#e2e8f0" stroke-width="2"/>'
      : '<path d="M25 25L32 7L39 25V49H25V25Z" fill="#334155" stroke="#7dd3fc" stroke-width="2.2" stroke-linejoin="round"/><path d="M26 25L32 8L38 25H26Z" fill="#38bdf8"/><rect x="25" y="25" width="14" height="5" fill="#f59e0b"/><rect x="25" y="32" width="14" height="17" fill="#b45309" opacity="0.9"/><rect x="22" y="49" width="20" height="6" rx="1.5" fill="#d97706" stroke="#fde68a" stroke-width="1.8"/><line x1="29" y1="15" x2="29" y2="46" stroke="#e0f2fe" stroke-width="1.8" stroke-linecap="round" opacity="0.55"/>';
    const glyph = `<svg viewBox="0 0 64 64" fill="none" aria-hidden="true">${icon}</svg>`;
    const slot = (stateClass, stockHtml, fillPct, actionsHtml) => `
      <div class="garage-ammo-slot supply-${kind} ${stateClass}" title="${escape(`${label} — ${descText}`)}">
        <div class="garage-ammo-visual">${glyph}</div>
        <strong class="garage-ammo-name">${label}</strong>
        <div class="garage-ammo-stock">${stockHtml}</div>
        <div class="garage-ammo-bar" aria-hidden="true"><i style="width:${fillPct}%"></i></div>
        <div class="garage-ammo-actions">${actionsHtml}</div>
      </div>
    `;

    if (kind === 'recon' || (kind === 'smoke' && !smokeOwned) || (kind === 'aps' && !apsOwned) || (kind === 'missile' && !atgmOwned)) {
      const modOwned = kind === 'recon' ? full : false;
      const modPrice = kind === 'aps' ? apsModulePrice : kind === 'missile' ? atgmModulePrice : kind === 'smoke' ? smokeModulePrice : unitPrice;
      const modAction = kind === 'aps' ? 'buy-aps-module' : kind === 'missile' ? 'buy-atgm-module' : kind === 'smoke' ? 'buy-smoke-module' : action;
      const modAffordable = credits >= modPrice;
      const modTitle = modOwned
        ? `${label} — ${t('INSTALLED')}`
        : !modAffordable
        ? `${label} — ${t('Insufficient credits (${cost})', { cost: money(modPrice) })}`
        : `${label} — $${money(modPrice)}`;
      return slot(
        modOwned ? 'is-full' : 'is-uninstalled',
        modOwned ? '<b class="is-ok">✓</b>' : '<b class="is-off">—</b>',
        modOwned ? 100 : 0,
        modOwned
          ? `<div class="garage-ammo-installed">${t('INSTALLED')}</div>`
          : `<button
              type="button"
              class="garage-ammo-btn is-install"
              data-action="${modAction}"
              title="${escape(modTitle)}"
              ${modAffordable ? '' : 'disabled'}
            ><span>${t('Install')}</span><b>$${money(modPrice)}</b></button>`
      );
    }

    const missing = Math.max(0, max - count);
    const affordableUnits = Math.floor(credits / unitPrice);
    const maxUnits = Math.min(missing, affordableUnits);
    const maxCost = maxUnits * unitPrice;
    const primaryTitle = full
      ? `${label} — ${t('Magazine is full')}`
      : !affordable
      ? `${label} — ${t('Insufficient credits (${cost})', { cost: money(unitPrice) })}`
      : `${label} — ${t('Buy {amount} for ${cost}', { amount: amountLabel, cost: money(unitPrice) })}`;
    const maxTitle = full
      ? `${label} — ${t('Magazine is full')}`
      : maxUnits <= 0
      ? `${label} — ${t('Insufficient credits (${cost})', { cost: money(unitPrice) })}`
      : `${label} — ${t('Fill to max (${cost})', { cost: money(maxCost) })}`;

    return slot(
      full ? 'is-full' : count === 0 ? 'is-empty' : '',
      `<b>${count}</b><small>/ ${max}</small>
      <button
        type="button"
        class="garage-ammo-max"
        data-action="buy-max-supply"
        data-kind="${kind}"
        title="${escape(maxTitle)}"
        ${full || maxUnits <= 0 ? 'disabled' : ''}
      >${t('MAX')}</button>`,
      pct,
      `<button
        type="button"
        class="garage-ammo-btn"
        data-action="${action}"
        title="${escape(primaryTitle)}"
        ${full || !affordable ? 'disabled' : ''}
      ><span>${amountLabel}</span><b>$${money(unitPrice)}</b></button>`
    );
  };

  const trackCosts = hud.trackUpgradeCosts || { 2: 300, 3: 750, 4: 1500, 5: 3000 };
  const leftTracks = ['cannon', 'armor', 'chassis'];
  const rightTracks = ['radar', 'frame', 'engine'];
  const bpOrder = [...leftTracks, ...rightTracks];
  const cannonAnchorX = blueprintCannonAnchorX(upgrades.cannon);
  const bpAnchors = {
    cannon: { points: `0,62 54,62 ${cannonAnchorX},82`, cx: cannonAnchorX, cy: 82 },
    armor: { points: '0,190 42,190 76,174', cx: 76, cy: 174 },
    chassis: { points: '0,318 24,318 45,264', cx: 45, cy: 264 },
    radar: { points: `220,62 168,62 ${BLUEPRINT_RADAR_ANCHOR.cx},${BLUEPRINT_RADAR_ANCHOR.cy}`, ...BLUEPRINT_RADAR_ANCHOR },
    frame: { points: '220,190 178,190 156,204', cx: 156, cy: 204 },
    engine: { points: '220,318 168,318 122,258', cx: 122, cy: 258 },
  };

  const renderBpNode = key => {
    const item = GARAGE_TRACKS.find(g => g.key === key);
    const level = upgrades[item.key] || 1;
    const tierMeta = getUpgradeTierMeta(level);
    const currentSpec = PLAYER_UPGRADES[item.key][level - 1];
    const quote = componentQuote[item.key];
    const isFaulted = Boolean(quote);
    const itemMaxed = level >= 5;
    const itemCost = trackCosts[level + 1] || 0;
    const canBuy = !itemMaxed && !isFaulted && credits >= itemCost;
    const sideClass = leftTracks.includes(key) ? 'is-left' : 'is-right';
    const specText = currentNodeSummary(item.key, currentSpec, level);
    const upgradeTitle = canBuy
      ? `${t('UPGRADE')} · $${money(itemCost)}`
      : t('Insufficient credits (${cost})', { cost: money(itemCost) });

    const actionHtml = isFaulted
      ? `<button type="button" class="garage-bp-btn is-repair" data-action="repair-component" data-kind="component" data-track="${item.key}">${REPAIR_ICON}<span></span></button>`
      : itemMaxed
      ? `<div class="garage-bp-max">✓ ${t('MAX')}</div>`
      : `<button type="button" class="garage-bp-btn is-upgrade ${canBuy ? 'is-ready' : ''}" data-action="upgrade-track" data-track="${item.key}" title="${escape(upgradeTitle)}" ${canBuy ? '' : 'disabled'} aria-label="${t('UPGRADE')} · $${money(itemCost)}"><span class="garage-row-plus" aria-hidden="true">+</span><span>$${money(itemCost)}</span></button>`;

    return `
      <div
        class="garage-system garage-bp-node ${sideClass} tier-${level} ${item.key === track.key ? 'is-selected' : ''} ${isFaulted ? 'is-faulted' : ''} ${canBuy ? 'is-affordable' : ''} ${itemMaxed ? 'is-maxed' : ''}"
        data-track="${item.key}"
        style="--tier-color:${tierMeta.color};--tier-bg:${tierMeta.bg};--tier-bar:${tierMeta.bar}"
      >
        <div class="garage-bp-top">
          <span class="garage-bp-icon" aria-hidden="true">${TRACK_ICONS[item.key] || ''}</span>
          <span class="garage-tab-name">${t(item.label)}</span>
          <span class="garage-bp-tier">MK ${tierMeta.roman}</span>
        </div>
        <div class="garage-bp-spec" title="${escape(specText)}">${escape(specText)}</div>
        ${bars(level)}
        ${actionHtml}
      </div>
    `;
  };

  const componentsPanelHtml = `
    <nav class="garage-blueprint" aria-label="${t('Tank upgrade systems')}">
      <div class="garage-blueprint-stage">
        <div class="garage-bp-layout">
          <div class="garage-bp-col is-left">
            ${leftTracks.map(renderBpNode).join('')}
          </div>
          <div class="garage-bp-center">
            <svg class="garage-blueprint-svg" viewBox="0 0 220 380" preserveAspectRatio="xMidYMid meet" aria-hidden="true">
              <g class="bp-grid">
                <line x1="12" y1="62" x2="208" y2="62" />
                <line x1="12" y1="190" x2="208" y2="190" />
                <line x1="12" y1="318" x2="208" y2="318" />
                <line x1="110" y1="14" x2="110" y2="366" />
              </g>
              ${renderBlueprintTank(upgrades, { aps: apsOwned, atgm: atgmOwned, smoke: smokeOwned }, { selected: track.key, faults })}
              ${bpOrder.map(key => {
                const anchor = bpAnchors[key];
                const isSel = key === track.key;
                const isFlt = Boolean(faults[key]);
                const cls = `${isSel ? 'is-active' : ''} ${isFlt ? 'is-faulted' : ''}`.trim();
                return `
                  <g class="bp-connector ${cls}">
                    <polyline points="${anchor.points}" />
                    ${isSel || isFlt ? `<circle cx="${anchor.cx}" cy="${anchor.cy}" r="9" class="bp-anchor-ring" />` : ''}
                    <circle cx="${anchor.cx}" cy="${anchor.cy}" r="5.5" />
                  </g>
                `;
              }).join('')}
            </svg>
          </div>
          <div class="garage-bp-col is-right">
            ${rightTracks.map(renderBpNode).join('')}
          </div>
        </div>
      </div>
    </nav>
  `;

  const moduleQuotes = repairQuote.filter((q) => q.kind === 'module');
  const repairStripHtml = repairQuote.length
    ? `
    <section class="garage-repair-strip" aria-label="${t('Repairs')}">
      ${moduleQuotes.map((q) => `<button type="button" class="garage-bp-btn is-repair" data-action="repair-component" data-kind="module" data-track="${q.key}"><span></span></button>`).join('')}
      <button type="button" class="garage-bp-btn is-repair is-repair-all" data-action="repair-component"><span></span></button>
    </section>`
    : '';

  const suppliesSectionHtml = `
    <section class="garage-ammo-rack" aria-label="${t('AMMUNITION &amp; CHARGES')}">
      <div class="garage-ammo-rack-label">${t('AMMUNITION &amp; CHARGES')}</div>
      <div class="garage-ammo-grid">
        ${supplyCard('aps', N_('APS'), apsTotal, apsMax, apsPrice, 'buy-aps-charge', '+1')}
        ${supplyCard('missile', N_('Missile'), missileTotal, missileMax, MISSILE.CREDIT_PRICE, 'buy-missile', '+1')}
        ${supplyCard('recon', N_('Recon Drone'), reconDroneOwned ? 1 : 0, 1, reconDronePrice, 'buy-recon-drone', t('BUY'))}
        ${supplyCard('smoke', N_('Smoke Screen'), smokeTotal, smokeMax, smokePrice, 'buy-smoke-charge', '+1')}
      </div>
    </section>
  `;

  const hqPanelHtml = `
    <div class="garage-hq-panel">
        ${HQ_TREE_BRANCHES.map(branch => {
          const nodes = visibleHqNodes.filter(n => n.branch === branch.id);
          if (!nodes.length) return '';
          return `
            <section class="garage-hq-branch branch-${branch.id}" aria-label="${escape(t(branch.label))}">
              <div class="garage-hq-nodes">
                ${nodes.map(node => {
                  const lvl = getHqNodeLevel(hqTree, node.id);
                  const maxedNode = lvl >= HQ_TREE_MAX_LEVEL;
                  const currSpec = node.levels[lvl - 1];
                  const nextSpec = maxedNode ? null : node.levels[lvl];
                  const check = canUpgradeHqNode({
                    hqTree,
                    nodeId: node.id,
                    credits,
                    playerRankId,
                    profileMode,
                  });
                  const pips = Array.from({ length: HQ_TREE_MAX_LEVEL }, (_, i) => `<i class="${i < lvl ? 'filled' : ''}"></i>`).join('');
                  const btnLabel = check.cost != null ? `$${money(check.cost)}` : '—';
                  const stateClass = maxedNode
                    ? 'is-maxed'
                    : check.reasonCode === 'RANK'
                    ? 'is-locked'
                    : check.ok
                    ? 'is-ready'
                    : '';
                  const isRankLocked = check.reasonCode === 'RANK';
                  return `
                    <div class="garage-hq-node ${stateClass}" title="${escape(t(node.summary))}">
                      <div class="garage-hq-art">${HQ_NODE_SILHOUETTES[node.id] || ''}</div>
                      <div class="garage-hq-body">
                        <div class="garage-hq-title">
                          <strong>${escape(t(node.name))}</strong>
                          <span class="garage-hq-pips" aria-hidden="true">${pips}</span>
                        </div>
                        <div class="garage-hq-stats">
                          <span class="garage-hq-effect">${escape(t(currSpec.label))}</span>
                          ${nextSpec ? `<span class="garage-hq-arrow" aria-hidden="true">→</span><span class="garage-hq-next">${escape(t(nextSpec.label))}</span>` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        class="garage-hq-btn ${isRankLocked ? 'is-rank-locked' : ''}"
                        data-action="upgrade-hq-node"
                        data-node="${node.id}"
                        ${check.ok ? '' : 'disabled'}
                        title="${escape(check.reason || t(node.summary))}"
                      >
                        ${maxedNode
                          ? t('MAXED')
                          : (check.ok || check.reasonCode === 'CREDITS')
                          ? `<small>${t('UPGRADE')}</small><b>${btnLabel}</b>`
                          : `${HQ_LOCK_ICON}<span>${escape(check.reason)}</span>`}
                      </button>
                    </div>
                  `;
                }).join('')}
              </div>
            </section>
          `;
        }).join('')}
    </div>
  `;

  const showPreview = isComponentsTab && !maxed;
  const statItem = (labelKey, curVal, nextVal, unit, lowerBetter = false) => {
    const delta = nextVal - curVal;
    const hasDelta = showPreview && Math.abs(delta) > 0.001;
    const good = lowerBetter ? delta < 0 : delta > 0;
    return `
      <div class="garage-tele-row">
        <span class="garage-tele-label">${t(labelKey)}</span>
        <div class="garage-tele-vals">
          <strong class="garage-tele-cur">${number(curVal)}${unit}</strong>
          ${hasDelta ? `<span class="garage-tele-next ${good ? 'is-good' : 'is-warn'}">→ ${number(nextVal)}${unit}</span>` : ''}
        </div>
      </div>
    `;
  };

  return `
    <aside class="garage-sidebar" aria-label="${t('Garage upgrades and supplies')}">
      <div class="garage-sidebar-head">
        <div class="garage-brand">
          <h1>${t('GARAGE')}</h1>
          <span class="garage-status-pill">${hud.isGaragePaused ? t('PAUSED') : t('SERVICE BAY')}</span>
        </div>
        <div class="garage-wallet">
          <span>${t('CREDITS')}</span>
          <strong>$${money(credits)}</strong>
        </div>
      </div>

      <div class="garage-mode-switcher is-two" role="tablist" aria-label="${t('Garage sections')}">
        <button
          type="button"
          class="garage-mode-btn ${isComponentsTab ? 'is-active' : ''}"
          data-action="garage-select"
          data-track="cannon"
          aria-selected="${isComponentsTab}"
        >${t('COMPONENTS')}</button>
        <button
          type="button"
          class="garage-mode-btn ${isHqTab ? 'is-active' : ''}"
          data-action="garage-select"
          data-track="hq"
          aria-selected="${isHqTab}"
        >${t('HQ COMMAND')} <small>${hqTotalLevels}/${hqMaxLevels}</small></button>
      </div>

      ${isHqTab ? hqPanelHtml : `${componentsPanelHtml}${repairStripHtml}${suppliesSectionHtml}`}
    </aside>

    <section class="garage-visual" aria-label="${t('Player tank in the garage')}">
      <div class="garage-stage-window"></div>
      <div class="garage-stage-top">
        <div class="garage-vehicle-label">
          <span class="garage-eyebrow">${t('ASSIGNED VEHICLE')}</span>
          <h2>${t('PLAYER')} <span>${t('MBT')}</span></h2>
        </div>
        <button class="garage-exit" data-action="toggle-upgrades" aria-label="${t('Close garage')}">
          ${hud.isGaragePaused ? t('Return to battle') : t('Back to operations')} <kbd>ESC</kbd>
        </button>
      </div>

      ${isComponentsTab ? `
        <svg class="garage-callout-svg" aria-hidden="true">
          <polyline id="garage-callout-line" class="garage-callout-line" points="" />
          <circle id="garage-callout-ring" class="garage-callout-ring" r="7" cx="-50" cy="-50" />
          <circle id="garage-callout-dot" class="garage-callout-dot" r="3" cx="-50" cy="-50" />
        </svg>
        <aside class="garage-callout-card pos-${track.key}" data-callout-track="${track.key}" aria-label="${t('Selected component details')}">
          <div class="garage-callout-head">
            <span class="garage-eyebrow">${escape(t(track.role))} · ${maxed ? t('MAX TIER') : t('TIER {from} → {to}', { from: tier, to: tier + 1 })}</span>
            <strong>${escape(t(current.name))}</strong>
          </div>
          <p class="garage-callout-desc">${escape(t(current.description || track.summary))}</p>
          ${!maxed ? `
            <div class="garage-callout-next">
              <span>${t('NEXT: {name}', { name: escape(t(next.name)) })}</span>
              <p>${escape(t(next.description))}</p>
            </div>
          ` : ''}
          ${track.key === 'chassis' ? `<div class="garage-capability">${after.canCrossWater ? (after.canHover || after.waterSpeedMultiplier >= 1 ? `✓ ${t('Water crossing (full speed)')}` : `✓ ${t('Water crossing ({pct}% speed)', { pct: Math.round(after.waterSpeedMultiplier * 100) })}`) : t('Land traversal')} · ${after.allTerrain ? t('All-terrain traction') : t('Standard traction')}</div>` : ''}
        </aside>
      ` : ''}

      <aside class="garage-telemetry-card" aria-label="${t('Tank specifications summary')}">
        <div class="garage-tele-head">
          <span>${t('TANK SUMMARY')}</span>
          <small>${t('CURRENT SPECS')}</small>
        </div>
        <div class="garage-tele-grid">
          ${statItem(N_('Durability'), before.maxHP, after.maxHP, ' HP')}
          ${statItem(N_('Armor'), before.armor, after.armor, '%')}
          ${statItem(N_('Damage'), before.damage, after.damage, '')}
          ${statItem(N_('Penetration'), before.penetration, after.penetration, '%')}
          ${statItem(N_('Reload'), before.fireCooldown, after.fireCooldown, ' s', true)}
          ${statItem(N_('Speed'), before.moveSpeed, after.moveSpeed, ' c/s')}
          ${statItem(N_('Mass'), before.totalMass, after.totalMass, ' t', true)}
          ${statItem(N_('Shells capacity'), before.cannonMaxAmmo, after.cannonMaxAmmo, '')}
          ${statItem(N_('APS capacity'), before.apsMaxAmmo, after.apsMaxAmmo, '')}
          ${statItem(N_('Missile capacity'), before.missileMaxAmmo, after.missileMaxAmmo, '')}
        ${statItem(N_('Smoke capacity'), before.smokeMaxCharges, after.smokeMaxCharges, '')}
          ${statItem(N_('Radar range'), radarRangeBefore, radarRangeAfter, ' c')}
          ${statItem(N_('Through-cover'), throughCoverBefore, throughCoverAfter, ' c')}
        </div>
      </aside>

      <div class="garage-stage-bottom">
        <div class="garage-view-controls" aria-label="${t('Tank viewing angle')}">
          ${['front', 'side', 'rear'].map(item => `<button data-action="garage-view" data-view="${item}" aria-pressed="${view === item}" class="${view === item ? 'is-selected' : ''}">${item === 'front' ? t('Overview') : item === 'side' ? t('Side view') : t('Rear view')}</button>`).join('')}
        </div>
      </div>
    </section>
  `;
}
