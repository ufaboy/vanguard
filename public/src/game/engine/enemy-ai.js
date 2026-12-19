import * as THREE from 'three';
import {
  ARTILLERY,
  DURABILITY,
  ENEMY_VISIBILITY,
  HYDRA,
  RADAR_RANGE_CELLS,
  TANK_HIT_RADIUS,
  TANK_RIDE_HEIGHT,
  TITAN,
} from '../constants.js';
import { EnemyClass, TileType } from '../types.js';
import { SECTOR_BOSS_CONFIGS } from '../vehicles/bosses.js';
import { SHIP_RULES } from '../vehicles/ships.js';
import { BASE_CELL, GRID_SIZE, SECTORS, TILE_SIZE } from '../levels.js';
import { deckClearance } from '../render/models.js';
import { cellMovement, doesTileBlockLineOfSight } from '../terrains/layers.js';
import { inContactRange, updateAbilities } from '../abilities/index.js';
import {
  getTankDamageTier,
  stepTankDamageParticles,
  syncTankDamageMaterials,
} from '../effects/tank-damage-fx.js';
import { WRECK_SLOW_DURATION, WRECK_SLOW_MULTIPLIER, canTankCrushWreck } from './wreck-controller.js';
import { HEDGEHOG_CRUSH_SLOW_DURATION, HEDGEHOG_CRUSH_SLOW_MULT } from './enemy-combat.js';
import { enemyDurabilityModifiers, enemyHasWorkingModule } from './enemy-durability.js';
import { JAMMER_ECM, hasJammerModule } from '../../sim/jammer.js';
import { getEnemyHullTurnRate, normalizeAngleSigned, stepAngleTowards } from '../../sim/ai.js';
import {
  ACTION_KIND,
  ACTION_TUNING,
  BRAIN_REPLAN_SEC,
  ROLE_CONFIGS,
  assignBearingSlots,
  createSquadDirector,
  findPath,
  findTacticalCells,
  isAutonomous,
  isBossHardSolid,
  isPassableCell,
  randomCellAround,
  randomCellInOtherZone,
  randomCellInZone,
  resetBrain,
  resolveBehaviorMode,
  rollLuck,
  selectAction,
  stepBrain,
  updateAttackTokens,
  zoneOf,
} from '../../sim/behavior/index.js';

const HUNTER_ZIGZAG_RAD = 0.45;
const HULL_FLANK_ANGLE_THRESHOLD_RAD = 0.45;
const HULL_HOLD_REACTION_DELAY_SEC = 0.32;
const STUCK_CHECK_DIST = 1.6;
const STUCK_STAGE1_SEC = 4.0;
const STUCK_STAGE2_SEC = 8.5;
const ENTRY_STUCK_MAX_SEC = 6.0;
const LAST_UNIT_MAX_COUNT = 2;
const LAST_UNIT_IDLE_SEC = 9.0;
const LAST_UNIT_HUNT_REFRESH_SEC = 4.0;

export class EnemyAiController {
  constructor(engine) {
    this.engine = engine;
  }

