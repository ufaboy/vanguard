/**
 * Domain 4: Cross-file consistency (campaign.js, index.json, contract/survival manifests, unique IDs) and i18n coverage.
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { CAMPAIGN_MISSIONS } from '../../public/src/game/campaign.js';
import { EnemyClass } from '../../public/src/game/vehicles/tanks.js';
import { normalizeMapDefinition } from '../../public/src/game/levels.js';
import { toTerrainMap } from '../../.agents/skills/create-map/scripts/layered-layout.mjs';

const LOCALES = ['es', 'pt-BR', 'de', 'fr', 'ja', 'ko', 'pl'];

const canonicalEnemy = (type) => EnemyClass[type] || (Object.values(EnemyClass).includes(type) ? type : null);

function tallyEnemies(list) {
  const counts = {};
  for (const type of list) {
    const norm = canonicalEnemy(type);
    if (norm) counts[norm] = (counts[norm] || 0) + 1;
  }
  return counts;
}

function collectMapStrings(rawMap) {
  const strings = [];
  const add = (v) => { if (typeof v === 'string' && v.trim()) strings.push(v); };
  add(rawMap.code);
  add(rawMap.name);
  add(rawMap.subtitle);
  add(rawMap.bossTitle);
  add(rawMap.boss?.title);
  add(rawMap.enemies?.boss?.title);
  for (const enc of rawMap.enemies?.encounters || []) add(enc?.label);
  for (const ent of rawMap.enemies?.entrances || []) add(ent?.label);
  for (const tup of rawMap.terrain?.decal || []) {
    if (tup[0] === 'label' && typeof tup[4] === 'string' && tup[4].trim()) strings.push(tup[4]);
  }
  for (const dec of rawMap.decals || []) {
    if (dec.kind === 'label' && typeof dec.text === 'string' && dec.text.trim()) strings.push(dec.text);
  }
  return [...new Set(strings)];
}

/**
 * Loads all locale dictionaries once for i18n checks.
 * @param {string} root
 */
export async function loadLocaleDictionaries(root) {
  const dicts = new Map();
  for (const locale of LOCALES) {
    const mod = await import(pathToFileURL(path.join(root, `public/src/i18n/locales/${locale}.js`)).href);
    dicts.set(locale, mod.default || mod);
  }
  return dicts;
}

/**
 * Per-map cross-file & i18n check (campaign roster sync + locale translation warnings).
 * @param {object} rawMap
 * @param {Map<string, object>} [localeDicts]
 */
export function validateMapCrossFile(rawMap, localeDicts = null) {
  const errors = [];
  const warnings = [];
  const addErr = (code, message) => errors.push({ code, message });
  const addWarn = (code, message) => warnings.push({ code, message });

  const mission = CAMPAIGN_MISSIONS.find((m) => m.id === rawMap.mapId);
  if (mission) {
    if (mission.enemyTotal < 20 || mission.enemyTotal > 32) {
      addErr('crossfile_campaign_total', `Campaign catalog enemyTotal (${mission.enemyTotal}) outside 20..32`);
    }
    const groups = rawMap.enemies?.encounters || [];
    const pool = groups.length
      ? groups.flatMap((g) => g.enemies || [])
      : (rawMap.enemyPool || rawMap.enemies?.enemyPool || []);
    const poolCounts = tallyEnemies(pool);
    const regular = mission.enemyRoster.filter((g) => g.phase === 'regular').flatMap((g) => Array(g.count).fill(g.type));
    const expected = tallyEnemies(regular);
    const allTypes = new Set([...Object.keys(poolCounts), ...Object.keys(expected)]);
    for (const type of allTypes) {
      if ((poolCounts[type] || 0) !== (expected[type] || 0)) {
        addErr('crossfile_campaign_roster', `Regular roster mismatch vs campaign.js for ${type}: map=${poolCounts[type] || 0}, catalog=${expected[type] || 0}`);
      }
    }
    const initial = rawMap.enemies?.initialSpawnCount ?? 4;
    const cap = rawMap.enemies?.maxConcurrent ?? 8;
    if (initial !== mission.deploymentPlan.initialCount || cap !== mission.deploymentPlan.maxConcurrent) {
      addErr('crossfile_campaign_deploy', `Deployment limits (${initial}/${cap}) differ from campaign.js (${mission.deploymentPlan.initialCount}/${mission.deploymentPlan.maxConcurrent})`);
    }

    const bossPhases = mission.enemyRoster.filter((g) => g.phase === 'boss');
    const runtime = normalizeMapDefinition(toTerrainMap(rawMap));
    if (bossPhases.length > 0) {
      if (rawMap.rules?.spawnSectorBossOnClear !== true && rawMap.spawnSectorBossOnClear !== true) {
        addErr('crossfile_campaign_boss_flag', 'Boss mission must enable spawnSectorBossOnClear: true');
      }
      if (canonicalEnemy(runtime.bossClass) !== canonicalEnemy(bossPhases[0].type)) {
        addErr('crossfile_campaign_boss_type', `Map boss (${runtime.bossClass}) differs from campaign.js (${bossPhases[0].type})`);
      }
      const bc = runtime.bossSpawnCell;
      if (!bc || bc.row < 0 || bc.row > 13 || bc.col < 0 || bc.col >= 40) {
        addErr('crossfile_campaign_boss_cell', `Boss spawn cell must be in northern third (row 0..13): ${JSON.stringify(bc)}`);
      }
    } else if (rawMap.rules?.spawnSectorBossOnClear !== false && rawMap.spawnSectorBossOnClear !== false) {
      addErr('crossfile_campaign_no_boss_flag', 'No-boss mission must explicitly set spawnSectorBossOnClear: false');
    }
  } else if (String(rawMap.mapId || '').startsWith('campaign-')) {
    addErr('crossfile_campaign_missing', `Campaign mapId '${rawMap.mapId}' not found in CAMPAIGN_MISSIONS`);
  }

  if (localeDicts) {
    const keys = collectMapStrings(rawMap);
    const missingByLocale = [];
    for (const [locale, dict] of localeDicts.entries()) {
      const missing = keys.filter((k) => !(k in dict));
      if (missing.length > 0) missingByLocale.push(`${locale}(${missing.length})`);
    }
    if (missingByLocale.length > 0) {
      const missingKeys = [...new Set(
        [...localeDicts.values()].flatMap((dict) => keys.filter((k) => !(k in dict))),
      )];
      addWarn(
        'i18n_missing',
        `Missing translations in ${missingByLocale.join(', ')}: ${missingKeys.map((k) => JSON.stringify(k)).join('; ')}`,
      );
    }
  }

  return { errors, warnings };
}

