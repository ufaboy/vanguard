"""BATTLE TANK - BOSS_TITAN "SUPREME DREADNOUGHT" sector 03 twin-turret boss, Blender build script.

Loadout (public/src/game/vehicles/bosses.js, SECTOR_BOSS_CONFIGS): BOSS_DUAL (×2 Turrets) · CH_COLOSSUS · F_BASTION · E_SINGULARITY · A_AEGIS
  BOSS_DUAL      two independent rotating heavy turrets (Front & Rear), each with twin high-caliber cannons (4 barrels total)
  CH_COLOSSUS    super-heavy tandem quad-track dreadnought crawler (two track units per side)
  F_BASTION      massive dreadnought hull with central command citadel superstructure amidships
  E_SINGULARITY  central/rear reactor core with glowing red vertical citadel vents and twin rear radiator grilles
  A_AEGIS        layered front glacis, sloped crimson front fender shoulders, and segmented modular side armor skirts

Axes: +X = front, +Y = left, +Z = up, 1 unit = 1 m.
Run: blender --background --factory-startup --python build_boss_titan.py -- <out_dir>
"""
import math, os, sys
from mathutils import Vector

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
import tankkit as tk
from tankkit import T, Group

OUT = tk.out_dir()
scene = tk.reset_scene('Tank_BossTitan')

CAMO = ((0.065, 0.068, 0.072), (0.14, 0.145, 0.155), (0.095, 0.10, 0.108))  # dark charcoal / slate steel / gunmetal
tk.MATS.update({
    'paint': tk.make_mat('TTN_Paint_DarkSteel', (0.88, 0.88, 0.90), (1.05, 1.05, 1.08), metal=0.42,
                         rough=(0.42, 0.68), wear=0.78, camo=(CAMO, (0.32, 0.66), 0.55),
                         worn=(0.34, 0.35, 0.37), dust=0.50, dust_col=(0.20, 0.18, 0.16)),
    'steel': tk.make_mat('TTN_Plate_Steel', (0.16, 0.165, 0.175), (0.23, 0.24, 0.255), metal=0.62,
                         rough=(0.36, 0.56), wear=0.82, dust=0.38, worn=(0.48, 0.49, 0.51)),
    'gunmetal': tk.make_mat('TTN_Gunmetal', (0.04, 0.042, 0.046), (0.065, 0.068, 0.074), metal=0.68,
                            rough=(0.28, 0.48), wear=0.72, dust=0.22, worn=(0.38, 0.39, 0.41)),
    'dark': tk.make_mat('TTN_Track_Steel', (0.032, 0.032, 0.034), (0.052, 0.05, 0.048), metal=0.78,
                        rough=(0.45, 0.70), wear=1.0, dust=0.52, worn=(0.38, 0.37, 0.35), nscale=6.0),
    'rubber': tk.make_mat('TTN_Rubber', (0.015, 0.015, 0.016), (0.025, 0.025, 0.026), metal=0.0,
                          rough=(0.82, 0.94), wear=0.0, dust=0.75, grime=0.2, bump=0.1),
    'accent': tk.make_mat('TTN_Accent_Blue', (0.024, 0.12, 0.42), (0.038, 0.19, 0.58), metal=0.20,
                          rough=(0.38, 0.56), wear=0.82, dust=0.22, worn=(0.32, 0.33, 0.36)),
    'glow': tk.simple_mat('TTN_Glow_Blue', (0.08, 0.42, 1.0), 0.18),
    'glass': tk.simple_mat('TTN_Optic_Glass', (0.005, 0.015, 0.035), 0.04, 0.3),
    'lamp': tk.simple_mat('TTN_Lamp_Glass', (0.95, 0.92, 0.82), 0.08),
})

DECK = 2.15
GZ = 2.62
FRONT_TX = 3.10
REAR_TX = -3.10
FRONT_GX = 4.25
REAR_GX = -4.25

ROOT = tk.empty('Tank_Boss_Titan', (0, 0, 0))
HULL_P = tk.empty('Hull_Pivot', (0, 0, 0), ROOT)
TURRET_FRONT_P = tk.empty('Turret_Front_Pivot', (FRONT_TX, 0, DECK), HULL_P)
GUN_FRONT_P = tk.empty('Gun_Front_Pivot', (FRONT_GX, 0, GZ), TURRET_FRONT_P)
TURRET_REAR_P = tk.empty('Turret_Rear_Pivot', (REAR_TX, 0, DECK), HULL_P)
GUN_REAR_P = tk.empty('Gun_Rear_Pivot', (REAR_GX, 0, GZ), TURRET_REAR_P)

