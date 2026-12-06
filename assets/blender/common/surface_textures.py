"""Seamless detail textures and textured materials for procedural world-prop builds.

Used by props/build_props.py and hq_bases/build_hq_bases.py. Every texture is generated with
numpy from periodic (FFT-filtered) noise and stroke patterns, so it tiles without seams, and is
packed into the .blend before export.

Textures are shared per surface *kind* (needles, bark, wood, paint, steel, ...): each kind is one
neutral, bright base-colour map plus one tangent-space normal map. A material multiplies the
shared map by its own colour (exported as glTF baseColorFactor), so twenty materials of four
kinds ship only eight images, and runtime tinting (`material.color`) keeps working.

Roughness stays a per-material constant: the game adds roughness breakup in the shader
(render/prop-finish.js).

UVs are written by `apply_uvs(bm, materials)` per face from the material's UV mode:
  'box' - object-space box projection (side faces keep v pointing up)
  'cyl' - cylindrical projection around the object's vertical axis (tree crowns, trunks)
"""

import math

import bpy
import numpy as np

TEX_SIZE = 256
# Linear mean of a detail map; material colours are divided by it so the textured surface keeps
# the material's authored brightness on average.
DETAIL_MEAN = 0.78

_cache = {}


# ---------------------------------------------------------------------------
# Periodic noise and drawing helpers
# ---------------------------------------------------------------------------

def _rng(seed):
    return np.random.default_rng(seed)


def periodic_noise(seed, beta=2.0, stretch_u=1.0, stretch_v=1.0, size=TEX_SIZE, low_cut=1.0):
    """Tileable 1/f^beta noise in [0, 1]; stretch > 1 elongates features along that axis."""
    rng = _rng(seed)
    white = rng.standard_normal((size, size))
    fy = np.fft.fftfreq(size)[:, None] * size / stretch_v
    fx = np.fft.fftfreq(size)[None, :] * size / stretch_u
    f = np.sqrt(fx * fx + fy * fy)
    f[0, 0] = 1.0
    amp = 1.0 / np.power(np.maximum(f, low_cut), beta / 2.0)
    amp[0, 0] = 0.0
    out = np.real(np.fft.ifft2(np.fft.fft2(white) * amp))
    out -= out.min()
    return out / max(out.max(), 1e-6)


def _stamp_line(height, x0, y0, x1, y1, value, width=1.0):
    """Max-blends a soft line into a tileable height map (coordinates wrap)."""
    size = height.shape[0]
    steps = int(max(abs(x1 - x0), abs(y1 - y0)) * 1.6) + 1
    r = max(1, int(math.ceil(width)))
    for i in range(steps + 1):
        t = i / steps
        cx = x0 + (x1 - x0) * t
        cy = y0 + (y1 - y0) * t
        for oy in range(-r, r + 1):
            for ox in range(-r, r + 1):
                d = math.hypot(ox, oy) / (width + 0.5)
                if d > 1.0:
                    continue
                px = int(cx + ox) % size
                py = int(cy + oy) % size
                v = value * (1.0 - d * d)
                if v > height[py, px]:
                    height[py, px] = v


def _normal_from_height(height, strength):
    """Tangent-space (OpenGL / glTF, +Y = +v) normal map from a tileable height field."""
    dx = (np.roll(height, -1, axis=1) - np.roll(height, 1, axis=1)) * 0.5
    dy = (np.roll(height, -1, axis=0) - np.roll(height, 1, axis=0)) * 0.5
    nx = -dx * strength
    ny = -dy * strength
    nz = np.ones_like(height)
    inv = 1.0 / np.sqrt(nx * nx + ny * ny + nz * nz)
    return np.stack((nx * inv * 0.5 + 0.5, ny * inv * 0.5 + 0.5, nz * inv * 0.5 + 0.5), axis=-1)


def _to_srgb(lin):
    lin = np.clip(lin, 0.0, 1.0)
    return np.where(lin <= 0.0031308, lin * 12.92, 1.055 * np.power(lin, 1.0 / 2.4) - 0.055)


def _normalize_mean(color):
    """Scales a linear RGB map so its luminance mean is DETAIL_MEAN (and nothing exceeds 1)."""
    lum = (color[..., 0] * 0.2126 + color[..., 1] * 0.7152 + color[..., 2] * 0.0722).mean()
    color = color * (DETAIL_MEAN / max(lum, 1e-4))
    peak = color.max()
    return color / peak if peak > 1.0 else color


# ---------------------------------------------------------------------------
# Surface kinds: each returns (linear RGB detail map, height map, normal strength)
# Arrays are indexed [row, column] = [v, u]; row 0 is the bottom of the image (Blender order).
# ---------------------------------------------------------------------------

