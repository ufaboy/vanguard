"""Build the deterministic CONCRETE destruction states; run with Blender --background.

Usage: blender --background --factory-startup --python build_concrete.py -- ABS_OUTPUT
Blender axes: X/Y ground plane, Z up. GLB export converts to game Y-up.
"""
import json
import math
from pathlib import Path
import random
import sys

import bpy
import bmesh
from mathutils import Matrix, Vector, noise

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'common'))
from zfight import separate_coplanar_faces  # noqa: E402


def output_directory():
    args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
    if len(args) != 1 or not Path(args[0]).is_absolute():
        raise ValueError('Pass one absolute output directory inside assets/blender/.')
    root = Path(__file__).resolve().parents[1]
    output = Path(args[0]).resolve()
    if not output.is_relative_to(root) or output == root:
        raise ValueError('Output must be a subdirectory of assets/blender/.')
    output.mkdir(parents=True, exist_ok=True)
    return output


OUT = output_directory()
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 24
scene.cycles.use_denoising = True
scene.render.resolution_x = 1600
scene.render.resolution_y = 1000
scene.render.resolution_percentage = 100
scene.world.color = (0.18, 0.18, 0.18)
scene.view_settings.view_transform = 'AgX'

# Block: a cast body with a thinner cap slab and steel corner angles, like the procedural tile.
HALF = 0.97
BODY_TOP = 1.48
CAP_HALF = 0.86
TOP = 1.59

# Atlas quadrants double as face regions while the mesh is being cut.
SURFACE, CORE, STEEL, RUST = range(4)

material = bpy.data.materials.new('Concrete_Atlas')
material.use_nodes = True
material.use_backface_culling = True  # closed solids: single-sided in glTF
shader = material.node_tree.nodes.get('Principled BSDF')
shader.inputs['Roughness'].default_value = 0.9

# Small shared atlas: cast surface with formwork lines, broken aggregate core, steel, rust.
# The surface and core quadrants are mapped once across the 2-unit tile, so a face shows
# them without repeats. Ordinary image pixels survive GLB export and software WebGL.
ATLAS = 256
atlas = bpy.data.images.new('Concrete_Surface_Atlas', width=ATLAS, height=ATLAS)
palette = [(0.61, 0.62, 0.63), (0.43, 0.42, 0.40), (0.27, 0.30, 0.34), (0.30, 0.16, 0.10)]
pixels = []
rng = random.Random(4417)
quad = ATLAS // 2
for y in range(ATLAS):
    for x in range(ATLAS):
        region = x // quad + 2 * (y // quad)
        lx, ly = x % quad, y % quad
        grain = rng.uniform(-0.035, 0.035)
        speck = rng.random()
        shade = 0.0
        if region == SURFACE:
            # Broad pour stains, board lines every quarter unit, a few bug holes.
            shade = 0.07 * noise.noise(Vector((lx * 0.045, ly * 0.045, 1.7)))
            if ly % 16 == 0:
                shade -= 0.07
            if speck < 0.012:
                grain -= 0.16
        elif region == CORE:
            # Crushed aggregate: pale stones and dark voids in a rough matrix.
            grain *= 2.2
            shade = 0.05 * noise.noise(Vector((lx * 0.11, ly * 0.11, 5.3)))
            if speck < 0.10:
                grain += 0.17
            elif speck > 0.93:
                grain -= 0.16
        elif region == RUST:
            grain *= 1.8
            shade = 0.06 * noise.noise(Vector((lx * 0.2, ly * 0.2, 9.1)))
        pixels.extend([max(0.02, min(1, c + grain + shade)) for c in palette[region]] + [1])
atlas.pixels.foreach_set(pixels)
atlas.filepath_raw = str(OUT / 'concrete_atlas.png')
atlas.file_format = 'PNG'
atlas.save()
atlas.pack()
texture = material.node_tree.nodes.new('ShaderNodeTexImage')
texture.image = atlas
material.node_tree.links.new(texture.outputs['Color'], shader.inputs['Base Color'])
# Extra slots only carry the region index through the boolean cuts.
SLOTS = [material] + [bpy.data.materials.new(f'Region_{index}') for index in range(1, 4)]

# Breach variants, the same scheme as the BRICK asset. '' is a hit on the -Y face (game +Z);
# the others are picked by the game from where the hits came from and turned in 90-degree steps.
#   C: the corner between the -Y and +X faces (game +Z / +X) is knocked off.
#   L: the -Y and +X faces are both breached.
#   O: the -Y and +Y faces are both breached; the last state is shot through.
# A two-face state has the craters of the one-face state one step above it, plus the second
# crater, so switching variant on a hit never closes an existing hole.
FACE_IMPACT = Vector((0.18, -0.92, 1.0))
FACE_RADIUS = {3: 0.82, 2: 1.22, 1: 1.65}
VARIANT_STATES = {'': [4, 3, 2, 1, 0], 'C': [3, 2, 1], 'L': [2, 1], 'O': [2, 1]}