hull = Group('Hull')
running = Group('RunningGear_All')
tracks = Group('Track_All')
turret_front = Group('Turret_Front')
gun_front = Group('Gun_Front')
turret_rear = Group('Turret_Rear')
gun_rear = Group('Gun_Rear')

X_AX = (0, math.pi / 2, 0)
Y_AX = (math.pi / 2, 0, 0)


def plate(g, size, M, key='steel', bolts=(3, 2)):
    g.box(key, size, M)
    for i in range(bolts[0]):
        for j in range(bolts[1]):
            g.cyl('gunmetal', 0.028, 0.028, M @ T((-size[0] / 2 + size[0] * (i + 0.5) / bolts[0],
                                                   -size[1] / 2 + size[1] * (j + 0.5) / bolts[1], size[2] / 2 + 0.012)), 8)


def tow_shackle(g, pos, d=1):
    x, y, z = pos
    g.box('gunmetal', (0.18, 0.22, 0.16), T((x, y, z)))
    pts = [
        (x + d * 0.04, y - 0.07, z - 0.02),
        (x + d * 0.22, y - 0.08, z - 0.16),
        (x + d * 0.26, y, z - 0.22),
        (x + d * 0.22, y + 0.08, z - 0.16),
        (x + d * 0.04, y + 0.07, z - 0.02),
    ]
    g.tube('steel', pts, 0.032, closed=False, bezier=True)


# ---------------------------------------------------------------------------
# F_BASTION + A_AEGIS super-heavy dreadnought hull
# ---------------------------------------------------------------------------
# Lower hull tub between the tracks
hull.prism_xz('paint', [(-5.42, 0.58), (4.65, 0.58), (5.55, 1.15), (5.20, 1.52), (-5.42, 1.52)], -1.58, 1.58)
# Upper hull superstructure deck spanning over inner track frames (vertical stern wall at X = -5.42 up to Z = 1.92)
hull.prism_xz('paint', [(-5.42, 1.15), (5.30, 1.46), (4.25, DECK), (-4.95, DECK), (-5.42, 1.92)], -2.62, 2.62)

# Raised turret ring plinths on front and rear decks
for tx in (FRONT_TX, REAR_TX):
    hull.cyl('steel', 1.62, 0.08, T((tx, 0, DECK + 0.02)), 48)
    hull.cyl('gunmetal', 1.50, 0.06, T((tx, 0, DECK + 0.05)), 48)

# Sloped front glacis ribbed armor panels (center)
g0, g1 = Vector((5.30, 0, 1.46)), Vector((4.25, 0, DECK))
gdir = (g1 - g0).normalized()
gnrm = Vector((-gdir.z, 0, gdir.x))
gnrm = gnrm if gnrm.x > 0 else -gnrm
plate(hull, (1.18, 2.85, 0.10), tk.frame(g0.lerp(g1, 0.52) + gnrm * 0.05, gdir, gnrm), 'steel', (3, 6))
for ky in (-1.05, -0.35, 0.35, 1.05):
    p_rib = g0.lerp(g1, 0.52) + gnrm * 0.11 + Vector((0, ky, 0))
    hull.box('gunmetal', (1.12, 0.06, 0.04), tk.frame(p_rib, gdir, gnrm))

# Lower front glacis nose bar + front tow shackles
hull.box('steel', (0.28, 3.10, 0.28), T((5.42, 0, 1.12)))
for sy in (-0.88, 0.88):
    tow_shackle(hull, (5.52, sy, 1.06), d=1)

# Recessed rectangular warm-white LED headlights in lower front glacis sponsons
for s in (1, -1):
    hull.box('steel', (0.42, 0.58, 0.26), T((5.18, s * 1.12, 1.32)))
    hull.box('gunmetal', (0.16, 0.48, 0.16), T((5.32, s * 1.12, 1.32)))
    hull.box('lamp', (0.04, 0.40, 0.10), T((5.39, s * 1.12, 1.32)))

