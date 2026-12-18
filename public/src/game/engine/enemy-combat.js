import { exposedStation, stationPivot } from './repair-station-hits.js';
import { getDifficultyConfig } from '../difficulty.js';
import * as THREE from 'three';
import { normalizeAngleSigned } from '../../sim/ai.js';
import { JAMMER_ECM } from '../../sim/jammer.js';
import {
  ACTION_KIND,
  GUNNER,
  actionLuck,
  armShot,
  indirectMissPoint,
  notifyBrainFired,
  onGunnerFired,
  rollLuck,
  shotArmedFor,
  stepGunner,
} from '../../sim/behavior/index.js';
import { abilityWorks, fireAbilityWeapon } from '../abilities/index.js';
import { emitFlamePuff } from '../abilities/flame-stream.js';
import {
  ARTILLERY,
  BULLET_POWER,
  COMPONENT_DURABILITY,
  DURABILITY,
  ENEMY_KILL_CREDITS,
  ENEMY_MISSILE,
  ENEMY_VISIBILITY,
  FLAME_STREAM,
  HYDRA,
  INFERNO,
  MAMMOTH,
  TANK_HIT_RADIUS,
  TITAN,
} from '../constants.js';
import { createMissileVisual } from '../effects/index.js';
import { GRID_SIZE, SECTORS, TILE_SIZE } from '../levels.js';
import { sound } from '../sound.js';
import { analyticsManager } from '../../app/analyticsManager.js';
import { SECTOR_BOSS_CONFIGS } from '../vehicles/tanks.js';
import { EnemyClass, TANK_CONFIGS, TileType } from '../types.js';
import { t } from '../../i18n/index.js';
import { canTankCrushContainer } from './wreck-controller.js';
import { applyEnemyDurabilityHit, enemyDurabilityModifiers, enemyHasWorkingModule } from './enemy-durability.js';

export const HEDGEHOG_CRUSH_SLOW_DURATION = 0.5;
export const HEDGEHOG_CRUSH_SLOW_MULT = 0.5;

/** Manages enemy gunnery, artillery/missile/boss secondary attacks, obstacle crushing, and enemy damage/kill handling. */
export class EnemyCombatController {
  constructor(engine) {
    this.engine = engine;
  }

  /**
   * A contact ability (e.g. the KAMIKAZE warhead) went off. The tank is spent: it leaves the
   * battlefield without a kill reward. Returns false when the ability chose not to trigger.
   */
  spendContactEnemy(e) {
    const { engine } = this;
    if (!abilityWorks(e, e.contactAbility) || !e.contactAbility.onContact(e, engine)) return false;
    engine.clearInfernoDashBeam(e);
    engine.sensorContacts.delete(e.id);
    if (engine.priorityTargetId === e.id) engine.priorityTargetId = null;
    engine.checkAndIgniteForestOnEnemyKill(e);
    engine.entityGroup.remove(e.rig.root);
    e._removed = true;
    const index = engine.enemies.indexOf(e);
    if (index >= 0) engine.enemies.splice(index, 1);
    return true;
  }

  /** Indirect-fire range check: between ARTILLERY.MIN_RANGE and `maxCells` from the tank. */
  inArtilleryRange(e, x, z, maxCells) {
    const d = Math.hypot(x - e.x, z - e.z);
    return d >= ARTILLERY.MIN_RANGE * TILE_SIZE && d <= maxCells * TILE_SIZE;
  }

  clampToArena(point) {
    const limit = (GRID_SIZE * TILE_SIZE) / 2 - 2;
    return {
      x: THREE.MathUtils.clamp(point.x, -limit, limit),
      z: THREE.MathUtils.clamp(point.z, -limit, limit),
    };
  }

  /** Prefer a visible, attackable station only when it is closer than the eligible HQ. */
  structureShot(e, allowHQ) {
    const { engine } = this;
    const indirect = e.enemyClass === EnemyClass.ARTILLERY;
    let best = null;
    let nearest = Infinity;
    if (allowHQ && engine.activeMapRules?.defeatOnBaseLoss && engine.baseAlive) {
      const base = engine.sectorLoader.getCommandBaseCenter();
      if (indirect ? this.inArtilleryRange(e, base.x, base.z, ARTILLERY.BASE_MAX_RANGE)
        : engine.enemyAi.canEngageCommandBase(e.x, e.z)) {
        best = { kind: 'base', key: 'base', target: base, radius: TILE_SIZE, react: false };
        nearest = Math.hypot(base.x - e.x, base.z - e.z);
      }
    }

    const hydra = e.enemyClass === EnemyClass.BOSS_HYDRA;
    const rocket = e.enemyClass === EnemyClass.MISSILES && (e.strikerMissileCooldown ?? 0) <= 0;
    const explosive = indirect || hydra || rocket || e.enemyClass === EnemyClass.BOSS_INFERNO;
    for (const station of engine.repairStations || []) {
      if (!exposedStation(station) || (!explosive && !(station.deploy > 0))) continue;
      const dist = Math.hypot(station.x - e.x, station.z - e.z);
      if (dist >= nearest || dist > (e.sightRadius ?? ENEMY_VISIBILITY.DEFAULT_SIGHT_RADIUS)) continue;
      if (indirect && !this.inArtilleryRange(e, station.x, station.z, ARTILLERY.BASE_MAX_RANGE)) continue;
      if (hydra && (dist < HYDRA.SALVO_MIN_CELLS * TILE_SIZE || dist > HYDRA.SALVO_MAX_CELLS * TILE_SIZE)) continue;
      if (e.enemyClass === EnemyClass.FLAMETHROWER && dist > FLAME_STREAM.RANGE) continue;
      if (e.enemyClass === EnemyClass.BOSS_INFERNO && dist > 24) continue;
      const side = Math.sign(station.vertical ? e.z - station.z : e.x - station.x) || 1;
      const target = explosive ? { x: station.x, z: station.z } : stationPivot(station, side);
      if (!engine.hasLineOfSight(e.x, e.z, target.x, target.z)) continue;
      nearest = dist;
      best = {
        kind: 'station', key: ['station', station.row, station.col, explosive ? 0 : side].join(':'),
        target, radius: explosive ? TILE_SIZE : 0.28, react: false, rocket,
      };
    }
    return best;
  }

