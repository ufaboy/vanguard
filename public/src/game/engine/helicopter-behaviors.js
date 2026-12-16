import * as THREE from 'three';
import { t } from '../../i18n/index.js';
import { JAMMER_ECM, isPointWithinJammerRadius } from '../../sim/jammer.js';
import { GRID_SIZE, TILE_SIZE } from '../levels.js';
import { disposeOwned } from '../render/dispose.js';
import { sound } from '../sound.js';
import { HelicopterUnit } from './helicopter-unit.js';

const HELI_SHADOW_Y = 0.06;
const HELI_TELEGRAPH_Y = 0.08;
const HELI_CRASH_DESCENT_SPEED = 6.5;

function wrapAngle(a) {
  return Math.atan2(Math.sin(a), Math.cos(a));
}

/**
 * Shared chin-gun burst executor used for both normal combat and final RTB shots.
 * Returns `true` when an active burst just finished its final round.
 */
function stepAutocannon(unit, state, target, dt, fireRoundFn) {
  const cfg = unit.cfg;
  if (!target || (!unit.hasAutocannonAmmo(state) && (state.autocannonBurstRemaining || 0) <= 0)) {
    state.autocannonBurstRemaining = 0;
    return state.rtbEngaged ? true : false;
  }
  if ((state.autocannonBurstRemaining || 0) > 0) {
    state.autocannonBurstTimer -= dt;
    if (state.autocannonBurstTimer <= 0) {
      state.autocannonBurstTimer = cfg.autocannonIntervalSec;
      state.autocannonBurstRemaining -= 1;
      if (unit.consumeAutocannonRound(state)) {
        fireRoundFn(target);
      }
      if (state.autocannonBurstRemaining <= 0) {
        return true;
      }
    }
    return false;
  }
  state.autocannonCooldown = Math.max(0, (state.autocannonCooldown ?? 0) - dt);
  if (state.autocannonCooldown <= 0 && unit.hasAutocannonAmmo(state)) {
    state.autocannonCooldown = cfg.autocannonBurstCooldownSec;
    state.autocannonBurstRemaining = Math.min(cfg.autocannonBursts, state.autocannonAmmoRemaining);
    state.autocannonBurstTimer = 0;
  }
  return false;
}

/**
 * Shared staggered rocket salvo executor used for both normal combat and final RTB shots.
 * Returns `true` when an active salvo just finished its final rocket.
 */
function stepRocketSalvo(unit, state, dt, { pickSalvoTarget, fireRocketFn, salvoPattern }) {
  const cfg = unit.cfg;
  if ((state.rocketPending || 0) > 0) {
    state.rocketStaggerTimer -= dt;
    if (state.rocketStaggerTimer <= 0) {
      state.rocketStaggerTimer = 0.1;
      const totalCount = state.rocketSalvoTotal ?? (cfg.rocketSalvoCount ?? 4);
      const salvoIndex = totalCount - state.rocketPending;
      state.rocketPending -= 1;
      fireRocketFn(state.rocketTarget, salvoIndex, totalCount, salvoPattern);
      if (state.rocketPending <= 0) {
        return true;
      }
    }
    return false;
  }
  if (!unit.hasRocketAmmo(state)) {
    return state.rtbEngaged ? true : false;
  }
  state.rocketCooldown = Math.max(0, (state.rocketCooldown ?? 0) - dt);
  if (state.rocketCooldown <= 0) {
    const aimPoint = pickSalvoTarget();
    if (aimPoint && unit.consumeRocketSalvo(state)) {
      const salvoCount = cfg.rocketSalvoCount ?? 4;
      state.rocketCooldown = cfg.rocketSalvoCooldownSec;
      state.rocketSalvoTotal = salvoCount;
      state.rocketPending = salvoCount;
      state.rocketStaggerTimer = 0;
      state.rocketTarget = aimPoint;
      sound.playRocketSalvo?.({ x: state.x, z: state.z });
    }
  }
  return false;
}

/** Arms a single immediate RTB shot (1 salvo + 1 burst) at `rtbTarget` before departing. */
function armRtbTarget(unit, state, rtbTarget) {
  state.rtbEngaged = true;
  state.rtbTarget = rtbTarget;
  state.rtbRocketDone = !unit.hasRocketAmmo(state);
  state.rtbCannonDone = !unit.hasAutocannonAmmo(state);
  state.autocannonCooldown = 0;
  state.autocannonBurstRemaining = 0;
  state.rocketCooldown = 0;
  state.rocketPending = 0;
}

