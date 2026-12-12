# Architecture & Directory Reference

The game and every file it needs reside inside `/public` and are served as written. The static SEO pages (each out-of-combat screen is its own HTML page) are Astro sources in `/site`; `pnpm run build:site` renders them and copies `/public` into `dist/site`, the multi-page static site deployed to Cloudflare Pages. Only `battlefield.html` runs the WebGL engine. Development, server, documentation, and configuration files remain in the project root `/`.

## Directory & File Tree

```text
/
├── AGENTS.md               # Core engineering rules, invariants, and verification workflow
├── README.md
├── docs/                   # Engineering notes, architecture, gameplay reference, SEO audit, map design notes
├── codex/                  # Dev-only 3D Codex viewer for tanks, surfaces and effects (`pnpm run producer`, then `/codex/` on port 3001)
├── editor/                 # Dev-only 3D map editor (`pnpm run producer`, then `/editor/` on port 3001; `/editor/?map=/public/maps/<file>.json` opens any map JSON)
├── showcase/               # Dev-only promo reel: 9 staged scenes (tank fights, gunships, an armored train, the Mammoth boss) driven by `ScenarioDirector` (`public/src/game/scenario/`) with scripted `actor` tanks (`pnpm run producer`, then `/showcase/?scene=N&lock=1&hard=1` on port 3001; never touches browser storage)
├── .agents/skills/         # Agent skills (create-map, decorate-map; `.claude/skills/` holds thin Claude Code wrappers)
├── site/                   # Astro sources of the static SEO pages (`pnpm run build:site` -> dist/site; see site/README.md)
│   ├── astro.config.mjs    # publicDir ../public, outDir ../dist/site, build.format 'preserve'
│   ├── scripts/compare.mjs # Compares built pages with reference HTML (structure, text, JSON-LD) after formatting normalization
│   └── src/
│       ├── layouts/PageLayout.astro  # Head (meta, canonical, hreflang, OG, Twitter, JSON-LD), import map, footer, page script
│       ├── components/     # SiteFooter.astro (navigation + language menu), Analytics.astro (GTM / AdSense loader)
│       ├── i18n/index.js   # LOCALIZED_SLUGS, t() over i18n/pages dictionaries, localHref / pageHref / pageUrl, localizeJsonLd
│       └── pages/[...locale]/  # One .astro file per page; localized pages build to /<slug> and /<locale>/<slug>
├── i18n/pages/             # Static page dictionaries (<locale>.mjs + <locale>/*.mjs), keyed by English text
├── metadata.json           # AI Studio applet metadata (dev/config)
├── package.json            # Single runtime dependency ("three"); dev-only GLB tooling and wrangler in devDependencies
├── assets/                 # Blender build scripts (`assets/blender/<model>/*.py`); only sources are tracked, build outputs are git-ignored (see assets/README.md)
├── scripts/
│   ├── lint.mjs            # `pnpm run lint` / `pnpm run build`: syntax check of every module in public/src/, then lint-methods.mjs, lint-dead-code.mjs and lint-models.mjs
│   ├── i18n-keys.mjs       # Collects every translatable UI string (t / N_ calls, map text, runtime enums); `node scripts/i18n-keys.mjs <locale>` lists missing keys
│   ├── site.mjs            # SITE_DIR (dist/site), buildSite() and ensureSite() for deploy, itch, Markdown and smoke scripts
│   ├── lint-methods.mjs    # Fails on calls to methods that do not exist (`// lint-methods-ignore` skips a line)
│   ├── lint-dead-code.mjs  # Fails on unused imports, exports, methods and write-only fields (`// lint-dead-ignore` keeps one)
│   ├── lint-models.mjs     # Fails on any public/models GLB without Draco geometry or with non-KTX2 textures (compress with optimize-models.mjs)
│   ├── bump-version.mjs    # Patch / --minor version bump of package.json
│   ├── deploy.mjs          # `pnpm run deploy`: lint, tests (if present), `astro build`, then Cloudflare Pages deploy of dist/site; syncs sitemap <lastmod> from page sources, publishes Markdown for agents
│   ├── build-markdown.mjs  # Markdown for agents: <page>.md for every sitemap page + llms-full.txt (`pnpm run build:md` previews into dist/agent-markdown)
│   ├── build-itch.mjs      # `pnpm run build:itch`: ad-free, tracker-free itch.io package in dist/itch/
│   ├── audit-maps.mjs      # Map JSON consistency audit
│   ├── fix-road-gaps.mjs   # Finds and fixes 1-cell ROAD surface gaps across map JSONs (`--check` for dry-run)
│   ├── sync-vendor.mjs     # `pnpm run vendor`: copies only the used Three.js files into public/vendor
│   ├── optimize-models.mjs # `pnpm run optimize-models`: Blender GLBs -> public/models (player atlas, 512 px cap, KTX2, Draco)
│   ├── browser-smoke.mjs   # `pnpm run smoke <mode> [--software] [--mobile]`: headless-Chrome runner for page smoke scripts; output in artifacts/
│   └── *-smoke.js, brick-benchmark.js, home-art.js, smoke-canvas.html  # Page scripts run by browser-smoke.mjs
└── public/                 # Game and static assets, copied untouched into dist/site (static SEO pages live in site/)
    ├── battlefield.html    # The WebGL game page (noindex); loads src/main.js
    ├── 404.html, robots.txt, sitemap.xml, llms.txt, ads.txt, manifest.webmanifest
    ├── _headers            # Cloudflare Pages headers (security + cache)
    ├── serve.json          # Cache-Control headers for the static dev server (`serve`)
    ├── images/, audio/     # Page art, OG image, sound effects
    ├── models/             # Optimized GLBs: tanks, bosses, turrets, air drop, flight-model ATGMs (missiles.glb; procedural fallback in effects/projectile-visuals.js), terrain/, landmarks/
    ├── maps/               # JSON maps (40x40 surface/object layouts, enemy pools, entrances, bosses)
    │   ├── index.json      # Map registry, game modes and tile/enemy legend
    │   ├── campaign/       # mission-01-rome-forum-colosseum.json .. mission-38-barcelona-port.json (+ index.json)
    │   ├── survival/       # paris-last-stand.json
    │   └── contracts/      # blackout-protocol.json, last-cargo.json (cargo / sabotage raids); vltava-rail-escort.json, brandenburg-gate.json, versailles.json, brussels.json, remagen-bridgehead.json (operation contracts)
    ├── vendor/
    │   └── three/          # Pruned Three.js runtime (only imported modules + Draco decoder; see scripts/sync-vendor.mjs)
    └── src/
        ├── main.js         # Battlefield page: DOM UI, HUD telemetry, modals, event delegation, engine bootstrap
        ├── router.js       # Battlefield page titles and in-page URL state
        ├── garage-ui.js    # Garage & Workshop drawer
        ├── component-condition-ui.js # Component damage / repair UI
        ├── index.css       # Standalone compiled CSS stylesheet
        ├── app/            # Shared page shell: routes.js (PAGE_PATHS, legacy hash redirects), shell.js, state.js, ads.js, analyticsManager.js
        ├── i18n/           # index.js (t, N_, formatNumber, locale resolution) + locales/<locale>.js dictionaries (e.g., es/ui, banners, catalog, maps)
        ├── pages/          # One module per static page (home.js, campaign.js, survival.js, contracts.js, how-to-play.js, settings.js, ...)
        ├── ui/             # Battle HUD widgets: battle-hud, minimap, contract-hud, medals-modal, share-card, touch-controls, ...
        ├── sim/            # Pure simulation modules (catalog, ballistics, APS, jammer, component damage, garage, missions, survival, contracts, medals)
        │   └── behavior/   # Enemy behavior system: actions + Luck rolls + zones (actions.js), no-lead Gunner (gunner.js), A* + grid LOS (navgrid.js), tactical cell queries (positions.js), role brains (brain.js), Squad Director (squad.js)
        └── game/
            ├── engine/         # TankGameEngine (engineCore.js) + subsystems: physics, player-controller, enemy-ai, enemy-combat, enemy-spawner, boss-combat, projectiles, explosions, terrain-destruction, sector-loader, mode-directors, powerups-controller, garage-ops, hud-snapshot, input-camera, defense-turrets, profile-save, ai-debug-overlay
            ├── render/         # models.js (procedural rigs + GLB tank models), tile-batcher.js, texture-gen.js + texture-worker.js, decoration.js, garage-stage.js, dispose.js
            ├── effects/        # FxSystem particle effects (fx-system.js, pools.js, atlas.js, projectile-visuals.js)
            ├── components/     # Catalog modules: cannons, chassis, frames, engines, armors, modules, types, upgrades
            ├── terrains/       # Surfaces catalog (surfaces.js), cell layers (layers.js), water / ice / sand, brick / concrete / breach models, buildings, landmarks, forest fire, BOX loot, enemy stronghold, mountains
            ├── abilities/      # Enemy special abilities plugged in from tank configs (index.js registry, mine-layer.js, engineer-support.js, flame-stream.js, contact-warhead.js)
            ├── vehicles/       # Catalogs for all vehicles: tanks.js (enemy types & Sector Bosses), aircraft.js, drones.js, trains.js
            ├── powerups.js     # Catalog of all Power-Ups; powerup-drops.js handles BOX drop pools
            ├── campaign.js     # Campaign regions, missions and briefings; campaign-navigation.js
            ├── encounters.js   # Encounter / wave definitions
            ├── mapRules.js     # Game mode win / loss rules
            ├── constants.js    # Core combat constants, physics formulas (computeTankStats), boss tuning, catalog re-exports
            ├── types.js        # Core game enumerations (GameStatus) and catalog re-exports
            ├── levels.js       # JSON map loader, parser, base layout (getBaseLayout)
            ├── icons.js        # Trophy SVG badges and 2D Canvas hologram emblem renderers
            └── sound.js        # Web Audio API sound effects
```

Note: Automated test suites (`tests/*.test.js`) are only added when the user explicitly requests them.

## State Management & UI Decoupling

- `TankGameEngine` (`public/src/game/engine/engineCore.js`, with subsystems split into sibling modules in `public/src/game/engine/`) owns the 3D scene and simulation state and emits HUD snapshots to `public/src/main.js` through the callback passed to its constructor.
- Use DOM event delegation (`data-action` attributes) for UI interactions (`public/src/main.js` on the battlefield page, `public/src/pages/*.js` and `public/src/app/shell.js` on the static pages).

## Runtime Localization (i18n)

- The battlefield UI is localized at runtime by `public/src/i18n/index.js` (gettext style: the English text is the key).
- `public/battlefield.html` has `<html data-locale="auto">`: it checks `?lang=`, then the saved preference (`battle_tank_locale_v1`), then the browser language.
- Static pages use their `<html lang>`; pages with `hreflang` alternates save it as the preference.
- The Settings modal has a Language row (reloads, or opens the translated twin).
- Extra locales are `es`, `pt-BR` (`/pt-br/`), `de`, `fr`, `ja`, `ko`, and `pl`.
- Pages listed in `LOCALIZED_SLUGS` (`site/src/i18n/index.js`) are built in English and every extra locale (`/about`, `/es/about`, `/pt-br/about`, `/de/about`, `/fr/about`, `/ja/about`, `/ko/about`, `/pl/about`); they carry `hreflang` alternates (`en`, `es`, `pt-BR`, `de`, `fr`, `ja`, `ko`, `pl`, `x-default`) and `og:locale`, are listed in `sitemap.xml`, and their links point to the active locale's twins where they exist, otherwise to the English pages (`localHref`). Every other static page (e.g. `changelog`) stays English-only.
