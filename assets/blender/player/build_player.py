"""BATTLE TANK - Player Modular MBT "Vanguard", Blender build script (modular GLB).

Every upgrade tier is a separately named object so the game can show the parts matching the
player's current upgrades (see models.js `applyPlayerGlb`):
  Hull_Base / Turret_Base / Gun_Base       always visible
  CH1..CH5   chassis tiers (CH4 = active all-terrain tracks)
  F1..F5     hull frame tiers
  E1..E5     engine tiers (E4_Rotor spins)
  A1..A5_Hull, A1..A5_Turret   armour tiers
  C1..C4, C5_Housing + C5_Barrel_L/R   cannon tiers (C5 barrels recoil independently)
  APS_Pod_0..3, Missile_Pod, Missile_Warhead_0/1   standalone modules
  Recon_Bay, Recon_Drone_Docked   RECON_DRONE launch cradle (right turret roof) and parked drone
  Smoke_Launcher   SMOKE module: Tucha-S grenade discharger banks on both turret flanks
Agreed with the user: Standard size, satin gold + dark bronze/graphite camo, gold command
livery, commander optics mast, allied blue IFF beacons.

Axes: +X = front, +Y = left, +Z = up, 1 unit = 1 m.
Run: blender --background --factory-startup --python build_player.py -- <out_dir>
"""
import math, os, sys
from mathutils import Matrix, Vector

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
import bpy
import tankkit as tk
import missilekit as mk
from tankkit import T, Group

OUT = tk.out_dir()
scene = tk.reset_scene('Tank_Player')

CAMO = ((0.035, 0.035, 0.04), (0.55, 0.38, 0.14), (0.15, 0.085, 0.032))  # graphite / gold / bronze
tk.MATS.update({
    'paint': tk.make_mat('PLR_Paint_SatinGold', (0.9, 0.9, 0.9), (1.08, 1.06, 1.02), metal=0.7,
                         rough=(0.32, 0.5), wear=0.6, camo=(CAMO, (0.36, 0.64), 0.75),
                         worn=(0.6, 0.6, 0.58), dust=0.5),
    'trim': tk.make_mat('PLR_Trim_PolishedGold', (0.8, 0.58, 0.22), (0.9, 0.66, 0.28), metal=1.0,
                        rough=(0.15, 0.28), wear=0.3, dust=0.1, worn=(0.9, 0.75, 0.45)),
    'bronze': tk.make_mat('PLR_Bronze', (0.13, 0.075, 0.03), (0.18, 0.1, 0.04), metal=0.8,
                          rough=(0.35, 0.55), wear=0.6, dust=0.3, worn=(0.5, 0.35, 0.18)),
    'era': tk.make_mat('PLR_Composite_Graphite', (0.035, 0.035, 0.04), (0.05, 0.05, 0.055), metal=0.4,
                       rough=(0.45, 0.65), wear=0.8, dust=0.4, worn=(0.55, 0.42, 0.2), bump=0.35, nscale=5.0),
    'gun': tk.make_mat('PLR_Gun_Graphite', (0.03, 0.03, 0.033), (0.045, 0.045, 0.05), metal=0.5,
                       rough=(0.35, 0.55), wear=0.5, dust=0.2, worn=(0.5, 0.4, 0.2)),
    'dark': tk.make_mat('PLR_Track_Steel', (0.035, 0.035, 0.036), (0.06, 0.058, 0.055), metal=0.75,
                        rough=(0.45, 0.7), wear=1.0, dust=0.5, worn=(0.42, 0.41, 0.39), nscale=6.0),
    'rubber': tk.make_mat('PLR_Rubber', (0.018, 0.018, 0.018), (0.03, 0.03, 0.03), metal=0.0,
                          rough=(0.8, 0.92), wear=0.0, dust=0.6, grime=0.2, bump=0.1),
    'hydro': tk.make_mat('PLR_HydroShock_Blue', (0.04, 0.09, 0.2), (0.06, 0.12, 0.25), metal=0.6,
                         rough=(0.3, 0.45), wear=0.6, dust=0.4),
    'exhaust': tk.make_mat('PLR_Exhaust_Burnt', (0.06, 0.045, 0.035), (0.11, 0.075, 0.05), metal=0.5,
                           rough=(0.6, 0.85), wear=0.4, dust=0.2, worn=(0.2, 0.12, 0.07)),
    'drum': tk.make_mat('PLR_FuelDrum', (0.13, 0.075, 0.03), (0.17, 0.1, 0.04), metal=0.5,
                        rough=(0.45, 0.7), wear=1.0, dust=0.5, worn=(0.4, 0.3, 0.15)),
    'glass': tk.simple_mat('PLR_Optic_Glass', (0.01, 0.02, 0.03), 0.04, 0.3),
    'lamp': tk.simple_mat('PLR_Lamp_Glass', (0.55, 0.53, 0.45), 0.08),
    'taillight': tk.simple_mat('PLR_TailLight', (0.25, 0.03, 0.02), 0.15),
    'iff': tk.simple_mat('PLR_IFF_Blue', (0.05, 0.25, 0.9), 0.15),
    'glow_cyan': tk.simple_mat('PLR_Glow_Cyan', (0.2, 0.8, 1.0), 0.2),
    'glow_orange': tk.simple_mat('PLR_Glow_Orange', (1.0, 0.45, 0.08), 0.25),
})
tk.MATS.update(mk.missile_materials())

DECK = 1.55
TZ0, TZ1 = 1.64, 2.26   # turret body (dropped like the STANDARD build)
GZ = 1.94
ROOT = tk.empty('Tank_Player_Vanguard', (0, 0, 0))
HULL_P = tk.empty('Hull_Pivot', (0, 0, 0), ROOT)
TURRET_P = tk.empty('Turret_Pivot', (0, 0, DECK), HULL_P)
GUN_P = tk.empty('Gun_Pivot', (1.72, 0, GZ), TURRET_P)
X_AX = (0, math.pi / 2, 0)
Y_AX = (math.pi / 2, 0, 0)
BUILT = []          # (object, track) for tier-visibility renders


def done(group, parent, track=None, **kw):
    ob = group.build(parent, **kw)
    BUILT.append((ob, track))
    return ob


def glacis():
    g0, g1 = Vector((3.25, 0, 1.16)), Vector((2.35, 0, DECK))
    d = (g1 - g0).normalized()
    n = Vector((-d.z, 0, d.x))
    return g0, g1, d, n if n.x > 0 else -n


G0, G1, GDIR, GNRM = glacis()


def era_brick(g, M, size, key='era'):
    g.box(key, size, M)
    g.box(key, (size[0] * 0.86, size[1] * 0.86, 0.02), M @ T((0, 0, size[2] / 2 + 0.01)))
    for dx in (-size[0] * 0.3, size[0] * 0.3):
        g.cyl('dark', 0.016, 0.02, M @ T((dx, 0, size[2] / 2 + 0.024)), 8)


def bolted_plate(g, size, M, bolts=(3, 2), key='paint'):
    g.box(key, size, M)
    for i in range(bolts[0]):
        for j in range(bolts[1]):
            g.cyl('dark', 0.02, 0.022, M @ T((-size[0] / 2 + size[0] * (i + 0.5) / bolts[0],
                                              -size[1] / 2 + size[1] * (j + 0.5) / bolts[1], size[2] / 2 + 0.01)), 8)


