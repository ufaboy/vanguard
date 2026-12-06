"""BATTLE TANK - JAMMER "Veil" ECM warfare tank, Blender build script.

Loadout (public/src/game/vehicles/tanks.js): CANNON_Mk2 · CH2 · F2 · E3 · A2 + [JAMMER]
  CANNON_Mk2  120mm smoothbore with laser rangefinder on the mantlet
  CH2         wide chevron tracks + external hydro-pneumatic shocks (5 road wheels)
  F2          tubular front bull-bar + side grab rails
  E3          V12 twin intercoolers, 4 vertical exhaust stacks, auxiliary fuel drums on the rear fenders
  A2          bolted appliqué plates (glacis, turret cheeks) + bolted side skirts
  JAMMER      spinning ECM dish on a turret mast (separate `Turret_Dish` part, pivot at its centre),
              whip-antenna array, phased-array emitter panels, rear generator with cable bundles
Agreed with the user: Standard size, purple (#A855F7) emitter glow, dark violet-grey camouflage.

Axes: +X = front, +Y = left, +Z = up, 1 unit = 1 m.
Run: blender --background --factory-startup --python build_jammer.py -- <out_dir>
"""
import math, os, sys
from mathutils import Vector

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
import tankkit as tk
from tankkit import T, Group

OUT = tk.out_dir()
scene = tk.reset_scene('Tank_Jammer')

CAMO = ((0.02, 0.018, 0.03), (0.055, 0.055, 0.06), (0.09, 0.095, 0.105))  # dark violet / graphite / slate
tk.MATS.update({
    'paint': tk.make_mat('JAM_Paint_VioletGrey', (0.85, 0.85, 0.85), (1.12, 1.1, 1.14), metal=0.25,
                         rough=(0.45, 0.72), wear=0.75, camo=(CAMO, (0.38, 0.62), 0.75),
                         worn=(0.3, 0.3, 0.32)),
    'steel': tk.make_mat('JAM_Steel', (0.1, 0.1, 0.11), (0.15, 0.15, 0.16), metal=0.65,
                         rough=(0.35, 0.55), wear=0.7, dust=0.35, worn=(0.5, 0.5, 0.52)),
    'gun': tk.make_mat('JAM_Gun_Graphite', (0.035, 0.035, 0.04), (0.05, 0.05, 0.056), metal=0.45,
                       rough=(0.35, 0.55), wear=0.55, dust=0.2, worn=(0.35, 0.35, 0.38)),
    'panel': tk.make_mat('JAM_Emitter_Panel', (0.02, 0.02, 0.028), (0.03, 0.03, 0.04), metal=0.3,
                         rough=(0.25, 0.4), wear=0.4, dust=0.2, bump=0.15, nscale=8.0, worn=(0.3, 0.3, 0.34)),
    'dark': tk.make_mat('JAM_Track_Steel', (0.035, 0.035, 0.036), (0.06, 0.058, 0.055), metal=0.75,
                        rough=(0.45, 0.7), wear=1.0, dust=0.45, worn=(0.42, 0.41, 0.39), nscale=6.0),
    'rubber': tk.make_mat('JAM_Rubber', (0.018, 0.018, 0.018), (0.03, 0.03, 0.03), metal=0.0,
                          rough=(0.8, 0.92), wear=0.0, dust=0.8, grime=0.2, bump=0.1),
    'hydro': tk.make_mat('JAM_HydroShock', (0.075, 0.1, 0.125), (0.1, 0.125, 0.15), metal=0.55,
                         rough=(0.3, 0.5), wear=0.7, dust=0.5),
    'exhaust': tk.make_mat('JAM_Exhaust_Burnt', (0.06, 0.045, 0.035), (0.11, 0.075, 0.05), metal=0.5,
                           rough=(0.6, 0.85), wear=0.4, dust=0.2, worn=(0.2, 0.12, 0.07)),
    'drum': tk.make_mat('JAM_FuelDrum', (0.05, 0.045, 0.06), (0.07, 0.065, 0.08), metal=0.35,
                        rough=(0.5, 0.75), wear=1.0, dust=0.5, worn=(0.14, 0.08, 0.05)),
    'accent': tk.make_mat('JAM_Accent_Purple', (0.2, 0.06, 0.38), (0.26, 0.08, 0.46), metal=0.1,
                          rough=(0.4, 0.55), wear=0.8, dust=0.2, worn=(0.3, 0.3, 0.3)),
    'glow': tk.simple_mat('JAM_Glow_Purple', (0.66, 0.33, 0.97), 0.25),
    'glass': tk.simple_mat('JAM_Optic_Glass', (0.01, 0.02, 0.03), 0.04, 0.3),
    'lamp': tk.simple_mat('JAM_Lamp_Glass', (0.55, 0.53, 0.45), 0.08),
    'taillight': tk.simple_mat('JAM_TailLight', (0.25, 0.03, 0.02), 0.15),
})

