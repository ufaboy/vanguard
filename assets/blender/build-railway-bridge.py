"""Build the single-tile riveted railway through-truss bridge segment.

Usage:
  blender --background --factory-startup --python assets/blender/build-railway-bridge.py
"""
import math
import sys
from pathlib import Path
import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent / "common"))
from vertex_ao import GLTF_AO_EXPORT_OPTIONS, bake_vertex_ao  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / 'assets' / 'blender' / 'railway_bridge'
GLB_OUT = ROOT / 'public' / 'models' / 'terrain' / 'railway_bridge.glb'
OUT.mkdir(parents=True, exist_ok=True)
GLB_OUT.parent.mkdir(parents=True, exist_ok=True)

bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)

def material(name, color, metallic, roughness):
    mat = bpy.data.materials.new(name)
    mat.diffuse_color = (*color, 1.0)
    mat.use_nodes = True
    shader = mat.node_tree.nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = (*color, 1.0)
    shader.inputs['Metallic'].default_value = metallic
    shader.inputs['Roughness'].default_value = roughness
    return mat

# Service-worn finish: low metallic so painted steel does not mirror the bright sky.
steel = material('Bridge Weathered Structural Steel', (0.08, 0.088, 0.095), 0.32, 0.82)
deck_mat = material('Bridge Creosote Deck Plating', (0.085, 0.095, 0.10), 0.12, 0.92)
ballast_mat = material('Bridge Grey Crushed Ballast', (0.17, 0.165, 0.155), 0.02, 0.98)
rail_mat = material('Bridge Polished Rail Steel', (0.20, 0.205, 0.21), 0.60, 0.48)
timber_mat = material('Bridge Dark Oak Sleepers', (0.18, 0.12, 0.08), 0.03, 0.92)

parts = []
def cube(name, dims, loc, mat, bevel=0.0):
    bpy.ops.mesh.primitive_cube_add(size=1, location=loc)
    obj = bpy.context.object
    obj.name = name
    obj.dimensions = dims
    bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
    obj.data.materials.append(mat)
    if bevel:
        mod = obj.modifiers.new('Worn Plate Edges', 'BEVEL')
        mod.width = bevel
        mod.segments = 2
        obj.modifiers.new('Weighted Corner Normals', 'WEIGHTED_NORMAL')
    parts.append(obj)
    return obj

def beam(name, start, end, width, mat):
    a, b = Vector(start), Vector(end)
    delta = b - a
    obj = cube(name, (width, width, delta.length), (a + b) * 0.5, mat, width * 0.08)
    obj.rotation_mode = 'QUATERNION'
    obj.rotation_quaternion = delta.to_track_quat('Z', 'Y')
    return obj

# Boxed steel deck and gravel bed; local Y follows the track direction.
cube('Riveted Deck Plate', (1.92, 2.0, 0.22), (0, 0, -0.02), deck_mat, 0.025)
cube('Ballast Bed', (1.78, 1.94, 0.12), (0, 0, 0.14), ballast_mat, 0.02)
for x in (-0.46, 0.46):
    cube('Continuous Rail', (0.085, 2.05, 0.065), (x, 0, 0.235), rail_mat, 0.012)
for i in range(-3, 4):
    cube('Oak Sleeper', (1.46, 0.12, 0.075), (0, i * 0.30, 0.215), timber_mat, 0.012)

# Riveted parallel Pratt through-trusses, with gusset plates and lower cross-girders.
for side in (-1, 1):
    x = side * 0.88
    cube('Lower Chord', (0.12, 2.02, 0.15), (x, 0, -0.19), steel, 0.018)
    cube('Upper Chord', (0.12, 2.02, 0.15), (x, 0, 1.25), steel, 0.018)
    for i in range(-2, 3):
        y = i * 0.48
        beam('Laced Upright', (x, y, -0.12), (x, y, 1.18), 0.085, steel)
        # Plate gussets and visible rivet heads on the outer face.
        cube('Gusset Plate', (0.035, 0.25, 0.25), (x + side * 0.072, y, 0.92), steel, 0.015)
        for ry in (-0.065, 0.065):
            bpy.ops.mesh.primitive_uv_sphere_add(segments=8, ring_count=6, radius=0.026,
                                                  location=(x + side * 0.097, y + ry, 0.94))
            rivet = bpy.context.object
            rivet.name = 'Hot Rivet'
            rivet.scale = (0.45, 1.0, 1.0)
            rivet.data.materials.append(rail_mat)
            parts.append(rivet)
    for i in range(-2, 2):
        y0, y1 = i * 0.48, (i + 1) * 0.48
        if i % 2 == 0:
            beam('Pratt Diagonal Brace', (x, y0, -0.10), (x, y1, 1.18), 0.075, steel)
        else:
            beam('Pratt Diagonal Brace', (x, y0, 1.18), (x, y1, -0.10), 0.075, steel)
    for y in (-0.96, -0.48, 0, 0.48, 0.96):
        cube('Transverse Floor Beam', (1.82, 0.11, 0.12), (0, y, -0.18), steel, 0.012)
        for side2 in (-1, 1):
            cube('Deck Edge Girder', (0.14, 0.11, 0.24), (side2 * 0.82, y, -0.02), steel, 0.01)

