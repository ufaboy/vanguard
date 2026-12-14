"""Iron Factory. Run Blender in background with -- <absolute assets/blender/iron_factory>.
Local X is the three-cell frontage, Y is the five-cell depth. The gate faces glTF +Z.
"""
import math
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
    for key in ('rust','ivory','steel'):
        for node in kit.MATS[key].node_tree.nodes:
            if node.type == 'TEX_IMAGE' and node.image.colorspace_settings.name == 'sRGB':
                node.image = texture


class Part(kit.Group):
    def block(self, mat, x, y, z, w, d, h, rx=0, ry=0, rz=0):
        self.box(mat, (w, d, h), T((x, y, z), (rx, ry, rz)))

    def drum(self, mat, x, y, z, r, h, top=None, sides=24):
        self.cyl(mat, r, h, T((x, y, z)), sides, r2=top)

    def rail(self, start, end, height=.31):
        a, b = Vector(start), Vector(end)
        n = math.ceil((b-a).length / .62)
        for i in range(n+1):
            p = a.lerp(b, i/n)
            self.rod('safety', p, p+Vector((0,0,height)), .016, 6)
        for z in (height*.48, height):
            v = Vector((0,0,z))
            self.rod('safety', a+v, b+v, .015, 6)

    def finish(self, root, origin=None):
        self.bm.normal_update()
        apply_uvs(self.bm, [kit.MATS[m] for m in self.mats])
        obj = self.build(root, bevel=0, origin=origin)
        bake_vertex_ao(obj.data, samples=20, distance=.64, strength=.69, ground=origin is None)
        return obj


def workshop(p):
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
    # Portal frames and an open, lined hall.
    for side in (-1,1):
        x = side*1.84
        b('oxide',x,.39,1.645,.125,8.58,2.98)
        b('slab',x,.39,.437,.216,8.625,.613)
        b('trim',x,.39,2.65,.16,8.63,.74)
        for i in range(16):
            y = -3.63+i*.535
            b('glass',x+side*.087,y,2.658,.027,.484,.596)
            b('steel',x+side*.106,y,2.654,.024,.5,.027)
        for i in range(9):
            y = -3.86+i*1.06
            b('frame',x,y,1.66,.235,.126,3.06)
            b('steel',side*1.73,y,2.087,.152,.152,.126)
            b('trim',side*1.696,y,1.38,.068,.112,2.36)
            if i < 8:
                b('steel',side*1.7,y+.53,2.18,.121,1.06,.089)
        b('trim',side*1.955,.39,3.14,.105,8.79,.114)
        for y in (-3.71,4.42):
            p.rod('zinc',(side*1.974,y,.25),(side*1.974,y,3.13),.037,10)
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
        for j in range(5):
            b('lit',side*1.767,-3.28+j*1.33,1.655,.041,.866,.289)
        for i in range(6):
            b('trim',side*1.695,-3.275+i*1.33,1.231,.19,.197,.094)
        p.rod('safety',(side*1.608,-3.34,1.277),(side*1.608,3.43,1.277),.034,8)
        for y in (-4.354,-3.26,-1.45):
            p.drum('safety',side*1.435,y,.366,.051,.472,sides=10)
            p.drum('trim',side*1.435,y,.476,.053,.081,sides=10)
    b('oxide',0,4.61,1.61,3.6,.131,2.95)
    b('steel',0,4.53,1.22,2.81,.086,2.17)
    b('frame',0,-3.942,2.796,3.65,.285,.245)
    b('trim',0,-4.107,2.678,2.93,.153,.108)
    for j in range(5):
        b('trim',0,-3.999,3.607+j*.05,.611-j*.056,.052,.032)
    for y in (-3.91,4.61):
        p.prism_xz('oxide',[(-1.88,2.904),(1.88,2.904),(1.88,3.18),(0,4.01),(-1.88,3.18)],y-.074,y+.074)
        for side in (-1,1):
            p.beam('frame',(0,y,4.032),(side*1.986,y,3.159),.176,.215)
    for y in (-3.35,-1.25,.85,2.95):
        b('steel',0,y,2.953,3.65,.135,.152)
        b('lamp',0,y,2.864,1.28,.085,.034)
    # Standing seam roof, skylight bands and a vented ridge.
    slope = math.atan(.44)
    for side in (-1,1):
        b('steel',side*.986,.365,3.536,2.174,8.811,.102,ry=side*slope)
        b('trim',side*.57,.365,3.777,.682,8.531,.093,ry=side*slope)
        for j in range(16):
            y = -3.61+j*.53
            b('glass',side*.57,y,3.833,.568,.482,.043,ry=side*slope)
            b('trim',side*.985,y-.254,3.596,2.17,.026,.032,ry=side*slope)
        b('zinc',side*.261,.36,3.984,.049,8.593,.045)
        b('zinc',side*.88,.36,3.704,.049,8.593,.045)
    b('trim',0,.365,4.023,.316,8.78,.092)
    b('zinc',0,.365,4.08,.363,8.8,.037)


