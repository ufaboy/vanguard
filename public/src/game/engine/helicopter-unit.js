import * as THREE from 'three';
import { GRID_SIZE, TILE_SIZE } from '../levels.js';
import { TileType } from '../types.js';

const DESTRUCTIBLE_BUILDING_TILES = new Set([
  TileType.BOXES,
  TileType.BARREL,
  TileType.BRICK,
  TileType.CONCRETE,
  TileType.HOUSE_1,
  TileType.HOUSE_2,
]);

function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/**
 * Shared runtime unit for both Enemy Attack Helicopters and Allied Gunships.
 * Merges a base config with explicit per-instance overrides and provides shared
 * inertial flight kinematics, rotor spinning, and APS flare interception.
 */
export class HelicopterUnit {
  /**
   * @param {object} baseConfig Entry from `AIRCRAFT_CONFIGS` (e.g. `ATTACK_HELICOPTER` or `ALLIED_HELICOPTER`).
   * @param {object} [overrides={}] Explicit stat overrides applied on initialization.
   * @param {object|null} [behavior=null] Pluggable behavior (`AlliedHelicopterBehavior` / `EnemyHelicopterBehavior`).
   */
  constructor(baseConfig, overrides = {}, behavior = null) {
    this.cfg = Object.freeze({ ...baseConfig, ...overrides });
    this.behavior = behavior;
  }

  /** Initializes remaining ammo counters on a helicopter state object from `this.cfg`. */
  initAmmoState(state) {
    state.autocannonAmmoRemaining = this.cfg.autocannonAmmo ?? 20;
    state.rocketSalvosRemaining = this.cfg.rocketSalvos ?? 2;
  }

  hasAutocannonAmmo(state) {
    return (state.autocannonAmmoRemaining ?? 0) > 0;
  }

  hasRocketAmmo(state) {
    return (state.rocketSalvosRemaining ?? 0) > 0;
  }

  isAmmoExhausted(state) {
    return !this.hasAutocannonAmmo(state) && !this.hasRocketAmmo(state);
  }

  consumeAutocannonRound(state) {
    if (!this.hasAutocannonAmmo(state)) return false;
    state.autocannonAmmoRemaining -= 1;
    return true;
  }

  consumeRocketSalvo(state) {
    if (!this.hasRocketAmmo(state)) return false;
    state.rocketSalvosRemaining -= 1;
    return true;
  }

  /** Runs one tick of the attached pluggable behavior. */
  update(ctx, state, dt, elapsed) {
    return this.behavior?.update?.(this, ctx, state, dt, elapsed) ?? false;
  }

  /** Computes the (dx, dz) impact offset for rocket `index` in a salvo of `count`. */
  static computeSalvoImpactOffset(index, count, spreadWorld, pattern = 'center_ring') {
    if (pattern === 'random') {
      const ang = Math.random() * Math.PI * 2;
      const rad = Math.random() * spreadWorld;
      return { dx: Math.cos(ang) * rad, dz: Math.sin(ang) * rad };
    }
    const ringCount = Math.max(1, count - 1);
    let angle;
    let rad;
    if (index === 0) {
      angle = Math.random() * Math.PI * 2;
      rad = Math.random() * spreadWorld * 0.25;
    } else {
      angle = ((index - 1) / ringCount) * Math.PI * 2 + (Math.random() - 0.5) * 0.45;
      rad = spreadWorld * (0.35 + Math.random() * 0.55);
    }
    return { dx: Math.cos(angle) * rad, dz: Math.sin(angle) * rad };
  }

  /** Predicts a moving target's position using its velocity and estimated projectile flight time. */
  static predictTargetPoint(shooterX, shooterZ, targetX, targetZ, vx, vz, projectileSpeed, leadFactor, halfArena) {
    const dist = Math.hypot(targetX - shooterX, targetZ - shooterZ);
    const flightTime = Math.min(1.0, dist / Math.max(1, projectileSpeed));
    const px = targetX + (vx || 0) * flightTime * leadFactor;
    const pz = targetZ + (vz || 0) * flightTime * leadFactor;
    return {
      x: THREE.MathUtils.clamp(px, -halfArena, halfArena),
      z: THREE.MathUtils.clamp(pz, -halfArena, halfArena),
    };
  }