# ===========================================================================
# BASE (always visible)
# ===========================================================================
hb = Group('Hull_Base')
hb.prism_xz('paint', [(-3.42, 0.5), (2.7, 0.5), (3.55, 1.05), (3.22, 1.19), (-3.36, 1.19)], -1.12, 1.12)
hb.prism_xz('paint', [(-3.38, 1.16), (3.25, 1.16), (2.35, DECK), (-3.3, DECK)], -1.85, 1.85)
for s in (1, -1):
    hb.box('rubber', (0.04, 0.76, 0.3), T((-3.4, s * 1.45, 1.0)))
    # Gold command livery: trim line along the sponson edge + insignia plate
    hb.tube('trim', [(-3.25, s * 1.86, 1.42), (2.4, s * 1.86, 1.42)], 0.016, bezier=False)
    hb.box('trim', (0.5, 0.02, 0.22), T((0.6, s * 1.86, 1.3)))
    hb.box('era', (0.36, 0.025, 0.14), T((0.6, s * 1.865, 1.3)))
    # Allied IFF beacons on the rear corners
    hb.cyl('dark', 0.06, 0.05, T((-3.15, s * 1.7, DECK + 0.025)), 16)
    hb.cyl('iff', 0.05, 0.08, T((-3.15, s * 1.7, DECK + 0.09)), 16)
    hp = Vector((2.72, s * 1.45, 1.42))
    hb.box('paint', (0.12, 0.1, 0.12), T(hp - Vector((0.05, 0, 0.08))))
    hb.cyl('paint', 0.085, 0.16, T(hp, X_AX), 20)
    hb.cyl('lamp', 0.07, 0.02, T(hp + Vector((0.08, 0, 0)), X_AX), 20)
    hb.box('paint', (0.08, 0.2, 0.12), T((-3.46, s * 1.55, 1.38)))
    hb.box('taillight', (0.02, 0.15, 0.07), T((-3.505, s * 1.55, 1.38)))
hb.cyl('paint', 0.3, 0.06, T((1.95, 0.0, DECK + 0.025)), 28)
for dy in (-0.22, 0.0, 0.22):
    hb.box('paint', (0.12, 0.16, 0.1), T((2.3, dy, DECK + 0.03), (0, -0.35, 0)))
    hb.box('glass', (0.02, 0.13, 0.06), T((2.36, dy, DECK + 0.05), (0, -0.35, 0)))
hb.box('paint', (0.05, 1.5, 0.52), T((-3.44, 0, 0.92)))
for i in range(6):
    hb.box('dark', (0.03, 1.36, 0.035), T((-3.47, 0, 0.72 + i * 0.08)))
# Gold chevron on the glacis
for s in (1, -1):
    p = G0.lerp(G1, 0.55) + GNRM * 0.012
    hb.box('trim', (0.08, 0.5, 0.012), tk.frame((p.x, s * 0.2, p.z), GDIR, GNRM) @ T((0, 0, 0), (0, 0, s * 0.6)))
done(hb, HULL_P)

tb = Group('Turret_Base')
tb.cyl('paint', 1.15, 0.17, T((0, 0, DECK + 0.005)), 48)
TB = [(1.75, 0.45), (1.15, 1.32), (-1.25, 1.38), (-1.95, 1.0), (-1.95, -1.0), (-1.25, -1.38), (1.15, -1.32), (1.75, -0.45)]
TT = [(-0.1 + (x + 0.1) * 0.9, y * 0.88) for x, y in TB]
tb.loft_xy('paint', TB, TZ0, TT, TZ1)
tb.tube('trim', [(x, y, TZ1 + 0.005) for x, y in TT], 0.018, closed=True, bezier=False)
tb.tube('trim', [(x, y, TZ0 + 0.06) for x, y in TB], 0.014, closed=True, bezier=False)
# Command chevron insignia on the turret flanks
for s in (1, -1):
    for k, w in enumerate((0.0, 0.14)):
        tb.box('trim', (0.32, 0.015, 0.05), T((-0.45 - w, s * 1.32, 1.95 + 0.07), (0, 0.6, 0)))
        tb.box('trim', (0.32, 0.015, 0.05), T((-0.45 - w, s * 1.32, 1.95 - 0.07), (0, -0.6, 0)))
# Commander cupola + commander optics mast (player feature)
cx, cy = -0.45, 0.6
tb.cyl('paint', 0.38, 0.18, T((cx, cy, TZ1 + 0.09)), 32)
tb.cyl('trim', 0.3, 0.06, T((cx, cy, TZ1 + 0.2)), 28)
for k in range(6):
    a = k * math.tau / 6 + 0.3
    tb.box('glass', (0.02, 0.12, 0.05), T((cx + 0.415 * math.cos(a), cy + 0.415 * math.sin(a), TZ1 + 0.12), (0, 0, a)))
# Gunner sight, left-rear antenna, IFF lights (commander mast & center-rear antenna replaced by Radar R1-R5 slot).
# No rear bustle box: it would sweep through the E4 nacelle and E5 reactor domes behind the turret.
tb.box('paint', (0.38, 0.3, 0.26), T((0.85, 0.72, TZ1 + 0.13)))
tb.box('glass', (0.02, 0.22, 0.14), T((1.05, 0.72, TZ1 + 0.12)))
tb.cyl('dark', 0.05, 0.1, T((-1.5, 0.98, TZ1 + 0.05)), 16)
tb.cyl('dark', 0.009, 1.9, T((-1.5, 0.98, TZ1 + 0.1 + 1.9 / 2)), 8, r2=0.004)
for s in (1, -1):
    tb.cyl('iff', 0.04, 0.06, T((-1.85, s * 0.92, TZ1 + 0.03)), 12)
done(tb, TURRET_P)

gb = Group('Gun_Base')
gb.box('paint', (0.36, 1.0, 0.55), T((1.9, 0, GZ)))
gb.box('trim', (0.37, 1.01, 0.03), T((1.9, 0, GZ + 0.2)))
gb.box('paint', (0.12, 0.8, 0.45), T((2.1, 0, GZ)))
done(gb, GUN_P)

# ===========================================================================
# CHASSIS tiers
# ===========================================================================
TRACK_Y = 1.45


def path_for(wheel_x, wz, wr, idler, sprocket):
    pts = []
    rr = wr + 0.03
    tk.arc(pts, wheel_x[0], wz, rr, 200, 270, 4)
    tk.arc(pts, wheel_x[-1], wz, rr, 270, 330, 4)
    tk.arc(pts, idler[0], idler[1], idler[2] + 0.03, -40, 90, 10)
    tk.arc(pts, sprocket[0], sprocket[1], sprocket[2] + 0.03, 90, 230, 10)
    return pts


def plain_link(g, M):
    g.box('dark', (0.16, 0.74, 0.045), M)
    g.box('dark', (0.04, 0.74, 0.03), M @ T((0, 0, 0.03)))
    g.box('dark', (0.08, 0.06, 0.11), M @ T((0, 0, -0.075)))


def chevron_link(g, M):
    g.box('dark', (0.17, 0.78, 0.05), M)
    for sy, ang in ((0.17, 0.55), (-0.17, -0.55)):
        g.box('dark', (0.05, 0.36, 0.04), M @ T((0, sy, 0.04), (0, 0, ang)))
    g.box('dark', (0.08, 0.06, 0.12), M @ T((0, 0, -0.08)))


def heavy_link(g, M):
    g.box('dark', (0.18, 0.8, 0.055), M)
    for sy, ang in ((0.18, 0.55), (-0.18, -0.55)):
        g.box('dark', (0.05, 0.38, 0.045), M @ T((0, sy, 0.045), (0, 0, ang)))
    for y in (-0.42, 0.42):
        g.box('dark', (0.07, 0.05, 0.07), M @ T((0.09, y, 0)))
    g.box('dark', (0.09, 0.07, 0.13), M @ T((0, 0, -0.09)))


def running_gear(g, wheel_x, wz, wr, idler, sprocket, rollers, wheel_key='paint', link=plain_link, pitch=0.18):
    for s in (1, -1):
        ty = s * TRACK_Y
        for x in wheel_x:
            for dy in (-0.2, 0.2):
                g.cyl('rubber', wr, 0.13, T((x, ty + dy, wz), Y_AX), 30)
                g.cyl(wheel_key, wr - 0.065, 0.15, T((x, ty + dy, wz), Y_AX), 30)
                g.cyl('dark', 0.11, 0.17, T((x, ty + dy, wz), Y_AX), 16)
            g.cyl('trim', 0.08, 0.05, T((x, ty + s * 0.29, wz), Y_AX), 16)
            g.beam('dark', (x, s * 1.13, wz), (x + 0.36, s * 1.13, wz + 0.22), 0.12, 0.1)
        for x in rollers:
            g.cyl('rubber', 0.07, 0.55, T((x, ty, 0.96), Y_AX), 16)
        ix, iz, ir = idler
        for dy in (-0.2, 0.2):
            g.cyl(wheel_key, ir, 0.11, T((ix, ty + dy, iz), Y_AX), 28)
        g.cyl('dark', 0.08, 0.56, T((ix, ty, iz), Y_AX), 16)
        sx, sz, sr = sprocket
        for dy in (-0.21, 0.21):
            g.cyl('dark', sr - 0.03, 0.08, T((sx, ty + dy, sz), Y_AX), 28)
            for k in range(11):
                a = k * math.tau / 11
                g.box('dark', (0.07, 0.08, 0.1), T((sx + sr * math.cos(a), ty + dy, sz + sr * math.sin(a)), (0, -a, 0)))
        g.cyl('paint', 0.14, 0.5, T((sx, ty, sz), Y_AX), 20)
        tk.lay_track(g, path_for(wheel_x, wz, wr, idler, sprocket), pitch, ty, link)


