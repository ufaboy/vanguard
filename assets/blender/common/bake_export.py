"""Bake a procedural tank build's materials to PBR textures and export a game GLB.

Run after a build script (e.g. scout/build_scout.py):
  blender --background <tank>.blend --python common/bake_export.py -- <out_dir>

Bakes every mesh in the blend's `Tank_*` collection and writes <out_dir>/<tank>.glb
plus <out_dir>/textures/*.png. The source .blend is not overwritten.
"""
import bpy, bmesh, math, os, re, sys
import numpy as np

# Absolute: on Windows Blender resolves a relative image/render path against the drive
# root (C:\), not the shell cwd, so a relative <out_dir> would scatter textures across C:\.
OUT_DIR = os.path.abspath(sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else os.path.dirname(bpy.data.filepath))
ASSETS_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if os.path.commonpath([OUT_DIR, ASSETS_ROOT]) != ASSETS_ROOT:
    sys.exit(f'bake_export: refusing to write outside {ASSETS_ROOT}: {OUT_DIR}')
TEX_DIR = os.path.join(OUT_DIR, 'textures')
os.makedirs(TEX_DIR, exist_ok=True)
RES = {'Hull': 1024, 'Turret': 1024, 'Turret_Front': 1024, 'Turret_Rear': 1024}
DEFAULT_RES = 512
# Game LOD: hundreds of small track/wheel parts dominate the vertex count when bevelled,
# so running gear ships unbevelled and armour keeps a single-segment chamfer.
NO_BEVEL = ('Track_', 'RunningGear_', 'CH')


def texture_res(ob):
    """Explicit RES entry, else 1024 for *_Base parts, else by size (small parts get small maps)."""
    if ob.name in RES:
        return RES[ob.name]
    if ob.name.endswith('_Base'):
        return 1024
    return DEFAULT_RES if max(ob.dimensions) > 2.5 else 256

scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = int(os.environ.get('TANK_BAKE_SAMPLES', '16'))
scene.render.bake.margin = 6

tank = next(c for c in bpy.data.collections if c.name.startswith('Tank_'))
GLB_NAME = os.path.splitext(os.path.basename(bpy.data.filepath))[0] + '.glb'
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


# ---------------------------------------------------------------------------
# Running-gear animation data (see common/tankkit.py: _trk / _trkstep / _whl)
# ---------------------------------------------------------------------------
GEAR_PARTS = re.compile(r'^(RunningGear_|CH\d)')


