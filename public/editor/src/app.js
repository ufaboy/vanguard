import { t } from '../../src/i18n/index.js';
import { normalizeRepairStations } from '../../src/game/terrains/station-layout.js';
import { BASE_REPAIR } from '../../src/game/constants.js';
import { Workshop } from './workshop.js';
import { cleanText } from './portable.js';
import { emptyWaves, producerWaves, wavesFromMap, ENEMY_TYPES, enemyName } from './waves.js';
import { factorySettings, validFactoryLayout } from '../../src/game/terrains/factory-layout.js';
import { landmarkBlockedCells } from '../../src/game/terrains/landmarks.js';
import { WavesPanel } from './waves-panel.js';
/** Main controller for the BATTLE TANK 3D Map Editor. */
const TEMPLATE_GROUPS = { Campaign: 'Campaign templates', Survival: 'Survival templates', Contracts: 'Contract templates' };
import { identifyShips, validShipId, SHIP_CONFIGS, shipExtent, normalizeShips } from '../../src/game/vehicles/ships.js';
import { TileType } from '../../src/game/terrains/surfaces.js';
import { WORLD_OBJECT_SPECS, worldObjectBlockedCells } from '../../src/game/terrains/world-objects.js';
import { canPlaceOnSurface } from '../../src/game/terrains/layers.js';
import { railCurveCells, railTJunctionCells, railTJunctionLeftCells } from '../../src/game/terrains/terrain-format.js';
import { validateRailroadLayout } from '../../src/game/terrains/rail-rules.js';
import {
  DECORATIONS,
  LANDMARKS,
  OBJECTS,
  OBJECT_BY_TILE,
  SURFACES,
  SURFACE_BY_TILE,
} from './catalog.js';
import { HistoryStack } from './history.js';
import {
  createBlankMap,
  downloadJson,
  fetchMapCatalog,
  parseMapState,
  saveProjectMap,
  stationEntries,
  serializeMapState,
} from './map-io.js';
import { Viewport3D } from './viewport3d.js';

const $ = (id) => document.getElementById(id);

/** Rotated footprint size `{ rows, cols }` of a world object entry (1×1 for unknown kinds). */
const structureExtent = (item) => {
  if (Object.hasOwn(SHIP_CONFIGS, item.kind)) return shipExtent(item);
  const spec = item.kind === 'repairStation' ? { rows: 1, cols: 2 } : WORLD_OBJECT_SPECS[item.kind];
  if (!spec) return { rows: 1, cols: 1 };
  const rotated = ((Math.round((Number(item.rotation) || 0) / 90) % 2) + 2) % 2 === 1;
  return { rows: rotated ? spec.cols : spec.rows, cols: rotated ? spec.rows : spec.cols };
};

const matchStructureFootprint = (item, row, col) => {
  const { rows, cols } = structureExtent(item);
  return row >= item.row && row < item.row + rows && col >= item.col && col < item.col + cols;
};

/** Largest anchor row / col that keeps an entity's whole footprint on a `size`-cell map. */
const entityMaxAnchor = (layer, item, size) => {
  if (!['structure', 'ship', 'repairStation'].includes(layer.kind)) return { maxRow: size - 1, maxCol: size - 1 };
  const { rows, cols } = structureExtent(item);
  return { maxRow: size - rows, maxCol: size - cols };
};

const matchDecalCell = (item, row, col) =>
  (item.row === row && item.col === col) ||
  (Math.abs(item.row - row) <= 0.51 && Math.abs(item.col - col) <= 0.51);

/**
 * Declarative registry of positioned editor entities in strict pick/move priority order:
 * object entities first, then ground decorations.
 */
const ENTITY_LAYERS = [
  {
    kind: 'repairStation',
    category: 'object',
    getList: (s) => s.repairStations,
    rotatable: true,
    matchCell: matchStructureFootprint,
    rebuild: (vp) => vp.rebuildMarkers(),
    label: () => t('Repair Station'),
  },
  {
    kind: 'ship',
    category: 'object',
    getList: (s) => s.ships,
    rotatable: true,
    matchCell: matchStructureFootprint,
    rebuild: (vp) => vp.rebuildShips(),
    label: (item) => OBJECT_BY_TILE.get(`ship:${item.kind}`).name,
  },
  {
    kind: 'landmark',
    category: 'object',
    getList: (s) => s.landmarks3d,
    rotatable: true,
    rebuild: (vp) => vp.rebuildLandmarks(),
    label: (item) => `Landmark: ${item.kind}`,
  },
  {
    kind: 'structure',
    category: 'object',
    getList: (s) => s.structures,
    rotatable: true,
    matchCell: matchStructureFootprint,
    rebuild: (vp) => vp.rebuildLandmarks(),
    label: (item) => item.kind === 'iron_factory' ? t('Iron Factory') : `Object: ${item.kind}`,
  },
  {
    kind: 'turret',
    category: 'object',
    getList: (s) => s.turrets,
    rotatable: true,
    rebuild: (vp) => vp.rebuildTurrets(),
    label: (item) => `Turret: ${item.type}`,
  },
  {
    kind: 'prop',
    category: 'object',
    getList: (s) => s.props,
    rotatable: true,
    rebuild: (vp) => vp.rebuildMarkers(),
    label: (item) => `Prop: ${item.kind}`,
  },
  {
    kind: 'mine',
    category: 'object',
    getList: (s) => s.mines,
    rotatable: false,
    rebuild: (vp) => vp.rebuildMarkers(),
    label: () => 'Land Mine',
  },
  {
    kind: 'mineSign',
    category: 'object',
    getList: (s) => s.mineSigns,
    rotatable: true,
    rebuild: (vp) => vp.rebuildMarkers(),
    label: () => 'Mine Warning Sign',
  },
  {
    kind: 'powerup',
    category: 'object',
    getList: (s) => s.powerups,
    rotatable: false,
    rebuild: (vp) => vp.rebuildMarkers(),
    label: (item) => `Crate: ${item.type}`,
  },
  {
    kind: 'decal',
    category: 'decoration',
    getList: (s) => s.decoration?.landmarks,
    rotatable: true,
    matchCell: matchDecalCell,
    rebuild: (vp) => vp.rebuildDecorations(),
    label: (item) => `Decal: ${item.kind}`,
  },
];

class MapEditorApp {
  constructor() {
    this.history = new HistoryStack(50);
    this.state = parseMapState(createBlankMap());
    this.revision = 0;
    this.currentFileName = 'custom-map.json';
    this.currentMapRelPath = null;
    this.dirty = false;

    this.activeTab = 'surfaces';
    this.activeTool = 'brush'; // brush | move | rotate | eraser | eyedropper | rect | fill
    this.brushSize = 1;
    this.placementRotation = 0;
    this.hoveredCell = null;
    this.selectedSurface = TileType.ROAD;
    this.selectedObject = TileType.BRICK;
    this.selectedLandmark = 'CONCORDE_OBELISK';
    this.selectedDecoration = 'crosswalk';

    this.strokeSnapshot = null;
    this.rectStartCell = null;
    this.strokeChanged = false;
    this.moveDrag = null;
    this.pickedItem = null;

    this.viewport = new Viewport3D($('viewport'), {
      isEyedropperActive: () => this.activeTool === 'eyedropper',
      onHoverCell: (cell) => this._updateCellInspector(cell),
      onPointerDownCell: (cell, e) => this._onPointerDownCell(cell, e),
      onPointerDragCell: (cell) => this._onPointerDragCell(cell),
      onPointerUpCell: (cell) => this._onPointerUpCell(cell),
      onEyedropperCell: (cell) => this._pickFromCell(cell),
    });

    $('meta-title').textContent = t('Map details');
    $('name-label').textContent = t('Map name');
    $('description-label').textContent = t('Description');
    $('inspector').prepend($('meta-title').parentElement);
    this._bindUI();
    if (!document.body.hasAttribute('data-producer')) this.workshop = new Workshop(this);
    this.wavesPanel = new WavesPanel(this);
    this._renderPalette();
    this._loadState(this.state, { resetHistory: true, fileName: 'custom-map.json' });
    this._loadCatalog();
    if (this.workshop) this.workshop.start();
    else this._loadMapFromQuery();
  }

  /** Loads a map JSON served by the editor's static server (catalog entry or `?map=` path). */
  async _loadMapUrl(url, fileName) {
    try {
      const res = await fetch(url, { cache: 'no-store' });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const catalogUrl = url.replace(/^\/public\/maps\//, '/maps/');
      if (this.workshop) return this.workshop.load(json, { catalogUrl });
      const relPath = url.replace(/^\//, '').replace(/^maps\//, 'public/maps/');
      if (!this._loadState(parseMapState(json), { resetHistory: true, fileName, relPath, catalogUrl })) return;
      this._toast(`Loaded ${fileName}`);
    } catch (err) {
      this._toast(`Failed to load map: ${err.message}`);
    }
  }

  /** `?map=/public/maps/drafts/foo.json` opens any map under the repository root on startup. */
  _loadMapFromQuery() {
    const raw = new URLSearchParams(location.search).get('map');
    if (!raw) return;
    const url = raw.startsWith('/') ? raw : `/${raw}`;
    this._loadMapUrl(url, url.split('/').pop() || 'map.json');
  }

  async _loadCatalog() {
    const groups = await fetchMapCatalog();
    const select = $('map-select');
    for (const grp of groups) {
      const og = document.createElement('optgroup');
      // In the Workshop editor catalog maps only open as templates, so say so in the group name.
      og.label = this.workshop ? t(TEMPLATE_GROUPS[grp.group] || grp.group) : grp.group;
      for (const item of grp.items) {
        const opt = document.createElement('option');
        opt.value = item.url;
        opt.textContent = item.label;
        opt.dataset.filename = item.fileName;
        og.appendChild(opt);
      }
      select.appendChild(og);
    }
    this._syncCatalogSelection();
  }

  _syncCatalogSelection() {
    const select = $('map-select');
    const savedId = this.workshop?.selectedId;
    select.value = savedId ? 'id:' + savedId : this.catalogUrl;
    if (select.selectedIndex < 0) select.value = '';
  }

  _snapshot() {
    const { raw: _raw, ...editable } = this.state;
    return structuredClone(editable);
  }

  _applyRestoredState(snapshot) {
    this._clearPickedItem();
    const prevSurf = this.state.surfaceGrid;
    const prevObj = this.state.objectGrid;
    const prevRot = this.state.objectRotations;
    const prevStyle = this.state.tacticalStyles;
    const prevEnvStr = JSON.stringify(this.state.environment);
    const prevTheme = this.state.environment?.theme;
    const prevDecoStr = JSON.stringify(this.state.decoration ?? null);
    const prevRailCurves = this.state.railCurves || [];
    const prevRailTJunctions = this.state.railTJunctions || [];
    const prevRailTJunctionsLeft = this.state.railTJunctionsLeft || [];
    const prevRailBridges = this.state.railBridges || [];
    const prevRailPiecesStr = JSON.stringify({
      railCurves: prevRailCurves,
      railTJunctions: prevRailTJunctions,
      railTJunctionsLeft: prevRailTJunctionsLeft,
    });
    const prevRailBridgesStr = JSON.stringify(prevRailBridges);

    const raw = this.state.raw;
    const restored = structuredClone(snapshot);
    for (const key of Object.keys(this.state)) {
      if (key !== 'raw' && !(key in restored)) delete this.state[key];
    }
    Object.assign(this.state, restored, { raw });

    const size = this.state.size;
    if (!Array.isArray(prevSurf) || prevSurf.length !== size) {
      this.viewport.setState(this.state);
      this._syncInspector();
      return;
    }

    const changedCells = [];
    let touchedBuilding = false;
    let touchedRoadOrRail = false;

    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const sOld = prevSurf[r]?.[c];
        const sNew = this.state.surfaceGrid[r][c];
        const oOld = prevObj?.[r]?.[c];
        const oNew = this.state.objectGrid[r][c];
        const rOld = prevRot?.[r]?.[c] || 0;
        const rNew = this.state.objectRotations?.[r]?.[c] || 0;
        const stOld = prevStyle?.[r]?.[c] ?? -1;
        const stNew = this.state.tacticalStyles?.[r]?.[c] ?? -1;
        if (sOld !== sNew || oOld !== oNew || rOld !== rNew || stOld !== stNew) {
          changedCells.push([r, c]);
          if (
            oOld === TileType.HOUSE_1 || oOld === TileType.HOUSE_2 ||
            oNew === TileType.HOUSE_1 || oNew === TileType.HOUSE_2
          ) {
            touchedBuilding = true;
          }
          if (
            sOld === TileType.ROAD || sNew === TileType.ROAD ||
            sOld === TileType.RAIL || sNew === TileType.RAIL ||
            oOld === TileType.BRIDGE || oNew === TileType.BRIDGE ||
            oOld === TileType.RAIL_BRIDGE || oNew === TileType.RAIL_BRIDGE
          ) {
            touchedRoadOrRail = true;
          }
        }
      }
    }

    for (const [r, c] of changedCells) {
      this.viewport.updateCell(r, c, false);
      this.viewport.refreshRailVehicleNeighbors(r, c);
      if (touchedRoadOrRail) this.viewport.refreshRoadNeighbors(r, c);
    }

    if (prevRailBridgesStr !== JSON.stringify(this.state.railBridges || [])) {
      for (const b of [...prevRailBridges, ...(this.state.railBridges || [])]) {
        if (b?.row != null && b?.col != null) {
          this.viewport.updateCell(b.row, b.col, false);
        }
      }
    }

    const nextRailPiecesStr = JSON.stringify({
      railCurves: this.state.railCurves || [],
      railTJunctions: this.state.railTJunctions || [],
      railTJunctionsLeft: this.state.railTJunctionsLeft || [],
    });
    if (prevRailPiecesStr !== nextRailPiecesStr) {
      for (const rc of prevRailCurves) this.viewport.refreshRailRegion(rc.row, rc.col);
      for (const rc of this.state.railCurves || []) this.viewport.refreshRailRegion(rc.row, rc.col);
      for (const rt of prevRailTJunctions) this.viewport.refreshRailRegion(rt.row, rt.col);
      for (const rt of this.state.railTJunctions || []) this.viewport.refreshRailRegion(rt.row, rt.col);
      for (const rt of prevRailTJunctionsLeft) this.viewport.refreshRailRegion(rt.row, rt.col);
      for (const rt of this.state.railTJunctionsLeft || []) this.viewport.refreshRailRegion(rt.row, rt.col);
    }

    if (touchedBuilding || prevTheme !== this.state.environment?.theme) {
      this.viewport.syncBuildings();
    }

    this.viewport.rebuildOverlays();

    const envChanged = prevEnvStr !== JSON.stringify(this.state.environment);
    if (envChanged) {
      this.viewport.applyEnvironment(false);
    }
    if (envChanged || prevDecoStr !== JSON.stringify(this.state.decoration ?? null)) {
      this.viewport.rebuildDecorations();
    }

    this._syncInspector();
  }

  _restoreSnapshot(snapshot) {
    this._applyRestoredState(snapshot);
    this._setDirty(true);
    this._updateUndoRedoButtons();
  }

