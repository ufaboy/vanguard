"""Build and export the Barcelona 3D landmark pack (GLB, blend, preview, manifest).

Usage:
  blender --background --factory-startup --python assets/blender/build-barcelona-landmarks.py -- <absolute assets/blender/landmarks_barcelona>
"""
import json
import math
from pathlib import Path
import sys

import bpy
import bmesh
from mathutils import Matrix, Vector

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


def make_vc_material(name, roughness=0.86, metallic=0.0):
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
        return 0.94 + ((self.part_idx * 37) % 13) / 100.0

    def _tag_faces(self, faces, color_hex, mat_index=0, jitter=True):
        col = hex_color(color_hex, self._next_scale(jitter))
        for f in faces:
            f.material_index = mat_index
            for loop in f.loops:
                loop[self.color_layer] = col

    def box(self, w, d, h, x=0.0, y=0.0, z=0.0, color=0xD6B489, mat_index=0, yaw=0.0, jitter=True):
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

    def tapered_box(self, w0, d0, w1, d1, h, x=0.0, y=0.0, z=0.0, color=0xD6B489, mat_index=0, yaw=0.0, jitter=True):
        """Frustum/battered box with base (w0, d0) at z and top (w1, d1) at z+h."""
        hw0, hd0 = w0 * 0.5, d0 * 0.5
        hw1, hd1 = w1 * 0.5, d1 * 0.5
        pts = [
            (-hw0, -hd0, 0.0), (hw0, -hd0, 0.0), (hw0, hd0, 0.0), (-hw0, hd0, 0.0),
            (-hw1, -hd1, h), (hw1, -hd1, h), (hw1, hd1, h), (-hw1, hd1, h),
        ]
        m = Matrix.Translation((x, y, z)) @ Matrix.Rotation(yaw, 4, 'Z')
        vs = [self.bm.verts.new(m @ Vector(p)) for p in pts]
        quads = [
            (0, 3, 2, 1), (4, 5, 6, 7),
            (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7),
        ]
        faces = [self.bm.faces.new([vs[i] for i in q]) for q in quads]
        self._tag_faces(faces, color, mat_index, jitter)

    def prism_poly(self, pts_2d, h, z=0.0, color=0xD6B489, mat_index=0, jitter=True):
        """Extrude a 2D CCW polygon vertically from z to z+h."""
        n = len(pts_2d)
        bot = [self.bm.verts.new((px, py, z)) for px, py in pts_2d]
        top = [self.bm.verts.new((px, py, z + h)) for px, py in pts_2d]
        faces = [
            self.bm.faces.new(list(reversed(bot))),
            self.bm.faces.new(top),
        ]
        for i in range(n):
            j = (i + 1) % n
            faces.append(self.bm.faces.new([bot[i], bot[j], top[j], top[i]]))
        self._tag_faces(faces, color, mat_index, jitter)

    def battered_poly(self, pts_bot, pts_top, z=0.0, h=1.0, color=0xD6B489, mat_index=0, jitter=True):
        """Loft between two matching 2D CCW polygons at z and z+h."""
        n = len(pts_bot)
        bot = [self.bm.verts.new((px, py, z)) for px, py in pts_bot]
        top = [self.bm.verts.new((px, py, z + h)) for px, py in pts_top]
        faces = [
            self.bm.faces.new(list(reversed(bot))),
            self.bm.faces.new(top),
        ]
        for i in range(n):
            j = (i + 1) % n
            faces.append(self.bm.faces.new([bot[i], bot[j], top[j], top[i]]))
        self._tag_faces(faces, color, mat_index, jitter)

    def cone_or_cyl(self, r_bot, r_top, h, x=0.0, y=0.0, z=0.0, segments=12, color=0xD6B489, mat_index=0, yaw=0.0, pitch=0.0, jitter=True):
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
        m = Matrix.Translation((x, y, z + h * 0.5)) @ Matrix.Rotation(yaw, 4, 'Z') @ Matrix.Rotation(pitch, 4, 'X')
        bmesh.ops.transform(self.bm, matrix=m, verts=verts)
        faces = list({f for v in verts for f in v.link_faces})
        self._tag_faces(faces, color, mat_index, jitter)

    def spire_parabolic(self, r_base, r_tip, h, x=0.0, y=0.0, z=0.0, steps=6, segments=8,
                        color=0xD6B489, ring_color=0xB68B5A, finial_color=0xE8CE9B, mat_index=0, finial_mat=2):
        """Build a Gaudi-style parabolic tapering spire with stone louver rings and pinnacle."""
        rings = []
        for s in range(steps + 1):
            t = s / steps
            # Parabolic taper: fuller in middle, tapering sharply at top
            r = r_tip + (r_base - r_tip) * ((1.0 - t) ** 0.72)
            rz = z + h * t
            ring = []
            for k in range(segments):
                ang = (2.0 * math.pi * k) / segments + (math.pi / segments)
                ring.append(self.bm.verts.new((x + math.cos(ang) * r, y + math.sin(ang) * r, rz)))
            rings.append(ring)

        # Bottom & top caps
        bot_face = self.bm.faces.new(list(reversed(rings[0])))
        top_face = self.bm.faces.new(rings[-1])
        self._tag_faces([bot_face, top_face], color, mat_index)

        for s in range(steps):
            band_faces = []
            for k in range(segments):
                nk = (k + 1) % segments
                band_faces.append(self.bm.faces.new([rings[s][k], rings[s][nk], rings[s + 1][nk], rings[s + 1][k]]))
            c = ring_color if (s % 2 == 1) else color
            self._tag_faces(band_faces, c, mat_index)

        # Sculpted pinnacle orb/crocket + cross/star finial
        pinnacle_z = z + h
        self.cone_or_cyl(r_tip * 1.45, r_tip * 0.75, r_tip * 2.2, x, y, pinnacle_z, segments=segments,
                         color=finial_color, mat_index=finial_mat)
        self.cone_or_cyl(r_tip * 1.15, 0.02, r_tip * 2.8, x, y, pinnacle_z + r_tip * 2.2, segments=segments,
                         color=finial_color, mat_index=finial_mat)

    def gable(self, w, d, h, x=0.0, y=0.0, z=0.0, color=0xC8A070, mat_index=0, yaw=0.0):
        """Triangular pitched gable prism along local Y (depth d), width w, peak height h."""
        hw, hd = w * 0.5, d * 0.5
        pts = [
            (-hw, -hd, 0.0), (hw, -hd, 0.0), (0.0, -hd, h),
            (-hw, hd, 0.0), (hw, hd, 0.0), (0.0, hd, h),
        ]
        m = Matrix.Translation((x, y, z)) @ Matrix.Rotation(yaw, 4, 'Z')
        vs = [self.bm.verts.new(m @ Vector(p)) for p in pts]
        faces = [
            self.bm.faces.new([vs[0], vs[1], vs[2]]),
            self.bm.faces.new([vs[4], vs[3], vs[5]]),
            self.bm.faces.new([vs[0], vs[3], vs[4], vs[1]]),
            self.bm.faces.new([vs[1], vs[4], vs[5], vs[2]]),
            self.bm.faces.new([vs[3], vs[0], vs[2], vs[5]]),
        ]
        self._tag_faces(faces, color, mat_index)

    def sphere(self, r, x=0.0, y=0.0, z=0.0, u_seg=12, v_seg=8, color=0xC99E48, mat_index=2):
        ret = bmesh.ops.create_uvsphere(self.bm, u_segments=u_seg, v_segments=v_seg, radius=r)
        verts = ret['verts']
        bmesh.ops.transform(self.bm, matrix=Matrix.Translation((x, y, z)), verts=verts)
        faces = list({f for v in verts for f in v.link_faces})
        self._tag_faces(faces, color, mat_index)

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


