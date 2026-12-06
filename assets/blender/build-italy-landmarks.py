"""Build the Italy 3D landmark pack (MILAN_DUOMO, VERONA_ARENA, PANTHEON).

Usage:
  blender --background --factory-startup --python assets/blender/build-italy-landmarks.py -- <absolute assets/blender/landmarks_italy>

Produces:
  - public/models/landmarks/italy_landmarks.glb
  - <OUT>/italy_landmarks.blend
  - <OUT>/italy_landmarks_preview.png
  - <OUT>/manifest.json
"""

import json
import math
from pathlib import Path
import sys

import bpy
import bmesh
from mathutils import Matrix, Vector

ROOT = Path(__file__).resolve().parents[2]
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
if len(args) != 1 or not Path(args[0]).is_absolute():
    raise ValueError('Pass one absolute output directory inside assets/blender/.')
OUT = Path(args[0]).resolve()
if not OUT.is_relative_to(ROOT / 'assets' / 'blender'):
    raise ValueError('Output must stay inside assets/blender/.')
OUT.mkdir(parents=True, exist_ok=True)


def srgb_to_linear(c):
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def hex_col(h):
    h = h.lstrip('#')
    r = int(h[0:2], 16) / 255.0
    g = int(h[2:4], 16) / 255.0
    b = int(h[4:6], 16) / 255.0
    return (srgb_to_linear(r), srgb_to_linear(g), srgb_to_linear(b), 1.0)


# Palettes (linear RGBA)
# Milan Duomo — Candoglia white/pink marble
CANDOGLIA_WHITE = hex_col('#EDE6E1')
CANDOGLIA_PINK = hex_col('#DFC8C3')
CANDOGLIA_SHADOW = hex_col('#C2A9A4')
CANDOGLIA_ROOF = hex_col('#D6C9C3')
WINDOW_STAINED = hex_col('#2B3B4E')
WINDOW_DARK = hex_col('#1E252E')
GOLD_MADONNINA = hex_col('#E8B938')

# Verona Arena — warm pinkish-cream Verona marble
VERONA_CREAM = hex_col('#E8D5C4')
VERONA_PINK = hex_col('#DFC2B0')
VERONA_AGED = hex_col('#B89A86')
VERONA_DARK = hex_col('#8F7564')
ARENA_SAND = hex_col('#D4BE98')

# Pantheon — Roman brick, travertine, granite, lead dome
ROMAN_BRICK = hex_col('#B56E53')
BRICK_DARK = hex_col('#94543D')
TRAVERTINE_CREAM = hex_col('#E6D8C2')
TRAVERTINE_WARM = hex_col('#D1BEA0')
GRANITE_PINK = hex_col('#B89E96')
MARBLE_WHITE = hex_col('#EFEAE2')
BRONZE_DARK = hex_col('#5C4B3B')
DOME_LEAD = hex_col('#7A8085')
DOME_DARK = hex_col('#5A6066')
OCULUS_DARK = hex_col('#1A2028')


# ==============================================================================
# BMesh Geometry Helpers
# ==============================================================================
def add_box(bm, color_items, cx, cy, cz, sx, sy, sz, col, yaw=0.0):
    """Add an oriented box centered at (cx, cy, cz) with optional Z-axis yaw."""
    mat = Matrix.Translation((cx, cy, cz))
    if yaw != 0.0:
        mat = mat @ Matrix.Rotation(yaw, 4, 'Z')
    mat = mat @ Matrix.Diagonal((sx, sy, sz, 1.0))
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
    verts = ret['verts']
    faces = list({f for v in verts for f in v.link_faces})
    for f in faces:
        color_items.append((f, col))
    return faces


def add_box_z0(bm, color_items, cx, cy, z0, sx, sy, sz, col, yaw=0.0):
    """Add an oriented box centered in X/Y with bottom at z0 and height sz."""
    return add_box(bm, color_items, cx, cy, z0 + sz * 0.5, sx, sy, sz, col, yaw=yaw)


def add_prism_taper(bm, color_items, cx, cy, z0, z1, sx0, sy0, sx1, sy1, col):
    """Add a tapered rectangular frustum from z0 to z1."""
    hx0, hy0 = sx0 * 0.5, sy0 * 0.5
    hx1, hy1 = sx1 * 0.5, sy1 * 0.5
    b = [
        bm.verts.new((cx - hx0, cy - hy0, z0)),
        bm.verts.new((cx + hx0, cy - hy0, z0)),
        bm.verts.new((cx + hx0, cy + hy0, z0)),
        bm.verts.new((cx - hx0, cy + hy0, z0)),
    ]
    t = [
        bm.verts.new((cx - hx1, cy - hy1, z1)),
        bm.verts.new((cx + hx1, cy - hy1, z1)),
        bm.verts.new((cx + hx1, cy + hy1, z1)),
        bm.verts.new((cx - hx1, cy + hy1, z1)),
    ]
    faces = [
        bm.faces.new((b[3], b[2], b[1], b[0])),
        bm.faces.new((t[0], t[1], t[2], t[3])),
    ]
    for i in range(4):
        j = (i + 1) % 4
        faces.append(bm.faces.new((b[i], b[j], t[j], t[i])))
    for f in faces:
        color_items.append((f, col))
    return faces


