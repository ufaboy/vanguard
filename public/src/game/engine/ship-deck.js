import { Group } from 'three';
import { TILE_SIZE as CELL, GRID_SIZE } from '../levels.js';
import { TANK_HIT_RADIUS, TANK_RIDE_HEIGHT } from '../constants.js';
import { DECK_TYPES, SHIP_RULES, validShipId } from '../vehicles/ships.js';
import { isTilePassable } from '../terrains/layers.js';
import { CONTAINER_COLORS } from '../terrains/tactical-models.js';
import { disposeOwned } from '../render/dispose.js';
import { gap, overlaps, eachCell } from './ship-movement.js';
import { getEnemyHullTurnRate, stepAngleTowards } from '../../sim/ai.js';

const deg = Math.PI / 180;
const RAMP_SPEED_FACTOR = .55;
const ACCELERATION_SECONDS = .45;
const valid = p => p && Number.isFinite(p.row) && Number.isFinite(p.col) &&
  Math.min(p.row,p.col) >= 0 && Math.max(p.row,p.col) < GRID_SIZE &&
  (p.rotation === undefined || Number.isFinite(p.rotation));
const fits = (body, width, length) => {
  const c = Math.abs(Math.cos(body.yaw)), s = Math.abs(Math.sin(body.yaw));
  return Math.abs(body.x)+c*body.halfWidth+s*body.halfLength <= width/2 &&
    Math.abs(body.z)+s*body.halfWidth+c*body.halfLength <= length/2;
};

function makeModel(factory, o) {
  switch (o.kind) {
    case 'CONTAINER': {
      // Draw without replacement so even small loads have distinct colors.
      const colors = o.ship.remainingContainerColors ??= [];
      if (!colors.length) colors.push(...CONTAINER_COLORS.keys());
      const [index] = colors.splice(Math.floor(Math.random() * colors.length), 1);
      return factory.createContainerBlock(index, 'ns', 2);
    }
    case 'BOXES': return factory.createBoxesBlock();
    case 'BARREL': return factory.createBarrelBlock();
    case 'WATER_TOWER': return factory.createWaterTowerBlock();
    case 'TANK': o.rig = factory.createEnemyTank(o.tankType); break;
    case 'TURRET': o.rig = factory.createDefenseTurretRig('CANNON'); break;
  }
  if (o.rig.hpBarBg) o.rig.hpBarBg.visible = false;
  if (o.rig.hpBarFill) o.rig.hpBarFill.visible = false;
  if (o.stats) o.rig.root.position.y = TANK_RIDE_HEIGHT;
  return o.rig.root;
}

export class ShipDeck {
  constructor(fleet) {
    this.fleet = fleet;
    this.landed = [];
    this.items = new Map();
  }

  get pendingTanks() {
    let count = 0;
    for (const o of this.items.values()) {
      if (o.stats && o.hp && o.faction === 'ENEMY') count++;
    }
    return count;
  }

  clear() {
    for (const o of this.items.values()) this.drop(o);
  }

  clearShip(ship) {
    for (const o of [...ship.cargo]) this.drop(o);
  }

  drop(o) {
    this.items.delete(o.id);
    if (o.groundWreck) this.fleet.engine.wreckController.removeWreck(o.groundWreck);
    else this.detach(o);
  }

  detach(o) {
    const list = o.ship?.cargo ?? this.landed;
    list.splice(list.indexOf(o),1);
    this.fleet.engine.modelFactory.shipModels.clipBridge(o.mesh,null);
    o.mesh.removeFromParent();
    disposeOwned(o.mesh);
  }

  get(id) {
    const obj = this.items.get(id);
    return obj ? this.snapshot(obj) : null;
  }

  snapshot(o) {
    return Object.freeze({ id: o.id, kind: o.kind, shipId: o.ship?.id ?? null,
      faction: o.faction, hp: o.hp, maxHp: o.maxHp, effects: Object.freeze({ ...o.effects }),
      x: o.ship ? o.local.x/CELL : null, z: o.ship ? o.local.z/CELL : null,
      row: o.z/CELL+(GRID_SIZE-1)/2, col: o.x/CELL+(GRID_SIZE-1)/2,
      rotation: (o.ship ? o.local.yaw : o.yaw)/deg, wreck: o.hp === 0 });
  }

