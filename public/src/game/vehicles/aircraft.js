/** Aircraft Configurations (Strategic Bomber and AC-130 Spooky Gunship). */

export const AIRCRAFT_CONFIGS = Object.freeze({
  STRATEGIC_BOMBER: Object.freeze({
    id: 'STRATEGIC_BOMBER',
    modelUrl: './models/air_bomber.glb',
    scale: 1,
    speed: 22,
    altitude: 20,
    flybySec: 3.6,
    leadFactor: 0.45,
    reconRadiusCells: 20,
  }),
  AC130_SPOOKY: Object.freeze({
    id: 'AC130_SPOOKY',
    modelUrl: './models/air_ac130.glb',
    scale: 1,
    approachSpeed: 20,
    departSpeed: 25,
    orbitRadiusRatio: 0.3,
    orbitHeight: 14.5,
    orbitAngularSpeed: 0.55,
    bankAngleRad: 0.22,
    durationSec: 15.0,
    fireIntervalSec: 0.7,
    weaponId: 'CANNON_Mk2',
    reconRadiusCells: 20,
  }),
  ATTACK_HELICOPTER: Object.freeze({
    id: 'ATTACK_HELICOPTER',
    modelUrl: './models/air_helicopter.glb',
    // Burnt-out wreck left where the gunship crashes (stays until the sector ends)
    wreckModelUrl: './models/air_helicopter_wreck.glb',
    wreckBurnSec: 12.0,
    // The GLBs are built at real scale (1 unit = 1 m, ~19 m long): 0.28 -> ~5.4 world units
    scale: 0.28,
    // Flight model (world units, seconds): speeds are top speeds reached through `accel`;
    // the gunship brakes with `decel` to arrive at a hover point instead of stopping dead.
    cruiseSpeed: 6.0,
    enragedSpeed: 8.0,
    departSpeed: 10.0,
    accel: 3.0,
    decel: 2.4,
    // Yaw: rate cap (rad/s), how fast that rate builds up (rad/s^2) and how hard it chases the heading
    turnRate: 1.2,
    turnAccel: 2.2,
    turnGain: 1.6,
    // Attitude: nose-down pitch at cruise speed and bank at full sideways speed / turn (rad)
    maxPitchRad: 0.2,
    maxBankRad: 0.32,
    attitudeResponse: 2.5,
    hoverAltitude: 6.2,
    approachAltitude: 10.5,
    preferredMinCells: 7,
    preferredMaxCells: 11,
    attackCycles: 3,
    // Raid length and reposition timeout scale with the slower, inertial flight model
    maxRaidSec: 40.0,
    telegraphSec: 1.5,
    repositionSec: 5.0,
    apsCharges: 2,
    apsDetectRadiusCells: 3.0,
    apsRearmSec: 0.35,
    hullHitsToDestroy: 2,
    hitRadiusWorld: 2.1,
    rocketSalvoCount: 4,
    rocketSpreadCells: 1.5,
    rocketDamage: 14,
    rocketPenetration: 25,
    rocketBlastCells: 1.1,
    rocketSpeed: 24,
    // Chin gun: own fire cycle, independent of the rocket attack and with no aiming delay;
    // a burst of autocannonBursts rounds every autocannonBurstCooldownSec while the player is in range
    autocannonBursts: 3,
    autocannonIntervalSec: 0.16,
    autocannonBurstCooldownSec: 4.5,
    autocannonRangeCells: 12,
    // Hover after a rocket salvo before repositioning
    postSalvoSec: 0.5,
    autocannonDamage: 4,
    autocannonPenetration: 15,
    autocannonSpeed: 34,
    rewardCredits: 450,
    rewardScore: 1200,
    crashBlastCells: 2.2,
    crashBlastDamage: 25,
  }),
});
