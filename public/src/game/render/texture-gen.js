/** Procedural canvas textures (bricks, concrete, ground, ice, water, forest and base). */
import * as THREE from '../../../vendor/three/build/three.module.js';
import { GRID_SIZE } from '../constants.js';

export function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export const GENERATED_TEXTURES = Object.freeze([
  'createGroundTexture',
  'createIceTextures',
  'createWaterTextures',
  'createShadowTexture',
]);

/** Texture generators; methods use only `this.maxAnisotropy` and canvas APIs. */
export class TextureGenerator {
  constructor({ maxAnisotropy = 16 } = {}) {
    this.maxAnisotropy = maxAnisotropy;
  }

  configureColorTexture(tex, repeatX = 1, repeatY = 1) {
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = this.maxAnisotropy;
    if (repeatX > 1 || repeatY > 1) {
      tex.wrapS = THREE.RepeatWrapping;
      tex.wrapT = THREE.RepeatWrapping;
      tex.repeat.set(repeatX, repeatY);
    }
    tex.needsUpdate = true;
    return tex;
  }


  createGroundTexture() {
    const size = 256;
    const rand = mulberry32(36);
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = size;
    const ctx = canvas.getContext('2d');

    ctx.fillStyle = '#141d2c';
    ctx.fillRect(0, 0, size, size);

    for (let i = 0; i < 18; i++) {
      const x = 20 + rand() * (size - 40);
      const y = 20 + rand() * (size - 40);
      const r = 18 + rand() * 40;
      const g = ctx.createRadialGradient(x, y, 0, x, y, r);
      g.addColorStop(0, rand() < 0.5 ? 'rgba(40, 52, 70, 0.25)' : 'rgba(6, 10, 18, 0.25)');
      g.addColorStop(1, 'rgba(0, 0, 0, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (let i = 0; i < 2200; i++) {
      const l = 30 + Math.floor(rand() * 60);
      ctx.fillStyle = `rgba(${l}, ${l + 8}, ${l + 22}, ${0.25 + rand() * 0.3})`;
      ctx.fillRect(4 + rand() * (size - 8), 4 + rand() * (size - 8), 1, 1);
    }
    for (let i = 0; i < 26; i++) {
      const l = 60 + Math.floor(rand() * 40);
      ctx.fillStyle = `rgba(${l}, ${l + 6}, ${l + 16}, 0.5)`;
      ctx.beginPath();
      ctx.ellipse(8 + rand() * (size - 16), 8 + rand() * (size - 16), 1 + rand() * 1.5, 0.8 + rand(), rand() * 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(8, 12, 20, 0.35)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(128, 6);
    ctx.lineTo(128, 250);
    ctx.moveTo(6, 128);
    ctx.lineTo(250, 128);
    ctx.stroke();
    ctx.fillStyle = '#0a0f19';
    ctx.fillRect(0, 0, size, 3);
    ctx.fillRect(0, 0, 3, size);
    ctx.fillStyle = 'rgba(70, 88, 112, 0.45)';
    ctx.fillRect(3, 3, size - 3, 1);
    ctx.fillRect(3, 3, 1, size - 3);
    ctx.fillStyle = 'rgba(4, 8, 14, 0.5)';
    ctx.fillRect(0, size - 1, size, 1);
    ctx.fillRect(size - 1, 0, 1, size);
    ctx.fillStyle = 'rgba(71, 85, 105, 0.9)';
    ctx.fillRect(8, 8, 10, 2);
    ctx.fillRect(8, 8, 2, 10);

    return this.configureColorTexture(new THREE.CanvasTexture(canvas), GRID_SIZE, GRID_SIZE);
  }

  createIceTextures() {
    const size = 512;
    const TAU = Math.PI * 2;
    const rand = mulberry32(6174);
    const points = Array.from({ length: 11 }, (_, id) => ({
      id,
      x: rand() * size,
      y: rand() * size,
      frost: rand(),
    }));
    const seamStrength = Array.from({ length: points.length * points.length }, () =>
      rand() < 0.45 ? 1 : 0.18 + rand() * 0.2
    );
    const half = size / 2;
    const wrapD = (d) => {
      const a = Math.abs(d) % size;
      return a > half ? size - a : a;
    };

    const colorCanvas = document.createElement('canvas');
    const roughCanvas = document.createElement('canvas');
    const bumpCanvas = document.createElement('canvas');
    for (const c of [colorCanvas, roughCanvas, bumpCanvas]) c.width = c.height = size;
    const cctx = colorCanvas.getContext('2d');
    const rctx = roughCanvas.getContext('2d');
    const bctx = bumpCanvas.getContext('2d');
    const cImg = cctx.createImageData(size, size);
    const rImg = rctx.createImageData(size, size);
    const bImg = bctx.createImageData(size, size);
    const clear = [94, 151, 187];
    const frost = [226, 241, 248];
    const crackCore = [32, 83, 118];

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        let f1 = Infinity;
        let f2 = Infinity;
        let owner = points[0];
        let second = points[0];
        for (const p of points) {
          const dx = wrapD(x - p.x + 5 * Math.sin(TAU * y / size * 7));
          const dy = wrapD(y - p.y + 5 * Math.sin(TAU * x / size * 5));
          const d = dx * dx + dy * dy;
          if (d < f1) {
            f2 = f1;
            second = owner;
            f1 = d;
            owner = p;
          } else if (d < f2) {
            f2 = d;
            second = p;
          }
        }
        const lo = Math.min(owner.id, second.id);
        const hi = Math.max(owner.id, second.id);
        const seam = seamStrength[lo * points.length + hi];
        const edgeDist = (Math.sqrt(f2) - Math.sqrt(f1)) / 2;
        const u = x / size;
        const v = y / size;
        const patch = 0.5 + 0.25 * Math.sin(TAU * (2 * u + v) + 0.7) + 0.25 * Math.sin(TAU * (u - 3 * v) + 2.1);
        let fr = owner.frost * 0.5 + Math.exp(-edgeDist / 10) * 0.5 * seam + (patch - 0.5) * 0.45;
        fr = Math.max(0, Math.min(1, fr));
        const crack = Math.exp(-edgeDist / 0.7) * seam;
        const rim = Math.exp(-Math.abs(edgeDist - 1.8) / 0.8) * 0.3 * seam;
        const i = (y * size + x) * 4;
        for (let ch = 0; ch < 3; ch++) {
          let c = clear[ch] + (frost[ch] - clear[ch]) * fr;
          c += (255 - c) * rim;
          c += (crackCore[ch] - c) * crack;
          cImg.data[i + ch] = c;
        }
        cImg.data[i + 3] = 255;
        const r = Math.round((0.06 + fr * 0.55 + crack * 0.3) * 255);
        rImg.data[i] = rImg.data[i + 1] = rImg.data[i + 2] = r;
        rImg.data[i + 3] = 255;
        const b = Math.round(200 - crack * 170 + fr * 30);
        bImg.data[i] = bImg.data[i + 1] = bImg.data[i + 2] = b;
        bImg.data[i + 3] = 255;
      }
    }
    cctx.putImageData(cImg, 0, 0);
    rctx.putImageData(rImg, 0, 0);
    bctx.putImageData(bImg, 0, 0);

    const tiled = (fn) => {
      for (const ox of [-size, 0, size]) for (const oy of [-size, 0, size]) fn(ox, oy);
    };

    // Long pressure fractures and their finer branches continue across texture borders.
    const strokeFracture = (points, width) => tiled((ox, oy) => {
      for (const [ctx, ink, lineWidth, shift] of [
        [cctx, 'rgba(24, 66, 98, 0.7)', width + 1.2, 0],
        [cctx, 'rgba(230, 249, 255, 0.9)', width, 1.5],
        [bctx, 'rgba(35, 35, 35, 0.8)', width, 0],
        [rctx, 'rgba(160, 160, 160, 0.9)', width + 2, 0],
      ]) {
        ctx.strokeStyle = ink;
        ctx.lineWidth = lineWidth;
        ctx.lineJoin = 'round';
        ctx.beginPath();
        points.forEach(([x, y], i) => i ? ctx.lineTo(x + ox + shift, y + oy) : ctx.moveTo(x + ox + shift, y + oy));
        ctx.stroke();
      }
    });
    for (let n = 0; n < 5; n++) {
      const points = [[rand() * size, rand() * size]];
      const angle = rand() * TAU;
      for (let i = 0; i < 7; i++) {
        const [x, y] = points.at(-1);
        points.push([x + Math.cos(angle) * 24 + (rand() - 0.5) * 24,
          y + Math.sin(angle) * 24 + (rand() - 0.5) * 24]);
      }
      strokeFracture(points, 1.1);
      for (let i = 2; i < 6; i += 2) {
        const [x, y] = points[i];
        const branchAngle = angle + (i === 2 ? 0.8 : -0.9);
        strokeFracture([[x, y], [x + Math.cos(branchAngle) * 22, y + Math.sin(branchAngle) * 22],
          [x + Math.cos(branchAngle + 0.3) * 45, y + Math.sin(branchAngle + 0.3) * 45]], 0.5);
      }
    }

    for (let n = 0; n < 18; n++) {
      const pts = [[rand() * size, rand() * size]];
      const dir = rand() * TAU;
      for (let s = 0; s < 6; s++) {
        const [px, py] = pts[pts.length - 1];
        pts.push([px + Math.cos(dir) * 5 + (rand() - 0.5) * 6, py + Math.sin(dir) * 5 + (rand() - 0.5) * 6]);
      }
      tiled((ox, oy) => {
        cctx.strokeStyle = 'rgba(235, 248, 255, 0.45)';
        cctx.lineWidth = 0.8;
        cctx.beginPath();
        pts.forEach(([px, py], k) => (k ? cctx.lineTo(px + ox, py + oy) : cctx.moveTo(px + ox, py + oy)));
        cctx.stroke();
      });
    }

    for (let n = 0; n < 7; n++) {
      const cx = rand() * size;
      const cy = rand() * size;
      const radius = 120 + rand() * 260;
      const a0 = rand() * TAU;
      const sweep = 0.25 + rand() * 0.35;
      const lanes = 2 + Math.floor(rand() * 3);
      tiled((ox, oy) => {
        for (let l = 0; l < lanes; l++) {
          const rr = radius + l * 2.5;
          cctx.strokeStyle = 'rgba(230, 244, 252, 0.35)';
          cctx.lineWidth = 1;
          cctx.beginPath();
          cctx.arc(cx + ox, cy + oy, rr, a0, a0 + sweep);
          cctx.stroke();
          rctx.strokeStyle = 'rgba(200, 200, 200, 0.8)';
          rctx.lineWidth = 1.5;
          rctx.beginPath();
          rctx.arc(cx + ox, cy + oy, rr, a0, a0 + sweep);
          rctx.stroke();
          bctx.strokeStyle = 'rgba(120, 120, 120, 0.6)';
          bctx.lineWidth = 1;
          bctx.beginPath();
          bctx.arc(cx + ox, cy + oy, rr, a0, a0 + sweep);
          bctx.stroke();
        }
      });
    }

    for (let n = 0; n < 110; n++) {
      const x = rand() * size;
      const y = rand() * size;
      const r = 0.6 + rand() * 1.8;
      cctx.strokeStyle = 'rgba(225, 242, 252, 0.5)';
      cctx.lineWidth = 0.7;
      cctx.beginPath();
      cctx.arc(x, y, r, 0, TAU);
      cctx.stroke();
    }
    for (let n = 0; n < 90; n++) {
      cctx.fillStyle = `rgba(255, 255, 255, ${0.4 + rand() * 0.5})`;
      cctx.fillRect(rand() * size, rand() * size, 1, 1);
    }

    const plain = (canvas) => {
      const tex = new THREE.CanvasTexture(canvas);
      tex.anisotropy = this.maxAnisotropy;
      tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
      tex.needsUpdate = true;
      return tex;
    };
    const color = this.configureColorTexture(new THREE.CanvasTexture(colorCanvas));
    color.wrapS = color.wrapT = THREE.RepeatWrapping;
    return {
      color,
      rough: plain(roughCanvas),
      bump: plain(bumpCanvas),
    };
  }

  createWaterTextures() {
    const size = 256;
    const TAU = Math.PI * 2;
    const rand = mulberry32(5050);
    const waves = Array.from({ length: 9 }, (_, i) => ({
      kx: Math.floor(rand() * (3 + i)) - Math.floor((1 + i) / 2),
      ky: 2 + i * 2 + Math.floor(rand() * 3),
      amp: 1 / (1 + i * 0.9),
      phase: rand() * TAU,
    }));
    const height = (u, v) =>
      waves.reduce((h, w) => h + w.amp * Math.sin(TAU * (w.kx * u + w.ky * v) + w.phase), 0);
    const caustic = (u, v, k, p) => {
      const wu = u + 0.06 * Math.sin(TAU * (2 * v + p)) + 0.04 * Math.sin(TAU * (3 * u - v + p));
      const wv = v + 0.06 * Math.sin(TAU * (2 * u - p)) + 0.04 * Math.sin(TAU * (u + 3 * v - p));
      const a = 1 - Math.abs(Math.sin(TAU * (k * wu + p)));
      const b = 1 - Math.abs(Math.sin(TAU * (k * wv - p)));
      const c = 1 - Math.abs(Math.sin(TAU * (k * (wu + wv) + p * 2)));
      return Math.pow(a, 10) + Math.pow(b, 10) + Math.pow(c, 12) * 0.7;
    };

    const colorCanvas = document.createElement('canvas');
    const normalCanvas = document.createElement('canvas');
    colorCanvas.width = colorCanvas.height = normalCanvas.width = normalCanvas.height = size;
    const cctx = colorCanvas.getContext('2d');
    const nctx = normalCanvas.getContext('2d');
    const cImg = cctx.createImageData(size, size);
    const nImg = nctx.createImageData(size, size);
    const deep = [8, 44, 78];
    const shallow = [22, 104, 146];
    const light = [150, 220, 245];
    const heights = new Float32Array(size * size);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) heights[y * size + x] = height(x / size, y / size);
    }

    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const u = x / size;
        const v = y / size;
        const i = (y * size + x) * 4;
        const depth = 0.5 + 0.22 * Math.sin(TAU * (u + 2 * v) + 1.3) + 0.18 * Math.sin(TAU * (3 * u - v) + 0.4);
        const cs = Math.min(1, caustic(u, v, 3, 0.17) * 0.55 + caustic(u, v, 5, 0.61) * 0.3);
        for (let ch = 0; ch < 3; ch++) {
          const base = deep[ch] + (shallow[ch] - deep[ch]) * depth;
          cImg.data[i + ch] = Math.min(255, base + (light[ch] - base) * cs * 0.45);
        }
        cImg.data[i + 3] = 255;

