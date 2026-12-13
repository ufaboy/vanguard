import { GRID_SIZE, TILE_SIZE as CELL } from '../levels.js';
import { TANK_HIT_RADIUS } from '../constants.js';
import { SHIP_RULES } from '../vehicles/ships.js';
import { TileType } from '../terrains/surfaces.js';

const HALF = GRID_SIZE * CELL / 2;
const EPS = 1e-6;
const waterline = { x: 0, z: 0, yaw: 0, halfWidth: HALF, halfLength: HALF };

export function localPoint(body, x, z) {
  const c = Math.cos(body.yaw), s = Math.sin(body.yaw);
  return { x: body.x + x * c + z * s, z: body.z + z * c - x * s };
}

export function gap(body, x, z) {
  const dx = x - body.x, dz = z - body.z;
  const c = Math.cos(body.yaw), s = Math.sin(body.yaw);
  return Math.hypot(Math.max(0, Math.abs(dx*c - dz*s) - body.halfWidth),
    Math.max(0, Math.abs(dx*s + dz*c) - body.halfLength));
}

// Separating axes of both rectangles. Adjacent cells can share an edge.
function separated(a, b) {
  const c = Math.cos(a.yaw), s = Math.sin(a.yaw);
  const u = Math.abs(Math.cos(a.yaw - b.yaw)), v = Math.abs(Math.sin(a.yaw - b.yaw));
  const dx = b.x - a.x, dz = b.z - a.z;
  return Math.abs(dx*c - dz*s) + EPS >= a.halfWidth + u*b.halfWidth + v*b.halfLength ||
    Math.abs(dx*s + dz*c) + EPS >= a.halfLength + v*b.halfWidth + u*b.halfLength;
}

export function overlaps(a, b) {
  return !separated(a, b) && !separated(b, a);
}

export function onMap(body) {
  return overlaps(body, waterline);
}

export function eachCell(body, visit) {
  const c = Math.abs(Math.cos(body.yaw)), s = Math.abs(Math.sin(body.yaw));
  const w = body.halfWidth*c + body.halfLength*s, h = body.halfLength*c + body.halfWidth*s;
  const tile = { yaw: 0, halfWidth: CELL/2, halfLength: CELL/2 };
  const index = v => Math.floor((v + HALF)/CELL);
  for (let row = index(body.z-h); row <= index(body.z+h); row++) {
    tile.z = (row+0.5)*CELL-HALF;
    for (let col = index(body.x-w); col <= index(body.x+w); col++) {
      tile.x = (col+0.5)*CELL-HALF;
      if (overlaps(body, tile) && visit(row, col, tile)) return true;
    }
  }
  return false;
}

export function isBridge(cell) {
  return cell && (cell.type === TileType.BRIDGE || cell.railBridge || cell.type === TileType.RAIL_BRIDGE);
}

export function navigable(fleet, ship, pose, boundary) {
  const { engine } = fleet;
  if (fleet.deck.landed.some(o => overlaps(o,pose) && !(o.hp && o.stats?.canCrossWater))) return false;
  if (engine.ships.some(other => other !== ship && overlaps(other, pose))) return false;
  return !eachCell(pose, (r, c) => {
    const cell = engine.grid[r]?.[c];
    if (!cell) return !boundary;
    if (isBridge(cell)) {
      return ship.kind !== 'BARGE';
    }
    return cell.type !== TileType.DEEP_WATER;
  });
}

