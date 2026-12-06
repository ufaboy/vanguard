"""BATTLE TANK - ARMOR "Bulwark" heavy breakthrough tank, Blender build script.

Loadout (public/src/game/vehicles/tanks.js): CANNON_Mk4 · CH3 · F3 · E2 · A3
  CANNON_Mk4  140mm heavy siege gun: hydro-pneumatic recoil cylinders, side induction rails,
              bore evacuator, heavy muzzle brake
  CH3         7-roadwheel heavy torsion-bar tracks with return rollers and wide chevron links
  F3          reinforced frame: lower-glacis ERA row, heavy tow shackles, front mudguards
              (dozer blades are the standalone DOZER_BLADE module, which this tank does not carry)
  E2          V8 turbo hood, air filters, side mufflers
  A3          Kontakt-5 ERA wedges (glacis, turret cheeks, side skirts) + 6 smoke launchers
Built ~15% larger than the STANDARD in real metres so it reads as the heavy unit.

Axes: +X = front, +Y = left, +Z = up, 1 unit = 1 m.
Run: blender --background --factory-startup --python build_armor.py -- <out_dir>
"""
import math, os, sys
from mathutils import Vector

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
import tankkit as tk
from tankkit import T, Group

OUT = tk.out_dir()
scene = tk.reset_scene('Tank_Armor')

# Near-black graphite with a faint charcoal disruptive pattern
CAMO = ((0.014, 0.015, 0.017), (0.026, 0.027, 0.03), (0.04, 0.04, 0.043))
tk.MATS.update({
    'paint': tk.make_mat('ARM_Paint_Graphite', (0.85, 0.85, 0.85), (1.15, 1.15, 1.15), metal=0.3,
                         rough=(0.45, 0.7), wear=0.85, camo=(CAMO, (0.4, 0.6), 0.7),
                         worn=(0.24, 0.24, 0.24), dust_col=(0.16, 0.145, 0.12)),
    'era': tk.make_mat('ARM_ERA_Blocks', (0.03, 0.031, 0.033), (0.045, 0.046, 0.048), metal=0.25,
                       rough=(0.55, 0.75), wear=0.9, dust=0.5, worn=(0.22, 0.22, 0.22), bump=0.35, nscale=5.0),
    'gun': tk.make_mat('ARM_Gun_Black', (0.02, 0.021, 0.023), (0.032, 0.033, 0.035), metal=0.45,
                       rough=(0.4, 0.6), wear=0.6, dust=0.2, worn=(0.26, 0.26, 0.26)),
    'dark': tk.make_mat('ARM_Track_Steel', (0.03, 0.03, 0.031), (0.05, 0.048, 0.046), metal=0.75,
                        rough=(0.45, 0.7), wear=1.0, dust=0.5, worn=(0.4, 0.39, 0.37), nscale=6.0),
    'rubber': tk.make_mat('ARM_Rubber', (0.015, 0.015, 0.015), (0.025, 0.025, 0.025), metal=0.0,
                          rough=(0.8, 0.92), wear=0.0, dust=0.8, grime=0.2, bump=0.1),
    'hydro': tk.make_mat('ARM_Hydraulics', (0.05, 0.06, 0.07), (0.07, 0.08, 0.09), metal=0.7,
                         rough=(0.25, 0.45), wear=0.6, dust=0.4, worn=(0.5, 0.5, 0.5)),
    'exhaust': tk.make_mat('ARM_Exhaust_Burnt', (0.05, 0.038, 0.03), (0.09, 0.062, 0.042), metal=0.5,
                           rough=(0.6, 0.85), wear=0.4, dust=0.2, worn=(0.2, 0.12, 0.07)),
    'canvas': tk.make_mat('ARM_Canvas', (0.035, 0.034, 0.03), (0.05, 0.048, 0.042), metal=0.0,
                          rough=(0.85, 0.95), wear=0.0, dust=0.3, bump=0.4, nscale=6.0),
    'accent': tk.make_mat('ARM_Accent_Red', (0.3, 0.02, 0.015), (0.4, 0.03, 0.02), metal=0.1,
                          rough=(0.45, 0.6), wear=0.9, dust=0.25, worn=(0.24, 0.24, 0.24)),
    'glass': tk.simple_mat('ARM_Optic_Glass', (0.01, 0.02, 0.03), 0.04, 0.3),
    'lamp': tk.simple_mat('ARM_Lamp_Glass', (0.55, 0.53, 0.45), 0.08),
    'taillight': tk.simple_mat('ARM_TailLight', (0.25, 0.03, 0.02), 0.15),
})

