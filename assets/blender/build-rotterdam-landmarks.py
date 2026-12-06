"""Build and export the Rotterdam 3D landmark pack (GLB, blend, preview, manifest).

Usage:
  blender --background --factory-startup --python assets/blender/build-rotterdam-landmarks.py -- <absolute assets/blender/landmarks_rotterdam>
"""
import json
import math
from pathlib import Path
import sys

import bpy
import bmesh
from mathutils import Matrix, Vector

sys.path.insert(0, str(Path(__file__).resolve().parent / 'common'))
from zfight import separate_coplanar_faces  # noqa: E402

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


def make_vc_material(name, roughness=0.45, metallic=0.45):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    # Single-sided: the landmarks are closed solids, so back faces never need drawing
    mat.use_backface_culling = True
    nodes = mat.node_tree.nodes
    shader = nodes.get('Principled BSDF')
    shader.inputs['Roughness'].default_value = roughness
    if 'Metallic' in shader.inputs:
        shader.inputs['Metallic'].default_value = metallic
    colors = nodes.new('ShaderNodeVertexColor')
    colors.layer_name = 'Color'
    mat.node_tree.links.new(colors.outputs['Color'], shader.inputs['Base Color'])
    return mat


class LandmarkBuilder:
    """Helper around bmesh for building clean, watertight, vertex-colored landmarks."""

    def __init__(self, name, materials):
        self.name = name
        self.materials = materials
        self.bm = bmesh.new()
        self.color_layer = self.bm.loops.layers.color.new('Color')
        self.part_idx = 0

    def _next_scale(self, jitter=True):
        self.part_idx += 1
        if not jitter:
            return 1.0
        return 0.96 + ((self.part_idx * 37) % 9) / 100.0

    def _tag_faces(self, faces, color_hex, mat_index=0, jitter=True):
        col = hex_color(color_hex, self._next_scale(jitter))
        for f in faces:
            f.material_index = mat_index
            for loop in f.loops:
                loop[self.color_layer] = col

    def box(self, w, d, h, x=0.0, y=0.0, z=0.0, color=0xB8D8EA, mat_index=0, yaw=0.0, jitter=True):
        """Create an axis-aligned box centered at (x, y) with base at z and height h."""
        ret = bmesh.ops.create_cube(self.bm, size=1.0)
        verts = ret['verts']
        m = (
            Matrix.Translation((x, y, z + h * 0.5))
            @ Matrix.Rotation(yaw, 4, 'Z')
            @ Matrix.Diagonal((w, d, h, 1.0))
        )
        bmesh.ops.transform(self.bm, matrix=m, verts=verts)
        faces = list({f for v in verts for f in v.link_faces})
        self._tag_faces(faces, color, mat_index, jitter)

    def strut_box(self, p0, p1, w0, d0, w1, d1, color=0xB8D8EA, mat_index=0, jitter=True):
        """Loft a tapered rectangular beam between 3D points p0 and p1."""
        v0 = Vector(p0)
        v1 = Vector(p1)
        axis = (v1 - v0).normalized()
        up_ref = Vector((0.0, 1.0, 0.0)) if abs(axis.y) < 0.9 else Vector((1.0, 0.0, 0.0))
        side_x = axis.cross(up_ref).normalized()
        side_y = side_x.cross(axis).normalized()

        def ring(center, hx, hy):
            return [
                self.bm.verts.new(center - side_x * hx - side_y * hy),
                self.bm.verts.new(center + side_x * hx - side_y * hy),
                self.bm.verts.new(center + side_x * hx + side_y * hy),
                self.bm.verts.new(center - side_x * hx + side_y * hy),
            ]

        r0 = ring(v0, w0 * 0.5, d0 * 0.5)
        r1 = ring(v1, w1 * 0.5, d1 * 0.5)
        faces = [
            self.bm.faces.new(list(reversed(r0))),
            self.bm.faces.new(r1),
        ]
        for i in range(4):
            j = (i + 1) % 4
            faces.append(self.bm.faces.new([r0[i], r0[j], r1[j], r1[i]]))
        self._tag_faces(faces, color, mat_index, jitter)

    def cable(self, p0, p1, radius=0.030, segments=6, color=0xE2ECF4, mat_index=0):
        """Create a taut cylindrical stay cable between 3D points p0 and p1."""
        v0 = Vector(p0)
        v1 = Vector(p1)
        vec = v1 - v0
        length = vec.length
        if length < 1e-4:
            return
        mid = (v0 + v1) * 0.5
        rot = vec.to_track_quat('Z', 'Y').to_matrix().to_4x4()
        ret = bmesh.ops.create_cone(
            self.bm,
            cap_ends=True,
            cap_tris=False,
            segments=segments,
            radius1=radius,
            radius2=radius,
            depth=length,
        )
        verts = ret['verts']
        bmesh.ops.transform(self.bm, matrix=Matrix.Translation(mid) @ rot, verts=verts)
        faces = list({f for v in verts for f in v.link_faces})
        self._tag_faces(faces, color, mat_index, jitter=False)

    def cone_or_cyl(self, r_bot, r_top, h, x=0.0, y=0.0, z=0.0, segments=8, color=0xB8D8EA, mat_index=0):
        ret = bmesh.ops.create_cone(
            self.bm,
            cap_ends=True,
            cap_tris=False,
            segments=segments,
            radius1=r_bot,
            radius2=r_top,
            depth=h,
        )
        verts = ret['verts']
        bmesh.ops.transform(self.bm, matrix=Matrix.Translation((x, y, z + h * 0.5)), verts=verts)
        faces = list({f for v in verts for f in v.link_faces})
        self._tag_faces(faces, color, mat_index, jitter=False)

    def finish(self):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        bmesh.ops.triangulate(self.bm, faces=self.bm.faces[:])
        mesh = bpy.data.meshes.new(self.name + '_Mesh')
        self.bm.to_mesh(mesh)
        self.bm.free()
        for mat in self.materials:
            mesh.materials.append(mat)
        mesh.update()
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        tri_count = len(mesh.polygons)
        return obj, tri_count


