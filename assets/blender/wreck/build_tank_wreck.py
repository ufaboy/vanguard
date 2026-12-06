"""BATTLE TANK - 4-archetype burnt-out tank wreck library, Blender build script.

Builds 4 distinct single-mesh wreck variants inside one Tank_Wreck collection:
  - Wreck_Light  : SCOUT, STEALTH (compact wedge hull, NO turret, gaping crater, torn light tracks)
  - Wreck_Medium : PLAYER, STANDARD, STRIKER, FLAMETHROWER, JAMMER, ENGINEER (MBT + skewed turret)
  - Wreck_Heavy  : ARMOR, SAPPER, HOWITZER, MAMMOTH, INFERNO, TITAN (wide hull, skirts, twin barrels)
  - Wreck_Hover  : HOVER, BOSS_HYDRA (slumped rubber hover skirt, no tracks, ripped rear turbines)

Each variant has -90 deg Z rotation baked into its vertices so it faces +Z in glTF with identity
node transform. Temporarily arranges all 4 in a 2x2 showcase to render previews, then resets
all 4 to (0, 0, 0) before saving tank_wreck.blend.

Run:
  blender --background --factory-startup --python build_tank_wreck.py -- <abs out_dir>
  blender --background <out_dir>/tank_wreck.blend --python ../common/bake_export.py -- <abs out_dir>
"""
import math, os, random, sys
import bmesh, bpy
from mathutils import Vector, Matrix, noise

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'common'))
import tankkit as tk
from tankkit import T, Group

OUT = tk.out_dir()
scene = tk.reset_scene('Tank_Wreck')
rng = random.Random(42)

ASH = (0.28, 0.27, 0.25)
SCORCH_CAMO = ((0.015, 0.015, 0.013), (0.045, 0.048, 0.032), (0.09, 0.08, 0.055))
tk.MATS.update({
    'char': tk.make_mat(
        'Wreck_Char', (0.02, 0.019, 0.018), (0.048, 0.044, 0.04),
        metal=0.15, rough=(0.76, 0.96), wear=0.65, worn=(0.24, 0.23, 0.22),
        dust=0.55, grime=0.65, bump=0.55, nscale=3.2, dust_col=ASH,
    ),
    'scorch': tk.make_mat(
        'Wreck_Scorch', (0.65, 0.65, 0.65), (0.95, 0.95, 0.95),
        metal=0.15, rough=(0.62, 0.88), wear=0.88, worn=(0.14, 0.065, 0.03),
        dust=0.5, grime=0.7, bump=0.42, camo=(SCORCH_CAMO, (0.45, 0.75), 0.45),
        dust_col=ASH, nscale=1.6,
    ),
    'rust': tk.make_mat(
        'Wreck_Rust', (0.075, 0.038, 0.022), (0.17, 0.08, 0.038),
        metal=0.52, rough=(0.62, 0.86), wear=0.72, worn=(0.28, 0.26, 0.24),
        dust=0.48, grime=0.6, bump=0.45, nscale=4.0, dust_col=ASH,
    ),
    'ember': tk.make_mat(
        'Wreck_Ember', (0.03, 0.012, 0.008), (0.09, 0.024, 0.01),
        metal=0.1, rough=(0.82, 0.96), wear=0.4, worn=(0.18, 0.05, 0.015),
        dust=0.35, grime=0.8, bump=0.65, nscale=5.0, dust_col=ASH,
    ),
    'rubber': tk.make_mat(
        'Wreck_Rubber', (0.016, 0.016, 0.016), (0.035, 0.034, 0.033),
        metal=0.05, rough=(0.88, 0.98), wear=0.45, worn=(0.18, 0.17, 0.16),
        dust=0.6, grime=0.7, bump=0.5, nscale=4.5, dust_col=ASH,
    ),
})

ROOT = tk.empty('Tank_Wreck_Root', (0, 0, 0))
YAW_FIX = Matrix.Rotation(-math.pi / 2, 4, 'Z')


