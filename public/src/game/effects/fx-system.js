import * as THREE from 'three';
import { TileType } from '../types.js';
import {
  FxTex,
  RAMP_FIRE,
  RAMP_HOT_SMOKE,
  RAMP_NONE,
  RAMP_SMOKE,
  getSharedTextures,
  rand,
  rgb,
} from './atlas.js';
import {
  POINT_FS,
  POINT_VS,
  PointLayer,
  StreakLayer,
} from './pools.js';

/**
 * Missile motor looks. Player: modern low-smoke motor, bright golden-white flame and a light trail.
 * Enemy: older dirty propellant, redder flame, dense brown-grey soot trail and a heavy back-blast.
 */
const MISSILE_FX = {
  player: {
    flame: [1, 0.72, 0.3], hot: [1, 0.96, 0.82],
    smoke: [0.88, 0.87, 0.84], smokeAlpha: 0.36, smokeSize: 0.22, smokeGrow: [0.9, 1.2], smokeLife: [1.0, 1.5],
    hotSmoke: [1, 0.66, 0.3], soot: null,
    launchSmoke: [0.8, 0.79, 0.76], launchAlpha: 0.45, launchLife: [1.0, 1.6], launchGrow: 0.85,
    ring: 0xffd49a, light: 0xffc070,
  },
  enemy: {
    flame: [1, 0.42, 0.12], hot: [1, 0.76, 0.42],
    smoke: [0.36, 0.33, 0.3], smokeAlpha: 0.78, smokeSize: 0.32, smokeGrow: [1.5, 2.1], smokeLife: [2.4, 3.4],
    hotSmoke: [0.95, 0.4, 0.14], soot: [0.24, 0.22, 0.2],
    launchSmoke: [0.42, 0.39, 0.35], launchAlpha: 0.8, launchLife: [2.0, 3.0], launchGrow: 1.35,
    ring: 0xffa060, light: 0xff8a3a,
  },
};

const EMP_DOME_VS = `
  varying vec3 vNormalDir;
  varying vec3 vViewDir;
  varying float vY;
  varying float vAngle;
  void main() {
    vY = clamp(position.y, 0.0, 1.0);
    vAngle = atan(position.z, position.x);
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    vNormalDir = normalize(normalMatrix * normal);
    vViewDir = normalize(-mvPos.xyz);
    gl_Position = projectionMatrix * mvPos;
  }
`;

const EMP_DOME_FS = `
  uniform float uTime;
  uniform float uAlpha;
  uniform float uProgress;
  varying vec3 vNormalDir;
  varying vec3 vViewDir;
  varying float vY;
  varying float vAngle;
  void main() {
    float ndotv = abs(dot(normalize(vNormalDir), normalize(vViewDir)));
    float fresnel = pow(1.0 - ndotv, 2.2);
    float groundBand = smoothstep(0.22, 0.0, vY);
    float scan = 0.5 + 0.5 * sin(vY * 30.0 - uTime * 20.0);
    float shimmer = 0.72 + 0.28 * sin(vAngle * 10.0 + uTime * 14.0) * cos(vY * 14.0 - uTime * 9.0);
    float intensity = (fresnel * 1.15 + groundBand * 0.95 + scan * 0.22 * (1.0 - vY * 0.5)) * shimmer;
    float a = clamp(intensity * uAlpha, 0.0, 1.0);
    if (a < 0.005) discard;
    vec3 col = mix(vec3(0.18, 0.65, 1.0), vec3(0.88, 0.98, 1.0), clamp(fresnel * 0.85 + groundBand * 0.65 + (1.0 - uProgress) * 0.25, 0.0, 1.0));
    gl_FragColor = vec4(col * a, a);
  }
`;

const ECM_WAVE_VS = `
  varying vec2 vLocalXZ;
  void main() {
    vLocalXZ = position.xz;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const ECM_WAVE_FS = `
  uniform float uTime;
  uniform float uAlpha;
  uniform float uProgress;
  varying vec2 vLocalXZ;
  void main() {
    float r = length(vLocalXZ);
    if (r > 1.0 || r < 0.02) discard;
    float ang = atan(vLocalXZ.y, vLocalXZ.x);

    // Segmented radar-comb leading front
    float front = smoothstep(0.065, 0.0, abs(r - 0.95));
    float sectors = smoothstep(-0.15, 0.35, sin(ang * 4.0 + uTime * 3.4));
    float comb = 0.55 + 0.45 * sin(ang * 26.0 - uTime * 14.0);
    float lead = front * sectors * comb;

    // Phase-shifted trailing interference ripples
    float trailMask = smoothstep(0.45, 0.93, r) * smoothstep(0.98, 0.88, r);
    float ripples = pow(max(0.0, sin((r - 0.95) * 44.0 - uTime * 7.0)), 2.0);
    float trailSectors = 0.45 + 0.55 * cos(ang * 6.0 - uTime * 4.2);
    float trail = trailMask * ripples * trailSectors * 0.48;

    float intensity = (lead + trail) * uAlpha;
    if (intensity < 0.008) discard;
    vec3 col = mix(vec3(0.92, 0.54, 0.08), vec3(1.0, 0.93, 0.65), clamp(lead * 1.15 + (1.0 - uProgress) * 0.2, 0.0, 1.0));
    gl_FragColor = vec4(col * intensity, clamp(intensity, 0.0, 1.0));
  }