def _gen_needles(seed):
    """Conifer crown: drooping needle sprays in tiers, darker under each tier."""
    size = TEX_SIZE
    rng = _rng(seed)
    height = np.zeros((size, size))
    tiers = 4
    tier_h = size / tiers
    for t in range(tiers):
        top = (t + 1) * tier_h
        for _ in range(70):
            cx = rng.uniform(0, size)
            cy = top - rng.uniform(0.05, 0.35) * tier_h
            length = tier_h * rng.uniform(0.45, 0.85)
            lean = rng.uniform(-10, 10)
            lit = rng.uniform(0.55, 1.0)
            _stamp_line(height, cx, cy, cx + lean, cy - length * 0.85, 0.35 * lit, 0.8)
            for _ in range(16):
                a = rng.uniform()
                bx = cx + lean * a
                by = cy - length * 0.85 * a
                side = -1 if rng.uniform() < 0.5 else 1
                nl = rng.uniform(4, 10)
                _stamp_line(height, bx, by, bx + side * nl * 0.8, by - nl * 0.75, lit * rng.uniform(0.7, 1.0), 0.6)
    v = (np.arange(size)[:, None] % tier_h) / tier_h  # 0 at tier bottom, 1 at tier top
    shade = 0.55 + 0.45 * np.clip(1.0 - np.abs(v - 0.62) * 1.4, 0.0, 1.0)
    grain = periodic_noise(seed + 1, beta=1.2)
    lum = (0.25 + 0.75 * height) * shade * (0.85 + 0.3 * grain)
    color = np.stack((lum * 0.78, lum * 1.0, lum * 0.72), axis=-1)
    tips = (height > 0.8)[..., None]
    color = np.where(tips, color * np.array([1.18, 1.08, 0.82]), color)
    return color, height * 0.7 + grain * 0.3, 4.0


def _gen_bark(seed):
    """Vertical fissured bark with a few lichen blotches."""
    ridges = periodic_noise(seed, beta=2.4, stretch_u=1.0, stretch_v=7.0)
    fine = periodic_noise(seed + 1, beta=1.4, stretch_v=3.0)
    height = np.clip((ridges - 0.35) * 1.8, 0.0, 1.0) * 0.8 + fine * 0.2
    lum = 0.45 + 0.55 * height
    color = np.stack((lum, lum * 0.82, lum * 0.66), axis=-1)
    lichen = periodic_noise(seed + 2, beta=2.6)
    moss = np.clip((lichen - 0.72) * 4.0, 0.0, 0.5)[..., None]
    color = color * (1 - moss) + np.array([0.62, 0.72, 0.42]) * lum[..., None] * moss
    return color, height, 3.5


def _gen_wood(seed):
    """Sawn plank grain running along u, with knots and weathering."""
    size = TEX_SIZE
    grain = periodic_noise(seed, beta=2.0, stretch_u=12.0, stretch_v=1.0)
    rings = 0.5 + 0.5 * np.sin(grain * 38.0)
    fine = periodic_noise(seed + 1, beta=1.2, stretch_u=6.0)
    rng = _rng(seed + 2)
    yy, xx = np.mgrid[0:size, 0:size]
    knots = np.zeros((size, size))
    for _ in range(3):
        kx, ky, r = rng.uniform(0, size), rng.uniform(0, size), rng.uniform(4, 8)
        dx = (xx - kx + size / 2) % size - size / 2
        dy = (yy - ky + size / 2) % size - size / 2
        knots = np.maximum(knots, np.clip(1.0 - np.hypot(dx / 1.6, dy) / r, 0.0, 1.0))
    height = rings * 0.5 + fine * 0.5 - knots * 0.4
    lum = 0.62 + 0.3 * rings + 0.15 * fine - 0.35 * knots
    weather = periodic_noise(seed + 3, beta=2.8)
    lum *= 0.85 + 0.25 * weather
    color = np.stack((lum, lum * 0.84, lum * 0.68), axis=-1)
    return color, height, 2.5


def _gen_paint(seed):
    """Near-white painted metal: soft mottling, scratches and a few chips. Neutral so tints stay true."""
    size = TEX_SIZE
    rng = _rng(seed)
    mottle = periodic_noise(seed, beta=2.6)
    fine = periodic_noise(seed + 1, beta=1.0)
    scratches = np.zeros((size, size))
    for _ in range(26):
        x, y = rng.uniform(0, size, 2)
        a = rng.uniform(0, math.pi)
        length = rng.uniform(10, 46)
        _stamp_line(scratches, x, y, x + math.cos(a) * length, y + math.sin(a) * length, rng.uniform(0.5, 1.0), 0.5)
    chips = np.clip((periodic_noise(seed + 2, beta=2.2) - 0.86) * 8.0, 0.0, 1.0)
    lum = 0.9 + 0.1 * mottle + 0.04 * fine - 0.25 * scratches - 0.45 * chips
    color = np.stack((lum, lum, lum * 0.98), axis=-1)
    height = 0.6 + 0.1 * fine - 0.3 * scratches - 0.5 * chips
    return color, height, 2.0


