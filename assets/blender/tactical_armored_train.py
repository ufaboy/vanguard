"""Procedural Blender builders for the armored train and its burnt-out wrecks.

Models exported into `tactical.glb` (keys read by `public/src/game/terrains/tactical-models.js`):
  - `ARMORED_LOCOMOTIVE`        armored diesel locomotive: faceted cab with vision slits, sloped
                                engine casing, armored radiator louvres, Co-Co bogies behind skirts.
  - `ARMORED_TURRET_CAR`        casemate artillery car with MG sponsons (turret ring at z = 1.18).
  - `ARMORED_TURRET_HEAD`       cast tank turret with a long gun pointing -Y (pivot at the origin).
  - `ARMORED_ROCKET_CAR`        rocket & APS car with two armored radar cabins (pivot at z = 1.13).
  - `ARMORED_ROCKET_TURRET`     2x4 launch container on a rotating yoke (pivot at the origin).
  - `ARMORED_LOCOMOTIVE_WRECK`, `ARMORED_TURRET_CAR_WRECK`, `ARMORED_ROCKET_CAR_WRECK`
                                burnt hulks with the same silhouette: charred / rusted plates,
                                shell holes, peeled roof plates, a blown-off turret or launcher,
                                dropped skirts and smouldering embers.

Material slots follow `build-tactical-terrain.py`: 0 steel, 1 painted (neutral white, tinted at
runtime by `paintHex`), 2 matte, 3 glow, 4 accent. Wrecks use no painted slot, so they never tint.

Coordinate convention: X width, -Y front, Z up, z = 0 is the wheel contact plane.
"""
from contextlib import contextmanager
import math

import bpy
import bmesh
from mathutils import Matrix, Vector

STEEL, PAINT, MATTE, GLOW, ACCENT = range(5)

# Neutral paint shades: multiplied by the runtime paint colour, they only shade panels.
P_HULL = 0xFFFFFF
P_PANEL = 0xE4E4E4
P_DARK = 0xC4C4C4

DARK_STEEL = 0x2A2E32
STEEL_MID = 0x3B4046
STEEL_LIGHT = 0x6B7178
WHEEL_TREAD = 0x8A8F95
GLASS = 0x0E151C
RUBBER = 0x161616
TARP = 0x55533F

BURNT = (0x1B1816, 0x26201C, 0x3A2C24, 0x5A3A26, 0x7A4628, 0x4A4440, 0x67605A, 0x2E2A27, 0x6E4028)
BURNT_STEEL = (0x1A1919, 0x23201E, 0x2C2724, 0x37302B, 0x463427)
RUST = 0x6A3519
SOOT = 0x0C0B0A
HOLE = 0x050505
EMBER = 0xD9531A
EMBER_HOT = 0xF08A24


def _srgb_to_linear(c):
    if c <= 0.04045:
        return c / 12.92
    return ((c + 0.055) / 1.055) ** 2.4


def _hex_color(hex_val, scale=1.0):
    r = ((hex_val >> 16) & 0xFF) / 255.0
    g = ((hex_val >> 8) & 0xFF) / 255.0
    b = (hex_val & 0xFF) / 255.0
    return (
        min(1.0, max(0.0, _srgb_to_linear(r) * scale)),
        min(1.0, max(0.0, _srgb_to_linear(g) * scale)),
        min(1.0, max(0.0, _srgb_to_linear(b) * scale)),
        1.0,
    )


def rot(rx=0.0, ry=0.0, rz=0.0):
    return Matrix.Rotation(rz, 4, 'Z') @ Matrix.Rotation(ry, 4, 'Y') @ Matrix.Rotation(rx, 4, 'X')


def move(x=0.0, y=0.0, z=0.0):
    return Matrix.Translation((x, y, z))


