"""BATTLE TANK - Garage / Heavy Vehicle Maintenance Bay Blender Build Script.

Builds `public/models/garage_stage.glb` with two root groups:
  - Garage_Main: floor slab, inspection pit, rails, hazard perimeter, left wall,
    gantry columns, overhead 20T bridge crane + trolley/cable/hook, overhead lights,
    mobile red tool trolley, hydraulic jack, gas cylinders + hose, spare roadwheels.
  - Garage_Rear: rear wall with vertical ribs & dado band, two workbenches with
    drawers & pegboard tool racks, lockers, and bay signage.

Coordinate mapping (Three.js Y-up via export_yup=True):
  Three.js (x, y, z) <-> Blender (x, -z, y)

Usage:
  blender --background --factory-startup --python assets/blender/garage/build_garage.py
"""

import math
import os
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

OUT_GLB = os.path.abspath(
    os.path.join(os.path.dirname(__file__), '..', '..', '..', 'public', 'models', 'garage_stage.glb')
)
OUT_BLEND = os.path.abspath(os.path.join(os.path.dirname(__file__), 'garage_stage.blend'))


def to_blender(pos):
    """Converts Three.js (x, y, z) to Blender (x, -z, y)."""
    return (pos[0], -pos[2], pos[1])


def make_pbr_mat(name, hex_color, roughness=0.8, metallic=0.0, emissive_hex=None, emissive_strength=1.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    r = ((hex_color >> 16) & 0xFF) / 255.0
    g = ((hex_color >> 8) & 0xFF) / 255.0
    b = (hex_color & 0xFF) / 255.0
    # sRGB -> linear approximation
    lin = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    bsdf.inputs['Base Color'].default_value = (lin(r), lin(g), lin(b), 1.0)
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metallic
    if emissive_hex is not None:
        er = ((emissive_hex >> 16) & 0xFF) / 255.0
        eg = ((emissive_hex >> 8) & 0xFF) / 255.0
        eb = (emissive_hex & 0xFF) / 255.0
        bsdf.inputs['Emission Color'].default_value = (lin(er), lin(eg), lin(eb), 1.0)
        bsdf.inputs['Emission Strength'].default_value = emissive_strength
    return mat


def make_floor_texture_mat(name, size=512):
    """Generates a tiled concrete workshop floor texture directly in Blender."""
    img = bpy.data.images.new(f'{name}_img', width=size, height=size, alpha=False)
    pixels = [0.0] * (size * size * 4)

    seed = 481
    def rnd():
        nonlocal seed
        seed = (seed * 1664525 + 1013904223) & 0xFFFFFFFF
        return seed / 4294967296.0

    # Base concrete color (#484e4c)
    br, bg, bb = 0x48 / 255.0, 0x4e / 255.0, 0x4c / 255.0
    for i in range(size * size):
        n = (rnd() - 0.5) * 0.035
        idx = i * 4
        pixels[idx] = max(0.0, min(1.0, br + n))
        pixels[idx + 1] = max(0.0, min(1.0, bg + n))
        pixels[idx + 2] = max(0.0, min(1.0, bb + n))
        pixels[idx + 3] = 1.0

    # Subtle grime patches
    for _ in range(28):
        cx = int(rnd() * size)
        cy = int(rnd() * size)
        rad = int(size * (0.04 + rnd() * 0.09))
        dark = rnd() > 0.35
        delta = -0.055 if dark else 0.03
        r2 = rad * rad
        for dy in range(-rad, rad + 1):
            py = cy + dy
            if py < 0 or py >= size:
                continue
            for dx in range(-rad, rad + 1):
                px = cx + dx
                if px < 0 or px >= size:
                    continue
                d2 = dx * dx + dy * dy
                if d2 < r2:
                    falloff = 1.0 - math.sqrt(d2) / rad
                    idx = (py * size + px) * 4
                    pixels[idx] = max(0.0, min(1.0, pixels[idx] + delta * falloff))
                    pixels[idx + 1] = max(0.0, min(1.0, pixels[idx + 1] + delta * falloff))
                    pixels[idx + 2] = max(0.0, min(1.0, pixels[idx + 2] + delta * falloff))

    # Expansion joints (8x8 grid)
    step = size // 8
    for k in range(8):
        p = k * step
        for t in range(size):
            for offset, col in ((0, 0.16), (1, 0.16), (2, 0.38)):
                x = (p + offset) % size
                idx_v = (t * size + x) * 4
                pixels[idx_v] = col
                pixels[idx_v + 1] = col + 0.01
                pixels[idx_v + 2] = col
                idx_h = (x * size + t) * 4
                pixels[idx_h] = col
                pixels[idx_h + 1] = col + 0.01
                pixels[idx_h + 2] = col

    img.pixels.foreach_set(pixels)
    img.pack()

    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    tex = nt.nodes.new('ShaderNodeTexImage')
    tex.image = img
    nt.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.88
    bsdf.inputs['Metallic'].default_value = 0.02
    return mat


def add_box(bm, mat_idx, size_xyz, pos_three, rot_three=(0.0, 0.0, 0.0)):
    """Adds a box in Three.js dimensions (w, h, d) and position (x, y, z)."""
    sx, sy, sz = size_xyz[0], size_xyz[2], size_xyz[1]
    bx, by, bz = to_blender(pos_three)
    # Three.js Euler(rx, ry, rz) -> Blender (rx, -rz, ry)
    rot = Euler((rot_three[0], -rot_three[2], rot_three[1]), 'XYZ').to_matrix().to_4x4()
    mat = Matrix.Translation((bx, by, bz)) @ rot @ Matrix.Diagonal((sx, sy, sz, 1.0))
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=mat)
    verts = set(ret['verts'])
    for f in bm.faces:
        if all(v in verts for v in f.verts):
            f.material_index = mat_idx


