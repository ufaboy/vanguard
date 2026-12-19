"""BATTLE TANK - BOSS_INFERNO "CERBERUS-T" thermobaric siege leviathan, Blender build script.

Loadout (public/src/game/vehicles/bosses.js, SECTOR_BOSS_CONFIGS): INFERNO_THERMO · CH_INFERNO · F_INFERNO · E_INFERNO · A_INFERNO + [DOZER_BLADE, MINE_LAYER, ROCKET_LAUNCHER]
  INFERNO_THERMO   massive short-barreled 240mm thermobaric siege mortar with thermal shroud & vented muzzle brake
  CH_INFERNO       heavy all-terrain quad-crawler suspension (4 track units, 2 per side)
  F_INFERNO        super-heavy reinforced siege frame (1.65x STANDARD, Titan-class footprint)
  E_INFERNO        overdrive fusion-nitro plant with twin rear afterburner thrusters & glowing heat vents
  A_INFERNO        sloped directional citadel & reactive heat-shield plating
  DOZER_BLADE      wide V-wedge hydraulic demolition ram plow across the front
  MINE_LAYER       armored rear mine dispenser rack and drop chute
  ROCKET_LAUNCHER  twin 4-tube homing ATGM pods mounted on the turret flanks
  + twin large pressurized armored napalm/fuel tanks on the rear deck sponsons

Axes: +X = front, +Y = left, +Z = up, 1 unit = 1 m.
Run: blender --background --factory-startup --python build_boss_inferno.py -- <out_dir>
"""
import math, os, sys
from mathutils import Vector

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
import tankkit as tk
from tankkit import T, Group

OUT = tk.out_dir()
scene = tk.reset_scene('Tank_BossInferno')

CAMO = ((0.022, 0.020, 0.020), (0.055, 0.045, 0.042), (0.14, 0.032, 0.015))  # soot black / dark iron / burnt crimson
tk.MATS.update({
    'paint': tk.make_mat('INF_Paint_Charcoal', (0.85, 0.84, 0.82), (1.08, 1.05, 1.02), metal=0.45,
                         rough=(0.40, 0.65), wear=0.88, camo=(CAMO, (0.35, 0.65), 0.52),
                         worn=(0.34, 0.31, 0.28), dust=0.48, dust_col=(0.18, 0.14, 0.11)),
    'crimson': tk.make_mat('INF_Plate_Molten', (0.28, 0.045, 0.012), (0.42, 0.075, 0.018), metal=0.35,
                           rough=(0.38, 0.58), wear=0.85, dust=0.35, worn=(0.38, 0.30, 0.25), bump=0.3),
    'steel': tk.make_mat('INF_Steel_Heavy', (0.14, 0.14, 0.145), (0.22, 0.22, 0.23), metal=0.68,
                         rough=(0.34, 0.54), wear=0.85, dust=0.32, worn=(0.50, 0.48, 0.45)),
    'gun': tk.make_mat('INF_Gun_Black', (0.022, 0.022, 0.024), (0.040, 0.038, 0.038), metal=0.65,
                       rough=(0.30, 0.50), wear=0.72, dust=0.22, worn=(0.36, 0.34, 0.32)),
    'dark': tk.make_mat('INF_Track_Steel', (0.030, 0.029, 0.030), (0.050, 0.048, 0.046), metal=0.78,
                        rough=(0.45, 0.70), wear=1.0, dust=0.52, worn=(0.42, 0.38, 0.34), nscale=6.0),
    'rubber': tk.make_mat('INF_Rubber', (0.015, 0.015, 0.015), (0.025, 0.025, 0.025), metal=0.0,
                          rough=(0.82, 0.94), wear=0.0, dust=0.75, grime=0.2, bump=0.1),
    'exhaust': tk.make_mat('INF_Exhaust_Burnt', (0.06, 0.035, 0.025), (0.11, 0.055, 0.032), metal=0.55,
                           rough=(0.55, 0.80), wear=0.5, dust=0.2, worn=(0.24, 0.14, 0.08)),
    'accent': tk.make_mat('INF_Hazard_Orange', (0.72, 0.24, 0.012), (0.88, 0.34, 0.020), metal=0.22,
                          rough=(0.38, 0.54), wear=0.82, dust=0.22, worn=(0.35, 0.30, 0.26)),
    'napalm': tk.make_mat('INF_Napalm_Drum', (0.48, 0.11, 0.015), (0.66, 0.16, 0.020), metal=0.30,
                          rough=(0.32, 0.48), wear=0.75, dust=0.25, worn=(0.40, 0.35, 0.30)),
    'hydro': tk.make_mat('INF_Hydro_Chrome', (0.55, 0.56, 0.58), (0.72, 0.74, 0.76), metal=0.95,
                         rough=(0.15, 0.25), wear=0.2, dust=0.1),
    'glow': tk.simple_mat('INF_Glow_Magma', (1.0, 0.38, 0.04), 0.22),
    'glass': tk.simple_mat('INF_Optic_Glass', (0.03, 0.01, 0.004), 0.04, 0.3),
})

