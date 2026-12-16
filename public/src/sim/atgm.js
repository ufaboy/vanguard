/** Pure ATGM target acquisition and in-flight seeker guidance. */
import { MISSILE, TILE_SIZE } from '../game/constants.js';

function isActiveHelicopter(h) {
  return Boolean(h && h.hullHitsRemaining > 0 && h.phase !== 'crashing' && h.phase !== 'depart');
}

function isAliveEnemy(e) {
  return Boolean(e && e.hp > 0);
}

function isActiveTrainUnit(entry) {
  return Boolean(
    entry?.unit?.alive &&
      entry?.train &&
      !entry.train.offscreen &&
      !entry.train.inTunnel &&
      !entry.train.destroyed &&
      entry.train.faction === 'enemy'
  );
}

function isActiveShipTarget(entry) {
  return Boolean(
    entry?.ship &&
      entry.ship.inside &&
      entry.ship.hp > 0 &&
      entry.ship.faction === 'ENEMY' &&
      (!entry.part || entry.part.hp > 0)
  );
}

function getShipTargetPos(entry) {
  if (entry.part && entry.part.hp > 0) {
    return { x: entry.part.x, z: entry.part.z };
  }
  return { x: entry.ship.x, z: entry.ship.z };
}

function isAliveTurret(t) {
  return Boolean(t && t.alive);
}

function isAliveFactory(f) {
  return Boolean(f && f.production && f.state === 'intact' && f.hp > 0);
}

function clearLocks(missile) {
  missile.targetHelicopter = null;
  missile.targetEnemy = null;
  missile.targetTrainUnit = null;
  missile.targetShip = null;
  missile.targetTurret = null;
  missile.targetFactory = null;
  missile.targetBase = false;
}

function emptySelection(allowed = true, reason = undefined) {
  const res = {
    allowed,
    targetHelicopter: null,
    targetEnemy: null,
    targetTrainUnit: null,
    targetShip: null,
    targetTurret: null,
    targetFactory: null,
    targetBase: false,
    lastKnownTarget: null,
  };
  if (reason !== undefined) res.reason = reason;
  return res;
}

function findNearestHelicopter(refX, refZ, helicopters, isHelicopterVisible, maxRadius = Infinity) {
  let nearest = null;
  let minDist = Infinity;
  for (const h of helicopters) {
    if (!isActiveHelicopter(h) || !isHelicopterVisible(h)) continue;
    const d = Math.hypot(h.x - refX, h.z - refZ);
    if (d <= maxRadius && d < minDist) {
      minDist = d;
      nearest = h;
    }
  }
  return nearest;
}

function findNearestEnemy(refX, refZ, enemies, isEnemyVisible, maxRadius = Infinity) {
  let nearest = null;
  let minDist = Infinity;
  for (const e of enemies) {
    if (!isAliveEnemy(e) || !isEnemyVisible(e)) continue;
    const d = Math.hypot(e.x - refX, e.z - refZ);
    if (d <= maxRadius && d < minDist) {
      minDist = d;
      nearest = e;
    }
  }
  return nearest;
}

/** Finds the nearest live enemy train unit or enemy warship turret/hull (combined tier). */
function findNearestTrainOrShip(
  refX,
  refZ,
  trains,
  ships,
  isTrainUnitVisible,
  isShipTargetVisible,
  maxRadius = Infinity
) {
  let best = null;
  let minDist = Infinity;

  for (const train of trains) {
    if (!train || train.offscreen || train.inTunnel || train.destroyed || train.faction !== 'enemy') continue;
    for (const unit of train.units || []) {
      if (!unit?.alive) continue;
      if (!isTrainUnitVisible(train, unit)) continue;
      const d = Math.hypot(unit.x - refX, unit.z - refZ);
      if (d <= maxRadius && d < minDist) {
        minDist = d;
        best = { kind: 'train', target: { train, unit }, x: unit.x, z: unit.z };
      }
    }
  }

  for (const ship of ships) {
    if (!ship || !ship.inside || ship.hp <= 0 || ship.faction !== 'ENEMY') continue;
    const liveTurrets = Object.values(ship.turrets || {}).filter((part) => part && part.hp > 0);
    if (liveTurrets.length > 0) {
      for (const part of liveTurrets) {
        if (!isShipTargetVisible(ship, part, part.x, part.z)) continue;
        const d = Math.hypot(part.x - refX, part.z - refZ);
        if (d <= maxRadius && d < minDist) {
          minDist = d;
          best = { kind: 'ship', target: { ship, part }, x: part.x, z: part.z };
        }
      }
    } else if (isShipTargetVisible(ship, null, ship.x, ship.z)) {
      const d = Math.hypot(ship.x - refX, ship.z - refZ);
      if (d <= maxRadius && d < minDist) {
        minDist = d;
        best = { kind: 'ship', target: { ship, part: null }, x: ship.x, z: ship.z };
      }
    }
  }

  return best;
}

