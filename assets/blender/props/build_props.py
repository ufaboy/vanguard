"""BATTLE TANK - Small Arena Props Blender Pack Build Script.

Builds `public/models/terrain/props.glb` containing named root objects:
  - FOREST_TREE_A, FOREST_TREE_B: Norway spruce (drooping branch whorls) and Scots pine
    (bare leaning trunk with orange upper bark, clumped flat crown)
  - HEDGEHOG: Czech anti-tank steel I-beam obstacle
  - BARREL: 3-drum military fuel barrel cluster (uses Prop_Painted)
  - CRATE_LOW, CRATE_TALL: slatted wooden supply crates
  - WATER_TOWER: elevated steel-legged water tower
  - LAND_MINE: low-profile anti-tank pressure mine with armed LED
  - RUBBLE_HOUSE1, RUBBLE_HOUSE2, RUBBLE_INDUSTRIAL: destroyed building rubble piles
  - TOW_CONTAINER: contract towable cargo container on skid (uses Prop_Painted)
  - CARGO_BARGE: contract harbor river barge (12m x 3.6m reference)

Coordinate mapping (Three.js Y-up via export_yup=True):
  Three.js (x, y, z) <-> Blender (x, -z, y)

Usage:
  blender --background --factory-startup --python assets/blender/props/build_props.py
"""

import math
import os
import random
import sys
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
from surface_textures import apply_uvs, detail_material, hex_linear  # noqa: E402
from vertex_ao import GLTF_AO_EXPORT_OPTIONS, bake_vertex_ao  # noqa: E402

OUT_GLB = os.path.abspath(
    os.path.join(os.path.dirname(__file__), '..', '..', '..', 'public', 'models', 'terrain', 'props.glb')
)
OUT_BLEND = os.path.abspath(os.path.join(os.path.dirname(__file__), 'props.blend'))


def to_blender(pos):
    return (pos[0], -pos[2], pos[1])


def tag_faces(bm, verts_set, mat_idx):
    for f in bm.faces:
        if all(v in verts_set for v in f.verts):
            f.material_index = mat_idx


def three_euler_matrix(pos_three, rx=0.0, ry=0.0, rz=0.0):
    r_three = Euler((rx, ry, rz), 'XYZ').to_matrix().to_4x4()
    c = Matrix((
        (1, 0, 0, 0),
        (0, 0, 1, 0),
        (0, -1, 0, 0),
        (0, 0, 0, 1),
    ))
    r_bl = c.inverted() @ r_three @ c
    return Matrix.Translation(to_blender(pos_three)) @ r_bl


def add_box(bm, mat_idx, size_xyz, pos_three, rx=0.0, ry=0.0, rz=0.0):
    m = three_euler_matrix(pos_three, rx, ry, rz) @ Matrix.Diagonal((size_xyz[0], size_xyz[2], size_xyz[1], 1.0))
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=m)
    tag_faces(bm, set(ret['verts']), mat_idx)


def add_cone(bm, mat_idx, r_bot, r_top, height, segments=10, pos_three=(0, 0, 0), rx=0.0, ry=0.0, rz=0.0):
    m = three_euler_matrix(pos_three, rx, ry, rz)
    ret = bmesh.ops.create_cone(
        bm, cap_ends=True, segments=segments, radius1=r_bot, radius2=r_top, depth=height, matrix=m
    )
    tag_faces(bm, set(ret['verts']), mat_idx)


def add_rock(bm, mat_idx, radius, pos_three, scale_xyz=(1.0, 1.0, 1.0), rx=0.0, ry=0.0, rz=0.0):
    m = three_euler_matrix(pos_three, rx, ry, rz) @ Matrix.Diagonal((scale_xyz[0], scale_xyz[2], scale_xyz[1], 1.0))
    ret = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=radius, matrix=m)
    tag_faces(bm, set(ret['verts']), mat_idx)


def add_fractured_slab(bm, mat_idx, size_xyz, pos_three, rx=0.0, ry=0.0, rz=0.0, sides=6, seed=0):
    rng = random.Random(seed)
    ret = bmesh.ops.create_cone(
        bm, cap_ends=True, segments=sides, radius1=0.5, radius2=0.45, depth=1.0
    )
    verts = ret['verts']
    for v in verts:
        r_scale = rng.uniform(0.76, 1.24)
        v.co.x *= r_scale
        v.co.y *= r_scale
        v.co.z *= rng.uniform(0.82, 1.18)
    m = three_euler_matrix(pos_three, rx, ry, rz) @ Matrix.Diagonal((size_xyz[0], size_xyz[2], size_xyz[1], 1.0))
    bmesh.ops.transform(bm, matrix=m, verts=verts)
    tag_faces(bm, set(verts), mat_idx)


