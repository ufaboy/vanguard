"""BATTLE TANK - SAPPER "Mole" combat minelayer, Blender build script.

Loadout (public/src/game/vehicles/tanks.js): CANNON_Mk1 · CH3 · F3 · E3 · A2 + [MINE_LAYER, DOZER_BLADE]
  CANNON_Mk1   105mm rifled gun in a small turret on top of the superstructure
  CH3          7-roadwheel torsion-bar tracks with return rollers
  F3           reinforced frame: front armour beam, corner gussets
  E3           V12 twin-intercooler deck, 4 vertical exhaust stacks, auxiliary fuel drums
  A2           bolted appliqué plates + bolted side skirts
  MINE_LAYER   large armoured rear dispenser with visible mine racks and a drop chute
  DOZER_BLADE  front hydraulic dozer blade
Distinctive (agreed with the user): boxy raised superstructure, folded engineer crane arm,
big rear mine dispenser; size matches the STANDARD; two-tone blue camouflage.

Axes: +X = front, +Y = left, +Z = up, 1 unit = 1 m.
Run: blender --background --factory-startup --python build_sapper.py -- <out_dir>
"""
import math, os, sys
from mathutils import Vector

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
import tankkit as tk
from tankkit import T, Group

OUT = tk.out_dir()
scene = tk.reset_scene('Tank_Sapper')

# Two-tone blue: navy / steel blue / slate grey
CAMO = ((0.018, 0.032, 0.065), (0.055, 0.095, 0.155), (0.085, 0.095, 0.11))
tk.MATS.update({
    'paint': tk.make_mat('SAP_Paint_BlueCamo', (0.82, 0.82, 0.82), (1.12, 1.12, 1.12), metal=0.2,
                         rough=(0.5, 0.75), wear=0.75, camo=(CAMO, (0.4, 0.6), 0.8),
                         worn=(0.3, 0.3, 0.3)),
    'gun': tk.make_mat('SAP_Gun_Navy', (0.03, 0.045, 0.075), (0.045, 0.06, 0.09), metal=0.35,
                       wear=0.5, dust=0.2),
    'dark': tk.make_mat('SAP_Track_Steel', (0.035, 0.035, 0.036), (0.06, 0.058, 0.055), metal=0.75,
                        rough=(0.45, 0.7), wear=1.0, dust=0.5, worn=(0.42, 0.41, 0.39), nscale=6.0),
    'rubber': tk.make_mat('SAP_Rubber', (0.018, 0.018, 0.018), (0.03, 0.03, 0.03), metal=0.0,
                          rough=(0.8, 0.92), wear=0.0, dust=0.8, grime=0.2, bump=0.1),
    'hydro': tk.make_mat('SAP_Hydraulics', (0.12, 0.12, 0.12), (0.18, 0.18, 0.18), metal=0.85,
                         rough=(0.2, 0.35), wear=0.4, dust=0.3, worn=(0.55, 0.55, 0.55)),
    'exhaust': tk.make_mat('SAP_Exhaust_Burnt', (0.06, 0.045, 0.035), (0.11, 0.075, 0.05), metal=0.5,
                           rough=(0.6, 0.85), wear=0.4, dust=0.2, worn=(0.2, 0.12, 0.07)),
    'drum': tk.make_mat('SAP_FuelDrum', (0.04, 0.05, 0.018), (0.055, 0.062, 0.025), metal=0.3,
                        rough=(0.5, 0.75), wear=1.0, dust=0.5, worn=(0.12, 0.06, 0.03)),
    'mine': tk.make_mat('SAP_Mine_Casing', (0.05, 0.06, 0.03), (0.07, 0.08, 0.04), metal=0.4,
                        rough=(0.45, 0.65), wear=0.6, dust=0.2, worn=(0.3, 0.3, 0.28)),
    'accent': tk.make_mat('SAP_Accent_Yellow', (0.45, 0.3, 0.02), (0.55, 0.38, 0.03), metal=0.1,
                          rough=(0.45, 0.6), wear=0.9, dust=0.3, worn=(0.3, 0.3, 0.3)),
    'glass': tk.simple_mat('SAP_Optic_Glass', (0.01, 0.02, 0.03), 0.04, 0.3),
    'lamp': tk.simple_mat('SAP_Lamp_Glass', (0.55, 0.53, 0.45), 0.08),
    'beacon': tk.simple_mat('SAP_Amber_Lens', (0.55, 0.25, 0.02), 0.15),
    'taillight': tk.simple_mat('SAP_TailLight', (0.25, 0.03, 0.02), 0.15),
})

