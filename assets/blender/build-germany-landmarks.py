"""Build the Germany Extra 3D landmark pack (REICHSTAG_DOME, FRAUENKIRCHE, ZOLLVEREIN_TOWER).

Usage:
  blender --background --factory-startup --python assets/blender/build-germany-landmarks.py -- <absolute assets/blender/landmarks_germany>

Produces:
  - public/models/landmarks/germany_landmarks.glb
  - <OUT>/germany_landmarks.blend
  - <OUT>/germany_landmarks_preview.png
  - <OUT>/manifest.json
"""

import json
import math
from pathlib import Path
import sys

import bpy
import bmesh
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent / 'common'))
from color_remap import remap_corner_colors  # noqa: E402
from zfight import separate_coplanar_faces  # noqa: E402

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
SANDSTONE_LIGHT = hex_col('#E8DCC6')
SANDSTONE_WARM = hex_col('#D6C5A7')
SANDSTONE_DARK = hex_col('#AE9D80')
SANDSTONE_TRIM = hex_col('#F2E9D8')

ELBE_SANDSTONE = hex_col('#DECFA8')
ELBE_WARM = hex_col('#CBB98E')
ELBE_LIGHT = hex_col('#EDE2C4')
ELBE_WEATHERED = hex_col('#9E8E6E')

GRANITE_DARK = hex_col('#5D6066')
SLATE_ROOF = hex_col('#373E47')
COPPER_DARK = hex_col('#386B58')
WINDOW_DARK = hex_col('#202934')
WINDOW_GLASS_BLUE = hex_col('#5C90B0')
FOSTER_GLASS = hex_col('#88C4E3')
FOSTER_GLASS_LIGHT = hex_col('#A8D8F0')
STEEL_DARK = hex_col('#262D36')
STEEL_MID = hex_col('#3D4754')
GOLD_ACCENT = hex_col('#D8AA40')

BRICK_RED = hex_col('#8F3426')
BRICK_DARK = hex_col('#6D241B')
BRICK_WARM = hex_col('#A64232')
CONCRETE_BASE = hex_col('#7D7F82')


def add_box(bm, color_items, cx, cy, cz, sx, sy, sz, col):
    """Add an axis-aligned box centered at (cx, cy, cz)."""
    mat = Matrix.Translation((cx, cy, cz)) @ Matrix.Diagonal((sx, sy, sz, 1.0))
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
    verts = ret['verts']
    faces = list({f for v in verts for f in v.link_faces})
    for f in faces:
        color_items.append((f, col))
    return faces


def add_box_z0(bm, color_items, cx, cy, z0, sx, sy, sz, col):
    """Add an axis-aligned box centered in X/Y with bottom at z0 and height sz."""
    return add_box(bm, color_items, cx, cy, z0 + sz * 0.5, sx, sy, sz, col)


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


def add_beam(bm, color_items, p0, p1, w, h, col):
    """Add a rectangular steel strut/beam between 3D points p0 and p1."""
    v0 = Vector(p0)
    v1 = Vector(p1)
    delta = v1 - v0
    length = delta.length
    if length < 1e-5:
        return []
    mid = (v0 + v1) * 0.5
    quat = delta.normalized().to_track_quat('Z', 'Y')
    mat = Matrix.Translation(mid) @ quat.to_matrix().to_4x4() @ Matrix.Diagonal((w, h, length, 1.0))
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
    faces = list({f for v in ret['verts'] for f in v.link_faces})
    for f in faces:
        color_items.append((f, col))
    return faces


def add_torus_ring(bm, color_items, cx, cy, cz, major_r, minor_r, segs, col, axis='Z'):
    """Add a polygonal ring/torus around axis ('Z' horizontal ring, 'Y' vertical wheel in X-Z plane)."""
    n_tube = 6
    rings = []
    for i in range(segs):
        theta = (2.0 * math.pi) * (i / segs)
        ct, st = math.cos(theta), math.sin(theta)
        ring = []
        for j in range(n_tube):
            phi = (2.0 * math.pi) * (j / n_tube)
            cp, sp = math.cos(phi), math.sin(phi)
            r_off = major_r + minor_r * cp
            z_off = minor_r * sp
            if axis == 'Z':
                x = cx + r_off * ct
                y = cy + r_off * st
                z = cz + z_off
            else:  # 'Y' -> wheel in X-Z plane
                x = cx + r_off * ct
                y = cy + z_off
                z = cz + r_off * st
            ring.append(bm.verts.new((x, y, z)))
        rings.append(ring)

    faces = []
    for i in range(segs):
        ni = (i + 1) % segs
        for j in range(n_tube):
            nj = (j + 1) % n_tube
            f = bm.faces.new((
                rings[i][j],
                rings[ni][j],
                rings[ni][nj],
                rings[i][nj],
            ))
            faces.append(f)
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


