/** Boss combat tuning, vehicle configurations and phase reinforcements. */
import { defineBehavior } from '../../sim/behavior/actions.js';
import { N_ } from '../../i18n/index.js';
import { EnemyClass, tankBase } from './tanks.js';

export const BOSS_APS = Object.freeze({
  MAX_CHARGES: 3, // Onboard boss APS charges that intercept incoming player ATGMs
  RECHARGE_SEC: 8.0, // Seconds to regenerate one spent boss APS charge
  REARM_SEC: 0.45, // Delay in seconds between consecutive boss APS interceptions
  DETECT_RADIUS: 2.8, // Threat detection radius in grid cells
  PHASE_SHIELD_SEC: 2.0, // Invulnerable phase-transition shield duration in seconds
});

export const MAMMOTH = Object.freeze({
  PHASE2_HP_RATIO: 0.5, // HP threshold (50%) triggering citadel overdrive, shield, and escort
  PHASE2_RELOAD_MULT: 0.8, // 20% faster main gun, barrage, and ATGM reload in Phase 2
  BARRAGE_COOLDOWN: 4.2, // Seconds between telegraph-free artillery barrages
  MISSILE_COOLDOWN: 7.5, // Seconds between homing ATGM salvos from its ROCKET_LAUNCHER pod
  MISSILE_RANGE_CELLS: 14, // Max engagement range in cells for Mammoth ATGM salvo
  MISSILE_SALVO: 2, // Twin ATGM salvo
  MISSILE_SPREAD_RAD: 0.22, // Angular fan spread in radians
  ESCORT_CLASSES: Object.freeze([EnemyClass.STANDARD, EnemyClass.SAPPER]),
});

export const TITAN = Object.freeze({
  HOLD_DISTANCE_CELLS: 4, // Preferred stand-off engagement range in grid cells
  HULL_TURN_RATE: 2.0, // Standard hull rotation speed in radians per second
  HULL_TURN_RATE_OVERLOAD: 3.5, // Increased hull rotation agility during Phase 2 overload
  OVERLOAD_RELOAD_MULT: 0.65, // Faster dual-turret reload multiplier during Phase 2 overload
  ARMOR_REAR_OVERLOAD: 0, // Exposed rear armor (0%) during overload, enabling flanking kills
  ESCORT_HP_RATIO: 0.6, // HP threshold (60%) triggering standard + armor reinforcement escort
  OVERLOAD_HP_RATIO: 0.3, // HP threshold (30%) initiating critical reactor overload state
  ESCORT_CLASSES: Object.freeze([EnemyClass.STANDARD, EnemyClass.ARMOR]),
});

export const HYDRA = Object.freeze({
  PREFERRED_MIN_CELLS: 10, // Optimal minimum stand-off combat distance in grid cells
  PREFERRED_MAX_CELLS: 14, // Optimal maximum combat distance in grid cells
  SALVO_MIN_CELLS: 6, // Minimum range in cells to authorize rocket artillery salvo
  SALVO_MAX_CELLS: 14, // Maximum range in cells for rocket artillery barrage
  SALVO_TRIANGLE_CELLS: 1.6, // Spread triangle radius in cells for the 3-rocket cluster
  SALVO_FLIGHT_TIMES: Object.freeze([1.2, 1.4, 1.6]), // Staggered rocket arc arrival times
  MISSILE_RANGE_CELLS: 6, // Proximity threshold in cells to trigger close-defense ATGM salvo
  MISSILE_SALVO: 3, // Number of homing missiles fired in a defensive salvo
  MISSILE_SPREAD_RAD: 0.28, // Angular fan spread in radians for missile launch
  MISSILE_COOLDOWN: 6.0, // Cooldown in seconds between defensive ATGM salvos
  FLAME_RANGE: 12.0, // Close-range napalm defense reach in world units (6 grid cells)
  FLAME_SPEED: 13.0, // Forward velocity of close-defense flame puffs
  FLAME_LIFE: 0.92, // Lifetime in seconds (~12m reach to cover the <6 cell MLRS blind spot)
  FLAME_DAMAGE: 4.0, // Damage per close-defense flame puff
  PHASE2_HP_RATIO: 0.5, // HP threshold (50%) activating aggressive Phase 2 behavior & escort
  PHASE2_RELOAD_MULT: 0.75, // 25% faster rocket barrage reload in Phase 2
  ESCORT_CLASSES: Object.freeze([EnemyClass.HOVER, EnemyClass.SCOUT]),
});

