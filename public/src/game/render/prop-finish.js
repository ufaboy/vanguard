/**
 * Object-space micro-surface grain and roughness breakup for GLB props (tactical props,
 * railway bridges, defense turrets, arena props, HQ bases). Uses zero texture lookups or UVs
 * and shares one compiled shader program across all instances and tinted clones. Materials
 * with a base-colour map already carry their own colour detail, so they get only the
 * roughness breakup.
 */

import { isLiteShading, liteShadingKey } from './lite-shading.js';

export function applyPropMicroFinish(material, { strength = 1.0 } = {}) {
  if (!material || material.userData?.propFinishApplied || material.roughnessMap) {
    return material;
  }
  if (material.name?.startsWith('Tactical_Glow')) return material;

  material.userData ||= {};
  material.userData.propFinishApplied = true;
  const s = Number.isFinite(strength) ? strength : 1.0;
  const colorGrain = material.map ? 0 : 0.1 * s;

  material.onBeforeCompile = (shader) => {
    // Lite shading (Low preset): the grain averages out to the plain material, so skip it.
    if (isLiteShading()) return;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `
      #include <common>
      varying vec3 vPropObjPos;
    `
      )
      .replace(
        '#include <begin_vertex>',
        `
      #include <begin_vertex>
      vPropObjPos = position;
    `
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `
      #include <common>
      varying vec3 vPropObjPos;
      float propHash(vec3 p) {
        p = fract(p * 0.1031);
        p += dot(p, p.yzx + 33.33);
        return fract((p.x + p.y) * p.z);
      }
      float propNoise(vec3 p) {
        vec3 i = floor(p);
        vec3 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(propHash(i), propHash(i + vec3(1, 0, 0)), f.x),
              mix(propHash(i + vec3(0, 1, 0)), propHash(i + vec3(1, 1, 0)), f.x), f.y),
          mix(mix(propHash(i + vec3(0, 0, 1)), propHash(i + vec3(1, 0, 1)), f.x),
              mix(propHash(i + vec3(0, 1, 1)), propHash(i + vec3(1, 1, 1)), f.x), f.y),
          f.z
        );
      }
    `
      )
      .replace(
        '#include <color_fragment>',
        `
      #include <color_fragment>
      float propGrain = propNoise(vPropObjPos * 7.5) * 0.65 + propNoise(vPropObjPos * 23.0) * 0.35;
      diffuseColor.rgb *= (1.0 + (propGrain - 0.5) * ${colorGrain.toFixed(3)});
    `
      )
      .replace(
        '#include <roughnessmap_fragment>',
        `
      #include <roughnessmap_fragment>
      roughnessFactor = clamp(roughnessFactor + (propGrain - 0.5) * ${(0.28 * s).toFixed(3)}, 0.18, 0.98);
    `
      );
  };

  material.customProgramCacheKey = () => `prop-micro-finish-v2-${s.toFixed(2)}-${colorGrain.toFixed(3)}-${liteShadingKey()}`;
  material.needsUpdate = true;
  return material;
}
