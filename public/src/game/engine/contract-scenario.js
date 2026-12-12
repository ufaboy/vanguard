import * as THREE from 'three';
import { EnemyClass, GameStatus, TileType } from '../types.js';
import { sound } from '../sound.js';
import { settleMission } from '../../sim/garage.js';
import { t } from '../../i18n/index.js';
import { isOnDeliveryPad, queueContractGroup } from '../../sim/contract.js';
import { updateRail } from './contract-rail.js';
import { setupFlood, updateFlood } from './contract-flood.js';
import { setupBeacon, updateBeacon } from './contract-beacon.js';

export class ContractScenario {
  constructor(engine) {
    this.engine = engine;
    const state = this.state = engine.contractState;
    const rail = state.kind === 'rail';
    this.controls = (state.scenario.controls || []).map((cell,i) => {
      const pos = this.point(cell);
      const geometry = rail ? new THREE.ConeGeometry(0.52,1.5,4).rotateX(Math.PI/2) : new THREE.OctahedronGeometry(0.65);
      const lamp = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
      lamp.position.set(pos.x,1.8,pos.z);
      engine.entityGroup.add(lamp);
      return { ...pos, lamp, label: rail ? 'SW-' + (i+1) : ['P1','P2','S-A','S-B'][i] };
    });
    this.lines = [];
    state.telemetry = { kind: state.kind, marks: [], lines: [] };
    this.marks = [];
    state.repair = 0;
    if (state.kind === 'beacon') setupBeacon(this);
    if (state.kind === 'flood') setupFlood(this);
    if (state.kind === 'vault') {
      this.hits = 0;
      this.boss = this.spawn('BOSS_MAMMOTH',5,30);
      // Patrol without firing across the bank until the player provokes the boss.
      this.boss.armed = false;
      this.ring = [[5,7],[19,7],[19,31],[5,31]].map(([row,col]) => ({row,col}));
      this.index = 0;
      this.door = engine.grid[16].slice(18,21);
      for (const cell of this.door) cell.vaultDoor = true;
      for (const row of engine.grid.slice(9,17)) {
        for (const c of row.slice(12,27)) {
          if (!c.vaultDoor && [TileType.CONCRETE,TileType.HOUSE_2].includes(c.type)) c.bankWing = true;
        }
      }
    }
  }

  point(cell) {
    return { ...cell, ...this.engine.gridToWorld(cell.row,cell.col) };
  }

  nearest(x,z,accept) {
    let best = Infinity;
    let target;
    for (const row of this.engine.grid) for (const c of row) {
      if (!accept(c)) continue;
      const p = this.engine.gridToWorld(c.row,c.col);
      const d = Math.hypot(p.x-x,p.z-z);
      if (d < best) {
        best = d;
        target = p;
      }
    }
    return target;
  }

  near(p) {
    return Math.hypot(p.x-this.engine.playerX,p.z-this.engine.playerZ) <= 3.4;
  }

  onPad() {
    return isOnDeliveryPad(this.state,this.engine.playerX,this.engine.playerZ);
  }

  spawn(key,row,col) {
    const p = this.engine.gridToWorld(row,col);
    return this.engine.createEnemyAt(EnemyClass[key],p.x,p.z,key.startsWith('BOSS_'));
  }

  alive(unit) {
    return unit?.hp > 0 && this.engine.enemies.includes(unit);
  }

  assign(enemy) {
    const type = enemy.enemyClass;
    if (this.state.kind === 'vault' && !this.state.breached) {
      // Stay on the outer boulevards until the alarm. Never path to sealed cargo.
      enemy.contractGoal = { row: 6, col: enemy.x < -10 ? 7 : 31 };
    } else if (this.state.kind === 'rail') {
      if (type === EnemyClass.SCOUT) enemy.contractGoal = this.controls[2];
      if (type === EnemyClass.ENGINEER) enemy.contractGoal = this.controls[this.engine.contractElapsed >= 160 ? 2 : 1];
    } else if (this.state.kind === 'flood' && [EnemyClass.SAPPER,EnemyClass.HOVER].includes(type)) {
      enemy.contractGoal = this.controls[Number(enemy.x > 0)];
    } else if (this.site && [EnemyClass.SCOUT,EnemyClass.HOVER].includes(type)) {
      enemy.contractGoal = this.state.secured ? { row: 35, col: 6 } : this.state.loading ? this.exit : this.site;
    }
  }