  /** Target of one shoot action (sim/behavior/actions.js), or null when its condition fails. */
  enemyShotTarget(e, action, s, turretState = null) {
    const { engine } = this;
    const indirect = e.enemyClass === EnemyClass.ARTILLERY;
    const small = TILE_SIZE * 0.5;
    const state = turretState || e;
    switch (action.id) {
      case 'shoot_player': {
        const player = { x: engine.playerX, z: engine.playerZ };
        const trainTargetRaw = engine.trainController?.findNearestAlliedTrainTarget?.(
          e.x,
          e.z,
          indirect ? ARTILLERY.MAX_RANGE * TILE_SIZE : 26
        );
        const trainTarget =
          trainTargetRaw &&
          (indirect
            ? this.inArtilleryRange(e, trainTargetRaw.x, trainTargetRaw.z, ARTILLERY.MAX_RANGE)
            : e.enemyClass === EnemyClass.FLAMETHROWER
              ? trainTargetRaw.dist <= FLAME_STREAM.RANGE
              : engine.hasLineOfSight(e.x, e.z, trainTargetRaw.x, trainTargetRaw.z, null, trainTargetRaw.train))
            ? {
                kind: 'ally_train',
                key: `train_${trainTargetRaw.unit.id}`,
                target: { x: trainTargetRaw.x, z: trainTargetRaw.z },
                radius: trainTargetRaw.radius,
                react: true,
                dist: trainTargetRaw.dist,
              }
            : null;
        if (s.canSeePlayer) {
          const playerInRange = indirect
            ? this.inArtilleryRange(e, player.x, player.z, ARTILLERY.MAX_RANGE)
            : e.enemyClass !== EnemyClass.FLAMETHROWER ||
              Math.hypot(player.x - e.x, player.z - e.z) <= FLAME_STREAM.RANGE;
          if (trainTarget && (!playerInRange || trainTarget.dist < s.distToPlayer)) {
            return trainTarget;
          }
          if (!playerInRange) return null;
          return { kind: 'player', key: 'player', target: player, radius: TANK_HIT_RADIUS.PLAYER, react: true };
        }
        if (trainTarget) return trainTarget;
        // Indirect fire also works on spotter data or on the remembered position
        // Some roles have no HQ attack action, but can still engage a nearby station.
        if (!e.actions.some((a) => a.id === 'shoot_player_base')) {
          const station = this.structureShot(e, false);
          if (station) return station;
        }
        if (!indirect) return null;
        const pos = s.spotted && !engine.inSmoke ? player : s.hasActiveAlert ? { x: s.navTargetX, z: s.navTargetZ } : null;
        if (!pos || !this.inArtilleryRange(e, pos.x, pos.z, ARTILLERY.MAX_RANGE)) return null;
        return { kind: 'player', key: 'player', target: pos, radius: TANK_HIT_RADIUS.PLAYER, react: false };
      }
      case 'shoot_player_base':
        return this.structureShot(e, true);
      case 'shoot_obstacle': {
        const b = e.breachTarget;
        if (!b) return null;
        return { kind: 'breach', key: `breach:${b.row},${b.col}`, target: b, radius: small, react: false };
      }
      case 'shoot_random': {
        if (!state.randomShotTarget) {
          if (state.randomShotTimer > 0 || state.fireCooldown > 0) return null;
          state.randomShotTarget = engine.enemyCombat.findRandomTerrainTarget(e);
          if (!state.randomShotTarget) {
            state.randomShotTimer = 3.5 + Math.random() * 4.0;
            return null;
          }
        }
        const t = state.randomShotTarget;
        return { kind: 'terrain', key: `terrain:${t.x},${t.z}`, target: t, radius: small, react: false };
      }
      default:
        return null;
    }
  }

  /**
   * Gunnery: take the first shoot action of the behavior whose target is present, roll its luck
   * once per shot (hit = exact aim, miss = deliberate miss), aim and fire.
   */
  updateEnemyGunnery(e, dt, s) {
    const { engine } = this;
    if (e.breachTarget) {
      const cell = engine.grid[e.breachTarget.row]?.[e.breachTarget.col];
      const solid =
        cell &&
        cell.hp > 0 &&
        (cell.type === TileType.BOXES ||
          cell.type === TileType.CONTAINER ||
          cell.type === TileType.BRICK ||
          cell.type === TileType.CONCRETE ||
          cell.type === TileType.HOUSE_1 ||
          cell.type === TileType.HOUSE_2);
      if (!solid) e.breachTarget = null;
    }
    const mods = enemyDurabilityModifiers(e);
    // A cannon knocked out to durability 0 silences the gun; a working ATGM pod still fires.
    const gunDown = mods.cannonDisabled && !this.hasWorkingLauncher(e);
    if (e.armed === false || gunDown) {
      e.breachTarget = null;
      e.turretAngle = engine.lerpAngle(e.turretAngle, e.hullAngle, 4 * mods.turretTurnMultiplier * dt);
      return;
    }
    engine.updateBossSecondaryWeapons(e, dt, s);

    if (e.turrets?.length > 1) {
      engine.enemyCombat.updateMultiTurretGunnery(e, dt, s);
      return;
    }

    let action = null;
    let shot = null;
    for (const a of e.actions) {
      if (a.kind !== ACTION_KIND.SHOOT) continue;
      shot = this.enemyShotTarget(e, a, s);
      if (shot) {
        action = a;
        break;
      }
    }
    if (!action) {
      stepGunner(e.gunner, { dt, shooter: e, target: null, visible: false });
      e.indirectAim = null;
      const look = s.hasActiveAlert
        ? Math.atan2(s.navTargetX - e.x, s.navTargetZ - e.z)
        : e.hullAngle;
      e.turretAngle = engine.lerpAngle(e.turretAngle, look, 4.5 * mods.turretTurnMultiplier * dt);
      return;
    }

    if (!shotArmedFor(e.gunner, action.id, shot.key)) {
      armShot(e.gunner, action.id, shot.key, rollLuck(action.luck, e.behaviorRng ?? Math.random));
    }
    const aim = stepGunner(e.gunner, {
      dt,
      shooter: { x: e.x, z: e.z, turretAngle: e.turretAngle },
      target: shot.target,
      targetKey: shot.key,
      visible: true,
      targetRadius: shot.radius,
      react: shot.react,
    });

    if (e.enemyClass === EnemyClass.ARTILLERY) {
      engine.enemyCombat.updateIndirectFire(e, dt, shot, aim);
    } else {
      engine.enemyCombat.updateDirectFire(e, dt, shot, aim, s);
    }
    // A harassing shot is spent once the gun has fired at it
    if (shot.kind === 'terrain' && !e.gunner.shot) {
      e.randomShotTarget = null;
      e.randomShotTimer = 8.0 + Math.random() * 12.0;
    }
  }

  /**
   * Independent dual-turret gunnery (e.g. SUPREME DREADNOUGHT / BOSS_TITAN): each turret
   * checks line of sight from its own mount, selects a target, aims, and fires independently.
   */
  updateMultiTurretGunnery(e, dt, s) {
    const { engine } = this;
    const baseSightRadius = e.sightRadius ?? ENEMY_VISIBILITY.DEFAULT_SIGHT_RADIUS;
    const effectiveSightRadius = engine.inForest
      ? Math.min(baseSightRadius, ENEMY_VISIBILITY.FOREST_SIGHT_RADIUS)
      : baseSightRadius;

    for (const t of e.turrets) {
      const pz = t.slot.pivotZ || 0;
      const tx = e.x + Math.sin(e.hullAngle) * pz;
      const tz = e.z + Math.cos(e.hullAngle) * pz;
      const distFromTurret = Math.hypot(engine.playerX - tx, engine.playerZ - tz);
      const turretCanSeePlayer =
        !engine.inSmoke &&
        (s.canSeePlayer ||
          (distFromTurret <= effectiveSightRadius &&
            engine.hasLineOfSight(tx, tz, engine.playerX, engine.playerZ)));
      const ts = { ...s, canSeePlayer: turretCanSeePlayer, distToPlayer: distFromTurret };

      let action = null;
      let shot = null;
      for (const a of e.actions) {
        if (a.kind !== ACTION_KIND.SHOOT) continue;
        shot = this.enemyShotTarget(e, a, ts, t);
        if (shot) {
          action = a;
          break;
        }
      }

      if (!action) {
        stepGunner(t.gunner, { shooter: { x: tx, z: tz, turretAngle: t.angle }, target: null, visible: false, dt });
        const defaultYaw = e.hullAngle + (t.slot.defaultYawOffset || 0);
        const look = s.hasActiveAlert
          ? Math.atan2(s.navTargetX - tx, s.navTargetZ - tz)
          : defaultYaw;
        t.angle = engine.lerpAngle(t.angle, look, 4.5 * dt);
        continue;
      }

      if (!shotArmedFor(t.gunner, action.id, shot.key)) {
        armShot(t.gunner, action.id, shot.key, rollLuck(action.luck, e.behaviorRng ?? Math.random));
      }
      const aim = stepGunner(t.gunner, {
        dt,
        shooter: { x: tx, z: tz, turretAngle: t.angle },
        target: shot.target,
        targetKey: shot.key,
        visible: true,
        targetRadius: shot.radius,
        react: shot.react,
      });

      const turnSpeed = (e.isBoss ? 6.5 : 5.8) * (e.titanOverload ? 1.35 : 1.0);
      t.angle = engine.lerpAngle(t.angle, aim.desiredTurretAngle, turnSpeed * dt);

      if (t.fireCooldown <= 0) {
        const token = shot.kind !== 'player' || engine.enemyAi.hasAttackToken(e);
        if (aim.canFire && token) {
          const reloadMult = e.titanOverload ? (TITAN.OVERLOAD_RELOAD_MULT ?? 0.65) : 1.0;
          t.fireCooldown = e.stats.fireCooldown * reloadMult + onGunnerFired(t.gunner);
          engine.enemyCombat.fireEnemyTurretWeapon(e, t, tx, tz, shot.target);
        }
      }

      if (shot.kind === 'terrain' && !t.gunner.shot) {
        t.randomShotTarget = null;
        t.randomShotTimer = 8.0 + Math.random() * 12.0;
      }
    }
  }

