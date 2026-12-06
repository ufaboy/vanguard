"""Build the Brussels landmark GLB (Cinquantenaire arch, Atomium, Town Hall, Manneken Pis) for campaign mission 04.

Usage:
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup --python assets/blender/landmarks_brussels/build_brussels_landmarks.py -- <repo>/assets/blender/landmarks_brussels

Coordinates follow public/src/game/terrains/landmarks.js: 1 cell = 2 world units,
+X east, +Y up, +Z south, origin at the footprint centre on the ground.
CINQUANTENAIRE_ARCH: 11x2 cells; colonnades (cells 0-1, 9-10) and piers (2, 4, 6, 8) block, arches over 3, 5, 7.
ATOMIUM: 3x3 cells, fully blocked. BRUSSELS_TOWN_HALL: 6x2 cells, front facing north. MANNEKEN_PIS: 1x1 cell.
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

PALETTE = {  # recoloured for Brussels; aliases below name each slot's use
    SANDSTONE: (0.80, 0.74, 0.60),        # STONE: Brabant sandstone ashlar
    SANDSTONE_DARK: (0.58, 0.53, 0.44),   # STONE_DARK: plinths, cornices
    FLUTED: (0.88, 0.85, 0.78),           # COLUMN
    GRANITE_RED: (0.80, 0.83, 0.88),      # STEEL: polished stainless panels of the Atomium
    PATINA: (0.30, 0.50, 0.42),           # COPPER: green copper quadriga and statues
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
    GRANITE_RED: (0.16, 0.95), PATINA: (0.55, 0.55), BRONZE: (0.45, 0.70),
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
        block, joint = ashlar(16 if tid != GRANITE_RED else 32, 32, tid)
        base = base * (1.0 + block[..., None] * 0.09)
        base[joint] *= 0.74
        h = np.where(joint, 0.22, 0.55 + block * 0.1)
        # Sandstone weathering: darker soot streaks running down
        streak = (np.sin(lx * 0.31 + tid) * 0.5 + 0.5) ** 8 * (ly / TILE)
        base = base * (1.0 - streak[..., None] * 0.18)
        if tid == GRANITE_RED:  # steel panels: no soot, bright sheen between panel seams
            base = np.stack([np.full((TILE, TILE), r), np.full((TILE, TILE), g), np.full((TILE, TILE), b)], axis=-1)
            base[joint] *= 0.7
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


atlas = save_image('Brussels_Landmarks_Atlas', color, 'brussels_atlas.png')
norm_img = save_image('Brussels_Landmarks_Normal', normal, 'brussels_normal.png', data=True)
orm = np.stack([np.ones_like(rough), rough, metal], axis=-1)
orm_img = save_image('Brussels_Landmarks_ORM', orm, 'brussels_orm.png', data=True)

material = bpy.data.materials.new('Brussels_Landmarks_Mat')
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

# The v4.3.0 monument overhaul (commit b33dc2d3) weathered the stone with a vertex colour per
# tile (linear RGB); tiles not listed stay white
TILE_TINT = {
    'CINQUANTENAIRE_ARCH': {
        SANDSTONE_DARK: (0.579, 0.56, 0.539),
        SANDSTONE: (0.379, 0.369, 0.35),
        FLUTED: (0.419, 0.409, 0.391),
        RELIEF: (0.28, 0.27, 0.26),
        SANDSTONE_LIGHT: (0.3, 0.29, 0.269),
    },
    'BRUSSELS_TOWN_HALL': {
        PAVING: (0.649, 0.639, 0.62),
        SANDSTONE_DARK: (0.55, 0.531, 0.501),
        SANDSTONE_LIGHT: (0.28, 0.27, 0.26),
        SANDSTONE: (0.361, 0.34, 0.321),
        TRIGLYPH: (0.361, 0.34, 0.321),
    },
    'MANNEKEN_PIS': {
        PAVING: (0.279, 0.279, 0.29),
        SANDSTONE_LIGHT: (0.16, 0.16, 0.165),
        SANDSTONE: (0.239, 0.239, 0.251),
        SANDSTONE_DARK: (0.341, 0.341, 0.349),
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
        tint = TILE_TINT.get(self.name)
        if tint:
            attr = mesh.color_attributes.new(name='Color', type='FLOAT_COLOR', domain='CORNER')
            for poly, tid in zip(mesh.polygons, self.tiles):
                rgb = tint.get(tid, (1.0, 1.0, 1.0))
                for li in poly.loop_indices:
                    attr.data[li].color = (*rgb, 1.0)
        mesh.materials.append(material)
        obj = bpy.data.objects.new(self.name, mesh)
        scene.collection.objects.link(obj)
        obj.data.calc_loop_triangles()
        return obj, len(obj.data.loop_triangles)




# ---------------------------------------------------------------------------
# Brussels tile aliases (the atlas slots above are recoloured for Brussels)
# ---------------------------------------------------------------------------
STONE = SANDSTONE
STONE_DARK = SANDSTONE_DARK
COLUMN = FLUTED
STEEL = GRANITE_RED
COPPER = PATINA
WATER = CONCRETE
GLASS = WINDOW
STONE_LIGHT = SANDSTONE_LIGHT
TRACERY = TRIGLYPH


def build_atomium():
    """ATOMIUM: 3x3 cells (6 x 6 units); nine steel spheres of an iron crystal cell standing on one corner."""
    b = MeshBuilder('ATOMIUM')
    b.box(0, 0.0, 0, 5.9, 0.14, 5.9, PAVING)                                       # plaza
    centre = 6.0
    r = 0.8
    axis = 3.9                                                                        # half the body diagonal
    # Cube corners rotated so the body diagonal stands vertical: 2 on the axis, 6 around in two rings
    corners = [(0.0, centre + axis, 0.0), (0.0, centre - axis, 0.0)]
    ring = 2 * axis * math.sqrt(2) / 3                                                 # cube corners off the vertical axis
    for k in range(3):
        a = k / 3 * math.tau
        corners.append((math.cos(a) * ring, centre + axis / 3, math.sin(a) * ring))
        a2 = a + math.pi / 3
        corners.append((math.cos(a2) * ring, centre - axis / 3, math.sin(a2) * ring))
    spheres = corners + [(0.0, centre, 0.0)]

    def sphere(cx, cy, cz):
        segs, rings = 16, 10
        for i in range(rings):
            p0 = math.pi * i / rings - math.pi / 2
            p1 = math.pi * (i + 1) / rings - math.pi / 2
            for j in range(segs):
                t0 = j / segs * math.tau
                t1 = (j + 1) / segs * math.tau
                pts = [(cx + r * math.cos(p) * math.cos(t), cy + r * math.sin(p), cz + r * math.cos(p) * math.sin(t))
                       for p, t in ((p0, t0), (p0, t1), (p1, t1), (p1, t0))]
                b.quad(pts[0], pts[3], pts[2], pts[1], STEEL)

    def tube(p, q, radius=0.15):
        dx, dy, dz = q[0] - p[0], q[1] - p[1], q[2] - p[2]
        length = math.sqrt(dx * dx + dy * dy + dz * dz)
        yaw = math.atan2(dx, dz)
        pitch = math.atan2(math.hypot(dx, dz), dy)
        mx, my, mz = (p[0] + q[0]) / 2, (p[1] + q[1]) / 2, (p[2] + q[2]) / 2
        b.oriented_box(mx, my, mz, radius * 2, length, radius * 2, yaw, pitch, STEEL)

    for s in spheres:
        sphere(*s)
    # Cube edges: each corner joins the three corners one edge away (|d| ~ edge length)
    edge = axis * 2 / math.sqrt(3)
    for i in range(8):
        for j in range(i + 1, 8):
            d = math.dist(corners[i], corners[j])
            if abs(d - edge) < 0.35:
                tube(corners[i], corners[j])
    # Diagonals from the centre to every corner
    for c in corners:
        tube((0.0, centre, 0.0), c, 0.13)
    # Central lift tube and three inclined bipod legs with stair housings
    b.cylinder(0, 0.14, 0, 0.34, 0.34, centre - axis - 0.6, 14, STEEL_DARK)
    for k in range(3):
        a = k / 3 * math.tau + math.pi / 3
        foot = (math.cos(a) * 2.4, 0.14, math.sin(a) * 2.4)
        top = corners[3 + 2 * k]                                                   # lower ring sphere above this leg
        tube(foot, (top[0] * 0.8, top[1] - 0.6, top[2] * 0.8), 0.24)
        b.box(foot[0], 0.14, foot[2], 0.9, 0.5, 0.9, STONE_DARK)
    # Portholes: bright window bands round the top sphere (restaurant)
    for k in range(12):
        a = k / 12 * math.tau
        b.box(math.cos(a) * 0.78, centre + axis - 0.05, math.sin(a) * 0.78, 0.18, 0.14, 0.18, GLASS)
    return b.finish()


def build_cinquantenaire_arch():
    """CINQUANTENAIRE_ARCH: 11x2 cells (22 x 4 units); triple arch with quadriga, curved colonnade wings."""
    b = MeshBuilder('CINQUANTENAIRE_ARCH')
    b.box(0, 0.0, 0, 21.8, 0.16, 3.9, STONE_DARK)
    # Four piers at the blocked cells 2, 4, 6, 8 (x = -6, -2, 2, 6); arches over cells 3, 5, 7
    for x in (-6.0, -2.0, 2.0, 6.0):
        b.box(x, 0.16, 0, 1.8, 0.7, 3.5, STONE_DARK)
        b.box(x, 0.86, 0, 1.6, 4.4, 3.3, STONE)
        for z in (-1.72, 1.72):
            for dx in (-0.55, 0.55):
                b.cylinder(x + dx, 0.86, z, 0.17, 0.15, 4.2, 12, COLUMN, cap=False)
            b.box(x, 3.0, z + (0.05 if z > 0 else -0.05), 0.6, 1.2, 0.06, RELIEF)        # sculpted figures
    # Arch heads: half-round soffits approximated by stepped voussoirs
    for x in (-4.0, 0.0, 4.0):
        for k in range(7):
            a = math.pi * (k + 0.5) / 7
            vx = x + math.cos(a) * 1.15
            vy = 4.0 + math.sin(a) * 1.0
            b.box(vx, vy, 0, 0.42, 0.34, 3.3, STONE_LIGHT)
    b.box(0, 5.26, 0, 13.8, 1.4, 3.5, STONE)                                         # attic
    b.box(0, 6.66, 0, 14.3, 0.24, 3.9, STONE_DARK)                                   # cornice
    b.box(0, 4.9, -1.82, 13.4, 0.3, 0.06, MOSAIC)                                    # inscription band
    b.box(0, 4.9, 1.82, 13.4, 0.3, 0.06, MOSAIC)
    for x in (-6.0, 6.0):                                                            # corner statue groups
        b.box(x, 6.9, 0, 1.2, 0.5, 1.4, STONE_DARK)
        b.cylinder(x, 7.4, 0, 0.32, 0.22, 0.9, 10, COPPER)
    # Quadriga: Brabant raising the national flag on a chariot drawn by four horses
    b.box(0, 6.9, 0, 4.6, 0.5, 2.4, STONE_DARK)
    for hx in (-1.35, -0.45, 0.45, 1.35):
        b.oriented_box(hx, 7.75, -0.45, 0.32, 0.42, 1.1, 0, 0.15, COPPER)
        b.oriented_box(hx, 8.15, -0.95, 0.2, 0.5, 0.22, 0, 0.5, COPPER)
        for lz in (-0.85, -0.05):
            b.box(hx, 7.4, lz, 0.1, 0.4, 0.1, COPPER)
    b.box(0, 7.4, 0.55, 1.4, 0.6, 0.8, COPPER)
    b.cylinder(0, 8.0, 0.6, 0.2, 0.14, 0.9, 10, COPPER)
    b.box(0.1, 8.9, 0.6, 0.04, 1.0, 0.04, IRON)
    b.box(0.42, 9.2, 0.6, 0.6, 0.4, 0.03, COPPER)
    # Colonnade wings over cells 0-1 and 9-10: open arcade with a mosaic wall behind
    for side in (-1, 1):
        cx = side * 9.0
        b.box(cx, 0.16, 0, 3.8, 0.3, 3.8, STONE_DARK)
        b.box(cx, 0.46, -1.45, 3.8, 3.9, 0.7, STONE)                                 # back wall (north)
        b.box(cx, 1.6, -1.08, 3.4, 1.8, 0.04, MOSAIC)
        for x in (7.4, 8.4, 9.4, 10.5):
            b.cylinder(side * x, 0.46, 1.25, 0.2, 0.17, 3.7, 12, COLUMN, cap=False)
        b.box(cx, 4.16, 0, 3.9, 0.36, 3.8, STONE_DARK, top=GLASS)                  # glazed roof of the arcade
        b.box(cx, 4.52, 1.75, 3.9, 0.36, 0.2, STONE)                                 # balustrade
        for x in (7.4, 8.4, 9.4, 10.5):
            b.box(side * x, 4.52, 1.75, 0.18, 0.5, 0.18, STONE_LIGHT)
        # End pavilion with an Ionic portico closing the wing
        b.box(side * 10.6, 0.16, 0, 0.8, 5.0, 3.9, STONE)
        b.pediment_x(side * 10.6, 5.16, 0, 0.8, 0.7, 3.9, STONE, COPPER)
    return b.finish()


def build_brussels_town_hall():
    """BRUSSELS_TOWN_HALL: 6x2 cells (12 x 4 units); Gothic hall, front facing north (-Z), belfry in the middle."""
    b = MeshBuilder('BRUSSELS_TOWN_HALL')
    b.box(0, 0.0, 0, 11.8, 0.14, 3.9, PAVING)
    for cx, width in ((-3.3, 4.9), (3.3, 4.9)):
        b.box(cx, 0.14, 0.2, width, 1.4, 3.3, STONE_DARK)                             # arcaded ground floor
        for i in range(7):
            x = cx - width / 2 + (i + 0.5) * width / 7
            for zf in (-1.47, 1.87):
                b.box(x, 0.24, zf, 0.42, 1.05, 0.05, GLASS)                           # arcade openings
            b.box(x + width / 14, 0.14, -1.48, 0.12, 1.5, 0.12, STONE_LIGHT)          # slender piers
        b.box(cx, 1.54, 0.2, width, 2.6, 3.3, STONE)
        for row in (1.8, 2.95):
            for i in range(9):
                x = cx - width / 2 + (i + 0.5) * width / 9
                for zf, d in ((-1.47, -0.01), (1.87, 0.01)):
                    b.box(x, row, zf, 0.3, 0.8, 0.05, GLASS)
                    b.box(x, row + 0.8, zf + d, 0.34, 0.12, 0.06, TRACERY)
                b.box(x + width / 18, row - 0.1, -1.5, 0.08, 1.05, 0.08, TRACERY)     # statue niches between windows
        b.box(cx, 4.14, 0.2, width + 0.1, 0.24, 3.4, TRACERY)                        # crenellated parapet
        for i in range(16):
            b.box(cx - width / 2 + (i + 0.5) * width / 16, 4.38, -1.45, 0.14, 0.22, 0.14, TRACERY)
        # Steep slate roof with dormers
        hx, hz = width / 2, 1.65
        y0, y1 = 4.38, 6.2
        sw, se = (cx - hx, y0, 0.2 + hz), (cx + hx, y0, 0.2 + hz)
        nw, ne = (cx - hx, y0, 0.2 - hz), (cx + hx, y0, 0.2 - hz)
        rw, re = (cx - hx + 0.3, y1, 0.2), (cx + hx - 0.3, y1, 0.2)
        b.quad(nw, ne, re, rw, SLATE)
        b.quad(se, sw, rw, re, SLATE)
        b.tri(sw, nw, rw, SLATE)
        b.tri(ne, se, re, SLATE)
        for i in range(4):
            x = cx - 1.6 + i * 1.07
            b.box(x, 4.9, -0.9, 0.36, 0.42, 0.4, STONE)
            b.box(x, 4.98, -1.11, 0.22, 0.26, 0.02, GLASS)
    # Belfry: square tower, then two octagonal stages and the openwork spire with St Michael
    b.box(0, 0.14, -0.4, 1.9, 5.4, 1.9, STONE)
    b.box(0, 0.14, -1.36, 1.0, 1.6, 0.04, IRON)                                     # gateway
    for y in (2.2, 3.6):
        b.box(0, y, -1.37, 0.5, 1.0, 0.04, GLASS)
    b.box(0, 5.54, -0.4, 2.1, 0.22, 2.1, TRACERY)
    for k in range(4):
        a = k / 4 * math.tau + math.pi / 4
        b.cylinder(math.cos(a) * 1.0, 5.54, -0.4 + math.sin(a) * 1.0, 0.1, 0.02, 0.8, 6, TRACERY)
    b.cylinder(0, 5.76, -0.4, 0.82, 0.78, 1.5, 8, STONE, top=TRACERY)
    b.cylinder(0, 7.26, -0.4, 0.74, 0.6, 1.2, 8, TRACERY, top=TRACERY)
    b.cylinder(0, 8.46, -0.4, 0.6, 0.05, 2.9, 8, TRACERY)
    for k in range(8):
        a = k / 8 * math.tau
        b.cylinder(math.cos(a) * 0.7, 7.26, -0.4 + math.sin(a) * 0.7, 0.06, 0.01, 1.6, 5, TRACERY)
    b.cylinder(0, 11.36, -0.4, 0.06, 0.04, 0.3, 6, GOLD)
    b.box(0, 11.66, -0.4, 0.22, 0.4, 0.12, GOLD)                                     # St Michael slaying the dragon
    b.oriented_box(0.12, 11.85, -0.4, 0.04, 0.38, 0.04, 0, 0.6, GOLD)
    return b.finish()


def build_manneken_pis():
    """MANNEKEN_PIS: 1x1 cell (2 x 2 units); the little bronze boy on his fountain at a street corner."""
    b = MeshBuilder('MANNEKEN_PIS')
    b.box(0, 0.0, 0, 1.9, 0.16, 1.9, PAVING)
    b.box(0, 0.16, 0.15, 1.3, 0.34, 1.0, STONE_LIGHT)                                # basin
    b.box(0, 0.48, 0.15, 1.12, 0.02, 0.82, WATER)
    b.box(0, 0.16, -0.55, 0.9, 1.25, 0.5, STONE)                                     # niche
    b.box(0, 1.41, -0.55, 1.0, 0.16, 0.6, STONE_DARK)
    b.pediment_x(0, 1.57, -0.55, 1.0, 0.3, 0.6, STONE, STONE_DARK)
    b.box(0, 0.86, -0.31, 0.26, 0.32, 0.26, STONE_DARK)                              # shell plinth
    b.cylinder(0, 1.18, -0.28, 0.08, 0.06, 0.24, 8, BRONZE)                          # body
    b.cylinder(0, 1.42, -0.28, 0.07, 0.07, 0.11, 8, BRONZE)                          # head
    for dx in (-0.04, 0.04):
        b.box(dx, 1.0, -0.28, 0.04, 0.2, 0.05, BRONZE)                               # legs
    b.oriented_box(0, 0.86, -0.05, 0.02, 0.42, 0.02, 0, 1.05, WATER)                # the famous stream
    # Iron railing round the basin
    for x in (-0.66, 0.66):
        b.box(x, 0.16, 0.2, 0.04, 0.55, 1.1, IRON)
    b.box(0, 0.16, 0.74, 1.36, 0.55, 0.04, IRON)
    return b.finish()


STEEL_DARK = IRON
BUILDERS = [build_cinquantenaire_arch, build_atomium, build_brussels_town_hall, build_manneken_pis]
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
    filepath=str(glb_dir / 'brussels_landmarks.glb'),
    export_format='GLB',
    use_selection=True,
    export_apply=True,
    **{**GLTF_AO_EXPORT_OPTIONS, 'export_vertex_color_name': 'Color'},
)

# Preview render: arch at the back, Atomium to the right, town hall and Manneken Pis in front
built[0].location = (0, 0, 0)
built[1].location = (14.0, 4.0, 0)
built[2].location = (-4.0, -8.0, 0)
built[3].location = (5.0, -8.0, 0)
bpy.ops.mesh.primitive_plane_add(size=90, location=(0, 0, -0.01))
ground = bpy.context.object
gmat = bpy.data.materials.new('Preview_Ground')
gmat.use_nodes = True
gmat.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = (0.12, 0.16, 0.10, 1)
ground.data.materials.append(gmat)
for pos, energy, size in [((-14, -20, 24), 5200, 14), ((16, -14, 18), 3000, 12), ((0, 16, 14), 1500, 10)]:
    bpy.ops.object.light_add(type='AREA', location=pos)
    light = bpy.context.object
    light.data.energy = energy
    light.data.size = size
    light.rotation_euler = (Vector((0, -2, 3)) - light.location).to_track_quat('-Z', 'Y').to_euler()
bpy.ops.object.camera_add(location=(18.0, -30.0, 22.0))
cam = bpy.context.object
cam.rotation_euler = (Vector((2.0, -2.0, 4.0)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
cam.data.type = 'ORTHO'
cam.data.ortho_scale = 36.0
scene.camera = cam
scene.render.filepath = str(OUT / 'brussels_landmarks_preview.png')
bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'brussels_landmarks.blend'))
bpy.ops.render.render(write_still=True)

(OUT / 'manifest.json').write_text(json.dumps(manifest, indent=2) + chr(10), encoding='utf-8')
print('BRUSSELS_LANDMARKS_COMPLETE', json.dumps(manifest))
