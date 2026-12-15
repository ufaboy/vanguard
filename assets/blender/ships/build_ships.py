"""Editable ship studies in metres. Run Blender in background with -- <absolute ships directory> [game|compare|barge|corvette] [view]."""
import bpy
import sys
import math
from pathlib import Path
from math import pi, sin, cos, ceil
from mathutils import Vector

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'common'))
from vertex_ao import bake_vertex_ao  # noqa: E402

args = sys.argv[sys.argv.index('--')+1:]
game = args[1:2] == ['game']
out = Path(args[0])
if not out.is_absolute() or out.resolve() != Path(__file__).resolve().parent:
    raise ValueError("Pass the absolute assets/blender/ships directory")
scene = bpy.context.scene
scene.render.engine = 'CYCLES'
scene.cycles.samples = 8
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 3
scene.render.resolution_percentage = 100
scene.render.resolution_x = 1500
scene.render.resolution_y = 940
scene.render.use_persistent_data = True
scene.view_settings.look = 'AgX - Medium High Contrast'
bpy.context.preferences.filepaths.save_version = 0
scene.world.use_nodes = True
scene.world.node_tree.nodes.get('Background').inputs[0].default_value = (.58,.75,1,1)
scene.world.node_tree.nodes.get('Background').inputs[1].default_value = .72

def paint(name, color, metal=.2, rough=.46, grain=0):
    m = bpy.data.materials.new(name)
    m.use_nodes = True
    nodes, link = m.node_tree.nodes, m.node_tree.links.new
    shader = nodes.get('Principled BSDF')
    rgb = tuple((v/255)**2.2 for v in bytes.fromhex(color))
    m.diffuse_color = shader.inputs[0].default_value = (*rgb,1)
    shader.inputs['Metallic'].default_value = metal
    shader.inputs['Roughness'].default_value = rough
    if grain:
        tex = nodes.new('ShaderNodeTexCoord')
        noise = nodes.new('ShaderNodeTexNoise')
        noise.inputs['Scale'].default_value = grain
        noise.inputs['Detail'].default_value = 5
        link(tex.outputs['Object'],noise.inputs[0])
        ramp = nodes.new('ShaderNodeValToRGB')
        for el, pos, k in zip(ramp.color_ramp.elements,[.25,.75],([.78,1.16] if name in ('Haze grey','Non-slip') else [.44,1.35])):
            el.position = pos
            el.color = (*(c*k for c in rgb),1)
        link(noise.outputs[0],ramp.inputs[0])
        link(ramp.outputs[0],shader.inputs[0])
        bump = nodes.new('ShaderNodeBump')
        bump.inputs['Strength'].default_value = .58 if name=='Sea' else .23
        bump.inputs['Distance'].default_value = .32 if name=='Sea' else .032
        link(noise.outputs[0],bump.inputs['Height'])
        link(bump.outputs[0],shader.inputs['Normal'])
    return m

# Service-worn paint: in-service hulls read darker and greyer than factory swatches.
sea = paint('Sea','175364',.26,.24,.76)
# Navy: hull and superstructure share one matte haze grey.
grey = paint('Haze grey','7f878b',grain=.55)
light = paint('Pale grey','7f878b')
white = paint('Marking white','c9c8bf')
deck = paint('Non-slip','3d454b',grain=1.3)
# Barge: grimy merchant colours.
cream = paint('Ivory','bdb59f')
blue = paint('Marine blue','26343a',grain=.65)
teal = paint('Deck green','4f6460',grain=.7)
wood = paint('Weathered steel','6e5642',grain=1.6)
dark = paint('Graphite','2b3034')
steel = paint('Galvanized','6f777b',.72,.32)
black = paint('Rubber','161b20',0,.68)
glass = paint('Smoked glass','123242',.53,.12)
rust = paint('Oxide','7e3a24',grain=1.2)
yellow = paint('Safety yellow','c99a3a')
orange = paint('Rescue','d4562a')
red = paint('Port','c72216')
green = paint('Starboard','22d896')
sides = [-1,1]

def group(name):
    global collection
    collection = bpy.data.collections.new(name)
    scene.collection.children.link(collection)

