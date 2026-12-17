/**
 * Audio Engine for BATTLE TANK.
 *
 * Dedicated to high-fidelity, author-provided audio recordings (.ogg / .wav):
 * - Clean asynchronous asset preloading with zero latency AudioBuffer playback
 * - Real-time distance attenuation (drop to 20% at sight radius) and atmospheric air absorption
 * - Subtle pitch variation per playback to eliminate robotic repetition
 * - Master DynamicsCompressor to maintain headroom during heavy firefights
 */

// High-fidelity author-provided audio assets (.ogg) mapped to internal sound buffers
const AUDIO_ASSETS = {
  cannon_std: 'audio/tank_cannon_shot.ogg',
  cannon_heavy: 'audio/heavy_tank_shot.ogg',
  howitzer: 'audio/howitzer_heavy_shot.ogg',
  armor_hit: 'audio/shell_impact_explosion.ogg',
  brick_hit: 'audio/brick_wall_impact.ogg',
  aps_intercept: 'audio/aps_intercept_burst.ogg',
  explosion_std: 'audio/distant_explosion.ogg',
  explosion_large: 'audio/loud_explosion.ogg',
  explosion_env: 'audio/loud_explosion.ogg',
  tank_destruction: 'audio/tank_destruction_debris.ogg',
  missile: 'audio/atgm_launch_whoosh.ogg',
  atgm_loop: 'audio/atgm_motor_loop.ogg',
  boss_alarm: 'audio/boss_alarm_sting.ogg',
  boss_intro: 'audio/boss_intro.ogg',
  helicopter_loop: 'audio/helicopter_rotor_loop.ogg',
  turboprop_loop: 'audio/turboprop_engine_loop.ogg',
  jet_flyby: 'audio/jet_flyby.ogg',
  flame: 'audio/flamethrower_burst.ogg',
  weld: 'audio/tank_repair_loop_small.ogg',
  engine_loop: 'audio/tank_moving_loop.ogg',
  building_collapse: 'audio/building_collapse.ogg',
};

// Seconds into jet_flyby.ogg where the aircraft passes overhead (loudest point)
const JET_FLYBY_PEAK_SEC = 4.85;

const PRIORITY_AUDIO_KEYS = Object.freeze([
  'cannon_std',
  'cannon_heavy',
  'armor_hit',
  'brick_hit',
  'explosion_std',
  'explosion_large',
  'tank_destruction',
  'missile',
  'engine_loop',
]);

export class SoundManager {
  constructor({ createContext = null, loadAssets = true, buffers = null } = {}) {
    this.ctx = null;
    this._createContext = createContext;
    this._loadAssets = loadAssets;
    this._initialBuffers = buffers;
    this._enabled = true;
    this.paused = false;
    this.masterGain = null;
    this.compressor = null;
    this.buffers = null;
    this.lastPlayTime = new Map();
    this.listenerX = 0;
    this.listenerZ = 0;
    this.sightRadius = 28.0;
    this.audioFilesLoading = false;
    this.engineSource = null;
    this.engineGain = null;
    this.engineFilter = null;
    this.engineActive = false;
    this.bossIntroSource = null;
    this._unlocked = false;

    if (typeof window !== 'undefined' && typeof window.addEventListener === 'function') {
      const unlock = () => {
        if (this._unlocked) return;
        this._unlocked = true;
        window.removeEventListener('pointerdown', unlock, true);
        window.removeEventListener('keydown', unlock, true);
        if (this._enabled && !this.paused && (this.engineActive || this.ctx)) {
          this.ensureContext();
          if (this.engineActive && !this.engineSource && this.buffers?.engine_loop) {
            this.startEngineLoop();
          }
        }
      };
      window.addEventListener('pointerdown', unlock, true);
      window.addEventListener('keydown', unlock, true);
    }
  }

  hasUserGesture() {
    if (this._unlocked) return true;
    if (typeof navigator !== 'undefined' && navigator.userActivation) {
      return Boolean(navigator.userActivation.hasBeenActive);
    }
    return true;
  }

  get enabled() {
    return this._enabled;
  }

  set enabled(val) {
    this.setEnabled(val);
  }

  setEnabled(enabled) {
    this._enabled = Boolean(enabled);
    this.syncOutputState();
  }