def build_erasmus_bridge(mats):
    """7x2 cells = 14.0 x 4.0 footprint, height ~11.5 ('De Zwaan' asymmetric cable-stayed bridge)."""
    b = LandmarkBuilder('ERASMUS_BRIDGE', mats)
    SKY_BLUE = 0xB8D8EA
    ICE_WHITE = 0xDCEAF3
    STEEL_MID = 0x90B9D1
    CABLE_STEEL = 0xE5EEF5
    ASPHALT = 0x333940
    LANE_WHITE = 0xEAEFF3
    PIER_CONCRETE = 0x828C96

    # Drivable steel-and-asphalt bridge deck across cols 0..6, rows 0..1 (14.0 x 4.0, top at z ~ 0.05)
    b.box(13.96, 3.92, 0.04, 0.0, 0.0, 0.0, STEEL_MID, mat_index=0, jitter=False)
    b.box(13.96, 3.56, 0.012, 0.0, 0.0, 0.04, ASPHALT, mat_index=1, jitter=False)

    # Flush road lane markings at z = 0.052
    for ly in (-1.62, 1.62):
        b.box(13.80, 0.07, 0.004, 0.0, ly, 0.052, LANE_WHITE, mat_index=0, jitter=False)
    for dx in range(-6, 7):
        b.box(0.55, 0.06, 0.004, dx * 1.0, 0.0, 0.052, LANE_WHITE, mat_index=0, jitter=False)

    # Low outer steel edge curbs / parapets (leaving central 3.56m roadway completely clear)
    for cy in (-1.86, 1.86):
        b.box(13.96, 0.14, 0.14, 0.0, cy, 0.04, ICE_WHITE, mat_index=0, jitter=False)

    # Pylon pier abutments straddling the deck at x = +3.5 (col 5)
    pier_x = 3.50
    for py in (-1.80, 1.80):
        b.box(1.15, 0.36, 0.42, pier_x, py, 0.0, PIER_CONCRETE, mat_index=1)

    # Lower twin inclined steel legs ("De Zwaan" A-frame base leaning toward -X)
    knuckle = Vector((2.45, 0.0, 4.65))
    for side in (-1.0, 1.0):
        p_bot = (pier_x, side * 1.78, 0.38)
        p_top = (knuckle.x, side * 0.34, knuckle.z)
        b.strut_box(p_bot, p_top, 0.56, 0.42, 0.48, 0.36, color=SKY_BLUE, mat_index=0)

    # Knuckle cross-collar / saddle joining both legs
    b.box(0.68, 1.06, 0.50, knuckle.x, 0.0, knuckle.z - 0.25, ICE_WHITE, mat_index=0)

    # Upper bent steel mast (bends sharply back toward +X to counterbalance main span)
    apex = Vector((4.35, 0.0, 11.45))
    b.strut_box(knuckle, apex, 0.64, 0.62, 0.38, 0.36, color=SKY_BLUE, mat_index=0)
    # Crisp ice-white spine rib on the front (-X) face of the upper mast
    b.strut_box(
        knuckle + Vector((-0.24, 0.0, 0.08)),
        apex + Vector((-0.14, 0.0, -0.05)),
        0.18, 0.28, 0.12, 0.20,
        color=ICE_WHITE, mat_index=0, jitter=False,
    )
    # Top mast cap
    b.cone_or_cyl(0.18, 0.14, 0.08, apex.x, 0.0, apex.z, segments=8, color=ICE_WHITE, mat_index=0)

    # Harp-fan stay cables on both -Y and +Y deck edges (y = +/- 1.78)
    main_deck_xs = [-6.45, -5.65, -4.85, -4.05, -3.25, -2.45, -1.65, -0.85, -0.05, 0.75, 1.55]
    for idx, dx in enumerate(main_deck_xs):
        t = 0.94 - (idx / (len(main_deck_xs) - 1)) * 0.78
        mast_pt = knuckle.lerp(apex, t)
        for side in (-1.0, 1.0):
            p_mast = (mast_pt.x, side * 0.18, mast_pt.z)
            p_deck = (dx, side * 1.78, 0.14)
            b.cable(p_mast, p_deck, radius=0.028, color=CABLE_STEEL, mat_index=0)
            b.box(0.16, 0.12, 0.10, dx, side * 1.78, 0.09, ICE_WHITE, mat_index=0, jitter=False)

    # Backstay cables anchoring upper mast to rear (+X) deck
    back_deck_xs = [6.72, 6.22, 5.72, 5.22]
    for idx, dx in enumerate(back_deck_xs):
        t = 0.94 - idx * 0.15
        mast_pt = knuckle.lerp(apex, t)
        for side in (-1.0, 1.0):
            p_mast = (mast_pt.x, side * 0.18, mast_pt.z)
            p_deck = (dx, side * 1.78, 0.14)
            b.cable(p_mast, p_deck, radius=0.030, color=CABLE_STEEL, mat_index=0)
            b.box(0.16, 0.12, 0.10, dx, side * 1.78, 0.09, ICE_WHITE, mat_index=0, jitter=False)

    return b.finish()


