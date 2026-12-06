"""Build and export the Allied Air Drop Supply Container + Cargo Parachute GLB.

Run:
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --python assets/blender/air_drop/build_air_drop.py
"""
import math
import os
import bpy
import bmesh
import numpy as np
from mathutils import Vector, Matrix

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
OUT_GLB = os.path.join(ROOT, 'public', 'models', 'air_drop.glb')
os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_noise_texture(name, size, base_rgb, variation, metallic_val=0.0, rough_base=0.65, stripe_hazard=False, ripstop=False):
    """Generate a natural PBR albedo + roughness image pair using numpy."""
    rng = np.random.default_rng(abs(hash(name)) % (2**32))
    y_idx, x_idx = np.mgrid[0:size, 0:size]
    u = x_idx / float(size)
    v = y_idx / float(size)

    # Multi-frequency grain + grime
    fine = rng.normal(0.0, 1.0, (size, size))
    coarse_n = rng.normal(0.0, 1.0, (size // 8, size // 8))
    coarse = np.repeat(np.repeat(coarse_n, 8, axis=0), 8, axis=1)
    med_n = rng.normal(0.0, 1.0, (size // 4, size // 4))
    med = np.repeat(np.repeat(med_n, 4, axis=0), 4, axis=1)
    noise = 0.45 * coarse + 0.35 * med + 0.20 * fine

    rgb = np.zeros((size, size, 4), dtype=np.float32)
    for c in range(3):
        rgb[:, :, c] = np.clip(base_rgb[c] + noise * variation[c], 0.02, 0.98)
    rgb[:, :, 3] = 1.0

    rough = np.clip(rough_base + noise * 0.12, 0.15, 0.96)

    if ripstop:
        # Subtle ripstop nylon grid weave + radial/panel shading
        grid_x = ((x_idx % 16) == 0).astype(np.float32)
        grid_y = ((y_idx % 16) == 0).astype(np.float32)
        weave = np.maximum(grid_x, grid_y) * 0.045
        for c in range(3):
            rgb[:, :, c] = np.clip(rgb[:, :, c] - weave, 0.02, 0.98)
        rough = np.clip(rough + weave * 0.6, 0.25, 0.95)

    if stripe_hazard:
        # Diagonal industrial hazard chevron band across bottom/mid UV strip
        diag = ((u * 8.0 + v * 8.0) % 1.0) < 0.5
        mask = (v > 0.12) & (v < 0.30)
        yellow = np.array([0.82, 0.56, 0.08], dtype=np.float32)
        dark = np.array([0.08, 0.08, 0.09], dtype=np.float32)
        for c in range(3):
            band_col = np.where(diag, yellow[c], dark[c])
            rgb[:, :, c] = np.where(mask, np.clip(band_col + noise * 0.04, 0.02, 0.98), rgb[:, :, c])
        rough = np.where(mask, np.clip(0.48 + noise * 0.1, 0.2, 0.9), rough)

    # Edge wear / subtle border darkening
    edge = np.minimum(np.minimum(u, 1.0 - u), np.minimum(v, 1.0 - v))
    wear = np.clip((0.035 - edge) / 0.035, 0.0, 1.0) * 0.14
    for c in range(3):
        rgb[:, :, c] = np.clip(rgb[:, :, c] + wear * 0.5, 0.02, 0.98)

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

    # Subtle bump from roughness/noise
    bump = nt.nodes.new('ShaderNodeBump')
    bump.inputs['Strength'].default_value = 0.08 if not ripstop else 0.05
    bump.inputs['Distance'].default_value = 0.02
    nt.links.new(tex_r.outputs['Color'], bump.inputs['Height'])
    nt.links.new(bump.outputs['Normal'], bsdf.inputs['Normal'])

    return mat


def make_emissive_mat(name, color_rgb, strength=3.0):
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
    """Simple triplanar/box UV projection in bmesh so textures map cleanly."""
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


def add_box(parent, name, size, loc, mat, bevel=0.02, uv_scale=0.65):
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
    obj.data.materials.append(mat)
    box_uv_project(obj, scale=uv_scale)
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = parent
    return obj


def add_cyl(parent, name, radius, depth, loc, rot, mat, segs=16):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=radius, radius2=radius, depth=depth)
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


def build_crate(root):
    # Materials with natural baked-in canvas textures
    mat_olive = make_noise_texture('AirDrop_OliveSteel', 256, (0.20, 0.25, 0.17), (0.045, 0.045, 0.035), metallic_val=0.32, rough_base=0.62)
    mat_hazard = make_noise_texture('AirDrop_HazardPanel', 256, (0.23, 0.28, 0.19), (0.04, 0.04, 0.03), metallic_val=0.25, rough_base=0.58, stripe_hazard=True)
    mat_steel = make_noise_texture('AirDrop_DarkSteel', 128, (0.14, 0.16, 0.18), (0.03, 0.03, 0.035), metallic_val=0.78, rough_base=0.42)
    mat_amber = make_noise_texture('AirDrop_AmberTrim', 128, (0.72, 0.45, 0.08), (0.06, 0.04, 0.02), metallic_val=0.35, rough_base=0.48)
    mat_beacon = make_emissive_mat('AirDrop_Beacon', (0.22, 0.78, 1.0), strength=3.4)
    mat_amber_glow = make_emissive_mat('AirDrop_AmberGlow', (1.0, 0.62, 0.10), strength=2.2)

    # 1. Heavy Airdrop Steel Pallet / Skid Base (1.76 x 0.16 x 1.76) — clearly larger than standard 0.87m crates
    add_box(root, 'Pallet_TopDeck', (1.74, 0.06, 1.74), (0, 0.13, 0), mat_steel, bevel=0.015)
    for sx in (-0.66, 0.0, 0.66):
        add_box(root, f'Pallet_Runner_{sx}', (0.18, 0.10, 1.76), (sx, 0.05, 0), mat_steel, bevel=0.012)
    for cx in (-0.82, 0.82):
        for cz in (-0.82, 0.82):
            add_box(root, f'Pallet_Bumper_{cx}_{cz}', (0.16, 0.14, 0.16), (cx, 0.08, cz), mat_amber, bevel=0.015)

    # 2. Main Armored Supply Container Body (1.52 x 1.16 x 1.52)
    add_box(root, 'Crate_Core', (1.46, 1.12, 1.46), (0, 0.72, 0), mat_hazard, bevel=0.025, uv_scale=0.68)

    # 3. Structural Corner Posts & Top/Bottom Steel Frame Rails
    for cx in (-0.72, 0.72):
        for cz in (-0.72, 0.72):
            add_box(root, f'CornerPost_{cx}_{cz}', (0.14, 1.18, 0.14), (cx, 0.75, cz), mat_steel, bevel=0.018)
            # Top parachute anchor shackle lugs
            add_box(root, f'ShackleLug_{cx}_{cz}', (0.11, 0.12, 0.11), (cx * 0.92, 1.38, cz * 0.92), mat_steel, bevel=0.012)
            add_cyl(root, f'ShacklePin_{cx}_{cz}', 0.025, 0.14, (cx * 0.92, 1.42, cz * 0.92), (0, math.pi * 0.5, 0), mat_amber, segs=10)

    # 4. Vertical Corrugated Side Ribs on all 4 faces
    for side_idx, rot_y in enumerate((0, math.pi * 0.5, math.pi, math.pi * 1.5)):
        for rib_offset in (-0.42, -0.14, 0.14, 0.42):
            rx = math.cos(rot_y) * rib_offset - math.sin(rot_y) * 0.74
            rz = math.sin(rot_y) * rib_offset + math.cos(rot_y) * 0.74
            sx, sz = (0.07, 0.05) if side_idx % 2 == 0 else (0.05, 0.07)
            add_box(root, f'SideRib_{side_idx}_{rib_offset}', (sx, 0.78, sz), (rx, 0.76, rz), mat_olive, bevel=0.008)
        # Side latch bar
        lx = -math.sin(rot_y) * 0.76
        lz = math.cos(rot_y) * 0.76
        lsx, lsz = (0.34, 0.05) if side_idx % 2 == 0 else (0.05, 0.34)
        add_box(root, f'Latch_{side_idx}', (lsx, 0.12, lsz), (lx, 0.48, lz), mat_steel, bevel=0.01)

    # 5. Reinforced Top Lid + Strobe Beacon Cage
    add_box(root, 'TopLid', (1.54, 0.10, 1.54), (0, 1.32, 0), mat_olive, bevel=0.02)
    add_box(root, 'TopCrossbarA', (1.36, 0.05, 0.16), (0, 1.38, 0), mat_steel, bevel=0.01)
    add_box(root, 'TopCrossbarB', (0.16, 0.05, 1.36), (0, 1.38, 0), mat_steel, bevel=0.01)

    # Strobe beacon + protective cage
    add_cyl(root, 'BeaconBase', 0.14, 0.08, (0, 1.42, 0), (0, 0, 0), mat_steel, segs=16)
    add_cyl(root, 'BeaconDome', 0.10, 0.14, (0, 1.50, 0), (0, 0, 0), mat_beacon, segs=16)
    add_cyl(root, 'BeaconRing', 0.15, 0.03, (0, 1.54, 0), (0, 0, 0), mat_amber_glow, segs=16)


def build_parachute(root):
    mat_nylon_olive = make_noise_texture('Chute_NylonOlive', 256, (0.24, 0.29, 0.20), (0.035, 0.035, 0.025), metallic_val=0.0, rough_base=0.78, ripstop=True)
    mat_nylon_orange = make_noise_texture('Chute_NylonOrange', 256, (0.76, 0.34, 0.10), (0.045, 0.03, 0.02), metallic_val=0.0, rough_base=0.76, ripstop=True)
    mat_nylon_sand = make_noise_texture('Chute_NylonSand', 256, (0.64, 0.56, 0.40), (0.04, 0.035, 0.025), metallic_val=0.0, rough_base=0.80, ripstop=True)
    mat_cord = make_noise_texture('Chute_Cord', 128, (0.55, 0.53, 0.46), (0.04, 0.04, 0.03), metallic_val=0.0, rough_base=0.85)
    mat_harness = make_noise_texture('Chute_Harness', 128, (0.16, 0.18, 0.15), (0.03, 0.03, 0.03), metallic_val=0.2, rough_base=0.7)

    # Build a 16-gore scalloped cargo parachute canopy
    gores = 16
    rings = 7
    radius = 2.25
    canopy_base_y = 3.85
    canopy_height = 1.45
    vent_r = 0.24

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.verify()

    ring_verts = []
    for ri in range(rings + 1):
        t = ri / float(rings)  # 0 = apex vent, 1 = skirt rim
        theta = (0.12 + t * 0.88) * (math.pi * 0.5)
        r_base = vent_r + (radius - vent_r) * math.sin(theta)
        y_base = canopy_base_y + canopy_height * math.cos(theta)
        row = []
        for gi in range(gores):
            ang = (gi / float(gores)) * math.pi * 2.0
            # Subtle scalloped bulge between shroud attachment points
            gore_mid = abs(((gi % 2) - 0.5) * 2.0)
            scallop = math.sin(t * math.pi) * 0.045
            r = r_base + scallop
            y = y_base - (0.06 * gore_mid if ri == rings else 0.0)
            v = bm.verts.new((math.cos(ang) * r, y, math.sin(ang) * r))
            row.append(v)
        ring_verts.append(row)

    # Create quad faces per gore and assign alternating realistic materials
    mesh = bpy.data.meshes.new('Parachute_Canopy')
    for ri in range(rings):
        for gi in range(gores):
            g_next = (gi + 1) % gores
            v00 = ring_verts[ri][gi]
            v01 = ring_verts[ri][g_next]
            v11 = ring_verts[ri + 1][g_next]
            v10 = ring_verts[ri + 1][gi]
            f = bm.faces.new((v00, v01, v11, v10))
            # Alternating high-vis rescue orange, sand, and olive panels
            if gi % 4 == 0:
                f.material_index = 1
            elif gi % 2 == 1:
                f.material_index = 2
            else:
                f.material_index = 0
            for idx, loop in enumerate(f.loops):
                u_val = (gi + (1 if idx in (1, 2) else 0)) / float(gores)
                v_val = (ri + (1 if idx in (2, 3) else 0)) / float(rings)
                loop[uv_layer].uv = (u_val * 2.0, v_val)

    bm.normal_update()
    bm.to_mesh(mesh)
    bm.free()

    canopy_obj = bpy.data.objects.new('Parachute_Canopy', mesh)
    canopy_obj.data.materials.append(mat_nylon_olive)
    canopy_obj.data.materials.append(mat_nylon_orange)
    canopy_obj.data.materials.append(mat_nylon_sand)
    # Add Solidify modifier so canopy is visible from both top and underside without backface culling issues
    mod = canopy_obj.modifiers.new('Solidify', 'SOLIDIFY')
    mod.thickness = 0.025
    mod.offset = 0.0
    bpy.context.scene.collection.objects.link(canopy_obj)
    canopy_obj.parent = root

    # 16 Shroud Lines converging to 4 Corner Risers above the crate shackles
    shackle_corners = [
        Vector((0.66, 1.42, 0.66)),
        Vector((-0.66, 1.42, 0.66)),
        Vector((-0.66, 1.42, -0.66)),
        Vector((0.66, 1.42, -0.66)),
    ]
    riser_hubs = [
        Vector((0.52, 2.05, 0.52)),
        Vector((-0.52, 2.05, 0.52)),
        Vector((-0.52, 2.05, -0.52)),
        Vector((0.52, 2.05, -0.52)),
    ]

    # 4 heavy lower riser straps from shackle lugs to riser hubs
    for idx in range(4):
        p0 = shackle_corners[idx]
        p1 = riser_hubs[idx]
        mid = (p0 + p1) * 0.5
        vec = p1 - p0
        length = vec.length
        quat = vec.normalized().to_track_quat('Z', 'Y')
        add_cyl(root, f'RiserStrap_{idx}', 0.024, length, mid, quat.to_euler(), mat_harness, segs=6)

    # 16 shroud cords from riser hubs to canopy skirt rim
    for gi in range(gores):
        ang = (gi / float(gores)) * math.pi * 2.0
        skirt_pt = Vector((math.cos(ang) * radius, canopy_base_y, math.sin(ang) * radius))
        # Pick closest riser hub
        hub = min(riser_hubs, key=lambda h: (h - skirt_pt).length)
        mid = (hub + skirt_pt) * 0.5
        vec = skirt_pt - hub
        length = vec.length
        quat = vec.normalized().to_track_quat('Z', 'Y')
        add_cyl(root, f'ShroudCord_{gi}', 0.011, length, mid, quat.to_euler(), mat_cord, segs=5)


def main():
    clear_scene()

    crate_root = bpy.data.objects.new('AirDropCrate', None)
    bpy.context.scene.collection.objects.link(crate_root)
    build_crate(crate_root)

    chute_root = bpy.data.objects.new('AirDropChute', None)
    bpy.context.scene.collection.objects.link(chute_root)
    build_parachute(chute_root)

    # Select all objects and apply modifiers before GLB export
    bpy.ops.object.select_all(action='SELECT')
    for obj in bpy.context.scene.objects:
        if obj.type == 'MESH' and obj.modifiers:
            bpy.context.view_layer.objects.active = obj
            for mod in list(obj.modifiers):
                bpy.ops.object.modifier_apply(modifier=mod.name)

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
    print(f'Exported Air Drop GLB -> {OUT_GLB}')


if __name__ == '__main__':
    main()
