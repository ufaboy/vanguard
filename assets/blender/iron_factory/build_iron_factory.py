"""Iron Factory in four damage states. Run Blender in background with -- <absolute assets/blender/iron_factory>.
Local X is the three-cell frontage, Y is the five-cell depth. The gate faces glTF +Z.

One GLB holds four root nodes the game swaps as the factory loses HP:
  IRON_FACTORY        intact
  IRON_FACTORY_LIGHT  shutter blown out, broken panes, roof holes, scorch marks, a little debris
  IRON_FACTORY_HEAVY  roof caved in over the middle, side wall breached, rear stack snapped,
                      lights out, shutter gone (two extractors still turn)
  IRON_FACTORY_RUINS  burnt-out shell: low jagged walls, column stumps, stack stumps, debris
"""
import math
import random
import sys
from pathlib import Path

import bpy
import numpy as np
from mathutils import Vector

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / 'common'))
import tankkit as kit
from tankkit import T
from surface_textures import apply_uvs, detail_material, periodic_noise
from vertex_ao import bake_vertex_ao, GLTF_AO_EXPORT_OPTIONS

PI = math.pi
GLB = HERE.parents[2] / 'public/models/terrain/iron_factory.glb'
INTACT, LIGHT, HEAVY, RUINS = range(4)
STATES = ((INTACT, 'IRON_FACTORY', ''), (LIGHT, 'IRON_FACTORY_LIGHT', '_L'),
          (HEAVY, 'IRON_FACTORY_HEAVY', '_H'), (RUINS, 'IRON_FACTORY_RUINS', '_R'))
SLOPE = math.atan(.44)
# Roof bays along Y: 16 skylight bays of .53 between the gable ends.
BAY0, BAY = -3.875, .53
ROOF_Y = (-4.0405, 4.7705)
# Missing roof bays per state and side (+1 = gate-right/service side, -1 = chimney side).
ROOF_HOLES = {
    LIGHT: {1: {5, 6, 12}, -1: {9}},
    HEAVY: {1: set(range(5, 12)) | {13}, -1: {8, 9, 10, 11}},
}


def materials():
    def add(name, texture, tint, rough=.68, metal=.15, **kw):
        kit.MATS[name] = detail_material('IronFactory_' + name, texture, tint, rough, metal, **kw)

    add('slab', 'concrete', 0x979285, .91, 0, scale=.65)
    add('frame', 'concrete', 0xB8B2A2, .84, 0)
    add('oxide', 'corrugated', 0x944936, .72, .22, scale=.72)
    add('rust', 'steel', 0x86432B, .68, .35)
    add('steel', 'steel', 0x535859, .54, .48)
    add('trim', 'steel', 0x363A39, .58, .44)
    add('zinc', 'steel', 0x94958F, .48, .53)
    add('ivory', 'steel', 0xCEC4AC)
    add('safety', 'paint', 0xE59A1C, .54, .31)
    add('shadow', None, 0x191E20)
    add('glass', None, 0x465B65, .22, .38, emissive_hex=0x4D606A, emissive_strength=.35)
    add('lit', None, 0x987147, .29, .22, emissive_hex=0xFFB259, emissive_strength=.68)
    add('lamp', None, 0xFFE8BB, .25, 0, emissive_hex=0xFFD08A, emissive_strength=4)
    # Battle damage: soot, broken concrete, fire-blackened steel and dull embers in the ruins.
    add('soot', None, 0x211F1D, .97, 0)
    add('rubble', 'concrete', 0x7B756A, .94, 0, scale=.5)
    add('char', 'steel', 0x3B3633, .8, .3)
    add('burnt', 'corrugated', 0x4B2A20, .88, .12, scale=.72)
    add('ember', None, 0x4A2212, .8, 0, emissive_hex=0xFF5A1C, emissive_strength=1.4)

    # Bake rain streaks and patches of oxidized metal into one tileable albedo.
    streak = periodic_noise(627, beta=2.3, stretch_v=12)
    pitting = periodic_noise(905, beta=1.55)
    wear = periodic_noise(247, beta=2.75)
    rust = np.clip((wear*.44 + pitting*.27 + streak*.29 - .56)*6, 0, .86)
    light = np.clip(.86 + .42*(wear-.5) + .28*(pitting-.5) - .54*(streak-.5), .34, 1)
    pixels = np.ones((*light.shape, 4), dtype=np.float32)
    pixels[:,:,:3] = light[:,:,None]*(1-rust[:,:,None]*np.array([.23,.47,.64]))
    texture = bpy.data.images.new('Weathered_Plate', light.shape[1], light.shape[0], alpha=False)
    texture.pixels.foreach_set(pixels.ravel())
    texture.update()
    texture.pack()
    for key in ('rust','ivory','steel','char'):
        for node in kit.MATS[key].node_tree.nodes:
            if node.type == 'TEX_IMAGE' and node.image.colorspace_settings.name == 'sRGB':
                node.image = texture


