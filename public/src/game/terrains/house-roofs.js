/**
 * Hipped roofs for 1-story (`HOUSE_1`) residential buildings of any footprint.
 *
 * The roof is one continuous surface over the whole building: its height is
 * `EAVE_Y + PITCH * d`, where `d` is the Chebyshev (L-infinity) distance from the point
 * to the nearest cell outside the building, capped at one cell. That is an exact
 * equal-pitch hipped roof for orthogonal footprints: hips at outer corners, valleys at
 * inner corners, a ridge along every 1- or 2-cell-wide wing, and a flat crown only
 * where the building is 3+ cells deep. Narrow wings get lower ridges, like real roofs.
 *
 * Because the cap is one cell, a cell's roof depends only on its 8 neighbours
 * (`roofMask`), and inside the cell the surface is planar on the 8 triangles of a
 * fan around the cell centre, so 9 heights describe it exactly. Geometries are cached
 * per mask and roof tile, and shared by every cell with the same neighbourhood.
 */

import * as THREE from 'three';

/** Lowest house1 damage state (5 intact .. 0 rubble) that still carries the hipped roof. */
export const HIP_ROOF_MIN_STATE = 4;
/** Height of the wall top where the roof starts (GLB module units, cell = 2 x 2). */
const ROOF_EAVE_Y = 1.38;
/** Roof rise per metre of distance from the outer wall (about 24 degrees). */
const ROOF_PITCH = 0.45;
/** Distance (metres) after which the roof stops rising: one cell. */
const ROOF_CAP = 2.0;
/** Depth of the fascia board under the eave on open sides. */
const FASCIA_DEPTH = 0.07;
const FASCIA_TILE = 25;
/** Dark recessed attic tile, as in the damaged Blender roofs. */
const ATTIC_TILE = 33;
/** Chimney masonry: the red-ochre brick wall tile, shared by every chimney. */
const CHIMNEY_TILE = 0;

/** Neighbour bits of `roofMask`, clockwise from north. Offsets are `[dRow, dCol]`. */
const NEIGHBOURS = Object.freeze([
  [-1, 0], // N
  [-1, 1], // NE
  [0, 1], // E
  [1, 1], // SE
  [1, 0], // S
  [1, -1], // SW
  [0, -1], // W
  [-1, -1], // NW
]);
const SIDE_BITS = Object.freeze({ N: 1 << 0, E: 1 << 2, S: 1 << 4, W: 1 << 6 });

/**
 * Describes a building cell's roof from its neighbours.
 * @param {(row: number, col: number) => boolean} isSame true when the cell belongs to the same building type
 * @returns {{ roofMask: number, chimney: number }} `chimney` is 0 (none) or 1..4 (quadrant)
 */
export function describeRoofCell(isSame, r, c) {
  let roofMask = 0;
  NEIGHBOURS.forEach(([dr, dc], bit) => {
    if (isSame(r + dr, c + dc)) roofMask |= 1 << bit;
  });
  const hash = (Math.imul(r + 11, 73856093) ^ Math.imul(c + 7, 19349663)) >>> 0;
  return { roofMask, chimney: hash % 3 === 0 ? 1 + ((hash >>> 3) % 4) : 0 };
}

/** Roof surface height above the cell-local point `(x, z)` in metres, `x` east and `z` south, cell `[-1, 1]^2`. */
function roofHeightAt(roofMask, x, z) {
  let d = ROOF_CAP;
  NEIGHBOURS.forEach(([dr, dc], bit) => {
    if (roofMask & (1 << bit)) return;
    // Chebyshev distance from the point to the missing neighbour's square.
    const dx = Math.max(0, Math.abs(x - dc * 2) - 1);
    const dz = Math.max(0, Math.abs(z - dr * 2) - 1);
    d = Math.min(d, Math.max(dx, dz));
  });
  return ROOF_EAVE_Y + ROOF_PITCH * d;
}

/** UV rectangle of an atlas tile in glTF orientation (8 x 8 atlas, Blender `tile_uv_bounds`). */
function tileUv(tid) {
  const grid = 8;
  const pad = 0.015 / grid;
  const tx = tid % grid;
  const ty = Math.floor(tid / grid);
  return {
    u0: tx / grid + pad,
    u1: (tx + 1) / grid - pad,
    v0: 1 - ((ty + 1) / grid - pad),
    v1: 1 - (ty / grid + pad),
  };
}

/** Fan points around the cell centre, clockwise seen from above (N edge first). */
const RING = Object.freeze([
  [-1, -1], [0, -1], [1, -1], [1, 0], [1, 1], [0, 1], [-1, 1], [-1, 0],
]);

/** Side edges of the cell as `[bit, [dRow, dCol], [x0, z0], [x1, z1]]`. */
const SIDE_EDGES = Object.freeze([
  [SIDE_BITS.N, [-1, 0], [-1, -1], [1, -1]],
  [SIDE_BITS.E, [0, 1], [1, -1], [1, 1]],
  [SIDE_BITS.S, [1, 0], [1, 1], [-1, 1]],
  [SIDE_BITS.W, [0, -1], [-1, 1], [-1, -1]],
]);