DECK = 1.55
SUP = 2.32  # superstructure roof
ROOT = tk.empty('Tank_Sapper_Mole', (0, 0, 0))
HULL_P = tk.empty('Hull_Pivot', (0, 0, 0), ROOT)
TURRET_P = tk.empty('Turret_Pivot', (0, 0, SUP), HULL_P)
GZ = 2.58
GUN_P = tk.empty('Gun_Pivot', (0.95, 0, GZ), TURRET_P)

hull = Group('Hull')
turret = Group('Turret')
gun = Group('Gun_C1')
running = {s: Group(f'RunningGear_{"L" if s > 0 else "R"}') for s in (1, -1)}
tracks = {s: Group(f'Track_{"L" if s > 0 else "R"}') for s in (1, -1)}
X_AX = (0, math.pi / 2, 0)
Y_AX = (math.pi / 2, 0, 0)


def bolted_plate(g, size, M, bolts=(3, 2)):
    """A2 appliqué plate: slab plus a grid of bolt heads on its outer face."""
    g.box('paint', size, M)
    nx, ny = bolts
    for i in range(nx):
        for j in range(ny):
            bx = -size[0] / 2 + size[0] * (i + 0.5) / nx
            by = -size[1] / 2 + size[1] * (j + 0.5) / ny
            g.cyl('dark', 0.022, 0.025, M @ T((bx, by, size[2] / 2 + 0.01)), 8)


def hazard_strip(g, M, length, n, w=0.1, h=0.03):
    for i in range(n):
        y = -length / 2 + length * (i + 0.5) / n
        g.box('accent' if i % 2 == 0 else 'dark', (w, length / n, h), M @ T((0, y, 0)))


# ---------------------------------------------------------------------------
# Hull (Standard-sized; lower hull inside the upper volume for clean Cycles AO / bevel)
# ---------------------------------------------------------------------------
hull.prism_xz('paint', [(-3.42, 0.5), (2.7, 0.5), (3.55, 1.05), (3.22, 1.19), (-3.36, 1.19)], -1.12, 1.12)
hull.prism_xz('paint', [(-3.38, 1.16), (3.25, 1.16), (2.35, DECK), (-3.3, DECK)], -1.85, 1.85)
hull.rod('paint', (2.35, -1.85, DECK + 0.005), (2.35, 1.85, DECK + 0.005), 0.022)
for s in (1, -1):
    hull.box('paint', (0.55, 0.78, 0.035), T((3.42, s * 1.45, 1.1), (0, 0.32, 0)))

g0, g1 = Vector((3.25, 0, 1.16)), Vector((2.35, 0, DECK))
gdir = (g1 - g0).normalized()
gnrm = Vector((-gdir.z, 0, gdir.x))
if gnrm.x < 0:
    gnrm = -gnrm
# A2 bolted appliqué plates on the upper glacis
for y in (-0.95, 0.0, 0.95):
    bolted_plate(hull, (0.78, 0.86, 0.06), tk.frame(g0.lerp(g1, 0.5) + gnrm * 0.04 + Vector((0, y, 0)), gdir, gnrm), (3, 3))

# F3 reinforced frame: front armour beam and corner gussets
hull.box('paint', (0.2, 2.3, 0.16), T((3.5, 0, 0.98)))
for y in (-0.75, 0.0, 0.75):
    hull.cyl('dark', 0.03, 0.03, T((3.61, y, 0.98), X_AX), 8)