class ArmorBuilder:
    """Watertight, vertex-coloured bmesh builder with a transform stack and a wreck colour pass."""

    def __init__(self, name, materials, wreck=False, seed=1):
        self.name = name
        self.materials = materials
        self.wreck = wreck
        self.seed = seed
        self.bm = bmesh.new()
        self.color_layer = self.bm.loops.layers.color.new('Color')
        self.part = 0
        self.xf = Matrix.Identity(4)

    def rand(self):
        self.part += 1
        v = math.sin(self.part * 12.9898 + self.seed * 78.233) * 43758.5453
        return v - math.floor(v)

    @contextmanager
    def frame(self, matrix):
        prev = self.xf
        self.xf = prev @ matrix
        try:
            yield
        finally:
            self.xf = prev

    def _resolve(self, color, mat, keep):
        if not self.wreck or keep:
            return color, mat
        r = self.rand()
        if mat in (PAINT, ACCENT):
            return BURNT[int(r * len(BURNT)) % len(BURNT)], MATTE
        if mat == GLOW:
            return HOLE, STEEL
        if mat == STEEL:
            return BURNT_STEEL[int(r * len(BURNT_STEEL)) % len(BURNT_STEEL)], STEEL
        return BURNT[int(r * 3) % 3], MATTE

    def _tag(self, faces, color, mat, keep=False, smooth=False):
        color, mat = self._resolve(color, mat, keep)
        shade = 1.0 if mat == GLOW else 0.97 + self.rand() * 0.06
        col = _hex_color(color, shade)
        for f in faces:
            f.material_index = mat
            if smooth and len(f.verts) == 4:
                f.smooth = True
            for loop in f.loops:
                loop[self.color_layer] = col

    def box(self, w, d, h, x=0.0, y=0.0, z=0.0, color=P_HULL, mat=PAINT, rx=0.0, ry=0.0, rz=0.0, keep=False):
        """Box of size (w, d, h) whose base centre sits at (x, y, z); rotation is about its centre."""
        verts = bmesh.ops.create_cube(self.bm, size=1.0)['verts']
        m = self.xf @ move(x, y, z + h * 0.5) @ rot(rx, ry, rz) @ Matrix.Diagonal((w, d, h, 1.0))
        bmesh.ops.transform(self.bm, matrix=m, verts=verts)
        self._tag(list({f for v in verts for f in v.link_faces}), color, mat, keep)

    def cyl(self, r1, r2, length, x=0.0, y=0.0, z=0.0, axis='Z', segments=12, color=STEEL_MID, mat=STEEL,
            rx=0.0, ry=0.0, rz=0.0, keep=False, smooth=True):
        """Cylinder / cone centred at (x, y, z) along `axis`; r1 sits at the negative end."""
        verts = bmesh.ops.create_cone(
            self.bm, cap_ends=True, cap_tris=False, segments=segments, radius1=r1, radius2=r2, depth=length
        )['verts']
        base = Matrix.Identity(4)
        if axis == 'X':
            base = Matrix.Rotation(math.pi * 0.5, 4, 'Y')
        elif axis == 'Y':
            base = Matrix.Rotation(-math.pi * 0.5, 4, 'X')
        m = self.xf @ move(x, y, z) @ rot(rx, ry, rz) @ base
        bmesh.ops.transform(self.bm, matrix=m, verts=verts)
        self._tag(list({f for v in verts for f in v.link_faces}), color, mat, keep, smooth=smooth and segments > 6)

    def loft(self, sections, color=P_HULL, mat=PAINT, keep=False):
        """Loft mirrored half profiles `(y, [(x >= 0, z), ...])` along Y into a closed shell.

        Every half profile starts at the bottom centre and ends at the top centre (x = 0).
        """
        rings = []
        for y, half in sections:
            pts = list(half) + [(-x, z) for x, z in reversed(half) if abs(x) > 1e-6]
            rings.append([self.bm.verts.new(self.xf @ Vector((px, y, pz))) for px, pz in pts])
        n = len(rings[0])
        faces = []
        for a, b in zip(rings, rings[1:]):
            for i in range(n):
                j = (i + 1) % n
                faces.append(self.bm.faces.new((a[i], a[j], b[j], b[i])))
        faces.append(self.bm.faces.new(list(reversed(rings[0]))))
        faces.append(self.bm.faces.new(rings[-1]))
        self._tag(faces, color, mat, keep)

    def side_plate(self, s, p1, p2, y, d, t0=0.0, t1=1.0, thick=0.03, color=P_PANEL, mat=PAINT, keep=False, lift=0.0):
        """Plate lying on the hull side segment p1 -> p2 (right-half (x, z) points), mirrored by s = +/-1."""
        dx, dz = p2[0] - p1[0], p2[1] - p1[1]
        length = math.hypot(dx, dz)
        nx, nz = dz / length, -dx / length
        tm = (t0 + t1) * 0.5
        off = thick * 0.5 + lift
        cx = p1[0] + dx * tm + nx * off
        cz = p1[1] + dz * tm + nz * off
        h = (t1 - t0) * length
        self.box(thick, d, h, x=s * cx, y=y, z=cz - h * 0.5, color=color, mat=mat,
                 ry=math.atan2(s * dx, dz), keep=keep)

    def slope_plate(self, p1, p2, x, w, t0=0.0, t1=1.0, thick=0.03, color=P_PANEL, mat=PAINT, keep=False, lift=0.0):
        """Plate lying on a front / rear slope p1 -> p2 given as (y, z) points from low to high."""
        dy, dz = p2[0] - p1[0], p2[1] - p1[1]
        length = math.hypot(dy, dz)
        ny, nz = -dz / length, dy / length
        tm = (t0 + t1) * 0.5
        if ny * (p1[0] + dy * tm) < 0:
            ny, nz = -ny, -nz
        off = thick * 0.5 + lift
        cy = p1[0] + dy * tm + ny * off
        cz = p1[1] + dz * tm + nz * off
        h = (t1 - t0) * length
        self.box(w, thick, h, x=x, y=cy, z=cz - h * 0.5, color=color, mat=mat,
                 rx=math.atan2(-dy, dz), keep=keep)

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


# ---------------------------------------------------------------------------
# Shared running gear
# ---------------------------------------------------------------------------

def running_gear(b, half_len, bogie_y, axles, pitch, skirt_len=1.1, dropped_skirt=None, skirts=True, beam_mat=PAINT):
    """Bogies with flanged wheels, sprung axle boxes, centre sill, optional armored skirts and end buffers."""
    for by in (-bogie_y, bogie_y):
        offsets = [(i - (axles - 1) * 0.5) * pitch for i in range(axles)]
        span = (axles - 1) * pitch + 0.46
        # Bolster and bogie side frames
        b.box(1.10, 0.24, 0.10, y=by, z=0.30, color=DARK_STEEL, mat=STEEL)
        for sx in (-0.58, 0.58):
            b.box(0.07, span, 0.13, x=sx, y=by, z=0.13, color=STEEL_MID, mat=STEEL)
            b.box(0.05, span - 0.2, 0.05, x=sx, y=by, z=0.27, color=DARK_STEEL, mat=STEEL)
        for oy in offsets:
            y = by + oy
            b.cyl(0.035, 0.035, 1.02, y=y, z=0.17, axis='X', segments=8, color=DARK_STEEL)
            for s in (-1, 1):
                b.cyl(0.170, 0.168, 0.075, x=s * 0.47, y=y, z=0.17, axis='X', segments=18, color=WHEEL_TREAD)
                b.cyl(0.19, 0.19, 0.018, x=s * 0.425, y=y, z=0.17, axis='X', segments=18, color=STEEL_LIGHT)
                b.cyl(0.075, 0.075, 0.09, x=s * 0.50, y=y, z=0.17, axis='X', segments=10, color=DARK_STEEL)
                # Axle box with coil spring above it
                b.box(0.11, 0.15, 0.15, x=s * 0.60, y=y, z=0.10, color=DARK_STEEL, mat=STEEL)
                b.cyl(0.045, 0.045, 0.10, x=s * 0.60, y=y, z=0.30, segments=8, color=STEEL_LIGHT)
            # Brake shoes between wheels
        for oy in offsets[:-1]:
            for s in (-1, 1):
                b.box(0.06, 0.08, 0.10, x=s * 0.47, y=by + oy + pitch * 0.5, z=0.20, color=DARK_STEEL, mat=STEEL)

    # Centre sill and underframe
    b.box(1.30, half_len * 2.0 - 0.22, 0.12, z=0.38, color=DARK_STEEL, mat=STEEL)
    for y in (-0.55, 0.0, 0.55):
        b.box(0.60, 0.40, 0.18, y=y, z=0.20, color=STEEL_MID, mat=STEEL)
    b.cyl(0.07, 0.07, 1.0, x=0.32, y=0.0, z=0.27, axis='Y', segments=10, color=STEEL_MID)

    # Armored skirts (one plate per bogie and side) with a bolted top strip
    for s in ((-1, 1) if skirts else ()):
        for by in (-bogie_y, bogie_y):
            dropped = dropped_skirt == (s, by)
            pivot = move(s * 0.78, by, 0.52) @ rot(ry=-s * 0.7) @ move(-s * 0.78, -by, -0.52) if dropped else Matrix.Identity(4)
            with b.frame(move(0, 0, -0.06) @ pivot if dropped else pivot):
                b.box(0.04, skirt_len, 0.33, x=s * 0.785, y=by, z=0.19, color=P_PANEL)
                b.box(0.05, skirt_len, 0.04, x=s * 0.79, y=by, z=0.46, color=P_DARK)
                for ry_off in (-0.4, 0.0, 0.4):
                    b.box(0.05, 0.05, 0.27, x=s * 0.80, y=by + ry_off * skirt_len / 1.2, z=0.20, color=P_DARK)

    # Buffer beams, sprung buffers, screw couplings, brake hoses
    for e in (-1, 1):
        ey = e * (half_len - 0.06)
        b.box(1.44, 0.12, 0.22, y=ey, z=0.30, color=P_DARK if beam_mat == PAINT else DARK_STEEL, mat=beam_mat)
        for bx in (-0.44, 0.44):
            b.cyl(0.05, 0.05, 0.10, x=bx, y=e * (half_len + 0.02), z=0.42, axis='Y', segments=10, color=STEEL_MID)
            b.cyl(0.088, 0.088, 0.025, x=bx, y=e * (half_len + 0.075), z=0.42, axis='Y', segments=14, color=STEEL_LIGHT)
        b.box(0.10, 0.12, 0.08, y=e * (half_len + 0.02), z=0.36, color=DARK_STEEL, mat=STEEL)
        b.cyl(0.02, 0.02, 0.18, x=0.2, y=e * (half_len + 0.01), z=0.28, rx=0.5 * e, segments=6, color=RUBBER, mat=MATTE)
        b.cyl(0.02, 0.02, 0.18, x=-0.2, y=e * (half_len + 0.01), z=0.28, rx=0.5 * e, segments=6, color=RUBBER, mat=MATTE)