DECK = 2.02
GZ = 3.16
TURRET_X = 0.0
GUN_X = 2.00

ROOT = tk.empty('Tank_Boss_Inferno', (0, 0, 0))
HULL_P = tk.empty('Hull_Pivot', (0, 0, 0), ROOT)
TURRET_P = tk.empty('Turret_Pivot', (TURRET_X, 0, DECK), HULL_P)
GUN_P = tk.empty('Gun_Pivot', (GUN_X, 0, GZ), TURRET_P)

hull = Group('Hull')
running = Group('RunningGear_All')
tracks = Group('Track_All')
turret = Group('Turret')
gun = Group('Gun_InfernoThermo')
X_AX = (0, math.pi / 2, 0)
Y_AX = (math.pi / 2, 0, 0)


def plate(g, size, M, key='crimson', bolts=(3, 2)):
    g.box(key, size, M)
    for i in range(bolts[0]):
        for j in range(bolts[1]):
            g.cyl('dark', 0.028, 0.028, M @ T((-size[0] / 2 + size[0] * (i + 0.5) / bolts[0],
                                               -size[1] / 2 + size[1] * (j + 0.5) / bolts[1], size[2] / 2 + 0.012)), 8)


def hazard_strip(g, M, length, n, w=0.08, h=0.04):
    for i in range(n):
        y = -length / 2 + length * (i + 0.5) / n
        g.box('accent' if i % 2 == 0 else 'dark', (w, length / n, h), M @ T((0, y, 0)))


def spike(g, base, direction, length, r=0.08, segs=8):
    d = Vector(direction).normalized()
    M, L = tk.along(tuple(Vector(base)), tuple(Vector(base) + d * length))
    g.cyl('steel', r, L, M, segs, r2=0.005)


# ---------------------------------------------------------------------------
# F_INFERNO + A_INFERNO super-heavy hull (1.65x STANDARD footprint)
# ---------------------------------------------------------------------------
hull.prism_xz('paint', [(-5.15, 0.56), (4.45, 0.56), (5.30, 1.12), (4.95, 1.48), (-5.15, 1.48)], -1.55, 1.55)
hull.prism_xz('paint', [(-5.15, 1.12), (5.05, 1.42), (3.85, DECK), (-4.95, DECK), (-5.15, 1.82)], -2.55, 2.55)

# Turret ring plinth (elevated armored barbette so the turret clears rear napalm tanks at all angles)
hull.cyl('steel', 1.72, 0.46, T((TURRET_X, 0, DECK + 0.22)), 48)
hull.cyl('gun', 1.56, 0.18, T((TURRET_X, 0, DECK + 0.50)), 48)
hull.cyl('accent', 1.74, 0.08, T((TURRET_X, 0, DECK + 0.34)), 48)

