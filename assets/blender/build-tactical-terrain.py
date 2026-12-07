"""Build and export tactical terrain models (RAIL, CONTAINER, RAIL_CAR, cars, armored train).

Writes public/models/terrain/tactical.glb and compresses it with scripts/optimize-models.mjs --world.

Usage:
  blender --background --factory-startup --python assets/blender/build-tactical-terrain.py -- <absolute assets/blender/tactical_terrain>
"""
import json
import math
import subprocess
import time
from pathlib import Path
import sys

import bpy
import bmesh
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent))
from tactical_armored_train import build_armored_train_models
from tactical_cars import build_car_models
from tactical_rail_stock import build_rail_stock_models

ROOT = Path(__file__).resolve().parents[2]
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
if len(args) != 1 or not Path(args[0]).is_absolute():
    raise ValueError('Pass one absolute output directory inside assets/blender/.')
OUT = Path(args[0]).resolve()
if not OUT.is_relative_to(ROOT / 'assets' / 'blender'):
    raise ValueError('Output must stay inside assets/blender/.')
OUT.mkdir(parents=True, exist_ok=True)


def srgb_to_linear(c):
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def hex_color(hex_val, scale=1.0):
    r = ((hex_val >> 16) & 0xFF) / 255.0
    g = ((hex_val >> 8) & 0xFF) / 255.0
    b = (hex_val & 0xFF) / 255.0
    return (
        min(1.0, max(0.0, srgb_to_linear(r) * scale)),
        min(1.0, max(0.0, srgb_to_linear(g) * scale)),
        min(1.0, max(0.0, srgb_to_linear(b) * scale)),
        1.0,
    )


def hex_srgb(hex_val, scale=1.0):
    """Return sRGB 0..1 RGBA for bmesh BYTE_COLOR layers (glTF exporter converts sRGB -> linear once)."""
    r = ((hex_val >> 16) & 0xFF) / 255.0
    g = ((hex_val >> 8) & 0xFF) / 255.0
    b = (hex_val & 0xFF) / 255.0
    return (
        min(1.0, max(0.0, r * scale)),
        min(1.0, max(0.0, g * scale)),
        min(1.0, max(0.0, b * scale)),
        1.0,
    )