for s in (1, -1):
    hull.box('paint', (0.3, 0.12, 0.22), T((3.35, s * 1.1, 0.95), (0, 0, s * 0.5)))

# Headlights on the front fenders
for s in (1, -1):
    hp = Vector((2.72, s * 1.45, 1.42))
    hull.box('paint', (0.12, 0.1, 0.12), T(hp - Vector((0.05, 0, 0.08))))
    hull.cyl('paint', 0.085, 0.16, T(hp, X_AX), 20)
    hull.cyl('lamp', 0.07, 0.02, T(hp + Vector((0.08, 0, 0)), X_AX), 20)

# ---------------------------------------------------------------------------
# Boxy raised superstructure (crew cab) with bolted plates, vision blocks, hatches
# ---------------------------------------------------------------------------
SB = [(2.05, -1.05), (2.05, 1.05), (1.75, 1.35), (-1.45, 1.35), (-1.45, -1.35), (1.75, -1.35)]
ST = [(1.45, -0.95), (1.45, 0.95), (1.25, 1.25), (-1.38, 1.25), (-1.38, -1.25), (1.25, -1.25)]
hull.loft_xy('paint', SB, DECK, ST, SUP)
hull.tube('paint', [(x, y, SUP + 0.004) for x, y in ST], 0.016, closed=True, bezier=False)
f0, f1 = Vector((2.05, 0, DECK)), Vector((1.45, 0, SUP))
fdir = (f1 - f0).normalized()
fnrm = Vector((-fdir.z, 0, fdir.x))
if fnrm.x < 0:
    fnrm = -fnrm
for y in (-0.55, 0.55):
    bolted_plate(hull, (0.62, 0.82, 0.06), tk.frame(f0.lerp(f1, 0.45) + fnrm * 0.04 + Vector((0, y, 0)), fdir, fnrm), (2, 3))
for y in (-0.3, 0.0, 0.3):
    p = f0.lerp(f1, 0.88) + fnrm * 0.05
    hull.box('paint', (0.12, 0.2, 0.09), tk.frame((p.x, y, p.z), fdir, fnrm))
    hull.box('glass', (0.02, 0.16, 0.05), tk.frame(Vector((p.x, y, p.z)) + fnrm * 0.06, fdir, fnrm))
for s in (1, -1):
    # Side appliqué plates and crew door
    for x in (0.95, -0.15):
        bolted_plate(hull, (0.95, 0.55, 0.05), tk.frame((x, s * 1.33, 1.95), (1, 0, 0), (0, s, 0.06)), (3, 2))
    hull.box('paint', (0.7, 0.03, 0.62), T((-0.95, s * 1.34, 1.93), (s * 0.05, 0, 0)))
    for z in (1.72, 2.12):
        hull.cyl('dark', 0.03, 0.1, T((-0.6, s * 1.36, z)), 10)
    hull.tube('dark', [(-1.3, s * 1.3, SUP - 0.05), (-1.25, s * 1.3, SUP + 0.06), (1.1, s * 1.2, SUP + 0.06), (1.15, s * 1.2, SUP - 0.05)], 0.016, bezier=False)
# Roof: amber work light, stowage, antenna (all outside the turret sweep)
hull.box('paint', (0.18, 0.18, 0.1), T((-1.25, -1.1, SUP + 0.05)))
hull.cyl('beacon', 0.07, 0.1, T((-1.25, -1.1, SUP + 0.15)), 16)
hull.cyl('dark', 0.05, 0.1, T((-1.25, 1.1, SUP + 0.05)), 16)
hull.cyl('dark', 0.009, 1.9, T((-1.25, 1.1, SUP + 1.05)), 8, r2=0.004)

# ---------------------------------------------------------------------------
# DOZER_BLADE module
# ---------------------------------------------------------------------------
BX = 4.3
blade = []
for i in range(9):
    a = math.radians(-60 + i * 15)
    blade.append((BX + 0.5 - 0.5 * math.cos(a) - 0.3, 0.55 + 0.5 * math.sin(a)))