# Sloped front thermal glacis & reactive wedge plates
g0, g1 = Vector((5.05, 0, 1.42)), Vector((3.85, 0, DECK))
gdir = (g1 - g0).normalized()
gnrm = Vector((-gdir.z, 0, gdir.x))
gnrm = gnrm if gnrm.x > 0 else -gnrm
for y in (-1.35, -0.45, 0.45, 1.35):
    p_gl = g0.lerp(g1, 0.50) + gnrm * 0.06 + Vector((0, y, 0))
    plate(hull, (1.10, 0.80, 0.12), tk.frame(p_gl, gdir, gnrm), 'crimson', (3, 2))
hull.box('steel', (0.26, 3.05, 0.28), T((5.15, 0, 1.12)))

# Glowing amber-orange armored slit headlights on front fenders
for s in (1, -1):
    hull.box('steel', (0.40, 0.56, 0.24), T((4.88, s * 1.98, 1.46)))
    hull.box('glow', (0.05, 0.40, 0.10), T((5.09, s * 1.98, 1.46)))
    hull.prism_xz('paint', [(4.05, 1.12), (5.25, 1.12), (5.25, 1.30), (4.15, 1.88), (3.65, 1.88)],
                  s * 2.02 - 0.52, s * 2.02 + 0.52)

# ---------------------------------------------------------------------------
# DOZER_BLADE: massive wide V-wedge hydraulic demolition ram plow
# ---------------------------------------------------------------------------
for s in (1, -1):
    # Angled V-plow wings sweeping back from center nose (X=6.55) to outer edge (X=5.75, Y=±2.72)
    pts_top = [(6.52, 0.0), (5.72, s * 2.72), (5.42, s * 2.72), (6.18, 0.0)]
    hull.prism_xz('steel', [(6.45, 0.16), (6.58, 0.55), (6.32, 1.12), (6.10, 1.12), (6.30, 0.55), (6.18, 0.16)],
                  min(0.0, s * 2.72), max(0.0, s * 2.72))
# Build a true angled V-wedge blade by sweeping two tilted blade panels
for s in (1, -1):
    yaw = -s * 0.28
    M_wing = T((6.10, s * 1.38, 0.66), (0, 0, yaw))
    # Main curved-face steel plow wing
    hull.box('steel', (0.20, 2.86, 1.02), M_wing @ T((0, 0, 0), (0, 0.24, 0)))
    hull.box('crimson', (0.14, 2.66, 0.64), M_wing @ T((0.10, 0, 0.05), (0, 0.24, 0)))
    # Top hazard bumper & glowing thermal cutter strip along lower cutting edge
    hazard_strip(hull, M_wing @ T((0.02, 0, 0.52)), 2.74, 8, 0.14, 0.09)
    hull.box('dark', (0.24, 2.86, 0.12), M_wing @ T((0.12, 0, -0.46), (0, 0.42, 0)))
    hull.box('glow', (0.08, 2.80, 0.06), M_wing @ T((0.20, 0, -0.48), (0, 0.42, 0)))
    # Vertical structural ribs & ram spikes on the blade face
    for dy in (-1.0, -0.35, 0.35, 1.0):
        hull.box('dark', (0.28, 0.10, 0.92), M_wing @ T((-0.14, dy, 0), (0, 0.24, 0)))
        spike(hull, M_wing @ Vector((0.20, dy, -0.18)), (1, -s * 0.28, 0), 0.34, 0.065)
    # Side end-plates
    hull.box('steel', (0.72, 0.10, 1.06), T((5.62, s * 2.74, 0.64)))
    # Heavy push-beams + chrome hydraulic cylinders connecting plow to lower hull
    hull.beam('steel', (5.92, s * 1.15, 0.44), (4.65, s * 1.15, 0.72), 0.20, 0.24)
    hull.beam('steel', (5.68, s * 2.05, 0.44), (4.65, s * 1.85, 0.72), 0.16, 0.20)
    hull.rod('hydro', (4.85, s * 0.85, 1.18), (6.02, s * 0.85, 0.86), 0.07, 16)
    hull.rod('dark', (4.55, s * 0.85, 1.24), (5.25, s * 0.85, 1.08), 0.11, 16)
