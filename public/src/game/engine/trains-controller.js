/** Moving railway trains controller: path following, transit respawn, horn warning, ramming, and destruction. */

import {
  TRAIN_DEFAULTS,
  TRAIN_FACTIONS,
  TRAIN_UNIT_CONFIGS,
  TRAIN_UNIT_TYPES,
} from '../vehicles/trains.js';
import { BULLET_POWER, computeEffectiveDamage } from '../constants.js';
import { GameStatus, TileType, checkMapDefeat, checkMapVictory } from '../types.js';
import { setCellObject } from '../terrains/layers.js';
import { extractRailTracks, sampleTrackAt } from '../terrains/rail-paths.js';
import { GRID_SIZE, TILE_SIZE } from '../levels.js';
import { sound } from '../sound.js';
import { t } from '../../i18n/index.js';


function cellCenterWorld(r, c) {
  const half = (GRID_SIZE * TILE_SIZE) / 2;
  return {
    x: c * TILE_SIZE - half + TILE_SIZE / 2,
    z: r * TILE_SIZE - half + TILE_SIZE / 2,
  };
}

function worldToGridCell(x, z) {
  const half = (GRID_SIZE * TILE_SIZE) / 2;
  const col = Math.floor((x + half) / TILE_SIZE);
  const row = Math.floor((z + half) / TILE_SIZE);
  if (row < 0 || row >= GRID_SIZE || col < 0 || col >= GRID_SIZE) return null;
  return { row, col };
}

/** Projects point (px, pz) onto a track polyline to find the nearest distance along it. */
function projectOntoTrack(track, px, pz) {
  const pts = track.points;
  let bestDist = 0;
  let bestErr = Infinity;
  let bestTangentX = 0;
  let bestTangentZ = -1;
  for (let i = 0; i < pts.length - 1; i++) {
    const a = pts[i];
    const b = pts[i + 1];
    const dx = b.x - a.x;
    const dz = b.z - a.z;
    const len2 = dx * dx + dz * dz;
    if (len2 < 1e-8) continue;
    const t = Math.max(0, Math.min(1, ((px - a.x) * dx + (pz - a.z) * dz) / len2));
    const qx = a.x + dx * t;
    const qz = a.z + dz * t;
    const err = Math.hypot(px - qx, pz - qz);
    if (err < bestErr) {
      bestErr = err;
      const segLen = Math.sqrt(len2);
      bestDist = a.cumDist + t * segLen;
      bestTangentX = dx / segLen;
      bestTangentZ = dz / segLen;
    }
  }
  return { dist: bestDist, err: bestErr, tx: bestTangentX, tz: bestTangentZ };
}

/** Tracks that carry moving trains (everything except interior dead ends). */
function isMovingTrack(track) {
  return track.mode === 'loop' || track.mode === 'transit' || track.mode === 'spur';
}

export class TrainController {
  constructor(engine) {
    this.engine = engine;
    this.trains = [];
    this.tracks = [];
    this.movingTrackCellSet = new Set();
    /** Trains on map-edge tracks (transit / spur) that take turns: only one is on the map at a time. */
    this._dispatchOrder = [];
    this._ramCooldowns = new Map();
  }

  clear() {
    for (const train of this.trains) {
      for (const unit of train.units) {
        if (unit.mesh && this.engine.mapGroup) {
          this.engine.mapGroup.remove(unit.mesh);
        }
      }
    }
    this.trains = [];
    this.tracks = [];
    this.movingTrackCellSet.clear();
    this._dispatchOrder = [];
    this._ramCooldowns.clear();
  }

  /**
   * Analyzes rail topology for the loaded sector and returns the Set of `"r,c"` cells
   * belonging to moving (`loop` or `transit`) tracks so `SectorLoaderController`
   * omits static rolling stock there and hands them over to `TrainController`.
   */
  prepareTracks(sector) {
    this.clear();
    this.tracks = extractRailTracks({
      surfaceGrid: sector.surfaceGrid,
      objectGrid: sector.objectGrid,
      railCurves: sector.railCurves || [],
      railTJunctions: sector.railTJunctions || [],
      railTJunctionsLeft: sector.railTJunctionsLeft || [],
      railBridges: sector.railBridges || [],
      gridSize: GRID_SIZE,
      tileSize: TILE_SIZE,
    });
    for (const track of this.tracks) {
      if (isMovingTrack(track)) {
        for (const k of track.cellSet) {
          this.movingTrackCellSet.add(k);
        }
      }
    }
    return this.movingTrackCellSet;
  }

  /**
   * Replaces the map's tracks for this attempt (scenario `rail.track()`): removes the trains
   * spawned on the map's rails and spawns them again on `tracks`.
   */
  replaceTracks(tracks, sector) {
    this.clear();
    this.tracks = tracks;
    for (const track of tracks) {
      if (isMovingTrack(track)) for (const k of track.cellSet) this.movingTrackCellSet.add(k);
    }
    this.setup(sector);
  }

