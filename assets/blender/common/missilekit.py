"""Shared ATGM geometry for Blender builds: the flight models (missiles/build_missiles.py) and the
missiles parked on the player's turret pod (player/build_player.py).

Two designs, matching the game's procedural fallback (public/src/game/effects/projectile-visuals.js):
  player_atgm  slender top-attack ATGM: ivory airframe, swept mid-body wings, clipped-delta tail
               fins, dark glass seeker dome with a red lens, yellow HE band, brown rocket-motor band,
               cable raceway, wing hinge fairings, launch lugs and a flared nozzle
  enemy_atgm   heavier beam-riding ATGM: gunmetal airframe, tandem-HEAT probe nose, nose canards,
               twin side sustainer nozzles, long folding tail fins with hinge blocks, cyan bands and a
               rear laser-receiver window

Axes: nose along local +X, up +Z, origin at the airframe centre. Profiles are written in the game's
procedural units and scaled by UNIT (metres per unit), so the silhouettes match the code version.
Every function takes `M`, a matrix placing the missile (translation, roll and scale).
"""
import math
import bmesh
from mathutils import Matrix, Vector
import tankkit as tk

UNIT = 1.375  # 0.8 game units of airframe -> 1.1 m
X_AX = (0, math.pi / 2, 0)

PLAYER_KEYS = ('msl_body', 'msl_band', 'msl_motor', 'msl_fin', 'msl_glass', 'msl_lens', 'msl_nozzle')
ENEMY_KEYS = ('esl_body', 'esl_accent', 'esl_fin', 'esl_glass', 'msl_nozzle')


def missile_materials():
    """Material keys used by both designs; merge into tk.MATS before building."""
    return {
        'msl_body': tk.make_mat('MSL_Body_Ivory', (0.66, 0.63, 0.54), (0.74, 0.71, 0.62), metal=0.2,
                                rough=(0.35, 0.55), wear=0.35, dust=0.35, grime=0.35, bump=0.1, nscale=6.0,
                                worn=(0.5, 0.5, 0.48)),
        'msl_band': tk.make_mat('MSL_Band_HE_Yellow', (0.62, 0.3, 0.01), (0.7, 0.36, 0.02), metal=0.1,
                                rough=(0.4, 0.55), wear=0.3, dust=0.2, grime=0.2, bump=0.05),
        'msl_motor': tk.make_mat('MSL_Band_Motor_Brown', (0.11, 0.05, 0.02), (0.14, 0.07, 0.03), metal=0.1,
                                 rough=(0.45, 0.6), wear=0.3, dust=0.2, grime=0.2, bump=0.05),
        'msl_fin': tk.make_mat('MSL_Fin_Olive', (0.06, 0.075, 0.04), (0.08, 0.095, 0.05), metal=0.45,
                               rough=(0.4, 0.6), wear=0.6, dust=0.35, grime=0.3, bump=0.1,
                               worn=(0.4, 0.4, 0.38)),
        'msl_glass': tk.simple_mat('MSL_Seeker_Glass', (0.008, 0.012, 0.018), 0.06, 0.4),
        'msl_lens': tk.simple_mat('MSL_Seeker_Lens', (0.7, 0.04, 0.02), 0.15),
        'msl_nozzle': tk.make_mat('MSL_Nozzle_Burnt', (0.03, 0.028, 0.026), (0.06, 0.045, 0.035), metal=0.8,
                                  rough=(0.45, 0.75), wear=0.4, dust=0.1, grime=0.6, bump=0.15,
                                  worn=(0.25, 0.16, 0.1)),
        'esl_body': tk.make_mat('ESL_Body_Gunmetal', (0.035, 0.046, 0.066), (0.05, 0.062, 0.085), metal=0.55,
                                rough=(0.38, 0.58), wear=0.5, dust=0.3, grime=0.35, bump=0.1, nscale=6.0,
                                worn=(0.32, 0.34, 0.36)),
        'esl_accent': tk.make_mat('ESL_Band_Cyan', (0.03, 0.62, 0.85), (0.05, 0.75, 0.95), metal=0.15,
                                  rough=(0.3, 0.45), wear=0.25, dust=0.15, grime=0.15, bump=0.05),
        'esl_fin': tk.make_mat('ESL_Fin_Graphite', (0.012, 0.015, 0.022), (0.02, 0.024, 0.032), metal=0.6,
                               rough=(0.4, 0.6), wear=0.55, dust=0.3, grime=0.3, bump=0.1,
                               worn=(0.3, 0.31, 0.33)),
        'esl_glass': tk.simple_mat('ESL_Window_Blue', (0.01, 0.16, 0.7), 0.08, 0.3),
    }


