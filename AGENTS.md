# AGENTS.md — Project Engineering Rules & Workflow

## 1. Core Project Rules (CRITICAL)

- **No Unrequested Tests**: Do NOT write or add tests unless the user explicitly asks for them.
- **User Balance Edits & Test Policy**: Users may tune constants and code directly. Treat runtime values as the source of truth; docs may lag. Preserve unrelated tuning and report mismatches instead of reverting. **Tests MUST verify formulas, mechanics, and invariants** (synthetic fixtures, dynamic imports, capability invariants) — **never hardcode tunable balance numbers** (HP, armour, damage, reload, speeds, prices, hits-to-kill) in assertions.

1. **Language Policy (English Source, Localized UI)**:
   - **All source content — UI text, HUD labels, banners, comments, identifiers, docs — MUST be in English.** English is the source language and fallback.
   - **Translations live only in locale dictionaries**: game UI in `public/src/i18n/locales/<locale>/*.js` (merged by `<locale>.js`) and static pages in `i18n/pages/<locale>.mjs` (keyed by English text). Never hardcode non-English strings elsewhere (`dist/site/` is build output).
   - **Every new user-facing string goes through i18n**: wrap with `t('English text', { param })` on render, or `N_('English text')` in catalogs and translate on display with `t(value)`. Add translations for **every** extra locale (`es`, `pt-BR`, `de`, `fr`, `ja`, `ko`, `pl`; `node scripts/i18n-keys.mjs <locale>` lists missing keys). On static pages (`site/src/pages/`), wrap text in `t(...)` and add entries to `i18n/pages/<locale>/*.mjs`; `pnpm run build:site` fails on missing keys.
   - **Chat Communication**: You may reply in the user's preferred language in chat while keeping all repo files (except locale dictionaries) in English.
2. **Pure Vanilla JavaScript Stack (Zero Bundler / No Vite)**:
   - Strictly **Vanilla JS (Native ES Modules, `.js`)**, **HTML5 (`<script type="importmap">`)**, **Pure CSS (`public/src/index.css`)**, **Dev Servers** (`pnpm run dev`: Astro on port 3000; `pnpm start`: builds then serves `dist/site` on port 3000; `pnpm run producer`: serves repo root on port 3001 for dev tools), and **Three.js (`three` is the sole runtime dependency)**.
   - **Do NOT use TypeScript (`.ts`, `.tsx`) or React** anywhere.
   - **Game stays bundler-free**: `public/battlefield.html`, `public/src/`, `public/vendor/`, and game assets are served as written — never import through Vite or add a bundler/build step for the game.
   - **Astro (and its Vite) is allowed only for static SEO pages** in `site/` (see `site/README.md`): `<script>`/`<style>` must be `is:inline`, no client-side islands or framework components, `build.format: 'preserve'`, `../public` assets untouched, missing translation keys fail the build.
3. **Visual & Performance Discipline**:
   - **No CSS `backdrop-filter` / `backdrop-blur`** over the WebGL canvas (triggers expensive per-frame framebuffer readbacks). Use high-opacity solid surfaces (e.g., `bg-[#0B0F17]/95`) with crisp borders.
   - Maintain hardware WebGL and software WebGL fallback (`isSoftwareGl` in `TankGameEngine`).
   - **Flat ground layers** (roads, markings, sand/mud, water, ice, decals, scorch marks) separate by height plus at most a small `polygonOffsetUnits`. **Never use `polygonOffsetFactor`**: steep isometric depth slope pulls the layer over objects above it. Tracked tanks render at `TANK_RIDE_HEIGHT` (`constants.js`), above the highest flat ground layer.
   - **Static procedural props from many primitives** (bridges, HQ workshop) use `mergeStaticMeshes` (`public/src/game/render/static-merge.js`): one draw per material for shadow casters. Do not merge props spread across the map (e.g., perimeter ring) or frustum culling breaks.