  /** Spawns moving trains on all `loop`, `transit` and `spur` tracks after `engine.grid` is built. */
  setup(sector) {
    const movingTracks = this.tracks.filter(isMovingTrack);
    if (movingTracks.length === 0) return;

    const overrides = Array.isArray(sector.trains) ? sector.trains : [];
    const networkGroups = [];
    const byNetwork = new Map();
    for (const t of movingTracks) {
      const netKey = t.networkId ?? networkGroups.length;
      if (!byNetwork.has(netKey)) {
        const group = [];
        byNetwork.set(netKey, group);
        networkGroups.push(group);
      }
      byNetwork.get(netKey).push(t);
    }

    for (let idx = 0; idx < networkGroups.length; idx++) {
      const routePool = networkGroups[idx];
      const override = overrides[idx] || null;
      let track = null;
      let placed = null;
      for (const candidate of routePool) {
        const p = this._extractPlacedConsist(sector, candidate);
        if (p) {
          track = candidate;
          placed = p;
          break;
        }
      }
      if (!track) {
        track = routePool[Math.floor(Math.random() * routePool.length)];
      }

      const spawnArmored =
        override?.armored != null
          ? Boolean(override.armored)
          : !override?.consist?.length && Math.random() < 0.5;

      const defaultList = spawnArmored
        ? TRAIN_DEFAULTS.armoredDefaultConsist
        : TRAIN_DEFAULTS.defaultConsist;
      const consistSpecs = override?.consist?.length
        ? override.consist.map((kind, i) => ({
            kind,
            colorIndex: i % 4,
          }))
        : spawnArmored
        ? defaultList.map((kind, i) => ({
            kind,
            colorIndex: (idx + i) % 4,
          }))
        : placed?.specs?.length
        ? placed.specs
        : defaultList.map((kind, i) => ({
            kind,
            colorIndex: (idx + i) % 4,
          }));

      const isArmored =
        spawnArmored ||
        consistSpecs.some((s) => Boolean(TRAIN_UNIT_CONFIGS[s.kind]?.isArmored));
      const faction =
        override?.faction || (isArmored ? TRAIN_FACTIONS.ENEMY : TRAIN_FACTIONS.NEUTRAL);
      const speed =
        Number(override?.speed) > 0
          ? Number(override.speed)
          : isArmored
          ? TRAIN_DEFAULTS.armoredSpeed
          : TRAIN_DEFAULTS.speed;
      const respawnSec =
        override?.respawnSec != null && override.respawnSec !== '' && Number(override.respawnSec) >= 0
          ? Number(override.respawnSec)
          : TRAIN_DEFAULTS.transitRespawnSec;

      // Spur trains always enter locomotive-first from the map edge (track distance 0)
      const fixedDirection = override?.direction === -1 ? -1 : override?.direction === 1 ? 1 : null;
      let direction = track.mode !== 'spur' && fixedDirection === -1 ? -1 : 1;
      let startHeadDist =
        track.mode === 'transit' || track.mode === 'spur'
          ? direction < 0
            ? track.totalLength + TRAIN_DEFAULTS.offscreenMargin
            : -TRAIN_DEFAULTS.offscreenMargin
          : 0;
      let parked = false;

      if (override?.startDist != null && override.startDist !== '' && Number.isFinite(Number(override.startDist))) {
        startHeadDist = Number(override.startDist);
      } else if (placed && placed.locoPos && !isArmored) {
        parked = track.mode === 'spur';
        const proj = projectOntoTrack(track, placed.locoPos.x, placed.locoPos.z);
        startHeadDist = proj.dist;
        // Align travel direction with the locomotive's authored facing (-Z local = forward)
        const fwdX = -Math.sin(placed.locoYaw);
        const fwdZ = -Math.cos(placed.locoYaw);
        const dot = fwdX * proj.tx + fwdZ * proj.tz;
        if (dot < -0.25) direction = -1;
        else if (dot > 0.25) direction = 1;
      }

      const train = this._createTrain({
        id: `train_${idx}`,
        track,
        routePool,
        fixedDirection,
        faction,
        isArmored,
        requiredForVictory: Boolean(override?.requiredForVictory),
        defeatOnLoss: Boolean(override?.defeatOnLoss),
        direction,
        speed,
        respawnSec,
        headDist: startHeadDist,
        consistSpecs,
      });
      if (parked) {
        // Authored rolling stock on a spur waits where it was placed, then backs out to the edge
        train.motion = 0;
        train.dwellTimer = TRAIN_DEFAULTS.spurDwellSec;
      }
      this.trains.push(train);
      this._syncTrainVisuals(train, 0);
    }

    // Several edge railroads share one schedule: the first train runs, the rest wait their turn offscreen
    this._dispatchOrder = this.trains.filter((t) => t.track.mode !== 'loop');
    if (this._dispatchOrder.length > 1) {
      const onMap = (t) => t.headDist >= 0 && t.headDist <= t.track.totalLength;
      const first = this._dispatchOrder.find(onMap) || this._dispatchOrder[0];
      for (const t of this._dispatchOrder) {
        if (t !== first) this._holdOffscreen(t);
      }
    }
  }

  /** Hides a train offscreen until the dispatcher gives it the next turn. */
  _holdOffscreen(train) {
    train.offscreen = true;
    train.motion = 0;
    train.dwellTimer = 0;
    train.respawnTimer = Infinity;
    this._setTrainVisibility(train, false);
  }

  /**
   * Scripted scenes (scenario director): takes every train off the map until the sector is loaded
   * again. Held trains are marked `held` and never return.
   */
  holdAllTrains() {
    for (const train of this.trains) {
      this._holdOffscreen(train);
      train.held = true;
    }
  }

  /**
   * Called when a dispatched train leaves the map or is wrecked: the next live train in the
   * rotation (possibly the same one) enters after the leaving train's `respawnSec` pause.
   */
  _dispatchNext(train) {
    const order = this._dispatchOrder;
    const idx = order.indexOf(train);
    if (idx < 0) return;
    for (let step = 1; step <= order.length; step++) {
      const next = order[(idx + step) % order.length];
      if (next.destroyed) continue;
      if (next !== train && !next.offscreen) return; // another train is already on the map
      if (next !== train) train.respawnTimer = Infinity;
      next.respawnTimer = train.respawnSec;
      return;
    }
  }

  _extractPlacedConsist(sector, track) {
    const objGrid = sector.objectGrid;
    if (!objGrid) return null;

    const fixedByAnchor = new Map();
    const tailSet = new Set();
    for (const f of sector.fixedObjects || []) {
      if (f.kind !== 'locomotive') continue;
      const tail = f.orientation === 'ew' ? { row: f.row, col: f.col + 1 } : { row: f.row + 1, col: f.col };
      fixedByAnchor.set(`${f.row},${f.col}`, f);
      tailSet.add(`${tail.row},${tail.col}`);
    }

    let locoPos = null;
    let locoYaw = 0;
    const cars = [];
    const seenCars = new Set();

    const keys = track.orderedKeys?.length ? track.orderedKeys : [...track.cellSet];
    for (let idx = 0; idx < keys.length; idx++) {
      const k = keys[idx];
      const [r, c] = k.split(',').map(Number);
      const obj = objGrid[r]?.[c];
      if (obj === TileType.LOCOMOTIVE && !tailSet.has(k) && !locoPos) {
        const fixed = fixedByAnchor.get(k);
        const orientation = fixed?.orientation || 'ns';
        const rotDeg = sector.objectRotations?.[r]?.[c] || 0;
        const center = cellCenterWorld(r, c);
        locoPos = {
          x: center.x + (orientation === 'ew' ? TILE_SIZE * 0.5 : 0),
          z: center.z + (orientation === 'ns' ? TILE_SIZE * 0.5 : 0),
        };
        locoYaw = (orientation === 'ew' ? Math.PI / 2 : 0) + (rotDeg === 180 || rotDeg === 270 ? Math.PI : 0);
      } else if (obj === TileType.RAIL_CAR && !seenCars.has(k)) {
        seenCars.add(k);
        const nextKey = keys[idx + 1];
        if (nextKey) {
          const [nr, nc] = nextKey.split(',').map(Number);
          if (objGrid[nr]?.[nc] === TileType.RAIL_CAR && !seenCars.has(nextKey)) {
            seenCars.add(nextKey);
          }
        }
        const variant = (r + c) % 2 === 0 ? 'closed' : 'open';
        const bakedColor = sector.tacticalStyles?.[r]?.[c];
        const colorIndex = bakedColor >= 0 ? bakedColor : (r * 5 + c * 11) % 4;
        cars.push({
          kind: variant === 'open' ? TRAIN_UNIT_TYPES.RAIL_CAR_OPEN : TRAIN_UNIT_TYPES.RAIL_CAR_CLOSED,
          colorIndex,
        });
      }
    }

    if (!locoPos && cars.length === 0) return null;
    const specs = [{ kind: TRAIN_UNIT_TYPES.LOCOMOTIVE, colorIndex: 0 }, ...cars];
    return { specs, locoPos, locoYaw };
  }

