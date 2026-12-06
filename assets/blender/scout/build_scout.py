"""BATTLE TANK - SCOUT "Viper" recon light tank, Blender build script.

Loadout (public/src/game/vehicles/tanks.js): AUTOCANNON · CH_SCOUT · F1 · E3 · A0
  AUTOCANNON  30mm rapid-fire gun: perforated muzzle brake, cooling sleeve, turret-side ammo box
  CH_SCOUT    ultra-light high-speed suspension: 4 large lightened road wheels,
              outboard coil springs, rubber-padded tracks, no return rollers
  F1          welded monocoque hull with front tow shackles
  E3          V12 twin-intercooler deck, 4 vertical exhaust stacks, rear auxiliary fuel drums
  A0          unarmoured thin riveted skin (no appliqué, skirts or ERA)
Role extras: 26 m recon optics mast and 28 m radio relay antenna.

Axes: +X = front, +Y = left, +Z = up, 1 unit = 1 m.
Run: blender --background --factory-startup --python build_scout.py -- <out_dir>
"""
import math, os, sys
from mathutils import Vector

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
import tankkit as tk
from tankkit import T, Group

OUT = tk.out_dir()
scene = tk.reset_scene('Tank_Scout')

CAMO = ((0.022, 0.038, 0.014), (0.062, 0.078, 0.022), (0.085, 0.06, 0.03))
tk.MATS.update({
    'paint': tk.make_mat('SCT_Paint_Camo', (0.8, 0.8, 0.78), (1.12, 1.12, 1.06), metal=0.15,
                         rough=(0.55, 0.8), wear=0.7, camo=(CAMO, (0.42, 0.6), 0.85),
                         worn=(0.3, 0.29, 0.27)),
    'gun': tk.make_mat('SCT_Gun_Olive', (0.045, 0.055, 0.02), (0.065, 0.075, 0.03), metal=0.3,
                       wear=0.5, dust=0.2),
    'dark': tk.make_mat('SCT_Track_Steel', (0.035, 0.035, 0.036), (0.06, 0.058, 0.055), metal=0.75,
                        rough=(0.45, 0.7), wear=1.0, dust=0.45, worn=(0.42, 0.41, 0.39), nscale=6.0),
    'rubber': tk.make_mat('SCT_Rubber', (0.018, 0.018, 0.018), (0.03, 0.03, 0.03), metal=0.0,
                          rough=(0.8, 0.92), wear=0.0, dust=0.8, grime=0.2, bump=0.1),
    'exhaust': tk.make_mat('SCT_Exhaust_Burnt', (0.06, 0.045, 0.035), (0.11, 0.075, 0.05), metal=0.5,
                           rough=(0.6, 0.85), wear=0.4, dust=0.2, worn=(0.2, 0.12, 0.07)),
    'canvas': tk.make_mat('SCT_Canvas', (0.075, 0.07, 0.04), (0.1, 0.095, 0.055), metal=0.0,
                          rough=(0.85, 0.95), wear=0.0, dust=0.3, bump=0.4, nscale=6.0),
    'drum': tk.make_mat('SCT_FuelDrum', (0.04, 0.05, 0.018), (0.055, 0.062, 0.025), metal=0.3,
                        rough=(0.5, 0.75), wear=1.0, dust=0.5, worn=(0.12, 0.06, 0.03)),
    'accent': tk.make_mat('SCT_Accent_Viper', (0.22, 0.07, 0.015), (0.28, 0.09, 0.02), metal=0.1,
                          rough=(0.5, 0.65), wear=0.9, dust=0.2),
    'glass': tk.simple_mat('SCT_Optic_Glass', (0.01, 0.02, 0.03), 0.04, 0.3),
    'lamp': tk.simple_mat('SCT_Lamp_Glass', (0.55, 0.53, 0.45), 0.08),
    'taillight': tk.simple_mat('SCT_TailLight', (0.25, 0.03, 0.02), 0.15),
})

ROOT = tk.empty('Tank_Scout_Viper', (0, 0, 0))
HULL_P = tk.empty('Hull_Pivot', (0, 0, 0), ROOT)
TURRET_P = tk.empty('Turret_Pivot', (0, 0, 1.36), HULL_P)
GZ = 1.68
GUN_P = tk.empty('Gun_Pivot', (1.15, 0, GZ), TURRET_P)

