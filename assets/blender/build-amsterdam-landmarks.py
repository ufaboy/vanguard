"""Build and export the Amsterdam 3D landmark pack (GLB, blend, preview, manifest).

Usage:
  blender --background --factory-startup --python assets/blender/build-amsterdam-landmarks.py -- <absolute assets/blender/landmarks_amsterdam>
"""
import json
import math
from pathlib import Path
import sys

import bpy
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parent / 'common'))
from color_remap import remap_corner_colors  # noqa: E402
from zfight import separate_coplanar_faces  # noqa: E402

ROOT = Path(__file__).resolve().parents[2]
args = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
if len(args) != 1 or not Path(args[0]).is_absolute():
    raise ValueError('Pass one absolute output directory inside assets/blender/.')
OUT = Path(args[0]).resolve()
if not OUT.is_relative_to(ROOT / 'assets' / 'blender'):
    raise ValueError('Output must stay inside assets/blender/.')
OUT.mkdir(parents=True, exist_ok=True)


class MeshBuilder:
    """Accumulates triangulated geometry with per-vertex RGB colors in Blender Z-up space."""

    def __init__(self):
        self.verts = []
        self.colors = []

    def tri(self, a, b, c, color):
        self.verts.extend((a, b, c))
        self.colors.extend((color, color, color))

    def quad(self, a, b, c, d, color):
        self.tri(a, b, c, color)
        self.tri(a, c, d, color)

    def box(self, cx, cy, z0, sx, sy, sz, color, top_color=None):
        hx, hy = sx * 0.5, sy * 0.5
        x0, x1 = cx - hx, cx + hx
        y0, y1 = cy - hy, cy + hy
        z1 = z0 + sz
        tc = top_color or color
        # Bottom (-Z)
        self.quad((x0, y1, z0), (x1, y1, z0), (x1, y0, z0), (x0, y0, z0), color)
        # Top (+Z)
        self.quad((x0, y0, z1), (x1, y0, z1), (x1, y1, z1), (x0, y1, z1), tc)
        # Front (-Y, South)
        self.quad((x0, y0, z0), (x1, y0, z0), (x1, y0, z1), (x0, y0, z1), color)
        # Back (+Y, North)
        self.quad((x1, y1, z0), (x0, y1, z0), (x0, y1, z1), (x1, y1, z1), color)
        # Left (-X, West)
        self.quad((x0, y1, z0), (x0, y0, z0), (x0, y0, z1), (x0, y1, z1), color)
        # Right (+X, East)
        self.quad((x1, y0, z0), (x1, y1, z0), (x1, y1, z1), (x1, y0, z1), color)

    def prism_y(self, cx, cy, z0, sx, sy, sz, color, roof_color=None):
        """Gable prism with ridge running along Y (front/back faces at -Y/+Y are triangles)."""
        hx, hy = sx * 0.5, sy * 0.5
        x0, x1 = cx - hx, cx + hx
        y0, y1 = cy - hy, cy + hy
        z1 = z0 + sz
        rc = roof_color or color
        # Front triangle (-Y)
        self.tri((x0, y0, z0), (x1, y0, z0), (cx, y0, z1), color)
        # Back triangle (+Y)
        self.tri((x1, y1, z0), (x0, y1, z0), (cx, y1, z1), color)
        # West slope
        self.quad((x0, y1, z0), (x0, y0, z0), (cx, y0, z1), (cx, y1, z1), rc)
        # East slope
        self.quad((x1, y0, z0), (x1, y1, z0), (cx, y1, z1), (cx, y0, z1), rc)
        # Bottom
        self.quad((x0, y1, z0), (x1, y1, z0), (x1, y0, z0), (x0, y0, z0), color)

    def prism_x(self, cx, cy, z0, sx, sy, sz, color, roof_color=None):
        """Gable prism with ridge running along X (west/east faces at -X/+X are triangles)."""
        hx, hy = sx * 0.5, sy * 0.5
        x0, x1 = cx - hx, cx + hx
        y0, y1 = cy - hy, cy + hy
        z1 = z0 + sz
        rc = roof_color or color
        # West triangle (-X)
        self.tri((x0, y1, z0), (x0, y0, z0), (x0, cy, z1), color)
        # East triangle (+X)
        self.tri((x1, y0, z0), (x1, y1, z0), (x1, cy, z1), color)
        # South slope (-Y)
        self.quad((x0, y0, z0), (x1, y0, z0), (x1, cy, z1), (x0, cy, z1), rc)
        # North slope (+Y)
        self.quad((x1, y1, z0), (x0, y1, z0), (x0, cy, z1), (x1, cy, z1), rc)
        # Bottom
        self.quad((x0, y1, z0), (x1, y1, z0), (x1, y0, z0), (x0, y0, z0), color)

    def cylinder(self, cx, cy, z0, r_bot, r_top, height, segs, color, cap_top=True, cap_bot=True):
        z1 = z0 + height
        for i in range(segs):
            a0 = (2.0 * math.pi * i) / segs
            a1 = (2.0 * math.pi * (i + 1)) / segs
            c0, s0 = math.cos(a0), math.sin(a0)
            c1, s1 = math.cos(a1), math.sin(a1)
            b0 = (cx + r_bot * c0, cy + r_bot * s0, z0)
            b1 = (cx + r_bot * c1, cy + r_bot * s1, z0)
            t0 = (cx + r_top * c0, cy + r_top * s0, z1)
            t1 = (cx + r_top * c1, cy + r_top * s1, z1)
            self.quad(b0, b1, t1, t0, color)
            if cap_top and r_top > 1e-4:
                self.tri((cx, cy, z1), t0, t1, color)
            if cap_bot and r_bot > 1e-4:
                self.tri((cx, cy, z0), b1, b0, color)

    def dome(self, cx, cy, z0, rx, ry, rz, segs, rings, color):
        for r in range(rings):
            phi0 = (math.pi * 0.5 * r) / rings
            phi1 = (math.pi * 0.5 * (r + 1)) / rings
            cr0, sr0 = math.cos(phi0), math.sin(phi0)
            cr1, sr1 = math.cos(phi1), math.sin(phi1)
            for i in range(segs):
                a0 = (2.0 * math.pi * i) / segs
                a1 = (2.0 * math.pi * (i + 1)) / segs
                p00 = (cx + rx * cr0 * math.cos(a0), cy + ry * cr0 * math.sin(a0), z0 + rz * sr0)
                p10 = (cx + rx * cr0 * math.cos(a1), cy + ry * cr0 * math.sin(a1), z0 + rz * sr0)
                p01 = (cx + rx * cr1 * math.cos(a0), cy + ry * cr1 * math.sin(a0), z0 + rz * sr1)
                p11 = (cx + rx * cr1 * math.cos(a1), cy + ry * cr1 * math.sin(a1), z0 + rz * sr1)
                if r == rings - 1:
                    self.tri(p00, p10, (cx, cy, z0 + rz), color)
                else:
                    self.quad(p00, p10, p11, p01, color)