def shell_hole(b, s, y, z, r=0.07):
    """Penetration hole on a vertical hull side: rusty scorched ring around a dark core."""
    b.cyl(r * 1.9, r * 1.9, 0.012, x=s * 0.776, y=y, z=z, axis='X', segments=12, color=SOOT, mat=MATTE, keep=True)
    b.cyl(r * 1.35, r * 1.35, 0.02, x=s * 0.778, y=y, z=z, axis='X', segments=10, color=RUST, mat=MATTE, keep=True)
    b.cyl(r, r, 0.03, x=s * 0.78, y=y, z=z, axis='X', segments=10, color=HOLE, mat=MATTE, keep=True)


def embers(b, pts, size=0.07):
    for i, (x, y, z) in enumerate(pts):
        color = EMBER_HOT if i % 3 == 0 else EMBER
        b.box(size * (1.0 + (i % 2) * 0.6), size * (1.3 - (i % 3) * 0.2), size * 0.5, x=x, y=y, z=z,
              rz=i * 0.7, color=color, mat=GLOW, keep=True)


def debris(b, pts):
    for i, (x, y, z, ang) in enumerate(pts):
        b.box(0.18 + (i % 3) * 0.06, 0.12 + (i % 2) * 0.08, 0.025, x=x, y=y, z=z, rz=ang, rx=0.15 * ((i % 3) - 1),
              color=BURNT[i % len(BURNT)], mat=MATTE, keep=True)


def spare_rail(b, s, y, z, length):
    """Spare rail section strapped to the hull side (armored trains carried their own repair rails)."""
    b.box(0.03, length, 0.03, x=s * 0.79, y=y, z=z, color=STEEL_LIGHT, mat=STEEL)
    b.box(0.015, length, 0.05, x=s * 0.80, y=y, z=z + 0.03, color=STEEL_MID, mat=STEEL)
    b.box(0.04, length, 0.025, x=s * 0.81, y=y, z=z + 0.08, color=STEEL_LIGHT, mat=STEEL)
    for k in (-0.4, 0.4):
        b.box(0.05, 0.04, 0.13, x=s * 0.80, y=y + k * length, z=z - 0.01, color=DARK_STEEL, mat=STEEL)


# ---------------------------------------------------------------------------
# Armored locomotive
# ---------------------------------------------------------------------------

LOCO_HALF = 2.0
LOCO_NOSE = [(0.0, 0.50), (0.70, 0.50), (0.70, 0.80), (0.50, 1.08), (0.0, 1.12)]
LOCO_CAB = [(0.0, 0.50), (0.77, 0.50), (0.77, 1.02), (0.62, 1.78), (0.0, 1.84)]
LOCO_BODY = [(0.0, 0.50), (0.77, 0.50), (0.77, 0.98), (0.58, 1.48), (0.0, 1.54)]
LOCO_TAIL = [(0.0, 0.50), (0.72, 0.50), (0.72, 0.90), (0.52, 1.22), (0.0, 1.26)]