class Part(kit.Group):
    def __init__(self, name, s=INTACT, seed=0):
        super().__init__(name)
        self.s = s
        self.rng = random.Random(seed*131 + s*17 + 5)

    def mat(self, m):
        """Damage swaps: broken panes and dead lights show the dark interior."""
        if self.s == INTACT:
            return m
        if m == 'glass' and self.rng.random() < (.32, .78, 1)[self.s-1]:
            return 'shadow'
        if m == 'lit' and (self.s >= HEAVY or self.rng.random() < .4):
            return 'shadow'
        if m == 'lamp' and self.s >= HEAVY:
            return 'shadow'
        return m

    def block(self, mat, x, y, z, w, d, h, rx=0, ry=0, rz=0):
        self.box(self.mat(mat), (w, d, h), T((x, y, z), (rx, ry, rz)))

    def drum(self, mat, x, y, z, r, h, top=None, sides=24):
        self.cyl(mat, r, h, T((x, y, z)), sides, r2=top)

    def prism_yz(self, key, pts, x0, x1):
        bm = self.bm
        a = [bm.verts.new((x0, y, z)) for y, z in pts]
        b = [bm.verts.new((x1, y, z)) for y, z in pts]
        new = [bm.faces.new(a), bm.faces.new(b[::-1])]
        n = len(pts)
        for i in range(n):
            j = (i + 1) % n
            new.append(bm.faces.new((a[i], a[j], b[j], b[i])))
        bmesh_recalc(bm, new)
        self._tag(new, key)

    def jag(self, a, b, top, amp, step=.17):
        """Jagged top profile from a to b: top(u) plus a random tear of +-amp."""
        n = max(2, math.ceil(abs(b-a)/step))
        return [(a+(b-a)*i/n, top(a+(b-a)*i/n) + (self.rng.uniform(-amp, amp) if 0 < i < n else 0))
                for i in range(n+1)]

    def wall_x(self, key, x, thick, ya, yb, z0, top, amp=.12):
        """Wall in the YZ plane with a torn top edge; top(y) gives the remaining height."""
        prof = self.jag(ya, yb, top, amp)
        self.prism_yz(key, [(ya, z0), (yb, z0)] + [(u, max(z0+.08, z)) for u, z in reversed(prof)],
                      x-thick/2, x+thick/2)

    def wall_y(self, key, y, thick, xa, xb, z0, top, amp=.12):
        prof = self.jag(xa, xb, top, amp)
        self.prism_xz(key, [(xa, z0), (xb, z0)] + [(u, max(z0+.08, z)) for u, z in reversed(prof)],
                      y-thick/2, y+thick/2)

    def stump(self, mat, x, y, z0, r, h, teeth=9, sides=16):
        """Broken-off round stack: a short drum crowned with uneven shards."""
        self.drum(mat, x, y, z0+h/2, r, h, sides=sides)
        for j in range(teeth):
            a = j*math.tau/teeth + self.rng.uniform(-.15, .15)
            th = self.rng.uniform(.08, .42)
            w = 2*r*math.sin(PI/teeth)*1.05
            self.box(mat, (w, .07, th), T((x+(r-.03)*math.cos(a), y+(r-.03)*math.sin(a), z0+h+th/2-.02),
                                          (self.rng.uniform(-.2, .2), 0, a+PI/2)))

    def debris(self, cx, cy, r, h, z0=.13, n=12, mats=('rubble', 'rubble', 'oxide', 'char', 'steel')):
        """Rubble mound with loose chunks, torn sheets and bent bars on top."""
        rng = self.rng
        k = 8
        bottom = [(cx + r*rng.uniform(.8, 1.1)*math.cos(i*math.tau/k),
                   cy + r*rng.uniform(.8, 1.1)*math.sin(i*math.tau/k)) for i in range(k)]
        top = [(cx + .35*(x-cx), cy + .35*(y-cy)) for x, y in bottom]
        self.loft_xy('rubble', bottom, z0, top, z0+h)
        for _ in range(n):
            a, d = rng.uniform(0, math.tau), rng.uniform(.1, .95)*r
            m = rng.choice(mats)
            z = z0 + h*(1-d/r)*.9 + .04
            x, y = cx + d*math.cos(a), cy + d*math.sin(a)
            if m == 'oxide':
                self.box(m, (rng.uniform(.4, .8), rng.uniform(.25, .5), .03),
                         T((x, y, z+.05), (rng.uniform(-.6, .6), rng.uniform(-.6, .6), rng.uniform(0, PI))))
            elif m == 'steel':
                self.box(m, (rng.uniform(.6, 1.1), .06, .07),
                         T((x, y, z+.03), (0, rng.uniform(-.35, .35), rng.uniform(0, PI))))
            else:
                e = rng.uniform(.12, .34)
                self.box(m, (e, e*rng.uniform(.7, 1.3), e*rng.uniform(.5, .9)),
                         T((x, y, z), (rng.uniform(-.5, .5), rng.uniform(-.5, .5), rng.uniform(0, PI))))

    def scorch(self, x, y, z, w, h, axis='x', side=1):
        """Thin soot patch just proud of a wall face (axis: the wall's normal axis)."""
        if axis == 'x':
            self.box('soot', (.012, w, h), T((x+side*.012, y, z), (self.rng.uniform(-.2, .2), 0, 0)))
        else:
            self.box('soot', (w, .012, h), T((x, y+side*.012, z), (0, self.rng.uniform(-.2, .2), 0)))

    def rail(self, start, end, height=.31):
        a, b = Vector(start), Vector(end)
        n = math.ceil((b-a).length / .62)
        for i in range(n+1):
            p = a.lerp(b, i/n)
            if self.s >= HEAVY and self.rng.random() < .25:
                continue
            self.rod('safety', p, p+Vector((0,0,height)), .016, 6)
        for z in (height*.48, height):
            v = Vector((0,0,z))
            if self.s >= HEAVY and self.rng.random() < .3:
                mid = a.lerp(b, self.rng.uniform(.3, .7))
                self.rod('safety', a+v, mid+v-Vector((0,0,self.rng.uniform(.04, .12))), .015, 6)
                continue
            self.rod('safety', a+v, b+v, .015, 6)

    def finish(self, root, origin=None):
        self.bm.normal_update()
        apply_uvs(self.bm, [kit.MATS[m] for m in self.mats])
        obj = self.build(root, bevel=0, origin=origin)
        bake_vertex_ao(obj.data, samples=20, distance=.64, strength=.69, ground=origin is None)
        return obj


