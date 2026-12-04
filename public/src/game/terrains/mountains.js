/** Deterministic, non-colliding rocky terrain outside the playable square. */
import * as THREE from 'three';
import { markOwned } from '../render/dispose.js';

const TERRAIN_TEX_BASE = '/images/terrain';
const textureCache = new Map();

function hash(x, z) {
  let n = Math.imul(x, 374761393) ^ Math.imul(z, 668265263) ^ 70317;
  n = Math.imul(n ^ (n >>> 13), 1274126177);
  return (n >>> 0) / 4294967295;
}

function noise(x, z) {
  const ix = Math.floor(x), iz = Math.floor(z);
  const fx = x - ix, fz = z - iz;
  const u = fx * fx * (3 - 2 * fx), v = fz * fz * (3 - 2 * fz);
  return THREE.MathUtils.lerp(
    THREE.MathUtils.lerp(hash(ix, iz), hash(ix + 1, iz), u),
    THREE.MathUtils.lerp(hash(ix, iz + 1), hash(ix + 1, iz + 1), u), v
  );
}

function normalizeQuality({ quality, lowQuality = false } = {}) {
  if (lowQuality || quality === 'low') return 'low';
  if (quality === 'medium') return 'medium';
  return 'high';
}

function loadTexture(url, { srgb = false, repeat = 1, anisotropy = 1 } = {}) {
  if (typeof document === 'undefined') return Promise.resolve(null);
  const key = `${url}|${repeat}|${srgb ? 'srgb' : 'lin'}`;
  if (textureCache.has(key)) return textureCache.get(key);

  const promise = new Promise((resolve) => {
    const loader = new THREE.TextureLoader();
    loader.load(
      url,
      (tex) => {
        tex.wrapS = THREE.RepeatWrapping;
        tex.wrapT = THREE.RepeatWrapping;
        tex.repeat.set(repeat, repeat);
        tex.colorSpace = srgb ? THREE.SRGBColorSpace : THREE.NoColorSpace;
        tex.anisotropy = anisotropy;
        tex.generateMipmaps = true;
        tex.minFilter = THREE.LinearMipmapLinearFilter;
        tex.magFilter = THREE.LinearFilter;
        tex.needsUpdate = true;
        resolve(tex);
      },
      undefined,
      () => resolve(null)
    );
  });
  textureCache.set(key, promise);
  return promise;
}

function loadTierTextures(tier, anisotropy = 1) {
  if (tier === 'low' || typeof document === 'undefined') return Promise.resolve(null);

  if (tier === 'medium') {
    return Promise.all([
      loadTexture(`${TERRAIN_TEX_BASE}/rock-albedo-512.webp`, { srgb: true, repeat: 1, anisotropy }),
      loadTexture(`${TERRAIN_TEX_BASE}/ground-albedo-512.webp`, { srgb: true, repeat: 28, anisotropy }),
    ]).then(([rockAlbedo, groundAlbedo]) => {
      if (!rockAlbedo || !groundAlbedo) return null;
      return { rockAlbedo, groundAlbedo, rockNormal: null, rockRoughness: null, groundNormal: null, groundRoughness: null };
    });
  }

  return Promise.all([
    loadTexture(`${TERRAIN_TEX_BASE}/rock-albedo-1024.webp`, { srgb: true, repeat: 1, anisotropy }),
    loadTexture(`${TERRAIN_TEX_BASE}/rock-normal-1024.webp`, { srgb: false, repeat: 1, anisotropy }),
    loadTexture(`${TERRAIN_TEX_BASE}/rock-roughness-1024.webp`, { srgb: false, repeat: 1, anisotropy }),
    loadTexture(`${TERRAIN_TEX_BASE}/ground-albedo-1024.webp`, { srgb: true, repeat: 28, anisotropy }),
    loadTexture(`${TERRAIN_TEX_BASE}/ground-normal-1024.webp`, { srgb: false, repeat: 28, anisotropy }),
    loadTexture(`${TERRAIN_TEX_BASE}/ground-roughness-1024.webp`, { srgb: false, repeat: 28, anisotropy }),
  ]).then(([rockAlbedo, rockNormal, rockRoughness, groundAlbedo, groundNormal, groundRoughness]) => {
    if (!rockAlbedo || !groundAlbedo) return null;
    return { rockAlbedo, rockNormal, rockRoughness, groundAlbedo, groundNormal, groundRoughness };
  });
}

