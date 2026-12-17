/** Three.js 3D Isometric / Top-Down Map Editor Viewport. */
import * as THREE from 'three';
import { createStationPreview } from '../../src/game/render/repair-stations.js';
import { TileType } from '../../src/game/terrains/surfaces.js';
import { railCurveCells, railTJunctionCells, railTJunctionLeftCells } from '../../src/game/terrains/terrain-format.js';
import { ModelFactory, computeGravelRoadMask, computeRoadCellMasks, withRailCrossings } from '../../src/game/render/models.js';
import { landmarkFootprintCenter } from '../../src/game/terrains/landmarks.js';
import { shipCenter } from '../../src/game/vehicles/ships.js';
import { worldObjectFootprintCenter } from '../../src/game/terrains/world-objects.js';
import { computeBuildingLayout } from './building-layout.js';
import { computeBridgeLayout } from './bridge-layout.js';
import { BUILDING_MAX_HP } from '../../src/game/terrains/building-models.js';
import { normalizeDecoration } from '../../src/game/render/decoration.js';
import { createUrbanGroundTexture } from '../../src/game/terrains/urban-ground.js';
import { applyGroundSurfaceFinish } from '../../src/game/terrains/ground-finish.js';
import { createGroundSplatAtlas, GroundSplatMap } from '../../src/game/terrains/ground-splat.js';
import { GRID_SIZE, TILE_SIZE } from './catalog.js';

export function gridToWorld(row, col, size = GRID_SIZE) {
  return {
    x: (col - (size - 1) / 2) * TILE_SIZE,
    z: (row - (size - 1) / 2) * TILE_SIZE,
  };
}

export function worldToGrid(x, z, size = GRID_SIZE) {
  const col = Math.round(x / TILE_SIZE + (size - 1) / 2);
  const row = Math.round(z / TILE_SIZE + (size - 1) / 2);
  if (row < 0 || row >= size || col < 0 || col >= size) return null;
  return { row, col };
}

// One colour per enemy encounter group, in the order the map lists them.
const PATROL_COLORS = [0xf43f5e, 0xf59e0b, 0x22d3ee, 0xa3e635, 0xc084fc, 0xfb923c, 0x38bdf8, 0xf472b6];

export class Viewport3D {
  constructor(container, callbacks = {}) {
    this.container = container;
    this.callbacks = callbacks;
    this.state = null;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#18212a');

    const w = container.clientWidth || 800;
    const h = container.clientHeight || 600;
    this.camera = new THREE.PerspectiveCamera(45, w / h, 0.5, 400);

    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    container.appendChild(this.renderer.domElement);

    // Lighting
    this.ambientLight = new THREE.AmbientLight(0xffffff, 0.75);
    this.scene.add(this.ambientLight);

    this.dirLight = new THREE.DirectionalLight(0xfff6e5, 1.35);
    this.dirLight.position.set(35, 65, 30);
    this.scene.add(this.dirLight);

    // ModelFactory from the game (reuses Blender GLBs & procedural fallbacks)
    this.modelFactory = new ModelFactory(this.renderer, false);
    this.modelFactory.onBrickModelsReady = () => this.rebuildAll();
    this.modelFactory.onConcreteModelsReady = () => this.rebuildAll();
    this.modelFactory.onBuildingModelsReady = () => this.rebuildAll();
    // Map loading can finish before the tree, prop, HQ and train templates.
    const { propModelsPromise, hqModelsPromise, tacticalModelsPromise } = this.modelFactory;
    Promise.all([propModelsPromise, hqModelsPromise, tacticalModelsPromise]).then(() => {
      if (this.state) this.rebuildAll();
    });

    // Scene layers
    const arenaSpan = GRID_SIZE * TILE_SIZE;
    const groundGeo = new THREE.PlaneGeometry(arenaSpan, arenaSpan);
    groundGeo.rotateX(-Math.PI / 2);
    this.groundSplatAtlas = createGroundSplatAtlas();
    this.groundSplatMap = new GroundSplatMap(GRID_SIZE);
    this.groundMat = applyGroundSurfaceFinish(
      new THREE.MeshStandardMaterial({ color: 0x687478, roughness: 0.92, metalness: 0.05 }),
      {
        splatAtlas: this.groundSplatAtlas,
        splatA: this.groundSplatMap.splatA,
        splatB: this.groundSplatMap.splatB,
        arenaSpan,
        patternSpan: TILE_SIZE * 4,
        gridSize: GRID_SIZE,
      }
    );
    this.groundMesh = new THREE.Mesh(groundGeo, this.groundMat);
    this.groundMesh.position.y = -0.02;
    this.scene.add(this.groundMesh);

    this.gridHelper = new THREE.GridHelper(arenaSpan, GRID_SIZE, 0x38bdf8, 0x334155);
    this.gridHelper.position.y = 0.02;
    this.gridHelper.material.opacity = 0.35;
    this.gridHelper.material.transparent = true;
    this.scene.add(this.gridHelper);

    this.surfaceGroup = new THREE.Group();
    this.railCurveGroup = new THREE.Group();
    this.objectGroup = new THREE.Group();
    this.bridgeGroup = new THREE.Group();
    this.railBridgeGroup = new THREE.Group();
    this.turretGroup = new THREE.Group();
    this.markerGroup = new THREE.Group();
    this.shipGroup = new THREE.Group();
    this.landmarkGroup = new THREE.Group();
    this.decoGroup = new THREE.Group();
    this.patrolGroup = new THREE.Group();
    this.patrolGroup.visible = false;
    this.scene.add(
      this.patrolGroup,
      this.surfaceGroup,
      this.railCurveGroup,
      this.objectGroup,
      this.bridgeGroup,
      this.railBridgeGroup,
      this.turretGroup,
      this.markerGroup,
      this.shipGroup,
      this.landmarkGroup,
      this.decoGroup
    );
    this._hiddenTurretBaseCells = [];
    this.railCurveCellSet = new Set();

    this.surfaceCells = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(null));
    this.objectCells = Array.from({ length: GRID_SIZE }, () => Array(GRID_SIZE).fill(null));
    this.buildingLayout = new Map();
    this.urbanGroundTexture = null;

    // Shared flat materials for water/ice/fallback
    this.waterGeo = new THREE.PlaneGeometry(TILE_SIZE, TILE_SIZE);
    this.waterGeo.rotateX(-Math.PI / 2);
    this.waterMat = new THREE.MeshStandardMaterial({ color: 0x0284c7, roughness: 0.25, metalness: 0.15 });
    this.iceMat = new THREE.MeshStandardMaterial({ color: 0xbae6fd, roughness: 0.15, metalness: 0.1 });

    // Hover cursor mesh
    const cursorGeo = new THREE.PlaneGeometry(TILE_SIZE, TILE_SIZE);
    cursorGeo.rotateX(-Math.PI / 2);
    const cursorMat = new THREE.MeshBasicMaterial({
      color: 0xf59e0b,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
    });
    this.cursorMesh = new THREE.Mesh(cursorGeo, cursorMat);
    this.cursorMesh.position.y = 0.05;
    this.cursorMesh.renderOrder = 10;
    this.cursorMesh.visible = false;

