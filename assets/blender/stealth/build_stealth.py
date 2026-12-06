"""BATTLE TANK - STEALTH "Phantom" optical-camouflage hunter, Blender build script.

Loadout (public/src/game/vehicles/tanks.js): CANNON_Mk3 · CH2 · F2 · E4 · A_STEALTH + [CLOAK]
  CANNON_Mk3         130mm gun in a long faceted octagonal shroud (sniper), coaxial MG
  CH2        chevron tracks + hydro-shocks, hidden behind full-length faceted skirts
  F2         low tubular front bull-bar
  E4         recessed gas-turbine nacelle with a shielded, faintly glowing exhaust slot and intake rotor grille
  A_STEALTH  flat-faceted radar-absorbent carbon skin (no round shapes on hull or turret)
  CLOAK      hexagonal emitter nodes spread over hull and turret
Agreed with the user: Standard footprint but a lower, flatter silhouette; matte charcoal + slate
with faint cyan emitter glow. In game the rig fades via cloned transparent materials.

Axes: +X = front, +Y = left, +Z = up, 1 unit = 1 m.
Run: blender --background --factory-startup --python build_stealth.py -- <out_dir>
"""
import math, os, sys
from mathutils import Vector

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
import tankkit as tk
from tankkit import T, Group

OUT = tk.out_dir()
scene = tk.reset_scene('Tank_Stealth')

CAMO = ((0.015, 0.016, 0.018), (0.035, 0.037, 0.04), (0.11, 0.12, 0.135))  # black / charcoal / slate
tk.MATS.update({
    'paint': tk.make_mat('STL_Skin_RAM', (0.9, 0.9, 0.9), (1.1, 1.1, 1.1), metal=0.15,
                         rough=(0.7, 0.88), wear=0.5, camo=(CAMO, (0.4, 0.62), 0.6),
                         worn=(0.22, 0.23, 0.25), bump=0.2),
    'slate': tk.make_mat('STL_Facet_Slate', (0.1, 0.11, 0.125), (0.13, 0.14, 0.155), metal=0.25,
                         rough=(0.6, 0.8), wear=0.6, dust=0.4, worn=(0.3, 0.31, 0.33)),
    'gun': tk.make_mat('STL_Shroud_Black', (0.018, 0.019, 0.021), (0.03, 0.031, 0.034), metal=0.3,
                       rough=(0.6, 0.8), wear=0.5, dust=0.2, worn=(0.28, 0.28, 0.3)),
    'dark': tk.make_mat('STL_Track_Steel', (0.03, 0.03, 0.031), (0.05, 0.048, 0.046), metal=0.75,
                        rough=(0.45, 0.7), wear=1.0, dust=0.5, worn=(0.4, 0.39, 0.37), nscale=6.0),
    'rubber': tk.make_mat('STL_Rubber', (0.015, 0.015, 0.015), (0.025, 0.025, 0.025), metal=0.0,
                          rough=(0.8, 0.92), wear=0.0, dust=0.8, grime=0.2, bump=0.1),
    'hydro': tk.make_mat('STL_HydroShock', (0.06, 0.08, 0.1), (0.08, 0.1, 0.12), metal=0.55,
                         rough=(0.3, 0.5), wear=0.7, dust=0.5),
    'accent': tk.make_mat('STL_Accent_Slate', (0.2, 0.23, 0.27), (0.26, 0.29, 0.33), metal=0.2,
                          rough=(0.5, 0.65), wear=0.7, dust=0.2, worn=(0.35, 0.35, 0.37)),
    'glow': tk.simple_mat('STL_Glow_Cyan', (0.3, 0.75, 0.85), 0.25),
    'glass': tk.simple_mat('STL_Optic_Glass', (0.01, 0.02, 0.03), 0.04, 0.3),
})

