/**
 * HQ Command Skill Tree: branches, 3-level node progression, rank gates, and bonus resolution.
 * Pure simulation module (zero DOM / Three.js dependencies).
 */

import { N_, t } from '../i18n/index.js';
import { getAirStrikeRequiredRank, isAirStrikeVariantUnlocked } from './medals.js';

export const HQ_TREE_MAX_LEVEL = 3;

export const HQ_TREE_BRANCHES = Object.freeze([
  Object.freeze({ id: 'air_strike', label: N_('Air Strike') }),
  Object.freeze({ id: 'logistics', label: N_('Logistics') }),
  Object.freeze({ id: 'hq_passives', label: N_('HQ & Recon') }),
]);

export const HQ_TREE_NODES = Object.freeze([
  // --- Branch 1: Air Strike ---
  Object.freeze({
    id: 'STRIKE_BOMBS',
    branch: 'air_strike',
    strikeVariantId: 'STRIKE_BOMBS',
    name: N_('Bomber Wing'),
    summary: N_('Increases bomb payload, blast radius, and damage per sortie.'),
    costs: Object.freeze([0, 1600, 3600]),
    levels: Object.freeze([
      Object.freeze({ bombCount: 3, radiusCells: 1.5, damage: 24, label: N_('3 bombs · 1.5c radius') }),
      Object.freeze({ bombCount: 4, radiusCells: 1.7, damage: 26, label: N_('4 bombs · 1.7c radius') }),
      Object.freeze({ bombCount: 5, radiusCells: 1.9, damage: 28, label: N_('5 bombs · 1.9c radius') }),
    ]),
  }),
  Object.freeze({
    id: 'STRIKE_MINES',
    branch: 'air_strike',
    strikeVariantId: 'STRIKE_MINES',
    name: N_('Carpet Air Mines'),
    summary: N_('Expands minefield density and drop zone coverage.'),
    costs: Object.freeze([0, 1800, 3800]),
    levels: Object.freeze([
      Object.freeze({ mineCount: 7, zoneHalfCells: 4.0, label: N_('7 mines · 4.0c zone') }),
      Object.freeze({ mineCount: 10, zoneHalfCells: 4.5, label: N_('10 mines · 4.5c zone') }),
      Object.freeze({ mineCount: 14, zoneHalfCells: 5.0, label: N_('14 mines · 5.0c zone') }),
    ]),
  }),
  Object.freeze({
    id: 'STRIKE_HELI',
    branch: 'air_strike',
    strikeVariantId: 'STRIKE_HELI',
    name: N_('Attack Helicopter'),
    summary: N_('Extends gunship patrol duration, patrol radius, rocket salvo size, and APS flares.'),
    costs: Object.freeze([0, 2000, 4200]),
    levels: Object.freeze([
      Object.freeze({ durationSec: 15, radiusCells: 6.5, rocketSalvoCount: 4, rocketSalvos: 2, autocannonAmmo: 20, apsCharges: 0, label: N_('15s · 2 salvos · 20 cannon · 0 APS') }),
      Object.freeze({ durationSec: 18, radiusCells: 8.0, rocketSalvoCount: 4, rocketSalvos: 3, autocannonAmmo: 30, apsCharges: 1, label: N_('18s · 3 salvos · 30 cannon · 1 APS') }),
      Object.freeze({ durationSec: 22, radiusCells: 9.5, rocketSalvoCount: 4, rocketSalvos: 4, autocannonAmmo: 40, apsCharges: 2, label: N_('22s · 4 salvos · 40 cannon · 2 APS') }),
    ]),
  }),
  Object.freeze({
    id: 'STRIKE_THERMO',
    branch: 'air_strike',
    strikeVariantId: 'STRIKE_THERMO',
    name: N_('Thermobaric Missile'),
    summary: N_('Boosts fuel-air blast radius, damage, and armor penetration.'),
    costs: Object.freeze([0, 2200, 4500]),
    levels: Object.freeze([
      Object.freeze({ radiusCells: 3.5, damage: 25, penetration: 25, label: N_('3.5c blast · 25 dmg') }),
      Object.freeze({ radiusCells: 4.2, damage: 30, penetration: 30, label: N_('4.2c blast · 30 dmg') }),
      Object.freeze({ radiusCells: 5.0, damage: 36, penetration: 35, label: N_('5.0c blast · 36 dmg') }),
    ]),
  }),
  Object.freeze({
    id: 'STRIKE_AC130',
    branch: 'air_strike',
    strikeVariantId: 'STRIKE_AC130',
    name: N_('AC-130 Spooky'),
    summary: N_('Extends gunship loiter time, patrol radius, and cannon fire rate.'),
    costs: Object.freeze([0, 2500, 5000]),
    levels: Object.freeze([
      Object.freeze({ durationSec: 15, fireIntervalSec: 0.7, radiusCells: 8.0, label: N_('15s loiter · 0.7s RoF') }),
      Object.freeze({ durationSec: 20, fireIntervalSec: 0.6, radiusCells: 9.5, label: N_('20s loiter · 0.6s RoF') }),
      Object.freeze({ durationSec: 25, fireIntervalSec: 0.5, radiusCells: 11.0, label: N_('25s loiter · 0.5s RoF') }),
    ]),
  }),

  // --- Branch 2: Logistics ---
  Object.freeze({
    id: 'AIRDROP',
    branch: 'logistics',
    strikeVariantId: null,
    name: N_('Supply Air Drop'),
    summary: N_('Increases the number of cannon shells delivered per Supply Air Drop.'),
    costs: Object.freeze([0, 1500, 3500]),
    levels: Object.freeze([
      Object.freeze({ shells: 15, label: N_('15 shells') }),
      Object.freeze({ shells: 30, label: N_('30 shells') }),
      Object.freeze({ shells: 50, label: N_('50 shells') }),
    ]),
  }),
  Object.freeze({
    id: 'REPAIR',
    branch: 'logistics',
    strikeVariantId: null,
    name: N_('Air Repair Drone'),
    summary: N_('Increases Repair Drone charges per mission, the share of hull and component durability restored, and repair speed.'),
    costs: Object.freeze([0, 1500, 3500]),
    levels: Object.freeze([
      Object.freeze({ maxCharges: 2, healPct: 20, durationSec: 3.5, label: N_('2 drones · +20% · 3.5s') }),
      Object.freeze({ maxCharges: 3, healPct: 35, durationSec: 3.0, label: N_('3 drones · +35% · 3.0s') }),
      Object.freeze({ maxCharges: 4, healPct: 50, durationSec: 2.5, label: N_('4 drones · +50% · 2.5s') }),
    ]),
  }),

  // --- Branch 3: HQ & Recon Passives ---
  Object.freeze({
    id: 'HQ_RADAR',
    branch: 'hq_passives',
    strikeVariantId: null,
    name: N_('HQ Radar'),
    summary: N_('Expands the Command Base radar radius, revealing enemies on the map and minimap through cover.'),
    costs: Object.freeze([0, 300, 1500]),
    levels: Object.freeze([
      Object.freeze({ hqRadarCells: 5, label: N_('5c HQ radar radius') }),
      Object.freeze({ hqRadarCells: 10, label: N_('10c HQ radar radius') }),
      Object.freeze({ hqRadarCells: 15, label: N_('15c HQ radar radius') }),
    ]),
  }),
  Object.freeze({
    id: 'HQ_FORTIFICATION',
    branch: 'hq_passives',
    strikeVariantId: null,
    name: N_('HQ Fortification'),
    summary: N_('Reinforces the Allied Command Base with extra structural HP.'),
    costs: Object.freeze([0, 1800, 4000]),
    levels: Object.freeze([
      Object.freeze({ baseHpMultiplier: 1.0, label: N_('+0% HQ HP') }),
      Object.freeze({ baseHpMultiplier: 1.25, label: N_('+25% HQ HP') }),
      Object.freeze({ baseHpMultiplier: 1.5, label: N_('+50% HQ HP') }),
    ]),
  }),
]);

