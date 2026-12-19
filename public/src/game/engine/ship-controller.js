import { GRID_SIZE, TILE_SIZE as CELL } from '../levels.js';
import { BOSS_APS, TANK_HIT_RADIUS } from '../constants.js';
import { SHIP_CONFIGS, identifyShips, validShipId } from '../vehicles/ships.js';
import { ShipMovement, localPoint, gap, overlaps, isBridge, eachCell, navigable, onMap } from './ship-movement.js';
import { ShipDeck } from './ship-deck.js';
import { ShipCombat } from './ship-combat.js';
import { ShipDamage } from './ship-damage.js';
import { ShipWakes } from '../render/ship-wakes.js';

const degrees = Math.PI / 180;
const factions = ['NEUTRAL', 'ALLY', 'ENEMY'];
const coord = n => n/CELL + (GRID_SIZE-1)/2;
const point = p => p && Number.isFinite(p.row) && Number.isFinite(p.col) &&
  Math.max(Math.abs(p.row),Math.abs(p.col)) <= GRID_SIZE*4;
const inside = p => point(p) && Math.min(p.row,p.col) >= 0 && Math.max(p.row,p.col) < GRID_SIZE;
const timers = () => ({ emp: 0, stun: 0, fire: 0 });
const health = spec => ({ hp: spec.hp, maxHp: spec.hp, armor: spec.armor, effects: timers() });

export class ShipController {
  constructor(engine) {
    this.engine = engine;
    this.motion = new ShipMovement(this);
    this.deck = new ShipDeck(this);
    this.combat = new ShipCombat(this);
    this.damage = new ShipDamage(this);
    this.reset();
  }

  reset() {
    this.wakes?.dispose();
    this.wakes = null;
    for (const ship of this.engine.ships ?? []) {
      this.engine.modelFactory.shipModels.clipBridge(ship.mesh,null);
      ship.mesh.removeFromParent();
    }
    this.deck.clear();
    this.engine.ships = [];
    this.used = new Set();
    this.initial = [];
  }

  event(ship, type, extra = {}) {
    this.engine.scenarioRuntime.emit('ship:' + type, { id: ship.id, kind: ship.kind, ...extra });
  }

  announce() {
    for (const ship of this.initial.splice(0)) {
      if (this.active(ship.id)) this.event(ship, 'spawned');
    }
  }

  collides(x, z, radius, ignore) {
    if (this.deck.landed.some(o => gap(o,x,z) < radius)) return true;
    return this.engine.ships.some(s => {
      if (s === ignore || gap(s,x,z) >= radius) return false;
      const cell = this.engine.worldToGrid(x,z);
      return s.kind !== 'BARGE' || !isBridge(this.engine.grid[cell.row]?.[cell.col]);
    });
  }

  active(id) {
    return this.engine.ships.find(s => s.id === id && s.hp > 0);
  }

  get(id) {
    const ship = this.engine.ships.find(s => s.id === id);
    if (!ship) return null;
    const parts = {};
    for (const [key,t] of Object.entries(ship.turrets)) {
      parts[key] = Object.freeze({ hp: t.hp, maxHp: t.maxHp, enabled: t.enabled, yaw: t.angle/degrees });
    }
    return Object.freeze({
      id, kind: ship.kind, state: ship.state, mode: ship.motion?.mode ?? null,
      row: coord(ship.z), col: coord(ship.x), rotation: ship.yaw/degrees, speed: Math.abs(ship.speed)/CELL,
      faction: ship.faction, hp: ship.hp, maxHp: ship.maxHp, armor: ship.armor,
      effects: Object.freeze({ ...ship.effects }), boss: ship.boss, visible: ship.mesh.visible, turrets: Object.freeze(parts),
      cargo: Object.freeze(ship.cargo.map(o => this.deck.snapshot(o))),
    });
  }

