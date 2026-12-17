import { BASE_REPAIR } from '../constants.js';
import { sound } from '../sound.js';

export function createRepairStations(loader, placements = []) {
  return placements.map(({ row, col, vertical, hp = BASE_REPAIR.DEFAULT_HP, destructible }) => ({
    ...loader.gridToWorld(row + (vertical ? 0.5 : 0), col + (vertical ? 0 : 0.5)),
    row, col, vertical, destructible, hp, maxHp: hp,
    rebuildRemaining: 0, regenDelay: 0, regenerating: false,
    deploy: 0, serviceTime: 0, repairing: false, loading: false, weldTimer: 0,
  }));
}

export function stationUnderPlayer(engine) {
  const { row, col } = engine.sectorLoader.worldToGrid(engine.playerX, engine.playerZ);
  return engine.repairStations.find((s) =>
    s.vertical ? col === s.col && (row === s.row || row === s.row + 1)
      : row === s.row && (col === s.col || col === s.col + 1)
  );
}

export function damageRepairStation(engine, station, damage) {
  if (!station.destructible || station.hp <= 0 || station.rebuildRemaining > 0 ||
      !Number.isFinite(damage) || damage <= 0) return false;
  station.hp = Math.max(0, station.hp - damage);
  station.regenDelay = BASE_REPAIR.REGEN_DELAY_SEC;
  station.regenerating = false;
  if (!station.hp) {
    station.serviceTime = station.deploy = 0;
    station.repairing = station.loading = false;
    sound.playExplosion(1.3, station);
    if (engine.serviceStation === station) {
      engine.inBaseRepairZone = false;
      engine.emitHudUpdate();
    }
  }
  return true;
}

// Station recovery follows mission time. Opening the garage must not advance it.
export function tickStationRecovery(stations, dt) {
  for (const s of stations) {
    if (s.rebuildRemaining > 0) {
      s.rebuildRemaining = Math.max(0, s.rebuildRemaining - dt);
      if (!s.rebuildRemaining) {
        s.hp = s.maxHp;
        s.regenDelay = 0;
      }
    } else if (s.hp > 0 && s.hp < s.maxHp) {
      const active = Math.max(0, dt - s.regenDelay);
      s.regenDelay = Math.max(0, s.regenDelay - dt);
      s.hp = Math.min(s.maxHp, s.hp + active * s.maxHp * BASE_REPAIR.REGEN_FRACTION_PER_SEC);
      s.regenerating = active > 0 && s.hp < s.maxHp;
    }
  }
}

// Deployment is visual. Continuous occupancy determines the actual service delay.
export function advanceStationService(engine, dt, repair, reload) {
  const station = stationUnderPlayer(engine);
  if (engine.serviceStation !== station || !(station?.hp > 0)) {
    engine.cannonBaseRearmTimer = engine.missileBaseRearmTimer = engine.apsBaseRearmTimer = 0;
  }
  engine.serviceStation = station;
  engine.inBaseRepairZone = station?.hp > 0;
  let active = 0;
  for (const s of engine.repairStations) {
    const working = s === station && s.hp > 0 && (repair || reload);
    s.repairing = working && repair;
    s.loading = working && reload;
    if (!working) {
      if (s.serviceTime) sound.playStationMechanism(s, 'fold');
      s.serviceTime = s.weldTimer = 0;
      s.deploy = Math.max(0, s.deploy - dt / BASE_REPAIR.DEPLOY_SEC);
      continue;
    }
    if (!s.serviceTime) sound.playStationMechanism(s, 'extend');
    active = Math.max(0, dt - (BASE_REPAIR.DEPLOY_SEC - s.serviceTime));
    s.serviceTime = Math.min(BASE_REPAIR.DEPLOY_SEC, s.serviceTime + dt);
    s.deploy = Math.min(1, s.deploy + dt / BASE_REPAIR.DEPLOY_SEC);
    if (s.repairing && active > 0) {
      s.weldTimer -= active;
      if (s.weldTimer <= 0) {
        sound.playEngineerWeld(s);
        s.weldTimer = sound.buffers?.weld?.duration || 0.7;
      }
    }
  }
  return active;
}
