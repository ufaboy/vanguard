"""Per-corner ambient occlusion baked into a linear 'AO' color attribute.

Exported as glTF COLOR_0 (export_vertex_color='NAME', export_vertex_color_name='AO'); three.js
multiplies it into the base color, so contact shading costs nothing at runtime. Rays are cast
against the object itself and a ground plane at z = 0 (props stand on the arena floor).
"""

import math

from mathutils import Vector
from mathutils.bvhtree import BVHTree

AO_ATTRIBUTE = 'AO'

# Glob options for bpy.ops.export_scene.gltf so the AO attribute is written as COLOR_0.
GLTF_AO_EXPORT_OPTIONS = {
    'export_vertex_color': 'NAME',
    'export_vertex_color_name': AO_ATTRIBUTE,
    'export_all_vertex_colors': False,
}


def _hemisphere_samples(count):
    """Deterministic cosine-weighted directions around +Z (golden-angle spiral)."""
    golden = math.pi * (3.0 - math.sqrt(5.0))
    dirs = []
    for i in range(count):
        r = math.sqrt((i + 0.5) / count)
        phi = i * golden
        x, y = r * math.cos(phi), r * math.sin(phi)
        dirs.append(Vector((x, y, math.sqrt(max(0.0, 1.0 - r * r)))))
    return dirs


def _basis(n):
    helper = Vector((0.0, 0.0, 1.0)) if abs(n.z) < 0.9 else Vector((1.0, 0.0, 0.0))
    t = n.cross(helper).normalized()
    return t, n.cross(t)


def bake_vertex_ao(mesh, samples=48, distance=1.0, strength=0.85, floor=0.35, ground=True, ground_weight=1.0):
    """Writes per-corner AO into mesh.color_attributes[AO_ATTRIBUTE] (linear FLOAT_COLOR, CORNER)."""
    verts = [v.co.copy() for v in mesh.vertices]
    polys = [tuple(p.vertices) for p in mesh.polygons]
    tree = BVHTree.FromPolygons(verts, polys, all_triangles=False)
    dirs = _hemisphere_samples(samples)
    ground_z = 0.0

    attr = mesh.color_attributes.get(AO_ATTRIBUTE) or mesh.color_attributes.new(AO_ATTRIBUTE, 'FLOAT_COLOR', 'CORNER')
    cache = {}
    for poly in mesh.polygons:
        n = poly.normal.copy()
        t, b = _basis(n)
        center = poly.center
        for li in poly.loop_indices:
            vi = mesh.loops[li].vertex_index
            key = (vi, round(n.x, 3), round(n.y, 3), round(n.z, 3))
            value = cache.get(key)
            if value is None:
                co = verts[vi]
                # Nudge toward the face centre and off the surface so rays do not graze the shared edges.
                origin = co.lerp(center, 0.04) + n * 0.004
                occluded = 0.0
                for d in dirs:
                    ray = (t * d.x + b * d.y + n * d.z).normalized()
                    hit = tree.ray_cast(origin, ray, distance)
                    if hit[0] is not None:
                        occluded += 1.0 - (hit[3] / distance) * 0.5
                    elif ground and ray.z < -1e-4 and origin.z > ground_z - 1e-3:
                        t_ground = (origin.z - ground_z) / -ray.z
                        if t_ground < distance:
                            occluded += ground_weight * (1.0 - (t_ground / distance) * 0.5)
                ao = 1.0 - occluded / len(dirs)
                value = max(floor, 1.0 - strength * (1.0 - ao))
                cache[key] = value
            attr.data[li].color = (value, value, value, 1.0)
    mesh.color_attributes.active_color = attr
    return attr
