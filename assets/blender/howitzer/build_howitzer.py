"""BATTLE TANK - HOWITZER "Grad" self-propelled artillery, Blender build script.

Loadout (public/src/game/vehicles/tanks.js): HOWITZER (Special) · CH2 · F2 · E2 · A1
  HOWITZER  152mm indirect-fire howitzer: elevated barrel, recoil/recuperator cylinders,
            fume extractor, double-baffle muzzle brake; large boxed SPG turret
  CH2       wide chevron tracks + external hydro-pneumatic shocks (5 road wheels)
  F2        tubular front bull-bar + side grab rails
  E2        V8 turbo hood, air filters, side mufflers
  A1        plain rolled homogeneous steel (no skirts / ERA / smoke dischargers)
Hull and running gear match the STANDARD build (same CH2/F2/E2/A1 modules).

Axes: +X = front, +Y = left, +Z = up, 1 unit = 1 m.
Run: blender --background --factory-startup --python build_howitzer.py -- <out_dir>
"""
import math, os, sys
from mathutils import Vector

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
import tankkit as tk
from tankkit import T, Group

OUT = tk.out_dir()
scene = tk.reset_scene('Tank_Howitzer')

# Desert three-tone: brown / sand / khaki
CAMO = ((0.12, 0.075, 0.035), (0.42, 0.32, 0.16), (0.27, 0.19, 0.085))
tk.MATS.update({
    'paint': tk.make_mat('HWZ_Paint_DesertCamo', (0.82, 0.82, 0.8), (1.1, 1.08, 1.04), metal=0.15,
                         rough=(0.55, 0.8), wear=0.7, camo=(CAMO, (0.42, 0.56), 0.8),
                         worn=(0.3, 0.29, 0.27), dust_col=(0.3, 0.25, 0.17)),
    'gun': tk.make_mat('HWZ_Gun_Sand', (0.3, 0.23, 0.12), (0.38, 0.29, 0.15), metal=0.25,
                       wear=0.6, dust=0.2),
    'dark': tk.make_mat('HWZ_Track_Steel', (0.035, 0.035, 0.036), (0.06, 0.058, 0.055), metal=0.75,
                        rough=(0.45, 0.7), wear=1.0, dust=0.6, worn=(0.42, 0.41, 0.39), nscale=6.0,
                        dust_col=(0.3, 0.25, 0.17)),
    'rubber': tk.make_mat('HWZ_Rubber', (0.018, 0.018, 0.018), (0.03, 0.03, 0.03), metal=0.0,
                          rough=(0.8, 0.92), wear=0.0, dust=0.8, grime=0.2, bump=0.1,
                          dust_col=(0.3, 0.25, 0.17)),
    'hydro': tk.make_mat('HWZ_HydroShock', (0.075, 0.1, 0.125), (0.1, 0.125, 0.15), metal=0.55,
                         rough=(0.3, 0.5), wear=0.7, dust=0.5),
    'exhaust': tk.make_mat('HWZ_Exhaust_Burnt', (0.06, 0.045, 0.035), (0.11, 0.075, 0.05), metal=0.5,
                           rough=(0.6, 0.85), wear=0.4, dust=0.2, worn=(0.2, 0.12, 0.07)),
    'canvas': tk.make_mat('HWZ_Canvas', (0.2, 0.16, 0.09), (0.26, 0.21, 0.12), metal=0.0,
                          rough=(0.85, 0.95), wear=0.0, dust=0.3, bump=0.4, nscale=6.0),
    'crate': tk.make_mat('HWZ_AmmoCrate', (0.05, 0.06, 0.025), (0.07, 0.078, 0.035), metal=0.1,
                         rough=(0.6, 0.85), wear=0.8, dust=0.3, worn=(0.2, 0.17, 0.12)),
    'accent': tk.make_mat('HWZ_Accent_Grad', (0.03, 0.17, 0.15), (0.04, 0.21, 0.18), metal=0.1,
                          rough=(0.5, 0.65), wear=0.9, dust=0.2),
    'glass': tk.simple_mat('HWZ_Optic_Glass', (0.01, 0.02, 0.03), 0.04, 0.3),
    'lamp': tk.simple_mat('HWZ_Lamp_Glass', (0.55, 0.53, 0.45), 0.08),
    'taillight': tk.simple_mat('HWZ_TailLight', (0.25, 0.03, 0.02), 0.15),
})

