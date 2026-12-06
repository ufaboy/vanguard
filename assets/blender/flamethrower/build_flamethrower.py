"""BATTLE TANK - FLAMETHROWER "Hephaestus" thermal assault tank, Blender build script.

Loadout (public/src/game/vehicles/tanks.js): FLAMETHROWER (Special) · CH3 · F3 · E3 · A3
  FLAMETHROWER  thick tapered flame projector with heat fins, igniter and a glowing pilot-flame ring
  CH3           7-roadwheel heavy torsion tracks with return rollers
  F3            reinforced frame: front armour beam, side frame rails, corner gussets
  E3            V12 twin intercoolers, 4 vertical exhaust stacks, auxiliary fuel drums
  A3            Kontakt-5 ERA bricks (glacis, turret cheeks) + 6 smoke launchers
Agreed with the user: slightly smaller than ARMOR, twin napalm pressure tanks, fuel hoses and
pumps, scorch marks and heat shields; charcoal + burnt crimson with rose (#F43F5E) / orange glow.

Axes: +X = front, +Y = left, +Z = up, 1 unit = 1 m.
Run: blender --background --factory-startup --python build_flamethrower.py -- <out_dir>
"""
import math, os, sys
from mathutils import Vector

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
import tankkit as tk
from tankkit import T, Group

OUT = tk.out_dir()
scene = tk.reset_scene('Tank_Flamethrower')

CAMO = ((0.012, 0.012, 0.013), (0.04, 0.038, 0.038), (0.16, 0.025, 0.02))  # soot / charcoal / burnt crimson
tk.MATS.update({
    'paint': tk.make_mat('FLM_Paint_Charcoal', (0.85, 0.85, 0.85), (1.12, 1.1, 1.1), metal=0.3,
                         rough=(0.5, 0.75), wear=0.8, camo=(CAMO, (0.36, 0.62), 0.7),
                         worn=(0.28, 0.27, 0.26), dust_col=(0.14, 0.12, 0.1)),
    'soot': tk.make_mat('FLM_Soot_Scorched', (0.01, 0.009, 0.009), (0.03, 0.025, 0.022), metal=0.15,
                        rough=(0.75, 0.95), wear=0.3, dust=0.1, grime=0.6, bump=0.45, nscale=5.0,
                        worn=(0.12, 0.06, 0.03)),
    'era': tk.make_mat('FLM_ERA_Blocks', (0.03, 0.029, 0.03), (0.045, 0.043, 0.044), metal=0.25,
                       rough=(0.55, 0.75), wear=0.9, dust=0.4, worn=(0.24, 0.22, 0.21), bump=0.35, nscale=5.0),
    'steel': tk.make_mat('FLM_HeatShield_Steel', (0.14, 0.13, 0.13), (0.2, 0.19, 0.18), metal=0.75,
                         rough=(0.3, 0.5), wear=0.6, dust=0.2, worn=(0.5, 0.45, 0.4)),
    'gun': tk.make_mat('FLM_Projector_Black', (0.02, 0.02, 0.022), (0.035, 0.033, 0.034), metal=0.55,
                       rough=(0.4, 0.6), wear=0.6, dust=0.15, worn=(0.35, 0.25, 0.18)),
    'tank': tk.make_mat('FLM_Napalm_Tank', (0.12, 0.02, 0.025), (0.17, 0.03, 0.035), metal=0.4,
                        rough=(0.35, 0.55), wear=0.8, dust=0.3, worn=(0.3, 0.28, 0.27)),
    'dark': tk.make_mat('FLM_Track_Steel', (0.03, 0.03, 0.031), (0.05, 0.048, 0.046), metal=0.75,
                        rough=(0.45, 0.7), wear=1.0, dust=0.5, worn=(0.4, 0.39, 0.37), nscale=6.0),
    'rubber': tk.make_mat('FLM_Rubber', (0.015, 0.015, 0.015), (0.025, 0.025, 0.025), metal=0.0,
                          rough=(0.8, 0.92), wear=0.0, dust=0.8, grime=0.2, bump=0.1),
    'exhaust': tk.make_mat('FLM_Exhaust_Burnt', (0.05, 0.035, 0.028), (0.09, 0.06, 0.04), metal=0.5,
                           rough=(0.6, 0.85), wear=0.4, dust=0.2, worn=(0.2, 0.12, 0.07)),
    'accent': tk.make_mat('FLM_Accent_Rose', (0.45, 0.04, 0.08), (0.55, 0.05, 0.1), metal=0.1,
                          rough=(0.4, 0.55), wear=0.85, dust=0.2, worn=(0.3, 0.3, 0.3)),
    'glow': tk.simple_mat('FLM_Glow_Pilot', (1.0, 0.45, 0.08), 0.25),
    'glass': tk.simple_mat('FLM_Gauge_Glass', (0.6, 0.6, 0.55), 0.05, 0.0),
    'lamp': tk.simple_mat('FLM_Lamp_Glass', (0.55, 0.53, 0.45), 0.08),
})

