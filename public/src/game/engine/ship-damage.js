import { computeEffectiveDamage } from '../constants.js';
import { SHIP_RULES } from '../vehicles/ships.js';
import { gap } from './ship-movement.js';

function distance(body,x,z) {
  return body.radius ? Math.max(0,Math.hypot(body.x-x,body.z-z)-body.radius) : gap(body,x,z);
}

export class ShipDamage {
  constructor(fleet) { this.fleet = fleet; }

  effect(id,type,amount,part) {
    const ship = this.fleet.active(id);
    if (!ship || !Number.isFinite(amount) || amount <= 0) return false;
    const body = part == null ? ship : Object.hasOwn(ship.turrets,part) ? ship.turrets[part] :
      ship.cargo.find(o => o.id === part);
    if (!body?.hp) return false;
    if (type === 'repair') body.hp = Math.min(body.maxHp,body.hp+amount);
    else if (type === 'damage') this.hit(body,amount);
    else if (Object.hasOwn(body.effects,type)) body.effects[type] = Math.max(body.effects[type],amount);
    else return false;
    return true;
  }

  tick(body,dt) {
    const effects = body.effects;
    if (effects.fire > 0) this.hit(body,Math.min(dt,effects.fire)*SHIP_RULES.fireDamagePerSecond,100);
    for (const key of Object.keys(effects)) effects[key] = Math.max(0,effects[key]-dt);
    if (body.turrets && body.hp) for (const part of Object.values(body.turrets)) {
      if (part.hp) this.tick(part,dt);
    }
  }

  hit(body,amount,penetration = 0) {
    if (!body.hp || !(amount > 0)) return;
    body.hp = Math.max(0,body.hp-computeEffectiveDamage(amount,penetration,body.armor));
    if (body.hp) return;
    if (body.turrets) {
      body.motion = null;
      body.speed = body.sinkTime = body.smoke = 0;
      body.state = 'SINKING';
      for (const part of Object.values(body.turrets)) {
        part.enabled = false;
        part.burst = null;
      }
      for (const item of [...body.cargo]) {
        if (!item.hp || !item.stats) continue;
        item.hp = 0;
        this.fleet.deck.creditLoss(item);
      }
      this.fleet.event(body,'destroyed');
      this.fleet.event(body,'sinking');
    } else if (body.name) {
      body.enabled = false;
      body.burst = null;
    } else this.fleet.deck.wreck(body);
  }

  projectile(p,prevX,prevZ) {
    const { engine, deck } = this.fleet;
    if (!engine.ships.length && !deck.landed.length) return false;
    const side = p.fromPlayer ? 'ALLY' : 'ENEMY';
    const steps = Math.max(1,Math.ceil(Math.hypot(p.x-prevX,p.z-prevZ)/.4));
    for (let i = 1; i <= steps; i++) {
      const x = prevX+(p.x-prevX)*i/steps, z = prevZ+(p.z-prevZ)*i/steps;
      const touches = b => distance(b,x,z) <= (p.radius ?? .1);
      const landed = deck.landed.find(o => o.id !== p.sourceCargo && o.faction !== side && touches(o));
      if (landed) return this.impact(landed,p);
      for (const s of engine.ships) {
        if (!s.inside || s.id === p.sourceShip || !touches(s)) continue;
        if (!s.hp) return true;
        const parts = [...Object.values(s.turrets),...s.cargo].filter(o => (o.faction ?? s.faction) !== side);
        const part = parts.find(touches);
        if (part) return this.impact(part,p);
        if (s.faction === side) continue;
        // Allow a shot aimed at a raised component to travel over the near edge.
        const aimX = p.aimX ?? p.x, aimZ = p.aimZ ?? p.z;
        const ahead = (aimX-x)*(p.x-prevX)+(aimZ-z)*(p.z-prevZ) > 0;
        if (parts.some(o => distance(o,p.x,p.z) <= (p.radius ?? .1) ||
            (ahead && distance(o,aimX,aimZ) === 0))) continue;
        return this.impact(s,p);
      }
    }
    return false;
  }

  impact(body,p) {
    if (!p.isThermobaric && body.ship?.hp !== 0) {
      this.hit(body,p.damage,p.penetration);
      if (p.isFlame) body.effects.fire = Math.max(body.effects.fire,3);
    }
    return true;
  }

  blast(x,z,radius,damage,fromPlayer,penetration = 0,all = false) {
    const side = fromPlayer ? 'ALLY' : 'ENEMY';
    const apply = (body,faction = body.faction) => {
      if ((all || faction !== side) && distance(body,x,z) <= radius) this.hit(body,damage,penetration);
    };
    for (const s of this.fleet.engine.ships) {
      if (!s.inside || !s.hp) continue;
      for (const part of Object.values(s.turrets)) apply(part,s.faction);
      for (const o of s.cargo) apply(o);
      apply(s);
    }
    // A lethal hit removes the tank from the landing list immediately.
    const landed = this.fleet.deck.landed;
    for (let i = landed.length - 1; i >= 0; i--) apply(landed[i]);
  }
}
