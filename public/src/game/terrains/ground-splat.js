/**
 * GPU Ground Splatmap System: packs all organic ground surface textures into a
 * single 4x2 atlas and maintains two 40x40 RGBA weight DataTextures for the
 * arena ground mesh.
 */

import * as THREE from 'three';
import { TileType } from '../types.js';
import { createSandCanvas } from './sand.js';

const SPLAT_SLOTS = Object.freeze({
  [TileType.GRASS]: 0,
  [TileType.GRAVEL]: 1,
  [TileType.SNOW]: 2,
  [TileType.MUD]: 3,
  [TileType.STONE]: 4,
  [TileType.SAND]: 5,
  [TileType.SWAMP]: 6,
  [TileType.ASH]: 7,
});

function makeRng(initialSeed) {
  let seed = initialSeed >>> 0;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function wrapDraw(size, fn) {
  for (const ox of [-size, 0, size]) {
    for (const oy of [-size, 0, size]) {
      fn(ox, oy);
    }
  }
}

function drawSoftBlotch(ctx, x, y, r, innerColor, size) {
  wrapDraw(size, (ox, oy) => {
    const cx = x + ox;
    const cy = y + oy;
    if (cx + r < 0 || cx - r > size || cy + r < 0 || cy - r > size) return;
    const g = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, innerColor);
    g.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
  });
}

function drawGrassSlot(ctx, size) {
  ctx.fillStyle = '#314a28';
  ctx.fillRect(0, 0, size, size);
  const rand = makeRng(7711);

  // Subtle soil/clover patches for natural tonal depth
  for (let i = 0; i < 85; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const r = 12 + rand() * 26;
    const fill = i % 5 === 0
      ? 'rgba(54, 48, 32, 0.30)'
      : i % 2 === 0
        ? 'rgba(68, 102, 48, 0.34)'
        : 'rgba(34, 54, 26, 0.38)';
    drawSoftBlotch(ctx, px, py, r, fill, size);
  }

  // Multi-tone directional grass blade tufts
  for (let i = 0; i < 240; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const blades = 2 + (i % 3);
    wrapDraw(size, (ox, oy) => {
      if (px + ox < -10 || px + ox > size + 10 || py + oy < -10 || py + oy > size + 10) return;
      for (let b = 0; b < blades; b++) {
        const lean = (b - 1) * 2.2 + (rand() - 0.5) * 1.4;
        const h = 4 + rand() * 4;
        ctx.strokeStyle = b === 0
          ? 'rgba(30, 48, 22, 0.55)'
          : i % 3 === 0
            ? 'rgba(104, 146, 68, 0.52)'
            : 'rgba(64, 96, 46, 0.48)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.moveTo(px + ox + b * 1.5, py + oy);
        ctx.lineTo(px + ox + b * 1.5 + lean, py + oy - h);
        ctx.stroke();
      }
    });
  }
}