    this.placementRotation = 0;
    const arrowShape = new THREE.Shape();
    arrowShape.moveTo(0, -TILE_SIZE * 0.44);
    arrowShape.lineTo(-TILE_SIZE * 0.16, -TILE_SIZE * 0.22);
    arrowShape.lineTo(TILE_SIZE * 0.16, -TILE_SIZE * 0.22);
    arrowShape.closePath();
    const arrowGeo = new THREE.ShapeGeometry(arrowShape);
    arrowGeo.rotateX(-Math.PI / 2);
    const arrowMat = new THREE.MeshBasicMaterial({
      color: 0x38bdf8,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    this.cursorArrow = new THREE.Mesh(arrowGeo, arrowMat);
    this.cursorArrow.position.y = 0.02;
    this.cursorMesh.add(this.cursorArrow);

    this.scene.add(this.cursorMesh);

    // Selection & Move highlight frame
    const selGeo = new THREE.PlaneGeometry(TILE_SIZE, TILE_SIZE);
    selGeo.rotateX(-Math.PI / 2);
    this.selectionMat = new THREE.MeshBasicMaterial({
      color: 0x06b6d4,
      transparent: true,
      opacity: 0.42,
      depthWrite: false,
    });
    this.selectionBox = new THREE.Mesh(selGeo, this.selectionMat);
    const selEdges = new THREE.LineSegments(
      new THREE.EdgesGeometry(new THREE.BoxGeometry(TILE_SIZE, 0.08, TILE_SIZE)),
      new THREE.LineBasicMaterial({ color: 0xffffff })
    );
    this.selectionBox.add(selEdges);
    this.selectionBox.position.y = 0.09;
    this.selectionBox.renderOrder = 11;
    this.selectionBox.visible = false;
    this.scene.add(this.selectionBox);

    // Ghost / carried mesh preview for 2-click Move
    this.movePreviewGroup = new THREE.Group();
    this.movePreviewGroup.visible = false;
    this.scene.add(this.movePreviewGroup);
    this._movePreviewSpan = { rows: 1, cols: 1 };

    // Camera orbit/pan state
    this.camTarget = new THREE.Vector3(0, 0, 0);
    this.camDistance = 76;
    this.camAzimuth = 0; // 0 = looking from +Z toward -Z (North is up)
    this.camPolar = 0.72;
    this.isTopDown = false;
    this.savedIsoPolar = 0.72;

    this.keysDown = new Set();
    this.dragMode = null; // 'paint' | 'pan' | 'orbit'
    this.lastPointer = { x: 0, y: 0 };
    this._lastHoverKey = null;
    this._lastDragKey = null;
    this.brushSize = 1;
    this.brushFootprint = { width: 1, height: 1 };

    this.raycaster = new THREE.Raycaster();
    this.groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

    this._bindEvents();
    this._updateCamera();
    this._animate();
  }

  setState(state) {
    this.state = state;
    this.applyEnvironment(false);
    this.rebuildAll();
  }

  applyEnvironment(rebuildDeco = true) {
    if (!this.state) return;
    const { fogColor, groundColor } = this.state.environment;
    this.scene.background = new THREE.Color(fogColor || '#18212a');
    // The battlefield uses fogColor for its sky and distance fog. A thinner fog than the game's
    // keeps the editor's zoomed-out overview readable while still showing the colour.
    this.scene.fog = new THREE.FogExp2(fogColor || '#18212a', 0.006);
    if (!this.groundMat.map) {
      this.groundMat.color.set(groundColor || '#687478');
    } else {
      this.groundMat.color.set('#ffffff');
    }
    this.dirLight.color.set('#fff6e5');
    if (rebuildDeco) this.rebuildDecorations();
  }

  setGridVisible(visible) {
    this.gridHelper.visible = visible;
  }

  setSurfaceVisible(visible) {
    this.surfaceGroup.visible = visible;
    this.railCurveGroup.visible = visible;
  }

  setObjectsVisible(visible) {
    this.objectGroup.visible = visible;
    this.bridgeGroup.visible = visible;
    this.railBridgeGroup.visible = visible;
    this.turretGroup.visible = visible;
    this.shipGroup.visible = visible;
    this.landmarkGroup.visible = visible;
  }

  setPatrolsVisible(visible) {
    this.patrolGroup.visible = visible;
  }

  setBrushSize(size) {
    this.brushSize = size;
    this.setBrushFootprint(size, size);
  }

  setBrushFootprint(width, height) {
    this.brushFootprint = { width, height };
    this.cursorMesh.scale.set(width, 1, height);
  }

  setPlacementRotation(deg) {
    this.placementRotation = (((Math.round(Number(deg) / 90) * 90) % 360) + 360) % 360;
    if (this.cursorArrow) {
      this.cursorArrow.rotation.y = (this.placementRotation * Math.PI) / 180;
    }
  }

  setSelectionHighlight(row, col, rows = 1, cols = 1, color = 0x06b6d4) {
    if (row == null || col == null || !this.state) {
      this.selectionBox.visible = false;
      return;
    }
    const size = this.state.size || GRID_SIZE;
    const pos = gridToWorld(row, col, size);
    this.selectionMat.color.setHex(color);
    this.selectionBox.scale.set(cols, 1, rows);
    this.selectionBox.position.set(
      pos.x + ((cols - 1) * TILE_SIZE) / 2,
      0.09,
      pos.z + ((rows - 1) * TILE_SIZE) / 2
    );
    this.selectionBox.visible = true;
  }

  setMovePreview(meshOrNull, row, col, rows = 1, cols = 1) {
    this.movePreviewGroup.clear();
    this._movePreviewSpan = { rows, cols };
    if (meshOrNull) {
      meshOrNull.position.set(0, 0.12, 0);
      this.movePreviewGroup.add(meshOrNull);
      this.movePreviewGroup.visible = true;
    } else {
      this.movePreviewGroup.visible = false;
    }
    this.updateMovePreviewCell(row, col);
  }

  updateMovePreviewCell(row, col, rotationDeg = null) {
    if (!this.state) return;
    const { rows, cols } = this._movePreviewSpan;
    this.setSelectionHighlight(row, col, rows, cols, 0xf59e0b);
    if (this.movePreviewGroup.visible && row != null && col != null) {
      const size = this.state.size || GRID_SIZE;
      const pos = gridToWorld(row, col, size);
      this.movePreviewGroup.position.set(
        pos.x + ((cols - 1) * TILE_SIZE) / 2,
        0,
        pos.z + ((rows - 1) * TILE_SIZE) / 2
      );
      if (rotationDeg != null && this.movePreviewGroup.children[0]) {
        this.movePreviewGroup.children[0].rotation.y = (rotationDeg * Math.PI) / 180;
      }
    }
  }

  clearMovePreview() {
    this.movePreviewGroup.clear();
    this.movePreviewGroup.visible = false;
    this.selectionBox.visible = false;
  }

  toggleTopDown() {
    this.isTopDown = !this.isTopDown;
    if (this.isTopDown) {
      this.savedIsoPolar = this.camPolar;
      this.camPolar = 0.015;
    } else {
      this.camPolar = this.savedIsoPolar || 0.72;
    }
    this._updateCamera();
    return this.isTopDown;
  }

  resetCamera() {
    this.camTarget.set(0, 0, 0);
    this.camDistance = 76;
    this.camAzimuth = 0;
    this.camPolar = this.isTopDown ? 0.015 : 0.72;
    this._updateCamera();
  }

  rebuildRailCurves() {
    this.railCurveGroup.clear();
    this.railCurveCellSet = new Set();
    if (!this.state) return;
    const size = this.state.size;
    for (const rc of this.state.railCurves || []) {
      for (const cell of railCurveCells(rc.row, rc.col, rc.rotation || 0)) {
        this.railCurveCellSet.add(`${cell.row},${cell.col}`);
      }
      if (this.modelFactory.createRailCurveBlock) {
        const center = gridToWorld(rc.row + 1, rc.col + 1, size);
        const mesh = this.modelFactory.createRailCurveBlock(center.x, center.z, rc.rotation || 0);
        this.railCurveGroup.add(mesh);
      }
    }
    for (const rt of this.state.railTJunctions || []) {
      for (const cell of railTJunctionCells(rt.row, rt.col, rt.rotation || 0)) {
        this.railCurveCellSet.add(`${cell.row},${cell.col}`);
      }
      if (this.modelFactory.createRailTJunctionBlock) {
        const center = gridToWorld(rt.row + 1, rt.col + 1, size);
        const mesh = this.modelFactory.createRailTJunctionBlock(center.x, center.z, rt.rotation || 0);
        this.railCurveGroup.add(mesh);
      }
    }
    for (const rt of this.state.railTJunctionsLeft || []) {
      for (const cell of railTJunctionLeftCells(rt.row, rt.col, rt.rotation || 0)) {
        this.railCurveCellSet.add(`${cell.row},${cell.col}`);
      }
      if (this.modelFactory.createRailTJunctionLeftBlock) {
        const center = gridToWorld(rt.row + 1, rt.col + 1, size);
        const mesh = this.modelFactory.createRailTJunctionLeftBlock(center.x, center.z, rt.rotation || 0);
        this.railCurveGroup.add(mesh);
      }
    }
  }

  refreshRailRegion(row, col) {
    if (!this.state) return;
    const size = this.state.size;
    for (let r = Math.max(0, row - 1); r <= Math.min(size - 1, row + 3); r++) {
      for (let c = Math.max(0, col - 1); c <= Math.min(size - 1, col + 3); c++) {
        this.updateCell(r, c, false);
      }
    }
  }

  rebuildAll() {
    if (!this.state) return;
    this.groundSplatMap?.setFromSector({ surfaceGrid: this.state.surfaceGrid });
    this.surfaceGroup.clear();
    this.objectGroup.clear();
    this.rebuildRailCurves();
    this.buildingLayout = computeBuildingLayout(
      this.state.objectGrid,
      this.state.environment?.theme || 'urban'
    );
    const size = this.state.size;
    for (let r = 0; r < size; r++) {
      for (let c = 0; c < size; c++) {
        this.surfaceCells[r][c] = null;
        this.objectCells[r][c] = null;
        this.updateCell(r, c, false);
      }
    }
    this.rebuildOverlays();
    this.rebuildDecorations();
  }

  /** Rebuilds all non-grid 3D overlay groups (rails, landmarks, structures, markers, bridges, turrets). */
  rebuildOverlays() {
    if (!this.state) return;
    this.rebuildRailCurves();
    this.rebuildShips();
    this.rebuildLandmarks();
    this.rebuildMarkers();
    this.rebuildBridges();
    this.rebuildRailBridges();
    this.rebuildTurrets();
    this.rebuildPatrols();
  }

  /** Draws enemy entrances, opening cells and patrol routes from the map's `enemies` block. */
  _patrolDashMat(color) {
    this._patrolDashMats ||= new Map();
    let m = this._patrolDashMats.get(color);
    if (!m) {
      m = new THREE.LineDashedMaterial({ color, dashSize: 0.6, gapSize: 0.45, depthTest: false, transparent: true });
      this._patrolDashMats.set(color, m);
    }
    return m;
  }

  rebuildPatrols() {
    for (const child of this.patrolGroup.children) {
      if (child.isLine) child.geometry.dispose();
    }
    this.patrolGroup.clear();
    const enemies = this.state?.raw?.enemies;
    if (!enemies) return;
    const size = this.state.size;
    const y = 1.4;
    this._patrolMats ||= new Map();
    const mat = (color) => {
      let m = this._patrolMats.get(color);
      if (!m) {
        m = new THREE.MeshBasicMaterial({ color, depthTest: false, transparent: true, opacity: 0.9 });
        this._patrolMats.set(color, m);
      }
      return m;
    };
    const add = (mesh) => {
      mesh.renderOrder = 10;
      this.patrolGroup.add(mesh);
      return mesh;
    };
    this._patrolSegGeo ||= new THREE.CylinderGeometry(0.09, 0.09, 1, 6).rotateX(Math.PI / 2);
    this._patrolArrowGeo ||= new THREE.ConeGeometry(0.32, 0.7, 8).rotateX(Math.PI / 2);
    this._patrolPointGeo ||= new THREE.SphereGeometry(0.26, 10, 8);
    this._patrolOpeningGeo ||= new THREE.OctahedronGeometry(0.42);
    this._patrolGateGeo ||= new THREE.TorusGeometry(0.75, 0.1, 6, 20).rotateX(Math.PI / 2);

    for (const gate of enemies.entrances || []) {
      const pos = gridToWorld(gate.row, gate.col, size);
      add(new THREE.Mesh(this._patrolGateGeo, mat(0xf8fafc))).position.set(pos.x, y, pos.z);
    }

    const encounters = enemies.encounters || [];
    encounters.forEach((group, index) => {
      const color = PATROL_COLORS[index % PATROL_COLORS.length];
      // Groups that share a lane are nudged apart so every route stays visible.
      const shift = (index - (encounters.length - 1) / 2) * 0.22;
      const points = (group.patrolRoute || []).map(({ row, col }) => {
        const pos = gridToWorld(row, col, size);
        return new THREE.Vector3(pos.x + shift, y, pos.z + shift);
      });
      points.forEach((point, i) => {
        add(new THREE.Mesh(this._patrolPointGeo, mat(color))).position.copy(point);
        const next = points[i + 1];
        if (!next) return;
        const length = point.distanceTo(next);
        if (length < 0.01) return;
        const seg = add(new THREE.Mesh(this._patrolSegGeo, mat(color)));
        seg.position.copy(point).lerp(next, 0.5);
        seg.scale.set(1, 1, length);
        seg.lookAt(next);
        const arrow = add(new THREE.Mesh(this._patrolArrowGeo, mat(color)));
        arrow.position.copy(point).lerp(next, 0.6);
        arrow.lookAt(next);
      });
      // Opening tanks start on their cells, then drive to the first patrol waypoint.
      for (const { row, col } of group.initialCells || []) {
        const pos = gridToWorld(row, col, size);
        const start = new THREE.Vector3(pos.x + shift, y, pos.z + shift);
        add(new THREE.Mesh(this._patrolOpeningGeo, mat(color))).position.copy(start);
        if (!points.length) continue;
        const link = add(new THREE.Line(
          new THREE.BufferGeometry().setFromPoints([start, points[0]]),
          this._patrolDashMat(color)
        ));
        link.computeLineDistances();
      }
    });
  }

  rebuildBridges() {
    this.bridgeGroup.clear();
    if (!this.state || !this.modelFactory.landmarkModels) return;
    const bridges = computeBridgeLayout(this.state.objectGrid, this.state.surfaceGrid);
    for (const b of bridges) {
      const spanNS = b.orientation !== 'ew';
      const mesh = spanNS
        ? this.modelFactory.landmarkModels.createBridge(b.rows, b.cols)
        : this.modelFactory.landmarkModels.createBridge(b.cols, b.rows);
      if (!spanNS) mesh.rotation.y = Math.PI / 2;
      const origin = gridToWorld(b.row, b.col, this.state.size);
      mesh.position.set(
        origin.x + ((b.cols - 1) * TILE_SIZE) / 2,
        0,
        origin.z + ((b.rows - 1) * TILE_SIZE) / 2
      );
      this.bridgeGroup.add(mesh);
    }
  }

  rebuildRailBridges() {
    this.railBridgeGroup.clear();
    if (!this.state || !this.modelFactory.createRailBridgeBlock) return;
    const size = this.state.size;
    const bridgeCells = new Set((this.state.railBridges || []).map(({ row, col }) => `${row},${col}`));
    const isRail = (row, col) =>
      row >= 0 && row < size && col >= 0 && col < size &&
      (this.state.surfaceGrid[row][col] === TileType.RAIL || bridgeCells.has(`${row},${col}`));
    for (const { row, col } of this.state.railBridges || []) {
      const mask =
        (isRail(row - 1, col) ? 1 : 0) |
        (isRail(row, col + 1) ? 2 : 0) |
        (isRail(row + 1, col) ? 4 : 0) |
        (isRail(row, col - 1) ? 8 : 0);
      const pos = gridToWorld(row, col, size);
      this.railBridgeGroup.add(this.modelFactory.createRailBridgeBlock(pos.x, pos.z, mask));
    }
  }

  rebuildTurrets() {
    for (const [r, c] of this._hiddenTurretBaseCells || []) {
      const mesh = this.objectCells?.[r]?.[c];
      if (mesh) mesh.visible = true;
    }
    this._hiddenTurretBaseCells = [];
    this.turretGroup.clear();
    if (!this.state || !this.modelFactory.createDefenseTurretRig) return;

    const size = this.state.size;
    for (const slot of this.state.turrets || []) {
      if (slot.row < 0 || slot.row >= size || slot.col < 0 || slot.col >= size) continue;
      const rig = this.modelFactory.createDefenseTurretRig(slot.type);
      const pos = gridToWorld(slot.row, slot.col, size);
      rig.root.position.set(pos.x, 0, pos.z);
      rig.root.rotation.y = ((slot.rotation || 0) * Math.PI) / 180;
      rig.turret.rotation.y = 0;
      if (rig.hpBarBg) rig.hpBarBg.visible = false;
      if (rig.hpBarFill) rig.hpBarFill.visible = false;
      this.turretGroup.add(rig.root);
      const underlying = this.objectCells?.[slot.row]?.[slot.col];
      if (underlying) {
        underlying.visible = false;
        this._hiddenTurretBaseCells.push([slot.row, slot.col]);
      }
    }
  }

  refreshRoadNeighbors(r, c) {
    if (!this.state) return;
    const size = this.state.size;
    // Road shapes read cells up to two away, and level crossings look further along the
    // road on the far side of the track.
    for (let dr = -4; dr <= 4; dr++) {
      for (let dc = -4; dc <= 4; dc++) {
        if (dr === 0 && dc === 0) continue;
        const nr = r + dr;
        const nc = c + dc;
        if (nr < 0 || nr >= size || nc < 0 || nc >= size) continue;
        const isOrtho = Math.abs(dr) + Math.abs(dc) === 1;
        if (
          this.state.surfaceGrid[nr][nc] === TileType.ROAD ||
          (isOrtho && (this.isRailCell(nr, nc) || this.state.surfaceGrid[nr][nc] === TileType.TRENCH))
        ) {
          this.updateCell(nr, nc, false);
        }
      }
    }
  }

  syncBuildings() {
    if (!this.state) return;
    const prevLayout = this.buildingLayout;
    const nextLayout = computeBuildingLayout(
      this.state.objectGrid,
      this.state.environment?.theme || 'urban'
    );
    this.buildingLayout = nextLayout;

    for (const [key, next] of nextLayout.entries()) {
      const prev = prevLayout.get(key);
      if (
        !prev ||
        prev.kind !== next.kind ||
        prev.part !== next.part ||
        prev.yaw !== next.yaw ||
        prev.style !== next.style ||
        prev.roofMask !== next.roofMask
      ) {
        const [r, c] = key.split(',').map(Number);
        this.updateCell(r, c, false);
      }
    }
  }

  updateCell(r, c, updateNeighbors = true) {
    if (!this.state) return;
    const size = this.state.size;
    if (r < 0 || r >= size || c < 0 || c >= size) return;

    // Remove previous meshes for (r, c)
    if (this.surfaceCells[r][c]) {
      this.surfaceGroup.remove(this.surfaceCells[r][c]);
      this.surfaceCells[r][c] = null;
    }
    if (this.objectCells[r][c]) {
      this.objectGroup.remove(this.objectCells[r][c]);
      this.objectCells[r][c] = null;
    }

    const { x, z } = gridToWorld(r, c, size);
    const surface = this.state.surfaceGrid[r][c];
    const object = this.state.objectGrid[r][c];
    this.groundSplatMap?.setCell(r, c, surface);

    // Surface mesh
    let sMesh = null;
    if (surface === TileType.ROAD && this.modelFactory.createRoadBlock) {
      const inGrid = (rr, cc) => rr >= 0 && rr < size && cc >= 0 && cc < size;
      const isRoad = withRailCrossings(
        (rr, cc) =>
          inGrid(rr, cc) &&
          (this.state.surfaceGrid[rr][cc] === TileType.ROAD || this.state.objectGrid[rr][cc] === TileType.BRIDGE),
        (rr, cc) => inGrid(rr, cc) && this.state.surfaceGrid[rr][cc] === TileType.RAIL
      );
      const { roadMask, doubleLaneMask, cornerType } = computeRoadCellMasks(isRoad, r, c, size);
      sMesh = this.modelFactory.createRoadBlock(x, z, roadMask, doubleLaneMask, cornerType);
    } else if (surface === TileType.DEEP_WATER) {
      sMesh = new THREE.Mesh(this.waterGeo, this.waterMat);
      sMesh.position.set(x, 0.01, z);
    } else if (surface === TileType.ICE) {
      sMesh = new THREE.Mesh(this.waterGeo, this.iceMat);
      sMesh.position.set(x, 0.01, z);
    } else if (surface === TileType.PAVERS && this.modelFactory.createPaversBlock) {
      sMesh = this.modelFactory.createPaversBlock(x, z);
    } else if (surface === TileType.TRENCH && this.modelFactory.createTrenchBlock) {
      const isTrench = (rr, cc) =>
        rr >= 0 && rr < size && cc >= 0 && cc < size && this.state.surfaceGrid[rr][cc] === TileType.TRENCH;
      const trenchMask =
        (isTrench(r - 1, c) ? 1 : 0) |
        (isTrench(r, c + 1) ? 2 : 0) |
        (isTrench(r + 1, c) ? 4 : 0) |
        (isTrench(r, c - 1) ? 8 : 0);
      sMesh = this.modelFactory.createTrenchBlock(x, z, trenchMask);
    } else if (surface === TileType.OIL_SLICK && this.modelFactory.createOilSlickBlock) {
      sMesh = this.modelFactory.createOilSlickBlock(x, z);
    } else if (surface === TileType.RAIL && this.modelFactory.createRailBlock && !this.railCurveCellSet?.has(`${r},${c}`)) {
      const isRail = (rr, cc) => this.isRailCell(rr, cc);
      const railMask =
        (isRail(r - 1, c) ? 1 : 0) |
        (isRail(r, c + 1) ? 2 : 0) |
        (isRail(r + 1, c) ? 4 : 0) |
        (isRail(r, c - 1) ? 8 : 0);
      sMesh = this.modelFactory.createRailBlock(x, z, railMask);
    }

    if (sMesh) {
      this.surfaceGroup.add(sMesh);
      this.surfaceCells[r][c] = sMesh;
    }

    // Object mesh
    let oMesh = null;
    const rotDeg = this.state.objectRotations?.[r]?.[c] || 0;
    const rotRad = (rotDeg * Math.PI) / 180;
    if (object === TileType.BRICK) {
      oMesh = this.modelFactory.createBrickBlock().group;
      oMesh.position.set(x, 0, z);
      if (rotDeg) oMesh.rotation.y = rotRad;
    } else if (object === TileType.CONCRETE) {
      oMesh = this.modelFactory.createConcreteBlock();
      oMesh.position.set(x, 0, z);
      if (rotDeg) oMesh.rotation.y = rotRad;
    } else if (object === TileType.FOREST) {
      oMesh = this.modelFactory.createForestBlock();
      oMesh.position.set(x, 0, z);
      if (rotDeg) oMesh.rotation.y = rotRad;
    } else if (object === TileType.HEDGEHOG) {
      oMesh = this.modelFactory.createHedgehogBlock();
      oMesh.position.set(x, 0, z);
      if (rotDeg) oMesh.rotation.y = rotRad;
    } else if (object === TileType.BARREL) {
      oMesh = this.modelFactory.createBarrelBlock();
      oMesh.position.set(x, 0, z);
      if (rotDeg) oMesh.rotation.y = rotRad;
    } else if (object === TileType.BOXES) {
      oMesh = this.modelFactory.createBoxesBlock();
      oMesh.position.set(x, 0, z);
      if (rotDeg) oMesh.rotation.y = rotRad;
    } else if (object === TileType.CRATER && this.modelFactory.createCraterBlock) {
      oMesh = this.modelFactory.createCraterBlock(x, z);
      if (rotDeg) oMesh.rotation.y = rotRad;
    } else if (object === TileType.OIL_SLICK && this.modelFactory.createOilSlickBlock) {
      oMesh = this.modelFactory.createOilSlickBlock(x, z);
    } else if (object === TileType.WATER_TOWER && this.modelFactory.createWaterTowerBlock) {
      oMesh = this.modelFactory.createWaterTowerBlock();
      oMesh.position.set(x, 0, z);
      if (rotDeg) oMesh.rotation.y = rotRad;
    } else if (object === TileType.CONTAINER && this.modelFactory.createContainerBlock) {
      const fixed = this.getFixedObjectAt(r, c, TileType.CONTAINER);
      const isAnchor = !fixed || (fixed.row === r && fixed.col === c);
      if (!isAnchor) {
        this.objectCells[r][c] = null;
        oMesh = null;
      } else {
        const orientation = fixed?.orientation || (rotDeg % 180 ? 'ew' : 'ns');
        const bakedColor = this.state.tacticalStyles?.[r]?.[c];
        const colorIdx = bakedColor >= 0 ? bakedColor : (r * 3 + c * 7) % 4;
        oMesh = this.modelFactory.createContainerBlock(colorIdx, orientation, 2);
        oMesh.position.set(x + (orientation === 'ew' ? TILE_SIZE / 2 : 0), 0, z + (orientation === 'ns' ? TILE_SIZE / 2 : 0));
        if (rotDeg === 180 || rotDeg === 270) oMesh.rotation.y += Math.PI;
      }
    } else if (object === TileType.RAIL_CAR && this.modelFactory.createRailCarBlock) {
      const isRail = (rr, cc) => this.isRailCell(rr, cc);
      const pairE = this.state.objectGrid[r][c + 1] === TileType.RAIL_CAR;
      const pairS = !pairE && this.state.objectGrid[r + 1]?.[c] === TileType.RAIL_CAR;
      const onBridge = this.isRailBridgeCell(r, c) ||
        (pairE && this.isRailBridgeCell(r, c + 1)) ||
        (pairS && this.isRailBridgeCell(r + 1, c));
      const alreadyPaired = this.isRailVehiclePartner(r, c, TileType.RAIL_CAR);
      if (alreadyPaired) {
        this.objectCells[r][c] = null;
        oMesh = null;
      } else {
      const ewRail = isRail(r, c - 1) || isRail(r, c + 1);
      const nsRail = isRail(r - 1, c) || isRail(r + 1, c);
      const bakedColor = this.state.tacticalStyles?.[r]?.[c];
      const colorIdx = bakedColor >= 0 ? bakedColor : (r * 5 + c * 11) % 4;
      const spanCells = pairE || pairS ? 2 : 1;
      const orientation = pairE ? 'ew' : pairS ? 'ns' : ewRail && !nsRail ? 'ew' : 'ns';
      oMesh = this.modelFactory.createRailCarBlock(spanCells === 1 && rotDeg ? 'ns' : orientation, (r + c) % 2 === 0 ? 'closed' : 'open', spanCells, colorIdx);
      oMesh.position.set(x + (pairE ? TILE_SIZE / 2 : 0), onBridge ? 0.20 : 0, z + (pairS ? TILE_SIZE / 2 : 0));
      if (spanCells === 1 && rotDeg) oMesh.rotation.y = rotRad;
      else if (spanCells === 2 && (rotDeg === 180 || rotDeg === 270)) oMesh.rotation.y += Math.PI;
      }
    } else if (object === TileType.LOCOMOTIVE && this.modelFactory.createLocomotiveBlock) {
      const isRail = (rr, cc) => this.isRailCell(rr, cc);
      const fixed = this.getFixedObjectAt(r, c, TileType.LOCOMOTIVE);
      const isAnchor = !fixed || (fixed.row === r && fixed.col === c);
      const orientation = fixed?.orientation || (rotDeg % 180 ? 'ew' : 'ns');
      const tail = orientation === 'ew' ? { row: r, col: c + 1 } : { row: r + 1, col: c };
      const onBridge = this.isRailBridgeCell(r, c) || this.isRailBridgeCell(tail.row, tail.col);
      if (!isAnchor) {
        this.objectCells[r][c] = null;
        oMesh = null;
      } else {
        const ewRail = isRail(r, c - 1) || isRail(r, c + 1);
        const nsRail = isRail(r - 1, c) || isRail(r + 1, c);
        const railOrientation = ewRail && !nsRail ? 'ew' : 'ns';
        const modelOrientation = fixed?.orientation || railOrientation;
        oMesh = this.modelFactory.createLocomotiveBlock(modelOrientation, 2);
        oMesh.position.set(x + (modelOrientation === 'ew' ? TILE_SIZE / 2 : 0), onBridge ? 0.20 : 0, z + (modelOrientation === 'ns' ? TILE_SIZE / 2 : 0));
        if (rotDeg === 180 || rotDeg === 270) oMesh.rotation.y += Math.PI;
      }
    } else if (object === TileType.RUBBLE && this.modelFactory.createRubbleBlock) {
      oMesh = this.modelFactory.createRubbleBlock('house1');
      oMesh.position.set(x, 0, z);
      if (rotDeg) oMesh.rotation.y = rotRad;
    } else if (object === TileType.HOUSE_1 || object === TileType.HOUSE_2) {
      const b = this.buildingLayout.get(`${r},${c}`) || {
        kind: object === TileType.HOUSE_2 ? 'house2' : 'house1',
        part: 'corner',
        yaw: 0,
        style: 0,
      };
      const hp = BUILDING_MAX_HP[b.kind] || 25;
      oMesh = this.modelFactory.createBuildingBlock(
        b.kind, b.part, b.yaw + rotRad, hp, hp, b.style, b.roofMask === undefined ? null : b
      ).group;
      oMesh.position.set(x, 0, z);
    } else if (object === TileType.ENEMY_BASE) {
      oMesh = this.modelFactory.createEnemyBaseBlock();
      oMesh.position.set(x, 0, z);
      if (rotDeg) oMesh.rotation.y = rotRad;
    }

    if (oMesh) {
      this.objectGroup.add(oMesh);
      this.objectCells[r][c] = oMesh;
    }

    if (updateNeighbors) {
      this.refreshRoadNeighbors(r, c);
      this.refreshRailVehicleNeighbors(r, c);
      this.syncBuildings();
      this.rebuildBridges();
      this.rebuildTurrets();
    }
  }

  isRailCell(row, col) {
    if (!this.state || row < 0 || row >= this.state.size || col < 0 || col >= this.state.size) return false;
    return this.state.surfaceGrid[row][col] === TileType.RAIL ||
      (this.state.railBridges || []).some((bridge) => bridge.row === row && bridge.col === col);
  }

  isRailBridgeCell(row, col) {
    return (this.state?.railBridges || []).some((bridge) => bridge.row === row && bridge.col === col);
  }

  getFixedObjectAt(row, col, type) {
    const kind = type === TileType.CONTAINER ? 'container' : type === TileType.LOCOMOTIVE ? 'locomotive' : null;
    if (!kind) return null;
    const instance = (this.state?.fixedObjects || []).find((item) => {
      if (item.kind !== kind) return false;
      const tail = item.orientation === 'ew'
        ? { row: item.row, col: item.col + 1 }
        : { row: item.row + 1, col: item.col };
      return (item.row === row && item.col === col) || (tail.row === row && tail.col === col);
    });
    return instance || null;
  }

  isRailVehiclePartner(row, col, type) {
    const grid = this.state.objectGrid;
    let startCol = col;
    while (startCol > 0 && grid[row][startCol - 1] === type) startCol--;
    if (startCol < col) return (col - startCol) % 2 === 1;
    let startRow = row;
    while (startRow > 0 && grid[startRow - 1][col] === type) startRow--;
    return startRow < row && (row - startRow) % 2 === 1;
  }

  refreshRailVehicleNeighbors(row, col) {
    if (!this.state) return;
    for (const [dr, dc] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
      const r = row + dr;
      const c = col + dc;
      if (r < 0 || r >= this.state.size || c < 0 || c >= this.state.size) continue;
      const type = this.state.objectGrid[r][c];
      if (type === TileType.RAIL_CAR || type === TileType.LOCOMOTIVE) this.updateCell(r, c, false);
    }
  }

  rebuildMarkers() {
    this.markerGroup.clear();
    if (!this.state) return;

    // Player spawn marker
    const sp = gridToWorld(this.state.playerSpawnCell.row, this.state.playerSpawnCell.col, this.state.size);
    this._spawnGeo ||= new THREE.CylinderGeometry(0.75, 0.85, 0.35, 16);
    this._spawnMat ||= new THREE.MeshStandardMaterial({ color: 0x22c55e, emissive: 0x166534, emissiveIntensity: 0.6 });
    const spMesh = new THREE.Mesh(this._spawnGeo, this._spawnMat);
    spMesh.position.set(sp.x, 0.2, sp.z);
    this.markerGroup.add(spMesh);

    if (this.state.repairStations.length && !this._stationPreviewRequest) {
      this._stationPreviewRequest = createStationPreview(this.renderer).then(model => {
        this._stationPreview = model;
        this.rebuildMarkers();
      });
    }
    if (this._stationPreview) {
      for (const {row, col, rotation} of this.state.repairStations) {
        const vertical = rotation % 180 !== 0;
        const pos = gridToWorld(row + (vertical ? 0.5 : 0), col + (vertical ? 0 : 0.5), this.state.size);
        const model = this._stationPreview.clone();
        model.position.set(pos.x, 0, pos.z);
        if (vertical) model.rotation.y = Math.PI / 2;
        this.markerGroup.add(model);
      }
    }

    // Allied HQ marker
    const bPos = gridToWorld(this.state.baseCell.row, this.state.baseCell.col, this.state.size);
    const hqMesh = this.modelFactory.createCommandBaseBlock();
    hqMesh.position.set(bPos.x + TILE_SIZE / 2, 0, bPos.z);
    this.markerGroup.add(hqMesh);

    // Powerups
    const pColors = {
      REPAIR: 0x22c55e,
      EMP: 0x06b6d4,
      BASE_RESTORE: 0x60a5fa,
      APS: 0xa855f7,
      MISSILE: 0xf97316,
      AMMO: 0xeab308,
    };
    this._powerupGeo ||= new THREE.BoxGeometry(1.1, 1.1, 1.1);
    this._powerupMats ||= new Map();
    for (const p of this.state.powerups) {
      const pos = gridToWorld(p.row, p.col, this.state.size);
      const color = pColors[p.type] || 0xffffff;
      let mat = this._powerupMats.get(color);
      if (!mat) {
        mat = new THREE.MeshStandardMaterial({
          color,
          emissive: color,
          emissiveIntensity: 0.35,
        });
        this._powerupMats.set(color, mat);
      }
      const box = new THREE.Mesh(this._powerupGeo, mat);
      box.position.set(pos.x, 0.65, pos.z);
      this.markerGroup.add(box);
    }

    if (this.modelFactory.createCrushableProp) {
      const mapId = String(this.state.raw?.mapId || '');
      const mapName = String(this.state.meta?.name || this.state.raw?.name || '').toLowerCase();
      const theme =
        mapId.includes('provence') || mapName.includes('provence')
          ? 'provence'
          : this.state.decoration?.theme || this.state.environment?.theme || 'urban';
      for (const p of this.state.props || []) {
        const pos = gridToWorld(p.row, p.col, this.state.size);
        const mesh = this.modelFactory.createCrushableProp(p.kind, theme, p.row * 31 + p.col * 17);
        mesh.position.set(pos.x, 0, pos.z);
        if (p.rotation) mesh.rotation.y = (p.rotation * Math.PI) / 180;
        this.markerGroup.add(mesh);
      }
    }

    if (this.modelFactory.landmarkModels && (this.state.mineSigns || []).length > 0) {
      this.modelFactory.landmarkModels.ensureLoaded?.(['MINE_SIGN']);
      for (const sign of this.state.mineSigns) {
        const signPos = gridToWorld(sign.row, sign.col, this.state.size);
        const signMesh = this.modelFactory.landmarkModels.create('MINE_SIGN');
        signMesh.position.set(signPos.x, 0, signPos.z);
        if (sign.rotation) signMesh.rotation.y = (sign.rotation * Math.PI) / 180;
        this.markerGroup.add(signMesh);
      }
    }

    if (this.modelFactory.createLandMineMesh) {
      for (const m of this.state.mines || []) {
        const minePos = gridToWorld(m.row, m.col, this.state.size);
        const mineMesh = this.modelFactory.createLandMineMesh();
        mineMesh.position.set(minePos.x, 0, minePos.z);
        this.markerGroup.add(mineMesh);
      }
    }
  }

  rebuildShips() {
    this.shipGroup.clear();
    for (const entry of this.state?.ships || []) {
      const { row, col } = shipCenter(entry);
      const { x, z } = gridToWorld(row, col, this.state.size);
      const mesh = this.modelFactory.shipModels.create(entry, this.modelFactory.propModels);
      mesh.position.set(x, 0.055, z);
      mesh.rotation.y = THREE.MathUtils.degToRad(entry.rotation || 0);
      this.shipGroup.add(mesh);
    }
  }

  rebuildLandmarks() {
    this.landmarkGroup.clear();
    if (!this.state || !this.modelFactory.landmarkModels) return;
    this.modelFactory.landmarkModels.clearLiveGroups?.();
    const kinds = this.state.landmarks3d.map((entry) => entry.kind);
    if (kinds.length > 0) {
      this.modelFactory.landmarkModels.ensureLoaded?.(kinds);
    }
    for (const entry of this.state.landmarks3d) {
      try {
        const lmPos = landmarkFootprintCenter(
          entry.kind,
          entry.row,
          entry.col,
          (rr, cc) => gridToWorld(rr, cc, this.state.size),
          entry.rotation || 0
        );
        const lmMesh = this.modelFactory.landmarkModels.create(entry.kind);
        lmMesh.position.set(lmPos.x, 0, lmPos.z);
        if (entry.rotation) lmMesh.rotation.y = (entry.rotation * Math.PI) / 180;
        this.landmarkGroup.add(lmMesh);
      } catch {
        // Ignore unknown landmark kinds
      }
    }
    if (this.modelFactory.worldObjectModels) {
      this.modelFactory.worldObjectModels.clearLiveGroups?.();
      const structures = this.state.structures || [];
      if (structures.length > 0) {
        this.modelFactory.worldObjectModels.ensureLoaded?.(structures);
      }
      for (const entry of structures) {
        try {
          const pos = worldObjectFootprintCenter(
            entry.kind,
            entry.row,
            entry.col,
            (rr, cc) => gridToWorld(rr, cc, this.state.size),
            entry.rotation || 0
          );
          const mesh = this.modelFactory.worldObjectModels.create(entry.kind);
          mesh.position.set(pos.x, 0, pos.z);
          if (entry.rotation) mesh.rotation.y = (entry.rotation * Math.PI) / 180;
          this.landmarkGroup.add(mesh);
        } catch {
          // Ignore unknown world object kinds
        }
      }
    }
  }

  rebuildDecorations() {
    this.decoGroup.clear();
    this.urbanGroundTexture?.dispose?.();
    this.urbanGroundTexture = null;

    if (!this.state) return;
    const size = this.state.size;
    const rawDeco = this.state.decoration;
    const envSource = this.state.raw?.environment || this.state.environment;
    let decoration = null;
    try {
      decoration = normalizeDecoration({
        gridSize: size,
        environment: envSource,
        ...(rawDeco ? { decoration: rawDeco } : {}),
      });
    } catch {
      decoration = null;
    }
    const theme = decoration?.theme || this.state.environment?.theme || 'urban';

    if (theme === 'urban' || decoration) {
      const grid = Array.from({ length: size }, (_, r) =>
        Array.from({ length: size }, (__, c) => this.state.objectGrid[r][c] ?? this.state.surfaceGrid[r][c])
      );
      const groundHex = this.state.environment?.groundColor || '#687478';
      const parsedGround = Number.parseInt(String(groundHex).replace(/^#/, ''), 16);
      const sectorProxy = {
        id: this.state.raw?.id ?? 1,
        theme,
        groundColor: Number.isNaN(parsedGround) ? 0x687478 : parsedGround,
        grid,
        surfaceGrid: this.state.surfaceGrid,
        objectGrid: this.state.objectGrid,
        decoration,
      };
      try {
        this.urbanGroundTexture = createUrbanGroundTexture(sectorProxy, {
          maxTextureSize: Math.min(1024, this.renderer.capabilities.maxTextureSize),
        });
      } catch (err) {
        console.warn('Editor ground decoration texture failed:', err);
        this.urbanGroundTexture = null;
      }
    }

    const groundMap = this.urbanGroundTexture || this.modelFactory.groundTex || null;
    if (groundMap) {
      this.groundMat.map = groundMap;
      this.groundMat.color.set('#ffffff');
    } else {
      this.groundMat.map = null;
      this.groundMat.color.set(this.state.environment?.groundColor || '#687478');
    }
    this.groundMat.needsUpdate = true;

    const decoLandmarks = decoration?.landmarks || [];
    const gravelCells = new Set(
      decoLandmarks.filter((lm) => lm.kind === 'gravel_road').map((lm) => `${lm.row},${lm.col}`)
    );
    const isGravelLink = (rr, cc) =>
      gravelCells.has(`${rr},${cc}`) || this.state.surfaceGrid[rr]?.[cc] === TileType.ROAD;

    for (const lm of decoLandmarks) {
      const pos = gridToWorld(lm.row, lm.col, size);
      if (lm.kind === 'crosswalk' && this.modelFactory.createCrosswalkOverlay) {
        this.decoGroup.add(this.modelFactory.createCrosswalkOverlay(pos.x, pos.z, lm.rotation || 0));
      } else if (lm.kind === 'helipad' && this.modelFactory.createHelipadOverlay) {
        this.decoGroup.add(
          this.modelFactory.createHelipadOverlay(pos.x, pos.z, lm.size || 2, lm.rotation || 0)
        );
      } else if (lm.kind === 'tram_track' && this.modelFactory.createTramTrackOverlay) {
        this.decoGroup.add(this.modelFactory.createTramTrackOverlay(pos.x, pos.z, lm.rotation || 0));
      } else if (lm.kind === 'roundabout' && this.modelFactory.createRoundaboutOverlay) {
        this.decoGroup.add(
          this.modelFactory.createRoundaboutOverlay(pos.x, pos.z, lm.size || 2, lm.rotation || 0)
        );
      } else if (lm.kind === 'gravel_road' && this.modelFactory.createGravelRoadOverlay) {
        const mask = computeGravelRoadMask(isGravelLink, lm.row, lm.col, size, size);
        this.decoGroup.add(this.modelFactory.createGravelRoadOverlay(pos.x, pos.z, mask));
      } else if (lm.kind === 'shallow_water' && this.modelFactory.createShallowWaterOverlay) {
        this.decoGroup.add(this.modelFactory.createShallowWaterOverlay(pos.x, pos.z));
      }
    }
  }

  _pickCell(clientX, clientY) {
    const rect = this.renderer.domElement.getBoundingClientRect();
    const ndc = new THREE.Vector2(
      ((clientX - rect.left) / rect.width) * 2 - 1,
      -((clientY - rect.top) / rect.height) * 2 + 1
    );
    this.raycaster.setFromCamera(ndc, this.camera);
    const hit = new THREE.Vector3();
    if (!this.raycaster.ray.intersectPlane(this.groundPlane, hit)) return null;
    return worldToGrid(hit.x, hit.z, this.state?.size || GRID_SIZE);
  }

  _updateCursor(cell) {
    if (!cell) {
      this.cursorMesh.visible = false;
      return;
    }
    const size = this.state?.size || GRID_SIZE;
    const offsetX = ((this.brushFootprint.width - 1) * TILE_SIZE) / 2;
    const offsetZ = ((this.brushFootprint.height - 1) * TILE_SIZE) / 2;
    const pos = gridToWorld(cell.row, cell.col, size);
    this.cursorMesh.position.set(pos.x + offsetX, 0.05, pos.z + offsetZ);
    this.cursorMesh.visible = true;
  }

  _updateCamera() {
    const sinP = Math.sin(this.camPolar);
    const cosP = Math.cos(this.camPolar);
    const sinA = Math.sin(this.camAzimuth);
    const cosA = Math.cos(this.camAzimuth);

    this.camera.position.set(
      this.camTarget.x + this.camDistance * sinP * sinA,
      this.camTarget.y + this.camDistance * cosP,
      this.camTarget.z + this.camDistance * sinP * cosA
    );
    this.camera.lookAt(this.camTarget);
  }

  _bindEvents() {
    const el = this.renderer.domElement;

    el.addEventListener('contextmenu', (e) => e.preventDefault());

    el.addEventListener('pointerdown', (e) => {
      this.lastPointer = { x: e.clientX, y: e.clientY };
      if (e.button === 2 || e.button === 1) {
        this.dragMode = 'pan';
        return;
      }
      if (e.button === 0 && e.altKey && !this.callbacks.isEyedropperActive?.()) {
        // Alt+Click eyedropper if stationary, or orbit if dragged; handle eyedropper on click
        this.dragMode = 'orbit';
        this._orbitMoved = false;
        return;
      }
      if (e.button === 0) {
        this.dragMode = 'paint';
        const cell = this._pickCell(e.clientX, e.clientY);
        this._lastDragKey = cell ? `${cell.row},${cell.col}` : null;
        if (cell) this.callbacks.onPointerDownCell?.(cell, e);
      }
    });

    window.addEventListener('pointermove', (e) => {
      const dx = e.clientX - this.lastPointer.x;
      const dy = e.clientY - this.lastPointer.y;
      this.lastPointer = { x: e.clientX, y: e.clientY };

      if (this.dragMode === 'pan') {
        const panScale = this.camDistance * 0.0014;
        const forward = new THREE.Vector3(-Math.sin(this.camAzimuth), 0, -Math.cos(this.camAzimuth));
        const right = new THREE.Vector3(Math.cos(this.camAzimuth), 0, -Math.sin(this.camAzimuth));
        this.camTarget.addScaledVector(right, -dx * panScale);
        this.camTarget.addScaledVector(forward, dy * panScale);
        this._updateCamera();
        return;
      }

      if (this.dragMode === 'orbit') {
        if (Math.abs(dx) + Math.abs(dy) > 2) this._orbitMoved = true;
        this.camAzimuth -= dx * 0.007;
        if (!this.isTopDown) {
          this.camPolar = Math.max(0.15, Math.min(1.35, this.camPolar - dy * 0.006));
        }
        this._updateCamera();
        return;
      }

      const cell = this._pickCell(e.clientX, e.clientY);
      const cellKey = cell ? `${cell.row},${cell.col}` : null;
      if (cellKey !== this._lastHoverKey) {
        this._lastHoverKey = cellKey;
        this._updateCursor(cell);
        this.callbacks.onHoverCell?.(cell);
      }
      if (this.dragMode === 'paint' && cell && cellKey !== this._lastDragKey) {
        this._lastDragKey = cellKey;
        this.callbacks.onPointerDragCell?.(cell, e);
      }
    });

    window.addEventListener('pointerup', (e) => {
      if (this.dragMode === 'orbit' && !this._orbitMoved && e.altKey) {
        const cell = this._pickCell(e.clientX, e.clientY);
        if (cell) this.callbacks.onEyedropperCell?.(cell);
      } else if (this.dragMode === 'paint') {
        const cell = this._pickCell(e.clientX, e.clientY);
        this.callbacks.onPointerUpCell?.(cell, e);
      }
      this.dragMode = null;
      this._lastDragKey = null;
    });

    el.addEventListener(
      'wheel',
      (e) => {
        e.preventDefault();
        this.camDistance = Math.max(16, Math.min(130, this.camDistance + e.deltaY * 0.06));
        this._updateCamera();
      },
      { passive: false }
    );

    window.addEventListener('keydown', (e) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(document.activeElement?.tagName)) return;
      this.keysDown.add(e.code);
    });
    window.addEventListener('keyup', (e) => this.keysDown.delete(e.code));

    new ResizeObserver(() => {
      const w = this.container.clientWidth || 800;
      const h = this.container.clientHeight || 600;
      this.camera.aspect = w / h;
      this.camera.updateProjectionMatrix();
      this.renderer.setSize(w, h);
    }).observe(this.container);
  }

  _animate() {
    requestAnimationFrame(() => this._animate());

    // Smooth keyboard pan & rotate
    const panSpeed = 0.65;
    const forward = new THREE.Vector3(-Math.sin(this.camAzimuth), 0, -Math.cos(this.camAzimuth));
    const right = new THREE.Vector3(Math.cos(this.camAzimuth), 0, -Math.sin(this.camAzimuth));
    let moved = false;
    if (this.keysDown.has('KeyW') || this.keysDown.has('ArrowUp')) {
      this.camTarget.addScaledVector(forward, panSpeed);
      moved = true;
    }
    if (this.keysDown.has('KeyS') || this.keysDown.has('ArrowDown')) {
      this.camTarget.addScaledVector(forward, -panSpeed);
      moved = true;
    }
    if (this.keysDown.has('KeyA') || this.keysDown.has('ArrowLeft')) {
      this.camTarget.addScaledVector(right, -panSpeed);
      moved = true;
    }
    if (this.keysDown.has('KeyD') || this.keysDown.has('ArrowRight')) {
      this.camTarget.addScaledVector(right, panSpeed);
      moved = true;
    }
    if (this.keysDown.has('KeyQ')) {
      this.camAzimuth += 0.03;
      moved = true;
    }
    if (this.keysDown.has('KeyE')) {
      this.camAzimuth -= 0.03;
      moved = true;
    }
    if (moved) this._updateCamera();

    this.renderer.render(this.scene, this.camera);
  }
}
