# Map vocabulary

Snapshot of the runtime contract. Before relying on a value, confirm it in `public/src/game/terrains/terrain-format.js` (the shipped `terrain` keys), `public/src/game/terrains/layers.js` (`canPlaceOnSurface`, `isTilePassable`), `public/src/game/terrains/surfaces.js` (`SURFACE_CONFIGS`: `passableByTracks`, `blocksProjectiles`, `maxHP`) and the draft tokens in `scripts/layered-layout.mjs`. The user tunes these values often, so the code wins.

## Grid

- `gridSize: 40`, `tileSize: 2`. Coordinates are `{ row, col }` from the top-left; row 0 is the north (enemy) edge and row 39 the south (player) edge.
- Every cell has a **surface** and an optional **object**. A shipped map stores both as rectangles in `terrain` (`"road": [[row, col, height, width], ...]`); an authoring draft writes them as `surfaceLayout` / `objectLayout` (40 strings of 40 tokens, `.` = no object). `scripts/pack-map.mjs` converts between the two. The tokens below are the draft tokens (the same letters as the map editor); the `terrain` key is in brackets.

## Surfaces (`surfaceLayout`)

| Char | Surface (`terrain` key) | Driving | Use it for |
| --- | --- | --- | --- |
| `.` / `G` | Ground (`ground`, or no entry) | normal | dirt fields, yards, open natural ground |
| `R` | Road (`road`) | faster (×1.2) | the paved road network only, never scattered |
| `P` | Pavers (`pavers`) | faster (×1.12) | cobblestone squares, urban plazas, station forecourts |
| `g` | Gravel (`gravel`) | slightly slow (×0.94) | gravel yards, rail sidings, quarry roads |
| `V` | Grass (`grass`) | normal | meadows, verges, parks, forest floor |
| `S` / `N` | Sand (`sand`) | slow (×0.78) | deserts, beaches, riverbanks, construction sites |
| `*` | Snow (`snow`) | slow (×0.84, light drift) | alpine snowfields, winter battlefields |
| `m` | Mud (`mud`) | slow (×0.68) | churned front-line tracks, wet earth |
| `^` | Stone (`stone`) | top speed capped (1.5 cells/s) | rocky ground, scree, quarries, mountain slopes |
| `M` | Swamp / bog (`swamp`) | very slow (×0.58) | marshes, wet riverbanks, flooded fields |
| `U` | Rubble (`rubble`) | very slow, slows all-terrain hulls too | collapsed buildings, ruined walls, bombed streets |
| `t` | Anti-tank trench (`trench`) | **impassable** for stock tracks; water-crossing hulls and bridges cross | fortified defensive ditches, anti-tank barriers |
| `I` | Ice (`ice`) | slippery for the player | frozen lakes and rivers, glaciers, iced roads |
| `W` | Water (`water`) | impassable for tracks (`CH1`–`CH5`); hover enemies cross it | rivers, lakes, sea, canals, docks |
| `#` | Rail (`rail`, plus `rail_curve` / `rail_t_junction*` pieces) | normal | railway lines (see the railroad rules in SKILL.md) |

## Objects (`objectLayout`)

"Blocks shells" is `blocksProjectiles`: only those objects break a firing lane. Forest, hedgehogs and sandbags do not.

| Char | Object (`terrain` key) | Blocks tanks | Blocks shells | HP | Notes |
| --- | --- | --- | --- | --- | --- |
| `B` | Brick wall (`brick`) | yes | yes | 4 | walls, fences, garden walls, ruins, breach points |
| `C` | Concrete wall (`concrete`) | yes | yes | 16 | bunkers, quays, dams, industrial walls, hard breaches |
| `A` | 1-storey building (`house1`) | yes | yes | 25 | houses, sheds, warehouses; collapses into rubble |
| `P` | 2-storey building (`house2`) | yes | yes | 70 | apartment blocks, offices, factory halls |
| `F` | Forest canopy (`forest`) | no | no | – | woods, tree lines, parks; hides tanks |
| `X` / `Z` | Czech hedgehog (`hedgehog`) | yes | no | – | defence lines beside or across roads (leave a gap) |
| `S` | Sandbags (`sandbags`) | yes (dozer blade / F5 / bosses crush them) | no | 3 | field parapets, checkpoints, gun pits |
| `D` / `O` | Fuel barrel (`barrel`) | yes | yes | 1 | explodes with chain reactions |
| `L` | Oil slick (`oil`) | no (slightly slow) | no | – | flammable, chain-ignites; spills at depots, around barrels and wrecks. A draft may also write `L` in `surfaceLayout`: packing moves it to this layer (dropped under another object) |
| `Q` | Supply boxes, BOX (`boxes`) | yes | yes | 2 | loot caches; release random power-ups |
| `J` | Shipping container (`container`, 2 cells) | yes | yes | 8 | docks, rail yards, depots |
| `Y` | EMP transformer (`transformer`) | yes | yes | 2 | substations; destroying it stalls nearby electronics |
| `T` | Water tower (`water_tower`) | yes | yes | 2 | a classic dominant landmark |
| `=` | Bridge (`bridge`) | no (fast) | no | – | on water (or ice / swamp / mud / trench) where a road crosses it |
| `V` / `M` | Rail car / locomotive (`rail_car` / `locomotive`) | yes | yes | 10 / 16 | rolling stock on `#` rail only |
| `H` | Allied HQ (draft only; `baseCell` in a shipped map) | – | – | – | exactly two cells `HH` on the southern outer row |
| `E` | Enemy base (`enemy_base`) | – | – | 48 | `stronghold_assault` only |

