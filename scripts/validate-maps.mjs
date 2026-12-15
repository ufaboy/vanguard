#!/usr/bin/env node
/**
 * Unified map validator across all 4 domains:
 *   1. Schema, terrain integrity, entity catalogs, layer compatibility, overlaps
 *   2. Geometry, roads, bridges, railroads, strict decorate-map prop/decal rules
 *   3. Gameplay invariants, connectivity, mines, HQ cover, tactical heuristics
 *   4. Cross-file consistency (campaign.js, index.json, manifests, unique IDs) & i18n
 *
 * Usage:
 *   node scripts/validate-maps.mjs [--json] [--summary] [file1.json ...]
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { validateSchema } from './map-validation/schema.mjs';
import { validateGeometry } from './map-validation/geometry.mjs';
import { validateGameplay } from './map-validation/gameplay.mjs';
import { loadLocaleDictionaries, validateMapCrossFile, validateAllCrossFile } from './map-validation/crossfile.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const MAP_DIRS = [
  path.join(ROOT, 'public/maps/campaign'),
  path.join(ROOT, 'public/maps/contracts'),
  path.join(ROOT, 'public/maps/survival'),
];

function parseArgs(argv) {
  const asJson = argv.includes('--json');
  const summaryOnly = argv.includes('--summary');
  const targets = argv.filter((a) => !a.startsWith('--')).map((a) => path.resolve(process.cwd(), a));
  return { asJson, summaryOnly, targets };
}

async function collectAllMaps() {
  const files = [];
  for (const dir of MAP_DIRS) {
    let entries = [];
    try {
      entries = await fs.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (!entry.isFile() || !entry.name.endsWith('.json') || entry.name === 'index.json') continue;
      files.push(path.join(dir, entry.name));
    }
  }
  return files.sort();
}

export async function validateSingleMap(rawMap, localeDicts = null) {
  const schemaErrors = validateSchema(rawMap);
  let geom = { errors: [], warnings: [] };
  let game = { errors: [], warnings: [], metrics: {} };
  let cross = { errors: [], warnings: [] };

  // Run deeper domain checks when terrain/draft is parseable
  const fatalSchema = schemaErrors.some((e) => e.code === 'schema_draft_parse' || e.code === 'schema_missing_terrain');
  if (!fatalSchema) {
    geom = validateGeometry(rawMap);
    game = validateGameplay(rawMap);
    cross = validateMapCrossFile(rawMap, localeDicts);
  }

  return {
    mapId: rawMap.mapId || '(unnamed)',
    name: rawMap.name || '',
    errors: [...schemaErrors, ...geom.errors, ...game.errors, ...cross.errors],
    warnings: [...geom.warnings, ...game.warnings, ...cross.warnings],
    metrics: game.metrics,
  };
}

export async function checkMaps(root = ROOT) {
  const prevCwd = process.cwd();
  process.chdir(root);
  try {
    const files = await collectAllMaps();
    const loaded = [];
    const errors = [];
    for (const filePath of files) {
      const rel = path.relative(root, filePath).replace(/\\/g, '/');
      const map = JSON.parse(await fs.readFile(filePath, 'utf8'));
      loaded.push({ filePath, map });
      const res = await validateSingleMap(map, null);
      for (const e of res.errors) {
        errors.push({ file: rel, code: e.code, message: e.message });
      }
    }
    const globalCross = await validateAllCrossFile(root, loaded);
    for (const e of globalCross.errors) {
      errors.push({ file: 'public/maps', code: e.code, message: e.message });
    }
    return { mapsChecked: files.length, errors };
  } finally {
    process.chdir(prevCwd);
  }
}

async function main() {
  const { asJson, summaryOnly, targets } = parseArgs(process.argv.slice(2));
  const isAllMode = targets.length === 0;
  const files = isAllMode ? await collectAllMaps() : targets;
  const localeDicts = await loadLocaleDictionaries(ROOT);

  const loaded = [];
  const results = [];

  for (const filePath of files) {
    const rel = path.relative(ROOT, filePath).replace(/\\/g, '/');
    const raw = await fs.readFile(filePath, 'utf8');
    const map = JSON.parse(raw);
    loaded.push({ filePath, map });
    const res = await validateSingleMap(map, localeDicts);
    results.push({ file: rel, ...res });
  }

  let globalCross = { errors: [], warnings: [] };
  if (isAllMode) {
    globalCross = await validateAllCrossFile(ROOT, loaded);
  }

  const totalErrors = results.reduce((s, r) => s + r.errors.length, 0) + globalCross.errors.length;
  const totalWarnings = results.reduce((s, r) => s + r.warnings.length, 0) + globalCross.warnings.length;

  if (asJson) {
    console.log(JSON.stringify({
      mapsChecked: results.length,
      totalErrors,
      totalWarnings,
      global: globalCross,
      maps: results,
    }, null, 2));
  } else if (summaryOnly) {
    const errByCode = new Map();
    const warnByCode = new Map();
    const record = (mapObj, source, item) => {
      if (!mapObj.has(item.code)) mapObj.set(item.code, []);
      mapObj.get(item.code).push({ source, message: item.message });
    };
    for (const r of results) {
      for (const e of r.errors) record(errByCode, r.file, e);
      for (const w of r.warnings) record(warnByCode, r.file, w);
    }
    for (const e of globalCross.errors) record(errByCode, 'GLOBAL', e);
    for (const w of globalCross.warnings) record(warnByCode, 'GLOBAL', w);

    const passedCount = results.filter((r) => r.errors.length === 0).length;
    console.log(`Checked ${results.length} map(s): ${passedCount} passed (0 errors), ${results.length - passedCount} failed.`);
    console.log(`Total: ${totalErrors} error(s), ${totalWarnings} warning(s).\n`);

    if (errByCode.size > 0) {
      console.log('=== ERRORS BY CODE ===');
      for (const [code, items] of [...errByCode.entries()].sort((a, b) => b[1].length - a[1].length)) {
        const filesSet = [...new Set(items.map((i) => i.source))];
        console.log(`  [${code}] ${items.length}x across ${filesSet.length} target(s)`);
        for (const ex of items.slice(0, 5)) {
          console.log(`    - ${ex.source}: ${ex.message}`);
        }
        if (items.length > 5) console.log(`    ... (+${items.length - 5} more)`);
      }
      console.log('');
    }
    if (warnByCode.size > 0) {
      console.log('=== WARNINGS BY CODE ===');
      for (const [code, items] of [...warnByCode.entries()].sort((a, b) => b[1].length - a[1].length)) {
        const filesSet = [...new Set(items.map((i) => i.source))];
        console.log(`  [${code}] ${items.length}x across ${filesSet.length} target(s)`);
        for (const ex of items.slice(0, 3)) {
          console.log(`    - ${ex.source}: ${ex.message}`);
        }
        if (items.length > 3) console.log(`    ... (+${items.length - 3} more)`);
      }
    }
  } else {
    for (const r of results) {
      const status = r.errors.length ? `FAIL (${r.errors.length} err, ${r.warnings.length} warn)` : `OK (${r.warnings.length} warn)`;
      console.log(`${r.file} [${r.mapId}]: ${status}`);
      for (const e of r.errors) console.log(`  ERROR [${e.code}] ${e.message}`);
      for (const w of r.warnings) console.log(`  WARN  [${w.code}] ${w.message}`);
    }
    for (const e of globalCross.errors) console.log(`GLOBAL ERROR [${e.code}] ${e.message}`);
    for (const w of globalCross.warnings) console.log(`GLOBAL WARN  [${w.code}] ${w.message}`);
    console.log(totalErrors ? `\nFAIL: ${totalErrors} error(s), ${totalWarnings} warning(s)` : `\nOK (${totalWarnings} warning(s))`);
  }

  process.exitCode = totalErrors > 0 ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