def breach_spheres(variant, state):
    if not 0 < state < 4:
        return []
    if variant == 'C':
        return [(Vector((0.9, -0.92, 1.0)), {3: 1.0, 2: 1.45, 1: 1.9}[state])]
    if variant == 'L':
        return [(FACE_IMPACT, FACE_RADIUS[state + 1]), (Vector((0.92, 0.18, 1.0)), FACE_RADIUS[state + 1])]
    if variant == 'O':
        return [(FACE_IMPACT, FACE_RADIUS[state + 1]), (Vector((-0.18, 0.92, 1.0)), FACE_RADIUS[state + 1])]
    return [(FACE_IMPACT, FACE_RADIUS[state])]


def state_name(variant, state):
    return f'CONCRETE_{variant}_HP_{state}' if variant else f'CONCRETE_HP_{state}'


def to_object(name, bm):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    for slot in SLOTS:
        mesh.materials.append(slot)
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    return obj


def box(lo, hi, region, bevel=0.0, bm=None, turn=None):
    part = bmesh.new()
    bmesh.ops.create_cube(part, size=1)
    for vertex in part.verts:
        vertex.co = Vector([(lo[a] + hi[a]) / 2 + vertex.co[a] * (hi[a] - lo[a]) for a in range(3)])
    if bevel:
        bmesh.ops.bevel(part, geom=part.edges[:], offset=bevel, segments=1, affect='EDGES')
    if turn:
        bmesh.ops.transform(part, matrix=turn, verts=part.verts[:])
    for face in part.faces:
        face.material_index = region
    if bm is None:
        return part
    mesh = bpy.data.meshes.new('part')
    part.to_mesh(mesh)
    part.free()
    bm.from_mesh(mesh)
    bpy.data.meshes.remove(mesh)
    return bm


def rock(center, radius, seed, region, flatten=1.0, subdivisions=1):
    """A lumpy closed stone; with more subdivisions it is the cutter that gouges a crater."""
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdivisions, radius=1)
    rough = 0.11 if subdivisions > 1 else 0.28
    for vertex in bm.verts:
        direction = vertex.co.normalized()
        bump = noise.noise(direction * 2.3 + Vector((seed * 1.37, seed * 0.71, seed * 2.9)))
        point = direction * radius * (1 + rough * bump)
        point.z *= flatten
        vertex.co = point + center
    for face in bm.faces:
        face.material_index = region
    return bm


def boolean(obj, other, operation):
    modifier = obj.modifiers.new('cut', 'BOOLEAN')
    modifier.operation = operation
    modifier.object = other
    modifier.solver = 'EXACT'
    modifier.material_mode = 'INDEX'
    graph = bpy.context.evaluated_depsgraph_get()
    graph.update()
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(graph))
    obj.modifiers.clear()
    old = obj.data
    obj.data = mesh
    bpy.data.meshes.remove(old)


def islands(bm):
    bm.faces.ensure_lookup_table()
    seen, groups = set(), []
    for face in bm.faces:
        if face in seen:
            continue
        group, stack = [], [face]
        seen.add(face)
        while stack:
            current = stack.pop()
            group.append(current)
            for vertex in current.verts:
                for linked in vertex.link_faces:
                    if linked not in seen:
                        seen.add(linked)
                        stack.append(linked)
        groups.append(group)
    return groups


