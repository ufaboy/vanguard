"""Recolour a mesh's corner colours through a source -> target table.

The v4.3.0 monument overhaul (commit b33dc2d3) darkened the landmark colours directly in the
exported GLBs. The landmark scripts keep their original palettes and replay that grade with a
table per object: every corner colour the script writes (glTF linear RGB) maps to the colour
the committed GLB carries. Colours missing from the table stay as they are.

`remap_corner_colors` fails when a table entry matches no corner: the table is tied to the
palette, so regenerate it after changing a model's colours.
"""

TOL = 2e-3


def remap_corner_colors(obj, table, attr_name='Color'):
    """Replaces every corner colour of `obj` found in `table`; returns the recoloured corner count."""
    if not table:
        return 0
    attr = obj.data.color_attributes.get(attr_name)
    if attr is None:
        raise ValueError(f'{obj.name}: no colour attribute {attr_name!r}')
    entries = [(tuple(src), tuple(dst)) for src, dst in table.items()]
    lookup = {}
    for i, (src, _) in enumerate(entries):
        lookup.setdefault(tuple(round(c * 100) for c in src), []).append(i)
    used = set()
    changed = 0
    cache = {}
    for item in attr.data:
        r, g, b, a = item.color
        key = (r, g, b)
        hit = cache.get(key)
        if hit is None:
            hit = -1
            base = (round(r * 100), round(g * 100), round(b * 100))
            for dr in (-1, 0, 1):
                for dg in (-1, 0, 1):
                    for db in (-1, 0, 1):
                        for i in lookup.get((base[0] + dr, base[1] + dg, base[2] + db), ()):
                            src = entries[i][0]
                            if abs(src[0] - r) <= TOL and abs(src[1] - g) <= TOL and abs(src[2] - b) <= TOL:
                                hit = i
            cache[key] = hit
        if hit >= 0:
            used.add(hit)
            item.color = (*entries[hit][1], a)
            changed += 1
    missing = [entries[i][0] for i in range(len(entries)) if i not in used]
    if missing:
        present = sorted({tuple(round(c, 4) for c in item.color[:3]) for item in attr.data})
        raise ValueError(
            f'{obj.name}: {len(missing)} colour remap entr(ies) matched no corner; regenerate the table. '
            f'Unmatched: {missing}; corner colours: {present}'
        )
    return changed