  orders(dt) {
    const { engine, state } = this;
    const rail = state.kind === 'rail';
    for (const p of this.controls) p.channel = 0;
    for (const enemy of engine.enemies) {
      const p = enemy.contractGoal;
      if (!p || !this.controls.includes(p)) continue;
      if (p.broken || (rail && p === this.controls[2] && p.active)) {
        enemy.contractGoal = null;
        continue;
      }
      if (p.locked || Math.hypot(enemy.x-p.x,enemy.z-p.z) > 3) {
        enemy.channel = 0;
        continue;
      }
      enemy.channel = (enemy.channel || 0) + dt;
      p.channel = enemy.channel;
      if (enemy.channel < 3) continue;
      enemy.contractGoal = null;
      state.sabotage = true;
      if (!rail) p.broken = true;
      else if (p === this.controls[1]) {
        state.depotFailure = true;
        p.active = false;
        p.cooldown = engine.contractElapsed + 25;
      } else p.active = true;
      sound.playBossAlarm();
    }
  }

  interact() {
    const { state,engine } = this;
    if (state.towedId || state.hookingId) return false;
    if (this.canExtract() && this.onPad()) {
      if (engine.contractDirector.isPlayerMoving()) return true;
      const gold = state.kind === 'vault' ? this.alive(this.boss) && !state.bankDamaged :
        this.boss?.hp <= 0 && !this.controls.some(p => p.broken);
      return this.win(state.deliveredCount < state.containers.length ? 1 : gold ? 3 : 2);
    }
    if (state.kind === 'beacon') {
      if (!state.secured && !state.loading && this.near(this.box)) {
        state.secured = true;
        engine.setStatusBanner(t('Return to LZ'), 3);
        state.loading = false;
        queueContractGroup(state,'G2');
        for (const enemy of engine.enemies) enemy.contractGoal = { row: 35, col: 6 };
        sound.playCargoLoad();
      }
      return true;
    }
    const p = this.controls.find(c => this.near(c));
    if (!p) return state.kind === 'rail' || (state.kind === 'vault' && !state.breached);
    if (p.starting || p.locked || p.broken || p.cooldown > engine.contractElapsed) return true;
    if (state.kind === 'rail') p.active = !p.active;
    else if (this.controls.indexOf(p) < 2) p.starting = engine.contractElapsed + 2;
    else {
      p.active = true;
      p.east = !p.east;
      p.until = engine.contractElapsed + 45;
    }
    sound.playCargoLoad();
    return true;
  }

  canExtract() {
    return this.state.deliveredCount >= (this.state.kind === 'vault' ? 1 : 3);
  }

  hitDoor(p) {
    const {engine,state} = this;
    sound.playObjectHit(p);
    if (state.breached) return;
    if (p.fromPlayer || (p.weaponId !== 'BOSS_DUAL' && !p.mammothSalvo)) {
      if (p.fromPlayer) engine.setStatusBanner(t(state.name) + ' · ' + t('Mammoth'),2);
      return;
    }
    this.hits += this.boss.mammothEnraged ? 2 : 1;
    for (const cell of this.door) {
      if (this.hits >= 3) {
        cell.vaultDoor = false;
        engine.destroyTileCell(cell);
      } else {
        engine.modelFactory.updateConcreteBlockDamage(cell.mesh, cell.maxHp * (3-this.hits)/3, cell.maxHp);
        engine.tileBatcher.markDirty(cell.mesh);
      }
    }
    if (this.hits >= 3) {
      state.breached = true;
      this.boss.armed = true;
      engine.setStatusBanner(t('Vault') + ' ✓ · ' + t('CARGO') + ' ×4', 3);
      for (const enemy of engine.enemies) enemy.contractGoal = null;
      queueContractGroup(state,'G1');
      sound.playBossAlarm();
    }
  }

  updateVault() {
    const {engine,state,boss} = this;
    const alive = this.alive(boss);
    if (alive) this.marks.push({ x:boss.x, z:boss.z, label:'M', danger:true });
    if (!state.breached && !alive) return this.fail('Mammoth lost');
    if (!state.breached) {
      const pos = this.point({row:16,col:19});
      this.marks.push({ ...pos, label: '◆' });
      if (Math.hypot(engine.playerX-boss.x,engine.playerZ-boss.z) < 24 || boss.hp < boss.maxHp) state.alert = true;
      if (state.alert) {
        boss.armed = true;
        boss.contractGoal = null;
        const warning = boss.hp <= boss.maxHp / 4 ? 2 : boss.hp <= boss.maxHp / 2 ? 1 : 0;
        if (warning > (state.warning || 0)) {
          state.warning = warning;
          engine.setStatusBanner('⚠ ' + t('Mammoth') + ' ' + Math.ceil(100*boss.hp/boss.maxHp) + '%', 3);
        }
      }
      else {
        const p = this.point(this.ring[this.index]);
        if (Math.hypot(boss.x-p.x,boss.z-p.z) < 3) this.index = (this.index+1)%4;
        boss.contractGoal = this.ring[this.index];
      }
      if (Math.hypot(boss.x-pos.x,boss.z-pos.z) < 2.9) {
        this.hits = 2;
        this.hitDoor({ ...pos, weaponId: 'BOSS_DUAL' });
      }
    }
    if (state.towedId) {
      queueContractGroup(state,'G2');
      const angle = engine.playerHullAngle;
      const delta = angle - (state.lastAngle ?? angle);
      state.lastAngle = angle;
      if (Math.abs(engine.playerForwardSpeed || 0) > 2) {
        state.turnStrain = (state.turnStrain || 0) + Math.abs(Math.atan2(Math.sin(delta), Math.cos(delta)));
        if (state.turnStrain > Math.PI * 0.72) {
          engine.contractDirector.onPlayerDamaged(engine.playerMaxHp * 0.16);
          state.turnStrain = 0;
        }
      } else state.turnStrain = 0;
    } else {
      state.lastAngle = null;
      state.turnStrain = 0;
    }
    state.scheduler.maxLiveEnemies = state.deliveredCount >= 2 ? 7 : state.towedId || state.deliveredCount ? 6 : state.breached ? 5 : 4;
    this.lines = [['Vault', Math.min(3,this.hits) + '/3'], ['Mammoth', alive ? Math.ceil(100*boss.hp/boss.maxHp)+'%' : '✕'], ['Bank',state.bankDamaged ? '✕' : '✓']];
  }