/**
 * Pluggable behavior for the player's Allied Attack Helicopter (`STRIKE_HELI`).
 * Escorts the player tank, engages visible enemies only while in `patrol`,
 * consumes autocannon & rocket salvo ammo, and fires one final RTB shot at a
 * random building if the timer expires with ammo remaining.
 */
export const AlliedHelicopterBehavior = {
  /** Tunable rocket salvo policy for allied gunships. */
  rocketPolicy: {
    leadFactor: 0.7, // Velocity lead factor when aiming rocket salvos at moving enemies
    salvoPattern: 'center_ring', // 'center_ring' (1st rocket near center + ring) or 'random'
    clusterRadiusCells: 2.5, // Radius to count nearby enemies for AoE cluster scoring
    minTargetHp: 20, // Hold rockets on lone targets at or below this HP while autocannon has ammo
    priorityBonus: 100, // Score bonus for the player's [T] priority target
    clusterBonus: 45, // Score bonus per additional enemy inside clusterRadiusCells
    armoredBonus: 25, // Score bonus for heavy/armored targets (maxHP >= 60 or armor >= 20)
    dumpAmmoOnTimeout: true, // Fire 1 final salvo + 1 burst at a random building if timer expires with ammo left
  },

  /** Determines the current combat target (or locked RTB building target). */
  selectTarget(unit, ctx, m) {
    if (m.phase === 'depart') return null;
    if (m.rtbEngaged) return m.rtbTarget;
    return ctx.controller.pickAlliedHeliTarget(m.targetX, m.targetZ, m.radius);
  },

  /**
   * @param {HelicopterUnit} unit
   * @param {{ engine: object, controller: object }} ctx
   * @param {object} m Mission state
   * @param {number} dt
   * @returns {boolean} True when the mission has finished and should be removed.
   */
  update(unit, ctx, m, dt) {
    const { engine, controller } = ctx;
    const cfg = unit.cfg;
    if ((m.apsRearmTimer || 0) > 0) m.apsRearmTimer = Math.max(0, m.apsRearmTimer - dt);

    if (m.phase === 'crashing') {
      return this.stepCrash(engine, m, cfg, dt);
    }

    if ((m.phase === 'approach' || m.phase === 'patrol') && !m.rtbEngaged) {
      if (Number.isFinite(engine.playerX) && Number.isFinite(engine.playerZ)) {
        m.targetX = engine.playerX;
        m.targetZ = engine.playerZ;
        m.zoneMesh?.position?.set(m.targetX, 0.08, m.targetZ);
      }
    }

    const ecmRadius = JAMMER_ECM.SYSTEM_RADIUS_CELLS * 2 * TILE_SIZE;
    m.ecmJammed = isPointWithinJammerRadius(m.x, m.z, engine.enemies, ecmRadius)
      || isPointWithinJammerRadius(m.targetX, m.targetZ, engine.enemies, ecmRadius);

    const target = this.selectTarget(unit, ctx, m);
    m.currentTarget = target;

    let goalX = m.targetX;
    let goalZ = m.targetZ;
    let goalY = cfg.hoverAltitude;
    let maxSpeed = cfg.cruiseSpeed;
    let desiredYaw = m.yaw;

    if (m.phase === 'approach') {
      const distToZone = Math.hypot(m.targetX - m.x, m.targetZ - m.z);
      desiredYaw = Math.atan2(m.targetX - m.x, m.targetZ - m.z);
      goalY = THREE.MathUtils.lerp(cfg.hoverAltitude, cfg.approachAltitude, THREE.MathUtils.clamp(distToZone / 18, 0, 1));
      if (distToZone <= m.radius) {
        m.phase = 'patrol';
      }
    } else if (m.phase === 'patrol') {
      m.elapsed += dt;
      if (unit.isAmmoExhausted(m)) {
        this.beginDepart(engine, controller, m);
      } else if (!m.rtbEngaged && m.elapsed >= m.duration) {
        const rtbTarget = this.rocketPolicy.dumpAmmoOnTimeout
          ? HelicopterUnit.pickRandomBuildingTarget(engine, m.targetX, m.targetZ, m.radius, {
              minPlayerDist: 1.5 * TILE_SIZE,
              includeEnemyStructures: true,
            })
          : null;
        if (rtbTarget) {
          armRtbTarget(unit, m, rtbTarget);
        } else {
          this.beginDepart(engine, controller, m);
        }
      }

      if (m.phase === 'patrol') {
        if (m.rtbEngaged && target) {
          goalX = m.x;
          goalZ = m.z;
          desiredYaw = Math.atan2(target.x - m.x, target.z - m.z);
        } else if (target) {
          const dx = m.x - target.x;
          const dz = m.z - target.z;
          const dist = Math.hypot(dx, dz) || 1;
          const standoff = Math.min(m.radius * 0.72, 6.5);
          goalX = THREE.MathUtils.lerp(m.targetX, target.x + (dx / dist) * standoff, 0.65);
          goalZ = THREE.MathUtils.lerp(m.targetZ, target.z + (dz / dist) * standoff, 0.65);
          desiredYaw = Math.atan2(target.x - m.x, target.z - m.z);
        } else {
          const orbitR = Math.max(2.5, m.radius * 0.62);
          m.patrolAngle = (m.patrolAngle || 0) + dt * 0.65;
          goalX = m.targetX + Math.cos(m.patrolAngle) * orbitR;
          goalZ = m.targetZ + Math.sin(m.patrolAngle) * orbitR;
          const moveDx = goalX - m.x;
          const moveDz = goalZ - m.z;
          if (Math.hypot(moveDx, moveDz) > 0.3) {
            desiredYaw = Math.atan2(moveDx, moveDz);
          }
        }
      }
    } else {
      m.departElapsed = (m.departElapsed || 0) + dt;
      goalX = m.departTargetX ?? m.x;
      goalZ = m.departTargetZ ?? (m.z + 40);
      goalY = cfg.approachAltitude + 3.5;
      maxSpeed = cfg.departSpeed;
      desiredYaw = Math.atan2(goalX - m.x, goalZ - m.z);
    }

    unit.steer(m, goalX, goalZ, maxSpeed, dt, m.phase !== 'depart');
    const clearH = Math.max(
      engine.getLandmarkHeightAt?.(m.x, m.z, 2.2) || 0,
      engine.getLandmarkHeightAt?.(m.x + m.vx * 0.9, m.z + m.vz * 0.9, 2.0) || 0
    );
    unit.easeAltitude(engine, m, goalY, clearH > 0 ? 3.8 : 2.2, dt);

    const hitLmH = engine.getLandmarkHeightAt?.(m.x, m.z, 0.3) || 0;
    if (hitLmH > 0 && m.y <= hitLmH) {
      const blastR = (cfg.crashBlastCells ?? 2.0) * TILE_SIZE;
      engine.fx?.explosion?.(m.x, Math.max(0.4, m.y), m.z, { scale: 1.6 });
      engine.fx?.shockwave?.(m.x, 0.1, m.z, 0.4, blastR, 0xf97316, 0.48);
      sound.playExplosion?.(1.3, { x: m.x, z: m.z });
      engine.detonateExplosionAt?.(
        m.x,
        m.z,
        blastR,
        cfg.crashBlastDamage ?? 20,
        true,
        null,
        false,
        30,
        'ALLIED_HELI_CRASH',
        m.airStrikeId || null
      );
      engine.setStatusBanner?.(t('ALLIED GUNSHIP SHOT DOWN!'), 2.8);
      engine.emitHudUpdate?.();
      return true;
    }

    unit.turnTo(m, desiredYaw, dt);
    unit.updateAttitude(m, dt);

    if (m.mesh) {
      m.mesh.position.set(m.x, m.y, m.z);
      m.mesh.rotation.order = 'YXZ';
      m.mesh.rotation.y = m.yaw;
      m.mesh.rotation.x = m.pitch;
      m.mesh.rotation.z = m.roll;
      HelicopterUnit.spinRotors(m.mesh, dt);
    }

    if (m.phase === 'depart') {
      const exitLimit = (GRID_SIZE * TILE_SIZE) / 2 + 22;
      return Math.abs(m.x) > exitLimit || Math.abs(m.z) > exitLimit || m.departElapsed > 10;
    }

    // Unified weapon action: runs identically during patrol combat and final RTB shot.
    if (target && m.phase === 'patrol') {
      const cannonDone = stepAutocannon(unit, m, target, dt, (t) => controller.fireAlliedHeliAutocannon(m, t));
      if (m.rtbEngaged && cannonDone) m.rtbCannonDone = true;

      if (!target.isEnemyHeli) {
        const rocketDone = stepRocketSalvo(unit, m, dt, {
          salvoPattern: this.rocketPolicy.salvoPattern,
          pickSalvoTarget: () => {
            if (m.rtbEngaged) return m.rtbTarget;
            const rocketTarget = controller.pickAlliedHeliRocketTarget(
              m.targetX,
              m.targetZ,
              m.radius,
              this.rocketPolicy,
              unit.hasAutocannonAmmo(m)
            );
            if (!rocketTarget) return null;
            const halfArena = (GRID_SIZE * TILE_SIZE) / 2 - 1.5;
            const entity = rocketTarget.entity;
            return HelicopterUnit.predictTargetPoint(
              m.x,
              m.z,
              rocketTarget.x,
              rocketTarget.z,
              entity?.vx ?? 0,
              entity?.vz ?? 0,
              cfg.rocketSpeed,
              this.rocketPolicy.leadFactor,
              halfArena
            );
          },
          fireRocketFn: (rTarget, salvoIndex, salvoCount, salvoPattern) => {
            controller.fireAlliedHeliRocket(m, rTarget, { salvoIndex, salvoCount, salvoPattern });
          },
        });
        if (m.rtbEngaged && rocketDone) m.rtbRocketDone = true;
      } else if (m.rtbEngaged) {
        m.rtbRocketDone = true;
      }

      if (m.rtbEngaged && m.rtbCannonDone && m.rtbRocketDone) {
        this.beginDepart(engine, controller, m);
      }
    }

    return false;
  },

  stepCrash(engine, m, cfg, dt) {
    m.crashTimer = (m.crashTimer || 0) + dt;
    m.y = Math.max(0, m.y - HELI_CRASH_DESCENT_SPEED * dt);
    m.x += m.vx * 0.5 * dt;
    m.z += m.vz * 0.5 * dt;
    m.yaw = wrapAngle(m.yaw + dt * 5.2);
    m.crashPitch = Math.min(0.45, (m.crashPitch || 0) + dt * 0.5);
    m.smokeTimer = (m.smokeTimer || 0) - dt;
    if (m.smokeTimer <= 0) {
      m.smokeTimer = 0.06;
      engine.fx?.damageSmoke?.(m.x, m.y, m.z);
      engine.fx?.flameJet?.(m.x, m.y, m.z, 0, 0, 0.7);
    }
    if (m.mesh) {
      m.mesh.position.set(m.x, m.y, m.z);
      m.mesh.rotation.order = 'YXZ';
      m.mesh.rotation.y = m.yaw;
      m.mesh.rotation.x = m.crashPitch;
      m.mesh.rotation.z = 0.35;
      HelicopterUnit.spinRotors(m.mesh, dt * 0.4);
    }
    const crashLmH = engine.getLandmarkHeightAt?.(m.x, m.z, 0.3) || 0;
    if (m.y <= 0.35 || m.crashTimer >= 3.0 || (crashLmH > 0 && m.y <= crashLmH)) {
      const blastR = (cfg.crashBlastCells ?? 2.0) * TILE_SIZE;
      engine.fx?.explosion?.(m.x, Math.max(0.4, m.y), m.z, { scale: 1.6 });
      engine.fx?.shockwave?.(m.x, 0.1, m.z, 0.4, blastR, 0xf97316, 0.48);
      sound.playExplosion?.(1.3, { x: m.x, z: m.z });
      engine.detonateExplosionAt?.(
        m.x,
        m.z,
        blastR,
        cfg.crashBlastDamage ?? 20,
        true,
        null,
        false,
        30,
        'ALLIED_HELI_CRASH',
        m.airStrikeId || null
      );
      if (m.y <= 1.2) engine.helicopterController?.spawnWreck?.(m.x, m.z, m.yaw);
      return true;
    }
    return false;
  },

  beginDepart(engine, controller, m) {
    m.phase = 'depart';
    m.departElapsed = 0;
    const launch = controller.getAlliedSideLaunchPos(m.x);
    m.departTargetX = launch.x;
    m.departTargetZ = launch.z + (launch.z >= 0 ? 18 : -18);
    if (m.zoneMesh) {
      engine.fxGroup?.remove?.(m.zoneMesh);
      disposeOwned(m.zoneMesh);
      m.zoneMesh = null;
    }
  },
};

