"""BATTLE TANK - ENGINEER "Bastion" combat engineer tank, Blender build script.

Loadout (public/src/game/vehicles/tanks.js): CANNON_Mk1 · CH2 · F3 · E2 · A1 + [DOZER_BLADE, BUILDER_KIT]
  CANNON_Mk1           105mm rifled gun
  CH2          wide chevron tracks + external hydro-pneumatic shocks (5 road wheels)
  F3           reinforced frame: front armour beam, corner gussets
  E2           V8 turbo hood, air filters, side mufflers
  A1           plain rolled steel hull
  DOZER_BLADE  front hydraulic dozer blade
  BUILDER_KIT  brick-laying crane arm on the turret, brick pallets on a rear rack, two welding /
               repair manipulator arms with glowing torches, toolboxes, cable reels, green beacons
Agreed with the user: slightly smaller than the STANDARD in game (modelled at Standard metres,
smaller game scale); construction yellow with olive-green patches and green (#10B981) accents.

Axes: +X = front, +Y = left, +Z = up, 1 unit = 1 m.
Run: blender --background --factory-startup --python build_engineer.py -- <out_dir>
"""
import math, os, sys
from mathutils import Vector

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
import tankkit as tk
from tankkit import T, Group

OUT = tk.out_dir()
scene = tk.reset_scene('Tank_Engineer')

CAMO = ((0.03, 0.05, 0.02), (0.55, 0.4, 0.03), (0.35, 0.25, 0.02))  # olive / construction yellow / ochre
tk.MATS.update({
    'paint': tk.make_mat('ENG_Paint_Construction', (0.85, 0.85, 0.85), (1.08, 1.06, 1.02), metal=0.15,
                         rough=(0.5, 0.75), wear=0.8, camo=(CAMO, (0.36, 0.64), 0.75),
                         worn=(0.3, 0.29, 0.27)),
    'steel': tk.make_mat('ENG_Steel', (0.1, 0.1, 0.1), (0.15, 0.145, 0.14), metal=0.7,
                         rough=(0.35, 0.55), wear=0.8, dust=0.4, worn=(0.5, 0.48, 0.45)),
    'gun': tk.make_mat('ENG_Gun_Olive', (0.035, 0.045, 0.02), (0.05, 0.06, 0.03), metal=0.35,
                       wear=0.5, dust=0.2),
    'brick': tk.make_mat('ENG_Brick', (0.25, 0.08, 0.04), (0.35, 0.12, 0.06), metal=0.0,
                         rough=(0.8, 0.95), wear=0.2, dust=0.6, grime=0.5, bump=0.5, nscale=9.0,
                         worn=(0.4, 0.2, 0.12)),
    'wood': tk.make_mat('ENG_Pallet_Wood', (0.18, 0.12, 0.06), (0.25, 0.17, 0.09), metal=0.0,
                        rough=(0.75, 0.9), wear=0.3, dust=0.5, bump=0.4, nscale=10.0),
    'dark': tk.make_mat('ENG_Track_Steel', (0.035, 0.035, 0.036), (0.06, 0.058, 0.055), metal=0.75,
                        rough=(0.45, 0.7), wear=1.0, dust=0.5, worn=(0.42, 0.41, 0.39), nscale=6.0),
    'rubber': tk.make_mat('ENG_Rubber', (0.018, 0.018, 0.018), (0.03, 0.03, 0.03), metal=0.0,
                          rough=(0.8, 0.92), wear=0.0, dust=0.8, grime=0.2, bump=0.1),
    'hydro': tk.make_mat('ENG_Hydraulics', (0.12, 0.12, 0.12), (0.18, 0.18, 0.18), metal=0.85,
                         rough=(0.2, 0.35), wear=0.4, dust=0.3, worn=(0.55, 0.55, 0.55)),
    'exhaust': tk.make_mat('ENG_Exhaust_Burnt', (0.06, 0.045, 0.035), (0.11, 0.075, 0.05), metal=0.5,
                           rough=(0.6, 0.85), wear=0.4, dust=0.2, worn=(0.2, 0.12, 0.07)),
    'accent': tk.make_mat('ENG_Accent_Green', (0.02, 0.3, 0.15), (0.03, 0.38, 0.2), metal=0.1,
                          rough=(0.4, 0.55), wear=0.8, dust=0.25, worn=(0.3, 0.3, 0.3)),
    'black': tk.make_mat('ENG_Hazard_Black', (0.012, 0.012, 0.013), (0.02, 0.02, 0.021), metal=0.1,
                         rough=(0.5, 0.65), wear=0.6, dust=0.3, worn=(0.3, 0.3, 0.3)),
    'glow': tk.simple_mat('ENG_Glow_Green', (0.06, 0.73, 0.5), 0.25),
    'weld': tk.simple_mat('ENG_Glow_Weld', (0.75, 0.88, 1.0), 0.2),
    'glass': tk.simple_mat('ENG_Optic_Glass', (0.01, 0.02, 0.03), 0.04, 0.3),
    'lamp': tk.simple_mat('ENG_Lamp_Glass', (0.55, 0.53, 0.45), 0.08),
    'taillight': tk.simple_mat('ENG_TailLight', (0.25, 0.03, 0.02), 0.15),
})

