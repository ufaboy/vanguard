"""Build the Paris landmark GLB collection for Survival S-01 'Paris: Last Stand'.

Usage:
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup --python assets/blender/landmarks/build_landmarks.py -- <repo>/assets/blender/landmarks
"""
import json
import math
from pathlib import Path
import random
import sys

import bmesh
import bpy
from mathutils import Vector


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
scene.render.resolution_x = 1800
scene.render.resolution_y = 1000
scene.world.color = (0.06, 0.08, 0.12)
scene.view_settings.view_transform = 'AgX'

# 4x4 procedural PBR atlas (512x512, 16 material tiles of 128x128 each):
# Generates BaseColor (landmarks_atlas.png), Normal (landmarks_normal.png), and ORM (landmarks_orm.png).
TILE_PALETTE = {
    0:  (0.81, 0.75, 0.63),  # 0: Haussmann warm dressed limestone
    1:  (0.62, 0.57, 0.47),  # 1: Aged dark rusticated limestone / cornice
    2:  (0.92, 0.90, 0.86),  # 2: Sacre-Coeur Chateau-Landon white travertine
    3:  (0.21, 0.26, 0.33),  # 3: Mansard dark slate & zinc roof
    4:  (0.38, 0.28, 0.20),  # 4: Eiffel Tower puddled bronze-iron
    5:  (0.29, 0.33, 0.37),  # 5: Dark steel / Notre-Dame ribbed lead roof
    6:  (0.26, 0.69, 0.78),  # 6: Louvre diamond glass & steel lattice
    7:  (0.94, 0.76, 0.24),  # 7: Gilded bronze / gold leaf
    8:  (0.77, 0.51, 0.44),  # 8: Luxor Aswan rose granite with hieroglyphs
    9:  (0.11, 0.29, 0.44),  # 9: Water basin deep teal-blue
    10: (0.49, 0.45, 0.34),  # 10: Fortified woven sandbag revetment
    11: (0.19, 0.17, 0.16),  # 11: Charred ruin & ember fissures
    12: (0.83, 0.16, 0.16),  # 12: Tricolour / Danger sign red enamel
    13: (0.13, 0.25, 0.64),  # 13: Gothic rose stained glass / Tricolour blue
    14: (0.97, 0.83, 0.46),  # 14: Warm illuminated French casement window
    15: (0.43, 0.45, 0.48),  # 15: Parisian porphyry cobblestone paving
}

TILE_PBR = {
    # tid: (roughness, metallic)
    0:  (0.74, 0.04),
    1:  (0.80, 0.05),
    2:  (0.62, 0.05),
    3:  (0.48, 0.32),
    4:  (0.42, 0.68),
    5:  (0.46, 0.56),
    6:  (0.14, 0.35),
    7:  (0.22, 0.90),
    8:  (0.36, 0.10),
    9:  (0.12, 0.15),
    10: (0.88, 0.02),
    11: (0.90, 0.06),
    12: (0.42, 0.18),
    13: (0.28, 0.22),
    14: (0.20, 0.15),
    15: (0.76, 0.06),
}

ATLAS_SIZE = 512
TILE_RES = 128

base_pixels = [0.0] * (ATLAS_SIZE * ATLAS_SIZE * 4)
orm_pixels = [0.0] * (ATLAS_SIZE * ATLAS_SIZE * 4)
height_grid = [[0.5] * ATLAS_SIZE for _ in range(ATLAS_SIZE)]
rng = random.Random(20261115)