DECK = 1.55
TZ0, TZ1 = 1.64, 2.26
GZ = 1.94
ROOT = tk.empty('Tank_Jammer_Veil', (0, 0, 0))
HULL_P = tk.empty('Hull_Pivot', (0, 0, 0), ROOT)
TURRET_P = tk.empty('Turret_Pivot', (0, 0, DECK), HULL_P)
GUN_P = tk.empty('Gun_Pivot', (1.72, 0, GZ), TURRET_P)

hull = Group('Hull')
turret = Group('Turret')
gun = Group('Gun_C2')
running = {s: Group(f'RunningGear_{"L" if s > 0 else "R"}') for s in (1, -1)}
tracks = {s: Group(f'Track_{"L" if s > 0 else "R"}') for s in (1, -1)}
X_AX = (0, math.pi / 2, 0)
Y_AX = (math.pi / 2, 0, 0)


def bolted_plate(g, size, M, bolts=(3, 2)):
    g.box('paint', size, M)
    for i in range(bolts[0]):
        for j in range(bolts[1]):
            g.cyl('dark', 0.02, 0.022, M @ T((-size[0] / 2 + size[0] * (i + 0.5) / bolts[0],
                                              -size[1] / 2 + size[1] * (j + 0.5) / bolts[1], size[2] / 2 + 0.01)), 8)


# ---------------------------------------------------------------------------
# Standard-sized hull with A2 appliqué (lower hull inside the upper volume)
# ---------------------------------------------------------------------------
hull.prism_xz('paint', [(-3.42, 0.5), (2.7, 0.5), (3.55, 1.05), (3.22, 1.19), (-3.36, 1.19)], -1.12, 1.12)
hull.prism_xz('paint', [(-3.38, 1.16), (3.25, 1.16), (2.35, DECK), (-3.3, DECK)], -1.85, 1.85)
for s in (1, -1):
    hull.box('paint', (0.55, 0.78, 0.035), T((3.42, s * 1.45, 1.1), (0, 0.32, 0)))
    hull.box('rubber', (0.04, 0.76, 0.32), T((-3.4, s * 1.45, 1.0)))
hull.rod('paint', (2.35, -1.85, DECK + 0.005), (2.35, 1.85, DECK + 0.005), 0.022)
g0, g1 = Vector((3.25, 0, 1.16)), Vector((2.35, 0, DECK))
gdir = (g1 - g0).normalized()
gnrm = Vector((-gdir.z, 0, gdir.x))
gnrm = gnrm if gnrm.x > 0 else -gnrm
for y in (-0.95, 0.0, 0.95):
    bolted_plate(hull, (0.78, 0.86, 0.06), tk.frame(g0.lerp(g1, 0.5) + gnrm * 0.04 + Vector((0, y, 0)), gdir, gnrm), (3, 3))
