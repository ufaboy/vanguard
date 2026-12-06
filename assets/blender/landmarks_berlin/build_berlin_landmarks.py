"""Build the Berlin landmark GLB (Brandenburg Gate, Victory Column) for campaign mission 02.

Usage:
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup --python assets/blender/landmarks_berlin/build_berlin_landmarks.py -- <repo>/assets/blender/landmarks_berlin

Coordinates follow public/src/game/terrains/landmarks.js: 1 cell = 2 world units,
+X east, +Y up, +Z south, origin at the footprint centre on the ground.

BRANDENBURG_GATE: 7x2 cells (14 x 4 units). Cells 0, 2, 4 and 6 are blocked
(side pavilions and the two pylon walls); cells 1, 3 and 5 are open passages
(x in [-5,-3], [-1,1], [3,5]) that must stay clear up to the architrave.
VICTORY_COLUMN: 2x2 cells (4 x 4 units), fully blocked.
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

PALETTE = {
    SANDSTONE: (0.76, 0.70, 0.58),
    SANDSTONE_DARK: (0.55, 0.50, 0.42),
    FLUTED: (0.82, 0.77, 0.66),
    GRANITE_RED: (0.50, 0.23, 0.20),
    PATINA: (0.27, 0.46, 0.40),
    BRONZE: (0.23, 0.20, 0.16),
    GOLD: (0.93, 0.73, 0.26),
    MOSAIC: (0.20, 0.32, 0.55),
    CONCRETE: (0.58, 0.58, 0.56),
    PAVING: (0.44, 0.44, 0.46),
    SLATE: (0.24, 0.27, 0.31),
    WINDOW: (0.96, 0.80, 0.46),
    IRON: (0.16, 0.17, 0.19),
    RELIEF: (0.86, 0.81, 0.70),
    TRIGLYPH: (0.62, 0.57, 0.47),
    SANDSTONE_LIGHT: (0.86, 0.80, 0.67),
}
PBR = {  # roughness, metallic
    SANDSTONE: (0.82, 0.03), SANDSTONE_DARK: (0.86, 0.03), FLUTED: (0.78, 0.03),
    GRANITE_RED: (0.32, 0.08), PATINA: (0.55, 0.55), BRONZE: (0.45, 0.70),
    GOLD: (0.24, 0.92), MOSAIC: (0.30, 0.25), CONCRETE: (0.90, 0.02),
    PAVING: (0.80, 0.04), SLATE: (0.50, 0.25), WINDOW: (0.20, 0.10),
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


atlas = save_image('Berlin_Landmarks_Atlas', color, 'berlin_atlas.png')
norm_img = save_image('Berlin_Landmarks_Normal', normal, 'berlin_normal.png', data=True)
orm = np.stack([np.ones_like(rough), rough, metal], axis=-1)
orm_img = save_image('Berlin_Landmarks_ORM', orm, 'berlin_orm.png', data=True)


def srgb_to_linear(c):
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def linear_to_srgb(c):
    return np.where(c <= 0.0031308, c * 12.92, 1.055 * np.power(np.maximum(c, 0.0), 1 / 2.4) - 0.055)


# The v4.3.0 monument overhaul (commit b33dc2d3) weathered the Brandenburg Gate: its own copy
# of the atlas with the stone tiles darkened (linear RGB multipliers per tile)
GATE_DARKEN = {
    SANDSTONE: (0.352, 0.319, 0.268),
    SANDSTONE_DARK: (0.436, 0.408, 0.344),
    FLUTED: (0.331, 0.293, 0.244),
    RELIEF: (0.309, 0.267, 0.227),
    TRIGLYPH: (0.382, 0.366, 0.312),
    SANDSTONE_LIGHT: (0.326, 0.292, 0.255),
}
gate_color = color.copy()
for tid, mul in GATE_DARKEN.items():
    ty, tx = divmod(tid, 4)
    tile = gate_color[ty * TILE:(ty + 1) * TILE, tx * TILE:(tx + 1) * TILE]
    tile[:] = linear_to_srgb(srgb_to_linear(tile) * np.array(mul, dtype=np.float32))
gate_atlas = save_image('Brandenburg_Gate_Atlas', gate_color, 'brandenburg_atlas.png')

# The same overhaul toned the Victory Column down with a vertex colour per tile (linear RGB)
COLUMN_TINT = {
    SANDSTONE: (0.339, 0.339, 0.329),
    SANDSTONE_DARK: (0.42, 0.42, 0.41),
    FLUTED: (0.32, 0.32, 0.31),
    GRANITE_RED: (0.38, 0.361, 0.359),
    MOSAIC: (0.501, 0.501, 0.499),
    PAVING: (0.42, 0.42, 0.421),
}
COLUMN_TINT_DEFAULT = (0.999, 0.999, 1.0)

material = bpy.data.materials.new('Berlin_Landmarks_Mat')
material.use_nodes = True
material.use_backface_culling = True  # closed solids: single-sided in glTF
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

gate_material = material.copy()
gate_material.name = 'Brandenburg_Gate_Mat'
gate_material['brandenburgDarkened'] = True  # glTF extras marker of the weathered atlas
for node in gate_material.node_tree.nodes:
    if node.type == 'TEX_IMAGE' and node.image == atlas:
        node.image = gate_atlas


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

    def finish(self, mat=None, tile_tint=None):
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
        if tile_tint:
            tint, default = tile_tint
            attr = mesh.color_attributes.new(name='Color', type='FLOAT_COLOR', domain='CORNER')
            for poly, tid in zip(mesh.polygons, self.tiles):
                rgb = tint.get(tid, default)
                for li in poly.loop_indices:
                    attr.data[li].color = (*rgb, 1.0)
        mesh.materials.append(mat or material)
        obj = bpy.data.objects.new(self.name, mesh)
        scene.collection.objects.link(obj)
        obj.data.calc_loop_triangles()
        return obj, len(obj.data.loop_triangles)


# ---------------------------------------------------------------------------
# Brandenburg Gate
# ---------------------------------------------------------------------------
def horse(b, x, z, facing_z, splay):
    """Stylised Quadriga horse standing on the attic. Faces +Z (south) when facing_z = 1."""
    top = 6.42
    d = facing_z
    b.oriented_box(x, top + 0.62, z, 0.24, 0.30, 0.78, splay, 0.0, PATINA)          # barrel
    b.oriented_box(x + math.sin(splay) * 0.36 * d, top + 0.92, z + 0.36 * d, 0.16, 0.42, 0.18, splay, -0.55 * d, PATINA)  # neck
    b.oriented_box(x + math.sin(splay) * 0.52 * d, top + 1.12, z + 0.52 * d, 0.13, 0.15, 0.30, splay, 0.25 * d, PATINA)  # head
    for lxo, lzo, lift in ((-0.08, 0.28, 0.12), (0.08, 0.28, 0.0), (-0.08, -0.28, 0.0), (0.08, -0.28, 0.0)):
        # Front legs rear up slightly (the Quadriga horses prance)
        b.oriented_box(x + lxo, top + 0.24 + lift, z + lzo * d, 0.07, 0.48, 0.08, splay, (-0.5 * d if lift else 0.0), PATINA)
    b.oriented_box(x, top + 0.62, z - 0.42 * d, 0.05, 0.36, 0.06, splay, 0.35 * d, PATINA)  # tail


def build_brandenburg_gate():
    b = MeshBuilder('BRANDENBURG_GATE')
    # Granite setts under the whole footprint (flush, drive-over safe in the passages)
    b.box(0, 0.0, 0, 13.9, 0.03, 3.9, PAVING)

    # Two pylon walls (cells 2 and 4) and the outer pylons that touch the pavilions (cells 0 and 6)
    for px in (-2.0, 2.0):
        b.box(px, 0.03, 0, 1.70, 0.34, 3.70, SANDSTONE_DARK)       # stylobate block
        b.box(px, 0.37, 0, 0.82, 4.02, 2.70, SANDSTONE)            # partition wall between passages
        b.box(px, 2.40, 1.36, 0.60, 1.30, 0.05, RELIEF)            # relief panel (Hercules scenes)
        b.box(px, 2.40, -1.36, 0.60, 1.30, 0.05, RELIEF)
    for px in (-5.55, 5.55):
        b.box(px, 0.03, 0, 1.00, 0.34, 3.70, SANDSTONE_DARK)
        b.box(px + (0.12 if px > 0 else -0.12), 0.37, 0, 0.62, 4.02, 2.70, SANDSTONE)

    # Twelve fluted Doric columns: six on the west (north) face, six on the east (south) face
    col_x = (-5.25, -2.75, -1.25, 1.25, 2.75, 5.25)
    for cx in col_x:
        for cz in (-1.45, 1.45):
            b.box(cx, 0.37, cz, 0.60, 0.10, 0.60, SANDSTONE_DARK)                 # plinth
            b.cylinder(cx, 0.47, cz, 0.24, 0.20, 3.70, 16, FLUTED, cap=False)     # fluted shaft
            b.cylinder(cx, 4.17, cz, 0.21, 0.30, 0.12, 16, SANDSTONE, top=SANDSTONE)  # echinus
            b.box(cx, 4.29, cz, 0.64, 0.10, 0.64, SANDSTONE_DARK)                 # abacus

    # Entablature over the whole colonnade (open underneath above the passages)
    b.box(0, 4.39, 0, 11.30, 0.42, 3.50, SANDSTONE, bottom=True)                  # architrave
    b.box(0, 4.81, 0, 11.30, 0.46, 3.50, SANDSTONE_LIGHT, bottom=True)            # frieze band
    for i in range(23):                                                            # triglyphs and metopes
        x = -5.5 + i * 0.5
        tile = TRIGLYPH if i % 2 == 0 else RELIEF
        b.box(x, 4.84, 1.77, 0.34, 0.40, 0.04, tile)
        b.box(x, 4.84, -1.77, 0.34, 0.40, 0.04, tile)
    b.box(0, 5.27, 0, 11.70, 0.20, 3.84, SANDSTONE_DARK, bottom=True)             # cornice

    # Stepped attic with the relief of the peace procession, then the Quadriga plinth
    b.box(0, 5.47, 0, 10.60, 0.70, 3.30, SANDSTONE, top=SANDSTONE_DARK)
    b.box(0, 5.62, 1.66, 7.60, 0.42, 0.05, RELIEF)
    b.box(0, 5.62, -1.66, 7.60, 0.42, 0.05, RELIEF)
    b.box(0, 6.17, 0, 3.20, 0.25, 2.20, SANDSTONE_DARK, top=SANDSTONE)

    # Quadriga: chariot and Victoria face east, toward Pariser Platz (+Z / south in the game)
    for hx, splay in ((-0.95, -0.10), (-0.32, -0.03), (0.32, 0.03), (0.95, 0.10)):
        horse(b, hx, 0.35, 1, splay)
    b.box(0, 6.42, -0.55, 0.90, 0.42, 0.62, PATINA)                                # chariot body
    b.cylinder(-0.50, 6.42, -0.55, 0.22, 0.22, 0.05, 10, BRONZE)                   # wheels (flat discs)
    b.cylinder(0.50, 6.42, -0.55, 0.22, 0.22, 0.05, 10, BRONZE)
    b.cylinder(0, 6.84, -0.60, 0.17, 0.12, 0.70, 10, PATINA)                       # Victoria's robe
    b.cylinder(0, 7.54, -0.60, 0.09, 0.08, 0.14, 8, PATINA)                        # head
    b.oriented_box(-0.26, 7.30, -0.70, 0.08, 0.50, 0.30, 0, 0.5, PATINA)           # wings
    b.oriented_box(0.26, 7.30, -0.70, 0.08, 0.50, 0.30, 0, 0.5, PATINA)
    b.oriented_box(0.20, 7.70, -0.45, 0.04, 1.10, 0.04, 0, 0.18, BRONZE)           # staff
    b.cylinder(0.24, 8.20, -0.36, 0.14, 0.14, 0.04, 12, GOLD)                      # oak wreath
    b.box(0.24, 8.30, -0.36, 0.14, 0.12, 0.05, PATINA)                             # eagle

    # Side pavilions (cells 0 and 6): small temple fronts with pediments
    for side in (-1, 1):
        px = side * 6.30
        b.box(px, 0.03, 0, 1.36, 0.22, 3.80, SANDSTONE_DARK)
        b.box(px, 0.25, 0, 1.10, 2.65, 3.10, SANDSTONE)
        for cz in (-1.70, 1.70):
            for ox in (-0.38, 0.38):
                b.cylinder(px + ox, 0.25, cz, 0.12, 0.10, 2.50, 10, FLUTED, cap=False)
        b.box(px, 2.75, 0, 1.30, 0.22, 3.70, SANDSTONE_DARK, bottom=True)
        b.pediment_x(px, 2.97, 0, 1.30, 0.55, 3.70, SANDSTONE_LIGHT, SLATE)
        b.box(px, 0.9, 1.56, 0.36, 0.9, 0.04, WINDOW)
        b.box(px, 0.9, -1.56, 0.36, 0.9, 0.04, WINDOW)
        # Low wall linking pavilion to the outer pylon
        b.box(side * 5.0, 0.03, 1.75, 0.6, 0.9, 0.25, SANDSTONE_DARK)
        b.box(side * 5.0, 0.03, -1.75, 0.6, 0.9, 0.25, SANDSTONE_DARK)
    return b.finish(mat=gate_material)


# ---------------------------------------------------------------------------
# Victory Column (Siegessaeule)
# ---------------------------------------------------------------------------
def build_victory_column():
    b = MeshBuilder('VICTORY_COLUMN')
    # Square stepped red-granite pedestal with bronze reliefs
    b.box(0, 0.0, 0, 3.90, 0.16, 3.90, PAVING)
    b.box(0, 0.16, 0, 3.50, 0.20, 3.50, SANDSTONE_DARK)
    b.box(0, 0.36, 0, 3.10, 0.95, 3.10, GRANITE_RED, top=SANDSTONE_DARK)
    for s in (-1, 1):
        b.box(0, 0.52, s * 1.56, 2.30, 0.55, 0.04, BRONZE)
        b.box(s * 1.56, 0.52, 0, 0.04, 0.55, 2.30, BRONZE)
    # Columned hall (16 granite columns) with the mosaic drum behind
    b.cylinder(0, 1.31, 0, 1.20, 1.20, 1.10, 20, MOSAIC, top=SANDSTONE)
    for i in range(16):
        a = i / 16 * math.tau
        b.cylinder(math.cos(a) * 1.40, 1.31, math.sin(a) * 1.40, 0.07, 0.07, 1.10, 8, GRANITE_RED, cap=False)
    b.cylinder(0, 2.41, 0, 1.52, 1.52, 0.20, 24, SANDSTONE_DARK, top=SANDSTONE)
    # Shaft: three drums of sandstone, each ringed by gilded cannon barrels
    y = 2.61
    for drum, radius in enumerate((0.56, 0.52, 0.48)):
        b.cylinder(0, y, 0, radius, radius - 0.02, 1.85, 16, FLUTED, cap=False)
        for k in range(10):
            a = (k + drum * 0.5) / 10 * math.tau
            b.cylinder(math.cos(a) * (radius + 0.02), y + 0.30, math.sin(a) * (radius + 0.02), 0.05, 0.035, 1.20, 6, GOLD)
        b.cylinder(0, y + 1.85, 0, radius + 0.08, radius + 0.08, 0.14, 16, SANDSTONE_DARK, top=SANDSTONE)
        y += 1.99
    # Capital, viewing platform with railing
    b.cylinder(0, y, 0, 0.50, 0.72, 0.30, 16, SANDSTONE, top=SANDSTONE_DARK)
    b.cylinder(0, y + 0.30, 0, 0.74, 0.74, 0.10, 16, IRON, cap=False)
    # Gilded Victoria (Goldelse): pedestal, robe, wings, raised wreath
    yv = y + 0.30
    b.cylinder(0, yv, 0, 0.26, 0.22, 0.30, 12, GOLD)
    b.cylinder(0, yv + 0.30, 0, 0.20, 0.11, 0.95, 12, GOLD)
    b.cylinder(0, yv + 1.25, 0, 0.09, 0.08, 0.16, 8, GOLD)
    b.oriented_box(-0.22, yv + 1.05, -0.10, 0.06, 0.70, 0.36, 0.25, 0.35, GOLD)
    b.oriented_box(0.22, yv + 1.05, -0.10, 0.06, 0.70, 0.36, -0.25, 0.35, GOLD)
    b.oriented_box(0.18, yv + 1.35, 0.06, 0.05, 0.44, 0.05, 0, -0.35, GOLD)          # raised arm
    b.cylinder(0.20, yv + 1.55, 0.14, 0.11, 0.11, 0.04, 10, GOLD)                    # laurel wreath
    b.oriented_box(-0.16, yv + 1.10, 0.10, 0.03, 0.90, 0.03, 0, 0.1, GOLD)          # standard
    return b.finish(tile_tint=(COLUMN_TINT, COLUMN_TINT_DEFAULT))


BUILDERS = [build_brandenburg_gate, build_victory_column]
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
    filepath=str(glb_dir / 'berlin_landmarks.glb'),
    export_format='GLB',
    use_selection=True,
    export_apply=True,
    export_extras=True,
    **{**GLTF_AO_EXPORT_OPTIONS, 'export_vertex_color_name': 'Color'},
)

# Preview render
built[0].location = (-3.0, 0, 0)
built[1].location = (7.5, 0, 0)
bpy.ops.mesh.primitive_plane_add(size=80, location=(0, 0, -0.01))
ground = bpy.context.object
gmat = bpy.data.materials.new('Preview_Ground')
gmat.use_nodes = True
gmat.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = (0.10, 0.13, 0.10, 1)
ground.data.materials.append(gmat)
for pos, energy, size in [((-10, -16, 20), 4200, 12), ((14, -10, 16), 2600, 10), ((2, 14, 14), 1800, 10)]:
    bpy.ops.object.light_add(type='AREA', location=pos)
    light = bpy.context.object
    light.data.energy = energy
    light.data.size = size
    light.rotation_euler = (Vector((1, 0, 3)) - light.location).to_track_quat('-Z', 'Y').to_euler()
bpy.ops.object.camera_add(location=(9.0, -20.0, 13.0))
cam = bpy.context.object
cam.rotation_euler = (Vector((1.5, 0.0, 3.4)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
cam.data.type = 'ORTHO'
cam.data.ortho_scale = 21.0
scene.camera = cam
scene.render.filepath = str(OUT / 'berlin_landmarks_preview.png')
bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'berlin_landmarks.blend'))
bpy.ops.render.render(write_still=True)

(OUT / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
print('BERLIN_LANDMARKS_COMPLETE', json.dumps(manifest))
