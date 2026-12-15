"""Build and export realistic Air Support GLB models (Bomber, AC-130 Spooky, Repair Drone).

Run:
  "C:\\Program Files\\Blender Foundation\\Blender 5.3\\blender.exe" --background --python assets/blender/air_support/build_air_support.py
"""
import math
import os
import bpy
import bmesh
import numpy as np
from mathutils import Euler, Matrix, Vector

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
OUT_DIR = os.path.join(ROOT, 'public', 'models')
os.makedirs(OUT_DIR, exist_ok=True)


def clear_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_aircraft_material(name, base_rgb, variation=0.025, metallic=0.55, rough_base=0.45, panel_lines=True):
    """Generate a procedural PBR aircraft skin material with panel seams, grime, and roughness."""
    size = 256
    rng = np.random.default_rng(abs(hash(name)) % (2**32))
    y_idx, x_idx = np.mgrid[0:size, 0:size]

    fine = rng.normal(0.0, 1.0, (size, size))
    coarse_n = rng.normal(0.0, 1.0, (size // 8, size // 8))
    coarse = np.repeat(np.repeat(coarse_n, 8, axis=0), 8, axis=1)
    med_n = rng.normal(0.0, 1.0, (size // 4, size // 4))
    med = np.repeat(np.repeat(med_n, 4, axis=0), 4, axis=1)
    noise = 0.45 * coarse + 0.35 * med + 0.20 * fine

    rgb = np.zeros((size, size, 4), dtype=np.float32)
    for c in range(3):
        rgb[:, :, c] = np.clip(base_rgb[c] + noise * variation, 0.02, 0.98)
    rgb[:, :, 3] = 1.0

    rough = np.clip(rough_base + noise * 0.09, 0.15, 0.92)

    if panel_lines:
        seam_x = ((x_idx % 64) == 0).astype(np.float32)
        seam_y = ((y_idx % 48) == 0).astype(np.float32)
        seam = np.maximum(seam_x, seam_y) * 0.06
        for c in range(3):
            rgb[:, :, c] = np.clip(rgb[:, :, c] - seam, 0.02, 0.98)
        rough = np.clip(rough + seam * 1.4, 0.15, 0.95)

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
    bsdf.inputs['Metallic'].default_value = metallic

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


def make_glass_mat(name, color_rgb=(0.14, 0.56, 0.85), emissive_rgb=(0.02, 0.25, 0.45), strength=0.6):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (*color_rgb, 1.0)
    bsdf.inputs['Metallic'].default_value = 0.85
    bsdf.inputs['Roughness'].default_value = 0.12
    bsdf.inputs['Emission Color'].default_value = (*emissive_rgb, 1.0)
    bsdf.inputs['Emission Strength'].default_value = strength
    return mat


def make_emissive_mat(name, color_rgb, strength=2.6, alpha=1.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
    bsdf.inputs['Base Color'].default_value = (*color_rgb, 1.0)
    bsdf.inputs['Emission Color'].default_value = (*color_rgb, 1.0)
    bsdf.inputs['Emission Strength'].default_value = strength
    bsdf.inputs['Roughness'].default_value = 0.2
    if alpha < 1.0:
        bsdf.inputs['Alpha'].default_value = alpha
        mat.blend_method = 'BLEND' if hasattr(mat, 'blend_method') else 'OPAQUE'
    return mat


def apply_box_uv(bm, scale=0.45):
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


def finalize_bmesh(name, bm, mat, parent, loc=(0, 0, 0), rot=(0, 0, 0), smooth=False, uv_scale=0.45):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if smooth:
        for f in bm.faces:
            f.smooth = True
    apply_box_uv(bm, scale=uv_scale)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    obj.location = Vector(loc)
    obj.rotation_euler = Euler(rot, 'XYZ')
    bpy.context.scene.collection.objects.link(obj)
    if parent is not None:
        obj.parent = parent
    return obj


def loft_fuselage(name, rings, mat, parent, segs=18, smooth=True, uv_scale=0.35):
    """Loft an elliptical fuselage along Z from a list of (z, cx, cy, rx, ry)."""
    bm = bmesh.new()
    vert_rings = []
    for (z, cx, cy, rx, ry) in rings:
        ring_verts = []
        for i in range(segs):
            ang = (2.0 * math.pi * i) / segs
            x = cx + math.cos(ang) * rx
            y = cy + math.sin(ang) * ry
            ring_verts.append(bm.verts.new((x, y, z)))
        vert_rings.append(ring_verts)

    for r in range(len(vert_rings) - 1):
        r0 = vert_rings[r]
        r1 = vert_rings[r + 1]
        for i in range(segs):
            ni = (i + 1) % segs
            bm.faces.new((r0[i], r0[ni], r1[ni], r1[i]))

    # Cap ends
    first_center = bm.verts.new((rings[0][1], rings[0][2], rings[0][0]))
    for i in range(segs):
        ni = (i + 1) % segs
        bm.faces.new((first_center, vert_rings[0][ni], vert_rings[0][i]))

    last_center = bm.verts.new((rings[-1][1], rings[-1][2], rings[-1][0]))
    for i in range(segs):
        ni = (i + 1) % segs
        bm.faces.new((last_center, vert_rings[-1][i], vert_rings[-1][ni]))

    return finalize_bmesh(name, bm, mat, parent, smooth=smooth, uv_scale=uv_scale)


def add_swept_airfoil(name, root_z_le, root_chord, tip_z_le, tip_chord, span_x, root_y, tip_y, root_t, tip_t, mat, parent, side=1):
    """Build a tapered 3D airfoil wing or stabilizer panel with diamond/hexagonal cross-section."""
    bm = bmesh.new()

    def make_section(x, y, z_le, chord, thick):
        # 6-point cambered airfoil loop around Z (leading edge -> upper -> trailing edge -> lower)
        pts = [
            (x, y, z_le),
            (x, y + thick * 0.55, z_le - chord * 0.28),
            (x, y + thick * 0.35, z_le - chord * 0.72),
            (x, y, z_le - chord),
            (x, y - thick * 0.25, z_le - chord * 0.72),
            (x, y - thick * 0.38, z_le - chord * 0.28),
        ]
        return [bm.verts.new(p) for p in pts]

    root_v = make_section(0.0, root_y, root_z_le, root_chord, root_t)
    tip_v = make_section(side * span_x, tip_y, tip_z_le, tip_chord, tip_t)

    n = len(root_v)
    for i in range(n):
        ni = (i + 1) % n
        if side > 0:
            bm.faces.new((root_v[i], root_v[ni], tip_v[ni], tip_v[i]))
        else:
            bm.faces.new((root_v[ni], root_v[i], tip_v[i], tip_v[ni]))

    bm.faces.new(root_v if side < 0 else list(reversed(root_v)))
    bm.faces.new(tip_v if side > 0 else list(reversed(tip_v)))

    return finalize_bmesh(name, bm, mat, parent, smooth=False, uv_scale=0.35)


def add_vertical_fin(name, base_z_le, base_chord, top_z_le, top_chord, height, base_y, thickness, mat, parent):
    """Build a tapered vertical stabilizer fin in the YZ plane."""
    bm = bmesh.new()

    def make_section(y, z_le, chord, thick):
        pts = [
            (0.0, y, z_le),
            (thick * 0.5, y, z_le - chord * 0.32),
            (0.0, y, z_le - chord),
            (-thick * 0.5, y, z_le - chord * 0.32),
        ]
        return [bm.verts.new(p) for p in pts]

    bot = make_section(base_y, base_z_le, base_chord, thickness)
    top = make_section(base_y + height, top_z_le, top_chord, thickness * 0.55)
    for i in range(4):
        ni = (i + 1) % 4
        bm.faces.new((bot[i], bot[ni], top[ni], top[i]))
    bm.faces.new(list(reversed(bot)))
    bm.faces.new(top)
    return finalize_bmesh(name, bm, mat, parent, smooth=False, uv_scale=0.45)


def add_box(name, size, loc, mat, parent, rot=(0, 0, 0), bevel=0.015):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=size, verts=bm.verts)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=bevel, segments=2, affect='EDGES', clamp_overlap=True)
    return finalize_bmesh(name, bm, mat, parent, loc=loc, rot=rot, smooth=False)


def add_cyl(name, r1, r2, length, loc, mat, parent, rot=(0, 0, 0), segs=12, smooth=True):
    """Cylinder/cone along +Y (the model's up axis): r1 at -Y, r2 at +Y. rot=(pi/2, 0, 0) lays it along +Z (nose)."""
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r1, radius2=r2, depth=length)
    # bmesh builds cones along Z; turn Z into Y so every caller's rotation means what it says
    bmesh.ops.rotate(bm, verts=bm.verts, cent=(0, 0, 0), matrix=Matrix.Rotation(-math.pi / 2, 3, 'X'))
    return finalize_bmesh(name, bm, mat, parent, loc=loc, rot=rot, smooth=smooth)


def add_sphere(name, radius, loc, mat, parent, scale=(1, 1, 1), segs=12, rings=8):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=segs, v_segments=rings, radius=radius)
    bmesh.ops.scale(bm, vec=scale, verts=bm.verts)
    return finalize_bmesh(name, bm, mat, parent, loc=loc, smooth=True)


def export_glb(filepath):
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format='GLB',
        use_selection=False,
        export_yup=False,
        export_apply=True,
        export_materials='EXPORT',
        export_normals=True,
        export_texcoords=True,
    )
    print(f'Exported GLB -> {filepath}')


