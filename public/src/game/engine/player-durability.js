/** Player component & module durability: hits, repairs, effective tiers and garage repair. */

import { APS, COMPONENT_DURABILITY, MISSILE, SMOKE, TILE_SIZE } from '../constants.js';
import { PLAYER_UPGRADES, UPGRADE } from '../components/index.js';
import { DRONE_CONFIGS } from '../vehicles/drones.js';
import { sound } from '../sound.js';
import {
  applyDurabilityDamage,
  componentRepairCost,
  createDurability,
  durabilityModifiers,
  effectiveTier,
  hitDamageAmount,
  isItemOperational,
  moduleRepairCost,
  needsRepair,
  pickHitTarget,
  repairFraction,
  repairTick,
} from '../../sim/component-durability.js';
import { N_, t } from '../../i18n/index.js';

/** Player core components, in garage order. */
const PLAYER_COMPONENT_KEYS = Object.freeze(['cannon', 'chassis', 'frame', 'engine', 'armor', 'radar']);

const ITEM_LABELS = Object.freeze({
  cannon: N_('Cannon'),
  chassis: N_('Chassis'),
  frame: N_('Frame'),
  engine: N_('Engine'),
  armor: N_('Armor'),
  radar: N_('Radar'),
  ROCKET_LAUNCHER: N_('ATGM Pod'),
  APS_MODULE: N_('APS'),
  SMOKE: N_('Smoke Discharger'),
  RECON_DRONE: N_('Recon Drone'),
});

const durabilityItemLabel = (key) => t(ITEM_LABELS[key] || key);

/** Garage install price of each player module, the base of its repair price. */
function moduleInstallPrice(id) {
  if (id === 'ROCKET_LAUNCHER') return MISSILE.MODULE_CREDIT_PRICE;
  if (id === 'APS_MODULE') return APS.MODULE_CREDIT_PRICE;
  if (id === 'SMOKE') return SMOKE.MODULE_CREDIT_PRICE;
  if (id === 'RECON_DRONE') return DRONE_CONFIGS.RECON_DRONE.creditPrice;
  return 0;
}

export class PlayerDurability {
  constructor(engine) {
    this.engine = engine;
  }

  installedModules() {
    const e = this.engine;
    const ids = [];
    if (e.atgmOwned) ids.push('ROCKET_LAUNCHER');
    if (e.apsOwned) ids.push('APS_MODULE');
    if (e.smokeOwned) ids.push('SMOKE');
    if (e.reconDroneOwned) ids.push('RECON_DRONE');
    return ids;
  }

  /** Every battle starts at full durability. */
  reset() {
    this.engine.durability = createDurability({
      components: PLAYER_COMPONENT_KEYS,
      modules: this.installedModules(),
    });
  }

  /** Adds modules bought mid-battle at full durability and drops uninstalled ones. */
  syncModules() {
    const record = this.engine.durability;
    if (!record) return this.reset();
    const installed = this.installedModules();
    for (const id of installed) {
      if (!Object.hasOwn(record.modules, id)) record.modules[id] = COMPONENT_DURABILITY.MAX;
    }
    for (const id of Object.keys(record.modules)) {
      if (!installed.includes(id)) delete record.modules[id];
    }
  }

  /** Tier each track works at. The frame never drops tier (it uses its band table instead). */
  effectiveTiers() {
    const { upgrades = {}, durability } = this.engine;
    return Object.fromEntries(PLAYER_COMPONENT_KEYS.map((key) => {
      const tier = upgrades[key] || 1;
      if (key === 'frame') return [key, tier];
      return [key, effectiveTier(tier, durability?.components?.[key] ?? COMPONENT_DURABILITY.MAX)];
    }));
  }

  modifiers() {
    return durabilityModifiers(this.engine.durability);
  }

  isModuleOperational(id) {
    return isItemOperational(this.engine.durability, 'module', id);
  }

  /** Radar spec for detection; a disabled radar sees no further than the sight radius. */
  radarSpec() {
    const e = this.engine;
    if (this.modifiers().radarDisabled) {
      return { radarRangeCells: (e.playerStats?.sightRadius || 0) / TILE_SIZE, throughObstacleCells: 0 };
    }
    return PLAYER_UPGRADES[UPGRADE.RADAR][(this.effectiveTiers().radar || 1) - 1];
  }

