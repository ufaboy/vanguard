import * as THREE from 'three';
import { t } from '../../i18n/index.js';
import { MISSILE } from '../constants.js';
import { DRONE_CONFIGS } from '../vehicles/drones.js';
import { TRAIN_FACTIONS } from '../vehicles/trains.js';
import { gap, localPoint } from './ship-movement.js';

const POST_IMPACT_HOLD_SEC = 1.0;
const PIP_LOOK_DAMP = MISSILE.PIP_LOOK_DAMP || 24;
const PIP_POS_DAMP = 14;
// The feed redraws the scene every Nth frame at a fraction of its on-screen resolution; the
// frames between show the last copy, upscaled.
const PIP_REDRAW_INTERVAL = 2;
const PIP_RESOLUTION_SCALE = 0.5;

/** Returns true only on desktop viewports (pointer: fine + hover + width >= 1024px). */
export function isDesktopPipViewport() {
  if (typeof window === 'undefined') return false;
  if (window.innerWidth < 1024) return false;
  return Boolean(window.matchMedia?.('(hover: hover) and (pointer: fine)')?.matches);
}

function getBomberPriorityMission(engine) {
  const missions = engine.airSupportMissions || [];
  let bomb = null;
  let mine = null;
  let flyby = null;
  let hasPendingDrop = false;

  for (const m of missions) {
    if (!m) continue;
    if (m.kind === 'AIR_ORDNANCE' && m.ordnanceType === 'BOMB') {
      if (m.isPipTracked && m.spawned && m.curY != null && !bomb) bomb = m;
      else if (!m.spawned) hasPendingDrop = true;
    } else if (m.kind === 'AIR_MINE') {
      if (m.isPipTracked && (m.delay ?? 0) <= 0 && m.curY != null && !mine) mine = m;
      else if ((m.delay ?? 0) > 0) hasPendingDrop = true;
    } else if (m.kind === 'BOMBER_FLYBY' && !m.isAirDrop && !flyby) {
      flyby = m;
    }
  }

  if (bomb) {
    return {
      channel: 'bomber',
      subkind: 'bomb',
      priority: 3,
      key: bomb,
      entity: bomb,
      explosive: true,
      hideMesh: null,
      title: t('FPV DISPLAY'),
      badge: t('BOMBER · RELEASED'),
    };
  }
  if (mine) {
    return {
      channel: 'bomber',
      subkind: 'mine',
      priority: 3,
      key: mine,
      entity: mine,
      explosive: true,
      holdBadge: t('BOMBER · RELEASED'),
      hideMesh: null,
      title: t('FPV DISPLAY'),
      badge: t('BOMBER · RELEASED'),
    };
  }
  if (flyby && hasPendingDrop) {
    return {
      channel: 'bomber',
      subkind: 'flyby',
      priority: 3,
      key: flyby,
      entity: flyby,
      explosive: false,
      hideMesh: null,
      title: t('FPV DISPLAY'),
      badge: t('BOMBER · APPROACH'),
    };
  }
  return null;
}

/**
 * Coordinates the desktop-only Tactical PiP Monitor across ATGM, Thermobaric Missile,
 * Bomber/Air Drop, AC-130 Gunship, and Recon Drone feeds with priority conflict resolution.
 */
export class TacticalPipController {
  constructor(engine) {
    this.engine = engine;
    this._hudEl = null;
    this._viewportEl = null;
    this._targetsEl = null;
    this._titleEl = null;
    this._badgeEl = null;
    this._batteryFillEl = null;
    this._targetMarkerPool = [];
    this._projVec = new THREE.Vector3();
    this._lastKey = null;
    this._lastChannel = null;
    this._lastLook = null;
    this._lastCamPos = null;
    this._lastExplosiveSnapshot = null;
    this._holdState = null;
    this._terminalAnchor = null;
    this._lastBomberVel = null;
    this._sizeVec = new THREE.Vector2();
    this._copyPos = new THREE.Vector2();
    this._feedTexture = null;
    this._blitScene = null;
    this._blitCamera = null;
    this._blitMaterial = null;
    this._frameCounter = 0;
    this._drawnKey = null;
    this._hiddenSource = null;
    this._hiddenCount = -1;
    this._hiddenObjects = [];
  }

