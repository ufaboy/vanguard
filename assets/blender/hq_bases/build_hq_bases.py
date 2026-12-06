"""BATTLE TANK - Player Command Base & Enemy Stronghold Blender Build Script.

Builds `public/models/terrain/hq_bases.glb` containing three named root objects:
  - PLAYER_HQ: Player Command Base / Armored Repair Workshop (2x1 tile footprint)
  - ENEMY_HQ: Fortified Enemy Stronghold (2x2 tile footprint)
  - ENEMY_HQ_CRYSTAL: Floating crimson reactor crystal (centered at origin)

Coordinate mapping (Three.js Y-up via export_yup=True):
  Three.js (x, y, z) <-> Blender (x, -z, y)

Usage:
  blender --background --factory-startup --python assets/blender/hq_bases/build_hq_bases.py
"""

import math
import os
import sys
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
from surface_textures import apply_uvs, detail_material  # noqa: E402
from vertex_ao import GLTF_AO_EXPORT_OPTIONS, bake_vertex_ao  # noqa: E402

OUT_GLB = os.path.abspath(
    os.path.join(os.path.dirname(__file__), '..', '..', '..', 'public', 'models', 'terrain', 'hq_bases.glb')
)
OUT_BLEND = os.path.abspath(os.path.join(os.path.dirname(__file__), 'hq_bases.blend'))

OCT = math.pi / 8.0
APOTHEM = math.cos(OCT)


def to_blender(pos):
    return (pos[0], -pos[2], pos[1])


def make_hazard_mat(name, size=128):
    """Generates yellow/black diagonal hazard stripe texture."""
    img = bpy.data.images.new(f'{name}_img', width=size, height=size, alpha=False)
    pixels = [0.0] * (size * size * 4)
    for y in range(size):
        for x in range(size):
            stripe = ((x + y) // 16) % 2 == 0
            idx = (y * size + x) * 4
            if stripe:
                pixels[idx], pixels[idx + 1], pixels[idx + 2], pixels[idx + 3] = 0.85, 0.58, 0.04, 1.0
            else:
                pixels[idx], pixels[idx + 1], pixels[idx + 2], pixels[idx + 3] = 0.06, 0.07, 0.08, 1.0
    img.pixels.foreach_set(pixels)
    img.pack()
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    tex = mat.node_tree.nodes.new('ShaderNodeTexImage')
    tex.image = img
    mat.node_tree.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.70
    bsdf.inputs['Metallic'].default_value = 0.10
    mat['uv_mode'] = 'box'
    mat['uv_scale'] = 0.5
    return mat


def tag_faces(bm, verts_set, mat_idx):
    for f in bm.faces:
        if all(v in verts_set for v in f.verts):
            f.material_index = mat_idx


def three_euler_matrix(pos_three, yaw=0.0, pitch=0.0, roll=0.0):
    """Matches Three.js Euler(pitch, yaw, roll, 'YXZ') in Blender coordinates."""
    # Build Three.js YXZ rotation matrix, then conjugate into Blender (x, -z, y)
    r_three = Euler((pitch, yaw, roll), 'YXZ').to_matrix().to_4x4()
    # Basis change C: Three = C * Blender, C^-1 = C^T
    # Three(x, y, z) = (Bx, Bz, -By)
    c = Matrix((
        (1, 0, 0, 0),
        (0, 0, 1, 0),
        (0, -1, 0, 0),
        (0, 0, 0, 1),
    ))
    r_bl = c.inverted() @ r_three @ c
    return Matrix.Translation(to_blender(pos_three)) @ r_bl


def add_box(bm, mat_idx, size_xyz, pos_three, yaw=0.0, pitch=0.0, roll=0.0):
    m = three_euler_matrix(pos_three, yaw=yaw, pitch=pitch, roll=roll) @ Matrix.Diagonal((size_xyz[0], size_xyz[2], size_xyz[1], 1.0))
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=m)
    tag_faces(bm, set(ret['verts']), mat_idx)


def add_prism(bm, mat_idx, r_top, r_bot, height, segments=8, pos_three=(0, 0, 0), yaw=0.0, pitch=0.0, roll=0.0, rot_z_offset=OCT):
    m = three_euler_matrix(pos_three, yaw=yaw, pitch=pitch, roll=roll) @ Euler((0, 0, rot_z_offset), 'XYZ').to_matrix().to_4x4()
    ret = bmesh.ops.create_cone(
        bm, cap_ends=True, segments=segments, radius1=r_bot, radius2=r_top, depth=height, matrix=m
    )
    tag_faces(bm, set(ret['verts']), mat_idx)