4. **5-Track × 5-Level Player Component System & Standalone Modules**:
   - **Player Tank Components MUST have 5 levels (Tiers 1–5)** across all 5 core tracks:
     - **Cannon**: `CANNON_Mk1`..`CANNON_Mk5` (`Cannon Mk1`..`Cannon Mk5`, short Roman `I`..`V`)
     - **Chassis**: `CH1`..`CH5` | **Frame**: `F1`..`F5` | **Engine**: `E1`..`E5` | **Armor**: `A1`..`A5`
   - **Enemy Tank Components**: Standard player components plus enemy-exclusive ones (guns `AUTOCANNON`, `HOWITZER`, `FLAMETHROWER`, `BOSS_DUAL`, `HYDRA_MLRS`, `INFERNO_THERMO`, `NONE`; chassis `CH_HOVER`, `CH_SCOUT`, `CH_TITAN`, `CH_HYDRA`, `CH_INFERNO`, `CH_COLOSSUS`; frames `F_RAM`, `F_TITAN`, `F_HYDRA`, `F_INFERNO`, `F_BASTION`; engines `E_NITRO`, `E_OMEGA`, `E_INFERNO`, `E_SINGULARITY`; armour `A0`, `A_STEALTH`, `A_OMEGA`, `A_HYDRA`, `A_INFERNO`, `A_AEGIS`).
   - **Optional Modules (`OPTIONAL_EQUIPMENT`)**: Standalone, no upgrade levels (`leveled: false`), each with its own mechanic (`APS_MODULE`, `ROCKET_LAUNCHER`, `REPAIR_KIT_MOD`, `MINE_LAYER`, `WARHEAD`, `JAMMER`, `BUILDER_KIT`, `DOZER_BLADE`, `CLOAK`).
   - **Visibly Distinct 3D Tank Upgrades**: Every tier `1..5` across all 5 tracks and active modules (`APS`, `MISSILE`) must have a clearly visible 3D representation on the player tank rig in `public/src/game/render/models.js`.
5. **Vehicle Configurations Folder (`public/src/game/vehicles/`)**:
   - All vehicles — **tanks** (`tanks.js`), **aircraft** (`aircraft.js`), **drones** (`drones.js`), and **trains** (`trains.js`) — MUST store their configurations in `public/src/game/vehicles/`.
   - **Ordnance / weapons** (missiles, bombs, mines, artillery shells) are NOT vehicles and remain in `constants.js` / `components/`.
6. **Tank Stats = Type Base + Components + Modules; Models Only Take Guidance From Them**:
   - Every tank type has a **base** (`base: tankBase({...})` in `public/src/game/vehicles/tanks.js`): `hp`, `mass`, per-side `armor` (`front` / `left` / `right` / `rear`), `sightRadius`, and `radioAlertRadius`. Final stats are computed **only** in `computeTankStats(loadout, base)` (`public/src/game/constants.js`):
     1. **HP** = `base.hp` + `hpBonus` of every component and module.
     2. **Mass** = `base.mass` + component masses + module masses; **speed** follows only total mass and engine power (no chassis / frame speed multipliers).
     3. **Armour always works per side**: `base.armor[side]` + armour component (`armorByAspect` or uniform `reductionPct`) + module `armorBonusByAspect`, capped at `DURABILITY.MAX_ARMOR`. Shell hits and blast splash use the hit side; `stats.armor` is the weakest side.
     4. **Damage, penetration, and reload** come from the cannon alone.
     5. **Sight and radio** come from the base; modules may add `sightBonus` / `radioBonus`.
   - **Tune a single tank type through its `base`**, never through a stat-only module. `OPTIONAL_EQUIPMENT` holds only equipment with its own mechanic.
   - For 3D models and textures (`render/models.js` and `assets/blender/`), component descriptions are **recommendations, not strict specs**; visual details may be interpreted, simplified, or omitted as long as the tank stays recognizable and stats are untouched.
   - **Bolt-on attachments are standalone modules, not part of a core component** (e.g. `DOZER_BLADE` belongs in `OPTIONAL_EQUIPMENT` and appears only when listed in the loadout).
7. **Clarify Before Building a Tank Model**:
   - Before creating or rebuilding any tank model (Blender or procedural), **always confirm with the user**: which optional modules the tank carries, its intended size relative to other tanks, and any distinctive features it must (or must not) have.
8. **Release Before Deploy (On `main` After PR Merge)**:
   - Never create Git tags or GitHub releases on a feature/PR branch or before PR merge.
   - Only **after** a PR is merged/squashed into `main`, run `pnpm run release` (`scripts/release.mjs`, which creates the annotated tag `vX.Y.Z` on `HEAD` and the English GitHub release from `site/src/data/changelog.js`), then run `pnpm run deploy`. `scripts/deploy.mjs` enforces `main` branch, annotated tag `vX.Y.Z` on `HEAD`, and a matching `changelog.js` entry for production deploys. Never deploy uncommitted work.
