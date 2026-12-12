import * as THREE from 'three';
import { t } from '../../i18n/index.js';
import { EnemyClass, TileType } from '../types.js';
import { isTilePassable } from '../terrains/layers.js';
import { sound } from '../sound.js';
import { hasJammerModule, isPointWithinJammerRadius, JAMMER_ECM } from '../../sim/jammer.js';
import { queueContractGroup } from '../../sim/contract.js';
import { TILE_SIZE } from '../levels.js';

const distance = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);

export function setupBeacon(m) {
  const { engine, state } = m;
  const sites = state.scenario.sites;
  const site = sites[Math.floor(Math.random() * sites.length)];
  m.site = site;
  m.box = m.point(site);
  m.exit = m.point({ row: 0, col: site.col < 20 ? 33 : 5 });
  m.carrier = m.spawn('ARMOR', 3, 19);
  m.carrier.rig.root.add(engine.modelFactory.createHarborMasterMarker());
  m.carrier.contractGoal = sites[0];
  m.searchIndex = 0;
  const pod = engine.modelFactory.createTowContainerMesh('X');
  pod.scale.setScalar(0.45);
  engine.entityGroup.add(pod);
  m.pod = pod;

  // A scorched debris fan follows the approach through the tree line.
  const scrap = new THREE.InstancedMesh(new THREE.BoxGeometry(1,1,1),
    new THREE.MeshStandardMaterial({ color: 0x384453 }), 18);
  const part = new THREE.Object3D();
  for (let i=0; i<18; i++) {
    const cell = engine.grid[site.row + Math.floor(i/2)][site.col + Math.floor(i/4)];
    if (cell.type === TileType.FOREST) engine.destroyTileCell(cell);
    part.position.set(m.box.x + i * 0.5 + Math.sin(i*7), 0.24, m.box.z + i);
    part.rotation.y = i * 1.7;
    part.scale.set(i < 3 ? 3 : 0.65, i < 3 ? 0.7 : 0.3, 0.5);
    part.updateMatrix();
    scrap.setMatrixAt(i,part.matrix);
  }
  engine.entityGroup.add(scrap);
  m.tracks = new THREE.InstancedMesh(new THREE.BoxGeometry(0.2,0.02,0.68),
    new THREE.MeshBasicMaterial({ color: 0x899aa7 }), 160);
  m.tracks.count = 0;
  m.tracks.frustumCulled = false;
  const flakes = new Float32Array((engine.isSoftwareGl ? 360 : 1800) * 3);
  for (let i=0; i<flakes.length; i+=3) {
    flakes[i] = Math.random()*86 - 43;
    flakes[i+1] = Math.random()*16;
    flakes[i+2] = Math.random()*86 - 43;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position',new THREE.BufferAttribute(flakes,3));
  const snow = new THREE.Points(geometry,new THREE.PointsMaterial({
    color:0xf0faff, size:0.1, opacity:0.8, transparent:true, depthWrite:false,
  }));
  snow.frustumCulled = false;
  engine.entityGroup.add(snow);
  m.flakes = geometry.attributes.position;
  m.cursor = 0;
  engine.entityGroup.add(m.tracks);
}

function tread(m, enemy) {
  if (enemy.entryTarget) return;
  const prev = enemy.lastPrint;
  if (prev && distance(prev,enemy) < 1) return;
  enemy.lastPrint = { x: enemy.x, z: enemy.z };
  if (!prev) return;
  const yaw = Math.atan2(enemy.x-prev.x,enemy.z-prev.z);
  for (const side of [-0.48,0.48]) {
    const matrix = new THREE.Matrix4().makeRotationY(yaw);
    matrix.setPosition(enemy.x + side*Math.cos(yaw),0.065,enemy.z - side*Math.sin(yaw));
    m.tracks.setMatrixAt(m.cursor++,matrix);
    m.tracks.count = Math.max(m.cursor,m.tracks.count);
    m.cursor %= 160;
  }
  m.tracks.instanceMatrix.needsUpdate = true;
}

export function updateBeacon(m, dt) {
  const { engine, state, carrier, site, exit } = m;
  const now = engine.contractElapsed;
  const flakes = m.flakes.array;
  for (let i=0; i<flakes.length; i+=3) {
    flakes[i] += dt * 2.8;
    flakes[i+1] -= dt * 3.4;
    if (flakes[i] > 43) flakes[i] -= 86;
    if (flakes[i+1] < 0) flakes[i+1] += 16;
  }
  m.flakes.needsUpdate = true;
  if (now > 35) queueContractGroup(state,'G1');
  if (now >= (m.nextSmoke || 0)) {
    const wreck = m.point(site);
    engine.fx.damageSmoke?.(wreck.x,0.8,wreck.z);
    engine.spawnSparks(wreck.x,0.6,wreck.z,0xff8731,3);
    m.nextSmoke = now + 0.32;
  }
  if (state.secured) {
    m.bearing = null;
    m.pod.visible = false;
    m.lines = [['Return to LZ', Math.ceil(now) + 's']];
    if (m.onPad()) {
      const gold = now < 240 && (engine.playerHp >= engine.playerMaxHp * 0.75 || !engine.enemies.some(hasJammerModule));
      return m.win(state.intercept ? 1 : gold ? 3 : 2);
    }
    return;
  }
  for (const enemy of engine.enemies) {
    if (enemy.enemyClass === EnemyClass.SCOUT || enemy === carrier) tread(m,enemy);
    if (!state.loading && enemy.enemyClass === EnemyClass.SCOUT && distance(enemy,m.box) < 4) {
      state.reported = true;
      enemy.contractGoal = null;
    }
  }
  if (!m.alive(carrier) && state.loading) {
    m.box = m.nearest(carrier.x,carrier.z,c => isTilePassable(c.type));
    state.loading = false;
  }
  if (m.alive(carrier)) {
    if (state.loading) {
      m.box = carrier;
      if (now >= state.loading) carrier.contractGoal = exit;
      if (distance(carrier,exit) < 2.6) return m.fail('Carrier escaped');
      m.marks.push({ x: exit.x, z: exit.z, label: '×', danger: true });
    } else if (now >= 90 && distance(carrier,m.box) < 3) {
      state.loading = now + 5;
      engine.setStatusBanner(t('Intercept') + ' · ' + t('Black Box'), 4);
      state.intercept = true;
      carrier.contractGoal = site;
      for (const enemy of engine.enemies) {
        if (enemy.enemyClass === EnemyClass.SCOUT) enemy.contractGoal = exit;
      }
      queueContractGroup(state,'G2');
      sound.playBossAlarm();
    } else if (state.reported || now > 75) carrier.contractGoal = site;
    else if (distance(carrier,m.point(carrier.contractGoal)) < 3) {
      carrier.contractGoal = state.scenario.sites[++m.searchIndex % state.scenario.sites.length];
    }
  }
  m.pod.position.set(m.box.x,state.loading ? 1.7 : 0,m.box.z);
  const jam = isPointWithinJammerRadius(engine.playerX,engine.playerZ,engine.enemies,JAMMER_ECM.RADAR_RADIUS_CELLS*TILE_SIZE);
  if (now >= (m.nextPulse || 0)) {
    m.nextPulse = now + (state.loading ? 2 : 7);
    m.pulseEnd = now + 1.8;
    sound.playJammerPulse(m.box);
  }
  m.bearing = now < m.pulseEnd ? Math.atan2(m.box.z-engine.playerZ,m.box.x-engine.playerX) +
    (jam ? 0.65*Math.sin(now*16) : 0) : null;
  m.lines = [[state.loading ? 'Intercept' : 'Beacon', (jam ? '⚡ ' : '') + Math.ceil(m.nextPulse-now) + 's']];
  if (!state.loading && m.near(m.box)) m.action = 'Recover';
}
