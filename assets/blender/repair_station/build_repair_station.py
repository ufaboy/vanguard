"""Use Blender -b --factory-startup --python <this script> -- <absolute script directory>.
Compress with pnpm run optimize-models -- --world public/models/repair_station.glb.
All rig parts share a local origin. Each link runs along local X.
"""
from math import pi
from pathlib import Path
from random import Random
import sys
import bpy
import bmesh
from mathutils import Matrix, Vector

folder = Path(sys.argv[sys.argv.index('--') + 1])
assert folder.is_absolute() and folder.resolve() == Path(__file__).resolve().parent
bpy.ops.wm.read_factory_settings(use_empty=True)
steel, iron, black, chrome = '65727b', '37424c', '141b22', 'b7c9cd'
orange, gold, brass, red = 'd27113', 'ffc432', 'ebad52', 'cc4626'
rng = Random(14)
bm = bmesh.new()
layer = bm.loops.layers.color.new('Color')


def part(name):
    global layer
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    mesh.update()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    bm.clear()
    layer = bm.loops.layers.color.new('Color')


def paint(verts, tint):
    rgba = (*[v/255 for v in bytes.fromhex(tint)], 1)
    for v in verts:
        for loop in v.link_loops:
            loop[layer] = rgba


def plate(x, y, z, w, d, h, tint, angle=0):
    m = Matrix.Translation((x,y,z)) @ Matrix.Rotation(angle,4,'Z') @ Matrix.Diagonal((w,d,h,1))
    paint(bmesh.ops.create_cube(bm, size=1, matrix=m)['verts'], tint)


def rod(a, b, diameter, tint):
    a, b = Vector(a), Vector(b)
    d = b - a
    m = Matrix.Translation((a+b)/2) @ d.to_track_quat('Z','Y').to_matrix().to_4x4()
    paint(bmesh.ops.create_cone(bm, cap_ends=True, segments=10, radius1=diameter/2,
                               radius2=diameter/2, depth=d.length, matrix=m)['verts'], tint)


plate(0,0,-.032,3.99,1.99,.09,black)
for s in (-1,1):
    for i in range(4):
        x = s*(.17+i*.337)
        plate(x,0,.014,.323,1.48,.009,iron if i%2 else '49555e')
        for j in range(8):
            plate(x,-.62+j*.18,.019,.185,.022,.003,steel,.48*(-1)**j)
    plate(s*1.67,0,.017,.61,1.5,.012,black)
    plate(0,s*.87,.016,3.93,.19,.011,iron)
    for i in range(20):
        plate(-1.8+i*.19,s*.87,.023,.105,.192,.003,gold,-.49)
    for i in range(12):
        x = -1.26+i*.23
        plate(x,s*.66,.021,.19,.1,.004,black)
        plate(x,s*.66,.024,.14,.023,.003,steel)
    for y in (-.41,.41):
        plate(s*1.662,y,.036,.59,.074,.049,steel)
        for x in (1.43,1.9):
            rod((s*x,y,.06),(s*x,y,.08),.067,chrome)
    for y in (-.53,.53):
        plate(s*1.66,y,.032,.56,.13,.037,iron)
    for y in (-1,1):
        plate(s*.97,y*.14,.026,.34,.094,.004,'ecd89a',-s*y*.63)
for _ in range(68):
    plate(rng.uniform(-1.29,1.29),rng.uniform(-.91,.91),.029,
          rng.uniform(.02,.14),rng.uniform(.006,.02),.002,rng.choice([iron,steel]),rng.random())
part('Deck')
plate(0,0,0,.54,.38,.036,steel)
plate(0,0,.019,.48,.31,.013,iron)
for x in (-.18,-.09,0,.09,.18):
    plate(x,0,.032,.037,.24,.016,black)
part('Hatch')
for x in (-1.66,1.66):
    for y in (-.53,.53):
        plate(x,y,.065,.44,.056,.027,'ffffff')
part('Lights')
for z,d,h,c in ((.055,.52,.11,steel),(.145,.45,.08,black),(.2,.43,.075,gold),(.268,.36,.06,iron)):
    rod((0,0,z-h/2),(0,0,z+h/2),d,c)
part('Pivot')
for name,w in (('Boom',.195),('Wrist',.156)):
    plate(.5,0,0,.84,w,w,orange)
    plate(.49,0,.047,.68,w+.013,w*.64,gold)
    for s in (-1,1):
        plate(.48,s*w*.54,.012,.36,.022,.086,black)
        for x in (.35,.43,.51,.59):
            plate(x,s*w*.615,.015,.042,.009,.07,steel)
        rod((.12,.068*s,.09),(.28,.068*s,.15),.04,black)
        rod((.28,.068*s,.15),(.79,.068*s,.15),.04,black)
        rod((.79,.068*s,.15),(.94,.068*s,.08),.04,black)
    for d,span,c in ((.27,.251,iron),(.212,.275,gold),(.113,.295,chrome)):
        rod((0,-span/2,0),(0,span/2,0),d,c)
    part(name)
rod((0,0,0),(.49,0,0),.082,steel)
rod((.49,0,0),(1,0,0),.049,chrome)
part('Piston')
rod((0,-.136,0),(0,.136,0),.24,gold)
rod((0,-.15,0),(0,.15,0),.135,iron)
rod((.05,0,0),(.21,0,0),.129,steel)
rod((.21,0,0),(.32,0,0),.062,brass)
rod((-.22,0,0),(-.06,0,0),.18,black)
rod((-.315,0,0),(-.22,0,0),.198,gold)
part('Tool')
for s in (-1,1):
    plate(.5,s*.066,0,1,.025,.075,steel)
for i in range(9):
    plate(i*.115+.04,0,-.048,.037,.14,.03,black)
part('Conveyor')
rod((-.07,0,0),(.035,0,0),.092,brass)
rod((.035,0,0),(.087,0,0),.068,red)
part('Round')
plate(0,0,0,.17,.077,.05,orange)
part('Fragment')
for i in range(31):
    x,y = rng.uniform(-1.84,1.84),rng.uniform(-.77,.77)
    plate(x,y,.07,.24,.12,.086,rng.choice([black,iron,'412918']),rng.random()*pi)
for s in (-1,1):
    plate(1.54*s,.02,.14,.58,.32,.185,'493e33',.4*s)
    rod((1.4*s,.12,.17),(.86*s,.36,.087),.13,'92602c')
    rod((1.39*s,-.09,.12),(.87*s,-.26,.139),.047,black)
    rod((.87*s,-.26,.139),(.65*s,-.18,.065),.039,red)
part('Wreck')
bm.free()
bpy.ops.wm.save_as_mainfile(filepath=str(folder/'repair_station.blend'))
bpy.ops.export_scene.gltf(filepath=str(folder.parents[2]/'public/models/repair_station.glb'),
                          export_format='GLB', export_vertex_color='ACTIVE', export_materials='NONE')