inner = [(x - 0.08, z) for x, z in reversed(blade)]
hull.prism_xz('paint', blade + inner, -1.9, 1.9)
for y in (-1.85, 1.85):
    hull.prism_xz('paint', blade[:1] + blade[-1:] + [(BX - 0.55, 0.95), (BX - 0.57, 0.13)], y - 0.035, y + 0.035)
for y in (-1.4, -0.7, 0.0, 0.7, 1.4):
    hull.box('paint', (0.18, 0.07, 0.72), T((BX - 0.48, y, 0.55)))
hull.box('dark', (0.11, 3.8, 0.07), T((BX - 0.02, 0, 0.1), (0, 0.4, 0)))
hazard_strip(hull, T((BX - 0.1, 0, 0.98)), 3.6, 10, 0.06, 0.1)
for s in (1, -1):
    hull.beam('paint', (BX - 0.45, s * 0.95, 0.42), (3.0, s * 0.95, 0.66), 0.14, 0.18)
    hull.box('dark', (0.22, 0.22, 0.22), T((3.0, s * 0.95, 0.66)))
    hull.rod('hydro', (3.45, s * 0.55, 1.12), (BX - 0.38, s * 0.55, 0.86), 0.05, 16)
    hull.rod('paint', (3.25, s * 0.55, 1.15), (3.62, s * 0.55, 1.09), 0.075, 16)

# ---------------------------------------------------------------------------
# E3 V12 deck: twin intercoolers, 4 vertical stacks, auxiliary fuel drums
# ---------------------------------------------------------------------------
hull.loft_xy('paint', [(-3.25, -0.95), (-1.5, -0.95), (-1.5, 0.95), (-3.25, 0.95)], DECK,
             [(-3.18, -0.88), (-1.57, -0.88), (-1.57, 0.88), (-3.18, 0.88)], DECK + 0.06)
for s in (1, -1):
    cy = s * 0.44
    hull.cyl('dark', 0.28, 0.02, T((-2.37, cy, DECK + 0.06)), 28)
    for x in (-3.05, -1.7):
        hull.box('paint', (0.05, 0.72, 0.05), T((x, cy, DECK + 0.085)))
    for y in (cy - 0.34, cy + 0.34):
        hull.box('paint', (1.4, 0.04, 0.05), T((-2.37, y, DECK + 0.085)))
    for i in range(10):
        hull.box('dark', (0.06, 0.64, 0.015), T((-2.95 + i * 0.13, cy, DECK + 0.09), (0, 0.5, 0)))
for s in (1, -1):
    hull.box('exhaust', (0.3, 0.42, 0.12), T((-3.02, s * 1.5, DECK + 0.06)))
    for y in (s * 1.34, s * 1.66):
        hull.cyl('exhaust', 0.055, 0.78, T((-3.02, y, DECK + 0.48)), 18)
        hull.cyl('paint', 0.072, 0.34, T((-3.02, y, DECK + 0.44)), 18)
        hull.box('exhaust', (0.13, 0.12, 0.012), T((-3.06, y, DECK + 0.88), (0, -0.55, 0)))
# Two auxiliary fuel drums in tandem on the right fender
for x in (-2.48, -1.78):
    hull.cyl('drum', 0.24, 0.62, T((x, -1.6, DECK + 0.26), X_AX), 28)
    for off in (-0.16, 0.16):
        hull.cyl('drum', 0.25, 0.03, T((x + off, -1.6, DECK + 0.26), X_AX), 28)
    hull.box('dark', (0.04, 0.5, 0.08), T((x, -1.6, DECK + 0.04)))
hull.tube('dark', [(-2.85, -1.85, DECK), (-2.13, -1.86, DECK + 0.52), (-1.42, -1.85, DECK)], 0.012)