  /**
   * Picks a random destructible building/cover tile (and optionally enemy turrets/factories)
   * inside `(zoneX, zoneZ, radius)` for a final ammo dump before departure.
   */
  static pickRandomBuildingTarget(
    engine,
    zoneX,
    zoneZ,
    radius,
    { minPlayerDist = 0, includeEnemyStructures = false } = {}
  ) {
    const candidates = [];
    const px = engine.playerX ?? 0;
    const pz = engine.playerZ ?? 0;

    if (engine.grid && engine.worldToGrid && engine.gridToWorld) {
      const minG = engine.worldToGrid(zoneX - radius, zoneZ - radius);
      const maxG = engine.worldToGrid(zoneX + radius, zoneZ + radius);
      const minRow = Math.max(0, minG.row - 1);
      const maxRow = Math.min(GRID_SIZE - 1, maxG.row + 1);
      const minCol = Math.max(0, minG.col - 1);
      const maxCol = Math.min(GRID_SIZE - 1, maxG.col + 1);
      for (let r = minRow; r <= maxRow; r++) {
        for (let c = minCol; c <= maxCol; c++) {
          const cell = engine.grid[r]?.[c];
          if (!cell || !DESTRUCTIBLE_BUILDING_TILES.has(cell.type)) continue;
          const pos = engine.gridToWorld(r, c);
          if (Math.hypot(pos.x - zoneX, pos.z - zoneZ) > radius) continue;
          if (minPlayerDist > 0 && Math.hypot(pos.x - px, pos.z - pz) < minPlayerDist) continue;
          candidates.push({ x: pos.x, y: 0.6, z: pos.z, isEnemyHeli: false });
        }
      }
    }

    if (includeEnemyStructures) {
      for (const turret of engine.defenseTurrets || []) {
        if (!turret?.alive) continue;
        if (Math.hypot(turret.x - zoneX, turret.z - zoneZ) <= radius) {
          candidates.push({ x: turret.x, y: 0.7, z: turret.z, isEnemyHeli: false });
        }
      }
      for (const st of engine.worldStructures || []) {
        if (!st?.production || st.state !== 'intact' || st.hp <= 0) continue;
        if (Math.hypot(st.x - zoneX, st.z - zoneZ) <= radius + TILE_SIZE * 2.0) {
          candidates.push({ x: st.x, y: 0.8, z: st.z, isEnemyHeli: false });
        }
      }
    }

    if (candidates.length === 0) return null;
    return candidates[Math.floor(Math.random() * candidates.length)];
  }

  /** Finds main and tail rotor nodes on a gunship mesh (or its planar shadow) for `spinRotors`. */
  static collectRotors(root) {
    const mainRotors = [];
    const tailRotors = [];
    root.traverse((node) => {
      const name = node.name || '';
      if (name === 'MainRotor' || name.startsWith('MainRotor_') || name.startsWith('Rotor_')) {
        mainRotors.push(node);
      } else if (name === 'TailRotor' || name.startsWith('TailRotor_')) {
        tailRotors.push(node);
      }
    });
    root.userData.mainRotors = mainRotors;
    root.userData.tailRotors = tailRotors;
  }

  /** Spins main and tail rotors on a gunship mesh or shadow clone. */
  static spinRotors(mesh, dt) {
    if (!mesh?.userData) return;
    const main = mesh.userData.mainRotors || [];
    const tail = mesh.userData.tailRotors || [];
    for (let i = 0; i < main.length; i++) {
      main[i].rotation.y += dt * 34;
    }
    for (let i = 0; i < tail.length; i++) {
      tail[i].rotation.x += dt * 42;
    }
  }

