"""Procedural Blender builders for 3 realistic civilian cars and 3 matching burnt-out wrecks.

Models exported into `tactical.glb`:
  - `CAR_SEDAN` (C-class passenger sedan), `CAR_SUV` (4x4 SUV), `CAR_VAN` (commercial van)
    Paintable body via `Tactical_Painted` (`mat_index=1`).
  - `CAR_SEDAN_WRECK`, `CAR_SUV_WRECK`, `CAR_VAN_WRECK`
    Matching charred/rusted hulks with gutted cabins, buckled panels, and burnt rims.

Coordinate convention (matching `build-tactical-terrain.py`):
  - X: width (left/right, centered at 0)
  - Y: length (-Y = front bumper, +Y = rear bumper)
  - Z: height (z = 0 is ground contact)
"""
import math
import bpy
import bmesh
from mathutils import Matrix, Vector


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


class CarMeshBuilder:
    """Watertight bmesh builder for realistic sculpted cars and burnt wrecks."""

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
        return 0.97 + ((self.part_idx * 37) % 5) / 100.0

    def _tag_faces(self, faces, color_hex, mat_index=0, jitter=True):
        col = _hex_color(color_hex, self._next_scale(jitter))
        for f in faces:
            f.material_index = mat_index
            for loop in f.loops:
                loop[self.color_layer] = col

    def box(self, w, d, h, x=0.0, y=0.0, z=0.0, color=0xFFFFFF, mat_index=1,
            rx=0.0, ry=0.0, rz=0.0, jitter=True, bevel=0.0):
        ret = bmesh.ops.create_cube(self.bm, size=1.0)
        verts = ret['verts']
        rot = Matrix.Rotation(rz, 4, 'Z') @ Matrix.Rotation(ry, 4, 'Y') @ Matrix.Rotation(rx, 4, 'X')
        m = Matrix.Translation((x, y, z + h * 0.5)) @ rot @ Matrix.Diagonal((w, d, h, 1.0))
        bmesh.ops.transform(self.bm, matrix=m, verts=verts)
        faces = list({f for v in verts for f in v.link_faces})
        if bevel > 0.0:
            edges = list({e for f in faces for e in f.edges})
            res = bmesh.ops.bevel(
                self.bm, geom=edges, offset=bevel, offset_type='OFFSET',
                segments=2, profile=0.5, affect='EDGES', clamp_overlap=True
            )
            faces = list({f for f in faces if f.is_valid} | set(res.get('faces', [])))
        self._tag_faces(faces, color, mat_index, jitter)

    def cyl(self, r1, r2, h, x=0.0, y=0.0, z=0.0, segments=16, color=0x18181B, mat_index=2,
            rx=0.0, ry=0.0, rz=0.0, jitter=True):
        ret = bmesh.ops.create_cone(
            self.bm,
            cap_ends=True,
            cap_tris=False,
            segments=segments,
            radius1=r1,
            radius2=r2,
            depth=h,
        )
        verts = ret['verts']
        rot = Matrix.Rotation(rz, 4, 'Z') @ Matrix.Rotation(ry, 4, 'Y') @ Matrix.Rotation(rx, 4, 'X')
        m = Matrix.Translation((x, y, z)) @ rot
        bmesh.ops.transform(self.bm, matrix=m, verts=verts)
        faces = list({f for v in verts for f in v.link_faces})
        self._tag_faces(faces, color, mat_index, jitter)

    def loft_sections(self, sections, color=0xFFFFFF, mat_index=1,
                      tilt_x=0.0, tilt_y=0.0, jitter=True, cap_ends=True):
        """Loft a series of symmetric 2D (x, z) half-profiles along Y into a smooth 3D shell.

        Each entry in `sections` is `(y, half_pts)` where `half_pts` is an ordered list of
        `(x >= 0, z)` points from bottom-center (`x=0` or inner sill) up around the side
        to top-center (`x=0`, crown). Every section must have the same number of points.
        """
        rot = Matrix.Rotation(tilt_y, 4, 'Y') @ Matrix.Rotation(tilt_x, 4, 'X')
        rings = []
        for y, half_pts in sections:
            # Build full closed loop: right side (bottom->top), then left side (top->bottom)
            full_pts = []
            for x, z in half_pts:
                full_pts.append((x, y, z))
            for x, z in reversed(half_pts):
                if abs(x) > 1e-5:
                    full_pts.append((-x, y, z))
            ring = []
            for px, py, pz in full_pts:
                p = rot @ Vector((px, py, pz))
                ring.append(self.bm.verts.new(p))
            rings.append(ring)

        n_ring = len(rings[0])
        faces = []
        for s_idx in range(len(rings) - 1):
            r0 = rings[s_idx]
            r1 = rings[s_idx + 1]
            for i in range(n_ring):
                j = (i + 1) % n_ring
                v00, v01 = r0[i], r0[j]
                v11, v10 = r1[j], r1[i]
                # Skip degenerate zero-area quads
                if len({v00, v01, v11, v10}) < 3:
                    continue
                faces.append(self.bm.faces.new([v00, v01, v11, v10]))

        if cap_ends and len(rings) >= 2:
            faces.append(self.bm.faces.new(list(reversed(rings[0]))))
            faces.append(self.bm.faces.new(rings[-1]))

        bmesh.ops.recalc_face_normals(self.bm, faces=faces)
        self._tag_faces(faces, color, mat_index, jitter)
        return faces

    def strut(self, p0, p1, w, d, color=0xFFFFFF, mat_index=1, jitter=True):
        """Place a cleanly oriented rectangular beam between two 3D points p0 and p1."""
        v0 = Vector(p0)
        v1 = Vector(p1)
        delta = v1 - v0
        length = delta.length
        if length < 1e-4:
            return
        mid = (v0 + v1) * 0.5
        quat = Vector((0.0, 0.0, 1.0)).rotation_difference(delta.normalized())
        ret = bmesh.ops.create_cube(self.bm, size=1.0)
        verts = ret['verts']
        m = Matrix.Translation(mid) @ quat.to_matrix().to_4x4() @ Matrix.Diagonal((w, d, length, 1.0))
        bmesh.ops.transform(self.bm, matrix=m, verts=verts)
        faces = list({f for v in verts for f in v.link_faces})
        self._tag_faces(faces, color, mat_index, jitter)

    def wheel_arch_flare(self, x_side, wy, z_center, arch_r, width=0.045, thickness=0.032,
                         color=0x1E293B, mat_index=2, segments=10):
        """Build a curved semicircular fender arch lip around a wheel well."""
        sign = 1.0 if x_side >= 0 else -1.0
        inner_r = arch_r
        outer_r = arch_r + thickness
        x_in = x_side - sign * (width * 0.45)
        x_out = x_side + sign * (width * 0.55)

        rings = []
        for i in range(segments + 1):
            ang = math.pi * (i / segments)  # 0 (rear) -> pi (front)
            cy = wy + math.cos(ang) * inner_r
            cz = z_center + math.sin(ang) * inner_r
            oy = wy + math.cos(ang) * outer_r
            oz = z_center + math.sin(ang) * outer_r
            if cz < 0.06:
                cz = 0.06
            if oz < 0.06:
                oz = 0.06
            v_in_b = self.bm.verts.new((x_in, cy, cz))
            v_out_b = self.bm.verts.new((x_out, cy, cz))
            v_out_t = self.bm.verts.new((x_out, oy, oz))
            v_in_t = self.bm.verts.new((x_in, oy, oz))
            rings.append((v_in_b, v_out_b, v_out_t, v_in_t))

        faces = []
        for i in range(segments):
            a = rings[i]
            b = rings[i + 1]
            for k in range(4):
                nk = (k + 1) % 4
                faces.append(self.bm.faces.new([a[k], a[nk], b[nk], b[k]]))
        faces.append(self.bm.faces.new(list(reversed(rings[0]))))
        faces.append(self.bm.faces.new(rings[-1]))
        bmesh.ops.recalc_face_normals(self.bm, faces=faces)
        self._tag_faces(faces, color, mat_index, jitter=False)

    def wheel(self, x, y, z, radius=0.145, width=0.095, wreck=False, missing=False):
        """Build a realistic tire with beveled shoulder + multi-spoke alloy rim (or burnt bare rim)."""
        if missing:
            self.cyl(radius * 0.44, radius * 0.44, width * 0.35, x=x, y=y, z=z,
                     segments=12, color=0x4A2A1C, mat_index=0, ry=math.pi * 0.5)
            return
        if wreck:
            # Charred deflated rubber + rusted steel wheel rim
            self.cyl(radius * 0.74, radius * 0.74, width * 0.82, x=x, y=y, z=z,
                     segments=14, color=0x1C1917, mat_index=2, ry=math.pi * 0.5)
            self.cyl(radius * 0.62, radius * 0.62, width * 0.90, x=x, y=y, z=z,
                     segments=12, color=0x5C3322, mat_index=0, ry=math.pi * 0.5)
            self.cyl(radius * 0.22, radius * 0.22, width * 0.98, x=x, y=y, z=z,
                     segments=8, color=0x292524, mat_index=0, ry=math.pi * 0.5)
            return

        # Rounded tire profile via 3-segment lathe (beveled tread shoulders)
        segs = 20
        hw = width * 0.5
        tread_w = width * 0.38
        r_bead = radius * 0.63
        r_side = radius * 0.96
        r_tread = radius
        prof = [
            (-hw * 0.85, r_bead),
            (-hw, r_side),
            (-tread_w, r_tread),
            (tread_w, r_tread),
            (hw, r_side),
            (hw * 0.85, r_bead),
        ]
        rings = []
        for dx, rr in prof:
            ring = []
            for i in range(segs):
                a = 2.0 * math.pi * i / segs
                ring.append(self.bm.verts.new((x + dx, y + math.cos(a) * rr, z + math.sin(a) * rr)))
            rings.append(ring)
        tire_faces = []
        for p_idx in range(len(rings) - 1):
            r0, r1 = rings[p_idx], rings[p_idx + 1]
            for i in range(segs):
                j = (i + 1) % segs
                tire_faces.append(self.bm.faces.new([r0[i], r0[j], r1[j], r1[i]]))
        bmesh.ops.recalc_face_normals(self.bm, faces=tire_faces)
        self._tag_faces(tire_faces, 0x16181D, mat_index=2, jitter=False)

        # Dark inner brake backing + alloy rim barrel
        self.cyl(radius * 0.62, radius * 0.62, width * 0.72, x=x, y=y, z=z,
                 segments=16, color=0x1E293B, mat_index=0, ry=math.pi * 0.5, jitter=False)
        sign = 1.0 if x >= 0 else -1.0
        rim_x = x + sign * (width * 0.36)
        # Outer metallic rim lip
        self.cyl(radius * 0.63, radius * 0.63, width * 0.16, x=rim_x, y=y, z=z,
                 segments=16, color=0xCBD5E1, mat_index=0, ry=math.pi * 0.5, jitter=False)
        # 5-spoke alloy star
        for sp in range(5):
            ang = 2.0 * math.pi * sp / 5.0
            sy = y + math.cos(ang) * (radius * 0.30)
            sz = z + math.sin(ang) * (radius * 0.30)
            self.strut(
                (rim_x + sign * 0.004, y, z),
                (rim_x + sign * 0.004, sy + math.cos(ang) * (radius * 0.27), sz + math.sin(ang) * (radius * 0.27)),
                width * 0.14,
                radius * 0.12,
                color=0xE2E8F0,
                mat_index=0,
                jitter=False,
            )
        # Center hub cap
        self.cyl(radius * 0.18, radius * 0.18, width * 0.22, x=rim_x + sign * 0.005, y=y, z=z,
                 segments=10, color=0x334155, mat_index=0, ry=math.pi * 0.5, jitter=False)

    def apply_burn_weathering(self, seed=0):
        """Subdivide large panels and paint organic mottled soot, rust, ash, and scorched-steel patches."""
        long_edges = [e for e in self.bm.edges if e.calc_length() > 0.16]
        if long_edges:
            bmesh.ops.subdivide_edges(self.bm, edges=long_edges, cuts=2, use_grid_fill=True)

        def noise3(x, y, z):
            u = x * 0.82 - y * 0.57 + z * 0.31
            v = x * 0.51 + y * 0.86 - z * 0.24
            w = z * 0.91 + x * 0.29 + y * 0.19
            n = (
                math.sin(u * 6.8 + seed * 1.7 + math.cos(v * 4.3)) * 0.48
                + math.cos(v * 8.9 - w * 7.4 + seed * 2.3) * 0.32
                + math.sin((u + w) * 13.7 - v * 5.9) * 0.20
            )
            return max(0.0, min(1.0, 0.5 + 0.5 * n))

        def lerp_col(a, b, t):
            t = max(0.0, min(1.0, t))
            return (
                a[0] + (b[0] - a[0]) * t,
                a[1] + (b[1] - a[1]) * t,
                a[2] + (b[2] - a[2]) * t,
                1.0,
            )

        c_soot = _hex_color(0x131110)
        c_steel = _hex_color(0x2E3136)
        c_rust_dark = _hex_color(0x5E2B17)
        c_rust_bright = _hex_color(0x9E461C)
        c_ash = _hex_color(0x6C6660)

        for f in self.bm.faces:
            center = f.calc_center_median()
            n_val = noise3(center.x, center.y, center.z)
            f.material_index = 0 if (0.36 < n_val < 0.78) else 2

            for loop in f.loops:
                co = loop.vert.co
                v = noise3(co.x, co.y, co.z)
                if co.y < -0.45 and co.z < 0.45:
                    v -= 0.16
                if co.z > 0.52:
                    v += 0.10
                v = max(0.0, min(1.0, v))

                if v < 0.30:
                    col = lerp_col(c_soot, c_steel, v / 0.30)
                elif v < 0.52:
                    col = lerp_col(c_steel, c_rust_dark, (v - 0.30) / 0.22)
                elif v < 0.78:
                    col = lerp_col(c_rust_dark, c_rust_bright, (v - 0.52) / 0.26)
                else:
                    col = lerp_col(c_rust_bright, c_ash, (v - 0.78) / 0.22)
                loop[self.color_layer] = col

    def finish(self, scale=1.0, wreck=False, seed=0):
        if wreck:
            self.apply_burn_weathering(seed=seed)
        if scale != 1.0:
            bmesh.ops.transform(
                self.bm,
                matrix=Matrix.Diagonal((scale, scale, scale, 1.0)),
                verts=list(self.bm.verts),
            )
        bmesh.ops.recalc_face_normals(self.bm, faces=list(self.bm.faces))
        mesh = bpy.data.meshes.new(self.name)
        self.bm.to_mesh(mesh)
        self.bm.free()
        for mat in self.materials:
            mesh.materials.append(mat)
        obj = bpy.data.objects.new(self.name, mesh)
        bpy.context.collection.objects.link(obj)
        return obj, len(mesh.polygons)


