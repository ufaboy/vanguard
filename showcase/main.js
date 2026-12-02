import { CAMERA_LABELS } from '../public/src/app/state.js';
import { TankGameEngine } from '../public/src/game/engine/engineCore.js';
import { pregenerateTextures } from '../public/src/game/render/texture-gen.js';
import { SECTORS, normalizeMapDefinition } from '../public/src/game/levels.js';
import { GameStatus } from '../public/src/game/types.js';
import { sound } from '../public/src/game/sound.js';
import { setHidden } from '../public/src/ui/dom-helpers.js';
import { renderNorthUpSensorMinimap } from '../public/src/ui/minimap.js';
import { renderBattlefieldHud } from '../public/src/ui/battle-hud.js';
import { renderAirReconHud } from '../public/src/ui/air-recon-hud.js';
import { buildShowcaseMapDefinition } from './showcase-map.js';
import { ShowcaseDirector } from './director.js';

async function initShowcase() {
  const mountEl = document.getElementById('canvas-mount');
  const fadeEl = document.getElementById('scene-fade');
  if (!mountEl) return;

  // Mute audio by default for clean automated promo playback without browser autoplay warnings.
  sound.enabled = false;

  // URL options: ?scene=N (start scene, 1-based), &lock=1 (repeat that scene), &hard=1 (Hard Mode).
  const params = new URLSearchParams(window.location.search);
  const hardMode = params.get('hard') === '1';

  const rawShowcaseMap = buildShowcaseMapDefinition();
  const showcaseSector = normalizeMapDefinition(rawShowcaseMap, SECTORS.length);
  const showcaseSectorIndex = SECTORS.length;
  SECTORS.push(showcaseSector);

  const state = {
    cameraPreset: 'ISOMETRIC',
    missileFpvEnabled: false,
    hardMode,
    soundEnabled: false,
    graphicsQuality: 'high',
    fpsCap: 60,
    hudCollapsed: false,
    upgrades: { cannon: 2, chassis: 2, frame: 2, engine: 2, armor: 2 },
    hud: {
      status: GameStatus.PLAYING,
      sectorId: showcaseSectorIndex,
      gameMode: 'extermination',
      playerHp: 22,
      playerMaxHp: 22,
      shotsFired: 0,
      shotsHit: 0,
    },
  };

  let engine = null;
  let director = null;
  let pregenerated = null;
  try {
    pregenerated = pregenerateTextures();
  } catch {
    pregenerated = null;
  }

  const renderHud = (snapshot, syncedUpgrades) => {
    state.hud = snapshot;
    state.cameraPreset = engine?.cameraPreset || state.cameraPreset;
    state.missileFpvEnabled = Boolean(engine?.missileFpvEnabled);
    if (syncedUpgrades) state.upgrades = syncedUpgrades;

    // Air support targeting (strike variant picker, abort) replaces the battle HUD, as in the game.
    const airReconHud = document.getElementById('air-recon-hud');
    const targeting = Boolean(snapshot.airSupportTargeting);
    for (const id of ['top-telemetry', 'top-compass', 'top-controls', 'modifiers-strip', 'sensor-minimap', 'bottom-hud']) {
      setHidden(document.getElementById(id), targeting);
    }
    setHidden(airReconHud, !targeting);
    if (targeting) {
      renderAirReconHud(airReconHud, snapshot);
      return;
    }

    const hpPercent = Math.max(0, Math.min(140, (snapshot.playerHp / Math.max(1, snapshot.playerMaxHp)) * 100));
    const isOverhealed = snapshot.playerHp > snapshot.playerMaxHp;
    const isLowHp = snapshot.playerHp / Math.max(1, snapshot.playerMaxHp) < 0.33;

    renderNorthUpSensorMinimap(snapshot);
    renderBattlefieldHud({
      state,
      hud: snapshot,
      upgrades: state.upgrades,
      currentSector: showcaseSector,
      cameraLabels: CAMERA_LABELS,
      hpPercent,
      isOverhealed,
      isLowHp,
    });
  };

  engine = new TankGameEngine(mountEl, renderHud, {
    quality: 'high',
    fpsCap: 60,
    pregeneratedTextures: pregenerated,
    scriptedMode: true,
    // Promo reel: never read or write the player's saves.
    persistence: false,
    onBeforeStep: (dt) => {
      director?.step(dt);
    },
  });
  engine.setHardMode(hardMode);

  // Battle HUD buttons (the game page wires these in ui/battle-events.js).
  document.addEventListener('click', (e) => {
    const btn = e.target.closest?.('[data-action]');
    if (!btn) return;
    switch (btn.getAttribute('data-action')) {
      case 'air-support-select': {
        const type = btn.getAttribute('data-air-type');
        if (type === 'REPAIR') engine.callAirRepair();
        else if (type) engine.startAirSupportTargeting(type);
        break;
      }
      case 'air-strike-variant': {
        const variant = btn.getAttribute('data-variant');
        if (variant) engine.setAirStrikeVariant(variant);
        break;
      }
      case 'air-support-cancel':
        engine.cancelAirSupportTargeting();
        break;
      case 'launch-recon-drone':
        engine.activateReconDroneAction();
        break;
      case 'fire-missile':
        engine.firePlayerHomingMissile();
        break;
      case 'activate-module-slot': {
        const slot = Number(btn.getAttribute('data-slot'));
        if (slot) engine.activateModuleSlot(slot);
        break;
      }
      case 'toggle-pause':
        engine.togglePause();
        break;
      default:
        return;
    }
    engine.emitHudUpdate?.();
  });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'KeyC') {
      const order = ['ISOMETRIC', 'TACTICAL', 'CLOSE'];
      const next = order[(order.indexOf(engine.cameraPreset) + 1) % order.length];
      engine.setCameraPreset(next);
      state.cameraPreset = next;
      engine.emitHudUpdate?.();
    } else if (e.code === 'KeyV') {
      const next = !engine.missileFpvEnabled;
      engine.setMissileFpvEnabled(next);
      state.missileFpvEnabled = next;
      engine.emitHudUpdate?.();
    }
  });

  await engine.waitForSectorModels(showcaseSectorIndex);
  engine.airSupportController?.preloadGlbModels?.();
  engine.reconDroneController?.preloadGlbModel?.();
  await engine.helicopterController.preloadGlbModel();

  const sceneParam = Number.parseInt(params.get('scene') || '', 10);
  const hasSceneParam = Number.isInteger(sceneParam) && sceneParam >= 1;

  director = new ShowcaseDirector(engine, showcaseSectorIndex, {
    initialScene: hasSceneParam ? sceneParam - 1 : 0,
    lockScene: hasSceneParam && params.get('lock') === '1',
    hardMode,
    onFade: (opacity) => {
      if (fadeEl) fadeEl.style.opacity = String(opacity);
    },
  });

  director.start();
}

initShowcase();
