"""BATTLE TANK - Defensive Fortification Turrets Blender Build Script.

Builds three authentic stationary defense turrets:
  1. turret_cannon.glb   - Heavy AP Anti-Tank Cannon Bastion
  2. turret_howitzer.glb - Heavy 152mm Mortar / Howitzer Siege Redoubt
  3. turret_mlrs.glb     - Heavy 6-Tube Hydra MLRS Rocket Battery

Conventions:
  Blender axes: +X = front (barrel pointing +X), +Y = left, +Z = up, 1 unit = 1 m.
  Exports to GLB with Y-up for Three.js.
  Each model contains:
    - Hull_Base   : stationary reinforced concrete octagonal barbette (1x1 tile footprint: ~1.85m)
    - Turret_Base : rotating armored turret dome (rotates around Z in Blender / Y in Three.js)
    - Gun_Base    : gun barrels / rocket launch pod (attached to Turret_Base)

Usage:
  blender --background --factory-startup --python assets/blender/turrets/build_turrets.py -- <out_dir>
"""
import bpy, bmesh, math, os, sys
from mathutils import Matrix, Vector, Euler

# Ensure absolute output directory
OUT_DIR = os.path.abspath(sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else os.path.dirname(__file__))
os.makedirs(OUT_DIR, exist_ok=True)
PUBLIC_MODELS_DIR = os.path.abspath(os.path.join(os.path.dirname(__file__), '..', '..', 'public', 'models'))

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
from vertex_ao import GLTF_AO_EXPORT_OPTIONS, bake_vertex_ao  # noqa: E402

def T(loc, rot=(0, 0, 0)):
    return Matrix.Translation(loc) @ Euler(rot, 'XYZ').to_matrix().to_4x4()

def make_pbr_mat(name, base_color, roughness=0.6, metallic=0.2):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    if bsdf:
        bsdf.inputs['Base Color'].default_value = (*base_color, 1.0)
        bsdf.inputs['Roughness'].default_value = roughness
        bsdf.inputs['Metallic'].default_value = metallic
    return mat

def bake_contact_ao(scene):
    """Bakes vertex AO on every part; only the barbette stands on the ground (local z = 0)."""
    for ob in scene.objects:
        if ob.type == 'MESH':
            bake_vertex_ao(ob.data, distance=0.6, ground=ob.name == 'Hull_Base', ground_weight=0.6)

def octagonal_verts(radius, z):
    verts = []
    for i in range(8):
        angle = (i * math.pi / 4.0) + (math.pi / 8.0)
        verts.append((radius * math.cos(angle), radius * math.sin(angle), z))
    return verts

def setup_render_camera(scene, cam_pos, target_pos):
    scene.render.resolution_x = 800
    scene.render.resolution_y = 600
    scene.render.film_transparent = True
    
    # Sun light
    light_data = bpy.data.lights.new(name='Key_Sun', type='SUN')
    light_data.energy = 4.5
    light_ob = bpy.data.objects.new(name='Key_Sun', object_data=light_data)
    scene.collection.objects.link(light_ob)
    light_ob.rotation_euler = (math.radians(50), math.radians(25), math.radians(-35))

    fill_data = bpy.data.lights.new(name='Fill_Light', type='SUN')
    fill_data.energy = 2.0
    fill_ob = bpy.data.objects.new(name='Fill_Light', object_data=fill_data)
    scene.collection.objects.link(fill_ob)
    fill_ob.rotation_euler = (math.radians(60), math.radians(-30), math.radians(140))

    # Camera
    cam_data = bpy.data.cameras.new(name='PreviewCam')
    cam_data.lens = 55
    cam_ob = bpy.data.objects.new(name='PreviewCam', object_data=cam_data)
    scene.collection.objects.link(cam_ob)
    cam_ob.location = cam_pos
    
    # Look at target
    dir_vec = Vector(target_pos) - Vector(cam_pos)
    rot_quat = dir_vec.to_track_quat('-Z', 'Y')
    cam_ob.rotation_euler = rot_quat.to_euler()
    scene.camera = cam_ob

