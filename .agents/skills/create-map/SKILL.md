---
name: create-map
description: Create a new BATTLE TANK (Vanguard) battlefield map JSON from a theme — a real place ("Gdansk shipyard", "Pripyat") or a generic setting ("frozen mountain pass") — that looks like a believable real location and plays well. Use when the user asks for a new map, a themed map, or /create-map <theme>.
---

# Create Map

Turn a theme into one complete, playable 40×40 map JSON that reads as a real place from the game camera. The output is **only the map file**: do not register it in a campaign / survival / contract index, add i18n entries, or wire it into progression. (Integration notes for later live in `docs/map-integration.md`.)

Follow the repository's AGENTS.md. Treat current code as the runtime contract; documentation and old maps may be stale.

## Inputs

- **Theme** (required): a real place or a generic setting.
- **Game mode** (required): `extermination`, `stronghold_assault` or `base_defense`. If the user did not give one, **ask** in the brief step — never guess.
- **Output path** (optional): default `public/maps/drafts/<slug>.json` (kebab-case slug of the map name).
- **Rewrite of an existing map** (only when the user asks): the output path is that map's file. Keep its `mapId`, `id`, `name`, `subtitle` and `gameMode` unless the user asks otherwise. Objectives and rewards are not map data: Campaign objectives live in `public/src/game/campaign.js` and payouts in `public/src/scenarios/campaign/manifest.js`. Keep the encounter `label` texts when they still fit (they are translated in `public/src/i18n/locales/*/maps.js`; changed text needs new entries). Match the roster and deployment to the mission's `enemyRoster` / `deploymentPlan` in `public/src/game/campaign.js` (`check-map.mjs` checks this). If the mission's `briefing` / `layout` text in `campaign.js` describes the old layout, say so and offer to update it in English and every locale.

## Map file formats

- **Shipped map** (what the game, the editor and `scripts/bake-map.mjs` load): the compact `terrain` object, e.g. `"road": [[row, col, height, width], ...]`, `"house2": [[row, col, h, w, style], ...]`, `"bridge"`, `"landmark"`, `"decal"`, `"prop"`. The loader **rejects** `surfaceLayout` / `objectLayout`. The HQ is not stored in `terrain`; `baseCell` places it.
- **Authoring draft** (only while you work; keep it in your scratchpad, never ship it): the same JSON with `surfaceLayout` and `objectLayout` (40 strings of 40 tokens, see catalog.md) instead of `terrain`, plus optional top-level `landmarks3d`, `decals`, `props`, `mines`, `mineSigns`, `railCurves`, `railTJunctions`, `railTJunctionsLeft` (the shapes `unpackTerrain` returns). Writing the grid by hand (or with a small generator script that fills rectangles) is how you author.
- **Convert** with `scripts/pack-map.mjs`:
  - `node .agents/skills/create-map/scripts/pack-map.mjs <draft.json> <map.json>`: draft → shipped map (bridge spans and building styles recomputed like the editor).
  - `node .agents/skills/create-map/scripts/pack-map.mjs --unpack <map.json> <draft.json>`: shipped map → draft, to rewrite an existing map. Rail bridges, containers / locomotives and authored powerups are not round-tripped; it warns when a map has them.
  - After packing, always run `node scripts/bake-map.mjs <map.json>` and then `node scripts/bake-map.mjs --check <map.json>`.
- `check-map.mjs` (step 8) accepts either format and judges cells with the game's tile catalog (`isTilePassable`, `blocksProjectiles`), so run it on the draft while you iterate and on the shipped file at the end.

## Workflow

### 1. Load the vocabulary

Read [catalog.md](references/catalog.md) (tile characters, what may stand on what, buildings, landmarks, map JSON fields), [realism.md](references/realism.md) (realism rules, scale, theme palettes), [buildings.md](references/buildings.md) (approved building footprint templates) and [decoration.md](references/decoration.md) (the 2D `decoration` contract). Open one recent map of the same mode in `public/maps/` as a format example — copy its structure, not its layout (to read its grid, unpack it with `pack-map.mjs --unpack`). Before using a field or token, confirm it still exists in `public/src/game/terrains/terrain-format.js` (`terrain` keys), `terrains/layers.js` (`canPlaceOnSurface`, `isTilePassable`), `terrains/surfaces.js` (`SURFACE_CONFIGS`) and `render/decoration.js`; never invent keys.

### 2. Research the place