        const h = heights[y * size + x];
        const dx = (heights[y * size + ((x + 1) % size)] - h) * 3.5;
        const dy = (heights[((y + 1) % size) * size + x] - h) * 3.5;
        const len = Math.hypot(dx, dy, 1);
        nImg.data[i] = 128 + (-dx / len) * 127;
        nImg.data[i + 1] = 128 + (dy / len) * 127;
        nImg.data[i + 2] = 128 + (1 / len) * 127;
        nImg.data[i + 3] = 255;
      }
    }
    cctx.putImageData(cImg, 0, 0);
    nctx.putImageData(nImg, 0, 0);

    for (let n = 0; n < 40; n++) {
      const x = rand() * size;
      const y = rand() * size;
      const g = cctx.createRadialGradient(x, y, 0, x, y, 2.5);
      g.addColorStop(0, 'rgba(235, 250, 255, 0.55)');
      g.addColorStop(1, 'rgba(235, 250, 255, 0)');
      cctx.fillStyle = g;
      cctx.fillRect(x - 3, y - 3, 6, 6);
    }

    const color = this.configureColorTexture(new THREE.CanvasTexture(colorCanvas));
    color.wrapS = color.wrapT = THREE.RepeatWrapping;
    const normal = new THREE.CanvasTexture(normalCanvas);
    normal.wrapS = normal.wrapT = THREE.RepeatWrapping;
    normal.anisotropy = this.maxAnisotropy;
    normal.needsUpdate = true;
    return { color, normal };
  }

  createShadowTexture() {
    const canvas = document.createElement('canvas');
    canvas.width = 128;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');

    const grad = ctx.createRadialGradient(64, 64, 8, 64, 64, 60);
    grad.addColorStop(0, 'rgba(0, 0, 0, 0.65)');
    grad.addColorStop(0.65, 'rgba(0, 0, 0, 0.28)');
    grad.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);

    const tex = new THREE.CanvasTexture(canvas);
    tex.needsUpdate = true;
    return tex;
  }


}

