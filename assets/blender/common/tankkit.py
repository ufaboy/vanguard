"""BATTLE TANK - shared Blender helpers for procedural tank builds.

Import from a build script run via `blender --background --python <script> -- <out_dir>`:
    sys.path.insert(0, os.path.join(os.path.dirname(__file__), '..', 'common'))
    import tankkit as tk

Conventions: +X = front, +Y = left, +Z = up, 1 unit = 1 m. Each moving part is one
`Group` (single mesh, faces tagged by material key) parented under pivot empties.
"""
import bpy, bmesh, math, os, sys
from mathutils import Matrix, Vector, Euler

MATS = {}
TANK_COL = None
STAGE_COL = None


def out_dir():
    # Absolute: Blender resolves relative render paths against the saved .blend, not the shell cwd
    d = os.path.abspath(sys.argv[sys.argv.index('--') + 1] if '--' in sys.argv else os.getcwd())
    root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
    if os.path.commonpath([d, root]) != root:
        sys.exit(f'tankkit: refusing to write outside {root}: {d}')
    os.makedirs(d, exist_ok=True)
    return d


def reset_scene(collection_name):
    global TANK_COL, STAGE_COL
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    TANK_COL = bpy.data.collections.new(collection_name)
    STAGE_COL = bpy.data.collections.new('Stage')
    scene.collection.children.link(TANK_COL)
    scene.collection.children.link(STAGE_COL)
    MATS.clear()
    return scene


# ---------------------------------------------------------------------------
# Materials
# ---------------------------------------------------------------------------
def sock(node, ident, out=False):
    for s in (node.outputs if out else node.inputs):
        if s.identifier == ident:
            return s
    raise KeyError(ident)


def make_mat(name, c1, c2, metal=0.35, rough=(0.5, 0.75), wear=0.6, dust=0.7,
             grime=0.4, bump=0.25, nscale=2.5, worn=(0.36, 0.36, 0.355), camo=None,
             dust_col=(0.205, 0.185, 0.155)):
    """Weathered PBR paint/metal. Cycles-only nodes (AO, Bevel) drive grime and edge wear.

    camo: optional ((dark, base, light), (t0, t1), scale) - three-tone blotch pattern that
    replaces the c1/c2 base gradient; c1/c2 then only tint the mottling.
    """
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nt = m.node_tree
    N = nt.nodes
    link = nt.links.new
    bsdf = N.get('Principled BSDF')
    co = N.new('ShaderNodeTexCoord').outputs['Object']

    def noise(scale, detail=6.0, r=0.55, distortion=0.0):
        n = N.new('ShaderNodeTexNoise')
        n.inputs['Scale'].default_value = scale
        n.inputs['Detail'].default_value = detail
        n.inputs['Roughness'].default_value = r
        n.inputs['Distortion'].default_value = distortion
        link(co, n.inputs['Vector'])
        return n.outputs['Fac']

    def ramp(fac, p0, v0, p1, v1, interp='LINEAR'):
        r = N.new('ShaderNodeValToRGB')
        r.color_ramp.interpolation = interp
        e = r.color_ramp.elements
        for el, p, v in ((e[0], p0, v0), (e[1], p1, v1)):
            el.position = p
            el.color = (v, v, v, 1) if isinstance(v, (int, float)) else v
        link(fac, r.inputs['Fac'])
        return r

    def mix(fac, a, b, blend='MIX'):
        n = N.new('ShaderNodeMix')
        n.data_type = 'RGBA'
        n.blend_type = blend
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
    if camo:
        (cd, cb, cl), (t0, t1), cscale = camo
        pat = noise(cscale, 2.0, 0.5, 0.8)
        r = N.new('ShaderNodeValToRGB')
        r.color_ramp.interpolation = 'CONSTANT'
        e = r.color_ramp.elements
        e[0].position, e[0].color = 0.0, (*cd, 1)
        e[1].position, e[1].color = t0, (*cb, 1)
        e3 = e.new(t1)
        e3.color = (*cl, 1)
        link(pat, r.inputs['Fac'])
        col = r.outputs['Color']
        # c1/c2 act as brightness multipliers (~0.8..1.15) for faded / fresh paint patches
        tint = ramp(noise(nscale), 0.3, c1, 0.7, c2).outputs['Color']
        col = mix(1.0, col, tint, 'MULTIPLY')
        dark = (cd[0] * 0.35, cd[1] * 0.35, cd[2] * 0.35, 1)
    else:
        col = ramp(noise(nscale), 0.3, c1, 0.7, c2).outputs['Color']
    blotch = ramp(noise(11.0, 4.0), 0.5, 0.0, 0.8, 0.3).outputs['Color']
    col = mix(blotch, col, (1.0, 1.0, 0.95, 1), 'OVERLAY')

    ao = N.new('ShaderNodeAmbientOcclusion')
    ao.inputs['Distance'].default_value = 0.18
    ao.samples = 8
    gfac = ramp(sock(ao, 'AO', True), 0.25, grime, 0.95, 0.0).outputs['Color']
    col = mix(gfac, col, dark)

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

    zsep = N.new('ShaderNodeSeparateXYZ')
    link(co, zsep.inputs[0])
    dz = ramp(zsep.outputs['Z'], 0.1, dust, 1.0, 0.0).outputs['Color']
    dfac = math_('MULTIPLY', dz, ramp(noise(5.0, 6.0), 0.35, 0.35, 0.65, 1.0).outputs['Color'], True)
    col = mix(dfac, col, dust_col)

    rgh = ramp(noise(8.0, 5.0), 0.3, rough[0], 0.7, rough[1]).outputs['Color']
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


