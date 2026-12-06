"""Build the Alps & Pyrenees 3D landmark pack (NEUSCHWANSTEIN, HOHENSALZBURG, MONTSERRAT_MONASTERY).

Usage:
  blender --background --factory-startup --python assets/blender/build-alps-landmarks.py -- <absolute assets/blender/landmarks_alps>

Produces:
  - public/models/landmarks/alps_landmarks.glb
  - <OUT>/alps_landmarks.blend
  - <OUT>/alps_landmarks_preview.png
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


# ==============================================================================
# Palettes (linear RGBA)
# ==============================================================================
# Rock & Plinth
ROCK_DARK = hex_col('#5D6166')
ROCK_MID = hex_col('#787D82')
ROCK_LIGHT = hex_col('#93979B')
ROCK_WARM = hex_col('#8A8275')
MOSS_DARK = hex_col('#4E6244')

# Neuschwanstein
LIMESTONE_WHITE = hex_col('#EFECE4')
LIMESTONE_SHADE = hex_col('#DCD6C8')
LIMESTONE_TRIM = hex_col('#F7F5EE')
BRICK_RED = hex_col('#A24535')
BRICK_DARK = hex_col('#823326')
SLATE_BLUE = hex_col('#314A68')
SLATE_BLUE_DARK = hex_col('#243850')
GOLD_ACCENT = hex_col('#D4A642')

# Hohensalzburg
WHITEWASH = hex_col('#ECE7DC')
WHITEWASH_WARM = hex_col('#DCD4C4')
STONE_BASE = hex_col('#B8AFA0')
TERRACOTTA = hex_col('#AE4C34')
TERRACOTTA_DARK = hex_col('#8D3925')
COPPER_GREEN = hex_col('#4D947A')

# Montserrat
CATALAN_STONE = hex_col('#DED2BC')
CATALAN_WARM = hex_col('#CBBBA0')
CATALAN_DARK = hex_col('#A8987E')
ROOF_CLAY = hex_col('#BC593B')
ROOF_CLAY_DARK = hex_col('#984229')

# Shared accents
WINDOW_DARK = hex_col('#202833')
WOOD_DARK = hex_col('#4A3728')
COURTYARD_PAVE = hex_col('#999286')


# ==============================================================================
# BMesh Geometry Helpers
# ==============================================================================
def add_box(bm, color_items, cx, cy, cz, sx, sy, sz, col):
    mat = Matrix.Translation((cx, cy, cz)) @ Matrix.Diagonal((sx, sy, sz, 1.0))
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
    faces = list({f for v in ret['verts'] for f in v.link_faces})
    for f in faces:
        color_items.append((f, col))
    return faces


def add_box_z0(bm, color_items, cx, cy, z0, sx, sy, sz, col):
    return add_box(bm, color_items, cx, cy, z0 + sz * 0.5, sx, sy, sz, col)


def add_prism_taper(bm, color_items, cx, cy, z0, z1, sx0, sy0, sx1, sy1, col):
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
    faces = list({f for v in ret['verts'] for f in v.link_faces})
    for f in faces:
        color_items.append((f, col))
    return faces


def add_gable_roof(bm, color_items, cx, cy, z0, sx, sy, h, axis, col, gable_col=None):
    """Pitched roof with ridge along `axis` ('X' or 'Y')."""
    if gable_col is None:
        gable_col = col
    hx, hy = sx * 0.5, sy * 0.5
    if axis == 'X':
        b0 = bm.verts.new((cx - hx, cy - hy, z0))
        b1 = bm.verts.new((cx + hx, cy - hy, z0))
        b2 = bm.verts.new((cx + hx, cy + hy, z0))
        b3 = bm.verts.new((cx - hx, cy + hy, z0))
        r0 = bm.verts.new((cx - hx, cy, z0 + h))
        r1 = bm.verts.new((cx + hx, cy, z0 + h))
        f_bot = bm.faces.new((b3, b2, b1, b0))
        f_s1 = bm.faces.new((b0, b1, r1, r0))
        f_s2 = bm.faces.new((b2, b3, r0, r1))
        f_g1 = bm.faces.new((b3, b0, r0))
        f_g2 = bm.faces.new((b1, b2, r1))
    else:
        b0 = bm.verts.new((cx - hx, cy - hy, z0))
        b1 = bm.verts.new((cx + hx, cy - hy, z0))
        b2 = bm.verts.new((cx + hx, cy + hy, z0))
        b3 = bm.verts.new((cx - hx, cy + hy, z0))
        r0 = bm.verts.new((cx, cy - hy, z0 + h))
        r1 = bm.verts.new((cx, cy + hy, z0 + h))
        f_bot = bm.faces.new((b3, b2, b1, b0))
        f_s1 = bm.faces.new((b1, b2, r1, r0))
        f_s2 = bm.faces.new((b3, b0, r0, r1))
        f_g1 = bm.faces.new((b0, b1, r0))
        f_g2 = bm.faces.new((b2, b3, r1))
    for f in (f_bot, f_s1, f_s2):
        color_items.append((f, col))
    for f in (f_g1, f_g2):
        color_items.append((f, gable_col))


def add_hip_roof(bm, color_items, cx, cy, z0, sx, sy, h, ridge_len, axis, col):
    """Hipped roof with ridge along `axis` ('X' or 'Y')."""
    hx, hy = sx * 0.5, sy * 0.5
    hr = ridge_len * 0.5
    b = [
        bm.verts.new((cx - hx, cy - hy, z0)),
        bm.verts.new((cx + hx, cy - hy, z0)),
        bm.verts.new((cx + hx, cy + hy, z0)),
        bm.verts.new((cx - hx, cy + hy, z0)),
    ]
    if axis == 'X':
        r0 = bm.verts.new((cx - hr, cy, z0 + h))
        r1 = bm.verts.new((cx + hr, cy, z0 + h))
        faces = [
            bm.faces.new((b[3], b[2], b[1], b[0])),
            bm.faces.new((b[0], b[1], r1, r0)),
            bm.faces.new((b[2], b[3], r0, r1)),
            bm.faces.new((b[1], b[2], r1)),
            bm.faces.new((b[3], b[0], r0)),
        ]
    else:
        r0 = bm.verts.new((cx, cy - hr, z0 + h))
        r1 = bm.verts.new((cx, cy + hr, z0 + h))
        faces = [
            bm.faces.new((b[3], b[2], b[1], b[0])),
            bm.faces.new((b[1], b[2], r1, r0)),
            bm.faces.new((b[3], b[0], r0, r1)),
            bm.faces.new((b[0], b[1], r0)),
            bm.faces.new((b[2], b[3], r1)),
        ]
    for f in faces:
        color_items.append((f, col))
    return faces


def add_dome_z0(bm, color_items, cx, cy, z0, rx, ry, h, segs, rings, col, rib_col=None):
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


def add_window_row(bm, ci, cx, cy, z0, count, spacing, axis, w, h, depth, col=WINDOW_DARK):
    """Add a row of recessed/flush dark window panes along X or Y."""
    start = -0.5 * (count - 1) * spacing
    for i in range(count):
        off = start + i * spacing
        if axis == 'X':
            add_box_z0(bm, ci, cx + off, cy, z0, w, depth, h, col)
        else:
            add_box_z0(bm, ci, cx, cy + off, z0, depth, w, h, col)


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
    indexed_colors = [face_color_map.get(i, LIMESTONE_WHITE) for i in range(len(bm.faces))]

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
# 1. NEUSCHWANSTEIN (5x3 cells = 10.0 x 6.0, height ~10.5)
# ==============================================================================
def build_neuschwanstein(bm, ci):
    # Rocky alpine crag plinth (strictly inside 10.0 x 6.0)
    add_prism_taper(bm, ci, 0.0, 0.0, 0.0, 0.65, 9.76, 5.76, 9.30, 5.20, ROCK_DARK)
    add_prism_taper(bm, ci, -0.15, 0.05, 0.65, 1.35, 9.10, 4.95, 8.65, 4.45, ROCK_MID)
    # Rugged rock buttresses along the cliff edges
    for rx, ry, rsx, rsy, rh in [
        (-3.6, -2.15, 1.8, 0.85, 1.45),
        (-1.0, -2.25, 2.2, 0.80, 1.28),
        (2.4, -2.10, 2.0, 0.90, 1.38),
        (-3.4, 2.10, 2.1, 0.85, 1.40),
        (1.6, 2.15, 2.5, 0.85, 1.30),
        (-4.35, 0.0, 0.9, 2.8, 1.42),
    ]:
        add_prism_taper(bm, ci, rx, ry, 0.0, rh, rsx, rsy, rsx * 0.72, rsy * 0.68, ROCK_LIGHT)
    # Mossy ledge accents
    add_box_z0(bm, ci, -3.5, -2.05, 0.65, 1.2, 0.45, 0.14, MOSS_DARK)
    add_box_z0(bm, ci, 2.2, 2.05, 0.65, 1.6, 0.45, 0.14, MOSS_DARK)

    z_base = 1.35

    # Retaining foundation terrace
    add_box_z0(bm, ci, -0.1, 0.0, z_base, 8.30, 3.85, 0.45, LIMESTONE_SHADE)
    z_court = z_base + 0.45  # 1.80

    # --------------------------------------------------------------------------
    # West / Main Palas (Royal Residence) at X = -2.25, Y = 0.0
    # --------------------------------------------------------------------------
    palas_x = -2.20
    palas_w = 3.55
    palas_d = 2.45
    palas_h = 3.35  # up to 5.15
    add_box_z0(bm, ci, palas_x, 0.0, z_court, palas_w, palas_d, palas_h, LIMESTONE_WHITE)
    # Stone stringcourse & cornice
    add_box_z0(bm, ci, palas_x, 0.0, z_court + 1.65, palas_w + 0.08, palas_d + 0.08, 0.10, LIMESTONE_TRIM)
    add_box_z0(bm, ci, palas_x, 0.0, z_court + palas_h - 0.12, palas_w + 0.12, palas_d + 0.12, 0.14, LIMESTONE_TRIM)

    # Steep slate-blue pitched roof on Palas
    z_palas_eave = z_court + palas_h
    add_gable_roof(bm, ci, palas_x, 0.0, z_palas_eave, palas_w + 0.24, palas_d + 0.24, 1.65, 'X', SLATE_BLUE, LIMESTONE_WHITE)
    # Golden ridge cresting
    add_box_z0(bm, ci, palas_x, 0.0, z_palas_eave + 1.65, palas_w + 0.12, 0.08, 0.10, GOLD_ACCENT)

    # Windows on Palas front (-Y) and back (+Y)
    for wy in (-palas_d * 0.5 - 0.02, palas_d * 0.5 + 0.02):
        add_window_row(bm, ci, palas_x, wy, z_court + 0.45, 5, 0.62, 'X', 0.24, 0.52, 0.05)
        add_window_row(bm, ci, palas_x, wy, z_court + 1.95, 5, 0.62, 'X', 0.26, 0.62, 0.05)
    # West gable balcony & arched windows
    add_box_z0(bm, ci, palas_x - palas_w * 0.5 - 0.12, 0.0, z_court + 1.75, 0.24, 1.35, 0.18, LIMESTONE_TRIM)
    add_window_row(bm, ci, palas_x - palas_w * 0.5 - 0.02, 0.0, z_court + 2.05, 3, 0.40, 'Y', 0.20, 0.60, 0.05)

    # Dormers on Palas roof
    for dx in (-3.1, -2.2, -1.3):
        for dy, sy_off in ((-0.62, -0.10), (0.62, 0.10)):
            add_box_z0(bm, ci, dx, dy, z_palas_eave + 0.35, 0.36, 0.42, 0.48, LIMESTONE_WHITE)
            add_gable_roof(bm, ci, dx, dy + sy_off, z_palas_eave + 0.83, 0.42, 0.50, 0.32, 'Y', SLATE_BLUE_DARK)

    # Bower / Knights' House (Ritterhaus) wing on north (+Y) side
    add_box_z0(bm, ci, 0.25, 1.25, z_court, 2.35, 1.20, 2.65, LIMESTONE_SHADE)
    add_gable_roof(bm, ci, 0.25, 1.25, z_court + 2.65, 2.48, 1.32, 1.10, 'X', SLATE_BLUE, LIMESTONE_SHADE)
    add_window_row(bm, ci, 0.25, 1.87, z_court + 0.60, 3, 0.60, 'X', 0.22, 0.48, 0.05)
    add_window_row(bm, ci, 0.25, 1.87, z_court + 1.55, 3, 0.60, 'X', 0.22, 0.52, 0.05)

    # South curtain wall & courtyard gallery (-Y side)
    add_box_z0(bm, ci, 0.90, -1.35, z_court, 3.20, 0.42, 1.95, LIMESTONE_WHITE)
    add_gable_roof(bm, ci, 0.90, -1.35, z_court + 1.95, 3.28, 0.54, 0.42, 'X', SLATE_BLUE_DARK)
    # Courtyard paving inside
    add_box_z0(bm, ci, 0.90, -0.10, z_court, 3.10, 2.10, 0.08, COURTYARD_PAVE)

    # --------------------------------------------------------------------------
    # Cylindrical Corner Turrets with Conical Slate-Blue Roofs
    # --------------------------------------------------------------------------
    # 1) Tall NW Stair Turret (adjacent to Palas)
    add_cylinder_z0(bm, ci, -3.75, 1.32, z_court, 0.48, 0.46, 4.35, 14, LIMESTONE_WHITE)
    add_cylinder_z0(bm, ci, -3.75, 1.32, z_court + 4.35, 0.54, 0.54, 0.20, 14, LIMESTONE_TRIM)
    add_cylinder_z0(bm, ci, -3.75, 1.32, z_court + 4.55, 0.56, 0.02, 1.65, 14, SLATE_BLUE)
    add_cylinder_z0(bm, ci, -3.75, 1.32, z_court + 6.20, 0.04, 0.01, 0.24, 8, GOLD_ACCENT)

    # 2) SW Slender Corner Turret
    add_cylinder_z0(bm, ci, -3.95, -1.25, z_court, 0.42, 0.40, 3.90, 14, LIMESTONE_WHITE)
    add_cylinder_z0(bm, ci, -3.95, -1.25, z_court + 3.90, 0.48, 0.48, 0.16, 14, LIMESTONE_TRIM)
    add_cylinder_z0(bm, ci, -3.95, -1.25, z_court + 4.06, 0.50, 0.02, 1.45, 14, SLATE_BLUE)

    # 3) Palas East Ridge / Chapel Turret
    add_cylinder_z0(bm, ci, -0.55, -1.18, z_court, 0.40, 0.38, 3.70, 12, LIMESTONE_SHADE)
    add_cylinder_z0(bm, ci, -0.55, -1.18, z_court + 3.70, 0.46, 0.02, 1.35, 12, SLATE_BLUE)

    # --------------------------------------------------------------------------
    # Tall Slender Main Keep Tower (at X = -0.35, Y = 1.05, height ~10.5)
    # --------------------------------------------------------------------------
    kx, ky = -0.35, 1.05
    # Square lower shaft
    add_box_z0(bm, ci, kx, ky, z_court, 1.15, 1.15, 4.10, LIMESTONE_WHITE)
    # Corbelled upper watch-story
    add_box_z0(bm, ci, kx, ky, z_court + 4.10, 1.28, 1.28, 1.45, LIMESTONE_TRIM)
    # Upper octagonal drum
    z_drum = z_court + 5.55  # 7.35
    add_cylinder_z0(bm, ci, kx, ky, z_drum, 0.54, 0.50, 1.05, 8, LIMESTONE_WHITE)
    # Belfry windows
    for off_x, off_y, sx_w, sy_w in [
        (0.0, -0.65, 0.24, 0.06),
        (0.0, 0.65, 0.24, 0.06),
        (-0.65, 0.0, 0.06, 0.24),
        (0.65, 0.0, 0.06, 0.24),
    ]:
        add_box_z0(bm, ci, kx + off_x, ky + off_y, z_court + 4.45, sx_w, sy_w, 0.72, WINDOW_DARK)
    # Tall conical spire reaching ~10.5
    z_spire = z_drum + 1.05  # 8.40
    add_cylinder_z0(bm, ci, kx, ky, z_spire, 0.60, 0.02, 1.85, 12, SLATE_BLUE)
    add_cylinder_z0(bm, ci, kx, ky, z_spire + 1.85, 0.05, 0.01, 0.25, 8, GOLD_ACCENT)

    # --------------------------------------------------------------------------
    # Red-Brick Gatehouse Wing (East end, X = +3.10)
    # --------------------------------------------------------------------------
    gx = 3.05
    add_box_z0(bm, ci, gx, 0.0, z_court, 1.65, 3.15, 2.25, BRICK_RED)
    add_box_z0(bm, ci, gx, 0.0, z_court + 2.25, 1.74, 3.24, 0.14, LIMESTONE_TRIM)
    add_gable_roof(bm, ci, gx, 0.0, z_court + 2.39, 1.82, 3.30, 1.05, 'Y', SLATE_BLUE, BRICK_RED)

    # Twin flanking red-brick gate towers (north & south of gateway)
    for ty in (-1.35, 1.35):
        add_cylinder_z0(bm, ci, gx + 0.55, ty, z_court, 0.52, 0.50, 2.95, 12, BRICK_RED)
        add_cylinder_z0(bm, ci, gx + 0.55, ty, z_court + 2.95, 0.58, 0.58, 0.16, 12, LIMESTONE_TRIM)
        add_cylinder_z0(bm, ci, gx + 0.55, ty, z_court + 3.11, 0.60, 0.02, 1.25, 12, SLATE_BLUE)

    # Arched gateway portal facing east (+X)
    add_box_z0(bm, ci, gx + 0.84, 0.0, z_court + 0.02, 0.12, 0.85, 1.25, WINDOW_DARK)
    add_box_z0(bm, ci, gx + 0.86, 0.0, z_court + 1.27, 0.16, 1.05, 0.16, LIMESTONE_TRIM)
    # Gatehouse windows
    add_window_row(bm, ci, gx + 0.84, 0.0, z_court + 1.62, 3, 0.52, 'Y', 0.22, 0.40, 0.05)


# ==============================================================================
# 2. HOHENSALZBURG (5x3 cells = 10.0 x 6.0, height ~8.0)
# ==============================================================================
def build_hohensalzburg(bm, ci):
    # Hilltop Festungsberg dolomite plinth (strictly inside 10.0 x 6.0)
    add_prism_taper(bm, ci, 0.0, 0.0, 0.0, 0.70, 9.76, 5.76, 9.15, 5.20, ROCK_DARK)
    add_prism_taper(bm, ci, 0.0, 0.0, 0.70, 1.35, 9.15, 5.20, 8.60, 4.70, ROCK_WARM)
    # Cliff outcrops
    for rx, ry, rsx, rsy, rh in [
        (-3.7, -2.05, 1.9, 0.90, 1.30),
        (3.5, -2.00, 2.0, 0.95, 1.32),
        (-3.2, 2.10, 2.2, 0.85, 1.25),
        (2.8, 2.10, 2.4, 0.85, 1.28),
    ]:
        add_prism_taper(bm, ci, rx, ry, 0.0, rh, rsx, rsy, rsx * 0.70, rsy * 0.65, ROCK_MID)

    z_bailey = 1.35

    # Outer battered whitewashed bastion walls enclosing the hilltop
    # Base courtyard slab
    add_box_z0(bm, ci, 0.0, 0.0, z_bailey, 8.20, 4.30, 0.25, COURTYARD_PAVE)

    # Perimeter bastion walls (battered lower stone + whitewashed upper parapet)
    # North (+Y) and South (-Y) curtain walls
    for sy in (-2.05, 2.05):
        add_prism_taper(bm, ci, 0.0, sy, z_bailey, z_bailey + 1.85, 8.35, 0.56, 8.20, 0.42, WHITEWASH)
        add_box_z0(bm, ci, 0.0, sy, z_bailey + 1.85, 8.24, 0.48, 0.14, STONE_BASE)
    # West (-X) and East (+X) curtain walls
    for sx in (-4.05, 4.05):
        add_prism_taper(bm, ci, sx, 0.0, z_bailey, z_bailey + 1.85, 0.56, 4.40, 0.42, 4.25, WHITEWASH)
        add_box_z0(bm, ci, sx, 0.0, z_bailey + 1.85, 0.48, 4.30, 0.14, STONE_BASE)

    # Projecting East polygonal bastion (Kuenburgbastion)
    add_prism_taper(bm, ci, 4.35, -0.45, z_bailey - 0.15, z_bailey + 1.80, 1.05, 2.20, 0.92, 1.95, WHITEWASH_WARM)
    add_box_z0(bm, ci, 4.35, -0.45, z_bailey + 1.80, 0.96, 1.98, 0.14, STONE_BASE)

    # Angled Corner Watch-Bartizans (4 cantilevered corner turrets)
    for bx, by in [(-4.15, -2.15), (4.15, -2.15), (-4.15, 2.15), (4.15, 2.15)]:
        # Corbelled stone support
        add_cylinder_z0(bm, ci, bx, by, z_bailey + 0.95, 0.18, 0.44, 0.70, 8, STONE_BASE)
        # Bartizan drum
        add_cylinder_z0(bm, ci, bx, by, z_bailey + 1.65, 0.44, 0.44, 0.95, 8, WHITEWASH)
        # Loophole slits
        add_box_z0(bm, ci, bx, by - 0.43, z_bailey + 2.00, 0.10, 0.06, 0.28, WINDOW_DARK)
        add_box_z0(bm, ci, bx, by + 0.43, z_bailey + 2.00, 0.10, 0.06, 0.28, WINDOW_DARK)
        # Conical terracotta roof
        add_cylinder_z0(bm, ci, bx, by, z_bailey + 2.60, 0.52, 0.02, 0.95, 8, TERRACOTTA)

    # --------------------------------------------------------------------------
    # Hoher Stock (Central High Keep) at X = -0.55, Y = 0.15, height ~8.0
    # --------------------------------------------------------------------------
    hx, hy = -0.55, 0.15
    z_keep = z_bailey + 0.25  # 1.60
    keep_h = 4.55  # up to 6.15
    add_box_z0(bm, ci, hx, hy, z_keep, 3.25, 2.15, keep_h, WHITEWASH)
    # Stone quoins / cornice
    add_box_z0(bm, ci, hx, hy, z_keep + keep_h - 0.12, 3.36, 2.26, 0.14, STONE_BASE)
    # Windows in 3 tiers on Hoher Stock
    for wz in (1.10, 2.35, 3.55):
        add_window_row(bm, ci, hx, hy - 1.09, z_keep + wz, 4, 0.68, 'X', 0.24, 0.44, 0.05)
        add_window_row(bm, ci, hx, hy + 1.09, z_keep + wz, 4, 0.68, 'X', 0.24, 0.44, 0.05)
        add_window_row(bm, ci, hx - 1.64, hy, z_keep + wz, 2, 0.78, 'Y', 0.24, 0.44, 0.05)
        add_window_row(bm, ci, hx + 1.64, hy, z_keep + wz, 2, 0.78, 'Y', 0.24, 0.44, 0.05)

    # Steep terracotta hipped roof on Hoher Stock reaching ~8.0
    add_hip_roof(bm, ci, hx, hy, z_keep + keep_h, 3.45, 2.35, 1.85, 1.55, 'X', TERRACOTTA)
    # Roof ridge & small dormers
    add_box_z0(bm, ci, hx, hy, z_keep + keep_h + 1.82, 1.60, 0.10, 0.12, TERRACOTTA_DARK)
    for dx in (hx - 0.65, hx + 0.65):
        add_box_z0(bm, ci, dx, hy - 0.68, z_keep + keep_h + 0.35, 0.32, 0.35, 0.36, WHITEWASH_WARM)
        add_gable_roof(bm, ci, dx, hy - 0.72, z_keep + keep_h + 0.71, 0.38, 0.42, 0.26, 'Y', TERRACOTTA_DARK)

    # --------------------------------------------------------------------------
    # Reckturm / Bell & Watch Tower on West side (X = -2.75, Y = -0.65)
    # --------------------------------------------------------------------------
    add_box_z0(bm, ci, -2.75, -0.65, z_keep, 1.10, 1.10, 3.85, WHITEWASH_WARM)
    add_hip_roof(bm, ci, -2.75, -0.65, z_keep + 3.85, 1.24, 1.24, 1.25, 0.10, 'X', TERRACOTTA)

    # --------------------------------------------------------------------------
    # Courtyard Barracks & St. George's Church Wing (East side, X = +2.10)
    # --------------------------------------------------------------------------
    # South barracks wing
    add_box_z0(bm, ci, 2.05, -1.15, z_keep, 2.40, 1.15, 2.25, WHITEWASH_WARM)
    add_gable_roof(bm, ci, 2.05, -1.15, z_keep + 2.25, 2.50, 1.28, 0.90, 'X', TERRACOTTA, WHITEWASH_WARM)
    add_window_row(bm, ci, 2.05, -1.74, z_keep + 0.95, 3, 0.62, 'X', 0.22, 0.38, 0.05)

    # St. George's Chapel & Bell Turret (North-East bailey)
    add_box_z0(bm, ci, 2.25, 1.05, z_keep, 2.15, 1.15, 2.45, WHITEWASH)
    add_gable_roof(bm, ci, 2.25, 1.05, z_keep + 2.45, 2.25, 1.26, 0.85, 'X', TERRACOTTA_DARK, WHITEWASH)
    # Chapel bell turret with patinated copper onion dome
    add_cylinder_z0(bm, ci, 2.95, 1.05, z_keep + 3.05, 0.30, 0.28, 0.85, 10, WHITEWASH)
    add_dome_z0(bm, ci, 2.95, 1.05, z_keep + 3.90, 0.34, 0.34, 0.52, 10, 4, COPPER_GREEN)
    add_cylinder_z0(bm, ci, 2.95, 1.05, z_keep + 4.42, 0.03, 0.01, 0.24, 6, GOLD_ACCENT)


# ==============================================================================
# 3. MONTSERRAT_MONASTERY (5x2 cells = 10.0 x 4.0, height ~6.5)
# ==============================================================================
def build_montserrat(bm, ci):
    # Dramatic sawtooth mountain ledge plinth (strictly inside 10.0 x 4.0)
    add_prism_taper(bm, ci, 0.0, 0.0, 0.0, 0.70, 9.76, 3.76, 9.35, 3.40, ROCK_DARK)
    add_prism_taper(bm, ci, 0.0, 0.10, 0.70, 1.35, 9.30, 3.30, 8.90, 2.95, ROCK_WARM)

    # Characteristic Montserrat conglomerate rock fingers / buttresses along back (+Y) and ends
    for rx, ry, rsx, rsy, rh in [
        (-4.15, 0.55, 1.10, 1.85, 2.35),
        (-3.20, 1.25, 1.25, 0.95, 2.85),
        (3.45, 1.20, 1.35, 0.95, 2.65),
        (4.20, 0.45, 1.05, 1.75, 2.20),
        (-2.60, -1.45, 1.65, 0.75, 1.25),
        (2.50, -1.45, 1.75, 0.75, 1.25),
    ]:
        add_prism_taper(bm, ci, rx, ry, 0.0, rh, rsx, rsy, rsx * 0.60, rsy * 0.60, ROCK_LIGHT)

    z_terrace = 1.35

    # Retaining arcade wall along front cliff edge (-Y)
    add_box_z0(bm, ci, 0.0, -0.10, z_terrace, 8.40, 2.55, 0.35, CATALAN_DARK)
    z_floor = z_terrace + 0.35  # 1.70

    # --------------------------------------------------------------------------
    # Terraced Limestone Monastery Wings (West & East)
    # --------------------------------------------------------------------------
    # West Monastery Wing (X = -2.45)
    add_box_z0(bm, ci, -2.45, 0.15, z_floor, 3.20, 2.05, 2.20, CATALAN_STONE)
    add_gable_roof(bm, ci, -2.45, 0.15, z_floor + 2.20, 3.32, 2.18, 0.78, 'X', ROOF_CLAY, CATALAN_STONE)
    # Upper terrace windows
    add_window_row(bm, ci, -2.45, -0.89, z_floor + 1.45, 5, 0.54, 'X', 0.22, 0.42, 0.05)
    add_window_row(bm, ci, -2.45, 1.19, z_floor + 1.30, 5, 0.54, 'X', 0.22, 0.42, 0.05)

    # East Monastery Wing (X = +2.45)
    add_box_z0(bm, ci, 2.45, 0.15, z_floor, 3.20, 2.05, 2.20, CATALAN_STONE)
    add_gable_roof(bm, ci, 2.45, 0.15, z_floor + 2.20, 3.32, 2.18, 0.78, 'X', ROOF_CLAY, CATALAN_STONE)
    add_window_row(bm, ci, 2.45, -0.89, z_floor + 1.45, 5, 0.54, 'X', 0.22, 0.42, 0.05)
    add_window_row(bm, ci, 2.45, 1.19, z_floor + 1.30, 5, 0.44, 'X', 0.22, 0.42, 0.05)

    # --------------------------------------------------------------------------
    # Arched Cloister Arcade along the front (-Y) of both wings
    # --------------------------------------------------------------------------
    for wing_x in (-2.45, 2.45):
        # Dark recessed cloister gallery behind pillars
        add_box_z0(bm, ci, wing_x, -0.86, z_floor, 2.85, 0.18, 1.10, WINDOW_DARK)
        # Cloister piers
        for i in range(6):
            px = wing_x - 1.35 + i * 0.54
            add_box_z0(bm, ci, px, -0.96, z_floor, 0.14, 0.18, 1.12, CATALAN_WARM)
        # Arcade spandrel beam & lean-to terracotta roof
        add_box_z0(bm, ci, wing_x, -0.96, z_floor + 1.02, 2.95, 0.22, 0.16, CATALAN_WARM)
        add_prism_taper(bm, ci, wing_x, -0.98, z_floor + 1.18, z_floor + 1.40, 2.98, 0.34, 2.98, 0.10, ROOF_CLAY_DARK)

    # --------------------------------------------------------------------------
    # Central Basilica & Ornate Facade with Bell Gable (Espadanya)
    # --------------------------------------------------------------------------
    # Basilica nave body
    add_box_z0(bm, ci, 0.0, 0.10, z_floor, 2.05, 2.45, 2.95, CATALAN_WARM)
    add_gable_roof(bm, ci, 0.0, 0.10, z_floor + 2.95, 2.18, 2.55, 0.95, 'Y', ROOF_CLAY, CATALAN_WARM)

    # Front Basilica Facade (-Y = -1.16)
    fy = -1.14
    add_box_z0(bm, ci, 0.0, fy, z_floor, 1.85, 0.26, 3.15, CATALAN_STONE)
    # Arched main portal
    add_box_z0(bm, ci, 0.0, fy - 0.10, z_floor + 0.05, 0.62, 0.12, 1.10, WOOD_DARK)
    add_box_z0(bm, ci, 0.0, fy - 0.12, z_floor + 1.15, 0.80, 0.14, 0.14, CATALAN_DARK)
    # Rose window above portal
    add_box_z0(bm, ci, 0.0, fy - 0.13, z_floor + 1.85, 0.48, 0.08, 0.48, WINDOW_DARK)
    add_box_z0(bm, ci, 0.0, fy - 0.11, z_floor + 1.80, 0.58, 0.08, 0.58, CATALAN_DARK)

    # Bell Gable (Espadanya) rising above the Basilica facade up to ~6.5
    z_gable = z_floor + 3.15  # 4.85
    add_prism_taper(bm, ci, 0.0, fy, z_gable, z_gable + 0.65, 1.75, 0.26, 1.25, 0.26, CATALAN_STONE)
    # Twin bell arches
    for bx in (-0.34, 0.34):
        add_box_z0(bm, ci, bx, fy, z_gable + 0.65, 0.18, 0.24, 0.62, CATALAN_STONE)
    add_box_z0(bm, ci, 0.0, fy, z_gable + 0.65, 0.18, 0.24, 0.62, CATALAN_STONE)
    # Dark bell openings
    for bx in (-0.17, 0.17):
        add_box_z0(bm, ci, bx, fy, z_gable + 0.70, 0.16, 0.26, 0.46, WINDOW_DARK)
    # Bell gable cap & cross finial reaching ~6.5
    add_box_z0(bm, ci, 0.0, fy, z_gable + 1.27, 0.96, 0.28, 0.14, ROOF_CLAY_DARK)
    add_box_z0(bm, ci, 0.0, fy, z_gable + 1.41, 0.06, 0.06, 0.24, GOLD_ACCENT)
    add_box_z0(bm, ci, 0.0, fy, z_gable + 1.53, 0.18, 0.06, 0.05, GOLD_ACCENT)


# ==============================================================================
# Scene setup, GLB export, and Cycles preview render
# ==============================================================================
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)

material = bpy.data.materials.new('Alps_Architecture')
material.use_nodes = True
nodes = material.node_tree.nodes
shader = nodes.get('Principled BSDF')
shader.inputs['Roughness'].default_value = 0.86
colors = nodes.new('ShaderNodeVertexColor')
colors.layer_name = 'Color'
material.node_tree.links.new(colors.outputs['Color'], shader.inputs['Base Color'])

neuschwanstein = build_object_from_bm('NEUSCHWANSTEIN', material, build_neuschwanstein)
hohensalzburg = build_object_from_bm('HOHENSALZBURG', material, build_hohensalzburg)
montserrat = build_object_from_bm('MONTSERRAT_MONASTERY', material, build_montserrat)

built = [neuschwanstein, hohensalzburg, montserrat]
for obj in built:
    obj.select_set(True)

bpy.context.view_layer.objects.active = neuschwanstein
target_glb = ROOT / 'public' / 'models' / 'landmarks' / 'alps_landmarks.glb'
target_glb.parent.mkdir(parents=True, exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=str(target_glb),
    export_format='GLB',
    use_selection=True,
    export_apply=True,
)


def measure_obj(obj, cells):
    xs = [v.co.x for v in obj.data.vertices]
    ys = [v.co.y for v in obj.data.vertices]
    zs = [v.co.z for v in obj.data.vertices]
    return {
        'name': obj.name,
        'triangles': sum(max(1, len(p.vertices) - 2) for p in obj.data.polygons),
        'footprint_cells': list(cells),
        'footprint_world': [cells[0] * 2.0, cells[1] * 2.0],
        'bounds_world': {
            'x': [round(min(xs), 3), round(max(xs), 3)],
            'y': [round(min(ys), 3), round(max(ys), 3)],
            'z': [round(min(zs), 3), round(max(zs), 3)],
        },
        'height': round(max(zs), 3),
    }


manifest = {
    'landmarks': [
        measure_obj(neuschwanstein, (5, 3)),
        measure_obj(hohensalzburg, (5, 3)),
        measure_obj(montserrat, (5, 2)),
    ]
}

# Preview only: arrange all 3 landmarks so each is clearly visible in the ortho render
neuschwanstein.location = (-11.5, 0.0, 0.0)
hohensalzburg.location = (0.0, 0.0, 0.0)
montserrat.location = (11.5, 0.0, 0.0)

bpy.ops.mesh.primitive_plane_add(size=100, location=(0, 0, -0.02))
ground = bpy.context.object
floor = bpy.data.materials.new('Preview_Ground')
floor.diffuse_color = (0.10, 0.13, 0.09, 1.0)
ground.data.materials.append(floor)

scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 24
scene.cycles.use_denoising = True
scene.render.resolution_x = 1800
scene.render.resolution_y = 950
scene.render.resolution_percentage = 100
scene.world.color = (0.22, 0.25, 0.32)

for pos, power, size in [
    ((-14, -18, 28), 8500, 14),
    ((18, -6, 20), 4200, 12),
    ((0, 20, 22), 5200, 14),
]:
    bpy.ops.object.light_add(type='AREA', location=pos)
    lamp = bpy.context.object
    lamp.data.energy = power
    lamp.data.shape = 'DISK'
    lamp.data.size = size
    lamp.rotation_euler = (Vector((0, 0, 3)) - lamp.location).to_track_quat('-Z', 'Y').to_euler()

bpy.ops.object.camera_add(location=(16, -34, 24))
camera = bpy.context.object
camera.rotation_euler = (Vector((0, 0, 3.2)) - camera.location).to_track_quat('-Z', 'Y').to_euler()
camera.data.type = 'ORTHO'
camera.data.ortho_scale = 34
scene.camera = camera
scene.view_settings.view_transform = 'AgX'
scene.render.filepath = str(OUT / 'alps_landmarks_preview.png')

bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'alps_landmarks.blend'))
bpy.ops.render.render(write_still=True)
(OUT / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
print('ALPS_LANDMARKS_COMPLETE', json.dumps(manifest))