hull.cyl('paint', 0.3, 0.06, T((1.95, 0.0, DECK + 0.025)), 28)
for dy in (-0.22, 0.0, 0.22):
    hull.box('paint', (0.12, 0.16, 0.1), T((2.3, dy, DECK + 0.03), (0, -0.35, 0)))
    hull.box('glass', (0.02, 0.13, 0.06), T((2.36, dy, DECK + 0.05), (0, -0.35, 0)))
for s in (1, -1):
    hp = Vector((2.72, s * 1.45, 1.42))
    hull.box('paint', (0.12, 0.1, 0.12), T(hp - Vector((0.05, 0, 0.08))))
    hull.cyl('paint', 0.085, 0.16, T(hp, X_AX), 20)
    hull.cyl('lamp', 0.07, 0.02, T(hp + Vector((0.08, 0, 0)), X_AX), 20)
    hull.box('paint', (0.08, 0.2, 0.12), T((-3.46, s * 1.55, 1.38)))
    hull.box('taillight', (0.02, 0.15, 0.07), T((-3.505, s * 1.55, 1.38)))
    # A2 bolted side skirts
    for i in range(6):
        x = -2.95 + i * 1.0
        hull.box('paint', (0.97, 0.04, 0.42), T((x + 0.5, s * 1.9, 0.98)))
        for bx in (x + 0.2, x + 0.8):
            hull.cyl('dark', 0.02, 0.03, T((bx, s * 1.925, 1.1), Y_AX), 8)
    hull.box('accent', (6.0, 0.02, 0.04), T((0.05, s * 1.93, 1.22)))

# F2 tubular bull-bar + grab rails
for z in (0.68, 0.98):
    hull.tube('steel', [(3.25, -1.3, z), (3.68, -1.22, z), (3.82, -0.65, z), (3.82, 0.65, z), (3.68, 1.22, z), (3.25, 1.3, z)], 0.05)
for y in (-1.05, -0.45, 0.45, 1.05):
    x = 3.78 if abs(y) < 0.8 else 3.74
    hull.rod('steel', (x, y, 0.6), (x - 0.03, y, 1.12), 0.042)
    hull.rod('steel', (x - 0.03, y, 0.83), (3.08, y, 0.83), 0.038)
for s in (1, -1):
    hull.tube('steel', [(-1.3, s * 1.86, 1.36), (-1.2, s * 1.92, 1.45), (1.2, s * 1.92, 1.45), (1.3, s * 1.86, 1.36)], 0.022, bezier=False)

# ---------------------------------------------------------------------------
# E3 deck: twin intercoolers, 4 stacks, fender fuel drums
# ---------------------------------------------------------------------------
for s in (1, -1):
    cy = s * 0.45
    for i in range(9):
        hull.box('dark', (0.06, 0.6, 0.015), T((-2.9 + i * 0.15, cy, DECK + 0.03), (0, 0.5, 0)))
    for y in (cy - 0.32, cy + 0.32):
        hull.box('paint', (1.4, 0.04, 0.05), T((-2.3, y, DECK + 0.03)))
    for y in (s * 1.25, s * 1.55):
        hull.cyl('exhaust', 0.055, 0.75, T((-3.1, y, DECK + 0.4)), 16)
        hull.cyl('paint', 0.07, 0.3, T((-3.1, y, DECK + 0.34)), 16)
        hull.box('exhaust', (0.12, 0.11, 0.012), T((-3.14, y, DECK + 0.78), (0, -0.55, 0)))
    hull.cyl('drum', 0.22, 0.62, T((-2.35, s * 1.62, DECK + 0.22), X_AX), 24)
    hull.cyl('steel', 0.23, 0.03, T((-2.2, s * 1.62, DECK + 0.22), X_AX), 24)

# ---------------------------------------------------------------------------
# JAMMER generator on a rear rack + cable bundles to the turret ring
# ---------------------------------------------------------------------------
hull.box('steel', (0.65, 1.9, 0.08), T((-3.75, 0, 1.0)))
for y in (-0.85, 0.85):
    hull.beam('dark', (-3.42, y, 1.0), (-4.05, y, 1.0), 0.06, 0.06)
    hull.beam('dark', (-3.42, y, 1.4), (-4.05, y, 1.0), 0.04, 0.04)
