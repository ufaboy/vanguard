/**
 * Cargo and enemy-group services (recon, towing, delivery, packets) behind the Scenario API: scenarios
 * reach them through `ctx.cargo` and `ctx.groups` (scenario-host.js). Active while
 * `engine.contractState` exists.
 */

import { ENEMY_VISIBILITY } from '../constants.js';
import { GameStatus } from '../types.js';
import { GRID_SIZE, TILE_SIZE } from '../levels.js';
import { sound } from '../sound.js';
import { isTilePassable } from '../terrains/layers.js';
import {
  CARGO_STATUS,
  CONTRACT_TUNING,
  addCableStrain,
  contractEnemiesRemaining,
  fireScanPulse,
  getContractMovementModifiers,
  getTowedContainer,
  interactContainer,
  releaseTowedContainer,
  revealContainersWhere,
  stepContract,
  stepContractScheduler,
} from '../../sim/contract.js';
import { t } from '../../i18n/index.js';

export class CargoServices {
  constructor(engine) {
    this.engine = engine;
  }

  /** Spawns a contract unit at its gate (or a neighbouring gate column) on the north edge. */
  spawnEnemy(enemyClass, assignment, group) {
    const e = this.engine;
    const state = e.contractState;
    const gates = [
      state.gates.find((g) => g.id === assignment?.gateId),
      ...state.gates,
    ].filter(Boolean);
    for (const gate of [...new Set(gates)]) {
      for (const dc of [0, -1, 1]) {
        const col = gate.col + dc;
        const cell = e.grid[gate.row]?.[col];
        if (!cell || !isTilePassable(cell.type)) continue;
        const borderPos = e.gridToWorld(gate.row, col);
        if (Math.hypot(e.playerX - borderPos.x, e.playerZ - borderPos.z) < 10.0) continue;
        if (e.enemies.some((enemy) => Math.hypot(enemy.x - borderPos.x, enemy.z - borderPos.z) < 2.3)) continue;
        const entryRow = Math.min(GRID_SIZE - 1, gate.row + 3);
        const targetPos = e.gridToWorld(entryRow, col);
        const spawnZ = -((GRID_SIZE * TILE_SIZE) / 2) - 2.8;
        e.createEnemyAt(enemyClass, borderPos.x, spawnZ, false, targetPos);
        const spawned = e.enemies.at(-1);
        if (spawned) {
          spawned.campaignPatrolRoute = assignment?.patrolRoute || [{ row: entryRow, col }];
          spawned.contractHomeZone = assignment?.homeZone || null;
          spawned.contractAssignment = assignment || null;
          e.scenarioHost.enemySpawned(spawned, group);
        }
        return true;
      }
    }
    return false;
  }

  isPlayerMoving() {
    const e = this.engine;
    const moveKeysPressed = Boolean(
      e.keys.KeyW || e.keys.ArrowUp || e.keys.KeyS || e.keys.ArrowDown ||
        e.keys.KeyA || e.keys.ArrowLeft || e.keys.KeyD || e.keys.ArrowRight
    );
    return moveKeysPressed || Math.abs(e.playerForwardSpeed || 0) > 0.15;
  }

  /** Speed / turn multipliers and stun the contract applies to the player tank. */
  movementModifiers() {
    return getContractMovementModifiers(this.engine.contractState);
  }

  /** [F]: the scenario host routes it (extract, control, cargo, scenario). */
  interactObjective() {
    const e = this.engine;
    if (!e.contractState || e.status !== GameStatus.PLAYING) return false;
    e.scenarioHost.contracts.interact();
    e.emitHudUpdate();
    return true;
  }