function findNearestTurret(refX, refZ, turrets, isTurretVisible, maxRadius = Infinity) {
  let nearest = null;
  let minDist = Infinity;
  for (const t of turrets) {
    if (!isAliveTurret(t) || !isTurretVisible(t)) continue;
    const d = Math.hypot(t.x - refX, t.z - refZ);
    if (d <= maxRadius && d < minDist) {
      minDist = d;
      nearest = t;
    }
  }
  return nearest;
}

function findNearestFactory(refX, refZ, factories, isFactoryVisible, maxRadius = Infinity) {
  let nearest = null;
  let minDist = Infinity;
  for (const f of factories) {
    if (!isAliveFactory(f) || !isFactoryVisible(f)) continue;
    const d = Math.hypot(f.x - refX, f.z - refZ);
    if (d <= maxRadius && d < minDist) {
      minDist = d;
      nearest = f;
    }
  }
  return nearest;
}

/**
 * Select the initial ATGM target at launch.
 * Strict tier order:
 *   1. Enemy Helicopters
 *   2. Enemy Tanks
 *   3. Enemy Armored Trains & Enemy Warships
 *   4. Defense Turrets
 *   5. Iron Factories
 *   6. Enemy Base (HQ)
 */
export function selectInitialAtgmTarget({
  hardMode = false,
  playerX = 0,
  playerZ = 0,
  enemies = [],
  helicopters = [],
  trains = [],
  ships = [],
  turrets = [],
  factories = [],
  enemyBaseAlive = false,
  enemyBaseCenter = null,
  hasLineOfSight = () => true,
  isEnemyVisible = () => true,
  isHelicopterVisible = () => true,
  isTrainUnitVisible = () => true,
  isShipTargetVisible = () => true,
  isTurretVisible = () => true,
  isFactoryVisible = () => true,
  isBaseRevealed = () => false,
} = {}) {
  const nearestHeli = findNearestHelicopter(playerX, playerZ, helicopters, isHelicopterVisible);
  if (nearestHeli) {
    return {
      ...emptySelection(true),
      targetHelicopter: nearestHeli,
      lastKnownTarget: { x: nearestHeli.x, z: nearestHeli.z },
    };
  }

  const enemyVis = hardMode ? isEnemyVisible : () => true;
  const trainVis = hardMode ? isTrainUnitVisible : () => true;
  const shipVis = hardMode ? isShipTargetVisible : () => true;
  const turretVis = hardMode ? isTurretVisible : () => true;
  const factoryVis = hardMode ? isFactoryVisible : () => true;

  const nearestEnemy = findNearestEnemy(playerX, playerZ, enemies, enemyVis);
  if (nearestEnemy) {
    return {
      ...emptySelection(true),
      targetEnemy: nearestEnemy,
      lastKnownTarget: { x: nearestEnemy.x, z: nearestEnemy.z },
    };
  }

  const nearestMobile = findNearestTrainOrShip(
    playerX,
    playerZ,
    trains,
    ships,
    trainVis,
    shipVis
  );
  if (nearestMobile) {
    return {
      ...emptySelection(true),
      targetTrainUnit: nearestMobile.kind === 'train' ? nearestMobile.target : null,
      targetShip: nearestMobile.kind === 'ship' ? nearestMobile.target : null,
      lastKnownTarget: { x: nearestMobile.x, z: nearestMobile.z },
    };
  }

  const nearestTurret = findNearestTurret(playerX, playerZ, turrets, turretVis);
  if (nearestTurret) {
    return {
      ...emptySelection(true),
      targetTurret: nearestTurret,
      lastKnownTarget: { x: nearestTurret.x, z: nearestTurret.z },
    };
  }

  const nearestFactory = findNearestFactory(playerX, playerZ, factories, factoryVis);
  if (nearestFactory) {
    return {
      ...emptySelection(true),
      targetFactory: nearestFactory,
      lastKnownTarget: { x: nearestFactory.x, z: nearestFactory.z },
    };
  }

  if (enemyBaseAlive && enemyBaseCenter) {
    const baseVisible =
      !hardMode ||
      isBaseRevealed(enemyBaseCenter.x, enemyBaseCenter.z) ||
      hasLineOfSight(playerX, playerZ, enemyBaseCenter.x, enemyBaseCenter.z);
    if (baseVisible) {
      return {
        ...emptySelection(true),
        targetBase: true,
        lastKnownTarget: { x: enemyBaseCenter.x, z: enemyBaseCenter.z },
      };
    }
  }

  if (!hardMode) {
    return emptySelection(true);
  }
  return emptySelection(false, 'NO_VISIBLE_TARGET');
}