- **Real place**: use web search and your own knowledge to learn its layout: what the place is for, its main roads / rail / water, the characteristic buildings, the dominant landmark, the terrain around it. Read pages only — do not download maps or files. Summarize what you will keep and what you will simplify.
- **Generic theme**: decide what real-world kind of place it is (a mountain pass with a road, a supply depot and a village) and what it would contain.
- If a requested real place cannot be found, fall back to a generic version of the theme and tell the user.

### 3. Brief and zoning sketch — wait for approval

Before filling any cells, show the user:

1. **Place**: what it is and its function; for a real place, the reference summary (kept / simplified).
2. **Mode** (ask here if it was not given), environment theme (`urban`, `forest`, `desert`, `coast`, `alpine`, `industrial`, `capital`).
3. **Dominant landmark** and where it sits.
4. **Routes**: the three routes from the enemy entrances to the player base (open direct, covered detour, destructible shortcut), breach points, the flank BOX pockets.
5. **Draft roster** idea (types and why they fit the terrain).
6. **Zoning sketch**: a 20×20 character sketch (one character = 2×2 cells) with a legend of zones (e.g. `R` road, `W` water, `h` housing, `i` industry, `f` forest, `g` fields, `b` player base, `e` enemy entry / base). North is up; enemies come from the north.

Do not continue until the user approves or corrects it.

### 4. Author the map by hand

Write the draft's `surfaceLayout` and `objectLayout` (40 strings of 40 characters each). Build in this order and keep every layer consistent with the place's logic:

1. Base ground and natural terrain (grass, sand, stone, swamp, snow-type ice areas).
2. Water bodies with natural banks.
3. Road network (one or two cells wide) and bridges where roads cross water.
4. Building blocks fronting the roads; yards; industrial plots (avoid enclosed interior `core` cells on non-industrial `A`/`P` buildings — use courtyards or L/U/T/cross shapes; see `realism.md` and `buildings.md`).
5. Vegetation masses, tree lines, parks.
6. Context objects (barrels, oil, crates, water tower) and the **war layer** (defence lines, hedgehogs, rubble, damaged blocks; do not place `crater` tiles in map files—craters are created dynamically by combat explosions). Hedgehogs (`X`) stop tanks but **not shells**, and forest stops neither: only walls, buildings, barrels, crates, containers and landmarks break a sightline. Keep all of them off the carriageway, including at intersections and road ends.
7. Player base, player spawn, enemy entrances, enemy base (stronghold mode), BOX caches.
8. Labels and markings as draft `decals` (stored in `terrain.decal`), `decoration` (`paths`, `landmarks`, `exclusions`) with a unique `seed`, and `landmarks3d` only when an existing kind fits.
9. `enemies`, `design`, `environment`, `rules`. No `objective` or `completionReward`: the Campaign scenario holds the payout (`scenarios/campaign/manifest.js`).

Fill in `design` with `enemySide: "north"`, `tacticalIdentity`, `breaches`, and a `reference` object: `{ "place": "...", "kind": "real" | "generic", "kept": [...], "simplified": [...] }`.

### 5. Hard gameplay invariants (never break these for realism)

Gameplay wins over realism, but resolve conflicts by moving, compressing or adding things *in a way that still fits the place*, not by dropping its logic.