def add_cylinder_z0(bm, color_items, cx, cy, z0, r0, r1, h, segs, col):
    """Add a vertical cone/cylinder frustum from z0 to z0 + h."""
    mat = Matrix.Translation((cx, cy, z0 + h * 0.5))
    ret = bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        cap_tris=False,
        segments=segs,
        radius1=r0,
        radius2=r1,
        depth=h,
        matrix=mat,
    )
    verts = ret['verts']
    faces = list({f for v in verts for f in v.link_faces})
    for f in faces:
        color_items.append((f, col))
    return faces


def add_gable_pediment(bm, color_items, cx, cy, z0, width, depth, height, axis, col):
    """Add a triangular pediment prism. axis='Y' means ridge runs along Y (pediment faces +-Y)."""
    hw, hd = width * 0.5, depth * 0.5
    if axis == 'Y':
        f0 = bm.verts.new((cx - hw, cy - hd, z0))
        f1 = bm.verts.new((cx + hw, cy - hd, z0))
        f2 = bm.verts.new((cx, cy - hd, z0 + height))
        b0 = bm.verts.new((cx - hw, cy + hd, z0))
        b1 = bm.verts.new((cx + hw, cy + hd, z0))
        b2 = bm.verts.new((cx, cy + hd, z0 + height))
        faces = [
            bm.faces.new((f0, f1, f2)),
            bm.faces.new((b1, b0, b2)),
            bm.faces.new((f0, b0, b1, f1)),
            bm.faces.new((f1, b1, b2, f2)),
            bm.faces.new((b0, f0, f2, b2)),
        ]
    else:
        f0 = bm.verts.new((cx - hd, cy - hw, z0))
        f1 = bm.verts.new((cx - hd, cy + hw, z0))
        f2 = bm.verts.new((cx - hd, cy, z0 + height))
        b0 = bm.verts.new((cx + hd, cy - hw, z0))
        b1 = bm.verts.new((cx + hd, cy + hw, z0))
        b2 = bm.verts.new((cx + hd, cy, z0 + height))
        faces = [
            bm.faces.new((f1, f0, f2)),
            bm.faces.new((b0, b1, b2)),
            bm.faces.new((f0, f1, b1, b0)),
            bm.faces.new((f1, b1, b2, f2)),
            bm.faces.new((b0, f0, f2, b2)),
        ]
    for f in faces:
        color_items.append((f, col))
    return faces


def add_angled_strut(bm, color_items, p0, p1, w, h, col):
    """Add a rectangular beam connecting p0=(x0,y0,z0) to p1=(x1,y1,z1)."""
    v0 = Vector(p0)
    v1 = Vector(p1)
    diff = v1 - v0
    length = diff.length
    if length < 1e-4:
        return []
    mid = (v0 + v1) * 0.5
    rot = diff.normalized().to_track_quat('X', 'Z').to_matrix().to_4x4()
    mat = Matrix.Translation(mid) @ rot @ Matrix.Diagonal((length, w, h, 1.0))
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
    faces = list({f for v in ret['verts'] for f in v.link_faces})
    for f in faces:
        color_items.append((f, col))
    return faces


def add_hollow_ring_z0(bm, color_items, cx, cy, z0, r_in, r_out, h, segs, col):
    """Add a hollow cylindrical ring from z0 to z0 + h."""
    b_in, b_out, t_in, t_out = [], [], [], []
    for i in range(segs):
        a = (2.0 * math.pi) * (i / segs)
        ca, sa = math.cos(a), math.sin(a)
        b_in.append(bm.verts.new((cx + r_in * ca, cy + r_in * sa, z0)))
        b_out.append(bm.verts.new((cx + r_out * ca, cy + r_out * sa, z0)))
        t_in.append(bm.verts.new((cx + r_in * ca, cy + r_in * sa, z0 + h)))
        t_out.append(bm.verts.new((cx + r_out * ca, cy + r_out * sa, z0 + h)))
    faces = []
    for i in range(segs):
        j = (i + 1) % segs
        faces.append(bm.faces.new((b_out[i], b_out[j], t_out[j], t_out[i])))
        faces.append(bm.faces.new((b_in[j], b_in[i], t_in[i], t_in[j])))
        faces.append(bm.faces.new((t_in[i], t_out[i], t_out[j], t_in[j])))
        faces.append(bm.faces.new((b_out[i], b_in[i], b_in[j], b_out[j])))
    for f in faces:
        color_items.append((f, col))
    return faces


