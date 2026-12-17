import {
  APS,
  CANNON_AMMO,
  DURABILITY,
  MISSILE,
  POWERUP,
  POWERUP_DROP_TYPES,
  POWERUP_MAX_ON_MAP,
  POWERUP_TYPES,
  getMaxApsAmmo,
  getMaxCannonAmmo,
  getMaxMissileAmmo,
  getMaxRepairKitCharges,
  getMaxSmokeCharges,
} from '../constants.js';
import { GRID_SIZE, TILE_SIZE } from '../levels.js';
import { isUsefulPowerUp } from '../powerup-drops.js';
import { disposeOwned } from '../render/dispose.js';
import { sound } from '../sound.js';
import { isTilePassable } from '../terrains/layers.js';
import { TileType } from '../types.js';
import { t } from '../../i18n/index.js';

/** Manages spawning, field pickup animation/collection, and application of power-ups. */
export class PowerupsController {
  constructor(engine) {
    this.engine = engine;
  }

  spawnPowerUpOnField(type) {
    const { engine } = this;
    if (engine.powerUps.length >= POWERUP_MAX_ON_MAP) return;
    const chosenType =
      type ||
      POWERUP_DROP_TYPES[Math.floor(Math.random() * POWERUP_DROP_TYPES.length)];

    for (let attempt = 0; attempt < 25; attempt++) {
      const r = 2 + Math.floor(Math.random() * (GRID_SIZE - 4));
      const c = 2 + Math.floor(Math.random() * (GRID_SIZE - 4));
      const cell = engine.grid[r]?.[c];
      if (cell && (cell.type === TileType.EMPTY || cell.type === TileType.ICE)) {
        const pos = engine.gridToWorld(r, c);
        if (Math.hypot(pos.x - engine.playerX, pos.z - engine.playerZ) > 4.0) {
          engine.createPowerUpEntity(chosenType, pos.x, pos.z);
          return;
        }
      }
    }
  }

  createPowerUpEntity(type, x, z) {
    const { engine } = this;
    const mesh = engine.modelFactory.createPowerUpMesh(type);
    mesh.position.set(x, 0, z);
    mesh.rotation.y = Math.PI * 0.25 + (Math.random() - 0.5) * 0.7;
    engine.entityGroup.add(mesh);

    const item = {
      type,
      x,
      z,
      mesh,
    };
    engine.powerUps.push(item);
    return item;
  }

  /** Drops 3 combat power-ups around a defeated boss wreck. */
  dropBossPowerUps(x, z) {
    const { engine } = this;
    if (!engine.modelFactory?.createPowerUpMesh || !engine.entityGroup) return;
    const dropTypes = [POWERUP.AMMO, POWERUP.REPAIR, POWERUP.APS];
    const radius = 1.85;
    for (let i = 0; i < dropTypes.length; i++) {
      const angle = (Math.PI * 2 * i) / dropTypes.length + 0.4;
      let px = x + Math.cos(angle) * radius;
      let pz = z + Math.sin(angle) * radius;
      const g = engine.worldToGrid?.(px, pz);
      const cell = g ? engine.grid?.[g.row]?.[g.col] : null;
      if (!cell || ![TileType.GROUND, TileType.ICE, TileType.SAND, TileType.ASH, TileType.ROAD, TileType.CRATER, TileType.SNOW, TileType.GRAVEL, TileType.MUD, TileType.PAVERS, TileType.GRASS, TileType.STONE].includes(cell.type)) {
        px = x;
        pz = z;
      }
      engine.createPowerUpEntity(dropTypes[i], px, pz);
    }
  }