DECK = 1.55
TZ0, TZ1 = 1.64, 2.2
GZ = 1.92
ROOT = tk.empty('Tank_Engineer_Bastion', (0, 0, 0))
HULL_P = tk.empty('Hull_Pivot', (0, 0, 0), ROOT)
TURRET_P = tk.empty('Turret_Pivot', (0, 0, DECK), HULL_P)
GUN_P = tk.empty('Gun_Pivot', (1.5, 0, GZ), TURRET_P)

hull = Group('Hull')
turret = Group('Turret')
gun = Group('Gun_C1')
running = {s: Group(f'RunningGear_{"L" if s > 0 else "R"}') for s in (1, -1)}
tracks = {s: Group(f'Track_{"L" if s > 0 else "R"}') for s in (1, -1)}
X_AX = (0, math.pi / 2, 0)
Y_AX = (math.pi / 2, 0, 0)


def hazard(g, M, length, n, w, h):
    for i in range(n):
        y = -length / 2 + length * (i + 0.5) / n
        g.box('accent' if i % 2 == 0 else 'black', (w, length / n, h), M @ T((0, y, 0)))


def brick_stack(g, origin, nx, ny, nz):
    """Pallet with a stack of bricks (0.25 x 0.12 x 0.07 m bricks, small gaps)."""
    o = Vector(origin)
    g.box('wood', (nx * 0.26 + 0.06, ny * 0.13 + 0.06, 0.08), T(o + Vector((0, 0, 0.04))))
    for i in range(nx):
        for j in range(ny):
            for k in range(nz):
                c = o + Vector(((i - (nx - 1) / 2) * 0.26, (j - (ny - 1) / 2) * 0.13, 0.12 + k * 0.075))
                g.box('brick', (0.245, 0.12, 0.068), T(c))
    g.box('accent', (nx * 0.26 + 0.02, 0.02, 0.03), T(o + Vector((0, ny * 0.065 + 0.02, 0.12 + nz * 0.04))))


# ---------------------------------------------------------------------------
# A1 hull (Standard dimensions; lower hull inside the upper volume)
# ---------------------------------------------------------------------------
hull.prism_xz('paint', [(-3.42, 0.5), (2.7, 0.5), (3.55, 1.05), (3.22, 1.19), (-3.36, 1.19)], -1.12, 1.12)
hull.prism_xz('paint', [(-3.38, 1.16), (3.25, 1.16), (2.35, DECK), (-3.3, DECK)], -1.85, 1.85)
hull.rod('paint', (2.35, -1.85, DECK + 0.005), (2.35, 1.85, DECK + 0.005), 0.022)
for s in (1, -1):
    hull.rod('paint', (-3.3, s * 1.85, DECK + 0.005), (2.35, s * 1.85, DECK + 0.005), 0.018)
    hull.box('rubber', (0.04, 0.76, 0.32), T((-3.4, s * 1.45, 1.0)))
    hull.box('accent', (5.6, 0.02, 0.05), T((-0.4, s * 1.86, 1.42)))
    hull.box('paint', (0.08, 0.2, 0.12), T((-3.46, s * 1.55, 1.38)))
    hull.box('taillight', (0.02, 0.15, 0.07), T((-3.505, s * 1.55, 1.38)))