def make_vc_material(name, roughness=0.45, metallic=0.45, emissive_strength=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes = mat.node_tree.nodes
    shader = nodes.get('Principled BSDF')
    shader.inputs['Roughness'].default_value = roughness
    if 'Metallic' in shader.inputs:
        shader.inputs['Metallic'].default_value = metallic
    colors = nodes.new('ShaderNodeVertexColor')
    colors.layer_name = 'Color'
    mat.node_tree.links.new(colors.outputs['Color'], shader.inputs['Base Color'])
    if emissive_strength > 0.0 and 'Emission Color' in shader.inputs:
        mat.node_tree.links.new(colors.outputs['Color'], shader.inputs['Emission Color'])
        shader.inputs['Emission Strength'].default_value = emissive_strength
    return mat


class TacticalBuilder:
    """Clean, watertight, vertex-colored bmesh builder for 2x2m tactical tiles."""

    def __init__(self, name, materials, srgb_colors=False):
        self.name = name
        self.materials = materials
        self.srgb_colors = srgb_colors
        self.bm = bmesh.new()
        self.color_layer = self.bm.loops.layers.color.new('Color')
        self.part_idx = 0

    def _next_scale(self, jitter=True):
        self.part_idx += 1
        if not jitter:
            return 1.0
        return 0.96 + ((self.part_idx * 37) % 9) / 100.0

    def _tag_faces(self, faces, color_hex, mat_index=0, jitter=True):
        color_fn = hex_srgb if self.srgb_colors else hex_color
        col = color_fn(color_hex, self._next_scale(jitter))
        for f in faces:
            f.material_index = mat_index
            for loop in f.loops:
                loop[self.color_layer] = col

    def box(self, w, d, h, x=0.0, y=0.0, z=0.0, color=0x94A3B8, mat_index=0, rx=0.0, ry=0.0, rz=0.0, jitter=True):
        ret = bmesh.ops.create_cube(self.bm, size=1.0)
        verts = ret['verts']
        rot = Matrix.Rotation(rz, 4, 'Z') @ Matrix.Rotation(ry, 4, 'Y') @ Matrix.Rotation(rx, 4, 'X')
        m = Matrix.Translation((x, y, z + h * 0.5)) @ rot @ Matrix.Diagonal((w, d, h, 1.0))
        bmesh.ops.transform(self.bm, matrix=m, verts=verts)
        faces = list({f for v in verts for f in v.link_faces})
        self._tag_faces(faces, color, mat_index, jitter)

    def rounded_box(self, w, d, h, x=0.0, y=0.0, z=0.0, bevel=0.04, color=0xC2A67D, mat_index=2, rx=0.0, ry=0.0, rz=0.0, jitter=True):
        ret = bmesh.ops.create_cube(self.bm, size=1.0)
        verts = ret['verts']
        bmesh.ops.transform(self.bm, matrix=Matrix.Diagonal((w, d, h, 1.0)), verts=verts)
        edges = list({e for v in verts for e in v.link_edges})
        bmesh.ops.bevel(self.bm, geom=edges, offset=bevel, segments=2, affect='EDGES', clamp_overlap=True)
        rot = Matrix.Rotation(rz, 4, 'Z') @ Matrix.Rotation(ry, 4, 'Y') @ Matrix.Rotation(rx, 4, 'X')
        all_verts = list({v for e in edges for v in e.verts} | set(verts))
        # Collect connected component from one face
        faces = list({f for v in verts for f in v.link_faces})
        # Safer: transform via separate bmesh? No, tag only newly created geometry by tracking existing faces
        bmesh.ops.transform(self.bm, matrix=Matrix.Translation((x, y, z + h * 0.5)) @ rot, verts=list({v for f in faces for v in f.verts}))

    def cyl(self, r1, r2, h, x=0.0, y=0.0, z=0.0, segments=12, color=0x94A3B8, mat_index=0, rx=0.0, ry=0.0, rz=0.0, jitter=True):
        ret = bmesh.ops.create_cone(
            self.bm,
            cap_ends=True,
            cap_tris=False,
            segments=segments,
            radius1=r1,
            radius2=r2,
            depth=h,
        )
        verts = ret['verts']
        rot = Matrix.Rotation(rz, 4, 'Z') @ Matrix.Rotation(ry, 4, 'Y') @ Matrix.Rotation(rx, 4, 'X')
        bmesh.ops.transform(self.bm, matrix=Matrix.Translation((x, y, z + h * 0.5)) @ rot, verts=verts)
        faces = list({f for v in verts for f in v.link_faces})
        self._tag_faces(faces, color, mat_index, jitter)

    def finish(self):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        mesh = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        for mat in self.materials:
            mesh.materials.append(mat)
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(obj)
        tris = sum(max(1, len(p.vertices) - 2) for p in mesh.polygons)
        return obj, tris


def add_rail_axis(b, along_x=False):
    S = 2.0
    # Timber sleepers with iron tie-plates
    for i in range(-2, 3):
        pos = i * 0.39
        if along_x:
            b.box(0.15, 1.44, 0.045, x=pos, y=0.0, z=0.032, color=0x451A03, mat_index=2, jitter=False)
            for off in (-0.46, 0.46):
                b.box(0.16, 0.16, 0.018, x=pos, y=off, z=0.075, color=0x334155, mat_index=0, jitter=False)
        else:
            b.box(1.44, 0.15, 0.045, x=0.0, y=pos, z=0.032, color=0x451A03, mat_index=2, jitter=False)
            for off in (-0.46, 0.46):
                b.box(0.16, 0.16, 0.018, x=off, y=pos, z=0.075, color=0x334155, mat_index=0, jitter=False)
    # Twin I-beam steel rails (foot + web + head)
    for off in (-0.46, 0.46):
        if along_x:
            b.box(S, 0.10, 0.02, x=0.0, y=off, z=0.088, color=0x64748B, mat_index=0, jitter=False)
            b.box(S, 0.045, 0.045, x=0.0, y=off, z=0.105, color=0x475569, mat_index=0, jitter=False)
            b.box(S, 0.08, 0.028, x=0.0, y=off, z=0.145, color=0x94A3B8, mat_index=0, jitter=False)
        else:
            b.box(0.10, S, 0.02, x=off, y=0.0, z=0.088, color=0x64748B, mat_index=0, jitter=False)
            b.box(0.045, S, 0.045, x=off, y=0.0, z=0.105, color=0x475569, mat_index=0, jitter=False)
            b.box(0.08, S, 0.028, x=off, y=0.0, z=0.145, color=0x94A3B8, mat_index=0, jitter=False)


def build_rail_straight(materials):
    b = TacticalBuilder('RAIL_STRAIGHT', materials, srgb_colors=True)
    b.box(1.76, 2.0, 0.038, x=0.0, y=0.0, z=0.0, color=0x57534E, mat_index=2, jitter=False)
    add_rail_axis(b, along_x=False)
    return b.finish()


def add_arc_ribbon(b, cx, cy, r_in, r_out, z0, z1, a0, a1, segs, color, mat_index=0):
    if a0 > a1:
        a0, a1 = a1, a0
    color_fn = hex_srgb if b.srgb_colors else hex_color
    col = color_fn(color, 1.0)
    col_layer = b.color_layer
    rings = []
    for i in range(segs + 1):
        a = a0 + (a1 - a0) * (i / segs)
        ca, sa = math.cos(a), math.sin(a)
        v_ib = b.bm.verts.new((cx + r_in * ca, cy + r_in * sa, z0))
        v_ob = b.bm.verts.new((cx + r_out * ca, cy + r_out * sa, z0))
        v_ot = b.bm.verts.new((cx + r_out * ca, cy + r_out * sa, z1))
        v_it = b.bm.verts.new((cx + r_in * ca, cy + r_in * sa, z1))
        rings.append((v_ib, v_ob, v_ot, v_it))

    def make_face(verts):
        f = b.bm.faces.new(verts)
        f.material_index = mat_index
        for loop in f.loops:
            loop[col_layer] = col

    for i in range(segs):
        a_ib, a_ob, a_ot, a_it = rings[i]
        b_ib, b_ob, b_ot, b_it = rings[i + 1]
        make_face((a_ot, a_it, b_it, b_ot))  # top (+Z)
        make_face((a_ib, a_ob, b_ob, b_ib))  # bottom (-Z)
        make_face((a_ob, a_ot, b_ot, b_ob))  # outer (+R)
        make_face((a_it, a_ib, b_ib, b_it))  # inner (-R)

    make_face((rings[0][0], rings[0][1], rings[0][2], rings[0][3]))      # start cap (-T)
    make_face((rings[-1][1], rings[-1][0], rings[-1][3], rings[-1][2]))  # end cap (+T)


def build_rail_curve_3x3(materials):
    b = TacticalBuilder('RAIL_CURVE_3X3', materials, srgb_colors=True)
    R = 5.0
    cx, cy = 3.0, -3.0
    a0, a1 = math.pi * 0.5, math.pi
    segs = 24
    # Ballast bed
    add_arc_ribbon(b, cx, cy, R - 0.88, R + 0.88, 0.0, 0.038, a0, a1, segs, 0x57534E, mat_index=2)
    # 20 radial timber sleepers + iron tie-plates
    sleeper_count = 20
    for i in range(sleeper_count):
        t = (i + 0.5) / sleeper_count
        ang = a0 + (a1 - a0) * t
        ca, sa = math.cos(ang), math.sin(ang)
        sx = cx + R * ca
        sy = cy + R * sa
        b.box(1.44, 0.15, 0.045, x=sx, y=sy, z=0.032, color=0x451A03, mat_index=2, jitter=False, rz=ang)
        for off in (-0.46, 0.46):
            px = cx + (R + off) * ca
            py = cy + (R + off) * sa
            b.box(0.16, 0.16, 0.018, x=px, y=py, z=0.075, color=0x334155, mat_index=0, jitter=False, rz=ang)
    # Twin I-beam steel rails (foot + web + head)
    for off in (-0.46, 0.46):
        rr = R + off
        add_arc_ribbon(b, cx, cy, rr - 0.05, rr + 0.05, 0.088, 0.108, a0, a1, segs, 0x64748B, mat_index=0)
        add_arc_ribbon(b, cx, cy, rr - 0.0225, rr + 0.0225, 0.105, 0.150, a0, a1, segs, 0x475569, mat_index=0)
        add_arc_ribbon(b, cx, cy, rr - 0.04, rr + 0.04, 0.145, 0.173, a0, a1, segs, 0x94A3B8, mat_index=0)
    return b.finish()


def build_rail_junction(materials):
    b = TacticalBuilder('RAIL_JUNCTION', materials, srgb_colors=True)
    b.box(2.0, 2.0, 0.036, x=0.0, y=0.0, z=0.0, color=0x57534E, mat_index=2, jitter=False)
    add_rail_axis(b, along_x=False)
    add_rail_axis(b, along_x=True)
    return b.finish()


def build_container(materials):
    b = TacticalBuilder('CONTAINER', materials)
    W, D, H = 1.44, 3.84, 1.38
    # Real containers paint the frame with the body: the frame is a slightly darker shade of the
    # same runtime tint (painted slot), never a black outline. Vertex colors multiply the tint.
    paint_hex = 0xE4E2DC   # Body panels: off-white, so the tint reads slightly weathered
    rib_hex = 0xF2F0EA     # Corrugation crests catch a little more light than the valleys
    roof_hex = 0xEDEAE2    # Dusty roof
    frame_hex = 0xB4B0A8   # Frame rails and posts: darker shade of the paint
    casting_hex = 0x6E6A64  # Bare ISO corner castings, mid grey steel
    # Main box body
    b.box(W - 0.03, D - 0.03, H - 0.085, x=0.0, y=0.0, z=0.04, color=paint_hex, mat_index=1, jitter=False)
    # Side corrugation ribs (full 40-ft span)
    for i in range(-11, 12):
        b.box(W + 0.03, 0.065, H - 0.11, x=0.0, y=i * 0.155, z=0.055, color=rib_hex, mat_index=1, jitter=False)
    # Roof corrugations
    for i in range(-10, 11):
        b.box(W - 0.08, 0.08, 0.04, x=0.0, y=i * 0.175, z=H - 0.04, color=roof_hex, mat_index=1, jitter=False)
    # Full frame: bottom and top rails on all four sides, so every one of the 12 edges matches
    rail = 0.045
    for z in (0.0, H - rail):
        for cx in (-W * 0.5 + rail * 0.5, W * 0.5 - rail * 0.5):
            b.box(rail, D, rail, x=cx, y=0.0, z=z, color=frame_hex, mat_index=1, jitter=False)
        for cy in (-D * 0.5 + rail * 0.5, D * 0.5 - rail * 0.5):
            b.box(W, rail, rail, x=0.0, y=cy, z=z, color=frame_hex, mat_index=1, jitter=False)
    # 4 corner posts + small ISO corner castings
    for cx in (-W * 0.5 + 0.025, W * 0.5 - 0.025):
        for cy in (-D * 0.5 + 0.025, D * 0.5 - 0.025):
            b.box(0.055, 0.055, H, x=cx, y=cy, z=0.0, color=frame_hex, mat_index=1, jitter=False)
            b.box(0.065, 0.065, 0.05, x=cx, y=cy, z=H - 0.05, color=casting_hex, mat_index=2, jitter=False)
            b.box(0.065, 0.065, 0.05, x=cx, y=cy, z=0.0, color=casting_hex, mat_index=2, jitter=False)
    # Rear double cargo door: center seam and locking rods in the frame shade
    b.box(0.03, 0.02, H - 0.12, x=0.0, y=-D * 0.5 - 0.005, z=0.06, color=frame_hex, mat_index=1, jitter=False)
    for lx in (-0.36, -0.14, 0.14, 0.36):
        b.cyl(0.016, 0.016, H - 0.14, x=lx, y=-D * 0.5 - 0.01, z=0.07, segments=8, color=frame_hex, mat_index=1, jitter=False)
    return b.finish()


# Clear default scene
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)