9. **Version Bump & Changelog Policy (SemVer, Branches & PRs)**:
   - **Patch (`x.y.Z`)**: Bug fixes, removals, cleanup (`node scripts/bump-version.mjs`).
   - **Minor (`x.Y.0`)**: New functionality or substantial changes (`node scripts/bump-version.mjs --minor`, staging `package.json` so `.githooks/pre-commit` preserves it).
   - **Major (`X.0.0`)**: Never bumped by agents; reserved for the user.
   - `.githooks/pre-commit` auto-bumps patch **only** on direct commits to `main` (skips feature branches, merges/rebases, and staged `package.json` version bumps).
   - On a feature branch, do not bump on intermediate commits. Right before opening the PR into `main`, bump the version if not yet bumped relative to `main` and prepend a concise English entry to `CHANGELOG_ENTRIES` in `site/src/data/changelog.js` (no tag/release yet).
10. **Target Platform & Viewport Orientation (Desktop & Landscape Tablets)**:
    - UI, HUD, 40×40 isometric arena, and operations screens target **Desktop displays and Tablets in Landscape orientation** (16:9+ recommended). Mobile phones and portrait orientations are non-target.
11. **Windows PowerShell & UTF-8 File Safety**:
    - Never use PowerShell file cmdlets (`Get-Content`, `Set-Content`, `Out-File`, `>` / `>>`) on repo files — PowerShell 5.1 corrupts UTF-8 or adds BOMs. Use `edit_file` / `write_file` or Node.js (`utf8`).
    - When piping inline Node.js or multi-line CLI args (e.g. `gh`) from PowerShell, use `@' ... '@ | ...` and separate lines instead of `&&`.
    - After bulk edits, inspect `git diff --stat` and a sample `git diff`.
12. **Single-Mesh 3D Assets with Runtime Color Tinting (Default Rule)**:
    - Do not duplicate 3D models differing only by color. Build **one** base model with a neutral-white/light-grey paintable slot (keeping steel, matte, and accent parts separate) and tint at runtime in Three.js via a cached material map with deterministic `userData.batchKey`. Export separate meshes only when physical geometry differs.

---

## 2. Key Invariants & Verification Workflow

- **Verification Commands**:
  - `pnpm run lint` — syntax check (`public/src/`), `lint-methods.mjs`, `lint-dead-code.mjs`, `lint-models.mjs`, `lint-rules.mjs` (i18n, English source, zero-bundler/Astro `is:inline`, no `backdrop-filter`/`polygonOffsetFactor`, no `cell.type =`, UTF-8/BOM/mojibake, tracked `assets/`), and `lint-catalog.mjs`. Delete unused code instead of silencing lint.
  - `pnpm run build` — `pnpm run lint` + `pnpm run build:site` (Astro build into `dist/site`). Run after code changes.
  - `node scripts/i18n-keys.mjs <locale>` — lists missing/unused game UI keys for a locale.
  - `pnpm run dev` / `pnpm start` (3000), `pnpm run producer` (3001 for `codex/`, `editor/`, `showcase/`), `pnpm run deploy`.
- **Critical Code Invariants**:
  - **Layered Terrain (`public/src/game/terrains/layers.js`)**: Mutate cells only via `setCellObject` / `setCellSurface`; never write `cell.type` directly.
  - **No-Lead Rule (`public/src/sim/behavior/gunner.js`)**: Enemies never lead shots (`computeAimPoint` reads only target's current position).
  - **Blender Builds (`assets/README.md`)**: Track only sources (`*.py`, `*.mjs`, `*.md`); never commit build outputs in `assets/`. Always pass an **absolute** output dir inside `assets/blender/<model>/` after `--`.

---

## 3. Reference Documentation

- [docs/architecture.md](docs/architecture.md) — directory tree, `TankGameEngine`/UI decoupling, runtime i18n.
- [docs/gameplay-reference.md](docs/gameplay-reference.md) — modes, tank/boss catalogs, AI brains, abilities, terrain, power-ups, cinematics.
- [site/README.md](site/README.md) — Astro static SEO pages, locales, build/deploy metadata.
- [assets/README.md](assets/README.md) — Blender build/bake/optimize pipeline, shared ATGM geometry, committed-GLB notes.
