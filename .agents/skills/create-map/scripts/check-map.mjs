#!/usr/bin/env node
// Thin wrapper around scripts/validate-maps.mjs for the create-map skill.
// Usage: node .agents/skills/create-map/scripts/check-map.mjs <map-or-draft.json> [--json]
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../..');
const args = process.argv.slice(2);
if (!args.find((a) => !a.startsWith('--'))) {
  console.error('Usage: node .agents/skills/create-map/scripts/check-map.mjs <map-or-draft.json> [--json]');
  process.exit(2);
}

const validator = path.join(ROOT, 'scripts/validate-maps.mjs');
const res = spawnSync(process.execPath, [validator, ...args], { stdio: 'inherit' });
process.exit(res.status ?? 1);
