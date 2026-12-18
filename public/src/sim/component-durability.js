/**
 * Component & module durability core (pure, no engine state).
 *
 * A durability record holds 0..MAX per core component and per installed module:
 *   { components: { cannon: 100, ... }, modules: { APS_MODULE: 100, ... } }
 * Every full BAND lost drops a leveled component one tier (floored at I); at 0 the item stops
 * working. One hit damages exactly one item. See docs/component-durability-plan.md.
 */
import { COMPONENT_DURABILITY } from '../game/constants.js';

const { MAX, BAND } = COMPONENT_DURABILITY;

const clamp = (v) => Math.max(0, Math.min(MAX, Number(v) || 0));

/**
 * @param {{ components?: string[], modules?: string[] }} parts  component keys and module ids
 */
export function createDurability({ components = [], modules = [] } = {}) {
  return {
    components: Object.fromEntries(components.map((key) => [key, MAX])),
    modules: Object.fromEntries(modules.map((id) => [id, MAX])),
  };
}

/** Bands lost: 0 while above MAX - BAND, one more per full BAND lost; `MAX / BAND` at 0. */
function bandIndex(durability) {
  const d = clamp(durability);
  if (d <= 0) return Math.round(MAX / BAND);
  return Math.floor((MAX - d) / BAND);
}

function isOperational(durability) {
  return clamp(durability) > 0;
}

/** Tier a leveled component works at: purchased tier minus lost bands, never below I. */
export function effectiveTier(purchasedTier, durability) {
  const tier = Math.max(1, Math.floor(purchasedTier) || 1);
  return Math.max(1, tier - Math.min(bandIndex(durability), MAX / BAND - 1));
}

/** Frame effect multipliers for the frame's current durability. */
function frameBandModifiers(durability) {
  const bands = COMPONENT_DURABILITY.FRAME_BANDS;
  return bands[Math.min(bandIndex(durability), bands.length - 1)];
}

/** Movement / gunnery multipliers and failure flags for a durability record. */
export function durabilityModifiers(record) {
  const c = record?.components || {};
  const has = (key) => Object.hasOwn(c, key);
  const frame = has('frame') ? frameBandModifiers(c.frame) : COMPONENT_DURABILITY.FRAME_BANDS[0];
  return {
    immobilized: (has('chassis') && !isOperational(c.chassis)) || (has('engine') && !isOperational(c.engine)),
    cannonDisabled: has('cannon') && !isOperational(c.cannon),
    radarDisabled: has('radar') && !isOperational(c.radar),
    armorDisabled: has('armor') && !isOperational(c.armor),
    turretTurnMultiplier: frame.turretTraverse,
    movingSpread: frame.movingSpread,
    reloadMultiplier: frame.reload,
  };
}

/** True when the item is present and above 0 (missing items count as not operational). */
export function isItemOperational(record, kind, key) {
  const bucket = record?.[kind === 'module' ? 'modules' : 'components'];
  return Boolean(bucket && Object.hasOwn(bucket, key) && isOperational(bucket[key]));
}

/** Hull aspect → zone key used by ZONE_WEIGHTS / MODULE_ZONES. */
function zoneOf({ zone, aspect } = {}) {
  if (zone === 'turret') return 'turret';
  if (aspect === 'left' || aspect === 'right') return 'side';
  if (aspect === 'rear') return 'rear';
  return 'front';
}

function weightedPick(entries, random) {
  const total = entries.reduce((sum, e) => sum + e.weight, 0);
  if (!(total > 0)) return null;
  let roll = random() * total;
  for (const e of entries) {
    roll -= e.weight;
    if (roll < 0) return e.target;
  }
  return entries.at(-1).target;
}

/**
 * Picks the single item a hit damages.
 * @param {object} record  durability record
 * @param {{ zone?: string, aspect?: string, cause?: 'hit'|'splash', forceComponent?: string }} hit
 * @returns {{ kind: 'component'|'module', key: string } | null}
 */
