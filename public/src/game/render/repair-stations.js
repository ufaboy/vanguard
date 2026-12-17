/** Two independent telescoping service arms over a drive-through deck. */
import * as THREE from 'three';
import { TILE_SIZE } from '../levels.js';
import { BASE_REPAIR } from '../constants.js';
import { getSharedGltfLoader, resolvePublicUrl } from './gltf-loader.js';
import { markMaterialOwned, disposeOwned } from './dispose.js';

const rigs = new WeakMap();
let loading;
const axis = new THREE.Vector3(1, 0, 0);
const direction = new THREE.Vector3();
const player = new THREE.Vector3();
const clamp = THREE.MathUtils.clamp;
const sides = [-1, 1];

function loadParts(renderer) {
  if (!loading) {
    loading = getSharedGltfLoader(renderer).loadAsync(resolvePublicUrl('models/repair_station.glb')).then(({ scene }) => {
      const parts = {};
      scene.traverse((node) => {
        if (!node.isMesh) return;
        node.geometry.userData.shared = true;
        parts[node.name] = node.geometry;
      });
      return parts;
    });
  }
  return loading;
}

function buildDeck(parts, software) {
  const root = new THREE.Group();
  const steel = markMaterialOwned(software
    ? new THREE.MeshLambertMaterial({ vertexColors: true })
    : new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.32, roughness: 0.64 }));
  function add(name, parent = root, material = steel) {
    const mesh = new THREE.Mesh(parts[name], material);
    mesh.name = name;
    mesh.castShadow = parent !== root && !software;
    mesh.receiveShadow = material === steel && !software;
    parent.add(mesh);
    return mesh;
  }
  add('Deck');
  const lamps = markMaterialOwned(new THREE.MeshBasicMaterial({ color: 0x3bff89 }));
  add('Lights', root, lamps);
  const hatches = [];
  for (const side of sides) {
    for (const half of sides) {
      const lid = add('Hatch');
      lid.position.set(side * 1.66, 0.046, half * 0.19);
      hatches.push(lid);
    }
  }
  return { root, add, lamps, steel, hatches };
}

/** The editor owns the returned group, including its materials. */
export async function createStationPreview(renderer) {
  return buildDeck(await loadParts(renderer), true).root;
}

function makeArm(add, root, side) {
  const group = new THREE.Group();
  group.position.x = side * 1.66;
  root.add(group);
  add('Pivot', group);
  return {
    group, side,
    boom: add('Boom', group), wrist: add('Wrist', group),
    piston: add('Piston', group), tool: add('Tool', group),
    rails: sides.map(() => add('Conveyor', group)),
    rounds: Array.from({ length: 5 }, () => add('Round', group)),
    aim: new THREE.Vector3(), joint: new THREE.Vector3(), tip: new THREE.Vector3(),
    pin: new THREE.Vector3(), contact: new THREE.Vector3(), world: new THREE.Vector3(),
    angle: 0, pulse: 0,
  };
}

function createRig(engine, station, parts) {
  const rig = buildDeck(parts, engine.isSoftwareGl);
  const { root, add } = rig;
  root.position.set(station.x, 0, station.z);
  root.rotation.y = station.vertical ? -Math.PI / 2 : 0;
  rig.wreck = add('Wreck');
  rig.arms = sides.map(side => makeArm(add, root, side));
  rig.time = 0;
  rig.dead = station.hp <= 0;
  rig.bursts = 0;
  rig.smoke = 0;
  engine.scene.add(root);
  return rig;
}

function link(mesh, start, end) {
  mesh.position.copy(start);
  direction.subVectors(end, start);
  mesh.scale.x = direction.length();
  mesh.quaternion.setFromUnitVectors(axis, direction.normalize());
}

const shoulder = new THREE.Vector3(0, 0.3, 0);
const anchor = new THREE.Vector3(0, 0.09, 0);

function feed(arm, time, feeding) {
  const { rails, rounds, joint, tip } = arm;
  for (const mesh of rails) mesh.visible = feeding;
  for (const round of rounds) round.visible = feeding;
  if (!feeding) return;
  // Both sections articulate at the elbow. Spaced brass rounds travel up the open belt.
  link(rails[0], shoulder, joint);
  link(rails[1], joint, tip);
  const span = rails[0].scale.x + rails[1].scale.x;
  for (const rail of rails) rail.position.z -= arm.side * 0.21;
  rounds.forEach((round, i) => {
    let dist = ((i + time * 4) % rounds.length) * span / rounds.length;
    const rail = dist < rails[0].scale.x ? rails[0] : rails[1];
    if (rail === rails[1]) dist -= rails[0].scale.x;
    round.position.copy(rail.position).addScaledVector(direction.copy(axis).applyQuaternion(rail.quaternion), dist);
    round.position.y += 0.02;
    round.quaternion.copy(rail.quaternion);
  });
}