DECK = 1.62
ROOT = tk.empty('Tank_Flamethrower_Hephaestus', (0, 0, 0))
HULL_P = tk.empty('Hull_Pivot', (0, 0, 0), ROOT)
TURRET_P = tk.empty('Turret_Pivot', (0, 0, DECK), HULL_P)
GZ = 2.05
GUN_P = tk.empty('Gun_Pivot', (1.7, 0, GZ), TURRET_P)

hull = Group('Hull')
turret = Group('Turret')
gun = Group('Gun_FlameProjector')
running = {s: Group(f'RunningGear_{"L" if s > 0 else "R"}') for s in (1, -1)}
tracks = {s: Group(f'Track_{"L" if s > 0 else "R"}') for s in (1, -1)}
X_AX = (0, math.pi / 2, 0)
Y_AX = (math.pi / 2, 0, 0)


def era_brick(g, M, size):
    g.box('era', size, M)
    g.box('era', (size[0] * 0.86, size[1] * 0.86, 0.02), M @ T((0, 0, size[2] / 2 + 0.01)))
    for dx in (-size[0] * 0.3, size[0] * 0.3):
        g.cyl('dark', 0.017, 0.02, M @ T((dx, 0, size[2] / 2 + 0.024)), 8)


def hazard(g, M, length, n, w, h):
    for i in range(n):
        y = -length / 2 + length * (i + 0.5) / n
        g.box('accent' if i % 2 == 0 else 'soot', (w, length / n, h), M @ T((0, y, 0)))


# ---------------------------------------------------------------------------
# Hull (lower hull inside the upper volume for clean AO / bevel)
# ---------------------------------------------------------------------------
hull.prism_xz('paint', [(-3.85, 0.52), (3.0, 0.52), (3.95, 1.1), (3.6, 1.24), (-3.75, 1.24)], -1.25, 1.25)
hull.prism_xz('paint', [(-3.8, 1.2), (3.7, 1.2), (2.65, DECK), (-3.72, DECK)], -1.95, 1.95)
hull.rod('paint', (2.65, -1.95, DECK + 0.005), (2.65, 1.95, DECK + 0.005), 0.024)
for s in (1, -1):
    hull.rod('paint', (-3.72, s * 1.95, DECK + 0.005), (2.65, s * 1.95, DECK + 0.005), 0.02)
    hull.box('rubber', (0.04, 0.8, 0.34), T((-3.83, s * 1.55, 1.05)))
g0, g1 = Vector((3.7, 0, 1.2)), Vector((2.65, 0, DECK))
gdir = (g1 - g0).normalized()
gnrm = Vector((-gdir.z, 0, gdir.x))
gnrm = gnrm if gnrm.x > 0 else -gnrm
# Soot-scorched glacis under the A3 ERA field
hull.box('soot', (1.12, 3.6, 0.02), tk.frame(g0.lerp(g1, 0.5) + gnrm * 0.012, gdir, gnrm))
for row, t in enumerate((0.25, 0.55, 0.85)):
    p = g0.lerp(g1, t) + gnrm * 0.06
    for col in range(7):
        y = -1.5 + col * 0.5 + (0.12 if row % 2 else 0)
        if abs(y) < 1.65:
            era_brick(hull, tk.frame((p.x, y, p.z), gdir, gnrm), (0.3, 0.42, 0.09))
# F3 reinforced frame: front armour beam, side rails, corner gussets
hull.box('paint', (0.2, 2.4, 0.16), T((3.85, 0, 0.95)))
for y in (-0.8, 0.0, 0.8):
    hull.cyl('dark', 0.035, 0.03, T((3.96, y, 0.95), X_AX), 10)
for s in (1, -1):
    hull.box('steel', (6.6, 0.08, 0.12), T((-0.1, s * 1.97, 1.15)))
    hull.box('paint', (0.32, 0.12, 0.24), T((3.65, s * 1.15, 0.92), (0, 0, s * 0.5)))
    hp = Vector((3.0, s * 1.65, DECK - 0.1))
    hull.box('paint', (0.2, 0.22, 0.18), T(hp))
    hull.cyl('lamp', 0.06, 0.02, T(hp + Vector((0.105, 0, 0)), X_AX), 16)