function drawGravelSlot(ctx, size) {
  ctx.fillStyle = '#5c5a52';
  ctx.fillRect(0, 0, size, size);
  const rand = makeRng(5519);
  for (let i = 0; i < 65; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const r = 10 + rand() * 20;
    const fill = i % 2 === 0 ? 'rgba(102, 98, 90, 0.24)' : 'rgba(54, 52, 46, 0.28)';
    drawSoftBlotch(ctx, px, py, r, fill, size);
  }
  // Multi-scale pebbles with drop shadow + lit top-left facet (wrapped across tile borders)
  for (let i = 0; i < 680; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const rx = 1.6 + rand() * 2.4;
    const ry = 1.2 + rand() * 1.8;
    const ang = rand() * Math.PI;
    const baseFill = i % 3 === 0 ? '#948f83' : i % 3 === 1 ? '#78746a' : '#a8a296';
    const bound = rx + 2;
    wrapDraw(size, (ox, oy) => {
      const cx = px + ox;
      const cy = py + oy;
      if (cx + bound < 0 || cx - bound > size || cy + bound < 0 || cy - bound > size) return;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(ang);
      ctx.fillStyle = 'rgba(28, 27, 24, 0.55)';
      ctx.beginPath();
      ctx.ellipse(0.8, 0.9, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = baseFill;
      ctx.beginPath();
      ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(220, 215, 205, 0.35)';
      ctx.beginPath();
      ctx.ellipse(-rx * 0.25, -ry * 0.25, rx * 0.45, ry * 0.4, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    });
  }
}

function drawSnowSlot(ctx, size) {
  const img = ctx.createImageData(size, size);
  const data = img.data;
  const twoPi = Math.PI * 2;
  // Wind-sculpted sastrugi drifts + fine frost grain
  for (let y = 0; y < size; y++) {
    const v = y / size;
    for (let x = 0; x < size; x++) {
      const u = x / size;
      const wind = (u * 2 + v) * twoPi;
      const cross = (v * 2 - u) * twoPi;
      const drift = Math.sin(wind + 0.35 * Math.sin(cross)) * 10
        + Math.sin(wind * 2.0 + 1.1) * 5
        + Math.cos(cross * 2.0) * 4;
      const crest = Math.pow(Math.max(0, Math.cos(wind + 0.4)), 4) * 14;
      let h = Math.imul(x * 374761393 + y * 668265263, 1274126177) >>> 0;
      h ^= h >>> 13;
      const grain = ((h & 255) / 255 - 0.5) * 8;
      const val = drift + crest + grain;
      const idx = (y * size + x) * 4;
      data[idx] = Math.max(165, Math.min(248, 204 + val * 0.85));
      data[idx + 1] = Math.max(175, Math.min(251, 214 + val * 0.90));
      data[idx + 2] = Math.max(190, Math.min(255, 228 + val * 0.80));
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  const rand = makeRng(4421);
  for (let i = 0; i < 140; i++) {
    const px = rand() * size;
    const py = rand() * size;
    ctx.fillStyle = 'rgba(255, 255, 255, 0.65)';
    ctx.fillRect(px, py, 1.5, 1.5);
  }
}

function drawMudSlot(ctx, size) {
  ctx.fillStyle = '#382a1d';
  ctx.fillRect(0, 0, size, size);
  const rand = makeRng(6617);

  for (let i = 0; i < 140; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const rad = 8 + rand() * 20;
    const raised = i % 2 === 0;
    drawSoftBlotch(ctx, px, py, rad, raised ? 'rgba(84, 63, 42, 0.34)' : 'rgba(30, 21, 13, 0.40)', size);
  }

  // Periodic diagonal tank ruts (dy == size ensures seamless wrapping across tile borders)
  const ruts = [
    { y0: size * 0.14, w: 14, phase: 0.4 },
    { y0: size * 0.34, w: 14, phase: 1.9 },
    { y0: size * 0.66, w: 12, phase: 3.7 },
    { y0: size * 0.84, w: 12, phase: 5.1 },
  ];
  for (const rut of ruts) {
    const steps = 28;
    wrapDraw(size, (ox, oy) => {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.lineJoin = 'round';
      const trace = () => {
        ctx.beginPath();
        for (let s = 0; s <= steps; s++) {
          const t = s / steps;
          const x = ox + t * size;
          const y = oy + rut.y0 + t * size + Math.sin(t * Math.PI * 2 + rut.phase) * 5;
          if (s === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
      };
      trace();
      ctx.strokeStyle = 'rgba(92, 70, 47, 0.50)';
      ctx.lineWidth = rut.w * 1.45;
      ctx.stroke();
      trace();
      ctx.strokeStyle = 'rgba(26, 18, 11, 0.68)';
      ctx.lineWidth = rut.w * 0.82;
      ctx.stroke();
      ctx.restore();
    });
  }

  const puddles = [
    { x: size * 0.25, y: size * 0.29, rx: 28, ry: 16, rot: 0.35 },
    { x: size * 0.72, y: size * 0.59, rx: 32, ry: 18, rot: -0.25 },
    { x: size * 0.44, y: size * 0.83, rx: 22, ry: 13, rot: 0.15 },
  ];
  for (const p of puddles) {
    wrapDraw(size, (ox, oy) => {
      const cx = p.x + ox;
      const cy = p.y + oy;
      if (cx + p.rx * 1.4 < 0 || cx - p.rx * 1.4 > size || cy + p.rx * 1.4 < 0 || cy - p.rx * 1.4 > size) return;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(p.rot);
      ctx.scale(1, p.ry / p.rx);
      const g = ctx.createRadialGradient(0, 0, p.rx * 0.1, 0, 0, p.rx * 1.35);
      g.addColorStop(0, 'rgba(22, 24, 22, 0.92)');
      g.addColorStop(0.62, 'rgba(28, 25, 20, 0.82)');
      g.addColorStop(0.85, 'rgba(34, 24, 15, 0.55)');
      g.addColorStop(1, 'rgba(34, 24, 15, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, p.rx * 1.35, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(130, 155, 168, 0.20)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(-p.rx * 0.1, -p.rx * 0.1, p.rx * 0.65, 0.3, Math.PI * 1.05);
      ctx.stroke();
      ctx.restore();
    });
  }

  for (let i = 0; i < 420; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const s = 1 + rand() * 2;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(104, 80, 54, 0.45)' : 'rgba(22, 16, 10, 0.4)';
    ctx.fillRect(px, py, s, s);
  }
}

function drawStoneSlot(ctx, size) {
  const rand = makeRng(8822);
  const cells = 6;
  const cellSize = size / cells;
  const pts = [];
  for (let gy = 0; gy < cells; gy++) {
    for (let gx = 0; gx < cells; gx++) {
      pts.push({
        x: (gx + 0.15 + rand() * 0.7) * cellSize,
        y: (gy + 0.15 + rand() * 0.7) * cellSize,
        tone: (rand() - 0.5) * 26,
        warm: (rand() - 0.5) * 10,
      });
    }
  }

  const img = ctx.createImageData(size, size);
  const data = img.data;
  for (let py = 0; py < size; py++) {
    const gy = Math.floor(py / cellSize);
    for (let px = 0; px < size; px++) {
      const gx = Math.floor(px / cellSize);
      let d1 = 1e9;
      let d2 = 1e9;
      let best = pts[0];
      for (let oy = -1; oy <= 1; oy++) {
        const ny = (gy + oy + cells) % cells;
        for (let ox = -1; ox <= 1; ox++) {
          const nx = (gx + ox + cells) % cells;
          const p = pts[ny * cells + nx];
          let dx = p.x - px;
          let dy = p.y - py;
          if (dx > size * 0.5) dx -= size;
          else if (dx < -size * 0.5) dx += size;
          if (dy > size * 0.5) dy -= size;
          else if (dy < -size * 0.5) dy += size;
          const d = Math.hypot(dx, dy);
          if (d < d1) {
            d2 = d1;
            d1 = d;
            best = p;
          } else if (d < d2) {
            d2 = d;
          }
        }
      }

      let h = Math.imul(px * 374761393 + py * 668265263, 1274126177) >>> 0;
      h ^= h >>> 13;
      const grain = ((h & 255) / 255 - 0.5) * 22;
      const edge = d2 - d1;
      const seam = edge < 2.2 ? edge / 2.2 : 1;
      const bevel = Math.min(1, edge / 9);
      const base = 94 + best.tone + grain * 0.75 + (bevel - 0.5) * 14;
      const seamShade = 0.42 + 0.58 * seam;

      const idx = (py * size + px) * 4;
      data[idx] = Math.max(24, Math.min(220, (base + best.warm) * seamShade));
      data[idx + 1] = Math.max(24, Math.min(220, (base + 2) * seamShade));
      data[idx + 2] = Math.max(26, Math.min(225, (base + 5 - best.warm * 0.5) * seamShade));
      data[idx + 3] = 255;
    }
  }
  ctx.putImageData(img, 0, 0);

  for (let i = 0; i < 14; i++) {
    let sx = rand() * size;
    let sy = rand() * size;
    let ang = rand() * Math.PI * 2;
    ctx.strokeStyle = 'rgba(28, 30, 34, 0.48)';
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    for (let s = 0; s < 4; s++) {
      ang += (rand() - 0.5) * 0.9;
      sx += Math.cos(ang) * (7 + rand() * 10);
      sy += Math.sin(ang) * (7 + rand() * 10);
      ctx.lineTo(sx, sy);
    }
    ctx.stroke();
  }
}

function drawSwampSlot(ctx, size) {
  ctx.fillStyle = '#33291d';
  ctx.fillRect(0, 0, size, size);
  const rand = makeRng(1337);
  for (let i = 0; i < 65; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const r = 16 + rand() * 30;
    const fill = i % 2 === 0 ? 'rgba(30, 22, 15, 0.48)' : 'rgba(64, 52, 34, 0.36)';
    drawSoftBlotch(ctx, px, py, r, fill, size);
  }
  for (let i = 0; i < 16; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const rx = 18 + rand() * 32;
    const ry = 12 + rand() * 22;
    const rot = rand() * Math.PI;
    wrapDraw(size, (ox, oy) => {
      const cx = px + ox;
      const cy = py + oy;
      if (cx + rx * 1.3 < 0 || cx - rx * 1.3 > size || cy + rx * 1.3 < 0 || cy - rx * 1.3 > size) return;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(rot);
      ctx.scale(1, ry / rx);
      const g = ctx.createRadialGradient(0, 0, rx * 0.15, 0, 0, rx * 1.25);
      g.addColorStop(0, 'rgba(20, 54, 66, 0.85)');
      g.addColorStop(0.65, 'rgba(28, 66, 78, 0.65)');
      g.addColorStop(0.88, 'rgba(38, 42, 32, 0.35)');
      g.addColorStop(1, 'rgba(38, 42, 32, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(0, 0, rx * 1.25, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'rgba(115, 175, 192, 0.24)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(-rx * 0.08, -rx * 0.08, rx * 0.68, 0.2, Math.PI * 1.1);
      ctx.stroke();
      ctx.restore();
    });
  }
}

function drawAshSlot(ctx, size) {
  ctx.fillStyle = '#252321';
  ctx.fillRect(0, 0, size, size);
  const rand = makeRng(9941);
  // Dark soot blotches and pale wood-ash drifts (soft & wrapped)
  for (let i = 0; i < 85; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const r = 12 + rand() * 26;
    const fill = i % 3 === 0 ? 'rgba(72, 68, 64, 0.38)' : 'rgba(14, 13, 12, 0.48)';
    drawSoftBlotch(ctx, px, py, r, fill, size);
  }
  // Charred twigs & bark flecks (wrapped)
  for (let i = 0; i < 65; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const len = 4 + rand() * 10;
    const ang = rand() * Math.PI;
    const fill = i % 4 === 0 ? 'rgba(110, 104, 98, 0.35)' : 'rgba(12, 11, 10, 0.72)';
    wrapDraw(size, (ox, oy) => {
      const cx = px + ox;
      const cy = py + oy;
      if (cx + len < 0 || cx - len > size || cy + len < 0 || cy - len > size) return;
      ctx.save();
      ctx.translate(cx, cy);
      ctx.rotate(ang);
      ctx.fillStyle = fill;
      ctx.fillRect(-len * 0.5, -0.9, len, 1.8);
      ctx.restore();
    });
  }
  // Fine dry cinder grit & ash speckles
  for (let i = 0; i < 480; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const s = 1 + rand() * 2;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(98, 92, 86, 0.38)' : 'rgba(16, 14, 13, 0.48)';
    ctx.fillRect(px, py, s, s);
  }
}

/**
 * Builds the 4x2 (1024x512) texture atlas containing all 8 organic ground surfaces.
 * Each 256x256 slot contains a 240x240 inner tile padded by an 8px toroidal gutter so
 * hardware mipmaps and anisotropic filtering never bleed across adjacent slots.
 * Uses NoColorSpace so the shader decodes sRGB consistently across WebGL1/WebGL2/SoftwareGL.
 */
export function createGroundSplatAtlas(optionsOrConfigure = null) {
  const tileSize = 256;
  const gutter = 8;
  const innerSize = tileSize - gutter * 2;
  const atlas = document.createElement('canvas');
  atlas.width = tileSize * 4;
  atlas.height = tileSize * 2;
  const ctx = atlas.getContext('2d');

  const slotCanvas = document.createElement('canvas');
  slotCanvas.width = innerSize;
  slotCanvas.height = innerSize;
  const slotCtx = slotCanvas.getContext('2d');

  const painters = [
    drawGrassSlot,
    drawGravelSlot,
    drawSnowSlot,
    drawMudSlot,
    drawStoneSlot,
    (c, s) => c.drawImage(createSandCanvas(s, 4, 42), 0, 0),
    drawSwampSlot,
    drawAshSlot,
  ];

  painters.forEach((paint, slot) => {
    slotCtx.clearRect(0, 0, innerSize, innerSize);
    paint(slotCtx, innerSize);
    const col = slot % 4;
    const row = Math.floor(slot / 4);
    const destX = col * tileSize;
    const destY = row * tileSize;
    ctx.save();
    ctx.beginPath();
    ctx.rect(destX, destY, tileSize, tileSize);
    ctx.clip();
    wrapDraw(innerSize, (ox, oy) => {
      ctx.drawImage(slotCanvas, destX + gutter + ox, destY + gutter + oy);
    });
    ctx.restore();
  });

  // Pack per-pixel height (0..255) into the alpha channel for height-blending in the shader.
  // DataTexture avoids browser premultiplied-alpha RGB distortion when alpha < 255.
  const atlasImg = ctx.getImageData(0, 0, atlas.width, atlas.height);
  const d = atlasImg.data;
  const slotContrast = [
    [52, 82, 1.8],   // 0: GRASS
    [70, 145, 2.2],  // 1: GRAVEL (pebbles high, binder low)
    [175, 235, 2.0], // 2: SNOW
    [22, 72, 2.4],   // 3: MUD (puddles/ruts low, ridges high)
    [38, 130, 2.8],  // 4: STONE (seams low, rock plates high)
    [115, 190, 1.8], // 5: SAND
    [25, 78, 2.2],   // 6: SWAMP
    [24, 74, 1.9],   // 7: ASH
  ];

  for (let py = 0; py < atlas.height; py++) {
    const row = Math.floor(py / tileSize);
    for (let px = 0; px < atlas.width; px++) {
      const col = Math.floor(px / tileSize);
      const slot = row * 4 + col;
      const idx = (py * atlas.width + px) * 4;
      const lum = d[idx] * 0.299 + d[idx + 1] * 0.587 + d[idx + 2] * 0.114;
      const [lo, hi, gamma] = slotContrast[slot] || [40, 180, 1.8];
      const norm = Math.max(0, Math.min(1, (lum - lo) / Math.max(1, hi - lo)));
      const h = Math.round(15 + Math.pow(norm, 1 / gamma) * 235);
      d[idx + 3] = Math.max(15, Math.min(250, h));
    }
  }

  const tex = new THREE.DataTexture(
    new Uint8Array(d.buffer),
    atlas.width,
    atlas.height,
    THREE.RGBAFormat,
    THREE.UnsignedByteType
  );
  if (typeof optionsOrConfigure === 'function') {
    optionsOrConfigure(tex);
  } else if (optionsOrConfigure?.anisotropy) {
    tex.anisotropy = optionsOrConfigure.anisotropy;
  }
  tex.colorSpace = THREE.NoColorSpace;
  tex.flipY = false;
  tex.generateMipmaps = true;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.needsUpdate = true;
  return tex;
}

/**
 * Manages two 40x40 RGBA weight DataTextures for the ground splatmap shader.
 */
export class GroundSplatMap {
  constructor(gridSize = 40) {
    this.gridSize = gridSize;
    const len = gridSize * gridSize * 4;
    this.dataA = new Uint8Array(len);
    this.dataB = new Uint8Array(len);

    const makeTex = (data) => {
      const tex = new THREE.DataTexture(data, gridSize, gridSize, THREE.RGBAFormat, THREE.UnsignedByteType);
      tex.flipY = false;
      tex.generateMipmaps = false;
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
      tex.colorSpace = THREE.NoColorSpace;
      tex.needsUpdate = true;
      return tex;
    };

    this.splatA = makeTex(this.dataA);
    this.splatB = makeTex(this.dataB);
  }

  /** Populates both splat textures from a sector's surfaceGrid / grid. */
  setFromSector(sector) {
    this.dataA.fill(0);
    this.dataB.fill(0);
    const n = this.gridSize;
    for (let r = 0; r < n; r++) {
      for (let c = 0; c < n; c++) {
        const s = sector?.surfaceGrid?.[r]?.[c] ?? sector?.grid?.[r]?.[c];
        const slot = SPLAT_SLOTS[s];
        if (slot === undefined) continue;
        const idx = (r * n + c) * 4;
        if (slot < 4) this.dataA[idx + slot] = 255;
        else this.dataB[idx + (slot - 4)] = 255;
      }
    }
    this.splatA.needsUpdate = true;
    this.splatB.needsUpdate = true;
  }

  /** Updates a single grid cell's splat weight at runtime. */
  setCell(row, col, tileType) {
    const n = this.gridSize;
    if (row < 0 || row >= n || col < 0 || col >= n) return;
    const idx = (row * n + col) * 4;
    this.dataA[idx] = 0;
    this.dataA[idx + 1] = 0;
    this.dataA[idx + 2] = 0;
    this.dataA[idx + 3] = 0;
    this.dataB[idx] = 0;
    this.dataB[idx + 1] = 0;
    this.dataB[idx + 2] = 0;
    this.dataB[idx + 3] = 0;

    const slot = SPLAT_SLOTS[tileType];
    if (slot !== undefined) {
      if (slot < 4) this.dataA[idx + slot] = 255;
      else this.dataB[idx + (slot - 4)] = 255;
    }
    this.splatA.needsUpdate = true;
    this.splatB.needsUpdate = true;
  }

  /** Clears all splat weights to base ground. */
  clear() {
    this.dataA.fill(0);
    this.dataB.fill(0);
    this.splatA.needsUpdate = true;
    this.splatB.needsUpdate = true;
  }

  /** Disposes GPU DataTextures. */
  dispose() {
    this.splatA.dispose();
    this.splatB.dispose();
  }
}