hull.cyl('paint', 0.28, 0.06, T((1.95, 0.0, DECK + 0.025)), 26)
for dy in (-0.2, 0.0, 0.2):
    hull.box('paint', (0.12, 0.15, 0.1), T((2.28, dy, DECK + 0.03), (0, -0.35, 0)))
    hull.box('glass', (0.02, 0.12, 0.06), T((2.34, dy, DECK + 0.05), (0, -0.35, 0)))
# F3 reinforced frame: front armour beam and gussets (behind the blade)
hull.box('paint', (0.2, 2.3, 0.16), T((3.5, 0, 0.98)))
for s in (1, -1):
    hull.box('paint', (0.3, 0.12, 0.22), T((3.35, s * 1.1, 0.95), (0, 0, s * 0.5)))

# ---------------------------------------------------------------------------
# DOZER_BLADE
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
hazard(hull, T((BX - 0.1, 0, 0.98)), 3.6, 10, 0.06, 0.1)
for s in (1, -1):
    hull.beam('paint', (BX - 0.45, s * 0.95, 0.42), (3.0, s * 0.95, 0.66), 0.14, 0.18)
    hull.rod('hydro', (3.45, s * 0.55, 1.12), (BX - 0.38, s * 0.55, 0.86), 0.05, 16)
    hull.rod('paint', (3.25, s * 0.55, 1.15), (3.62, s * 0.55, 1.09), 0.075, 16)

# ---------------------------------------------------------------------------
# BUILDER_KIT: welding / repair manipulator arms on the front fenders
# ---------------------------------------------------------------------------
for s in (1, -1):
    base = Vector((2.45, s * 1.5, DECK - 0.02))
    hull.cyl('steel', 0.16, 0.12, T(base + Vector((0, 0, 0.06))), 20)
    # Kept below the gun barrel height (1.85 m) so the barrel clears it when the turret turns
    j1 = base + Vector((-0.1, 0, 0.25))
    j2 = j1 + Vector((0.5, s * 0.05, 0.04))
    tip = j2 + Vector((0.3, 0, -0.2))
    hull.beam('paint', tuple(base + Vector((0, 0, 0.1))), tuple(j1), 0.12, 0.12)
    hull.beam('paint', tuple(j1), tuple(j2), 0.1, 0.1)
    hull.cyl('dark', 0.07, 0.16, T(j1, Y_AX), 14)
    hull.cyl('dark', 0.06, 0.14, T(j2, Y_AX), 14)
    hull.rod('steel', tuple(j2), tuple(tip), 0.035, 12)
    hull.cyl('weld', 0.03, 0.06, T(tuple(tip)), 10)
    hull.rod('hydro', tuple(base + Vector((0.1, 0, 0.15))), tuple(j1.lerp(j2, 0.5)), 0.025, 8)
    hull.tube('rubber', [tuple(base + Vector((-0.2, 0, 0.05))), (1.9, s * 1.6, DECK + 0.08), (1.5, s * 1.55, DECK + 0.04)], 0.02)

# ---------------------------------------------------------------------------
# E2 V8 deck: turbo hood, air filters, side mufflers
# ---------------------------------------------------------------------------
hull.loft_xy('paint', [(-3.08, -0.78), (-1.48, -0.78), (-1.48, 0.78), (-3.08, 0.78)], DECK,
             [(-3.0, -0.7), (-1.58, -0.7), (-1.58, 0.7), (-3.0, 0.7)], DECK + 0.07)
for i in range(8):
    hull.box('dark', (0.11, 1.2, 0.02), T((-2.9 + i * 0.16, 0, DECK + 0.085), (0, 0.45, 0)))