# CH1: 5-roadwheel steel tracks
g = Group('CH1')
running_gear(g, [-2.3, -1.15, 0.0, 1.15, 2.3], 0.46, 0.4, (2.98, 0.74, 0.29), (-3.02, 0.74, 0.31), (-1.15, 1.15))
done(g, HULL_P, 'CH', bevel=0)

# CH2: wide chevron treads + blue hydro-pneumatic shocks
g = Group('CH2')
running_gear(g, [-2.3, -1.15, 0.0, 1.15, 2.3], 0.46, 0.4, (2.98, 0.74, 0.29), (-3.02, 0.74, 0.31), (-1.15, 1.15),
             link=chevron_link, pitch=0.19)
for s in (1, -1):
    for x in (-2.3, -1.15, 1.15, 2.3):
        top, bot = (x + 0.3, s * 1.83, 1.13), (x + 0.06, s * 1.83, 0.51)
        mid = Vector(top).lerp(Vector(bot), 0.45)
        g.rod('hydro', top, tuple(mid), 0.055, 16)
        g.rod('trim', tuple(mid), bot, 0.03, 12)
        g.rod('dark', bot, (x, s * 1.7, 0.46), 0.04, 10)
done(g, HULL_P, 'CH', bevel=0)

# CH3: 7-roadwheel heavy torsion tracks + step plates
g = Group('CH3')
running_gear(g, [-2.55 + i * 0.85 for i in range(7)], 0.44, 0.36, (3.05, 0.74, 0.28), (-3.1, 0.76, 0.3),
             (-2.1, -0.7, 0.7, 2.1), link=heavy_link, pitch=0.19)
for s in (1, -1):
    g.box('paint', (5.9, 0.12, 0.08), T((0.0, s * 1.92, 0.98)))
    for x in (-2.4, -1.2, 0.0, 1.2, 2.4):
        g.box('dark', (0.08, 0.1, 0.18), T((x, s * 1.88, 1.06)))
done(g, HULL_P, 'CH', bevel=0)

# CH4: active all-terrain tracks - extra-wide grouser tracks on computer-controlled hydropneumatic
# struts (gold height adjusters + nitrogen accumulators), rear water-jet propulsors, wading snorkel and
# cyan terrain scanners. Crosses water, ice, sand and mud with no slowdown (components.js CH4).
def grouser_link(g, M):
    g.box('dark', (0.19, 0.88, 0.05), M)
    for dx in (-0.05, 0.05):
        g.box('dark', (0.035, 0.84, 0.075), M @ T((dx, 0, 0.055)))
    for y in (-0.46, 0.46):
        g.box('dark', (0.08, 0.05, 0.08), M @ T((0, y, 0.01)))
    g.box('dark', (0.09, 0.07, 0.13), M @ T((0, 0, -0.09)))


CH4_X = [-2.35 + i * 0.94 for i in range(6)]
CH4_WZ, CH4_WR = 0.47, 0.41
g = Group('CH4')
# Idler / sprocket tops stay under the sponsons (z 1.16) with room for the tall grousers
running_gear(g, CH4_X, CH4_WZ, CH4_WR, (3.0, 0.74, 0.29), (-3.05, 0.74, 0.29), (-1.41, 0.47, 1.41),
             wheel_key='bronze', link=grouser_link, pitch=0.2)
for s in (1, -1):
    for x in CH4_X:
        # Hydropneumatic strut outside the wheel: cylinder, gold height-adjuster ring, accumulator
        top, hub = Vector((x + 0.34, s * 1.97, 1.1)), Vector((x, s * 1.97, CH4_WZ))
        mid = top.lerp(hub, 0.5)
        g.rod('hydro', tuple(top), tuple(mid), 0.06, 16)
        g.rod('trim', tuple(mid), tuple(hub), 0.034, 12)
        g.cyl('trim', 0.085, 0.05, tk.along(tuple(top), tuple(hub))[0] @ T((0, 0, -0.08)), 18)
        g.cyl('bronze', 0.075, 0.18, T((top.x + 0.02, s * 1.97, top.z + 0.12)), 16)
        g.rod('dark', (x, s * 1.74, CH4_WZ), (x, s * 2.0, CH4_WZ), 0.05, 14)  # stub axle to the strut
    # Strut mounting rail along the sponson
    g.box('paint', (5.8, 0.1, 0.12), T((0.0, s * 1.95, 1.12)))
    # Rear water-jet propulsor low in the stern (clear of the E3 drum rack above it)
    jy, jz = s * 1.0, 0.68
    g.cyl('paint', 0.2, 0.3, T((-3.5, jy, jz), X_AX), 28)
    g.cyl('bronze', 0.16, 0.12, T((-3.69, jy, jz), X_AX), 28, r2=0.125)
    g.cyl('dark', 0.12, 0.02, T((-3.755, jy, jz), X_AX), 24)
    for k in range(3):
        g.box('dark', (0.02, 0.24, 0.022), T((-3.76, jy, jz - 0.08 + k * 0.08)))
    # Terrain scanner on each side of the nose
    g.box('paint', (0.18, 0.24, 0.13), T((3.38, s * 0.82, 1.13)))
    g.cyl('glow_cyan', 0.05, 0.02, T((3.48, s * 0.82, 1.13), X_AX), 16)
# Wading snorkel: folded up along the left rear corner of the hull
sn0, sn1 = Vector((-3.0, 1.98, 1.2)), Vector((-3.0, 1.98, 2.25))
g.rod('paint', tuple(sn0), tuple(sn1), 0.075, 18)
g.box('paint', (0.16, 0.12, 0.08), T((-3.0, 1.91, 1.35)))
g.box('paint', (0.16, 0.12, 0.08), T((-3.0, 1.91, 1.95)))
g.cyl('trim', 0.09, 0.05, T(tuple(sn1 + Vector((0, 0, 0.02)))), 18)
g.box('bronze', (0.2, 0.18, 0.12), T(tuple(sn1 + Vector((0.04, 0, 0.11)))))
g.box('dark', (0.02, 0.14, 0.08), T(tuple(sn1 + Vector((0.145, 0, 0.11)))))
done(g, HULL_P, 'CH', bevel=0)

# CH5: quad-track articulated bogies + subtle under-hull hover trim
g = Group('CH5')
for s in (1, -1):
    for cxb in (-1.75, 1.75):
        wx = [cxb - 0.75, cxb, cxb + 0.75]
        idl, spr = (cxb + 1.25, 0.6, 0.24), (cxb - 1.25, 0.6, 0.24)
        for x in wx:
            for dy in (-0.2, 0.2):
                g.cyl('rubber', 0.3, 0.12, T((x, s * TRACK_Y + dy, 0.36), Y_AX), 24)
                g.cyl('paint', 0.24, 0.14, T((x, s * TRACK_Y + dy, 0.36), Y_AX), 24)
        for p_, r_ in ((idl, 0.24), (spr, 0.24)):
            g.cyl('dark', r_, 0.5, T((p_[0], s * TRACK_Y, p_[1]), Y_AX), 22)
        tk.lay_track(g, path_for(wx, 0.36, 0.3, idl, spr), 0.17, s * TRACK_Y, heavy_link)
        g.box('paint', (2.4, 0.16, 0.18), T((cxb, s * 1.18, 0.62)))
        g.cyl('trim', 0.14, 0.3, T((cxb, s * 1.2, 0.62), Y_AX), 18)
    g.box('glow_cyan', (6.2, 0.04, 0.03), T((0.0, s * 1.05, 0.48)))