def build_sagrada_familia(mats):
    """4x4 cells = 8.0 x 8.0 footprint, height ~13.0."""
    b = LandmarkBuilder('SAGRADA_FAMILIA', mats)
    SAND = 0xD6B489
    OCHRE = 0xC69C6A
    DARK_OCHRE = 0xA87E52
    RECESS = 0x4A3A2E
    GLASS = 0x6D8FA8
    GOLD = 0xE5C67E

    # Stepped cruciform plinth (inside 8.0 x 8.0)
    b.box(4.6, 7.6, 0.35, 0, 0, 0.0, DARK_OCHRE)
    b.box(7.6, 4.2, 0.35, 0, 0, 0.0, DARK_OCHRE)
    b.box(4.2, 7.2, 0.25, 0, 0, 0.35, OCHRE)
    b.box(7.2, 3.8, 0.25, 0, 0, 0.35, OCHRE)

    # Main Nave (N-S) & Transept (E-W)
    b.box(3.1, 6.4, 4.2, 0, 0, 0.6, SAND)
    b.box(6.4, 2.7, 4.0, 0, 0, 0.6, SAND)
    # Nave & transept pitched roofs
    b.gable(3.1, 6.2, 0.9, 0, 0, 4.8, OCHRE)
    b.gable(2.7, 6.2, 0.85, 0, 0, 4.6, OCHRE, yaw=math.pi * 0.5)

    # Apse at North (+Y)
    b.cone_or_cyl(1.65, 1.65, 3.9, 0, 2.85, 0.6, segments=8, color=OCHRE)
    b.cone_or_cyl(1.75, 0.3, 1.1, 0, 2.85, 4.5, segments=8, color=DARK_OCHRE)

    # Side buttresses & stained-glass lancets along Nave
    for sy in (-1.9, -1.1, 1.1, 1.9):
        for sx in (-1.65, 1.65):
            b.box(0.32, 0.42, 3.8, sx, sy, 0.6, OCHRE)
            b.cone_or_cyl(0.18, 0.04, 0.65, sx, sy, 4.4, segments=6, color=GOLD, mat_index=2)
    for sx in (-2.5, -1.9, 1.9, 2.5):
        for sy in (-1.42, 1.42):
            b.box(0.36, 0.28, 3.5, sx, sy, 0.6, OCHRE)
            b.box(0.22, 0.08, 1.6, sx + 0.3 * (-1 if sx > 0 else 1), sy, 2.0, GLASS)

    # Nativity Facade (South, y = -3.2) - 3 ornate portals + gables
    b.box(3.8, 0.85, 4.3, 0, -3.15, 0.6, OCHRE)
    for px, pw, ph in ((-1.15, 0.72, 2.1), (0.0, 1.05, 2.8), (1.15, 0.72, 2.1)):
        b.box(pw, 0.22, ph, px, -3.52, 0.6, RECESS)
        b.gable(pw + 0.28, 0.35, ph * 0.65, px, -3.48, 0.6 + ph, SAND)

    # Passion Facade (North, y = +3.1) - angled colonnade portico
    b.box(3.7, 0.8, 4.1, 0, 3.05, 0.6, OCHRE)
    for px in (-1.35, -0.45, 0.45, 1.35):
        b.tapered_box(0.28, 0.32, 0.20, 0.24, 3.6, px, 3.45, 0.6, DARK_OCHRE)
    b.box(1.1, 0.2, 2.4, 0, 3.40, 0.6, RECESS)

    # 4 Front Nativity Spires (heights ~9.4 - 10.6)
    front_spires = [(-1.55, -3.15, 4.6, 5.0), (-0.55, -3.15, 4.8, 5.8), (0.55, -3.15, 4.8, 5.8), (1.55, -3.15, 4.6, 5.0)]
    for sx, sy, base_h, spire_h in front_spires:
        b.box(0.68, 0.68, base_h - 0.6, sx, sy, 0.6, OCHRE)
        b.spire_parabolic(0.38, 0.11, spire_h - 0.6, sx, sy, base_h, steps=6, segments=8,
                          color=SAND, ring_color=DARK_OCHRE, finial_color=GOLD)

    # 4 Back Passion Spires (heights ~9.1 - 10.3)
    back_spires = [(-1.45, 3.0, 4.5, 4.7), (-0.52, 3.0, 4.7, 5.6), (0.52, 3.0, 4.7, 5.6), (1.45, 3.0, 4.5, 4.7)]
    for sx, sy, base_h, spire_h in back_spires:
        b.box(0.64, 0.64, base_h - 0.6, sx, sy, 0.6, OCHRE)
        b.spire_parabolic(0.36, 0.11, spire_h - 0.6, sx, sy, base_h, steps=6, segments=8,
                          color=SAND, ring_color=DARK_OCHRE, finial_color=GOLD)

    # 4 Evangelist Towers around Crossing
    for ex, ey in ((-1.05, -0.95), (1.05, -0.95), (-1.05, 0.95), (1.05, 0.95)):
        b.cone_or_cyl(0.45, 0.38, 3.4, ex, ey, 4.6, segments=8, color=OCHRE)
        b.spire_parabolic(0.36, 0.10, 2.1, ex, ey, 8.0, steps=4, segments=8,
                          color=SAND, ring_color=DARK_OCHRE, finial_color=GOLD)

    # Central Crossing Tower of Jesus Christ (reaches ~13.0)
    b.cone_or_cyl(1.35, 1.15, 2.8, 0, 0, 4.8, segments=8, color=OCHRE)
    b.cone_or_cyl(1.10, 0.92, 1.4, 0, 0, 7.6, segments=8, color=SAND)
    b.spire_parabolic(0.86, 0.18, 3.1, 0, 0, 9.0, steps=6, segments=8,
                      color=SAND, ring_color=DARK_OCHRE, finial_color=GOLD)
    # 4-armed cross finial at apex (~12.4 - 13.0)
    b.box(0.14, 0.14, 0.72, 0, 0, 12.28, GOLD, mat_index=2)
    b.box(0.56, 0.14, 0.14, 0, 0, 12.56, GOLD, mat_index=2)
    b.box(0.14, 0.56, 0.14, 0, 0, 12.56, GOLD, mat_index=2)

    return b.finish()


