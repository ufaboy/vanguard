"""Mi-24 inspired attack helicopter - shared geometry for the intact and wrecked builds.

Axes: +X = nose, +Y = port (left), +Z = up, 1 unit = 1 m, belly at Z = 0, main rotor shaft on
the Z axis. Real Mi-24V dimensions: fuselage ~17.5 m, main rotor 17.3 m (5 blades), tail rotor
3.9 m (3 blades, port side of the fin), stub-wing span ~6.7 m with 12 deg anhedral.
"""
import math, random
import bmesh
from mathutils import Vector, Matrix, Quaternion, noise

import tankkit as tk
from tankkit import T

X_AX = (0, math.pi / 2, 0)   # cylinder axis -> X
Y_AX = (math.pi / 2, 0, 0)   # cylinder axis -> Y

# Fuselage stations (x, half width, z bottom, z top, superellipse exponent), nose -> tail
FUSE = [
    (6.55, 0.05, 0.75, 0.85, 2.2),
    (6.35, 0.36, 0.42, 1.12, 2.4),
    (5.90, 0.56, 0.24, 1.30, 2.6),
    (5.00, 0.68, 0.12, 1.42, 2.8),
    (4.30, 0.76, 0.05, 1.58, 3.0),
    (3.20, 0.86, 0.00, 1.95, 3.2),
    (2.20, 0.90, 0.00, 2.15, 3.4),
    (-1.00, 0.90, 0.00, 2.20, 3.4),
    (-2.20, 0.84, 0.10, 2.20, 3.2),
    (-3.20, 0.62, 0.55, 2.15, 2.8),
    (-4.40, 0.40, 1.10, 2.05, 2.4),
    (-6.00, 0.30, 1.40, 2.00, 2.2),
    (-10.20, 0.22, 1.55, 1.98, 2.2),
    (-10.60, 0.15, 1.62, 1.95, 2.2),
]
# Tandem stepped canopies: weapons operator in front, pilot raised behind
GUNNER_CANOPY = [
    (6.35, 0.25, 0.95, 1.15, 2.2),
    (6.05, 0.50, 1.00, 1.75, 2.4),
    (5.50, 0.62, 1.05, 2.05, 2.5),
    (4.90, 0.64, 1.10, 2.08, 2.5),
    (4.50, 0.58, 1.15, 1.90, 2.4),
    (4.30, 0.45, 1.20, 1.70, 2.2),
]
PILOT_CANOPY = [
    (4.30, 0.42, 1.45, 1.85, 2.2),
    (4.00, 0.62, 1.50, 2.55, 2.4),
    (3.40, 0.70, 1.55, 2.82, 2.5),
    (2.80, 0.68, 1.60, 2.78, 2.5),
    (2.35, 0.55, 1.70, 2.50, 2.4),
]
HUMP = [
    (2.75, 0.40, 1.95, 2.35, 2.4),
    (1.90, 0.52, 2.05, 3.05, 2.8),
    (0.60, 0.56, 2.10, 3.20, 3.0),
    (-0.90, 0.56, 2.10, 3.18, 3.0),
    (-2.30, 0.50, 2.05, 2.95, 2.8),
    (-3.60, 0.36, 1.95, 2.45, 2.4),
    (-4.80, 0.24, 1.90, 2.12, 2.2),
]
NACELLE = [
    (2.05, 0.30, 2.15, 2.65, 2.4),
    (1.85, 0.40, 2.02, 2.86, 2.8),
    (-1.40, 0.42, 2.00, 2.88, 2.8),
    (-2.20, 0.34, 2.05, 2.75, 2.6),
    (-2.60, 0.20, 2.15, 2.60, 2.2),
]
NACELLE_Y = 0.50
HUB_Z = 3.95
MAIN_R = 8.65
TAIL_HUB = Vector((-10.70, 0.50, 3.90))
TAIL_R = 1.95
FIN = [(-9.30, 1.95), (-10.55, 4.65), (-11.25, 4.65), (-10.85, 1.75), (-10.50, 1.60)]
# Stub wing (x leading edge, |y|, z, chord, thickness)
WING_ROOT = (-0.05, 0.85, 1.20, 1.75, 0.20)
WING_TIP = (-0.45, 3.25, 0.72, 1.30, 0.12)
AIRFOIL = [(0.0, 0.0), (0.08, 0.42), (0.3, 0.5), (0.65, 0.3), (1.0, 0.0), (0.65, -0.18), (0.3, -0.3), (0.08, -0.28)]