export const INFERNO = Object.freeze({
  BLAST_CELLS: 3.5, // Thermobaric shell detonation radius in grid cells (7.0 world units)
  EDGE_DAMAGE_RATIO: 0.45, // Outer rim blast damage multiplier
  PHASE2_HP_RATIO: 0.5, // HP threshold (50%) triggering phase shield, overdrive, and incendiary escort
  PHASE2_RELOAD_MULT: 0.75, // 25% faster thermobaric mortar & ATGM reload in Phase 2
  DASH_COOLDOWN: 8.5, // Seconds between overdrive ram charges in Phase 1
  PHASE2_DASH_COOLDOWN: 5.8, // Seconds between overdrive ram charges in Phase 2
  DASH_WINDUP_SEC: 0.85, // Telegraph lock-on duration before ramming
  DASH_DURATION_SEC: 1.05, // Active overdrive sprint duration in seconds
  DASH_SPEED_MULT: 3.4, // Speed multiplier during overdrive ram
  DASH_RAM_DAMAGE: 26, // Kinetic ram damage inflicted on player hull impact
  DASH_MIN_CELLS: 2.5, // Minimum distance in cells to initiate an overdrive ram
  DASH_MAX_CELLS: 11.5, // Maximum distance in cells to initiate an overdrive ram
  MISSILE_COOLDOWN: 7.0, // Seconds between homing ATGM salvos from turret pods
  MISSILE_RANGE_CELLS: 14, // Max engagement range in cells for Inferno ATGM salvo
  MISSILE_SALVO: 2, // Phase 1 ATGM salvo count
  PHASE2_MISSILE_SALVO: 3, // Phase 2 ATGM salvo count
  MISSILE_SPREAD_RAD: 0.24, // Angular fan spread in radians
  ESCORT_CLASSES: Object.freeze([EnemyClass.FLAMETHROWER, EnemyClass.KAMIKAZE]),
});

