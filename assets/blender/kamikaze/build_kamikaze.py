"""BATTLE TANK - KAMIKAZE "Storm" demolition breacher, Blender build script.

Loadout (public/src/game/vehicles/tanks.js): NONE Gun · CH_SCOUT · F_RAM · E_NITRO · A0 + [WARHEAD]
  NONE      no turret and no gun: everything is on the hull
  CH_SCOUT  4 large lightened road wheels, outboard coil springs, rubber-padded tracks
  F_RAM     forward breacher frame: ram horns and brackets carrying the warhead collar
  E_NITRO   nitrous bottles on the rear deck, glowing orange flame exhaust pipes
  A0        unarmoured thin riveted skin
  WARHEAD   huge nose shaped-charge cone with a stand-off probe spike and detonator cables
Agreed with the user: Scout-sized, hazard stripes and a warning beacon; hazard orange + black
with orange (#FB923C) glow.

Axes: +X = front, +Y = left, +Z = up, 1 unit = 1 m.
Run: blender --background --factory-startup --python build_kamikaze.py -- <out_dir>
"""
import math, os, sys
from mathutils import Vector

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
import tankkit as tk
from tankkit import T, Group

OUT = tk.out_dir()
scene = tk.reset_scene('Tank_Kamikaze')

CAMO = ((0.012, 0.012, 0.013), (0.5, 0.17, 0.025), (0.06, 0.055, 0.05))  # black / hazard orange / charcoal
tk.MATS.update({
    'paint': tk.make_mat('KMZ_Paint_HazardOrange', (0.85, 0.85, 0.85), (1.1, 1.08, 1.05), metal=0.15,
                         rough=(0.5, 0.75), wear=0.85, camo=(CAMO, (0.43, 0.58), 0.75),
                         worn=(0.3, 0.29, 0.27)),
    'steel': tk.make_mat('KMZ_Frame_Steel', (0.1, 0.1, 0.1), (0.15, 0.145, 0.14), metal=0.7,
                         rough=(0.35, 0.55), wear=0.8, dust=0.4, worn=(0.5, 0.48, 0.45)),
    'warhead': tk.make_mat('KMZ_Warhead_Casing', (0.035, 0.035, 0.038), (0.055, 0.055, 0.058), metal=0.55,
                           rough=(0.3, 0.5), wear=0.6, dust=0.3, worn=(0.45, 0.44, 0.42)),
    'nitro': tk.make_mat('KMZ_Nitro_Bottle', (0.03, 0.06, 0.12), (0.05, 0.09, 0.16), metal=0.6,
                         rough=(0.25, 0.45), wear=0.7, dust=0.3, worn=(0.5, 0.5, 0.5)),
    'dark': tk.make_mat('KMZ_Track_Steel', (0.035, 0.035, 0.036), (0.06, 0.058, 0.055), metal=0.75,
                        rough=(0.45, 0.7), wear=1.0, dust=0.5, worn=(0.42, 0.41, 0.39), nscale=6.0),
    'rubber': tk.make_mat('KMZ_Rubber', (0.018, 0.018, 0.018), (0.03, 0.03, 0.03), metal=0.0,
                          rough=(0.8, 0.92), wear=0.0, dust=0.8, grime=0.2, bump=0.1),
    'exhaust': tk.make_mat('KMZ_Exhaust_Burnt', (0.06, 0.04, 0.03), (0.11, 0.07, 0.045), metal=0.5,
                           rough=(0.6, 0.85), wear=0.4, dust=0.2, worn=(0.25, 0.14, 0.07)),
    'black': tk.make_mat('KMZ_Hazard_Black', (0.012, 0.012, 0.013), (0.02, 0.02, 0.021), metal=0.1,
                         rough=(0.5, 0.65), wear=0.6, dust=0.3, worn=(0.3, 0.3, 0.3)),
    'orange': tk.make_mat('KMZ_Hazard_Orange', (0.6, 0.2, 0.025), (0.7, 0.25, 0.03), metal=0.1,
                          rough=(0.45, 0.6), wear=0.6, dust=0.3, worn=(0.3, 0.3, 0.3)),
    'glow': tk.simple_mat('KMZ_Glow_Orange', (1.0, 0.45, 0.06), 0.25),
    'glass': tk.simple_mat('KMZ_Optic_Glass', (0.01, 0.02, 0.03), 0.04, 0.3),
})

DECK = 1.3
ROOT = tk.empty('Tank_Kamikaze_Storm', (0, 0, 0))
HULL_P = tk.empty('Hull_Pivot', (0, 0, 0), ROOT)
TURRET_P = tk.empty('Turret_Pivot', (0, 0, DECK), HULL_P)

hull = Group('Hull')
running = {s: Group(f'RunningGear_{"L" if s > 0 else "R"}') for s in (1, -1)}
tracks = {s: Group(f'Track_{"L" if s > 0 else "R"}') for s in (1, -1)}
X_AX = (0, math.pi / 2, 0)
Y_AX = (math.pi / 2, 0, 0)


