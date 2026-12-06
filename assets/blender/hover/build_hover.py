"""BATTLE TANK - HOVER "Zephyr" amphibious hover tank, Blender build script.

Loadout (public/src/game/vehicles/tanks.js): CANNON_Mk2 · CH_HOVER · F1 · E3 · A1
  CANNON_Mk2  120mm smoothbore with laser rangefinder on the mantlet
  CH_HOVER    air-cushion hover skirt (no tracks or wheels) with dorsal lift-fan intakes
  F1          welded monocoque hull with tow shackles
  E3          V12 twin-intercooler deck, 4 short exhaust stacks, side fuel drums
  A1          plain rolled steel hull (no appliqué, skirts armour or ERA)
Distinctive (agreed with the user): full rubber skirt instead of tracks, two big rear ducted
thrust fans with rudder vanes, dorsal lift-fan grilles, low wedge boat hull; size matches the
STANDARD; naval grey-teal camouflage with cyan accents.

Axes: +X = front, +Y = left, +Z = up, 1 unit = 1 m.
Run: blender --background --factory-startup --python build_hover.py -- <out_dir>
"""
import math, os, sys
from mathutils import Vector

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
import tankkit as tk
from tankkit import T, Group

OUT = tk.out_dir()
scene = tk.reset_scene('Tank_Hover')

# Naval grey-teal: dark sea-green / grey-teal / light grey
CAMO = ((0.02, 0.045, 0.04), (0.06, 0.09, 0.09), (0.13, 0.14, 0.14))
SALT = (0.25, 0.26, 0.25)
tk.MATS.update({
    'paint': tk.make_mat('HVR_Paint_NavalCamo', (0.85, 0.85, 0.85), (1.12, 1.12, 1.12), metal=0.2,
                         rough=(0.45, 0.72), wear=0.7, camo=(CAMO, (0.4, 0.6), 0.8),
                         worn=(0.32, 0.33, 0.33), dust_col=SALT),
    'gun': tk.make_mat('HVR_Gun_Teal', (0.04, 0.06, 0.06), (0.055, 0.075, 0.075), metal=0.4,
                       wear=0.5, dust=0.2, dust_col=SALT),
    'dark': tk.make_mat('HVR_Steel_Dark', (0.035, 0.035, 0.036), (0.06, 0.058, 0.055), metal=0.75,
                        rough=(0.4, 0.65), wear=0.9, dust=0.4, worn=(0.42, 0.41, 0.39), nscale=6.0, dust_col=SALT),
    'skirt': tk.make_mat('HVR_Skirt_Rubber', (0.02, 0.022, 0.024), (0.035, 0.037, 0.04), metal=0.0,
                         rough=(0.7, 0.88), wear=0.0, dust=0.3, grime=0.3, bump=0.35, nscale=4.0, dust_col=SALT),
    'rubber': tk.make_mat('HVR_Rubber', (0.018, 0.018, 0.018), (0.03, 0.03, 0.03), metal=0.0,
                          rough=(0.8, 0.92), wear=0.0, dust=0.6, grime=0.2, bump=0.1, dust_col=SALT),
    'blade': tk.make_mat('HVR_Fan_Blade', (0.06, 0.065, 0.07), (0.09, 0.095, 0.1), metal=0.6,
                         rough=(0.3, 0.5), wear=0.6, dust=0.1, worn=(0.4, 0.4, 0.4)),
    'exhaust': tk.make_mat('HVR_Exhaust_Burnt', (0.06, 0.045, 0.035), (0.11, 0.075, 0.05), metal=0.5,
                           rough=(0.6, 0.85), wear=0.4, dust=0.2, worn=(0.2, 0.12, 0.07)),
    'drum': tk.make_mat('HVR_FuelDrum', (0.045, 0.05, 0.05), (0.06, 0.066, 0.066), metal=0.35,
                        rough=(0.5, 0.75), wear=1.0, dust=0.5, worn=(0.14, 0.08, 0.05), dust_col=SALT),
    'accent': tk.make_mat('HVR_Accent_Cyan', (0.0, 0.2, 0.26), (0.01, 0.27, 0.34), metal=0.1,
                          rough=(0.4, 0.55), wear=0.85, dust=0.2, worn=(0.3, 0.3, 0.3)),
    'glass': tk.simple_mat('HVR_Optic_Glass', (0.01, 0.02, 0.03), 0.04, 0.3),
    'lamp': tk.simple_mat('HVR_Lamp_Glass', (0.55, 0.53, 0.45), 0.08),
    'navred': tk.simple_mat('HVR_NavLight_Red', (0.35, 0.02, 0.01), 0.1),
    'navgreen': tk.simple_mat('HVR_NavLight_Green', (0.02, 0.3, 0.06), 0.1),
})