def _ring_points(r, x, segs):
    return [(x, r * math.cos(i / segs * math.tau), r * math.sin(i / segs * math.tau)) for i in range(segs)]


def lathe(g, key, M, profile, segs=28):
    """Turned section from [(radius, x), ...] (units, tail to nose); radius 0 closes a pole."""
    bm = g.bm
    rings = []
    for r, x in profile:
        if r <= 1e-6:
            rings.append([bm.verts.new(M @ Vector((x * UNIT, 0, 0)))])
        else:
            rings.append([bm.verts.new(M @ (Vector(p) * UNIT)) for p in _ring_points(r, x, segs)])
    faces = []
    for a, b in zip(rings, rings[1:]):
        if len(a) == 1 and len(b) == 1:
            continue
        for i in range(segs):
            j = (i + 1) % segs
            if len(a) == 1:
                faces.append(bm.faces.new((a[0], b[i], b[j])))
            elif len(b) == 1:
                faces.append(bm.faces.new((a[i], a[j], b[0])))
            else:
                faces.append(bm.faces.new((a[i], a[j], b[j], b[i])))
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    for f in faces:
        f.smooth = True
    g._tag(faces, key)


def fin(g, key, M, outline, thick, roll):
    """Flat fin from an [(x, radial), ...] outline (units), `thick` units across, rolled about X."""
    R = M @ Matrix.Rotation(roll, 4, 'X')
    bm = g.bm
    h = thick * UNIT / 2
    a = [bm.verts.new(R @ Vector((x * UNIT, -h, r * UNIT))) for x, r in outline]
    b = [bm.verts.new(R @ Vector((x * UNIT, h, r * UNIT))) for x, r in outline]
    faces = [bm.faces.new(a), bm.faces.new(b[::-1])]
    n = len(a)
    for i in range(n):
        j = (i + 1) % n
        faces.append(bm.faces.new((a[i], a[j], b[j], b[i])))
    bmesh.ops.recalc_face_normals(bm, faces=faces)
    for f in faces:
        f.smooth = False
    g._tag(faces, key)


def ring(g, key, M, r, depth, x, r2=None, segs=28, caps=True):
    """Band / short tube on the axis centred on `x` (units); r = tail side, r2 = nose side."""
    g.cyl(key, r * UNIT, depth * UNIT, M @ tk.T((x * UNIT, 0, 0), X_AX), segs,
          r2=None if r2 is None else r2 * UNIT, caps=caps)


def block(g, key, M, size, pos, roll=0.0):
    """Box (units) at `pos` on the airframe, rolled about the missile axis."""
    R = M @ Matrix.Rotation(roll, 4, 'X')
    g.box(key, tuple(s * UNIT for s in size), R @ Matrix.Translation(Vector(pos) * UNIT))


