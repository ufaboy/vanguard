import * as THREE from 'three';
import { glowSpriteTexture } from './atlas.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Shared realistic armor-piercing tank shell visuals (PBR body + copper driving band + rear tracer), cached per variant. */
const projectileCache = new Map();

export function createProjectileVisual(colorHex, { radius = 0.14, length = 0.55, glow = 1.0 } = {}) {
  const key = `${colorHex}:${radius}:${length}:${glow}`;
  let entry = projectileCache.get(key);
  if (!entry) {
    const r = radius * 0.52;
    const bodyLen = length * 0.62;
    const ogiveLen = length * 0.34;
    const tipLen = length * 0.2;
    const tailLen = length * 0.16;

    const bodyGeo = new THREE.CylinderGeometry(r * 0.96, r, bodyLen, 12);
    bodyGeo.rotateX(Math.PI / 2);

    const ogiveGeo = new THREE.CylinderGeometry(r * 0.52, r * 0.96, ogiveLen, 12);
    ogiveGeo.rotateX(Math.PI / 2);

    const tipGeo = new THREE.ConeGeometry(r * 0.52, tipLen, 10);
    tipGeo.rotateX(Math.PI / 2);

    const copperBandGeo = new THREE.CylinderGeometry(r * 1.05, r * 1.05, Math.max(0.032, length * 0.08), 12);
    copperBandGeo.rotateX(Math.PI / 2);

    const accentBandGeo = new THREE.CylinderGeometry(r * 1.02, r * 1.02, Math.max(0.035, length * 0.09), 12);
    accentBandGeo.rotateX(Math.PI / 2);

    const boatTailGeo = new THREE.CylinderGeometry(r, r * 0.72, tailLen, 12);
    boatTailGeo.rotateX(Math.PI / 2);

    const tracerGeo = new THREE.ConeGeometry(r * 0.72, Math.max(0.24, length * 0.68), 10, 1, true);
    tracerGeo.rotateX(-Math.PI / 2);
    tracerGeo.translate(0, 0, -Math.max(0.12, length * 0.34));

    const c = new THREE.Color(colorHex);
    const hot = c.clone().lerp(new THREE.Color(0xffffff), 0.45);
    const bodyMat = new THREE.MeshStandardMaterial({
      color: 0x3b424d,
      metalness: 0.78,
      roughness: 0.28,
    });
    const ogiveMat = new THREE.MeshStandardMaterial({
      color: 0x222730,
      metalness: 0.82,
      roughness: 0.24,
    });
    const tipMat = new THREE.MeshStandardMaterial({
      color: 0xd4a448,
      metalness: 0.8,
      roughness: 0.26,
    });
    const copperBandMat = new THREE.MeshStandardMaterial({
      color: 0xc26d38,
      metalness: 0.82,
      roughness: 0.28,
    });
    const accentBandMat = new THREE.MeshStandardMaterial({
      color: c,
      metalness: 0.35,
      roughness: 0.4,
    });
    const tracerMat = new THREE.MeshBasicMaterial({
      color: hot,
      transparent: true,
      opacity: 0.88,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
      toneMapped: false,
    });
    const haloMat = new THREE.SpriteMaterial({
      map: glowSpriteTexture(),
      color: c,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      opacity: 0.42,
    });
    entry = {
      dims: { bodyLen, ogiveLen, tipLen, tailLen },
      geo: { bodyGeo, ogiveGeo, tipGeo, copperBandGeo, accentBandGeo, boatTailGeo, tracerGeo },
      mat: { bodyMat, ogiveMat, tipMat, copperBandMat, accentBandMat, tracerMat, haloMat },
    };
    projectileCache.set(key, entry);
  }

  const { dims, geo, mat } = entry;
  const group = new THREE.Group();

  const body = new THREE.Mesh(geo.bodyGeo, mat.bodyMat);
  group.add(body);

  const ogive = new THREE.Mesh(geo.ogiveGeo, mat.ogiveMat);
  ogive.position.z = dims.bodyLen * 0.5 + dims.ogiveLen * 0.5;
  group.add(ogive);

  const tip = new THREE.Mesh(geo.tipGeo, mat.tipMat);
  tip.position.z = dims.bodyLen * 0.5 + dims.ogiveLen + dims.tipLen * 0.5;
  group.add(tip);

  const accentBand = new THREE.Mesh(geo.accentBandGeo, mat.accentBandMat);
  accentBand.position.z = dims.bodyLen * 0.32;
  group.add(accentBand);

  const copperBand = new THREE.Mesh(geo.copperBandGeo, mat.copperBandMat);
  copperBand.position.z = -dims.bodyLen * 0.32;
  group.add(copperBand);

  const boatTail = new THREE.Mesh(geo.boatTailGeo, mat.bodyMat);
  boatTail.position.z = -dims.bodyLen * 0.5 - dims.tailLen * 0.5;
  group.add(boatTail);

  const tailZ = -dims.bodyLen * 0.5 - dims.tailLen;
  const tracer = new THREE.Mesh(geo.tracerGeo, mat.tracerMat);
  tracer.position.z = tailZ;
  tracer.renderOrder = 12;
  group.add(tracer);

  const halo = new THREE.Sprite(mat.haloMat);
  halo.position.z = tailZ - 0.08;
  const hs = (radius * 2.2 + length * 0.28) * Math.min(1.25, glow);
  halo.scale.set(hs, hs, 1);
  halo.renderOrder = 11;
  group.add(halo);

  return group;
}