def add_open_dome_z0(bm, color_items, cx, cy, z0, r_base, r_oculus, h, segs, rings, col, rib_col=None):
    """Add a hemispherical dome with an open circular oculus at the top."""
    ring_verts = []
    phi_max = math.asin(max(0.0, min(0.99, math.sqrt(max(0.0, 1.0 - (r_oculus / r_base) ** 2)))))
    for r_idx in range(rings + 1):
        phi = phi_max * (r_idx / rings)
        cos_p = math.cos(phi)
        sin_p = math.sin(phi)
        row = []
        for s_idx in range(segs):
            theta = (2.0 * math.pi) * (s_idx / segs)
            x = cx + r_base * cos_p * math.cos(theta)
            y = cy + r_base * cos_p * math.sin(theta)
            z = z0 + h * (sin_p / math.sin(phi_max))
            row.append(bm.verts.new((x, y, z)))
        ring_verts.append(row)

    for r_idx in range(rings):
        for s_idx in range(segs):
            ns = (s_idx + 1) % segs
            f = bm.faces.new((
                ring_verts[r_idx][s_idx],
                ring_verts[r_idx][ns],
                ring_verts[r_idx + 1][ns],
                ring_verts[r_idx + 1][s_idx],
            ))
            c = rib_col if (rib_col and s_idx % 2 == 0) else col
            color_items.append((f, c))


def add_voussoir_arch(bm, color_items, cx, cy, z_spring, r_in, thickness, depth, yaw, col, segs=8):
    """Add a real open semicircular voussoir arch centered at (cx, cy, z_spring)."""
    ca, sa = math.cos(yaw), math.sin(yaw)
    r_out = r_in + thickness
    hd = depth * 0.5
    for i in range(segs):
        a0 = math.pi * (i / segs) + 0.01
        a1 = math.pi * ((i + 1) / segs) - 0.01
        pts_local = [
            (math.cos(a0) * r_in, -hd, math.sin(a0) * r_in),
            (math.cos(a0) * r_out, -hd, math.sin(a0) * r_out),
            (math.cos(a1) * r_out, -hd, math.sin(a1) * r_out),
            (math.cos(a1) * r_in, -hd, math.sin(a1) * r_in),
            (math.cos(a0) * r_in, hd, math.sin(a0) * r_in),
            (math.cos(a0) * r_out, hd, math.sin(a0) * r_out),
            (math.cos(a1) * r_out, hd, math.sin(a1) * r_out),
            (math.cos(a1) * r_in, hd, math.sin(a1) * r_in),
        ]
        vs = [
            bm.verts.new((cx + lx * ca - ly * sa, cy + lx * sa + ly * ca, z_spring + lz))
            for lx, ly, lz in pts_local
        ]
        faces = [
            bm.faces.new((vs[0], vs[1], vs[2], vs[3])),
            bm.faces.new((vs[7], vs[6], vs[5], vs[4])),
            bm.faces.new((vs[0], vs[4], vs[5], vs[1])),
            bm.faces.new((vs[1], vs[5], vs[6], vs[2])),
            bm.faces.new((vs[2], vs[6], vs[7], vs[3])),
            bm.faces.new((vs[3], vs[7], vs[4], vs[0])),
        ]
        for f in faces:
            color_items.append((f, col))


def build_object_from_bm(name, material, build_fn):
    bm = bmesh.new()
    color_items = []
    build_fn(bm, color_items)
    bm.faces.ensure_lookup_table()
    face_color_map = {}
    for f, col in color_items:
        if f.is_valid:
            face_color_map[f.index] = col

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.faces.ensure_lookup_table()
    indexed_colors = [face_color_map.get(i, CANDOGLIA_WHITE) for i in range(len(bm.faces))]

    mesh = bpy.data.meshes.new(name + '_Mesh')
    bm.to_mesh(mesh)
    bm.free()

    attr = mesh.color_attributes.new(name='Color', type='FLOAT_COLOR', domain='CORNER')
    for poly in mesh.polygons:
        col = indexed_colors[poly.index]
        for loop_idx in poly.loop_indices:
            attr.data[loop_idx].color = col

    mesh.materials.append(material)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


# ==============================================================================
# 1. MILAN_DUOMO (4x3 cells = 8.0 x 6.0, height ~9.5)
# ==============================================================================
def add_pinnacle(bm, ci, cx, cy, z0, shaft_h, spire_h, w=0.15, col_shaft=CANDOGLIA_WHITE, col_spire=CANDOGLIA_PINK):
    add_box_z0(bm, ci, cx, cy, z0, w, w, shaft_h, col_shaft)
    add_prism_taper(bm, ci, cx, cy, z0 + shaft_h, z0 + shaft_h + spire_h, w * 0.92, w * 0.92, 0.015, 0.015, col_spire)