function poseArm(engine, rig, arm, station, dt) {
  const { group, side, boom, wrist, tool, tip, aim, joint, contact, world, pin } = arm;
  const lift = THREE.MathUtils.smoothstep(station.deploy, 0.22, 1);
  group.visible = lift > 0;
  if (!group.visible) return;
  group.position.y = -0.32 * (1 - lift);
  const feeding = station.loading && (!station.repairing || side > 0);
  const welding = station.repairing && !feeding;
  // Move each contact along the near side of the hull, keeping both heads apart.
  if (welding || feeding || station.deploy >= 1) {
    contact.copy(player).sub(group.position);
    contact.x += side * 0.48;
    contact.z += side * 0.26 + (welding ? Math.sin(rig.time * 6) * 0.14 : 0);
    contact.y = feeding ? 0.56 : 0.4;
  } else if (contact.lengthSq() === 0) {
    contact.set(-side, 0.42, 0);
  }
  aim.copy(contact).sub(shoulder);
  aim.y = -0.38;
  aim.normalize();
  tip.copy(contact).addScaledVector(aim, -0.32).multiplyScalar(lift);
  joint.copy(tip).lerp(shoulder, 0.5);
  joint.y = 1.25 + Math.min(0.35, tip.length() * 0.11);
  joint.z += side * (0.21 + 0.19 * Math.exp(-tip.length()));
  joint.multiplyScalar(lift);
  link(boom, shoulder, joint);
  link(wrist, joint, tip);
  pin.copy(shoulder).lerp(joint, 0.71);
  pin.z += side * 0.14;
  link(arm.piston, anchor, pin);
  arm.angle += clamp((feeding ? Math.PI : 0) - arm.angle, -dt * 18, dt * 18);
  tool.position.copy(tip);
  tool.quaternion.setFromUnitVectors(axis, aim);
  tool.rotateZ(arm.angle);
  feed(arm, rig.time, feeding && arm.angle > 2.8);
  arm.pulse -= dt;
  if (welding && arm.pulse <= 0 && arm.angle < 0.2 && station.deploy >= 1) {
    arm.pulse = 0.07 + Math.random() * 0.08;
    group.localToWorld(world.copy(contact));
    const { x, y, z } = world;
    const fx = engine.fx;
    fx.sparks(x, y, z, 0xffa332, 6, { speed: 0.52, up: 0.53 });
    fx.segment(x, y, z, x + 0.05, y + 0.085, z, [0.71, 0.92, 1], 0.14, 0.065);
    for (let i = 0; i < (engine.isSoftwareGl ? 1 : 4); i++) {
      fx.point('glow', {
        x, y, z, vx: Math.random() * 4 - 2, vy: Math.random() * 1.9, vz: Math.random() * 4 - 2,
        gravity: 14, drag: 0.32, floor: 0.05, bounce: 0.46, life: 0.72,
        color: [1, 0.43, 0.055], size: 0.11, size1: 0.044,
      });
    }
    fx.flash(x, y + 0.15, z, 0x91d7ff, 1.6);
    if (Math.random() < 0.32) fx.damageSmoke(x, y, z, false);
  }
}

function destruction(engine, rig, dt) {
  rig.delay -= dt;
  if (rig.bursts && rig.delay <= 0) {
    const side = [0, 1, -1][--rig.bursts];
    const origin = rig.root.localToWorld(new THREE.Vector3(side * 1.48, 0.24, 0));
    engine.fx.explosion(origin.x, origin.y, origin.z, { scale: side ? 0.61 : 0.84 });
    rig.delay = 0.15;
    for (let i = 0; i < 4; i++) {
      const piece = rig.add('Fragment');
      piece.position.set(side * 1.48, 0.24, 0);
      const velocity = new THREE.Vector3(Math.random() * 5 - 2.5, 2 + Math.random() * 3, Math.random() * 5 - 2.5);
      rig.pieces.push({ piece, velocity });
    }
  }
  for (const { piece, velocity } of rig.pieces) {
    if (piece.position.y <= 0.065) continue;
    piece.position.addScaledVector(velocity, dt);
    velocity.y -= 12 * dt;
    piece.rotation.y += dt * 6;
    piece.rotation.z += dt * 11;
    piece.position.y = Math.max(0.065, piece.position.y);
  }
}