/**
 * Missile designs, both nose along +Z with the motor nozzle at TAIL_Z.
 * Player: slender top-attack ATGM (light airframe, swept mid-body wings, clipped-delta tail fins,
 * dark glass seeker dome, yellow HE band). Enemy: heavier beam-riding ATGM (gunmetal airframe,
 * tandem-HEAT probe nose, nose canards, twin side sustainer nozzles, long rectangular tail fins).
 */
const MISSILE_STYLES = {
  player: {
    body: 0xdcd8ca, accent: 0xd99b16, fin: 0x4a5640, glass: 0x141b22, nozzle: 0x24282e,
    seeker: 0xff4b3e, nozzleGlow: 0xfffbe8, halo: 0xffb050,
    // Modern low-smoke motor, from coolest to hottest: amber tip, golden, pale yellow, white-hot core.
    heat: [[0, 0.95, 0.32, 0.06], [0.22, 1, 0.55, 0.12], [0.48, 1, 0.78, 0.3], [0.74, 1, 0.93, 0.62], [1, 1, 1, 0.95]],
  },
  enemy: {
    body: 0x3a4350, accent: 0x38e8ff, fin: 0x1c222c, glass: 0x1d6fd8, nozzle: 0x1c1f24,
    seeker: 0x5ff3ff, nozzleGlow: 0xffd39a, halo: 0xff5a1e,
    // Older, dirty propellant: smoky crimson tip, red-orange, orange, yellow-orange core (no white).
    heat: [[0, 0.45, 0.04, 0.02], [0.22, 0.9, 0.16, 0.03], [0.48, 1, 0.36, 0.06], [0.74, 1, 0.58, 0.16], [1, 1, 0.8, 0.42]],
  },
};

/** Plume length and maximum width (unit scale), from the nozzle exit backwards along -Z. */
const PLUME_LENGTH = 0.62;
const PLUME_WIDTH = 0.3;

function heatColor(stops, h) {
  if (h <= stops[0][0]) return stops[0];
  for (let i = 1; i < stops.length; i++) {
    const b = stops[i];
    if (h <= b[0]) {
      const a = stops[i - 1];
      const k = (h - a[0]) / (b[0] - a[0]);
      return [h, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k];
    }
  }
  return stops[stops.length - 1];
}

/**
 * Plume texture: u across the plume, v from the nozzle (0) to the tip (1). A white-hot core cools
 * through the style's heat ramp towards a soft, widening tip, with three shock diamonds in the core.
 */