def merge_doubles(ob):
    """Merge coincident verts left by stacked primitives, except track links: neighbouring links
    must stay separate pieces so each can slide to the next link's place."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    stp = bm.verts.layers.float.get('_trkstep')
    verts = [v for v in bm.verts if stp is None or v[stp] == 0]
    bmesh.ops.remove_doubles(bm, verts=verts, dist=0.0005)
    bm.to_mesh(ob.data)
    bm.free()


def loose_parts(bm, skip):
    for v in bm.verts:
        v.tag = False
    parts = []
    for v in bm.verts:
        if v.tag or skip(v):
            continue
        v.tag = True
        part, stack = [], [v]
        while stack:
            a = stack.pop()
            part.append(a)
            for e in a.link_edges:
                b = e.other_vert(a)
                if not b.tag:
                    b.tag = True
                    stack.append(b)
        parts.append(part)
    return parts


def bounds(part):
    xs = [v.co.x for v in part]; ys = [v.co.y for v in part]; zs = [v.co.z for v in part]
    return (min(xs), max(xs)), (min(ys), max(ys)), (min(zs), max(zs))


def mark_wheels(ob):
    """Finds the wheels in a running-gear mesh and stores, per vertex, the wheel centre (glTF x, y)
    and radius in `_whl` so the game can spin them. A wheel is a cluster of loose parts that are
    round in the side view (X/Z) and thin across (Y); hubs, bolts and teeth inside a wheel's
    radius join it."""
    bm = bmesh.new()
    bm.from_mesh(ob.data)
    stp = bm.verts.layers.float.get('_trkstep')
    whl = bm.verts.layers.float_vector.get('_whl') or bm.verts.layers.float_vector.new('_whl')
    is_link = (lambda v: v[stp] != 0) if stp else (lambda v: False)
    parts = loose_parts(bm, is_link)
    wheels, rest = [], []
    for part in parts:
        (x0, x1), (y0, y1), (z0, z1) = bounds(part)
        dx, dy, dz = x1 - x0, y1 - y0, z1 - z0
        size = max(dx, dz)
        cx, cz = (x0 + x1) / 2, (z0 + z1) / 2
        if len(part) >= 12 and dx >= 0.12 and abs(dx - dz) <= 0.06 * size and dy <= 0.8 * size:
            for w in wheels:
                # Same axis and overlapping / adjacent across (twin road wheels, hub caps, bolts)
                if math.hypot(cx - w['cx'], cz - w['cz']) < 0.03 and y0 < w['y1'] + 0.3 and y1 > w['y0'] - 0.3:
                    w['r'] = max(w['r'], size / 2)
                    w['y0'], w['y1'] = min(w['y0'], y0), max(w['y1'], y1)
                    w['parts'].append(part)
                    break
            else:
                wheels.append({'cx': cx, 'cz': cz, 'r': size / 2, 'y0': y0, 'y1': y1,
                               'parts': [part]})
        else:
            rest.append(part)
    for part in rest:
        (_, _), (y0, y1), (_, _) = bounds(part)
        for w in wheels:
            if y0 < w['y0'] - 0.06 or y1 > w['y1'] + 0.06:
                continue
            if all(math.hypot(v.co.x - w['cx'], v.co.z - w['cz']) <= w['r'] * 1.2 for v in part):
                w['parts'].append(part)
                break
    for w in wheels:
        for part in w['parts']:
            for v in part:
                v[whl] = (w['cx'], w['cz'], w['r'])  # Blender (x, z) is the glTF (x, y) plane
    bm.to_mesh(ob.data)
    bm.free()
    return len(wheels)


def orient_track_steps(ob):
    """Forward drive must move the bottom run backwards: links whose stored offset points forward
    get a negative step, which the shader reads as reverse."""
    me = ob.data
    if '_trkstep' not in me.attributes:
        return None
    stp = me.attributes['_trkstep'].data
    trk = me.attributes['_trk'].data
    link = [i for i, d in enumerate(stp) if d.value != 0]
    if not link:
        return None
    zmin = min(me.vertices[i].co.z for i in link)
    bottom = [i for i in link if me.vertices[i].co.z < zmin + 0.12]
    fwd = sum(trk[i].vector.x for i in bottom) / max(1, len(bottom))
    if fwd > 0:
        for i in link:
            stp[i].value = -abs(stp[i].value)
    return 'reversed' if fwd > 0 else 'ok'


def pixels(img):
    a = np.empty(len(img.pixels), dtype=np.float32)
    img.pixels.foreach_get(a)
    return a.reshape(-1, 4)


def save(img, name):
    img.filepath_raw = os.path.join(TEX_DIR, name)
    img.file_format = 'PNG'
    img.save()


# Modular builds (tiers overlapping in one place) bake each part with only itself + *_Base parts
# visible, so other tiers do not leak into its baked ambient occlusion.
ISOLATE = os.environ.get('TANK_BAKE_ISOLATE') == '1'

for ob in meshes:
    if ISOLATE:
        for o in meshes:
            o.hide_render = not (o is ob or o.name.endswith('_Base'))
    select_only(ob)
    for m in list(ob.modifiers):
        if m.type == 'BEVEL' and ob.name.startswith(NO_BEVEL):
            ob.modifiers.remove(m)
            continue
        if m.type == 'BEVEL':
            m.segments = 1
        bpy.ops.object.modifier_apply(modifier=m.name)
    # Merge coincident verts left by stacked primitives so smooth surfaces share vertices
    merge_doubles(ob)
    if GEAR_PARTS.match(ob.name):
        print('WHEELS', ob.name, mark_wheels(ob))
    steps = orient_track_steps(ob)
    if steps:
        print('TRACK', ob.name, steps)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.004)
    bpy.ops.object.mode_set(mode='OBJECT')

    res = texture_res(ob)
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
    mat = bpy.data.materials.new(f'{tank.name}_{ob.name}_Baked')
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

for o in meshes:
    o.hide_render = False
for o in vl.objects:
    o.select_set(o.name in tank.objects)
bpy.ops.export_scene.gltf(
    filepath=os.path.join(OUT_DIR, GLB_NAME),
    export_format='GLB',
    use_selection=True,
    export_apply=True,
    export_yup=True,
    export_image_format='JPEG',
    export_jpeg_quality=int(os.environ.get('TANK_JPEG_QUALITY', '82')),
    export_attributes=True,  # _trk / _trkstep / _whl running-gear animation data
    # Draco geometry compression (decoded in the game by DRACOLoader, public/vendor/three/.../libs/draco).
    # 14-bit positions keep ~1 mm precision on a 16 m hull; generic attributes carry the gear data.
    export_draco_mesh_compression_enable=os.environ.get('TANK_DRACO', '1') == '1',
    export_draco_mesh_compression_level=7,
    export_draco_position_quantization=14,
    export_draco_normal_quantization=10,
    export_draco_texcoord_quantization=12,
    export_draco_generic_quantization=14,
)
print('EXPORTED')