def keep_islands(obj, keep):
    """Drops pieces a cut left hanging: `keep(groups)` returns the face groups that stay."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    groups = islands(bm)
    stay = keep(groups)
    doomed = [face for group in groups if group not in stay for face in group]
    bmesh.ops.delete(bm, geom=doomed, context='FACES')
    bm.to_mesh(obj.data)
    bm.free()


def largest(groups):
    return [max(groups, key=lambda group: sum(face.calc_area() for face in group))] if groups else []


def grounded(groups):
    return [group for group in groups if min(v.co.z for face in group for v in face.verts) < 0.02]


def rebar_cage():
    """Bars sit clear of each other so the cut never meets overlapping solids."""
    bm = bmesh.new()
    thick = 0.026
    lines = (-0.6, 0.0, 0.6)
    for x in lines:
        for y in lines:
            box((x - thick, y - thick, 0.02), (x + thick, y + thick, BODY_TOP - 0.06), RUST, bm=bm)
    for level, z in enumerate((0.38, 0.84, 1.28)):
        for line in lines:
            offset = 0.065 if level % 2 else -0.065
            box((-HALF + 0.05, line + offset - thick, z - thick), (HALF - 0.05, line + offset + thick, z + thick), RUST, bm=bm)
            box((line + offset - thick, -HALF + 0.05, z + 0.06 - thick), (line + offset + thick, HALF - 0.05, z + 0.06 + thick), RUST, bm=bm)
    return bm


def build_state(state, variant=''):
    name = state_name(variant, state)
    rng = random.Random(2600 + state * 17 + sum(map(ord, variant)))
    spheres = breach_spheres(variant, state)
    parts = []

    if state > 0:
        body = to_object('body', box((-HALF, -HALF, 0), (HALF, HALF, BODY_TOP), SURFACE, bevel=0.03))
        cap = to_object('cap', box((-CAP_HALF, -CAP_HALF, BODY_TOP - 0.03), (CAP_HALF, CAP_HALF, TOP), SURFACE, bevel=0.025))
        boolean(body, cap, 'UNION')
        bpy.data.objects.remove(cap)
        angles = bmesh.new()
        for sx in (-1, 1):
            for sy in (-1, 1):
                box((sx * 0.93 - 0.06, sy * 0.93 - 0.06, 0), (sx * 0.93 + 0.06, sy * 0.93 + 0.06, BODY_TOP - 0.02), STEEL, bm=angles)
        angles = to_object('angles', angles)
        parts = [body, angles]

    if spheres:
        cutters = [to_object('cutter', rock(center, radius, 3 + index * 5 + state, CORE, subdivisions=3))
                   for index, (center, radius) in enumerate(spheres)]
        for cutter in cutters[1:]:
            boolean(cutters[0], cutter, 'UNION')
            bpy.data.objects.remove(cutter)
        crater = cutters[0]
        boolean(body, crater, 'DIFFERENCE')
        boolean(angles, crater, 'DIFFERENCE')
        # A two-crater breach can cut a lump off the block or leave steel hanging in the air.
        keep_islands(body, largest)
        keep_islands(angles, grounded)
        # Reinforcement shows only where the concrete around it is gone, and the blast tears
        # out the bars nearest the impact: what is left are stubs rooted in the crater wall
        # or in the ground.
        cage = to_object('cage', rebar_cage())
        boolean(cage, crater, 'INTERSECT')
        for index, (center, radius) in enumerate(spheres):
            blast = to_object('blast', rock(center, radius * 0.62, 11 + index * 7 + state, RUST, subdivisions=2))
            boolean(cage, blast, 'DIFFERENCE')
            bpy.data.objects.remove(blast)

        def rooted(groups):
            def held(point):
                return point.z < 0.03 or all((point - center).length > radius * 0.86 for center, radius in spheres)
            return [group for group in groups if any(held(v.co) for face in group for v in face.verts)]
        keep_islands(cage, rooted)
        parts.append(cage)
        bpy.data.objects.remove(crater)

    # Loose lumps: all that is left at state 0, and debris on the crater floor before that.
    debris = bmesh.new()
    lumps = []
    if state == 0:
        lumps = [(Vector((rng.uniform(-0.8, 0.8), rng.uniform(-0.8, 0.8), 0)), rng.uniform(0.1, 0.24)) for _ in range(16)]
    else:
        for center, radius in spheres:
            reach = math.sqrt(max(0.0, radius ** 2 - center.z ** 2)) * 0.8
            for _ in range(5 if reach else 0):
                angle, distance = rng.uniform(0, math.tau), rng.uniform(0.15, 1) * reach
                spot = Vector((center.x + math.cos(angle) * distance, center.y + math.sin(angle) * distance, 0))
                if max(abs(spot.x), abs(spot.y)) < 0.9:
                    lumps.append((spot, rng.uniform(0.06, 0.13)))
    for index, (spot, radius) in enumerate(lumps):
        stone = rock(spot + Vector((0, 0, radius * 0.4)), radius, index + state * 31, SURFACE if index % 3 else CORE, flatten=0.62)
        mesh = bpy.data.meshes.new('stone')
        stone.to_mesh(mesh)
        stone.free()
        debris.from_mesh(mesh)
        bpy.data.meshes.remove(mesh)
    if state == 0:
        for _ in range(5):
            length = rng.uniform(0.3, 0.6)
            turn = (Matrix.Translation((rng.uniform(-0.7, 0.7), rng.uniform(-0.7, 0.7), 0.03))
                    @ Matrix.Rotation(rng.uniform(0, math.pi), 4, 'Z') @ Matrix.Rotation(rng.uniform(-0.12, 0.12), 4, 'Y'))
            box((-length / 2, -0.026, -0.026), (length / 2, 0.026, 0.026), RUST, bm=debris, turn=turn)
    parts.append(to_object('debris', debris))

    bm = bmesh.new()
    for part in parts:
        bm.from_mesh(part.data)
        bpy.data.objects.remove(part)
    # Ground-facing surfaces are never visible: the tile always stands upright on the ground.
    bmesh.ops.delete(bm, context='FACES', geom=[
        face for face in bm.faces if face.normal.z < -0.99 and all(v.co.z < 0.002 for v in face.verts)])
    uv = bm.loops.layers.uv.new('UVMap')
    for face in bm.faces:
        region = face.material_index
        normal = face.normal
        axis = max(range(3), key=lambda a: abs(normal[a]))
        u_axis, v_axis = [(1, 2), (0, 2), (0, 1)][axis]
        # Keep UVs inside each atlas quadrant, including under mip filtering.
        offset_u, offset_v = (region % 2) * 0.5, (region // 2) * 0.5
        for loop in face.loops:
            spans = [(loop.vert.co[a] + 1) / 2 if a < 2 else loop.vert.co[a] / TOP for a in (u_axis, v_axis)]
            loop[uv].uv = (offset_u + 0.02 + 0.46 * max(0, min(1, spans[0])),
                           offset_v + 0.02 + 0.46 * max(0, min(1, spans[1])))
        face.material_index = 0
        face.smooth = False
    mesh = bpy.data.meshes.new(f'{name}_Shell')
    bm.to_mesh(mesh)
    bm.free()
    mesh.materials.append(material)
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    obj['hp'] = state
    if variant:
        obj['variant'] = variant
    obj['collidable'] = state > 0
    separate_coplanar_faces(obj)
    obj.data.calc_loop_triangles()
    bpy.ops.export_scene.gltf(filepath=str(OUT / f'{name.lower()}.glb'),
        export_format='GLB', use_selection=True, export_extras=True)
    return obj, len(obj.data.loop_triangles)


states = []
metadata = {'tileSize': 2, 'height': TOP, 'states': []}
# Preview: the face states in the front row, the other variants in rows behind it.
for row, (variant, steps) in enumerate(VARIANT_STATES.items()):
    for index, state in enumerate(steps):
        obj, triangles = build_state(state, variant)
        obj.location.x = (index - 2 + (4 - steps[0])) * 2.65
        obj.location.y = row * 3.6
        states.append(obj)
        entry = {'hp': state, 'file': f'{obj.name.lower()}.glb', 'triangles': triangles}
        if variant:
            entry['variant'] = variant
        metadata['states'].append(entry)
        bpy.ops.object.text_add(location=(obj.location.x, obj.location.y - 1.6, 0.02))
        label = bpy.context.object
        label.data.body = (f'{variant} ' if variant else '') + (f'STATE {state}' if state else 'RUBBLE')
        label.data.align_x = 'CENTER'
        label.data.size = 0.24

bpy.ops.mesh.primitive_plane_add(size=200, location=(0, 0, -0.025))
ground = bpy.context.object
ground.name = 'Preview_Ground'
ground_material = bpy.data.materials.new('Preview_Slate')
ground_material.use_nodes = True
ground_material.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = (0.045, 0.06, 0.075, 1)
ground.data.materials.append(ground_material)

for position, energy, size in [((-3, -5, 9), 1800, 7), ((5, 4, 7), 1300, 6)]:
    bpy.ops.object.light_add(type='AREA', location=position)
    light = bpy.context.object
    light.data.energy = energy
    light.data.shape = 'DISK'
    light.data.size = size
    light.rotation_euler = (Vector((0, 0, 0)) - light.location).to_track_quat('-Z', 'Y').to_euler()
bpy.ops.object.camera_add(location=(5.5, -5.5, 12))
camera = bpy.context.object
camera.rotation_euler = (Vector((1.5, 5.9, 0.35)) - camera.location).to_track_quat('-Z', 'Y').to_euler()
camera.data.type = 'ORTHO'
camera.data.ortho_scale = 21
scene.camera = camera
scene.render.filepath = str(OUT / 'concrete_stages.png')
bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'concrete_prototype.blend'))
bpy.ops.render.render(write_still=True)
(OUT / 'manifest.json').write_text(json.dumps(metadata, indent=2) + '\n', encoding='utf-8')
print('CONCRETE_BUILD_COMPLETE', json.dumps(metadata))