  setPaused(paused) {
    const next = Boolean(paused);
    if (this.paused === next) return;
    this.paused = next;
    this.syncOutputState();
  }

  // Synchronizes master gain, engine loop, and AudioContext suspension with enabled + pause state
  syncOutputState() {
    const active = this._enabled && !this.paused;
    if (this.ctx) {
      const now = this.ctx.currentTime ?? 0;
      if (this.masterGain?.gain) {
        this.masterGain.gain.setTargetAtTime(active ? 0.68 : 0, now, 0.02);
      }
      if (!active && this.engineGain?.gain) {
        this.engineGain.gain.setTargetAtTime(0, now, 0.02);
      }
      if (!active && this.ctx.state === 'running') {
        this.ctx.suspend?.().catch(() => {});
      } else if (active && this.ctx.state === 'suspended' && this.hasUserGesture()) {
        this.ctx.resume?.().catch(() => {});
      }
    }
    if (active && this.engineActive && !this.engineSource && this.buffers?.engine_loop) {
      this.startEngineLoop();
    }
  }

  // Updates the acoustic listener position (player tank) and sight radius
  setListener(x = 0, z = 0, sightRadius = 28.0) {
    this.listenerX = x;
    this.listenerZ = z;
    this.sightRadius = sightRadius;
  }

  // Calculates distance from listener to a 2D world position or cell
  getDistance(pos) {
    if (!pos) return 0;
    let x = typeof pos.x === 'number' ? pos.x : null;
    let z = typeof pos.z === 'number' ? pos.z : null;
    if (x === null && typeof pos.row === 'number' && typeof pos.col === 'number') {
      x = (pos.col - 17.5) * 2;
      z = (pos.row - 17.5) * 2;
    }
    if (x === null || z === null) return 0;
    return Math.hypot(x - this.listenerX, z - this.listenerZ);
  }

  // Distance volume attenuation: 100% near player -> 20% at sight radius -> ~10-15% across arena
  getSpatialVolume(pos) {
    if (!pos) return 1.0;
    const dist = this.getDistance(pos);
    const nearDist = 4.0;
    const sight = this.sightRadius || 28.0;

    if (dist <= nearDist) return 1.0;
    if (dist <= sight) {
      // Smoothstep falloff from 1.0 down to exactly 0.20 at sightRadius
      const t = (dist - nearDist) / (sight - nearDist);
      const curve = t * t * (3 - 2 * t);
      return 1.0 - 0.8 * curve;
    }
    // Beyond sight radius: gentle taper from 0.20 down to a minimum of 0.10
    const over = Math.min(50, dist - sight);
    return Math.max(0.10, 0.20 - (over / 50) * 0.10);
  }

