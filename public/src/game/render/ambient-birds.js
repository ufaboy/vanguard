/** Zero-cost ambient circling bird flocks (single InstancedMesh, no shadows). */

import * as THREE from 'three';

const BIRD_COUNT = 12;

function createBirdGeometry() {
  const geo = new THREE.BufferGeometry();
  // Two swept V-wing triangles forming a crisp silhouette from isometric camera
  const positions = new Float32Array([
    0.0, 0.0, 0.12,   -0.28, 0.08, -0.10,   0.0, 0.02, -0.04,
    0.0, 0.0, 0.12,    0.0, 0.02, -0.04,    0.28, 0.08, -0.10,
  ]);
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

/**
 * Creates a lightweight ambient bird flock controller for non-desert arenas.
 * @param {string} theme
 * @returns {{ mesh: THREE.InstancedMesh, update: (elapsed: number) => void, dispose: () => void } | null}
 */
export function createAmbientBirds(theme = 'urban') {
  if (theme === 'desert') return null;

  const geometry = createBirdGeometry();
  const material = new THREE.MeshBasicMaterial({
    color: theme === 'alpine' ? 0x334155 : 0x1e293b,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.InstancedMesh(geometry, material, BIRD_COUNT);
  mesh.castShadow = false;
  mesh.receiveShadow = false;
  mesh.frustumCulled = false;

  const birds = Array.from({ length: BIRD_COUNT }, (_, i) => {
    const flock = i < 6 ? 0 : 1;
    const centerX = flock === 0 ? -12 : 14;
    const centerZ = flock === 0 ? -10 : 12;
    const radius = (flock === 0 ? 15 : 18) + (i % 6) * 1.4;
    const speed = (flock === 0 ? 0.18 : -0.15) * (0.9 + (i % 3) * 0.08);
    const phase = (i % 6) * 0.55 + flock * 2.1;
    const height = (flock === 0 ? 14.5 : 16.5) + (i % 4) * 0.7;
    const flapSpeed = 6.5 + (i % 4) * 0.9;
    return { centerX, centerZ, radius, speed, phase, height, flapSpeed };
  });

  const dummy = new THREE.Object3D();

  const update = (elapsed = 0) => {
    for (let i = 0; i < BIRD_COUNT; i++) {
      const b = birds[i];
      const angle = elapsed * b.speed + b.phase;
      const x = b.centerX + Math.cos(angle) * b.radius;
      const z = b.centerZ + Math.sin(angle) * b.radius;
      const y = b.height + Math.sin(elapsed * 1.2 + b.phase) * 0.45;
      // Tangent heading along circle
      const dirSign = b.speed >= 0 ? 1 : -1;
      const yaw = -angle + (dirSign > 0 ? 0 : Math.PI);
      const wingFlap = 0.55 + 0.55 * Math.sin(elapsed * b.flapSpeed + b.phase * 3.0);

      dummy.position.set(x, y, z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1.0, wingFlap, 1.0);
      dummy.updateMatrix();
      mesh.setMatrixAt(i, dummy.matrix);
    }
    mesh.instanceMatrix.needsUpdate = true;
  };

  update(0);

  const dispose = () => {
    mesh.parent?.remove(mesh);
    geometry.dispose();
    material.dispose();
  };

  return { mesh, update, dispose };
}
