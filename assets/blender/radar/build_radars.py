"""BATTLE TANK - Player Radar Component Tiers (R1-R5), Blender build script.

Exports `player_radar.glb` containing 5 separately named turret-mounted radar groups:
  R1  Basic Mast (telescoping mast + dual whip dipoles + omni sensor head)
  R2  Doppler Array (azimuth drum + tilted slotted-array Doppler panel)
  R3  Phased Radar (armored yoke + chamfered phased-array PESA panel + emitter strips)
  R4  AESA Dome (armored plinth + faceted AESA radome + 360° scan band + EW blades)
  R5  Vanguard AWACS (twin-pylon pedestal + wide aerodynamic AWACS rotodome disc)

Coordinates match `assets/blender/player/build_player.py`:
  +X = front, +Y = left, +Z = up, 1 unit = 1 m.
  Turret roof TZ1 = 2.26; mounted at rear-center (RX = -1.35, RY = 0.0, RZ = 2.26).

Run:
  blender --background --factory-startup --python assets/blender/radar/build_radars.py -- assets/blender/radar
"""
import math
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', 'common'))
import bpy
import tankkit as tk
from tankkit import T, Group

OUT = tk.out_dir()
REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..', '..', '..'))
GLB_OUT = os.path.join(REPO_ROOT, 'public', 'models', 'player_radar.glb')

scene = tk.reset_scene('Player_Radars')

CAMO = ((0.035, 0.035, 0.04), (0.55, 0.38, 0.14), (0.15, 0.085, 0.032))
tk.MATS.update({
    'paint': tk.make_mat('PLR_Paint_SatinGold', (0.9, 0.9, 0.9), (1.08, 1.06, 1.02), metal=0.7,
                         rough=(0.32, 0.5), wear=0.6, camo=(CAMO, (0.36, 0.64), 0.75),
                         worn=(0.6, 0.6, 0.58), dust=0.5),
    'trim': tk.make_mat('PLR_Trim_PolishedGold', (0.8, 0.58, 0.22), (0.9, 0.66, 0.28), metal=1.0,
                        rough=(0.15, 0.28), wear=0.3, dust=0.1, worn=(0.9, 0.75, 0.45)),
    'era': tk.make_mat('PLR_Composite_Graphite', (0.035, 0.035, 0.04), (0.05, 0.05, 0.055), metal=0.4,
                       rough=(0.45, 0.65), wear=0.8, dust=0.4, worn=(0.55, 0.42, 0.2), bump=0.35, nscale=5.0),
    'dark': tk.make_mat('PLR_Track_Steel', (0.035, 0.035, 0.036), (0.06, 0.058, 0.055), metal=0.75,
                        rough=(0.45, 0.7), wear=1.0, dust=0.5, worn=(0.42, 0.41, 0.39), nscale=6.0),
    'glass': tk.simple_mat('PLR_Optic_Glass', (0.01, 0.02, 0.03), 0.04, 0.3),
    'iff': tk.simple_mat('PLR_IFF_Blue', (0.05, 0.25, 0.9), 0.15),
    'glow_cyan': tk.simple_mat('PLR_Glow_Cyan', (0.2, 0.85, 1.0), 0.18),
})

RX, RY, RZ = -1.35, 0.0, 2.18
X_AX = (0, math.pi / 2, 0)
Y_AX = (math.pi / 2, 0, 0)
ROOT = tk.empty('Player_Radar_Root', (0, 0, 0))
RADAR_OBJS = []


def add_bolts(g, cx, cy, z, radius, count=6):
    for i in range(count):
        a = i * math.tau / count
        g.cyl('dark', 0.018, 0.024, T((cx + radius * math.cos(a), cy + radius * math.sin(a), z)), 8)