  /** Fires one independent turret (single or twin-barrel) from its world mount `(tx, tz)`. */
  fireEnemyTurretWeapon(e, t, tx, tz, target = null) {
    const { engine } = this;
    notifyBrainFired(e.brain);
    t.recoil = 0.22;
    t.flashTimer = 0.08;
    e.recoil = t.recoil;
    e.flashTimer = t.flashTimer;

    const dx = Math.sin(t.angle);
    const dz = Math.cos(t.angle);
    const perpX = Math.cos(t.angle);
    const perpZ = -Math.sin(t.angle);
    const muzzleDist = t.slot.muzzleDist ?? e.rig.muzzleDist ?? 1.35;
    const muzzleY = engine.physics.getRigMuzzle(t.slot, tx, tz, dx, dz, muzzleDist).y;
    const flashScale = e.isBoss ? 1.35 : 1.05;
    const worldSpeed = (e.stats.bulletSpeed || 7.2) * TILE_SIZE;
    const isHeavy = e.stats.bulletPower === BULLET_POWER.HEAVY;
    const weaponId = (TANK_CONFIGS[e.enemyClass] || SECTOR_BOSS_CONFIGS[e.enemyClass])?.loadout.gun;
    const targetOpts = {
      targetX: target?.x ?? engine.playerX,
      targetZ: target?.z ?? engine.playerZ,
    };

    if (e.stats.barrels === 2) {
      const offsetWorld = (e.stats.barrelOffset || 0.3) * TILE_SIZE * 0.5;
      [-offsetWorld, offsetWorld].forEach((latOffset) => {
        const shot = engine.traceMuzzle(tx, tz, dx, dz, muzzleDist, false, perpX * latOffset, perpZ * latOffset);
        engine.spawnProjectile(
          shot.x,
          shot.z,
          dx,
          dz,
          false,
          e.stats.damage,
          e.stats.penetration,
          e.stats.bulletPower,
          worldSpeed,
          isHeavy,
          weaponId,
          targetOpts
        );
        engine.fx.muzzleFlash(shot.x, muzzleY, shot.z, dx, dz, {
          scale: flashScale,
          tint: 0xff9a40,
        });
      });
      engine.screenShake = Math.max(engine.screenShake, 0.18);
      sound.playCannonShot(true, 1, e);
    } else {
      const shot = engine.traceMuzzle(tx, tz, dx, dz, muzzleDist, false);
      engine.fx.muzzleFlash(shot.x, muzzleY, shot.z, dx, dz, {
        scale: flashScale,
        tint: 0xff9a40,
      });
      engine.spawnProjectile(
        shot.x,
        shot.z,
        dx,
        dz,
        false,
        e.stats.damage,
        e.stats.penetration,
        e.stats.bulletPower,
        worldSpeed,
        isHeavy,
        weaponId,
        targetOpts
      );
      sound.playCannonShot(isHeavy, 1, e);
    }
  }

  /** STRIKER-type launcher: the tank fires ATGMs and its ROCKET_LAUNCHER module still works. */
  hasWorkingLauncher(e) {
    return e.enemyClass === EnemyClass.MISSILES && enemyHasWorkingModule(e, 'ROCKET_LAUNCHER');
  }

  findAlliedAirTarget(e, maxRange) {
    const targets = this.engine.airSupportController?.getActiveAlliedAirTargets?.() || [];
    let best = null;
    let bestDist = maxRange;
    for (const t of targets) {
      const d = Math.hypot(t.x - e.x, t.z - e.z);
      if (d <= bestDist) {
        bestDist = d;
        best = t;
      }
    }
    return best;
  }