def build_barcelona_cathedral(mats):
    """3x2 cells = 6.0 x 4.0 footprint, height ~9.5."""
    b = LandmarkBuilder('BARCELONA_CATHEDRAL', mats)
    LIME = 0xCBBBA0
    STONE = 0xB3A085
    DARK = 0x8F7D65
    ROOF = 0x7A5C46
    RECESS = 0x3D332C
    GLASS = 0x6A869E
    GOLD = 0xDEC48C

    # Plinth
    b.box(5.7, 3.7, 0.35, 0, 0, 0.0, DARK)

    # Main Nave & Side Aisles
    b.box(4.8, 2.5, 3.2, 0, 0.25, 0.35, STONE)
    b.box(3.2, 2.7, 4.2, 0, 0.25, 0.35, LIME)
    # Pitched nave roof
    b.gable(3.2, 2.7, 0.95, 0, 0.25, 4.55, ROOF, yaw=math.pi * 0.5)

    # Polygonal East/North Apse & Cloister wing
    b.cone_or_cyl(1.15, 1.15, 3.4, 2.25, 0.25, 0.35, segments=8, color=STONE)
    b.cone_or_cyl(1.22, 0.2, 0.9, 2.25, 0.25, 3.75, segments=8, color=ROOF)

    # Rhythmic Gothic buttresses & pointed windows along South & North
    for bx in (-1.6, -0.8, 0.0, 0.8, 1.6):
        b.box(0.28, 0.35, 3.3, bx, 1.55, 0.35, DARK)
        b.cone_or_cyl(0.14, 0.02, 0.55, bx, 1.55, 3.65, segments=4, color=LIME)

    # South (-Y) Gothic Facade
    b.box(3.8, 0.55, 4.35, 0, -1.25, 0.35, LIME)
    # Central pointed portal + archivolts + gable
    b.box(1.1, 0.22, 1.95, 0, -1.50, 0.35, RECESS)
    b.gable(1.45, 0.35, 1.15, 0, -1.45, 2.30, LIME)
    # Rose window (vertical disc facing South -Y)
    b.cone_or_cyl(0.46, 0.46, 0.16, 0, -1.52, 3.35, segments=16, color=GLASS, pitch=math.pi * 0.5)
    # Facade central gable
    b.gable(2.6, 0.45, 1.5, 0, -1.30, 4.70, LIME)

    # Twin Octagonal Bell Towers flanking the facade
    for tx in (-1.85, 1.85):
        b.box(0.95, 0.95, 3.4, tx, -1.20, 0.35, STONE)
        b.cone_or_cyl(0.48, 0.46, 2.2, tx, -1.20, 3.75, segments=8, color=LIME)
        b.cone_or_cyl(0.44, 0.05, 1.35, tx, -1.20, 5.95, segments=8, color=DARK)
        b.cone_or_cyl(0.06, 0.02, 0.4, tx, -1.20, 7.30, segments=6, color=GOLD, mat_index=2)

    # Central Openwork Spire (Cimborio) reaching ~9.5
    b.cone_or_cyl(0.88, 0.82, 1.8, 0, -0.25, 4.6, segments=8, color=LIME)
    b.cone_or_cyl(0.68, 0.60, 1.0, 0, -0.25, 6.4, segments=8, color=STONE)
    b.spire_parabolic(0.54, 0.06, 1.85, 0, -0.25, 7.4, steps=5, segments=8,
                      color=LIME, ring_color=DARK, finial_color=GOLD)
    b.box(0.09, 0.09, 0.38, 0, -0.25, 9.15, GOLD, mat_index=2)

    return b.finish()