export function pickHitTarget(record, hit = {}, random = Math.random) {
  if (!record) return null;
  const componentKeys = Object.keys(record.components || {});
  const moduleIds = Object.keys(record.modules || {});

  if (hit.forceComponent) {
    return componentKeys.includes(hit.forceComponent) ? { kind: 'component', key: hit.forceComponent } : null;
  }
  if (hit.cause === 'splash') {
    const all = [
      ...componentKeys.map((key) => ({ target: { kind: 'component', key }, weight: 1 })),
      ...moduleIds.map((key) => ({ target: { kind: 'module', key }, weight: 1 })),
    ];
    return weightedPick(all, random);
  }

  const zone = zoneOf(hit);
  const weights = COMPONENT_DURABILITY.ZONE_WEIGHTS[zone];
  const componentEntries = componentKeys
    .map((key) => ({ target: { kind: 'component', key }, weight: weights[key] || 0 }))
    .filter((e) => e.weight > 0);
  const heaviest = componentEntries.reduce((max, e) => Math.max(max, e.weight), 0);
  const moduleWeight = heaviest * COMPONENT_DURABILITY.MODULE_WEIGHT_RATIO;
  const moduleEntries = moduleIds
    .filter((id) => COMPONENT_DURABILITY.MODULE_ZONES[id] === zone)
    .map((key) => ({ target: { kind: 'module', key }, weight: moduleWeight }));
  return weightedPick([...componentEntries, ...moduleEntries], random);
}

/** Durability damage of a hit: its own amount, else the mine / splash / plain-hit default. */
export function hitDamageAmount(hit = {}) {
  if (hit.amount != null) return hit.amount;
  if (hit.forceComponent) return COMPONENT_DURABILITY.MINE_DAMAGE;
  if (hit.cause === 'splash') return COMPONENT_DURABILITY.DEFAULT_HIT_DAMAGE * COMPONENT_DURABILITY.SPLASH_RATIO;
  return COMPONENT_DURABILITY.DEFAULT_HIT_DAMAGE;
}

/**
 * Deals durability damage to one item.
 * @returns {{ kind, key, before, after, bandsLost, disabled } | null}
 */
export function applyDurabilityDamage(record, target, amount) {
  const bucket = target && record?.[target.kind === 'module' ? 'modules' : 'components'];
  if (!bucket || !Object.hasOwn(bucket, target.key) || !(amount > 0)) return null;
  const before = bucket[target.key];
  const after = clamp(before - amount);
  bucket[target.key] = after;
  return {
    kind: target.kind,
    key: target.key,
    before,
    after,
    bandsLost: bandIndex(after) - bandIndex(before),
    disabled: before > 0 && after <= 0,
  };
}

function forEachItem(record, fn) {
  for (const bucket of [record?.components, record?.modules]) {
    if (!bucket) continue;
    for (const key of Object.keys(bucket)) bucket[key] = clamp(fn(bucket[key]));
  }
}

/** Restores `fraction` of MAX to every item (repair drone, engineer). */
export function repairFraction(record, fraction) {
  const amount = MAX * Math.max(0, fraction);
  forEachItem(record, (d) => d + amount);
}

/** Continuous repair at `pctPerSec` percent of MAX per second (base). */
export function repairTick(record, pctPerSec, dt) {
  const amount = (MAX * Math.max(0, pctPerSec) * Math.max(0, dt)) / 100;
  forEachItem(record, (d) => d + amount);
}

export function needsRepair(record) {
  return [record?.components, record?.modules].some(
    (bucket) => bucket && Object.values(bucket).some((d) => d < MAX)
  );
}

const missingFraction = (durability) => (MAX - clamp(durability)) / MAX;

/** Garage price to restore a component to full: per-tier price x purchased tier x missing share. */
export function componentRepairCost(purchasedTier, durability) {
  const tier = Math.max(1, Math.floor(purchasedTier) || 1);
  return Math.ceil(COMPONENT_DURABILITY.COMPONENT_REPAIR_COST_PER_TIER * tier * missingFraction(durability));
}

/** Garage price to restore a module to full: share of its install price x missing share. */
export function moduleRepairCost(installPrice, durability) {
  return Math.ceil(COMPONENT_DURABILITY.MODULE_REPAIR_PRICE_RATIO * Math.max(0, installPrice || 0) * missingFraction(durability));
}
