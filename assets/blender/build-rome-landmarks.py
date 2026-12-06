"""Export the shared game geometry as a Blender-built Rome GLB and preview.

Usage: blender --background --factory-startup --python scripts/blender/build-rome-landmarks.py -- <absolute assets/blender/landmarks_rome>
Requires Node and the repository's installed dependencies. No downloads or external art.
"""
import json
from pathlib import Path
import subprocess
import sys

import bpy
from mathutils import Vector

ROOT = Path(__file__).resolve().parents[2]
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
if len(args) != 1 or not Path(args[0]).is_absolute():
    raise ValueError('Pass one absolute output directory inside assets/blender/.')
OUT = Path(args[0]).resolve()
if not OUT.is_relative_to(ROOT / 'assets' / 'blender'):
    raise ValueError('Output must stay inside assets/blender/.')
OUT.mkdir(parents=True, exist_ok=True)

source = """
import { createRomeLandmarkGeometry } from './assets/blender/rome-landmark-geometry.mjs';
const models = ['COLOSSEUM', 'ARCH_OF_CONSTANTINE', 'FORUM_COLUMNS'].map(name => {
  const geometry = createRomeLandmarkGeometry(name);
  return {name, position: Array.from(geometry.attributes.position.array), color: Array.from(geometry.attributes.color.array)};
});
console.log(JSON.stringify(models));
"""
data = json.loads(subprocess.check_output(['node', '--input-type=module', '-e', source], cwd=ROOT, text=True))
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
material = bpy.data.materials.new('Roman_Travertine')
material.use_nodes = True
nodes = material.node_tree.nodes
shader = nodes.get('Principled BSDF')
shader.inputs['Roughness'].default_value = 0.86
colors = nodes.new('ShaderNodeVertexColor')
colors.layer_name = 'Color'
material.node_tree.links.new(colors.outputs['Color'], shader.inputs['Base Color'])

built = []
manifest = {'landmarks': []}
for item in data:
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
    mesh.materials.append(material)
    obj = bpy.data.objects.new(item['name'], mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.select_set(True)
    built.append(obj)
    manifest['landmarks'].append({'name': item['name'], 'triangles': len(faces)})

bpy.context.view_layer.objects.active = built[0]
target = ROOT / 'public' / 'models' / 'landmarks' / 'rome_landmarks.glb'
bpy.ops.export_scene.gltf(filepath=str(target), export_format='GLB', use_selection=True, export_apply=True)

# Preview only: exported roots above all remain at the origin.
built[1].location = (0, -13, 0)
built[2].location = (-13, -3, 0)
bpy.ops.mesh.primitive_plane_add(size=100, location=(0, 0, -0.03))
ground = bpy.context.object
floor = bpy.data.materials.new('Preview_Ground')
floor.diffuse_color = (0.10, 0.13, 0.09, 1)
ground.data.materials.append(floor)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 24
scene.cycles.use_denoising = True
scene.render.resolution_x = 1500
scene.render.resolution_y = 1100
scene.render.resolution_percentage = 100
scene.world.color = (0.22, 0.25, 0.32)
for pos, power, size in [((-12, -16, 26), 6200, 12), ((16, -4, 18), 3200, 10), ((0, 18, 20), 4200, 12)]:
    bpy.ops.object.light_add(type='AREA', location=pos)
    lamp = bpy.context.object
    lamp.data.energy = power
    lamp.data.shape = 'DISK'
    lamp.data.size = size
    lamp.rotation_euler = (Vector((0, -3, 2)) - lamp.location).to_track_quat('-Z', 'Y').to_euler()
bpy.ops.object.camera_add(location=(24, -39, 31))
camera = bpy.context.object
camera.rotation_euler = (Vector((-2, -3, 2)) - camera.location).to_track_quat('-Z', 'Y').to_euler()
camera.data.type = 'ORTHO'
camera.data.ortho_scale = 39
scene.camera = camera
scene.view_settings.view_transform = 'AgX'
scene.render.filepath = str(OUT / 'rome_landmarks_preview.png')
bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'rome_landmarks.blend'))
bpy.ops.render.render(write_still=True)
(OUT / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
print('ROME_LANDMARKS_COMPLETE', json.dumps(manifest))