# ---------------------------------------------------------------------------
# Folded engineer crane arm on the left fender
# ---------------------------------------------------------------------------
CX, CY = -2.05, 1.58
hull.cyl('paint', 0.24, 0.12, T((CX, CY, DECK + 0.06)), 28)
hull.cyl('dark', 0.2, 0.04, T((CX, CY, DECK + 0.14)), 28)
hull.box('paint', (0.3, 0.26, 0.5), T((CX, CY, DECK + 0.4)))
boom0, boom1 = Vector((CX + 0.1, CY, DECK + 0.6)), Vector((1.75, CY, DECK + 0.52))
hull.beam('paint', tuple(boom0), tuple(boom1), 0.17, 0.2)
hull.beam('paint', tuple(boom1 - Vector((0.6, 0, 0))), tuple(boom1 + Vector((0.45, 0, -0.05))), 0.12, 0.14)
hazard_strip(hull, T((boom1.x + 0.38, CY, boom1.z + 0.06), (0, 0, math.pi / 2)), 0.4, 4, 0.13, 0.02)
hull.rod('hydro', (CX + 0.15, CY, DECK + 0.25), tuple(boom0.lerp(boom1, 0.22) - Vector((0, 0, 0.1))), 0.045, 14)
hull.rod('paint', (CX + 0.12, CY, DECK + 0.22), (CX + 0.5, CY, DECK + 0.38), 0.065, 14)
# Boom rest cradle and hook
hull.box('paint', (0.1, 0.24, 0.48), T((1.6, CY, DECK + 0.24)))
hull.box('dark', (0.16, 0.3, 0.05), T((1.6, CY, DECK + 0.46)))
tip = boom1 + Vector((0.42, 0, -0.08))
hull.rod('dark', tuple(tip), tuple(tip - Vector((0, 0, 0.28))), 0.008, 6)
hull.tube('dark', [(tip.x + 0.05 * math.cos(a), CY, tip.z - 0.34 + 0.05 * math.sin(a)) for a in [i * math.pi / 5 for i in range(8)]], 0.012, bezier=False)

# ---------------------------------------------------------------------------
# MINE_LAYER: armoured rear dispenser with mine racks and drop chute
# ---------------------------------------------------------------------------
MX0, MX1 = -3.42, -4.32
hull.box('paint', (0.9, 2.2, 0.08), T(((MX0 + MX1) / 2, 0, 1.62)))
hull.box('paint', (0.9, 2.2, 0.06), T(((MX0 + MX1) / 2, 0, 0.62)))
for y in (-1.07, 1.07):
    hull.box('paint', (0.9, 0.06, 1.0), T(((MX0 + MX1) / 2, y, 1.12)))
hull.box('paint', (0.06, 2.2, 0.62), T((MX1, 0, 1.3)))
# Open rack bays: two columns of stacked disc mines visible below the rear armour door
for y in (-0.52, 0.52):
    hull.box('dark', (0.82, 0.04, 0.9), T(((MX0 + MX1) / 2, y + 0.42, 1.12)))
    hull.box('dark', (0.82, 0.04, 0.9), T(((MX0 + MX1) / 2, y - 0.42, 1.12)))
    for k in range(4):
        z = 0.72 + k * 0.2
        hull.cyl('mine', 0.3, 0.11, T((MX1 + 0.42, y, z)), 28)
        hull.cyl('accent', 0.305, 0.025, T((MX1 + 0.42, y, z)), 28)
        hull.cyl('dark', 0.07, 0.03, T((MX1 + 0.42, y, z + 0.065)), 14)
hull.box('dark', (0.86, 2.14, 0.03), T(((MX0 + MX1) / 2, 0, 1.0)))
# Drop chute with rails
hull.beam('paint', (MX1 + 0.1, 0, 0.62), (MX1 - 0.4, 0, 0.18), 0.05, 0.9)
for y in (-0.42, 0.42):
    hull.beam('dark', (MX1 + 0.1, y, 0.66), (MX1 - 0.4, y, 0.22), 0.06, 0.08)