def build_locomotive(b, wreck=False):
    running_gear(b, LOCO_HALF, bogie_y=1.27, axles=3, pitch=0.42, skirt_len=1.30,
                 dropped_skirt=(1, 1.27) if wreck else None)

    # Plough / cowcatcher under the nose
    for s in (-1, 1):
        b.box(0.64, 0.05, 0.27, x=s * 0.27, y=-1.95, z=0.03, rz=s * 0.42, color=P_DARK, rx=0.0 if not wreck or s < 0 else 0.25)
    b.box(0.86, 0.22, 0.04, y=-1.93, z=0.03, color=DARK_STEEL, mat=STEEL)

    # Hull shell; a wreck lists slightly to one side
    hull_frame = move(0, 0, 0.5) @ rot(ry=0.03, rx=-0.012) @ move(0, 0, -0.5) if wreck else Matrix.Identity(4)
    with b.frame(hull_frame):
        b.loft([(-LOCO_HALF, LOCO_NOSE), (-1.56, LOCO_CAB), (-0.98, LOCO_CAB),
                (-0.90, LOCO_BODY), (1.66, LOCO_BODY), (LOCO_HALF, LOCO_TAIL)])

        # Belt line strip where the vertical side meets the sloped casing
        for s in (-1, 1):
            b.box(0.03, 2.56, 0.04, x=s * 0.78, y=0.38, z=0.96, color=P_DARK)
            b.box(0.03, 0.58, 0.04, x=s * 0.78, y=-1.27, z=1.00, color=P_DARK)

        # --- Cab front: vision slits under armored brows, headlights, number plate ---
        glacis = ((-LOCO_HALF, 1.10), (-1.56, 1.81))
        for x in (-0.25, 0.25):
            b.slope_plate(*glacis, x=x, w=0.38, t0=0.50, t1=0.66, thick=0.025, color=GLASS, mat=STEEL, keep=not wreck)
            b.slope_plate(*glacis, x=x, w=0.44, t0=0.67, t1=0.74, thick=0.07, color=P_PANEL)
        b.slope_plate(*glacis, x=0.0, w=1.0, t0=0.12, t1=0.40, thick=0.03, color=P_PANEL)
        b.slope_plate(*glacis, x=0.0, w=0.09, t0=0.45, t1=0.78, thick=0.04, color=P_DARK)
        for x in (-0.42, 0.42):
            b.box(0.22, 0.09, 0.17, x=x, y=-2.035, z=0.80, color=P_DARK)
            b.box(0.25, 0.10, 0.04, x=x, y=-2.04, z=0.97, color=P_PANEL)
            b.cyl(0.055, 0.055, 0.02, x=x, y=-2.085, z=0.885, axis='Y', segments=12, color=0xFFFFFF, mat=GLOW, smooth=False)
        b.box(0.34, 0.03, 0.12, y=-2.012, z=0.60, color=P_DARK)
        b.box(1.30, 0.04, 0.05, y=-2.01, z=0.52, color=P_PANEL)
        if not wreck:
            b.cyl(0.07, 0.07, 0.11, y=-1.98, z=1.17, axis='Y', segments=12, color=P_DARK, mat=PAINT, smooth=False)
            b.cyl(0.05, 0.05, 0.02, y=-2.04, z=1.17, axis='Y', segments=12, color=0xFFFFFF, mat=GLOW, smooth=False)

        # --- Cab sides: doors, vision slits, grab irons, boarding steps ---
        for s in (-1, 1):
            b.box(0.03, 0.40, 0.44, x=s * 0.785, y=-1.27, z=0.54, color=P_PANEL)
            b.cyl(0.018, 0.018, 0.40, x=s * 0.80, y=-1.27, z=0.76, axis='Y', segments=6, color=DARK_STEEL)
            b.side_plate(s, (0.77, 1.02), (0.62, 1.78), y=-1.40, d=0.22, t0=0.30, t1=0.42, thick=0.02,
                         color=GLASS, mat=STEEL, keep=not wreck)
            b.side_plate(s, (0.77, 1.02), (0.62, 1.78), y=-1.40, d=0.28, t0=0.43, t1=0.50, thick=0.05, color=P_PANEL)
            b.side_plate(s, (0.77, 1.02), (0.62, 1.78), y=-1.12, d=0.20, t0=0.30, t1=0.42, thick=0.02,
                         color=GLASS, mat=STEEL, keep=not wreck)
            for gy in (-1.52, -1.02):
                b.cyl(0.014, 0.014, 0.46, x=s * 0.80, y=gy, z=0.78, segments=6, color=STEEL_LIGHT)
            b.box(0.16, 0.30, 0.03, x=s * 0.82, y=-1.27, z=0.17, color=DARK_STEEL, mat=STEEL)
            b.box(0.16, 0.30, 0.03, x=s * 0.82, y=-1.27, z=0.34, color=DARK_STEEL, mat=STEEL)
            b.box(0.03, 0.04, 0.30, x=s * 0.89, y=-1.42, z=0.15, color=DARK_STEEL, mat=STEEL)
            b.box(0.03, 0.04, 0.30, x=s * 0.89, y=-1.12, z=0.15, color=DARK_STEEL, mat=STEEL)

        # --- Engine casing sides: access hatches, louvres, firing ports, spare rail ---
        for s in (-1, 1):
            for hy in (-0.45, 0.20, 0.85):
                b.box(0.025, 0.46, 0.34, x=s * 0.78, y=hy, z=0.56, color=P_PANEL)
                b.cyl(0.02, 0.02, 0.30, x=s * 0.795, y=hy - 0.21, z=0.73, segments=6, color=P_DARK, mat=PAINT)
            b.box(0.03, 0.10, 0.06, x=s * 0.79, y=1.40, z=0.74, color=HOLE if wreck else 0x111111, mat=MATTE, keep=True)
            for k in range(5):
                b.side_plate(s, (0.77, 0.98), (0.58, 1.48), y=1.32, d=0.52, t0=0.14 + k * 0.15, t1=0.20 + k * 0.15,
                             thick=0.035, color=DARK_STEEL, mat=STEEL, lift=0.005)
            for k in range(3):
                b.side_plate(s, (0.77, 0.98), (0.58, 1.48), y=-0.35 + k * 0.62, d=0.50, t0=0.25, t1=0.70,
                             thick=0.02, color=P_PANEL)
            spare_rail(b, s, 0.30, 0.48, 1.0)

        # --- Engine roof: armored radiator louvres, fans, exhaust cowls, intake ---
        for gy in (0.15, 1.05):
            b.box(0.92, 0.72, 0.06, y=gy, z=1.49, color=P_DARK)
            if wreck and gy > 0.5:
                b.box(0.80, 0.60, 0.05, y=gy, z=1.52, color=HOLE, mat=MATTE, keep=True)
                embers(b, [(-0.2, gy - 0.1, 1.52), (0.15, gy + 0.12, 1.53), (0.05, gy - 0.18, 1.55), (-0.05, gy + 0.2, 1.52)])
                for k in range(3):
                    b.box(0.80, 0.05, 0.02, y=gy - 0.2 + k * 0.22, z=1.60 + k * 0.05, rx=0.9 - k * 0.5, rz=0.3 * (k - 1),
                          color=STEEL_MID, mat=STEEL)
            else:
                for k in range(7):
                    b.box(0.84, 0.05, 0.04, y=gy - 0.30 + k * 0.10, z=1.54, rx=0.55, color=DARK_STEEL, mat=STEEL)
        b.box(0.50, 0.32, 0.20, y=-0.58, z=1.46, color=P_PANEL)
        b.box(0.52, 0.06, 0.10, y=-0.76, z=1.52, rx=-0.4, color=P_DARK)
        for ex in (-0.20, 0.20):
            stack_rot = rot(rx=0.55, rz=0.4) if wreck and ex > 0 else Matrix.Identity(4)
            with b.frame(move(ex, 0.62, 1.52) @ stack_rot):
                b.box(0.18, 0.22, 0.14, color=P_PANEL)
                b.cyl(0.055, 0.06, 0.14, z=0.19, segments=10, color=0x1C1C1C)
            if not wreck:
                b.cyl(0.045, 0.045, 0.02, x=ex, y=0.62, z=1.80, segments=10, color=SOOT, mat=MATTE, keep=True)

        # Roof handrails on stanchions
        for s in (-1, 1):
            b.cyl(0.014, 0.014, 2.30, x=s * 0.50, y=0.38, z=1.58, axis='Y', segments=6, color=STEEL_LIGHT)
            for ry_ in (-0.70, 0.38, 1.46):
                b.cyl(0.012, 0.012, 0.10, x=s * 0.50, y=ry_, z=1.52, segments=6, color=STEEL_LIGHT)

        # --- Cab roof: commander cupola with periscopes and MG, antenna base ---
        if wreck:
            b.box(0.60, 0.40, 0.04, y=-1.25, z=1.83, color=HOLE, mat=MATTE, keep=True)
            embers(b, [(-0.15, -1.30, 1.84), (0.12, -1.18, 1.85), (0.0, -1.36, 1.86)])
            with b.frame(move(0.0, -1.05, 1.86) @ rot(rx=1.05, ry=0.15)):
                b.box(0.66, 0.46, 0.04, y=-0.23, color=P_PANEL)
            b.box(0.22, 0.12, 0.10, x=0.62, y=-1.62, z=0.02, rz=0.5, color=STEEL_MID, mat=STEEL)
        else:
            b.cyl(0.20, 0.19, 0.14, x=0.12, y=-1.22, z=1.88, segments=16, color=P_PANEL, mat=PAINT)
            b.cyl(0.16, 0.16, 0.035, x=0.12, y=-1.18, z=1.97, segments=14, color=P_DARK, mat=PAINT)
            for a in range(5):
                ang = math.pi * (0.75 + a * 0.375)
                b.box(0.06, 0.04, 0.05, x=0.12 + math.cos(ang) * 0.19, y=-1.22 + math.sin(ang) * 0.19, z=1.89,
                      rz=ang + math.pi * 0.5, color=GLASS, mat=STEEL)
            b.box(0.10, 0.16, 0.08, x=0.12, y=-1.38, z=2.0, color=DARK_STEEL, mat=STEEL)
            b.cyl(0.016, 0.016, 0.34, x=0.12, y=-1.60, z=2.04, axis='Y', segments=6, color=0x1C1C1C)
            b.box(0.05, 0.10, 0.06, x=0.12, y=-1.40, z=1.96, color=STEEL_MID, mat=STEEL)
        b.box(0.12, 0.12, 0.05, x=-0.36, y=-1.08, z=1.79, color=P_DARK)
        if not wreck:
            b.cyl(0.008, 0.004, 0.85, x=-0.36, y=-1.08, z=2.25, segments=5, rx=0.12, color=0x1C1C1C)
            b.cyl(0.008, 0.004, 0.70, x=0.48, y=1.75, z=1.62, segments=5, rx=0.18, color=0x1C1C1C)

        # --- Tail: rear door, red markers, ladder, shunting light ---
        tail = ((LOCO_HALF, 1.24), (1.66, 1.53))
        b.slope_plate(*tail, x=0.0, w=0.86, t0=0.15, t1=0.80, thick=0.03, color=P_PANEL)
        b.box(0.44, 0.03, 0.58, y=2.012, z=0.58, color=P_PANEL)
        for x in (-0.50, 0.50):
            b.box(0.10, 0.04, 0.10, x=x, y=2.02, z=1.02, color=0xDC2626, mat=ACCENT)
        for k in range(4):
            b.box(0.32, 0.03, 0.025, x=0.44, y=2.03, z=0.30 + k * 0.15, color=STEEL_LIGHT, mat=STEEL)
        b.box(0.18, 0.06, 0.12, y=2.02, z=1.12, color=P_DARK)
        b.cyl(0.04, 0.04, 0.02, y=2.055, z=1.18, axis='Y', segments=10, color=0xFFFFFF, mat=GLOW, smooth=False)

        if wreck:
            for s, y, z in ((1, -0.55, 0.78), (1, 0.62, 0.70), (-1, 0.15, 0.80), (-1, 1.15, 0.66), (1, -1.55, 0.74)):
                shell_hole(b, s, y, z, r=0.06)
            # Blistered, peeled side plates
            b.box(0.03, 0.46, 0.30, x=0.86, y=0.20, z=0.62, ry=-0.45, color=P_PANEL)
            b.box(0.03, 0.40, 0.28, x=-0.84, y=0.85, z=0.60, ry=0.35, rz=0.2, color=P_PANEL)
            # Soot streaks above the engine bay
            for s in (-1, 1):
                b.side_plate(s, (0.77, 0.98), (0.58, 1.48), y=0.95, d=0.70, t0=0.0, t1=1.0, thick=0.01,
                             color=SOOT, mat=MATTE, keep=True, lift=0.03)
    if wreck:
        debris(b, [(0.95, -0.4, 0.0, 0.4), (-0.98, 0.6, 0.0, 1.1), (0.92, 1.5, 0.0, 2.0), (-0.9, -1.3, 0.0, 0.2)])