  /** Spawns a parachute air-drop supply crate at its configured cell or a passable cell near the combat zone. */
  spawnAirDrop(config) {
    const { engine } = this;
    if (!config || !engine.modelFactory?.createAirDropRig) return null;

    let dropPos = null;
    if (config.spawnCell && Number.isInteger(config.spawnCell.row) && Number.isInteger(config.spawnCell.col)) {
      const { row, col } = config.spawnCell;
      const cell = row >= 0 && row < GRID_SIZE && col >= 0 && col < GRID_SIZE
        ? engine.grid?.[row]?.[col]
        : null;
      if (cell && this.isAirDropLandingCell(cell)) {
        const pos = engine.gridToWorld(row, col);
        if (this.isAirDropPosFree(pos.x, pos.z)) {
          dropPos = pos;
        }
      }
    }
    let fallbackPos = null;
    for (let attempt = 0; !dropPos && attempt < 35; attempt++) {
      const r = 4 + Math.floor(Math.random() * (GRID_SIZE - 8));
      const c = 4 + Math.floor(Math.random() * (GRID_SIZE - 8));
      const cell = engine.grid?.[r]?.[c];
      if (!cell || !this.isAirDropLandingCell(cell)) continue;
      const pos = engine.gridToWorld(r, c);
      if (!this.isAirDropPosFree(pos.x, pos.z)) continue;
      const dist = Math.hypot(pos.x - engine.playerX, pos.z - engine.playerZ);
      if (dist >= 4 * TILE_SIZE && dist <= 14 * TILE_SIZE) {
        dropPos = pos;
        break;
      }
      if (!fallbackPos && dist >= 2 * TILE_SIZE) {
        fallbackPos = pos;
      }
    }
    dropPos ||= fallbackPos;
    if (!dropPos) {
      let nearestPos = null;
      let nearestDistance = Infinity;
      for (let r = 0; r < GRID_SIZE; r++) {
        for (let c = 0; c < GRID_SIZE; c++) {
          const cell = engine.grid?.[r]?.[c];
          if (!cell || !this.isAirDropLandingCell(cell)) continue;
          const pos = engine.gridToWorld(r, c);
          if (!this.isAirDropPosFree(pos.x, pos.z)) continue;
          const distance = Math.hypot(pos.x - engine.playerX, pos.z - engine.playerZ);
          if (distance >= 2 * TILE_SIZE && distance < nearestDistance) {
            nearestPos = pos;
            nearestDistance = distance;
          }
        }
      }
      dropPos = nearestPos || { x: engine.playerX, z: engine.playerZ };
    }

    const rig = engine.modelFactory.createAirDropRig();
    rig.root.position.set(dropPos.x, 0, dropPos.z);
    rig.crateGroup.position.y = 18;
    engine.entityGroup.add(rig.root);

    const drop = {
      x: dropPos.x,
      z: dropPos.z,
      targetX: dropPos.x,
      targetZ: dropPos.z,
      altitude: 18,
      landed: false,
      config,
      rig,
    };
    engine.airDrops ||= [];
    engine.airDrops.push(drop);
    engine.setStatusBanner(t('ALLIED AIR DROP INBOUND — SECURE THE PARACHUTE CRATE!'), 3.0);
    return drop;
  }

  isAirDropLandingCell(cell) {
    if (!cell || cell.isBurning) return false;
    return [
      TileType.EMPTY,
      TileType.ICE,
      TileType.ROAD,
      TileType.SAND,
      TileType.ASH,
      TileType.GRASS,
      TileType.STONE,
      TileType.RUBBLE,
      TileType.CRATER,
      TileType.SNOW,
      TileType.GRAVEL,
      TileType.MUD,
      TileType.PAVERS,
    ].includes(cell.type);
  }

  /** True when no active air-drop, powerup, mine, live enemy, or (optionally) player occupies `(x, z)`. */
  isAirDropPosFree(x, z, { ignoreDrop = null, includePlayer = false } = {}) {
    const { engine } = this;
    const minGap = TILE_SIZE * 0.75;
    const near = (item) => item && Math.hypot((item.x ?? 0) - x, (item.z ?? 0) - z) < minGap;
    if ((engine.airDrops || []).some((d) => d !== ignoreDrop && near(d))) return false;
    if ((engine.powerups || []).some(near)) return false;
    if ((engine.mines || []).some(near)) return false;
    if ((engine.enemies || []).some((e) => e && e.hp > 0 && near(e))) return false;
    if (includePlayer && engine.playerHp > 0 && Math.hypot((engine.playerX ?? 0) - x, (engine.playerZ ?? 0) - z) < minGap) {
      return false;
    }
    return true;
  }

