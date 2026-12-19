"""BATTLE TANK - BOSS_MAMMOTH "MAMMOTH MK-V" sector 01 dreadnought, Blender build script.

Loadout (public/src/game/vehicles/bosses.js, SECTOR_BOSS_CONFIGS): BOSS_DUAL · CH_TITAN · F_TITAN · E_OMEGA · A_OMEGA + [ROCKET_LAUNCHER]
  BOSS_DUAL        twin 155mm siege cannons in a wide armoured mantlet
  CH_TITAN         quad-crawler: four independent track units (two per side)
  F_TITAN          citadel frame with an integral welded spiked prow (part of the hull, not a module)
  E_OMEGA          fusion plant: amber-glowing deck and side vents, twin reactor stacks
  A_OMEGA          layered crimson citadel plating, spiked armoured skirts
  ROCKET_LAUNCHER  twin homing ATGM pods on the upper turret tier
Agreed with the user: ~1.5x STANDARD size, two-storey citadel turret, spiked prow and skirts,
glowing reactor vents; gunmetal black + dark crimson, amber accents. BOSS_HYDRA and BOSS_TITAN
get their own unique models.

Axes: +X = front, +Y = left, +Z = up, 1 unit = 1 m.
Run: blender --background --factory-startup --python build_boss_mammoth.py -- <out_dir>
"""
import math, os, sys
from mathutils import Vector

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
import tankkit as tk
from tankkit import T, Group

OUT = tk.out_dir()
scene = tk.reset_scene('Tank_BossMammoth')

CAMO = ((0.012, 0.012, 0.014), (0.03, 0.031, 0.035), (0.11, 0.012, 0.013))  # black / gunmetal / crimson
tk.MATS.update({
    'paint': tk.make_mat('BOS_Paint_Gunmetal', (0.85, 0.85, 0.85), (1.12, 1.12, 1.12), metal=0.45,
                         rough=(0.38, 0.62), wear=0.85, camo=(CAMO, (0.38, 0.66), 0.55),
                         worn=(0.3, 0.3, 0.3), dust_col=(0.14, 0.12, 0.1)),
    'crimson': tk.make_mat('BOS_Plate_Crimson', (0.11, 0.01, 0.012), (0.16, 0.015, 0.016), metal=0.35,
                           rough=(0.4, 0.6), wear=0.9, dust=0.4, worn=(0.3, 0.28, 0.27), bump=0.3),
    'gun': tk.make_mat('BOS_Gun_Black', (0.018, 0.018, 0.02), (0.03, 0.03, 0.033), metal=0.55,
                       rough=(0.35, 0.55), wear=0.6, dust=0.2, worn=(0.3, 0.3, 0.3)),
    'dark': tk.make_mat('BOS_Track_Steel', (0.03, 0.03, 0.031), (0.05, 0.048, 0.046), metal=0.75,
                        rough=(0.45, 0.7), wear=1.0, dust=0.5, worn=(0.4, 0.39, 0.37), nscale=6.0),
    'spike': tk.make_mat('BOS_Spike_Steel', (0.05, 0.05, 0.052), (0.08, 0.078, 0.075), metal=0.9,
                         rough=(0.25, 0.45), wear=1.0, dust=0.2, worn=(0.55, 0.53, 0.5)),
    'rubber': tk.make_mat('BOS_Rubber', (0.015, 0.015, 0.015), (0.025, 0.025, 0.025), metal=0.0,
                          rough=(0.8, 0.92), wear=0.0, dust=0.8, grime=0.2, bump=0.1),
    'exhaust': tk.make_mat('BOS_Exhaust_Burnt', (0.05, 0.035, 0.028), (0.09, 0.06, 0.04), metal=0.5,
                           rough=(0.6, 0.85), wear=0.4, dust=0.2, worn=(0.2, 0.12, 0.07)),
    'accent': tk.make_mat('BOS_Accent_Amber', (0.5, 0.25, 0.015), (0.62, 0.33, 0.02), metal=0.2,
                          rough=(0.4, 0.55), wear=0.8, dust=0.2, worn=(0.3, 0.3, 0.3)),
    'glow': tk.simple_mat('BOS_Glow_Amber', (1.0, 0.5, 0.05), 0.3),
    'glass': tk.simple_mat('BOS_Optic_Glass', (0.02, 0.005, 0.005), 0.04, 0.3),
})