# ---------------------------------------------------------------------------
# Combat cars
# ---------------------------------------------------------------------------

CAR_HALF = 2.0


def car_hull(b, top, wreck=False):
    full = [(0.0, 0.50), (0.77, 0.50), (0.77, top - 0.24), (0.60, top - 0.02), (0.0, top)]
    end = [(0.0, 0.50), (0.70, 0.50), (0.70, top - 0.32), (0.48, top - 0.12), (0.0, top - 0.10)]
    b.loft([(-CAR_HALF, end), (-1.64, full), (1.64, full), (CAR_HALF, end)])
    for s in (-1, 1):
        b.box(0.03, 3.20, 0.04, x=s * 0.78, y=0.0, z=top - 0.26, color=P_DARK)
        # Large bolted side plates (in a wreck they char unevenly)
        for k in range(4):
            b.box(0.022, 0.76, top - 0.86, x=s * 0.776, y=-1.20 + k * 0.80, z=0.56, color=P_PANEL)
        # End doors with grab irons and steps
    for e in (-1, 1):
        b.box(0.40, 0.03, 0.30, y=e * (CAR_HALF + 0.012), z=0.55, color=P_PANEL)
        for gx in (-0.26, 0.26):
            b.cyl(0.013, 0.013, 0.30, x=gx, y=e * (CAR_HALF + 0.03), z=0.72, segments=6, color=STEEL_LIGHT)
        for x in (-0.55, 0.55):
            b.box(0.09, 0.04, 0.08, x=x, y=e * (CAR_HALF + 0.01), z=0.66, color=0xDC2626 if e > 0 else 0xF59E0B,
                  mat=ACCENT)
    return full