# Join by material so the in-game asset stays a compact set of authored meshes.
for mat in (steel, deck_mat, ballast_mat, rail_mat, timber_mat):
    group = [obj for obj in bpy.context.scene.objects if obj.type == 'MESH' and mat in obj.data.materials[:]]
    bpy.ops.object.select_all(action='DESELECT')
    for obj in group:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = group[0]
    bpy.ops.object.join()
    group[0].name = f'Bridge_{mat.name.split()[0]}'
    parts = [obj for obj in bpy.context.scene.objects if obj.type == 'MESH']

joined = [obj for obj in bpy.context.scene.objects if obj.type == 'MESH']
root = bpy.data.objects.new('RAIL_BRIDGE_SEGMENT', None)
bpy.context.collection.objects.link(root)
for obj in joined:
    # Keep the bridge as one lightweight mesh with its authored material slots.
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.modifier_apply(modifier='Worn Plate Edges') if obj.modifiers.get('Worn Plate Edges') else None
    bpy.ops.object.modifier_apply(modifier='Weighted Corner Normals') if obj.modifiers.get('Weighted Corner Normals') else None
    # Contact shading inside the truss; the span sits over water, so no ground term.
    bake_vertex_ao(obj.data, distance=0.8, ground=False)
    obj.parent = root
    obj.matrix_parent_inverse = root.matrix_world.inverted()
    obj.select_set(True)
root.select_set(True)
bpy.context.view_layer.objects.active = root
bpy.ops.export_scene.gltf(filepath=str(GLB_OUT), export_format='GLB', use_selection=True, export_apply=True,
                          **GLTF_AO_EXPORT_OPTIONS)

# Add a simple riverbed and studio render only to the editable .blend showcase.
ground_mat = material('Preview Deep River', (0.025, 0.12, 0.17), 0.28, 0.28)
bpy.ops.mesh.primitive_cube_add(size=1, location=(0, 0, -1.65))
water = bpy.context.object
water.name = 'Preview River Surface'
water.dimensions = (5.0, 5.0, 0.10)
bpy.ops.object.transform_apply(location=False, rotation=False, scale=True)
water.data.materials.append(ground_mat)
bpy.ops.object.select_all(action='DESELECT')
water.select_set(False)
root.select_set(True)
bpy.context.view_layer.objects.active = root

scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 24
scene.cycles.use_denoising = True
scene.render.resolution_x = 1200
scene.render.resolution_y = 900
scene.render.resolution_percentage = 100
scene.world.color = (0.18, 0.22, 0.28)
for pos, power, size in [((-5, -7, 9), 1700, 6), ((6, -2, 7), 1100, 5), ((0, 7, 8), 1400, 5)]:
    bpy.ops.object.light_add(type='AREA', location=pos)
    lamp = bpy.context.object
    lamp.data.energy = power
    lamp.data.shape = 'DISK'
    lamp.data.size = size
    lamp.rotation_euler = (Vector((0, 0, 0.2)) - lamp.location).to_track_quat('-Z', 'Y').to_euler()
bpy.ops.object.camera_add(location=(6.7, -8.0, 5.8))
camera = bpy.context.object
camera.rotation_euler = (Vector((0, 0, 0.1)) - camera.location).to_track_quat('-Z', 'Y').to_euler()
camera.data.type = 'ORTHO'
camera.data.ortho_scale = 7.2
scene.camera = camera
scene.view_settings.view_transform = 'AgX'
scene.render.filepath = str(OUT / 'railway_bridge_preview.png')
bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'railway_bridge.blend'))
bpy.ops.render.render(write_still=True)
print('RAILWAY_BRIDGE_COMPLETE', GLB_OUT)
