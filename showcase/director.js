import { MAMMOTH } from '../public/src/game/constants.js';
import { ScenarioDirector } from '../public/src/game/scenario/director.js';
import { RANK_LADDER } from '../public/src/sim/medals.js';
import { EnemyClass, GameStatus, TileType } from '../public/src/game/types.js';

/**
 * Interactive highlight director for the promo showcase reel on Berlin: Brandenburg Gate (Map 16).
 * - The player controls VANGUARD directly (WASD, mouse aim/fire, Space/Right-Click ATGM, 1..5 abilities, C/V camera & FPV).
 * - Enemy tanks are scenario actors (ScenarioDirector): they follow scripted routes and return fire
 *   when they have line-of-sight; some are handed to their own AI mid-scene.
 * - Showcase-only rules: player HP never drops below 30%, cannon ammo refills, every air support is
 *   unlocked (top rank, recon drone owned) and battle credits never run out.
 * - Gunship scenes call in enemy attack helicopters; the armored train runs on the railway along the
 *   north edge only in its own scene (every other scene holds it offscreen).
 * - Transitions to the next highlight 3.0 seconds after the last enemy (tank, gunship or armored
 *   train) in the scene is gone.
 */
/** Battle credits for the reel: enough to call every kind of air support again and again. */
const SHOWCASE_CREDITS = 1_000_000;

export class ShowcaseDirector extends ScenarioDirector {
  constructor(engine, sectorIndex, { onFade, initialScene = 0, lockScene = false, hardMode = false } = {}) {
    super(engine);
    // Hard Mode (?hard=1): fog of war and the other Hard Mode rules stay on in every scene.
    this.hardMode = hardMode;
    // The player can be hurt but never destroyed. 30% keeps the tank above the low-HP slowdown
    // (DURABILITY.LOW_RATIO) and below the repair kit trigger (REPAIR_KIT.TRIGGER_RATIO).
    engine.playerHpFloorRatio = 0.3;
    // Top rank: every air strike variant (bombs, thermobaric, AC-130, air mines) is unlocked.
    engine.playerRankOverride = RANK_LADDER.at(-1).id;
    this.sectorIndex = sectorIndex;
    this.onFade = onFade || (() => {});
    this.sceneIndex = Math.max(0, initialScene);
    this.lockScene = lockScene;
    this.sceneElapsed = 0;
    this.clearTimer = 0;
    this.clearDelaySec = 3.0;
    this.fadeState = 'idle'; // 'idle' | 'fading_out' | 'fading_in'
    this.fadeTimer = 0;
    this.fadeDuration = 0.35;
    this.scenes = this.buildScenes();
    if (this.sceneIndex >= this.scenes.length) {
      this.sceneIndex = 0;
    }
  }

  start() {
    this.loadScene(this.sceneIndex);
    this.fadeState = 'fading_in';
    this.fadeTimer = this.fadeDuration;
    this.onFade(1);
  }

  configureLoadout({ cannon, chassis, frame, engine: eng, armor, aps = 0, missiles = 0, reconDrone = true, missileFpv = false }) {
    const { engine } = this;
    engine.setHardMode(this.hardMode);
    engine.setMissileFpvEnabled(Boolean(missileFpv));
    // A scene with missiles or APS charges also installs the ATGM pod / APS module: without the
    // module the ammunition cannot be used (and the pod is missing from the tank model).
    engine.atgmOwned = missiles > 0;
    engine.apsOwned = aps > 0;
    engine.reconDroneOwned = reconDrone;
    engine.reconDroneCooldown = 0;
    engine.temporaryCredits = SHOWCASE_CREDITS;
    engine.applyUpgrades({ cannon, chassis, frame, engine: eng, armor });
    engine.recomputePlayerStats(false);
    // Magazines are filled after the frame is fitted, since the frame sets their capacity.
    engine.missileAmmo = Math.min(missiles, engine.getPlayerMaxMissileAmmo());
    engine.apsAmmo = [0, 0, 0, 0];
    if (aps > 0) engine.addApsRounds(Math.min(aps, engine.getPlayerMaxApsAmmo()));
    engine.cannonAmmo = engine.getPlayerMaxCannonAmmo?.() ?? 36;
    engine.playerHp = engine.playerMaxHp;
    engine.syncApsVisuals?.();
    engine.emitHudUpdate?.();
  }