def build_montjuic_castle(mats):
    """5x3 cells = 10.0 x 6.0 footprint, height ~6.0."""
    b = LandmarkBuilder('MONTJUIC_CASTLE', mats)
    OCHER = 0xC6AD86
    STONE = 0xB0966F
    DARK = 0x7D6B54
    ROOF = 0x9C523B
    COURTYARD = 0xA89B82
    GOLD = 0xDEC48C

    # Outer star-fort glacis / moat embankment (inside 10.0 x 6.0)
    outer_pts = [
        (-4.75, -2.65), (-2.2, -2.25), (0.0, -2.75), (2.2, -2.25), (4.75, -2.65),
        (4.15, 0.0), (4.75, 2.65), (2.2, 2.20), (0.0, 2.45), (-2.2, 2.20), (-4.75, 2.65), (-4.15, 0.0),
    ]
    inner_glacis = [(x * 0.94, y * 0.93) for x, y in outer_pts]
    b.battered_poly(outer_pts, inner_glacis, z=0.0, h=0.65, color=DARK)

    # Main star-fort perimeter wall (battered stone curtain + bastions)
    wall_top = [(x * 0.89, y * 0.88) for x, y in outer_pts]
    b.battered_poly(inner_glacis, wall_top, z=0.65, h=1.85, color=OCHER)

    # Crenellated parapet rim & recessed parade courtyard
    b.prism_poly([(x * 0.78, y * 0.76) for x, y in outer_pts], h=0.2, z=2.32, color=COURTYARD)
    # Courtyard fountain / plinth at center
    b.cone_or_cyl(0.45, 0.38, 0.35, 0.0, -0.1, 2.52, segments=8, color=STONE)

    # 4 Corner Bastion Platforms + Sentry Bartizans
    for bx, by in ((-3.55, -1.85), (3.55, -1.85), (-3.55, 1.85), (3.55, 1.85)):
        b.box(1.15, 1.15, 0.35, bx, by, 2.48, STONE, yaw=math.pi * 0.25)
        b.cone_or_cyl(0.24, 0.24, 0.75, bx * 1.12, by * 1.12, 2.48, segments=8, color=OCHER)
        b.cone_or_cyl(0.28, 0.02, 0.45, bx * 1.12, by * 1.12, 3.23, segments=8, color=ROOF)

    # South Gatehouse / Hornwork
    b.box(1.4, 0.75, 1.6, 0.0, -2.05, 1.25, STONE)
    b.box(0.55, 0.25, 0.95, 0.0, -2.38, 0.95, DARK)

    # Inner Keep / Barracks Wing (North & West courtyard)
    b.box(4.6, 1.25, 1.45, -0.35, 0.95, 2.52, OCHER)
    b.gable(1.32, 4.65, 0.58, -0.35, 0.95, 3.97, ROOF, yaw=math.pi * 0.5)
    b.box(1.3, 2.2, 1.35, -2.15, -0.2, 2.52, STONE)
    b.gable(1.35, 2.25, 0.52, -2.15, -0.2, 3.87, ROOF)

    # Coastal Watchtower (East-North-East keep tower, reaches ~6.0)
    b.box(1.35, 1.35, 2.55, 2.35, 0.65, 2.52, OCHER)
    b.box(1.52, 1.52, 0.32, 2.35, 0.65, 5.07, DARK)
    b.box(0.95, 0.95, 0.35, 2.35, 0.65, 5.39, STONE)
    b.cone_or_cyl(0.04, 0.02, 0.42, 2.35, 0.65, 5.74, segments=6, color=GOLD, mat_index=2)

    return b.finish()