def build_milan_duomo(bm, ci):
    # Stepped Candoglia marble plinth inside 8.0 x 6.0
    add_box_z0(bm, ci, 0.0, 0.0, 0.0, 7.80, 5.72, 0.14, CANDOGLIA_SHADOW)
    add_box_z0(bm, ci, 0.0, 0.0, 0.14, 7.56, 5.48, 0.12, CANDOGLIA_PINK)
    z0 = 0.26

    # 5-aisle stepped nave (X: -3.45 to +2.25)
    # Outer aisles
    add_box_z0(bm, ci, -0.60, 0.0, z0, 5.70, 3.64, 2.25, CANDOGLIA_PINK)
    # Inner aisles
    add_box_z0(bm, ci, -0.60, 0.0, z0, 5.70, 2.52, 3.15, CANDOGLIA_WHITE)
    # Central high nave
    add_box_z0(bm, ci, -0.60, 0.0, z0, 5.80, 1.38, 4.15, CANDOGLIA_WHITE)
    # Pitched marble nave roof
    add_gable_pediment(bm, ci, -0.60, 0.0, z0 + 4.15, 1.44, 5.80, 0.65, 'X', CANDOGLIA_ROOF)

    # Projecting North-South Transept (X: +0.35 to +1.65, Y: -2.62 to +2.62)
    add_box_z0(bm, ci, 1.00, 0.0, z0, 2.10, 4.90, 2.40, CANDOGLIA_PINK)
    add_box_z0(bm, ci, 1.00, 0.0, z0, 1.38, 5.20, 4.15, CANDOGLIA_WHITE)
    add_gable_pediment(bm, ci, 1.00, 0.0, z0 + 4.15, 1.44, 5.24, 0.65, 'Y', CANDOGLIA_ROOF)

    # Transept end gables & stained-glass rose/lancet windows (N and S)
    for side in (-1, 1):
        ty = side * 2.62
        add_box_z0(bm, ci, 1.00, ty, z0 + 0.35, 0.68, 0.08, 2.45, WINDOW_STAINED)
        for ox in (-0.58, 0.58):
            add_box_z0(bm, ci, 1.00 + ox, side * 2.56, z0, 0.22, 0.26, 4.35, CANDOGLIA_PINK)
            add_pinnacle(bm, ci, 1.00 + ox, side * 2.56, z0 + 4.35, 0.55, 0.72, 0.16)
        add_pinnacle(bm, ci, 1.00, side * 2.58, z0 + 4.80, 0.42, 0.62, 0.14)

    # Polygonal East Apse / Choir (X: +2.25 to +3.65)
    add_prism_taper(bm, ci, 2.95, 0.0, z0, z0 + 4.05, 1.45, 2.55, 1.45, 1.75, CANDOGLIA_WHITE)
    add_prism_taper(bm, ci, 2.95, 0.0, z0 + 4.05, z0 + 4.75, 1.45, 1.75, 0.25, 0.25, CANDOGLIA_ROOF)
    # Tall apse stained glass lancets
    for ay in (-0.52, 0.0, 0.52):
        add_box_z0(bm, ci, 3.64 - abs(ay) * 0.25, ay, z0 + 0.55, 0.08, 0.26, 2.75, WINDOW_STAINED)
    # Apse buttress pinnacles
    for ax, ay in [(2.45, -1.25), (3.15, -0.95), (3.58, -0.45), (3.58, 0.45), (3.15, 0.95), (2.45, 1.25)]:
        add_box_z0(bm, ci, ax, ay, z0, 0.20, 0.20, 4.05, CANDOGLIA_PINK)
        add_pinnacle(bm, ci, ax, ay, z0 + 4.05, 0.55, 0.75, 0.15)

    # Ornate Gabled West Facade (X = -3.48)
    add_box_z0(bm, ci, -3.52, 0.0, z0, 0.34, 3.74, 2.40, CANDOGLIA_WHITE)
    add_box_z0(bm, ci, -3.52, 0.0, z0 + 2.40, 0.32, 2.66, 1.10, CANDOGLIA_WHITE)
    add_box_z0(bm, ci, -3.52, 0.0, z0 + 3.50, 0.30, 1.56, 0.85, CANDOGLIA_WHITE)
    add_gable_pediment(bm, ci, -3.52, 0.0, z0 + 4.35, 1.58, 0.30, 0.75, 'X', CANDOGLIA_WHITE)
    # 5 West portals & upper Gothic windows
    for idx, py in enumerate((-1.32, -0.68, 0.0, 0.68, 1.32)):
        pw = 0.38 if idx == 2 else 0.26
        ph = 1.05 if idx == 2 else 0.78
        add_box_z0(bm, ci, -3.69, py, z0 + 0.04, 0.06, pw, ph, WINDOW_DARK)
        if abs(py) < 1.1:
            add_box_z0(bm, ci, -3.69, py, z0 + 1.55, 0.06, pw * 0.85, 1.25, WINDOW_STAINED)
    add_box_z0(bm, ci, -3.69, 0.0, z0 + 3.15, 0.06, 0.42, 0.95, WINDOW_STAINED)
    # West facade buttress pilasters & stepped gable pinnacles
    facade_piers = [(-1.82, 2.55), (-1.00, 3.55), (-0.38, 4.35), (0.38, 4.35), (1.00, 3.55), (1.82, 2.55)]
    for py, ph in facade_piers:
        add_box_z0(bm, ci, -3.62, py, z0, 0.22, 0.20, ph, CANDOGLIA_PINK)
        add_pinnacle(bm, ci, -3.62, py, z0 + ph, 0.45, 0.68, 0.14)
    add_pinnacle(bm, ci, -3.56, 0.0, z0 + 5.10, 0.38, 0.58, 0.13)

    # Nave flying buttresses, stained-glass windows, and forest of roof pinnacles
    nave_xs = [-2.85, -2.10, -1.35, -0.60, 0.15]
    win_xs = [-2.48, -1.72, -0.98, -0.22]
    for side in (-1, 1):
        for bx in nave_xs:
            # Outer aisle pier + pinnacle
            add_box_z0(bm, ci, bx, side * 1.86, z0, 0.22, 0.24, 2.35, CANDOGLIA_PINK)
            add_pinnacle(bm, ci, bx, side * 1.86, z0 + 2.35, 0.50, 0.68, 0.15)
            # Inner aisle pier + pinnacle
            add_box_z0(bm, ci, bx, side * 1.28, z0 + 2.25, 0.18, 0.20, 1.05, CANDOGLIA_WHITE)
            add_pinnacle(bm, ci, bx, side * 1.28, z0 + 3.30, 0.48, 0.66, 0.14)
            # Upper nave wall pinnacle
            add_pinnacle(bm, ci, bx, side * 0.70, z0 + 4.15, 0.44, 0.64, 0.13)
            # Flying buttress struts
            add_angled_strut(bm, ci, (bx, side * 1.84, z0 + 2.25), (bx, side * 1.28, z0 + 3.05), 0.12, 0.18, CANDOGLIA_SHADOW)
            add_angled_strut(bm, ci, (bx, side * 1.26, z0 + 3.18), (bx, side * 0.70, z0 + 3.98), 0.11, 0.16, CANDOGLIA_SHADOW)
        for wx in win_xs:
            add_box_z0(bm, ci, wx, side * 1.83, z0 + 0.55, 0.32, 0.06, 1.35, WINDOW_STAINED)
            add_box_z0(bm, ci, wx, side * 0.70, z0 + 3.22, 0.28, 0.06, 0.72, WINDOW_STAINED)

    # Central Crossing Lantern (Tiburio) & Tall Madonnina Spire (X = 1.00, Y = 0.0)
    tx, ty = 1.00, 0.0
    z_tib = z0 + 4.15  # 4.41
    add_cylinder_z0(bm, ci, tx, ty, z_tib, 0.92, 0.88, 1.55, 8, CANDOGLIA_WHITE)
    for i in range(8):
        a = (2.0 * math.pi) * (i / 8.0) + math.pi / 8.0
        px = tx + 0.88 * math.cos(a)
        py = ty + 0.88 * math.sin(a)
        add_pinnacle(bm, ci, px, py, z_tib + 1.45, 0.48, 0.65, 0.12)
    # Upper octagonal lantern
    add_cylinder_z0(bm, ci, tx, ty, z_tib + 1.55, 0.58, 0.50, 1.15, 8, CANDOGLIA_PINK)
    for i in range(8):
        a = (2.0 * math.pi) * (i / 8.0)
        px = tx + 0.52 * math.cos(a)
        py = ty + 0.52 * math.sin(a)
        add_pinnacle(bm, ci, px, py, z_tib + 2.65, 0.36, 0.52, 0.10)
    # Tall Gothic central spire (reaching ~9.05)
    add_cylinder_z0(bm, ci, tx, ty, z_tib + 2.70, 0.38, 0.07, 1.92, 8, CANDOGLIA_WHITE)
    # Golden Madonnina statue finial (reaching ~9.50)
    z_mad = z_tib + 4.62  # 9.03
    add_cylinder_z0(bm, ci, tx, ty, z_mad, 0.10, 0.08, 0.08, 8, GOLD_MADONNINA)
    add_cylinder_z0(bm, ci, tx, ty, z_mad + 0.08, 0.07, 0.04, 0.28, 8, GOLD_MADONNINA)
    add_box_z0(bm, ci, tx, ty, z_mad + 0.24, 0.04, 0.20, 0.04, GOLD_MADONNINA)
    add_cylinder_z0(bm, ci, tx, ty, z_mad + 0.36, 0.045, 0.02, 0.11, 8, GOLD_MADONNINA)