# ---------------------------------------------------------------------------
# 1. STRATEGIC SWEPT-WING JET BOMBER (B-1B Lancer / Tu-160 silhouette)
# ---------------------------------------------------------------------------
def build_bomber():
    clear_scene()
    root = bpy.data.objects.new('AirBomber', None)
    bpy.context.scene.collection.objects.link(root)

    mat_hull = make_aircraft_material('BomberHull', (0.22, 0.26, 0.32), variation=0.025, metallic=0.6, rough_base=0.42)
    mat_wing = make_aircraft_material('BomberWing', (0.28, 0.33, 0.40), variation=0.025, metallic=0.55, rough_base=0.46)
    mat_dark = make_aircraft_material('BomberDark', (0.11, 0.14, 0.18), variation=0.02, metallic=0.72, rough_base=0.38)
    mat_intake = make_aircraft_material('BomberIntake', (0.03, 0.035, 0.04), variation=0.01, metallic=0.3, rough_base=0.7, panel_lines=False)
    mat_glass = make_glass_mat('BomberCanopy', color_rgb=(0.05, 0.09, 0.12), emissive_rgb=(0.02, 0.05, 0.08), strength=0.15)
    mat_burner = make_emissive_mat('BomberNozzleGlow', (1.0, 0.45, 0.12), strength=1.6)
    mat_green = make_emissive_mat('NavGreen', (0.15, 0.9, 0.35), strength=2.5)
    mat_red = make_emissive_mat('NavRed', (0.95, 0.2, 0.2), strength=2.5)

    # Blended area-ruled fuselage (+Z nose -> -Z tail)
    fuselage_rings = [
        (3.45, 0.0, -0.04, 0.02, 0.02),
        (3.05, 0.0, -0.02, 0.14, 0.11),
        (2.45, 0.0, 0.02, 0.28, 0.21),
        (1.65, 0.0, 0.04, 0.38, 0.27),
        (0.65, 0.0, 0.02, 0.44, 0.30),
        (-0.55, 0.0, 0.00, 0.42, 0.29),
        (-1.55, 0.0, 0.02, 0.32, 0.24),
        (-2.25, 0.0, 0.04, 0.16, 0.14),
        (-2.60, 0.0, 0.05, 0.04, 0.04),
    ]
    loft_fuselage('BomberFuselage', fuselage_rings, mat_hull, root, segs=20)

    # Radome nose tip & dorsal spine fairing
    loft_fuselage(
        'BomberRadome',
        [(3.48, 0, -0.04, 0.015, 0.015), (3.12, 0, -0.02, 0.13, 0.10), (2.82, 0, -0.01, 0.20, 0.15)],
        mat_dark,
        root,
        segs=16,
    )
    add_box('DorsalSpine', (0.24, 0.14, 2.75), (0.0, 0.28, -0.1), mat_wing, root, bevel=0.04)
    add_box('BombBayDoors', (0.44, 0.06, 1.65), (0.0, -0.26, 0.05), mat_dark, root, bevel=0.015)

    # Low flush canopy blended into the nose: a dark tinted glass blister, not a flat pane
    add_sphere('CockpitGlass', 1.0, (0.0, 0.25, 2.02), mat_glass, root, scale=(0.15, 0.085, 0.44), segs=16, rings=10)

    # Swept variable-geometry main wings
    for side, tag in [(1, 'L'), (-1, 'R')]:
        add_swept_airfoil(
            f'MainWing_{tag}',
            root_z_le=1.05,
            root_chord=1.45,
            tip_z_le=-0.55,
            tip_chord=0.45,
            span_x=3.35,
            root_y=0.02,
            tip_y=-0.04,
            root_t=0.14,
            tip_t=0.06,
            mat=mat_wing,
            parent=root,
            side=side,
        )
        # Wing glove fairing
        add_swept_airfoil(
            f'WingGlove_{tag}',
            root_z_le=1.45,
            root_chord=1.85,
            tip_z_le=0.95,
            tip_chord=1.25,
            span_x=0.82,
            root_y=0.04,
            tip_y=0.02,
            root_t=0.16,
            tip_t=0.12,
            mat=mat_hull,
            parent=root,
            side=side,
        )
        # Swept horizontal stabilizer
        add_swept_airfoil(
            f'TailStab_{tag}',
            root_z_le=-1.35,
            root_chord=0.72,
            tip_z_le=-2.05,
            tip_chord=0.28,
            span_x=1.28,
            root_y=0.22,
            tip_y=0.18,
            root_t=0.08,
            tip_t=0.04,
            mat=mat_wing,
            parent=root,
            side=side,
        )

    # Tall swept vertical tail fin
    add_vertical_fin('VerticalTail', -1.05, 1.05, -2.05, 0.45, 1.08, 0.18, 0.09, mat_hull, root)

    # Twin paired turbofan nacelles under inner wings, running along the fuselage axis
    for side in [-1, 1]:
        for x_off in [0.62, 0.96]:
            add_cyl(f'Nacelle_{side}_{x_off}', 0.13, 0.14, 1.48, (side * x_off, -0.15, -0.18), mat_dark, root, rot=(math.pi / 2, 0, 0), segs=14)
            add_cyl(f'IntakeLip_{side}_{x_off}', 0.135, 0.12, 0.12, (side * x_off, -0.15, 0.58), mat_hull, root, rot=(math.pi / 2, 0, 0), segs=14)
            add_cyl(f'IntakeMouth_{side}_{x_off}', 0.105, 0.105, 0.012, (side * x_off, -0.15, 0.642), mat_intake, root, rot=(math.pi / 2, 0, 0), segs=14)
            add_cyl(f'ExhaustNozzle_{side}_{x_off}', 0.10, 0.12, 0.22, (side * x_off, -0.15, -0.98), mat_dark, root, rot=(math.pi / 2, 0, 0), segs=12)
            # Hot turbine glow recessed in the nozzle mouth (a solid flame cone reads as a white spike)
            add_cyl(f'NozzleGlow_{side}_{x_off}', 0.085, 0.085, 0.02, (side * x_off, -0.15, -1.095), mat_burner, root, rot=(math.pi / 2, 0, 0), segs=12)

    # Wingtip navigation lights
    add_sphere('NavLight_L', 0.055, (3.32, -0.03, -0.78), mat_green, root)
    add_sphere('NavLight_R', 0.055, (-3.32, -0.03, -0.78), mat_red, root)

    export_glb(os.path.join(OUT_DIR, 'air_bomber.glb'))


