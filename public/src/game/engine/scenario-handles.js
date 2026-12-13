/** Live views of engine entities exposed to scenario code. */
import { hasJammerModule } from '../../sim/jammer.js';
import { EnemyClass } from '../types.js';
import { buildContractTrack } from './rail-routes.js';

const MARKED_ENEMY_KINDS = new Set(['harbor-master', 'carrier']);
// First key wins: later EnemyClass entries are aliases (MINE_LAYER = SAPPER, HEAVY = ARMOR, …).
const ENEMY_TYPE_BY_CLASS = new Map(Object.entries(EnemyClass).reverse().map(([key, value]) => [value, key]));

/** Scenario-facing view of one enemy. Reads are live; the engine object stays private. */
export class EnemyHandle {
  #host;
  #enemy;

  constructor(host, enemy) {
    this.#host = host;
    this.#enemy = enemy;
  }

  get alive() { return this.#enemy.hp > 0 && this.#host.engine.enemies.includes(this.#enemy); }
  get x() { return this.#enemy.x; }
  get z() { return this.#enemy.z; }
  get hp() { return this.#enemy.hp; }
  get maxHp() { return this.#enemy.maxHp; }
  get boss() { return Boolean(this.#enemy.isBoss); }
  get enraged() { return Boolean(this.#enemy.mammothEnraged); }
  get type() { return ENEMY_TYPE_BY_CLASS.get(this.#enemy.enemyClass) ?? null; }
  get jammer() { return hasJammerModule(this.#enemy); }

  /** Sends the enemy to a cell or control; `null` hands it back to its default AI. */
  setGoal(target) {
    const e = this.#enemy;
    if (!target) {
      e.contractGoal = null;
      return;
    }
    // Keep the goal object while it is unchanged: the AI replans when the object changes.
    if (e.contractGoal?.row === target.row && e.contractGoal?.col === target.col) return;
    e.contractGoal = { row: target.row, col: target.col };
  }

  setArmed(armed) {
    this.#enemy.armed = Boolean(armed);
  }

  /** Attaches a role marker model (once). */
  mark(kind) {
    if (!MARKED_ENEMY_KINDS.has(kind)) throw new TypeError(`enemy.mark(): unknown marker "${kind}"`);
    const e = this.#enemy;
    if (e.scenarioMarker) return;
    e.scenarioMarker = this.#host.engine.modelFactory.createHarborMasterMarker();
    e.rig?.root?.add(e.scenarioMarker);
  }

  /** Leaves tread marks on the ground while it drives. */
  leaveTracks(on) {
    if (on) this.#host.trackedEnemies.add(this.#enemy);
    else this.#host.trackedEnemies.delete(this.#enemy);
  }
}

export class ZoneHandle {
  #host;
  #zone;

  constructor(host, zone) {
    this.#host = host;
    this.#zone = zone;
  }

  get id() { return this.#zone.id; }
  get size() { return this.#zone.cells.length; }

  /** Cracked visuals on every cell: `fraction` of damage taken, 0 (intact) to 1. */
  showDamage(fraction) {
    if (this.#zone.removed) return;
    const { engine } = this.#host;
    const f = Math.min(1, Math.max(0, fraction));
    for (const cell of this.#zone.cells) {
      if (!cell.mesh) continue;
      engine.modelFactory.updateConcreteBlockDamage(cell.mesh, cell.maxHp * (1 - f), cell.maxHp);
      engine.tileBatcher.markDirty(cell.mesh);
    }
  }

  /** Untags the cells and destroys them (also an indestructible zone). */
  destroy() {
    if (this.#zone.removed) return;
    this.#host.untagZone(this.#zone);
    for (const cell of this.#zone.cells) this.#host.engine.destroyTileCell(cell);
  }
}



export class MarkerHandle {
  #mesh;

  constructor(mesh) {
    this.#mesh = mesh;
  }

  moveTo(point, height = 0) {
    this.#mesh.position.set(point.x, height, point.z);
  }

  show(visible) {
    this.#mesh.visible = Boolean(visible);
  }
}

/** The contract train (first train of the map), on the switchable track of `rail.track()`. */
export class TrainHandle {
  #host;
  #train;

  constructor(host, train) {
    this.#host = host;
    this.#train = train;
  }

  get #loco() { return this.#train.units[0]; }
  get alive() { return Boolean(this.#train.locomotiveAlive); }
  get x() { return this.#loco.x; }
  get z() { return this.#loco.z; }
  get hp() { return this.#loco.hp; }
  get maxHp() { return this.#loco.maxHp; }
  get headDist() { return this.#train.headDist; }
  get length() { return this.#train.totalTrainLength; }
  get trackLength() { return this.#train.track.totalLength; }
  get junctions() { return this.#train.track.junctions; }
  get speed() { return this.#train.speed; }

  /** Rebuilds the track ahead: `choices[i]` true takes branch i at junction i. */
  setRoute(choices) {
    this.#train.track = buildContractTrack(this.#host.railLayout, choices.map(Boolean));
  }

  setSpeed(speed) {
    this.#train.speed = Math.max(0, Number(speed) || 0);
  }

  heal(amount) {
    const loco = this.#loco;
    loco.hp = Math.min(loco.maxHp, loco.hp + Math.max(0, amount));
  }

  /** Sheltered (in a tunnel): enemies neither target nor hit the train. */
  setSheltered(sheltered) {
    this.#train.inTunnel = Boolean(sheltered);
  }
}