def bmesh_recalc(bm, faces):
    import bmesh
    bmesh.ops.recalc_face_normals(bm, faces=faces)


def bay_edges():
    return [BAY0 + j*BAY for j in range(17)]


def runs(present):
    """Contiguous [y0, y1] spans of roof along Y for a set of present bay indices (ends included)."""
    edges = bay_edges()
    spans, start = [], ROOF_Y[0]
    for j in range(16):
        if j not in present:
            if start is not None and edges[j] > start + 1e-6:
                spans.append((start, edges[j]))
            start = None
        elif start is None:
            start = edges[j]
    if start is not None:
        spans.append((start, ROOF_Y[1]))
    return spans


def roof_point(side, t, lift=0):
    """Point on the roof slope: t runs from ridge (-1.09) to eave (+1.09); lift moves along the normal."""
    c, s = math.cos(SLOPE), math.sin(SLOPE)
    return side*(.986 + c*t + s*lift), 3.536 - s*t + c*lift


def roof(p):
    b = p.block
    holes = ROOF_HOLES.get(p.s, {})
    for side in (-1,1):
        missing = holes.get(side, set())
        present = set(range(16)) - missing
        for y0, y1 in runs(present):
            yc, L = (y0+y1)/2, y1-y0
            b('steel',side*.986,yc,3.536,2.174,L,.102,ry=side*SLOPE)
            t0, t1 = max(y0, ROOF_Y[0]+.14), min(y1, ROOF_Y[1]-.14)
            b('trim',side*.57,(t0+t1)/2,3.777,.682,t1-t0,.093,ry=side*SLOPE)
            b('zinc',side*.261,yc,3.984,.049,L,.045)
            b('zinc',side*.88,yc,3.704,.049,L,.045)
        for j in sorted(present):
            y = -3.61+j*.53
            b('glass',side*.57,y,3.833,.568,.482,.043,ry=side*SLOPE)
            b('trim',side*.985,y-.254,3.596,2.17,.026,.032,ry=side*SLOPE)
        if not missing:
            continue
        # Exposed rafters, torn sheet edges and scorch around every hole.
        edges = bay_edges()
        for j in sorted(missing):
            y = edges[j] + BAY/2
            if p.s == HEAVY and j in (7, 9):
                # Snapped rafter sagging into the hall.
                ex, ez = roof_point(side, 1.0, -.12)
                b_end = Vector((side*.62, y+.05, 2.55))
                p.beam('trim', (ex, y, ez), b_end, .07, .11)
            else:
                ex, ez = roof_point(side, 1.04, -.12)
                p.beam('trim', (ex, y, ez), (side*.05, y, 3.93), .07, .11)
            for edge in (edges[j], edges[j+1]):
                if (edge == edges[j] and j-1 in missing) or (edge == edges[j+1] and j+1 in missing):
                    continue
                for _ in range(2):
                    t = p.rng.uniform(-.8, .9)
                    x, z = roof_point(side, t, .02)
                    inward = 1 if edge == edges[j] else -1
                    b('steel', x, edge+inward*.16, z-.06, p.rng.uniform(.3, .6), .3, .03,
                      rx=inward*p.rng.uniform(.4, .9), ry=side*SLOPE)
                x, z = roof_point(side, p.rng.uniform(-.3, .5), .065)
                b('soot', x, edge-(1 if edge == edges[j] else -1)*.32, z, p.rng.uniform(.9, 1.5), .42, .012,
                  ry=side*SLOPE)
        # Purlins still spanning the hole.
        lo, hi = edges[min(missing)], edges[max(missing)+1]
        for t in ((-.4, .55) if p.s == LIGHT else (.55,)):
            x, z = roof_point(side, t, -.09)
            p.rod('trim', (x, lo, z), (x, hi, z) if p.s == LIGHT else (x, (lo+hi)/2, z-.5), .035, 6)
    # Ridge: broken over the big hole when heavily damaged.
    ridge = [ROOF_Y] if p.s != HEAVY else [(ROOF_Y[0], -.9), (1.75, ROOF_Y[1])]
    for y0, y1 in ridge:
        b('trim',0,(y0+y1)/2,4.023,.316,y1-y0,.092)
        b('zinc',0,(y0+y1)/2,4.08,.363,y1-y0,.037)


