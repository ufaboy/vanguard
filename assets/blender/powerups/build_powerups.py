"""Build and export the 6 grounded military Power-Up 3D models into a single GLB.

Run:
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --python assets/blender/powerups/build_powerups.py
Optional preview render:
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --python assets/blender/powerups/build_powerups.py -- --preview path/to/preview.png
"""
import math
import os
import sys
import bpy
import bmesh
import numpy as np
from mathutils import Vector

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
OUT_GLB = os.path.join(ROOT, 'public', 'models', 'powerups.glb')
os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_pbr_mat(name, base_rgb, variation, metallic_val=0.25, rough_base=0.58, size=128, wood_grain=False, cross_emblem=False, hazard_band=False):
    """Generate a compact procedural PBR material with packed albedo & roughness maps."""
    rng = np.random.default_rng(abs(hash(name)) % (2**32))
    y_idx, x_idx = np.mgrid[0:size, 0:size]
    u = x_idx / float(size)
    v = y_idx / float(size)

    fine = rng.normal(0.0, 1.0, (size, size))
    coarse_n = rng.normal(0.0, 1.0, (size // 8, size // 8))
    coarse = np.repeat(np.repeat(coarse_n, 8, axis=0), 8, axis=1)
    noise = 0.55 * coarse + 0.45 * fine

    rgb = np.zeros((size, size, 4), dtype=np.float32)
    for c in range(3):
        rgb[:, :, c] = np.clip(base_rgb[c] + noise * variation[c], 0.02, 0.98)
    rgb[:, :, 3] = 1.0

    rough = np.clip(rough_base + noise * 0.10, 0.14, 0.95)

    if wood_grain:
        grain = np.sin((v * 26.0 + noise * 0.8) * math.pi) * 0.045
        plank = (((u * 4.0) % 1.0) < 0.04).astype(np.float32) * 0.10
        for c in range(3):
            rgb[:, :, c] = np.clip(rgb[:, :, c] + grain - plank, 0.02, 0.98)
        rough = np.clip(rough + plank * 0.5, 0.3, 0.95)

    if hazard_band:
        diag = ((u * 8.0 + v * 8.0) % 1.0) < 0.5
        mask = (v > 0.25) & (v < 0.75)
        yel = np.array([0.85, 0.62, 0.08], dtype=np.float32)
        blk = np.array([0.07, 0.07, 0.08], dtype=np.float32)
        for c in range(3):
            band = np.where(diag, yel[c], blk[c])
            rgb[:, :, c] = np.where(mask, np.clip(band + noise * 0.03, 0.02, 0.98), rgb[:, :, c])

    if cross_emblem:
        cx, cy = np.abs(u - 0.5), np.abs(v - 0.5)
        in_cross = ((cx < 0.12) & (cy < 0.32)) | ((cy < 0.12) & (cx < 0.32))
        white = np.array([0.88, 0.92, 0.88], dtype=np.float32)
        for c in range(3):
            rgb[:, :, c] = np.where(in_cross, np.clip(white[c] + noise * 0.02, 0.02, 0.98), rgb[:, :, c])

    img_col = bpy.data.images.new(f'{name}_col', width=size, height=size, alpha=False)
    img_col.colorspace_settings.name = 'sRGB'
    img_col.pixels.foreach_set(rgb.ravel())
    img_col.pack()

    img_rgh = bpy.data.images.new(f'{name}_rgh', width=size, height=size, alpha=False)
    img_rgh.colorspace_settings.name = 'Non-Color'
    rgh_rgba = np.ones((size, size, 4), dtype=np.float32)
    rgh_rgba[:, :, 0] = rough
    rgh_rgba[:, :, 1] = rough
    rgh_rgba[:, :, 2] = rough
    img_rgh.pixels.foreach_set(rgh_rgba.ravel())
    img_rgh.pack()

    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Metallic'].default_value = metallic_val

    tex_c = nt.nodes.new('ShaderNodeTexImage')
    tex_c.image = img_col
    nt.links.new(tex_c.outputs['Color'], bsdf.inputs['Base Color'])

    tex_r = nt.nodes.new('ShaderNodeTexImage')
    tex_r.image = img_rgh
    nt.links.new(tex_r.outputs['Color'], bsdf.inputs['Roughness'])

    bump = nt.nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.06
    bump.inputs['Distance'].default_value = 0.015
    nt.links.new(tex_r.outputs['Color'], bump.inputs['Height'])
    nt.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])

    return mat