DECK = 2.05
ROOT = tk.empty('Tank_Boss_Mammoth', (0, 0, 0))
HULL_P = tk.empty('Hull_Pivot', (0, 0, 0), ROOT)
TURRET_P = tk.empty('Turret_Pivot', (0, 0, DECK), HULL_P)
GZ = 2.62
GUN_P = tk.empty('Gun_Pivot', (3.05, 0, GZ), TURRET_P)

hull = Group('Hull')
running = Group('RunningGear_All')
tracks = Group('Track_All')
turret = Group('Turret')
gun = Group('Gun_BossDual')
X_AX = (0, math.pi / 2, 0)
Y_AX = (math.pi / 2, 0, 0)


def spike(g, base, direction, length, r=0.07, segs=8):
    """Conical spike from base along direction."""
    d = Vector(direction).normalized()
    M, L = tk.along(tuple(Vector(base)), tuple(Vector(base) + d * length))
    g.cyl('spike', r, L, M, segs, r2=0.004)


def plate(g, size, M, key='crimson', bolts=(3, 2)):
    g.box(key, size, M)
    for i in range(bolts[0]):
        for j in range(bolts[1]):
            g.cyl('dark', 0.03, 0.03, M @ T((-size[0] / 2 + size[0] * (i + 0.5) / bolts[0],
                                             -size[1] / 2 + size[1] * (j + 0.5) / bolts[1], size[2] / 2 + 0.012)), 8)


# ---------------------------------------------------------------------------
# F_TITAN citadel hull + integral spiked prow
# ---------------------------------------------------------------------------
hull.prism_xz('paint', [(-4.7, 0.6), (3.9, 0.6), (4.9, 1.25), (4.55, 1.47), (-4.62, 1.47)], -1.55, 1.55)
hull.prism_xz('paint', [(-4.75, 1.42), (4.7, 1.42), (3.4, DECK), (-4.65, DECK)], -2.55, 2.55)
hull.rod('paint', (3.4, -2.55, DECK + 0.01), (3.4, 2.55, DECK + 0.01), 0.03)
for s in (1, -1):
    hull.rod('paint', (-4.65, s * 2.55, DECK + 0.01), (3.4, s * 2.55, DECK + 0.01), 0.028)
# Welded beak prow with serrated teeth
hull.prism_xz('crimson', [(4.4, 0.45), (5.75, 0.85), (4.6, 1.42)], -2.0, 2.0)
for i in range(9):
    y = -1.8 + i * 0.45
    spike(hull, (5.6, y, 0.85), (1, 0, -0.05), 0.55, 0.1, 10)
for s in (1, -1):
    hull.prism_xz('paint', [(4.4, 0.45), (5.75, 0.85), (4.6, 1.42)], s * 2.0, s * 2.12)
# A_OMEGA layered glacis plates (stepped, bolted)
g0, g1 = Vector((4.7, 0, 1.42)), Vector((3.4, 0, DECK))
gdir = (g1 - g0).normalized()
gnrm = Vector((-gdir.z, 0, gdir.x))
gnrm = gnrm if gnrm.x > 0 else -gnrm
for row, t in enumerate((0.25, 0.65)):
    for y in (-1.6, -0.55, 0.55, 1.6):
        plate(hull, (0.55, 0.98, 0.1), tk.frame(g0.lerp(g1, t) + gnrm * (0.06 + row * 0.04) + Vector((0, y, 0)), gdir, gnrm), 'crimson', (2, 3))
# Red sensor slit lights and armoured headlamps
for s in (1, -1):
    hull.box('paint', (0.3, 0.4, 0.22), T((3.75, s * 2.2, DECK - 0.15)))
    hull.box('glow', (0.02, 0.32, 0.05), T((3.91, s * 2.2, DECK - 0.12)))
# Driver vision block
hull.box('paint', (0.5, 0.9, 0.18), T((3.2, 0.0, DECK + 0.09)))
hull.box('glass', (0.02, 0.7, 0.07), T((3.46, 0.0, DECK + 0.1)))