mat_steel = make_vc_material('Tactical_Steel', roughness=0.42, metallic=0.65)
mat_painted = make_vc_material('Tactical_Painted', roughness=0.52, metallic=0.28)
mat_matte = make_vc_material('Tactical_Matte', roughness=0.90, metallic=0.04)
mat_glow = make_vc_material('Tactical_Glow', roughness=0.25, metallic=0.10, emissive_strength=2.2)
mat_accent = make_vc_material('Tactical_Accent', roughness=0.48, metallic=0.25)
materials = [mat_steel, mat_painted, mat_matte, mat_glow, mat_accent]

specs = [
    ('RAIL_STRAIGHT', lambda: build_rail_straight(materials)),
    ('RAIL_CURVE_3X3', lambda: build_rail_curve_3x3(materials)),
    ('RAIL_JUNCTION', lambda: build_rail_junction(materials)),
    ('CONTAINER', lambda: build_container(materials)),
]
specs += [(name, (lambda o=obj, t=tris: (o, t))) for name, obj, tris in build_rail_stock_models(materials)]

built = []
manifest = {'models': []}
for name, fn in specs:
    obj, tris = fn()
    obj.location = (0.0, 0.0, 0.0)
    obj.select_set(True)
    bbox_z = max(v.co.z for v in obj.data.vertices)
    built.append(obj)
    manifest['models'].append({'name': name, 'triangles': tris, 'height': round(bbox_z, 2)})