hull.box('paint', (0.6, 1.6, 0.55), T((-3.75, 0, 1.32)))
for k in range(5):
    hull.box('dark', (0.02, 1.4, 0.04), T((-4.06, 0, 1.15 + k * 0.08)))
hull.box('glow', (0.02, 0.5, 0.05), T((-4.065, 0.45, 1.53)))
for y in (-0.5, -0.38, 0.38, 0.5):
    hull.tube('rubber', [(-3.45, y, 1.45), (-3.2, y * 1.05, DECK + 0.06), (-2.0, y * 0.6, DECK + 0.04), (-1.25, y * 0.4, DECK + 0.03)], 0.028)
hull.cyl('steel', 0.22, 0.06, T((-1.2, 0, DECK + 0.03)), 22)

# ---------------------------------------------------------------------------
# CH2 chevron running gear with blue hydro-shocks
# ---------------------------------------------------------------------------
WHEEL_X = [-2.3, -1.15, 0.0, 1.15, 2.3]
WZ, WR = 0.46, 0.4
TRACK_Y = 1.45
IDLER = (2.98, 0.74, 0.29)
SPROCKET = (-3.02, 0.74, 0.31)
for s in (1, -1):
    g = running[s]
    ty = s * TRACK_Y
    for x in WHEEL_X:
        for dy in (-0.2, 0.2):
            g.cyl('rubber', WR, 0.13, T((x, ty + dy, WZ), Y_AX), 32)
            g.cyl('paint', WR - 0.07, 0.15, T((x, ty + dy, WZ), Y_AX), 32)
            g.cyl('dark', 0.13, 0.17, T((x, ty + dy, WZ), Y_AX), 18)
        g.beam('dark', (x, s * 1.13, WZ), (x + 0.38, s * 1.13, WZ + 0.22), 0.12, 0.1)
    for x in (WHEEL_X[0], WHEEL_X[1], WHEEL_X[-2], WHEEL_X[-1]):
        top, bot = (x + 0.3, s * 1.83, 1.13), (x + 0.06, s * 1.83, WZ + 0.05)
        mid = Vector(top).lerp(Vector(bot), 0.45)
        g.rod('hydro', top, tuple(mid), 0.055, 16)
        g.rod('steel', tuple(mid), bot, 0.032, 12)
        g.rod('dark', bot, (x, s * 1.7, WZ), 0.04, 10)
    for x in (-1.15, 1.15):
        g.cyl('rubber', 0.075, 0.55, T((x, ty, 0.94), Y_AX), 18)
    ix, iz, ir = IDLER
    for dy in (-0.2, 0.2):
        g.cyl('paint', ir, 0.11, T((ix, ty + dy, iz), Y_AX), 28)
    sx, sz, sr = SPROCKET
    for dy in (-0.21, 0.21):
        g.cyl('dark', sr - 0.03, 0.08, T((sx, ty + dy, sz), Y_AX), 28)
        for k in range(12):
            a = k * math.tau / 12
            g.box('dark', (0.07, 0.08, 0.1), T((sx + sr * math.cos(a), ty + dy, sz + sr * math.sin(a)), (0, -a, 0)))
    g.cyl('paint', 0.14, 0.5, T((sx, ty, sz), Y_AX), 20)


def track_path():
    pts = []
    rr = WR + 0.03
    tk.arc(pts, WHEEL_X[0], WZ, rr, 200, 270, 4)
    tk.arc(pts, WHEEL_X[-1], WZ, rr, 270, 330, 4)
    tk.arc(pts, IDLER[0], IDLER[1], IDLER[2] + 0.03, -40, 90, 10)
    tk.arc(pts, SPROCKET[0], SPROCKET[1], SPROCKET[2] + 0.03, 90, 230, 10)
    return pts