def finalize_object(scene, name, bm, mats, ground=True):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    apply_uvs(bm, mats)
    mesh = bpy.data.meshes.new(f'{name}_Mesh')
    bm.to_mesh(mesh)
    bm.free()
    bake_vertex_ao(mesh, ground=ground)
    for m in mats:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    return obj


def finalize_shaded(scene, name, bm, mats, shades):
    """Like finalize_object, but folds several shades into one material per part.

    Faces are built with an index into `shades`, each (material index, base hex, shade hex). After
    the AO bake every face's AO colour is multiplied by shade / base (linear) and the face moves to
    its material. A tree then costs one draw per material (bark, foliage) instead of one per shade,
    which matters where trees are not instanced (the map editor draws every tile on its own).
    """
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    apply_uvs(bm, [mats[target] for target, _, _ in shades])
    mesh = bpy.data.meshes.new(f'{name}_Mesh')
    bm.to_mesh(mesh)
    bm.free()
    attr = bake_vertex_ao(mesh)
    factors = []
    for _, base_hex, shade_hex in shades:
        base, shade = hex_linear(base_hex), hex_linear(shade_hex)
        factors.append(tuple(min(1.0, s / b) if b > 0 else 1.0 for s, b in zip(shade, base)))
    for poly in mesh.polygons:
        shade_idx = poly.material_index
        k = factors[shade_idx]
        for li in poly.loop_indices:
            c = attr.data[li].color
            attr.data[li].color = (c[0] * k[0], c[1] * k[1], c[2] * k[2], 1.0)
        poly.material_index = shades[shade_idx][0]
    for m in mats:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    return obj


# Tree palettes: (material slot, material base hex, shade hex). The foliage material carries the
# lightest shade; darker shades come from vertex colour, so each tree draws with 2 materials.
FOLIAGE_HEX = 0x4A9154
BARK_HEX = 0x5C3A21
PINE_BARK_HEX = 0x9A5A34
SPRUCE_SHADES = (
    (0, BARK_HEX, BARK_HEX),        # 0 trunk
    (1, FOLIAGE_HEX, 0x2A5E35),     # 1 lower boughs (dark)
    (1, FOLIAGE_HEX, 0x377A44),     # 2 middle boughs
    (1, FOLIAGE_HEX, FOLIAGE_HEX),  # 3 young top (light)
)
PINE_SHADES = (
    (0, PINE_BARK_HEX, BARK_HEX),       # 0 dark furrowed foot
    (0, PINE_BARK_HEX, PINE_BARK_HEX),  # 1 orange upper bark, limbs
    (1, FOLIAGE_HEX, 0x2A5E35),         # 2 dark clumps
    (1, FOLIAGE_HEX, 0x377A44),         # 3 mid clumps
    (1, FOLIAGE_HEX, FOLIAGE_HEX),      # 4 light clumps
)


def add_branch_whorl(bm, mat_idx, center, z_base, height, radius, rng, spikes=8, droop=0.1):
    """One spruce branch whorl (Blender coords, Z up): a low cone whose rim alternates long,
    drooping branch tips and short notches, so the silhouette reads as layered, sagging boughs.
    Closed by a shallow inverted cone underneath (visible in shadows and from low angles)."""
    cx, cy = center
    apex = bm.verts.new((cx + rng.uniform(-0.02, 0.02), cy + rng.uniform(-0.02, 0.02), z_base + height))
    under = bm.verts.new((cx, cy, z_base + height * 0.22))
    rot = rng.uniform(0.0, 2.0 * math.pi)
    rim = []
    for k in range(spikes * 2):
        step = math.pi / spikes
        a = rot + k * step + rng.uniform(-0.18, 0.18) * step
        if k % 2 == 0:
            r = radius * rng.uniform(0.86, 1.1)
            z = z_base - droop * rng.uniform(0.7, 1.25)
        else:
            r = radius * rng.uniform(0.56, 0.7)
            z = z_base + height * rng.uniform(0.04, 0.12)
        rim.append(bm.verts.new((cx + r * math.cos(a), cy + r * math.sin(a), z)))
    n = len(rim)
    for k in range(n):
        a_v, b_v = rim[k], rim[(k + 1) % n]
        bm.faces.new((apex, a_v, b_v)).material_index = mat_idx
        bm.faces.new((under, b_v, a_v)).material_index = mat_idx