  _createTrain({
    id,
    track,
    routePool = null,
    fixedDirection = null,
    faction = TRAIN_FACTIONS.NEUTRAL,
    isArmored = false,
    requiredForVictory = false,
    defeatOnLoss = false,
    direction,
    speed,
    respawnSec,
    headDist,
    consistSpecs,
  }) {
    const units = [];
    let offset = 0;
    for (let i = 0; i < consistSpecs.length; i++) {
      const spec = consistSpecs[i];
      const cfg = TRAIN_UNIT_CONFIGS[spec.kind] || TRAIN_UNIT_CONFIGS[TRAIN_UNIT_TYPES.RAIL_CAR_CLOSED];
      if (i > 0) {
        const prevCfg = units[i - 1].cfg;
        offset += prevCfg.length * 0.5 + cfg.length * 0.5 + TRAIN_DEFAULTS.unitGap;
      }
      const mesh = this._createUnitMesh(spec.kind, spec.colorIndex ?? i, faction);
      if (mesh && this.engine.mapGroup) {
        this.engine.mapGroup.add(mesh);
      }
      units.push({
        id: `${id}_unit_${i}`,
        kind: spec.kind,
        cfg,
        isLocomotive: Boolean(cfg.isLocomotive || spec.kind === TRAIN_UNIT_TYPES.LOCOMOTIVE),
        colorIndex: spec.colorIndex ?? i,
        hp: cfg.maxHP,
        maxHp: cfg.maxHP,
        alive: true,
        turretAlive: Boolean(cfg.weaponKind),
        turretYaw: 0,
        fireCooldown: cfg.fireCooldown ? cfg.fireCooldown * (0.35 + Math.random() * 0.4) : 0,
        salvoRemaining: 0,
        salvoTimer: 0,
        apsCharges: cfg.apsMaxCharges || 0,
        apsMaxCharges: cfg.apsMaxCharges || 0,
        offset,
        hitRadius: cfg.hitRadius,
        mesh,
        x: 0,
        z: 0,
        yOffset: 0,
        yaw: 0,
        visible: true,
      });
    }

    return {
      id,
      track,
      routePool: routePool || [track],
      fixedDirection,
      faction,
      isArmored,
      requiredForVictory,
      defeatOnLoss,
      locomotiveAlive: true,
      /** Which way the locomotive faces along the track (+1 toward the track end); cars trail behind it. */
      direction,
      /** Travel sign along the track: equals `direction` when driving forward, 0 while stopped. */
      motion: direction,
      dwellTimer: 0,
      speed,
      respawnSec,
      headDist,
      totalTrainLength: offset + (units[units.length - 1]?.cfg.length || 3.88) * 0.5,
      units,
      offscreen: false,
      respawnTimer: 0,
      empTimer: 0,
      destroyed: false,
      hornTimer: 0,
      headlightFlashTimer: 0,
    };
  }

  _createUnitMesh(kind, colorIndex, faction = TRAIN_FACTIONS.NEUTRAL) {
    const mf = this.engine.modelFactory;
    if (!mf) return null;
    const cfg = TRAIN_UNIT_CONFIGS[kind];
    let mesh = null;
    if (cfg?.isArmored) {
      const paintHex = faction === TRAIN_FACTIONS.ALLY ? (cfg.allyPaintHex ?? cfg.paintHex) : cfg.paintHex;
      if (cfg.isLocomotive && mf.createArmoredLocomotiveBlock) {
        mesh = mf.createArmoredLocomotiveBlock(paintHex, cfg.glowHex);
      } else if (mf.createArmoredRailCarBlock) {
        mesh = mf.createArmoredRailCarBlock(kind, paintHex);
      }
    } else if ((kind === TRAIN_UNIT_TYPES.LOCOMOTIVE || cfg?.isLocomotive) && mf.createLocomotiveBlock) {
      mesh = mf.createLocomotiveBlock('ns', 2);
    } else if (mf.createRailCarBlock) {
      const variant = cfg?.variant === 'open' || kind === TRAIN_UNIT_TYPES.RAIL_CAR_OPEN ? 'open' : 'closed';
      mesh = mf.createRailCarBlock('ns', variant, 2, colorIndex);
    }
    if (mesh) mesh.userData.batchTile = false;
    return mesh;
  }