### Buildings

Each connected cluster of `A` (or of `P`) becomes one modular building with outward-facing walls and one style. The style mix comes from `environment.theme` (`THEME_ITERATION2_SHARE` in `building-layout.js`): `urban` is all residential; `industrial` and `desert` are mostly warehouses / factories / offices; `coast` and `capital` are mostly residential. So:

- One cluster = one building. Separate neighbouring houses with at least one cell (a yard, a lane) or by alternating `A` and `P`.
- The cluster's shape is the building's footprint: use `2×N` footprints, L-/U-/T-/H-/cross-shapes, or courtyard rings of real-looking proportions, not single cells. Residential and regular `A`/`P` buildings must not have enclosed interior (`core`) cells (only large `P` industrial halls/warehouses may). Thin 1-cell wings/rings are allowed; prefer open courtyards with a 1–2 cell driveway, while closed decorative courtyards holding grass (`V`), trees (`F`), crates (`Q`), or ground (`.`) are also allowed.
- `B` and `C` always render as plain wall blocks, not buildings.

## What may stand on what (`canPlaceOnSurface`)

| Object | Allowed surfaces |
| --- | --- |
| `=` bridge | `W`, `I`, `^`, `M`, `U`, `t`, `m` |
| `F` forest | `.` ground, `V` grass, `*` snow |
| `D` barrel, `L` oil | `.`, `S`, `^`, `V`, `R`, `L`, `*`, `g`, `m`, `P` |
| walls (`B`, `C`, `J`) and decorations (`X`, `S`, `Q`, `Y`, `K`) | dry solid ground: `.`, `S`, `^`, `V`, `R`, `U`, `#`, `*`, `g`, `P` |
| buildings (`A`, `P`), `T`, `H`, `E` | `.`, `^`, `V`, `*`, `g`, `P` (`FACILITY_SURFACES`: **not** road or sand) |
| `V` rail car, `M` locomotive | `#` rail only |

Nothing except a bridge stands on water, swamp, ice or trench. `pack-map.mjs` does not fix bad pairs; `scripts/bake-map.mjs` resets the surface under an incompatible object to ground, so check placements before baking.

## 3D landmarks (`landmarks3d`)

`[{ "kind": "...", "row": r, "col": c }]` with a kind from `PLACEABLE_LANDMARKS` (`terrains/landmarks.js`); `row` / `col` is the footprint's top-left cell. These are real monuments, so use them only where they truly belong:

- Paris: `EIFFEL_TOWER` (3×3; only the four corner legs block, tanks drive under it), `ARC_DE_TRIOMPHE` (3×2; outer columns block, the middle column is the drivable arch running north-south), `NOTRE_DAME` (4×2), `LOUVRE_PYRAMID` (2×2), `SACRE_COEUR` (3×2) (all fully blocked), `CONCORDE_OBELISK` (1×1, blocked).
- Berlin: `BRANDENBURG_GATE` (7×2; cells 0, 2, 4, 6 block, cells 1, 3, 5 are drivable passages running north-south; an object such as `B` may close a passage) and `VICTORY_COLUMN` (2×2, fully blocked).
- Versailles: `VERSAILLES_PALACE` (16×3, fully blocked, garden front facing north), `LATONA_FOUNTAIN` and `APOLLO_FOUNTAIN` (2×2, fully blocked).
- Brussels: `CINQUANTENAIRE_ARCH` (11×2; colonnade cells 0-1 and 9-10 and piers 2, 4, 6, 8 block, cells 3, 5, 7 are drivable arches running north-south), `ATOMIUM` (3×3, fully blocked), `BRUSSELS_TOWN_HALL` (6×2, fully blocked, front facing north) and `MANNEKEN_PIS` (1×1, blocked).
- Rome: `COLOSSEUM` (10×8, ring with north-south axial passage), `ARCH_OF_CONSTANTINE` (7×2; 3 drivable passages), `FORUM_COLUMNS` (3×1, fully blocked).
- Vienna: `HOFBURG_PALACE` (6×2, fully blocked), `ST_STEPHENS_CATHEDRAL` (4×2, fully blocked), `MICHAELERTRAKT` (7×2, front facing north; wing cells 0-2 and 4-6 block, cell 3 is the drivable dome gate running north-south), `BURGTOR` (7×2; piers 0, 2, 4, 6 block, cells 1, 3, 5 are drivable passages running north-south) and `HELDENPLATZ_STATUE` (1×1, blocked equestrian statue).
- Amsterdam: `AMSTERDAM_CANAL_HOUSES` (4×2, fully blocked), `WESTERKERK` (3×2, fully blocked).
- Barcelona: `SAGRADA_FAMILIA` (4×4, fully blocked), `BARCELONA_CATHEDRAL` (3×2, fully blocked), `MONTJUIC_CASTLE` (5×3, fully blocked), `COLUMBUS_MONUMENT` (2×2, fully blocked), `W_HOTEL_BARCELONA` (3×2, fully blocked).
- Alps & Pyrenees: `NEUSCHWANSTEIN` (5×3, fully blocked), `HOHENSALZBURG` (5×3, fully blocked), `MONTSERRAT_MONASTERY` (5×2, fully blocked).
- Italy: `MILAN_DUOMO` (4×3, fully blocked), `VERONA_ARENA` (6×5, ring with north-south axial passage at cols 2-3), `PANTHEON` (4×4, fully blocked).
- Germany: `REICHSTAG_DOME` (5×3, fully blocked), `FRAUENKIRCHE` (3×3, fully blocked), `ZOLLVEREIN_TOWER` (3×2, fully blocked).
- Rotterdam: `ERASMUS_BRIDGE` (7×2, drivable bridge deck).

The map scripts treat landmark footprints as solid walls (`#` in `layered-layout.mjs`).

A new monument needs a Blender build (`assets/blender/landmarks*/`), a `LANDMARK_SPECS` entry with its footprint and GLB `pack`, and a procedural fallback. For other places, build the dominant landmark from tiles (water tower, bridge, a large `P` block, a square with a label, a dam, a quay).

## Map JSON fields

Use a recent map of the same mode as the template. Typical top-level keys:

- `mapId`, `id`, `name`, `subtitle`, `objective`, `gameMode`, `gridSize`, `tileSize`
- `playerSpawnCell`, `baseCell`, `enemyBase` (`stronghold_assault`: `{ cell, name, maxHp, fortifyPerimeter: true }`)
- `rules` (`spawnSectorBossOnClear`, `defeatOnBaseLoss`), `completionReward`
- `environment` (`theme`, `tint`, `fogColor`, `groundColor`)
- `design` (`enemySide`, `tacticalIdentity`, `breaches[]`, `reference`)
- `decoration` (see decoration.md: `paths`, `landmarks`, `exclusions`; there are no `zones`)
- `enemies` (`initialSpawnCount`, `maxConcurrent`, `spawnIntervalSec`, `entrances[{id,row,col}]`, `encounters[{id,label,enemies[],initialCells?,entrances[],patrolRoute[],recoverySec}]`, optional `nextWave: { when: "cleared", delaySec }` to start each group exactly `delaySec` after the previous one is fully destroyed; without it the next group starts when at most one tank is left and `recoverySec` is halved)
- `terrain`: every tile plus `landmark` (3D monuments), `decal` (labels, crosswalks, parking: `[kind, row, col, size?, text?, rotation?]`), `prop` (`lamp`, `fence`, `car`, `car_wreck`, `shrub`, `barricade`: crushable 3D props), `mine`, `mine_sign` (rotation in degrees), rail pieces. A mine blast detonates every other mine within `LAND_MINE.BLAST_RADIUS_CELLS * 0.85` cells (currently about 1.9): never put mines side by side or diagonally adjacent; space them 2 cells apart in a line or in a 2×1 knight offset (`check-map` fails on chaining pairs). A draft holds `surfaceLayout` / `objectLayout` and top-level `landmarks3d`, `decals`, `props`, ... instead; `pack-map.mjs` folds them into `terrain`.

Map text (`name`, `subtitle`, `objective`, encounter labels, decal and decoration labels) is English. Encounter labels and map names are translated in `public/src/i18n/locales/<locale>/maps.js` (keyed by the English text; `node scripts/i18n-keys.mjs <locale>` lists missing ones); decal labels are not translated. For a new map the skill does not add i18n entries; that happens when the map is integrated.