  updateDirectFire(e, dt, shot, aim, s) {
    const { engine } = this;
    // Anti-air counterplay: Striker fires SAMs at Allied Helicopter; Jammer can shoot at low-flying Helicopter
    const mods = enemyDurabilityModifiers(e);
    const launcherReady = this.hasWorkingLauncher(e) && (e.strikerMissileCooldown ?? 0) <= 0;
    if (launcherReady) {
      const airTarget = this.findAlliedAirTarget(e, 24 * TILE_SIZE);
      if (airTarget && e.fireCooldown <= 0) {
        const desiredAngle = Math.atan2(airTarget.x - e.x, airTarget.z - e.z);
        e.turretAngle = engine.lerpAngle(e.turretAngle, desiredAngle, 5.8 * mods.turretTurnMultiplier * dt);
        e.strikerMissileCooldown = ENEMY_MISSILE.STRIKER_COOLDOWN;
        e.fireCooldown = e.stats.fireCooldown * mods.reloadMultiplier + onGunnerFired(e.gunner);
        engine.enemyCombat.fireEnemyWeapon(e, {
          homing: true,
          useMissile: true,
          targetAlliedAir: airTarget.mission,
        });
        return;
      }
    }
    if (e.enemyClass === EnemyClass.JAMMER && !mods.cannonDisabled && e.fireCooldown <= 0) {
      const heliTarget = this.findAlliedAirTarget(e, 14 * TILE_SIZE);
      if (heliTarget && (shot.kind !== 'player' || Math.random() < 0.45)) {
        const desiredAngle = Math.atan2(heliTarget.x - e.x, heliTarget.z - e.z);
        e.turretAngle = engine.lerpAngle(e.turretAngle, desiredAngle, 5.8 * mods.turretTurnMultiplier * dt);
        e.fireCooldown = e.stats.fireCooldown * mods.reloadMultiplier + onGunnerFired(e.gunner);
        engine.enemyCombat.fireEnemyWeapon(e, {
          homing: false,
          useMissile: false,
          targetAlliedAir: heliTarget,
        });
        return;
      }
    }
    e.turretAngle = engine.lerpAngle(
      e.turretAngle,
      aim.desiredTurretAngle,
      (e.isBoss ? 7 : 5.8) * mods.turretTurnMultiplier * dt
    );
    if (e.fireCooldown > 0) return;
    const token = shot.kind !== 'player' || engine.enemyAi.hasAttackToken(e);
    const hit = e.gunner.shot.hit;

    if (e.weaponAbility) {
      const ctx = { target: shot.kind, distToPlayer: s.distToPlayer, aimReady: aim.canFire, token };
      if (fireAbilityWeapon(e, engine, ctx)) {
        e.fireCooldown *= mods.reloadMultiplier;
        onGunnerFired(e.gunner);
      }
    } else if ((shot.kind === 'player' || shot.kind === 'station') && e.enemyClass === EnemyClass.BOSS_HYDRA) {
      const cells = Math.hypot(e.x - shot.target.x, e.z - shot.target.z) / TILE_SIZE;
      if (aim.reacted && cells >= HYDRA.SALVO_MIN_CELLS && cells <= HYDRA.SALVO_MAX_CELLS) {
        // A missed salvo keeps the whole rocket triangle clear of the player
        const clearance = (HYDRA.SALVO_TRIANGLE_CELLS + (e.stats.blastCells || 1)) * TILE_SIZE;
        const point = hit ? shot.target : indirectMissPoint(shot.target, clearance, e.behaviorRng);
        e.fireCooldown =
          e.stats.fireCooldown * (e.hydraEnraged ? HYDRA.PHASE2_RELOAD_MULT : 1) +
          onGunnerFired(e.gunner);
        engine.enemyCombat.triggerHydraSalvo(e, this.clampToArena(point));
      }
    } else if (aim.canFire && token) {
      const reloadMult =
        e.enemyClass === EnemyClass.BOSS_MAMMOTH && e.mammothEnraged
          ? MAMMOTH.PHASE2_RELOAD_MULT
          : e.enemyClass === EnemyClass.BOSS_INFERNO && e.infernoEnraged
          ? INFERNO.PHASE2_RELOAD_MULT
          : 1;
      let useMissile = false;
      if (launcherReady && (shot.kind === 'player' || shot.rocket)) {
        useMissile = true;
        e.strikerMissileCooldown = ENEMY_MISSILE.STRIKER_COOLDOWN;
      }
      // With the cannon at durability 0 only the ATGM pod can fire.
      if (mods.cannonDisabled && !useMissile) return;
      e.fireCooldown = e.stats.fireCooldown * reloadMult * mods.reloadMultiplier + onGunnerFired(e.gunner);
      engine.enemyCombat.fireEnemyWeapon(e, {
        homing: shot.rocket ? false : (e.missileCfg?.homing ?? true),
        stationRocket: shot.rocket,
        useMissile,
        targetX: shot.target?.x,
        targetZ: shot.target?.z,
      });
    }
  }

  /** HOWITZER: aim for `artillery.aimSec` while stationary (turret tracks the target), then lob a shell. */
  updateIndirectFire(e, dt, shot, aim) {
    const { engine } = this;
    e.turretAngle = engine.lerpAngle(
      e.turretAngle,
      Math.atan2(shot.target.x - e.x, shot.target.z - e.z),
      4.5 * enemyDurabilityModifiers(e).turretTurnMultiplier * dt
    );
    if (e.entryTarget) {
      e.indirectAim = null;
      return;
    }
    if (e.indirectAim && e.indirectAim.key !== shot.key) e.indirectAim = null;
    if (!e.indirectAim) {
      if (e.fireCooldown > 0 || !aim.reacted) return;
      if (shot.kind === 'player' && !engine.enemyAi.hasAttackToken(e)) return;
      e.indirectAim = { key: shot.key, timer: e.artilleryCfg.aimSec };
    }
    e.indirectAim.timer -= dt;
    if (e.indirectAim.timer > 0) return;
    e.indirectAim = null;

    const random = e.behaviorRng ?? Math.random;
    const point = e.gunner.shot?.hit
      ? shot.target
      : indirectMissPoint(shot.target, ARTILLERY.SPLASH_RADIUS * TILE_SIZE, random);
    e.fireCooldown =
      (ARTILLERY.RELOAD_MIN + random() * (ARTILLERY.RELOAD_MAX - ARTILLERY.RELOAD_MIN)) *
      enemyDurabilityModifiers(e).reloadMultiplier;
    onGunnerFired(e.gunner);
    engine.enemyCombat.triggerEnemyArtilleryBarrage(e, this.clampToArena(point));
  }

  /** Boss extra weapons: Hydra ATGM salvo, Mammoth artillery barrage. */
  updateBossSecondaryWeapons(e, dt, s) {
    const { engine } = this;
    const random = e.behaviorRng ?? Math.random;
    if (e.bossBarrage) {
      e.bossBarrage.timer -= dt;
      if (e.bossBarrage.timer <= 0) {
        const player = { x: engine.playerX, z: engine.playerZ };
        const point = e.bossBarrage.hit
          ? player
          : indirectMissPoint(player, ARTILLERY.SPLASH_RADIUS * TILE_SIZE, random);
        e.bossBarrage = null;
        engine.enemyCombat.triggerEnemyArtilleryBarrage(e, this.clampToArena(point));
      }
    }
    if (!e.isBoss || !s.canSeePlayer) return;
    const reacted = e.gunner.contactTime >= GUNNER.REACTION_SEC;
    const shootLuck = actionLuck(e.actions, 'shoot_player', 0);

    if (e.enemyClass === EnemyClass.BOSS_HYDRA) {
      if (reacted && e.hydraFlameCooldown <= 0 && s.distToPlayer <= HYDRA.FLAME_RANGE) {
        const aimAngle = Math.atan2(s.toPlayerX, s.toPlayerZ);
        if (Math.abs(normalizeAngleSigned(e.turretAngle - aimAngle)) <= 0.48) {
          emitFlamePuff(engine, e, {
            speed: HYDRA.FLAME_SPEED,
            life: HYDRA.FLAME_LIFE,
            damage: HYDRA.FLAME_DAMAGE,
          });
          e.hydraFlameCooldown = FLAME_STREAM.PUFF_INTERVAL;
        }
      }
      if (reacted && e.hydraMissileCooldown <= 0 && s.distToPlayer <= HYDRA.MISSILE_RANGE_CELLS * TILE_SIZE) {
        e.hydraMissileCooldown = HYDRA.MISSILE_COOLDOWN;
        engine.enemyCombat.fireBossMissileSalvo(e, s.toPlayerX, s.toPlayerZ, rollLuck(shootLuck, random), HYDRA.MISSILE_SALVO, HYDRA.MISSILE_SPREAD_RAD);
      }
    } else if (e.enemyClass === EnemyClass.BOSS_MAMMOTH && reacted) {
      if (e.specialCooldown <= 0 && !e.bossBarrage) {
        // BOSS_MAMMOTH: telegraph-free barrage after `artillery.aimSec`
        e.specialCooldown = MAMMOTH.BARRAGE_COOLDOWN * (e.mammothEnraged ? MAMMOTH.PHASE2_RELOAD_MULT : 1);
        e.bossBarrage = { timer: e.artilleryCfg.aimSec, hit: rollLuck(shootLuck, random) };
      }
      if (e.mammothMissileCooldown <= 0 && s.distToPlayer <= MAMMOTH.MISSILE_RANGE_CELLS * TILE_SIZE) {
        e.mammothMissileCooldown = MAMMOTH.MISSILE_COOLDOWN * (e.mammothEnraged ? MAMMOTH.PHASE2_RELOAD_MULT : 1);
        engine.enemyCombat.fireBossMissileSalvo(e, s.toPlayerX, s.toPlayerZ, rollLuck(shootLuck, random), MAMMOTH.MISSILE_SALVO, MAMMOTH.MISSILE_SPREAD_RAD);
      }
    } else if (e.enemyClass === EnemyClass.BOSS_INFERNO && reacted) {
      if (e.infernoMissileCooldown <= 0 && s.distToPlayer <= INFERNO.MISSILE_RANGE_CELLS * TILE_SIZE) {
        e.infernoMissileCooldown = INFERNO.MISSILE_COOLDOWN * (e.infernoEnraged ? INFERNO.PHASE2_RELOAD_MULT : 1);
        const salvoCount = e.infernoEnraged ? INFERNO.PHASE2_MISSILE_SALVO : INFERNO.MISSILE_SALVO;
        engine.enemyCombat.fireBossMissileSalvo(e, s.toPlayerX, s.toPlayerZ, rollLuck(shootLuck, random), salvoCount, INFERNO.MISSILE_SPREAD_RAD);
      }
    }
  }

