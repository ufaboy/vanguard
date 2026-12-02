import { normalizeAngleSigned, stepAngleTowards } from '../../sim/ai.js';
import { isAutonomous } from '../../sim/behavior/index.js';
import { fireAbilityWeapon, performAbilitySpecial } from '../abilities/index.js';
import { ENEMY_VISIBILITY, TANK_RIDE_HEIGHT } from '../constants.js';
import { TILE_SIZE } from '../levels.js';
import { AIRCRAFT_CONFIGS } from '../vehicles/aircraft.js';
import { TRAIN_FACTIONS } from '../vehicles/trains.js';

/**
 * Scenario director: scripted control of enemy tanks for staged scenes (the showcase reel now,
 * campaign intros later). Run it from the engine's `onBeforeStep` hook; it executes in the same
 * frame, before the player and enemy updates.
 *
 * Actors are enemy tanks in the `actor` behavior mode (sim/behavior/modes.js): they make no
 * decisions of their own. The director moves them with the steering helpers, which stop at walls
 * the way a driving tank does (sandbags only give way to a boss or a dozer blade); a scene may
 * also write position and angles directly, with no checks, to stage a tank. Weapons fire through
 * the real mechanics. The engine keeps the passive world running for them: collision,
 * damage and death, mines and fire, boss HP phases.
 *
 * - Movement and aim helpers act only on actors, so a tank handed back to its own AI with
 *   `setBehavior(actor, 'default')` is never fought over.
 * - `fire`, `special`, `barrage` and `missileSalvo` work on any live tank: a scene may also
 *   force a shot from a tank that otherwise fights on its own.
 */
export class ScenarioDirector {
  constructor(engine) {
    this.engine = engine;
    this.actors = {};
    this.eventsFired = new Set();
  }

  /** Forgets the actors and fired events of the previous scene. */
  resetScenario() {
    this.actors = {};
    this.eventsFired.clear();
  }

  /** Runs `fn` the first time `key` is seen in the current scene. */
  once(key, fn) {
    if (this.eventsFired.has(key)) return;
    this.eventsFired.add(key);
    fn();
  }

  cellToWorld(row, col) {
    return this.engine.gridToWorld(row, col);
  }

  isLive(tank) {
    return Boolean(tank) && tank.hp > 0 && !tank._removed;
  }

  /** A live tank in the actor mode, so movement and aim helpers may drive it. */
  isPuppet(tank) {
    return this.isLive(tank) && !isAutonomous(tank);
  }

  placePlayer(row, col, hullAngle = 0, turretAngle = hullAngle) {
    const { engine } = this;
    const pos = this.cellToWorld(row, col);
    engine.playerX = pos.x;
    engine.playerZ = pos.z;
    engine.playerVx = 0;
    engine.playerVz = 0;
    engine.touchMoveX = 0;
    engine.touchMoveY = 0;
    engine.playerHullAngle = hullAngle;
    engine.playerTurretAngle = turretAngle;
    engine.camCurrentLook.set(pos.x, 0, pos.z);
    engine.aimWorld.set(pos.x + Math.sin(turretAngle) * 12, 0, pos.z + Math.cos(turretAngle) * 12);
    if (engine.playerRig) {
      engine.playerRig.root.position.set(pos.x, TANK_RIDE_HEIGHT, pos.z);
      engine.playerRig.hull.rotation.y = hullAngle;
      engine.playerRig.turret.rotation.y = turretAngle;
    }
  }

  /**
   * Spawns an enemy at a cell and registers it under `key` in `this.actors`.
   * `behavior` is its behavior mode (`actor` by default; `default` spawns a tank that fights on
   * its own from the start). `worldSpeed` overrides the actor's travel speed in world units per
   * second; `fireDelay` is the time to its first auto-fire shot.
   */
  spawnActor(key, enemyClass, row, col, {
    hullAngle = 0,
    turretAngle = hullAngle,
    hp = null,
    isBoss = false,
    behavior = 'actor',
    worldSpeed = null,
    fireDelay = 1.0,
  } = {}) {
    const { engine } = this;
    const pos = this.cellToWorld(row, col);
    const tank = engine.createEnemyAt(enemyClass, pos.x, pos.z, isBoss, null, { behavior });
    if (!tank) return null;
    tank.scenario = { fireTimer: fireDelay, routeIdx: 0, worldSpeed };
    tank.hullAngle = hullAngle;
    tank.turretAngle = turretAngle;
    if (hp !== null) {
      tank.hp = hp;
      tank.maxHp = hp;
    }
    if (isBoss) {
      engine.bossActive = true;
      engine.bossUnit = tank;
    }
    this.actors[key] = tank;
    return tank;
  }

  /** Hands a tank to its own AI (`default`) or back to the director (`actor`). */
  setBehavior(tank, mode, options) {
    if (!this.isLive(tank)) return;
    this.engine.setEnemyBehavior(tank, mode, options);
  }

