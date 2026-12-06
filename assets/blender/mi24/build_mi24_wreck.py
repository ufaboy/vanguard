"""BATTLE TANK - shot-down, burnt-out Mi-24 inspired helicopter wreck, Blender build script.

What a burnt Hind wreck typically looks like (crash-site photos): the magnesium / aluminium
cabin burns down to its frames and floor, leaving the armoured cockpit nose, the engines and
the main gearbox slumped in the ash; the tail boom snaps off and lies apart with the fin;
rotor blades break and droop to the ground; a stub wing is torn off (kept compact for the game:
no far-flung debris, the tail lies alongside the hull);
everything is soot-black with grey-white ash, heat-blued / rusty metal and puddles of melted
alloy, with only patches of scorched paint left on the nose and tail.

Objects (collection Tank_Mi24Wreck): Wreck_Base (solid parts), Wreck_Skin (burnt-through skin
panels, solidified), Wreck_Tail (snapped-off tail boom). All static, origin on the ground.
Run:
  blender --background --factory-startup --python build_mi24_wreck.py -- <abs out_dir>
  blender --background <out_dir>/heli_mi24_wreck.blend --python ../common/bake_export.py -- <abs out_dir>
"""
import math, os, random, sys
import bmesh, bpy
from mathutils import Vector, Matrix, Euler, noise

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.join(HERE, '..', 'common'))
sys.path.insert(0, HERE)
import tankkit as tk
from tankkit import T, Group
import heli_parts as hp
from heli_parts import lerp, X_AX, Y_AX

OUT = tk.out_dir()
scene = tk.reset_scene('Tank_Mi24Wreck')
rng = random.Random(24)

ASH = (0.3, 0.29, 0.27)
SCORCH_CAMO = ((0.012, 0.012, 0.01), (0.045, 0.047, 0.028), (0.1, 0.082, 0.05))
tk.MATS.update({
    'char': tk.make_mat('MI24W_Char', (0.018, 0.017, 0.016), (0.042, 0.039, 0.035), metal=0.1, rough=(0.75, 0.95),
                        wear=0.6, worn=(0.24, 0.23, 0.22), dust=0.55, grime=0.6, bump=0.5, nscale=3.0, dust_col=ASH),
    'scorch': tk.make_mat('MI24W_Scorched_Paint', (0.75, 0.75, 0.75), (1.05, 1.05, 1.05), metal=0.1,
                          rough=(0.6, 0.88), wear=0.9, worn=(0.16, 0.075, 0.035), dust=0.5, grime=0.7, bump=0.4,
                          camo=(SCORCH_CAMO, (0.45, 0.75), 0.45), dust_col=ASH, nscale=1.5),
    'rust': tk.make_mat('MI24W_HeatTinted_Steel', (0.08, 0.04, 0.022), (0.18, 0.085, 0.04), metal=0.5,
                        rough=(0.6, 0.85), wear=0.7, worn=(0.3, 0.28, 0.26), dust=0.5, grime=0.6, bump=0.4,
                        nscale=4.0, dust_col=ASH),
    'melt': tk.make_mat('MI24W_Melted_Alloy', (0.2, 0.2, 0.19), (0.34, 0.33, 0.31), metal=0.8, rough=(0.3, 0.6),
                        wear=0.2, worn=(0.6, 0.6, 0.58), dust=0.3, grime=0.5, bump=0.6, nscale=5.0, dust_col=ASH),
    'ash': tk.make_mat('MI24W_Ash', (0.2, 0.19, 0.18), (0.36, 0.35, 0.33), metal=0.0, rough=(0.85, 0.98),
                       wear=0.0, dust=0.0, grime=0.4, bump=0.6, nscale=6.0),
    'blade': tk.make_mat('MI24W_Burnt_Blade', (0.03, 0.029, 0.028), (0.07, 0.065, 0.06), metal=0.3,
                         rough=(0.6, 0.85), wear=0.7, worn=(0.3, 0.29, 0.27), dust=0.4, grime=0.5, dust_col=ASH),
    'tip': tk.make_mat('MI24W_Blade_Tip', (0.2, 0.16, 0.04), (0.28, 0.22, 0.05), metal=0.1, rough=(0.6, 0.8),
                       wear=0.8, worn=(0.05, 0.05, 0.05), dust=0.4, grime=0.6, dust_col=ASH),
    'glass': tk.simple_mat('MI24W_Sooted_Glass', (0.012, 0.012, 0.012), 0.35, 0.2),
})
tk.MATS['char_in'] = tk.MATS['char']
# heli_parts keys that the wreck maps onto burnt materials
for k, v in (('paint', 'scorch'), ('belly', 'char'), ('frame', 'char'), ('pod', 'char'), ('dark', 'rust'),
             ('exhaust', 'rust'), ('lamp', 'glass'), ('navred', 'char'), ('navgreen', 'char'), ('rubber', 'char')):
    tk.MATS[k] = tk.MATS[v]