for s in (1, -1):
    hull.cyl('paint', 0.17, 0.38, T((-2.98, s * 1.12, DECK + 0.19)), 24)
    hull.cyl('steel', 0.19, 0.05, T((-2.98, s * 1.12, DECK + 0.405)), 24)
    hull.cyl('exhaust', 0.13, 0.95, T((-2.78, s * 1.62, DECK + 0.17), X_AX), 22)
    hull.tube('exhaust', [(-3.24, s * 1.62, DECK + 0.17), (-3.42, s * 1.68, DECK + 0.15), (-3.55, s * 1.78, DECK + 0.05)], 0.05)

# ---------------------------------------------------------------------------
# BUILDER_KIT: brick pallets on a rear rack, toolboxes, cable reels, beacons
# ---------------------------------------------------------------------------
hull.box('steel', (0.8, 2.6, 0.08), T((-3.85, 0, 0.98)))
for y in (-1.2, 1.2):
    hull.beam('dark', (-3.42, y, 0.98), (-4.25, y, 0.98), 0.06, 0.06)
    hull.beam('dark', (-3.42, y, 1.38), (-4.25, y, 0.98), 0.04, 0.04)
hull.box('dark', (0.04, 2.6, 0.04), T((-4.25, 0, 1.6)))
for y in (-1.2, 1.2):
    hull.rod('dark', (-4.25, y, 0.98), (-4.25, y, 1.6), 0.022, 8)
brick_stack(hull, (-3.85, -0.62, 1.02), 2, 5, 5)
brick_stack(hull, (-3.85, 0.62, 1.02), 2, 5, 4)
for s in (1, -1):
    # Low toolboxes (stay under the turret overhang height)
    hull.box('accent', (0.9, 0.3, 0.07), T((0.6, s * 1.66, DECK + 0.035)))
    hull.box('dark', (0.06, 0.32, 0.02), T((0.6, s * 1.66, DECK + 0.075)))
    # Cable reel on the rear fender, beyond the turret sweep
    hull.cyl('steel', 0.22, 0.05, T((-1.95, s * 1.6, DECK + 0.3), Y_AX), 22)
    hull.cyl('steel', 0.22, 0.05, T((-1.95, s * 1.38, DECK + 0.3), Y_AX), 22)
    hull.cyl('rubber', 0.16, 0.2, T((-1.95, s * 1.49, DECK + 0.3), Y_AX), 22)
    hull.box('steel', (0.08, 0.3, 0.3), T((-1.95, s * 1.49, DECK + 0.15)))
    hull.cyl('black', 0.07, 0.06, T((-3.15, s * 1.72, DECK + 0.03)), 14)
    hull.cyl('glow', 0.055, 0.1, T((-3.15, s * 1.72, DECK + 0.11)), 14)

# ---------------------------------------------------------------------------
# CH2 chevron running gear with hydro-shocks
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
# Turret with the brick-laying crane arm (rotates with the turret)
# ---------------------------------------------------------------------------
turret.cyl('paint', 1.1, 0.16, T((0, 0, DECK + 0.005)), 44)
TB = [(1.5, 0.45), (1.0, 1.2), (-1.15, 1.25), (-1.75, 0.9), (-1.75, -0.9), (-1.15, -1.25), (1.0, -1.2), (1.5, -0.45)]
TT = [(-0.1 + (x + 0.1) * 0.9, y * 0.88) for x, y in TB]
turret.loft_xy('paint', TB, TZ0, TT, TZ1)
turret.tube('accent', [(x, y, TZ0 + 0.06) for x, y in TB], 0.016, closed=True, bezier=False)
# Cupola, sight, green work beacon, antenna
turret.cyl('paint', 0.32, 0.15, T((-0.35, -0.55, TZ1 + 0.075)), 26)
for k in range(6):
    a = k * math.tau / 6
    turret.box('glass', (0.02, 0.1, 0.045), T((-0.35 + 0.33 * math.cos(a), -0.55 + 0.33 * math.sin(a), TZ1 + 0.09), (0, 0, a)))