def add_torus(bm, mat_idx, major_r, minor_r, seg_major=24, seg_minor=6, pos_three=(0, 0, 0)):
    """Builds a horizontal torus in Three.js XZ plane at pos_three."""
    bx, by, bz = to_blender(pos_three)
    ring_verts = []
    for i in range(seg_major):
        a = (i / seg_major) * math.tau
        ca, sa = math.cos(a), math.sin(a)
        loop = []
        for j in range(seg_minor):
            b = (j / seg_minor) * math.tau
            cb, sb = math.cos(b), math.sin(b)
            r = major_r + minor_r * cb
            vx = bx + r * ca
            vy = by + r * sa
            vz = bz + minor_r * sb
            loop.append(bm.verts.new((vx, vy, vz)))
        ring_verts.append(loop)
    for i in range(seg_major):
        ni = (i + 1) % seg_major
        for j in range(seg_minor):
            nj = (j + 1) % seg_minor
            f = bm.faces.new((ring_verts[i][j], ring_verts[ni][j], ring_verts[ni][nj], ring_verts[i][nj]))
            f.material_index = mat_idx


def add_sphere(bm, mat_idx, radius, pos_three, scale_xyz=(1.0, 1.0, 1.0), subdivisions=2):
    m = Matrix.Translation(to_blender(pos_three)) @ Matrix.Diagonal((scale_xyz[0], scale_xyz[2], scale_xyz[1], 1.0))
    ret = bmesh.ops.create_icosphere(bm, subdivisions=subdivisions, radius=radius, matrix=m)
    tag_faces(bm, set(ret['verts']), mat_idx)


def radial(angle, dist):
    return (math.sin(angle) * dist, math.cos(angle) * dist, angle)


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


