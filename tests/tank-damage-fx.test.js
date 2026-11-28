import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { markMaterialOwned } from '../public/src/game/render/dispose.js';
import { syncTankDamageMaterials } from '../public/src/game/effects/tank-damage-fx.js';

test('syncTankDamageMaterials mutates owned GLB materials in place, keeping fade/stealth refs and shader hooks', () => {
  const compileHook = () => {};
  const cacheKeyHook = () => 'baked-glow|gear';
  const mat = markMaterialOwned(
    new THREE.MeshStandardMaterial({
      color: 0xffffff,
      roughness: 0.4,
      emissive: 0x000000,
      emissiveIntensity: 0,
      transparent: true,
      opacity: 0,
    })
  );
  mat.onBeforeCompile = compileHook;
  mat.customProgramCacheKey = cacheKeyHook;

  const root = new THREE.Group();
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(1, 1, 1), mat);
  root.add(mesh);

  const rig = {
    root,
    fadeMaterials: [mat],
    stealthMaterials: [mat],
  };

  syncTankDamageMaterials(rig, 2);

  assert.equal(mesh.material, mat);
  assert.equal(rig.fadeMaterials[0], mesh.material);
  assert.equal(rig.stealthMaterials[0], mesh.material);
  assert.equal(mesh.material.onBeforeCompile, compileHook);
  assert.equal(mesh.material.customProgramCacheKey, cacheKeyHook);
  assert.ok(mesh.material.color.r < 1.0);

  // Entering LOS updates rig.fadeMaterials[0], which must affect the rendered mesh material.
  rig.fadeMaterials[0].opacity = 1.0;
  rig.fadeMaterials[0].transparent = false;
  assert.equal(mesh.material.opacity, 1.0);
  assert.equal(mesh.material.transparent, false);

  // Repairing back to intact restores base material properties.
  syncTankDamageMaterials(rig, 0);
  assert.equal(mesh.material.color.r, 1.0);
  assert.equal(mesh.material.roughness, 0.4);
  assert.equal(mesh.material.emissiveIntensity, 0);
});

test('syncTankDamageMaterials clones shared unowned materials once per rig and remaps fadeMaterials', () => {
  const compileHook = () => {};
  const cacheKeyHook = () => 'custom-shared';
  const sharedMat = new THREE.MeshStandardMaterial({
    color: 0x80a0c0,
    roughness: 0.35,
    transparent: true,
    opacity: 0,
  });
  sharedMat.onBeforeCompile = compileHook;
  sharedMat.customProgramCacheKey = cacheKeyHook;
  const origR = sharedMat.color.r;

  const root = new THREE.Group();
  const geo = new THREE.BoxGeometry(1, 1, 1);
  const meshA = new THREE.Mesh(geo, sharedMat);
  const meshB = new THREE.Mesh(geo, sharedMat);
  root.add(meshA, meshB);

  const rig = {
    root,
    fadeMaterials: [sharedMat],
  };

  syncTankDamageMaterials(rig, 3);

  assert.notEqual(meshA.material, sharedMat);
  assert.equal(meshA.material, meshB.material);
  assert.equal(rig.fadeMaterials[0], meshA.material);
  assert.equal(sharedMat.color.r, origR);
  assert.equal(meshA.material.onBeforeCompile, compileHook);
  assert.equal(meshA.material.customProgramCacheKey, cacheKeyHook);

  rig.fadeMaterials[0].opacity = 1.0;
  assert.equal(meshA.material.opacity, 1.0);
});
