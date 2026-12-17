/** Map JSON loading, parsing, serialization, and development server and download saving. */
import { identifyShips } from '../../src/game/vehicles/ships.js';
import { unpackTerrain } from '../../src/game/terrains/terrain-format.js';
import { computeBridgeLayout } from './bridge-layout.js';
import { computeBuildingLayout } from './building-layout.js';
import { packTerrain, formatMapJson } from './terrain-pack.js';
import { GRID_SIZE } from './catalog.js';
import { applyWaves } from './waves.js';

const MAP_COLLECTIONS = [
  { label: 'Campaign', indexUrl: '/maps/campaign/index.json' },
  {
    label: 'Survival',
    staticFiles: [
      'maps/survival/paris-last-stand.json',
    ],
  },
  {
    label: 'Contracts',
    staticFiles: [
      'maps/contracts/italian-job.json',
      'maps/contracts/dead-mans-train.json',
      'maps/contracts/the-flood.json',
      'maps/contracts/black-box.json',
      'maps/contracts/last-cargo.json',
      'maps/contracts/vltava-rail-escort.json',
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
        const url = `/${clean}`;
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

export { createBlankMap } from './portable.js';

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
    turrets,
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
    repairStations: (rawJson.repairStations ?? []).map(({row, col, vertical, destructible = false, hp}) => ({
      kind: 'repairStation', row, col, rotation: vertical ? 90 : 0, destructible, hp,
    })),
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
    turrets,
    decoration,
    ships: identifyShips(structuredClone(rawJson.ships ?? [])),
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

export function stationEntries(state) {
  return state.repairStations.map(({row, col, rotation, destructible, hp}) => ({
    row, col, vertical: Boolean(rotation % 180), destructible, ...(hp !== undefined ? { hp } : {}),
  }));
}

export function serializeMapState(state) {
  const out = structuredClone(state.raw);
  // A Producer wave edit must not repack the map's terrain or assign IDs to existing ships.
  if (state.waves?.config) {
    const original = parseMapState(state.raw);
    const unchanged = Object.keys(state).every(key => key === 'raw' || key === 'waves' ||
      JSON.stringify(state[key]) === JSON.stringify(original[key]));
    if (unchanged) return formatMapJson(applyWaves(out, state.waves));
  }
  if (state.repairStations.length) out.repairStations = stationEntries(state);
  else delete out.repairStations;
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
  delete out.turrets;

  if (state.ships?.length) out.ships = structuredClone(state.ships);
  else delete out.ships;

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
    turrets: state.turrets || [],
  });

  if (state.waves) applyWaves(out, state.waves);
  return formatMapJson(out);
}

// Only the producer server injects a write endpoint into the editor document.
export async function saveProjectMap(jsonText, fileName, relPath) {
  const endpoint = document.body.dataset.saveUrl;
  if (!endpoint) throw new Error('Missing development server');
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ relPath, fileName, jsonText }),
  });
  if (!response.ok || !(await response.json()).ok) throw new Error('HTTP ' + response.status);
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