def add_limb(bm, mat_idx, p0_three, p1_three, r0, r1, segments=4):
    """Tapered branch from p0 to p1 (Three coords)."""
    a, b = Vector(to_blender(p0_three)), Vector(to_blender(p1_three))
    d = b - a
    rot = d.to_track_quat('Z', 'Y').to_matrix().to_4x4()
    m = Matrix.Translation((a + b) * 0.5) @ rot
    ret = bmesh.ops.create_cone(bm, cap_ends=True, segments=segments, radius1=r0, radius2=r1,
                                depth=d.length, matrix=m)
    tag_faces(bm, set(ret['verts']), mat_idx)


def add_needle_clump(bm, mat_idx, center_bl, size, rng):
    """Irregular, flattened needle clump for a pine crown (Blender coords, Z up)."""
    ret = bmesh.ops.create_icosphere(bm, subdivisions=1, radius=1.0)
    verts = ret['verts']
    sx, sy, sz = size
    for v in verts:
        jitter = rng.uniform(0.78, 1.16)
        z = v.co.z * (0.55 if v.co.z < 0 else 1.0)
        v.co.x, v.co.y, v.co.z = v.co.x * sx * jitter, v.co.y * sy * jitter, z * sz * jitter
    bmesh.ops.translate(bm, vec=center_bl, verts=verts)
    tag_faces(bm, set(verts), mat_idx)


def build_spruce(scene, mats):
    """FOREST_TREE_A: Norway spruce, about 2.1 m tall. Mats: bark, foliage (SPRUCE_SHADES).
    Seven whorls narrow towards a thin leader; the lowest boughs are darkest, the young top lightest."""
    rng = random.Random(4101)
    bm = bmesh.new()
    add_cone(bm, 0, 0.085, 0.03, 1.9, segments=6, pos_three=(0, 0.95, 0))
    whorls = 7
    for i in range(whorls):
        t = i / (whorls - 1)
        z_base = 0.30 + t * 1.42
        radius = 0.13 + 0.50 * (1.0 - t) ** 0.95
        height = 0.40 - 0.14 * t
        mat_idx = 1 if t < 0.34 else (2 if t < 0.72 else 3)
        add_branch_whorl(bm, mat_idx, (0.0, 0.0), z_base, height, radius, rng,
                         spikes=7 if t < 0.6 else 5, droop=0.12 - 0.06 * t)
    add_cone(bm, 3, 0.05, 0.006, 0.34, segments=5, pos_three=(0, 2.0, 0))
    finalize_shaded(scene, 'FOREST_TREE_A', bm, mats, SPRUCE_SHADES)


