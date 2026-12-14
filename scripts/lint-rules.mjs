/**
 * Enforces project engineering rules from AGENTS.md:
 *   1. i18n completeness and placeholder parity for every game locale
 *   2. English-only source code (no Cyrillic outside locale dictionaries)
 *   3. Zero-bundler / No TS / No React / Astro is:inline & preserve format
 *   4. Visual & performance discipline (no backdrop-filter/blur, no polygonOffsetFactor)
 *   5. Layered terrain invariant (no direct `cell.type =` outside layers.js)
 *   6. UTF-8 BOM & mojibake safety
 *   7. Tracked Blender build outputs in assets/ (sources only)
 *   8. Scenario boundaries (docs/scenario-system): imports, manifests, wall clocks, DOM
 */
import fs from 'node:fs';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { collectAllKeys, loadLocale, placeholders } from './i18n-keys.mjs';
import { unpackTerrain } from '../public/src/game/terrains/terrain-format.js';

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

const SRC = path.normalize(path.join('public', 'src'));
const SCENARIOS_DIR = path.join(SRC, 'scenarios');
const SCENARIO_API_DIR = path.join(SRC, 'scenario-api');
const SCENARIO_RUNTIME_DIR = path.join(SRC, 'game', 'scenario-runtime');
const ENGINE_DIR = path.join(SRC, 'game');
const SIM_DIR = path.join(SRC, 'sim');
/** Folders where engine code may not name a scenario: it runs whatever manifest it is given. */
const SCENARIO_AGNOSTIC_DIRS = [path.join(SRC, 'game', 'engine'), SCENARIO_RUNTIME_DIR];
const SCENARIO_ID_RE = /['"`](?:contract|survival|campaign)-[a-z0-9][a-z0-9-]*['"`]/;
const I18N_INDEX = path.join(SRC, 'i18n', 'index.js');
const IMPORT_RE = /\b(?:import|export)\s[^'";]*?from\s*['"]([^'"]+)['"]|\bimport\s*\(\s*['"]([^'"]+)['"]\s*\)|\bimport\s+['"]([^'"]+)['"]/g;
const WALL_CLOCK_RE = /\b(?:setTimeout|setInterval|requestAnimationFrame|Date\.now|performance\.now)\b/;
const DOM_RE = /\b(?:document|window|localStorage|sessionStorage)\s*[.[]/;
const inside = (file, dir) => file === dir || file.startsWith(dir + path.sep);

/** Owner of a file under scenarios/: 'registry', 'shared', 'campaign', 'survival' or 'contracts/<id>'. */
function scenarioOwner(file) {
  const parts = path.relative(SCENARIOS_DIR, file).split(path.sep);
  if (parts.length === 1) return parts[0].replace(/\.js$/, '');
  return parts[0] === 'contracts' ? `contracts/${parts[1]}` : parts[0];
}

/** Which import targets a file under scenarios/ may use; returns an error message or null. */
function scenarioImportProblem(file, spec, target, dynamic) {
  if (!target) return `Scenario code may not import "${spec}"; use the Scenario API.`;
  if (inside(target, SCENARIO_API_DIR) || target === I18N_INDEX) return null;
  const owner = scenarioOwner(file);
  if (owner === 'registry') {
    return inside(target, SCENARIOS_DIR) && path.basename(target) === 'manifest.js'
      ? null : 'The registry may import only manifests.';
  }
  const targetOwner = inside(target, SCENARIOS_DIR) ? scenarioOwner(target) : null;
  if (path.basename(file) === 'manifest.js') {
    // The lazy `entry: () => import('./index.js')` is the one way a manifest reaches gameplay code.
    return dynamic && targetOwner === owner
      ? null : 'Manifests import only the Scenario API and i18n/index.js, plus `import()` of their own entry.';
  }
  if (targetOwner === owner || targetOwner === 'shared') return null;
  return `Scenario "${owner}" may not import "${spec}" (own directory, scenarios/shared/, the Scenario API and i18n only).`;
}

/**
 * Scenario boundaries (docs/scenario-system/plan.en.md, sections 3-5):
 * - scenario files import the Scenario API, `i18n/index.js`, their own scenario directory and
 *   `scenarios/shared/`; never another scenario's files, engine modules or `three`;
 * - manifests import only the API and `i18n/index.js`, plus `import()` of their own entry;
 *   the registry imports only manifests;
 * - the API module imports only itself and `i18n/index.js`;
 * - scenario code, the API and the runtime never use timers or wall clocks; scenario code and
 *   the API never touch the DOM or browser storage;
 * - engine modules under `game/` and `sim/` never import `scenarios/` (the application passes
 *   manifests in), and `game/engine/` and the runtime never name a scenario ID;
 * - every `manifest.js` under `scenarios/` is listed in `scenarios/registry.js`.
 */
function checkScenarioBoundaries(problems) {
  for (const raw of walk(SRC, ['.js'])) {
    const file = path.normalize(raw);
    const isScenario = inside(file, SCENARIOS_DIR);
    const isApi = inside(file, SCENARIO_API_DIR);
    const isRuntime = inside(file, SCENARIO_RUNTIME_DIR);
    const isEngine = inside(file, ENGINE_DIR) || inside(file, SIM_DIR);
    if (!isScenario && !isApi && !isEngine) continue;
    const text = stripCommentsPreserveLines(fs.readFileSync(file, 'utf8'));
    if (SCENARIO_AGNOSTIC_DIRS.some((dir) => inside(file, dir))) {
      const lines = text.split('\n');
      for (let i = 0; i < lines.length; i++) {
        if (SCENARIO_ID_RE.test(lines[i])) {
          problems.push({ file, line: i + 1, message: 'Engine code may not name a scenario; declare what it needs in the manifest or the Scenario API.' });
        }
      }
    }
    for (const m of text.matchAll(IMPORT_RE)) {
      const spec = m[1] || m[2] || m[3];
      const target = spec.startsWith('.') ? path.normalize(path.join(path.dirname(file), spec)) : null;
      let message = null;
      if (isEngine && target && inside(target, SCENARIOS_DIR)) {
        message = 'Engine modules must not import scenarios/; the application passes manifests in.';
      } else if (isApi && !(target && (inside(target, SCENARIO_API_DIR) || target === I18N_INDEX))) {
        message = 'The Scenario API module may import only itself and i18n/index.js.';
      } else if (isScenario) {
        message = scenarioImportProblem(file, spec, target, Boolean(m[2]));
      }
      if (message) problems.push({ file, line: findLine(text, m.index), message });
    }
    if (!isScenario && !isApi && !isRuntime) continue;
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
      if (WALL_CLOCK_RE.test(lines[i])) {
        problems.push({ file, line: i + 1, message: 'Scenario code and the runtime use simulation time only (no timers or wall clocks).' });
      }
      if (!isRuntime && DOM_RE.test(lines[i])) {
        problems.push({ file, line: i + 1, message: 'Scenario code may not touch the DOM or browser storage.' });
      }
    }
  }
  const registry = path.join(SCENARIOS_DIR, 'registry.js');
  const listed = new Set();
  for (const m of stripCommentsPreserveLines(fs.readFileSync(registry, 'utf8')).matchAll(IMPORT_RE)) {
    const spec = m[1] || m[2] || m[3];
    if (spec.startsWith('.')) listed.add(path.normalize(path.join(SCENARIOS_DIR, spec)));
  }
  for (const raw of walk(SCENARIOS_DIR, ['.js'])) {
    const file = path.normalize(raw);
    if (path.basename(file) === 'manifest.js' && !listed.has(file)) {
      problems.push({ file, line: 1, message: 'Every scenario manifest must be listed in scenarios/registry.js.' });
    }
  }
}

function checkMapTurrets(problems) {
  const dirs = [
    path.join('public', 'maps', 'campaign'),
    path.join('public', 'maps', 'contracts'),
    path.join('public', 'maps', 'survival'),
  ];
  for (const dir of dirs) {
    if (!fs.existsSync(dir)) continue;
    for (const file of fs.readdirSync(dir)) {
      if (!file.endsWith('.json') || file === 'index.json') continue;
      const fullPath = path.join(dir, file);
      const data = JSON.parse(fs.readFileSync(fullPath, 'utf8'));
      const unpacked = unpackTerrain(data.terrain, data.gridSize || 40);
      for (const turret of unpacked.turrets) {
        const obj = unpacked.objectGrid[turret.row]?.[turret.col];
        if (obj != null) {
          problems.push({
            file: fullPath,
            message: `Defense turret (${turret.type}) at [${turret.row},${turret.col}] overlaps grid object (${obj}).`,
          });
        }
      }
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
  checkScenarioBoundaries(problems);
  checkMapTurrets(problems);
  return problems;
}