/**
 * Sides where the roof runs into a neighbour of the same building that has lost its roof
 * (heavily damaged or destroyed): those edges get a broken-attic gable instead of a hollow cut.
 * @param {(dRow: number, dCol: number) => boolean} neighbourHasRoof
 */
export function roofCapSides(roofMask, neighbourHasRoof) {
  let caps = 0;
  for (const [bit, [dr, dc]] of SIDE_EDGES) {
    if (roofMask & bit && !neighbourHasRoof(dr, dc)) caps |= bit;
  }
  return caps;
}

/** Builds the roof surface (fascia boards on open sides, broken gables on `capSides`) of one cell. */
export function createRoofGeometry(roofMask, roofTid, capSides = 0) {
  const pos = [];
  const uv = [];
  const uvRect = tileUv(roofTid);
  const pushVertex = (x, y, z, s, t) => {
    pos.push(x, y, z);
    // s, t in [-1, 1] across the cell -> the full tile.
    uv.push(
      uvRect.u0 + ((s + 1) / 2) * (uvRect.u1 - uvRect.u0),
      uvRect.v0 + ((t + 1) / 2) * (uvRect.v1 - uvRect.v0)
    );
  };

  const center = [0, roofHeightAt(roofMask, 0, 0), 0];
  for (let i = 0; i < RING.length; i++) {
    const [ax, az] = RING[i];
    const [bx, bz] = RING[(i + 1) % RING.length];
    const a = [ax, roofHeightAt(roofMask, ax, az), az];
    const b = [bx, roofHeightAt(roofMask, bx, bz), bz];
    // Face normal decides how the tile is laid: shingle rows run along the eave.
    const ux = a[0] - center[0], uy = a[1] - center[1], uz = a[2] - center[2];
    const vx = b[0] - center[0], vy = b[1] - center[1], vz = b[2] - center[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const tri = ny < 0 ? [center, b, a] : [center, a, b];
    if (ny < 0) { nx = -nx; nz = -nz; }
    const slopeAlongX = Math.abs(nx) > Math.abs(nz) + 1e-6;
    for (const [x, y, z] of tri) {
      // Rows parallel to the eave: the tile's t axis points down the slope.
      if (slopeAlongX) pushVertex(x, y, z, z, nx > 0 ? -x : x);
      else pushVertex(x, y, z, x, nz > 0 ? -z : z);
    }
  }

  // Fascia boards under the eave on every open side, so the roof edge has thickness.
  const fascia = tileUv(FASCIA_TILE);
  const quad = (p0, p1, p2, p3) => {
    for (const [x, y, z, s, t] of [p0, p1, p2, p0, p2, p3]) {
      pos.push(x, y, z);
      uv.push(fascia.u0 + s * (fascia.u1 - fascia.u0), fascia.v0 + t * (fascia.v1 - fascia.v0));
    }
  };
  const top = ROOF_EAVE_Y;
  const bot = ROOF_EAVE_Y - FASCIA_DEPTH;
  if (!(roofMask & SIDE_BITS.N)) quad([1, bot, -1, 0, 0], [-1, bot, -1, 1, 0], [-1, top, -1, 1, 1], [1, top, -1, 0, 1]);
  if (!(roofMask & SIDE_BITS.S)) quad([-1, bot, 1, 0, 0], [1, bot, 1, 1, 0], [1, top, 1, 1, 1], [-1, top, 1, 0, 1]);
  if (!(roofMask & SIDE_BITS.E)) quad([1, bot, 1, 0, 0], [1, bot, -1, 1, 0], [1, top, -1, 1, 1], [1, top, 1, 0, 1]);
  if (!(roofMask & SIDE_BITS.W)) quad([-1, bot, -1, 0, 0], [-1, bot, 1, 1, 0], [-1, top, 1, 1, 1], [-1, top, -1, 0, 1]);

  // Broken gables: the roof cross-section where the next cell's roof is gone, seen from both sides.
  const attic = tileUv(ATTIC_TILE);
  const capRise = ROOF_PITCH * ROOF_CAP;
  for (const [bit, , [x0, z0], [x1, z1]] of SIDE_EDGES) {
    if (!(capSides & bit)) continue;
    const mx = (x0 + x1) / 2;
    const mz = (z0 + z1) / 2;
    for (const [[ax, az], [bx, bz]] of [[[x0, z0], [mx, mz]], [[mx, mz], [x1, z1]]]) {
      const ay = roofHeightAt(roofMask, ax, az);
      const by = roofHeightAt(roofMask, bx, bz);
      const tA = (ay - ROOF_EAVE_Y) / capRise;
      const tB = (by - ROOF_EAVE_Y) / capRise;
      const sA = (ax + az + 2) / 4;
      const sB = (bx + bz + 2) / 4;
      const face = [
        [ax, ROOF_EAVE_Y, az, sA, 0], [bx, ROOF_EAVE_Y, bz, sB, 0], [bx, by, bz, sB, tB],
        [ax, ROOF_EAVE_Y, az, sA, 0], [bx, by, bz, sB, tB], [ax, ay, az, sA, tA],
      ];
      for (const tri of [face, [...face].reverse()]) {
        for (const [x, y, z, s, t] of tri) {
          pos.push(x, y, z);
          uv.push(attic.u0 + s * (attic.u1 - attic.u0), attic.v0 + t * (attic.v1 - attic.v0));
        }
      }
    }
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.computeVertexNormals();
  geometry.computeBoundingSphere();
  return geometry;
}

const CHIMNEY_SIZE = 0.26;
const CHIMNEY_ABOVE = 0.3;
const CHIMNEY_QUADRANTS = Object.freeze([[0.42, -0.38], [0.38, 0.42], [-0.42, 0.38], [-0.38, -0.42]]);

/**
 * Where a chimney stands on this cell's roof, in map axes: `{ x, z, y, height, size }` (box centre
 * and dimensions), or null when the chosen spot is too close to the eave.
 */
export function chimneyPlacement(roofMask, chimney) {
  const [x, z] = CHIMNEY_QUADRANTS[(chimney - 1) % 4];
  const h = CHIMNEY_SIZE / 2;
  let low = Infinity;
  let high = -Infinity;
  for (const [cx, cz] of [[x - h, z - h], [x + h, z - h], [x + h, z + h], [x - h, z + h]]) {
    const y = roofHeightAt(roofMask, cx, cz);
    low = Math.min(low, y);
    high = Math.max(high, y);
  }
  // Too close to the eave: a chimney there would hang over the wall.
  if (low - ROOF_EAVE_Y < 0.12) return null;
  const bottom = low - 0.05;
  const top = Math.max(high, roofHeightAt(roofMask, 0, 0)) + CHIMNEY_ABOVE;
  return { x, z, y: (top + bottom) / 2, height: top - bottom, size: CHIMNEY_SIZE };
}

/**
 * Unit chimney box (1 x 1 x 1, centred) in one masonry tile. Every chimney on the map shares it
 * and is placed and sized by its mesh transform, so all of them render as one instanced batch.
 */
export function createChimneyGeometry() {
  const geometry = new THREE.BoxGeometry(1, 1, 1);
  const rect = tileUv(CHIMNEY_TILE);
  const uvAttr = geometry.getAttribute('uv');
  for (let i = 0; i < uvAttr.count; i++) {
    uvAttr.setXY(
      i,
      rect.u0 + uvAttr.getX(i) * 0.3 * (rect.u1 - rect.u0),
      rect.v0 + uvAttr.getY(i) * 0.4 * (rect.v1 - rect.v0)
    );
  }
  uvAttr.needsUpdate = true;
  return geometry;
}

/** Rotates a neighbour mask (bits clockwise from N) by `turns` quarter turns clockwise. */
function rotateMask(mask, turns) {
  const shift = (turns & 3) * 2;
  return ((mask << shift) | (mask >>> (8 - shift))) & 255;
}

/** Rotates side bits (N, E, S, W at bits 0, 2, 4, 6) the same way as `rotateMask`. */
const rotateSides = rotateMask;

/**
 * Canonical form of a roof cell: the smallest mask among its 4 rotations, with the cap sides
 * rotated alongside, and the extra yaw that turns the canonical roof back into place. Cells whose
 * neighbourhoods differ only by rotation then share one geometry (one instanced batch).
 */
export function canonicalRoof(roofMask, capSides = 0) {
  let best = { roofMask, capSides, turns: 0 };
  for (let turns = 1; turns < 4; turns++) {
    const mask = rotateMask(roofMask, turns);
    if (mask < best.roofMask) best = { roofMask: mask, capSides: rotateSides(capSides, turns), turns };
  }
  // A clockwise mask turn is a -90 degree turn about +Y; undo it on the mesh.
  return { roofMask: best.roofMask, capSides: best.capSides, yaw: best.turns * (Math.PI / 2) };
}

/**
 * Copy of a GLB module geometry without the baked roof: drops every triangle that lies
 * entirely at or above the eave (roof planes, gable ends, chimneys, the cornice top).
 */
export function stripBakedRoof(geometry) {
  const source = geometry.index ? geometry.toNonIndexed() : geometry;
  const pos = source.getAttribute('position');
  const keep = [];
  for (let i = 0; i < pos.count; i += 3) {
    const minY = Math.min(pos.getY(i), pos.getY(i + 1), pos.getY(i + 2));
    if (minY < ROOF_EAVE_Y - 0.005) keep.push(i);
  }
  const out = new THREE.BufferGeometry();
  for (const name of Object.keys(source.attributes)) {
    const attr = source.getAttribute(name);
    const size = attr.itemSize;
    const data = new Float32Array(keep.length * 3 * size);
    keep.forEach((start, t) => {
      for (let k = 0; k < 3; k++) {
        for (let j = 0; j < size; j++) data[(t * 3 + k) * size + j] = attr.getComponent(start + k, j);
      }
    });
    out.setAttribute(name, new THREE.BufferAttribute(data, size, attr.normalized));
  }
  if (source !== geometry) source.dispose();
  out.computeBoundingSphere();
  return out;
}