def build_pine(scene, mats):
    """FOREST_TREE_B: Scots pine, about 2.25 m tall. Mats: bark, foliage (PINE_SHADES). A slightly leaning bare trunk with dark, furrowed bark at the foot and the
    orange upper bark of the species, a few dead branch stubs and an irregular crown of clumps."""
    rng = random.Random(4202)
    bm = bmesh.new()
    # Trunk: dark furrowed foot, then the thinner orange upper stem up into the crown
    add_cone(bm, 0, 0.095, 0.072, 0.62, segments=7, pos_three=(0, 0.31, 0))
    add_cone(bm, 1, 0.072, 0.035, 1.40, segments=6, pos_three=(0, 1.31, 0))
    # Two short dead stubs low on the stem
    for y, ang in ((0.86, 0.5), (1.08, 3.3)):
        tip = (math.cos(ang) * 0.15, y + 0.05, math.sin(ang) * 0.15)
        add_limb(bm, 1, (0, y, 0), tip, 0.018, 0.006)
    # Crown: limbs from the stem carry overlapping, flattened needle clumps (Three coords, Y up).
    clumps = (
        ((0.00, 1.86, 0.00), (0.34, 0.32, 0.20), 3, None),
        ((0.30, 1.70, -0.10), (0.26, 0.23, 0.15), 2, 1.50),
        ((-0.30, 1.74, 0.12), (0.27, 0.24, 0.15), 2, 1.52),
        ((0.08, 1.66, 0.32), (0.24, 0.22, 0.14), 2, 1.46),
        ((-0.12, 1.70, -0.30), (0.24, 0.22, 0.14), 2, 1.48),
        ((0.20, 1.98, 0.16), (0.24, 0.22, 0.14), 4, 1.80),
        ((-0.16, 2.04, -0.10), (0.24, 0.22, 0.14), 3, 1.82),
    )
    for pos, (sx, sz3, sy), mat_idx, limb_y in clumps:
        if limb_y is not None:
            add_limb(bm, 1, (0, limb_y, 0), (pos[0] * 0.8, pos[1] - 0.02, pos[2] * 0.8), 0.026, 0.012)
        add_needle_clump(bm, mat_idx, to_blender(pos), (sx, sz3, sy), rng)
    finalize_shaded(scene, 'FOREST_TREE_B', bm, mats, PINE_SHADES)


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene

    m_painted = detail_material('Prop_Painted', 'paint', 0xE5E7EB, roughness=0.50, metallic=0.42, scale=1.2)
    m_trunk = detail_material('Prop_Trunk', 'bark', BARK_HEX, roughness=0.92, metallic=0.02, uv='cyl', scale=1.5)
    m_foliage = detail_material('Prop_Foliage', 'needles', FOLIAGE_HEX, roughness=0.84, metallic=0.02, uv='cyl', scale=1.4)
    m_trunk_pine = detail_material('Prop_Trunk_Pine', 'bark', PINE_BARK_HEX, roughness=0.88, metallic=0.02, uv='cyl', scale=1.8)
    m_steel = detail_material('Prop_Steel', 'steel', 0x334155, roughness=0.45, metallic=0.80, scale=1.5)
    m_steel_dark = detail_material('Prop_Steel_Dark', 'steel', 0x1E293B, roughness=0.50, metallic=0.80, scale=1.5)
    m_bolt = detail_material('Prop_Steel_Bolt', 'steel', 0x64748B, roughness=0.35, metallic=0.85, scale=2.0)
    m_hazard = detail_material('Prop_Hazard', 'paint', 0xF59E0B, roughness=0.38, metallic=0.35, scale=1.2, emissive_hex=0xB45309, emissive_strength=0.35)
    m_wood_dark = detail_material('Prop_Wood_Dark', 'wood', 0x6E4B2A, roughness=0.88, metallic=0.02, scale=1.1)
    m_wood_light = detail_material('Prop_Wood_Light', 'wood', 0x8F653D, roughness=0.85, metallic=0.02, scale=1.1)
    m_wood_trim = detail_material('Prop_Wood_Trim', 'wood', 0x4A321C, roughness=0.90, metallic=0.04, scale=1.1)
    m_tower_tank = detail_material('Prop_Tower_Tank', 'steel', 0x64748B, roughness=0.55, metallic=0.55, scale=1.0)
    m_tower_roof = detail_material('Prop_Tower_Roof', 'steel', 0x334155, roughness=0.45, metallic=0.70, scale=1.0)
    m_mine_led = detail_material('Prop_Mine_LED', None, 0xEF4444, roughness=0.20, metallic=0.10, emissive_hex=0xDC2626, emissive_strength=1.5)
    m_rubble_dark = detail_material('Prop_Rubble_Dark', 'concrete', 0x3B4048, roughness=0.94, metallic=0.04, scale=1.6)
    m_rubble_light = detail_material('Prop_Rubble_Light', 'concrete', 0x646B75, roughness=0.90, metallic=0.05, scale=1.6)
    m_brick_rubble = detail_material('Prop_Brick_Rubble', 'concrete', 0x8C4332, roughness=0.92, metallic=0.02, scale=1.6)
    m_barge_hull = detail_material('Prop_Barge_Hull', 'steel', 0x1F2937, roughness=0.65, metallic=0.50, scale=0.5)
    m_barge_stripe = detail_material('Prop_Barge_Stripe', 'paint', 0xB91C1C, roughness=0.55, metallic=0.35, scale=0.5)
    m_barge_deck = detail_material('Prop_Barge_Deck', 'steel', 0x57534E, roughness=0.90, metallic=0.15, scale=0.5)
    m_barge_hatch = detail_material('Prop_Barge_Hatch', 'corrugated', 0x1E3A5F, roughness=0.60, metallic=0.45, scale=0.6)
    m_barge_cabin = detail_material('Prop_Barge_Cabin', 'paint', 0xE2E8F0, roughness=0.50, metallic=0.20, scale=0.8)
    m_barge_glass = detail_material('Prop_Barge_Glass', None, 0x0F172A, roughness=0.20, metallic=0.60)

    # 1. FOREST_TREE_A (Norway spruce) & FOREST_TREE_B (Scots pine)
    build_spruce(scene, [m_trunk, m_foliage])
    build_pine(scene, [m_trunk_pine, m_foliage])

    # 2. HEDGEHOG
    bm = bmesh.new()
    beam_len = 1.20
    offset = 0.047
    center_y = 0.396
    tilt_rx = math.atan(1 / math.sqrt(2))
    tilt_rz = math.pi / 4
    # Three mutually perpendicular I-beams around (1,1,1) diagonal
    r_tilt = Euler((tilt_rx, 0, tilt_rz), 'XYZ').to_matrix().to_4x4()
    c_mat = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, -1, 0, 0), (0, 0, 0, 1)))
    beam_specs = (
        ((offset, 0, -offset), (0, 0, 0)),
        ((-offset, offset, 0), (math.pi / 2, 0, math.pi / 2)),
        ((0, -offset, offset), (-math.pi / 2, -math.pi / 2, 0)),
    )
    for pos, rot in beam_specs:
        m_local = Matrix.Translation(pos) @ Euler(rot, 'XYZ').to_matrix().to_4x4()
        m_pivot = Matrix.Translation((0, center_y, 0)) @ r_tilt @ m_local
        m_bl = c_mat.inverted() @ m_pivot @ c_mat
        for sz in (-0.039, 0.039):
            ret = bmesh.ops.create_cube(bm, size=1.0, matrix=m_bl @ Matrix.Translation((0, -sz, 0)) @ Matrix.Diagonal((beam_len, 0.019, 0.069, 1)))
            tag_faces(bm, set(ret['verts']), 0)
        ret = bmesh.ops.create_cube(bm, size=1.0, matrix=m_bl @ Matrix.Diagonal((beam_len, 0.074, 0.018, 1)))
        tag_faces(bm, set(ret['verts']), 0)
    for pos, rot in (((0, offset, -offset), (0, 0, 0)), ((-offset, 0, offset), (0, 0, math.pi / 2)), ((offset, -offset, 0), (0, math.pi / 2, 0))):
        m_pivot = Matrix.Translation((0, center_y, 0)) @ r_tilt @ Matrix.Translation(pos) @ Euler(rot, 'XYZ').to_matrix().to_4x4()
        m_bl = c_mat.inverted() @ m_pivot @ c_mat
        ret = bmesh.ops.create_cube(bm, size=1.0, matrix=m_bl @ Matrix.Diagonal((0.15, 0.15, 0.013, 1)))
        tag_faces(bm, set(ret['verts']), 1)
    finalize_object(scene, 'HEDGEHOG', bm, [m_steel, m_bolt])

    # 3. BARREL (3-drum cluster with Prop_Painted body)
    bm = bmesh.new()
    for dx, dz, ry in ((-0.30, -0.26, 0.2), (0.32, -0.20, -0.4), (-0.03, 0.33, 0.9)):
        add_cone(bm, 0, 0.28, 0.28, 0.67, segments=14, pos_three=(dx, 0.345, dz), ry=ry)
        add_cone(bm, 1, 0.286, 0.286, 0.18, segments=14, pos_three=(dx, 0.34, dz), ry=ry)
        add_cone(bm, 2, 0.295, 0.295, 0.04, segments=14, pos_three=(dx, 0.67, dz), ry=ry)
        add_cone(bm, 2, 0.295, 0.295, 0.04, segments=14, pos_three=(dx, 0.02, dz), ry=ry)
        add_cone(bm, 2, 0.045, 0.045, 0.03, segments=8, pos_three=(dx + 0.12 * math.cos(ry), 0.69, dz + 0.08 * math.cos(ry)))
    finalize_object(scene, 'BARREL', bm, [m_painted, m_hazard, m_steel_dark])

    # 4. CRATE_LOW & CRATE_TALL
    for c_name, h in (('CRATE_LOW', 0.90), ('CRATE_TALL', 1.25)):
        bm = bmesh.new()
        add_box(bm, 2, (0.87, h, 0.87), (0, h / 2, 0))
        for n in range(5):
            off = (n - 2) * 0.172
            for s in (-1, 1):
                add_box(bm, n % 2, (0.166, h - 0.04, 0.025), (off, h / 2, s * 0.445))
                add_box(bm, (n + 1) % 2, (0.025, h - 0.04, 0.166), (s * 0.445, h / 2, off))
            add_box(bm, n % 2, (0.166, 0.03, 0.88), (off, h + 0.008, 0))
        for s in (-1, 1):
            for y in (0.11, h - 0.11):
                add_box(bm, 1, (0.91, 0.12, 0.055), (0, y, s * 0.47))
                add_box(bm, 1, (0.055, 0.108, 0.91), (s * 0.47, y, 0))
            brace_len = math.hypot(0.65, h - 0.24)
            add_box(bm, 1, (0.09, brace_len, 0.055), (0, h / 2, s * 0.475), rz=math.atan2(0.65, h - 0.24) * s)
        finalize_object(scene, c_name, bm, [m_wood_dark, m_wood_light, m_wood_trim])

    # 5. WATER_TOWER
    bm = bmesh.new()
    for lx, lz in ((-0.46, -0.46), (0.46, -0.46), (-0.46, 0.46), (0.46, 0.46)):
        add_box(bm, 0, (0.11, 1.32, 0.11), (lx, 0.66, lz))
    for y in (0.48, 0.92):
        for s in (-0.46, 0.46):
            add_box(bm, 0, (0.92, 0.07, 0.07), (0, y, s))
            add_box(bm, 0, (0.07, 0.07, 0.92), (s, y, 0))
    add_cone(bm, 0, 0.12, 0.12, 1.3, segments=10, pos_three=(0, 0.65, 0))
    add_cone(bm, 1, 0.64, 0.64, 0.95, segments=16, pos_three=(0, 1.68, 0))
    add_cone(bm, 2, 0.655, 0.655, 0.16, segments=16, pos_three=(0, 1.68, 0))
    add_cone(bm, 3, 0.68, 0.02, 0.42, segments=16, pos_three=(0, 2.36, 0))
    finalize_object(scene, 'WATER_TOWER', bm, [m_steel, m_tower_tank, m_hazard, m_tower_roof])

    # 6. LAND_MINE
    bm = bmesh.new()
    add_cone(bm, 0, 0.48, 0.42, 0.14, segments=12, pos_three=(0, 0.07, 0))
    add_cone(bm, 1, 0.18, 0.18, 0.18, segments=10, pos_three=(0, 0.10, 0))
    finalize_object(scene, 'LAND_MINE', bm, [m_steel, m_mine_led])

    # 7. RUBBLE_HOUSE1, RUBBLE_HOUSE2, RUBBLE_INDUSTRIAL
    # Pure 3D rubble pile: fractured concrete slabs, jagged masonry/brick chunks, outer gravel scatter, and rebar.
    # No flat rectangular base plate so it blends cleanly onto snow, grass, sand, or asphalt.
    slabs = [
        # (size_xyz, pos_three, rx, ry, rz, sides, mat_idx, seed)
        ((0.68, 0.11, 0.56), (-0.12, 0.04, 0.08), 0.14, 0.35, -0.10, 6, 0, 101),
        ((0.60, 0.10, 0.50), (0.20, 0.035, -0.10), -0.12, 1.15, 0.16, 5, 1, 102),
        ((0.52, 0.09, 0.44), (-0.26, 0.025, -0.24), 0.18, 2.05, 0.08, 6, 1, 103),
        ((0.50, 0.10, 0.42), (0.14, 0.03, 0.28), -0.16, 0.72, -0.14, 5, 0, 104),
        ((0.44, 0.08, 0.38), (0.36, 0.02, 0.06), 0.10, 2.65, 0.20, 6, 0, 105),
        ((0.46, 0.11, 0.38), (-0.02, 0.075, -0.02), 0.24, 1.55, -0.18, 5, 1, 106),
    ]
    mid_chunks = [
        ((0.32, 0.18, 0.26), (-0.08, 0.13, 0.10), 0.35, 0.60, 0.25, 6, 1, 201),
        ((0.28, 0.16, 0.24), (0.16, 0.12, -0.08), -0.28, 1.40, -0.22, 5, 0, 202),
        ((0.26, 0.14, 0.22), (-0.22, 0.09, -0.06), 0.42, 2.20, 0.18, 5, 2, 203),
        ((0.25, 0.15, 0.21), (0.04, 0.11, 0.24), -0.32, 0.90, 0.36, 6, 2, 204),
        ((0.24, 0.13, 0.20), (-0.34, 0.07, 0.22), 0.22, 1.85, -0.28, 5, 0, 205),
        ((0.24, 0.13, 0.22), (0.32, 0.075, -0.28), -0.18, 0.45, 0.30, 6, 1, 206),
        ((0.22, 0.12, 0.18), (0.02, 0.08, -0.34), 0.28, 2.75, -0.16, 5, 2, 207),
        ((0.21, 0.11, 0.19), (-0.42, 0.055, -0.16), -0.24, 1.10, 0.22, 6, 1, 208),
        ((0.22, 0.12, 0.18), (0.40, 0.06, 0.26), 0.18, 2.40, -0.34, 5, 2, 209),
        ((0.20, 0.11, 0.17), (-0.16, 0.065, 0.40), -0.26, 0.25, 0.20, 6, 0, 210),
        ((0.26, 0.16, 0.22), (0.04, 0.17, 0.00), 0.48, 1.70, -0.30, 5, 0, 211),
    ]
    outer_scatter = [
        ((0.15, 0.065, 0.13), (-0.64, 0.025, -0.32), 0.15, 0.8, 0.10, 5, 1, 301),
        ((0.14, 0.06, 0.12), (-0.54, 0.025, 0.44), -0.12, 1.9, 0.18, 6, 2, 302),
        ((0.16, 0.07, 0.13), (0.58, 0.028, -0.42), 0.20, 0.4, -0.14, 5, 0, 303),
        ((0.13, 0.055, 0.11), (0.66, 0.022, 0.18), -0.16, 2.5, 0.12, 6, 1, 304),
        ((0.14, 0.06, 0.12), (-0.24, 0.025, -0.62), 0.12, 1.3, -0.20, 5, 2, 305),
        ((0.15, 0.065, 0.12), (0.28, 0.025, 0.58), -0.18, 2.9, 0.14, 6, 0, 306),
        ((0.12, 0.05, 0.10), (-0.74, 0.02, 0.08), 0.10, 0.5, 0.22, 5, 0, 307),
        ((0.11, 0.048, 0.10), (0.14, 0.02, -0.72), -0.14, 1.7, -0.10, 6, 1, 308),
        ((0.12, 0.05, 0.11), (-0.06, 0.02, 0.70), 0.18, 2.2, 0.12, 5, 2, 309),
        ((0.10, 0.045, 0.09), (0.76, 0.018, -0.12), -0.10, 0.9, 0.18, 5, 2, 310),
        ((0.11, 0.048, 0.09), (-0.42, 0.02, -0.54), 0.22, 2.6, -0.14, 6, 0, 311),
        ((0.12, 0.052, 0.10), (0.48, 0.022, 0.52), -0.16, 1.1, 0.20, 5, 1, 312),
        ((0.09, 0.04, 0.08), (-0.68, 0.016, -0.56), 0.14, 0.3, -0.18, 5, 1, 313),
        ((0.09, 0.04, 0.08), (0.62, 0.016, 0.46), -0.12, 2.1, 0.15, 6, 2, 314),
        ((0.10, 0.042, 0.09), (-0.30, 0.018, 0.64), 0.16, 1.5, -0.12, 5, 0, 315),
        ((0.09, 0.038, 0.08), (0.38, 0.016, -0.60), -0.14, 0.7, 0.16, 6, 2, 316),
    ]
    for r_name, heavy in (('RUBBLE_HOUSE1', False), ('RUBBLE_HOUSE2', True), ('RUBBLE_INDUSTRIAL', True)):
        bm = bmesh.new()
        for size_xyz, pos, rx, ry, rz, sides, mi, seed in slabs + mid_chunks + outer_scatter:
            add_fractured_slab(bm, mi, size_xyz, pos, rx=rx, ry=ry, rz=rz, sides=sides, seed=seed)
        rebars = [(-0.04, 0.19, 0.12, 0.85, 0.4, 0.65), (0.22, 0.16, -0.06, -0.95, 1.2, -0.45)]
        if heavy:
            rebars += [(-0.22, 0.19, -0.16, 0.75, -0.8, -0.7), (0.08, 0.21, -0.02, -0.65, 0.3, 0.85)]
        for rx_p, ry_p, rz_p, rx, ry, rz in rebars:
            add_cone(bm, 3, 0.018, 0.018, 0.46, segments=6, pos_three=(rx_p, ry_p, rz_p), rx=rx, ry=ry, rz=rz)
        finalize_object(scene, r_name, bm, [m_rubble_dark, m_rubble_light, m_brick_rubble, m_bolt])

    # 8. TOW_CONTAINER (uses Prop_Painted for body)
    bm = bmesh.new()
    add_box(bm, 1, (0.86, 0.12, 1.62), (0, 0.06, 0))
    add_box(bm, 0, (0.80, 0.78, 1.50), (0, 0.51, 0))
    for z_off in (-0.45, -0.15, 0.15, 0.45):
        add_box(bm, 1, (0.84, 0.70, 0.05), (0, 0.51, z_off))
    for z_side in (-0.76, 0.76):
        add_box(bm, 1, (0.84, 0.82, 0.06), (0, 0.51, z_side))
    add_box(bm, 1, (0.24, 0.07, 0.22), (0, 0.24, 0.84))
    finalize_object(scene, 'TOW_CONTAINER', bm, [m_painted, m_steel])

    # 9. CARGO_BARGE (12.0m x 3.6m reference)
    bm = bmesh.new()
    L, W = 12.0, 3.6
    hull_top = 0.42
    deck_top = hull_top + 0.05
    add_box(bm, 0, (W, 0.70, L), (0, hull_top - 0.35, 0))
    add_box(bm, 1, (W + 0.06, 0.14, L + 0.06), (0, 0.02, 0))
    add_box(bm, 2, (W - 0.34, 0.10, L - 0.34), (0, deck_top - 0.05, 0))
    rail, rail_h = 0.15, 0.22
    rail_y = hull_top + rail_h / 2 - 0.02
    add_box(bm, 0, (rail, rail_h, L), (-(W - rail) / 2, rail_y, 0))
    add_box(bm, 0, (rail, rail_h, L), ((W - rail) / 2, rail_y, 0))
    add_box(bm, 0, (W - rail * 2, rail_h, rail), (0, rail_y, -(L - rail) / 2))
    add_box(bm, 0, (W - rail * 2, rail_h, rail), (0, rail_y, (L - rail) / 2))
    for zf in (-0.24, 0.08):
        add_box(bm, 3, (W * 0.66, 0.26, L * 0.26), (0, deck_top + 0.12, zf * L))
        add_box(bm, 1, (0.12, 0.08, L * 0.27), (0, deck_top + 0.27, zf * L))
    cabin_z = L * 0.38
    add_box(bm, 4, (W * 0.56, 0.80, 1.1), (0, deck_top + 0.39, cabin_z))
    add_box(bm, 5, (W * 0.58, 0.20, 1.12), (0, deck_top + 0.62, cabin_z))
    add_box(bm, 3, (W * 0.64, 0.07, 1.28), (0, deck_top + 0.83, cabin_z))
    add_box(bm, 0, (0.08, 0.70, 0.08), (0, deck_top + 1.20, cabin_z + 0.2))
    for bx in (-0.3, 0.3):
        add_cone(bm, 0, 0.09, 0.09, 0.22, segments=8, pos_three=(bx * W, deck_top + 0.1, -L * 0.44))
    finalize_object(scene, 'CARGO_BARGE', bm, [m_barge_hull, m_barge_stripe, m_barge_deck, m_barge_hatch, m_barge_cabin, m_barge_glass])

    os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format='GLB',
        use_selection=False,
        export_apply=True,
        export_yup=True,
        **GLTF_AO_EXPORT_OPTIONS,
    )
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
    print('EXPORTED_PROPS_GLB', OUT_GLB)


if __name__ == '__main__':
    build()
