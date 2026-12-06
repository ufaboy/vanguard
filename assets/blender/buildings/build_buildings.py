"""Build 1-story (5 damage stages) and 2-story (7 damage stages) modular building assets
with 8 intact facade/roof styles each, shared damaged concrete core geometry, and a single
1024x1024 BaseColor + ORM atlas.

Usage:
  "C:/Program Files/Blender Foundation/Blender 5.3/blender.exe" --background --factory-startup --python assets/blender/buildings/build_buildings.py -- <repo>/assets/blender/buildings
"""
import json
import math
from pathlib import Path
import random
import sys

import bmesh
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
scene.cycles.samples = 16
scene.cycles.use_denoising = True
scene.render.resolution_x = 1800
scene.render.resolution_y = 1000
scene.world.color = (0.06, 0.08, 0.12)
scene.view_settings.view_transform = 'AgX'

# 8x8 procedural PBR atlas (1024x1024, 64 material tiles of 128x128 each):
# Row 0 (0..7):   8x house1 (1-story) outer wall textures
# Row 1 (8..15):  8x house2 (2-story) outer wall textures
# Row 2 (16..23): 8x roof textures (4 pitched for house1, 4 flat/parapet for house2)
# Row 3 (24..31): shared structural/damage/window/rubble tiles
ATLAS_GRID = 8
TILE_RES = 128
ATLAS_SIZE = ATLAS_GRID * TILE_RES  # 1024

HOUSE1_WALL_COLORS = [
    ((0.64, 0.27, 0.19), 'brick'),     # 0: Classic red-ochre brick
    ((0.83, 0.78, 0.68), 'stucco'),    # 1: Warm cream stucco
    ((0.72, 0.44, 0.30), 'brick'),     # 2: Terracotta sandstone brick
    ((0.55, 0.64, 0.56), 'clapboard'), # 3: Sage-green clapboard
    ((0.46, 0.52, 0.60), 'brick'),     # 4: Slate-blue masonry
    ((0.80, 0.68, 0.44), 'stucco'),    # 5: Pale ochre townhouse plaster
    ((0.44, 0.28, 0.22), 'brick'),     # 6: Dark clinker brick
    ((0.86, 0.85, 0.81), 'stucco'),    # 7: Whitewashed limestone
]

HOUSE2_WALL_COLORS = [
    ((0.60, 0.62, 0.65), 'panel'),     # 8: Cool grey concrete panels
    ((0.76, 0.71, 0.62), 'ashlar'),    # 9: Warm beige limestone
    ((0.58, 0.32, 0.26), 'brick'),     # 10: Industrial red-brown brick
    ((0.32, 0.35, 0.40), 'panel'),     # 11: Modern charcoal concrete
    ((0.70, 0.64, 0.52), 'panel'),     # 12: Sand-ochre brutalist concrete
    ((0.40, 0.49, 0.57), 'ribbed'),    # 13: Steel-blue ribbed cladding
    ((0.72, 0.74, 0.73), 'ashlar'),    # 14: Pale ashlar stone block
    ((0.45, 0.48, 0.40), 'panel'),     # 15: Olive-drab reinforced concrete
]

ROOF_STYLES = [
    ((0.68, 0.29, 0.18), 'shingle'),   # 16: Terracotta clay tiles
    ((0.26, 0.28, 0.32), 'shingle'),   # 17: Dark slate shingles
    ((0.34, 0.40, 0.32), 'shingle'),   # 18: Moss-slate tiles
    ((0.48, 0.32, 0.24), 'shingle'),   # 19: Brown clay shingles
    ((0.22, 0.25, 0.29), 'membrane'),  # 20: Dark asphalt flat roof
    ((0.36, 0.38, 0.40), 'membrane'),  # 21: Grey concrete slab roof
    ((0.28, 0.33, 0.36), 'membrane'),  # 22: Blue-slate membrane
    ((0.35, 0.32, 0.28), 'membrane'),  # 23: Tar & gravel roof
]

SHARED_TILES = {
    24: ((0.44, 0.45, 0.46), 0.88, 0.04, 'stripped_concrete'),  # Stripped scorched concrete + blast hole
    25: ((0.34, 0.34, 0.36), 0.78, 0.05, 'plinth'),             # Dark stone plinth / cornice
    26: ((0.96, 0.80, 0.42), 0.18, 0.15, 'win_lit'),            # Warm lit window
    27: ((0.20, 0.30, 0.40), 0.12, 0.25, 'win_dark'),           # Dark unlit glass window
    28: ((0.24, 0.20, 0.17), 0.72, 0.05, 'win_broken'),         # Shattered / boarded window
    29: ((0.48, 0.47, 0.45), 0.88, 0.04, 'slab'),               # Exposed damaged concrete / floor slab
    30: ((0.38, 0.25, 0.15), 0.82, 0.02, 'rafter'),             # Exposed timber rafters
    31: ((0.36, 0.22, 0.18), 0.52, 0.72, 'rebar'),              # Rusted rebar / steel girder
    32: ((0.50, 0.54, 0.57), 0.38, 0.65, 'hvac'),               # Rooftop HVAC / metal
    33: ((0.14, 0.13, 0.13), 0.94, 0.02, 'soot'),               # Charred soot / scorch
    34: ((0.44, 0.38, 0.33), 0.92, 0.03, 'rubble'),             # Crushed concrete & brick rubble
    35: ((0.46, 0.47, 0.48), 0.88, 0.04, 'cracked_concrete'),   # Cracked concrete (no blast hole, for windowed walls)
    36: ((0.07, 0.07, 0.08), 0.92, 0.02, 'win_blown'),          # Blown-out window opening with scorched edges
    37: ((0.46, 0.47, 0.48), 0.88, 0.04, 'win_scorch_halo'),    # Seamless soot/scorch plume around blown-out windows
    # Iteration 2: 4x 1-story industrial / warehouse / office outer wall tiles (38..41)
    38: ((0.56, 0.60, 0.65), 0.46, 0.52, 'ind1_steel_warehouse'),
    39: ((0.54, 0.25, 0.20), 0.82, 0.06, 'ind1_factory_brick'),
    40: ((0.50, 0.52, 0.41), 0.54, 0.38, 'ind1_supply_depot'),
    41: ((0.72, 0.74, 0.76), 0.72, 0.08, 'ind1_site_office'),
    # Iteration 2: 4x 2-story industrial / warehouse / office outer wall tiles (42..45)
    42: ((0.28, 0.37, 0.46), 0.36, 0.55, 'ind2_office_curtain'),
    43: ((0.46, 0.30, 0.24), 0.48, 0.48, 'ind2_plant_cladding'),
    44: ((0.68, 0.65, 0.58), 0.74, 0.06, 'ind2_admin_precast'),
    45: ((0.35, 0.38, 0.43), 0.44, 0.50, 'ind2_logistics_panel'),
    # Iteration 2: Specialized doors, windows, and industrial roofs (46..50)
    46: ((0.38, 0.41, 0.45), 0.42, 0.65, 'cargo_door'),
    47: ((0.22, 0.38, 0.48), 0.14, 0.40, 'office_win'),
    48: ((0.42, 0.46, 0.50), 0.45, 0.55, 'ind_roof_steel'),
    49: ((0.36, 0.27, 0.24), 0.56, 0.42, 'ind_roof_rust'),
    50: ((0.35, 0.38, 0.33), 0.50, 0.45, 'ind_roof_depot'),
}

base_pixels = [0.0] * (ATLAS_SIZE * ATLAS_SIZE * 4)
orm_pixels = [0.0] * (ATLAS_SIZE * ATLAS_SIZE * 4)
rng = random.Random(20261117)