def dent_verts(verts, amp=0.05, scale=1.4, min_z=0.08):
    for v in verts:
        if v.co.z > min_z:
            v.co += noise.noise_vector(v.co * scale) * amp


def finalize_group(g):
    """Bakes -90 deg Z yaw so +X front exports as glTF +Z front, then builds object under ROOT."""
    bmesh.ops.transform(g.bm, matrix=YAW_FIX, verts=list(g.bm.verts))
    return g.build(ROOT, bevel=0.012)


def add_ring_crater(g, cx, cy, cz, outer_r, inner_r, pet_count=9, plate_w=0.44):
    g.cyl('char', outer_r, 0.14, T((cx, cy, cz)), segs=20, caps=True)
    g.cyl('ember', inner_r, 0.18, T((cx, cy, cz - 0.02)), segs=18, caps=True)
    for i in range(pet_count):
        ang = (i / float(pet_count)) * math.pi * 2.0 + rng.uniform(-0.18, 0.18)
        r = outer_r * 0.94 + rng.uniform(-0.05, 0.05)
        px = cx + math.cos(ang) * r
        py = cy + math.sin(ang) * r
        tilt_out = rng.uniform(0.38, 0.92)
        yaw = ang + math.pi * 0.5
        M = T((px, py, cz + 0.06), (0.0, tilt_out, yaw))
        g.box('scorch' if i % 2 == 0 else 'char', (plate_w, 0.24, 0.07), M)


# ---------------------------------------------------------------------------
# 1. Wreck_Light: compact wedge hull, NO turret (blown off), gaping crater
# ---------------------------------------------------------------------------
def build_light():
    g = Group('Wreck_Light')
    vs_hull = tk.new_verts(g.bm, lambda: (
        g.prism_xz('scorch', [
            (-2.55, 0.34), (-2.35, 1.04), (1.15, 1.06),
            (2.60, 0.62), (2.35, 0.34),
        ], -0.96, 0.96),
        g.box('char', (4.6, 1.8, 0.22), T((-0.05, 0.0, 0.28))),
        add_ring_crater(g, 0.15, 0.0, 1.05, 0.88, 0.72, pet_count=10, plate_w=0.38),
        # Internal ammo rack / charred ribs visible inside the open crater
        g.box('rust', (0.7, 0.9, 0.08), T((0.15, 0.0, 0.94), (0.1, -0.15, 0.4))),
        # Blown-open rear engine deck
        g.box('rust', (1.2, 1.4, 0.1), T((-1.55, 0.0, 1.02))),
        g.box('char', (0.55, 0.65, 0.05), T((-1.45, 0.36, 1.14), (0.4, -0.35, 0.25))),
        g.box('scorch', (3.9, 0.26, 0.06), T((-0.05, 1.12, 0.82), (0.08, 0.04, 0.02))),
        g.box('char', (1.5, 0.26, 0.06), T((1.25, -1.12, 0.78), (-0.18, 0.12, -0.05))),
    ))
    dent_verts(vs_hull, amp=0.05, scale=1.5)

    def _tracks():
        for side in (-1, 1):
            ty = side * 1.12
            for i in range(4):
                wx = -1.65 + i * 1.1
                tilt_x = rng.uniform(-0.18, 0.18)
                M = T((wx, ty, 0.36), (math.pi * 0.5 + tilt_x, 0.0, rng.uniform(-0.1, 0.1)))
                g.cyl('rust', 0.31, 0.28, M, segs=12)
                g.cyl('char', 0.14, 0.32, M, segs=10)
            g.cyl('rust', 0.32, 0.28, T((2.22, ty, 0.56), (math.pi * 0.5, 0, 0)), segs=12)
            g.cyl('rust', 0.33, 0.28, T((-2.25, ty, 0.55), (math.pi * 0.5, 0, 0)), segs=12)
            g.box('char', (4.1, 0.36, 0.08), T((-0.05, ty, 0.05)))
            if side > 0:
                g.box('rust', (4.1, 0.36, 0.08), T((-0.05, ty, 0.74), (0.05, -0.04, 0.0)))
            else:
                g.box('rust', (2.2, 0.36, 0.08), T((-1.05, ty, 0.70), (-0.1, 0.08, 0.04)))
                g.box('char', (1.2, 0.38, 0.07), T((1.55, ty - 0.16, 0.12), (0.2, 0.28, -0.25)))

    vs_trk = tk.new_verts(g.bm, _tracks)
    dent_verts(vs_trk, amp=0.025, scale=2.0)
    return finalize_group(g)