# Clear default scene
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)

mat_steel = make_vc_material('Rotterdam_Steel', roughness=0.38, metallic=0.55)
mat_asphalt = make_vc_material('Rotterdam_Asphalt', roughness=0.90, metallic=0.0)
materials = [mat_steel, mat_asphalt]

specs = {
    'ERASMUS_BRIDGE': {'cols': 7, 'rows': 2, 'fn': build_erasmus_bridge},
}

built = []
manifest = {'landmarks': []}
for name, info in specs.items():
    obj, tris = info['fn'](materials)
    obj.location = (0.0, 0.0, 0.0)
    obj.select_set(True)
    bbox_z = max(v.co.z for v in obj.data.vertices)
    built.append(obj)
    manifest['landmarks'].append({
        'name': name,
        'triangles': tris,
        'cols': info['cols'],
        'rows': info['rows'],
        'height': round(bbox_z, 2),
    })

for obj in built:
    separate_coplanar_faces(obj)
bpy.context.view_layer.objects.active = built[0]
glb_dir = ROOT / 'public' / 'models' / 'landmarks'
glb_dir.mkdir(parents=True, exist_ok=True)
target = glb_dir / 'rotterdam_landmarks.glb'
bpy.ops.export_scene.gltf(filepath=str(target), export_format='GLB', use_selection=True, export_apply=True)

# Preview scene
bpy.ops.mesh.primitive_plane_add(size=100, location=(0, 0, -0.03))
ground = bpy.context.object
floor = bpy.data.materials.new('Preview_Ground')
floor.diffuse_color = (0.08, 0.12, 0.15, 1)
ground.data.materials.append(floor)

scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 24
scene.cycles.use_denoising = True
scene.render.resolution_x = 1500
scene.render.resolution_y = 1100
scene.render.resolution_percentage = 100
scene.world.color = (0.22, 0.25, 0.32)

for pos, power, size in [((-14, -18, 28), 7000, 14), ((18, -6, 20), 3800, 12), ((0, 20, 22), 4500, 12)]:
    bpy.ops.object.light_add(type='AREA', location=pos)
    lamp = bpy.context.object
    lamp.data.energy = power
    lamp.data.shape = 'DISK'
    lamp.data.size = size
    lamp.rotation_euler = (Vector((0, 0, 3)) - lamp.location).to_track_quat('-Z', 'Y').to_euler()

bpy.ops.object.camera_add(location=(16, -24, 18))
camera = bpy.context.object
camera.rotation_euler = (Vector((0.0, 0.0, 4.2)) - camera.location).to_track_quat('-Z', 'Y').to_euler()
camera.data.type = 'ORTHO'
camera.data.ortho_scale = 20
scene.camera = camera
scene.view_settings.view_transform = 'AgX'
scene.render.filepath = str(OUT / 'rotterdam_landmarks_preview.png')

bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'rotterdam_landmarks.blend'))
bpy.ops.render.render(write_still=True)
(OUT / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
print('ROTTERDAM_LANDMARKS_COMPLETE', json.dumps(manifest))