# Sloped Crimson Red Front Fender Shoulders over the tracks (signature reference detail)
f0, f1 = Vector((5.68, 0, 1.18)), Vector((4.45, 0, 1.98))
fdir = (f1 - f0).normalized()
fnrm = Vector((-fdir.z, 0, fdir.x))
fnrm = fnrm if fnrm.x > 0 else -fnrm
for s in (1, -1):
    fy = s * 2.22
    hull.prism_xz('paint', [(4.35, 1.12), (5.68, 1.12), (5.68, 1.24), (4.45, 1.98), (3.85, 1.98)],
                  fy - 0.56, fy + 0.56)
    p_sh = f0.lerp(f1, 0.50) + fnrm * 0.06 + Vector((0, fy, 0))
    plate(hull, (1.38, 1.06, 0.12), tk.frame(p_sh, fdir, fnrm), 'accent', (3, 3))
    # Top red fender cap plate
    plate(hull, (0.68, 1.06, 0.10), T((4.12, fy, 1.98)), 'accent', (2, 3))
    # Outer front mudguard cheek
    hull.box('steel', (1.30, 0.10, 0.76), T((4.88, s * 2.78, 1.42)))

# Sloped Rear Fender Shoulders with Crimson Red trim
r0, r1 = Vector((-5.68, 0, 1.22)), Vector((-4.65, 0, 1.96))
rdir = (r1 - r0).normalized()
rnrm = Vector((rdir.z, 0, -rdir.x))
rnrm = rnrm if rnrm.x < 0 else -rnrm
for s in (1, -1):
    ry = s * 2.22
    hull.prism_xz('paint', [(-5.68, 1.12), (-4.25, 1.12), (-4.25, 1.96), (-4.65, 1.96), (-5.68, 1.24)],
                  ry - 0.56, ry + 0.56)
    p_rsh = r0.lerp(r1, 0.52) + rnrm * 0.05 + Vector((0, ry, 0))
    plate(hull, (1.18, 1.04, 0.10), tk.frame(p_rsh, rdir, rnrm), 'accent', (2, 3))

# Heavy Segmented Modular Side Skirt Armor Blocks (6 massive blocks per side)
SKIRT_XS = (-3.65, -2.20, -0.75, 0.70, 2.15, 3.55)
for s in (1, -1):
    sy = s * 2.76
    # Continuous backing beam
    hull.box('gunmetal', (8.80, 0.12, 0.86), T((-0.05, s * 2.66, 1.42)))
    for idx, sx in enumerate(SKIRT_XS):
        bw = 1.34
        # Upper and lower modular armor block segments
        plate(hull, (bw, 0.22, 0.54), T((sx, sy, 1.62)), 'paint', (2, 2))
        plate(hull, (bw, 0.24, 0.48), T((sx, sy + s * 0.02, 1.06)), 'steel', (2, 2))
        # Vertical seam ribs
        hull.box('gunmetal', (0.06, 0.26, 1.04), T((sx - bw / 2 + 0.03, sy, 1.34)))
        hull.box('gunmetal', (0.06, 0.26, 1.04), T((sx + bw / 2 - 0.03, sy, 1.34)))
        # Subtle red accent strip on end skirt blocks
        if idx in (0, 5):
            hull.box('accent', (bw * 0.88, 0.04, 0.10), T((sx, sy + s * 0.12, 1.82)))

# Upper hull side sponsons & armored deck walkways around turrets
for s in (1, -1):
    hull.box('paint', (8.60, 0.85, 0.26), T((-0.10, s * 2.18, DECK - 0.10)))
    for kx in range(-4, 5):
        hull.box('steel', (0.10, 0.88, 0.06), T((kx * 0.95, s * 2.18, DECK + 0.04)))

# ---------------------------------------------------------------------------
# Central Command Citadel Superstructure (amidships between the two turrets)
# ---------------------------------------------------------------------------
# Base sloped armored collar (X: -1.22..1.22, Y: -1.72..1.72, Z: DECK..DECK+0.55)
CB0 = [(-1.22, -1.72), (1.22, -1.72), (1.22, 1.72), (-1.22, 1.72)]
CB1 = [(-1.02, -1.28), (1.02, -1.28), (1.02, 1.28), (-1.02, 1.28)]
hull.loft_xy('paint', CB0, DECK - 0.02, CB1, DECK + 0.55)
for s in (1, -1):
    # Crimson red lower trim bar on citadel collar
    hull.box('accent', (2.28, 0.08, 0.12), T((0, s * 1.68, DECK + 0.08)))
    # Sloped side ventilation louver bays with red inner glow
    for lx in (-0.52, 0.52):
        hull.box('gunmetal', (0.78, 0.18, 0.34), T((lx, s * 1.46, DECK + 0.30), (s * 0.52, 0, 0)))
        hull.box('glow', (0.68, 0.04, 0.24), T((lx, s * 1.50, DECK + 0.30), (s * 0.52, 0, 0)))
        for k in range(5):
            dz = -0.10 + k * 0.05
            hull.box('steel', (0.74, 0.08, 0.025),
                     T((lx, s * (1.52 - dz * 0.45), DECK + 0.30 + dz), (s * 0.52, 0, 0)))

