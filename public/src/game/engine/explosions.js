import { blastRepairStations } from './repair-station-hits.js';
import * as THREE from 'three';
import { determineHitAspect } from '../../sim/ballistics.js';
import {
  ARTILLERY,
  DURABILITY,
  LAND_MINE,
  TANK_HIT_RADIUS,
  computeEffectiveDamage,
} from '../constants.js';
import { markOwned } from '../render/dispose.js';
import { createArtilleryShellVisual } from '../effects/index.js';
import { GRID_SIZE, TILE_SIZE } from '../levels.js';
import { sound } from '../sound.js';
import { breachPointToward } from '../terrains/breach-models.js';
import { TileType } from '../types.js';

/**
 * Computes thermobaric blast damage at distance `dist` within `radius`:
 * - 0 -> 0.5*radius: 100% -> 75% of `damage`
 * - 0.5*radius -> radius: 75% of `damage` -> minimum 2
 */
function computeThermobaricDamage(damage, dist, radius) {
  const base = Math.max(2, damage || 0);
  if (!(radius > 0) || dist <= 0) return base;
  const half = radius * 0.5;
  const minDmg = Math.min(2, base);
  if (dist <= half) {
    return base * (1 - 0.25 * (dist / half));
  }
  const t = Math.min(1, (dist - half) / half);
  return base * 0.75 * (1 - t) + minDmg * t;
}

/** Manages land mines, artillery hazard zones, and area-of-effect explosions. */
export class ExplosionsController {
  constructor(engine) {
    this.engine = engine;
    this._mineBeepTimer = 0;
  }

  resetMineState() {
    this._mineBeepTimer = 0;
  }

  ensureAlliedMineZone(airStrikeId, x, z, radius) {
    const { engine } = this;
    engine.mineZones ||= [];
    const existing = engine.mineZones.find((zone) => zone.kind === 'allied' && zone.airStrikeId === airStrikeId);
    if (existing) return existing;

    const mesh = engine.modelFactory.createMineZoneMesh(radius, 'allied');
    const groundY = engine.getGroundHeightAt?.(x, z) || 0;
    mesh.position.set(x, groundY + 0.05, z);
    engine.entityGroup.add(mesh);

    const zone = {
      id: engine.nextEnemyId++,
      x,
      z,
      radius,
      kind: 'allied',
      airStrikeId,
      mesh,
    };
    engine.mineZones.push(zone);
    return zone;
  }

  registerDetectedMineZone(mine) {
    const { engine } = this;
    engine.mineZones ||= [];
    const existing = engine.mineZones.find(
      (zone) => zone.kind === 'detected' && Math.hypot(mine.x - zone.x, mine.z - zone.z) <= zone.radius * 0.85
    );
    if (existing) {
      mine.zoneId = existing.id;
      return existing;
    }

    const angle = Math.random() * Math.PI * 2;
    const minOff = (LAND_MINE.ZONE_OFFSET_MIN_CELLS ?? 0.45) * TILE_SIZE;
    const maxOff = (LAND_MINE.ZONE_OFFSET_MAX_CELLS ?? 0.95) * TILE_SIZE;
    const offset = minOff + Math.random() * Math.max(0, maxOff - minOff);
    const halfWorld = (GRID_SIZE * TILE_SIZE) * 0.5 - 1;
    const zx = Math.max(-halfWorld, Math.min(halfWorld, mine.x + Math.cos(angle) * offset));
    const zz = Math.max(-halfWorld, Math.min(halfWorld, mine.z + Math.sin(angle) * offset));
    const radius = (LAND_MINE.ZONE_DETECTED_RADIUS_CELLS ?? 2.25) * TILE_SIZE;

    const mesh = engine.modelFactory.createMineZoneMesh(radius, 'detected');
    const groundY = engine.getGroundHeightAt?.(zx, zz) || 0;
    mesh.position.set(zx, groundY + 0.05, zz);
    engine.entityGroup.add(mesh);

    const zone = {
      id: engine.nextEnemyId++,
      x: zx,
      z: zz,
      radius,
      kind: 'detected',
      airStrikeId: null,
      mesh,
    };
    engine.mineZones.push(zone);
    mine.zoneId = zone.id;
    return zone;
  }