function applyRidgeTriplanarShader(material) {
  const uniforms = {
    uQualityMode: { value: 0 },
    uTexReady: { value: 0 },
    uRockMap: { value: null },
    uRockNormal: { value: null },
    uRockRough: { value: null },
    uGroundMap: { value: null },
    uGroundNormal: { value: null },
    uGroundRough: { value: null },
  };
  material.userData ||= {};
  material.userData.ridgeUniforms = uniforms;

  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms);

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `
      #include <common>
      varying vec3 vRidgeWorldPos;
      varying vec3 vRidgeWorldNormal;
    `
      )
      .replace(
        '#include <worldpos_vertex>',
        `
      #include <worldpos_vertex>
      vRidgeWorldPos = (modelMatrix * vec4(transformed, 1.0)).xyz;
      vRidgeWorldNormal = normalize(mat3(modelMatrix) * objectNormal);
    `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `
      #include <common>
      uniform float uQualityMode;
      uniform float uTexReady;
      uniform sampler2D uRockMap;
      uniform sampler2D uRockNormal;
      uniform sampler2D uRockRough;
      uniform sampler2D uGroundMap;
      uniform sampler2D uGroundNormal;
      uniform sampler2D uGroundRough;
      varying vec3 vRidgeWorldPos;
      varying vec3 vRidgeWorldNormal;

      vec3 ridgeTriWeights(vec3 n) {
        vec3 w = pow(max(abs(n), vec3(0.0001)), vec3(4.0));
        return w / (w.x + w.y + w.z);
      }

      vec3 ridgeSampleTri(sampler2D tex, vec3 p, vec3 w, float scale) {
        vec3 s = p * scale;
        return texture2D(tex, s.yz).rgb * w.x
             + texture2D(tex, s.xz).rgb * w.y
             + texture2D(tex, s.xy).rgb * w.z;
      }

      vec3 ridgeSampleTriNormal(sampler2D tex, vec3 p, vec3 n, vec3 w, float scale) {
        vec3 s = p * scale;
        vec3 tnx = texture2D(tex, s.yz).xyz * 2.0 - 1.0;
        vec3 tny = texture2D(tex, s.xz).xyz * 2.0 - 1.0;
        vec3 tnz = texture2D(tex, s.xy).xyz * 2.0 - 1.0;
        vec3 nx = vec3(n.x, tnx.y, tnx.x);
        vec3 ny = vec3(tny.x, n.y, tny.y);
        vec3 nz = vec3(tnz.x, tnz.y, n.z);
        return normalize(nx * w.x + ny * w.y + nz * w.z);
      }
    `
      )
      .replace(
        '#include <map_fragment>',
        `
      #include <map_fragment>
      vec3 ridgeW = ridgeTriWeights(vRidgeWorldNormal);
      float ridgeFlatMask = smoothstep(0.52, 0.86, abs(vRidgeWorldNormal.y))
                          * (1.0 - smoothstep(1.2, 4.5, vRidgeWorldPos.y));
      if (uQualityMode > 0.5 && uTexReady > 0.5) {
        vec3 rockCol;
        vec3 groundCol;
        if (uQualityMode < 1.5) {
          vec2 uvXZ = vRidgeWorldPos.xz * 0.095;
          rockCol = texture2D(uRockMap, uvXZ).rgb;
          groundCol = texture2D(uGroundMap, uvXZ * 1.4).rgb;
        } else {
          rockCol = ridgeSampleTri(uRockMap, vRidgeWorldPos, ridgeW, 0.095);
          groundCol = ridgeSampleTri(uGroundMap, vRidgeWorldPos, ridgeW, 0.13);
        }
        vec3 texCol = mix(rockCol, groundCol, ridgeFlatMask);
        float vLum = dot(diffuseColor.rgb, vec3(0.299, 0.587, 0.114));
        vec3 litTex = texCol * (0.95 + vLum * 1.15);
        diffuseColor.rgb = mix(diffuseColor.rgb, litTex, 0.74);
      }
    `
      )
      .replace(
        '#include <normal_fragment_maps>',
        `
      #include <normal_fragment_maps>
      if (uQualityMode > 1.5 && uTexReady > 0.5) {
        vec3 wn = normalize(vRidgeWorldNormal);
        vec3 rockN = ridgeSampleTriNormal(uRockNormal, vRidgeWorldPos, wn, ridgeW, 0.095);
        vec3 groundN = ridgeSampleTriNormal(uGroundNormal, vRidgeWorldPos, wn, ridgeW, 0.13);
        vec3 blendedWN = normalize(mix(wn, mix(rockN, groundN, ridgeFlatMask), 0.55));
        vec3 viewN = normalize((viewMatrix * vec4(blendedWN, 0.0)).xyz);
        normal = normalize(mix(normal, viewN, 0.65));
      }
    `
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `
      #include <roughnessmap_fragment>
      if (uQualityMode > 1.5 && uTexReady > 0.5) {
        float rockR = ridgeSampleTri(uRockRough, vRidgeWorldPos, ridgeW, 0.095).r;
        float groundR = ridgeSampleTri(uGroundRough, vRidgeWorldPos, ridgeW, 0.13).r;
        roughnessFactor = clamp(mix(rockR, groundR, ridgeFlatMask), 0.55, 1.0);
      }
    `
      );
  };

  material.customProgramCacheKey = () => 'mountain-triplanar-pbr-v1';
  material.needsUpdate = true;
}