def add_window_grid(mb, cx, y_face, z_base, cols, rows, dx, dz, win_w, win_h, frame_col, glass_col, outward_sign=-1):
    """Adds framed windows protruding slightly from a Y-facing wall without z-fighting."""
    fy = y_face + outward_sign * 0.03
    gy = y_face + outward_sign * 0.045
    start_x = cx - (cols - 1) * dx * 0.5
    for r in range(rows):
        wz = z_base + r * dz
        for c in range(cols):
            wx = start_x + c * dx
            # White frame surround
            mb.box(wx, fy, wz, win_w, 0.06, win_h, frame_col)
            # Dark glass pane slightly proud of frame
            mb.box(wx, gy, wz + 0.05, win_w - 0.10, 0.04, win_h - 0.10, glass_col)
            # Horizontal mullion bar
            mb.box(wx, gy + outward_sign * 0.015, wz + win_h * 0.48, win_w - 0.08, 0.03, 0.04, frame_col)


def build_canal_houses():
    mb = MeshBuilder()

    # Shared palette
    quayside = (0.40, 0.39, 0.37)
    stone_trim = (0.85, 0.80, 0.70)
    frame_white = (0.92, 0.91, 0.87)
    glass_dark = (0.12, 0.18, 0.26)
    stoop_stone = (0.62, 0.60, 0.56)
    beam_dark = (0.14, 0.12, 0.10)

    # 4x2 cell cobblestone plinth (8.0 x 4.0)
    mb.box(0.0, 0.0, 0.0, 8.0, 4.0, 0.18, quayside, (0.46, 0.44, 0.41))

    houses = [
        # (cx, width, depth, wall_z, roof_h, gable_type, wall_col, roof_col, door_col)
        (-3.20, 1.54, 3.30, 3.65, 1.45, 'stepped', (0.37, 0.16, 0.12), (0.49, 0.22, 0.14), (0.14, 0.29, 0.18)),
        (-1.60, 1.56, 3.46, 3.85, 1.55, 'bell',    (0.62, 0.44, 0.19), (0.18, 0.20, 0.24), (0.16, 0.24, 0.34)),
        ( 0.00, 1.54, 3.36, 3.75, 1.50, 'neck',    (0.18, 0.17, 0.18), (0.52, 0.24, 0.15), (0.45, 0.14, 0.12)),
        ( 1.60, 1.56, 3.28, 3.55, 1.40, 'stepped', (0.31, 0.43, 0.34), (0.20, 0.21, 0.24), (0.18, 0.26, 0.20)),
        ( 3.20, 1.54, 3.40, 3.70, 1.48, 'bell',    (0.54, 0.23, 0.16), (0.19, 0.21, 0.25), (0.16, 0.22, 0.17)),
    ]

    for cx, w, d, wall_h, roof_h, gtype, wall_col, roof_col, door_col in houses:
        z0 = 0.18
        # Slight back-offset so front facades vary naturally along the canal
        cy = 0.10 + (0.04 if gtype == 'bell' else 0.0)
        y_front = cy - d * 0.5
        y_back = cy + d * 0.5

        # Stone foundation band
        mb.box(cx, cy, z0, w + 0.02, d + 0.02, 0.32, stoop_stone)
        # Main brick/plaster body
        mb.box(cx, cy, z0 + 0.32, w, d, wall_h - 0.32, wall_col)
        # Cornice band under gable
        z_eave = z0 + wall_h
        mb.box(cx, y_front - 0.02, z_eave - 0.10, w + 0.04, 0.12, 0.12, stone_trim)

        # Pitched tiled roof behind the front gable
        mb.prism_y(cx, cy + 0.08, z_eave, w - 0.02, d - 0.18, roof_h, wall_col, roof_col)

        # Front gable silhouette (facing -Y)
        g_y = y_front - 0.04
        if gtype == 'stepped':
            steps = 5
            for s in range(steps):
                frac = s / steps
                sw = w * (1.0 - frac * 0.78)
                sh = (roof_h + 0.25) / steps
                sz = z_eave + s * sh
                mb.box(cx, g_y, sz, sw, 0.16, sh, wall_col)
                mb.box(cx, g_y, sz + sh, sw + 0.06, 0.20, 0.07, stone_trim)
        elif gtype == 'bell':
            # Curved bell-gable profile using stacked tapered tiers + stone coping
            tiers = 6
            for s in range(tiers):
                t = s / (tiers - 1)
                # S-curve bell profile
                sw = w * (0.98 - 0.72 * (0.5 - 0.5 * math.cos(t * math.pi)))
                sh = (roof_h + 0.25) / tiers
                sz = z_eave + s * sh
                mb.box(cx, g_y, sz, sw, 0.16, sh, wall_col)
                mb.box(cx, g_y, sz + sh * 0.85, sw + 0.05, 0.19, 0.06, stone_trim)
            # Curved pediment crest
            mb.cylinder(cx, g_y, z_eave + roof_h + 0.18, 0.24, 0.08, 0.18, 10, stone_trim)
        elif gtype == 'neck':
            # Wide base shoulder + scrolled volutes + tall narrow neck + triangular pediment
            mb.box(cx, g_y, z_eave, w * 0.96, 0.16, 0.35, wall_col)
            mb.box(cx - w * 0.34, g_y, z_eave + 0.28, w * 0.24, 0.18, 0.30, stone_trim)
            mb.box(cx + w * 0.34, g_y, z_eave + 0.28, w * 0.24, 0.18, 0.30, stone_trim)
            neck_w = w * 0.48
            neck_h = roof_h - 0.15
            mb.box(cx, g_y, z_eave + 0.35, neck_w, 0.16, neck_h, wall_col)
            mb.box(cx - neck_w * 0.52, g_y, z_eave + 0.35, 0.08, 0.18, neck_h, stone_trim)
            mb.box(cx + neck_w * 0.52, g_y, z_eave + 0.35, 0.08, 0.18, neck_h, stone_trim)
            mb.prism_y(cx, g_y, z_eave + 0.35 + neck_h, neck_w + 0.14, 0.22, 0.28, stone_trim, stone_trim)

        # Hoisting beam (hijsbalk) near gable top
        mb.box(cx, y_front - 0.22, z_eave + roof_h * 0.78, 0.08, 0.36, 0.08, beam_dark)

        # Attic gable window
        mb.box(cx, y_front - 0.09, z_eave + 0.22, 0.34, 0.08, 0.48, frame_white)
        mb.box(cx, y_front - 0.11, z_eave + 0.26, 0.26, 0.05, 0.38, glass_dark)

        # Front door + stoop on ground floor
        mb.box(cx - 0.34, y_front - 0.16, z0, 0.52, 0.30, 0.22, stoop_stone)
        mb.box(cx - 0.34, y_front - 0.04, z0 + 0.22, 0.38, 0.08, 0.72, frame_white)
        mb.box(cx - 0.34, y_front - 0.06, z0 + 0.24, 0.30, 0.05, 0.62, door_col)
        # Ground-floor window beside door
        mb.box(cx + 0.28, y_front - 0.04, z0 + 0.28, 0.44, 0.07, 0.68, frame_white)
        mb.box(cx + 0.28, y_front - 0.06, z0 + 0.33, 0.34, 0.05, 0.58, glass_dark)

        # Upper 2 floors of front windows (2 columns x 2 rows)
        add_window_grid(mb, cx, y_front, z0 + 1.25, 2, 2, 0.64, 1.08, 0.42, 0.72, frame_white, glass_dark, outward_sign=-1)
        # Rear windows (+Y) so back looks detailed too
        add_window_grid(mb, cx, y_back, z0 + 0.90, 2, 2, 0.64, 1.15, 0.40, 0.68, frame_white, glass_dark, outward_sign=+1)

        # Brick chimney on roof
        mb.box(cx + w * 0.26, cy + 0.35, z_eave + roof_h * 0.45, 0.24, 0.24, 0.85, (0.34, 0.16, 0.13))
        mb.box(cx + w * 0.26, cy + 0.35, z_eave + roof_h * 0.45 + 0.85, 0.28, 0.28, 0.06, stone_trim)

    return mb


