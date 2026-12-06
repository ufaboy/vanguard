"""Build the Vienna 3D landmark pack (HOFBURG_PALACE and ST_STEPHENS_CATHEDRAL modelled
here; MICHAELERTRAKT, BURGTOR and HELDENPLATZ_STATUE imported from the build-time
geometry module assets/blender/vienna-landmark-geometry.mjs).

Usage:
  blender --background --factory-startup --python assets/blender/build-vienna-landmarks.py -- <absolute assets/blender/landmarks_vienna>

Produces:
  - public/models/landmarks/vienna_landmarks.glb
  - <OUT>/vienna_landmarks.blend
  - <OUT>/vienna_landmarks_preview.png
  - <OUT>/manifest.json
"""

import json
import math
from pathlib import Path
import subprocess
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


# Shared palettes (linear RGBA)
STONE_CREAM = hex_col('#E6DAC3')
STONE_WARM = hex_col('#D5C6AA')
STONE_TRIM = hex_col('#EFE6D5')
STONE_RUSTIC = hex_col('#BFB095')
STONE_DARK = hex_col('#9E9078')
GOTHIC_STONE = hex_col('#D4C9B4')
GOTHIC_DARK = hex_col('#A89D89')
GOTHIC_LIGHT = hex_col('#E5DDD0')
SLATE_ROOF = hex_col('#3B424A')
WINDOW_DARK = hex_col('#242D38')
WINDOW_STAINED = hex_col('#2D3F52')
COPPER_GREEN = hex_col('#4D947A')
COPPER_DARK = hex_col('#38725D')
COPPER_LIGHT = hex_col('#67AD93')
GOLD_ACCENT = hex_col('#D4A642')

# Stephansdom chevron roof palette
ROOF_GREEN = hex_col('#24543E')
ROOF_GOLD = hex_col('#C89838')
ROOF_RED = hex_col('#9B4232')
ROOF_CREAM = hex_col('#D9CEB8')
ROOF_SLATE = hex_col('#2F363B')


def set_faces_color(faces, col):
    return [(f, col) for f in faces]


def add_box(bm, color_items, cx, cy, cz, sx, sy, sz, col):
    """Add an axis-aligned box centered at (cx, cy) with base at cz (or centered? Here cz is center)."""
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

    # Bottom cap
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


