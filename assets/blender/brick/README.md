# BRICK destruction prototype

Build with the installed Blender in background mode:

```powershell
& 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe' --background --factory-startup --python assets/blender/brick/build_brick.py -- <repo>/assets/blender/brick
```

The output directory must be absolute and inside `assets/blender/`.
The script is deterministic and writes twelve standalone GLBs, a staged Blender scene,
an overview PNG, and a manifest containing triangle counts.

Each GLB contains one centered mesh with one material and an embedded copy of the
shared 256-by-256 `brick_atlas.png`. Blender's
Z-up coordinates are converted to glTF Y-up on export. The intact asset targets a
2-by-2 world-unit tile and a height of 1.35 (the raised faces add 0.008 units).
Fractures have irregular recessed surfaces and exposed granular clay cores. Mortar,
clay color variation, and pores survive export without procedural Blender shaders.
Only exposed brick surfaces are emitted; buried faces and separate mortar cubes are
omitted. Staggered course overlaps are split before visibility checks to avoid holes.
Ground-facing undersides are omitted: these assets must stay upright on the ground.

| State | Original triangles | Current triangles |
| --- | ---: | ---: |
| 4 HP | 6,048 | 2,112 |
| 3 HP | 5,528 | 2,286 |
| 2 HP | 3,720 | 2,244 |
| 1 HP | 1,744 | 954 |
| Rubble | 1,056 | 120 |

The intact GLB decreased from 607,904 to 265,528 bytes, including its embedded atlas.
These are asset counts, not measured frame-time improvements.

## Breach variants

| Variant | Files | States | Breach |
| --- | --- | --- | --- |
| face | `brick_hp_N.glb` | 4-0 | one face, Blender -Y (game +Z) |
| `C` corner | `brick_c_hp_N.glb` | 3-1 | the corner between game +Z and +X |
| `L` adjacent | `brick_l_hp_N.glb` | 2-1 | game +Z and +X faces |
| `O` opposite | `brick_o_hp_N.glb` | 2-1 | game +Z and -Z faces; state 1 is shot through |

A two-face state carries the craters of the face state one HP above it plus the second
crater, so the game can switch variant on a hit without closing an existing hole. The game
picks the variant from where the shells entered the tile (`nextBreach`) and turns it in
90-degree steps (`breachYaw`); rubble inherits the turn. Variant triangle counts are in
`manifest.json` (882 to 1,926).

States `4`, `3`, `2`, and `1` correspond to remaining HP. State `0` is low rubble
intended to have no collision. The damage direction is Blender -Y (game +Z).
The HP/collision extras are metadata only: no gameplay behavior is implemented by
the files themselves.

## Game integration

After rebuilding, run `node scripts/pack-bricks.mjs` from the project root. This packs every state
listed in `manifest.json` into `public/models/terrain/brick.glb` with one shared atlas and material.
Hardware WebGL loads this asset asynchronously; tiles use procedural geometry until
it is ready, and keep that fallback if loading fails. Software WebGL retains the
procedural version without downloading this asset.

Damage and engineer repairs select the corresponding model without changing HP,
navigation, or collision rules. Destroyed cells become passable immediately; rubble
is nonblocking, capped at 32 tiles, and removed after 12 simulation seconds. TileBatcher
reuses state geometry and compacts instance slots after damage/removal.

Run `node scripts/browser-smoke.mjs bricks` for a controlled hardware comparison or append
`-- --software` for SwiftShader. Results and screenshots are written to
`artifacts/brick-benchmark/`. The harness freezes mission 01 and uses identical
procedural tanks during timing, then restores real tank loading for a simulation
smoke test. These measurements isolate terrain rendering rather than full combat FPS.

The preview scene displays all states side by side. The standalone GLBs are exported
before those presentation offsets, labels, lights, and ground are added.
