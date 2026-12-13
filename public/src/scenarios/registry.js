/**
 * Scenario registry: the explicit list of every built-in scenario manifest. Manifests are
 * lightweight (no `three`, DOM or engine imports); gameplay code loads through `entry` only at
 * launch. Workshop maps are not listed by ID: every custom map runs the Workshop scenario.
 *
 * Validated when this module loads: an invalid manifest, a duplicate ID or a map claimed by two
 * scenarios throws with every problem listed.
 */
import { validateManifest } from '../scenario-api/index.js';
import campaign from './campaign/manifest.js';
import survival from './survival/manifest.js';
import lastCargo from './contracts/last-cargo/manifest.js';
import vltavaRailEscort from './contracts/vltava-rail-escort/manifest.js';
import italianJob from './contracts/italian-job/manifest.js';
import deadMansTrain from './contracts/dead-mans-train/manifest.js';
import theFlood from './contracts/the-flood/manifest.js';
import blackBox from './contracts/black-box/manifest.js';
import workshop from './workshop/manifest.js';

const MANIFESTS = [campaign, survival, lastCargo, vltavaRailEscort, italianJob, deadMansTrain, theFlood, blackBox, workshop];

function buildMapIndex(manifests) {
  const problems = manifests.flatMap(validateManifest);
  const ids = new Set();
  const byMap = new Map();
  for (const manifest of manifests) {
    if (ids.has(manifest.id)) problems.push(`"${manifest.id}": duplicate scenario id`);
    ids.add(manifest.id);
    for (const mapId of manifest.maps || []) {
      const owner = byMap.get(mapId);
      if (owner) problems.push(`"${manifest.id}": map "${mapId}" is already claimed by "${owner.id}"`);
      else byMap.set(mapId, Object.freeze(manifest));
    }
  }
  if (problems.length) throw new Error(`Scenario registry is invalid:\n  ${problems.join('\n  ')}`);
  return byMap;
}

const BY_MAP = buildMapIndex(MANIFESTS);

const WORKSHOP = Object.freeze(workshop);

/** The manifest of the built-in scenario that runs `mapId`, or null. */
export function scenarioForMap(mapId) {
  return BY_MAP.get(mapId) || null;
}

/**
 * The manifest that runs a loaded sector: the Workshop scenario for maps from the editor and the
 * Workshop library (their IDs may repeat a built-in map's), otherwise the one listing its map.
 */
export function scenarioForSector(sector) {
  if (!sector) return null;
  return sector.isCustomMap ? WORKSHOP : scenarioForMap(sector.mapId);
}
