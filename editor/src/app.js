/** Main controller for the BATTLE TANK 3D Map Editor. */
import { TileType } from '/public/src/game/terrains/surfaces.js';
import { canPlaceOnSurface } from '/public/src/game/terrains/layers.js';
import { railCurveCells, railTJunctionCells, railTJunctionLeftCells } from '/public/src/game/terrains/terrain-format.js';
import { validateRailroadLayout } from '/public/src/game/terrains/rail-rules.js';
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
  saveJsonWithPicker,
  serializeMapState,
} from './map-io.js';
import { Viewport3D } from './viewport3d.js';

const $ = (id) => document.getElementById(id);

class MapEditorApp {
  constructor() {
    this.history = new HistoryStack(50);
    this.state = parseMapState(createBlankMap());
    this.fileHandle = null;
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

    this._bindUI();
    this._renderPalette();
    this._loadState(this.state, { resetHistory: true, fileName: 'custom-map.json' });
    this._loadCatalog();
    this._loadMapFromQuery();
  }

  /** Loads a map JSON served by the editor's static server (catalog entry or `?map=` path). */
  async _loadMapUrl(url, fileName) {
    try {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const json = await res.json();
      const relPath = url.replace(/^\//, '');
      this._loadState(parseMapState(json), { resetHistory: true, fileName, relPath });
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
      og.label = grp.group;
      for (const item of grp.items) {
        const opt = document.createElement('option');
        opt.value = item.url;
        opt.textContent = item.label;
        opt.dataset.filename = item.fileName;
        og.appendChild(opt);
      }
      select.appendChild(og);
    }
  }

  _snapshot() {
    return JSON.stringify({
      surfaceGrid: this.state.surfaceGrid,
      objectGrid: this.state.objectGrid,
      tacticalStyles: (this.state.tacticalStyles || []).map((row) => Array.from(row)),
      objectRotations: (this.state.objectRotations || []).map((row) => Array.from(row)),
      baseCell: this.state.baseCell,
      playerSpawnCell: this.state.playerSpawnCell,
      powerups: this.state.powerups,
      props: this.state.props || [],
      mines: this.state.mines || [],
      mineSigns: this.state.mineSigns || [],
      railBridges: this.state.railBridges || [],
      fixedObjects: this.state.fixedObjects || [],
      railCurves: this.state.railCurves || [],
      railTJunctions: this.state.railTJunctions || [],
      railTJunctionsLeft: this.state.railTJunctionsLeft || [],
      landmarks3d: this.state.landmarks3d,
      trains: this.state.trains || [],
      decoration: this.state.decoration,
      environment: this.state.environment,
      meta: this.state.meta,
    });
  }

  _applyRestoredState(data) {
    const size = this.state.size;
    if (!Array.isArray(data.surfaceGrid) || data.surfaceGrid.length !== size) {
      this.state.surfaceGrid = data.surfaceGrid;
      this.state.objectGrid = data.objectGrid;
      if (Array.isArray(data.tacticalStyles)) {
        this.state.tacticalStyles = data.tacticalStyles.map((row) => Int8Array.from(row));
      }
      if (Array.isArray(data.objectRotations)) {
        this.state.objectRotations = data.objectRotations.map((row) => Int16Array.from(row));
      }
      this.state.baseCell = data.baseCell;
      this.state.playerSpawnCell = data.playerSpawnCell;
      this.state.powerups = data.powerups;
      this.state.props = data.props || [];
      this.state.mines = data.mines || [];
      this.state.mineSigns = data.mineSigns || [];
      this.state.railBridges = data.railBridges || [];
      this.state.fixedObjects = data.fixedObjects || [];
      this.state.railCurves = data.railCurves || [];
      this.state.railTJunctions = data.railTJunctions || [];
      this.state.railTJunctionsLeft = data.railTJunctionsLeft || [];
      this.state.landmarks3d = data.landmarks3d;
      this.state.trains = data.trains || [];
      this.state.decoration = data.decoration ?? null;
      this.state.environment = data.environment;
      this.state.meta = data.meta;
      this.viewport.setState(this.state);
      this._syncInspector();
      return;
    }

    const prevSurf = this.state.surfaceGrid;
    const prevObj = this.state.objectGrid;
    const prevRot = this.state.objectRotations;
    const prevStyle = this.state.tacticalStyles;
    const prevEnvStr = JSON.stringify(this.state.environment);
    const prevTheme = this.state.environment?.theme;
    const prevDecoStr = JSON.stringify(this.state.decoration ?? null);
    const prevLandmarksStr = JSON.stringify(this.state.landmarks3d || []);
    const prevRailCurves = this.state.railCurves || [];
    const prevRailCurvesStr = JSON.stringify(prevRailCurves);
    const prevRailTJunctions = this.state.railTJunctions || [];
    const prevRailTJunctionsStr = JSON.stringify(prevRailTJunctions);
    const prevRailTJunctionsLeft = this.state.railTJunctionsLeft || [];
    const prevRailTJunctionsLeftStr = JSON.stringify(prevRailTJunctionsLeft);
    const prevRailBridgesStr = JSON.stringify(this.state.railBridges || []);
    const prevMarkersStr = JSON.stringify({
      baseCell: this.state.baseCell,
      playerSpawnCell: this.state.playerSpawnCell,
      powerups: this.state.powerups,
      props: this.state.props || [],
      mines: this.state.mines || [],
      mineSigns: this.state.mineSigns || [],
    });

    this.state.surfaceGrid = data.surfaceGrid;
    this.state.objectGrid = data.objectGrid;
    if (Array.isArray(data.tacticalStyles)) {
      this.state.tacticalStyles = data.tacticalStyles.map((row) => Int8Array.from(row));
    }
    if (Array.isArray(data.objectRotations)) {
      this.state.objectRotations = data.objectRotations.map((row) => Int16Array.from(row));
    }
    this.state.baseCell = data.baseCell;
    this.state.playerSpawnCell = data.playerSpawnCell;
    this.state.powerups = data.powerups;
    this.state.props = data.props || [];
    this.state.mines = data.mines || [];
    this.state.mineSigns = data.mineSigns || [];
    this.state.railBridges = data.railBridges || [];
    this.state.fixedObjects = data.fixedObjects || [];
    this.state.railCurves = data.railCurves || [];
    this.state.railTJunctions = data.railTJunctions || [];
    this.state.railTJunctionsLeft = data.railTJunctionsLeft || [];
    this.state.landmarks3d = data.landmarks3d;
    this.state.trains = data.trains || [];
    this.state.decoration = data.decoration ?? null;
    this.state.environment = data.environment;
    this.state.meta = data.meta;

    const railCurvesChanged =
      prevRailCurvesStr !== JSON.stringify(this.state.railCurves) ||
      prevRailTJunctionsStr !== JSON.stringify(this.state.railTJunctions) ||
      prevRailTJunctionsLeftStr !== JSON.stringify(this.state.railTJunctionsLeft);
    if (railCurvesChanged) {
      this.viewport.rebuildRailCurves();
    }
    const railBridgesChanged = prevRailBridgesStr !== JSON.stringify(this.state.railBridges);
    if (railBridgesChanged) {
      this.viewport.rebuildRailBridges();
    }

    const changedCells = [];
    let touchedBuilding = false;
    let touchedBridge = false;
    let touchedRoadOrRail = false;

    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        const sOld = prevSurf?.[r]?.[c];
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
            oOld === TileType.BRIDGE || oNew === TileType.BRIDGE ||
            sOld === TileType.DEEP_WATER || sNew === TileType.DEEP_WATER
          ) {
            touchedBridge = true;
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
    if (railBridgesChanged) {
      const prevRailBridges = JSON.parse(prevRailBridgesStr || '[]');
      for (const b of [...prevRailBridges, ...(this.state.railBridges || [])]) {
        if (b?.row != null && b?.col != null) {
          this.viewport.updateCell(b.row, b.col, false);
        }
      }
    }
    if (railCurvesChanged) {
      for (const rc of prevRailCurves) this.viewport.refreshRailRegion(rc.row, rc.col);
      for (const rc of this.state.railCurves) this.viewport.refreshRailRegion(rc.row, rc.col);
      for (const rt of prevRailTJunctions) this.viewport.refreshRailRegion(rt.row, rt.col);
      for (const rt of this.state.railTJunctions) this.viewport.refreshRailRegion(rt.row, rt.col);
      for (const rt of prevRailTJunctionsLeft) this.viewport.refreshRailRegion(rt.row, rt.col);
      for (const rt of this.state.railTJunctionsLeft) this.viewport.refreshRailRegion(rt.row, rt.col);
    }
    if (touchedBuilding || prevTheme !== this.state.environment?.theme) {
      this.viewport.syncBuildings();
    }
    if (touchedBridge) {
      this.viewport.rebuildBridges();
    }
    if (changedCells.length > 0) {
      this.viewport.rebuildTurrets();
    }
    if (prevLandmarksStr !== JSON.stringify(this.state.landmarks3d || [])) {
      this.viewport.rebuildLandmarks();
    }
    const nextMarkersStr = JSON.stringify({
      baseCell: this.state.baseCell,
      playerSpawnCell: this.state.playerSpawnCell,
      powerups: this.state.powerups,
      props: this.state.props || [],
      mines: this.state.mines || [],
      mineSigns: this.state.mineSigns || [],
    });
    if (prevMarkersStr !== nextMarkersStr) {
      this.viewport.rebuildMarkers();
    }
    const envChanged = prevEnvStr !== JSON.stringify(this.state.environment);
    if (envChanged) {
      this.viewport.applyEnvironment(false);
    }
    if (envChanged || prevDecoStr !== JSON.stringify(this.state.decoration ?? null)) {
      this.viewport.rebuildDecorations();
    }

    this._syncInspector();
  }

  _restoreSnapshot(jsonStr) {
    this._applyRestoredState(JSON.parse(jsonStr));
    this._setDirty(true);
    this._updateUndoRedoButtons();
  }

  _commitSnapshot(prevSnapshot) {
    if (!prevSnapshot) return;
    this.history.push(prevSnapshot);
    this._setDirty(true);
    this._updateUndoRedoButtons();
  }

  _loadState(newState, { resetHistory = false, fileName = 'map.json', handle = null, relPath = null } = {}) {
    this.state = newState;
    this.currentFileName = fileName;
    this.currentMapRelPath = relPath;
    this.fileHandle = handle;
    if (resetHistory) this.history.clear();
    this.viewport.setState(this.state);
    this._syncInspector();
    this._setDirty(false);
    this._updateUndoRedoButtons();
  }

  _setDirty(val) {
    this.dirty = val;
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
      if (this.activeTab === 'landmarks') {
        const list = this.state.landmarks3d;
        const idx = list.findIndex((l) => l.row === r && l.col === c);
        if (idx < 0) return false;
        list.splice(idx, 1);
        return true;
      }
      const props = this.state.props || [];
      const pIdx = props.findIndex((p) => p.row === r && p.col === c);
      if (pIdx >= 0) {
        props.splice(pIdx, 1);
        this._erasedProp = true;
        return true;
      }
      const mine = this._mineMarkerAt(r, c);
      if (mine) {
        mine.list.splice(mine.idx, 1);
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
        for (let mine = this._mineMarkerAt(r, c); mine; mine = this._mineMarkerAt(r, c)) {
          mine.list.splice(mine.idx, 1);
          removedProp = true;
        }
        if (removedProp) this._erasedProp = true;
        const removedObj = prevObj != null ? this._clearObjectCell(r, c, updateNeighbors) : false;
        return removedProp || removedObj;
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
      const placeR =
        this.selectedDecoration === 'helipad' ? Math.min(r, size - 2) + 0.5 : r;
      const placeC =
        this.selectedDecoration === 'helipad' ? Math.min(c, size - 2) + 0.5 : c;
      const decoSize = this.selectedDecoration === 'helipad' ? 2 : 1;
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
      this.selectedDecoration === 'helipad'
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

  /** Palette entries stored as point markers instead of object-grid tiles. */
  _isMarkerObject(tile) {
    return (
      tile === 'baseCell' ||
      tile === 'mine' ||
      tile === 'mine_sign' ||
      (typeof tile === 'string' && tile.startsWith('prop:'))
    );
  }

  /** Mine or mine warning sign on a cell (point markers saved in the map's mine groups). */
  _mineMarkerAt(row, col) {
    const groups = [
      ['mine', 'Land Mine', this.state.mines],
      ['mineSign', 'Mine Warning Sign', this.state.mineSigns],
    ];
    for (const [kind, label, list] of groups) {
      const idx = (list || []).findIndex((m) => m.row === row && m.col === col);
      if (idx >= 0) return { kind, label, list, idx, item: list[idx] };
    }
    return null;
  }

  _startMoveAt(cell) {
    if (this.brushSize > 1) {
      this._startRegionMoveAt(cell);
      return;
    }
    const { row, col } = cell;

    // 1. Landmark (anchor cell)
    const lm = this.state.landmarks3d.find((l) => l.row === row && l.col === col);
    if (lm) {
      this.moveDrag = {
        kind: 'landmark',
        item: lm,
        fromRow: row,
        fromCol: col,
        originRotation: lm.rotation || 0,
        snapshot: this._snapshot(),
      };
      this._toast(`Moving landmark ${lm.kind}`);
      return;
    }

    // 2. Crushable prop
    const pr = (this.state.props || []).find((p) => p.row === row && p.col === col);
    if (pr) {
      this.moveDrag = {
        kind: 'prop',
        item: pr,
        fromRow: row,
        fromCol: col,
        originRotation: pr.rotation || 0,
        snapshot: this._snapshot(),
      };
      this._toast(`Moving prop ${pr.kind}`);
      return;
    }

    // 2.2 Mine / mine warning sign
    const mine = this._mineMarkerAt(row, col);
    if (mine) {
      this.moveDrag = {
        kind: mine.kind,
        item: mine.item,
        fromRow: row,
        fromCol: col,
        snapshot: this._snapshot(),
      };
      this._toast(`Moving ${mine.label}`);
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

    // 6. Ground layer: decorations together with surface
    const decos = (this.state.decoration?.landmarks || []).filter((d) => d.row === row && d.col === col);
    const surf = this.state.surfaceGrid[row][col];
    const hasSurf = surf !== TileType.EMPTY;
    if (decos.length > 0 || hasSurf) {
      const parts = [];
      if (decos.length > 0) parts.push(decos.length === 1 ? decos[0].kind : `${decos.length} decorations`);
      if (hasSurf) parts.push(SURFACE_BY_TILE.get(surf)?.name || 'surface');
      this.moveDrag = {
        kind: 'ground',
        decorations: decos.map((item) => ({ item, originRow: item.row, originCol: item.col })),
        surface: hasSurf ? surf : null,
        fromRow: row,
        fromCol: col,
        snapshot: this._snapshot(),
      };
      this._toast(`Moving ${parts.join(' + ')}`);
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

    let landmarks = [];
    let decorations = [];
    let powerups = [];
    const inBoxEntries = (list) =>
      (list || [])
        .filter((m) => inBox(m.row, m.col))
        .map((item) => ({ item, originRow: item.row, originCol: item.col }));
    const mines = [...inBoxEntries(this.state.mines), ...inBoxEntries(this.state.mineSigns)];
    let playerSpawn = null;
    let baseCell = null;
    const surfaces = [];

    if (objects.length === 0) {
      landmarks = this.state.landmarks3d
        .filter((l) => inBox(l.row, l.col))
        .map((item) => ({ item, originRow: item.row, originCol: item.col }));
      decorations = (this.state.decoration?.landmarks || [])
        .filter((d) => inBox(d.row, d.col))
        .map((item) => ({ item, originRow: item.row, originCol: item.col }));
      powerups = this.state.powerups
        .filter((p) => inBox(p.row, p.col))
        .map((item) => ({ item, originRow: item.row, originCol: item.col }));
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
      landmarks.length +
      decorations.length +
      powerups.length +
      mines.length +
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
      landmarks,
      decorations,
      powerups,
      mines,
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
    for (const entry of drag.landmarks) {
      entry.item.row = clamp(entry.originRow + dRow, size - 1);
      entry.item.col = clamp(entry.originCol + dCol, size - 1);
    }
    if (drag.landmarks.length) this.viewport.rebuildLandmarks();

    for (const entry of drag.decorations) {
      entry.item.row = clamp(entry.originRow + dRow, size - 1);
      entry.item.col = clamp(entry.originCol + dCol, size - 1);
    }
    if (drag.decorations.length) this.viewport.rebuildDecorations();

    for (const entry of [...drag.powerups, ...drag.mines]) {
      entry.item.row = clamp(entry.originRow + dRow, size - 1);
      entry.item.col = clamp(entry.originCol + dCol, size - 1);
    }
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
    if (drag.powerups.length || drag.mines.length || drag.playerSpawn || drag.baseCell) {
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
    if (drag.kind === 'landmark') {
      drag.item.row = cell.row;
      drag.item.col = cell.col;
      this.viewport.rebuildLandmarks();
      this.viewport.updateMovePreviewCell(cell.row, cell.col);
    } else if (drag.kind === 'prop' || drag.kind === 'mine' || drag.kind === 'mineSign') {
      drag.item.row = cell.row;
      drag.item.col = cell.col;
      this.viewport.rebuildMarkers();
      this.viewport.updateMovePreviewCell(cell.row, cell.col);
    } else if (this._isRailPieceKind(drag.kind)) {
      const size = this.state.size;
      drag.item.row = Math.max(0, Math.min(size - 3, cell.row - drag.rowOffset));
      drag.item.col = Math.max(0, Math.min(size - 3, cell.col - drag.colOffset));
      this.viewport.rebuildRailCurves();
      this.viewport.updateMovePreviewCell(drag.item.row, drag.item.col);
    } else if (drag.kind === 'powerup') {
      drag.item.row = cell.row;
      drag.item.col = cell.col;
      this.viewport.rebuildMarkers();
      this.viewport.updateMovePreviewCell(cell.row, cell.col);
    } else if (drag.kind === 'playerSpawn') {
      this.state.playerSpawnCell = { row: cell.row, col: cell.col };
      this.viewport.rebuildMarkers();
      this.viewport.updateMovePreviewCell(cell.row, cell.col);
    } else if (drag.kind === 'baseCell') {
      this.state.baseCell = { row: cell.row, col: Math.min(cell.col, this.state.size - 2) };
      this.viewport.rebuildMarkers();
      this.viewport.updateMovePreviewCell(this.state.baseCell.row, this.state.baseCell.col);
    } else if (drag.kind === 'object') {
      this.viewport.updateMovePreviewCell(cell.row, cell.col, drag.rotation || 0);
    } else if (drag.kind === 'ground') {
      if (drag.decorations.length > 0) {
        for (const entry of drag.decorations) {
          entry.item.row = cell.row;
          entry.item.col = cell.col;
        }
        this.viewport.rebuildDecorations();
      }
      this.viewport.updateMovePreviewCell(cell.row, cell.col);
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
      if (drag.landmarks.length || drag.decorations.length || drag.powerups.length || drag.playerSpawn || drag.baseCell) {
        this._syncLists();
      }
      this._commitSnapshot(drag.snapshot);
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
          this._applyRestoredState(JSON.parse(drag.snapshot));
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

    if (drag.kind === 'ground' && cell) {
      if (drag.decorations.length > 0) {
        for (const entry of drag.decorations) {
          entry.item.row = cell.row;
          entry.item.col = cell.col;
        }
        this.viewport.rebuildDecorations();
        this._syncLists();
      }
      if (drag.surface !== null) {
        this.state.surfaceGrid[drag.fromRow][drag.fromCol] = TileType.EMPTY;
        this.state.surfaceGrid[cell.row][cell.col] = drag.surface;
        this.viewport.updateCell(drag.fromRow, drag.fromCol, false);
        this.viewport.refreshRoadNeighbors(drag.fromRow, drag.fromCol);
        this.viewport.updateCell(cell.row, cell.col, false);
        this.viewport.refreshRoadNeighbors(cell.row, cell.col);
        this.viewport.rebuildBridges();
      }
    } else {
      this._syncLists();
    }
    this._commitSnapshot(drag.snapshot);
    if (cell) this._toast(`Moved to (${cell.row}, ${cell.col})`);
  }

  _cancelMove() {
    if (!this.moveDrag) return;
    const snap = this.moveDrag.snapshot;
    this.moveDrag = null;
    this.viewport.clearMovePreview();
    if (snap) {
      this._applyRestoredState(JSON.parse(snap));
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
      label = `Object: ${o?.name} (${o?.char})`;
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
    const lm = this.state.landmarks3d.find((l) => l.row === row && l.col === col);
    if (lm) {
      this.pickedItem = { kind: 'landmark', row, col, item: lm };
      this.viewport.setSelectionHighlight(row, col, 1, 1, 0x06b6d4);
      this._renderSelectedPanel();
      return;
    }
    const pr = (this.state.props || []).find((p) => p.row === row && p.col === col);
    if (pr) {
      this.pickedItem = { kind: 'prop', row, col, item: pr };
      this.viewport.setSelectionHighlight(row, col, 1, 1, 0x06b6d4);
      this._renderSelectedPanel();
      return;
    }
    const mine = this._mineMarkerAt(row, col);
    if (mine) {
      this.pickedItem = { kind: mine.kind, row, col, item: mine.item };
      this.viewport.setSelectionHighlight(row, col, 1, 1, 0x06b6d4);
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
    const pw = this.state.powerups.find((p) => p.row === row && p.col === col);
    if (pw) {
      this.pickedItem = { kind: 'powerup', row, col, item: pw };
      this.viewport.setSelectionHighlight(row, col, 1, 1, 0x06b6d4);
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
    const deco = (this.state.decoration?.landmarks || []).find((d) => d.row === row && d.col === col);
    if (deco) {
      this.pickedItem = { kind: 'decal', row, col, item: deco };
      this.viewport.setSelectionHighlight(row, col, 1, 1, 0x06b6d4);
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
    if (p.kind === 'landmark') {
      p.item.rotation = step(p.item.rotation);
      this.viewport.rebuildLandmarks();
      this._syncLists();
    } else if (p.kind === 'prop' || p.kind === 'mineSign') {
      const next = step(p.item.rotation);
      if (next) p.item.rotation = next;
      else delete p.item.rotation;
      this.viewport.rebuildMarkers();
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
    } else if (p.kind === 'decal') {
      const next = step(p.item.rotation);
      if (next) p.item.rotation = next;
      else delete p.item.rotation;
      this.viewport.rebuildDecorations();
      this._syncLists();
    } else {
      return;
    }
    this._commitSnapshot(prev);
    this._renderSelectedPanel();
  }

  _deletePickedItem() {
    const p = this.pickedItem;
    if (!p) return;
    const prev = this._snapshot();
    if (p.kind === 'landmark') {
      const idx = this.state.landmarks3d.indexOf(p.item);
      if (idx >= 0) this.state.landmarks3d.splice(idx, 1);
      this.viewport.rebuildLandmarks();
    } else if (p.kind === 'prop') {
      const idx = (this.state.props || []).indexOf(p.item);
      if (idx >= 0) this.state.props.splice(idx, 1);
      this.viewport.rebuildMarkers();
    } else if (p.kind === 'mine' || p.kind === 'mineSign') {
      const list = this.state[p.kind === 'mine' ? 'mines' : 'mineSigns'] || [];
      const idx = list.indexOf(p.item);
      if (idx >= 0) list.splice(idx, 1);
      this.viewport.rebuildMarkers();
    } else if (this._isRailPieceKind(p.kind)) {
      const { key } = this._railPieceSpec(p.kind);
      const idx = (this.state[key] || []).indexOf(p.item);
      if (idx >= 0) this.state[key].splice(idx, 1);
      this._syncRailPieceSurface(p.kind, p.item, false);
      this.viewport.rebuildRailCurves();
      this.viewport.refreshRailRegion(p.item.row, p.item.col);
    } else if (p.kind === 'powerup') {
      const idx = this.state.powerups.indexOf(p.item);
      if (idx >= 0) this.state.powerups.splice(idx, 1);
      this.viewport.rebuildMarkers();
    } else if (p.kind === 'object') {
      this._clearObjectCell(p.row, p.col, true);
    } else if (p.kind === 'decal') {
      const list = this.state.decoration?.landmarks || [];
      const idx = list.indexOf(p.item);
      if (idx >= 0) list.splice(idx, 1);
      this.viewport.rebuildDecorations();
    }
    this._syncLists();
    this._commitSnapshot(prev);
    this._clearPickedItem();
    this._toast('Deleted element');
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
    if (p.kind === 'landmark') title = `Landmark: ${p.item.kind} (${p.row}, ${p.col})`;
    else if (p.kind === 'prop') title = `Prop: ${p.item.kind} (${p.row}, ${p.col})`;
    else if (this._isRailPieceKind(p.kind)) title = `${this._railPieceSpec(p.kind).label} 3×3 (${p.row}, ${p.col})`;
    else if (p.kind === 'powerup') title = `Crate: ${p.item.type} (${p.row}, ${p.col})`;
    else if (p.kind === 'mine') title = `Land Mine (${p.row}, ${p.col})`;
    else if (p.kind === 'mineSign') title = `Mine Warning Sign (${p.row}, ${p.col})`;
    else if (p.kind === 'object') title = `${OBJECT_BY_TILE.get(p.tile)?.name || p.tile} (${p.row}, ${p.col})`;
    else if (p.kind === 'decal') title = `Decal: ${p.item.kind} (${p.row}, ${p.col})`;
    titleEl.textContent = title;

    // Rotation control
    if (['landmark', 'prop', 'mineSign', 'object', 'decal'].includes(p.kind) || this._isRailPieceKind(p.kind)) {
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
    if (p.kind === 'prop') {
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
    if (p.kind === 'powerup') {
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
    if (p.kind === 'decal') {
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
          p.item.text = txt.value.slice(0, 40) || 'SECTOR';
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
    const pw = this.state.powerups.find((p) => p.row === cell.row && p.col === cell.col);
    if (pw) extras.push(`Crate: ${pw.type}`);
    const pr = (this.state.props || []).find((p) => p.row === cell.row && p.col === cell.col);
    if (pr) extras.push(`Prop: ${pr.kind}`);
    const mine = this._mineMarkerAt(cell.row, cell.col);
    if (mine) extras.push(mine.label);
    const lm = this.state.landmarks3d.find((l) => l.row === cell.row && l.col === cell.col);
    if (lm) extras.push(`Landmark: ${lm.kind}`);
    const railPiece = this._findRailPieceAt(cell.row, cell.col);
    if (railPiece) extras.push(`${this._railPieceSpec(railPiece.kind).label} (3×3)`);
    const deco = (this.state.decoration?.landmarks || []).find((d) => d.row === cell.row && d.col === cell.col);

    let rotText = '—';
    if (lm) rotText = `${lm.rotation || 0}°`;
    else if (pr) rotText = `${pr.rotation || 0}°`;
    else if (mine?.kind === 'mineSign') rotText = `${mine.item.rotation || 0}°`;
    else if (o !== null) rotText = `${this.state.objectRotations?.[cell.row]?.[cell.col] || 0}°`;
    else if (railPiece) rotText = `${railPiece.item.rotation || 0}°`;
    else if (deco) rotText = `${deco.rotation || 0}°`;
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

  _syncInspector() {
    $('meta-name').value = this.state.meta.name;
    $('meta-code').value = this.state.meta.code;
    $('meta-subtitle').value = this.state.meta.subtitle;
    $('meta-gamemode').value = this.state.meta.gameMode;
    $('env-theme').value = this.state.environment.theme;
    $('env-tint').value = this.state.environment.tint;
    $('env-fog').value = this.state.environment.fogColor;
    $('env-ground').value = this.state.environment.groundColor;
    this._syncLists();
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
      row.innerHTML = `<span>${l.kind} (${l.row}, ${l.col})${l.rotation ? ` ${l.rotation}°` : ''}</span>`;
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

    const decos = this.state.decoration?.landmarks || [];
    const paths = this.state.decoration?.paths || [];
    const exclusions = this.state.decoration?.exclusions || [];
    $('deco-count').textContent = String(decos.length + paths.length + exclusions.length);
    const dList = $('deco-list');
    dList.innerHTML = '';
    decos.forEach((d, idx) => {
      const row = document.createElement('div');
      row.className = 'list-row';
      row.innerHTML = `<span>[decal] ${d.kind} (${d.row}, ${d.col})${d.rotation ? ` ${d.rotation}°` : ''}</span>`;
      const actions = document.createElement('span');
      const rotBtn = document.createElement('button');
      rotBtn.textContent = '↻';
      rotBtn.title = 'Rotate 90°';
      rotBtn.onclick = () => {
        const prev = this._snapshot();
        const next = ((d.rotation || 0) + 90) % 360;
        if (next) d.rotation = next;
        else delete d.rotation;
        this.viewport.rebuildDecorations();
        this._syncLists();
        this._commitSnapshot(prev);
      };
      const del = document.createElement('button');
      del.textContent = '×';
      del.onclick = () => {
        const prev = this._snapshot();
        decos.splice(idx, 1);
        this.viewport.rebuildDecorations();
        this._syncLists();
        this._commitSnapshot(prev);
      };
      actions.appendChild(rotBtn);
      actions.appendChild(del);
      row.appendChild(actions);
      dList.appendChild(row);
    });
    paths.forEach((p, idx) => {
      const row = document.createElement('div');
      row.className = 'list-row';
      row.innerHTML = `<span>[path] ${p.surface}/${p.marking || 'none'} (${p.points?.length || 0}pt)</span>`;
      const del = document.createElement('button');
      del.textContent = '×';
      del.onclick = () => {
        const prev = this._snapshot();
        paths.splice(idx, 1);
        this.viewport.rebuildDecorations();
        this._syncLists();
        this._commitSnapshot(prev);
      };
      row.appendChild(del);
      dList.appendChild(row);
    });
    exclusions.forEach((ex, idx) => {
      const row = document.createElement('div');
      row.className = 'list-row';
      row.innerHTML = `<span>[excl] [${(ex.bounds || []).join(',')}]</span>`;
      const del = document.createElement('button');
      del.textContent = '×';
      del.onclick = () => {
        const prev = this._snapshot();
        exclusions.splice(idx, 1);
        this.viewport.rebuildDecorations();
        this._syncLists();
        this._commitSnapshot(prev);
      };
      row.appendChild(del);
      dList.appendChild(row);
    });
  }

  async _saveMap() {
    try {
      const jsonText = serializeMapState(this.state);
      const res = await saveJsonWithPicker(
        jsonText,
        this.currentFileName,
        this.fileHandle,
        this.currentMapRelPath
      );
      if (res.handle) this.fileHandle = res.handle;
      this._setDirty(false);
      if (res.fallbackError) {
        this._toast(`Direct save failed (${res.fallbackError}); downloaded ${this.currentFileName}`);
      } else {
        const railCheck = validateRailroadLayout(this.state);
        if (!railCheck.ok) {
          console.warn('Railroad validation warnings:', railCheck.issues);
          this._toast(
            `Saved ${this.currentFileName} (⚠ ${railCheck.issues.length} railroad warning(s): ${railCheck.issues[0].message})`
          );
        } else {
          this._toast(res.method === 'fs' ? `Saved ${this.currentFileName}` : `Downloaded ${this.currentFileName}`);
        }
      }
    } catch (err) {
      if (err?.name !== 'AbortError') {
        this._toast(`Save failed: ${err.message}`);
      }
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
      if (!url) return;
      const opt = e.target.selectedOptions[0];
      await this._loadMapUrl(url, opt?.dataset?.filename || 'map.json');
    };

    $('btn-new').onclick = () => {
      this._loadState(parseMapState(createBlankMap()), {
        resetHistory: true,
        fileName: 'custom-map.json',
      });
      $('map-select').value = '';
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

    // Metadata & environment bindings
    const bindMeta = (id, key) => {
      $(id).onchange = (e) => {
        const prev = this._snapshot();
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
    bindEnv('env-tint', 'tint');
    bindEnv('env-fog', 'fogColor');
    bindEnv('env-ground', 'groundColor');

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
        if (this.moveDrag?.kind === 'landmark') {
          this.moveDrag.item.rotation = ((this.moveDrag.item.rotation || 0) + 90) % 360;
          this.viewport.rebuildLandmarks();
          this._syncLists();
          this._toast(`Rotated ${this.moveDrag.item.kind} to ${this.moveDrag.item.rotation}°`);
        } else if (this.moveDrag?.kind === 'prop') {
          this.moveDrag.item.rotation = ((this.moveDrag.item.rotation || 0) + 90) % 360;
          this.viewport.rebuildMarkers();
          this._syncLists();
          this._toast(`Rotated prop ${this.moveDrag.item.kind} to ${this.moveDrag.item.rotation}°`);
        } else if (this.moveDrag?.kind === 'mineSign') {
          this.moveDrag.item.rotation = ((this.moveDrag.item.rotation || 0) + 90) % 360;
          this.viewport.rebuildMarkers();
          this._toast(`Rotated mine sign to ${this.moveDrag.item.rotation}°`);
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