done(g, HULL_P, 'CH', bevel=0)

# ===========================================================================
# FRAME tiers
# ===========================================================================
g = Group('F1')   # welded monocoque + tow shackles
g.rod('paint', (2.35, -1.85, DECK + 0.005), (2.35, 1.85, DECK + 0.005), 0.022)
g.rod('paint', (3.55, -1.12, 1.05), (3.55, 1.12, 1.05), 0.022)
for s in (1, -1):
    g.rod('paint', (-3.3, s * 1.85, DECK + 0.005), (2.35, s * 1.85, DECK + 0.005), 0.018)
    for x, z in ((3.5, 0.82), (-3.5, 0.62)):
        g.tube('dark', [(x + 0.1 * math.cos(a), s * 0.78, z + 0.1 * math.sin(a)) for a in [i * math.pi / 4 for i in range(8)]], 0.024, closed=True)
done(g, HULL_P, 'F')

g = Group('F2')   # tubular bull-bar + side grab rails
for z in (0.68, 0.98):
    g.tube('trim', [(3.25, -1.3, z), (3.68, -1.22, z), (3.82, -0.65, z), (3.82, 0.65, z), (3.68, 1.22, z), (3.25, 1.3, z)], 0.05)
for y in (-1.05, -0.45, 0.45, 1.05):
    x = 3.78 if abs(y) < 0.8 else 3.74
    g.rod('paint', (x, y, 0.6), (x - 0.03, y, 1.12), 0.042)
    g.rod('paint', (x - 0.03, y, 0.83), (3.08, y, 0.83), 0.038)
for s in (1, -1):
    g.tube('trim', [(-1.3, s * 1.86, 1.36), (-1.2, s * 1.92, 1.45), (1.2, s * 1.92, 1.45), (1.3, s * 1.86, 1.36)], 0.022, bezier=False)
done(g, HULL_P, 'F')

g = Group('F3')   # reinforced heavy frame: front beam, side rails, gussets
g.box('paint', (0.2, 2.3, 0.16), T((3.5, 0, 0.98)))
for y in (-0.75, 0.0, 0.75):
    g.cyl('trim', 0.035, 0.03, T((3.61, y, 0.98), X_AX), 10)
for s in (1, -1):
    g.box('bronze', (6.2, 0.08, 0.12), T((-0.2, s * 1.87, 1.24)))
    g.box('paint', (0.32, 0.12, 0.24), T((3.3, s * 1.08, 0.95), (0, 0, s * 0.5)))
done(g, HULL_P, 'F')

g = Group('F4')   # external composite exo-truss roll-cage
for s in (1, -1):
    g.tube('bronze', [(-3.2, s * 1.92, 1.72), (2.2, s * 1.92, 1.72)], 0.035, bezier=False)
    g.tube('bronze', [(-3.2, s * 1.92, 1.3), (2.4, s * 1.92, 1.3)], 0.03, bezier=False)
    for x in (-3.0, -1.6, -0.2, 1.2, 2.2):
        g.rod('bronze', (x, s * 1.92, 1.3), (x, s * 1.92, 1.72), 0.03)
    for x0, x1 in ((-3.0, -1.6), (-0.2, 1.2)):
        g.rod('bronze', (x0, s * 1.92, 1.3), (x1, s * 1.92, 1.72), 0.024)
g.tube('bronze', [(2.2, -1.92, 1.72), (2.6, -1.4, 1.62), (2.6, 1.4, 1.62), (2.2, 1.92, 1.72)], 0.035)
done(g, HULL_P, 'F')

g = Group('F5')   # Titan serrated siege ram prow + armoured sponsons
ram = [(3.3, 0.45), (4.35, 0.62), (3.35, 1.12)]
g.prism_xz('paint', ram, -1.2, 1.2)
for y in [-1.0 + i * 0.4 for i in range(6)]:
    g.box('trim', (0.18, 0.12, 0.12), T((4.38, y, 0.62), (0, 0, math.pi / 4)))
for s in (1, -1):
    g.prism_xz('paint', [(-3.0, 1.18), (2.6, 1.18), (2.9, 1.42), (-2.9, 1.48)], s * 1.86, s * 2.08)
    g.box('trim', (5.4, 0.02, 0.04), T((-0.1, s * 2.09, 1.33)))
done(g, HULL_P, 'F')

# ===========================================================================
# ENGINE tiers (rear deck x -3.3..-1.5)
# ===========================================================================
g = Group('E1')   # standard diesel louvers + exhaust pipes
g.box('paint', (1.5, 1.4, 0.05), T((-2.35, 0, DECK + 0.025)))
for i in range(9):
    g.box('dark', (0.1, 1.25, 0.02), T((-2.95 + i * 0.15, 0, DECK + 0.06), (0, 0.4, 0)))
for s in (1, -1):
    g.tube('exhaust', [(-3.2, s * 1.4, DECK - 0.1), (-3.45, s * 1.4, DECK - 0.15), (-3.55, s * 1.4, DECK - 0.3)], 0.05)
done(g, HULL_P, 'E')

g = Group('E2')   # V8 turbo hood + air filters + side mufflers
g.loft_xy('paint', [(-3.08, -0.78), (-1.48, -0.78), (-1.48, 0.78), (-3.08, 0.78)], DECK, [(-3.0, -0.7), (-1.58, -0.7), (-1.58, 0.7), (-3.0, 0.7)], DECK + 0.07)
for i in range(8):
    g.box('dark', (0.11, 1.2, 0.02), T((-2.9 + i * 0.16, 0, DECK + 0.085), (0, 0.45, 0)))
for s in (1, -1):
    g.cyl('paint', 0.17, 0.38, T((-2.98, s * 1.12, DECK + 0.19)), 24)
    g.cyl('trim', 0.19, 0.05, T((-2.98, s * 1.12, DECK + 0.405)), 24)
    g.cyl('exhaust', 0.13, 0.95, T((-2.78, s * 1.62, DECK + 0.17), X_AX), 22)
    g.tube('exhaust', [(-3.24, s * 1.62, DECK + 0.17), (-3.42, s * 1.68, DECK + 0.15), (-3.55, s * 1.78, DECK + 0.05)], 0.05)
done(g, HULL_P, 'E')

g = Group('E3')   # V12 twin-intercooler + 4 exhaust stacks + rear fuel drums
for s in (1, -1):
    cy = s * 0.42
    for i in range(9):
        g.box('dark', (0.06, 0.6, 0.015), T((-2.95 + i * 0.15, cy, DECK + 0.04), (0, 0.5, 0)))
    for y in (cy - 0.32, cy + 0.32):
        g.box('paint', (1.4, 0.04, 0.06), T((-2.35, y, DECK + 0.03)))
    for y in (s * 1.3, s * 1.6):
        g.cyl('exhaust', 0.055, 0.75, T((-3.0, y, DECK + 0.38)), 16)
        g.cyl('trim', 0.07, 0.3, T((-3.0, y, DECK + 0.32)), 16)
    g.cyl('drum', 0.26, 0.78, T((-3.75, s * 0.45, 1.2), Y_AX), 28)
    for off in (-0.2, 0.2):
        g.cyl('drum', 0.27, 0.03, T((-3.75, s * 0.45 + off, 1.2), Y_AX), 28)
g.beam('dark', (-3.45, 0, 0.95), (-4.0, 0, 0.95), 0.08, 1.6)
done(g, HULL_P, 'E')

g = Group('E4')   # gas-turbine nacelle with glowing jet nozzle
g.cyl('paint', 0.42, 1.5, T((-2.6, 0, DECK + 0.32), X_AX), 32)
g.cyl('trim', 0.44, 0.06, T((-1.88, 0, DECK + 0.32), X_AX), 32)
g.cyl('bronze', 0.3, 0.35, T((-3.5, 0, DECK + 0.32), X_AX), 28, r2=0.24)
g.cyl('glow_orange', 0.2, 0.04, T((-3.69, 0, DECK + 0.32), X_AX), 24)
g.cyl('dark', 0.32, 0.12, T((-2.2, 0, DECK + 0.76)), 28)
for s in (1, -1):
    g.beam('paint', (-2.6, s * 0.3, DECK), (-2.6, s * 0.3, DECK + 0.15), 0.6, 0.12)