DECK = 1.36
TZ0, TZ1 = 1.42, 1.8
GZ = 1.62
ROOT = tk.empty('Tank_Stealth_Phantom', (0, 0, 0))
HULL_P = tk.empty('Hull_Pivot', (0, 0, 0), ROOT)
TURRET_P = tk.empty('Turret_Pivot', (0, 0, DECK), HULL_P)
GUN_P = tk.empty('Gun_Pivot', (1.6, 0, GZ), TURRET_P)

hull = Group('Hull')
turret = Group('Turret')
gun = Group('Gun_C3')
running = {s: Group(f'RunningGear_{"L" if s > 0 else "R"}') for s in (1, -1)}
tracks = {s: Group(f'Track_{"L" if s > 0 else "R"}') for s in (1, -1)}
X_AX = (0, math.pi / 2, 0)
Y_AX = (math.pi / 2, 0, 0)


def emitter(g, M):
    """CLOAK emitter node: hexagonal bezel with a glowing lens."""
    g.cyl('slate', 0.09, 0.03, M, 6, smooth=False)
    g.cyl('glow', 0.06, 0.012, M @ T((0, 0, 0.018)), 6, smooth=False)


def facet_normal_frame(p, n):
    n = Vector(n).normalized()
    x = Vector((1, 0, 0)) if abs(n.x) < 0.9 else Vector((0, 1, 0))
    x = (x - n * x.dot(n)).normalized()
    return tk.frame(p, x, n)


# ---------------------------------------------------------------------------
# A_STEALTH faceted hull: lower hull + chamfered upper hull loft (all flat facets)
# ---------------------------------------------------------------------------
hull.prism_xz('paint', [(-3.42, 0.5), (2.7, 0.5), (3.55, 1.0), (3.3, 1.14), (-3.36, 1.14)], -1.12, 1.12)
UB = [(3.65, 0.0), (3.1, 1.65), (-3.2, 1.9), (-3.45, 1.4), (-3.45, -1.4), (-3.2, -1.9), (3.1, -1.65)]
UT = [(2.55, 0.0), (2.2, 1.2), (-2.8, 1.38), (-3.1, 1.0), (-3.1, -1.0), (-2.8, -1.38), (2.2, -1.2)]
hull.loft_xy('paint', UB, 1.12, UT, DECK)
# Slate facet seams along the loft edges
for (bx, by), (tx, ty_) in zip(UB, UT):
    hull.rod('slate', (bx, by, 1.12), (tx, ty_, DECK), 0.018, 6)
hull.tube('slate', [(x, y, DECK + 0.004) for x, y in UT], 0.016, closed=True, bezier=False)
hull.tube('slate', [(x, y, 1.12) for x, y in UB], 0.02, closed=True, bezier=False)
# Driver vision slit (no round hatch)
hull.loft_xy('slate', [(1.9, -0.35), (1.9, 0.35), (1.45, 0.45), (1.45, -0.45)], DECK,
             [(1.82, -0.3), (1.82, 0.3), (1.5, 0.38), (1.5, -0.38)], DECK + 0.07)
hull.box('glass', (0.02, 0.5, 0.03), T((1.88, 0, DECK + 0.04), (0, -0.4, 0)))

# Full-length faceted skirts hiding the CH2 running gear
for s in (1, -1):
    for i in range(6):
        x0 = -3.05 + i * 1.05
        hull.box('paint' if i % 2 else 'slate', (1.03, 0.06, 0.62), T((x0 + 0.52, s * 1.98, 0.84), (s * -0.28, 0, 0)))
    hull.box('slate', (6.4, 0.04, 0.05), T((0.1, s * 1.86, 1.13)))

# CLOAK emitter nodes on the hull facets
for s in (1, -1):
    for x in (-2.2, -0.6, 1.0):
        y = s * 1.62
        n = Vector((0, s * 0.24, 0.5)).normalized()
        emitter(hull, facet_normal_frame((x, y, 1.24), n))
    emitter(hull, facet_normal_frame((2.9, s * 0.75, 1.24), (0.4, s * 0.2, 0.8)))
emitter(hull, facet_normal_frame((-2.9, 0, DECK + 0.01), (0, 0, 1)))