# ---------------------------------------------------------------------------
# Low-level builders
# ---------------------------------------------------------------------------
def se_point(w, zb, zt, e, t):
    c, s = math.cos(t), math.sin(t)
    y = w * math.copysign(abs(c) ** (2 / e), c)
    zc, b = (zb + zt) / 2, (zt - zb) / 2
    return y, zc + b * math.copysign(abs(s) ** (2 / e), s)


def interp(table, x):
    """Station of a descending-x table at x (clamped)."""
    if x >= table[0][0]:
        return table[0]
    for a, b in zip(table, table[1:]):
        if b[0] <= x <= a[0]:
            f = (a[0] - x) / (a[0] - b[0]) if a[0] != b[0] else 0.0
            return (x, *(a[k] + (b[k] - a[k]) * f for k in range(1, 5)))
    return table[-1]


def stations(table, x0, x1, step=0.3):
    n = max(2, int(math.ceil(abs(x0 - x1) / step)) + 1)
    return [interp(table, x0 + (x1 - x0) * i / (n - 1)) for i in range(n)]


def ring(stn, n=32, yoff=0.0, scale=1.0):
    x, w, zb, zt, e = stn
    zc = (zb + zt) / 2
    out = []
    for i in range(n):
        y, z = se_point(w, zb, zt, e, -math.pi / 2 + 2 * math.pi * i / n)
        out.append(Vector((x, yoff + y * scale, zc + (z - zc) * scale)))
    return out


def tag_faces(g, faces, key):
    if callable(key):
        groups = {}
        for f in faces:
            groups.setdefault(key(f), []).append(f)
        for k, fs in groups.items():
            g._tag(fs, k)
    else:
        g._tag(faces, key)


def loft(g, key, rings, closed=True, cap0=False, cap1=False, smooth=True):
    """Skins a list of equal-length point rings; faces point away from each ring's centre."""
    bm = g.bm
    vr = [[bm.verts.new(p) for p in r] for r in rings]
    cen = [sum(r, Vector()) / len(r) for r in rings]
    m = len(rings[0])
    faces = []
    for k, (a, b) in enumerate(zip(vr, vr[1:])):
        mid = (cen[k] + cen[k + 1]) / 2
        for i in range(m if closed else m - 1):
            j = (i + 1) % m
            try:
                f = bm.faces.new((a[i], a[j], b[j], b[i]))
            except ValueError:
                continue
            f.normal_update()
            if f.normal.dot(f.calc_center_median() - mid) < 0:
                f.normal_flip()
            faces.append(f)
    for cap, ring_v, c_this, c_next in ((cap0, vr[0], cen[0], cen[1]), (cap1, vr[-1], cen[-1], cen[-2])):
        if cap:
            f = bm.faces.new(ring_v)
            f.normal_update()
            if f.normal.dot(c_this - c_next) < 0:
                f.normal_flip()
            faces.append(f)
    for f in faces:
        f.smooth = smooth
    tag_faces(g, faces, key)
    return vr


def sphere(g, key, r, M, segs=20, rings=12):
    ret = bmesh.ops.create_uvsphere(g.bm, u_segments=segs, v_segments=rings, radius=r, matrix=M)
    faces = g._faces_of(ret['verts'])
    for f in faces:
        f.smooth = True
    g._tag(faces, key)


def airfoil_rings(path, chord, thick, cdir, up, twist=None, lift=0.25):
    """Rings of an airfoil swept along path. chord/thick/twist: callables of the 0..1 path
    fraction; cdir: leading-edge direction (callable of the point index or a vector)."""
    rings = []
    n = len(path)
    for i, p in enumerate(path):
        t = (path[min(i + 1, n - 1)] - path[max(i - 1, 0)]).normalized()
        c = Vector(cdir(i) if callable(cdir) else cdir)
        c = (c - t * c.dot(t)).normalized()
        nv = t.cross(c)
        if nv.dot(Vector(up)) < 0:
            nv = -nv
        f = i / (n - 1)
        if twist:
            q = Quaternion(t, twist(f))
            c, nv = q @ c, q @ nv
        ch, th = chord(f), thick(f)
        rings.append([p + c * ((lift - u) * ch) + nv * (v * th) for u, v in AIRFOIL])
    return rings