# ==============================================================================
# 2. VERONA_ARENA (6x5 cells = 12.0 x 10.0, height ~6.0, col 2-3 drivable!)
# ==============================================================================
def build_verona_arena(bm, ci):
    # Open central arena sand floor (drivable, low z=0.04)
    add_cylinder_z0(bm, ci, 0.0, 0.0, 0.0, 2.75, 2.75, 0.04, 24, ARENA_SAND)
    # North-south drivable sand track through col 2-3 (|X| < 1.95)
    add_box_z0(bm, ci, 0.0, 0.0, 0.0, 3.60, 9.60, 0.03, ARENA_SAND)

    bays = 36
    rx_out, ry_out = 5.50, 4.50
    for i in range(bays):
        a = (i + 0.5) * (2.0 * math.pi) / bays
        x = rx_out * math.cos(a)
        y = ry_out * math.sin(a)
        # Tangent yaw in XY plane
        tx = -rx_out * math.sin(a)
        ty = ry_out * math.cos(a)
        yaw = math.atan2(ty, tx)
        bay_w = math.hypot(tx, ty) * (2.0 * math.pi) / bays

        # Keep col 2-3 (|X| < 1.98) clear at ground level for north-south axial gates!
        is_gate = abs(x) < 1.98
        # Surviving 3-tier "Ala" wing (East/Northeast arc, away from gate)
        is_ala = (-0.22 * math.pi <= a <= 0.32 * math.pi)

        # Outer 2-tier (or 3-tier Ala) arcade ring; skip gate bays cleanly so nothing floats
        tiers = 3 if is_ala else 2
        if not is_gate:
            for tier in range(tiers):
                z0 = 0.0 if tier == 0 else 2.25 + (tier - 1) * 1.75
                h = 2.25 if tier == 0 else 1.75
                col_pier = VERONA_PINK if tier % 2 == 0 else VERONA_CREAM
                col_arch = VERONA_CREAM if tier % 2 == 0 else VERONA_PINK

                # Pier at bay boundary
                pier_x = x + math.cos(yaw) * (bay_w * 0.5)
                pier_y = y + math.sin(yaw) * (bay_w * 0.5)
                add_box_z0(bm, ci, pier_x, pier_y, z0, bay_w * 0.30, 0.62, h - 0.18, col_pier, yaw=yaw)

                # Open voussoir arch
                r_arch = bay_w * 0.34
                z_spring = z0 + h - r_arch - 0.24
                add_voussoir_arch(bm, ci, x, y, z_spring, r_arch, 0.16, 0.58, yaw, col_arch, segs=6)

                # Horizontal cornice / entablature band (tiny alternating Z offset prevents coplanar Z-fighting)
                z_eps = (i % 2) * 0.002
                add_box_z0(bm, ci, x, y, z0 + h - 0.18 + z_eps, bay_w + 0.16, 0.74, 0.18, VERONA_CREAM, yaw=yaw)

            # Ala attic crown reaching ~6.0
            if is_ala:
                z_eps = (i % 2) * 0.002
                add_box_z0(bm, ci, x, y, 5.75 + z_eps, bay_w + 0.16, 0.78, 0.25, VERONA_CREAM, yaw=yaw)

        # Stepped inner cavea seating & podium wall (omitted in the N-S gate corridor)
        if not is_gate:
            # Podium wall around the arena floor
            add_box_z0(bm, ci, x * 0.56, y * 0.56, 0.0, bay_w * 0.58 + 0.04, 0.34, 0.65, VERONA_AGED, yaw=yaw)
            # 5 concentric stepped seating tiers
            for step in range(5):
                frac = 0.61 + step * 0.065
                sz = 0.42 + step * 0.44
                scol = VERONA_CREAM if step % 2 == 0 else VERONA_PINK
                add_box_z0(bm, ci, x * frac, y * frac, 0.0, bay_w * frac + 0.04, 0.40, sz, scol, yaw=yaw)
        else:
            # Gate flanking pylons (pushed outside |X| >= 2.05) to frame the north-south axial gates
            if abs(x) > 1.45:
                gx = math.copysign(2.12, x)
                add_box_z0(bm, ci, gx, y * 0.78, 0.0, 0.32, 1.85, 2.25, VERONA_AGED)