  /** [F] on cargo: hook the nearby container or drop the towed one. */
  interactCargo() {
    const e = this.engine;
    const res = interactContainer(e.contractState, {
      x: e.playerX,
      z: e.playerZ,
      isMoving: this.isPlayerMoving(),
    });
    if (res.action === 'released') {
      e.setStatusBanner(t('CONTAINER {code} UNHOOKED', { code: res.container.code }), 2.0);
    } else if (res.action === 'hooking') {
      sound.playCargoLoad();
      e.setStatusBanner(t('HOOKING CONTAINER {code} — HOLD POSITION FOR 2s', { code: res.container.code }), 2.2);
    } else if (res.reason === 'moving') {
      e.setStatusBanner(t('STOP THE TANK TO HOOK THE CONTAINER'), 2.0);
    } else {
      e.setStatusBanner(t('STOP WITHIN 1.5 CELLS OF A CONTAINER AND PRESS [F] TO HOOK IT'), 2.4);
    }
  }

  /** [T]: scan pulse that reveals real containers and decoys nearby. */
  scan() {
    const e = this.engine;
    if (!e.contractState?.decoys || e.status !== GameStatus.PLAYING) return false;
    const res = fireScanPulse(e.contractState, e.playerX, e.playerZ);
    if (!res.fired) {
      e.setStatusBanner(t('SCANNER RECHARGING — {sec}s', { sec: Math.ceil(res.cooldown) }), 1.6);
      return false;
    }
    sound.playJammerPulse({ x: e.playerX, z: e.playerZ });
    const radius = CONTRACT_TUNING.SCAN_RADIUS_CELLS * TILE_SIZE;
    e.fx.shockwave(e.playerX, 0.15, e.playerZ, 0.5, radius, 0x38bdf8, 0.45);
    this.announceReveals(res.revealed, t('SCAN: NO CONTAINERS IN RANGE'));
    e.emitHudUpdate();
    return true;
  }

  announceReveals(revealed, emptyText = null) {
    const e = this.engine;
    if (!revealed.length) {
      if (emptyText) e.setStatusBanner(emptyText, 1.8);
      return;
    }
    e.scenarioHost.contracts.cargoRevealed(revealed);
    const real = revealed.filter((c) => c.isReal).map((c) => c.code);
    const decoys = revealed.filter((c) => !c.isReal).map((c) => c.code);
    const parts = [];
    if (real.length) parts.push(t('REAL CARGO: {codes}', { codes: real.join(', ') }));
    if (decoys.length) parts.push(t('BOOBY-TRAPPED: {codes}', { codes: decoys.join(', ') }));
    e.setStatusBanner(parts.join(' · '), 2.8);
  }

  creditPayout(amount) {
    const e = this.engine;
    e.temporaryCredits = Math.max(0, Math.floor(e.temporaryCredits ?? 0)) + amount;
    e.creditsEarnedThisMission = (e.creditsEarnedThisMission || 0) + amount;
    e.saveRepo.savePlayerSave(e.playerSave);
    e.syncCampaignCredits();
  }

  /** Player hull damage loads the tow cable. */
  onPlayerDamaged(dmg) {
    const e = this.engine;
    if (!e.contractState?.towedId || e.playerHp <= 0) return;
    if (addCableStrain(e.contractState, dmg, e.contractElapsed || 0, e.playerMaxHp)) {
      this.snapCable(t('TOW CABLE SNAPPED UNDER FIRE'));
    }
  }

  /** An enemy explosion (artillery, missile, mine) that catches the towed container snaps the cable. */
  onEnemyBlast(x, z, radius) {
    const towed = getTowedContainer(this.engine.contractState);
    if (!towed) return;
    if (Math.hypot(towed.x - x, towed.z - z) <= radius + CONTRACT_TUNING.CONTAINER_HIT_RADIUS) {
      this.snapCable(t('DIRECT HIT ON THE CONTAINER — TOW CABLE SNAPPED'));
    }
  }

  /**
   * Enemy shell reaching the towed container: shells load the cable, missiles detonate on it.
   * Returns true when the projectile was stopped by the container.
   */
  tryProjectileHitContainer(p) {
    const e = this.engine;
    const towed = getTowedContainer(e.contractState);
    if (!towed || p.fromPlayer || p.isFlame) return false;
    if (Math.hypot(towed.x - p.x, towed.z - p.z) > CONTRACT_TUNING.CONTAINER_HIT_RADIUS) return false;
    if (p.isMissile) {
      e.detonateMissile(p);
      this.snapCable(t('DIRECT HIT ON THE CONTAINER — TOW CABLE SNAPPED'));
      return true;
    }
    e.fx.armorHit(p.x, 0.7, p.z, { scale: 0.8 });
    sound.playObjectHit({ x: p.x, z: p.z });
    if (addCableStrain(e.contractState, p.damage || 0, e.contractElapsed || 0, e.playerMaxHp)) {
      this.snapCable(t('TOW CABLE SNAPPED UNDER FIRE'));
    }
    return true;
  }