def add_dome_z0(bm, color_items, cx, cy, z0, rx, ry, h, segs, rings, col, rib_col=None):
    """Add a half-ellipsoid dome with base at z0, radii (rx, ry), height h."""
    ring_verts = []
    for r_idx in range(rings):
        phi = (math.pi * 0.5) * (r_idx / rings)
        cos_p = math.cos(phi)
        sin_p = math.sin(phi)
        row = []
        for s_idx in range(segs):
            theta = (2.0 * math.pi) * (s_idx / segs)
            x = cx + rx * cos_p * math.cos(theta)
            y = cy + ry * cos_p * math.sin(theta)
            z = z0 + h * sin_p
            row.append(bm.verts.new((x, y, z)))
        ring_verts.append(row)
    apex = bm.verts.new((cx, cy, z0 + h))

    bottom_face = bm.faces.new(list(reversed(ring_verts[0])))
    color_items.append((bottom_face, col))

    for r_idx in range(rings - 1):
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

    top_ring = ring_verts[-1]
    for s_idx in range(segs):
        ns = (s_idx + 1) % segs
        f = bm.faces.new((top_ring[s_idx], top_ring[ns], apex))
        c = rib_col if (rib_col and s_idx % 2 == 0) else col
        color_items.append((f, c))


def add_bell_dome_z0(bm, color_items, cx, cy, z0, r_base, r_top, h, segs, profile, col, rib_col=None):
    """Add a baroque bell-shaped ('Steinerne Glocke') dome from z0 to z0 + h using (t, r_norm) profile."""
    ring_verts = []
    for t, r_norm in profile:
        r = r_top + (r_base - r_top) * r_norm
        z = z0 + h * t
        row = []
        for s_idx in range(segs):
            theta = (2.0 * math.pi) * (s_idx / segs)
            row.append(bm.verts.new((cx + r * math.cos(theta), cy + r * math.sin(theta), z)))
        ring_verts.append(row)

    bottom_face = bm.faces.new(list(reversed(ring_verts[0])))
    color_items.append((bottom_face, col))
    top_face = bm.faces.new(ring_verts[-1])
    color_items.append((top_face, col))

    for r_idx in range(len(profile) - 1):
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
    indexed_colors = [face_color_map.get(i, SANDSTONE_LIGHT) for i in range(len(bm.faces))]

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
# 1. REICHSTAG_DOME (5x3 cells = 10.0 x 6.0, height ~8.5)
# ==============================================================================
def build_reichstag(bm, ci):
    # Stepped granite/sandstone plinth inside 10.0 x 6.0
    add_box_z0(bm, ci, 0.0, 0.0, 0.0, 9.80, 5.80, 0.20, GRANITE_DARK)
    add_box_z0(bm, ci, 0.0, 0.0, 0.20, 9.56, 5.56, 0.16, SANDSTONE_DARK)

    z_base = 0.36
    h_ground = 1.10   # up to 1.46
    z_upper = z_base + h_ground
    h_upper = 2.02    # up to 3.48
    z_eave = z_upper + h_upper

    # Main neoclassical palace block
    add_box_z0(bm, ci, 0.0, 0.0, z_base, 9.00, 4.70, h_ground, SANDSTONE_DARK)
    add_box_z0(bm, ci, 0.0, 0.0, z_upper, 9.00, 4.70, h_upper, SANDSTONE_LIGHT)

    # Belt course & main cornice
    add_box_z0(bm, ci, 0.0, 0.0, z_upper - 0.06, 9.16, 4.86, 0.12, SANDSTONE_TRIM)
    add_box_z0(bm, ci, 0.0, 0.0, z_eave, 9.22, 4.92, 0.16, SANDSTONE_TRIM)
    # Roof parapet balustrade
    add_box_z0(bm, ci, 0.0, 0.0, z_eave + 0.16, 9.04, 4.74, 0.22, SANDSTONE_WARM)

    # Recessed courtyard/roof dark deck
    add_box_z0(bm, ci, 0.0, 0.0, z_eave + 0.12, 8.60, 4.30, 0.14, SLATE_ROOF)

    # Four corner towers (classic Reichstag corner pavilions)
    for sx in (-3.92, 3.92):
        for sy in (-1.82, 1.82):
            add_box_z0(bm, ci, sx, sy, z_base, 1.42, 1.42, h_ground, SANDSTONE_DARK)
            add_box_z0(bm, ci, sx, sy, z_upper, 1.42, 1.42, h_upper + 0.72, SANDSTONE_WARM)
            add_box_z0(bm, ci, sx, sy, z_eave + 0.72, 1.54, 1.54, 0.14, SANDSTONE_TRIM)
            # Hipped dark slate/copper pavilion roof + finial
            add_prism_taper(bm, ci, sx, sy, z_eave + 0.86, z_eave + 1.42, 1.46, 1.46, 0.42, 0.42, SLATE_ROOF)
            add_cylinder_z0(bm, ci, sx, sy, z_eave + 1.42, 0.06, 0.02, 0.28, 6, GOLD_ACCENT)
            # Corner tower upper windows
            for wx in (-0.30, 0.30):
                y_face = sy - 0.72 if sy < 0 else sy + 0.72
                add_box_z0(bm, ci, sx + wx, y_face, z_upper + 0.50, 0.24, 0.06, 0.75, WINDOW_DARK)
                add_box_z0(bm, ci, sx + wx, y_face, z_upper + 1.55, 0.24, 0.06, 0.65, WINDOW_DARK)

    # Facade window bays along front (-Y) and back (+Y)
    win_xs = [-2.75, -2.15, -1.55, 1.55, 2.15, 2.75]
    for side in (-1, 1):
        y_wall = side * 2.36
        for wx in win_xs:
            # Ground-floor arched/rusticated window
            add_box_z0(bm, ci, wx, y_wall, z_base + 0.26, 0.28, 0.06, 0.62, WINDOW_DARK)
            # Piano nobile tall window
            add_box_z0(bm, ci, wx, y_wall, z_upper + 0.32, 0.30, 0.06, 1.15, WINDOW_DARK)
            # Pilaster frame
            add_box_z0(bm, ci, wx + 0.30, y_wall, z_upper + 0.05, 0.12, 0.08, 1.80, SANDSTONE_TRIM)

    # Side facade window bays (east +X / west -X)
    for side_x in (-1, 1):
        x_wall = side_x * 4.51
        for wy in (-0.75, 0.0, 0.75):
            add_box_z0(bm, ci, x_wall, wy, z_base + 0.26, 0.06, 0.30, 0.62, WINDOW_DARK)
            add_box_z0(bm, ci, x_wall, wy, z_upper + 0.32, 0.06, 0.32, 1.15, WINDOW_DARK)

    # Grand Front Portico (-Y) with monumental steps, 6 columns & triangular pediment
    # Monumental steps
    add_box_z0(bm, ci, 0.0, -2.68, 0.36, 3.20, 0.62, 0.24, SANDSTONE_DARK)
    add_box_z0(bm, ci, 0.0, -2.56, 0.60, 2.95, 0.48, 0.24, SANDSTONE_WARM)
    add_box_z0(bm, ci, 0.0, -2.44, 0.84, 2.76, 0.38, 0.24, SANDSTONE_LIGHT)
    # Recessed portico wall behind columns
    add_box_z0(bm, ci, 0.0, -2.38, z_base + 0.72, 2.50, 0.20, 2.40, SANDSTONE_DARK)
    add_box_z0(bm, ci, 0.0, -2.48, z_base + 0.78, 0.72, 0.08, 1.35, WINDOW_DARK)
    # 6 Corinthian columns
    for cx_col in (-1.15, -0.69, -0.23, 0.23, 0.69, 1.15):
        add_cylinder_z0(bm, ci, cx_col, -2.66, 1.08, 0.11, 0.09, 2.38, 10, SANDSTONE_TRIM)
    # Portico entablature & triangular pediment
    add_box_z0(bm, ci, 0.0, -2.55, 3.46, 2.86, 0.56, 0.28, SANDSTONE_TRIM)
    add_gable_pediment(bm, ci, 0.0, -2.55, 3.74, 2.86, 0.56, 0.82, 'Y', SANDSTONE_LIGHT)
    # Gold pediment relief accent
    add_box_z0(bm, ci, 0.0, -2.84, 3.84, 0.80, 0.05, 0.22, GOLD_ACCENT)

    # Rear (+Y) neoclassical portico projection
    add_box_z0(bm, ci, 0.0, 2.44, z_base, 2.60, 0.34, h_ground + h_upper, SANDSTONE_WARM)
    add_gable_pediment(bm, ci, 0.0, 2.44, z_eave + 0.12, 2.60, 0.36, 0.68, 'Y', SANDSTONE_LIGHT)

    # ==========================================================================
    # Iconic Norman Foster Glass & Steel Dome (Z: 3.74 to 8.50)
    # ==========================================================================
    z_drum = 3.74
    # Circular base drum on roof
    add_cylinder_z0(bm, ci, 0.0, 0.0, z_drum, 1.66, 1.66, 0.36, 20, SANDSTONE_WARM)
    add_cylinder_z0(bm, ci, 0.0, 0.0, z_drum + 0.36, 1.68, 1.68, 0.10, 20, STEEL_DARK)

    z_dome0 = z_drum + 0.46  # 4.20
    dome_h = 4.22            # reaches 8.42
    dome_r = 1.54
    segs = 16
    rings = 7

    # Construct glass dome shell with open oculus at top
    ring_verts = []
    for r_idx in range(rings + 1):
        # Stop at 78 degrees so there's an open oculus at the top
        phi = (math.pi * 0.43) * (r_idx / rings)
        r_cur = dome_r * math.cos(phi)
        z_cur = z_dome0 + dome_h * math.sin(phi)
        row = []
        for s_idx in range(segs):
            theta = (2.0 * math.pi) * (s_idx / segs)
            row.append(bm.verts.new((r_cur * math.cos(theta), r_cur * math.sin(theta), z_cur)))
        ring_verts.append((r_cur, z_cur, row))

    for r_idx in range(rings):
        _, _, row0 = ring_verts[r_idx]
        _, _, row1 = ring_verts[r_idx + 1]
        col = FOSTER_GLASS if (r_idx % 2 == 0) else FOSTER_GLASS_LIGHT
        for s_idx in range(segs):
            ns = (s_idx + 1) % segs
            f = bm.faces.new((row0[s_idx], row0[ns], row1[ns], row1[s_idx]))
            ci.append((f, col))

    # Central inverted light-cone / mirror funnel rising inside the oculus
    add_cylinder_z0(bm, ci, 0.0, 0.0, z_dome0 + 0.20, 0.26, 0.62, 3.60, 12, FOSTER_GLASS_LIGHT)

    # 12 meridional dark-steel ribs curving up the outside of the glass dome
    n_ribs = 12
    for s_idx in range(n_ribs):
        theta = (2.0 * math.pi) * (s_idx / n_ribs)
        ct, st = math.cos(theta), math.sin(theta)
        pts = []
        for r_idx in range(rings + 1):
            phi = (math.pi * 0.43) * (r_idx / rings)
            r_rib = (dome_r + 0.04) * math.cos(phi)
            z_rib = z_dome0 + dome_h * math.sin(phi)
            pts.append((r_rib * ct, r_rib * st, z_rib))
        for k in range(len(pts) - 1):
            add_beam(bm, ci, pts[k], pts[k + 1], 0.06, 0.06, STEEL_DARK)

    # Horizontal steel ring bands (representing the helical observation ramps)
    for r_idx in (1, 2, 3, 4, 5, 6):
        r_cur, z_cur, _ = ring_verts[r_idx]
        add_torus_ring(bm, ci, 0.0, 0.0, z_cur, r_cur + 0.035, 0.035, 20, STEEL_MID, axis='Z')

    # Top oculus viewing ring & lantern rim (reaching ~8.50)
    r_top, z_top, _ = ring_verts[-1]
    add_torus_ring(bm, ci, 0.0, 0.0, z_top + 0.04, r_top, 0.065, 16, STEEL_DARK, axis='Z')
    add_cylinder_z0(bm, ci, 0.0, 0.0, z_top + 0.06, r_top * 0.85, r_top * 0.85, 0.08, 16, STEEL_MID)