const NODE_BY_ID = Object.freeze(
  Object.fromEntries(HQ_TREE_NODES.map((node) => [node.id, node]))
);

export function createDefaultHqTree() {
  const tree = {};
  for (const node of HQ_TREE_NODES) {
    tree[node.id] = 1;
  }
  return tree;
}

export function normalizeHqTree(raw) {
  const tree = createDefaultHqTree();
  if (!raw || typeof raw !== 'object') return tree;
  for (const node of HQ_TREE_NODES) {
    const val = Math.floor(Number(raw[node.id]) || 1);
    tree[node.id] = Math.max(1, Math.min(HQ_TREE_MAX_LEVEL, val));
  }
  return tree;
}

export function getHqNodeSpec(nodeId) {
  return NODE_BY_ID[nodeId] || null;
}

export function getHqNodeLevel(hqTree, nodeId) {
  const val = Math.floor(Number(hqTree?.[nodeId]) || 1);
  return Math.max(1, Math.min(HQ_TREE_MAX_LEVEL, val));
}

function getHqNodeNextCost(nodeId, currentLevel) {
  const spec = getHqNodeSpec(nodeId);
  if (!spec || currentLevel >= HQ_TREE_MAX_LEVEL) return null;
  return spec.costs[currentLevel] ?? null;
}