# Central nose prow wedge cap joining the two wings
hull.box('steel', (0.38, 0.34, 1.08), T((6.48, 0, 0.66), (0, 0.24, 0)))
spike(hull, (6.64, 0, 0.62), (1, 0, 0), 0.46, 0.09)

# ---------------------------------------------------------------------------
# Twin Armored Pressurized Napalm / Fuel Tanks on Rear Sponsons
# ---------------------------------------------------------------------------
for s in (1, -1):
    ty = s * 1.92
    tz = DECK + 0.20
    # Armored cradle bed
    hull.box('steel', (2.65, 0.96, 0.12), T((-3.35, ty, DECK + 0.04)))
    # Main pressurized cylindrical napalm tank
    hull.cyl('napalm', 0.42, 2.38, T((-3.35, ty, tz), X_AX), 32)
    hull.cyl('napalm', 0.38, 0.18, T((-2.12, ty, tz), X_AX), 24, r2=0.20)
    hull.cyl('napalm', 0.38, 0.18, T((-4.58, ty, tz), X_AX), 24, r2=0.20)
    # Reinforcement clamping straps & hazard ring
    for sx in (-4.15, -3.35, -2.55):
        hull.cyl('dark', 0.445, 0.09, T((sx, ty, tz), X_AX), 32)
    hull.cyl('accent', 0.435, 0.14, T((-2.95, ty, tz), X_AX), 32)
    # Glowing pressure gauge & feed pipe into turret/reactor bay
    hull.cyl('steel', 0.12, 0.14, T((-2.35, ty, tz + 0.40)), 14)
    hull.cyl('glow', 0.07, 0.05, T((-2.35, ty, tz + 0.48)), 14)
    hull.tube('dark', [(-2.30, ty - s * 0.25, tz + 0.14), (-1.65, ty - s * 0.45, DECK + 0.25), (-1.25, s * 0.95, DECK + 0.15)], 0.055)
    # Protective outer armor cage bars around each fuel tank
    for dz in (-0.12, 0.22):
        hull.rod('steel', (-4.55, ty + s * 0.46, tz + dz), (-2.15, ty + s * 0.46, tz + dz), 0.04, 10)

# ---------------------------------------------------------------------------
# E_INFERNO Engine Deck, Twin Overdrive Jet Thrusters & Glowing Heat Vents
# ---------------------------------------------------------------------------
hull.loft_xy('paint', [(-4.85, -1.32), (-1.95, -1.32), (-1.95, 1.32), (-4.85, 1.32)], DECK,
             [(-4.72, -1.22), (-2.05, -1.22), (-2.05, 1.22), (-4.72, 1.22)], DECK + 0.18)
# Glowing orange fusion heat vents on the center engine deck
for s in (1, -1):
    vx = -3.35
    vy = s * 0.62
    hull.box('gun', (2.15, 0.92, 0.08), T((vx, vy, DECK + 0.18)))
    hull.box('glow', (1.92, 0.72, 0.03), T((vx, vy, DECK + 0.21)))
    for i in range(9):
        hull.box('steel', (0.10, 0.84, 0.07), T((-4.25 + i * 0.22, vy, DECK + 0.23), (0, 0.38, 0)))

# Twin massive rear afterburner jet nozzles (X = -5.15 .. -5.85)
for s in (1, -1):
    ny = s * 0.92
    nz = 1.62
    hull.cyl('exhaust', 0.46, 0.65, T((-5.15, ny, nz), X_AX), 28)
    hull.cyl('steel', 0.50, 0.14, T((-5.05, ny, nz), X_AX), 28)
    hull.cyl('exhaust', 0.42, 0.50, T((-5.55, ny, nz), X_AX), 28, r2=0.34)
    hull.cyl('glow', 0.30, 0.12, T((-5.74, ny, nz), X_AX), 24)
    # Heat-sink fins around the nozzle shroud
    for k in range(8):
        a = k * math.tau / 8
        hull.box('dark', (0.45, 0.04, 0.14), T((-5.42, ny + 0.44 * math.cos(a), nz + 0.44 * math.sin(a)), (a, 0, 0)))