def build_r1():
    g = Group('R1')
    # Armored mounting flange & collar
    g.cyl('dark', 0.20, 0.06, T((RX, RY, RZ + 0.03)), 16)
    add_bolts(g, RX, RY, RZ + 0.065, 0.15, 6)
    g.cyl('paint', 0.12, 0.14, T((RX, RY, RZ + 0.12)), 16)
    g.cyl('trim', 0.13, 0.025, T((RX, RY, RZ + 0.19)), 16)
    # Telescoping mast
    g.cyl('dark', 0.045, 0.55, T((RX, RY, RZ + 0.46)), 14)
    g.cyl('dark', 0.03, 0.42, T((RX, RY, RZ + 0.90)), 14)
    # Crossbar & twin dipole whip antennas
    g.box('dark', (0.06, 0.52, 0.045), T((RX, RY, RZ + 1.08)))
    for sy in (-0.22, 0.22):
        g.cyl('paint', 0.028, 0.08, T((RX, RY + sy, RZ + 1.13)), 12)
        g.cyl('dark', 0.009, 0.58, T((RX, RY + sy, RZ + 1.44)), 8, r2=0.004)
    # Omni-directional sensor head
    g.cyl('paint', 0.085, 0.16, T((RX, RY, RZ + 1.18)), 18)
    g.cyl('iff', 0.088, 0.035, T((RX, RY, RZ + 1.22)), 18)
    g.cyl('trim', 0.075, 0.025, T((RX, RY, RZ + 1.27)), 18)
    RADAR_OBJS.append(g.build(ROOT, bevel=0.006))


def build_r2():
    g = Group('R2')
    # Azimuth rotary drive base
    g.cyl('dark', 0.24, 0.06, T((RX, RY, RZ + 0.03)), 20)
    add_bolts(g, RX, RY, RZ + 0.065, 0.19, 8)
    g.cyl('paint', 0.19, 0.22, T((RX, RY, RZ + 0.16)), 20)
    g.cyl('trim', 0.20, 0.03, T((RX, RY, RZ + 0.27)), 20)
    # Elevation yoke & actuator
    for sy in (-0.13, 0.13):
        g.box('dark', (0.14, 0.05, 0.34), T((RX - 0.02, RY + sy, RZ + 0.43)))
    g.cyl('dark', 0.032, 0.30, T((RX - 0.12, RY, RZ + 0.42), (0, 0.35, 0)), 12)
    # Tilted Doppler slotted-array panel (faces +X forward, slight upward tilt)
    tilt = (0, -0.22, 0)
    px, pz = RX + 0.03, RZ + 0.72
    g.box('paint', (0.12, 0.88, 0.44), T((px, RY, pz), tilt))
    g.box('trim', (0.04, 0.84, 0.40), T((px + 0.055, RY, pz + 0.012), tilt))
    g.box('era', (0.04, 0.76, 0.32), T((px + 0.072, RY, pz + 0.016), tilt))
    # Horizontal waveguide slots & cyan emitter strip
    for dz in (-0.09, 0.0, 0.09):
        g.box('dark', (0.02, 0.68, 0.018), T((px + 0.09, RY, pz + 0.016 + dz), tilt))
    g.box('glow_cyan', (0.02, 0.24, 0.022), T((px + 0.092, RY, pz + 0.14), tilt))
    # Rear cooling ribs
    for dy in (-0.28, -0.14, 0.0, 0.14, 0.28):
        g.box('dark', (0.06, 0.03, 0.32), T((px - 0.075, RY + dy, pz - 0.015), tilt))
    RADAR_OBJS.append(g.build(ROOT, bevel=0.006))


def build_r3():
    g = Group('R3')
    # Armored slew ring & twin-strut pedestal
    g.cyl('era', 0.30, 0.08, T((RX, RY, RZ + 0.04)), 24)
    add_bolts(g, RX, RY, RZ + 0.085, 0.24, 8)
    g.cyl('paint', 0.22, 0.20, T((RX, RY, RZ + 0.18)), 24)
    g.cyl('trim', 0.23, 0.03, T((RX, RY, RZ + 0.28)), 24)
    for sy in (-0.18, 0.18):
        g.beam('dark', (RX - 0.05, RY + sy, RZ + 0.26), (RX + 0.02, RY + sy, RZ + 0.62), 0.09, 0.07)
    # Chamfered Phased-Array (PESA) radar housing
    tilt = (0, -0.26, 0)
    px, pz = RX + 0.04, RZ + 0.76
    g.box('paint', (0.34, 0.92, 0.44), T((px, RY, pz), tilt))
    g.box('paint', (0.26, 0.88, 0.08), T((px - 0.02, RY, pz + 0.25), tilt))
    g.box('paint', (0.26, 0.88, 0.08), T((px - 0.02, RY, pz - 0.25), tilt))
    # Recessed phased-array active face + gold frame + 3 cyan emitter bars
    g.box('trim', (0.04, 0.84, 0.44), T((px + 0.175, RY, pz + 0.045), tilt))
    g.box('era', (0.04, 0.76, 0.36), T((px + 0.19, RY, pz + 0.05), tilt))
    for dz in (-0.10, 0.0, 0.10):
        g.box('glow_cyan', (0.02, 0.62, 0.026), T((px + 0.208, RY, pz + 0.05 + dz), tilt))
    # Rear heat-sink fins & side IFF pods
    for dy in (-0.30, -0.15, 0.0, 0.15, 0.30):
        g.box('dark', (0.10, 0.035, 0.38), T((px - 0.18, RY + dy, pz - 0.04), tilt))
    for sy in (-0.49, 0.49):
        g.box('era', (0.18, 0.06, 0.22), T((px, RY + sy, pz), tilt))
        g.cyl('iff', 0.025, 0.04, T((px, RY + sy * 1.06, pz + 0.10), tilt), 12)
    RADAR_OBJS.append(g.build(ROOT, bevel=0.006))