/**
 * Pluggable behavior for Enemy Attack Helicopter raids (`ATTACK_HELICOPTER`).
 * Flies standoff raids from the arena perimeter, telegraphs rocket salvos,
 * fires chin-gun bursts while in range, consumes Tier 2 ammo, and fires one final RTB shot
 * at a random building if the raid timer expires with ammo remaining.
 */
export const EnemyHelicopterBehavior = {
  /** Tunable rocket salvo policy for enemy attack helicopters (adjust to make raids more/less lethal). */
  rocketPolicy: {
    leadFactor: null, // Overrides cfg.rocketLeadFactor when set (e.g. 0 for no lead, 0.85 for aggressive)
    salvoPattern: 'center_ring', // 'center_ring' (1st rocket near center + ring) or 'random'
    dumpAmmoOnTimeout: true, // Fire 1 final salvo + 1 burst at a random building if raid timer expires with ammo left
  },

  /** Selects the player position for normal raids, or the locked RTB building target on timeout. */
  selectTarget(engine, heli) {
    if (heli.rtbEngaged) return heli.rtbTarget;
    return { x: engine.playerX ?? 0, z: engine.playerZ ?? 0 };
  },

  /**
   * @param {HelicopterUnit} unit
   * @param {{ engine: object, controller: object }} ctx
   * @param {object} heli Enemy helicopter state
   * @param {number} dt
   * @param {number} elapsed
   * @returns {boolean} True when the raid has ended and the helicopter should be removed.
   */
  update(unit, ctx, heli, dt, elapsed) {
    const { engine, controller } = ctx;
    const cfg = unit.cfg;
    const halfArena = (GRID_SIZE * TILE_SIZE) / 2;

    heli.raidElapsed += dt;
    if (heli.apsRearmTimer > 0) heli.apsRearmTimer = Math.max(0, heli.apsRearmTimer - dt);

    HelicopterUnit.spinRotors(heli.mesh, dt);
    HelicopterUnit.spinRotors(heli.shadowMesh, dt);
    if (heli.soundHandle) {
      sound.updateAircraftLoop?.(heli.soundHandle, { x: heli.x, z: heli.z });
    }

    if (heli.hullHitsRemaining < heli.hullHitsMax || heli.phase === 'crashing') {
      controller.emitDamageFx(heli, dt);
    }

    // Unified chin-gun action: fires at player in range during raids, or at rtbTarget during final RTB shot.
    if (heli.phase !== 'crashing' && heli.phase !== 'depart') {
      const gunTarget = this.selectTarget(engine, heli);
      const distToGunTarget = Math.hypot(gunTarget.x - heli.x, gunTarget.z - heli.z);
      const inGunRange = heli.rtbEngaged || distToGunTarget <= cfg.autocannonRangeCells * TILE_SIZE;
      if (inGunRange) {
        const gunDone = stepAutocannon(unit, heli, gunTarget, dt, (tgt) => {
          if (heli.rtbEngaged) {
            controller.fireAutocannonRoundAt(heli, tgt.x, tgt.z);
          } else {
            controller.fireAutocannonRound(heli);
          }
        });
        if (heli.rtbEngaged && gunDone) heli.rtbCannonDone = true;
      }
    }

    const bob = (freq, amp) => cfg.hoverAltitude + Math.sin(elapsed * freq) * amp;

    if (heli.phase === 'approach') {
      const dist = unit.steer(heli, heli.targetX, heli.targetZ, cfg.cruiseSpeed, dt);
      unit.easeAltitude(engine, heli, bob(3.2, 0.16), 1.2, dt);
      unit.turnTo(heli, controller.courseOrAimYaw(heli), dt);
      if (dist <= 1.2 && Math.hypot(heli.vx, heli.vz) < 1.2) {
        if (unit.hasRocketAmmo(heli)) {
          controller.beginTelegraph(heli);
        } else {
          heli.phase = 'reposition';
          heli.phaseTimer = 0;
        }
      }
    } else if (heli.phase === 'reposition') {
      heli.phaseTimer += dt;
      const speed = heli.enraged ? cfg.enragedSpeed : cfg.cruiseSpeed;
      const dist = unit.steer(heli, heli.targetX, heli.targetZ, speed, dt);
      unit.easeAltitude(engine, heli, bob(3.2, 0.16), 1.5, dt);
      unit.turnTo(heli, controller.courseOrAimYaw(heli), dt);
      const settled = dist <= 1.0 && Math.hypot(heli.vx, heli.vz) < 1.2;
      if (unit.isAmmoExhausted(heli)) {
        this.beginDepart(engine, heli, halfArena);
      } else if (!heli.rtbEngaged && heli.raidElapsed >= cfg.maxRaidSec) {
        this.armRtbOrDepart(unit, engine, heli, halfArena);
      } else if (settled || heli.phaseTimer >= cfg.repositionSec + 1.5) {
        if (unit.hasRocketAmmo(heli)) {
          controller.beginTelegraph(heli);
        } else {
          heli.phaseTimer = 0;
          const nextPos = controller.pickStandoffPoint();
          heli.targetX = nextPos.x;
          heli.targetZ = nextPos.z;
        }
      }
    } else if (heli.phase === 'hover_telegraph') {
      unit.hold(heli, dt);
      unit.easeAltitude(engine, heli, bob(4.0, 0.14), 2.0, dt);
      const aimAngle = Math.atan2((engine.playerX ?? 0) - heli.x, (engine.playerZ ?? 0) - heli.z);
      unit.turnTo(heli, aimAngle, dt);
      heli.phaseTimer -= dt;

      const lockThreshold = Math.max(0, cfg.telegraphSec - (cfg.telegraphTrackSec ?? 0));
      if (heli.phaseTimer > lockThreshold) {
        const leadFactor = this.rocketPolicy.leadFactor ?? cfg.rocketLeadFactor ?? 0.65;
        const aim = controller.predictPlayerPoint(heli, cfg.rocketSpeed, leadFactor);
        const k = Math.min(1, dt * 8);
        heli.telegraphX += (aim.x - heli.telegraphX) * k;
        heli.telegraphZ += (aim.z - heli.telegraphZ) * k;
        heli.telegraphMesh?.position.set(heli.telegraphX, HELI_TELEGRAPH_Y, heli.telegraphZ);
      } else if (!heli.telegraphLocked) {
        heli.telegraphLocked = true;
        if (heli.telegraphMesh?.userData) {
          heli.telegraphMesh.userData.fillMat.color.setHex(0xef4444);
          heli.telegraphMesh.userData.ringMat.color.setHex(0xf87171);
        }
      }

      if (heli.telegraphMesh?.userData) {
        const pulseFreq = heli.telegraphLocked ? 18 : 10;
        const pulse = 0.5 + 0.5 * Math.sin(elapsed * pulseFreq);
        heli.telegraphMesh.userData.fillMat.opacity = (heli.telegraphLocked ? 0.2 : 0.14) + pulse * 0.16;
        heli.telegraphMesh.userData.ringMat.opacity = (heli.telegraphLocked ? 0.6 : 0.45) + pulse * 0.35;
      }

      if (heli.phaseTimer <= 0) {
        controller.clearTelegraph(heli);
        if (unit.consumeRocketSalvo(heli)) {
          controller.fireRocketSalvo(heli, this.rocketPolicy.salvoPattern);
        }
        heli.phase = 'firing';
        heli.phaseTimer = cfg.postSalvoSec;
      }
    } else if (heli.phase === 'firing') {
      unit.hold(heli, dt);
      unit.easeAltitude(engine, heli, bob(4.0, 0.14), 2.0, dt);
      const tgt = this.selectTarget(engine, heli);
      const aimAngle = Math.atan2(tgt.x - heli.x, tgt.z - heli.z);
      unit.turnTo(heli, aimAngle, dt);
      if (heli.rtbEngaged) {
        if (!heli.rtbRocketDone) {
          heli.rtbRocketDone = true;
          if (unit.consumeRocketSalvo(heli)) {
            controller.fireRocketSalvoAt(heli, tgt.x, tgt.z, this.rocketPolicy.salvoPattern);
          }
        }
        if (heli.rtbRocketDone && heli.rtbCannonDone) {
          this.beginDepart(engine, heli, halfArena);
        }
      } else {
        heli.phaseTimer -= dt;
        if (heli.phaseTimer <= 0) {
          if (unit.isAmmoExhausted(heli)) {
            this.beginDepart(engine, heli, halfArena);
          } else if (heli.raidElapsed >= cfg.maxRaidSec) {
            this.armRtbOrDepart(unit, engine, heli, halfArena);
          } else {
            heli.phase = 'reposition';
            heli.phaseTimer = 0;
            const nextPos = controller.pickStandoffPoint();
            heli.targetX = nextPos.x;
            heli.targetZ = nextPos.z;
          }
        }
      }
    } else if (heli.phase === 'crashing') {
      heli.phaseTimer += dt;
      heli.yawRate = Math.min(5.5, heli.yawRate + 4.0 * dt);
      heli.yaw = wrapAngle(heli.yaw + heli.yawRate * dt);
      const drag = Math.exp(-0.8 * dt);
      heli.vx *= drag;
      heli.vz *= drag;
      heli.ax = 0;
      heli.az = 0;
      heli.x += heli.vx * dt;
      heli.z += heli.vz * dt;
      heli.y -= Math.min(HELI_CRASH_DESCENT_SPEED, 1.5 + heli.phaseTimer * 5.0) * dt;
      const hitLmH = engine.getLandmarkHeightAt?.(heli.x, heli.z, 0.3) || 0;
      if (heli.y <= 0.6 || (hitLmH > 0 && heli.y <= hitLmH)) {
        engine.fx?.explosion?.(heli.x, Math.max(0.7, heli.y), heli.z, { scale: 2.2 });
        sound.playExplosion?.(1.6, { x: heli.x, z: heli.z });
        engine.screenShake = Math.max(engine.screenShake || 0, 0.9);
        engine.detonateExplosionAt?.(
          heli.x,
          heli.z,
          cfg.crashBlastCells * TILE_SIZE,
          cfg.crashBlastDamage,
          false,
          null,
          false,
          30,
          'HELI_CRASH'
        );
        if (heli.y <= 1.2) controller.spawnWreck(heli.x, heli.z, heli.yaw);
        return true;
      }
    } else if (heli.phase === 'depart') {
      const dist = unit.steer(heli, heli.targetX, heli.targetZ, cfg.departSpeed, dt, false);
      if (dist <= 1.5 || Math.abs(heli.x) > halfArena + 14 || Math.abs(heli.z) > halfArena + 14) {
        return true;
      }
      unit.easeAltitude(engine, heli, cfg.approachAltitude + 5, 0.8, dt);
      unit.turnTo(heli, controller.courseOrAimYaw(heli), dt);
    }

    if (heli.phase !== 'crashing') {
      const hitLmH = engine.getLandmarkHeightAt?.(heli.x, heli.z, 0.3) || 0;
      if (hitLmH > 0 && heli.y <= hitLmH) {
        controller.clearTelegraph(heli);
        engine.fx?.explosion?.(heli.x, Math.max(0.7, heli.y), heli.z, { scale: 2.0 });
        sound.playExplosion?.(1.5, { x: heli.x, z: heli.z });
        return true;
      }
    }

    unit.updateAttitude(heli, dt);
    if (heli.mesh) {
      heli.mesh.position.set(heli.x, heli.y, heli.z);
      heli.mesh.rotation.order = 'YXZ';
      heli.mesh.rotation.set(heli.pitch, heli.yaw, heli.roll);
    }
    if (heli.shadowMesh?.userData.planar && heli.mesh) {
      controller.syncPlanarShadow(heli);
    } else if (heli.shadowMesh) {
      heli.shadowMesh.position.set(heli.x, HELI_SHADOW_Y, heli.z);
    }
    return false;
  },

  armRtbOrDepart(unit, engine, heli, halfArena) {
    const cfg = unit.cfg;
    const rtbTarget = this.rocketPolicy.dumpAmmoOnTimeout
      ? HelicopterUnit.pickRandomBuildingTarget(
          engine,
          engine.playerX ?? 0,
          engine.playerZ ?? 0,
          (cfg.preferredMaxCells ?? 10.5) * TILE_SIZE
        )
      : null;
    if (rtbTarget) {
      armRtbTarget(unit, heli, rtbTarget);
      heli.phase = 'firing';
    } else {
      this.beginDepart(engine, heli, halfArena);
    }
  },

  beginDepart(engine, heli, halfArena) {
    heli.phase = 'depart';
    const outAngle = Math.atan2(heli.x, heli.z);
    heli.targetX = Math.sin(outAngle) * (halfArena + 16);
    heli.targetZ = Math.cos(outAngle) * (halfArena + 16);
    engine.setStatusBanner?.(t('ENEMY GUNSHIP DEPARTING'), 2.0);
    engine.emitHudUpdate?.();
  },
};