ROOT = tk.empty('Heli_Mi24_Wreck', (0, 0, 0))
base = Group('Wreck_Base')
skin = Group('Wreck_Skin')
tailg = Group('Wreck_Tail')
for k in ('scorch', 'char', 'char_in'):   # fixes the slot order the Solidify material offset relies on
    skin._tag([], k)


def burnt_key(fresh_x=None, bias=0.0):
    """Scorched paint survives toward fresh_x (nose / tail), soot everywhere else."""
    def key(f):
        c = f.calc_center_median()
        v = noise.noise(c * 0.9) * 0.8 + bias
        if fresh_x is not None:
            v += 1.0 - min(abs(c.x - fresh_x) / 2.2, 2.0)
        return 'scorch' if v > 0.35 else 'char'
    return key


def dent(verts, amp=0.06, scale=1.3):
    for v in verts:
        d = noise.noise_vector(v.co * scale)
        v.co += d * amp


def jag_ring(r, amp=0.25, seed=0.0):
    """Tear an open loft end: push the ring's points along X by noise."""
    for i, v in enumerate(r):
        v.co.x += noise.noise(Vector((i * 0.7, seed, 0.3))) * amp + rng.uniform(-amp, amp) * 0.5
        v.co += noise.noise_vector(v.co * 2.0 + Vector((seed, 0, 0))) * amp * 0.3


def collect(g, fn):
    return tk.new_verts(g.bm, fn)


# ---------------------------------------------------------------------------
# 1. Main wreck in intact coordinates (then rolled, pitched and dropped)
# ---------------------------------------------------------------------------
main_base, main_skin = [], []

# Armoured nose section: intact shape, glass gone, ending in a torn edge
def nose():
    rings = hp.loft(skin, burnt_key(fresh_x=5.6), [hp.ring(s, 32) for s in hp.stations(hp.FUSE, 6.55, 2.75, 0.2)],
                    cap0=True)
    jag_ring(rings[-1], 0.3, 1.0)
main_skin += collect(skin, nose)


# Cabin and rear section: skin burnt through above a ragged line, more left near the tail
def e_side(x, side):
    base_e = lerp(-0.55, 0.9, max(0.0, min(1.0, (-x + 1.6) / 6.0)))   # more intact toward the rear
    base_e += 0.35 if side > 0 else -0.25
    return base_e + noise.noise(Vector((x * 1.6, side * 3.1, 0.5))) * 0.45 + rng.uniform(-0.15, 0.15)


def cabin_skin():
    sts = hp.stations(hp.FUSE, 2.85, -4.55, 0.18)
    cols = 22
    rings = []
    for s in sts:
        x, w, zb, zt, e = s
        el, er = e_side(x, 1), e_side(x, -1)
        zc = (zb + zt) / 2
        pts = []
        for i in range(cols + 1):
            u = lerp(-1.0, 1.0, i / cols)
            # u < 0: starboard (-Y) side, u > 0: port; t sweeps up from the keel to the torn edge
            ext = (math.pi / 2 + (er if u < 0 else el))
            yy, zz = hp.se_point(w, zb, zt, e, -math.pi / 2 + abs(u) * ext)
            yy = -abs(yy) if u < 0 else abs(yy)
            pts.append(Vector((x, yy, zz)))
        rings.append(pts)
    vr = hp.loft(skin, burnt_key(fresh_x=-4.2, bias=-0.2), rings, closed=False)
    jag_ring(vr[-1], 0.22, 2.0)
    jag_ring(vr[0], 0.15, 3.0)