def lerp(a, b, f):
    return a + (b - a) * f


# ---------------------------------------------------------------------------
# Airframe parts (intact coordinates)
# ---------------------------------------------------------------------------
def belly_key(top='paint'):
    return lambda f: 'belly' if f.normal.z < -0.55 else top


def fuselage(g, key, x0=6.45, x1=-10.6, step=0.3, n=32, cap0=True, cap1=True):
    return loft(g, key, [ring(s, n) for s in stations(FUSE, x0, x1, step)], cap0=cap0, cap1=cap1)


def canopy_glass(g, key='glass'):
    for table in (GUNNER_CANOPY, PILOT_CANOPY):
        loft(g, key, [ring(s, 28) for s in stations(table, table[0][0], table[-1][0], 0.15)], cap0=True, cap1=True)


def canopy_frames(g, key='frame', r=0.028):
    """Glazing bars: arcs at chosen stations plus longitudinal rails."""
    def arc(stn, t0=0.12, t1=math.pi - 0.12, n=14):
        x, w, zb, zt, e = stn
        zc = (zb + zt) / 2
        pts = []
        for i in range(n + 1):
            y, z = se_point(w, zb, zt, e, lerp(t0, t1, i / n))
            pts.append((x, y * 1.02, zc + (z - zc) * 1.02))
        return pts

    for table, xs in ((GUNNER_CANOPY, (6.02, 5.50, 4.95, 4.52)), (PILOT_CANOPY, (4.02, 3.40, 2.85, 2.42))):
        for x in xs:
            g.tube(key, arc(interp(table, x)), r, bezier=False)
        for t in (0.35, math.pi / 2, math.pi - 0.35):
            pts = []
            for s in stations(table, table[0][0] - 0.05, table[-1][0] + 0.05, 0.15):
                x, w, zb, zt, e = s
                zc = (zb + zt) / 2
                y, z = se_point(w, zb, zt, e, t)
                pts.append((x, y * 1.02, zc + (z - zc) * 1.02))
            g.tube(key, pts, r, bezier=False)
        # Sill rails where the glazing meets the fuselage
        for side in (1, -1):
            pts = []
            for s in stations(table, table[0][0], table[-1][0], 0.15):
                x, w, zb, zt, e = s
                y, z = se_point(w, zb, zt, e, 0.12 if side > 0 else math.pi - 0.12)
                pts.append((x, y * 1.02, z))
            g.tube(key, pts, r * 1.3, bezier=False)
    # Flat armoured windscreens
    g.box('glass', (0.06, 0.7, 0.42), T((4.02, 0, 2.2), (0, math.radians(-38), 0)))
    g.box(key, (0.08, 0.76, 0.05), T((3.94, 0, 1.97), (0, math.radians(-38), 0)))
    g.box('glass', (0.05, 0.46, 0.3), T((6.1, 0, 1.42), (0, math.radians(-55), 0)))


def cockpit_interior(g, key='dark'):
    """Seats and consoles under the canopies (seen through the glass / empty frames)."""
    for x, z in ((5.15, 1.3), (3.2, 1.8)):
        g.box(key, (0.5, 0.5, 0.12), T((x, 0, z)))
        g.box(key, (0.12, 0.5, 0.7), T((x - 0.28, 0, z + 0.35), (0, math.radians(-10), 0)))
        g.box(key, (0.25, 0.9, 0.35), T((x + 0.75, 0, z + 0.2), (0, math.radians(25), 0)))