- **Orientation**: enemies always enter from the north edge; the player base sits on the southern outer row. Rotate a real place to fit.
- **Entrances**: all `enemies.entrances`, encounter `initialCells`, and enemy spawn-related cells lie in rows 0–11. Row 0 has several open, drivable entry gaps that connect to continuous corridors through the first third of the map. Never seal the north edge.
- **Road width**: Author only 1-cell lanes and 2-cell main roads. Never create, widen to, extend or copy a 3-cell-wide road, even for a boss route. Only the user may build one manually. Use open shoulders for extra clearance. Before rewriting an existing map, check its roads and record any 3-cell-wide sections. Preserve those sections as drawn and ask the user before changing them. Measure across the direction of travel, not along the road or across a junction.
- **Clear roads**: Every `ROAD` (`R`) cell must be free of objects, including passable objects, props, mines, signs, pickups and multi-cell footprints. A free lane beside an object is insufficient. Keep roadblocks and breaches off the road. Flat markings such as crosswalks are allowed.
- **No border frame**: no continuous `C`/`B` perimeter box. Edges stay open terrain, forest, water or local buildings.
- **No unbreakable water divider**: no continuous water line across the map between the enemy side and the base. Every full-width water barrier has dry fords, bridges (`=`), or destructible breach points.
- **Connectivity**: the player spawn can reach every enemy entrance, either over open ground or through brick / concrete breaches. Every BOX can be reached and collected with the stock chassis.
- **Base**: `baseCell` and its right neighbour are `HH` on the outermost southern row. Keep the player spawn open and a few rows north of the base.
- **HQ cover (always)**: the HQ must be shielded from direct fire from the north. Author a row of `CONCRETE` (`C`) in `objectLayout` two rows north of the HQ (`baseRow - 2`), covering at least `baseCol - 1` … `baseCol + 2` (4 cells), with exactly one open row between it and the HQ (`baseRow - 1`, same columns) so the player tank can drive up to the base. That gap row and the cells beside the HQ stay free of objects, and the gap is reachable from the side on at least one end (preferably both). The game never adds this wall or clears the lane at load: only the map file decides what is there.
- **Stronghold mode**: the `E` enemy base sits deep in the north (rows 2–7), never mid-map, with `enemyBase.fortifyPerimeter: true` and concrete around it.
- **Placement compatibility**: every object stands on a surface allowed by `canPlaceOnSurface` (see catalog.md).
- **Mines never chain**: one mine's blast detonates every other mine within `LAND_MINE.BLAST_RADIUS_CELLS × 0.85` cells (`constants.js`; read the current value, about 1.9 cells today). Never put mines side by side or diagonally adjacent. Space them at least 2 cells apart in a line, or stagger them in a 2×1 knight pattern along the lane, so a field covers an off-road approach in depth instead of going off in one blast. Mines sit on open, passable cells; a `mine_sign` (rotation in degrees) may mark the field.
- **Railroad rules**: `RAIL` (`rail`) lines must never be interrupted by foreign objects or other surfaces (dead-ends into open ground are allowed; use `rail_bridge` over water). Turns and branches may only use 3×3 pieces (no sharp 90° corners and no rolling stock standing on 3×3 pieces):
  - `rail_curve`: 3×3 smooth 90° turn (`[r, c, rot]`, at most 2 per map).
  - `rail_t_junction` (right turnout) & `rail_t_junction_left` (mirrored left turnout): 3×3 straight + 90° branch (`[r, c, rot]`). Connected `transit`/`spur`/`loop` networks with T-junctions share a `routePool` so moving trains randomly pick straight or curved branches.
  - Any map with `RAIL` must include at least one coupled freight consist (`LOCOMOTIVE` directly adjacent to `RAIL_CAR`), with **2–5 `RAIL_CAR`s** per consist (4–5 cars on long `transit` lines, 2–3 cars on `spur` / `static` sidings); standalone single or coupled `RAIL_CAR`s are also allowed on straight track.
  - **Armored Trains** (optional, via top-level `trains` array per connected rail network, e.g. `[{ "armored": true, "faction": "enemy" | "ally", "requiredForVictory": false, "defeatOnLoss": false, "direction": 1 | -1, "startDist": 42 }]`): spawns `ARMORED_LOCOMOTIVE` (240 HP / 50% armor) + `ARMORED_TURRET_CAR` (140 HP / 42% armor, 360° cannon) + `ARMORED_ROCKET_CAR` (120 HP / 38% armor, 2-rocket salvo + 4-charge APS) unless a custom `consist` is given. Cars suffer modular per-car destruction (burning wreck models) while the locomotive halts the train on 0 HP; global EMP stalls movement, weapons, and APS.

### 6. Tactical minimum

- At least **3 distinct routes** from the enemy entrances to the base: an open direct one, a covered detour, and a destructible shortcut.
- **2–4 breach points** (brick / concrete) that really shorten a route; list them in `design.breaches`.
- **Alternating ranges**: open fields / squares for long-range fights next to built-up or wooded close-quarters zones.
- At least one **flank pocket with a BOX** that is worth the risk.
- The base has cover, but **most BOX caches lie outside the HQ safe zone**. BOX contents are random (see `terrains/boxes-loot.js`); never promise a specific reward.
- Asymmetric but fair: no mirrored halves, no uniform grids.
- **No dead space**: no object-free land square of 7×7 or more (roads count as empty). A real place is full of things: gardens, sheds, tree rows, walls, parked yards. Open squares and fields are allowed only when they are a named feature (a square, a parade ground, an airstrip) and then they are a deliberate killing ground.
- **No single defensive spot**: no one cell may see half of all enemy route cells or a quarter of every route. Break long sightlines along banks, avenues and rail lines with buildings, tree rows and walls, and spread the crossings / approaches so watching one means losing sight of another. A river or wall line with a few crossings must not become one shooting gallery.
- **Ambush pockets everywhere a route passes**: each sector (3×3 split of the map) that a route crosses has forest or cells hugging hard cover within 4 cells of the route, so both the player and the enemy can wait unseen and strike from the side.
- **Reasons to move**: threats arrive on different flanks in different encounters (different entrances and patrol routes), at least one BOX pocket lies on the enemy side or a far flank, and artillery or long-range enemies have positions the player must go and clear. A map where the best play is to stay in one place has failed.