def build_r4():
    g = Group('R4')
    # Heavy octagonal armored plinth with ventilation louvers
    g.cyl('era', 0.38, 0.10, T((RX, RY, RZ + 0.05)), 8)
    add_bolts(g, RX, RY, RZ + 0.105, 0.31, 8)
    g.cyl('paint', 0.33, 0.22, T((RX, RY, RZ + 0.20)), 16)
    for a_deg in range(0, 360, 45):
        a = math.radians(a_deg)
        g.box('dark', (0.04, 0.12, 0.10), T((RX + 0.32 * math.cos(a), RY + 0.32 * math.sin(a), RZ + 0.20), (0, 0, a)))
    g.cyl('trim', 0.35, 0.035, T((RX, RY, RZ + 0.32)), 24)
    # Geodesic AESA radome hemisphere (stacked tapered rings for crisp faceted dome silhouette)
    g.cyl('era', 0.34, 0.10, T((RX, RY, RZ + 0.38)), 24, r2=0.33)
    g.cyl('glow_cyan', 0.335, 0.045, T((RX, RY, RZ + 0.45)), 24)
    g.cyl('paint', 0.325, 0.14, T((RX, RY, RZ + 0.54)), 24, r2=0.26)
    g.cyl('paint', 0.26, 0.11, T((RX, RY, RZ + 0.66)), 24, r2=0.14)
    g.cyl('trim', 0.14, 0.04, T((RX, RY, RZ + 0.73)), 20, r2=0.04)
    # Twin side EW blade antennas
    for sy in (-0.36, 0.36):
        g.box('dark', (0.14, 0.035, 0.26), T((RX - 0.04, RY + sy, RZ + 0.42), (0, -0.15, 0)))
        g.box('trim', (0.10, 0.04, 0.03), T((RX - 0.04, RY + sy, RZ + 0.54), (0, -0.15, 0)))
    RADAR_OBJS.append(g.build(ROOT, bevel=0.006))


def build_r5():
    g = Group('R5')
    # Heavy twin-pylon armored pedestal
    g.cyl('era', 0.38, 0.09, T((RX, RY, RZ + 0.045)), 16)
    add_bolts(g, RX, RY, RZ + 0.095, 0.31, 8)
    g.cyl('paint', 0.28, 0.14, T((RX, RY, RZ + 0.15)), 16)
    for sy in (-0.16, 0.16):
        g.beam('paint', (RX - 0.06, RY + sy, RZ + 0.18), (RX + 0.02, RY + sy, RZ + 0.68), 0.18, 0.09)
        g.beam('dark', (RX + 0.08, RY + sy * 0.85, RZ + 0.18), (RX + 0.02, RY + sy * 0.85, RZ + 0.62), 0.07, 0.06)
    g.cyl('trim', 0.22, 0.05, T((RX + 0.01, RY, RZ + 0.68)), 20)
    # Iconic wide AWACS rotodome disc
    dc_x, dc_y, dc_z = RX + 0.01, RY, RZ + 0.82
    g.cyl('era', 0.50, 0.10, T((dc_x, dc_y, dc_z - 0.04)), 32, r2=0.72)
    g.cyl('trim', 0.73, 0.05, T((dc_x, dc_y, dc_z + 0.03)), 32)
    g.cyl('paint', 0.72, 0.11, T((dc_x, dc_y, dc_z + 0.11)), 32, r2=0.46)
    g.cyl('trim', 0.46, 0.03, T((dc_x, dc_y, dc_z + 0.175)), 28, r2=0.28)
    g.cyl('iff', 0.12, 0.05, T((dc_x, dc_y, dc_z + 0.21)), 16)
    # Dual glowing cyan emitter bars across the rotodome rim
    g.box('glow_cyan', (1.48, 0.14, 0.042), T((dc_x, dc_y, dc_z + 0.03)))
    g.box('glow_cyan', (0.14, 1.48, 0.042), T((dc_x, dc_y, dc_z + 0.03)))
    RADAR_OBJS.append(g.build(ROOT, bevel=0.006))