const TEXTURE_PROPS = [
  'name', 'wrapS', 'wrapT', 'magFilter', 'minFilter', 'anisotropy', 'colorSpace',
  'generateMipmaps', 'rotation', 'matrixAutoUpdate',
];

/** Worker side: converts a generator result into a transferable description. */
export async function serializeGenerated(value, state) {
  if (value === null || typeof value !== 'object') return value;
  if (value.isTexture) {
    if (state.ids.has(value)) return { __textureRef: state.ids.get(value) };
    const id = state.ids.size;
    state.ids.set(value, id);
    let bitmap = state.bitmaps.get(value.image);
    if (!bitmap) {
      bitmap = await createImageBitmap(value.image, {
        imageOrientation: value.flipY ? 'flipY' : 'from-image',
        premultiplyAlpha: 'none',
        colorSpaceConversion: 'none',
      });
      state.bitmaps.set(value.image, bitmap);
      state.transfer.push(bitmap);
    }
    const props = {};
    for (const key of TEXTURE_PROPS) props[key] = value[key];
    return {
      __texture: id,
      bitmap,
      props,
      repeat: value.repeat.toArray(),
      offset: value.offset.toArray(),
      center: value.center.toArray(),
    };
  }
  if (Array.isArray(value)) return Promise.all(value.map((v) => serializeGenerated(v, state)));
  if (Object.getPrototypeOf(value) !== Object.prototype) {
    throw new Error(`cannot transfer ${value.constructor?.name || typeof value}`);
  }
  const out = {};
  for (const [key, v] of Object.entries(value)) out[key] = await serializeGenerated(v, state);
  return out;
}