  findRandomTerrainTarget(e, maxRangeCells = 8) {
    const { engine } = this;
    const { row: eRow, col: eCol } = engine.worldToGrid(e.x, e.z);
    const candidates = [];

    const minR = Math.max(0, eRow - maxRangeCells);
    const maxR = Math.min(GRID_SIZE - 1, eRow + maxRangeCells);
    const minC = Math.max(0, eCol - maxRangeCells);
    const maxC = Math.min(GRID_SIZE - 1, eCol + maxRangeCells);

    const fwdX = Math.sin(e.hullAngle);
    const fwdZ = Math.cos(e.hullAngle);

    for (let r = minR; r <= maxR; r++) {
      for (let c = minC; c <= maxC; c++) {
        const cell = engine.grid[r]?.[c];
        if (!cell) continue;

        if (
          cell.type === TileType.FOREST ||
          cell.type === TileType.BOXES ||
          cell.type === TileType.CONTAINER ||
          cell.type === TileType.BRICK ||
          cell.type === TileType.CONCRETE ||
          cell.type === TileType.HOUSE_1 ||
          cell.type === TileType.HOUSE_2
        ) {
          const pos = engine.gridToWorld(r, c);
          const dx = pos.x - e.x;
          const dz = pos.z - e.z;
          const distSq = dx * dx + dz * dz;

          if (distSq < 3.24 || distSq > (maxRangeCells * TILE_SIZE) ** 2) continue;

          const dist = Math.sqrt(distSq);
          const dirX = dx / dist;
          const dirZ = dz / dist;

          // Check if any ally tank is in the direct line of fire
          let allyInLine = false;
          for (let j = 0; j < engine.enemies.length; j++) {
            const ally = engine.enemies[j];
            if (ally === e) continue;
            const allyDx = ally.x - e.x;
            const allyDz = ally.z - e.z;
            const dot = allyDx * dirX + allyDz * dirZ;
            if (dot > 0.5 && dot < dist) {
              const perpDistSq = (allyDx - dirX * dot) ** 2 + (allyDz - dirZ * dot) ** 2;
              if (perpDistSq < 1.0) {
                allyInLine = true;
                break;
              }
            }
          }
          if (allyInLine) continue;

          const fwdDot = dirX * fwdX + dirZ * fwdZ;
          const weight = fwdDot > 0.2 ? 3 : 1;

          candidates.push({ x: pos.x, z: pos.z, type: cell.type, weight });
        }
      }
    }

    if (candidates.length === 0) return null;

    const totalWeight = candidates.reduce((sum, item) => sum + item.weight, 0);
    let rand = Math.random() * totalWeight;
    for (const cand of candidates) {
      rand -= cand.weight;
      if (rand <= 0) return cand;
    }
    return candidates[0];
  }

  fireEnemyWeapon(
    e,
    {
      homing = false,
      useMissile = e.enemyClass === EnemyClass.MISSILES,
      stationRocket = false,
      targetAlliedAir = null,
      targetX = null,
      targetZ = null,
    } = {}
  ) {
    const { engine } = this;
    notifyBrainFired(e.brain);
    e.recoil = 0.2;
    e.flashTimer = 0.07;
    if (e.enemyClass === EnemyClass.STEALTH) {
      e.stealthRevealTimer = 1.9;
    }

    // A damaged frame (lost stabilisation) spreads shots fired on the move.
    const moving = Math.hypot(e.targetDirX || 0, e.targetDirZ || 0) > 0.05;
    const spread = moving
      ? (enemyDurabilityModifiers(e).movingSpread - 1) * COMPONENT_DURABILITY.MOVING_SPREAD_RAD
      : 0;
    const shotYaw = e.turretAngle + (Math.random() - 0.5) * spread;
    const dx = Math.sin(shotYaw);
    const dz = Math.cos(shotYaw);
    const perpX = Math.cos(e.turretAngle);
    const perpZ = -Math.sin(e.turretAngle);

    if (e.enemyClass === EnemyClass.MISSILES && useMissile) {
      const mounts = e.rig.missileMounts;
      const mount = mounts?.length ? mounts[e.missileSide++ % mounts.length] : null;
      const lat = mount ? mount.left : 0;
      const start = engine.traceMuzzle(
        e.x,
        e.z,
        dx,
        dz,
        mount ? Math.max(0.3, mount.forward) : 1.25,
        false,
        perpX * lat,
        perpZ * lat
      );
      // Unguided station shots burst at the intended range, including deliberate misses.
      const flightDist = stationRocket ? Math.hypot(targetX - start.x, targetZ - start.z) : 0;
      engine.spawnEnemyHomingMissile(start.x, start.z, dx, dz, homing, false, { targetAlliedAir, flightDist });
      sound.playMissileLaunch(e);
      return;
    }
    const muzzleDist = e.rig.muzzleDist ?? 1.25;
    const muzzleY = engine.physics.getRigMuzzle(e.rig, e.x, e.z, dx, dz).y;
    const flashScale = (isHeavyShot) => (e.isBoss ? 1.35 : isHeavyShot ? 1.05 : 0.85);

    const worldSpeed = (e.stats.bulletSpeed || 7.2) * TILE_SIZE;
    const isHeavy = e.stats.bulletPower === BULLET_POWER.HEAVY;

    const targetOpts = {
      targetX: targetX ?? engine.playerX,
      targetZ: targetZ ?? engine.playerZ,
    };

    if (e.stats.barrels === 2) {
      const offsetWorld = (e.stats.barrelOffset || 0.3) * TILE_SIZE * 0.5;
      [-offsetWorld, offsetWorld].forEach((latOffset) => {
        const shot = engine.traceMuzzle(e.x, e.z, dx, dz, muzzleDist, false, perpX * latOffset, perpZ * latOffset);
        engine.spawnProjectile(
          shot.x,
          shot.z,
          dx,
          dz,
          false,
          e.stats.damage,
          e.stats.penetration,
          e.stats.bulletPower,
          worldSpeed,
          isHeavy,
          (TANK_CONFIGS[e.enemyClass] || SECTOR_BOSS_CONFIGS[e.enemyClass])?.loadout.gun,
          targetOpts
        );
        engine.fx.muzzleFlash(shot.x, muzzleY, shot.z, dx, dz, {
          scale: flashScale(isHeavy),
          tint: 0xff9a40,
        });
      });
      sound.playCannonShot(true, 1, e);
    } else {
      const shot = engine.traceMuzzle(e.x, e.z, dx, dz, muzzleDist, false);
      const gunId = (TANK_CONFIGS[e.enemyClass] || SECTOR_BOSS_CONFIGS[e.enemyClass])?.loadout.gun;
      const isThermo = gunId === 'INFERNO_THERMO';
      const distToAimTarget = isThermo
        ? Math.min(24, Math.max(4.5, Math.hypot(targetOpts.targetX - shot.x, targetOpts.targetZ - shot.z) + 0.6))
        : 0;
      engine.fx.muzzleFlash(shot.x, muzzleY, shot.z, dx, dz, {
        scale: isThermo ? 1.75 : flashScale(isHeavy),
        tint: isThermo ? 0xff4500 : 0xff9a40,
      });
      const aaOpts = targetAlliedAir
        ? {
            flightY: muzzleY,
            targetFlightY: targetAlliedAir.y ?? 6.0,
            flightDist: Math.hypot((targetAlliedAir.x ?? shot.x) - shot.x, (targetAlliedAir.z ?? shot.z) - shot.z) + 2.0,
            targetAlliedAir: targetAlliedAir.mission || targetAlliedAir,
          }
        : {};
      engine.spawnProjectile(
        shot.x,
        shot.z,
        dx,
        dz,
        false,
        e.stats.damage,
        e.stats.penetration,
        e.stats.bulletPower,
        worldSpeed,
        isHeavy,
        gunId,
        isThermo
          ? {
              ...targetOpts,
              isThermobaric: true,
              blastCells: e.stats.blastCells || INFERNO.BLAST_CELLS,
              detonateDist: distToAimTarget,
            }
          : targetAlliedAir
          ? aaOpts
          : targetOpts
      );
      sound.playCannonShot(isHeavy, 1, e);
    }
  }