/**
 * Resolve Hard Mode in-flight ATGM guidance.
 * Tracks the locked target while alive & visible; if lost or destroyed, scans within
 * MISSILE.SEEK_RADIUS_CELLS in strict tier order, else flies to last known position.
 */
export function resolveHardModeMissileGuidance(missile, {
  enemies = [],
  helicopters = [],
  trains = [],
  ships = [],
  turrets = [],
  factories = [],
  enemyBaseAlive = false,
  enemyBaseCenter = null,
  isEnemyVisible = () => true,
  isHelicopterVisible = () => true,
  isTrainUnitVisible = () => true,
  isShipTargetVisible = () => true,
  isTurretVisible = () => true,
  isFactoryVisible = () => true,
  seekRadiusWorld = MISSILE.SEEK_RADIUS_CELLS * TILE_SIZE,
} = {}) {
  const lockedHeli = missile.targetHelicopter;
  if (lockedHeli) {
    if (isActiveHelicopter(lockedHeli) && isHelicopterVisible(lockedHeli)) {
      missile.lastKnownTarget = { x: lockedHeli.x, z: lockedHeli.z };
      return {
        x: lockedHeli.x,
        z: lockedHeli.z,
        y: lockedHeli.y,
        hasTarget: true,
        detonateAtPoint: false,
        targetHelicopter: lockedHeli,
      };
    }
    missile.targetHelicopter = null;
  }

  const bestHeli = findNearestHelicopter(missile.x, missile.z, helicopters, isHelicopterVisible, seekRadiusWorld);
  if (bestHeli) {
    clearLocks(missile);
    missile.targetHelicopter = bestHeli;
    missile.lastKnownTarget = { x: bestHeli.x, z: bestHeli.z };
    return {
      x: bestHeli.x,
      z: bestHeli.z,
      y: bestHeli.y,
      hasTarget: true,
      detonateAtPoint: false,
      targetHelicopter: bestHeli,
    };
  }

  if (missile.targetEnemy) {
    const locked = missile.targetEnemy;
    if (isAliveEnemy(locked) && isEnemyVisible(locked)) {
      missile.lastKnownTarget = { x: locked.x, z: locked.z };
      return { x: locked.x, z: locked.z, hasTarget: true, detonateAtPoint: false };
    }
    missile.targetEnemy = null;
  }

  if (missile.targetTrainUnit) {
    const locked = missile.targetTrainUnit;
    if (isActiveTrainUnit(locked) && isTrainUnitVisible(locked.train, locked.unit)) {
      missile.lastKnownTarget = { x: locked.unit.x, z: locked.unit.z };
      return { x: locked.unit.x, z: locked.unit.z, hasTarget: true, detonateAtPoint: false };
    }
    missile.targetTrainUnit = null;
  }

  if (missile.targetShip) {
    const locked = missile.targetShip;
    if (isActiveShipTarget(locked)) {
      const pos = getShipTargetPos(locked);
      if (isShipTargetVisible(locked.ship, locked.part, pos.x, pos.z)) {
        missile.lastKnownTarget = { x: pos.x, z: pos.z };
        return { x: pos.x, z: pos.z, hasTarget: true, detonateAtPoint: false };
      }
    }
    missile.targetShip = null;
  }

  if (missile.targetTurret) {
    const locked = missile.targetTurret;
    if (isAliveTurret(locked) && isTurretVisible(locked)) {
      missile.lastKnownTarget = { x: locked.x, z: locked.z };
      return { x: locked.x, z: locked.z, hasTarget: true, detonateAtPoint: false };
    }
    missile.targetTurret = null;
  }

  if (missile.targetFactory) {
    const locked = missile.targetFactory;
    if (isAliveFactory(locked) && isFactoryVisible(locked)) {
      missile.lastKnownTarget = { x: locked.x, z: locked.z };
      return { x: locked.x, z: locked.z, hasTarget: true, detonateAtPoint: false };
    }
    missile.targetFactory = null;
  }

  // Primary target lost/destroyed (or launched at enemy base): scan seeker radius in strict tier order.
  const bestEnemy = findNearestEnemy(missile.x, missile.z, enemies, isEnemyVisible, seekRadiusWorld);
  if (bestEnemy) {
    clearLocks(missile);
    missile.targetEnemy = bestEnemy;
    missile.lastKnownTarget = { x: bestEnemy.x, z: bestEnemy.z };
    return { x: bestEnemy.x, z: bestEnemy.z, hasTarget: true, detonateAtPoint: false };
  }

  const bestMobile = findNearestTrainOrShip(
    missile.x,
    missile.z,
    trains,
    ships,
    isTrainUnitVisible,
    isShipTargetVisible,
    seekRadiusWorld
  );
  if (bestMobile) {
    clearLocks(missile);
    if (bestMobile.kind === 'train') missile.targetTrainUnit = bestMobile.target;
    else missile.targetShip = bestMobile.target;
    missile.lastKnownTarget = { x: bestMobile.x, z: bestMobile.z };
    return { x: bestMobile.x, z: bestMobile.z, hasTarget: true, detonateAtPoint: false };
  }

  const bestTurret = findNearestTurret(missile.x, missile.z, turrets, isTurretVisible, seekRadiusWorld);
  if (bestTurret) {
    clearLocks(missile);
    missile.targetTurret = bestTurret;
    missile.lastKnownTarget = { x: bestTurret.x, z: bestTurret.z };
    return { x: bestTurret.x, z: bestTurret.z, hasTarget: true, detonateAtPoint: false };
  }

  const bestFactory = findNearestFactory(missile.x, missile.z, factories, isFactoryVisible, seekRadiusWorld);
  if (bestFactory) {
    clearLocks(missile);
    missile.targetFactory = bestFactory;
    missile.lastKnownTarget = { x: bestFactory.x, z: bestFactory.z };
    return { x: bestFactory.x, z: bestFactory.z, hasTarget: true, detonateAtPoint: false };
  }

  if (missile.targetBase && enemyBaseAlive && enemyBaseCenter) {
    missile.lastKnownTarget = { x: enemyBaseCenter.x, z: enemyBaseCenter.z };
    return { x: enemyBaseCenter.x, z: enemyBaseCenter.z, hasTarget: true, detonateAtPoint: false };
  }

  if (missile.lastKnownTarget) {
    return {
      x: missile.lastKnownTarget.x,
      z: missile.lastKnownTarget.z,
      hasTarget: true,
      detonateAtPoint: true,
    };
  }

  return { x: missile.x, z: missile.z, hasTarget: false, detonateAtPoint: false };
}