/** Main-thread side: rebuilds THREE textures from serializeGenerated() output. */
function deserializeGenerated(value, textures = new Map()) {
  if (value === null || typeof value !== 'object') return value;
  if (value.__textureRef !== undefined) return textures.get(value.__textureRef);
  if (value.__texture !== undefined) {
    const tex = new THREE.Texture(value.bitmap);
    Object.assign(tex, value.props);
    tex.flipY = false;
    tex.repeat.fromArray(value.repeat);
    tex.offset.fromArray(value.offset);
    tex.center.fromArray(value.center);
    tex.needsUpdate = true;
    textures.set(value.__texture, tex);
    return tex;
  }
  if (Array.isArray(value)) return value.map((v) => deserializeGenerated(v, textures));
  const out = {};
  for (const [key, v] of Object.entries(value)) out[key] = deserializeGenerated(v, textures);
  return out;
}

/** Runs every generator in texture-worker.js and resolves to ModelFactory's `pregenerated`. */
export function pregenerateTextures({ timeoutMs = 8000 } = {}) {
  if (typeof Worker === 'undefined' || typeof OffscreenCanvas === 'undefined') return Promise.resolve(null);
  return new Promise((resolve) => {
    let worker;
    const finish = (result) => {
      clearTimeout(timer);
      worker?.terminate();
      resolve(result);
    };
    const timer = setTimeout(() => finish(null), timeoutMs);
    try {
      worker = new Worker(new URL('./texture-worker.js', import.meta.url), { type: 'module' });
    } catch {
      finish(null);
      return;
    }
    worker.onerror = () => finish(null);
    worker.onmessage = ({ data }) => {
      const textures = new Map();
      const pregenerated = {};
      for (const [name, result] of Object.entries(data.results)) {
        if (result && !result.__error) pregenerated[name] = deserializeGenerated(result, textures);
        else console.warn(`Texture generator ${name} fell back to the main thread:`, result?.__error);
      }
      finish(pregenerated);
    };
    worker.postMessage({});
  });
}