# ---------------------------------------------------------------------------
# Twin napalm pressure tanks, pumps and armoured fuel hoses (rear deck, outside the turret sweep)
# ---------------------------------------------------------------------------
for s in (1, -1):
    ty = s * 0.62
    c = Vector((-3.3, ty, DECK + 0.48))
    hull.cyl('tank', 0.44, 1.2, T(c, X_AX), 36)
    hull.cyl('tank', 0.44, 0.1, T(c + Vector((0.63, 0, 0)), X_AX), 36, r2=0.3)
    hull.cyl('tank', 0.44, 0.1, T(c - Vector((0.63, 0, 0)), X_AX), 36, r2=0.3)
    for x in (-0.4, 0.4):
        hull.cyl('steel', 0.455, 0.06, T(c + Vector((x, 0, 0)), X_AX), 36)
        hull.box('dark', (0.12, 0.7, 0.42), T((c.x + x, ty, DECK + 0.2)))
    hazard(hull, T(c + Vector((0, 0, 0.445)), (0, 0, math.pi / 2)), 0.9, 6, 0.12, 0.02)
    # Pressure gauge and valve
    hull.cyl('steel', 0.08, 0.06, T(c + Vector((0.3, s * 0.42, 0.12)), Y_AX), 16)
    hull.cyl('glass', 0.06, 0.02, T(c + Vector((0.3, s * 0.46, 0.12)), Y_AX), 16)
    hull.cyl('accent', 0.07, 0.05, T(c + Vector((-0.2, 0, 0.47))), 14)
    # Pump housing on the rear fender and hoses
    pc = Vector((-2.45, s * 1.55, DECK + 0.2))
    hull.box('steel', (0.6, 0.42, 0.4), T(pc))
    hull.cyl('dark', 0.14, 0.46, T(pc + Vector((0, 0, 0.05)), Y_AX), 18)
    hull.tube('rubber', [tuple(c + Vector((0.55, s * 0.3, -0.2))), (-2.75, s * 1.2, DECK + 0.25), tuple(pc - Vector((0.3, 0, 0)))], 0.055)
    hull.tube('rubber', [tuple(pc + Vector((0.3, 0, 0))), (-1.6, s * 1.78, DECK + 0.12), (1.0, s * 1.8, DECK + 0.1), (2.3, s * 1.72, DECK + 0.05)], 0.06)
    for x in (-1.0, 0.2, 1.4):
        hull.box('steel', (0.08, 0.16, 0.12), T((x, s * 1.8, DECK + 0.1)))
    hull.box('steel', (0.3, 0.3, 0.22), T((2.4, s * 1.7, DECK + 0.05)))
# Hull feed coupling under the turret ring
hull.cyl('steel', 0.3, 0.08, T((-1.55, 0, DECK + 0.04)), 24)

# ---------------------------------------------------------------------------
# E3 V12 deck: twin intercoolers, 4 stacks, auxiliary fuel drums on the rear plate
# ---------------------------------------------------------------------------
for s in (1, -1):
    cy = s * 0.55
    for i in range(6):
        hull.box('dark', (0.06, 0.55, 0.015), T((-2.05 + i * 0.13, cy, DECK + 0.03), (0, 0.5, 0)))
    for y in (s * 1.35, s * 1.65):
        hull.cyl('exhaust', 0.055, 0.8, T((-3.5, y, DECK + 0.42)), 16)
        hull.cyl('paint', 0.07, 0.32, T((-3.5, y, DECK + 0.35)), 16)
        hull.box('exhaust', (0.12, 0.11, 0.012), T((-3.54, y, DECK + 0.83), (0, -0.55, 0)))
    hull.cyl('tank', 0.24, 0.7, T((-4.05, s * 0.55, 1.0), Y_AX), 24)
    hull.cyl('steel', 0.25, 0.03, T((-4.05, s * 0.55 + 0.2, 1.0), Y_AX), 24)
hull.beam('dark', (-3.85, -1.0, 0.76), (-3.85, 1.0, 0.76), 0.08, 0.08)