def build_concrete_barbette(bm):
    # Layer 1: Foundation base (octagonal)
    # Bottom z=0.0 (r=0.96), Top z=0.38 (r=0.86)
    bot = octagonal_verts(0.96, 0.0)
    mid = octagonal_verts(0.86, 0.38)
    top = octagonal_verts(0.78, 0.54)
    
    b_verts = [bm.verts.new(v) for v in bot]
    m_verts = [bm.verts.new(v) for v in mid]
    t_verts = [bm.verts.new(v) for v in top]
    
    # Bottom cap
    bm.faces.new(b_verts[::-1])
    # Lower sloped facets
    for i in range(8):
        j = (i + 1) % 8
        bm.faces.new((b_verts[i], b_verts[j], m_verts[j], m_verts[i]))
    # Upper sloped facets
    for i in range(8):
        j = (i + 1) % 8
        bm.faces.new((m_verts[i], m_verts[j], t_verts[j], t_verts[i]))
    # Top face
    bm.faces.new(t_verts)

    # Steel Collar Ring (mounting ring) at z=0.54 to 0.62, r=0.74
    ret = bmesh.ops.create_cone(
        bm, cap_ends=True, segments=24, radius1=0.74, radius2=0.74, depth=0.08,
        matrix=Matrix.Translation((0, 0, 0.58))
    )
    
    # 8 Corner Anchor Rebar Brackets
    for i in range(8):
        ang = (i * math.pi / 4.0) + (math.pi / 8.0)
        bx = 0.88 * math.cos(ang)
        by = 0.88 * math.sin(ang)
        bmesh.ops.create_cube(
            bm, size=1.0,
            matrix=Matrix.Translation((bx, by, 0.20)) @ Euler((0, 0.25, ang), 'XYZ').to_matrix().to_4x4() @ Matrix.Diagonal((0.10, 0.16, 0.35, 1))
        )
    
    # Armored Vision Slits on 4 facets
    for i in (0, 2, 4, 6):
        ang = (i * math.pi / 4.0) + (math.pi / 8.0)
        sx = 0.84 * math.cos(ang)
        sy = 0.84 * math.sin(ang)
        bmesh.ops.create_cube(
            bm, size=1.0,
            matrix=Matrix.Translation((sx, sy, 0.32)) @ Euler((0, 0, ang), 'XYZ').to_matrix().to_4x4() @ Matrix.Diagonal((0.08, 0.28, 0.10, 1))
        )