  /** Finds the nearest open landing cell around `(x, z)` when a drop's target becomes occupied mid-flight. */
  findNearestFreeAirDropPos(x, z, ignoreDrop = null) {
    const { engine } = this;
    if (!engine.grid?.length || !engine.worldToGrid) return null;
    const size = engine.grid.length;
    const center = engine.worldToGrid(x, z);
    let bestPos = null;
    let bestDist = Infinity;

    for (let radius = 1; radius <= 6; radius++) {
      for (let dr = -radius; dr <= radius; dr++) {
        for (let dc = -radius; dc <= radius; dc++) {
          if (Math.abs(dr) !== radius && Math.abs(dc) !== radius) continue;
          const r = center.row + dr;
          const c = center.col + dc;
          if (r < 0 || r >= size || c < 0 || c >= size) continue;
          const cell = engine.grid[r]?.[c];
          if (!cell || !this.isAirDropLandingCell(cell)) continue;
          const pos = engine.gridToWorld(r, c);
          if (!this.isAirDropPosFree(pos.x, pos.z, { ignoreDrop, includePlayer: true })) continue;
          const dist = Math.hypot(pos.x - x, pos.z - z);
          if (dist < bestDist) {
            bestDist = dist;
            bestPos = pos;
          }
        }
      }
      if (bestPos) return bestPos;
    }
    return null;
  }

  /** Finds an open landing cell near the center of the map that is reachable by the player. */
  findAirDropCellNearMapCenter() {
    const { engine } = this;
    if (!engine.grid?.length) return null;

    const size = engine.grid.length || GRID_SIZE;
    const mid = (size - 1) / 2;
    const canHover = Boolean(engine.playerStats?.canHover);
    const visited = new Uint8Array(size * size);
    const queue = [];
    const start = engine.worldToGrid ? engine.worldToGrid(engine.playerX ?? 0, engine.playerZ ?? 0) : null;
    const pushIfPassable = (r, c) => {
      if (r < 0 || r >= size || c < 0 || c >= size) return;
      const idx = r * size + c;
      if (visited[idx]) return;
      const cell = engine.grid[r]?.[c];
      if (!cell || cell.defenseTurret?.alive || !isTilePassable(cell.type, canHover)) return;
      visited[idx] = 1;
      queue.push(idx);
    };

    if (start) {
      pushIfPassable(start.row, start.col);
      if (queue.length === 0) {
        pushIfPassable(start.row - 1, start.col);
        pushIfPassable(start.row + 1, start.col);
        pushIfPassable(start.row, start.col - 1);
        pushIfPassable(start.row, start.col + 1);
      }
    }

    for (let head = 0; head < queue.length; head++) {
      const idx = queue[head];
      const r = Math.floor(idx / size);
      const c = idx % size;
      pushIfPassable(r - 1, c);
      pushIfPassable(r + 1, c);
      pushIfPassable(r, c - 1);
      pushIfPassable(r, c + 1);
    }

    let bestReachable = null;
    let bestReachableDist = Infinity;
    let bestFallback = null;
    let bestFallbackDist = Infinity;

    for (let r = 1; r < size - 1; r++) {
      for (let c = 1; c < size - 1; c++) {
        const cell = engine.grid[r]?.[c];
        if (!cell || !this.isAirDropLandingCell(cell)) continue;
        const pos = engine.gridToWorld(r, c);
        if (!this.isAirDropPosFree(pos.x, pos.z, { includePlayer: true })) continue;
        const distToCenter = Math.hypot(r - mid, c - mid);
        if (visited[r * size + c]) {
          if (distToCenter < bestReachableDist) {
            bestReachableDist = distToCenter;
            bestReachable = { row: r, col: c };
          }
        } else if (distToCenter < bestFallbackDist) {
          bestFallbackDist = distToCenter;
          bestFallback = { row: r, col: c };
        }
      }
    }
    return bestReachable || bestFallback;
  }