# ---------------------------------------------------------------------------
# 2. Wreck_Medium: standard MBT hull + skewed turret + broken barrel
# ---------------------------------------------------------------------------
def build_medium():
    g = Group('Wreck_Medium')
    vs_hull = tk.new_verts(g.bm, lambda: (
        g.prism_xz('scorch', [
            (-2.95, 0.36), (-2.65, 1.24), (1.75, 1.28),
            (3.05, 0.76), (2.75, 0.36),
        ], -1.16, 1.16),
        g.box('char', (5.4, 2.2, 0.24), T((-0.05, 0.0, 0.32))),
        add_ring_crater(g, 0.25, 0.0, 1.30, 1.02, 0.82, pet_count=9, plate_w=0.46),
        g.box('rust', (1.45, 1.68, 0.12), T((-1.85, 0.0, 1.26))),
        g.box('char', (0.72, 0.78, 0.06), T((-1.65, 0.42, 1.38), (0.32, -0.28, 0.2))),
        g.box('scorch', (0.68, 0.72, 0.06), T((-2.15, -0.38, 1.35), (-0.25, 0.42, -0.15))),
        g.cyl('rust', 0.2, 0.65, T((-2.88, 0.55, 0.95), (math.pi * 0.5, 0.18, 0.12)), segs=12),
        g.box('scorch', (4.6, 0.34, 0.08), T((-0.05, 1.34, 0.96), (0.06, 0.03, 0.02))),
        g.box('char', (1.6, 0.34, 0.08), T((1.55, -1.32, 0.94), (-0.12, 0.08, -0.04))),
        g.box('rust', (1.8, 0.32, 0.07), T((-1.55, -1.36, 0.88), (-0.24, -0.1, 0.08))),
    ))
    dent_verts(vs_hull, amp=0.055, scale=1.35)

    def _tracks():
        for side in (-1, 1):
            ty = side * 1.34
            for i in range(5):
                wx = -2.0 + i * 1.0
                M = T((wx, ty, 0.42), (math.pi * 0.5 + rng.uniform(-0.12, 0.12), 0, rng.uniform(-0.08, 0.08)))
                g.cyl('rust', 0.36, 0.34, M, segs=14)
                g.cyl('char', 0.16, 0.38, M, segs=10)
            g.cyl('rust', 0.38, 0.34, T((2.65, ty, 0.68), (math.pi * 0.5, 0, 0)), segs=14)
            g.cyl('rust', 0.40, 0.34, T((-2.68, ty, 0.66), (math.pi * 0.5, 0, 0)), segs=14)
            g.box('char', (4.85, 0.44, 0.1), T((-0.05, ty, 0.06)))
            if side > 0:
                g.box('rust', (4.9, 0.44, 0.09), T((-0.05, ty, 0.88), (0.04, -0.03, 0.0)))
                g.beam('rust', (2.65, ty, 0.88), (2.75, ty, 0.1), 0.44, 0.09)
                g.beam('rust', (-2.68, ty, 0.86), (-2.55, ty, 0.08), 0.44, 0.09)
            else:
                g.box('rust', (2.8, 0.44, 0.09), T((-1.15, ty, 0.85), (-0.08, 0.05, 0.03)))
                g.box('char', (1.5, 0.46, 0.08), T((1.85, ty - 0.18, 0.14), (0.18, 0.25, -0.22)))
                g.beam('rust', (-2.68, ty, 0.84), (-2.55, ty, 0.08), 0.44, 0.09)

    dent_verts(tk.new_verts(g.bm, _tracks), amp=0.025, scale=2.0)

    vs_turret = tk.new_verts(g.bm, lambda: (
        g.prism_xz('scorch', [
            (-1.35, 0.0), (-1.2, 0.66), (0.75, 0.68),
            (1.38, 0.34), (1.28, 0.0),
        ], -0.95, 0.95),
        g.box('char', (0.65, 1.35, 0.42), T((-1.42, 0.0, 0.36))),
        g.cyl('char', 0.32, 0.18, T((-0.25, 0.42, 0.72)), segs=12),
        g.cyl('rust', 0.30, 0.05, T((-0.42, 0.62, 0.88), (0.65, -0.4, 0.2)), segs=12),
        g.box('char', (0.45, 0.62, 0.38), T((1.25, 0.0, 0.34))),
        g.rod('rust', (1.35, 0.0, 0.34), (2.75, 0.06, 0.02), 0.11, segs=12),
        g.rod('char', (2.72, 0.06, 0.02), (3.45, 0.14, -0.28), 0.095, segs=12),
    ))
    dent_verts(vs_turret, amp=0.045, scale=1.5)
    bmesh.ops.transform(
        g.bm,
        matrix=(
            T((-0.38, 0.56, 1.44))
            @ Matrix.Rotation(math.radians(42), 4, 'Z')
            @ Matrix.Rotation(math.radians(16), 4, 'Y')
            @ Matrix.Rotation(math.radians(-22), 4, 'X')
        ),
        verts=vs_turret,
    )
    return finalize_group(g)


