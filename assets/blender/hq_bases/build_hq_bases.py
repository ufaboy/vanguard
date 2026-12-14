"""BATTLE TANK - Player Command Base & Enemy Stronghold Blender Build Script.

Builds `public/models/terrain/hq_bases.glb` containing three named root objects:
  - PLAYER_HQ: Player Command Base / Armored Repair Workshop (2x1 tile footprint)
  - ENEMY_HQ: Overlord mobile command center (one 2x2 world-unit cell)
  - ENEMY_HQ_DISH: Rotating antenna on a vertical center pivot

Coordinate mapping (Three.js Y-up via export_yup=True):
  Three.js (x, y, z) <-> Blender (x, -z, y)

Usage:
  blender --background --factory-startup --python assets/blender/hq_bases/build_hq_bases.py
"""

import math
import os
import sys
import bpy
import bmesh
from mathutils import Euler, Matrix, Vector

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
from surface_textures import apply_uvs, detail_material  # noqa: E402
from vertex_ao import GLTF_AO_EXPORT_OPTIONS, bake_vertex_ao  # noqa: E402

OUT_GLB = os.path.abspath(
    os.path.join(os.path.dirname(__file__), '..', '..', '..', 'public', 'models', 'terrain', 'hq_bases.glb')
)
OUT_BLEND = os.path.abspath(os.path.join(os.path.dirname(__file__), 'hq_bases.blend'))

OCT = math.pi / 8.0


def to_blender(pos):
    return (pos[0], -pos[2], pos[1])


