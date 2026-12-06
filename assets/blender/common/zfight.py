"""Separate near-coplanar faces so they cannot z-fight in the isometric game camera.

Procedural landmarks are built from overlapping boxes, cylinders and panels, so many faces end
up in (or within millimetres of) the plane of a larger face that points the same way: a frieze
on a wall, a cornice cap on a parapet, a roadway strip on a deck. The GPU cannot tell which one
is in front and both flicker. `separate_coplanar_faces` finds every such pair with the same rule
as `scripts/check-zfighting.mjs` (same facing, planes closer than DIST_EPS, overlapping area)
and pushes the smaller face outward along its normal until it stands GAP in front of the larger
one. Pushes repeat until nothing overlaps, so stacked layers end up GAP apart from each other.

A pushed face drags the vertices it shares with its neighbours, so a box detail grows by the
push instead of opening a crack. Opposite-facing coplanar faces are left alone: they only fight
on double-sided materials, and the landmark materials are single-sided (use_backface_culling).

v4.5.2 applied this fix to the exported GLBs (commit e87e9f54); the scripts now apply it before
export instead, so a rebuild keeps it.
"""

import bmesh
from mathutils import Vector

# Planes closer than this fight: scripts/check-zfighting.mjs uses 0.004; the margin catches faces
# exactly 4 mm apart, which float32 export rounds below it
DIST_EPS = 0.0045
AABB_EPS = 0.005
GAP = 0.008  # distance a pushed face ends up in front of the face it overlapped
SAME_DIR = 0.999
MAX_ROUNDS = 24


def _tri_overlap_2d(a, b):
    """Strict separating-axis overlap of two 2D triangles (touching edges do not count)."""

    def separated(poly, other):
        area = (poly[1][0] - poly[0][0]) * (poly[2][1] - poly[0][1]) - (poly[1][1] - poly[0][1]) * (poly[2][0] - poly[0][0])
        sign = 1.0 if area >= 0 else -1.0
        for i in range(3):
            p, q = poly[i], poly[(i + 1) % 3]
            nx, ny = (q[1] - p[1]) * sign, -(q[0] - p[0]) * sign
            length = (nx * nx + ny * ny) ** 0.5
            if length < 1e-9:
                continue
            nx, ny = nx / length, ny / length
            d = nx * p[0] + ny * p[1]
            if min(nx * o[0] + ny * o[1] - d for o in other) >= -1e-4:
                return True
        return False

    return not separated(a, b) and not separated(b, a)


def _project(co, normal):
    ax, ay, az = abs(normal.x), abs(normal.y), abs(normal.z)
    if ax >= ay and ax >= az:
        return (co.y, co.z)
    if ay >= ax and ay >= az:
        return (co.x, co.z)
    return (co.x, co.y)