def side_walls(p, side):
    b = p.block
    x = side*1.84
    s = p.s
    breach = s == HEAVY and side == 1
    if s == INTACT:
        b('oxide',x,.39,1.645,.125,8.58,2.98)
        top = lambda y: 3.135
    elif s in (LIGHT, HEAVY):
        def top(y):
            h = 3.135
            if s == LIGHT and side == 1 and 2.35 < y < 3.05:
                h = 2.55 + 1.2*abs(y-2.7)
            if breach and -.45 < y < 1.95:
                h = min(h, .72 + 1.5*max(0, abs(y-.75)-.6))
            return min(3.135, h)
        p.wall_x('oxide', x, .125, -3.9, 4.68, .155, top, amp=.0 if not breach else .1)
    else:
        # Torn sheeting: knee-high with a few taller shreds left standing.
        tall = {-1: (-3.3, 2.9), 1: (-1.2, 4.1)}[side]
        top = lambda y: .55 + .2*math.sin(y*2.3+side) + max(0, min(.75, 1.5-2.4*min(abs(y-t) for t in tall)))
        p.wall_x('burnt', x, .125, -3.9, 4.68, .155, top, amp=.2)
        for y in (-2.6, .4, 3.3):
            p.scorch(x+side*.06, y+p.rng.uniform(-.4, .4), .34, .9, .3, side=side)
    b('slab',x,.39,.437,.216,8.625,.613)
    if s == RUINS:
        return
    # Clerestory panes on the wall face; none where the wall is torn away.
    b('trim',x,.39,2.65,.16,8.63,.74) if not breach and s != LIGHT else None
    if breach or s == LIGHT:
        for y0, y1 in ((-3.9, -.45), (1.95, 4.68)) if breach else ((-3.9, 2.35), (3.05, 4.68)):
            b('trim',x,(y0+y1)/2,2.65,.16,y1-y0,.74)
    for i in range(16):
        y = -3.63+i*.535
        if top(y) < 3.0:
            continue
        b('glass',x+side*.087,y,2.658,.027,.484,.596)
        b('steel',x+side*.106,y,2.654,.024,.5,.027)
    for i in range(9):
        y = -3.86+i*1.06
        if breach and i == 5:
            b('frame',x,y,.9,.235,.126,1.5)
            b('frame',x+.3,y+.25,.33,.235,.6,.2, rz=.4)
            continue
        if breach and i == 4:
            p.beam('frame',(x,y,.15),(x-.38,y+.2,3.0),.235,.126)
            continue
        b('frame',x,y,1.66,.235,.126,3.06)
        b('steel',side*1.73,y,2.087,.152,.152,.126)
        b('trim',side*1.696,y,1.38,.068,.112,2.36)
        if i < 8 and not (breach and i in (3, 4, 5)):
            b('steel',side*1.7,y+.53,2.18,.121,1.06,.089)
    b('trim',side*1.955,(-.9+ROOF_Y[0])/2 if breach else .39,3.14,.105,
      (-.9-ROOF_Y[0]) if breach else 8.79,.114)
    if breach:
        b('trim',side*1.955,(2.0+4.785)/2,3.14,.105,2.785,.114)
    for y in (-3.71,4.42):
        p.rod('zinc',(side*1.974,y,.25),(side*1.974,y,3.13),.037,10)
    for j in range(5):
        if breach and j in (2, 3):
            continue
        b('lit',side*1.767,-3.28+j*1.33,1.655,.041,.866,.289)
    for i in range(6):
        b('trim',side*1.695,-3.275+i*1.33,1.231,.19,.197,.094)
    if breach:
        p.rod('safety',(side*1.608,-3.34,1.277),(side*1.608,-.5,1.277),.034,8)
        p.rod('safety',(side*1.608,-.5,1.277),(side*1.35,.2,.4),.034,8)
        p.rod('safety',(side*1.608,2.1,1.277),(side*1.608,3.43,1.277),.034,8)
    else:
        p.rod('safety',(side*1.608,-3.34,1.277),(side*1.608,3.43,1.277),.034,8)


def portal(p, side):
    """Gate jamb, hazard stripes, door bolts and bollards on one side of the loading bay."""
    b = p.block
    b('oxide',side*1.583,-3.894,1.49,.462,.128,2.75)
    b('frame',side*1.48,-3.994,1.46,.235,.316,2.67)
    b('steel',side*1.337,-4.038,1.406,.089,.157,2.55)
    b('trim',side*1.486,-4.16,1.024,.214,.028,1.67)
    for i in range(6):
        z = .206+i*.261
        p.prism_xz('safety', [(side*1.385,z),(side*1.587,z+.132),
                             (side*1.587,z+.263),(side*1.385,z+.131)],-4.182,-4.172)
    for z in (2.032,2.394,2.754):
        b('steel',side*1.483,-4.164,z,.152,.028,.068)
        for u in (-.05,.05):
            p.rod('zinc',(side*1.483+u,-4.176,z),(side*1.483+u,-4.196,z),.014,6)
    for y in (-4.354,-3.26,-1.45):
        p.drum('safety',side*1.435,y,.366,.051,.472,sides=10)
        p.drum('trim',side*1.435,y,.476,.053,.081,sides=10)


def apron(p):
    # Apron, drainage grilles and painted lane guides.
    b = p.block
    b('slab',0,0,.065,5.98,9.98,.13)
    for x in (-1.28,1.28):
        b('safety',x,-3.1,.134,.047,3.7,.006)
        b('trim',x*1.38,-4.62,.137,.19,.56,.012)
        for j in range(8):
            b('steel',x*1.38,-4.85+j*.065,.146,.177,.024,.009)
    for y in (-4.44,-2.2,0,2.2,4.44):
        b('steel',0,y,.131,5.96,.012,.002)
    for x in (-2.86,2.86):
        for y in (-4.66,4.66):
            b('safety',x,y,.226,.132,.34,.192)
            b('trim',x,y,.247,.136,.345,.062)