def make_hazard_mat(name, size=128):
    """Generates yellow/black diagonal hazard stripe texture."""
    img = bpy.data.images.new(f'{name}_img', width=size, height=size, alpha=False)
    pixels = [0.0] * (size * size * 4)
    for y in range(size):
        for x in range(size):
            stripe = ((x + y) // 16) % 2 == 0
            idx = (y * size + x) * 4
            if stripe:
                pixels[idx], pixels[idx + 1], pixels[idx + 2], pixels[idx + 3] = 0.85, 0.58, 0.04, 1.0
            else:
                pixels[idx], pixels[idx + 1], pixels[idx + 2], pixels[idx + 3] = 0.06, 0.07, 0.08, 1.0
    img.pixels.foreach_set(pixels)
    img.pack()
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get('Principled BSDF')
    tex = mat.node_tree.nodes.new('ShaderNodeTexImage')
    tex.image = img
    mat.node_tree.links.new(tex.outputs['Color'], bsdf.inputs['Base Color'])
    bsdf.inputs['Roughness'].default_value = 0.70
    bsdf.inputs['Metallic'].default_value = 0.10
    mat['uv_mode'] = 'box'
    mat['uv_scale'] = 0.5
    return mat


def tag_faces(verts, mat_idx):
    for face in {face for v in verts for face in v.link_faces}:
        face.material_index = mat_idx


def three_euler_matrix(pos_three, yaw=0.0, pitch=0.0, roll=0.0):
    """Matches Three.js Euler(pitch, yaw, roll, 'YXZ') in Blender coordinates."""
    # Build Three.js YXZ rotation matrix, then conjugate into Blender (x, -z, y)
    r_three = Euler((pitch, yaw, roll), 'YXZ').to_matrix().to_4x4()
    # Basis change C: Three = C * Blender, C^-1 = C^T
    # Three(x, y, z) = (Bx, Bz, -By)
    c = Matrix((
        (1, 0, 0, 0),
        (0, 0, 1, 0),
        (0, -1, 0, 0),
        (0, 0, 0, 1),
    ))
    r_bl = c.inverted() @ r_three @ c
    return Matrix.Translation(to_blender(pos_three)) @ r_bl


def add_box(bm, mat_idx, size_xyz, pos_three, yaw=0.0, pitch=0.0, roll=0.0):
    m = three_euler_matrix(pos_three, yaw=yaw, pitch=pitch, roll=roll) @ Matrix.Diagonal((size_xyz[0], size_xyz[2], size_xyz[1], 1.0))
    ret = bmesh.ops.create_cube(bm, size=1.0, matrix=m)
    tag_faces(ret['verts'], mat_idx)


def add_prism(bm, mat_idx, r_top, r_bot, height, segments=8, pos_three=(0, 0, 0), yaw=0.0, pitch=0.0, roll=0.0, rot_z_offset=OCT):
    m = three_euler_matrix(pos_three, yaw=yaw, pitch=pitch, roll=roll) @ Euler((0, 0, rot_z_offset), 'XYZ').to_matrix().to_4x4()
    ret = bmesh.ops.create_cone(
        bm, cap_ends=True, segments=segments, radius1=r_bot, radius2=r_top, depth=height, matrix=m
    )
    tag_faces(ret['verts'], mat_idx)


def add_sphere(bm, mat_idx, radius, pos_three, scale_xyz=(1.0, 1.0, 1.0), subdivisions=2):
    m = Matrix.Translation(to_blender(pos_three)) @ Matrix.Diagonal((scale_xyz[0], scale_xyz[2], scale_xyz[1], 1.0))
    ret = bmesh.ops.create_icosphere(bm, subdivisions=subdivisions, radius=radius, matrix=m)
    tag_faces(ret['verts'], mat_idx)


def finalize_object(scene, name, bm, mats, ground=True):
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.normal_update()
    apply_uvs(bm, mats)
    mesh = bpy.data.meshes.new(f'{name}_Mesh')
    bm.to_mesh(mesh)
    bm.free()
    bake_vertex_ao(mesh, ground=ground)
    for m in mats:
        mesh.materials.append(m)
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    return obj


def build_player_hq(scene, mats):
    """Builds PLAYER_HQ matching createCommandBaseBlock() footprint and silhouettes."""
    (
        APRON, WALL, ROOF, TRIM, HAZARD, RED, BAY, INTERIOR,
        CRANE, STEEL, FUEL, FUEL_CAP, CRATE, LAMP, TANK, TRACK, CABINET
    ) = range(17)

    bm = bmesh.new()
    W, D = 3.88, 2.04

    # Concrete apron + perimeter curbs + corner bollards
    add_box(bm, APRON, (W, 0.08, D), (0.0, 0.04, 0.0))
    for z in (-D / 2 + 0.06, D / 2 - 0.06):
        add_box(bm, TRIM, (0.65, 0.11, 0.1), (-0.15, 0.145, z))
        for x in (-1.45, 1.45):
            add_box(bm, TRIM, (0.9, 0.13, 0.1), (x, 0.155, z))
    for x in (-W / 2 + 0.06, W / 2 - 0.06):
        add_box(bm, TRIM, (0.1, 0.128, D - 0.24), (x, 0.146, 0.0))
        for z in (-0.45, 0.45):
            add_box(bm, LAMP, (0.02, 0.04, 0.16), (x + math.copysign(0.05, x), 0.16, z))
        for z in (-D / 2 + 0.1, D / 2 - 0.1):
            add_box(bm, TRIM, (0.16, 0.266, 0.16), (x - math.copysign(0.05, x), 0.207, z))

    # Dual-bay armored workshop shell
    HX, HW, HD = -0.15, 2.5, 1.5
    pier_w = 0.2
    wall_h = 1.15
    door_h = 0.76
    header_h = wall_h - door_h

    for x in (HX - HW / 2, HX, HX + HW / 2):
        pier_h = wall_h + (0.11 if x == HX else 0.3)
        add_box(bm, WALL, (pier_w, pier_h + 0.01, HD + 0.08), (x, 0.095 + pier_h / 2, 0.0))
        if x != HX:
            add_box(bm, TRIM, (pier_w + 0.04, 0.04, HD + 0.12), (x, 0.12 + pier_h, 0.0))
        for z in (-1, 1):
            add_box(bm, HAZARD, (pier_w + 0.01, 0.42, 0.02), (x, 0.33, z * (HD / 2 + 0.05)))

    add_box(bm, ROOF, (HW, 0.12, HD + 0.04), (HX, 0.1 + wall_h + 0.06, 0.0))
    for i in (-3, -2, -1, 1, 2, 3):
        add_box(bm, TRIM, (0.02, 0.02, HD - 0.1), (HX + (i * HW) / 8, 0.1 + wall_h + 0.13, 0.0))

    for z in (-1, 1):
        fz = z * (HD / 2 - 0.05)
        header_y = 0.1 + door_h + header_h / 2
        add_box(bm, WALL, (HW - 0.02, header_h, 0.12), (HX, header_y, fz))
        add_box(bm, RED, (HW + 0.01, 0.07, 0.13), (HX, header_y + 0.02, fz))
        for bx in (HX - HW / 4, HX + HW / 4):
            add_box(bm, LAMP, (0.22, 0.03, 0.05), (bx, 0.1 + door_h - 0.02, fz - z * 0.06))

    # Bays, ceiling lights, gantry cranes + hooks
    for bx in (HX - HW / 4, HX + HW / 4):
        add_box(bm, BAY, (HW / 2 - pier_w, 0.014, HD - 0.04), (bx, 0.108, 0.0))
        add_box(bm, INTERIOR, (HW / 2 - pier_w, 0.02, HD), (bx, 0.1 + wall_h - 0.015, 0.0))
        add_box(bm, CRANE, (HW / 2 - pier_w, 0.08, 0.1), (bx, 0.1 + door_h - 0.08, 0.0))
        add_box(bm, CRANE, (0.12, 0.08, 0.11), (bx + 0.12, 0.1 + door_h - 0.15, 0.0))
        add_box(bm, STEEL, (0.015, 0.12, 0.015), (bx + 0.12, 0.1 + door_h - 0.25, 0.0))
        add_box(bm, CRANE, (0.06, 0.05, 0.03), (bx + 0.12, 0.1 + door_h - 0.33, 0.0))
        for z in (-0.3, 0.3):
            add_box(bm, LAMP, (0.16, 0.025, 0.06), (bx, 0.1 + wall_h - 0.03, z))

    # Parked tank on service ramps in west bay
    tx, ty, tz, ts = HX - HW / 4, 0.11, 0.06, 0.95
    for z in (-0.26, 0.26):
        add_box(bm, STEEL, (0.9 * ts, 0.04 * ts, 0.12 * ts), (tx, ty + 0.02 * ts, tz + z * ts))
    for x in (-0.26, 0.26):
        add_box(bm, TRACK, (0.14 * ts, 0.15 * ts, 0.82 * ts), (tx + x * ts, ty + 0.13 * ts, tz))
    add_box(bm, TANK, (0.42 * ts, 0.14 * ts, 0.86 * ts), (tx, ty + 0.21 * ts, tz))
    add_box(bm, TANK, (0.67 * ts, 0.03 * ts, 0.78 * ts), (tx, ty + 0.215 * ts, tz))
    add_box(bm, TANK, (0.36 * ts, 0.13 * ts, 0.38 * ts), (tx, ty + 0.345 * ts, tz + 0.05 * ts))
    add_box(bm, TANK, (0.12 * ts, 0.05 * ts, 0.14 * ts), (tx + 0.08 * ts, ty + 0.43 * ts, tz + 0.08 * ts))
    add_prism(bm, TANK, 0.03 * ts, 0.035 * ts, 0.42 * ts, segments=8, pos_three=(tx, ty + 0.35 * ts, tz - 0.33 * ts), pitch=math.pi / 2)

    # East bay tool chest & parts cabinet
    tool_x = HX + HW / 2 - pier_w / 2 - 0.15
    add_box(bm, RED, (0.26, 0.21, 0.14), (tool_x, 0.195, -0.3))
    add_box(bm, STEEL, (0.27, 0.02, 0.15), (tool_x, 0.31, -0.3))
    add_box(bm, CABINET, (0.16, 0.37, 0.2), (tool_x + 0.03, 0.275, 0.32))

    # East apron fuel depot
    fuel_x = W / 2 - 0.36
    add_prism(bm, FUEL, 0.2, 0.2, 0.86, segments=16, pos_three=(fuel_x, 0.36, 0.0), pitch=math.pi / 2)
    for z in (-1, 1):
        add_sphere(bm, FUEL_CAP, 0.195, (fuel_x, 0.36, z * 0.42), scale_xyz=(1.0, 1.0, 0.35), subdivisions=2)
    for z in (-0.25, 0.25):
        add_box(bm, STEEL, (0.32, 0.15, 0.08), (fuel_x, 0.165, z))
    add_box(bm, FUEL_CAP, (0.08, 0.06, 0.08), (fuel_x, 0.58, -0.32))
    rail_y = 0.32
    for x in (fuel_x - 0.29, fuel_x + 0.29):
        add_box(bm, CRANE, (0.03, 0.03, 1.13), (x, rail_y, 0.0))
        for z in (-0.51, 0.0, 0.51):
            add_box(bm, CRANE, (0.018, rail_y - 0.074, 0.018), (x, 0.074 + (rail_y - 0.074) / 2, z))
    for z in (-0.545, 0.545):
        add_box(bm, CRANE, (0.56, 0.018, 0.018), (fuel_x, rail_y, z))

    # West apron ammunition crates
    crate_x = -W / 2 + 0.3
    add_box(bm, CRATE, (0.36, 0.318, 0.42), (crate_x, 0.241, 0.26))
    add_box(bm, CRATE, (0.26, 0.218, 0.26), (crate_x + 0.02, 0.191, -0.3), yaw=0.25)
    add_box(bm, CRATE, (0.22, 0.16, 0.24), (crate_x - 0.01, 0.48, 0.24), yaw=-0.15)

    return finalize_object(scene, 'PLAYER_HQ', bm, mats)


def build_overlord(scene):
    """Overlord deployed on its four track units. One cell is two world units."""
    mats = [
        detail_material('Overlord_Olive', 'paint', 0x656344, metallic=0.28, roughness=0.62),
        detail_material('Overlord_Edge', 'steel', 0x48493C, metallic=0.42, roughness=0.54),
        detail_material('Overlord_Tread', 'steel', 0x4D4943, metallic=0.36),
        detail_material('Overlord_Recess', None, 0x171919),
        detail_material('Overlord_Alloy', 'steel', 0x918B7F, metallic=0.6, roughness=0.42),
        detail_material('Overlord_Glass', None, 0x371F20, metallic=0.45, roughness=0.17,
                        emissive_hex=0x572915, emissive_strength=0.4),
        detail_material('Overlord_Red', 'paint', 0xBF3023, emissive_hex=0xAD1308, emissive_strength=0.45),
        detail_material('Overlord_Rail', 'paint', 0xD69824),
        detail_material('Overlord_Light', None, 0xFFDA92, emissive_hex=0xFFB351, emissive_strength=2),
        detail_material('Overlord_Dish', 'paint', 0xE1DCCD, metallic=0.15, roughness=0.63),
    ]
    OLIVE, EDGE, TREAD, DARK, STEEL, GLASS, RED, GOLD, LIGHT, IVORY = range(len(mats))
    bm = bmesh.new()

    def box(mat, pos, size, **angles):
        add_box(bm, mat, size, pos, **angles)

    def drum(mat, pos, radius, height, segments=16, **angles):
        add_prism(bm, mat, radius, radius, height, segments, pos, **angles)

    def rod(mat, a, b, radius, sides=6):
        start, end = Vector(to_blender(a)), Vector(to_blender(b))
        axis = end - start
        transform = Matrix.Translation((start + end) / 2) @ axis.to_track_quat('Z', 'Y').to_matrix().to_4x4()
        result = bmesh.ops.create_cone(bm, cap_ends=True, segments=sides, radius1=radius,
                                       radius2=radius, depth=axis.length, matrix=transform)
        tag_faces(result['verts'], mat)

    def shell(mat, profiles):
        """Join closed cross sections, allowing tapered armor and a rolled dish lip."""
        rings = [[bm.verts.new(to_blender(v)) for v in loop] for loop in profiles]
        for ring in (rings[0], rings[-1]):
            bm.faces.new(ring).material_index = mat
        for a, b in zip(rings, rings[1:]):
            for i in range(len(a)):
                bm.faces.new((a[i-1], a[i], b[i], b[i-1])).material_index = mat

    def armor(mat, x, z, cut, *levels):
        rings = []
        for y, w, d in levels:
            corners = [(-w+cut,d), (w-cut,d), (w,d-cut), (w,-d+cut),
                       (w-cut,-d), (-w+cut,-d), (-w,-d+cut), (-w,d-cut)]
            rings.append([(x+u, y, z+v) for u, v in corners])
        shell(mat, rings)

    # Split track frames, inset wheels and individual shoes around the end sprockets.
    box(DARK, (0,.285,-.07), (1.56,.36,1.55))
    for side in (-1, 1):
        x = side*.818
        for z in (-.513, .385):
            box(DARK, (x,.215,z), (.24,.33,.56))
            for k in range(-2, 3):
                wz = z+k*.135
                r = .145 if abs(k) == 2 else .101
                y = .205 if abs(k) == 2 else .146
                for mat, radius, dx, width in [(DARK,r,0,.27), (EDGE,r*.8,.14,.023), (STEEL,r*.32,.156,.018)]:
                    drum(mat, (x+side*dx,y,wz), radius, width, 12, roll=math.pi/2)
            for sign in (-1, 1):
                for j in range(-3, 4):
                    box(TREAD, (x,.205+sign*.186,z+j*.077), (.332,.038,.073))
                for j in range(8):
                    a = math.pi*(j+.5)/8
                    box(TREAD, (x,.205+.186*math.cos(a),z+sign*(.27+.186*math.sin(a))),
                        (.332,.038,.069), pitch=sign*a)
                    box(EDGE, (x,.205+.207*math.cos(a),z+sign*(.27+.207*math.sin(a))),
                        (.275,.008,.018), pitch=sign*a)
            box(EDGE, (side*.96,.316,z), (.034,.126,.433))
            for offset in (-.172,0,.172):
                drum(STEEL, (side*.982,.321,z+offset), .014,.014,6,roll=math.pi/2)
        box(EDGE, (side*.84,.422,-.07), (.30,.036,1.73))

    # Lower hull, paired service cabinets and recessed entrance.
    armor(EDGE,0,-.08,.12, (.19,.635,.735), (.45,.82,.87), (.64,.82,.87))
    armor(OLIVE,0,-.08,.155, (.442,.947,.89), (.56,.947,.89), (.676,.835,.814))
    for s in (-1, 1):
        x = s*.432
        armor(OLIVE,x,.721,.042, (.108,.14,.145), (.368,.14,.145), (.46,.14,.084))
        box(EDGE,(x,.203,.868),(.208,.132,.013))
        box(DARK,(x,.338,.872),(.17,.062,.022))
        box(LIGHT,(x,.338,.885),(.126,.028,.01))
        box(DARK,(x,.516,.814),(.212,.106,.015))
        for j in range(4):
            box(STEEL,(x,.48+.024*j,.825),(.196,.009,.017),pitch=.28)
        for j in range(4):
            z = -.615+j*.35
            box(EDGE,(s*.947,.504,z),(.017,.111,.31))
            box(OLIVE,(s*.959,.504,z),(.01,.088,.285))
        for j in range(3):
            box(DARK,(s*.36,.273+j*.057,-.904),(.49,.031,.119))

    box(EDGE,(0,.41,.783),(.53,.525,.107))
    box(DARK,(0,.301,.844),(.26,.33,.031))
    box(OLIVE,(0,.30,.862),(.207,.297,.016))
    box(DARK,(0,.376,.874),(.131,.061,.01))
    box(STEEL,(.071,.28,.879),(.028,.012,.015))
    box(LIGHT,(0,.489,.845),(.146,.024,.017))
    for s in (-1,1):
        for y in (.548,.606):
            box(RED,(s*.046,y,.84),(.121,.029,.008),roll=s*.57)
        rod(EDGE,(s*.136,.018,.984),(s*.136,.141,.852),.015)
        rod(GOLD,(s*.136,.038,.975),(s*.136,.168,.975),.007)
        rod(GOLD,(s*.136,.168,.975),(s*.136,.283,.85),.007)
        rod(GOLD,(s*.136,.283,.85),(s*.136,.143,.85),.007)
    for i in range(5):
        box(STEEL,(0,.018+i*.031,.98-i*.034),(.263,.017,.039))

    # Wraparound glazing and metal mullions on the four clipped corners.
    armor(EDGE,0,-.075,.157, (.663,.858,.827), (.728,.888,.845))
    armor(GLASS,0,-.075,.153, (.725,.858,.821), (.912,.883,.844))
    for s in (-1,1):
        for j in range(-3,3):
            # Dark console silhouettes and warm reflections behind the tinted panes.
            x = (j+.5)*.234
            box(EDGE,(x,.752,s*.826-.075),(.219,.016,.008))
            box(DARK,(x+.021,.774,s*.829-.075),(.083,.045,.008),pitch=s*.126)
            if j%2:
                box(RED,(x-.04,.86,s*.84-.075),(.056,.006,.006),pitch=s*.126)
            box(EDGE,(s*.865,.757,(j+.5)*.223-.075),(.008,.018,.208))
        for j in range(-3,4):
            box(EDGE,(j*.234,.817,s*.833-.075),(.022,.192,.036),pitch=s*.126)
            box(EDGE,(s*.871,.817,j*.223-.075),(.036,.192,.022),roll=-s*.131)
        for t in (-1,1):
            box(EDGE,(s*.795,.818,t*.756-.075),(.026,.19,.042),yaw=s*t*math.pi/4,pitch=t*.16)
    armor(EDGE,0,-.075,.16, (.902,.91,.87), (.951,.91,.87))
    armor(OLIVE,0,-.075,.16, (.95,.911,.871), (1.064,.809,.769))
    for s in (-1,1):
        x = s*.574
        for z in (.323,-.065):
            box(EDGE,(x,1.072,z),(.286,.021,.299))
            box(DARK,(x,1.085,z),(.249,.009,.254))
            for j in range(-4,5):
                box(EDGE,(x+j*.027,1.094,z),(.012,.012,.247))
        armor(EDGE,x,-.54,.037,(1.063,.19,.191),(1.18,.165,.148))
        for j in range(3):
            box(DARK,(x,1.091+.031*j,-.369-.011*j),(.236,.015,.028))
        for j in range(-2,3):
            box(EDGE,(s*.861,1.011,j*.273-.075),(.156,.018,.032),roll=-s*.84)
            drum(STEEL,(s*.775,1.069,j*.273-.075),.013,.014,6)
        for j in (-1,1):
            box(EDGE,(s*.298,1.012,j*.827-.075),(.054,.018,.162),pitch=j*.84)
        for offset in (-.266,-.128,.012,.152,.292):
            box(EDGE,(offset,1.065,s*.52-.075),(.003,.004,.329))
        for j in range(-4,5):
            drum(STEEL,(j*.147,1.069,s*.748-.075),.009,.009,6)
        for x in (-.595,-.41,.41,.595):
            box(EDGE,(x,1.008,s*.825-.075),(.012,.014,.149),pitch=s*.84)
            box(STEEL,(x,.933,s*.873-.075),(.018,.018,.008))
        drum(EDGE,(s*.726,1.21,-.604),.041,.065,10)
        tip = 1.694+s*.062
        rod(DARK,(s*.726,1.236,-.604),(s*.726,tip,-.604),.009)
        drum(RED,(s*.726,tip,-.604),.019,.044,8)
    for x in (.156,.317):
        drum(EDGE,(x,1.094,-.676),.085,.074)
        drum(TREAD,(x,1.21,-.676),.061,.191)
        drum(STEEL,(x,1.305,-.676),.067,.019)
        drum(DARK,(x,1.316,-.676),.054,.006)
    for y, radius, height, mat in [(1.09,.346,.058,EDGE),(1.136,.299,.047,TREAD),(1.171,.261,.035,STEEL)]:
        drum(mat,(0,y,0),radius,height,32)
    finalize_object(scene, 'ENEMY_HQ', bm, mats)

    # Separate turntable, with its vertical axis at the model origin for runtime rotation.
    bm = bmesh.new()
    drum(EDGE,(0,1.213,0),.237,.061,24)
    for s in (-1,1):
        armor(OLIVE,s*.104,0,.024,(1.234,.042,.129),(1.453,.042,.066))
    drum(STEEL,(0,1.424,0),.066,.332,12,roll=math.pi/2)
    tilt = .72

    def dish_point(r, a, depth):
        depth += .115
        v = r*math.sin(a)
        return (r*math.cos(a), 1.484+depth*math.cos(tilt)-v*math.sin(tilt),
                depth*math.sin(tilt)+v*math.cos(tilt))

    profile = [(.045,-.032),(.18,-.017),(.36,.036),(.54,.126),(.54,.151),
               (.45,.105),(.36,.067),(.27,.038),(.18,.017),(.09,.004)]
    shell(IVORY, [[dish_point(r,i*math.tau/36,h) for i in range(36)] for r,h in profile])
    for j in range(12):
        a = j*math.tau/12
        rod(STEEL,dish_point(.125,a,-.055),dish_point(.535,a,.126),.009,5)
        for (r,h), (r2,h2) in zip(profile[4:8], profile[5:9]):
            rod(STEEL,dish_point(r,a,h),dish_point(r2,a,h2),.0025,4)
        if j%4 == 0:
            rod(EDGE,dish_point(.455,a,.102),dish_point(.046,a,.353),.009)
    for mat, depth, radius, height in [(EDGE,-.107,.133,.168),(STEEL,.351,.069,.087),
                                       (RED,.404,.067,.022),(IVORY,.455,.076,.083)]:
        drum(mat,dish_point(0,0,depth),radius,height,16,pitch=tilt)
    finalize_object(scene, 'ENEMY_HQ_DISH', bm, mats, ground=False)


def build():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene

    player_mats = [
        detail_material('HQ_Apron', 'asphalt', 0x475569, scale=0.6, roughness=0.90, metallic=0.05),
        detail_material('HQ_Wall', 'concrete', 0x4B5563, scale=0.8, roughness=0.72, metallic=0.22),
        detail_material('HQ_Roof', 'corrugated', 0x334155, scale=0.7, roughness=0.58, metallic=0.45),
        detail_material('HQ_Trim', 'steel', 0x1E293B, scale=1.2, roughness=0.48, metallic=0.68),
        make_hazard_mat('HQ_Hazard'),
        detail_material('HQ_Red', 'paint', 0xB91C1C, scale=1, roughness=0.55, metallic=0.25),
        detail_material('HQ_Bay', 'steel', 0x1E293B, scale=0.8, roughness=0.82, metallic=0.18),
        detail_material('HQ_Interior', 'concrete', 0x0F172A, scale=0.8, roughness=0.90, metallic=0.10),
        detail_material('HQ_Crane', 'paint', 0xEAB308, scale=1.2, roughness=0.45, metallic=0.30),
        detail_material('HQ_Steel', 'steel', 0x94A3B8, scale=1.5, roughness=0.35, metallic=0.80),
        detail_material('HQ_Fuel', 'paint', 0x64748B, scale=1, roughness=0.42, metallic=0.55),
        detail_material('HQ_FuelCap', 'paint', 0xDC2626, scale=1.5, roughness=0.45, metallic=0.35),
        detail_material('HQ_Crate', 'paint', 0x556B2F, scale=1.2, roughness=0.78, metallic=0.10),
        detail_material('HQ_Lamp', None, 0xFFF7D6, roughness=0.30, metallic=0.0, emissive_hex=0xFDE047, emissive_strength=1.6),
        detail_material('HQ_Tank', 'paint', 0x3F6212, scale=1.2, roughness=0.58, metallic=0.22),
        detail_material('HQ_Track', 'steel', 0x18181B, scale=2, roughness=0.85, metallic=0.25),
        detail_material('HQ_Cabinet', 'paint', 0x3F5E4D, scale=1.2, roughness=0.62, metallic=0.28),
    ]


    build_player_hq(scene, player_mats)
    build_overlord(scene)

    os.makedirs(os.path.dirname(OUT_GLB), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=OUT_GLB,
        export_format='GLB',
        use_selection=False,
        export_apply=True,
        export_yup=True,
        **GLTF_AO_EXPORT_OPTIONS,
    )
    bpy.ops.wm.save_as_mainfile(filepath=OUT_BLEND)
    print('EXPORTED_HQ_BASES_GLB', OUT_GLB)


if __name__ == '__main__':
    build()