def build_player_hq(scene, mats):
    """Builds PLAYER_HQ matching createCommandBaseBlock() footprint and silhouettes."""
    (
        APRON, WALL, ROOF, TRIM, HAZARD, RED, BAY, INTERIOR,
        CRANE, STEEL, FUEL, FUEL_CAP, CRATE, LAMP, TANK, TRACK, CABINET
    ) = range(17)

    bm = bmesh.new()
    W, D = 3.88, 2.04

    # Concrete apron + perimeter curbs + corner bollards
    add_box(bm, APRON, (W, 0.08, D), (0.0, 0.04, 0.0))
    for z in (-D / 2 + 0.06, D / 2 - 0.06):
        add_box(bm, TRIM, (0.65, 0.11, 0.1), (-0.15, 0.145, z))
        for x in (-1.45, 1.45):
            add_box(bm, TRIM, (0.9, 0.13, 0.1), (x, 0.155, z))
    for x in (-W / 2 + 0.06, W / 2 - 0.06):
        add_box(bm, TRIM, (0.1, 0.128, D - 0.24), (x, 0.146, 0.0))
        for z in (-0.45, 0.45):
            add_box(bm, LAMP, (0.02, 0.04, 0.16), (x + math.copysign(0.05, x), 0.16, z))
        for z in (-D / 2 + 0.1, D / 2 - 0.1):
            add_box(bm, TRIM, (0.16, 0.266, 0.16), (x - math.copysign(0.05, x), 0.207, z))

    # Dual-bay armored workshop shell
    HX, HW, HD = -0.15, 2.5, 1.5
    pier_w = 0.2
    wall_h = 1.15
    door_h = 0.76
    header_h = wall_h - door_h

    for x in (HX - HW / 2, HX, HX + HW / 2):
        pier_h = wall_h + (0.11 if x == HX else 0.3)
        add_box(bm, WALL, (pier_w, pier_h + 0.01, HD + 0.08), (x, 0.095 + pier_h / 2, 0.0))
        if x != HX:
            add_box(bm, TRIM, (pier_w + 0.04, 0.04, HD + 0.12), (x, 0.12 + pier_h, 0.0))
        for z in (-1, 1):
            add_box(bm, HAZARD, (pier_w + 0.01, 0.42, 0.02), (x, 0.33, z * (HD / 2 + 0.05)))

    add_box(bm, ROOF, (HW, 0.12, HD + 0.04), (HX, 0.1 + wall_h + 0.06, 0.0))
    for i in (-3, -2, -1, 1, 2, 3):
        add_box(bm, TRIM, (0.02, 0.02, HD - 0.1), (HX + (i * HW) / 8, 0.1 + wall_h + 0.13, 0.0))

    for z in (-1, 1):
        fz = z * (HD / 2 - 0.05)
        header_y = 0.1 + door_h + header_h / 2
        add_box(bm, WALL, (HW - 0.02, header_h, 0.12), (HX, header_y, fz))
        add_box(bm, RED, (HW + 0.01, 0.07, 0.13), (HX, header_y + 0.02, fz))
        for bx in (HX - HW / 4, HX + HW / 4):
            add_box(bm, LAMP, (0.22, 0.03, 0.05), (bx, 0.1 + door_h - 0.02, fz - z * 0.06))

    # Bays, ceiling lights, gantry cranes + hooks
    for bx in (HX - HW / 4, HX + HW / 4):
        add_box(bm, BAY, (HW / 2 - pier_w, 0.014, HD - 0.04), (bx, 0.108, 0.0))
        add_box(bm, INTERIOR, (HW / 2 - pier_w, 0.02, HD), (bx, 0.1 + wall_h - 0.015, 0.0))
        add_box(bm, CRANE, (HW / 2 - pier_w, 0.08, 0.1), (bx, 0.1 + door_h - 0.08, 0.0))
        add_box(bm, CRANE, (0.12, 0.08, 0.11), (bx + 0.12, 0.1 + door_h - 0.15, 0.0))
        add_box(bm, STEEL, (0.015, 0.12, 0.015), (bx + 0.12, 0.1 + door_h - 0.25, 0.0))
        add_box(bm, CRANE, (0.06, 0.05, 0.03), (bx + 0.12, 0.1 + door_h - 0.33, 0.0))
        for z in (-0.3, 0.3):
            add_box(bm, LAMP, (0.16, 0.025, 0.06), (bx, 0.1 + wall_h - 0.03, z))

    # Parked tank on service ramps in west bay
    tx, ty, tz, ts = HX - HW / 4, 0.11, 0.06, 0.95
    for z in (-0.26, 0.26):
        add_box(bm, STEEL, (0.9 * ts, 0.04 * ts, 0.12 * ts), (tx, ty + 0.02 * ts, tz + z * ts))
    for x in (-0.26, 0.26):
        add_box(bm, TRACK, (0.14 * ts, 0.15 * ts, 0.82 * ts), (tx + x * ts, ty + 0.13 * ts, tz))
    add_box(bm, TANK, (0.42 * ts, 0.14 * ts, 0.86 * ts), (tx, ty + 0.21 * ts, tz))
    add_box(bm, TANK, (0.67 * ts, 0.03 * ts, 0.78 * ts), (tx, ty + 0.215 * ts, tz))
    add_box(bm, TANK, (0.36 * ts, 0.13 * ts, 0.38 * ts), (tx, ty + 0.345 * ts, tz + 0.05 * ts))
    add_box(bm, TANK, (0.12 * ts, 0.05 * ts, 0.14 * ts), (tx + 0.08 * ts, ty + 0.43 * ts, tz + 0.08 * ts))
    add_prism(bm, TANK, 0.03 * ts, 0.035 * ts, 0.42 * ts, segments=8, pos_three=(tx, ty + 0.35 * ts, tz - 0.33 * ts), pitch=math.pi / 2)

    # East bay tool chest & parts cabinet
    tool_x = HX + HW / 2 - pier_w / 2 - 0.15
    add_box(bm, RED, (0.26, 0.21, 0.14), (tool_x, 0.195, -0.3))
    add_box(bm, STEEL, (0.27, 0.02, 0.15), (tool_x, 0.31, -0.3))
    add_box(bm, CABINET, (0.16, 0.37, 0.2), (tool_x + 0.03, 0.275, 0.32))

    # East apron fuel depot
    fuel_x = W / 2 - 0.36
    add_prism(bm, FUEL, 0.2, 0.2, 0.86, segments=16, pos_three=(fuel_x, 0.36, 0.0), pitch=math.pi / 2)
    for z in (-1, 1):
        add_sphere(bm, FUEL_CAP, 0.195, (fuel_x, 0.36, z * 0.42), scale_xyz=(1.0, 1.0, 0.35), subdivisions=2)
    for z in (-0.25, 0.25):
        add_box(bm, STEEL, (0.32, 0.15, 0.08), (fuel_x, 0.165, z))
    add_box(bm, FUEL_CAP, (0.08, 0.06, 0.08), (fuel_x, 0.58, -0.32))
    rail_y = 0.32
    for x in (fuel_x - 0.29, fuel_x + 0.29):
        add_box(bm, CRANE, (0.03, 0.03, 1.13), (x, rail_y, 0.0))
        for z in (-0.51, 0.0, 0.51):
            add_box(bm, CRANE, (0.018, rail_y - 0.074, 0.018), (x, 0.074 + (rail_y - 0.074) / 2, z))
    for z in (-0.545, 0.545):
        add_box(bm, CRANE, (0.56, 0.018, 0.018), (fuel_x, rail_y, z))

    # West apron ammunition crates
    crate_x = -W / 2 + 0.3
    add_box(bm, CRATE, (0.36, 0.318, 0.42), (crate_x, 0.241, 0.26))
    add_box(bm, CRATE, (0.26, 0.218, 0.26), (crate_x + 0.02, 0.191, -0.3), yaw=0.25)
    add_box(bm, CRATE, (0.22, 0.16, 0.24), (crate_x - 0.01, 0.48, 0.24), yaw=-0.15)

    return finalize_object(scene, 'PLAYER_HQ', bm, mats)