# ---------------------------------------------------------------------------
# 1. CANNON BASTION BUILDER
# ---------------------------------------------------------------------------
def build_turret_cannon():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene

    concrete_mat = make_pbr_mat('Concrete_Heavy', (0.10, 0.10, 0.105), roughness=0.95, metallic=0.02)
    armor_mat = make_pbr_mat('Armor_Plates', (0.065, 0.072, 0.08), roughness=0.78, metallic=0.30)
    steel_mat = make_pbr_mat('Steel_DarkGunmetal', (0.055, 0.06, 0.065), roughness=0.56, metallic=0.50)
    hazard_mat = make_pbr_mat('Hazard_Warning', (0.60, 0.40, 0.07), roughness=0.62, metallic=0.05)

    root = bpy.data.objects.new('Turret_Root', None)
    scene.collection.objects.link(root)

    # Base Mesh
    bm_base = bmesh.new()
    build_concrete_barbette(bm_base)
    bmesh.ops.recalc_face_normals(bm_base, faces=bm_base.faces)
    mesh_base = bpy.data.meshes.new('Hull_Base_Mesh')
    bm_base.to_mesh(mesh_base)
    bm_base.free()
    mesh_base.materials.append(concrete_mat)
    ob_base = bpy.data.objects.new('Hull_Base', mesh_base)
    scene.collection.objects.link(ob_base)
    ob_base.parent = root

    # Turret Mesh (rotates around Z at z=0.62)
    bm_turret = bmesh.new()
    # Main cast turret body (curved/sloped MBT turret)
    bmesh.ops.create_cube(
        bm_turret, size=1.0,
        matrix=Matrix.Translation((-0.05, 0, 0.18)) @ Matrix.Diagonal((1.30, 1.10, 0.36, 1))
    )
    # Sloped front cheek armor wedges
    bmesh.ops.create_cube(
        bm_turret, size=1.0,
        matrix=Matrix.Translation((0.40, 0.36, 0.16)) @ Euler((0, -0.15, -0.45), 'XYZ').to_matrix().to_4x4() @ Matrix.Diagonal((0.45, 0.32, 0.30, 1))
    )
    bmesh.ops.create_cube(
        bm_turret, size=1.0,
        matrix=Matrix.Translation((0.40, -0.36, 0.16)) @ Euler((0, -0.15, 0.45), 'XYZ').to_matrix().to_4x4() @ Matrix.Diagonal((0.45, 0.32, 0.30, 1))
    )
    # Commander Cupola
    bmesh.ops.create_cone(
        bm_turret, cap_ends=True, segments=16, radius1=0.22, radius2=0.20, depth=0.16,
        matrix=Matrix.Translation((-0.22, 0.28, 0.42))
    )
    # Targeting Sensor / Laser Rangefinder Box
    bmesh.ops.create_cube(
        bm_turret, size=1.0,
        matrix=Matrix.Translation((0.26, -0.32, 0.38)) @ Matrix.Diagonal((0.28, 0.22, 0.16, 1))
    )
    # Rear Ammo Bustle
    bmesh.ops.create_cube(
        bm_turret, size=1.0,
        matrix=Matrix.Translation((-0.58, 0, 0.20)) @ Matrix.Diagonal((0.36, 0.88, 0.28, 1))
    )
    # Smoke Mortar Banks (3 on left, 3 on right)
    for s in (1, -1):
        for i in range(3):
            bx = 0.05 - i * 0.12
            by = s * 0.58
            bmesh.ops.create_cone(
                bm_turret, cap_ends=True, segments=10, radius1=0.035, radius2=0.035, depth=0.20,
                matrix=Matrix.Translation((bx, by, 0.34)) @ Euler((s * 0.45, -0.35, s * 0.25), 'XYZ').to_matrix().to_4x4()
            )

    bmesh.ops.recalc_face_normals(bm_turret, faces=bm_turret.faces)
    mesh_turret = bpy.data.meshes.new('Turret_Base_Mesh')
    bm_turret.to_mesh(mesh_turret)
    bm_turret.free()
    mesh_turret.materials.append(armor_mat)
    ob_turret = bpy.data.objects.new('Turret_Base', mesh_turret)
    ob_turret.location = (0, 0, 0.62)
    scene.collection.objects.link(ob_turret)
    ob_turret.parent = root

    # Gun Mesh (attached to Turret_Base)
    bm_gun = bmesh.new()
    # Heavy Cannon Mantlet
    bmesh.ops.create_cube(
        bm_gun, size=1.0,
        matrix=Matrix.Translation((0.62, 0, 0.18)) @ Matrix.Diagonal((0.26, 0.46, 0.28, 1))
    )
    # Long Heavy AP Cannon Barrel (length 1.55m, radius 0.075)
    X_ROT = Euler((0, math.pi / 2.0, 0), 'XYZ').to_matrix().to_4x4()
    bmesh.ops.create_cone(
        bm_gun, cap_ends=True, segments=24, radius1=0.085, radius2=0.070, depth=1.55,
        matrix=Matrix.Translation((1.48, 0, 0.18)) @ X_ROT
    )
    # Recoil Recuperator Cylinders above barrel
    for s in (1, -1):
        bmesh.ops.create_cone(
            bm_gun, cap_ends=True, segments=12, radius1=0.045, radius2=0.045, depth=0.65,
            matrix=Matrix.Translation((0.92, s * 0.10, 0.27)) @ X_ROT
        )
    # Double-Baffle Muzzle Brake
    bmesh.ops.create_cube(
        bm_gun, size=1.0,
        matrix=Matrix.Translation((2.32, 0, 0.18)) @ Matrix.Diagonal((0.24, 0.28, 0.18, 1))
    )
    bmesh.ops.create_cone(
        bm_gun, cap_ends=True, segments=20, radius1=0.065, radius2=0.065, depth=0.10,
        matrix=Matrix.Translation((2.46, 0, 0.18)) @ X_ROT
    )

    bmesh.ops.recalc_face_normals(bm_gun, faces=bm_gun.faces)
    mesh_gun = bpy.data.meshes.new('Gun_Base_Mesh')
    bm_gun.to_mesh(mesh_gun)
    bm_gun.free()
    mesh_gun.materials.append(steel_mat)
    ob_gun = bpy.data.objects.new('Gun_Base', mesh_gun)
    scene.collection.objects.link(ob_gun)
    ob_gun.parent = ob_turret

    # Export GLB
    glb_path = os.path.join(OUT_DIR, 'turret_cannon.glb')
    bake_contact_ao(scene)
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format='GLB',
        use_selection=False,
        export_apply=False,
        export_yup=True,
        **GLTF_AO_EXPORT_OPTIONS
    )
    print('EXPORTED_CANNON', glb_path)

    # Render Preview Image
    setup_render_camera(scene, (3.2, -3.4, 2.8), (0, 0, 0.65))
    scene.render.filepath = os.path.join(OUT_DIR, 'render_cannon.png')
    bpy.ops.render.render(write_still=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT_DIR, 'turret_cannon.blend'))