  update(dt) {
    const { engine,state } = this;
    if (engine.status !== GameStatus.PLAYING) return true;
    this.marks = [];
    this.action = null;
    const now = engine.contractElapsed;
    if (state.kind === 'vault' && !state.breached) {
      for (const enemy of engine.enemies) {
        if (!enemy.isBoss && Math.hypot(enemy.x-engine.playerX,enemy.z-engine.playerZ) < 18) enemy.contractGoal = null;
      }
    }
    if (state.kind === 'rail' || state.kind === 'flood') {
      const interval = state.kind === 'rail' ? 36 : 30;
      if (now >= interval) queueContractGroup(state,'G'+Math.floor(now/interval));
    }
    if (state.kind === 'rail' && updateRail(this,dt)) return true;
    if (state.kind === 'flood' && updateFlood(this,dt)) return true;
    if (state.kind === 'beacon' && updateBeacon(this)) return true;
    if (state.kind === 'vault' && this.updateVault()) return true;
    for (const p of this.controls) {
      if (state.kind === 'rail') {
        const i = this.controls.indexOf(p);
        p.lamp.rotation.y = (p.active ? [2,1,0] : [1,2,-1])[i] * Math.PI/2;
      }
      const danger = p.broken || p.channel > 0 || (p.label === 'SW-3' && p.active);
      p.lamp.material.color.setHex(danger ? 0xff3030 : p.active ? 0x26bcff : 0x37ffad);
      this.marks.push({ x:p.x, z:p.z, label:p.label, danger });
      if (this.near(p) && !p.starting && !p.broken && !p.locked && !(p.cooldown > now)) this.action = p.label;
    }
    if (this.canExtract()) {
      this.lines.push(['Extract', '✓']);
      if (this.onPad() && !engine.contractDirector.isPlayerMoving()) this.action = 'Extract';
    }
    state.telemetry = {
      kind: state.kind, lines: this.lines, marks: this.marks, bearing: this.bearing,
      action: state.towedId || state.hookingId ? null : this.action,
    };
    return false;
  }

  win(medal,focus) {
    const {engine,state} = this;
    if (engine.playerHp <= 0 || engine.status !== GameStatus.PLAYING) return true;
    state.completed = true;
    if (engine.activeMissionRun) engine.activeMissionRun.contractMedal = medal;
    sound.playContractExtract();
    engine.triggerMissionVictory(t(state.name) + ' ' + ['','🥉','🥈','🥇'][medal],focus ?
      { x:focus.x,z:focus.z } : { x:state.deliveryPad.centerX,z:state.deliveryPad.centerZ });
    return true;
  }

  fail(reason) {
    const e = this.engine;
    this.state.failure = reason;
    e.status = GameStatus.GAME_OVER;
    e.defeatCinematicsTimer = 2.6;
    e.wasDefeated = true;
    sound.stopEngineLoop();
    e.rollbackBattlePurchases();
    e.restoreAllComponents();
    if (e.activeMissionRun && !e.activeMissionRun.rewardsCommitted) {
      e.lastSettlementSummary = settleMission({
        playerSave: e.playerSave, missionRun: e.activeMissionRun, outcome: 'defeat',
      });
      e.saveRepo.savePlayerSave(e.playerSave);
      e.saveRepo.recordMissionRun(e.activeMissionRun);
      e.syncCampaignCredits();
      e.saveProgress();
    }
    e.setStatusBanner(t(reason),4);
    e.emitHudUpdate();
    return true;
  }
}