done(g, HULL_P, 'E')
r = Group('E4_Rotor')
rc = Vector((-2.2, 0, DECK + 0.83))
r.cyl('trim', 0.06, 0.05, T(rc), 14)
for k in range(8):
    a = k * math.tau / 8
    r.box('bronze', (0.22, 0.06, 0.01), T(rc + Vector((0.14 * math.cos(a), 0.14 * math.sin(a), 0)), (0.35, 0, a)))
done(r, HULL_P, 'E4', bevel=0, origin=rc)

g = Group('E5')   # twin-core fusion reactor domes + dual plasma thrusters
for s in (1, -1):
    c = (-2.45, s * 0.6, DECK)
    g.cyl('paint', 0.42, 0.14, T((c[0], c[1], DECK + 0.07)), 32)
    g.cyl('trim', 0.44, 0.03, T((c[0], c[1], DECK + 0.15)), 32)
    g.cyl('era', 0.36, 0.3, T((c[0], c[1], DECK + 0.3)), 32, r2=0.12)
    g.cyl('glow_cyan', 0.37, 0.04, T((c[0], c[1], DECK + 0.24)), 32)
    g.cyl('bronze', 0.2, 0.45, T((-3.5, s * 0.75, 1.2), X_AX), 24, r2=0.15)
    g.cyl('glow_cyan', 0.14, 0.03, T((-3.73, s * 0.75, 1.2), X_AX), 22)
done(g, HULL_P, 'E')

# ===========================================================================
# ARMOUR tiers (hull + turret parts share the tier)
# ===========================================================================
TBF = [Vector((TB[0][0], TB[0][1], 0)), Vector((TB[1][0], TB[1][1], 0))]


def cheek_frames(s, t_list, zz, push=0.08):
    a = Vector((TB[0][0], s * TB[0][1], 0))
    b = Vector((TB[1][0], s * TB[1][1], 0))
    d = (b - a).normalized()
    n = Vector((d.y, -d.x, 0)) * s
    if n.x < 0:
        n = -n
    return [(tk.frame((p.x, p.y, zz), d, n + Vector((0, 0, 0.15)))) for p in [a.lerp(b, t) + n * push for t in t_list]]


g = Group('A1_Hull')   # rolled homogeneous: thickened glacis plate with lifting eyes
p = G0.lerp(G1, 0.45) + GNRM * 0.025
g.box('paint', (0.75, 3.2, 0.05), tk.frame(p, GDIR, GNRM))
for y in (-1.3, 1.3):
    g.tube('dark', [(p.x - 0.05, y, p.z + 0.03), (p.x, y, p.z + 0.1), (p.x + 0.05, y, p.z + 0.03)], 0.016)
done(g, HULL_P, 'A')
g = Group('A1_Turret')
for s in (1, -1):
    for M in cheek_frames(s, (0.5,), 1.95, 0.03):
        g.box('paint', (0.8, 0.45, 0.04), M)
done(g, TURRET_P, 'A')

g = Group('A2_Hull')   # bolted appliqué + side skirts
for y in (-0.95, 0.0, 0.95):
    bolted_plate(g, (0.78, 0.86, 0.06), tk.frame(G0.lerp(G1, 0.5) + GNRM * 0.04 + Vector((0, y, 0)), GDIR, GNRM), (3, 3))
for s in (1, -1):
    for i in range(6):
        x = -2.9 + i * 1.0
        g.box('paint', (0.97, 0.04, 0.42), T((x + 0.5, s * 1.9, 0.98)))
        for bx in (x + 0.2, x + 0.8):
            g.cyl('dark', 0.02, 0.03, T((bx, s * 1.925, 1.1), Y_AX), 8)
done(g, HULL_P, 'A')
g = Group('A2_Turret')
for s in (1, -1):
    for M in cheek_frames(s, (0.3, 0.72), 1.95, 0.06):
        bolted_plate(g, (0.5, 0.5, 0.06), M, (2, 2))
done(g, TURRET_P, 'A')

g = Group('A3_Hull')   # Kontakt-5 ERA wedges + ERA skirts
for row, t in enumerate((0.2, 0.5, 0.8)):
    p = G0.lerp(G1, t) + GNRM * 0.06
    for col in range(7):
        y = -1.5 + col * 0.5 + (0.12 if row % 2 else 0)
        if abs(y) < 1.75:
            era_brick(g, tk.frame((p.x, y, p.z), GDIR, GNRM), (0.32, 0.44, 0.09))
for s in (1, -1):
    for i in range(6):
        x = -2.9 + i * 1.0
        g.box('paint', (0.97, 0.04, 0.42), T((x + 0.5, s * 1.9, 0.98)))
        if i >= 3:
            era_brick(g, tk.frame((x + 0.5, s * 1.97, 0.98), (1, 0, 0), (0, s, 0)), (0.42, 0.22, 0.09))
done(g, HULL_P, 'A')
g = Group('A3_Turret')
for s in (1, -1):
    for zz in (1.8, 2.08):
        for M in cheek_frames(s, (0.15, 0.42, 0.69, 0.93), zz, 0.1):
            era_brick(g, M, (0.3, 0.26, 0.11))
    g.box('paint', (0.3, 0.34, 0.14), T((1.0, s * 1.38, 2.18)))
    for k in range(3):
        base = Vector((0.92 + k * 0.09, s * (1.42 + k * 0.03), 2.23))
        g.rod('paint', tuple(base), tuple(base + Vector((0.26, s * 0.13, 0.2))), 0.045, 14)
done(g, TURRET_P, 'A')

g = Group('A4_Hull')   # Chobham composite glacis + composite skirts + rear slat screens
p = G0.lerp(G1, 0.5) + GNRM * 0.11
g.box('era', (1.0, 3.4, 0.2), tk.frame(p, GDIR, GNRM))
for s in (1, -1):
    g.box('era', (5.2, 0.12, 0.5), T((0.3, s * 1.93, 0.98)))
    for i in range(8):
        g.box('dark', (0.03, 0.03, 0.55), T((-3.6, s * (0.25 + i * 0.2), 1.05)))
    g.box('dark', (0.03, 1.7, 0.03), T((-3.6, s * 0.95, 1.3)))
    g.box('dark', (0.03, 1.7, 0.03), T((-3.6, s * 0.95, 0.8)))
done(g, HULL_P, 'A')
g = Group('A4_Turret')
for s in (1, -1):
    a = Vector((TB[0][0], s * TB[0][1], 0))
    b = Vector((TB[1][0], s * TB[1][1], 0))
    mid = a.lerp(b, 0.5)
    g.prism_xz('era', [(mid.x - 0.45, 1.68), (mid.x + 0.55, 1.68), (mid.x + 0.85, 1.95), (mid.x + 0.55, 2.22), (mid.x - 0.45, 2.22)],
               s * 0.45, s * 1.3)
for x in (-0.2, 0.3):
    for y in (-0.3, 0.3):
        era_brick(g, T((x, y, TZ1 + 0.06)), (0.4, 0.4, 0.07))
done(g, TURRET_P, 'A')

g = Group('A5_Hull')   # Relikt V-glacis citadel + wrap-around reactive pods
for s in (1, -1):
    g.prism_xz('era', [(2.35, 1.56), (3.3, 1.16), (3.75, 1.02), (3.7, 1.22), (2.5, 1.7)], 0.0, s * 1.85)
    for i in range(7):
        x = -2.8 + i * 0.85
        era_brick(g, tk.frame((x, s * 1.95, 1.0), (1, 0, 0), (0, s, 0)), (0.75, 0.48, 0.16))