/** Applies or updates mountain/floor/rubble textures and shader tier for the perimeter group. */
export function updateMountainPerimeterQuality(group, { quality = 'high', lowQuality = false, anisotropy = 1 } = {}) {
  const state = group?.userData?.perimeterState;
  if (!state) return;

  const tier = normalizeQuality({ quality, lowQuality });
  const reqId = ++state.requestId;
  state.tier = tier;

  const { floorMat, ridgeMat, rubbleMat } = state;
  const uniforms = ridgeMat.userData?.ridgeUniforms;

  if (tier === 'low') {
    if (uniforms) {
      uniforms.uQualityMode.value = 0;
      uniforms.uTexReady.value = 0;
    }
    floorMat.color.set('#41433f');
    floorMat.map = null;
    floorMat.normalMap = null;
    floorMat.roughnessMap = null;
    floorMat.roughness = 1;
    floorMat.needsUpdate = true;

    rubbleMat.map = null;
    rubbleMat.normalMap = null;
    rubbleMat.roughnessMap = null;
    rubbleMat.roughness = 1;
    rubbleMat.needsUpdate = true;
    return;
  }

  if (uniforms) {
    uniforms.uQualityMode.value = tier === 'medium' ? 1 : 2;
  }

  loadTierTextures(tier, anisotropy).then((tex) => {
    if (!tex || state.requestId !== reqId) return;

    if (uniforms) {
      uniforms.uRockMap.value = tex.rockAlbedo;
      uniforms.uGroundMap.value = tex.groundAlbedo;
      uniforms.uRockNormal.value = tex.rockNormal;
      uniforms.uRockRough.value = tex.rockRoughness;
      uniforms.uGroundNormal.value = tex.groundNormal;
      uniforms.uGroundRough.value = tex.groundRoughness;
      uniforms.uTexReady.value = 1;
    }

    floorMat.color.set('#787a74');
    floorMat.map = tex.groundAlbedo;
    floorMat.normalMap = tier === 'high' ? tex.groundNormal : null;
    floorMat.roughnessMap = tier === 'high' ? tex.groundRoughness : null;
    floorMat.roughness = tier === 'high' ? 1.0 : 0.96;
    floorMat.needsUpdate = true;

    rubbleMat.map = tex.rockAlbedo;
    rubbleMat.normalMap = tier === 'high' ? tex.rockNormal : null;
    rubbleMat.roughnessMap = tier === 'high' ? tex.rockRoughness : null;
    rubbleMat.roughness = tier === 'high' ? 1.0 : 0.95;
    rubbleMat.needsUpdate = true;
  });
}

