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
material.use_backface_culling = True  # closed solids: single-sided in glTF
nodes = material.node_tree.nodes
shader = nodes.get('Principled BSDF')
shader.inputs['Roughness'].default_value = 0.86
colors = nodes.new('ShaderNodeVertexColor')
colors.layer_name = 'Color'
material.node_tree.links.new(colors.outputs['Color'], shader.inputs['Base Color'])

# Colour grade of the v4.3.0 monument overhaul, first applied to the exported GLB: script colour
# (glTF linear RGB) -> committed colour. Regenerate it when the palette changes.
COLOR_GRADE = {
    'ARCH_OF_CONSTANTINE': {
        (0.3059, 0.2229, 0.138): (0.177, 0.127, 0.076),
        (0.5365, 0.4282, 0.2897): (0.311, 0.244, 0.159),
        (0.3258, 0.2374, 0.147): (0.189, 0.135, 0.081),
        (0.7081, 0.6166, 0.4497): (0.41, 0.352, 0.247),
        (0.7291, 0.6349, 0.463): (0.423, 0.362, 0.255),
        (0.7502, 0.6532, 0.4764): (0.435, 0.372, 0.262),
        (0.652, 0.5678, 0.414): (0.379, 0.323, 0.228),
        (0.6731, 0.5861, 0.4274): (0.39, 0.334, 0.235),
        (0.6941, 0.6044, 0.4407): (0.402, 0.345, 0.242),
        (0.7151, 0.6227, 0.4541): (0.415, 0.355, 0.249),
        (0.7362, 0.641, 0.4675): (0.427, 0.365, 0.258),
        (0.7572, 0.6593, 0.4808): (0.439, 0.375, 0.265),
        (0.659, 0.5739, 0.4185): (0.383, 0.327, 0.23),
        (0.3225, 0.235, 0.1455): (0.187, 0.134, 0.08),
        (0.7011, 0.6105, 0.4452): (0.406, 0.348, 0.245),
        (0.3424, 0.2495, 0.1545): (0.199, 0.142, 0.085),
        (0.7432, 0.6471, 0.4719): (0.431, 0.369, 0.26),
        (0.645, 0.5617, 0.4096): (0.374, 0.32, 0.226),
        (0.666, 0.58, 0.4229): (0.387, 0.33, 0.233),
        (0.6871, 0.5983, 0.4363): (0.398, 0.341, 0.24),
        (0.3391, 0.2471, 0.153): (0.197, 0.14, 0.084),
        (0.359, 0.2617, 0.162): (0.208, 0.15, 0.089),
        (0.5308, 0.4237, 0.2867): (0.308, 0.242, 0.158),
        (0.7221, 0.6288, 0.4586): (0.419, 0.358, 0.252),
        (0.3192, 0.2326, 0.144): (0.186, 0.132, 0.079),
        (0.6801, 0.5922, 0.4318): (0.394, 0.337, 0.237),
        (0.3358, 0.2447, 0.1515): (0.195, 0.139, 0.083),
        (0.3557, 0.2592, 0.1605): (0.206, 0.148, 0.088),
        (0.5252, 0.4192, 0.2836): (0.305, 0.239, 0.156),
        (0.3158, 0.2302, 0.1425): (0.184, 0.131, 0.078),
        (0.3325, 0.2423, 0.15): (0.193, 0.138, 0.082),
        (0.3524, 0.2568, 0.159): (0.204, 0.147, 0.087),
        (0.5195, 0.4147, 0.2806): (0.302, 0.237, 0.154),
        (0.3125, 0.2277, 0.141): (0.182, 0.13, 0.078),
        (0.3291, 0.2399, 0.1485): (0.191, 0.136, 0.082),
        (0.5704, 0.4553, 0.308): (0.33, 0.259, 0.169),
        (0.6099, 0.4868, 0.3294): (0.354, 0.278, 0.182),
    },
    'COLOSSEUM': {
        (0.5195, 0.4147, 0.2806): (0.31, 0.247, 0.167),
        (0.666, 0.58, 0.4229): (0.329, 0.286, 0.209),
        (0.6871, 0.5983, 0.4363): (0.334, 0.291, 0.212),
        (0.7081, 0.6166, 0.4497): (0.342, 0.298, 0.217),
        (0.7291, 0.6349, 0.463): (0.35, 0.305, 0.222),
        (0.7502, 0.6532, 0.4764): (0.36, 0.313, 0.229),
        (0.652, 0.5678, 0.414): (0.325, 0.282, 0.206),
        (0.6731, 0.5861, 0.4274): (0.33, 0.288, 0.21),
        (0.6941, 0.6044, 0.4407): (0.337, 0.293, 0.214),
        (0.7151, 0.6227, 0.4541): (0.344, 0.299, 0.219),
        (0.7362, 0.641, 0.4675): (0.353, 0.308, 0.224),
        (0.7572, 0.6593, 0.4808): (0.363, 0.316, 0.231),
        (0.659, 0.5739, 0.4185): (0.327, 0.284, 0.207),
        (0.5478, 0.4373, 0.2958): (0.317, 0.253, 0.171),
        (0.7011, 0.6105, 0.4452): (0.339, 0.295, 0.216),
        (0.7221, 0.6288, 0.4586): (0.347, 0.302, 0.221),
        (0.7432, 0.6471, 0.4719): (0.357, 0.311, 0.226),
        (0.645, 0.5617, 0.4096): (0.323, 0.281, 0.205),
        (0.576, 0.4598, 0.3111): (0.323, 0.258, 0.175),
        (0.6801, 0.5922, 0.4318): (0.332, 0.289, 0.211),
        (0.6042, 0.4823, 0.3263): (0.329, 0.262, 0.178),
        (0.3192, 0.2326, 0.144): (0.223, 0.162, 0.1),
        (0.3291, 0.2399, 0.1485): (0.229, 0.167, 0.103),
        (0.3491, 0.2544, 0.1575): (0.242, 0.176, 0.109),
        (0.6099, 0.4868, 0.3294): (0.33, 0.263, 0.178),
        (0.5308, 0.4237, 0.2867): (0.313, 0.25, 0.169),
        (0.3125, 0.2277, 0.141): (0.218, 0.159, 0.098),
        (0.3391, 0.2471, 0.153): (0.235, 0.172, 0.107),
        (0.5929, 0.4733, 0.3202): (0.327, 0.26, 0.176),
        (0.359, 0.2617, 0.162): (0.248, 0.18, 0.112),
        (0.3225, 0.235, 0.1455): (0.225, 0.164, 0.102),
        (0.5647, 0.4508, 0.305): (0.32, 0.256, 0.173),
        (0.3325, 0.2423, 0.15): (0.232, 0.168, 0.105),
        (0.5817, 0.4643, 0.3141): (0.324, 0.259, 0.175),
        (0.3424, 0.2495, 0.1545): (0.238, 0.173, 0.107),
        (0.5986, 0.4778, 0.3233): (0.327, 0.262, 0.177),
        (0.3524, 0.2568, 0.159): (0.243, 0.178, 0.11),
        (0.3059, 0.2229, 0.138): (0.214, 0.156, 0.096),
        (0.5365, 0.4282, 0.2897): (0.314, 0.25, 0.17),
        (0.3158, 0.2302, 0.1425): (0.221, 0.161, 0.1),
        (0.5534, 0.4418, 0.2989): (0.318, 0.254, 0.171),
        (0.5421, 0.4328, 0.2928): (0.315, 0.252, 0.17),
        (0.5252, 0.4192, 0.2836): (0.311, 0.248, 0.168),
        (0.3457, 0.252, 0.156): (0.24, 0.175, 0.108),
        (0.3557, 0.2592, 0.1605): (0.246, 0.179, 0.111),
        (0.5591, 0.4463, 0.3019): (0.319, 0.255, 0.173),
        (0.3258, 0.2374, 0.147): (0.227, 0.165, 0.102),
        (0.5704, 0.4553, 0.308): (0.322, 0.257, 0.174),
        (0.5873, 0.4688, 0.3172): (0.325, 0.26, 0.176),
        (0.3092, 0.2253, 0.1395): (0.216, 0.158, 0.098),
        (0.3358, 0.2447, 0.1515): (0.233, 0.17, 0.105),
    },
    'FORUM_COLUMNS': {
        (0.3059, 0.2229, 0.138): (0.159, 0.116, 0.072),
        (0.5365, 0.4282, 0.2897): (0.279, 0.223, 0.151),
        (0.3258, 0.2374, 0.147): (0.169, 0.123, 0.076),
        (0.7081, 0.6166, 0.4497): (0.368, 0.32, 0.234),
        (0.7291, 0.6349, 0.463): (0.379, 0.33, 0.241),
        (0.7502, 0.6532, 0.4764): (0.39, 0.34, 0.248),
        (0.652, 0.5678, 0.414): (0.339, 0.295, 0.215),
        (0.6731, 0.5861, 0.4274): (0.35, 0.305, 0.223),
        (0.6941, 0.6044, 0.4407): (0.361, 0.315, 0.229),
        (0.7151, 0.6227, 0.4541): (0.372, 0.324, 0.236),
        (0.7362, 0.641, 0.4675): (0.383, 0.333, 0.243),
        (0.7572, 0.6593, 0.4808): (0.394, 0.343, 0.25),
        (0.659, 0.5739, 0.4185): (0.343, 0.298, 0.217),
        (0.6801, 0.5922, 0.4318): (0.353, 0.308, 0.225),
        (0.7011, 0.6105, 0.4452): (0.364, 0.317, 0.232),
        (0.7221, 0.6288, 0.4586): (0.375, 0.327, 0.238),
        (0.7432, 0.6471, 0.4719): (0.386, 0.337, 0.246),
        (0.645, 0.5617, 0.4096): (0.336, 0.292, 0.213),
        (0.666, 0.58, 0.4229): (0.347, 0.302, 0.22),
        (0.5534, 0.4418, 0.2989): (0.288, 0.23, 0.155),
        (0.3457, 0.252, 0.156): (0.18, 0.131, 0.081),
        (0.3557, 0.2592, 0.1605): (0.185, 0.135, 0.084),
        (0.3092, 0.2253, 0.1395): (0.161, 0.117, 0.073),
        (0.3192, 0.2326, 0.144): (0.166, 0.121, 0.075),
        (0.3291, 0.2399, 0.1485): (0.171, 0.125, 0.077),
        (0.3391, 0.2471, 0.153): (0.177, 0.129, 0.079),
        (0.3491, 0.2544, 0.1575): (0.181, 0.132, 0.082),
        (0.359, 0.2617, 0.162): (0.187, 0.136, 0.085),
        (0.3125, 0.2277, 0.141): (0.163, 0.119, 0.074),
        (0.3225, 0.235, 0.1455): (0.167, 0.122, 0.075),
        (0.3325, 0.2423, 0.15): (0.173, 0.126, 0.078),
        (0.3424, 0.2495, 0.1545): (0.178, 0.13, 0.08),
        (0.3524, 0.2568, 0.159): (0.183, 0.133, 0.083),
        (0.3158, 0.2302, 0.1425): (0.165, 0.12, 0.075),
        (0.3358, 0.2447, 0.1515): (0.175, 0.127, 0.079),
    },
}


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

for obj in built:
    remap_corner_colors(obj, COLOR_GRADE.get(obj.name))
    separate_coplanar_faces(obj)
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