DECK = 1.78
ROOT = tk.empty('Tank_Armor_Bulwark', (0, 0, 0))
HULL_P = tk.empty('Hull_Pivot', (0, 0, 0), ROOT)
TURRET_P = tk.empty('Turret_Pivot', (0, 0, DECK), HULL_P)
GZ = 2.3
GUN_P = tk.empty('Gun_Pivot', (2.0, 0, GZ), TURRET_P)

hull = Group('Hull')
turret = Group('Turret')
gun = Group('Gun_C4')
running = {s: Group(f'RunningGear_{"L" if s > 0 else "R"}') for s in (1, -1)}
tracks = {s: Group(f'Track_{"L" if s > 0 else "R"}') for s in (1, -1)}
X_AX = (0, math.pi / 2, 0)
Y_AX = (math.pi / 2, 0, 0)


def era_brick(g, M, size=(0.38, 0.3, 0.1)):
    """Kontakt-5 style brick: box with a raised lid plate and two bolt heads."""
    g.box('era', size, M)
    g.box('era', (size[0] * 0.86, size[1] * 0.86, 0.02), M @ T((0, 0, size[2] / 2 + 0.01)))
    for dx in (-size[0] * 0.3, size[0] * 0.3):
        g.cyl('dark', 0.018, 0.02, M @ T((dx, 0, size[2] / 2 + 0.025)), 8)


# ---------------------------------------------------------------------------
# Hull (lower hull kept inside the upper volume: coplanar faces break Cycles AO / bevel)
# ---------------------------------------------------------------------------
hull.prism_xz('paint', [(-4.05, 0.55), (3.2, 0.55), (4.25, 1.15), (3.75, 1.32), (-3.95, 1.32)], -1.35, 1.35)
hull.prism_xz('paint', [(-4.0, 1.28), (3.9, 1.28), (2.8, DECK), (-3.92, DECK)], -2.05, 2.05)
for s in (1, -1):
    hull.box('rubber', (0.04, 0.86, 0.36), T((-4.03, s * 1.66, 1.1)))
hull.rod('paint', (2.8, -2.05, DECK + 0.005), (2.8, 2.05, DECK + 0.005), 0.026)
hull.rod('paint', (4.25, -1.35, 1.15), (4.25, 1.35, 1.15), 0.026)
for s in (1, -1):
    hull.rod('paint', (-3.92, s * 2.05, DECK + 0.005), (2.8, s * 2.05, DECK + 0.005), 0.02)

g0, g1 = Vector((3.9, 0, 1.28)), Vector((2.8, 0, DECK))
gdir = (g1 - g0).normalized()
gnrm = Vector((-gdir.z, 0, gdir.x))
if gnrm.x < 0:
    gnrm = -gnrm
# A3 ERA on the upper glacis (3 rows x 8 columns, offset rows)
for row, t in enumerate((0.18, 0.47, 0.76)):
    p = g0.lerp(g1, t) + gnrm * 0.06
    for col in range(8):
        y = -1.75 + col * 0.5 + (0.12 if row % 2 else 0)
        if abs(y) > 1.9:
            continue
        era_brick(hull, tk.frame((p.x, y, p.z), gdir, gnrm), (0.36, 0.44, 0.1))