// Stage every displacement before committing any of them. A pinned tank pauses the convoy.
function displace(fleet, ship, pose, probe = false) {
  const { engine, deck } = fleet;
  const tanks = engine.enemies.filter(e => e.hp > 0).map(e => ({ unit: e, x: e.x, z: e.z,
    radius: e.hitRadius ?? TANK_HIT_RADIUS.DEFAULT, amphibious: e.stats.canCrossWater }));
  if (!engine.playerDeathState) tanks.push({ x: engine.playerX, z: engine.playerZ,
    radius: TANK_HIT_RADIUS.PLAYER, amphibious: engine.playerStats?.canCrossWater });
  for (const o of deck.landed) {
    if (o.hp && o.stats?.canCrossWater) tanks.push({ cargo: o, x: o.x, z: o.z,
      radius: Math.hypot(o.halfWidth,o.halfLength), amphibious: true });
  }
  for (const t of tanks) {
    if (t.cargo ? !overlaps(t.cargo,pose) : gap(pose,t.x,t.z) >= t.radius) continue;
    const cell = engine.worldToGrid(t.x,t.z);
    if (isBridge(engine.grid[cell.row]?.[cell.col])) continue;
    const dx = t.x - pose.x, dz = t.z - pose.z;
    const c = Math.cos(pose.yaw), s = Math.sin(pose.yaw);
    const x = dx*c - dz*s, z = dx*s + dz*c;
    const w = pose.halfWidth + t.radius + .005, h = pose.halfLength + t.radius + .005;
    const candidates = [localPoint(pose, Math.sign(x || 1)*w, z), localPoint(pose, x, Math.sign(z || 1)*h)];
    const dist = p => Math.hypot(p.x-t.x,p.z-t.z);
    const point = candidates.sort((a,b) => dist(a)-dist(b)).find(p =>
      dist(p) < CELL && (t.cargo ? deck.free(t.cargo,{ ...t.cargo,...p },ship) :
        !engine.physics.checkTankWallCollision(p.x,p.z,t.radius,t.amphibious,ship)) &&
      !tanks.some(o => o !== t && Math.hypot(p.x-o.x,p.z-o.z) < t.radius+o.radius));
    if (!point) return false;
    Object.assign(t, point, { moved: true });
  }
  for (const t of tanks) {
    if (probe || !t.moved) continue;
    if (t.cargo) {
      deck.position(t.cargo,{ ...t, yaw: t.cargo.yaw });
      continue;
    }
    if (t.unit) Object.assign(t.unit, { x: t.x, z: t.z });
    else { engine.playerX = t.x; engine.playerZ = t.z; }
    const root = (t.unit?.rig ?? engine.playerRig)?.root;
    if (root) { root.position.x = t.x; root.position.z = t.z; }
  }
  return true;
}

function followPoint(ship, leader) {
  let remaining = leader.halfLength + ship.halfLength + SHIP_RULES.convoyGapCells*CELL;
  let last = leader;
  for (let i = leader.trail.length-1; i >= 0; i--) {
    const p = leader.trail[i], dist = Math.hypot(p.x-last.x,p.z-last.z);
    if (dist >= remaining) return { x: last.x+(p.x-last.x)*remaining/dist, z: last.z+(p.z-last.z)*remaining/dist };
    remaining -= dist;
    last = p;
  }
  return localPoint(last, 0, remaining);
}

export class ShipMovement {
  constructor(fleet) { this.fleet = fleet; }