  spawn(entry, initial = false) {
    const { engine } = this;
    if (!point(entry) || !Object.hasOwn(SHIP_CONFIGS,entry.kind)) return null;
    const { kind, faction = 'NEUTRAL', rotation = 0, turretYaw = 0 } = entry;
    const angle = initial ? entry.rotDeg ?? 0 : rotation;
    const spec = SHIP_CONFIGS[kind];
    const id = entry.id ?? identifyShips([{ kind }],this.used)[0].id;
    if (!validShipId(id) || this.used.has(id) || !factions.includes(faction) ||
        !Number.isFinite(angle) || !Number.isFinite(turretYaw)) return null;
    const pos = engine.gridToWorld(entry.row,entry.col);
    const ship = {
      id, kind, spec, faction, ...health(spec), boss: false, forceVisible: false,
      armor: spec.armorFrom ? engine.getEnemyLoadoutStats(spec.armorFrom).armor : spec.armor,
      x: pos.x + (initial ? entry.offsetX ?? 0 : 0)*CELL,
      z: pos.z + (initial ? entry.offsetZ ?? 0 : 0)*CELL,
      halfLength: spec.lengthCells*CELL/2, halfWidth: spec.widthCells*CELL/2,
      yaw: angle*degrees, speed: 0, state: 'IDLE', motion: null, trail: [], turrets: {}, cargo: [],
    };
    if (spec.aps) {
      ship.apsCharges = ship.apsMaxCharges = BOSS_APS.MAX_CHARGES;
      ship.apsRechargeTimer = BOSS_APS.RECHARGE_SEC;
      ship.apsRearmTimer = 0;
    }
    if (spec.phases) ship.phase = 0;
    ship.inside = onMap(ship);
    ship.entering = !ship.inside;
    if (!initial && (!navigable(this,ship,ship,ship.entering) ||
        this.deck.landed.some(o => overlaps(ship,o)) ||
        gap(ship,engine.playerX,engine.playerZ) < TANK_HIT_RADIUS.PLAYER ||
        engine.enemies.some(e => gap(ship,e.x,e.z) < (e.hitRadius ?? TANK_HIT_RADIUS.DEFAULT)))) return null;
    // Legacy decorative props remain read-only. Scenario deck entities have separate state.
    ship.mesh = engine.modelFactory.shipModels.create({ kind, turretYaw, cargo: initial ? entry.cargo : [] },
      engine.modelFactory.propModels);
    ship.deck = ship.mesh.getObjectByName('CargoDeck');
    for (const [name,part] of Object.entries(spec.turrets ?? {})) {
      ship.turrets[name] = {
        ...health(part), name, spec: part, enabled: true, cooldown: 0, radius: part.radius,
        angle: name === 'aft' ? turretYaw*degrees : 0,
        offset: (spec.center-part.x)*CELL*spec.lengthCells/spec.metres,
      };
    }
    this.used.add(id);
    engine.ships.push(ship);
    engine.entityGroup.add(ship.mesh);
    this.sync(ship);
    if (initial) this.initial.push(ship);
    else this.event(ship,'spawned');
    return id;
  }

  remove(ship, type) {
    const list = this.engine.ships;
    const index = list.indexOf(ship);
    if (index < 0) return;
    list.splice(index,1);
    this.engine.modelFactory.shipModels.clipBridge(ship.mesh,null);
    this.deck.clearShip(ship);
    ship.mesh.removeFromParent();
    this.event(ship,type);
  }

  order(id, mode, points, exit = false) {
    const ship = this.active(id);
    if (!ship || !Array.isArray(points) || !points.length || !points.every(exit ? point : inside)) return false;
    if (mode === 'PATROL' && (points.length < 2 ||
        points.every(p => p.row === points[0].row && p.col === points[0].col))) return false;
    if (exit && (!ship.inside || inside(points[0]))) return false;
    const path = points.map(p => this.engine.gridToWorld(p.row,p.col));
    if (exit) {
      // Extend the requested heading until even a turning stern clears the map.
      const target = path[0];
      const dx = target.x-ship.x, dz = target.z-ship.z;
      const length = Math.hypot(dx,dz);
      if (!length) return false;
      const beyond = GRID_SIZE*CELL + ship.halfLength*2;
      target.x += beyond*dx/length;
      target.z += beyond*dz/length;
    }
    ship.motion = { mode, points: path, index: 0, exit };
    ship.state = 'MOVING';
    return true;
  }

  follow(id, leader) {
    const ship = this.active(id);
    let current = this.active(leader);
    if (!ship || !current) return false;
    while (current) {
      if (current === ship) return false;
      current = current.motion?.mode === 'FOLLOW' ? this.active(current.motion.leader) : null;
    }
    ship.motion = { mode: 'FOLLOW', leader };
    ship.state = 'MOVING';
    return true;
  }