hull = Group('Hull')
turret = Group('Turret')
gun = Group('Gun_Autocannon')
running = {s: Group(f'RunningGear_{"L" if s > 0 else "R"}') for s in (1, -1)}
tracks = {s: Group(f'Track_{"L" if s > 0 else "R"}') for s in (1, -1)}
X_AX = (0, math.pi / 2, 0)
Y_AX = (math.pi / 2, 0, 0)

# ---------------------------------------------------------------------------
# F1 welded monocoque / A0 thin skin hull
# ---------------------------------------------------------------------------
DECK = 1.36
# Lower hull stays inside the upper hull volume (coplanar faces break Cycles AO / bevel shading)
hull.prism_xz('paint', [(-2.72, 0.42), (2.3, 0.42), (2.95, 0.88), (2.72, 1.03), (-2.66, 1.03)], -0.82, 0.82)
hull.prism_xz('paint', [(-2.75, 1.0), (2.85, 1.0), (1.95, DECK), (-2.65, DECK)], -1.45, 1.45)
for s in (1, -1):
    hull.box('paint', (0.45, 0.52, 0.03), T((2.98, s * 1.12, 0.94), (0, 0.32, 0)))
    hull.box('rubber', (0.035, 0.5, 0.28), T((-2.78, s * 1.12, 0.86)))
# Weld seams (F1 monocoque)
hull.rod('paint', (1.95, -1.45, DECK + 0.005), (1.95, 1.45, DECK + 0.005), 0.018)
hull.rod('paint', (2.95, -0.82, 0.88), (2.95, 0.82, 0.88), 0.018)
hull.rod('paint', (2.3, -0.82, 0.42), (2.3, 0.82, 0.42), 0.016)
# A0 skin: riveted panel seams along the sponsons and deck access panels
for s in (1, -1):
    x = -2.5
    while x < 1.85:
        hull.cyl('paint', 0.016, 0.014, T((x, s * 1.41, DECK + 0.006)), 8)
        hull.cyl('paint', 0.016, 0.014, T((x, s * 1.455, 1.18), Y_AX), 8)
        x += 0.28
for x0, x1 in ((-0.95, 0.45), (0.55, 1.75)):
    for y in (-0.7, 0.7):
        hull.box('paint', (x1 - x0, 0.03, 0.012), T(((x0 + x1) / 2, y, DECK + 0.006)))
    hull.box('paint', (0.03, 1.4, 0.012), T((x0, 0, DECK + 0.006)))

# Driver hatch and vision blocks
hull.cyl('paint', 0.25, 0.05, T((1.55, 0.38, DECK + 0.025)), 24)
hull.box('dark', (0.08, 0.14, 0.04), T((1.33, 0.38, DECK + 0.05)))
for dy in (0.18, 0.38, 0.58):
    hull.box('paint', (0.1, 0.14, 0.09), T((1.82, dy, DECK + 0.03), (0, -0.3, 0)))
    hull.box('glass', (0.02, 0.11, 0.05), T((1.87, dy, DECK + 0.05), (0, -0.3, 0)))

# Headlights with brush guards
for s in (1, -1):
    hp = Vector((2.02, s * 1.22, DECK + 0.08))
    hull.box('paint', (0.1, 0.08, 0.08), T(hp - Vector((0.04, 0, 0.06))))
    hull.cyl('paint', 0.07, 0.13, T(hp, X_AX), 18)
    hull.cyl('lamp', 0.058, 0.02, T(hp + Vector((0.066, 0, 0)), X_AX), 18)
    hull.tube('dark', [(1.98, s * 1.11, DECK), (2.14, s * 1.13, DECK + 0.14), (2.14, s * 1.31, DECK + 0.14),
                       (1.98, s * 1.33, DECK)], 0.01)

# F1 front tow shackles with brackets
for s in (1, -1):
    hull.box('paint', (0.1, 0.2, 0.13), T((2.82, s * 0.5, 0.82), (0, 0.6, 0)))
    hull.tube('dark', [(2.93 + 0.085 * math.cos(a), s * 0.5, 0.76 + 0.085 * math.sin(a))
                       for a in [i * math.pi / 4 for i in range(8)]], 0.022, closed=True)

