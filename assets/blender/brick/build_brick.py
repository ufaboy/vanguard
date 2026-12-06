"""Build a deterministic BRICK destruction prototype; run with Blender --background.

Usage: blender --background --factory-startup --python build_brick.py -- ABS_OUTPUT
Blender axes: X/Y ground plane, Z up. GLB export converts to game Y-up.
"""
import json
import math
from pathlib import Path
import random
import sys

import bpy
from mathutils import Vector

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

material = bpy.data.materials.new('Brick_Atlas')
material.use_nodes = True
material.use_backface_culling = True  # closed solids: single-sided in glTF
shader = material.node_tree.nodes.get('Principled BSDF')
shader.inputs['Roughness'].default_value = 0.88

# Small shared atlas: fired clay, fresh granular core, mortar, and dark clay.
# These are ordinary image pixels, so GLB and software WebGL retain the detail.
atlas = bpy.data.images.new('Brick_Surface_Atlas', width=256, height=256)
palette = [(0.51, 0.23, 0.12), (0.55, 0.265, 0.145),
           (0.42, 0.40, 0.34), (0.33, 0.135, 0.075)]
pixels = []
rng = random.Random(8801)
for y in range(256):
    for x in range(256):
        region = x // 128 + 2 * (y // 128)
        grain = rng.uniform(-0.075, 0.075)
        wave = (math.sin(x * 0.071 + y * 0.13)
                + math.sin(x * 0.23 - y * 0.047)) * 0.006
        pore = rng.random()
        if region == 1:
            grain *= 1.65
            if pore < 0.09:
                grain -= 0.20
            elif pore > 0.95:
                grain += 0.17
        elif pore < 0.025:
            grain -= 0.12
        pixels.extend([max(0.02, min(1, c + grain + wave)) for c in palette[region]] + [1])
atlas.pixels.foreach_set(pixels)
atlas.filepath_raw = str(OUT / 'brick_atlas.png')
atlas.file_format = 'PNG'
atlas.save()
atlas.pack()
texture = material.node_tree.nodes.new('ShaderNodeTexImage')
texture.image = atlas
material.node_tree.links.new(texture.outputs['Color'], shader.inputs['Base Color'])


# Breach variants. '' is a hit on the -Y face (game +Z); the others are picked by the game
# from where the shells came from and are turned in 90-degree steps to match.
#   C: a corner between the -Y and +X faces (game +Z / +X) is knocked off.
#   L: the -Y and +X faces are both breached.
#   O: the -Y and +Y faces are both breached; the last state is shot through.
# A two-face state has the same craters as the one-face state one HP above it, plus the
# second crater, so switching variant on a hit never closes an existing hole.
FACE_IMPACT = Vector((0.18, -0.92, 1.04))
FACE_RADIUS = {4: 0, 3: 0.82, 2: 1.22, 1: 1.65, 0: 2.5}
VARIANT_STATES = {'': [4, 3, 2, 1, 0], 'C': [3, 2, 1], 'L': [2, 1], 'O': [2, 1]}


def breach_spheres(variant, hp):
    if variant == 'C':
        return [(Vector((0.9, -0.92, 1.0)), {3: 1.0, 2: 1.45, 1: 1.9}[hp])]
    if variant == 'L':
        return [(FACE_IMPACT, FACE_RADIUS[hp + 1]), (Vector((0.92, 0.18, 1.04)), FACE_RADIUS[hp + 1])]
    if variant == 'O':
        return [(FACE_IMPACT, FACE_RADIUS[hp + 1]), (Vector((-0.18, 0.92, 1.04)), FACE_RADIUS[hp + 1])]
    return [(FACE_IMPACT, FACE_RADIUS[hp])]


def state_name(variant, hp):
    return f'BRICK_{variant}_HP_{hp}' if variant else f'BRICK_HP_{hp}'