def mesh(name, verts, faces, mat, bevel=0):
    data = bpy.data.meshes.new(name)
    data.from_pydata(verts,[],faces)
    data.materials.append(mat)
    obj = bpy.data.objects.new(name,data)
    collection.objects.link(obj)
    if bevel:
        mod = obj.modifiers.new('Painted edges','BEVEL')
        mod.width, mod.segments, mod.harden_normals = bevel,3,True
        obj.modifiers.new('Normals','WEIGHTED_NORMAL')
    return obj

def loft(name, rings, mat, bevel=0):
    n = len(rings[0])
    end = (len(rings)-1)*n
    faces = [tuple(reversed(range(n))),tuple(range(end,end+n))]
    for j in range(0,end,n):
        for i in range(n):
            a,b = j+i,j+(i+1)%n
            faces.append((a,b,b+n,a+n))
    return mesh(name,sum(rings,[]),faces,mat,bevel)

def block(x,y,z,l,w,h,m,b=.045,top=1,shift=0,cut=.08):
    rings = []
    for s in (0,1):
        a,d = l/2*(top if s else 1),w/2*(top if s else 1)
        if game and cut < .2:
            rings.append([(x+u+s*shift,y+v,z+s*h) for u,v in [(-a,-d),(a,-d),(a,d),(-a,d)]])
            continue
        c = min(a,d)*cut
        rings.append([(x+u+s*shift,y+v,z+s*h) for u,v in
                      [(-a+c,-d),(a-c,-d),(a,-d+c),(a,d-c),(a-c,d),(-a+c,d),(-a,d-c),(-a,-d+c)]])
    return loft('Plate',rings,m,b)

def rod(a,b,r,m,r2=None,n=12):
    if game:
        n = 4 if r < .15 else 6 if r < .65 else 10
    v = (Vector(b)-Vector(a)).normalized()
    u = v.orthogonal().normalized()
    w = v.cross(u)
    rings = [[Vector(p)+rad*(u*cos(i*2*pi/n)+w*sin(i*2*pi/n)) for i in range(n)]
             for p,rad in [(a,r),(b,r if r2 is None else r2)]]
    obj = loft('Tube',rings,m)
    for f in list(obj.data.polygons)[2:]:
        f.use_smooth = True
    return obj

def post(x,y,z,h,r,m,r2=None,n=16):
    return rod((x,y,z),(x,y,z+h),r,m,r2,n)

def ring(x,y,z,r,t,m,vertical=False):
    verts, faces = [],[]
    steps, tube = (20 if r > 2 else 8, 4) if game else (40, 10)
    total = steps*tube
    for i in range(steps):
        a = i*2*pi/steps
        for j in range(tube):
            b = j*2*pi/tube
            q = r+t*cos(b)
            u,v = q*sin(a),t*sin(b)
            verts.append((x+q*cos(a),y+(-v if vertical else u),z+(u if vertical else v)))
            k,l = i*tube+j,i*tube+(j+1)%tube
            faces.append((k,(k+tube)%total,(l+tube)%total,l))
    for f in mesh('Ring',verts,faces,m).data.polygons:
        f.use_smooth = True

def rail(a,b,m=light,h=1):
    v = Vector(b)-Vector(a)
    count = ceil(v.length/(4 if game else 1.85))
    for i in range(count+1):
        p = Vector(a)+v*i/count
        post(*p,h,.041,m)
    for t in ([1] if game else [.48,1]):
        d = Vector((0,0,t*h))
        rod(Vector(a)+d,Vector(b)+d,.034,m)

def letters(label,x,y,z,size,m,side=0):
    font = bpy.data.curves.new('Stencil','FONT')
    font.body, font.size, font.align_x, font.align_y = label,size,'CENTER','CENTER'
    font.extrude = .009
    obj = bpy.data.objects.new(label,font)
    collection.objects.link(obj)
    obj.location = x,y,z
    obj.rotation_euler = (pi/2 if side else 0,0,pi if side==1 else 0)
    font.materials.append(m)

    return obj

def hull(stations,levels):
    def outline(scale,dx,dz):
        return [(x*scale+dx,s*w*scale,z+dz) for s in sides for x,w,z in stations[:: -s]]
    for a,b in zip(levels,levels[1:]):
        loft('Shell',[outline(*a[:3]),outline(*b[:3])],b[3],.025)