def build_turret_car(b, wreck=False):
    top = 1.14
    running_gear(b, CAR_HALF, bogie_y=1.30, axles=2, pitch=0.56, skirt_len=1.10,
                 dropped_skirt=(-1, -1.30) if wreck else None)
    hull_frame = move(0, 0, 0.5) @ rot(ry=-0.025) @ move(0, 0, -0.5) if wreck else Matrix.Identity(4)
    with b.frame(hull_frame):
        full = car_hull(b, top, wreck)
        # Turret ring collar
        if wreck:
            b.cyl(0.56, 0.56, 0.05, z=top - 0.01, segments=24, color=STEEL_MID, smooth=False)
            b.cyl(0.46, 0.46, 0.04, z=top + 0.02, segments=20, color=HOLE, mat=MATTE, keep=True, smooth=False)
            embers(b, [(-0.2, 0.1, top + 0.03), (0.18, -0.15, top + 0.04), (0.05, 0.25, top + 0.03), (-0.1, -0.25, top + 0.05)])
        else:
            b.cyl(0.56, 0.56, 0.05, z=top - 0.005, segments=24, color=P_DARK, mat=PAINT, smooth=False)
            b.cyl(0.52, 0.52, 0.02, z=top + 0.03, segments=24, color=STEEL_MID, smooth=False)

        # MG sponsons with ball mounts on both sides
        for s in (-1, 1):
            for sy in (-1.10, 1.10):
                b.cyl(0.19, 0.19, 0.36, x=s * 0.72, y=sy, z=0.76, segments=14, color=P_HULL, mat=PAINT)
                b.cyl(0.21, 0.19, 0.04, x=s * 0.72, y=sy, z=0.96, segments=14, color=P_DARK, mat=PAINT, smooth=False)
                b.cyl(0.075, 0.075, 0.08, x=s * 0.90, y=sy, z=0.76, axis='X', segments=10, color=DARK_STEEL)
                if not wreck:
                    b.cyl(0.016, 0.016, 0.30, x=s * 1.02, y=sy, z=0.76, axis='X', segments=6, color=0x1C1C1C)
            # Firing ports with armored shutters
            for py in (-0.45, 0.45):
                b.box(0.025, 0.12, 0.07, x=s * 0.785, y=py, z=0.80, color=HOLE if wreck else 0x111111, mat=MATTE, keep=True)
                b.box(0.03, 0.16, 0.03, x=s * 0.79, y=py, z=0.87, color=P_DARK)
            spare_rail(b, s, 0.0, 0.52, 0.62)
            # Roof-edge observation slits
            b.side_plate(s, full[2], full[3], y=-1.40, d=0.20, t0=0.35, t1=0.65, thick=0.02, color=GLASS, mat=STEEL,
                         keep=not wreck)

        # Roof: hatches fore and aft, periscope housing, mushroom vents (all below the gun's sweep)
        for hy in (-1.45, 1.45):
            b.cyl(0.17, 0.17, 0.04, x=0.25, y=hy, z=top - 0.01, segments=14, color=P_PANEL, mat=PAINT, smooth=False)
            b.cyl(0.03, 0.03, 0.10, x=0.25, y=hy - 0.10, z=top + 0.04, axis='X', segments=6, color=P_DARK, mat=PAINT)
        b.box(0.26, 0.18, 0.10, x=-0.28, y=-1.42, z=top - 0.02, color=P_DARK)
        b.box(0.20, 0.03, 0.05, x=-0.28, y=-1.515, z=top + 0.02, color=GLASS, mat=STEEL, keep=not wreck)
        for vy in (1.20, 1.62):
            b.cyl(0.04, 0.04, 0.06, x=-0.30, y=vy, z=top + 0.02, segments=8, color=P_DARK, mat=PAINT)
            b.cyl(0.08, 0.06, 0.04, x=-0.30, y=vy, z=top + 0.07, segments=10, color=P_PANEL, mat=PAINT, smooth=False)

        if wreck:
            for s, y, z in ((1, -0.70, 0.70), (1, 0.38, 0.64), (-1, -0.20, 0.72), (-1, 0.80, 0.62)):
                shell_hole(b, s, y, z, r=0.065)
            b.box(0.03, 0.70, 0.26, x=0.88, y=-0.40, z=0.58, ry=-0.5, color=P_PANEL)
            # Blown-off turret lying back across the rear deck, gun snapped short
            with b.frame(move(0.10, 1.05, top + 0.05) @ rot(rx=0.32, ry=-0.42, rz=2.6)):
                build_turret_head(b, wreck=True)
            # Snapped gun barrel lying on the front deck
            b.cyl(0.05, 0.05, 1.05, x=-0.30, y=-1.0, z=top + 0.07, axis='Y', rz=0.28, segments=10, color=STEEL_MID)
            b.cyl(0.09, 0.09, 0.14, x=-0.42, y=-1.52, z=top + 0.07, axis='Y', rz=0.28, segments=10, color=DARK_STEEL)
    if wreck:
        debris(b, [(0.95, 0.9, 0.0, 0.7), (-0.96, -0.2, 0.0, 1.5), (0.9, -1.6, 0.0, 2.4)])