  update(dt, elapsed) {
    if (this.trains.length === 0) return;

    for (const [k, t] of this._ramCooldowns) {
      if (t - dt <= 0) this._ramCooldowns.delete(k);
      else this._ramCooldowns.set(k, t - dt);
    }

    for (const train of this.trains) {
      if (train.destroyed) {
        if (train.isArmored && !train.offscreen) {
          this._checkTankCollisions(train, true);
          this._updateArmoredDamageFx(train, dt);
        }
        continue;
      }

      if (train.hornTimer > 0) train.hornTimer = Math.max(0, train.hornTimer - dt);
      if (train.headlightFlashTimer > 0) {
        train.headlightFlashTimer = Math.max(0, train.headlightFlashTimer - dt);
      }

      if (train.offscreen) {
        train.respawnTimer -= dt;
        if (train.respawnTimer <= 0) {
          train.offscreen = false;
          if (train.routePool?.length > 1) {
            train.track = train.routePool[Math.floor(Math.random() * train.routePool.length)];
          }
          if (train.track.mode === 'spur') {
            train.direction = 1;
          } else if (train.fixedDirection != null) {
            train.direction = train.fixedDirection;
          } else if (train.routePool?.length > 1) {
            train.direction = Math.random() < 0.5 ? 1 : -1;
          }
          train.motion = train.direction;
          train.headDist =
            train.direction > 0
              ? -TRAIN_DEFAULTS.offscreenMargin
              : train.track.totalLength + TRAIN_DEFAULTS.offscreenMargin;
          this._setTrainVisibility(train, true);
        } else {
          continue;
        }
      }

      if (train.empTimer > 0) train.empTimer = Math.max(0, train.empTimer - dt);
      const empStunned =
        train.isArmored &&
        ((train.empTimer || 0) > 0 ||
          (train.faction === TRAIN_FACTIONS.ENEMY && (this.engine.empTimer || 0) > 0));

      if (train.locomotiveAlive && !empStunned) {
        if (train.dwellTimer > 0) {
          train.dwellTimer -= dt;
          if (train.dwellTimer <= 0) {
            train.dwellTimer = 0;
            train.motion = -1; // back out towards the map edge
          }
        }

        train.headDist += train.motion * train.speed * dt;

        if (train.track.mode === 'spur') {
          if (this._updateSpur(train)) continue;
        } else if (train.track.mode === 'loop') {
          const total = train.track.totalLength;
          if (total > 0) {
            if (train.headDist >= total || train.headDist < 0) {
              const loopPool = (train.routePool || []).filter((r) => r.mode === 'loop');
              if (loopPool.length > 1) {
                const nextTrack = loopPool[Math.floor(Math.random() * loopPool.length)];
                const p0 = train.track.points?.[0];
                const n0 = nextTrack.points?.[0];
                if (nextTrack !== train.track && p0 && n0 && Math.hypot(p0.x - n0.x, p0.z - n0.z) < 0.1) {
                  train.headDist = train.headDist >= total ? train.headDist - total : nextTrack.totalLength + train.headDist;
                  train.track = nextTrack;
                }
              }
            }
            const curTotal = train.track.totalLength;
            train.headDist = ((train.headDist % curTotal) + curTotal) % curTotal;
          }
        } else if (train.track.mode === 'transit') {
          const margin = TRAIN_DEFAULTS.offscreenMargin + train.totalTrainLength;
          const exitedForward = train.direction > 0 && train.headDist > train.track.totalLength + margin;
          const exitedBackward = train.direction < 0 && train.headDist < -margin;
          if (exitedForward || exitedBackward) {
            train.offscreen = true;
            train.respawnTimer = train.respawnSec;
            this._dispatchNext(train);
            this._setTrainVisibility(train, false);
            continue;
          }
        }
      }

      this._syncTrainVisuals(train, elapsed);
      if (train.locomotiveAlive && !empStunned) this._checkHornWarning(train);
      this._checkTankCollisions(train, empStunned);
      if (train.isArmored) {
        if (train.inTunnel) continue;
        if (empStunned) {
          if (Math.random() < 0.16) {
            const live = train.units.filter((u) => u.alive);
            const targetUnit = live[Math.floor(Math.random() * live.length)];
            if (targetUnit) this.engine.spawnSparks?.(targetUnit.x, 1.15, targetUnit.z, 0x06b6d4, 2);
          }
        } else {
          this._updateArmoredTrainCombat(train, dt);
        }
        this._updateArmoredDamageFx(train, dt);
      }
    }
  }

  /** Track distance of the consist's far end (the end nearest the spur's buffer). */
  _spurFarEnd(train) {
    const units = train.units;
    const last = units[units.length - 1];
    const tailDist = train.headDist - train.direction * last.offset;
    return train.direction > 0
      ? train.headDist + units[0].cfg.length * 0.5
      : tailDist + last.cfg.length * 0.5;
  }

  /**
   * Spur cycle: drive in from the edge, stop at the buffer end, dwell, back out past the edge.
   * Returns true when the train has left the map and is now waiting offscreen.
   */
  _updateSpur(train) {
    const farEnd = this._spurFarEnd(train);
    if (train.motion > 0) {
      const stopDist = train.track.totalLength + TILE_SIZE * 0.5 - TRAIN_DEFAULTS.spurBufferGap;
      if (farEnd >= stopDist) {
        train.headDist -= farEnd - stopDist;
        train.motion = 0;
        train.dwellTimer = TRAIN_DEFAULTS.spurDwellSec;
      }
    } else if (train.motion < 0) {
      const exitDist = -TRAIN_DEFAULTS.offscreenMargin + train.units[0].cfg.length * 0.5;
      if (farEnd < exitDist) {
        train.motion = 0;
        train.offscreen = true;
        train.respawnTimer = train.respawnSec;
        this._setTrainVisibility(train, false);
        this._dispatchNext(train);
        return true;
      }
    }
    return false;
  }

  _setTrainVisibility(train, visible) {
    for (const u of train.units) {
      u.visible = visible;
      if (u.mesh) u.mesh.visible = visible;
    }
  }

  _syncTrainVisuals(train, elapsed) {
    for (const u of train.units) {
      if (!u.alive && !train.isArmored) continue;
      const dist = train.headDist - train.direction * u.offset;
      const sample = sampleTrackAt(train.track, dist);
      if (!sample) continue;
      u.x = sample.x;
      u.z = sample.z;
      u.yOffset = sample.onBridge ? 0.20 : 0;
      u.yaw = train.direction > 0 ? sample.yaw : sample.yaw + Math.PI;
      if (u.mesh) {
        u.mesh.position.set(u.x, u.yOffset, u.z);
        u.mesh.rotation.y = u.yaw;
        if (u.mesh.userData?.turret) {
          u.mesh.userData.turret.rotation.y = u.turretYaw - u.yaw;
        }
      }
    }

    const loco = train.units[0];
    if (loco?.alive && loco.mesh && this.engine.modelFactory?.tacticalModels?.ready) {
      const basePaint = train.faction === TRAIN_FACTIONS.ALLY ? (loco.cfg.allyPaintHex ?? loco.cfg.paintHex) : loco.cfg.paintHex;
      const keepPaint = train.isArmored ? basePaint : (loco.hp <= loco.maxHp * 0.5 ? 0x334155 : (basePaint ?? TRAIN_UNIT_CONFIGS.LOCOMOTIVE.paintHex));
      if (train.headlightFlashTimer > 0) {
        train._headlightFlashing = true;
        const flashOn = Math.floor(elapsed * 12) % 2 === 0;
        this.engine.modelFactory.tacticalModels.recolor(loco.mesh, {
          paintHex: keepPaint,
          glowHex: flashOn ? 0xffffff : TRAIN_UNIT_CONFIGS.LOCOMOTIVE.glowHex,
        });
      } else if (train._headlightFlashing) {
        train._headlightFlashing = false;
        this.engine.modelFactory.tacticalModels.recolor(loco.mesh, {
          paintHex: keepPaint,
          glowHex: TRAIN_UNIT_CONFIGS.LOCOMOTIVE.glowHex,
        });
      }
    }
  }