  place(shipId, entry, replace = null) {
    const ship = this.fleet.active(shipId);
    if (!ship?.deck || !entry || !Object.hasOwn(DECK_TYPES,entry.kind)) return false;
    const { id, kind, x, z, rotation = 0, tankType = 'standard', faction } = entry;
    const old = this.items.get(replace);
    if (replace !== null && (old?.ship !== ship || !old.hp)) return false;
    if (!validShipId(id) || ['bow','aft'].includes(id) || (this.items.has(id) && old?.id !== id) ||
        ![x,z,rotation].every(Number.isFinite) ||
        (faction !== undefined && !['NEUTRAL','ALLY','ENEMY'].includes(faction)) ||
        (kind === 'TANK' && !DECK_TYPES.TANK.types.includes(tankType))) return false;
    const spec = DECK_TYPES[kind], deck = ship.spec.deck;
    const scale = CELL*ship.spec.lengthCells/ship.spec.metres;
    const local = { x: x*CELL, z: z*CELL, yaw: rotation*deg,
      halfWidth: spec.width*CELL/2, halfLength: spec.length*CELL/2 };
    if (!fits(local,deck.width*scale,deck.length*scale) ||
        ship.cargo.some(o => o !== old && overlaps(o.local,local))) return false;
    const { engine } = this.fleet;
    const stats = kind === 'TANK' ? engine.getEnemyLoadoutStats(tankType) : null;
    const hp = stats?.maxHP ?? spec.hp;
    const o = { ...local, local, id, kind, ship, stats, tankType, hp, maxHp: hp,
      armor: stats?.armor ?? spec.armor ?? 0, faction: faction ?? ship.faction, override: faction,
      effects: { emp: 0, stun: 0, fire: 0 }, angle: 0, cooldown: 0, mesh: new Group() };
    o.mesh.add(makeModel(engine.modelFactory,o));
    o.mesh.position.set(local.x,0,local.z);
    o.mesh.rotation.y = local.yaw;
    if (old) this.drop(old);
    ship.deck.add(o.mesh);
    ship.cargo.push(o);
    this.items.set(id,o);
    this.sync(ship);
    return true;
  }

  remove(shipId,id) {
    const o = this.items.get(id);
    if (!o?.ship || o.ship.id !== shipId || !o.ship.hp) return false;
    this.drop(o);
    return true;
  }

  sync(ship) {
    if (!ship.cargo.length) return;
    ship.deck.updateWorldMatrix(true,false);
    for (const o of ship.cargo) {
      const pos = o.mesh.position.clone().applyMatrix4(ship.deck.matrixWorld);
      o.x = pos.x;
      o.z = pos.z;
      o.y = pos.y;
      o.yaw = ship.yaw + o.local.yaw;
    }
  }

  free(o, pose, ignoreShip = null) {
    const { engine } = this.fleet;
    return !eachCell(pose,(r,c) => !engine.grid[r]?.[c] ||
        !isTilePassable(engine.grid[r][c].type,o.stats?.canCrossWater)) &&
      !engine.ships.some(s => s !== ignoreShip && overlaps(s,pose)) &&
      !this.landed.some(b => b !== o && (overlaps(b,pose) || (b.landing && overlaps(b.landing,pose)))) &&
      gap(pose,engine.playerX,engine.playerZ) >= TANK_HIT_RADIUS.PLAYER &&
      !engine.enemies.some(e => e.hp > 0 && gap(pose,e.x,e.z) < (e.hitRadius ?? TANK_HIT_RADIUS.DEFAULT)) &&
      !engine.defenseTurrets?.some(t => t.alive && gap(pose,t.x,t.z) < t.radius);
  }