  ensureContext() {
    if (!this._enabled || this.paused || !this.hasUserGesture()) return null;
    if (!this._createContext && typeof window === 'undefined') return null;
    if (!this.ctx) {
      let created = null;
      if (this._createContext) {
        created = this._createContext();
      } else {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        if (AudioCtx) created = new AudioCtx();
      }
      if (created) {
        this.ctx = created;

        // Master dynamics compressor prevents digital clipping when multiple cannons/explosions overlap
        this.compressor = this.ctx.createDynamicsCompressor();
        this.compressor.threshold.setValueAtTime(-14, this.ctx.currentTime);
        this.compressor.knee.setValueAtTime(6, this.ctx.currentTime);
        this.compressor.ratio.setValueAtTime(5, this.ctx.currentTime);
        this.compressor.attack.setValueAtTime(0.003, this.ctx.currentTime);
        this.compressor.release.setValueAtTime(0.12, this.ctx.currentTime);

        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.setValueAtTime(0.68, this.ctx.currentTime);

        this.compressor.connect(this.masterGain);
        this.masterGain.connect(this.ctx.destination);

        this.buffers = this._initialBuffers ? { ...this._initialBuffers } : {};

        // Asynchronously load and decode high-fidelity .ogg audio assets
        if (this._loadAssets) {
          this.loadAudioFiles();
        }
      }
    }
    if (this.ctx && this.ctx.state === 'suspended') {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  loadAudioFiles() {
    if (this.audioFilesLoading || !this.ctx || typeof fetch === 'undefined') return;
    this.audioFilesLoading = true;

    const priorityKeys = new Set(PRIORITY_AUDIO_KEYS);
    const entries = Object.entries(AUDIO_ASSETS);
    const primary = entries.filter(([key]) => priorityKeys.has(key));
    const secondary = entries.filter(([key]) => !priorityKeys.has(key));

    const loadEntry = ([key, path]) =>
      fetch(path)
        .then((res) => {
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return res.arrayBuffer();
        })
        .then((arrayBuffer) => this.ctx.decodeAudioData(arrayBuffer))
        .then((decodedBuffer) => {
          if (this.buffers) {
            this.buffers[key] = decodedBuffer;
            if (key === 'engine_loop' && this.engineActive && !this.engineSource) {
              this.startEngineLoop();
            }
          }
        })
        .catch(() => {
          // Audio asset failed to load
        });

    Promise.allSettled(primary.map(loadEntry)).then(() => {
      for (const entry of secondary) loadEntry(entry);
    });
  }

  // Rate-limiting check to prevent acoustic mud when dozens of entities collide or hit on the same frame
  shouldThrottle(soundName, minIntervalSec = 0.03) {
    if (!this.ctx) return false;
    const now = this.ctx.currentTime;
    const last = this.lastPlayTime.get(soundName) || 0;
    if (now - last < minIntervalSec) return true;
    this.lastPlayTime.set(soundName, now);
    return false;
  }

  // Plays a loaded audio buffer with volume, spatial distance attenuation, and subtle organic pitch variation
  playBuffer(bufferKey, { volume = 1.0, pitchVariation = 0.05, pos = null } = {}) {
    const ctx = this.ensureContext();
    if (!ctx || !this.buffers) return;
    const buf = this.buffers[bufferKey];
    if (!buf) return;

    const spatialFactor = this.getSpatialVolume(pos);
    const finalVolume = Math.max(0.001, volume * spatialFactor);

    const source = ctx.createBufferSource();
    source.buffer = buf;

    if (pitchVariation > 0) {
      source.playbackRate.value = 1.0 + (Math.random() * 2 - 1) * pitchVariation;
    }

    const gainNode = ctx.createGain();
    gainNode.gain.setValueAtTime(finalVolume, ctx.currentTime);

    // Atmospheric air absorption: distant sounds (> 10 units away) lose high-frequency edge
    const dist = this.getDistance(pos);
    if (dist > 10.0) {
      const filter = ctx.createBiquadFilter();
      filter.type = 'lowpass';
      // Cutoff drops from 20kHz down to ~1800Hz beyond line of sight
      const cutoff = Math.max(1600, 20000 * Math.pow(0.93, dist - 10.0));
      filter.frequency.setValueAtTime(cutoff, ctx.currentTime);

      source.connect(filter);
      filter.connect(gainNode);
    } else {
      source.connect(gainNode);
    }

    gainNode.connect(this.compressor || ctx.destination);
    source.start(ctx.currentTime);
  }

  /** Synthesizes the dry mechanical click of an empty breech (out of ammo). */
  playDryFire() {
    if (this.shouldThrottle('dry_fire', 0.15)) return;
    const ctx = this.ensureContext();
    if (!ctx || typeof ctx.createBuffer !== 'function') return;
    try {
      const t = ctx.currentTime;
      const len = Math.floor(ctx.sampleRate * 0.06);
      const buf = ctx.createBuffer(1, len, ctx.sampleRate);
      const data = buf.getChannelData(0);
      // Two short metallic ticks: the trigger, then the striker hitting nothing
      for (let i = 0; i < len; i++) {
        const tt = i / ctx.sampleRate;
        const tick1 = Math.exp(-tt / 0.003);
        const tick2 = tt > 0.028 ? 0.7 * Math.exp(-(tt - 0.028) / 0.004) : 0;
        data[i] = (Math.random() * 2 - 1) * (tick1 + tick2);
      }
      const src = ctx.createBufferSource();
      src.buffer = buf;
      const band = ctx.createBiquadFilter();
      band.type = 'bandpass';
      band.frequency.setValueAtTime(2600 * (0.92 + Math.random() * 0.16), t);
      band.Q.setValueAtTime(3, t);
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.9, t);
      src.connect(band);
      band.connect(gain);
      gain.connect(this.compressor || ctx.destination);
      src.start(t);
    } catch {}
  }

  playCannonShot(isHeavy = false, caliber = 1, pos = null) {
    if (this.shouldThrottle('cannon', 0.04)) return;
    const heavy = isHeavy || caliber >= 4;
    const key = heavy && this.buffers?.cannon_heavy ? 'cannon_heavy' : 'cannon_std';
    this.playBuffer(key, {
      volume: heavy ? 0.60 : 0.50,
      pitchVariation: 0.06,
      pos,
    });
  }

  playHowitzerShot(pos = null) {
    if (this.shouldThrottle('howitzer', 0.1)) return;
    const key = this.buffers?.howitzer ? 'howitzer' : 'cannon_heavy';
    this.playBuffer(key, { volume: 0.65, pitchVariation: 0.05, pos });
  }

  playExplosion(intensity = 1.0, pos = null) {
    if (this.shouldThrottle('explosion', 0.045)) return;
    let key = 'explosion_std';
    if (intensity >= 1.6 && this.buffers?.tank_destruction) {
      key = 'tank_destruction';
    } else if (intensity >= 1.3 && this.buffers?.explosion_large) {
      key = 'explosion_large';
    }
    this.playBuffer(key, {
      volume: Math.min(0.68, 0.42 + intensity * 0.12),
      pitchVariation: 0.07,
      pos,
    });
  }

  playExplosionLarge(pos = null) {
    this.playExplosion(2.0, pos);
  }

  playEnvironmentalExplosion(pos = null) {
    if (this.shouldThrottle('explosion_env', 0.04)) return;
    const key = this.buffers?.explosion_env ? 'explosion_env' : 'explosion_large';
    this.playBuffer(key, {
      volume: 0.60,
      pitchVariation: 0.07,
      pos,
    });
  }

  playArmorHit(pos = null) {
    if (this.shouldThrottle('armor_hit', 0.04)) return;
    this.playBuffer('armor_hit', { volume: 0.45, pitchVariation: 0.06, pos });
  }

  // Default shell impact for vehicles' armour ricochets and objects without a dedicated sound
  playObjectHit(pos = null) {
    if (this.shouldThrottle('object_hit', 0.035)) return;
    this.playBuffer('armor_hit', { volume: 0.45, pitchVariation: 0.1, pos });
  }

  playApsIntercept(pos = null) {
    if (this.shouldThrottle('aps_intercept', 0.045)) return;
    const key = this.buffers?.aps_intercept ? 'aps_intercept' : 'armor_hit';
    this.playBuffer(key, { volume: 0.58, pitchVariation: 0.05, pos });
  }

  // Shell impact on masonry: brick walls, concrete, houses, landmarks and structures
  playBrickHit(pos = null) {
    if (this.shouldThrottle('brick_hit', 0.05)) return;
    const key = this.buffers?.brick_hit ? 'brick_hit' : 'armor_hit';
    this.playBuffer(key, { volume: 0.40, pitchVariation: 0.08, pos });
  }

  playBuildingCollapse(pos = null) {
    if (this.shouldThrottle('building_collapse', 0.15)) return;
    const key = this.buffers?.building_collapse ? 'building_collapse' : 'brick_hit';
    this.playBuffer(key, { volume: 0.6, pitchVariation: 0.08, pos });
  }

  playMissileLaunch(pos = null) {
    if (this.shouldThrottle('missile', 0.08)) return;
    this.playBuffer('missile', { volume: 0.60, pitchVariation: 0.05, pos });
  }

  // Calculates missile flight attenuation: 100% near player -> smoothly down to exactly 50% at sight boundary and beyond
  getMissileFlightFactor(pos) {
    if (!pos) return 1.0;
    const dist = this.getDistance(pos);
    const sight = this.sightRadius || 28.0;
    const ratio = Math.min(1.0, Math.max(0, dist / sight));
    const smooth = ratio * ratio * (3 - 2 * ratio);
    return 1.0 - 0.5 * smooth;
  }

  // Starts a continuous looping rocket motor audio stream for an in-flight missile
  startMissileLoop(pos = null) {
    const ctx = this.ensureContext();
    if (!ctx || !this.buffers) return null;
    const buf = this.buffers.atgm_loop || this.buffers.missile;
    if (!buf) return null;

    const source = ctx.createBufferSource();
    source.buffer = buf;
    source.loop = true;

    const flightFactor = this.getMissileFlightFactor(pos);
    const baseVol = 0.45;
    const finalVolume = baseVol * flightFactor;

    const gainNode = ctx.createGain();
    gainNode.gain.setValueAtTime(finalVolume, ctx.currentTime);

    const dist = this.getDistance(pos);
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    const cutoff = Math.max(2000, 20000 * Math.pow(0.95, Math.max(0, dist - 8.0)));
    filter.frequency.setValueAtTime(cutoff, ctx.currentTime);

    source.connect(filter);
    filter.connect(gainNode);
    gainNode.connect(this.compressor || ctx.destination);
    source.start(ctx.currentTime);

    return { source, gainNode, filter, baseVol };
  }

  // Updates in-flight missile motor volume (smoothly dropping to 50% as it travels away) and air filtering
  updateMissileLoop(handle, pos) {
    if (!handle || !this.ctx || !handle.gainNode) return;
    const flightFactor = this.getMissileFlightFactor(pos);
    const vol = (handle.baseVol || 0.45) * flightFactor;
    handle.gainNode.gain.setTargetAtTime(vol, this.ctx.currentTime, 0.04);

    if (handle.filter) {
      const dist = this.getDistance(pos);
      const cutoff = Math.max(2000, 20000 * Math.pow(0.95, Math.max(0, dist - 8.0)));
      handle.filter.frequency.setTargetAtTime(cutoff, this.ctx.currentTime, 0.04);
    }
  }

  // Smoothly terminates the missile flight loop on impact, interception, or expiration
  stopMissileLoop(handle) {
    if (!handle || !this.ctx || !handle.source) return;
    try {
      if (handle.gainNode) {
        handle.gainNode.gain.setValueAtTime(handle.gainNode.gain.value, this.ctx.currentTime);
        handle.gainNode.gain.linearRampToValueAtTime(0.0001, this.ctx.currentTime + 0.04);
      }
      handle.source.stop(this.ctx.currentTime + 0.04);
    } catch {
      try { handle.source.stop(); } catch {}
    }
  }

  // Distance gain and air-absorption cutoff for an aircraft engine loop
  aircraftMix(pos, baseVol) {
    const dist = this.getDistance(pos);
    return {
      vol: Math.max(0.02, baseVol * Math.pow(0.96, Math.max(0, dist - 6))),
      cutoff: Math.max(1500, 16000 * Math.pow(0.94, Math.max(0, dist - 6))),
    };
  }

  /** Starts a looping engine sound (helicopter rotor, gunship turboprops) that follows an aircraft. */
  startAircraftLoop(bufferKey, pos = null, baseVol = 0.55) {
    const ctx = this.ensureContext();
    const buf = this.buffers?.[bufferKey];
    if (!ctx || !buf || !this._enabled) return null;
    const { vol, cutoff } = this.aircraftMix(pos, baseVol);
    const source = ctx.createBufferSource();
    source.buffer = buf;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.setValueAtTime(cutoff, ctx.currentTime);
    const gainNode = ctx.createGain();
    gainNode.gain.setValueAtTime(this.paused ? 0 : vol, ctx.currentTime);
    source.connect(filter);
    filter.connect(gainNode);
    gainNode.connect(this.compressor || ctx.destination);
    // Random loop phase so several aircraft never pulse in lockstep
    source.start(ctx.currentTime, Math.random() * buf.duration);
    return { source, filter, gainNode, baseVol };
  }

  /** Updates an aircraft loop's volume and muffling based on distance to the listener. */
  updateAircraftLoop(handle, pos) {
    if (!handle || !this.ctx || !handle.gainNode) return;
    if (this.paused || !this._enabled) {
      handle.gainNode.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      return;
    }
    const { vol, cutoff } = this.aircraftMix(pos, handle.baseVol);
    handle.gainNode.gain.setTargetAtTime(vol, this.ctx.currentTime, 0.08);
    handle.filter?.frequency.setTargetAtTime(cutoff, this.ctx.currentTime, 0.08);
  }

  /** Stops an aircraft loop when it crashes, departs or the sector ends. */
  stopAircraftLoop(handle) {
    if (!handle || !this.ctx || !handle.source) return;
    try {
      handle.gainNode.gain.setValueAtTime(handle.gainNode.gain.value, this.ctx.currentTime);
      handle.gainNode.gain.linearRampToValueAtTime(0.0001, this.ctx.currentTime + 0.15);
      handle.source.stop(this.ctx.currentTime + 0.15);
    } catch {
      try { handle.source.stop(); } catch {}
    }
  }

  /**
   * Plays the jet flyby recording for an aircraft flying a straight line, offset so its loudest
   * moment (JET_FLYBY_PEAK_SEC into the file) lands when the aircraft is closest to the listener.
   */
  playJetFlyby({ startX, startZ, dirX, dirZ, speed }) {
    const ctx = this.ensureContext();
    const buf = this.buffers?.jet_flyby;
    if (!ctx || !buf || !speed) return null;
    const relX = this.listenerX - startX;
    const relZ = this.listenerZ - startZ;
    const along = relX * dirX + relZ * dirZ;
    const passDist = Math.abs(relX * dirZ - relZ * dirX);
    const timeToPass = Math.max(0, along / speed);
    const delay = timeToPass - JET_FLYBY_PEAK_SEC;
    const vol = 0.8 * Math.max(0.25, Math.pow(0.96, Math.max(0, passDist - 6)));
    const source = ctx.createBufferSource();
    source.buffer = buf;
    const gainNode = ctx.createGain();
    gainNode.gain.setValueAtTime(vol, ctx.currentTime);
    source.connect(gainNode);
    gainNode.connect(this.compressor || ctx.destination);
    if (delay >= 0) source.start(ctx.currentTime + delay);
    else source.start(ctx.currentTime, Math.min(-delay, buf.duration - 0.05));
    return { source, gainNode };
  }

  /** Cuts a playing flyby short (sector teardown). */
  stopJetFlyby(handle) {
    if (!handle || !this.ctx) return;
    try {
      handle.gainNode.gain.setTargetAtTime(0, this.ctx.currentTime, 0.08);
      handle.source.stop(this.ctx.currentTime + 0.4);
    } catch {}
  }

  /** Plays a rapid unguided rocket salvo launch cue. */
  playRocketSalvo(pos = null) {
    this.playMissileLaunch(pos);
  }

  // Starts or ensures the continuous player tank engine-and-tracks loop (silent until the tank drives)
  startEngineLoop() {
    this.engineActive = true;
    const ctx = this.ensureContext();
    if (!ctx || !this.buffers || this.engineSource) return;
    const buf = this.buffers.engine_loop;
    if (!buf) return;

    this.engineSource = ctx.createBufferSource();
    this.engineSource.buffer = buf;
    this.engineSource.loop = true;

    this.engineGain = ctx.createGain();
    this.engineGain.gain.setValueAtTime(0, ctx.currentTime);

    this.engineFilter = ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.setValueAtTime(2800, ctx.currentTime);

    this.engineSource.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.compressor || ctx.destination);

    this.engineSource.start(ctx.currentTime);
  }