# Driver hatch + periscopes (behind the ERA field)
hull.cyl('paint', 0.32, 0.07, T((2.45, 0.0, DECK + 0.03)), 28)
for dy in (-0.25, 0.0, 0.25):
    hull.box('paint', (0.12, 0.17, 0.1), T((2.72, dy, DECK + 0.03), (0, -0.3, 0)))
    hull.box('glass', (0.02, 0.14, 0.06), T((2.78, dy, DECK + 0.05), (0, -0.3, 0)))

# Headlights with armoured hoods
for s in (1, -1):
    hp = Vector((3.05, s * 1.82, DECK - 0.12))
    hull.box('paint', (0.22, 0.24, 0.2), T(hp - Vector((0.02, 0, 0.0))))
    hull.cyl('lamp', 0.07, 0.02, T(hp + Vector((0.115, 0, -0.02)), X_AX), 18)

# ---------------------------------------------------------------------------
# Front: lower-glacis ERA row, heavy tow shackles, mudguards over the idlers (no dozer blade)
# ---------------------------------------------------------------------------
l0, l1 = Vector((3.2, 0, 0.55)), Vector((4.25, 0, 1.15))
ldir = (l1 - l0).normalized()
lnrm = Vector((ldir.z, 0, -ldir.x))
if lnrm.x < 0:
    lnrm = -lnrm
p = l0.lerp(l1, 0.55) + lnrm * 0.06
for col in range(6):
    era_brick(hull, tk.frame((p.x, -1.05 + col * 0.42, p.z), ldir, lnrm), (0.4, 0.38, 0.1))
for s in (1, -1):
    hull.box('paint', (0.16, 0.3, 0.2), T((4.12, s * 1.05, 1.02), (0, 0.5, 0)))
    hull.tube('dark', [(4.27 + 0.12 * math.cos(a), s * 1.05, 0.95 + 0.12 * math.sin(a))
                       for a in [i * math.pi / 4 for i in range(8)]], 0.03, closed=True)
    hull.box('paint', (0.6, 0.86, 0.04), T((3.9, s * 1.66, 1.24), (0, 0.3, 0)))
    hull.box('accent', (0.05, 0.86, 0.06), T((4.18, s * 1.66, 1.15), (0, 0.3, 0)))

# ---------------------------------------------------------------------------
# A3 side skirts with ERA blocks on the front panels
# ---------------------------------------------------------------------------
for s in (1, -1):
    ys = s * 2.12
    x = -3.7
    k = 0
    while x < 3.6:
        hull.box('paint', (0.98, 0.05, 0.58), T((x + 0.5, ys, 1.0)))
        if k >= 4:
            for zz in (0.86, 1.14):
                era_brick(hull, tk.frame((x + 0.5, ys + s * 0.08, zz), (1, 0, 0), (0, s, 0)), (0.42, 0.22, 0.1))
        k += 1
        x += 1.0
    hull.box('rubber', (7.3, 0.03, 0.12), T((-0.05, ys, 0.66)))
    hull.box('paint', (7.4, 0.12, 0.06), T((-0.05, s * 2.07, 1.29)))

# ---------------------------------------------------------------------------
# E2 V8 turbo engine deck
# ---------------------------------------------------------------------------
hull.loft_xy('paint', [(-3.75, -0.9), (-2.2, -0.9), (-2.2, 0.9), (-3.75, 0.9)], DECK,
             [(-3.67, -0.82), (-2.28, -0.82), (-2.28, 0.82), (-3.67, 0.82)], DECK + 0.06)
for i in range(8):
    hull.box('dark', (0.12, 1.4, 0.02), T((-3.55 + i * 0.17, 0, DECK + 0.075), (0, 0.45, 0)))
hull.cyl('paint', 0.14, 0.12, T((-3.5, 0.0, DECK + 0.12)), 24)
hull.box('paint', (0.06, 1.8, 0.6), T((-4.08, 0, 1.0)))
for i in range(6):
    hull.box('dark', (0.03, 1.65, 0.04), T((-4.12, 0, 0.78 + i * 0.09)))