  _checkHornWarning(train) {
    if (train.hornTimer > 0 || train.motion === 0) return;
    const loco = train.units[0];
    if (!loco || !loco.alive) return;

    // The leading unit is the locomotive when driving forward and the last car when backing out
    const reversing = train.motion !== train.direction;
    const lead = reversing ? train.units[train.units.length - 1] : loco;
    const sign = reversing ? -1 : 1;
    const fwdX = -Math.sin(lead.yaw) * sign;
    const fwdZ = -Math.cos(lead.yaw) * sign;
    const ahead = TRAIN_DEFAULTS.hornAheadDist;

    const isInCorridor = (tx, tz) => {
      const dx = tx - lead.x;
      const dz = tz - lead.z;
      const along = dx * fwdX + dz * fwdZ;
      if (along < 1.5 || along > ahead) return false;
      const perp = Math.abs(dx * -fwdZ + dz * fwdX);
      return perp <= 2.3;
    };

    let triggered = this.engine.playerHp > 0 && isInCorridor(this.engine.playerX, this.engine.playerZ);
    if (!triggered) {
      for (const e of this.engine.enemies || []) {
        if (e.hp > 0 && isInCorridor(e.x, e.z)) {
          triggered = true;
          break;
        }
      }
    }

    if (triggered) {
      train.hornTimer = TRAIN_DEFAULTS.hornCooldownSec;
      train.headlightFlashTimer = 1.6;
      sound.playTrainHorn?.({ x: loco.x, z: loco.z });
    }
  }

  _checkTankCollisions(train, empStunned = false) {
    const engine = this.engine;

    const testUnitAgainst = (unit, tx, tz, tankRadius, key, onHit) => {
      if (this._ramCooldowns.has(key)) return;
      const fwdX = -Math.sin(unit.yaw);
      const fwdZ = -Math.cos(unit.yaw);
      const dx = tx - unit.x;
      const dz = tz - unit.z;
      const along = dx * fwdX + dz * fwdZ;
      const halfLen = unit.cfg.length * 0.5;
      const halfWid = unit.cfg.width * 0.5;
      if (Math.abs(along) > halfLen + tankRadius) return;
      const sideX = -fwdZ;
      const sideZ = fwdX;
      const lateral = dx * sideX + dz * sideZ;
      if (Math.abs(lateral) > halfWid + tankRadius) return;

      const pushSign = lateral >= 0 ? 1 : -1;
      if (train.motion === 0 || !train.locomotiveAlive || empStunned) {
        // A stopped or wrecked train is a solid obstacle: push the tank out along the shallowest axis
        const penAlong = halfLen + tankRadius - Math.abs(along);
        const penLat = halfWid + tankRadius - Math.abs(lateral);
        if (penAlong < penLat) {
          const alongSign = along >= 0 ? 1 : -1;
          onHit(fwdX * alongSign * (penAlong + 0.02), fwdZ * alongSign * (penAlong + 0.02), 0);
        } else {
          onHit(sideX * pushSign * (penLat + 0.02), sideZ * pushSign * (penLat + 0.02), 0);
        }
        return;
      }
      this._ramCooldowns.set(key, TRAIN_DEFAULTS.ramCooldownSec);
      const pushDist = unit.cfg.ramKnockback;
      onHit(sideX * pushSign * pushDist, sideZ * pushSign * pushDist, unit.cfg.ramDamage);
    };

    const arenaHalf = (GRID_SIZE * TILE_SIZE) / 2;
    const applySafeKnockback = (entity, px, pz, radius, canCrossWater = false) => {
      const steps = 4;
      const stepX = px / steps;
      const stepZ = pz / steps;
      let curX = entity.x;
      let curZ = entity.z;
      const clampCoord = (v) => Math.max(-arenaHalf + radius, Math.min(arenaHalf - radius, v));
      for (let s = 0; s < steps; s++) {
        const nx = clampCoord(curX + stepX);
        const nz = clampCoord(curZ + stepZ);
        if (typeof engine.checkTankWallCollision === 'function') {
          if (!engine.checkTankWallCollision(nx, nz, radius, canCrossWater)) {
            curX = nx;
            curZ = nz;
          } else if (!engine.checkTankWallCollision(nx, curZ, radius, canCrossWater)) {
            curX = nx;
          } else if (!engine.checkTankWallCollision(curX, nz, radius, canCrossWater)) {
            curZ = nz;
          } else {
            break;
          }
        } else {
          curX = nx;
          curZ = nz;
        }
      }
      entity.x = curX;
      entity.z = curZ;
    };

    for (const unit of train.units) {
      if (!unit.alive && !train.isArmored) continue;
      if (engine.playerHp > 0) {
        testUnitAgainst(unit, engine.playerX, engine.playerZ, 0.85, 'player', (px, pz, dmg) => {
          const pTarget = { x: engine.playerX, z: engine.playerZ };
          applySafeKnockback(
            pTarget,
            px,
            pz,
            0.85,
            Boolean(engine.playerStats?.canCrossWater)
          );
          engine.playerX = pTarget.x;
          engine.playerZ = pTarget.z;
          if (dmg <= 0 || train.faction === TRAIN_FACTIONS.ALLY) return;
          engine.damagePlayer(dmg, { zone: 'hull', aspect: 'side' }, 'TRAIN_RAM');
          engine.fx?.armorHit?.(engine.playerX, 0.85, engine.playerZ, { scale: 1.1, colorHex: 0xf97316 });
          sound.playObjectHit?.({ x: unit.x, z: unit.z });
        });
      }
      for (const enemy of engine.enemies || []) {
        if (enemy.hp <= 0) continue;
        const eRadius = enemy.isBoss ? 1.15 : 0.85;
        testUnitAgainst(unit, enemy.x, enemy.z, eRadius, `enemy_${enemy.id}`, (px, pz, dmg) => {
          applySafeKnockback(
            enemy,
            px,
            pz,
            eRadius,
            Boolean(enemy.stats?.canCrossWater)
          );
          if (dmg <= 0 || train.faction === TRAIN_FACTIONS.ENEMY) return;
          if (typeof engine.damageEnemy === 'function') {
            engine.damageEnemy(enemy, dmg, { fromPlayer: train.faction === TRAIN_FACTIONS.ALLY, aspect: 'side', hitX: enemy.x, hitZ: enemy.z });
          } else {
            enemy.hp -= dmg;
          }
          engine.fx?.armorHit?.(enemy.x, 0.85, enemy.z, { scale: 1.0, colorHex: 0xf97316 });
          sound.playObjectHit?.({ x: unit.x, z: unit.z });
        });
      }
    }
  }

  /** Tests if a projectile at `(px, pz)` hits any live moving train unit (or wrecked armored car). */
  findUnitAtPoint(px, pz, { includeArmoredWrecks = true, ignoreTrain = null } = {}) {
    for (const train of this.trains) {
      if (train.offscreen) continue;
      if (ignoreTrain && train === ignoreTrain) continue;
      if (train.destroyed && !(includeArmoredWrecks && train.isArmored)) continue;
      for (const unit of train.units) {
        if (!unit.alive && !(includeArmoredWrecks && train.isArmored)) continue;
        const fwdX = -Math.sin(unit.yaw);
        const fwdZ = -Math.cos(unit.yaw);
        const dx = px - unit.x;
        const dz = pz - unit.z;
        const along = dx * fwdX + dz * fwdZ;
        const lateral = dx * -fwdZ + dz * fwdX;
        if (Math.abs(along) <= unit.cfg.length * 0.5 && Math.abs(lateral) <= unit.cfg.width * 0.5 + 0.15) {
          return { train, unit };
        }
      }
    }
    return null;
  }