def make_emissive_mat(name, color_rgb, strength=2.6):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (*color_rgb, 1.0)
    bsdf.inputs['Emission Color'].default_value = (*color_rgb, 1.0)
    bsdf.inputs['Emission Strength'].default_value = strength
    bsdf.inputs['Roughness'].default_value = 0.18
    return mat


def box_uv_project(mesh_obj, scale=1.0):
    bm = bmesh.new()
    bm.from_mesh(mesh_obj.data)
    uv_layer = bm.loops.layers.uv.verify()
    for face in bm.faces:
        n = face.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in face.loops:
            co = loop.vert.co
            if ay >= ax and ay >= az:
                u, v = co.x * scale + 0.5, co.z * scale + 0.5
            elif ax >= az:
                u, v = co.z * scale + 0.5, co.y * scale + 0.5
            else:
                u, v = co.x * scale + 0.5, co.y * scale + 0.5
            loop[uv_layer].uv = (u, v)
    bm.to_mesh(mesh_obj.data)
    bm.free()


def add_box(parent, name, size, loc, mat, rot=(0, 0, 0), bevel=0.015, uv_scale=0.8):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=2, affect='EDGES', clamp_overlap=True)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    obj.data.materials.append(mat)
    box_uv_project(obj, scale=uv_scale)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = parent
    return obj


def add_cyl(parent, name, r1, r2, depth, loc, rot, mat, segs=16):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=depth)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    obj.data.materials.append(mat)
    box_uv_project(obj, scale=1.0)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = parent
    return obj


def add_torus(parent, name, major_r, minor_r, loc, rot, mat, maj_segs=24, min_segs=10):
    bm = bmesh.new()
    for i in range(maj_segs):
        theta0 = (i / float(maj_segs)) * math.pi * 2.0
        for j in range(min_segs):
            phi0 = (j / float(min_segs)) * math.pi * 2.0
            r = major_r + minor_r * math.cos(phi0)
            x = r * math.cos(theta0)
            y = minor_r * math.sin(phi0)
            z = r * math.sin(theta0)
            bm.verts.new((x, y, z))
    bm.verts.ensure_lookup_table()
    for i in range(maj_segs):
        i_next = (i + 1) % maj_segs
        for j in range(min_segs):
            j_next = (j + 1) % min_segs
            v00 = bm.verts[i * min_segs + j]
            v10 = bm.verts[i_next * min_segs + j]
            v11 = bm.verts[i_next * min_segs + j_next]
            v01 = bm.verts[i * min_segs + j_next]
            bm.faces.new((v00, v10, v11, v01))
    bm.normal_update()
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.location = loc
    obj.rotation_euler = rot
    obj.data.materials.append(mat)
    box_uv_project(obj, scale=1.0)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = parent
    return obj