build_r1()
build_r2()
build_r3()
build_r4()
build_r5()

# Bake Cycles procedural materials (camo, wear, dust, grime, steel, graphite) into
# UV-mapped image textures so glTF/Three.js renders the exact same realistic PBR look.
scene.render.engine = 'CYCLES'
scene.cycles.device = 'CPU'
scene.cycles.samples = 16
scene.cycles.use_denoising = False

# Select all 5 radar meshes, join UVs onto a shared 1024x1024 atlas, and bake color + roughness
color_img = bpy.data.images.new('Radar_Color', width=1024, height=1024)
rough_img = bpy.data.images.new('Radar_Rough', width=1024, height=1024, is_data=True)
rough_img.colorspace_settings.name = 'Non-Color'

bpy.ops.object.select_all(action='DESELECT')
for ob in RADAR_OBJS:
    ob.select_set(True)
bpy.context.view_layer.objects.active = RADAR_OBJS[0]
bpy.ops.object.mode_set(mode='EDIT')
bpy.ops.mesh.select_all(action='SELECT')
bpy.ops.uv.smart_project(angle_limit=math.radians(66), island_margin=0.02)
bpy.ops.object.mode_set(mode='OBJECT')

for mat in bpy.data.materials:
    if not mat.use_nodes:
        continue
    nt = mat.node_tree
    tex_node = nt.nodes.new('ShaderNodeTexImage')
    tex_node.name = '_BAKE_TARGET'
    tex_node.image = color_img
    nt.nodes.active = tex_node

bpy.ops.object.bake(type='DIFFUSE', pass_filter={'COLOR'}, use_clear=True, margin=4)

for mat in bpy.data.materials:
    if not mat.use_nodes:
        continue
    tex_node = mat.node_tree.nodes.get('_BAKE_TARGET')
    if tex_node:
        tex_node.image = rough_img

bpy.ops.object.bake(type='ROUGHNESS', use_clear=True, margin=4)

# Replace procedural Cycles materials with a single glTF-ready PBR material using the baked maps
baked_mat = bpy.data.materials.new('PLR_Radar_Baked')
baked_mat.use_nodes = True
bnt = baked_mat.node_tree
bnt.nodes.clear()
b_out = bnt.nodes.new('ShaderNodeOutputMaterial')
b_bsdf = bnt.nodes.new('ShaderNodeBsdfPrincipled')
b_bsdf.inputs['Metallic'].default_value = 0.55
b_col = bnt.nodes.new('ShaderNodeTexImage')
b_col.image = color_img
b_rgh = bnt.nodes.new('ShaderNodeTexImage')
b_rgh.image = rough_img
bnt.links.new(b_col.outputs['Color'], b_bsdf.inputs['Base Color'])
bnt.links.new(b_rgh.outputs['Color'], b_bsdf.inputs['Roughness'])
bnt.links.new(b_bsdf.outputs['BSDF'], b_out.inputs['Surface'])

color_img.pack()
rough_img.pack()

for ob in RADAR_OBJS:
    ob.data.materials.clear()
    ob.data.materials.append(baked_mat)

# Export all 5 radar meshes to public/models/player_radar.glb
os.makedirs(os.path.dirname(GLB_OUT), exist_ok=True)
bpy.ops.object.select_all(action='DESELECT')
for ob in RADAR_OBJS:
    ob.select_set(True)
bpy.ops.export_scene.gltf(
    filepath=GLB_OUT,
    export_format='GLB',
    use_selection=True,
    export_apply=True,
)
print('EXPORTED_GLB', GLB_OUT)

# Render a clean 5-up comparison strip for visual inspection
for idx, ob in enumerate(RADAR_OBJS):
    ob.location.y = (idx - 2) * 1.65
cams = tk.setup_stage(scene, {
    'strip': ((7.2, 0.0, 5.4), (RX, 0.0, RZ + 0.55), 48),
})
scene.camera = cams['strip']
scene.render.resolution_x = 1600
scene.render.resolution_y = 520
scene.render.filepath = os.path.join(OUT, 'render_radars_preview.png')
bpy.ops.render.render(write_still=True)
print('RADARS_COMPLETE')