  /** Enemy missile; `homing` missiles steer toward the player (or allied aircraft) after launch. */
  spawnEnemyHomingMissile(x, z, dirX, dirZ, homing = true, mammothSalvo = false, extraOpts = {}) {
    const { engine } = this;
    const mesh = createMissileVisual('enemy', 1.0);
    mesh.position.set(x, 0.9, z);
    mesh.rotation.y = Math.atan2(dirX, dirZ);
    engine.fxGroup.add(mesh);
    engine.fx.missileLaunch(x - dirX * 0.35, 0.9, z - dirZ * 0.35, dirX, dirZ, {
      enemy: true,
      scale: 0.7,
      light: false,
    });
    const soundHandle = sound.startMissileLoop({ x, z });

    const speed = ENEMY_MISSILE.SPEED;
    const targetAlliedAir = extraOpts?.targetAlliedAir || null;
    engine.projectiles.push({
      x,
      z,
      vx: dirX * speed,
      vy: 0,
      vz: dirZ * speed,
      flightY: 0.9,
      fromPlayer: false,
      damage: ENEMY_MISSILE.DAMAGE,
      penetration: ENEMY_MISSILE.PENETRATION,
      bulletPower: BULLET_POWER.NORMAL,
      speed,
      radius: 0.22,
      life: targetAlliedAir ? 6.0 : ENEMY_MISSILE.LIFE,
      isHeavy: true,
      isMissile: true,
      isHoming: homing,
      flightDist: extraOpts.flightDist || 0,
      mammothSalvo,
      targetAlliedAir,
      soundHandle,
      mesh,
    });
  }

  /** Lobs one shell at `target`; flight time comes from the tank's `artillery.flightSec`. */
  triggerEnemyArtilleryBarrage(e, target) {
    const { engine } = this;
    e.howitzerBarrages = (e.howitzerBarrages || 0) + 1;
    sound.playHowitzerShot(e);
    notifyBrainFired(e.brain);
    const { x: tx, z: tz } = target;
    const muzzle = this.aimRigAtAndGetMuzzle(e, tx, tz);
    engine.createArtilleryStrike(
      muzzle.x,
      muzzle.z,
      tx,
      tz,
      ARTILLERY.SPLASH_RADIUS * TILE_SIZE,
      e.artilleryCfg?.flightSec ?? ARTILLERY.FLIGHT_TIME,
      e.stats.damage || 40,
      false,
      muzzle.y
    );
    return true;
  }

  /** Swing an enemy turret onto a ground target and return its world muzzle tip, so. */
  aimRigAtAndGetMuzzle(e, tx, tz) {
    const { engine } = this;
    e.turretAngle = Math.atan2(tx - e.x, tz - e.z);
    if (e.rig?.turret) e.rig.turret.rotation.y = e.turretAngle;
    const dx = Math.sin(e.turretAngle);
    const dz = Math.cos(e.turretAngle);
    return engine.physics.getRigMuzzle(e.rig, e.x, e.z, dx, dz, e.rig?.muzzleDist ?? 1.25);
  }

  /** BOSS_HYDRA MLRS salvo: three telegraphed rockets in a triangle whose first vertex is the. */
  triggerHydraSalvo(e, aim) {
    const { engine } = this;
    sound.playMissileLaunch(e);
    const limit = (GRID_SIZE * TILE_SIZE) / 2 - 2;
    const side = HYDRA.SALVO_TRIANGLE_CELLS * TILE_SIZE;
    const rot = Math.random() * Math.PI * 2;
    const points = [
      aim,
      { x: aim.x + Math.sin(rot) * side, z: aim.z + Math.cos(rot) * side },
      { x: aim.x + Math.sin(rot + Math.PI / 3) * side, z: aim.z + Math.cos(rot + Math.PI / 3) * side },
    ];
    const muzzle = this.aimRigAtAndGetMuzzle(e, aim.x, aim.z);
    points.forEach((p, idx) => {
      engine.createArtilleryStrike(
        muzzle.x,
        muzzle.z,
        THREE.MathUtils.clamp(p.x, -limit, limit),
        THREE.MathUtils.clamp(p.z, -limit, limit),
        (e.stats.blastCells || 1) * TILE_SIZE,
        HYDRA.SALVO_FLIGHT_TIMES[idx] ?? ARTILLERY.FLIGHT_TIME,
        e.stats.damage || 30,
        false,
        muzzle.y,
        'HYDRA_MLRS'
      );
    });
  }

  /** Fires an unguided fan of ATGMs from a boss's ROCKET_LAUNCHER pod toward the player. */
  fireBossMissileSalvo(
    e,
    toPlayerX,
    toPlayerZ,
    _hit = true,
    count = HYDRA.MISSILE_SALVO,
    spreadRad = HYDRA.MISSILE_SPREAD_RAD
  ) {
    const { engine } = this;
    const half = (count - 1) / 2;
    const base = Math.atan2(toPlayerX, toPlayerZ);
    const homing = false;
    for (let k = 0; k < count; k++) {
      const ang = base + (k - half) * spreadRad;
      const dx = Math.sin(ang);
      const dz = Math.cos(ang);
      const start = engine.traceMuzzle(e.x, e.z, dx, dz, 1.8, false);
      this.spawnEnemyHomingMissile(start.x, start.z, dx, dz, homing, e.enemyClass === EnemyClass.BOSS_MAMMOTH);
    }
    sound.playMissileLaunch(e);
    engine.setStatusBanner(t('{name}: HOMING ATGM SALVO INBOUND', { name: t(e.name).toUpperCase() }), 1.6);
  }