g.box('trim', (0.04, 0.06, 0.6), T((3.05, 0, 1.45), (0, 0.9, 0)))
done(g, HULL_P, 'A')
g = Group('A5_Turret')
for s in (1, -1):
    for zz in (1.8, 2.12):
        for M in cheek_frames(s, (0.12, 0.38, 0.64, 0.9), zz, 0.16):
            era_brick(g, M, (0.32, 0.34, 0.2))
    for x in (-0.2, -0.8):
        era_brick(g, tk.frame((x, s * 1.43, 1.95), (1, 0, 0), (0, s, 0.1)), (0.55, 0.45, 0.16))
done(g, TURRET_P, 'A')

# ===========================================================================
# CANNON tiers (gun pitch group; mantlet lives in Gun_Base)
# ===========================================================================
MUZZLE_X = {}


def barrel(g, r, x0, x1, extra=None):
    g.cyl('gun', r, x1 - x0, T(((x0 + x1) / 2, 0, GZ), X_AX), 28)


g = Group('C1')   # 105mm rifled
g.cyl('gun', 0.15, 0.4, T((2.35, 0, GZ), X_AX), 28)
barrel(g, 0.07, 2.5, 6.5)
g.cyl('gun', 0.072, 0.08, T((4.1, 0, GZ), X_AX), 28, r2=0.11)
g.cyl('gun', 0.11, 0.38, T((4.33, 0, GZ), X_AX), 28)
g.cyl('gun', 0.11, 0.08, T((4.56, 0, GZ), X_AX), 28, r2=0.072)
g.cyl('trim', 0.074, 0.1, T((3.0, 0, GZ), X_AX), 24)
g.cyl('rubber', 0.05, 0.02, T((6.51, 0, GZ), X_AX), 18)
MUZZLE_X['C1'] = 6.52
done(g, GUN_P, 'C')

g = Group('C2')   # 120mm smoothbore + laser rangefinder
g.cyl('gun', 0.17, 0.5, T((2.4, 0, GZ), X_AX), 28)
barrel(g, 0.085, 2.65, 7.1)
for x0, x1 in ((2.85, 3.95), (4.6, 5.6), (5.6, 6.6)):
    g.cyl('gun', 0.1, x1 - x0, T(((x0 + x1) / 2, 0, GZ), X_AX), 28)
    g.cyl('trim', 0.106, 0.04, T((x0 + 0.02, 0, GZ), X_AX), 28)
g.cyl('gun', 0.15, 0.45, T((4.27, 0, GZ), X_AX), 28)
g.cyl('gun', 0.095, 0.16, T((7.12, 0, GZ), X_AX), 28)
g.cyl('rubber', 0.062, 0.02, T((7.2, 0, GZ), X_AX), 18)
g.box('paint', (0.46, 0.34, 0.22), T((1.95, -0.05, GZ + 0.39)))
for dy in (-0.14, 0.04):
    g.cyl('glass', 0.05, 0.02, T((2.19, dy, GZ + 0.39), X_AX), 16)
MUZZLE_X['C2'] = 7.21
done(g, GUN_P, 'C')

g = Group('C3')   # 130mm octagonal thermal shroud + coaxial MG
g.cyl('gun', 0.18, 0.5, T((2.4, 0, GZ), X_AX), 28)
g.cyl('gun', 0.13, 4.6, T((4.95, 0, GZ), X_AX), 8, smooth=False)
for x in (3.0, 4.2, 5.4, 6.6):
    g.cyl('trim', 0.14, 0.05, T((x, 0, GZ), X_AX), 8, smooth=False)
g.cyl('gun', 0.1, 0.4, T((7.45, 0, GZ), X_AX), 28)
g.cyl('rubber', 0.07, 0.02, T((7.66, 0, GZ), X_AX), 18)
g.cyl('dark', 0.03, 0.6, T((2.4, 0.3, GZ - 0.1), X_AX), 12)
g.box('gun', (0.3, 0.1, 0.1), T((2.2, 0.3, GZ - 0.1)))
MUZZLE_X['C3'] = 7.67
done(g, GUN_P, 'C')

g = Group('C4')   # 140mm heavy siege gun, hydro-recoil cylinders, rails, muzzle brake
g.cyl('gun', 0.22, 0.5, T((2.4, 0, GZ), X_AX), 28)
barrel(g, 0.115, 2.65, 7.4)
for dy in (-0.24, 0.24):
    g.cyl('hydro', 0.085, 1.5, T((3.3, dy, GZ + 0.04), X_AX), 22)
    g.cyl('trim', 0.1, 0.1, T((4.05, dy, GZ + 0.04), X_AX), 22)
for dy in (-0.16, 0.16):
    g.box('dark', (2.8, 0.035, 0.06), T((5.6, dy, GZ + 0.06)))
g.cyl('gun', 0.17, 0.55, T((7.6, 0, GZ), X_AX), 28)
for x in (7.46, 7.74):
    g.box('dark', (0.13, 0.36, 0.2), T((x, 0, GZ)))
g.cyl('rubber', 0.09, 0.02, T((7.885, 0, GZ), X_AX), 18)
MUZZLE_X['C4'] = 7.9
done(g, GUN_P, 'C')

C5_Y = 0.54   # 0.14 game units apart at scale 0.26 (engine offsets the muzzle flash by +/-0.14)
g = Group('C5_Housing')   # twin-linked cradle
g.box('gun', (0.9, 1.5, 0.5), T((2.45, 0, GZ)))
g.box('trim', (0.92, 1.52, 0.03), T((2.45, 0, GZ + 0.25)))
g.cyl('glow_cyan', 0.06, 0.04, T((2.92, 0, GZ + 0.12), X_AX), 14)
done(g, GUN_P, 'C')
for s, n in ((1, 'C5_Barrel_L'), (-1, 'C5_Barrel_R')):
    g = Group(n)
    y = s * C5_Y
    g.cyl('gun', 0.1, 4.8, T((5.3, y, GZ), X_AX), 28)
    g.cyl('gun', 0.14, 0.6, T((3.1, y, GZ), X_AX), 28)
    g.cyl('trim', 0.12, 0.06, T((4.4, y, GZ), X_AX), 24)
    g.cyl('gun', 0.14, 0.45, T((7.68, y, GZ), X_AX), 28)
    g.box('dark', (0.12, 0.3, 0.16), T((7.68, y, GZ)))
    g.cyl('rubber', 0.07, 0.02, T((7.91, y, GZ), X_AX), 18)
    done(g, GUN_P, 'C5B')
MUZZLE_X['C5'] = 7.92

# ===========================================================================
# MODULES: APS pods (spin in place) and ATGM pod with warheads
# ===========================================================================
for i, (x, s) in enumerate(((2.05, 1), (2.05, -1), (-1.65, 1), (-1.65, -1))):
    g = Group(f'APS_Pod_{i}')
    c = Vector((x, s * 1.6, DECK + 0.14))
    g.cyl('paint', 0.16, 0.22, T(c), 20)
    g.cyl('trim', 0.17, 0.03, T(c + Vector((0, 0, 0.1))), 20)
    g.box('era', (0.16, 0.12, 0.08), T(c + Vector((0.12, 0, 0.03))))
    g.cyl('glass', 0.035, 0.01, T(c + Vector((0.2, 0, 0.03)), X_AX), 12)
    for k in (-0.05, 0.05):
        g.cyl('dark', 0.035, 0.22, T(c + Vector((0.0, k, 0.16)), (0, -0.5, 0)), 12)
    done(g, HULL_P, 'MOD', bevel=0.006, origin=c)

# ATGM launcher: armoured twin-canister box on a roof pedestal over the left turret side, after the
# Puma's MELLS launcher and the Bradley's TOW box. Two sealed canisters fire through the front face;
# the armoured front door is raised. Missile_Warhead_0 (inboard) / _1 (outboard) are the seeker noses
# seen in the canister mouths; the game hides one per spent missile, leaving the mouth empty.
POD_LEN, POD_H, POD_Y = 1.08, 0.28, (1.0, 1.44)
POD_ELEV = math.radians(4)
CAN_Y, CAN_Z, CAN_R = (1.11, 1.33), 0.1, 0.08
POD_B = T((-1.0, 0, 2.36)) @ Matrix.Rotation(-POD_ELEV, 4, 'Y')   # rear-bottom pivot, front raised


def pod(x, y, z):
    return POD_B @ Vector((x, y, z))