def _gen_steel(seed):
    """Weathered steel: brushed streaks, grime and small rust spots."""
    brushed = periodic_noise(seed, beta=1.0, stretch_u=14.0)
    grime = periodic_noise(seed + 1, beta=2.6)
    rust_n = periodic_noise(seed + 2, beta=2.2)
    rust = np.clip((rust_n - 0.74) * 5.0, 0.0, 0.8)[..., None]
    lum = 0.72 + 0.18 * brushed + 0.2 * grime
    color = np.stack((lum, lum, lum * 1.02), axis=-1)
    color = color * (1 - rust) + np.array([0.95, 0.58, 0.36]) * lum[..., None] * rust
    height = brushed * 0.3 + rust[..., 0] * 0.6
    return color, height, 1.6


def _gen_corrugated(seed):
    """Corrugated sheet roof: ridges along v, streaked weathering."""
    size = TEX_SIZE
    u = np.arange(size)[None, :] / size
    ridges = np.broadcast_to(0.5 + 0.5 * np.sin(u * math.tau * 8.0), (size, size))
    streaks = periodic_noise(seed, beta=1.6, stretch_v=10.0)
    grime = periodic_noise(seed + 1, beta=2.6)
    lum = 0.7 + 0.12 * ridges + 0.12 * streaks + 0.12 * grime
    color = np.stack((lum, lum, lum * 1.02), axis=-1)
    return color, ridges * 0.9 + streaks * 0.1, 5.0


def _gen_concrete(seed):
    """Cast concrete / broken masonry: blotches, pores and hairline cracks."""
    size = TEX_SIZE
    rng = _rng(seed)
    blotch = periodic_noise(seed, beta=2.8)
    fine = periodic_noise(seed + 1, beta=0.9)
    pores = np.clip((periodic_noise(seed + 2, beta=0.4) - 0.8) * 6.0, 0.0, 1.0)
    cracks = np.zeros((size, size))
    for _ in range(5):
        x, y = rng.uniform(0, size, 2)
        a = rng.uniform(0, math.tau)
        for _ in range(14):
            nx = x + math.cos(a) * 5
            ny = y + math.sin(a) * 5
            _stamp_line(cracks, x, y, nx, ny, 1.0, 0.45)
            x, y, a = nx, ny, a + rng.uniform(-0.6, 0.6)
    lum = 0.78 + 0.16 * blotch + 0.1 * fine - 0.3 * pores - 0.35 * cracks
    color = np.stack((lum, lum * 0.99, lum * 0.96), axis=-1)
    height = 0.5 + 0.3 * fine + 0.2 * blotch - 0.6 * pores - 0.6 * cracks
    return color, height, 2.5


def _gen_asphalt(seed):
    """Fine aggregate speckle for aprons and pads."""
    speck = periodic_noise(seed, beta=0.3)
    blotch = periodic_noise(seed + 1, beta=2.8)
    stones = np.clip((speck - 0.62) * 3.0, 0.0, 1.0)
    lum = 0.72 + 0.18 * blotch + 0.22 * stones - 0.12 * (1 - speck)
    color = np.stack((lum, lum, lum * 1.01), axis=-1)
    return color, speck * 0.7 + blotch * 0.3, 2.2


_KINDS = {
    'needles': _gen_needles,
    'bark': _gen_bark,
    'wood': _gen_wood,
    'paint': _gen_paint,
    'steel': _gen_steel,
    'corrugated': _gen_corrugated,
    'concrete': _gen_concrete,
    'asphalt': _gen_asphalt,
}


def _image(name, rgb, srgb):
    size = rgb.shape[0]
    img = bpy.data.images.new(name, size, size, alpha=False, float_buffer=False)
    img.colorspace_settings.name = 'sRGB' if srgb else 'Non-Color'
    px = np.ones((size, size, 4), dtype=np.float32)
    px[..., :3] = rgb
    img.pixels.foreach_set(px.ravel())
    img.update()
    img.pack()
    return img


