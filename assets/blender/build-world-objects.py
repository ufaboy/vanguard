"""Build and export the reusable World 3D objects pack (GLB, blend, preview, manifest).

Usage:
  blender --background --factory-startup --python assets/blender/build-world-objects.py -- <absolute assets/blender/world_objects>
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


def make_vc_material(name, roughness=0.55, metallic=0.2):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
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


def make_emissive_material(name, color_rgba, strength=2.2):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    mat.use_backface_culling = True
    nodes = mat.node_tree.nodes
    shader = nodes.get('Principled BSDF')
    shader.inputs['Base Color'].default_value = color_rgba
    shader.inputs['Roughness'].default_value = 0.2
    if 'Emission Color' in shader.inputs:
        shader.inputs['Emission Color'].default_value = color_rgba
    if 'Emission Strength' in shader.inputs:
        shader.inputs['Emission Strength'].default_value = strength
    return mat


class WorldObjectBuilder:
    """Helper around bmesh for building clean, watertight, vertex-colored world objects."""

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

    def box(self, w, d, h, x=0.0, y=0.0, z=0.0, color=0xB8D8EA, mat_index=0, yaw=0.0, pitch=0.0, jitter=True):
        """Create a box centered at (x, y) with base at z and height h."""
        ret = bmesh.ops.create_cube(self.bm, size=1.0)
        verts = ret['verts']
        m = (
            Matrix.Translation((x, y, z + h * 0.5))
            @ Matrix.Rotation(yaw, 4, 'Z')
            @ Matrix.Rotation(pitch, 4, 'Y')
            @ Matrix.Diagonal((w, d, h, 1.0))
        )
        bmesh.ops.transform(self.bm, matrix=m, verts=verts)
        faces = list({f for v in verts for f in v.link_faces})
        self._tag_faces(faces, color, mat_index, jitter)

    def box_centered(self, w, d, h, x=0.0, y=0.0, z=0.0, color=0xB8D8EA, mat_index=0, rx=0.0, ry=0.0, rz=0.0, jitter=True):
        """Create a box centered at (x, y, z)."""
        ret = bmesh.ops.create_cube(self.bm, size=1.0)
        verts = ret['verts']
        m = (
            Matrix.Translation((x, y, z))
            @ Matrix.Rotation(rz, 4, 'Z')
            @ Matrix.Rotation(ry, 4, 'Y')
            @ Matrix.Rotation(rx, 4, 'X')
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

    def cone_or_cyl(self, r_bot, r_top, h, x=0.0, y=0.0, z=0.0, segments=12, color=0xB8D8EA, mat_index=0, jitter=False):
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
        self._tag_faces(faces, color, mat_index, jitter=jitter)

    def ring_wall(self, r_inner, r_outer, h, x=0.0, y=0.0, z=0.0, segments=12, color=0xC6BFA8, mat_index=0):
        """Create a closed hollow ring wall (e.g. fountain basin or coping rim)."""
        outer_bot, outer_top, inner_bot, inner_top = [], [], [], []
        for i in range(segments):
            ang = (2.0 * math.pi * i) / segments
            ca, sa = math.cos(ang), math.sin(ang)
            outer_bot.append(self.bm.verts.new((x + r_outer * ca, y + r_outer * sa, z)))
            outer_top.append(self.bm.verts.new((x + r_outer * ca, y + r_outer * sa, z + h)))
            inner_bot.append(self.bm.verts.new((x + r_inner * ca, y + r_inner * sa, z)))
            inner_top.append(self.bm.verts.new((x + r_inner * ca, y + r_inner * sa, z + h)))
        faces = []
        for i in range(segments):
            j = (i + 1) % segments
            faces.append(self.bm.faces.new([outer_bot[i], outer_bot[j], outer_top[j], outer_top[i]]))
            faces.append(self.bm.faces.new([inner_top[i], inner_top[j], inner_bot[j], inner_bot[i]]))
            faces.append(self.bm.faces.new([outer_top[i], outer_top[j], inner_top[j], inner_top[i]]))
            faces.append(self.bm.faces.new([inner_bot[i], inner_bot[j], outer_bot[j], outer_bot[i]]))
        self._tag_faces(faces, color, mat_index, jitter=False)

    def parabolic_dish(self, radius, depth, thickness, segments=14, x=0.0, y=0.0, z=0.0, tilt_x=0.0, front_color=0xE5E7EB, back_color=0x3A434D, mat_index=1):
        """Create a watertight concave parabolic dish facing -Y (rotated by tilt_x around X)."""
        m = Matrix.Translation((x, y, z)) @ Matrix.Rotation(tilt_x, 4, 'X')
        rings_r = [radius * 0.45, radius * 0.80, radius]
        front_c = self.bm.verts.new(m @ Vector((0.0, 0.0, 0.0)))
        back_c = self.bm.verts.new(m @ Vector((0.0, thickness, 0.0)))
        front_rings = []
        back_rings = []
        for r in rings_r:
            y_off = -depth * ((r / radius) ** 2)
            fr, br = [], []
            for i in range(segments):
                ang = (2.0 * math.pi * i) / segments
                px = r * math.cos(ang)
                pz = r * math.sin(ang)
                fr.append(self.bm.verts.new(m @ Vector((px, y_off, pz))))
                br.append(self.bm.verts.new(m @ Vector((px, y_off + thickness, pz))))
            front_rings.append(fr)
            back_rings.append(br)

        front_faces = []
        back_faces = []
        for i in range(segments):
            j = (i + 1) % segments
            front_faces.append(self.bm.faces.new([front_c, front_rings[0][i], front_rings[0][j]]))
            back_faces.append(self.bm.faces.new([back_c, back_rings[0][j], back_rings[0][i]]))
            for ri in range(len(rings_r) - 1):
                front_faces.append(self.bm.faces.new([front_rings[ri][i], front_rings[ri + 1][i], front_rings[ri + 1][j], front_rings[ri][j]]))
                back_faces.append(self.bm.faces.new([back_rings[ri][j], back_rings[ri + 1][j], back_rings[ri + 1][i], back_rings[ri][i]]))
            back_faces.append(self.bm.faces.new([front_rings[-1][i], back_rings[-1][i], back_rings[-1][j], front_rings[-1][j]]))

        self._tag_faces(front_faces, front_color, mat_index, jitter=False)
        self._tag_faces(back_faces, back_color, mat_index, jitter=False)

    def finish(self, parent=None, location=(0.0, 0.0, 0.0)):
        bmesh.ops.recalc_face_normals(self.bm, faces=self.bm.faces)
        bmesh.ops.triangulate(self.bm, faces=self.bm.faces[:])
        tris = len(self.bm.faces)
        mesh = bpy.data.meshes.new(self.name + '_Mesh')
        self.bm.to_mesh(mesh)
        self.bm.free()
        for mat in self.materials:
            mesh.materials.append(mat)
        mesh.update()
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.scene.collection.objects.link(obj)
        obj.location = location
        if parent is not None:
            obj.parent = parent
        return obj, tris


MAT_STONE = 0
MAT_STEEL = 1
MAT_BEACON_RED = 2
MAT_BEACON_WARM = 3

CRANE_ORANGE = 0xD84A24
CRANE_ORANGE_DARK = 0xB33B1A
DARK_STEEL = 0x3A434D
MID_STEEL = 0x56626E
LIGHT_STEEL = 0x94A3B8
CAB_GLASS = 0x253848
CONCRETE = 0x8A8E92
DARK_CONCRETE = 0x5E6268
STONE_LIGHT = 0xC6BFA8
STONE_DARK = 0x7A7466
BRICK_RED = 0x9E4234
WHITE_PAINT = 0xE5E7EB
RED_STRIPE = 0xC83228
TIMBER = 0x6E4B32
SAIL_CANVAS = 0xDDD6C4
WATER_BLUE = 0x2E7CA8
GOLD_TIP = 0xD9A434


def build_port_crane(materials):
    """Ship-to-shore gantry crane (3x1 cells: legs at x=-2 and x=+2, middle x=0 drivable)."""
    b = WorldObjectBuilder('port_crane', materials)
    for sx in (-2.0, 2.0):
        b.box(0.85, 1.45, 0.28, sx, 0.0, 0.0, DARK_STEEL, MAT_STEEL)
        for sy in (-0.52, 0.52):
            b.box(0.45, 0.24, 0.18, sx, sy, 0.26, MID_STEEL, MAT_STEEL)
        for sy in (-0.55, 0.55):
            b.strut_box((sx, sy, 0.35), (sx * 0.85, sy * 0.72, 4.6), 0.26, 0.24, 0.22, 0.20, CRANE_ORANGE, MAT_STEEL)
        b.strut_box((sx, -0.48, 2.2), (sx, 0.48, 2.2), 0.16, 0.16, 0.16, 0.16, CRANE_ORANGE_DARK, MAT_STEEL)

    b.box(4.1, 1.1, 0.55, 0.0, 0.0, 4.5, CRANE_ORANGE, MAT_STEEL)
    b.box(4.2, 0.32, 0.42, 0.0, 0.0, 5.05, MID_STEEL, MAT_STEEL)

    for sx in (-1.55, 1.55):
        b.strut_box((sx, -0.35, 5.05), (sx * 0.78, 0.0, 10.1), 0.22, 0.22, 0.18, 0.18, CRANE_ORANGE, MAT_STEEL)
        b.strut_box((sx, 0.35, 5.05), (sx * 0.78, 0.0, 10.1), 0.20, 0.20, 0.18, 0.18, CRANE_ORANGE_DARK, MAT_STEEL)
    b.box(2.7, 0.30, 0.28, 0.0, 0.0, 9.95, CRANE_ORANGE, MAT_STEEL)

    for sx in (-0.85, 0.85):
        b.box(0.24, 6.2, 0.34, sx, -1.2, 5.45, CRANE_ORANGE, MAT_STEEL)
        b.cable((sx * 1.35, 0.0, 10.05), (sx, -4.1, 5.75), radius=0.032, color=LIGHT_STEEL, mat_index=MAT_STEEL)
        b.cable((sx * 1.35, 0.0, 10.05), (sx, -1.8, 5.75), radius=0.028, color=LIGHT_STEEL, mat_index=MAT_STEEL)
        b.cable((sx * 1.35, 0.0, 10.05), (sx, 1.75, 5.75), radius=0.032, color=LIGHT_STEEL, mat_index=MAT_STEEL)

    for by in (-4.0, -2.8, -1.6, -0.4, 0.8, 1.7):
        b.box(1.9, 0.14, 0.22, 0.0, by, 5.52, CRANE_ORANGE_DARK, MAT_STEEL)

    b.box(1.7, 1.3, 1.1, 0.0, 1.15, 5.8, DARK_STEEL, MAT_STEEL)
    b.box(0.75, 0.85, 0.72, 0.45, -1.35, 4.65, WHITE_PAINT, MAT_STEEL)
    b.box(0.68, 0.16, 0.44, 0.45, -1.72, 4.78, CAB_GLASS, MAT_STEEL)

    b.box(1.4, 0.9, 0.26, 0.0, -2.9, 5.22, MID_STEEL, MAT_STEEL)
    for sx in (-0.55, 0.55):
        for sy in (-3.15, -2.65):
            b.cable((sx, sy, 5.22), (sx, sy, 3.65), radius=0.02, color=LIGHT_STEEL, mat_index=MAT_STEEL)
    b.box(1.35, 0.72, 0.22, 0.0, -2.9, 3.45, CRANE_ORANGE, MAT_STEEL)

    root, tris = b.finish()
    beacon_b = WorldObjectBuilder('Anim_Beacon_Crane', materials)
    beacon_b.cone_or_cyl(0.11, 0.11, 0.22, 0.0, 0.0, 0.0, segments=8, color=RED_STRIPE, mat_index=MAT_BEACON_RED)
    _, b_tris = beacon_b.finish(parent=root, location=(0.0, 0.0, 10.25))
    return root, tris + b_tris


def build_lighthouse(materials):
    """Coastal lighthouse (1x1 cell) with glowing lantern cupola."""
    b = WorldObjectBuilder('lighthouse', materials)
    b.cone_or_cyl(0.86, 0.76, 0.7, 0.0, 0.0, 0.0, segments=8, color=STONE_DARK, mat_index=MAT_STONE)
    stripes = [
        (0.7, 2.2, 0.68, 0.60, WHITE_PAINT),
        (2.2, 3.7, 0.60, 0.52, RED_STRIPE),
        (3.7, 5.2, 0.52, 0.45, WHITE_PAINT),
        (5.2, 6.7, 0.45, 0.39, RED_STRIPE),
        (6.7, 7.6, 0.39, 0.36, WHITE_PAINT),
    ]
    for z0, z1, r0, r1, col in stripes:
        b.cone_or_cyl(r0, r1, z1 - z0, 0.0, 0.0, z0, segments=12, color=col, mat_index=MAT_STONE)
    b.cone_or_cyl(0.52, 0.52, 0.16, 0.0, 0.0, 7.6, segments=12, color=DARK_STEEL, mat_index=MAT_STEEL)
    b.cone_or_cyl(0.42, 0.04, 0.58, 0.0, 0.0, 8.55, segments=12, color=DARK_STEEL, mat_index=MAT_STEEL)
    b.cone_or_cyl(0.05, 0.02, 0.30, 0.0, 0.0, 9.10, segments=6, color=DARK_STEEL, mat_index=MAT_STEEL)
    b.box(0.65, 0.55, 0.95, 0.45, 0.0, 0.65, WHITE_PAINT, MAT_STONE)
    b.box(0.70, 0.62, 0.18, 0.45, 0.0, 1.60, RED_STRIPE, MAT_STONE)
    root, tris = b.finish()

    lantern_b = WorldObjectBuilder('Anim_Beacon_Lighthouse', materials)
    lantern_b.cone_or_cyl(0.32, 0.32, 0.80, 0.0, 0.0, -0.40, segments=10, color=0xFFE082, mat_index=MAT_BEACON_WARM)
    _, l_tris = lantern_b.finish(parent=root, location=(0.0, 0.0, 8.16))
    return root, tris + l_tris


def build_windmill(materials):
    """European stone windmill (1x1 cell) with spinning sail assembly."""
    b = WorldObjectBuilder('windmill', materials)
    b.cone_or_cyl(0.84, 0.78, 0.55, 0.0, 0.0, 0.0, segments=8, color=STONE_DARK, mat_index=MAT_STONE)
    b.cone_or_cyl(0.75, 0.48, 4.6, 0.0, 0.0, 0.55, segments=10, color=STONE_LIGHT, mat_index=MAT_STONE)
    b.cone_or_cyl(0.56, 0.04, 1.35, 0.0, 0.0, 5.15, segments=10, color=TIMBER, mat_index=MAT_STONE)
    b.box(0.36, 0.18, 0.68, 0.0, -0.72, 0.55, TIMBER, MAT_STONE)
    b.box(0.22, 0.45, 0.22, 0.0, -0.58, 4.78, TIMBER, MAT_STONE)
    root, tris = b.finish()

    sails_b = WorldObjectBuilder('Anim_SpinZ_Sails', materials)
    sails_b.box_centered(0.24, 0.18, 0.24, 0.0, 0.0, 0.0, DARK_STEEL, MAT_STEEL)
    for angle in (0.0, math.pi * 0.5, math.pi, math.pi * 1.5):
        ret = bmesh.ops.create_cube(sails_b.bm, size=1.0)
        verts = ret['verts']
        m = Matrix.Rotation(angle, 4, 'Y') @ Matrix.Translation((1.15, 0.0, 0.0)) @ Matrix.Diagonal((2.2, 0.08, 0.10, 1.0))
        bmesh.ops.transform(sails_b.bm, matrix=m, verts=verts)
        sails_b._tag_faces(list({f for v in verts for f in v.link_faces}), TIMBER, MAT_STONE)

        ret2 = bmesh.ops.create_cube(sails_b.bm, size=1.0)
        verts2 = ret2['verts']
        m2 = Matrix.Rotation(angle, 4, 'Y') @ Matrix.Translation((1.35, -0.02, 0.22)) @ Matrix.Diagonal((1.65, 0.04, 0.42, 1.0))
        bmesh.ops.transform(sails_b.bm, matrix=m2, verts=verts2)
        sails_b._tag_faces(list({f for v in verts2 for f in v.link_faces}), SAIL_CANVAS, MAT_STONE)

    _, s_tris = sails_b.finish(parent=root, location=(0.0, -0.82, 4.90))
    return root, tris + s_tris


def build_field_radar(materials):
    """Tactical field radar tower (1x1 cell) with lattice mast, catwalk, and curved parabolic dish."""
    b = WorldObjectBuilder('field_radar', materials)
    # Concrete foundation pad
    b.box(1.58, 1.58, 0.24, 0.0, 0.0, 0.0, DARK_CONCRETE, MAT_STONE)
    # Olive-drab equipment shelter with recessed door, vents, and roof AC unit
    b.box(1.18, 0.98, 1.18, 0.0, 0.06, 0.24, 0x4E5947, MAT_STEEL)
    b.box(0.42, 0.06, 0.88, -0.22, -0.44, 0.30, 0x384134, MAT_STEEL)
    b.box(0.32, 0.06, 0.42, 0.28, -0.44, 0.72, DARK_STEEL, MAT_STEEL)
    b.box(0.48, 0.38, 0.22, -0.28, 0.22, 1.42, MID_STEEL, MAT_STEEL)

    # 4-leg cross-braced steel lattice mast (z=1.42..4.35)
    z_levels = [1.42, 2.38, 3.36, 4.35]
    half_w = [0.44, 0.38, 0.32, 0.27]
    for idx in range(len(z_levels) - 1):
        z0, z1 = z_levels[idx], z_levels[idx + 1]
        w0, w1 = half_w[idx], half_w[idx + 1]
        for sx in (-1, 1):
            for sy in (-1, 1):
                b.strut_box((sx * w0, sy * w0, z0), (sx * w1, sy * w1, z1), 0.10, 0.10, 0.09, 0.09, MID_STEEL, MAT_STEEL)
        # Horizontal frame & diagonal X-braces on all 4 faces
        for s in (-1, 1):
            b.strut_box((-w1, s * w1, z1), (w1, s * w1, z1), 0.07, 0.07, 0.07, 0.07, MID_STEEL, MAT_STEEL)
            b.strut_box((s * w1, -w1, z1), (s * w1, w1, z1), 0.07, 0.07, 0.07, 0.07, MID_STEEL, MAT_STEEL)
            b.cable((-w0, s * w0, z0), (w1, s * w1, z1), radius=0.025, color=LIGHT_STEEL, mat_index=MAT_STEEL)
            b.cable((w0, s * w0, z0), (-w1, s * w1, z1), radius=0.025, color=LIGHT_STEEL, mat_index=MAT_STEEL)
            b.cable((s * w0, -w0, z0), (s * w1, w1, z1), radius=0.025, color=LIGHT_STEEL, mat_index=MAT_STEEL)
            b.cable((s * w0, w0, z0), (s * w1, -w1, z1), radius=0.025, color=LIGHT_STEEL, mat_index=MAT_STEEL)

    # Side access ladder up the mast
    for sx in (-0.14, 0.14):
        b.cable((sx, -0.46, 0.24), (sx, -0.34, 4.35), radius=0.022, color=DARK_STEEL, mat_index=MAT_STEEL)

    # Top observation platform & perimeter safety railings
    b.box(0.92, 0.92, 0.14, 0.0, 0.0, 4.35, DARK_STEEL, MAT_STEEL)
    for rx, ry in ((-0.42, -0.42), (0.42, -0.42), (0.42, 0.42), (-0.42, 0.42)):
        b.box(0.05, 0.05, 0.42, rx, ry, 4.49, LIGHT_STEEL, MAT_STEEL)
    b.box(0.88, 0.04, 0.04, 0.0, -0.42, 4.86, LIGHT_STEEL, MAT_STEEL)
    b.box(0.88, 0.04, 0.04, 0.0, 0.42, 4.86, LIGHT_STEEL, MAT_STEEL)
    b.box(0.04, 0.88, 0.04, -0.42, 0.0, 4.86, LIGHT_STEEL, MAT_STEEL)
    b.box(0.04, 0.88, 0.04, 0.42, 0.0, 4.86, LIGHT_STEEL, MAT_STEEL)

    # Corner lightning / beacon mast attached cleanly to platform corner
    b.cone_or_cyl(0.04, 0.03, 1.35, 0.40, 0.40, 4.49, segments=6, color=MID_STEEL, mat_index=MAT_STEEL)
    root, tris = b.finish()

    # Rotating parabolic radar dish & tripod feed-horn
    dish_b = WorldObjectBuilder('Anim_SpinY_Dish', materials)
    dish_b.cone_or_cyl(0.18, 0.16, 0.45, 0.0, 0.0, 0.0, segments=10, color=DARK_STEEL, mat_index=MAT_STEEL)
    dish_b.box_centered(0.32, 0.34, 0.26, 0.0, 0.02, 0.56, MID_STEEL, MAT_STEEL)
    dish_b.parabolic_dish(0.84, 0.26, 0.07, segments=14, x=0.0, y=-0.16, z=0.82, tilt_x=0.28, front_color=WHITE_PAINT, back_color=DARK_STEEL, mat_index=MAT_STEEL)
    # 3-strut feed-horn tripod converging to receiver pod in front of dish
    dish_m = Matrix.Translation((0.0, -0.16, 0.82)) @ Matrix.Rotation(0.28, 4, 'X')
    feed_tip = dish_m @ Vector((0.0, -0.76, 0.0))
    for ang in (math.pi * 0.5, math.pi * 1.17, math.pi * 1.83):
        rim_pt = dish_m @ Vector((0.68 * math.cos(ang), -0.18, 0.68 * math.sin(ang)))
        dish_b.cable(rim_pt, feed_tip, radius=0.022, color=DARK_STEEL, mat_index=MAT_STEEL)
    dish_b.box_centered(0.14, 0.18, 0.14, feed_tip.x, feed_tip.y, feed_tip.z, CRANE_ORANGE, MAT_STEEL)
    _, d_tris = dish_b.finish(parent=root, location=(0.0, 0.0, 4.49))

    # Red aviation beacon seated directly on top of the corner pole
    beacon_b = WorldObjectBuilder('Anim_Beacon_Radar', materials)
    beacon_b.cone_or_cyl(0.07, 0.06, 0.14, 0.0, 0.0, 0.0, segments=8, color=RED_STRIPE, mat_index=MAT_BEACON_RED)
    _, b_tris = beacon_b.finish(parent=root, location=(0.40, 0.40, 5.84))
    return root, tris + d_tris + b_tris


def build_smokestack(materials):
    """Industrial factory chimney (1x1 cell) with red/white warning bands."""
    b = WorldObjectBuilder('smokestack', materials)
    b.box(1.55, 1.55, 0.55, 0.0, 0.0, 0.0, DARK_CONCRETE, MAT_STONE)
    b.cone_or_cyl(0.68, 0.56, 2.2, 0.0, 0.0, 0.55, segments=12, color=BRICK_RED, mat_index=MAT_STONE)
    b.cone_or_cyl(0.56, 0.42, 3.8, 0.0, 0.0, 2.75, segments=12, color=CONCRETE, mat_index=MAT_STONE)
    b.cone_or_cyl(0.42, 0.37, 1.0, 0.0, 0.0, 6.55, segments=12, color=RED_STRIPE, mat_index=MAT_STONE)
    b.cone_or_cyl(0.37, 0.33, 1.0, 0.0, 0.0, 7.55, segments=12, color=WHITE_PAINT, mat_index=MAT_STONE)
    b.cone_or_cyl(0.33, 0.30, 0.9, 0.0, 0.0, 8.55, segments=12, color=RED_STRIPE, mat_index=MAT_STONE)
    b.cone_or_cyl(0.36, 0.36, 0.18, 0.0, 0.0, 9.40, segments=12, color=DARK_STEEL, mat_index=MAT_STEEL)
    root, tris = b.finish()

    beacon_b = WorldObjectBuilder('Anim_Beacon_Stack', materials)
    beacon_b.cone_or_cyl(0.09, 0.09, 0.18, 0.0, 0.0, 0.0, segments=6, color=RED_STRIPE, mat_index=MAT_BEACON_RED)
    _, b_tris = beacon_b.finish(parent=root, location=(0.32, 0.0, 9.58))
    return root, tris + b_tris


def build_pumpjack(materials):
    """Oil pumpjack (2x1 cells) with steel skid, wellhead, counterweight cranks, and curved horsehead."""
    b = WorldObjectBuilder('pumpjack', materials)
    # Concrete pad & twin steel I-beam skid rails
    b.box(3.5, 1.45, 0.20, 0.0, 0.0, 0.0, CONCRETE, MAT_STONE)
    for sy in (-0.42, 0.42):
        b.box(3.2, 0.16, 0.14, 0.0, sy, 0.20, DARK_STEEL, MAT_STEEL)
    b.box(0.24, 1.0, 0.12, -1.28, 0.0, 0.20, DARK_STEEL, MAT_STEEL)

    # Wellhead assembly at x=-1.28 + T-valve manifold + vertical polished rod
    b.cone_or_cyl(0.16, 0.14, 0.62, -1.28, 0.0, 0.32, segments=10, color=RED_STRIPE, mat_index=MAT_STEEL)
    b.box(0.46, 0.18, 0.16, -1.35, 0.0, 0.68, DARK_STEEL, MAT_STEEL)
    b.cable((-1.48, 0.0, 0.68), (-1.48, 0.0, 0.28), radius=0.045, color=MID_STEEL, mat_index=MAT_STEEL)
    b.cable((-1.28, 0.0, 0.94), (-1.28, 0.0, 2.15), radius=0.032, color=LIGHT_STEEL, mat_index=MAT_STEEL)

    # Cross-braced Samson post A-frame (apex at x=-0.05, z=2.55)
    for sy in (-0.38, 0.38):
        b.strut_box((-0.56, sy, 0.34), (-0.05, sy * 0.45, 2.55), 0.14, 0.14, 0.11, 0.11, MID_STEEL, MAT_STEEL)
        b.strut_box((0.44, sy, 0.34), (-0.05, sy * 0.45, 2.55), 0.14, 0.14, 0.11, 0.11, MID_STEEL, MAT_STEEL)
        b.strut_box((-0.34, sy * 0.78, 1.35), (0.24, sy * 0.78, 1.35), 0.08, 0.08, 0.08, 0.08, DARK_STEEL, MAT_STEEL)
    b.strut_box((-0.05, -0.22, 2.55), (-0.05, 0.22, 2.55), 0.24, 0.24, 0.24, 0.24, DARK_STEEL, MAT_STEEL)
    b.box(0.32, 0.44, 0.22, -0.05, 0.0, 2.48, DARK_STEEL, MAT_STEEL)

    # Rear gearbox, electric motor & counterweight crank discs
    b.box(0.62, 0.68, 0.74, 0.98, 0.0, 0.34, DARK_STEEL, MAT_STEEL)
    b.cone_or_cyl(0.22, 0.22, 0.48, 1.36, 0.0, 0.42, segments=10, color=0x3A6B4C, mat_index=MAT_STEEL)
    for sy in (-0.42, 0.42):
        # Crank arm + counterweight fan
        b.box(0.72, 0.10, 0.24, 1.08, sy, 0.88, CRANE_ORANGE_DARK, MAT_STEEL, pitch=0.35)
        b.box(0.36, 0.14, 0.44, 1.28, sy, 0.66, DARK_STEEL, MAT_STEEL, pitch=0.35)
        # Pitman rod connecting crank up toward rear of walking beam
        b.cable((1.12, sy * 0.92, 1.05), (1.02, sy * 0.55, 2.58), radius=0.042, color=MID_STEEL, mat_index=MAT_STEEL)
    root, tris = b.finish()

    # Rocking I-beam walking beam + curved crescent horsehead pivoted at (-0.05, 0.0, 2.66)
    beam_b = WorldObjectBuilder('Anim_RockZ_Beam', materials)
    beam_b.box_centered(2.38, 0.22, 0.26, 0.0, 0.0, 0.0, CRANE_ORANGE, MAT_STEEL)
    beam_b.box_centered(2.42, 0.30, 0.06, 0.0, 0.0, 0.14, CRANE_ORANGE_DARK, MAT_STEEL)
    beam_b.box_centered(2.42, 0.30, 0.06, 0.0, 0.0, -0.14, CRANE_ORANGE_DARK, MAT_STEEL)
    # Rear equalizer crossbar
    beam_b.box_centered(0.22, 0.56, 0.18, 1.08, 0.0, -0.06, DARK_STEEL, MAT_STEEL)
    # Curved crescent horsehead at -X end
    arc_pts = [(-1.12, 0.46), (-1.28, 0.30), (-1.36, 0.04), (-1.32, -0.24), (-1.18, -0.46)]
    for i in range(len(arc_pts) - 1):
        x0, z0 = arc_pts[i]
        x1, z1 = arc_pts[i + 1]
        beam_b.strut_box((x0, 0.0, z0), (x1, 0.0, z1), 0.14, 0.28, 0.14, 0.28, DARK_STEEL, MAT_STEEL)
    beam_b.strut_box((-1.08, 0.0, 0.08), (-1.28, 0.0, 0.30), 0.10, 0.20, 0.10, 0.20, CRANE_ORANGE_DARK, MAT_STEEL)
    beam_b.strut_box((-1.08, 0.0, -0.08), (-1.22, 0.0, -0.34), 0.10, 0.20, 0.10, 0.20, CRANE_ORANGE_DARK, MAT_STEEL)
    # Twin bridle cables hanging down from horsehead
    for sy in (-0.09, 0.09):
        beam_b.cable((-1.24, sy, 0.25), (-1.24, sy, -0.78), radius=0.018, color=LIGHT_STEEL, mat_index=MAT_STEEL)
    _, bm_tris = beam_b.finish(parent=root, location=(-0.05, 0.0, 2.66))
    return root, tris + bm_tris


def build_city_fountain(materials):
    """European plaza fountain (2x2 cells) with hollow stone basin, visible blue water, and arching jets."""
    b = WorldObjectBuilder('city_fountain', materials)
    # Stepped granite base plinth
    b.cone_or_cyl(1.82, 1.78, 0.16, 0.0, 0.0, 0.0, segments=12, color=STONE_DARK, mat_index=MAT_STONE)
    # Hollow 12-sided stone basin wall + coping rim
    b.ring_wall(1.38, 1.62, 0.46, 0.0, 0.0, 0.16, segments=12, color=STONE_LIGHT, mat_index=MAT_STONE)
    b.ring_wall(1.32, 1.68, 0.10, 0.0, 0.0, 0.62, segments=12, color=STONE_LIGHT, mat_index=MAT_STONE)
    # 4 carved corner pedestal blocks around the rim
    for ang in (0.0, math.pi * 0.5, math.pi, math.pi * 1.5):
        b.box(0.28, 0.28, 0.62, 1.52 * math.cos(ang), 1.52 * math.sin(ang), 0.16, STONE_DARK, MAT_STONE, yaw=ang)

    # Visible pool-blue water inside the hollow basin + central foam ring
    b.cone_or_cyl(1.40, 1.40, 0.08, 0.0, 0.0, 0.46, segments=12, color=0x2B8CBE, mat_index=MAT_STEEL)
    b.cone_or_cyl(0.68, 0.68, 0.09, 0.0, 0.0, 0.47, segments=12, color=0x7CC4E8, mat_index=MAT_STEEL)

    # Central pedestal & lower hollow bowl with visible water
    b.cone_or_cyl(0.38, 0.26, 0.78, 0.0, 0.0, 0.48, segments=10, color=STONE_LIGHT, mat_index=MAT_STONE)
    b.cone_or_cyl(0.30, 0.86, 0.16, 0.0, 0.0, 1.24, segments=12, color=STONE_LIGHT, mat_index=MAT_STONE)
    b.ring_wall(0.74, 0.88, 0.14, 0.0, 0.0, 1.40, segments=12, color=STONE_LIGHT, mat_index=MAT_STONE)
    b.cone_or_cyl(0.76, 0.76, 0.05, 0.0, 0.0, 1.42, segments=12, color=0x3898CC, mat_index=MAT_STEEL)

    # Upper pedestal & smaller hollow bowl with visible water
    b.cone_or_cyl(0.24, 0.18, 0.56, 0.0, 0.0, 1.44, segments=10, color=STONE_LIGHT, mat_index=MAT_STONE)
    b.cone_or_cyl(0.20, 0.50, 0.12, 0.0, 0.0, 1.98, segments=10, color=STONE_LIGHT, mat_index=MAT_STONE)
    b.ring_wall(0.40, 0.50, 0.10, 0.0, 0.0, 2.10, segments=10, color=STONE_LIGHT, mat_index=MAT_STONE)
    b.cone_or_cyl(0.42, 0.42, 0.04, 0.0, 0.0, 2.12, segments=10, color=0x5AB2DE, mat_index=MAT_STEEL)

    # Classical bronze/gold finial spout
    b.cone_or_cyl(0.14, 0.08, 0.36, 0.0, 0.0, 2.14, segments=8, color=GOLD_TIP, mat_index=MAT_STEEL)
    b.cone_or_cyl(0.08, 0.02, 0.22, 0.0, 0.0, 2.50, segments=8, color=GOLD_TIP, mat_index=MAT_STEEL)

    # 4 arching light-blue water jets from top spout into bowls & main basin
    for ang in (math.pi * 0.25, math.pi * 0.75, math.pi * 1.25, math.pi * 1.75):
        ca, sa = math.cos(ang), math.sin(ang)
        p0 = (0.06 * ca, 0.06 * sa, 2.66)
        p1 = (0.28 * ca, 0.28 * sa, 2.74)
        p2 = (0.64 * ca, 0.64 * sa, 2.18)
        p3 = (1.02 * ca, 1.02 * sa, 0.54)
        b.cable(p0, p1, radius=0.024, color=0x9CE0FA, mat_index=MAT_STEEL)
        b.cable(p1, p2, radius=0.024, color=0x9CE0FA, mat_index=MAT_STEEL)
        b.cable(p2, p3, radius=0.022, color=0x8AD4F2, mat_index=MAT_STEEL)
    return b.finish()


def build_obelisk_monument(materials):
    """Granite obelisk monument (1x1 cell) with gilded tip."""
    b = WorldObjectBuilder('obelisk_monument', materials)
    b.box(1.55, 1.55, 0.30, 0.0, 0.0, 0.0, STONE_DARK, MAT_STONE)
    b.box(1.22, 1.22, 0.34, 0.0, 0.0, 0.30, STONE_DARK, MAT_STONE)
    b.box(0.86, 0.86, 0.85, 0.0, 0.0, 0.64, STONE_LIGHT, MAT_STONE)
    b.box(0.92, 0.92, 0.12, 0.0, 0.0, 1.49, 0x5B4A36, MAT_STEEL)
    b.strut_box((0.0, 0.0, 1.61), (0.0, 0.0, 6.05), 0.56, 0.56, 0.34, 0.34, STONE_LIGHT, MAT_STONE)
    b.cone_or_cyl(0.24, 0.01, 0.62, 0.0, 0.0, 6.05, segments=4, color=GOLD_TIP, mat_index=MAT_STEEL)
    return b.finish()


bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)

mat_stone = make_vc_material('World_Stone', roughness=0.78, metallic=0.05)
mat_steel = make_vc_material('World_Steel', roughness=0.38, metallic=0.55)
mat_beacon_red = make_emissive_material('World_Beacon_Red', (1.0, 0.20, 0.08, 1.0), strength=2.6)
mat_beacon_warm = make_emissive_material('World_Beacon_Warm', (1.0, 0.82, 0.36, 1.0), strength=2.4)
materials = [mat_stone, mat_steel, mat_beacon_red, mat_beacon_warm]

specs = {
    'port_crane': {'cols': 3, 'rows': 1, 'fn': build_port_crane},
    'lighthouse': {'cols': 1, 'rows': 1, 'fn': build_lighthouse},
    'windmill': {'cols': 1, 'rows': 1, 'fn': build_windmill},
    'field_radar': {'cols': 1, 'rows': 1, 'fn': build_field_radar},
    'smokestack': {'cols': 1, 'rows': 1, 'fn': build_smokestack},
    'pumpjack': {'cols': 2, 'rows': 1, 'fn': build_pumpjack},
    'city_fountain': {'cols': 2, 'rows': 2, 'fn': build_city_fountain},
    'obelisk_monument': {'cols': 1, 'rows': 1, 'fn': build_obelisk_monument},
}

built = []
all_mesh_objs = []
manifest = {'world_objects': []}
for name, info in specs.items():
    obj, tris = info['fn'](materials)
    obj.location = (0.0, 0.0, 0.0)
    built.append(obj)
    all_mesh_objs.append(obj)
    for ch in obj.children:
        all_mesh_objs.append(ch)
    max_z = max((obj.matrix_world @ v.co).z for v in obj.data.vertices)
    for ch in obj.children:
        bpy.context.view_layer.update()
        max_z = max(max_z, max((ch.matrix_world @ v.co).z for v in ch.data.vertices))
    manifest['world_objects'].append({
        'name': name,
        'triangles': tris,
        'cols': info['cols'],
        'rows': info['rows'],
        'height': round(max_z, 2),
    })

for o in all_mesh_objs:
    separate_coplanar_faces(o)
    o.select_set(True)

bpy.context.view_layer.objects.active = built[0]
glb_dir = ROOT / 'public' / 'models' / 'terrain'
glb_dir.mkdir(parents=True, exist_ok=True)
target = glb_dir / 'world_objects.glb'
bpy.ops.export_scene.gltf(filepath=str(target), export_format='GLB', use_selection=True, export_apply=True)

offsets = [
    (-10, -4), (-4, -4), (1, -4), (6, -4),
    (-10, 4), (-4, 4), (2, 4), (8, 4),
]
for obj, (ox, oy) in zip(built, offsets):
    obj.location = (ox, oy, 0.0)

bpy.ops.mesh.primitive_plane_add(size=100, location=(0, 0, -0.03))
ground = bpy.context.object
floor = bpy.data.materials.new('Preview_Ground')
floor.diffuse_color = (0.08, 0.12, 0.15, 1)
ground.data.materials.append(floor)

scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 16
scene.cycles.use_denoising = True
scene.render.resolution_x = 1400
scene.render.resolution_y = 900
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
camera.rotation_euler = (Vector((0.0, 0.0, 3.5)) - camera.location).to_track_quat('-Z', 'Y').to_euler()
camera.data.type = 'ORTHO'
camera.data.ortho_scale = 24
scene.camera = camera
scene.view_settings.view_transform = 'AgX'
scene.render.filepath = str(OUT / 'world_objects_preview.png')

bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'world_objects.blend'))
bpy.ops.render.render(write_still=True)
(OUT / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
print('WORLD_OBJECTS_COMPLETE', json.dumps(manifest))