  /** Sets the scene camera at once (no turn animation from the previous scene's angle). */
  frameCamera(azimuth, frustumSize) {
    const { engine } = this;
    engine.cameraAzimuth = azimuth;
    engine.targetCameraAzimuth = azimuth;
    engine.frustumSize = frustumSize;
    engine.updateCameraProjection?.();
  }

  loadScene(index) {
    const { engine } = this;
    this.sceneIndex = index % this.scenes.length;
    this.sceneElapsed = 0;
    this.clearTimer = 0;
    this.resetScenario();

    engine.keys = {};
    engine.touchMoveX = 0;
    engine.touchMoveY = 0;
    engine.isMouseDown = false;
    engine.setHardMode(this.hardMode);
    engine.loadSector(this.sectorIndex, true);
    engine.status = GameStatus.PLAYING;
    engine.bossActive = false;
    engine.bossUnit = null;
    engine.cameraPreset = 'ISOMETRIC';

    const scene = this.scenes[this.sceneIndex];
    // The railway along the north edge stays quiet except in the armored train scene.
    if (!scene.armoredTrain) this.holdTrains();
    scene.setup();
    engine.emitHudUpdate?.();
  }

  step(dt) {
    const { engine } = this;
    if (engine.status !== GameStatus.PLAYING && !engine.airSupportTargeting) {
      engine.status = GameStatus.PLAYING;
    }
    if ((engine.temporaryCredits ?? 0) < SHOWCASE_CREDITS / 2) {
      engine.temporaryCredits = SHOWCASE_CREDITS;
    }
    if ((engine.cannonAmmo ?? 0) < 10) {
      engine.cannonAmmo = engine.getPlayerMaxCannonAmmo?.() ?? 36;
    }
    // The ATGM magazine refills once empty, so a gunship can always be brought down.
    if (engine.atgmOwned && (engine.missileAmmo ?? 0) <= 0) {
      engine.missileAmmo = engine.getPlayerMaxMissileAmmo();
    }

    if (this.fadeState === 'fading_out') {
      this.fadeTimer += dt;
      const p = Math.min(1, this.fadeTimer / this.fadeDuration);
      this.onFade(p);
      if (p >= 1) {
        const nextIdx = this.lockScene ? this.sceneIndex : (this.sceneIndex + 1) % this.scenes.length;
        this.loadScene(nextIdx);
        this.fadeState = 'fading_in';
        this.fadeTimer = 0;
      }
      return;
    }

    if (this.fadeState === 'fading_in') {
      this.fadeTimer += dt;
      const p = Math.max(0, 1 - this.fadeTimer / this.fadeDuration);
      this.onFade(p);
      if (p <= 0) {
        this.fadeState = 'idle';
      }
    }

    const scene = this.scenes[this.sceneIndex];
    this.sceneElapsed += dt;
    scene.update(this.sceneElapsed, dt);

    // Transition 3.0 seconds after the last enemy (tank, gunship or armored train) in the scene is gone
    const anyAlive =
      engine.enemies.some((e) => e && e.hp > 0 && !e._removed) ||
      this.helicoptersAloft() > 0 ||
      Boolean(this.enemyArmoredTrain());
    if (!anyAlive && this.sceneElapsed > 0.5) {
      this.clearTimer += dt;
      if (this.clearTimer >= this.clearDelaySec && this.fadeState === 'idle') {
        this.fadeState = 'fading_out';
        this.fadeTimer = 0;
      }
    } else {
      this.clearTimer = 0;
    }
  }