# ---------------------------------------------------------------------------
# CH3 7-roadwheel torsion running gear
# ---------------------------------------------------------------------------
WHEEL_X = [-2.7 + i * 0.9 for i in range(7)]
WZ, WR = 0.45, 0.37
TRACK_Y = 1.55
IDLER = (3.3, 0.76, 0.29)
SPROCKET = (-3.35, 0.78, 0.31)
for s in (1, -1):
    g = running[s]
    ty = s * TRACK_Y
    for x in WHEEL_X:
        for dy in (-0.21, 0.21):
            g.cyl('rubber', WR, 0.13, T((x, ty + dy, WZ), Y_AX), 30)
            g.cyl('paint', WR - 0.065, 0.15, T((x, ty + dy, WZ), Y_AX), 30)
            g.cyl('dark', 0.12, 0.17, T((x, ty + dy, WZ), Y_AX), 16)
        g.cyl('dark', 0.1, 0.06, T((x, ty + s * 0.3, WZ), Y_AX), 16)
        g.beam('dark', (x, s * 1.28, WZ), (x + 0.4, s * 1.28, WZ + 0.24), 0.14, 0.11)
    for x in (-2.25, -0.75, 0.75, 2.25):
        g.cyl('rubber', 0.075, 0.55, T((x, ty, 0.99), Y_AX), 18)
    ix, iz, ir = IDLER
    for dy in (-0.21, 0.21):
        g.cyl('paint', ir, 0.11, T((ix, ty + dy, iz), Y_AX), 28)
    g.cyl('dark', 0.09, 0.56, T((ix, ty, iz), Y_AX), 16)
    sx, sz, sr = SPROCKET
    for dy in (-0.22, 0.22):
        g.cyl('dark', sr - 0.03, 0.08, T((sx, ty + dy, sz), Y_AX), 28)
        for k in range(12):
            a = k * math.tau / 12
            g.box('dark', (0.07, 0.08, 0.1), T((sx + sr * math.cos(a), ty + dy, sz + sr * math.sin(a)), (0, -a, 0)))
    g.cyl('paint', 0.15, 0.52, T((sx, ty, sz), Y_AX), 20)


def track_path():
    pts = []
    rr = WR + 0.03
    tk.arc(pts, WHEEL_X[0], WZ, rr, 200, 270, 4)
    tk.arc(pts, WHEEL_X[-1], WZ, rr, 270, 330, 4)
    tk.arc(pts, IDLER[0], IDLER[1], IDLER[2] + 0.03, -40, 90, 10)
    tk.arc(pts, SPROCKET[0], SPROCKET[1], SPROCKET[2] + 0.03, 90, 230, 10)
    return pts


def heavy_link(g, M):
    g.box('dark', (0.18, 0.8, 0.055), M)
    for sy, ang in ((0.18, 0.55), (-0.18, -0.55)):
        g.box('dark', (0.05, 0.38, 0.045), M @ T((0, sy, 0.045), (0, 0, ang)))
    g.box('dark', (0.09, 0.07, 0.13), M @ T((0, 0, -0.09)))


for s in (1, -1):
    tk.lay_track(tracks[s], track_path(), 0.19, s * TRACK_Y, heavy_link)

# ---------------------------------------------------------------------------
# Turret: A3 ERA cheeks, 6 smoke launchers, roof fuel hose to the projector
# ---------------------------------------------------------------------------
TZ0, TZ1 = DECK + 0.08, DECK + 0.72
turret.cyl('paint', 1.2, 0.14, T((0, 0, DECK + 0.03)), 44)
TB = [(1.75, 0.5), (1.2, 1.4), (-1.3, 1.45), (-2.0, 1.0), (-2.0, -1.0), (-1.3, -1.45), (1.2, -1.4), (1.75, -0.5)]
TT = [(-0.1 + (x + 0.1) * 0.9, y * 0.86) for x, y in TB]
turret.loft_xy('paint', TB, TZ0, TT, TZ1)
turret.tube('accent', [(x, y, TZ0 + 0.05) for x, y in TB], 0.02, closed=True, bezier=False)
for s in (1, -1):
    a, b = Vector((TB[0][0], s * TB[0][1], 0)), Vector((TB[1][0], s * TB[1][1], 0))
    d = (b - a).normalized()
    n = Vector((d.y, -d.x, 0)) * s
    n = n if n.x > 0 else -n
    for zz in (TZ0 + 0.18, TZ0 + 0.45):
        for t in (0.2, 0.5, 0.8):
            p = a.lerp(b, t) + n * (0.09 - (zz - TZ0) * 0.08)
            era_brick(turret, tk.frame((p.x, p.y, zz), d, n + Vector((0, 0, 0.2))), (0.3, 0.26, 0.11))
    # 3 smoke launchers per side
    turret.box('paint', (0.28, 0.32, 0.14), T((0.85, s * 1.32, TZ0 + 0.5)))
    for k in range(3):
        base = Vector((0.76 + k * 0.09, s * (1.38 + k * 0.03), TZ0 + 0.56))
        turret.rod('paint', tuple(base), tuple(base + Vector((0.26, s * 0.13, 0.2))), 0.045, 14)
    # Soot-scorched cheeks
    turret.box('soot', (0.6, 0.02, 0.4), T((1.3, s * 1.0, TZ0 + 0.3), (0, 0, s * 1.0)))