def build_westerkerk():
    mb = MeshBuilder()

    # Palette
    plinth_col = (0.54, 0.52, 0.47)
    brick_red = (0.49, 0.22, 0.16)
    brick_dark = (0.39, 0.17, 0.12)
    sandstone = (0.85, 0.80, 0.70)
    sandstone_shade = (0.75, 0.70, 0.61)
    slate_roof = (0.20, 0.23, 0.28)
    slate_dark = (0.14, 0.16, 0.21)
    glass_dark = (0.13, 0.19, 0.27)
    frame_cream = (0.90, 0.87, 0.80)
    crown_blue = (0.10, 0.28, 0.70)
    gold = (0.93, 0.74, 0.20)
    clock_face = (0.14, 0.15, 0.17)

    # 3x2 cell base plinth (6.0 x 4.0)
    mb.box(0.0, 0.0, 0.0, 6.0, 4.0, 0.22, plinth_col, (0.60, 0.58, 0.53))

    # --- CHURCH NAVE (East-Center: X from -1.25 to +2.85) ---
    nave_cx = 0.80
    nave_w = 4.05
    nave_d = 3.10
    z_base = 0.22
    nave_h = 3.25
    roof_h = 1.55

    # Nave stone base + brick body + sandstone cornice
    mb.box(nave_cx, 0.0, z_base, nave_w + 0.08, nave_d + 0.08, 0.42, sandstone_shade)
    mb.box(nave_cx, 0.0, z_base + 0.42, nave_w, nave_d, nave_h - 0.42, brick_red)
    # Horizontal Renaissance sandstone stringcourse
    mb.box(nave_cx, 0.0, z_base + 1.85, nave_w + 0.06, nave_d + 0.06, 0.12, sandstone)
    # Eave cornice
    mb.box(nave_cx, 0.0, z_base + nave_h, nave_w + 0.12, nave_d + 0.12, 0.16, sandstone)

    # Nave pitched slate roof (ridge along X)
    z_nave_top = z_base + nave_h + 0.16
    mb.prism_x(nave_cx, 0.0, z_nave_top, nave_w + 0.08, nave_d + 0.16, roof_h, brick_red, slate_roof)
    # East gable sandstone coping
    mb.prism_x(nave_cx + nave_w * 0.5 + 0.02, 0.0, z_nave_top, 0.12, nave_d + 0.12, roof_h + 0.08, sandstone, sandstone)

    # Cross-transept bay (wider north-south, X = +0.80)
    tr_cx = 0.80
    tr_w = 1.38
    tr_d = 3.74
    mb.box(tr_cx, 0.0, z_base, tr_w + 0.06, tr_d + 0.06, 0.42, sandstone_shade)
    mb.box(tr_cx, 0.0, z_base + 0.42, tr_w, tr_d, nave_h - 0.42, brick_dark)
    mb.box(tr_cx, 0.0, z_base + nave_h, tr_w + 0.10, tr_d + 0.10, 0.16, sandstone)
    mb.prism_y(tr_cx, 0.0, z_nave_top, tr_w + 0.06, tr_d + 0.12, roof_h * 0.95, brick_red, slate_roof)
    # Sandstone pediment trim on South & North transept gables
    for sy in (-1, 1):
        gy = sy * (tr_d * 0.5 + 0.04)
        mb.box(tr_cx, gy, z_nave_top - 0.05, tr_w + 0.14, 0.10, 0.12, sandstone)
        mb.prism_y(tr_cx, gy, z_nave_top + 0.07, tr_w + 0.10, 0.10, roof_h * 0.92, sandstone, sandstone)
        # Tall arched transept window
        mb.box(tr_cx, gy + sy * 0.03, z_base + 0.95, 0.62, 0.08, 1.85, sandstone)
        mb.box(tr_cx, gy + sy * 0.05, z_base + 1.02, 0.48, 0.06, 1.70, glass_dark)
        mb.box(tr_cx, gy + sy * 0.07, z_base + 1.85, 0.48, 0.04, 0.05, frame_cream)
        mb.box(tr_cx, gy + sy * 0.07, z_base + 1.02, 0.04, 0.04, 1.70, frame_cream)

    # Tall arched nave windows along South (-Y) and North (+Y) walls
    for wx in (-0.45, 2.05):
        for sy in (-1, 1):
            wy = sy * (nave_d * 0.5 + 0.02)
            mb.box(wx, wy, z_base + 0.95, 0.56, 0.08, 1.85, sandstone)
            mb.box(wx, wy + sy * 0.025, z_base + 1.02, 0.42, 0.06, 1.70, glass_dark)
            mb.box(wx, wy + sy * 0.04, z_base + 1.85, 0.42, 0.04, 0.05, frame_cream)
            mb.box(wx, wy + sy * 0.04, z_base + 1.02, 0.04, 0.04, 1.70, frame_cream)

    # East apse windows (+X face)
    ex = nave_cx + nave_w * 0.5 + 0.02
    for wy in (-0.75, 0.0, 0.75):
        mb.box(ex, wy, z_base + 1.05, 0.08, 0.44, 1.75, sandstone)
        mb.box(ex + 0.025, wy, z_base + 1.12, 0.06, 0.32, 1.60, glass_dark)

    # Small east ridge turret / fleche
    mb.box(2.25, 0.0, z_nave_top + roof_h * 0.72, 0.38, 0.38, 0.75, slate_dark)
    mb.cylinder(2.25, 0.0, z_nave_top + roof_h * 0.72 + 0.75, 0.24, 0.02, 0.78, 8, slate_roof)

    # --- WESTERTOREN BELL TOWER (West end: X = -2.02, Y = 0.0) ---
    tx, ty = -2.02, 0.0

    # Tier 1: Red-brick shaft with sandstone quoins (Z = 0.22 to 5.40)
    t1_w = 1.74
    t1_h = 5.18
    mb.box(tx, ty, z_base, t1_w + 0.12, t1_w + 0.12, 0.55, sandstone_shade)
    mb.box(tx, ty, z_base + 0.55, t1_w, t1_w, t1_h - 0.55, brick_red)
    # Corner sandstone pilasters / quoins
    for sx in (-1, 1):
        for sy in (-1, 1):
            mb.box(tx + sx * (t1_w * 0.5 - 0.06), ty + sy * (t1_w * 0.5 - 0.06), z_base + 0.55, 0.22, 0.22, t1_h - 0.55, sandstone)
    # West entrance portal (-X)
    mb.box(tx - t1_w * 0.5 - 0.04, ty, z_base, 0.12, 0.84, 1.45, sandstone)
    mb.box(tx - t1_w * 0.5 - 0.07, ty, z_base + 0.04, 0.08, 0.56, 1.22, (0.18, 0.13, 0.10))
    # Tall belfry arch windows on Tier 1
    for sx, sy in ((-1, 0), (0, -1), (0, 1)):
        wx = tx + sx * (t1_w * 0.5 + 0.02)
        wy = ty + sy * (t1_w * 0.5 + 0.02)
        sw = 0.08 if sx != 0 else 0.54
        sd = 0.54 if sx != 0 else 0.08
        mb.box(wx, wy, z_base + 2.40, sw, sd, 1.80, sandstone)
        mb.box(wx + sx * 0.025, wy + sy * 0.025, z_base + 2.48, sw * 0.85, sd * 0.85, 1.62, glass_dark)

    # Tier 1 cornice & balustrade at Z = 5.40
    z_t2 = z_base + t1_h
    mb.box(tx, ty, z_t2 - 0.12, t1_w + 0.24, t1_w + 0.24, 0.18, sandstone)
    mb.box(tx, ty, z_t2 + 0.06, t1_w + 0.16, t1_w + 0.16, 0.22, sandstone_shade)

    # Tier 2: Sandstone clock & bell stage (Z = 5.40 to 7.35)
    t2_w = 1.34
    t2_h = 1.95
    mb.box(tx, ty, z_t2, t2_w, t2_w, t2_h, sandstone)
    # Paired corner pilasters
    for sx in (-1, 1):
        for sy in (-1, 1):
            mb.box(tx + sx * (t2_w * 0.48), ty + sy * (t2_w * 0.48), z_t2, 0.18, 0.18, t2_h, sandstone_shade)
    # 4 Clock faces + belfry louvres
    for sx, sy in ((-1, 0), (1, 0), (0, -1), (0, 1)):
        cx_f = tx + sx * (t2_w * 0.5 + 0.03)
        cy_f = ty + sy * (t2_w * 0.5 + 0.03)
        sw = 0.06 if sx != 0 else 0.48
        sd = 0.48 if sx != 0 else 0.06
        # Lower louvre
        mb.box(cx_f, cy_f, z_t2 + 0.26, sw, sd, 0.72, slate_dark)
        # Clock dial above
        mb.box(cx_f, cy_f, z_t2 + 1.18, sw, sd, 0.48, gold)
        mb.box(cx_f + sx * 0.015, cy_f + sy * 0.015, z_t2 + 1.23, sw * 0.9, sd * 0.8, 0.38, clock_face)

    # Tier 2 cornice & balustrade at Z = 7.35
    z_t3 = z_t2 + t2_h
    mb.box(tx, ty, z_t3 - 0.08, t2_w + 0.24, t2_w + 0.24, 0.16, sandstone)
    mb.box(tx, ty, z_t3 + 0.08, t2_w + 0.14, t2_w + 0.14, 0.18, sandstone_shade)

    # Tier 3: Octagonal carillon lantern (Z = 7.35 to 9.15)
    t3_h = 1.75
    mb.cylinder(tx, ty, z_t3, 0.62, 0.58, 0.24, 8, sandstone_shade)
    # 8 slender columns around the open carillon chamber
    for i in range(8):
        ang = (2.0 * math.pi * i) / 8.0 + math.pi / 8.0
        px = tx + 0.48 * math.cos(ang)
        py = ty + 0.48 * math.sin(ang)
        mb.cylinder(px, py, z_t3 + 0.24, 0.075, 0.065, t3_h - 0.36, 6, sandstone)
    # Inner dark bell-core
    mb.cylinder(tx, ty, z_t3 + 0.24, 0.22, 0.20, t3_h - 0.36, 8, slate_dark)
    # Lantern entablature
    z_cupola = z_t3 + t3_h - 0.12
    mb.cylinder(tx, ty, z_cupola, 0.64, 0.64, 0.18, 8, sandstone)

    # Tier 4: Dark slate ogee cupola + Imperial Crown spire (Z = 9.15 to 11.50)
    z_dome = z_cupola + 0.18
    mb.dome(tx, ty, z_dome, 0.56, 0.56, 0.68, 12, 5, slate_roof)
    z_spire = z_dome + 0.65
    mb.cylinder(tx, ty, z_spire, 0.20, 0.08, 0.65, 8, slate_dark)

    # Iconic Blue & Gold Imperial Crown of Maximilian I
    z_crown = z_spire + 0.65
    mb.cylinder(tx, ty, z_crown, 0.26, 0.30, 0.10, 12, gold)
    mb.dome(tx, ty, z_crown + 0.10, 0.28, 0.28, 0.34, 12, 4, crown_blue)
    # Gold imperial crown arches & cross finial (reaching Z = 11.50)
    mb.box(tx, ty, z_crown + 0.10, 0.58, 0.06, 0.38, gold)
    mb.box(tx, ty, z_crown + 0.10, 0.06, 0.58, 0.38, gold)
    mb.cylinder(tx, ty, z_crown + 0.44, 0.07, 0.07, 0.12, 8, gold)
    mb.box(tx, ty, z_crown + 0.56, 0.04, 0.04, 0.34, gold)
    mb.box(tx, ty, z_crown + 0.74, 0.22, 0.04, 0.04, gold)

    return mb


