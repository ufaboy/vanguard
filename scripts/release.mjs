/**
 * Creates the annotated Git tag and GitHub release for the current `package.json` version
 * using the matching entry in `site/src/data/changelog.js`.
 *
 * Usage:
 *   node scripts/release.mjs            # creates tag, pushes tag, creates GitHub release
 *   node scripts/release.mjs --dry-run  # prints tag, title, and Markdown notes without mutating Git/GitHub
 */
import fs from 'node:fs';
import { spawnSync } from 'node:child_process';
import { CHANGELOG_ENTRIES } from '../site/src/data/changelog.js';

const isDryRun = process.argv.includes('--dry-run');

function htmlParagraphToMarkdown(html) {
  return String(html)
    .replace(/<code[^>]*>([\s\S]*?)<\/code>/gi, '`$1`')
    .replace(/<em[^>]*>([\s\S]*?)<\/em>/gi, '*$1*')
    .replace(/<strong[^>]*>([\s\S]*?)<\/strong>/gi, '**$1**')
    .replace(/<a\s+[^>]*href=["']([^"']+)["'][^>]*>([\s\S]*?)<\/a>/gi, '[$2]($1)')
    .replace(/<[^>]+>/g, '')
    .trim();
}

const { version } = JSON.parse(fs.readFileSync('package.json', 'utf8'));
const tag = `v${version}`;
const entry = CHANGELOG_ENTRIES.find((item) => item?.version === version);

if (!entry) {
  console.error(`Release aborted: no entry for version ${version} in site/src/data/changelog.js.`);
  process.exit(1);
}

const title = `${tag} — ${entry.title}`;
const bodyLines = (entry.paragraphs || []).map(htmlParagraphToMarkdown).filter(Boolean);
const notes = [`## ${entry.title}`, '', ...bodyLines.map((p) => `- ${p}`)].join('\n');

if (isDryRun) {
  console.log(`Tag:   ${tag}`);
  console.log(`Title: ${title}`);
  console.log('--- Notes ---');
  console.log(notes);
  process.exit(0);
}

function runGit(args, label) {
  const res = spawnSync('git', args, { encoding: 'utf8' });
  if (res.status !== 0) {
    console.error(`Release aborted: ${label} failed.\n${res.stderr || res.stdout || ''}`);
    process.exit(res.status ?? 1);
  }
  return res.stdout.trim();
}

const status = runGit(['status', '--porcelain'], 'git status');
if (status.length > 0) {
  console.error('Release aborted: working tree must be clean before creating a release.');
  process.exit(1);
}

const branch = runGit(['rev-parse', '--abbrev-ref', 'HEAD'], 'git branch');
if (branch !== 'main') {
  console.error(`Release aborted: releases must be created on "main" (current branch: "${branch}").`);
  process.exit(1);
}

const tagsOnHead = runGit(['tag', '--points-at', 'HEAD'], 'git tag --points-at HEAD')
  .split(/\r?\n/)
  .map((t) => t.trim())
  .filter(Boolean);

if (!tagsOnHead.includes(tag)) {
  runGit(['tag', '-a', tag, '-m', `Release ${tag}`], `git tag -a ${tag}`);
}

const pushRes = spawnSync('git', ['push', 'origin', tag], { stdio: 'inherit' });
if (pushRes.status !== 0) {
  console.error(`Release aborted: git push origin ${tag} failed.`);
  process.exit(pushRes.status ?? 1);
}

const ghRes = spawnSync(
  'gh',
  ['release', 'create', tag, '--title', title, '--notes-file', '-'],
  { input: notes, stdio: ['pipe', 'inherit', 'inherit'], encoding: 'utf8' }
);
if (ghRes.status !== 0) {
  console.error(`Release aborted: gh release create failed.`);
  process.exit(ghRes.status ?? 1);
}