main_skin += collect(skin, cabin_skin)


def frames_and_floor():
    # Burnt-out cabin: floor, the frames that are left, sagging roof longerons
    base.box('char', (5.4, 1.62, 0.1), T((-0.1, 0, 0.32)))
    base.box('ash', (5.0, 1.45, 0.16), T((-0.2, 0, 0.4)))
    for x in (2.45, 1.75, 1.05, 0.35, -0.35, -1.05, -1.75, -2.45):
        s = hp.interp(hp.FUSE, x)
        _, w, zb, zt, e = s
        zc = (zb + zt) / 2
        for side in (1, -1):
            t0 = e_side(x, side)
            full = rng.random() < 0.25
            t1 = math.pi / 2 if full else min(math.pi / 2, t0 + rng.uniform(0.25, 1.1))
            if t1 - t0 < 0.1:
                continue
            pts = []
            for i in range(9):
                t = lerp(t0, t1, i / 8)
                yy, zz = hp.se_point(w * 0.97, zb, zt, e, t)
                sag = (i / 8) ** 2 * rng.uniform(0.0, 0.35)
                pts.append((x + rng.uniform(-0.03, 0.03), side * abs(yy), zz - sag))
            base.tube('rust' if rng.random() < 0.5 else 'char', pts, 0.04, bezier=False)
    for side in (1, -1):
        pts = []
        for i in range(10):
            x = lerp(2.4, -2.6, i / 9)
            pts.append((x, side * 0.55, 2.05 - math.sin(i / 9 * math.pi) * 0.75 + rng.uniform(-0.05, 0.05)))
        cut = rng.randint(3, 6)
        base.tube('rust', pts[:cut], 0.05, bezier=False)
        base.tube('rust', [(p[0], p[1], p[2] - 0.2) for p in pts[cut + 1:]], 0.05, bezier=False)
    # Burnt seats / equipment in the troop cabin
    for x, y in ((1.5, 0.45), (0.7, -0.45), (-0.2, 0.4)):
        base.box('char', (0.5, 0.45, 0.4), T((x, y, 0.65), (rng.uniform(-0.2, 0.2), rng.uniform(-0.2, 0.2), rng.uniform(-0.4, 0.4))))
    # Cockpit: sooted seats, consoles, the glazing frames left without glass
    hp.cockpit_interior(base, 'char')
    hp.canopy_frames(base, 'char', r=0.03)
    for x, y, z, sz in ((5.3, 0.4, 1.4, 0.35), (3.6, -0.5, 1.75, 0.4), (3.0, 0.45, 1.85, 0.3)):
        base.box('glass', (sz, 0.03, sz * 0.7), T((x, y, z), (rng.uniform(-0.5, 0.5), 0, rng.uniform(-0.3, 0.3))))
main_base += collect(base, frames_and_floor)