def hazard(g, M, length, n, w, h, axis='y'):
    for i in range(n):
        off = -length / 2 + length * (i + 0.5) / n
        pos = (0, off, 0) if axis == 'y' else (off, 0, 0)
        size = (w, length / n, h) if axis == 'y' else (length / n, w, h)
        g.box('orange' if i % 2 == 0 else 'black', size, M @ T(pos))


# ---------------------------------------------------------------------------
# A0 thin-skin hull (lower hull inside the upper volume)
# ---------------------------------------------------------------------------
hull.prism_xz('paint', [(-2.55, 0.42), (2.1, 0.42), (2.75, 0.85), (2.5, 0.99), (-2.5, 0.99)], -0.8, 0.8)
hull.prism_xz('paint', [(-2.6, 0.96), (2.6, 0.96), (1.75, DECK), (-2.5, DECK)], -1.4, 1.4)
for s in (1, -1):
    x = -2.3
    while x < 1.6:
        hull.cyl('steel', 0.016, 0.014, T((x, s * 1.37, DECK + 0.006)), 8)
        hull.cyl('steel', 0.016, 0.014, T((x, s * 1.405, 1.13), Y_AX), 8)
        x += 0.3
    hull.box('rubber', (0.035, 0.5, 0.26), T((-2.62, s * 1.12, 0.82)))
    # Hazard band along each flank
    hazard(hull, T((-0.4, s * 1.41, 1.16)), 3.6, 12, 0.02, 0.12, axis='x')
# Rear plate hazard chevrons
hazard(hull, T((-2.62, 0, 1.12)), 2.3, 10, 0.02, 0.2)
# Driver hatch with vision slit
hull.box('paint', (0.5, 0.6, 0.12), T((1.45, 0, DECK + 0.06)))
hull.box('glass', (0.02, 0.42, 0.04), T((1.705, 0, DECK + 0.08)))
# Rotating warning beacon (static in the model)
hull.cyl('black', 0.12, 0.1, T((0.6, 0, DECK + 0.05)), 18)
hull.cyl('glow', 0.09, 0.14, T((0.6, 0, DECK + 0.17)), 18)
hull.cyl('black', 0.1, 0.03, T((0.6, 0, DECK + 0.255)), 18)

# ---------------------------------------------------------------------------
# F_RAM breacher frame + WARHEAD shaped charge with stand-off probe
# ---------------------------------------------------------------------------
WX0, WX1, WZ_ = 2.85, 3.95, 0.92
for s in (1, -1):
    hull.beam('steel', (2.2, s * 0.62, 0.62), (WX0 + 0.05, s * 0.45, WZ_ - 0.12), 0.12, 0.12)
    hull.beam('steel', (2.4, s * 0.62, 1.05), (WX0 + 0.05, s * 0.45, WZ_ + 0.15), 0.1, 0.1)
    hull.box('steel', (0.16, 0.16, 0.5), T((2.2, s * 0.62, 0.84)))
hull.cyl('steel', 0.62, 0.16, T((WX0, 0, WZ_), X_AX), 36)
hull.cyl('warhead', 0.58, WX1 - WX0, T(((WX0 + WX1) / 2, 0, WZ_), X_AX), 40, r2=0.14)
hull.cyl('orange', 0.6, 0.12, T((WX0 + 0.2, 0, WZ_), X_AX), 40, r2=0.56)
hull.cyl('black', 0.3, 0.1, T((WX0 + 0.7, 0, WZ_), X_AX), 32, r2=0.27)
hull.rod('steel', (WX1, 0, WZ_), (WX1 + 0.6, 0, WZ_), 0.035, 12)
hull.cyl('orange', 0.07, 0.06, T((WX1 + 0.62, 0, WZ_), X_AX), 16)
hull.cyl('glow', 0.04, 0.02, T((WX1 + 0.66, 0, WZ_), X_AX), 12)
# Detonator cables from the hull to the warhead collar
for s in (1, -1):
    hull.tube('rubber', [(1.6, s * 0.3, DECK), (2.3, s * 0.35, DECK + 0.05), (WX0 - 0.05, s * 0.3, WZ_ + 0.4)], 0.025)

# ---------------------------------------------------------------------------
# E_NITRO: nitrous bottles and glowing flame exhausts
# ---------------------------------------------------------------------------
for i, y in enumerate((-0.6, -0.2, 0.2, 0.6)):
    c = Vector((-1.6, y, DECK + 0.17))
    hull.cyl('nitro', 0.15, 1.0, T(c, X_AX), 22)
    hull.cyl('steel', 0.1, 0.1, T(c + Vector((0.55, 0, 0)), X_AX), 16, r2=0.05)
    hull.cyl('orange', 0.155, 0.08, T(c + Vector((-0.2, 0, 0)), X_AX), 22)
    hull.tube('rubber', [tuple(c + Vector((0.6, 0, 0))), (-0.8, y * 0.5, DECK + 0.08), (-0.55, 0, DECK + 0.02)], 0.018)
