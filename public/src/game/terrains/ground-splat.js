/**
 * GPU Ground Splatmap System: packs all organic ground surface textures into a
 * single 4x2 atlas and maintains two 40x40 RGBA weight DataTextures for the
 * arena ground mesh.
 */

import * as THREE from 'three';
import { TileType } from '../types.js';
import { createSandCanvas } from './sand.js';

export const SPLAT_SLOTS = Object.freeze({
  [TileType.GRASS]: 0,
  [TileType.GRAVEL]: 1,
  [TileType.SNOW]: 2,
  [TileType.MUD]: 3,
  [TileType.STONE]: 4,
  [TileType.SAND]: 5,
  [TileType.SWAMP]: 6,
  [TileType.ASH]: 7,
});

/** Returns true when `tileType` is rendered by the ground splatmap shader. */
export function isSplatSurface(tileType) {
  return Object.prototype.hasOwnProperty.call(SPLAT_SLOTS, tileType);
}

function makeRng(initialSeed) {
  let seed = initialSeed >>> 0;
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function drawGrassSlot(ctx, size) {
  ctx.fillStyle = '#314a28';
  ctx.fillRect(0, 0, size, size);
  const rand = makeRng(7711);
  const wrapDraw = (fn) => {
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        fn(ox, oy);
      }
    }
  };

  // Subtle soil/clover patches for natural tonal depth
  for (let i = 0; i < 85; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const r = 10 + rand() * 24;
    const fill = i % 5 === 0
      ? 'rgba(54, 48, 32, 0.28)'
      : i % 2 === 0
        ? 'rgba(68, 102, 48, 0.36)'
        : 'rgba(36, 56, 28, 0.38)';
    wrapDraw((ox, oy) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.arc(px + ox, py + oy, r, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  // Multi-tone directional grass blade tufts
  for (let i = 0; i < 240; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const blades = 2 + (i % 3);
    wrapDraw((ox, oy) => {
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
    const r = 8 + rand() * 18;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(102, 98, 90, 0.24)' : 'rgba(62, 60, 54, 0.28)';
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Multi-scale pebbles with drop shadow + lit top-left facet
  for (let i = 0; i < 720; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const rx = 1.6 + rand() * 2.4;
    const ry = 1.2 + rand() * 1.8;
    const ang = rand() * Math.PI;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(ang);
    ctx.fillStyle = 'rgba(28, 27, 24, 0.55)';
    ctx.beginPath();
    ctx.ellipse(0.8, 0.9, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = i % 3 === 0 ? '#948f83' : i % 3 === 1 ? '#78746a' : '#a8a296';
    ctx.beginPath();
    ctx.ellipse(0, 0, rx, ry, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(220, 215, 205, 0.35)';
    ctx.beginPath();
    ctx.ellipse(-rx * 0.25, -ry * 0.25, rx * 0.45, ry * 0.4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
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
  const wrapDraw = (fn) => {
    for (const ox of [-size, 0, size]) {
      for (const oy of [-size, 0, size]) {
        fn(ox, oy);
      }
    }
  };

  for (let i = 0; i < 140; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const rad = 6 + rand() * 18;
    const raised = i % 2 === 0;
    wrapDraw((ox, oy) => {
      ctx.fillStyle = raised ? 'rgba(84, 63, 42, 0.34)' : 'rgba(34, 24, 15, 0.38)';
      ctx.beginPath();
      ctx.arc(px + ox, py + oy, rad, 0, Math.PI * 2);
      ctx.fill();
    });
  }

  const ruts = [
    { x0: 20, y0: -10, x1: 276, y1: 118, w: 15 },
    { x0: 20, y0: 46, x1: 276, y1: 174, w: 15 },
    { x0: -10, y0: 148, x1: 266, y1: 248, w: 13 },
    { x0: -10, y0: 196, x1: 266, y1: 296, w: 13 },
  ];
  for (const rut of ruts) {
    const dx = rut.x1 - rut.x0;
    const dy = rut.y1 - rut.y0;
    const len = Math.hypot(dx, dy);
    const angle = Math.atan2(dy, dx);
    wrapDraw((ox, oy) => {
      ctx.save();
      ctx.translate(rut.x0 + ox, rut.y0 + oy);
      ctx.rotate(angle);
      ctx.fillStyle = 'rgba(92, 70, 47, 0.55)';
      ctx.fillRect(0, -rut.w * 0.8, len, rut.w * 1.6);
      ctx.fillStyle = 'rgba(28, 20, 13, 0.72)';
      ctx.fillRect(0, -rut.w * 0.45, len, rut.w * 0.9);
      ctx.fillStyle = 'rgba(18, 13, 9, 0.55)';
      for (let t = 0; t < len; t += 10) {
        ctx.fillRect(t, -rut.w * 0.42, 4, rut.w * 0.84);
      }
      ctx.restore();
    });
  }

  const puddles = [
    { x: 64, y: 74, rx: 28, ry: 16, rot: 0.35 },
    { x: 184, y: 152, rx: 34, ry: 18, rot: -0.25 },
    { x: 112, y: 212, rx: 24, ry: 14, rot: 0.15 },
  ];
  for (const p of puddles) {
    wrapDraw((ox, oy) => {
      ctx.save();
      ctx.translate(p.x + ox, p.y + oy);
      ctx.rotate(p.rot);
      ctx.fillStyle = 'rgba(32, 23, 15, 0.75)';
      ctx.beginPath();
      ctx.ellipse(0, 0, p.rx * 1.25, p.ry * 1.25, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(26, 24, 18, 0.9)';
      ctx.beginPath();
      ctx.ellipse(0, 0, p.rx, p.ry, 0, 0, Math.PI * 2);
      ctx.fill();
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
    const r = 14 + rand() * 28;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(35, 27, 18, 0.45)' : 'rgba(62, 50, 34, 0.35)';
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
  for (let i = 0; i < 18; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const rx = 18 + rand() * 34;
    const ry = 12 + rand() * 24;
    ctx.fillStyle = 'rgba(26, 62, 74, 0.72)';
    ctx.beginPath();
    ctx.ellipse(px, py, rx, ry, rand() * Math.PI, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = 'rgba(105, 165, 182, 0.28)';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.ellipse(px - 2, py - 2, rx * 0.72, ry * 0.65, 0, 0.2, Math.PI * 1.1);
    ctx.stroke();
  }
}

function drawAshSlot(ctx, size) {
  ctx.fillStyle = '#252321';
  ctx.fillRect(0, 0, size, size);
  const rand = makeRng(9941);
  // Dark soot blotches and pale wood-ash drifts
  for (let i = 0; i < 85; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const r = 10 + rand() * 24;
    ctx.fillStyle = i % 3 === 0 ? 'rgba(72, 68, 64, 0.36)' : 'rgba(18, 16, 15, 0.45)';
    ctx.beginPath();
    ctx.arc(px, py, r, 0, Math.PI * 2);
    ctx.fill();
  }
  // Charred twigs & bark flecks
  for (let i = 0; i < 65; i++) {
    const px = rand() * size;
    const py = rand() * size;
    const len = 4 + rand() * 10;
    const ang = rand() * Math.PI;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(ang);
    ctx.fillStyle = i % 4 === 0 ? 'rgba(110, 104, 98, 0.35)' : 'rgba(12, 11, 10, 0.72)';
    ctx.fillRect(-len * 0.5, -0.9, len, 1.8);
    ctx.restore();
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
 * Uses NoColorSpace so the shader decodes sRGB consistently across WebGL1/WebGL2/SoftwareGL.
 */
export function createGroundSplatAtlas(configureColorTexture = null) {
  const tileSize = 256;
  const atlas = document.createElement('canvas');
  atlas.width = tileSize * 4;
  atlas.height = tileSize * 2;
  const ctx = atlas.getContext('2d');

  const slotCanvas = document.createElement('canvas');
  slotCanvas.width = tileSize;
  slotCanvas.height = tileSize;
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
    slotCtx.clearRect(0, 0, tileSize, tileSize);
    paint(slotCtx, tileSize);
    const col = slot % 4;
    const row = Math.floor(slot / 4);
    ctx.drawImage(slotCanvas, col * tileSize, row * tileSize);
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
  if (configureColorTexture) configureColorTexture(tex);
  tex.colorSpace = THREE.NoColorSpace;
  tex.flipY = false;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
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
