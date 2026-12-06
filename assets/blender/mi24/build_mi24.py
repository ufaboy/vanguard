"""BATTLE TANK - Mi-24 inspired attack helicopter ("Hind"), Blender build script.

Objects (collection Tank_Mi24, so common/bake_export.py can bake and export it):
  Fuselage_Base  airframe, stub wings, rocket pods, ATGMs, chin gun (static)
  MainRotor      5-blade main rotor + hub, origin at the hub; spins about local Z (glTF local Y)
  TailRotor      3-blade tail rotor on the port side of the fin, origin at its hub; spins about local X
Game file: public/models/air_helicopter.glb (wreck: air_helicopter_wreck.glb).

Axes: +X = nose, +Y = port, +Z = up, 1 unit = 1 m, belly at Z = 0 (gear retracted, in flight).
Run:
  blender --background --factory-startup --python build_mi24.py -- <abs out_dir>
  blender --background <out_dir>/heli_mi24.blend --python ../common/bake_export.py -- <abs out_dir>
"""
import math, os, sys
from mathutils import Matrix, Vector

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'common'))
sys.path.insert(0, HERE)
import tankkit as tk
from tankkit import Group
import heli_parts as hp

OUT = tk.out_dir()
scene = tk.reset_scene('Tank_Mi24')

# Two-tone tan / olive camouflage over a light blue-grey belly
CAMO = ((0.045, 0.055, 0.025), (0.11, 0.115, 0.055), (0.25, 0.19, 0.105))
DUST = (0.24, 0.21, 0.16)
tk.MATS.update({
    'paint': tk.make_mat('MI24_Paint_Camo', (0.88, 0.88, 0.88), (1.1, 1.1, 1.1), metal=0.15, rough=(0.5, 0.72),
                         wear=0.55, dust=0.35, grime=0.35, camo=(CAMO, (0.42, 0.7), 0.3),
                         worn=(0.34, 0.34, 0.33), dust_col=DUST, nscale=1.2),
    'belly': tk.make_mat('MI24_Paint_Belly', (0.3, 0.38, 0.42), (0.36, 0.44, 0.47), metal=0.15, rough=(0.5, 0.7),
                         wear=0.4, dust=0.6, grime=0.4, worn=(0.36, 0.36, 0.35), dust_col=DUST, nscale=1.2),
    'frame': tk.make_mat('MI24_Canopy_Frame', (0.06, 0.07, 0.04), (0.09, 0.1, 0.06), metal=0.2, wear=0.6,
                         dust=0.2, worn=(0.3, 0.3, 0.3)),
    'pod': tk.make_mat('MI24_Stores_Olive', (0.06, 0.075, 0.04), (0.085, 0.1, 0.055), metal=0.25, rough=(0.45, 0.7),
                       wear=0.6, dust=0.3, worn=(0.33, 0.33, 0.32), dust_col=DUST),
    'dark': tk.make_mat('MI24_Steel_Dark', (0.03, 0.032, 0.033), (0.055, 0.056, 0.056), metal=0.7,
                        rough=(0.38, 0.62), wear=0.8, dust=0.25, worn=(0.4, 0.4, 0.39), nscale=6.0, dust_col=DUST),
    'exhaust': tk.make_mat('MI24_Exhaust_Burnt', (0.1, 0.092, 0.085), (0.16, 0.14, 0.12), metal=0.55,
                           rough=(0.6, 0.85), wear=0.4, dust=0.1, grime=0.7, worn=(0.2, 0.12, 0.07)),
    'blade': tk.make_mat('MI24_Rotor_Blade', (0.05, 0.052, 0.055), (0.075, 0.078, 0.08), metal=0.35,
                         rough=(0.4, 0.6), wear=0.3, dust=0.0, grime=0.1, worn=(0.3, 0.3, 0.3), nscale=4.0),
    'tip': tk.make_mat('MI24_Blade_Tip', (0.55, 0.45, 0.06), (0.62, 0.5, 0.08), metal=0.1, rough=(0.4, 0.55),
                       wear=0.4, dust=0.0, grime=0.0, worn=(0.35, 0.35, 0.34)),
    'rubber': tk.make_mat('MI24_Tyre', (0.018, 0.018, 0.018), (0.03, 0.03, 0.03), metal=0.0, rough=(0.8, 0.92),
                          wear=0.0, dust=0.6, grime=0.2, bump=0.1, dust_col=DUST),
    'glass': tk.simple_mat('MI24_Canopy_Glass', (0.03, 0.06, 0.07), 0.05, 0.4),
    'lamp': tk.simple_mat('MI24_Lamp_Glass', (0.5, 0.48, 0.4), 0.08),
    'navred': tk.simple_mat('MI24_NavLight_Red', (0.4, 0.02, 0.01), 0.1),
    'navgreen': tk.simple_mat('MI24_NavLight_Green', (0.02, 0.32, 0.06), 0.1),
})

ROOT = tk.empty('Heli_Mi24', (0, 0, 0))
body = Group('Fuselage_Base')
main = Group('MainRotor')
tail = Group('TailRotor')

hp.fuselage(body, hp.belly_key())
hp.canopy_glass(body)
hp.canopy_frames(body)
hp.cockpit_interior(body)
hp.engine_deck(body)
hp.tail_parts(body)
for side in (1, -1):
    hp.wing(body, side)
    hp.wing_stores(body, side)
hp.chin_gun(body)
hp.nose_details(body)
hp.cabin_details(body)

hp.main_rotor_hub(main)
for k in range(5):
    hp.main_rotor_blade(main, k / 5 * math.tau + math.radians(18))
hp.tail_rotor(tail)

ob_tail = tail.build(ROOT, bevel=0.004, offset=hp.TAIL_HUB, origin=hp.TAIL_HUB)
# Game contract (glTF, Y-up): MainRotor spins about its local Y (= Blender local Z, unrotated node);
# TailRotor spins about its local X. Re-base the tail mesh so its spin axis is local X, then
# yaw the node 90 deg so local X points sideways (world +Y, port) again.
ob_tail.data.transform(Matrix.Rotation(-math.pi / 2, 4, 'Z'))
ob_tail.rotation_euler = (0, 0, math.pi / 2)
objs = [
    body.build(ROOT, bevel=0.01),
    main.build(ROOT, bevel=0.006, offset=Vector((0, 0, hp.HUB_Z)), origin=Vector((0, 0, hp.HUB_Z))),
    ob_tail,
]

# Air models fly nose-first along glTF +Z (rotation.y = atan2(dx, dz) in the game): yaw the root
# -90 deg so the +X nose exports as +Z. Done after parenting (children keep their local axes);
# the stage cameras are yawed with it.
ROOT.rotation_euler.z = -math.pi / 2
def _yaw(p):
    return (p[1], -p[0], p[2])

cams = tk.setup_stage(scene, {k: (_yaw(l), _yaw(t), f) for k, (l, t, f) in {
    'front34': ((15, -13, 7.5), (0.5, 0, 2.0), 38),
    'side': ((0, -34, 3.0), (-1.5, 0, 2.2), 45),
    'rear34': ((-17, 14, 9), (-1, 0, 2.2), 40),
    'iso': ((22, 22, 21), (-1, 0, 1.5), 42),
}.items()})
scene.collection.children['Stage'].objects['Ground'].location.z = -1.4
tk.save_and_render(scene, cams, OUT, 'heli_mi24.blend', objs)