# ==============================================================================
# 2. FRAUENKIRCHE (3x3 cells = 6.0 x 6.0, height ~10.5)
# ==============================================================================
def build_frauenkirche(bm, ci):
    # Stepped Elbe sandstone plinth inside 6.0 x 6.0
    add_box_z0(bm, ci, 0.0, 0.0, 0.0, 5.80, 5.80, 0.18, ELBE_WEATHERED)
    add_box_z0(bm, ci, 0.0, 0.0, 0.18, 5.52, 5.52, 0.14, ELBE_WARM)

    z_base = 0.32
    h_nave = 3.92  # up to 4.24

    # Centralized square-with-chamfered-feel baroque nave
    add_box_z0(bm, ci, 0.0, 0.0, z_base, 4.30, 4.30, h_nave, ELBE_SANDSTONE)
    # Projecting cardinal portal/transept bays on all 4 faces
    add_box_z0(bm, ci, 0.0, 0.0, z_base, 2.35, 4.78, h_nave, ELBE_WARM)
    add_box_z0(bm, ci, 0.0, 0.0, z_base, 4.78, 2.35, h_nave, ELBE_WARM)

    # Molded cornice & balustrade at nave roof (offset slightly in Z to avoid coplanar Z-fighting)
    z_eave = z_base + h_nave  # 4.24
    add_box_z0(bm, ci, 0.0, 0.0, z_eave, 4.54, 4.54, 0.16, ELBE_LIGHT)
    add_box_z0(bm, ci, 0.0, 0.0, z_eave + 0.002, 2.50, 4.94, 0.156, ELBE_LIGHT)
    add_box_z0(bm, ci, 0.0, 0.0, z_eave + 0.004, 4.94, 2.50, 0.152, ELBE_LIGHT)

    # Tall baroque arched-feel windows & portals on all 4 cardinal faces
    for side in (-1, 1):
        # Y-facing facades
        y_f = side * 2.40
        add_box_z0(bm, ci, 0.0, y_f, z_base + 0.05, 0.62, 0.08, 1.05, WINDOW_DARK)
        for wx in (-0.65, 0.0, 0.65):
            add_box_z0(bm, ci, wx, y_f, z_base + 1.45, 0.28, 0.08, 1.75, WINDOW_DARK)
        # X-facing facades
        x_f = side * 2.40
        add_box_z0(bm, ci, x_f, 0.0, z_base + 0.05, 0.08, 0.62, 1.05, WINDOW_DARK)
        for wy in (-0.65, 0.0, 0.65):
            add_box_z0(bm, ci, x_f, wy, z_base + 1.45, 0.08, 0.28, 1.75, WINDOW_DARK)

    # Four curved/octagonal corner stair-turrets (Treppenturme)
    for sx in (-1.85, 1.85):
        for sy in (-1.85, 1.85):
            add_cylinder_z0(bm, ci, sx, sy, z_base, 0.64, 0.62, h_nave + 0.22, 10, ELBE_LIGHT)
            add_cylinder_z0(bm, ci, sx, sy, z_base + h_nave + 0.22, 0.68, 0.68, 0.12, 10, ELBE_WEATHERED)
            # Baroque curved turret dome cap + pinnacle
            add_dome_z0(bm, ci, sx, sy, z_base + h_nave + 0.34, 0.56, 0.56, 0.68, 10, 4, ELBE_WARM, ELBE_WEATHERED)
            add_cylinder_z0(bm, ci, sx, sy, z_base + h_nave + 1.00, 0.10, 0.02, 0.32, 6, ELBE_LIGHT)

    # High circular/octagonal drum supporting the Steinerne Glocke (Z: 4.40 to 5.42)
    z_drum = z_eave + 0.16  # 4.40
    add_cylinder_z0(bm, ci, 0.0, 0.0, z_drum, 1.74, 1.70, 0.96, 16, ELBE_SANDSTONE)
    add_cylinder_z0(bm, ci, 0.0, 0.0, z_drum + 0.96, 1.80, 1.80, 0.12, 16, ELBE_LIGHT)
    # Drum clerestory windows around 8 directions
    for i in range(8):
        ang = (2.0 * math.pi) * (i / 8.0)
        wx = 1.71 * math.cos(ang)
        wy = 1.71 * math.sin(ang)
        add_box_z0(bm, ci, wx, wy, z_drum + 0.24, 0.24, 0.24, 0.55, WINDOW_DARK)

    # Tall Ribbed Stone Bell Dome ("Steinerne Glocke", Z: 5.48 to 8.32)
    z_bell = z_drum + 1.08  # 5.48
    bell_h = 2.84           # up to 8.32
    bell_profile = [
        (0.00, 1.00),
        (0.14, 0.96),
        (0.30, 0.85),
        (0.48, 0.67),
        (0.66, 0.45),
        (0.84, 0.22),
        (1.00, 0.00),
    ]
    add_bell_dome_z0(bm, ci, 0.0, 0.0, z_bell, 1.68, 0.54, bell_h, 16, bell_profile, ELBE_SANDSTONE, ELBE_WEATHERED)

    # Small dark dormer/oculi accents around lower bell
    for i in range(8):
        ang = (2.0 * math.pi) * ((i + 0.5) / 8.0)
        wx = 1.50 * math.cos(ang)
        wy = 1.50 * math.sin(ang)
        add_box_z0(bm, ci, wx, wy, z_bell + 0.32, 0.22, 0.22, 0.34, WINDOW_DARK)

    # Baroque Lantern (Z: 8.32 to 9.54)
    z_lan = z_bell + bell_h  # 8.32
    add_cylinder_z0(bm, ci, 0.0, 0.0, z_lan, 0.58, 0.58, 0.12, 12, ELBE_LIGHT)
    # Lantern core (dark windows) + 8 surrounding sandstone piers
    add_cylinder_z0(bm, ci, 0.0, 0.0, z_lan + 0.12, 0.36, 0.36, 0.82, 8, WINDOW_DARK)
    for i in range(8):
        ang = (2.0 * math.pi) * (i / 8.0)
        px = 0.44 * math.cos(ang)
        py = 0.44 * math.sin(ang)
        add_cylinder_z0(bm, ci, px, py, z_lan + 0.12, 0.07, 0.06, 0.82, 6, ELBE_LIGHT)
    add_cylinder_z0(bm, ci, 0.0, 0.0, z_lan + 0.94, 0.54, 0.54, 0.12, 12, ELBE_LIGHT)

    # Lantern cupola cap + gilded orb & cross finial (reaching Z = 10.50)
    z_cap = z_lan + 1.06  # 9.38
    add_dome_z0(bm, ci, 0.0, 0.0, z_cap, 0.46, 0.46, 0.58, 12, 4, COPPER_DARK, ELBE_WEATHERED)
    add_cylinder_z0(bm, ci, 0.0, 0.0, z_cap + 0.56, 0.10, 0.10, 0.14, 8, GOLD_ACCENT)
    # Cross vertical shaft & crossbar
    add_box_z0(bm, ci, 0.0, 0.0, z_cap + 0.68, 0.05, 0.05, 0.44, GOLD_ACCENT)
    add_box_z0(bm, ci, 0.0, 0.0, z_cap + 0.92, 0.28, 0.05, 0.06, GOLD_ACCENT)