def build_columbus_monument(mats):
    """2x2 cells = 4.0 x 4.0 footprint, height ~11.0."""
    b = LandmarkBuilder('COLUMBUS_MONUMENT', mats)
    STONE = 0xB8A892
    DARK_STONE = 0x8F806C
    BRONZE = 0x4E6458
    DARK_BRONZE = 0x3A4B42
    GOLD = 0xC99E48

    # Stepped octagonal stone plinth (inside 4.0 x 4.0)
    b.cone_or_cyl(1.85, 1.80, 0.28, 0, 0, 0.0, segments=8, color=DARK_STONE)
    b.cone_or_cyl(1.62, 1.58, 0.28, 0, 0, 0.28, segments=8, color=STONE)
    b.cone_or_cyl(1.38, 1.34, 0.24, 0, 0, 0.56, segments=8, color=DARK_STONE)

    # 4 Diagonal Lion / Relief Buttress Pedestals
    for i in range(4):
        ang = math.pi * 0.25 + i * math.pi * 0.5
        bx, by = math.cos(ang) * 1.18, math.sin(ang) * 1.18
        b.box(0.46, 0.72, 0.95, bx, by, 0.56, STONE, yaw=ang + math.pi * 0.5)
        # Stylized bronze lion on pedestal
        b.box(0.24, 0.48, 0.34, bx * 1.05, by * 1.05, 1.51, BRONZE, mat_index=1, yaw=ang + math.pi * 0.5)
        b.box(0.20, 0.20, 0.24, bx * 1.18, by * 1.18, 1.78, BRONZE, mat_index=1, yaw=ang + math.pi * 0.5)

    # Main Octagonal Stone Pedestal Drum
    b.cone_or_cyl(1.02, 0.88, 1.65, 0, 0, 0.80, segments=8, color=STONE)
    b.cone_or_cyl(0.95, 0.95, 0.26, 0, 0, 2.45, segments=8, color=DARK_STONE)
    b.cone_or_cyl(0.76, 0.68, 0.48, 0, 0, 2.71, segments=8, color=BRONZE, mat_index=1)

    # Fluted Bronze-Green Corinthian Column (z = 3.19 to 8.75)
    b.cone_or_cyl(0.62, 0.50, 0.35, 0, 0, 3.19, segments=12, color=DARK_BRONZE, mat_index=1)
    b.cone_or_cyl(0.42, 0.34, 5.20, 0, 0, 3.54, segments=12, color=BRONZE, mat_index=1)
    # Fluting ribs around column shaft
    for k in range(8):
        ang = k * math.pi * 0.25
        b.box(0.07, 0.07, 5.05, math.cos(ang) * 0.38, math.sin(ang) * 0.38, 3.62, DARK_BRONZE, mat_index=1, yaw=ang)

    # Ornate Corinthian Capital & Viewing Gallery
    b.cone_or_cyl(0.35, 0.62, 0.68, 0, 0, 8.74, segments=12, color=BRONZE, mat_index=1)
    b.cone_or_cyl(0.72, 0.72, 0.22, 0, 0, 9.42, segments=8, color=GOLD, mat_index=2)

    # Crowned Turret, Golden Orb & Columbus Statue (reaches ~11.0)
    b.cone_or_cyl(0.42, 0.38, 0.36, 0, 0, 9.64, segments=8, color=BRONZE, mat_index=1)
    b.sphere(0.30, 0, 0, 10.22, u_seg=12, v_seg=8, color=GOLD, mat_index=2)
    # Columbus figure & pointing arm
    b.cone_or_cyl(0.14, 0.11, 0.44, 0, 0, 10.48, segments=8, color=GOLD, mat_index=2)
    b.sphere(0.08, 0, 0, 10.94, u_seg=8, v_seg=6, color=GOLD, mat_index=2)
    b.box(0.28, 0.06, 0.06, 0.16, -0.06, 10.82, GOLD, mat_index=2, yaw=-0.4)

    return b.finish()