ROOT = tk.empty('Tank_Howitzer_Grad', (0, 0, 0))
HULL_P = tk.empty('Hull_Pivot', (0, 0, 0), ROOT)
TURRET_P = tk.empty('Turret_Pivot', (0, 0, 1.55), HULL_P)
GUN_ORIGIN = Vector((1.25, 0, 2.2))
GUN_ELEVATION = math.radians(25)
GUN_P = tk.empty('Gun_Pivot', tuple(GUN_ORIGIN), TURRET_P)

hull = Group('Hull')
turret = Group('Turret')
gun = Group('Gun_Howitzer152')
running = {s: Group(f'RunningGear_{"L" if s > 0 else "R"}') for s in (1, -1)}
tracks = {s: Group(f'Track_{"L" if s > 0 else "R"}') for s in (1, -1)}
X_AX = (0, math.pi / 2, 0)
Y_AX = (math.pi / 2, 0, 0)

# ---------------------------------------------------------------------------
# A1 rolled homogeneous hull (shared with STANDARD)
# ---------------------------------------------------------------------------
hull.prism_xz('paint', [(-3.42, 0.5), (2.7, 0.5), (3.55, 1.05), (3.22, 1.19), (-3.36, 1.19)], -1.12, 1.12)
hull.prism_xz('paint', [(-3.38, 1.16), (3.25, 1.16), (2.35, 1.55), (-3.3, 1.55)], -1.85, 1.85)
for s in (1, -1):
    hull.box('paint', (0.55, 0.78, 0.035), T((3.42, s * 1.45, 1.1), (0, 0.32, 0)))
    hull.box('rubber', (0.04, 0.76, 0.32), T((-3.4, s * 1.45, 1.0)))
hull.rod('paint', (3.55, -1.12, 1.05), (3.55, 1.12, 1.05), 0.022)
hull.rod('paint', (2.35, -1.85, 1.555), (2.35, 1.85, 1.555), 0.022)
hull.rod('paint', (2.7, -1.12, 0.5), (2.7, 1.12, 0.5), 0.02)
for s in (1, -1):
    hull.rod('paint', (-3.3, s * 1.85, 1.555), (2.35, s * 1.85, 1.555), 0.018)

hull.cyl('paint', 0.3, 0.06, T((1.95, 0.0, 1.575)), 28)
hull.box('paint', (0.1, 0.18, 0.05), T((1.7, 0.0, 1.6)))
for dy in (-0.22, 0.0, 0.22):
    hull.box('paint', (0.12, 0.16, 0.1), T((2.3, dy, 1.58), (0, -0.35, 0)))
    hull.box('glass', (0.02, 0.13, 0.06), T((2.36, dy, 1.6), (0, -0.35, 0)))

g0, g1 = Vector((3.25, 0, 1.16)), Vector((2.35, 0, 1.55))
gdir = (g1 - g0).normalized()
gnrm = Vector((-gdir.z, 0, gdir.x))
if gnrm.x < 0:
    gnrm = -gnrm

# Gun travel lock folded flat on the upper glacis (SPG detail)
for y in (-0.42, 0.42):
    a = g0.lerp(g1, 0.12) + gnrm * 0.05
    b = g0.lerp(g1, 0.85) + gnrm * 0.05
    hull.beam('paint', (a.x, y, a.z), (b.x, y * 0.35, b.z), 0.09, 0.07)
    hull.box('dark', (0.14, 0.16, 0.12), tk.frame((a.x, y, a.z), gdir, gnrm))
c = g0.lerp(g1, 0.86) + gnrm * 0.09
hull.box('paint', (0.18, 0.46, 0.14), tk.frame(c, gdir, gnrm))
hull.box('rubber', (0.1, 0.3, 0.05), tk.frame(c + gnrm * 0.09, gdir, gnrm))

for s in (1, -1):
    hp = Vector((2.72, s * 1.45, 1.42))
    hull.box('paint', (0.12, 0.1, 0.12), T(hp - Vector((0.05, 0, 0.08))))
    hull.cyl('paint', 0.085, 0.16, T(hp, X_AX), 20)
    hull.cyl('lamp', 0.07, 0.02, T(hp + Vector((0.08, 0, 0)), X_AX), 20)
    hull.tube('dark', [(2.68, s * 1.33, 1.36), (2.88, s * 1.36, 1.5), (2.88, s * 1.54, 1.5), (2.68, s * 1.57, 1.36)], 0.012)

