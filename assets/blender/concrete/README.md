# CONCRETE destruction states

Build with the installed Blender in background mode:

```powershell
& 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe' --background --factory-startup --python assets/blender/concrete/build_concrete.py -- <repo>/assets/blender/concrete
```

The output directory must be absolute and inside `assets/blender/`.
The script is deterministic and writes twelve standalone GLBs, a staged Blender scene,
an overview PNG, and a manifest containing triangle counts (126 intact, up to 1,282).

Each GLB contains one centered mesh with one material and an embedded copy of the shared
256-by-256 `concrete_atlas.png` (cast surface, broken aggregate core, steel, rust). The
block matches the procedural tile: a 1.94-unit cast body 1.48 high, a thinner cap slab up
to 1.59, and steel corner angles. Craters are cut with lumpy boolean cutters; the rebar
cage shows only inside a crater, with the bars nearest the impact torn out. Pieces a cut
leaves hanging (concrete lumps, steel, bar ends) are dropped. Ground-facing undersides
are omitted: these assets must stay upright on the ground.

## Breach variants

The scheme is the same as the BRICK asset (`assets/blender/brick/README.md`).

| Variant | Files | States | Breach |
| --- | --- | --- | --- |
| face | `concrete_hp_N.glb` | 4-0 | one face, Blender -Y (game +Z) |
| `C` corner | `concrete_c_hp_N.glb` | 3-1 | the corner between game +Z and +X |
| `L` adjacent | `concrete_l_hp_N.glb` | 2-1 | game +Z and +X faces |
| `O` opposite | `concrete_o_hp_N.glb` | 2-1 | game +Z and -Z faces; state 1 is shot through |

States are model states, not HP: `concreteDamageState` maps a tile's HP to them (4 only
while untouched, then 3 to 1 over equal thirds of its HP, 0 is non-colliding rubble).

## Game integration

After rebuilding, run `node scripts/pack-bricks.mjs concrete` from the project root. This packs every state
listed in `manifest.json` into `public/models/terrain/concrete.glb` with one shared atlas
and material. Hardware WebGL loads it asynchronously; tiles use the procedural block until
it is ready, and keep that fallback if loading fails. Software WebGL keeps the procedural
block without downloading this asset.

The game picks the variant from where shells entered the tile and where blasts came from
(`nextBreach`), turns the tile in 90-degree steps (`breachYaw`), and darkens it with every
hit through a per-tile tint. Rubble inherits the turn, shares the BRICK rubble cap of 32
tiles, and is removed after 12 simulation seconds.