def add_cyl(bm, mat_idx, radius, height, pos_three, rot_three=(0.0, 0.0, 0.0), segments=14):
    """Adds a vertical (Three.js Y) cylinder at Three.js pos."""
    bx, by, bz = to_blender(pos_three)
    rot = Euler((rot_three[0], -rot_three[2], rot_three[1]), 'XYZ').to_matrix().to_4x4()
    mat = Matrix.Translation((bx, by, bz)) @ rot
    ret = bmesh.ops.create_cone(
        bm, cap_ends=True, segments=segments, radius1=radius, radius2=radius, depth=height, matrix=mat
    )
    verts = set(ret['verts'])
    for f in bm.faces:
        if all(v in verts for v in f.verts):
            f.material_index = mat_idx


def add_cable(bm, mat_idx, points_three, radius=0.025, segments=8):
    """Adds segmented cylindrical tube along Three.js polyline."""
    pts = [Vector(to_blender(p)) for p in points_three]
    for i in range(len(pts) - 1):
        a, b = pts[i], pts[i + 1]
        d = b - a
        length = d.length
        if length < 1e-4:
            continue
        mid = (a + b) * 0.5
        quat = Vector((0, 0, 1)).rotation_difference(d.normalized())
        mat = Matrix.Translation(mid) @ quat.to_matrix().to_4x4()
        ret = bmesh.ops.create_cone(
            bm, cap_ends=True, segments=segments, radius1=radius, radius2=radius, depth=length + radius * 0.5, matrix=mat
        )
        verts = set(ret['verts'])
        for f in bm.faces:
            if all(v in verts for v in f.verts):
                f.material_index = mat_idx