# ---------------------------------------------------------------------------
# 2. HOWITZER REDOUBT BUILDER
# ---------------------------------------------------------------------------
def build_turret_howitzer():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene

    concrete_mat = make_pbr_mat('Concrete_Heavy', (0.10, 0.102, 0.105), roughness=0.95, metallic=0.02)
    armor_mat = make_pbr_mat('Armor_Plates', (0.058, 0.068, 0.068), roughness=0.8, metallic=0.30)
    steel_mat = make_pbr_mat('Steel_DarkGunmetal', (0.05, 0.055, 0.06), roughness=0.58, metallic=0.50)

    root = bpy.data.objects.new('Turret_Root', None)
    scene.collection.objects.link(root)

    # Base Mesh
    bm_base = bmesh.new()
    build_concrete_barbette(bm_base)
    bmesh.ops.recalc_face_normals(bm_base, faces=bm_base.faces)
    mesh_base = bpy.data.meshes.new('Hull_Base_Mesh')
    bm_base.to_mesh(mesh_base)
    bm_base.free()
    mesh_base.materials.append(concrete_mat)
    ob_base = bpy.data.objects.new('Hull_Base', mesh_base)
    scene.collection.objects.link(ob_base)
    ob_base.parent = root

    # Howitzer Casemate Turret (rotates around Z at z=0.62)
    bm_turret = bmesh.new()
    # High-volume faceted casemate turret
    bmesh.ops.create_cube(
        bm_turret, size=1.0,
        matrix=Matrix.Translation((-0.08, 0, 0.26)) @ Matrix.Diagonal((1.36, 1.18, 0.48, 1))
    )
    # Sloped front glacis plate of casemate
    bmesh.ops.create_cube(
        bm_turret, size=1.0,
        matrix=Matrix.Translation((0.38, 0, 0.28)) @ Euler((0, -0.42, 0), 'XYZ').to_matrix().to_4x4() @ Matrix.Diagonal((0.55, 0.98, 0.36, 1))
    )
    # Top ventilator dome & antenna mast
    bmesh.ops.create_cone(
        bm_turret, cap_ends=True, segments=16, radius1=0.20, radius2=0.18, depth=0.14,
        matrix=Matrix.Translation((-0.18, 0.30, 0.56))
    )
    bmesh.ops.create_cone(
        bm_turret, cap_ends=True, segments=8, radius1=0.02, radius2=0.01, depth=0.65,
        matrix=Matrix.Translation((-0.45, -0.42, 0.75))
    )
    # Ammo Bustle overhanging rear
    bmesh.ops.create_cube(
        bm_turret, size=1.0,
        matrix=Matrix.Translation((-0.68, 0, 0.24)) @ Matrix.Diagonal((0.38, 0.96, 0.38, 1))
    )

    bmesh.ops.recalc_face_normals(bm_turret, faces=bm_turret.faces)
    mesh_turret = bpy.data.meshes.new('Turret_Base_Mesh')
    bm_turret.to_mesh(mesh_turret)
    bm_turret.free()
    mesh_turret.materials.append(armor_mat)
    ob_turret = bpy.data.objects.new('Turret_Base', mesh_turret)
    ob_turret.location = (0, 0, 0.62)
    scene.collection.objects.link(ob_turret)
    ob_turret.parent = root

    # Heavy Mortar / Howitzer Gun Mesh (elevated 30° upwards)
    bm_gun = bmesh.new()
    ELEV = Euler((0, -math.radians(30), 0), 'XYZ').to_matrix().to_4x4()
    X_ROT = Euler((0, math.pi / 2.0, 0), 'XYZ').to_matrix().to_4x4()
    GUN_M = Matrix.Translation((0.52, 0, 0.28)) @ ELEV

    # Heavy Mantlet
    bmesh.ops.create_cube(
        bm_gun, size=1.0,
        matrix=GUN_M @ Matrix.Diagonal((0.30, 0.48, 0.34, 1))
    )
    # Large 152mm Howitzer Barrel (length 1.15m, radius 0.13)
    bmesh.ops.create_cone(
        bm_gun, cap_ends=True, segments=24, radius1=0.14, radius2=0.12, depth=1.15,
        matrix=GUN_M @ Matrix.Translation((0.68, 0, 0)) @ X_ROT
    )
    # Heavy Recuperator Housing
    bmesh.ops.create_cone(
        bm_gun, cap_ends=True, segments=16, radius1=0.08, radius2=0.08, depth=0.60,
        matrix=GUN_M @ Matrix.Translation((0.42, 0, 0.16)) @ X_ROT
    )
    # Perforated Muzzle Brake
    bmesh.ops.create_cone(
        bm_gun, cap_ends=True, segments=24, radius1=0.18, radius2=0.18, depth=0.28,
        matrix=GUN_M @ Matrix.Translation((1.32, 0, 0)) @ X_ROT
    )

    bmesh.ops.recalc_face_normals(bm_gun, faces=bm_gun.faces)
    mesh_gun = bpy.data.meshes.new('Gun_Base_Mesh')
    bm_gun.to_mesh(mesh_gun)
    bm_gun.free()
    mesh_gun.materials.append(steel_mat)
    ob_gun = bpy.data.objects.new('Gun_Base', mesh_gun)
    scene.collection.objects.link(ob_gun)
    ob_gun.parent = ob_turret

    # Export GLB
    glb_path = os.path.join(OUT_DIR, 'turret_howitzer.glb')
    bake_contact_ao(scene)
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format='GLB',
        use_selection=False,
        export_apply=False,
        export_yup=True,
        **GLTF_AO_EXPORT_OPTIONS
    )
    print('EXPORTED_HOWITZER', glb_path)

    # Render Preview Image
    setup_render_camera(scene, (3.2, -3.4, 2.8), (0, 0, 0.65))
    scene.render.filepath = os.path.join(OUT_DIR, 'render_howitzer.png')
    bpy.ops.render.render(write_still=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT_DIR, 'turret_howitzer.blend'))