def _conflicts(bm):
    """Pairs (face, face) that would z-fight. Measured per triangle, as the checker does: a face
    that is not quite flat fights with the plane of each of its triangles."""
    bm.faces.index_update()
    bm.faces.ensure_lookup_table()
    buckets = {}
    for loops in bm.calc_loop_triangles():
        face = loops[0].face
        cos = [l.vert.co.copy() for l in loops]
        n = (cos[1] - cos[0]).cross(cos[2] - cos[0])
        if n.length < 1e-10:
            continue
        n.normalize()
        d = n.dot(cos[0])
        lo = Vector((min(c.x for c in cos), min(c.y for c in cos), min(c.z for c in cos)))
        hi = Vector((max(c.x for c in cos), max(c.y for c in cos), max(c.z for c in cos)))
        key = (round(n.x * 20), round(n.y * 20), round(n.z * 20), int(d // DIST_EPS))
        buckets.setdefault(key, []).append((face, n, d, lo, hi, cos))
    pairs = []
    seen = set()
    for (kx, ky, kz, kd), members in buckets.items():
        candidates = []
        for dx in (-1, 0, 1):
            for dy in (-1, 0, 1):
                for dz in (-1, 0, 1):
                    for dd in (-1, 0, 1):
                        candidates.extend(buckets.get((kx + dx, ky + dy, kz + dz, kd + dd), ()))
        for fa, na, da, loa, hia, ta in members:
            for fb, nb, db, lob, hib, tb in candidates:
                if fa.index >= fb.index or (fa.index, fb.index) in seen:
                    continue
                if na.dot(nb) <= SAME_DIR or abs(da - db) >= DIST_EPS:
                    continue
                if any(hia[i] + AABB_EPS < lob[i] or hib[i] + AABB_EPS < loa[i] for i in range(3)):
                    continue
                if _tri_overlap_2d([_project(c, na) for c in ta], [_project(c, na) for c in tb]):
                    seen.add((fa.index, fb.index))
                    pairs.append((fa, fb))
    return pairs


def _split_folded_faces(bm):
    """Triangulates faces that are not flat (a twisted quad) or whose own triangles overlap (a
    folded fracture outline): the checker sees their triangles, each in its own plane, so the
    pass must separate the triangles too. Returns the number of faces split."""
    folded = []
    tris = {}
    for loops in bm.calc_loop_triangles():
        tris.setdefault(loops[0].face, []).append(tuple(l.vert.co.copy() for l in loops))
    for face, face_tris in tris.items():
        if len(face_tris) < 2:
            continue
        twisted = False
        for a, b, c in face_tris:
            n = (b - a).cross(c - a)
            if n.length > 1e-12 and n.normalized().dot(face.normal) <= SAME_DIR:
                twisted = True
                break
        flat = [[_project(c, face.normal) for c in t] for t in face_tris]
        if twisted or any(_tri_overlap_2d(flat[i], flat[j]) for i in range(len(flat)) for j in range(i + 1, len(flat))):
            folded.append(face)
    if folded:
        # Ear clipping is the tessellation the glTF exporter uses, so the triangles stay the same
        bmesh.ops.triangulate(bm, faces=folded, quad_method='FIXED', ngon_method='EAR_CLIP')
    return len(folded)


def separate_coplanar_faces(obj, gap=GAP):
    """Pushes the smaller face of every z-fighting pair of `obj` outward; returns the push count."""
    bm = bmesh.new()
    bm.from_mesh(obj.data)
    pushed = 0
    previous = None
    for _ in range(MAX_ROUNDS):
        # Pushes can fold a face that shares vertices with a pushed one, so check every round
        bm.normal_update()
        if _split_folded_faces(bm):
            bm.normal_update()
        pairs = _conflicts(bm)
        if not pairs:
            break
        current = frozenset((fa.index, fb.index) for fa, fb in pairs)
        repeated = current == previous
        previous = current
        # Give the faces of each overlapping group distinct layers, GAP apart: larger faces claim
        # the lower layers first, so a lone detail moves one GAP and a chain of overlapping faces
        # alternates between a few layers instead of stacking up.
        neighbours = {}
        for fa, fb in pairs:
            neighbours.setdefault(fa, set()).add(fb)
            neighbours.setdefault(fb, set()).add(fa)
        # Plane offsets as the checker measures them (each face along its own normal), so a
        # slightly tilted pair separates by the same measure that flagged it; a face that is not
        # quite flat spans a range, and the push clears all of it
        low = {face: min(face.normal.dot(v.co) for v in face.verts) for face in neighbours}
        high = {face: max(face.normal.dot(v.co) for v in face.verts) for face in neighbours}
        group_top = {}
        for face in neighbours:
            if face in group_top:
                continue
            group, stack = [], [face]
            group_top[face] = None
            while stack:
                f = stack.pop()
                group.append(f)
                for g in neighbours[f]:
                    if g not in group_top:
                        group_top[g] = None
                        stack.append(g)
            top = max(high[f] for f in group)
            for f in group:
                group_top[f] = top
        layer = {}
        for face in sorted(neighbours, key=lambda f: (-f.calc_area(), f.index)):
            taken = {layer[g] for g in neighbours[face] if g in layer}
            layer[face] = next(i for i in range(len(taken) + 1) if i not in taken)
        push = {}
        for face, level in layer.items():
            amount = group_top[face] + level * gap - low[face]
            if amount > 1e-7:
                push[face] = amount
        if not push or repeated:
            # Slightly tilted faces can sit a layer apart along their own normals and still fight
            # by the checker's measure (each triangle's plane distance from the origin). Push the
            # smaller face of each pair until its plane clears the other's by GAP on that measure.
            # Such a face is usually a sliver folded over its neighbour, so detach it first: moving
            # it would otherwise drag the neighbour along.
            stalled = {}
            for fa, fb in pairs:
                small, other = (fa, fb) if fa.calc_area() <= fb.calc_area() else (fb, fa)
                amount = other.normal.dot(other.verts[0].co) + gap - small.normal.dot(small.verts[0].co)
                stalled[small] = max(stalled.get(small, 0.0), amount, gap)
            for small, amount in stalled.items():
                if not small.is_valid:
                    continue
                split = bmesh.ops.split(bm, geom=[small], use_only_faces=True)
                for face in (g for g in split['geom'] if isinstance(g, bmesh.types.BMFace)):
                    face.normal_update()
                    n = face.normal.copy()
                    for v in face.verts:
                        v.co += n * amount
                pushed += 1
            continue
        # Detach a pushed face from same-facing neighbours that move by a different amount, or it
        # would tilt them; faces at an angle stay attached and stretch with it
        for vert in {v for face in push for v in face.verts}:
            cuts = []
            for edge in vert.link_edges:
                faces = edge.link_faces
                if len(faces) == 2 and faces[0].normal.dot(faces[1].normal) > SAME_DIR:
                    if abs(push.get(faces[0], 0.0) - push.get(faces[1], 0.0)) > 1e-9:
                        cuts.append(edge)
            if cuts:
                bmesh.utils.vert_separate(vert, cuts)
        # A vertex moves by the largest push per normal direction, summed over directions
        moves = {}
        for face, amount in push.items():
            n = face.normal.copy()
            key = (round(n.x, 3), round(n.y, 3), round(n.z, 3))
            for v in face.verts:
                per_dir = moves.setdefault(v, {})
                if amount > per_dir.get(key, (0.0, None))[0]:
                    per_dir[key] = (amount, n)
        for v, per_dir in moves.items():
            for amount, n in per_dir.values():
                v.co += n * amount
        pushed += len(push)
    else:
        bm.normal_update()
        left = _conflicts(bm)
        if left:
            where = [tuple(round(c, 3) for c in fa.calc_center_median()) for fa, _ in left[:4]]
            raise RuntimeError(f'{obj.name}: {len(left)} z-fighting face pair(s) left after {MAX_ROUNDS} rounds, near {where}')
    bm.to_mesh(obj.data)
    bm.free()
    obj.data.update()
    return pushed