  /**
   * Damages one component or module.
   * @param {{ zone?, aspect?, cause?: 'hit'|'splash', forceComponent?, amount? }} hit
   */
  applyHit(hit) {
    const e = this.engine;
    const record = e.durability;
    if (!record || !hit || e.playerHp <= 0) return;
    const target = pickHitTarget(record, hit);
    if (!target) return;
    const amount = hitDamageAmount(hit);
    const tiersBefore = this.effectiveTiers();
    const res = applyDurabilityDamage(record, target, amount);
    if (!res || (res.bandsLost <= 0 && !res.disabled)) return;

    const label = durabilityItemLabel(res.key).toUpperCase();
    if (res.disabled) {
      e.recomputePlayerStats(true);
      e.setStatusBanner(t('{item} DISABLED!', { item: label }), 3);
      // A hover chassis that fails over deep water sinks the tank.
      if (res.key === 'chassis' && e.playerStats?.canHover && e.onWater) {
        e.damagePlayer(e.playerHp + 1);
        return;
      }
    } else {
      const from = tiersBefore[res.key];
      const to = this.effectiveTiers()[res.key];
      if (res.kind === 'component') e.recomputePlayerStats(true);
      if (res.kind === 'component' && to !== from) {
        e.setStatusBanner(t('{item} DAMAGED: TIER {from} -> {to}', { item: label, from, to }), 3);
      } else {
        // Frame bands, modules and components already at tier I report the durability left.
        e.setStatusBanner(t('{item} DAMAGED: {pct}%', { item: label, pct: Math.ceil(res.after) }), 3);
      }
    }
    e.emitHudUpdate();
  }

  /** Free base repair; returns true when anything was repaired. */
  baseRepairTick(dt) {
    return this.repairBy(() => repairTick(this.engine.durability, COMPONENT_DURABILITY.BASE_REPAIR_PCT_PER_SEC, dt));
  }

  /** Repair drone: restores `fraction` of MAX to every component and module. */
  repairFraction(fraction) {
    return this.repairBy(() => repairFraction(this.engine.durability, fraction));
  }

  repairBy(apply) {
    const e = this.engine;
    if (!needsRepair(e.durability)) return false;
    const tiersBefore = JSON.stringify(this.effectiveTiers());
    const modsBefore = JSON.stringify(this.modifiers());
    apply();
    if (JSON.stringify(this.effectiveTiers()) !== tiersBefore || JSON.stringify(this.modifiers()) !== modsBefore) {
      e.recomputePlayerStats(true);
    }
    return true;
  }

  needsRepair() {
    return needsRepair(this.engine.durability);
  }

  /** Garage price to bring one item back to full durability. */
  repairCost(kind, key) {
    const e = this.engine;
    if (kind === 'module') return moduleRepairCost(moduleInstallPrice(key), e.durability?.modules?.[key] ?? COMPONENT_DURABILITY.MAX);
    return componentRepairCost(e.upgrades?.[key] || 1, e.durability?.components?.[key] ?? COMPONENT_DURABILITY.MAX);
  }

  /** Every damaged item with its garage repair price (components first, then modules). */
  repairQuote() {
    const record = this.engine.durability;
    const items = [];
    for (const kind of ['component', 'module']) {
      const bucket = record?.[kind === 'module' ? 'modules' : 'components'] || {};
      for (const [key, d] of Object.entries(bucket)) {
        if (d < COMPONENT_DURABILITY.MAX) {
          items.push({ kind, key, label: durabilityItemLabel(key), durability: d, cost: this.repairCost(kind, key) });
        }
      }
    }
    return items;
  }

  /** Garage quick repair of one item, or of every damaged item when `key` is omitted. */
  repairInGarage(kind = null, key = null) {
    const e = this.engine;
    if (!e.isGarageOpen) return { success: false, reason: t('Open the garage to repair components.') };
    const items = this.repairQuote().filter((it) => !key || (it.kind === kind && it.key === key));
    if (!items.length) return { success: false, reason: t('This component does not need repair.') };
    const cost = items.reduce((sum, it) => sum + it.cost, 0);
    const { ok } = e.garageOps.spendForPurchase(cost);
    if (!ok) return { success: false, reason: t('Insufficient credits. Repair costs ${repairCost}.', { repairCost: cost }) };
    for (const it of items) {
      e.durability[it.kind === 'module' ? 'modules' : 'components'][it.key] = COMPONENT_DURABILITY.MAX;
    }
    e.recomputePlayerStats(true);
    sound.playPowerUp();
    e.emitHudUpdate();
    const reason = key
      ? t('{item} repaired. Paid ${repairCost}.', { item: durabilityItemLabel(key), repairCost: cost })
      : t('All systems repaired. Paid ${repairCost}.', { repairCost: cost });
    return { success: true, reason };
  }
}