# Roof feed hose from the coupling to the projector
turret.tube('rubber', [(-1.55, 0.3, TZ0), (-1.4, 0.6, TZ1 + 0.05), (0.4, 0.62, TZ1 + 0.06), (1.45, 0.42, TZ1 - 0.05)], 0.06)
for x in (-0.6, 0.6):
    turret.box('steel', (0.08, 0.16, 0.08), T((x, 0.62, TZ1 + 0.05)))
# Cupola, sight, antennas, bustle
cx, cy = -0.45, -0.55
turret.cyl('paint', 0.32, 0.16, T((cx, cy, TZ1 + 0.08)), 28)
for k in range(6):
    a = k * math.tau / 6
    turret.box('glass', (0.02, 0.1, 0.045), T((cx + 0.33 * math.cos(a), cy + 0.33 * math.sin(a), TZ1 + 0.1), (0, 0, a)))
turret.box('paint', (0.34, 0.28, 0.22), T((0.75, -0.85, TZ1 + 0.11)))
turret.box('glow', (0.02, 0.18, 0.08), T((0.925, -0.85, TZ1 + 0.11)))
turret.cyl('dark', 0.045, 0.08, T((-1.6, -0.8, TZ1 + 0.04)), 12)
turret.cyl('dark', 0.009, 1.6, T((-1.6, -0.8, TZ1 + 0.88)), 8, r2=0.004)
turret.box('paint', (0.3, 1.8, 0.42), T((-2.12, 0, TZ0 + 0.28)))
hazard(turret, T((-2.28, 0, TZ0 + 0.34), (0, 0, 0)), 1.6, 8, 0.02, 0.1)

# ---------------------------------------------------------------------------
# FLAMETHROWER projector (pitch group): heat shields, fins, igniter, pilot flame
# ---------------------------------------------------------------------------
gun.box('steel', (0.4, 1.05, 0.62), T((1.85, 0, GZ)))
gun.box('soot', (0.06, 1.0, 0.58), T((2.07, 0, GZ)))
for s in (1, -1):
    gun.box('steel', (0.7, 0.05, 0.5), T((2.35, s * 0.34, GZ), (0, 0, s * 0.25)))
gun.cyl('gun', 0.24, 0.5, T((2.35, 0, GZ), X_AX), 32)
gun.cyl('gun', 0.2, 2.3, T((3.6, 0, GZ), X_AX), 32, r2=0.14)
for k in range(9):
    x = 2.75 + k * 0.2
    gun.cyl('steel', 0.26 - k * 0.008, 0.035, T((x, 0, GZ), X_AX), 32)
gun.cyl('soot', 0.15, 0.5, T((4.6, 0, GZ), X_AX), 28, r2=0.17)
gun.cyl('glow', 0.17, 0.05, T((4.88, 0, GZ), X_AX), 28)
gun.cyl('dark', 0.08, 0.04, T((4.9, 0, GZ), X_AX), 18)
# Igniter line and pilot nozzle under the projector
gun.rod('steel', (2.6, 0, GZ - 0.24), (4.75, 0, GZ - 0.2), 0.03, 10)
gun.cyl('glow', 0.035, 0.05, T((4.78, 0, GZ - 0.2), X_AX), 12)
gun.cyl('accent', 0.205, 0.1, T((3.0, 0, GZ), X_AX), 32)
gun.tube('rubber', [(1.6, 0.42, GZ + 0.25), (2.0, 0.3, GZ + 0.3), (2.5, 0.15, GZ + 0.22)], 0.05)

# ---------------------------------------------------------------------------
# Build + stage
# ---------------------------------------------------------------------------
objs = [hull.build(HULL_P), turret.build(TURRET_P), gun.build(GUN_P)]
for s in (1, -1):
    objs.append(running[s].build(HULL_P))
    objs.append(tracks[s].build(HULL_P, bevel=0.008))

cams = tk.setup_stage(scene, {
    'front34': ((13.5, -11.0, 6.0), (0.6, 0, 1.4), 45),
    'rear34': ((-12.5, 10.5, 6.8), (-0.6, 0, 1.4), 45),
    'iso': ((15.0, -15.0, 17.5), (0.4, 0, 0.9), 55),
})
tk.save_and_render(scene, cams, OUT, 'tank_flamethrower.blend', objs)