def workshop(p):
    b = p.block
    s = p.s
    apron(p)
    for side in (-1,1):
        side_walls(p, side)
    if s == RUINS:
        ruined_hall(p)
        return
    for side in (-1,1):
        portal(p, side)
    # Rear wall, gate lintel and the two gables.
    b('oxide',0,4.61,1.61,3.6,.131,2.95)
    b('steel',0,4.53,1.22,2.81,.086,2.17)
    b('frame',0,-3.942,2.796,3.65,.285,.245)
    b('trim',0,-4.107,2.678,2.93,.153,.108)
    for j in range(5):
        b('trim',0,-3.999,3.607+j*.05,.611-j*.056,.052,.032)
    for y in (-3.91,4.61):
        if s == HEAVY and y < 0:
            # Shell hole through the gate gable.
            p.prism_xz('oxide',[(-1.88,2.904),(1.88,2.904),(1.88,3.18),(1.32,3.27),(1.05,3.62),
                                (.74,3.36),(.4,3.58),(0,4.01),(-1.88,3.18)],y-.074,y+.074)
        else:
            p.prism_xz('oxide',[(-1.88,2.904),(1.88,2.904),(1.88,3.18),(0,4.01),(-1.88,3.18)],y-.074,y+.074)
        for side in (-1,1):
            p.beam('frame',(0,y,4.032),(side*1.986,y,3.159),.176,.215)
    for y in (-3.35,-1.25,.85,2.95):
        if s == HEAVY and y == .85:
            p.beam('steel',(-1.82,y,2.953),(.6,y-.2,1.25),.135,.152)
            continue
        b('steel',0,y,2.953,3.65,.135,.152)
        b('lamp',0,y,2.864,1.28,.085,.034)
    roof(p)
    if s == LIGHT:
        p.debris(1.05, .2, .55, .22, n=7)
        p.debris(.9, 2.85, .4, .16, n=5)
        p.debris(-.6, 1.0, .35, .12, n=4)
        p.scorch(1.9, 2.7, 2.0, 1.0, .8)
        p.scorch(1.9, -1.0, 1.6, .7, .6)
        p.scorch(-.9, -4.0, 3.2, .8, .4, axis='y', side=-1)
        for _ in range(7):
            p.block('rubble', p.rng.uniform(-1.1, 1.1), p.rng.uniform(-4.75, -4.3), .18,
                    .16, .2, .1, rz=p.rng.uniform(0, PI))
    elif s == HEAVY:
        p.debris(1.0, .7, 1.05, .62, n=16)
        p.debris(-.7, 2.0, .7, .38, n=9)
        p.debris(2.25, -.35, .45, .3, z0=.13, n=7)
        p.debris(-.2, -1.6, .45, .18, n=5)
        p.block('steel', .8, .5, .62, 2.1, 1.0, .05, rx=.3, ry=.5, rz=.2)
        p.block('steel', -.5, 2.3, .45, 1.6, .9, .05, rx=-.4, ry=-.3, rz=.6)
        p.scorch(1.9, -1.4, 2.2, 1.0, 1.4)
        p.scorch(1.9, 2.6, 1.9, 1.1, 1.0)
        p.scorch(-1.9, 1.9, 2.4, 1.6, 1.2, side=-1)
        p.scorch(-.9, -4.0, 3.25, 1.2, .5, axis='y', side=-1)
        p.scorch(-.8, 4.69, 2.0, 1.4, 1.2, axis='y', side=1)


def ruined_hall(p):
    """Burnt-out shell: column stumps, the gate jambs, a stub of the rear wall and fallen steel."""
    b, rng = p.block, p.rng
    for side in (-1,1):
        x = side*1.84
        for i in range(9):
            y = -3.86+i*1.06
            h = rng.uniform(.5, 2.1) if i not in (0, 8) else rng.uniform(1.4, 2.4)
            b('frame',x,y,.15+h/2,.235,.126,h)
        b('frame',side*1.48,-3.994,.13+(1.7 if side < 0 else 1.05)/2,.235,.316,1.7 if side < 0 else 1.05)
        b('burnt',side*1.583,-3.894,.6,.462,.128,.95)
        for y in (-4.354,-1.45):
            p.drum('safety',side*1.435,y,.366,.051,.472,sides=10)
    p.wall_y('burnt', 4.61, .131, -1.8, 1.8, .135,
             lambda x: .6 + max(0, min(.8, 1.6-2.6*abs(x+1.2))) + .15*math.sin(x*5), amp=.2)
    p.scorch(.3, 4.54, .4, 1.6, .4, axis='y', side=-1)
    # Fallen gate lintel, rafters and columns.
    p.beam('frame', (-1.6, -4.45, .3), (1.5, -3.2, .55), .285, .245)
    p.beam('trim', (-1.6, -1.8, .2), (1.2, -.6, 1.0), .08, .12)
    p.beam('trim', (1.5, 1.2, .25), (-.9, 2.6, .85), .08, .12)
    p.beam('steel', (-1.5, 3.4, .3), (.9, 3.9, .3), .135, .152)
    p.beam('frame', (2.0, 3.4, .25), (1.2, 2.2, .25), .126, .235)
    # Roof sheets slumped against the wall stumps.
    for x, y, rz in ((1.3, -2.4, .3), (-1.2, -.3, -.2), (1.1, 3.0, .1), (-1.3, 3.2, .5)):
        b('steel', x, y, .55, 1.2, 1.4, .05, ry=-math.copysign(.55, x), rz=rz)
    for cx, cy, r, h in ((.2, -1.2, 1.15, .55), (-.3, 1.6, 1.25, .7), (.9, 3.4, .85, .45),
                         (-1.0, -3.2, .6, .3), (1.2, .4, .7, .4)):
        p.debris(cx, cy, r, h, n=13)
    for _ in range(5):
        p.block('ember', rng.uniform(-1.1, 1.1), rng.uniform(-2.5, 3.5), .2,
                rng.uniform(.18, .3), rng.uniform(.14, .26), .08, rz=rng.uniform(0, PI))
    for x, y, w, d in ((0, -.5, 3.2, 3.0), (.3, 2.6, 2.6, 2.4), (-2.3, 0, .8, 3.6), (2.3, -2.5, .8, 2.5)):
        b('soot', x, y, .132, w, d, .004, rz=rng.uniform(-.06, .06))