def chevron_link(g, M):
    g.box('dark', (0.17, 0.78, 0.05), M)
    for sy, ang in ((0.17, 0.55), (-0.17, -0.55)):
        g.box('dark', (0.05, 0.36, 0.04), M @ T((0, sy, 0.04), (0, 0, ang)))
    g.box('dark', (0.08, 0.06, 0.12), M @ T((0, 0, -0.08)))


for s in (1, -1):
    tk.lay_track(tracks[s], track_path(), 0.19, s * TRACK_Y, chevron_link)

# ---------------------------------------------------------------------------
# Turret: A2 cheek plates, phased-array emitter panels, antenna array, dish mast
# ---------------------------------------------------------------------------
turret.cyl('paint', 1.15, 0.17, T((0, 0, DECK + 0.005)), 48)
TB = [(1.75, 0.45), (1.15, 1.32), (-1.25, 1.38), (-1.95, 1.0), (-1.95, -1.0), (-1.25, -1.38), (1.15, -1.32), (1.75, -0.45)]
TT = [(-0.1 + (x + 0.1) * 0.9, y * 0.88) for x, y in TB]
turret.loft_xy('paint', TB, TZ0, TT, TZ1)
turret.tube('accent', [(x, y, TZ0 + 0.06) for x, y in TB], 0.016, closed=True, bezier=False)
for s in (1, -1):
    a, b = Vector((TB[0][0], s * TB[0][1], 0)), Vector((TB[1][0], s * TB[1][1], 0))
    d = (b - a).normalized()
    n = Vector((d.y, -d.x, 0)) * s
    n = n if n.x > 0 else -n
    for t in (0.3, 0.72):
        p = a.lerp(b, t) + n * 0.06
        bolted_plate(turret, (0.45, 0.48, 0.06), tk.frame((p.x, p.y, 1.95), d, n + Vector((0, 0, 0.1))), (2, 2))
    # Phased-array emitter panel on each flank with glowing strips
    pc = Vector((-0.45, s * 1.42, 1.95))
    turret.box('panel', (1.3, 0.06, 0.5), T(pc, (s * 0.12, 0, 0)))
    for k in range(4):
        turret.box('glow', (1.15, 0.015, 0.025), T(pc + Vector((0, s * 0.035, -0.18 + k * 0.12)), (s * 0.12, 0, 0)))
    for x in (-0.95, 0.05):
        turret.box('steel', (0.08, 0.12, 0.5), T((x, s * 1.36, 1.95)))
# Whip-antenna array along the roof edges
for (ax, ay, h) in ((-1.55, 0.85, 2.0), (-1.55, -0.85, 1.8), (-0.9, 1.05, 1.4), (-0.9, -1.05, 1.4), (0.2, 1.1, 1.1), (0.2, -1.1, 1.1)):
    turret.cyl('dark', 0.04, 0.08, T((ax, ay, TZ1 + 0.04)), 12)
    turret.cyl('dark', 0.008, h, T((ax, ay, TZ1 + 0.08 + h / 2)), 8, r2=0.004)
    turret.cyl('glow', 0.016, 0.03, T((ax, ay, TZ1 + 0.08 + h)), 8)
# Dish mast (the spinning dish itself is a separate part)
MAST = Vector((-1.05, 0.0, TZ1))
DISH_Z = TZ1 + 1.05
turret.cyl('steel', 0.18, 0.12, T(MAST + Vector((0, 0, 0.06))), 20)
turret.cyl('dark', 0.07, 0.95, T(MAST + Vector((0, 0, 0.55))), 16)
turret.cyl('steel', 0.12, 0.08, T((MAST.x, 0, DISH_Z - 0.08)), 18)
# Cupola, sight, bustle
turret.cyl('paint', 0.36, 0.17, T((0.2, 0.62, TZ1 + 0.085)), 28)
for k in range(6):
    a = k * math.tau / 6
    turret.box('glass', (0.02, 0.11, 0.05), T((0.2 + 0.37 * math.cos(a), 0.62 + 0.37 * math.sin(a), TZ1 + 0.1), (0, 0, a)))
