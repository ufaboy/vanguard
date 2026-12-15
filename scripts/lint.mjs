import fs from 'fs';
import path from 'path';
import { spawnSync } from 'child_process';
import { checkMissingMethods } from './lint-methods.mjs';
import { checkDeadCode } from './lint-dead-code.mjs';
import { checkModelCompression } from './lint-models.mjs';
import { checkProjectRules } from './lint-rules.mjs';
import { checkCatalogInvariants } from './lint-catalog.mjs';
import { checkMaps } from './validate-maps.mjs';

function getJsFiles(dir, extensions = ['.js']) {
  let results = [];
  if (!fs.existsSync(dir)) return results;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results = results.concat(getJsFiles(full, extensions));
    } else if (entry.isFile() && extensions.some((ext) => entry.name.endsWith(ext))) {
      results.push(full);
    }
  }
  return results;
}

const files = getJsFiles('public/src');
let failed = 0;
for (const file of files) {
  const res = spawnSync(process.execPath, ['--check', file], { stdio: 'inherit' });
  if (res.status !== 0) failed++;
}

if (failed > 0) {
  console.error(`Lint failed on ${failed} file(s).`);
  process.exit(1);
}

const missing = checkMissingMethods(files);
for (const problem of missing) {
  console.error(`${problem.file}:${problem.line}  ${problem.message}`);
}
if (missing.length > 0) {
  console.error(`Lint failed: ${missing.length} call(s) to undefined methods.`);
  process.exit(1);
}

// Tests, scripts, the dev tools (Codex, showcase), the HTML entries and the Astro pages may use
// source exports, so they count as consumers.
const htmlFiles = fs
  .readdirSync('public')
  .filter((name) => name.endsWith('.html'))
  .map((name) => path.join('public', name));
const consumers = [
  ...getJsFiles('tests', ['.js', '.mjs']),
  ...getJsFiles('scripts', ['.js', '.mjs']),
  ...getJsFiles('public/editor/src', ['.js']),
  ...getJsFiles('codex', ['.js']),
  ...getJsFiles('showcase', ['.js']),
  ...htmlFiles,
  ...getJsFiles('site/src', ['.astro', '.js', '.mjs']),
].filter((file) => fs.existsSync(file));
const dead = checkDeadCode(files, consumers);
for (const problem of dead) {
  console.error(`${problem.file}:${problem.line}  ${problem.message}`);
}
if (dead.length > 0) {
  console.error(`Lint failed: ${dead.length} unused import(s), export(s), method(s) or field(s).`);
  process.exit(1);
}

const uncompressed = checkModelCompression();
for (const problem of uncompressed) {
  console.error(`${problem.file}  ${problem.message}`);
}
if (uncompressed.length > 0) {
  console.error(
    `Lint failed: ${uncompressed.length} uncompressed model problem(s). ` +
      'Run node scripts/optimize-models.mjs --world <file> (tanks: pnpm run optimize-models).'
  );
  process.exit(1);
}

const ruleProblems = await checkProjectRules();
for (const problem of ruleProblems) {
  console.error(`${problem.file}${problem.line ? `:${problem.line}` : ''}  ${problem.message}`);
}
if (ruleProblems.length > 0) {
  console.error(`Lint failed: ${ruleProblems.length} project rule violation(s).`);
  process.exit(1);
}

const catalogProblems = await checkCatalogInvariants();
for (const problem of catalogProblems) {
  console.error(`${problem.file}  ${problem.message}`);
}
if (catalogProblems.length > 0) {
  console.error(`Lint failed: ${catalogProblems.length} catalog invariant failure(s).`);
  process.exit(1);
}

const mapCheck = await checkMaps();
for (const problem of mapCheck.errors) {
  console.error(`${problem.file}  [${problem.code}] ${problem.message}`);
}
if (mapCheck.errors.length > 0) {
  console.error(`Lint failed: ${mapCheck.errors.length} map validation error(s).`);
  process.exit(1);
}

console.log(
  `Lint passed: checked ${files.length} source files and ${mapCheck.mapsChecked} maps successfully (syntax + method calls + unused code + compressed models + project rules + catalog invariants + maps).`
);