def build_state(hp, variant=''):
    bricks = []
    spheres = breach_spheres(variant, hp)

    def fracture_radius(point, radius):
        # Coherent irregularity keeps adjoining faces joined without a tiled pattern.
        return radius + 0.065 * math.sin(point.x * 17 + point.z * 11) * math.cos(point.y * 13 - point.z * 7)

    def fractured_point(point):
        p = Vector(point)
        if not 0 < hp < 4:
            return tuple(p)
        moved = False
        # Two passes: leaving one crater can land a point inside the other.
        for _ in range(2):
            for impact, radius in spheres:
                delta = p - impact
                distance = delta.length
                if 0.001 < distance < fracture_radius(p, radius):
                    p = impact + delta * (fracture_radius(p, radius) / distance)
                    moved = True
        if moved:
            # Fracture removes material within the original tile footprint.
            p.x = max(-0.98, min(0.98, p.x))
            p.y = max(-1.0, min(1.0, p.y))
            p.z = max(0.012, min(1.35, p.z))
        return tuple(p)
    # The same seeded bricks survive between stages. Damage enters from -Y.
    for layer in range(6):
        z = 0.1125 + layer * 0.225
        for row in range(4):
            y = -0.75 + row * 0.5
            shift = 0.25 if (layer + row) % 2 else 0
            for column in range(-1, 4):
                left = max(-0.98, -1 + column * 0.5 + shift)
                right = min(0.98, -0.5 + column * 0.5 + shift)
                if right - left < 0.07:
                    continue
                x = (left + right) / 2
                seed = 700 + layer * 100 + row * 10 + column
                rng = random.Random(seed)
                center = Vector((x, y, z))
                removed = hp == 0 or (hp < 4 and any(
                    (center - impact).length < fracture_radius(center, radius) - 0.12
                    for impact, radius in spheres))
                bricks.append({'lo': Vector((left, y - 0.25, layer * 0.225)),
                               'hi': Vector((right, y + 0.25, (layer + 1) * 0.225)),
                               'seed': seed, 'removed': removed})
    # A two-crater breach can leave a brick cut off from the rest of the wall, which reads
    # as a slab lying apart. Keep only the largest group of touching bricks.
    standing = [b for b in bricks if not b['removed']]
    if 0 < hp < 4 and standing:
        def touching(a, b):
            gaps = [min(a['hi'][i], b['hi'][i]) - max(a['lo'][i], b['lo'][i]) for i in range(3)]
            return min(gaps) > -1e-6 and sorted(gaps)[1] > 1e-6
        groups, unvisited = [], set(range(len(standing)))
        while unvisited:
            group, queue = [], [unvisited.pop()]
            while queue:
                current = queue.pop()
                group.append(current)
                linked = [i for i in unvisited if touching(standing[current], standing[i])]
                unvisited.difference_update(linked)
                queue.extend(linked)
            groups.append(group)
        for group in sorted(groups, key=len)[:-1]:
            for i in group:
                standing[i]['removed'] = True
    vertices, faces, regions = [], [], []

    def polygon(points, region, fracture=True):
        start = len(vertices)
        vertices.extend(fractured_point(p) if fracture else tuple(p) for p in points)
        faces.append(tuple(range(start, len(vertices))))
        regions.append(region)

    def occupied(point):
        return any(not b['removed'] and all(b['lo'][a] - 1e-6 <= point[a] <= b['hi'][a] + 1e-6
                                           for a in range(3)) for b in bricks)

    # Emit exposed surfaces only. Quarter-brick face strips resolve staggered
    # neighbor overlaps exactly instead of keeping buried brick boxes/mortar.
    for brick in bricks:
        if brick['removed']:
            continue
        lo, hi = brick['lo'], brick['hi']
        for axis in range(3):
            for sign in [-1, 1]:
                if axis == 2 and sign == -1 and lo.z == 0:
                    continue  # Ground-facing surfaces are never visible.
                u, v = (axis + 1) % 3, (axis + 2) % 3
                cuts = [lo[u], hi[u]]
                # Adjacent courses and rows are offset by a quarter brick.
                if u == 0:
                    cuts = sorted(set(cuts + [n * 0.25 for n in range(-3, 4) if lo[u] < n * 0.25 < hi[u]]))
                vcuts = [lo[v], hi[v]]
                if v == 0:
                    vcuts = sorted(set(vcuts + [n * 0.25 for n in range(-3, 4) if lo[v] < n * 0.25 < hi[v]]))
                rectangles = [(a, b, c, d) for a, b in zip(cuts, cuts[1:])
                              for c, d in zip(vcuts, vcuts[1:])]
                for start, end, bottom, top in rectangles:
                    center = (lo + hi) / 2
                    center[axis] = hi[axis] if sign > 0 else lo[axis]
                    center[u] = (start + end) / 2
                    center[v] = (bottom + top) / 2
                    normal = Vector((0, 0, 0))
                    normal[axis] = sign
                    if occupied(center + normal * 0.001):
                        continue
                    boundary = (axis == 0 and abs(center.x) >= 0.979
                                or axis == 1 and abs(center.y) >= 0.999
                                or axis == 2 and center.z >= 1.349)
                    broken = not boundary
                    corners = []
                    for a, b in [(start, bottom), (end, bottom), (end, top), (start, top)]:
                        point = center.copy()
                        point[u], point[v] = a, b
                        corners.append(point)
                    if sign < 0:
                        corners.reverse()
                    if broken:
                        # Broad irregular facets follow the blast cavity instead of
                        # repeating a recessed rectangular bevel on every brick.
                        rng = random.Random(brick['seed'] * 13 + axis * 3 + sign)
                        middle = center.copy()
                        middle[u] += (end - start) * rng.uniform(-0.22, 0.22)
                        middle[v] += (top - bottom) * rng.uniform(-0.22, 0.22)
                        middle -= normal * rng.uniform(0.015, 0.055)
                        for i in range(4):
                            j = (i + 1) % 4
                            polygon([corners[i], corners[j], middle], 1)
                    else:
                        # A recessed mortar backing and a raised clay face form
                        # readable joints with no hidden cubes or bevel modifiers.
                        inset = []
                        for point in corners:
                            p = point.copy()
                            for a in [u, v]:
                                if abs(p[a] - lo[a]) < 1e-5:
                                    p[a] += 0.012
                                elif abs(p[a] - hi[a]) < 1e-5:
                                    p[a] -= 0.012
                            p -= normal * 0.008
                            inset.append(p)
                        polygon(corners, 2)
                        face = [p + normal * 0.016 for p in inset]
                        polygon(face, 3 if brick['seed'] % 9 == 0 else 0)
                        for i in range(4):
                            j = (i + 1) % 4
                            # No seam where a face is merely split for visibility.
                            if (inset[i] - corners[i]).cross(normal).length < 1e-6 and (inset[j] - corners[j]).cross(normal).length < 1e-6:
                                continue
                            polygon([corners[i] - normal * 0.009, corners[j] - normal * 0.009, face[j], face[i]], 0)
    if hp < 4:
        rng = random.Random(381 + sum(map(ord, variant)))
        for index in range((4 - hp) * 6):
            x, y = rng.uniform(-0.85, 0.85), rng.uniform(-0.9, 0.8)
            height = rng.uniform(0.055, 0.13)
            # Broken wedges rather than miniature beveled whole bricks.
            angle = rng.uniform(-math.pi, math.pi)
            points = []
            for i in range(5):
                a = angle + i * math.tau / 5
                points.append(Vector((x + math.cos(a) * rng.uniform(0.06, 0.15),
                                      y + math.sin(a) * rng.uniform(0.05, 0.12), 0.012)))
            tip = Vector((x + 0.025, y - 0.01, height))
            for i in range(5):
                polygon([points[i], points[(i + 1) % 5], tip], 1 if i % 2 else 0, fracture=False)
    name = state_name(variant, hp)
    mesh = bpy.data.meshes.new(f'{name}_Shell')
    mesh.from_pydata(vertices, [], faces)
    mesh.update()
    uv = mesh.uv_layers.new(name='UVMap')
    for face, region in zip(mesh.polygons, regions):
        # Keep UVs inside each atlas quadrant, including under mip filtering.
        offset_u, offset_v = (region % 2) * 0.5, (region // 2) * 0.5
        coords = [(0.02, 0.02), (0.48, 0.02), (0.48, 0.48), (0.02, 0.48)]
        for i, loop in enumerate(face.loop_indices):
            a, b = coords[i]
            uv.data[loop].uv = (offset_u + a, offset_v + b)
    mesh.materials.append(material)
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    bpy.ops.object.select_all(action='DESELECT')
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    obj['hp'] = hp
    if variant:
        obj['variant'] = variant
    obj['collidable'] = hp > 0
    separate_coplanar_faces(obj)
    obj.data.calc_loop_triangles()
    bpy.ops.export_scene.gltf(filepath=str(OUT / f'{name.lower()}.glb'),
        export_format='GLB', use_selection=True, export_extras=True)
    return obj, len(obj.data.loop_triangles)


states = []
metadata = {'prototype': True, 'tileSize': 2, 'height': 1.35, 'states': []}
# Preview: the face states in the front row, the other variants in rows behind it.
for row, (variant, hps) in enumerate(VARIANT_STATES.items()):
    for index, hp in enumerate(hps):
        obj, triangles = build_state(hp, variant)
        obj.location.x = (index - 2 + (4 - hps[0])) * 2.65
        obj.location.y = row * 3.6
        states.append(obj)
        entry = {'hp': hp, 'file': f'{obj.name.lower()}.glb', 'triangles': triangles}
        if variant:
            entry['variant'] = variant
        metadata['states'].append(entry)
        bpy.ops.object.text_add(location=(obj.location.x, obj.location.y - 1.6, 0.02))
        label = bpy.context.object
        label.data.body = (f'{variant} ' if variant else '') + (f'{hp} HP' if hp else 'RUBBLE')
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
scene.render.filepath = str(OUT / 'brick_stages.png')
bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'brick_prototype.blend'))
bpy.ops.render.render(write_still=True)
(OUT / 'manifest.json').write_text(json.dumps(metadata, indent=2) + '\n', encoding='utf-8')
print('BRICK_BUILD_COMPLETE', json.dumps(metadata))