def drivetrain():
    # Engines dropped onto the cabin floor once their bay burnt away
    for side, tilt in ((1, 0.08), (-1, -0.14)):
        y = side * 0.48
        M = T((-0.3, y, 1.25), (tilt, rng.uniform(0.04, 0.1), side * 0.05))
        base.cyl('rust', 0.34, 2.6, M @ T((0, 0, 0), X_AX), segs=20)
        base.cyl('melt', 0.3, 0.5, M @ T((1.45, 0, 0), X_AX), segs=20, r2=0.22)
        base.cyl('char', 0.36, 0.08, M @ T((0.4, 0, 0), X_AX), segs=20)
        base.cyl('char', 0.36, 0.08, M @ T((-0.6, 0, 0), X_AX), segs=20)
        base.cyl('rust', 0.25, 0.6, M @ T((-1.55, 0, 0), X_AX), segs=16, r2=0.3)
    # One exhaust nozzle still hanging on the port side, one dust protector still on its engine
    base.tube('rust', [(-1.75, 0.62, 1.4), (-2.05, 0.9, 1.28), (-2.3, 1.05, 1.0)], 0.22)
    base.cyl('scorch', 0.36, 0.5, T((1.2, 0.5, 1.3), (0.1, math.pi / 2 + 0.1, 0)), segs=24)
    base.cyl('char', 0.34, 0.22, T((1.55, 0.5, 1.27), (0.1, math.pi / 2 + 0.1, 0)), segs=24, r2=0.16)
    # Main gearbox and the leaning mast
    base.box('rust', (1.0, 0.95, 0.75), T((0.05, 0, 1.55), (0.05, 0.06, 0.1)))
    base.cyl('melt', 0.5, 0.35, T((0.05, 0, 1.15)), segs=20)
    base.cyl('rust', 0.21, 1.0, T((0, 0, 0), MAST_ROT) @ T((0, 0, 2.15)), segs=20)
    base.cyl('rust', 0.42, 0.1, T((0, 0, 0), MAST_ROT) @ T((0, 0, 1.95)), segs=24)
    # Rear dorsal fairing: only the oil cooler frame and the IR jammer base remain
    base.box('char', (0.7, 0.75, 0.25), T((-1.5, 0.05, 2.0), (0.3, 0.2, 0)))
    base.cyl('char', 0.16, 0.3, T((-2.85, 0.2, 2.0), (0.6, 0, 0)), segs=16)


MAST_ROT = (math.radians(-17), math.radians(7), 0)
HUB_LOCAL = Matrix(T((0, 0, 0), MAST_ROT)) @ Vector((0, 0, 2.75))
main_base += collect(base, drivetrain)


def stores_attached():
    # Port wing still on, bent down at mid-span; starboard wing snapped off at the root
    bend = lambda y: max(0.0, y - 1.9) ** 1.4 * 0.5
    hp.wing(base, 1, 'scorch', bend=bend)
    z, xle = hp.wing_z(1.65)
    base.box('char', (0.85, 0.09, 0.3), T((xle - 0.75, 1.65, z - 0.2)))
    hp.rocket_pod(base, (xle - 0.6, 1.65, z - 0.62), 'char', 'rust')
    hp.wing(base, -1, 'scorch', y_to=1.45)
    hp.chin_gun(base, 'rust', droop=math.radians(24))
    hp.nose_details(base, 'scorch', 'rust')
    # Collapsed gear: nose leg folded, port main wheel burnt to the rim
    base.cyl('char', 0.24, 0.4, T((4.55, 0, 0.2), Y_AX), segs=18)
    base.cyl('melt', 0.2, 0.18, T((-1.6, 0.98, 0.32), Y_AX), segs=18)
    base.beam('rust', (-1.4, 0.8, 0.9), (-1.6, 0.98, 0.32), 0.12, 0.12)
main_base += collect(base, stores_attached)

dent(main_skin, 0.07, 1.1)
dent(main_base, 0.03, 1.4)

# Roll onto the starboard side, nose slightly down, then settle on the ground and crush the belly
M_MAIN = Matrix.Rotation(math.radians(3.5), 4, 'Y') @ Matrix.Rotation(math.radians(9), 4, 'X')
for g, vs in ((base, main_base), (skin, main_skin)):
    bmesh.ops.transform(g.bm, matrix=M_MAIN, verts=vs)
minz = min(v.co.z for v in main_base + main_skin)
for v in main_base + main_skin:
    v.co.z -= minz
    if v.co.z < 0.25:
        v.co.z = v.co.z * 0.3 + 0.01
HUB = M_MAIN @ HUB_LOCAL - Vector((0, 0, minz))