# ---------------------------------------------------------------------------
# 2. AC-130 SPOOKY GUNSHIP (High-wing C-130 turboprop + port cannons)
# ---------------------------------------------------------------------------
def build_ac130():
    clear_scene()
    root = bpy.data.objects.new('AirAc130', None)
    bpy.context.scene.collection.objects.link(root)

    mat_hull = make_aircraft_material('Ac130Hull', (0.24, 0.28, 0.34), variation=0.025, metallic=0.48, rough_base=0.52)
    mat_wing = make_aircraft_material('Ac130Wing', (0.30, 0.34, 0.40), variation=0.025, metallic=0.45, rough_base=0.55)
    mat_dark = make_aircraft_material('Ac130Dark', (0.11, 0.14, 0.18), variation=0.02, metallic=0.68, rough_base=0.42)
    mat_gun = make_aircraft_material('Ac130Gun', (0.06, 0.08, 0.10), variation=0.01, metallic=0.88, rough_base=0.32, panel_lines=False)
    mat_glass = make_glass_mat('Ac130Cockpit', color_rgb=(0.05, 0.09, 0.12), emissive_rgb=(0.02, 0.05, 0.08), strength=0.15)
    mat_prop = make_emissive_mat('Ac130PropBlade', (0.78, 0.82, 0.88), strength=0.15)
    mat_disc = make_emissive_mat('Ac130PropDisc', (0.65, 0.72, 0.80), strength=0.1, alpha=0.18)
    mat_green = make_emissive_mat('AcNavGreen', (0.15, 0.9, 0.35), strength=2.4)
    mat_red = make_emissive_mat('AcNavRed', (0.95, 0.2, 0.2), strength=2.4)

    # Stout C-130 cargo fuselage with rounded nose and upswept rear cargo ramp
    fuselage_rings = [
        (2.42, 0.0, -0.06, 0.04, 0.04),
        (2.22, 0.0, -0.05, 0.20, 0.18),
        (1.88, 0.0, -0.02, 0.35, 0.32),
        (1.38, 0.0, 0.02, 0.44, 0.43),
        (0.50, 0.0, 0.02, 0.46, 0.45),
        (-0.85, 0.0, 0.02, 0.46, 0.45),
        (-1.55, 0.0, 0.14, 0.38, 0.34),
        (-2.25, 0.0, 0.28, 0.22, 0.20),
        (-2.72, 0.0, 0.36, 0.07, 0.07),
    ]
    loft_fuselage('Ac130Fuselage', fuselage_rings, mat_hull, root, segs=20)

    # Anti-glare nose radome tip & stepped greenhouse cockpit
    add_sphere('Ac130Radome', 0.21, (0.0, -0.05, 2.26), mat_dark, root, scale=(1.0, 0.9, 1.2))
    # C-130 flight-deck glazing: framed panes wrapped onto the nose skin (fuselage rings 1.88 -> 1.38)
    def nose_point(z, t, offset):
        f = (1.88 - z) / 0.50
        cy, rx, ry = -0.02 + 0.04 * f, 0.35 + 0.09 * f, 0.32 + 0.11 * f
        return (math.sin(t) * (rx + offset), cy + math.cos(t) * (ry + offset), z)

    def nose_patch(name, panes, mat, offset):
        bm = bmesh.new()
        for (t0, t1, z0, z1) in panes:
            steps = 3
            for k in range(steps):
                ta = math.radians(t0 + (t1 - t0) * k / steps)
                tb = math.radians(t0 + (t1 - t0) * (k + 1) / steps)
                quad = [nose_point(z0, ta, offset), nose_point(z0, tb, offset), nose_point(z1, tb, offset), nose_point(z1, ta, offset)]
                bm.faces.new([bm.verts.new(v) for v in quad])
        return finalize_bmesh(name, bm, mat, root, smooth=True)

    # Dark frame band under the windows, then individual glass panes on top of it
    nose_patch('CockpitFrame', [(-100, 100, 1.46, 1.85)], mat_dark, 0.010)
    main_row = [(-78 + i * 26 + 1.5, -78 + (i + 1) * 26 - 1.5, 1.60, 1.82) for i in range(6)]
    eyebrow_row = [(-44 + i * 22 + 1.5, -44 + (i + 1) * 22 - 1.5, 1.49, 1.57) for i in range(4)]
    side_row = [(-97, -82, 1.50, 1.70), (82, 97, 1.50, 1.70)]
    nose_patch('CockpitGlass', main_row + eyebrow_row + side_row, mat_glass, 0.016)

    # Lower fuselage main landing gear sponsons
    for side in [-1, 1]:
        add_box(f'GearSponson_{side}', (0.20, 0.28, 1.32), (side * 0.46, -0.28, -0.15), mat_dark, root, bevel=0.05)

    # Under-nose FLIR sensor turret & dorsal satcom radome
    add_sphere('FlirTurret', 0.15, (0.0, -0.36, 1.58), mat_dark, root)
    add_sphere('SatcomDome', 0.18, (0.0, 0.48, 0.45), mat_wing, root, scale=(1.0, 0.55, 1.4))

    # High-mounted straight-leading-edge C-130 wings
    for side, tag in [(1, 'L'), (-1, 'R')]:
        add_swept_airfoil(
            f'AcWing_{tag}',
            root_z_le=0.62,
            root_chord=1.18,
            tip_z_le=0.36,
            tip_chord=0.58,
            span_x=3.55,
            root_y=0.38,
            tip_y=0.32,
            root_t=0.14,
            tip_t=0.07,
            mat=mat_wing,
            parent=root,
            side=side,
        )
        add_swept_airfoil(
            f'AcTailStab_{tag}',
            root_z_le=-1.92,
            root_chord=0.68,
            tip_z_le=-2.15,
            tip_chord=0.34,
            span_x=1.52,
            root_y=0.34,
            tip_y=0.34,
            root_t=0.08,
            tip_t=0.04,
            mat=mat_wing,
            parent=root,
            side=side,
        )

    # Tall C-130 vertical stabilizer fin
    add_vertical_fin('AcVerticalTail', -1.55, 1.12, -2.28, 0.56, 1.28, 0.34, 0.09, mat_hull, root)

    # 4 wing-mounted Allison T56 turboprop nacelles with spinning 4-blade propellers
    prop_idx = 0
    for side in [-1, 1]:
        for span_x in [1.28, 2.32]:
            add_cyl(f'TurboNacelle_{prop_idx}', 0.12, 0.10, 0.92, (side * span_x, 0.32, 0.52), mat_dark, root, rot=(math.pi / 2, 0, 0), segs=12)
            add_cyl(f'TurboSpinner_{prop_idx}', 0.095, 0.01, 0.22, (side * span_x, 0.32, 1.08), mat_hull, root, rot=(math.pi / 2, 0, 0), segs=12)

            prop_empty = bpy.data.objects.new(f'Propeller_{prop_idx}', None)
            prop_empty.location = Vector((side * span_x, 0.32, 1.02))
            bpy.context.scene.collection.objects.link(prop_empty)
            prop_empty.parent = root

            add_box(f'PropBladeA_{prop_idx}', (0.72, 0.055, 0.02), (0, 0, 0), mat_prop, prop_empty, bevel=0.004)
            add_box(f'PropBladeB_{prop_idx}', (0.055, 0.72, 0.02), (0, 0, 0), mat_prop, prop_empty, bevel=0.004)
            add_cyl(f'PropBlur_{prop_idx}', 0.37, 0.37, 0.01, (0, 0, 0), mat_disc, prop_empty, rot=(math.pi / 2, 0, 0), segs=18)
            prop_idx += 1

    # Inward-facing (-X side during clockwise bank) AC-130 gunship armament:
    # 105mm M102 howitzer, 40mm Bofors, and twin 25mm Gatling barrels
    add_cyl('Howitzer105', 0.052, 0.048, 0.62, (-0.58, -0.08, -0.42), mat_gun, root, rot=(0, 0, math.pi / 2 + 0.18), segs=10)
    add_cyl('Bofors40', 0.034, 0.030, 0.52, (-0.54, -0.10, 0.12), mat_gun, root, rot=(0, 0, math.pi / 2 + 0.18), segs=10)
    add_cyl('Gatling25', 0.025, 0.022, 0.38, (-0.50, -0.10, 0.66), mat_gun, root, rot=(0, 0, math.pi / 2 + 0.18), segs=8)

    add_sphere('AcNavLight_L', 0.06, (3.52, 0.33, 0.12), mat_green, root)
    add_sphere('AcNavLight_R', 0.06, (-3.52, 0.33, 0.12), mat_red, root)

    export_glb(os.path.join(OUT_DIR, 'air_ac130.glb'))