# ==============================================================================
# 3. PANTHEON (4x4 cells = 8.0 x 8.0, height ~7.5, portico faces North = +Y)
# ==============================================================================
def add_corinthian_column(bm, ci, cx, cy, z0, height, radius=0.19):
    # Square plinth
    add_box_z0(bm, ci, cx, cy, z0, radius * 2.5, radius * 2.5, 0.18, TRAVERTINE_CREAM)
    # Attic base torus
    add_cylinder_z0(bm, ci, cx, cy, z0 + 0.18, radius * 1.15, radius * 1.0, 0.12, 12, MARBLE_WHITE)
    # Monolithic granite shaft
    shaft_h = height - 0.68
    add_cylinder_z0(bm, ci, cx, cy, z0 + 0.30, radius * 0.96, radius * 0.86, shaft_h, 14, GRANITE_PINK)
    # Corinthian capital
    add_cylinder_z0(bm, ci, cx, cy, z0 + 0.30 + shaft_h, radius * 0.88, radius * 1.25, 0.28, 12, MARBLE_WHITE)
    add_box_z0(bm, ci, cx, cy, z0 + height - 0.10, radius * 2.5, radius * 2.5, 0.10, MARBLE_WHITE)


def build_pantheon(bm, ci):
    # Ground podium inside 8.0 x 8.0
    add_box_z0(bm, ci, 0.0, 0.0, 0.0, 7.60, 7.60, 0.14, TRAVERTINE_WARM)

    # Massive Cylindrical Rotunda Drum (centered at cy = -0.80, radius = 2.95 -> Y: -3.75..+2.15)
    rcy = -0.80
    r_drum = 2.95
    add_cylinder_z0(bm, ci, 0.0, rcy, 0.14, r_drum + 0.10, r_drum + 0.10, 0.22, 32, TRAVERTINE_CREAM)
    # 3 brick storeys separated by travertine cornice bands
    add_cylinder_z0(bm, ci, 0.0, rcy, 0.36, r_drum, r_drum, 1.55, 32, ROMAN_BRICK)
    add_cylinder_z0(bm, ci, 0.0, rcy, 1.91, r_drum + 0.08, r_drum + 0.08, 0.16, 32, TRAVERTINE_CREAM)
    add_cylinder_z0(bm, ci, 0.0, rcy, 2.07, r_drum - 0.03, r_drum - 0.03, 1.45, 32, ROMAN_BRICK)
    add_cylinder_z0(bm, ci, 0.0, rcy, 3.52, r_drum + 0.08, r_drum + 0.08, 0.16, 32, TRAVERTINE_CREAM)
    add_cylinder_z0(bm, ci, 0.0, rcy, 3.68, r_drum - 0.05, r_drum - 0.05, 1.25, 32, BRICK_DARK)
    add_cylinder_z0(bm, ci, 0.0, rcy, 4.93, r_drum + 0.10, r_drum + 0.10, 0.20, 32, TRAVERTINE_CREAM)

    # Stepped Hemispherical Dome (gradini rings) + Central Oculus Ring (z: 5.13..7.50)
    z_dome = 5.13
    for step_i in range(6):
        sr = r_drum - 0.10 - step_i * 0.15
        sz = z_dome + step_i * 0.16
        add_cylinder_z0(bm, ci, 0.0, rcy, sz, sr, sr - 0.04, 0.18, 32, TRAVERTINE_WARM)

    # Main lead-clad dome shell with open oculus
    add_open_dome_z0(bm, ci, 0.0, rcy, z_dome + 0.72, 2.38, 0.52, 1.55, 32, 8, DOME_LEAD, DOME_DARK)

    # Central Oculus Collar Ring & Dark Opening (z: 7.36..7.52)
    add_hollow_ring_z0(bm, ci, 0.0, rcy, z_dome + 2.22, 0.42, 0.62, 0.15, 24, TRAVERTINE_CREAM)
    add_cylinder_z0(bm, ci, 0.0, rcy, z_dome + 2.18, 0.42, 0.42, 0.06, 24, OCULUS_DARK)

    # Rectangular Intermediate Block (avant-corps) connecting rotunda to North portico
    add_box_z0(bm, ci, 0.0, 1.72, 0.14, 5.10, 1.55, 4.78, ROMAN_BRICK)
    add_box_z0(bm, ci, 0.0, 1.72, 4.92, 5.22, 1.65, 0.20, TRAVERTINE_CREAM)
    # Recessed bronze entrance portal on north face
    add_box_z0(bm, ci, 0.0, 2.50, 0.32, 1.35, 0.12, 2.45, BRONZE_DARK)
    add_box_z0(bm, ci, 0.0, 2.52, 0.34, 0.96, 0.10, 2.15, OCULUS_DARK)
    # High intermediate pediment behind portico
    add_gable_pediment(bm, ci, 0.0, 1.72, 5.12, 5.18, 1.55, 1.05, 'Y', TRAVERTINE_WARM)

    # Grand Octastyle Corinthian Portico facing North (+Y)
    # Stepped portico stylobate & north approach steps
    add_box_z0(bm, ci, 0.0, 3.05, 0.14, 5.20, 1.45, 0.18, TRAVERTINE_CREAM)
    add_box_z0(bm, ci, 0.0, 3.82, 0.14, 4.60, 0.24, 0.10, TRAVERTINE_WARM)

    # 8 front columns (octastyle) at Y = 3.55
    col_xs = [-2.28, -1.63, -0.98, -0.33, 0.33, 0.98, 1.63, 2.28]
    for cx in col_xs:
        add_corinthian_column(bm, ci, cx, 3.55, 0.32, 3.25, radius=0.17)
    # 2nd and 3rd row columns (4 each on left/right flanks, leaving central aisle)
    for cx in (-2.28, -0.98, 0.98, 2.28):
        add_corinthian_column(bm, ci, cx, 2.95, 0.32, 3.25, radius=0.17)

    # Portico Entablature (architrave, frieze, cornice) + Triangular Pediment
    add_box_z0(bm, ci, 0.0, 3.08, 3.57, 5.12, 1.42, 0.42, TRAVERTINE_CREAM)
    add_box_z0(bm, ci, 0.0, 3.80, 3.74, 4.40, 0.06, 0.14, BRONZE_DARK)  # Inscription frieze
    add_box_z0(bm, ci, 0.0, 3.08, 3.99, 5.34, 1.56, 0.14, MARBLE_WHITE)  # Projecting cornice
    # Triangular Pediment facing +Y (North)
    add_gable_pediment(bm, ci, 0.0, 3.08, 4.13, 5.24, 1.48, 1.10, 'Y', TRAVERTINE_CREAM)
    # Pediment raking cornice cap
    add_gable_pediment(bm, ci, 0.0, 3.12, 4.18, 5.36, 1.52, 1.12, 'Y', MARBLE_WHITE)
    # Recessed tympanum face on +Y
    add_gable_pediment(bm, ci, 0.0, 3.84, 4.16, 4.70, 0.08, 0.94, 'Y', TRAVERTINE_WARM)