turret.box('paint', (0.36, 0.28, 0.24), T((0.85, -0.72, TZ1 + 0.12)))
turret.box('glass', (0.02, 0.2, 0.12), T((1.04, -0.72, TZ1 + 0.12)))
turret.box('paint', (0.5, 1.7, 0.4), T((-2.18, 0, TZ0 + 0.27)))
turret.box('glow', (0.02, 0.9, 0.05), T((-2.435, 0, TZ0 + 0.35)))

dish = Group('Turret_Dish')
dc = Vector((MAST.x, 0.0, DISH_Z))
dish.cyl('steel', 0.1, 0.14, T(dc), 16)
dish.cyl('panel', 0.78, 0.2, T(dc + Vector((0.12, 0, 0.12)), (0, math.radians(70), 0)), 36, r2=0.12, caps=False)
dish.cyl('steel', 0.8, 0.03, T(dc + Vector((0.19, 0, 0.15)), (0, math.radians(70), 0)), 36)
dish.rod('dark', tuple(dc + Vector((0.15, 0.0, 0.1))), tuple(dc + Vector((0.75, 0.0, 0.32))), 0.025, 8)
dish.cyl('glow', 0.07, 0.1, T(dc + Vector((0.78, 0, 0.33)), (0, math.radians(70), 0)), 14)
dish.box('steel', (0.3, 0.2, 0.2), T(dc + Vector((-0.35, 0, -0.02))))

# ---------------------------------------------------------------------------
# CANNON_Mk2 120mm smoothbore + laser rangefinder (pitch group)
# ---------------------------------------------------------------------------
gun.box('paint', (0.36, 1.0, 0.55), T((1.9, 0, GZ)))
gun.cyl('gun', 0.17, 0.5, T((2.4, 0, GZ), X_AX), 28)
gun.cyl('gun', 0.085, 4.4, T((4.9, 0, GZ), X_AX), 28)
for x0, x1 in ((2.85, 3.95), (4.6, 5.6), (5.6, 6.6)):
    gun.cyl('gun', 0.1, x1 - x0, T(((x0 + x1) / 2, 0, GZ), X_AX), 28)
    gun.cyl('dark', 0.106, 0.04, T((x0 + 0.02, 0, GZ), X_AX), 28)
gun.cyl('accent', 0.104, 0.14, T((3.5, 0, GZ), X_AX), 28)
gun.cyl('gun', 0.15, 0.45, T((4.27, 0, GZ), X_AX), 28)
gun.cyl('gun', 0.095, 0.16, T((7.12, 0, GZ), X_AX), 28)
gun.cyl('rubber', 0.062, 0.02, T((7.2, 0, GZ), X_AX), 18)
gun.box('paint', (0.46, 0.34, 0.22), T((1.95, -0.05, GZ + 0.39)))
for dy in (-0.14, 0.04):
    gun.cyl('glass', 0.05, 0.02, T((2.19, dy, GZ + 0.39), X_AX), 16)

# ---------------------------------------------------------------------------
# Build + stage
# ---------------------------------------------------------------------------
objs = [hull.build(HULL_P), turret.build(TURRET_P), gun.build(GUN_P),
        dish.build(TURRET_P, bevel=0.006, origin=dc)]
for s in (1, -1):
    objs.append(running[s].build(HULL_P))
    objs.append(tracks[s].build(HULL_P, bevel=0.008))

cams = tk.setup_stage(scene, {
    'front34': ((12.0, -9.8, 5.6), (0.6, 0, 1.6), 45),
    'rear34': ((-11.5, 9.4, 6.2), (-0.6, 0, 1.6), 45),
    'iso': ((13.5, -13.5, 15.5), (0.4, 0, 1.0), 55),
})
tk.save_and_render(scene, cams, OUT, 'tank_jammer.blend', objs)