# ---------------------------------------------------------------------------
# 2. Rotor head and broken blades, built in final (ground) coordinates
# ---------------------------------------------------------------------------
def rotor():
    hub_m = Matrix.Translation(HUB) @ (M_MAIN @ Matrix(T((0, 0, 0), MAST_ROT)))
    vs = collect(base, lambda: hp.main_rotor_hub(base, 'rust'))
    bmesh.ops.transform(base.bm, matrix=hub_m, verts=vs)
    blades = ((18, 5.0, 0.0), (90, 2.1, 0.5), (162, 3.8, -0.6), (234, 1.3, 0.2), (306, 4.4, 0.9))
    for ang, length, twist in blades:
        a = math.radians(ang)
        d = Vector((math.cos(a), math.sin(a), 0))
        side = Vector((-d.y, d.x, 0))
        curl = rng.uniform(-0.04, 0.04)
        hz = HUB.z
        k = rng.uniform(0.42, 0.55)

        def z_of(r):
            return max(0.07, hz - k * max(0.0, r - 0.6) ** 1.5)
        n = max(4, int((length - 1.05) / 0.3))
        path = []
        for i in range(n):
            r = lerp(1.05, length, i / (n - 1))
            p = Vector((HUB.x, HUB.y, 0)) + d * r + side * curl * r * r
            path.append(Vector((p.x, p.y, z_of(r))))
        cdir = (math.sin(a), -math.cos(a), 0)
        rings = hp.airfoil_rings(path, lambda f: 0.58 if f > 0.12 else 0.4, lambda f: 0.075, cdir, (0, 0, 1),
                                 lambda f, tw=twist: math.radians(6) + tw * f)
        last = rings[-1]
        c = sum(last, Vector()) / len(last)
        jag = Vector((rng.uniform(-0.25, 0.25), rng.uniform(-0.25, 0.25), 0))
        rings[-1] = [c + (p - c) * rng.uniform(0.3, 0.75) + jag for p in last]
        hp.loft(base, 'blade', rings, cap0=True, cap1=True, smooth=False)
rotor()


# ---------------------------------------------------------------------------
# 3. Debris thrown around the crash site
# ---------------------------------------------------------------------------
def place(g, fn, loc, rot, sink=0.0):
    vs = collect(g, fn)
    bmesh.ops.transform(g.bm, matrix=Matrix(T(loc, rot)), verts=vs)
    mz = min(v.co.z for v in vs)
    for v in vs:
        v.co.z -= mz + sink
    return vs


# Skin panels and frame scraps
for i in range(8):
    a = rng.uniform(0, math.tau)
    r = rng.uniform(1.8, 4.2)
    loc = (math.cos(a) * r, math.sin(a) * r * 0.8, 0)
    sz = (rng.uniform(0.3, 1.1), rng.uniform(0.25, 0.8), rng.uniform(0.02, 0.05))
    key = rng.choice(('char', 'char', 'scorch', 'melt', 'rust'))
    vs = place(base, lambda sz=sz, key=key: base.box(key, sz, T((0, 0, 0))), loc,
               (rng.uniform(-0.25, 0.25), rng.uniform(-0.25, 0.25), rng.uniform(0, math.tau)))
    dent(vs, 0.04, 3.0)
for i in range(3):
    a = rng.uniform(0, math.tau)
    r = rng.uniform(1.2, 3.5)
    pts = [(0, 0, 0)]
    for k in range(3):
        pts.append((pts[-1][0] + rng.uniform(0.3, 0.6), pts[-1][1] + rng.uniform(-0.3, 0.3), rng.uniform(0.0, 0.25)))
    place(base, lambda pts=pts: base.tube('rust', pts, 0.035, bezier=False), (math.cos(a) * r, math.sin(a) * r, 0),
          (0, 0, rng.uniform(0, math.tau)))
# Puddles of melted alloy and ash heaps under the burnt cabin
for x, y, s in ((0.5, -0.9, 1.3), (-1.4, -1.1, 0.9), (1.8, 1.0, 0.7), (-0.6, 1.2, 0.8)):
    vs = collect(base, lambda x=x, y=y, s=s: hp.sphere(base, 'melt', 1.0, Matrix.Translation((x, y, 0)) @ Matrix.Diagonal((s, s * 0.7, 0.025, 1)), 14, 6))
    dent(vs, 0.1, 1.5)
    for v in vs:
        v.co.z = max(0.0, v.co.z) + 0.005
