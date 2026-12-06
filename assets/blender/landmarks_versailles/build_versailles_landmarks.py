"""Build the Versailles landmark GLB (palace garden front, Latona and Apollo fountains) for campaign mission 03.

Usage:
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup --python assets/blender/landmarks_versailles/build_versailles_landmarks.py -- <repo>/assets/blender/landmarks_versailles

Coordinates follow public/src/game/terrains/landmarks.js: 1 cell = 2 world units,
+X east, +Y up, +Z south, origin at the footprint centre on the ground.
VERSAILLES_PALACE: 16x3 cells, fully blocked, garden front facing north.
LATONA_FOUNTAIN, APOLLO_FOUNTAIN: 2x2 cells, fully blocked.
"""
import json
import math
from pathlib import Path
import random
import sys

import bpy
import numpy as np
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'common'))
from vertex_ao import GLTF_AO_EXPORT_OPTIONS  # noqa: E402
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
scene.cycles.samples = 32
scene.cycles.use_denoising = True
scene.render.resolution_x = 1600
scene.render.resolution_y = 1000
scene.world.color = (0.06, 0.08, 0.12)
scene.view_settings.view_transform = 'AgX'

# ---------------------------------------------------------------------------
# 4x4 procedural PBR atlas (512 px, 16 tiles of 128 px)
# ---------------------------------------------------------------------------
SANDSTONE = 0      # Saxon sandstone ashlar (warm grey-beige)
SANDSTONE_DARK = 1  # Weathered cornices, plinths, steps
FLUTED = 2         # Fluted Doric column shafts
GRANITE_RED = 3    # Polished red granite (Victory Column base)
PATINA = 4         # Copper patina green (Quadriga)
BRONZE = 5         # Dark bronze relief / horses' tack
GOLD = 6           # Gilding (Victoria, cannon barrels)
MOSAIC = 7         # Colonnade hall mosaic band
CONCRETE = 8       # Barrier concrete
PAVING = 9         # Granite setts
SLATE = 10         # Pavilion roofs
WINDOW = 11        # Lit window
IRON = 12          # Dark wrought iron (railings, lamp posts)
RELIEF = 13        # Frieze metopes / relief panels
TRIGLYPH = 14      # Darker triglyph stone
SANDSTONE_LIGHT = 15  # Fresh restored sandstone

PALETTE = {  # recoloured for Versailles; aliases below name each slot's use
    SANDSTONE: (0.89, 0.85, 0.75),        # LIMESTONE: pale Paris limestone ashlar
    SANDSTONE_DARK: (0.70, 0.66, 0.57),   # LIMESTONE_DARK: cornices, surrounds
    FLUTED: (0.92, 0.89, 0.81),           # COLUMN
    GRANITE_RED: (0.62, 0.30, 0.30),      # MARBLE_RED: Languedoc red marble
    PATINA: (0.33, 0.37, 0.33),           # LEAD: lead statuary, roof leadwork
    BRONZE: (0.28, 0.24, 0.18),
    GOLD: (0.95, 0.76, 0.28),
    MOSAIC: (0.20, 0.32, 0.55),
    CONCRETE: (0.30, 0.52, 0.58),         # WATER: fountain water
    PAVING: (0.62, 0.60, 0.55),
    SLATE: (0.30, 0.35, 0.42),            # blue-grey slate
    WINDOW: (0.30, 0.40, 0.52),           # GLASS: mirrored garden windows
    IRON: (0.16, 0.17, 0.19),
    RELIEF: (0.93, 0.90, 0.82),           # TROPHY: carved trophies and masks
    TRIGLYPH: (0.80, 0.76, 0.66),         # RUSTIC: rusticated ground floor
    SANDSTONE_LIGHT: (0.95, 0.94, 0.91),  # MARBLE: white Carrara marble
}
PBR = {  # roughness, metallic
    SANDSTONE: (0.82, 0.03), SANDSTONE_DARK: (0.86, 0.03), FLUTED: (0.78, 0.03),
    GRANITE_RED: (0.32, 0.08), PATINA: (0.55, 0.55), BRONZE: (0.45, 0.70),
    GOLD: (0.24, 0.92), MOSAIC: (0.30, 0.25), CONCRETE: (0.12, 0.10),
    PAVING: (0.80, 0.04), SLATE: (0.50, 0.25), WINDOW: (0.12, 0.55),
    IRON: (0.50, 0.75), RELIEF: (0.78, 0.03), TRIGLYPH: (0.84, 0.03),
    SANDSTONE_LIGHT: (0.80, 0.03),
}