/** Sector Boss variant configurations and descriptions. */
export const SECTOR_BOSS_CONFIGS = Object.freeze({
  [EnemyClass.BOSS_MAMMOTH]: Object.freeze({
    id: 'boss_mammoth',
    enemyClass: EnemyClass.BOSS_MAMMOTH,
    aps: BOSS_APS,
    phases: Object.freeze([
      Object.freeze({
        ratio: MAMMOTH.PHASE2_HP_RATIO, flag: 'mammothEnraged', escort: MAMMOTH.ESCORT_CLASSES,
        shake: 0.55, duration: 3.2,
        banner: N_('{name}: CITADEL OVERDRIVE & PHASE SHIELD - ESCORT INBOUND'),
      }),
    ]),
    code: 'BOSS-01',
    behavior: defineBehavior('dreadnought', [
      { id: 'move_to_player', luck: 0.85 },
      { id: 'defend_enemy_base', luck: 1.00 },
      { id: 'follow_route', luck: 0.85 },
      { id: 'move_to_player_base', luck: 0.70 },
      { id: 'patrol_zone', luck: 1.00 },
      { id: 'shoot_player', luck: 0.90 },
      { id: 'shoot_player_base', luck: 0.70 },
      { id: 'shoot_obstacle', luck: 0.90 },
      { id: 'shoot_random', luck: 1.00 },
    ]),
    artillery: Object.freeze({ aimSec: 0, flightSec: 1.75 }),
    missile: Object.freeze({ homing: true }),
    name: N_('Mammoth Mk-V Dreadnought Boss'),
    role: N_('Sector 01 Dreadnought Boss'),
    accentHex: '#F59E0B',
    base: tankBase({ hp: 276, sightRadius: 28.0, radioAlertRadius: 32.0 }),
    loadoutSummary: 'BOSS_DUAL · CH_TITAN · F_TITAN · E_OMEGA · A_OMEGA + [ROCKET_LAUNCHER]',
    sizeClass: 'Super-heavy · 1.7× STANDARD footprint',
    specialFeatureLabel: 'SPECIAL ABILITY',
    specialFeatureValue: 'Dual Siege AP + Homing ATGM Salvo + Onboard APS; Phase Shield & Escort at 50% HP',
    description:
      N_('Super-heavy siege dreadnought commanding Sector 01 (400 HP, 40% armor) with onboard ATGM active protection. Built on enemy-exclusive BOSS_DUAL cannons, CH_TITAN chassis, F_TITAN siege frame, E_OMEGA reactor, A_OMEGA citadel armor, and standalone ROCKET_LAUNCHER [MODULE]. At 50% HP it activates a phase shield, enters citadel overdrive, and calls an armored escort.'),
    loadout: Object.freeze({
      gun: 'BOSS_DUAL',
      chassis: 'CH_TITAN',
      frame: 'F_TITAN',
      engine: 'E_OMEGA',
      armor: 'A_OMEGA',
      optionalEquipment: Object.freeze(['ROCKET_LAUNCHER']),
    }),
  }),

  [EnemyClass.BOSS_HYDRA]: Object.freeze({
    id: 'boss_hydra',
    enemyClass: EnemyClass.BOSS_HYDRA,
    aps: BOSS_APS,
    phases: Object.freeze([
      Object.freeze({
        ratio: HYDRA.PHASE2_HP_RATIO, flag: 'hydraEnraged', escort: HYDRA.ESCORT_CLASSES,
        shake: 0.55, duration: 3.2,
        banner: N_('{name}: LAUNCHER HEADS OVERCLOCKED & SHIELD UP - ESCORT INBOUND'),
      }),
    ]),
    code: 'BOSS-02',
    behavior: defineBehavior('cruiser', [
      { id: 'move_to_player', luck: 0.85 },
      { id: 'defend_enemy_base', luck: 1.00 },
      { id: 'follow_route', luck: 0.85 },
      { id: 'patrol_zone', luck: 1.00 },
      { id: 'shoot_player', luck: 0.90 },
      { id: 'shoot_obstacle', luck: 0.90 },
      { id: 'shoot_random', luck: 1.00 },
    ]),
    missile: Object.freeze({ homing: true }),
    name: N_('Hydra MLRS-9 Artillery Boss'),
    role: N_('Sector 02 Artillery Cruiser Boss'),
    accentHex: '#06B6D4',
    base: tankBase({ hp: 260, sightRadius: 28.0, radioAlertRadius: 32.0 }),
    loadoutSummary: 'HYDRA_MLRS · CH_HYDRA · F_HYDRA · E_OMEGA · A_HYDRA + [ROCKET_LAUNCHER]',
    sizeClass: 'Super-heavy · 1.5× STANDARD footprint (long, low hull)',
    specialFeatureLabel: 'SPECIAL ABILITY',
    specialFeatureValue: 'MLRS Salvo + Close-Range Flame & Homing ATGM + Onboard APS; Phase 2 & Escort at 50% HP',
    description:
      N_('Amphibious rocket-artillery cruiser guarding Sector 02 (380 HP, 50% reduction) with onboard ATGM active protection. Three articulated 9-tube MLRS launcher heads saturate marked zones with telegraphed rocket salvos from beyond direct-fire range, while a close-defense flamethrower and homing ATGM salvo punish tanks that break inside 6 cells. Below 50% hull integrity it activates a phase shield, calls amphibious/scout reinforcements, and overclocks its surviving heads.'),
    loadout: Object.freeze({
      gun: 'HYDRA_MLRS',
      chassis: 'CH_HYDRA',
      frame: 'F_HYDRA',
      engine: 'E_OMEGA',
      armor: 'A_HYDRA',
      optionalEquipment: Object.freeze(['ROCKET_LAUNCHER']),
    }),
  }),

  [EnemyClass.BOSS_INFERNO]: Object.freeze({
    id: 'boss_inferno',
    enemyClass: EnemyClass.BOSS_INFERNO,
    aps: BOSS_APS,
    phases: Object.freeze([
      Object.freeze({
        ratio: INFERNO.PHASE2_HP_RATIO, flag: 'infernoEnraged', escort: INFERNO.ESCORT_CLASSES, minMines: 3,
        shake: 3, duration: 3.4,
        banner: N_('{name}: THERMOBARIC OVERDRIVE & PHASE SHIELD - INCENDIARY ESCORT INBOUND'),
      }),
    ]),
    code: 'BOSS-04',
    behavior: defineBehavior('juggernaut', [
      { id: 'move_to_player', luck: 0.90 },
      { id: 'defend_enemy_base', luck: 1.00 },
      { id: 'follow_route', luck: 0.85 },
      { id: 'move_to_player_base', luck: 0.75 },
      { id: 'patrol_zone', luck: 1.00 },
      { id: 'shoot_player', luck: 0.92 },
      { id: 'shoot_player_base', luck: 0.75 },
      { id: 'shoot_obstacle', luck: 0.90 },
      { id: 'shoot_random', luck: 1.00 },
      { id: 'set_mine', luck: 0.90 },
    ]),
    abilities: Object.freeze(['mineLayer']),
    missile: Object.freeze({ homing: true }),
    name: N_('Cerberus-T Inferno Boss'),
    role: N_('Thermobaric Siege Leviathan'),
    accentHex: '#FF4500',
    base: tankBase({ hp: 292, sightRadius: 28.0, radioAlertRadius: 32.0 }),
    loadoutSummary: 'INFERNO_THERMO · CH_INFERNO · F_INFERNO · E_INFERNO · A_INFERNO + [DOZER_BLADE, MINE_LAYER, ROCKET_LAUNCHER]',
    sizeClass: 'Super-heavy · 1.65× STANDARD footprint (dozer-ram leviathan)',
    specialFeatureLabel: 'SPECIAL ABILITY',
    specialFeatureValue: '2.5-Cell Thermobaric Vaporizer + Overdrive Ram + Homing ATGM + Mine Layer; Escort at 50% HP',
    description:
      N_('Super-heavy thermobaric siege leviathan (440 HP, 50% front / 38% side / 25% rear) equipped with a wide demolition DOZER_BLADE, rear MINE_LAYER dispenser, turret ROCKET_LAUNCHER pods, and onboard APS. Fires 240mm fuel-air thermobaric shells that detonate in a 2.5-cell radius, vaporizing forest, brick, concrete, ice, and water into scorched sand. Periodically engages nitro overdrive to ram straight through brick defenses. At 50% HP it deploys a phase shield, calls flamethrower/kamikaze escorts, and accelerates all weapon cycles.'),
    loadout: Object.freeze({
      gun: 'INFERNO_THERMO',
      chassis: 'CH_INFERNO',
      frame: 'F_INFERNO',
      engine: 'E_INFERNO',
      armor: 'A_INFERNO',
      optionalEquipment: Object.freeze(['DOZER_BLADE', 'MINE_LAYER', 'ROCKET_LAUNCHER']),
    }),
  }),

  [EnemyClass.BOSS_TITAN]: Object.freeze({
    id: 'boss_titan',
    enemyClass: EnemyClass.BOSS_TITAN,
    aps: BOSS_APS,
    phases: Object.freeze([
      Object.freeze({
        ratio: TITAN.ESCORT_HP_RATIO, flag: 'titanEscortCalled', escort: TITAN.ESCORT_CLASSES,
        shake: 0.5, duration: 3.2,
        banner: N_('{name}: PHASE SHIELD ACTIVE - ESCORT REINFORCEMENTS INBOUND'),
      }),
      Object.freeze({
        ratio: TITAN.OVERLOAD_HP_RATIO, flag: 'titanOverload',
        shake: 0.65, duration: 3.4,
        banner: N_('{name}: REACTOR OVERLOAD & PHASE SHIELD - REAR RADIATORS EXPOSED'),
      }),
    ]),
    code: 'BOSS-03',
    behavior: defineBehavior('fortress', [
      { id: 'move_to_player', luck: 0.85 },
      { id: 'defend_enemy_base', luck: 1.00 },
      { id: 'follow_route', luck: 0.85 },
      { id: 'move_to_player_base', luck: 0.70 },
      { id: 'patrol_zone', luck: 1.00 },
      { id: 'shoot_player', luck: 0.90 },
      { id: 'shoot_player_base', luck: 0.70 },
      { id: 'shoot_obstacle', luck: 0.90 },
      { id: 'shoot_random', luck: 1.00 },
    ]),
    name: N_('Titan Supreme Dreadnought Boss'),
    role: N_('Sector 03 Supreme Dreadnought'),
    accentHex: '#2563EB',
    base: tankBase({ hp: 362, sightRadius: 28.0, radioAlertRadius: 32.0 }),
    loadoutSummary: 'BOSS_DUAL (×2 Turrets) · CH_COLOSSUS · F_BASTION · E_SINGULARITY · A_AEGIS',
    sizeClass: 'Super-heavy · 1.9× STANDARD footprint (twin-turret dreadnought)',
    specialFeatureLabel: 'SPECIAL ABILITY',
    specialFeatureValue: '2 Independent Dual-Cannon Turrets (4 Barrels) + Aegis Directional Armor; Escort at 60%, Overload at 30%',
    description:
      N_('Ultimate super-heavy dreadnought guarding the Sector 03 citadel. Armed with two independent rotating turrets — front and rear — each carrying twin high-caliber heavy cannons (4 barrels total) separated by a central armored command citadel. Its Aegis glacis and modular side skirts shrug off frontal fire (60% front, 35% sides, 15% rear), forcing attackers to flank. At 60% hull integrity it calls an armored escort, and at 30% it enters reactor overload: both turrets reload faster and hull traverse accelerates, while rear radiator grilles open and rear armor drops to 0%.'),
    loadout: Object.freeze({
      gun: 'BOSS_DUAL',
      chassis: 'CH_COLOSSUS',
      frame: 'F_BASTION',
      engine: 'E_SINGULARITY',
      armor: 'A_AEGIS',
      optionalEquipment: Object.freeze([]),
    }),
  }),
});