  pruneEmptyMineZones() {
    const { engine } = this;
    if (!Array.isArray(engine.mineZones) || engine.mineZones.length === 0) return;
    for (let i = engine.mineZones.length - 1; i >= 0; i--) {
      const zone = engine.mineZones[i];
      if (!zone) {
        engine.mineZones.splice(i, 1);
        continue;
      }
      const hasMine = (engine.mines || []).some((m) => m && m.zoneId === zone.id);
      if (!hasMine) {
        if (zone.mesh) engine.entityGroup.remove(zone.mesh);
        zone.mesh?.geometry?.dispose?.();
        engine.mineZones.splice(i, 1);
      }
    }
  }

  plantMineAt(x, z, opts = {}) {
    const { engine } = this;
    const discovered = Boolean(opts.discovered);
    const mine = {
      id: engine.nextEnemyId++,
      x,
      z,
      armTimer: opts.armTimer ?? LAND_MINE.ARM_SEC,
      damage: opts.damage ?? LAND_MINE.DAMAGE,
      neutral: Boolean(opts.neutral),
      mapMine: Boolean(opts.mapMine),
      isAirSupport: Boolean(opts.isAirSupport),
      airStrikeId: opts.airStrikeId ?? null,
      discovered,
      zoneId: null,
      mesh: null,
    };
    if (opts.isAirSupport && opts.airStrikeId) {
      const zone = this.ensureAlliedMineZone(
        opts.airStrikeId,
        opts.zoneX ?? x,
        opts.zoneZ ?? z,
        opts.zoneRadius ?? 4 * TILE_SIZE
      );
      mine.zoneId = zone.id;
    }
    if (!opts.silent) sound.playMinePlant();

    engine.mines.push(mine);
  }

  updateMines(dt) {
    const { engine } = this;
    const detectRadius = LAND_MINE.DETECT_RADIUS_CELLS * TILE_SIZE;
    let nearestDist = Infinity;
    let nearestKind = null;

    for (let i = engine.mines.length - 1; i >= 0; i--) {
      const m = engine.mines[i];
      if (!m) continue;
      if (m.armTimer > 0) m.armTimer -= dt;

      const playerDist = Math.hypot(engine.playerX - m.x, engine.playerZ - m.z);
      if (playerDist <= detectRadius && playerDist < nearestDist) {
        nearestDist = playerDist;
        nearestKind = m.isAirSupport ? 'allied' : 'enemy';
      }

      if (!m.discovered) {
        const reconRevealed = Boolean(engine.isPointRevealedByReconDrone?.(m.x, m.z));
        if (playerDist <= detectRadius || reconRevealed) {
          m.discovered = true;
          if (!m.isAirSupport && !m.zoneId) {
            this.registerDetectedMineZone(m);
          }
          sound.playMineDetect();
        }
      }

      if (m.armTimer <= 0) {
        const hitPlayer = playerDist <= LAND_MINE.TRIGGER_RADIUS;
        const hitEnemy =
          m.neutral &&
          engine.enemies.some(
            (e) =>
              e.hp > 0 &&
              Math.hypot(e.x - m.x, e.z - m.z) <=
                LAND_MINE.TRIGGER_RADIUS + (e.isBoss ? 0.45 : 0.15)
          );
        if (hitPlayer || hitEnemy) {
          this.detonateMine(i);
          i = Math.min(i, engine.mines.length);
        }
      }
    }

    if (engine.playerHp > 0 && nearestDist <= detectRadius) {
      const nearDist = LAND_MINE.PROXIMITY_NEAR_DIST ?? 7.0;
      const critDist = LAND_MINE.PROXIMITY_CRITICAL_DIST ?? 4.0;
      const tier = nearestDist < critDist ? 'critical' : nearestDist < nearDist ? 'near' : 'far';
      engine.mineProximity = { dist: nearestDist, tier, kind: nearestKind };
      this._mineBeepTimer -= dt;
      if (this._mineBeepTimer <= 0) {
        sound.playMineProximityBeep(tier);
        this._mineBeepTimer =
          tier === 'critical'
            ? (LAND_MINE.BEEP_INTERVAL_CRITICAL ?? 0.18)
            : tier === 'near'
              ? (LAND_MINE.BEEP_INTERVAL_NEAR ?? 0.42)
              : (LAND_MINE.BEEP_INTERVAL_FAR ?? 0.85);
      }
    } else {
      engine.mineProximity = null;
      this._mineBeepTimer = 0;
    }
  }

