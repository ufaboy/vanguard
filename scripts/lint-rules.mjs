/**
 * Enforces project engineering rules from AGENTS.md:
 *   1. i18n completeness and placeholder parity for every game locale
 *   2. English-only source code (no Cyrillic outside locale dictionaries)
 *   3. Zero-bundler / No TS / No React / Astro is:inline & preserve format
 *   4. Visual & performance discipline (no backdrop-filter/blur, no polygonOffsetFactor)
 *   5. Layered terrain invariant (no direct `cell.type =` outside layers.js)
 *   6. UTF-8 BOM & mojibake safety
 *   7. Tracked Blender build outputs in assets/ (sources only)
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { collectAllKeys, loadLocale, placeholders } from './i18n-keys.mjs';

const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', '.astro', 'artifacts', 'vendor']);
const LOCALES_DIR = path.join('public', 'src', 'i18n', 'locales');
const LAYERS_FILE = path.normalize(path.join('public', 'src', 'game', 'terrains', 'layers.js'));
const THIS_FILE = path.normalize(path.join('scripts', 'lint-rules.mjs'));

function walk(dir, exts = null, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (SKIP_DIRS.has(entry.name)) continue;
      walk(full, exts, out);
    } else if (!exts || exts.some((ext) => entry.name.endsWith(ext))) {
      out.push(full);
    }
  }
  return out;
}

function stripCommentsPreserveLines(text, isCss = false) {
  let out = text.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, ' '));
  if (!isCss) {
    out = out.replace(/(^|\s)\/\/.*$/gm, '$1');
  }
  return out;
}

function findLine(text, index) {
  return text.slice(0, index).split('\n').length;
}

async function checkI18nLocales(problems) {
  if (!fs.existsSync(LOCALES_DIR)) return;
  const all = collectAllKeys();
  const localeFiles = fs
    .readdirSync(LOCALES_DIR)
    .filter((f) => f.endsWith('.js'))
    .map((f) => f.slice(0, -3))
    .sort();

  for (const code of localeFiles) {
    let dict;
    try {
      dict = await loadLocale(code);
    } catch (err) {
      problems.push({
        file: path.join(LOCALES_DIR, `${code}.js`),
        message: `Failed to load locale dictionary: ${err.message}`,
      });
      continue;
    }

    const missing = [...all].filter((key) => !Object.hasOwn(dict, key));
    if (missing.length > 0) {
      problems.push({
        file: path.join(LOCALES_DIR, `${code}.js`),
        message: `Missing ${missing.length} i18n key(s) for locale "${code}" (first: "${missing[0]}"). Run: node scripts/i18n-keys.mjs ${code}`,
      });
    }

    for (const key of all) {
      if (!Object.hasOwn(dict, key)) continue;
      const expected = placeholders(key);
      const actual = placeholders(dict[key]);
      if (expected.length !== actual.length || expected.some((p, i) => p !== actual[i])) {
        problems.push({
          file: path.join(LOCALES_DIR, `${code}.js`),
          message: `Placeholder mismatch for "${key}" in "${code}": expected {${expected.join(', ')}}, got {${actual.join(', ')}}`,
        });
      }
    }
  }
}

function checkEnglishOnlySource(problems) {
  const cyrillicRe = /[\u0400-\u04FF]/;
  const files = [
    ...walk('public/src', ['.js', '.css']).filter((f) => !path.normalize(f).startsWith(path.normalize(LOCALES_DIR))),
    ...walk('site/src', ['.astro', '.js', '.mjs']),
    ...walk('scripts', ['.js', '.mjs']),
  ];
  for (const file of files) {
    const text = fs.readFileSync(file, 'utf8');
    const match = cyrillicRe.exec(text);
    if (match) {
      problems.push({
        file,
        line: findLine(text, match.index),
        message: 'Non-English (Cyrillic) text is only allowed in locale dictionaries.',
      });
    }
  }
}

function checkStackAndAstro(problems) {
  const forbiddenTs = walk('.', ['.ts', '.tsx', '.jsx']);
  for (const file of forbiddenTs) {
    problems.push({
      file,
      message: 'TypeScript / JSX files are forbidden (project uses pure Vanilla JS).',
    });
  }

  const pkg = JSON.parse(fs.readFileSync('package.json', 'utf8'));
  const runtimeDeps = Object.keys(pkg.dependencies || {});
  const unexpectedDeps = runtimeDeps.filter((d) => d !== 'three');
  if (unexpectedDeps.length > 0) {
    problems.push({
      file: 'package.json',
      message: `Unexpected runtime dependencies (only "three" is allowed): ${unexpectedDeps.join(', ')}`,
    });
  }

  const astroFiles = walk('site/src', ['.astro']);
  for (const file of astroFiles) {
    const text = fs.readFileSync(file, 'utf8');
    for (const m of text.matchAll(/<(script|style)(\s[^>]*)?>/gi)) {
      const attrs = m[2] || '';
      if (
        !/\bis:inline\b/.test(attrs) &&
        !/\btype\s*=\s*["']application\/ld\+json["']/.test(attrs) &&
        !/\btype\s*=\s*["']importmap["']/.test(attrs)
      ) {
        problems.push({
          file,
          line: findLine(text, m.index),
          message: `Astro <${m[1]}> tag must include \`is:inline\` so Vite never bundles it.`,
        });
      }
    }
    const clientMatch = /\bclient:(?:load|idle|visible|media|only)\b/.exec(text);
    if (clientMatch) {
      problems.push({
        file,
        line: findLine(text, clientMatch.index),
        message: 'Client-side Astro islands (`client:*`) are forbidden.',
      });
    }
    const bodyWithoutFrontmatter = text.replace(/^---[\s\S]*?---\r?\n?/, '');
    const publicImportMatch = /(?:import|from)\s+['"][^'"]*\/public\//.exec(bodyWithoutFrontmatter);
    if (publicImportMatch) {
      problems.push({
        file,
        line: findLine(text, text.indexOf(publicImportMatch[0])),
        message: 'Do not import files from `public/` in client-side Astro markup/scripts.',
      });
    }
  }

  if (fs.existsSync('site/astro.config.mjs')) {
    const cfg = fs.readFileSync('site/astro.config.mjs', 'utf8');
    if (!/format\s*:\s*['"]preserve['"]/.test(cfg)) {
      problems.push({
        file: 'site/astro.config.mjs',
        message: "Astro config must keep `build: { format: 'preserve' }`.",
      });
    }
  }
}

function checkVisualAndTerrain(problems) {
  const jsFiles = walk('public/src', ['.js']);
  const cssAndHtml = [...walk('public/src', ['.css']), 'public/battlefield.html'].filter((f) => fs.existsSync(f));

  for (const file of [...cssAndHtml, ...jsFiles]) {
    const raw = fs.readFileSync(file, 'utf8');
    const isCss = file.endsWith('.css');
    const stripped = file.endsWith('.html') ? raw : stripCommentsPreserveLines(raw, isCss);
    const lines = stripped.split('\n');
    const rawLines = raw.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (rawLines[i]?.includes('lint-rules-ignore')) continue;
      if (/backdrop-filter|backdrop-blur/i.test(lines[i])) {
        problems.push({
          file,
          line: i + 1,
          message: 'CSS `backdrop-filter` / `backdrop-blur` is forbidden over the WebGL canvas.',
        });
      }
    }
  }

  for (const file of jsFiles) {
    const raw = fs.readFileSync(file, 'utf8');
    const stripped = stripCommentsPreserveLines(raw, false);
    const lines = stripped.split('\n');
    const rawLines = raw.split('\n');
    const isLayers = path.normalize(file) === LAYERS_FILE;

    for (let i = 0; i < lines.length; i++) {
      if (rawLines[i]?.includes('lint-rules-ignore')) continue;
      if (/\bpolygonOffsetFactor\b/.test(lines[i])) {
        problems.push({
          file,
          line: i + 1,
          message: '`polygonOffsetFactor` is forbidden (causes isometric depth-slope bleed).',
        });
      }
      if (!isLayers && /\bcell\.type\s*=(?!=)/.test(lines[i])) {
        problems.push({
          file,
          line: i + 1,
          message: 'Never write `cell.type` directly; use `setCellObject` / `setCellSurface` in `terrains/layers.js`.',
        });
      }
    }
  }
}

function checkUtf8AndMojibake(problems) {
  const mojibakeRe = /â€”|â€“|â€™|â€œ|â€\u009d|Ã©|Ã¡|Ã³|Ã±/;
  const files = [
    ...walk('public/src', ['.js', '.css']),
    ...walk('site/src', ['.astro', '.js', '.mjs']),
    ...walk('scripts', ['.js', '.mjs']),
    ...walk('i18n', ['.mjs']),
    'AGENTS.md',
    'package.json',
    'site/README.md',
    'assets/README.md',
  ].filter((f) => fs.existsSync(f));

  for (const file of files) {
    const buf = fs.readFileSync(file);
    if (buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf) {
      problems.push({
        file,
        line: 1,
        message: 'UTF-8 BOM detected (likely written by PowerShell; save as UTF-8 without BOM).',
      });
    }
    if (path.normalize(file) === THIS_FILE) continue;
    const text = buf.toString('utf8');
    const match = mojibakeRe.exec(text);
    if (match) {
      problems.push({
        file,
        line: findLine(text, match.index),
        message: `Possible UTF-8 mojibake sequence detected ("${match[0]}").`,
      });
    }
  }
}

function checkTrackedAssets(problems) {
  const res = spawnSync('git', ['ls-files', 'assets'], { encoding: 'utf8' });
  if (res.status !== 0) return;
  for (const rel of res.stdout.split(/\r?\n/)) {
    if (!rel) continue;
    if (!/\.(py|mjs|md)$/i.test(rel)) {
      problems.push({
        file: rel,
        message: 'Tracked build output or binary in `assets/` (only *.py, *.mjs, *.md sources may be tracked).',
      });
    }
  }
}

export async function checkProjectRules() {
  const problems = [];
  await checkI18nLocales(problems);
  checkEnglishOnlySource(problems);
  checkStackAndAstro(problems);
  checkVisualAndTerrain(problems);
  checkUtf8AndMojibake(problems);
  checkTrackedAssets(problems);
  return problems;
}