def build_w_hotel_barcelona(mats):
    """3x2 cells = 6.0 x 4.0 footprint, height ~11.0 (Ricardo Bofill 'La Vela')."""
    b = LandmarkBuilder('W_HOTEL_BARCELONA', mats)
    PODIUM_DARK = 0xC8C3B9
    PODIUM_LIGHT = 0xE6E4DE
    STEEL_TRIM = 0xDCE3E8
    LOBBY_GLASS = 0x3E5D72
    GLASS_LIGHT = 0xB4D3E6
    GLASS_MID = 0x97BDD6
    GLASS_DEEP = 0x7BA4C0
    GOLD = 0xE2C478

    # Stepped Port Vell seaside podium (inside 6.0 x 4.0)
    b.box(5.80, 3.80, 0.42, 0.0, 0.0, 0.0, PODIUM_DARK, mat_index=0)
    b.box(5.30, 3.30, 0.40, 0.0, 0.0, 0.42, PODIUM_LIGHT, mat_index=0)

    # Glazed ground-floor lobby atrium + projecting entrance canopy (-Y)
    b.box(4.75, 2.75, 0.52, 0.0, 0.0, 0.82, LOBBY_GLASS, mat_index=3)
    b.box(2.35, 0.78, 0.14, -0.35, -1.62, 1.24, STEEL_TRIM, mat_index=0)
    for px in (-1.30, 0.60):
        b.cone_or_cyl(0.06, 0.06, 0.44, px, -1.88, 0.82, segments=8, color=STEEL_TRIM, mat_index=0)

    # Low seaside terrace wing on +X side balancing the asymmetric sail
    b.box(2.05, 2.30, 0.90, 1.45, 0.05, 0.82, PODIUM_LIGHT, mat_index=0)
    b.box(2.12, 2.36, 0.28, 1.45, 0.05, 1.15, GLASS_DEEP, mat_index=3)
    b.box(1.90, 2.15, 0.12, 1.45, 0.05, 1.72, PODIUM_DARK, mat_index=0)

    # Asymmetric billowing sail tower ("La Vela") from z = 0.85 to z = 10.75
    z_start = 0.85
    z_end = 10.75
    steps = 14

    def sail_slice(t):
        x_left = -2.35 - 0.12 * math.sin(t * math.pi) + 0.65 * (t ** 2.4)
        x_right = 2.35 - 3.60 * (t ** 0.78) - 0.14 * math.sin(t * math.pi)
        w = max(0.36, x_right - x_left)
        xc = 0.5 * (x_left + x_right)
        hy = 0.76 - 0.34 * (t ** 1.1)
        # Sleek 8-point lenticular/chamfered blade cross-section
        pts = [
            (x_left, 0.0),
            (x_left + w * 0.16, -hy * 0.82),
            (xc, -hy),
            (x_right - w * 0.16, -hy * 0.82),
            (x_right, 0.0),
            (x_right - w * 0.16, hy * 0.82),
            (xc, hy),
            (x_left + w * 0.16, hy * 0.82),
        ]
        return pts, x_left, x_right, hy

    glass_shades = [GLASS_MID, GLASS_LIGHT, GLASS_DEEP]
    for i in range(steps):
        t0 = i / steps
        t1 = (i + 1) / steps
        z0 = z_start + (z_end - z_start) * t0
        z1 = z_start + (z_end - z_start) * t1
        pts0, xl0, xr0, hy0 = sail_slice(t0)
        pts1, xl1, xr1, hy1 = sail_slice(t1)
        col = glass_shades[i % len(glass_shades)]
        b.battered_poly(pts0, pts1, z=z0, h=(z1 - z0), color=col, mat_index=3, jitter=True)

        # Crisp aluminum horizontal floor-slab spandrel bands every 2 levels
        if i > 0 and i % 2 == 0:
            ring_bot = [(px * 1.015, py * 1.03) for px, py in pts0]
            b.prism_poly(ring_bot, h=0.075, z=z0 - 0.03, color=STEEL_TRIM, mat_index=0, jitter=False)

    # Crown parapet & slim roof mast reaching ~11.1
    top_pts, xl_top, xr_top, hy_top = sail_slice(1.0)
    b.prism_poly(top_pts, h=0.14, z=z_end, color=STEEL_TRIM, mat_index=0, jitter=False)
    mast_x = 0.5 * (xl_top + xr_top)
    b.cone_or_cyl(0.05, 0.015, 0.36, mast_x, 0.0, z_end + 0.14, segments=8, color=GOLD, mat_index=2)

    return b.finish()