export function createMountainPerimeter(halfSpan, { lowQuality = false, quality = 'high', anisotropy = 1 } = {}) {
  const tier = normalizeQuality({ quality, lowQuality });
  const isLow = tier === 'low';

  const group = new THREE.Group();
  group.name = 'RockyPerimeter';

  const floorMat = new THREE.MeshStandardMaterial({ color: '#41433f', roughness: 1 });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(260, 260), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = -0.06;
  floor.receiveShadow = true;
  group.add(floor);

  const extent = halfSpan + 28;
  const steps = isLow ? 80 : 144;
  const step = extent * 2 / steps;
  const positions = [], colors = [], indices = [];
  const stone = new THREE.Color('#747976'), warm = new THREE.Color('#8c8170');
  const color = new THREE.Color();
  const groundColor = new THREE.Color('#41433f');
  for (let row = 0; row <= steps; row++) for (let col = 0; col <= steps; col++) {
    const x = -extent + col * step, z = -extent + row * step;
    const edge = Math.hypot(Math.max(0, Math.abs(x) - halfSpan), Math.max(0, Math.abs(z) - halfSpan));
    const n = noise(x * 0.075, z * 0.075);
    const ridgeCenter = 11 + (n - 0.5) * 12;
    const envelope = Math.exp(-Math.pow((edge - ridgeCenter) / 7, 2));
    const toe = THREE.MathUtils.smoothstep(edge, 3, 7);
    const fade = 1 - THREE.MathUtils.smoothstep(edge, 21, 28);
    const ridge = 1 - Math.abs(noise(x * 0.17, z * 0.17) * 2 - 1);
    const crags = noise(x * 0.55, z * 0.55);
    // Modest heights keep the battlefield readable from the isometric camera.
    const clusters = THREE.MathUtils.smoothstep(noise(x * 0.055 + 37, z * 0.055 - 19), 0.24, 0.76);
    const peak = 1.2 + clusters * 11;
    const height = toe * fade * (envelope * peak * (0.45 + ridge * 0.65)
      + (crags - 0.35) * 0.7 * clusters) - 0.04;
    positions.push(x, height, z);
    const strata = Math.sin(height * 6.5 + x * 0.13 + z * 0.19) * 0.065;
    color.copy(stone).lerp(warm, noise(x * 0.12 + 21, z * 0.12));
    color.multiplyScalar(0.72 + crags * 0.28 + strata + Math.min(height, 6) * 0.025);
    color.lerp(groundColor, 1 - THREE.MathUtils.smoothstep(height, 0, 1.8));
    colors.push(color.r, color.g, color.b);
  }
  for (let row = 0; row < steps; row++) for (let col = 0; col < steps; col++) {
    const x0 = -extent + col * step, z0 = -extent + row * step;
    // Omit only quads strictly inside the playable arena; toe keeps [halfSpan, halfSpan + 3] flat.
    if (x0 < halfSpan - 0.01 && x0 + step > -halfSpan + 0.01
      && z0 < halfSpan - 0.01 && z0 + step > -halfSpan + 0.01) continue;
    const a = row * (steps + 1) + col, b = a + 1, d = a + steps + 1, c = d + 1;
    indices.push(a, d, b, b, d, c);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  geometry.setIndex(indices);
  geometry.computeVertexNormals();

  const ridgeMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.98, metalness: 0 });
  applyRidgeTriplanarShader(ridgeMat);
  const ridgeMesh = new THREE.Mesh(geometry, ridgeMat);
  ridgeMesh.name = 'WeatheredRidges';
  ridgeMesh.receiveShadow = true;
  group.add(ridgeMesh);

  // Small angular fragments connect the slopes to their bare gravel apron.
  const count = isLow ? 70 : 160;
  const rubbleGeometry = new THREE.IcosahedronGeometry(1, 0);
  const attribute = rubbleGeometry.attributes.position;
  for (let i = 0; i < attribute.count; i++) {
    const x = attribute.getX(i), y = attribute.getY(i), z = attribute.getZ(i);
    const scale = 0.8 + noise(x * 3 + 4, z * 3 + y) * 0.4;
    attribute.setXYZ(i, x * scale, y * scale * 0.65, z * scale);
  }
  rubbleGeometry.computeVertexNormals();
  const rubbleMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 1 });
  const rubble = new THREE.InstancedMesh(rubbleGeometry, rubbleMat, count);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const side = i % 4, along = (hash(i, 1) * 2 - 1) * (halfSpan + 5);
    const outward = halfSpan + 4.2 + hash(i, 2) * 1.6;
    const size = 0.16 + Math.pow(hash(i, 3), 2) * 0.65;
    dummy.position.set(side < 2 ? along : (side === 2 ? -outward : outward),
      size * 0.22, side < 2 ? (side === 0 ? -outward : outward) : along);
    dummy.rotation.set(hash(i, 4), hash(i, 5) * Math.PI * 2, hash(i, 6) * 0.5);
    dummy.scale.set(size * 1.3, size, size * 0.9);
    dummy.updateMatrix();
    rubble.setMatrixAt(i, dummy.matrix);
    color.copy(stone).lerp(warm, hash(i, 7)).multiplyScalar(0.75 + hash(i, 8) * 0.3);
    rubble.setColorAt(i, color);
  }
  rubble.receiveShadow = true;
  rubble.computeBoundingSphere();
  group.add(rubble);

  group.userData.perimeterState = {
    tier,
    requestId: 0,
    floorMat,
    ridgeMat,
    rubbleMat,
  };
  updateMountainPerimeterQuality(group, { quality: tier, lowQuality: isLow, anisotropy });

  return markOwned(group);
}