  /**
   * Drives an actor straight towards a cell (fractional rows / columns are fine, e.g. to run a
   * boss between two rows). Like a driving tank it crushes boxes and barrels in its way (a boss
   * also bricks), and walls, water (unless it can cross it) and sandbags (unless it can crush
   * them) stop it, sliding along the free axis; a blocked route is the scene's to fix.
   * @returns {boolean} true once it is there
   */
  steerActor(actor, targetRow, targetCol, dt, speedScale = 1.0) {
    if (!this.isPuppet(actor)) return false;
    const { engine } = this;
    const target = this.cellToWorld(targetRow, targetCol);
    const dx = target.x - actor.x;
    const dz = target.z - actor.z;
    const dist = Math.hypot(dx, dz);
    if (dist < 0.25) return true;
    const desiredHull = Math.atan2(dx, dz);
    actor.hullAngle = stepAngleTowards(actor.hullAngle, desiredHull, 4.0 * dt);
    const moveSpeed = actor.scenario?.worldSpeed ?? (actor.stats?.moveSpeed ?? 2.2) * TILE_SIZE * speedScale;
    const step = Math.min(dist, moveSpeed * dt);
    const radius = actor.isBoss ? 1.12 : 0.72;
    const canCrossWater = Boolean(actor.stats?.canCrossWater);
    const canCrushSandbags = Boolean(actor.isBoss || actor.loadout?.optionalEquipment?.includes('DOZER_BLADE'));
    const blocked = (x, z) => {
      engine.enemyCombat.crushBoxObstacles(x, z, radius, false);
      if (actor.isBoss) engine.crushBossObstacles(x, z, radius);
      return engine.checkTankWallCollision(x, z, radius, canCrossWater, canCrushSandbags);
    };
    const nextX = actor.x + (dx / dist) * step;
    const nextZ = actor.z + (dz / dist) * step;
    if (!blocked(nextX, actor.z)) actor.x = nextX;
    if (!this.isLive(actor)) return false;
    if (!blocked(actor.x, nextZ)) actor.z = nextZ;
    return false;
  }

  /** Drives an actor along `[[row, col], ...]`. @returns {boolean} true once the last cell is reached */
  followActorRoute(actor, waypoints, dt, speedScale = 1.0) {
    if (!this.isPuppet(actor) || !waypoints?.length) return false;
    const idx = Math.min(actor.scenario.routeIdx || 0, waypoints.length - 1);
    const [r, c] = waypoints[idx];
    const reached = this.steerActor(actor, r, c, dt, speedScale);
    if (reached && idx < waypoints.length - 1) {
      actor.scenario.routeIdx = idx + 1;
    }
    return reached && idx === waypoints.length - 1;
  }

  canTankSeePlayer(tank) {
    const { engine } = this;
    return (
      !engine.inSmoke &&
      (!engine.inForest ||
        Math.hypot(engine.playerX - tank.x, engine.playerZ - tank.z) <= ENEMY_VISIBILITY.FOREST_SIGHT_RADIUS) &&
      engine.hasLineOfSight(tank.x, tank.z, engine.playerX, engine.playerZ)
    );
  }

  /**
   * Turns an actor's turret towards the player while it has line of sight and fires every
   * `intervalSec` (shots are held while the player is hidden).
   */
  aimAndAutoFireActor(actor, intervalSec, dt, { homing = false, spread = 0.5 } = {}) {
    if (!this.isPuppet(actor)) return;
    const { engine } = this;
    const canSeePlayer = this.canTankSeePlayer(actor);
    const desired = canSeePlayer
      ? Math.atan2(engine.playerX - actor.x, engine.playerZ - actor.z)
      : actor.hullAngle;
    actor.turretAngle = stepAngleTowards(actor.turretAngle, desired, 3.6 * dt);
    actor.scenario.fireTimer = (actor.scenario.fireTimer ?? intervalSec) - dt;
    if (actor.scenario.fireTimer > 0) return;
    actor.scenario.fireTimer = intervalSec;
    if (!canSeePlayer) return;
    actor.turretAngle = desired + (Math.random() - 0.5) * spread * 0.2;
    this.fire(actor, { homing });
  }

  /**
   * Turns an actor's turret towards a cell and, once lined up, fires at it every `intervalSec`
   * (a wall to breach, a forest to torch with a flamethrower).
   * @returns {boolean} true on the frame a shot left the barrel
   */
  fireAtCell(actor, row, col, intervalSec, dt) {
    if (!this.isPuppet(actor)) return false;
    const target = this.cellToWorld(row, col);
    const desired = Math.atan2(target.x - actor.x, target.z - actor.z);
    actor.turretAngle = stepAngleTowards(actor.turretAngle, desired, 3.6 * dt);
    actor.scenario.fireTimer = (actor.scenario.fireTimer ?? intervalSec) - dt;
    if (actor.scenario.fireTimer > 0) return false;
    if (Math.abs(normalizeAngleSigned(desired - actor.turretAngle)) > 0.12) return false;
    actor.scenario.fireTimer = intervalSec;
    return this.fire(actor, { target: 'terrain' });
  }

