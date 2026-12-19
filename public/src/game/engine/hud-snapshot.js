/** Builds the HUD snapshot payload emitted to the UI layer. */

import {
  AIR_SUPPORT,
  PLAYER_UPGRADES,
  RADAR_RANGE_CELLS,
  TRACK_UPGRADE_COSTS,
  UPGRADE,
} from '../constants.js';
import { SECTORS, GRID_SIZE, TILE_SIZE } from '../levels.js';
import { SECTOR_BOSS_CONFIGS } from '../vehicles/tanks.js';
import { getObservedEnemyCondition } from '../../sim/ai.js';
import { buildContractHudSnapshot } from '../../sim/contract.js';
import {
  JAMMER_ECM,
  applyRadarJamming,
  isPointWithinJammerRadius,
} from '../../sim/jammer.js';
import { getRankProgress } from '../../sim/medals.js';
import { N_ } from '../../i18n/index.js';
import { isActiveAirStrikeMission } from './air-support-controller.js';

export function buildHudSnapshot(engine) {
  const pendingTanks = engine._shipController?.deck.pendingTanks ?? 0;
  // Replace the authored groups in the scenario total with their difficulty-scaled budget.
  // Standalone enemies such as the carrier and bosses are already included in the total.
  const scheduler = engine.contractState?.scheduler;
  const scenarioTotal = engine.scenarioHost.hostilesTotal;
  const plannedTotal = scheduler && scenarioTotal != null
    ? scenarioTotal - scheduler.authoredBudget + scheduler.totalBudget
    : scenarioTotal;
  // Include delayed standalone spawns until they join the live enemy list.
  const pendingHostiles = scheduler && plannedTotal != null
    ? Math.max(0, plannedTotal - scheduler.totalSpawned - engine.scenarioHost.directSpawns)
    : engine.enemiesRemainingToSpawn;
  // Boss escorts are extra reinforcements, counted only once they arrive.
  const hostileTotal = plannedTotal == null ? null : plannedTotal + engine.scenarioHost.escortSpawns;
  const sector = SECTORS[engine.currentSectorIndex];
  const boss = engine.enemies.find((e) => e.isBoss);

  const cannonSpec =
    PLAYER_UPGRADES[UPGRADE.CANNON][(engine.effectiveUpgrades.cannon || 1) - 1];
  const chassisSpec =
    PLAYER_UPGRADES[UPGRADE.CHASSIS][(engine.effectiveUpgrades.chassis || 1) - 1];
  const frameSpec =
    PLAYER_UPGRADES[UPGRADE.FRAME][(engine.effectiveUpgrades.frame || 1) - 1];
  const engineSpec =
    PLAYER_UPGRADES[UPGRADE.ENGINE][(engine.effectiveUpgrades.engine || 1) - 1];
  const armorSpec =
    PLAYER_UPGRADES[UPGRADE.ARMOR][(engine.effectiveUpgrades.armor || 1) - 1];

  const apsTotal = engine.apsAmmo.reduce((a, b) => a + b, 0);

  let observedTarget = null;
  const priorityUnit = engine.enemies.find((e) => e.id === engine.priorityTargetId);
  const aimedUnit =
    priorityUnit ||
    engine.enemies.find((e) => Math.hypot(e.x - engine.aimWorld.x, e.z - engine.aimWorld.z) <= 2.4);
  if (aimedUnit) {
    observedTarget = {
      id: aimedUnit.id,
      name: aimedUnit.name,
      condition: getObservedEnemyCondition(aimedUnit),
      isPriority: aimedUnit.id === engine.priorityTargetId,
      aiState: engine.aiDebugMode ? aimedUnit.ai?.state : null,
      aiActions: engine.aiDebugMode ? engine.enemyActionSummary(aimedUnit) : null,
    };
  }

  const rawSensorContacts = Array.from(engine.sensorContacts.values()).map((c) => ({
    enemyId: c.enemyId,
    x: c.x,
    z: c.z,
    active: c.active,
    age: c.age,
    source: c.source,
  }));
  const radarJammed = isPointWithinJammerRadius(
    engine.playerX,
    engine.playerZ,
    engine.enemies,
    JAMMER_ECM.RADAR_RADIUS_CELLS * TILE_SIZE
  );
  const apsJammed =
    (engine.playerEmpDisruptTimer || 0) > 0 ||
    isPointWithinJammerRadius(
      engine.playerX,
      engine.playerZ,
      engine.enemies,
      JAMMER_ECM.SYSTEM_RADIUS_CELLS * TILE_SIZE
    );
  const radarSpec = engine.getPlayerRadarSpec();
  const radarRangeCells = radarSpec?.radarRangeCells ?? RADAR_RANGE_CELLS;
  const activeHeli = (engine.enemyHelicopters || []).find(
    (h) => h && h.phase !== 'crashing' && h.phase !== 'depart' && h.hullHitsRemaining > 0
  );
  const baseContactsList = radarJammed
    ? applyRadarJamming(rawSensorContacts, {
        playerX: engine.playerX,
        playerZ: engine.playerZ,
        elapsed: engine.clock?.elapsedTime ?? (typeof performance !== 'undefined' ? performance.now() * 0.001 : 0),
        radarRange: radarRangeCells * TILE_SIZE,
        halfArena: (GRID_SIZE * TILE_SIZE) / 2,
      })
    : rawSensorContacts;
  const sensorContactsList = [
    ...baseContactsList,
    ...(engine.enemyHelicopters || [])
      .filter((h) => h && h.phase !== 'crashing' && h.hullHitsRemaining > 0)
      .map((h) => ({
        enemyId: h.id,
        x: h.x,
        z: h.z,
        active: true,
        age: 0,
        source: 'air',
        kind: 'helicopter',
      })),
    ...(engine.airSupportMissions || [])
      .filter((m) => m && m.kind === 'ALLIED_HELI' && (m.phase === 'approach' || m.phase === 'patrol'))
      .map((m) => ({
        enemyId: m.airStrikeId || 'allied_heli',
        x: m.x,
        z: m.z,
        active: true,
        age: 0,
        source: 'air',
        kind: 'allied_heli',
      })),
  ];

  return {
    status: engine.status,
    warmingUp: Boolean(engine.isWarmingUp),
    defeatCinematicsActive: (engine.defeatCinematicsTimer || 0) > 0,
    victoryCinematicsActive: (engine.victoryCinematicsTimer || 0) > 0,
    sectorId: engine.currentSectorIndex,
    credits: engine.getAvailableCredits ? engine.getAvailableCredits() : (engine.playerSave?.credits ?? 0),
    creditsEarnedThisMission: engine.creditsEarnedThisMission || 0,
    isGarageOpen: engine.isGarageOpen,
    isGaragePaused: engine.isGaragePaused,
    trackUpgradeCosts: TRACK_UPGRADE_COSTS,
    durability: {
      components: { ...engine.durability?.components },
      modules: { ...engine.durability?.modules },
    },
    durabilityRepairQuote: engine.isGarageOpen ? engine.playerDurability.repairQuote() : [],
    effectiveUpgrades: engine.effectiveUpgrades,
    playerHp: Math.round(engine.playerHp * 10) / 10,
    playerMaxHp: engine.playerMaxHp,
    playerStats: engine.playerStats,
    cannonName: cannonSpec.name,
    chassisName: chassisSpec.name,
    frameName: frameSpec.name,
    engineName: engineSpec.name,
    armorName: armorSpec.name,
    playerFireCooldown: Math.max(0, engine.playerFireCooldown),
    playerMaxFireCooldown: Math.max(0.1, engine.playerMaxFireCooldown || engine.playerStats?.fireCooldown || 1.25),
    speedKmh: Math.round(Math.abs(engine.playerForwardSpeed || 0) * 9.5),
    playerForwardSpeed: engine.playerForwardSpeed || 0,
    currentSurface:
      typeof engine.currentSurface === 'string'
        ? engine.currentSurface
        : engine.currentSurface?.label || engine.currentSurface?.id || 'asphalt',
    playerArmorPanels: engine.playerArmorPanels,
    repairDroneState: engine.repairDroneState,
    smokeCharges: engine.smokeCharges,
    smokeMaxCharges: engine.getPlayerMaxSmokeCharges(),
    smokeCooldown: engine.smokeCooldown,
    priorityTargetId: engine.priorityTargetId,
    observedTarget,
    sensorContacts: sensorContactsList,
    discoveredMines: (engine.mines || [])
      .filter((m) => m && m.discovered)
      .map((m) => ({ id: m.id, x: m.x, z: m.z })),
    mineZones: (engine.mineZones || []).map((z) => ({
      id: z.id,
      x: z.x,
      z: z.z,
      radius: z.radius,
      kind: z.kind,
    })),
    mineProximity: engine.mineProximity ? { ...engine.mineProximity } : null,
    lootContainers: engine.lootContainers.map((c) => ({
      id: c.id,
      x: c.x,
      z: c.z,
      status: c.status,
      reward: c.reward,
    })),
    contract: buildContractHudSnapshot(engine.contractState, engine.playerX, engine.playerZ),
    survival: engine.scenarioHost.wavePanelSnapshot(),
    playerSave: engine.playerSave,
    assembledTank: engine.assembledTank,
    lastSettlementSummary: engine.lastSettlementSummary,
    aiDebugMode: engine.aiDebugMode,
    playerX: engine.playerX,
    playerZ: engine.playerZ,
    baseCenter: engine.sectorLoader.getCommandBaseCenter(),
    playerHullAngle: engine.playerHullAngle,
    playerTurretAngle: engine.playerTurretAngle,
    cameraAzimuth: engine.cameraAzimuth,
    apsAmmo: [...engine.apsAmmo],
    apsTotal,
    apsMaxAmmo: engine.getPlayerMaxApsAmmo(),
    missileAmmo: engine.missileAmmo,
    missileMaxAmmo: engine.getPlayerMaxMissileAmmo(),
    cannonAmmo: engine.cannonAmmo,
    cannonMaxAmmo: engine.getPlayerMaxCannonAmmo(),
    missileCooldown: engine.missileCooldown,
    apsOwned: Boolean(engine.apsOwned),
    atgmOwned: Boolean(engine.atgmOwned),
    reconDroneOwned: Boolean(engine.reconDroneOwned),
    smokeOwned: Boolean(engine.smokeOwned),
    reconDroneCooldown: Math.max(0, engine.reconDroneCooldown || 0),
    reconDroneActiveTimer: Math.max(0, engine.reconDroneActiveTimer || 0),
    reconDronePhase: engine.reconDroneMission?.phase || null,
    airStrikeActive: (engine.airSupportMissions || []).some(isActiveAirStrikeMission),
    airStrikeCooldown: Math.max(0, Number(engine.airStrikeCooldown) || 0),
    airRepairActive: (engine.airSupportMissions || []).some((m) => m.kind === 'REPAIR_DRONE'),
    airRepairCooldown: Math.max(0, Number(engine.airRepairCooldown) || 0),
    airDropCost: engine.airSupportController?.getAirDropCost?.() ?? AIR_SUPPORT.AIRDROP.cost,
    airDropShells: engine.getHqBonuses?.()?.airdropShells ?? AIR_SUPPORT.AIRDROP.shells,
    helicopterActive: Boolean(activeHeli),
    helicopterHp: activeHeli?.hullHitsRemaining ?? 0,
    helicopterMaxHp: activeHeli?.hullHitsMax ?? 2,
    helicopterAps: activeHeli?.apsCharges ?? 0,
    helicopterApsMax: activeHeli?.apsMaxCharges ?? 2,
    empTimer: engine.empTimer,
    radarJammed,
    apsJammed,
    inBaseRepairZone: engine.inBaseRepairZone,
    canRebuildStation: engine.serviceStation?.hp === 0 && !engine.serviceStation.rebuildRemaining,
    baseAlive: engine.baseAlive,
    baseInvulnerable: Boolean(engine.activeMapRules?.baseInvulnerable),
    baseHp: Math.ceil(engine.baseHp ?? (engine.baseAlive ? 1 : 0)),
    baseMaxHp: engine.baseMaxHp || 1,
    baseAutoRepairRate: 0,
    // Contracts may use another map mode for encounters, such as extermination.
    gameMode: engine.profileMode === 'contract' ? 'contract' : engine.activeMapRules?.gameMode || sector.gameMode || 'extermination',
    difficulty: engine.activeMissionDifficulty || engine.difficulty || 'normal',
    mapModeName: engine.activeMapRules?.name || N_('Total Extermination'),
    mapObjectiveLabel:
      engine.activeMapRules?.shortLabel || N_('DESTROY ALL HOSTILES'),
    defeatOnBaseLoss: Boolean(engine.activeMapRules?.defeatOnBaseLoss),
    enemyBaseAlive: Boolean(engine.enemyBaseAlive),
    enemyBaseHp: Math.ceil(engine.enemyBaseHp || 0),
    enemyBaseMaxHp: engine.enemyBaseMaxHp || 48,
    enemyBaseName: engine.enemyBaseName || N_('Enemy Fortified Citadel'),
    enemiesRemaining: pendingTanks + (engine.waveState
      ? engine.enemies.length +
        engine.enemiesRemainingToSpawn +
        (engine.waveState.boss && !engine.bossSpawned ? 1 : 0)
      : engine.enemies.length +
        pendingHostiles +
        (sector.rules.spawnSectorBossOnClear
          ? sector.bossSequence?.length
            ? engine.bossSequenceStarted
              ? sector.bossSequence.slice(engine.bossStageIndex + 1).reduce((s, st) => s + st.length, 0)
              : sector.bossSequence.reduce((s, st) => s + st.length, 0)
            : !engine.bossSpawned
            ? 1
            : 0
          : 0)),
    activeFactories: engine.worldStructures?.reduce((count, st) =>
      st.production && st.hp > 0 ? count + 1 : count, 0) ?? 0,
    totalEnemiesInSector: engine.scenarioHost.landingSpawns + pendingTanks + (engine.waveState
      ? engine.waveState.totalHostiles || 1
      : engine.scenarioHost.factorySpawns + (hostileTotal ?? (engine.initialEnemyCount || sector.enemyCount) +
        (sector.rules.spawnSectorBossOnClear
          ? sector.bossSequence?.length
            ? sector.bossSequence.reduce((s, st) => s + st.length, 0)
            : 1
          : 0))),
    minesActive: engine.mines.length,
    ships: (engine.ships || []).filter(s => s.mesh.visible).map(s => ({
      x: s.x, z: s.z, yaw: s.yaw, faction: s.faction, halfWidth: s.halfWidth, halfLength: s.halfLength,
      boss: s.boss && s.hp > 0 ? engine.shipController.get(s.id) : null,
      displayName: s.displayName, apsCharges: s.apsCharges, apsMaxCharges: s.apsMaxCharges, phase: s.phase ?? 0,
    })),
    bossActive: Boolean(boss),
    bossName:
      engine.enemies.filter((u) => u.isBoss).length > 1
        ? engine.enemies
            .filter((u) => u.isBoss)
            .map((u) => u.name)
            .join(' & ')
        : boss?.name ||
          engine.waveState?.boss?.name ||
          sector.bossName,
    bossTitle:
      SECTOR_BOSS_CONFIGS[boss?.enemyClass]?.role ||
      engine.waveState?.boss?.title ||
      sector.bossTitle,
    bossCondition: boss ? getObservedEnemyCondition(boss) : N_('INTACT'),
    bossHp: boss ? Math.ceil(boss.hp) : 0,
    bossMaxHp: boss ? boss.maxHp : 1,
    bossPhaseLabel: boss
      ? boss.titanOverload
        ? N_('OVERLOAD')
        : boss.mammothEnraged || boss.hydraEnraged || boss.infernoEnraged || boss.titanEscortCalled
        ? N_('PHASE 2')
        : N_('PHASE 1')
      : N_('PHASE 1'),
    bossPhaseShield: boss ? Math.max(0, Math.round((boss.phaseShieldTimer || 0) * 10) / 10) : 0,
    bossApsCharges: boss ? boss.apsCharges ?? 0 : 0,
    bossApsMaxCharges: boss ? boss.apsMaxCharges ?? 0 : 0,
    inForest: engine.inForest,
    inSmoke: engine.inSmoke,
    onIce: engine.onIce,
    onSand: engine.onSand,
    kills: engine.kills,
    blocksDestroyed: engine.blocksDestroyed,
    shotsFired: engine.shotsFired,
    shotsHit: engine.shotsHit,
    medalTrackerState: engine.medalTracker?.snapshot() || null,
    statusMessage: engine.statusMessage,
    airSupportTargeting: engine.airSupportTargeting ? { ...engine.airSupportTargeting } : null,
    profileMode: engine.profileMode || 'campaign',
    playerRankId:
      engine.airSupportController?.getPlayerRankId?.() ||
      getRankProgress(engine.campaignSaveRepo?.loadPlayerSave?.()).currentRank.id,
    hqTree: engine.getHqTree?.() || null,
    radarRangeCells,
    terrainGrid: engine.grid,
  };
}

