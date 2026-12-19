"""BATTLE TANK - BOSS_HYDRA "HYDRA MLRS-9" sector 02 rocket-artillery cruiser, Blender build script.

Loadout (public/src/game/vehicles/bosses.js, SECTOR_BOSS_CONFIGS): HYDRA_MLRS · CH_HYDRA · F_HYDRA · E_OMEGA · A_HYDRA + [ROCKET_LAUNCHER]
  HYDRA_MLRS       three 9-tube (3x3) launcher heads: one on the rotating turret (pitch group),
                   two fixed on raised pylons on the hull flanks
  CH_HYDRA         amphibious hover-crawler: rubber cushion skirt, lift-fan intakes, stern jets
  F_HYDRA          long, low artillery-cruiser hull with a boat bow and a low armoured bridge
  E_OMEGA          fusion plant: cyan-glowing deck vents and three stern jet nozzles
  A_HYDRA          spaced cruiser plating on stand-off brackets along the flanks
  ROCKET_LAUNCHER  twin 2-tube homing ATGM pods on the turret
Agreed with the user: Mammoth-sized footprint but longer and lower, centre turret head + two
fixed hull heads, arctic white-grey camouflage with cyan (#06B6D4) accents.

Axes: +X = front, +Y = left, +Z = up, 1 unit = 1 m.
Run: blender --background --factory-startup --python build_boss_hydra.py -- <out_dir>
"""
import math, os, sys
from mathutils import Vector

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
import tankkit as tk
from tankkit import T, Group

OUT = tk.out_dir()
scene = tk.reset_scene('Tank_BossHydra')

CAMO = ((0.14, 0.15, 0.16), (0.62, 0.64, 0.66), (0.38, 0.4, 0.42))  # steel / snow white / pale grey
ICE_DUST = (0.5, 0.55, 0.6)
tk.MATS.update({
    'paint': tk.make_mat('HYD_Paint_Arctic', (0.9, 0.9, 0.92), (1.06, 1.06, 1.08), metal=0.2,
                         rough=(0.45, 0.7), wear=0.7, camo=(CAMO, (0.34, 0.62), 0.6),
                         worn=(0.25, 0.26, 0.27), dust=0.5, dust_col=ICE_DUST),
    'steel': tk.make_mat('HYD_Plate_Steel', (0.12, 0.13, 0.14), (0.17, 0.18, 0.19), metal=0.55,
                         rough=(0.35, 0.55), wear=0.7, dust=0.4, worn=(0.5, 0.5, 0.52), dust_col=ICE_DUST),
    'gun': tk.make_mat('HYD_Launcher_Graphite', (0.05, 0.055, 0.06), (0.08, 0.085, 0.09), metal=0.5,
                       rough=(0.35, 0.55), wear=0.6, dust=0.2, worn=(0.45, 0.45, 0.47)),
    'dark': tk.make_mat('HYD_Steel_Dark', (0.035, 0.035, 0.036), (0.06, 0.058, 0.055), metal=0.75,
                        rough=(0.4, 0.65), wear=0.9, dust=0.4, worn=(0.42, 0.41, 0.39), nscale=6.0, dust_col=ICE_DUST),
    'skirt': tk.make_mat('HYD_Skirt_Rubber', (0.025, 0.027, 0.03), (0.04, 0.042, 0.046), metal=0.0,
                         rough=(0.7, 0.88), wear=0.0, dust=0.12, grime=0.3, bump=0.35, nscale=4.0, dust_col=ICE_DUST),
    'exhaust': tk.make_mat('HYD_Nozzle_Burnt', (0.05, 0.045, 0.045), (0.09, 0.08, 0.075), metal=0.6,
                           rough=(0.5, 0.75), wear=0.4, dust=0.1, worn=(0.25, 0.2, 0.18)),
    'accent': tk.make_mat('HYD_Accent_Cyan', (0.0, 0.2, 0.26), (0.01, 0.27, 0.34), metal=0.1,
                          rough=(0.4, 0.55), wear=0.8, dust=0.2, worn=(0.3, 0.3, 0.3)),
    'glow': tk.simple_mat('HYD_Glow_Cyan', (0.1, 0.75, 0.95), 0.25),
    'glass': tk.simple_mat('HYD_Optic_Glass', (0.01, 0.02, 0.03), 0.04, 0.3),
    'lamp': tk.simple_mat('HYD_Lamp_Glass', (0.55, 0.53, 0.45), 0.08),
})