# Middle armored citadel block with glowing red vertical radiator slits (Z: DECK+0.55..DECK+1.08)
MZ0, MZ1 = DECK + 0.55, DECK + 1.08
MC = (MZ0 + MZ1) / 2
hull.box('paint', (1.84, 2.16, MZ1 - MZ0), T((0, 0, MC)))
# Corner armor pillars
for sx in (-1, 1):
    for sy in (-1, 1):
        hull.box('steel', (0.24, 0.24, MZ1 - MZ0 + 0.04), T((sx * 0.84, sy * 1.00, MC)))
# Vertical red-glowing radiator louver bays on left/right and front/rear of middle citadel
for s in (1, -1):
    for lx in (-0.38, 0.38):
        hull.box('gunmetal', (0.52, 0.12, 0.42), T((lx, s * 1.05, MC)))
        hull.box('glow', (0.42, 0.04, 0.34), T((lx, s * 1.09, MC)))
        for k in range(6):
            hull.box('steel', (0.46, 0.06, 0.025), T((lx, s * 1.10, MC - 0.14 + k * 0.056)))
    for ly in (-0.42, 0.42):
        hull.box('gunmetal', (0.12, 0.52, 0.42), T((s * 0.89, ly, MC)))
        hull.box('glow', (0.04, 0.42, 0.34), T((s * 0.93, ly, MC)))
        for k in range(6):
            hull.box('steel', (0.06, 0.46, 0.025), T((s * 0.94, ly, MC - 0.14 + k * 0.056)))

# Upper command bridge block with glowing red horizontal visors & crimson panels (Z: DECK+1.08..DECK+1.44)
UZ0, UZ1 = DECK + 1.08, DECK + 1.44
UC = (UZ0 + UZ1) / 2
hull.box('steel', (1.96, 2.28, 0.06), T((0, 0, UZ0)))
hull.box('paint', (1.52, 1.76, UZ1 - UZ0), T((0, 0, UC)))
for s in (1, -1):
    # Crimson red cheek panels on upper bridge
    hull.box('accent', (1.44, 0.06, 0.22), T((0, s * 0.87, UC)))
    hull.box('accent', (0.06, 1.66, 0.22), T((s * 0.75, 0, UC)))
    # Twin glowing red horizontal observation slits on front & rear
    for ly in (-0.38, 0.38):
        hull.box('gunmetal', (0.08, 0.46, 0.10), T((s * 0.76, ly, UC + 0.02)))
        hull.box('glow', (0.04, 0.38, 0.045), T((s * 0.79, ly, UC + 0.02)))
    # Twin glowing red horizontal observation slits on left & right sides
    for lx in (-0.34, 0.34):
        hull.box('gunmetal', (0.44, 0.08, 0.10), T((lx, s * 0.88, UC + 0.02)))
        hull.box('glow', (0.36, 0.04, 0.045), T((lx, s * 0.91, UC + 0.02)))

# Citadel roof cap, twin hatches, and 3 vertical comms antennas
hull.box('steel', (1.42, 1.64, 0.06), T((0, 0, UZ1 + 0.02)))
for ly in (-0.38, 0.38):
    hull.box('paint', (0.62, 0.56, 0.08), T((0.0, ly, UZ1 + 0.08)))
    hull.box('gunmetal', (0.48, 0.42, 0.04), T((0.0, ly, UZ1 + 0.13)))
for ax, ay, ah in ((-0.48, 0.72, 1.35), (0.12, 0.0, 1.65), (-0.48, -0.72, 1.25)):
    az = UZ1 + 0.06
    hull.cyl('gunmetal', 0.09, 0.14, T((ax, ay, az + 0.07)), 12)
    hull.cyl('steel', 0.05, 0.18, T((ax, ay, az + 0.20)), 10)
    hull.rod('gunmetal', (ax, ay, az + 0.26), (ax, ay, az + ah), 0.018, 8)
    hull.cyl('glow', 0.028, 0.05, T((ax, ay, az + ah)), 8)