def simple_mat(name, color, rough, metal=0.0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    b = m.node_tree.nodes.get('Principled BSDF')
    b.inputs['Base Color'].default_value = (*color, 1)
    b.inputs['Roughness'].default_value = rough
    b.inputs['Metallic'].default_value = metal
    return m


# ---------------------------------------------------------------------------
# Geometry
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

    def cyl(self, key, r, depth, M, segs=24, r2=None, smooth=True, caps=True):
        """caps=False gives an open tube surface (ducts, shrouds)."""
        ret = bmesh.ops.create_cone(self.bm, cap_ends=caps, cap_tris=False, segments=segs, radius1=r,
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

    def tube(self, key, pts, r, closed=False, bezier=True, res=10):
        cu = bpy.data.curves.new('tmp_tube', 'CURVE')
        cu.dimensions = '3D'
        cu.bevel_depth = r
        cu.bevel_resolution = 3
        cu.resolution_u = res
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

    def helix(self, key, p0, p1, coil_r, wire_r, turns):
        """Coil spring from p0 to p1."""
        M, L = along(p0, p1)
        n = int(turns * 12)
        pts = [tuple(M @ Vector((coil_r * math.cos(i / 12 * math.tau), coil_r * math.sin(i / 12 * math.tau),
                                 -L / 2 + L * i / n))) for i in range(n + 1)]
        self.tube(key, pts, wire_r, bezier=False)

    def build(self, parent, bevel=0.012, offset=None, origin=None):
        """origin: world point used as the object's pivot (for parts the game spins in place)."""
        me = bpy.data.meshes.new(self.name)
        if offset:
            bmesh.ops.translate(self.bm, verts=self.bm.verts, vec=offset)
        if origin is not None:
            bmesh.ops.translate(self.bm, verts=self.bm.verts, vec=-Vector(origin))
        self.bm.normal_update()
        self.bm.to_mesh(me)
        self.bm.free()
        for k in self.mats:
            me.materials.append(MATS[k])
        ob = bpy.data.objects.new(self.name, me)
        TANK_COL.objects.link(ob)
        if origin is not None:
            ob.location = origin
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


# ---------------------------------------------------------------------------
# Tracks: closed CCW path in the XZ side profile, links placed along it
# ---------------------------------------------------------------------------
def arc(pts, cx, cz, r, a0, a1, n):
    for i in range(n + 1):
        a = math.radians(a0 + (a1 - a0) * i / n)
        pts.append(Vector((cx + r * math.cos(a), 0, cz + r * math.sin(a))))


def resample(pts, pitch):
    loop = pts + [pts[0]]
    seg = [(loop[i + 1] - loop[i]).length for i in range(len(pts))]
    total = sum(seg)
    n = round(total / pitch)
    step = total / n
    out = []
    i, acc = 0, 0.0
    for k in range(n):
        d = k * step
        while acc + seg[i] < d:
            acc += seg[i]
            i += 1
        t = (d - acc) / seg[i] if seg[i] else 0.0
        out.append((loop[i].lerp(loop[i + 1], t), (loop[i + 1] - loop[i]).normalized()))
    return out


def path_length(pts):
    loop = pts + [pts[0]]
    return sum((loop[i + 1] - loop[i]).length for i in range(len(pts)))


# ---------------------------------------------------------------------------
# Running-gear animation data (read by the game's gear shader in public/src/game/render/models.js)
#   _trk     vec3  offset from a track-link vertex to the same vertex on the previous link (glTF axes)
#   _trkstep float link spacing along the track path in metres (0 = not a track link)
#   _whl     vec3  wheel centre (glTF x, y) and radius for vertices that spin (added by bake_export)
# Driving forward moves every link towards the previous one along the CCW path; after one pitch the
# track looks identical, so the game only needs fract(distance / step).
# ---------------------------------------------------------------------------
def gear_layers(bm):
    lv, lf = bm.verts.layers.float_vector, bm.verts.layers.float
    return (lv.get('_trk') or lv.new('_trk')), (lf.get('_trkstep') or lf.new('_trkstep'))


def new_verts(bm, fn):
    """Runs fn() and returns the vertices it created."""
    for v in bm.verts:
        v.tag = True
    fn()
    made = [v for v in bm.verts if not v.tag]
    for v in made:
        v.tag = True
    return made


def store_track_motion(bm, links, step):
    """links: [(frame_matrix, verts)] in CCW path order."""
    trk, stp = gear_layers(bm)
    for i, (M, verts) in enumerate(links):
        R = links[i - 1][0] @ M.inverted()
        for v in verts:
            d = R @ v.co - v.co
            v[trk] = (d.x, d.z, -d.y)  # Blender (x, y, z) -> glTF (x, z, -y)
            v[stp] = step


def lay_track(group, path_ccw, pitch, track_y, link_fn):
    """path_ccw runs counter-clockwise (bottom run towards +X); outward normal is right of travel."""
    gear_layers(group.bm)  # create the layers before any link so vertex refs stay valid
    samples = resample(path_ccw, pitch)
    links = []
    for p, tan in samples:
        n = Vector((tan.z, 0, -tan.x))
        M = frame((p.x, track_y, p.z), tan, n)
        links.append((M, new_verts(group.bm, lambda: link_fn(group, M))))
    store_track_motion(group.bm, links, path_length(path_ccw) / len(samples))


# ---------------------------------------------------------------------------
# Stage + render
# ---------------------------------------------------------------------------
def setup_stage(scene, cams, ground_col=((0.16, 0.155, 0.145), (0.22, 0.21, 0.195))):
    bm = bmesh.new()
    bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=40)
    me = bpy.data.meshes.new('Ground')
    bm.to_mesh(me)
    bm.free()
    ground = bpy.data.objects.new('Ground', me)
    STAGE_COL.objects.link(ground)
    me.materials.append(make_mat('Stage_Ground', ground_col[0], ground_col[1], metal=0.0,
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

    out = {}
    for key, (loc, target, lens) in cams.items():
        cam = bpy.data.cameras.new(key)
        cam.lens = lens
        ob = bpy.data.objects.new(f'Cam_{key}', cam)
        ob.location = loc
        ob.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
        STAGE_COL.objects.link(ob)
        out[key] = ob

    r = scene.render
    r.engine = 'CYCLES'
    scene.cycles.device = 'CPU'
    scene.cycles.samples = int(os.environ.get('TANK_SAMPLES', '96'))
    scene.cycles.use_denoising = True
    r.resolution_x, r.resolution_y = 1600, 1000
    r.image_settings.file_format = 'PNG'
    return out


def save_and_render(scene, cams, out, blend_name, objs):
    bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, blend_name))
    print('STATS', {o.name: len(o.data.polygons) for o in objs})
    for key in os.environ.get('TANK_RENDER', ','.join(cams)).split(','):
        if not key:
            continue
        scene.camera = cams[key]
        scene.render.filepath = os.path.join(out, f'render_{key}.png')
        bpy.ops.render.render(write_still=True)
    print('DONE')