def pod_m(loc, rot=(0, 0, 0)):
    return POD_B @ T(loc, rot)


g = Group('Missile_Pod')
L, H = POD_LEN, POD_H
side = [(0, 0), (L, 0), (L, 0.2), (L - 0.09, H), (0.07, H), (0, 0.22)]       # chamfered side profile
g.prism_xz('paint', [(p.x, p.z) for p in (pod(x, 0, z) for x, z in side)], *POD_Y)
mid_y = sum(POD_Y) / 2
width = POD_Y[1] - POD_Y[0]
# front: canister mouths with rims, dark bores
for y in CAN_Y:
    g.cyl('gun', CAN_R + 0.012, 0.055, pod_m((L + 0.017, y, CAN_Z), X_AX), 24, caps=False, smooth=True)
    g.cyl('gun', CAN_R + 0.012, 0.012, pod_m((L + 0.042, y, CAN_Z), X_AX), 24, r2=CAN_R + 0.004)
    g.cyl('dark', CAN_R, 0.05, pod_m((L + 0.02, y, CAN_Z), X_AX), 24, caps=False)
    g.cyl('dark', CAN_R, 0.004, pod_m((L - 0.012, y, CAN_Z), X_AX), 24)
g.box('gun', (0.02, 0.05, 0.12), pod_m((L + 0.008, mid_y, CAN_Z)))           # web between the mouths
# raised armoured front door, hinged on the chamfer edge, with two gas struts
DOOR = math.radians(72)
hinge = (L - 0.09, H + 0.01)
door_m = pod_m((hinge[0], mid_y, hinge[1])) @ Matrix.Rotation(-DOOR, 4, 'Y')
g.box('paint', (0.25, width + 0.02, 0.03), door_m @ T((0.125, 0, 0.0)))
g.box('trim', (0.012, width + 0.03, 0.035), door_m @ T((0.25, 0, 0.0)))     # gold lip
for y in (POD_Y[0] + 0.05, POD_Y[1] - 0.05):
    g.cyl('gun', 0.022, width * 0.2, door_m @ T((0.0, y - mid_y, 0.0), Y_AX), 12)  # hinge knuckles
for y in (POD_Y[0] - 0.012, POD_Y[1] + 0.012):
    g.rod('gun', pod(L - 0.3, y, H - 0.06), door_m @ Vector((0.16, y - mid_y, 0.0)), 0.011, 10)
    g.box('gun', (0.04, 0.02, 0.04), pod_m((L - 0.3, y, H - 0.06)))
# sides: panel seams, bolt rows, lifting handle, gold top edge
for y, s in ((POD_Y[1], 1), (POD_Y[0], -1)):
    for x in (0.36, 0.72):
        g.box('dark', (0.012, 0.01, H - 0.06), pod_m((x, y + s * 0.003, H / 2)))
    for k in range(9):
        g.cyl('gun', 0.012, 0.012, pod_m((0.08 + k * 0.115, y + s * 0.004, 0.035), Y_AX), 8)
    g.box('trim', (L - 0.17, 0.02, 0.02), pod_m((0.07 + (L - 0.16) / 2, y, H - 0.005)))
for x in (0.42, 0.66):
    g.rod('gun', pod(x, POD_Y[1], 0.17), pod(x, POD_Y[1] + 0.05, 0.17), 0.011, 8)
g.rod('gun', pod(0.42, POD_Y[1] + 0.05, 0.17), pod(0.66, POD_Y[1] + 0.05, 0.17), 0.011, 8)
# top: raised reload hatch, lifting eyes, ventilation louvres
g.box('paint', (0.42, width - 0.1, 0.02), pod_m((0.42, mid_y, H + 0.01)))
for x in (0.16, 0.86):
    g.cyl('gun', 0.024, 0.01, pod_m((x, mid_y, H + 0.02), Y_AX), 12, r2=0.024)
for k in range(4):
    g.box('dark', (0.025, width - 0.18, 0.012), pod_m((0.7 + k * 0.045, mid_y, H + 0.004)))
# rear: canister end caps and umbilical connector
for y in CAN_Y:
    g.cyl('gun', CAN_R - 0.005, 0.03, pod_m((-0.012, y, CAN_Z), X_AX), 20)
    g.cyl('trim', CAN_R - 0.02, 0.012, pod_m((-0.032, y, CAN_Z), X_AX), 20)
g.box('dark', (0.04, 0.08, 0.06), pod_m((-0.02, mid_y, 0.2)))
# mount: pedestal with trunnion on the roof, elevation ram and cable conduit
g.box('gun', (0.36, 0.18, 0.14), T((-0.6, 1.08, 2.31)))
g.cyl('trim', 0.035, 0.24, T((-0.6, 1.08, 2.37), Y_AX), 16)
g.box('gun', (0.1, 0.1, 0.03), T((-0.1, 1.1, 2.27)))
ram_top = pod(0.95, 1.1, 0.0)
ram_mid = Vector((-0.1, 1.1, 2.28)).lerp(ram_top, 0.55)
g.rod('gun', (-0.1, 1.1, 2.28), ram_mid, 0.028, 12)
g.rod('trim', ram_mid, ram_top, 0.016, 10)
c0 = pod(-0.04, mid_y, 0.2)
g.tube('dark', [c0, c0 + Vector((-0.08, -0.05, -0.04)), Vector((-1.16, 1.0, 2.3)), Vector((-1.1, 0.92, 2.25))], 0.018)
done(g, TURRET_P, 'MOD', bevel=0.004)
for i, y in enumerate(CAN_Y):
    g = Group(f'Missile_Warhead_{i}')
    M = POD_B @ Matrix.Translation((L - 0.03, y, CAN_Z))
    mk.lathe(g, 'msl_band', M, [(0, -0.015), (0.052, -0.015), (0.052, 0.0), (0, 0.0)])
    mk.lathe(g, 'msl_glass', M, [(0, 0.0), (0.054, 0.0), (0.05, 0.012), (0.042, 0.022), (0.028, 0.03),
                                  (0.012, 0.034), (0, 0.035)])
    done(g, TURRET_P, 'MOD', bevel=0)

# RECON_DRONE bay: low armoured launch cradle on the right turret roof, mirroring the ATGM pod.
# Recon_Bay is the cradle; Recon_Drone_Docked is the quadrotor parked on its landing pad, which the
# game hides while the drone is out on a mission.
BAY_X, BAY_Y = (-1.05, -0.05), (-0.63, -1.15)
BAY_Z0, BAY_Z1 = TZ1 + 0.03, TZ1 + 0.2
bx = sum(BAY_X) / 2
by = sum(BAY_Y) / 2
bw = abs(BAY_Y[1] - BAY_Y[0])
bl = BAY_X[1] - BAY_X[0]
g = Group('Recon_Bay')
g.box('gun', (bl - 0.1, bw - 0.08, 0.05), T((bx, by, TZ1 + 0.02)))                      # roof plinth
profile = [(BAY_X[0], BAY_Z0), (BAY_X[1] - 0.12, BAY_Z0), (BAY_X[1], BAY_Z0 + 0.08),
           (BAY_X[1] - 0.06, BAY_Z1), (BAY_X[0] + 0.04, BAY_Z1), (BAY_X[0], BAY_Z1 - 0.04)]
g.prism_xz('paint', profile, *BAY_Y)
# recessed landing pad with gold rim and cyan corner beacons
g.box('dark', (bl - 0.22, bw - 0.14, 0.014), T((bx - 0.02, by, BAY_Z1 + 0.004)))
for y in BAY_Y:
    g.box('trim', (bl - 0.14, 0.02, 0.02), T((bx - 0.02, y, BAY_Z1 - 0.005)))
for x in (BAY_X[0] + 0.12, BAY_X[1] - 0.16):
    g.box('trim', (0.02, bw - 0.14, 0.012), T((x, by, BAY_Z1 + 0.012)))
    for y in (BAY_Y[0] - 0.06, BAY_Y[1] + 0.06):
        g.cyl('glow_cyan', 0.018, 0.016, T((x, y, BAY_Z1 + 0.014)), 12)