ATLAS = 512
TILE = 128
rng = np.random.default_rng(20261121)
color = np.zeros((ATLAS, ATLAS, 3), dtype=np.float32)
height = np.full((ATLAS, ATLAS), 0.5, dtype=np.float32)
rough = np.zeros((ATLAS, ATLAS), dtype=np.float32)
metal = np.zeros((ATLAS, ATLAS), dtype=np.float32)
ly, lx = np.mgrid[0:TILE, 0:TILE].astype(np.float32)


def ashlar(course_h, block_w, seed):
    row = (ly // course_h).astype(np.int32)
    ry = ly % course_h
    cx = (lx + (row % 2) * (block_w // 2)) % block_w
    block = ((row * 37 + ((lx + (row % 2) * (block_w // 2)) // block_w).astype(np.int32) * 19 + seed) % 17) / 17.0 - 0.5
    joint = (ry <= 1) | (cx <= 1)
    return block, joint


for tid, (r, g, b) in PALETTE.items():
    ty, tx = divmod(tid, 4)
    base = np.stack([np.full((TILE, TILE), r), np.full((TILE, TILE), g), np.full((TILE, TILE), b)], axis=-1)
    h = np.full((TILE, TILE), 0.5, dtype=np.float32)
    grain = rng.uniform(-0.03, 0.03, (TILE, TILE)).astype(np.float32)
    if tid in (SANDSTONE, SANDSTONE_DARK, SANDSTONE_LIGHT, TRIGLYPH, GRANITE_RED):
        block, joint = ashlar(16, 32 if tid != GRANITE_RED else 42, tid)
        base = base * (1.0 + block[..., None] * 0.09)
        base[joint] *= 0.74
        h = np.where(joint, 0.22, 0.55 + block * 0.1)
        # Sandstone weathering: darker soot streaks running down
        streak = (np.sin(lx * 0.31 + tid) * 0.5 + 0.5) ** 8 * (ly / TILE)
        base = base * (1.0 - streak[..., None] * 0.18)
        if tid == GRANITE_RED:
            fleck = rng.uniform(0, 1, (TILE, TILE)) > 0.93
            base[fleck] *= 0.55
    elif tid == FLUTED:
        flute = np.cos(lx / TILE * math.tau * 8) * 0.5 + 0.5
        base = base * (0.84 + flute[..., None] * 0.2)
        h = 0.3 + flute * 0.5
        drum = (ly % 42) <= 1
        base[drum] *= 0.82
    elif tid in (PATINA, BRONZE):
        blotch = np.sin(lx * 0.11) * np.cos(ly * 0.09) * 0.5 + np.sin((lx + ly) * 0.23) * 0.25
        if tid == PATINA:
            base = base + np.stack([blotch * 0.05, blotch * 0.08, blotch * 0.06], axis=-1)
            dark = (rng.uniform(0, 1, (TILE, TILE)) > 0.985)
            base[dark] = (0.12, 0.16, 0.14)
        else:
            base = base * (1.0 + blotch[..., None] * 0.2)
        h = 0.5 + blotch * 0.2
    elif tid == GOLD:
        sheen = np.sin(lx * 0.07 + ly * 0.05) * 0.5 + 0.5
        base = base * (0.86 + sheen[..., None] * 0.22)
        h = 0.5 + sheen * 0.1
    elif tid == MOSAIC:
        cell = ((lx // 8).astype(np.int32) + (ly // 8).astype(np.int32)) % 4
        tess = np.array([(0.20, 0.32, 0.55), (0.92, 0.74, 0.30), (0.18, 0.26, 0.44), (0.78, 0.66, 0.42)])
        base = tess[cell]
        grout = ((lx % 8) < 1) | ((ly % 8) < 1)
        base[grout] *= 0.45
        h = np.where(grout, 0.3, 0.55)
    elif tid == CONCRETE:
        pores = rng.uniform(0, 1, (TILE, TILE)) > 0.97
        base[pores] *= 0.7
        seam = (lx % 64) < 1
        base[seam] *= 0.72
        h = np.where(seam, 0.3, 0.5)
    elif tid == PAVING:
        block, joint = ashlar(12, 14, 3)
        base = base * (1.0 + block[..., None] * 0.18)
        base[joint] *= 0.6
        h = np.where(joint, 0.2, 0.6)
    elif tid == SLATE:
        rowi = (ly // 10).astype(np.int32)
        cx = (lx + (rowi % 2) * 8) % 16
        joint = ((ly % 10) <= 0) | (cx <= 0)
        base[joint] *= 0.65
        h = np.where(joint, 0.3, 0.55)
    elif tid == WINDOW:
        mull = ((lx % 32) < 3) | ((ly % 42) < 3)
        base[mull] = (0.22, 0.20, 0.18)
        h = np.where(mull, 0.7, 0.4)
    elif tid == IRON:
        base = base * (1.0 + grain[..., None] * 2.0)
    elif tid == RELIEF:
        # Metope / relief panels: raised figures suggested by soft blobs
        fig = (np.sin(lx * 0.18) * np.sin(ly * 0.12)) > 0.35
        frame = (lx < 6) | (lx > TILE - 7) | (ly < 6) | (ly > TILE - 7)
        base[fig] *= 1.06
        base[frame] *= 0.8
        h = np.where(fig, 0.75, np.where(frame, 0.6, 0.4))
    base = np.clip(base * (1.0 + grain[..., None]), 0.0, 1.0)
    rr, mm = PBR[tid]
    ys, xs = ty * TILE, tx * TILE
    color[ys:ys + TILE, xs:xs + TILE] = base
    height[ys:ys + TILE, xs:xs + TILE] = h
    rough[ys:ys + TILE, xs:xs + TILE] = np.clip(rr + grain * 2.0, 0.05, 1.0)
    metal[ys:ys + TILE, xs:xs + TILE] = mm

# Tangent-space normal map from height (wrapped inside each tile)
normal = np.zeros((ATLAS, ATLAS, 3), dtype=np.float32)
for ty in range(4):
    for tx in range(4):
        tile_h = height[ty * TILE:(ty + 1) * TILE, tx * TILE:(tx + 1) * TILE]
        dx = (np.roll(tile_h, -1, axis=1) - np.roll(tile_h, 1, axis=1)) * 2.2
        dy = (np.roll(tile_h, -1, axis=0) - np.roll(tile_h, 1, axis=0)) * 2.2
        n = np.stack([-dx, -dy, np.ones_like(dx)], axis=-1)
        n /= np.linalg.norm(n, axis=-1, keepdims=True)
        normal[ty * TILE:(ty + 1) * TILE, tx * TILE:(tx + 1) * TILE] = n * 0.5 + 0.5


def save_image(name, rgb, filename, data=False):
    img = bpy.data.images.new(name, width=ATLAS, height=ATLAS, is_data=data)
    if data:
        img.colorspace_settings.name = 'Non-Color'
    rgba = np.concatenate([rgb, np.ones((ATLAS, ATLAS, 1), dtype=np.float32)], axis=-1)
    # Blender image rows start at the bottom; tile (0,0) sits bottom-left, matching the UV offsets below.
    img.pixels.foreach_set(rgba.reshape(-1))
    img.filepath_raw = str(OUT / filename)
    img.file_format = 'PNG'
    img.save()
    img.pack()
    return img


atlas = save_image('Versailles_Landmarks_Atlas', color, 'versailles_atlas.png')
norm_img = save_image('Versailles_Landmarks_Normal', normal, 'versailles_normal.png', data=True)
orm = np.stack([np.ones_like(rough), rough, metal], axis=-1)
orm_img = save_image('Versailles_Landmarks_ORM', orm, 'versailles_orm.png', data=True)

material = bpy.data.materials.new('Versailles_Landmarks_Mat')
material.use_backface_culling = True  # closed solids: single-sided in glTF
material.use_nodes = True
nodes = material.node_tree.nodes
links = material.node_tree.links
shader = nodes.get('Principled BSDF')
tex_node = nodes.new('ShaderNodeTexImage')
tex_node.image = atlas
links.new(tex_node.outputs['Color'], shader.inputs['Base Color'])
orm_node = nodes.new('ShaderNodeTexImage')
orm_node.image = orm_img
sep = nodes.new('ShaderNodeSeparateColor')
links.new(orm_node.outputs['Color'], sep.inputs['Color'])
links.new(sep.outputs['Green'], shader.inputs['Roughness'])
links.new(sep.outputs['Blue'], shader.inputs['Metallic'])
nrm_node = nodes.new('ShaderNodeTexImage')
nrm_node.image = norm_img
nrm_map = nodes.new('ShaderNodeNormalMap')
links.new(nrm_node.outputs['Color'], nrm_map.inputs['Color'])
links.new(nrm_map.outputs['Normal'], shader.inputs['Normal'])

# The v4.3.0 monument overhaul (commit b33dc2d3) weathered the stone with a vertex colour per
# tile that brightens with height: linear RGB = base * (1 + k * height in metres). Tiles not
# listed stay white.
TILE_GRADE = {
    'VERSAILLES_PALACE': {
        0: ((0.4862, 0.4326, 0.3429), (0.019, 0.0186, 0.0182)),
        1: ((0.5759, 0.5224, 0.4316), (0.0187, 0.0187, 0.0193)),
        2: ((0.5256, 0.4696, 0.3798), (0.0161, 0.018, 0.0178)),
        13: ((0.4139, 0.3512, 0.2506), (0.0187, 0.0188, 0.0199)),
        14: ((0.5228, 0.4668, 0.377), (0.0179, 0.0201, 0.0199)),
        15: ((0.4565, 0.3977, 0.2989), (0.0158, 0.0182, 0.0242)),
    },
    'LATONA_FOUNTAIN': {
        3: ((0.5212, 0.4994, 0.5), (0.0, 0.0, 0.0)),
        15: ((0.2807, 0.27, 0.2502), (0.1989, 0.178, 0.1608)),
    },
    'APOLLO_FOUNTAIN': {
        15: ((0.16, 0.155, 0.145), (1.9338, 1.8298, 1.8671)),
    },
}


class MeshBuilder:
    """Builds a mesh in game coordinates (X east, Y up, Z south); converts to Blender (x, -z, y)."""

    def __init__(self, name):
        self.name = name
        self.verts = []
        self.faces = []
        self.tiles = []

    def v(self, gx, gy, gz):
        self.verts.append((float(gx), float(-gz), float(gy)))
        return len(self.verts) - 1

    def quad(self, p0, p1, p2, p3, tile):
        self.faces.append((self.v(*p0), self.v(*p1), self.v(*p2), self.v(*p3)))
        self.tiles.append(tile)

    def tri(self, p0, p1, p2, tile):
        self.faces.append((self.v(*p0), self.v(*p1), self.v(*p2)))
        self.tiles.append(tile)

    def box(self, cx, y0, cz, sx, sy, sz, tile, top=None, bottom=False):
        x0, x1 = cx - sx / 2, cx + sx / 2
        z0, z1 = cz - sz / 2, cz + sz / 2
        y1 = y0 + sy
        self.quad((x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1), tile)
        self.quad((x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0), tile)
        self.quad((x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1), tile)
        self.quad((x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0), tile)
        self.quad((x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0), tile if top is None else top)
        if bottom:
            self.quad((x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1), tile)

    def oriented_box(self, cx, cy, cz, sx, sy, sz, yaw, pitch, tile):
        """Box centred at (cx, cy, cz), rotated by pitch (around local X) then yaw (around Y)."""
        hx, hy, hz = sx / 2, sy / 2, sz / 2
        cyw, syw = math.cos(yaw), math.sin(yaw)
        cp, sp = math.cos(pitch), math.sin(pitch)

        def tr(x, y, z):
            y2 = y * cp - z * sp
            z2 = y * sp + z * cp
            x3 = x * cyw + z2 * syw
            z3 = -x * syw + z2 * cyw
            return (cx + x3, cy + y2, cz + z3)

        c = [tr(sx_ * hx, sy_ * hy, sz_ * hz) for sx_, sy_, sz_ in
             [(-1, -1, -1), (1, -1, -1), (1, 1, -1), (-1, 1, -1), (-1, -1, 1), (1, -1, 1), (1, 1, 1), (-1, 1, 1)]]
        self.quad(c[4], c[5], c[6], c[7], tile)
        self.quad(c[1], c[0], c[3], c[2], tile)
        self.quad(c[5], c[1], c[2], c[6], tile)
        self.quad(c[0], c[4], c[7], c[3], tile)
        self.quad(c[7], c[6], c[2], c[3], tile)
        self.quad(c[0], c[1], c[5], c[4], tile)

    def cylinder(self, cx, y0, cz, r0, r1, sy, segs, tile, top=None, cap=True):
        y1 = y0 + sy
        ring0 = [(cx + math.cos(i / segs * math.tau) * r0, y0, cz + math.sin(i / segs * math.tau) * r0) for i in range(segs)]
        ring1 = [(cx + math.cos(i / segs * math.tau) * r1, y1, cz + math.sin(i / segs * math.tau) * r1) for i in range(segs)]
        for i in range(segs):
            j = (i + 1) % segs
            self.quad(ring0[j], ring0[i], ring1[i], ring1[j], tile)
        if cap and r1 > 1e-4:
            for i in range(segs):
                j = (i + 1) % segs
                self.tri(ring1[j], ring1[i], (cx, y1, cz), tile if top is None else top)

    def pediment_x(self, cx, y0, cz, sx, sy, sz, tile, roof):
        """Triangular pediment roof whose ridge runs along Z (gables face north and south)."""
        hx, hz = sx / 2, sz / 2
        sw, se = (cx - hx, y0, cz + hz), (cx + hx, y0, cz + hz)
        nw, ne = (cx - hx, y0, cz - hz), (cx + hx, y0, cz - hz)
        rs, rn = (cx, y0 + sy, cz + hz), (cx, y0 + sy, cz - hz)
        self.quad(se, ne, rn, rs, roof)
        self.quad(nw, sw, rs, rn, roof)
        self.tri(sw, se, rs, tile)
        self.tri(ne, nw, rn, tile)

    def finish(self):
        mesh = bpy.data.meshes.new(f'{self.name}_Mesh')
        mesh.from_pydata(self.verts, [], self.faces)
        mesh.update()
        uv = mesh.uv_layers.new(name='UVMap')
        quad_uv = [(0.06, 0.06), (0.94, 0.06), (0.94, 0.94), (0.06, 0.94)]
        tri_uv = [(0.06, 0.06), (0.94, 0.06), (0.50, 0.94)]
        for poly, tid in zip(mesh.polygons, self.tiles):
            ty, tx = divmod(tid, 4)
            uvs = tri_uv if len(poly.loop_indices) == 3 else quad_uv
            for k, li in enumerate(poly.loop_indices):
                u, w = uvs[k % len(uvs)]
                uv.data[li].uv = (tx * 0.25 + u * 0.25, ty * 0.25 + w * 0.25)
        grade = TILE_GRADE.get(self.name)
        if grade:
            attr = mesh.color_attributes.new(name='Color', type='FLOAT_COLOR', domain='CORNER')
            for poly, tid in zip(mesh.polygons, self.tiles):
                base, k = grade.get(tid, ((1.0, 1.0, 1.0), (0.0, 0.0, 0.0)))
                for li in poly.loop_indices:
                    height = self.verts[mesh.loops[li].vertex_index][2]
                    attr.data[li].color = (*(b * (1.0 + s * height) for b, s in zip(base, k)), 1.0)
        mesh.materials.append(material)
        obj = bpy.data.objects.new(self.name, mesh)
        scene.collection.objects.link(obj)
        obj.data.calc_loop_triangles()
        return obj, len(obj.data.loop_triangles)




# ---------------------------------------------------------------------------
# Versailles tile aliases (the atlas slots above are recoloured for Versailles)
# ---------------------------------------------------------------------------
LIMESTONE = SANDSTONE
LIMESTONE_DARK = SANDSTONE_DARK
COLUMN = FLUTED
MARBLE_RED = GRANITE_RED
LEAD = PATINA
WATER = CONCRETE
GLASS = WINDOW
MARBLE = SANDSTONE_LIGHT
TROPHY = RELIEF
RUSTIC = TRIGLYPH


def arch_window(b, x, y0, z_face, w, h, facing):
    """Tall French window with a stone surround and an arched head on a north (-1) or south (+1) face."""
    zf = z_face + facing * 0.03
    b.box(x, y0 - 0.06, zf, w + 0.18, h + 0.24, 0.05, LIMESTONE_DARK)
    b.box(x, y0, zf + facing * 0.02, w, h, 0.04, GLASS)
    b.box(x, y0 + h + 0.02, zf + facing * 0.03, w * 0.7, 0.12, 0.05, TROPHY)  # keystone mask


def statue(b, x, y, z, tile, scale=1.0):
    """Small standing statue on a plinth (balustrade trophies, garden figures)."""
    b.box(x, y, z, 0.22 * scale, 0.14 * scale, 0.22 * scale, LIMESTONE_DARK)
    b.cylinder(x, y + 0.14 * scale, z, 0.08 * scale, 0.06 * scale, 0.34 * scale, 8, tile)
    b.cylinder(x, y + 0.48 * scale, z, 0.05 * scale, 0.05 * scale, 0.09 * scale, 6, tile)


def vase(b, x, y, z):
    b.cylinder(x, y, z, 0.07, 0.12, 0.14, 8, MARBLE)
    b.cylinder(x, y + 0.14, z, 0.12, 0.05, 0.10, 8, GOLD)


def sea_horse(b, x, z, splay):
    """Gilded horse rearing out of the basin, heading north (-Z)."""
    top = 0.05
    b.oriented_box(x, top + 0.55, z, 0.22, 0.28, 0.72, splay, 0.25, GOLD)
    b.oriented_box(x + math.sin(splay) * -0.34, top + 0.88, z - 0.34, 0.15, 0.40, 0.17, splay, 0.55, GOLD)
    b.oriented_box(x + math.sin(splay) * -0.48, top + 1.10, z - 0.50, 0.12, 0.14, 0.28, splay, -0.25, GOLD)
    for lx, lift in ((-0.07, 0.15), (0.07, 0.05)):
        b.oriented_box(x + lx, top + 0.42 + lift, z - 0.30, 0.07, 0.40, 0.08, splay, 0.7, GOLD)


def build_versailles_palace():
    """VERSAILLES_PALACE: 16x3 cells (32 x 6 units), garden facade facing north (-Z)."""
    b = MeshBuilder('VERSAILLES_PALACE')
    b.box(0, 0.0, 0, 31.8, 0.12, 5.9, LIMESTONE_DARK)                              # terrace plinth
    # Central corps projects toward the gardens; the wings are set back.
    blocks = [(-12.6, 6.6, -2.3), (12.6, 6.6, -2.3), (0, 18.6, -2.9)]
    for cx, width, z_front in blocks:
        depth = 2.9 - z_front
        cz = (z_front + 2.9) / 2
        b.box(cx, 0.12, cz, width, 1.55, depth, RUSTIC)                             # rusticated ground floor
        b.box(cx, 1.67, cz, width, 0.10, depth + 0.08, LIMESTONE_DARK)              # string course
        b.box(cx, 1.77, cz, width, 1.95, depth, LIMESTONE)                          # piano nobile
        b.box(cx, 3.72, cz, width + 0.1, 0.16, depth + 0.14, LIMESTONE_DARK)        # cornice
        b.box(cx, 3.88, cz, width, 0.82, depth, LIMESTONE, top=LEAD)                # attic storey
        b.box(cx, 4.70, cz, width + 0.06, 0.08, depth + 0.06, LIMESTONE_DARK)
        # Balustrade with vases and trophies every 1.2 units along the garden front
        b.box(cx, 4.78, z_front + 0.12, width, 0.30, 0.16, MARBLE)
        count = int(width / 1.2)
        for i in range(count + 1):
            x = cx - width / 2 + 0.3 + i * (width - 0.6) / max(1, count)
            if i % 3 == 0:
                statue(b, x, 5.08, z_front + 0.12, TROPHY)
            else:
                vase(b, x, 5.08, z_front + 0.12)
        # Windows: arched ground-floor doors, tall main-floor windows, small attic lights
        n = int(width / 1.15)
        for i in range(n):
            x = cx - width / 2 + (i + 0.5) * width / n
            arch_window(b, x, 0.35, z_front, 0.52, 1.05, -1)
            arch_window(b, x, 2.05, z_front, 0.56, 1.35, -1)
            b.box(x, 4.08, z_front - 0.03, 0.42, 0.42, 0.04, GLASS)
            arch_window(b, x, 2.05, 2.9, 0.56, 1.35, 1)
        # Low slate roofs over the courtyard-side ranges
        b.box(cx, 4.70, 2.2, width - 0.2, 0.45, 1.2, SLATE)
    # Avant-corps of the central block: paired Ionic columns with statues above
    for x in (-7.2, -2.4, 2.4, 7.2):
        b.box(x, 1.77, -3.0, 2.2, 1.95, 0.20, LIMESTONE)
        for dx in (-0.62, 0.62):
            b.box(x + dx, 1.77, -3.18, 0.30, 0.10, 0.30, LIMESTONE_DARK)
            b.cylinder(x + dx, 1.87, -3.18, 0.13, 0.11, 1.72, 12, COLUMN, cap=False)
            b.box(x + dx, 3.59, -3.18, 0.32, 0.13, 0.32, LIMESTONE_DARK)
            statue(b, x + dx, 5.08, -3.10, MARBLE, 1.25)
    # Courtyard-side pavilions with steep mansard roofs and gilded ridge cresting
    for cx in (-13.5, -6.0, 6.0, 13.5):
        b.box(cx, 0.12, 2.0, 3.2, 4.6, 1.9, LIMESTONE)
        b.pediment_x(cx, 4.72, 2.0, 3.0, 1.10, 1.8, LIMESTONE, SLATE)
        b.box(cx, 5.80, 2.0, 0.08, 0.10, 1.8, GOLD)
    return b.finish()


def build_latona_fountain():
    """LATONA_FOUNTAIN: 2x2 cells (4 x 4 units), tiered marble pyramid in an oval basin."""
    b = MeshBuilder('LATONA_FOUNTAIN')
    b.cylinder(0, 0.0, 0, 1.95, 1.95, 0.30, 28, MARBLE, top=MARBLE)                # basin rim
    b.cylinder(0, 0.30, 0, 1.80, 1.80, 0.02, 28, WATER)                            # water surface
    tiers = [(1.38, 0.30, 0.32, MARBLE_RED), (1.02, 0.62, 0.30, MARBLE), (0.68, 0.92, 0.30, MARBLE_RED), (0.38, 1.22, 0.30, MARBLE)]
    for radius, y, h, tile in tiers:
        b.cylinder(0, y, 0, radius, radius * 0.94, h, 24, tile, top=WATER if tile == MARBLE_RED else MARBLE)
    # Gilded frogs and turtles spitting water around each tier
    for radius, y, count in ((1.62, 0.32, 16), (1.20, 0.62, 12), (0.86, 0.92, 10), (0.53, 1.22, 8)):
        for k in range(count):
            a = k / count * math.tau
            b.box(math.cos(a) * radius, y, math.sin(a) * radius, 0.12, 0.08, 0.12, GOLD)
    # Latona with her children on the summit (white marble)
    b.box(0, 1.52, 0, 0.42, 0.22, 0.42, MARBLE)
    b.cylinder(0, 1.74, 0, 0.16, 0.10, 0.62, 10, MARBLE)
    b.cylinder(0, 2.36, 0, 0.08, 0.07, 0.14, 8, MARBLE)
    b.oriented_box(0.16, 2.12, 0.0, 0.05, 0.36, 0.05, 0, -0.5, MARBLE)              # raised arm
    b.cylinder(-0.16, 1.74, 0.10, 0.07, 0.05, 0.30, 8, MARBLE)
    b.cylinder(0.16, 1.74, 0.10, 0.07, 0.05, 0.30, 8, MARBLE)
    # Water jets (thin pale cylinders) rising from the frogs toward the centre
    for k in range(8):
        a = k / 8 * math.tau
        b.oriented_box(math.cos(a) * 1.2, 0.95, math.sin(a) * 1.2, 0.03, 0.9, 0.03, -a + math.pi / 2, 0.6, WATER)
    return b.finish()


def build_apollo_fountain():
    """APOLLO_FOUNTAIN: 2x2 cells (4 x 4 units); Apollo's gilded chariot rises from the basin, heading north (-Z)."""
    b = MeshBuilder('APOLLO_FOUNTAIN')
    b.box(0, 0.0, 0, 3.96, 0.26, 3.96, MARBLE, top=MARBLE)
    b.box(0, 0.26, 0, 3.70, 0.02, 3.70, WATER)
    # Horses plunging forward out of the water (gilded lead)
    for hx, splay in ((-0.75, -0.18), (-0.25, -0.06), (0.25, 0.06), (0.75, 0.18)):
        sea_horse(b, hx, -0.55, splay)
    # Chariot and Apollo
    b.box(0, 0.28, 0.45, 1.10, 0.52, 0.70, GOLD)
    b.cylinder(-0.62, 0.20, 0.45, 0.34, 0.34, 0.06, 12, GOLD)
    b.cylinder(0.62, 0.20, 0.45, 0.34, 0.34, 0.06, 12, GOLD)
    b.cylinder(0, 0.80, 0.55, 0.17, 0.12, 0.62, 10, GOLD)
    b.cylinder(0, 1.42, 0.55, 0.09, 0.08, 0.14, 8, GOLD)
    b.oriented_box(0.20, 1.30, 0.40, 0.04, 0.50, 0.04, 0, -0.6, GOLD)
    # Tritons blowing conches and dolphins around the chariot
    for x, z in ((-1.35, -0.2), (1.35, -0.2), (-1.1, 1.2), (1.1, 1.2)):
        b.cylinder(x, 0.28, z, 0.14, 0.09, 0.42, 8, LEAD)
        b.oriented_box(x, 0.80, z, 0.05, 0.28, 0.05, 0, 0.8, GOLD)
    # Spray around the group
    for k in range(10):
        a = k / 10 * math.tau
        b.cylinder(math.cos(a) * 1.55, 0.28, math.sin(a) * 1.55, 0.05, 0.01, 0.55, 6, WATER, cap=False)
    return b.finish()


BUILDERS = [build_versailles_palace, build_latona_fountain, build_apollo_fountain]
built, manifest = [], {'landmarks': []}
for fn in BUILDERS:
    obj, tris = fn()
    built.append(obj)
    manifest['landmarks'].append({'name': obj.name, 'triangles': tris})

bpy.ops.object.select_all(action='DESELECT')
for obj in built:
    obj.location = (0, 0, 0)
    separate_coplanar_faces(obj)
    obj.select_set(True)
bpy.context.view_layer.objects.active = built[0]

repo_root = Path(__file__).resolve().parents[3]
glb_dir = repo_root / 'public' / 'models' / 'landmarks'
glb_dir.mkdir(parents=True, exist_ok=True)
bpy.ops.export_scene.gltf(
    filepath=str(glb_dir / 'versailles_landmarks.glb'),
    export_format='GLB',
    use_selection=True,
    export_apply=True,
    **{**GLTF_AO_EXPORT_OPTIONS, 'export_vertex_color_name': 'Color'},
)

# Preview render: palace in front, fountains in the garden north of it
built[0].location = (0, 0, 0)
built[1].location = (-4.5, 8.0, 0)
built[2].location = (4.5, 8.0, 0)
bpy.ops.mesh.primitive_plane_add(size=90, location=(0, 0, -0.01))
ground = bpy.context.object
gmat = bpy.data.materials.new('Preview_Ground')
gmat.use_nodes = True
gmat.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = (0.12, 0.16, 0.10, 1)
ground.data.materials.append(gmat)
for pos, energy, size in [((-14, 20, 24), 5200, 14), ((16, 14, 18), 3000, 12), ((0, -16, 14), 1500, 10)]:
    bpy.ops.object.light_add(type='AREA', location=pos)
    light = bpy.context.object
    light.data.energy = energy
    light.data.size = size
    light.rotation_euler = (Vector((0, 3, 2)) - light.location).to_track_quat('-Z', 'Y').to_euler()
bpy.ops.object.camera_add(location=(14.0, 26.0, 18.0))
cam = bpy.context.object
cam.rotation_euler = (Vector((0.0, 3.5, 2.0)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
cam.data.type = 'ORTHO'
cam.data.ortho_scale = 34.0
scene.camera = cam
scene.render.filepath = str(OUT / 'versailles_landmarks_preview.png')
bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'versailles_landmarks.blend'))
bpy.ops.render.render(write_still=True)

(OUT / 'manifest.json').write_text(json.dumps(manifest, indent=2) + chr(10), encoding='utf-8')
print('VERSAILLES_LANDMARKS_COMPLETE', json.dumps(manifest))
