// Offline key art for the Contracts page: the real Last Cargo mission, staged as a low cinematic shot at dusk.
// The VANGUARD crosses a Speicherstadt canal bridge towards the camera with a real cargo container on its tow
// cable, turret turned back at the garrison tanks chasing it over the far bank.
// Run: node scripts/browser-smoke.mjs contracts-art -> artifacts/contracts-art/canvas.png
import * as THREE from 'three';
import { TankGameEngine } from '/src/game/engine/engineCore.js';

const report = (data) => fetch('/__results', { method: 'POST', body: JSON.stringify(data) });
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const WIDTH = 1920;
const HEIGHT = 1080;
const TILE = 2;
const HALF = 40;
const cellToWorld = (row, col) => ({ x: col * TILE - HALF + 1, z: row * TILE - HALF + 1 });

// Shot layout, in grid cells (row grows south).
const ROUTE = [[10.4, 24.5], [13.0, 24.5], [16.2, 24.5]];
const PURSUERS = [[9.2, 22.6, 'ARMOR'], [8.0, 26.6, 'STANDARD'], [10.2, 28.4, 'STANDARD']];
const CAMERA_CELL = [19.3, 22.6];
const CAMERA_HEIGHT = 2.3;
const LOOK_CELL = [13.4, 25.2];
const LOOK_HEIGHT = 1.0;

let engine = null;
const origStartLoop = TankGameEngine.prototype.startLoop;
TankGameEngine.prototype.startLoop = function startLoop() {
  engine = this;
  return origStartLoop.call(this);
};