def finalize_bmesh_object(name, bm, color_items, material):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name + '_Mesh')
    bm.to_mesh(mesh)
    bm.free()

    attr = mesh.color_attributes.new(name='Color', type='FLOAT_COLOR', domain='CORNER')
    face_colors = [STONE_CREAM] * len(mesh.polygons)
    # Build mapping from polygon index via order (faces created in bmesh preserve index order)
    for f_idx, (_, col) in enumerate(color_items):
        if f_idx < len(face_colors):
            face_colors[f_idx] = col

    # Safer: assign via polygon loop indices; note color_items might have duplicates or gaps if not careful,
    # so let's map by face index using bm before freeing? Actually we already freed bm.
    # Let's check: every face was appended once? Wait: add_box appends each face once.
    # Better yet, store color in a bmesh int/float layer or assign per-face index before bm.free()!
    mesh.materials.append(material)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    return obj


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
    # Store face index colors before converting
    indexed_colors = [face_color_map.get(i, STONE_CREAM) for i in range(len(bm.faces))]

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
# 1. HOFBURG_PALACE (6x2 cells = 12.0 x 4.0, height ~6.5)
# ==============================================================================
def build_hofburg(bm, ci):
    # Stepped granite/sandstone plinth (fits comfortably inside 12.0 x 4.0)
    add_box_z0(bm, ci, 0.0, 0.0, 0.0, 11.76, 3.76, 0.22, STONE_DARK)
    add_box_z0(bm, ci, 0.0, 0.0, 0.22, 11.56, 3.56, 0.14, STONE_RUSTIC)

    z_ground = 0.36
    h_ground = 1.48  # up to 1.84
    z_piano = z_ground + h_ground
    h_piano = 2.18   # up to 4.02
    z_cornice = z_piano + h_piano

    # Main palace core body
    add_box_z0(bm, ci, 0.0, 0.0, z_ground, 11.2, 2.75, h_ground, STONE_RUSTIC)
    add_box_z0(bm, ci, 0.0, 0.0, z_piano, 11.2, 2.75, h_piano, STONE_CREAM)

    # Central projecting avant-corps (Michaelertrakt-style stepped/curved bay)
    add_box_z0(bm, ci, 0.0, 0.0, z_ground, 3.6, 3.35, h_ground, STONE_RUSTIC)
    add_box_z0(bm, ci, 0.0, 0.0, z_piano, 3.6, 3.35, h_piano, STONE_WARM)

    # Central curved-feel semi-octagonal portico projection on both front (-Y) and back (+Y)
    add_box_z0(bm, ci, 0.0, 0.0, z_ground, 2.4, 3.62, h_ground, STONE_RUSTIC)
    add_box_z0(bm, ci, 0.0, 0.0, z_piano, 2.4, 3.58, h_piano, STONE_CREAM)

    # End pavilions (left & right)
    for sx in (-4.85, 4.85):
        add_box_z0(bm, ci, sx, 0.0, z_ground, 1.85, 3.25, h_ground, STONE_RUSTIC)
        add_box_z0(bm, ci, sx, 0.0, z_piano, 1.85, 3.25, h_piano, STONE_WARM)

    # Ground-floor rusticated arcade piers & recessed dark arches (front & back)
    arcade_xs = [-5.4, -4.3, -3.55, -2.8, -2.05, -1.05, -0.35, 0.35, 1.05, 2.05, 2.8, 3.55, 4.3, 5.4]
    for side in (-1, 1):
        # Continuous dark arcade backing strip on main wings and central bay
        add_box_z0(bm, ci, 0.0, side * 1.40, z_ground + 0.06, 10.6, 0.08, h_ground - 0.32, WINDOW_DARK)
        add_box_z0(bm, ci, 0.0, side * 1.80, z_ground + 0.06, 2.0, 0.08, h_ground - 0.24, WINDOW_DARK)
        for ax in arcade_xs:
            # Determine Y projection based on bay
            if abs(ax) < 1.2:
                ay = side * 1.81
            elif abs(ax) < 1.9 or abs(ax) > 4.0:
                ay = side * 1.66
            else:
                ay = side * 1.41
            add_box_z0(bm, ci, ax, ay, z_ground, 0.26, 0.16, h_ground, STONE_RUSTIC)

    # Stringcourse belt between ground floor and piano nobile
    add_box_z0(bm, ci, 0.0, 0.0, z_piano - 0.08, 11.4, 2.92, 0.14, STONE_TRIM)
    add_box_z0(bm, ci, 0.0, 0.0, z_piano - 0.08, 3.76, 3.50, 0.14, STONE_TRIM)
    add_box_z0(bm, ci, 0.0, 0.0, z_piano - 0.08, 2.56, 3.72, 0.14, STONE_TRIM)
    for sx in (-4.85, 4.85):
        add_box_z0(bm, ci, sx, 0.0, z_piano - 0.08, 2.00, 3.40, 0.14, STONE_TRIM)

    # Monumental Corinthian/Doric pilasters & piano nobile windows (front & back)
    win_xs = [-5.15, -4.55, -3.5, -2.9, -2.3, -1.5, -0.75, 0.0, 0.75, 1.5, 2.3, 2.9, 3.5, 4.55, 5.15]
    pilaster_xs = [-5.65, -4.85, -4.05, -3.2, -2.6, -1.85, -1.12, -0.38, 0.38, 1.12, 1.85, 2.6, 3.2, 4.05, 4.85, 5.65]
    for side in (-1, 1):
        for wx in win_xs:
            if abs(wx) < 1.15:
                wy = side * 1.80
            elif abs(wx) < 1.85 or abs(wx) > 4.0:
                wy = side * 1.64
            else:
                wy = side * 1.39
            # Tall piano nobile window + upper mezzanine window
            add_box_z0(bm, ci, wx, wy, z_piano + 0.24, 0.34, 0.08, 1.02, WINDOW_DARK)
            add_box_z0(bm, ci, wx, wy, z_piano + 1.48, 0.32, 0.08, 0.42, WINDOW_DARK)
            # Window pediment/lintel cap
            add_box_z0(bm, ci, wx, wy + side * 0.03, z_piano + 1.26, 0.44, 0.09, 0.08, STONE_TRIM)

        for px in pilaster_xs:
            if abs(px) < 1.15:
                py = side * 1.84
            elif abs(px) < 1.9 or abs(px) > 4.0:
                py = side * 1.68
            else:
                py = side * 1.43
            # Pilaster shaft + base + capital
            add_box_z0(bm, ci, px, py, z_piano + 0.08, 0.16, 0.14, h_piano - 0.16, STONE_TRIM)
            add_box_z0(bm, ci, px, py, z_piano + 0.04, 0.22, 0.18, 0.10, STONE_TRIM)
            add_box_z0(bm, ci, px, py, z_cornice - 0.16, 0.23, 0.18, 0.12, STONE_TRIM)

    # End facade windows (east +X and west -X)
    for ex in (-5.78, 5.78):
        for wy in (-0.85, 0.0, 0.85):
            add_box_z0(bm, ci, ex, wy, z_ground + 0.15, 0.08, 0.36, 1.05, WINDOW_DARK)
            add_box_z0(bm, ci, ex, wy, z_piano + 0.24, 0.08, 0.36, 1.02, WINDOW_DARK)
            add_box_z0(bm, ci, ex, wy, z_piano + 1.48, 0.08, 0.32, 0.42, WINDOW_DARK)

    # Main projecting cornice
    add_box_z0(bm, ci, 0.0, 0.0, z_cornice, 11.55, 3.04, 0.16, STONE_TRIM)
    add_box_z0(bm, ci, 0.0, 0.0, z_cornice, 3.85, 3.60, 0.16, STONE_TRIM)
    add_box_z0(bm, ci, 0.0, 0.0, z_cornice, 2.66, 3.82, 0.16, STONE_TRIM)
    for sx in (-4.85, 4.85):
        add_box_z0(bm, ci, sx, 0.0, z_cornice, 2.08, 3.50, 0.16, STONE_TRIM)

    z_bal = z_cornice + 0.16
    # Rooftop balustrade (posts + top rail along perimeter)
    add_box_z0(bm, ci, 0.0, -1.46, z_bal + 0.20, 11.2, 0.10, 0.08, STONE_TRIM)
    add_box_z0(bm, ci, 0.0, 1.46, z_bal + 0.20, 11.2, 0.10, 0.08, STONE_TRIM)
    for bx in [x * 0.55 for x in range(-10, 11)]:
        for by in (-1.46, 1.46):
            add_box_z0(bm, ci, bx, by, z_bal, 0.10, 0.10, 0.22, STONE_TRIM)

    # Central neoclassical pediment on front & back portico
    for side in (-1, 1):
        add_gable_pediment(bm, ci, 0.0, side * 1.72, z_bal, 2.55, 0.36, 0.72, 'Y', STONE_TRIM)

    # Mansard roofs over left & right wings
    z_roof = z_bal
    for wx in (-3.05, 3.05):
        add_prism_taper(bm, ci, wx, 0.0, z_roof, z_roof + 0.88, 2.35, 2.68, 1.95, 1.80, SLATE_ROOF)
        add_box_z0(bm, ci, wx, 0.0, z_roof + 0.88, 1.98, 1.84, 0.06, COPPER_GREEN)
        # Dormer windows along mansard
        for dx in (-0.65, 0.0, 0.65):
            for side in (-1, 1):
                add_box_z0(bm, ci, wx + dx, side * 1.12, z_roof + 0.18, 0.26, 0.22, 0.42, STONE_CREAM)
                add_box_z0(bm, ci, wx + dx, side * 1.24, z_roof + 0.24, 0.14, 0.04, 0.26, WINDOW_DARK)

    # End pavilion mansard bases + patinated copper-green domes
    for sx in (-4.85, 4.85):
        add_prism_taper(bm, ci, sx, 0.0, z_roof, z_roof + 0.55, 1.82, 3.12, 1.45, 2.35, SLATE_ROOF)
        add_dome_z0(bm, ci, sx, 0.0, z_roof + 0.55, 0.68, 0.92, 0.78, 12, 5, COPPER_GREEN, COPPER_DARK)
        add_cylinder_z0(bm, ci, sx, 0.0, z_roof + 1.30, 0.14, 0.10, 0.22, 8, COPPER_LIGHT)
        add_cylinder_z0(bm, ci, sx, 0.0, z_roof + 1.52, 0.05, 0.01, 0.24, 6, GOLD_ACCENT)

    # Central Imperial Dome (drum + copper-green ribbed cupola + lantern + finial to ~6.5)
    add_box_z0(bm, ci, 0.0, 0.0, z_roof, 3.40, 3.10, 0.35, STONE_WARM)
    add_cylinder_z0(bm, ci, 0.0, 0.0, z_roof + 0.35, 1.32, 1.26, 0.65, 16, STONE_CREAM)
    # Clerestory dark windows around central drum
    for i in range(8):
        ang = i * (math.pi / 4.0)
        wx = math.cos(ang) * 1.26
        wy = math.sin(ang) * 1.26
        add_box_z0(bm, ci, wx, wy, z_roof + 0.48, 0.22, 0.22, 0.38, WINDOW_DARK)
    add_cylinder_z0(bm, ci, 0.0, 0.0, z_roof + 1.00, 1.36, 1.36, 0.10, 16, STONE_TRIM)
    add_dome_z0(bm, ci, 0.0, 0.0, z_roof + 1.10, 1.22, 1.22, 0.95, 16, 6, COPPER_GREEN, COPPER_DARK)
    # Lantern & golden imperial finial
    add_cylinder_z0(bm, ci, 0.0, 0.0, z_roof + 2.02, 0.26, 0.22, 0.30, 10, STONE_TRIM)
    add_dome_z0(bm, ci, 0.0, 0.0, z_roof + 2.30, 0.24, 0.24, 0.20, 10, 4, COPPER_LIGHT)
    add_cylinder_z0(bm, ci, 0.0, 0.0, z_roof + 2.48, 0.06, 0.01, 0.26, 8, GOLD_ACCENT)