DECK = 1.3
ROOT = tk.empty('Tank_Hover_Zephyr', (0, 0, 0))
HULL_P = tk.empty('Hull_Pivot', (0, 0, 0), ROOT)
TURRET_P = tk.empty('Turret_Pivot', (0, 0, DECK), HULL_P)
GZ = 1.62
GUN_P = tk.empty('Gun_Pivot', (1.5, 0, GZ), TURRET_P)

hull = Group('Hull')
turret = Group('Turret')
gun = Group('Gun_C2')
X_AX = (0, math.pi / 2, 0)
Y_AX = (math.pi / 2, 0, 0)

# ---------------------------------------------------------------------------
# CH4 air-cushion: boat-shaped plenum, inflated skirt bag, skirt fingers
# ---------------------------------------------------------------------------
PLAN = [(3.7, 0.0), (3.1, 1.6), (-3.2, 1.75), (-3.45, 1.4), (-3.45, -1.4), (-3.2, -1.75), (3.1, -1.6)]
hull.loft_xy('paint', [(x * 0.97, y * 0.97) for x, y in PLAN], 0.45, PLAN, 0.78)
hull.tube('paint', [(x, y, 0.79) for x, y in PLAN], 0.03, closed=True)
# Inflated bag skirt following the plenum edge
hull.tube('skirt', [(x * 1.03, y * 1.05, 0.38) for x, y in PLAN], 0.3, closed=True, res=16)
# Segmented skirt fingers along the ground contact line (CCW plan -> outward is right of travel)
plan_v = [Vector((x * 1.05, y * 1.08, 0.0)) for x, y in PLAN]
for p, tan in tk.resample(plan_v, 0.26):
    out = Vector((tan.y, -tan.x, 0))
    c = p + out * 0.06
    hull.box('skirt', (0.24, 0.07, 0.24), T((c.x, c.y, 0.16), (0, 0, math.atan2(tan.y, tan.x))))
# Cyan waterline stripe on the plenum flank
hull.tube('accent', [(x * 0.985, y * 0.985, 0.62) for x, y in PLAN], 0.022, closed=True, bezier=False)

# ---------------------------------------------------------------------------
# Low wedge upper hull (F1 welded monocoque, A1 plain plate)
# ---------------------------------------------------------------------------
hull.prism_xz('paint', [(-3.2, 0.7), (2.6, 0.7), (3.45, 0.9), (2.3, DECK), (-3.15, DECK)], -1.4, 1.4)
hull.rod('paint', (2.3, -1.4, DECK + 0.005), (2.3, 1.4, DECK + 0.005), 0.02)
for s in (1, -1):
    hull.rod('paint', (-3.15, s * 1.4, DECK + 0.005), (2.3, s * 1.4, DECK + 0.005), 0.016)
g0, g1 = Vector((3.45, 0, 0.9)), Vector((2.3, 0, DECK))
gdir = (g1 - g0).normalized()
gnrm = Vector((-gdir.z, 0, gdir.x))
if gnrm.x < 0:
    gnrm = -gnrm
# Folded bow trim vane (amphibious splash board)
hull.box('paint', (0.06, 2.2, 0.32), tk.frame(g0.lerp(g1, 0.3) + gnrm * 0.05, gdir, gnrm))
for y in (-0.95, 0.95):
    hull.box('dark', (0.12, 0.08, 0.1), tk.frame(g0.lerp(g1, 0.3) + gnrm * 0.03 + Vector((0, y, 0)), gdir, gnrm))