for s in (1, -1):
    hull.box('paint', (0.08, 0.22, 0.13), T((-3.98, s * 1.85, 1.6)))
    hull.box('taillight', (0.02, 0.16, 0.08), T((-4.025, s * 1.85, 1.6)))
    hull.box('paint', (0.2, 0.14, 0.18), T((-4.12, s * 0.95, 0.72)))
    fx, fy = -3.6, s * 1.32
    hull.cyl('paint', 0.19, 0.42, T((fx, fy, DECK + 0.21)), 28)
    hull.cyl('paint', 0.21, 0.05, T((fx, fy, DECK + 0.445)), 28)
    hull.cyl('dark', 0.2, 0.025, T((fx, fy, DECK + 0.12)), 28)
    hull.cyl('dark', 0.2, 0.025, T((fx, fy, DECK + 0.32)), 28)
    hull.tube('dark', [(fx + 0.12, fy - s * 0.1, DECK + 0.36), (fx + 0.4, fy - s * 0.3, DECK + 0.33), (-3.1, s * 0.72, DECK + 0.08)], 0.055)
    my = s * 1.82
    hull.cyl('exhaust', 0.15, 1.05, T((-3.35, my, DECK + 0.18), X_AX), 24)
    for x in (-2.84, -3.86):
        hull.cyl('exhaust', 0.16, 0.04, T((x, my, DECK + 0.18), X_AX), 24)
    hull.loft_xy('paint', [(-3.8, my - 0.19), (-2.9, my - 0.19), (-2.9, my + 0.19), (-3.8, my + 0.19)], DECK + 0.33,
                 [(-3.77, my - 0.16), (-2.93, my - 0.16), (-2.93, my + 0.16), (-3.77, my + 0.16)], DECK + 0.38)
    for x in (-3.0, -3.7):
        hull.box('paint', (0.06, 0.34, 0.2), T((x, my, DECK + 0.08)))
    hull.tube('exhaust', [(-3.86, my, DECK + 0.18), (-4.05, my + s * 0.05, DECK + 0.15), (-4.18, my + s * 0.12, DECK + 0.03)], 0.055)

# ---------------------------------------------------------------------------
# CH3 heavy torsion-bar running gear (7 road wheels)
# ---------------------------------------------------------------------------
WHEEL_X = [-2.85 + i * 0.95 for i in range(7)]
WZ, WR = 0.46, 0.38
TRACK_Y = 1.66
IDLER = (3.55, 0.78, 0.3)
SPROCKET = (-3.6, 0.8, 0.33)

for s in (1, -1):
    g = running[s]
    ty = s * TRACK_Y
    for x in WHEEL_X:
        for dy in (-0.22, 0.22):
            g.cyl('rubber', WR, 0.14, T((x, ty + dy, WZ), Y_AX), 32)
            g.cyl('paint', WR - 0.07, 0.16, T((x, ty + dy, WZ), Y_AX), 32)
            g.cyl('dark', 0.13, 0.18, T((x, ty + dy, WZ), Y_AX), 18)
        hy = ty + s * 0.32
        g.cyl('dark', 0.11, 0.07, T((x, hy, WZ), Y_AX), 18)
        for k in range(8):
            a = k * math.tau / 8
            g.cyl('dark', 0.016, 0.03, T((x + 0.075 * math.cos(a), hy + s * 0.035, WZ + 0.075 * math.sin(a)), Y_AX), 8)
        # Torsion-bar trailing arm and bump stop
        g.beam('dark', (x, s * 1.4, WZ), (x + 0.42, s * 1.4, WZ + 0.26), 0.16, 0.12)
        g.box('dark', (0.12, 0.1, 0.1), T((x + 0.5, s * 1.38, WZ + 0.36)))
    for x in (-2.4, -0.8, 0.8, 2.4):
        g.cyl('rubber', 0.08, 0.6, T((x, ty, 1.02), Y_AX), 20)
        g.cyl('dark', 0.045, 0.3, T((x, s * 1.4, 1.02), Y_AX), 12)
    ix, iz, ir = IDLER
    for dy in (-0.22, 0.22):
        g.cyl('paint', ir, 0.12, T((ix, ty + dy, iz), Y_AX), 32)
    g.cyl('dark', 0.1, 0.6, T((ix, ty, iz), Y_AX), 20)
    g.beam('dark', (ix, s * 1.36, iz), (ix - 0.4, s * 1.36, iz + 0.15), 0.16, 0.14)
    sx, sz, sr = SPROCKET
    for dy in (-0.23, 0.23):
        g.cyl('dark', sr - 0.03, 0.09, T((sx, ty + dy, sz), Y_AX), 32)
        for k in range(13):
            a = k * math.tau / 13
            g.box('dark', (0.08, 0.09, 0.11), T((sx + sr * math.cos(a), ty + dy, sz + sr * math.sin(a)), (0, -a, 0)))
    g.cyl('paint', 0.16, 0.55, T((sx, ty, sz), Y_AX), 24)
    g.cyl('paint', 0.24, 0.22, T((sx, s * 1.46, sz), Y_AX), 24)