for s in (1, -1):
    hull.box('paint', (0.1, 0.22, 0.14), T((3.4, s * 0.78, 0.88), (0, 0.6, 0)))
    hull.tube('dark', [(3.5 + 0.1 * math.cos(a), s * 0.78, 0.82 + 0.1 * math.sin(a))
                       for a in [i * math.pi / 4 for i in range(8)]], 0.024, closed=True)

# F2 side grab rails and tubular bull-bar
for s in (1, -1):
    hull.tube('paint', [(-1.3, s * 1.86, 1.36), (-1.2, s * 1.92, 1.45), (1.2, s * 1.92, 1.45), (1.3, s * 1.86, 1.36)], 0.022, bezier=False)
    for x in (-0.4, 0.4):
        hull.rod('paint', (x, s * 1.85, 1.45), (x, s * 1.92, 1.45), 0.02)
for z in (0.68, 0.98):
    hull.tube('paint', [(3.25, -1.3, z), (3.68, -1.22, z), (3.82, -0.65, z), (3.82, 0.65, z),
                        (3.68, 1.22, z), (3.25, 1.3, z)], 0.05)
for y in (-1.05, -0.45, 0.45, 1.05):
    x = 3.78 if abs(y) < 0.8 else 3.74
    hull.rod('paint', (x, y, 0.6), (x - 0.03, y, 1.12), 0.042)
    hull.rod('paint', (x - 0.03, y, 0.83), (3.08, y, 0.83), 0.038)
    hull.box('paint', (0.12, 0.14, 0.18), T((3.1, y, 0.83), (0, 0.6, 0)))

# Flat fender stowage bins (outside the turret sweep)
for s in (1, -1):
    hull.box('paint', (0.62, 0.3, 0.1), T((-2.05, s * 1.64, 1.6)))

# ---------------------------------------------------------------------------
# E2 V8 turbo engine deck (shared with STANDARD)
# ---------------------------------------------------------------------------
hull.loft_xy('paint', [(-3.08, -0.78), (-1.48, -0.78), (-1.48, 0.78), (-3.08, 0.78)], 1.55,
             [(-3.0, -0.7), (-1.58, -0.7), (-1.58, 0.7), (-3.0, 0.7)], 1.62)
for i in range(8):
    hull.box('dark', (0.11, 1.2, 0.02), T((-2.9 + i * 0.16, 0, 1.635), (0, 0.45, 0)))
for y in (0.62, -0.62):
    hull.box('paint', (1.44, 0.04, 0.05), T((-2.29, y, 1.635)))
hull.cyl('paint', 0.13, 0.12, T((-2.85, 0.0, 1.68)), 24)
hull.cyl('dark', 0.11, 0.03, T((-2.85, 0.0, 1.75)), 24)
hull.box('paint', (0.05, 1.5, 0.52), T((-3.44, 0, 0.92)))
for i in range(6):
    hull.box('dark', (0.03, 1.36, 0.035), T((-3.47, 0, 0.72 + i * 0.08)))
for s in (1, -1):
    hull.box('paint', (0.08, 0.2, 0.12), T((-3.46, s * 1.55, 1.38)))
    hull.box('taillight', (0.02, 0.15, 0.07), T((-3.505, s * 1.55, 1.38)))
    hull.box('paint', (0.18, 0.12, 0.16), T((-3.48, s * 0.82, 0.62)))
    hull.tube('dark', [(-3.55, s * 0.82, 0.7), (-3.68, s * 0.82, 0.62), (-3.6, s * 0.82, 0.5)], 0.03)