  /**
   * Inertial steering toward (tx, tz): accelerates at most `accel`, and with `arrive` brakes
   * with `decel` so the gunship comes to a hover on the point. Returns remaining distance.
   */
  steer(state, tx, tz, maxSpeed, dt, arrive = true) {
    const { cfg } = this;
    const dx = tx - state.x;
    const dz = tz - state.z;
    const dist = Math.hypot(dx, dz);
    let speed = maxSpeed;
    if (arrive) speed = Math.min(maxSpeed, Math.sqrt(2 * cfg.decel * Math.max(0, dist - 0.2)));
    const dvx = dist > 1e-3 ? (dx / dist) * speed - state.vx : -state.vx;
    const dvz = dist > 1e-3 ? (dz / dist) * speed - state.vz : -state.vz;
    const dv = Math.hypot(dvx, dvz);
    const maxDv = (dv > 0 && dvx * state.vx + dvz * state.vz < 0 ? cfg.decel : cfg.accel) * dt;
    const k = dv > maxDv ? maxDv / dv : 1;
    state.ax = (dvx * k) / Math.max(dt, 1e-4);
    state.az = (dvz * k) / Math.max(dt, 1e-4);
    state.vx += dvx * k;
    state.vz += dvz * k;
    state.x += state.vx * dt;
    state.z += state.vz * dt;
    return dist;
  }

  /** Bleeds off speed and holds position over the current spot. */
  hold(state, dt) {
    return this.steer(state, state.x, state.z, 0, dt);
  }

  /** Turns the nose toward `targetYaw` with a capped, gradually building yaw rate. */
  turnTo(state, targetYaw, dt) {
    const { cfg } = this;
    const diff = wrapAngle(targetYaw - state.yaw);
    const wanted = THREE.MathUtils.clamp(diff * cfg.turnGain, -cfg.turnRate, cfg.turnRate);
    const step = cfg.turnAccel * dt;
    state.yawRate += THREE.MathUtils.clamp(wanted - state.yawRate, -step, step);
    state.yaw = wrapAngle(state.yaw + state.yawRate * dt);
  }

  /** Smoothly adjusts altitude while clearing landmarks along the flight path. */
  easeAltitude(engine, state, targetY, rate, dt) {
    const clearH = Math.max(
      engine.getLandmarkHeightAt?.(state.x, state.z, 2.2) || 0,
      engine.getLandmarkHeightAt?.(state.x + state.vx * 0.9, state.z + state.vz * 0.9, 2.0) || 0
    );
    const finalY = clearH > 0 ? Math.max(targetY, clearH + 1.8) : targetY;
    const climbRate = finalY > state.y && clearH > 0 ? Math.max(rate, 3.8) : rate;
    state.y = THREE.MathUtils.lerp(state.y, finalY, Math.min(1, dt * climbRate));
  }

  /** Nose-down pitch with forward speed (flare when braking), bank into turns and side-slips. */
  updateAttitude(state, dt) {
    const { cfg } = this;
    const fx = Math.sin(state.yaw);
    const fz = Math.cos(state.yaw);
    const lx = fz;
    const lz = -fx;
    const fwdVel = state.vx * fx + state.vz * fz;
    const fwdAcc = (state.ax || 0) * fx + (state.az || 0) * fz;
    const latVel = state.vx * lx + state.vz * lz;
    let pitchT = (fwdVel / cfg.cruiseSpeed) * cfg.maxPitchRad + fwdAcc * 0.025;
    let rollT = -(latVel / cfg.cruiseSpeed) * cfg.maxBankRad - state.yawRate * 0.18;
    if (state.phase === 'crashing') {
      pitchT = 0.35;
      rollT = 0.25;
    }
    pitchT = THREE.MathUtils.clamp(pitchT, -cfg.maxPitchRad * 0.7, cfg.maxPitchRad * 1.2);
    rollT = THREE.MathUtils.clamp(rollT, -cfg.maxBankRad, cfg.maxBankRad);
    const k = Math.min(1, cfg.attitudeResponse * dt);
    state.pitch += (pitchT - state.pitch) * k;
    state.roll += (rollT - state.roll) * k;
  }

  /** Attempts to intercept an incoming missile with an APS flare charge. */
  tryApsIntercept(state, isMissile) {
    const charges = state.apsCharges ?? 0;
    const rearm = state.apsRearmTimer ?? 0;
    if (!isMissile || charges <= 0 || rearm > 0) return false;
    state.apsCharges = charges - 1;
    state.apsRearmTimer = this.cfg.apsRearmSec ?? 0.35;
    return true;
  }
}