def create_materials():
    return {
        'dark_steel': make_pbr_mat('Pwr_DarkSteel', (0.14, 0.16, 0.18), (0.025, 0.025, 0.03), metallic_val=0.80, rough_base=0.40),
        'gunmetal': make_pbr_mat('Pwr_Gunmetal', (0.24, 0.27, 0.30), (0.03, 0.03, 0.03), metallic_val=0.72, rough_base=0.44),
        'olive': make_pbr_mat('Pwr_Olive', (0.20, 0.27, 0.17), (0.035, 0.035, 0.025), metallic_val=0.30, rough_base=0.60),
        'repair_green': make_pbr_mat('Pwr_RepairGreen', (0.16, 0.38, 0.20), (0.03, 0.04, 0.025), metallic_val=0.28, rough_base=0.52),
        'wood': make_pbr_mat('Pwr_Wood', (0.38, 0.26, 0.15), (0.04, 0.03, 0.02), metallic_val=0.0, rough_base=0.78, wood_grain=True),
        'brass': make_pbr_mat('Pwr_Brass', (0.76, 0.56, 0.20), (0.04, 0.03, 0.02), metallic_val=0.88, rough_base=0.28),
        'copper': make_pbr_mat('Pwr_Copper', (0.68, 0.34, 0.16), (0.04, 0.025, 0.02), metallic_val=0.86, rough_base=0.32),
        'white_paint': make_pbr_mat('Pwr_WhitePaint', (0.86, 0.89, 0.86), (0.02, 0.02, 0.02), metallic_val=0.10, rough_base=0.45),
        'yellow_paint': make_pbr_mat('Pwr_YellowPaint', (0.88, 0.66, 0.08), (0.03, 0.03, 0.015), metallic_val=0.20, rough_base=0.44),
        'red_paint': make_pbr_mat('Pwr_RedPaint', (0.78, 0.15, 0.13), (0.03, 0.02, 0.02), metallic_val=0.22, rough_base=0.42),
        'teal_paint': make_pbr_mat('Pwr_TealPaint', (0.10, 0.58, 0.54), (0.025, 0.03, 0.03), metallic_val=0.30, rough_base=0.44),
        'hazard': make_pbr_mat('Pwr_Hazard', (0.20, 0.22, 0.20), (0.03, 0.03, 0.03), metallic_val=0.35, rough_base=0.52, hazard_band=True),
        'led_cyan': make_emissive_mat('Pwr_EmissiveCyan', (0.06, 0.82, 0.96), strength=2.8),
        'led_green': make_emissive_mat('Pwr_EmissiveGreen', (0.14, 0.92, 0.38), strength=2.8),
        'led_amber': make_emissive_mat('Pwr_EmissiveAmber', (0.98, 0.64, 0.08), strength=2.6),
        'led_red': make_emissive_mat('Pwr_EmissiveRed', (0.98, 0.18, 0.14), strength=3.0),
        'led_yellow': make_emissive_mat('Pwr_EmissiveYellow', (0.96, 0.80, 0.12), strength=2.8),
        'led_teal': make_emissive_mat('Pwr_EmissiveTeal', (0.12, 0.90, 0.82), strength=3.2),
    }


def build_emp(parent, m):
    """Portable tactical EMP emitter on heavy armored tripod with inductor coil & cyan capacitor rings."""
    up = (-math.pi * 0.5, 0, 0)
    # Central lower pedestal baseplate at y = 0.05..0.15
    add_cyl(parent, 'Emp_BaseHub', 0.28, 0.24, 0.10, (0, 0.10, 0), up, m['dark_steel'], segs=12)

    # 3 heavy armored tripod legs + rubber/steel foot pads resting at y = 0.05
    for i in range(3):
        ang = (i * 2.0 * math.pi / 3.0) + math.pi * 0.5
        fx = math.cos(ang) * 0.52
        fz = math.sin(ang) * 0.52
        add_box(parent, f'Emp_Foot_{i}', (0.22, 0.07, 0.22), (fx, 0.085, fz), m['dark_steel'], rot=(0, -ang, 0), bevel=0.012)
        p0 = Vector((fx * 0.88, 0.11, fz * 0.88))
        p1 = Vector((math.cos(ang) * 0.18, 0.34, math.sin(ang) * 0.18))
        mid = (p0 + p1) * 0.5
        vec = p1 - p0
        quat = vec.normalized().to_track_quat('Z', 'Y')
        add_box(parent, f'Emp_Leg_{i}', (0.11, 0.11, vec.length + 0.06), mid, m['gunmetal'], rot=quat.to_euler(), bevel=0.012)

    # Armored battery & capacitor housing
    add_cyl(parent, 'Emp_CapacitorHousing', 0.30, 0.28, 0.28, (0, 0.34, 0), up, m['gunmetal'], segs=12)
    add_cyl(parent, 'Emp_HousingCollar', 0.32, 0.32, 0.07, (0, 0.46, 0), up, m['dark_steel'], segs=12)

    # Copper inductor core column
    add_cyl(parent, 'Emp_CoilCore', 0.16, 0.14, 0.50, (0, 0.72, 0), up, m['copper'], segs=16)

    # 3 glowing cyan capacitor rings (animated pulse)
    for idx, ry in enumerate((0.56, 0.72, 0.88)):
        add_torus(parent, f'Anim_Pulse_Ring_{idx}', 0.23 - idx * 0.015, 0.036, (0, ry, 0), (0, 0, 0), m['led_cyan'], maj_segs=20, min_segs=8)

    # 4 vertical protective cage ribs around the coil
    for i in range(4):
        ang = (i * math.pi * 0.5) + math.pi * 0.25
        rx = math.cos(ang) * 0.29
        rz = math.sin(ang) * 0.29
        add_box(parent, f'Emp_CageRib_{i}', (0.055, 0.54, 0.055), (rx, 0.73, rz), m['dark_steel'], rot=(0, -ang, 0), bevel=0.008)

    # Top emitter cap & pulsing discharge crown
    add_cyl(parent, 'Emp_TopCap', 0.24, 0.28, 0.08, (0, 1.01, 0), up, m['dark_steel'], segs=12)
    add_cyl(parent, 'Anim_Pulse_Crown', 0.14, 0.08, 0.14, (0, 1.11, 0), up, m['led_cyan'], segs=12)
    add_torus(parent, 'Anim_Pulse_TopRing', 0.19, 0.028, (0, 1.07, 0), (0, 0, 0), m['led_cyan'], maj_segs=18, min_segs=8)