`;

export class FxSystem {
  /** @param {object} opts. */
  constructor({ lowQuality = false, light = null, getGroundHeight = null } = {}) {
    this.q = lowQuality ? 0.55 : 1;
    this.light = light;
    this.getGroundHeight = getGroundHeight;
    this.root = new THREE.Group();
    this.root.name = 'FxSystem';

    const tex = getSharedTextures();

    const makePointMat = (blending) =>
      new THREE.ShaderMaterial({
        uniforms: {
          uAtlas: { value: tex.atlas },
          uScale: { value: 40 },
        },
        vertexShader: POINT_VS,
        fragmentShader: POINT_FS,
        transparent: true,
        depthWrite: false,
        blending,
      });

    this.smoke = new PointLayer(lowQuality ? 520 : 1100, makePointMat(THREE.NormalBlending));
    this.smoke.points.renderOrder = 10;
    this.glow = new PointLayer(lowQuality ? 700 : 1500, makePointMat(THREE.AdditiveBlending));
    this.glow.points.renderOrder = 11;
    this.streaks = new StreakLayer(lowQuality ? 360 : 800);

    this.root.add(this.smoke.points);
    this.root.add(this.glow.points);
    this.root.add(this.streaks.mesh);

    const ringGeo = new THREE.PlaneGeometry(2, 2);
    ringGeo.rotateX(-Math.PI / 2);
    this.rings = [];
    for (let i = 0; i < 14; i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: tex.shockwave,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 9;
      this.root.add(mesh);
      this.rings.push({ mesh, mat, active: false });
    }

    const empDomeGeo = new THREE.SphereGeometry(
      1,
      lowQuality ? 20 : 32,
      lowQuality ? 10 : 16,
      0,
      Math.PI * 2,
      0,
      Math.PI * 0.5
    );
    this.empDomes = [];
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uAlpha: { value: 0 },
          uProgress: { value: 0 },
        },
        vertexShader: EMP_DOME_VS,
        fragmentShader: EMP_DOME_FS,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(empDomeGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 12;
      this.root.add(mesh);
      this.empDomes.push({ mesh, mat, active: false, age: 0, life: 1, r0: 0.5, r1: 7, arcAcc: 0, global: false });
    }

    this.ecmWaves = [];
    for (let i = 0; i < 4; i++) {
      const mat = new THREE.ShaderMaterial({
        uniforms: {
          uTime: { value: 0 },
          uAlpha: { value: 0 },
          uProgress: { value: 0 },
        },
        vertexShader: ECM_WAVE_VS,
        fragmentShader: ECM_WAVE_FS,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(ringGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 10;
      this.root.add(mesh);
      this.ecmWaves.push({
        mesh,
        mat,
        active: false,
        age: 0,
        life: 1.6,
        r0: 0.5,
        r1: 20,
        prevR: 0.5,
        arcAcc: 0,
        getTarget: null,
        targetHit: false,
      });
    }

    const decalGeo = new THREE.PlaneGeometry(1, 1);
    decalGeo.rotateX(-Math.PI / 2);
    this.decals = [];
    this.decalCursor = 0;
    for (let i = 0; i < (lowQuality ? 16 : 32); i++) {
      const mat = new THREE.MeshBasicMaterial({
        map: tex.scorch,
        color: 0x000000,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetUnits: -2,
      });
      const mesh = new THREE.Mesh(decalGeo, mat);
      mesh.visible = false;
      mesh.renderOrder = 1;
      this.root.add(mesh);
      this.decals.push({ mesh, mat, active: false });
    }

    this.emitters = [];
    this.timers = [];
    this._camDir = new THREE.Vector3();
    this._inv = new THREE.Matrix4();
    this._v = new THREE.Vector3();
    this._size = new THREE.Vector2();
  }

  clear() {
    this.smoke.clear();
    this.glow.clear();
    this.streaks.clear();
    this.rings.forEach((r) => {
      r.active = false;
      r.mesh.visible = false;
    });
    this.empDomes.forEach((d) => {
      d.active = false;
      d.mesh.visible = false;
    });
    this.ecmWaves.forEach((w) => {
      w.active = false;
      w.mesh.visible = false;
      w.getTarget = null;
    });
    this.decals.forEach((d) => {
      d.active = false;
      d.mesh.visible = false;
    });
    this.emitters.length = 0;
    this.timers.length = 0;
  }

  dispose() {
    this.clear();
    this.smoke.points.geometry.dispose();
    this.smoke.points.material.dispose();
    this.glow.points.geometry.dispose();
    this.glow.points.material.dispose();
    this.streaks.mesh.geometry.dispose();
    this.streaks.mesh.material.dispose();
    if (this.rings.length > 0) {
      this.rings[0].mesh.geometry.dispose();
      for (const r of this.rings) r.mat.dispose();
      this.rings.length = 0;
    }
    if (this.empDomes.length > 0) {
      this.empDomes[0].mesh.geometry.dispose();
      for (const d of this.empDomes) d.mat.dispose();
      this.empDomes.length = 0;
    }
    if (this.ecmWaves.length > 0) {
      for (const w of this.ecmWaves) w.mat.dispose();
      this.ecmWaves.length = 0;
    }
    if (this.decals.length > 0) {
      this.decals[0].mesh.geometry.dispose();
      for (const d of this.decals) d.mat.dispose();
      this.decals.length = 0;
    }
    this.root.clear();
  }

  /** Run `fn` after `delay` seconds of effect time (cleared with the system). */
  schedule(delay, fn) {
    this.timers.push({ t: delay, fn });
  }

  update(dt, camera, renderer) {
    renderer.getDrawingBufferSize(this._size);
    let scale = 40;
    if (camera.isOrthographicCamera) {
      const worldH = (camera.top - camera.bottom) / (camera.zoom || 1);
      scale = this._size.y / Math.max(0.001, worldH);
    } else {
      scale = this._size.y / 20;
    }
    this.smoke.points.material.uniforms.uScale.value = scale;
    this.glow.points.material.uniforms.uScale.value = scale;

    this.root.updateWorldMatrix(true, false);
    camera.getWorldDirection(this._camDir);
    this._inv.copy(this.root.matrixWorld).invert();
    this._camDir.transformDirection(this._inv);

    for (let i = this.timers.length - 1; i >= 0; i--) {
      const tm = this.timers[i];
      tm.t -= dt;
      if (tm.t <= 0) {
        this.timers.splice(i, 1);
        tm.fn();
      }
    }
    this.updateEmitters(dt);

    this.smoke.update(dt);
    this.glow.update(dt);
    this.streaks.update(dt, this._camDir);

    for (const r of this.rings) {
      if (!r.active) continue;
      r.age += dt;
      const t = r.age / r.life;
      if (t >= 1) {
        r.active = false;
        r.mesh.visible = false;
        continue;
      }
      const k = 1 - Math.pow(1 - t, 3);
      const curR = r.r0 + (r.r1 - r.r0) * k;
      r.mesh.scale.setScalar(curR);
      r.mat.opacity = r.alpha * Math.pow(1 - t, 1.3);

      if (r.electric && t < 0.88) {
        r.arcAcc += dt;
        if (r.arcAcc >= 0.045) {
          r.arcAcc -= 0.045;
          const baseCount = Math.min(9, Math.max(3, Math.round(curR * 0.42)));
          const count = this.n(baseCount);
          const px = r.mesh.position.x;
          const py = r.mesh.position.y;
          const pz = r.mesh.position.z;
          const arcAlpha = (r.electric.alpha ?? 0.9) * Math.pow(1 - t, 1.1);
          const arcColor = r.electric.color || [0.99, 0.86, 0.48];
          for (let i = 0; i < count; i++) {
            const ang = Math.random() * Math.PI * 2;
            const span = rand(0.14, 0.32);
            const rA = curR * rand(0.95, 1.04);
            const rMid = curR * rand(0.9, 1.1);
            const rB = curR * rand(0.95, 1.04);
            const yA = py + rand(0.02, 0.22);
            const yMid = py + rand(0.08, 0.38);
            const yB = py + rand(0.02, 0.22);
            const x0 = px + Math.cos(ang) * rA;
            const z0 = pz + Math.sin(ang) * rA;
            const xm = px + Math.cos(ang + span * 0.5) * rMid;
            const zm = pz + Math.sin(ang + span * 0.5) * rMid;
            const x1 = px + Math.cos(ang + span) * rB;
            const z1 = pz + Math.sin(ang + span) * rB;
            this.segment(x0, yA, z0, xm, yMid, zm, arcColor, 0.085, 0.1, arcAlpha);
            this.segment(xm, yMid, zm, x1, yB, z1, arcColor, 0.085, 0.1, arcAlpha);
          }
        }
      }
    }

    for (const d of this.empDomes) {
      if (!d.active) continue;
      d.age += dt;
      const t = d.age / d.life;
      if (t >= 1) {
        d.active = false;
        d.mesh.visible = false;
        continue;
      }
      const k = 1 - Math.pow(1 - t, 2.4);
      const curR = d.r0 + (d.r1 - d.r0) * k;
      const curH = Math.min(curR * 0.55, d.global ? 14 : 6.5);
      d.mesh.scale.set(curR, curH, curR);
      d.mat.uniforms.uTime.value += dt;
      d.mat.uniforms.uProgress.value = t;
      const fadeIn = t < 0.08 ? t / 0.08 : 1;
      d.mat.uniforms.uAlpha.value = Math.pow(1 - t, 1.15) * fadeIn * 0.85;

      d.arcAcc += dt;
      if (t < 0.85 && d.arcAcc >= 0.045) {
        d.arcAcc -= 0.045;
        const count = this.n(d.global ? 6 : 4);
        const arcColor = [0.45, 0.88, 1.0];
        const px = d.mesh.position.x;
        const pz = d.mesh.position.z;
        for (let i = 0; i < count; i++) {
          const ang = Math.random() * Math.PI * 2;
          const span = rand(0.18, 0.38);
          const rA = curR * rand(0.95, 1.03);
          const rB = curR * rand(0.95, 1.03);
          const x0 = px + Math.cos(ang) * rA;
          const z0 = pz + Math.sin(ang) * rA;
          const x1 = px + Math.cos(ang + span) * rB;
          const z1 = pz + Math.sin(ang + span) * rB;
          this.segment(x0, rand(0.12, 0.55), z0, x1, rand(0.12, 0.55), z1, arcColor, 0.11, 0.12, 0.95);
        }
      }
    }

    for (const w of this.ecmWaves) {
      if (!w.active) continue;
      w.age += dt;
      const t = w.age / w.life;
      if (t >= 1) {
        w.active = false;
        w.mesh.visible = false;
        w.getTarget = null;
        continue;
      }
      const k = 1 - Math.pow(1 - t, 2.5);
      const curR = w.r0 + (w.r1 - w.r0) * k;
      w.mesh.scale.setScalar(curR);
      w.mat.uniforms.uTime.value += dt;
      w.mat.uniforms.uProgress.value = t;
      const fadeIn = t < 0.06 ? t / 0.06 : 1;
      w.mat.uniforms.uAlpha.value = Math.pow(1 - t, 1.2) * fadeIn * 0.85;

      const px = w.mesh.position.x;
      const py = w.mesh.position.y;
      const pz = w.mesh.position.z;

      // Induced static discharge when the wavefront sweeps over the player tank
      if (!w.targetHit && w.getTarget) {
        const tgt = w.getTarget();
        if (tgt) {
          const dist = Math.hypot(tgt.x - px, tgt.z - pz);
          if (dist >= w.prevR && dist <= curR) {
            w.targetHit = true;
            this.electric(tgt.x, 1.35, tgt.z, 0xfde68a, 3, 0.75);
            this.sparks(tgt.x, 1.35, tgt.z, 0xfbbf24, 5, { speed: 2.2, up: 1.0 });
          }
        }
      }
      w.prevR = curR;

      // Edge mini-lightning + occasional vertical discharge spikes
      w.arcAcc += dt;
      if (t < 0.88 && w.arcAcc >= 0.045) {
        w.arcAcc -= 0.045;
        const count = this.n(Math.min(8, Math.max(3, Math.round(curR * 0.36))));
        const arcAlpha = 0.88 * Math.pow(1 - t, 1.15);
        const arcColor = [0.99, 0.88, 0.52];
        for (let i = 0; i < count; i++) {
          const ang = Math.random() * Math.PI * 2;
          const span = rand(0.14, 0.3);
          const rA = curR * rand(0.93, 1.02);
          const rMid = curR * rand(0.89, 1.06);
          const rB = curR * rand(0.93, 1.02);
          const isVerticalSpike = i % 3 === 0;
          const yA = py + rand(0.02, 0.16);
          const yMid = py + (isVerticalSpike ? rand(0.36, 0.68) : rand(0.08, 0.3));
          const yB = py + rand(0.02, 0.22);
          const x0 = px + Math.cos(ang) * rA;
          const z0 = pz + Math.sin(ang) * rA;
          const xm = px + Math.cos(ang + span * 0.5) * rMid;
          const zm = pz + Math.sin(ang + span * 0.5) * rMid;
          const x1 = px + Math.cos(ang + span) * rB;
          const z1 = pz + Math.sin(ang + span) * rB;
          this.segment(x0, yA, z0, xm, yMid, zm, arcColor, 0.08, 0.1, arcAlpha);
          this.segment(xm, yMid, zm, x1, yB, z1, arcColor, 0.08, 0.1, arcAlpha);
        }
      }
    }

    for (const d of this.decals) {
      if (!d.active) continue;
      d.age += dt;
      if (d.age >= d.life) {
        d.active = false;
        d.mesh.visible = false;
        continue;
      }
      const fadeIn = Math.min(1, d.age / 0.15);
      const fadeOut = Math.min(1, (d.life - d.age) / 3);
      d.mat.opacity = d.alpha * fadeIn * fadeOut;
    }
  }

  /** Spawn a point particle. `layer`: 'glow' (additive) or 'smoke' (alpha). */
  point(layer, o) {
    const p = (layer === 'smoke' ? this.smoke : this.glow).alloc();
    if (!p) return null;
    p.x = o.x;
    p.y = o.y;
    p.z = o.z;
    p.vx = o.vx || 0;
    p.vy = o.vy || 0;
    p.vz = o.vz || 0;
    p.age = 0;
    p.delay = o.delay || 0;
    p.life = o.life;
    p.size0 = o.size;
    p.size1 = o.size1 ?? o.size;
    const c = o.color || [1, 1, 1];
    p.r = c[0];
    p.g = c[1];
    p.b = c[2];
    p.alpha = o.alpha ?? 1;
    p.tex = o.tex ?? FxTex.GLOW;
    p.ramp = o.ramp ?? RAMP_NONE;
    p.heat = o.heat ?? 1;
    p.gravity = o.gravity || 0;
    p.drag = o.drag || 0;
    const soft = p.tex !== FxTex.CHUNK && p.tex !== FxTex.SPARK && p.tex !== FxTex.MOTE;
    p.floor = o.floor ?? (soft ? Math.max(0.04, Math.max(p.size0, p.size1) * 0.36) : 0.04);
    if (p.y < p.floor) p.y = p.floor;
    p.bounce = o.bounce || 0;
    p.rot = o.rot ?? Math.random() * Math.PI * 2;
    p.rotV = o.rotV || 0;
    p.fadeIn = o.fadeIn || 0;
    p.fadeOut = o.fadeOut ?? true;
    return p;
  }

  /** Spawn a moving, velocity-stretched spark streak. */
  streak(o) {
    const s = this.streaks.alloc();
    if (!s) return null;
    s.fixed = false;
    s.x = o.x;
    s.y = o.y;
    s.z = o.z;
    s.vx = o.vx || 0;
    s.vy = o.vy || 0;
    s.vz = o.vz || 0;
    s.age = 0;
    s.delay = o.delay || 0;
    s.life = o.life;
    s.len = o.len ?? 0.03;
    s.width = o.width ?? 0.06;
    const c = o.color || [1, 0.7, 0.3];
    s.r = c[0];
    s.g = c[1];
    s.b = c[2];
    s.alpha = o.alpha ?? 1;
    s.gravity = o.gravity || 0;
    s.drag = o.drag || 0;
    s.floor = o.floor ?? 0.05;
    s.cool = o.cool ?? true;
    s.shrink = o.shrink ?? true;
    return s;
  }

  /** Spawn a fixed glowing segment (tracer / beam) that fades in place. */
  segment(x0, y0, z0, x1, y1, z1, color, width, life, alpha = 1, delay = 0) {
    const s = this.streaks.alloc();
    if (!s) return null;
    s.fixed = true;
    s.tx = x0;
    s.ty = y0;
    s.tz = z0;
    s.x = x1;
    s.y = y1;
    s.z = z1;
    s.age = 0;
    s.delay = delay;
    s.life = life;
    s.width = width;
    s.r = color[0];
    s.g = color[1];
    s.b = color[2];
    s.alpha = alpha;
    s.cool = false;
    s.shrink = false;
    return s;
  }

  shockwave(x, y, z, r0, r1, colorHex, life = 0.4, alpha = 0.85, electric = null) {
    const ring = this.rings.find((r) => !r.active);
    if (!ring) return;
    ring.active = true;
    ring.age = 0;
    ring.life = life;
    ring.r0 = r0;
    ring.r1 = r1;
    ring.alpha = alpha;
    ring.electric = electric;
    ring.arcAcc = 0;
    ring.mat.color.setHex(colorHex);
    ring.mat.opacity = alpha;
    ring.mesh.position.set(x, y, z);
    ring.mesh.scale.setScalar(r0);
    ring.mesh.visible = true;
  }

  scorch(x, z, size, life = 14, alpha = 0.78) {
    const d = this.decals[this.decalCursor];
    this.decalCursor = (this.decalCursor + 1) % this.decals.length;
    d.active = true;
    d.age = 0;
    d.life = life;
    d.alpha = alpha;
    d.mat.opacity = 0;
    const groundY = this.getGroundHeight ? this.getGroundHeight(x, z) : 0;
    d.mesh.position.set(x, groundY + 0.025, z);
    d.mesh.rotation.y = Math.random() * Math.PI * 2;
    d.mesh.scale.set(size, 1, size);
    d.mesh.visible = true;
  }

  flash(x, y, z, colorHex, intensity) {
    if (!this.light) return;
    this.root.updateWorldMatrix(true, false);
    this._v.set(x, y, z);
    this.root.localToWorld(this._v);
    this.light.position.copy(this._v);
    this.light.color.setHex(colorHex);
    this.light.intensity = Math.max(this.light.intensity, intensity);
  }

  n(count) {
    return Math.max(1, Math.round(count * this.q));
  }

  addEmitter(kind, x, y, z, life, scale = 1) {
    if (kind === 'wisp') {
      let wispCount = 0;
      let firstWispIdx = -1;
      for (let i = 0; i < this.emitters.length; i++) {
        if (this.emitters[i].kind === 'wisp') {
          if (firstWispIdx < 0) firstWispIdx = i;
          wispCount++;
        }
      }
      if (wispCount >= 12 && firstWispIdx >= 0) {
        this.emitters.splice(firstWispIdx, 1);
      }
    }
    this.emitters.push({ kind, x, y, z, life, age: 0, acc: 0, scale });
  }

  updateEmitters(dt) {
    for (let i = this.emitters.length - 1; i >= 0; i--) {
      const e = this.emitters[i];
      e.age += dt;
      if (e.age >= e.life) {
        this.emitters.splice(i, 1);
        continue;
      }
      if (e.kind === 'screen') {
        this.updateScreenEmitter(e, dt);
        continue;
      }
      const strength = 1 - e.age / e.life;
      e.acc += dt;
      const interval = (e.kind === 'burn' ? 0.045 : e.kind === 'wisp' ? 0.26 : 0.09) / this.q;
      while (e.acc >= interval) {
        e.acc -= interval;
        const s = e.scale;
        if (e.kind === 'burn') {
          if (Math.random() < 0.35 + strength * 0.6) {
            this.point('glow', {
              x: e.x + rand(-0.35, 0.35) * s,
              y: e.y + rand(0, 0.2),
              z: e.z + rand(-0.35, 0.35) * s,
              vx: rand(-0.3, 0.3),
              vy: rand(1.2, 2.4) * s,
              vz: rand(-0.3, 0.3),
              drag: 1.5,
              life: rand(0.35, 0.6),
              size: rand(0.35, 0.6) * s * (0.6 + strength * 0.4),
              size1: rand(0.7, 1.0) * s * (0.6 + strength * 0.4),
              tex: FxTex.FIRE,
              ramp: RAMP_FIRE,
              heat: 1.15,
              rotV: rand(-2, 2),
            });
          }
          this.point('smoke', {
            x: e.x + rand(-0.25, 0.25) * s,
            y: e.y + 0.45 * s,
            z: e.z + rand(-0.25, 0.25) * s,
            vx: rand(-0.25, 0.25) + 0.35,
            vy: rand(1.4, 2.2) * s,
            vz: rand(-0.25, 0.25) + 0.2,
            drag: 0.6,
            gravity: -0.15,
            life: rand(1.8, 2.8),
            size: rand(0.45, 0.7) * s,
            size1: rand(1.8, 2.6) * s,
            color: [0.15, 0.142, 0.135],
            alpha: 0.75 * (0.4 + strength * 0.6),
            tex: FxTex.SMOKE,
            ramp: RAMP_HOT_SMOKE,
            fadeIn: 0.2,
            rotV: rand(-0.6, 0.6),
          });
        } else if (e.kind === 'wisp') {
          this.point('smoke', {
            x: e.x + rand(-0.1, 0.1) * s,
            y: e.y,
            z: e.z + rand(-0.1, 0.1) * s,
            vx: rand(-0.12, 0.12) + 0.12,
            vy: rand(0.5, 0.95),
            vz: rand(-0.12, 0.12) + 0.08,
            drag: 0.7,
            gravity: -0.06,
            life: rand(0.9, 1.4),
            size: 0.22 * s,
            size1: 0.72 * s,
            color: [0.35, 0.34, 0.32],
            alpha: 0.28 * strength,
            tex: FxTex.SMOKE,
            ramp: RAMP_SMOKE,
            fadeIn: 0.14,
            rotV: rand(-0.4, 0.4),
          });
        } else {
          this.point('smoke', {
            x: e.x + rand(-0.2, 0.2) * s,
            y: e.y,
            z: e.z + rand(-0.2, 0.2) * s,
            vx: rand(-0.2, 0.2) + 0.25,
            vy: rand(0.8, 1.4),
            vz: rand(-0.2, 0.2) + 0.15,
            drag: 0.6,
            gravity: -0.1,
            life: rand(1.4, 2.2),
            size: 0.4 * s,
            size1: 1.6 * s,
            color: [0.22, 0.21, 0.2],
            alpha: 0.4 * strength,
            tex: FxTex.SMOKE,
            ramp: RAMP_SMOKE,
            fadeIn: 0.25,
            rotV: rand(-0.5, 0.5),
          });
        }
      }
    }
  }

  /** Cannon muzzle blast: star flash, forward flame tongue, muzzle-brake side jets. */
  muzzleFlash(x, y, z, dx, dz, { scale = 1, tint = 0xffb347, smoke = true, light = true } = {}) {
    const s = scale;
    const tc = rgb(tint);
    const px = dz;
    const pz = -dx;

    this.point('glow', {
      x, y, z,
      life: 0.085,
      size: 1.9 * s,
      size1: 2.4 * s,
      tex: FxTex.FLARE,
      color: [1, 0.96, 0.85],
      alpha: 1,
    });
    this.point('glow', {
      x: x + dx * 0.2 * s, y, z: z + dz * 0.2 * s,
      life: 0.16,
      size: 3.2 * s,
      size1: 3.8 * s,
      tex: FxTex.GLOW,
      color: tc,
      alpha: 0.75,
    });

    const tongue = this.n(5);
    for (let i = 0; i < tongue; i++) {
      const k = i / Math.max(1, tongue - 1);
      const spd = (5 + k * 9) * s;
      this.point('glow', {
        x: x + dx * k * 0.25 * s,
        y,
        z: z + dz * k * 0.25 * s,
        vx: dx * spd + rand(-0.6, 0.6),
        vy: rand(-0.2, 0.4),
        vz: dz * spd + rand(-0.6, 0.6),
        drag: 9,
        life: rand(0.08, 0.15),
        size: (0.8 - k * 0.25) * s,
        size1: (1.4 - k * 0.4) * s,
        tex: FxTex.FIRE,
        ramp: RAMP_FIRE,
        heat: 0.8,
        rotV: rand(-6, 6),
      });
    }

    for (const side of [-1, 1]) {
      for (let j = 0; j < 2; j++) {
        const spd = rand(3.5, 6) * s;
        this.point('glow', {
          x, y, z,
          vx: px * side * spd + dx * 1.2,
          vy: rand(0, 0.6),
          vz: pz * side * spd + dz * 1.2,
          drag: 10,
          life: rand(0.07, 0.12),
          size: 0.5 * s,
          size1: 1.0 * s,
          tex: FxTex.FIRE,
          ramp: RAMP_FIRE,
          heat: 0.9,
        });
      }
    }

    const sparks = this.n(6);
    for (let i = 0; i < sparks; i++) {
      const spread = rand(-0.35, 0.35);
      const cs = Math.cos(spread);
      const sn = Math.sin(spread);
      const vx = dx * cs - dz * sn;
      const vz = dx * sn + dz * cs;
      const spd = rand(12, 22) * s;
      this.streak({
        x, y, z,
        vx: vx * spd,
        vy: rand(0, 2.5),
        vz: vz * spd,
        drag: 5,
        gravity: 6,
        life: rand(0.12, 0.24),
        len: 0.025,
        width: 0.05 * s,
        color: [1, 0.6, 0.2],
      });
    }

    if (smoke) {
      const puffs = this.n(6);
      for (let i = 0; i < puffs; i++) {
        const k = i / Math.max(1, puffs - 1);
        const side = i % 2 === 0 ? 1 : -1;
        this.point('smoke', {
          x: x + dx * k * 0.5 * s,
          y: y + rand(-0.05, 0.1),
          z: z + dz * k * 0.5 * s,
          vx: dx * rand(1.2, 3.2) * s + px * side * rand(0.4, 1.4),
          vy: rand(0.3, 0.8),
          vz: dz * rand(1.2, 3.2) * s + pz * side * rand(0.4, 1.4),
          drag: 2.4,
          gravity: -0.35,
          life: rand(0.9, 1.6),
          size: 0.55 * s,
          size1: rand(1.6, 2.3) * s,
          color: [0.68, 0.66, 0.62],
          alpha: 0.55,
          tex: FxTex.SMOKE,
          ramp: RAMP_SMOKE,
          fadeIn: 0.06,
          rotV: rand(-1, 1),
        });
      }
    }

    if (light) this.flash(x, y + 0.6, z, tint, 3.2 * s);
  }

  /** Per-frame glowing tracer tail for a flying shell. */
  shellTrail(x0, y0, z0, x1, y1, z1, colorHex, width = 0.14, life = 0.14) {
    this.segment(x0, y0, z0, x1, y1, z1, rgb(colorHex), width, life, 0.95);
  }

  /** Caliber-scaled shell detonation core: flash, fireball, hot smoke, light pulse, and heavy shockwave. */
  _shellBlastCore(x, y, z, { heavy = false, light = false, tint = 0xff8a2a, shockwaveY = null } = {}) {
    const c = rgb(tint);
    if (light) {
      this.point('glow', { x, y, z, life: 0.06, size: 0.7, size1: 0.95, tex: FxTex.FLARE, color: [1, 0.96, 0.85] });
      this.point('glow', { x, y, z, life: 0.12, size: 0.95, tex: FxTex.GLOW, color: c, alpha: 0.42 });
      this.point('glow', {
        x, y, z,
        life: 0.16,
        size: 0.28,
        size1: 0.62,
        tex: FxTex.FIRE,
        ramp: RAMP_FIRE,
        rotV: rand(-3, 3),
      });
      this.point('smoke', {
        x, y: y + 0.05, z,
        vy: rand(0.4, 0.9),
        drag: 2.4,
        gravity: -0.2,
        life: 0.45,
        size: 0.25,
        size1: 0.65,
        color: [0.24, 0.22, 0.21],
        alpha: 0.48,
        tex: FxTex.SMOKE,
        ramp: RAMP_HOT_SMOKE,
        fadeIn: 0.03,
      });
      this.flash(x, y + 0.3, z, tint, 0.75);
      return;
    }

    const flareSize = heavy ? 1.9 : 1.35;
    const flareSize1 = heavy ? 2.5 : 1.8;
    this.point('glow', {
      x, y, z,
      life: heavy ? 0.11 : 0.09,
      size: flareSize,
      size1: flareSize1,
      tex: FxTex.FLARE,
      color: [1, 0.97, 0.88],
    });
    this.point('glow', {
      x, y, z,
      life: heavy ? 0.28 : 0.22,
      size: heavy ? 3.1 : 2.1,
      tex: FxTex.GLOW,
      color: c,
      alpha: heavy ? 0.8 : 0.68,
    });

    const nFire = this.n(heavy ? 5 : 3);
    const fireSpread = heavy ? 1.9 : 1.15;
    for (let i = 0; i < nFire; i++) {
      const a = Math.random() * Math.PI * 2;
      const h = rand(0.3, fireSpread);
      this.point('glow', {
        x: x + rand(-0.16, 0.16),
        y: y + rand(-0.04, 0.12),
        z: z + rand(-0.16, 0.16),
        vx: Math.cos(a) * h,
        vy: rand(0.6, heavy ? 2.5 : 1.6),
        vz: Math.sin(a) * h,
        drag: 3.4,
        gravity: -0.6,
        life: heavy ? rand(0.26, 0.44) : rand(0.22, 0.36),
        size: heavy ? 0.65 : 0.45,
        size1: heavy ? 1.65 : 1.15,
        tex: FxTex.FIRE,
        ramp: RAMP_FIRE,
        heat: heavy ? 1.0 : 0.85,
        rotV: rand(-3, 3),
      });
    }

    const nSmoke = this.n(heavy ? 3 : 2);
    for (let i = 0; i < nSmoke; i++) {
      const a = Math.random() * Math.PI * 2;
      const h = rand(0.2, heavy ? 1.1 : 0.65);
      this.point('smoke', {
        x: x + rand(-0.14, 0.14),
        y: y + 0.08,
        z: z + rand(-0.14, 0.14),
        vx: Math.cos(a) * h,
        vy: rand(0.7, heavy ? 1.8 : 1.3),
        vz: Math.sin(a) * h,
        drag: 2.0,
        gravity: -0.35,
        delay: 0.03,
        life: heavy ? rand(0.8, 1.3) : rand(0.65, 1.05),
        size: heavy ? 0.58 : 0.42,
        size1: heavy ? 1.65 : 1.15,
        color: heavy ? [0.18, 0.17, 0.16] : [0.22, 0.2, 0.19],
        alpha: heavy ? 0.72 : 0.62,
        tex: FxTex.SMOKE,
        ramp: RAMP_HOT_SMOKE,
        fadeIn: 0.04,
        rotV: rand(-1.2, 1.2),
      });
    }

    this.flash(x, y + (heavy ? 0.5 : 0.4), z, tint, heavy ? 3.2 : 2.0);
    if (heavy) {
      this.shockwave(x, shockwaveY ?? Math.max(0.06, y * 0.2), z, 0.22, 1.85, 0xff9a3c, 0.32, 0.65);
    }
  }

  /** Ground/water impact plume for ballistic cannon shells hitting y <= groundY. */
  groundImpact(x, y, z, { surface = null, isWater = false, isHeavy = false, isLight = false, dirX = 0, dirZ = 0 } = {}) {
    const gy = Math.max(0.04, y);
    if (isWater || surface === TileType.WATER || surface === TileType.DEEP_WATER) {
      this.shockwave(x, gy + 0.04, z, 0.2, isHeavy ? 2.1 : 1.35, 0xbae6fd, 0.5, 0.72);
      this.shockwave(x, gy + 0.05, z, 0.12, isHeavy ? 1.25 : 0.85, 0xe0f2fe, 0.34, 0.78);
      const nw = this.n(isHeavy ? 8 : 5);
      for (let i = 0; i < nw; i++) {
        this.point('smoke', {
          x: x + rand(-0.1, 0.1),
          y: gy + 0.08,
          z: z + rand(-0.1, 0.1),
          vx: rand(-0.6, 0.6),
          vy: isHeavy ? rand(3.5, 6.8) : rand(2.6, 5.0),
          vz: rand(-0.6, 0.6),
          drag: 1.5,
          gravity: 13,
          life: rand(0.38, 0.68),
          size: 0.24,
          size1: isHeavy ? 0.82 : 0.58,
          color: [0.85, 0.95, 1.0],
          alpha: 0.76,
          tex: FxTex.SMOKE,
          ramp: RAMP_SMOKE,
        });
      }
      const ndrop = this.n(isHeavy ? 8 : 5);
      for (let i = 0; i < ndrop; i++) {
        const a = Math.random() * Math.PI * 2;
        const h = rand(0.7, isHeavy ? 2.8 : 1.9);
        this.point('smoke', {
          x,
          y: gy + 0.12,
          z,
          vx: Math.cos(a) * h,
          vy: rand(3.0, isHeavy ? 6.2 : 4.5),
          vz: Math.sin(a) * h,
          gravity: 15,
          drag: 0.7,
          life: rand(0.35, 0.6),
          size: rand(0.08, 0.14),
          color: [0.82, 0.94, 1.0],
          alpha: 0.88,
          tex: FxTex.CHUNK,
        });
      }
      return;
    }

    let dust = [0.52, 0.43, 0.31];
    let chunk = [0.38, 0.31, 0.22];
    let sparkColor = 0xd6a86c;
    let isHardSurface = false;
    if (surface === TileType.SAND) {
      dust = [0.76, 0.66, 0.48];
      chunk = [0.68, 0.57, 0.4];
      sparkColor = 0xe8c382;
    } else if (surface === TileType.ROAD || surface === TileType.STONE) {
      dust = [0.54, 0.54, 0.56];
      chunk = [0.46, 0.46, 0.48];
      sparkColor = 0xffd080;
      isHardSurface = true;
    } else if (surface === TileType.ICE) {
      dust = [0.78, 0.9, 0.98];
      chunk = [0.72, 0.88, 1.0];
      sparkColor = 0xbae6fd;
    } else if (surface === TileType.SWAMP || surface === TileType.OIL_SLICK) {
      dust = [0.24, 0.21, 0.17];
      chunk = [0.18, 0.16, 0.13];
    }

    const k = isHeavy ? 1.4 : isLight ? 0.6 : 1;
    this._shellBlastCore(x, gy + 0.14, z, {
      heavy: isHeavy,
      light: isLight,
      tint: isHeavy ? 0xff7a22 : 0xff9a3c,
      shockwaveY: gy + 0.05,
    });

    if (isHeavy) {
      this.scorch(x, z, 1.35, 10, 0.52);
      this.addEmitter('wisp', x, gy + 0.12, z, 2.2, 0.9);
    }

    const hasDir = dirX !== 0 || dirZ !== 0;
    const fwdAng = hasDir ? Math.atan2(dirZ, dirX) : 0;
    const nc = this.n(isHeavy ? 8 : 4);
    for (let i = 0; i < nc; i++) {
      const a = hasDir && i < nc * 0.5 ? fwdAng + rand(-0.85, 0.85) : Math.random() * Math.PI * 2;
      const h = rand(1.4, isHeavy ? 5.2 : 3.2);
      const shade = rand(0.8, 1.15);
      this.point('smoke', {
        x,
        y: gy + 0.1,
        z,
        vx: Math.cos(a) * h,
        vy: rand(2.2, isHeavy ? 5.6 : 3.8),
        vz: Math.sin(a) * h,
        gravity: 16,
        drag: 0.65,
        bounce: 0.25,
        floor: gy,
        life: rand(0.55, 1.05),
        size: rand(0.09, isHeavy ? 0.19 : 0.14),
        color: [chunk[0] * shade, chunk[1] * shade, chunk[2] * shade],
        alpha: 0.95,
        tex: FxTex.CHUNK,
        rotV: rand(-10, 10),
      });
    }

    const nd = this.n(isHeavy ? 6 : 4);
    for (let i = 0; i < nd; i++) {
      const isSkirt = i < nd * 0.5;
      const a = Math.random() * Math.PI * 2;
      const h = isSkirt ? rand(1.2, 2.5) * k : rand(0.2, 0.9) * k;
      this.point('smoke', {
        x: x + rand(-0.14, 0.14),
        y: gy + 0.06,
        z: z + rand(-0.14, 0.14),
        vx: Math.cos(a) * h,
        vy: isSkirt ? rand(0.35, 0.9) : rand(1.3, 2.8) * k,
        vz: Math.sin(a) * h,
        drag: 2.6,
        gravity: isSkirt ? 0.5 : 2.1,
        life: rand(0.45, 0.9),
        size: 0.32 * k,
        size1: rand(0.85, 1.3) * k,
        color: dust,
        alpha: 0.66,
        tex: FxTex.SMOKE,
        ramp: RAMP_SMOKE,
        fadeIn: 0.03,
      });
    }

    const sparkCount = (isHeavy ? 7 : 3) + (isHardSurface ? 4 : 0);
    this.sparks(x, gy + 0.08, z, isHeavy ? 0xff9a3c : sparkColor, sparkCount, {
      speed: isHeavy || isHardSurface ? 0.85 : 0.55,
      up: 0.8,
    });
  }

  /** Hot sparks fan (generic hit / weld / ram). */
  sparks(x, y, z, colorHex, count = 8, { speed = 1, up = 1 } = {}) {
    const c = rgb(colorHex);
    const n = this.n(count);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const h = rand(2, 9) * speed;
      this.streak({
        x, y, z,
        vx: Math.cos(a) * h,
        vy: rand(1.5, 7) * up,
        vz: Math.sin(a) * h,
        gravity: 16,
        drag: 1.4,
        life: rand(0.25, 0.55),
        len: 0.03,
        width: 0.055,
        color: c,
      });
    }
    this.point('glow', {
      x, y, z,
      life: 0.1,
      size: 0.7 + count * 0.03,
      size1: 0.9 + count * 0.04,
      tex: FxTex.FLARE,
      color: [1, 0.92, 0.75],
      alpha: 0.85,
    });
    this.point('glow', {
      x, y, z,
      life: 0.18,
      size: 1.1,
      tex: FxTex.GLOW,
      color: c,
      alpha: 0.55,
    });
  }

  /** Penetrating hit on armour: white-hot flash, molten spall, burst of fire and smoke. */
  armorHit(x, y, z, { scale = 1, colorHex = 0xffa040, dirX = 0, dirZ = 0 } = {}) {
    const s = scale;
    const c = rgb(colorHex);
    this.point('glow', { x, y, z, life: 0.09, size: 1.5 * s, size1: 1.9 * s, tex: FxTex.FLARE, color: [1, 0.97, 0.88] });
    this.point('glow', { x, y, z, life: 0.25, size: 2.0 * s, tex: FxTex.GLOW, color: c, alpha: 0.65 });
    const fire = this.n(4);
    for (let i = 0; i < fire; i++) {
      this.point('glow', {
        x: x + rand(-0.15, 0.15), y, z: z + rand(-0.15, 0.15),
        vx: rand(-1.5, 1.5) * s,
        vy: rand(0.5, 2.2) * s,
        vz: rand(-1.5, 1.5) * s,
        drag: 4,
        life: rand(0.25, 0.4),
        size: 0.45 * s,
        size1: 1.05 * s,
        tex: FxTex.FIRE,
        ramp: RAMP_FIRE,
        rotV: rand(-3, 3),
      });
    }
    const hasDir = dirX !== 0 || dirZ !== 0;
    const backAng = hasDir ? Math.atan2(-dirZ, -dirX) : 0;
    const n = this.n(16);
    for (let i = 0; i < n; i++) {
      const a = hasDir && i < n * 0.65 ? backAng + rand(-0.95, 0.95) : Math.random() * Math.PI * 2;
      const h = rand(3, 11) * s;
      this.streak({
        x, y, z,
        vx: Math.cos(a) * h,
        vy: rand(2, 8) * s,
        vz: Math.sin(a) * h,
        gravity: 18,
        drag: 1.2,
        life: rand(0.35, 0.7),
        len: 0.035,
        width: 0.06,
        color: [1, 0.55, 0.15],
      });
    }
    const nSpall = this.n(3);
    for (let i = 0; i < nSpall; i++) {
      const a = hasDir ? backAng + rand(-1.1, 1.1) : Math.random() * Math.PI * 2;
      const h = rand(2.2, 5.5) * s;
      this.point('smoke', {
        x, y, z,
        vx: Math.cos(a) * h,
        vy: rand(2.0, 5.0) * s,
        vz: Math.sin(a) * h,
        gravity: 18,
        drag: 0.6,
        bounce: 0.3,
        life: rand(0.55, 0.95),
        size: rand(0.08, 0.14) * s,
        color: [0.32, 0.3, 0.28],
        alpha: 0.95,
        tex: FxTex.CHUNK,
        rotV: rand(-10, 10),
      });
    }
    if (s >= 1.0) {
      this.shockwave(x, Math.max(0.08, y * 0.25), z, 0.2, 1.15 * s, colorHex, 0.22, 0.48);
    }
    const smoke = this.n(4);
    for (let i = 0; i < smoke; i++) {
      this.point('smoke', {
        x, y: y + 0.1, z,
        vx: rand(-0.8, 0.8),
        vy: rand(0.8, 1.6),
        vz: rand(-0.8, 0.8),
        drag: 1.8,
        gravity: -0.4,
        delay: 0.04,
        life: rand(0.9, 1.4),
        size: 0.5 * s,
        size1: 1.5 * s,
        color: [0.2, 0.19, 0.18],
        alpha: 0.6,
        tex: FxTex.SMOKE,
        ramp: RAMP_HOT_SMOKE,
        fadeIn: 0.05,
        rotV: rand(-1, 1),
      });
    }
    this.flash(x, y + 0.5, z, 0xff9a3c, 2.6 * s);
  }

  /** Non-penetrating hit / ricochet: cold blue-white spray deflected off the plate. */
  ricochet(x, y, z, { dirX = 0, dirZ = 0 } = {}) {
    this.point('glow', { x, y, z, life: 0.08, size: 1.1, size1: 1.35, tex: FxTex.FLARE, color: [0.85, 0.94, 1] });
    this.point('glow', { x, y, z, life: 0.16, size: 1.4, tex: FxTex.GLOW, color: [0.45, 0.7, 1], alpha: 0.6 });
    const baseAng = Math.atan2(-dirZ, -dirX);
    const hasDir = dirX !== 0 || dirZ !== 0;
    const n = this.n(12);
    for (let i = 0; i < n; i++) {
      const a = hasDir ? baseAng + rand(-1.3, 1.3) : Math.random() * Math.PI * 2;
      const h = rand(6, 15);
      this.streak({
        x, y, z,
        vx: Math.cos(a) * h,
        vy: rand(1, 6),
        vz: Math.sin(a) * h,
        gravity: 14,
        drag: 2,
        life: rand(0.2, 0.42),
        len: 0.04,
        width: 0.05,
        color: [0.55, 0.78, 1],
      });
    }
    const deflectAng = (hasDir ? baseAng : Math.random() * Math.PI * 2) + rand(-0.6, 0.6);
    const tracerH = rand(18, 26);
    this.streak({
      x, y, z,
      vx: Math.cos(deflectAng) * tracerH,
      vy: rand(7, 13),
      vz: Math.sin(deflectAng) * tracerH,
      gravity: 6,
      drag: 0.3,
      life: 0.28,
      len: 0.08,
      width: 0.07,
      color: [0.95, 0.98, 1.0],
    });
    this.point('smoke', {
      x, y, z,
      vy: 0.6,
      drag: 2,
      life: 0.7,
      size: 0.35,
      size1: 1.0,
      color: [0.55, 0.56, 0.58],
      alpha: 0.35,
      tex: FxTex.SMOKE,
      ramp: RAMP_SMOKE,
    });
  }

  /** Masonry hit: caliber-scaled shell detonation, directional dust plume, flying chunks, and sparks. */
  masonryHit(x, y, z, { concrete = true, heavy = false, light = false, dirX = 0, dirZ = 0 } = {}) {
    this._shellBlastCore(x, y, z, { heavy, light, tint: heavy ? 0xff7a22 : 0xff9a3c });
    const dust = concrete ? [0.66, 0.64, 0.6] : [0.62, 0.42, 0.32];
    const chunk = concrete ? [0.58, 0.57, 0.55] : [0.66, 0.3, 0.2];
    const k = heavy ? 1.45 : light ? 0.6 : 1;
    const hasDir = dirX !== 0 || dirZ !== 0;
    const backAng = hasDir ? Math.atan2(-dirZ, -dirX) : 0;
    const nd = this.n(6 * k);
    for (let i = 0; i < nd; i++) {
      const a = hasDir && i < nd * 0.65 ? backAng + rand(-0.95, 0.95) : Math.random() * Math.PI * 2;
      const h = rand(0.6, 1.9) * k;
      this.point('smoke', {
        x: x + rand(-0.15, 0.15), y: y + rand(-0.1, 0.15), z: z + rand(-0.15, 0.15),
        vx: Math.cos(a) * h,
        vy: rand(0.4, 1.6),
        vz: Math.sin(a) * h,
        drag: 2.6,
        gravity: -0.2,
        life: rand(0.9, 1.5),
        size: 0.4 * k,
        size1: rand(1.2, 1.8) * k,
        color: dust,
        alpha: 0.7,
        tex: FxTex.SMOKE,
        ramp: RAMP_SMOKE,
        fadeIn: 0.04,
        rotV: rand(-1, 1),
      });
    }
    const nc = this.n(7 * k);
    for (let i = 0; i < nc; i++) {
      const a = hasDir && i < nc * 0.65 ? backAng + rand(-0.95, 0.95) : Math.random() * Math.PI * 2;
      const h = rand(1.5, 5.5) * k;
      const shade = rand(0.75, 1.1);
      this.point('smoke', {
        x, y, z,
        vx: Math.cos(a) * h,
        vy: rand(2.5, 6.5),
        vz: Math.sin(a) * h,
        gravity: 17,
        drag: 0.6,
        bounce: 0.3,
        life: rand(0.9, 1.4),
        size: rand(0.1, 0.2) * k,
        color: [chunk[0] * shade, chunk[1] * shade, chunk[2] * shade],
        alpha: 1,
        tex: FxTex.CHUNK,
        rotV: rand(-10, 10),
      });
    }
    this.sparks(x, y, z, 0xffa84c, heavy ? 10 : light ? 3 : 6, { speed: heavy ? 1.05 : 0.85 });
    if (heavy) {
      this.addEmitter('wisp', x, y, z, 2.0, 0.75);
    }
  }

  /** Wooden crate hit: caliber-scaled detonation, directional splinters, and sawdust puff. */
  woodHit(x, y, z, { heavy = false, light = false, dirX = 0, dirZ = 0 } = {}) {
    this._shellBlastCore(x, y, z, { heavy, light, tint: 0xff9a3c });
    const hasDir = dirX !== 0 || dirZ !== 0;
    const backAng = hasDir ? Math.atan2(-dirZ, -dirX) : 0;
    const nc = this.n(7);
    for (let i = 0; i < nc; i++) {
      const a = hasDir && i < nc * 0.65 ? backAng + rand(-1.05, 1.05) : Math.random() * Math.PI * 2;
      const h = rand(1.6, 4.8);
      const warm = i % 2 === 0 ? [0.58, 0.4, 0.22] : [0.46, 0.31, 0.16];
      const shade = rand(0.85, 1.15);
      this.point('smoke', {
        x, y, z,
        vx: Math.cos(a) * h,
        vy: rand(2.2, 5.4),
        vz: Math.sin(a) * h,
        gravity: 16,
        drag: 0.75,
        bounce: 0.25,
        life: rand(0.6, 1.05),
        size: rand(0.09, 0.17),
        color: [warm[0] * shade, warm[1] * shade, warm[2] * shade],
        alpha: 0.95,
        tex: FxTex.CHUNK,
        rotV: rand(-11, 11),
      });
    }
    const nd = this.n(4);
    for (let i = 0; i < nd; i++) {
      const a = hasDir ? backAng + rand(-1.1, 1.1) : Math.random() * Math.PI * 2;
      const h = rand(0.5, 1.6);
      this.point('smoke', {
        x: x + rand(-0.12, 0.12), y, z: z + rand(-0.12, 0.12),
        vx: Math.cos(a) * h,
        vy: rand(0.5, 1.3),
        vz: Math.sin(a) * h,
        drag: 2.5,
        gravity: 0.2,
        life: rand(0.45, 0.8),
        size: 0.32,
        size1: 0.95,
        color: [0.72, 0.6, 0.44],
        alpha: 0.55,
        tex: FxTex.SMOKE,
        ramp: RAMP_SMOKE,
        fadeIn: 0.03,
      });
    }
  }

  /** Metallic structure hit (containers, rail cars, locomotives): shell blast, welding sparks, and paint flecks. */
  metalHit(x, y, z, { colorHex = 0xf59e0b, heavy = false, light = false, dirX = 0, dirZ = 0 } = {}) {
    this._shellBlastCore(x, y, z, { heavy, light, tint: colorHex });
    const c = rgb(colorHex);
    const hasDir = dirX !== 0 || dirZ !== 0;
    const backAng = hasDir ? Math.atan2(-dirZ, -dirX) : 0;
    const ns = this.n(heavy ? 12 : 8);
    for (let i = 0; i < ns; i++) {
      const a = hasDir && i < ns * 0.7 ? backAng + rand(-0.95, 0.95) : Math.random() * Math.PI * 2;
      const h = rand(4, 12);
      this.streak({
        x, y, z,
        vx: Math.cos(a) * h,
        vy: rand(1.5, 7.0),
        vz: Math.sin(a) * h,
        gravity: 16,
        drag: 1.4,
        life: rand(0.25, 0.52),
        len: 0.035,
        width: 0.055,
        color: [1, 0.72, 0.28],
      });
    }
    const nf = this.n(heavy ? 4 : 3);
    for (let i = 0; i < nf; i++) {
      const a = hasDir ? backAng + rand(-1.0, 1.0) : Math.random() * Math.PI * 2;
      const h = rand(2.0, 5.2);
      this.point('smoke', {
        x, y, z,
        vx: Math.cos(a) * h,
        vy: rand(2.0, 5.0),
        vz: Math.sin(a) * h,
        gravity: 18,
        drag: 0.6,
        bounce: 0.32,
        life: rand(0.55, 0.95),
        size: rand(0.08, 0.13),
        color: [c[0] * 0.7, c[1] * 0.7, c[2] * 0.7],
        alpha: 0.95,
        tex: FxTex.CHUNK,
        rotV: rand(-10, 10),
      });
    }
  }

  /** Water tower breach hit: compact metal sparks + pressurized water spray. */
  waterTowerHit(x, y, z, { dirX = 0, dirZ = 0 } = {}) {
    const hasDir = dirX !== 0 || dirZ !== 0;
    const backAng = hasDir ? Math.atan2(-dirZ, -dirX) : 0;
    const ns = this.n(5);
    for (let i = 0; i < ns; i++) {
      const a = hasDir ? backAng + rand(-0.9, 0.9) : Math.random() * Math.PI * 2;
      const h = rand(4, 9);
      this.streak({
        x, y, z,
        vx: Math.cos(a) * h,
        vy: rand(1.5, 5.5),
        vz: Math.sin(a) * h,
        gravity: 16,
        drag: 1.5,
        life: rand(0.22, 0.42),
        len: 0.035,
        width: 0.05,
        color: [0.85, 0.95, 1.0],
      });
    }
    const nw = this.n(6);
    for (let i = 0; i < nw; i++) {
      const a = hasDir ? backAng + rand(-0.7, 0.7) : Math.random() * Math.PI * 2;
      const h = rand(1.2, 3.2);
      this.point('smoke', {
        x, y, z,
        vx: Math.cos(a) * h,
        vy: rand(1.4, 3.4),
        vz: Math.sin(a) * h,
        drag: 1.8,
        gravity: 9,
        life: rand(0.35, 0.65),
        size: 0.24,
        size1: 0.68,
        color: [0.82, 0.94, 1.0],
        alpha: 0.7,
        tex: FxTex.SMOKE,
        ramp: RAMP_SMOKE,
      });
    }
    const nd = this.n(6);
    for (let i = 0; i < nd; i++) {
      const a = hasDir ? backAng + rand(-0.85, 0.85) : Math.random() * Math.PI * 2;
      const h = rand(1.6, 4.2);
      this.point('smoke', {
        x, y, z,
        vx: Math.cos(a) * h,
        vy: rand(2.2, 5.2),
        vz: Math.sin(a) * h,
        gravity: 14,
        drag: 0.8,
        life: rand(0.35, 0.65),
        size: rand(0.08, 0.14),
        color: [0.76, 0.92, 1.0],
        alpha: 0.9,
        tex: FxTex.CHUNK,
      });
    }
  }

  /** Ultra-cheap fluttering leaves when a shell clips through a forest canopy cell. */
  foliageRustle(x, y, z, { dirX = 0, dirZ = 0 } = {}) {
    const len = Math.hypot(dirX, dirZ) || 1;
    const nx = dirX ? dirX / len : 0;
    const nz = dirZ ? dirZ / len : 0;
    const nl = this.n(3);
    for (let i = 0; i < nl; i++) {
      const shade = rand(0.8, 1.2);
      this.point('smoke', {
        x: x + rand(-0.3, 0.3),
        y: y + rand(0.1, 0.45),
        z: z + rand(-0.3, 0.3),
        vx: nx * rand(0.8, 2.0) + rand(-0.9, 0.9),
        vy: rand(0.6, 1.8),
        vz: nz * rand(0.8, 2.0) + rand(-0.9, 0.9),
        gravity: 2.2,
        drag: 2.4,
        life: rand(0.7, 1.2),
        size: rand(0.09, 0.15),
        color: [0.24 * shade, 0.42 * shade, 0.18 * shade],
        alpha: 0.92,
        tex: FxTex.CHUNK,
        rotV: rand(-7, 7),
      });
    }
  }

  /** Full high-explosive detonation: flash, rolling fireball, embers, debris. */
  explosion(x, y, z, opts = {}) {
    const s = opts.scale ?? 1;
    const tint = opts.tint ?? 0xff8a2a;
    const debrisColor = opts.debrisColor ?? [0.17, 0.15, 0.14];
    const ground = Math.max(0.05, opts.groundY ?? 0.05);

    this.point('glow', { x, y, z, life: 0.12, size: 3.0 * s, size1: 3.8 * s, tex: FxTex.FLARE, color: [1, 0.97, 0.88] });
    this.point('glow', { x, y, z, life: 0.32, size: 5.2 * s, size1: 6.0 * s, tex: FxTex.GLOW, color: rgb(tint), alpha: 0.8 });

    for (let i = 0; i < 3; i++) {
      this.point('glow', {
        x: x + rand(-0.2, 0.2) * s, y: y + rand(0, 0.25) * s, z: z + rand(-0.2, 0.2) * s,
        life: rand(0.22, 0.32),
        size: 1.2 * s,
        size1: 2.4 * s,
        tex: FxTex.FIRE,
        ramp: RAMP_FIRE,
        heat: 0.7,
        rotV: rand(-2, 2),
      });
    }

    const nf = this.n(15 * Math.sqrt(s));
    for (let i = 0; i < nf; i++) {
      const a = Math.random() * Math.PI * 2;
      const h = rand(1.2, 4.2) * s;
      this.point('glow', {
        x: x + Math.cos(a) * 0.25 * s,
        y: y + rand(0, 0.3) * s,
        z: z + Math.sin(a) * 0.25 * s,
        vx: Math.cos(a) * h,
        vy: rand(1.0, 3.6) * s,
        vz: Math.sin(a) * h,
        drag: 3.2,
        gravity: -1.6,
        life: rand(0.55, 0.95),
        size: rand(0.9, 1.2) * s,
        size1: rand(2.3, 3.0) * s,
        tex: FxTex.FIRE,
        ramp: RAMP_FIRE,
        heat: rand(0.9, 1.15),
        rotV: rand(-2.5, 2.5),
      });
    }

    const ne = this.n(24 * s);
    for (let i = 0; i < ne; i++) {
      const a = Math.random() * Math.PI * 2;
      const h = rand(4, 14) * s;
      this.streak({
        x, y: y + 0.2, z,
        vx: Math.cos(a) * h,
        vy: rand(3, 12) * Math.sqrt(s),
        vz: Math.sin(a) * h,
        gravity: 15,
        drag: 1.1,
        life: rand(0.55, 1.2),
        len: 0.035,
        width: 0.07,
        color: [1, 0.55, 0.16],
        floor: ground,
      });
    }

    const nd = this.n(11 * s);
    for (let i = 0; i < nd; i++) {
      const a = Math.random() * Math.PI * 2;
      const h = rand(2.5, 7.5) * s;
      const shade = rand(0.7, 1.3);
      this.point('smoke', {
        x, y: y + 0.2, z,
        vx: Math.cos(a) * h,
        vy: rand(4.5, 10) * Math.sqrt(s),
        vz: Math.sin(a) * h,
        gravity: 19,
        drag: 0.4,
        bounce: 0.3,
        floor: ground,
        life: rand(1.3, 2.1),
        size: rand(0.12, 0.3) * s,
        color: [debrisColor[0] * shade, debrisColor[1] * shade, debrisColor[2] * shade],
        tex: FxTex.CHUNK,
        rotV: rand(-12, 12),
      });
    }

    const ns = this.n(16 * s);
    for (let i = 0; i < ns; i++) {
      const a = Math.random() * Math.PI * 2;
      const h = rand(0.4, 1.8) * s;
      const g = rand(0.2, 0.32);
      this.point('smoke', {
        x: x + Math.cos(a) * 0.3 * s,
        y: y + rand(0.1, 0.6) * s,
        z: z + Math.sin(a) * 0.3 * s,
        vx: Math.cos(a) * h + 0.25,
        vy: rand(1.0, 2.8) * s,
        vz: Math.sin(a) * h + 0.15,
        drag: 1.6,
        gravity: -0.5,
        delay: rand(0.05, 0.22),
        life: rand(2.4, 4.0),
        size: rand(1.0, 1.4) * s,
        size1: rand(3.2, 4.4) * s,
        color: [g, g * 0.94, g * 0.86],
        alpha: 0.9,
        tex: FxTex.SMOKE,
        ramp: RAMP_HOT_SMOKE,
        fadeIn: 0.12,
        rotV: rand(-0.8, 0.8),
      });
    }

    const nk = this.n(10 * s);
    for (let i = 0; i < nk; i++) {
      const a = (i / nk) * Math.PI * 2 + rand(-0.2, 0.2);
      const h = rand(4, 6.5) * s;
      this.point('smoke', {
        x: x + Math.cos(a) * 0.3, y: ground + 0.2, z: z + Math.sin(a) * 0.3,
        vx: Math.cos(a) * h,
        vy: 0.25,
        vz: Math.sin(a) * h,
        drag: 3.4,
        life: rand(0.8, 1.3),
        size: 0.6 * s,
        size1: 1.9 * s,
        color: [0.56, 0.5, 0.43],
        alpha: 0.5,
        tex: FxTex.SMOKE,
        ramp: RAMP_SMOKE,
        fadeIn: 0.05,
        rotV: rand(-1, 1),
      });
    }

    this.shockwave(x, ground + 0.04, z, 0.3 * s, 3.0 * s, 0xffc58a, 0.38, 0.9);
    this.shockwave(x, ground + 0.05, z, 0.2 * s, 1.9 * s, 0xff7a2a, 0.55, 0.5);

    if (opts.scorch !== false) this.scorch(x, z, 2.8 * s, opts.scorchLife ?? 16);

    if (opts.light !== false) this.flash(x, y + 1.6, z, tint, 7 * Math.min(1.6, s));
  }

  /**
   * Realistic multi-stage fuel-air thermobaric detonation spanning `radius` world units (2.5 cells = 5.0m):
   * 1) aerosol ignition flash & fuel-air mist dome;
   * 2) supersonic Mach pressure wave & thermal ground sweep;
   * 3) rising oxygen-starved turbulent fireball column + dense soot mushroom cap;
   * 4) molten thermite ember shower, crater scorch & lingering ground heat.
   */
  thermobaricExplosion(x, y, z, radius = 5.0) {
    const s = Math.max(1.2, radius / 2.2);
    const ground = 0.06;

    // 1) Blinding white-amber aerosol flash & thermal dome
    this.point('glow', { x, y: y + 0.4, z, life: 0.16, size: 4.5 * s, size1: 6.8 * s, tex: FxTex.FLARE, color: [1, 0.96, 0.86] });
    this.point('glow', { x, y: y + 0.6, z, life: 0.45, size: 6.2 * s, size1: 8.5 * s, tex: FxTex.GLOW, color: [1, 0.45, 0.08], alpha: 0.92 });
    this.point('glow', { x, y: ground + 0.25, z, life: 0.28, size: radius * 1.4, size1: radius * 2.5, tex: FxTex.RING, color: [1, 0.85, 0.55], alpha: 0.95 });

    // 2) Dual supersonic Mach shockwave rings across the full 2.5-cell blast radius
    this.shockwave(x, ground + 0.04, z, 0.35, radius * 1.12, 0xfff0cc, 0.42, 0.95);
    this.shockwave(x, ground + 0.06, z, 0.25, radius * 0.98, 0xff5a14, 0.65, 0.8);
    this.schedule(0.08, () => {
      this.shockwave(x, ground + 0.05, z, 0.4, radius * 1.2, 0xff9a3c, 0.55, 0.65);
    });

    // 3) Ground-hugging thermobaric fuel-air fire ring expanding to blast rim
    const nRim = this.n(26);
    for (let i = 0; i < nRim; i++) {
      const a = (i / nRim) * Math.PI * 2 + rand(-0.14, 0.14);
      const spd = rand(radius * 1.15, radius * 1.9);
      this.point('glow', {
        x: x + Math.cos(a) * 0.45,
        y: ground + rand(0.2, 0.55),
        z: z + Math.sin(a) * 0.45,
        vx: Math.cos(a) * spd,
        vy: rand(0.4, 1.8),
        vz: Math.sin(a) * spd,
        drag: 2.6,
        gravity: -0.9,
        life: rand(0.65, 1.15),
        size: rand(1.1, 1.6) * s,
        size1: rand(2.6, 3.8) * s,
        tex: FxTex.FIRE,
        ramp: RAMP_FIRE,
        heat: rand(0.85, 1.1),
        rotV: rand(-2.8, 2.8),
      });
    }

    // 4) Buoyant rising fireball stem & mushroom cap
    const nStem = this.n(22);
    for (let i = 0; i < nStem; i++) {
      const a = Math.random() * Math.PI * 2;
      const rOff = rand(0, radius * 0.35);
      this.point('glow', {
        x: x + Math.cos(a) * rOff,
        y: y + rand(0.2, 0.9),
        z: z + Math.sin(a) * rOff,
        vx: Math.cos(a) * rand(0.3, 1.6),
        vy: rand(2.6, 5.8) * Math.sqrt(s),
        vz: Math.sin(a) * rand(0.3, 1.6),
        drag: 1.9,
        gravity: -2.2,
        delay: rand(0.03, 0.18),
        life: rand(0.85, 1.45),
        size: rand(1.2, 1.8) * s,
        size1: rand(3.0, 4.4) * s,
        tex: FxTex.FIRE,
        ramp: RAMP_FIRE,
        heat: rand(0.75, 1.05),
        rotV: rand(-2.0, 2.0),
      });
    }

    // 5) Dense billowing soot mushroom cloud & dust skirt
    const nSmoke = this.n(28);
    for (let i = 0; i < nSmoke; i++) {
      const a = Math.random() * Math.PI * 2;
      const rOff = rand(0, radius * 0.55);
      const shade = rand(0.14, 0.26);
      this.point('smoke', {
        x: x + Math.cos(a) * rOff,
        y: y + rand(0.4, 1.4),
        z: z + Math.sin(a) * rOff,
        vx: Math.cos(a) * rand(0.5, 2.2),
        vy: rand(1.6, 4.2) * Math.sqrt(s),
        vz: Math.sin(a) * rand(0.5, 2.2),
        drag: 1.35,
        gravity: -0.7,
        delay: rand(0.08, 0.35),
        life: rand(2.8, 4.6),
        size: rand(1.3, 1.9) * s,
        size1: rand(3.8, 5.4) * s,
        color: [shade, shade * 0.9, shade * 0.82],
        alpha: 0.92,
        tex: FxTex.SMOKE,
        ramp: RAMP_HOT_SMOKE,
        fadeIn: 0.14,
        rotV: rand(-0.9, 0.9),
      });
    }

    // 6) High-velocity molten ember shower & blasted debris chunks
    const nEmbers = this.n(44);
    for (let i = 0; i < nEmbers; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = rand(4.5, 16.5);
      this.streak({
        x, y: y + 0.35, z,
        vx: Math.cos(a) * spd,
        vy: rand(4.0, 14.0),
        vz: Math.sin(a) * spd,
        gravity: 16,
        drag: 0.95,
        life: rand(0.6, 1.35),
        len: 0.045,
        width: 0.085,
        color: [1, 0.52, 0.14],
        floor: ground,
      });
    }
    const nChunks = this.n(18);
    for (let i = 0; i < nChunks; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = rand(3.0, 9.5);
      this.point('smoke', {
        x, y: y + 0.3, z,
        vx: Math.cos(a) * spd,
        vy: rand(5.5, 11.5),
        vz: Math.sin(a) * spd,
        gravity: 19,
        drag: 0.38,
        bounce: 0.32,
        floor: ground,
        life: rand(1.3, 2.2),
        size: rand(0.18, 0.40),
        color: [0.22, 0.18, 0.15],
        tex: FxTex.CHUNK,
        rotV: rand(-12, 12),
      });
    }

    // 7) Wide scorched crater decal, intense light pulse, and lingering ground embers
    this.scorch(x, z, radius * 1.18, 24);
    this.flash(x, y + 2.4, z, 0xff5a18, 12);
    this.addEmitter('burn', x, 0.25, z, 2.8, 1.35);
  }

  /** Tank kill: main blast, delayed ammo cook-off, flung turret chunk and a burning wreck. */
  tankDestroyed(x, z, { boss = false, player = false, tint = 0xff8a2a } = {}) {
    const major = boss || player;
    const s = player ? 2.15 : boss ? 2.0 : 1.4;
    this.explosion(x, 0.7, z, { scale: s, tint });
    if (player) {
      this.shockwave(x, 0.08, z, 0.35, 5.2, 0xfff0cc, 0.45, 0.95);
      this.shockwave(x, 0.1, z, 0.25, 4.1, 0xff4500, 0.68, 0.82);
      const nJet = this.n(18);
      for (let i = 0; i < nJet; i++) {
        const a = Math.random() * Math.PI * 2;
        const rOff = rand(0, 0.32);
        this.point('glow', {
          x: x + Math.cos(a) * rOff,
          y: rand(0.55, 1.15),
          z: z + Math.sin(a) * rOff,
          vx: Math.cos(a) * rand(0.3, 1.8),
          vy: rand(4.5, 9.8),
          vz: Math.sin(a) * rand(0.3, 1.8),
          drag: 2.1,
          gravity: -1.8,
          delay: rand(0.0, 0.35),
          life: rand(0.65, 1.25),
          size: rand(0.85, 1.35),
          size1: rand(1.9, 2.9),
          tex: FxTex.FIRE,
          ramp: RAMP_FIRE,
          heat: rand(0.95, 1.25),
          rotV: rand(-3.0, 3.0),
        });
      }
    }
    this.schedule(0.18, () => {
      this.explosion(x + rand(-0.4, 0.4), 1.0, z + rand(-0.4, 0.4), {
        scale: s * 0.65,
        tint: 0xffb347,
        scorch: false,
      });
    });
    if (major) {
      this.schedule(0.42, () => {
        this.explosion(x + rand(-0.7, 0.7), 0.9, z + rand(-0.7, 0.7), {
          scale: player ? 1.45 : 1.2,
          tint: 0xff6a20,
          scorch: false,
        });
      });
    }
    if (player) {
      this.schedule(0.78, () => {
        this.explosion(x + rand(-0.5, 0.5), 0.85, z + rand(-0.5, 0.5), {
          scale: 1.25,
          tint: 0xff4500,
          scorch: false,
        });
      });
    }
    const nf = this.n(player ? 42 : boss ? 30 : 18);
    for (let i = 0; i < nf; i++) {
      const a = Math.random() * Math.PI * 2;
      const h = rand(0.6, player ? 4.8 : 3);
      this.streak({
        x, y: 1.0, z,
        vx: Math.cos(a) * h,
        vy: rand(8, player ? 17 : 15),
        vz: Math.sin(a) * h,
        gravity: 15,
        drag: 0.6,
        delay: rand(0.05, player ? 0.75 : 0.5),
        life: rand(0.7, 1.45),
        len: player ? 0.04 : 0.03,
        width: player ? 0.085 : 0.07,
        color: [1, 0.6, 0.2],
      });
    }
    const nChunks = player ? this.n(10) : 1;
    for (let i = 0; i < nChunks; i++) {
      const a = Math.random() * Math.PI * 2;
      const spd = player ? rand(1.8, 5.2) : rand(0.5, 2.0);
      this.point('smoke', {
        x, y: 1.0, z,
        vx: Math.cos(a) * spd,
        vy: rand(8.5, 13.0),
        vz: Math.sin(a) * spd,
        gravity: 18,
        bounce: 0.28,
        life: rand(2.0, 2.8),
        size: boss ? 0.75 : player ? rand(0.28, 0.58) : 0.5,
        color: [0.16, 0.15, 0.14],
        tex: FxTex.CHUNK,
        rotV: rand(-10, 10),
      });
    }
    this.addEmitter('burn', x, 0.55, z, major ? 8.5 : 5, major ? 1.5 : 1);
  }

  /** Debris burst for a destroyed wall/obstacle cell. */
  blockDestroyed(x, z, kind = 'brick') {
    if (kind === 'forest') {
      for (let i = 0; i < this.n(10); i++) {
        this.point('glow', {
          x: x + rand(-0.7, 0.7), y: rand(0.2, 1.2), z: z + rand(-0.7, 0.7),
          vx: rand(-0.6, 0.6),
          vy: rand(1, 2.6),
          vz: rand(-0.6, 0.6),
          drag: 2,
          life: rand(0.4, 0.75),
          size: rand(0.5, 0.8),
          size1: rand(1.2, 1.7),
          tex: FxTex.FIRE,
          ramp: RAMP_FIRE,
          heat: 1.1,
          rotV: rand(-2, 2),
        });
      }
      for (let i = 0; i < this.n(14); i++) {
        const a = Math.random() * Math.PI * 2;
        const shade = rand(0.6, 1.1);
        this.point('smoke', {
          x: x + rand(-0.5, 0.5), y: rand(0.5, 1.4), z: z + rand(-0.5, 0.5),
          vx: Math.cos(a) * rand(0.5, 2.5),
          vy: rand(1, 4),
          vz: Math.sin(a) * rand(0.5, 2.5),
          gravity: 4,
          drag: 1.5,
          life: rand(0.9, 1.5),
          size: rand(0.1, 0.18),
          color: [0.16 * shade, 0.3 * shade, 0.1 * shade],
          tex: FxTex.CHUNK,
          rotV: rand(-8, 8),
        });
      }
      this.addEmitter('burn', x, 0.3, z, 2.2, 1);
      return;
    }
    const concrete = kind === 'concrete';
    const wood = kind === 'boxes';
    const steel = kind === 'container';
    const dust = wood ? [0.55, 0.43, 0.27] : steel ? [0.42, 0.46, 0.52] : concrete ? [0.62, 0.61, 0.58] : [0.6, 0.42, 0.32];
    const chunk = wood ? [0.48, 0.29, 0.12] : steel ? [0.35, 0.42, 0.50] : concrete ? [0.55, 0.55, 0.53] : [0.64, 0.29, 0.19];
    const nd = this.n(12);
    for (let i = 0; i < nd; i++) {
      const a = Math.random() * Math.PI * 2;
      const h = rand(0.6, 2.4);
      this.point('smoke', {
        x: x + Math.cos(a) * 0.5, y: rand(0.3, 1.0), z: z + Math.sin(a) * 0.5,
        vx: Math.cos(a) * h,
        vy: rand(0.3, 1.4),
        vz: Math.sin(a) * h,
        drag: 2,
        gravity: -0.15,
        life: rand(1.3, 2.2),
        size: 0.7,
        size1: rand(2.0, 2.8),
        color: dust,
        alpha: 0.6,
        tex: FxTex.SMOKE,
        ramp: RAMP_SMOKE,
        fadeIn: 0.05,
        rotV: rand(-0.8, 0.8),
      });
    }
    const nc = this.n(16);
    for (let i = 0; i < nc; i++) {
      const a = Math.random() * Math.PI * 2;
      const h = rand(1.5, 5);
      const shade = rand(0.7, 1.15);
      this.point('smoke', {
        x: x + rand(-0.5, 0.5), y: rand(0.3, 1.2), z: z + rand(-0.5, 0.5),
        vx: Math.cos(a) * h,
        vy: rand(2.5, 7),
        vz: Math.sin(a) * h,
        gravity: 18,
        drag: 0.5,
        bounce: 0.3,
        life: rand(1.1, 1.8),
        size: rand(0.14, 0.32),
        color: [chunk[0] * shade, chunk[1] * shade, chunk[2] * shade],
        tex: FxTex.CHUNK,
        rotV: rand(-10, 10),
      });
    }
    this.shockwave(x, 0.06, z, 0.4, 1.8, steel ? 0xf59e0b : concrete ? 0xc8c2b8 : 0xc89070, 0.45, 0.35);
    if (steel) {
      this.sparks(x, 0.6, z, 0xf59e0b, 14, { speed: 3.2, up: 1.8 });
    }
  }

  /** Emerald nanite repair motes and welding glints. */
  repair(x, y, z, count = 4) {
    const n = this.n(count);
    for (let i = 0; i < n; i++) {
      this.point('glow', {
        x: x + rand(-0.6, 0.6), y: y + rand(-0.3, 0.3), z: z + rand(-0.6, 0.6),
        vx: rand(-0.2, 0.2),
        vy: rand(0.8, 1.8),
        vz: rand(-0.2, 0.2),
        drag: 1.2,
        life: rand(0.7, 1.2),
        size: rand(0.22, 0.34),
        size1: 0.08,
        tex: FxTex.MOTE,
        color: [0.35, 1, 0.62],
        rot: 0,
        fadeIn: 0.12,
      });
    }
    const ns = Math.max(1, Math.round(n / 2));
    for (let i = 0; i < ns; i++) {
      const a = Math.random() * Math.PI * 2;
      this.streak({
        x: x + rand(-0.4, 0.4), y, z: z + rand(-0.4, 0.4),
        vx: Math.cos(a) * rand(1.5, 4),
        vy: rand(1, 4),
        vz: Math.sin(a) * rand(1.5, 4),
        gravity: 14,
        life: rand(0.2, 0.4),
        width: 0.04,
        color: [0.5, 1, 0.75],
      });
    }
    this.point('glow', { x, y, z, life: 0.3, size: 1.3, tex: FxTex.GLOW, color: [0.2, 0.9, 0.5], alpha: 0.35 });
  }

  /** Short-lived jagged electric arcs (EMP stun, ECM pulse). */
  electric(x, y, z, colorHex = 0x38e8ff, count = 3, radius = 0.7) {
    const c = rgb(colorHex);
    const n = this.n(count);
    for (let i = 0; i < n; i++) {
      let px = x + rand(-radius, radius) * 0.4;
      let py = y + rand(-0.1, 0.3);
      let pz = z + rand(-radius, radius) * 0.4;
      const segs = 3 + Math.floor(Math.random() * 3);
      for (let k = 0; k < segs; k++) {
        const nx = px + rand(-0.32, 0.32);
        const ny = py + rand(-0.18, 0.25);
        const nz = pz + rand(-0.32, 0.32);
        this.segment(px, py, pz, nx, ny, nz, c, 0.07, rand(0.08, 0.16), 1);
        px = nx;
        py = ny;
        pz = nz;
      }
    }
    this.point('glow', { x, y, z, life: 0.18, size: 1.4, tex: FxTex.GLOW, color: c, alpha: 0.5 });
  }

  /** Cinematic outgoing EMP wave: 3D energy dome, multi-ring shockwave, and wavefront arcs. */
  empWave(x, z, { radius = 7, duration = 0.95, global = false } = {}) {
    const dome = this.empDomes.find((d) => !d.active) || this.empDomes[0];
    if (dome) {
      dome.active = true;
      dome.age = 0;
      dome.life = duration;
      dome.r0 = 0.5;
      dome.r1 = radius;
      dome.arcAcc = 0;
      dome.global = global;
      dome.mesh.position.set(x, 0.04, z);
      dome.mesh.scale.set(0.5, 0.3, 0.5);
      dome.mat.uniforms.uProgress.value = 0;
      dome.mat.uniforms.uAlpha.value = 0.85;
      dome.mesh.visible = true;
    }

    this.shockwave(x, 0.14, z, 0.4, radius, 0xe0f2fe, duration * 0.95, 0.95);
    this.schedule(0.06, () => {
      this.shockwave(x, 0.12, z, 0.4, radius * 0.96, 0x38bdf8, duration * 0.9, 0.8);
    });
    this.schedule(0.13, () => {
      this.shockwave(x, 0.1, z, 0.4, radius * 0.9, 0x6366f1, duration * 0.85, 0.65);
    });

    this.flash(x, 1.4, z, 0x38bdf8, global ? 9.5 : 7.0);
    this.point('glow', {
      x,
      y: 0.9,
      z,
      life: 0.42,
      size: global ? 7.5 : 5.0,
      size1: global ? 12.0 : 8.0,
      tex: FxTex.GLOW,
      color: [0.55, 0.92, 1.0],
      alpha: 0.9,
    });
    this.electric(x, 0.8, z, 0x7dd3fc, global ? 8 : 5, 1.4);
    this.sparks(x, 0.7, z, 0x38bdf8, global ? 42 : 28, { speed: global ? 5.2 : 3.8, up: 2.2 });
  }

  /**
   * Electromagnetic JAMMER pulse:
   * 1) Double capacitor pre-pulse on the dome ("tick-tick -> wave")
   * 2) Segmented dual-front shader wave expanding to half ECM radius
   * 3) Edge mini-lightning + vertical spikes + induced metal discharge on target
   */
  jammerPulse(x, y, z, radius = 20, getTarget = null) {
    // Tick 1: initial capacitor glint on antenna dome
    this.electric(x, y + 1.45, z, 0xfde68a, 2, 0.55);
    this.point('glow', {
      x,
      y: y + 1.45,
      z,
      life: 0.16,
      size: 1.5,
      size1: 0.6,
      tex: FxTex.GLOW,
      color: [1.0, 0.92, 0.62],
      alpha: 0.75,
    });

    // Tick 2 + release the expanding electromagnetic wave
    this.schedule(0.14, () => {
      this.electric(x, y + 1.45, z, 0xfbbf24, 3, 0.8);
      const wave = this.ecmWaves.find((w) => !w.active) || this.ecmWaves[0];
      if (wave) {
        wave.active = true;
        wave.age = 0;
        wave.life = 1.65;
        wave.r0 = 0.5;
        wave.r1 = radius;
        wave.prevR = 0.5;
        wave.arcAcc = 0;
        wave.getTarget = getTarget;
        wave.targetHit = false;
        wave.mesh.position.set(x, y, z);
        wave.mesh.scale.setScalar(0.5);
        wave.mat.uniforms.uProgress.value = 0;
        wave.mat.uniforms.uAlpha.value = 0.85;
        wave.mesh.visible = true;
      }
    });
  }

  /** Short amber-white lock-break burst when an in-flight ATGM loses guidance to ECM. */
  missileJammed(x, y, z) {
    this.shockwave(x, y, z, 0.15, 1.35, 0xfde68a, 0.28, 0.75);
    this.electric(x, y, z, 0xfbbf24, 3, 0.75);
    this.sparks(x, y, z, 0xfde68a, 8, { speed: 2.8, up: 0.8 });
  }

  /** Smoke puff with optional flame flicker for damaged vehicles. */
  damageSmoke(x, y, z, flames = true) {
    this.point('smoke', {
      x: x + rand(-0.25, 0.25), y, z: z + rand(-0.25, 0.25),
      vx: rand(-0.2, 0.2) + 0.3,
      vy: rand(1.0, 1.8),
      vz: rand(-0.2, 0.2) + 0.2,
      drag: 0.8,
      gravity: -0.2,
      life: rand(1.2, 1.9),
      size: 0.35,
      size1: 1.5,
      color: [0.13, 0.125, 0.12],
      alpha: 0.6,
      tex: FxTex.SMOKE,
      ramp: RAMP_SMOKE,
      fadeIn: 0.15,
      rotV: rand(-0.8, 0.8),
    });
    if (flames && Math.random() < 0.35) {
      this.point('glow', {
        x: x + rand(-0.2, 0.2), y, z: z + rand(-0.2, 0.2),
        vy: rand(0.8, 1.4),
        life: rand(0.25, 0.4),
        size: 0.35,
        size1: 0.55,
        tex: FxTex.FIRE,
        ramp: RAMP_FIRE,
        heat: 1.2,
      });
    }
  }

  /**
   * Tucha-S smoke screen around `(x, z)`: a salvo of grenades arcs out from the turret flanks over
   * the forward half (`dirX`, `dirZ` = turret facing), each airbursts into a white aerosol bloom with
   * burning fragments, then a wind-drifted cloud keeps billowing for `duration` and thins out over
   * its last seconds. Purely visual: the blocking zone lives in the engine's `smokeClouds`.
   */
  smokeScreen(x, z, { radius = 9.5, duration = 8, dirX = 0, dirZ = 1, launchY = 0.55 } = {}) {
    const gy = this.getGroundHeight ? this.getGroundHeight(x, z) : 0;
    const baseAng = Math.atan2(dirX, dirZ);
    const windAng = rand(0, Math.PI * 2);
    const windSpeed = rand(0.15, 0.35);
    const windX = Math.sin(windAng) * windSpeed;
    const windZ = Math.cos(windAng) * windSpeed;

    // Discharge pops at the launchers.
    for (const side of [-1, 1]) {
      const sx = x + Math.cos(baseAng) * side * 0.32;
      const sz = z - Math.sin(baseAng) * side * 0.32;
      this.point('glow', {
        x: sx, y: gy + launchY, z: sz,
        life: 0.09, size: 0.55, size1: 0.8,
        color: [1, 0.86, 0.6], tex: FxTex.FLARE, fadeOut: true,
      });
      for (let k = 0; k < this.n(3); k++) {
        this.point('smoke', {
          x: sx, y: gy + launchY, z: sz,
          vx: rand(-0.6, 0.6) + Math.sin(baseAng + side * 0.9) * 1.2,
          vy: rand(0.4, 1.0),
          vz: rand(-0.6, 0.6) + Math.cos(baseAng + side * 0.9) * 1.2,
          drag: 2.2,
          life: rand(0.9, 1.4),
          size: 0.3, size1: rand(0.9, 1.3),
          color: [0.82, 0.81, 0.79], alpha: 0.6,
          tex: FxTex.SMOKE, ramp: RAMP_SMOKE, fadeIn: 0.05,
          rotV: rand(-1, 1),
        });
      }
    }

    const grenades = 8;
    const gravity = 14;
    for (let i = 0; i < grenades; i++) {
      const side = i < grenades / 2 ? -1 : 1;
      const k = (i % (grenades / 2)) / (grenades / 2 - 1);
      const ang = baseAng + side * (0.25 + k * 1.75) + rand(-0.12, 0.12);
      const dist = radius * rand(0.5, 0.78);
      const bx = x + Math.sin(ang) * dist;
      const bz = z + Math.cos(ang) * dist;
      const bgy = this.getGroundHeight ? this.getGroundHeight(bx, bz) : gy;
      const by = bgy + rand(1.6, 2.4);
      const sx = x + Math.cos(baseAng) * side * 0.3;
      const sz = z - Math.sin(baseAng) * side * 0.3;
      const sy = gy + launchY;
      const T = rand(0.42, 0.56);
      const delay = (i % (grenades / 2)) * 0.045 + (side > 0 ? 0.02 : 0);
      const vx = (bx - sx) / T;
      const vz = (bz - sz) / T;
      const vy = (by - sy + 0.5 * gravity * T * T) / T;

      // Burning grenade in flight.
      this.point('glow', {
        x: sx, y: sy, z: sz, vx, vy, vz, gravity,
        delay, life: T, size: 0.22, size1: 0.2,
        color: [1, 0.78, 0.45], tex: FxTex.GLOW, fadeOut: false, floor: 0,
      });
      // Thin smoke trail along the arc.
      const trail = this.n(6);
      for (let s = 1; s <= trail; s++) {
        const tt = (s / (trail + 1)) * T;
        this.point('smoke', {
          x: sx + vx * tt,
          y: sy + vy * tt - 0.5 * gravity * tt * tt,
          z: sz + vz * tt,
          vx: windX, vy: 0.15, vz: windZ,
          delay: delay + tt,
          life: rand(1.2, 1.8),
          size: 0.22, size1: rand(0.8, 1.1),
          color: [0.88, 0.88, 0.86], alpha: 0.42,
          tex: FxTex.SMOKE, ramp: RAMP_SMOKE, fadeIn: 0.04, floor: 0,
          rotV: rand(-0.8, 0.8),
        });
      }
      this.schedule(delay + T, () => this.smokeGrenadeBurst(bx, by, bz, bgy, windX, windZ));
    }

    this.emitters.push({
      kind: 'screen', x, y: gy, z, life: duration, age: 0, acc: 0, scale: 1,
      radius, windX, windZ,
    });
  }

  /** One smoke grenade airburst: flash, falling burning fragments and a fast-blooming aerosol cloud. */
  smokeGrenadeBurst(x, y, z, groundY, windX, windZ) {
    this.point('glow', {
      x, y, z, life: 0.12, size: 1.1, size1: 1.6,
      color: [1, 0.92, 0.75], tex: FxTex.FLARE, fadeOut: true,
    });
    this.flash(x, y, z, 0xfff0d0, 1.2);
    for (let i = 0; i < this.n(7); i++) {
      const a = rand(0, Math.PI * 2);
      const sp = rand(2, 4.5);
      this.streak({
        x, y, z,
        vx: Math.cos(a) * sp, vy: rand(-0.5, 2.5), vz: Math.sin(a) * sp,
        gravity: 7, drag: 1.4,
        life: rand(0.5, 0.9), len: 0.05, width: 0.05,
        color: [1, 0.9, 0.7],
      });
    }
    for (let i = 0; i < this.n(9); i++) {
      const a = rand(0, Math.PI * 2);
      const sp = rand(2.5, 6);
      const size1 = rand(4.4, 6.2);
      this.point('smoke', {
        x, y, z,
        vx: Math.cos(a) * sp + windX, vy: rand(-1.4, 0.6), vz: Math.sin(a) * sp + windZ,
        drag: 1.9, gravity: 0.25,
        life: rand(5, 6.4),
        size: rand(0.9, 1.4), size1,
        color: [0.9, 0.9, 0.89], alpha: rand(0.78, 0.92),
        tex: FxTex.CLOUD, fadeIn: 0.05,
        floor: groundY + size1 * 0.3,
        rotV: rand(-0.25, 0.25),
      });
    }
  }

  /** Sustains an active smoke screen: billowing puffs across the disc that drift with its wind. */
  updateScreenEmitter(e, dt) {
    const spawnUntil = e.life - 2.6;
    if (e.age < 0.55 || e.age > spawnUntil) return;
    e.acc += dt;
    const interval = 1 / (22 * this.q);
    while (e.acc >= interval) {
      e.acc -= interval;
      const a = rand(0, Math.PI * 2);
      const r = e.radius * (0.28 + 0.66 * Math.sqrt(Math.random()));
      const h = rand(0.3, 2.4);
      const size = rand(3, 4.2);
      const size1 = size * rand(1.3, 1.6);
      const shade = 0.7 + 0.2 * (h / 2.4);
      this.point('smoke', {
        x: e.x + Math.cos(a) * r,
        y: e.y + h,
        z: e.z + Math.sin(a) * r,
        vx: e.windX + rand(-0.12, 0.12),
        vy: rand(0.02, 0.12),
        vz: e.windZ + rand(-0.12, 0.12),
        life: rand(4, 5),
        size, size1,
        color: [shade, shade, shade * 1.01],
        alpha: rand(0.68, 0.82),
        tex: FxTex.CLOUD, fadeIn: 0.7,
        floor: e.y + size1 * 0.3,
        rotV: rand(-0.12, 0.12),
      });
    }
  }

  /** APS hard-kill: interceptor streak from the launcher and a fragmentation airburst. */
  apsIntercept(sx, sy, sz, tx, ty, tz) {
    this.segment(sx, sy, sz, tx, ty, tz, [1, 0.85, 0.4], 0.13, 0.16, 1);
    this.point('glow', { x: sx, y: sy, z: sz, life: 0.08, size: 0.8, tex: FxTex.FLARE, color: [1, 0.95, 0.75] });
    this.point('glow', { x: tx, y: ty, z: tz, life: 0.1, size: 1.8, size1: 2.2, tex: FxTex.FLARE, color: [1, 0.97, 0.85] });
    this.point('glow', { x: tx, y: ty, z: tz, life: 0.25, size: 2.2, tex: FxTex.GLOW, color: [1, 0.7, 0.25], alpha: 0.7 });
    for (let i = 0; i < 4; i++) {
      this.point('glow', {
        x: tx, y: ty, z: tz,
        vx: rand(-2, 2),
        vy: rand(-0.5, 1.5),
        vz: rand(-2, 2),
        drag: 5,
        life: rand(0.2, 0.32),
        size: 0.45,
        size1: 0.95,
        tex: FxTex.FIRE,
        ramp: RAMP_FIRE,
      });
    }
    const n = this.n(14);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2;
      const e = rand(-0.6, 0.9);
      const spd = rand(5, 12);
      this.streak({
        x: tx, y: ty, z: tz,
        vx: Math.cos(a) * Math.cos(e) * spd,
        vy: Math.sin(e) * spd,
        vz: Math.sin(a) * Math.cos(e) * spd,
        gravity: 12,
        drag: 2,
        life: rand(0.2, 0.45),
        width: 0.05,
        color: [1, 0.8, 0.35],
      });
    }
    for (let i = 0; i < this.n(4); i++) {
      this.point('smoke', {
        x: tx, y: ty, z: tz,
        vx: rand(-0.8, 0.8),
        vy: rand(0.2, 0.8),
        vz: rand(-0.8, 0.8),
        drag: 2,
        gravity: -0.3,
        delay: 0.05,
        life: rand(0.8, 1.2),
        size: 0.4,
        size1: 1.3,
        color: [0.32, 0.31, 0.3],
        alpha: 0.55,
        tex: FxTex.SMOKE,
        ramp: RAMP_SMOKE,
        rotV: rand(-1, 1),
      });
    }
    this.flash(tx, ty + 0.5, tz, 0xffc060, 2.4);
  }

  /**
   * Rocket motor plume + smoke trail; call every frame with the missile's motion. The player's
   * modern low-smoke motor burns clean and bright with a light trail; enemy missiles are older
   * designs whose dirty propellant burns redder, sputters embers and leaves a dense sooty trail.
   */
  missileExhaust(x, y, z, dx, dz, { enemy = false, smokeEvery = true, prevX = null, prevY = null, prevZ = null, dy = 0 } = {}) {
    const flame = enemy ? MISSILE_FX.enemy.flame : MISSILE_FX.player.flame;
    const hot = enemy ? MISSILE_FX.enemy.hot : MISSILE_FX.player.hot;
    const bx = x - dx * 0.4;
    const by = y - dy * 0.4;
    const bz = z - dz * 0.4;
    // Fire puffs blown back out of the nozzle.
    this.point('glow', {
      x: bx, y: by, z: bz,
      vx: -dx * 4 + rand(-0.3, 0.3),
      vy: -dy * 4 + rand(-0.2, 0.2),
      vz: -dz * 4 + rand(-0.3, 0.3),
      drag: 4,
      life: rand(0.09, 0.14),
      size: 0.48,
      size1: 0.18,
      tex: FxTex.FIRE,
      color: flame,
      rotV: rand(-8, 8),
    });
    this.point('glow', { x: bx, y: by, z: bz, life: 0.05, size: 0.55, tex: FxTex.FLARE, color: hot, alpha: 0.85 });
    this.point('glow', { x: bx, y: by, z: bz, life: 0.06, size: 1.15, tex: FxTex.GLOW, color: flame, alpha: 0.45 });

    // Glowing motor ribbon that cools behind the missile.
    if (prevX != null) {
      const px = prevX - dx * 0.4;
      const py = (prevY ?? y) - dy * 0.4;
      const pz = prevZ - dz * 0.4;
      this.segment(px, py, pz, bx, by, bz, hot, 0.1, 0.12, 0.9);
      this.segment(px, py, pz, bx, by, bz, flame, 0.22, 0.28, 0.45);
    }

    // Occasional embers sputtering out of the plume (often, from the enemy's dirty motor).
    if (Math.random() < (enemy ? 0.6 : 0.25) * this.q) {
      this.streak({
        x: bx, y: by, z: bz,
        vx: -dx * rand(2, 5) + rand(-1.5, 1.5),
        vy: -dy * rand(2, 5) + rand(-0.3, 1.2),
        vz: -dz * rand(2, 5) + rand(-1.5, 1.5),
        gravity: 6,
        drag: 2.5,
        life: rand(0.2, 0.4),
        len: 0.025,
        width: 0.045,
        color: hot,
      });
    }

    const fx = enemy ? MISSILE_FX.enemy : MISSILE_FX.player;
    if (smokeEvery) {
      // Lingering exhaust trail: broad outer puffs (two along the step for the enemy's dense
      // trail, filling the gap from the previous position) and a hot inner puff.
      const puffs = enemy ? 2 : 1;
      for (let i = 0; i < puffs; i++) {
        const k = prevX != null && puffs > 1 ? i / puffs : 0;
        const px = prevX != null ? bx + (prevX - dx * 0.4 - bx) * k : bx;
        const py = prevY != null ? by + (prevY - dy * 0.4 - by) * k : by;
        const pz = prevZ != null ? bz + (prevZ - dz * 0.4 - bz) * k : bz;
        this.point('smoke', {
          x: px + rand(-0.05, 0.05), y: py + rand(-0.05, 0.05), z: pz + rand(-0.05, 0.05),
          vx: rand(-0.3, 0.3),
          vy: rand(0.15, 0.45),
          vz: rand(-0.3, 0.3),
          drag: 1.4,
          gravity: -0.3,
          life: rand(...fx.smokeLife),
          size: fx.smokeSize,
          size1: rand(...fx.smokeGrow),
          color: fx.smoke,
          alpha: fx.smokeAlpha,
          tex: FxTex.SMOKE,
          ramp: RAMP_SMOKE,
          fadeIn: 0.04,
          rotV: rand(-1.2, 1.2),
        });
      }
      if (enemy || this.q >= 1 || Math.random() < 0.5) {
        this.point('smoke', {
          x: bx, y: by, z: bz,
          vx: rand(-0.12, 0.12),
          vy: rand(0, 0.2),
          vz: rand(-0.12, 0.12),
          drag: 2,
          life: rand(0.35, 0.55),
          size: 0.2,
          size1: enemy ? 0.7 : 0.5,
          color: fx.hotSmoke,
          alpha: 0.5,
          tex: FxTex.SMOKE,
          ramp: RAMP_HOT_SMOKE,
          rotV: rand(-2, 2),
        });
      }
    } else if (enemy && (this.q >= 1 || Math.random() < 0.5)) {
      // Soot billowing between trail steps keeps the enemy trail continuous and opaque.
      this.point('smoke', {
        x: bx + rand(-0.04, 0.04), y: by + rand(-0.04, 0.04), z: bz + rand(-0.04, 0.04),
        vx: rand(-0.2, 0.2),
        vy: rand(0.1, 0.35),
        vz: rand(-0.2, 0.2),
        drag: 1.6,
        gravity: -0.25,
        life: rand(1.0, 1.6),
        size: 0.22,
        size1: rand(0.8, 1.15),
        color: fx.soot,
        alpha: 0.55,
        tex: FxTex.SMOKE,
        ramp: RAMP_SMOKE,
        fadeIn: 0.05,
        rotV: rand(-1.5, 1.5),
      });
    }
  }

  /** Missile ignition: forward motor flash, rear back-blast cloud, sparks and a ground ring. */
  missileLaunch(x, y, z, dx, dz, { enemy = false, scale = 1, light = true, vertical = false } = {}) {
    const s = scale;
    const fx = enemy ? MISSILE_FX.enemy : MISSILE_FX.player;
    const { flame, hot } = fx;
    this.point('glow', { x, y, z, life: 0.1, size: 1.6 * s, size1: 2.1 * s, tex: FxTex.FLARE, color: hot });
    this.point('glow', { x, y, z, life: 0.22, size: 2.4 * s, tex: FxTex.GLOW, color: flame, alpha: 0.7 });

    const nb = this.n(9 * s);
    for (let i = 0; i < nb; i++) {
      let bxv;
      let bzv;
      if (vertical) {
        const ang = rand(0, Math.PI * 2);
        bxv = Math.sin(ang);
        bzv = Math.cos(ang);
      } else {
        const spread = rand(-0.7, 0.7);
        const c = Math.cos(spread);
        const sn = Math.sin(spread);
        bxv = -(dx * c - dz * sn);
        bzv = -(dx * sn + dz * c);
      }
      const spd = rand(3, 7) * s;
      this.point('glow', {
        x, y, z,
        vx: bxv * spd * (vertical ? 0.55 : 1),
        vy: vertical ? rand(-1.8, -0.4) : rand(-0.2, 0.8),
        vz: bzv * spd * (vertical ? 0.55 : 1),
        drag: 5,
        life: rand(0.18, 0.3),
        size: 0.5 * s,
        size1: 1.1 * s,
        tex: FxTex.FIRE,
        ramp: RAMP_FIRE,
        color: flame,
        rotV: rand(-4, 4),
      });
      // Back-blast cloud: radial deck rebound for VLS launch, or rear plume for horizontal launch.
      this.point('smoke', {
        x, y, z,
        vx: bxv * spd * (vertical ? 0.65 : 0.8),
        vy: vertical ? rand(0.4, 1.4) : rand(0.2, 1.0),
        vz: bzv * spd * (vertical ? 0.65 : 0.8),
        drag: 2.6,
        gravity: -0.4,
        delay: rand(0, 0.06),
        life: rand(...fx.launchLife),
        size: 0.45 * s,
        size1: rand(1.5, 2.2) * s * fx.launchGrow,
        color: fx.launchSmoke,
        alpha: fx.launchAlpha,
        tex: FxTex.SMOKE,
        ramp: RAMP_SMOKE,
        fadeIn: 0.05,
        rotV: rand(-1, 1),
      });
    }
    const ns = this.n(10 * s);
    for (let i = 0; i < ns; i++) {
      const a = vertical ? rand(0, Math.PI * 2) : Math.atan2(-dx, -dz) + rand(-0.9, 0.9);
      const spd = rand(4, 9);
      this.streak({
        x, y, z,
        vx: Math.sin(a) * spd,
        vy: vertical ? rand(1.0, 4.0) : rand(0.5, 3),
        vz: Math.cos(a) * spd,
        gravity: 10,
        drag: 2,
        life: rand(0.2, 0.4),
        width: 0.05,
        color: hot,
      });
    }
    this.shockwave(x, 0.06, z, 0.2 * s, 1.5 * s, fx.ring, 0.3, 0.55);
    if (light) this.flash(x, y + 0.6, z, fx.light, 3 * s);
  }

  /** Shaped-charge missile detonation: fireball, forward plasma jet, coloured rings and fragments. */
  missileImpact(x, y, z, dx, dz, { enemy = false, scale = 0.85 } = {}) {
    const s = scale;
    const tint = enemy ? 0xff4418 : 0xff6a1a;
    const jet = enemy ? [1, 0.62, 0.3] : [1, 0.85, 0.45];
    this.explosion(x, y, z, { scale: s, scorch: false, tint });
    // HEAT jet: bright spike continuing along the flight path.
    this.segment(x, y, z, x + dx * 2.2 * s, y + 0.05, z + dz * 2.2 * s, [1, 1, 1], 0.18, 0.12, 1);
    this.segment(x, y, z, x + dx * 1.6 * s, y, z + dz * 1.6 * s, jet, 0.42, 0.2, 0.7);
    const nj = this.n(16 * s);
    for (let i = 0; i < nj; i++) {
      const a = Math.atan2(dx, dz) + rand(-0.45, 0.45);
      const spd = rand(8, 16) * s;
      this.streak({
        x, y, z,
        vx: Math.sin(a) * spd,
        vy: rand(-0.5, 2.5),
        vz: Math.cos(a) * spd,
        gravity: 9,
        drag: 2.2,
        life: rand(0.2, 0.45),
        width: 0.06,
        color: jet,
      });
    }
    // Ring of bright plasma blobs.
    const nr = this.n(10);
    for (let i = 0; i < nr; i++) {
      const a = (i / nr) * Math.PI * 2;
      this.point('glow', {
        x, y: y + 0.1, z,
        vx: Math.cos(a) * 5 * s,
        vy: rand(0.2, 1.2),
        vz: Math.sin(a) * 5 * s,
        drag: 6,
        life: rand(0.25, 0.4),
        size: 0.6 * s,
        size1: 0.15,
        tex: FxTex.GLOW,
        color: jet,
      });
    }
    this.shockwave(x, 0.08, z, 0.3 * s, 3.6 * s, enemy ? 0xffb27a : 0xffe0a0, 0.3, 1);
  }

  /** One frame of flamethrower jet at a burning puff. `age01`: 0 = muzzle, 1 = end of reach. */
  flameJet(x, y, z, vx, vz, age01) {
    const grow = 0.35 + age01 * 1.1;
    this.point('glow', {
      x: x + rand(-0.08, 0.08) * grow, y: y + rand(-0.05, 0.08), z: z + rand(-0.08, 0.08) * grow,
      vx: vx * 0.35 + rand(-0.5, 0.5),
      vy: rand(0.4, 1.4) * (0.5 + age01),
      vz: vz * 0.35 + rand(-0.5, 0.5),
      drag: 2.5,
      life: rand(0.16, 0.26),
      size: 0.4 * grow,
      size1: 0.85 * grow,
      tex: FxTex.FIRE,
      ramp: RAMP_FIRE,
      heat: 0.6 + age01 * 0.7,
      rotV: rand(-4, 4),
    });
    if (age01 > 0.45 && Math.random() < 0.18) {
      this.point('smoke', {
        x, y: y + 0.2, z,
        vx: vx * 0.15,
        vy: rand(0.9, 1.6),
        vz: vz * 0.15,
        drag: 1.4,
        gravity: -0.3,
        life: rand(0.8, 1.2),
        size: 0.4,
        size1: 1.4,
        color: [0.12, 0.11, 0.1],
        alpha: 0.5,
        tex: FxTex.SMOKE,
        ramp: RAMP_HOT_SMOKE,
        fadeIn: 0.1,
        rotV: rand(-1, 1),
      });
    }
  }

  /** One frame of burning oil slick: searing napalm pool glow, roaring flame tongues, crackling oil sparks, and billowing black petroleum smoke. */
  oilFire(x, z, intensity = 1) {
    const s = Math.max(0.28, Math.min(1.15, intensity));

    // 1. Searing low pool-bed radiance hugging the burning crude oil surface
    this.point('glow', {
      x: x + rand(-0.36, 0.36),
      y: rand(0.05, 0.14),
      z: z + rand(-0.36, 0.36),
      vx: rand(-0.18, 0.18),
      vy: rand(0.25, 0.65),
      vz: rand(-0.18, 0.18),
      drag: 2.2,
      floor: 0.04,
      life: rand(0.18, 0.32),
      size: rand(0.85, 1.28) * (0.65 + 0.35 * s),
      size1: rand(1.25, 1.75) * (0.65 + 0.35 * s),
      tex: FxTex.GLOW,
      color: [1.38, 0.56, 0.1],
      alpha: 0.72 * s,
    });

    // 2. White-hot / golden-amber inner flame core tongues rooted at the puddle surface
    const coreTongues = Math.random() < 0.65 * s ? 2 : 1;
    for (let i = 0; i < coreTongues; i++) {
      const cx = rand(-0.54, 0.54);
      const cz = rand(-0.54, 0.54);
      this.point('glow', {
        x: x + cx,
        y: rand(0.06, 0.16),
        z: z + cz,
        vx: -cx * 0.45 + rand(-0.24, 0.24),
        vy: rand(1.35, 2.35) * (0.7 + 0.3 * s),
        vz: -cz * 0.45 + rand(-0.24, 0.24),
        drag: 1.65,
        floor: 0.04,
        life: rand(0.24, 0.42),
        size: rand(0.46, 0.74) * (0.65 + 0.35 * s),
        size1: rand(0.96, 1.42) * (0.65 + 0.35 * s),
        tex: FxTex.FIRE,
        ramp: RAMP_FIRE,
        color: [1.85, 1.55, 0.95],
        heat: rand(0.46, 0.68),
        alpha: 0.98,
        rotV: rand(-3.8, 3.8),
      });
    }

    // 3. Roaring crimson-orange outer flame tongues pulled inward by convective updraft
    const outerTongues = Math.random() < 0.75 * s ? 2 : 1;
    for (let i = 0; i < outerTongues; i++) {
      const ox = rand(-0.75, 0.75);
      const oz = rand(-0.75, 0.75);
      this.point('glow', {
        x: x + ox,
        y: rand(0.08, 0.24),
        z: z + oz,
        vx: -ox * 0.58 + rand(-0.32, 0.32),
        vy: rand(1.65, 2.95) * (0.7 + 0.3 * s),
        vz: -oz * 0.58 + rand(-0.32, 0.32),
        drag: 1.5,
        floor: 0.05,
        life: rand(0.32, 0.54),
        size: rand(0.55, 0.88) * (0.65 + 0.35 * s),
        size1: rand(1.18, 1.74) * (0.65 + 0.35 * s),
        tex: FxTex.FIRE,
        ramp: RAMP_FIRE,
        color: [1.62, 0.94, 0.4],
        heat: rand(0.76, 1.02),
        alpha: 0.94,
        rotV: rand(-4.4, 4.4),
      });
    }

    // 4. Crackling boiling-oil spark streaks & rising glowing cinders
    if (Math.random() < 0.65 * s) {
      const sparkCount = Math.random() < 0.4 * s ? 2 : 1;
      for (let i = 0; i < sparkCount; i++) {
        const ex = x + rand(-0.66, 0.66);
        const ez = z + rand(-0.66, 0.66);
        this.streak({
          x: ex,
          y: rand(0.08, 0.18),
          z: ez,
          vx: rand(-1.45, 1.45),
          vy: rand(2.3, 4.7),
          vz: rand(-1.45, 1.45),
          drag: 1.3,
          gravity: 3.2,
          life: rand(0.22, 0.44),
          width: 0.066,
          len: 0.044,
          color: [1.0, rand(0.65, 0.96), 0.22],
        });
      }
    }
    if (Math.random() < 0.48 * s) {
      this.point('glow', {
        x: x + rand(-0.55, 0.55),
        y: rand(0.18, 0.42),
        z: z + rand(-0.55, 0.55),
        vx: rand(-0.65, 0.65),
        vy: rand(2.1, 3.6),
        vz: rand(-0.65, 0.65),
        drag: 0.9,
        floor: 0.05,
        life: rand(0.45, 0.88),
        size: rand(0.14, 0.24),
        size1: 0.04,
        tex: FxTex.SPARK,
        color: [1.6, 0.82, 0.2],
        alpha: 0.95,
      });
    }

    // 5. Under-lit hot smoke & towering pitch-black crude-oil soot plume above the flames
    if (Math.random() < 0.68 * s) {
      this.point('smoke', {
        x: x + rand(-0.52, 0.52),
        y: rand(0.68, 0.95),
        z: z + rand(-0.52, 0.52),
        vx: rand(-0.18, 0.44),
        vy: rand(1.45, 2.35) * (0.72 + 0.28 * s),
        vz: rand(-0.18, 0.34),
        drag: 0.68,
        gravity: -0.2,
        life: rand(1.35, 2.15),
        size: rand(0.54, 0.84) * (0.65 + 0.35 * s),
        size1: rand(1.75, 2.55) * (0.65 + 0.35 * s),
        color: [0.052, 0.046, 0.042],
        alpha: 0.78 * (0.45 + 0.55 * s),
        tex: FxTex.SMOKE,
        ramp: RAMP_HOT_SMOKE,
        fadeIn: 0.14,
        rotV: rand(-1.0, 1.0),
      });
    }
    if (Math.random() < 0.54 * s) {
      this.point('smoke', {
        x: x + rand(-0.46, 0.46),
        y: rand(1.02, 1.38),
        z: z + rand(-0.46, 0.46),
        vx: rand(-0.14, 0.48),
        vy: rand(1.6, 2.65) * (0.75 + 0.25 * s),
        vz: rand(-0.14, 0.36),
        drag: 0.58,
        gravity: -0.22,
        life: rand(1.7, 2.7),
        size: rand(0.66, 0.96) * (0.65 + 0.35 * s),
        size1: rand(2.15, 3.15) * (0.65 + 0.35 * s),
        color: [0.032, 0.03, 0.028],
        alpha: 0.84 * (0.45 + 0.55 * s),
        tex: FxTex.SMOKE,
        ramp: RAMP_SMOKE,
        fadeIn: 0.18,
        rotV: rand(-0.85, 0.85),
      });
    }

    // 6. Dynamic flickering firelight pulse on surrounding terrain & armor
    if (Math.random() < 0.24 * s) {
      this.flash(x, 0.55, z, Math.random() < 0.5 ? 0xff5500 : 0xff8818, (1.85 + Math.random() * 1.15) * s);
    }
  }

  /** Falling-shell smoke ribbon and glint for artillery / MLRS rounds. */
  shellSmokeTrail(x, y, z, warm = true) {
    this.point('smoke', {
      x, y, z,
      vx: rand(-0.15, 0.15),
      vy: rand(-0.05, 0.15),
      vz: rand(-0.15, 0.15),
      drag: 1.2,
      life: rand(0.6, 1.0),
      size: 0.25,
      size1: 0.85,
      color: [0.55, 0.54, 0.52],
      alpha: 0.4,
      tex: FxTex.SMOKE,
      ramp: RAMP_SMOKE,
      rotV: rand(-1, 1),
    });
    this.point('glow', {
      x, y, z,
      life: 0.08,
      size: 0.6,
      tex: FxTex.GLOW,
      color: warm ? [1, 0.6, 0.25] : [0.6, 0.8, 1],
      alpha: 0.7,
    });
  }
}