# Tow cable along the left sponson with eyes and clamps
cable = [(x, 1.47, 1.17 + 0.01 * math.sin(x * 9)) for x in [-2.2 + i * 0.25 for i in range(16)]]
hull.tube('dark', cable, 0.022, res=4)
for x in (-2.32, 1.62):
    hull.tube('dark', [(x + 0.09 * math.cos(a), 1.47, 1.17 + 0.06 * math.sin(a)) for a in [i * math.pi / 4 for i in range(8)]],
              0.016, closed=True)
for x in (-1.4, -0.2, 1.0):
    hull.box('paint', (0.05, 0.05, 0.08), T((x, 1.46, 1.17)))

# Jerry cans on the right rear fender
for i, x in enumerate((-1.62, -1.98)):
    hull.box('drum', (0.32, 0.16, 0.42), T((x, -1.27, DECK + 0.21)))
    hull.box('drum', (0.06, 0.1, 0.04), T((x + 0.1, -1.27, DECK + 0.44)))
    hull.box('dark', (0.36, 0.2, 0.025), T((x, -1.27, DECK + 0.28)))

# ---------------------------------------------------------------------------
# E3 V12 twin-intercooler deck, quad exhaust stacks, auxiliary fuel drums
# ---------------------------------------------------------------------------
hull.loft_xy('paint', [(-2.58, -0.85), (-1.12, -0.85), (-1.12, 0.85), (-2.58, 0.85)], DECK,
             [(-2.52, -0.8), (-1.18, -0.8), (-1.18, 0.8), (-2.52, 0.8)], DECK + 0.06)
for s in (1, -1):
    cy = s * 0.4
    hull.cyl('dark', 0.26, 0.02, T((-1.85, cy, DECK + 0.06)), 28)
    for x in (-2.42, -1.28):
        hull.box('paint', (0.05, 0.66, 0.05), T((x, cy, DECK + 0.085)))
    for y in (cy - 0.31, cy + 0.31):
        hull.box('paint', (1.19, 0.04, 0.05), T((-1.85, y, DECK + 0.085)))
    for i in range(9):
        hull.box('dark', (0.06, 0.58, 0.015), T((-2.33 + i * 0.12, cy, DECK + 0.09), (0, 0.5, 0)))
for s in (1, -1):
    hull.box('exhaust', (0.3, 0.42, 0.12), T((-2.38, s * 1.13, DECK + 0.06)))
    for y in (s * 0.98, s * 1.28):
        hull.cyl('exhaust', 0.055, 0.72, T((-2.38, y, DECK + 0.46)), 18)
        hull.cyl('paint', 0.072, 0.32, T((-2.38, y, DECK + 0.42)), 18)
        hull.cyl('dark', 0.075, 0.02, T((-2.38, y, DECK + 0.26)), 18)
        hull.cyl('dark', 0.075, 0.02, T((-2.38, y, DECK + 0.58)), 18)
        hull.box('exhaust', (0.13, 0.12, 0.012), T((-2.42, y, DECK + 0.84), (0, -0.55, 0)))
# Rear plate details: grille, tail lights, tow pintle
hull.box('paint', (0.04, 1.2, 0.35), T((-2.73, 0, 0.74)))
for i in range(4):
    hull.box('dark', (0.025, 1.08, 0.03), T((-2.76, 0, 0.62 + i * 0.08)))
for s in (1, -1):
    hull.box('paint', (0.07, 0.17, 0.1), T((-2.77, s * 1.3, 1.22)))
    hull.box('taillight', (0.02, 0.13, 0.06), T((-2.81, s * 1.3, 1.22)))
hull.box('dark', (0.16, 0.16, 0.14), T((-2.8, 0, 0.52)))
hull.tube('dark', [(-2.86, 0, 0.58), (-2.98, 0, 0.52), (-2.92, 0, 0.44)], 0.028)
# Auxiliary fuel drums on a rear rack
for y in (-0.62, 0.62):
    hull.beam('dark', (-2.7, y, 0.92), (-3.32, y, 0.92), 0.06, 0.05)
    hull.beam('dark', (-2.7, y, 1.2), (-3.32, y, 0.92), 0.04, 0.04)