for x in (-2.0, -1.2):
    hull.box('steel', (0.06, 1.5, 0.08), T((x, 0, DECK + 0.04)))
hull.box('steel', (0.5, 0.5, 0.2), T((-0.5, 0, DECK + 0.1)))
for s in (1, -1):
    for y in (s * 0.95, s * 1.2):
        hull.tube('exhaust', [(-2.1, y, DECK + 0.02), (-2.5, y, DECK + 0.2), (-2.85, y + s * 0.05, DECK + 0.32)], 0.06)
        hull.cyl('glow', 0.05, 0.02, T((-2.88, y + s * 0.05, DECK + 0.33), (0, math.radians(-110), 0)), 16)

# ---------------------------------------------------------------------------
# CH_SCOUT high-speed running gear (as on the SCOUT)
# ---------------------------------------------------------------------------
WHEEL_X = [-1.55, -0.52, 0.52, 1.55]
WZ, WR = 0.44, 0.41
TRACK_Y = 1.1
IDLER = (2.35, 0.6, 0.2)
SPROCKET = (-2.32, 0.62, 0.23)
for s in (1, -1):
    g = running[s]
    ty = s * TRACK_Y
    for x in WHEEL_X:
        for dy in (-0.12, 0.12):
            g.cyl('rubber', WR, 0.1, T((x, ty + dy, WZ), Y_AX), 36)
            g.cyl('paint', WR - 0.065, 0.11, T((x, ty + dy, WZ), Y_AX), 36)
            for k in range(6):
                a = k * math.tau / 6
                g.cyl('dark', 0.06, 0.116, T((x + 0.2 * math.cos(a), ty + dy, WZ + 0.2 * math.sin(a)), Y_AX), 12)
            g.cyl('steel', 0.1, 0.13, T((x, ty + dy, WZ), Y_AX), 16)
        g.beam('dark', (x, s * 0.84, WZ), (x + 0.34, s * 0.84, WZ + 0.2), 0.1, 0.08)
        top, bot = (x + 0.22, s * 1.36, 0.95), (x + 0.07, s * 1.36, 0.58)
        g.helix('steel', top, bot, 0.06, 0.012, 6)
        g.rod('dark', bot, (x, s * 1.26, WZ), 0.033, 10)
    ix, iz, ir = IDLER
    for dy in (-0.12, 0.12):
        g.cyl('paint', ir, 0.09, T((ix, ty + dy, iz), Y_AX), 24)
    sx, sz, sr = SPROCKET
    for dy in (-0.13, 0.13):
        g.cyl('dark', sr - 0.03, 0.06, T((sx, ty + dy, sz), Y_AX), 24)
        for k in range(10):
            a = k * math.tau / 10
            g.box('dark', (0.06, 0.06, 0.08), T((sx + sr * math.cos(a), ty + dy, sz + sr * math.sin(a)), (0, -a, 0)))


def track_path():
    pts = []
    R = WR + 0.025
    tk.arc(pts, WHEEL_X[0], WZ, R, 200, 270, 4)
    tk.arc(pts, WHEEL_X[-1], WZ, R, 270, 330, 4)
    tk.arc(pts, IDLER[0], IDLER[1], IDLER[2] + 0.025, -35, 95, 10)
    for i in reversed(range(len(WHEEL_X))):
        tk.arc(pts, WHEEL_X[i], WZ, R, 70, 110, 3)
        if i > 0:
            pts.append(Vector(((WHEEL_X[i] + WHEEL_X[i - 1]) / 2, 0, WZ + R - 0.05)))
    tk.arc(pts, SPROCKET[0], SPROCKET[1], SPROCKET[2] + 0.025, 85, 225, 10)
    return pts


def scout_link(g, M):
    g.box('dark', (0.13, 0.46, 0.035), M)
    g.box('rubber', (0.09, 0.36, 0.03), M @ T((0, 0, 0.03)))
    g.box('dark', (0.07, 0.05, 0.09), M @ T((0, 0, -0.06)))


for s in (1, -1):
    tk.lay_track(tracks[s], track_path(), 0.15, s * TRACK_Y, scout_link)

# ---------------------------------------------------------------------------
# Build + stage (no turret / gun parts: NONE gun)
# ---------------------------------------------------------------------------
objs = [hull.build(HULL_P)]
for s in (1, -1):
    objs.append(running[s].build(HULL_P))
    objs.append(tracks[s].build(HULL_P, bevel=0.006))

cams = tk.setup_stage(scene, {
    'front34': ((9.0, -7.4, 4.0), (0.6, 0, 0.8), 45),
    'rear34': ((-8.6, 7.0, 4.6), (-0.4, 0, 0.8), 45),
    'iso': ((10.0, -10.0, 11.5), (0.5, 0, 0.5), 55),
})
tk.save_and_render(scene, cams, OUT, 'tank_kamikaze.blend', objs)