for s in (1, -1):
    fx, fy = -2.98, s * 1.12
    hull.cyl('paint', 0.17, 0.38, T((fx, fy, 1.74)), 28)
    hull.cyl('paint', 0.19, 0.05, T((fx, fy, 1.955)), 28)
    hull.cyl('dark', 0.18, 0.025, T((fx, fy, 1.66)), 28)
    hull.cyl('dark', 0.18, 0.025, T((fx, fy, 1.84)), 28)
    hull.tube('dark', [(fx + 0.1, fy - s * 0.08, 1.88), (fx + 0.35, fy - s * 0.25, 1.86), (-2.62, s * 0.62, 1.64)], 0.05)
    my = s * 1.62
    hull.cyl('exhaust', 0.13, 0.95, T((-2.78, my, 1.72), X_AX), 24)
    hull.cyl('exhaust', 0.14, 0.04, T((-2.32, my, 1.72), X_AX), 24)
    hull.cyl('exhaust', 0.14, 0.04, T((-3.24, my, 1.72), X_AX), 24)
    for x in (-2.45, -3.1):
        hull.box('paint', (0.06, 0.32, 0.17), T((x, my, 1.635)))
    hull.loft_xy('paint', [(-3.15, my - 0.17), (-2.4, my - 0.17), (-2.4, my + 0.17), (-3.15, my + 0.17)], 1.83,
                 [(-3.12, my - 0.14), (-2.43, my - 0.14), (-2.43, my + 0.14), (-3.12, my + 0.14)], 1.88)
    hull.tube('exhaust', [(-3.24, my, 1.72), (-3.42, my + s * 0.06, 1.7), (-3.55, my + s * 0.16, 1.6)], 0.05)

# ---------------------------------------------------------------------------
# CH2 chevron running gear (shared with STANDARD)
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
            g.cyl('rubber', WR, 0.13, T((x, ty + dy, WZ), Y_AX), 36)
            g.cyl('paint', WR - 0.07, 0.15, T((x, ty + dy, WZ), Y_AX), 36)
            g.cyl('paint', 0.13, 0.17, T((x, ty + dy, WZ), Y_AX), 20)
        hy = ty + s * 0.3
        g.cyl('dark', 0.1, 0.06, T((x, hy, WZ), Y_AX), 20)
        for k in range(6):
            a = k * math.pi / 3
            g.cyl('dark', 0.016, 0.03, T((x + 0.065 * math.cos(a), hy + s * 0.03, WZ + 0.065 * math.sin(a)), Y_AX), 8)
        g.beam('dark', (x, s * 1.13, WZ), (x + 0.38, s * 1.13, WZ + 0.22), 0.12, 0.1)
    for x in (WHEEL_X[0], WHEEL_X[1], WHEEL_X[-2], WHEEL_X[-1]):
        top = (x + 0.3, s * 1.83, 1.13)
        bot = (x + 0.06, s * 1.83, WZ + 0.05)
        mid = Vector(top).lerp(Vector(bot), 0.45)
        g.rod('hydro', top, tuple(mid), 0.055, 20)
        g.rod('paint', tuple(mid), bot, 0.032, 16)
        g.rod('dark', bot, (x, s * 1.7, WZ), 0.04, 12)
        g.box('paint', (0.16, 0.08, 0.06), T((top[0], s * 1.8, 1.13)))
    for x in (-1.15, 1.15):
        g.cyl('rubber', 0.075, 0.55, T((x, ty, 0.94), Y_AX), 20)
        g.cyl('dark', 0.04, 0.3, T((x, s * 1.15, 0.94), Y_AX), 12)
    ix, iz, ir = IDLER
    for dy in (-0.2, 0.2):
        g.cyl('paint', ir, 0.11, T((ix, ty + dy, iz), Y_AX), 32)
    g.cyl('dark', 0.09, 0.56, T((ix, ty, iz), Y_AX), 20)
    g.beam('dark', (ix, s * 1.12, iz), (ix - 0.35, s * 1.12, iz + 0.15), 0.14, 0.12)
    sx, sz, sr = SPROCKET
    for dy in (-0.21, 0.21):
        g.cyl('dark', sr - 0.03, 0.08, T((sx, ty + dy, sz), Y_AX), 32)
        for k in range(12):
            a = k * math.tau / 12
            g.box('dark', (0.07, 0.08, 0.1), T((sx + sr * math.cos(a), ty + dy, sz + sr * math.sin(a)), (0, -a, 0)))
    g.cyl('paint', 0.14, 0.5, T((sx, ty, sz), Y_AX), 24)
    g.cyl('paint', 0.21, 0.2, T((sx, s * 1.22, sz), Y_AX), 24)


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
# SPG turret: large welded box with side doors, rear ammo door, roof fittings
# ---------------------------------------------------------------------------
TZ0, TZ1 = 1.64, 2.66
turret.cyl('paint', 1.15, 0.17, T((0, 0, 1.555)), 48)
TB = [(1.45, 0.9), (1.2, 1.4), (-1.95, 1.4), (-1.95, -1.4), (1.2, -1.4), (1.45, -0.9)]
TT = [(1.15, 0.82), (0.95, 1.3), (-1.88, 1.3), (-1.88, -1.3), (0.95, -1.3), (1.15, -0.82)]
turret.loft_xy('paint', TB, TZ0, TT, TZ1)
turret.tube('paint', [(x, y, TZ1 + 0.004) for x, y in TT], 0.016, closed=True, bezier=False)
# Side crew doors with hinges and handles
for s in (1, -1):
    yd = s * 1.36
    turret.box('paint', (0.9, 0.03, 0.72), T((-0.35, yd, 2.12), (s * 0.09, 0, 0)))
    for z in (1.86, 2.38):
        turret.cyl('dark', 0.035, 0.12, T((0.12, yd + s * 0.02, z)), 12)
    turret.box('dark', (0.16, 0.04, 0.04), T((-0.7, yd + s * 0.03, 2.12)))
    # External stowage boxes on turret flanks
    turret.box('paint', (0.7, 0.24, 0.36), T((-1.45, s * 1.48, 2.0)))
    turret.box('dark', (0.72, 0.02, 0.03), T((-1.45, s * 1.6, 2.12)))