  /** Returns the number of live required trains (for mission victory gating). */
  countRequiredActiveTrains() {
    let count = 0;
    for (const train of this.trains) {
      if (train.requiredForVictory && !train.destroyed) count++;
    }
    return count;
  }

  /** Finds the nearest live allied armored train unit within `maxRange` (for enemy AI targeting). */
  findNearestAlliedTrainTarget(x, z, maxRange = 28) {
    let best = null;
    let bestDist = maxRange;
    for (const train of this.trains) {
      if (train.offscreen || train.inTunnel || train.destroyed || train.faction !== TRAIN_FACTIONS.ALLY) continue;
      for (const unit of train.units) {
        if (!unit.alive) continue;
        const d = Math.hypot(unit.x - x, unit.z - z);
        if (d < bestDist) {
          bestDist = d;
          best = {
            train,
            unit,
            x: unit.x,
            z: unit.z,
            dist: d,
            radius: Math.max(1.0, (unit.cfg?.width || 1.9) * 0.5),
          };
        }
      }
    }
    return best;
  }

  /** Intercepts hostile projectiles near any live armored APS rail car. */
  tryApsIntercept(p) {
    if (!p || p.isFlame) return false;
    const engine = this.engine;
    const cost = p.isMissile || p.isArtillery || p.bulletPower === BULLET_POWER.HEAVY ? 2 : 1;
    for (const train of this.trains) {
      if (train.offscreen || train.destroyed || !train.isArmored) continue;
      if ((train.empTimer || 0) > 0) continue;
      if (train.faction === TRAIN_FACTIONS.ENEMY && (engine.empTimer || 0) > 0) continue;
      if (p.trainFaction && p.trainFaction === train.faction) continue;
      const isHostile =
        (train.faction === TRAIN_FACTIONS.ENEMY && p.fromPlayer) ||
        (train.faction === TRAIN_FACTIONS.ALLY && !p.fromPlayer);
      if (!isHostile) continue;
      for (const unit of train.units) {
        if (!unit.alive || unit.apsCharges < cost) continue;
        const radius = unit.cfg.apsRadius || 4.8;
        if (Math.hypot(p.x - unit.x, p.z - unit.z) <= radius) {
          unit.apsCharges -= cost;
          engine.fx?.apsIntercept?.(p.x, p.flightY ?? 0.9, p.z, unit.x, unit.z);
          sound.playObjectHit?.({ x: p.x, z: p.z });
          return true;
        }
      }
    }
    return false;
  }

  _updateArmoredTrainCombat(train, dt) {
    const engine = this.engine;
    if (train.faction === TRAIN_FACTIONS.NEUTRAL) return;
    const fromPlayer = train.faction === TRAIN_FACTIONS.ALLY;

    for (const unit of train.units) {
      if (!unit.alive || !unit.turretAlive) continue;
      if (unit.fireCooldown > 0) unit.fireCooldown = Math.max(0, unit.fireCooldown - dt);

      // Select target
      let target = null;
      let bestDist = unit.cfg.range || 28;
      if (train.faction === TRAIN_FACTIONS.ENEMY) {
        if (engine.playerHp > 0) {
          const d = Math.hypot(engine.playerX - unit.x, engine.playerZ - unit.z);
          if (d <= bestDist) {
            target = { x: engine.playerX, z: engine.playerZ };
            bestDist = d;
          }
        }
      } else {
        for (const e of engine.enemies || []) {
          if (!e || e.hp <= 0) continue;
          const d = Math.hypot(e.x - unit.x, e.z - unit.z);
          if (d <= bestDist) {
            target = { x: e.x, z: e.z };
            bestDist = d;
          }
        }
      }

      if (!target) {
        if (unit.salvoRemaining > 0) unit.salvoTimer = Math.max(0, unit.salvoTimer - dt);
        continue;
      }
      if (typeof engine.hasLineOfSight === 'function' && !engine.hasLineOfSight(unit.x, unit.z, target.x, target.z, null, train)) {
        if (unit.salvoRemaining > 0) unit.salvoTimer = Math.max(0, unit.salvoTimer - dt);
        continue;
      }

      if (unit.salvoRemaining > 0) {
        unit.salvoTimer -= dt;
        if (unit.salvoTimer <= 0) {
          this._fireArmoredUnit(train, unit, target, fromPlayer, true);
          unit.salvoRemaining--;
          unit.salvoTimer = unit.cfg.salvoInterval || 0.32;
        }
      }

      const desiredYaw = Math.atan2(target.x - unit.x, target.z - unit.z);
      const turnRate = unit.cfg.turretTurnRate || 3.0;
      const diff = Math.atan2(Math.sin(desiredYaw - unit.turretYaw), Math.cos(desiredYaw - unit.turretYaw));
      const maxStep = turnRate * dt;
      unit.turretYaw += Math.abs(diff) <= maxStep ? diff : Math.sign(diff) * maxStep;

      if (Math.abs(diff) <= 0.25 && unit.fireCooldown <= 0) {
        if (unit.cfg.weaponKind === 'rocket_aps') {
          unit.fireCooldown = unit.cfg.fireCooldown + Math.random() * 0.8;
          unit.salvoRemaining = unit.cfg.salvoCount || 2;
          unit.salvoTimer = 0.02;
        } else {
          unit.fireCooldown = unit.cfg.fireCooldown + Math.random() * 0.4;
          this._fireArmoredUnit(train, unit, target, fromPlayer, false);
        }
      }
    }
  }

  _fireArmoredUnit(train, unit, target, fromPlayer, isRocket) {
    const engine = this.engine;
    const dirX = Math.sin(unit.turretYaw);
    const dirZ = Math.cos(unit.turretYaw);
    const spawnX = unit.x + dirX * 1.3;
    const spawnZ = unit.z + dirZ * 1.3;

    if (typeof engine.spawnProjectile === 'function') {
      engine.spawnProjectile(
        spawnX,
        spawnZ,
        dirX,
        dirZ,
        fromPlayer,
        unit.cfg.damage || 20,
        unit.cfg.penetration || 15,
        BULLET_POWER.HEAVY,
        isRocket ? (unit.cfg.rocketSpeed || 16) : (unit.cfg.bulletSpeed || 24),
        true,
        null,
        {
          isMissile: isRocket,
          isHoming: isRocket,
          trainFaction: train.faction,
          targetX: target.x,
          targetZ: target.z,
        }
      );
    }
    engine.fx?.muzzleFlash?.(spawnX, 1.1, spawnZ, dirX, dirZ, {
      scale: isRocket ? 1.2 : 1.0,
      tint: fromPlayer ? 0x38bdf8 : 0xf97316,
    });
    sound.playCannonShot?.(fromPlayer, isRocket ? 4 : 3, { x: spawnX, z: spawnZ });
  }