  // Modulates the player tank movement sound: silent when stationary, rising volume & revs when driving
  updateEngineLoop(speedRatio = 0, paused = false) {
    if (!this.engineGain || !this.ctx) return;
    if (paused || this.paused || !this._enabled) {
      this.engineGain.gain.setTargetAtTime(0, this.ctx.currentTime, 0.05);
      return;
    }
    const clampedRatio = Math.min(1.0, Math.max(0, speedRatio));
    const targetVol = clampedRatio * 0.077;
    const targetRate = 0.85 + clampedRatio * 0.25;

    this.engineGain.gain.setTargetAtTime(targetVol, this.ctx.currentTime, 0.12);
    if (this.engineSource && this.engineSource.playbackRate) {
      this.engineSource.playbackRate.setTargetAtTime(targetRate, this.ctx.currentTime, 0.12);
    }
  }

  // Stops the engine loop on player destruction or match exit
  stopEngineLoop() {
    this.engineActive = false;
    if (!this.engineSource) return;
    try {
      if (this.engineGain && this.ctx) {
        this.engineGain.gain.linearRampToValueAtTime(0.0001, this.ctx.currentTime + 0.08);
      }
      this.engineSource.stop(this.ctx ? this.ctx.currentTime + 0.08 : 0);
    } catch {}
    this.engineSource = null;
    this.engineGain = null;
    this.engineFilter = null;
  }