def loading_bay(p, root, suffix):
    b = p.block
    if p.s == RUINS:
        p.beam('safety', (.1, -4.6, .2), (1.7, -4.25, .35), .074, .184)
        return
    if p.s == INTACT:
        gate = Part('Loading_Shutter' + suffix, p.s, 2)
        gate.block('steel',0,-3.969,2.304,2.624,.093,.74)
        for i in range(10):
            gate.block('zinc',0,-4.025,1.98+i*.073,2.61,.031,.045)
        gate.block('trim',0,-3.979,1.929,2.638,.147,.057)
        gate.finish(root,(0,-3.97,2.674))
    else:
        # Shutter blown out of its guides: a torn coil box and slats strewn over the bay floor.
        b('steel',0,-3.969,2.38,2.624,.093,.56)
        b('soot',.4,-4.022,2.36,1.1,.012,.4)
        for i in range(9 if p.s == LIGHT else 12):
            x, y = p.rng.uniform(-1.0, 1.0), p.rng.uniform(-3.6, -1.2) - (i % 3)*.35
            b('zinc', x, y, .17, p.rng.uniform(.8, 1.9), .09, .03,
              rx=p.rng.uniform(-.15, .15), ry=p.rng.uniform(-.12, .12), rz=p.rng.uniform(-.6, .6))
        b('trim', -.3, -2.2, .17, 2.4, .15, .06, rz=.35)
    for x in (-1.1,-.32):
        b('trim',x,-4.088,3.165,.378,.211,.093)
        b('lamp',x,-4.088,3.111,.302,.165,.027)
    # Cantilevered I-beam with a traveling hoist.
    b('safety',1.385,-4.155,3.018,.134,.218,.74)
    sag = .12 if p.s == HEAVY else 0
    b('safety',.75,-4.216,3.399-sag/2,1.605,.074,.184,ry=-sag)
    for z in (3.294,3.496):
        b('safety',.75,-4.216,z-sag/2,1.658,.22,.044,ry=-sag)
    for i in range(6):
        b('safety',.012+i*.297,-4.255,3.395-sag*(1-i/5),.025,.115,.164)
    p.beam('safety',(1.385,-4.216,2.878),(.956,-4.216,3.292),.071,.082)
    if p.s == HEAVY:
        # Hoist dropped onto the apron.
        b('trim',.6,-4.55,.22,.292,.283,.153,rz=.5)
        b('safety',.85,-4.7,.24,.193,.109,.153,rx=1.2)
        return
    hoist = Part('Traveling_Hoist' + suffix, p.s, 3)
    hoist.block('trim',.422,-4.216,3.26,.292,.283,.153)
    for x in (.373,.471):
        hoist.rod('trim',(x,-4.216,3.2),(x,-4.216,2.697),.012,6)
    hoist.block('safety',.422,-4.216,2.646,.193,.109,.153)
    hoist.tube('trim',[(.422,-4.216,2.58),(.422,-4.216,2.49),(.367,-4.216,2.412),
                       (.443,-4.216,2.369),(.509,-4.216,2.438)],.021,res=3)
    hoist.finish(root,(.422,-4.216,3.3))


def fans(p, root, suffix):
    if p.s == RUINS:
        p.drum('char', 1.3, -2.9, .35, .349, .108)
        p.block('trim', 1.6, -2.6, .3, .7, .7, .3, rx=.4, rz=.3)
        return
    for i, y in enumerate((-2.62,.36,3.34),1):
        x = 1.371
        if p.s == HEAVY and i == 2:
            continue
        p.prism_xz('trim',[(x-.39,3.53),(x+.39,3.19),(x+.39,3.568),(x-.39,3.568)],y-.39,y+.39)
        p.drum('zinc',x,y,3.613,.349,.108)
        p.drum('shadow',x,y,3.672,.321,.014)
        fan = Part(f'Extractor_{i}{suffix}', p.s, 10+i)
        for j in range(7):
            if p.s == HEAVY and j % 3 == 1:
                continue
            a = j*math.tau/7
            fan.block('steel',x+.185*math.cos(a),y+.185*math.sin(a),3.699,
                      .223,.087,.022,rx=.147,rz=a+.226)
        fan.drum('zinc',x,y,3.721,.084,.064,sides=12)
        fan.finish(root,(x,y,3.69))


def stack(p, x, y, cut=None):
    """Tapered chimney; cut = height it was snapped off at (None: intact)."""
    levels = [(2.41,.364),(3.38,.339),(4.48,.311),(5.42,.284),(5.82,.272),(6.35,.251)]
    p.drum('rust',x,y,1.889,.452,1.056,.364) if cut is None or cut > 2.41 else None
    for j, ((a,r),(z,t)) in enumerate(zip(levels,levels[1:])):
        if cut is not None and a >= cut:
            break
        mat = 'ivory' if j in (1,3) else 'rust'
        if cut is not None and z > cut:
            rc = r + (t-r)*(cut-a)/(z-a)
            p.drum(mat,x,y,(a+cut)/2,r,cut-a,rc)
            p.stump(mat, x, y, cut-.02, rc-.02, .02, teeth=10)
            p.drum('shadow', x, y, cut-.01, rc-.05, .012)
        else:
            p.drum(mat,x,y,(a+z)/2,r,z-a,t)
        p.drum('trim',x,y,a,r+.016,.046)
    for h in (2.93,3.962,4.977,6.069):
        if cut is None or h < cut:
            p.drum('trim',x,y,h,.369-.029*(h-2.41),.018)
    if cut is not None:
        return
    p.drum('shadow',x,y,6.363,.251,.029)
    p.cyl('rust',.254,.157,T((x,y,6.425)),caps=False)
    p.cyl('trim',.27,.071,T((x,y,6.49)),caps=False)
    p.cyl('shadow',.24,.148,T((x,y,6.443)),caps=False)