  /**
   * On maps with an Enemy HQ or Iron Factory, spawns a resupply Air Drop near the center of the
   * map on a player-accessible open cell once all enemy tanks are eliminated while the HQ or factory is still standing.
   */
  checkEnemyBaseClearAirDrop() {
    const { engine } = this;
    if (engine.enemyBaseClearAirDropTriggered) return null;
    const hasEnemyBase = Boolean(
      engine.enemyBaseAlive && (engine._enemyBaseCell || engine.activeMapRules?.hasEnemyFortifiedBase)
    );
    const liveFactory = !hasEnemyBase
      ? (engine.worldStructures || []).find((st) => st.production && st.state === 'intact' && st.hp > 0)
      : null;
    if (!hasEnemyBase && !liveFactory) return null;
    if ((engine.enemies?.length || 0) > 0) return null;
    if ((engine.enemiesRemainingToSpawn || 0) > 0) return null;
    if (hasEnemyBase && engine.activeMapRules?.spawnSectorBossOnClear && !engine.bossSpawned) return null;

    engine.enemyBaseClearAirDropTriggered = true;
    const spawnCell = this.findAirDropCellNearMapCenter();
    return this.spawnAirDrop({
      shells: 50,
      aps: 12,
      missiles: 6,
      spawnCell,
    });
  }

  updateAirDrops(dt, elapsed) {
    const { engine } = this;
    this.checkEnemyBaseClearAirDrop();
    const queue = engine.airDropQueue;
    if ((!queue || queue.length === 0) && (!engine.airDrops || engine.airDrops.length === 0)) return;

    engine.airDrops ||= [];
    engine.airDropElapsed = (engine.airDropElapsed || 0) + dt;
    if (queue) {
      const totalPool = Math.max(1, engine.initialEnemyCount || engine.enemiesRemainingToSpawn || 1);
      const activeNonBoss = (engine.enemies || []).filter((u) => !u.isBoss).length;
      const remaining = (engine.enemiesRemainingToSpawn || 0) + activeNonBoss;
      const progress = engine.initialEnemyCount > 0 ? 1 - remaining / totalPool : 0;

      for (const entry of queue) {
        if (entry.triggered) continue;
        const timeReady = engine.airDropElapsed >= (entry.delaySec || 0);
        const progressReady = entry.progress == null || progress >= entry.progress;
        if (timeReady && progressReady) {
          entry.triggered = true;
          this.spawnAirDrop(entry);
        }
      }
    }

    for (let i = engine.airDrops.length - 1; i >= 0; i--) {
      const drop = engine.airDrops[i];
      const { rig } = drop;
      if (!drop.landed) {
        if (drop.targetX == null) drop.targetX = drop.x;
        if (drop.targetZ == null) drop.targetZ = drop.z;
        const gridPos = engine.worldToGrid?.(drop.targetX, drop.targetZ);
        const targetCell = gridPos ? engine.grid?.[gridPos.row]?.[gridPos.col] : null;
        const targetBlocked =
          (targetCell && !this.isAirDropLandingCell(targetCell)) ||
          !this.isAirDropPosFree(drop.targetX, drop.targetZ, { ignoreDrop: drop, includePlayer: true });
        if (targetBlocked) {
          const shifted = this.findNearestFreeAirDropPos(drop.targetX, drop.targetZ, drop);
          if (shifted) {
            drop.targetX = shifted.x;
            drop.targetZ = shifted.z;
          }
        }
        const driftAlpha = 1 - Math.exp(-4.0 * dt);
        drop.x += (drop.targetX - drop.x) * driftAlpha;
        drop.z += (drop.targetZ - drop.z) * driftAlpha;
        rig.root?.position?.set?.(drop.x, 0, drop.z);

        drop.altitude = Math.max(0, drop.altitude - 5.2 * dt);
        rig.crateGroup.position.y = drop.altitude;
        rig.crateGroup.rotation.z = Math.sin(elapsed * 2.4) * 0.12;
        rig.landingRing.scale.setScalar(1 + Math.sin(elapsed * 5.0) * 0.08);
        if (drop.altitude <= 0) {
          drop.x = drop.targetX;
          drop.z = drop.targetZ;
          rig.root?.position?.set?.(drop.x, 0, drop.z);
          drop.landed = true;
          rig.crateGroup.position.y = 0;
          rig.crateGroup.rotation.z = 0;
          rig.chuteGroup.visible = false;
          sound.playPowerUp();
        }
      } else {
        if (Math.hypot(engine.playerX - drop.x, engine.playerZ - drop.z) <= 1.45) {
          if (!this.isAirDropUseful(drop.config)) continue;
          this.applyAirDrop(drop.config);
          engine.entityGroup.remove(rig.root);
          disposeOwned(rig.root);
          engine.airDrops.splice(i, 1);
        }
      }
    }
  }