def finalize_mesh(scene, name, bm, mats, parent=None):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f'{name}_Mesh')
    bm.to_mesh(mesh)
    bm.free()
    for m in mats:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene

    mats = [
        make_pbr_mat('Garage_Wall', 0x293436, roughness=0.82, metallic=0.05),      # 0
        make_pbr_mat('Garage_Steel', 0x3C494C, roughness=0.45, metallic=0.70),     # 1
        make_pbr_mat('Garage_Dark', 0x111B1F, roughness=0.75, metallic=0.15),      # 2
        make_pbr_mat('Garage_Yellow', 0xC8993E, roughness=0.65, metallic=0.20),    # 3
        make_pbr_mat('Garage_Cabinet', 0x40544F, roughness=0.65, metallic=0.30),   # 4
        make_pbr_mat('Garage_Red', 0xA8482C, roughness=0.58, metallic=0.25),       # 5
        make_pbr_mat('Garage_Rubber', 0x171B1B, roughness=0.90, metallic=0.02),    # 6
        make_pbr_mat('Garage_Light', 0xE7DDBC, roughness=0.30, metallic=0.0, emissive_hex=0xE7DDBC, emissive_strength=1.6),  # 7
        make_floor_texture_mat('Garage_Floor', size=512),                          # 8
        make_pbr_mat('Garage_Sign_Main', 0xD8DBCE, roughness=0.78, metallic=0.0),  # 9
        make_pbr_mat('Garage_Sign_Sub', 0xB1BCB5, roughness=0.78, metallic=0.0),   # 10
    ]
    WALL, STEEL, DARK, YELLOW, CABINET, RED, RUBBER, LIGHT, FLOOR, SIGN_MAIN, SIGN_SUB = range(11)

    # --- Garage_Main ---
    main_root = bpy.data.objects.new('Garage_Main', None)
    scene.collection.objects.link(main_root)

    # Separate floor object with planar top UVs for the concrete tile texture
    bm_floor = bmesh.new()
    add_box(bm_floor, 0, (12.0, 0.18, 13.0), (0.0, -0.12, 0.0))
    uv_layer = bm_floor.loops.layers.uv.verify()
    for f in bm_floor.faces:
        for loop in f.loops:
            v = loop.vert.co
            loop[uv_layer].uv = ((v.x + 6.0) / 12.0, (v.y + 6.5) / 13.0)
    finalize_mesh(scene, 'Garage_Floor_Mesh', bm_floor, [mats[FLOOR]], parent=main_root)

    bm_main = bmesh.new()
    # Left wall
    add_box(bm_main, WALL, (0.2, 4.8, 9.6), (-5.9, 2.3, 0.0))

    # Gantry columns and crane rails
    for x in (-4.1, 4.1):
        add_box(bm_main, STEEL, (0.28, 4.8, 0.35), (x, 2.3, -2.0))
        add_box(bm_main, YELLOW, (0.30, 0.80, 0.37), (x, 0.40, -2.0))
        add_box(bm_main, STEEL, (0.35, 0.25, 7.0), (x, 4.25, -0.5))

    # Overhead 20T bridge crane + trolley + cable + hook
    add_box(bm_main, YELLOW, (8.6, 0.40, 0.36), (0.0, 4.15, -1.8))
    add_box(bm_main, DARK, (0.65, 0.40, 0.65), (-1.8, 3.85, -1.8))
    add_cyl(bm_main, STEEL, 0.025, 1.5, (-1.8, 2.95, -1.8), segments=10)
    add_cable(bm_main, YELLOW, [(-1.8, 2.2, -1.8), (-1.8, 1.98, -1.8), (-1.65, 1.96, -1.8), (-1.57, 2.1, -1.8)], radius=0.035)
    add_box(bm_main, DARK, (1.05, 0.25, 0.03), (0.7, 4.15, -1.60))

    # Service rails, recessed inspection channel, and hazard-stripe bay boundary
    add_box(bm_main, DARK, (0.58, 0.025, 4.6), (0.0, -0.006, 0.0))
    for x in (-0.7, 0.7):
        add_box(bm_main, STEEL, (0.43, 0.035, 4.7), (x, 0.005, 0.0))
    for x in (-1.75, 1.75):
        add_box(bm_main, YELLOW, (0.055, 0.012, 5.4), (x, 0.007, 0.0))
        for i in range(18):
            add_box(bm_main, YELLOW, (0.24, 0.012, 0.10), (x + (0.18 if x > 0 else -0.18), 0.009, -2.5 + i * 0.3), rot_three=(0.0, -0.6, 0.0))
    for z in (-2.7, 2.7):
        add_box(bm_main, YELLOW, (3.55, 0.012, 0.055), (0.0, 0.007, z))

    # Mobile red tool trolley on 4 casters
    add_box(bm_main, RED, (0.75, 0.75, 0.48), (-2.7, 0.50, 1.2))
    add_box(bm_main, STEEL, (0.83, 0.06, 0.56), (-2.7, 0.90, 1.2))
    for row in range(4):
        add_box(bm_main, STEEL, (0.57, 0.025, 0.03), (-2.7, 0.35 + row * 0.13, 1.46))
    for dx in (-0.26, 0.26):
        for dz in (-0.16, 0.16):
            add_cyl(bm_main, RUBBER, 0.09, 0.07, (-2.7 + dx, 0.13, 1.2 + dz), rot_three=(0.0, 0.0, math.pi / 2), segments=10)

    # Hydraulic floor jack
    add_box(bm_main, YELLOW, (0.35, 0.16, 0.65), (2.6, 0.10, 1.7))
    add_box(bm_main, STEEL, (0.035, 0.95, 0.035), (2.6, 0.60, 1.95), rot_three=(0.3, 0.0, 0.0))

    # Gas cylinders + hose
    for x in (2.8, 3.2):
        add_cyl(bm_main, CABINET, 0.16, 1.15, (x, 0.65, -1.6), segments=14)
        add_cyl(bm_main, STEEL, 0.055, 0.18, (x, 1.32, -1.6), segments=10)
    add_cable(bm_main, RUBBER, [(3.0, 0.08, -1.6), (2.35, 0.035, -0.9), (2.7, 0.03, 0.1), (2.15, 0.035, 0.7)], radius=0.022)

    # Overhead light strips
    for x in (-2.6, 2.6):
        add_box(bm_main, LIGHT, (0.12, 0.06, 3.2), (x, 4.0, 0.2))

    finalize_mesh(scene, 'Garage_Main_Mesh', bm_main, mats, parent=main_root)

    # --- Garage_Rear (cutaway when camera z <= -3) ---
    rear_root = bpy.data.objects.new('Garage_Rear', None)
    scene.collection.objects.link(rear_root)

    bm_rear = bmesh.new()
    # Rear wall, vertical ribs, dark dado band
    add_box(bm_rear, WALL, (12.0, 4.8, 0.2), (0.0, 2.3, -4.8))
    x = -5.6
    while x <= 5.65:
        add_box(bm_rear, STEEL, (0.025, 3.4, 0.06), (x, 2.7, -4.66))
        x += 0.7
    add_box(bm_rear, DARK, (12.0, 0.8, 0.05), (0.0, 0.45, -4.66))

    # Workbenches, drawers, pegboard tool racks, tool boxes
    for x in (-3.0, 2.7):
        add_box(bm_rear, CABINET, (2.1, 0.78, 0.85), (x, 0.40, -3.8))
        add_box(bm_rear, STEEL, (2.25, 0.12, 1.0), (x, 0.86, -3.8))
        for row in range(3):
            add_box(bm_rear, DARK, (1.9, 0.012, 0.015), (x, 0.20 + row * 0.22, -3.36))
            add_box(bm_rear, STEEL, (0.32, 0.035, 0.04), (x, 0.30 + row * 0.22, -3.32))
        add_box(bm_rear, DARK, (2.1, 1.2, 0.08), (x, 1.80, -4.62))
        for i in range(7):
            add_box(bm_rear, STEEL, (0.04, 0.25 + (i % 3) * 0.09, 0.04), (x - 0.8 + i * 0.26, 1.90, -4.54))
            add_box(bm_rear, YELLOW, (0.065, 0.12, 0.055), (x - 0.8 + i * 0.26, 1.68, -4.53))
        add_box(bm_rear, RED, (0.48, 0.27, 0.30), (x - 0.5, 1.05, -3.8))
        add_box(bm_rear, STEEL, (0.32, 0.25, 0.22), (x + 0.65, 1.02, -3.5))

    # Wall bay header boards
    add_box(bm_rear, SIGN_MAIN, (2.8, 0.80, 0.03), (0.0, 2.8, -4.64))
    add_box(bm_rear, SIGN_SUB, (3.0, 0.30, 0.03), (0.0, 2.1, -4.63))

    # Lockers
    for x in (-4.8, -3.9):
        add_box(bm_rear, CABINET, (0.75, 1.9, 0.65), (x, 0.95, -3.9))
        add_box(bm_rear, STEEL, (0.04, 0.25, 0.03), (x + 0.23, 1.04, -3.55))

    # Stacked spare roadwheels at z = -3
    for i in range(3):
        py = 0.35 + i * 0.23
        add_cyl(bm_rear, RUBBER, 0.34, 0.22, (3.6, py, -3.0), segments=16)
        add_cyl(bm_rear, STEEL, 0.15, 0.23, (3.6, py, -3.0), segments=12)

    finalize_mesh(scene, 'Garage_Rear_Mesh', bm_rear, mats, parent=rear_root)

    os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format='GLB',
        use_selection=False,
        export_apply=True,
        export_yup=True,
    )
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
    print('EXPORTED_GARAGE_GLB', OUT_GLB)


if __name__ == '__main__':
    build()