# ---------------------------------------------------------------------------
# Rear Hull: Central Twin Armored Louver Doors & Left/Right Glowing Red Radiators
# ---------------------------------------------------------------------------
# Central twin rear louver doors (flush on stern wall X = -5.42)
hull.box('steel', (0.14, 1.76, 0.78), T((-5.44, 0, 1.52)))
for sy in (-0.42, 0.42):
    hull.box('gunmetal', (0.12, 0.72, 0.64), T((-5.48, sy, 1.52)))
    hull.box('glow', (0.04, 0.62, 0.54), T((-5.52, sy, 1.52)))
    for k in range(7):
        hull.box('steel', (0.06, 0.68, 0.035), T((-5.54, sy, 1.28 + k * 0.08)))

# Left and right rear fender glowing red radiator grilles (exposed weak spot on stern wall)
for s in (1, -1):
    ry = s * 1.76
    hull.box('steel', (0.14, 1.26, 0.44), T((-5.44, ry, 1.56)))
    hull.box('gunmetal', (0.12, 1.12, 0.30), T((-5.48, ry, 1.56)))
    hull.box('glow', (0.04, 1.02, 0.20), T((-5.52, ry, 1.56)))
    for k in range(9):
        hull.box('steel', (0.06, 0.035, 0.26), T((-5.54, ry - 0.44 + k * 0.11, 1.56)))
    tow_shackle(hull, (-5.46, s * 1.12, 1.04), d=-1)

# ---------------------------------------------------------------------------
# CH_COLOSSUS Tandem Quad-Track Crawler (2 massive track units per side)
# ---------------------------------------------------------------------------
UNITS = (2.82, -2.82)
TY = 2.22
WZ, WR = 0.52, 0.44


def heavy_link(g, M):
    g.box('dark', (0.20, 1.04, 0.065), M)
    for sy, ang in ((0.24, 0.50), (-0.24, -0.50)):
        g.box('dark', (0.065, 0.46, 0.05), M @ T((0, sy, 0.05), (0, 0, ang)))
    for y in (-0.54, 0.54):
        g.box('dark', (0.085, 0.06, 0.085), M @ T((0.1, y, 0)))
    g.box('dark', (0.10, 0.08, 0.14), M @ T((0, 0, -0.1)))


for s in (1, -1):
    ty = s * TY
    for cx in UNITS:
        wx = [cx - 1.26, cx - 0.42, cx + 0.42, cx + 1.26]
        idl, spr = (cx + 1.92, 0.84, 0.35), (cx - 1.92, 0.84, 0.35)
        for x in wx:
            for dy in (-0.28, 0.28):
                running.cyl('rubber', WR, 0.18, T((x, ty + dy, WZ), Y_AX), 32)
                running.cyl('paint', WR - 0.07, 0.20, T((x, ty + dy, WZ), Y_AX), 32)
                running.cyl('gunmetal', 0.15, 0.22, T((x, ty + dy, WZ), Y_AX), 16)
        for p_ in (idl, spr):
            for dy in (-0.29, 0.29):
                running.cyl('dark', p_[2], 0.14, T((p_[0], ty + dy, p_[1]), Y_AX), 28)
        for dy in (-0.29, 0.29):
            for k in range(12):
                a = k * math.tau / 12
                running.box('dark', (0.08, 0.10, 0.11),
                            T((spr[0] + spr[2] * math.cos(a), ty + dy, spr[1] + spr[2] * math.sin(a)), (0, -a, 0)))
        running.box('steel', (4.10, 0.26, 0.36), T((cx, s * 1.72, 0.84)))
        for bx in (cx - 0.84, cx + 0.84):
            running.cyl('gunmetal', 0.24, 0.30, T((bx, s * 1.76, 0.84), Y_AX), 20)
        pts = []
        rr = WR + 0.038
        tk.arc(pts, wx[0], WZ, rr, 200, 270, 4)
        tk.arc(pts, wx[-1], WZ, rr, 270, 330, 4)
        tk.arc(pts, idl[0], idl[1], idl[2] + 0.038, -40, 90, 10)
        tk.arc(pts, spr[0], spr[1], spr[2] + 0.038, 90, 230, 10)
        tk.lay_track(tracks, pts, 0.20, ty, heavy_link)


