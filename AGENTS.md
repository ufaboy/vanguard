# AGENTS.md — Project Engineering Rules & Workflow

## 1. Core Project Rules

0. **Tests & User Balance Edits**:
   - Do NOT write or add tests unless the user explicitly asks for them.
   - Users may tune constants and code directly. Treat runtime values as the source of truth; docs may lag. Preserve unrelated tuning and report mismatches instead of reverting.
   - Tests verify formulas, mechanics, and invariants (synthetic fixtures, dynamic imports, capability invariants) — **never hardcode tunable balance numbers** (HP, armour, damage, reload, speeds, prices, hits-to-kill) in assertions.
1. **Language Policy (English Source, Localized UI)**:
   - **All source content — UI text, HUD labels, banners, comments, identifiers, docs — must be in English.** English is the source language and fallback.
   - **Translations live only in locale dictionaries**: game UI in `public/src/i18n/locales/<locale>/*.js` (merged by `<locale>.js`) and static pages in `i18n/pages/<locale>.mjs` (keyed by English text). Never hardcode non-English strings elsewhere (`dist/site/` is build output).
   - **Every new user-facing string goes through i18n**: wrap with `t('English text', { param })` on render, or `N_('English text')` in catalogs and translate on display with `t(value)`. Add translations for **every** extra locale (`es`, `pt-BR`, `de`, `fr`, `ja`, `ko`, `pl`; `node scripts/i18n-keys.mjs <locale>` lists missing keys). On static pages (`site/src/pages/`), wrap text in `t(...)` and add entries to `i18n/pages/<locale>/*.mjs`; `pnpm run build:site` fails on missing keys.
   - **Chat Communication**: You may reply in the user's preferred language in chat while keeping all repo files (except locale dictionaries) in English.
2. **Pure Vanilla JavaScript Stack (Zero Bundler / No Vite)**:
   - Strictly **Vanilla JS (Native ES Modules, `.js`)**, **HTML5 (`<script type="importmap">`)**, **Pure CSS (`public/src/index.css`)**, and **Three.js (`three` is the sole runtime dependency)**.
   - **Do NOT use TypeScript (`.ts`, `.tsx`) or React** anywhere.
   - **Game stays bundler-free**: `public/battlefield.html`, `public/src/`, `public/vendor/`, and game assets are served as written — never import through Vite or add a bundler/build step for the game.
   - **Astro (and its Vite) is allowed only for static SEO pages** in `site/` (see `site/README.md`): `<script>`/`<style>` must be `is:inline`, no client-side islands or framework components, `build.format: 'preserve'`, `../public` assets untouched, missing translation keys fail the build.
3. **Visual & Performance Discipline**:
   - **No CSS `backdrop-filter` / `backdrop-blur`** over the WebGL canvas (triggers expensive per-frame framebuffer readbacks). Use high-opacity solid surfaces (e.g., `background: rgb(11 15 23 / 0.95)`) with crisp borders.
   - Maintain hardware WebGL and software WebGL fallback (`isSoftwareGl` in `TankGameEngine`).
   - **Never use `polygonOffsetFactor`** on flat ground layers. Before touching `public/src/game/render/`, `assets/blender/`, or terrain rendering, read [docs/3d-models.md](docs/3d-models.md) (ground layering, static mesh merging, visible tier upgrades, single-mesh tinting).
4. **5-Track × 5-Level Player Components & Standalone Modules**:
   - Player tank components have 5 tiers on all 5 tracks — Cannon `CANNON_Mk1..Mk5` (short Roman `I`..`V`), Chassis `CH1..5`, Frame `F1..5`, Engine `E1..5`, Armor `A1..5`; enemies add exclusive components in `public/src/game/components/`. `lint-catalog.mjs` enforces the tiers.
   - **Optional Modules (`OPTIONAL_EQUIPMENT`)**: Standalone, no upgrade levels (`leveled: false`), each with its own mechanic. Bolt-on attachments (e.g. `DOZER_BLADE`) are modules, not part of a core component.
5. **Vehicle Configurations Folder (`public/src/game/vehicles/`)**:
   - All vehicles — **tanks** (`tanks.js`), **aircraft** (`aircraft.js`), **drones** (`drones.js`), and **trains** (`trains.js`) — store their configurations in `public/src/game/vehicles/`.
   - **Ordnance / weapons** (missiles, bombs, mines, artillery shells) are NOT vehicles and remain in `constants.js` / `components/`.
6. **Tank Stats = Type Base + Components + Modules**:
   - Every tank type has a **base** (`base: tankBase({...})` in `public/src/game/vehicles/tanks.js`): `hp`, `mass`, per-side `armor`, `sightRadius`, `radioAlertRadius`. Final stats are computed **only** in `computeTankStats(loadout, base)` (`public/src/game/constants.js`); armour always works per hit side, and damage/penetration/reload come from the cannon alone. Full assembly rules: [docs/gameplay-reference.md](docs/gameplay-reference.md).
   - **Tune a single tank type through its `base`**, never through a stat-only module. `OPTIONAL_EQUIPMENT` holds only equipment with its own mechanic.