/** A dusk sky dome: deep blue overhead fading to a burning orange horizon. */
function skyDome() {
  const material = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    fog: false,
    uniforms: {
      top: { value: new THREE.Color('#0c1236') },
      mid: { value: new THREE.Color('#4b2a5e') },
      horizon: { value: new THREE.Color('#ff9a45') },
      sunDir: { value: new THREE.Vector3(-0.55, 0.06, -0.83).normalize() },
    },
    vertexShader: 'varying vec3 vDir; void main() { vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `uniform vec3 top; uniform vec3 mid; uniform vec3 horizon; uniform vec3 sunDir; varying vec3 vDir;
      void main() {
        float h = clamp(vDir.y, 0.0, 1.0);
        vec3 c = mix(horizon, mid, smoothstep(0.0, 0.16, h));
        c = mix(c, top, smoothstep(0.14, 0.5, h));
        float sun = max(dot(normalize(vDir), sunDir), 0.0);
        c += vec3(1.0, 0.62, 0.3) * (pow(sun, 18.0) * 0.55 + smoothstep(0.9975, 0.999, sun) * 0.9);
        gl_FragColor = vec4(c, 1.0);
      }`,
  });
  const dome = new THREE.Mesh(new THREE.SphereGeometry(300, 32, 16), material);
  dome.renderOrder = -10;
  return dome;
}

try {
  localStorage.clear();
  await import('/src/main.js');
  for (let i = 0; i < 600 && !engine?.contractState; i++) await wait(100);
  if (!engine?.contractState) throw Error('Contract did not start');
  for (let i = 0; i < 100 && engine.enemies.length < 3; i++) await wait(100);
  await wait(1500);

  // Hook container B (north warehouse yard) as known real cargo.
  const state = engine.contractState;
  const cargo = state.containers.find((c) => c.code === 'B') || state.containers[0];
  cargo.isReal = true;
  cargo.intel = 'real';
  cargo.status = 'towed';
  state.towedId = cargo.id;
  state.trail.length = 0;

  // Drive the tank south down the gate street and over the bridge; the director steps the tow every frame.
  const route = ROUTE.map(([r, c]) => cellToWorld(r, c));
  engine.playerX = route[0].x;
  engine.playerZ = route[0].z;
  for (let leg = 1; leg < route.length; leg++) {
    const from = route[leg - 1];
    const to = route[leg];
    const steps = Math.max(1, Math.round(Math.hypot(to.x - from.x, to.z - from.z) / 0.08));
    const angle = Math.atan2(to.x - from.x, to.z - from.z);
    for (let i = 1; i <= steps; i++) {
      engine.playerX = from.x + ((to.x - from.x) * i) / steps;
      engine.playerZ = from.z + ((to.z - from.z) * i) / steps;
      engine.playerHullAngle = angle;
      if (engine.playerHP !== undefined) engine.playerHP = Math.max(engine.playerHP, 999);
      await wait(16);
    }
  }

  // Garrison pursuers on the far bank, aimed at the tank.
  const enemies = engine.enemies.slice(0, PURSUERS.length);
  enemies.forEach((enemy, i) => {
    const p = cellToWorld(PURSUERS[i][0], PURSUERS[i][1]);
    const angle = Math.atan2(engine.playerX - p.x, engine.playerZ - p.z);
    Object.assign(enemy, { x: p.x, z: p.z, vx: 0, vz: 0, hullAngle: angle, hullYaw: angle, turretAngle: angle, turretYaw: angle });
  });
  for (const enemy of engine.enemies.slice(PURSUERS.length)) { enemy.x = 999; enemy.z = 999; }
  for (const enemy of engine.enemies) {
    enemy.fireCooldown = 99;
    for (const turret of enemy.turrets || []) turret.fireCooldown = 99;
  }
  await wait(120);

  // Action beats: the VANGUARD fires back over its rear deck, a pursuer's shell bursts beside the bridge.
  const back = Math.PI; // turret turned north, back over the cargo
  const muzzle = { x: engine.playerX + Math.sin(back) * 2.3, z: engine.playerZ + Math.cos(back) * 2.3 };
  engine.fx.muzzleFlash(muzzle.x, 1.25, muzzle.z, Math.sin(back), Math.cos(back), { scale: 1.6 });
  const lead = enemies[0];
  if (lead) {
    engine.fx.shellTrail(muzzle.x, 1.25, muzzle.z, lead.x, 1.0, lead.z, 0xffc070, 0.16, 0.6);
    engine.fx.explosion(lead.x + 0.3, 0.8, lead.z + 0.4, { scale: 1.2 });
  }
  const burst = cellToWorld(11.6, 21.4);
  engine.fx.explosion(burst.x, 0.3, burst.z, { scale: 1.5 });
  if (lead) engine.fx.oilFire(lead.x - 0.6, lead.z - 1.2, 1.4);
  for (let i = 0; i < 6; i++) {
    engine.fx.damageSmoke(burst.x + (i % 3) * 0.4, 0.6 + i * 0.5, burst.z - (i % 2) * 0.5);
    engine.fx.damageSmoke(lead?.x ?? burst.x, 0.8 + i * 0.4, (lead?.z ?? burst.z) + 0.3);
  }
  await wait(200);
  for (const shot of engine.projectiles) if (shot.mesh) shot.mesh.visible = false;

  const renderer = engine.renderer;
  renderer.setPixelRatio(1);
  renderer.setSize(WIDTH, HEIGHT, false);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;

  // Dusk grade: warm low key light from the west, cool fill, hazy orange fog towards the horizon.
  const scene = engine.scene;
  scene.traverse((node) => { if (node.isSprite) node.visible = false; });
  scene.traverse((node) => {
    if (node.isDirectionalLight) { node.color.set('#ffb070'); node.intensity *= 1.1; }
    if (node.isHemisphereLight) { node.color.set('#7c88c0'); node.groundColor.set('#2a1f2a'); node.intensity *= 0.75; }
    if (node.isAmbientLight) node.intensity *= 0.6;
  });
  scene.background = null;
  scene.fog = new THREE.Fog('#7a4a52', 26, 95);
  // Calm the canals (no mirror glare at a grazing angle) and drop the backdrop mountains so the sky reads.
  const box = new THREE.Box3();
  const hide = [];
  scene.traverse((node) => {
    if (!node.isMesh) return;
    const mat = node.material;
    if (mat && !Array.isArray(mat) && mat.clearcoat > 0.5) {
      mat.roughness = 0.5;
      mat.clearcoat = 0.2;
      mat.color?.set('#5d6c88');
      mat.envMapIntensity = 0.25;
    }
    box.setFromObject(node);
    const c = box.getCenter(new THREE.Vector3());
    if (node.name === 'WeatheredRidges' || Math.abs(c.x) > 46 || Math.abs(c.z) > 46) hide.push(node);
  });
  for (const node of hide) node.visible = false;
  scene.add(skyDome());
  const rim = new THREE.DirectionalLight('#ff8a3d', 2.2);
  rim.position.set(engine.playerX - 6, 6, engine.playerZ - 30);
  scene.add(rim);
  for (const [dx, dz] of [[-1.7, -4.2], [1.7, -4.2], [-1.7, -0.4], [1.7, -0.4]]) {
    const lamp = new THREE.PointLight('#ffb35c', 10, 7, 2);
    lamp.position.set(engine.playerX + dx, 2.2, engine.playerZ + dz);
    scene.add(lamp);
  }
  const glow = new THREE.PointLight('#ff6a19', 22, 12, 2);
  glow.position.set(burst.x, 1.2, burst.z);
  scene.add(glow);
  if (engine.playerRig?.turret) engine.playerRig.turret.rotation.y = back;

  const cam = cellToWorld(...CAMERA_CELL);
  const look = cellToWorld(...LOOK_CELL);
  const camera = new THREE.PerspectiveCamera(34, WIDTH / HEIGHT, 0.3, 600);
  camera.position.set(cam.x, CAMERA_HEIGHT, cam.z);
  camera.lookAt(new THREE.Vector3(look.x, LOOK_HEIGHT, look.z));
  renderer.render(scene, camera);
  await fetch('/__screenshot', { method: 'POST', body: JSON.stringify({ image: renderer.domElement.toDataURL('image/png') }) });
  await report({ ok: true, enemies: engine.enemies.length, player: { x: engine.playerX, z: engine.playerZ } });
} catch (error) {
  await report({ error: error.stack || String(error) });
}