# F2 low tubular bull-bar
for z in (0.62, 0.86):
    hull.tube('slate', [(3.2, -1.2, z), (3.62, -1.1, z), (3.76, -0.55, z), (3.76, 0.55, z), (3.62, 1.1, z), (3.2, 1.2, z)], 0.042)
for y in (-0.5, 0.5):
    hull.rod('slate', (3.72, y, 0.55), (3.7, y, 0.95), 0.036)
    hull.rod('slate', (3.7, y, 0.74), (3.15, y, 0.74), 0.032)

# ---------------------------------------------------------------------------
# E4 recessed gas turbine: shielded exhaust slot, intake rotor grille
# ---------------------------------------------------------------------------
hull.loft_xy('slate', [(-3.0, -0.6), (-1.6, -0.6), (-1.6, 0.6), (-3.0, 0.6)], DECK,
             [(-2.92, -0.52), (-1.68, -0.52), (-1.68, 0.52), (-2.92, 0.52)], DECK + 0.05)
for k in range(-3, 4):
    hull.box('dark', (0.02, 0.9, 0.02), T((-2.3 + k * 0.15, 0, DECK + 0.06)))
hull.cyl('dark', 0.35, 0.02, T((-2.3, 0, DECK + 0.06)), 6, smooth=False)
hull.box('dark', (0.06, 1.6, 0.16), T((-3.43, 0, 1.0)))
hull.box('glow', (0.02, 1.4, 0.05), T((-3.47, 0, 1.0)))
for k in range(6):
    hull.box('slate', (0.08, 0.03, 0.18), T((-3.47, -0.7 + k * 0.28, 1.0)))

# ---------------------------------------------------------------------------
# CH2 running gear (mostly hidden behind the skirts)
# ---------------------------------------------------------------------------
WHEEL_X = [-2.3, -1.15, 0.0, 1.15, 2.3]
WZ, WR = 0.42, 0.37
TRACK_Y = 1.45
IDLER = (2.95, 0.66, 0.26)
SPROCKET = (-3.0, 0.66, 0.28)
for s in (1, -1):
    g = running[s]
    ty = s * TRACK_Y
    for x in WHEEL_X:
        for dy in (-0.2, 0.2):
            g.cyl('rubber', WR, 0.13, T((x, ty + dy, WZ), Y_AX), 24)
            g.cyl('paint', WR - 0.07, 0.15, T((x, ty + dy, WZ), Y_AX), 24)
        g.beam('dark', (x, s * 1.13, WZ), (x + 0.36, s * 1.13, WZ + 0.2), 0.12, 0.1)
    for x in (WHEEL_X[0], WHEEL_X[-1]):
        g.rod('hydro', (x + 0.28, s * 1.75, 1.0), (x + 0.06, s * 1.75, WZ + 0.05), 0.045, 12)
    for x in (-1.15, 1.15):
        g.cyl('rubber', 0.065, 0.55, T((x, ty, 0.86), Y_AX), 14)
    ix, iz, ir = IDLER
    for dy in (-0.2, 0.2):
        g.cyl('paint', ir, 0.11, T((ix, ty + dy, iz), Y_AX), 22)
    sx, sz, sr = SPROCKET
    for dy in (-0.21, 0.21):
        g.cyl('dark', sr - 0.03, 0.08, T((sx, ty + dy, sz), Y_AX), 22)
        for k in range(10):
            a = k * math.tau / 10
            g.box('dark', (0.07, 0.08, 0.1), T((sx + sr * math.cos(a), ty + dy, sz + sr * math.sin(a)), (0, -a, 0)))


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
# Faceted low turret
# ---------------------------------------------------------------------------
TB = [(1.85, 0.0), (1.2, 1.15), (-1.3, 1.3), (-2.0, 0.75), (-2.0, -0.75), (-1.3, -1.3), (1.2, -1.15)]
TT = [(1.25, 0.0), (0.8, 0.75), (-1.1, 0.85), (-1.6, 0.5), (-1.6, -0.5), (-1.1, -0.85), (0.8, -0.75)]
turret.loft_xy('slate', [(x * 0.62, y * 0.62) for x, y in TB], DECK + 0.005, [(x * 0.62, y * 0.62) for x, y in TB], TZ0)
turret.loft_xy('paint', TB, TZ0, TT, TZ1)
for (bx, by), (tx, ty_) in zip(TB, TT):
    turret.rod('slate', (bx, by, TZ0), (tx, ty_, TZ1), 0.016, 6)