def gallery(p, x, y):
    """Ring platform with its railing halfway up a stack."""
    p.drum('steel',x,y,4.515,.536,.069)
    for j in range(12):
        a = j*PI/6
        u, v = math.cos(a),math.sin(a)
        p.rod('safety',(x+.503*u,y+.503*v,4.544),(x+.503*u,y+.503*v,4.894),.014,6)
        if j%3 == 0:
            p.beam('trim',(x+.3*u,y+.3*v,4.198),(x+.484*u,y+.484*v,4.486),.033,.034)
    for h in (4.711,4.896):
        p.tube('safety',[(x+.503*math.cos(j*PI/6),y+.503*math.sin(j*PI/6),h)
                         for j in range(12)],.013,closed=True,bezier=False)


def chimneys(p):
    x = -2.438
    s = p.s
    for y in (-1.922,1.948):
        p.block('slab',x,y,.723,1.026,1.403,1.18)
        p.block('trim',x,y,1.341,1.044,1.422,.077)
        if s == RUINS:
            h = 2.3 if y < 0 else 1.55
            p.drum('rust',x,y,1.38+(h-1.38)/2,.452,h-1.38,.452-.09*(h-1.38))
            p.stump('rust', x, y, h-.02, .452-.09*(h-1.38)-.02, .02, teeth=11)
            p.drum('shadow', x, y, h-.01, .3, .012)
            p.block('soot', x+.53, y, 1.0, .012, 1.0, .9)
            continue
        snapped = s == HEAVY and y > 0
        stack(p, x, y, cut=3.62 if snapped else None)
        if not snapped:
            gallery(p, x, y)
        ladder_top = 3.5 if snapped else 4.87
        for dx in (-.092,.092):
            p.rod('safety',(x+dx,y-.479,1.36),(x+dx,y-.479,ladder_top),.014,6)
        for j in range(21):
            if 1.461+j*.152 > ladder_top:
                break
            p.rod('safety',(x-.092,y-.479,1.461+j*.152),(x+.092,y-.479,1.461+j*.152),.01,6)
        p.rod('rust',(x,y,2.74),(-1.875,y,2.74),.177,16)
        p.block('trim',x,y-.709,.727,.72,.042,.701)
        for i in range(7):
            p.block('steel',x,y-.748,.444+i*.093,.681,.074,.037)
        if s >= LIGHT:
            p.drum('soot', x, y, 6.2 if not snapped else 3.45, .278 if not snapped else .345, .3)
    if s == HEAVY:
        # The snapped-off top course lies beside the stack bases.
        p.rod('rust', (-2.62, .85, .98), (-2.25, -.95, .9), .3, 16)
        p.debris(-2.35, 2.7, .35, .2, z0=.13, n=6, mats=('rust', 'ivory', 'rubble'))
    for x2 in (-2.613,-2.29):
        if s == RUINS and x2 > -2.4:
            p.rod('rust',(x2,-1.22,.689),(x2,-.1,.689),.112,12)
            p.rod('rust',(x2,-.1,.689),(x2+.15,.6,.2),.112,12)
            continue
        p.rod('rust',(x2,-1.22,.689),(x2,1.249,.689),.112,12)
        for y in (-.974,0,.974):
            p.rod('steel',(x2,y-.04,.689),(x2,y+.04,.689),.135,12)
    if s == RUINS:
        p.rod('rust', (-2.6, .2, .45), (-1.4, 1.2, .3), .34, 16)
        p.rod('ivory', (-1.3, -2.9, .35), (-.6, -2.2, .3), .3, 16)


def vessel(p, x, y, tilt=0):
    """Pressure vessel with its flanges, side nozzle and top outlet; tilt leans it toward +Y."""
    def at(z, dy=0):
        return x, y + dy + (z-.53)*math.sin(tilt), .53 + (z-.53)*math.cos(tilt)

    def drum(mat, z, r, h, top=None):
        cx, cy, cz = at(z)
        p.cyl(mat, r, h, T((cx, cy, cz), (-tilt, 0, 0)), 24, r2=top)

    drum('trim', .612, .427, .156)
    drum('ivory', 1.451, .366, 1.566)
    drum('ivory', 2.334, .367, .204, .135)
    for h in (.827,1.987):
        drum('rust', h, .372, .169)
    for h in (.701,1.406,2.223):
        drum('steel', h, .38, .043)
    if not tilt:
        p.rod('rust',(2.758,y,1.312),(2.865,y,1.312),.161,16)
        p.rod('steel',(2.863,y,1.312),(2.896,y,1.312),.125,16)
        p.tube('rust',[(x,y,2.418),(x,y,2.661),(x,y+.124,2.805),
                       (x,y+.343,2.805)],.083,res=3)
        p.drum('steel',x,y,2.512,.112,.062,sides=12)