# ==============================================================================
# 3. ZOLLVEREIN_TOWER (3x2 cells = 6.0 x 4.0, height ~11.0)
# ==============================================================================
def build_zollverein(bm, ci):
    # Industrial concrete/brick plinth inside 6.0 x 4.0
    add_box_z0(bm, ci, 0.0, 0.0, 0.0, 5.80, 3.80, 0.22, CONCRETE_BASE)

    z_base = 0.22
    h_hall = 3.25   # up to 3.47
    z_roof = z_base + h_hall

    # Main Bauhaus Red-Brick & Steel-Frame Shaft Hall
    add_box_z0(bm, ci, 0.0, 0.0, z_base, 5.10, 2.90, h_hall, BRICK_RED)
    add_box_z0(bm, ci, 0.0, 0.0, z_roof, 5.24, 3.04, 0.14, STEEL_DARK)

    # Bauhaus horizontal clerestory glass window bands on front (-Y), back (+Y), and sides
    for side_y in (-1, 1):
        y_w = side_y * 1.46
        add_box_z0(bm, ci, 0.0, y_w, z_base + 0.75, 4.70, 0.06, 0.62, WINDOW_GLASS_BLUE)
        add_box_z0(bm, ci, 0.0, y_w, z_base + 2.05, 4.70, 0.06, 0.68, WINDOW_GLASS_BLUE)
        # Vertical dark-steel Bauhaus grid mullions
        for mx in (-2.40, -1.60, -0.80, 0.0, 0.80, 1.60, 2.40):
            add_box_z0(bm, ci, mx, y_w, z_base, 0.10, 0.10, h_hall, STEEL_DARK)
        # Horizontal steel transoms
        for mz in (0.68, 1.42, 1.98, 2.76):
            add_box_z0(bm, ci, 0.0, y_w, z_base + mz, 5.14, 0.10, 0.09, STEEL_DARK)

    for side_x in (-1, 1):
        x_w = side_x * 2.56
        add_box_z0(bm, ci, x_w, 0.0, z_base + 0.75, 0.06, 2.50, 0.62, WINDOW_GLASS_BLUE)
        add_box_z0(bm, ci, x_w, 0.0, z_base + 2.05, 0.06, 2.50, 0.68, WINDOW_GLASS_BLUE)
        for my in (-1.25, -0.42, 0.42, 1.25):
            add_box_z0(bm, ci, x_w, my, z_base, 0.10, 0.10, h_hall, STEEL_DARK)

    # Upper shaft-collar house / winding gallery on roof (Z: 3.61 to 4.55)
    add_box_z0(bm, ci, 0.0, 0.0, z_roof + 0.14, 2.30, 1.85, 0.92, BRICK_DARK)
    add_box_z0(bm, ci, 0.0, -0.94, z_roof + 0.34, 1.80, 0.06, 0.42, WINDOW_GLASS_BLUE)
    add_box_z0(bm, ci, 0.0, 0.94, z_roof + 0.34, 1.80, 0.06, 0.42, WINDOW_GLASS_BLUE)
    add_box_z0(bm, ci, 0.0, 0.0, z_roof + 1.06, 2.42, 1.98, 0.12, STEEL_DARK)

    # ==========================================================================
    # Iconic A-Frame Double-Strut Steel Headframe ("Doppelbock-Fordergerust")
    # ==========================================================================
    # Two inclined A-frame legs straddling along X (base at x=+-2.35, y=+-1.15 -> top at x=+-0.58, y=+-0.62, z=9.20)
    z_top = 9.20
    for sy in (-1, 1):
        y_bot = sy * 1.15
        y_top = sy * 0.62
        # Left & right inclined main box girders
        add_beam(bm, ci, (-2.35, y_bot, z_base), (-0.58, y_top, z_top), 0.22, 0.22, STEEL_DARK)
        add_beam(bm, ci, (2.35, y_bot, z_base), (0.58, y_top, z_top), 0.22, 0.22, STEEL_DARK)
        # Diagonal X-bracing between main legs
        add_beam(bm, ci, (-1.82, y_bot * 0.86, 2.80), (1.42, y_bot * 0.68, 5.10), 0.09, 0.09, STEEL_MID)
        add_beam(bm, ci, (1.82, y_bot * 0.86, 2.80), (-1.42, y_bot * 0.68, 5.10), 0.09, 0.09, STEEL_MID)
        add_beam(bm, ci, (-1.42, y_bot * 0.68, 5.10), (0.96, y_bot * 0.58, 7.20), 0.08, 0.08, STEEL_MID)
        add_beam(bm, ci, (1.42, y_bot * 0.68, 5.10), (-0.96, y_bot * 0.58, 7.20), 0.08, 0.08, STEEL_MID)
        # Horizontal cross-ties along X
        for z_tie, x_tie, y_tie in [(5.10, 1.42, y_bot * 0.68), (7.20, 0.96, y_bot * 0.58)]:
            add_beam(bm, ci, (-x_tie, y_tie, z_tie), (x_tie, y_tie, z_tie), 0.12, 0.12, STEEL_DARK)

    # Transverse Y-bracing connecting front and back A-frames
    for z_tie, x_tie, y_tie in [(5.10, 1.42, 0.78), (7.20, 0.96, 0.67)]:
        for sx in (-1, 1):
            add_beam(bm, ci, (sx * x_tie, -y_tie, z_tie), (sx * x_tie, y_tie, z_tie), 0.11, 0.11, STEEL_MID)

    # Vertical shaft guide tower rising from roof collar to top platform
    for sx in (-0.48, 0.48):
        for sy in (-0.48, 0.48):
            add_beam(bm, ci, (sx, sy, z_roof + 1.06), (sx, sy, z_top), 0.10, 0.10, STEEL_MID)

    # Top sheave machinery platform (Z: 9.10 to 9.35)
    add_box_z0(bm, ci, 0.0, 0.0, z_top - 0.10, 1.65, 1.55, 0.22, STEEL_DARK)
    # Platform safety railings
    add_box_z0(bm, ci, 0.0, -0.75, z_top + 0.12, 1.65, 0.05, 0.22, STEEL_MID)
    add_box_z0(bm, ci, 0.0, 0.75, z_top + 0.12, 1.65, 0.05, 0.22, STEEL_MID)

    # Twin Winding Wheels (Seilscheiben) at Z = 9.95, mounted in X-Z plane at Y = +-0.36
    z_wheel = 9.95
    r_wheel = 0.86
    for wy in (-0.36, 0.36):
        # Outer steel rim
        add_torus_ring(bm, ci, 0.0, wy, z_wheel, r_wheel, 0.075, 16, STEEL_DARK, axis='Y')
        # Inner reinforcement ring
        add_torus_ring(bm, ci, 0.0, wy, z_wheel, r_wheel * 0.56, 0.035, 12, STEEL_MID, axis='Y')
        # Axle hub
        add_box(bm, ci, 0.0, wy, z_wheel, 0.22, 0.18, 0.22, BRICK_WARM)
        # 8 radial spokes
        for i in range(8):
            ang = (2.0 * math.pi) * (i / 8.0)
            p_end = (r_wheel * math.cos(ang), wy, z_wheel + r_wheel * math.sin(ang))
            add_beam(bm, ci, (0.0, wy, z_wheel), p_end, 0.04, 0.04, STEEL_MID)
        # Vertical hoist cables descending into the shaft hall
        add_beam(bm, ci, (-0.32, wy, z_wheel), (-0.32, wy, z_roof + 1.06), 0.03, 0.03, STEEL_MID)
        add_beam(bm, ci, (0.32, wy, z_wheel), (0.32, wy, z_roof + 1.06), 0.03, 0.03, STEEL_MID)

    # Top maintenance crane / lightning mast reaching Z = 11.00
    add_beam(bm, ci, (-0.52, 0.0, z_top + 0.12), (-0.52, 0.0, 10.65), 0.08, 0.08, STEEL_DARK)
    add_beam(bm, ci, (0.52, 0.0, z_top + 0.12), (0.52, 0.0, 10.65), 0.08, 0.08, STEEL_DARK)
    add_beam(bm, ci, (-0.75, 0.0, 10.65), (0.75, 0.0, 10.65), 0.10, 0.10, STEEL_DARK)
    add_cylinder_z0(bm, ci, 0.0, 0.0, 10.65, 0.035, 0.01, 0.35, 6, STEEL_MID)


