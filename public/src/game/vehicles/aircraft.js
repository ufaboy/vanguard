/** Aircraft Configurations (Strategic Bomber and AC-130 Spooky Gunship). */

/** Canonical base configuration shared by all gunship helicopters (flight, defense, weapons, crash). */
const HELICOPTER_BASE = Object.freeze({
  modelUrl: './models/air_helicopter.glb', // Gunship 3D GLB model path
  wreckModelUrl: './models/air_helicopter_wreck.glb', // Burnt-out wreck GLB spawned at crash site
  wreckBurnSec: 12.0, // Seconds the crash wreck burns before despawning
  scale: 0.28, // World scale factor (19 m real model -> ~5.4 world units)
  cruiseSpeed: 9.5, // Nominal cruise speed (world units/sec)
  departSpeed: 13.0, // Exit flight speed when leaving the arena (world units/sec)
  accel: 5.0, // Forward/lateral acceleration rate (world units/sec^2)
  decel: 4.0, // Braking deceleration when arriving at a hover point (world units/sec^2)
  turnRate: 2.42, // Maximum yaw angular speed (rad/sec)
  turnAccel: 4.37, // Yaw angular acceleration (rad/sec^2)
  turnGain: 2.07, // Proportional gain chasing target heading
  maxPitchRad: 0.2, // Maximum nose-down/up pitch angle at cruise speed (rad)
  maxBankRad: 0.32, // Maximum roll/bank angle during turns and side-slips (rad)
  attitudeResponse: 2.8, // Pitch/roll smoothing response rate (1/sec)
  hoverAltitude: 6.0, // Nominal combat hover height above ground (world units)
  approachAltitude: 10.5, // Entry and climb-out altitude (world units)
  apsDetectRadiusCells: 3.2, // Incoming ATGM detection radius for flare APS (grid cells)
  apsRearmSec: 0.35, // Delay between consecutive APS flare interceptions (sec)
  hullHitsToDestroy: 2, // Direct hull hits required to shoot down the gunship
  hitRadiusWorld: 2.1, // Collision hit sphere radius for anti-air projectiles (world units)
  autocannonBursts: 3, // Rounds fired per chin-gun burst
  autocannonIntervalSec: 0.12, // Time between rounds inside a chin-gun burst (sec)
  autocannonBurstCooldownSec: 2.4, // Cooldown between chin-gun bursts (sec)
  autocannonDamage: 5, // Damage per chin-gun autocannon round
  autocannonPenetration: 24, // Armor penetration of chin-gun rounds
  autocannonSpeed: 42, // Projectile speed of chin-gun rounds (world units/sec)
  autocannonSpreadWorld: 0.5, // Random aim jitter of chin-gun rounds (world units)
  rocketSalvoCooldownSec: 6.0, // Cooldown between unguided rocket salvos (sec)
  rocketDamage: 10, // Splash damage per rocket in a salvo
  rocketPenetration: 22, // Armor penetration per rocket
  rocketBlastCells: 1.2, // Splash explosion radius per rocket (grid cells)
  rocketSpeed: 34, // Rocket flight speed (world units/sec)
  rocketSpreadCells: 1.4, // Impact dispersion radius of a rocket salvo (grid cells)
  crashBlastCells: 2.0, // Explosion radius when the crashing gunship hits the ground (grid cells)
  crashBlastDamage: 20, // Splash damage dealt by the crashing gunship impact
});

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
    orbitRadiusRatio: 0.24,
    orbitHeight: 15.5,
    orbitAngularSpeed: 0.55,
    bankAngleRad: 0.22,
    maxTurnRate: 1.1,
    turnResponse: 4.5,
    turnGain: 2.2,
    orbitRadialGain: 2.0,
    maxBankAngleRad: 0.32,
    bankResponse: 4.0,
    speedAccel: 8.0,
    durationSec: 15.0,
    fireIntervalSec: 0.7,
    gunSlewRate: 3.0,
    gunFireToleranceRad: 0.05,
    weaponId: 'CANNON_Mk2',
    reconRadiusCells: 16,
  }),
  ATTACK_HELICOPTER: Object.freeze({
    ...HELICOPTER_BASE,
    id: 'ATTACK_HELICOPTER', // Enemy attack helicopter miniboss config ID
    cruiseSpeed: 8.5, // Slightly slower patrol cruise speed than allied gunship (world units/sec)
    enragedSpeed: 10.5, // Faster reposition speed after taking a hull hit (world units/sec)
    departSpeed: 12.0, // Exit flight speed after completing raid cycles (world units/sec)
    accel: 4.5, // Acceleration rate (world units/sec^2)
    decel: 3.6, // Braking deceleration (world units/sec^2)
    turnRate: 2.07, // Maximum yaw angular speed (rad/sec)
    turnAccel: 3.68, // Yaw angular acceleration (rad/sec^2)
    turnGain: 1.84, // Proportional heading gain
    attitudeResponse: 2.5, // Pitch/roll smoothing response rate (1/sec)
    hoverAltitude: 6.2, // Combat hover height above ground (world units)
    preferredMinCells: 6.5, // Minimum standoff distance from player tank (grid cells)
    preferredMaxCells: 10.5, // Maximum standoff distance from player tank (grid cells)
    attackCycles: 5, // Number of rocket salvo cycles before departing
    maxRaidSec: 65.0, // Hard time limit for the entire raid before forced departure (sec)
    telegraphSec: 1.1, // Warning telegraph duration before firing a rocket salvo (sec)
    telegraphTrackSec: 0.55, // Initial portion of telegraph that tracks player movement (sec)
    rocketLeadFactor: 0.65, // Velocity lead factor used for rocket telegraph aiming
    repositionSec: 3.5, // Timeout when flying to a new standoff point (sec)
    postSalvoSec: 0.35, // Brief hover pause after a rocket salvo before repositioning (sec)
    apsCharges: 2, // Number of ATGM-intercepting flare charges per raid
    apsDetectRadiusCells: 3.0, // Incoming ATGM detection radius for flare APS (grid cells)
    rocketSalvoCount: 6, // Rockets fired per telegraphed salvo
    rocketSpreadCells: 1.9, // Dispersion radius of enemy rocket salvo (grid cells)
    rocketDamage: 18, // Splash damage per enemy rocket
    rocketPenetration: 35, // Armor penetration per enemy rocket
    rocketBlastCells: 1.35, // Splash explosion radius per enemy rocket (grid cells)
    rocketSpeed: 32, // Enemy rocket flight speed (world units/sec)
    autocannonBursts: 5, // Rounds fired per chin-gun burst
    autocannonBurstCooldownSec: 2.3, // Cooldown between chin-gun bursts (sec)
    autocannonRangeCells: 14, // Maximum engagement range for chin-gun bursts (grid cells)
    autocannonDamage: 7, // Damage per enemy chin-gun round
    autocannonPenetration: 25, // Armor penetration per enemy chin-gun round
    autocannonSpeed: 40, // Enemy chin-gun projectile speed (world units/sec)
    autocannonLeadFactor: 0.75, // Velocity lead factor for enemy chin-gun aiming
    autocannonSpreadWorld: 0.65, // Random aim jitter for enemy chin-gun rounds (world units)
    rewardCredits: 450, // Credits awarded for shooting down the enemy gunship
    rewardScore: 1200, // Score points awarded for shooting down the enemy gunship
    crashBlastCells: 2.2, // Crash ground-impact explosion radius (grid cells)
    crashBlastDamage: 25, // Crash ground-impact explosion damage
  }),
  ALLIED_HELICOPTER: Object.freeze({
    ...HELICOPTER_BASE,
    id: 'ALLIED_HELICOPTER', // Player air-support gunship config ID (uses HELICOPTER_BASE weapon/flight defaults)
    reconRadiusCells: 14, // Fog-of-war reveal radius around the allied gunship (grid cells)
  }),
});
