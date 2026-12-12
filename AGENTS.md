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
   - Strictly **Vanilla JS (Native ES Modules, `.js`)**, **HTML5 (`<script type="importmap">`)**, **Pure CSS (`public/src/index.css`)**, and **Three.js (`three` is the sole runtime dependency)**.
   - **Do NOT use TypeScript (`.ts`, `.tsx`) or React** anywhere.
   - **Game stays bundler-free**: `public/battlefield.html`, `public/src/`, `public/vendor/`, and game assets are served as written — never import through Vite or add a bundler/build step for the game.
   - **Astro (and its Vite) is allowed only for static SEO pages** in `site/` (see `site/README.md`): `<script>`/`<style>` must be `is:inline`, no client-side islands or framework components, `build.format: 'preserve'`, `../public` assets untouched, missing translation keys fail the build.
3. **Visual & Performance Discipline**:
   - **No CSS `backdrop-filter` / `backdrop-blur`** over the WebGL canvas (triggers expensive per-frame framebuffer readbacks). Use high-opacity solid surfaces (e.g., `bg-[#0B0F17]/95`) with crisp borders.
   - Maintain hardware WebGL and software WebGL fallback (`isSoftwareGl` in `TankGameEngine`).
   - **Never use `polygonOffsetFactor`** on flat ground layers. Before touching `public/src/game/render/`, `assets/blender/`, or terrain rendering, read [docs/3d-models.md](docs/3d-models.md) (ground layering, static mesh merging, visible tier upgrades, single-mesh tinting).
4. **5-Track × 5-Level Player Component System & Standalone Modules**:
   - **Player Tank Components MUST have 5 levels (Tiers 1–5)** across all 5 core tracks:
     - **Cannon**: `CANNON_Mk1`..`CANNON_Mk5` (`Cannon Mk1`..`Cannon Mk5`, short Roman `I`..`V`)
     - **Chassis**: `CH1`..`CH5` | **Frame**: `F1`..`F5` | **Engine**: `E1`..`E5` | **Armor**: `A1`..`A5`
   - **Enemy Tank Components**: Standard player components plus enemy-exclusive ones (see `public/src/game/components/`).
   - **Optional Modules (`OPTIONAL_EQUIPMENT`)**: Standalone, no upgrade levels (`leveled: false`), each with its own mechanic. Bolt-on attachments (e.g. `DOZER_BLADE`) are modules, not part of a core component.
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
7. **Clarify Before Building a Tank Model**:
   - Before creating or rebuilding any tank model (Blender or procedural), **always confirm with the user**: which optional modules the tank carries, its intended size relative to other tanks, and any distinctive features it must (or must not) have.
8. **Release, Deploy & Versioning**: Never create tags/releases or deploy except on `main` after the PR is merged; never deploy uncommitted work; agents never bump the major version. Before bumping versions, editing the changelog, releasing, or deploying, read [docs/release-workflow.md](docs/release-workflow.md).
9. **Target Platform & Viewport Orientation (Desktop & Landscape Tablets)**:
   - UI, HUD, 40×40 isometric arena, and operations screens target **Desktop displays and Tablets in Landscape orientation** (16:9+ recommended). Mobile phones and portrait orientations are non-target.
10. **Windows PowerShell & UTF-8 File Safety**:
    - Never use PowerShell file cmdlets (`Get-Content`, `Set-Content`, `Out-File`, `>` / `>>`) on repo files — PowerShell 5.1 corrupts UTF-8 or adds BOMs. Use `edit_file` / `write_file` or Node.js (`utf8`).
    - When piping inline Node.js or multi-line CLI args (e.g. `gh`) from PowerShell, use `@' ... '@ | ...` and separate lines instead of `&&`.
    - After bulk edits, inspect `git diff --stat` and a sample `git diff`.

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
- [docs/gameplay-reference.md](docs/gameplay-reference.md) — modes, tank/boss catalogs, AI brains, abilities, terrain, power-ups, cinematics.
- [docs/3d-models.md](docs/3d-models.md) — rendering layers, mesh merging, tank model and tinting rules.
- [docs/release-workflow.md](docs/release-workflow.md) — release, deploy, version bump, and changelog policy.
- [site/README.md](site/README.md) — Astro static SEO pages, locales, build/deploy metadata.
- [assets/README.md](assets/README.md) — Blender build/bake/optimize pipeline, shared ATGM geometry, committed-GLB notes.