# ---------------------------------------------------------------------------
# 3. HYDRA MLRS BATTERY BUILDER
# ---------------------------------------------------------------------------
def build_turret_mlrs():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene

    concrete_mat = make_pbr_mat('Concrete_Heavy', (0.10, 0.10, 0.108), roughness=0.95, metallic=0.02)
    armor_mat = make_pbr_mat('Armor_Plates', (0.082, 0.062, 0.058), roughness=0.78, metallic=0.30)
    steel_mat = make_pbr_mat('Steel_DarkGunmetal', (0.055, 0.06, 0.065), roughness=0.56, metallic=0.50)
    warhead_mat = make_pbr_mat('Warhead_RedTip', (0.62, 0.11, 0.09), roughness=0.55, metallic=0.15)

    root = bpy.data.objects.new('Turret_Root', None)
    scene.collection.objects.link(root)

    # Base Mesh
    bm_base = bmesh.new()
    build_concrete_barbette(bm_base)
    bmesh.ops.recalc_face_normals(bm_base, faces=bm_base.faces)
    mesh_base = bpy.data.meshes.new('Hull_Base_Mesh')
    bm_base.to_mesh(mesh_base)
    bm_base.free()
    mesh_base.materials.append(concrete_mat)
    ob_base = bpy.data.objects.new('Hull_Base', mesh_base)
    scene.collection.objects.link(ob_base)
    ob_base.parent = root

    # Pedestal Turret (rotates around Z at z=0.62)
    bm_turret = bmesh.new()
    # Rotating pedestal disc
    bmesh.ops.create_cone(
        bm_turret, cap_ends=True, segments=24, radius1=0.68, radius2=0.68, depth=0.12,
        matrix=Matrix.Translation((0, 0, 0.06))
    )
    # Heavy left and right trunnion elevation arms
    for s in (1, -1):
        bmesh.ops.create_cube(
            bm_turret, size=1.0,
            matrix=Matrix.Translation((-0.04, s * 0.44, 0.32)) @ Matrix.Diagonal((0.48, 0.16, 0.46, 1))
        )
    # Armored Sensor / Fire Control Radome on right arm
    bmesh.ops.create_cone(
        bm_turret, cap_ends=True, segments=16, radius1=0.18, radius2=0.14, depth=0.22,
        matrix=Matrix.Translation((0.14, -0.48, 0.42)) @ Euler((0, math.pi / 2.0, 0), 'XYZ').to_matrix().to_4x4()
    )

    bmesh.ops.recalc_face_normals(bm_turret, faces=bm_turret.faces)
    mesh_turret = bpy.data.meshes.new('Turret_Base_Mesh')
    bm_turret.to_mesh(mesh_turret)
    bm_turret.free()
    mesh_turret.materials.append(armor_mat)
    ob_turret = bpy.data.objects.new('Turret_Base', mesh_turret)
    ob_turret.location = (0, 0, 0.62)
    scene.collection.objects.link(ob_turret)
    ob_turret.parent = root

    # Rocket Pod Mesh (elevated 20° upwards)
    bm_gun = bmesh.new()
    ELEV = Euler((0, -math.radians(20), 0), 'XYZ').to_matrix().to_4x4()
    X_ROT = Euler((0, math.pi / 2.0, 0), 'XYZ').to_matrix().to_4x4()
    POD_M = Matrix.Translation((0.08, 0, 0.32)) @ ELEV

    # Armored Rocket Launcher Box (6 tubes: 2 rows of 3)
    bmesh.ops.create_cube(
        bm_gun, size=1.0,
        matrix=POD_M @ Matrix.Translation((0.28, 0, 0)) @ Matrix.Diagonal((1.15, 0.76, 0.52, 1))
    )
    # 6 Launch Tubes with Red Warhead Tips
    for row_idx in (0, 1):
        for col_idx in (-1, 0, 1):
            tz = (row_idx - 0.5) * 0.22
            ty = col_idx * 0.24
            # Cylindrical tube insert
            bmesh.ops.create_cone(
                bm_gun, cap_ends=True, segments=16, radius1=0.085, radius2=0.085, depth=1.18,
                matrix=POD_M @ Matrix.Translation((0.28, ty, tz)) @ X_ROT
            )
            # Warhead tip (conical)
            bmesh.ops.create_cone(
                bm_gun, cap_ends=True, segments=12, radius1=0.075, radius2=0.01, depth=0.18,
                matrix=POD_M @ Matrix.Translation((0.92, ty, tz)) @ X_ROT
            )

    # Rear blast deflector grill
    bmesh.ops.create_cube(
        bm_gun, size=1.0,
        matrix=POD_M @ Matrix.Translation((-0.34, 0, 0)) @ Matrix.Diagonal((0.08, 0.82, 0.58, 1))
    )

    bmesh.ops.recalc_face_normals(bm_gun, faces=bm_gun.faces)
    mesh_gun = bpy.data.meshes.new('Gun_Base_Mesh')
    bm_gun.to_mesh(mesh_gun)
    bm_gun.free()
    mesh_gun.materials.append(steel_mat)
    ob_gun = bpy.data.objects.new('Gun_Base', mesh_gun)
    scene.collection.objects.link(ob_gun)
    ob_gun.parent = ob_turret

    # Export GLB
    glb_path = os.path.join(OUT_DIR, 'turret_mlrs.glb')
    bake_contact_ao(scene)
    bpy.ops.export_scene.gltf(
        filepath=glb_path,
        export_format='GLB',
        use_selection=False,
        export_apply=False,
        export_yup=True,
        **GLTF_AO_EXPORT_OPTIONS
    )
    print('EXPORTED_MLRS', glb_path)

    # Render Preview Image
    setup_render_camera(scene, (3.2, -3.4, 2.8), (0, 0, 0.65))
    scene.render.filepath = os.path.join(OUT_DIR, 'render_mlrs.png')
    bpy.ops.render.render(write_still=True)
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT_DIR, 'turret_mlrs.blend'))

if __name__ == '__main__':
    print('BUILDING_DEFENSE_TURRETS...')
    build_turret_cannon()
    build_turret_howitzer()
    build_turret_mlrs()
    print('ALL_TURRETS_BUILT_SUCCESSFULLY!')
