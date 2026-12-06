/**
 * World-space procedural surface grain, weathering, and micro-roughness shader
 * finish applied to the arena ground mesh so ground decorations match the
 * crispness of 3D landmarks at any camera zoom.
 */

/**
 * Injects world-space micro-grain, tonal weathering, and roughness variation
 * into a Three.js `MeshStandardMaterial` used for the arena ground plane.
 */
import { isLiteShading, liteShadingKey } from '../render/lite-shading.js';

export function applyGroundSurfaceFinish(material, splatOptions = null) {
  if (!material || material.userData?.groundFinishApplied) return material;
  material.userData ||= {};
  material.userData.groundFinishApplied = true;
  const uniforms = {
    uDetailStrength: { value: 1.0 },
    uSplatEnabled: { value: splatOptions ? 1.0 : 0.0 },
    uSplatAtlas: { value: splatOptions?.splatAtlas || null },
    uSplatA: { value: splatOptions?.splatA || null },
    uSplatB: { value: splatOptions?.splatB || null },
    uArenaSpan: { value: splatOptions?.arenaSpan || 80.0 },
    uPatternSpan: { value: splatOptions?.patternSpan || 8.0 },
    uGridSize: { value: splatOptions?.gridSize || 40.0 },
  };
  material.userData.groundFinishUniforms = uniforms;

  material.onBeforeCompile = (shader) => {
    // Lite shading (Low preset): noise octaves become their mean, splat blending stays.
    const lite = isLiteShading();
    shader.uniforms.uDetailStrength = uniforms.uDetailStrength;
    shader.uniforms.uSplatEnabled = uniforms.uSplatEnabled;
    shader.uniforms.uSplatAtlas = uniforms.uSplatAtlas;
    shader.uniforms.uSplatA = uniforms.uSplatA;
    shader.uniforms.uSplatB = uniforms.uSplatB;
    shader.uniforms.uArenaSpan = uniforms.uArenaSpan;
    shader.uniforms.uPatternSpan = uniforms.uPatternSpan;
    shader.uniforms.uGridSize = uniforms.uGridSize;

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `
      #include <common>
      varying vec3 vGroundWorld;
    `
      )
      .replace(
        '#include <worldpos_vertex>',
        `
      #include <worldpos_vertex>
      vGroundWorld = (modelMatrix * vec4(transformed, 1.0)).xyz;
    `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `
      #include <common>
      uniform float uDetailStrength;
      uniform float uSplatEnabled;
      uniform sampler2D uSplatAtlas;
      uniform sampler2D uSplatA;
      uniform sampler2D uSplatB;
      uniform float uArenaSpan;
      uniform float uPatternSpan;
      uniform float uGridSize;
      varying vec3 vGroundWorld;
      float gsHash(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }
      float gsNoise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(gsHash(i), gsHash(i + vec2(1.0, 0.0)), f.x),
          mix(gsHash(i + vec2(0.0, 1.0)), gsHash(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }
      vec4 gsSampleAtlas(int slot, vec2 innerUv, vec2 dUvDx, vec2 dUvDy) {
        float col = mod(float(slot), 4.0);
        float row = floor(float(slot) / 4.0);
        vec2 atlasUv = (vec2(col, row) + innerUv) * vec2(0.25, 0.5);
        vec4 t = textureGrad(uSplatAtlas, atlasUv, dUvDx, dUvDy);
        return vec4(pow(t.rgb, vec3(2.2)), t.a);
      }
    `
      )
      .replace(
        '#include <map_fragment>',
        `
      #include <map_fragment>
      float gsSplatRough = 0.0;
      float gsSplatMetal = 0.0;
      float gsSplatSum = 0.0;
      if (uSplatEnabled > 0.5) {
        vec2 baseUv = vGroundWorld.xz / uArenaSpan + 0.5;
        vec2 warp = ${lite ? 'vec2(0.0)' : `vec2(
          gsNoise(vGroundWorld.xz * 1.35) - 0.5,
          gsNoise(vGroundWorld.xz * 1.35 + 17.3) - 0.5
        ) * (0.42 / uGridSize) * step(0.5, uDetailStrength)`};
        vec2 splatUv = clamp(baseUv + warp, 0.001, 0.999);
        vec4 sA = texture2D(uSplatA, splatUv);
        vec4 sB = texture2D(uSplatB, splatUv);
        float rawSum = sA.r + sA.g + sA.b + sA.a + sB.r + sB.g + sB.b + sB.a;
        float baseRaw = max(0.0, 1.0 - rawSum);

        vec2 rawTileUv = vGroundWorld.xz / uPatternSpan;
        vec2 tileUv = fract(rawTileUv);
        vec2 innerUv = tileUv * (240.0 / 256.0) + (8.0 / 256.0);
        // Compute derivatives before fract() so wrap boundaries do not trigger coarse mipmap bleeding.
        vec2 gradScale = vec2(0.25, 0.5) * (240.0 / 256.0);
        vec2 dUvDx = dFdx(rawTileUv) * gradScale;
        vec2 dUvDy = dFdy(rawTileUv) * gradScale;

        vec4 t0 = sA.r > 0.01 ? gsSampleAtlas(0, innerUv, dUvDx, dUvDy) : vec4(0.0);
        vec4 t1 = sA.g > 0.01 ? gsSampleAtlas(1, innerUv, dUvDx, dUvDy) : vec4(0.0);
        vec4 t2 = sA.b > 0.01 ? gsSampleAtlas(2, innerUv, dUvDx, dUvDy) : vec4(0.0);
        vec4 t3 = sA.a > 0.01 ? gsSampleAtlas(3, innerUv, dUvDx, dUvDy) : vec4(0.0);
        vec4 t4 = sB.r > 0.01 ? gsSampleAtlas(4, innerUv, dUvDx, dUvDy) : vec4(0.0);
        vec4 t5 = sB.g > 0.01 ? gsSampleAtlas(5, innerUv, dUvDx, dUvDy) : vec4(0.0);
        vec4 t6 = sB.b > 0.01 ? gsSampleAtlas(6, innerUv, dUvDx, dUvDy) : vec4(0.0);
        vec4 t7 = sB.a > 0.01 ? gsSampleAtlas(7, innerUv, dUvDx, dUvDy) : vec4(0.0);

        float hbStrength = 0.45 * step(0.5, uDetailStrength);
        float sc0 = sA.r > 0.01 ? sA.r + t0.a * hbStrength : -1.0;
        float sc1 = sA.g > 0.01 ? sA.g + t1.a * hbStrength : -1.0;
        float sc2 = sA.b > 0.01 ? sA.b + t2.a * hbStrength : -1.0;
        float sc3 = sA.a > 0.01 ? sA.a + t3.a * hbStrength : -1.0;
        float sc4 = sB.r > 0.01 ? sB.r + t4.a * hbStrength : -1.0;
        float sc5 = sB.g > 0.01 ? sB.g + t5.a * hbStrength : -1.0;
        float sc6 = sB.b > 0.01 ? sB.b + t6.a * hbStrength : -1.0;
        float sc7 = sB.a > 0.01 ? sB.a + t7.a * hbStrength : -1.0;
        float scBase = baseRaw > 0.01 ? baseRaw + 0.5 * hbStrength : -1.0;

        float maxSc = max(scBase, max(max(max(sc0, sc1), max(sc2, sc3)), max(max(sc4, sc5), max(sc6, sc7))));
        float depth = 0.18;
        float w0 = max(0.0, sc0 - (maxSc - depth));
        float w1 = max(0.0, sc1 - (maxSc - depth));
        float w2 = max(0.0, sc2 - (maxSc - depth));
        float w3 = max(0.0, sc3 - (maxSc - depth));
        float w4 = max(0.0, sc4 - (maxSc - depth));
        float w5 = max(0.0, sc5 - (maxSc - depth));
        float w6 = max(0.0, sc6 - (maxSc - depth));
        float w7 = max(0.0, sc7 - (maxSc - depth));
        float wBase = max(0.0, scBase - (maxSc - depth));

        float totalW = max(0.0001, w0 + w1 + w2 + w3 + w4 + w5 + w6 + w7 + wBase);
        w0 /= totalW; w1 /= totalW; w2 /= totalW; w3 /= totalW;
        w4 /= totalW; w5 /= totalW; w6 /= totalW; w7 /= totalW; wBase /= totalW;

        vec3 splatCol = diffuseColor.rgb * wBase;
        if (w0 > 0.001) { splatCol += t0.rgb * w0; gsSplatRough += 0.92 * w0; gsSplatMetal += 0.02 * w0; gsSplatSum += w0; }
        if (w1 > 0.001) { splatCol += t1.rgb * w1; gsSplatRough += 0.94 * w1; gsSplatMetal += 0.04 * w1; gsSplatSum += w1; }
        if (w2 > 0.001) { splatCol += t2.rgb * w2; gsSplatRough += 0.78 * w2; gsSplatMetal += 0.04 * w2; gsSplatSum += w2; }
        if (w3 > 0.001) { splatCol += t3.rgb * w3; gsSplatRough += 0.62 * w3; gsSplatMetal += 0.08 * w3; gsSplatSum += w3; }
        if (w4 > 0.001) { splatCol += t4.rgb * w4; gsSplatRough += 0.90 * w4; gsSplatMetal += 0.05 * w4; gsSplatSum += w4; }
        if (w5 > 0.001) { splatCol += t5.rgb * w5; gsSplatRough += 0.85 * w5; gsSplatMetal += 0.10 * w5; gsSplatSum += w5; }
        if (w6 > 0.001) { splatCol += t6.rgb * w6; gsSplatRough += 0.28 * w6; gsSplatMetal += 0.25 * w6; gsSplatSum += w6; }
        if (w7 > 0.001) { splatCol += t7.rgb * w7; gsSplatRough += 0.96 * w7; gsSplatMetal += 0.01 * w7; gsSplatSum += w7; }

        diffuseColor.rgb = splatCol;
      }

${lite ? `
      float gsFine = 0.5;
      float gsBroad = 0.5;
      float gsMicro = 0.5;` : `
      float gsFine = gsNoise(vGroundWorld.xz * 7.5) * 0.55 + gsNoise(vGroundWorld.xz * 19.0) * 0.45;
      float gsBroad = gsNoise(vGroundWorld.xz * 0.85) * 0.6 + gsNoise(vGroundWorld.xz * 2.4 + 7.3) * 0.4;
      float gsMicro = gsHash(floor(vGroundWorld.xz * 28.0));`}
      float gsTone = (gsFine - 0.5) * 0.11 + (gsBroad - 0.5) * 0.08 + (gsMicro - 0.5) * 0.04;
      diffuseColor.rgb *= (1.0 + gsTone * uDetailStrength);
    `
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `
      #include <roughnessmap_fragment>
      if (gsSplatSum > 0.001) {
        roughnessFactor = mix(roughnessFactor, gsSplatRough / gsSplatSum, gsSplatSum);
      }
      float gsWet = smoothstep(0.62, 0.88, gsBroad) * 0.16 * uDetailStrength;
      float gsGrit = (gsFine - 0.5) * 0.12 * uDetailStrength;
      roughnessFactor = clamp(roughnessFactor - gsWet + gsGrit, 0.25, 1.0);
    `
      )
      .replace(
        '#include <metalnessmap_fragment>',
        `
      #include <metalnessmap_fragment>
      if (gsSplatSum > 0.001) {
        metalnessFactor = mix(metalnessFactor, gsSplatMetal / gsSplatSum, gsSplatSum);
      }
    `
      );
  };

  material.customProgramCacheKey = () => `ground-surface-finish-v5-${liteShadingKey()}`;
  material.needsUpdate = true;
  return material;
}

/**
 * Updates shader detail intensity for the current renderer quality mode.
 */
export function updateGroundSurfaceFinish(material, { lowQuality = false } = {}) {
  const uniforms = material?.userData?.groundFinishUniforms;
  if (!uniforms) return;
  uniforms.uDetailStrength.value = lowQuality ? 0.35 : 1.0;
}