  isAirDropUseful(config) {
    const { engine } = this;
    const maxCannon = engine.getPlayerMaxCannonAmmo ? engine.getPlayerMaxCannonAmmo() : getMaxCannonAmmo(engine.upgrades?.frame || 1);
    const maxAps = engine.getPlayerMaxApsAmmo ? engine.getPlayerMaxApsAmmo() : getMaxApsAmmo(engine.upgrades?.frame || 1);
    const maxMissiles = engine.getPlayerMaxMissileAmmo ? engine.getPlayerMaxMissileAmmo() : getMaxMissileAmmo(engine.upgrades?.frame || 1);
    const maxRepairKits = engine.repairKitState?.maxCharges
      ?? (engine.getPlayerMaxRepairKitCharges ? engine.getPlayerMaxRepairKitCharges() : getMaxRepairKitCharges(engine.upgrades?.frame || 1));
    const maxSmoke = engine.getPlayerMaxSmokeCharges ? engine.getPlayerMaxSmokeCharges() : getMaxSmokeCharges(engine.upgrades?.frame || 1);
    const needsShells = (Number(config.shells) || 0) > 0 && engine.cannonAmmo < maxCannon;
    const curAps = engine.apsAmmo.reduce((sum, r) => sum + r, 0);
    const needsAps = Boolean(engine.apsOwned) && (Number(config.aps) || 0) > 0 && curAps < maxAps;
    const needsMissiles = Boolean(engine.atgmOwned) && (Number(config.missiles) || 0) > 0 && engine.missileAmmo < maxMissiles;
    const needsRepairKits =
      (Number(config.repairKits) || 0) > 0 && (engine.repairKitState?.charges ?? 0) < maxRepairKits;
    const needsSmoke = Boolean(engine.smokeOwned) && (Number(config.smoke) || 0) > 0 && (engine.smokeCharges || 0) < maxSmoke;
    return needsShells || needsAps || needsMissiles || needsRepairKits || needsSmoke;
  }