/** Include reinforcements even when a boss appears in a regular roster or a contract. */
export function withBossEscorts(classes) {
  const result = new Set(classes);
  for (const cls of result) {
    for (const phase of SECTOR_BOSS_CONFIGS[cls]?.phases ?? []) {
      for (const escort of phase.escort ?? []) result.add(escort);
    }
  }
  return [...result];
}

// Hull dimensions use the same Blender metres and cell units as SHIP_CONFIGS.
export const CORVETTE = Object.freeze({ lengthCells: 12, widthCells: 2, metres: 84, center: 1,
  hp: 850, armorFrom: 'standard', sinkTime: 7, speed: 1.45, acceleration: 0.55, braking: 0.85, turnRate: 0.43,
  aps: true,
  phases: [
    { hpRatio: 0.7, reload: 0.9 },
    { hpRatio: 0.4, reload: 0.8 },
    { hpRatio: 0.15, reload: 0.7 },
  ],
  turrets: {
    bow: { node: 'BowYaw', x: 23, hp: 160, armor: 8, radius: 0.85, range: 30, turnRate: 1.1,
      count: 3, interval: 0.25, cooldown: 3, speedMultiplier: 1.25, spread: 0.025 },
    aft: { node: 'SalvoYaw', x: -15.4, hp: 140, armor: 8, radius: 0.88, range: 36, turnRate: 1.4,
      pattern: [[0,-0.5], [-1,-0.5], [1,-0.5], [0,0.5], [-1,0.5], [1,0.5]],
      interval: 0.18, warning: 1.5, cooldown: 6, blast: 3, spacing: 1.35, damage: 24 },
  },
});