### 7. Draft enemy roster

- Total budget **20–32 tanks**; `initialSpawnCount: 4`, `maxConcurrent: 8`; define the roster only in `enemies.encounters[].enemies` (do not add a separate `enemyPool`).
- At most **3 encounters** (probe → pressure → finale), each with its own entrances and a `patrolRoute` that follows the routes you designed.
- Types follow the terrain: `HOVER` only with water; `STEALTH` / `FLAMETHROWER` with forest and cover; `HOWITZER` / `STRIKER` with long sightlines; `SAPPER` with chokepoints; `ENGINEER` with lots of brick. `STANDARD` / `ARMOR` / `SCOUT` fill the rest.
- **No sector bosses** unless the user asks.
- Read current type ids from `public/src/game/vehicles/tanks.js`.

### 8. Verify with scripts

```text
node .agents/skills/create-map/scripts/check-map.mjs <draft-or-map-json-path> [--json]
```

It runs three sections and exits 1 on any error or issue (warnings do not fail):

- **contract** (`checks/contract.mjs`): the map works in the game: player spawn and HQ, entrances / patrol / opening cells passable and reachable, no cut-off water, breaches made of brick or concrete that really shorten a route, roster and deployment limits vs `campaign.js`, `decoration` accepted by the renderer, stronghold base fortified, mines on open cells and spaced beyond the chain-detonation radius.
- **layout** (`checks/layout.mjs`): the map is drawn cleanly: no 1–2 cell road stubs, no objects on road cells or cutting a road, decoration paths and markings not on solid tiles, helipads clear, railroad rules.
- **tactics** (`checks/tactics.mjs`): it plays well (heuristics, see below).

Review every `road_width` warning on the original, draft and packed map. The checker flags solid 3×3 road patches for review because it cannot tell who drew them. Inspect short segments and junctions manually too. Fix any new or extended three-cell road even if the checker prints `OK`. Verify both layers and all object footprints after decorating.

Iterate on the draft until it prints `OK`, then pack it (`pack-map.mjs`), bake it (`scripts/bake-map.mjs`, then `--check`), and run `check-map.mjs` once more on the shipped file. For a campaign map, `node scripts/audit-maps.mjs` compares it with every other campaign map (empty squares, cover overlap with other maps, identical patrol routes). The **tactics** section measures the tactical minimum: object-free squares (`open_area`), the best single overwatch cell in the player half (`overwatch`, using player sight and shot-blocking tiles), and ambush cover near routes per sector (`ambush`). It is a heuristic: if you keep a flagged feature on purpose, say why in the delivery report. Also check by reading the grid: entrance gaps on row 0, no full-width water line, breaches listed in `design` really exist. Scripts are evidence, not proof of realism or fun.

### 9. Verify visually in the editor (required)

1. Start the dev map editor: `pnpm run producer` serves the repository root on port 3001; in the Claude desktop app use `preview_start` with the `vanguard-editor` entry of `.claude/launch.json` (port 3002).
2. Open `http://localhost:<port>/editor/?map=/<map-json-path>` in the built-in browser — the `?map=` parameter loads any **shipped** (`terrain`) JSON under the repository root, so pack the draft first. Widen the viewport (e.g. 1600×1000) so the map is not cropped; `T` toggles the top view.
3. Take screenshots from the top view and the isometric 3D view. Check: does it read as the intended place? Are roads continuous, clear of objects and within the approved widths, buildings plausible, water banks natural, vegetation organic, the dominant landmark visible? Are firing lanes, entrances and the base readable?
4. Fix what looks wrong in the JSON, reload, repeat. Show the final screenshots to the user.

The editor's 3D view renders tiles, buildings, bridges and landmarks but **not** the 2D `decoration` layer (paths, markings, labels), and its viewport crops the map edges (zoom out with the mouse wheel; top view via `Iso / Top`). Say which decoration you could not see instead of calling it verified.

If the browser is unavailable, say plainly that no visual check happened.

## Deliver

Report: file path, the place and what was simplified, mode, dominant landmark, routes and breaches, BOX pockets (inside / outside the HQ safe zone), roster summary, script results, screenshots, and what still needs a real playtest. Do not create additional maps, change existing maps, or edit game code unless asked. Do not ship the draft: the delivered file has `terrain` and no `surfaceLayout` / `objectLayout`.