# ==============================================================================
# 2. ST_STEPHENS_CATHEDRAL (4x2 cells = 8.0 x 4.0, height ~12.0)
# ==============================================================================
def add_chevron_pitched_roof(bm, ci, x0, x1, y_half, z_eave, z_ridge, nx, ns):
    """Build the iconic Stephansdom steeply pitched chevron/diamond-patterned tile roof."""
    dx = (x1 - x0) / nx
    for side in (-1, 1):
        # Build grid of vertices for one roof slope
        grid = []
        for ix in range(nx + 1):
            x = x0 + ix * dx
            col_verts = []
            for iseg in range(ns + 1):
                t = iseg / ns
                y = side * y_half * (1.0 - t)
                z = z_eave + (z_ridge - z_eave) * t
                col_verts.append(bm.verts.new((x, y, z)))
            grid.append(col_verts)

        for ix in range(nx):
            for iseg in range(ns):
                v00 = grid[ix][iseg]
                v10 = grid[ix + 1][iseg]
                v11 = grid[ix + 1][iseg + 1]
                v01 = grid[ix][iseg + 1]
                if side < 0:
                    f = bm.faces.new((v00, v10, v11, v01))
                else:
                    f = bm.faces.new((v10, v00, v01, v11))

                # Iconic Stephansdom diamond / chevron pattern
                d1 = (ix + iseg) % 4
                d2 = (ix - iseg) % 4
                if d1 == 0 or d2 == 0:
                    col = ROOF_GOLD if (ix + iseg) % 2 == 0 else ROOF_RED
                elif d1 == 2 or d2 == 2:
                    col = ROOF_CREAM if (iseg % 2 == 0) else ROOF_SLATE
                else:
                    col = ROOF_GREEN
                ci.append((f, col))

    # Gable triangles at west (x0) and east (x1)
    for gx, flip in ((x0, True), (x1, False)):
        va = bm.verts.new((gx, -y_half, z_eave))
        vb = bm.verts.new((gx, y_half, z_eave))
        vc = bm.verts.new((gx, 0.0, z_ridge))
        f = bm.faces.new((vb, va, vc) if flip else (va, vb, vc))
        ci.append((f, GOTHIC_STONE))