def make_object(name, mb, material):
    mesh = bpy.data.meshes.new(name + '_Mesh')
    faces = [(i, i + 1, i + 2) for i in range(0, len(mb.verts), 3)]
    mesh.from_pydata(mb.verts, [], faces)
    mesh.update()
    attr = mesh.color_attributes.new(name='Color', type='FLOAT_COLOR', domain='CORNER')
    for loop in mesh.loops:
        r, g, b = mb.colors[loop.vertex_index]
        attr.data[loop.index].color = (r, g, b, 1.0)
    mesh.materials.append(material)
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.scene.collection.objects.link(obj)
    obj.select_set(True)
    return obj, len(faces)


# Colour grade of the v4.3.0 monument overhaul, first applied to the exported GLB: script colour
# (glTF linear RGB) -> committed colour. Regenerate it when the palette changes.
COLOR_GRADE = {
    'AMSTERDAM_CANAL_HOUSES': {
        (0.4, 0.39, 0.37): (0.18, 0.174, 0.164),
        (0.46, 0.44, 0.41): (0.21, 0.2, 0.185),
        (0.62, 0.6, 0.56): (0.24, 0.236, 0.226),
        (0.37, 0.16, 0.12): (0.21, 0.085, 0.065),
        (0.85, 0.8, 0.7): (0.36, 0.32, 0.26),
        (0.49, 0.22, 0.14): (0.24, 0.106, 0.07),
        (0.92, 0.91, 0.87): (0.42, 0.4, 0.359),
        (0.34, 0.16, 0.13): (0.21, 0.095, 0.08),
        (0.62, 0.44, 0.19): (0.3, 0.2, 0.085),
        (0.18, 0.17, 0.18): (0.13, 0.12, 0.125),
        (0.52, 0.24, 0.15): (0.255, 0.115, 0.075),
        (0.45, 0.14, 0.12): (0.24, 0.075, 0.065),
        (0.31, 0.43, 0.34): (0.145, 0.215, 0.164),
        (0.54, 0.23, 0.16): (0.27, 0.106, 0.075),
    },
    'WESTERKERK': {
        (0.54, 0.52, 0.47): (0.259, 0.245, 0.216),
        (0.6, 0.58, 0.53): (0.299, 0.284, 0.252),
        (0.75, 0.7, 0.61): (0.331, 0.294, 0.239),
        (0.49, 0.22, 0.16): (0.299, 0.124, 0.089),
        (0.85, 0.8, 0.7): (0.419, 0.375, 0.304),
        (0.39, 0.17, 0.12): (0.23, 0.095, 0.066),
        (0.9, 0.87, 0.8): (0.481, 0.447, 0.378),
    },
}