  /** Resolves the highest-priority live feed (without hold fallback). */
  resolveLiveFeed() {
    const { engine } = this;
    const missile = engine.getActivePlayerAtgm?.();
    if (missile) {
      const jammed = Boolean(missile.jammedTarget || missile.guidanceLost);
      return {
        channel: 'atgm',
        subkind: 'atgm',
        priority: 1,
        key: missile,
        entity: missile,
        explosive: true,
        hideMesh: missile.mesh || null,
        title: t('FPV DISPLAY'),
        badge: jammed ? t('ATGM · ECM JAMMED') : t('ATGM · LIVE'),
        jammed,
      };
    }

    const missions = engine.airSupportMissions || [];
    for (const m of missions) {
      if (m?.kind === 'AIR_ORDNANCE' && m.ordnanceType === 'THERMO' && m.spawned && m.curY != null) {
        return {
          channel: 'thermo',
          subkind: 'thermo',
          priority: 2,
          key: m,
          entity: m,
          explosive: true,
          hideMesh: m.mesh || null,
          title: t('FPV DISPLAY'),
          badge: t('THERMO · INBOUND'),
        };
      }
    }

    const bomberFeed = getBomberPriorityMission(engine);
    if (bomberFeed) return bomberFeed;

    for (const m of missions) {
      if (m?.kind === 'ALLIED_HELI' && (m.phase === 'approach' || m.phase === 'patrol' || m.phase === 'crashing')) {
        const remSec = Math.max(1, Math.ceil((m.duration || 0) - (m.elapsed || 0)));
        const badge =
          m.phase === 'crashing'
            ? t('HELI · MAYDAY')
            : m.ecmJammed
            ? t('HELI · ECM JAMMED')
            : m.phase === 'approach'
            ? t('HELI · APPROACH')
            : m.currentTarget
            ? t('HELI · ENGAGING')
            : t('HELI · PATROL {sec}s', { sec: remSec });
        return {
          channel: 'heli',
          subkind: 'heli',
          priority: 4,
          key: m,
          entity: m,
          explosive: m.phase === 'crashing',
          holdBadge: t('HELI · DOWN'),
          hideMesh: m.mesh || null,
          title: t('FPV DISPLAY'),
          badge,
          jammed: Boolean(m.ecmJammed || m.phase === 'crashing'),
        };
      }
    }

    for (const m of missions) {
      if (m?.kind === 'AC130' && (m.phase === 'approach' || m.phase === 'orbit')) {
        const remSec = Math.max(1, Math.ceil((m.duration || 0) - (m.elapsed || 0)));
        return {
          channel: 'ac130',
          subkind: 'ac130',
          priority: 4,
          key: m,
          entity: m,
          explosive: false,
          hideMesh: m.mesh || null,
          title: t('FPV DISPLAY'),
          badge: m.phase === 'orbit' ? t('AC-130 · ORBIT {sec}s', { sec: remSec }) : t('AC-130 · APPROACH'),
        };
      }
    }

    const drone = engine.reconDroneMission;
    if (drone && (drone.phase === 'approach' || drone.phase === 'orbit')) {
      const remSec = Math.max(1, Math.ceil((drone.duration || 0) - (drone.timer || 0)));
      return {
        channel: 'recon',
        subkind: 'recon',
        priority: 5,
        key: drone,
        entity: drone,
        explosive: false,
        hideMesh: drone.mesh || null,
        title: t('FPV DISPLAY'),
        badge: drone.phase === 'orbit' ? t('RECON · SCAN {sec}s', { sec: remSec }) : t('RECON · EN ROUTE'),
      };
    }

    return null;
  }

  hasActiveFeed() {
    return Boolean(this.resolveLiveFeed() || (this._holdState && this._holdState.timer > 0));
  }

  reset() {
    this._lastKey = null;
    this._lastChannel = null;
    this._lastLook = null;
    this._lastCamPos = null;
    this._lastExplosiveSnapshot = null;
    this._holdState = null;
    this._terminalAnchor = null;
    this._lastBomberVel = null;
    this._drawnKey = null;
    this._hiddenSource = null;
    this._hiddenCount = -1;
    this._hiddenObjects = [];
    this.clearTargetMarkers();
  }

  clearTargetMarkers() {
    for (const el of this._targetMarkerPool) {
      if (el) el.style.display = 'none';
    }
  }

  getOrCreateTargetMarker(index) {
    let el = this._targetMarkerPool[index];
    if (el) return el;
    el = document.createElement('div');
    el.className = 'atgm-pip-target';
    for (const cls of ['tl', 'tr', 'bl', 'br']) {
      const corner = document.createElement('span');
      corner.className = cls;
      el.appendChild(corner);
    }
    this._targetsEl.appendChild(el);
    this._targetMarkerPool[index] = el;
    return el;
  }