# ==============================================================================
# Scene setup, GLB export, and Cycles preview render
# ==============================================================================
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)

material = bpy.data.materials.new('Italy_Architecture')
material.use_nodes = True
nodes = material.node_tree.nodes
shader = nodes.get('Principled BSDF')
shader.inputs['Roughness'].default_value = 0.86
colors = nodes.new('ShaderNodeVertexColor')
colors.layer_name = 'Color'
material.node_tree.links.new(colors.outputs['Color'], shader.inputs['Base Color'])

milan = build_object_from_bm('MILAN_DUOMO', material, build_milan_duomo)
verona = build_object_from_bm('VERONA_ARENA', material, build_verona_arena)
pantheon = build_object_from_bm('PANTHEON', material, build_pantheon)

built = [milan, verona, pantheon]
for obj in built:
    obj.select_set(True)

bpy.context.view_layer.objects.active = milan
target_glb = ROOT / 'public' / 'models' / 'landmarks' / 'italy_landmarks.glb'
target_glb.parent.mkdir(parents=True, exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=str(target_glb),
    export_format='GLB',
    use_selection=True,
    export_apply=True,
)


def obj_stats(obj, cells_x, cells_y):
    xs = [v.co.x for v in obj.data.vertices]
    ys = [v.co.y for v in obj.data.vertices]
    zs = [v.co.z for v in obj.data.vertices]
    return {
        'name': obj.name,
        'triangles': sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons),
        'footprint_cells': [cells_x, cells_y],
        'footprint_world': [round(max(xs) - min(xs), 3), round(max(ys) - min(ys), 3)],
        'height': round(max(zs) - min(zs), 3),
    }