/**
 * Global cross-file checks across all shipped maps.
 * @param {string} root
 * @param {Array<{ filePath: string, map: object }>} entries
 */
export async function validateAllCrossFile(root, entries) {
  const errors = [];
  const warnings = [];
  const addErr = (code, message) => errors.push({ code, message });

  // 1. Unique mapId and numeric id
  const mapIds = new Map();
  const numIds = new Map();
  for (const { filePath, map } of entries) {
    const rel = path.relative(root, filePath).replace(/\\/g, '/');
    if (!map.mapId) {
      addErr('crossfile_missing_mapId', `${rel}: missing mapId`);
    } else if (mapIds.has(map.mapId)) {
      addErr('crossfile_duplicate_mapId', `Duplicate mapId '${map.mapId}' in ${rel} and ${mapIds.get(map.mapId)}`);
    } else {
      mapIds.set(map.mapId, rel);
    }

    if (map.id == null) {
      addErr('crossfile_missing_id', `${rel}: missing numeric id`);
    } else if (numIds.has(map.id)) {
      addErr('crossfile_duplicate_id', `Duplicate numeric id ${map.id} in ${rel} and ${numIds.get(map.id)}`);
    } else {
      numIds.set(map.id, rel);
    }
  }

  // 2. Campaign index.json sync
  const indexRaw = JSON.parse(await fs.readFile(path.join(root, 'public/maps/campaign/index.json'), 'utf8'));
  const indexFiles = new Set((indexRaw.maps || []).map((m) => path.basename(m)));
  const campaignDirFiles = new Set(
    entries
      .filter((e) => e.filePath.includes(`${path.sep}campaign${path.sep}`))
      .map((e) => path.basename(e.filePath))
  );
  for (const f of campaignDirFiles) {
    if (!indexFiles.has(f)) addErr('crossfile_campaign_index', `Campaign map '${f}' missing from public/maps/campaign/index.json`);
  }
  for (const f of indexFiles) {
    if (!campaignDirFiles.has(f)) addErr('crossfile_campaign_index', `index.json references missing campaign file '${f}'`);
  }

  // 3. Contract manifests sync
  const contractsDir = path.join(root, 'public/src/scenarios/contracts');
  const contractManifestMapIds = new Set();
  for (const dir of await fs.readdir(contractsDir, { withFileTypes: true })) {
    if (!dir.isDirectory()) continue;
    const manifestPath = path.join(contractsDir, dir.name, 'manifest.js');
    try {
      const mod = await import(pathToFileURL(manifestPath).href);
      for (const mId of mod.default?.maps || []) {
        contractManifestMapIds.add(mId);
        if (!mapIds.has(mId)) {
          addErr('crossfile_contract_manifest', `Contract manifest '${dir.name}' references missing mapId '${mId}'`);
        }
      }
    } catch {
      // ignore dirs without manifest.js
    }
  }
  for (const { filePath, map } of entries) {
    if (filePath.includes(`${path.sep}contracts${path.sep}`) && !contractManifestMapIds.has(map.mapId)) {
      addErr('crossfile_contract_unlinked', `Contract map '${map.mapId}' is not referenced by any contract manifest`);
    }
  }

  // 4. Survival manifest sync
  const survivalMod = await import(pathToFileURL(path.join(root, 'public/src/scenarios/survival/manifest.js')).href);
  const survivalMapIds = new Set(survivalMod.default?.maps || []);
  for (const mId of survivalMapIds) {
    if (!mapIds.has(mId)) {
      addErr('crossfile_survival_manifest', `Survival manifest references missing mapId '${mId}'`);
    }
  }
  for (const { filePath, map } of entries) {
    if (filePath.includes(`${path.sep}survival${path.sep}`) && !survivalMapIds.has(map.mapId)) {
      addErr('crossfile_survival_unlinked', `Survival map '${map.mapId}' is not referenced by survival/manifest.js`);
    }
  }

  return { errors, warnings };
}