# Driver hatch and vision blocks
hull.cyl('paint', 0.28, 0.05, T((1.95, 0.45, DECK + 0.025)), 24)
for dy in (0.25, 0.45, 0.65):
    hull.box('paint', (0.1, 0.14, 0.08), T((2.2, dy, DECK + 0.02), (0, -0.25, 0)))
    hull.box('glass', (0.02, 0.11, 0.045), T((2.25, dy, DECK + 0.04), (0, -0.25, 0)))
# F1 tow shackles at the bow, headlights, navigation lights (port red / starboard green)
for s in (1, -1):
    hull.box('paint', (0.12, 0.2, 0.12), T((3.42, s * 0.45, 0.82), (0, 0.4, 0)))
    hull.tube('dark', [(3.52 + 0.08 * math.cos(a), s * 0.45, 0.78 + 0.08 * math.sin(a)) for a in [i * math.pi / 4 for i in range(8)]], 0.02, closed=True)
    hp = Vector((2.55, s * 1.15, DECK - 0.02))
    hull.cyl('paint', 0.075, 0.13, T(hp, X_AX), 18)
    hull.cyl('lamp', 0.062, 0.02, T(hp + Vector((0.066, 0, 0)), X_AX), 18)
    hull.box('navred' if s > 0 else 'navgreen', (0.12, 0.03, 0.06), T((1.0, s * 1.415, 1.15)))
# Rubbing rails and grab handles along the flanks
for s in (1, -1):
    hull.tube('dark', [(-2.9, s * 1.42, 1.05), (-2.8, s * 1.46, 1.1), (2.0, s * 1.46, 1.1), (2.2, s * 1.42, 1.05)], 0.02, bezier=False)

# ---------------------------------------------------------------------------
# Dorsal lift-fan intakes with guards and visible blades
# ---------------------------------------------------------------------------
for s in (1, -1):
    fx, fy, fr = 1.55, s * 0.78, 0.46
    hull.cyl('paint', fr + 0.07, 0.07, T((fx, fy, DECK + 0.035)), 36)
    hull.cyl('dark', fr, 0.02, T((fx, fy, DECK + 0.07)), 36)
    hull.cyl('blade', 0.1, 0.06, T((fx, fy, DECK + 0.09)), 18)
    for k in range(9):
        a = k * math.tau / 9
        hull.box('blade', (fr * 0.85, 0.09, 0.012), T((fx + 0.45 * fr * math.cos(a), fy + 0.45 * fr * math.sin(a), DECK + 0.085), (0.35, 0, a)))
    for k in range(-3, 4):
        hull.box('dark', (0.018, 2 * math.sqrt(max(fr * fr - (k * 0.12) ** 2, 0.01)), 0.02), T((fx + k * 0.12, fy, DECK + 0.115)))
    hull.box('dark', (2 * fr, 0.02, 0.02), T((fx, fy, DECK + 0.12)))

# ---------------------------------------------------------------------------
# E3 V12 deck: twin intercoolers, 4 short stacks, side fuel drums
# ---------------------------------------------------------------------------
hull.loft_xy('paint', [(-2.95, -0.85), (-1.55, -0.85), (-1.55, 0.85), (-2.95, 0.85)], DECK,
             [(-2.88, -0.78), (-1.62, -0.78), (-1.62, 0.78), (-2.88, 0.78)], DECK + 0.06)
for s in (1, -1):
    cy = s * 0.4
    for i in range(9):
        hull.box('dark', (0.06, 0.6, 0.015), T((-2.78 + i * 0.13, cy, DECK + 0.09), (0, 0.5, 0)))
    for y in (cy - 0.32, cy + 0.32):
        hull.box('paint', (1.28, 0.04, 0.05), T((-2.25, y, DECK + 0.085)))
    for y in (s * 1.05, s * 1.3):
        hull.cyl('exhaust', 0.05, 0.5, T((-2.9, y, DECK + 0.25)), 16)
        hull.cyl('paint', 0.066, 0.2, T((-2.9, y, DECK + 0.2)), 16)
        hull.box('exhaust', (0.12, 0.11, 0.012), T((-2.94, y, DECK + 0.51), (0, -0.55, 0)))
    # Fuel drum on the plenum ledge
    hull.cyl('drum', 0.22, 0.75, T((-1.7, s * 1.58, 1.0), X_AX), 28)
    for off in (-0.2, 0.2):
        hull.cyl('drum', 0.23, 0.03, T((-1.7 + off, s * 1.58, 1.0), X_AX), 28)
    hull.box('dark', (0.04, 0.3, 0.06), T((-1.7, s * 1.58, 0.8)))