manifest = {
    'landmarks': [
        obj_stats(milan, 4, 3),
        obj_stats(verona, 6, 5),
        obj_stats(pantheon, 4, 4),
    ]
}

# Preview only: offset landmarks so all 3 are clearly visible in the ortho render
milan.location = (-10.5, 0.0, 0.0)
verona.location = (0.0, -7.5, 0.0)
pantheon.location = (10.5, 1.0, 0.0)

bpy.ops.mesh.primitive_plane_add(size=120, location=(0, -2.5, -0.02))
ground = bpy.context.object
floor = bpy.data.materials.new('Preview_Ground')
floor.diffuse_color = (0.10, 0.13, 0.09, 1.0)
ground.data.materials.append(floor)

scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 24
scene.cycles.use_denoising = True
scene.render.resolution_x = 1600
scene.render.resolution_y = 1100
scene.render.resolution_percentage = 100
scene.world.color = (0.22, 0.25, 0.32)

for pos, power, size in [
    ((-14, -18, 28), 7500, 14),
    ((18, -6, 20), 4200, 12),
    ((0, 20, 22), 5200, 14),
]:
    bpy.ops.object.light_add(type='AREA', location=pos)
    lamp = bpy.context.object
    lamp.data.energy = power
    lamp.data.shape = 'DISK'
    lamp.data.size = size
    lamp.rotation_euler = (Vector((0, -2.5, 3)) - lamp.location).to_track_quat('-Z', 'Y').to_euler()

bpy.ops.object.camera_add(location=(24, -36, 28))
camera = bpy.context.object
camera.rotation_euler = (Vector((0, -2.5, 3.0)) - camera.location).to_track_quat('-Z', 'Y').to_euler()
camera.data.type = 'ORTHO'
camera.data.ortho_scale = 34
scene.camera = camera
scene.view_settings.view_transform = 'AgX'
scene.render.filepath = str(OUT / 'italy_landmarks_preview.png')

bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'italy_landmarks.blend'))
bpy.ops.render.render(write_still=True)
(OUT / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
print('ITALY_LANDMARKS_COMPLETE', json.dumps(manifest))