/** Enemy-specific overrides for the shared helicopter base in aircraft.js. */
export const ATTACK_HELICOPTER = Object.freeze({
  id: 'ATTACK_HELICOPTER', // Enemy attack helicopter miniboss config ID (Tier 2 stats, enemy behavior)
  enragedSpeed: 11.5, // Faster reposition speed after taking a hull hit (world units/sec)
  preferredMinCells: 6.5, // Minimum standoff distance from player tank (grid cells)
  preferredMaxCells: 10.5, // Maximum standoff distance from player tank (grid cells)
  maxRaidSec: 65.0, // Hard time limit for the entire raid before forced departure (sec)
  telegraphSec: 1.1, // Warning telegraph duration before firing a rocket salvo (sec)
  telegraphTrackSec: 0.55, // Initial portion of telegraph that tracks player movement (sec)
  rocketLeadFactor: 0.65, // Velocity lead factor used for rocket telegraph aiming
  repositionSec: 3.5, // Timeout when flying to a new standoff point (sec)
  postSalvoSec: 0.35, // Brief hover pause after a rocket salvo before repositioning (sec)
  apsCharges: 1, // Tier 2 ATGM-intercepting flare charges per raid
  rocketSalvos: 3, // Tier 2 rocket salvo count per raid
  autocannonAmmo: 30, // Tier 2 chin-gun rounds carried per raid
  autocannonRangeCells: 14, // Maximum engagement range for chin-gun bursts (grid cells)
  autocannonLeadFactor: 0.75, // Velocity lead factor for enemy chin-gun aiming
  rewardCredits: 450, // Credits awarded for shooting down the enemy gunship
  rewardScore: 1200, // Score points awarded for shooting down the enemy gunship
});