  /** Crushes BOXES supply crates and detonates BARREL hazards under any moving tank; destroyed crates drop loot. */
  crushBoxObstacles(x, z, radius, fromPlayer = false) {
    const { engine } = this;
    if (!engine.grid?.length) return false;
    const half = (GRID_SIZE * TILE_SIZE) / 2;
    const minCol = Math.max(0, Math.floor((x - radius + half) / TILE_SIZE));
    const maxCol = Math.min(GRID_SIZE - 1, Math.floor((x + radius + half) / TILE_SIZE));
    const minRow = Math.max(0, Math.floor((z - radius + half) / TILE_SIZE));
    const maxRow = Math.min(GRID_SIZE - 1, Math.floor((z + radius + half) / TILE_SIZE));
    let crushed = false;
    for (let r = minRow; r <= maxRow; r++) {
      for (let c = minCol; c <= maxCol; c++) {
        const cell = engine.grid[r]?.[c];
        if (!cell) continue;
        if (cell.type === TileType.BARREL) {
          engine.explodeBarrel(cell, fromPlayer);
          crushed = true;
          continue;
        }
        if (cell.type !== TileType.BOXES) continue;
        const pos = engine.gridToWorld(cell.row, cell.col);
        engine.destroyTileCell(cell);
        sound.playObjectHit({ x: pos.x, z: pos.z });
        crushed = true;
      }
    }
    if (crushed) {
      engine.screenShake = Math.max(engine.screenShake || 0, 0.12);
      engine.emitHudUpdate();
    }
    return crushed;
  }

  /** Super-heavy bosses crush BRICK and BOXES obstacles under their hull mass when advancing. */
  crushBossObstacles(x, z, radius) {
    const { engine } = this;
    if (!engine.grid?.length) return false;
    const half = (GRID_SIZE * TILE_SIZE) / 2;
    const minCol = Math.max(0, Math.floor((x - radius + half) / TILE_SIZE));
    const maxCol = Math.min(GRID_SIZE - 1, Math.floor((x + radius + half) / TILE_SIZE));
    const minRow = Math.max(0, Math.floor((z - radius + half) / TILE_SIZE));
    const maxRow = Math.min(GRID_SIZE - 1, Math.floor((z + radius + half) / TILE_SIZE));
    let crushed = false;
    for (let r = minRow; r <= maxRow; r++) {
      for (let c = minCol; c <= maxCol; c++) {
        const cell = engine.grid[r]?.[c];
        if (!cell) continue;
        if (cell.type === TileType.BRICK || cell.type === TileType.BOXES || cell.type === TileType.CONTAINER) {
          engine.destroyTileCell(cell);
          crushed = true;
        }
      }
    }
    if (crushed) {
      sound.playArmorHit({ x, z });
      engine.screenShake = Math.max(engine.screenShake || 0, 0.14);
    }
    return crushed;
  }

  /**
   * Crushes shipping containers under standard/heavy tanks (mass >= 90, non-hover), dozer carriers, or bosses.
   * Non-boss tanks without a dozer blade take a brief wreck-like impact slowdown.
   */
  crushContainerObstacles(x, z, radius, { mass = 0, hasDozer = false, isBoss = false, canHover = false } = {}) {
    const { engine } = this;
    if (!canTankCrushContainer({ mass, hasDozer, isBoss, canHover }) || !engine.grid?.length) {
      return { crushed: false, slow: false };
    }
    const half = (GRID_SIZE * TILE_SIZE) / 2;
    const minCol = Math.max(0, Math.floor((x - radius + half) / TILE_SIZE));
    const maxCol = Math.min(GRID_SIZE - 1, Math.floor((x + radius + half) / TILE_SIZE));
    const minRow = Math.max(0, Math.floor((z - radius + half) / TILE_SIZE));
    const maxRow = Math.min(GRID_SIZE - 1, Math.floor((z + radius + half) / TILE_SIZE));
    let crushed = false;
    for (let r = minRow; r <= maxRow; r++) {
      for (let c = minCol; c <= maxCol; c++) {
        const cell = engine.grid[r]?.[c];
        if (!cell || cell.type !== TileType.CONTAINER) continue;
        if (engine.scenarioHost?.isIndestructible?.(cell)) continue;
        engine.destroyTileCell(cell);
        crushed = true;
      }
    }
    if (crushed) {
      sound.playArmorHit({ x, z });
      engine.screenShake = Math.max(engine.screenShake || 0, 0.16);
      engine.emitHudUpdate();
    }
    return { crushed, slow: crushed && !(isBoss || hasDozer) };
  }

  /** Crushes Czech hedgehog obstacles under CH5 quad-tracks or boss hulls, leaving no debris. */
  crushHedgehogObstacles(x, z, radius) {
    const { engine } = this;
    if (!engine.grid?.length) return false;
    const half = (GRID_SIZE * TILE_SIZE) / 2;
    const minCol = Math.max(0, Math.floor((x - radius + half) / TILE_SIZE));
    const maxCol = Math.min(GRID_SIZE - 1, Math.floor((x + radius + half) / TILE_SIZE));
    const minRow = Math.max(0, Math.floor((z - radius + half) / TILE_SIZE));
    const maxRow = Math.min(GRID_SIZE - 1, Math.floor((z + radius + half) / TILE_SIZE));
    let crushed = false;
    for (let r = minRow; r <= maxRow; r++) {
      for (let c = minCol; c <= maxCol; c++) {
        const cell = engine.grid[r]?.[c];
        if (!cell || cell.type !== TileType.HEDGEHOG) continue;
        const pos = engine.gridToWorld(cell.row, cell.col);
        engine.destroyTileCell(cell);
        engine.spawnSparks?.(pos.x, 0.45, pos.z, 0xfbbf24, 10);
        crushed = true;
      }
    }
    if (crushed) {
      sound.playObjectHit({ x, z });
      engine.screenShake = Math.max(engine.screenShake || 0, 0.16);
    }
    return crushed;
  }