# ---------------------------------------------------------------------------
# Two big rear ducted thrust fans with rudder vanes
# ---------------------------------------------------------------------------
for s in (1, -1):
    dx, dy, dz, dr = -3.62, s * 0.88, 1.92, 0.76
    duct = T((dx, dy, dz), X_AX)
    hull.cyl('paint', dr, 0.6, duct, 48, smooth=True, caps=False)
    hull.cyl('paint', dr - 0.07, 0.6, duct, 48, smooth=True, caps=False)
    for x in (dx + 0.3, dx - 0.3):
        hull.tube('paint', [(x, dy + (dr - 0.035) * math.cos(a), dz + (dr - 0.035) * math.sin(a))
                            for a in [i * math.tau / 32 for i in range(32)]], 0.045, closed=True, bezier=False)
    hull.tube('accent', [(dx + 0.12, dy + (dr + 0.002) * math.cos(a), dz + (dr + 0.002) * math.sin(a))
                         for a in [i * math.tau / 32 for i in range(32)]], 0.02, closed=True, bezier=False)
    # Hub, spinner, twisted blades
    hull.cyl('blade', 0.14, 0.3, T((dx + 0.05, dy, dz), X_AX), 20)
    hull.cyl('blade', 0.14, 0.12, T((dx + 0.26, dy, dz), X_AX), 20, r2=0.03)
    for k in range(6):
        a = k * math.tau / 6
        m = T((dx + 0.05, dy, dz)) @ T((0, 0, 0), (a, 0, 0)) @ T((0, 0.38, 0), (0, 0, 0)) @ T((0, 0, 0), (0, 0.5, 0))
        hull.box('blade', (0.2, 0.5, 0.02), m)
    # Rear guard grille
    for k in range(-5, 6):
        z = k * 0.13
        half = math.sqrt(max(dr * dr - z * z, 0.01))
        hull.box('dark', (0.02, 2 * half - 0.05, 0.018), T((dx - 0.31, dy, dz + z)))
    # Pylons to the deck and rudder vanes behind the duct
    hull.beam('paint', (dx + 0.15, dy, DECK), (dx + 0.15, dy, dz - dr + 0.02), 0.22, 0.14)
    hull.beam('paint', (dx - 0.15, dy, DECK - 0.15), (dx - 0.15, dy, dz - dr + 0.02), 0.16, 0.12)
    for vy in (dy - 0.32, dy + 0.32):
        hull.box('paint', (0.32, 0.04, 1.3), T((dx - 0.55, vy, dz)))
        hull.cyl('dark', 0.025, 1.38, T((dx - 0.42, vy, dz)), 10)
    hull.box('dark', (0.06, 0.7, 0.05), T((dx - 0.55, dy, dz + 0.67)))
    hull.box('dark', (0.06, 0.7, 0.05), T((dx - 0.55, dy, dz - 0.67)))
# Rear deck extension carrying the duct pylons
hull.box('paint', (0.6, 3.0, 0.14), T((-3.45, 0, DECK - 0.08)))

# ---------------------------------------------------------------------------
# Low turret
# ---------------------------------------------------------------------------
TZ0, TZ1 = DECK + 0.08, DECK + 0.56
turret.cyl('paint', 0.95, 0.12, T((0, 0, DECK + 0.03)), 44)
TB = [(1.45, 0.4), (0.95, 1.1), (-1.0, 1.15), (-1.6, 0.8), (-1.6, -0.8), (-1.0, -1.15), (0.95, -1.1), (1.45, -0.4)]
TT = [(-0.05 + (x + 0.05) * 0.88, y * 0.84) for x, y in TB]
turret.loft_xy('paint', TB, TZ0, TT, TZ1)
turret.tube('paint', [(x, y, TZ1 + 0.004) for x, y in TT], 0.013, closed=True, bezier=False)
turret.cyl('paint', 0.32, 0.14, T((-0.45, 0.5, TZ1 + 0.07)), 28)
turret.cyl('paint', 0.25, 0.05, T((-0.45, 0.5, TZ1 + 0.16)), 24)
for k in range(5):
    a = k * math.tau / 5 + 0.4
    turret.box('glass', (0.02, 0.1, 0.045), T((-0.45 + 0.33 * math.cos(a), 0.5 + 0.33 * math.sin(a), TZ1 + 0.09), (0, 0, a)))
