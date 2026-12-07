---
name: decorate-map
description: Add thematic ground decals (`terrain.decal`) and crushable 3D props (`terrain.prop`) to existing BATTLE TANK (Vanguard) battlefield maps without altering terrain, buildings, enemies, or gameplay balance. Use when the user asks to decorate, dress, or add props/decals to one or more existing maps, or invokes /decorate-map.
---

# Decorate Map

Enrich existing 40×40 BATTLE TANK (Vanguard) maps with environmental storytelling — road markings, puddles, loading bays, streetlamps, fences, shrubs, barricades, and parked cars — while preserving all gameplay geometry, routes, and i18n keys.

Follow the repository's `AGENTS.md`. Treat current code (`public/src/game/terrains/terrain-format.js`, `public/src/game/render/decoration.js`, `public/src/game/terrains/tactical-models.js`, `editor/src/catalog.js`) as the runtime source of truth.

## Inputs & Modes

- **Target map(s)** (required): a single map path or mission/contract name (default), or a batch of maps when the user explicitly requests multiple maps or all undecorated maps.
- **Scope**: modify **only** `terrain.decal` and `terrain.prop` inside the shipped map JSON. Never alter surfaces, walls, buildings, bridges, rails, mines, `decoration.paths`, enemies, spawns, or rewards.

## Exact Tuple Contracts

### `terrain.decal` (8 allowed kinds)
Stored as compact tuples in `terrain.decal`:
- `[kind, row, col]`
- `[kind, row, col, size]`
- `[kind, row, col, size, text]` — for `label`
- `[kind, row, col, size, null, rotationDeg]` — when rotated (e.g. `crosswalk`, `helipad`)

Uniqueness rule: every `(kind, row, col)` tuple must be unique in `terrain.decal` (duplicates produce identical `deco-<kind>-<r>-<c>` IDs and fail `normalizeDecoration`).

### `terrain.prop` (6 allowed kinds)
Stored as compact tuples in `terrain.prop`:
- `[kind, row, col]`
- `[kind, row, col, rotationDeg]` (`0`, `90`, `180`, or `270`)

## Preservation Policy

1. **Always preserve all existing `label` decals verbatim** — their English strings are i18n keys in `public/src/i18n/locales/*/maps.js`.
2. **Preserve valid existing `gravel_road`, `helipad`, and valid decals/props** on the map.
3. **Only remove** clearly broken or invalid entries (e.g. a prop on `DEEP_WATER` or an occupied object cell, or a `crosswalk` not on `ROAD`), and augment the map with missing contextual details.

## Global Placement Guards

- **Props (`terrain.prop`)**:
  - Cell must have `object == null` and `surface !== DEEP_WATER`.
  - Avoid `ICE`, `BRIDGE`, `RAIL_BRIDGE`, `RAIL`, and `TRENCH`.
  - Keep clear of `baseCell` (+2-cell HQ safe zone), `playerSpawnCell` (+1-cell margin), and `enemies.entrances` (+1-cell margin).
  - Never block narrow 1-cell corridors or cut across active `ROAD` lanes.
- **Decals (`terrain.decal`)**:
  - Keep `crosswalk`, `parking`, `loading`, `hazard_zone`, `helipad`, and `shallow_water` off `DEEP_WATER`, `ICE`, and solid objects (buildings/walls).

## Per-Item Placement Rules

### Props (`terrain.prop`)

1. **`lamp`** — Streetlight pole with overhanging arm (`0` = arm points East, `90` = North, `180` = West, `270` = South).
   - Place along `ROAD` edges, `PAVERS`, plazas, bridge approaches, and checkpoints spaced every **4–6 cells**.
   - Rotate so the overhanging arm faces the road or plaza.
2. **`fence`** — Segment spanning the cell (`0`/`180` = East–West, `90`/`270` = North–South).
   - Place in **continuous lines of 2–5 adjacent cells** along courtyard borders, parks, farmsteads, and depot perimeters, aligned with the border. Avoid stray single-cell fences.
3. **`barricade`** — Tactical roadblock / sandbag-beam obstacle.
   - **Skip on object-dense maps** (`objectCount >= 360` cells, ≥ ~22.5% of the 40×40 grid): only add `barricade` on sparser maps that need tactical cover/chokepoint dressing.
   - Place at checkpoints, plaza entries, and wide road shoulders; always leave a clear passable lane of **≥ 1–2 cells**.
4. **`car`** — Intact civilian vehicle (**explodes when crushed or shot**).
   - Cap at **1–4 per map**.
   - Place on `parking` decals, courtyards, or wide road shoulders aligned with the road/parking bay, at least **5+ cells** away from HQ (`baseCell`) and `playerSpawnCell`, and never in narrow chokepoints.
5. **`car_wreck`** — **Do NOT place manually.**
   - Car wrecks are generated dynamically during combat when `car` props are destroyed. Leave existing ones untouched if already present on a legacy map, but never add new `car_wreck` entries.
6. **`shrub`** — Organic bush / lavender cluster.
   - **Skip on object-dense maps** (`objectCount >= 360` cells, ≥ ~22.5% of the 40×40 grid) unless it is a `provence`/`lavender` map that specifically calls for lavender rows.
   - **Natural ground only**: `GRASS`, `GROUND`, and occasionally `SAND`/`SNOW` in desert/alpine maps. Never place on `ROAD`, `PAVERS`, `STONE`, `RAIL`, `SWAMP`, or `MUD`.
   - Cluster in groups of **2–4 cells** along `FOREST` fringes, park edges, garden fences, and rural roadsides. On `provence`/`lavender` maps, align in parallel lavender field rows.

### Decals (`terrain.decal` — 8 allowed kinds)