  /** Shared kill accounting for ground enemies and hostile tanks lost before handoff. */
  creditKill(enemy, hitMeta = null) {
    const { engine } = this;
    engine.kills++;
    const playerGrid = engine.worldToGrid?.(engine.playerX, engine.playerZ);
    const playerCell = playerGrid ? engine.grid?.[playerGrid.row]?.[playerGrid.col] : null;
    const playerInForest = playerCell?.type === TileType.FOREST;
    const playerHpRatio = engine.playerMaxHp > 0 ? engine.playerHp / engine.playerMaxHp : 1;
    const distToPlayer = Math.hypot((enemy.x ?? 0) - (engine.playerX ?? 0), (enemy.z ?? 0) - (engine.playerZ ?? 0));
    engine.medalTracker?.recordEnemyKill({
      enemyClass: enemy.enemyClass,
      aspect: hitMeta?.aspect || 'front',
      playerHpRatio,
      playerInForest,
      distCells: distToPlayer / TILE_SIZE,
      isDirectCannon: Boolean(hitMeta?.isDirectCannon),
      isChainReaction: Boolean(hitMeta?.isChainReaction),
      salvoId: hitMeta?.salvoId ?? null,
      isAirSupport: Boolean(hitMeta?.isAirSupport),
      airStrikeId: hitMeta?.airStrikeId ?? null,
      minesPlaced: enemy.minesPlaced || 0,
      kamikazeChargingClose: enemy.enemyClass === EnemyClass.KAMIKAZE && distToPlayer <= TILE_SIZE * 5.5,
      howitzerBarrages: enemy.howitzerBarrages || 0,
      stealthCamouflaged: enemy.enemyClass === EnemyClass.STEALTH && Math.hypot(enemy.targetDirX || 0, enemy.targetDirZ || 0) <= 0.05,
      // The kill counts while the player sits inside the jammer's APS / ATGM disruption bubble.
      jammerPulsing:
        enemy.enemyClass === EnemyClass.JAMMER && distToPlayer <= JAMMER_ECM.SYSTEM_RADIUS_CELLS * TILE_SIZE,
      bossOverloaded: Boolean(enemy.titanOverload),
    });
    const unitClass = String(enemy.enemyClass || 'hostile').toUpperCase();
    const unitName = t(
      enemy.name ||
      TANK_CONFIGS[enemy.enemyClass]?.name ||
      SECTOR_BOSS_CONFIGS[enemy.enemyClass]?.name ||
      unitClass
    );
    const baseBounty = ENEMY_KILL_CREDITS[enemy.enemyClass] || (enemy.isBoss ? 750 : 75);
    // Extra regular enemies on harder campaign missions share the same reward budget.
    const bounty = engine.profileMode === 'campaign' && !enemy.isBoss
      ? Math.round(baseBounty / getDifficultyConfig(engine.activeMissionDifficulty).enemyCountMult)
      : baseBounty;
    if (engine.addBattleCredits) {
      engine.addBattleCredits(bounty);
    } else {
      engine.playerSave.credits = (engine.playerSave.credits || 0) + bounty;
      engine.creditsEarnedThisMission = (engine.creditsEarnedThisMission || 0) + bounty;
      engine.syncCampaignCredits();
      engine.saveRepo.savePlayerSave(engine.playerSave);
    }
    if (!engine.workshopRun) engine.setStatusBanner(t('+ ${bounty} CREDITS ({unitName})', { bounty, unitName }), 1.8);
    return unitName;
  }

  damageEnemy(enemy, dmg, hitMeta = null) {
    const { engine } = this;
    if (!enemy) return;
    if (enemy.hp <= DURABILITY.ZERO_HP && !engine.enemies.includes(enemy)) return;
    if (enemy.isBoss && enemy.phaseShieldTimer > 0) {
      sound.playObjectHit({ x: enemy.x, z: enemy.z });
      engine.spawnSparks?.(enemy.x, 1.0, enemy.z, 0x38bdf8, 8);
      return;
    }

    const nextHp = enemy.hp - dmg;
    const gate = engine.bossCombat.nextPhaseGate(enemy);
    if (gate) {
      const gateHp = enemy.maxHp * gate.ratio;
      if (nextHp <= gateHp) {
        enemy.hp = Math.min(enemy.hp, gateHp);
        enemy.hullHP = Math.max(0, enemy.hp * 10);
        engine.bossCombat.triggerPhaseTransition(enemy, gate.id);
        return;
      }
    }

    enemy.hp = nextHp;
    enemy.hullHP = Math.max(0, enemy.hp * 10);
    // hitMeta.component: { zone, aspect, cause, forceComponent, amount } — the durability hit.
    if (hitMeta?.component && enemy.hp > DURABILITY.ZERO_HP) applyEnemyDurabilityHit(engine, enemy, hitMeta.component);
    if (enemy.hp <= DURABILITY.ZERO_HP) {
      const idx = engine.enemies.indexOf(enemy);
      if (idx === -1) return;
      enemy._removed = true;
      if (idx !== -1) {
        engine.enemies.splice(idx, 1);
      }
      if (engine.priorityTargetId === enemy.id) {
        engine.priorityTargetId = null;
      }
      engine.clearInfernoDashBeam(enemy);
      engine.sensorContacts.delete(enemy.id);
      const unitName = this.creditKill(enemy, hitMeta);
      if (enemy.isBoss) {
        analyticsManager.trackEvent('boss_defeated', {
          boss_id: enemy.enemyClass,
          sector_id: engine.currentSectorIndex,
        });
      }

      const detonateEnemy = () => {
        if (enemy.rig?.root) engine.entityGroup.remove(enemy.rig.root);
        engine.screenShake = Math.max(engine.screenShake, enemy.isBoss ? 0.9 : 0.35);
        engine.fx.tankDestroyed(enemy.x, enemy.z, { boss: enemy.isBoss });
        engine.wreckController?.spawnTankWreck?.({
          x: enemy.x,
          z: enemy.z,
          yaw: enemy.hullAngle ?? 0,
          enemyClass: enemy.enemyClass,
          isBoss: Boolean(enemy.isBoss),
        });
        sound.playExplosion(enemy.isBoss ? 2.0 : 1.7, { x: enemy.x, z: enemy.z });
        engine.checkAndIgniteForestOnEnemyKill(enemy);
        engine.terrainDestruction?.igniteOilAt?.(enemy.x, enemy.z, enemy.isBoss ? 2.6 : 1.8);
        enemy.contactAbility?.onDestroyed?.(enemy, engine);
        if (enemy.isBoss) {
          engine.powerupsController?.dropBossPowerUps?.(enemy.x, enemy.z);
        }
      };

      // The scenario decides the outcome; a win on this kill explodes it during the victory shot.
      if (engine.scenarioHost.enemyKilled(enemy, detonateEnemy)) return;
      if (engine.waveState) {
        engine.waveDirector.enemyDestroyed(enemy, unitName);
        return;
      }
      const sector = SECTORS[engine.currentSectorIndex];
      const hasPendingBossStage =
        enemy.isBoss &&
        Array.isArray(sector?.bossSequence) &&
        engine.bossStageIndex + 1 < sector.bossSequence.length &&
        !engine.enemies.some((u) => u.isBoss);
      if (hasPendingBossStage && engine.enemiesRemainingToSpawn === 0 && engine.enemies.length === 0) {
        engine.enemySpawner.spawnBossStage(engine.bossStageIndex + 1);
        engine.saveProgress();
        return;
      }
      if (enemy.isBoss) {
        const msg =
          engine.activeMapRules?.victoryOnEnemyBaseDestroyed && engine.enemyBaseAlive
            ? t('{unitName} DESTROYED! DESTROY THE ENEMY COMMAND CORE!', { unitName: unitName.toUpperCase() })
            : t('{unitName} DESTROYED! ELIMINATE REMAINING ESCORT!', { unitName: unitName.toUpperCase() });
        engine.setStatusBanner(msg, 3.2);
      }
      engine.powerupsController?.checkEnemyBaseClearAirDrop?.();
    } else if (!engine.inSmoke && !engine.isSegmentInSmoke(enemy.x, enemy.z, engine.playerX, engine.playerZ)) {
      enemy.alertTarget = { x: engine.playerX, z: engine.playerZ };
      enemy.alertTimer = ENEMY_VISIBILITY.MEMORY_DURATION_SEC;
      enemy.aiTimer = 0;
      if (enemy.radioCooldown <= 0) {
        engine.broadcastPlayerLocationFrom(enemy, engine.playerX, engine.playerZ);
      }
    }
  }
}