hull.beam('dark', (-3.32, -0.9, 0.92), (-3.32, 0.9, 0.92), 0.05, 0.05)
for s in (1, -1):
    dy = s * 0.46
    hull.cyl('drum', 0.27, 0.82, T((-3.03, dy, 1.2), Y_AX), 32)
    for off in (-0.2, 0.2):
        hull.cyl('drum', 0.282, 0.035, T((-3.03, dy + off, 1.2), Y_AX), 32)
    hull.cyl('dark', 0.035, 0.03, T((-3.03, dy + s * 0.42, 1.38), Y_AX), 12)
    hull.tube('dark', [(-3.03 + 0.285 * math.cos(a), dy - s * 0.3, 1.2 + 0.285 * math.sin(a))
                       for a in [i * math.tau / 16 for i in range(16)]], 0.012, closed=True, bezier=False)

# ---------------------------------------------------------------------------
# CH_SCOUT high-speed running gear
# ---------------------------------------------------------------------------
WHEEL_X = [-1.62, -0.54, 0.54, 1.62]
WZ, WR = 0.45, 0.42
TRACK_Y = 1.12
IDLER = (2.45, 0.62, 0.2)
SPROCKET = (-2.42, 0.64, 0.24)

for s in (1, -1):
    g = running[s]
    ty = s * TRACK_Y
    for x in WHEEL_X:
        for dy in (-0.12, 0.12):
            y = ty + dy
            g.cyl('rubber', WR, 0.1, T((x, y, WZ), Y_AX), 40)
            g.cyl('paint', WR - 0.065, 0.11, T((x, y, WZ), Y_AX), 40)
            for k in range(6):
                a = k * math.tau / 6
                g.cyl('dark', 0.06, 0.116, T((x + 0.2 * math.cos(a), y, WZ + 0.2 * math.sin(a)), Y_AX), 14)
            g.cyl('paint', 0.1, 0.13, T((x, y, WZ), Y_AX), 18)
        hy = ty + s * 0.19
        g.cyl('dark', 0.075, 0.05, T((x, hy, WZ), Y_AX), 18)
        for k in range(5):
            a = k * math.tau / 5
            g.cyl('dark', 0.013, 0.025, T((x + 0.048 * math.cos(a), hy + s * 0.03, WZ + 0.048 * math.sin(a)), Y_AX), 8)
        g.beam('dark', (x, s * 0.86, WZ), (x + 0.36, s * 0.86, WZ + 0.2), 0.1, 0.08)
        # Outboard coil spring strut (CH_SCOUT signature)
        top = (x + 0.24, s * 1.39, 0.99)
        bot = (x + 0.08, s * 1.39, 0.6)
        g.helix('dark', top, bot, 0.06, 0.012, 6.5)
        g.rod('paint', top, bot, 0.025, 12)
        g.box('paint', (0.16, 0.12, 0.05), T((top[0], s * 1.39, 0.99)))
        g.rod('dark', bot, (x, s * 1.28, WZ), 0.035, 12)
        g.rod('dark', (bot[0], s * 1.39, bot[2] - 0.02), (bot[0], s * 1.39, bot[2] + 0.04), 0.07, 16)

    ix, iz, ir = IDLER
    for dy in (-0.12, 0.12):
        g.cyl('paint', ir, 0.09, T((ix, ty + dy, iz), Y_AX), 28)
    g.cyl('dark', 0.07, 0.36, T((ix, ty, iz), Y_AX), 16)
    g.beam('dark', (ix, s * 0.82, iz), (ix - 0.3, s * 0.82, iz + 0.12), 0.12, 0.1)

    sx, sz, sr = SPROCKET
    for dy in (-0.13, 0.13):
        g.cyl('dark', sr - 0.03, 0.06, T((sx, ty + dy, sz), Y_AX), 28)
        for k in range(10):
            a = k * math.tau / 10
            g.box('dark', (0.06, 0.06, 0.08), T((sx + sr * math.cos(a), ty + dy, sz + sr * math.sin(a)), (0, -a, 0)))
    g.cyl('paint', 0.11, 0.34, T((sx, ty, sz), Y_AX), 20)
    g.cyl('paint', 0.17, 0.16, T((sx, s * 0.9, sz), Y_AX), 20)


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
    """Rubber-padded high-speed link: steel shoe, rubber pad, end connectors, guide horn."""
    g.box('dark', (0.13, 0.46, 0.035), M)
    g.box('rubber', (0.09, 0.36, 0.03), M @ T((0, 0, 0.03)))
    for y in (-0.24, 0.24):
        g.box('dark', (0.06, 0.04, 0.05), M @ T((0.065, y, 0)))
    g.box('dark', (0.07, 0.05, 0.09), M @ T((0, 0, -0.06)))