hazard_strip(hull, T((MX1 - 0.035, 0, 1.52)), 2.1, 10, 0.02, 0.12)
for s in (1, -1):
    hull.box('taillight', (0.02, 0.14, 0.07), T((MX1 - 0.04, s * 0.95, 1.3)))
    hull.box('beacon', (0.02, 0.14, 0.07), T((MX1 - 0.04, s * 0.95, 1.18)))
    hull.beam('dark', (MX0, s * 0.8, 0.62), (MX0 + 0.25, s * 0.8, 0.85), 0.1, 0.1)

# ---------------------------------------------------------------------------
# CH3 7-wheel torsion-bar running gear + A2 bolted side skirts
# ---------------------------------------------------------------------------
WHEEL_X = [-2.55 + i * 0.85 for i in range(7)]
WZ, WR = 0.44, 0.36
TRACK_Y = 1.45
IDLER = (3.05, 0.74, 0.28)
SPROCKET = (-3.1, 0.76, 0.3)

for s in (1, -1):
    g = running[s]
    ty = s * TRACK_Y
    for x in WHEEL_X:
        for dy in (-0.2, 0.2):
            g.cyl('rubber', WR, 0.13, T((x, ty + dy, WZ), Y_AX), 32)
            g.cyl('paint', WR - 0.065, 0.15, T((x, ty + dy, WZ), Y_AX), 32)
            g.cyl('dark', 0.12, 0.17, T((x, ty + dy, WZ), Y_AX), 18)
        g.cyl('dark', 0.095, 0.06, T((x, ty + s * 0.29, WZ), Y_AX), 18)
        g.beam('dark', (x, s * 1.14, WZ), (x + 0.38, s * 1.14, WZ + 0.24), 0.13, 0.1)
    for x in (-2.1, -0.7, 0.7, 2.1):
        g.cyl('rubber', 0.075, 0.55, T((x, ty, 0.97), Y_AX), 18)
        g.cyl('dark', 0.04, 0.3, T((x, s * 1.15, 0.97), Y_AX), 12)
    ix, iz, ir = IDLER
    for dy in (-0.2, 0.2):
        g.cyl('paint', ir, 0.11, T((ix, ty + dy, iz), Y_AX), 30)
    g.cyl('dark', 0.09, 0.56, T((ix, ty, iz), Y_AX), 18)
    sx, sz, sr = SPROCKET
    for dy in (-0.21, 0.21):
        g.cyl('dark', sr - 0.03, 0.08, T((sx, ty + dy, sz), Y_AX), 30)
        for k in range(12):
            a = k * math.tau / 12
            g.box('dark', (0.07, 0.08, 0.1), T((sx + sr * math.cos(a), ty + dy, sz + sr * math.sin(a)), (0, -a, 0)))
    g.cyl('paint', 0.14, 0.5, T((sx, ty, sz), Y_AX), 22)
    g.cyl('paint', 0.2, 0.2, T((sx, s * 1.22, sz), Y_AX), 22)
    # A2 bolted skirts (cover the top half of the wheels)
    ys = s * 1.9
    for i in range(6):
        x = -2.9 + i * 1.0
        hull.box('paint', (0.97, 0.04, 0.44), T((x + 0.5, ys, 0.96)))
        for bx in (x + 0.15, x + 0.5, x + 0.85):
            for bz in (0.82, 1.1):
                hull.cyl('dark', 0.022, 0.03, T((bx, ys + s * 0.025, bz), Y_AX), 8)
    hull.box('rubber', (6.0, 0.025, 0.1), T((0.1, ys, 0.7)))
    hull.box('paint', (6.1, 0.1, 0.05), T((0.1, s * 1.86, 1.17)))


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
# Small roof turret
# ---------------------------------------------------------------------------
turret.cyl('paint', 0.78, 0.1, T((0, 0, SUP + 0.04)), 40)
TB = [(1.0, 0.3), (0.6, 0.75), (-0.75, 0.8), (-1.0, 0.5), (-1.0, -0.5), (-0.75, -0.8), (0.6, -0.75), (1.0, -0.3)]
TT = [(-0.05 + (x + 0.05) * 0.86, y * 0.84) for x, y in TB]
T0, T1 = SUP + 0.08, SUP + 0.48
turret.loft_xy('paint', TB, T0, TT, T1)
turret.tube('paint', [(x, y, T1 + 0.004) for x, y in TT], 0.012, closed=True, bezier=False)
turret.cyl('paint', 0.26, 0.13, T((-0.3, 0.32, T1 + 0.065)), 24)
turret.cyl('paint', 0.2, 0.04, T((-0.3, 0.32, T1 + 0.15)), 22)
for k in range(5):
    a = k * math.tau / 5 + 0.4
    turret.box('glass', (0.02, 0.09, 0.04), T((-0.3 + 0.27 * math.cos(a), 0.32 + 0.27 * math.sin(a), T1 + 0.08), (0, 0, a)))