  collectZoneTargets(zoneX, zoneZ, radius, locked = null) {
    const { engine } = this;
    const targets = [];
    let matchedLocked = false;

    const isSameLocked = (kind, ref) => {
      if (!locked || locked.kind !== kind) return false;
      if (kind === 'enemy' || kind === 'turret') return locked.ref === ref;
      if (kind === 'trainUnit') return locked.ref?.unit === ref;
      if (kind === 'ship') {
        return locked.ref?.part
          ? locked.ref.part === ref.part
          : locked.ref?.ship === ref.ship && !ref.part;
      }
      return false;
    };

    for (const e of engine.enemies || []) {
      if (!e || e.hp <= 0) continue;
      if (engine.isEnemyVisibleToPlayer && !engine.isEnemyVisibleToPlayer(e)) continue;
      if (Math.hypot(e.x - zoneX, e.z - zoneZ) > radius) continue;
      const isLocked = isSameLocked('enemy', e);
      if (isLocked) matchedLocked = true;
      targets.push({ x: e.x, y: 0.8, z: e.z, locked: isLocked });
    }

    for (const train of engine.trainController?.trains || []) {
      if (!train || train.offscreen || train.inTunnel || train.destroyed || train.faction !== TRAIN_FACTIONS.ENEMY) {
        continue;
      }
      for (const unit of train.units || []) {
        if (!unit?.alive) continue;
        if (Math.hypot(unit.x - zoneX, unit.z - zoneZ) > radius + (unit.cfg?.hitRadius ?? 0)) continue;
        const isLocked = isSameLocked('trainUnit', unit);
        if (isLocked) matchedLocked = true;
        targets.push({ x: unit.x, y: 0.9, z: unit.z, locked: isLocked });
      }
    }

    for (const ship of engine.ships || []) {
      if (!ship || !ship.inside || ship.hp <= 0 || ship.faction !== 'ENEMY') continue;
      if (gap(ship, zoneX, zoneZ) > radius) continue;
      let addedPart = false;
      for (const part of Object.values(ship.turrets || {})) {
        if (!part || part.hp <= 0) continue;
        if (Math.hypot(part.x - zoneX, part.z - zoneZ) > radius + (part.radius ?? 0)) continue;
        addedPart = true;
        const isLocked = isSameLocked('ship', { ship, part });
        if (isLocked) matchedLocked = true;
        targets.push({ x: part.x, y: 1.2, z: part.z, locked: isLocked });
      }
      if (!addedPart) {
        const dx = zoneX - ship.x;
        const dz = zoneZ - ship.z;
        const c = Math.cos(ship.yaw);
        const s = Math.sin(ship.yaw);
        const lx = Math.max(-ship.halfWidth * 0.7, Math.min(ship.halfWidth * 0.7, dx * c - dz * s));
        const lz = Math.max(-ship.halfLength * 0.85, Math.min(ship.halfLength * 0.85, dx * s + dz * c));
        const aim = localPoint(ship, lx, lz);
        const isLocked = isSameLocked('ship', { ship, part: null });
        if (isLocked) matchedLocked = true;
        targets.push({ x: aim.x, y: 1.0, z: aim.z, locked: isLocked });
      }
    }

    for (const turret of engine.defenseTurrets || []) {
      if (!turret?.alive) continue;
      if (Math.hypot(turret.x - zoneX, turret.z - zoneZ) > radius) continue;
      const isLocked = isSameLocked('turret', turret);
      if (isLocked) matchedLocked = true;
      targets.push({ x: turret.x, y: 0.8, z: turret.z, locked: isLocked });
    }

    if (locked && !matchedLocked) {
      targets.push({
        x: locked.x,
        y: locked.kind === 'tile' || locked.kind === 'mine' ? 0.45 : 0.9,
        z: locked.z,
        locked: true,
      });
    }

    return targets;
  }