# low guard rails along both long edges
for y in (BAY_Y[0] - 0.02, BAY_Y[1] + 0.02):
    for x in (BAY_X[0] + 0.1, bx, BAY_X[1] - 0.2):
        g.cyl('gun', 0.01, 0.07, T((x, y, BAY_Z1 + 0.035)), 8)
    g.rod('gun', (BAY_X[0] + 0.1, y, BAY_Z1 + 0.07), (BAY_X[1] - 0.2, y, BAY_Z1 + 0.07), 0.01, 8)
# sides: panel seams and bolt rows; front chamfer: cooling louvres
for y, s in ((BAY_Y[0], 1), (BAY_Y[1], -1)):
    for x in (bx - 0.25, bx + 0.25):
        g.box('dark', (0.012, 0.01, BAY_Z1 - BAY_Z0 - 0.05), T((x, y + s * 0.003, (BAY_Z0 + BAY_Z1) / 2)))
    for k in range(8):
        g.cyl('gun', 0.011, 0.012, T((BAY_X[0] + 0.08 + k * 0.12, y + s * 0.004, BAY_Z0 + 0.035), Y_AX), 8)
for k in range(4):
    g.box('dark', (0.012, bw - 0.12, 0.02), T((BAY_X[1] - 0.03 - k * 0.012, by, BAY_Z0 + 0.05 + k * 0.025)))
# datalink: small radome and whip antenna on the rear-outboard corner, cable conduit into the turret
g.cyl('gun', 0.05, 0.03, T((BAY_X[0] + 0.07, BAY_Y[1] + 0.08, BAY_Z1 + 0.015)), 14)
g.cyl('glass', 0.04, 0.05, T((BAY_X[0] + 0.07, BAY_Y[1] + 0.08, BAY_Z1 + 0.055)), 14, r2=0.015)
g.cyl('dark', 0.006, 0.5, T((BAY_X[0] + 0.02, BAY_Y[0] - 0.03, BAY_Z1 + 0.25)), 8, r2=0.003)
g.tube('dark', [(BAY_X[0] - 0.01, by, BAY_Z0 + 0.06), (BAY_X[0] - 0.08, by + 0.06, BAY_Z0 + 0.02),
                (BAY_X[0] - 0.1, by + 0.2, TZ1 + 0.01)], 0.016)
done(g, TURRET_P, 'MOD', bevel=0.004)

g = Group('Recon_Drone_Docked')
dz = BAY_Z1 + 0.012
dx = bx - 0.02
g.box('gun', (0.22, 0.12, 0.06), T((dx, by, dz + 0.07)))                                  # fuselage
g.box('paint', (0.18, 0.1, 0.02), T((dx, by, dz + 0.11)))                                 # battery lid
g.cyl('glass', 0.03, 0.03, T((dx + 0.11, by, dz + 0.06), X_AX), 14)                       # sensor ball
g.cyl('glow_cyan', 0.012, 0.01, T((dx - 0.1, by, dz + 0.1)), 10)
for sx in (1, -1):
    for sy in (1, -1):
        tip = Vector((dx + sx * 0.16, by + sy * 0.16, dz + 0.09))
        g.rod('dark', (dx + sx * 0.05, by + sy * 0.04, dz + 0.08), tip, 0.011, 8)
        g.cyl('gun', 0.024, 0.04, T(tip + Vector((0, 0, 0.01))), 12)                       # motor
        g.cyl('dark', 0.085, 0.006, T(tip + Vector((0, 0, 0.035))), 20)                   # rotor disc
        g.box('trim', (0.15, 0.014, 0.004), T(tip + Vector((0, 0, 0.04)), (0, 0, sx * sy * 0.6)))
    g.rod('dark', (dx - 0.08, by + sx * 0.06, dz + 0.045), (dx - 0.08, by + sx * 0.08, dz), 0.007, 6)
    g.rod('dark', (dx + 0.08, by + sx * 0.06, dz + 0.045), (dx + 0.08, by + sx * 0.08, dz), 0.007, 6)
    g.rod('dark', (dx - 0.1, by + sx * 0.08, dz), (dx + 0.1, by + sx * 0.08, dz), 0.008, 6)  # skid
done(g, TURRET_P, 'MOD', bevel=0)

# SMOKE module (Tucha-S): a bank of four grenade dischargers on each turret flank, ahead of the
# chevron insignia and behind the cheek armour (x 0.2..0.8 stays clear of every A1..A5 turret tier).
# The tubes fan from forward-quarter to the side, raised 30 deg, like the 902 Tucha racks.
g = Group('Smoke_Launcher')
SMK_X = (0.22, 0.4, 0.58, 0.76)
SMK_EL = math.radians(30)
SMK_LEN, SMK_R = 0.42, 0.078
for s in (1, -1):
    wall_y = s * 1.25
    # mounting plate on the flank, bracket shelf, firing-cable junction box and conduit
    g.box('gun', (0.74, 0.05, 0.2), T((0.49, wall_y + s * 0.03, 2.03)))
    g.box('paint', (0.7, 0.14, 0.05), T((0.49, wall_y + s * 0.1, 1.95)))
    g.box('trim', (0.72, 0.015, 0.025), T((0.49, wall_y + s * 0.17, 1.965)))
    g.box('dark', (0.12, 0.08, 0.1), T((0.09, wall_y + s * 0.05, 1.98)))
    g.tube('dark', [(0.09, wall_y + s * 0.07, 1.93), (0.2, wall_y + s * 0.1, 1.91), (0.7, wall_y + s * 0.1, 1.91)], 0.012)
    for i, x in enumerate(SMK_X):
        az = math.radians(12 + i * 14)                     # front tube points most forward
        d = Vector((math.cos(SMK_EL) * math.cos(az), s * math.cos(SMK_EL) * math.sin(az), math.sin(SMK_EL)))
        base = Vector((x, wall_y + s * 0.12, 1.99))
        tip = base + d * SMK_LEN
        g.rod('gun', base - d * 0.04, tip, SMK_R, 18)                       # discharger tube
        g.rod('paint', base - d * 0.02, base + d * 0.09, SMK_R + 0.012, 18)   # breech collar
        g.rod('trim', tip - d * 0.03, tip + d * 0.005, SMK_R + 0.01, 18)    # gold muzzle rim
        g.rod('drum', tip - d * 0.06, tip + d * 0.012, SMK_R - 0.018, 14)   # loaded grenade nose
        g.box('dark', (0.05, 0.04, 0.06), T(base + Vector((0, 0, -0.06))))  # firing contact
done(g, TURRET_P, 'MOD', bevel=0.004)

# ===========================================================================
# Stage, tier-configuration renders, save
# ===========================================================================
cams = tk.setup_stage(scene, {
    'front34': ((12.5, -10.2, 5.6), (0.4, 0, 1.4), 45),
    'rear34': ((-12.0, 9.8, 6.2), (-0.6, 0, 1.4), 45),
    'iso': ((14.0, -14.0, 16.5), (0.2, 0, 0.9), 55),
})
print('MUZZLE_X', MUZZLE_X)


def show_tier(level):
    for ob, track in BUILT:
        if track is None or track == 'MOD':
            vis = True
        elif track == 'E4':
            vis = level == 4
        elif track == 'C5B':
            vis = level == 5
        else:
            vis = ob.name.startswith(f'{track}{level}') or ob.name == f'C{level}_Housing'
        ob.hide_render = not vis


RENDER_KEYS = os.environ.get('TANK_RENDER', 'all').split(',')
for key, level, cam in (('tier1_front34', 1, 'front34'), ('tier3_front34', 3, 'front34'),
                        ('tier4_front34', 4, 'front34'), ('tier4_rear34', 4, 'rear34'),
                        ('tier5_front34', 5, 'front34'), ('tier5_rear34', 5, 'rear34'), ('tier4_iso', 4, 'iso')):
    if 'all' not in RENDER_KEYS and key not in RENDER_KEYS:
        continue
    show_tier(level)
    scene.camera = cams[cam]
    scene.render.filepath = os.path.join(OUT, f'render_{key}.png')
    bpy.ops.render.render(write_still=True)
for ob, _ in BUILT:
    ob.hide_render = False
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'tank_player.blend'))
print('STATS', len(BUILT), 'parts')
print('DONE')