def build_enemy_hq(scene, mats):
    """Builds ENEMY_HQ matching enemy-stronghold.js + ENEMY_HQ_CRYSTAL."""
    STONE, METAL, WALL, GLOW, HAZARD, BARRIER, BANNER, RAIL, DOME, DISH, LAMP, PAD = range(12)

    bm = bmesh.new()
    PODIUM_H = 0.75
    PODIUM_BOT = 1.0
    PODIUM_TOP = 0.97

    # Ground pad
    add_prism(bm, PAD, 1.3, 1.3, 0.02, segments=48, pos_three=(0.0, 0.01, 0.0), rot_z_offset=0.0)

    # Concrete podium + hazard lip + lit slits
    podium_slope = math.atan((PODIUM_BOT - PODIUM_TOP) / PODIUM_H)
    add_prism(bm, STONE, PODIUM_TOP * math.sqrt(2), PODIUM_BOT * math.sqrt(2), PODIUM_H, segments=4, pos_three=(0, PODIUM_H / 2, 0), rot_z_offset=math.pi / 4)
    add_prism(bm, HAZARD, (PODIUM_TOP + 0.018) * math.sqrt(2), (PODIUM_TOP + 0.02) * math.sqrt(2), 0.07, segments=4, pos_three=(0, PODIUM_H - 0.04, 0), rot_z_offset=math.pi / 4)
    for k in range(4):
        angle = (k * math.pi) / 2
        for lat in (-0.55, 0.0, 0.55):
            d = PODIUM_TOP + (PODIUM_BOT - PODIUM_TOP) * 0.55 + 0.006
            add_box(bm, GLOW, (0.22, 0.04, 0.02), (math.sin(angle) * d + math.cos(angle) * lat, PODIUM_H * 0.45, math.cos(angle) * d - math.sin(angle) * lat), yaw=angle, pitch=-podium_slope)

    lift = PODIUM_H - 0.01

    # Tier 1 sloped bastion ring
    T1_H, T1_BOT, T1_TOP = 0.8, 1.04, 0.9
    t1_r = lambda y: T1_BOT - ((T1_BOT - T1_TOP) * y) / T1_H
    t1_slope = math.atan((T1_BOT - T1_TOP) / T1_H)
    add_prism(bm, STONE, T1_TOP, T1_BOT, T1_H, segments=8, pos_three=(0, lift + T1_H / 2, 0))
    add_prism(bm, HAZARD, t1_r(0.16) + 0.012, t1_r(0.06) + 0.012, 0.1, segments=8, pos_three=(0, lift + 0.11, 0))
    add_torus(bm, RAIL, T1_TOP - 0.04, 0.012, seg_major=8, seg_minor=4, pos_three=(0, lift + T1_H + 0.08, 0))
    for angle in (math.pi / 2, math.pi, -math.pi / 2):
        for lat in (-0.22, 0.22):
            d = t1_r(0.5) * APOTHEM + 0.006
            add_box(bm, GLOW, (0.16, 0.035, 0.02), (math.sin(angle) * d + math.cos(angle) * lat, lift + 0.5, math.cos(angle) * d - math.sin(angle) * lat), yaw=angle, pitch=-t1_slope)

    # Blast gate (front +Z)
    GATE_W, GATE_H, GATE_FRONT = 0.72, 0.74, 1.07
    DOOR_W, DOOR_H = 0.5, 0.58
    add_box(bm, STONE, (GATE_W, GATE_H - 0.01, 0.34), (0, lift + (GATE_H - 0.01) / 2 + 0.01, GATE_FRONT - 0.17))
    add_box(bm, METAL, (GATE_W + 0.12, 0.09, 0.42), (0, lift + GATE_H + 0.02, GATE_FRONT - 0.16))
    add_box(bm, METAL, (DOOR_W, DOOR_H, 0.03), (0, lift + DOOR_H / 2, GATE_FRONT - 0.006))
    add_box(bm, HAZARD, (DOOR_W - 0.02, 0.05, 0.014), (0, lift + 0.03, GATE_FRONT + 0.042))
    add_box(bm, GLOW, (DOOR_W + 0.06, 0.03, 0.02), (0, lift + DOOR_H + 0.015, GATE_FRONT + 0.022))
    for s in (-1, 1):
        add_box(bm, GLOW, (0.03, DOOR_H, 0.02), (s * (DOOR_W / 2 + 0.015), lift + DOOR_H / 2, GATE_FRONT + 0.012))
        add_box(bm, GLOW, (0.11, 0.022, 0.02), (s * 0.045, lift + DOOR_H + 0.08, GATE_FRONT + 0.01 + (0.006 if s > 0 else 0)), roll=s * 0.5)
        add_box(bm, STONE, (0.16, 0.66, 0.4), (s * (GATE_W / 2 + 0.06), lift + 0.3, GATE_FRONT - 0.2), pitch=-0.32)
    add_box(bm, GLOW, (0.012, DOOR_H - 0.04, 0.012), (0, lift + DOOR_H / 2, GATE_FRONT + 0.022))
    for y in (0.2, 0.38):
        add_box(bm, GLOW, (DOOR_W - 0.08, 0.012, 0.012), (0, lift + y, GATE_FRONT + 0.016))

    # Corner bastion towers
    TW_H, TW_BOT, TW_TOP, TW_DIST = 1.35, 0.23, 0.18, 0.86
    tw_r = lambda y: TW_BOT - ((TW_BOT - TW_TOP) * y) / TW_H
    towers = [(math.sin(a) * TW_DIST, math.cos(a) * TW_DIST) for a in (math.pi / 4, -math.pi / 4, 3 * math.pi / 4, -3 * math.pi / 4)]
    for tx, tz in towers:
        add_prism(bm, STONE, TW_TOP, TW_BOT, TW_H - 0.015, segments=8, pos_three=(tx, lift + (TW_H - 0.015) / 2 + 0.015, tz))
        add_prism(bm, GLOW, tw_r(0.97) + 0.006, tw_r(1.01) + 0.006, 0.04, segments=8, pos_three=(tx, lift + 0.99, tz))
        add_prism(bm, HAZARD, tw_r(1.27) + 0.006, tw_r(1.2) + 0.006, 0.07, segments=8, pos_three=(tx, lift + 1.235, tz))
        add_prism(bm, METAL, 0.21, 0.2, 0.07, segments=8, pos_three=(tx, lift + TW_H + 0.025, tz))

    tw_top_y = TW_H + 0.06
    for tx, tz in towers:
        if tz > 0:
            add_box(bm, BANNER, (0.22, 0.5, 0.015), (tx, lift + 0.62, tz + tw_r(0.62) * APOTHEM + 0.012), pitch=-math.atan((TW_BOT - TW_TOP) / TW_H))
            add_box(bm, METAL, (0.03, 0.17, 0.03), (tx, lift + tw_top_y + 0.075, tz))
            add_box(bm, GLOW, (0.14, 0.08, 0.03), (tx, lift + tw_top_y + 0.18, tz + 0.01))
            add_sphere(bm, LAMP, 0.024, (tx, lift + tw_top_y + 0.245, tz), subdivisions=1)

    # Rear-left tower radar dish
    tx, tz = towers[3]
    add_prism(bm, METAL, 0.025, 0.035, 0.23, segments=6, pos_three=(tx, lift + tw_top_y + 0.105, tz))
    yaw = math.atan2(tx, tz)
    pitch = 0.6
    add_prism(bm, DISH, 0.17, 0.03, 0.09, segments=16, pos_three=(tx, lift + tw_top_y + 0.24, tz), yaw=yaw, pitch=pitch)
    axis = (math.sin(pitch) * math.sin(yaw), math.cos(pitch), math.sin(pitch) * math.cos(yaw))
    add_prism(bm, METAL, 0.008, 0.008, 0.18, segments=4, pos_three=(tx + axis[0] * 0.11, lift + tw_top_y + 0.22 + axis[1] * 0.11, tz + axis[2] * 0.11), yaw=yaw, pitch=pitch)
    add_sphere(bm, LAMP, 0.024, (tx + axis[0] * 0.21, lift + tw_top_y + 0.22 + axis[1] * 0.21, tz + axis[2] * 0.21), subdivisions=1)

    # Rear-right tower comm mast
    tx, tz = towers[2]
    add_prism(bm, METAL, 0.02, 0.07, 0.63, segments=4, pos_three=(tx, lift + tw_top_y + 0.305, tz))
    for dy, angle in ((0.2, 0.4), (0.33, 2.5), (0.44, -1.6)):
        add_prism(bm, DISH, 0.06, 0.06, 0.02, segments=12, pos_three=(tx + math.sin(angle) * 0.07, lift + tw_top_y + dy, tz + math.cos(angle) * 0.07), yaw=angle, pitch=math.pi / 2)
    add_sphere(bm, LAMP, 0.024, (tx, lift + tw_top_y + 0.64, tz), subdivisions=1)

    # Tier 1 deck domes + crates
    for angle in (0.38, -0.38):
        px, pz, _ = radial(angle, 0.74)
        add_prism(bm, METAL, 0.12, 0.13, 0.08, segments=12, pos_three=(px, lift + T1_H + 0.03, pz))
        add_torus(bm, GLOW, 0.12, 0.012, seg_major=16, seg_minor=4, pos_three=(px, lift + T1_H + 0.07, pz))
        add_sphere(bm, DOME, 0.105, (px, lift + T1_H + 0.075, pz), scale_xyz=(1.0, 0.8, 1.0), subdivisions=1)
    for x in (-0.28, 0.28):
        add_box(bm, METAL, (0.12, 0.11, 0.12), (x, lift + T1_H + 0.045, -0.76))

    # Tier 2 dark command block
    T2_BASE, T2_H, T2_BOT, T2_TOP = T1_H - 0.02, 0.57, 0.66, 0.56
    t2_r = lambda y: T2_BOT - ((T2_BOT - T2_TOP) * (y - T2_BASE)) / T2_H
    t2_slope = math.atan((T2_BOT - T2_TOP) / T2_H)
    t2_top = T2_BASE + T2_H
    add_prism(bm, WALL, T2_TOP, T2_BOT, T2_H, segments=8, pos_three=(0, lift + T2_BASE + T2_H / 2, 0))
    add_torus(bm, RAIL, T2_TOP - 0.03, 0.01, seg_major=8, seg_minor=4, pos_three=(0, lift + t2_top + 0.07, 0))
    for dy in (0.16, 0.23, 0.3):
        y = T2_BASE + dy
        add_box(bm, GLOW, (0.2, 0.025, 0.02), (0, lift + y, t2_r(y) * APOTHEM + 0.008), pitch=-t2_slope)

    # Central spire + side fins + crown cage
    SP_BASE, SP_H, SP_BOT, SP_TOP = t2_top - 0.01, 1.31, 0.42, 0.22
    sp_r = lambda y: SP_BOT - ((SP_BOT - SP_TOP) * (y - SP_BASE)) / SP_H
    sp_slope = math.atan((SP_BOT - SP_TOP) / SP_H)
    sp_top = SP_BASE + SP_H
    add_prism(bm, METAL, SP_TOP, SP_BOT, SP_H, segments=8, pos_three=(0, lift + SP_BASE + SP_H / 2, 0))
    banner_y = SP_BASE + 0.55
    add_box(bm, BANNER, (0.28, 0.66, 0.015), (0, lift + banner_y, sp_r(banner_y) * APOTHEM + 0.012), pitch=-sp_slope)
    for angle in (math.pi / 4, -math.pi / 4, 3 * math.pi / 4, -3 * math.pi / 4):
        px, pz, pyaw = radial(angle, sp_r(SP_BASE + 0.52) * APOTHEM + 0.006)
        add_box(bm, GLOW, (0.035, 0.7, 0.015), (px, lift + SP_BASE + 0.52, pz), yaw=pyaw, pitch=-sp_slope)
    fin_lean = 0.16
    for s in (-1, 1):
        roll = s * fin_lean
        add_box(bm, METAL, (0.07, 1.25, 0.24), (s * 0.48, lift + t2_top + 0.64, 0), roll=roll)
        add_box(bm, GLOW, (0.012, 0.9, 0.05), (s * (0.48 + 0.04 * math.cos(fin_lean)), lift + t2_top + 0.64 + 0.04 * math.sin(fin_lean), 0), roll=roll)

    add_prism(bm, METAL, 0.26, 0.23, 0.13, segments=8, pos_three=(0, lift + sp_top + 0.055, 0))
    add_torus(bm, GLOW, 0.25, 0.022, seg_major=24, seg_minor=6, pos_three=(0, lift + sp_top + 0.13, 0))
    for k in range(4):
        px, pz, pyaw = radial(math.pi / 4 + k * math.pi / 2, 0.2)
        add_box(bm, METAL, (0.035, 0.5, 0.035), (px, lift + sp_top + 0.38, pz), yaw=pyaw)
    add_torus(bm, GLOW, 0.2, 0.018, seg_major=24, seg_minor=6, pos_three=(0, lift + sp_top + 0.6, 0))
    add_prism(bm, METAL, 0.012, 0.03, 0.55, segments=6, pos_three=(0, lift + sp_top + 0.88, 0))
    add_sphere(bm, LAMP, 0.024, (0, lift + sp_top + 1.17, 0), subdivisions=1)
    for s in (-1, 1):
        add_prism(bm, METAL, 0.01, 0.02, 0.3, segments=6, pos_three=(s * 0.12, lift + sp_top + 0.75, 0))
        add_sphere(bm, LAMP, 0.024, (s * 0.12, lift + sp_top + 0.91, 0), subdivisions=1)

    # Ground-level approach stairs, barriers, bollards
    stair_w = GATE_W - 0.08
    add_box(bm, STONE, (GATE_W + 0.2, PODIUM_H - 0.01, 0.14), (0, (PODIUM_H - 0.01) / 2 + 0.01, PODIUM_BOT + 0.07))
    for k in range(1, 4):
        top = PODIUM_H * (1 - k / 4)
        add_box(bm, STONE, (stair_w, top - 0.008, 0.08), (0, (top + 0.008) / 2, PODIUM_BOT + 0.14 + (k - 0.5) * 0.08))
        add_box(bm, HAZARD, (stair_w - 0.02, 0.012, 0.02), (0, top + 0.002, PODIUM_BOT + 0.14 + (k - 1) * 0.08 + 0.02))
    for s in (-1, 1):
        add_box(bm, BARRIER, (0.3, 0.13, 0.09), (s * 0.76, 0.065, 1.24), yaw=s * 0.35)
        for bx, bz in ((0.5, 1.22), (0.98, 1.12)):
            add_prism(bm, METAL, 0.025, 0.03, 0.16, segments=8, pos_three=(s * bx, 0.08, bz))
            add_sphere(bm, LAMP, 0.024, (s * bx, 0.18, bz), subdivisions=1)

    finalize_object(scene, 'ENEMY_HQ', bm, mats)

    # ENEMY_HQ_CRYSTAL (octahedron centered at origin)
    bm_c = bmesh.new()
    ret = bmesh.ops.create_icosphere(bm_c, subdivisions=0, radius=0.17)
    tag_faces(bm_c, set(ret['verts']), 0)
    crystal_mat = detail_material('EnemyHQ_Crystal', None, 0xEF4444, roughness=0.15, metallic=0.1, emissive_hex=0xDC2626, emissive_strength=1.8)
    finalize_object(scene, 'ENEMY_HQ_CRYSTAL', bm_c, [crystal_mat], ground=False)


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene

    player_mats = [
        detail_material('HQ_Apron', 'asphalt', 0x475569, scale=0.6, roughness=0.90, metallic=0.05),
        detail_material('HQ_Wall', 'concrete', 0x4B5563, scale=0.8, roughness=0.72, metallic=0.22),
        detail_material('HQ_Roof', 'corrugated', 0x334155, scale=0.7, roughness=0.58, metallic=0.45),
        detail_material('HQ_Trim', 'steel', 0x1E293B, scale=1.2, roughness=0.48, metallic=0.68),
        make_hazard_mat('HQ_Hazard'),
        detail_material('HQ_Red', 'paint', 0xB91C1C, scale=1, roughness=0.55, metallic=0.25),
        detail_material('HQ_Bay', 'steel', 0x1E293B, scale=0.8, roughness=0.82, metallic=0.18),
        detail_material('HQ_Interior', 'concrete', 0x0F172A, scale=0.8, roughness=0.90, metallic=0.10),
        detail_material('HQ_Crane', 'paint', 0xEAB308, scale=1.2, roughness=0.45, metallic=0.30),
        detail_material('HQ_Steel', 'steel', 0x94A3B8, scale=1.5, roughness=0.35, metallic=0.80),
        detail_material('HQ_Fuel', 'paint', 0x64748B, scale=1, roughness=0.42, metallic=0.55),
        detail_material('HQ_FuelCap', 'paint', 0xDC2626, scale=1.5, roughness=0.45, metallic=0.35),
        detail_material('HQ_Crate', 'paint', 0x556B2F, scale=1.2, roughness=0.78, metallic=0.10),
        detail_material('HQ_Lamp', None, 0xFFF7D6, roughness=0.30, metallic=0.0, emissive_hex=0xFDE047, emissive_strength=1.6),
        detail_material('HQ_Tank', 'paint', 0x3F6212, scale=1.2, roughness=0.58, metallic=0.22),
        detail_material('HQ_Track', 'steel', 0x18181B, scale=2, roughness=0.85, metallic=0.25),
        detail_material('HQ_Cabinet', 'paint', 0x3F5E4D, scale=1.2, roughness=0.62, metallic=0.28),
    ]

    enemy_mats = [
        detail_material('EnemyHQ_Stone', 'concrete', 0x4A525D, scale=0.8, roughness=0.88, metallic=0.05),
        detail_material('EnemyHQ_Metal', 'steel', 0x2B313A, scale=1, roughness=0.55, metallic=0.55),
        detail_material('EnemyHQ_Wall', 'steel', 0x333942, scale=0.8, roughness=0.50, metallic=0.60),
        detail_material('EnemyHQ_Glow', None, 0x991B1B, roughness=0.40, metallic=0.10, emissive_hex=0xFF1010, emissive_strength=1.5),
        make_hazard_mat('EnemyHQ_Hazard'),
        detail_material('EnemyHQ_Barrier', 'concrete', 0x525866, scale=1, roughness=0.75, metallic=0.08),
        detail_material('EnemyHQ_Banner', None, 0x991B1B, roughness=0.80, metallic=0.05, emissive_hex=0x7F1D1D, emissive_strength=0.35),
        detail_material('EnemyHQ_Rail', 'paint', 0xEAB308, scale=1.2, roughness=0.50, metallic=0.30),
        detail_material('EnemyHQ_Dome', None, 0x7F1D1D, roughness=0.20, metallic=0.10, emissive_hex=0xFF1A1A, emissive_strength=1.1),
        detail_material('EnemyHQ_Dish', 'paint', 0xCBD5E1, scale=1, roughness=0.50, metallic=0.40),
        detail_material('EnemyHQ_Lamp', None, 0x330000, roughness=0.30, metallic=0.0, emissive_hex=0xFF2020, emissive_strength=2.5),
        detail_material('EnemyHQ_Pad', 'asphalt', 0x262B33, scale=0.6, roughness=0.90, metallic=0.05),
    ]

    build_player_hq(scene, player_mats)
    build_enemy_hq(scene, enemy_mats)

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
    print('EXPORTED_HQ_BASES_GLB', OUT_GLB)


if __name__ == '__main__':
    build()
