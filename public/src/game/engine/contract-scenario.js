import * as THREE from 'three';
import { EnemyClass, GameStatus } from '../types.js';
import { sound } from '../sound.js';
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
    if (this.state.kind === 'rail') {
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
      const gold = this.boss?.hp <= 0 && !this.controls.some(p => p.broken);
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
    if (!p) return state.kind === 'rail';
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
    return this.state.deliveredCount >= 3;
  }

  update(dt) {
    const { engine,state } = this;
    if (engine.status !== GameStatus.PLAYING) return true;
    this.marks = [];
    this.action = null;
    const now = engine.contractElapsed;
    if (state.kind === 'rail' || state.kind === 'flood') {
      const interval = state.kind === 'rail' ? 36 : 30;
      if (now >= interval) queueContractGroup(state,'G'+Math.floor(now/interval));
    }
    if (state.kind === 'rail' && updateRail(this,dt)) return true;
    if (state.kind === 'flood' && updateFlood(this,dt)) return true;
    if (state.kind === 'beacon' && updateBeacon(this)) return true;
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
    this.state.failure = reason;
    this.engine.triggerMissionDefeat(reason);
    return true;
  }
}