function missilePlumeTexture(heat) {
  if (typeof document === 'undefined') return new THREE.Texture();
  const W = 48;
  const H = 192;
  const canvas = document.createElement('canvas');
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext('2d');
  const img = ctx.createImageData(W, H);
  const smooth = (x) => x * x * (3 - 2 * x);
  const diamonds = [[0.11, 1], [0.22, 0.7], [0.33, 0.42]];
  for (let row = 0; row < H; row++) {
    const v = 1 - row / (H - 1);
    const width = 0.28 + 0.72 * Math.pow(v, 0.5);
    const along = Math.pow(1 - v, 1.35);
    let shock = 0;
    for (const [c, amp] of diamonds) shock += amp * Math.exp(-(((v - c) / 0.03) ** 2));
    for (let col = 0; col < W; col++) {
      const r = Math.abs(col / (W - 1) - 0.5) * 2;
      const radial = smooth(Math.max(0, 1 - r / width));
      const core = smooth(Math.max(0, 1 - r / (width * 0.4)));
      const h = Math.min(1, along * (0.5 * radial + 0.55 * core) * (1 + 1.1 * shock * core));
      const [, cr, cg, cb] = heatColor(heat, h);
      const alpha = Math.min(1, along * (radial * 0.95 + core * 0.4) * (1 + 0.9 * shock * core));
      const i = (row * W + col) * 4;
      img.data[i] = cr * 255;
      img.data[i + 1] = cg * 255;
      img.data[i + 2] = cb * 255;
      img.data[i + 3] = alpha * 255;
    }
  }
  ctx.putImageData(img, 0, 0);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** Three crossed soft planes, so the plume reads as a volume from any camera angle. */
function missilePlumeGeometry() {
  const planes = [0, 1, 2].map((i) => {
    const g = new THREE.PlaneGeometry(PLUME_WIDTH, PLUME_LENGTH);
    g.rotateX(-Math.PI / 2);
    g.translate(0, 0, -PLUME_LENGTH / 2);
    g.rotateZ((i * Math.PI) / 3);
    return g;
  });
  const merged = mergeGeometries(planes, false);
  planes.forEach((g) => g.dispose());
  return merged;
}

const MISSILE_TAIL_Z = -0.4;

const missileCache = new Map();

/** Turned airframe section: `profile` is [[radius, z], ...] from tail to nose. */
function missileLathe(profile, segments = 16) {
  const g = new THREE.LatheGeometry(
    profile.map(([r, z]) => new THREE.Vector2(r, z)),
    segments
  );
  g.rotateX(Math.PI / 2);
  return g;
}

/** Ring / short tube along +Z centred on `z`. */
function missileRing(rFront, rBack, length, z, segments = 16, open = false) {
  const g = new THREE.CylinderGeometry(rFront, rBack, length, segments, 1, open);
  g.rotateX(Math.PI / 2);
  g.translate(0, 0, z);
  return g;
}

/** Thin flat fin from an outline of [[z, radial], ...] points, standing on +Y. */
function missileFin(outline, thickness = 0.008) {
  const shape = new THREE.Shape(outline.map(([z, y]) => new THREE.Vector2(z, y)));
  const g = new THREE.ExtrudeGeometry(shape, { depth: thickness, bevelEnabled: false });
  g.translate(0, 0, -thickness / 2);
  g.rotateY(-Math.PI / 2);
  return g;
}

/** `count` copies of a fin rolled evenly around the airframe axis, starting at `roll`. */
function missileFinSet(fin, count, roll = 0) {
  const out = [];
  for (let i = 0; i < count; i++) {
    out.push(fin.clone().rotateZ(roll + (i * Math.PI * 2) / count));
  }
  fin.dispose();
  return out;
}

/** One merged geometry per material slot, so a missile costs one draw per material. */
function mergeMissileParts(parts) {
  const flat = parts.map((g) => {
    const n = g.index ? g.toNonIndexed() : g;
    if (n !== g) g.dispose();
    n.clearGroups();
    return n;
  });
  const merged = mergeGeometries(flat, false);
  for (const g of flat) g.dispose();
  return merged;
}

function playerMissileParts() {
  return {
    body: [
      missileLathe([
        [0, -0.392], [0.036, -0.392], [0.05, -0.382], [0.056, -0.36],
        [0.056, 0.25], [0.054, 0.29],
      ]),
    ],
    glass: [
      missileLathe([[0.054, 0.29], [0.05, 0.33], [0.041, 0.365], [0.027, 0.392], [0.012, 0.405], [0, 0.408]]),
    ],
    accent: [missileRing(0.0575, 0.0575, 0.03, 0.215)],
    fin: [
      missileRing(0.0572, 0.0572, 0.012, -0.08),
      ...missileFinSet(missileFin([[-0.08, 0.05], [0.12, 0.05], [0.06, 0.135], [-0.03, 0.135]]), 4),
      ...missileFinSet(missileFin([[-0.39, 0.05], [-0.27, 0.05], [-0.335, 0.112], [-0.39, 0.112]]), 4, Math.PI / 4),
    ],
    nozzle: [missileRing(0.036, 0.031, 0.05, MISSILE_TAIL_Z - 0.01, 12, true)],
  };
}

function enemyMissileParts() {
  const sustainer = (side) => {
    const g = new THREE.CylinderGeometry(0.02, 0.014, 0.045, 10, 1, true);
    g.rotateX(-Math.PI / 2);
    g.rotateY(-side * 0.45);
    g.translate(side * 0.068, 0, 0.02);
    return g;
  };
  return {
    body: [
      missileLathe([
        [0, -0.392], [0.04, -0.392], [0.058, -0.378], [0.064, -0.35],
        [0.064, 0.17], [0.06, 0.215], [0.05, 0.26], [0.038, 0.292], [0.016, 0.305],
        [0.014, 0.425], [0, 0.425],
      ]),
    ],
    glass: [missileRing(0.024, 0.024, 0.016, 0.432, 12)],
    accent: [missileRing(0.0655, 0.0655, 0.018, 0.13), missileRing(0.0655, 0.0655, 0.018, -0.3)],
    fin: [
      ...missileFinSet(missileFin([[0.2, 0.05], [0.25, 0.05], [0.245, 0.1], [0.215, 0.1]], 0.007), 4),
      ...missileFinSet(missileFin([[-0.39, 0.058], [-0.21, 0.058], [-0.23, 0.135], [-0.39, 0.135]]), 4, Math.PI / 4),
    ],
    nozzle: [missileRing(0.04, 0.034, 0.05, MISSILE_TAIL_Z - 0.01, 12, true), sustainer(1), sustainer(-1)],
  };
}

function missileAssets(style) {
  let a = missileCache.get(style);
  if (a) return a;
  const s = MISSILE_STYLES[style] || MISSILE_STYLES.player;
  const parts = style === 'enemy' ? enemyMissileParts() : playerMissileParts();
  const airframe = {};
  for (const [slot, list] of Object.entries(parts)) airframe[slot] = mergeMissileParts(list);

  const seeker = new THREE.SphereGeometry(0.014, 8, 6);
  const plume = missilePlumeGeometry();
  const glow = (color, opacity) =>
    new THREE.SpriteMaterial({
      map: glowSpriteTexture(),
      color,
      blending: THREE.AdditiveBlending,
      transparent: true,
      depthWrite: false,
      toneMapped: false,
      opacity,
    });
  a = {
    airframe,
    geo: { seeker, plume },
    mat: {
      body: new THREE.MeshStandardMaterial({ color: s.body, metalness: 0.35, roughness: 0.5 }),
      accent: new THREE.MeshStandardMaterial({ color: s.accent, metalness: 0.25, roughness: 0.42 }),
      fin: new THREE.MeshStandardMaterial({
        color: s.fin, metalness: 0.5, roughness: 0.5, side: THREE.DoubleSide,
      }),
      glass: new THREE.MeshStandardMaterial({ color: s.glass, metalness: 0.85, roughness: 0.12 }),
      nozzle: new THREE.MeshStandardMaterial({
        color: s.nozzle, metalness: 0.7, roughness: 0.4, side: THREE.DoubleSide,
      }),
      seeker: new THREE.MeshBasicMaterial({ color: s.seeker, toneMapped: false }),
      plume: new THREE.MeshBasicMaterial({
        map: missilePlumeTexture(s.heat),
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
      nozzleGlow: glow(s.nozzleGlow, 0.95),
      halo: glow(s.halo, 0.3),
      seekerHalo: glow(s.seeker, 0.45),
    },
    seekerZ: style === 'enemy' ? 0.442 : 0.398,
  };
  missileCache.set(style, a);
  return a;
}

/** Blender flight models (public/models/missiles.glb) by style, once loaded. */
const missileGlb = new Map();
const MISSILE_GLB_NODES = { player: 'Missile_Player', enemy: 'Missile_Enemy' };
/** Metres per procedural unit in the Blender build (assets/blender/common/missilekit.py UNIT). */
const MISSILE_GLB_UNIT = 1.375;

/**
 * Adopts the Blender missiles from the loaded missiles.glb scene: bakes each node's transform into
 * a shared geometry, turns its nose from +X to +Z, centres it on the axis and converts metres back
 * to procedural units, so it drops into the same rig (plume, glows) as the code airframe.
 */
export function useMissileGlb(scene) {
  scene.updateMatrixWorld(true);
  for (const [style, name] of Object.entries(MISSILE_GLB_NODES)) {
    const node = scene.getObjectByName(name);
    const mesh = node?.isMesh ? node : node?.children.find((c) => c.isMesh);
    if (!mesh) continue;
    const geometry = mesh.geometry.clone().applyMatrix4(mesh.matrixWorld);
    geometry.rotateY(-Math.PI / 2);
    geometry.computeBoundingBox();
    const box = geometry.boundingBox;
    geometry.translate(-(box.min.x + box.max.x) / 2, -(box.min.y + box.max.y) / 2, 0);
    geometry.scale(1 / MISSILE_GLB_UNIT, 1 / MISSILE_GLB_UNIT, 1 / MISSILE_GLB_UNIT);
    missileGlb.set(style, { geometry, material: mesh.material });
  }
}

/**
 * Bare missile airframe (no motor flame or glow), nose along +Z, unit scale: the Blender model once
 * missiles.glb has loaded, else the procedural one. Shares cached resources: never dispose them.
 */
function createMissileAirframe(style = 'player') {
  const glb = missileGlb.get(style);
  const airframe = new THREE.Group();
  if (glb) {
    airframe.add(new THREE.Mesh(glb.geometry, glb.material));
    return airframe;
  }
  const { airframe: parts, geo, mat, seekerZ } = missileAssets(style);
  for (const [slot, g] of Object.entries(parts)) airframe.add(new THREE.Mesh(g, mat[slot]));
  const seeker = new THREE.Mesh(geo.seeker, mat.seeker);
  seeker.position.z = seekerZ;
  airframe.add(seeker);
  return airframe;
}

/**
 * Shared-resource guided missile model, nose along +Z. `style`: 'player' | 'enemy'.
 * Resources are cached and must not be disposed by callers. Animate with animateMissileVisual.
 */
export function createMissileVisual(style = 'player', scale = 1) {
  const { geo, mat } = missileAssets(style);
  const root = new THREE.Group();
  root.name = 'Missile';
  const airframe = createMissileAirframe(style);
  root.add(airframe);

  const plume = new THREE.Mesh(geo.plume, mat.plume);
  plume.position.z = MISSILE_TAIL_Z - 0.02;
  plume.renderOrder = 12;
  plume.scale.set(0.001, 0.001, 0.001);
  root.add(plume);
  const nozzleGlow = new THREE.Sprite(mat.nozzleGlow);
  nozzleGlow.position.z = MISSILE_TAIL_Z - 0.04;
  nozzleGlow.scale.set(0.001, 0.001, 1);
  nozzleGlow.renderOrder = 13;
  root.add(nozzleGlow);
  const halo = new THREE.Sprite(mat.halo);
  halo.position.z = MISSILE_TAIL_Z - 0.16;
  halo.scale.set(0.001, 0.001, 1);
  halo.renderOrder = 11;
  root.add(halo);
  const seekerHalo = new THREE.Sprite(mat.seekerHalo);
  seekerHalo.position.z = missileAssets(style).seekerZ + 0.01;
  seekerHalo.scale.set(0.12, 0.12, 1);
  seekerHalo.renderOrder = 11;
  root.add(seekerHalo);

  root.scale.setScalar(scale);
  root.userData.missile = {
    airframe,
    plume,
    nozzleGlow,
    halo,
    seekerHalo,
    t: Math.random() * 10,
    age: 0,
    phase: [Math.random() * 6.3, Math.random() * 6.3, Math.random() * 6.3],
    bank: 0,
  };
  return root;
}

/** Motor timing: ignition ramp, then a long boost flame that settles into the sustainer burn. */
const MOTOR = Object.freeze({ IGNITION_SEC: 0.12, BOOST: 0.5, BOOST_DECAY: 3.5 });

/**
 * Per-frame roll, banking into turns (`turnRate` in rad/s), seeker blink and the motor plume:
 * ignition, boost-to-sustainer decay and a smooth flicker from layered waves plus a little noise.
 */
export function animateMissileVisual(root, dt, turnRate = 0) {
  const m = root?.userData?.missile;
  if (!m) return;
  m.t += dt;
  m.age += dt;
  m.airframe.rotation.z += dt * 7.5;
  const targetBank = THREE.MathUtils.clamp(-turnRate * 0.18, -0.6, 0.6);
  m.bank += (targetBank - m.bank) * Math.min(1, dt * 8);
  root.rotation.z = m.bank;

  const ignite = Math.min(1, m.age / MOTOR.IGNITION_SEC);
  const boost = 1 + MOTOR.BOOST * Math.exp(-m.age * MOTOR.BOOST_DECAY);
  const [p0, p1, p2] = m.phase;
  const wave = Math.sin(m.t * 31 + p0) * 0.06 + Math.sin(m.t * 57 + p1) * 0.045 + Math.sin(m.t * 89 + p2) * 0.03;
  const flicker = 1 + wave + (Math.random() - 0.5) * 0.06;
  const length = ignite * boost * flicker;
  const width = (0.6 + 0.4 * ignite) * (1 + (boost - 1) * 0.35) * (1 + Math.sin(m.t * 43 + p2) * 0.04);
  m.plume.scale.set(width, width, Math.max(0.001, length));
  m.plume.rotation.z += dt * 1.6;
  const ng = 0.15 * ignite * Math.sqrt(boost) * (1 + wave * 0.8);
  m.nozzleGlow.scale.set(ng, ng, 1);
  const hs = 0.4 * ignite * Math.sqrt(boost) * (1 + wave * 0.5);
  m.halo.scale.set(hs, hs, 1);
  const blink = Math.sin(m.t * 18) > 0.2 ? 0.16 : 0.09;
  m.seekerHalo.scale.set(blink, blink, 1);
}

const artilleryShellCache = new Map();

function artilleryShellAssets(style) {
  let a = artilleryShellCache.get(style);
  if (a) return a;
  const isPlayer = style === 'player';
  const bodyColor = isPlayer ? 0x4b5836 : 0x3b424c;
  const bandColor = isPlayer ? 0xf59e0b : 0xef4444;
  const tracerColor = isPlayer ? 0xffb030 : 0xff5a2a;

  const body = new THREE.CylinderGeometry(0.11, 0.115, 0.42, 12);
  body.rotateX(Math.PI / 2);
  const ogive = new THREE.CylinderGeometry(0.055, 0.11, 0.22, 12);
  ogive.rotateX(Math.PI / 2);
  const fuze = new THREE.ConeGeometry(0.055, 0.14, 10);
  fuze.rotateX(Math.PI / 2);
  const heBand = new THREE.CylinderGeometry(0.116, 0.116, 0.06, 12);
  heBand.rotateX(Math.PI / 2);
  const copperBand = new THREE.CylinderGeometry(0.118, 0.118, 0.045, 12);
  copperBand.rotateX(Math.PI / 2);
  const boatTail = new THREE.CylinderGeometry(0.112, 0.082, 0.1, 12);
  boatTail.rotateX(Math.PI / 2);
  const tracer = new THREE.ConeGeometry(0.075, 0.36, 10, 1, true);
  tracer.rotateX(-Math.PI / 2);
  tracer.translate(0, 0, -0.18);

  a = {
    geo: { body, ogive, fuze, heBand, copperBand, boatTail, tracer },
    mat: {
      body: new THREE.MeshStandardMaterial({ color: bodyColor, metalness: 0.45, roughness: 0.46 }),
      ogive: new THREE.MeshStandardMaterial({ color: 0x2d333b, metalness: 0.55, roughness: 0.42 }),
      fuze: new THREE.MeshStandardMaterial({ color: 0xd4a448, metalness: 0.72, roughness: 0.32 }),
      heBand: new THREE.MeshStandardMaterial({ color: bandColor, metalness: 0.25, roughness: 0.45 }),
      copperBand: new THREE.MeshStandardMaterial({ color: 0xc26d38, metalness: 0.78, roughness: 0.3 }),
      tracer: new THREE.MeshBasicMaterial({
        color: tracerColor,
        transparent: true,
        opacity: 0.85,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        side: THREE.DoubleSide,
        toneMapped: false,
      }),
      halo: new THREE.SpriteMaterial({
        map: glowSpriteTexture(),
        color: tracerColor,
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        toneMapped: false,
        opacity: 0.65,
      }),
    },
  };
  artilleryShellCache.set(style, a);
  return a;
}

/**
 * Shared-resource 155mm howitzer artillery shell model, nose along +Z.
 * `style`: 'enemy' | 'player'. Resources are cached and must not be disposed by callers.
 */
export function createArtilleryShellVisual(style = 'enemy', scale = 1.15) {
  const { geo, mat } = artilleryShellAssets(style);
  const root = new THREE.Group();
  root.name = 'ArtilleryShell';
  const body = new THREE.Group();
  root.add(body);

  body.add(new THREE.Mesh(geo.body, mat.body));
  const ogive = new THREE.Mesh(geo.ogive, mat.ogive);
  ogive.position.z = 0.32;
  body.add(ogive);

  const fuze = new THREE.Mesh(geo.fuze, mat.fuze);
  fuze.position.z = 0.50;
  body.add(fuze);

  const heBand = new THREE.Mesh(geo.heBand, mat.heBand);
  heBand.position.z = 0.16;
  body.add(heBand);

  const copperBand = new THREE.Mesh(geo.copperBand, mat.copperBand);
  copperBand.position.z = -0.15;
  body.add(copperBand);

  const boatTail = new THREE.Mesh(geo.boatTail, mat.ogive);
  boatTail.position.z = -0.26;
  body.add(boatTail);

  const tracer = new THREE.Mesh(geo.tracer, mat.tracer);
  tracer.position.z = -0.31;
  body.add(tracer);

  const halo = new THREE.Sprite(mat.halo);
  halo.scale.set(0.95, 0.95, 1);
  halo.position.z = -0.34;
  halo.renderOrder = 11;
  body.add(halo);

  if (scale !== 1) root.scale.setScalar(scale);
  return root;
}