# Rear ammunition resupply door
turret.box('paint', (0.04, 1.2, 0.7), T((-1.94, 0, 2.12)))
for y in (-0.62, 0.62):
    turret.cyl('dark', 0.035, 0.14, T((-1.96, y, 2.12)), 12)
# Commander cupola with remote 12.7mm MG and ammo box
cx, cy = -0.6, 0.65
turret.cyl('paint', 0.36, 0.18, T((cx, cy, TZ1 + 0.09)), 32)
turret.cyl('paint', 0.28, 0.05, T((cx, cy, TZ1 + 0.2)), 28)
for k in range(6):
    a = k * math.tau / 6 + 0.3
    turret.box('paint', (0.09, 0.15, 0.09), T((cx + 0.34 * math.cos(a), cy + 0.34 * math.sin(a), TZ1 + 0.12), (0, 0, a)))
    turret.box('glass', (0.02, 0.11, 0.05), T((cx + 0.39 * math.cos(a), cy + 0.39 * math.sin(a), TZ1 + 0.12), (0, 0, a)))
turret.box('paint', (0.22, 0.14, 0.2), T((cx + 0.15, cy - 0.32, TZ1 + 0.3)))
turret.cyl('dark', 0.025, 0.9, T((cx + 0.7, cy - 0.32, TZ1 + 0.33), X_AX), 12)
turret.cyl('dark', 0.04, 0.18, T((cx + 0.32, cy - 0.32, TZ1 + 0.33), X_AX), 12)
turret.box('crate', (0.22, 0.12, 0.16), T((cx + 0.12, cy - 0.47, TZ1 + 0.26)))
# Loader hatch, ventilator domes, gunner panoramic sight
turret.cyl('paint', 0.3, 0.05, T((-0.55, -0.65, TZ1 + 0.025)), 28)
for x in (-1.3, 0.35):
    turret.cyl('paint', 0.17, 0.12, T((x, 0.0, TZ1 + 0.06)), 24, r2=0.12)
turret.cyl('paint', 0.12, 0.25, T((0.55, 0.85, TZ1 + 0.125)), 20)
turret.box('paint', (0.22, 0.2, 0.16), T((0.55, 0.85, TZ1 + 0.33)))
turret.box('glass', (0.02, 0.14, 0.09), T((0.665, 0.85, TZ1 + 0.33)))
# Antennas, GPS dome, lifting eyes
for (ax, ay, h) in ((-1.6, 1.05, 1.8), (-1.6, -1.05, 1.4)):
    turret.cyl('dark', 0.05, 0.1, T((ax, ay, TZ1 + 0.05)), 16)
    turret.cyl('dark', 0.009, h, T((ax, ay, TZ1 + 0.1 + h / 2)), 8, r2=0.004)
turret.cyl('paint', 0.1, 0.06, T((-1.2, -0.75, TZ1 + 0.03)), 20)
turret.cyl('dark', 0.09, 0.04, T((-1.2, -0.75, TZ1 + 0.075)), 20, r2=0.05)
for p in ((0.9, 1.15), (0.9, -1.15), (-1.7, 0.6), (-1.7, -0.6)):
    turret.tube('dark', [(p[0] - 0.06, p[1], TZ1), (p[0], p[1], TZ1 + 0.08), (p[0] + 0.06, p[1], TZ1)], 0.018)