for y in range(ATLAS_SIZE):
    ty = y // TILE_RES
    ly = y % TILE_RES
    for x in range(ATLAS_SIZE):
        tx = x // TILE_RES
        lx = x % TILE_RES
        tid = ty * 4 + tx
        r, g, b = TILE_PALETTE[tid]
        rough, metal = TILE_PBR[tid]
        ao = 1.0
        h_val = 0.5
        grain = rng.uniform(-0.028, 0.028)
        wave = math.sin(lx * 0.19 + ly * 0.13) * 0.015

        if tid in (0, 1, 2):
            # Running-bond Parisian ashlar masonry (8 courses per tile)
            course_h = 16
            row_idx = ly // course_h
            row_y = ly % course_h
            block_w = 32 if tid != 1 else 24
            col_x = (lx + (row_idx % 2) * (block_w // 2)) % block_w
            block_hash = ((row_idx * 37 + ((lx + (row_idx % 2) * 16) // block_w) * 19 + tid * 7) % 17) / 17.0 - 0.5
            r += block_hash * 0.055
            g += block_hash * 0.050
            b += block_hash * 0.042
            # Mortar joint & bevel
            if row_y <= 1 or col_x <= 1:
                r *= 0.76
                g *= 0.75
                b *= 0.73
                ao = 0.68
                rough = min(0.96, rough + 0.16)
                h_val = 0.15
            elif row_y == 2 or row_y == course_h - 1 or col_x == 2 or col_x == block_w - 1:
                h_val = 0.36 if tid == 1 else 0.44
                r *= 0.94
                g *= 0.94
                b *= 0.93
            else:
                # Sedimentary bedding & chisel dressing
                bed = math.sin(ly * 0.85 + lx * 0.12) * 0.014
                r += bed
                g += bed
                b += bed
                h_val = 0.58 + bed * 2.5 + grain * 1.5
            # Classical cornice/plinth shadow band at top & bottom of tile
            if ly < 8 or ly > TILE_RES - 8:
                r *= 0.91
                g *= 0.90
                b *= 0.88
                h_val += 0.12

        elif tid == 3:
            # Parisian mansard slate shingles + vertical zinc standing seams
            shingle_h = 12
            s_row = ly // shingle_h
            s_y = ly % shingle_h
            s_x = (lx + (s_row % 2) * 8) % 16
            if lx % 32 in (0, 1):
                # Raised zinc standing-seam batten
                r, g, b = (0.36, 0.41, 0.48)
                metal = 0.62
                rough = 0.34
                h_val = 0.82
            elif s_y == 0 or s_x == 0:
                r *= 0.72
                g *= 0.74
                b *= 0.76
                ao = 0.72
                h_val = 0.22
            else:
                sh_tint = ((s_row * 23 + (lx // 16) * 13) % 11) / 11.0 - 0.5
                r += sh_tint * 0.035
                g += sh_tint * 0.040
                b += sh_tint * 0.048
                h_val = 0.45 + (s_y / shingle_h) * 0.18 + grain

        elif tid == 4:
            # Eiffel Tower riveted puddled-iron cross-braced lattice
            cell_x = lx % 32
            cell_y = ly % 32
            diag1 = abs(cell_x - cell_y)
            diag2 = abs(cell_x + cell_y - 31)
            on_frame = cell_x < 3 or cell_x > 28 or cell_y < 3 or cell_y > 28
            on_diag = diag1 <= 2 or diag2 <= 2
            if on_frame or on_diag:
                r, g, b = (0.44, 0.33, 0.24)
                metal = 0.74
                rough = 0.36
                h_val = 0.78 if on_frame else 0.68
                # Raised dome rivets along girders
                if (cell_x in (1, 30) and cell_y % 6 == 3) or (cell_y in (1, 30) and cell_x % 6 == 3):
                    r += 0.08
                    g += 0.06
                    b += 0.05
                    h_val = 0.95
            else:
                r, g, b = (0.25, 0.18, 0.13)
                ao = 0.65
                rough = 0.58
                h_val = 0.20

        elif tid == 5:
            # Notre-Dame ribbed lead roof & dark steel
            if lx % 16 in (0, 1):
                r += 0.08
                g += 0.08
                b += 0.09
                h_val = 0.78
                metal = 0.70
            elif ly % 24 == 0:
                r *= 0.78
                g *= 0.78
                b *= 0.80
                h_val = 0.28
            else:
                patina = math.sin(lx * 0.15) * math.cos(ly * 0.15) * 0.025
                r += patina
                g += patina * 1.1
                b += patina * 1.2
                h_val = 0.50 + patina * 2.0

        elif tid == 6:
            # Louvre Pyramid diamond glass + stainless steel mullions & nodes
            cx = lx % 24
            cy = ly % 24
            d1 = abs(cx - cy)
            d2 = abs(cx + cy - 23)
            dist_node = math.hypot(cx - 11.5, cy - 11.5)
            if dist_node <= 2.4:
                # Polished steel spider node
                r, g, b = (0.76, 0.82, 0.86)
                metal = 0.92
                rough = 0.18
                h_val = 0.92
            elif d1 <= 1 or d2 <= 1:
                # Dark anodized mullion bar
                r, g, b = (0.14, 0.20, 0.25)
                metal = 0.80
                rough = 0.26
                h_val = 0.76
            else:
                # Reflective sky-cyan laminated glass with diagonal sheen
                sheen = 0.07 * math.sin((lx + ly) * 0.14) + 0.04 * math.cos((lx - ly) * 0.22)
                r = 0.22 + sheen * 0.8
                g = 0.66 + sheen * 1.1
                b = 0.78 + sheen * 1.2
                metal = 0.25
                rough = 0.10
                h_val = 0.35

        elif tid == 7:
            # Gilded gold leaf with classical fluting
            flute = math.sin(lx * (math.tau / 8.0)) * 0.045
            r = 0.95 + flute
            g = 0.77 + flute * 0.8
            b = 0.25 + flute * 0.4
            h_val = 0.55 + flute * 3.5

        elif tid == 8:
            # Luxor pink Aswan granite + carved golden hieroglyphic bands
            speck = ((lx * 73 + ly * 41) % 29) / 29.0 - 0.5
            r += speck * 0.09
            g += speck * 0.07
            b += speck * 0.07
            h_val = 0.55 + speck * 0.12
            if 20 < lx < 108 and (ly % 16 in range(4, 12)) and ((lx // 8 + ly // 16) % 3 == 0):
                # Recessed gilded hieroglyphic glyph
                r, g, b = (0.86, 0.68, 0.26)
                metal = 0.65
                rough = 0.28
                h_val = 0.24

        elif tid == 9:
            # Fountain water ripples
            rip = math.sin(lx * 0.28 + math.sin(ly * 0.22) * 2.0) * math.cos(ly * 0.26) * 0.045
            r += rip * 0.5
            g += rip * 0.9
            b += rip * 1.2
            h_val = 0.50 + rip * 3.0

        elif tid == 10:
            # Stacked woven burlap sandbags
            sb_h = 16
            sb_row = ly // sb_h
            sb_y = ly % sb_h
            sb_w = 32
            sb_x = (lx + (sb_row % 2) * 16) % sb_w
            # Rounded pillow profile per sandbag
            nx = (sb_x / sb_w) * 2.0 - 1.0
            ny = (sb_y / sb_h) * 2.0 - 1.0
            pillow = max(0.0, 1.0 - (nx * nx * 0.65 + ny * ny * 0.85))
            weave = ((lx + ly) % 2) * 0.018
            r = r * (0.78 + 0.28 * pillow) + weave
            g = g * (0.78 + 0.28 * pillow) + weave
            b = b * (0.78 + 0.28 * pillow)
            ao = 0.65 + 0.35 * pillow
            h_val = 0.20 + 0.65 * pillow

        elif tid == 11:
            # Charred ruin stone masonry with soot and scattered glowing embers
            c_row = ly // 16
            c_y = ly % 16
            c_x = (lx + (c_row % 2) * 16) % 32
            ember = math.sin(lx * 0.23 + ly * 0.17) * math.cos(lx * 0.19 - ly * 0.29)
            if (c_y <= 1 or c_x <= 1) and ember > 0.55:
                r, g, b = (0.78, 0.28, 0.06)
                rough = 0.50
                h_val = 0.16
            elif c_y <= 1 or c_x <= 1:
                r, g, b = (0.11, 0.10, 0.09)
                h_val = 0.18
            else:
                soot = ((c_row * 19 + (lx // 32) * 13) % 9) / 9.0 - 0.5
                r += soot * 0.04
                g += soot * 0.04
                b += soot * 0.04
                h_val = 0.48 + soot * 0.12 + grain * 1.8

        elif tid == 13:
            # Gothic rose window stained glass & tricolour blue
            dx = lx - 64.0
            dy = ly - 64.0
            rad = math.hypot(dx, dy)
            ang = math.atan2(dy, dx)
            spoke = abs(math.sin(ang * 6.0))
            if abs(rad - 52) < 2.5 or abs(rad - 28) < 2.0 or (rad < 52 and spoke < 0.08):
                # Stone tracery ribs
                r, g, b = (0.22, 0.24, 0.28)
                h_val = 0.80
                rough = 0.65
            elif rad < 52:
                jewel = math.sin(rad * 0.35 + ang * 4.0)
                if jewel > 0.45:
                    r, g, b = (0.78, 0.18, 0.28)
                elif jewel < -0.45:
                    r, g, b = (0.90, 0.68, 0.20)
                h_val = 0.38

        elif tid == 14:
            # Divided-light French casement window with dark frame & warm interior glow
            in_border = lx < 10 or lx > 117 or ly < 10 or ly > 117
            in_muntin = abs(lx - 64) <= 3 or abs(ly - 44) <= 2 or abs(ly - 84) <= 2
            if in_border or in_muntin:
                r, g, b = (0.20, 0.19, 0.18)
                rough = 0.55
                metal = 0.40
                h_val = 0.82
            else:
                glow_grad = 1.0 - 0.18 * (abs(lx - 64) / 64.0 + abs(ly - 64) / 64.0)
                r = min(1.0, 0.98 * glow_grad)
                g = min(1.0, 0.84 * glow_grad)
                b = min(1.0, 0.46 * glow_grad)
                rough = 0.15
                h_val = 0.30

        elif tid == 15:
            # Parisian porphyry cobblestone paving
            c_row = ly // 12
            c_y = ly % 12
            c_x = (lx + (c_row % 2) * 9) % 18
            if c_y <= 1 or c_x <= 1:
                r, g, b = (0.28, 0.29, 0.30)
                ao = 0.68
                h_val = 0.18
            else:
                c_tone = ((c_row * 31 + (lx // 18) * 17) % 13) / 13.0 - 0.5
                r += c_tone * 0.055
                g += c_tone * 0.055
                b += c_tone * 0.060
                h_val = 0.58 + c_tone * 0.15

        idx = (y * ATLAS_SIZE + x) * 4
        base_pixels[idx] = max(0.02, min(1.0, r + grain + wave))
        base_pixels[idx + 1] = max(0.02, min(1.0, g + grain + wave))
        base_pixels[idx + 2] = max(0.02, min(1.0, b + grain + wave))
        base_pixels[idx + 3] = 1.0

        orm_pixels[idx] = max(0.0, min(1.0, ao))
        orm_pixels[idx + 1] = max(0.04, min(1.0, rough))
        orm_pixels[idx + 2] = max(0.0, min(1.0, metal))
        orm_pixels[idx + 3] = 1.0

        height_grid[y][x] = max(0.0, min(1.0, h_val))

# Compute Tangent-Space Normal Map from height_grid (wrapping cleanly inside each 128x128 tile)
norm_pixels = [0.0] * (ATLAS_SIZE * ATLAS_SIZE * 4)
STRENGTH = 3.2
for y in range(ATLAS_SIZE):
    ty = (y // TILE_RES) * TILE_RES
    ly = y % TILE_RES
    y_prev = ty + ((ly - 1) % TILE_RES)
    y_next = ty + ((ly + 1) % TILE_RES)
    for x in range(ATLAS_SIZE):
        tx = (x // TILE_RES) * TILE_RES
        lx = x % TILE_RES
        x_prev = tx + ((lx - 1) % TILE_RES)
        x_next = tx + ((lx + 1) % TILE_RES)
        dx = (height_grid[y][x_next] - height_grid[y][x_prev]) * STRENGTH
        dy = (height_grid[y_next][x] - height_grid[y_prev][x]) * STRENGTH
        nz = 1.0
        inv_len = 1.0 / math.sqrt(dx * dx + dy * dy + nz * nz)
        nx = -dx * inv_len
        ny = -dy * inv_len
        nz = nz * inv_len
        idx = (y * ATLAS_SIZE + x) * 4
        norm_pixels[idx] = nx * 0.5 + 0.5
        norm_pixels[idx + 1] = ny * 0.5 + 0.5
        norm_pixels[idx + 2] = nz * 0.5 + 0.5
        norm_pixels[idx + 3] = 1.0

atlas = bpy.data.images.new('Paris_Landmarks_Atlas', width=ATLAS_SIZE, height=ATLAS_SIZE)
atlas.pixels.foreach_set(base_pixels)
atlas.filepath_raw = str(OUT / 'landmarks_atlas.png')
atlas.file_format = 'PNG'
atlas.save()
atlas.pack()

norm_img = bpy.data.images.new('Paris_Landmarks_Normal', width=ATLAS_SIZE, height=ATLAS_SIZE, is_data=True)
norm_img.colorspace_settings.name = 'Non-Color'
norm_img.pixels.foreach_set(norm_pixels)
norm_img.filepath_raw = str(OUT / 'landmarks_normal.png')
norm_img.file_format = 'PNG'
norm_img.save()
norm_img.pack()

orm_img = bpy.data.images.new('Paris_Landmarks_ORM', width=ATLAS_SIZE, height=ATLAS_SIZE, is_data=True)
orm_img.colorspace_settings.name = 'Non-Color'
orm_img.pixels.foreach_set(orm_pixels)
orm_img.filepath_raw = str(OUT / 'landmarks_orm.png')
orm_img.file_format = 'PNG'
orm_img.save()
orm_img.pack()

material = bpy.data.materials.new('Paris_Landmarks_Mat')
material.use_nodes = True
nodes = material.node_tree.nodes
links = material.node_tree.links
shader = nodes.get('Principled BSDF')

tex_node = nodes.new('ShaderNodeTexImage')
tex_node.image = atlas
links.new(tex_node.outputs['Color'], shader.inputs['Base Color'])

orm_node = nodes.new('ShaderNodeTexImage')
orm_node.image = orm_img
sep_node = nodes.new('ShaderNodeSeparateColor')
links.new(orm_node.outputs['Color'], sep_node.inputs['Color'])
links.new(sep_node.outputs['Green'], shader.inputs['Roughness'])
links.new(sep_node.outputs['Blue'], shader.inputs['Metallic'])

norm_tex_node = nodes.new('ShaderNodeTexImage')
norm_tex_node.image = norm_img
norm_map_node = nodes.new('ShaderNodeNormalMap')
norm_map_node.inputs['Strength'].default_value = 1.0
links.new(norm_tex_node.outputs['Color'], norm_map_node.inputs['Color'])
links.new(norm_map_node.outputs['Normal'], shader.inputs['Normal'])


class MeshBuilder:
    """Builds a mesh in game coordinates (gx=East, gy=Up, gz=South) and converts to Blender (gx, -gz, gy)."""

    def __init__(self, name):
        self.name = name
        self.verts = []
        self.faces = []
        self.tiles = []

    def v(self, gx, gy, gz):
        idx = len(self.verts)
        self.verts.append((float(gx), float(-gz), float(gy)))
        return idx

    def quad(self, p0, p1, p2, p3, tile):
        # Points given in counter-clockwise order when viewed from outside in game coords (right-handed X=East, Y=Up, Z=South)
        i0 = self.v(*p0)
        i1 = self.v(*p1)
        i2 = self.v(*p2)
        i3 = self.v(*p3)
        self.faces.append((i0, i1, i2, i3))
        self.tiles.append(tile)

    def tri(self, p0, p1, p2, tile):
        i0 = self.v(*p0)
        i1 = self.v(*p1)
        i2 = self.v(*p2)
        self.faces.append((i0, i1, i2))
        self.tiles.append(tile)

    def box(self, cx, y0, cz, sx, sy, sz, tile, top_tile=None, bottom=False):
        """Axis-aligned box with base at y0, height sy, centered at (cx, cz)."""
        hx, hz = sx * 0.5, sz * 0.5
        x0, x1 = cx - hx, cx + hx
        z0, z1 = cz - hz, cz + hz
        y1 = y0 + sy
        tt = tile if top_tile is None else top_tile
        # South (+Z)
        self.quad((x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1), tile)
        # North (-Z)
        self.quad((x1, y0, z0), (x0, y0, z0), (x0, y1, z0), (x1, y1, z0), tile)
        # East (+X)
        self.quad((x1, y0, z1), (x1, y0, z0), (x1, y1, z0), (x1, y1, z1), tile)
        # West (-X)
        self.quad((x0, y0, z0), (x0, y0, z1), (x0, y1, z1), (x0, y1, z0), tile)
        # Top (+Y)
        self.quad((x0, y1, z1), (x1, y1, z1), (x1, y1, z0), (x0, y1, z0), tt)
        if bottom:
            self.quad((x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1), tile)

    def frustum(self, cx0, cz0, sx0, sz0, y0, cx1, cz1, sx1, sz1, y1, tile, top_tile=None, cap_top=True):
        """Tapered/slanted rectangular frustum from y0 to y1."""
        b00 = (cx0 - sx0 * 0.5, y0, cz0 - sz0 * 0.5)
        b10 = (cx0 + sx0 * 0.5, y0, cz0 - sz0 * 0.5)
        b11 = (cx0 + sx0 * 0.5, y0, cz0 + sz0 * 0.5)
        b01 = (cx0 - sx0 * 0.5, y0, cz0 + sz0 * 0.5)

        t00 = (cx1 - sx1 * 0.5, y1, cz1 - sz1 * 0.5)
        t10 = (cx1 + sx1 * 0.5, y1, cz1 - sz1 * 0.5)
        t11 = (cx1 + sx1 * 0.5, y1, cz1 + sz1 * 0.5)
        t01 = (cx1 - sx1 * 0.5, y1, cz1 + sz1 * 0.5)

        self.quad(b01, b11, t11, t01, tile)  # South
        self.quad(b10, b00, t00, t10, tile)  # North
        self.quad(b11, b10, t10, t11, tile)  # East
        self.quad(b00, b01, t01, t00, tile)  # West
        if cap_top:
            self.quad(t01, t11, t10, t00, tile if top_tile is None else top_tile)

    def pyramid(self, cx, y0, cz, sx, sy, sz, tile):
        hx, hz = sx * 0.5, sz * 0.5
        b00 = (cx - hx, y0, cz - hz)
        b10 = (cx + hx, y0, cz - hz)
        b11 = (cx + hx, y0, cz + hz)
        b01 = (cx - hx, y0, cz + hz)
        tip = (cx, y0 + sy, cz)
        self.tri(b01, b11, tip, tile)  # South
        self.tri(b10, b00, tip, tile)  # North
        self.tri(b11, b10, tip, tile)  # East
        self.tri(b00, b01, tip, tile)  # West

    def pitched_roof_x(self, cx, y0, cz, sx, sy, sz, roof_tile, gable_tile=None):
        """Gable roof running along X (east-west ridge)."""
        hx, hz = sx * 0.5, sz * 0.5
        gt = roof_tile if gable_tile is None else gable_tile
        sw = (cx - hx, y0, cz + hz)
        se = (cx + hx, y0, cz + hz)
        nw = (cx - hx, y0, cz - hz)
        ne = (cx + hx, y0, cz - hz)
        rw = (cx - hx, y0 + sy, cz)
        re = (cx + hx, y0 + sy, cz)
        self.quad(sw, se, re, rw, roof_tile)  # South slope
        self.quad(ne, nw, rw, re, roof_tile)  # North slope
        self.tri( nw, sw, rw, gt)             # West gable
        self.tri( se, ne, re, gt)             # East gable

    def pitched_roof_z(self, cx, y0, cz, sx, sy, sz, roof_tile, gable_tile=None):
        """Gable roof running along Z (north-south ridge)."""
        hx, hz = sx * 0.5, sz * 0.5
        gt = roof_tile if gable_tile is None else gable_tile
        sw = (cx - hx, y0, cz + hz)
        se = (cx + hx, y0, cz + hz)
        nw = (cx - hx, y0, cz - hz)
        ne = (cx + hx, y0, cz - hz)
        rs = (cx, y0 + sy, cz + hz)
        rn = (cx, y0 + sy, cz - hz)
        self.quad(se, ne, rn, rs, roof_tile)  # East slope
        self.quad(nw, sw, rs, rn, roof_tile)  # West slope
        self.tri( sw, se, rs, gt)             # South gable
        self.tri( ne, nw, rn, gt)             # North gable

    def cylinder(self, cx, y0, cz, r0, r1, sy, segs, tile, top_tile=None, cap_top=True):
        y1 = y0 + sy
        ring0 = []
        ring1 = []
        for i in range(segs):
            a = (i / segs) * math.tau
            ca, sa = math.cos(a), math.sin(a)
            ring0.append((cx + ca * r0, y0, cz + sa * r0))
            ring1.append((cx + ca * r1, y1, cz + sa * r1))
        for i in range(segs):
            j = (i + 1) % segs
            self.quad(ring0[j], ring0[i], ring1[i], ring1[j], tile)
        if cap_top and r1 > 1e-4:
            tt = tile if top_tile is None else top_tile
            top_center = (cx, y1, cz)
            for i in range(segs):
                j = (i + 1) % segs
                self.tri(ring1[j], ring1[i], top_center, tt)

    def dome(self, cx, y0, cz, rx, ry, rz, segs, rings, tile):
        for r in range(rings):
            t0 = (r / rings) * (math.pi * 0.5)
            t1 = ((r + 1) / rings) * (math.pi * 0.5)
            y_a = y0 + math.sin(t0) * ry
            y_b = y0 + math.sin(t1) * ry
            ca, cb = math.cos(t0), math.cos(t1)
            for i in range(segs):
                a0 = (i / segs) * math.tau
                a1 = ((i + 1) / segs) * math.tau
                p00 = (cx + math.cos(a0) * rx * ca, y_a, cz + math.sin(a0) * rz * ca)
                p10 = (cx + math.cos(a1) * rx * ca, y_a, cz + math.sin(a1) * rz * ca)
                p11 = (cx + math.cos(a1) * rx * cb, y_b, cz + math.sin(a1) * rz * cb)
                p01 = (cx + math.cos(a0) * rx * cb, y_b, cz + math.sin(a0) * rz * cb)
                if r == rings - 1:
                    self.tri(p10, p00, (cx, y0 + ry, cz), tile)
                else:
                    self.quad(p10, p00, p01, p11, tile)

    def beam(self, p0, p1, thickness, tile):
        """Rectangular strut between 3D points p0 and p1."""
        v0 = Vector(p0)
        v1 = Vector(p1)
        d = v1 - v0
        if d.length < 1e-5:
            return
        dn = d.normalized()
        up = Vector((0, 1, 0)) if abs(dn.y) < 0.9 else Vector((1, 0, 0))
        s = dn.cross(up).normalized() * (thickness * 0.5)
        u = s.cross(dn).normalized() * (thickness * 0.5)
        b0 = tuple(v0 - s - u)
        b1 = tuple(v0 + s - u)
        b2 = tuple(v0 + s + u)
        b3 = tuple(v0 - s + u)
        t0 = tuple(v1 - s - u)
        t1 = tuple(v1 + s - u)
        t2 = tuple(v1 + s + u)
        t3 = tuple(v1 - s + u)
        self.quad(b0, b1, t1, t0, tile)
        self.quad(b1, b2, t2, t1, tile)
        self.quad(b2, b3, t3, t2, tile)
        self.quad(b3, b0, t0, t3, tile)

    def window_row_z(self, cx0, cx1, count, y, z_face, w, h, south=True, tile=14):
        """Adds recessed or slightly proud lit window panels on a North/South wall."""
        offset = 0.025 if south else -0.025
        z = z_face + offset
        for i in range(count):
            t = (i + 0.5) / count
            x = cx0 + (cx1 - cx0) * t
            x0, x1 = x - w * 0.5, x + w * 0.5
            y0, y1 = y - h * 0.5, y + h * 0.5
            if south:
                self.quad((x0, y0, z), (x1, y0, z), (x1, y1, z), (x0, y1, z), tile)
            else:
                self.quad((x1, y0, z), (x0, y0, z), (x0, y1, z), (x1, y1, z), tile)

    def finish(self):
        mesh = bpy.data.meshes.new(f'{self.name}_Mesh')
        mesh.from_pydata(self.verts, [], self.faces)
        mesh.update()
        uv_layer = mesh.uv_layers.new(name='UVMap')
        quad_uvs = [(0.06, 0.06), (0.94, 0.06), (0.94, 0.94), (0.06, 0.94)]
        tri_uvs = [(0.06, 0.06), (0.94, 0.06), (0.50, 0.94)]
        for poly, tid in zip(mesh.polygons, self.tiles):
            u_off = (tid % 4) * 0.25
            v_off = (tid // 4) * 0.25
            uv_set = tri_uvs if len(poly.loop_indices) == 3 else quad_uvs
            for idx, loop_idx in enumerate(poly.loop_indices):
                lu, lv = uv_set[idx % len(uv_set)]
                uv_layer.data[loop_idx].uv = (u_off + lu * 0.25, v_off + lv * 0.25)
        mesh.materials.append(material)
        obj = bpy.data.objects.new(self.name, mesh)
        scene.collection.objects.link(obj)
        obj.data.calc_loop_triangles()
        return obj, len(obj.data.loop_triangles)


def build_elysee():
    """ELYSEE: 4x2 cells (8.0m x 4.0m), height ~4.4m, faces South (+Z)."""
    b = MeshBuilder('ELYSEE')
    # Paved stone plinth + courtyard (7.8 x 3.8)
    b.box(0, 0.0, 0, 7.8, 0.22, 3.8, 15, top_tile=15)
    # Main north corps de logis
    b.box(0, 0.22, -0.65, 7.2, 2.15, 2.1, 0, top_tile=1)
    b.box(0, 1.32, -0.65, 7.32, 0.14, 2.22, 1)  # Belt course
    b.box(0, 2.30, -0.65, 7.38, 0.16, 2.28, 1)  # Cornice
    # Mansard roof on main corps
    b.frustum(0, -0.65, 7.2, 2.1, 2.46, 0, -0.65, 6.3, 1.35, 3.32, 3, top_tile=5)
    # East and West courtyard wings
    for sx in (-1, 1):
        wx = sx * 2.85
        b.box(wx, 0.22, 0.72, 1.5, 1.85, 1.9, 0, top_tile=1)
        b.box(wx, 2.02, 0.72, 1.58, 0.14, 1.98, 1)
        b.frustum(wx, 0.72, 1.5, 1.9, 2.16, wx, 0.72, 1.05, 1.35, 2.82, 3, top_tile=5)
        b.window_row_z(wx - 0.55, wx + 0.55, 2, 1.15, 1.67, 0.32, 0.55, south=True, tile=14)
    # Central classical portico + 4 columns + triangular pediment facing South
    b.box(0, 0.22, 0.58, 2.5, 0.18, 0.65, 1)
    for cx in (-0.95, -0.32, 0.32, 0.95):
        b.cylinder(cx, 0.40, 0.78, 0.13, 0.11, 1.85, 10, 2)
    b.box(0, 2.25, 0.62, 2.6, 0.22, 0.72, 1)
    b.pitched_roof_z(0, 2.47, 0.62, 2.65, 0.52, 0.74, 3, gable_tile=2)
    # Central clock / ceremonial dome & French tricolour flagpole
    b.frustum(0, -0.65, 1.85, 1.35, 3.32, 0, -0.65, 1.35, 0.95, 3.72, 3, top_tile=5)
    b.cylinder(0, 3.72, -0.65, 0.04, 0.03, 0.78, 8, 7)
    # French Tricolour flag (Blue, White, Red panels)
    b.box(0.14, 4.18, -0.65, 0.22, 0.28, 0.04, 13)
    b.box(0.36, 4.18, -0.65, 0.22, 0.28, 0.04, 2)
    b.box(0.58, 4.18, -0.65, 0.22, 0.28, 0.04, 12)
    # South courtyard iron screen & ceremonial gateway piers
    for sx in (-1, 1):
        b.box(sx * 0.85, 0.22, 1.65, 0.32, 1.15, 0.32, 1, top_tile=7)
        b.box(sx * 1.55, 0.22, 1.65, 1.05, 0.55, 0.14, 5)
    # Lit palace windows
    b.window_row_z(-2.1, 2.1, 5, 0.95, 0.40, 0.34, 0.55, south=True, tile=14)
    b.window_row_z(-2.1, 2.1, 5, 1.78, 0.40, 0.34, 0.48, south=True, tile=14)
    b.window_row_z(-3.1, 3.1, 7, 1.05, -1.70, 0.34, 0.55, south=False, tile=14)
    b.window_row_z(-3.1, 3.1, 7, 1.82, -1.70, 0.34, 0.48, south=False, tile=14)
    return b.finish()


def build_elysee_ruined():
    """ELYSEE_RUINED: 4x2 cells (8.0m x 4.0m), height <= 3.0m."""
    b = MeshBuilder('ELYSEE_RUINED')
    b.box(0, 0.0, 0, 7.8, 0.20, 3.8, 11, top_tile=11)
    # Broken wall stumps of main corps and wings
    b.box(-1.8, 0.20, -0.65, 3.1, 1.25, 1.9, 11, top_tile=1)
    b.box(1.9, 0.20, -0.65, 2.8, 0.95, 1.85, 11, top_tile=1)
    b.box(-2.85, 0.20, 0.72, 1.45, 1.05, 1.75, 1, top_tile=11)
    b.box(2.85, 0.20, 0.72, 1.45, 0.72, 1.75, 11, top_tile=11)
    # Jagged roof/wall fragments & toppled columns
    b.frustum(-2.1, -0.65, 2.4, 1.5, 1.45, -2.3, -0.7, 1.2, 0.8, 2.35, 11, top_tile=3)
    b.frustum(2.0, -0.65, 2.0, 1.4, 1.15, 2.2, -0.6, 0.9, 0.7, 1.85, 1, top_tile=11)
    for cx, h in ((-0.95, 1.35), (-0.32, 0.75), (0.32, 0.45), (0.95, 1.10)):
        b.cylinder(cx, 0.22, 0.78, 0.13, 0.12, h, 8, 1, top_tile=11)
    # Rubble mounds and glowing embers in the courtyard
    rng_r = random.Random(901)
    for _ in range(18):
        rx = rng_r.uniform(-3.2, 3.2)
        rz = rng_r.uniform(-1.4, 1.4)
        rw = rng_r.uniform(0.45, 0.95)
        rh = rng_r.uniform(0.22, 0.68)
        b.pyramid(rx, 0.18, rz, rw, rh, rw, 11 if rng_r.random() < 0.7 else 1)
    b.box(0.1, 0.20, -0.3, 1.2, 0.18, 0.9, 12, top_tile=7)  # Smoldering core
    return b.finish()


def build_eiffel_tower():
    """EIFFEL_TOWER: 3x3 cells (6.0m x 6.0m), height 13.0m.
    Corner cells at (±2.0, ±2.0) hold the four legs; center cross (-1..1) is open to y=2.65m!
    """
    b = MeshBuilder('EIFFEL_TOWER')
    # 4 corner stone plinths strictly inside the 4 corner cells (centers at ±2.0, width 1.50 -> spans ±1.25..±2.75)
    leg_tier0 = []
    leg_tier1 = []
    leg_tier2 = []
    for sx in (-1, 1):
        for sz in (-1, 1):
            bx, bz = sx * 2.05, sz * 2.05
            b.box(bx, 0.0, bz, 1.42, 0.48, 1.42, 1, top_tile=0)
            b.frustum(bx, bz, 1.22, 1.22, 0.48, sx * 1.92, sz * 1.92, 0.96, 0.96, 1.15, 0, top_tile=4)
            # Lower iron leg frustum up to 1st deck (y=1.15 -> 3.85)
            b.frustum(sx * 1.90, sz * 1.90, 0.88, 0.88, 1.15, sx * 1.22, sz * 1.22, 0.64, 0.64, 3.85, 4)
            # Mid iron leg frustum up to 2nd deck (y=4.20 -> 7.35)
            b.frustum(sx * 1.12, sz * 1.12, 0.56, 0.56, 4.20, sx * 0.56, sz * 0.56, 0.42, 0.42, 7.35, 4)
            leg_tier0.append((sx * 1.85, 1.25, sz * 1.85))
            leg_tier1.append((sx * 1.22, 3.80, sz * 1.22))
            leg_tier2.append((sx * 0.56, 7.30, sz * 0.56))

    # Sweeping ornamental arches between the 4 legs (all above y=2.55m so tanks pass cleanly underneath!)
    for axis in ('x', 'z'):
        for side in (-1, 1):
            segs = 10
            for i in range(segs):
                t0 = -1.0 + 2.0 * (i / segs)
                t1 = -1.0 + 2.0 * ((i + 1) / segs)
                span0 = t0 * 1.55
                span1 = t1 * 1.55
                y0 = 2.55 + (1.0 - t0 * t0) * 1.05
                y1 = 2.55 + (1.0 - t1 * t1) * 1.05
                fixed = side * 1.55
                p0 = (span0, y0, fixed) if axis == 'x' else (fixed, y0, span0)
                p1 = (span1, y1, fixed) if axis == 'x' else (fixed, y1, span1)
                b.beam(p0, p1, 0.16, 4)

    # First platform deck (y = 3.85..4.25)
    b.box(0, 3.82, 0, 3.55, 0.26, 3.55, 4, top_tile=5, bottom=True)
    b.box(0, 4.08, 0, 3.72, 0.16, 3.72, 1, top_tile=4, bottom=True)
    b.window_row_z(-1.4, 1.4, 6, 4.00, 1.86, 0.28, 0.12, south=True, tile=14)
    b.window_row_z(-1.4, 1.4, 6, 4.00, -1.86, 0.28, 0.12, south=False, tile=14)

    # Diagonal cross-bracing between 1st and 2nd decks
    for side in (-1, 1):
        b.beam((-1.05, 4.25, side * 1.05), (0.52, 7.30, side * 0.52), 0.12, 4)
        b.beam((1.05, 4.25, side * 1.05), (-0.52, 7.30, side * 0.52), 0.12, 4)
        b.beam((side * 1.05, 4.25, -1.05), (side * 0.52, 7.30, 0.52), 0.12, 4)
        b.beam((side * 1.05, 4.25, 1.05), (side * 0.52, 7.30, -0.52), 0.12, 4)

    # Second platform deck (y = 7.35..7.72)
    b.box(0, 7.32, 0, 2.05, 0.24, 2.05, 4, top_tile=5, bottom=True)
    b.box(0, 7.56, 0, 2.18, 0.14, 2.18, 1, top_tile=4, bottom=True)

    # Upper lattice shaft (y = 7.70..11.35) with intermediate horizontal collars
    b.frustum(0, 0, 1.28, 1.28, 7.70, 0, 0, 0.58, 0.58, 11.35, 4)
    for yh, w in ((8.6, 1.12), (9.5, 0.94), (10.4, 0.78)):
        b.box(0, yh, 0, w, 0.10, w, 5, bottom=True)

    # Summit observation gallery, cupola, golden beacon, and tall antenna spire to 13.0m
    b.box(0, 11.35, 0, 0.86, 0.22, 0.86, 1, top_tile=4, bottom=True)
    b.cylinder(0, 11.57, 0, 0.34, 0.26, 0.45, 12, 4)
    b.dome(0, 12.02, 0, 0.26, 0.22, 0.26, 12, 4, 7)
    b.cylinder(0, 12.24, 0, 0.05, 0.015, 0.76, 8, 7)
    return b.finish()


def build_arc_de_triomphe():
    """ARC_DE_TRIOMPHE: 3x2 cells (6.0m x 4.0m), height 6.0m.
    West/East pillars in cols 0 and 2 (x in [-2.85..-1.05] and [1.05..2.85]);
    Central N-S vault (x in [-1.05..1.05]) open up to y=3.35m!
    """
    b = MeshBuilder('ARC_DE_TRIOMPHE')
    for sx in (-1, 1):
        px = sx * 1.95
        # Plinth base
        b.box(px, 0.0, 0.0, 1.76, 0.42, 3.45, 1, top_tile=0)
        # Main pillar shaft with transverse N-S minor arch cutout look
        b.box(px, 0.42, 0.0, 1.64, 3.05, 3.25, 0, top_tile=0)
        # Sculpted heroic high-relief panels on South and North faces (La Marseillaise)
        b.box(px, 0.95, 1.66, 0.92, 1.55, 0.12, 2)
        b.box(px, 0.95, -1.66, 0.92, 1.55, 0.12, 2)
        # Impost cornice band around each pillar
        b.box(px, 2.75, 0.0, 1.78, 0.18, 3.38, 1)

    # Vaulted arch ring spanning across the central passage (above y=3.15m)
    segs = 8
    for i in range(segs):
        a0 = (i / segs) * math.pi
        a1 = ((i + 1) / segs) * math.pi
        xm = -math.cos((a0 + a1) * 0.5) * 0.95
        ym = 2.65 + math.sin((a0 + a1) * 0.5) * 0.78
        if ym >= 3.12:
            b.box(xm, ym, 0.0, 0.42, 0.35, 3.22, 1, bottom=True)

    # Main entablature, sculpted frieze, and heavy dentil cornice spanning full width (y = 3.45..4.55)
    b.box(0, 3.45, 0, 5.62, 0.32, 3.42, 1, bottom=True)
    b.box(0, 3.77, 0, 5.48, 0.48, 3.28, 2)  # Frieze band
    b.box(0, 4.25, 0, 5.82, 0.28, 3.62, 1, top_tile=0, bottom=True)
    # Attic story with 30 engraved shields + rooftop balustrade (y = 4.53..5.88)
    b.box(0, 4.53, 0, 5.36, 1.05, 3.12, 0, top_tile=15)
    for i in range(7):
        sx = -2.1 + i * 0.7
        b.box(sx, 5.02, 1.59, 0.28, 0.32, 0.06, 7)
        b.box(sx, 5.02, -1.59, 0.28, 0.32, 0.06, 7)
    b.box(0, 5.58, 0, 5.52, 0.24, 3.28, 1, top_tile=15)
    # Tomb of the Unknown Soldier + Eternal Flame flush in the center of the vault (drive-over safe)
    b.cylinder(0, 0.0, 0, 0.48, 0.42, 0.06, 12, 1)
    b.cylinder(0, 0.06, 0, 0.18, 0.06, 0.12, 8, 7)
    return b.finish()


def build_notre_dame():
    """NOTRE_DAME: 4x2 cells (8.0m x 4.0m), height 8.0m, West facade at -X."""
    b = MeshBuilder('NOTRE_DAME')
    # Stepped parvis stone foundation
    b.box(0, 0.0, 0, 7.75, 0.26, 3.75, 1, top_tile=15)
    # Main nave and choir body
    b.box(0.35, 0.26, 0, 5.55, 2.75, 2.55, 0, top_tile=1)
    # Semicircular east apse (+X)
    b.cylinder(3.12, 0.26, 0, 1.25, 1.20, 2.55, 12, 0, top_tile=5)
    b.cylinder(3.12, 2.81, 0, 1.22, 0.10, 0.85, 12, 5)
    # North-South transept crossing at x = 0.65
    b.box(0.65, 0.26, 0, 1.65, 2.82, 3.45, 0, top_tile=1)
    b.pitched_roof_z(0.65, 3.08, 0, 1.62, 1.05, 3.45, 5, gable_tile=0)
    # Pitched lead roof along the nave
    b.pitched_roof_x(0.35, 3.01, 0, 5.55, 1.12, 2.52, 5, gable_tile=0)

    # Twin West Bell Towers (x = -2.85, z = ±0.98) rising to y = 5.65m
    for sz in (-1, 1):
        tz = sz * 0.98
        b.box(-2.85, 0.26, tz, 1.48, 5.20, 1.42, 0, top_tile=1)
        b.box(-2.85, 2.25, tz, 1.56, 0.16, 1.50, 1)  # Gallery of Kings band
        b.box(-2.85, 3.65, tz, 1.56, 0.16, 1.50, 1)  # Rose level cornice
        b.box(-2.85, 5.42, tz, 1.60, 0.22, 1.54, 1, top_tile=15)
        # Tall louvered belfry lancets on West face
        b.box(-3.60, 4.50, tz - 0.24, 0.06, 1.15, 0.26, 3)
        b.box(-3.60, 4.50, tz + 0.24, 0.06, 1.15, 0.26, 3)

    # Central West facade link between towers + 3 Gothic portals + Great Rose Window
    b.box(-2.85, 0.26, 0, 1.38, 3.60, 0.62, 0, top_tile=1)
    for pz, ph in ((-0.98, 1.15), (0.0, 1.32), (0.98, 1.15)):
        b.box(-3.60, 0.26, pz, 0.14, ph, 0.58, 1)
        b.box(-3.64, 0.26, pz, 0.08, ph - 0.18, 0.38, 4)
    # West Rose Window + North/South Transept Rose Windows
    for rx, ry, rz, axis in ((-3.56, 2.95, 0.0, 'x'), (0.65, 2.35, 1.74, 'z'), (0.65, 2.35, -1.74, 'z')):
        if axis == 'x':
            b.box(rx, ry, rz, 0.10, 0.88, 0.88, 13)
            b.box(rx - 0.02, ry, rz, 0.08, 0.36, 0.36, 7)
        else:
            b.box(rx, ry, rz, 0.84, 0.84, 0.10, 13)
            b.box(rx, ry, rz + (0.02 if rz > 0 else -0.02), 0.34, 0.34, 0.08, 7)

    # Exterior Flying Buttresses along North and South flanks
    for bx in (-1.35, -0.45, 1.75, 2.55):
        for sz in (-1, 1):
            b.box(bx, 0.26, sz * 1.62, 0.28, 2.25, 0.32, 1)
            b.beam((bx, 2.15, sz * 1.58), (bx, 2.85, sz * 1.22), 0.18, 0)

    # Viollet-le-Duc Crossing Flèche (spire) rising to 8.0m
    b.frustum(0.65, 0, 0.68, 0.68, 4.05, 0.65, 0, 0.44, 0.44, 5.35, 5)
    b.frustum(0.65, 0, 0.42, 0.42, 5.35, 0.65, 0, 0.06, 0.06, 7.75, 5)
    b.box(0.65, 7.75, 0, 0.08, 0.25, 0.08, 7)
    return b.finish()


def build_louvre_pyramid():
    """LOUVRE_PYRAMID: 2x2 cells (4.0m x 4.0m), height 4.0m."""
    b = MeshBuilder('LOUVRE_PYRAMID')
    # Cour Napoléon limestone plaza + low perimeter curb
    b.box(0, 0.0, 0, 3.88, 0.18, 3.88, 1, top_tile=15)
    # Surrounding reflecting water basins
    for sx in (-1, 1):
        for sz in (-1, 1):
            b.box(sx * 1.22, 0.18, sz * 1.22, 1.15, 0.06, 1.15, 1, top_tile=9)
    # Warm golden interior core visible inside the pyramid
    b.pyramid(0, 0.20, 0, 2.15, 2.55, 2.15, 14)
    # Main glass pyramid (3.10m base, apex at y = 3.95m)
    b.pyramid(0, 0.22, 0, 3.10, 3.73, 3.10, 6)
    # Crisscrossing structural steel ridge & diamond lattice ribs on all 4 faces
    apex = (0.0, 3.97, 0.0)
    corners = [(-1.56, 0.22, -1.56), (1.56, 0.22, -1.56), (1.56, 0.22, 1.56), (-1.56, 0.22, 1.56)]
    for c in corners:
        b.beam(c, apex, 0.075, 5)
    for level in (0.28, 0.55, 0.80):
        w = 1.56 * (1.0 - level)
        y = 0.22 + 3.73 * level
        ring = [(-w, y, -w), (w, y, -w), (w, y, w), (-w, y, w)]
        for i in range(4):
            b.beam(ring[i], ring[(i + 1) % 4], 0.055, 5)
    return b.finish()


def build_sacre_coeur():
    """SACRE_COEUR: 3x2 cells (6.0m x 4.0m), height 8.0m, faces South (+Z)."""
    b = MeshBuilder('SACRE_COEUR')
    # Montmartre stepped white travertine terrace
    b.box(0, 0.0, 0, 5.75, 0.35, 3.75, 1, top_tile=2)
    b.box(0, 0.35, -0.1, 5.20, 0.32, 3.35, 2, top_tile=2)
    # Grand front stairway facing South
    for step in range(4):
        b.box(0, step * 0.16, 1.55 - step * 0.16, 2.4, 0.16, 0.32, 15, top_tile=2)
    # Main Romano-Byzantine basilica body in gleaming white travertine
    b.box(0, 0.67, -0.15, 4.45, 2.45, 2.65, 2, top_tile=1)
    # South triple-arched entrance portico + equestrian statues on pedestals
    b.box(0, 0.67, 1.25, 2.55, 2.15, 0.65, 2, top_tile=1)
    for px in (-0.75, 0.0, 0.75):
        b.box(px, 0.67, 1.59, 0.42, 1.35, 0.08, 5)
    for sx in (-1, 1):
        b.box(sx * 1.15, 2.82, 1.35, 0.34, 0.55, 0.42, 4, top_tile=7)
    # Central tall colonnaded drum + elongated ovoid Romano-Byzantine dome + lantern (to 8.0m)
    b.cylinder(0, 3.12, -0.15, 1.28, 1.22, 1.55, 16, 2)
    b.dome(0, 4.67, -0.15, 1.22, 2.35, 1.22, 16, 6, 2)
    b.cylinder(0, 6.95, -0.15, 0.32, 0.28, 0.62, 10, 2)
    b.dome(0, 7.57, -0.15, 0.28, 0.43, 0.28, 10, 3, 7)
    # Four flanking corner cupolas
    for sx in (-1, 1):
        for sz in (-1, 1):
            dx, dz = sx * 1.55, -0.15 + sz * 0.82
            b.cylinder(dx, 3.12, dz, 0.55, 0.52, 0.85, 12, 2)
            b.dome(dx, 3.97, dz, 0.52, 0.95, 0.52, 12, 4, 2)
            b.cylinder(dx, 4.92, dz, 0.12, 0.04, 0.35, 8, 7)
    # North square campanile bell tower (Savoyarde bell tower)
    b.box(0, 0.67, -1.52, 1.18, 4.65, 0.85, 2, top_tile=1)
    b.dome(0, 5.32, -1.52, 0.52, 0.78, 0.42, 10, 4, 2)
    return b.finish()


def build_concorde_obelisk():
    """CONCORDE_OBELISK: 1x1 cell (2.0m x 2.0m), height 7.0m."""
    b = MeshBuilder('CONCORDE_OBELISK')
    # Octagonal Place de la Concorde paving + stone stepped base
    b.cylinder(0, 0.0, 0, 0.92, 0.88, 0.22, 8, 15, top_tile=1)
    b.box(0, 0.22, 0, 1.22, 0.38, 1.22, 1, top_tile=0)
    b.frustum(0, 0, 0.98, 0.98, 0.60, 0, 0, 0.76, 0.76, 1.85, 0, top_tile=7)
    # Gilded diagram plaque band on pedestal
    b.box(0, 1.15, 0, 0.88, 0.32, 0.88, 7)
    # Monolithic Luxor pink granite obelisk shaft (y = 1.85..6.15)
    b.frustum(0, 0, 0.62, 0.62, 1.85, 0, 0, 0.38, 0.38, 6.15, 8, cap_top=False)
    # Gleaming gold-leaf pyramidion cap (y = 6.15..7.00)
    b.pyramid(0, 6.15, 0, 0.38, 0.85, 0.38, 7)
    return b.finish()


def build_bridge_deck():
    """BRIDGE_DECK: 1x1 cell (2.0m x 2.0m), height ~1.2m.
    Passable roadway runs N-S (along Z); stone balustrades & lamps sit on E/W edges (x = ±0.88).
    """
    b = MeshBuilder('BRIDGE_DECK')
    # Low stone roadway slab (y = 0..0.06) so tanks drive smoothly without clipping
    b.box(0, -0.18, 0, 2.0, 0.24, 2.0, 15, top_tile=15)
    # Carved stone side arches under the deck + East/West balustrades
    for sx in (-1, 1):
        bx = sx * 0.89
        b.box(bx, 0.06, 0, 0.20, 0.42, 2.0, 0, top_tile=1)
        b.box(bx, 0.48, 0, 0.24, 0.09, 2.0, 1, top_tile=0)
        # Ornate Pont Alexandre III style pedestal + lamp post at center of balustrade
        b.box(bx, 0.57, 0, 0.26, 0.22, 0.28, 0, top_tile=7)
        b.cylinder(bx, 0.79, 0, 0.045, 0.035, 0.32, 8, 5)
        b.dome(bx, 1.08, 0, 0.11, 0.12, 0.11, 8, 3, 14)
    return b.finish()


def build_mine_sign():
    """MINE_SIGN: warning post with red/white DANGER MINES triangle (height 1.35m)."""
    b = MeshBuilder('MINE_SIGN')
    b.cylinder(0, 0.0, 0, 0.22, 0.18, 0.14, 8, 1)
    b.cylinder(0, 0.14, 0, 0.04, 0.035, 0.92, 8, 5)
    # Red warning triangle board + white inner danger emblem facing both N and S
    b.box(0, 0.96, 0, 0.52, 0.38, 0.05, 12, top_tile=12)
    b.box(0, 1.02, 0, 0.26, 0.18, 0.065, 2, top_tile=2)
    b.box(0, 1.34, 0, 0.16, 0.08, 0.05, 7)
    return b.finish()


BUILDERS = [
    build_elysee,
    build_elysee_ruined,
    build_eiffel_tower,
    build_arc_de_triomphe,
    build_notre_dame,
    build_louvre_pyramid,
    build_sacre_coeur,
    build_concorde_obelisk,
    build_bridge_deck,
    build_mine_sign,
]

built_objects = []
manifest = {'landmarks': []}
for fn in BUILDERS:
    obj, tris = fn()
    built_objects.append(obj)
    manifest['landmarks'].append({'name': obj.name, 'triangles': tris})

# Export all landmark meshes at origin in a single GLB
bpy.ops.object.select_all(action='DESELECT')
for obj in built_objects:
    obj.location = (0, 0, 0)
    obj.select_set(True)
bpy.context.view_layer.objects.active = built_objects[0]

repo_root = Path(__file__).resolve().parents[3]
public_glb_dir = repo_root / 'public' / 'models' / 'landmarks'
public_glb_dir.mkdir(parents=True, exist_ok=True)
glb_path = public_glb_dir / 'paris_landmarks.glb'

bpy.ops.export_scene.gltf(
    filepath=str(glb_path),
    export_format='GLB',
    use_selection=True,
    export_apply=True,
)

# Arrange objects in a showcase grid for the preview render
offsets = [
    (-9.0,  4.0),  # ELYSEE
    (-9.0, -3.5),  # ELYSEE_RUINED
    (-2.0,  3.5),  # EIFFEL_TOWER
    (-2.0, -4.0),  # ARC_DE_TRIOMPHE
    ( 5.5,  4.5),  # NOTRE_DAME
    ( 4.5, -3.5),  # LOUVRE_PYRAMID
    (12.0,  4.0),  # SACRE_COEUR
    ( 9.0, -3.5),  # CONCORDE_OBELISK
    (12.0, -3.5),  # BRIDGE_DECK
    (14.5, -3.5),  # MINE_SIGN
]
for obj, (ox, oy) in zip(built_objects, offsets):
    obj.location = (ox, oy, 0)

bpy.ops.mesh.primitive_plane_add(size=120, location=(2, 0, -0.02))
ground = bpy.context.object
gmat = bpy.data.materials.new('Preview_Ground')
gmat.use_nodes = True
gmat.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = (0.08, 0.10, 0.14, 1)
ground.data.materials.append(gmat)

for pos, energy, sz in [((-10, -18, 22), 4500, 12), ((16, -12, 18), 3200, 10), ((2, 16, 15), 2200, 10)]:
    bpy.ops.object.light_add(type='AREA', location=pos)
    light = bpy.context.object
    light.data.energy = energy
    light.data.size = sz
    light.rotation_euler = (Vector((2, 0, 2)) - light.location).to_track_quat('-Z', 'Y').to_euler()

bpy.ops.object.camera_add(location=(2.5, -24.0, 17.5))
cam = bpy.context.object
cam.rotation_euler = (Vector((2.0, 0.0, 2.2)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
cam.data.type = 'ORTHO'
cam.data.ortho_scale = 31.0
scene.camera = cam
scene.render.filepath = str(OUT / 'landmarks_preview.png')
bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'paris_landmarks.blend'))
bpy.ops.render.render(write_still=True)

(OUT / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
print('PARIS_LANDMARKS_COMPLETE', json.dumps(manifest))