# ---------------------------------------------------------------------------
# Twin Heavy Dreadnought Turrets (Front at +3.10 facing +X, Rear at -3.10 facing -X)
# ---------------------------------------------------------------------------
def build_dreadnought_turret(t_grp, g_grp, cx, d, is_rear=False):
    """Build one heavy twin-cannon dreadnought turret centred at (cx, 0, DECK) facing d (+1 or -1)."""
    tz0 = DECK + 0.06
    tz1 = DECK + 0.94
    t_grp.cyl('steel', 1.44, 0.14, T((cx, 0, DECK + 0.03)), 48)

    # Faceted octagonal turret hull footprint (compact ~1.50m radius so 360° yaw clears central citadel)
    tb_local = [
        (1.42, 0.78),
        (0.92, 1.54),
        (-0.88, 1.58),
        (-1.46, 1.08),
        (-1.46, -1.08),
        (-0.88, -1.58),
        (0.92, -1.54),
        (1.42, -0.78),
    ]
    tt_local = [(x * 0.82, y * 0.80) for x, y in tb_local]
    if d < 0:
        tb = [(cx - x, -y) for x, y in tb_local]
        tt = [(cx - x, -y) for x, y in tt_local]
    else:
        tb = [(cx + x, y) for x, y in tb_local]
        tt = [(cx + x, y) for x, y in tt_local]

    t_grp.loft_xy('paint', tb, tz0, tt, tz1)
    t_grp.tube('steel', [(x, y, tz1 + 0.005) for x, y in tt], 0.022, closed=True, bezier=False)

    # Crimson Red sloped cheek armor plates on left & right turret cheeks + chevron emblem
    for s in (1, -1):
        a = Vector((cx + d * 1.29, s * 0.71, (tz0 + tz1) * 0.50))
        b = Vector((cx + d * 0.84, s * 1.40, (tz0 + tz1) * 0.50))
        horiz_dir = (b - a).normalized()
        slope_up = Vector((-d * 0.18, -s * 0.24, tz1 - tz0)).normalized()
        out_n = horiz_dir.cross(slope_up).normalized()
        if out_n.z < 0:
            out_n = -out_n
        x_tan = slope_up.cross(out_n).normalized()
        p_cheek = a.lerp(b, 0.50) + out_n * 0.045
        plate(t_grp, (0.76, 0.68, 0.09), tk.frame(p_cheek, x_tan, out_n), 'accent', (2, 2))
        # Side crimson armor panel along turret flank (flush with sloped side wall)
        flank_a = Vector((cx + d * 0.84, s * 1.40, (tz0 + tz1) * 0.50))
        flank_b = Vector((cx - d * 0.80, s * 1.44, (tz0 + tz1) * 0.50))
        flank_x = (flank_b - flank_a).normalized()
        flank_up = Vector((0, -s * 0.31, tz1 - tz0)).normalized()
        flank_n = flank_x.cross(flank_up).normalized()
        if flank_n.y * s < 0:
            flank_n = -flank_n
        flank_tan = flank_up.cross(flank_n).normalized()
        p_flank = flank_a.lerp(flank_b, 0.50) + flank_n * 0.04
        plate(t_grp, (1.28, 0.64, 0.08), tk.frame(p_flank, flank_tan, flank_n), 'accent', (3, 2))
        # Emblem diamond on front cheek
        p_emb = p_cheek + out_n * 0.05
        emb_dir = (x_tan + slope_up).normalized()
        t_grp.box('paint', (0.22, 0.22, 0.02), tk.frame(p_emb, emb_dir, out_n))

    # Top optical rangefinder hood with twin glowing red sensor lenses
    rz0, rz1 = tz1, tz1 + 0.28
    rc = (rz0 + rz1) / 2
    t_grp.box('paint', (1.18, 1.12, rz1 - rz0), T((cx + d * 0.08, 0, rc)))
    t_grp.box('steel', (1.02, 0.96, 0.05), T((cx + d * 0.08, 0, rz1 + 0.02)))
    t_grp.box('gunmetal', (0.16, 0.82, 0.16), T((cx + d * 0.64, 0, rc)))
    for sy in (-0.22, 0.22):
        t_grp.box('glow', (0.04, 0.24, 0.07), T((cx + d * 0.71, sy, rc)))

    # Turret rear bustle & ventilation louvers
    t_grp.box('steel', (0.42, 1.86, 0.56), T((cx - d * 1.42, 0, tz0 + 0.42)))
    for sy in (-0.52, 0.52):
        t_grp.box('gunmetal', (0.10, 0.56, 0.34), T((cx - d * 1.62, sy, tz0 + 0.42)))
        for k in range(5):
            t_grp.box('steel', (0.06, 0.52, 0.03), T((cx - d * 1.65, sy, tz0 + 0.30 + k * 0.06)))

    # Rear turret whip antennas (matching reference sheet side/rear views)
    if is_rear:
        for sy in (-0.78, 0.78):
            ax = cx - d * 1.25
            t_grp.cyl('gunmetal', 0.06, 0.10, T((ax, sy, tz1 + 0.05)), 10)
            t_grp.rod('gunmetal', (ax, sy, tz1 + 0.08), (ax, sy, tz1 + 1.15), 0.015, 8)

    # -----------------------------------------------------------------------
    # Twin High-Caliber Heavy Cannons (pitch group pivoted at cx + d * 1.15, 0, GZ)
    # -----------------------------------------------------------------------
    gx = cx + d * 1.15
    # Wide armored mantlet housing both barrels
    g_grp.box('steel', (0.64, 1.72, 0.56), T((gx + d * 0.06, 0, GZ)))
    g_grp.box('gunmetal', (0.48, 1.54, 0.44), T((gx + d * 0.22, 0, GZ)))

    for sy in (-0.42, 0.42):
        # Armored recoil recuperator sleeve
        g_grp.box('steel', (0.78, 0.42, 0.40), T((gx + d * 0.46, sy, GZ)))
        g_grp.cyl('gunmetal', 0.19, 0.85, T((gx + d * 0.82, sy, GZ), X_AX), 28)
        # Main heavy barrel tube
        g_grp.cyl('steel', 0.145, 2.55, T((gx + d * 2.02, sy, GZ), X_AX), 28)
        # Bore evacuator (fume extractor) + reinforcement collar rings
        g_grp.cyl('paint', 0.185, 0.58, T((gx + d * 1.72, sy, GZ), X_AX), 28)
        for rx in (1.40, 2.04, 2.65):
            g_grp.cyl('gunmetal', 0.165, 0.08, T((gx + d * rx, sy, GZ), X_AX), 28)
        # Heavy cylindrical multi-ring muzzle brake (muzzle tip at cx + d * 4.45 = ±7.55)
        g_grp.cyl('gunmetal', 0.19, 0.36, T((gx + d * 3.12, sy, GZ), X_AX), 28)
        g_grp.cyl('steel', 0.205, 0.07, T((gx + d * 3.02, sy, GZ), X_AX), 28)
        g_grp.cyl('steel', 0.205, 0.07, T((gx + d * 3.22, sy, GZ), X_AX), 28)
        # Dark hollow bore recess at muzzle face
        g_grp.cyl('dark', 0.115, 0.08, T((gx + d * 3.27, sy, GZ), X_AX), 24)


build_dreadnought_turret(turret_front, gun_front, FRONT_TX, +1, is_rear=False)
build_dreadnought_turret(turret_rear, gun_rear, REAR_TX, -1, is_rear=True)

# ---------------------------------------------------------------------------
# Build + stage
# ---------------------------------------------------------------------------
objs = [
    hull.build(HULL_P),
    turret_front.build(TURRET_FRONT_P),
    gun_front.build(GUN_FRONT_P),
    turret_rear.build(TURRET_REAR_P),
    gun_rear.build(GUN_REAR_P),
    running.build(HULL_P, bevel=0.006),
    tracks.build(HULL_P, bevel=0.006),
]

cams = tk.setup_stage(scene, {
    'front34': ((19.5, -16.0, 9.0), (0.3, 0, 2.1), 45),
    'rear34': ((-19.5, 16.0, 9.5), (-0.3, 0, 2.1), 45),
    'iso': ((21.0, -21.0, 24.0), (0.0, 0, 1.6), 55),
}, ground_col=((0.14, 0.13, 0.12), (0.2, 0.19, 0.17)))
tk.save_and_render(scene, cams, OUT, 'tank_boss_titan.blend', objs)