  playFlamethrower(pos = null) {
    if (this.shouldThrottle('flame', 0.06)) return;
    this.playBuffer('flame', { volume: 0.65, pitchVariation: 0.07, pos });
  }

  playJammerPulse(pos = null) {
    if (this.shouldThrottle('jammer', 0.15)) return;
    this.playBuffer('jammer', { volume: 0.60, pitchVariation: 0.04, pos });
  }

  /** Plays a brief procedural radio-static crackle on entering or escalating ECM interference. */
  playEcmStatic(intense = false) {
    if (!this._enabled || this.paused || !this.hasUserGesture()) return;
    if (this.shouldThrottle(intense ? 'ecm_static_hi' : 'ecm_static_lo', 0.8)) return;
    const ctx = this.ensureContext();
    if (!ctx || typeof ctx.createBuffer !== 'function' || typeof ctx.createBiquadFilter !== 'function') return;
    try {
      const duration = intense ? 0.22 : 0.14;
      const sampleRate = ctx.sampleRate || 44100;
      const frameCount = Math.max(1, Math.floor(sampleRate * duration));
      const buffer = ctx.createBuffer(1, frameCount, sampleRate);
      const ch = buffer.getChannelData(0);
      for (let i = 0; i < frameCount; i++) {
        ch[i] = Math.random() * 2 - 1;
      }

      const src = ctx.createBufferSource();
      src.buffer = buffer;

      const filter = ctx.createBiquadFilter();
      filter.type = 'bandpass';
      filter.frequency.value = intense ? 2350 : 1950;
      filter.Q.value = 1.8;

      const gain = ctx.createGain();
      const t = ctx.currentTime;
      const peak = intense ? 0.18 : 0.11;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(peak, t + 0.01);
      gain.gain.linearRampToValueAtTime(peak * 0.45, t + duration * 0.42);
      gain.gain.linearRampToValueAtTime(peak * 0.8, t + duration * 0.58);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + duration);

      src.connect(filter);
      filter.connect(gain);
      gain.connect(this.compressor || ctx.destination);
      src.start(t);
      src.stop(t + duration + 0.01);
    } catch {
      // Ignore Web Audio errors in headless/test environments.
    }
  }

  // Short gear whine for the actuators and a pair of damped metal taps for each round.
  playStationMechanism(pos, action) {
    const ctx = this.ensureContext();
    if (!ctx?.createOscillator) return;
    const level = this.getSpatialVolume(pos);
    const pulse = (type, offset, from, to, duration, volume) => {
      const start = ctx.currentTime + offset;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(from, start);
      osc.frequency.exponentialRampToValueAtTime(to, start + duration);
      gain.gain.setValueAtTime(0, start);
      gain.gain.linearRampToValueAtTime(volume * level, start + 0.005);
      gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
      osc.connect(gain);
      gain.connect(this.compressor || ctx.destination);
      osc.start(start);
      osc.stop(start + duration);
    };
    if (action === 'load') {
      pulse('triangle', 0, 440, 115, 0.08, 0.18);
      pulse('sine', 0.05, 1830, 1560, 0.09, 0.055);
      pulse('sine', 0.05, 2910, 2750, 0.06, 0.03);
    } else {
      const out = action === 'extend';
      pulse('sawtooth', 0, out ? 170 : 420, out ? 420 : 170, 0.47, 0.035);
      pulse('triangle', 0.4, 280, 75, 0.09, 0.12);
    }
  }

  playEngineerWeld(pos = null) {
    if (this.shouldThrottle('weld', 0.05)) return;
    this.playBuffer('weld', { volume: 0.55, pitchVariation: 0.08, pos });
  }

  playMinePlant(pos = null) {
    this.playBuffer('mine', { volume: 0.58, pitchVariation: 0.03, pos });
  }

  playMineDetect() {
    if (this.shouldThrottle('mine_detect', 0.25)) return;
    const ctx = this.ensureContext();
    if (!ctx || typeof ctx.createOscillator !== 'function') return;
    try {
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(1550, t);
      osc.frequency.exponentialRampToValueAtTime(1950, t + 0.11);

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.14, t + 0.008);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);

      osc.connect(gain);
      gain.connect(this.compressor || ctx.destination);
      osc.start(t);
      osc.stop(t + 0.13);
    } catch {
      // Ignore Web Audio errors in headless/test environments.
    }
  }

  playMineProximityBeep(tier = 'far') {
    const ctx = this.ensureContext();
    if (!ctx || typeof ctx.createOscillator !== 'function') return;
    try {
      const t = ctx.currentTime;
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      const isCritical = tier === 'critical';
      const isNear = tier === 'near';
      const dur = isCritical ? 0.075 : isNear ? 0.065 : 0.06;
      const peakGain = isCritical ? 0.14 : isNear ? 0.10 : 0.07;

      osc.type = isCritical ? 'triangle' : 'sine';
      if (isCritical) {
        osc.frequency.setValueAtTime(1880, t);
        osc.frequency.exponentialRampToValueAtTime(2100, t + dur);
      } else {
        osc.frequency.setValueAtTime(isNear ? 1480 : 1150, t);
      }

      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(peakGain, t + 0.006);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);

      osc.connect(gain);
      gain.connect(this.compressor || ctx.destination);
      osc.start(t);
      osc.stop(t + dur + 0.01);
    } catch {
      // Ignore Web Audio errors in headless/test environments.
    }
  }

  // Boss approach music (10 s): played on the 'boss-approach' gameplay event, peaks as the boss enters
  playBossIntro() {
    const ctx = this.ensureContext();
    const buf = this.buffers?.boss_intro;
    if (!ctx || !buf) return;
    this.stopBossIntro();
    const source = ctx.createBufferSource();
    source.buffer = buf;
    const gainNode = ctx.createGain();
    gainNode.gain.setValueAtTime(0.85, ctx.currentTime);
    source.connect(gainNode);
    gainNode.connect(this.compressor || ctx.destination);
    source.onended = () => {
      if (this.bossIntroSource?.source === source) this.bossIntroSource = null;
    };
    source.start(ctx.currentTime);
    this.bossIntroSource = { source, gainNode };
  }

  stopBossIntro() {
    const handle = this.bossIntroSource;
    this.bossIntroSource = null;
    if (!handle || !this.ctx) return;
    try {
      handle.gainNode.gain.setTargetAtTime(0, this.ctx.currentTime, 0.1);
      handle.source.stop(this.ctx.currentTime + 0.5);
    } catch {}
  }

  playBossAlarm(pos = null) {
    if (this.shouldThrottle('boss_alarm', 0.35)) return;
    this.playBuffer('boss_alarm', { volume: 0.85, pitchVariation: 0.02, pos });
  }

  /** Synthesizes a two-tone diesel locomotive air horn with distance attenuation. */
  playTrainHorn({ x, z } = {}) {
    if (!this._enabled || this.paused || !this.hasUserGesture()) return;
    if (this.shouldThrottle('train_horn', 1.8)) return;
    const ctx = this.ensureContext();
    if (!ctx || typeof ctx.createOscillator !== 'function') return;
    try {
      const t = ctx.currentTime;
      const dist = Math.hypot((x ?? this.listenerX) - this.listenerX, (z ?? this.listenerZ) - this.listenerZ);
      const atten = Math.max(0.15, 1.0 - dist / (this.sightRadius * 1.4));
      const gain = ctx.createGain();
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.linearRampToValueAtTime(0.22 * atten, t + 0.05);
      gain.gain.setValueAtTime(0.20 * atten, t + 0.42);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.65);
      gain.connect(this.compressor || ctx.destination);

      for (const freq of [185, 233]) {
        const osc = ctx.createOscillator();
        osc.type = 'sawtooth';
        osc.frequency.setValueAtTime(freq, t);
        osc.connect(gain);
        osc.start(t);
        osc.stop(t + 0.68);
      }
    } catch {
      // Ignore Web Audio errors in headless/test environments.
    }
  }

  playPowerUp() {
    if (this.shouldThrottle('powerup', 0.06)) return;
    this.playBuffer('powerup', { volume: 0.85, pitchVariation: 0.02 });
  }

  playCargoLoad() {
    this.playBuffer('cargo_load', { volume: 0.85, pitchVariation: 0.03 });
  }

  playCargoDeliver() {
    this.playBuffer('cargo_deliver', { volume: 0.9, pitchVariation: 0.03 });
  }

  playContractExtract() {
    this.playBuffer('contract_extract', { volume: 0.95, pitchVariation: 0.02 });
  }
}

export const sound = new SoundManager();