def engine_deck(g, key='paint', dark='dark', exhaust='exhaust', nacelles=True, intakes=True, evu=(1, -1), jammer=True):
    loft(g, key, [ring(s, 28) for s in stations(HUMP, HUMP[0][0], HUMP[-1][0], 0.3)], cap0=True, cap1=True)
    for side in (1, -1):
        y = side * NACELLE_Y
        if nacelles:
            loft(g, key, [ring(s, 24, yoff=y) for s in stations(NACELLE, NACELLE[0][0], NACELLE[-1][0], 0.3)],
                 cap0=True, cap1=True)
            # Cowling hinge lines / louvres
            for x in (1.2, 0.2, -0.8):
                g.box(dark, (0.05, 0.62, 0.04), T((x, y + side * 0.06, 2.86)))
        if intakes:
            # PZU dust protector: drum + domed mesh front ahead of each intake
            g.cyl(key, 0.36, 0.5, T((2.3, y, 2.45), X_AX), segs=24)
            g.cyl(dark, 0.34, 0.22, T((2.66, y, 2.45), X_AX), segs=24, r2=0.16)
            g.cyl(dark, 0.3, 0.08, T((2.02, y, 2.45), X_AX), segs=24)
        if side in evu:
            # Short exhaust nozzle bending out of the nacelle side, sideways, back and down
            pts = [(-1.7, side * 0.6, 2.52), (-2.02, side * 0.88, 2.45), (-2.3, side * 1.06, 2.28)]
            g.tube(exhaust, pts, 0.23)
            p0, p1 = Vector(pts[-2]), Vector(pts[-1])
            d = (p1 - p0).normalized()
            M, _ = tk.along(p1 - d * 0.04, p1 + d * 0.04)
            g.cyl(dark, 0.2, 0.1, M, segs=20)
    # Static mast, swashplate base and oil cooler fairing
    g.cyl(dark, 0.21, 0.75, T((0, 0, 3.45)), segs=20)
    g.cyl(dark, 0.42, 0.1, T((0, 0, 3.42)), segs=24)
    g.box(key, (0.7, 0.75, 0.3), T((-1.35, 0, 3.12)))
    g.box(dark, (0.6, 0.7, 0.05), T((-1.35, 0, 3.28)))
    if jammer:
        # L-166 'Lipa' style IR jammer on a short pylon, seated on the dorsal fairing
        zt = interp(HUMP, -2.75)[3]
        g.cyl(key, 0.2, 0.34, T((-2.75, 0, zt + 0.07)), segs=16, r2=0.14)
        g.cyl('glass', 0.23, 0.3, T((-2.75, 0, zt + 0.38)), segs=20)
        for z in (0.24, 0.53):
            g.cyl(dark, 0.245, 0.04, T((-2.75, 0, zt + z)), segs=20)
        g.cyl(dark, 0.2, 0.08, T((-2.75, 0, zt + 0.57)), segs=20, r2=0.1)


def tail_parts(g, key='paint', dark='dark', stabs=(1, -1)):
    g.prism_xz(key, FIN, -0.11, 0.11)
    g.box(key, (0.5, 0.26, 0.4), T((-10.45, 0, 4.45), (0, math.radians(-15), 0)))
    # Tail rotor gearbox fairing on the port face of the fin
    g.cyl(key, 0.23, 0.42, T(TAIL_HUB - Vector((0, 0.3, 0)), Y_AX), segs=20)
    # Intermediate gearbox at the fin root
    g.box(key, (0.7, 0.36, 0.35), T((-9.6, 0, 2.08)))
    # Horizontal stabilisers
    for side in stabs:
        path = [Vector((-9.05 - 0.25 * f, side * lerp(0.2, 1.65, f), 1.82)) for f in (i / 6 for i in range(7))]
        loft(g, key, airfoil_rings(path, lambda f: lerp(0.95, 0.62, f), lambda f: 0.09, (1, 0, 0), (0, 0, 1)),
             closed=True, cap0=True, cap1=True, smooth=False)
    # Tail bumper skid
    g.beam(dark, (-9.55, 0, 1.62), (-9.85, 0, 1.0), 0.09, 0.06)
    g.box(dark, (0.45, 0.14, 0.05), T((-9.9, 0, 0.98)))
    # Whip antennas on the boom
    for x in (-5.2, -7.4):
        g.rod(dark, (x, 0, 1.98), (x - 0.35, 0, 2.75), 0.012, 6)