car_objs = []
for name, obj, tris in build_car_models(materials):
    obj.location = (0.0, 0.0, 0.0)
    obj.select_set(True)
    bbox_z = max(v.co.z for v in obj.data.vertices)
    built.append(obj)
    car_objs.append(obj)
    manifest['models'].append({'name': name, 'triangles': tris, 'height': round(bbox_z, 2)})

for name, obj, tris in build_armored_train_models(materials):
    obj.location = (0.0, 0.0, 0.0)
    obj.select_set(True)
    bbox_z = max(v.co.z for v in obj.data.vertices)
    built.append(obj)
    manifest['models'].append({'name': name, 'triangles': tris, 'height': round(bbox_z, 2)})

bpy.context.view_layer.objects.active = built[0]
glb_dir = ROOT / 'public' / 'models' / 'terrain'
glb_dir.mkdir(parents=True, exist_ok=True)
target = glb_dir / 'tactical.glb'
bpy.ops.export_scene.gltf(filepath=str(target), export_format='GLB', use_selection=True, export_apply=True)
# The game ships every model compressed: Draco geometry (and KTX2 textures, if any) through the shared
# world-model optimizer. Requires Node and the repository's dev dependencies (pnpm install).
# Windows can keep the fresh export locked for a moment (indexer / antivirus scan): retry briefly.
for attempt in range(5):
    if subprocess.run(['node', 'scripts/optimize-models.mjs', '--world', target.relative_to(ROOT).as_posix()], cwd=ROOT).returncode == 0:
        break
    time.sleep(2.0)