# ---------------------------------------------------------------------------
# 3. TACTICAL FIELD-REPAIR QUADROTOR UAV
# ---------------------------------------------------------------------------
def build_repair_drone():
    clear_scene()
    root = bpy.data.objects.new('AirRepairDrone', None)
    bpy.context.scene.collection.objects.link(root)

    mat_carbon = make_aircraft_material('DroneCarbon', (0.11, 0.14, 0.19), variation=0.018, metallic=0.65, rough_base=0.38, panel_lines=False)
    mat_shell = make_aircraft_material('DroneShell', (0.22, 0.27, 0.34), variation=0.02, metallic=0.52, rough_base=0.44)
    mat_battery = make_aircraft_material('DroneBattery', (0.30, 0.36, 0.44), variation=0.02, metallic=0.35, rough_base=0.52)
    mat_teal = make_emissive_mat('DroneTeal', (0.18, 0.85, 0.75), strength=2.4)
    mat_rotor = make_emissive_mat('DroneRotor', (0.86, 0.90, 0.95), strength=0.12)
    mat_disc = make_emissive_mat('DroneRotorDisc', (0.58, 0.65, 0.74), strength=0.08, alpha=0.16)
    mat_green = make_emissive_mat('DroneNavGreen', (0.15, 0.9, 0.35), strength=2.6)
    mat_red = make_emissive_mat('DroneNavRed', (0.95, 0.2, 0.2), strength=2.6)

    # Sculpted aerodynamic drone fuselage
    body_rings = [
        (0.56, 0.0, -0.02, 0.06, 0.04),
        (0.36, 0.0, 0.00, 0.20, 0.09),
        (0.05, 0.0, 0.01, 0.25, 0.10),
        (-0.32, 0.0, 0.01, 0.22, 0.09),
        (-0.52, 0.0, 0.00, 0.10, 0.05),
    ]
    loft_fuselage('DroneBody', body_rings, mat_carbon, root, segs=16)

    # Dorsal LiPo battery pack + GPS puck mast + strobe
    add_box('BatteryPack', (0.32, 0.12, 0.50), (0.0, 0.12, -0.06), mat_battery, root, bevel=0.025)
    add_cyl('GpsMast', 0.022, 0.026, 0.15, (0.0, 0.23, -0.20), mat_carbon, root, segs=8)
    add_cyl('GpsPuck', 0.11, 0.12, 0.045, (0.0, 0.31, -0.20), mat_shell, root, segs=12)
    add_sphere('Beacon', 0.05, (0.0, 0.35, -0.20), mat_teal, root)

    # Forward dual-lens optical/LiDAR gimbal
    add_sphere('OpticalTurret', 0.11, (0.0, -0.09, 0.40), mat_carbon, root)
    add_cyl('OpticalLens', 0.048, 0.048, 0.06, (0.0, -0.09, 0.49), mat_teal, root, rot=(math.pi / 2, 0, 0), segs=10)

    # Under-slung articulated plasma-welder arm
    add_cyl('WelderGimbal', 0.10, 0.08, 0.10, (0.0, -0.12, 0.05), mat_shell, root, segs=10)
    add_cyl('WelderArm', 0.04, 0.032, 0.24, (0.0, -0.24, 0.09), mat_carbon, root, rot=(0.24, 0, 0), segs=8)
    add_cyl('WelderNozzle', 0.055, 0.015, 0.12, (0.0, -0.35, 0.12), mat_teal, root, rot=(math.pi, 0, 0), segs=10)

    # Tubular landing skids
    for side in [-1, 1]:
        add_cyl(f'SkidRail_{side}', 0.022, 0.022, 0.80, (side * 0.28, -0.28, 0.0), mat_carbon, root, rot=(math.pi / 2, 0, 0), segs=8)
        add_cyl(f'SkidStrutF_{side}', 0.018, 0.018, 0.24, (side * 0.23, -0.17, 0.22), mat_carbon, root, rot=(0, 0, side * 0.35), segs=8)
        add_cyl(f'SkidStrutR_{side}', 0.018, 0.018, 0.24, (side * 0.23, -0.17, -0.22), mat_carbon, root, rot=(0, 0, side * 0.35), segs=8)

    # 4 swept X-frame arms, brushless motor bells, protective rings, and spinning rotors
    arm_angles = [math.pi / 4, 3 * math.pi / 4, 5 * math.pi / 4, 7 * math.pi / 4]
    arm_radius = 0.72
    for idx, ang in enumerate(arm_angles):
        tip_x = math.cos(ang) * arm_radius
        tip_z = math.sin(ang) * arm_radius
        yaw = math.atan2(tip_x, tip_z)

        add_cyl(f'Arm_{idx}', 0.032, 0.040, arm_radius, (tip_x * 0.52, 0.05, tip_z * 0.52), mat_carbon, root, rot=(math.pi / 2 - 0.08, yaw, 0), segs=8)
        add_cyl(f'MotorBell_{idx}', 0.085, 0.075, 0.12, (tip_x, 0.10, tip_z), mat_shell, root, segs=12)

        # Protective shroud ring (torus built from 18 segments in bmesh)
        bm_ring = bmesh.new()
        ring_segs = 18
        tube_segs = 6
        R_maj = 0.31
        r_min = 0.018
        ring_verts = []
        for i in range(ring_segs):
            th = 2.0 * math.pi * i / ring_segs
            cx, cz = math.cos(th) * R_maj, math.sin(th) * R_maj
            sub = []
            for j in range(tube_segs):
                ph = 2.0 * math.pi * j / tube_segs
                vx = cx + math.cos(th) * math.cos(ph) * r_min
                vy = math.sin(ph) * r_min
                vz = cz + math.sin(th) * math.cos(ph) * r_min
                sub.append(bm_ring.verts.new((vx, vy, vz)))
            ring_verts.append(sub)
        for i in range(ring_segs):
            ni = (i + 1) % ring_segs
            for j in range(tube_segs):
                nj = (j + 1) % tube_segs
                bm_ring.faces.new((ring_verts[i][j], ring_verts[ni][j], ring_verts[ni][nj], ring_verts[i][nj]))
        finalize_bmesh(f'PropGuard_{idx}', bm_ring, mat_carbon, root, loc=(tip_x, 0.13, tip_z), smooth=True)

        rotor_empty = bpy.data.objects.new(f'Rotor_{idx}', None)
        rotor_empty.location = Vector((tip_x, 0.17, tip_z))
        bpy.context.scene.collection.objects.link(rotor_empty)
        rotor_empty.parent = root

        add_box(f'RotorBlade_{idx}', (0.56, 0.014, 0.055), (0, 0, 0), mat_rotor, rotor_empty, bevel=0.004)
        add_cyl(f'RotorDisc_{idx}', 0.28, 0.28, 0.008, (0, 0, 0), mat_disc, rotor_empty, segs=16)

        led_mat = (mat_green if tip_x > 0 else mat_red) if tip_z > 0 else mat_teal
        add_sphere(f'NavLed_{idx}', 0.032, (tip_x, 0.025, tip_z), led_mat, root)

    export_glb(os.path.join(OUT_DIR, 'air_repair_drone.glb'))


def main():
    build_bomber()
    build_ac130()
    build_repair_drone()


if __name__ == '__main__':
    main()