def wing(g, side, key='paint', bend=None, y_from=None, y_to=None):
    """Stub wing panel between |y| = y_from..y_to; bend(y) adds extra vertical drop (wreck)."""
    xr, yr, zr, cr, tr = WING_ROOT
    xt, yt, zt, ct, tt = WING_TIP
    y0 = yr if y_from is None else y_from
    y1 = yt if y_to is None else y_to
    path, fs = [], []
    for i in range(9):
        y = lerp(y0, y1, i / 8)
        f = (y - yr) / (yt - yr)
        fs.append(f)
        drop = bend(y) if bend else 0.0
        path.append(Vector((lerp(xr, xt, f), side * y, lerp(zr, zt, f) - drop)))
    loft(g, key, airfoil_rings(path, lambda u: lerp(cr, ct, lerp(fs[0], fs[-1], u)),
                               lambda u: lerp(tr, tt, lerp(fs[0], fs[-1], u)), (1, 0, 0), (0, 0, 1), lift=0.0),
         cap0=True, cap1=True, smooth=False)


def wing_z(y):
    f = (y - WING_ROOT[1]) / (WING_TIP[1] - WING_ROOT[1])
    return lerp(WING_ROOT[2], WING_TIP[2], f), lerp(WING_ROOT[0], WING_TIP[0], f)


def rocket_pod(g, center, key='pod', dark='dark'):
    """UB-32 style 57 mm rocket pod along X."""
    c = Vector(center)
    g.cyl(key, 0.25, 1.55, T(c, X_AX), segs=24)
    g.cyl(key, 0.25, 0.3, T(c + Vector((0.92, 0, 0)), X_AX), segs=24, r2=0.21)
    g.cyl(key, 0.25, 0.25, T(c - Vector((0.9, 0, 0)), X_AX), segs=24, r2=0.18)
    g.cyl(dark, 0.19, 0.04, T(c + Vector((1.08, 0, 0)), X_AX), segs=24)
    for i in range(8):
        a = i / 8 * math.tau
        g.cyl(dark, 0.03, 0.05, T(c + Vector((1.1, math.cos(a) * 0.13, math.sin(a) * 0.13)), X_AX), segs=8)


def atgm_tube(g, center, key='pod', dark='dark'):
    """9M114 'Shturm' style launch tube along X."""
    c = Vector(center)
    g.cyl(key, 0.11, 1.8, T(c, X_AX), segs=16)
    g.cyl(dark, 0.12, 0.06, T(c + Vector((0.88, 0, 0)), X_AX), segs=16)
    g.cyl(dark, 0.12, 0.06, T(c - Vector((0.88, 0, 0)), X_AX), segs=16)


def pylon(g, side, y, key='paint'):
    z, xle = wing_z(y)
    g.box(key, (0.85, 0.09, 0.3), T((xle - 0.75, side * y, z - 0.2)))
    return Vector((xle - 0.6, side * y, z - 0.6))


def wing_stores(g, side, key='paint', pods=(1.65, 2.5), atgm=(0.95, 0.45)):
    for y in pods:
        rocket_pod(g, pylon(g, side, y, key))
    # Wingtip endplate pylon with the ATGM launch rails on its outer face
    g.box(key, (1.25, 0.08, 0.95), T((-1.1, side * 3.3, 0.62)))
    for z in atgm:
        g.box(key, (1.0, 0.1, 0.06), T((-0.95, side * 3.37, z + 0.14)))
        atgm_tube(g, (-0.9, side * 3.47, z))
    g.box('navred' if side > 0 else 'navgreen', (0.12, 0.06, 0.06), T((-0.46, side * 3.33, 0.88)))