else:
    raise RuntimeError('optimize-models failed: tactical.glb is not compressed')

# Spread assets on a clean showcase grid for the .blend and Cycles preview
cols = 4
spacing_x = 3.2
spacing_y = 4.6
for idx, obj in enumerate(built):
    col_i = idx % cols
    row_i = idx // cols
    obj.location = ((col_i - 1.5) * spacing_x, (0.5 - row_i) * spacing_y, 0.0)

bpy.ops.mesh.primitive_plane_add(size=40, location=(0, 0, -0.01))
ground = bpy.context.object
floor = bpy.data.materials.new('Preview_Ground')
floor.diffuse_color = (0.08, 0.11, 0.14, 1)
ground.data.materials.append(floor)

scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 24
scene.cycles.use_denoising = True
scene.render.resolution_x = 1400
scene.render.resolution_y = 1000
scene.render.resolution_percentage = 100
scene.world.color = (0.20, 0.24, 0.30)

for pos, power, size in [((-10, -14, 20), 4500, 10), ((14, -6, 16), 2800, 8), ((0, 14, 16), 3200, 8)]:
    bpy.ops.object.light_add(type='AREA', location=pos)
    lamp = bpy.context.object
    lamp.data.energy = power
    lamp.data.shape = 'DISK'
    lamp.data.size = size
    lamp.rotation_euler = (Vector((0, 0, 1)) - lamp.location).to_track_quat('-Z', 'Y').to_euler()

bpy.ops.object.camera_add(location=(16, -22, 18))
camera = bpy.context.object
camera.rotation_euler = (Vector((0.0, 0.0, 0.8)) - camera.location).to_track_quat('-Z', 'Y').to_euler()
camera.data.type = 'ORTHO'
camera.data.ortho_scale = 23.0
scene.camera = camera
scene.view_settings.view_transform = 'AgX'
scene.render.filepath = str(OUT / 'tactical_terrain_preview.png')

bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'tactical_terrain.blend'))
bpy.ops.render.render(write_still=True)
(OUT / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
print('TACTICAL_TERRAIN_COMPLETE', json.dumps(manifest))