  detonateMine(index, { triggeredByPlayer = false } = {}) {
    const { engine } = this;
    const m = engine.mines[index];
    if (!m) return;
    if (m.mesh) engine.entityGroup.remove(m.mesh);
    engine.mines.splice(index, 1);
    const blastRadius = LAND_MINE.BLAST_RADIUS_CELLS * TILE_SIZE;
    const damage = m.damage ?? LAND_MINE.DAMAGE;
    engine.fx?.shockwave?.(m.x, 0.1, m.z, 0.35, blastRadius, 0xff5a14, 0.48);
    engine.detonateExplosionAt(
      m.x,
      m.z,
      blastRadius,
      damage,
      false,
      { forceComponent: 'chassis' },
      true,
      LAND_MINE.PENETRATION,
      null,
      null,
      { skipMines: true }
    );
    if (m.neutral || triggeredByPlayer) {
      const isChainReaction = Boolean(triggeredByPlayer && !m.neutral && !m.isAirSupport);
      const targets = [...engine.enemies];
      for (let i = targets.length - 1; i >= 0; i--) {
        const e = targets[i];
        if (!e || e.hp <= 0) continue;
        const dist = Math.hypot(e.x - m.x, e.z - m.z);
        if (dist <= blastRadius + (e.isBoss ? 1.2 : 0.7)) {
          const edgeRatio = dist > blastRadius * 0.5 ? ARTILLERY.EDGE_DAMAGE_RATIO : 1.0;
          const eGrid = engine.worldToGrid(e.x, e.z);
          const craterMult =
            engine.grid[eGrid.row]?.[eGrid.col]?.type === TileType.CRATER ? 0.7 : 1.0;
          const eff = computeEffectiveDamage(
            damage * edgeRatio * craterMult,
            LAND_MINE.PENETRATION,
            engine.blastSideArmor(e.stats, e.x, e.z, e.hullAngle, m.x, m.z)
          );
          engine.damageEnemy(e, eff, {
            aspect: determineHitAspect(e.x, e.z, e.hullAngle, m.x, m.z),
            component: { forceComponent: 'chassis' },
            isAirSupport: Boolean(m.isAirSupport),
            airStrikeId: m.airStrikeId ?? null,
            isChainReaction,
          });
        }
      }
    }
    // Chain-detonate adjacent mines caught in the blast.
    for (let i = engine.mines.length - 1; i >= 0; i--) {
      const other = engine.mines[i];
      if (!other) continue;
      if (Math.hypot(other.x - m.x, other.z - m.z) <= blastRadius * LAND_MINE.CHAIN_RADIUS_RATIO) {
        this.detonateMine(i, { triggeredByPlayer });
        i = Math.min(i, engine.mines.length);
      }
    }
    this.pruneEmptyMineZones();
  }