7. **Clarify Before Building a Tank Model**:
   - Before creating or rebuilding any tank model (Blender or procedural), **always confirm with the user**: which optional modules the tank carries, its intended size relative to other tanks, and any distinctive features it must (or must not) have.
8. **Release, Deploy & Versioning**: Tag, release, and deploy only on `main` (after a PR merge or a direct commit to `main`), never from a feature branch or uncommitted work; agents never bump the major version.
   - **MANDATORY before every `git commit` on `main` and before every `gh pr create`**: bump `package.json` (`node scripts/bump-version.mjs`, `--minor` for new functionality) **and** prepend a matching English entry to `site/src/data/changelog.js`, staged together. For PRs, verify with `pnpm run check:release`. The `main` pre-commit hook rejects commits without both; there is no auto-bump.
   - Read [docs/release-workflow.md](docs/release-workflow.md) before bumping, editing the changelog, committing to `main`, opening a PR, releasing, or deploying.
9. **Target Platform & Viewport Orientation (Desktop & Landscape Tablets)**:
   - UI, HUD, 40×40 isometric arena, and operations screens target **Desktop displays and Tablets in Landscape orientation** (16:9+ recommended). Mobile phones and portrait orientations are non-target.
10. **Windows PowerShell & UTF-8 File Safety**:
    - Never use PowerShell file cmdlets (`Get-Content`, `Set-Content`, `Out-File`, `>` / `>>`) on repo files — PowerShell 5.1 corrupts UTF-8 or adds BOMs. Use `edit_file` / `write_file` or Node.js (`utf8`).
    - When piping inline Node.js or multi-line CLI args (e.g. `gh`) from PowerShell, use `@' ... '@ | ...` and separate lines instead of `&&`.
    - After bulk edits, inspect `git diff --stat` and a sample `git diff`.
11. **Scenario System (Modes as Modules)**:
   - Campaign, Survival, every contract and the Workshop run as scenarios in `public/src/scenarios/` on the public Scenario API (`public/src/scenario-api/index.js`). Mode rules, objectives, payouts, enemy lists and scenario coordinates live in the scenario, not in map JSON or the engine.
   - The engine never imports scenarios or names a scenario ID; scenarios import only the API, `i18n/index.js`, their own directory and `scenarios/shared/` (lint rule 8). Promote a mechanic a second scenario needs to `scenarios/shared/`.
   - **A new API capability (ctx member, engine event, manifest field) needs explicit user approval first**; propose it with use case and compatibility impact. Follow the `scenario-authoring` skill and [docs/scenario-system/api.md](docs/scenario-system/api.md).
12. **Agent Skills**: Canonical skills live in `.agents/skills/<name>/` (shared with all agents). `.claude/skills/<name>/SKILL.md` is only a thin pointer with the same frontmatter; edit the `.agents/` copy and add a pointer when creating a new skill.

---

## 2. Key Invariants & Verification Workflow

- **Verification**: run `pnpm run build` (lint + Astro site build) after code changes. Delete unused code instead of silencing lint. `node scripts/i18n-keys.mjs <locale>` lists missing/unused game UI keys.
- **Critical Code Invariants**:
  - **Layered Terrain (`public/src/game/terrains/layers.js`)**: Mutate cells only via `setCellObject` / `setCellSurface`; never write `cell.type` directly.
  - **No-Lead Rule (`public/src/sim/behavior/gunner.js`)**: Enemies never lead shots (`computeAimPoint` reads only target's current position).
  - **Blender Builds**: Never commit build outputs in `assets/`; always pass an **absolute** output dir inside `assets/blender/<model>/` after `--` (see `assets/README.md`).

---

## 3. Reference Documentation

- [docs/architecture.md](docs/architecture.md) — directory tree, `TankGameEngine`/UI decoupling, runtime i18n.
- [docs/gameplay-reference.md](docs/gameplay-reference.md) — modes, tank stat assembly, tank/boss catalogs, AI brains, abilities, terrain, power-ups, cinematics.
- [docs/3d-models.md](docs/3d-models.md) — rendering layers, mesh merging, tank model and tinting rules.
- [docs/release-workflow.md](docs/release-workflow.md) — release, deploy, version bump, and changelog policy.
- [docs/scenario-system/api.md](docs/scenario-system/api.md) — Scenario API reference, manifests, events, reference scenarios and approval history.
- [docs/map-integration.md](docs/map-integration.md) — wiring a finished map into campaign / survival / contracts, i18n, and progression.
- [site/README.md](site/README.md) — Astro static SEO pages, locales, build/deploy metadata.
- [assets/README.md](assets/README.md) — Blender build/bake/optimize pipeline, shared ATGM geometry, committed-GLB notes.