def build_repair(parent, m):
    """Military field repair chest on skids with raised cross emblem, strapped gas bottle, and status LED."""
    up = (-math.pi * 0.5, 0, 0)
    # Two steel skids sitting at y = 0.05..0.12
    for sx in (-0.42, 0.42):
        add_box(parent, f'Repair_Skid_{sx}', (0.14, 0.07, 0.94), (sx, 0.085, 0), m['dark_steel'], bevel=0.01)

    # Main armored repair chest (1.16 x 0.62 x 0.86)
    add_box(parent, 'Repair_Body', (1.14, 0.54, 0.84), (0, 0.39, 0), m['repair_green'], bevel=0.025)
    # Recessed / bevelled top lid
    add_box(parent, 'Repair_Lid', (1.18, 0.12, 0.88), (0, 0.70, 0), m['olive'], bevel=0.02)

    # Corner steel bumpers & front latches
    for cx in (-0.54, 0.54):
        for cz in (-0.39, 0.39):
            add_box(parent, f'Repair_Corner_{cx}_{cz}', (0.12, 0.60, 0.12), (cx, 0.42, cz), m['dark_steel'], bevel=0.012)
    for lx in (-0.32, 0.32):
        add_box(parent, f'Repair_Latch_{lx}', (0.12, 0.16, 0.06), (lx, 0.62, 0.44), m['gunmetal'], bevel=0.008)

    # Heavy carry handle at rear edge of lid so top cross stays unobstructed
    add_box(parent, 'Repair_HandleL', (0.06, 0.11, 0.06), (-0.18, 0.80, -0.30), m['dark_steel'], bevel=0.008)
    add_box(parent, 'Repair_HandleR', (0.06, 0.11, 0.06), (0.18, 0.80, -0.30), m['dark_steel'], bevel=0.008)
    add_box(parent, 'Repair_HandleBar', (0.44, 0.065, 0.07), (0, 0.86, -0.30), m['gunmetal'], bevel=0.012)

    # Bold raised white cross emblem on top lid AND front (+Z) face
    add_box(parent, 'Repair_TopCrossV', (0.15, 0.03, 0.42), (0, 0.77, 0.08), m['white_paint'], bevel=0.006)
    add_box(parent, 'Repair_TopCrossH', (0.42, 0.03, 0.15), (0, 0.77, 0.08), m['white_paint'], bevel=0.006)
    add_box(parent, 'Repair_FrontCrossV', (0.13, 0.36, 0.04), (0, 0.38, 0.43), m['white_paint'], bevel=0.006)
    add_box(parent, 'Repair_FrontCrossH', (0.36, 0.13, 0.04), (0, 0.38, 0.43), m['white_paint'], bevel=0.006)

    # Side-mounted welding/torch cylinder on +X side (along Z)
    add_cyl(parent, 'Repair_Tank', 0.11, 0.11, 0.62, (0.64, 0.42, 0), (0, 0, 0), m['gunmetal'], segs=12)
    add_cyl(parent, 'Repair_TankCap', 0.06, 0.04, 0.10, (0.64, 0.42, 0.34), (0, 0, 0), m['brass'], segs=10)
    for sz in (-0.18, 0.18):
        add_box(parent, f'Repair_Strap_{sz}', (0.14, 0.24, 0.05), (0.62, 0.42, sz), m['dark_steel'], bevel=0.006)

    # Green status LED on top-front corner
    add_box(parent, 'Repair_LedMount', (0.12, 0.06, 0.12), (0.42, 0.78, 0.30), m['dark_steel'], bevel=0.008)
    add_cyl(parent, 'Anim_Led_Repair', 0.042, 0.042, 0.05, (0.42, 0.82, 0.30), up, m['led_green'], segs=12)