def build_stephansdom(bm, ci):
    # Limestone foundation plinth (inside 8.0 x 4.0)
    add_box_z0(bm, ci, 0.0, 0.0, 0.0, 7.80, 3.76, 0.24, GOTHIC_DARK)

    # Main Gothic nave (X: -3.55 to +2.45, length 6.0, width 2.2)
    z_base = 0.24
    h_nave = 2.65
    z_eave = z_base + h_nave  # 2.89
    add_box_z0(bm, ci, -0.55, 0.0, z_base, 6.00, 2.10, h_nave, GOTHIC_STONE)

    # Polygonal East Choir / Apse (X: +2.45 to +3.75)
    add_prism_taper(bm, ci, 3.05, 0.0, z_base, z_base + h_nave, 1.35, 1.85, 1.35, 1.45, GOTHIC_STONE)
    add_prism_taper(bm, ci, 3.05, 0.0, z_eave, z_eave + 1.85, 1.35, 1.45, 0.15, 0.15, ROOF_SLATE)

    # Westwork / Giant's Door (Riesentor) facade + twin Heidentürme (Heathen Towers)
    add_box_z0(bm, ci, -3.55, 0.0, z_base, 0.55, 2.30, h_nave + 0.45, GOTHIC_LIGHT)
    # Recessed pointed portal & rose window on west face
    add_box_z0(bm, ci, -3.83, 0.0, z_base + 0.05, 0.08, 0.62, 1.15, WINDOW_DARK)
    add_box_z0(bm, ci, -3.83, 0.0, z_base + 1.55, 0.08, 0.54, 0.72, WINDOW_STAINED)
    for hy in (-0.95, 0.95):
        add_box_z0(bm, ci, -3.45, hy, z_base, 0.68, 0.68, 3.85, GOTHIC_STONE)
        add_prism_taper(bm, ci, -3.45, hy, z_base + 3.85, z_base + 4.95, 0.62, 0.62, 0.04, 0.04, SLATE_ROOF)

    # Gothic nave buttresses & stained-glass lancet windows along north & south walls
    buttress_xs = [-2.75, -1.95, -0.55, 0.35, 1.25, 2.15]
    win_xs = [-2.35, -1.50, -0.10, 0.80, 1.70]
    for side in (-1, 1):
        for bx in buttress_xs:
            # Stepped buttress pier + pinnacle
            add_box_z0(bm, ci, bx, side * 1.14, z_base, 0.24, 0.30, 1.85, GOTHIC_DARK)
            add_box_z0(bm, ci, bx, side * 1.10, z_base + 1.85, 0.20, 0.22, 0.90, GOTHIC_STONE)
            add_prism_taper(bm, ci, bx, side * 1.08, z_base + 2.75, z_base + 3.35, 0.18, 0.18, 0.02, 0.02, GOTHIC_LIGHT)
        for wx in win_xs:
            add_box_z0(bm, ci, wx, side * 1.06, z_base + 0.65, 0.34, 0.06, 1.65, WINDOW_STAINED)

    # Steeply pitched chevron-patterned tile roof (Z: 2.89 to 5.45)
    add_chevron_pitched_roof(bm, ci, -3.50, 2.45, 1.16, z_eave - 0.04, 5.45, nx=24, ns=8)
    # Ridge cresting in gold/copper
    add_box_z0(bm, ci, -0.52, 0.0, 5.45, 5.90, 0.08, 0.12, GOLD_ACCENT)

    # ==========================================================================
    # Tall South Tower ("Steffl") at X = -0.65, Y = -1.28, reaching Z = 12.0
    # ==========================================================================
    sx, sy = -0.65, -1.28
    # Square Gothic lower shaft (Z: 0.24 to 6.10)
    add_box_z0(bm, ci, sx, sy, z_base, 1.16, 1.16, 3.20, GOTHIC_STONE)
    add_box_z0(bm, ci, sx, sy, z_base + 3.20, 1.04, 1.04, 2.66, GOTHIC_LIGHT)

    # Corner buttresses on South Tower
    for ox in (-0.54, 0.54):
        for oy in (-0.54, 0.54):
            add_box_z0(bm, ci, sx + ox, sy + oy, z_base, 0.22, 0.22, 5.75, GOTHIC_DARK)
            add_prism_taper(bm, ci, sx + ox, sy + oy, z_base + 5.75, z_base + 6.55, 0.20, 0.20, 0.02, 0.02, GOTHIC_LIGHT)

    # Belfry Gothic lancet windows on all 4 faces of Steffl
    for dz in (2.2, 3.8):
        add_box_z0(bm, ci, sx, sy - 0.54, z_base + dz, 0.34, 0.08, 1.05, WINDOW_DARK)
        add_box_z0(bm, ci, sx, sy + 0.54, z_base + dz, 0.34, 0.08, 1.05, WINDOW_DARK)
        add_box_z0(bm, ci, sx - 0.54, sy, z_base + dz, 0.08, 0.34, 1.05, WINDOW_DARK)
        add_box_z0(bm, ci, sx + 0.54, sy, z_base + dz, 0.08, 0.34, 1.05, WINDOW_DARK)

    # Octagonal belfry & transition drum (Z: 6.10 to 8.10)
    add_cylinder_z0(bm, ci, sx, sy, 6.10, 0.54, 0.48, 1.95, 8, GOTHIC_STONE)
    # 4 delicate corner spirelets around octagonal transition
    for ox in (-0.42, 0.42):
        for oy in (-0.42, 0.42):
            add_prism_taper(bm, ci, sx + ox, sy + oy, 6.10, 7.65, 0.14, 0.14, 0.015, 0.015, GOTHIC_LIGHT)

    # Tapered Gothic Crocket Spire (Z: 8.05 to 11.75)
    add_cylinder_z0(bm, ci, sx, sy, 8.05, 0.44, 0.18, 1.85, 8, GOTHIC_LIGHT)
    add_cylinder_z0(bm, ci, sx, sy, 9.90, 0.18, 0.03, 1.85, 8, GOTHIC_STONE)
    # Golden orb & double-cross finial reaching Z = 12.0
    add_cylinder_z0(bm, ci, sx, sy, 11.75, 0.06, 0.06, 0.08, 8, GOLD_ACCENT)
    add_cylinder_z0(bm, ci, sx, sy, 11.83, 0.02, 0.01, 0.17, 6, GOLD_ACCENT)

    # ==========================================================================
    # Shorter North Tower (Adlerturm) at X = -0.65, Y = +1.28, reaching Z = 6.45
    # ==========================================================================
    nx, ny = -0.65, 1.28
    add_box_z0(bm, ci, nx, ny, z_base, 1.12, 1.12, 4.65, GOTHIC_STONE)
    for ox in (-0.52, 0.52):
        for oy in (-0.52, 0.52):
            add_box_z0(bm, ci, nx + ox, ny + oy, z_base, 0.20, 0.20, 4.60, GOTHIC_DARK)
            add_prism_taper(bm, ci, nx + ox, ny + oy, z_base + 4.60, z_base + 5.10, 0.16, 0.16, 0.02, 0.02, GOTHIC_LIGHT)
    for dz in (2.2, 3.6):
        add_box_z0(bm, ci, nx, ny + 0.57, z_base + dz, 0.34, 0.06, 0.95, WINDOW_DARK)
        add_box_z0(bm, ci, nx - 0.57, ny, z_base + dz, 0.06, 0.34, 0.95, WINDOW_DARK)
        add_box_z0(bm, ci, nx + 0.57, ny, z_base + dz, 0.06, 0.34, 0.95, WINDOW_DARK)

    # Renaissance patinated copper-green bell/onion cap (Z: 4.89 to 6.45)
    add_cylinder_z0(bm, ci, nx, ny, 4.89, 0.56, 0.56, 0.16, 8, GOTHIC_LIGHT)
    add_dome_z0(bm, ci, nx, ny, 5.05, 0.50, 0.50, 0.85, 12, 5, COPPER_GREEN, COPPER_DARK)
    add_cylinder_z0(bm, ci, nx, ny, 5.88, 0.14, 0.12, 0.26, 8, COPPER_LIGHT)
    add_cylinder_z0(bm, ci, nx, ny, 6.14, 0.10, 0.01, 0.31, 8, GOLD_ACCENT)