# ==============================================================================
# Scene setup, GLB export, and Cycles preview render
# ==============================================================================
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)

material = bpy.data.materials.new('Germany_Architecture')
material.use_nodes = True
material.use_backface_culling = True  # closed solids: single-sided in glTF
nodes = material.node_tree.nodes
shader = nodes.get('Principled BSDF')
shader.inputs['Roughness'].default_value = 0.82
colors = nodes.new('ShaderNodeVertexColor')
colors.layer_name = 'Color'
material.node_tree.links.new(colors.outputs['Color'], shader.inputs['Base Color'])

reichstag = build_object_from_bm('REICHSTAG_DOME', material, build_reichstag)
reichstag['reichstag_sandstone_darkened_v1'] = True  # glTF extras marker of the v4.3.0 colour grade
# The Frauenkirche sandstone is a little rougher than the shared architecture material
sandstone = material.copy()
sandstone.name = 'FRAUENKIRCHE_Sandstone'
sandstone.node_tree.nodes.get('Principled BSDF').inputs['Roughness'].default_value = 0.86
frauenkirche = build_object_from_bm('FRAUENKIRCHE', sandstone, build_frauenkirche)
zollverein = build_object_from_bm('ZOLLVEREIN_TOWER', material, build_zollverein)

# Colour grade of the v4.3.0 monument overhaul, first applied to the exported GLB: script colour
# (glTF linear RGB) -> committed colour. Regenerate it when the palette changes.
COLOR_GRADE = {
    'FRAUENKIRCHE': {
        (0.3419, 0.2705, 0.1559): (0.115, 0.091, 0.058),
        (0.5972, 0.4851, 0.2705): (0.21, 0.165, 0.09),
        (0.7305, 0.624, 0.3916): (0.265, 0.217, 0.132),
        (0.8469, 0.7605, 0.552): (0.323, 0.275, 0.187),
    },
    'REICHSTAG_DOME': {
        (0.4233, 0.3372, 0.2159): (0.179, 0.14, 0.093),
        (0.807, 0.7157, 0.5647): (0.307, 0.272, 0.225),
        (0.8879, 0.8148, 0.6867): (0.336, 0.311, 0.274),
        (0.6724, 0.5583, 0.3864): (0.254, 0.213, 0.156),
    },
}