turret.box('paint', (0.26, 0.2, 0.16), T((0.45, -0.45, T1 + 0.08)))
turret.box('glass', (0.02, 0.14, 0.08), T((0.585, -0.45, T1 + 0.08)))
turret.cyl('dark', 0.04, 0.08, T((-0.75, -0.3, T1 + 0.04)), 12)
turret.cyl('dark', 0.008, 1.4, T((-0.75, -0.3, T1 + 0.78)), 8, r2=0.004)
for s in (1, -1):
    turret.box('paint', (0.24, 0.26, 0.12), T((0.55, s * 0.72, T0 + 0.22)))
    for k in range(2):
        turret.rod('paint', (0.5 + k * 0.08, s * (0.78 + k * 0.03), T0 + 0.26), (0.72 + k * 0.08, s * (0.9 + k * 0.03), T0 + 0.42), 0.04, 14)

# ---------------------------------------------------------------------------
# CANNON_Mk1 105mm rifled gun (pitch group)
# ---------------------------------------------------------------------------
gun.box('paint', (0.26, 0.62, 0.34), T((1.0, 0, GZ)))
gun.cyl('gun', 0.11, 0.3, T((1.25, 0, GZ), X_AX), 24)
gun.cyl('gun', 0.07, 3.75, T((3.15, 0, GZ), X_AX), 28)
gun.cyl('gun', 0.072, 0.08, T((2.6, 0, GZ), X_AX), 28, r2=0.11)
gun.cyl('gun', 0.11, 0.38, T((2.83, 0, GZ), X_AX), 28)
gun.cyl('gun', 0.11, 0.08, T((3.06, 0, GZ), X_AX), 28, r2=0.072)
gun.cyl('accent', 0.074, 0.12, T((1.85, 0, GZ), X_AX), 28)
gun.cyl('gun', 0.078, 0.12, T((5.04, 0, GZ), X_AX), 28)
gun.cyl('rubber', 0.05, 0.02, T((5.11, 0, GZ), X_AX), 20)
gun.cyl('dark', 0.024, 0.28, T((1.2, 0.22, GZ - 0.06), X_AX), 12)

# ---------------------------------------------------------------------------
# Build + stage
# ---------------------------------------------------------------------------
objs = [hull.build(HULL_P), turret.build(TURRET_P), gun.build(GUN_P)]
for s in (1, -1):
    objs.append(running[s].build(HULL_P))
    objs.append(tracks[s].build(HULL_P, bevel=0.008))

cams = tk.setup_stage(scene, {
    'front34': ((12.5, -10.2, 6.0), (0.4, 0, 1.5), 45),
    'rear34': ((-12.0, 9.8, 6.4), (-0.8, 0, 1.4), 45),
    'iso': ((14.0, -14.0, 16.5), (0.2, 0, 1.0), 55),
})
tk.save_and_render(scene, cams, OUT, 'tank_sapper.blend', objs)