DECK = 1.55
ROOT = tk.empty('Tank_Boss_Hydra', (0, 0, 0))
HULL_P = tk.empty('Hull_Pivot', (0, 0, 0), ROOT)
TURRET_P = tk.empty('Turret_Pivot', (0, 0, DECK), HULL_P)
GUN_ORIGIN = Vector((1.0, 0, 2.55))
ELEV = math.radians(20)
GUN_P = tk.empty('Gun_Pivot', tuple(GUN_ORIGIN), TURRET_P)

hull = Group('Hull')
turret = Group('Turret')
gun = Group('Gun_HydraMLRS')
X_AX = (0, math.pi / 2, 0)


def launcher_head(g, center, pitch, size=(1.2, 1.1, 1.05)):
    """3x3 tube MLRS head facing +X, pitched up by `pitch` (radians) about its centre."""
    M = T(center, (0, -pitch, 0))
    g.box('gun', size, M)
    g.box('paint', (size[0] * 0.98, size[1] + 0.04, 0.06), M @ T((0, 0, size[2] / 2 + 0.03)))
    g.box('accent', (0.05, size[1] + 0.02, 0.08), M @ T((-size[0] * 0.3, 0, size[2] / 2 + 0.02)))
    fx = size[0] / 2
    for iy in (-1, 0, 1):
        for iz in (-1, 0, 1):
            off = T((fx + 0.02, iy * 0.32, iz * 0.3))
            g.cyl('dark', 0.13, 0.08, M @ off @ T((0, 0, 0), X_AX), 18)
            g.cyl('glow', 0.135, 0.02, M @ off @ T((0.045, 0, 0), X_AX), 18)
            g.cyl('dark', 0.085, 0.025, M @ off @ T((0.06, 0, 0), X_AX), 14)
    # Side blast shields
    for s in (1, -1):
        g.box('steel', (size[0] * 0.9, 0.05, size[2] * 0.9), M @ T((0, s * (size[1] / 2 + 0.03), 0)))


# ---------------------------------------------------------------------------
# CH_HYDRA amphibious hover-crawler: boat plenum, cushion skirt, skirt fingers
# ---------------------------------------------------------------------------
PLAN = [(5.5, 0.0), (4.4, 1.95), (-4.7, 2.3), (-5.2, 1.95), (-5.2, -1.95), (-4.7, -2.3), (4.4, -1.95)]
hull.loft_xy('paint', [(x * 0.97, y * 0.97) for x, y in PLAN], 0.45, PLAN, 0.8)
hull.tube('steel', [(x, y, 0.81) for x, y in PLAN], 0.035, closed=True)
hull.tube('skirt', [(x * 1.03, y * 1.05, 0.38) for x, y in PLAN], 0.34, closed=True, res=16)
plan_v = [Vector((x * 1.05, y * 1.08, 0.0)) for x, y in PLAN]
for p, tan in tk.resample(plan_v, 0.3):
    c = p + Vector((tan.y, -tan.x, 0)) * 0.06
    hull.box('skirt', (0.28, 0.08, 0.26), T((c.x, c.y, 0.17), (0, 0, math.atan2(tan.y, tan.x))))
hull.tube('accent', [(x * 0.985, y * 0.985, 0.64) for x, y in PLAN], 0.025, closed=True, bezier=False)

# ---------------------------------------------------------------------------
# F_HYDRA long low cruiser hull + bridge
# ---------------------------------------------------------------------------
hull.prism_xz('paint', [(-5.05, 0.75), (4.0, 0.75), (5.25, 1.0), (3.6, DECK), (-4.95, DECK)], -1.8, 1.8)
hull.rod('steel', (3.6, -1.8, DECK + 0.006), (3.6, 1.8, DECK + 0.006), 0.025)
for s in (1, -1):
    hull.rod('steel', (-4.95, s * 1.8, DECK + 0.006), (3.6, s * 1.8, DECK + 0.006), 0.02)