def service_side(p):
    b = p.block
    s = p.s
    # Twin pressure vessels, manifold, pipe saddles and raised service walkway.
    x = 2.434
    b('slab',x,2.058,.334,1.027,4.43,.4)
    if s == RUINS:
        p.cyl('ivory', .366, 1.566, T((x, 2.1, .9), (PI/2, 0, .08)), 24)
        p.cyl('rust', .372, .169, T((x, 1.45, .9), (PI/2, 0, .08)), 24)
        p.stump('ivory', x, .902, .53, .366, .5, teeth=10)
        p.drum('trim',x,.902,.612,.427,.156)
        p.debris(2.15, -2.6, .55, .4, z0=.13, n=10)
        p.wall_x('burnt', 2.86, .1, -3.95, -1.2, .13, lambda y: .65 + .25*math.sin(y*5), amp=.2)
        p.wall_y('burnt', -3.998, .045, 1.9, 2.85, .13, lambda u: .9, amp=.25)
        p.rail((2.922,-.117,.537),(2.922,1.6,.537))
        return
    for y in (.902,2.994):
        vessel(p, x, y, tilt=.26 if s == HEAVY and y > 2 else 0)
    if s == HEAVY:
        p.rod('rust',(x,.998,2.805),(x,2.1,2.805),.101,16)
        p.rod('rust',(x,2.1,2.805),(x+.1,2.5,2.2),.101,16)
        p.rod('rust',(x,3.6,.6),(x+.3,4.3,.35),.101,16)
    else:
        p.rod('rust',(x,.998,2.805),(x,4.129,2.805),.101,16)
        for y in (1.41,2.19,3.62):
            p.rod('trim',(x,y-.044,2.805),(x,y+.044,2.805),.122,12)
            b('steel',2.188,y,2.679,.603,.083,.057)
        p.tube('rust',[(x,4.084,2.805),(x,4.32,2.805),(2.316,4.485,2.805),(1.894,4.485,2.805)],.1,res=3)
    p.rail((2.922,-.117,.537),(2.922,4.207,.537))
    for y in (-.117,4.207):
        p.rail((2.922,y,.537),(2.043,y,.537))

    # Projecting dispatch office with continuous corner windows.
    b('oxide',2.337,-2.572,.735,.936,2.833,1.206)
    b('frame',2.395,-2.572,1.35,1.121,3.033,.175)
    b('trim',2.396,-2.572,1.831,1.037,2.931,.813)
    for i in range(7):
        y = -3.813+i*.412
        b('lit' if i in (1,2,5) else 'glass',2.921,y,1.812,.023,.368,.524)
        b('steel',2.937,y,1.964,.014,.368,.019)
    for i in range(3):
        b('lit',2.084+i*.312,-4.046,1.812,.275,.025,.524)
    b('frame',2.392,-2.572,2.24,1.142,3.056,.149)
    b('steel',2.388,-2.572,2.326,1.096,3.033,.035)
    b('trim',2.36,-3.998,.635,.494,.045,1.02)
    b('steel',2.36,-4.031,.615,.427,.026,.953)
    b('glass',2.36,-4.056,.826,.323,.03,.275)
    b('safety',2.49,-4.082,.55,.069,.028,.023)
    b('lamp',2.36,-4.068,1.18,.276,.079,.044)
    b('slab',2.36,-4.127,.192,.66,.28,.124)
    for z in (.282,1.07):
        p.rod('steel',(2.846,-3.774,z),(2.846,-1.357,z),.028,8)
    for y in (-3.57,-2.914):
        b('trim',2.845,y,.738,.094,.533,.436)
        for i in range(6):
            b('zinc',2.903,y,.591+i*.054,.042,.451,.02)
    p.rail((2.883,-3.999,2.34),(2.883,-1.128,2.34))
    for y in (-3.999,-1.128):
        p.rail((1.986,y,2.34),(2.883,y,2.34))
    if s == HEAVY:
        # Rooftop unit blown off its curb.
        b('zinc',2.4,-1.65,2.55,.632,.834,.4,rx=.3,rz=.35)
        p.scorch(2.95, -2.9, 1.8, 1.4, .7)
        p.scorch(2.36, -4.08, 1.5, .9, .8, axis='y', side=-1)
    else:
        b('zinc',2.369,-1.889,2.543,.632,.834,.4)
        for j in range(5):
            b('trim',2.692,-1.889,2.412+j*.061,.019,.67,.034)
    for y in (-3.717,-2.579,-1.444):
        p.beam('steel',(2.795,y,.887),(2.93,y,1.288),.062,.066)


def build_state(s, name, suffix):
    root = kit.empty(name,(0,0,0))
    hall = Part('Factory_Hall' + suffix, s, 1)
    workshop(hall)
    loading_bay(hall,root,suffix)
    fans(hall,root,suffix)
    chimneys(hall)
    service_side(hall)
    hall.finish(root)
    return root


def check_footprint(root):
    bpy.context.view_layer.update()
    points = [ob.matrix_world @ v.co for ob in root.children_recursive if ob.type == 'MESH' for v in ob.data.vertices]
    for axis, limit in enumerate((3,5)):
        extreme = max(points, key=lambda p: abs(p[axis]))
        if abs(extreme[axis]) > limit:
            raise ValueError(f'{root.name} exceeds its 3 x 5 cell footprint at {extreme}')
    print(root.name, 'bounds:', [(round(min(p[i] for p in points),3),round(max(p[i] for p in points),3)) for i in range(3)])


def build():
    out = Path(kit.out_dir()).resolve()
    if out != HERE:
        raise ValueError(f'Expected output directory {HERE}')
    scene = kit.reset_scene('Iron Factory')
    materials()
    roots = [build_state(*state) for state in STATES]
    for root in roots:
        check_footprint(root)
    bpy.ops.export_scene.gltf(filepath=str(GLB), export_format='GLB', export_apply=True,
                              export_yup=True, **GLTF_AO_EXPORT_OPTIONS)
    # Preview: the four states side by side, intact at the front.
    for i, root in enumerate(roots):
        root.location = (i*7.5, i*-1.2, 0)
    cameras = kit.setup_stage(scene, {'Factory': ((11+11.25,-16-1.8,11.4),(11.25,-1.8,2.39),50)})
    scene.camera = cameras['Factory']
    scene.camera.data.type = 'ORTHO'
    scene.camera.data.ortho_scale = 30
    scene.render.resolution_x, scene.render.resolution_y = 2400, 1200
    scene.cycles.samples = 12
    scene.view_settings.exposure = .65
    scene.render.filepath = str(out / 'render_iron_factory.png')
    bpy.ops.wm.save_as_mainfile(filepath=str(out / 'iron_factory.blend'))
    bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    build()