  canEngageCommandBase(x0, z0) {
    const engine = this.engine;
    const baseWorld = engine.sectorLoader.getCommandBaseCenter();
    const dx = baseWorld.x - x0;
    const dz = baseWorld.z - z0;
    const dist = Math.hypot(dx, dz);
    if (dist > 7.5 * TILE_SIZE) return false;
    const half = (GRID_SIZE * TILE_SIZE) / 2;
    const steps = Math.max(2, Math.ceil(dist / (TILE_SIZE * 0.45)));
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const col = Math.floor((x0 + dx * t + half) / TILE_SIZE);
      const row = Math.floor((z0 + dz * t + half) / TILE_SIZE);
      const tType = engine.grid[row]?.[col]?.type;
      if (tType === TileType.CONCRETE || tType === TileType.HOUSE_2 || tType === TileType.LANDMARK) return false;
    }
    return true;
  }

  hasLineOfSight(x0, z0, x1, z1, ignoreTileType = null, ignoreTrain = null) {
    const engine = this.engine;
    const dx = x1 - x0;
    const dz = z1 - z0;
    const dist = Math.hypot(dx, dz);
    if (dist <= 0.5) return true;

    if (engine.isSegmentInSmoke(x0, z0, x1, z1)) return false;
    if (engine.trainController?.blocksLineOfSight?.(x0, z0, x1, z1, ignoreTrain)) return false;

    const half = (GRID_SIZE * TILE_SIZE) / 2;
    const targetCol = Math.floor((x1 + half) / TILE_SIZE);
    const targetRow = Math.floor((z1 + half) / TILE_SIZE);
    const steps = Math.max(2, Math.ceil(dist / (TILE_SIZE * 0.45)));
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      const sx = x0 + dx * t;
      const sz = z0 + dz * t;
      const col = Math.floor((sx + half) / TILE_SIZE);
      const row = Math.floor((sz + half) / TILE_SIZE);
      if (row === targetRow && col === targetCol) continue;
      const cell = engine.grid[row]?.[col];
      if (cell && cell.type !== ignoreTileType && doesTileBlockLineOfSight(cell.type)) {
        return false;
      }
    }
    return true;
  }

  canAttackFrom(e, x, z) {
    if (e.enemyClass !== EnemyClass.ARTILLERY) return this.canEngageCommandBase(x, z);
    const base = this.engine.sectorLoader.getCommandBaseCenter();
    return this.engine.enemyCombat.inArtilleryRange({ x, z }, base.x, base.z, ARTILLERY.BASE_MAX_RANGE);
  }

  // Other live orders reserve their destinations until interrupted or completed.
  basePositions(e, here, random) {
    const engine = this.engine;
    const base = engine.sectorLoader.getCommandBaseCenter();
    const center = engine.worldToGrid(base.x, base.z);
    const role = e.brain?.role;
    const [near, far] = role === 'artillery'
      ? [ARTILLERY.MIN_RANGE, ARTILLERY.BASE_MAX_RANGE] : ACTION_TUNING.BASE_ATTACK_CELLS;
    const preferred = ['artillery', 'standoff'].includes(role) ? far :
      ['spearhead', 'hunter', 'juggernaut'].includes(role) ? near : (near + far) / 2;
    const occupied = this.getOccupiedCellsExcluding(e);
    const blocked = this.getBlockedCellsFor(e);
    const reserved = new Set();
    for (const ally of engine.enemies) {
      const order = ally.movePlan;
      if (ally !== e && ally.hp > 0 && order?.goal && !order.done && order.id === 'move_to_player_base') {
        reserved.add(order.goal.row * GRID_SIZE + order.goal.col);
      }
    }
    const scores = new Map();
    let goal = null;
    let best = Infinity;
    for (let row = Math.max(0, center.row - far); row <= Math.min(GRID_SIZE - 1, center.row + far); row++) {
      for (let col = Math.max(0, center.col - far); col <= Math.min(GRID_SIZE - 1, center.col + far); col++) {
        const key = row * GRID_SIZE + col;
        if (reserved.has(key) || occupied.has(key) || blocked?.has(key) ||
            !isPassableCell(engine.grid, row, col, e.stats.canCrossWater)) continue;
        const p = engine.gridToWorld(row, col);
        const dist = Math.hypot(p.x - base.x, p.z - base.z) / TILE_SIZE;
        if (dist < near || dist > far || !this.canAttackFrom(e, p.x, p.z)) continue;
        const flank = role === 'flanker' ? Math.abs(p.z - base.z) / TILE_SIZE : 0;
        const score = Math.abs(dist - preferred) + flank + Math.hypot(row - here.row, col - here.col) * 0.15 + random();
        scores.set(key, score);
        if (score < best) {
          best = score;
          goal = { row, col };
        }
      }
    }
    return { goal, scores };
  }

  /**
   * True when the player at (x0, z0) has unobstructed LOS to (or drone recon over)
   * at least one living Enemy HQ cell, ignoring Enemy HQ cells themselves.
   */
  hasEnemyBaseLineOfSight(x0, z0) {
    const engine = this.engine;
    if (!engine.enemyBaseAlive) return false;
    const baseCell = this.enemyBaseCell();
    if (!baseCell) return false;
    const pos = engine.gridToWorld(baseCell.row, baseCell.col);
    if (engine.isPointRevealedByReconDrone?.(pos.x, pos.z)) return true;
    if (this.isPointRevealedByRadar(Math.hypot(pos.x - x0, pos.z - z0))) return true;
    return this.hasLineOfSight(x0, z0, pos.x, pos.z, TileType.ENEMY_BASE);
  }

  isPointRevealedByPlayerBase(x, z) {
    const engine = this.engine;
    if (!engine.baseAlive) return false;
    const baseCenter = engine.sectorLoader?.getCommandBaseCenter?.();
    if (!baseCenter) return false;
    const hqRadarCells = engine.getHqBonuses?.().hqRadarCells ?? ENEMY_VISIBILITY.HQ_RECON_RADIUS_CELLS;
    const radiusWorld = hqRadarCells * TILE_SIZE;
    return Math.hypot(x - baseCenter.x, z - baseCenter.z) <= radiusWorld;
  }

  hasPlayerLineOfSight(enemy) {
    const engine = this.engine;
    if (!enemy) return false;
    if (engine.isPointRevealedByReconDrone?.(enemy.x, enemy.z)) return true;
    if (this.isPointRevealedByPlayerBase(enemy.x, enemy.z)) return true;
    const dist = Math.hypot(enemy.x - engine.playerX, enemy.z - engine.playerZ);
    const radarSpec = engine.getPlayerRadarSpec();
    const maxSightWorld = (radarSpec?.radarRangeCells ?? RADAR_RANGE_CELLS) * TILE_SIZE;
    if (dist > maxSightWorld) return false;
    if (!this.hasLineOfSight(engine.playerX, engine.playerZ, enemy.x, enemy.z)) return false;
    if (dist <= ENEMY_VISIBILITY.FOREST_SIGHT_RADIUS) return true;
    const eCell = engine.worldToGrid?.(enemy.x, enemy.z);
    const cell = eCell ? engine.grid[eCell.row]?.[eCell.col] : null;
    if (cell?.type === TileType.FOREST) return false;
    return true;
  }

  isPointRevealedByRadar(distToPlayer) {
    const engine = this.engine;
    const radarSpec = engine.getPlayerRadarSpec();
    const radarRevealWorld = (radarSpec?.throughObstacleCells || 0) * TILE_SIZE;
    const jammed = Boolean(engine.playerController?.isInsideJammerSystemRadius?.());
    return !jammed && radarRevealWorld > 0 && distToPlayer <= radarRevealWorld;
  }

  isWorldPointRevealedByRadar(x, z) {
    const engine = this.engine;
    return this.isPointRevealedByRadar(Math.hypot(x - engine.playerX, z - engine.playerZ));
  }

  isPointVisibleToPlayer(x, z, { ignoreTileType = null, ignoreTrain = null } = {}) {
    const engine = this.engine;
    if (!engine.hardMode) return true;
    if (engine.isPointRevealedByReconDrone?.(x, z)) return true;
    if (this.isPointRevealedByPlayerBase(x, z)) return true;
    if (this.isWorldPointRevealedByRadar(x, z)) return true;
    return this.hasLineOfSight(engine.playerX, engine.playerZ, x, z, ignoreTileType, ignoreTrain);
  }

  isFactoryVisibleToPlayer(factory) {
    const engine = this.engine;
    if (!factory) return false;
    if (!engine.hardMode) return true;
    if (factory.blockedCells?.length) {
      for (const { row, col } of factory.blockedCells) {
        const pos = engine.gridToWorld(row, col);
        if (this.isPointVisibleToPlayer(pos.x, pos.z, { ignoreTileType: TileType.LANDMARK })) {
          return true;
        }
      }
      return false;
    }
    return this.isPointVisibleToPlayer(factory.x, factory.z, { ignoreTileType: TileType.LANDMARK });
  }

  getEnemyVisibilityState(enemy, distToPlayer = null) {
    const engine = this.engine;
    const dist = distToPlayer ?? Math.hypot(enemy.x - engine.playerX, enemy.z - engine.playerZ);
    const revealedByRadar = this.isPointRevealedByRadar(dist);
    const hasVision = !engine.hardMode || this.hasPlayerLineOfSight(enemy) || revealedByRadar;
    if (enemy.enemyClass === EnemyClass.STEALTH) {
      const spottedByDrone = Boolean(engine.isPointRevealedByReconDrone?.(enemy.x, enemy.z));
      const spottedByHq = this.isPointRevealedByPlayerBase(enemy.x, enemy.z);
      const stealthRevealed =
        spottedByDrone ||
        spottedByHq ||
        revealedByRadar ||
        (hasVision && (dist < 6.2 || (enemy.stealthRevealTimer ?? 0) > 0)) ||
        // A destroyed CLOAK module leaves the tank in plain sight.
        (hasVision && !enemyHasWorkingModule(enemy, 'CLOAK'));
      return { dist, revealedByRadar, hasVision, spottedByDrone, spottedByHq, stealthRevealed };
    }
    return {
      dist,
      revealedByRadar,
      hasVision,
      spottedByDrone: false,
      spottedByHq: false,
      stealthRevealed: false,
    };
  }

  isEnemyVisibleToPlayer(enemy) {
    const engine = this.engine;
    if (!enemy || enemy.hp <= 0) return false;
    if (!engine.hardMode) return true;
    const state = this.getEnemyVisibilityState(enemy);
    if (enemy.enemyClass === EnemyClass.STEALTH) {
      return Boolean(state.hasVision && state.stealthRevealed);
    }
    if (state.hasVision) return true;
    return Boolean(enemy.rig?.root?.visible && (enemy.visibilityOpacity ?? 0) > 0.05);
  }

  /** When an enemy tank spots the Player, it broadcasts the Player's current coordinates. */
  broadcastPlayerLocationFrom(spotter, targetX, targetZ) {
    const engine = this.engine;
    const alertRadius =
      spotter.radioAlertRadius ?? ENEMY_VISIBILITY.RADIO_ALERT_RADIUS;
    spotter.radioCooldown = ENEMY_VISIBILITY.RADIO_BROADCAST_COOLDOWN_SEC;

    let staggerIdx = 0;
    for (const ally of engine.enemies) {
      if (ally === spotter) continue;
      const distToAlly = Math.hypot(ally.x - spotter.x, ally.z - spotter.z);
      if (distToAlly > alertRadius) continue;

      if (!ally.hasDetectedPlayer && ally.alertTimer <= 0) {
        if (Math.random() < ENEMY_VISIBILITY.RADIO_RESPONSE_CHANCE) {
          const scatterAngle = Math.random() * Math.PI * 2;
          const scatterDist = Math.random() * 2.5;
          ally.alertTarget = {
            x: targetX + Math.cos(scatterAngle) * scatterDist,
            z: targetZ + Math.sin(scatterAngle) * scatterDist,
          };
          ally.alertTimer = ENEMY_VISIBILITY.ALERT_PURSUIT_DURATION_SEC;
          ally.aiTimer = staggerIdx++ * 0.035;
          if (ally.ai) {
            ally.ai.state = 'alert_move';
            ally.ai.lastKnownTargetPos = { x: targetX, z: targetZ };
          }
          engine.spawnSparks(ally.x, 1.35, ally.z, 0xf59e0b, 3);
        }
      }
    }
  }

  /** Seconds until the next role-brain re-plan. */
  enemyReplanDelay(e) {
    const random = e.behaviorRng ?? Math.random;
    const [lo, hi] = BRAIN_REPLAN_SEC;
    return lo + random() * (hi - lo);
  }

  /** What the enemy knows about its role target (the player, or a damaged ally for support). */
  enemyRoleTarget(e, { canSeePlayer, hasActiveAlert, spotted }) {
    const engine = this.engine;
    const role = e.brain?.role;
    const usesSpotters = role === 'artillery' || role === 'ewar';
    const repairTarget = role === 'support' ? engine.enemyAi.findRepairTarget(e) : null;
    const knows =
      canSeePlayer ||
      hasActiveAlert ||
      (usesSpotters && spotted) ||
      Boolean(repairTarget) ||
      Boolean(e.isBoss && !engine.inSmoke);
    return { knows, usesSpotters, repairTarget };
  }

  /** Condition of a movement action (sim/behavior/actions.js) for this enemy right now. */
  isMoveActionAvailable(e, action, situation) {
    const engine = this.engine;
    switch (action.id) {
      case 'move_to_player':
        return Boolean(e.brain) && situation.roleTarget.knows;
      case 'move_to_player_base':
        return Boolean(engine.activeMapRules?.defeatOnBaseLoss && engine.baseAlive);
      case 'defend_enemy_base': {
        const cell = engine.enemyBaseCell();
        if (!cell) return false;
        const pos = engine.gridToWorld(cell.row, cell.col);
        const trigger = (action.triggerCells ?? ACTION_TUNING.DEFEND_TRIGGER_CELLS) * TILE_SIZE;
        return Math.hypot(engine.playerX - pos.x, engine.playerZ - pos.z) <= trigger;
      }
      case 'move_to_zone':
        return Boolean(action.zone);
      case 'follow_route':
        return (e.campaignPatrolRoute?.length ?? 0) > (e.campaignPatrolIndex || 0);
      case 'patrol_zone':
        return true;
      case 'take_cover': {
        if (engine.enemyAi.movePlanActive(e, action.id)) return true;
        if (!engine.enemyAi.enemyThreatPos(situation)) return false;
        const afterHit = action.afterHitSec ?? ACTION_TUNING.COVER_AFTER_HIT_SEC;
        const lowHp = action.hpBelow !== undefined && e.hp / e.maxHp < action.hpBelow;
        return e.sinceHit <= afterHit || lowHp;
      }
      case 'ambush': {
        if (e.lastUnitHunt) return false;
        // Sprung: the player came close enough, the next action (usually move_to_player) takes over
        const trigger = (action.triggerCells ?? ACTION_TUNING.AMBUSH_TRIGGER_CELLS) * TILE_SIZE;
        if (situation.canSeePlayer && situation.distToPlayer <= trigger) return false;
        return engine.enemyAi.movePlanActive(e, action.id) || Boolean(engine.enemyAi.ambushAnchor(situation));
      }
      default:
        return false;
    }
  }

  /** The tank is still carrying out a movement order of this action. */
  movePlanActive(e, id) {
    const plan = e.movePlan;
    return Boolean(plan && plan.id === id && !plan.done && plan.timer > 0);
  }

  /** Where the enemy believes the player is (seen or remembered), or null. */
  enemyThreatPos(situation) {
    const engine = this.engine;
    if (situation.canSeePlayer) return { x: engine.playerX, z: engine.playerZ };
    if (situation.hasActiveAlert) return { x: situation.navTargetX, z: situation.navTargetZ };
    return null;
  }

  /** Ambush anchor: the known player position, the spotted player, else the player HQ. */
  ambushAnchor(situation) {
    const engine = this.engine;
    const threat = engine.enemyAi.enemyThreatPos(situation);
    if (threat) return threat;
    if (situation.spotted && !engine.inSmoke) return { x: engine.playerX, z: engine.playerZ };
    if (engine.activeMapRules?.defeatOnBaseLoss && engine.baseAlive) return engine.sectorLoader.getCommandBaseCenter();
    return null;
  }

  /** Best tactical cell (positions.js) around `target` for this tank, or null. */
  pickTacticalGoal(e, here, target, query) {
    const engine = this.engine;
    const avoid = [];
    for (const ally of engine.enemies) {
      if (ally !== e && ally.movePlan?.goal) avoid.push(ally.movePlan.goal);
    }
    const cells = findTacticalCells(engine.grid, {
      ...query,
      self: here,
      target,
      avoid,
      blockedCells: this.getBlockedCellsFor(e),
      canCrossWater: Boolean(e.stats.canCrossWater),
      noise: 0.6,
      random: e.behaviorRng ?? Math.random,
    });
    return cells[0] ? { row: cells[0].row, col: cells[0].col } : null;
  }

  /** Grid cell of the living enemy base, or null. */
  enemyBaseCell() {
    const engine = this.engine;
    if (!engine.enemyBaseAlive) return null;
    if (engine._enemyBaseCell) {
      const cell = engine.grid[engine._enemyBaseCell.row]?.[engine._enemyBaseCell.col];
      if (cell && cell.type === TileType.ENEMY_BASE && cell.hp > 0) return engine._enemyBaseCell;
    }
    if (engine.grid && engine.grid.length > 0) {
      for (let r = 0; r < engine.grid.length; r++) {
        const rowCells = engine.grid[r];
        if (!rowCells) continue;
        for (let c = 0; c < rowCells.length; c++) {
          if (rowCells[c]?.type === TileType.ENEMY_BASE && rowCells[c].hp > 0) {
            engine._enemyBaseCell = { row: r, col: c };
            return engine._enemyBaseCell;
          }
        }
      }
    }
    return engine.activeMapRules?.enemyBaseCell || null;
  }

  /** World centre of the Fortified Enemy Base, or null if dead/absent. */
  getEnemyBaseCenter() {
    const engine = this.engine;
    const cell = engine.enemyBaseCell();
    if (!cell) return null;
    return engine.gridToWorld(cell.row, cell.col);
  }

  /**
   * Where a movement action wants the tank to go, before the dice roll.
   * `goal` is a cell for path-following orders; `zone` is the zone a failed roll must avoid.
   */
  intendedMoveGoal(e, action, here, situation) {
    const engine = this.engine;
    const random = e.behaviorRng ?? Math.random;
    const canCross = Boolean(e.stats.canCrossWater);
    switch (action.id) {
      case 'move_to_player': {
        const threat = engine.enemyAi.enemyThreatPos(situation);
        const pos = threat || (!engine.inSmoke ? { x: engine.playerX, z: engine.playerZ } : { x: e.x, z: e.z });
        const target = engine.worldToGrid(pos.x, pos.z);
        return { goal: null, zone: zoneOf(target.row, target.col) };
      }
      case 'move_to_player_base': {
        const baseCell = SECTORS[engine.currentSectorIndex]?.baseCell || BASE_CELL;
        const { goal, scores } = this.basePositions(e, here, random);
        return { goal, scores, zone: zoneOf(baseCell.row, baseCell.col), holdSec: Infinity };
      }
      case 'defend_enemy_base': {
        const cell = engine.enemyBaseCell();
        const goal = cell ? randomCellAround(engine.grid, cell, ACTION_TUNING.DEFEND_CELLS, random, canCross) : null;
        return { goal, zone: cell ? zoneOf(cell.row, cell.col) : null };
      }
      case 'move_to_zone':
        return { goal: randomCellInZone(engine.grid, action.zone, random, canCross), zone: action.zone };
      case 'follow_route': {
        const goal = e.campaignPatrolRoute[e.campaignPatrolIndex || 0];
        return { goal, zone: zoneOf(goal.row, goal.col) };
      }
      case 'patrol_zone': {
        const home = action.zone ?? e.contractHomeZone ?? zoneOf(here.row, here.col);
        const zone = {
          row: Math.max(0, home.row + Math.floor(random() * 3) - 1),
          col: Math.max(0, home.col + Math.floor(random() * 3) - 1),
        };
        const goal =
          randomCellInZone(engine.grid, zone, random, canCross) ??
          randomCellInZone(engine.grid, home, random, canCross);
        return { goal, zone: home };
      }
      case 'take_cover': {
        const pos = engine.enemyAi.enemyThreatPos(situation) ?? { x: engine.playerX, z: engine.playerZ };
        const threat = engine.worldToGrid(pos.x, pos.z);
        const [minCells, maxCells] = ACTION_TUNING.COVER_CELLS;
        const goal = engine.enemyAi.pickTacticalGoal(e, here, threat, {
          minCells,
          maxCells,
          los: false,
          coverWeight: 1.0,
          travelWeight: 0.45,
          maxTravel: ACTION_TUNING.COVER_MAX_TRAVEL,
        });
        const [lo, hi] = ACTION_TUNING.COVER_HOLD_SEC;
        return { goal, zone: zoneOf(here.row, here.col), holdSec: lo + random() * (hi - lo) };
      }
      case 'ambush': {
        const pos = engine.enemyAi.ambushAnchor(situation);
        if (!pos) return { goal: null, zone: null };
        const anchor = engine.worldToGrid(pos.x, pos.z);
        const [minCells, maxCells] = ACTION_TUNING.AMBUSH_CELLS;
        const goal = engine.enemyAi.pickTacticalGoal(e, here, anchor, {
          minCells,
          maxCells,
          los: false,
          forestBonus: 1.5,
          coverWeight: 0.8,
          chokeWeight: 1.0,
          preferCells: engine.playerTrail,
          preferWeight: 1.0,
          travelWeight: 0.2,
          maxTravel: ACTION_TUNING.AMBUSH_MAX_TRAVEL,
        });
        return { goal, zone: zoneOf(anchor.row, anchor.col), holdSec: Infinity };
      }
      default:
        return { goal: null, zone: null };
    }
  }

  /** Assigns a movement order: one dice roll against the action's luck. */
  assignMovePlan(e, action, situation) {
    const engine = this.engine;
    const random = e.behaviorRng ?? Math.random;
    const here = engine.worldToGrid(e.x, e.z);
    const intended = engine.enemyAi.intendedMoveGoal(e, action, here, situation);
    const success =
      e.lastUnitHunt && action.id === 'move_to_player' ? true : rollLuck(action.luck, random);
    const goal = success
      ? intended.goal
      : randomCellInOtherZone(
          engine.grid,
          [intended.zone, zoneOf(here.row, here.col)],
          random,
          Boolean(e.stats.canCrossWater)
        );
    const [lo, hi] = success ? ACTION_TUNING.MOVE_PLAN_SEC : ACTION_TUNING.FAILED_MOVE_SEC;
    e.aiTimer = 0;
    return {
      id: action.id,
      success,
      goal,
      scores: success ? intended.scores : null,
      path: [],
      pathIdx: 0,
      timer: lo + random() * (hi - lo),
      // Seconds to stay once the goal is reached (Infinity: until the order expires)
      holdSec: success ? intended.holdSec : undefined,
      done: false,
    };
  }

  /**
   * Movement: take the first available movement action of the behavior; keep the order until
   * it ends, expires, or a higher-priority action becomes available, then roll again.
   */
  updateEnemyMovement(e, dt, elapsed, situation) {
    const engine = this.engine;
    if (e.contractGoal) {
      if (e.contractPlan?.goal !== e.contractGoal) e.contractPlan = { goal: e.contractGoal };
      this.followMovePlan(e, e.contractPlan, dt);
      return;
    }
    // Cannon at durability 0: the role brain pulls the tank back to cover, whatever its order.
    if (e.brain && enemyDurabilityModifiers(e).cannonDisabled) {
      e.movePlan = null;
      engine.enemyAi.stepEnemyBrain(e, dt, elapsed, situation);
      return;
    }
    const action = selectAction(e.actions, ACTION_KIND.MOVE, (a) => engine.enemyAi.isMoveActionAvailable(e, a, situation));
    let plan = e.movePlan;
    if (!action) {
      e.movePlan = null;
      if (e.brain && e.brain.tactic !== 'idle') resetBrain(e.brain);
      e.targetDirX = 0;
      e.targetDirZ = 0;
      return;
    }
    if (!plan || plan.id !== action.id || plan.done || plan.timer <= 0) {
      plan = e.movePlan = engine.enemyAi.assignMovePlan(e, action, situation);
    }
    plan.timer -= dt;

    if (plan.success && plan.id === 'move_to_player') {
      engine.enemyAi.stepEnemyBrain(e, dt, elapsed, situation);
      return;
    }
    if (e.brain && e.brain.tactic !== 'idle') resetBrain(e.brain);
    e.brainHolding = false;
    e.brainCharging = false;
    if (e.ai) e.ai.state = plan.success ? plan.id : 'wander';
    engine.enemyAi.followMovePlan(e, plan, dt);
  }

  /** Drives a path-following movement order toward its goal cell. */
  followMovePlan(e, plan, dt) {
    const engine = this.engine;
    if (!plan.goal) {
      // Nothing to drive to: hold here and re-roll soon
      plan.timer = Math.min(plan.timer, 1);
      e.targetDirX = 0;
      e.targetDirZ = 0;
      return;
    }
    const half = (GRID_SIZE * TILE_SIZE) / 2;
    const fx = (e.x + half) / TILE_SIZE;
    const fz = (e.z + half) / TILE_SIZE;
    const attacking = plan.success && plan.id === 'move_to_player_base';
    const patrol = plan.success && plan.id === 'follow_route';
    if (attacking) {
      const p = engine.gridToWorld(plan.goal.row, plan.goal.col);
      if (!isPassableCell(engine.grid, plan.goal.row, plan.goal.col, e.stats.canCrossWater) ||
          !this.canAttackFrom(e, p.x, p.z)) {
        plan.done = true;
        e.targetDirX = e.targetDirZ = 0;
        return;
      }
    }
    // A one-cell arrival tolerance can leave the rear of a convoy in the passage.
    const tolerance = attacking || e.passageTime ? 0.3 : ACTION_TUNING.ARRIVE_CELLS;
    const arrived = Math.hypot(fx - (plan.goal.col + 0.5), fz - (plan.goal.row + 0.5)) <= tolerance &&
      (!attacking || this.canAttackFrom(e, e.x, e.z));
    if (arrived) {
      if (plan.id === 'follow_route' && plan.success) {
        e.campaignPatrolIndex = (e.campaignPatrolIndex || 0) + 1;
      }
      // Firing positions, cover and ambush cells are held; other goals end the order
      if (plan.holdSec === undefined) plan.done = true;
      else if ((plan.holdSec -= dt) <= 0) plan.done = true;
      e.targetDirX = 0;
      e.targetDirZ = 0;
      return;
    }
    if (this.pathInterrupted(e, plan)) e.aiTimer = 0;
    if (e.aiTimer <= 0 || !plan.path || (plan.path.length > 0 && plan.pathIdx >= plan.path.length)) {
      e.aiTimer = 1.0;
      const from = { row: Math.floor(fz), col: Math.floor(fx) };
      const occupiedCells = this.getOccupiedCellsExcluding(e);
      const blockedCells = this.getBlockedCellsFor(e);
      const opts = {
        canCrossWater: Boolean(e.stats.canCrossWater),
        occupiedCells,
        blockedCells,
        wideClearance: Boolean(e.isBoss),
        bossCrushable: Boolean(e.isBoss),
      };
      let path = findPath(engine.grid, from, plan.goal, opts);
      const canBreach = e.armed !== false && e.actions?.some(a => a.id === 'shoot_obstacle');
      if (!path && (canBreach || patrol || attacking)) {
        // Rank reachable substitutes only after normal routing and breaching fail.
        const fallbackScore = (row, col, cost) => {
          const key = row * GRID_SIZE + col;
          if (occupiedCells.has(key)) return Infinity;
          if (attacking) return (plan.scores?.get(key) ?? Infinity) + cost * 0.05;
          const distance = Math.hypot(row - plan.goal.row, col - plan.goal.col);
          return distance <= 2 ? distance + cost * 0.001 : Infinity;
        };
        path = findPath(engine.grid, from, plan.goal, {
          ...opts, allowBreach: canBreach, fallbackScore: patrol || attacking ? fallbackScore : null,
        });
      }
      if (!path) {
        if (patrol) e.campaignPatrolIndex = (e.campaignPatrolIndex || 0) + 1;
        plan.done = true;
        e.targetDirX = e.targetDirZ = 0;
        return;
      }
      if (patrol || attacking) plan.goal = path.at(-1) ?? from;
      plan.scores = null;
      plan.path = path;
      plan.pathIdx = 0;
    }
    const wpTol = e.isBoss ? 0.55 : 0.3;
    while (plan.pathIdx < plan.path.length) {
      const wp = plan.path[plan.pathIdx];
      if (Math.hypot(fx - (wp.col + 0.5), fz - (wp.row + 0.5)) > wpTol) break;
      plan.pathIdx++;
    }
    engine.enemyAi.steerEnemyToWaypoint(e, plan.path[plan.pathIdx] ?? plan.goal);
  }

  // Replan on the first tick a waypoint becomes impassable, including a lost bridge.
  // A wall already present when the path was chosen may be a deliberate breach.
  pathInterrupted(e, plan) {
    const next = plan.path?.[plan.pathIdx];
    if (!next) return false;
    const type = this.engine.grid[next.row]?.[next.col]?.type;
    const changed = plan.watchedStep === next && plan.watchedType !== type;
    plan.watchedStep = next;
    plan.watchedType = type;
    return changed && !isPassableCell(this.engine.grid, next.row, next.col, e.stats.canCrossWater);
  }

  /** Steer toward a waypoint cell; a destructible wall on it becomes the breach target. */
  steerEnemyToWaypoint(e, waypoint) {
    const engine = this.engine;
    const p = engine.gridToWorld(waypoint.row, waypoint.col);
    const cell = engine.grid[waypoint.row]?.[waypoint.col];
    const shouldBreach = e.isBoss
      ? cell?.type === TileType.CONCRETE || cell?.type === TileType.HOUSE_2
      : e.enemyClass === EnemyClass.FLAMETHROWER
      ? cell?.type === TileType.BOXES
      : cell?.type === TileType.BOXES ||
        cell?.type === TileType.CONTAINER ||
        cell?.type === TileType.BRICK ||
        cell?.type === TileType.CONCRETE ||
        cell?.type === TileType.HOUSE_1 ||
        cell?.type === TileType.HOUSE_2;
    if (e.armed !== false && cell && shouldBreach && cell.hp > 0) {
      e.breachTarget = { row: waypoint.row, col: waypoint.col, x: p.x, z: p.z };
      e.targetDirX = 0;
      e.targetDirZ = 0;
      return true;
    }
    if (e.isBoss) {
      const canCross = Boolean(e.stats?.canCrossWater);
      const hardL = isBossHardSolid(engine.grid, waypoint.row, waypoint.col - 1, canCross);
      const hardR = isBossHardSolid(engine.grid, waypoint.row, waypoint.col + 1, canCross);
      if (hardL && !hardR) p.x += TILE_SIZE * 0.35;
      else if (hardR && !hardL) p.x -= TILE_SIZE * 0.35;
      const hardU = isBossHardSolid(engine.grid, waypoint.row - 1, waypoint.col, canCross);
      const hardD = isBossHardSolid(engine.grid, waypoint.row + 1, waypoint.col, canCross);
      if (hardU && !hardD) p.z += TILE_SIZE * 0.35;
      else if (hardD && !hardU) p.z -= TILE_SIZE * 0.35;
    }
    const ang = Math.atan2(p.x - e.x, p.z - e.z);
    e.targetDirX = Math.sin(ang);
    e.targetDirZ = Math.cos(ang);
    return false;
  }

  /** Role brain (sim/behavior/brain.js) drives the tank during a successful move_to_player order. */
  stepEnemyBrain(e, dt, elapsed, { canSeePlayer, navTargetX, navTargetZ, spotted, roleTarget }) {
    const engine = this.engine;
    const brain = e.brain;
    const { usesSpotters, repairTarget } = roleTarget;

    const half = (GRID_SIZE * TILE_SIZE) / 2;
    const fx = (e.x + half) / TILE_SIZE;
    const fz = (e.z + half) / TILE_SIZE;
    const live = canSeePlayer || (usesSpotters && spotted && !engine.inSmoke);
    const hasTargetPos = live || navTargetX !== null;
    const tx = live ? engine.playerX : navTargetX ?? e.x;
    const tz = live ? engine.playerZ : navTargetZ ?? e.z;
    const target = engine.worldToGrid(tx, tz);
    const replanDue = e.aiTimer <= 0 || this.pathInterrupted(e, brain);
    if (replanDue) e.aiTimer = engine.enemyAi.enemyReplanDelay(e);

    const occupiedCells = this.getOccupiedCellsExcluding(e);
    const blockedCells = this.getBlockedCellsFor(e);
    const allyGoals = this.getAllyGoalsExcluding(e);
    const flankDir = {
      x: -Math.sin(engine.playerHullAngle),
      z: -Math.cos(engine.playerHullAngle),
    };

    const out = stepBrain(brain, {
      grid: engine.grid,
      dt,
      replanDue,
      self: {
        row: Math.floor(fz),
        col: Math.floor(fx),
        fx,
        fz,
        canCrossWater: Boolean(e.stats.canCrossWater),
      },
      isBoss: Boolean(e.isBoss),
      armed: e.armed !== false,
      target,
      visible: canSeePlayer,
      distCells: hasTargetPos ? Math.hypot(tx - e.x, tz - e.z) / TILE_SIZE : Infinity,
      hp: e.hp,
      maxHp: e.maxHp,
      flankDir,
      slotDir: engine.squadFrame?.slots.get(e.id) ?? null,
      allyGoals,
      occupiedCells,
      blockedCells,
      playerTrail: engine.playerTrail,
      mines: engine.squadFrame?.mineCells ?? [],
      minesLeft: e.minesRemaining ?? 0,
      playerCanCrossWater: Boolean(engine.playerStats?.canCrossWater),
      alliesEngaged: spotted,
      specialReady: e.specialCooldown <= 0,
      repairTarget,
      bossPhase2: Boolean(e.mammothEnraged || e.hydraEnraged || e.infernoEnraged || e.titanOverload),
      gunDown: enemyDurabilityModifiers(e).cannonDisabled,
    });

    if (e.ai) e.ai.state = out.tactic;
    e.brainCharging = out.direct && brain.role === 'hunter';
    if (out.direct) {
      let ang = Math.atan2(engine.playerX - e.x, engine.playerZ - e.z);
      if (brain.role === 'hunter') {
        const zigzagAng = ang + Math.sin(elapsed * Math.PI * 2.5 + e.id) * HUNTER_ZIGZAG_RAD;
        const probeDist = 1.6;
        const probeX = e.x + Math.sin(zigzagAng) * probeDist;
        const probeZ = e.z + Math.cos(zigzagAng) * probeDist;
        const avoidWrecks = !canTankCrushWreck({
          mass: e.stats?.totalMass ?? 0,
          hasDozer: Boolean(enemyHasWorkingModule(e, 'DOZER_BLADE')),
          isBoss: Boolean(e.isBoss),
        });
        const probeBlocked =
          engine.checkTankWallCollision?.(
            probeX,
            probeZ,
            0.72,
            Boolean(e.stats?.canCrossWater),
            false
          ) ||
          (avoidWrecks && engine.wreckController?.blocksCircle?.(probeX, probeZ, 0.72));
        if (canSeePlayer && !probeBlocked) {
          ang = zigzagAng;
        }
      }
      e.targetDirX = Math.sin(ang);
      e.targetDirZ = Math.cos(ang);
      e.brainHolding = false;
    } else if (out.waypoint) {
      e.brainHolding = engine.enemyAi.steerEnemyToWaypoint(e, out.waypoint);
    } else {
      e.targetDirX = 0;
      e.targetDirZ = 0;
      e.brainHolding = true;
    }
    return true;
  }

  /** Boss role brains take their distance bands from the boss tuning in vehicles/bosses.js. */
  bossBrainOverrides(enemyClass) {
    if (enemyClass === EnemyClass.BOSS_HYDRA) {
      const sightCells = (SECTOR_BOSS_CONFIGS[enemyClass]?.base.sightRadius ?? 28) / TILE_SIZE;
      return {
        standoff: {
          ...ROLE_CONFIGS.cruiser.standoff,
          minCells: HYDRA.PREFERRED_MIN_CELLS,
          maxCells: Math.min(HYDRA.PREFERRED_MAX_CELLS, sightCells - 1),
        },
        pressCells: [HYDRA.SALVO_MIN_CELLS, HYDRA.PREFERRED_MIN_CELLS],
      };
    }
    if (enemyClass === EnemyClass.BOSS_TITAN) {
      return {
        hold: {
          ...ROLE_CONFIGS.fortress.hold,
          minCells: Math.max(1, TITAN.HOLD_DISTANCE_CELLS - 1),
          maxCells: TITAN.HOLD_DISTANCE_CELLS,
        },
      };
    }
    return null;
  }

  /** ENGINEER: the most damaged ally within reach, as a grid cell with its id. */
  findRepairTarget(e) {
    const engine = this.engine;
    let best = null;
    let bestRatio = 0.8;
    for (const ally of engine.enemies) {
      if (ally === e || ally.hp <= 0) continue;
      const ratio = ally.hp / Math.max(1, ally.maxHp);
      if (ratio >= bestRatio) continue;
      if (Math.hypot(ally.x - e.x, ally.z - e.z) > 14 * TILE_SIZE) continue;
      bestRatio = ratio;
      best = ally;
    }
    if (!best) return null;
    return { id: best.id, ...engine.worldToGrid(best.x, best.z) };
  }

  /** Squad Director tick (sim/behavior/squad.js): player trail, bearing slots and tokens. */
  updateSquadDirector(dt, spottedLastFrame) {
    const engine = this.engine;
    const sector = SECTORS[engine.currentSectorIndex];
    if (!engine.squadDirector) {
      engine.squadDirector = createSquadDirector({ maxAttackers: sector?.maxAttackers });
    }
    if (!engine.playerTrail) engine.playerTrail = [];
    const cell = engine.worldToGrid(engine.playerX, engine.playerZ);
    const last = engine.playerTrail.at(-1);
    if (!last || last.row !== cell.row || last.col !== cell.col) {
      engine.playerTrail.push(cell);
      if (engine.playerTrail.length > 30) engine.playerTrail.shift();
    }

    const slotUnits = [];
    const candidates = [];
    for (const e of engine.enemies) {
      // Scenario actors make no decisions: no bearing slot, no attack token.
      if (!isAutonomous(e)) continue;
      const role = e.brain?.role;
      if (e.brain && e.brain.tactic !== 'idle' && !['artillery', 'ewar', 'support', 'sniper'].includes(role)) {
        slotUnits.push(e);
      }
      if (e.isBoss || e.armed === false) continue;
      const artilleryFed = role === 'artillery' && spottedLastFrame;
      if (e.hasDetectedPlayer || artilleryFed) {
        candidates.push({ id: e.id, priority: -Math.hypot(e.x - engine.playerX, e.z - engine.playerZ) });
      }
    }
    engine.attackTokens = updateAttackTokens(engine.squadDirector, candidates, dt);
    engine.squadFrame = {
      slots: assignBearingSlots(slotUnits, { x: engine.playerX, z: engine.playerZ }),
      mineCells: engine.mines
        .filter((m) => !m.mapMine)
        .map((m) => engine.worldToGrid(m.x, m.z)),
    };
  }

  /** SAPPER on patrol: only mine cells the player has actually driven through. */
  isOnPlayerTrail(e) {
    const engine = this.engine;
    const cell = engine.worldToGrid(e.x, e.z);
    return (engine.playerTrail || []).some(
      (t) => Math.abs(t.row - cell.row) + Math.abs(t.col - cell.col) <= 1
    );
  }

  /** Attack token check: bosses always fire; everyone else waits for a free token. */
  hasAttackToken(e) {
    const engine = this.engine;
    return e.isBoss || !engine.attackTokens || engine.attackTokens.has(e.id);
  }

  /** Updates recoil, barrel elevation, muzzle flash fade, and turret pivot positions/rotations. */
  syncEnemyTurretVisuals(e, dt) {
    if (e.turrets?.length) {
      for (const t of e.turrets) {
        const slot = t.slot;
        t.recoil = THREE.MathUtils.damp(t.recoil || 0, 0, 12, dt);
        if (slot.barrelPivot) {
          slot.barrelPivot.position.z = (slot.baseBarrelZ ?? (e.isBoss ? 0.68 : 0.46)) - t.recoil;
          t.gunElevation = THREE.MathUtils.damp(
            t.gunElevation || 0,
            deckClearance(slot, t.angle - e.hullAngle),
            10,
            dt
          );
          slot.barrelPivot.rotation.x = -t.gunElevation;
        }
        if (t.flashTimer > 0) {
          t.flashTimer -= dt;
          if (slot.muzzleFlash) slot.muzzleFlash.material.opacity = 0;
        }
        if (slot.turret) {
          const pz = slot.pivotZ || 0;
          slot.turret.position.set(
            Math.sin(e.hullAngle) * pz,
            slot.turretY ?? slot.turret.position.y,
            Math.cos(e.hullAngle) * pz
          );
          slot.turret.rotation.y = t.angle;
        }
      }
      e.turretAngle = e.turrets[0].angle;
      e.recoil = e.turrets[0].recoil;
      return;
    }

    e.recoil = THREE.MathUtils.damp(e.recoil, 0, 12, dt);
    e.rig.barrelPivot.position.z = (e.isBoss ? 0.68 : 0.46) - e.recoil;
    e.gunElevation = THREE.MathUtils.damp(
      e.gunElevation || 0,
      deckClearance(e.rig, e.turretAngle - e.hullAngle),
      10,
      dt
    );
    e.rig.barrelPivot.rotation.x = -e.gunElevation;
    if (e.flashTimer > 0) {
      e.flashTimer -= dt;
      e.rig.muzzleFlash.material.opacity = 0;
    }
    e.rig.turret.rotation.y = e.turretAngle;
  }

  /** Finds a clear escape direction (preferring inward / sidesteps over backing into borders or allies). */
  pickEscapeDirection(e, radius) {
    const engine = this.engine;
    const moving = Math.hypot(e.targetDirX, e.targetDirZ) > 0.05;
    const rawX = moving ? e.targetDirX : Math.sin(e.hullAngle);
    const rawZ = moving ? e.targetDirZ : Math.cos(e.hullAngle);
    const len = Math.hypot(rawX, rawZ) || 1;
    const hx = rawX / len;
    const hz = rawZ / len;
    const sign = e.id % 2 === 0 ? 1 : -1;
    const halfArena = (GRID_SIZE * TILE_SIZE) / 2;
    const candidates = [
      { x: -hz * sign, z: hx * sign },
      { x: hz * sign, z: -hx * sign },
    ];
    // When hugging a border or corner, prioritize moving inward toward the arena interior
    const nearEdgeX = Math.abs(e.x) > halfArena - 4.0;
    const nearEdgeZ = Math.abs(e.z) > halfArena - 4.0;
    if (nearEdgeX || nearEdgeZ) {
      const inX = nearEdgeX ? -Math.sign(e.x) : 0;
      const inZ = nearEdgeZ ? -Math.sign(e.z) : 0;
      const inLen = Math.hypot(inX, inZ) || 1;
      candidates.unshift({ x: inX / inLen, z: inZ / inLen });
    }
    candidates.push({ x: -hx, z: -hz });

    const avoidWrecks = !canTankCrushWreck({
      mass: e.stats?.totalMass ?? 0,
      hasDozer: Boolean(enemyHasWorkingModule(e, 'DOZER_BLADE')),
      isBoss: Boolean(e.isBoss),
    });
    const probeDist = radius + 0.5;
    for (const dir of candidates) {
      const midX = e.x + dir.x * (probeDist * 0.5);
      const midZ = e.z + dir.z * (probeDist * 0.5);
      const farX = e.x + dir.x * probeDist;
      const farZ = e.z + dir.z * probeDist;
      if (
        (!avoidWrecks ||
          (!engine.wreckController?.blocksCircle?.(midX, midZ, radius) &&
            !engine.wreckController?.blocksCircle?.(farX, farZ, radius))) &&
        !engine.checkTankWallCollision(midX, midZ, radius, e.stats.canCrossWater) &&
        !engine.checkTankEnemyCollision(e, midX, midZ, radius) &&
        !engine.checkTankWallCollision(farX, farZ, radius, e.stats.canCrossWater) &&
        !engine.checkTankEnemyCollision(e, farX, farZ, radius)
      ) {
        return dir;
      }
    }
    return null;
  }

  /** True when the current wave / encounter group has no remaining enemies to spawn. */
  isCurrentWaveExhausted() {
    const engine = this.engine;
    if (engine.scriptedMode || engine.contractState) return false;
    if (engine.encounterState) {
      const grp = engine.encounterState.groups?.[engine.encounterState.index];
      return !grp || engine.encounterState.cursor >= grp.enemies.length;
    }
    return (engine.enemiesRemainingToSpawn || 0) <= 0;
  }

  // In a one-cell lane the vehicle already inside has priority. For head-on
  // encounters inside the lane, the later entrant backs out first.
  inPassage(e, { row, col }) {
    const { grid } = this.engine;
    const open = (r, c) => isPassableCell(grid, r, c, e.stats.canCrossWater);
    return (!open(row - 1, col) && !open(row + 1, col)) ||
      (!open(row, col - 1) && !open(row, col + 1));
  }

  // Claim a straight bottleneck before entering. Use the previous frame's
  // heading so both drivers see the same priority regardless of update order.
  reservePassage(e, cell) {
    const dx = e.targetDirX, dz = e.targetDirZ;
    if (e.entryTarget || e.yieldTimer > 0 || Math.max(Math.abs(dx), Math.abs(dz)) < 0.7) return;
    const dr = Math.abs(dz) > Math.abs(dx) ? Math.sign(dz) : 0;
    const dc = dr ? 0 : Math.sign(dx);
    let { row, col } = cell;
    if (!e.passageTime) {
      row += dr;
      col += dc;
    }
    const startRow = row, startCol = col;
    while (isPassableCell(this.engine.grid, row, col, e.stats.canCrossWater) &&
           this.inPassage(e, { row, col })) {
      const key = row * GRID_SIZE + col;
      const owner = this.passageOwners.get(key);
      if (owner && !this.shouldYield(owner, e)) return;
      row += dr;
      col += dc;
    }
    while (row !== startRow || col !== startCol) {
      row -= dr;
      col -= dc;
      this.passageOwners.set(row * GRID_SIZE + col, e);
    }
  }

  shouldYield(e, ally) {
    const ahead = (ally.x - e.x) * ally.targetDirX + (ally.z - e.z) * ally.targetDirZ;
    if (ahead > 0 && ally.passageTime) return false;
    if (!!e.passageTime !== !!ally.passageTime) return !!ally.passageTime;
    if (e.passageTime && e.passageTime !== ally.passageTime) return e.passageTime < ally.passageTime;
    return ally.isBoss !== e.isBoss ? ally.isBoss : e.id > ally.id;
  }

  /**
   * When only 1-2 autonomous enemies remain in an exhausted wave and have been
   * unengaged for too long, break passive ambush/patrol and vector them toward the player.
   */
  updateLastUnitHunt(e, dt, { canSeePlayer, waveExhausted, liveAutonomousCount }) {
    const engine = this.engine;
    if (canSeePlayer || (e.sinceHit ?? Infinity) <= 1.0) {
      e.unengagedTimer = 0;
      e.lastUnitHunt = false;
      e.lastUnitHuntRefresh = 0;
      return;
    }
    if (!waveExhausted || liveAutonomousCount <= 0 || liveAutonomousCount > LAST_UNIT_MAX_COUNT) {
      e.unengagedTimer = 0;
      e.lastUnitHunt = false;
      e.lastUnitHuntRefresh = 0;
      return;
    }
    e.unengagedTimer = (e.unengagedTimer || 0) + dt;
    if (e.unengagedTimer < LAST_UNIT_IDLE_SEC) return;

    e.lastUnitHunt = true;
    e.lastUnitHuntRefresh = (e.lastUnitHuntRefresh || 0) - dt;
    if (e.lastUnitHuntRefresh <= 0 || !e.alertTarget || (e.alertTimer || 0) <= 0.5) {
      const random = e.behaviorRng ?? Math.random;
      e.lastUnitHuntRefresh = LAST_UNIT_HUNT_REFRESH_SEC;
      e.alertTarget = {
        x: engine.playerX + (random() - 0.5) * 4.0,
        z: engine.playerZ + (random() - 0.5) * 4.0,
      };
      e.alertTimer = Math.max(e.alertTimer || 0, 8.0);
      if (e.ai && !e.hasDetectedPlayer) {
        e.ai.state = 'alert_move';
        e.ai.lastKnownTargetPos = { x: engine.playerX, z: engine.playerZ };
      }
      if (e.movePlan && e.movePlan.id !== 'move_to_player') {
        e.movePlan = null;
        e.aiTimer = 0;
      }
    }
  }

  /**
   * Finds the nearest unobstructed passable cell around (worldX, worldZ),
   * preferring open cells with more passable neighbors.
   */
  findNearestClearCell(e, worldX, worldZ, radius, { maxRadiusCells = 6 } = {}) {
    const engine = this.engine;
    const origin = engine.worldToGrid(worldX, worldZ);
    const canCross = Boolean(e.stats?.canCrossWater);
    const avoidWrecks = !canTankCrushWreck({
      mass: e.stats?.totalMass ?? 0,
      hasDozer: Boolean(enemyHasWorkingModule(e, 'DOZER_BLADE')),
      isBoss: Boolean(e.isBoss),
    });
    const minPlayerDist = Math.max(radius + 2.5, 5.0);

    let best = null;
    let bestScore = -Infinity;
    for (let d = 1; d <= maxRadiusCells; d++) {
      for (let dr = -d; dr <= d; dr++) {
        for (let dc = -d; dc <= d; dc++) {
          if (Math.max(Math.abs(dr), Math.abs(dc)) !== d) continue;
          const r = origin.row + dr;
          const c = origin.col + dc;
          if (r < 1 || r >= GRID_SIZE - 1 || c < 1 || c >= GRID_SIZE - 1) continue;
          if (!isPassableCell(engine.grid, r, c, canCross)) continue;

          const pos = engine.gridToWorld(r, c);
          if (engine.checkTankWallCollision?.(pos.x, pos.z, radius, canCross)) continue;
          if (engine.checkTankEnemyCollision?.(e, pos.x, pos.z, radius)) continue;
          if (Math.hypot(pos.x - engine.playerX, pos.z - engine.playerZ) <= minPlayerDist) continue;
          if (avoidWrecks && engine.wreckController?.blocksCircle?.(pos.x, pos.z, radius)) continue;

          let openNeighbors = 0;
          if (isPassableCell(engine.grid, r - 1, c, canCross)) openNeighbors++;
          if (isPassableCell(engine.grid, r + 1, c, canCross)) openNeighbors++;
          if (isPassableCell(engine.grid, r, c - 1, canCross)) openNeighbors++;
          if (isPassableCell(engine.grid, r, c + 1, canCross)) openNeighbors++;

          const score = openNeighbors - d * 0.45;
          if (score > bestScore) {
            bestScore = score;
            best = { row: r, col: c, x: pos.x, z: pos.z };
          }
        }
      }
      if (best && bestScore >= 2.0) break;
    }
    return best;
  }

  /**
   * Long-term stuck watchdog: detects tanks that fail to displace over several seconds
   * (excluding active wall breaching that is dealing damage) and recovers them in two stages.
   */
  updateEnemyStuckWatchdog(e, dt, radius) {
    const engine = this.engine;
    // Waiting for traffic and immobilization are not navigation failures.
    const wantsToMove =
      (Math.hypot(e.targetDirX, e.targetDirZ) > 0.05 || Boolean(e.breachTarget)) &&
      !e.waitingForAlly && !enemyDurabilityModifiers(e).immobilized;
    if (!wantsToMove) {
      e.longStuckTimer = Math.max(0, (e.longStuckTimer || 0) - dt * 1.5);
      if (e.longStuckTimer === 0) {
        e._stuckStage = 0;
        e._stuckAnchorX = e.x;
        e._stuckAnchorZ = e.z;
        e._lastBreachHp = null;
      }
      return;
    }

    if (e._stuckAnchorX === undefined) {
      e._stuckAnchorX = e.x;
      e._stuckAnchorZ = e.z;
      e.longStuckTimer = 0;
      e._stuckStage = 0;
    }

    if (Math.hypot(e.x - e._stuckAnchorX, e.z - e._stuckAnchorZ) >= STUCK_CHECK_DIST) {
      e._stuckAnchorX = e.x;
      e._stuckAnchorZ = e.z;
      e.longStuckTimer = 0;
      e._stuckStage = 0;
      e._lastBreachHp = null;
      return;
    }

    if (e.breachTarget) {
      const cell = engine.grid[e.breachTarget.row]?.[e.breachTarget.col];
      if (cell && cell.hp > 0) {
        if (e._lastBreachHp !== null && e._lastBreachHp !== undefined && cell.hp < e._lastBreachHp) {
          e.longStuckTimer = 0;
          e._stuckStage = 0;
        }
        e._lastBreachHp = cell.hp;
      }
    } else {
      e._lastBreachHp = null;
    }

    e.longStuckTimer = (e.longStuckTimer || 0) + dt;

    if (e.longStuckTimer >= STUCK_STAGE1_SEC && !e._stuckStage) {
      e._stuckStage = 1;
      e.breachTarget = null;
      const escape = this.pickEscapeDirection(e, radius);
      if (escape) {
        e.yieldDirX = escape.x;
        e.yieldDirZ = escape.z;
        e.yieldTimer = 1;
      }
      if (e.movePlan) e.movePlan.done = true;
      if (e.brain) resetBrain(e.brain);
      e.aiTimer = 0;
    }

    if (e.longStuckTimer >= STUCK_STAGE2_SEC) {
      // Never relocate a live tank through walls or across a destroyed bridge.
      if (e.movePlan?.id === 'follow_route' && e.movePlan.success) {
        e.campaignPatrolIndex = (e.campaignPatrolIndex || 0) + 1;
      }
      e.movePlan = null;
      if (e.brain) resetBrain(e.brain);
      e.aiTimer = 0;
      e._stuckAnchorX = e.x;
      e._stuckAnchorZ = e.z;
      e.longStuckTimer = 0;
      e._stuckStage = 0;
      e._lastBreachHp = null;
    }
  }

  rebuildFrameEnemyCells(dt) {
    const engine = this.engine;
    this.passageOwners ??= new Map();
    this.passageOwners.clear();
    const list = (this._frameEnemyCells ||= []);
    list.length = 0;
    for (const ally of engine.enemies) {
      if (!ally || ally.hp <= 0 || ally._removed) continue;
      const ag = engine.worldToGrid(ally.x, ally.z);
      ally.passageTime = this.inPassage(ally, ag) ? (ally.passageTime || 0) + dt : 0;
      this.reservePassage(ally, ag);
      list.push({ enemy: ally, ag, key: ag.row * GRID_SIZE + ag.col });
    }
  }

  rebuildFrameWreckCells() {
    const set = (this._frameWreckCells ||= new Set());
    set.clear();
    const wrecks = this.engine.wreckController?.wrecks;
    if (!wrecks?.length) return;
    const lightTankRadius = 0.72;
    for (let i = 0; i < wrecks.length; i++) {
      const w = wrecks[i];
      const minDist = lightTankRadius + w.radius + 0.05;
      const minDistSq = minDist * minDist;
      const base = this.engine.worldToGrid(w.x, w.z);
      const reach = Math.ceil(minDist / TILE_SIZE);
      for (let dr = -reach; dr <= reach; dr++) {
        const r = base.row + dr;
        if (r < 0 || r >= GRID_SIZE) continue;
        for (let dc = -reach; dc <= reach; dc++) {
          const c = base.col + dc;
          if (c < 0 || c >= GRID_SIZE) continue;
          const p = this.engine.gridToWorld(r, c);
          if ((p.x - w.x) ** 2 + (p.z - w.z) ** 2 < minDistSq) {
            set.add(r * GRID_SIZE + c);
          }
        }
      }
    }
  }

  getBlockedCellsFor(e) {
    if (!this._frameWreckCells?.size) return null;
    if (
      canTankCrushWreck({
        mass: e.stats?.totalMass ?? 0,
        hasDozer: Boolean(enemyHasWorkingModule(e, 'DOZER_BLADE')),
        isBoss: Boolean(e.isBoss),
      })
    ) {
      return null;
    }
    return this._frameWreckCells;
  }

  getOccupiedCellsExcluding(e) {
    const set = (this._occupiedCellsSet ||= new Set());
    set.clear();
    const list = this._frameEnemyCells;
    if (list) {
      for (let i = 0; i < list.length; i++) {
        const entry = list[i];
        if (entry.enemy === e || entry.enemy.hp <= 0 || entry.enemy._removed) continue;
        if (this.passageOwners.get(entry.key) === e && this.shouldYield(entry.enemy, e)) continue;
        set.add(entry.key);
      }
      // Reservations are soft A* costs. A convoy can still use the only bridge.
      for (const [key, owner] of this.passageOwners) {
        if (owner !== e && owner.targetDirX * e.targetDirX + owner.targetDirZ * e.targetDirZ < 0) set.add(key);
      }
    } else {
      for (const ally of this.engine.enemies) {
        if (ally === e || ally.hp <= 0 || ally._removed) continue;
        const ag = this.engine.worldToGrid(ally.x, ally.z);
        set.add(ag.row * GRID_SIZE + ag.col);
      }
    }
    return set;
  }

  getAllyGoalsExcluding(e) {
    const goals = (this._allyGoalsScratch ||= []);
    goals.length = 0;
    const list = this._frameEnemyCells;
    if (list) {
      for (let i = 0; i < list.length; i++) {
        const entry = list[i];
        if (entry.enemy === e || entry.enemy.hp <= 0 || entry.enemy._removed) continue;
        if (entry.enemy.brain?.goal) goals.push(entry.enemy.brain.goal);
        goals.push(entry.ag);
      }
    } else {
      for (const ally of this.engine.enemies) {
        if (ally === e || ally.hp <= 0 || ally._removed) continue;
        if (ally.brain?.goal) goals.push(ally.brain.goal);
        goals.push(this.engine.worldToGrid(ally.x, ally.z));
      }
    }
    return goals;
  }

  /**
   * Synchronizes an enemy tank's visual opacity, mesh visibility, and debug HP bar
   * with line-of-sight, HQ perimeter, and recon drone reveal state.
   */
  syncEnemyVisibility(e, dt, distToPlayer) {
    const engine = this.engine;
    const vis = this.getEnemyVisibilityState(e, distToPlayer);
    if (e.enemyClass === EnemyClass.STEALTH && e.rig.stealthMaterials) {
      const moving = Math.hypot(e.targetDirX, e.targetDirZ) > 0.05;
      const targetOpacity =
        !vis.hasVision && !vis.spottedByDrone && !vis.spottedByHq
          ? 0.0
          : vis.stealthRevealed
          ? 0.96
          : moving
          ? 0.3
          : 0.12;
      let currentOpacity = 0;
      for (const mat of e.rig.stealthMaterials) {
        mat.opacity = THREE.MathUtils.damp(mat.opacity, targetOpacity, 8, dt);
        currentOpacity = mat.opacity;
      }
      if (e.rig.root) e.rig.root.visible = currentOpacity > 0.015;
      if (e.rig.shadowMesh) e.rig.shadowMesh.visible = currentOpacity > 0.15;
      if (e.rig.hpBarBg && e.rig.hpBarFill) {
        e.rig.hpBarBg.visible = engine.aiDebugMode;
        e.rig.hpBarFill.visible = engine.aiDebugMode;
      }
    } else if (e.rig?.fadeMaterials?.length) {
      const visibleToPlayer = vis.hasVision;
      const targetOpacity = visibleToPlayer ? 1.0 : 0.0;
      const prevOpacity = e.visibilityOpacity ?? 1.0;
      const nextOpacity = engine.hardMode
        ? THREE.MathUtils.damp(prevOpacity, targetOpacity, 8, dt)
        : 1.0;
      e.visibilityOpacity = nextOpacity;
      const lastApplied = e._lastAppliedOpacity ?? 1.0;
      const materialsSwapped = e._lastFadeMaterials !== e.rig.fadeMaterials;
      const needsMatUpdate =
        materialsSwapped ||
        Math.abs(lastApplied - nextOpacity) > 0.004 ||
        (engine.hardMode && !e._hardModeFadeInit && nextOpacity < 0.99);
      if (needsMatUpdate) {
        e._lastAppliedOpacity = nextOpacity;
        e._lastFadeMaterials = e.rig.fadeMaterials;
        const enableTransparent = engine.hardMode && (e._hardModeFadeInit || nextOpacity < 0.99);
        if (enableTransparent) e._hardModeFadeInit = true;
        for (const mat of e.rig.fadeMaterials) {
          mat.opacity = nextOpacity;
          if (enableTransparent && !mat.transparent) {
            mat.transparent = true;
            mat.needsUpdate = true;
          } else if (!engine.hardMode && mat.transparent) {
            mat.transparent = false;
            mat.needsUpdate = true;
          }
        }
      }
      if (e.rig.root) e.rig.root.visible = nextOpacity > 0.015;
      if (e.rig.shadowMesh) e.rig.shadowMesh.visible = nextOpacity > 0.15;
      if (e.rig.hpBarBg && e.rig.hpBarFill) {
        e.rig.hpBarBg.visible = engine.aiDebugMode;
        e.rig.hpBarFill.visible = engine.aiDebugMode;
      }
    }
  }

  updateEnemies(dt, elapsed) {
    const engine = this.engine;
    const empStunned = engine.empTimer > 0;
    const spottedLastFrame = Boolean(engine.playerSpottedByEnemies);
    engine.playerSpottedByEnemies = false;
    engine.updateSquadDirector?.(dt, spottedLastFrame);
    this.rebuildFrameEnemyCells(dt);
    this.rebuildFrameWreckCells();

    const waveExhausted = this.isCurrentWaveExhausted();
    let liveAutonomousCount = 0;
    for (const u of engine.enemies) {
      if (u && u.hp > 0 && !u._removed && isAutonomous(u)) liveAutonomousCount++;
    }

    const enemiesSnapshot = [...engine.enemies];
    for (let i = enemiesSnapshot.length - 1; i >= 0; i--) {
      const e = enemiesSnapshot[i];
      if (!e || e.hp <= 0 || e._removed) continue;
      if (e.phaseShieldTimer > 0) {
        e.phaseShieldTimer = Math.max(0, e.phaseShieldTimer - dt);
        engine.bossCombat.syncPhaseShieldVisual(e, elapsed);
      } else if (e.phaseShieldMesh?.visible) {
        e.phaseShieldMesh.visible = false;
      }

      if (e.deckFire > 0) {
        const burning = Math.min(dt, e.deckFire);
        e.deckFire -= burning;
        engine.damageEnemy(e, burning * SHIP_RULES.fireDamagePerSecond);
        if (e.hp <= 0 || e._removed) continue;
      }
      if (e.empTimer > 0) {
        e.empTimer = Math.max(0, e.empTimer - dt);
      }

      // JAMMER units carry hardened EMP shielding by design and cannot be stunned by EMP.
      if ((empStunned || (e.empTimer || 0) > 0) && !hasJammerModule(e)) {
        // Keep fog-of-war / stealth / recon drone visibility responsive while stunned.
        const distToPlayer = Math.hypot(engine.playerX - e.x, engine.playerZ - e.z);
        this.syncEnemyVisibility(e, dt, distToPlayer);
        if (Math.random() < 0.12) {
          engine.spawnSparks(e.x, 0.9, e.z, 0x06b6d4, 2);
        }
        continue;
      }

      e.aiTimer -= dt;
      e.fireCooldown -= dt;
      e.specialCooldown -= dt;
      if (e.apsRearmTimer > 0) e.apsRearmTimer = Math.max(0, e.apsRearmTimer - dt);
      if (e.isBoss && e.apsCharges < e.apsMaxCharges) {
        e.apsRechargeTimer -= dt;
        if (e.apsRechargeTimer <= 0) {
          e.apsCharges += 1;
          e.apsRechargeTimer = e.bossConfig.aps.RECHARGE_SEC;
        }
      }
      if (e.randomShotTimer > 0) e.randomShotTimer -= dt;
      if (e.turrets?.length) {
        for (const t of e.turrets) {
          t.fireCooldown -= dt;
          if (t.randomShotTimer > 0) t.randomShotTimer -= dt;
        }
      }
      if (e.enemyClass === EnemyClass.BOSS_HYDRA) {
        e.hydraMissileCooldown -= dt;
        if (e.hydraFlameCooldown > 0) e.hydraFlameCooldown = Math.max(0, e.hydraFlameCooldown - dt);
      } else if (e.enemyClass === EnemyClass.BOSS_MAMMOTH) {
        e.mammothMissileCooldown -= dt;
      } else if (e.enemyClass === EnemyClass.BOSS_INFERNO) {
        e.infernoMissileCooldown -= dt;
        if (e.infernoDashCooldown > 0 && !(e.infernoDashWindup > 0) && !(e.infernoDashTimer > 0)) {
          e.infernoDashCooldown -= dt;
        }
      } else if (e.enemyClass === EnemyClass.MISSILES) {
        if (e.strikerMissileCooldown > 0) e.strikerMissileCooldown -= dt;
      }
      if (e.stealthRevealTimer > 0) e.stealthRevealTimer -= dt;
      if (e.radioCooldown > 0) e.radioCooldown -= dt;
      if (e.alertTimer > 0) {
        e.alertTimer -= dt;
        if (e.alertTimer <= 0) {
          e.alertTimer = 0;
          e.alertTarget = null;
          if (e.ai && !e.hasDetectedPlayer) {
            e.ai.state = 'patrol';
          }
        }
      }

      if (e.rig.radarDish) {
        e.rig.radarDish.rotation.y = elapsed * 3.5;
      }

      // Scenario actor (sim/behavior/modes.js): the director moves, aims and fires it; only the
      // passive world runs here. Damage, phase gates, mines and fire reach it like any tank.
      if (!isAutonomous(e)) {
        const actorDistToPlayer = Math.hypot(engine.playerX - e.x, engine.playerZ - e.z);
        this.syncEnemyVisibility(e, dt, actorDistToPlayer);
        if (inContactRange(e, actorDistToPlayer) && engine.enemyCombat.spendContactEnemy(e)) continue;
        if (e.hp <= 0 || e._removed) continue;
        this.applyActorGroundContact(e);
        if (e.hp <= 0 || e._removed) continue;
        this.syncEnemyRig(e, dt, elapsed);
        continue;
      }

      const toPlayerX = engine.playerX - e.x;
      const toPlayerZ = engine.playerZ - e.z;
      const distToPlayer = Math.hypot(toPlayerX, toPlayerZ);

      const baseSightRadius =
        e.sightRadius ?? ENEMY_VISIBILITY.DEFAULT_SIGHT_RADIUS;
      const effectiveSightRadius = engine.inForest
        ? Math.min(baseSightRadius, ENEMY_VISIBILITY.FOREST_SIGHT_RADIUS)
        : baseSightRadius;

      const canSeePlayer =
        !engine.inSmoke &&
        distToPlayer <= effectiveSightRadius &&
        engine.hasLineOfSight(e.x, e.z, engine.playerX, engine.playerZ);

      if (canSeePlayer) {
        const newlySpotted = !e.hasDetectedPlayer;
        e.hasDetectedPlayer = true;
        engine.playerSpottedByEnemies = true;
        e.alertTarget = { x: engine.playerX, z: engine.playerZ };
        e.alertTimer =
          ENEMY_VISIBILITY.MEMORY_DURATION_SEC;
        if (e.ai) {
          e.ai.state = 'engage';
          e.ai.lastKnownTargetPos = { x: engine.playerX, z: engine.playerZ };
        }
        if (newlySpotted || e.radioCooldown <= 0) {
          engine.broadcastPlayerLocationFrom?.(e, engine.playerX, engine.playerZ);
        }
      } else {
        e.hasDetectedPlayer = false;
        if (e.alertTarget && e.alertTimer > 0) {
          const distToAlert = Math.hypot(
            e.alertTarget.x - e.x,
            e.alertTarget.z - e.z
          );
          if (distToAlert <= ENEMY_VISIBILITY.ALERT_ARRIVAL_RADIUS) {
            e.alertTarget = null;
            e.alertTimer = 0;
            if (e.ai) e.ai.state = 'patrol';
          }
        }
      }

      // Seconds since the last hit (take_cover & last-unit hunt)
      e.sinceHit = e.prevHp !== undefined && e.hp < e.prevHp ? 0 : (e.sinceHit ?? Infinity) + dt;
      e.prevHp = e.hp;
      this.updateLastUnitHunt(e, dt, { canSeePlayer, waveExhausted, liveAutonomousCount });

      const hasActiveAlert = Boolean(e.alertTarget && e.alertTimer > 0);
      const navTargetX = canSeePlayer
        ? engine.playerX
        : hasActiveAlert
        ? e.alertTarget.x
        : e.isBoss && !engine.inSmoke
        ? engine.playerX
        : null;
      const navTargetZ = canSeePlayer
        ? engine.playerZ
        : hasActiveAlert
        ? e.alertTarget.z
        : e.isBoss && !engine.inSmoke
        ? engine.playerZ
        : null;

      this.syncEnemyVisibility(e, dt, distToPlayer);

      if (hasJammerModule(e)) {
        e.jammerWaveTimer = (e.jammerWaveTimer ?? 0.35) - dt;
        if (e.jammerWaveTimer <= 0) {
          if (this.isEnemyVisibleToPlayer(e)) {
            e.jammerWaveTimer = 2.4 + Math.random() * 0.5;
            engine.fx?.jammerPulse?.(
              e.x,
              0.25,
              e.z,
              JAMMER_ECM.RADAR_RADIUS_CELLS * 0.5 * TILE_SIZE,
              () => ({ x: engine.playerX, z: engine.playerZ })
            );
          } else {
            e.jammerWaveTimer = 0.2;
          }
        }
      }

      if (inContactRange(e, distToPlayer) && engine.enemyCombat.spendContactEnemy(e)) continue;
      if (e.hp <= 0 || e._removed) continue;

      const halfArena = (GRID_SIZE * TILE_SIZE) / 2;
      const arenaInset = e.isBoss ? 1.25 : 1.0;
      const isInsideArena = (x, z) =>
        Math.abs(x) <= halfArena - arenaInset && Math.abs(z) <= halfArena - arenaInset;

      // Leave the solid factory footprint before handing movement to normal pathfinding.
      if (e.entryTarget?.factory) {
        const { x, z } = e.entryTarget;
        const distance = Math.hypot(x - e.x, z - e.z);
        const step = Math.min(distance, Math.max(2.4, e.stats.moveSpeed * TILE_SIZE) * dt);
        const fraction = distance ? step / distance : 1;
        const nextX = e.x + (x - e.x) * fraction;
        const nextZ = e.z + (z - e.z) * fraction;
        if (!engine.checkTankEnemyCollision(e, nextX, nextZ, e.hitRadius) &&
            Math.hypot(nextX-engine.playerX, nextZ-engine.playerZ) >= e.hitRadius + TANK_HIT_RADIUS.PLAYER) {
          e.x = nextX;
          e.z = nextZ;
          if (step >= distance) e.entryTarget = null;
        }
        this.syncEnemyRig(e, dt, elapsed);
        continue;
      }

      // Cross the out-of-bounds entry strip while keeping turret & gunnery combat-ready
      if (e.entryTarget) {
        e.entryElapsed = (e.entryElapsed || 0) + dt;
        const toTgtX = e.entryTarget.x - e.x;
        const toTgtZ = e.entryTarget.z - e.z;
        const distToTgt = Math.hypot(toTgtX, toTgtZ);
        if (isInsideArena(e.x, e.z) || distToTgt <= 0.05) {
          e.entryTarget = null;
          e.entryElapsed = 0;
        } else {
          e.targetDirX = toTgtX / distToTgt;
          e.targetDirZ = toTgtZ / distToTgt;
          const desiredAngle = Math.atan2(e.targetDirX, e.targetDirZ);
          e.hullAngle = engine.lerpAngle
            ? engine.lerpAngle(e.hullAngle, desiredAngle, 10 * dt)
            : stepAngleTowards(e.hullAngle, desiredAngle, 10 * dt);
          const worldSpeed = Math.max(2.4, e.stats.moveSpeed * TILE_SIZE);
          const entryRadius = e.isBoss ? 1.12 : 0.72;
          const nextEntryX = e.x + e.targetDirX * worldSpeed * dt;
          const nextEntryZ = e.z + e.targetDirZ * worldSpeed * dt;
          if (!engine.checkTankEnemyCollision?.(e, nextEntryX, e.z, entryRadius)) {
            e.x = nextEntryX;
          }
          if (!engine.checkTankEnemyCollision?.(e, e.x, nextEntryZ, entryRadius)) {
            e.z = nextEntryZ;
          }
          if (isInsideArena(e.x, e.z)) {
            e.entryTarget = null;
            e.entryElapsed = 0;
          } else if (e.entryElapsed >= ENTRY_STUCK_MAX_SEC) {
            const clear = this.findNearestClearCell(e, e.entryTarget.x, e.entryTarget.z, entryRadius, {
              maxRadiusCells: 5,
            });
            if (clear) e.entryTarget = { x: clear.x, z: clear.z };
            e.entryElapsed = 0;
          }
        }
      }

      if (!e.entryTarget) {
        const entrySafeRadius = e.isBoss ? 1.12 : 0.72;
        const maxBound = halfArena - entrySafeRadius - 0.02;
        if (Math.abs(e.x) > maxBound) e.x = Math.sign(e.x) * maxBound;
        if (Math.abs(e.z) > maxBound) e.z = Math.sign(e.z) * maxBound;
        const roleTarget = engine.enemyRoleTarget?.(e, { canSeePlayer, hasActiveAlert, spotted: spottedLastFrame }) ?? null;
        engine.updateEnemyMovement?.(e, dt, elapsed, {
          canSeePlayer,
          hasActiveAlert,
          navTargetX,
          navTargetZ,
          spotted: spottedLastFrame,
          distToPlayer,
          roleTarget,
        });

        let dashSpeedMult = 1.0;
        if (e.enemyClass === EnemyClass.BOSS_INFERNO) {
          dashSpeedMult = engine.updateInfernoDash(e, dt, {
            canSeePlayer,
            toPlayerX,
            toPlayerZ,
            distToPlayer,
          });
          if (e.hp <= 0 || e._removed) continue;
        }

        const hpRatio = e.hp / e.maxHp;
        const lowSpeedMult =
          !e.isBoss && hpRatio <= DURABILITY.LOW_RATIO ? DURABILITY.LOW_SPEED_MULT : 1.0;
        const durMods = enemyDurabilityModifiers(e);
        const { row: eRow, col: eCol } = engine.worldToGrid?.(e.x, e.z) ?? { row: 0, col: 0 };
        const eCell = engine.grid?.[eRow]?.[eCol];
        if (eCell?.type === TileType.RUBBLE && enemyHasWorkingModule(e, 'DOZER_BLADE')) {
          engine.terrainDestruction?.clearRubbleCell?.(eCell);
        }
        const eAllTerrain = Boolean(e.stats.canHover || e.stats.allTerrain);
        const tileMove = cellMovement(eCell, { allTerrain: eAllTerrain, isBoss: e.isBoss, isEnemy: true });
        const terrainSpeedMult =
          eCell?.type === TileType.DEEP_WATER && !e.stats.canHover
            ? e.stats.waterSpeedMultiplier || 0.6
            : tileMove?.speedMultiplier ?? 1.0;
        const chargeSpeedMult = e.brainCharging ? 1.25 : 1.0;
        if (e.wreckSlowTimer > 0) e.wreckSlowTimer = Math.max(0, e.wreckSlowTimer - dt);
        const wreckSlowMult = e.wreckSlowTimer > 0 ? WRECK_SLOW_MULTIPLIER : 1.0;
        if (e.hedgehogSlowTimer > 0) e.hedgehogSlowTimer = Math.max(0, e.hedgehogSlowTimer - dt);
        const hedgehogSlowMult = e.hedgehogSlowTimer > 0 ? HEDGEHOG_CRUSH_SLOW_MULT : 1.0;
        // Rough ground (STONE) caps the top speed in cells per second instead of scaling it.
        const worldSpeed = Math.min(
          (tileMove?.maxSpeedCells ?? Infinity) * TILE_SIZE,
          e.stats.moveSpeed *
            TILE_SIZE *
            lowSpeedMult *
            (durMods.immobilized ? 0 : 1.0) *
            terrainSpeedMult *
            dashSpeedMult *
            chargeSpeedMult *
            wreckSlowMult *
            hedgehogSlowMult
        );

        if (!e.passageTime && !(e.yieldTimer > 0) && !e.indirectAim) {
          const ahead = engine.worldToGrid(e.x + e.targetDirX * TILE_SIZE, e.z + e.targetDirZ * TILE_SIZE);
          const owner = this.passageOwners.get(ahead.row * GRID_SIZE + ahead.col);
          if (owner && owner !== e && owner.targetDirX * e.targetDirX + owner.targetDirZ * e.targetDirZ < 0) {
            const escape = this.pickEscapeDirection(e, e.hitRadius);
            e.yieldDirX = escape?.x ?? 0;
            e.yieldDirZ = escape?.z ?? 0;
            e.yieldTimer = 0.9;
            e.aiTimer = 0;
          }
        }
        if (e.yieldTimer > 0) {
          e.yieldTimer -= dt;
          if (e.yieldDirX !== undefined && e.yieldDirZ !== undefined) {
            e.targetDirX = e.yieldDirX;
            e.targetDirZ = e.yieldDirZ;
          }
        }

        // HOWITZER holds position while aiming an indirect-fire shot.
        if (e.indirectAim) {
          e.targetDirX = 0;
          e.targetDirZ = 0;
          e.brainHolding = true;
        }

        // Back out of a narrow lane without turning the hull into oncoming traffic.
        const reverse = e.yieldTimer > 0 && !e.stats.canHover &&
          Math.sin(e.hullAngle) * e.targetDirX + Math.cos(e.hullAngle) * e.targetDirZ < -0.7;
        const driveSign = reverse ? -1 : 1;
        const desiredHull = Math.atan2(e.targetDirX * driveSign, e.targetDirZ * driveSign);
        const hullTurnRate = durMods.immobilized ? 0 : getEnemyHullTurnRate(e);
        if (e.enemyClass === EnemyClass.BOSS_TITAN && canSeePlayer) {
          const turnRate = e.titanOverload ? TITAN.HULL_TURN_RATE_OVERLOAD : TITAN.HULL_TURN_RATE;
          const bearingToPlayer = Math.atan2(toPlayerX, toPlayerZ);
          // Angle the hull ~20 deg inside the frontal Aegis cone so both front and rear turrets unmask past the central citadel
          const angleSign = normalizeAngleSigned(e.hullAngle - bearingToPlayer) >= 0 ? 1 : -1;
          const dreadnoughtHeading = bearingToPlayer + angleSign * 0.34;
          e.hullAngle = engine.lerpAngle(e.hullAngle, dreadnoughtHeading, turnRate * dt);
        } else if (Math.hypot(e.targetDirX, e.targetDirZ) > 0.05) {
          e.hullHoldReactTimer = null;
          e.hullAngle = stepAngleTowards(e.hullAngle, desiredHull, hullTurnRate * dt);
        } else if (e.brainHolding && canSeePlayer) {
          const desiredHull = Math.atan2(toPlayerX, toPlayerZ);
          const angleDiff = Math.abs(normalizeAngleSigned(desiredHull - e.hullAngle));
          if (angleDiff > HULL_FLANK_ANGLE_THRESHOLD_RAD) {
            if (e.hullHoldReactTimer == null) {
              e.hullHoldReactTimer = HULL_HOLD_REACTION_DELAY_SEC;
            }
            if (e.hullHoldReactTimer > 0) {
              e.hullHoldReactTimer = Math.max(0, e.hullHoldReactTimer - dt);
            } else {
              e.hullAngle = stepAngleTowards(e.hullAngle, desiredHull, hullTurnRate * dt);
            }
          } else {
            e.hullHoldReactTimer = null;
            e.hullAngle = stepAngleTowards(e.hullAngle, desiredHull, hullTurnRate * dt);
          }
        } else {
          e.hullHoldReactTimer = null;
        }

        let moveDirX = e.targetDirX;
        let moveDirZ = e.targetDirZ;
        const hasMoveTarget = Math.hypot(e.targetDirX, e.targetDirZ) > 0.1;
        if (hasMoveTarget && e.enemyClass !== EnemyClass.BOSS_TITAN && !e.stats?.canHover) {
          const angleError = Math.abs(normalizeAngleSigned(desiredHull - e.hullAngle));
          const driveScale = angleError >= Math.PI * 0.45 ? 0 : driveSign * Math.cos(angleError);
          moveDirX = Math.sin(e.hullAngle) * driveScale;
          moveDirZ = Math.cos(e.hullAngle) * driveScale;
        }

        const startX = e.x;
        const startZ = e.z;
        const radius = e.isBoss ? 1.12 : 0.72;
        const nextX = e.x + moveDirX * worldSpeed * dt;
        const nextZ = e.z + moveDirZ * worldSpeed * dt;
        const moveMag = Math.hypot(moveDirX, moveDirZ);
        const isTryingToMove = moveMag > 0.05;

        const enemyMass = e.stats?.totalMass ?? 0;
        const enemyHasDozer = Boolean(enemyHasWorkingModule(e, 'DOZER_BLADE'));
        if (isTryingToMove) {
          engine.enemyCombat?.crushBoxObstacles?.(nextX, e.z, radius, false);
          if (e.hp <= 0 || e._removed) continue;
          const contX = engine.enemyCombat?.crushContainerObstacles?.(nextX, e.z, radius, {
            mass: enemyMass,
            hasDozer: enemyHasDozer,
            isBoss: Boolean(e.isBoss),
            canHover: Boolean(e.stats?.canHover),
          });
          if (contX?.slow) e.wreckSlowTimer = WRECK_SLOW_DURATION;
          if (e.isBoss) {
            engine.crushBossObstacles?.(nextX, e.z, radius);
            if (engine.enemyCombat?.crushHedgehogObstacles?.(nextX, e.z, radius)) {
              e.hedgehogSlowTimer = HEDGEHOG_CRUSH_SLOW_DURATION;
            }
          }
        }
        const wreckX = engine.wreckController?.resolveTankInteraction?.(nextX, e.z, radius, {
          mass: enemyMass,
          hasDozer: enemyHasDozer,
          isBoss: Boolean(e.isBoss),
          curX: e.x,
          curZ: e.z,
        });
        if (wreckX?.slow) e.wreckSlowTimer = WRECK_SLOW_DURATION;
        if (
          !wreckX?.blocked &&
          !engine.checkTankWallCollision?.(nextX, e.z, radius, e.stats.canCrossWater) &&
          !engine.checkTankEnemyCollision?.(e, nextX, e.z, radius) &&
          Math.hypot(nextX - engine.playerX, e.z - engine.playerZ) > radius + 0.72
        ) {
          e.x = nextX;
        }

        if (isTryingToMove) {
          engine.enemyCombat?.crushBoxObstacles?.(e.x, nextZ, radius, false);
          if (e.hp <= 0 || e._removed) continue;
          const contZ = engine.enemyCombat?.crushContainerObstacles?.(e.x, nextZ, radius, {
            mass: enemyMass,
            hasDozer: enemyHasDozer,
            isBoss: Boolean(e.isBoss),
            canHover: Boolean(e.stats?.canHover),
          });
          if (contZ?.slow) e.wreckSlowTimer = WRECK_SLOW_DURATION;
          if (e.isBoss) {
            engine.crushBossObstacles?.(e.x, nextZ, radius);
            if (engine.enemyCombat?.crushHedgehogObstacles?.(e.x, nextZ, radius)) {
              e.hedgehogSlowTimer = HEDGEHOG_CRUSH_SLOW_DURATION;
            }
          }
        }
        const wreckZ = engine.wreckController?.resolveTankInteraction?.(e.x, nextZ, radius, {
          mass: enemyMass,
          hasDozer: enemyHasDozer,
          isBoss: Boolean(e.isBoss),
          curX: e.x,
          curZ: e.z,
        });
        if (wreckZ?.slow) e.wreckSlowTimer = WRECK_SLOW_DURATION;
        if (
          !wreckZ?.blocked &&
          !engine.checkTankWallCollision?.(e.x, nextZ, radius, e.stats.canCrossWater) &&
          !engine.checkTankEnemyCollision?.(e, e.x, nextZ, radius) &&
          Math.hypot(e.x - engine.playerX, nextZ - engine.playerZ) > radius + 0.72
        ) {
          e.z = nextZ;
        }
        if (isTryingToMove) {
          const propHit = engine.terrainDestruction?.crushPropsNear?.(e.x, e.z, radius + 0.25, {
            rammerAngle: e.hullAngle,
            rammerX: e.x,
            rammerZ: e.z,
          });
          if (propHit?.crushedCarWreck && !e.isBoss && !enemyHasDozer) {
            e.wreckSlowTimer = Math.max(e.wreckSlowTimer || 0, WRECK_SLOW_DURATION);
          }
        }

        const distMoved = Math.hypot(e.x - startX, e.z - startZ);

        if (isTryingToMove && distMoved < 0.2 * dt * worldSpeed * moveMag) {
          if (e.yieldTimer > 0) {
            e.yieldTimer = 0;
            e.aiTimer = 0;
          }
          e.stuckTimer = (e.stuckTimer || 0) + dt;
          e.aiTimer = 0;

          // 1. Check if blocked by a destructible wall directly ahead (armed tanks only):
          if (e.armed !== false && e.stuckTimer > 0.35 && !e.breachTarget) {
            const checkDist = radius + 0.85;
            const aheadX = e.x + (e.targetDirX || Math.sin(e.hullAngle)) * checkDist;
            const aheadZ = e.z + (e.targetDirZ || Math.cos(e.hullAngle)) * checkDist;
            const aheadGrid = engine.worldToGrid(aheadX, aheadZ);
            const aheadCell = engine.grid[aheadGrid.row]?.[aheadGrid.col];
            const canFlameBreach = e.enemyClass !== EnemyClass.FLAMETHROWER;
            if (
              aheadCell &&
              (aheadCell.type === TileType.BOXES ||
                (canFlameBreach &&
                  (aheadCell.type === TileType.BRICK ||
                    aheadCell.type === TileType.CONTAINER ||
                    aheadCell.type === TileType.CONCRETE ||
                    aheadCell.type === TileType.HOUSE_1 ||
                    aheadCell.type === TileType.HOUSE_2))) &&
              aheadCell.hp > 0
            ) {
              const cellCenter = engine.gridToWorld(aheadGrid.row, aheadGrid.col);
              e.breachTarget = {
                row: aheadGrid.row,
                col: aheadGrid.col,
                x: cellCenter.x,
                z: cellCenter.z,
              };
              e.targetDirX = 0;
              e.targetDirZ = 0;
              e.stuckTimer = 0;
            }
          }

          // 2. Check if jammed with an ally or corner/border:
          if (e.stuckTimer > 0.55 && (e.yieldTimer || 0) <= 0) {
            const aheadDist = radius + 1.2;
            const aheadX = e.x + e.targetDirX * aheadDist;
            const aheadZ = e.z + e.targetDirZ * aheadDist;
            let blockingAlly = null;
            let minAllyDist = Infinity;
            for (const ally of engine.enemies) {
              if (ally === e || ally.hp <= 0) continue;
              const d = Math.hypot(ally.x - aheadX, ally.z - aheadZ);
              if (d < 1.4 && d < minAllyDist) {
                minAllyDist = d;
                blockingAlly = ally;
              }
            }

            e.waitingForAlly = Boolean(blockingAlly);
            const canYield = !blockingAlly || (!(blockingAlly.yieldTimer > 0) && this.shouldYield(e, blockingAlly));
            const escape = canYield ? engine.pickEscapeDirection(e, radius) : null;
            if (escape) {
              e.yieldTimer = blockingAlly ? 0.9 + (e.id % 3) * 0.2 : 0.6;
              e.yieldDirX = escape.x;
              e.yieldDirZ = escape.z;
              e.targetDirX = escape.x;
              e.targetDirZ = escape.z;
            }
            if (e.movePlan?.path) {
              e.movePlan.pathIdx = e.movePlan.path.length;
            }
            e.aiTimer = 0;
            e.stuckTimer = 0;
          }
        } else {
          e.waitingForAlly = false;
          e.stuckTimer = Math.max(0, (e.stuckTimer || 0) - dt * 2);
        }
        this.updateEnemyStuckWatchdog(e, dt, radius);
      }

      // Special slot & gunnery remain active even while crossing the border onto the arena.
      const brainActive = Boolean(!e.entryTarget && e.brain && e.brain.tactic !== 'idle');
      updateAbilities(e, engine, { brainActive, canSeePlayer });
      if (e.hp <= 0 || e._removed) continue;

      engine.updateEnemyGunnery?.(e, dt, {
        canSeePlayer,
        hasActiveAlert,
        navTargetX,
        navTargetZ,
        spotted: spottedLastFrame,
        distToPlayer,
        toPlayerX,
        toPlayerZ,
      });
      if (e.hp <= 0 || e._removed) continue;

      this.syncEnemyRig(e, dt, elapsed);
    }

    engine.resolveEnemyCollisions?.();
    for (let i = 0; i < engine.enemies.length; i++) {
      const e = engine.enemies[i];
      if (!e?.rig?.root) continue;
      e.rig.root.position.x = e.x;
      e.rig.root.position.z = e.z;
    }

    engine.updateAiDebugOverlay?.();
  }

  /** Moves the enemy model to the simulated tank and updates damage FX and the HP bar. */
  syncEnemyRig(e, dt, elapsed) {
    const engine = this.engine;
    const groundY = engine.getGroundHeightAt?.(e.x, e.z, { ramp: 0.85 }) || 0;
    const enemyHoverY =
      groundY +
      (e.stats.canHover
        ? 0.05 + Math.sin(elapsed * 4.0 + e.id) * 0.012
        : TANK_RIDE_HEIGHT);
    e.rig.root.position.set(e.x, enemyHoverY, e.z);
    e.rig.hull.rotation.order = 'YXZ';
    e.rig.hull.rotation.y = e.hullAngle;
    const rockDecay = Math.exp(-12 * dt);
    e.hitRockX = (e.hitRockX || 0) * rockDecay;
    e.hitRockZ = (e.hitRockZ || 0) * rockDecay;
    if (Math.abs(e.hitRockX) < 1e-4) e.hitRockX = 0;
    if (Math.abs(e.hitRockZ) < 1e-4) e.hitRockZ = 0;
    e.rig.hull.rotation.x = e.hitRockX;
    e.rig.hull.rotation.z = e.hitRockZ;
    engine.driveGear?.(e.rig, e, e.x, e.z, e.hullAngle);
    engine.syncEnemyTurretVisuals?.(e, dt);

    const enemyDmgTier = getTankDamageTier(e.hp, e.maxHp);
    syncTankDamageMaterials(e.rig, enemyDmgTier);
    if (e.rig.root.visible !== false) {
      stepTankDamageParticles(engine.fx, e, dt, {
        x: e.x,
        y: enemyHoverY,
        z: e.z,
        hullAngle: e.hullAngle,
        tier: enemyDmgTier,
        scale: e.isBoss ? 1.45 : 1.0,
        engineDamaged: (e.durability?.components.engine ?? 100) < 50,
        trackDamaged: (e.durability?.components.chassis ?? 100) < 50,
      });
    }

    if (e.rig.hpBarFill) {
      e.rig.hpBarFill.scale.x = Math.max(0.01, e.hp / e.maxHp);
    }
  }

  /**
   * Ground a scenario actor was moved onto: it crushes props and rubble the way a
   * driving tank does (rubble needs a dozer blade).
   */
  applyActorGroundContact(e) {
    const engine = this.engine;
    const moved = e.actorLastX === undefined || Math.hypot(e.x - e.actorLastX, e.z - e.actorLastZ) > 0.001;
    e.actorLastX = e.x;
    e.actorLastZ = e.z;
    if (!moved) return;
    const { row, col } = engine.worldToGrid(e.x, e.z);
    const cell = engine.grid?.[row]?.[col];
    const hasDozer = Boolean(enemyHasWorkingModule(e, 'DOZER_BLADE'));
    if (cell?.type === TileType.RUBBLE && hasDozer) engine.terrainDestruction?.clearRubbleCell?.(cell);
    const propHit = engine.terrainDestruction?.crushPropsNear?.(e.x, e.z, (e.isBoss ? 1.12 : 0.72) + 0.25, {
      rammerAngle: e.hullAngle,
      rammerX: e.x,
      rammerZ: e.z,
    });
    if (propHit?.crushedCarWreck && !e.isBoss && !hasDozer) {
      e.wreckSlowTimer = Math.max(e.wreckSlowTimer || 0, WRECK_SLOW_DURATION);
    }
  }

  /**
   * Switches an enemy's behavior mode (sim/behavior/modes.js). Clears its movement order,
   * brain and Gunner. With `aware` (default) the tank starts with the player's current
   * position known and engages once it runs its own AI; without it, it starts unaware.
   */
  setBehavior(e, mode, { aware = true } = {}) {
    const engine = this.engine;
    if (!e || e.hp <= 0 || e._removed) return;
    e.behaviorMode = resolveBehaviorMode(mode);
    e.movePlan = null;
    e.indirectAim = null;
    e.breachTarget = null;
    e.entryTarget = null;
    e.brainHolding = false;
    e.brainCharging = false;
    e.stuckTimer = 0;
    e.yieldTimer = 0;
    e.aiTimer = 0;
    e.targetDirX = 0;
    e.targetDirZ = 0;
    resetBrain(e.brain);
    const gunners = new Set([e.gunner, ...(e.turrets ?? []).map((t) => t.gunner)].filter(Boolean));
    for (const gunner of gunners) {
      gunner.contactTime = 0;
      gunner.lostTime = 999;
      gunner.targetKey = null;
      gunner.shot = null;
    }
    if (aware) {
      const known = { x: engine.playerX, z: engine.playerZ };
      e.hasDetectedPlayer = true;
      e.alertTarget = { ...known };
      e.alertTimer = ENEMY_VISIBILITY.MEMORY_DURATION_SEC;
      if (e.ai) {
        e.ai.state = 'engage';
        e.ai.lastKnownTargetPos = { ...known };
      }
    } else {
      e.hasDetectedPlayer = false;
      e.alertTarget = null;
      e.alertTimer = 0;
      if (e.ai) {
        e.ai.state = 'patrol';
        e.ai.lastKnownTargetPos = null;
      }
    }
  }
}