  _updateArmoredDamageFx(train, dt) {
    const engine = this.engine;
    if (!engine.spawnSparks) return;
    for (const unit of train.units) {
      const isWreck = !unit.alive;
      const isHeavyDamage = unit.alive && unit.hp <= unit.maxHp * 0.35;
      const isDamaged = unit.alive && unit.hp <= unit.maxHp * 0.6;
      if (!isWreck && !isDamaged) continue;

      unit._fxTimer = (unit._fxTimer || 0) - dt;
      if (unit._fxTimer > 0) continue;
      unit._fxTimer = isWreck ? 0.14 : isHeavyDamage ? 0.22 : 0.42;

      const jx = unit.x + (Math.random() - 0.5) * 0.8;
      const jz = unit.z + (Math.random() - 0.5) * 0.8;
      engine.spawnSparks(jx, 1.25, jz, 0x475569, 2);
      if (isWreck || isHeavyDamage) {
        engine.spawnSparks(jx, 1.05, jz, 0xff6b1a, isWreck ? 3 : 2);
      }
    }
  }

  /** Applies shell/missile/splash damage to a train unit and triggers modular or full wreck on 0 HP. */
  damageUnit(train, unit, amount, hitX = unit.x, hitZ = unit.z, penetration = 0, options = {}) {
    if (!unit.alive || train.destroyed || train.inTunnel) return;
    const fromPlayer = Boolean(options?.fromPlayer);
    const rawAmount = Number(amount);
    if (!Number.isFinite(rawAmount) || rawAmount <= 0) return;
    const effAmount = unit.cfg.isArmored
      ? Math.max(1, computeEffectiveDamage(rawAmount, penetration, unit.cfg.armor || 0))
      : rawAmount;
    unit.hp = Math.max(0, unit.hp - effAmount);
    const engine = this.engine;
    sound.playObjectHit?.({ x: hitX, z: hitZ });
    engine.fx?.armorHit?.(hitX, 0.85, hitZ, { scale: 1.0, colorHex: 0xf97316 });

    if (train.isArmored) {
      engine.spawnSparks?.(hitX, 1.0, hitZ, 0xff6b1a, 4);
      if (unit.hp > 0 && unit.hp <= unit.maxHp * 0.6) {
        engine.spawnSparks?.(unit.x, 1.25, unit.z, 0x475569, 2);
      }
    } else if (unit.isLocomotive) {
      engine.modelFactory?.updateLocomotiveDamage?.(unit.mesh, unit.hp, unit.maxHp);
    } else {
      engine.modelFactory?.updateRailCarDamage?.(unit.mesh, unit.hp, unit.maxHp);
    }

    if (unit.hp <= 0) {
      if (train.isArmored) {
        this._destroyArmoredUnit(train, unit, { fromPlayer });
      } else {
        this._destroyUnitAndHaltTrain(train, unit);
      }
    }
  }

  _destroyArmoredUnit(train, destroyedUnit, { fromPlayer = false } = {}) {
    const engine = this.engine;
    destroyedUnit.alive = false;
    destroyedUnit.turretAlive = false;
    destroyedUnit.salvoRemaining = 0;
    destroyedUnit.apsCharges = 0;

    engine.fx?.tankDestroyed?.(destroyedUnit.x, destroyedUnit.z, {
      boss: destroyedUnit.isLocomotive,
      tint: 0xff7a2a,
    });
    engine.fx?.explosion?.(destroyedUnit.x, 1.0, destroyedUnit.z, {
      scale: destroyedUnit.isLocomotive ? 2.4 : 1.8,
    });
    engine.spawnSparks?.(destroyedUnit.x, 1.1, destroyedUnit.z, 0xff5500, 20);
    sound.playExplosion?.(destroyedUnit.isLocomotive ? 2.0 : 1.6, { x: destroyedUnit.x, z: destroyedUnit.z });
    engine.screenShake = Math.max(engine.screenShake || 0, destroyedUnit.isLocomotive ? 0.75 : 0.45);

    if (fromPlayer && train.faction === TRAIN_FACTIONS.ENEMY) {
      const bounty = Number(destroyedUnit.cfg?.creditReward) || 0;
      if (!engine.customBattle && bounty > 0) {
        if (engine.addBattleCredits) {
          engine.addBattleCredits(bounty);
        } else if (engine.playerSave) {
          engine.playerSave.credits = (engine.playerSave.credits || 0) + bounty;
          engine.creditsEarnedThisMission = (engine.creditsEarnedThisMission || 0) + bounty;
          engine.syncCampaignCredits?.();
        }
        const unitName = t(destroyedUnit.cfg?.name || 'Armored Train Unit');
        engine.setStatusBanner?.(t('+ ${bounty} CREDITS ({unitName})', { bounty, unitName }), 2.0);
      }
      engine.medalTracker?.recordArmoredTrainUnitDestroyed?.();
    }

    if (engine.modelFactory?.createArmoredTrainWreckBlock && engine.mapGroup) {
      const wreckMesh = engine.modelFactory.createArmoredTrainWreckBlock(destroyedUnit.kind);
      if (wreckMesh) {
        if (destroyedUnit.mesh) engine.mapGroup.remove(destroyedUnit.mesh);
        wreckMesh.userData.batchTile = false;
        wreckMesh.position.set(destroyedUnit.x, destroyedUnit.yOffset, destroyedUnit.z);
        wreckMesh.rotation.y = destroyedUnit.yaw;
        engine.mapGroup.add(wreckMesh);
        destroyedUnit.mesh = wreckMesh;
      }
    } else if (destroyedUnit.mesh && engine.modelFactory?.tacticalModels?.recolor) {
      engine.modelFactory.tacticalModels.recolor(destroyedUnit.mesh, { paintHex: 0x1e293b, glowHex: 0x000000 });
      if (destroyedUnit.mesh.userData?.turret) {
        engine.modelFactory.tacticalModels.recolor(destroyedUnit.mesh.userData.turret, { paintHex: 0x1e293b, glowHex: 0x000000 });
      }
    }

    if (destroyedUnit.isLocomotive) {
      train.locomotiveAlive = false;
      train.motion = 0;
      if (engine.scenarioOwnsOutcome) {
        engine.scenarioRuntime.emit('train:destroyed', { id: train.id, faction: train.faction, defeatOnLoss: train.defeatOnLoss });
      } else if (train.defeatOnLoss) {
        const defeatRes = checkMapDefeat(engine.activeMapRules, {
          playerHp: engine.playerHp,
          baseAlive: engine.baseAlive,
          alliedTrainLost: true,
        });
        if (defeatRes.isDefeat) {
          engine.status = GameStatus.GAME_OVER;
          engine.defeatCinematicsTimer = 2.6;
          engine.wasDefeated = true;
          sound.stopEngineLoop?.();
          engine.setStatusBanner?.(defeatRes.banner, 4.0);
          return;
        }
      }
    }

    if (train.units.every((u) => !u.alive)) {
      train.destroyed = true;
      if (train.requiredForVictory && typeof engine.triggerMissionVictory === 'function') {
        const victoryRes = checkMapVictory(engine.activeMapRules, {
          enemyBaseDestroyed: !engine.enemyBaseAlive,
          enemiesRemainingToSpawn: engine.enemiesRemainingToSpawn,
          activeEnemiesCount: engine.enemies?.length ?? 0,
          bossDefeated: !engine.activeMapRules?.spawnSectorBossOnClear || (engine.bossSpawned && !engine.enemies?.some((u) => u.isBoss)),
          requiredTrainsRemaining: this.countRequiredActiveTrains(),
        });
        if (victoryRes.isVictory) {
          engine.triggerMissionVictory(victoryRes.banner, { x: destroyedUnit.x, z: destroyedUnit.z });
        }
      }
    }
  }