  /**
   * Sets the forest within `radiusCells` of a cell on fire. The fire then spreads to the
   * neighbouring trees, burns tanks standing in it and leaves scorched ground (terrains/forest-fire.js).
   */
  igniteForest(row, col, radiusCells = 1) {
    const pos = this.cellToWorld(row, col);
    this.engine.forestFire.igniteAt(pos.x, pos.z, radiusCells * TILE_SIZE);
  }

  /**
   * Fires the tank's main weapon along its current turret angle: an ability weapon (e.g. the
   * flamethrower's stream) through its ability, otherwise the standard gun or missile.
   * `target` tells an ability weapon what it is shooting at ('player' or 'terrain').
   * @returns {boolean} true when a shot left the barrel
   */
  fire(tank, { target = 'player', homing = false } = {}) {
    if (!this.isLive(tank) || tank.armed === false) return false;
    const { engine } = this;
    if (tank.weaponAbility) {
      const distToPlayer = Math.hypot(engine.playerX - tank.x, engine.playerZ - tank.z);
      return fireAbilityWeapon(tank, engine, { target, distToPlayer, aimReady: true, token: true }) > 0;
    }
    tank.fireCooldown = 0;
    engine.enemyCombat.fireEnemyWeapon(tank, { homing });
    return true;
  }

  /** Special action now, through the tank's ability: 'set_mine' | 'build_brick' | 'repair_ally'. */
  special(tank, actionId) {
    if (!this.isLive(tank)) return false;
    return performAbilitySpecial(tank, this.engine, actionId);
  }

  /** Indirect-fire barrage from the tank onto a cell (the shell flies, then hits the splash area). */
  barrage(tank, row, col) {
    if (!this.isLive(tank)) return;
    this.engine.enemyCombat.triggerEnemyArtilleryBarrage(tank, this.cellToWorld(row, col));
  }

  /**
   * Calls in an enemy attack helicopter raid. It flies in from cell (`fromRow`, `fromCol`), which
   * may lie outside the map, to its first hover point (`hoverRow`, `hoverCol`), then runs its own
   * attack cycles (engine/helicopter-controller.js). Without cells it uses the raid defaults.
   * @returns {object|null} the helicopter
   */
  callHelicopter({ fromRow = null, fromCol = null, hoverRow = null, hoverCol = null } = {}) {
    const heli = this.engine.helicopterController.spawnRaid();
    if (!heli) return null;
    if (fromRow !== null && fromCol !== null) {
      const from = this.cellToWorld(fromRow, fromCol);
      heli.x = from.x;
      heli.z = from.z;
    }
    if (hoverRow !== null && hoverCol !== null) {
      const hover = this.cellToWorld(hoverRow, hoverCol);
      heli.targetX = hover.x;
      heli.targetZ = hover.z;
    }
    // Enter at cruise speed with the nose along the new course.
    const cruise = AIRCRAFT_CONFIGS.ATTACK_HELICOPTER.cruiseSpeed;
    heli.yaw = Math.atan2(heli.targetX - heli.x, heli.targetZ - heli.z);
    heli.vx = Math.sin(heli.yaw) * cruise;
    heli.vz = Math.cos(heli.yaw) * cruise;
    return heli;
  }

  /** Enemy helicopters still in the air (crashing ones included until they hit the ground). */
  helicoptersAloft() {
    return this.engine.enemyHelicopters?.length ?? 0;
  }

  /** Takes every train off the map (scenes that must not be crossed by the railway). */
  holdTrains() {
    this.engine.trainController.holdAllTrains();
  }

  /** The first enemy armored train still in the fight (not wrecked, not held offscreen). */
  enemyArmoredTrain() {
    return this.engine.trainController.trains.find(
      (train) => train.isArmored && train.faction === TRAIN_FACTIONS.ENEMY && !train.destroyed && !train.held
    ) ?? null;
  }

  /**
   * Stops a train where it is (`halt`) or sends it on along its track. A train with a wrecked
   * locomotive stays where it is.
   */
  setTrainHalted(train, halt) {
    if (!train || train.destroyed || !train.locomotiveAlive) return;
    train.motion = halt ? 0 : train.direction;
  }

  /** Grid column of the train's locomotive (front of the consist). */
  trainHeadCol(train) {
    const loco = train?.units?.[0];
    if (!loco) return null;
    return this.engine.worldToGrid(loco.x, loco.z)?.col ?? null;
  }

  /** Homing ATGM salvo from a boss at the player (`count` / `spreadRad` default to the engine's). */
  missileSalvo(tank, { count, spreadRad, hit = true } = {}) {
    if (!this.isLive(tank)) return;
    const { engine } = this;
    engine.enemyCombat.fireBossMissileSalvo(
      tank,
      engine.playerX - tank.x,
      engine.playerZ - tank.z,
      hit,
      count,
      spreadRad
    );
  }
}