  buildScenes() {
    const { engine } = this;

    // 1. Forest Convoy Ambush — 4-tank convoy marching single-file along Tiergarten forest edge (row 18)
    const forestAmbush = {
      setup: () => {
        this.configureLoadout({ cannon: 3, chassis: 3, frame: 3, engine: 3, armor: 3, missiles: 4 });
        // Player concealed in Tiergarten forest (row 16, col 8) overlooking the east-west avenue
        this.placePlayer(16, 8, 0, 0);
        // Looking from the north-west: the default south-east view puts the apartment block
        // south of the avenue between the camera and the convoy.
        this.frameCamera(-Math.PI * 0.75, 25);

        const convoySpeed = 2.7;
        this.spawnActor('c1', EnemyClass.SCOUT, 18, 16, { hullAngle: -Math.PI / 2, turretAngle: -Math.PI / 2, worldSpeed: convoySpeed, fireDelay: 0.9 });
        this.spawnActor('c2', EnemyClass.STANDARD, 18, 19, { hullAngle: -Math.PI / 2, turretAngle: -Math.PI / 2, worldSpeed: convoySpeed, fireDelay: 1.1 });
        this.spawnActor('c3', EnemyClass.SAPPER, 18, 22, { hullAngle: -Math.PI / 2, turretAngle: -Math.PI / 2, worldSpeed: convoySpeed, fireDelay: 1.3 });
        this.spawnActor('c4', EnemyClass.ARMOR, 18, 25, { hullAngle: -Math.PI / 2, turretAngle: -Math.PI / 2, worldSpeed: convoySpeed, fireDelay: 1.5 });
        engine.setStatusBanner('HIGHLIGHT 01 // TIERGARTEN CONVOY AMBUSH', 2.6);
      },
      update: (t, dt) => {
        const { c1, c2, c3, c4 } = this.actors;
        const routes = [
          [c1, [[18, 2], [17, 16]]],
          [c2, [[18, 4], [17, 18]]],
          [c3, [[18, 6], [17, 20]]],
          [c4, [[18, 8], [17, 22]]],
        ];
        // The ambush is sprung once any convoy tank is hit or destroyed: the whole convoy breaks
        // formation and fights on with its own AI (cover, flanking), aware of the player.
        const convoy = [c1, c2, c3, c4];
        const ambushed = convoy.some((tank) => tank && (tank.hp < tank.maxHp || !this.isLive(tank)));
        if (ambushed) {
          this.once('ambush_sprung', () => convoy.forEach((tank) => this.setBehavior(tank, 'default')));
        }
        // Otherwise each tank keeps marching and joins the fight when its route ends.
        for (const [tank, route] of routes) {
          if (this.followActorRoute(tank, route, dt)) this.setBehavior(tank, 'default');
        }
        if (t > 2.5) this.once('c3_mine', () => this.special(c3, 'set_mine'));

        this.aimAndAutoFireActor(c1, 1.5, dt);
        this.aimAndAutoFireActor(c2, 1.6, dt);
        this.aimAndAutoFireActor(c3, 1.8, dt);
        this.aimAndAutoFireActor(c4, 1.9, dt);
      },
    };

    // 2. Urban Advance & Brick Breach (east of the Brandenburg Gate, brick wall at col 27)
    // Two pairs close in on the player: ARMOR breaches the wall from the east while a STANDARD
    // covers it; a STRIKER and a SAPPER sweep up the avenue from the south and mine it. Once the
    // wall is breached or any of them is hit, they all fight on with their own AI.
    const urbanBreach = {
      setup: () => {
        this.configureLoadout({ cannon: 4, chassis: 3, frame: 3, engine: 4, armor: 3, aps: 6, missiles: 3 });
        // Lane west of the brick wall at col 27 (col 25 is a house).
        this.placePlayer(23, 26, Math.PI / 2, Math.PI / 2);
        this.frameCamera(Math.PI * 0.25, 25);
        this.spawnActor('armor', EnemyClass.ARMOR, 23, 36, { hullAngle: -Math.PI / 2, fireDelay: 1.0 });
        this.spawnActor('std', EnemyClass.STANDARD, 23, 37, { hullAngle: -Math.PI / 2, fireDelay: 1.2 });
        this.spawnActor('striker', EnemyClass.STRIKER, 26, 36, { hullAngle: -Math.PI / 2, fireDelay: 1.4 });
        this.spawnActor('sapper', EnemyClass.SAPPER, 25, 37, { hullAngle: -Math.PI / 2, fireDelay: 1.0 });
        engine.setStatusBanner('HIGHLIGHT 02 // URBAN ADVANCE & BRICK BREACH', 2.6);
      },
      update: (t, dt) => {
        const { armor, std, striker, sapper } = this.actors;
        const squad = [armor, std, striker, sapper];
        const wallStanding = engine.grid[23]?.[27]?.type === TileType.BRICK;
        const contact = squad.some((tank) => tank && (tank.hp < tank.maxHp || !this.isLive(tank)));
        if (contact || (!wallStanding && t > 1)) {
          this.once('urban_fight', () => squad.forEach((tank) => this.setBehavior(tank, 'default')));
        }

        // East pair: ARMOR drives up to the wall and shells it; STANDARD takes the side lane.
        if (this.followActorRoute(armor, [[23, 30]], dt, 0.6) && wallStanding) {
          this.fireAtCell(armor, 23, 27, 0.9, dt);
        } else {
          this.aimAndAutoFireActor(armor, 1.7, dt);
        }
        this.followActorRoute(std, [[23, 34], [24, 32]], dt, 0.6);
        this.aimAndAutoFireActor(std, 1.5, dt);

        // South pair: up the avenue towards the mouth of the player's lane.
        this.followActorRoute(striker, [[26, 31], [25, 29]], dt, 0.55);
        this.aimAndAutoFireActor(striker, 2.2, dt, { homing: true });
        this.followActorRoute(sapper, [[25, 32], [26, 28]], dt, 0.6);
        this.aimAndAutoFireActor(sapper, 1.6, dt);
        if (t > 4.0) this.once('sapper_mine', () => this.special(sapper, 'set_mine'));
      },
    };

    // 3. Tiergarten Firestorm (forest road at row 6, forest belt rows 3..4, grove at row 7)
    // Two flamethrowers torch the woods on both sides of the player; the fire spreads on its own.
    // ARMOR and SCOUT close in behind the smoke, then everyone fights on with their own AI.
    let fire = null;
    const tiergartenFire = {
      setup: () => {
        fire = { north: null, south: null };
        this.configureLoadout({ cannon: 4, chassis: 4, frame: 4, engine: 4, armor: 4, missiles: 4 });
        this.placePlayer(6, 12, Math.PI / 2, Math.PI / 2);
        this.frameCamera(Math.PI * 0.25, 26);
        this.spawnActor('flameN', EnemyClass.FLAMETHROWER, 6, 22, { hullAngle: -Math.PI / 2, fireDelay: 0.6 });
        this.spawnActor('flameS', EnemyClass.FLAMETHROWER, 10, 11, { hullAngle: Math.PI, fireDelay: 0.6 });
        this.spawnActor('armor', EnemyClass.ARMOR, 6, 27, { hullAngle: -Math.PI / 2, fireDelay: 1.2 });
        this.spawnActor('scout', EnemyClass.SCOUT, 9, 22, { hullAngle: -Math.PI / 2, fireDelay: 0.9 });
        engine.setStatusBanner('HIGHLIGHT 03 // TIERGARTEN FIRESTORM', 2.6);
      },
      update: (t, dt) => {
        const { flameN, flameS, armor, scout } = this.actors;
        const squad = [flameN, flameS, armor, scout];
        const contact = squad.some((tank) => tank && (tank.hp < tank.maxHp || !this.isLive(tank)));
        if (contact || t > 10) {
          this.once('fire_fight', () => squad.forEach((tank) => this.setBehavior(tank, 'default')));
        }

        // A flamethrower reaches its spot, lights the trees and sprays them briefly (napalm puffs
        // flatten the trees they hit, so a long spray would put the fire out).
        const torch = (tank, key, route, [row, col]) => {
          if (!this.followActorRoute(tank, route, dt, 0.7)) return;
          if (fire[key] === null) {
            fire[key] = t;
            this.igniteForest(row, col);
          }
          if (t - fire[key] < 0.6) this.fireAtCell(tank, row, col, 0.12, dt);
          else this.aimAndAutoFireActor(tank, 1.0, dt);
        };
        if (t > 0.8) torch(flameN, 'north', [[6, 17], [5, 15]], [4, 13]);
        if (t > 1.6) torch(flameS, 'south', [[8, 11]], [7, 13]);

        if (t > 3.0) this.followActorRoute(armor, [[6, 19]], dt, 0.6);
        this.aimAndAutoFireActor(armor, 1.7, dt);
        if (t > 4.0) this.followActorRoute(scout, [[8, 18], [7, 16]], dt, 0.8);
        this.aimAndAutoFireActor(scout, 1.4, dt);
      },
    };

    // 4. HQ Under Siege (south: the player's HQ workshop at row 39, Tiergarten strip cols 18..21)
    // The player holds the road in front of the HQ cover wall. A HOWITZER shells the approach from
    // behind the park, a STANDARD comes down the boulevard, a STEALTH sniper fires from a back
    // lot and a KAMIKAZE rushes in along the avenue. The ATGM with its FPV chase camera reaches the
    // howitzer over the trees. On contact everyone fights on with their own AI.
    const hqSiege = {
      setup: () => {
        this.configureLoadout({ cannon: 5, chassis: 4, frame: 4, engine: 4, armor: 4, aps: 6, missiles: 8, missileFpv: true });
        // One row north of the cover wall, so the tall concrete does not hide the tank.
        this.placePlayer(35, 20, Math.PI, Math.PI);
        this.frameCamera(Math.PI * 0.25, 28);
        this.spawnActor('howie', EnemyClass.HOWITZER, 28, 22, { hullAngle: 0, fireDelay: 2.0 });
        this.spawnActor('std', EnemyClass.STANDARD, 27, 23, { hullAngle: 0, fireDelay: 1.3 });
        this.spawnActor('sniper', EnemyClass.STEALTH, 33, 24, { hullAngle: -Math.PI / 2, fireDelay: 2.5 });
        this.spawnActor('kami', EnemyClass.KAMIKAZE, 31, 2, { hullAngle: Math.PI / 2 });
        engine.setStatusBanner('HIGHLIGHT 04 // HQ UNDER SIEGE: ATGM FPV [RIGHT CLICK / SPACE]', 3.0);
      },
      update: (t, dt) => {
        const { howie, std, sniper, kami } = this.actors;
        const squad = [howie, std, sniper, kami];
        const contact = squad.some((tank) => tank && (tank.hp < tank.maxHp || !this.isLive(tank)));
        if (contact) this.once('hq_fight', () => squad.forEach((tank) => this.setBehavior(tank, 'default')));

        // Artillery walks its shells up the road towards the HQ cover.
        if (t > 2.0) this.once('barrage_1', () => this.barrage(howie, 31, 20));
        if (t > 6.0) this.once('barrage_2', () => this.barrage(howie, 34, 19));
        if (t > 10.0) this.once('barrage_3', () => this.barrage(howie, 35, 21));

        this.followActorRoute(std, [[34, 23]], dt, 0.55);
        this.aimAndAutoFireActor(std, 1.6, dt);
        this.aimAndAutoFireActor(sniper, 3.0, dt);
        // The kamikaze runs the avenue, then its own hunter AI makes the zigzag charge.
        if (t > 1.5 && this.followActorRoute(kami, [[31, 16]], dt, 0.9)) this.setBehavior(kami, 'default');
      },
    };

    // 5. Oil Depot Raid (east: fuel barrels and oil slicks at rows 14..15, forest behind them at cols 33..35)
    // An ARMOR guards the depot next to the barrels, an ENGINEER pulls up behind it (once the fight
    // starts its support AI welds the damaged guard) and a STANDARD covers from the north. A JAMMER
    // hides in the trees behind the barrels: the recon drone finds it and an air strike finishes it.
    // Shooting the barrels sets off a chain explosion and burning oil.
    const oilDepotRaid = {
      setup: () => {
        this.configureLoadout({ cannon: 4, chassis: 4, frame: 4, engine: 4, armor: 4, aps: 4, reconDrone: true });
        this.placePlayer(10, 27, Math.PI * 0.3, Math.PI * 0.3);
        this.frameCamera(Math.PI * 0.25, 27);
        this.spawnActor('guard', EnemyClass.ARMOR, 14, 30, { hullAngle: -Math.PI / 2, fireDelay: 1.2 });
        this.spawnActor('welder', EnemyClass.ENGINEER, 12, 28, { hullAngle: Math.PI / 2 });
        this.spawnActor('std', EnemyClass.STANDARD, 8, 31, { hullAngle: Math.PI, fireDelay: 1.0 });
        this.spawnActor('jammer', EnemyClass.JAMMER, 15, 35, { hullAngle: -Math.PI / 2 });
        engine.setStatusBanner('HIGHLIGHT 05 // OIL DEPOT RAID: RECON DRONE [3] & AIR STRIKE [4]', 3.0);
      },
      update: (t, dt) => {
        const { guard, welder, std } = this.actors;
        const squad = [guard, welder, std];
        const contact = squad.some((tank) => tank && (tank.hp < tank.maxHp || !this.isLive(tank)));
        // The jammer stays put in the trees; the depot crew fights on with its own AI.
        if (contact || t > 12) this.once('depot_fight', () => squad.forEach((tank) => this.setBehavior(tank, 'default')));

        this.aimAndAutoFireActor(guard, 1.7, dt);
        this.followActorRoute(std, [[8, 29]], dt, 0.5);
        this.aimAndAutoFireActor(std, 1.5, dt);
        // North of the guard: the depot barrels at (14..15, 31..33) must not be crushed on the way.
        this.followActorRoute(welder, [[13, 30]], dt, 0.5);
      },
    };

    // 6. Gunship Hunt (Pariser Platz)
    // A lone attack helicopter sweeps in from the south-east and rocket-strikes the square. Its APS
    // stops the first ATGMs; two hits bring it down (helicopter-controller.js). A STANDARD comes
    // up the boulevard behind it to keep the player moving.
    const gunshipHunt = {
      setup: () => {
        this.configureLoadout({ cannon: 4, chassis: 4, frame: 4, engine: 4, armor: 4, aps: 8, missiles: 10 });
        this.placePlayer(23, 20, Math.PI, Math.PI);
        this.frameCamera(Math.PI * 0.25, 30);
        this.spawnActor('std', EnemyClass.STANDARD, 25, 34, { hullAngle: -Math.PI / 2, fireDelay: 1.4 });
        engine.setStatusBanner('HIGHLIGHT 06 // GUNSHIP HUNT: ATGM [RIGHT CLICK / SPACE]', 3.0);
      },
      update: (t, dt) => {
        const { std } = this.actors;
        if (t > 1.0) this.once('gunship', () => this.callHelicopter({ fromRow: 34, fromCol: 48, hoverRow: 30, hoverCol: 26 }));
        if (std && (std.hp < std.maxHp || t > 14)) this.once('std_fight', () => this.setBehavior(std, 'default'));
        if (t > 5.0) this.followActorRoute(std, [[25, 24]], dt, 0.55);
        this.aimAndAutoFireActor(std, 1.6, dt);
      },
    };

    // 7. Armored Train on the Stadtbahn (railway along the north edge, row 0)
    // An enemy armored train rolls in from the west, halts across from the player at the Grosser
    // Stern for a gun duel, then rolls on; it comes back from the west until every car is wrecked.
    // Its APS cars stop ATGMs, so air strikes and the cannon do the heavy work.
    let rail = null;
    const armoredTrain = {
      armoredTrain: true,
      setup: () => {
        rail = { pass: 0, haltedPass: -1, haltUntil: null };
        this.configureLoadout({ cannon: 5, chassis: 4, frame: 4, engine: 4, armor: 5, aps: 8, missiles: 6 });
        this.placePlayer(3, 20, Math.PI, Math.PI);
        this.frameCamera(Math.PI * 0.25, 30);
        // Start with the locomotive just inside the west edge instead of a long run-in.
        const train = this.enemyArmoredTrain();
        if (train) train.headDist = 6;
        engine.setStatusBanner('HIGHLIGHT 07 // ARMORED TRAIN: CANNON & AIR STRIKE [4]', 3.0);
      },
      update: (t) => {
        const train = this.enemyArmoredTrain();
        if (!train) return;
        // Every pass the train halts with its locomotive east of the player, then rolls on.
        const headCol = this.trainHeadCol(train);
        if (train.motion !== 0 && headCol !== null && headCol >= 24 && headCol <= 27 && rail.haltedPass !== rail.pass) {
          rail.haltedPass = rail.pass;
          rail.haltUntil = t + 9.0;
          this.setTrainHalted(train, true);
          engine.setStatusBanner('ARMORED TRAIN HALTED // ENGAGE!', 1.8);
        } else if (train.motion === 0 && rail.haltUntil !== null && t >= rail.haltUntil) {
          rail.haltUntil = null;
          this.setTrainHalted(train, false);
        }
        // A new pass starts once the train has left the map.
        if (train.offscreen && rail.haltedPass === rail.pass) rail.pass += 1;
      },
    };

    // 8. Air-Land Assault (Unter den Linden, west end)
    // A STANDARD and an ARMOR push west down the boulevard while a gunship covers them from the
    // air. On contact the tanks fight on with their own AI.
    const airLandAssault = {
      setup: () => {
        this.configureLoadout({ cannon: 5, chassis: 4, frame: 4, engine: 5, armor: 4, aps: 10, missiles: 10, missileFpv: true });
        this.placePlayer(26, 6, Math.PI / 2, Math.PI / 2);
        this.frameCamera(Math.PI * 0.25, 29);
        this.spawnActor('std', EnemyClass.STANDARD, 25, 28, { hullAngle: -Math.PI / 2, fireDelay: 1.2 });
        this.spawnActor('armor', EnemyClass.ARMOR, 26, 31, { hullAngle: -Math.PI / 2, fireDelay: 1.5 });
        engine.setStatusBanner('HIGHLIGHT 08 // AIR-LAND ASSAULT: ATGM FPV [V]', 3.0);
      },
      update: (t, dt) => {
        const { std, armor } = this.actors;
        const squad = [std, armor];
        const contact = squad.some((tank) => tank && (tank.hp < tank.maxHp || !this.isLive(tank)));
        if (contact || t > 16) this.once('assault_fight', () => squad.forEach((tank) => this.setBehavior(tank, 'default')));
        if (t > 3.0) this.once('gunship', () => this.callHelicopter({ fromRow: 18, fromCol: 48, hoverRow: 31, hoverCol: 13 }));
        this.followActorRoute(std, [[25, 15]], dt, 0.55);
        this.aimAndAutoFireActor(std, 1.5, dt);
        if (t > 1.5) this.followActorRoute(armor, [[26, 18]], dt, 0.5);
        this.aimAndAutoFireActor(armor, 1.8, dt);
      },
    };

    // 9. BOSS_MAMMOTH & Escort Climax Duel (Unter den Linden Boulevard rows 25..26)
    const bossMammoth = {
      setup: () => {
        this.configureLoadout({
          cannon: 5,
          chassis: 5,
          frame: 5,
          engine: 5,
          armor: 5,
          aps: 16,
          missiles: 8,
          reconDrone: true,
        });
        this.placePlayer(25, 11, Math.PI / 2, Math.PI / 2);
        this.frameCamera(Math.PI * 0.25, 27);
        this.spawnActor('escort1', EnemyClass.STANDARD, 25, 21, { hullAngle: -Math.PI / 2, fireDelay: 0.8 });
        this.spawnActor('escort2', EnemyClass.STRIKER, 26, 23, { hullAngle: -Math.PI / 2, fireDelay: 1.0 });
        // Row 25.5: the boss hull needs both free avenue rows (row 27 is houses).
        this.spawnActor('boss', EnemyClass.BOSS_MAMMOTH, 25.5, 28, {
          hullAngle: -Math.PI / 2,
          hp: 180,
          isBoss: true,
          fireDelay: 1.0,
        });
        engine.setStatusBanner('FINAL HIGHLIGHT // BOSS: MAMMOTH MK-V', 3.0);
      },
      update: (t, dt) => {
        const { escort1, escort2, boss } = this.actors;
        this.followActorRoute(escort1, [[25, 16]], dt, 0.65);
        this.followActorRoute(escort2, [[26, 18]], dt, 0.6);

        this.aimAndAutoFireActor(escort1, 1.5, dt);
        this.aimAndAutoFireActor(escort2, 2.0, dt, { homing: true });

        // The 50% phase shield and its escort come from the engine's boss phase gates.
        this.followActorRoute(boss, [[25.5, 20]], dt, 0.45);
        this.aimAndAutoFireActor(boss, 1.7, dt);
        const salvo = { count: MAMMOTH.MISSILE_SALVO, spreadRad: MAMMOTH.MISSILE_SPREAD_RAD };
        if (t > 3.5) this.once('boss_missile_1', () => this.missileSalvo(boss, salvo));
        if (t > 9.0) this.once('boss_missile_2', () => this.missileSalvo(boss, salvo));
      },
    };

    return [forestAmbush, urbanBreach, tiergartenFire, hqSiege, oilDepotRaid, gunshipHunt, armoredTrain, airLandAssault, bossMammoth];
  }
}