def player_atgm(g, M):
    lathe(g, 'msl_body', M, [
        (0, -0.392), (0.036, -0.392), (0.05, -0.382), (0.056, -0.36),
        (0.056, 0.25), (0.054, 0.288), (0, 0.288),
    ])
    lathe(g, 'msl_glass', M, [
        (0, 0.29), (0.054, 0.29), (0.05, 0.33), (0.041, 0.365), (0.027, 0.392), (0.012, 0.405), (0, 0.408),
    ])
    ring(g, 'msl_nozzle', M, 0.0572, 0.014, 0.289)        # dome retaining ring
    ring(g, 'msl_lens', M, 0.011, 0.006, 0.405)          # seeker lens
    ring(g, 'msl_band', M, 0.0572, 0.03, 0.215)          # HE warhead band
    ring(g, 'msl_nozzle', M, 0.0568, 0.006, 0.16)        # warhead / guidance seam
    ring(g, 'msl_fin', M, 0.0572, 0.012, -0.08)          # motor joint
    ring(g, 'msl_motor', M, 0.0572, 0.02, -0.13)         # rocket-motor band
    ring(g, 'msl_nozzle', M, 0.036, 0.05, -0.41, r2=0.031, caps=False)
    ring(g, 'msl_nozzle', M, 0.03, 0.004, -0.396)        # nozzle throat
    # Cable raceway along the airframe between the wings
    block(g, 'msl_body', M, (0.46, 0.016, 0.012), (-0.03, 0, 0.061), roll=math.pi / 4)
    for k in range(4):
        roll = k * math.pi / 2
        fin(g, 'msl_fin', M, [(-0.08, 0.05), (0.12, 0.05), (0.06, 0.135), (-0.03, 0.135)], 0.008, roll)
        block(g, 'msl_fin', M, (0.11, 0.02, 0.012), (0.02, 0, 0.058), roll)        # wing hinge fairing
        fin(g, 'msl_fin', M, [(-0.39, 0.05), (-0.27, 0.05), (-0.335, 0.112), (-0.39, 0.112)], 0.007,
            roll + math.pi / 4)
    for x in (-0.16, 0.1):
        block(g, 'msl_nozzle', M, (0.03, 0.018, 0.012), (x, 0, -0.061), roll=math.pi / 4)  # launch lugs


def enemy_atgm(g, M):
    lathe(g, 'esl_body', M, [
        (0, -0.392), (0.04, -0.392), (0.058, -0.378), (0.064, -0.35),
        (0.064, 0.17), (0.06, 0.215), (0.05, 0.26), (0.038, 0.292), (0.016, 0.305),
        (0.014, 0.425), (0, 0.425),
    ])
    ring(g, 'esl_fin', M, 0.019, 0.012, 0.431)          # precursor charge cap
    ring(g, 'esl_glass', M, 0.0195, 0.004, 0.428)        # cap marking ring
    ring(g, 'esl_accent', M, 0.0655, 0.018, 0.13)
    ring(g, 'esl_accent', M, 0.0655, 0.018, -0.3)
    ring(g, 'msl_nozzle', M, 0.0648, 0.006, 0.05)        # section seam
    ring(g, 'msl_nozzle', M, 0.04, 0.05, -0.41, r2=0.034, caps=False)
    ring(g, 'msl_nozzle', M, 0.033, 0.004, -0.396)
    for side in (1, -1):
        # Sustainer nozzle angled back and out, on a small fairing
        block(g, 'esl_body', M, (0.07, 0.02, 0.04), (0.03, side * 0.064, 0))
        p0 = M @ (Vector((0.045, side * 0.07, 0)) * UNIT)
        p1 = M @ (Vector((0.045 - 0.045 * math.cos(0.45), side * (0.07 + 0.045 * math.sin(0.45)), 0)) * UNIT)
        Ms, length = tk.along(p0, p1)
        g.cyl('msl_nozzle', 0.014 * UNIT * _scale_of(M), length, Ms, 16, r2=0.02 * UNIT * _scale_of(M), caps=False)
    for k in range(4):
        roll = k * math.pi / 2
        fin(g, 'esl_fin', M, [(0.2, 0.05), (0.25, 0.05), (0.245, 0.1), (0.215, 0.1)], 0.007, roll)
        fin(g, 'esl_fin', M, [(-0.39, 0.058), (-0.21, 0.058), (-0.23, 0.135), (-0.39, 0.135)], 0.008,
            roll + math.pi / 4)
        block(g, 'esl_fin', M, (0.06, 0.022, 0.014), (-0.3, 0, 0.066), roll + math.pi / 4)  # hinge block
    block(g, 'esl_glass', M, (0.03, 0.02, 0.006), (-0.34, 0, 0.064))   # laser-receiver window
    for x in (-0.12, 0.08):
        block(g, 'msl_nozzle', M, (0.03, 0.018, 0.012), (x, 0, -0.067))  # launch lugs


def _scale_of(M):
    return M.to_scale().x
