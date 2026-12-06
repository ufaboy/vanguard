"""Bake the procedural STANDARD tank materials to PBR textures and export a GLB.

Run after build_standard.py:
  blender --background tank_standard.blend --python bake_export_standard.py -- <out_dir>

Produces <out_dir>/tank_standard.glb and <out_dir>/textures/*.png.
The source .blend is not overwritten.
"""
import bpy, math, os, sys
import numpy as np

# Absolute: on Windows Blender resolves a relative image/render path against the drive
# root (C:\), not the shell cwd, so a relative <out_dir> would scatter textures across C:\.
OUT_DIR = os.path.abspath(sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else os.path.dirname(bpy.data.filepath))
ASSETS_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if os.path.commonpath([OUT_DIR, ASSETS_ROOT]) != ASSETS_ROOT:
    sys.exit(f'bake_export: refusing to write outside {ASSETS_ROOT}: {OUT_DIR}')
TEX_DIR = os.path.join(OUT_DIR, 'textures')
os.makedirs(TEX_DIR, exist_ok=True)
RES = {'Hull': 1024, 'Turret': 1024, 'Gun_C2': 512}
DEFAULT_RES = 512
# Game LOD: hundreds of small track/wheel parts dominate the vertex count when bevelled,
# so running gear ships unbevelled and armour keeps a single-segment chamfer.
NO_BEVEL = ('Track_', 'RunningGear_')

scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = int(os.environ.get('STD_BAKE_SAMPLES', '16'))
scene.render.bake.margin = 6

tank = bpy.data.collections['Tank_Standard']
meshes = [o for o in tank.objects if o.type == 'MESH']
vl = bpy.context.view_layer


def select_only(ob):
    for o in vl.objects:
        o.select_set(False)
    ob.select_set(True)
    vl.objects.active = ob


def new_image(name, res, data):
    img = bpy.data.images.new(name, res, res, alpha=False, float_buffer=False)
    img.colorspace_settings.name = 'Non-Color' if data else 'sRGB'
    return img


def set_target(ob, img):
    for slot in ob.material_slots:
        nt = slot.material.node_tree
        node = nt.nodes.get('BakeTarget') or nt.nodes.new('ShaderNodeTexImage')
        node.name = 'BakeTarget'
        node.image = img
        nt.nodes.active = node


def bake(ob, kind, img, **kw):
    set_target(ob, img)
    bpy.ops.object.bake(type=kind, use_clear=True, **kw)


def emit_metallic(ob, on):
    """Route the Metallic input into an Emission shader so it can be baked."""
    for slot in ob.material_slots:
        nt = slot.material.node_tree
        out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
        bsdf = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED')
        if on:
            em = nt.nodes.new('ShaderNodeEmission')
            em.name = 'MetalEmit'
            met = bsdf.inputs['Metallic']
            if met.is_linked:
                nt.links.new(met.links[0].from_socket, em.inputs['Color'])
            else:
                v = met.default_value
                em.inputs['Color'].default_value = (v, v, v, 1)
            nt.links.new(em.outputs[0], out.inputs['Surface'])
        else:
            em = nt.nodes.get('MetalEmit')
            if em:
                nt.nodes.remove(em)
            nt.links.new(bsdf.outputs[0], out.inputs['Surface'])


def pixels(img):
    a = np.empty(len(img.pixels), dtype=np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(-1, 4)


def save(img, name):
    img.filepath_raw = os.path.join(TEX_DIR, name)
    img.file_format = 'PNG'
    img.save()


for ob in meshes:
    select_only(ob)
    for m in list(ob.modifiers):
        if m.type == 'BEVEL' and ob.name.startswith(NO_BEVEL):
            ob.modifiers.remove(m)
            continue
        if m.type == 'BEVEL':
            m.segments = 1
        bpy.ops.object.modifier_apply(modifier=m.name)
    # Merge coincident verts left by stacked primitives so smooth surfaces share vertices
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.remove_doubles(threshold=0.0005)
    bpy.ops.object.mode_set(mode='OBJECT')
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.004)
    bpy.ops.object.mode_set(mode='OBJECT')

    res = RES.get(ob.name, DEFAULT_RES)
    base = ob.name.lower()
    col = new_image(f'{base}_basecolor', res, False)
    rgh = new_image(f'{base}_rough_tmp', res, True)
    met = new_image(f'{base}_metal_tmp', res, True)
    nrm = new_image(f'{base}_normal', res, True)

    bake(ob, 'DIFFUSE', col, pass_filter={'COLOR'})
    bake(ob, 'ROUGHNESS', rgh)
    bake(ob, 'NORMAL', nrm, normal_space='TANGENT')
    emit_metallic(ob, True)
    bake(ob, 'EMIT', met)
    emit_metallic(ob, False)

    # glTF ORM packing: R = occlusion (1, AO is already in base colour), G = roughness, B = metallic
    orm = new_image(f'{base}_orm', res, True)
    px = np.ones((res * res, 4), dtype=np.float32)
    px[:, 1] = pixels(rgh)[:, 0]
    px[:, 2] = pixels(met)[:, 0]
    orm.pixels.foreach_set(px.ravel())
    for img, name in ((col, f'{base}_basecolor.png'), (orm, f'{base}_orm.png'), (nrm, f'{base}_normal.png')):
        save(img, name)

    # Replace the procedural slots with one baked PBR material
    mat = bpy.data.materials.new(f'STD_{ob.name}_Baked')
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    t_col = nt.nodes.new('ShaderNodeTexImage'); t_col.image = col
    t_orm = nt.nodes.new('ShaderNodeTexImage'); t_orm.image = orm
    t_nrm = nt.nodes.new('ShaderNodeTexImage'); t_nrm.image = nrm
    sep = nt.nodes.new('ShaderNodeSeparateColor')
    nmap = nt.nodes.new('ShaderNodeNormalMap')
    nt.links.new(t_col.outputs['Color'], bsdf.inputs['Base Color'])
    nt.links.new(t_orm.outputs['Color'], sep.inputs['Color'])
    nt.links.new(sep.outputs['Green'], bsdf.inputs['Roughness'])
    nt.links.new(sep.outputs['Blue'], bsdf.inputs['Metallic'])
    nt.links.new(t_nrm.outputs['Color'], nmap.inputs['Color'])
    nt.links.new(nmap.outputs['Normal'], bsdf.inputs['Normal'])
    ob.data.materials.clear()
    ob.data.materials.append(mat)
    for p in ob.data.polygons:
        p.material_index = 0
    print('BAKED', ob.name, res)

for o in vl.objects:
    o.select_set(o.name in tank.objects)
bpy.ops.export_scene.gltf(
    filepath=os.path.join(OUT_DIR, 'tank_standard.glb'),
    export_format='GLB',
    use_selection=True,
    export_apply=True,
    export_yup=True,
    export_image_format='JPEG',
    export_jpeg_quality=88,
)
print('EXPORTED')