turret.tube('slate', [(x, y, TZ1 + 0.004) for x, y in TT], 0.014, closed=True, bezier=False)
# Faceted sight block and commander periscope (flat-sided)
turret.loft_xy('slate', [(0.75, -0.75), (0.95, -0.6), (0.6, -0.4), (0.4, -0.55)], TZ1 - 0.02,
               [(0.7, -0.7), (0.85, -0.6), (0.6, -0.45), (0.45, -0.55)], TZ1 + 0.14)
turret.box('glass', (0.02, 0.14, 0.06), T((0.9, -0.6, TZ1 + 0.07), (0, 0, 0.6)))
turret.cyl('slate', 0.22, 0.1, T((-0.5, 0.45, TZ1 + 0.05)), 6, smooth=False)
turret.cyl('glass', 0.1, 0.02, T((-0.5, 0.45, TZ1 + 0.11)), 6, smooth=False)
# CLOAK emitter nodes on the turret
for s in (1, -1):
    emitter(turret, facet_normal_frame((-0.2, s * 1.03, 1.62), (0, s * 0.45, 0.4)))
    emitter(turret, facet_normal_frame((-1.6, s * 0.6, TZ1 + 0.005), (0, 0, 1)))
turret.cyl('dark', 0.008, 1.2, T((-1.4, 0.0, TZ1 + 0.6)), 6, r2=0.004)

# ---------------------------------------------------------------------------
# CANNON_Mk3 130mm gun in a long faceted octagonal shroud (pitch group)
# ---------------------------------------------------------------------------
gun.loft_xy('slate', [(1.45, -0.42), (1.45, 0.42), (2.05, 0.3), (2.05, -0.3)], GZ - 0.26,
            [(1.45, -0.36), (1.45, 0.36), (2.0, 0.24), (2.0, -0.24)], GZ + 0.24)
gun.cyl('gun', 0.15, 5.6, T((4.85, 0, GZ), X_AX), 8, smooth=False)
for x in (2.6, 4.0, 5.4, 6.8):
    gun.cyl('slate', 0.158, 0.05, T((x, 0, GZ), X_AX), 8, smooth=False)
gun.cyl('gun', 0.17, 0.4, T((7.85, 0, GZ), X_AX), 8, smooth=False)
gun.cyl('dark', 0.07, 0.02, T((8.06, 0, GZ), X_AX), 8, smooth=False)
gun.box('slate', (0.4, 0.08, 0.06), T((2.25, 0.27, GZ - 0.1)))
gun.cyl('dark', 0.025, 0.4, T((2.45, 0.27, GZ - 0.1), X_AX), 8)

# ---------------------------------------------------------------------------
# Build + stage
# ---------------------------------------------------------------------------
objs = [hull.build(HULL_P), turret.build(TURRET_P), gun.build(GUN_P)]
for s in (1, -1):
    objs.append(running[s].build(HULL_P))
    objs.append(tracks[s].build(HULL_P, bevel=0.008))

cams = tk.setup_stage(scene, {
    'front34': ((12.0, -9.8, 5.0), (0.8, 0, 1.1), 45),
    'rear34': ((-11.5, 9.4, 5.6), (-0.4, 0, 1.1), 45),
    'iso': ((13.5, -13.5, 15.5), (0.6, 0, 0.8), 55),
})
tk.save_and_render(scene, cams, OUT, 'tank_stealth.blend', objs)