turret.box('paint', (0.32, 0.26, 0.22), T((0.75, -0.7, TZ1 + 0.11)))
turret.box('glass', (0.02, 0.18, 0.1), T((0.915, -0.7, TZ1 + 0.11)))
turret.cyl('black', 0.1, 0.08, T((0.35, 0.55, TZ1 + 0.04)), 16)
turret.cyl('glow', 0.075, 0.12, T((0.35, 0.55, TZ1 + 0.14)), 16)
turret.cyl('dark', 0.009, 1.5, T((-1.45, -0.7, TZ1 + 0.8)), 8, r2=0.004)
# Crane: slewing base on the turret rear, folded boom over the roof, gripper holding a brick
cb = Vector((-1.2, 0.55, TZ1))
turret.cyl('steel', 0.24, 0.14, T(cb + Vector((0, 0, 0.07))), 24)
turret.box('paint', (0.34, 0.3, 0.42), T(cb + Vector((0, 0, 0.35))))
b1 = cb + Vector((0.05, 0, 0.55))
b2 = Vector((0.9, 0.55, TZ1 + 0.75))
b3 = b2 + Vector((0.55, 0, -0.35))
turret.beam('paint', tuple(b1), tuple(b2), 0.16, 0.18)
turret.beam('paint', tuple(b2), tuple(b3), 0.12, 0.13)
turret.cyl('dark', 0.09, 0.22, T(tuple(b2), Y_AX), 16)
turret.rod('hydro', tuple(cb + Vector((0.2, 0, 0.3))), tuple(b1.lerp(b2, 0.45)), 0.04, 10)
hazard(turret, T(tuple(b1.lerp(b2, 0.6) + Vector((0, 0, 0.1))), (0, 0, math.pi / 2)), 0.6, 4, 0.17, 0.02)
turret.box('dark', (0.12, 0.22, 0.08), T(tuple(b3)))
for dy in (-0.09, 0.09):
    turret.box('dark', (0.04, 0.03, 0.18), T(tuple(b3 + Vector((0.04, dy, -0.12)))))
turret.box('brick', (0.12, 0.245, 0.068), T(tuple(b3 + Vector((0.04, 0, -0.17)))))
# Boom rest on the turret front
turret.box('steel', (0.08, 0.2, 0.32), T((1.05, 0.55, TZ1 + 0.16)))

# ---------------------------------------------------------------------------
# CANNON_Mk1 105mm rifled gun (pitch group)
# ---------------------------------------------------------------------------
gun.box('paint', (0.32, 0.78, 0.42), T((1.62, 0, GZ)))
gun.cyl('gun', 0.13, 0.35, T((1.95, 0, GZ), X_AX), 24)
gun.cyl('gun', 0.07, 3.8, T((3.95, 0, GZ), X_AX), 28)
gun.cyl('gun', 0.072, 0.08, T((3.3, 0, GZ), X_AX), 28, r2=0.11)
gun.cyl('gun', 0.11, 0.38, T((3.53, 0, GZ), X_AX), 28)
gun.cyl('gun', 0.11, 0.08, T((3.76, 0, GZ), X_AX), 28, r2=0.072)
gun.cyl('accent', 0.074, 0.12, T((2.5, 0, GZ), X_AX), 28)
gun.cyl('gun', 0.078, 0.12, T((5.85, 0, GZ), X_AX), 28)
gun.cyl('rubber', 0.05, 0.02, T((5.92, 0, GZ), X_AX), 18)

# ---------------------------------------------------------------------------
# Build + stage
# ---------------------------------------------------------------------------
objs = [hull.build(HULL_P), turret.build(TURRET_P), gun.build(GUN_P)]
for s in (1, -1):
    objs.append(running[s].build(HULL_P))
    objs.append(tracks[s].build(HULL_P, bevel=0.008))

cams = tk.setup_stage(scene, {
    'front34': ((12.0, -9.8, 5.4), (0.6, 0, 1.4), 45),
    'rear34': ((-11.5, 9.4, 6.0), (-0.8, 0, 1.4), 45),
    'iso': ((13.5, -13.5, 15.5), (0.4, 0, 0.9), 55),
})
tk.save_and_render(scene, cams, OUT, 'tank_engineer.blend', objs)