  stop(id) {
    const ship = this.active(id);
    if (!ship) return false;
    ship.motion = null;
    ship.state = ship.speed ? 'STOPPING' : 'IDLE';
    return true;
  }

  configure(id, key, value, option) {
    const ship = this.active(id);
    if (!ship) return false;
    if (key === 'faction' && factions.includes(value)) {
      if (ship.faction !== value) for (const part of Object.values(ship.turrets)) part.burst = null;
      ship.faction = value;
      for (const obj of ship.cargo) if (!obj.override) obj.faction = value;
    } else if (key === 'visible' && typeof value === 'boolean') {
      ship.forceVisible = value;
      this.sync(ship);
    } else if (key === 'boss' && ship.kind === 'CORVETTE' && typeof value === 'boolean') {
      ship.boss = value;
      ship.displayName = typeof option === 'string' ? option.slice(0,80) : null;
    } else if (key === 'turret' && Object.hasOwn(ship.turrets,value) &&
        ship.turrets[value].hp > 0 && typeof option === 'boolean') {
      ship.turrets[value].enabled = option;
      if (!option) ship.turrets[value].burst = null;
    } else return false;
    return true;
  }

  sync(ship) {
    const { engine } = this;
    const depth = ship.sinkTime ? ship.sinkTime/ship.spec.sinkTime : 0;
    ship.mesh.position.set(ship.x,.055 - depth*12,ship.z);
    ship.mesh.rotation.set(0, ship.yaw, depth*.45, 'YXZ');
    ship.mesh.visible = Boolean(ship.inside);
    for (const part of Object.values(ship.turrets)) {
      Object.assign(part,localPoint(ship,0,part.offset));
      const node = ship.mesh.getObjectByName(part.spec.node);
      if (!node) continue;
      node.rotation.y = part.angle;
      if (!part.hp) {
        node.rotation.z = .38;
        node.scale.y = .48;
        node.material = engine.modelFactory.shipModels.damaged;
      }
    }
    this.deck.sync(ship);
    if (ship.deck && !engine.modelFactory.shipModels.headless) {
      let span = null;
      eachCell(ship,(r,c,p) => {
        if (!isBridge(engine.grid[r]?.[c])) return false;
        span ??= { left: Infinity, right: -Infinity, top: Infinity, bottom: -Infinity };
        span.left = Math.min(span.left,p.x-CELL/2);
        span.right = Math.max(span.right,p.x+CELL/2);
        span.top = Math.min(span.top,p.z-CELL/2);
        span.bottom = Math.max(span.bottom,p.z+CELL/2);
        return false;
      });
      if (span || ship.crossing) engine.modelFactory.shipModels.clipBridge(ship.mesh,span);
      ship.crossing = !!span;
    }
  }

  update(dt, sinkingOnly = false) {
    if (!this.engine.ships.length && !this.deck.items.size && !this.wakes?.mesh.visible) return;
    for (const ship of [...this.engine.ships]) {
      if (sinkingOnly && ship.hp) continue;
      if (ship.hp > 0) this.damage.tick(ship,dt);
      if (!ship.hp) {
        ship.sinkTime += dt;
        if (ship.sinkTime >= ship.spec.sinkTime) {
          this.remove(ship,'sunk');
          continue;
        }
        ship.smoke -= dt;
        if (ship.smoke <= 0) {
          if (ship.mesh.visible) this.engine.fx.damageSmoke(ship.x,1,ship.z);
          ship.smoke = .25;
        }
      } else if (!ship.effects.emp && !(ship.faction === 'ENEMY' && this.engine.empTimer > 0)) {
        // Substep long frames so a rotating end cannot skip an obstruction.
        let time = dt;
        while (time > 0 && ship.hp && this.engine.ships.includes(ship)) {
          const step = Math.min(time,1/30);
          this.motion.step(ship,step);
          time -= step;
          if (ship.state === 'BLOCKED' || ship.state === 'IDLE') break;
        }
      }
      if (!this.engine.ships.includes(ship)) continue;
      this.sync(ship);
      if (!this.wakes && ship.speed && !this.engine.modelFactory.shipModels.headless) {
        this.wakes = new ShipWakes(this.engine);
      }
      if (ship.hp > 0 && ship.inside) this.combat.update(ship,dt);
    }
    this.wakes?.update(dt, sinkingOnly ? [] : this.engine.ships);
    if (!sinkingOnly) this.deck.update(dt);
  }
}
