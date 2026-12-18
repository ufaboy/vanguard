/** Drone Configurations (Tactical Field-Repair Quadrotor UAV). */

export const DRONE_CONFIGS = Object.freeze({
  REPAIR_DRONE: Object.freeze({
    id: 'REPAIR_DRONE',
    modelUrl: './models/air_repair_drone.glb',
    scale: 0.75,
    approachSpeed: 22,
    departSpeed: 26,
    takeoffAltitude: 2.2,
    approachAltitude: 7.5,
    hoverAltitude: 2.6,
    departClimbSpeed: 6,
    healPct: 20, // % of max restored to the hull and to every component and module
    durationSec: 3.5,
  }),
  RECON_DRONE: Object.freeze({
    id: 'RECON_DRONE',
    modelUrl: './models/air_repair_drone.glb',
    scale: 0.25,
    approachSpeed: 15,
    departSpeed: 15,
    approachAltitude: 15,
    hoverAltitude: 11,
    orbitRadiusCells: 4,
    orbitAngularSpeed: 1,
    departClimbSpeed: 6,
    durationSec: 16,
    cooldownSec: 25,
    revealRadiusCells: 6,
    creditPrice: 1200,
  }),
});