# ---------------------------------------------------------------------------
# E_OMEGA fusion plant: glowing vents, twin reactor stacks
# ---------------------------------------------------------------------------
for i, x in enumerate((-2.6, -3.35, -4.1)):
    hull.box('dark', (0.62, 2.6, 0.05), T((x, 0, DECK + 0.025)))
    hull.box('glow', (0.5, 2.4, 0.02), T((x, 0, DECK + 0.03)))
    for k in range(3):
        hull.box('paint', (0.035, 2.6, 0.04), T((x - 0.2 + k * 0.2, 0, DECK + 0.06)))
for s in (1, -1):
    # Side reactor vents on the rear sponsons
    for x in (-3.0, -3.8):
        hull.box('dark', (0.6, 0.05, 0.3), T((x, s * 2.56, 1.75)))
        hull.box('glow', (0.5, 0.02, 0.22), T((x, s * 2.58, 1.75)))
        for k in range(4):
            hull.box('paint', (0.05, 0.06, 0.3), T((x - 0.2 + k * 0.13, s * 2.6, 1.75)))
    # Reactor stacks with glowing rings
    sx, sy = -4.3, s * 2.0
    hull.cyl('paint', 0.3, 0.9, T((sx, sy, DECK + 0.45)), 28)
    for z in (DECK + 0.3, DECK + 0.65):
        hull.cyl('glow', 0.31, 0.05, T((sx, sy, z)), 28)
    hull.cyl('exhaust', 0.22, 0.25, T((sx, sy, DECK + 1.0)), 24, r2=0.16)
    hull.cyl('glow', 0.14, 0.02, T((sx, sy, DECK + 1.13)), 20)
# Rear armoured plate with glowing exhaust ports
hull.box('crimson', (0.08, 3.0, 0.7), T((-4.76, 0, 1.05)))
for y in (-0.9, 0.0, 0.9):
    hull.cyl('dark', 0.16, 0.08, T((-4.82, y, 1.05), X_AX), 18)
    hull.cyl('glow', 0.12, 0.02, T((-4.86, y, 1.05), X_AX), 16)

# ---------------------------------------------------------------------------
# CH_TITAN quad-crawler: four independent track units, A_OMEGA spiked skirts
# ---------------------------------------------------------------------------
UNITS = (2.35, -2.35)
TY = 2.0
WZ, WR = 0.52, 0.42


def heavy_link(g, M):
    g.box('dark', (0.2, 0.95, 0.06), M)
    for sy, ang in ((0.22, 0.55), (-0.22, -0.55)):
        g.box('dark', (0.06, 0.44, 0.05), M @ T((0, sy, 0.05), (0, 0, ang)))
    for y in (-0.5, 0.5):
        g.box('dark', (0.08, 0.06, 0.08), M @ T((0.1, y, 0)))
    g.box('dark', (0.1, 0.08, 0.14), M @ T((0, 0, -0.1)))


for s in (1, -1):
    ty = s * TY
    for cx in UNITS:
        wx = [cx - 1.35, cx - 0.45, cx + 0.45, cx + 1.35]
        idl, spr = (cx + 2.0, 0.85, 0.36), (cx - 2.0, 0.85, 0.36)
        for x in wx:
            for dy in (-0.26, 0.26):
                running.cyl('rubber', WR, 0.16, T((x, ty + dy, WZ), Y_AX), 32)
                running.cyl('paint', WR - 0.07, 0.18, T((x, ty + dy, WZ), Y_AX), 32)
                running.cyl('dark', 0.14, 0.2, T((x, ty + dy, WZ), Y_AX), 16)
        for p_ in (idl, spr):
            for dy in (-0.27, 0.27):
                running.cyl('dark', p_[2], 0.12, T((p_[0], ty + dy, p_[1]), Y_AX), 28)
                if p_ is spr:
                    for k in range(12):
                        a = k * math.tau / 12
                        running.box('dark', (0.08, 0.1, 0.11), T((p_[0] + p_[2] * math.cos(a), ty + dy, p_[1] + p_[2] * math.sin(a)), (0, -a, 0)))
        # Bogie beam carrying the unit
        running.box('paint', (4.2, 0.22, 0.32), T((cx, s * 1.6, 0.85)))
        running.cyl('crimson', 0.3, 0.3, T((cx, s * 1.62, 0.85), Y_AX), 24)
        pts = []
        rr = WR + 0.035
        tk.arc(pts, wx[0], WZ, rr, 200, 270, 4)
        tk.arc(pts, wx[-1], WZ, rr, 270, 330, 4)
        tk.arc(pts, idl[0], idl[1], idl[2] + 0.035, -40, 90, 10)
        tk.arc(pts, spr[0], spr[1], spr[2] + 0.035, 90, 230, 10)
        tk.lay_track(tracks, pts, 0.2, ty, heavy_link)
    # Spiked armoured skirts (A_OMEGA)
    ys = s * 2.62
    for i in range(8):
        x = -4.4 + i * 1.1
        hull.box('crimson' if i % 2 else 'paint', (1.08, 0.08, 0.72), T((x + 0.55, ys, 1.12)))
        for bx in (x + 0.2, x + 0.9):
            hull.cyl('dark', 0.03, 0.04, T((bx, ys + s * 0.04, 1.38), Y_AX), 8)
        spike(hull, (x + 0.55, ys + s * 0.04, 1.12), (0.25, s, 0.1), 0.45, 0.08)
    hull.box('rubber', (8.8, 0.04, 0.12), T((0.0, ys, 0.72)))
    hull.box('accent', (8.8, 0.02, 0.05), T((0.0, s * 2.67, 1.42)))