# ---------------------------------------------------------------------------
# 3. Wreck_Heavy: wide armored hull + broken skirts + heavy skewed twin turret
# ---------------------------------------------------------------------------
def build_heavy():
    g = Group('Wreck_Heavy')
    vs_hull = tk.new_verts(g.bm, lambda: (
        g.prism_xz('scorch', [
            (-3.35, 0.38), (-3.05, 1.44), (1.95, 1.48),
            (3.40, 0.92), (3.08, 0.38),
        ], -1.42, 1.42),
        g.box('char', (6.1, 2.7, 0.26), T((-0.05, 0.0, 0.34))),
        add_ring_crater(g, 0.2, 0.0, 1.48, 1.24, 1.0, pet_count=11, plate_w=0.52),
        # Shattered heavy spaced-armor side skirts / sponsons
        g.box('scorch', (2.4, 0.22, 0.66), T((-1.55, 1.88, 0.82), (0.14, 0.04, 0.03))),
        g.box('char', (2.1, 0.22, 0.62), T((1.25, 1.92, 0.78), (0.28, -0.08, -0.06))),
        g.box('scorch', (2.2, 0.22, 0.64), T((-1.65, -1.90, 0.80), (-0.22, -0.06, 0.05))),
        g.box('rust', (1.7, 0.22, 0.55), T((1.35, -1.94, 0.72), (-0.36, 0.12, -0.08))),
        # Heavy rear engine deck + twin exhaust stacks
        g.box('rust', (1.75, 2.15, 0.14), T((-2.15, 0.0, 1.42))),
        g.cyl('char', 0.24, 0.72, T((-3.25, 0.75, 1.1), (math.pi * 0.5, 0.2, 0.15)), segs=12),
        g.cyl('rust', 0.24, 0.72, T((-3.25, -0.75, 1.05), (math.pi * 0.5, -0.15, -0.2)), segs=12),
    ))
    dent_verts(vs_hull, amp=0.065, scale=1.25)

    def _tracks():
        for side in (-1, 1):
            ty = side * 1.62
            for i in range(6):
                wx = -2.45 + i * 0.98
                M = T((wx, ty, 0.44), (math.pi * 0.5 + rng.uniform(-0.1, 0.1), 0, rng.uniform(-0.06, 0.06)))
                g.cyl('rust', 0.39, 0.42, M, segs=14)
                g.cyl('char', 0.18, 0.46, M, segs=10)
            g.cyl('rust', 0.42, 0.42, T((3.02, ty, 0.72), (math.pi * 0.5, 0, 0)), segs=14)
            g.cyl('rust', 0.44, 0.42, T((-3.05, ty, 0.70), (math.pi * 0.5, 0, 0)), segs=14)
            g.box('char', (5.65, 0.54, 0.12), T((-0.05, ty, 0.07)))
            g.box('rust', (5.55, 0.54, 0.11), T((-0.05, ty, 0.96), (side * 0.06, -0.04, 0.0)))
            g.beam('rust', (3.02, ty, 0.96), (3.12, ty, 0.12), 0.54, 0.11)
            g.beam('rust', (-3.05, ty, 0.94), (-2.92, ty, 0.10), 0.54, 0.11)

    dent_verts(tk.new_verts(g.bm, _tracks), amp=0.03, scale=1.8)

    vs_turret = tk.new_verts(g.bm, lambda: (
        g.prism_xz('scorch', [
            (-1.65, 0.0), (-1.45, 0.78), (0.90, 0.80),
            (1.62, 0.42), (1.52, 0.0),
        ], -1.22, 1.22),
        g.box('char', (0.78, 1.72, 0.52), T((-1.78, 0.0, 0.42))),
        g.cyl('char', 0.36, 0.22, T((-0.35, 0.55, 0.86)), segs=12),
        g.box('char', (0.52, 0.92, 0.46), T((1.48, 0.0, 0.40))),
        # Twin heavy siege barrels (one snapped short, one bent drooping)
        g.rod('rust', (1.58, 0.24, 0.40), (3.25, 0.30, 0.06), 0.125, segs=12),
        g.rod('char', (3.22, 0.30, 0.06), (3.85, 0.38, -0.26), 0.11, segs=12),
        g.rod('rust', (1.58, -0.24, 0.40), (2.48, -0.28, 0.28), 0.125, segs=12),
    ))
    dent_verts(vs_turret, amp=0.055, scale=1.35)
    bmesh.ops.transform(
        g.bm,
        matrix=(
            T((-0.28, -0.46, 1.62))
            @ Matrix.Rotation(math.radians(-34), 4, 'Z')
            @ Matrix.Rotation(math.radians(14), 4, 'Y')
            @ Matrix.Rotation(math.radians(18), 4, 'X')
        ),
        verts=vs_turret,
    )
    return finalize_group(g)