def loading_bay(p, root):
    b = p.block
    gate = Part('Loading_Shutter')
    gate.block('steel',0,-3.969,2.304,2.624,.093,.74)
    for i in range(10):
        gate.block('zinc',0,-4.025,1.98+i*.073,2.61,.031,.045)
    gate.block('trim',0,-3.979,1.929,2.638,.147,.057)
    gate.finish(root,(0,-3.97,2.674))
    for x in (-1.1,-.32):
        b('trim',x,-4.088,3.165,.378,.211,.093)
        b('lamp',x,-4.088,3.111,.302,.165,.027)
    # Cantilevered I-beam with a traveling hoist.
    b('safety',1.385,-4.155,3.018,.134,.218,.74)
    b('safety',.75,-4.216,3.399,1.605,.074,.184)
    for z in (3.294,3.496):
        b('safety',.75,-4.216,z,1.658,.22,.044)
    for i in range(6):
        b('safety',.012+i*.297,-4.255,3.395,.025,.115,.164)
    p.beam('safety',(1.385,-4.216,2.878),(.956,-4.216,3.292),.071,.082)
    hoist = Part('Traveling_Hoist')
    hoist.block('trim',.422,-4.216,3.26,.292,.283,.153)
    for x in (.373,.471):
        hoist.rod('trim',(x,-4.216,3.2),(x,-4.216,2.697),.012,6)
    hoist.block('safety',.422,-4.216,2.646,.193,.109,.153)
    hoist.tube('trim',[(.422,-4.216,2.58),(.422,-4.216,2.49),(.367,-4.216,2.412),
                       (.443,-4.216,2.369),(.509,-4.216,2.438)],.021,res=3)
    hoist.finish(root,(.422,-4.216,3.3))


def fans(p, root):
    for i, y in enumerate((-2.62,.36,3.34),1):
        x = 1.371
        p.prism_xz('trim',[(x-.39,3.53),(x+.39,3.19),(x+.39,3.568),(x-.39,3.568)],y-.39,y+.39)
        p.drum('zinc',x,y,3.613,.349,.108)
        p.drum('shadow',x,y,3.672,.321,.014)
        fan = Part(f'Extractor_{i}')
        for j in range(7):
            a = j*math.tau/7
            fan.block('steel',x+.185*math.cos(a),y+.185*math.sin(a),3.699,
                      .223,.087,.022,rx=.147,rz=a+.226)
        fan.drum('zinc',x,y,3.721,.084,.064,sides=12)
        fan.finish(root,(x,y,3.69))