  unload(shipId,id,cell) {
    const o = this.items.get(id);
    if (!o?.ship || o.ship.id !== shipId || !o.ship.hp || !o.hp || !valid(cell)) return false;
    const { engine } = this.fleet;
    const pose = { ...o, ...engine.gridToWorld(cell.row,cell.col), yaw: (cell.rotation ?? o.yaw/deg)*deg };
    if (!Number.isFinite(pose.yaw) || !this.free(o,pose)) return false;
    engine.modelFactory.shipModels.clipBridge(o.mesh,null);
    o.ship.cargo.splice(o.ship.cargo.indexOf(o),1);
    o.ship = null;
    this.landed.push(o);
    engine.entityGroup.add(o.mesh);
    if (o.stats) {
      // Keep the hitbox and hull together while the tank rolls off the deck.
      const { x, z, yaw, halfWidth, halfLength } = pose;
      o.landing = { x, z, yaw, halfWidth, halfLength, deckY: o.y,
        rampLength: Math.min(2*CELL,Math.hypot(x-o.x,z-o.z)) };
      this.position(o,o,o.y);
      engine.physics.driveGear(o.rig,o,o.x,o.z,o.yaw);
    } else this.position(o,pose);
    return true;
  }

  drive(o,dt) {
    const { engine } = this.fleet;
    const ramp = o.landing;
    const target = ramp ?? o.target;
    const dx = target.x-o.x, dz = target.z-o.z;
    const distance = Math.hypot(dx,dz);
    const heading = distance ? Math.atan2(dx,dz) : target.yaw;
    const yaw = stepAngleTowards(o.yaw,heading,getEnemyHullTurnRate(o)*dt);
    const limit = o.stats.moveSpeed*CELL*(ramp ? RAMP_SPEED_FACTOR : 1);
    const acceleration = limit/ACCELERATION_SECONDS;
    const speed = yaw === heading ? Math.min(limit,(o.driveSpeed ?? 0)+acceleration*dt,
      Math.sqrt(2*acceleration*distance)) : 0;
    const step = Math.min(distance,speed*dt);
    const x = step === distance ? target.x : o.x+dx*step/distance;
    const z = step === distance ? target.z : o.z+dz*step/distance;
    // The deck and ramp span impassable water. Check the reserved exit instead.
    if (step && !this.free(o,ramp ?? { ...o,x,z,yaw })) {
      o.driveSpeed = 0;
      return;
    }
    o.driveSpeed = step === distance ? 0 : speed;
    let height;
    if (ramp) {
      const ground = engine.getGroundHeightAt(target.x,target.z);
      const fraction = ramp.rampLength ? Math.min(1,(distance-step)/ramp.rampLength) : 0;
      height = ground+(ramp.deckY-ground)*fraction;
    }
    this.position(o,{ x,z,yaw },height);
    engine.physics.driveGear(o.rig,o,x,z,yaw);
    if (step === distance) {
      if (!ramp) o.target = null;
      else if (yaw === ramp.yaw) o.landing = null;
    }
  }

  position(o,{ x,z,yaw },height = this.fleet.engine.getGroundHeightAt(x,z)) {
    Object.assign(o,{ x,z,yaw, y: height });
    o.mesh.position.set(x,o.y,z);
    o.mesh.rotation.y = yaw;
  }

  releaseTank(id, { patrolRoute = [] } = {}) {
    const o = this.items.get(id);
    if (!o?.stats || !o.hp || o.ship || o.landing || o.faction !== 'ENEMY' ||
        !Array.isArray(patrolRoute) || !patrolRoute.every(valid)) return null;
    const { engine } = this.fleet;
    const enemy = engine.createEnemyAt(o.tankType, o.x, o.z, false);
    if (!enemy) return null;
    // Navigation uses integer cell keys even when the ramp lies between cells.
    enemy.campaignPatrolRoute = patrolRoute.map(({ row, col }) => ({
      row: Math.min(GRID_SIZE - 1, Math.round(row)),
      col: Math.min(GRID_SIZE - 1, Math.round(col)),
    }));
    enemy.hp = o.hp;
    enemy.hullHP = enemy.maxHullHP * o.hp / o.maxHp;
    enemy.hullAngle = enemy.hullYaw = o.yaw;
    enemy.turretAngle = enemy.turretYaw = o.yaw + o.angle;
    enemy.fireCooldown = o.cooldown;
    enemy.empTimer = Math.max(o.effects.emp, o.effects.stun);
    enemy.deckFire = o.effects.fire;
    enemy.rig.hull.rotation.y = o.yaw;
    engine.syncEnemyTurretVisuals(enemy, 0);
    engine.scenarioHost.landingSpawns++;
    this.drop(o);
    return engine.scenarioHost.handle(enemy);
  }