# ---------------------------------------------------------------------------
# 4. Wreck_Hover: slumped hover skirt (NO tracks), ripped rear turbines, low turret
# ---------------------------------------------------------------------------
def build_hover():
    g = Group('Wreck_Hover')
    vs_hull = tk.new_verts(g.bm, lambda: (
        # Deflated, torn rubber hover skirt resting on the ground (no tracks/wheels)
        g.prism_xz('rubber', [
            (-3.05, 0.03), (-2.85, 0.48), (2.75, 0.48),
            (3.05, 0.03),
        ], -1.72, 1.72),
        # Cutouts / torn skirt flaps on the front-right
        g.box('char', (1.6, 0.42, 0.18), T((1.55, -1.62, 0.22), (-0.28, 0.18, -0.22))),
        g.box('rubber', (1.8, 0.42, 0.18), T((-1.45, 1.65, 0.20), (0.24, -0.15, 0.18))),
        # Angular faceted hovercraft hull deck
        g.prism_xz('scorch', [
            (-2.85, 0.46), (-2.55, 1.14), (1.85, 1.18),
            (2.92, 0.68), (2.68, 0.46),
        ], -1.42, 1.42),
        add_ring_crater(g, 0.35, 0.0, 1.18, 0.94, 0.76, pet_count=8, plate_w=0.42),
        # Ripped-out rear lift fan cowls & exposed turbine blades
        g.cyl('char', 0.56, 0.28, T((-1.95, 0.72, 1.16), (0.18, -0.22, 0.1)), segs=16),
        g.cyl('ember', 0.44, 0.22, T((-1.95, 0.72, 1.14), (0.18, -0.22, 0.1)), segs=14),
        g.cyl('char', 0.56, 0.28, T((-1.95, -0.72, 1.12), (-0.24, 0.15, -0.2)), segs=16),
        g.cyl('rust', 0.44, 0.22, T((-1.95, -0.72, 1.10), (-0.24, 0.15, -0.2)), segs=14),
        # Torn rear thruster nacelles
        g.cyl('rust', 0.28, 0.78, T((-2.85, 0.86, 0.88), (0.25, math.pi * 0.45, 0.3)), segs=12),
        g.cyl('char', 0.28, 0.78, T((-2.85, -0.86, 0.84), (-0.18, math.pi * 0.52, -0.25)), segs=12),
    ))
    dent_verts(vs_hull, amp=0.055, scale=1.4)

    vs_turret = tk.new_verts(g.bm, lambda: (
        g.prism_xz('scorch', [
            (-1.25, 0.0), (-1.05, 0.52), (0.70, 0.54),
            (1.32, 0.26), (1.22, 0.0),
        ], -0.88, 0.88),
        g.box('char', (0.55, 1.18, 0.34), T((-1.32, 0.0, 0.28))),
        g.box('rust', (0.42, 0.52, 0.32), T((1.20, 0.0, 0.26))),
        g.rod('rust', (1.28, 0.0, 0.26), (2.55, -0.08, 0.04), 0.095, segs=12),
        g.rod('char', (2.52, -0.08, 0.04), (3.18, -0.18, -0.22), 0.08, segs=12),
    ))
    dent_verts(vs_turret, amp=0.04, scale=1.5)
    bmesh.ops.transform(
        g.bm,
        matrix=(
            T((-0.12, 0.42, 1.30))
            @ Matrix.Rotation(math.radians(52), 4, 'Z')
            @ Matrix.Rotation(math.radians(-14), 4, 'Y')
            @ Matrix.Rotation(math.radians(-19), 4, 'X')
        ),
        verts=vs_turret,
    )
    return finalize_group(g)


objs = [build_light(), build_medium(), build_heavy(), build_hover()]

# Arrange in a 2x2 showcase for preview renders, then reset all to (0, 0, 0) for export
SHOWCASE_POS = [(-4.2, 3.8, 0.0), (4.2, 3.8, 0.0), (-4.2, -3.8, 0.0), (4.2, -3.8, 0.0)]
for ob, pos in zip(objs, SHOWCASE_POS):
    ob.location = pos

cams = tk.setup_stage(
    scene,
    {
        'all_front34': ((13.5, -13.5, 9.5), (0.0, 0.0, 0.6), 34),
        'all_iso': ((16.5, 16.5, 17.5), (0.0, 0.0, 0.4), 38),
    },
    ground_col=((0.14, 0.13, 0.115), (0.20, 0.185, 0.165)),
)

print('STATS', {o.name: len(o.data.polygons) for o in objs})
for key in os.environ.get('TANK_RENDER', ','.join(cams)).split(','):
    if key:
        scene.camera = cams[key]
        scene.render.filepath = os.path.join(OUT, f'render_{key}.png')
        bpy.ops.render.render(write_still=True)

for ob in objs:
    ob.location = (0.0, 0.0, 0.0)

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'tank_wreck.blend'))
print('DONE')