# ---------------------------------------------------------------------------
# Helpers for sculpted automotive body sections
# ---------------------------------------------------------------------------

def _body_section(hw_bot, hw_mid, hw_top, z_bot, z_mid, z_top, crown=0.015):
    """6-point half-section from sill -> lower flare -> beltline -> upper shoulder -> crown."""
    return [
        (0.0, z_bot),
        (hw_bot, z_bot + 0.012),
        (hw_mid, z_mid),
        (hw_top, z_top - 0.015),
        (hw_top * 0.72, z_top),
        (0.0, z_top + crown),
    ]


def _cabin_section(hw_base, hw_roof, z_base, z_roof, crown=0.018):
    """5-point greenhouse half-section with curved tumblehome and crowned roof."""
    z_mid = (z_base + z_roof) * 0.52
    hw_mid = hw_base * 0.55 + hw_roof * 0.45
    return [
        (0.0, z_base),
        (hw_base, z_base),
        (hw_mid, z_mid),
        (hw_roof, z_roof),
        (0.0, z_roof + crown),
    ]


# ---------------------------------------------------------------------------
# Archetype specs
# ---------------------------------------------------------------------------

def _build_sedan_common(b, wreck=False):
    """European C/D-class 4-door sedan (sleek ~2.4:1 proportions, sculpted hood & fastback)."""
    paint_mat = 2 if wreck else 1
    body_col = 0x292524 if wreck else 0xF8FAFC
    hood_col = 0x3B2820 if wreck else 0xF1F5F9
    roof_col = 0x1F1D1B if wreck else 0xFFFFFF
    trim_col = 0x1C1917 if wreck else 0x1E293B
    glass_col = 0x0F172A

    wheel_r = 0.142
    wz = wheel_r * (0.72 if wreck else 1.0)
    wx = 0.378
    wy_f, wy_r = -0.62, 0.58

    # Sculpted 9-station lower body (Y from -1.04 front bumper to +1.00 rear bumper)
    # Tucked at wheel wells (y ~ -0.62 and +0.58) so tires sit cleanly in wheel arches
    lower_sections = [
        (-1.04, _body_section(0.28, 0.33, 0.31, 0.13, 0.21, 0.28, 0.010)),  # front nose tip
        (-0.94, _body_section(0.36, 0.41, 0.39, 0.12, 0.24, 0.33, 0.014)),  # front bumper corner
        (-0.62, _body_section(0.26, 0.38, 0.41, 0.14, 0.27, 0.36, 0.016)),  # front wheel arch
        (-0.36, _body_section(0.38, 0.43, 0.42, 0.11, 0.26, 0.38, 0.012)),  # cowl / A-pillar base
        (0.05,  _body_section(0.39, 0.44, 0.42, 0.11, 0.26, 0.39, 0.008)),  # mid doors
        (0.36,  _body_section(0.38, 0.43, 0.41, 0.11, 0.27, 0.40, 0.008)),  # rear door / C-pillar
        (0.58,  _body_section(0.26, 0.38, 0.41, 0.14, 0.28, 0.40, 0.008)),  # rear wheel arch
        (0.88,  _body_section(0.35, 0.41, 0.39, 0.13, 0.27, 0.39, 0.008)),  # trunk deck
        (1.00,  _body_section(0.29, 0.35, 0.33, 0.14, 0.25, 0.36, 0.006)),  # rear bumper tip
    ]
    b.loft_sections(lower_sections, color=body_col, mat_index=paint_mat,
                    tilt_x=(0.032 if wreck else 0.0))

    # Undercarriage pan & dark wheel-well liners
    b.box(0.58, 1.82, 0.05, x=0.0, y=-0.02, z=0.095, color=0x0F172A, mat_index=2, jitter=False)
    for sx in (-0.31, 0.31):
        for wy in (wy_f, wy_r):
            b.cyl(wheel_r * 1.18, wheel_r * 1.18, 0.13, x=sx, y=wy, z=0.14,
                  segments=12, color=0x090D16, mat_index=2, ry=math.pi * 0.5, jitter=False)

    # Subtle wheel arch eyebrows
    for sx in (-0.405, 0.405):
        for wy in (wy_f, wy_r):
            b.wheel_arch_flare(sx, wy, 0.15, wheel_r + 0.028, width=0.032, thickness=0.022,
                               color=body_col, mat_index=paint_mat)

    # Lower rocker skirts & subtle front splitter
    b.box(0.76, 0.86, 0.032, x=0.0, y=-0.02, z=0.105, color=trim_col, mat_index=2, jitter=False)
    b.box(0.70, 0.09, 0.028, x=0.0, y=-1.00, z=0.11, color=trim_col, mat_index=2, jitter=False)

    if not wreck:
        # Greenhouse (glass core)
        cab_sections = [
            (-0.36, _cabin_section(0.39, 0.36, 0.38, 0.41, 0.005)),
            (-0.10, _cabin_section(0.37, 0.315, 0.385, 0.605, 0.016)),
            (0.28,  _cabin_section(0.37, 0.315, 0.39,  0.605, 0.016)),
            (0.62,  _cabin_section(0.385, 0.35, 0.395, 0.42, 0.005)),
        ]
        b.loft_sections(cab_sections, color=glass_col, mat_index=0, jitter=False)

        # Painted crowned roof cap
        roof_sections = [
            (-0.12, [(0.0, 0.595), (0.325, 0.595), (0.315, 0.615), (0.0, 0.630)]),
            (0.08,  [(0.0, 0.595), (0.330, 0.595), (0.320, 0.618), (0.0, 0.634)]),
            (0.30,  [(0.0, 0.595), (0.325, 0.595), (0.315, 0.615), (0.0, 0.630)]),
        ]
        b.loft_sections(roof_sections, color=roof_col, mat_index=1)

        # Flush A, B, C pillars connecting beltline to roof edge
        for sx_b, sx_t in [(-0.375, -0.315), (0.375, 0.315)]:
            b.strut((sx_b, -0.35, 0.38), (sx_t, -0.10, 0.608), 0.036, 0.042, color=body_col, mat_index=1)
            b.strut((sx_b * 0.99, 0.06, 0.385), (sx_t, 0.06, 0.612), 0.032, 0.048, color=trim_col, mat_index=2, jitter=False)
            b.strut((sx_b, 0.58, 0.395), (sx_t, 0.29, 0.608), 0.042, 0.055, color=body_col, mat_index=1)

        # Aerodynamic side mirrors on slim stalks
        for sx in (-1.0, 1.0):
            b.strut((sx * 0.41, -0.28, 0.38), (sx * 0.465, -0.26, 0.405), 0.022, 0.026, color=trim_col, mat_index=2, jitter=False)
            b.box(0.065, 0.042, 0.036, x=sx * 0.475, y=-0.255, z=0.39, color=body_col, mat_index=1, bevel=0.008)

        # Subtle trunk lip spoiler & shark-fin antenna
        b.box(0.72, 0.045, 0.022, x=0.0, y=0.90, z=0.385, color=body_col, mat_index=1, bevel=0.005)
        b.box(0.022, 0.06, 0.032, x=0.0, y=0.22, z=0.625, color=trim_col, mat_index=2, jitter=False)

        # Integrated front grille, lower air dam, headlights & taillights
        b.box(0.36, 0.028, 0.062, x=0.0, y=-1.032, z=0.215, color=0x0B0F19, mat_index=0, jitter=False, bevel=0.006)
        b.box(0.46, 0.024, 0.040, x=0.0, y=-1.022, z=0.145, color=0x0B0F19, mat_index=0, jitter=False)
        for sx in (-0.27, 0.27):
            b.box(0.14, 0.038, 0.048, x=sx, y=-1.00, z=0.235, color=0xFEF3C7, mat_index=3,
                  jitter=False, rz=(0.24 if sx < 0 else -0.24), bevel=0.006)
            b.box(0.15, 0.038, 0.046, x=sx, y=0.975, z=0.285, color=0xDC2626, mat_index=4,
                  jitter=False, rz=(-0.20 if sx < 0 else 0.20), bevel=0.006)
    else:
        # Wrecked open cabin: charred floor, burned seat frames, buckled roof & pillars
        b.box(0.68, 0.84, 0.045, x=0.0, y=0.06, z=0.35, color=0x1C1917, mat_index=2)
        for sx in (-0.16, 0.16):
            b.box(0.19, 0.17, 0.16, x=sx, y=-0.02, z=0.38, color=0x443025, mat_index=2, rx=0.24)
        b.box(0.62, 0.44, 0.028, x=0.01, y=0.09, z=0.56, color=roof_col, mat_index=2, rx=0.05, ry=-0.05)
        for sx_b, sx_t in [(-0.37, -0.31), (0.37, 0.31)]:
            b.strut((sx_b, -0.35, 0.37), (sx_t, -0.10, 0.57), 0.032, 0.036, color=0x3B2820, mat_index=0)
            b.strut((sx_b, 0.58, 0.38), (sx_t, 0.29, 0.57), 0.038, 0.048, color=0x3B2820, mat_index=0)
        # Popped/buckled hood over charred engine bay
        b.box(0.58, 0.36, 0.06, x=0.0, y=-0.70, z=0.34, color=0x2B1E18, mat_index=0)
        b.box(0.68, 0.44, 0.026, x=0.0, y=-0.71, z=0.40, color=hood_col, mat_index=2, rx=-0.16, ry=0.05)

    # Wheels
    b.wheel(-wx, wy_f, wz, radius=wheel_r, width=0.095, wreck=wreck)
    b.wheel(wx, wy_f, wz, radius=wheel_r, width=0.095, wreck=wreck)
    b.wheel(-wx, wy_r, wz, radius=wheel_r, width=0.095, wreck=wreck, missing=wreck)
    b.wheel(wx, wy_r, wz, radius=wheel_r, width=0.095, wreck=wreck)


