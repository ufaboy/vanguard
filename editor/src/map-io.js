/** Map JSON loading, parsing, serialization, and File System Access / download saving. */
import { TileType } from '/public/src/game/terrains/surfaces.js';
import { unpackTerrain } from '/public/src/game/terrains/terrain-format.js';
import { computeBridgeLayout } from './bridge-layout.js';
import { computeBuildingLayout } from './building-layout.js';
import { packTerrain, formatMapJson } from './terrain-pack.js';
import { GRID_SIZE } from './catalog.js';

const MAP_COLLECTIONS = [
  { label: 'Campaign', indexUrl: '/public/maps/campaign/index.json' },
  {
    label: 'Survival',
    staticFiles: [
      'maps/survival/paris-last-stand.json',
    ],
  },
  {
    label: 'Contracts',
    staticFiles: [
      'maps/contracts/blackout-protocol.json',
      'maps/contracts/last-cargo.json',
    ],
  },
];

export async function fetchMapCatalog() {
  const groups = [];
  for (const col of MAP_COLLECTIONS) {
    try {
      let relPaths = col.staticFiles || [];
      if (col.indexUrl) {
        const res = await fetch(col.indexUrl);
        if (!res.ok) continue;
        const data = await res.json();
        relPaths = data.maps || [];
      }
      const items = relPaths.map((relPath) => {
        const clean = relPath.replace(/^\.\//, '');
        const url = `/public/${clean}`;
        const fileName = clean.split('/').pop();
        return { label: fileName.replace(/\.json$/, ''), url, fileName };
      });
      groups.push({ group: col.label, items });
    } catch {
      // Ignore missing collections
    }
  }
  return groups;
}

export function createBlankMap() {
  return {
    id: 999,
    mapId: 'custom-map',
    code: 'CUSTOM // 40×40',
    name: 'Untitled Sector',
    subtitle: 'Custom tactical sector.',
    gameMode: 'extermination',
    gridSize: GRID_SIZE,
    tileSize: 2,
    baseCell: { row: 39, col: 19 },
    playerSpawnCell: { row: 35, col: 19 },
    environment: {
      theme: 'urban',
      tint: '#d6e7a0',
      fogColor: '#18212a',
      groundColor: '#687478',
    },
    defaultSurface: 'asphalt',
    terrain: {},
  };
}

export function parseMapState(rawJson) {
  const size = rawJson.gridSize || GRID_SIZE;
  const {
    surfaceGrid,
    objectGrid,
    tacticalStyles,
    objectRotations,
    railCurves,
    railTJunctions,
    railTJunctionsLeft,
    railBridges,
    fixedObjects,
    landmarks3d,
    structures,
    powerups,
    mines,
    mineSigns,
    decals,
    props,
  } = unpackTerrain(rawJson.terrain, size);

  let decoration = rawJson.decoration ? structuredClone(rawJson.decoration) : null;
  if (decals.length > 0) {
    decoration = {
      version: 1,
      seed: 1,
      theme: rawJson.environment?.theme || 'urban',
      ...(decoration || {}),
      landmarks: decals,
    };
  }

  return {
    raw: structuredClone(rawJson),
    size,
    surfaceGrid,
    objectGrid,
    tacticalStyles,
    objectRotations,
    railCurves,
    railTJunctions,
    railTJunctionsLeft,
    railBridges,
    fixedObjects,
    baseCell: {
      row: rawJson.baseCell?.row ?? 39,
      col: rawJson.baseCell?.col ?? 19,
    },
    playerSpawnCell: {
      row: rawJson.playerSpawnCell?.row ?? 35,
      col: rawJson.playerSpawnCell?.col ?? 19,
    },
    powerups,
    landmarks3d,
    structures,
    mines,
    mineSigns,
    props,
    decoration,
    trains: Array.isArray(rawJson.trains) ? structuredClone(rawJson.trains) : [],
    environment: {
      theme: rawJson.environment?.theme || 'urban',
      tint: rawJson.environment?.tint || '#d6e7a0',
      fogColor: rawJson.environment?.fogColor || '#18212a',
      groundColor: rawJson.environment?.groundColor || '#687478',
    },
    meta: {
      name: rawJson.name || 'Untitled Sector',
      code: rawJson.code || '',
      subtitle: rawJson.subtitle || '',
      gameMode: rawJson.gameMode || 'extermination',
    },
  };
}

export function serializeMapState(state) {
  const out = structuredClone(state.raw);
  out.gridSize = state.size;
  out.name = state.meta.name;
  out.code = state.meta.code;
  out.subtitle = state.meta.subtitle;
  out.gameMode = state.meta.gameMode;
  out.baseCell = { row: state.baseCell.row, col: state.baseCell.col };
  out.playerSpawnCell = { row: state.playerSpawnCell.row, col: state.playerSpawnCell.col };
  out.environment = {
    ...(out.environment || {}),
    ...state.environment,
  };

  delete out.surfaceLayout;
  delete out.objectLayout;
  delete out.bridges;
  delete out.railBridges;
  delete out.buildings;
  delete out.landmarks3d;
  delete out.powerups;
  delete out.mines;
  delete out.mineSigns;

  if (Array.isArray(state.trains) && state.trains.length > 0) {
    out.trains = structuredClone(state.trains);
  } else {
    delete out.trains;
  }

  if (state.decoration) {
    const deco = structuredClone(state.decoration);
    delete deco.landmarks;
    delete deco.zones;
    const hasProcedural =
      (Array.isArray(deco.paths) && deco.paths.length > 0) ||
      (Array.isArray(deco.exclusions) && deco.exclusions.length > 0);
    if (hasProcedural) {
      out.decoration = deco;
    } else {
      delete out.decoration;
    }
  } else {
    delete out.decoration;
  }

  const bridges = computeBridgeLayout(state.objectGrid, state.surfaceGrid);
  const buildingLayout = computeBuildingLayout(
    state.objectGrid,
    state.environment?.theme || 'urban'
  );
  out.terrain = packTerrain({
    surfaceGrid: state.surfaceGrid,
    objectGrid: state.objectGrid,
    bridges,
    railCurves: state.railCurves || [],
    railTJunctions: state.railTJunctions || [],
    railTJunctionsLeft: state.railTJunctionsLeft || [],
    railBridges: state.railBridges || [],
    fixedObjects: state.fixedObjects || [],
    buildingLayout,
    tacticalStyles: state.tacticalStyles || null,
    objectRotations: state.objectRotations || null,
    landmarks3d: state.landmarks3d || [],
    structures: state.structures || [],
    powerups: state.powerups || [],
    mines: state.mines || [],
    mineSigns: state.mineSigns || [],
    decals: state.decoration?.landmarks || [],
    props: state.props || [],
  });

  return formatMapJson(out);
}

let cachedMapsDirHandle = null;

async function resolveDirForMap(rootDir, relPath, fileName) {
  const parts = String(relPath || '')
    .replace(/\\/g, '/')
    .split('/')
    .filter(Boolean);
  // Find folder like campaign / contracts / survival just before fileName
  const idx = parts.lastIndexOf(fileName);
  const subdir = idx > 0 ? parts[idx - 1] : null;
  if (subdir && rootDir.name !== subdir && ['campaign', 'contracts', 'survival'].includes(subdir)) {
    try {
      return await rootDir.getDirectoryHandle(subdir, { create: false });
    } catch {
      return rootDir;
    }
  }
  return rootDir;
}

export async function saveJsonWithPicker(
  jsonText,
  suggestedName,
  existingHandle = null,
  relPath = null
) {
  if (!jsonText || jsonText.length < 2) {
    throw new Error('Serialized map JSON is empty');
  }

  // Try local producer server endpoint first (direct disk write into public/maps/)
  try {
    const resp = await fetch('/api/save-map', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ relPath, fileName: suggestedName, jsonText }),
    });
    if (resp.ok) {
      const data = await resp.json();
      if (data?.ok) {
        return { handle: null, method: 'server', savedPath: data.path };
      }
    }
  } catch {
    // Not running on producer-server.mjs; fall back to browser FS / download
  }

  if (!window.showSaveFilePicker && !window.showDirectoryPicker) {
    downloadJson(jsonText, suggestedName);
    return { handle: null, method: 'download' };
  }

  const writeToHandle = async (targetHandle) => {
    const writable = await targetHandle.createWritable();
    try {
      await writable.write(jsonText);
      await writable.close();
    } catch (err) {
      await writable.abort?.().catch(() => {});
      throw err;
    }
  };

  const ensureWritePerm = async (h) => {
    if (!h?.queryPermission) return true;
    let perm = await h.queryPermission({ mode: 'readwrite' });
    if (perm !== 'granted' && h.requestPermission) {
      perm = await h.requestPermission({ mode: 'readwrite' });
    }
    return perm === 'granted';
  };

  let handle = existingHandle;
  if (handle && (await ensureWritePerm(handle))) {
    try {
      await writeToHandle(handle);
      return { handle, method: 'fs' };
    } catch (err) {
      if (err?.name !== 'InvalidStateError' && err?.name !== 'NotFoundError') {
        console.error('Direct FS save failed:', err);
        downloadJson(jsonText, suggestedName);
        return { handle: null, method: 'download', fallbackError: err?.message || String(err) };
      }
      handle = null;
    }
  }

  if (window.showDirectoryPicker) {
    if (!cachedMapsDirHandle || !(await ensureWritePerm(cachedMapsDirHandle))) {
      cachedMapsDirHandle = await window.showDirectoryPicker({
        id: 'vanguard-maps',
        mode: 'readwrite',
      });
    }
    try {
      const targetDir = await resolveDirForMap(cachedMapsDirHandle, relPath, suggestedName);
      handle = await targetDir.getFileHandle(suggestedName, { create: true });
      await writeToHandle(handle);
      return { handle, method: 'fs' };
    } catch (err) {
      if (err?.name === 'AbortError') throw err;
      console.error('Direct FS save failed:', err);
      downloadJson(jsonText, suggestedName);
      return { handle: null, method: 'download', fallbackError: err?.message || String(err) };
    }
  }

  handle = await window.showSaveFilePicker({
    id: 'vanguard-maps',
    suggestedName,
    types: [{ description: 'JSON Map File', accept: { 'application/json': ['.json'] } }],
  });

  try {
    await writeToHandle(handle);
    return { handle, method: 'fs' };
  } catch (err) {
    console.error('Direct FS save failed:', err);
    downloadJson(jsonText, suggestedName);
    return { handle: null, method: 'download', fallbackError: err?.message || String(err) };
  }
}

export function downloadJson(jsonText, fileName) {
  const blob = new Blob([jsonText], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.style.display = 'none';
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 5000);
}
