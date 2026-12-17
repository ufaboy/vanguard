import { TILE_SIZE } from '../levels.js';
import { damageRepairStation } from './repair-stations.js';

// Match the two outer actuator pivots of the station model.
const PIVOT_OFFSET = 1.66;
const PIVOT_RADIUS = 0.28;

export function stationPivot(station, side) {
  return {
    x: station.x + (station.vertical ? 0 : side * PIVOT_OFFSET),
    z: station.z + (station.vertical ? side * PIVOT_OFFSET : 0),
  };
}

export function exposedStation(station) {
  return station.destructible && station.hp > 0 && !station.rebuildRemaining;
}

/** Sample the nearest point of the entire deck once per blast, including folded stations. */
export function blastRepairStations(engine, x, z, radius, damageAt) {
  for (const station of engine.repairStations || []) {
    if (!exposedStation(station)) continue;
    const dx = Math.max(0, Math.abs(x - station.x) - TILE_SIZE * (station.vertical ? 0.5 : 1));
    const dz = Math.max(0, Math.abs(z - station.z) - TILE_SIZE * (station.vertical ? 1 : 0.5));
    const distance = Math.hypot(dx, dz);
    if (distance <= radius) damageRepairStation(engine, station, damageAt(distance));
  }
}

/** Sweep against raised arms only. The floor must never intercept shells on behalf of the tank. */
export function hitStationArm(engine, p, x, z) {
  if (!engine.repairStations?.length || p.flightY > 1.65) return null;
  const dx = p.x - x;
  const dz = p.z - z;
  const lenSq = dx * dx + dz * dz || 1;
  const radius = PIVOT_RADIUS + (p.radius || 0);
  let first = null;
  let nearest = Infinity;
  for (const station of engine.repairStations) {
    if (!(station.deploy > 0) || !exposedStation(station)) continue;
    for (const side of [-1, 1]) {
      const pivot = stationPivot(station, side);
      const t = Math.max(0, Math.min(1, ((pivot.x - x) * dx + (pivot.z - z) * dz) / lenSq));
      if (t < nearest && Math.hypot(x + t * dx - pivot.x, z + t * dz - pivot.z) <= radius) {
        nearest = t;
        first = station;
      }
    }
  }
  if (first) {
    p.x = x + nearest * dx;
    p.z = z + nearest * dz;
    if (!p.isMissile && !p.isThermobaric) damageRepairStation(engine, first, p.damage);
  }
  return first;
}