  /** Drops the towed container and pulls nearby enemies towards it. */
  snapCable(reason) {
    const e = this.engine;
    const dropped = releaseTowedContainer(e.contractState);
    if (!dropped) return;
    e.scenarioHost.contracts.cargoSnapped();
    sound.playObjectHit({ x: dropped.x, z: dropped.z });
    e.spawnSparks(dropped.x, 0.8, dropped.z, 0xfbbf24, 18);
    e.screenShake = Math.max(e.screenShake, 0.5);
    for (const enemy of e.enemies) {
      if (enemy.hp <= 0 || enemy.isBoss || enemy.hasDetectedPlayer) continue;
      enemy.alertTarget = { x: dropped.x, z: dropped.z };
      enemy.alertTimer = ENEMY_VISIBILITY.ALERT_PURSUIT_DURATION_SEC;
      if (enemy.ai) {
        enemy.ai.state = 'alert_move';
        enemy.ai.lastKnownTargetPos = { x: dropped.x, z: dropped.z };
      }
    }
    e.setStatusBanner(t('{reason} — RE-HOOK CONTAINER {code} [F]', { reason, code: dropped.code }), 3.2);
    e.emitHudUpdate();
  }

  /** A decoy blows up on the hook: fixed share of max HP, short stun, blast on nearby enemies. */
  detonateTrap(container) {
    const e = this.engine;
    const { x, z } = container;
    sound.playEnvironmentalExplosion({ x, z });
    e.screenShake = Math.max(e.screenShake, 0.9);
    e.fx.explosion(x, 0.7, z, { scale: 1.8, tint: 0xf97316 });
    e.fx.shockwave(x, 0.12, z, 0.5, CONTRACT_TUNING.TRAP_RADIUS_CELLS * TILE_SIZE, 0xf97316, 0.55);
    e.fx.scorch(x, z, 2.4);
    const radius = CONTRACT_TUNING.TRAP_RADIUS_CELLS * TILE_SIZE;
    for (const enemy of [...e.enemies]) {
      if (enemy.hp > 0 && Math.hypot(enemy.x - x, enemy.z - z) <= radius) {
        e.damageEnemy(enemy, e.playerMaxHp * CONTRACT_TUNING.TRAP_DAMAGE_RATIO);
      }
    }
    if (Math.hypot(e.playerX - x, e.playerZ - z) <= radius + 0.7) {
      e.damagePlayer(e.playerMaxHp * CONTRACT_TUNING.TRAP_DAMAGE_RATIO, { zone: 'hull', aspect: 'front' });
      e.fx.armorHit(e.playerX, 0.6, e.playerZ, { scale: 1.35, colorHex: 0xef4444 });
    }
  }

