import * as THREE from 'three';
import { t } from '../../i18n/index.js';
import { TileType } from '../types.js';
import { isTilePassable, setCellSurface } from '../terrains/layers.js';
import { CARGO_STATUS } from '../../sim/contract.js';
import { sound } from '../sound.js';

export function setupFlood(mission) {
  const { engine } = mission;
  const cells = [];
  for (const row of engine.grid) {
    for (const cell of row) {
      const { row: r, col: c, surface } = cell;
      // Water advances from the northern fields toward the southern dike.
      // Keep bridge crossings, raised lanes and both pump approaches usable.
      const pumpAccess = (r === 18 && c >= 4 && c <= 11) || (r === 20 && c === 34);
      if (r >= 32 || r === 12 || r === 13 || r === 23 || r === 24 ||
          [4, 19, 20, 35].includes(c) || pumpAccess ||
          surface === TileType.BRIDGE || surface === TileType.DEEP_WATER) continue;
      const east = c >= 20;
      const surge = r <= 11 ? 1 : r >= 25 ? 4 : east ? 3 : 2;
      cell.elevationTier = [0,0,1,1,2][surge];
      cells.push({ cell, original: cell.surface, surge, east, pos: engine.gridToWorld(r, c) });
    }
  }
  const water = new THREE.InstancedMesh(new THREE.PlaneGeometry(2,2).rotateX(-Math.PI/2),
    new THREE.MeshBasicMaterial({ transparent: true, opacity: 0.73, depthWrite: false }), cells.length);
  water.count = 0;
  water.frustumCulled = false;
  engine.entityGroup.add(water);
  mission.flood = { cells, water };
}

function refreshWater(mission, now) {
  const { cells, water } = mission.flood;
  const matrix = new THREE.Matrix4();
  const color = new THREE.Color();
  water.count = 0;
  for (const section of cells) {
    const { cell, original, surge, east, pos } = section;
    const pump = mission.controls[Number(east)];
    const sluice = mission.controls[surge === 4 ? 2 : 3];
    const diverted = sluice.active && sluice.east === east;
    const rising = !pump.active && !diverted && now >= surge * 30 - (sluice.active ? 15 : 0);
    if (rising) section.since ??= now;
    else section.since = null;
    const deep = rising && now - section.since >= 10;
    const next = deep ? TileType.DEEP_WATER : rising ? TileType.SWAMP : original;
    if (cell.surface !== next && (rising || section.wet)) setCellSurface(cell, next);
    section.wet = rising;
    if (!rising) continue;
    const i = water.count++;
    water.setMatrixAt(i, matrix.makeTranslation(pos.x, deep ? 0.17 : 0.08, pos.z));
    water.setColorAt(i, color.setHex(deep ? 0x12558c : 0x61c9cd));
  }
  water.instanceMatrix.needsUpdate = true;
  if (water.instanceColor) water.instanceColor.needsUpdate = true;
}

export function updateFlood(mission, dt) {
  const { state, engine, controls } = mission;
  const now = engine.contractElapsed;
  const stage = Math.min(5, Math.floor(now / 30));
  mission.orders(dt);
  for (const sluice of controls.slice(2)) if (sluice.until <= now) sluice.active = false;
  for (const pump of controls.slice(0,2)) {
    if (pump.starting && (!mission.near(pump) || pump.broken)) pump.starting = null;
    if (pump.starting && now >= pump.starting) {
      pump.until = now + 45;
      pump.starting = null;
      sound.playPowerUp();
    }
    pump.active = !pump.broken && pump.until > now;
  }
  if (stage !== state.stage) {
    if (stage) sound.playBossAlarm();
    state.stage = stage;
    if (stage === 5) {
      mission.boss = mission.spawn('BOSS_HYDRA', 9, 36);
      engine.setStatusBanner('⚠ ' + t(mission.boss.name), 4);
    }
  }
  if (mission.flood.tick !== Math.floor(now * 4)) {
    mission.flood.tick = Math.floor(now * 4);
    refreshWater(mission, now);
  }
  const cellAt = (x,z) => {
    const { row, col } = engine.worldToGrid(x,z);
    return engine.grid[row]?.[col];
  };
  const flooded = cell => cell?.surface === TileType.DEEP_WATER;
  if (!engine.playerStats.canCrossWater && flooded(cellAt(engine.playerX, engine.playerZ))) {
    const safe = mission.nearest(engine.playerX, engine.playerZ, c => !flooded(c) && isTilePassable(c.type));
    engine.playerX = safe.x;
    engine.playerZ = safe.z;
    engine.damagePlayer(3, { zone: 'hull', aspect: 'front' });
    if (engine.playerHp <= 0) return true;
  }
  mission.lines = [['Flood', stage + '/5' + (stage < 5 ? ' · ' + Math.ceil(30 - now % 30) + 's' : '')]];
  for (const [i,p] of controls.entries()) {
    mission.lines.push(p.label + '  ' + (p.broken ? '✕' : p.channel ? '⚠' :
      p.starting ? '⟳ ' + (p.starting - now).toFixed(1) + 's' : !p.active ? '–' : i < 2 ? Math.ceil(p.until - now) + 's' : p.east ? '→' : '←'));
  }
  let lost = 0;
  for (const c of state.containers) {
    if (c.status === CARGO_STATUS.DELIVERED) continue;
    const cell = cellAt(c.x,c.z);
    if (c.status !== CARGO_STATUS.DESTROYED) {
      c.seal = flooded(cell) && c.status !== CARGO_STATUS.TOWED ? (c.seal ?? 20) - dt : 20;
      if (c.seal <= 0) {
        c.status = CARGO_STATUS.DESTROYED;
        if (state.hookingId === c.id) state.hookingId = null;
      }
    }
    if (c.status === CARGO_STATUS.DESTROYED) lost++;
    else mission.lines.push(c.code + ' · T' + (cell?.elevationTier ?? 3) +
      (c.seal < 20 ? ' ⚠ ' + Math.ceil(c.seal) + 's' : cell?.surface === TileType.SWAMP ? ' ⚠' : ''));
  }
  if (lost > 2) return mission.fail('Cargo lost');
}