  updateTargetMarkers(activeFeed, rect) {
    if (!this._targetsEl?.isConnected && this._hudEl) {
      this._targetsEl = this._hudEl.querySelector('.atgm-pip-targets') || null;
    }
    const ch = activeFeed?.channel;
    if (!this._targetsEl || (ch !== 'ac130' && ch !== 'recon') || activeFeed?.isHold || !activeFeed?.entity) {
      this.clearTargetMarkers();
      return;
    }

    const e = activeFeed.entity;
    const targets =
      ch === 'ac130'
        ? this.collectZoneTargets(e.x, e.z, e.radius, e.lockedTarget || null)
        : this.collectZoneTargets(
            e.x,
            e.z,
            e.revealRadius ?? (DRONE_CONFIGS.RECON_DRONE.revealRadiusCells ?? 6) * 2,
            null
          );
    const cam = this.engine.pipCamera;
    let used = 0;

    for (const tgt of targets) {
      const v = this._projVec.set(tgt.x, tgt.y, tgt.z).project(cam);
      if (v.z < -1 || v.z > 1 || Math.abs(v.x) > 0.96 || Math.abs(v.y) > 0.96) continue;
      const px = (v.x * 0.5 + 0.5) * rect.width;
      const py = (-v.y * 0.5 + 0.5) * rect.height;
      const el = this.getOrCreateTargetMarker(used++);
      el.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0)`;
      el.classList.toggle('is-locked', Boolean(tgt.locked));
      el.style.display = 'block';
    }

    for (let i = used; i < this._targetMarkerPool.length; i++) {
      this._targetMarkerPool[i].style.display = 'none';
    }
  }

  hide() {
    if (!this._hudEl?.isConnected && typeof document !== 'undefined') {
      this._hudEl = document.getElementById('atgm-pip-hud');
      this._viewportEl = this._hudEl?.querySelector('.atgm-pip-viewport') || null;
      this._targetsEl = this._hudEl?.querySelector('.atgm-pip-targets') || null;
      this._titleEl = this._hudEl?.querySelector('.atgm-pip-title-text') || null;
      this._badgeEl = this._hudEl?.querySelector('.atgm-pip-badge') || null;
      this._batteryFillEl = this._hudEl?.querySelector('[data-pip-battery-fill]') || null;
    }
    if (this._hudEl) {
      this._hudEl.classList.add('hidden');
      this._hudEl.classList.remove('is-jammed');
    }
    this._drawnKey = null;
    this.clearTargetMarkers();
  }

  /** Map objects flagged `userData.pipHidden` (cheap-to-skip ground detail), refreshed when the map changes. */
  getPipHiddenObjects() {
    const group = this.engine.mapGroup;
    if (!group) return this._hiddenObjects;
    if (group !== this._hiddenSource || group.children.length !== this._hiddenCount) {
      this._hiddenSource = group;
      this._hiddenCount = group.children.length;
      this._hiddenObjects = group.children.filter((child) => child.userData?.pipHidden);
    }
    return this._hiddenObjects;
  }

  /** The feed copy texture, recreated when the copied region changes size. */
  ensureFeedTexture(width, height) {
    const tex = this._feedTexture;
    if (tex && tex.image.width === width && tex.image.height === height) return tex;
    tex?.dispose();
    // Holds display-ready pixels as copied (a plain RGBA8 texture: WebGL2 cannot copy the
    // canvas into an sRGB one), shown again unconverted by the blit shader.
    const next = new THREE.FramebufferTexture(width, height);
    next.minFilter = THREE.LinearFilter;
    next.magFilter = THREE.LinearFilter;
    this._feedTexture = next;
    this._drawnKey = null;
    if (this._blitMaterial) this._blitMaterial.uniforms.map.value = next;
    return next;
  }

  /** Draws the feed copy over the PiP viewport with a screen-filling quad. */
  blitFeed(texture) {
    if (!this._blitScene) {
      this._blitMaterial = new THREE.ShaderMaterial({
        uniforms: { map: { value: texture } },
        vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }',
        fragmentShader: 'uniform sampler2D map; varying vec2 vUv; void main() { gl_FragColor = texture2D(map, vUv); }',
        depthTest: false,
        depthWrite: false,
      });
      const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2), this._blitMaterial);
      quad.frustumCulled = false;
      this._blitScene = new THREE.Scene();
      this._blitScene.add(quad);
      this._blitCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    }
    this.engine.renderer.render(this._blitScene, this._blitCamera);
  }

  /** Renders the scene from the PiP camera into the lower-left part of the viewport. */
  drawFeedScene(activeFeed, x, y, width, height) {
    const { engine } = this;
    const { renderer } = engine;
    const hideMesh =
      this._terminalAnchor?.key && this._terminalAnchor.key === activeFeed.key && this._terminalAnchor.showMesh !== false
        ? null
        : activeFeed.hideMesh;
    const hidden = [];
    if (hideMesh?.visible) hidden.push(hideMesh);
    for (const obj of this.getPipHiddenObjects()) {
      if (obj.visible) hidden.push(obj);
    }
    for (const obj of hidden) obj.visible = false;
    // The main view rendered the same scene just before this call, so the shadow maps are
    // current: skip the second shadow pass.
    const shadowMap = renderer.shadowMap;
    const prevShadowAutoUpdate = shadowMap.autoUpdate;
    shadowMap.autoUpdate = false;
    try {
      renderer.setViewport(x, y, width, height);
      renderer.setScissor(x, y, width, height);
      renderer.render(engine.scene, engine.pipCamera);
    } finally {
      shadowMap.autoUpdate = prevShadowAutoUpdate;
      for (const obj of hidden) obj.visible = true;
    }
  }

  computeFeedPose(feed, dt = 0) {
    const { engine } = this;
    const e = feed.entity;

    if (feed.channel === 'atgm') {
      const yaw =
        e.yaw ??
        (Math.hypot(e.vx || 0, e.vz || 0) > 0.001
          ? Math.atan2(e.vx, e.vz)
          : e.mesh?.rotation?.y || 0);
      const dirX = Math.sin(yaw);
      const dirZ = Math.cos(yaw);
      const flightY = e.flightY ?? 0.9;
      const pitch = THREE.MathUtils.clamp(e.pitch ?? 0, -1.38, 1.32);
      const cosP = Math.cos(pitch);
      const sinP = Math.sin(pitch);

      const camX = e.x + dirX * cosP * MISSILE.PIP_NOSE_OFFSET;
      const camY = Math.max(0.35, flightY - sinP * MISSILE.PIP_NOSE_OFFSET);
      const camZ = e.z + dirZ * cosP * MISSILE.PIP_NOSE_OFFSET;

      const tgt = e.targetHelicopter || e.targetEnemy || e.jammedTarget || e.lastKnownTarget;
      const distToTarget = tgt ? Math.hypot(tgt.x - e.x, tgt.z - e.z) : Infinity;
      const isBraking =
        Boolean(e._inTerminalDive) ||
        (Boolean(e.jammedTarget || e.guidanceLost) && flightY <= 3.5) ||
        (!e.targetHelicopter && distToTarget <= 7.5);

      if (isBraking) {
        if (this._terminalAnchor?.key !== e) {
          const base = this._lastCamPos || { x: camX, y: camY, z: camZ };
          const hSpd = e.speed * 0.6;
          this._terminalAnchor = {
            key: e,
            pos: { x: base.x, y: Math.max(3.2, base.y), z: base.z },
            vel: {
              x: Math.abs(e.vx || 0) > 0.2 ? e.vx : dirX * hSpd,
              y: (e.vy || 0) * 0.35,
              z: Math.abs(e.vz || 0) > 0.2 ? e.vz : dirZ * hSpd,
            },
            brakeRate: 5.0,
            showMesh: false,
          };
        } else if (dt > 0) {
          const a = this._terminalAnchor;
          a.pos.x += a.vel.x * dt;
          a.pos.y = Math.max(3.2, a.pos.y + a.vel.y * dt);
          a.pos.z += a.vel.z * dt;
          const decay = Math.exp(-a.brakeRate * dt);
          a.vel.x *= decay;
          a.vel.y *= decay;
          a.vel.z *= decay;
        }
        const a = this._terminalAnchor;
        const sep = Math.hypot(e.x - a.pos.x, flightY - a.pos.y, e.z - a.pos.z);
        a.showMesh = sep >= 0.9;
        const mY = Math.max(0.6, flightY);
        const lookX = tgt ? tgt.x * 0.6 + e.x * 0.4 : e.x;
        const lookY = tgt ? 0.85 * 0.6 + mY * 0.4 : mY;
        const lookZ = tgt ? tgt.z * 0.6 + e.z * 0.4 : e.z;
        return {
          camX: a.pos.x,
          camY: a.pos.y,
          camZ: a.pos.z,
          lookX,
          lookY,
          lookZ,
          instantPos: true,
          lookDamp: 6.0,
          impactCam: { ...a.pos },
          impactLook: tgt ? { x: tgt.x, y: 0.85, z: tgt.z } : { x: e.x, y: 0.85, z: e.z },
        };
      }

      const lookDist = MISSILE.FPV_LOOK_AHEAD;
      let lookX = camX + dirX * cosP * lookDist;
      let lookY = Math.max(0.15, camY - sinP * lookDist);
      let lookZ = camZ + dirZ * cosP * lookDist;
      if ((e.age || 0) >= 0.5 && tgt && !e.targetHelicopter && distToTarget < 14) {
        const blend = THREE.MathUtils.clamp((14 - distToTarget) / 6.5, 0, 1) * 0.3;
        lookX = THREE.MathUtils.lerp(lookX, tgt.x, blend);
        lookY = THREE.MathUtils.lerp(lookY, 0.85, blend);
        lookZ = THREE.MathUtils.lerp(lookZ, tgt.z, blend);
      }
      return {
        camX,
        camY,
        camZ,
        lookX,
        lookY,
        lookZ,
        instantPos: true,
        impactCam: { x: e.x - dirX * 4.2, y: Math.max(3.2, flightY + 1.8), z: e.z - dirZ * 4.2 },
        impactLook: { x: e.x, y: 0.85, z: e.z },
      };
    }

    if (feed.channel === 'thermo') {
      const dx = e.targetX - e.curX;
      const dy = 0.5 - e.curY;
      const dz = e.targetZ - e.curZ;
      const len = Math.hypot(dx, dy, dz) || 1;
      const hLen = Math.hypot(dx, dz) || 1;
      const hx = dx / hLen;
      const hz = dz / hLen;
      const pitch = e.pitch ?? 0;
      const cosP = Math.cos(pitch);
      const sinP = Math.sin(pitch);
      const camX = e.curX + hx * cosP * 0.6;
      const camY = Math.max(0.5, e.curY - sinP * 0.6);
      const camZ = e.curZ + hz * cosP * 0.6;

      if (len <= 11.5 || e.curY <= 7.5) {
        if (this._terminalAnchor?.key !== e) {
          const base = this._lastCamPos || { x: camX, y: camY, z: camZ };
          const dur = Math.max(0.5, e.maxTimer || 1.6);
          this._terminalAnchor = {
            key: e,
            pos: { x: base.x, y: Math.max(4.5, base.y), z: base.z },
            vel: {
              x: (e.targetX - e.startX) / dur,
              y: ((0.35 - e.startY) / dur) * 0.25,
              z: (e.targetZ - e.startZ) / dur,
            },
            brakeRate: 4.2,
            showMesh: false,
          };
        } else if (dt > 0) {
          const a = this._terminalAnchor;
          a.pos.x += a.vel.x * dt;
          a.pos.y = Math.max(4.5, a.pos.y + a.vel.y * dt);
          a.pos.z += a.vel.z * dt;
          const decay = Math.exp(-a.brakeRate * dt);
          a.vel.x *= decay;
          a.vel.y *= decay;
          a.vel.z *= decay;
        }
        const a = this._terminalAnchor;
        const sep = Math.hypot(e.curX - a.pos.x, e.curY - a.pos.y, e.curZ - a.pos.z);
        a.showMesh = sep >= 1.0;
        const mY = Math.max(0.5, e.curY);
        return {
          camX: a.pos.x,
          camY: a.pos.y,
          camZ: a.pos.z,
          lookX: e.targetX * 0.65 + e.curX * 0.35,
          lookY: 0.8 * 0.65 + mY * 0.35,
          lookZ: e.targetZ * 0.65 + e.curZ * 0.35,
          instantPos: true,
          lookDamp: 6.0,
          impactCam: { ...a.pos },
          impactLook: { x: e.targetX, y: 0.8, z: e.targetZ },
        };
      }

      const lookDist = MISSILE.FPV_LOOK_AHEAD;
      let lookX = camX + hx * cosP * lookDist;
      let lookY = Math.max(0.15, camY - sinP * lookDist);
      let lookZ = camZ + hz * cosP * lookDist;
      const diveBlend = THREE.MathUtils.clamp(e.diveProgress ?? 0, 0, 1);
      if (diveBlend > 0) {
        lookX = THREE.MathUtils.lerp(lookX, e.targetX, diveBlend * 0.75);
        lookY = THREE.MathUtils.lerp(lookY, 0.8, diveBlend * 0.75);
        lookZ = THREE.MathUtils.lerp(lookZ, e.targetZ, diveBlend * 0.75);
      }
      return {
        camX,
        camY,
        camZ,
        lookX,
        lookY,
        lookZ,
        instantPos: true,
        impactCam: {
          x: e.targetX - hx * 6.5,
          y: 4.5,
          z: e.targetZ - hz * 6.5,
        },
        impactLook: { x: e.targetX, y: 0.8, z: e.targetZ },
      };
    }

    if (feed.channel === 'bomber') {
      if (feed.subkind === 'flyby') {
        this._lastBomberVel = { x: e.vx || 0, z: e.vz || 0 };
        const speed = Math.hypot(e.vx || 0, e.vz || 0) || 1;
        const dx = (e.vx || 0) / speed;
        const dz = (e.vz || 0) / speed;
        const lookX = e.targetX ?? e.x + dx * 12;
        const lookZ = e.targetZ ?? e.z + dz * 12;
        return {
          camX: e.x - dx * 7.5,
          camY: Math.max(4.0, (e.y || 18) - 2.2),
          camZ: e.z - dz * 7.5,
          lookX,
          lookY: 0.8,
          lookZ,
          instantPos: false,
          posDamp: 6.0,
          lookDamp: 6.0,
        };
      }
      const dx = e.targetX - e.startX;
      const dz = e.targetZ - e.startZ;
      const hLen = Math.hypot(dx, dz) || 1;
      const ux = dx / hLen;
      const uz = dz / hLen;
      const isMine = feed.subkind === 'mine';
      const fx = isMine ? (e.zoneX ?? e.targetX) : e.targetX;
      const fz = isMine ? (e.zoneZ ?? e.targetZ) : e.targetZ;
      const lookY = isMine ? 0.4 : 0.6;
      if (this._terminalAnchor?.key !== e) {
        const startPos = this._lastCamPos
          ? { ...this._lastCamPos }
          : { x: fx - ux * 13, y: 15.0, z: fz - uz * 13 };
        this._terminalAnchor = {
          key: e,
          pos: startPos,
          vel: {
            x: (this._lastBomberVel?.x ?? ux * 12) * 0.55,
            y: 0,
            z: (this._lastBomberVel?.z ?? uz * 12) * 0.55,
          },
          brakeRate: 4.5,
          showMesh: true,
        };
      } else if (dt > 0) {
        const a = this._terminalAnchor;
        a.pos.x += a.vel.x * dt;
        a.pos.z += a.vel.z * dt;
        const decay = Math.exp(-a.brakeRate * dt);
        a.vel.x *= decay;
        a.vel.z *= decay;
      }
      const a = this._terminalAnchor;
      return {
        camX: a.pos.x,
        camY: a.pos.y,
        camZ: a.pos.z,
        lookX: fx,
        lookY,
        lookZ: fz,
        instantPos: true,
        lookDamp: 4.5,
        impactCam: { ...a.pos },
        impactLook: { x: fx, y: lookY, z: fz },
      };
    }

    if (feed.channel === 'heli') {
      const yaw = e.yaw || 0;
      const fwdX = Math.sin(yaw);
      const fwdZ = Math.cos(yaw);
      const camX = e.x + fwdX * 1.1;
      const camY = Math.max(1.2, (e.y || 6) - 0.55);
      const camZ = e.z + fwdZ * 1.1;
      if (e.phase === 'crashing') {
        const lookX = e.x + fwdX * 6.0;
        const lookZ = e.z + fwdZ * 6.0;
        return {
          camX,
          camY,
          camZ,
          lookX,
          lookY: 0.4,
          lookZ,
          instantPos: true,
          lookDamp: 8.0,
          impactCam: { x: e.x - fwdX * 5.0, y: 4.0, z: e.z - fwdZ * 5.0 },
          impactLook: { x: e.x, y: 0.5, z: e.z },
        };
      }
      return {
        camX,
        camY,
        camZ,
        lookX: e.x + fwdX * 10.5,
        lookY: 0.7,
        lookZ: e.z + fwdZ * 10.5,
        instantPos: false,
        posDamp: 12,
        lookDamp: 6.0,
      };
    }

    if (feed.channel === 'ac130') {
      const gx = e.gunshipX ?? e.x;
      const gz = e.gunshipZ ?? e.z;
      const alt = e.altitude ?? 15;
      const rx = e.x - gx;
      const rz = e.z - gz;
      const rLen = Math.hypot(rx, rz) || 1;
      const sideX = rx / rLen;
      const sideZ = rz / rLen;
      const recoil = e.recoil || 0;
      const lookX = e.aimX ?? e.x;
      const lookZ = e.aimZ ?? e.z;
      return {
        camX: gx + sideX * (1.4 - recoil * 0.16),
        camY: Math.max(3.0, alt - 0.9 + recoil * 0.08),
        camZ: gz + sideZ * (1.4 - recoil * 0.16),
        lookX,
        lookY: 0.6,
        lookZ,
        instantPos: true,
        lookDamp: 12,
      };
    }

    // Recon drone gimbal camera — steady look at target zone center
    return {
      camX: e.x,
      camY: Math.max(1.2, (e.y || 11) - 0.65),
      camZ: e.z,
      lookX: e.targetX,
      lookY: 0.6,
      lookZ: e.targetZ,
      instantPos: true,
    };
  }

  update(dt) {
    const { engine } = this;
    if (!engine.pipCamera || !isDesktopPipViewport() || !engine.missileFpvEnabled) {
      this._lastKey = null;
      this._lastChannel = null;
      this._lastLook = null;
      this._lastCamPos = null;
      this._holdState = null;
      this._terminalAnchor = null;
      return;
    }

    const liveFeed = this.resolveLiveFeed();
    if (this._holdState) {
      if (liveFeed && liveFeed.priority <= this._holdState.priority) {
        this._holdState = null;
      } else {
        this._holdState.timer -= dt;
        if (this._holdState.timer <= 0) {
          this._holdState = null;
        }
      }
    }

    if (!liveFeed && this._lastExplosiveSnapshot && !this._holdState) {
      this._holdState = { ...this._lastExplosiveSnapshot, timer: POST_IMPACT_HOLD_SEC };
      this._lastExplosiveSnapshot = null;
    } else if (
      liveFeed &&
      this._lastExplosiveSnapshot &&
      liveFeed.key !== this._lastExplosiveSnapshot.key &&
      liveFeed.priority > this._lastExplosiveSnapshot.priority &&
      !this._holdState
    ) {
      this._holdState = { ...this._lastExplosiveSnapshot, timer: POST_IMPACT_HOLD_SEC };
      this._lastExplosiveSnapshot = null;
    }

    const activeFeed = this._holdState
      ? {
          channel: this._holdState.channel,
          key: this._holdState,
          title: this._holdState.title,
          badge: this._holdState.badge || t('IMPACT'),
          hideMesh: null,
          isHold: true,
        }
      : liveFeed;

    if (!activeFeed) {
      this._lastKey = null;
      this._lastChannel = null;
      this._lastLook = null;
      this._lastCamPos = null;
      this._lastExplosiveSnapshot = null;
      this._terminalAnchor = null;
      return;
    }

    if (this._lastKey !== activeFeed.key && this._terminalAnchor?.key !== activeFeed.key) {
      this._terminalAnchor = null;
    }

    if (activeFeed.isHold) {
      const { camPos, lookPos } = this._holdState;
      engine.pipCamera.position.set(camPos.x, camPos.y, camPos.z);
      engine.pipCamera.lookAt(lookPos.x, lookPos.y, lookPos.z);
      this._lastKey = activeFeed.key;
      return;
    }

    const pose = this.computeFeedPose(activeFeed, dt);
    if (activeFeed.explosive && pose.impactCam && pose.impactLook) {
      const snapCam =
        this._terminalAnchor?.key === activeFeed.key && this._lastCamPos
          ? { x: this._lastCamPos.x, y: this._lastCamPos.y, z: this._lastCamPos.z }
          : pose.impactCam;
      this._lastExplosiveSnapshot = {
        key: activeFeed.key,
        priority: activeFeed.priority,
        channel: activeFeed.channel,
        title: activeFeed.title,
        badge: activeFeed.holdBadge || t('IMPACT'),
        camPos: snapCam,
        lookPos: pose.impactLook,
      };
    } else if (!activeFeed.explosive && (!this._lastExplosiveSnapshot || liveFeed?.priority <= this._lastExplosiveSnapshot.priority)) {
      this._lastExplosiveSnapshot = null;
    }

    const smoothBomberHandoff =
      this._lastKey !== activeFeed.key &&
      this._lastChannel === 'bomber' &&
      activeFeed.channel === 'bomber' &&
      Boolean(this._lastCamPos && this._lastLook);

    if (!smoothBomberHandoff && (this._lastKey !== activeFeed.key || !this._lastLook || !this._lastCamPos)) {
      this._lastKey = activeFeed.key;
      this._lastChannel = activeFeed.channel;
      this._lastCamPos = { x: pose.camX, y: pose.camY, z: pose.camZ };
      this._lastLook = { x: pose.lookX, y: pose.lookY, z: pose.lookZ };
    } else {
      this._lastKey = activeFeed.key;
      this._lastChannel = activeFeed.channel;
      if (pose.instantPos) {
        this._lastCamPos.x = pose.camX;
        this._lastCamPos.y = pose.camY;
        this._lastCamPos.z = pose.camZ;
      } else {
        const posDamp = pose.posDamp ?? PIP_POS_DAMP;
        this._lastCamPos.x = THREE.MathUtils.damp(this._lastCamPos.x, pose.camX, posDamp, dt);
        this._lastCamPos.y = THREE.MathUtils.damp(this._lastCamPos.y, pose.camY, posDamp, dt);
        this._lastCamPos.z = THREE.MathUtils.damp(this._lastCamPos.z, pose.camZ, posDamp, dt);
      }
      const lookDamp = pose.lookDamp ?? PIP_LOOK_DAMP;
      this._lastLook.x = THREE.MathUtils.damp(this._lastLook.x, pose.lookX, lookDamp, dt);
      this._lastLook.y = THREE.MathUtils.damp(this._lastLook.y, pose.lookY, lookDamp, dt);
      this._lastLook.z = THREE.MathUtils.damp(this._lastLook.z, pose.lookZ, lookDamp, dt);
    }

    engine.pipCamera.position.set(this._lastCamPos.x, this._lastCamPos.y, this._lastCamPos.z);
    engine.pipCamera.lookAt(this._lastLook.x, this._lastLook.y, this._lastLook.z);
  }

  render() {
    const { engine } = this;
    if (!engine.isMissilePipActive() || !engine.pipCamera) {
      this.hide();
      return;
    }

    const activeFeed = this._holdState
      ? {
          channel: this._holdState.channel,
          key: this._holdState,
          title: this._holdState.title,
          badge: this._holdState.badge || t('IMPACT'),
          hideMesh: null,
          jammed: false,
        }
      : this.resolveLiveFeed();

    if (!activeFeed) {
      this.hide();
      return;
    }

    if (!this._hudEl?.isConnected && typeof document !== 'undefined') {
      this._hudEl = document.getElementById('atgm-pip-hud');
    }
    if (!this._viewportEl?.isConnected && this._hudEl) {
      this._viewportEl = this._hudEl.querySelector('.atgm-pip-viewport');
      this._titleEl = this._hudEl.querySelector('.atgm-pip-title-text');
      this._badgeEl = this._hudEl.querySelector('.atgm-pip-badge');
      this._batteryFillEl = this._hudEl.querySelector('[data-pip-battery-fill]');
    }

    const pipEl = this._hudEl;
    const viewportEl = this._viewportEl;
    if (!pipEl || !viewportEl) {
      this.hide();
      return;
    }

    pipEl.classList.remove('hidden');
    pipEl.dataset.channel = activeFeed.channel;
    pipEl.classList.toggle('is-jammed', Boolean(activeFeed.jammed));
    if (this._titleEl && this._titleEl.textContent !== activeFeed.title) {
      this._titleEl.textContent = activeFeed.title;
    }
    if (this._badgeEl && this._badgeEl.textContent !== activeFeed.badge) {
      this._badgeEl.textContent = activeFeed.badge;
    }
    if (activeFeed.channel === 'recon' && activeFeed.entity && this._batteryFillEl) {
      const dur = activeFeed.entity.duration || 0;
      const pct = dur > 0 ? Math.max(0, Math.min(100, ((dur - (activeFeed.entity.timer || 0)) / dur) * 100)) : 0;
      this._batteryFillEl.style.width = `${pct.toFixed(1)}%`;
      this._batteryFillEl.classList.toggle('is-low', pct <= 25);
      this._batteryFillEl.classList.toggle('is-mid', pct > 25 && pct <= 55);
      const barEl = this._batteryFillEl.closest('.atgm-pip-battery');
      if (barEl) barEl.setAttribute('aria-valuenow', String(Math.round(pct)));
    }

    const rect = viewportEl.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;

    engine.pipCamera.aspect = rect.width / rect.height;
    engine.pipCamera.updateProjectionMatrix();

    const { renderer } = engine;
    const size = renderer.getSize(this._sizeVec);
    const pixelRatio = renderer.getPixelRatio();
    const y = size.y - rect.bottom;
    // The scaled-down feed region in drawing-buffer pixels: its lower-left corner sits on the
    // viewport's, so the upscaled copy covers it.
    const copyX = Math.max(0, Math.round(rect.left * pixelRatio));
    const copyY = Math.max(0, Math.round(y * pixelRatio));
    const copyW = Math.max(1, Math.round(rect.width * pixelRatio * PIP_RESOLUTION_SCALE));
    const copyH = Math.max(1, Math.round(rect.height * pixelRatio * PIP_RESOLUTION_SCALE));
    const texture = this.ensureFeedTexture(copyW, copyH);

    this._frameCounter = (this._frameCounter + 1) % PIP_REDRAW_INTERVAL;
    const redraw = this._frameCounter === 0 || this._drawnKey !== activeFeed.key;

    renderer.setScissorTest(true);
    try {
      if (redraw) {
        this._drawnKey = activeFeed.key;
        this.drawFeedScene(activeFeed, copyX / pixelRatio, copyY / pixelRatio, copyW / pixelRatio, copyH / pixelRatio);
        renderer.copyFramebufferToTexture(texture, this._copyPos.set(copyX, copyY));
        this.updateTargetMarkers(activeFeed, rect);
      }
      renderer.setViewport(rect.left, y, rect.width, rect.height);
      renderer.setScissor(rect.left, y, rect.width, rect.height);
      this.blitFeed(texture);
    } finally {
      renderer.setScissorTest(false);
      renderer.setViewport(0, 0, size.x, size.y);
    }
  }
}