# ==============================================================================
# Scene setup, GLB export, and Cycles preview render
# ==============================================================================
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)

material = bpy.data.materials.new('Vienna_Architecture')
material.use_nodes = True
material.use_backface_culling = True  # closed solids: single-sided in glTF
nodes = material.node_tree.nodes
shader = nodes.get('Principled BSDF')
shader.inputs['Roughness'].default_value = 0.86
colors = nodes.new('ShaderNodeVertexColor')
colors.layer_name = 'Color'
material.node_tree.links.new(colors.outputs['Color'], shader.inputs['Base Color'])

# The Hofburg has its own (identical) material slot, kept from the v4.3.0 regrade of the GLB
hofburg_material = material.copy()
hofburg_material.name = 'Vienna_Architecture_Hofburg'
# glTF extras marker: keeps the material apart from its identical twin through optimize's dedup
hofburg_material['hofburgDarkened'] = True
hofburg = build_object_from_bm('HOFBURG_PALACE', hofburg_material, build_hofburg)
stephans = build_object_from_bm('ST_STEPHENS_CATHEDRAL', material, build_stephansdom)

GAME_GEOMETRY_KINDS = ['MICHAELERTRAKT', 'BURGTOR', 'HELDENPLATZ_STATUE']
GAME_FOOTPRINTS = {'MICHAELERTRAKT': [7, 2], 'BURGTOR': [7, 2], 'HELDENPLATZ_STATUE': [1, 1]}
node_source = """
import { createViennaLandmarkGeometry } from './assets/blender/vienna-landmark-geometry.mjs';
const models = %s.map(name => {
  const geometry = createViennaLandmarkGeometry(name);
  return {name, position: Array.from(geometry.attributes.position.array), color: Array.from(geometry.attributes.color.array)};
});
console.log(JSON.stringify(models));
""" % json.dumps(GAME_GEOMETRY_KINDS)
game_models = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', node_source], cwd=ROOT, text=True))
game_objects = []
for item in game_models:
    p, c = item['position'], item['color']
    # Game Y-up to Blender Z-up; glTF export reverses this transform.
    verts = [(p[i], -p[i + 2], p[i + 1]) for i in range(0, len(p), 3)]
    faces = [(i, i + 1, i + 2) for i in range(0, len(verts), 3)]
    mesh = bpy.data.meshes.new(item['name'] + '_Mesh')
    mesh.from_pydata(verts, [], faces)
    mesh.update()
    attr = mesh.color_attributes.new(name='Color', type='FLOAT_COLOR', domain='CORNER')
    for loop in mesh.loops:
        i = loop.vertex_index * 3
        attr.data[loop.index].color = (*c[i:i + 3], 1)
    # Weld coincident corners (colours live on corners, faces stay flat-shaded) to shrink the GLB.
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    for face in bm.faces:
        face.smooth = False
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(material)
    obj = bpy.data.objects.new(item['name'], mesh)
    bpy.context.scene.collection.objects.link(obj)
    game_objects.append(obj)

