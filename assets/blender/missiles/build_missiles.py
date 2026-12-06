"""BATTLE TANK - flight-model ATGMs (player and enemy), Blender build script.

Objects (one per missile, nose along +X, built by common/missilekit.py):
  Missile_Player   slender top-attack ATGM fired by the player's ROCKET_LAUNCHER pod
  Missile_Enemy    heavier beam-riding ATGM fired by every enemy and boss launcher
The game loads them from public/models/missiles.glb (projectile-visuals.js) and falls back to the
matching procedural model until the GLB is ready. Motor plume and glows stay procedural FX.

Pipeline (absolute output directory inside assets/blender/missiles):
  blender --background --factory-startup --python build_missiles.py -- <abs>/assets/blender/missiles
  blender --background <abs>/assets/blender/missiles/missiles.blend --python ../common/bake_export.py -- <same dir>
  pnpm run optimize-models -- missiles
"""
import math, os, sys
from mathutils import Matrix

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
import tankkit as tk
import missilekit as mk
from tankkit import Group

OUT = tk.out_dir()
scene = tk.reset_scene('Tank_Missiles')
tk.MATS.update(mk.missile_materials())
ROOT = tk.empty('Missiles', (0, 0, 0))

objs = []
for name, build, y in (('Missile_Player', mk.player_atgm, 0.35), ('Missile_Enemy', mk.enemy_atgm, -0.35)):
    g = Group(name)
    build(g, Matrix.Translation((0, y, 0.5)))
    objs.append(g.build(ROOT, bevel=0.002))

cams = tk.setup_stage(scene, {
    'side34': ((1.55, -1.75, 1.15), (0.0, 0.0, 0.48), 50),
    'top': ((0.9, -0.9, 2.4), (0.0, 0.0, 0.5), 50),
})
tk.save_and_render(scene, cams, OUT, 'missiles.blend', objs)