def main():
    bpy.ops.object.select_all(action='SELECT')
    bpy.ops.object.delete(use_global=False)

    material = bpy.data.materials.new('Amsterdam_Masonry')
    material.use_nodes = True
    material.use_backface_culling = True  # closed solids: single-sided in glTF
    nodes = material.node_tree.nodes
    shader = nodes.get('Principled BSDF')
    shader.inputs['Roughness'].default_value = 0.86
    colors = nodes.new('ShaderNodeVertexColor')
    colors.layer_name = 'Color'
    material.node_tree.links.new(colors.outputs['Color'], shader.inputs['Base Color'])

    specs = [
        ('AMSTERDAM_CANAL_HOUSES', build_canal_houses(), {'cols': 4, 'rows': 2, 'height': 5.5}),
        ('WESTERKERK', build_westerkerk(), {'cols': 3, 'rows': 2, 'height': 11.5}),
    ]

    built = []
    manifest = {'landmarks': []}
    for name, mb, meta in specs:
        obj, tri_count = make_object(name, mb, material)
        built.append(obj)
        zs = [v[2] for v in mb.verts]
        xs = [v[0] for v in mb.verts]
        ys = [v[1] for v in mb.verts]
        manifest['landmarks'].append({
            'name': name,
            'triangles': tri_count,
            'cols': meta['cols'],
            'rows': meta['rows'],
            'footprint': f"{meta['cols']}x{meta['rows']}",
            'bounds': {
                'x': [round(min(xs), 3), round(max(xs), 3)],
                'y': [round(min(ys), 3), round(max(ys), 3)],
                'z': [round(min(zs), 3), round(max(zs), 3)],
            },
        })

    for obj in built:
        remap_corner_colors(obj, COLOR_GRADE.get(obj.name))
        separate_coplanar_faces(obj)

    # Export both models at origin (0, 0, 0)
    bpy.context.view_layer.objects.active = built[0]
    target = ROOT / 'public' / 'models' / 'landmarks' / 'amsterdam_landmarks.glb'
    bpy.ops.export_scene.gltf(filepath=str(target), export_format='GLB', use_selection=True, export_apply=True)

    # Preview layout only (after GLB export)
    built[0].location = (-4.8, 0.0, 0.0)
    built[1].location = (4.8, 0.0, 0.0)

    bpy.ops.mesh.primitive_plane_add(size=100, location=(0, 0, -0.02))
    ground = bpy.context.object
    floor = bpy.data.materials.new('Preview_Ground')
    floor.diffuse_color = (0.10, 0.13, 0.09, 1.0)
    ground.data.materials.append(floor)

    scene = bpy.context.scene
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1500
    scene.render.resolution_y = 1100
    scene.render.resolution_percentage = 100
    scene.world.color = (0.22, 0.25, 0.32)

    for pos, power, size in [((-14, -18, 24), 6800, 12), ((16, -8, 18), 3800, 10), ((0, 18, 20), 4200, 12)]:
        bpy.ops.object.light_add(type='AREA', location=pos)
        lamp = bpy.context.object
        lamp.data.energy = power
        lamp.data.shape = 'DISK'
        lamp.data.size = size
        lamp.rotation_euler = (Vector((0, 0, 3.5)) - lamp.location).to_track_quat('-Z', 'Y').to_euler()

    bpy.ops.object.camera_add(location=(16, -26, 20))
    camera = bpy.context.object
    camera.rotation_euler = (Vector((0.2, 0.0, 3.5)) - camera.location).to_track_quat('-Z', 'Y').to_euler()
    camera.data.type = 'ORTHO'
    camera.data.ortho_scale = 22
    scene.camera = camera
    scene.view_settings.view_transform = 'AgX'

    scene.render.filepath = str(OUT / 'amsterdam_landmarks_preview.png')
    bpy.ops.wm.save_as_mainfile(filepath=str(OUT / 'amsterdam_landmarks.blend'))
    bpy.ops.render.render(write_still=True)

    (OUT / 'manifest.json').write_text(json.dumps(manifest, indent=2) + '\n', encoding='utf-8')
    print('AMSTERDAM_LANDMARKS_COMPLETE', json.dumps(manifest))


if __name__ == '__main__':
    main()