# Colour grade of the v4.3.0 monument overhaul, first applied to the exported GLB: script colour
# (glTF linear RGB) -> committed colour. Regenerate it when the palette changes.
COLOR_GRADE = {
    'BURGTOR': {
        (0.3259, 0.3038, 0.2662): (0.222, 0.206, 0.181),
        (0.6552, 0.5535, 0.3491): (0.33, 0.288, 0.204),
        (0.6427, 0.5429, 0.3424): (0.324, 0.284, 0.199),
        (0.7229, 0.6302, 0.4275): (0.367, 0.328, 0.244),
        (0.6177, 0.5218, 0.3291): (0.312, 0.272, 0.192),
        (0.6052, 0.5113, 0.3225): (0.306, 0.267, 0.189),
        (0.6799, 0.5928, 0.4021): (0.345, 0.308, 0.23),
        (0.6614, 0.5587, 0.3524): (0.333, 0.291, 0.206),
        (0.4985, 0.4126, 0.2439): (0.251, 0.215, 0.145),
        (0.6364, 0.5377, 0.3391): (0.321, 0.281, 0.198),
        (0.7157, 0.624, 0.4233): (0.364, 0.325, 0.242),
        (0.6115, 0.5166, 0.3258): (0.309, 0.27, 0.19),
        (0.599, 0.506, 0.3192): (0.303, 0.264, 0.186),
        (0.6728, 0.5865, 0.3979): (0.341, 0.305, 0.227),
        (0.4937, 0.4087, 0.2416): (0.248, 0.214, 0.143),
        (0.3502, 0.3264, 0.286): (0.239, 0.221, 0.195),
        (0.6489, 0.5482, 0.3457): (0.327, 0.285, 0.201),
        (0.73, 0.6364, 0.4317): (0.37, 0.331, 0.247),
        (0.624, 0.5271, 0.3325): (0.315, 0.275, 0.193),
        (0.4697, 0.3888, 0.2299): (0.236, 0.203, 0.137),
        (0.4649, 0.3849, 0.2275): (0.234, 0.201, 0.135),
        (0.3294, 0.307, 0.269): (0.223, 0.209, 0.183),
        (0.6871, 0.599, 0.4063): (0.349, 0.313, 0.231),
        (0.5865, 0.4955, 0.3125): (0.297, 0.258, 0.183),
        (0.5033, 0.4166, 0.2463): (0.254, 0.217, 0.146),
        (0.3536, 0.3296, 0.2888): (0.24, 0.224, 0.196),
        (0.7372, 0.6427, 0.436): (0.374, 0.334, 0.248),
        (0.6302, 0.5324, 0.3358): (0.318, 0.278, 0.196),
        (0.4745, 0.3928, 0.2322): (0.239, 0.204, 0.138),
        (0.3955, 0.3264, 0.1897): (0.199, 0.171, 0.114),
        (0.3877, 0.3199, 0.1859): (0.195, 0.166, 0.111),
        (0.3798, 0.3134, 0.1822): (0.191, 0.163, 0.109),
        (0.372, 0.307, 0.1784): (0.187, 0.16, 0.106),
        (0.4151, 0.3425, 0.1991): (0.208, 0.179, 0.119),
        (0.4072, 0.3361, 0.1953): (0.205, 0.175, 0.117),
        (0.3994, 0.3296, 0.1916): (0.201, 0.172, 0.114),
        (0.3916, 0.3231, 0.1878): (0.198, 0.168, 0.112),
        (0.3837, 0.3167, 0.1841): (0.193, 0.165, 0.109),
        (0.3759, 0.3102, 0.1803): (0.188, 0.162, 0.108),
        (0.3681, 0.3038, 0.1766): (0.185, 0.159, 0.105),
        (0.4112, 0.3393, 0.1972): (0.207, 0.177, 0.119),
        (0.4033, 0.3328, 0.1935): (0.204, 0.174, 0.116),
        (0.549, 0.3537, 0.0609): (0.396, 0.255, 0.044),
        (0.6133, 0.3951, 0.068): (0.442, 0.284, 0.048),
        (0.6942, 0.6052, 0.4106): (0.352, 0.316, 0.234),
        (0.5928, 0.5008, 0.3158): (0.3, 0.261, 0.184),
    },
    'HELDENPLATZ_STATUE': {
        (0.3259, 0.3038, 0.2662): (0.123, 0.115, 0.101),
        (0.4852, 0.4501, 0.3898): (0.185, 0.171, 0.148),
        (0.3571, 0.3328, 0.2916): (0.136, 0.126, 0.111),
        (0.5899, 0.38, 0.0655): (0.324, 0.209, 0.036),
        (0.5782, 0.3725, 0.0642): (0.318, 0.205, 0.035),
        (0.0517, 0.1063, 0.0752): (0.044, 0.091, 0.064),
        (0.0477, 0.0982, 0.0694): (0.041, 0.084, 0.059),
        (0.0467, 0.0961, 0.0679): (0.04, 0.082, 0.058),
        (0.0522, 0.1074, 0.0759): (0.044, 0.092, 0.064),
        (0.0512, 0.1053, 0.0744): (0.043, 0.09, 0.063),
        (0.0502, 0.1033, 0.073): (0.043, 0.087, 0.062),
        (0.0492, 0.1012, 0.0715): (0.042, 0.086, 0.061),
    },
    'HOFBURG_PALACE': {
        (0.3419, 0.2789, 0.1878): (0.163, 0.134, 0.09),
        (0.521, 0.4342, 0.3005): (0.251, 0.207, 0.145),
        (0.7913, 0.7011, 0.5457): (0.379, 0.335, 0.263),
        (0.6654, 0.5647, 0.402): (0.319, 0.27, 0.193),
        (0.8632, 0.7913, 0.6654): (0.415, 0.381, 0.318),
    },
    'MICHAELERTRAKT': {
        (0.549, 0.4727, 0.3259): (0.332, 0.281, 0.181),
        (0.8309, 0.7515, 0.5929): (0.465, 0.414, 0.302),
        (0.815, 0.7372, 0.5817): (0.458, 0.406, 0.298),
        (0.4518, 0.3877, 0.2596): (0.293, 0.247, 0.153),
        (0.4427, 0.3798, 0.2544): (0.289, 0.243, 0.151),
        (0.4336, 0.372, 0.2491): (0.285, 0.239, 0.149),
        (0.4838, 0.4151, 0.278): (0.307, 0.259, 0.161),
        (0.8963, 0.8388, 0.7157): (0.503, 0.462, 0.366),
        (0.8604, 0.8052, 0.6871): (0.483, 0.444, 0.352),
        (0.7438, 0.6728, 0.5308): (0.418, 0.37, 0.271),
        (0.9052, 0.8472, 0.7229): (0.507, 0.465, 0.37),
        (0.8694, 0.8136, 0.6942): (0.487, 0.448, 0.356),
        (0.7517, 0.6799, 0.5365): (0.422, 0.374, 0.275),
        (0.9142, 0.8556, 0.73): (0.513, 0.471, 0.374),
        (0.8783, 0.822, 0.7014): (0.493, 0.452, 0.358),
        (0.7596, 0.6871, 0.5421): (0.426, 0.378, 0.277),
        (0.9232, 0.864, 0.7372): (0.517, 0.475, 0.378),
        (0.8873, 0.8304, 0.7085): (0.497, 0.458, 0.362),
        (0.7676, 0.6942, 0.5478): (0.43, 0.382, 0.28),
        (0.9321, 0.8724, 0.7443): (0.523, 0.479, 0.38),
        (0.7755, 0.7014, 0.5534): (0.436, 0.386, 0.282),
        (0.9411, 0.8807, 0.7515): (0.527, 0.485, 0.384),
        (0.7834, 0.7085, 0.5591): (0.44, 0.39, 0.286),
        (0.3294, 0.307, 0.269): (0.225, 0.205, 0.167),
        (0.9324, 0.8806, 0.7822): (0.523, 0.483, 0.4),
        (0.9148, 0.864, 0.7674): (0.513, 0.475, 0.392),
        (0.3536, 0.3296, 0.2888): (0.239, 0.219, 0.177),
        (0.8796, 0.8308, 0.7379): (0.493, 0.458, 0.378),
        (0.4473, 0.3837, 0.257): (0.291, 0.245, 0.153),
        (0.4382, 0.3759, 0.2518): (0.287, 0.241, 0.149),
        (0.429, 0.3681, 0.2465): (0.283, 0.237, 0.147),
        (0.4792, 0.4112, 0.2754): (0.305, 0.257, 0.159),
        (0.8515, 0.7969, 0.6799): (0.477, 0.438, 0.348),
        (0.8388, 0.7586, 0.5986): (0.471, 0.418, 0.306),
        (0.8268, 0.7809, 0.6936): (0.463, 0.43, 0.354),
        (0.906, 0.8557, 0.76): (0.509, 0.471, 0.39),
        (0.7992, 0.7229, 0.5704): (0.448, 0.398, 0.292),
        (0.8708, 0.8225, 0.7305): (0.489, 0.452, 0.374),
        (0.8356, 0.7892, 0.701): (0.469, 0.434, 0.358),
        (0.6074, 0.523, 0.3606): (0.356, 0.301, 0.193),
        (0.8071, 0.73, 0.576): (0.454, 0.402, 0.294),
        (0.7913, 0.7157, 0.5647): (0.444, 0.394, 0.288),
        (0.4701, 0.4033, 0.2701): (0.301, 0.253, 0.157),
        (0.95, 0.8891, 0.7586): (0.533, 0.489, 0.388),
        (0.8229, 0.7443, 0.5873): (0.462, 0.41, 0.3),
        (0.8425, 0.7885, 0.6728): (0.473, 0.434, 0.344),
        (0.364, 0.3393, 0.2973): (0.245, 0.223, 0.183),
        (0.8884, 0.8391, 0.7453): (0.499, 0.462, 0.382),
        (0.3432, 0.3199, 0.2803): (0.233, 0.213, 0.173),
        (0.8532, 0.8058, 0.7158): (0.479, 0.444, 0.366),
        (0.4747, 0.4072, 0.2727): (0.303, 0.255, 0.159),
        (0.4655, 0.3994, 0.2675): (0.299, 0.251, 0.157),
        (0.8444, 0.7975, 0.7084): (0.473, 0.438, 0.362),
        (0.9236, 0.8723, 0.7748): (0.519, 0.479, 0.396),
        (0.5899, 0.5079, 0.3502): (0.348, 0.295, 0.189),
        (0.1134, 0.3425, 0.2527): (0.104, 0.315, 0.233),
        (0.0485, 0.1653, 0.1216): (0.045, 0.152, 0.112),
        (0.1092, 0.3296, 0.2432): (0.1, 0.303, 0.223),
        (0.5841, 0.3763, 0.0648): (0.525, 0.338, 0.058),
        (0.5724, 0.3687, 0.0635): (0.515, 0.332, 0.058),
        (0.5607, 0.3612, 0.0622): (0.505, 0.325, 0.056),
    },
    'ST_STEPHENS_CATHEDRAL': {
        (0.3916, 0.3372, 0.2502): (0.15, 0.124, 0.09),
        (0.6584, 0.5841, 0.4564): (0.238, 0.204, 0.156),
        (0.7835, 0.7231, 0.6308): (0.299, 0.268, 0.228),
    },
}