# ---------------------------------------------------------------------------
# MINE_LAYER: armored rear dispenser rack & drop chute between thrusters
# ---------------------------------------------------------------------------
MX0, MX1 = -4.95, -5.68
hull.box('paint', (0.76, 1.15, 0.08), T(((MX0 + MX1) / 2, 0, 1.24)))
hull.box('steel', (0.76, 1.15, 0.06), T(((MX0 + MX1) / 2, 0, 0.56)))
for y in (-0.54, 0.54):
    hull.box('paint', (0.76, 0.06, 0.68), T(((MX0 + MX1) / 2, y, 0.90)))
# Visible stacked thermobaric/proximity disc mines in the rear bay
for k in range(3):
    z = 0.66 + k * 0.17
    hull.cyl('dark', 0.28, 0.10, T((-5.32, 0, z)), 24)
    hull.cyl('accent', 0.285, 0.03, T((-5.32, 0, z)), 24)
    hull.cyl('glow', 0.08, 0.03, T((-5.32, 0, z + 0.055)), 12)
hull.beam('steel', (MX1 + 0.06, 0, 0.56), (MX1 - 0.36, 0, 0.20), 0.06, 0.88)
hazard_strip(hull, T((MX1 - 0.02, 0, 1.18)), 1.05, 6, 0.04, 0.10)

# ---------------------------------------------------------------------------
# CH_INFERNO quad-crawler running gear + heavy heat-shield side skirts
# ---------------------------------------------------------------------------
WR, WZ, TY = 0.36, 0.44, 2.15
UNITS = (-2.65, 2.55)


def heavy_link(g, M):
    g.box('dark', (0.20, 1.05, 0.06), M)
    for sy, ang in ((0.22, 0.55), (-0.22, -0.55)):
        g.box('dark', (0.06, 0.44, 0.05), M @ T((0, sy, 0.05), (0, 0, ang)))
    g.box('dark', (0.10, 0.08, 0.14), M @ T((0, 0, -0.10)))


for s in (1, -1):
    ty = s * TY
    for cx in UNITS:
        wx = [cx - 1.30, cx - 0.43, cx + 0.43, cx + 1.30]
        idl, spr = (cx + 1.95, 0.84, 0.35), (cx - 1.95, 0.84, 0.35)
        for x in wx:
            for dy in (-0.26, 0.26):
                running.cyl('rubber', WR, 0.16, T((x, ty + dy, WZ), Y_AX), 30)
                running.cyl('paint', WR - 0.07, 0.18, T((x, ty + dy, WZ), Y_AX), 30)
                running.cyl('dark', 0.14, 0.20, T((x, ty + dy, WZ), Y_AX), 16)
        for p_ in (idl, spr):
            for dy in (-0.27, 0.27):
                running.cyl('dark', p_[2], 0.12, T((p_[0], ty + dy, p_[1]), Y_AX), 26)
                if p_ is spr:
                    for k in range(12):
                        a = k * math.tau / 12
                        running.box('dark', (0.08, 0.10, 0.11), T((p_[0] + p_[2] * math.cos(a), ty + dy, p_[1] + p_[2] * math.sin(a)), (0, -a, 0)))
        running.box('paint', (4.1, 0.22, 0.32), T((cx, s * 1.60, 0.85)))
        running.cyl('crimson', 0.28, 0.28, T((cx, s * 1.62, 0.85), Y_AX), 22)
        pts = []
        rr = WR + 0.035
        tk.arc(pts, wx[0], WZ, rr, 200, 270, 4)
        tk.arc(pts, wx[-1], WZ, rr, 270, 330, 4)
        tk.arc(pts, idl[0], idl[1], idl[2] + 0.035, -40, 90, 10)
        tk.arc(pts, spr[0], spr[1], spr[2] + 0.035, 90, 230, 10)
        tk.lay_track(tracks, pts, 0.20, ty, heavy_link)

    # Heavy segmented heat-shield skirts + glowing thermal vents along the flanks
    ys = s * 2.66
    hull.box('gun', (8.8, 0.12, 0.78), T((-0.05, s * 2.58, 1.34)))
    for i in range(6):
        sx = -3.70 + i * 1.48
        plate(hull, (1.36, 0.18, 0.72), T((sx, ys, 1.24)), 'crimson' if i % 2 == 0 else 'paint', (2, 2))
        if i in (1, 3, 4):
            hull.box('glow', (0.72, 0.04, 0.14), T((sx, ys + s * 0.08, 1.48)))
    hull.box('rubber', (8.8, 0.04, 0.12), T((-0.05, ys, 0.74)))
    hull.box('accent', (8.8, 0.03, 0.06), T((-0.05, s * 2.75, 1.60)))