# Rear basket with tarp and ammunition crates (above the engine deck clutter)
for z in (2.0, 2.32):
    turret.tube('dark', [(-1.9, 1.1, z), (-2.32, 1.06, z), (-2.36, 0.0, z), (-2.32, -1.06, z), (-1.9, -1.1, z)], 0.02, bezier=False)
for p in ((-2.32, 1.06), (-2.36, 0.0), (-2.32, -1.06)):
    turret.rod('dark', (p[0], p[1], 1.96), (p[0], p[1], 2.34), 0.02)
turret.box('dark', (0.44, 2.15, 0.03), T((-2.12, 0, 1.97)))
for y in (-0.6, 0.0):
    turret.box('crate', (0.36, 0.55, 0.24), T((-2.12, y, 2.11)))
    turret.box('dark', (0.38, 0.04, 0.26), T((-2.12, y, 2.11)))
turret.cyl('canvas', 0.15, 0.85, T((-2.12, 0.62, 2.13), Y_AX), 22)

# ---------------------------------------------------------------------------
# 152mm howitzer (built level, then elevated on Gun_Pivot)
# ---------------------------------------------------------------------------
GZ = GUN_ORIGIN.z
gun.box('paint', (0.42, 1.25, 0.82), T((1.42, 0, GZ)))
gun.box('paint', (0.16, 1.0, 0.66), T((1.68, 0, GZ)))
gun.cyl('gun', 0.2, 0.45, T((1.95, 0, GZ), X_AX), 32)
# Recoil / recuperator cylinders above and below the tube
for dy, dz, r in ((0.14, 0.2, 0.08), (-0.14, 0.2, 0.08), (0.0, -0.21, 0.095)):
    gun.cyl('gun', r, 1.55, T((2.55, dy, GZ + dz), X_AX), 24)
    gun.cyl('dark', r + 0.012, 0.06, T((3.3, dy, GZ + dz), X_AX), 24)
gun.box('gun', (0.3, 0.5, 0.56), T((3.38, 0, GZ)))
gun.cyl('gun', 0.105, 5.3, T((4.55, 0, GZ), X_AX), 32, r2=0.09)
# Fume extractor
gun.cyl('gun', 0.105, 0.1, T((4.3, 0, GZ), X_AX), 32, r2=0.17)
gun.cyl('gun', 0.17, 0.6, T((4.65, 0, GZ), X_AX), 32)
gun.cyl('gun', 0.17, 0.1, T((5.0, 0, GZ), X_AX), 32, r2=0.1)
gun.cyl('accent', 0.1, 0.14, T((5.6, 0, GZ), X_AX), 32)
# Double-baffle muzzle brake with side ports
gun.cyl('gun', 0.14, 0.58, T((7.18, 0, GZ), X_AX), 32)
for x in (7.04, 7.32):
    gun.box('dark', (0.12, 0.3, 0.16), T((x, 0, GZ)))
gun.cyl('gun', 0.15, 0.05, T((6.9, 0, GZ), X_AX), 32)
gun.cyl('gun', 0.15, 0.05, T((7.46, 0, GZ), X_AX), 32)
gun.cyl('rubber', 0.08, 0.02, T((7.49, 0, GZ), X_AX), 24)

# ---------------------------------------------------------------------------
# Build, elevate the gun, stage
# ---------------------------------------------------------------------------
objs = [hull.build(HULL_P), turret.build(TURRET_P), gun.build(GUN_P)]
for s in (1, -1):
    objs.append(running[s].build(HULL_P))
    objs.append(tracks[s].build(HULL_P, bevel=0.008))
GUN_P.rotation_euler = (0, -GUN_ELEVATION, 0)
muzzle = GUN_ORIGIN + Vector((math.cos(GUN_ELEVATION), 0, math.sin(GUN_ELEVATION))) * (7.5 - GUN_ORIGIN.x)
print('MUZZLE_WORLD', tuple(round(v, 3) for v in muzzle))

cams = tk.setup_stage(scene, {
    'front34': ((13.0, -10.5, 6.5), (1.0, 0, 1.9), 45),
    'rear34': ((-11.5, 9.5, 6.8), (0.0, 0, 1.6), 45),
    'iso': ((13.5, -13.5, 16.0), (0.8, 0, 1.0), 55),
}, ground_col=((0.24, 0.2, 0.14), (0.32, 0.27, 0.19)))
tk.save_and_render(scene, cams, OUT, 'tank_howitzer.blend', objs)