export function canUpgradeHqNode({
  hqTree,
  nodeId,
  credits = 0,
  playerRankId = 'recruit',
  profileMode = 'campaign',
}) {
  const spec = getHqNodeSpec(nodeId);
  if (!spec) {
    return { ok: false, reasonCode: 'UNKNOWN', reason: t('Unknown HQ node'), cost: null, nextLevel: null };
  }
  if (profileMode === 'survival' && nodeId === 'HQ_FORTIFICATION') {
    return { ok: false, reasonCode: 'UNAVAILABLE', reason: t('HQ is invulnerable in Survival'), cost: null, nextLevel: null };
  }
  const level = getHqNodeLevel(hqTree, nodeId);
  if (level >= HQ_TREE_MAX_LEVEL) {
    return { ok: false, reasonCode: 'MAX', reason: t('Maximum level reached'), cost: null, nextLevel: null };
  }
  if (
    profileMode === 'campaign' &&
    spec.strikeVariantId &&
    !isAirStrikeVariantUnlocked(spec.strikeVariantId, playerRankId, profileMode)
  ) {
    const reqRank = getAirStrikeRequiredRank(spec.strikeVariantId);
    return {
      ok: false,
      reasonCode: 'RANK',
      reason: t('REQUIRES RANK: {rank}', { rank: t(reqRank.title) }),
      cost: getHqNodeNextCost(nodeId, level),
      nextLevel: level + 1,
    };
  }
  const cost = getHqNodeNextCost(nodeId, level);
  if (cost == null || credits < cost) {
    return {
      ok: false,
      reasonCode: 'CREDITS',
      reason: t('Insufficient credits (${cost})', { cost: cost ?? 0 }),
      cost,
      nextLevel: level + 1,
    };
  }
  return { ok: true, reasonCode: 'OK', reason: '', cost, nextLevel: level + 1 };
}

export function upgradeHqNode(hqTree, nodeId) {
  const next = normalizeHqTree(hqTree);
  if (!NODE_BY_ID[nodeId]) return next;
  next[nodeId] = Math.min(HQ_TREE_MAX_LEVEL, next[nodeId] + 1);
  return next;
}

export function getHqBonuses(hqTree) {
  const tree = normalizeHqTree(hqTree);
  const levelData = (id) => NODE_BY_ID[id].levels[tree[id] - 1];

  const bombs = levelData('STRIKE_BOMBS');
  const mines = levelData('STRIKE_MINES');
  const heli = levelData('STRIKE_HELI');
  const thermo = levelData('STRIKE_THERMO');
  const ac130 = levelData('STRIKE_AC130');
  const airdrop = levelData('AIRDROP');
  const repair = levelData('REPAIR');
  const hqRadar = levelData('HQ_RADAR');
  const fort = levelData('HQ_FORTIFICATION');

  return {
    bombCount: bombs.bombCount,
    bombRadiusCells: bombs.radiusCells,
    bombDamage: bombs.damage,
    mineCount: mines.mineCount,
    mineZoneHalfCells: mines.zoneHalfCells,
    heliDurationSec: heli.durationSec,
    heliRadiusCells: heli.radiusCells,
    heliRocketSalvoCount: heli.rocketSalvoCount,
    heliRocketSalvos: heli.rocketSalvos,
    heliAutocannonAmmo: heli.autocannonAmmo,
    heliApsCharges: heli.apsCharges,
    thermoRadiusCells: thermo.radiusCells,
    thermoDamage: thermo.damage,
    thermoPenetration: thermo.penetration,
    ac130DurationSec: ac130.durationSec,
    ac130FireIntervalSec: ac130.fireIntervalSec,
    ac130RadiusCells: ac130.radiusCells,
    airdropShells: airdrop.shells,
    airdropAps: 0,
    airdropMissiles: 0,
    airdropRepairKits: 0,
    repairMaxCharges: repair.maxCharges,
    repairHealPct: repair.healPct,
    repairDurationSec: repair.durationSec,
    hqRadarCells: hqRadar.hqRadarCells,
    baseHpMultiplier: fort.baseHpMultiplier,
  };
}