def chin_gun(g, key='dark', droop=math.radians(4)):
    """USPU-24 chin turret with a four-barrel 12.7 mm rotary gun."""
    g.cyl(key, 0.36, 0.12, T((6.05, 0, 0.56)), segs=24)
    sphere(g, key, 0.33, T((6.05, 0, 0.35)))
    M = T((6.05, 0, 0.32), (0, droop, 0))
    g.cyl(key, 0.1, 0.5, M @ T((0.45, 0, 0), X_AX), segs=16)
    for k in range(4):
        a = k / 4 * math.tau + math.pi / 4
        g.cyl(key, 0.022, 1.1, M @ T((1.2, math.cos(a) * 0.045, math.sin(a) * 0.045), X_AX), segs=8)
    g.cyl(key, 0.08, 0.06, M @ T((1.6, 0, 0), X_AX), segs=16)
    g.cyl(key, 0.075, 0.08, M @ T((0.9, 0, 0), X_AX), segs=16)


def nose_details(g, key='paint', dark='dark'):
    # ATGM guidance antenna pod (port) and sighting system fairing (starboard)
    g.cyl(key, 0.15, 0.55, T((5.45, 0.5, 0.55), X_AX), segs=16)
    sphere(g, dark, 0.15, T((5.74, 0.5, 0.55)), segs=14, rings=8)
    g.box(key, (0.5, 0.3, 0.28), T((5.5, -0.48, 0.62)))
    g.box('glass', (0.05, 0.22, 0.2), T((5.76, -0.48, 0.62)))
    # Air data booms
    g.rod(dark, (6.3, -0.25, 0.98), (7.9, -0.25, 1.02), 0.025, 8)
    g.rod(dark, (6.25, 0.25, 0.95), (7.2, 0.25, 0.98), 0.018, 8)
    g.cyl(dark, 0.04, 0.12, T((7.9, -0.25, 1.02), X_AX), segs=8, r2=0.012)


def cabin_details(g, key='paint', dark='dark'):
    for side in (1, -1):
        y = side * 0.895
        # Troop compartment doors (upper / lower halves) and windows
        g.box(key, (1.25, 0.03, 0.95), T((0.95, y, 1.45)))
        g.box(key, (1.25, 0.03, 0.7), T((0.95, y, 0.6)))
        g.box(dark, (1.3, 0.035, 0.04), T((0.95, y, 0.98)))
        for x in (1.45, 0.95, 0.45):
            g.box('glass', (0.3, 0.05, 0.3), T((x, y, 1.55)))
        # Firing ports / handholds
        g.box(dark, (0.18, 0.05, 0.1), T((-0.3, side * 0.9, 1.1)))
        # Retracted main gear bulges
        g.box(key, (1.1, 0.24, 0.5), T((-1.6, side * 0.88, 0.42)))
        g.cyl('rubber', 0.38, 0.28, T((-1.65, side * 0.98, 0.42), Y_AX), segs=20)
    # Retracted nose wheels peeking under the nose
    g.cyl('rubber', 0.24, 0.42, T((4.6, 0, 0.12), Y_AX), segs=18)
    g.box('navred', (0.18, 0.18, 0.1), T((-4.8, 0, 2.1)))
    g.box('lamp', (0.3, 0.3, 0.06), T((2.6, 0, 0.0)))


# ---------------------------------------------------------------------------
# Rotors (local coordinates around their own hub)
# ---------------------------------------------------------------------------
def blade_path(a, r0, r1, n, z_of=lambda r: 0.0):
    d = Vector((math.cos(a), math.sin(a), 0))
    return [d * lerp(r0, r1, i / (n - 1)) + Vector((0, 0, z_of(lerp(r0, r1, i / (n - 1))))) for i in range(n)]


def main_rotor_hub(g, dark='dark', blades=5):
    g.cyl(dark, 0.36, 0.36, T((0, 0, 0)), segs=24)
    g.cyl(dark, 0.24, 0.18, T((0, 0, 0.26)), segs=20, r2=0.12)
    g.cyl(dark, 0.45, 0.08, T((0, 0, -0.42)), segs=24)  # rotating swashplate
    for k in range(blades):
        a = k / blades * math.tau
        d = Vector((math.cos(a), math.sin(a), 0))
        s = Vector((math.sin(a), -math.cos(a), 0))
        g.beam(dark, d * 0.25, d * 1.05, 0.26, 0.16)
        g.cyl(dark, 0.1, 0.24, Matrix.Translation(d * 0.55) @ T((0, 0, 0), (0, 0, a)) @ T((0, 0, 0), Y_AX), segs=12)
        g.rod(dark, d * 0.95 + s * 0.18 + Vector((0, 0, -0.03)), d * 0.4 + s * 0.3 + Vector((0, 0, 0.02)), 0.04, 8)
        g.rod(dark, d * 0.4 + s * 0.15 + Vector((0, 0, -0.42)), d * 0.8 + s * 0.15, 0.022, 6)


