"""BATTLE TANK - STANDARD "Lancet" enemy tank, Blender build script.

Loadout (public/src/game/vehicles/tanks.js): CANNON_Mk2 · CH2 · F2 · E2 · A1
  CANNON_Mk2  120mm smoothbore + laser rangefinder
  CH2 wide chevron tracks + hydro-pneumatic shocks (5 road wheels)
  F2  tubular front bull-bar + side grab rails
  E2  V8 turbo hood, air filters, side mufflers
  A1  plain rolled homogeneous steel hull (no skirts / ERA)

Axes: +X = front, +Y = left, +Z = up, 1 unit = 1 m.
Run: blender --background --python build_standard.py -- <out_dir>
"""
import bpy, bmesh, math, os, sys
from mathutils import Matrix, Vector, Euler

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
import tankkit as tk  # only the running-gear animation helpers; this script keeps its own Group

OUT_DIR = os.path.abspath(sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else os.getcwd())
_ASSETS_ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if os.path.commonpath([OUT_DIR, _ASSETS_ROOT]) != _ASSETS_ROOT:
    sys.exit(f'build_standard: refusing to write outside {_ASSETS_ROOT}: {OUT_DIR}')
os.makedirs(OUT_DIR, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
TANK_COL = bpy.data.collections.new('Tank_Standard')
STAGE_COL = bpy.data.collections.new('Stage')
scene.collection.children.link(TANK_COL)
scene.collection.children.link(STAGE_COL)


# ---------------------------------------------------------------------------
# Materials
# ---------------------------------------------------------------------------
def sock(node, ident, out=False):
    for s in (node.outputs if out else node.inputs):
        if s.identifier == ident:
            return s
    raise KeyError(ident)


def make_mat(name, c1, c2, metal=0.35, rough=(0.5, 0.75), wear=0.6, dust=0.7,
             grime=0.4, bump=0.25, nscale=2.5, worn=(0.36, 0.36, 0.355)):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    N = nt.nodes
    link = nt.links.new
    bsdf = N.get('Principled BSDF')
    co = N.new('ShaderNodeTexCoord').outputs['Object']

    def noise(scale, detail=6.0, r=0.55):
        n = N.new('ShaderNodeTexNoise')
        n.inputs['Scale'].default_value = scale
        n.inputs['Detail'].default_value = detail
        n.inputs['Roughness'].default_value = r
        link(co, n.inputs['Vector'])
        return n.outputs['Fac']

    def ramp(fac, p0, v0, p1, v1):
        r = N.new('ShaderNodeValToRGB')
        e = r.color_ramp.elements
        for el, p, v in ((e[0], p0, v0), (e[1], p1, v1)):
            el.position = p
            el.color = (v, v, v, 1) if isinstance(v, (int, float)) else v
        link(fac, r.inputs['Fac'])
        return r.outputs['Color']

    def mix(fac, a, b):
        n = N.new('ShaderNodeMix')
        n.data_type = 'RGBA'
        n.clamp_factor = True
        for s, v in ((sock(n, 'Factor_Float'), fac), (sock(n, 'A_Color'), a), (sock(n, 'B_Color'), b)):
            if isinstance(v, tuple):
                s.default_value = v if len(v) == 4 else (*v, 1)
            elif isinstance(v, (int, float)):
                s.default_value = v
            else:
                link(v, s)
        return sock(n, 'Result_Color', True)

    def math_(op, a, b=None, clamp=False):
        n = N.new('ShaderNodeMath')
        n.operation = op
        n.use_clamp = clamp
        for i, v in enumerate((a, b)):
            if v is None:
                continue
            if isinstance(v, (int, float)):
                n.inputs[i].default_value = v
            else:
                link(v, n.inputs[i])
        return n.outputs[0]

    c1, c2 = (*c1, 1), (*c2, 1)
    dark = (c1[0] * 0.3, c1[1] * 0.3, c1[2] * 0.28, 1)

    # Large-scale paint variation + blotchy fading
    col = ramp(noise(nscale), 0.3, c1, 0.7, c2)
    blotch = ramp(noise(11.0, 4.0), 0.5, 0.0, 0.8, 0.35)
    col = mix(blotch, col, (c2[0] * 1.12, c2[1] * 1.12, c2[2] * 1.1, 1))

    # Cavity grime (Cycles AO)
    ao = N.new('ShaderNodeAmbientOcclusion')
    ao.inputs['Distance'].default_value = 0.18
    ao.samples = 8
    gfac = ramp(sock(ao, 'AO', True), 0.25, grime, 0.95, 0.0)
    col = mix(gfac, col, dark)

    # Edge wear (Cycles Bevel normal vs. true normal)
    bev = N.new('ShaderNodeBevel')
    bev.inputs['Radius'].default_value = 0.025
    geo = N.new('ShaderNodeNewGeometry')
    dot = N.new('ShaderNodeVectorMath')
    dot.operation = 'DOT_PRODUCT'
    link(bev.outputs['Normal'], dot.inputs[0])
    link(geo.outputs['Normal'], dot.inputs[1])
    edge = math_('MULTIPLY', math_('SUBTRACT', 1.0, dot.outputs['Value']), 14.0, True)
    chip = math_('SUBTRACT', math_('MULTIPLY', noise(16.0, 8.0, 0.7), 2.2), 0.55)
    w = math_('MULTIPLY', math_('MULTIPLY', edge, chip, True), wear, True)
    col = mix(w, col, worn)

    # Ground dust rising from the lower hull
    zsep = N.new('ShaderNodeSeparateXYZ')
    link(co, zsep.inputs[0])
    dz = ramp(zsep.outputs['Z'], 0.1, dust, 1.15, 0.0)
    dfac = math_('MULTIPLY', dz, ramp(noise(5.0, 6.0), 0.35, 0.35, 0.65, 1.0), True)
    col = mix(dfac, col, (0.205, 0.185, 0.155, 1))

    rgh = ramp(noise(8.0, 5.0), 0.3, rough[0], 0.7, rough[1])
    rgh = math_('ADD', math_('SUBTRACT', rgh, math_('MULTIPLY', w, 0.25)), math_('MULTIPLY', dfac, 0.35), True)
    met = math_('SUBTRACT', math_('ADD', metal, math_('MULTIPLY', w, 0.55)), math_('MULTIPLY', dfac, metal), True)

    bmp = N.new('ShaderNodeBump')
    bmp.inputs['Strength'].default_value = bump
    bmp.inputs['Distance'].default_value = 0.01
    link(math_('ADD', noise(45.0, 4.0), math_('MULTIPLY', noise(3.0, 2.0), 0.6)), bmp.inputs['Height'])

    link(col, bsdf.inputs['Base Color'])
    link(rgh, bsdf.inputs['Roughness'])
    link(met, bsdf.inputs['Metallic'])
    link(bmp.outputs['Normal'], bsdf.inputs['Normal'])
    return m


def simple_mat(name, color, rough, metal=0.0, alpha=1.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    return m


MATS = {
    'armor': make_mat('STD_Armor_RHA', (0.115, 0.12, 0.122), (0.16, 0.162, 0.16)),
    'gun': make_mat('STD_Gun_Steel', (0.085, 0.089, 0.092), (0.12, 0.122, 0.124), metal=0.4, wear=0.5, dust=0.2),
    'dark': make_mat('STD_Track_Steel', (0.035, 0.035, 0.036), (0.06, 0.058, 0.055), metal=0.75,
                     rough=(0.45, 0.7), wear=1.0, dust=0.45, worn=(0.42, 0.41, 0.39), nscale=6.0),
    'rubber': make_mat('STD_Rubber', (0.018, 0.018, 0.018), (0.03, 0.03, 0.03), metal=0.0,
                       rough=(0.8, 0.92), wear=0.0, dust=0.8, grime=0.2, bump=0.1),
    'hydro': make_mat('STD_HydroShock', (0.075, 0.1, 0.125), (0.1, 0.125, 0.15), metal=0.55,
                      rough=(0.3, 0.5), wear=0.7, dust=0.5),
    'exhaust': make_mat('STD_Exhaust_Burnt', (0.06, 0.045, 0.035), (0.11, 0.075, 0.05), metal=0.5,
                        rough=(0.6, 0.85), wear=0.4, dust=0.2, worn=(0.2, 0.12, 0.07)),
    'canvas': make_mat('STD_Canvas', (0.11, 0.108, 0.095), (0.15, 0.145, 0.128), metal=0.0,
                       rough=(0.85, 0.95), wear=0.0, dust=0.3, bump=0.4, nscale=6.0),
    'accent': make_mat('STD_Accent_Lancet', (0.06, 0.16, 0.24), (0.08, 0.2, 0.28), metal=0.2,
                       rough=(0.45, 0.6), wear=0.9, dust=0.2),
    'glass': simple_mat('STD_Optic_Glass', (0.01, 0.02, 0.03), 0.04, 0.3),
    'lamp': simple_mat('STD_Lamp_Glass', (0.55, 0.53, 0.45), 0.08, 0.0),
    'taillight': simple_mat('STD_TailLight', (0.25, 0.03, 0.02), 0.15, 0.0),
}


# ---------------------------------------------------------------------------
# Geometry helpers: one bmesh per moving group, faces tagged by material
# ---------------------------------------------------------------------------
def T(loc, rot=(0, 0, 0)):
    return Matrix.Translation(loc) @ Euler(rot, 'XYZ').to_matrix().to_4x4()


def frame(origin, xdir, zdir):
    x = Vector(xdir).normalized()
    z = Vector(zdir).normalized()
    y = z.cross(x)
    o = Vector(origin)
    return Matrix(((x.x, y.x, z.x, o.x), (x.y, y.y, z.y, o.y), (x.z, y.z, z.z, o.z), (0, 0, 0, 1)))


def along(p0, p1):
    """Matrix centred between p0 and p1 with local Z pointing p0 -> p1."""
    p0, p1 = Vector(p0), Vector(p1)
    d = p1 - p0
    q = Vector((0, 0, 1)).rotation_difference(d.normalized())
    return Matrix.Translation((p0 + p1) / 2) @ q.to_matrix().to_4x4(), d.length


class Group:
    def __init__(self, name):
        self.name = name
        self.bm = bmesh.new()
        self.mats = []

    def _tag(self, faces, key):
        # BMesh can reuse freed slots, so new faces are tracked explicitly rather than by index range;
        # BMFace.tag marks faces that already have a material (used by tube() to find its new faces).
        if key not in self.mats:
            self.mats.append(key)
        idx = self.mats.index(key)
        for f in faces:
            f.material_index = idx
            f.tag = True

    @staticmethod
    def _faces_of(verts):
        return {f for v in verts for f in v.link_faces}

    def box(self, key, size, M):
        ret = bmesh.ops.create_cube(self.bm, size=1.0, matrix=M @ Matrix.Diagonal((*size, 1)))
        self._tag(self._faces_of(ret['verts']), key)

    def cyl(self, key, r, depth, M, segs=24, r2=None, smooth=True):
        ret = bmesh.ops.create_cone(self.bm, cap_ends=True, cap_tris=False, segments=segs, radius1=r,
                                    radius2=r if r2 is None else r2, depth=depth, matrix=M)
        faces = self._faces_of(ret['verts'])
        for f in faces:
            if len(f.verts) == 4:
                f.smooth = smooth
            else:
                for e in f.edges:
                    e.smooth = False
        self._tag(faces, key)

    def rod(self, key, p0, p1, r, segs=16):
        M, L = along(p0, p1)
        self.cyl(key, r, L, M, segs)

    def beam(self, key, p0, p1, w, h):
        M, L = along(p0, p1)
        self.box(key, (w, h, L), M)

    def prism_xz(self, key, pts, y0, y1):
        bm = self.bm
        a = [bm.verts.new((x, y0, z)) for x, z in pts]
        b = [bm.verts.new((x, y1, z)) for x, z in pts]
        new = [bm.faces.new(a), bm.faces.new(b[::-1])]
        n = len(pts)
        for i in range(n):
            j = (i + 1) % n
            new.append(bm.faces.new((a[i], a[j], b[j], b[i])))
        bmesh.ops.recalc_face_normals(bm, faces=new)
        self._tag(new, key)

    def loft_xy(self, key, bottom, z0, top, z1):
        bm = self.bm
        a = [bm.verts.new((x, y, z0)) for x, y in bottom]
        b = [bm.verts.new((x, y, z1)) for x, y in top]
        new = [bm.faces.new(a), bm.faces.new(b[::-1])]
        n = len(a)
        for i in range(n):
            j = (i + 1) % n
            new.append(bm.faces.new((a[i], a[j], b[j], b[i])))
        bmesh.ops.recalc_face_normals(bm, faces=new)
        self._tag(new, key)

    def tube(self, key, pts, r, closed=False, bezier=True):
        cu = bpy.data.curves.new('tmp_tube', 'CURVE')
        cu.dimensions = '3D'
        cu.bevel_depth = r
        cu.bevel_resolution = 3
        cu.resolution_u = 10
        cu.use_fill_caps = True
        if bezier:
            sp = cu.splines.new('BEZIER')
            sp.bezier_points.add(len(pts) - 1)
            for bp, p in zip(sp.bezier_points, pts):
                bp.co = p
                bp.handle_left_type = bp.handle_right_type = 'AUTO'
        else:
            sp = cu.splines.new('POLY')
            sp.points.add(len(pts) - 1)
            for pt, p in zip(sp.points, pts):
                pt.co = (*p, 1)
        sp.use_cyclic_u = closed
        tmp = bpy.data.objects.new('tmp_tube', cu)
        STAGE_COL.objects.link(tmp)
        dg = bpy.context.evaluated_depsgraph_get()
        me = bpy.data.meshes.new_from_object(tmp.evaluated_get(dg))
        bpy.data.objects.remove(tmp)
        bpy.data.curves.remove(cu)
        self.bm.from_mesh(me)
        bpy.data.meshes.remove(me)
        new = [f for f in self.bm.faces if not f.tag]
        for f in new:
            f.smooth = True
        self._tag(new, key)

    def build(self, parent, bevel=0.012, offset=None):
        me = bpy.data.meshes.new(self.name)
        if offset:
            bmesh.ops.translate(self.bm, verts=self.bm.verts, vec=offset)
        self.bm.normal_update()
        self.bm.to_mesh(me)
        self.bm.free()
        for k in self.mats:
            me.materials.append(MATS[k])
        ob = bpy.data.objects.new(self.name, me)
        TANK_COL.objects.link(ob)
        if bevel:
            mod = ob.modifiers.new('Bevel', 'BEVEL')
            mod.width = bevel
            mod.segments = 2
            mod.limit_method = 'ANGLE'
            mod.angle_limit = math.radians(35)
        set_parent(ob, parent)
        return ob


def empty(name, loc, parent=None):
    e = bpy.data.objects.new(name, None)
    e.empty_display_type = 'PLAIN_AXES'
    e.empty_display_size = 0.5
    e.location = loc
    TANK_COL.objects.link(e)
    if parent:
        set_parent(e, parent)
    return e


def set_parent(ob, parent):
    ob.parent = parent
    bpy.context.view_layer.update()
    ob.matrix_parent_inverse = parent.matrix_world.inverted()


# Pivot hierarchy (turret yaw, gun pitch) for game use
ROOT = empty('Tank_Standard_Lancet', (0, 0, 0))
HULL_P = empty('Hull_Pivot', (0, 0, 0), ROOT)
TURRET_P = empty('Turret_Pivot', (0, 0, 1.55), HULL_P)
TURRET_DROP = (0, 0, -0.08)
GUN_P = empty('Gun_Pivot', (1.72, 0, 2.02 + TURRET_DROP[2]), TURRET_P)

hull = Group('Hull')
turret = Group('Turret')
gun = Group('Gun_C2')
running = {s: Group(f'RunningGear_{"L" if s > 0 else "R"}') for s in (1, -1)}
tracks = {s: Group(f'Track_{"L" if s > 0 else "R"}') for s in (1, -1)}

# ---------------------------------------------------------------------------
# A1 rolled homogeneous hull
# ---------------------------------------------------------------------------
# Lower hull stays inside the upper hull volume (coplanar faces break Cycles AO / bevel shading)
LOWER = [(-3.42, 0.5), (2.7, 0.5), (3.55, 1.05), (3.22, 1.19), (-3.36, 1.19)]
hull.prism_xz('armor', LOWER, -1.12, 1.12)
# Upper hull / sponsons over the tracks
hull.prism_xz('armor', [(-3.38, 1.16), (3.25, 1.16), (2.35, 1.55), (-3.3, 1.55)], -1.85, 1.85)
for s in (1, -1):
    # Front mudguards over the idlers
    hull.box('armor', (0.55, 0.78, 0.035), T((3.42, s * 1.45, 1.1), (0, 0.32, 0)))
    # Rear mudflaps
    hull.box('rubber', (0.04, 0.76, 0.32), T((-3.4, s * 1.45, 1.0)))
# Weld seams along plate joints
hull.rod('armor', (3.55, -1.12, 1.05), (3.55, 1.12, 1.05), 0.022)
hull.rod('armor', (2.35, -1.85, 1.555), (2.35, 1.85, 1.555), 0.022)
hull.rod('armor', (2.7, -1.12, 0.5), (2.7, 1.12, 0.5), 0.02)
for s in (1, -1):
    hull.rod('armor', (-3.3, s * 1.85, 1.555), (2.35, s * 1.85, 1.555), 0.018)

# Driver hatch + periscopes
hull.cyl('armor', 0.3, 0.06, T((1.95, 0.0, 1.575)), 28)
hull.box('armor', (0.1, 0.18, 0.05), T((1.7, 0.0, 1.6)))
for dy in (-0.22, 0.0, 0.22):
    hull.box('armor', (0.12, 0.16, 0.1), T((2.3, dy, 1.58), (0, -0.35, 0)))
    hull.box('glass', (0.02, 0.13, 0.06), T((2.36, dy, 1.6), (0, -0.35, 0)))

# Spare track links on the upper glacis
g0, g1 = Vector((3.55, 0, 1.05)), Vector((2.35, 0, 1.55))
gdir = (g1 - g0).normalized()
gnrm = Vector((-gdir.z, 0, gdir.x))
if gnrm.x < 0:
    gnrm = -gnrm


def track_link(g, key, M):
    g.box(key, (0.17, 0.78, 0.05), M)
    for sy, ang in ((0.17, 0.55), (-0.17, -0.55)):
        g.box(key, (0.05, 0.36, 0.04), M @ T((0, sy, 0.04), (0, 0, ang)))
    g.box(key, (0.08, 0.06, 0.12), M @ T((0, 0, -0.08)))


# Splash guard vane across the glacis
hull.box('armor', (0.05, 2.0, 0.09), frame(g0.lerp(g1, 0.3) + gnrm * 0.04, gdir, gnrm) @ T((0, 0, 0), (0, -0.6, 0)))

# Headlights with guards
for s in (1, -1):
    hp = Vector((2.72, s * 1.45, 1.42))
    hull.box('armor', (0.12, 0.1, 0.12), T(hp - Vector((0.05, 0, 0.08))))
    hull.cyl('armor', 0.085, 0.16, T(hp, (0, math.pi / 2, 0)), 20)
    hull.cyl('lamp', 0.07, 0.02, T(hp + Vector((0.08, 0, 0)), (0, math.pi / 2, 0)), 20)
    hull.tube('armor', [(2.68, s * 1.33, 1.36), (2.88, s * 1.36, 1.5), (2.88, s * 1.54, 1.5), (2.68, s * 1.57, 1.36)], 0.012)

# Front tow shackles (F1 heritage) and brackets
for s in (1, -1):
    hull.box('armor', (0.1, 0.22, 0.14), T((3.4, s * 0.78, 0.88), (0, 0.6, 0)))
    pts = [(3.5 + 0.1 * math.cos(a), s * 0.78, 0.82 + 0.1 * math.sin(a)) for a in [i * math.pi / 4 for i in range(8)]]
    hull.tube('dark', pts, 0.024, closed=True)

# Side grab rails (F2)
for s in (1, -1):
    hull.tube('armor', [(-1.3, s * 1.86, 1.36), (-1.2, s * 1.92, 1.45), (1.2, s * 1.92, 1.45), (1.3, s * 1.86, 1.36)], 0.022, bezier=False)
    for x in (-0.4, 0.4):
        hull.rod('armor', (x, s * 1.85, 1.45), (x, s * 1.92, 1.45), 0.02)

# Flat fender stowage bins (outside the turret sweep)
for s in (1, -1):
    hull.box('armor', (0.62, 0.3, 0.12), T((-1.95, s * 1.64, 1.61)))
    hull.box('armor', (0.64, 0.02, 0.04), T((-1.95, s * 1.795, 1.6)))

# ---------------------------------------------------------------------------
# F2 tubular bull-bar
# ---------------------------------------------------------------------------
for z in (0.68, 0.98):
    hull.tube('armor', [(3.25, -1.3, z), (3.68, -1.22, z), (3.82, -0.65, z), (3.82, 0.65, z),
                        (3.68, 1.22, z), (3.25, 1.3, z)], 0.05)
for y in (-1.05, -0.45, 0.45, 1.05):
    x = 3.78 if abs(y) < 0.8 else 3.74
    hull.rod('armor', (x, y, 0.6), (x - 0.03, y, 1.12), 0.042)
    hull.rod('armor', (x - 0.03, y, 0.83), (3.08, y, 0.83), 0.038)
    hull.box('armor', (0.12, 0.14, 0.18), T((3.1, y, 0.83), (0, 0.6, 0)))

# ---------------------------------------------------------------------------
# E2 V8 turbo engine deck
# ---------------------------------------------------------------------------
hood_b = [(-3.08, -0.78), (-1.48, -0.78), (-1.48, 0.78), (-3.08, 0.78)]
hood_t = [(-3.0, -0.7), (-1.58, -0.7), (-1.58, 0.7), (-3.0, 0.7)]
hull.loft_xy('armor', hood_b, 1.55, hood_t, 1.62)
for i in range(8):
    x = -2.9 + i * 0.16
    hull.box('dark', (0.11, 1.2, 0.02), T((x, 0, 1.635), (0, 0.45, 0)))
hull.box('armor', (1.44, 0.04, 0.05), T((-2.29, 0.62, 1.635)))
hull.box('armor', (1.44, 0.04, 0.05), T((-2.29, -0.62, 1.635)))
# Turbocharger intake dome
hull.cyl('armor', 0.13, 0.12, T((-2.85, 0.0, 1.68)), 24)
hull.cyl('dark', 0.11, 0.03, T((-2.85, 0.0, 1.75)), 24)
# Rear engine access grille + tail lights + tow hooks
hull.box('armor', (0.05, 1.5, 0.52), T((-3.44, 0, 0.92)))
for i in range(6):
    hull.box('dark', (0.03, 1.36, 0.035), T((-3.47, 0, 0.72 + i * 0.08)))
for s in (1, -1):
    hull.box('armor', (0.08, 0.2, 0.12), T((-3.46, s * 1.55, 1.38)))
    hull.box('taillight', (0.02, 0.15, 0.07), T((-3.505, s * 1.55, 1.38)))
    hull.box('armor', (0.18, 0.12, 0.16), T((-3.48, s * 0.82, 0.62)))
    hull.tube('dark', [(-3.55, s * 0.82, 0.7), (-3.68, s * 0.82, 0.62), (-3.6, s * 0.82, 0.5)], 0.03, bezier=True)

for s in (1, -1):
    # Air filter canisters with intake pipes
    fx, fy = -2.98, s * 1.12
    hull.cyl('armor', 0.17, 0.38, T((fx, fy, 1.74)), 28)
    hull.cyl('armor', 0.19, 0.05, T((fx, fy, 1.955)), 28)
    hull.cyl('dark', 0.18, 0.025, T((fx, fy, 1.66)), 28)
    hull.cyl('dark', 0.18, 0.025, T((fx, fy, 1.84)), 28)
    hull.tube('dark', [(fx + 0.1, fy - s * 0.08, 1.88), (fx + 0.35, fy - s * 0.25, 1.86), (-2.62, s * 0.62, 1.64)], 0.05)
    # Side mufflers with heat shields and angled tailpipes
    my = s * 1.62
    hull.cyl('exhaust', 0.13, 0.95, T((-2.78, my, 1.72), (0, math.pi / 2, 0)), 24)
    hull.cyl('exhaust', 0.14, 0.04, T((-2.32, my, 1.72), (0, math.pi / 2, 0)), 24)
    hull.cyl('exhaust', 0.14, 0.04, T((-3.24, my, 1.72), (0, math.pi / 2, 0)), 24)
    for x in (-2.45, -3.1):
        hull.box('armor', (0.06, 0.32, 0.17), T((x, my, 1.635)))
    hull.loft_xy('armor', [(-3.15, my - 0.17), (-2.4, my - 0.17), (-2.4, my + 0.17), (-3.15, my + 0.17)], 1.83,
                 [(-3.12, my - 0.14), (-2.43, my - 0.14), (-2.43, my + 0.14), (-3.12, my + 0.14)], 1.88)
    hull.tube('exhaust', [(-3.24, my, 1.72), (-3.42, my + s * 0.06, 1.7), (-3.55, my + s * 0.16, 1.6)], 0.05)
    hull.cyl('dark', 0.035, 0.02, T((-3.565, my + s * 0.17, 1.585), (0, math.radians(125), 0)), 16)

# ---------------------------------------------------------------------------
# CH2 high-mobility chevron running gear
# ---------------------------------------------------------------------------
WHEEL_X = [-2.3, -1.15, 0.0, 1.15, 2.3]
WZ, WR = 0.46, 0.4
TRACK_Y = 1.45
IDLER = (2.98, 0.74, 0.29)
SPROCKET = (-3.02, 0.74, 0.31)

for s in (1, -1):
    g = running[s]
    ty = s * TRACK_Y
    for x in WHEEL_X:
        for dy in (-0.2, 0.2):
            y = ty + dy
            g.cyl('rubber', WR, 0.13, T((x, y, WZ), (math.pi / 2, 0, 0)), 36)
            g.cyl('armor', WR - 0.07, 0.15, T((x, y, WZ), (math.pi / 2, 0, 0)), 36)
            g.cyl('armor', 0.13, 0.17, T((x, y, WZ), (math.pi / 2, 0, 0)), 20)
        # Outer hub cap with bolts
        hy = ty + s * 0.3
        g.cyl('dark', 0.1, 0.06, T((x, hy, WZ), (math.pi / 2, 0, 0)), 20)
        for k in range(6):
            a = k * math.pi / 3
            g.cyl('dark', 0.016, 0.03, T((x + 0.065 * math.cos(a), hy + s * 0.03, WZ + 0.065 * math.sin(a)), (math.pi / 2, 0, 0)), 8)
        # Trailing suspension arm to the hull
        g.beam('dark', (x, s * 1.13, WZ), (x + 0.38, s * 1.13, WZ + 0.22), 0.12, 0.1)

    # External hydro-pneumatic shock units on the first and last stations (CH2)
    for x in (WHEEL_X[0], WHEEL_X[1], WHEEL_X[-2], WHEEL_X[-1]):
        top = (x + 0.3, s * 1.83, 1.13)
        bot = (x + 0.06, s * 1.83, WZ + 0.05)
        mid = Vector(top).lerp(Vector(bot), 0.45)
        g.rod('hydro', top, tuple(mid), 0.055, 20)
        g.rod('armor', tuple(mid), bot, 0.032, 16)
        g.rod('dark', bot, (x, s * 1.7, WZ), 0.04, 12)
        g.box('armor', (0.16, 0.08, 0.06), T((top[0], s * 1.8, 1.13)))

    # Return rollers
    for x in (-1.15, 1.15):
        g.cyl('rubber', 0.075, 0.55, T((x, ty, 0.94), (math.pi / 2, 0, 0)), 20)
        g.cyl('dark', 0.04, 0.3, T((x, s * 1.15, 0.94), (math.pi / 2, 0, 0)), 12)

    # Front idler
    ix, iz, ir = IDLER
    for dy in (-0.2, 0.2):
        g.cyl('armor', ir, 0.11, T((ix, ty + dy, iz), (math.pi / 2, 0, 0)), 32)
    g.cyl('dark', 0.09, 0.56, T((ix, ty, iz), (math.pi / 2, 0, 0)), 20)
    g.beam('dark', (ix, s * 1.12, iz), (ix - 0.35, s * 1.12, iz + 0.15), 0.14, 0.12)

    # Rear drive sprocket with teeth and final drive housing
    sx, sz, sr = SPROCKET
    for dy in (-0.21, 0.21):
        g.cyl('dark', sr - 0.03, 0.08, T((sx, ty + dy, sz), (math.pi / 2, 0, 0)), 32)
        for k in range(12):
            a = k * math.tau / 12
            g.box('dark', (0.07, 0.08, 0.1), T((sx + sr * math.cos(a), ty + dy, sz + sr * math.sin(a)), (0, -a, 0)))
    g.cyl('armor', 0.14, 0.5, T((sx, ty, sz), (math.pi / 2, 0, 0)), 24)
    g.cyl('armor', 0.21, 0.2, T((sx, s * 1.22, sz), (math.pi / 2, 0, 0)), 24)


def track_path():
    pts = []

    def arc(cx, cz, r, a0, a1, n):
        for i in range(n + 1):
            a = math.radians(a0 + (a1 - a0) * i / n)
            pts.append(Vector((cx + r * math.cos(a), 0, cz + r * math.sin(a))))

    rr = WR + 0.03
    arc(WHEEL_X[0], WZ, rr, 200, 270, 4)
    arc(WHEEL_X[-1], WZ, rr, 270, 330, 4)
    arc(IDLER[0], IDLER[1], IDLER[2] + 0.03, -40, 90, 10)
    arc(SPROCKET[0], SPROCKET[1], SPROCKET[2] + 0.03, 90, 230, 10)
    return pts


def resample(pts, pitch):
    loop = pts + [pts[0]]
    seg = [(loop[i + 1] - loop[i]).length for i in range(len(pts))]
    total = sum(seg)
    n = round(total / pitch)
    out = []
    step = total / n
    i, acc = 0, 0.0
    for k in range(n):
        d = k * step
        while acc + seg[i] < d:
            acc += seg[i]
            i += 1
        t = (d - acc) / seg[i]
        p = loop[i].lerp(loop[i + 1], t)
        tan = (loop[i + 1] - loop[i]).normalized()
        out.append((p, tan))
    return out


CENTER = Vector((0, 0, 0.6))
for s in (1, -1):
    # Link motion data for the game's track animation (shared helpers in common/tankkit.py)
    bm = tracks[s].bm
    tk.gear_layers(bm)
    samples = resample(track_path(), 0.19)
    links = []
    for p, tan in samples:
        n = Vector((tan.z, 0, -tan.x))
        if n.dot(p - CENTER) < 0:
            n = -n
        M = frame((p.x, s * TRACK_Y, p.z), tan, n)
        links.append((M, tk.new_verts(bm, lambda: track_link(tracks[s], 'dark', M))))
    tk.store_track_motion(bm, links, tk.path_length(track_path()) / len(samples))

# ---------------------------------------------------------------------------
# Turret
# ---------------------------------------------------------------------------
turret.cyl('armor', 1.15, 0.17, T((0, 0, 1.635)), 48)
turret.cyl('dark', 1.2, 0.04, T((0, 0, 1.57)), 48)
TB = [(1.75, 0.45), (1.15, 1.32), (-1.25, 1.38), (-1.95, 1.0), (-1.95, -1.0), (-1.25, -1.38), (1.15, -1.32), (1.75, -0.45)]
TT = [(-0.1 + (x + 0.1) * 0.9, y * 0.88) for x, y in TB]
turret.loft_xy('armor', TB, 1.72, TT, 2.34)
# Weld seam around the roof
roof = [(x, y, 2.345) for x, y in TT]
turret.tube('armor', roof, 0.016, closed=True, bezier=False)

# Commander cupola with vision blocks
cx, cy = -0.45, 0.6
turret.cyl('armor', 0.38, 0.18, T((cx, cy, 2.43)), 32)
turret.cyl('armor', 0.3, 0.06, T((cx, cy, 2.55)), 28)
turret.box('dark', (0.12, 0.08, 0.06), T((cx - 0.3, cy, 2.55)))
for k in range(6):
    a = k * math.tau / 6 + 0.3
    turret.box('armor', (0.1, 0.16, 0.1), T((cx + 0.36 * math.cos(a), cy + 0.36 * math.sin(a), 2.47), (0, 0, a)))
    turret.box('glass', (0.02, 0.12, 0.05), T((cx + 0.415 * math.cos(a), cy + 0.415 * math.sin(a), 2.47), (0, 0, a)))
# Loader hatch
turret.cyl('armor', 0.3, 0.05, T((-0.35, -0.62, 2.365)), 28)
turret.box('dark', (0.1, 0.24, 0.05), T((-0.68, -0.62, 2.37)))
# Gunner primary sight
turret.box('armor', (0.38, 0.3, 0.26), T((0.85, 0.72, 2.47)))
turret.box('armor', (0.42, 0.34, 0.04), T((0.88, 0.72, 2.61)))
turret.box('glass', (0.02, 0.22, 0.14), T((1.05, 0.72, 2.46)))
# Lifting eyes
for p in ((1.0, 0.95), (1.0, -0.95), (-1.5, 0.75), (-1.5, -0.75)):
    turret.tube('dark', [(p[0] - 0.06, p[1], 2.34), (p[0], p[1], 2.42), (p[0] + 0.06, p[1], 2.34)], 0.018)
# Antennas and wind sensor
for s in (1, -1):
    turret.cyl('dark', 0.05, 0.1, T((-1.5, s * 0.98, 2.39)), 16)
    turret.cyl('dark', 0.009, 1.9, T((-1.5, s * 0.98, 3.39)), 8, r2=0.004)
turret.rod('dark', (-1.2, 0.0, 2.34), (-1.2, 0.0, 2.72), 0.018)
turret.cyl('armor', 0.05, 0.08, T((-1.2, 0.0, 2.76)), 16)

# Rear bustle stowage basket with rolled tarp
for z in (1.95, 2.28):
    turret.tube('dark', [(-1.85, 1.05, z), (-2.38, 1.0, z), (-2.42, 0.0, z), (-2.38, -1.0, z), (-1.85, -1.05, z)], 0.022, bezier=False)
for p in ((-2.38, 1.0), (-2.42, 0.0), (-2.38, -1.0), (-2.15, 1.03), (-2.15, -1.03)):
    turret.rod('dark', (p[0], p[1], 1.9), (p[0], p[1], 2.3), 0.02)
turret.box('dark', (0.5, 2.05, 0.03), T((-2.17, 0, 1.9)))
turret.cyl('canvas', 0.16, 1.7, T((-2.17, 0, 2.1), (math.pi / 2, 0, 0)), 24)
for y in (-0.55, 0.55):
    turret.cyl('dark', 0.168, 0.05, T((-2.17, y, 2.1), (math.pi / 2, 0, 0)), 24)
turret.box('canvas', (0.36, 0.5, 0.26), T((-2.15, 0.6, 2.38), (0, 0, 0.1)))

# ---------------------------------------------------------------------------
# CANNON_Mk2 120mm smoothbore + laser rangefinder (pitch group)
# ---------------------------------------------------------------------------
GZ = 2.02
X_AX = (0, math.pi / 2, 0)
gun.box('armor', (0.36, 1.0, 0.55), T((1.9, 0, GZ)))
gun.box('armor', (0.12, 0.8, 0.45), T((2.1, 0, GZ)))
gun.cyl('gun', 0.17, 0.5, T((2.4, 0, GZ), X_AX), 32)
gun.cyl('gun', 0.12, 0.25, T((2.75, 0, GZ), X_AX), 32, r2=0.1)
gun.cyl('gun', 0.085, 4.4, T((5.0, 0, GZ), X_AX), 32)
# Thermal sleeve sections and clamp bands
for x0, x1 in ((2.85, 3.95), (4.6, 5.6), (5.6, 6.6)):
    gun.cyl('gun', 0.1, x1 - x0, T(((x0 + x1) / 2, 0, GZ), X_AX), 32)
    gun.cyl('dark', 0.106, 0.04, T((x0 + 0.02, 0, GZ), X_AX), 32)
    gun.cyl('dark', 0.106, 0.04, T((x1 - 0.02, 0, GZ), X_AX), 32)
gun.cyl('accent', 0.104, 0.14, T((3.5, 0, GZ), X_AX), 32)
# Bore evacuator
gun.cyl('gun', 0.11, 0.1, T((4.0, 0, GZ), X_AX), 32, r2=0.15)
gun.cyl('gun', 0.15, 0.45, T((4.27, 0, GZ), X_AX), 32)
gun.cyl('gun', 0.15, 0.1, T((4.55, 0, GZ), X_AX), 32, r2=0.11)
# Muzzle with reference sensor
gun.cyl('gun', 0.095, 0.16, T((7.12, 0, GZ), X_AX), 32)
gun.cyl('rubber', 0.062, 0.02, T((7.2, 0, GZ), X_AX), 24)
gun.box('dark', (0.12, 0.06, 0.06), T((6.95, 0, GZ + 0.12)))
# Coaxial MG port
gun.cyl('dark', 0.03, 0.35, T((2.2, 0.32, GZ - 0.08), X_AX), 12)
# Laser rangefinder housing on the mantlet (C2 signature part)
gun.box('armor', (0.46, 0.34, 0.22), T((1.95, -0.05, GZ + 0.39)))
gun.box('armor', (0.5, 0.38, 0.035), T((1.97, -0.05, GZ + 0.52)))
gun.box('dark', (0.16, 0.18, 0.12), T((1.85, -0.05, GZ + 0.25)))
for dy in (-0.14, 0.04):
    gun.cyl('dark', 0.065, 0.06, T((2.2, dy, GZ + 0.39), X_AX), 20)
    gun.cyl('glass', 0.05, 0.02, T((2.235, dy, GZ + 0.39), X_AX), 20)

# ---------------------------------------------------------------------------
# Build objects
# ---------------------------------------------------------------------------
objs = [hull.build(HULL_P), turret.build(TURRET_P, offset=TURRET_DROP), gun.build(GUN_P, offset=TURRET_DROP)]
for s in (1, -1):
    objs.append(running[s].build(HULL_P))
    objs.append(tracks[s].build(HULL_P, bevel=0.008))

# ---------------------------------------------------------------------------
# Stage: ground, lights, cameras, render settings
# ---------------------------------------------------------------------------
bm = bmesh.new()
bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=40)
me = bpy.data.meshes.new('Ground')
bm.to_mesh(me)
bm.free()
ground = bpy.data.objects.new('Ground', me)
STAGE_COL.objects.link(ground)
me.materials.append(make_mat('Stage_Concrete', (0.16, 0.155, 0.145), (0.22, 0.21, 0.195), metal=0.0,
                             rough=(0.8, 0.95), wear=0.0, dust=0.0, grime=0.0, bump=0.3, nscale=0.6))

world = bpy.data.worlds.new('World')
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes['Background']
bg.inputs['Color'].default_value = (0.42, 0.45, 0.5, 1)
bg.inputs['Strength'].default_value = 0.55

sun = bpy.data.lights.new('Sun', 'SUN')
sun.energy = 3.2
sun.angle = math.radians(4)
sun_ob = bpy.data.objects.new('Sun', sun)
sun_ob.rotation_euler = (math.radians(48), math.radians(8), math.radians(-35))
STAGE_COL.objects.link(sun_ob)
fill = bpy.data.lights.new('Fill', 'AREA')
fill.energy = 900
fill.size = 8
fill_ob = bpy.data.objects.new('Fill', fill)
fill_ob.location = (-6, 9, 7)
STAGE_COL.objects.link(fill_ob)


def look_cam(name, loc, target=(0.6, 0, 1.2), lens=45):
    cam = bpy.data.cameras.new(name)
    cam.lens = lens
    ob = bpy.data.objects.new(name, cam)
    ob.location = loc
    d = Vector(target) - Vector(loc)
    ob.rotation_euler = d.to_track_quat('-Z', 'Y').to_euler()
    STAGE_COL.objects.link(ob)
    return ob


cams = {
    'front34': look_cam('Cam_Front34', (11.5, -9.5, 5.2)),
    'rear34': look_cam('Cam_Rear34', (-11.0, 8.5, 6.0), target=(-0.4, 0, 1.2)),
    'iso': look_cam('Cam_GameIso', (13, -13, 15), target=(0.5, 0, 0.8), lens=55),
}

r = scene.render
r.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = int(os.environ.get('STD_SAMPLES', '96'))
scene.cycles.use_denoising = True
r.resolution_x, r.resolution_y = 1600, 1000
r.image_settings.file_format = 'PNG'

bpy.ops.wm.save_as_mainfile(filepath=os.path.join(OUT_DIR, 'tank_standard.blend'))

stats = {o.name: len(o.data.polygons) for o in objs}
print('STATS', stats)
for key in os.environ.get('STD_RENDER', 'front34,rear34,iso').split(','):
    if not key:
        continue
    scene.camera = cams[key]
    r.filepath = os.path.join(OUT_DIR, f'render_{key}.png')
    bpy.ops.render.render(write_still=True)
print('DONE')