  createArtilleryStrike(
    startX,
    startZ,
    targetX,
    targetZ,
    radius,
    duration,
    damage,
    fromPlayer,
    startY = 1.0,
    weaponId = 'HOWITZER'
  ) {
    const { engine } = this;
    const color = fromPlayer ? 0xf59e0b : 0xef4444;
    const ringGeo = new THREE.RingGeometry(radius - 0.14, radius, 28);
    ringGeo.rotateX(-Math.PI / 2);
    const ringMat = new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.85,
    });
    const ringMesh = new THREE.Mesh(ringGeo, ringMat);
    ringMesh.position.set(targetX, 0.07, targetZ);

    const fillGeo = new THREE.CircleGeometry(radius, 28);
    fillGeo.rotateX(-Math.PI / 2);
    const fillMat = new THREE.MeshBasicMaterial({
      color,
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.25,
    });
    const fillMesh = new THREE.Mesh(fillGeo, fillMat);
    fillMesh.position.set(targetX, 0.06, targetZ);
    fillMesh.scale.setScalar(0.05);

    const shellMesh = createArtilleryShellVisual(fromPlayer ? 'player' : 'enemy');
    shellMesh.position.set(startX, startY, startZ);
    shellMesh.rotation.order = 'YXZ';
    shellMesh.rotation.y = Math.atan2(targetX - startX, targetZ - startZ);
    const launchLen = Math.hypot(targetX - startX, targetZ - startZ) || 1;
    engine.fx.muzzleFlash(
      startX,
      startY,
      startZ,
      (targetX - startX) / launchLen,
      (targetZ - startZ) / launchLen,
      { scale: 0.9, tint: 0xffa040 }
    );

    markOwned(ringMesh);
    markOwned(fillMesh);
    engine.fxGroup.add(ringMesh);
    engine.fxGroup.add(fillMesh);
    engine.fxGroup.add(shellMesh);

    engine.hazardZones.push({
      x: targetX,
      z: targetZ,
      startX,
      startZ,
      startY,
      weaponId,
      radius,
      timer: duration,
      maxTimer: duration,
      damage,
      fromPlayer,
      ringMesh,
      fillMesh,
      shellMesh,
    });
  }

  updateHazardZones(dt, elapsed) {
    const { engine } = this;
    for (let i = engine.hazardZones.length - 1; i >= 0; i--) {
      const hz = engine.hazardZones[i];
      hz.timer -= dt;
      const progress = Math.min(1, Math.max(0, 1 - hz.timer / hz.maxTimer));
      hz.fillMesh.scale.setScalar(Math.max(0.05, progress));

      hz.ringMesh.visible =
        Math.floor(elapsed * ARTILLERY.MARKER_BLINK_RATE * 2) % 2 === 0;

      const curX = THREE.MathUtils.lerp(hz.startX, hz.x, progress);
      const curZ = THREE.MathUtils.lerp(hz.startZ, hz.z, progress);
      const startY = hz.startY ?? 0.8;
      const arcY =
        THREE.MathUtils.lerp(startY, 0.3, progress) +
        Math.sin(progress * Math.PI) * 6.5;
      hz.shellMesh.position.set(curX, arcY, curZ);
      const horizDist = Math.hypot(hz.x - hz.startX, hz.z - hz.startZ) || 1;
      const dy = (0.3 - startY) + Math.cos(progress * Math.PI) * Math.PI * 6.5;
      hz.shellMesh.rotation.order = 'YXZ';
      hz.shellMesh.rotation.x = Math.atan2(-dy, horizDist);
      hz.shellMesh.rotation.z += dt * 10;
      hz.trailAcc = (hz.trailAcc || 0) + dt;
      if (hz.trailAcc >= 0.03 / engine.fx.q) {
        hz.trailAcc = 0;
        engine.fx.shellSmokeTrail(curX, arcY, curZ, true);
      }

      if (hz.timer <= 0) {
        engine.fxGroup.remove(hz.ringMesh);
        engine.fxGroup.remove(hz.fillMesh);
        engine.fxGroup.remove(hz.shellMesh);
        engine.detonateExplosionAt(
          hz.x,
          hz.z,
          hz.radius,
          hz.damage,
          hz.fromPlayer,
          { zone: 'turret', aspect: 'front' },
          false,
          0,
          hz.sourceWeapon || null
        );
        engine.hazardZones.splice(i, 1);
      }
    }
  }

  detonateThermobaricAt(x, z, radius, damage, fromPlayer = false, airStrikeId = null) {
    const { engine } = this;
    sound.playExplosion(1.9, { x, z });
    engine.screenShake = Math.max(engine.screenShake || 0, 0.85);
    if (engine.fx?.thermobaricExplosion) {
      engine.fx.thermobaricExplosion(x, 0.55, z, radius);
    } else {
      engine.fx?.explosion?.(x, 0.55, z, { scale: 2.0, tint: 0xff4500 });
    }

    blastRepairStations(engine, x, z, radius, (d) => computeThermobaricDamage(damage, d, radius));
    let baseHitDmg = 0;
    let swampedWater = false;
    let rebuildWater = false;
    let rebuildIce = false;

    const searchSpan = radius + 0.5;
    const minG = engine.worldToGrid(x - searchSpan, z - searchSpan);
    const maxG = engine.worldToGrid(x + searchSpan, z + searchSpan);
    const minRow = Math.max(0, minG.row - 1);
    const maxRow = Math.min(engine.grid.length - 1, maxG.row + 1);
    const minCol = Math.max(0, minG.col - 1);
    const damagedPairs = new Set();
    const damagedStructures = new Set();
    for (let r = minRow; r <= maxRow; r++) {
      const row = engine.grid[r];
      if (!row) continue;
      const maxCol = Math.min(row.length - 1, maxG.col + 1);
      for (let c = minCol; c <= maxCol; c++) {
        const cell = row[c];
        if (!cell || cell.type === TileType.EMPTY) continue;
        const pos = engine.gridToWorld(r, c);
        const dist = Math.hypot(pos.x - x, pos.z - z);
        if (dist > searchSpan) continue;

        const tileDmg = Math.max(2, Math.round(computeThermobaricDamage(damage, dist, radius)));

        if (cell.type === TileType.DEEP_WATER) {
          engine.terrainDestruction?.convertCellToSwamp?.(cell, { allowWater: true });
          swampedWater = true;
          rebuildWater = true;
        } else if (cell.type === TileType.ICE) {
          engine.terrainDestruction?.meltIceCell?.(cell);
          rebuildIce = true;
        } else if (cell.type === TileType.BOXES || cell.type === TileType.WATER_TOWER || cell.type === TileType.BRICK) {
          engine.damageTileCell(cell, tileDmg, pos.x, pos.z, fromPlayer);
        } else if (cell.type === TileType.CONTAINER || cell.type === TileType.RAIL_CAR || cell.type === TileType.LOCOMOTIVE) {
          if (!damagedPairs.has(cell)) {
            damagedPairs.add(cell);
            if (cell.pairPartner) damagedPairs.add(cell.pairPartner);
            engine.damageTileCell(cell, Math.max(4, tileDmg), pos.x, pos.z, fromPlayer);
          }
        } else if (cell.type === TileType.BARREL) {
          engine.explodeBarrel(cell, fromPlayer);
        } else if (cell.surface === TileType.OIL_SLICK || cell.type === TileType.OIL_SLICK) {
          engine.terrainDestruction?.igniteOilSlick?.(cell);
        } else if (cell.type === TileType.FOREST) {
          engine.forestFire?.startBurning?.(cell, pos.x, pos.z);
        } else if (cell.type === TileType.CONCRETE || cell.type === TileType.HOUSE_1 || cell.type === TileType.HOUSE_2) {
          const hit = breachPointToward(pos.x, pos.z, x, z);
          engine.damageTileCell(cell, tileDmg, hit.x, hit.z, fromPlayer);
        } else if (cell.type === TileType.LANDMARK && cell.worldStructure?.state === 'intact') {
          if (!damagedStructures.has(cell.worldStructure)) {
            damagedStructures.add(cell.worldStructure);
            engine.terrainDestruction.damageWorldStructure(
              cell.worldStructure,
              Math.max(15, Math.round(tileDmg * 1.8)),
              pos.x,
              pos.z,
              pos.x - x,
              pos.z - z,
              fromPlayer
            );
          }
        } else if (cell.type === TileType.BASE && !fromPlayer) {
          baseHitDmg = Math.max(baseHitDmg, tileDmg);
        } else if (cell.type === TileType.ENEMY_BASE && fromPlayer) {
          engine.damageEnemyBase(cell, Math.max(4, Math.round(tileDmg * 0.65)), pos.x, pos.z);
        }
      }
    }
    engine.shipController?.damage.blast(x, z, radius, damage, fromPlayer);
    if (engine.trainController) {
      for (const train of engine.trainController.trains || []) {
        if (train.offscreen || train.destroyed) continue;
        for (const unit of train.units) {
          if (!unit.alive) continue;
          const d = Math.hypot(unit.x - x, unit.z - z);
          if (d <= radius + unit.hitRadius) {
            engine.trainController.damageUnit(train, unit, unit.cfg.artilleryDamage, unit.x, unit.z, 0, {
              fromPlayer: Boolean(fromPlayer),
            });
          }
        }
      }
    }
    if (baseHitDmg > 0) {
      engine.terrainDestruction.damageCommandBase(baseHitDmg, x, z);
    }
    if (swampedWater) {
      engine.tileBatcher?.sync?.();
    }
    if (rebuildWater || rebuildIce) {
      engine.rebuildWaterAndIceSurfaces?.(rebuildWater, rebuildIce);
    }

    const impactGrid = engine.worldToGrid(x, z);
    const impactCell = engine.grid[impactGrid.row]?.[impactGrid.col];
    if (impactCell && impactCell.type !== TileType.RUBBLE && radius >= TILE_SIZE * 1.1) {
      engine.terrainDestruction?.convertCellToCrater?.(impactCell);
    }
    engine.terrainDestruction?.crushPropsNear?.(x, z, searchSpan);
    this.detonateMinesInRadius(x, z, radius + 0.5, fromPlayer);

    if (fromPlayer) {
      this.damageDefenseTurretsInRadius(
        x,
        z,
        radius,
        (dist) => computeThermobaricDamage(damage, dist, radius),
        25
      );
      const targets = [...engine.enemies];
      for (let i = targets.length - 1; i >= 0; i--) {
        const e = targets[i];
        if (!e || e.hp <= 0) continue;
        const dist = Math.hypot(e.x - x, e.z - z);
        if (dist <= radius + (e.isBoss ? 1.2 : 0.7)) {
          const blastDmg = computeThermobaricDamage(damage, dist, radius);
          const eff = computeEffectiveDamage(
            blastDmg,
            25,
            engine.blastSideArmor(e.stats, e.x, e.z, e.hullAngle, x, z)
          );
          engine.damageEnemy(e, eff, {
            aspect: determineHitAspect(e.x, e.z, e.hullAngle, x, z),
            component: { cause: 'splash' },
            isAirSupport: Boolean(airStrikeId),
            airStrikeId,
          });
        }
      }
    } else if (engine.playerHp > DURABILITY.ZERO_HP) {
      const dist = Math.hypot(engine.playerX - x, engine.playerZ - z);
      if (dist <= radius + TANK_HIT_RADIUS.PLAYER) {
        const blastDmg = computeThermobaricDamage(damage, dist, radius);
        const eff = computeEffectiveDamage(
          blastDmg,
          25,
          engine.blastSideArmor(
            engine.playerStats,
            engine.playerX,
            engine.playerZ,
            engine.playerHullAngle,
            x,
            z
          )
        );
        engine.damagePlayer(eff, { zone: 'hull', aspect: 'front', cause: 'splash' });
      }
    }
  }

  detonateExplosionAt(
    x,
    z,
    radius,
    damage,
    fromPlayer,
    componentHit = null,
    isEnvironmental = false,
    penetration = 0,
    sourceWeapon = null,
    airStrikeId = null,
    options = null
  ) {
    const { engine } = this;
    if (isEnvironmental) {
      sound.playEnvironmentalExplosion({ x, z });
    } else {
      sound.playExplosion(1.4, { x, z });
    }
    engine.screenShake = Math.max(engine.screenShake, 0.55);
    engine.fx?.explosion?.(x, 0.55, z, {
      scale: THREE.MathUtils.clamp(radius / 2.4, 0.75, 1.6),
    });

    blastRepairStations(engine, x, z, radius, (d) => damage * (d > radius * 0.5 ? ARTILLERY.EDGE_DAMAGE_RATIO : 1));
    let hitCommandBase = false;
    const searchSpan = radius + 0.5;
    const minG = engine.worldToGrid(x - searchSpan, z - searchSpan);
    const maxG = engine.worldToGrid(x + searchSpan, z + searchSpan);
    const minRow = Math.max(0, minG.row - 1);
    const maxRow = Math.min(GRID_SIZE - 1, maxG.row + 1);
    const minCol = Math.max(0, minG.col - 1);
    const maxCol = Math.min(GRID_SIZE - 1, maxG.col + 1);
    const damagedPairs = new Set();
    const damagedStructures = new Set();
    const isAirBomb = sourceWeapon === 'AIR_BOMB';
    for (let r = minRow; r <= maxRow; r++) {
      for (let c = minCol; c <= maxCol; c++) {
        const cell = engine.grid[r]?.[c];
        if (!cell || cell.type === TileType.EMPTY) continue;
        const pos = engine.gridToWorld(r, c);
        if (Math.hypot(pos.x - x, pos.z - z) <= searchSpan) {
          if (cell.type === TileType.BOXES) {
            engine.damageTileCell(cell, 1, pos.x, pos.z, fromPlayer);
          } else if (cell.type === TileType.RUBBLE) {
            engine.terrainDestruction?.clearRubbleCell?.(cell);
          } else if (cell.type === TileType.BRICK) {
            engine.destroyTileCell(cell);
          } else if (cell.type === TileType.BARREL) {
            engine.explodeBarrel(cell, fromPlayer);
          } else if (cell.type === TileType.WATER_TOWER) {
            engine.damageTileCell(cell, 2, pos.x, pos.z, fromPlayer);
          } else if (cell.type === TileType.CONTAINER || cell.type === TileType.RAIL_CAR || cell.type === TileType.LOCOMOTIVE) {
            if (!damagedPairs.has(cell)) {
              damagedPairs.add(cell);
              if (cell.pairPartner) damagedPairs.add(cell.pairPartner);
              engine.damageTileCell(cell, 4, pos.x, pos.z, fromPlayer);
            }
          } else if (cell.surface === TileType.OIL_SLICK || cell.type === TileType.OIL_SLICK) {
            engine.terrainDestruction?.igniteOilSlick?.(cell);
          } else if (cell.type === TileType.FOREST) {
            engine.forestFire?.startBurning?.(cell, pos.x, pos.z);
          } else if (cell.type === TileType.CONCRETE) {
            const hit = breachPointToward(pos.x, pos.z, x, z);
            engine.damageTileCell(cell, 6, hit.x, hit.z);
          } else if (cell.type === TileType.HOUSE_1 || cell.type === TileType.HOUSE_2) {
            const hit = breachPointToward(pos.x, pos.z, x, z);
            engine.damageTileCell(cell, 15, hit.x, hit.z);
          } else if (cell.type === TileType.LANDMARK && cell.worldStructure?.state === 'intact') {
            if (!damagedStructures.has(cell.worldStructure)) {
              damagedStructures.add(cell.worldStructure);
              engine.terrainDestruction.damageWorldStructure(
                cell.worldStructure,
                isAirBomb ? 24 : 15,
                pos.x,
                pos.z,
                pos.x - x,
                pos.z - z,
                fromPlayer
              );
            }
          } else if (cell.type === TileType.BASE && !fromPlayer && !isEnvironmental) {
            hitCommandBase = true;
          } else if (cell.type === TileType.ENEMY_BASE && fromPlayer) {
            engine.damageEnemyBase(cell, isAirBomb ? 8 : 2, pos.x, pos.z);
          }
        }
      }
    }
    engine.shipController?.damage.blast(x, z, radius, damage, fromPlayer, penetration, isEnvironmental || options?.damageAll);
    if (engine.trainController) {
      for (const train of engine.trainController.trains || []) {
        if (train.offscreen || train.destroyed) continue;
        for (const unit of train.units) {
          if (!unit.alive) continue;
          const d = Math.hypot(unit.x - x, unit.z - z);
          if (d <= radius + unit.hitRadius) {
            engine.trainController.damageUnit(train, unit, unit.cfg.artilleryDamage, unit.x, unit.z, 0, {
              fromPlayer: Boolean(fromPlayer),
            });
          }
        }
      }
    }
    if (hitCommandBase) {
      engine.terrainDestruction.damageCommandBase(Math.min(damage || 18, 22), x, z);
    }

    const impactGrid = engine.worldToGrid(x, z);
    const impactCell = engine.grid[impactGrid.row]?.[impactGrid.col];
    if (impactCell && impactCell.type !== TileType.RUBBLE && radius >= TILE_SIZE * 1.1) {
      engine.terrainDestruction?.convertCellToCrater?.(impactCell);
    }
    engine.terrainDestruction?.crushPropsNear?.(x, z, searchSpan);
    if (!options?.skipMines) this.detonateMinesInRadius(x, z, radius + 0.5, fromPlayer);

    if (fromPlayer) {
      this.damageDefenseTurretsInRadius(
        x,
        z,
        radius,
        (dist) => damage * (dist > radius * 0.5 ? ARTILLERY.EDGE_DAMAGE_RATIO : 1.0),
        penetration
      );
    }
    if (fromPlayer || options?.damageAll) {
      const excludeEnemy = options?.excludeEnemy || null;
      const targets = [...engine.enemies];
      for (let i = targets.length - 1; i >= 0; i--) {
        const e = targets[i];
        if (!e || e === excludeEnemy || e.hp <= 0) continue;
        const dist = Math.hypot(e.x - x, e.z - z);
        if (dist <= radius + (e.isBoss ? 1.2 : 0.7)) {
          const edgeRatio =
            dist > radius * 0.5 ? ARTILLERY.EDGE_DAMAGE_RATIO : 1.0;
          const eGrid = engine.worldToGrid(e.x, e.z);
          const craterMult = engine.grid[eGrid.row]?.[eGrid.col]?.type === TileType.CRATER ? 0.7 : 1.0;
          const eff = computeEffectiveDamage(
            damage * edgeRatio * craterMult,
            penetration,
            engine.blastSideArmor(e.stats, e.x, e.z, e.hullAngle, x, z)
          );
          engine.damageEnemy(e, eff, {
            aspect: determineHitAspect(e.x, e.z, e.hullAngle, x, z),
            component: { cause: 'splash' },
            isAirSupport: Boolean(airStrikeId || sourceWeapon === 'AIR_BOMB' || sourceWeapon === 'AIR_MINE'),
            airStrikeId,
            isChainReaction: sourceWeapon === 'WARHEAD',
          });
        }
      }
    }
    if (!fromPlayer) {
      if (engine.contractState) engine.cargoServices.onEnemyBlast(x, z, radius);
      const dist = Math.hypot(engine.playerX - x, engine.playerZ - z);
      if (dist <= radius + 0.65) {
        const edgeRatio =
          dist > radius * 0.5 ? ARTILLERY.EDGE_DAMAGE_RATIO : 1.0;
        const pGrid = engine.worldToGrid(engine.playerX, engine.playerZ);
        const craterMult = engine.grid[pGrid.row]?.[pGrid.col]?.type === TileType.CRATER ? 0.7 : 1.0;
        const eff = computeEffectiveDamage(
          damage * edgeRatio * craterMult,
          penetration,
          engine.blastSideArmor(
            engine.playerStats,
            engine.playerX,
            engine.playerZ,
            engine.playerHullAngle,
            x,
            z
          )
        );
        engine.damagePlayer(eff, componentHit || { cause: 'splash' }, sourceWeapon);
      }
    }
  }

  /** Detonates all land mines within `radius` of `(x, z)`. */
  detonateMinesInRadius(x, z, radius, triggeredByPlayer = false) {
    const { engine } = this;
    if (!Array.isArray(engine.mines) || engine.mines.length === 0) return;
    for (let i = engine.mines.length - 1; i >= 0; i--) {
      const mine = engine.mines[i];
      if (!mine) continue;
      if (Math.hypot(mine.x - x, mine.z - z) <= radius) {
        this.detonateMine(i, { triggeredByPlayer: Boolean(triggeredByPlayer) });
        i = Math.min(i, engine.mines.length);
      }
    }
  }

  /** Applies blast splash damage to alive defense turrets within explosion reach. */
  damageDefenseTurretsInRadius(x, z, radius, getRawDamage, penetration) {
    const { engine } = this;
    const turrets = engine.defenseTurrets;
    if (!turrets || turrets.length === 0 || !engine.defenseTurretsCtrl) return;
    for (const turret of [...turrets]) {
      if (!turret?.alive) continue;
      const hitRadius = turret.radius || 0.88;
      const dist = Math.hypot(turret.x - x, turret.z - z);
      if (dist > radius + hitRadius) continue;
      const rawDmg = getRawDamage(dist);
      if (!(rawDmg > 0)) continue;
      engine.defenseTurretsCtrl.damage(turret, {
        x: turret.x,
        z: turret.z,
        damage: rawDmg,
        penetration,
        isExplosion: true,
      });
    }
  }

  /** Armour of the hull side facing a blast centre (armour always works per side). */
  blastSideArmor(stats, tankX, tankZ, hullYaw, blastX, blastZ) {
    if (!stats.directionalArmor) return stats.armor;
    if (Math.hypot(blastX - tankX, blastZ - tankZ) < 0.05) return stats.armor;
    const aspect = determineHitAspect(
      { x: tankX, z: tankZ, hullYaw: hullYaw || 0 },
      { x: blastX, z: blastZ },
      'hull'
    );
    return stats.armorByAspect[aspect] ?? stats.armor;
  }
}