  _destroyUnitAndHaltTrain(train, destroyedUnit) {
    const engine = this.engine;
    destroyedUnit.alive = false;
    train.destroyed = true;
    this._dispatchNext(train);

    engine.fx?.explosion?.(destroyedUnit.x, 0.9, destroyedUnit.z, { scale: 1.8 });
    sound.playExplosion?.(1.6, { x: destroyedUnit.x, z: destroyedUnit.z });
    engine.screenShake = Math.max(engine.screenShake || 0, 0.45);

    // The destroyed unit burns out in place into a permanent, indestructible hulk
    let wreckMesh = null;
    if (destroyedUnit.mesh && engine.mapGroup) {
      const kind = destroyedUnit.mesh.userData?.railStockKind ?? (destroyedUnit.isLocomotive ? 'locomotive' : 'closed');
      wreckMesh = engine.modelFactory?.createRailStockWreckBlock?.(kind) || null;
      if (wreckMesh) {
        wreckMesh.userData.batchTile = false;
        wreckMesh.position.copy(destroyedUnit.mesh.position);
        wreckMesh.rotation.copy(destroyedUnit.mesh.rotation);
        wreckMesh.scale.copy(destroyedUnit.mesh.scale);
        engine.mapGroup.add(wreckMesh);
      }
      engine.mapGroup.remove(destroyedUnit.mesh);
      destroyedUnit.mesh = wreckMesh;
    }

    // Replace wrecked unit & all stopped surviving units with permanent grid obstacles blocking this branch
    for (const unit of train.units) {
      const fwdX = -Math.sin(unit.yaw);
      const fwdZ = -Math.cos(unit.yaw);
      const offsets = [-0.95, 0.95];
      const occupiedCells = [];
      for (const off of offsets) {
        const gc = worldToGridCell(unit.x + fwdX * off, unit.z + fwdZ * off);
        if (!gc) continue;
        if (!occupiedCells.some((c) => c.row === gc.row && c.col === gc.col)) {
          occupiedCells.push(gc);
        }
      }

      if (unit === destroyedUnit && wreckMesh) {
        const wreckCells = [];
        for (const gc of occupiedCells) {
          const cell = engine.grid[gc.row]?.[gc.col];
          if (!cell) continue;
          if (cell.mesh && cell.mesh !== wreckMesh && engine.mapGroup) engine.mapGroup.remove(cell.mesh);
          setCellObject(cell, unit.isLocomotive ? TileType.LOCOMOTIVE : TileType.RAIL_CAR);
          cell.railWreck = true;
          cell.hp = 1;
          cell.maxHp = 1;
          cell.mesh = wreckMesh;
          wreckCells.push(cell);
        }
        if (wreckCells.length === 2) {
          wreckCells[0].pairPartner = wreckCells[1];
          wreckCells[1].pairPartner = wreckCells[0];
        }
      } else if (unit === destroyedUnit) {
        for (const gc of occupiedCells) {
          const cell = engine.grid[gc.row]?.[gc.col];
          if (!cell) continue;
          if (cell.mesh && engine.mapGroup) {
            engine.mapGroup.remove(cell.mesh);
            cell.mesh = null;
          }
          setCellObject(cell, TileType.RUBBLE);
          cell.hp = 1;
          cell.maxHp = 1;
          if (engine.modelFactory?.createRubbleBlock && engine.mapGroup) {
            const cw = cellCenterWorld(gc.row, gc.col);
            const rubble = engine.modelFactory.createRubbleBlock('house2');
            rubble.position.set(cw.x, cell.railBridge ? 0.20 : 0, cw.z);
            engine.mapGroup.add(rubble);
            cell.mesh = rubble;
            engine.tileBatcher?.markDirty?.(rubble);
          }
        }
      } else {
        // Keep surviving stopped car mesh in place and mark its cells as blocking obstacles
        const unitCells = [];
        for (const gc of occupiedCells) {
          const cell = engine.grid[gc.row]?.[gc.col];
          if (!cell) continue;
          setCellObject(cell, unit.isLocomotive ? TileType.LOCOMOTIVE : TileType.RAIL_CAR);
          cell.hp = unit.hp;
          cell.maxHp = unit.maxHp;
          cell.mesh = unit.mesh;
          unitCells.push(cell);
        }
        if (unitCells.length === 2) {
          unitCells[0].pairPartner = unitCells[1];
          unitCells[1].pairPartner = unitCells[0];
        }
      }
    }
  }

  /** Returns true if the segment `(x0,z0)->(x1,z1)` intersects any live moving train unit (or wrecked armored car). */
  blocksLineOfSight(x0, z0, x1, z1, ignoreTrain = null) {
    if (!this.trains.some((t) => !t.offscreen && (!t.destroyed || t.isArmored))) return false;
    const dx = x1 - x0;
    const dz = z1 - z0;
    const len = Math.hypot(dx, dz);
    if (len < 0.05) return false;
    const steps = Math.ceil(len / 0.8);
    for (let i = 1; i < steps; i++) {
      const t = i / steps;
      const px = x0 + dx * t;
      const pz = z0 + dz * t;
      if (this.findUnitAtPoint(px, pz, { includeArmoredWrecks: true, ignoreTrain })) return true;
    }
    return false;
  }
}