  _commitSnapshot(prevSnapshot) {
    if (!prevSnapshot) return;
    if (this.state.repairStations.length) {
      try {
        normalizeRepairStations(stationEntries(this.state), {
          ...this.state, baseFootprint: this.state.raw?.baseFootprint,
        });
      } catch {
        this._applyRestoredState(prevSnapshot);
        this._toast(t('Leave two clear cells for each repair station.'));
        return false;
      }
    }
    if (!validFactoryLayout({
      ...this.state,
      baseFootprint: this.state.raw?.baseFootprint,
      landmarkCells: (this.state.landmarks3d || []).flatMap(landmarkBlockedCells),
      turrets: this.state.turrets || [],
    })) {
      this._clearPickedItem();
      this._applyRestoredState(prevSnapshot);
      this._toast(t('Leave clear ground for the factory and one free cell outside its gate.'));
      return false;
    }
    if (this.state.ships?.length) {
      try {
        normalizeShips(this.state.ships, this.state.surfaceGrid, this.state.raw.mapId, this.state.objectGrid);
      } catch {
        this._clearPickedItem();
        this._applyRestoredState(prevSnapshot);
        this._toast(t('Ships need clear deep water across their entire footprint.'));
        return false;
      }
    }
    this.history.push(prevSnapshot);
    this._setDirty(true);
    this._updateUndoRedoButtons();
  }

  _loadState(newState, { resetHistory = false, fileName = 'map.json', relPath = null, id, catalogUrl = '' } = {}) {
    if (this.dirty && !confirm(t('Discard unsaved changes?'))) return false;
    this.revision++;
    newState.waves = this.workshop
      ? wavesFromMap(newState.raw) ?? emptyWaves()
      : producerWaves(newState.raw);
    this.state = newState;
    this.currentFileName = fileName;
    this.currentMapRelPath = relPath;
    this.catalogUrl = catalogUrl;
    if (this.workshop) this.workshop.reset(id);
    else $('btn-save').title = relPath || fileName;
    this._syncCatalogSelection();
    if (resetHistory) this.history.clear();
    this.viewport.setState(this.state);
    this._syncInspector();
    this._setDirty(false);
    this._updateUndoRedoButtons();
    return true;
  }

  _setDirty(val) {
    this.dirty = val;
    if (val) {
      this.revision++;
      this.workshop?.changed();
    }
    $('dirty-indicator').classList.toggle('hidden', !val);
  }

  _updateUndoRedoButtons() {
    $('btn-undo').disabled = !this.history.canUndo();
    $('btn-redo').disabled = !this.history.canRedo();
  }