  applyAirDrop(config) {
    const { engine } = this;
    sound.playPowerUp();
    const parts = [];
    const resolveFlatAmount = (raw) => Math.max(0, Math.floor(Number(raw) || 0));

    const maxShells = engine.getPlayerMaxCannonAmmo ? engine.getPlayerMaxCannonAmmo() : getMaxCannonAmmo(engine.upgrades?.frame || 1);
    const addShells = resolveFlatAmount(config.shells);
    if (addShells > 0) {
      engine.cannonAmmo = Math.min(maxShells, engine.cannonAmmo + addShells);
      parts.push(`${t('SHELLS')} ${engine.cannonAmmo}/${maxShells}`);
    }

    const maxAps = engine.getPlayerMaxApsAmmo ? engine.getPlayerMaxApsAmmo() : getMaxApsAmmo(engine.upgrades?.frame || 1);
    const addAps = engine.apsOwned ? resolveFlatAmount(config.aps) : 0;
    if (addAps > 0) {
      if (engine.addApsRounds) {
        engine.addApsRounds(addAps);
      } else {
        engine.playerController?.addApsRounds?.(addAps);
      }
      const nextAps = engine.apsAmmo.reduce((sum, r) => sum + r, 0);
      parts.push(`APS ${nextAps}/${maxAps}`);
    }

    const maxMissiles = engine.getPlayerMaxMissileAmmo ? engine.getPlayerMaxMissileAmmo() : getMaxMissileAmmo(engine.upgrades?.frame || 1);
    const addMissiles = engine.atgmOwned ? resolveFlatAmount(config.missiles) : 0;
    if (addMissiles > 0) {
      engine.missileAmmo = Math.min(maxMissiles, engine.missileAmmo + addMissiles);
      parts.push(`ATGM ${engine.missileAmmo}/${maxMissiles}`);
    }

    const maxSmoke = engine.getPlayerMaxSmokeCharges ? engine.getPlayerMaxSmokeCharges() : getMaxSmokeCharges(engine.upgrades?.frame || 1);
    const addSmoke = engine.smokeOwned ? resolveFlatAmount(config.smoke) : 0;
    if (addSmoke > 0) {
      engine.smokeCharges = Math.min(maxSmoke, (engine.smokeCharges || 0) + addSmoke);
      parts.push(`${t('SMOKE')} ${engine.smokeCharges}/${maxSmoke}`);
    }

    const addRepairKits = Math.max(0, Math.floor(Number(config.repairKits) || 0));
    if (addRepairKits > 0 && engine.repairKitState) {
      const maxRepairKits = engine.repairKitState.maxCharges
        ?? (engine.getPlayerMaxRepairKitCharges ? engine.getPlayerMaxRepairKitCharges() : getMaxRepairKitCharges(engine.upgrades?.frame || 1));
      engine.repairKitState.maxCharges = maxRepairKits;
      engine.repairKitState.charges = Math.min(maxRepairKits, (engine.repairKitState.charges || 0) + addRepairKits);
      if (engine.playerController?.persistRepairKitCharges) {
        engine.playerController.persistRepairKitCharges();
      } else if (engine.playerSave) {
        engine.playerSave.repairKitCharges = engine.repairKitState.charges;
      }
      parts.push(`RM-1 ${engine.repairKitState.charges}/${maxRepairKits}`);
    }

    if (engine.playerSave && !engine.isBattleActive?.()) {
      engine.playerSave.missileAmmo = engine.missileAmmo;
      engine.saveRepo?.savePlayerSave?.(engine.playerSave);
    }
    engine.recomputePlayerStats?.(true);
    engine.setStatusBanner?.(
      parts.length ? t('AIR DROP SECURED: {items}', { items: parts.join(' · ') }) : t('AIR DROP SECURED'),
      3.2
    );
    engine.emitHudUpdate?.();
  }

  updatePowerUps(_dt, elapsed) {
    const { engine } = this;
    for (let i = engine.powerUps.length - 1; i >= 0; i--) {
      const item = engine.powerUps[i];
      const animParts = item.mesh.userData?.animParts;
      if (animParts?.length) {
        const phase = item.mesh.userData.phase || 0;
        for (let j = 0; j < animParts.length; j++) {
          const part = animParts[j];
          if (part.kind === 'pulse') {
            part.mat.emissiveIntensity =
              part.baseIntensity *
              (0.65 + 0.55 * Math.sin(elapsed * 4.2 + phase) + 0.15 * Math.sin(elapsed * 19.0 + phase));
          } else if (part.kind === 'led') {
            part.mat.emissiveIntensity =
              part.baseIntensity * (0.35 + 0.85 * (0.5 + 0.5 * Math.sin(elapsed * 3.5 + phase + j * 0.6)));
          } else if (part.kind === 'beacon') {
            const wave = 0.5 + 0.5 * Math.sin(elapsed * 5.0 + phase);
            part.mat.emissiveIntensity = part.baseIntensity * (0.2 + 1.25 * wave * wave * wave);
          } else if (part.kind === 'dish') {
            part.mesh.rotation.y = part.baseRotY + Math.sin(elapsed * 0.9 + phase) * 0.45;
          }
        }
      }

      if (Math.hypot(engine.playerX - item.x, engine.playerZ - item.z) <= 1.3) {
        if (!isUsefulPowerUp(item.type, engine)) continue;
        if (engine.applyPowerUp) {
          engine.applyPowerUp(item.type);
        } else {
          this.applyPowerUp(item.type);
        }
        if (item.mesh.userData) item.mesh.userData.disposed = true;
        engine.entityGroup.remove(item.mesh);
        disposeOwned(item.mesh);
        engine.powerUps.splice(i, 1);
      }
    }
  }