def build_ammo(parent, m):
    """Open reinforced artillery ammo crate on skids with 6 brass-cased tank shells."""
    up = (-math.pi * 0.5, 0, 0)
    shell_rot = (-math.pi * 0.5 + 0.08, 0, 0)
    # Pallet skids at y = 0.05..0.11
    for sx in (-0.45, 0.45):
        add_box(parent, f'Ammo_Skid_{sx}', (0.15, 0.06, 1.06), (sx, 0.08, 0), m['dark_steel'], bevel=0.01)

    # Open wooden/steel crate tray (bottom + 4 walls)
    add_box(parent, 'Ammo_Floor', (1.16, 0.08, 1.04), (0, 0.15, 0), m['wood'], bevel=0.01)
    add_box(parent, 'Ammo_WallF', (1.20, 0.38, 0.09), (0, 0.34, 0.48), m['wood'], bevel=0.012)
    add_box(parent, 'Ammo_WallB', (1.20, 0.46, 0.09), (0, 0.38, -0.48), m['wood'], bevel=0.012)
    add_box(parent, 'Ammo_WallL', (0.09, 0.42, 0.96), (-0.56, 0.36, 0), m['wood'], bevel=0.012)
    add_box(parent, 'Ammo_WallR', (0.09, 0.42, 0.96), (0.56, 0.36, 0), m['wood'], bevel=0.012)

    # Steel corner braces & hazard front plate
    for cx in (-0.57, 0.57):
        for cz in (-0.49, 0.49):
            add_box(parent, f'Ammo_Corner_{cx}_{cz}', (0.10, 0.44, 0.10), (cx, 0.37, cz), m['olive'], bevel=0.01)
    add_box(parent, 'Ammo_FrontStencil', (0.64, 0.14, 0.03), (0, 0.32, 0.53), m['yellow_paint'], bevel=0.005)

    # 6 large tank shells standing upright in 2x3 rack (tilted slightly forward for isometric readability)
    idx = 0
    for row_z in (-0.18, 0.18):
        for col_x in (-0.32, 0.0, 0.32):
            # Brass cartridge casing
            add_cyl(parent, f'Ammo_Case_{idx}', 0.105, 0.105, 0.48, (col_x, 0.43, row_z), shell_rot, m['brass'], segs=12)
            # Yellow stencil collar
            add_cyl(parent, f'Ammo_Band_{idx}', 0.108, 0.108, 0.08, (col_x, 0.62, row_z + 0.015), shell_rot, m['yellow_paint'], segs=12)
            # Dark-steel AP projectile tip
            add_cyl(parent, f'Ammo_Tip_{idx}', 0.095, 0.018, 0.24, (col_x, 0.78, row_z + 0.028), shell_rot, m['dark_steel'], segs=12)
            idx += 1

    # Subtle amber readiness LED on front-right corner post
    add_cyl(parent, 'Anim_Led_Ammo', 0.038, 0.038, 0.04, (0.55, 0.61, 0.47), up, m['led_amber'], segs=10)


