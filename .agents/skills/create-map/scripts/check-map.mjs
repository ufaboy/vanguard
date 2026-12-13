#!/usr/bin/env node
// One entry point for every per-map check. Accepts a shipped map (`terrain`) or an authoring draft
// (`surfaceLayout` / `objectLayout`).
//
//   node .agents/skills/create-map/scripts/check-map.mjs <map-or-draft.json> [--json]
//
// Sections:
//   contract  the map works in the game: spawn, HQ, reachable entrances / patrols, breaches that shorten a
//             route, roster and limits vs the campaign plan, decoration accepted by the renderer (checks/contract.mjs)
//   layout    the map is drawn cleanly: road stubs, objects cutting roads, decoration on solid tiles,
//             railroad rules (checks/layout.mjs)
//   tactics   it plays well: open squares, single overwatch cell, ambush cover per sector, HQ cover
//             (checks/tactics.mjs; heuristics)
// Errors and issues fail the run (exit 1); warnings are printed but do not.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inspectMap } from './checks/contract.mjs';
import { auditMap } from './checks/layout.mjs';
import { tacticsCheck } from './checks/tactics.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const args = process.argv.slice(2);
const asJson = args.includes('--json');
const target = args.find((arg) => !arg.startsWith('--'));
if (!target) {
  console.error('Usage: node .agents/skills/create-map/scripts/check-map.mjs <map-or-draft.json> [--json]');
  process.exit(2);
}
const file = path.resolve(target);
const map = JSON.parse(fs.readFileSync(file, 'utf8'));

let contract;
let layout;
let tactics;
try {
  contract = await inspectMap(ROOT, file);
  layout = auditMap(file);
  tactics = tacticsCheck(map);
} catch (error) {
  console.error(`${map.mapId || target}: ${error.message}`);
  process.exit(2);
}

const round = (n) => +n.toFixed(2);
const overwatch = tactics.bestOverwatch && {
  ...tactics.bestOverwatch,
  share: round(tactics.bestOverwatch.share),
  perRoute: tactics.bestOverwatch.perRoute.map(round),
};
const failures = contract.errors.length + layout.issues.length + tactics.issues.length;

if (asJson) {
  console.log(JSON.stringify({
    mapId: map.mapId,
    contract,
    layout: layout.issues,
    layoutWarnings: layout.warnings,
    tactics: { ...tactics, bestOverwatch: overwatch },
    failures,
  }, null, 2));
} else {
  const list = (items) => items.map((line) => `    ${line}`).join('\n');
  console.log(`${map.mapId} (${map.name})`);
  console.log(`  contract: ${contract.errors.length} error(s), ${contract.warnings.length} warning(s)` +
    ` [${contract.regularEnemies} enemies, ${contract.reachableCells}/${contract.openCells} open cells reachable]`);
  if (contract.errors.length) console.log(list(contract.errors.map((e) => `error: ${e}`)));
  if (contract.warnings.length) console.log(list(contract.warnings.map((w) => `warning: ${w}`)));
  console.log(`  layout: ${layout.issues.length} issue(s)`);
  if (layout.warnings.length) console.log(list(layout.warnings.map(w => 'warning: ' + w)));
  if (layout.issues.length) console.log(list(layout.issues.map((i) => `[${i.type}] ${i.message}`)));
  console.log(`  tactics: ${tactics.issues.length} issue(s)` +
    ` [routes ${tactics.routes.map((r) => `${r.id} ${r.length}${r.reachesBase ? '' : ' (no open path)'}`).join(', ')};` +
    ` best overwatch (${overwatch.row},${overwatch.col}) sees ${Math.round(overwatch.share * 100)}%, per route ${overwatch.perRoute.join(' / ')}]`);
  if (tactics.issues.length) console.log(list(tactics.issues));
  console.log(failures ? `FAIL: ${failures} problem(s)` : 'OK');
}
process.exitCode = failures ? 1 : 0;
