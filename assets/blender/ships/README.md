# Ships

The source scenes use metres, with the bow along Blender +X. From the repository root, use an absolute path for the output directory.

```powershell
$ships = (Resolve-Path assets/blender/ships).Path
$blender = 'C:/Program Files/Blender Foundation/Blender 5.3/blender.exe'
& $blender -b --factory-startup --python-exit-code 1 --python assets/blender/ships/build_ships.py -- $ships game
node scripts/optimize-models.mjs --world assets/blender/ships/ships.glb
Copy-Item -LiteralPath assets/blender/ships/ships.glb -Destination public/models/ships.glb
& $blender -b --factory-startup --python-exit-code 1 --python assets/blender/ships/build_ships.py -- $ships compare
```

Omit the last argument after the output directory to rebuild the detailed studies. The `compare` mode imports the shipped Draco file and renders both ships with a one-cell grid. Keep its preview dimensions in sync with `public/src/game/vehicles/ships.js`.

## Placement

Map JSON can include a top-level `ships` array. Each entry starts at the north-west corner of its footprint. The default bow direction is north. Rotation is in degrees around Three.js +Y, with 90 facing west. Every occupied cell must be clear deep water. The ships are stationary and block tank movement.

```json
{
  "ships": [
    { "kind": "CORVETTE", "row": 25, "col": 36, "turretYaw": -15 },
    { "kind": "BARGE", "row": 5, "col": 10, "rotation": 90,
      "cargo": [{ "model": "TOW_CONTAINER", "x": 0, "z": 1, "rotation": 90 }] }
  ]
}
```

The corvette occupies 12 by 2 cells and the barge 9 by 3. The optional cargo array uses keys from `terrain/props.glb`. Offsets are in cells from the center of the free deck, with negative Z toward the bow. For dynamic objects, parent an Object3D to `CargoDeck` using local world units. The corvette's `SalvoYaw` node rotates independently. The initial angle is relative to the model's authored pose.

Contract cargo scenarios can place a barge by its **center** via `cargo.start`. Use only one placement method per vessel.