  creditLoss(o) {
    if (!o.stats || o.faction !== 'ENEMY' || o.credited) return;
    o.credited = true;
    const { engine } = this.fleet;
    engine.scenarioHost.landingSpawns++;
    o.enemyClass = o.tankType;
    engine.enemyCombat.creditKill(o);
    engine.scenarioHost.enemyKilled(o, () => {});
  }

  move(id,cell) {
    const o = this.items.get(id);
    if (!o?.stats || o.ship || !o.hp || !valid(cell)) return false;
    const target = this.fleet.engine.gridToWorld(cell.row,cell.col);
    if (target.x === o.x && target.z === o.z) {
      o.target = null;
      return true;
    }
    const yaw = Math.atan2(target.x-o.x,target.z-o.z);
    if (!this.free(o,{ ...o,...target,yaw })) return false;
    o.target = target;
    return true;
  }

  wreck(o) {
    this.creditLoss(o);
    if (!o.ship && o.stats) {
      // Only the visible ground wreck should block movement or be crushed.
      const { engine } = this.fleet;
      const { x, z, yaw, tankType } = o;
      engine.fx.tankDestroyed(x,z,{ boss: false });
      this.detach(o);
      o.groundWreck = engine.wreckController.spawnTankWreck({ x, z, yaw, enemyClass: tankType });
      o.remaining = SHIP_RULES.wreckLifetime;
      o.rig = null;
      if (!o.groundWreck) this.items.delete(o.id);
      return;
    }
    this.fleet.engine.modelFactory.shipModels.clipBridge(o.mesh,null);
    const wreck = this.fleet.engine.wreckController.createWreckMesh();
    o.remaining = SHIP_RULES.wreckLifetime;
    o.smoke = 0;
    if (wreck) {
      disposeOwned(o.mesh);
      o.mesh.clear();
      o.mesh.add(wreck);
    } else o.mesh.scale.y = .3;
    o.rig = null;
  }

  update(dt) {
    const { engine, damage, combat } = this.fleet;
    for (const o of this.items.values()) {
      if (o.ship && (!o.ship.hp || !o.ship.inside)) continue;
      if (o.hp) {
        damage.tick(o,dt);
        if (!o.hp) continue;
      }
      if (o.groundWreck) {
        o.remaining -= dt;
        if (o.remaining <= 0 || !o.groundWreck.mesh.parent) this.drop(o);
        continue;
      }
      if (!o.hp) {
        o.smoke -= dt;
        if (o.smoke <= 0 && (o.ship?.mesh ?? o.mesh).visible) {
          engine.fx.damageSmoke(o.x,o.y+.4,o.z);
          o.smoke = .5;
        }
        o.remaining -= dt;
        if (o.remaining <= 0) this.drop(o);
        else if (o.remaining < 1) o.mesh.scale.setScalar(o.remaining);
        continue;
      }
      if (!o.ship) {
        o.mesh.visible = !engine.hardMode || engine.enemyAi.hasPlayerLineOfSight(o) ||
          engine.enemyAi.isWorldPointRevealedByRadar(o.x,o.z);
        if (o.landing || o.target) {
          if (combat.disabled(o)) o.driveSpeed = 0;
          else this.drive(o,dt);
          if (o.landing) continue;
        }
      }
      if (o.rig && !combat.disabled(o) && !(o.ship && combat.disabled(o.ship))) combat.attack(o,dt);
    }
  }
}