# Low armoured bridge with cyan visor (stays below the centre launcher sweep)
hull.loft_xy('paint', [(3.45, -0.75), (3.45, 0.75), (2.3, 0.95), (2.3, -0.95)], DECK,
             [(3.15, -0.6), (3.15, 0.6), (2.4, 0.82), (2.4, -0.82)], DECK + 0.32)
hull.box('glow', (0.02, 1.0, 0.07), T((3.3, 0, DECK + 0.2), (0, -0.55, 0)))
for s in (1, -1):
    hl = Vector((4.3, s * 1.3, 1.2))
    hull.cyl('steel', 0.09, 0.16, T(hl, X_AX), 18)
    hull.cyl('lamp', 0.075, 0.02, T(hl + Vector((0.08, 0, 0)), X_AX), 18)
# Bow lift-fan intakes (CH_HYDRA)
for s in (1, -1):
    fx, fy, fr = 2.9, s * 1.36, 0.38
    hull.cyl('steel', fr + 0.06, 0.06, T((fx, fy, DECK + 0.03)), 32)
    hull.cyl('dark', fr, 0.02, T((fx, fy, DECK + 0.06)), 32)
    for k in range(-3, 4):
        hull.box('dark', (0.018, 2 * math.sqrt(max(fr ** 2 - (k * 0.1) ** 2, 0.01)), 0.02), T((fx + k * 0.1, fy, DECK + 0.09)))

# ---------------------------------------------------------------------------
# A_HYDRA spaced plating on stand-off brackets
# ---------------------------------------------------------------------------
for s in (1, -1):
    for i in range(7):
        x = -4.3 + i * 1.15
        hull.box('steel', (1.08, 0.06, 0.55), T((x + 0.55, s * 2.02, 1.18)))
        for bx in (x + 0.2, x + 0.9):
            hull.box('dark', (0.08, 0.22, 0.08), T((bx, s * 1.9, 1.18)))
            hull.cyl('dark', 0.025, 0.04, T((bx, s * 2.055, 1.32), (math.pi / 2, 0, 0)), 8)
    hull.box('accent', (8.0, 0.02, 0.05), T((-0.3, s * 2.06, 1.43)))

# ---------------------------------------------------------------------------
# HYDRA_MLRS fixed flank heads on raised pylons (aft of the turret sweep)
# ---------------------------------------------------------------------------
for s in (1, -1):
    py = s * 1.95
    hull.box('paint', (0.9, 0.7, 0.5), T((-2.45, py, DECK + 0.25)))
    hull.beam('steel', (-2.45, py, DECK + 0.5), (-2.4, py, DECK + 0.85), 0.35, 0.3)
    hull.rod('dark', (-2.9, py, DECK + 0.3), (-2.35, py, DECK + 0.8), 0.06, 14)
    launcher_head(hull, (-2.3, py, DECK + 1.25), ELEV, (1.1, 1.0, 0.95))

# ---------------------------------------------------------------------------
# E_OMEGA: cyan-glowing deck vents + three stern jet nozzles
# ---------------------------------------------------------------------------
for x in (-3.7, -4.4):
    hull.box('dark', (0.55, 2.0, 0.05), T((x, 0, DECK + 0.025)))
    hull.box('glow', (0.45, 1.85, 0.02), T((x, 0, DECK + 0.03)))
    for k in range(3):
        hull.box('steel', (0.035, 2.0, 0.04), T((x - 0.18 + k * 0.18, 0, DECK + 0.06)))
for y in (-1.0, 0.0, 1.0):
    hull.cyl('exhaust', 0.36, 0.55, T((-5.15, y, 1.12), X_AX), 28, r2=0.28)
    hull.cyl('steel', 0.38, 0.06, T((-4.9, y, 1.12), X_AX), 28)
    hull.cyl('glow', 0.24, 0.03, T((-5.42, y, 1.12), X_AX), 24)