# ---------------------------------------------------------------------------
# Two-storey citadel turret + twin ATGM pods (ROCKET_LAUNCHER)
# ---------------------------------------------------------------------------
L0, L1, U1 = DECK + 0.1, DECK + 0.95, DECK + 1.55
turret.cyl('paint', 2.0, 0.2, T((0, 0, DECK + 0.03)), 56)
TB = [(3.0, 0.95), (2.2, 2.05), (-2.4, 2.15), (-3.2, 1.5), (-3.2, -1.5), (-2.4, -2.15), (2.2, -2.05), (3.0, -0.95)]
TT = [(-0.1 + (x + 0.1) * 0.92, y * 0.9) for x, y in TB]
turret.loft_xy('paint', TB, L0, TT, L1)
UB = [(1.3, 0.75), (0.7, 1.35), (-2.0, 1.4), (-2.55, 0.95), (-2.55, -0.95), (-2.0, -1.4), (0.7, -1.35), (1.3, -0.75)]
UT = [(-0.6 + (x + 0.6) * 0.9, y * 0.88) for x, y in UB]
turret.loft_xy('paint', UB, L1, UT, U1)
turret.tube('accent', [(x, y, L1 - 0.12) for x, y in TT], 0.025, closed=True, bezier=False)
turret.tube('paint', [(x, y, U1 + 0.006) for x, y in UT], 0.022, closed=True, bezier=False)
# Crimson citadel plates on the lower tier cheeks and flanks
for s in (1, -1):
    a, b = Vector((TB[0][0], s * TB[0][1], 0)), Vector((TB[1][0], s * TB[1][1], 0))
    d = (b - a).normalized()
    n = Vector((d.y, -d.x, 0)) * s
    n = n if n.x > 0 else -n
    for t in (0.25, 0.7):
        p = a.lerp(b, t) + n * 0.1
        plate(turret, (0.75, 0.62, 0.14), tk.frame((p.x, p.y, (L0 + L1) / 2), d, n + Vector((0, 0, 0.12))), 'crimson', (2, 2))
    for x in (0.9, -0.4, -1.7):
        plate(turret, (1.1, 0.7, 0.12), tk.frame((x, s * 2.1, (L0 + L1) / 2), (1, 0, 0), (0, s, 0.08)), 'crimson', (3, 2))
# Amber sensor visor across the upper tier front
turret.box('dark', (0.12, 1.3, 0.16), T((1.18, 0, (L1 + U1) / 2 + 0.05)))
turret.box('glow', (0.02, 1.15, 0.06), T((1.245, 0, (L1 + U1) / 2 + 0.05)))
# Command cupola, periscopes, antennas
cx, cy = -1.0, 0.45
turret.cyl('paint', 0.5, 0.25, T((cx, cy, U1 + 0.12)), 36)
turret.cyl('crimson', 0.42, 0.06, T((cx, cy, U1 + 0.28)), 32)
for k in range(8):
    a = k * math.tau / 8
    turret.box('glass', (0.02, 0.14, 0.06), T((cx + 0.51 * math.cos(a), cy + 0.51 * math.sin(a), U1 + 0.15), (0, 0, a)))