  _toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.remove('hidden');
    clearTimeout(this._toastTimer);
    this._toastTimer = setTimeout(() => el.classList.add('hidden'), 2400);
  }

  _clearObjectCell(r, c, updateNeighbors = false) {
    const size = this.state.size;
    const obj = this.state.objectGrid[r]?.[c];
    if (obj == null) return false;
    if (obj === TileType.CONTAINER || obj === TileType.LOCOMOTIVE) {
      const instance = this.viewport.getFixedObjectAt(r, c, obj);
      const orientation = instance?.orientation || 'ns';
      const cells = instance
        ? (orientation === 'ew'
          ? [{ row: instance.row, col: instance.col }, { row: instance.row, col: instance.col + 1 }]
          : [{ row: instance.row, col: instance.col }, { row: instance.row + 1, col: instance.col }])
        : [{ row: r, col: c }];
      if (instance) {
        this.state.fixedObjects = (this.state.fixedObjects || []).filter((item) => item !== instance);
      }
      for (const cell of cells) {
        if (cell.row < 0 || cell.row >= size || cell.col < 0 || cell.col >= size) continue;
        this.state.objectGrid[cell.row][cell.col] =
          obj === TileType.LOCOMOTIVE && this.viewport.isRailBridgeCell(cell.row, cell.col)
            ? TileType.RAIL_BRIDGE
            : null;
        if (this.state.objectRotations?.[cell.row]) this.state.objectRotations[cell.row][cell.col] = 0;
        if (this.state.tacticalStyles?.[cell.row]) this.state.tacticalStyles[cell.row][cell.col] = -1;
        this.viewport.updateCell(cell.row, cell.col, false);
      }
      if (updateNeighbors) this.viewport.rebuildTurrets();
      return true;
    }
    if (obj === TileType.RAIL_BRIDGE) {
      this.state.railBridges = (this.state.railBridges || []).filter((b) => b.row !== r || b.col !== c);
      this.viewport.rebuildRailBridges();
      this.state.objectGrid[r][c] = null;
    } else {
      this.state.objectGrid[r][c] = this.viewport.isRailBridgeCell(r, c) ? TileType.RAIL_BRIDGE : null;
    }
    if (this.state.objectRotations?.[r]) this.state.objectRotations[r][c] = 0;
    if (this.state.tacticalStyles?.[r]) this.state.tacticalStyles[r][c] = -1;
    this.viewport.updateCell(r, c, updateNeighbors);
    if (!updateNeighbors) this.viewport.refreshRoadNeighbors(r, c);
    return true;
  }

  _applyCell(r, c, mode, updateNeighbors = true) {
    const size = this.state.size;
    if (r < 0 || r >= size || c < 0 || c >= size) return false;

    if (mode === 'eraser') {
      if (this.activeTab === 'decorations') {
        return this._clearDecorationsAt(r, c);
      }
      const hit = this._findEntityAt(r, c, { category: 'object' });
      if (hit) {
        hit.list.splice(hit.idx, 1);
        hit.layer.rebuild(this.viewport);
        this._erasedProp = true;
        return true;
      }
      const hadObj = this.state.objectGrid[r][c] !== null;
      const hadSurf = this.state.surfaceGrid[r][c] !== TileType.EMPTY;
      if (hadObj) {
        return this._clearObjectCell(r, c, updateNeighbors);
      } else if (hadSurf) {
        const removed = this._removeRailPieceAtCell(r, c);
        if (removed) return true;
        this.state.surfaceGrid[r][c] = TileType.EMPTY;
      } else {
        return false;
      }
      this.viewport.updateCell(r, c, updateNeighbors);
      if (!updateNeighbors) this.viewport.refreshRoadNeighbors(r, c);
      return true;
    }

    if (this.activeTab === 'surfaces') {
      if (this.state.surfaceGrid[r][c] === this.selectedSurface) return false;
      this.state.surfaceGrid[r][c] = this.selectedSurface;
      this.viewport.updateCell(r, c, updateNeighbors);
      if (!updateNeighbors) this.viewport.refreshRoadNeighbors(r, c);
      return true;
    }

    if (this.activeTab === 'objects') {
      if (this.selectedObject === TileType.RAIL_BRIDGE) {
        this.state.railBridges ||= [];
        if (this.state.railBridges.some((b) => b.row === r && b.col === c)) return false;
        const current = this.state.objectGrid[r][c];
        if (current != null && current !== TileType.RAIL_CAR && current !== TileType.LOCOMOTIVE) return false;
        this.state.railBridges.push({ row: r, col: c });
        if (current == null) this.state.objectGrid[r][c] = TileType.RAIL_BRIDGE;
        this.viewport.updateCell(r, c, updateNeighbors);
        this.viewport.rebuildRailBridges();
        return true;
      }
      const prevObj = this.state.objectGrid[r][c];
      const curRot = this.state.objectRotations?.[r]?.[c] || 0;
      if (this.selectedObject === null) {
        const props = this.state.props || [];
        let removedProp = false;
        for (let i = props.length - 1; i >= 0; i--) {
          if (props[i].row === r && props[i].col === c) {
            props.splice(i, 1);
            removedProp = true;
          }
        }
        const stationIndex = this.state.repairStations.findIndex(item => matchStructureFootprint(item, r, c));
        if (stationIndex >= 0) {
          this.state.repairStations.splice(stationIndex, 1);
          removedProp = true;
        }
        for (const list of [this.state.mines, this.state.mineSigns]) {
          for (let i = (list || []).length - 1; i >= 0; i--) {
            if (list[i].row === r && list[i].col === c) {
              list.splice(i, 1);
              removedProp = true;
            }
          }
        }
        const ship = this.state.ships.findIndex(item => matchStructureFootprint(item, r, c));
        if (ship >= 0) {
          this.state.ships.splice(ship, 1);
          this.viewport.rebuildShips();
          removedProp = true;
        }
        let removedTurret = false;
        const turrets = this.state.turrets || [];
        for (let i = turrets.length - 1; i >= 0; i--) {
          if (turrets[i].row === r && turrets[i].col === c) {
            turrets.splice(i, 1);
            removedTurret = true;
          }
        }
        if (removedTurret) this.viewport.rebuildTurrets();
        let removedStructure = false;
        for (let sIdx = this._structureIndexAt(r, c); sIdx >= 0; sIdx = this._structureIndexAt(r, c)) {
          this.state.structures.splice(sIdx, 1);
          removedStructure = true;
        }
        if (removedStructure) this.viewport.rebuildLandmarks();
        if (removedProp) this._erasedProp = true;
        const removedObj = prevObj != null ? this._clearObjectCell(r, c, updateNeighbors) : false;
        return removedProp || removedTurret || removedStructure || removedObj;
      }
      if (prevObj === this.selectedObject && curRot === this.placementRotation) {
        return false;
      }
      if (prevObj != null && prevObj !== this.selectedObject) {
        if (prevObj === TileType.CONTAINER || prevObj === TileType.LOCOMOTIVE || prevObj === TileType.RAIL_BRIDGE) {
          this._clearObjectCell(r, c, false);
        }
      }
      this.state.objectGrid[r][c] = this.selectedObject;
      if (this.state.objectRotations?.[r]) {
        this.state.objectRotations[r][c] = this.placementRotation;
      }
      if (this.state.turrets?.length) {
        const prevLen = this.state.turrets.length;
        this.state.turrets = this.state.turrets.filter((t) => !(t.row === r && t.col === c));
        if (this.state.turrets.length !== prevLen) {
          this.viewport.rebuildTurrets();
        }
      }
      this.viewport.updateCell(r, c, updateNeighbors);
      if (!updateNeighbors) this.viewport.refreshRoadNeighbors(r, c);
      return true;
    }

    if (this.activeTab === 'decorations') {
      if (this.selectedDecoration === null) {
        return this._clearDecorationsAt(r, c);
      }
      const surf = this.state.surfaceGrid[r][c];
      if (
        this.selectedDecoration === 'gravel_road' &&
        ![
          TileType.GROUND,
          TileType.SAND,
          TileType.ASH,
          TileType.GRASS,
          TileType.PAVERS,
          TileType.SWAMP,
          TileType.MUD,
        ].includes(surf)
      ) {
        return false;
      }
      if (this.selectedDecoration === 'crosswalk' && surf !== TileType.ROAD) {
        return false;
      }
      if (this.selectedDecoration === 'shallow_water' && (surf === TileType.DEEP_WATER || surf === TileType.ICE)) {
        return false;
      }
      if (!this.state.decoration) {
        this.state.decoration = {
          version: 1,
          seed: 1,
          theme: this.state.environment.theme || 'urban',
          landmarks: [],
        };
      }
      if (!Array.isArray(this.state.decoration.landmarks)) {
        this.state.decoration.landmarks = [];
      }
      const list = this.state.decoration.landmarks;
      const isCentered2x2 = this.selectedDecoration === 'helipad' || this.selectedDecoration === 'roundabout';
      const placeR = isCentered2x2 ? Math.min(r, size - 2) + 0.5 : r;
      const placeC = isCentered2x2 ? Math.min(c, size - 2) + 0.5 : c;
      const decoSize = isCentered2x2 ? 2 : 1;
      const existing = list.find(
        (d) => Math.abs(d.row - placeR) < 0.01 && Math.abs(d.col - placeC) < 0.01
      );
      if (existing) {
        if (
          existing.kind === this.selectedDecoration &&
          existing.size === decoSize &&
          (existing.rotation || 0) === this.placementRotation
        ) {
          return false;
        }
        existing.kind = this.selectedDecoration;
        existing.size = decoSize;
        if (this.placementRotation) existing.rotation = this.placementRotation;
        else delete existing.rotation;
        if (this.selectedDecoration === 'label' && !existing.text) existing.text = 'SECTOR';
        return true;
      }
      if (list.length >= 256) {
        this._toast('Max 256 decoration landmarks per map');
        return false;
      }
      const id = `deco-${this.selectedDecoration.replace(/_/g, '-')}-${Math.floor(placeR)}-${Math.floor(placeC)}`;
      const entry = {
        id,
        kind: this.selectedDecoration,
        row: placeR,
        col: placeC,
        size: decoSize,
        ...(this.placementRotation ? { rotation: this.placementRotation } : {}),
      };
      if (this.selectedDecoration === 'label') entry.text = 'SECTOR';
      list.push(entry);
      return true;
    }

    return false;
  }

  _applyBrushAt(centerCell, mode) {
    if (mode === 'brush' && this.activeTab === 'objects' && this.selectedObject === 'repairStation') {
      const {row, col} = centerCell;
      const stations = this.state.repairStations;
      const exists = stations.some(item => matchStructureFootprint(item, row, col));
      if (!exists) {
        stations.push({ kind: 'repairStation', row, col, rotation: this.placementRotation, destructible: false });
        this.viewport.rebuildMarkers();
      }
      this._selectElementAt(centerCell);
      return !exists;
    }
    if (mode === 'brush' && this.activeTab === 'objects' && this.selectedObject?.startsWith?.('ship:')) {
      const kind = this.selectedObject.slice(5);
      const { row, col } = centerCell;
      const list = this.state.ships;
      const index = list.findIndex(item => item.row === row && item.col === col && item.kind === kind);
      if (index >= 0) list.splice(index, 1);
      else list.push(identifyShips([...list, { kind, row, col, rotation: this.placementRotation }]).at(-1));
      this.viewport.rebuildShips();
      return true;
    }
    if (mode === 'brush' && this.activeTab === 'objects' && this.selectedObject === 'baseCell') {
      this.state.baseCell = {
        row: centerCell.row,
        col: Math.min(centerCell.col, this.state.size - 2),
      };
      this.viewport.rebuildMarkers();
      return true;
    }
    if (
      mode === 'brush' &&
      this.activeTab === 'objects' &&
      typeof this.selectedObject === 'string' &&
      this.selectedObject.startsWith('structure:')
    ) {
      const kind = this.selectedObject.slice('structure:'.length);
      this.state.structures ||= [];
      if (kind === 'iron_factory' && this.state.structures.some(item =>
        item.kind === kind && matchStructureFootprint(item, centerCell.row, centerCell.col))) {
        this._selectElementAt(centerCell);
        return false;
      }
      const existingIdx = this.state.structures.findIndex(
        (s) => s.row === centerCell.row && s.col === centerCell.col
      );
      if (existingIdx >= 0) {
        this.state.structures.splice(existingIdx, 1);
      } else {
        const entry = {
          kind,
          row: centerCell.row,
          col: centerCell.col,
          ...(kind === 'iron_factory' ? factorySettings() : {}),
          ...(this.placementRotation ? { rotation: this.placementRotation } : {}),
        };
        const problem = this._structurePlacementProblem(entry);
        if (problem) {
          this._toast(kind === 'iron_factory' ? t('Leave clear ground for the factory and one free cell outside its gate.')
            : `Cannot place ${WORLD_OBJECT_SPECS[kind]?.label || kind}: ${problem}`);
          return false;
        }
        this.state.structures.push(entry);
        if (kind === 'iron_factory') this._selectElementAt(centerCell);
      }
      this.viewport.rebuildLandmarks();
      return true;
    }
    if (
      mode === 'brush' &&
      this.activeTab === 'objects' &&
      typeof this.selectedObject === 'string' &&
      this.selectedObject.startsWith('turret:')
    ) {
      const type = this.selectedObject.slice('turret:'.length);
      this.state.turrets ||= [];
      const existingIdx = this.state.turrets.findIndex(
        (t) => t.row === centerCell.row && t.col === centerCell.col
      );
      if (existingIdx >= 0) {
        if (this.state.turrets[existingIdx].type === type) {
          this.state.turrets.splice(existingIdx, 1);
        } else {
          this.state.turrets[existingIdx] = {
            type,
            row: centerCell.row,
            col: centerCell.col,
            ...(this.placementRotation ? { rotation: this.placementRotation } : {}),
          };
        }
      } else {
        if (this.state.objectGrid?.[centerCell.row]?.[centerCell.col] != null) {
          this._clearObjectCell(centerCell.row, centerCell.col, true);
        }
        this.state.turrets.push({
          type,
          row: centerCell.row,
          col: centerCell.col,
          ...(this.placementRotation ? { rotation: this.placementRotation } : {}),
        });
      }
      this.viewport.rebuildTurrets();
      return true;
    }
    if (
      mode === 'brush' &&
      this.activeTab === 'objects' &&
      typeof this.selectedObject === 'string' &&
      this.selectedObject.startsWith('prop:')
    ) {
      const kind = this.selectedObject.slice('prop:'.length);
      this.state.props ||= [];
      const existingIdx = this.state.props.findIndex(
        (p) => p.row === centerCell.row && p.col === centerCell.col
      );
      if (existingIdx >= 0) {
        this.state.props.splice(existingIdx, 1);
      } else {
        this.state.props.push({
          kind,
          row: centerCell.row,
          col: centerCell.col,
          ...(this.placementRotation ? { rotation: this.placementRotation } : {}),
        });
      }
      this.viewport.rebuildMarkers();
      return true;
    }
    if (
      mode === 'brush' &&
      this.activeTab === 'objects' &&
      (this.selectedObject === 'mine' || this.selectedObject === 'mine_sign')
    ) {
      const key = this.selectedObject === 'mine' ? 'mines' : 'mineSigns';
      const list = (this.state[key] ||= []);
      const { row, col } = centerCell;
      const existingIdx = list.findIndex((m) => m.row === row && m.col === col);
      if (existingIdx >= 0) {
        list.splice(existingIdx, 1);
      } else {
        list.push({
          row,
          col,
          ...(key === 'mineSigns' && this.placementRotation ? { rotation: this.placementRotation } : {}),
        });
      }
      this.viewport.rebuildMarkers();
      return true;
    }
    if (
      mode === 'brush' &&
      this.activeTab === 'decorations' &&
      (this.selectedDecoration === 'helipad' || this.selectedDecoration === 'roundabout')
    ) {
      if (this._applyCell(centerCell.row, centerCell.col, mode, false)) {
        this.viewport.rebuildDecorations();
        this._syncLists();
        return true;
      }
      return false;
    }
    if (
      mode === 'brush' &&
      this.activeTab === 'objects' &&
      (this.selectedObject === TileType.CONTAINER || this.selectedObject === TileType.LOCOMOTIVE)
    ) {
      const type = this.selectedObject;
      const horizontal = this.placementRotation % 180 !== 0;
      const cells = horizontal
        ? [{ row: centerCell.row, col: centerCell.col }, { row: centerCell.row, col: centerCell.col + 1 }]
        : [{ row: centerCell.row, col: centerCell.col }, { row: centerCell.row + 1, col: centerCell.col }];
      if (cells.some(({ row, col }) =>
        row < 0 || row >= this.state.size || col < 0 || col >= this.state.size ||
        (this.state.objectGrid[row][col] != null &&
          !(type === TileType.LOCOMOTIVE && this.state.objectGrid[row][col] === TileType.RAIL_BRIDGE))
      )) return false;

      for (const { row, col } of cells) {
        this.state.objectGrid[row][col] = type;
        this.state.objectRotations[row][col] = this.placementRotation;
      }
      this.state.fixedObjects ||= [];
      this.state.fixedObjects.push({
        kind: type === TileType.CONTAINER ? 'container' : 'locomotive',
        row: centerCell.row,
        col: centerCell.col,
        orientation: horizontal ? 'ew' : 'ns',
        ...(type === TileType.CONTAINER && this.state.tacticalStyles?.[centerCell.row]?.[centerCell.col] >= 0
          ? { colorIndex: this.state.tacticalStyles[centerCell.row][centerCell.col] }
          : {}),
      });
      for (const { row, col } of cells) this.viewport.updateCell(row, col, false);
      this.viewport.refreshRailVehicleNeighbors(cells[0].row, cells[0].col);
      return true;
    }

    this._erasedProp = false;
    let changed = false;
    for (let dr = 0; dr < this.brushSize; dr++) {
      for (let dc = 0; dc < this.brushSize; dc++) {
        if (this._applyCell(centerCell.row + dr, centerCell.col + dc, mode, false)) {
          changed = true;
        }
      }
    }
    if (changed) {
      if (this._erasedProp) {
        this.viewport.rebuildMarkers();
      }
      if (this.activeTab === 'decorations') {
        this.viewport.rebuildDecorations();
        this._syncLists();
      } else if (this.activeTab === 'landmarks') {
        this.viewport.rebuildLandmarks();
        this._syncLists();
      } else {
        if (
          mode === 'eraser' ||
          (this.activeTab === 'objects' &&
            (this.selectedObject === TileType.HOUSE_1 || this.selectedObject === TileType.HOUSE_2))
        ) {
          this.viewport.syncBuildings();
        }
        if (
          mode === 'eraser' ||
          (this.activeTab === 'objects' && this.selectedObject === TileType.BRIDGE) ||
          (this.activeTab === 'surfaces' && this.selectedSurface === TileType.DEEP_WATER)
        ) {
          this.viewport.rebuildBridges();
        }
        this.viewport.rebuildTurrets();
      }
    }
    return changed;
  }

  _floodFill(startCell) {
    const size = this.state.size;
    const isSurf = this.activeTab === 'surfaces';
    const grid = isSurf ? this.state.surfaceGrid : this.state.objectGrid;
    const targetVal = grid[startCell.row][startCell.col];
    const replaceVal =
      this.activeTool === 'eraser'
        ? isSurf
          ? TileType.EMPTY
          : null
        : isSurf
        ? this.selectedSurface
        : this.selectedObject;

    if (targetVal === replaceVal) return;
    if (!isSurf && (replaceVal === TileType.CONTAINER || replaceVal === TileType.LOCOMOTIVE)) {
      this._toast('Use Brush to place 2-cell objects');
      return;
    }
    if (!isSurf && this._isMarkerObject(replaceVal)) {
      this._toast('Use Brush to place markers, mines and props');
      return;
    }

    const prev = this._snapshot();
    const queue = [[startCell.row, startCell.col]];
    const visited = new Set([`${startCell.row},${startCell.col}`]);

    while (queue.length > 0) {
      const [r, c] = queue.shift();
      if (!isSurf) {
        const curObj = grid[r][c];
        if (curObj === TileType.CONTAINER || curObj === TileType.LOCOMOTIVE || curObj === TileType.RAIL_BRIDGE) {
          this._clearObjectCell(r, c, false);
        }
      }
      grid[r][c] = replaceVal;
      this.viewport.updateCell(r, c, false);

      for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
        const nr = r + dr;
        const nc = c + dc;
        if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue;
        const key = `${nr},${nc}`;
        if (visited.has(key)) continue;
        if (grid[nr][nc] === targetVal) {
          visited.add(key);
          queue.push([nr, nc]);
        }
      }
    }

    if (isSurf || targetVal === TileType.BRIDGE || replaceVal === TileType.BRIDGE) {
      const roadNeighbors = new Set();
      for (const cellKey of visited) {
        const [r, c] = cellKey.split(',').map(Number);
        for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
          const nr = r + dr;
          const nc = c + dc;
          if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue;
          const nKey = `${nr},${nc}`;
          if (!visited.has(nKey) && this.state.surfaceGrid[nr][nc] === TileType.ROAD) {
            roadNeighbors.add(nKey);
          }
        }
      }
      for (const nKey of roadNeighbors) {
        const [nr, nc] = nKey.split(',').map(Number);
        this.viewport.updateCell(nr, nc, false);
      }
    }
    this.viewport.syncBuildings();
    this.viewport.rebuildBridges();

    this._commitSnapshot(prev);
    this._toast(`Flood filled ${visited.size} cells`);
  }

  _isRailPieceKind(kind) {
    return kind === 'railCurve' || kind === 'railTJunction' || kind === 'railTJunctionLeft';
  }

  _railPieceSpec(kind) {
    if (kind === 'railTJunctionLeft') {
      return { key: 'railTJunctionsLeft', cellsFn: railTJunctionLeftCells, label: 'Rail T-Junction Left' };
    }
    if (kind === 'railTJunction') {
      return { key: 'railTJunctions', cellsFn: railTJunctionCells, label: 'Rail T-Junction Right' };
    }
    return { key: 'railCurves', cellsFn: railCurveCells, label: 'Rail Curve' };
  }

  _findRailPieceAt(row, col) {
    for (const kind of ['railTJunctionLeft', 'railTJunction', 'railCurve']) {
      const { key, cellsFn } = this._railPieceSpec(kind);
      const item = (this.state[key] || []).find((p) =>
        cellsFn(p.row, p.col, p.rotation || 0).some((c) => c.row === row && c.col === col)
      );
      if (item) return { kind, item };
    }
    return null;
  }

  _syncRailPieceSurface(kind, piece, add) {
    const size = this.state.size;
    const { cellsFn } = this._railPieceSpec(kind);
    const stillCovered = new Set();
    if (!add) {
      for (const otherKind of ['railCurve', 'railTJunction', 'railTJunctionLeft']) {
        const spec = this._railPieceSpec(otherKind);
        for (const other of this.state[spec.key] || []) {
          if (other === piece) continue;
          for (const p of spec.cellsFn(other.row, other.col, other.rotation || 0)) {
            stillCovered.add(`${p.row},${p.col}`);
          }
        }
      }
    }
    for (const p of cellsFn(piece.row, piece.col, piece.rotation || 0)) {
      if (p.row < 0 || p.row >= size || p.col < 0 || p.col >= size) continue;
      if (add) {
        this.state.surfaceGrid[p.row][p.col] = TileType.RAIL;
      } else if (!stillCovered.has(`${p.row},${p.col}`)) {
        this.state.surfaceGrid[p.row][p.col] = TileType.EMPTY;
      }
    }
  }

  _removeRailPieceAtCell(row, col) {
    const found = this._findRailPieceAt(row, col);
    if (!found) return false;
    const { key } = this._railPieceSpec(found.kind);
    const idx = (this.state[key] || []).indexOf(found.item);
    if (idx >= 0) this.state[key].splice(idx, 1);
    this._syncRailPieceSurface(found.kind, found.item, false);
    this.viewport.rebuildRailCurves();
    this.viewport.refreshRailRegion(found.item.row, found.item.col);
    return true;
  }

  _toggleRailPieceAt(kind, cell) {
    const prev = this._snapshot();
    const { key, cellsFn } = this._railPieceSpec(kind);
    this.state[key] ||= [];
    const existingIdx = this.state[key].findIndex((p) =>
      cellsFn(p.row, p.col, p.rotation || 0).some((c) => c.row === cell.row && c.col === cell.col)
    );
    if (existingIdx >= 0) {
      const [removed] = this.state[key].splice(existingIdx, 1);
      this._syncRailPieceSurface(kind, removed, false);
      this.viewport.rebuildRailCurves();
      this.viewport.refreshRailRegion(removed.row, removed.col);
    } else {
      const r = Math.min(cell.row, this.state.size - 3);
      const c = Math.min(cell.col, this.state.size - 3);
      const piece = { row: r, col: c, ...(this.placementRotation ? { rotation: this.placementRotation } : {}) };
      this.state[key].push(piece);
      this._syncRailPieceSurface(kind, piece, true);
      this.viewport.rebuildRailCurves();
      this.viewport.refreshRailRegion(r, c);
    }
    this._commitSnapshot(prev);
  }

  _placeLandmark(cell) {
    const prev = this._snapshot();
    if (this.activeTab === 'landmarks') {
      const existingIdx = this.state.landmarks3d.findIndex(
        (l) => l.row === cell.row && l.col === cell.col
      );
      if (existingIdx >= 0) {
        this.state.landmarks3d.splice(existingIdx, 1);
      } else {
        this.state.landmarks3d.push({
          kind: this.selectedLandmark,
          row: cell.row,
          col: cell.col,
          ...(this.placementRotation ? { rotation: this.placementRotation } : {}),
        });
      }
      this.viewport.rebuildLandmarks();
      this._syncLists();
      this._commitSnapshot(prev);
    }
  }

  _pickFromCell(cell) {
    const tur = (this.state.turrets || []).find((t) => t.row === cell.row && t.col === cell.col);
    if (tur) {
      this.selectedObject = `turret:${tur.type}`;
      this.placementRotation = tur.rotation || 0;
      this._setTab('objects');
      this._syncBrushFootprint();
      this._setTool('brush');
      this._toast(`Picked turret: ${tur.type}`);
      return;
    }
    const obj = this.state.objectGrid[cell.row][cell.col];
    const surf = this.state.surfaceGrid[cell.row][cell.col];
    if (obj !== null) {
      this.selectedObject = obj;
      this._setTab('objects');
      this._syncBrushFootprint();
      this._setTool('brush');
      this._toast(`Picked object: ${OBJECT_BY_TILE.get(obj)?.name || obj}`);
    } else {
      this.selectedSurface = surf;
      this._setTab('surfaces');
      this._setTool('brush');
      this._toast(`Picked surface: ${SURFACE_BY_TILE.get(surf)?.name || surf}`);
    }
  }

  /** Why a new world object entry cannot go where it is, or `null` when its footprint is free. */
  _structurePlacementProblem(entry) {
    const size = this.state.size;
    const base = this.state.baseCell;
    for (const { row, col } of worldObjectBlockedCells(entry)) {
      if (row < 0 || row >= size || col < 0 || col >= size) return 'footprint leaves the map';
      if (this.state.objectGrid[row]?.[col] != null) return 'footprint covers an object';
      if (base && row === base.row && (col === base.col || col === base.col + 1)) return 'footprint covers the HQ';
      if (this._structureIndexAt(row, col) >= 0) return 'footprint overlaps another object';
    }
    return null;
  }

  /** Index in `this.state.structures` whose footprint covers `(row, col)`, or `-1`. */
  _structureIndexAt(row, col) {
    const list = this.state.structures || [];
    return list.findIndex((s) => {
      const spec = WORLD_OBJECT_SPECS[s.kind];
      if (!spec) return s.row === row && s.col === col;
      const rotated = ((Math.round((Number(s.rotation) || 0) / 90) % 2) + 2) % 2 === 1;
      const effCols = rotated ? spec.rows : spec.cols;
      const effRows = rotated ? spec.cols : spec.rows;
      return row >= s.row && row < s.row + effRows && col >= s.col && col < s.col + effCols;
    });
  }

  /** Palette entries stored as point markers instead of object-grid tiles. */
  _isMarkerObject(tile) {
    return (
      tile === 'repairStation' ||
      tile === 'baseCell' ||
      tile === 'mine' ||
      tile === 'mine_sign' ||
      (typeof tile === 'string' && tile.startsWith('prop:')) ||
      (typeof tile === 'string' && tile.startsWith('turret:')) ||
      (typeof tile === 'string' && (tile.startsWith('structure:') || tile.startsWith('ship:')))
    );
  }

  /** Finds the highest-priority entity at `(row, col)` across `ENTITY_LAYERS`. */
  _findEntityAt(row, col, { category = null } = {}) {
    for (const layer of ENTITY_LAYERS) {
      if (category && layer.category !== category) continue;
      const list = layer.getList(this.state);
      if (!Array.isArray(list) || list.length === 0) continue;
      const match = layer.matchCell || ((item, r, c) => item.row === r && item.col === c);
      const idx = list.findIndex((item) => match(item, row, col));
      if (idx >= 0) {
        const item = list[idx];
        return { layer, list, idx, item, rowOffset: row - item.row, colOffset: col - item.col };
      }
    }
    return null;
  }

  _startMoveAt(cell) {
    if (this.brushSize > 1) {
      this._startRegionMoveAt(cell);
      return;
    }
    const { row, col } = cell;

    // Priority 1: Object entities (landmarks, structures, props, mines, crates)
    const objEntity = this._findEntityAt(row, col, { category: 'object' });
    if (objEntity) {
      const { layer, item, rowOffset, colOffset } = objEntity;
      this.moveDrag = {
        kind: 'entity',
        layer,
        item,
        fromRow: item.row,
        fromCol: item.col,
        rowOffset,
        colOffset,
        originRotation: item.rotation || 0,
        snapshot: this._snapshot(),
      };
      this._toast(`Moving ${layer.label(item)}`);
      return;
    }

    // 2.5 Rail Curve / T-Junction (3x3)
    const railPiece = this._findRailPieceAt(row, col);
    if (railPiece) {
      const { kind, item } = railPiece;
      const { label } = this._railPieceSpec(kind);
      this.moveDrag = {
        kind,
        item,
        fromRow: item.row,
        fromCol: item.col,
        rowOffset: row - item.row,
        colOffset: col - item.col,
        originRotation: item.rotation || 0,
        snapshot: this._snapshot(),
      };
      this._syncRailPieceSurface(kind, item, false);
      this._toast(`Moving ${label} (3×3)`);
      return;
    }

    // 3. Powerup crate
    const pw = this.state.powerups.find((p) => p.row === row && p.col === col);
    if (pw) {
      this.moveDrag = { kind: 'powerup', item: pw, fromRow: row, fromCol: col, snapshot: this._snapshot() };
      this._toast(`Moving crate ${pw.type}`);
      return;
    }

    // 3. Player spawn
    if (this.state.playerSpawnCell.row === row && this.state.playerSpawnCell.col === col) {
      this.moveDrag = { kind: 'playerSpawn', fromRow: row, fromCol: col, snapshot: this._snapshot() };
      this._toast('Moving Player Spawn');
      return;
    }

    // 4. Allied HQ (2x1 footprint: anchor or col+1)
    if (
      this.state.baseCell.row === row &&
      (this.state.baseCell.col === col || this.state.baseCell.col + 1 === col)
    ) {
      this.moveDrag = { kind: 'baseCell', fromRow: this.state.baseCell.row, fromCol: this.state.baseCell.col, snapshot: this._snapshot() };
      this._toast('Moving Allied HQ');
      return;
    }

    // 5. Grid object (moves only the object, without decorations or surface)
    const obj = this.state.objectGrid[row][col];
    if (obj !== null) {
      const isFixed = obj === TileType.CONTAINER || obj === TileType.LOCOMOTIVE;
      const fixedItem = isFixed ? this.viewport.getFixedObjectAt(row, col, obj) : null;
      const anchorRow = fixedItem ? fixedItem.row : row;
      const anchorCol = fixedItem ? fixedItem.col : col;
      const rot = this.state.objectRotations?.[anchorRow]?.[anchorCol] || 0;
      const style = this.state.tacticalStyles?.[anchorRow]?.[anchorCol] ?? -1;
      this.moveDrag = {
        kind: 'object',
        value: obj,
        fixedItem,
        fixedOrientation: fixedItem?.orientation || (rot % 180 ? 'ew' : 'ns'),
        rotation: rot,
        originRotation: rot,
        style,
        fromRow: anchorRow,
        fromCol: anchorCol,
        snapshot: this._snapshot(),
      };
      this._toast(`Moving ${OBJECT_BY_TILE.get(obj)?.name || 'object'}`);
      return;
    }

    // Priority 2: Decorations (decals)
    const decoEntity = this._findEntityAt(row, col, { category: 'decoration' });
    if (decoEntity) {
      const { layer, item, rowOffset, colOffset } = decoEntity;
      this.moveDrag = {
        kind: 'entity',
        layer,
        item,
        fromRow: item.row,
        fromCol: item.col,
        rowOffset,
        colOffset,
        originRotation: item.rotation || 0,
        snapshot: this._snapshot(),
      };
      this._toast(`Moving ${layer.label(item)}`);
      return;
    }

    // Priority 3: Surface tile
    const surf = this.state.surfaceGrid[row][col];
    if (surf !== TileType.EMPTY) {
      this.moveDrag = {
        kind: 'surface',
        surface: surf,
        fromRow: row,
        fromCol: col,
        snapshot: this._snapshot(),
      };
      this._toast(`Moving ${SURFACE_BY_TILE.get(surf)?.name || 'surface'}`);
      return;
    }

    this._toast('Nothing to move on this cell');
  }

  _startRegionMoveAt(cell) {
    const size = this.state.size;
    const r0 = cell.row;
    const c0 = cell.col;
    const r1 = Math.min(size - 1, r0 + this.brushSize - 1);
    const c1 = Math.min(size - 1, c0 + this.brushSize - 1);
    const inBox = (r, c) => r >= r0 && r <= r1 && c >= c0 && c <= c1;

    const objects = [];
    for (let r = r0; r <= r1; r++) {
      for (let c = c0; c <= c1; c++) {
        const obj = this.state.objectGrid[r][c];
        if (obj !== null) objects.push({ row: r, col: c, value: obj });
      }
    }

    let entities = [];
    let playerSpawn = null;
    let baseCell = null;
    const surfaces = [];

    if (objects.length === 0) {
      for (const layer of ENTITY_LAYERS) {
        for (const item of layer.getList(this.state) || []) {
          if (inBox(item.row, item.col)) {
            entities.push({ layer, item, originRow: item.row, originCol: item.col });
          }
        }
      }
      playerSpawn = inBox(this.state.playerSpawnCell.row, this.state.playerSpawnCell.col)
        ? { originRow: this.state.playerSpawnCell.row, originCol: this.state.playerSpawnCell.col }
        : null;
      baseCell =
        inBox(this.state.baseCell.row, this.state.baseCell.col) ||
        inBox(this.state.baseCell.row, this.state.baseCell.col + 1)
          ? { originRow: this.state.baseCell.row, originCol: this.state.baseCell.col }
          : null;

      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          const surf = this.state.surfaceGrid[r][c];
          if (surf !== TileType.EMPTY) surfaces.push({ row: r, col: c, value: surf });
        }
      }
    }

    const total =
      entities.length +
      (playerSpawn ? 1 : 0) +
      (baseCell ? 1 : 0) +
      objects.length +
      surfaces.length;
    if (total === 0) {
      this._toast('Nothing to move in brush area');
      return;
    }

    this.moveDrag = {
      kind: 'region',
      fromRow: r0,
      fromCol: c0,
      entities,
      playerSpawn,
      baseCell,
      objects,
      surfaces,
      snapshot: this._snapshot(),
    };
    this._toast(`Moving ${total} element(s) (${this.brushSize}×${this.brushSize})`);
  }

  _applyRegionOffsets(drag, dRow, dCol) {
    const size = this.state.size;
    const clamp = (v, max) => Math.max(0, Math.min(max, v));
    const rebuilds = new Set();
    for (const entry of drag.entities) {
      const { maxRow, maxCol } = entityMaxAnchor(entry.layer, entry.item, size);
      entry.item.row = clamp(entry.originRow + dRow, maxRow);
      entry.item.col = clamp(entry.originCol + dCol, maxCol);
      rebuilds.add(entry.layer.rebuild);
    }
    for (const rebuild of rebuilds) rebuild(this.viewport);

    if (drag.playerSpawn) {
      this.state.playerSpawnCell = {
        row: clamp(drag.playerSpawn.originRow + dRow, size - 1),
        col: clamp(drag.playerSpawn.originCol + dCol, size - 1),
      };
    }
    if (drag.baseCell) {
      this.state.baseCell = {
        row: clamp(drag.baseCell.originRow + dRow, size - 1),
        col: clamp(drag.baseCell.originCol + dCol, size - 2),
      };
    }
    if (drag.playerSpawn || drag.baseCell) {
      this.viewport.rebuildMarkers();
    }
  }

  _cyclePlacementRotation(delta = 90) {
    this.placementRotation = (((this.placementRotation + delta) % 360) + 360) % 360;
    const btn = $('btn-placement-rot');
    if (btn) btn.textContent = `↻ ${this.placementRotation}°`;
    this.viewport.setPlacementRotation(this.placementRotation);
    this._syncBrushFootprint();
  }

  _rotateFixedObjectAt(row, col, type, rotation) {
    const item = this.viewport.getFixedObjectAt(row, col, type);
    if (!item) return false;
    const orientation = rotation % 180 ? 'ew' : 'ns';
    const oldTail = item.orientation === 'ew'
      ? { row: item.row, col: item.col + 1 }
      : { row: item.row + 1, col: item.col };
    const newTail = orientation === 'ew'
      ? { row: item.row, col: item.col + 1 }
      : { row: item.row + 1, col: item.col };
    const size = this.state.size;
    if (newTail.row < 0 || newTail.row >= size || newTail.col < 0 || newTail.col >= size) return false;
    const occupant = this.state.objectGrid[newTail.row][newTail.col];
    const isOldFootprint = newTail.row === item.row && newTail.col === item.col ||
      newTail.row === oldTail.row && newTail.col === oldTail.col;
    if (occupant != null && !isOldFootprint &&
        !(type === TileType.LOCOMOTIVE && occupant === TileType.RAIL_BRIDGE)) return false;

    if (oldTail.row !== newTail.row || oldTail.col !== newTail.col) {
      this.state.objectGrid[oldTail.row][oldTail.col] =
        type === TileType.LOCOMOTIVE && this.viewport.isRailBridgeCell(oldTail.row, oldTail.col)
          ? TileType.RAIL_BRIDGE
          : null;
      this.state.objectRotations[oldTail.row][oldTail.col] = 0;
      this.state.tacticalStyles[oldTail.row][oldTail.col] = -1;
    }
    item.orientation = orientation;
    for (const cell of [{ row: item.row, col: item.col }, newTail]) {
      this.state.objectGrid[cell.row][cell.col] = type;
      this.state.objectRotations[cell.row][cell.col] = rotation;
    }
    for (const cell of [{ row: item.row, col: item.col }, oldTail, newTail]) {
      this.viewport.updateCell(cell.row, cell.col, false);
    }
    return true;
  }

  _rotateCellAt(cell, delta = 90) {
    if (!cell) return false;
    const { row, col } = cell;
    const step = (cur) => (((((cur || 0) + delta) % 360) + 360) % 360);

    const factory = this.state.structures.find(item => item.kind === 'iron_factory' && matchStructureFootprint(item, row, col));
    if (factory || this.state.repairStations.some(item => matchStructureFootprint(item, row, col))) {
      this._selectElementAt(cell);
      this._rotatePickedItem(delta);
      return true;
    }
    const ship = this.state.ships.find(item => matchStructureFootprint(item, row, col));
    if (ship) {
      const prev = this._snapshot();
      ship.rotation = step(ship.rotation);
      this.viewport.rebuildShips();
      return this._commitSnapshot(prev) !== false;
    }
    const lm = this.state.landmarks3d.find((l) => l.row === row && l.col === col);
    if (lm) {
      const prev = this._snapshot();
      lm.rotation = step(lm.rotation);
      this.viewport.rebuildLandmarks();
      this._syncLists();
      this._commitSnapshot(prev);
      this._updateCellInspector(cell);
      this._toast(`Rotated ${lm.kind} to ${lm.rotation}°`);
      return true;
    }

    const tur = (this.state.turrets || []).find((t) => t.row === row && t.col === col);
    if (tur) {
      const prev = this._snapshot();
      const next = step(tur.rotation);
      if (next) tur.rotation = next;
      else delete tur.rotation;
      this.viewport.rebuildTurrets();
      this._syncLists();
      this._commitSnapshot(prev);
      this._updateCellInspector(cell);
      this._toast(`Rotated turret ${tur.type} to ${next}°`);
      return true;
    }

    const pr = (this.state.props || []).find((p) => p.row === row && p.col === col);
    if (pr) {
      const prev = this._snapshot();
      const next = step(pr.rotation);
      if (next) pr.rotation = next;
      else delete pr.rotation;
      this.viewport.rebuildMarkers();
      this._syncLists();
      this._commitSnapshot(prev);
      this._updateCellInspector(cell);
      this._toast(`Rotated prop ${pr.kind} to ${next}°`);
      return true;
    }

    const sign = (this.state.mineSigns || []).find((s) => s.row === row && s.col === col);
    if (sign) {
      const prev = this._snapshot();
      const next = step(sign.rotation);
      if (next) sign.rotation = next;
      else delete sign.rotation;
      this.viewport.rebuildMarkers();
      this._commitSnapshot(prev);
      this._updateCellInspector(cell);
      this._toast(`Rotated mine sign to ${next}°`);
      return true;
    }

    const obj = this.state.objectGrid[row]?.[col];
    if (obj !== null && obj !== undefined) {
      const prev = this._snapshot();
      const next = step(this.state.objectRotations?.[row]?.[col] || 0);
      const fixed = obj === TileType.CONTAINER || obj === TileType.LOCOMOTIVE;
      if (fixed) {
        if (!this._rotateFixedObjectAt(row, col, obj, next)) {
          this._toast('Cannot rotate fixed object into an occupied cell');
          return true;
        }
      } else {
        if (this.state.objectRotations?.[row]) this.state.objectRotations[row][col] = next;
        this.viewport.updateCell(row, col, false);
      }
      this._commitSnapshot(prev);
      this._updateCellInspector(cell);
      this._toast(`Rotated ${OBJECT_BY_TILE.get(obj)?.name || 'object'} to ${next}°`);
      return true;
    }

    const railPiece = this._findRailPieceAt(row, col);
    if (railPiece) {
      const { kind, item } = railPiece;
      const { label } = this._railPieceSpec(kind);
      const prev = this._snapshot();
      this._syncRailPieceSurface(kind, item, false);
      const next = step(item.rotation);
      if (next) item.rotation = next;
      else delete item.rotation;
      this._syncRailPieceSurface(kind, item, true);
      this.viewport.rebuildRailCurves();
      this.viewport.refreshRailRegion(item.row, item.col);
      this._commitSnapshot(prev);
      this._updateCellInspector(cell);
      this._toast(`Rotated ${label} to ${next}°`);
      return true;
    }

    const deco = (this.state.decoration?.landmarks || []).find((d) => d.row === row && d.col === col);
    if (deco) {
      const prev = this._snapshot();
      const next = step(deco.rotation);
      if (next) deco.rotation = next;
      else delete deco.rotation;
      this.viewport.rebuildDecorations();
      this._syncLists();
      this._commitSnapshot(prev);
      this._updateCellInspector(cell);
      this._toast(`Rotated ${deco.kind} to ${next}°`);
      return true;
    }

    this._toast('Nothing to rotate on this cell');
    return false;
  }

  _onPointerDownCell(cell, e) {
    if (this.activeTool === 'eyedropper') {
      if (e?.altKey) this._pickFromCell(cell);
      else this._selectElementAt(cell);
      return;
    }
    if (this.activeTool === 'rotate') {
      this._rotateCellAt(cell, e?.shiftKey ? -90 : 90);
      return;
    }
    if (this.activeTool === 'move') {
      if (this.moveDrag) {
        this._finishMoveAt(cell);
      } else {
        this._startMoveAt(cell);
        if (this.moveDrag) {
          this._setupMoveVisual(cell);
        }
      }
      return;
    }
    if (
      this.activeTab === 'surfaces' &&
      this._isRailPieceKind(this.selectedSurface) &&
      this.activeTool !== 'eraser'
    ) {
      this._toggleRailPieceAt(this.selectedSurface, cell);
      return;
    }
    if (this.activeTab === 'landmarks' && this.activeTool !== 'eraser') {
      this._placeLandmark(cell);
      return;
    }
    if (this.activeTool === 'fill') {
      this._floodFill(cell);
      return;
    }
    if (this.activeTool === 'rect') {
      this.rectStartCell = cell;
      this.strokeSnapshot = this._snapshot();
      return;
    }
    this.strokeSnapshot = this._snapshot();
    this.strokeChanged = this._applyBrushAt(cell, this.activeTool);
  }

  _onPointerDragCell(cell) {
    if (this.activeTool === 'brush' && this.activeTab === 'objects' &&
        (this.selectedObject?.startsWith?.('ship:') || ['structure:iron_factory', 'repairStation'].includes(this.selectedObject))) return;
    if (this.activeTool === 'move') return;
    if (
      this.activeTool === 'eraser' ||
      (this.activeTool === 'brush' &&
        ((this.activeTab === 'surfaces' && !this._isRailPieceKind(this.selectedSurface)) ||
          this.activeTab === 'objects' ||
          this.activeTab === 'decorations'))
    ) {
      if (this._applyBrushAt(cell, this.activeTool)) {
        this.strokeChanged = true;
      }
    }
  }

  _onPointerUpCell(cell) {
    if (this.activeTool === 'move') return;

    if (this.activeTool === 'rect' && this.rectStartCell && cell) {
      const r0 = Math.min(this.rectStartCell.row, cell.row);
      const r1 = Math.max(this.rectStartCell.row, cell.row);
      const c0 = Math.min(this.rectStartCell.col, cell.col);
      const c1 = Math.max(this.rectStartCell.col, cell.col);
      if (
        this.activeTab === 'objects' &&
        (this.selectedObject === TileType.CONTAINER || this.selectedObject === TileType.LOCOMOTIVE)
      ) {
        this._toast('Use Brush to place 2-cell objects');
        this.rectStartCell = null;
        this.strokeSnapshot = null;
        return;
      }
      if (this.activeTab === 'objects' && this._isMarkerObject(this.selectedObject)) {
        this._toast('Use Brush to place markers, mines and props');
        this.rectStartCell = null;
        this.strokeSnapshot = null;
        return;
      }
      let changed = false;
      for (let r = r0; r <= r1; r++) {
        for (let c = c0; c <= c1; c++) {
          if (this._applyCell(r, c, 'brush', false)) changed = true;
        }
      }
      if (changed) {
        if (this.activeTab === 'decorations') {
          this.viewport.rebuildDecorations();
          this._syncLists();
        } else {
          this.viewport.syncBuildings();
          this.viewport.rebuildBridges();
          this.viewport.rebuildTurrets();
        }
        this._commitSnapshot(this.strokeSnapshot);
      }
      this.rectStartCell = null;
      this.strokeSnapshot = null;
      return;
    }

    if (this.strokeChanged) {
      this._commitSnapshot(this.strokeSnapshot);
    }
    this.strokeSnapshot = null;
    this.strokeChanged = false;
  }

  _setupMoveVisual(cell) {
    const drag = this.moveDrag;
    if (!drag) return;
    if (drag.kind === 'object') {
      const srcMesh = this.viewport.objectCells?.[drag.fromRow]?.[drag.fromCol];
      const preview = srcMesh ? srcMesh.clone() : null;
      const isFixed = drag.value === TileType.CONTAINER || drag.value === TileType.LOCOMOTIVE;
      if (isFixed) {
        const tail = drag.fixedOrientation === 'ew'
          ? { row: drag.fromRow, col: drag.fromCol + 1 }
          : { row: drag.fromRow + 1, col: drag.fromCol };
        for (const c of [{ row: drag.fromRow, col: drag.fromCol }, tail]) {
          if (c.row < 0 || c.row >= this.state.size || c.col < 0 || c.col >= this.state.size) continue;
          this.state.objectGrid[c.row][c.col] =
            drag.value === TileType.LOCOMOTIVE && this.viewport.isRailBridgeCell(c.row, c.col)
              ? TileType.RAIL_BRIDGE
              : null;
          this.viewport.updateCell(c.row, c.col, false);
        }
        const rows = drag.fixedOrientation === 'ew' ? 1 : 2;
        const cols = drag.fixedOrientation === 'ew' ? 2 : 1;
        this.viewport.setMovePreview(preview, cell.row, cell.col, rows, cols);
      } else {
        if (drag.value === TileType.RAIL_BRIDGE) {
          this.state.railBridges = (this.state.railBridges || []).filter(
            (b) => b.row !== drag.fromRow || b.col !== drag.fromCol
          );
          this.viewport.rebuildRailBridges();
        }
        this.state.objectGrid[drag.fromRow][drag.fromCol] = null;
        this.viewport.updateCell(drag.fromRow, drag.fromCol, false);
        this.viewport.syncBuildings();
        this.viewport.setMovePreview(preview, cell.row, cell.col, 1, 1);
      }
    } else if (['ship', 'structure', 'repairStation'].includes(drag.layer?.kind)) {
      const { rows, cols } = structureExtent(drag.item);
      this.viewport.setMovePreview(null, drag.item.row, drag.item.col, rows, cols);
    } else if (this._isRailPieceKind(drag.kind)) {
      this.viewport.setMovePreview(null, drag.item.row, drag.item.col, 3, 3);
    } else if (drag.kind === 'baseCell') {
      this.viewport.setMovePreview(null, this.state.baseCell.row, this.state.baseCell.col, 1, 2);
    } else if (drag.kind === 'region') {
      this.viewport.setMovePreview(null, cell.row, cell.col, this.brushSize, this.brushSize);
    } else {
      this.viewport.setMovePreview(null, cell.row, cell.col, 1, 1);
    }
    this._toast('Move: hover target cell and click to place (Space: rotate, Esc: cancel)');
  }

  _moveCarriedTo(cell) {
    const drag = this.moveDrag;
    if (!drag || !cell) return;
    if (drag.kind === 'entity') {
      const { maxRow, maxCol } = entityMaxAnchor(drag.layer, drag.item, this.state.size);
      drag.item.row = Math.max(0, Math.min(maxRow, cell.row - (drag.rowOffset || 0)));
      drag.item.col = Math.max(0, Math.min(maxCol, cell.col - (drag.colOffset || 0)));
      drag.layer.rebuild(this.viewport);
      this.viewport.updateMovePreviewCell(Math.floor(drag.item.row), Math.floor(drag.item.col));
    } else if (this._isRailPieceKind(drag.kind)) {
      const size = this.state.size;
      drag.item.row = Math.max(0, Math.min(size - 3, cell.row - drag.rowOffset));
      drag.item.col = Math.max(0, Math.min(size - 3, cell.col - drag.colOffset));
      this.viewport.rebuildRailCurves();
      this.viewport.updateMovePreviewCell(drag.item.row, drag.item.col);
    } else if (drag.kind === 'playerSpawn') {
      this.state.playerSpawnCell = { row: cell.row, col: cell.col };
      this.viewport.rebuildMarkers();
      this.viewport.updateMovePreviewCell(cell.row, cell.col);
    } else if (drag.kind === 'baseCell') {
      this.state.baseCell = { row: cell.row, col: Math.min(cell.col, this.state.size - 2) };
      this.viewport.rebuildMarkers();
      this.viewport.updateMovePreviewCell(this.state.baseCell.row, this.state.baseCell.col);
    } else if (drag.kind === 'object' || drag.kind === 'surface') {
      this.viewport.updateMovePreviewCell(cell.row, cell.col, drag.rotation || 0);
    } else if (drag.kind === 'region') {
      this._applyRegionOffsets(drag, cell.row - drag.fromRow, cell.col - drag.fromCol);
      this.viewport.updateMovePreviewCell(cell.row, cell.col);
    }
  }

  _finishMoveAt(cell) {
    const drag = this.moveDrag;
    if (!drag) return;
    this.moveDrag = null;
    this.viewport.clearMovePreview();

    if (drag.kind === 'region') {
      const dRow = cell ? cell.row - drag.fromRow : 0;
      const dCol = cell ? cell.col - drag.fromCol : 0;
      if (!cell || (dRow === 0 && dCol === 0)) {
        this._applyRegionOffsets(drag, 0, 0);
        return;
      }
      const size = this.state.size;
      this._applyRegionOffsets(drag, dRow, dCol);
      for (const o of drag.objects) {
        this.state.objectGrid[o.row][o.col] = null;
        this.viewport.updateCell(o.row, o.col, false);
        this.viewport.refreshRoadNeighbors(o.row, o.col);
      }
      for (const o of drag.objects) {
        const nr = o.row + dRow;
        const nc = o.col + dCol;
        if (nr >= 0 && nr < size && nc >= 0 && nc < size) {
          this.state.objectGrid[nr][nc] = o.value;
          this.viewport.updateCell(nr, nc, false);
          this.viewport.refreshRoadNeighbors(nr, nc);
        }
      }
      if (drag.objects.length > 0) {
        this.viewport.syncBuildings();
        let movedBridge = false;
        const movedObjSet = new Set(drag.objects.map((o) => `${o.row},${o.col}`));
        for (const b of this.state.railBridges || []) {
          if (movedObjSet.has(`${b.row},${b.col}`)) {
            b.row = Math.max(0, Math.min(size - 1, b.row + dRow));
            b.col = Math.max(0, Math.min(size - 1, b.col + dCol));
            movedBridge = true;
          }
        }
        for (const f of this.state.fixedObjects || []) {
          if (movedObjSet.has(`${f.row},${f.col}`)) {
            f.row = Math.max(0, Math.min(size - 1, f.row + dRow));
            f.col = Math.max(0, Math.min(size - 1, f.col + dCol));
          }
        }
        if (movedBridge) this.viewport.rebuildRailBridges();
      }
      for (const s of drag.surfaces) {
        this.state.surfaceGrid[s.row][s.col] = TileType.EMPTY;
        this.viewport.updateCell(s.row, s.col, false);
        this.viewport.refreshRoadNeighbors(s.row, s.col);
      }
      for (const s of drag.surfaces) {
        const nr = s.row + dRow;
        const nc = s.col + dCol;
        if (nr >= 0 && nr < size && nc >= 0 && nc < size) {
          this.state.surfaceGrid[nr][nc] = s.value;
          this.viewport.updateCell(nr, nc, false);
          this.viewport.refreshRoadNeighbors(nr, nc);
        }
      }
      if (drag.surfaces.length > 0 && drag.objects.length === 0) this.viewport.rebuildBridges();
      if (drag.entities.length || drag.playerSpawn || drag.baseCell) {
        this._syncLists();
      }
      if (this._commitSnapshot(drag.snapshot) === false) return;
      this._toast(`Moved region by (${dRow >= 0 ? '+' : ''}${dRow}, ${dCol >= 0 ? '+' : ''}${dCol})`);
      return;
    }

    if (drag.kind === 'object') {
      const destRow = cell ? cell.row : drag.fromRow;
      const destCol = cell ? cell.col : drag.fromCol;
      const isFixed = drag.value === TileType.CONTAINER || drag.value === TileType.LOCOMOTIVE;
      if (isFixed) {
        const size = this.state.size;
        const orientation = (drag.rotation || 0) % 180 ? 'ew' : 'ns';
        const tail = orientation === 'ew'
          ? { row: destRow, col: destCol + 1 }
          : { row: destRow + 1, col: destCol };
        const destCells = [{ row: destRow, col: destCol }, tail];
        const blocked = destCells.some(({ row, col }) => {
          if (row < 0 || row >= size || col < 0 || col >= size) return true;
          const occ = this.state.objectGrid[row][col];
          return occ != null && !(drag.value === TileType.LOCOMOTIVE && occ === TileType.RAIL_BRIDGE);
        });
        if (blocked) {
          this._applyRestoredState(drag.snapshot);
          this._toast('Cannot move fixed object out of bounds or onto occupied cell');
          return;
        }
        const oldTail = drag.fixedOrientation === 'ew'
          ? { row: drag.fromRow, col: drag.fromCol + 1 }
          : { row: drag.fromRow + 1, col: drag.fromCol };
        for (const c of [{ row: drag.fromRow, col: drag.fromCol }, oldTail]) {
          if (c.row >= 0 && c.row < size && c.col >= 0 && c.col < size) {
            if (this.state.objectRotations?.[c.row]) this.state.objectRotations[c.row][c.col] = 0;
            if (this.state.tacticalStyles?.[c.row]) this.state.tacticalStyles[c.row][c.col] = -1;
          }
        }
        for (const c of destCells) {
          this.state.objectGrid[c.row][c.col] = drag.value;
          if (this.state.objectRotations?.[c.row]) this.state.objectRotations[c.row][c.col] = drag.rotation || 0;
          if (this.state.tacticalStyles?.[c.row]) this.state.tacticalStyles[c.row][c.col] = drag.style ?? -1;
        }
        if (drag.fixedItem) {
          drag.fixedItem.row = destRow;
          drag.fixedItem.col = destCol;
          drag.fixedItem.orientation = orientation;
        } else {
          this.state.fixedObjects ||= [];
          this.state.fixedObjects.push({
            kind: drag.value === TileType.CONTAINER ? 'container' : 'locomotive',
            row: destRow,
            col: destCol,
            orientation,
            ...(drag.value === TileType.CONTAINER && drag.style >= 0 ? { colorIndex: drag.style } : {}),
          });
        }
        for (const c of destCells) {
          this.viewport.updateCell(c.row, c.col, false);
          this.viewport.refreshRailVehicleNeighbors(c.row, c.col);
        }
        this._commitSnapshot(drag.snapshot);
        this._toast(`Moved to (${destRow}, ${destCol})`);
        return;
      }

      if (this.state.objectRotations?.[drag.fromRow]) this.state.objectRotations[drag.fromRow][drag.fromCol] = 0;
      if (this.state.tacticalStyles?.[drag.fromRow]) this.state.tacticalStyles[drag.fromRow][drag.fromCol] = -1;
      this.state.objectGrid[destRow][destCol] = drag.value;
      if (this.state.objectRotations?.[destRow]) this.state.objectRotations[destRow][destCol] = drag.rotation || 0;
      if (this.state.tacticalStyles?.[destRow]) this.state.tacticalStyles[destRow][destCol] = drag.style ?? -1;
      if (drag.value === TileType.RAIL_BRIDGE) {
        this.state.railBridges ||= [];
        if (!this.state.railBridges.some((b) => b.row === destRow && b.col === destCol)) {
          this.state.railBridges.push({ row: destRow, col: destCol });
        }
        this.viewport.rebuildRailBridges();
      }
      this.viewport.refreshRoadNeighbors(drag.fromRow, drag.fromCol);
      this.viewport.updateCell(destRow, destCol, false);
      this.viewport.refreshRoadNeighbors(destRow, destCol);
      this.viewport.syncBuildings();
      this.viewport.rebuildBridges();
      this.viewport.rebuildTurrets();
      this._commitSnapshot(drag.snapshot);
      this._toast(`Moved to (${destRow}, ${destCol})`);
      return;
    }

    if (this._isRailPieceKind(drag.kind)) {
      const { label } = this._railPieceSpec(drag.kind);
      this._syncRailPieceSurface(drag.kind, drag.item, true);
      this.viewport.rebuildRailCurves();
      this.viewport.refreshRailRegion(drag.fromRow, drag.fromCol);
      this.viewport.refreshRailRegion(drag.item.row, drag.item.col);
      this._commitSnapshot(drag.snapshot);
      this._toast(`Moved ${label} to (${drag.item.row}, ${drag.item.col})`);
      return;
    }

    if (drag.kind === 'surface' && cell) {
      this.state.surfaceGrid[drag.fromRow][drag.fromCol] = TileType.EMPTY;
      this.state.surfaceGrid[cell.row][cell.col] = drag.surface;
      this.viewport.updateCell(drag.fromRow, drag.fromCol, false);
      this.viewport.refreshRoadNeighbors(drag.fromRow, drag.fromCol);
      this.viewport.updateCell(cell.row, cell.col, false);
      this.viewport.refreshRoadNeighbors(cell.row, cell.col);
      this.viewport.rebuildBridges();
    } else {
      this._syncLists();
    }
    if (this._commitSnapshot(drag.snapshot) === false) return;
    if (cell) this._toast(`Moved to (${cell.row}, ${cell.col})`);
  }

  _cancelMove() {
    if (!this.moveDrag) return;
    const snap = this.moveDrag.snapshot;
    this.moveDrag = null;
    this.viewport.clearMovePreview();
    if (snap) {
      this._applyRestoredState(snap);
    }
    this._toast('Move cancelled');
  }

  _setTab(tab) {
    this.activeTab = tab;
    this._syncBrushFootprint();
    document.querySelectorAll('.tab-btn').forEach((b) => {
      b.classList.toggle('active', b.dataset.tab === tab);
    });
    this._renderPalette();
    this._updateStatusActive();
  }

  _setTool(tool) {
    if (this.moveDrag && tool !== 'move') this._cancelMove();
    if (tool !== 'eyedropper') this._clearPickedItem();
    this.activeTool = tool;
    document.querySelectorAll('#tool-buttons button').forEach((b) => {
      b.classList.toggle('active', b.dataset.tool === tool);
    });
  }

  _setBrushSize(size) {
    this.brushSize = size;
    this._syncBrushFootprint();
    document.querySelectorAll('#brush-sizes button').forEach((b) => {
      b.classList.toggle('active', Number(b.dataset.size) === size);
    });
  }

  _syncBrushFootprint() {
    if (this.activeTab === 'objects' && this.selectedObject === 'repairStation') {
      const {rows, cols} = structureExtent({kind: 'repairStation', rotation: this.placementRotation});
      this.viewport.setBrushFootprint(cols, rows);
      return;
    }
    if (this.activeTab === 'objects' && this.selectedObject === 'structure:iron_factory') {
      const { rows, cols } = structureExtent({ kind: 'iron_factory', rotation: this.placementRotation });
      this.viewport.setBrushFootprint(cols, rows);
      return;
    }
    if (this.activeTab === 'objects' && this.selectedObject?.startsWith?.('ship:')) {
      const { rows, cols } = shipExtent({ kind: this.selectedObject.slice(5), rotation: this.placementRotation });
      this.viewport.setBrushFootprint(cols, rows);
      return;
    }
    if (this.activeTab === 'objects' && this.selectedObject === 'baseCell') {
      this.viewport.setBrushFootprint(2, 1);
      return;
    }
    if (this.activeTab === 'decorations' && this.selectedDecoration === 'helipad') {
      this.viewport.setBrushFootprint(2, 2);
      return;
    }
    const fixedObject = this.activeTab === 'objects' &&
      (this.selectedObject === TileType.CONTAINER || this.selectedObject === TileType.LOCOMOTIVE);
    if (fixedObject) {
      const horizontal = this.placementRotation % 180 !== 0;
      this.viewport.setBrushFootprint(horizontal ? 2 : 1, horizontal ? 1 : 2);
    } else {
      this.viewport.setBrushFootprint(this.brushSize, this.brushSize);
    }
  }

  _renderPalette() {
    const list = $('palette-list');
    list.innerHTML = '';

    if (this.activeTab === 'surfaces') {
      for (const s of SURFACES) {
        const sub = s.sub || `Token: '${s.char}'`;
        const btn = this._makePaletteItem(s.name, sub, s.color, s.tile === this.selectedSurface);
        btn.onclick = () => {
          this.selectedSurface = s.tile;
          this._setTool('brush');
          this._renderPalette();
          this._updateStatusActive();
        };
        list.appendChild(btn);
      }
    } else if (this.activeTab === 'objects') {
      for (const o of OBJECTS) {
        const btn = this._makePaletteItem(o.name, o.sub || `Token: '${o.char}'`, o.color, o.tile === this.selectedObject);
        btn.onclick = () => {
          this.selectedObject = o.tile;
          this._syncBrushFootprint();
          this._setTool('brush');
          this._renderPalette();
          this._updateStatusActive();
        };
        list.appendChild(btn);
      }
    } else if (this.activeTab === 'landmarks') {
      for (const l of LANDMARKS) {
        const btn = this._makePaletteItem(l.name, 'Click cell to place/remove', l.color, l.kind === this.selectedLandmark);
        btn.onclick = () => {
          this.selectedLandmark = l.kind;
          this._setTool('brush');
          this._renderPalette();
          this._updateStatusActive();
        };
        list.appendChild(btn);
      }
    } else if (this.activeTab === 'decorations') {
      for (const d of DECORATIONS) {
        const sub = d.sub || (d.group === 'zone' ? '2D ground zone (Brush/Rect)' : `Ground decal (${d.kind})`);
        const btn = this._makePaletteItem(d.name, sub, d.color, d.kind === this.selectedDecoration);
        btn.onclick = () => {
          this.selectedDecoration = d.kind;
          this._syncBrushFootprint();
          this._setTool('brush');
          this._renderPalette();
          this._updateStatusActive();
        };
        list.appendChild(btn);
      }
    }
  }

  _makePaletteItem(name, sub, color, selected) {
    const btn = document.createElement('button');
    btn.className = `pal-item${selected ? ' selected' : ''}`;
    btn.innerHTML = `
      <span class="pal-swatch" style="background:${color}"></span>
      <span class="pal-meta">
        <span class="pal-name">${name}</span>
        <span class="pal-sub">${sub}</span>
      </span>
    `;
    return btn;
  }

  _updateStatusActive() {
    let label = '';
    if (this.activeTab === 'surfaces') {
      const s = SURFACE_BY_TILE.get(this.selectedSurface);
      label = `Surface: ${s?.name} (${s?.char})`;
    } else if (this.activeTab === 'objects') {
      const o = OBJECT_BY_TILE.get(this.selectedObject);
      label = `Object: ${o?.name} (${o?.char ?? o?.sub})`;
    } else if (this.activeTab === 'landmarks') {
      label = `Landmark: ${this.selectedLandmark}`;
    } else {
      const d = DECORATIONS.find((item) => item.kind === this.selectedDecoration);
      label = this.selectedDecoration === null ? 'Deco: Empty (Clear)' : `Deco: ${d?.name || this.selectedDecoration}`;
    }
    $('status-active').textContent = label;
  }

  _clearDecorationsAt(r, c) {
    let removed = false;
    if (this.state.surfaceGrid[r]?.[c] === TileType.OIL_SLICK) {
      this.state.surfaceGrid[r][c] = TileType.EMPTY;
      this.viewport.updateCell(r, c, false);
      removed = true;
    }
    if (this.state.objectGrid[r]?.[c] === TileType.OIL_SLICK) {
      this.state.objectGrid[r][c] = null;
      this.viewport.updateCell(r, c, false);
      removed = true;
    }
    if (!this.state.decoration) return removed;
    const decals = this.state.decoration.landmarks;
    if (Array.isArray(decals)) {
      for (let i = decals.length - 1; i >= 0; i--) {
        const d = decals[i];
        const half = Math.max(0, ((d.size || 1) - 1) * 0.5);
        if (Math.abs(r - d.row) <= half + 0.5 && Math.abs(c - d.col) <= half + 0.5) {
          decals.splice(i, 1);
          removed = true;
        }
      }
    }
    const paths = this.state.decoration.paths;
    if (Array.isArray(paths)) {
      for (let i = paths.length - 1; i >= 0; i--) {
        const pts = paths[i].points || [];
        const halfW = Math.max(0.6, (paths[i].width || 1) * 0.5);
        let hit = false;
        for (let j = 1; j < pts.length; j++) {
          const [r0, c0] = pts[j - 1];
          const [r1, c1] = pts[j];
          const dr = r1 - r0;
          const dc = c1 - c0;
          const len2 = dr * dr + dc * dc;
          const t = len2 ? Math.max(0, Math.min(1, ((r - r0) * dr + (c - c0) * dc) / len2)) : 0;
          if (Math.hypot(r - r0 - t * dr, c - c0 - t * dc) <= halfW) {
            hit = true;
            break;
          }
        }
        if (hit) {
          paths.splice(i, 1);
          removed = true;
        }
      }
    }
    const exclusions = this.state.decoration.exclusions;
    if (Array.isArray(exclusions)) {
      for (let i = exclusions.length - 1; i >= 0; i--) {
        const b = exclusions[i].bounds;
        if (b && r >= b[0] && r <= b[2] && c >= b[1] && c <= b[3]) {
          exclusions.splice(i, 1);
          removed = true;
        }
      }
    }
    return removed;
  }

  _getCellDecorations(row, col) {
    const dec = this.state.decoration;
    if (!dec) return { decals: [], paths: [], exclusions: [] };
    const decals = (dec.landmarks || []).filter((d) => Math.round(d.row) === row && Math.round(d.col) === col);
    const paths = (dec.paths || []).filter((p) => {
      const pts = p.points || [];
      const halfW = Math.max(0.6, (p.width || 1) * 0.5);
      for (let i = 1; i < pts.length; i++) {
        const [r0, c0] = pts[i - 1];
        const [r1, c1] = pts[i];
        const dr = r1 - r0;
        const dc = c1 - c0;
        const len2 = dr * dr + dc * dc;
        const t = len2 ? Math.max(0, Math.min(1, ((row - r0) * dr + (col - c0) * dc) / len2)) : 0;
        if (Math.hypot(row - r0 - t * dr, col - c0 - t * dc) <= halfW) return true;
      }
      return false;
    });
    const exclusions = (dec.exclusions || []).filter(
      (ex) => ex.bounds && row >= ex.bounds[0] && row <= ex.bounds[2] && col >= ex.bounds[1] && col <= ex.bounds[3]
    );
    return { decals, paths, exclusions };
  }

  _clearPickedItem() {
    this.pickedItem = null;
    if (!this.moveDrag) this.viewport.setSelectionHighlight(null, null);
    $('selected-panel')?.classList.add('hidden');
  }

  _selectElementAt(cell) {
    if (!cell) return;
    const { row, col } = cell;
    const objEntity = this._findEntityAt(row, col, { category: 'object' });
    if (objEntity) {
      const { layer, item } = objEntity;
      this.pickedItem = { kind: 'entity', layer, row: Math.floor(item.row), col: Math.floor(item.col), item };
      const { rows, cols } = structureExtent(item);
      this.viewport.setSelectionHighlight(Math.floor(item.row), Math.floor(item.col), rows, cols, 0x06b6d4);
      this._renderSelectedPanel();
      return;
    }
    const railPiece = this._findRailPieceAt(row, col);
    if (railPiece) {
      this.pickedItem = { kind: railPiece.kind, row: railPiece.item.row, col: railPiece.item.col, item: railPiece.item };
      this.viewport.setSelectionHighlight(railPiece.item.row, railPiece.item.col, 3, 3, 0x06b6d4);
      this._renderSelectedPanel();
      return;
    }
    const obj = this.state.objectGrid[row]?.[col];
    if (obj !== null && obj !== undefined) {
      const fixed = (obj === TileType.CONTAINER || obj === TileType.LOCOMOTIVE)
        ? this.viewport.getFixedObjectAt(row, col, obj)
        : null;
      const pickRow = fixed ? fixed.row : row;
      const pickCol = fixed ? fixed.col : col;
      const spanRows = fixed?.orientation === 'ns' ? 2 : 1;
      const spanCols = fixed?.orientation === 'ew' ? 2 : 1;
      this.pickedItem = { kind: 'object', row: pickRow, col: pickCol, tile: obj };
      this.viewport.setSelectionHighlight(pickRow, pickCol, spanRows, spanCols, 0x06b6d4);
      this._renderSelectedPanel();
      return;
    }
    const decoEntity = this._findEntityAt(row, col, { category: 'decoration' });
    if (decoEntity) {
      const { layer, item } = decoEntity;
      this.pickedItem = { kind: 'entity', layer, row: Math.floor(item.row), col: Math.floor(item.col), item };
      this.viewport.setSelectionHighlight(Math.floor(item.row), Math.floor(item.col), 1, 1, 0x06b6d4);
      this._renderSelectedPanel();
      return;
    }
    this._clearPickedItem();
    this._toast('No editable element on this cell');
  }

  _rotatePickedItem(delta = 90) {
    const p = this.pickedItem;
    if (!p) return;
    const step = (cur) => (((((cur || 0) + delta) % 360) + 360) % 360);
    const prev = this._snapshot();
    if (p.kind === 'entity' && p.layer.rotatable) {
      const next = step(p.item.rotation);
      if (next) p.item.rotation = next;
      else delete p.item.rotation;
      p.layer.rebuild(this.viewport);
      this._syncLists();
    } else if (this._isRailPieceKind(p.kind)) {
      this._syncRailPieceSurface(p.kind, p.item, false);
      const next = step(p.item.rotation);
      if (next) p.item.rotation = next;
      else delete p.item.rotation;
      this._syncRailPieceSurface(p.kind, p.item, true);
      this.viewport.rebuildRailCurves();
      this.viewport.refreshRailRegion(p.item.row, p.item.col);
    } else if (p.kind === 'object') {
      const next = step(this.state.objectRotations?.[p.row]?.[p.col] || 0);
      if (p.tile === TileType.CONTAINER || p.tile === TileType.LOCOMOTIVE) {
        if (!this._rotateFixedObjectAt(p.row, p.col, p.tile, next)) return;
      } else {
        if (this.state.objectRotations?.[p.row]) this.state.objectRotations[p.row][p.col] = next;
        this.viewport.updateCell(p.row, p.col, false);
      }
    } else {
      return;
    }
    if (this._commitSnapshot(prev) === false) return;
    if (['ship', 'structure', 'repairStation'].includes(p.layer?.kind)) {
      const { rows, cols } = structureExtent(p.item);
      this.viewport.setSelectionHighlight(p.row, p.col, rows, cols);
    }
    this._renderSelectedPanel();
  }

  _deletePickedItem() {
    const p = this.pickedItem;
    if (!p) return;
    const prev = this._snapshot();
    if (p.kind === 'entity') {
      const list = p.layer.getList(this.state) || [];
      const idx = list.indexOf(p.item);
      if (idx >= 0) list.splice(idx, 1);
      p.layer.rebuild(this.viewport);
    } else if (this._isRailPieceKind(p.kind)) {
      const { key } = this._railPieceSpec(p.kind);
      const idx = (this.state[key] || []).indexOf(p.item);
      if (idx >= 0) this.state[key].splice(idx, 1);
      this._syncRailPieceSurface(p.kind, p.item, false);
      this.viewport.rebuildRailCurves();
      this.viewport.refreshRailRegion(p.item.row, p.item.col);
    } else if (p.kind === 'object') {
      this._clearObjectCell(p.row, p.col, true);
    }
    this._syncLists();
    this._commitSnapshot(prev);
    this._clearPickedItem();
    this._toast('Deleted element');
  }

  _stationControls(panel, item) {
    const row = (title, field) => {
      const label = document.createElement('label');
      label.className = 'sel-row';
      label.append(title, field);
      panel.append(label);
    };
    const orientation = document.createElement('select');
    orientation.add(new Option(t('Horizontal'), 'horizontal'));
    orientation.add(new Option(t('Vertical'), 'vertical'));
    orientation.value = item.rotation % 180 ? 'vertical' : 'horizontal';
    orientation.onchange = () => this._rotatePickedItem();
    row(t('Orientation'), orientation);
    const destructible = document.createElement('input');
    destructible.type = 'checkbox';
    destructible.checked = item.destructible;
    destructible.onchange = () => {
      const prev = this._snapshot();
      item.destructible = destructible.checked;
      this._commitSnapshot(prev);
      this._renderSelectedPanel();
    };
    row(t('Destructible'), destructible);
    if (!item.destructible) return;

    const hp = document.createElement('input');
    Object.assign(hp, { type: 'number', min: 1, step: 1, max: Number.MAX_SAFE_INTEGER,
      value: item.hp ?? '', placeholder: String(BASE_REPAIR.DEFAULT_HP) });
    hp.onkeydown = event => {
      event.stopPropagation();
      if (event.key === 'Escape') hp.value = item.hp ?? '';
      if (event.key === 'Escape' || event.key === 'Enter') hp.blur();
    };
    hp.onchange = () => {
      if (!hp.validity.valid) {
        hp.value = item.hp ?? '';
        return;
      }
      const prev = this._snapshot();
      item.hp = hp.value ? hp.valueAsNumber : undefined;
      this._commitSnapshot(prev);
    };
    row(t('Station HP'), hp);
  }

  _factoryControls(panel, item) {
    const label = document.createElement('label');
    label.className = 'sel-row';
    label.textContent = t('Production interval (seconds)');
    const input = document.createElement('input');
    Object.assign(input, { type: 'number', min: 1, max: 3600, step: 1, value: item.interval });
    input.onkeydown = event => {
      event.stopPropagation();
      if (event.key === 'Escape') input.value = item.interval;
      if (event.key === 'Escape' || event.key === 'Enter') input.blur();
    };
    input.onchange = () => {
      if (!input.value || !input.validity.valid) {
        input.value = item.interval;
        return;
      }
      const previous = this._snapshot();
      item.interval = input.valueAsNumber;
      this._commitSnapshot(previous);
    };
    label.append(input);
    const choices = document.createElement('fieldset');
    choices.className = 'factory-tanks';
    const legend = document.createElement('legend');
    legend.textContent = t('Tank types');
    choices.append(legend);
    for (const type of ENEMY_TYPES) {
      const option = document.createElement('label');
      const box = document.createElement('input');
      Object.assign(box, { type: 'checkbox', checked: item.tanks.includes(type), value: type });
      box.onchange = () => {
        if (!box.checked && item.tanks.length === 1) {
          box.checked = true;
          this._toast(t('Select at least one tank type.'));
          return;
        }
        const previous = this._snapshot();
        item.tanks = box.checked ? [...item.tanks, type] : item.tanks.filter(tank => tank !== type);
        this._commitSnapshot(previous);
      };
      option.append(box, t(enemyName(type)));
      choices.append(option);
    }
    panel.append(label, choices);
  }

  _renderSelectedPanel() {
    const panel = $('selected-panel');
    const titleEl = $('sel-title');
    const controlsEl = $('sel-controls');
    const p = this.pickedItem;
    if (!panel || !p) {
      panel?.classList.add('hidden');
      return;
    }
    panel.classList.remove('hidden');
    controlsEl.innerHTML = '';

    let title = '';
    if (p.kind === 'entity') title = `${p.layer.label(p.item)} (${p.row}, ${p.col})`;
    else if (this._isRailPieceKind(p.kind)) title = `${this._railPieceSpec(p.kind).label} 3×3 (${p.row}, ${p.col})`;
    else if (p.kind === 'object') title = `${OBJECT_BY_TILE.get(p.tile)?.name || p.tile} (${p.row}, ${p.col})`;
    titleEl.textContent = title;
    if (p.layer?.kind === 'repairStation') this._stationControls(controlsEl, p.item);
    if (p.item?.kind === 'iron_factory') this._factoryControls(controlsEl, p.item);

    if (p.layer?.kind === 'ship') {
      const label = document.createElement('label');
      label.className = 'sel-row';
      label.textContent = t('Ship ID');
      const field = document.createElement('input');
      field.value = p.item.id;
      field.maxLength = 64;
      field.size = 16;
      field.onkeydown = event => {
        event.stopPropagation();
        if (event.key === 'Escape') field.value = p.item.id;
        if (event.key === 'Enter' || event.key === 'Escape') field.blur();
      };
      field.onchange = () => {
        const id = field.value.trim();
        if (!validShipId(id) || this.state.ships.some(s => s !== p.item && s.id === id)) {
          field.value = p.item.id;
          this._toast(t('Invalid or duplicate ship ID.'));
          return;
        }
        field.value = id;
        if (id === p.item.id) return;
        const previous = this._snapshot();
        p.item.id = id;
        this._commitSnapshot(previous);
      };
      label.append(field);
      controlsEl.append(label);
    }

    // Rotation control
    if ((p.kind === 'entity' && p.layer.rotatable && p.layer.kind !== 'repairStation') || p.kind === 'object' || this._isRailPieceKind(p.kind)) {
      const curRot = p.kind === 'object' ? (this.state.objectRotations?.[p.row]?.[p.col] || 0) : (p.item.rotation || 0);
      const rowEl = document.createElement('div');
      rowEl.className = 'sel-row';
      rowEl.innerHTML = `<span>Rotation</span>`;
      const btns = document.createElement('div');
      btns.className = 'sel-btns';
      const ccw = document.createElement('button');
      ccw.textContent = '↺ -90°';
      ccw.onclick = () => this._rotatePickedItem(-90);
      const val = document.createElement('span');
      val.textContent = `${curRot}°`;
      const cw = document.createElement('button');
      cw.textContent = '↻ +90°';
      cw.onclick = () => this._rotatePickedItem(90);
      btns.append(ccw, val, cw);
      rowEl.appendChild(btns);
      controlsEl.appendChild(rowEl);
    }

    // Color swatches for CONTAINER & RAIL_CAR
    if (p.kind === 'object' && (p.tile === TileType.CONTAINER || p.tile === TileType.RAIL_CAR)) {
      const fixed = p.tile === TileType.CONTAINER ? this.viewport.getFixedObjectAt(p.row, p.col, p.tile) : null;
      const curColor = fixed?.colorIndex ?? this.state.tacticalStyles?.[p.row]?.[p.col] ?? -1;
      const rowEl = document.createElement('div');
      rowEl.className = 'sel-row';
      rowEl.innerHTML = `<span>Color</span>`;
      const swatches = document.createElement('div');
      swatches.className = 'swatch-row';
      const colors = ['#b43c28', '#2563eb', '#2e6f40', '#ca8a04'];
      colors.forEach((hex, idx) => {
        const b = document.createElement('button');
        b.className = `swatch-btn${curColor === idx ? ' active' : ''}`;
        b.style.background = hex;
        b.title = `Color ${idx}`;
        b.onclick = () => {
          const prev = this._snapshot();
          if (fixed) {
            fixed.colorIndex = idx;
            const tail = fixed.orientation === 'ew'
              ? { row: fixed.row, col: fixed.col + 1 }
              : { row: fixed.row + 1, col: fixed.col };
            if (this.state.tacticalStyles?.[fixed.row]) this.state.tacticalStyles[fixed.row][fixed.col] = idx;
            if (this.state.tacticalStyles?.[tail.row]) this.state.tacticalStyles[tail.row][tail.col] = idx;
            this.viewport.updateCell(fixed.row, fixed.col, false);
          } else {
            if (this.state.tacticalStyles?.[p.row]) this.state.tacticalStyles[p.row][p.col] = idx;
            this.viewport.updateCell(p.row, p.col, false);
            this.viewport.refreshRailVehicleNeighbors(p.row, p.col);
          }
          this._commitSnapshot(prev);
          this._renderSelectedPanel();
        };
        swatches.appendChild(b);
      });
      rowEl.appendChild(swatches);
      controlsEl.appendChild(rowEl);
    }

    // Prop kind selector
    if (p.kind === 'entity' && p.layer.kind === 'prop') {
      const rowEl = document.createElement('div');
      rowEl.className = 'sel-row';
      rowEl.innerHTML = `<span>Kind</span>`;
      const sel = document.createElement('select');
      for (const k of ['lamp', 'fence', 'car', 'shrub', 'barricade']) {
        const opt = document.createElement('option');
        opt.value = k;
        opt.textContent = k;
        opt.selected = p.item.kind === k;
        sel.appendChild(opt);
      }
      sel.onchange = () => {
        const prev = this._snapshot();
        p.item.kind = sel.value;
        this.viewport.rebuildMarkers();
        this._syncLists();
        this._commitSnapshot(prev);
        this._renderSelectedPanel();
      };
      rowEl.appendChild(sel);
      controlsEl.appendChild(rowEl);
    }

    // Powerup type selector
    if (p.kind === 'entity' && p.layer.kind === 'powerup') {
      const rowEl = document.createElement('div');
      rowEl.className = 'sel-row';
      rowEl.innerHTML = `<span>Crate Type</span>`;
      const sel = document.createElement('select');
      for (const k of ['REPAIR', 'EMP', 'BASE_RESTORE', 'APS', 'MISSILE', 'AMMO']) {
        const opt = document.createElement('option');
        opt.value = k;
        opt.textContent = k;
        opt.selected = p.item.type === k;
        sel.appendChild(opt);
      }
      sel.onchange = () => {
        const prev = this._snapshot();
        p.item.type = sel.value;
        this.viewport.rebuildMarkers();
        this._syncLists();
        this._commitSnapshot(prev);
        this._renderSelectedPanel();
      };
      rowEl.appendChild(sel);
      controlsEl.appendChild(rowEl);
    }

    // Decal size & label text
    if (p.kind === 'entity' && p.layer.kind === 'decal') {
      const sizeRow = document.createElement('div');
      sizeRow.className = 'sel-row';
      sizeRow.innerHTML = `<span>Size</span>`;
      const inp = document.createElement('input');
      inp.type = 'number';
      inp.min = '0.5';
      inp.max = '8';
      inp.step = '0.5';
      inp.value = String(p.item.size || 1);
      inp.style.width = '64px';
      inp.onchange = () => {
        const prev = this._snapshot();
        p.item.size = Math.max(0.5, Math.min(8, Number(inp.value) || 1));
        this.viewport.rebuildDecorations();
        this._syncLists();
        this._commitSnapshot(prev);
      };
      sizeRow.appendChild(inp);
      controlsEl.appendChild(sizeRow);

      if (p.item.kind === 'label') {
        const textRow = document.createElement('div');
        textRow.className = 'sel-row';
        textRow.innerHTML = `<span>Label</span>`;
        const txt = document.createElement('input');
        txt.type = 'text';
        txt.maxLength = 40;
        txt.value = p.item.text || '';
        txt.style.width = '140px';
        txt.onchange = () => {
          const prev = this._snapshot();
          txt.value = cleanText(txt.value).slice(0, 40);
          p.item.text = txt.value || 'SECTOR';
          this.viewport.rebuildDecorations();
          this._syncLists();
          this._commitSnapshot(prev);
        };
        textRow.appendChild(txt);
        controlsEl.appendChild(textRow);
      }
    }

    // Delete button
    const delRow = document.createElement('div');
    delRow.className = 'sel-row';
    const delBtn = document.createElement('button');
    delBtn.className = 'danger-btn';
    delBtn.textContent = 'Delete Element';
    delBtn.onclick = () => this._deletePickedItem();
    delRow.appendChild(delBtn);
    controlsEl.appendChild(delRow);
  }

  _updateCellInspector(cell) {
    this.hoveredCell = cell;
    if (this.activeTool === 'move' && this.moveDrag && cell) {
      this._moveCarriedTo(cell);
    }
    $('cell-overlay').hidden = !cell;
    if (!cell) {
      $('status-coords').textContent = 'Row: —, Col: —';
      $('info-coords').textContent = '—';
      $('info-surface').textContent = '—';
      $('info-object').textContent = '—';
      $('info-rotation').textContent = '—';
      $('info-deco').textContent = '—';
      $('info-extra').textContent = '—';
      return;
    }
    $('status-coords').textContent = `Row: ${cell.row}, Col: ${cell.col}`;
    $('info-coords').textContent = `${cell.row}, ${cell.col}`;
    const s = this.state.surfaceGrid[cell.row][cell.col];
    const o = this.state.objectGrid[cell.row][cell.col];
    $('info-surface').textContent = SURFACE_BY_TILE.get(s)?.name || String(s);
    $('info-object').textContent =
      o === null ? 'None' : OBJECT_BY_TILE.get(o)?.name || String(o);

    const extras = [];
    if (this.state.playerSpawnCell.row === cell.row && this.state.playerSpawnCell.col === cell.col) {
      extras.push('Player Spawn');
    }
    if (this.state.baseCell.row === cell.row && this.state.baseCell.col === cell.col) {
      extras.push('Allied HQ');
    }
    const hitEntity = this._findEntityAt(cell.row, cell.col);
    if (hitEntity) extras.push(hitEntity.layer.label(hitEntity.item));
    extras.push(...this._enemyMarksAt(cell.row, cell.col));
    const railPiece = this._findRailPieceAt(cell.row, cell.col);
    if (railPiece) extras.push(`${this._railPieceSpec(railPiece.kind).label} (3×3)`);

    let rotText = '—';
    if (hitEntity?.layer.rotatable) rotText = `${hitEntity.item.rotation || 0}°`;
    else if (o !== null) rotText = `${this.state.objectRotations?.[cell.row]?.[cell.col] || 0}°`;
    else if (railPiece) rotText = `${railPiece.item.rotation || 0}°`;
    $('info-rotation').textContent = rotText;

    const cellDeco = this._getCellDecorations(cell.row, cell.col);
    const decoParts = [
      ...cellDeco.decals.map((d) => `decal:${d.kind}`),
      ...cellDeco.paths.map((p) => `path:${p.surface}${p.marking && p.marking !== 'none' ? `(${p.marking})` : ''}`),
      ...cellDeco.exclusions.map(() => 'excl'),
    ];
    $('info-deco').textContent = decoParts.length ? decoParts.join(', ') : '—';

    $('info-extra').textContent = extras.length ? extras.join(', ') : '—';
  }

  /** Labels for enemy entrances, opening cells and patrol waypoints on a cell. */
  _enemyMarksAt(row, col) {
    const enemies = this.state.raw?.enemies;
    if (!enemies) return [];
    const at = (cell) => cell.row === row && cell.col === col;
    const marks = (enemies.entrances || []).filter(at).map((gate) => `Entrance: ${gate.id}`);
    for (const group of enemies.encounters || []) {
      (group.patrolRoute || []).forEach((cell, i) => {
        if (at(cell)) marks.push(`Patrol: ${group.id} #${i + 1}`);
      });
      if ((group.initialCells || []).some(at)) marks.push(`Opening: ${group.id}`);
    }
    return marks;
  }

  _syncInspector() {
    $('meta-name').value = this.state.meta.name;
    $('meta-code').value = this.state.meta.code;
    $('meta-subtitle').value = this.state.meta.subtitle;
    $('meta-gamemode').value = this.state.meta.gameMode;
    $('env-theme').value = this.state.environment.theme;
    $('env-fog').value = this.state.environment.fogColor;
    this._syncLists();
    this.wavesPanel.render();
  }

  _syncLists() {
    const trainCountEl = $('train-count');
    const trainListEl = $('train-list');
    if (trainCountEl && trainListEl) {
      const trains = this.state.trains || [];
      trainCountEl.textContent = String(trains.length);
      trainListEl.innerHTML = '';
      trains.forEach((tr, idx) => {
        const row = document.createElement('div');
        row.className = 'list-row';
        row.style.flexWrap = 'wrap';
        row.style.gap = '4px';

        const label = document.createElement('span');
        label.textContent = `#${idx + 1}`;
        row.appendChild(label);

        const armCb = document.createElement('input');
        armCb.type = 'checkbox';
        armCb.checked = Boolean(tr.armored);
        armCb.title = 'Armored Train';
        armCb.onchange = () => {
          const prev = this._snapshot();
          tr.armored = armCb.checked;
          if (tr.armored && !tr.faction) tr.faction = 'enemy';
          this._commitSnapshot(prev);
        };
        const armLbl = document.createElement('label');
        armLbl.style.display = 'inline-flex';
        armLbl.style.alignItems = 'center';
        armLbl.style.gap = '2px';
        armLbl.append(armCb, 'Arm');
        row.appendChild(armLbl);

        const facSel = document.createElement('select');
        for (const f of ['neutral', 'enemy', 'ally']) {
          const opt = document.createElement('option');
          opt.value = f;
          opt.textContent = f;
          facSel.appendChild(opt);
        }
        facSel.value = tr.faction || (tr.armored ? 'enemy' : 'neutral');
        facSel.onchange = () => {
          const prev = this._snapshot();
          tr.faction = facSel.value;
          this._commitSnapshot(prev);
        };
        row.appendChild(facSel);

        const reqCb = document.createElement('input');
        reqCb.type = 'checkbox';
        reqCb.checked = Boolean(tr.requiredForVictory);
        reqCb.title = 'Required for Victory';
        reqCb.onchange = () => {
          const prev = this._snapshot();
          if (reqCb.checked) tr.requiredForVictory = true;
          else delete tr.requiredForVictory;
          this._commitSnapshot(prev);
        };
        const reqLbl = document.createElement('label');
        reqLbl.style.display = 'inline-flex';
        reqLbl.style.alignItems = 'center';
        reqLbl.style.gap = '2px';
        reqLbl.append(reqCb, 'Win');
        row.appendChild(reqLbl);

        const lossCb = document.createElement('input');
        lossCb.type = 'checkbox';
        lossCb.checked = Boolean(tr.defeatOnLoss);
        lossCb.title = 'Defeat on Loss';
        lossCb.onchange = () => {
          const prev = this._snapshot();
          if (lossCb.checked) tr.defeatOnLoss = true;
          else delete tr.defeatOnLoss;
          this._commitSnapshot(prev);
        };
        const lossLbl = document.createElement('label');
        lossLbl.style.display = 'inline-flex';
        lossLbl.style.alignItems = 'center';
        lossLbl.style.gap = '2px';
        lossLbl.append(lossCb, 'Loss');
        row.appendChild(lossLbl);

        const dirSel = document.createElement('select');
        dirSel.title = 'Travel Direction';
        for (const [val, text] of [['', 'dir:auto'], ['1', '+1'], ['-1', '-1']]) {
          const opt = document.createElement('option');
          opt.value = val;
          opt.textContent = text;
          dirSel.appendChild(opt);
        }
        dirSel.value = tr.direction === 1 ? '1' : tr.direction === -1 ? '-1' : '';
        dirSel.onchange = () => {
          const prev = this._snapshot();
          if (dirSel.value === '1' || dirSel.value === '-1') tr.direction = Number(dirSel.value);
          else delete tr.direction;
          this._commitSnapshot(prev);
        };
        row.appendChild(dirSel);

        const distInput = document.createElement('input');
        distInput.type = 'number';
        distInput.step = '1';
        distInput.placeholder = 'startDist';
        distInput.title = 'Initial track distance (optional)';
        distInput.style.width = '64px';
        distInput.value = tr.startDist != null && tr.startDist !== '' ? String(tr.startDist) : '';
        distInput.onchange = () => {
          const prev = this._snapshot();
          const raw = distInput.value.trim();
          const num = Number(raw);
          if (raw !== '' && Number.isFinite(num)) tr.startDist = num;
          else delete tr.startDist;
          this._commitSnapshot(prev);
        };
        row.appendChild(distInput);

        const del = document.createElement('button');
        del.textContent = '×';
        del.onclick = () => {
          const prev = this._snapshot();
          this.state.trains.splice(idx, 1);
          this._syncLists();
          this._commitSnapshot(prev);
        };
        row.appendChild(del);
        trainListEl.appendChild(row);
      });
    }

    $('landmark-count').textContent = String(this.state.landmarks3d.length);
    const lList = $('landmark-list');
    lList.innerHTML = '';
    this.state.landmarks3d.forEach((l, idx) => {
      const row = document.createElement('div');
      row.className = 'list-row';
      row.appendChild(document.createElement('span')).textContent = `${l.kind} (${l.row}, ${l.col})${l.rotation ? ` ${l.rotation}°` : ''}`;
      const actions = document.createElement('span');
      const rotBtn = document.createElement('button');
      rotBtn.textContent = '↻';
      rotBtn.title = 'Rotate 90°';
      rotBtn.onclick = () => {
        const prev = this._snapshot();
        l.rotation = ((l.rotation || 0) + 90) % 360;
        this.viewport.rebuildLandmarks();
        this._syncLists();
        this._commitSnapshot(prev);
      };
      const del = document.createElement('button');
      del.textContent = '×';
      del.onclick = () => {
        const prev = this._snapshot();
        this.state.landmarks3d.splice(idx, 1);
        this.viewport.rebuildLandmarks();
        this._syncLists();
        this._commitSnapshot(prev);
      };
      actions.appendChild(rotBtn);
      actions.appendChild(del);
      row.appendChild(actions);
      lList.appendChild(row);
    });
  }

  async _saveMap() {
    if (this.workshop) return this.workshop.save();
    const revision = this.revision;
    const fileName = this.currentFileName;
    try {
      await saveProjectMap(serializeMapState(this.state), fileName, this.currentMapRelPath);
      if (revision !== this.revision) return;
      this._setDirty(false);
      const railCheck = validateRailroadLayout(this.state);
      if (!railCheck.ok) console.warn('Railroad validation warnings:', railCheck.issues);
      this._toast(t('Map saved') + ' · ' + fileName + (railCheck.ok ? '' : ' ⚠ ' + railCheck.issues.length));
    } catch (error) {
      this._toast(t('Save failed: {error}', { error: error.message }));
    }
  }

  _bindUI() {
    // Tabs
    document.querySelectorAll('.tab-btn').forEach((b) => {
      b.onclick = () => this._setTab(b.dataset.tab);
    });

    // Tools & brush size
    document.querySelectorAll('#tool-buttons button').forEach((b) => {
      b.onclick = () => this._setTool(b.dataset.tool);
    });
    document.querySelectorAll('#brush-sizes button').forEach((b) => {
      b.onclick = () => this._setBrushSize(Number(b.dataset.size));
    });
    const rotBtn = $('btn-placement-rot');
    if (rotBtn) rotBtn.onclick = () => this._cyclePlacementRotation(90);

    const addTrainBtn = $('btn-add-train');
    if (addTrainBtn) {
      addTrainBtn.onclick = () => {
        const prev = this._snapshot();
        this.state.trains ||= [];
        this.state.trains.push({ armored: true, faction: 'enemy' });
        this._syncLists();
        this._commitSnapshot(prev);
      };
    }

    // Map loading
    $('map-select').onchange = async (e) => {
      const url = e.target.value;
      const opt = e.target.selectedOptions[0];
      this._syncCatalogSelection();
      if (!url) return;
      // Saved Workshop maps share this list with the catalog templates.
      if (url.startsWith('id:')) return this.workshop?.open(url.slice(3));
      await this._loadMapUrl(url, opt?.dataset?.filename || 'map.json');
    };

    $('btn-new').onclick = () => {
      if (!this._loadState(parseMapState(createBlankMap()), {
        resetHistory: true,
        fileName: 'custom-map.json',
      })) return;
      this._toast('Created new blank 40×40 map');
    };

    $('btn-import').onclick = () => $('file-input').click();
    $('file-input').onchange = async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const json = JSON.parse(text);
        this._loadState(parseMapState(json), { resetHistory: true, fileName: file.name });
        this._toast(`Imported ${file.name}`);
      } catch (err) {
        this._toast(`Invalid JSON: ${err.message}`);
      }
      e.target.value = '';
    };

    $('btn-save').onclick = () => this._saveMap();
    $('btn-export').onclick = () => {
      downloadJson(serializeMapState(this.state), this.currentFileName);
      this._toast(`Exported ${this.currentFileName}`);
    };

    // Undo / Redo
    $('btn-undo').onclick = () => {
      const prev = this.history.undo(this._snapshot());
      if (prev) this._restoreSnapshot(prev);
    };
    $('btn-redo').onclick = () => {
      const next = this.history.redo(this._snapshot());
      if (next) this._restoreSnapshot(next);
    };

    // View toggles
    $('btn-cam-mode').onclick = () => {
      const top = this.viewport.toggleTopDown();
      $('btn-cam-mode').classList.toggle('active', top);
      $('status-cam').textContent = `Camera: ${top ? 'Top-Down' : 'Isometric'}`;
    };
    $('btn-cam-reset').onclick = () => this.viewport.resetCamera();
    $('btn-toggle-grid').onclick = (e) => {
      const on = e.target.classList.toggle('active');
      this.viewport.setGridVisible(on);
    };
    $('btn-toggle-surface').onclick = (e) => {
      const on = e.target.classList.toggle('active');
      this.viewport.setSurfaceVisible(on);
    };
    $('btn-toggle-objects').onclick = (e) => {
      const on = e.target.classList.toggle('active');
      this.viewport.setObjectsVisible(on);
    };
    $('btn-toggle-patrols').onclick = (e) => {
      const on = e.target.classList.toggle('active');
      this.viewport.setPatrolsVisible(on);
    };

    // Metadata & environment bindings
    const bindMeta = (id, key) => {
      $(id).onchange = (e) => {
        const prev = this._snapshot();
        if (key !== 'gameMode') e.target.value = cleanText(e.target.value);
        this.state.meta[key] = e.target.value;
        this._commitSnapshot(prev);
      };
    };
    bindMeta('meta-name', 'name');
    bindMeta('meta-code', 'code');
    bindMeta('meta-subtitle', 'subtitle');
    bindMeta('meta-gamemode', 'gameMode');

    const bindEnv = (id, key) => {
      $(id).oninput = (e) => {
        this.state.environment[key] = e.target.value;
        this.viewport.applyEnvironment();
        if (key === 'theme') this.viewport.syncBuildings();
        this._setDirty(true);
      };
    };
    bindEnv('env-theme', 'theme');
    bindEnv('env-fog', 'fogColor');

    // Keyboard shortcuts
    window.addEventListener('keydown', (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;

      if (e.code === 'Escape') {
        if (this.moveDrag) this._cancelMove();
        else if (this.pickedItem) this._clearPickedItem();
        return;
      }
      if ((e.code === 'Delete' || e.code === 'Backspace') && this.pickedItem) {
        e.preventDefault();
        this._deletePickedItem();
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        if (this.moveDrag?.kind === 'entity' && this.moveDrag.layer.rotatable) {
          this.moveDrag.item.rotation = ((this.moveDrag.item.rotation || 0) + 90) % 360;
          this.moveDrag.layer.rebuild(this.viewport);
          if (['ship', 'structure', 'repairStation'].includes(this.moveDrag.layer.kind)) this._setupMoveVisual(this.hoveredCell);
          this._syncLists();
          this._toast(`Rotated ${this.moveDrag.layer.label(this.moveDrag.item)} to ${this.moveDrag.item.rotation}°`);
        } else if (this._isRailPieceKind(this.moveDrag?.kind)) {
          const { label } = this._railPieceSpec(this.moveDrag.kind);
          this.moveDrag.item.rotation = ((this.moveDrag.item.rotation || 0) + 90) % 360;
          this.viewport.rebuildRailCurves();
          this._toast(`Rotated ${label} to ${this.moveDrag.item.rotation}°`);
        } else if (this.moveDrag?.kind === 'object') {
          this.moveDrag.rotation = ((this.moveDrag.rotation || 0) + 90) % 360;
          if (this.moveDrag.tile === TileType.CONTAINER || this.moveDrag.tile === TileType.LOCOMOTIVE) {
            const span = this.viewport._movePreviewSpan;
            this.viewport._movePreviewSpan = { rows: span.cols, cols: span.rows };
          }
          this.viewport.updateMovePreviewCell(
            this.hoveredCell?.row ?? this.moveDrag.fromRow,
            this.hoveredCell?.col ?? this.moveDrag.fromCol,
            this.moveDrag.rotation
          );
          this._toast(`Rotated object to ${this.moveDrag.rotation}°`);
        } else if (this.pickedItem) {
          this._rotatePickedItem(e.shiftKey ? -90 : 90);
        } else {
          this._cyclePlacementRotation(e.shiftKey ? -90 : 90);
          this._toast(`Placement angle: ${this.placementRotation}°`);
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.code === 'KeyZ') {
        e.preventDefault();
        if (e.shiftKey) $('btn-redo').click();
        else $('btn-undo').click();
      } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyY') {
        e.preventDefault();
        $('btn-redo').click();
      } else if ((e.ctrlKey || e.metaKey) && e.code === 'KeyS') {
        e.preventDefault();
        this._saveMap();
      } else if (e.code === 'KeyB') {
        this._setTool('brush');
      } else if (e.code === 'KeyM') {
        this._setTool('move');
      } else if (e.code === 'KeyO') {
        this._setTool('rotate');
      } else if (e.code === 'KeyE' && !e.ctrlKey) {
        // Note: E also rotates camera if held; only switch if Shift+E or keep simple: X for eraser
      } else if (e.code === 'KeyX') {
        this._setTool('eraser');
      } else if (e.code === 'KeyI') {
        this._setTool('eyedropper');
      } else if (e.code === 'KeyR') {
        this._setTool('rect');
      } else if (e.code === 'KeyF') {
        this._setTool('fill');
      } else if (e.code === 'KeyT') {
        $('btn-cam-mode').click();
      } else if (e.code === 'KeyG') {
        $('btn-toggle-grid').click();
      } else if (e.code === 'Home') {
        this.viewport.resetCamera();
      } else if (e.code === 'Digit1') {
        this._setBrushSize(1);
      } else if (e.code === 'Digit2') {
        this._setBrushSize(2);
      } else if (e.code === 'Digit3') {
        this._setBrushSize(3);
      }
    });
  }
}

new MapEditorApp();