function animate(engine, station, rig, dt) {
  const { root, arms, lamps, wreck } = rig;
  rig.time += dt;
  const dead = station.hp <= 0;
  const rebuilding = station.rebuildRemaining > 0;
  const fraction = rebuilding ? 1 - station.rebuildRemaining / BASE_REPAIR.REBUILD_SEC : station.hp / station.maxHp;
  if (dead && !rig.dead) {
    rig.pieces = [];
    rig.bursts = 3;
    rig.delay = 0;
  }
  rig.dead = dead;
  if (rig.pieces) {
    if (dead && !rebuilding) destruction(engine, rig, dt);
    else {
      for (const { piece } of rig.pieces) piece.removeFromParent();
      rig.pieces = null;
    }
  }
  wreck.visible = dead || rebuilding;
  wreck.scale.y = rebuilding ? Math.max(0.01, 1 - fraction) : 1;
  rig.steel.color.setScalar(0.24 + fraction * 0.76);
  const blink = Math.sin(rig.time * 9);
  if (rebuilding) lamps.color.setHex(0x3fcfff).multiplyScalar(0.7 + blink * 0.45);
  else if (dead) lamps.color.setHex(0x161619);
  else if (fraction <= 0.3) lamps.color.setHex(blink > 0 ? 0xff1910 : 0x580000);
  else if (station.deploy > 0) lamps.color.setHex(blink > 0 ? 0xffc500 : 0x885808);
  else lamps.color.setHex(0x3bff89);
  rig.smoke -= dt;
  if ((fraction < 0.65 || station.regenerating || rebuilding) && rig.smoke <= 0) {
    rig.smoke = 0.21 + Math.random() * 0.62;
    const point = root.localToWorld(new THREE.Vector3(Math.random() < 0.5 ? -1.55 : 1.55, 0.15, 0));
    if (station.regenerating || rebuilding) engine.fx.sparks(point.x, point.y, point.z, 0x95e3ff, 3);
    else engine.fx.damageSmoke(point.x, point.y, point.z, false);
    if (fraction < 0.3 || rebuilding) engine.fx.electric(point.x, point.y, point.z, 0x9cdcff, 2, 0.28);
  }
  const open = THREE.MathUtils.smoothstep(station.deploy, 0, 0.3);
  for (const lid of rig.hatches) {
    lid.visible = !dead || rebuilding;
    const half = Math.sign(lid.position.z);
    const angle = open * Math.PI * 0.48;
    lid.rotation.x = half * angle;
    lid.position.z = half * (0.38 - 0.19 * Math.cos(angle));
    lid.position.y = 0.046 + 0.19 * Math.sin(angle);
  }
  if (station.deploy > 0) root.worldToLocal(player.set(engine.playerX, 0, engine.playerZ));
  for (const arm of arms) {
    if (dead || station.deploy <= 0) arm.group.visible = false;
    else poseArm(engine, rig, arm, station, dt);
  }
}

// A tall HQ between the camera and the deck can hide both the tank and its tools.
// Swap only this instance's materials so other structures can keep using the templates.
const cutaways = new WeakMap();
const view = new THREE.Vector3();
function showHeadquarters(engine, obstructing) {
  const previous = cutaways.get(engine);
  if (previous?.building === obstructing) return;
  if (previous) {
    for (const [mesh, material] of previous.originals) mesh.material = material;
    previous.ghost.dispose();
    cutaways.delete(engine);
  }
  if (!obstructing) return;
  const originals = new Map();
  const ghost = new THREE.MeshBasicMaterial({
    color: 0x9bb7bf, transparent: true, opacity: 0.13, depthWrite: false,
  });
  obstructing.traverse(mesh => {
    if (!mesh.isMesh) return;
    originals.set(mesh, mesh.material);
    mesh.material = ghost;
  });
  cutaways.set(engine, { building: obstructing, originals, ghost });
}

function blockingHeadquarters(engine) {
  const station = engine.serviceStation;
  if (!station || !engine.baseAlive || !engine.camera) return;
  const { x, z } = engine.sectorLoader.getCommandBaseCenter();
  const dx = station.x - x, dz = station.z - z;
  if (Math.hypot(dx, dz) > TILE_SIZE * 2) return;
  engine.camera.getWorldDirection(view);
  if (dx * view.x + dz * view.z < TILE_SIZE * 0.15) return;
  for (const { row, col } of engine.getBaseLayout().cells) {
    const building = engine.grid[row]?.[col]?.mesh;
    if (building) return building;
  }
}

export function clearRepairStations(engine) {
  showHeadquarters(engine, undefined);
  const state = rigs.get(engine);
  if (!state) return;
  for (const rig of state.values()) {
    rig.root.removeFromParent();
    disposeOwned(rig.root);
  }
  rigs.delete(engine);
}

export function updateRepairStations(engine, dt) {
  if (!engine.scene || !engine.repairStations?.length) return;
  showHeadquarters(engine, blockingHeadquarters(engine));
  const state = rigs.get(engine);
  if (state) {
    for (const [station, rig] of state) animate(engine, station, rig, dt);
    return;
  }
  const pending = new Map();
  rigs.set(engine, pending);
  loadParts(engine.renderer).then(parts => {
    if (rigs.get(engine) !== pending) return;
    for (const station of engine.repairStations) {
      const rig = createRig(engine, station, parts);
      pending.set(station, rig);
      animate(engine, station, rig, 0);
    }
  }).catch(error => console.error('Could not load repair station', error));
}