def build_missile(parent, m):
    """ATGM transport-launch tube on a low field cradle with exposed red seeker warhead & fins."""
    up = (-math.pi * 0.5, 0, 0)
    # Grounded steel base frame at y = 0.05..0.11
    add_box(parent, 'Msl_BaseL', (0.12, 0.07, 1.02), (-0.36, 0.085, 0), m['dark_steel'], bevel=0.01)
    add_box(parent, 'Msl_BaseR', (0.12, 0.07, 1.02), (0.36, 0.085, 0), m['dark_steel'], bevel=0.01)
    add_box(parent, 'Msl_CrossF', (0.82, 0.06, 0.12), (0, 0.08, 0.36), m['dark_steel'], bevel=0.01)
    add_box(parent, 'Msl_CrossB', (0.82, 0.06, 0.12), (0, 0.08, -0.36), m['dark_steel'], bevel=0.01)

    # Front & rear cradle A-frame uprights supporting the tilted launch tube
    add_box(parent, 'Msl_StandF', (0.58, 0.38, 0.10), (0, 0.29, 0.28), m['gunmetal'], bevel=0.012)
    add_box(parent, 'Msl_StandB', (0.58, 0.22, 0.10), (0, 0.20, -0.28), m['gunmetal'], bevel=0.012)

    # Tilted launch tube assembly (pitched up ~18 deg toward +Z)
    tilt = -0.30  # negative X rotation lifts +Z end upward
    tube_pivot = bpy.data.objects.new('Msl_TubePivot', None)
    tube_pivot.location = (0, 0.48, -0.02)
    tube_pivot.rotation_euler = (tilt, 0, 0)
    bpy.context.scene.collection.objects.link(tube_pivot)
    tube_pivot.parent = parent

    # Main olive-steel launch canister (along +Z)
    add_cyl(tube_pivot, 'Msl_Tube', 0.20, 0.20, 0.92, (0, 0, -0.08), (0, 0, 0), m['olive'], segs=16)
    # Reinforcement clamping rings & red hazard band
    add_cyl(tube_pivot, 'Msl_ClampB', 0.225, 0.225, 0.10, (0, 0, -0.38), (0, 0, 0), m['dark_steel'], segs=16)
    add_cyl(tube_pivot, 'Msl_ClampF', 0.225, 0.225, 0.10, (0, 0, 0.24), (0, 0, 0), m['dark_steel'], segs=16)
    add_cyl(tube_pivot, 'Msl_RedBand', 0.212, 0.212, 0.11, (0, 0, 0.10), (0, 0, 0), m['red_paint'], segs=16)

    # Exposed ATGM missile body & red seeker nose protruding from front (+Z)
    add_cyl(tube_pivot, 'Msl_Body', 0.135, 0.135, 0.34, (0, 0, 0.44), (0, 0, 0), m['white_paint'], segs=14)
    add_cyl(tube_pivot, 'Msl_NoseCone', 0.135, 0.025, 0.26, (0, 0, 0.72), (0, 0, 0), m['red_paint'], segs=14)
    # 4 folded stabilizer fins
    for i in range(4):
        ang = i * math.pi * 0.5 + math.pi * 0.25
        fx = math.cos(ang) * 0.16
        fy = math.sin(ang) * 0.16
        add_box(tube_pivot, f'Msl_Fin_{i}', (0.03, 0.14, 0.18), (fx, fy, 0.42), m['dark_steel'], rot=(0, 0, ang + math.pi * 0.5), bevel=0.004)

    # Armed red LED indicator on top of front clamp
    add_cyl(tube_pivot, 'Anim_Led_Missile', 0.042, 0.042, 0.06, (0, 0.25, 0.24), up, m['led_red'], segs=10)


def build_aps(parent, m):
    """Armored APS interceptor cassette rack with 4 angled mortar canisters & yellow readiness LEDs."""
    up = (-math.pi * 0.5, 0, 0)
    # Heavy gunmetal baseplate at y = 0.05..0.13
    add_box(parent, 'Aps_BasePlate', (1.14, 0.08, 1.14), (0, 0.09, 0), m['dark_steel'], bevel=0.015)

    # Armored lower cassette manifold / blast housing
    add_box(parent, 'Aps_Housing', (0.94, 0.26, 0.94), (0, 0.26, 0), m['gunmetal'], bevel=0.02)
    add_box(parent, 'Aps_HazardFront', (0.78, 0.12, 0.04), (0, 0.26, 0.48), m['hazard'], bevel=0.005)

    # 4 angled APS countermeasure canisters (2x2 outward fan)
    offsets = [
        (-0.24, 0.24, 0.22, 0.22),
        (0.24, 0.24, 0.22, -0.22),
        (-0.24, -0.24, -0.22, 0.22),
        (0.24, -0.24, -0.22, -0.22),
    ]
    for idx, (ox, oz, rx, rz) in enumerate(offsets):
        pod = bpy.data.objects.new(f'Aps_PodPivot_{idx}', None)
        pod.location = (ox, 0.42, oz)
        pod.rotation_euler = (rx, 0, rz)
        bpy.context.scene.collection.objects.link(pod)
        pod.parent = parent

        add_cyl(pod, f'Aps_Tube_{idx}', 0.15, 0.14, 0.42, (0, 0.14, 0), up, m['olive'], segs=14)
        add_cyl(pod, f'Aps_YellowBand_{idx}', 0.156, 0.156, 0.09, (0, 0.24, 0), up, m['yellow_paint'], segs=14)
        add_cyl(pod, f'Aps_Cap_{idx}', 0.142, 0.12, 0.06, (0, 0.36, 0), up, m['dark_steel'], segs=14)

    # Front readiness LED strip (4 pulsing yellow LEDs)
    for idx, lx in enumerate((-0.24, -0.08, 0.08, 0.24)):
        add_cyl(parent, f'Anim_Led_Aps_{idx}', 0.036, 0.036, 0.04, (lx, 0.40, 0.44), (0, 0, 0), m['led_yellow'], segs=10)