built = [reichstag, frauenkirche, zollverein]
for obj in built:
    remap_corner_colors(obj, COLOR_GRADE.get(obj.name))
    separate_coplanar_faces(obj)
    obj.select_set(True)

bpy.context.view_layer.objects.active = reichstag
target_glb = ROOT / 'public' / 'models' / 'landmarks' / 'germany_landmarks.glb'
target_glb.parent.mkdir(parents=True, exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=str(target_glb),
    export_format='GLB',
    use_selection=True,
    export_apply=True,
    export_extras=True,
)

manifest = {
    'landmarks': [
        {
            'name': 'REICHSTAG_DOME',
            'triangles': sum(max(1, len(p.vertices) - 2) for p in reichstag.data.polygons),
            'footprint_cells': [5, 3],
            'footprint_world': [10.0, 6.0],
            'height': round(max(v.co.z for v in reichstag.data.vertices), 3),
        },
        {
            'name': 'FRAUENKIRCHE',
            'triangles': sum(max(1, len(p.vertices) - 2) for p in frauenkirche.data.polygons),
            'footprint_cells': [3, 3],
            'footprint_world': [6.0, 6.0],
            'height': round(max(v.co.z for v in frauenkirche.data.vertices), 3),
        },
        {
            'name': 'ZOLLVEREIN_TOWER',
            'triangles': sum(max(1, len(p.vertices) - 2) for p in zollverein.data.polygons),
            'footprint_cells': [3, 2],
            'footprint_world': [6.0, 4.0],
            'height': round(max(v.co.z for v in zollverein.data.vertices), 3),
        },
    ]
}