# ---------------------------------------------------------------------------
# Rotating turret: centre-head mount, ATGM pods, radar mast
# ---------------------------------------------------------------------------
TZ0, TZ1 = DECK + 0.07, DECK + 0.5
turret.cyl('steel', 1.45, 0.14, T((0, 0, DECK + 0.03)), 48)
TB = [(1.6, 0.6), (0.9, 1.4), (-0.9, 1.45), (-1.6, 0.75), (-1.6, -0.75), (-0.9, -1.45), (0.9, -1.4), (1.6, -0.6)]
TT = [(x * 0.9, y * 0.88) for x, y in TB]
turret.loft_xy('paint', TB, TZ0, TT, TZ1)
turret.tube('accent', [(x, y, TZ0 + 0.06) for x, y in TB], 0.02, closed=True, bezier=False)
# Launcher cradle arms up to the gun pivot
for s in (1, -1):
    turret.beam('steel', (0.4, s * 0.62, TZ1), (GUN_ORIGIN.x, s * 0.62, GUN_ORIGIN.z), 0.22, 0.16)
    turret.cyl('dark', 0.12, 0.2, T((GUN_ORIGIN.x, s * 0.62, GUN_ORIGIN.z), (math.pi / 2, 0, 0)), 18)
# Twin ATGM pods (ROCKET_LAUNCHER)
for s in (1, -1):
    pc = Vector((-0.55, s * 1.45, TZ1 + 0.1))
    turret.box('paint', (0.95, 0.36, 0.36), T(pc))
    for dz in (-0.08, 0.08):
        turret.cyl('dark', 0.075, 0.96, T(pc + Vector((0, 0, dz)), X_AX), 16)
        turret.cyl('accent', 0.05, 0.1, T(pc + Vector((0.48, 0, dz)), X_AX), 14, r2=0.015)
    turret.beam('dark', (pc.x, s * 1.22, TZ1 - 0.1), (pc.x, s * 1.3, pc.z - 0.16), 0.3, 0.1)
# Naval radar mast with cyan beacon
turret.cyl('steel', 0.12, 0.12, T((-1.15, 0, TZ1 + 0.06)), 18)
turret.cyl('dark', 0.05, 1.3, T((-1.15, 0, TZ1 + 0.77)), 14)
turret.box('steel', (0.12, 1.4, 0.16), T((-1.15, 0, TZ1 + 1.45)))
turret.box('dark', (0.06, 1.3, 0.24), T((-1.08, 0, TZ1 + 1.45)))
turret.cyl('glow', 0.05, 0.08, T((-1.15, 0, TZ1 + 1.6)), 12)
turret.cyl('dark', 0.01, 1.6, T((-1.45, 0.5, TZ1 + 0.8)), 8, r2=0.004)
# Commander hatch and optics
turret.cyl('paint', 0.32, 0.12, T((-0.2, -0.55, TZ1 + 0.06)), 26)
for k in range(5):
    a = k * math.tau / 5 + 0.3
    turret.box('glass', (0.02, 0.1, 0.045), T((-0.2 + 0.33 * math.cos(a), -0.55 + 0.33 * math.sin(a), TZ1 + 0.08), (0, 0, a)))

# ---------------------------------------------------------------------------
# Centre HYDRA_MLRS head (pitch group, built level then elevated)
# ---------------------------------------------------------------------------
gun.cyl('dark', 0.16, 1.4, T((GUN_ORIGIN.x, 0, GUN_ORIGIN.z), (math.pi / 2, 0, 0)), 20)
launcher_head(gun, (GUN_ORIGIN.x + 0.6, 0, GUN_ORIGIN.z), 0.0, (1.3, 1.15, 1.1))

# ---------------------------------------------------------------------------
# Build, elevate the centre head, stage
# ---------------------------------------------------------------------------
objs = [hull.build(HULL_P), turret.build(TURRET_P), gun.build(GUN_P)]
GUN_P.rotation_euler = (0, -ELEV, 0)
muzzle = GUN_ORIGIN + Vector((math.cos(ELEV), 0, math.sin(ELEV))) * 1.31
print('MUZZLE_WORLD', tuple(round(v, 3) for v in muzzle))

cams = tk.setup_stage(scene, {
    'front34': ((17.5, -14.0, 7.2), (0.8, 0, 1.6), 45),
    'rear34': ((-17.0, 14.0, 8.0), (-1.0, 0, 1.5), 45),
    'iso': ((19.0, -19.0, 22.0), (0.5, 0, 1.0), 55),
}, ground_col=((0.42, 0.45, 0.48), (0.55, 0.58, 0.62)))
tk.save_and_render(scene, cams, OUT, 'tank_boss_hydra.blend', objs)