# ---------------------------------------------------------------------------
# Wide Sloped Siege Turret + Twin 4-Tube ROCKET_LAUNCHER ATGM Pods
# ---------------------------------------------------------------------------
L0, L1 = DECK + 0.62, DECK + 1.68
turret.cyl('steel', 1.78, 0.16, T((TURRET_X, 0, DECK + 0.56)), 52)
TB = [(TURRET_X + 2.55, 1.05), (TURRET_X + 1.65, 2.08), (TURRET_X - 2.35, 2.02), (TURRET_X - 3.05, 1.38),
      (TURRET_X - 3.05, -1.38), (TURRET_X - 2.35, -2.02), (TURRET_X + 1.65, -2.08), (TURRET_X + 2.55, -1.05)]
TT = [(TURRET_X + (x - TURRET_X) * 0.84 - 0.12, y * 0.86) for x, y in TB]
turret.loft_xy('paint', TB, L0, TT, L1)
turret.tube('accent', [(x, y, L1 - 0.08) for x, y in TT], 0.032, closed=True, bezier=False)

# Crimson heat-baffle armor plates on turret cheeks & sides
for s in (1, -1):
    a, b = Vector((TB[0][0], s * TB[0][1], 0)), Vector((TB[1][0], s * TB[1][1], 0))
    d = (b - a).normalized()
    n = Vector((d.y, -d.x, 0)) * s
    n = n if n.x > 0 else -n
    p = a.lerp(b, 0.50) + n * 0.08
    plate(turret, (1.15, 0.76, 0.14), tk.frame((p.x, p.y, (L0 + L1) / 2), d, n + Vector((0, 0, 0.14))), 'crimson', (3, 2))
    for x in (TURRET_X + 0.4, TURRET_X - 1.1):
        plate(turret, (1.28, 0.72, 0.12), tk.frame((x, s * 1.98, (L0 + L1) / 2), (1, 0, 0), (0, s, 0.12)), 'crimson', (3, 2))

# Glowing orange thermal visor across turret brow & commander cupola
turret.box('dark', (0.16, 1.36, 0.18), T((TURRET_X + 2.02, 0, L1 - 0.14)))
turret.box('glow', (0.04, 1.18, 0.07), T((TURRET_X + 2.11, 0, L1 - 0.14)))
cx, cy = TURRET_X - 0.85, 0.55
turret.cyl('steel', 0.54, 0.24, T((cx, cy, L1 + 0.12)), 32)
turret.cyl('crimson', 0.44, 0.06, T((cx, cy, L1 + 0.27)), 28)
turret.cyl('glow', 0.14, 0.05, T((cx + 0.35, cy, L1 + 0.16)), 16)
# Turret rear heat-dissipation grille
turret.box('steel', (0.48, 2.35, 0.64), T((TURRET_X - 3.22, 0, L0 + 0.46)))
turret.box('glow', (0.06, 1.95, 0.36), T((TURRET_X - 3.45, 0, L0 + 0.46)))