def build_base_restore(parent, m):
    """Deployable HQ reconstruction comms-relay/generator unit on skids with oscillating dish & teal beacon."""
    up = (-math.pi * 0.5, 0, 0)
    # Steel skids at y = 0.05..0.11
    for sx in (-0.46, 0.46):
        add_box(parent, f'Hq_Skid_{sx}', (0.14, 0.06, 1.12), (sx, 0.08, 0), m['dark_steel'], bevel=0.01)

    # Rugged generator / comms shelter box
    add_box(parent, 'Hq_Shelter', (1.14, 0.52, 0.96), (0, 0.37, 0), m['olive'], bevel=0.022)
    add_box(parent, 'Hq_RoofPlate', (1.18, 0.08, 1.00), (0, 0.65, 0), m['gunmetal'], bevel=0.015)

    # Teal identification stripes on front & sides
    add_box(parent, 'Hq_TealStripeF', (0.86, 0.11, 0.04), (0, 0.38, 0.49), m['teal_paint'], bevel=0.005)
    add_box(parent, 'Hq_TealStripeR', (0.04, 0.11, 0.66), (0.58, 0.38, 0), m['teal_paint'], bevel=0.005)

    # Side radiator/louvers & cable reel
    add_box(parent, 'Hq_Louvers', (0.04, 0.28, 0.42), (-0.58, 0.38, 0.10), m['dark_steel'], bevel=0.006)
    add_cyl(parent, 'Hq_CableReel', 0.15, 0.15, 0.14, (-0.56, 0.34, -0.26), (0, math.pi * 0.5, 0), m['dark_steel'], segs=12)

    # Short tactical comms mast + oscillating radar dish (pivot at mast top (0.24, 0.96, -0.14))
    add_cyl(parent, 'Hq_Mast', 0.055, 0.045, 0.34, (0.24, 0.84, -0.14), up, m['gunmetal'], segs=10)

    # Dish mesh centered at its swivel pivot so local rotation.y sweeps cleanly
    bm = bmesh.new()
    # Dish reflector: radius1 (wide concave side) faces +Z, radius2 (back hub) at -Z, tilted up slightly
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=16, radius1=0.28, radius2=0.08, depth=0.11)
    from mathutils import Euler
    eul = Euler((-0.25, math.pi, 0.0), 'XYZ').to_matrix()
    bmesh.ops.rotate(bm, verts=bm.verts, matrix=eul)
    # Feed horn arm protruding toward +Z
    ret = bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=8, radius1=0.025, radius2=0.015, depth=0.20)
    bmesh.ops.rotate(bm, verts=ret['verts'], matrix=Euler((-0.25, 0.0, 0.0), 'XYZ').to_matrix())
    bmesh.ops.translate(bm, verts=ret['verts'], vec=(0, 0.04, 0.12))
    bm.normal_update()
    dish_mesh = bpy.data.meshes.new('Anim_Dish_Main')
    bm.to_mesh(dish_mesh)
    bm.free()
    dish_obj = bpy.data.objects.new('Anim_Dish_Main', dish_mesh)
    dish_obj.location = (0.24, 1.04, -0.14)
    dish_obj.data.materials.append(m['white_paint'])
    box_uv_project(dish_obj, scale=1.0)
    bpy.context.scene.collection.objects.link(dish_obj)
    dish_obj.parent = parent

    # Blinking teal strobe beacon on front-left roof
    add_cyl(parent, 'Hq_BeaconBase', 0.10, 0.08, 0.08, (-0.30, 0.73, 0.24), up, m['dark_steel'], segs=12)
    add_cyl(parent, 'Anim_Beacon_Hq', 0.075, 0.065, 0.14, (-0.30, 0.83, 0.24), up, m['led_teal'], segs=12)


