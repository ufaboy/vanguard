import * as THREE from 'three';
import { GRID_SIZE, TILE_SIZE } from '../levels.js';
import { TileType } from '../terrains/surfaces.js';
import { mulberry32 } from './texture-gen.js';

const CAPACITY = 256;
const LIFE = 5;
const cell = n => THREE.MathUtils.clamp(Math.floor(n / TILE_SIZE + GRID_SIZE / 2), 0, GRID_SIZE - 1);

// One soft, broken patch of foam. Overlapping stamps vary in size and orientation.
function foamMap() {
  const size = 96;
  const pixels = new Uint8Array(size * size * 4).fill(255);
  const random = mulberry32(715);
  const noise = new Float32Array(size * size);
  for (const scale of [16, 8, 4, 2, 1]) {
    const stride = size / scale + 1;
    const field = Float32Array.from({ length: stride * stride }, () => random() - .5);
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const i = Math.floor(x / scale) + Math.floor(y / scale) * stride;
        const u = x % scale / scale, v = y % scale / scale;
        noise[y * size + x] += (field[i] * (1-u) + field[i+1] * u) * (1-v)
          + (field[i+stride] * (1-u) + field[i+stride+1] * u) * v;
      }
    }
  }
  for (let i = 0; i < noise.length; i++) {
    const x = (i % size + .5) * 2 / size - 1;
    const y = (Math.floor(i / size) + .5) * 2 / size - 1;
    const edge = Math.max(0, 1 - x*x - y*y);
    pixels[i*4+3] = 255 * edge * THREE.MathUtils.clamp(.44 + noise[i], 0, 1);
  }
  const map = new THREE.DataTexture(pixels, size, size);
  map.magFilter = THREE.LinearFilter;
  map.minFilter = THREE.LinearMipmapLinearFilter;
  map.generateMipmaps = true;
  map.needsUpdate = true;
  return map;
}

// A single dynamic batch for the fleet. Samples stay in world space as the hull turns.
export class ShipWakes {
  constructor(engine) {
    this.engine = engine;
    this.samples = Array.from({ length: CAPACITY }, () => ({ age: LIFE }));
    this.next = 0;
    this.cooldown = 0;
    this.interval = engine.isSoftwareGl ? .24 : .14;
    const geometry = new THREE.BufferGeometry();
    const vertices = CAPACITY * 3 * 4;
    this.positions = new THREE.BufferAttribute(new Float32Array(vertices * 3), 3).setUsage(THREE.DynamicDrawUsage);
    this.colors = new THREE.BufferAttribute(new Uint8Array(vertices * 4).fill(255), 4, true).setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', this.positions);
    geometry.setAttribute('color', this.colors);
    const indices = [], uv = [];
    for (let i = 0; i < vertices; i += 4) {
      indices.push(i,i+1,i+2, i,i+2,i+3);
      uv.push(0,0, 0,1, 1,1, 1,0);
    }
    geometry.setIndex(indices);
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    this.mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial({
      map: foamMap(), color: 0xd6faff, vertexColors: true, transparent: true, depthWrite: false,
    }));
    this.mesh.name = 'ShipWakes';
    this.mesh.frustumCulled = false;
    engine.entityGroup.add(this.mesh);
  }

  dispose() {
    this.mesh.removeFromParent();
    this.mesh.geometry.dispose();
    this.mesh.material.map.dispose();
    this.mesh.material.dispose();
  }

  emit(ship) {
    const sample = this.samples[this.next];
    this.next = (this.next + 1) % CAPACITY;
    const direction = Math.sign(ship.speed);
    sample.age = 0;
    sample.s = Math.sin(ship.yaw) * direction;
    sample.c = Math.cos(ship.yaw) * direction;
    sample.x = ship.x + sample.s * ship.halfLength * .97;
    sample.z = ship.z + sample.c * ship.halfLength * .97;
    sample.width = ship.halfWidth * (ship.kind === 'BARGE' ? .86 : .63);
    sample.strength = Math.min(1, Math.abs(ship.speed) / (ship.spec.speed * TILE_SIZE));
    sample.jitter = Math.sin(this.next * 17.3);
  }

  stamp(x, z, c, s, w, h, alpha) {
    if (this.engine.grid[cell(z)]?.[cell(x)]?.type !== TileType.DEEP_WATER) return;
    const i = this.count;
    const dx = c*w, dz = -s*w, lx = s*h, lz = c*h;
    this.positions.setXYZ(i, x-dx-lx, .078, z-dz-lz);
    this.positions.setXYZ(i+1, x-dx+lx, .078, z-dz+lz);
    this.positions.setXYZ(i+2, x+dx+lx, .078, z+dz+lz);
    this.positions.setXYZ(i+3, x+dx-lx, .078, z+dz-lz);
    for (let j = i; j < i+4; j++) this.colors.setW(j, alpha);
    this.count += 4;
  }

  update(dt, ships) {
    this.cooldown -= dt;
    if (this.cooldown <= 0) {
      this.cooldown = Math.max(0, this.cooldown + this.interval);
      for (const ship of ships) {
        if (ship.mesh.visible && ship.hp && Math.abs(ship.speed) > .05) this.emit(ship);
      }
    }
    this.count = 0;
    for (const p of this.samples) {
      if (p.age >= LIFE) continue;
      const t = p.age / LIFE;
      p.age += dt;
      const { c, s, jitter, strength } = p;
      const alpha = strength * (1-t*t) * (1-t) * this.interval / .14;
      const drift = t * 2 * strength;
      const x = p.x + s*drift, z = p.z + c*drift;
      this.stamp(x, z, c, s, p.width*(1+t) + .22*jitter, .85+t, Math.min(1, alpha*.62));
      for (let side = -1; side <= 1; side += 2) {
        const offset = side * (p.width + drift*2) + jitter*.13;
        this.stamp(x+c*offset, z-s*offset, c-s*side*.28, s+c*side*.28,
          .55 + t*.85 + jitter*.09, .95 + t, Math.min(1, alpha*.95));
      }
    }
    this.mesh.visible = this.count > 0;
    this.mesh.geometry.setDrawRange(0, this.count / 4 * 6);
    if (!this.count) return;
    for (const attribute of [this.positions, this.colors]) {
      attribute.clearUpdateRanges();
      attribute.addUpdateRange(0, this.count * attribute.itemSize);
      attribute.needsUpdate = true;
    }
  }
}