# Twin 4-tube ROCKET_LAUNCHER ATGM pods on turret flanks
for s in (1, -1):
    pc = Vector((TURRET_X - 0.35, s * 2.26, L0 + 0.62))
    turret.box('steel', (1.42, 0.62, 0.66), T(pc))
    turret.box('crimson', (1.44, 0.64, 0.06), T(pc + Vector((0, 0, 0.33))))
    for dy in (-0.15, 0.15):
        for dz in (-0.15, 0.15):
            turret.cyl('dark', 0.11, 1.46, T(pc + Vector((0, dy, dz)), X_AX), 18)
            turret.cyl('accent', 0.08, 0.14, T(pc + Vector((0.74, dy, dz)), X_AX), 14, r2=0.02)
    turret.beam('dark', (pc.x, s * 1.75, L0 + 0.45), (pc.x, s * 2.02, pc.z - 0.15), 0.38, 0.18)

# ---------------------------------------------------------------------------
# INFERNO_THERMO: massive short-barreled 240mm thermobaric siege mortar
# ---------------------------------------------------------------------------
# Heavy armored mantlet & side trunnions
gun.box('steel', (0.78, 1.88, 0.96), T((GUN_X + 0.18, 0, GZ)))
gun.box('crimson', (0.16, 1.66, 0.78), T((GUN_X + 0.56, 0, GZ)))
# Twin heavy recoil recuperator cylinders flanking the mortar tube
for sy in (-0.54, 0.54):
    gun.cyl('dark', 0.16, 1.75, T((GUN_X + 1.15, sy, GZ), X_AX), 20)
    gun.cyl('hydro', 0.10, 0.55, T((GUN_X + 1.95, sy, GZ), X_AX), 18)
# Massive thick-walled 240mm mortar tube + glowing thermal shroud vents (muzzle tip at X = 6.85)
gun.cyl('gun', 0.46, 1.25, T((GUN_X + 0.95, 0, GZ), X_AX), 36)
gun.cyl('gun', 0.38, 2.35, T((GUN_X + 2.35, 0, GZ), X_AX), 36)
# Ribbed thermal radiator shroud collars with orange glow underneath
for rx in (1.75, 2.25, 2.75, 3.25):
    gun.cyl('steel', 0.43, 0.12, T((GUN_X + rx, 0, GZ), X_AX), 32)
    gun.cyl('glow', 0.40, 0.05, T((GUN_X + rx + 0.10, 0, GZ), X_AX), 32)
# Heavy vented siege muzzle drum brake (X: 6.00 .. 6.85)
gun.cyl('gun', 0.48, 0.85, T((GUN_X + 3.88, 0, GZ), X_AX), 36)
gun.cyl('crimson', 0.50, 0.14, T((GUN_X + 3.60, 0, GZ), X_AX), 36)
gun.cyl('steel', 0.51, 0.10, T((GUN_X + 4.26, 0, GZ), X_AX), 36)
# Glowing hollow thermobaric bore recess at muzzle face (X = 6.85)
gun.cyl('dark', 0.31, 0.16, T((GUN_X + 4.25, 0, GZ), X_AX), 28)
gun.cyl('glow', 0.24, 0.04, T((GUN_X + 4.20, 0, GZ), X_AX), 24)

# ---------------------------------------------------------------------------
# Build + stage
# ---------------------------------------------------------------------------
objs = [hull.build(HULL_P), turret.build(TURRET_P), gun.build(GUN_P),
        running.build(HULL_P, bevel=0.006), tracks.build(HULL_P, bevel=0.006)]

cams = tk.setup_stage(scene, {
    'front34': ((19.0, -15.5, 8.5), (0.6, 0, 1.9), 45),
    'rear34': ((-19.0, 15.5, 9.0), (-0.5, 0, 1.9), 45),
    'iso': ((20.5, -20.5, 23.0), (0.4, 0, 1.4), 55),
}, ground_col=((0.14, 0.12, 0.11), (0.20, 0.18, 0.16)))
tk.save_and_render(scene, cams, OUT, 'tank_boss_inferno.blend', objs)