built = [hofburg, stephans, *game_objects]
for obj in built:
    remap_corner_colors(obj, COLOR_GRADE.get(obj.name))
    separate_coplanar_faces(obj)
    obj.select_set(True)

bpy.context.view_layer.objects.active = hofburg
target_glb = ROOT / 'public' / 'models' / 'landmarks' / 'vienna_landmarks.glb'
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
            'name': 'HOFBURG_PALACE',
            'triangles': sum(max(1, len(p.vertices) - 2) for p in hofburg.data.polygons),
            'footprint_cells': [6, 2],
            'footprint_world': [12.0, 4.0],
            'height': round(max(v.co.z for v in hofburg.data.vertices), 3),
        },
        {
            'name': 'ST_STEPHENS_CATHEDRAL',
            'triangles': sum(max(1, len(p.vertices) - 2) for p in stephans.data.polygons),
            'footprint_cells': [4, 2],
            'footprint_world': [8.0, 4.0],
            'height': round(max(v.co.z for v in stephans.data.vertices), 3),
        },
    ]
}
for obj in game_objects:
    manifest['landmarks'].append({
        'name': obj.name,
        'triangles': len(obj.data.polygons),
        'footprint_cells': GAME_FOOTPRINTS[obj.name],
        'footprint_world': [GAME_FOOTPRINTS[obj.name][0] * 2.0, GAME_FOOTPRINTS[obj.name][1] * 2.0],
        'height': round(max(v.co.z for v in obj.data.vertices), 3),
    })