turret.cyl('paint', 0.25, 0.045, T((-0.4, -0.5, TZ1 + 0.022)), 24)
turret.box('paint', (0.32, 0.26, 0.2), T((0.7, 0.62, TZ1 + 0.1)))
turret.box('glass', (0.02, 0.18, 0.1), T((0.865, 0.62, TZ1 + 0.1)))
for (ax, ay, h) in ((-1.35, 0.7, 1.8), (-1.35, -0.7, 1.4)):
    turret.cyl('dark', 0.045, 0.08, T((ax, ay, TZ1 + 0.04)), 14)
    turret.cyl('dark', 0.008, h, T((ax, ay, TZ1 + 0.08 + h / 2)), 8, r2=0.004)
turret.tube('accent', [(x, y, TZ0 + 0.05) for x, y in TB], 0.016, closed=True, bezier=False)
# Bustle stowage box
turret.box('paint', (0.42, 1.5, 0.34), T((-1.82, 0, TZ0 + 0.22)))
turret.box('dark', (0.44, 1.52, 0.03), T((-1.82, 0, TZ0 + 0.33)))

# ---------------------------------------------------------------------------
# CANNON_Mk2 120mm smoothbore + laser rangefinder (pitch group)
# ---------------------------------------------------------------------------
gun.box('paint', (0.32, 0.86, 0.44), T((1.62, 0, GZ)))
gun.cyl('gun', 0.15, 0.4, T((1.95, 0, GZ), X_AX), 28)
gun.cyl('gun', 0.08, 4.3, T((4.25, 0, GZ), X_AX), 28)
for x0, x1 in ((2.3, 3.3), (3.9, 4.9), (4.9, 5.9)):
    gun.cyl('gun', 0.095, x1 - x0, T(((x0 + x1) / 2, 0, GZ), X_AX), 28)
    gun.cyl('dark', 0.1, 0.035, T((x0 + 0.02, 0, GZ), X_AX), 28)
gun.cyl('accent', 0.098, 0.12, T((2.9, 0, GZ), X_AX), 28)
gun.cyl('gun', 0.1, 0.08, T((3.36, 0, GZ), X_AX), 28, r2=0.14)
gun.cyl('gun', 0.14, 0.42, T((3.6, 0, GZ), X_AX), 28)
gun.cyl('gun', 0.14, 0.08, T((3.85, 0, GZ), X_AX), 28, r2=0.1)
gun.cyl('gun', 0.09, 0.14, T((6.4, 0, GZ), X_AX), 28)
gun.cyl('rubber', 0.058, 0.02, T((6.475, 0, GZ), X_AX), 20)
gun.box('paint', (0.4, 0.3, 0.2), T((1.66, -0.05, GZ + 0.33)))
for dy in (-0.13, 0.03):
    gun.cyl('dark', 0.055, 0.05, T((1.88, dy, GZ + 0.33), X_AX), 18)
    gun.cyl('glass', 0.042, 0.015, T((1.91, dy, GZ + 0.33), X_AX), 18)
gun.cyl('dark', 0.026, 0.3, T((1.9, 0.3, GZ - 0.07), X_AX), 12)

# ---------------------------------------------------------------------------
# Build + stage
# ---------------------------------------------------------------------------
objs = [hull.build(HULL_P), turret.build(TURRET_P), gun.build(GUN_P)]

cams = tk.setup_stage(scene, {
    'front34': ((12.0, -9.8, 5.4), (0.2, 0, 1.2), 45),
    'rear34': ((-11.5, 9.4, 5.8), (-0.8, 0, 1.3), 45),
    'iso': ((13.5, -13.5, 15.5), (0.0, 0, 0.8), 55),
})
tk.save_and_render(scene, cams, OUT, 'tank_hover.blend', objs)