def track_path():
    pts = []
    rr = WR + 0.03
    tk.arc(pts, WHEEL_X[0], WZ, rr, 200, 270, 4)
    tk.arc(pts, WHEEL_X[-1], WZ, rr, 270, 330, 4)
    tk.arc(pts, IDLER[0], IDLER[1], IDLER[2] + 0.03, -40, 90, 10)
    tk.arc(pts, SPROCKET[0], SPROCKET[1], SPROCKET[2] + 0.03, 90, 230, 10)
    return pts


def heavy_link(g, M):
    g.box('dark', (0.19, 0.82, 0.055), M)
    for sy, ang in ((0.19, 0.55), (-0.19, -0.55)):
        g.box('dark', (0.055, 0.38, 0.045), M @ T((0, sy, 0.045), (0, 0, ang)))
    for y in (-0.43, 0.43):
        g.box('dark', (0.08, 0.05, 0.07), M @ T((0.095, y, 0)))
    g.box('dark', (0.09, 0.07, 0.13), M @ T((0, 0, -0.09)))


for s in (1, -1):
    tk.lay_track(tracks[s], track_path(), 0.2, s * TRACK_Y, heavy_link)

# ---------------------------------------------------------------------------
# Heavy turret with Kontakt-5 cheek wedges and 6 smoke dischargers
# ---------------------------------------------------------------------------
TZ0, TZ1 = DECK + 0.09, DECK + 0.86
turret.cyl('paint', 1.35, 0.17, T((0, 0, DECK + 0.03)), 48)
TB = [(2.05, 0.55), (1.4, 1.58), (-1.55, 1.62), (-2.4, 1.15), (-2.4, -1.15), (-1.55, -1.62), (1.4, -1.58), (2.05, -0.55)]
TT = [(-0.1 + (x + 0.1) * 0.9, y * 0.86) for x, y in TB]
turret.loft_xy('paint', TB, TZ0, TT, TZ1)
turret.tube('paint', [(x, y, TZ1 + 0.004) for x, y in TT], 0.018, closed=True, bezier=False)
# ERA wedges on both front cheeks: bricks tiled along the oblique faces, two rows
for s in (1, -1):
    a = Vector((TB[0][0], s * TB[0][1], 0))
    b = Vector((TB[1][0], s * TB[1][1], 0))
    d = (b - a).normalized()
    n = Vector((d.y, -d.x, 0)) * s
    if n.x < 0:
        n = -n
    for zz in (TZ0 + 0.2, TZ0 + 0.52):
        for t in (0.15, 0.42, 0.69, 0.93):
            p = a.lerp(b, t) + n * (0.1 - (zz - TZ0) * 0.08)
            era_brick(turret, tk.frame((p.x, p.y, zz), d, n + Vector((0, 0, 0.25))), (0.32, 0.28, 0.12))