def build_turret_head(b, wreck=False):
    """Cast tank turret on the ring (origin = pivot, ring bottom at z = 0); the gun points -Y."""
    b.loft([
        (0.82, [(0.0, 0.06), (0.30, 0.06), (0.34, 0.26), (0.24, 0.40), (0.0, 0.42)]),
        (0.42, [(0.0, 0.0), (0.50, 0.0), (0.53, 0.26), (0.40, 0.46), (0.0, 0.48)]),
        (-0.22, [(0.0, 0.0), (0.53, 0.0), (0.53, 0.28), (0.40, 0.48), (0.0, 0.50)]),
        (-0.58, [(0.0, 0.02), (0.36, 0.02), (0.40, 0.24), (0.28, 0.40), (0.0, 0.42)]),
    ])
    # Gun mantlet and trunnion housing
    b.box(0.46, 0.20, 0.30, y=-0.64, z=0.09, color=P_PANEL)
    b.cyl(0.15, 0.15, 0.50, y=-0.60, z=0.24, axis='X', segments=14, color=P_DARK, mat=PAINT)
    # Gun: sleeve, tube, fume extractor, muzzle brake
    if wreck:
        b.cyl(0.08, 0.075, 0.30, y=-0.86, z=0.24, axis='Y', segments=12, color=STEEL_MID)
        b.cyl(0.055, 0.05, 0.22, y=-1.12, z=0.24, axis='Y', rx=0.25, segments=10, color=STEEL_MID)
    else:
        b.cyl(0.08, 0.075, 0.30, y=-0.86, z=0.24, axis='Y', segments=12, color=P_DARK, mat=PAINT)
        b.cyl(0.052, 0.050, 1.10, y=-1.52, z=0.24, axis='Y', segments=12, color=P_PANEL, mat=PAINT)
        b.cyl(0.074, 0.074, 0.22, y=-1.30, z=0.24, axis='Y', segments=12, color=P_DARK, mat=PAINT)
        for ty in (-1.06, -1.72):
            b.cyl(0.058, 0.058, 0.03, y=ty, z=0.24, axis='Y', segments=12, color=STEEL_MID)
        b.box(0.15, 0.20, 0.12, y=-2.08, z=0.18, color=DARK_STEEL, mat=STEEL)
        for s in (-1, 1):
            for k in (-0.05, 0.05):
                b.box(0.01, 0.04, 0.08, x=s * 0.075, y=-2.08 + k, z=0.20, color=HOLE, mat=MATTE, keep=True)
    # Commander cupola with periscopes, loader hatch, roof MG
    b.cyl(0.15, 0.14, 0.10, x=0.22, y=0.12, z=0.52, segments=14, color=P_PANEL, mat=PAINT)
    b.cyl(0.12, 0.12, 0.03, x=0.22, y=0.16, z=0.585, segments=12, color=P_DARK, mat=PAINT, smooth=False)
    for a in range(4):
        ang = math.pi * (1.1 + a * 0.27)
        b.box(0.05, 0.035, 0.04, x=0.22 + math.cos(ang) * 0.145, y=0.12 + math.sin(ang) * 0.145, z=0.52,
              rz=ang + math.pi * 0.5, color=GLASS, mat=STEEL, keep=not wreck)
    b.cyl(0.13, 0.13, 0.03, x=-0.20, y=0.18, z=0.485, segments=12, color=P_DARK, mat=PAINT, smooth=False)
    if not wreck:
        b.box(0.07, 0.18, 0.07, x=-0.20, y=0.0, z=0.52, color=DARK_STEEL, mat=STEEL)
        b.cyl(0.014, 0.014, 0.36, x=-0.20, y=-0.26, z=0.56, axis='Y', segments=6, color=0x1C1C1C)
    # Gunner's sight with lit lens, smoke dischargers on the cheeks
    b.box(0.14, 0.16, 0.12, x=-0.30, y=-0.36, z=0.44, color=P_DARK)
    b.box(0.09, 0.02, 0.06, x=-0.30, y=-0.445, z=0.47, color=0x5EEAD4, mat=GLOW)
    for s in (-1, 1):
        for k in range(3):
            b.cyl(0.035, 0.035, 0.16, x=s * (0.40 + k * 0.045), y=-0.30 + k * 0.04, z=0.38, axis='Y',
                  rx=0.45, rz=s * 0.35, segments=8, color=DARK_STEEL)
    # Rear stowage basket with a rolled tarp
    b.box(0.62, 0.03, 0.14, y=0.98, z=0.12, color=DARK_STEEL, mat=STEEL)
    for s in (-1, 1):
        b.box(0.03, 0.18, 0.14, x=s * 0.31, y=0.90, z=0.12, color=DARK_STEEL, mat=STEEL)
    b.cyl(0.07, 0.07, 0.56, y=0.90, z=0.30, axis='X', segments=10, color=TARP, mat=MATTE)
    b.box(0.20, 0.14, 0.10, x=-0.42, y=0.42, z=0.30, color=P_PANEL)
    if not wreck:
        b.cyl(0.007, 0.004, 0.80, x=0.34, y=0.62, z=0.80, segments=5, rx=0.14, color=0x1C1C1C)
    b.cyl(0.03, 0.03, 0.04, x=0.34, y=0.62, z=0.42, segments=8, color=P_DARK, mat=PAINT)


def build_rocket_car(b, wreck=False):
    top = 1.08
    running_gear(b, CAR_HALF, bogie_y=1.30, axles=2, pitch=0.56, skirt_len=1.10,
                 dropped_skirt=(1, -1.30) if wreck else None)
    hull_frame = move(0, 0, 0.5) @ rot(ry=0.03, rx=0.01) @ move(0, 0, -0.5) if wreck else Matrix.Identity(4)
    with b.frame(hull_frame):
        car_hull(b, top, wreck)
        # Pedestal collar
        b.cyl(0.50, 0.50, 0.05, z=top - 0.005, segments=22, color=P_DARK, mat=PAINT, smooth=False)
        if wreck:
            b.cyl(0.42, 0.42, 0.03, z=top + 0.04, segments=20, color=HOLE, mat=MATTE, keep=True, smooth=False)
            embers(b, [(-0.15, -0.05, top + 0.06), (0.18, 0.12, top + 0.06)])
        else:
            b.cyl(0.46, 0.46, 0.02, z=top + 0.035, segments=22, color=STEEL_MID, smooth=False)

        # Armored radar / APS cabins at both ends (outside the launcher's sweep)
        for e in (-1, 1):
            cy = e * 1.52
            cabin = [(0.0, top - 0.04), (0.62, top - 0.04), (0.62, top + 0.20), (0.46, top + 0.30), (0.0, top + 0.31)]
            cabin_end = [(0.0, top - 0.04), (0.56, top - 0.04), (0.56, top + 0.14), (0.40, top + 0.22), (0.0, top + 0.23)]
            if e < 0:
                b.loft([(-1.90, cabin_end), (-1.78, cabin), (-1.22, cabin), (-1.14, cabin_end)])
            else:
                b.loft([(1.14, cabin_end), (1.22, cabin), (1.78, cabin), (1.90, cabin_end)])
            for s in (-1, 1):
                # Flat AESA panel tilted outwards with a status strip, plus a 3-tube APS launcher
                corner = (s * 0.46, cy + e * 0.18)
                face_rz = math.atan2(e, s * 1.2)
                bent = wreck and (s, e) in ((1, 1), (-1, -1))
                with b.frame(move(corner[0], corner[1], top + 0.30) @ rot(rz=face_rz) @ (rot(rx=0.9, ry=0.4) if bent else Matrix.Identity(4))):
                    b.box(0.26, 0.04, 0.22, rx=-0.35, color=DARK_STEEL, mat=STEEL)
                    b.box(0.20, 0.02, 0.03, y=0.025, z=0.03, rx=-0.35, color=0x22D3EE, mat=GLOW)
                with b.frame(move(s * 0.50, e * 1.22 if s > 0 else e * 1.82, top + 0.30) @ rot(rz=s * 0.6)):
                    if not (wreck and s < 0 and e < 0):
                        for k in range(3):
                            b.cyl(0.032, 0.032, 0.16, x=(k - 1) * 0.07, z=0.07, rx=s * 0.5, segments=8, color=STEEL_MID)
                        b.box(0.24, 0.08, 0.04, color=P_DARK)
            # Cabin hatch and periscope
            b.cyl(0.14, 0.14, 0.03, x=-0.18, y=cy, z=top + 0.30, segments=12, color=P_PANEL, mat=PAINT, smooth=False)
            b.box(0.16, 0.10, 0.07, x=0.16, y=cy - e * 0.18, z=top + 0.29, color=P_DARK)
        # Search radar mast on the front cabin
        if wreck:
            b.box(0.40, 0.12, 0.03, x=0.6, y=-0.95, z=top + 0.02, rz=0.7, color=DARK_STEEL, mat=STEEL)
        else:
            b.cyl(0.03, 0.03, 0.34, x=0.0, y=-1.62, z=top + 0.48, segments=8, color=STEEL_MID)
            b.box(0.44, 0.04, 0.16, x=0.0, y=-1.62, z=top + 0.62, rx=-0.25, color=DARK_STEEL, mat=STEEL)
            b.box(0.36, 0.02, 0.02, x=0.0, y=-1.645, z=top + 0.70, rx=-0.25, color=0x22D3EE, mat=GLOW)
            b.cyl(0.007, 0.004, 0.70, x=0.40, y=1.75, z=top + 0.62, segments=5, rx=0.15, color=0x1C1C1C)

        for s in (-1, 1):
            for py in (-0.70, 0.70):
                b.box(0.025, 0.12, 0.07, x=s * 0.785, y=py, z=0.74, color=HOLE if wreck else 0x111111, mat=MATTE, keep=True)
            spare_rail(b, s, 0.0, 0.52, 0.80)
            # Reload magazine lockers on the hull sides
            for ly in (-0.55, 0.55):
                b.box(0.06, 0.44, 0.20, x=s * 0.80, y=ly, z=0.62, color=P_PANEL)

        if wreck:
            for s, y, z in ((-1, -0.35, 0.70), (1, 0.75, 0.66), (1, -1.0, 0.74)):
                shell_hole(b, s, y, z, r=0.065)
            # Launcher torn off its yoke, lying across the deck; loose rockets
            with b.frame(move(0.18, 0.30, top - 0.12) @ rot(rx=0.30, ry=1.15, rz=0.55)):
                build_rocket_turret(b, wreck=True)
            for i, (x, y, a) in enumerate(((0.45, -0.75, 0.4), (-0.40, -0.55, 1.2), (0.35, 0.95, 2.3))):
                b.cyl(0.04, 0.04, 0.56, x=x, y=y, z=top + 0.06, axis='Y', rz=a, segments=8, color=BURNT[i + 2], mat=MATTE, keep=True)
    if wreck:
        debris(b, [(-0.95, 1.0, 0.0, 0.3), (0.96, 0.1, 0.0, 1.7), (-0.92, -1.5, 0.0, 2.6)])