def main_rotor_blade(g, a, key='blade', tip='tip', r1=MAIN_R, z_of=None, twist_extra=0.0, broken=False, rng=None):
    z_of = z_of or (lambda r: r * math.tan(math.radians(1.5)))
    cdir = (math.sin(a), -math.cos(a), 0)   # clockwise from above (Mil rotors)
    chord = lambda f, L=r1: 0.58 if f * (L - 1.05) + 1.05 > 1.9 else lerp(0.32, 0.58, (f * (L - 1.05)) / 0.85)
    tw = lambda f: math.radians(lerp(8.0, 2.0, f * (r1 / MAIN_R))) + twist_extra * f
    tip_start = MAIN_R - 0.45
    if r1 > tip_start + 0.05 and not broken:
        n = max(6, int((tip_start - 1.05) / 0.5))
        path = blade_path(a, 1.05, tip_start, n, z_of)
        loft(g, key, airfoil_rings(path, lambda f: chord(f * (tip_start - 1.05) / (r1 - 1.05)), lambda f: 0.075,
                                   cdir, (0, 0, 1), lambda f: tw(f * (tip_start - 1.05) / (r1 - 1.05))),
             cap0=True, smooth=False)
        path = blade_path(a, tip_start, r1, 3, z_of)
        loft(g, tip, airfoil_rings(path, lambda f: lerp(0.58, 0.52, f), lambda f: lerp(0.075, 0.05, f), cdir, (0, 0, 1),
                                   lambda f: tw(1.0)), cap1=True, smooth=False)
        return
    n = max(4, int((r1 - 1.05) / 0.35))
    path = blade_path(a, 1.05, r1, n, z_of)
    rings = airfoil_rings(path, chord, lambda f: 0.075, cdir, (0, 0, 1), tw)
    if broken and rng:
        # Splintered end: shrink and shear the last section
        last = rings[-1]
        c = sum(last, Vector()) / len(last)
        jag = Vector((rng.uniform(-0.2, 0.2), rng.uniform(-0.2, 0.2), rng.uniform(-0.05, 0.05)))
        rings[-1] = [c + (p - c) * rng.uniform(0.3, 0.8) + jag for p in last]
    loft(g, key, rings, cap0=True, cap1=True, smooth=False)


def tail_rotor(g, key='blade', tip='tip', dark='dark', keep=(0, 1, 2), lengths=None):
    """Three-blade tail rotor turning about +Y, hub at the local origin."""
    g.cyl(dark, 0.15, 0.3, T((0, 0, 0), Y_AX), segs=16)
    g.cyl(dark, 0.12, 0.16, T((0, 0.22, 0), Y_AX), segs=16, r2=0.05)
    for k in range(3):
        a = k / 3 * math.tau + math.pi / 2
        d = Vector((math.cos(a), 0, math.sin(a)))
        g.beam(dark, d * 0.1, d * 0.32, 0.16, 0.1)
        if k not in keep:
            continue
        r1 = (lengths or {}).get(k, TAIL_R)
        cdir = (math.sin(a), 0, -math.cos(a))
        path = [d * lerp(0.3, min(r1, TAIL_R - 0.22), i / 4) for i in range(5)]
        loft(g, key, airfoil_rings(path, lambda f: 0.3, lambda f: 0.045, cdir, (0, 1, 0),
                                   lambda f: math.radians(lerp(10, 4, f))), cap0=True, cap1=r1 < TAIL_R, smooth=False)
        if r1 >= TAIL_R:
            path = [d * lerp(TAIL_R - 0.22, TAIL_R, i / 2) for i in range(3)]
            loft(g, tip, airfoil_rings(path, lambda f: 0.3, lambda f: 0.04, cdir, (0, 1, 0), lambda f: math.radians(4)),
                 cap1=True, smooth=False)