def _build_suv_common(b, wreck=False):
    """Rugged modern 4x4 SUV (~2.25:1 proportions, sculpted fender arches, roof rails)."""
    paint_mat = 2 if wreck else 1
    body_col = 0x262322 if wreck else 0xF8FAFC
    roof_col = 0x1C1917 if wreck else 0xFFFFFF
    trim_col = 0x1C1917 if wreck else 0x1E293B
    glass_col = 0x0F172A

    wheel_r = 0.168
    wz = wheel_r * (0.74 if wreck else 1.0)
    wx = 0.405
    wy_f, wy_r = -0.62, 0.58

    lower_sections = [
        (-1.02, _body_section(0.32, 0.38, 0.36, 0.17, 0.28, 0.37, 0.012)),
        (-0.92, _body_section(0.39, 0.44, 0.42, 0.16, 0.31, 0.42, 0.016)),
        (-0.62, _body_section(0.28, 0.42, 0.45, 0.19, 0.35, 0.45, 0.018)),
        (-0.34, _body_section(0.41, 0.46, 0.45, 0.16, 0.34, 0.47, 0.014)),
        (0.15,  _body_section(0.41, 0.46, 0.45, 0.16, 0.34, 0.48, 0.010)),
        (0.58,  _body_section(0.28, 0.42, 0.45, 0.19, 0.35, 0.48, 0.010)),
        (0.88,  _body_section(0.39, 0.44, 0.42, 0.17, 0.34, 0.47, 0.010)),
        (0.98,  _body_section(0.33, 0.39, 0.37, 0.18, 0.31, 0.44, 0.008)),
    ]
    b.loft_sections(lower_sections, color=body_col, mat_index=paint_mat,
                    tilt_y=(0.038 if wreck else 0.0))

    # Undercarriage, skid plate & wheel-well liners
    b.box(0.62, 1.80, 0.06, x=0.0, y=-0.02, z=0.125, color=0x0F172A, mat_index=2, jitter=False)
    b.box(0.52, 0.14, 0.04, x=0.0, y=-0.96, z=0.14, color=0x64748B, mat_index=0, jitter=False)
    for sx in (-0.33, 0.33):
        for wy in (wy_f, wy_r):
            b.cyl(wheel_r * 1.18, wheel_r * 1.18, 0.14, x=sx, y=wy, z=0.17,
                  segments=12, color=0x090D16, mat_index=2, ry=math.pi * 0.5, jitter=False)

    # Sculpted dark cladding wheel-arch flares & side steps
    for sx in (-0.435, 0.435):
        for wy in (wy_f, wy_r):
            b.wheel_arch_flare(sx, wy, 0.18, wheel_r + 0.030, width=0.042, thickness=0.028,
                               color=trim_col, mat_index=2)
        b.box(0.055, 0.78, 0.030, x=sx * 0.96, y=-0.02, z=0.14, color=trim_col, mat_index=2, jitter=False)

    if not wreck:
        cab_sections = [
            (-0.34, _cabin_section(0.42, 0.39, 0.47, 0.495, 0.006)),
            (-0.10, _cabin_section(0.40, 0.35, 0.475, 0.745, 0.016)),
            (0.68,  _cabin_section(0.40, 0.35, 0.475, 0.745, 0.016)),
            (0.90,  _cabin_section(0.41, 0.38, 0.465, 0.50, 0.006)),
        ]
        b.loft_sections(cab_sections, color=glass_col, mat_index=0, jitter=False)

        roof_sections = [
            (-0.12, [(0.0, 0.735), (0.36, 0.735), (0.35, 0.755), (0.0, 0.770)]),
            (0.30,  [(0.0, 0.735), (0.365, 0.735), (0.355, 0.758), (0.0, 0.774)]),
            (0.70,  [(0.0, 0.735), (0.36, 0.735), (0.35, 0.755), (0.0, 0.770)]),
        ]
        b.loft_sections(roof_sections, color=roof_col, mat_index=1)

        # Low-profile roof rails
        for sx in (-0.28, 0.28):
            b.box(0.030, 0.74, 0.028, x=sx, y=0.29, z=0.762, color=0x334155, mat_index=0, jitter=False, bevel=0.006)
        for ry in (0.02, 0.52):
            b.box(0.56, 0.024, 0.018, x=0.0, y=ry, z=0.775, color=0x334155, mat_index=0, jitter=False)

        # Flush A, B, C, D pillars
        for sx_b, sx_t in [(-0.405, -0.35), (0.405, 0.35)]:
            b.strut((sx_b, -0.33, 0.47), (sx_t, -0.10, 0.748), 0.038, 0.046, color=body_col, mat_index=1)
            b.strut((sx_b * 0.99, 0.16, 0.475), (sx_t, 0.16, 0.750), 0.034, 0.048, color=trim_col, mat_index=2, jitter=False)
            b.strut((sx_b * 0.99, 0.50, 0.475), (sx_t, 0.48, 0.750), 0.034, 0.044, color=trim_col, mat_index=2, jitter=False)
            b.strut((sx_b, 0.87, 0.47), (sx_t, 0.69, 0.748), 0.044, 0.056, color=body_col, mat_index=1)

        # Side mirrors
        for sx in (-1.0, 1.0):
            b.strut((sx * 0.43, -0.26, 0.47), (sx * 0.49, -0.24, 0.495), 0.024, 0.028, color=trim_col, mat_index=2, jitter=False)
            b.box(0.072, 0.048, 0.044, x=sx * 0.50, y=-0.235, z=0.478, color=body_col, mat_index=1, bevel=0.008)

        # Grille & lights
        b.box(0.40, 0.030, 0.085, x=0.0, y=-1.012, z=0.285, color=0x0B0F19, mat_index=0, jitter=False, bevel=0.006)
        b.box(0.46, 0.024, 0.048, x=0.0, y=-1.002, z=0.20, color=0x0B0F19, mat_index=0, jitter=False)
        for sx in (-0.29, 0.29):
            b.box(0.14, 0.038, 0.062, x=sx, y=-0.985, z=0.315, color=0xFEF3C7, mat_index=3,
                  jitter=False, rz=(0.20 if sx < 0 else -0.20), bevel=0.006)
            b.box(0.12, 0.038, 0.085, x=sx, y=0.955, z=0.34, color=0xDC2626, mat_index=4,
                  jitter=False, rz=(-0.18 if sx < 0 else 0.18), bevel=0.006)

        # Tailgate spare wheel
        b.cyl(0.14, 0.14, 0.075, x=0.0, y=0.99, z=0.39, segments=16,
              color=0x16181D, mat_index=2, rx=math.pi * 0.5, jitter=False)
        b.cyl(0.085, 0.085, 0.082, x=0.0, y=0.99, z=0.39, segments=12,
              color=0xCBD5E1, mat_index=0, rx=math.pi * 0.5, jitter=False)
    else:
        b.box(0.72, 1.00, 0.05, x=0.0, y=0.24, z=0.43, color=0x1C1917, mat_index=2)
        for sx in (-0.18, 0.18):
            b.box(0.20, 0.18, 0.18, x=sx, y=0.06, z=0.47, color=0x5C3322, mat_index=2, rx=0.20)
        b.box(0.68, 0.74, 0.030, x=0.01, y=0.26, z=0.70, color=roof_col, mat_index=2, rx=0.04, ry=-0.06)
        for sx_b, sx_t in [(-0.40, -0.34), (0.40, 0.34)]:
            b.strut((sx_b, -0.33, 0.46), (sx_t, -0.10, 0.70), 0.036, 0.042, color=0x3B2820, mat_index=0)
            b.strut((sx_b, 0.87, 0.46), (sx_t, 0.69, 0.70), 0.042, 0.052, color=0x5C3322, mat_index=0)
        b.box(0.68, 0.40, 0.032, x=0.0, y=-0.68, z=0.48, color=0x3B2820, mat_index=2, rx=-0.18)

    b.wheel(-wx, wy_f, wz, radius=wheel_r, width=0.11, wreck=wreck)
    b.wheel(wx, wy_f, wz, radius=wheel_r, width=0.11, wreck=wreck, missing=wreck)
    b.wheel(-wx, wy_r, wz, radius=wheel_r, width=0.11, wreck=wreck)
    b.wheel(wx, wy_r, wz, radius=wheel_r, width=0.11, wreck=wreck)