  update(dt, elapsed) {
    const e = this.engine;
    const state = e.contractState;
    if (!state) return;
    e.contractElapsed = (e.contractElapsed || 0) + dt;
    if (e.status !== GameStatus.PLAYING) return;
    e.scenarioHost.contracts.composeTelemetry();

    if (state.decoys) {
      const droneRevealed = revealContainersWhere(state, (x, z) => Boolean(e.isPointRevealedByReconDrone?.(x, z)));
      if (droneRevealed.length) {
        this.announceReveals(droneRevealed);
        e.emitHudUpdate();
      }
    }

    const events = stepContract(state, dt, {
      playerX: e.playerX,
      playerZ: e.playerZ,
      isMoving: this.isPlayerMoving(),
    });

    if (events.hookCancelled) {
      e.setStatusBanner(t('HOOKING CANCELLED — STAY STILL WITHIN 1.5 CELLS'), 2.0);
      e.emitHudUpdate();
    }
    if (events.hooked) {
      sound.playCargoLoad();
      // Default banner first: the scenario's `cargo:hooked` handler may replace it.
      e.setStatusBanner(t(state.name) + ' · ' + t('TOWING'), 3.4);
      e.scenarioHost.contracts.cargoHooked(events.hooked);
      e.emitHudUpdate();
    }
    if (events.trapTriggered) {
      this.detonateTrap(events.trapTriggered);
      e.scenarioHost.contracts.cargoTrap(events.trapTriggered);
      e.emitHudUpdate();
    }
    if (events.delivered) {
      // The scenario reports the delivery; progression pays it.
      sound.playCargoDeliver();
      e.scenarioHost.contracts.cargoDelivered(events.delivered);
      e.emitHudUpdate();
    }
    this.syncVisuals(elapsed);

    stepContractScheduler(
      state,
      dt,
      e.enemies.length,
      (unitType, assignment, group) => this.spawnEnemy(unitType, assignment, group),
      (group) => {
        sound.playBossAlarm();
        const gate = state.gates.find((g) => g.id === group.primaryGateId);
        e.setStatusBanner(t('{label} · {gateLabel} IN 6s', { label: t(group.label), gateLabel: t(gate?.label || 'NORTH GATE') }), 3.6);
      }
    );
    e.enemiesRemainingToSpawn = contractEnemiesRemaining(state);
  }

  /** Barge, container meshes and tow cable of the cargo in `engine.contractState`. */
  buildCargoScene(barge) {
    const e = this.engine;
    const state = e.contractState;
    if (barge) e.sectorLoader.placeShip({ ...barge, kind: 'BARGE' });
    e.contractCargoMeshes = new Map();
    for (const c of state.containers) {
      const mesh = e.modelFactory.createTowContainerMesh(c.code);
      mesh.position.set(c.x, 0, c.z);
      mesh.visible = !state.cargoHidden;
      e.entityGroup.add(mesh);
      e.contractCargoMeshes.set(c.id, mesh);
    }
    e.contractTowCable = e.modelFactory.createTowCableMesh();
    e.entityGroup.add(e.contractTowCable);
  }

  /** Container meshes (position, heading, intel tint), tow cable and delivery pad colour. */
  syncVisuals(elapsed) {
    const e = this.engine;
    const state = e.contractState;
    const towed = getTowedContainer(state);
    for (const c of state.containers) {
      const mesh = e.contractCargoMeshes?.get(c.id);
      if (!mesh) continue;
      const visible = !state.cargoHidden && c.status !== CARGO_STATUS.DELIVERED && c.status !== CARGO_STATUS.DESTROYED;
      mesh.visible = visible;
      if (!visible) continue;
      mesh.position.set(c.x, 0, c.z);
      mesh.rotation.y = c.heading;
      mesh.userData.setIntel?.(c.intel, c.status === CARGO_STATUS.HOOKING ? 0.55 + Math.sin(elapsed * 16) * 0.4 : 0.85);
    }
    const cable = e.contractTowCable;
    if (cable) {
      cable.visible = Boolean(towed);
      if (towed) {
        const hx = e.playerX - Math.sin(e.playerHullAngle) * 0.9;
        const hz = e.playerZ - Math.cos(e.playerHullAngle) * 0.9;
        const tx = towed.x + Math.sin(towed.heading) * 0.75;
        const tz = towed.z + Math.cos(towed.heading) * 0.75;
        const len = Math.max(0.05, Math.hypot(tx - hx, tz - hz));
        cable.position.set((hx + tx) / 2, 0.55, (hz + tz) / 2);
        cable.rotation.set(0, Math.atan2(tx - hx, tz - hz), 0);
        cable.scale.set(1, 1, len);
      }
    }
    const mat = e.contractPadMesh?.userData?.borderMat;
    if (mat) {
      const hex = towed ? 0xf59e0b : 0x38bdf8;
      mat.color.setHex(hex);
      mat.emissive.setHex(hex);
    }
  }
}
