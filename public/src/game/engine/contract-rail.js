import { GRID_SIZE, TILE_SIZE } from '../levels.js';
import { sound } from '../sound.js';

// All routes share the same origin. Replace only the track ahead of the
// locomotive, so the offsets of cars already on the previous leg stay valid.
export function buildContractTrack(layout, choices) {
  const points = [];
  const junctions = [];
  const cellSet = new Set();
  let totalLength = 0;
  function append(row, col) {
    const x = (col + 0.5 - GRID_SIZE / 2) * TILE_SIZE;
    const z = (row + 0.5 - GRID_SIZE / 2) * TILE_SIZE;
    const prev = points.at(-1);
    if (prev) {
      const length = Math.hypot(x - prev.x, z - prev.z);
      if (!length) return;
      totalLength += length;
    }
    points.push({ x, z, cumDist: totalLength });
    if (Number.isInteger(row) && Number.isInteger(col)) cellSet.add([row, col].join(','));
  }

  // Each leg starts and ends on a tangent. Match the editor's 3x3 rail arcs.
  for (const [i, main] of layout.routes.entries()) {
    if (i) junctions.push(totalLength);
    const leg = choices[i - 1] ? layout.branches[i - 1] : main;
    for (const [j, [r, c]] of leg.entries()) {
      const before = leg[j - 1];
      const after = leg[j + 1];
      const bend = before && after && before[0] !== after[0] && before[1] !== after[1];
      if (before) {
        const dr = Math.sign(r - before[0]);
        const dc = Math.sign(c - before[1]);
        const length = Math.abs(r - before[0]) + Math.abs(c - before[1]);
        for (let d = j > 1 ? 2 : 0; d < length - (bend ? 2 : 0); d++) {
          cellSet.add([before[0] + dr * d, before[1] + dc * d].join(','));
        }
      }
      if (!bend) {
        append(r, c);
        continue;
      }
      // The three inner tiles use a staircase footprint, independent of arc sampling.
      const dr = Math.sign(before[0] - r);
      const dc = Math.sign(before[1] - c);
      const er = Math.sign(after[0] - r);
      const ec = Math.sign(after[1] - c);
      cellSet.add([r + dr, c + dc].join(','));
      cellSet.add([r + dr + er, c + dc + ec].join(','));
      cellSet.add([r + er, c + ec].join(','));
      for (let step = 0; step <= 8; step++) {
        const t = step / 8;
        const u = 2 * (1 - t) ** 2;
        const v = 2 * t ** 2;
        append(r + dr * u + er * v, c + dc * u + ec * v);
      }
    }
  }
  return { mode: 'loop', points, cellSet, junctions, totalLength };
}

export function updateRail(mission, dt) {
  const { engine, controls, state } = mission;
  const train = engine.trainController.trains[0];
  const loco = train.units[0];
  mission.marks.push({ x:loco.x, z:loco.z, label:'◆' });
  if (!train.locomotiveAlive) return mission.fail('Train lost');
  const nowHp = loco.hp / loco.maxHp;
  const now = engine.contractElapsed;
  const [tunnel, depot, spur] = controls;
  state.baseSpeed ??= train.speed;
  const speed = state.baseSpeed;
  for (const [i, control] of controls.entries()) {
    const d = train.track.junctions[i] - train.headDist;
    control.locked = d <= 4 && d >= -train.totalTrainLength - 4 * TILE_SIZE;
    if (!control.locked) control.committed = false;
    if (control.locked && !control.committed) {
      control.committed = true;
      control.choice = Boolean(control.active);
      train.track = buildContractTrack(state.scenario, controls.map(c => c.choice));
      if (control === tunnel && control.active) {
        tunnel.active = false;
        tunnel.cooldown = now + 45;
      }
      if (control === depot) depot.serviced = false;
      if (control === spur && control.active) {
        state.crash = 4;
        sound.playTrainHorn(loco);
      }
    }
  }
  const [a,b,c] = train.track.junctions;
  const inYard = depot.choice && train.headDist >= b && train.headDist < c;
  if (inYard && !depot.serviced && train.headDist >= b + 26) {
    depot.serviced = true;
    state.usedDepot = true;
    if (!(depot.cooldown > now)) {
      loco.hp = Math.min(loco.maxHp, loco.hp + loco.maxHp * 0.2);
      depot.cooldown = now + 35;
      sound.playPowerUp();
    }
  }
  const hp = loco.hp / loco.maxHp;
  train.inTunnel = tunnel.choice && train.headDist >= a && train.headDist < b;
  train.speed = state.crash ? (train.track.totalLength - c + 4) / 4 :
    inYard ? speed * 0.68 : speed;
  if (state.crash) {
    engine.spawnSparks(loco.x,0.45,loco.z,0xffc763,2);
    state.crash -= dt;
    if (state.crash <= 0 || train.headDist >= train.track.totalLength - 0.25) return mission.fail('Train lost');
  }
  if (state.lastHp - nowHp > 0.04) state.stalledUntil = now + 2;
  state.lastHp = hp;
  if (!(state.stalledUntil > now) && !state.crash) state.repair += dt * (train.inTunnel ? 1.35 : 1);
  mission.orders(dt);
  mission.lines = [
    'Eisenbahn-04  ' + Math.ceil(hp * 100) + '%',
    ['Brake repair', Math.min(100, Math.floor(state.repair / 2.3)) + '%'],
    ...controls.map((p,i) => 'SW-' + (i+1) + '  ' + (p.channel ? '⚠ ' : '') +
      (p.locked ? '🔒 ' : '') + (p.active ? ['◉','✚','⛔'][i] : '↻') +
      (p.cooldown > now ? ' ' + Math.ceil(p.cooldown - now) + 's' : '')),
  ];
  if (train.inTunnel) mission.lines.push('◉  +35%');
  if (spur.active && !state.crash) {
    const remaining = c - train.headDist - 4;
    const approach = remaining > 0 ? remaining : remaining + train.track.totalLength;
    mission.lines.push('⚠ SW-3  ' + Math.ceil(approach/train.speed) + 's');
  }
  if (state.crash) mission.lines.push('⚠ ' + state.crash.toFixed(1) + 's');
  if (state.repair >= 230) {
    train.speed = 0;
    return mission.win(hp >= 0.85 && !state.sabotage && !state.usedDepot ? 3 : hp >= 0.5 && !state.depotFailure ? 2 : 1, loco);
  }
}