def _build_van_common(b, wreck=False):
    """European high-roof commercial van (~2.35:1 proportions, sculpted cab-forward nose)."""
    paint_mat = 2 if wreck else 1
    body_col = 0x262322 if wreck else 0xF8FAFC
    roof_col = 0x1C1917 if wreck else 0xFFFFFF
    trim_col = 0x1C1917 if wreck else 0x1E293B
    glass_col = 0x0F172A

    wheel_r = 0.148
    wz = wheel_r * (0.72 if wreck else 1.0)
    wx = 0.415
    wy_f, wy_r = -0.68, 0.66

    # Lower body (from short front bumper at -1.10 to vertical rear doors at +1.08)
    lower_sections = [
        (-1.10, _body_section(0.32, 0.39, 0.37, 0.14, 0.25, 0.36, 0.012)),
        (-0.98, _body_section(0.40, 0.46, 0.44, 0.14, 0.28, 0.43, 0.016)),
        (-0.68, _body_section(0.28, 0.43, 0.46, 0.16, 0.32, 0.46, 0.018)),
        (-0.38, _body_section(0.42, 0.47, 0.46, 0.14, 0.32, 0.48, 0.014)),
        (0.20,  _body_section(0.42, 0.47, 0.46, 0.14, 0.32, 0.48, 0.008)),
        (0.66,  _body_section(0.28, 0.43, 0.46, 0.16, 0.32, 0.48, 0.008)),
        (0.98,  _body_section(0.41, 0.46, 0.45, 0.14, 0.31, 0.47, 0.008)),
        (1.08,  _body_section(0.37, 0.43, 0.42, 0.15, 0.30, 0.46, 0.006)),
    ]
    b.loft_sections(lower_sections, color=body_col, mat_index=paint_mat,
                    tilt_x=(0.028 if wreck else 0.0))

    b.box(0.64, 1.94, 0.055, x=0.0, y=-0.01, z=0.105, color=0x0F172A, mat_index=2, jitter=False)
    for sx in (-0.34, 0.34):
        for wy in (wy_f, wy_r):
            b.cyl(wheel_r * 1.18, wheel_r * 1.18, 0.14, x=sx, y=wy, z=0.15,
                  segments=12, color=0x090D16, mat_index=2, ry=math.pi * 0.5, jitter=False)

    # Dark trim wheel-arch flares & side protective rubbing strip
    for sx in (-0.445, 0.445):
        for wy in (wy_f, wy_r):
            b.wheel_arch_flare(sx, wy, 0.15, wheel_r + 0.028, width=0.036, thickness=0.024,
                               color=trim_col, mat_index=2)
        b.box(0.024, 0.96, 0.055, x=sx * 1.04, y=0.0, z=0.27, color=trim_col, mat_index=2, jitter=False)

    if not wreck:
        # Cab-forward windshield & side cab windows
        cab_sections = [
            (-0.72, _cabin_section(0.43, 0.40, 0.46, 0.48, 0.006)),
            (-0.40, _cabin_section(0.42, 0.37, 0.465, 0.85, 0.018)),
            (-0.10, _cabin_section(0.43, 0.39, 0.47, 0.86, 0.018)),
        ]
        b.loft_sections(cab_sections, color=glass_col, mat_index=0, jitter=False)

        # Smooth painted high-roof cargo body
        cargo_sections = [
            (-0.14, _cabin_section(0.455, 0.405, 0.47, 0.865, 0.018)),
            (0.46,  _cabin_section(0.455, 0.405, 0.47, 0.865, 0.018)),
            (1.03,  _cabin_section(0.445, 0.400, 0.465, 0.86, 0.015)),
            (1.08,  _cabin_section(0.42, 0.38, 0.46, 0.84, 0.012)),
        ]
        b.loft_sections(cargo_sections, color=body_col, mat_index=1)

        # Cab roof cap
        roof_sections = [
            (-0.42, [(0.0, 0.84), (0.38, 0.84), (0.37, 0.86), (0.0, 0.875)]),
            (-0.12, [(0.0, 0.84), (0.40, 0.84), (0.39, 0.865), (0.0, 0.882)]),
        ]
        b.loft_sections(roof_sections, color=roof_col, mat_index=1)

        # Flush A-pillars & tall commercial side mirrors
        for sx_b, sx_t in [(-0.425, -0.37), (0.425, 0.37)]:
            b.strut((sx_b, -0.71, 0.465), (sx_t, -0.40, 0.855), 0.040, 0.048, color=body_col, mat_index=1)
        for sx in (-1.0, 1.0):
            b.strut((sx * 0.45, -0.52, 0.49), (sx * 0.515, -0.50, 0.52), 0.024, 0.028, color=trim_col, mat_index=2, jitter=False)
            b.box(0.055, 0.045, 0.085, x=sx * 0.52, y=-0.495, z=0.495, color=trim_col, mat_index=2, bevel=0.008)

        # Subtle rear door seam & high-mount brake light
        b.box(0.018, 0.018, 0.62, x=0.0, y=1.078, z=0.22, color=0x1E293B, mat_index=2, jitter=False)
        b.box(0.16, 0.02, 0.025, x=0.0, y=1.065, z=0.825, color=0xDC2626, mat_index=4, jitter=False)

        # Front grille, bumper step, headlights & vertical rear taillights
        b.box(0.42, 0.030, 0.095, x=0.0, y=-1.092, z=0.295, color=0x0B0F19, mat_index=0, jitter=False, bevel=0.006)
        b.box(0.48, 0.024, 0.045, x=0.0, y=-1.082, z=0.195, color=0x0B0F19, mat_index=0, jitter=False)
        for sx in (-0.31, 0.31):
            b.box(0.14, 0.038, 0.068, x=sx, y=-1.065, z=0.315, color=0xFEF3C7, mat_index=3,
                  jitter=False, rz=(0.20 if sx < 0 else -0.20), bevel=0.006)
            b.box(0.068, 0.036, 0.16, x=sx + (0.06 if sx > 0 else -0.06), y=1.06, z=0.33,
                  color=0xDC2626, mat_index=4, jitter=False, bevel=0.006)
    else:
        # Wrecked van: gutted cab + open/buckled cargo shell
        b.box(0.76, 1.72, 0.05, x=0.0, y=0.10, z=0.44, color=0x1C1917, mat_index=2)
        for sx in (-0.18, 0.18):
            b.box(0.20, 0.17, 0.16, x=sx, y=-0.38, z=0.47, color=0x443025, mat_index=2, rx=0.18)
        for sx in (-0.41, 0.41):
            b.box(0.055, 1.12, 0.38, x=sx, y=0.44, z=0.47, color=0x3B2820, mat_index=2, ry=(0.04 if sx > 0 else -0.05))
        b.box(0.76, 1.32, 0.032, x=0.01, y=0.32, z=0.82, color=roof_col, mat_index=2, rx=-0.04, ry=0.05)
        for sx_b, sx_t in [(-0.42, -0.36), (0.42, 0.36)]:
            b.strut((sx_b, -0.71, 0.45), (sx_t, -0.40, 0.82), 0.038, 0.044, color=0x5C3322, mat_index=0)
        b.box(0.74, 0.30, 0.028, x=0.0, y=-0.88, z=0.46, color=0x3B2820, mat_index=2, rx=-0.16)
        b.box(0.40, 0.04, 0.62, x=-0.22, y=1.08, z=0.22, color=0x292524, mat_index=2, rz=0.35)

    b.wheel(-wx, wy_f, wz, radius=wheel_r, width=0.105, wreck=wreck, missing=wreck)
    b.wheel(wx, wy_f, wz, radius=wheel_r, width=0.105, wreck=wreck)
    b.wheel(-wx, wy_r, wz, radius=wheel_r, width=0.105, wreck=wreck)
    b.wheel(wx, wy_r, wz, radius=wheel_r, width=0.105, wreck=wreck)


def build_car_models(materials):
    """Build all 3 intact cars (C-class sedan, SUV, van) and 3 matching burnt-out wrecks."""
    specs = [
        ('CAR_SEDAN', _build_sedan_common, False, 0.86),
        ('CAR_SUV', _build_suv_common, False, 0.90),
        ('CAR_VAN', _build_van_common, False, 1.00),
        ('CAR_SEDAN_WRECK', _build_sedan_common, True, 0.86),
        ('CAR_SUV_WRECK', _build_suv_common, True, 0.90),
        ('CAR_VAN_WRECK', _build_van_common, True, 1.00),
    ]
    built = []
    for idx, (name, builder_fn, wreck, scale) in enumerate(specs):
        b = CarMeshBuilder(name, materials)
        builder_fn(b, wreck=wreck)
        obj, tris = b.finish(scale=scale, wreck=wreck, seed=idx + 1)
        built.append((name, obj, tris))
    return built