  applyPowerUp(type) {
    const { engine } = this;
    sound.playPowerUp();

    switch (type) {
      case POWERUP.REPAIR:
        if (
          engine.playerHp >= engine.playerMaxHp &&
          engine.repairKitState.charges < engine.repairKitState.maxCharges
        ) {
          engine.repairKitState.charges++;
          engine.playerController?.persistRepairKitCharges?.();
          engine.setStatusBanner?.(
            t('AIR REPAIR DRONE ACQUIRED / PRESS [1] TO DEPLOY'),
            2.6
          );
        } else {
          engine.playerHp = Math.min(
            engine.playerMaxHp,
            engine.playerHp + DURABILITY.REPAIR_POWERUP
          );
          engine.setStatusBanner?.(
            t('HULL REPAIRED: +{REPAIR_POWERUP} HP', { REPAIR_POWERUP: DURABILITY.REPAIR_POWERUP }),
            2.6
          );
        }
        break;

      case POWERUP.EMP:
        engine.empTimer = POWERUP_TYPES[POWERUP.EMP].duration;
        engine.screenShake = Math.max(engine.screenShake || 0, 0.55);
        engine.fx?.empWave?.(engine.playerX, engine.playerZ, { radius: 44, duration: 1.45, global: true });
        for (const e of engine.enemies || []) {
          if (e && e.hp > 0) engine.fx?.electric?.(e.x, 0.85, e.z, 0x38bdf8, 3, 0.8);
        }
        engine.setStatusBanner?.(
          t('EMP BLAST ACTIVATED! ALL HOSTILE ARMOR DISABLED FOR 10s!'),
          2.8
        );
        break;

      case POWERUP.BASE_RESTORE:
        engine.restoreCommandBase();
        break;

      case POWERUP.APS:
        if (!engine.apsOwned) break;
        if (engine.addApsRounds) {
          engine.addApsRounds(APS.PICKUP_ROUNDS);
        } else {
          engine.playerController?.addApsRounds?.(APS.PICKUP_ROUNDS);
        }
        engine.setStatusBanner?.(
          t('ACTIVE PROTECTION SYSTEM (APS): +{PICKUP_ROUNDS} INTERCEPT CHARGES', { PICKUP_ROUNDS: APS.PICKUP_ROUNDS }),
          2.6
        );
        break;

      case POWERUP.AMMO: {
        const maxShells = engine.getPlayerMaxCannonAmmo ? engine.getPlayerMaxCannonAmmo() : getMaxCannonAmmo(engine.upgrades?.frame || 1);
        const minShells = CANNON_AMMO.PICKUP_MIN ?? 3;
        const maxDrop = CANNON_AMMO.PICKUP_MAX ?? 7;
        const shells = minShells + Math.floor(Math.random() * (maxDrop - minShells + 1));
        engine.cannonAmmo = Math.min(maxShells, engine.cannonAmmo + shells);
        engine.setStatusBanner?.(
          t('AMMO CRATE COLLECTED: +{shells} SHELLS ({cannonAmmo}/{maxShells})', { shells, cannonAmmo: engine.cannonAmmo, maxShells }),
          2.5
        );
        break;
      }

      case POWERUP.MISSILE: {
        if (!engine.atgmOwned) break;
        const maxMissiles = engine.getPlayerMaxMissileAmmo ? engine.getPlayerMaxMissileAmmo() : getMaxMissileAmmo(engine.upgrades?.frame || 1);
        engine.missileAmmo = Math.min(
          maxMissiles,
          engine.missileAmmo + MISSILE.PICKUP_AMMO
        );
        if (engine.playerSave && !engine.isBattleActive?.()) {
          engine.playerSave.missileAmmo = engine.missileAmmo;
          engine.saveRepo?.savePlayerSave?.(engine.playerSave);
        }
        engine.recomputePlayerStats?.(true);
        engine.setStatusBanner?.(
          t('HOMING ATGM MISSILE ACQUIRED ({missileAmmo}/{maxMissiles}) [SPACE / RMB]', { missileAmmo: engine.missileAmmo, maxMissiles }),
          2.6
        );
        break;
      }
    }

    engine.emitHudUpdate?.();
  }
}