for s in (1, -1):
    tk.lay_track(tracks[s], track_path(), 0.15, s * TRACK_Y, scout_link)

# ---------------------------------------------------------------------------
# Turret: compact recon turret with optics mast and radio relay
# ---------------------------------------------------------------------------
turret.cyl('paint', 0.85, 0.12, T((0, 0, DECK + 0.03)), 40)
TB = [(1.22, 0.32), (0.75, 0.92), (-0.85, 0.98), (-1.25, 0.65), (-1.25, -0.65), (-0.85, -0.98), (0.75, -0.92), (1.22, -0.32)]
TT = [(-0.05 + (x + 0.05) * 0.86, y * 0.84) for x, y in TB]
T0, T1 = DECK + 0.08, DECK + 0.54
turret.loft_xy('paint', TB, T0, TT, T1)
turret.tube('paint', [(x, y, T1 + 0.004) for x, y in TT], 0.013, closed=True, bezier=False)

# Commander cupola
cx, cy = -0.3, 0.45
turret.cyl('paint', 0.3, 0.15, T((cx, cy, T1 + 0.075)), 28)
turret.cyl('paint', 0.24, 0.05, T((cx, cy, T1 + 0.17)), 24)
turret.box('dark', (0.1, 0.07, 0.05), T((cx - 0.24, cy, T1 + 0.17)))
for k in range(5):
    a = k * math.tau / 5 + 0.4
    turret.box('paint', (0.08, 0.13, 0.08), T((cx + 0.28 * math.cos(a), cy + 0.28 * math.sin(a), T1 + 0.1), (0, 0, a)))
    turret.box('glass', (0.02, 0.1, 0.045), T((cx + 0.325 * math.cos(a), cy + 0.325 * math.sin(a), T1 + 0.1), (0, 0, a)))
# Loader hatch and gunner sight
turret.cyl('paint', 0.23, 0.045, T((-0.25, -0.48, T1 + 0.022)), 24)
turret.box('paint', (0.3, 0.24, 0.2), T((0.62, 0.55, T1 + 0.1)))
turret.box('glass', (0.02, 0.18, 0.1), T((0.775, 0.55, T1 + 0.1)))

# Recon optics mast (26 m sight): telescopic mast with dual-lens sensor head
mx, my = -0.78, -0.5
turret.cyl('paint', 0.09, 0.08, T((mx, my, T1 + 0.04)), 18)
turret.cyl('dark', 0.045, 0.5, T((mx, my, T1 + 0.33)), 14)
turret.cyl('dark', 0.034, 0.42, T((mx, my, T1 + 0.78)), 14)
turret.cyl('dark', 0.05, 0.03, T((mx, my, T1 + 0.58)), 14)
hz = T1 + 1.06
turret.box('paint', (0.26, 0.36, 0.2), T((mx, my, hz)))
turret.box('paint', (0.3, 0.4, 0.03), T((mx + 0.02, my, hz + 0.115)))
for dy in (-0.09, 0.09):
    turret.cyl('dark', 0.06, 0.05, T((mx + 0.145, my + dy, hz), X_AX), 18)
    turret.cyl('glass', 0.048, 0.015, T((mx + 0.172, my + dy, hz), X_AX), 18)
turret.box('dark', (0.08, 0.1, 0.06), T((mx - 0.15, my, hz - 0.03)))

# Radio relay (28 m): tall relay whip with loading coil plus a second whip
for (ax, ay, h) in ((-0.95, 0.62, 2.4), (-1.08, 0.2, 1.6)):
    turret.cyl('paint', 0.06, 0.08, T((ax, ay, T1 + 0.04)), 16)
    turret.cyl('dark', 0.03, 0.18, T((ax, ay, T1 + 0.17)), 12)
    turret.cyl('dark', 0.008, h, T((ax, ay, T1 + 0.26 + h / 2)), 8, r2=0.004)
turret.cyl('dark', 0.022, 0.12, T((-0.95, 0.62, T1 + 0.9)), 12)

# Lifting eyes
for p in ((0.75, 0.68), (0.75, -0.68), (-1.0, 0.45), (-1.0, -0.2)):
    turret.tube('dark', [(p[0] - 0.05, p[1], T1), (p[0], p[1], T1 + 0.07), (p[0] + 0.05, p[1], T1)], 0.015)