def chimneys(p):
    x = -2.438
    for y in (-1.922,1.948):
        p.block('slab',x,y,.723,1.026,1.403,1.18)
        p.block('trim',x,y,1.341,1.044,1.422,.077)
        p.drum('rust',x,y,1.889,.452,1.056,.364)
        # Hollow stack lip, tapered courses and flanged joints.
        levels = [(2.41,.364),(3.38,.339),(4.48,.311),(5.42,.284),(5.82,.272),(6.35,.251)]
        for j, ((a,r),(z,t)) in enumerate(zip(levels,levels[1:])):
            p.drum('ivory' if j in (1,3) else 'rust',x,y,(a+z)/2,r,z-a,t)
            p.drum('trim',x,y,a,r+.016,.046)
        for h in (2.93,3.962,4.977,6.069):
            p.drum('trim',x,y,h,.369-.029*(h-2.41),.018)
        p.drum('shadow',x,y,6.363,.251,.029)
        p.cyl('rust',.254,.157,T((x,y,6.425)),caps=False)
        p.cyl('trim',.27,.071,T((x,y,6.49)),caps=False)
        p.cyl('shadow',.24,.148,T((x,y,6.443)),caps=False)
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
        for dx in (-.092,.092):
            p.rod('safety',(x+dx,y-.479,1.36),(x+dx,y-.479,4.87),.014,6)
        for j in range(21):
            p.rod('safety',(x-.092,y-.479,1.461+j*.152),(x+.092,y-.479,1.461+j*.152),.01,6)
        p.rod('rust',(x,y,2.74),(-1.875,y,2.74),.177,16)
        p.block('trim',x,y-.709,.727,.72,.042,.701)
        for i in range(7):
            p.block('steel',x,y-.748,.444+i*.093,.681,.074,.037)
    for x in (-2.613,-2.29):
        p.rod('rust',(x,-1.22,.689),(x,1.249,.689),.112,12)
        for y in (-.974,0,.974):
            p.rod('steel',(x,y-.04,.689),(x,y+.04,.689),.135,12)


def service_side(p):
    b = p.block
    # Twin pressure vessels, manifold, pipe saddles and raised service walkway.
    x = 2.434
    b('slab',x,2.058,.334,1.027,4.43,.4)
    for y in (.902,2.994):
        p.drum('trim',x,y,.612,.427,.156)
        p.drum('ivory',x,y,1.451,.366,1.566)
        p.drum('ivory',x,y,2.334,.367,.204,.135)
        for h in (.827,1.987):
            p.drum('rust',x,y,h,.372,.169)
        for h in (.701,1.406,2.223):
            p.drum('steel',x,y,h,.38,.043)
        p.rod('rust',(2.758,y,1.312),(2.865,y,1.312),.161,16)
        p.rod('steel',(2.863,y,1.312),(2.896,y,1.312),.125,16)
        p.tube('rust',[(x,y,2.418),(x,y,2.661),(x,y+.124,2.805),
                       (x,y+.343,2.805)],.083,res=3)
        p.drum('steel',x,y,2.512,.112,.062,sides=12)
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
    b('zinc',2.369,-1.889,2.543,.632,.834,.4)
    for j in range(5):
        b('trim',2.692,-1.889,2.412+j*.061,.019,.67,.034)
    for y in (-3.717,-2.579,-1.444):
        p.beam('steel',(2.795,y,.887),(2.93,y,1.288),.062,.066)


def build():
    out = Path(kit.out_dir()).resolve()
    if out != HERE:
        raise ValueError(f'Expected output directory {HERE}')
    scene = kit.reset_scene('Iron Factory')
    materials()
    root = kit.empty('IRON_FACTORY',(0,0,0))
    hall = Part('Factory_Hall')
    workshop(hall)
    loading_bay(hall,root)
    fans(hall,root)
    chimneys(hall)
    service_side(hall)
    hall.finish(root)
    bpy.context.view_layer.update()
    points = [ob.matrix_world @ v.co for ob in kit.TANK_COL.objects if ob.type == 'MESH' for v in ob.data.vertices]
    for axis, limit in enumerate((3,5)):
        extreme = max(points, key=lambda p: abs(p[axis]))
        if abs(extreme[axis]) > limit:
            raise ValueError(f'Factory exceeds its 3 x 5 cell footprint at {extreme}')
    print('Factory bounds:', [(min(p[i] for p in points),max(p[i] for p in points)) for i in range(3)])
    bpy.ops.export_scene.gltf(filepath=str(GLB), export_format='GLB', export_apply=True,
                              export_yup=True, **GLTF_AO_EXPORT_OPTIONS)
    cameras = kit.setup_stage(scene, {'Factory': ((11,-16,11.4),(0,0,2.39),50)})
    scene.camera = cameras['Factory']
    scene.camera.data.type = 'ORTHO'
    scene.camera.data.ortho_scale = 12.45
    scene.render.resolution_x = scene.render.resolution_y = 1200
    scene.cycles.samples = 12
    scene.view_settings.exposure = .65
    scene.render.filepath = str(out / 'render_iron_factory.png')
    bpy.ops.wm.save_as_mainfile(filepath=str(out / 'iron_factory.blend'))
    bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    build()