def vents(x,y,z,length,height):
    block(x,y,z,length,.14,height,dark)
    if game:
        return
    for j in range(1,7):
        block(x,y,z+j*height/7,length,.21,.045,steel,0)

def dome(x,y,z,r,m=white):
    rings = []
    lat, lon = (4,8) if game else (10,32)
    for j in range(lat):
        a = j*pi/(2*lat-1.8)
        rings.append([(x+r*cos(a)*cos(i*2*pi/lon),y+r*cos(a)*sin(i*2*pi/lon),z+r*sin(a)) for i in range(lon)])
    loft('Dome',rings,m)
    post(x,y,z-r*.78,r*.79,r,m,n=32)

def buoy(x,y,z,m=white):
    ring(x,y,z,.44,.108,orange,True)
    for i in sides:
        block(x+i*.44,y,z-.09,.23,.23,.18,m)
        block(x,y,z+i*.44-.11,.18,.23,.22,m)

def barge():
    group('Pontoon')
    hull([(-33,8,3),(-32,10,3),(-30,11,3),(27,11,3),(30,10.55,3),(33,9,3),(34,7,3)],
         [(.89,-2,-5,None),(.98,-.5,-2.5,rust),(1,0,-2.1,rust),(1,0,-.42,blue),(1.004,0,-.17,black),(1,0,0,teal)])
    group('Clear cargo deck')
    block(3,0,3,50.5,18,.09,dark,cut=.01)
    for j in range(10):
        for k in range(6):
            block(-19.5+5*j,-7.4+2.96*k,3.09,4.97,2.93,.04,wood,.012,cut=.005)
    for s in sides:
        block(3,s*9,3.1,50.6,.16,.04,yellow,0)
        block(3+25.25*s,0,3.1,.16,18,.04,yellow,0)
        rail((-31,s*9.2,3),(-23,s*9.2,3),yellow)
        rail((32,s*8,3),(33,s*6,3),yellow)
    rail((33,-6,3),(33,6,3),yellow)
    letters('D 08',30.55,0,3.02,2.35,cream).rotation_euler.z = pi/2
    group('Aft deckhouse')
    block(-27.5,0,3,8,14,3.3,cream,.14)
    block(-27.5,0,3,8.1,14.1,.58,teal)
    block(-27.5,0,6.3,8.7,15,.32,teal)
    block(-26.4,0,6.62,5.4,10,2.9,cream,.1)
    block(-26.4,0,7.7,5.55,10.2,1.58,glass,.08,1.06)
    for i in range(-4,5):
        rod((-23.62,i*1.15,7.68),(-23.44,i*1.21,9.3),.082,cream)
    block(-26.4,0,9.29,6.5,11.6,.31,orange)
    block(-26.4,0,9.6,6,11,.12,cream)
    for s in sides:
        for i in range(5):
            rod((-28.8+i*1.2,s*5.1,7.7),(-28.8+i*1.2,s*5.42,9.32),.075,cream)
        rail((-31.55,s*7.24,6.62),(-23.4,s*7.24,6.62),yellow)
        vents(-28,s*7.04,4.35,3,1.42)
        buoy(-25.2,s*7.16,5,cream)
        block(-30.35,s*5.5,6.6,1.62,1.65,3.84,orange,.12,.85,-.45)
        for y in [5.12,5.88]:
            post(-30.8,s*y,10.44,.82,.33,black)
        dome(-26,s*3.5,10.36,.68,cream)
        for i in range(3):
            block(-23.48,s*(2.4+i*1.55),4.63,.15,1.06,1.03,glass)
    block(-23.44,0,3.1,.18,1.45,2.68,teal)
    rail((-23.32,-7.2,6.62),(-23.32,7.2,6.62),yellow)
    rail((-32.46,-7.9,3),(-32.46,7.9,3),yellow)
    rail((-31.66,-5,6.62),(-31.66,5,6.62),yellow)
    for i in range(-4,5):
        rod((-29.18,i*1.15,7.68),(-29.35,i*1.21,9.3),.082,cream)
    for i in [-3,-2,-1,1,2,3]:
        block(-31.51,i*1.83,4.63,.15,1.23,1.03,glass)
    block(-31.55,0,3.1,.18,1.34,2.68,teal)
    for s in sides:
        post(-27,s*2.32,13.16,.31,.14,red if s==1 else green)
        rod((-27,s*2.28,13),(-27,0,11.42),.066,cream)
        rod((-26.2,s*4.7,9.72),(-26.6,s*4.7,13.1),.04,dark)
    post(-27,0,9.7,5.8,.29,cream,.1)
    block(-27,0,13,.58,5,.16,cream)
    block(-27,0,15.41,.51,3.73,.32,dark)
    post(-25,0,9.7,3.8,.06,dark)