def kind_images(kind, seed=None):
    """Shared (base colour, normal) images for a surface kind; generated once per build."""
    if kind in _cache:
        return _cache[kind]
    gen = _KINDS[kind]
    # Stable per-kind seed (Python's hash() is salted per process)
    color, height, strength = gen(seed if seed is not None else sum(map(ord, kind)) * 131 + 17)
    color = _normalize_mean(color)
    col_img = _image(f'detail_{kind}_basecolor', _to_srgb(color), True)
    nrm_img = _image(f'detail_{kind}_normal', _normal_from_height(height, strength), False)
    _cache[kind] = (col_img, nrm_img)
    return _cache[kind]


# ---------------------------------------------------------------------------
# Materials
# ---------------------------------------------------------------------------

def _lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_linear(hex_color):
    return tuple(_lin(((hex_color >> s) & 0xFF) / 255.0) for s in (16, 8, 0))


def detail_material(name, kind, hex_color, roughness=0.75, metallic=0.1, uv='box', scale=1.0,
                    normal_strength=1.0, emissive_hex=None, emissive_strength=1.0):
    """Principled material whose base colour is the shared `kind` detail map x `hex_color`.

    `kind=None` makes a plain colour material (lamps, glass, glow parts). `scale` is texture
    repeats per Blender unit; `uv` picks the projection used by apply_uvs.
    """
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get('Principled BSDF')
    bsdf.inputs['Roughness'].default_value = roughness
    bsdf.inputs['Metallic'].default_value = metallic
    lin = hex_linear(hex_color)
    if emissive_hex is not None:
        bsdf.inputs['Emission Color'].default_value = (*hex_linear(emissive_hex), 1.0)
        bsdf.inputs['Emission Strength'].default_value = emissive_strength
    mat['uv_mode'] = uv
    mat['uv_scale'] = scale
    if kind is None:
        bsdf.inputs['Base Color'].default_value = (*lin, 1.0)
        return mat
    col_img, nrm_img = kind_images(kind)
    # The detail map averages DETAIL_MEAN, so lift the factor to keep the authored brightness
    factor = tuple(min(1.0, c / DETAIL_MEAN) for c in lin)
    t_col = nt.nodes.new('ShaderNodeTexImage')
    t_col.image = col_img
    mix = nt.nodes.new('ShaderNodeMix')
    mix.data_type = 'RGBA'
    mix.blend_type = 'MULTIPLY'
    mix.inputs['Factor'].default_value = 1.0
    col_in = [i for i in mix.inputs if i.type == 'RGBA']
    col_out = next(o for o in mix.outputs if o.type == 'RGBA')
    col_in[1].default_value = (*factor, 1.0)
    nt.links.new(t_col.outputs['Color'], col_in[0])
    nt.links.new(col_out, bsdf.inputs['Base Color'])
    t_nrm = nt.nodes.new('ShaderNodeTexImage')
    t_nrm.image = nrm_img
    nmap = nt.nodes.new('ShaderNodeNormalMap')
    nmap.inputs['Strength'].default_value = normal_strength
    nt.links.new(t_nrm.outputs['Color'], nmap.inputs['Color'])
    nt.links.new(nmap.outputs['Normal'], bsdf.inputs['Normal'])
    return mat


# ---------------------------------------------------------------------------
# UVs
# ---------------------------------------------------------------------------

def apply_uvs(bm, materials):
    """Writes per-face UVs from each face's material UV mode (object space, Blender z up)."""
    uv_layer = bm.loops.layers.uv.verify()
    for f in bm.faces:
        mat = materials[f.material_index] if f.material_index < len(materials) else None
        mode = mat.get('uv_mode', 'box') if mat else 'box'
        s = float(mat.get('uv_scale', 1.0)) if mat else 1.0
        if mode == 'cyl':
            us = []
            for loop in f.loops:
                co = loop.vert.co
                us.append((math.atan2(co.y, co.x) / math.tau) % 1.0)
            # Faces straddling the seam: unwrap so u stays continuous across the face
            if max(us) - min(us) > 0.5:
                us = [u + 1.0 if u < 0.5 else u for u in us]
            # Cap faces (flat, facing up/down) fall back to a planar projection
            if abs(f.normal.z) > 0.9:
                for loop in f.loops:
                    co = loop.vert.co
                    loop[uv_layer].uv = (co.x * s, co.y * s)
                continue
            repeats = max(1, round(s * 2))
            for loop, u in zip(f.loops, us):
                loop[uv_layer].uv = (u * repeats, loop.vert.co.z * s)
            continue
        n = f.normal
        ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
        for loop in f.loops:
            co = loop.vert.co
            if az >= ax and az >= ay:
                uv = (co.x, co.y)
            elif ax >= ay:
                uv = (co.y if n.x > 0 else -co.y, co.z)
            else:
                uv = (-co.x if n.y > 0 else co.x, co.z)
            loop[uv_layer].uv = (uv[0] * s, uv[1] * s)