for x, y, s in ((0.0, 0.0, 1.4), (-1.6, 0.2, 1.0), (1.4, -0.2, 0.9)):
    vs = collect(base, lambda x=x, y=y, s=s: hp.sphere(base, 'ash', 1.0, Matrix.Translation((x, y, 0.3)) @ Matrix.Diagonal((s, s * 0.6, 0.22, 1)), 14, 8))
    dent(vs, 0.08, 2.0)

# ---------------------------------------------------------------------------
# 4. Tail boom snapped off at the dorsal fairing, lying on its side with the fin flat on the ground
# ---------------------------------------------------------------------------
def tail_boom():
    rings = hp.loft(tailg, burnt_key(fresh_x=-9.0), [hp.ring(s, 28) for s in hp.stations(hp.FUSE, -4.75, -10.6, 0.25)],
                    cap1=True)
    jag_ring(rings[0], 0.3, 5.0)
    hp.tail_parts(tailg, 'scorch', 'rust', stabs=(1,))
    # Starboard stabiliser torn off: only the stub is left
    tailg.box('rust', (0.4, 0.35, 0.06), T((-9.2, -0.35, 1.82)))
    vs = collect(tailg, lambda: hp.tail_rotor(tailg, 'blade', 'tip', 'rust', keep=(0, 1), lengths={1: 0.9}))
    bmesh.ops.transform(tailg.bm, matrix=Matrix.Translation(hp.TAIL_HUB) @ Matrix.Rotation(0.4, 4, 'Y'), verts=vs)
    # Drive shaft sticking out of the break
    tailg.rod('rust', (-4.4, 0, 1.75), (-5.2, 0, 1.75), 0.05, 10)
tail_vs = collect(tailg, tail_boom)
dent(tail_vs, 0.05, 1.2)
BREAK = Vector((-4.75, 0, 0))
TAIL_M = Matrix.Translation(BREAK + Vector((0.7, -0.5, 0))) @ Matrix.Rotation(math.radians(-55), 4, 'Z') @ Matrix.Translation(-BREAK) @ Matrix.Rotation(math.radians(5), 4, 'Y') @ Matrix.Rotation(math.radians(82), 4, 'X')
bmesh.ops.transform(tailg.bm, matrix=TAIL_M, verts=tail_vs)
mz = min(v.co.z for v in tail_vs)
for v in tail_vs:
    v.co.z -= mz

ob_base = base.build(ROOT, bevel=0.008)
ob_skin = skin.build(ROOT, bevel=0)
sol = ob_skin.modifiers.new('Solidify', 'SOLIDIFY')
sol.thickness = 0.04
sol.offset = -1.0
sol.material_offset = 1
sol.material_offset_rim = 1
ob_tail = tailg.build(ROOT, bevel=0.008)
objs = [ob_base, ob_skin, ob_tail]

# Air models fly nose-first along glTF +Z (rotation.y = atan2(dx, dz) in the game): yaw the root
# -90 deg so the +X nose exports as +Z. Done after parenting (children keep their local axes);
# the stage cameras are yawed with it.
ROOT.rotation_euler.z = -math.pi / 2
def _yaw(p):
    return (p[1], -p[0], p[2])

cams = tk.setup_stage(scene, {k: (_yaw(l), _yaw(t), f) for k, (l, t, f) in {
    'front34': ((14, -12, 7.5), (0, 0, 0.8), 34),
    'side': ((0, -30, 4.0), (-2, 0, 1.0), 40),
    'rear34': ((-15, 13, 9), (-1.5, 0, 0.8), 36),
    'iso': ((20, 20, 21), (-1, 0, 0.5), 40),
}.items()}, ground_col=((0.13, 0.12, 0.105), (0.19, 0.175, 0.15)))
# Own render loop: the wreck shares the folder with the intact build, so its renders get a prefix
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT, 'heli_mi24_wreck.blend'))
print('STATS', {o.name: len(o.data.polygons) for o in objs})
for key in os.environ.get('TANK_RENDER', ','.join(cams)).split(','):
    if key:
        scene.camera = cams[key]
        scene.render.filepath = os.path.join(OUT, f'render_wreck_{key}.png')
        bpy.ops.render.render(write_still=True)
print('DONE')