# Preview only: arrange all 3 landmarks cleanly without overlap
reichstag.location = (-7.0, 1.5, 0.0)
frauenkirche.location = (5.5, 0.5, 0.0)
zollverein.location = (-1.0, -9.5, 0.0)

bpy.ops.mesh.primitive_plane_add(size=100, location=(0, -4.0, -0.02))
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
    ((-14, -18, 28), 7500, 12),
    ((18, -6, 20), 4000, 10),
    ((0, 18, 22), 4500, 12),
]:
    bpy.ops.object.light_add(type='AREA', location=pos)
    lamp = bpy.context.object
    lamp.data.energy = power
    lamp.data.shape = 'DISK'
    lamp.data.size = size
    lamp.rotation_euler = (Vector((0, -3.5, 3)) - lamp.location).to_track_quat('-Z', 'Y').to_euler()

bpy.ops.object.camera_add(location=(24, -34, 27))
camera = bpy.context.object
camera.rotation_euler = (Vector((-0.5, -3.5, 3.8)) - camera.location).to_track_quat('-Z', 'Y').to_euler()
camera.data.type = 'ORTHO'
camera.data.ortho_scale = 26
scene.camera = camera
scene.view_settings.view_transform = 'AgX'
scene.render.filepath = str(OUT / 'germany_landmarks_preview.png')

bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'germany_landmarks.blend'))
bpy.ops.render.render(write_still=True)
(OUT / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
print('GERMANY_LANDMARKS_COMPLETE', json.dumps(manifest))