def build_rocket_turret(b, wreck=False):
    """Rotating yoke and 2x4 rocket launch container (origin = pivot); the tubes face -Y."""
    if not wreck:
        b.cyl(0.44, 0.44, 0.08, z=0.04, segments=20, color=P_DARK, mat=PAINT, smooth=False)
        for s in (-1, 1):
            b.box(0.08, 0.56, 0.42, x=s * 0.47, y=0.02, z=0.06, color=P_PANEL)
            b.cyl(0.08, 0.08, 0.06, x=s * 0.50, y=0.0, z=0.40, axis='X', segments=12, color=STEEL_MID)
        b.box(0.70, 0.40, 0.10, y=0.05, z=0.08, color=P_HULL)
        # Elevation ram
        b.cyl(0.035, 0.035, 0.36, x=0.0, y=0.20, z=0.26, axis='Y', rx=0.6, segments=8, color=STEEL_LIGHT)
    pitch = rot(rx=-0.2) if not wreck else Matrix.Identity(4)
    with b.frame(move(0.0, -0.02, 0.40) @ pitch):
        b.box(0.84, 1.0, 0.42, z=-0.21, color=P_HULL)
        for k, ry_ in enumerate((-0.30, 0.10, 0.42)):
            b.box(0.87, 0.05, 0.45, y=ry_, z=-0.225, color=P_DARK)
        b.box(0.88, 0.06, 0.46, y=-0.50, z=-0.23, color=P_DARK)
        for row in range(2):
            for col in range(4):
                tx = (col - 1.5) * 0.19
                tz = -0.10 - row * 0.20 + 0.0
                empty = wreck and (row + col) % 2 == 0
                b.cyl(0.075, 0.075, 0.03, x=tx, y=-0.53, z=tz, axis='Y', segments=12, color=HOLE, mat=MATTE, keep=True,
                      smooth=False)
                if not empty:
                    b.cyl(0.0, 0.058, 0.10, x=tx, y=-0.52, z=tz, axis='Y', segments=10, color=0xB4B8BC if not wreck else RUST,
                          mat=ACCENT if not wreck else MATTE, keep=wreck)
        # Rear blow-out covers and a guidance sensor pod on the right
        b.box(0.80, 0.03, 0.38, y=0.51, z=-0.21, color=P_PANEL)
        b.box(0.14, 0.24, 0.16, x=0.52, y=-0.30, z=-0.12, color=P_DARK)
        b.cyl(0.04, 0.04, 0.02, x=0.52, y=-0.43, z=-0.04, axis='Y', segments=10, color=0x5EEAD4, mat=GLOW, smooth=False)


# ---------------------------------------------------------------------------
# Entry point
# ---------------------------------------------------------------------------

def build_armored_train_models(materials):
    """Build the 5 intact armored train models and the 3 burnt wrecks; returns (name, obj, tris)."""
    specs = [
        ('ARMORED_LOCOMOTIVE', build_locomotive, False),
        ('ARMORED_TURRET_CAR', build_turret_car, False),
        ('ARMORED_TURRET_HEAD', build_turret_head, False),
        ('ARMORED_ROCKET_CAR', build_rocket_car, False),
        ('ARMORED_ROCKET_TURRET', build_rocket_turret, False),
        ('ARMORED_LOCOMOTIVE_WRECK', build_locomotive, True),
        ('ARMORED_TURRET_CAR_WRECK', build_turret_car, True),
        ('ARMORED_ROCKET_CAR_WRECK', build_rocket_car, True),
    ]
    built = []
    for idx, (name, fn, wreck) in enumerate(specs):
        b = ArmorBuilder(name, materials, wreck=wreck, seed=idx + 3)
        fn(b, wreck=wreck)
        obj, tris = b.finish()
        built.append((name, obj, tris))
    return built