def corvette():
    group('Flared hull')
    stations = [(-41,5.3,4.1),(-39,6,4.1),(-30,6.55,4.1),(-18,6.8,4.1),
                (7,6.8,4.1),(15,6.65,4.1),(22,6.14,4.1),(28,5.16,4.1),
                (33,3.89,4.1),(38,2.15,4.1),(43,.09,4.1)]
    hull(stations,[(.84,-3,-7,None),(.946,-1.5,-4.36,rust),(.958,-1.2,-3.56,black),
                   (1,0,-.21,grey),(.998,0,0,deck)])
    for s in sides:
        for (x,w,z),(xx,ww,zz) in zip(stations,stations[1:]):
            if xx<=-18 or x>=15:
                rail((x,s*(w-.13),z),(xx,s*(ww-.13),zz),light,.91)
        for x in [-35,-32,-29,-26,-23]:
            y = 6.55 + (x+30)*(.061 if x < -30 else .021)
            rod((x,s*(y-.55),3.46),(x,s*y,3.46),.16,dark)
        for x in [17,18.4,19.8,21.2]:
            y = 6.65-(x-15)*.073
            rod((x,s*(y-.56),3.09),(x,s*(y-.07),3.09),.226,dark)
        for j,num in enumerate('207' if s<0 else '702'):
            x = 23+j*1.45
            obj = letters(num,x,s*(6.14-(x-22)*.16333-.237),2.46,1.92,white,s)
            obj.rotation_euler.z -= s*.162
            obj.rotation_euler.x += .176
    rail((-40.8,-5.16,4.1),(-40.8,5.16,4.1))
    for y in [-4,-2,2,4]:
        rod((-39,y,2.9),(-41,y,2.9),.29,dark)
    group('Flight deck')
    block(-30,0,4.1,18.2,11.3,.05,dark,.01,cut=.31)
    ring(-30,0,4.15,4.64,.081,white)
    for s in sides:
        block(-30,1.42*s,4.15,4.64,.4,.03,white,0)
        block(-30,5.32*s,4.15,15,.1,.03,yellow,0)
    block(-30,0,4.15,.44,2.44,.03,white,0)
    for x in [-40,-38,-36,-24,-22]:
        block(x,0,4.15,1.15,.14,.03,white,0)
    group('Hangar and exhausts')
    block(-12,0,4.1,16,12.8,5.43,grey,.12,.79,.4,.25)
    block(-11.6,0,9.53,12.7,10.16,.19,deck)
    block(-19.18,0,4.11,2,8.1,4.8,light)
    for j in range(19):
        block(-20.21,0,4.26+j*.227,.12,7.32,.201,deck,.01)
    for s in sides:
        for x in [-17,-15.45,-13.9]:
            block(x,s*5.92,6.26,1.13,.2,1.34,dark,.06)
            vents(x,s*6,6.26,1.12,1.3)
        rail((-20,s*6.46,4.11),(-4,s*6.46,4.11))
        buoy(-18.8,s*6.49,4.94)
        rail((-17,s*4.77,9.72),(-7,s*4.77,9.72))
        block(-9,s*2.54,9.72,5.6,3.8,3.65,grey,.09,.78,-1,.32)
        block(-10,s*2.54,13.37,4.39,3,.8,dark,.07,.93,-.23,.32)
        for x in [-11,-9.4]:
            post(x,s*2.54,14.16,.24,.71,black)
            ring(x,s*2.54,14.4,.7,.05,steel)
    for s in sides:
        block(-20.26,s*3.72,4.24,.14,.16,4.46,steel)
        block(-20.26,s*3.72,8.77,.18,.46,.16,red if s==1 else green)
    group('Salvo turret - cosmetic')
    post(-15.4,0,9.72,.54,2.53,grey,2.28,32)
    post(-15.4,0,10.26,.26,2.18,dark,n=32)
    pivot = bpy.data.objects.new('SalvoYaw',None)
    collection.objects.link(pivot)
    pivot.location = (-15.4,0,10.52)
    pivot.empty_display_type = 'CIRCLE'
    pivot.empty_display_size = 2.2
    post(0,0,0,.45,2.07,light,n=32).parent = pivot
    block(0,0,.43,4.08,3.16,1.66,deck,.12,.81,cut=.32).parent = pivot
    # A single solid prop with graphic circles on its face.
    parts = [
        block(0,0,-1.36,5.35,4.12,2.72,light,.11,cut=.2),
        block(0,-2.05,-1.25,5.12,.18,2.5,deck,.05),
        block(0,-1.38,-1.39,5.41,.28,2.78,dark,.04,cut=.35),
    ]
    for col in range(5):
        for row in sides:
            x,z = (col-2)*.98,row*.55
            parts.append(rod((x,-2.13,z),(x,-2.17,z),.42,black))
    for part in parts:
        part.parent = pivot
        part.location = (0,0,2.58)
        part.rotation_euler.x = -.57
    group('Bridge')
    block(5,0,4.1,20.7,13.46,4.15,grey,.11,.84,-.42,.34)
    block(4.58,0,8.25,17.49,11.35,.19,deck)
    block(5.2,0,8.44,13.4,10.56,2.91,light,.08,.86,-.4,.42)
    block(5.6,0,11.35,10.7,10.25,.28,dark)
    block(5.6,0,11.63,10.62,10.2,1.65,glass,.04,1.11,.16,.34)
    block(5.76,0,13.28,12.16,11.62,.29,light,.06,1,0,.34)
    block(5.76,0,13.57,11.62,11.12,.09,deck,.02,1,0,.34)
    for j in range(-3,4):
        rod((10.96,j*1.12,11.62),(11.72,j*1.24,13.31),.092,light)
    for s in sides:
        for j in range(7):
            rod((2.24+j*1.18,s*5.1,11.59),(2.02+j*1.31,s*5.67,13.3),.095,grey)
        rod((10.1,s*4.28,11.62),(10.78,s*4.76,13.3),.097,grey)
        block(7,s*5.52,10.82,5.5,2.08,.82,grey,.06,1.08)
        rail((4.4,s*6.45,11.64),(9.52,s*6.45,11.64))
        post(9.42,s*6.35,12.63,.24,.14,red if s==1 else green)
        rail((-3.42,s*5.42,8.44),(10,s*5.42,8.44))
        block(1,s*4.53,8.69,3.92,1.29,1.92,light)
        vents(1,s*5.18,9.03,3.67,1.35)
        for x in [3,5,7,9]:
            block(x,s*6.35,5.54,1.36,.22,.72,glass)
        for x in [-2,12]:
            buoy(x,s*6.44,5.39)
        for x in [1,3.6,6.2]:
            rod((x,s*4.43,13.65),(x+1.83,s*4.43,13.65),.39,white)
        post(8.5,s*3.35,13.66,.48,.58,grey)
        dome(8.5,s*3.35,14.65,.63)
    group('Integrated mast')
    block(2.6,0,13.66,6.92,6.9,6.76,grey,.1,.56,-1.02,.54)
    for s in sides:
        panel = block(2,s*2.85,16.65,3.32,.15,2.85,deck,.05)
        # Tilt each panel around its lower edge.
        for v in panel.data.vertices:
            v.co.y -= s*.225*(v.co.z-16.65)
        rod((1.8,s*2.3,17.55),(1.8,s*6.43,19.48),.11,grey)
        post(1.8,s*6.25,19.76,2.93,.068,black,.024)
        post(1.8,s*4.61,19.78,.78,.31,white)
    block(1.8,0,19.48,1.37,13.36,.32,light)
    block(1.58,0,20.42,4.23,4.22,1.52,dark,.09,.89,0,.5)
    post(1.58,0,21.94,1.11,1.47,light)
    block(1.58,0,23.05,1.43,6.38,1.18,grey,.12,.92)
    block(2.3,0,23.16,.11,5.97,.91,dark)
    post(-.83,0,18,8.91,.152,steel,.064)
    block(-.83,0,24.57,.19,3.7,.17,light)
    group('Foredeck')
    post(23,0,4.1,.53,3.08,grey,2.82,32)
    bow = bpy.data.objects.new('BowYaw',None)
    collection.objects.link(bow)
    bow.location = (23,0,4.63)
    fixed = set(collection.objects)
    post(23,0,4.63,.43,2.57,dark,n=32)
    block(23,0,5.06,5.67,4.7,2.95,light,.1,.64,-.74,.52)
    block(25.29,0,5.26,.64,1.18,1.98,dark)
    rod((25.5,0,6.25),(27,0,6.53),.47,grey,.34)
    rod((27,0,6.53),(32.35,0,7.53),.264,grey,.139)
    rod((32.35,0,7.53),(32.81,0,7.62),.165,dark)
    for part in set(collection.objects) - fixed:
        part.parent = bow
        part.location -= bow.location
    for s in sides:
        post(36.7,s,4.1,.65,.52,dark)
        post(36.7,s,4.75,.11,.59,light)
        rod((36.7,s,4.22),(40,s*.53,4.22),.095,black)
    post(41.5,0,4.1,3,.055,light)