# Clear default scene
bpy.ops.object.select_all(action='SELECT')
bpy.ops.object.delete(use_global=False)

mat_stone = make_vc_material('Barcelona_Stone', roughness=0.86, metallic=0.0)
mat_bronze = make_vc_material('Barcelona_Bronze', roughness=0.45, metallic=0.72)
mat_gold = make_vc_material('Barcelona_Gold', roughness=0.32, metallic=0.88)
mat_glass = make_vc_material('Barcelona_Glass', roughness=0.14, metallic=0.82)
materials = [mat_stone, mat_bronze, mat_gold, mat_glass]

specs = {
    'SAGRADA_FAMILIA': {'cols': 4, 'rows': 4, 'fn': build_sagrada_familia},
    'BARCELONA_CATHEDRAL': {'cols': 3, 'rows': 2, 'fn': build_barcelona_cathedral},
    'MONTJUIC_CASTLE': {'cols': 5, 'rows': 3, 'fn': build_montjuic_castle},
    'COLUMBUS_MONUMENT': {'cols': 2, 'rows': 2, 'fn': build_columbus_monument},
    'W_HOTEL_BARCELONA': {'cols': 3, 'rows': 2, 'fn': build_w_hotel_barcelona},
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

bpy.context.view_layer.objects.active = built[0]
glb_dir = ROOT / 'public' / 'models' / 'landmarks'
glb_dir.mkdir(parents=True, exist_ok=True)
target = glb_dir / 'barcelona_landmarks.glb'
bpy.ops.export_scene.gltf(filepath=str(target), export_format='GLB', use_selection=True, export_apply=True)

# Preview layout only (after GLB export so exported roots remain at origin)
built[0].location = (-7.0, 5.0, 0.0)    # SAGRADA_FAMILIA
built[1].location = (6.5, 5.0, 0.0)     # BARCELONA_CATHEDRAL
built[2].location = (-7.0, -5.5, 0.0)   # MONTJUIC_CASTLE
built[3].location = (2.0, -5.5, 0.0)    # COLUMBUS_MONUMENT
built[4].location = (9.5, -5.5, 0.0)    # W_HOTEL_BARCELONA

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

for pos, power, size in [((-14, -18, 28), 7000, 14), ((18, -6, 20), 3800, 12), ((0, 20, 22), 4500, 12)]:
    bpy.ops.object.light_add(type='AREA', location=pos)
    lamp = bpy.context.object
    lamp.data.energy = power
    lamp.data.shape = 'DISK'
    lamp.data.size = size
    lamp.rotation_euler = (Vector((0, 0, 3)) - lamp.location).to_track_quat('-Z', 'Y').to_euler()

bpy.ops.object.camera_add(location=(25, -35, 29))
camera = bpy.context.object
camera.rotation_euler = (Vector((1.0, 0, 4.2)) - camera.location).to_track_quat('-Z', 'Y').to_euler()
camera.data.type = 'ORTHO'
camera.data.ortho_scale = 38
scene.camera = camera
scene.view_settings.view_transform = 'AgX'
scene.render.filepath = str(OUT / 'barcelona_landmarks_preview.png')

bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'barcelona_landmarks.blend'))
bpy.ops.render.render(write_still=True)
(OUT / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
print('BARCELONA_LANDMARKS_COMPLETE', json.dumps(manifest))
