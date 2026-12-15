import { SHIP_RULES } from '../vehicles/ships.js';
import { TILE_SIZE as CELL } from '../levels.js';

export class ShipCombat {
  constructor(fleet) { this.fleet = fleet; }

  disabled(unit) {
    return !unit.hp || unit.effects.emp > 0 || unit.effects.stun > 0 ||
      (unit.faction === 'ENEMY' && this.fleet.engine.empTimer > 0);
  }

  update(ship,dt) {
    if (this.disabled(ship)) return;
    for (const part of Object.values(ship.turrets)) {
      if (part.enabled && !this.disabled(part)) this.attack(part,dt,ship);
    }
  }

  target(unit, faction, range, owner) {
    const { engine, deck } = this.fleet;
    let best = null;
    const consider = (candidate, side) => {
      if (side === faction || side === 'NEUTRAL' || candidate.hp <= 0) return;
      const distance = Math.hypot(candidate.x-unit.x,candidate.z-unit.z);
      if (distance >= range) return;
      if (unit.name !== 'aft' && typeof engine.hasLineOfSight === 'function' &&
          !engine.hasLineOfSight(unit.x, unit.z, candidate.x, candidate.z)) return;
      best = candidate;
      range = distance;
    };
    if (faction === 'ENEMY') consider({ x: engine.playerX, z: engine.playerZ, hp: engine.playerHp },'ALLY');
    else for (const e of engine.enemies) consider(e,'ENEMY');
    for (const ship of engine.ships) {
      if (ship === owner || !ship.inside || !ship.hp) continue;
      consider(ship,ship.faction);
      for (const o of ship.cargo) consider(o,o.faction);
    }
    for (const o of deck.landed) consider(o,o.faction);
    return best;
  }

  attack(unit,dt,ship = null) {
    const faction = ship?.faction ?? unit.faction;
    if (faction === 'NEUTRAL') return;
    const { engine } = this.fleet;
    const { spec } = unit;
    const ally = faction === 'ALLY';
    unit.cooldown = Math.max(0,unit.cooldown-dt);
    const target = unit.burst ?? this.target(unit,faction,spec?.range ?? unit.stats?.sightRadius ?? SHIP_RULES.deckSightRadius,ship ?? unit.ship);
    if (!target) return;
    const dx = target.x-unit.x, dz = target.z-unit.z;
    const heading = Math.atan2(dx,dz);
    const base = ship ? ship.yaw + (unit.name === 'bow' ? Math.PI : Math.PI/2) : unit.yaw;
    const diff = heading-base-unit.angle;
    const delta = Math.atan2(Math.sin(diff),Math.cos(diff));
    const limit = (spec?.turnRate ?? SHIP_RULES.deckTurnRate)*dt;
    unit.angle += Math.max(-limit,Math.min(limit,delta));
    if (unit.rig) unit.rig.turret.rotation.y = unit.angle;
    if (unit.cooldown || Math.abs(delta) > limit+.04) return;
    if (unit.name === 'aft') {
      unit.burst ??= { x: target.x, z: target.z, remaining: spec.count };
      const index = spec.count-unit.burst.remaining;
      const offset = index ? (index%2 ? 1 : -1)*spec.blast*SHIP_RULES.aftSpread : 0;
      engine.explosions.createArtilleryStrike(unit.x,unit.z,target.x+offset,target.z,
        spec.blast,spec.warning,spec.damage,ally,1.8);
      if (--unit.burst.remaining === 0) unit.burst = null;
      unit.cooldown = unit.burst ? spec.interval : spec.cooldown;
    } else {
      const gun = unit.stats ?? engine.getEnemyLoadoutStats('armor');
      engine.spawnProjectile(unit.x,unit.z,Math.sin(heading),Math.cos(heading),ally,
        gun.damage,gun.penetration,gun.bulletPower,gun.bulletSpeed*CELL,true,null,
        { trainFaction: ally ? 'ally' : 'enemy', sourceShip: ship?.id ?? unit.ship?.id,
          sourceCargo: unit.id, targetX: target.x, targetZ: target.z, flightY: (unit.y ?? 1)+.52 });
      unit.cooldown = gun.fireCooldown;
    }
  }
}