def preview(name):
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj,do_unlink=True)
    for c in list(bpy.data.collections):
        bpy.data.collections.remove(c)
    is_barge = name=='barge'
    (barge if is_barge else corvette)()
    group('Studio')
    mesh('Water',[(-300,-300,0),(300,-300,0),(300,300,0),(-300,300,0)],[(0,1,2,3)],sea)
    sun = bpy.data.lights.new('Evening','SUN')
    sun.energy,sun.angle,sun.color = 4.2,.14,(1,.86,.68)
    lamp = bpy.data.objects.new('Sun',sun)
    collection.objects.link(lamp)
    lamp.rotation_euler = Vector((-.65,.38,-.82)).to_track_quat('-Z','Y').to_euler()
    cam = bpy.data.objects.new('Preview',bpy.data.cameras.new('Lens'))
    collection.objects.link(cam)
    scene.camera = cam
    cam.data.type='ORTHO'
    for view,offset in [('bow',(.69,-1,.69 if is_barge else .48)),('aft',(-.76,-1,.97))]:
        if len(args)>2 and view!=args[2]:
            continue
        if not is_barge:
            bpy.data.objects['SalvoYaw'].rotation_euler.z = .23 if view=='bow' else -1.18
        target = Vector((1,0,3.6 if is_barge else 6))
        cam.location = target+Vector(offset)*120
        cam.rotation_euler = (-Vector(offset)).to_track_quat('-Z','Y').to_euler()
        cam.data.ortho_scale = 81 if is_barge else 88
        scene.render.filepath = str(out/f'render_{name}_{view}.png')
        if view=='bow':
            bpy.ops.wm.save_as_mainfile(filepath=str(out/f'{name}.blend'))
        bpy.ops.render.render(write_still=True)