1. **`crosswalk`** — Pedestrian zebra crossing.
   - Strictly on **straight `ROAD` cells** (never corners, curves, or bridges), **1–2 cells** before intersections or linking plazas/buildings.
   - Use `["crosswalk", r, c, 1, null, 0]` for North–South roads and `90` for East–West roads.
2. **`parking`** — Painted parking stalls.
   - Place on `PAVERS`, `GROUND`, or wide roadside pockets adjacent to `HOUSE_1`/`HOUSE_2` or plazas; serves as a natural anchor for 1–2 `car` props.
3. **`loading`** — Cargo loading bay outline.
   - Place adjacent to warehouses (`HOUSE_1`/`HOUSE_2`), `CONTAINER`, `RAIL` sidings, docks, or depots on `GROUND`, `PAVERS`, or `GRAVEL` (`size: 1–2`, **1–3 per map**).
4. **`hazard_zone`** — Dashed yellow caution marking.
   - Place directly beside `BARREL`, `WATER_TOWER`, `OIL_SLICK`, rail crossings, or depot checkpoints (`size: 1–1.5`, **1–4 per map**).
5. **`helipad`** — 2×2 landing pad (`row + 0.5`, `col + 0.5`, `size: 2`).
   - At most **1 per map**, only where thematically justified (military base, fortress, port, alpine outpost, capital HQ courtyard), with all 4 cells clear of objects.
6. **`gravel_road`** — Dirt/gravel track overlay.
   - Only on `GROUND`, `SAND`, `ASH`, `GRASS`, `PAVERS`, `SWAMP`, or `MUD`.
   - Build connected feeder tracks (**≥ 3 connected cells**, never 1-cell stubs) linking yards/clearings to `ROAD`.
7. **`label`** — District/sector ground text (`1–40` printable English ASCII chars).
   - **Never add, edit, or delete** `label` entries unless explicitly requested (they are i18n keys).
8. **`shallow_water`** — Translucent puddle overlay.
    - Place in natural clusters of **1–3 cells** (**2–8 cells total per map**; **0** in `desert` except right beside oases or water towers).
    - Ideal near `DEEP_WATER` shorelines, docks, bridge abutments, `MUD`/`SWAMP`/`ICE` edges, and `WATER_TOWER` on `ROAD`, `PAVERS`, `STONE`, or `GROUND`. Never place on `DEEP_WATER`, `ICE`, `BRIDGE`, `RAIL_BRIDGE`, or inside walls/buildings.

## Target Density & Biome Guidance

Aim for **moderate, believable density** per 40×40 map: **~12–28 props** and **~6–16 non-gravel decals** (urban/industrial maps toward the upper end; alpine/desert/forest maps toward the lower end).

| Biome / Theme | Typical Props | Typical Decals |
|---|---|---|
| `urban` / `capital` | `lamp` along avenues/plazas, `fence` lines around courtyards, `shrub`/`barricade` (only if `objectCount < 360`), 1–3 `car` on `parking`/shoulders | `crosswalk`, `parking`, `shallow_water` puddles |
| `industrial` / ports / rail yards | `lamp` on loading aprons, `fence` lines around yards, `barricade` at gates (if `objectCount < 360`), 1–2 `car` in lot | `loading`, `hazard_zone` near barrels/towers/rails, `shallow_water` |
| `forest` / rural | `shrub` clusters along clearings & tree lines (if `objectCount < 360`), `fence` lines around farmsteads/outposts, sparse `lamp` at crossroads | `gravel_road` feeder tracks, `shallow_water` near streams/bridges |
| `alpine` / winter | sparse `shrub`, `barricade` at pass checkpoints (if `objectCount < 360`), `lamp` at tunnels/stations | `shallow_water` near melting ice/bridges, `hazard_zone`, `helipad` (outposts) |
| `coast` | `lamp` on quay, `barricade`/`shrub` (if `objectCount < 360`), 1–2 `car` | `loading`, `shallow_water` near seawalls/docks, `parking` |
| `desert` | `barricade`/`shrub` (if `objectCount < 360`), sparse `fence` around oases/depots, 1–2 `car` at depot | `hazard_zone`, `loading`, `helipad`, `shallow_water` only around oases/water towers |

## Workflow

Execute directly (no upfront brief approval pause):

1. **Inspect the map**: run a quick Node.js script using `unpackTerrain` (`public/src/game/terrains/terrain-format.js`) to inspect `surfaceGrid`, `objectGrid`, `baseCell`, `playerSpawnCell`, `enemies.entrances`, theme, and existing `decals`/`props`.
2. **Plan & place**: choose biome-appropriate `terrain.decal` and `terrain.prop` entries respecting all global guards, per-item rules, preservation policy, and target density.
3. **Write the map JSON**: update `terrain.decal` and `terrain.prop` in-place using Node.js UTF-8 (`fs.readFileSync(..., 'utf8')` / `fs.writeFileSync(..., 'utf8')`, never PowerShell `Set-Content`/`Get-Content`), keeping compact formatting.
4. **Verify with scripts**:
   - `node .agents/skills/create-map/scripts/check-map.mjs <map.json>` (must pass with `OK`).
   - `node scripts/bake-map.mjs --check <map.json>` (verify no new issues introduced by your edits).
5. **Optional visual check**: only if the user explicitly asks for a visual check, open `http://localhost:<port>/editor/?map=/<map-json-path>` and inspect.

## Deliver

Report concisely:
- Map path(s) updated.
- Summary of added/kept/removed `terrain.decal` and `terrain.prop` counts by kind (noting any explosive `car` placements).
- Script verification results (`check-map.mjs`, `bake-map.mjs --check`).