/**
 * Resolve Normal Mode in-flight ATGM guidance in strict tier order without visibility limits
 * (except helicopters, which must remain visible to the player).
 */
export function resolveNormalModeMissileGuidance(missile, {
  enemies = [],
  helicopters = [],
  trains = [],
  ships = [],
  turrets = [],
  factories = [],
  enemyBaseAlive = false,
  enemyBaseCenter = null,
  isHelicopterVisible = () => true,
} = {}) {
  let lockedHeli =
    missile.targetHelicopter &&
    isActiveHelicopter(missile.targetHelicopter) &&
    isHelicopterVisible(missile.targetHelicopter)
      ? missile.targetHelicopter
      : null;
  if (!lockedHeli) {
    lockedHeli = findNearestHelicopter(missile.x, missile.z, helicopters, isHelicopterVisible);
  }
  if (lockedHeli) {
    clearLocks(missile);
    missile.targetHelicopter = lockedHeli;
    return {
      x: lockedHeli.x,
      z: lockedHeli.z,
      y: lockedHeli.y,
      hasTarget: true,
      targetHelicopter: lockedHeli,
    };
  }

  const nearestEnemy = findNearestEnemy(missile.x, missile.z, enemies, () => true);
  if (nearestEnemy) {
    clearLocks(missile);
    missile.targetEnemy = nearestEnemy;
    return { x: nearestEnemy.x, z: nearestEnemy.z, hasTarget: true };
  }

  const nearestMobile = findNearestTrainOrShip(
    missile.x,
    missile.z,
    trains,
    ships,
    () => true,
    () => true
  );
  if (nearestMobile) {
    clearLocks(missile);
    if (nearestMobile.kind === 'train') missile.targetTrainUnit = nearestMobile.target;
    else missile.targetShip = nearestMobile.target;
    return { x: nearestMobile.x, z: nearestMobile.z, hasTarget: true };
  }

  const nearestTurret = findNearestTurret(missile.x, missile.z, turrets, () => true);
  if (nearestTurret) {
    clearLocks(missile);
    missile.targetTurret = nearestTurret;
    return { x: nearestTurret.x, z: nearestTurret.z, hasTarget: true };
  }

  const nearestFactory = findNearestFactory(missile.x, missile.z, factories, () => true);
  if (nearestFactory) {
    clearLocks(missile);
    missile.targetFactory = nearestFactory;
    return { x: nearestFactory.x, z: nearestFactory.z, hasTarget: true };
  }

  if (enemyBaseAlive && enemyBaseCenter) {
    clearLocks(missile);
    missile.targetBase = true;
    return { x: enemyBaseCenter.x, z: enemyBaseCenter.z, hasTarget: true };
  }

  clearLocks(missile);
  return { x: missile.x, z: missile.z, hasTarget: false };
}