def export_game():
    # Keep the editable studies intact. Flatten only the game copy, by pivot.
    for obj in list(bpy.data.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    for c in list(bpy.data.collections):
        bpy.data.collections.remove(c)
    groups = {}
    for name, build in [('BARGE', barge), ('CORVETTE', corvette)]:
        build()
        bpy.context.view_layer.update()
        deps = bpy.context.evaluated_depsgraph_get()
        for obj in list(scene.objects):
            if obj.type not in {'MESH', 'FONT'}:
                continue
            pivot = obj.parent
            key = pivot.name if pivot else name
            verts, faces, colors, origin = groups.setdefault(
                key, ([], [], [], pivot.location.copy() if pivot else Vector()))
            # Omit bevels and weighted normals at game scale.
            data = obj.data if obj.type == 'MESH' else obj.evaluated_get(deps).to_mesh()
            start = len(verts)
            verts.extend(obj.matrix_world @ v.co - origin for v in data.vertices)
            faces.extend(tuple(start + i for i in p.vertices) for p in data.polygons)
            colors.extend([tuple(obj.data.materials[0].diffuse_color)] * len(data.vertices))
            if obj.type == 'FONT':
                obj.evaluated_get(deps).to_mesh_clear()
        for obj in list(scene.objects):
            bpy.data.objects.remove(obj, do_unlink=True)
    group('Ships')
    mat = bpy.data.materials.new('Marine paint')
    mat.use_backface_culling = True
    mat.diffuse_color = (1,1,1,1)
    mat.roughness = .64
    HULLS = ('BARGE', 'CORVETTE')
    for name, (verts, faces, colors, origin) in groups.items():
        obj = mesh(name, verts, faces, mat)
        obj.location = origin
        data = obj.data
        # Contact shading: water at z = 0 darkens the hull near the waterline, weakly.
        # Pivots float above it, so their parts skip the water term.
        ao = bake_vertex_ao(data, distance=2.5, ground=name in HULLS, ground_weight=.35)
        # Copy before adding attributes: that reallocates storage and stales `ao`.
        shades = [d.color[0] for d in ao.data]
        data.color_attributes.remove(ao)
        attr = data.color_attributes.new(name='Paint', type='BYTE_COLOR', domain='CORNER')
        for loop, dest, k in zip(data.loops, attr.data, shades):
            dest.color = (*(c*k for c in colors[loop.vertex_index][:3]), 1)
        # glTF ACTIVE exports the render colour, which still names the removed AO layer.
        data.color_attributes.active_color_name = data.color_attributes.default_color_name = 'Paint'
        print(name, len(data.loop_triangles), 'triangles')
    for name in ('SalvoYaw', 'BowYaw'):
        bpy.data.objects[name].parent = bpy.data.objects['CORVETTE']
    bpy.ops.export_scene.gltf(filepath=str(out / 'ships.glb'), export_format='GLB',
                              export_vertex_color='ACTIVE', export_normals=True,
                              export_texcoords=False, export_yup=True)


def compare_game():
    for obj in list(scene.objects):
        bpy.data.objects.remove(obj, do_unlink=True)
    bpy.ops.import_scene.gltf(filepath=str(out.parents[2] / 'public/models/ships.glb'))
    for name, cells, length, center, lane in [('BARGE',9,67,.5,-2), ('CORVETTE',12,84,1,1.5)]:
        ship = bpy.data.objects[name]
        ship.scale = (cells/length,)*3
        ship.location = (-center*cells/length,lane,0)
    bpy.data.objects['SalvoYaw'].rotation_euler.z = -.45
    group('Scale preview')
    mesh('Water',[(-40,-40,0),(40,-40,0),(40,40,0),(-40,40,0)],[(0,1,2,3)],sea)
    line = paint('Grid','4a858f')
    for y in range(-14,15):
        block(0,y+.5,.001,40,.014,.001,line,0)
    for x in range(-18,19):
        block(x,0,.001,.014,40,.001,line,0)
    sun = bpy.data.lights.new('Sun','SUN')
    sun.energy, sun.angle = 3.8,.18
    lamp = bpy.data.objects.new('Sun',sun)
    collection.objects.link(lamp)
    lamp.rotation_euler = Vector((-.4,.38,-.94)).to_track_quat('-Z','Y').to_euler()
    camera = bpy.data.objects.new('Scale',bpy.data.cameras.new('Lens'))
    collection.objects.link(camera)
    scene.camera = camera
    camera.data.type = 'ORTHO'
    camera.data.ortho_scale = 15
    camera.location = (0,-15,20)
    camera.rotation_euler = Vector((0,15,-20)).to_track_quat('-Z','Y').to_euler()
    scene.render.filepath = str(out/'render_ship_scale.png')
    bpy.ops.render.render(write_still=True)


if args[1:2] == ['compare']:
    compare_game()
elif game:
    export_game()
else:
    for ship in args[1:2] or ['barge','corvette']:
        preview(ship)