# Preview only: spread the landmarks so all are clearly visible in the ortho render
stephans.location = (0.0, -7.5, 0.0)
game_objects[0].location = (0.0, 7.0, 0.0)
game_objects[1].location = (0.0, -14.0, 0.0)
game_objects[2].location = (9.0, -7.5, 0.0)

bpy.ops.mesh.primitive_plane_add(size=100, location=(0, -3.5, -0.02))
ground = bpy.context.object
floor = bpy.data.materials.new('Preview_Ground')
floor.diffuse_color = (0.10, 0.13, 0.09, 1.0)
ground.data.materials.append(floor)

scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 24
scene.cycles.use_denoising = True
scene.render.resolution_x = 1500
scene.render.resolution_y = 1100
scene.render.resolution_percentage = 100
scene.world.color = (0.22, 0.25, 0.32)

for pos, power, size in [
    ((-12, -16, 26), 6200, 12),
    ((16, -4, 18), 3200, 10),
    ((0, 18, 20), 4200, 12),
]:
    bpy.ops.object.light_add(type='AREA', location=pos)
    lamp = bpy.context.object
    lamp.data.energy = power
    lamp.data.shape = 'DISK'
    lamp.data.size = size
    lamp.rotation_euler = (Vector((0, -3.5, 3)) - lamp.location).to_track_quat('-Z', 'Y').to_euler()

bpy.ops.object.camera_add(location=(22, -32, 26))
camera = bpy.context.object
camera.rotation_euler = (Vector((0, -3.5, 3.5)) - camera.location).to_track_quat('-Z', 'Y').to_euler()
camera.data.type = 'ORTHO'
camera.data.ortho_scale = 38
scene.camera = camera
scene.view_settings.view_transform = 'AgX'
scene.render.filepath = str(OUT / 'vienna_landmarks_preview.png')

bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'vienna_landmarks.blend'))
bpy.ops.render.render(write_still=True)
(OUT / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
print('VIENNA_LANDMARKS_COMPLETE', json.dumps(manifest))