def render_preview(roots, preview_path):
    """Render an isometric contact-sheet preview of all 6 powerups for visual verification."""
    os.makedirs(os.path.dirname(preview_path), exist_ok=True)
    # Arrange the 6 roots in a 3x2 grid
    offsets = [
        (-2.0, 0, -1.1),
        (0.0, 0, -1.1),
        (2.0, 0, -1.1),
        (-2.0, 0, 1.1),
        (0.0, 0, 1.1),
        (2.0, 0, 1.1),
    ]
    for root, off in zip(roots, offsets):
        root.location = off

    # Ground plane at y = 0.05 (actually y = 0.049 so baseplates sit cleanly on top)
    bpy.ops.mesh.primitive_plane_add(size=12.0, location=(0, 0.049, 0), rotation=(math.pi * 0.5, 0, 0))
    ground = bpy.context.active_object
    gmat = bpy.data.materials.new('PreviewGround')
    gmat.use_nodes = True
    bsdf = next(n for n in gmat.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (0.16, 0.18, 0.15, 1.0)
    bsdf.inputs['Roughness'].default_value = 0.85
    ground.data.materials.append(gmat)

    # Isometric-style camera in Y-up coordinates
    cam_data = bpy.data.cameras.new('PreviewCam')
    cam_data.type = 'ORTHO'
    cam_data.ortho_scale = 7.6
    cam = bpy.data.objects.new('PreviewCam', cam_data)
    cam.location = (6.5, 7.2, 6.5)
    direction = Vector((0.0, 0.45, 0.0)) - cam.location
    cam.rotation_euler = direction.to_track_quat('-Z', 'Y').to_euler()
    bpy.context.scene.collection.objects.link(cam)
    bpy.context.scene.camera = cam

    # Sun + fill light
    sun_data = bpy.data.lights.new('Sun', type='SUN')
    sun_data.energy = 3.5
    sun = bpy.data.objects.new('Sun', sun_data)
    sun.rotation_euler = (math.radians(48), math.radians(20), math.radians(35))
    bpy.context.scene.collection.objects.link(sun)

    world = bpy.data.worlds.new('PreviewWorld')
    world.use_nodes = True
    bg = world.node_tree.nodes.get('Background')
    if bg:
        bg.inputs['Color'].default_value = (0.28, 0.32, 0.38, 1.0)
        bg.inputs['Strength'].default_value = 0.7
    bpy.context.scene.world = world

    scene = bpy.context.scene
    scene.render.engine = 'BLENDER_EEVEE_NEXT' if 'BLENDER_EEVEE_NEXT' in [e.identifier for e in scene.render.bl_rna.properties['engine'].enum_items] else 'CYCLES'
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 768
    scene.render.filepath = preview_path
    bpy.ops.render.render(write_still=True)
    print(f'Rendered preview -> {preview_path}')


def main():
    clear_scene()
    m = create_materials()

    builders = [
        ('Powerup_emp', build_emp),
        ('Powerup_repair', build_repair),
        ('Powerup_ammo', build_ammo),
        ('Powerup_missile', build_missile),
        ('Powerup_aps', build_aps),
        ('Powerup_base_restore', build_base_restore),
    ]

    roots = []
    for root_name, fn in builders:
        root = bpy.data.objects.new(root_name, None)
        bpy.context.scene.collection.objects.link(root)
        fn(root, m)
        roots.append(root)

    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format='GLB',
        use_selection=False,
        export_yup=False,
        export_apply=True,
        export_materials='EXPORT',
        export_normals=True,
        export_texcoords=True,
    )
    print(f'Exported PowerUps GLB -> {OUT_GLB}')

    if '--preview' in sys.argv:
        idx = sys.argv.index('--preview')
        if idx + 1 < len(sys.argv):
            render_preview(roots, sys.argv[idx + 1])


if __name__ == '__main__':
    main()
