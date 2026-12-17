/**
 * Verifies the release invariants for a change set:
 *   1. `package.json` version is strictly greater than the base version.
 *   2. `site/src/data/changelog.js` has an entry whose `version` equals the new version.
 *
 * Usage:
 *   node scripts/check-version-changelog.mjs                 # pre-commit: staged files vs HEAD (blocking)
 *   node scripts/check-version-changelog.mjs --base <ref>    # PR check: working tree vs <ref> (default origin/main)
 *   node scripts/check-version-changelog.mjs --pr            # shorthand for --base origin/main (falls back to main)
 */
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';

const CHANGELOG_PATH = 'site/src/data/changelog.js';

function git(args) {
  const res = spawnSync('git', args, { encoding: 'utf8' });
  return res.status === 0 ? res.stdout : null;
}

function parseSemver(v) {
  const parts = String(v || '').split('.').map((n) => Number.parseInt(n, 10));
  return parts.length === 3 && parts.every((n) => Number.isInteger(n) && n >= 0) ? parts : null;
}

function isGreater(a, b) {
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return false;
}

const args = process.argv.slice(2);
const baseFlag = args.indexOf('--base');
let baseRef = baseFlag >= 0 ? args[baseFlag + 1] : null;
if (args.includes('--pr') && !baseRef) {
  baseRef = git(['rev-parse', '--verify', '--quiet', 'origin/main']) ? 'origin/main' : 'main';
}
const stagedMode = !baseRef;
if (stagedMode) baseRef = 'HEAD';

// Staged mode reads the index (`:path`); PR mode reads the working tree.
const readCurrent = (file) => (stagedMode ? git(['show', `:${file}`]) : fs.readFileSync(file, 'utf8'));

const baseRaw = git(['show', `${baseRef}:package.json`]);
const currentRaw = readCurrent('package.json');
if (baseRaw === null || currentRaw === null) {
  console.error(`Release check: cannot read package.json from "${baseRef}" or the ${stagedMode ? 'index' : 'working tree'}.`);
  process.exit(1);
}

const baseVersion = JSON.parse(baseRaw).version;
const version = JSON.parse(currentRaw).version;
const baseParts = parseSemver(baseVersion);
const parts = parseSemver(version);
const problems = [];

if (!parts) {
  problems.push(`package.json version "${version}" is not valid SemVer.`);
} else if (baseParts && !isGreater(parts, baseParts)) {
  problems.push(`Version not bumped: package.json is ${version}, base (${baseRef}) is ${baseVersion}.`);
}

const changelog = readCurrent(CHANGELOG_PATH);
const escaped = String(version).replace(/\./g, '\\.');
if (changelog === null || !new RegExp(`"version"\\s*:\\s*"${escaped}"`).test(changelog)) {
  problems.push(`No entry for version ${version} in ${CHANGELOG_PATH}${stagedMode ? ' (is it staged?)' : ''}.`);
}

if (problems.length === 0) {
  console.log(`Release check OK: ${baseVersion} -> ${version} with changelog entry.`);
  process.exit(0);
}

console.error('Release check FAILED:');
for (const p of problems) console.error(`  - ${p}`);
console.error(
  [
    '',
    'Fix:',
    '  1. node scripts/bump-version.mjs          (patch; use --minor for new functionality)',
    `  2. Prepend an English entry for the new version to CHANGELOG_ENTRIES in ${CHANGELOG_PATH}`,
    `  3. git add package.json ${CHANGELOG_PATH}`,
    'See docs/release-workflow.md.',
  ].join('\n'),
);
process.exit(1);