# Roof-edge ERA visor over the gun mantlet
for y in (-0.42, 0.42):
    era_brick(turret, tk.frame((1.72, y, TZ1 + 0.02), (1, 0, 0), (0.3, 0, 1)), (0.4, 0.36, 0.1))
# 6 smoke grenade dischargers (3 per side)
for s in (1, -1):
    turret.box('paint', (0.32, 0.36, 0.16), T((1.05, s * 1.52, TZ0 + 0.55)))
    for k in range(3):
        base = Vector((0.95 + k * 0.1, s * (1.58 + k * 0.03), TZ0 + 0.62))
        tip = base + Vector((0.28, s * 0.14, 0.22))
        turret.rod('paint', tuple(base), tuple(tip), 0.05, 16)
        turret.cyl('dark', 0.035, 0.02, tk.along(tuple(tip), tuple(tip + (tip - base).normalized() * 0.01))[0], 12)
# Commander cupola with heavy MG, loader hatch, gunner sight
cx, cy = -0.55, 0.72
turret.cyl('paint', 0.4, 0.2, T((cx, cy, TZ1 + 0.1)), 32)
turret.cyl('paint', 0.32, 0.06, T((cx, cy, TZ1 + 0.23)), 28)
for k in range(7):
    a = k * math.tau / 7 + 0.3
    turret.box('paint', (0.1, 0.16, 0.1), T((cx + 0.38 * math.cos(a), cy + 0.38 * math.sin(a), TZ1 + 0.13), (0, 0, a)))
    turret.box('glass', (0.02, 0.12, 0.05), T((cx + 0.435 * math.cos(a), cy + 0.435 * math.sin(a), TZ1 + 0.13), (0, 0, a)))
turret.box('paint', (0.26, 0.16, 0.22), T((cx + 0.1, cy - 0.38, TZ1 + 0.36)))
turret.cyl('dark', 0.028, 1.0, T((cx + 0.7, cy - 0.38, TZ1 + 0.4), X_AX), 12)
turret.cyl('dark', 0.045, 0.2, T((cx + 0.3, cy - 0.38, TZ1 + 0.4), X_AX), 12)
turret.cyl('paint', 0.32, 0.05, T((-0.45, -0.7, TZ1 + 0.025)), 28)
turret.box('paint', (0.46, 0.38, 0.32), T((1.0, 0.95, TZ1 + 0.16)))
turret.box('paint', (0.52, 0.44, 0.04), T((1.04, 0.95, TZ1 + 0.34)))
turret.box('glass', (0.02, 0.28, 0.16), T((1.235, 0.95, TZ1 + 0.15)))
# Antennas, lifting eyes, wind sensor
for (ax, ay, h) in ((-1.9, 0.95, 2.0), (-1.9, -0.95, 1.6)):
    turret.cyl('dark', 0.055, 0.1, T((ax, ay, TZ1 + 0.05)), 16)
    turret.cyl('dark', 0.01, h, T((ax, ay, TZ1 + 0.1 + h / 2)), 8, r2=0.004)
turret.rod('dark', (-1.5, 0.0, TZ1), (-1.5, 0.0, TZ1 + 0.4), 0.02)
turret.cyl('paint', 0.055, 0.08, T((-1.5, 0.0, TZ1 + 0.44)), 16)
for p in ((1.2, 1.25), (1.2, -1.25), (-1.9, 0.6), (-1.9, -0.6)):
    turret.tube('dark', [(p[0] - 0.07, p[1], TZ1), (p[0], p[1], TZ1 + 0.09), (p[0] + 0.07, p[1], TZ1)], 0.02)