for (ax, ay, h) in ((-2.3, 0.7, 2.6), (-2.3, -0.7, 2.0), (-1.6, -1.0, 1.5)):
    turret.cyl('dark', 0.07, 0.12, T((ax, ay, U1 + 0.06)), 16)
    turret.cyl('dark', 0.012, h, T((ax, ay, U1 + 0.12 + h / 2)), 8, r2=0.005)
    turret.cyl('glow', 0.025, 0.04, T((ax, ay, U1 + 0.12 + h)), 10)
# Twin ATGM pods on the upper tier
for s in (1, -1):
    pc = Vector((-0.6, s * 1.62, L1 + 0.42))
    turret.box('paint', (1.3, 0.55, 0.62), T(pc))
    turret.box('crimson', (1.32, 0.57, 0.04), T(pc + Vector((0, 0, 0.31))))
    for dy in (-0.13, 0.13):
        for dz in (-0.14, 0.14):
            turret.cyl('dark', 0.1, 1.32, T(pc + Vector((0, dy, dz)), X_AX), 18)
            turret.cyl('accent', 0.07, 0.12, T(pc + Vector((0.66, dy, dz)), X_AX), 16, r2=0.02)
    turret.beam('dark', (pc.x, s * 1.32, L1), (pc.x, s * 1.4, pc.z - 0.3), 0.4, 0.14)
# Rear bustle storage with spikes along the top edge
turret.box('paint', (0.6, 3.0, 0.65), T((-3.45, 0, L0 + 0.4)))
for y in (-1.2, -0.4, 0.4, 1.2):
    spike(turret, (-3.7, y, L0 + 0.73), (-0.6, 0, 0.8), 0.4, 0.06)

# ---------------------------------------------------------------------------
# BOSS_DUAL twin 155mm siege cannons (pitch group)
# ---------------------------------------------------------------------------
gun.box('paint', (0.7, 2.4, 1.05), T((3.25, 0, GZ)))
gun.box('crimson', (0.12, 2.2, 0.85), T((3.64, 0, GZ)))
for y in (-0.9, 0.9):
    gun.cyl('dark', 0.05, 0.05, T((3.71, y, GZ + 0.3), X_AX), 10)
for s in (1, -1):
    y = s * 0.62
    gun.cyl('gun', 0.28, 0.5, T((3.95, y, GZ), X_AX), 32)
    gun.cyl('gun', 0.17, 5.2, T((6.6, y, GZ), X_AX), 32, r2=0.15)
    gun.cyl('gun', 0.17, 0.12, T((5.0, y, GZ), X_AX), 32, r2=0.26)
    gun.cyl('gun', 0.26, 0.7, T((5.4, y, GZ), X_AX), 32)
    gun.cyl('gun', 0.26, 0.12, T((5.81, y, GZ), X_AX), 32, r2=0.16)
    gun.cyl('crimson', 0.162, 0.2, T((6.6, y, GZ), X_AX), 32)
    gun.cyl('accent', 0.158, 0.06, T((6.78, y, GZ), X_AX), 32)
    gun.cyl('gun', 0.24, 0.75, T((9.3, y, GZ), X_AX), 32)
    for x in (9.08, 9.45):
        gun.box('dark', (0.16, 0.5, 0.28), T((x, y, GZ)))
    gun.cyl('gun', 0.26, 0.06, T((9.7, y, GZ), X_AX), 32)
    gun.cyl('rubber', 0.12, 0.02, T((9.74, y, GZ), X_AX), 22)
    # Recoil cylinder above each barrel
    gun.cyl('dark', 0.1, 1.6, T((4.5, y, GZ + 0.32), X_AX), 20)

# ---------------------------------------------------------------------------
# Build + stage
# ---------------------------------------------------------------------------
objs = [hull.build(HULL_P), turret.build(TURRET_P), gun.build(GUN_P),
        running.build(HULL_P, bevel=0.006), tracks.build(HULL_P, bevel=0.006)]

cams = tk.setup_stage(scene, {
    'front34': ((17.5, -14.5, 8.0), (1.2, 0, 2.0), 45),
    'rear34': ((-17.0, 14.0, 9.0), (-0.8, 0, 1.9), 45),
    'iso': ((19.0, -19.0, 22.0), (0.8, 0, 1.2), 55),
}, ground_col=((0.14, 0.13, 0.12), (0.2, 0.19, 0.17)))
tk.save_and_render(scene, cams, OUT, 'tank_boss_mammoth.blend', objs)