# Bustle rack with rolled camouflage net
for z in (T0 + 0.12, T0 + 0.38):
    turret.tube('dark', [(-1.2, 0.62, z), (-1.55, 0.6, z), (-1.55, -0.6, z), (-1.2, -0.62, z)], 0.018, bezier=False)
for y in (-0.6, 0.6):
    turret.rod('dark', (-1.55, y, T0 + 0.1), (-1.55, y, T0 + 0.4), 0.018)
turret.box('dark', (0.36, 1.24, 0.025), T((-1.38, 0, T0 + 0.1)))
turret.cyl('canvas', 0.15, 1.2, T((-1.38, 0, T0 + 0.27), Y_AX), 22)
for y in (-0.4, 0.4):
    turret.cyl('dark', 0.158, 0.04, T((-1.38, y, T0 + 0.27), Y_AX), 22)

# ---------------------------------------------------------------------------
# Ready-round ammunition box on the right turret side, with the feed chute to the gun
turret.box('paint', (0.62, 0.16, 0.3), T((0.1, -1.03, T0 + 0.22)))
turret.box('dark', (0.64, 0.17, 0.03), T((0.1, -1.03, T0 + 0.385)))
for x in (-0.12, 0.32):
    turret.tube('dark', [(x - 0.05, -1.115, T0 + 0.24), (x, -1.14, T0 + 0.27), (x + 0.05, -1.115, T0 + 0.24)], 0.012)
turret.tube('dark', [(0.42, -0.98, T0 + 0.3), (0.72, -0.9, T0 + 0.34), (0.95, -0.62, T0 + 0.3)], 0.035)

# ---------------------------------------------------------------------------
# AUTOCANNON 30mm rapid-fire gun (pitch group): compact mantlet, armoured receiver with a
# spent-case ejection port, cooling sleeve, long thin barrel and a perforated muzzle brake
# ---------------------------------------------------------------------------
gun.box('paint', (0.28, 0.6, 0.34), T((1.22, 0, GZ)))
gun.box('paint', (0.5, 0.26, 0.22), T((1.58, 0, GZ)))
gun.box('dark', (0.16, 0.02, 0.08), T((1.6, 0.135, GZ + 0.02)))      # ejection port
gun.box('dark', (0.12, 0.03, 0.05), T((1.52, -0.14, GZ + 0.04)))     # feed inlet
gun.cyl('gun', 0.065, 0.62, T((2.14, 0, GZ), X_AX), 24)               # cooling sleeve
for x in (1.92, 2.36):
    gun.cyl('dark', 0.072, 0.03, T((x, 0, GZ), X_AX), 24)
gun.cyl('gun', 0.04, 2.2, T((3.55, 0, GZ), X_AX), 20)                 # 30mm barrel
gun.cyl('accent', 0.046, 0.08, T((3.15, 0, GZ), X_AX), 20)
gun.cyl('gun', 0.058, 0.3, T((4.76, 0, GZ), X_AX), 20)                # muzzle brake
for x in (4.68, 4.76, 4.84):
    gun.cyl('dark', 0.02, 0.125, T((x, 0, GZ), Y_AX), 10)             # brake ports
gun.cyl('dark', 0.026, 0.01, T((4.912, 0, GZ), X_AX), 16)             # bore
gun.cyl('dark', 0.025, 0.3, T((1.45, 0.26, GZ - 0.07), X_AX), 12)     # coaxial MG

# ---------------------------------------------------------------------------
# Build + stage
# ---------------------------------------------------------------------------
objs = [hull.build(HULL_P), turret.build(TURRET_P), gun.build(GUN_P)]
for s in (1, -1):
    objs.append(running[s].build(HULL_P))
    objs.append(tracks[s].build(HULL_P, bevel=0.006))

cams = tk.setup_stage(scene, {
    'front34': ((9.5, -7.8, 4.3), (0.5, 0, 0.95), 45),
    'rear34': ((-9.0, 7.2, 5.0), (-0.5, 0, 0.95), 45),
    'iso': ((10.5, -10.5, 12.0), (0.4, 0, 0.6), 55),
}, ground_col=((0.13, 0.125, 0.105), (0.18, 0.17, 0.14)))
tk.save_and_render(scene, cams, OUT, 'tank_scout.blend', objs)