# Bustle stowage box and tarp roll
turret.box('paint', (0.5, 2.0, 0.5), T((-2.62, 0, TZ0 + 0.38)))
turret.box('dark', (0.52, 2.02, 0.03), T((-2.62, 0, TZ0 + 0.55)))
turret.cyl('canvas', 0.17, 1.9, T((-2.62, 0, TZ0 + 0.8), Y_AX), 22)
for y in (-0.6, 0.6):
    turret.cyl('dark', 0.178, 0.05, T((-2.62, y, TZ0 + 0.8), Y_AX), 22)
# Red unit band around the turret
turret.tube('accent', [(x, y, TZ0 + 0.06) for x, y in TB], 0.02, closed=True, bezier=False)

# ---------------------------------------------------------------------------
# CANNON_Mk4 140mm siege gun (pitch group)
# ---------------------------------------------------------------------------
gun.box('paint', (0.5, 1.3, 0.74), T((2.18, 0, GZ)))
gun.box('paint', (0.16, 1.05, 0.6), T((2.48, 0, GZ)))
gun.cyl('gun', 0.22, 0.5, T((2.78, 0, GZ), X_AX), 32)
gun.cyl('gun', 0.115, 4.9, T((5.25, 0, GZ), X_AX), 32, r2=0.1)
# Hydro-pneumatic recoil cylinders alongside the breech end
for dy in (-0.24, 0.24):
    gun.cyl('hydro', 0.085, 1.5, T((3.6, dy, GZ + 0.04), X_AX), 24)
    gun.cyl('gun', 0.1, 0.12, T((2.98, dy, GZ + 0.04), X_AX), 24)
    gun.cyl('gun', 0.1, 0.08, T((4.36, dy, GZ + 0.04), X_AX), 24)
    gun.beam('gun', (4.36, dy, GZ + 0.04), (4.36, dy * 0.4, GZ), 0.08, 0.06)
# Induction rails along the barrel with clamps
for dy in (-0.16, 0.16):
    gun.box('dark', (3.0, 0.035, 0.06), T((6.0, dy, GZ + 0.06)))
for x in (4.6, 5.6, 6.6, 7.4):
    gun.cyl('gun', 0.125, 0.06, T((x, 0, GZ), X_AX), 28)
    gun.box('gun', (0.06, 0.36, 0.08), T((x, 0, GZ + 0.04)))
gun.cyl('accent', 0.118, 0.14, T((4.2, 0, GZ), X_AX), 32)
# Bore evacuator
gun.cyl('gun', 0.115, 0.1, T((3.95, 0, GZ), X_AX), 32, r2=0.18)
gun.cyl('gun', 0.18, 0.15, T((4.07, 0, GZ), X_AX), 32)
# Heavy multi-baffle muzzle brake
gun.cyl('gun', 0.17, 0.55, T((7.95, 0, GZ), X_AX), 32)
for x in (7.8, 8.08):
    gun.box('dark', (0.13, 0.36, 0.2), T((x, 0, GZ)))
gun.cyl('gun', 0.18, 0.05, T((7.67, 0, GZ), X_AX), 32)
gun.cyl('gun', 0.18, 0.05, T((8.23, 0, GZ), X_AX), 32)
gun.cyl('rubber', 0.09, 0.02, T((8.26, 0, GZ), X_AX), 24)
gun.cyl('dark', 0.032, 0.4, T((2.6, 0.42, GZ - 0.12), X_AX), 12)

# ---------------------------------------------------------------------------
# Build + stage
# ---------------------------------------------------------------------------
objs = [hull.build(HULL_P), turret.build(TURRET_P), gun.build(GUN_P)]
for s in (1, -1):
    objs.append(running[s].build(HULL_P))
    objs.append(tracks[s].build(HULL_P, bevel=0.008))

cams = tk.setup_stage(scene, {
    'front34': ((14.5, -12.0, 6.6), (0.9, 0, 1.4), 45),
    'rear34': ((-13.5, 11.0, 7.4), (-0.6, 0, 1.4), 45),
    'iso': ((15.5, -15.5, 18.0), (0.6, 0, 0.9), 55),
})
tk.save_and_render(scene, cams, OUT, 'tank_armor.blend', objs)