for y in range(ATLAS_SIZE):
    ty = y // TILE_RES
    ly = y % TILE_RES
    for x in range(ATLAS_SIZE):
        tx = x // TILE_RES
        lx = x % TILE_RES
        tid = ty * ATLAS_GRID + tx

        r, g, b = (0.5, 0.5, 0.5)
        rough, metal, ao = 0.80, 0.04, 1.0
        grain = rng.uniform(-0.024, 0.024)

        if tid < 8:
            (r, g, b), kind = HOUSE1_WALL_COLORS[tid]
            rough, metal = 0.82, 0.02
            if kind == 'brick':
                ch = 10
                ri, ry = ly // ch, ly % ch
                bw = 22
                cx = (lx + (ri % 2) * (bw // 2)) % bw
                bh = ((ri * 31 + ((lx + (ri % 2) * (bw // 2)) // bw) * 17 + tid * 7) % 13) / 13.0 - 0.5
                r += bh * 0.07
                g += bh * 0.04
                b += bh * 0.03
                if ry <= 1 or cx <= 1:
                    r, g, b = (0.55, 0.52, 0.48)
                    ao, rough = 0.66, 0.94
            elif kind == 'clapboard':
                if ly % 14 <= 1:
                    r *= 0.74
                    g *= 0.75
                    b *= 0.74
                    ao = 0.72
                r += grain
                g += grain
                b += grain
            else:
                n = math.sin(lx * 0.22 + ly * 0.17) * 0.015
                r += n + grain
                g += n + grain
                b += n + grain
                if ly < 6 or ly > TILE_RES - 6:
                    r *= 0.88
                    g *= 0.88
                    b *= 0.86
                    ao = 0.80
        elif tid < 16:
            (r, g, b), kind = HOUSE2_WALL_COLORS[tid - 8]
            rough, metal = 0.76, 0.05
            if kind == 'panel':
                px, py = lx % 64, ly % 64
                if px <= 1 or py <= 1:
                    r *= 0.72
                    g *= 0.72
                    b *= 0.74
                    ao, rough = 0.65, 0.90
                elif (px in (14, 15, 48, 49)) and (py in (14, 15, 48, 49)):
                    r *= 0.60
                    g *= 0.60
                    b *= 0.62
                    ao = 0.55
                else:
                    r += grain * 0.8
                    g += grain * 0.8
                    b += grain * 0.8
            elif kind == 'ashlar':
                ch = 16
                ri, ry = ly // ch, ly % ch
                bw = 32
                cx = (lx + (ri % 2) * 16) % bw
                if ry <= 1 or cx <= 1:
                    r *= 0.75
                    g *= 0.75
                    b *= 0.74
                    ao = 0.68
                else:
                    r += grain
                    g += grain
                    b += grain
            elif kind == 'ribbed':
                metal = 0.42
                rough = 0.48
                if lx % 12 < 3:
                    r *= 0.78
                    g *= 0.78
                    b *= 0.80
                    ao = 0.72
            else:  # brick
                ch = 10
                ri, ry = ly // ch, ly % ch
                cx = (lx + (ri % 2) * 10) % 20
                if ry <= 1 or cx <= 1:
                    r, g, b = (0.48, 0.46, 0.44)
                    ao = 0.66
        elif tid < 24:
            (r, g, b), kind = ROOF_STYLES[tid - 16]
            rough, metal = 0.66, 0.05
            if kind == 'shingle':
                sh = 16
                sr, sy = ly // sh, ly % sh
                sx = (lx + (sr % 2) * 8) % 16
                if sy <= 1 or sx <= 1:
                    r *= 0.72
                    g *= 0.70
                    b *= 0.68
                    ao = 0.68
                else:
                    tint = ((sr * 19 + (lx // 16) * 11) % 9) / 9.0 - 0.5
                    r += tint * 0.05 + (sy / sh) * 0.04
                    g += tint * 0.03
                    b += tint * 0.02
            else:
                if lx % 32 <= 1 or ly % 64 <= 1:
                    r *= 0.78
                    g *= 0.79
                    b *= 0.82
                    ao = 0.74
                r += grain * 0.7
                g += grain * 0.7
                b += grain * 0.7
        elif tid in SHARED_TILES:
            (r, g, b), rough, metal, kind = SHARED_TILES[tid]
            if kind in ('stripped_concrete', 'cracked_concrete'):
                # Branching structural cracks on concrete
                u = (lx - 64) / 64.0
                v = (ly - 64) / 64.0
                crack1 = abs(ly - (64 + math.sin(lx * 0.09) * 18 + (lx - 64) * 0.45)) < 1.6
                crack2 = abs(lx - (64 + math.cos(ly * 0.11) * 14 - (ly - 64) * 0.35)) < 1.4
                crack3 = (lx > 32 and ly < 84) and abs((lx - 64) * 0.8 + (ly - 48) * 0.6) < 1.3
                is_crack = crack1 or crack2 or crack3
                if kind == 'stripped_concrete':
                    dist = math.sqrt(u * u + v * v)
                    if dist < 0.24:
                        r, g, b = (0.09, 0.08, 0.08)
                        ao, rough = 0.35, 0.96
                    elif dist < 0.46:
                        scorch = 1.0 - (dist - 0.24) / 0.22
                        r = r * (1.0 - scorch * 0.68) + grain
                        g = g * (1.0 - scorch * 0.70) + grain
                        b = b * (1.0 - scorch * 0.72) + grain
                        ao = 0.55 + (1.0 - scorch) * 0.35
                    else:
                        r += grain * 1.4
                        g += grain * 1.4
                        b += grain * 1.4
                else:
                    r += grain * 1.5
                    g += grain * 1.5
                    b += grain * 1.5
                if is_crack:
                    r *= 0.42
                    g *= 0.42
                    b *= 0.44
                    ao = 0.38
            elif kind == 'win_blown':
                # Hollow dark blown-out window with scorched/charred perimeter
                edge_dist = min(lx, TILE_RES - 1 - lx, ly, TILE_RES - 1 - ly)
                if edge_dist < 16:
                    scorch = 1.0 - edge_dist / 16.0
                    r = 0.12 + scorch * 0.08 + grain
                    g = 0.11 + scorch * 0.06 + grain
                    b = 0.11 + scorch * 0.05 + grain
                    ao = 0.45
                else:
                    r, g, b = (0.05, 0.05, 0.06)
                    ao = 0.30
                    rough = 0.95
            elif kind == 'win_scorch_halo':
                # Soft radial/upward soot smudge that reaches exact concrete (0.46, 0.47, 0.48) well inside tile edges
                nx = (lx - 64) / 46.0
                ny = (ly - 52) / 56.0
                dist = math.sqrt(nx * nx + ny * ny)
                tongue = math.sin(lx * 0.25 + ly * 0.10) * 0.06
                scorch = max(0.0, min(1.0, 1.0 - (dist + tongue - 0.10) / 0.62))
                scorch = scorch * scorch * scorch
                r = r * (1.0 - scorch * 0.80) + grain * scorch
                g = g * (1.0 - scorch * 0.82) + grain * scorch
                b = b * (1.0 - scorch * 0.82) + grain * scorch
                ao = 1.0 - scorch * 0.50
            elif kind == 'plinth':
                if ly % 32 <= 1:
                    r *= 0.75
                    g *= 0.75
                    b *= 0.76
                    ao = 0.70
                r += grain
                g += grain
                b += grain
            elif kind in ('win_lit', 'win_dark'):
                border = lx < 12 or lx >= TILE_RES - 12 or ly < 12 or ly >= TILE_RES - 12
                mullion = abs(lx - 64) <= 3 or abs(ly - 64) <= 3
                if border or mullion:
                    r, g, b = (0.24, 0.24, 0.26)
                    rough, metal, ao = 0.55, 0.15, 0.78
                else:
                    grad = (ly - 12) / (TILE_RES - 24)
                    r += (0.5 - grad) * 0.10
                    g += (0.5 - grad) * 0.08
                    b += (0.5 - grad) * 0.04
            elif kind == 'win_broken':
                border = lx < 10 or lx >= TILE_RES - 10 or ly < 10 or ly >= TILE_RES - 10
                plank1 = abs(lx - ly) < 10
                plank2 = abs(lx + ly - 128) < 9
                if border:
                    r, g, b = (0.20, 0.20, 0.21)
                    ao = 0.70
                elif plank1 or plank2:
                    r, g, b = (0.46, 0.34, 0.22)
                    rough = 0.84
                    r += grain
                    g += grain
                    b += grain
                else:
                    r, g, b = (0.10, 0.11, 0.13)
                    rough, ao = 0.25, 0.55
            elif kind == 'slab':
                r += grain * 1.4
                g += grain * 1.4
                b += grain * 1.4
                if abs((lx * 0.7 - ly) % 47) < 1.5:
                    r *= 0.65
                    g *= 0.65
                    b *= 0.65
                    ao = 0.62
            elif kind in ('rafter', 'rebar'):
                streak = math.sin(ly * 0.55) * 0.035 if kind == 'rafter' else math.sin(lx * 0.7) * 0.04
                r += streak + grain
                g += streak * 0.8 + grain
                b += streak * 0.6 + grain
            elif kind == 'hvac':
                if 24 < lx < 104 and 24 < ly < 104 and (ly % 12) < 4:
                    r *= 0.52
                    g *= 0.54
                    b *= 0.56
                    ao = 0.55
            elif kind in ('soot', 'rubble'):
                speck = rng.uniform(-0.08, 0.08)
                r += speck
                g += speck * 0.8
                b += speck * 0.7
                ao = 0.75 + speck
            elif kind == 'ind1_steel_warehouse':
                # Corrugated galvanized steel siding with bottom yellow-black hazard stripe band
                if ly < 16:
                    stripe = ((lx + ly) // 10) % 2
                    r, g, b = (0.88, 0.70, 0.14) if stripe == 0 else (0.14, 0.15, 0.17)
                    rough, metal, ao = 0.50, 0.25, 0.85
                else:
                    rib = lx % 10
                    if rib < 2:
                        r, g, b = r * 0.76, g * 0.76, b * 0.78
                        ao = 0.70
                    elif rib == 5:
                        r, g, b = r * 1.08, g * 1.08, b * 1.10
                    if ly % 42 <= 1:
                        r, g, b = r * 0.82, g * 0.82, b * 0.84
                        ao = 0.74
                    r += grain * 0.6
                    g += grain * 0.6
                    b += grain * 0.6
            elif kind == 'ind1_factory_brick':
                # Industrial weathered red-oxide brick with dark steel pilasters
                if lx < 10 or lx >= TILE_RES - 10 or (58 <= lx <= 69):
                    r, g, b = (0.24, 0.25, 0.28)
                    rough, metal, ao = 0.48, 0.55, 0.76
                else:
                    ch = 10
                    ri, ry = ly // ch, ly % ch
                    bw = 20
                    cx = (lx + (ri % 2) * 10) % bw
                    bh = ((ri * 29 + (lx // bw) * 13) % 11) / 11.0 - 0.5
                    r += bh * 0.06 + grain
                    g += bh * 0.03 + grain
                    b += bh * 0.02 + grain
                    if ry <= 1 or cx <= 1:
                        r, g, b = (0.36, 0.34, 0.32)
                        ao, rough = 0.64, 0.94
            elif kind == 'ind1_supply_depot':
                # Military/logistics olive-drab horizontal corrugated siding with bolted seams
                if ly % 12 < 3:
                    r, g, b = r * 0.78, g * 0.78, b * 0.76
                    ao = 0.72
                if lx % 64 <= 2:
                    r, g, b = (0.34, 0.36, 0.30)
                    ao = 0.66
                r += grain * 0.7
                g += grain * 0.7
                b += grain * 0.7
            elif kind == 'ind1_site_office':
                # Clean architectural precast panels with slate-blue horizontal accent band
                if 50 <= ly <= 64:
                    r, g, b = (0.24, 0.33, 0.42)
                    rough, metal = 0.45, 0.25
                elif lx % 64 <= 1 or ly % 42 <= 1:
                    r, g, b = r * 0.78, g * 0.78, b * 0.80
                    ao = 0.68
                else:
                    r += grain * 0.7
                    g += grain * 0.7
                    b += grain * 0.7
            elif kind == 'ind2_office_curtain':
                # Deep steel-blue aluminum spandrel panels with metallic curtain-wall mullions
                if lx % 32 <= 2 or ly % 32 <= 2:
                    r, g, b = (0.48, 0.54, 0.60)
                    rough, metal, ao = 0.30, 0.72, 0.78
                else:
                    grad = (ly % 32) / 32.0
                    r += (0.5 - grad) * 0.05 + grain * 0.5
                    g += (0.5 - grad) * 0.06 + grain * 0.5
                    b += (0.5 - grad) * 0.08 + grain * 0.5
            elif kind == 'ind2_plant_cladding':
                # Corten rust-brown & gunmetal ribbed heavy plant siding
                if lx % 12 < 3:
                    r, g, b = r * 0.74, g * 0.74, b * 0.75
                    ao = 0.68
                if 56 <= ly <= 70:
                    r, g, b = (0.28, 0.30, 0.33)
                    metal, rough = 0.62, 0.42
                r += grain * 0.8
                g += grain * 0.7
                b += grain * 0.6
            elif kind == 'ind2_admin_precast':
                # Fluted sandstone-grey brutalist administrative precast concrete
                if lx % 16 < 3 or ly % 42 <= 1:
                    r, g, b = r * 0.80, g * 0.80, b * 0.79
                    ao = 0.70
                r += grain * 0.8
                g += grain * 0.8
                b += grain * 0.8
            elif kind == 'ind2_logistics_panel':
                # Charcoal insulated sandwich panels with amber safety band
                if 18 <= ly <= 26:
                    r, g, b = (0.86, 0.64, 0.14)
                    rough, metal = 0.42, 0.30
                elif ly % 24 <= 1 or lx % 64 <= 1:
                    r, g, b = r * 0.76, g * 0.76, b * 0.78
                    ao = 0.68
                else:
                    r += grain * 0.6
                    g += grain * 0.6
                    b += grain * 0.6
            elif kind == 'cargo_door':
                # Roll-up horizontal-slatted steel cargo bay shutter with bottom hazard bar
                border = lx < 10 or lx >= TILE_RES - 10 or ly >= TILE_RES - 10
                if border:
                    r, g, b = (0.22, 0.24, 0.27)
                    ao = 0.65
                elif ly < 14:
                    stripe = ((lx + ly) // 8) % 2
                    r, g, b = (0.88, 0.68, 0.12) if stripe == 0 else (0.14, 0.15, 0.16)
                elif ly % 8 <= 1:
                    r, g, b = r * 0.72, g * 0.72, b * 0.74
                    ao = 0.68
                else:
                    r += grain * 0.5
                    g += grain * 0.5
                    b += grain * 0.5
            elif kind == 'office_win':
                # Reflective cyan-blue office / factory multi-pane ribbon window
                border = lx < 8 or lx >= TILE_RES - 8 or ly < 8 or ly >= TILE_RES - 8
                mullion = (lx % 32 <= 2) or abs(ly - 64) <= 2
                if border or mullion:
                    r, g, b = (0.20, 0.23, 0.27)
                    rough, metal, ao = 0.42, 0.50, 0.76
                else:
                    diag = ((lx + ly) % 64) / 64.0
                    shine = 0.08 if 0.35 < diag < 0.52 else 0.0
                    r += shine
                    g += shine * 1.2
                    b += shine * 1.4
            elif kind in ('ind_roof_steel', 'ind_roof_rust', 'ind_roof_depot'):
                if lx % 14 <= 2 or ly % 48 <= 1:
                    r, g, b = r * 0.78, g * 0.78, b * 0.80
                    ao = 0.72
                r += grain * 0.6
                g += grain * 0.6
                b += grain * 0.6

        idx = (y * ATLAS_SIZE + x) * 4
        base_pixels[idx] = max(0.0, min(1.0, r))
        base_pixels[idx + 1] = max(0.0, min(1.0, g))
        base_pixels[idx + 2] = max(0.0, min(1.0, b))
        base_pixels[idx + 3] = 1.0

        orm_pixels[idx] = max(0.0, min(1.0, ao))
        orm_pixels[idx + 1] = max(0.0, min(1.0, rough))
        orm_pixels[idx + 2] = max(0.0, min(1.0, metal))
        orm_pixels[idx + 3] = 1.0


def save_image(name, pixels):
    img = bpy.data.images.new(name, width=ATLAS_SIZE, height=ATLAS_SIZE, alpha=False)
    img.pixels = pixels
    path = OUT / f'{name}.png'
    img.filepath_raw = str(path)
    img.file_format = 'PNG'
    img.save()
    return img


atlas_img = save_image('buildings_atlas', base_pixels)
orm_img = save_image('buildings_orm', orm_pixels)
orm_img.colorspace_settings.name = 'Non-Color'

mat = bpy.data.materials.new('BuildingsAtlasMat')
mat.use_nodes = True
mat.use_backface_culling = True  # closed solids: single-sided in glTF
nodes = mat.node_tree.nodes
links = mat.node_tree.links
bsdf = nodes.get('Principled BSDF')

tex_base = nodes.new('ShaderNodeTexImage')
tex_base.image = atlas_img
tex_base.interpolation = 'Closest'
links.new(tex_base.outputs['Color'], bsdf.inputs['Base Color'])

tex_orm = nodes.new('ShaderNodeTexImage')
tex_orm.image = orm_img
tex_orm.interpolation = 'Linear'
sep_orm = nodes.new('ShaderNodeSeparateColor')
links.new(tex_orm.outputs['Color'], sep_orm.inputs['Color'])
links.new(sep_orm.outputs['Green'], bsdf.inputs['Roughness'])
links.new(sep_orm.outputs['Blue'], bsdf.inputs['Metallic'])

gltf_out_group = bpy.data.node_groups.new('glTF Material Output', 'ShaderNodeTree')
gltf_out_group.interface.new_socket(name='Occlusion', in_out='INPUT', socket_type='NodeSocketFloat')
gltf_node = nodes.new('ShaderNodeGroup')
gltf_node.node_tree = gltf_out_group
links.new(sep_orm.outputs['Red'], gltf_node.inputs['Occlusion'])


def tile_uv_bounds(tid):
    tx = tid % ATLAS_GRID
    ty = tid // ATLAS_GRID
    pad = 0.015 / ATLAS_GRID
    u0 = tx / ATLAS_GRID + pad
    u1 = (tx + 1) / ATLAS_GRID - pad
    v0 = ty / ATLAS_GRID + pad
    v1 = (ty + 1) / ATLAS_GRID - pad
    return u0, u1, v0, v1


def set_face_uv_tile(bm, face, uv_layer, tid):
    u0, u1, v0, v1 = tile_uv_bounds(tid)
    n = face.normal
    ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
    coords = []
    for loop in face.loops:
        co = loop.vert.co
        if az >= ax and az >= ay:
            px, py = co.x, co.y
        elif ax >= ay:
            px, py = co.y, co.z
        else:
            px, py = co.x, co.z
        coords.append((px, py))
    xs = [c[0] for c in coords]
    ys = [c[1] for c in coords]
    min_x, max_x = min(xs), max(xs)
    min_y, max_y = min(ys), max(ys)
    span_x = max(0.001, max_x - min_x)
    span_y = max(0.001, max_y - min_y)
    for loop, (px, py) in zip(face.loops, coords):
        lu = u0 + ((px - min_x) / span_x) * (u1 - u0)
        lv = v0 + ((py - min_y) / span_y) * (v1 - v0)
        loop[uv_layer].uv = (lu, lv)


def add_box(bm, uv_layer, x0, x1, y0, y1, z0, z1, tid, face_tids=None):
    if x1 <= x0 + 1e-4 or y1 <= y0 + 1e-4 or z1 <= z0 + 1e-4:
        return
    verts = [
        bm.verts.new((x0, y0, z0)),
        bm.verts.new((x1, y0, z0)),
        bm.verts.new((x1, y1, z0)),
        bm.verts.new((x0, y1, z0)),
        bm.verts.new((x0, y0, z1)),
        bm.verts.new((x1, y0, z1)),
        bm.verts.new((x1, y1, z1)),
        bm.verts.new((x0, y1, z1)),
    ]
    specs = [
        ((0, 1, 5, 4), 'south'),
        ((1, 2, 6, 5), 'east'),
        ((2, 3, 7, 6), 'north'),
        ((3, 0, 4, 7), 'west'),
        ((4, 5, 6, 7), 'top'),
    ]
    if z0 > 0.01:
        specs.append(((3, 2, 1, 0), 'bottom'))
    for idx_tuple, side in specs:
        f = bm.faces.new([verts[i] for i in idx_tuple])
        f.normal_update()
        ftid = (face_tids or {}).get(side, tid)
        set_face_uv_tile(bm, f, uv_layer, ftid)


def add_wedge_prism(bm, uv_layer, corners_bot, corners_top, tid_wall, tid_roof):
    vb = [bm.verts.new(p) for p in corners_bot]
    vt = [bm.verts.new(p) for p in corners_top]
    n = len(vb)
    for i in range(n):
        j = (i + 1) % n
        if (vt[i].co - vb[i].co).length > 0.01 or (vt[j].co - vb[j].co).length > 0.01:
            pts = [vb[i], vb[j]]
            if (vt[j].co - vb[j].co).length > 0.01:
                pts.append(vt[j])
            if (vt[i].co - vb[i].co).length > 0.01 and vt[i] != vt[j]:
                pts.append(vt[i])
            if len(pts) >= 3:
                f = bm.faces.new(pts)
                f.normal_update()
                set_face_uv_tile(bm, f, uv_layer, tid_wall)
    unique_top = []
    for v in vt:
        if not any((v.co - u.co).length < 0.01 for u in unique_top):
            unique_top.append(v)
    if len(unique_top) >= 3:
        f = bm.faces.new(unique_top)
        f.normal_update()
        set_face_uv_tile(bm, f, uv_layer, tid_roof)


def add_tilted_box(bm, uv_layer, cx, cy, cz, sx, sy, sz, rx_deg, ry_deg, rz_deg, tid):
    """Add an oriented/tilted box for collapsed beams, slabs, and jagged ruins."""
    from mathutils import Euler
    hx, hy, hz = sx * 0.5, sy * 0.5, sz * 0.5
    local = [
        (-hx, -hy, -hz), (hx, -hy, -hz), (hx, hy, -hz), (-hx, hy, -hz),
        (-hx, -hy, hz), (hx, -hy, hz), (hx, hy, hz), (-hx, hy, hz),
    ]
    rot = Euler((math.radians(rx_deg), math.radians(ry_deg), math.radians(rz_deg)), 'XYZ').to_matrix()
    center = Vector((cx, cy, cz))
    verts = [bm.verts.new(center + rot @ Vector(p)) for p in local]
    for idx_tuple in ((0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7), (4, 5, 6, 7), (3, 2, 1, 0)):
        f = bm.faces.new([verts[i] for i in idx_tuple])
        f.normal_update()
        set_face_uv_tile(bm, f, uv_layer, tid)


def add_window_recess(bm, uv_layer, side, center_u, z0, z1, width, wall_coord, tid_glass, tid_frame=25):
    hw = width * 0.5
    d = 0.055
    if side == 'south':
        if tid_glass == 36:
            add_box(bm, uv_layer, center_u - hw - 0.18, center_u + hw + 0.18, wall_coord - 0.015, wall_coord + 0.005, z0 - 0.10, z1 + 0.24, 37)
        add_box(bm, uv_layer, center_u - hw - 0.05, center_u + hw + 0.05, wall_coord - d, wall_coord + 0.01, z0 - 0.05, z0, tid_frame)
        add_box(bm, uv_layer, center_u - hw, center_u + hw, wall_coord - 0.035, wall_coord + 0.01, z0, z1, tid_glass)
    elif side == 'east':
        if tid_glass == 36:
            add_box(bm, uv_layer, wall_coord - 0.005, wall_coord + 0.015, center_u - hw - 0.18, center_u + hw + 0.18, z0 - 0.10, z1 + 0.24, 37)
        add_box(bm, uv_layer, wall_coord - 0.01, wall_coord + d, center_u - hw - 0.05, center_u + hw + 0.05, z0 - 0.05, z0, tid_frame)
        add_box(bm, uv_layer, wall_coord - 0.01, wall_coord + 0.035, center_u - hw, center_u + hw, z0, z1, tid_glass)


def add_rubble_pile(bm, uv_layer, kind, seed):
    """Low, irregular, drive-over collapsed building rubble (max height ~0.16 so tanks ride cleanly over it)."""
    r_rng = random.Random(seed)
    # Irregular stepped ash/dust base (distinct Z heights so plates never coplanar Z-fight)
    for idx, (bx, by, sx, sy, rz, tid) in enumerate([
        (0.0, 0.0, 1.55, 1.48, 12, 34),
        (-0.22, 0.18, 1.10, 0.95, -24, 33),
        (0.24, -0.18, 1.05, 0.92, 38, 34),
        (-0.10, -0.25, 0.85, 0.72, 65, 33),
    ]):
        h = 0.028 + idx * 0.012
        add_tilted_box(bm, uv_layer, bx, by, 0.008 + h * 0.5, sx, sy, h, 0, 0, rz, tid)

    # Tilted broken concrete floor slab plates (low profile)
    slabs = [
        (-0.32, 0.25, 0.06, 0.62, 0.48, 0.05, 6, -8, 22, 29),
        (0.28, -0.22, 0.065, 0.58, 0.44, 0.05, -7, 5, -35, 24),
        (0.18, 0.30, 0.055, 0.48, 0.38, 0.045, 5, 6, 68, 29),
        (-0.24, -0.30, 0.055, 0.50, 0.36, 0.045, -6, -5, 14, 33),
    ]
    for cx, cy, cz, sx, sy, sz, rx, ry, rz, tid in slabs:
        add_tilted_box(bm, uv_layer, cx, cy, cz, sx, sy, sz, rx, ry, rz, tid)

    # Low charred timber splinters (house1) or bent rebar rods (house2) lying flat/angled
    if kind == 'house1':
        for cx, cy, cz, sx, sy, rz in [
            (-0.10, 0.05, 0.09, 0.92, 0.07, 28),
            (0.25, -0.08, 0.08, 0.74, 0.06, -42),
            (-0.35, -0.18, 0.075, 0.62, 0.06, 72),
        ]:
            add_tilted_box(bm, uv_layer, cx, cy, cz, sx, sy, 0.05, 4, -5, rz, 30)
    else:
        for cx, cy, cz, sx, rz in [
            (-0.15, 0.12, 0.09, 0.85, 34),
            (0.20, -0.14, 0.085, 0.72, -48),
            (-0.28, -0.22, 0.08, 0.64, 78),
        ]:
            add_tilted_box(bm, uv_layer, cx, cy, cz, sx, 0.03, 0.03, 6, -4, rz, 31)

    # Crushed angular masonry, roof tile, and concrete chunks (kept <= 0.16 tall for tank clearance)
    count = 26 if kind == 'house1' else 30
    pool = (0, 16, 29, 33, 34) if kind == 'house1' else (24, 29, 33, 34, 25)
    for i in range(count):
        ang = r_rng.uniform(0, math.tau)
        rad = r_rng.uniform(0.05, 0.78)
        cx = math.cos(ang) * rad
        cy = math.sin(ang) * rad
        sx = r_rng.uniform(0.10, 0.28)
        sy = r_rng.uniform(0.09, 0.24)
        sz = r_rng.uniform(0.04, 0.10)
        cz = 0.04 + sz * 0.45
        add_tilted_box(
            bm, uv_layer, cx, cy, cz, sx, sy, sz,
            r_rng.uniform(-14, 14), r_rng.uniform(-14, 14), r_rng.uniform(0, 180),
            pool[i % len(pool)],
        )


# Rubble seed offset per module part for the state-1 ruins. These were `hash(part) % 31`, which
# Python salts per process, so every build scattered the rubble differently; the values are the
# ones the committed buildings.glb was built with.
PART_SEED_OFFSET = {'corner': 29, 'edge': 24, 'core': 23}


def build_house1_module(part, state, style=0):
    """1-story building: state 5 intact (12 styles: 0..7 residential, 8..11 industrial/office),
    states 4..3 roof-style variants (0..3 pitched shingle, 4..7 industrial/office),
    states 2..1 shared damaged concrete, state 0 rubble."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new('UVMap')
    if state == 0:
        add_rubble_pile(bm, uv_layer, 'house1', 100 + style)
        return bm

    x0 = -1.0
    x1 = 0.92 if part == 'corner' else 1.0
    y0 = -0.92 if part in ('corner', 'edge') else -1.0
    y1 = 1.0

    is_industrial = (style >= 8) if state == 5 else (style >= 4)
    ind_idx = (style - 8) if state == 5 else (style - 4)

    # Exterior faces with windows use cracked concrete (35) without a separate blast hole;
    # blind/windowless walls use cracked concrete with a shell blast hole (24).
    has_south_opening = part in ('corner', 'edge')
    has_east_opening = part == 'corner' and (not is_industrial or ind_idx == 3)
    if state == 5:
        wall_tid = (38 + ind_idx) if is_industrial else style
    else:
        wall_tid = 24
    wall_face_map = {'top': 29}
    if state < 5:
        if has_south_opening:
            wall_face_map['south'] = 35
        if has_east_opening:
            wall_face_map['east'] = 35

    IND1_ROOF_TIDS = (48, 49, 50, 21)
    roof_tid = IND1_ROOF_TIDS[ind_idx % 4] if is_industrial else (16 + (style % 4))
    plinth_tid = 25

    # Ground plinth
    add_box(bm, uv_layer, x0, x1, y0, y1, 0.0, 0.20, plinth_tid)

    if state >= 3:
        # States 5 (intact), 4 (outer layer stripped), 3 (serious wall damage)
        wall_h = 1.38 if state >= 4 else 1.32
        body_top = wall_h - 0.12 if state == 5 else wall_h
        add_box(bm, uv_layer, x0, x1, y0, y1, 0.20, body_top, wall_tid, wall_face_map)
        if state == 5:
            cx1 = x1 + (0.04 if part == 'corner' else 0.0)
            cy0 = y0 - (0.04 if part in ('corner', 'edge') else 0.0)
            add_box(bm, uv_layer, x0, cx1, cy0, y1, wall_h - 0.12, wall_h, plinth_tid)
            # Industrial exterior structural accents (pilasters / loading canopy)
            if is_industrial and ind_idx == 1 and part in ('corner', 'edge'):
                for px in (-0.88, 0.02, 0.78):
                    if px + 0.10 <= x1:
                        add_box(bm, uv_layer, px, px + 0.10, y0 - 0.03, y0 + 0.01, 0.20, wall_h - 0.12, plinth_tid)
            elif is_industrial and ind_idx in (0, 2) and part in ('corner', 'edge'):
                # Projecting steel canopy over roll-up cargo bay door
                add_box(bm, uv_layer, -0.62, 0.06, y0 - 0.12, y0 + 0.01, 1.04, 1.12, 32)
            elif is_industrial and ind_idx == 3 and part in ('corner', 'edge'):
                # Continuous aluminum sun-breaker visor over site-office ribbon windows
                add_box(bm, uv_layer, x0 + 0.08, x1 - 0.08, y0 - 0.10, y0 + 0.01, 1.06, 1.12, 32)
    elif state == 2:
        # State 2: outer wall collapse (jagged wall stubs + exposed interior slab)
        add_box(bm, uv_layer, x0, x1, y0, y1, 0.20, 0.38, 29)
        add_box(bm, uv_layer, x0, x0 + 0.85, y0, y0 + 0.28, 0.38, 1.18, 24, {'top': 33})
        add_box(bm, uv_layer, x1 - 0.30, x1, y0 + 0.20, y1, 0.38, 1.10, 24)
    else:
        # State 1: roof & floor slab collapse — jagged wall teeth, scorched craters, tilted beams & fallen roof chunks
        r_rng = random.Random(410 + PART_SEED_OFFSET[part])
        add_box(bm, uv_layer, x0, x1, y0, y1, 0.20, 0.28, 34)
        add_box(bm, uv_layer, x0 + 0.08, x1 - 0.15, y0 + 0.10, y1 - 0.10, 0.26, 0.35, 29)
        add_box(bm, uv_layer, -0.45, 0.35, -0.45, 0.30, 0.28, 0.36, 33)
        for step_i, (wx0, wx1, wy0, wy1, wh, wtid) in enumerate([
            (x0, x0 + 0.38, y0, y0 + 0.32, 0.92, 24),
            (x0 + 0.36, x0 + 0.72, y0, y0 + 0.26, 0.64, 33),
            (x0, x0 + 0.26, y0 + 0.30, y0 + 0.82, 0.78, 24),
            (x0 + 0.05, x0 + 0.45, y1 - 0.32, y1, 0.86, 24),
            (x1 - 0.30, x1, y1 - 0.55, y1, 0.72, 33),
        ]):
            add_box(bm, uv_layer, wx0, wx1, wy0, wy1, 0.28, wh, wtid, {'top': 33})
        add_tilted_box(bm, uv_layer, -0.15, -0.10, 0.46, 1.35, 0.13, 0.11, 8, -14, 24, 30)
        add_tilted_box(bm, uv_layer, 0.22, 0.18, 0.42, 1.15, 0.12, 0.10, -10, 12, -32, 30)
        add_tilted_box(bm, uv_layer, -0.25, 0.28, 0.48, 0.85, 0.65, 0.10, 14, -18, 12, roof_tid)
        add_tilted_box(bm, uv_layer, 0.30, -0.25, 0.40, 0.62, 0.48, 0.11, -12, 16, -20, 29)
        for _ in range(9):
            cx = r_rng.uniform(-0.68, 0.68)
            cy = r_rng.uniform(-0.68, 0.68)
            add_tilted_box(
                bm, uv_layer, cx, cy, 0.36,
                r_rng.uniform(0.16, 0.32), r_rng.uniform(0.14, 0.28), r_rng.uniform(0.10, 0.20),
                r_rng.uniform(-18, 18), r_rng.uniform(-18, 18), r_rng.uniform(0, 90),
                r_rng.choice((29, 33, 34)),
            )

    # Windows & cargo doors on exterior walls:
    # Only the 1-story office (ind_idx == 3) has windows; warehouses & factory (ind_idx 0, 1, 2) are windowless
    # and feature only heavy steel roll-up cargo doors and exterior vents/louvers.
    if state >= 3:
        if is_industrial:
            door_tid = 46 if state == 5 else 36
            iwin_tid = 47 if state == 5 else 36
            lit_tid = 26 if state == 5 else 36
            if ind_idx in (0, 1, 2):
                # Windowless Warehouse / Factory Workshop / Supply Depot: cargo shutter door + metal vent louver
                if part in ('corner', 'edge'):
                    add_window_recess(bm, uv_layer, 'south', -0.28, 0.22, 1.02, 0.58, y0, door_tid)
                    if state == 5 and part == 'edge':
                        add_box(bm, uv_layer, 0.28, 0.68, y0 - 0.04, y0 + 0.01, 0.68, 1.04, 32)
                if state == 5 and part == 'corner':
                    add_box(bm, uv_layer, x1 - 0.01, x1 + 0.04, -0.10, 0.46, 0.62, 1.02, 32)
            else:
                # Precast Site Office (ind_idx == 3): wide horizontal office ribbon windows
                if part in ('corner', 'edge'):
                    add_window_recess(bm, uv_layer, 'south', -0.32, 0.50, 1.04, 0.58, y0, iwin_tid)
                    if part == 'edge':
                        add_window_recess(bm, uv_layer, 'south', 0.42, 0.50, 1.04, 0.54, y0, lit_tid)
                if part == 'corner':
                    add_window_recess(bm, uv_layer, 'east', 0.16, 0.50, 1.04, 0.62, x1, iwin_tid)
        else:
            win_a = 26 if state == 5 else (36 if state >= 3 else 33)
            win_b = 27 if state == 5 else 36
            if part in ('corner', 'edge'):
                add_window_recess(bm, uv_layer, 'south', -0.28, 0.52, 1.04, 0.42, y0, win_a)
                if part == 'edge':
                    add_window_recess(bm, uv_layer, 'south', 0.42, 0.52, 1.04, 0.42, y0, win_b)
            if part == 'corner':
                add_window_recess(bm, uv_layer, 'east', 0.18, 0.52, 1.04, 0.44, x1, win_b)

    # Roofs (residential pitched shingle vs 4 industrial/warehouse/office roof architectures)
    if is_industrial:
        eave_z = 1.38 if state >= 4 else 1.32
        if state >= 4:
            if ind_idx == 0:
                # Style 8: Low-pitch galvanized steel warehouse deck + rooftop HVAC duct
                peak_z = eave_z + 0.34
                add_wedge_prism(
                    bm, uv_layer,
                    [(x0, y0, eave_z), (x1, y0, eave_z), (x1, y1, eave_z), (x0, y1, eave_z)],
                    [(x0, y0 + 0.14, eave_z + 0.06), (x1 - (0.14 if part == 'corner' else 0.0), y0 + 0.14, eave_z + 0.06),
                     (x1 - (0.14 if part == 'corner' else 0.0), y1, peak_z), (x0, y1, peak_z)],
                    roof_tid, roof_tid,
                )
                if state == 5:
                    add_box(bm, uv_layer, -0.38, 0.32, 0.05, 0.62, peak_z - 0.12, peak_z + 0.22, 32)
                else:
                    add_box(bm, uv_layer, -0.25, 0.35, -0.30, 0.20, eave_z, eave_z + 0.18, 33)
            elif ind_idx == 1:
                # Style 9: Sawtooth factory roof with solid metal louver faces (windowless) + exhaust stack
                louver_tid = 32 if state == 5 else 33
                mid_y = 0.05
                add_wedge_prism(
                    bm, uv_layer,
                    [(x0, y0, eave_z), (x1, y0, eave_z), (x1, mid_y, eave_z), (x0, mid_y, eave_z)],
                    [(x0, mid_y - 0.08, eave_z + 0.46), (x1, mid_y - 0.08, eave_z + 0.46), (x1, mid_y, eave_z), (x0, mid_y, eave_z)],
                    louver_tid, roof_tid,
                )
                add_wedge_prism(
                    bm, uv_layer,
                    [(x0, mid_y, eave_z), (x1, mid_y, eave_z), (x1, y1, eave_z), (x0, y1, eave_z)],
                    [(x0, y1 - 0.08, eave_z + 0.50), (x1, y1 - 0.08, eave_z + 0.50), (x1, y1, eave_z), (x0, y1, eave_z)],
                    louver_tid, roof_tid,
                )
                if state == 5 and part in ('edge', 'core'):
                    add_box(bm, uv_layer, 0.32, 0.62, 0.28, 0.58, eave_z + 0.20, eave_z + 0.78, 25, {'top': 33})
            elif ind_idx == 2:
                # Style 10: Segmented barrel-arch Quonset depot roof with ridge ventilator
                y_a = y0 + (y1 - y0) * 0.28
                y_b = y0 + (y1 - y0) * 0.72
                add_wedge_prism(
                    bm, uv_layer,
                    [(x0, y0, eave_z), (x1, y0, eave_z), (x1, y_a, eave_z), (x0, y_a, eave_z)],
                    [(x0, y0 + 0.04, eave_z + 0.14), (x1, y0 + 0.04, eave_z + 0.14), (x1, y_a, eave_z + 0.42), (x0, y_a, eave_z + 0.42)],
                    roof_tid, roof_tid,
                )
                add_box(bm, uv_layer, x0, x1, y_a, y_b, eave_z, eave_z + 0.48, roof_tid)
                add_wedge_prism(
                    bm, uv_layer,
                    [(x0, y_b, eave_z), (x1, y_b, eave_z), (x1, y1, eave_z), (x0, y1, eave_z)],
                    [(x0, y_b, eave_z + 0.42), (x1, y_b, eave_z + 0.42), (x1, y1 - 0.04, eave_z + 0.14), (x0, y1 - 0.04, eave_z + 0.14)],
                    roof_tid, roof_tid,
                )
                if state == 5:
                    add_box(bm, uv_layer, x0 + 0.20, x1 - 0.20, -0.14, 0.18, eave_z + 0.48, eave_z + 0.60, 32)
            else:
                # Style 11: Flat concrete parapet roof with site-office HVAC chiller
                add_box(bm, uv_layer, x0, x1, y0, y1, eave_z, eave_z + 0.08, roof_tid)
                if part in ('corner', 'edge'):
                    add_box(bm, uv_layer, x0, x1, y0, y0 + 0.14, eave_z + 0.08, eave_z + 0.26, plinth_tid)
                if part == 'corner':
                    add_box(bm, uv_layer, x1 - 0.14, x1, y0, y1, eave_z + 0.08, eave_z + 0.26, plinth_tid)
                if state == 5:
                    add_box(bm, uv_layer, -0.42, 0.28, 0.05, 0.65, eave_z + 0.08, eave_z + 0.38, 32)
        elif state == 3:
            # Serious industrial roof damage: breached metal deck/slab + twisted steel trusses (31)
            add_box(bm, uv_layer, x0 + 0.04, x1 - 0.04, y0 + 0.04, y1 - 0.04, eave_z - 0.04, eave_z + 0.02, 33)
            add_box(bm, uv_layer, x0, -0.28, y0, y1, eave_z, eave_z + 0.26, roof_tid)
            add_box(bm, uv_layer, 0.32, x1, y0 + 0.25, y1, eave_z, eave_z + 0.24, roof_tid)
            add_tilted_box(bm, uv_layer, 0.05, -0.05, eave_z + 0.16, 0.08, 1.38, 0.08, -14, 0, 10, 31)
            add_tilted_box(bm, uv_layer, -0.18, 0.15, eave_z + 0.14, 1.15, 0.08, 0.08, 0, 12, -16, 31)
            add_tilted_box(bm, uv_layer, 0.12, -0.24, eave_z + 0.08, 0.38, 0.28, 0.06, 12, -16, 22, roof_tid)
        elif state == 2:
            for rx in (-0.65, -0.15, 0.35):
                add_box(bm, uv_layer, rx, rx + 0.10, y0 + 0.12, y1 - 0.10, 1.18, 1.34, 31)
    elif state >= 4:
        eave_z = 1.38
        peak_z = 2.08
        if part == 'corner':
            rx0, rx1, ry0, ry1 = x0, x1 + 0.06, y0 - 0.06, y1
            add_wedge_prism(
                bm, uv_layer,
                [(rx0, ry0, eave_z), (rx1, ry0, eave_z), (rx1, ry1, eave_z), (rx0, ry1, eave_z)],
                [(rx0, ry0 + 0.25, peak_z), (rx0 + 0.25, ry0 + 0.25, eave_z + 0.18), (rx0 + 0.25, ry1, peak_z), (rx0, ry1, peak_z)],
                roof_tid, roof_tid,
            )
            if state == 4:
                add_box(bm, uv_layer, -0.22, 0.38, -0.38, 0.18, eave_z, eave_z + 0.22, 33)
        elif part == 'edge':
            rx0, rx1, ry0, ry1 = x0, x1, y0 - 0.06, y1
            add_wedge_prism(
                bm, uv_layer,
                [(rx0, ry0, eave_z), (rx1, ry0, eave_z), (rx1, ry1, eave_z), (rx0, ry1, eave_z)],
                [(rx0, ry0 + 0.08, eave_z + 0.02), (rx1, ry0 + 0.08, eave_z + 0.02), (rx1, ry1, peak_z), (rx0, ry1, peak_z)],
                roof_tid, roof_tid,
            )
            if state == 5:
                add_box(bm, uv_layer, 0.25, 0.58, 0.25, 0.58, peak_z - 0.25, peak_z + 0.30, style, {'top': 33})
        else:
            add_box(bm, uv_layer, x0, x1, y0, y1, eave_z, peak_z, roof_tid)
            if state == 5:
                add_box(bm, uv_layer, -0.25, 0.25, -0.25, 0.25, peak_z, peak_z + 0.28, style, {'top': 33})
    elif state == 3:
        # Serious damage: pitched roof kept on edges/rear with an irregular jagged blast hole,
        # dark recessed attic, and sloped/snapped wooden rafters following the roof pitch.
        eave_z = 1.32
        peak_z = 2.04
        add_box(bm, uv_layer, x0 + 0.04, x1 - 0.04, y0 + 0.04, y1 - 0.04, eave_z - 0.04, eave_z + 0.02, 33)
        if part == 'corner':
            add_wedge_prism(
                bm, uv_layer,
                [(x0, 0.22, eave_z), (x1 - 0.35, 0.22, eave_z), (x1 - 0.35, y1, eave_z), (x0, y1, eave_z)],
                [(x0, 0.32, eave_z + 0.35), (x0 + 0.25, 0.32, eave_z + 0.22), (x0 + 0.25, y1, peak_z), (x0, y1, peak_z)],
                roof_tid, roof_tid,
            )
            add_wedge_prism(
                bm, uv_layer,
                [(x0, y0 - 0.05, eave_z), (x0 + 0.48, y0 - 0.05, eave_z), (x0 + 0.48, 0.30, eave_z), (x0, 0.30, eave_z)],
                [(x0, y0 + 0.15, eave_z + 0.28), (x0 + 0.25, y0 + 0.15, eave_z + 0.14), (x0 + 0.25, 0.30, eave_z + 0.36), (x0, 0.30, eave_z + 0.42)],
                roof_tid, roof_tid,
            )
            add_tilted_box(bm, uv_layer, 0.18, -0.18, 1.54, 0.08, 1.05, 0.08, -22, 0, 0, 30)
            add_tilted_box(bm, uv_layer, -0.22, 0.05, 1.58, 0.08, 0.72, 0.08, -24, 5, 0, 30)
            add_tilted_box(bm, uv_layer, 0.42, -0.35, 1.46, 0.07, 0.65, 0.07, -18, 0, 12, 30)
            add_tilted_box(bm, uv_layer, 0.05, -0.45, 1.44, 0.55, 0.08, 0.07, 0, 18, -8, 30)
        elif part == 'edge':
            add_wedge_prism(
                bm, uv_layer,
                [(x0, y0 - 0.05, eave_z), (-0.32, y0 - 0.05, eave_z), (-0.32, y1, eave_z), (x0, y1, eave_z)],
                [(x0, y0 + 0.08, eave_z + 0.02), (-0.32, y0 + 0.08, eave_z + 0.02), (-0.32, y1, peak_z), (x0, y1, peak_z)],
                roof_tid, roof_tid,
            )
            add_wedge_prism(
                bm, uv_layer,
                [(0.38, y0 - 0.05, eave_z), (x1, y0 - 0.05, eave_z), (x1, y1, eave_z), (0.38, y1, eave_z)],
                [(0.38, y0 + 0.08, eave_z + 0.02), (x1, y0 + 0.08, eave_z + 0.02), (x1, y1, peak_z), (0.38, y1, peak_z)],
                roof_tid, roof_tid,
            )
            add_tilted_box(bm, uv_layer, -0.08, 0.05, 1.58, 0.08, 1.35, 0.08, -21, 0, 0, 30)
            add_tilted_box(bm, uv_layer, 0.18, 0.25, 1.66, 0.08, 0.85, 0.08, -21, 0, -6, 30)
        else:
            add_box(bm, uv_layer, x0, -0.35, y0, y1, eave_z, peak_z, roof_tid)
            add_box(bm, uv_layer, 0.35, x1, y0, y1, eave_z, peak_z, roof_tid)
            add_tilted_box(bm, uv_layer, 0.0, 0.0, 1.55, 0.09, 1.45, 0.09, -12, 0, 8, 30)
        add_tilted_box(bm, uv_layer, 0.10, -0.22, eave_z + 0.08, 0.36, 0.28, 0.06, 12, -16, 22, roof_tid)
        add_tilted_box(bm, uv_layer, -0.18, -0.32, eave_z + 0.07, 0.28, 0.22, 0.06, -10, 14, -18, 33)
    elif state == 2:
        for rx in (-0.65, -0.15, 0.35):
            add_box(bm, uv_layer, rx, rx + 0.12, y0 + 0.12, y1 - 0.10, 1.18, 1.36, 30)

    return bm


def build_house2_module(part, state, style=0):
    """2-story building: state 7 intact (12 styles: 0..7 residential, 8..11 industrial/office),
    states 6..1 shared damaged concrete, state 0 rubble."""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new('UVMap')
    if state == 0:
        add_rubble_pile(bm, uv_layer, 'house2', 200 + style)
        return bm

    x0 = -1.0
    x1 = 0.92 if part == 'corner' else 1.0
    y0 = -0.92 if part in ('corner', 'edge') else -1.0
    y1 = 1.0

    is_industrial = state == 7 and style >= 8
    ind_idx = style - 8

    has_south_win = part in ('corner', 'edge')
    has_east_win = part == 'corner'
    if state == 7:
        wall_tid = (42 + ind_idx) if is_industrial else (8 + style)
    else:
        wall_tid = 24
    wall_face_map = {}
    if state < 7:
        if has_south_win:
            wall_face_map['south'] = 35
        if has_east_win:
            wall_face_map['east'] = 35
    roof_tid = 20  # 2-story flat roofs share dark slate membrane so damaged stages never shift roof color
    plinth_tid = 25

    add_box(bm, uv_layer, x0, x1, y0, y1, 0.0, 0.24, plinth_tid)

    if state >= 5:
        # 7 (intact), 6 (outer layer stripped), 5 (serious wall damage)
        h_total = 3.05
        add_box(bm, uv_layer, x0, x1, y0, y1, 0.24, 1.56, wall_tid, wall_face_map)
        bx1 = x1 + (0.03 if part == 'corner' else 0.0)
        by0 = y0 - (0.03 if part in ('corner', 'edge') else 0.0)
        add_box(bm, uv_layer, x0, bx1, by0, y1, 1.56, 1.70, plinth_tid)
        top_map = {**wall_face_map, 'top': roof_tid if state >= 6 else 29}
        add_box(bm, uv_layer, x0, x1, y0, y1, 1.70, h_total, wall_tid, top_map)
        if part in ('corner', 'edge'):
            add_box(bm, uv_layer, x0, x1, y0, y0 + 0.14, h_total, h_total + 0.22, plinth_tid)
        if part == 'corner':
            add_box(bm, uv_layer, x1 - 0.14, x1, y0, y1, h_total, h_total + 0.22, plinth_tid)
        if state == 7:
            if is_industrial:
                # Rooftop industrial / office superstructures + facade architectural details
                if ind_idx == 0:
                    # Style 8: Glass-curtain office sun-shading louvers + elevator penthouse
                    if part in ('corner', 'edge'):
                        add_box(bm, uv_layer, x0 + 0.06, x1 - 0.06, y0 - 0.09, y0 + 0.01, 1.30, 1.36, 32)
                        add_box(bm, uv_layer, x0 + 0.06, x1 - 0.06, y0 - 0.09, y0 + 0.01, 2.72, 2.78, 32)
                    add_box(bm, uv_layer, -0.48, 0.48, -0.35, 0.55, h_total, h_total + 0.52, 32)
                elif ind_idx == 1:
                    # Style 9: Heavy Industrial Plant exterior pipe riser & twin rooftop cooling/exhaust towers
                    if part in ('corner', 'edge'):
                        add_box(bm, uv_layer, 0.02, 0.16, y0 - 0.08, y0 + 0.01, 0.24, h_total + 0.30, 32)
                    add_box(bm, uv_layer, -0.55, -0.08, -0.35, 0.35, h_total, h_total + 0.58, 32, {'top': 33})
                    add_box(bm, uv_layer, 0.12, 0.58, -0.35, 0.35, h_total, h_total + 0.46, 25, {'top': 33})
                elif ind_idx == 2:
                    # Style 10: Brutalist Admin Office vertical pilaster fins + stepped cornice & AC housing
                    if part in ('corner', 'edge'):
                        for px in (-0.88, -0.04, 0.76):
                            if px + 0.10 <= x1:
                                add_box(bm, uv_layer, px, px + 0.10, y0 - 0.05, y0 + 0.01, 0.24, h_total, plinth_tid)
                    add_box(bm, uv_layer, -0.42, 0.42, -0.40, 0.45, h_total, h_total + 0.38, 32)
                else:
                    # Style 11: High-Bay Logistics Center loading dock canopy + twin chiller banks
                    if part in ('corner', 'edge'):
                        add_box(bm, uv_layer, -0.68, 0.10, y0 - 0.14, y0 + 0.01, 1.32, 1.42, 32)
                    add_box(bm, uv_layer, -0.60, 0.60, 0.05, 0.62, h_total, h_total + 0.36, 32)
            else:
                if part == 'core':
                    add_box(bm, uv_layer, -0.45, 0.45, -0.45, 0.45, h_total, h_total + 0.42, 32)
                elif part == 'edge':
                    add_box(bm, uv_layer, -0.30, 0.30, 0.10, 0.60, h_total, h_total + 0.28, 32)
    elif state == 4:
        # Stage 3: partial 2nd-floor wall & roof collapse + exposed rebar
        add_box(bm, uv_layer, x0, x1, y0, y1, 0.24, 1.68, 24, {'top': 29})
        add_box(bm, uv_layer, x0, x0 + 0.98, y0 + 0.18, y1, 1.68, 2.65, 24, {'top': 33})
        for rx in (-0.45, 0.05, 0.45):
            add_box(bm, uv_layer, rx, rx + 0.06, y0 + 0.10, y0 + 0.55, 1.68, 2.25, 31)
    elif state == 3:
        # Stage 4: 2nd-floor roof & slab collapse onto 1st floor
        add_box(bm, uv_layer, x0, x1, y0, y1, 0.24, 1.62, 24, {'top': 29})
        add_box(bm, uv_layer, -0.60, 0.55, -0.40, 0.55, 1.62, 1.82, 33)
        for rx in (-0.30, 0.25):
            add_box(bm, uv_layer, rx, rx + 0.06, -0.25, 0.25, 1.62, 1.98, 31)
    elif state == 2:
        # Stage 5: 1st-floor outer wall collapse
        add_box(bm, uv_layer, x0, x1, y0, y1, 0.24, 0.42, 29)
        add_box(bm, uv_layer, x0, x0 + 0.90, y0, y0 + 0.30, 0.42, 1.38, 24, {'top': 33})
        add_box(bm, uv_layer, x1 - 0.30, x1, y0 + 0.25, y1, 0.42, 1.15, 33)
    else:
        # Stage 6 (state 1): 1st-floor ceiling slab collapse & jagged concrete ruin with tilted slabs & rebar
        r_rng = random.Random(520 + PART_SEED_OFFSET[part])
        add_box(bm, uv_layer, x0, x1, y0, y1, 0.24, 0.34, 34)
        add_box(bm, uv_layer, x0 + 0.08, x1 - 0.12, y0 + 0.08, y1 - 0.12, 0.32, 0.42, 29)
        add_box(bm, uv_layer, -0.45, 0.35, -0.40, 0.35, 0.34, 0.43, 33)
        for wx0, wx1, wy0, wy1, wh, wtid in [
            (x0, x0 + 0.42, y0, y0 + 0.32, 1.04, 24),
            (x0 + 0.40, x0 + 0.78, y0, y0 + 0.26, 0.72, 33),
            (x0, x0 + 0.28, y0 + 0.30, y0 + 0.85, 0.88, 24),
            (x1 - 0.32, x1, y1 - 0.58, y1, 0.78, 33),
        ]:
            add_box(bm, uv_layer, wx0, wx1, wy0, wy1, 0.34, wh, wtid, {'top': 33})
        add_tilted_box(bm, uv_layer, -0.10, 0.10, 0.54, 1.05, 0.78, 0.14, 16, -15, 18, 29)
        add_tilted_box(bm, uv_layer, 0.28, -0.22, 0.46, 0.78, 0.58, 0.12, -14, 18, -24, 33)
        for rx, ry, rz, ang in [(-0.35, -0.15, 0.72, 18), (0.15, 0.25, 0.68, -22), (-0.12, 0.42, 0.82, 12)]:
            add_tilted_box(bm, uv_layer, rx, ry, rz, 0.05, 0.05, 0.65, ang, -ang * 0.7, 0, 31)
        for _ in range(10):
            cx = r_rng.uniform(-0.68, 0.68)
            cy = r_rng.uniform(-0.68, 0.68)
            add_tilted_box(
                bm, uv_layer, cx, cy, 0.42,
                r_rng.uniform(0.16, 0.34), r_rng.uniform(0.14, 0.28), r_rng.uniform(0.10, 0.22),
                r_rng.uniform(-18, 18), r_rng.uniform(-18, 18), r_rng.uniform(0, 90),
                r_rng.choice((29, 33, 34)),
            )

    if state >= 5:
        if is_industrial:
            if ind_idx == 0:
                # Glass-curtain office: wide reflective ribbon windows on both floors
                if part in ('corner', 'edge'):
                    add_window_recess(bm, uv_layer, 'south', -0.34, 0.50, 1.28, 0.60, y0, 47)
                    add_window_recess(bm, uv_layer, 'south', 0.36, 0.50, 1.28, 0.58, y0, 26)
                    add_window_recess(bm, uv_layer, 'south', -0.34, 1.90, 2.70, 0.60, y0, 26)
                    add_window_recess(bm, uv_layer, 'south', 0.36, 1.90, 2.70, 0.58, y0, 47)
                if part == 'corner':
                    add_window_recess(bm, uv_layer, 'east', -0.14, 0.50, 1.28, 0.56, x1, 47)
                    add_window_recess(bm, uv_layer, 'east', 0.48, 0.50, 1.28, 0.48, x1, 26)
                    add_window_recess(bm, uv_layer, 'east', -0.14, 1.90, 2.70, 0.56, x1, 47)
                    add_window_recess(bm, uv_layer, 'east', 0.48, 1.90, 2.70, 0.48, x1, 26)
            elif ind_idx in (1, 3):
                # Windowless 2-story Industrial Plant (1) & High-Bay Logistics Warehouse (3):
                # ground-floor roll-up cargo bay shutter + exterior steel louvers/ducts (no windows)
                if part in ('corner', 'edge'):
                    add_window_recess(bm, uv_layer, 'south', -0.30, 0.26, 1.28, 0.62, y0, 46)
                    add_box(bm, uv_layer, 0.24, 0.70, y0 - 0.04, y0 + 0.01, 0.62, 1.12, 32)
                    add_box(bm, uv_layer, -0.62, -0.08, y0 - 0.04, y0 + 0.01, 2.04, 2.52, 32)
                    add_box(bm, uv_layer, 0.16, 0.70, y0 - 0.04, y0 + 0.01, 2.04, 2.52, 32)
                if part == 'corner':
                    add_box(bm, uv_layer, x1 - 0.01, x1 + 0.04, -0.42, 0.12, 0.62, 1.12, 32)
                    add_box(bm, uv_layer, x1 - 0.01, x1 + 0.04, -0.42, 0.12, 2.04, 2.52, 32)
                    add_box(bm, uv_layer, x1 - 0.01, x1 + 0.04, 0.26, 0.72, 2.04, 2.52, 32)
            else:
                # Brutalist Administrative Office (ind_idx == 2): tall recessed window bays between concrete pilasters
                if part in ('corner', 'edge'):
                    add_window_recess(bm, uv_layer, 'south', -0.44, 0.48, 1.32, 0.48, y0, 26)
                    add_window_recess(bm, uv_layer, 'south', 0.36, 0.48, 1.32, 0.48, y0, 47)
                    add_window_recess(bm, uv_layer, 'south', -0.44, 1.88, 2.74, 0.48, y0, 47)
                    add_window_recess(bm, uv_layer, 'south', 0.36, 1.88, 2.74, 0.48, y0, 26)
                if part == 'corner':
                    add_window_recess(bm, uv_layer, 'east', -0.15, 0.48, 1.32, 0.46, x1, 47)
                    add_window_recess(bm, uv_layer, 'east', 0.48, 0.48, 1.32, 0.42, x1, 26)
                    add_window_recess(bm, uv_layer, 'east', -0.15, 1.88, 2.74, 0.46, x1, 26)
                    add_window_recess(bm, uv_layer, 'east', 0.48, 1.88, 2.74, 0.42, x1, 47)
        else:
            w1 = 26 if state == 7 else (36 if state >= 5 else 33)
            w2 = 27 if state == 7 else 36
            if part in ('corner', 'edge'):
                add_window_recess(bm, uv_layer, 'south', -0.35, 0.55, 1.25, 0.44, y0, w1)
                add_window_recess(bm, uv_layer, 'south', 0.35, 0.55, 1.25, 0.44, y0, w2)
                add_window_recess(bm, uv_layer, 'south', -0.35, 1.95, 2.68, 0.44, y0, w2)
                add_window_recess(bm, uv_layer, 'south', 0.35, 1.95, 2.68, 0.44, y0, w1)
            if part == 'corner':
                add_window_recess(bm, uv_layer, 'east', -0.15, 0.55, 1.25, 0.44, x1, w2)
                add_window_recess(bm, uv_layer, 'east', 0.48, 0.55, 1.25, 0.40, x1, w1)
                add_window_recess(bm, uv_layer, 'east', -0.15, 1.95, 2.68, 0.44, x1, w1)
                add_window_recess(bm, uv_layer, 'east', 0.48, 1.95, 2.68, 0.40, x1, w2)

    return bm


built_objects = []
manifest = {'states': []}

def emit(name, bm, meta):
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    obj.data.materials.append(mat)
    bpy.context.collection.objects.link(obj)
    built_objects.append(obj)
    manifest['states'].append({'name': name, 'triangles': len(mesh.polygons) * 2, **meta})

# House1: 12 intact styles (state 5: 0..7 residential, 8..11 industrial/office),
# 8 roof variants for states 4..3 (0..3 pitched shingle, 4..7 industrial/office),
# shared states 2..1, shared rubble 0
for part in ('corner', 'edge', 'core'):
    for style in range(12):
        emit(f'house1_s{style}_{part}_hp_5', build_house1_module(part, 5, style),
             {'kind': 'house1', 'part': part, 'style': style, 'state': 5})
    for state in (4, 3):
        for rstyle in range(8):
            emit(f'house1_r{rstyle}_{part}_hp_{state}', build_house1_module(part, state, rstyle),
                 {'kind': 'house1', 'part': part, 'roofStyle': rstyle, 'state': state})
    for state in (2, 1):
        emit(f'house1_{part}_hp_{state}', build_house1_module(part, state, 0),
             {'kind': 'house1', 'part': part, 'state': state})
emit('house1_hp_0', build_house1_module('core', 0, 0), {'kind': 'house1', 'part': 'rubble', 'state': 0})

# House2: 12 intact styles (state 7: 0..7 residential, 8..11 industrial/office),
# shared damaged states 6..1, shared rubble state 0
for part in ('corner', 'edge', 'core'):
    for style in range(12):
        emit(f'house2_s{style}_{part}_hp_7', build_house2_module(part, 7, style),
             {'kind': 'house2', 'part': part, 'style': style, 'state': 7})
    for state in (6, 5, 4, 3, 2, 1):
        emit(f'house2_{part}_hp_{state}', build_house2_module(part, state, 0),
             {'kind': 'house2', 'part': part, 'state': state})
emit('house2_hp_0', build_house2_module('core', 0, 0), {'kind': 'house2', 'part': 'rubble', 'state': 0})

bpy.ops.object.select_all(action='DESELECT')
for obj in built_objects:
    obj.location = (0, 0, 0)
    separate_coplanar_faces(obj)
    obj.select_set(True)
bpy.context.view_layer.objects.active = built_objects[0]

repo_root = Path(__file__).resolve().parents[3]
public_glb_dir = repo_root / 'public' / 'models' / 'terrain'
public_glb_dir.mkdir(parents=True, exist_ok=True)
glb_path = public_glb_dir / 'buildings.glb'

bpy.ops.export_scene.gltf(
    filepath=str(glb_path),
    export_format='GLB',
    use_selection=True,
    export_apply=True,
)

# Arrange showcase preview: 12 intact styles + shared damage stages
for obj in built_objects:
    obj.location = (500, 500, 0)  # tuck non-previewed parts away

for s in range(12):
    bpy.data.objects[f'house1_s{s}_corner_hp_5'].location = (-13.75 + s * 2.5, 5.5, 0)
    bpy.data.objects[f'house2_s{s}_corner_hp_7'].location = (-13.75 + s * 2.5, -1.5, 0)
for st, key_prefix in ((4, 'house1_r4_corner_hp_4'), (3, 'house1_r4_corner_hp_3'), (2, 'house1_corner_hp_2'), (1, 'house1_corner_hp_1')):
    bpy.data.objects[key_prefix].location = (-10 + (5 - st) * 2.5, 2.5, 0)
bpy.data.objects['house1_hp_0'].location = (-10 + 5 * 2.5, 2.5, 0)
for st in (6, 5, 4, 3, 2, 1):
    bpy.data.objects[f'house2_corner_hp_{st}'].location = (-10 + (7 - st) * 2.5, -4.8, 0)
bpy.data.objects['house2_hp_0'].location = (-10 + 7 * 2.5, -4.8, 0)

bpy.ops.mesh.primitive_plane_add(size=80, location=(0, 0, -0.02))
ground = bpy.context.object
gmat = bpy.data.materials.new('Preview_Ground')
gmat.use_nodes = True
gmat.node_tree.nodes.get('Principled BSDF').inputs['Base Color'].default_value = (0.09, 0.11, 0.15, 1)
ground.data.materials.append(gmat)

for pos, energy, sz in [((-10, -18, 22), 4500, 12), ((16, -12, 18), 3200, 10), ((2, 16, 15), 2200, 10)]:
    bpy.ops.object.light_add(type='AREA', location=pos)
    light = bpy.context.object
    light.data.energy = energy
    light.data.size = sz
    light.rotation_euler = (Vector((0, 0, 1.5)) - light.location).to_track_quat('-Z', 'Y').to_euler()

bpy.ops.object.camera_add(location=(0.0, -26.0, 19.5))
cam = bpy.context.object
cam.rotation_euler = (Vector((0.0, 0.0, 1.0)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
cam.data.type = 'ORTHO'
cam.data.ortho_scale = 34.0
scene.camera = cam
scene.render.filepath = str(OUT / 'buildings_preview.png')
bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'buildings.blend'))
bpy.ops.render.render(write_still=True)

(OUT / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
print('BUILDINGS_COMPLETE', len(built_objects), glb_path)