  step(ship, dt) {
    const { spec, motion } = ship;
    if (!motion && !ship.speed) return;
    let goal = motion?.points?.[motion.index];
    if (motion?.mode === 'FOLLOW') {
      const leader = this.fleet.active(motion.leader);
      if (!leader) {
        this.fleet.stop(ship.id);
        this.fleet.event(ship, 'leaderLost', { leaderId: motion.leader });
        return;
      }
      goal = followPoint(ship, leader);
    }
    const dx = goal ? goal.x-ship.x : 0, dz = goal ? goal.z-ship.z : 0;
    const distance = Math.hypot(dx,dz);
    const next = motion?.points?.[motion.index+1] ?? (motion?.mode === 'PATROL' ? motion.points[0] : null);
    // A return leg needs a full stop at the waypoint, including on a looping patrol.
    const passing = next && dx*(next.x-goal.x) + dz*(next.z-goal.z) >= 0;
    if (goal && distance <= (passing ? CELL*.45 : .08)) {
      if (next) {
        if (!passing) ship.speed = 0;
        motion.index = (motion.index+1) % motion.points.length;
      } else {
        ship.speed = 0;
        ship.state = 'IDLE';
        if (motion.mode !== 'FOLLOW') {
          ship.motion = null;
          this.fleet.event(ship, 'arrived');
        }
      }
      return;
    }
    // Back toward targets within 45 degrees of the stern. Keep that choice until
    // the target moves abeam so a moving waypoint cannot flip direction every frame.
    let diff = goal ? Math.atan2(-dx,-dz)-ship.yaw : 0;
    const reverse = goal && Math.cos(diff) < (motion.reverse ? 0 : -Math.SQRT1_2);
    if (motion) motion.reverse = reverse;
    if (reverse) diff += Math.PI;
    const angle = Math.atan2(Math.sin(diff),Math.cos(diff));
    const limit = spec.turnRate*dt;
    const yaw = ship.yaw + Math.max(-limit,Math.min(limit,angle));
    const cruise = spec.speed*CELL*Math.max(.08,Math.cos(angle));
    const braking = spec.braking*CELL;
    const magnitude = !goal ? 0 : passing ? cruise : Math.min(cruise,Math.sqrt(2*braking*distance));
    const wanted = reverse ? -magnitude : magnitude;
    // Brake to a standstill before applying thrust in the opposite direction.
    const target = ship.speed * wanted < 0 ? 0 : wanted;
    const change = (Math.abs(target) < Math.abs(ship.speed) ? braking : spec.acceleration*CELL)*dt;
    const speed = ship.speed + Math.max(-change,Math.min(change,target-ship.speed));
    const pose = { ...localPoint(ship,0,-speed*dt), yaw, halfWidth: ship.halfWidth, halfLength: ship.halfLength };
    const boundary = !ship.inside || motion?.exit || ship.entering;
    // Recheck the actual obstruction before restarting at a smaller acceleration step.
    const blocked = motion?.obstruction;
    if (blocked && Math.abs(blocked.angle-angle) < .01 &&
        (!navigable(this.fleet,ship,blocked.pose,boundary) || !displace(this.fleet,ship,blocked.pose,true))) return;
    if (!navigable(this.fleet, ship, pose, boundary) || !displace(this.fleet, ship, pose)) {
      ship.speed = 0;
      if (!motion) { ship.state = 'IDLE'; return; }
      // An obstacle hit while coasting in the old direction must not pin a reversing ship.
      if (speed * wanted < 0) return;
      motion.obstruction = { pose, angle };
      if (ship.state !== 'BLOCKED') {
        ship.state = 'BLOCKED';
        this.fleet.event(ship,'blocked');
      }
      return;
    }
    const resumed = ship.state === 'BLOCKED';
    if (resumed) motion.obstruction = null;
    const previous = ship.trail.at(-1);
    // While backing, old positions lie ahead of the bow. An empty trail makes
    // followers aim behind the current stern until the leader moves forward again.
    if (speed < 0) {
      ship.trail.length = 0;
    } else if (!previous || Math.hypot(ship.x-previous.x,ship.z-previous.z) > .25) {
      ship.trail.push({ x: ship.x, z: ship.z, yaw: ship.yaw });
      if (ship.trail.length > 160) ship.trail.shift();
    }
    Object.assign(ship,pose,{ speed, state: motion ? 'MOVING' : speed ? 'STOPPING' : 'IDLE' });
    if (ship.entering && navigable(this.fleet,ship,ship,false)) ship.entering = false;
    if (resumed) this.fleet.event(ship,'unblocked');
    if (!ship.inside && onMap(ship)) {
      ship.inside = true;
      this.fleet.event(ship,'entered');
    } else if (ship.inside && !onMap(ship)) this.fleet.remove(ship,'exited');
  }
}
