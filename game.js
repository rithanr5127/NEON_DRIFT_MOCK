/* ============================================================================
   NEON DRIFT — Modular HTML5 Canvas 2D Arcade Drift Racer
   Pure Vanilla JS · Zero External Dependencies · Single-File Module Architecture

   Modules inside this file:
     1. CONFIG         — Core physics, rendering, audio, and UI constants
     2. MathUtil       — Vector, angle, easing, and exact collision helpers
     3. LEVEL_DEFS     — Exactly 5 uniquely named tracks, 2 obstacles each
     4. Storage        — Safe localStorage persistence for best times & audio
     5. InputManager   — Unified keyboard + multi-touch pointer controls
     6. AudioEngine    — Procedural Web Audio API SFX + synthwave music loop
     7. TrackBuilder   — Closed Catmull-Rom spline builder & closest-point solver
     8. ParticleSystem — Skid marks, drift sparks, boost flames, shockwaves
     9. GameState      — Centralized game state container & clean transitions
    10. PhysicsEngine  — Fixed-timestep drift physics, boost & exact collisions
    11. Renderer       — High-DPI Canvas 2D neon rendering pipeline & minimap
    12. UIManager      — HUD, overlays, level cards, responsive state binding
    13. GameApp        — Main RAF loop, resize handling, and lifecycle control
   ============================================================================ */

(() => {
  "use strict";

  /* --------------------------------------------------------------------------
     1. CONFIG
     -------------------------------------------------------------------------- */
  const CONFIG = Object.freeze({
    FIXED_DT: 1 / 60,
    MAX_FRAME_DT: 0.05,
    MAX_DPR: 2,

    CAR: Object.freeze({
      length: 48,
      width: 24,
      collisionRadius: 12,
      bumperOffset: 12,
      maxSpeed: 540,
      maxReverseSpeed: 170,
      accel: 540,
      brakeDecel: 680,
      coastDrag: 1.55,
      steerRate: 2.95,
      driftSteerBonus: 1.24,
      normalGrip: 7.6,
      driftGrip: 1.95,
      gripBlendRate: 8.5,
      driftKickImpulse: 0.72,
      highSpeedSteerDamp: 0.16,
      naturalDriftSlip: 0.32,
      boostSpeedMult: 1.4,
      boostAccelMult: 1.68,
      boostBurnRate: 30,
      minBoostToStart: 15,
      boostDriftGain: 10.5,
      boostPickupGain: 34,
      maxBoost: 100,
      startBoost: 55,
      maxShield: 4,
      invulnDuration: 1.15,
    }),

    DRIFT: Object.freeze({
      minAngleRad: 0.24,      // ~14 degrees slip angle
      minSpeed: 135,
      scoreRate: 135,
      multStepSeconds: 1.35,
      maxMultiplier: 5.0,
      comboGraceTime: 0.42,
    }),

    CAMERA: Object.freeze({
      followLerp: 6.5,
      lookAheadFactor: 0.24,
      baseZoomDesktop: 0.92,
      baseZoomMobile: 0.68,
      speedZoomOut: 0.14,
      shakeDecay: 2.8,
    }),

    PARTICLES: Object.freeze({
      maxParticles: 420,
      maxSkids: 520,
    }),

    PICKUPS: Object.freeze({
      radius: 17,
      respawnTime: 4.5,
    }),
  });

  /* --------------------------------------------------------------------------
     2. MathUtil
     -------------------------------------------------------------------------- */
  const MathUtil = {
    clamp(val, min, max) {
      return val < min ? min : val > max ? max : val;
    },

    lerp(a, b, t) {
      return a + (b - a) * t;
    },

    wrapAngle(angle) {
      while (angle > Math.PI) angle -= Math.PI * 2;
      while (angle < -Math.PI) angle += Math.PI * 2;
      return angle;
    },

    lerpAngle(a, b, t) {
      return a + MathUtil.wrapAngle(b - a) * t;
    },

    distSq(ax, ay, bx, by) {
      const dx = ax - bx;
      const dy = ay - by;
      return dx * dx + dy * dy;
    },

    /** Returns closest point & squared distance from P(px,py) to segment AB. */
    closestPointOnSegment(px, py, ax, ay, bx, by) {
      const abx = bx - ax;
      const aby = by - ay;
      const lenSq = abx * abx + aby * aby;
      let t = 0;
      if (lenSq > 1e-6) {
        t = ((px - ax) * abx + (py - ay) * aby) / lenSq;
        t = MathUtil.clamp(t, 0, 1);
      }
      const cx = ax + abx * t;
      const cy = ay + aby * t;
      const dx = px - cx;
      const dy = py - cy;
      return { cx, cy, t, dx, dy, distSq: dx * dx + dy * dy };
    },

    formatTime(seconds) {
      const s = Math.max(0, seconds);
      const mins = Math.floor(s / 60);
      const secs = Math.floor(s % 60);
      const tenths = Math.floor((s - Math.floor(s)) * 10);
      return `${String(mins).padStart(2, "0")}:${String(secs).padStart(2, "0")}.${tenths}`;
    },

    hexToRgba(hex, alpha) {
      const clean = hex.replace("#", "");
      const num = parseInt(clean, 16);
      const r = (num >> 16) & 255;
      const g = (num >> 8) & 255;
      const b = num & 255;
      return `rgba(${r}, ${g}, ${b}, ${alpha})`;
    },
  };

  /* --------------------------------------------------------------------------
     3. LEVEL_DEFS — Exactly 5 Uniquely Named Levels, Exactly 2 Obstacles Each
     Progressively increasing track technicality, hazard motion, and BPM.
     -------------------------------------------------------------------------- */
  const LEVEL_DEFS = [
    {
      id: 0,
      code: "01",
      name: "NEON ACADEMY",
      difficulty: "ACADEMY",
      laps: 1,
      noTimePressure: true,
      trackHalfWidth: 148,
      bpm: 118,
      palette: {
        primary: "#00f0ff",
        secondary: "#ff2a85",
        accent: "#39ff9f",
        grid: "#10284d",
        road: "#101628",
        roadEdge: "#00f0ff",
        curbA: "#00f0ff",
        curbB: "#182342",
        bgTop: "#060b1d",
        bgBot: "#040610",
      },
      controlPoints: [
        [-420, -320], [180, -340], [560, -240], [640, 80],
        [430, 340], [-80, 360], [-520, 260], [-650, -40],
      ],
      boostPickups: [
        { t: 0.14, offset: 0 },
        { t: 0.38, offset: -36 },
        { t: 0.64, offset: 32 },
        { t: 0.87, offset: 0 },
      ],
      speedPads: [
        { t: 0.08, offset: 0 },
        { t: 0.54, offset: 0 },
      ],
      // EXACTLY 2 obstacles: Static Barrier + slow readable Energy Gate
      obstacles: [
        {
          type: "barrier",
          label: "Static Barrier",
          t: 0.28,
          offset: -48,
          halfLength: 48,
          thickness: 14,
          angleOffset: Math.PI * 0.5,
        },
        {
          type: "sweeper",
          label: "Energy Gate",
          t: 0.74,
          amplitude: 62,
          speed: 0.95,
          phase: 0,
          halfLength: 38,
          thickness: 12,
        },
      ],
    },
    {
      id: 1,
      code: "02",
      name: "PULSE CIRCUIT",
      difficulty: "STREET",
      laps: 2,
      trackHalfWidth: 120,
      speedMult: 1.06,
      timeLimit: 75,
      bpm: 121,
      palette: {
        primary: "#39ff9f",
        secondary: "#00e5ff",
        accent: "#ffb800",
        grid: "#0d3530",
        road: "#0e1920",
        roadEdge: "#39ff9f",
        curbA: "#39ff9f",
        curbB: "#152b2a",
        bgTop: "#051418",
        bgBot: "#04080d",
      },
      controlPoints: [
        [-520, -340], [0, -380], [460, -280], [680, -40],
        [440, 140], [180, 120], [220, 390], [-280, 420],
        [-640, 220], [-690, -110],
      ],
      boostPickups: [
        { t: 0.12, offset: 28 },
        { t: 0.34, offset: -36 },
        { t: 0.58, offset: 0 },
        { t: 0.80, offset: -28 },
      ],
      speedPads: [
        { t: 0.06, offset: 0 },
        { t: 0.66, offset: 0 },
      ],
      // EXACTLY 2 obstacles: controlled Moving Barrier + predictable Laser Gate
      obstacles: [
        {
          type: "sweeper",
          label: "Moving Barrier",
          t: 0.25,
          amplitude: 62,
          speed: 1.45,
          phase: 0,
          halfLength: 42,
          thickness: 13,
        },
        {
          type: "rotator",
          label: "Laser Gate",
          t: 0.71,
          offset: 0,
          armLength: 62,
          thickness: 11,
          angularSpeed: 1.35,
          phase: 0,
          doubleEnded: false,
        },
      ],
    },
    {
      id: 2,
      code: "03",
      name: "SHADOW RUSH",
      difficulty: "PRO",
      laps: 3,
      trackHalfWidth: 112,
      speedMult: 1.12,
      bpm: 126,
      palette: {
        primary: "#ffb800",
        secondary: "#ff2a85",
        accent: "#9b5cff",
        grid: "#2c1b3a",
        road: "#14101e",
        roadEdge: "#ffb800",
        curbA: "#ff2a85",
        curbB: "#20152b",
        bgTop: "#110818",
        bgBot: "#05030a",
      },
      controlPoints: [
        [-440, -430], [160, -440], [600, -280], [740, 80],
        [490, 410], [80, 220], [-140, 450], [-580, 350],
        [-750, -10], [-560, -290],
      ],
      boostPickups: [
        { t: 0.11, offset: -34 },
        { t: 0.30, offset: 38 },
        { t: 0.48, offset: -30 },
        { t: 0.70, offset: 34 },
        { t: 0.89, offset: 0 },
      ],
      speedPads: [
        { t: 0.19, offset: 0 },
        { t: 0.59, offset: 0 },
      ],
      // EXACTLY 2 obstacles: predictable Rotating Blocker + oscillating Moving Lasers
      obstacles: [
        {
          type: "rotator",
          label: "Rotating Blocker",
          t: 0.32,
          offset: 0,
          armLength: 66,
          thickness: 12,
          angularSpeed: 1.7,
          phase: 0,
          doubleEnded: false,
        },
        {
          type: "sweeper",
          label: "Moving Lasers",
          t: 0.72,
          amplitude: 68,
          speed: 1.95,
          phase: Math.PI * 0.5,
          halfLength: 46,
          thickness: 11,
        },
      ],
    },
    {
      id: 3,
      code: "04",
      name: "VELOCITY STORM",
      difficulty: "ELITE",
      laps: 3,
      trackHalfWidth: 106,
      speedMult: 1.18,
      bpm: 128,
      palette: {
        primary: "#ff6b35",
        secondary: "#00f0ff",
        accent: "#ff2a85",
        grid: "#3c1d1e",
        road: "#191322",
        roadEdge: "#ff6b35",
        curbA: "#ff6b35",
        curbB: "#251a2e",
        bgTop: "#170a10",
        bgBot: "#06040b",
      },
      controlPoints: [
        [-480, -440], [60, -450], [500, -340], [740, -10],
        [460, 120], [650, 390], [220, 480], [-80, 260],
        [-340, 460], [-720, 260], [-650, -60], [-720, -290],
      ],
      boostPickups: [
        { t: 0.10, offset: 32 },
        { t: 0.28, offset: -34 },
        { t: 0.49, offset: 36 },
        { t: 0.67, offset: -30 },
        { t: 0.88, offset: 0 },
      ],
      speedPads: [
        { t: 0.05, offset: 0 },
        { t: 0.41, offset: 0 },
        { t: 0.78, offset: 0 },
      ],
      // EXACTLY 2 obstacles: fast Sliding Barrier + rapid Pulse Hazard
      obstacles: [
        {
          type: "sweeper",
          label: "Sliding Barrier",
          t: 0.29,
          amplitude: 60,
          speed: 2.35,
          phase: 0.2,
          halfLength: 44,
          thickness: 13,
        },
        {
          type: "pulse",
          label: "Pulse Hazard",
          t: 0.69,
          offset: 0,
          minRadius: 18,
          maxRadius: 52,
          speed: 2.45,
          phase: 0.7,
        },
      ],
    },
    {
      id: 4,
      code: "05",
      name: "HYPERNOVA FINAL",
      difficulty: "APEX",
      laps: 3,
      trackHalfWidth: 102,
      speedMult: 1.24,
      bpm: 134,
      palette: {
        primary: "#ff2a85",
        secondary: "#9b5cff",
        accent: "#00f0ff",
        grid: "#321346",
        road: "#141024",
        roadEdge: "#ff2a85",
        curbA: "#ff2a85",
        curbB: "#25173d",
        bgTop: "#13071d",
        bgBot: "#05030b",
      },
      controlPoints: [
        [-480, -470], [40, -480], [460, -390], [760, -140],
        [520, 40], [740, 290], [410, 490], [60, 320],
        [-220, 490], [-610, 370], [-470, 120], [-760, -60],
        [-700, -330],
      ],
      boostPickups: [
        { t: 0.09, offset: -28 },
        { t: 0.24, offset: 32 },
        { t: 0.42, offset: -32 },
        { t: 0.60, offset: 30 },
        { t: 0.77, offset: -28 },
        { t: 0.91, offset: 0 },
      ],
      speedPads: [
        { t: 0.14, offset: 0 },
        { t: 0.50, offset: 0 },
        { t: 0.84, offset: 0 },
      ],
      // EXACTLY 2 obstacles: fast dual Rotating Laser Barrier + rapid Moving Energy Wall
      obstacles: [
        {
          type: "rotator",
          label: "Rotating Laser Barrier",
          t: 0.34,
          offset: 0,
          armLength: 60,
          thickness: 12,
          angularSpeed: 2.65,
          phase: 0.2,
          doubleEnded: true,
        },
        {
          type: "sweeper",
          label: "Moving Energy Wall",
          t: 0.73,
          amplitude: 62,
          speed: 2.75,
          phase: 0.3,
          halfLength: 46,
          thickness: 13,
        },
      ],
    },
  ];

  /* --------------------------------------------------------------------------
     4. Storage — Safe localStorage wrapper
     -------------------------------------------------------------------------- */
  const ACHIEVEMENTS = [
    { id: "first_drift", title: "Sideways Rookie", desc: "Bank your first drift combo" },
    { id: "drift_king", title: "Drift Sovereign", desc: "Bank a single drift of 400+ pts" },
    { id: "boost_collector", title: "Nitro Hunter", desc: "Collect 5 boost energy orbs" },
    { id: "first_clear", title: "Academy Graduate", desc: "Complete Level 01: Neon Academy" },
    { id: "high_scorer", title: "Neon Legend", desc: "Score 2,500+ points in a single run" },
    { id: "champion", title: "Hypernova Champion", desc: "Complete all 5 neon circuits" },
  ];

  const Storage = {
    key: "neon_drift_save_v1",

    load() {
      const defaults = {
        bestTimes: {},
        bestScores: {},
        unlockedLevel: 0,
        completedLevels: [],
        achievements: [],
        stats: { totalDrifts: 0, totalBoosts: 0, bestSingleScore: 0 },
        musicOn: true,
        sfxOn: true,
      };
      try {
        const raw = window.localStorage.getItem(this.key);
        if (!raw) return defaults;
        const data = JSON.parse(raw);
        return {
          bestTimes: data.bestTimes || {},
          bestScores: data.bestScores || {},
          unlockedLevel: typeof data.unlockedLevel === "number" ? data.unlockedLevel : 0,
          completedLevels: Array.isArray(data.completedLevels) ? data.completedLevels : [],
          achievements: Array.isArray(data.achievements) ? data.achievements : [],
          stats: {
            totalDrifts: data.stats?.totalDrifts || 0,
            totalBoosts: data.stats?.totalBoosts || 0,
            bestSingleScore: data.stats?.bestSingleScore || 0,
          },
          musicOn: data.musicOn !== false,
          sfxOn: data.sfxOn !== false,
        };
      } catch {
        return defaults;
      }
    },

    save(data) {
      try {
        window.localStorage.setItem(this.key, JSON.stringify(data));
      } catch {
        // Ignore quota / privacy mode errors cleanly
      }
    },
  };

  /* --------------------------------------------------------------------------
     5. InputManager — Keyboard & Multi-Touch Unified Controls
     -------------------------------------------------------------------------- */
  class InputManager {
    constructor(touchRoot) {
      this.touchRoot = touchRoot;
      this.keys = new Set();
      this.touchState = {
        left: false,
        right: false,
        throttle: false,
        brake: false,
        drift: false,
        boost: false,
      };
      this.activePointers = new Map();
      this.handlers = {
        pause: null,
        restart: null,
        mute: null,
        start: null,
      };

      this._onKeyDown = this._onKeyDown.bind(this);
      this._onKeyUp = this._onKeyUp.bind(this);
      this._onBlur = this._onBlur.bind(this);
      this._onPointerDown = this._onPointerDown.bind(this);
      this._onPointerEnd = this._onPointerEnd.bind(this);
    }

    attach() {
      window.addEventListener("keydown", this._onKeyDown, { passive: false });
      window.addEventListener("keyup", this._onKeyUp);
      window.addEventListener("blur", this._onBlur);

      if (this.touchRoot) {
        const buttons = this.touchRoot.querySelectorAll("[data-control]");
        buttons.forEach((btn) => {
          btn.addEventListener("pointerdown", this._onPointerDown);
          btn.addEventListener("pointerup", this._onPointerEnd);
          btn.addEventListener("pointercancel", this._onPointerEnd);
          btn.addEventListener("pointerleave", this._onPointerEnd);
        });
      }
    }

    detach() {
      window.removeEventListener("keydown", this._onKeyDown);
      window.removeEventListener("keyup", this._onKeyUp);
      window.removeEventListener("blur", this._onBlur);
    }

    reset() {
      this.keys.clear();
      this.activePointers.clear();
      for (const k of Object.keys(this.touchState)) {
        this.touchState[k] = false;
      }
      if (this.touchRoot) {
        this.touchRoot.querySelectorAll(".touch-btn.active").forEach((el) => {
          el.classList.remove("active");
        });
      }
    }

    _onKeyDown(e) {
      const code = e.code;
      const prevented = ["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Space"];
      if (prevented.includes(code)) e.preventDefault();

      if (!e.repeat) {
        if ((code === "KeyP" || code === "Escape") && this.handlers.pause) {
          this.handlers.pause();
          return;
        }
        if (code === "KeyR" && this.handlers.restart) {
          this.handlers.restart();
          return;
        }
        if (code === "KeyM" && this.handlers.mute) {
          this.handlers.mute();
          return;
        }
        if (code === "Enter" && this.handlers.start) {
          this.handlers.start();
          return;
        }
      }
      this.keys.add(code);
    }

    _onKeyUp(e) {
      this.keys.delete(e.code);
    }

    _onBlur() {
      this.reset();
    }

    _onPointerDown(e) {
      e.preventDefault();
      const btn = e.currentTarget;
      const control = btn.dataset.control;
      if (!control) return;
      this.activePointers.set(e.pointerId, { control, btn });
      this.touchState[control] = true;
      btn.classList.add("active");
      if (navigator.vibrate) {
        try { navigator.vibrate(10); } catch { }
      }
      try {
        btn.setPointerCapture(e.pointerId);
      } catch {
        // Safe fallback if pointer capture unavailable
      }
    }

    _onPointerEnd(e) {
      const entry = this.activePointers.get(e.pointerId);
      if (!entry) return;
      this.activePointers.delete(e.pointerId);
      // Only deactivate control if no other finger holds the same control
      let stillHeld = false;
      for (const item of this.activePointers.values()) {
        if (item.control === entry.control) {
          stillHeld = true;
          break;
        }
      }
      if (!stillHeld) {
        this.touchState[entry.control] = false;
        entry.btn.classList.remove("active");
      }
    }

    read() {
      const left = this.keys.has("ArrowLeft") || this.keys.has("KeyA") || this.touchState.left;
      const right = this.keys.has("ArrowRight") || this.keys.has("KeyD") || this.touchState.right;
      const throttle = this.keys.has("ArrowUp") || this.keys.has("KeyW") || this.touchState.throttle;
      const brake = this.keys.has("ArrowDown") || this.keys.has("KeyS") || this.touchState.brake;
      const drift = this.keys.has("Space") || this.touchState.drift;
      const boost = this.keys.has("ShiftLeft") || this.keys.has("ShiftRight") || this.keys.has("KeyB") || this.touchState.boost;

      return {
        steer: (right ? 1 : 0) - (left ? 1 : 0),
        throttle,
        brake,
        drift,
        boost,
      };
    }

    static isTouchDevice() {
      return (
        window.matchMedia("(pointer: coarse)").matches ||
        "ontouchstart" in window ||
        navigator.maxTouchPoints > 0
      );
    }
  }

  /* --------------------------------------------------------------------------
     6. AudioEngine — Procedural Web Audio SFX & Synthwave Music Sequencer
     -------------------------------------------------------------------------- */
  class AudioEngine {
    constructor(musicOn, sfxOn) {
      this.ctx = null;
      this.masterGain = null;
      this.musicGain = null;
      this.sfxGain = null;

      this.musicOn = musicOn;
      this.sfxOn = sfxOn;
      this.unlocked = false;

      // Continuous synth nodes
      this.engineOsc = null;
      this.engineOscSub = null;
      this.engineFilter = null;
      this.engineGain = null;

      this.screechFilter = null;
      this.screechGain = null;

      // Sequencer
      this.bpm = 118;
      this.stepIndex = 0;
      this.stepAccum = 0;
      this.musicPlaying = false;
    }

    unlock() {
      if (this.unlocked) {
        if (this.ctx && this.ctx.state === "suspended") {
          this.ctx.resume().catch(() => { });
        }
        return;
      }

      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;

      try {
        this.ctx = new AudioCtx();
        this.masterGain = this.ctx.createGain();
        this.masterGain.gain.value = 0.72;
        this.masterGain.connect(this.ctx.destination);

        this.musicGain = this.ctx.createGain();
        this.musicGain.gain.value = this.musicOn ? 0.34 : 0;
        this.musicGain.connect(this.masterGain);

        this.sfxGain = this.ctx.createGain();
        this.sfxGain.gain.value = this.sfxOn ? 0.65 : 0;
        this.sfxGain.connect(this.masterGain);

        this._initEngineNodes();
        this._initScreechNode();

        if (this.ctx.state === "suspended") {
          this.ctx.resume().catch(() => { });
        }
        this.unlocked = true;
      } catch {
        this.unlocked = false;
      }
    }

    _initEngineNodes() {
      this.engineOsc = this.ctx.createOscillator();
      this.engineOscSub = this.ctx.createOscillator();
      this.engineFilter = this.ctx.createBiquadFilter();
      this.engineGain = this.ctx.createGain();

      this.engineOsc.type = "sawtooth";
      this.engineOscSub.type = "triangle";
      this.engineOsc.frequency.value = 62;
      this.engineOscSub.frequency.value = 31;

      this.engineFilter.type = "lowpass";
      this.engineFilter.frequency.value = 260;
      this.engineFilter.Q.value = 2.4;

      this.engineGain.gain.value = 0;

      this.engineOsc.connect(this.engineFilter);
      this.engineOscSub.connect(this.engineFilter);
      this.engineFilter.connect(this.engineGain);
      this.engineGain.connect(this.sfxGain);

      this.engineOsc.start();
      this.engineOscSub.start();
    }

    _initScreechNode() {
      const bufferSize = this.ctx.sampleRate * 1.5;
      const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      for (let i = 0; i < bufferSize; i++) {
        output[i] = Math.random() * 2 - 1;
      }

      const noise = this.ctx.createBufferSource();
      noise.buffer = noiseBuffer;
      noise.loop = true;

      this.screechFilter = this.ctx.createBiquadFilter();
      this.screechFilter.type = "bandpass";
      this.screechFilter.frequency.value = 1400;
      this.screechFilter.Q.value = 5.5;

      this.screechGain = this.ctx.createGain();
      this.screechGain.gain.value = 0;

      noise.connect(this.screechFilter);
      this.screechFilter.connect(this.screechGain);
      this.screechGain.connect(this.sfxGain);
      noise.start();
    }

    setMusicEnabled(enabled) {
      this.musicOn = enabled;
      if (this.musicGain && this.ctx) {
        this.musicGain.gain.setTargetAtTime(enabled ? 0.34 : 0, this.ctx.currentTime, 0.05);
      }
    }

    setSfxEnabled(enabled) {
      this.sfxOn = enabled;
      if (this.sfxGain && this.ctx) {
        this.sfxGain.gain.setTargetAtTime(enabled ? 0.65 : 0, this.ctx.currentTime, 0.04);
      }
    }

    setBpm(bpm) {
      this.bpm = bpm;
    }

    setMusicPlaying(playing) {
      this.musicPlaying = playing;
      if (!playing) {
        this.stepAccum = 0;
      }
    }

    updateContinuous(dt, active, speedRatio, driftIntensity, boosting) {
      if (!this.unlocked || !this.ctx) return;
      const now = this.ctx.currentTime;

      if (active && this.sfxOn) {
        const clampedSpeed = MathUtil.clamp(speedRatio, 0, 1.45);
        const baseFreq = 58 + clampedSpeed * 128 + (boosting ? 42 : 0);
        this.engineOsc.frequency.setTargetAtTime(baseFreq, now, 0.05);
        this.engineOscSub.frequency.setTargetAtTime(baseFreq * 0.5, now, 0.05);
        this.engineFilter.frequency.setTargetAtTime(220 + clampedSpeed * 680 + (boosting ? 350 : 0), now, 0.06);
        this.engineGain.gain.setTargetAtTime(0.055 + clampedSpeed * 0.055 + (boosting ? 0.03 : 0), now, 0.06);

        const screechLvl = MathUtil.clamp(driftIntensity, 0, 1) * 0.095;
        this.screechFilter.frequency.setTargetAtTime(1180 + driftIntensity * 520, now, 0.05);
        this.screechGain.gain.setTargetAtTime(screechLvl, now, 0.04);
      } else {
        this.engineGain.gain.setTargetAtTime(0, now, 0.08);
        this.screechGain.gain.setTargetAtTime(0, now, 0.06);
      }

      // Procedural 16th-note synthwave sequencer
      if (this.musicPlaying && this.musicOn && this.ctx.state === "running") {
        const stepDur = 60 / this.bpm / 4;
        this.stepAccum += dt;
        while (this.stepAccum >= stepDur) {
          this.stepAccum -= stepDur;
          this._playMusicStep(this.stepIndex);
          this.stepIndex = (this.stepIndex + 1) % 32;
        }
      }
    }

    _playMusicStep(step) {
      const now = this.ctx.currentTime;
      // Dark synthwave minor bass progression: A1 -> F1 -> G1 -> E1
      const bar = Math.floor(step / 8);
      const bassRoots = [55.0, 43.65, 49.0, 41.2];
      const root = bassRoots[bar % 4];
      const octaveMult = step % 2 === 1 ? 2 : 1;

      // Rolling bass pulse on every 8th/16th
      const bassOsc = this.ctx.createOscillator();
      const bassFilter = this.ctx.createBiquadFilter();
      const bassEnv = this.ctx.createGain();

      bassOsc.type = "sawtooth";
      bassOsc.frequency.setValueAtTime(root * octaveMult, now);
      bassFilter.type = "lowpass";
      bassFilter.frequency.setValueAtTime(step % 4 === 0 ? 520 : 320, now);
      bassFilter.frequency.exponentialRampToValueAtTime(110, now + 0.14);

      bassEnv.gain.setValueAtTime(0.0001, now);
      bassEnv.gain.linearRampToValueAtTime(step % 2 === 0 ? 0.20 : 0.12, now + 0.01);
      bassEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.15);

      bassOsc.connect(bassFilter);
      bassFilter.connect(bassEnv);
      bassEnv.connect(this.musicGain);
      bassOsc.start(now);
      bassOsc.stop(now + 0.16);

      // Soft punch kick on quarter notes
      if (step % 4 === 0) {
        const kick = this.ctx.createOscillator();
        const kEnv = this.ctx.createGain();
        kick.type = "sine";
        kick.frequency.setValueAtTime(132, now);
        kick.frequency.exponentialRampToValueAtTime(38, now + 0.11);
        kEnv.gain.setValueAtTime(0.32, now);
        kEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.13);
        kick.connect(kEnv);
        kEnv.connect(this.musicGain);
        kick.start(now);
        kick.stop(now + 0.14);
      }

      // Shimmering arpeggio lead on select off-beats
      const arpPattern = [0, 3, 7, 12, 7, 3, 10, 7];
      if (step % 2 === 0) {
        const semi = arpPattern[(step / 2) % arpPattern.length];
        const freq = root * 4 * Math.pow(2, semi / 12);
        const lead = this.ctx.createOscillator();
        const lEnv = this.ctx.createGain();
        lead.type = "triangle";
        lead.frequency.setValueAtTime(freq, now);
        lEnv.gain.setValueAtTime(0.0001, now);
        lEnv.gain.linearRampToValueAtTime(0.055, now + 0.012);
        lEnv.gain.exponentialRampToValueAtTime(0.0001, now + 0.19);
        lead.connect(lEnv);
        lEnv.connect(this.musicGain);
        lead.start(now);
        lead.stop(now + 0.2);
      }
    }

    _playTone(freqStart, freqEnd, duration, type, volume) {
      if (!this.unlocked || !this.sfxOn || !this.ctx) return;
      const now = this.ctx.currentTime;
      const osc = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freqStart, now);
      if (freqEnd !== freqStart) {
        osc.frequency.exponentialRampToValueAtTime(Math.max(20, freqEnd), now + duration);
      }
      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(volume, now + 0.012);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);
      osc.connect(gain);
      gain.connect(this.sfxGain);
      osc.start(now);
      osc.stop(now + duration + 0.02);
    }

    playCountdown(isGo) {
      if (isGo) {
        this._playTone(523.25, 1046.5, 0.34, "sawtooth", 0.2);
        this._playTone(659.25, 1318.5, 0.34, "triangle", 0.14);
      } else {
        this._playTone(440, 440, 0.14, "square", 0.12);
      }
    }

    playBoost() {
      this._playTone(180, 760, 0.28, "sawtooth", 0.16);
      this._playTone(90, 220, 0.32, "sine", 0.22);
    }

    playPickup() {
      this._playTone(587.33, 880, 0.11, "triangle", 0.18);
      setTimeout(() => this._playTone(880, 1174.66, 0.16, "triangle", 0.16), 60);
    }

    playSpeedPad() {
      this._playTone(320, 960, 0.2, "sine", 0.16);
    }

    playDriftBank(mult) {
      const base = 392 + Math.min(mult, 5) * 65;
      this._playTone(base, base * 1.25, 0.18, "triangle", 0.14);
    }

    playWallScrape() {
      this._playTone(180, 82, 0.1, "sawtooth", 0.11);
    }

    playHit() {
      this._playTone(150, 36, 0.32, "sawtooth", 0.34);
      this._playTone(92, 28, 0.36, "sine", 0.38);
    }

    playLap(finalLap) {
      const notes = finalLap ? [523, 659, 784, 1046] : [440, 554, 659];
      notes.forEach((n, idx) => {
        setTimeout(() => this._playTone(n, n, 0.15, "triangle", 0.16), idx * 75);
      });
    }

    playVictory() {
      const chord = [523.25, 659.25, 783.99, 1046.5, 1318.5];
      chord.forEach((f, idx) => {
        setTimeout(() => this._playTone(f, f * 1.01, 0.38, "triangle", 0.18), idx * 85);
      });
    }

    playGameOver() {
      this._playTone(260, 58, 0.55, "sawtooth", 0.22);
      setTimeout(() => this._playTone(165, 42, 0.65, "triangle", 0.2), 140);
    }

    playUiClick() {
      this._playTone(660, 920, 0.06, "triangle", 0.09);
    }
  }

  /* --------------------------------------------------------------------------
     7. TrackBuilder — Closed Catmull-Rom Spline, Normals & Exact Projection
     -------------------------------------------------------------------------- */
  const TrackBuilder = {
    catmullRom(p0, p1, p2, p3, t) {
      const t2 = t * t;
      const t3 = t2 * t;
      return [
        0.5 * (
          2 * p1[0] +
          (-p0[0] + p2[0]) * t +
          (2 * p0[0] - 5 * p1[0] + 4 * p2[0] - p3[0]) * t2 +
          (-p0[0] + 3 * p1[0] - 3 * p2[0] + p3[0]) * t3
        ),
        0.5 * (
          2 * p1[1] +
          (-p0[1] + p2[1]) * t +
          (2 * p0[1] - 5 * p1[1] + 4 * p2[1] - p3[1]) * t2 +
          (-p0[1] + 3 * p1[1] - 3 * p2[1] + p3[1]) * t3
        ),
      ];
    },

    build(def) {
      const pts = def.controlPoints;
      const n = pts.length;
      const samplesPerSeg = 26;
      const raw = [];

      for (let i = 0; i < n; i++) {
        const p0 = pts[(i - 1 + n) % n];
        const p1 = pts[i];
        const p2 = pts[(i + 1) % n];
        const p3 = pts[(i + 2) % n];
        for (let s = 0; s < samplesPerSeg; s++) {
          raw.push(this.catmullRom(p0, p1, p2, p3, s / samplesPerSeg));
        }
      }

      const count = raw.length;
      const points = [];
      const cumDist = [0];
      let totalLength = 0;
      let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity;

      for (let i = 0; i < count; i++) {
        const prev = raw[(i - 1 + count) % count];
        const curr = raw[i];
        const next = raw[(i + 1) % count];

        if (i > 0) {
          totalLength += Math.hypot(curr[0] - prev[0], curr[1] - prev[1]);
          cumDist.push(totalLength);
        }

        const tx = next[0] - prev[0];
        const ty = next[1] - prev[1];
        const tLen = Math.hypot(tx, ty) || 1;
        const dx = tx / tLen;
        const dy = ty / tLen;
        // Left/right outward normal perpendicular to tangent
        const nx = -dy;
        const ny = dx;

        points.push({
          x: curr[0],
          y: curr[1],
          tx: dx,
          ty: dy,
          nx,
          ny,
          angle: Math.atan2(dy, dx),
          s: i === 0 ? 0 : totalLength,
        });

        minX = Math.min(minX, curr[0]);
        maxX = Math.max(maxX, curr[0]);
        minY = Math.min(minY, curr[1]);
        maxY = Math.max(maxY, curr[1]);
      }

      totalLength += Math.hypot(raw[0][0] - raw[count - 1][0], raw[0][1] - raw[count - 1][1]);

      const hw = def.trackHalfWidth;

      const sampleAtFraction = (frac) => {
        const wrapped = ((frac % 1) + 1) % 1;
        const targetS = wrapped * totalLength;
        for (let i = 0; i < count; i++) {
          const pA = points[i];
          const pB = points[(i + 1) % count];
          const sA = pA.s;
          const sB = i === count - 1 ? totalLength : pB.s;
          if (targetS >= sA && targetS <= sB) {
            const u = sB > sA ? (targetS - sA) / (sB - sA) : 0;
            const x = MathUtil.lerp(pA.x, pB.x, u);
            const y = MathUtil.lerp(pA.y, pB.y, u);
            const tx = MathUtil.lerp(pA.tx, pB.tx, u);
            const ty = MathUtil.lerp(pA.ty, pB.ty, u);
            const len = Math.hypot(tx, ty) || 1;
            const utx = tx / len;
            const uty = ty / len;
            return {
              x, y,
              tx: utx, ty: uty,
              nx: -uty, ny: utx,
              angle: Math.atan2(uty, utx),
              s: targetS,
            };
          }
        }
        return points[0];
      };

      const pickups = def.boostPickups.map((p, idx) => {
        const anchor = sampleAtFraction(p.t);
        return {
          id: idx,
          x: anchor.x + anchor.nx * p.offset,
          y: anchor.y + anchor.ny * p.offset,
          radius: CONFIG.PICKUPS.radius,
          active: true,
          respawnTimer: 0,
        };
      });

      const speedPads = def.speedPads.map((sp) => {
        const anchor = sampleAtFraction(sp.t);
        return {
          x: anchor.x + anchor.nx * sp.offset,
          y: anchor.y + anchor.ny * sp.offset,
          angle: anchor.angle,
          halfLen: 40,
          halfWid: 30,
          cooldown: 0,
        };
      });

      // Exactly 2 obstacles per level initialized with live runtime state
      const obstacles = def.obstacles.map((obs, idx) => {
        const anchor = sampleAtFraction(obs.t);
        return {
          id: idx,
          ...obs,
          baseX: anchor.x,
          baseY: anchor.y,
          tx: anchor.tx,
          ty: anchor.ty,
          nx: anchor.nx,
          ny: anchor.ny,
          trackAngle: anchor.angle,
          // Dynamic geometry updated each physics tick
          x: anchor.x + anchor.nx * (obs.offset || 0),
          y: anchor.y + anchor.ny * (obs.offset || 0),
          angle: anchor.angle + (obs.angleOffset || 0),
          currentRadius: obs.radius || obs.minRadius || 20,
          hitFlash: 0,
        };
      });

      // Deterministic seeded PRNG so each circuit's futuristic skyline is consistent
      let seed = (def.id + 1) * 9301 + 49297;
      const rand = () => {
        seed = (seed * 9301 + 49297) % 233280;
        return seed / 233280;
      };

      // Sector checkpoint anchor markers (matches PhysicsEngine 1, 2, 3 sectors)
      const sectorLines = [
        { label: "S1", ...sampleAtFraction(0.275) },
        { label: "S2", ...sampleAtFraction(0.525) },
        { label: "S3", ...sampleAtFraction(0.80) },
      ];

      // Painted directional chevron arrows guiding driver sightlines
      const chevrons = [];
      for (let f = 0.04; f < 0.96; f += 0.08) {
        chevrons.push(sampleAtFraction(f));
      }

      // Roadside neon light pylons casting soft glow pools onto asphalt edges
      const lightPosts = [];
      const postStep = Math.max(12, Math.floor(count / 18));
      for (let i = 0; i < count; i += postStep) {
        const p = points[i];
        const side = (Math.floor(i / postStep) % 2 === 0) ? 1 : -1;
        lightPosts.push({
          x: p.x + p.nx * (hw + 22) * side,
          y: p.y + p.ny * (hw + 22) * side,
          roadX: p.x + p.nx * (hw - 8) * side,
          roadY: p.y + p.ny * (hw - 8) * side,
          angle: p.angle,
          side,
          color: side === 1 ? def.palette.primary : def.palette.secondary,
        });
      }

      // Futuristic skyscraper rooftops placed safely outside the track deck
      const buildings = [];
      const padBound = hw + 380;
      const bMinX = minX - padBound;
      const bMaxX = maxX + padBound;
      const bMinY = minY - padBound;
      const bMaxY = maxY + padBound;
      for (let attempt = 0; attempt < 220 && buildings.length < 44; attempt++) {
        const bx = MathUtil.lerp(bMinX, bMaxX, rand());
        const by = MathUtil.lerp(bMinY, bMaxY, rand());
        const bw = 64 + rand() * 116;
        const bh = 64 + rand() * 116;
        const bRadius = Math.hypot(bw, bh) * 0.52;

        // Guarantee generous clearance from every road segment
        let safe = true;
        for (let i = 0; i < count; i += 4) {
          const p = points[i];
          const minAllowed = hw + bRadius + 46;
          if (MathUtil.distSq(bx, by, p.x, p.y) < minAllowed * minAllowed) {
            safe = false;
            break;
          }
        }
        if (!safe) continue;

        // Prevent overlapping neighboring rooftops
        for (const other of buildings) {
          const d = bRadius + other.radius + 14;
          if (MathUtil.distSq(bx, by, other.x, other.y) < d * d) {
            safe = false;
            break;
          }
        }
        if (!safe) continue;

        const accentPick = rand();
        buildings.push({
          x: bx,
          y: by,
          w: bw,
          h: bh,
          radius: bRadius,
          heightTier: 1 + Math.floor(rand() * 3),
          angle: (rand() - 0.5) * 0.16,
          color: accentPick > 0.62 ? def.palette.secondary : accentPick > 0.25 ? def.palette.primary : def.palette.accent,
          beaconPhase: rand() * Math.PI * 2,
          hasHelipad: rand() > 0.72 && bw > 95 && bh > 95,
          windowSeed: Math.floor(rand() * 999),
        });
      }

      return {
        def,
        points,
        count,
        halfWidth: hw,
        totalLength,
        bounds: {
          minX: minX - hw - 80,
          maxX: maxX + hw + 80,
          minY: minY - hw - 80,
          maxY: maxY + hw + 80,
        },
        start: points[0],
        pickups,
        speedPads,
        obstacles,
        sectorLines,
        chevrons,
        lightPosts,
        buildings,
        sampleAtFraction,

        /** Finds exact closest point on the closed track spline to (px, py). */
        projectPoint(px, py) {
          let bestDistSq = Infinity;
          let best = null;

          for (let i = 0; i < count; i++) {
            const a = points[i];
            const b = points[(i + 1) % count];
            const res = MathUtil.closestPointOnSegment(px, py, a.x, a.y, b.x, b.y);
            if (res.distSq < bestDistSq) {
              bestDistSq = res.distSq;
              const segS = i === count - 1 ? totalLength - a.s : b.s - a.s;
              const tx = b.x - a.x;
              const ty = b.y - a.y;
              const len = Math.hypot(tx, ty) || 1;
              const utx = tx / len;
              const uty = ty / len;
              const nx = -uty;
              const ny = utx;
              const signedOffset = res.dx * nx + res.dy * ny;
              best = {
                cx: res.cx,
                cy: res.cy,
                dx: res.dx,
                dy: res.dy,
                nx,
                ny,
                dist: Math.sqrt(res.distSq),
                signedOffset,
                s: a.s + res.t * segS,
                fraction: (a.s + res.t * segS) / totalLength,
                tangentAngle: Math.atan2(uty, utx),
              };
            }
          }
          return best;
        },
      };
    },
  };

  /* --------------------------------------------------------------------------
     8. ParticleSystem — Skid Marks, Sparks, Nitro Flames & Shockwaves
     -------------------------------------------------------------------------- */
  class ParticleSystem {
    constructor() {
      this.particles = [];
      this.skids = [];
      this.rings = [];
      this.popups = [];
    }

    clear() {
      this.particles.length = 0;
      this.skids.length = 0;
      this.rings.length = 0;
      this.popups.length = 0;
    }

    addSkid(x1, y1, x2, y2, color, alpha) {
      if (this.skids.length >= CONFIG.PARTICLES.maxSkids) {
        this.skids.shift();
      }
      this.skids.push({ x1, y1, x2, y2, color, alpha, life: 1 });
    }

    spawnBurst(x, y, count, speedMin, speedMax, color, lifeMin, lifeMax, sizeMin, sizeMax) {
      for (let i = 0; i < count; i++) {
        if (this.particles.length >= CONFIG.PARTICLES.maxParticles) {
          this.particles.shift();
        }
        const a = Math.random() * Math.PI * 2;
        const spd = MathUtil.lerp(speedMin, speedMax, Math.random());
        this.particles.push({
          x,
          y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          life: MathUtil.lerp(lifeMin, lifeMax, Math.random()),
          maxLife: lifeMax,
          size: MathUtil.lerp(sizeMin, sizeMax, Math.random()),
          color,
        });
      }
    }

    spawnDirectionalBurst(x, y, nx, ny, count, speedMin, speedMax, color, lifeMin, lifeMax, sizeMin, sizeMax) {
      const baseAngle = Math.atan2(ny, nx);
      for (let i = 0; i < count; i++) {
        if (this.particles.length >= CONFIG.PARTICLES.maxParticles) {
          this.particles.shift();
        }
        const a = baseAngle + (Math.random() - 0.5) * 1.45;
        const spd = MathUtil.lerp(speedMin, speedMax, Math.random());
        this.particles.push({
          x,
          y,
          vx: Math.cos(a) * spd,
          vy: Math.sin(a) * spd,
          life: MathUtil.lerp(lifeMin, lifeMax, Math.random()),
          maxLife: lifeMax,
          size: MathUtil.lerp(sizeMin, sizeMax, Math.random()),
          color,
        });
      }
    }

    spawnExhaust(x, y, angle, color, size, speed) {
      if (this.particles.length >= CONFIG.PARTICLES.maxParticles) {
        this.particles.shift();
      }
      const spread = (Math.random() - 0.5) * 0.42;
      this.particles.push({
        x,
        y,
        vx: Math.cos(angle + Math.PI + spread) * speed,
        vy: Math.sin(angle + Math.PI + spread) * speed,
        life: 0.22 + Math.random() * 0.16,
        maxLife: 0.38,
        size,
        color,
      });
    }

    spawnRing(x, y, radiusStart, radiusEnd, color) {
      this.rings.push({
        x,
        y,
        r: radiusStart,
        rEnd: radiusEnd,
        color,
        life: 0.45,
        maxLife: 0.45,
      });
    }

    spawnPopup(x, y, text, color = "#00f0ff") {
      if (this.popups.length >= 16) this.popups.shift();
      this.popups.push({
        x,
        y,
        text,
        color,
        life: 1.05,
        maxLife: 1.05,
      });
    }

    update(dt) {
      for (let i = this.particles.length - 1; i >= 0; i--) {
        const p = this.particles[i];
        p.life -= dt;
        if (p.life <= 0) {
          this.particles.splice(i, 1);
          continue;
        }
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.vx *= 0.94;
        p.vy *= 0.94;
      }

      for (let i = this.skids.length - 1; i >= 0; i--) {
        const s = this.skids[i];
        s.life -= dt * 0.085;
        if (s.life <= 0) this.skids.splice(i, 1);
      }

      for (let i = this.rings.length - 1; i >= 0; i--) {
        const r = this.rings[i];
        r.life -= dt;
        if (r.life <= 0) {
          this.rings.splice(i, 1);
          continue;
        }
        const t = 1 - r.life / r.maxLife;
        r.r = MathUtil.lerp(r.r, r.rEnd, t * 0.35 + 0.08);
      }

      for (let i = this.popups.length - 1; i >= 0; i--) {
        const pop = this.popups[i];
        pop.life -= dt;
        if (pop.life <= 0) {
          this.popups.splice(i, 1);
          continue;
        }
        pop.y -= 34 * dt;
      }
    }
  }

  /* --------------------------------------------------------------------------
     9. GameState — Centralized State Container
     -------------------------------------------------------------------------- */
  function createCarState(startPoint) {
    return {
      x: startPoint.x - startPoint.tx * 28,
      y: startPoint.y - startPoint.ty * 28,
      vx: 0,
      vy: 0,
      angle: startPoint.angle,
      angularVel: 0,
      steerVisual: 0,
      currentGrip: CONFIG.CAR.normalGrip,
      driftHeat: 0,
      bodyRoll: 0,
      pitch: 0,
      wasDriftInput: false,
      reversing: false,
      speed: 0,
      forwardSpeed: 0,
      lateralSpeed: 0,
      slipAngle: 0,
      drifting: false,
      boosting: false,
      braking: false,
      boost: CONFIG.CAR.startBoost,
      shield: CONFIG.CAR.maxShield,
      invulnTimer: 0,
      speedPadBoostTimer: 0,
      prevRearLeft: null,
      prevRearRight: null,
      boostTrail: [],
      wallScrapeCooldown: 0,
      trackFraction: 0.995,
    };
  }

  function createGameState(saveData) {
    return {
      mode: "menu", // menu | countdown | playing | paused | levelComplete | gameOver
      selectedLevel: 0,
      track: null,
      car: null,
      worldTime: 0,
      raceTime: 0,
      countdownTimer: 0,
      lastCountdownInt: 4,

      lap: 1,
      checkpointMask: 0, // bitmask for sectors 1, 2, 3
      score: 0,
      activeDriftPoints: 0,
      activeDriftBoostEarned: 0,
      driftTime: 0,
      driftGraceTimer: 0,
      driftMult: 1.0,
      maxDriftBank: 0,

      newRecord: false,
      impactVignette: 0,
      sceneFade: 0,
      academy: { steered: false, drifted: false, boosted: false },
      toastText: "",
      toastType: "info",
      toastTimer: 0,

      camera: {
        x: 0,
        y: 0,
        zoom: CONFIG.CAMERA.baseZoomDesktop,
        shake: 0,
        menuOrbitPhase: 0,
      },

      save: saveData,
    };
  }

  /* --------------------------------------------------------------------------
     10. PhysicsEngine — Drift Dynamics, Boost Collection & Exact Collisions
     -------------------------------------------------------------------------- */
  const PhysicsEngine = {
    updateObstacles(track, t) {
      for (let i = 0; i < track.obstacles.length; i++) {
        const obs = track.obstacles[i];
        if (obs.hitFlash > 0) obs.hitFlash = Math.max(0, obs.hitFlash - CONFIG.FIXED_DT * 3.5);

        if (obs.type === "pylon") {
          obs.x = obs.baseX + obs.nx * (obs.offset || 0);
          obs.y = obs.baseY + obs.ny * (obs.offset || 0);
          obs.currentRadius = obs.radius;
        } else if (obs.type === "barrier") {
          obs.x = obs.baseX + obs.nx * (obs.offset || 0);
          obs.y = obs.baseY + obs.ny * (obs.offset || 0);
          obs.angle = obs.trackAngle + (obs.angleOffset || 0);
        } else if (obs.type === "sweeper") {
          const swing = Math.sin(t * obs.speed + (obs.phase || 0)) * obs.amplitude;
          obs.x = obs.baseX + obs.nx * swing;
          obs.y = obs.baseY + obs.ny * swing;
          obs.angle = obs.trackAngle;
        } else if (obs.type === "rotator") {
          obs.x = obs.baseX + obs.nx * (obs.offset || 0);
          obs.y = obs.baseY + obs.ny * (obs.offset || 0);
          obs.angle = (obs.phase || 0) + t * obs.angularSpeed;
        } else if (obs.type === "pulse") {
          obs.x = obs.baseX + obs.nx * (obs.offset || 0);
          obs.y = obs.baseY + obs.ny * (obs.offset || 0);
          const wave = (Math.sin(t * obs.speed + (obs.phase || 0)) + 1) * 0.5;
          // Sharp surge near peak with clear telegraph warning
          const shaped = Math.pow(wave, 1.8);
          obs.currentRadius = MathUtil.lerp(obs.minRadius, obs.maxRadius, shaped);
        }
      }
    },

    getObstacleSegments(obs) {
      if (obs.type === "barrier" || obs.type === "sweeper") {
        const dx = Math.cos(obs.angle) * obs.halfLength;
        const dy = Math.sin(obs.angle) * obs.halfLength;
        return [{ x1: obs.x - dx, y1: obs.y - dy, x2: obs.x + dx, y2: obs.y + dy, radius: obs.thickness }];
      }
      if (obs.type === "rotator") {
        const dx = Math.cos(obs.angle) * obs.armLength;
        const dy = Math.sin(obs.angle) * obs.armLength;
        if (obs.doubleEnded) {
          return [{ x1: obs.x - dx, y1: obs.y - dy, x2: obs.x + dx, y2: obs.y + dy, radius: obs.thickness }];
        }
        return [{ x1: obs.x, y1: obs.y, x2: obs.x + dx, y2: obs.y + dy, radius: obs.thickness }];
      }
      return [];
    },

    step(state, input, particles, audio, callbacks, dt) {
      const car = state.car;
      const track = state.track;
      const C = CONFIG.CAR;

      state.raceTime += dt;
      if (track.def.timeLimit && state.raceTime >= track.def.timeLimit) {
        callbacks.showToast("TIME EXPIRED", "danger");
        callbacks.onGameOver();
        return;
      }
      this.updateObstacles(track, state.worldTime);

      if (car.invulnTimer > 0) car.invulnTimer = Math.max(0, car.invulnTimer - dt);
      if (car.wallScrapeCooldown > 0) car.wallScrapeCooldown = Math.max(0, car.wallScrapeCooldown - dt);
      if (car.speedPadBoostTimer > 0) car.speedPadBoostTimer = Math.max(0, car.speedPadBoostTimer - dt);

      // Forward & right unit vectors from current heading
      const fx = Math.cos(car.angle);
      const fy = Math.sin(car.angle);
      const rx = -fy;
      const ry = fx;

      // Project velocity into local car frame
      let vFwd = car.vx * fx + car.vy * fy;
      let vLat = car.vx * rx + car.vy * ry;

      // Boost state (requires minBoostToStart to ignite; runs smoothly until released or depleted)
      const wasBoosting = car.boosting;
      const canStartBoost = car.boost >= C.minBoostToStart || wasBoosting;
      const wantsBoost = input.boost && car.boost > 0.5 && canStartBoost;
      car.boosting = wantsBoost || car.speedPadBoostTimer > 0;
      if (wantsBoost && !wasBoosting) {
        audio.playBoost();
        state.camera.shake = Math.max(state.camera.shake, 0.28);
        particles.spawnRing(car.x, car.y, 12, 62, "#ffb800");
        particles.spawnPopup(car.x, car.y - 30, "NITRO!", "#ffb800");
      }
      if (wantsBoost) {
        car.boost = Math.max(0, car.boost - C.boostBurnRate * dt);
      }

      const lvlSpeedMult = track.def.speedMult || 1;
      const maxSpd = C.maxSpeed * lvlSpeedMult * (car.boosting ? C.boostSpeedMult : 1);
      const accel = C.accel * lvlSpeedMult * (car.boosting ? C.boostAccelMult : 1);

      // Longitudinal torque curve acceleration / progressive braking
      const speedNorm = MathUtil.clamp(Math.abs(vFwd) / maxSpd, 0, 1);
      // Punchy low-end launch torque tapering smoothly near top speed
      const torqueCurve = car.boosting ? 1.0 : MathUtil.lerp(1.22, 0.72, speedNorm * speedNorm);
      car.braking = input.brake && vFwd > 25;
      car.reversing = input.brake && vFwd < -8;

      if (input.throttle || car.boosting) {
        vFwd += accel * torqueCurve * dt;
        car.pitch = MathUtil.lerp(car.pitch, car.boosting ? -1 : -0.55, 8 * dt);
      } else if (input.brake) {
        if (vFwd > 15) {
          vFwd -= C.brakeDecel * (1 + speedNorm * 0.28) * dt;
          car.pitch = MathUtil.lerp(car.pitch, 0.85, 10 * dt);
        } else {
          vFwd -= C.accel * 0.58 * dt;
          car.pitch = MathUtil.lerp(car.pitch, 0.35, 8 * dt);
        }
      } else {
        vFwd *= Math.exp(-C.coastDrag * dt);
        car.pitch = MathUtil.lerp(car.pitch, 0, 7 * dt);
      }

      vFwd = MathUtil.clamp(vFwd, -C.maxReverseSpeed, maxSpd);

      // Speed-sensitive steering (nimble cornering, planted high-speed stability)
      const speedFactor = MathUtil.clamp(Math.abs(vFwd) / 135, 0, 1);
      const highSpeedDamp = 1 - speedNorm * C.highSpeedSteerDamp;
      const dirSign = vFwd >= -5 ? 1 : -1;
      const driftActiveInput = input.drift && Math.abs(vFwd) > 115;
      const turnMult = driftActiveInput ? C.driftSteerBonus : 1.0;

      // Crisp controlled tail-out yaw kick when initiating a drift while turning
      if (driftActiveInput && !car.wasDriftInput && input.steer !== 0) {
        car.angularVel += input.steer * C.driftKickImpulse * speedFactor;
      }
      car.wasDriftInput = driftActiveInput;

      // Self-aligning counter-steer torque keeps long slides controllable & expressive
      const slipSign = vLat >= 0 ? 1 : -1;
      const alignTorque =
        driftActiveInput && Math.abs(vLat) > 60
          ? -slipSign * MathUtil.clamp(Math.abs(vLat) / 420, 0, 0.45)
          : 0;

      const angularTarget = input.steer * C.steerRate * highSpeedDamp * turnMult * speedFactor * dirSign + alignTorque;
      const angularResp = driftActiveInput ? 13 : 11;
      car.angularVel = MathUtil.lerp(car.angularVel, angularTarget, angularResp * dt);
      car.angle = MathUtil.wrapAngle(car.angle + car.angularVel * dt);
      car.steerVisual = MathUtil.lerp(car.steerVisual, input.steer * 0.56, 13 * dt);

      // Smooth blended lateral tire grip (eliminates abrupt snap on drift entry/exit)
      const naturalSlipRatio = Math.abs(vLat) / (Math.abs(vFwd) + 45);
      const sliding = driftActiveInput || naturalSlipRatio > C.naturalDriftSlip;
      const targetGrip = driftActiveInput ? C.driftGrip : sliding ? 3.45 : C.normalGrip;
      car.currentGrip = MathUtil.lerp(car.currentGrip, targetGrip, C.gripBlendRate * dt);
      vLat *= Math.exp(-car.currentGrip * dt);

      // Subtle lateral body roll driven by side slip & yaw G-force
      const rollTarget = MathUtil.clamp((vLat / 240) + car.angularVel * 0.14, -1, 1);
      car.bodyRoll = MathUtil.lerp(car.bodyRoll, rollTarget, 9 * dt);

      // Slight forward energy retention while drifting keeps high-speed chains alive
      if (driftActiveInput && input.throttle) {
        vFwd *= 0.9994;
      }

      // Reconstruct world velocity using updated heading
      const nfx = Math.cos(car.angle);
      const nfy = Math.sin(car.angle);
      const nrx = -nfy;
      const nry = nfx;

      car.vx = nfx * vFwd + nrx * vLat;
      car.vy = nfy * vFwd + nry * vLat;

      // High-speed anti-tunneling sub-stepping prevents skipping thin hazards at nitro speeds
      const preSpeed = Math.hypot(car.vx, car.vy);
      const subSteps = preSpeed > 420 ? 2 : 1;
      const subDt = dt / subSteps;
      let latestProj = null;

      for (let stepIdx = 0; stepIdx < subSteps; stepIdx++) {
        car.x += car.vx * subDt;
        car.y += car.vy * subDt;

        // 1. Resolve exact collisions against the level's 2 solid obstacles first
        const wrecked = this._checkObstacleCollisions(state, particles, audio, callbacks);
        if (wrecked) return;

        // 2. Enforce track boundary containment AFTER obstacle push-out so car can never escape
        latestProj = this._enforceTrackBoundaries(state, particles, audio, callbacks);
      }

      // Update derived telemetry from post-collision velocity
      car.forwardSpeed = car.vx * nfx + car.vy * nfy;
      car.lateralSpeed = car.vx * nrx + car.vy * nry;
      car.speed = Math.hypot(car.vx, car.vy);
      car.slipAngle = Math.abs(Math.atan2(car.lateralSpeed, Math.max(Math.abs(car.forwardSpeed), 40)));

      // Drift scoring & feedback
      const isQualifyingDrift =
        car.slipAngle >= CONFIG.DRIFT.minAngleRad &&
        car.speed >= CONFIG.DRIFT.minSpeed &&
        car.forwardSpeed > 40;

      if (input.steer !== 0 && car.speed > 100 && state.academy && !state.academy.steered) {
        state.academy.steered = true;
        state.score += 100;
        particles.spawnPopup(car.x, car.y - 34, "STEER +100", "#39ff9f");
      }
      if (car.boosting && state.academy && !state.academy.boosted) {
        state.academy.boosted = true;
        state.score += 100;
        particles.spawnPopup(car.x, car.y - 34, "BOOST +100", "#39ff9f");
      }

      if (isQualifyingDrift) {
        car.drifting = true;
        if (state.academy && !state.academy.drifted) {
          state.academy.drifted = true;
          state.score += 100;
          particles.spawnPopup(car.x, car.y - 34, "DRIFT +100", "#39ff9f");
        }
        car.driftHeat = Math.min(1, car.driftHeat + dt * 0.95);
        state.driftGraceTimer = CONFIG.DRIFT.comboGraceTime;
        state.driftTime += dt;
        state.driftMult = Math.min(
          CONFIG.DRIFT.maxMultiplier,
          1 + Math.floor(state.driftTime / CONFIG.DRIFT.multStepSeconds) * 0.5
        );
        const angleIntensity = MathUtil.clamp(car.slipAngle / 0.85, 0.35, 1.45);
        state.activeDriftPoints += CONFIG.DRIFT.scoreRate * angleIntensity * state.driftMult * dt;
        const boostGain = CONFIG.CAR.boostDriftGain * angleIntensity * dt;
        const beforeBoost = car.boost;
        car.boost = Math.min(C.maxBoost, car.boost + boostGain);
        state.activeDriftBoostEarned += boostGain;
        if (beforeBoost < C.maxBoost && car.boost >= C.maxBoost) {
          particles.spawnRing(car.x, car.y, 14, 58, "#39ff9f");
          particles.spawnPopup(car.x, car.y - 34, "NITRO FULL!", "#39ff9f");
        }
      } else {
        car.drifting = false;
        car.driftHeat = Math.max(0, car.driftHeat - dt * 0.65);
        if (state.activeDriftPoints > 0) {
          state.driftGraceTimer -= dt;
          if (state.driftGraceTimer <= 0) {
            this._bankDrift(state, particles, audio, callbacks);
          }
        }
      }

      // Tire skid marks & sparks
      this._emitCarEffects(car, particles, track.def.palette);

      // Checkpoints & Lap completion
      if (latestProj) {
        this._updateLapProgress(state, latestProj.fraction, particles, audio, callbacks);
      }

      // Boost pickups
      this._checkPickups(state, particles, audio, callbacks, dt);

      // Speed pads
      this._checkSpeedPads(state, particles, audio, dt);
    },

    /** Strictly clamps vehicle inside track energy rails with speed penalties & recovery. */
    _enforceTrackBoundaries(state, particles, audio, callbacks) {
      const car = state.car;
      const track = state.track;
      const C = CONFIG.CAR;
      const proj = track.projectPoint(car.x, car.y);
      const maxOffset = track.halfWidth - C.collisionRadius - 3;

      // Belt-and-suspenders auto-recovery if car ever ends up far outside spline corridor
      if (proj.dist > track.halfWidth * 1.45) {
        car.x = proj.cx;
        car.y = proj.cy;
        car.angle = proj.tangentAngle;
        car.vx = Math.cos(proj.tangentAngle) * 140;
        car.vy = Math.sin(proj.tangentAngle) * 140;
        car.angularVel = 0;
        particles.spawnPopup(car.x, car.y - 28, "RECOVERED", "#00f0ff");
        callbacks.showToast("TRACK RECOVERY", "info");
        return proj;
      }

      if (Math.abs(proj.signedOffset) > maxOffset) {
        const sign = proj.signedOffset > 0 ? 1 : -1;
        const pen = Math.abs(proj.signedOffset) - maxOffset;
        // Normal pointing inward back onto the road
        const inNx = -proj.nx * sign;
        const inNy = -proj.ny * sign;

        car.x += inNx * pen;
        car.y += inNy * pen;

        const outwardSpeed = -(car.vx * inNx + car.vy * inNy);
        if (outwardSpeed > 0) {
          // Glancing rub slides smoothly; hard slam triggers bounce + speed penalty
          const isHardSlam = outwardSpeed > 180;
          const restitution = isHardSlam ? 1.48 : 1.18;
          car.vx += inNx * outwardSpeed * restitution;
          car.vy += inNy * outwardSpeed * restitution;

          const scrub = isHardSlam ? 0.78 : 0.94;
          car.vx *= scrub;
          car.vy *= scrub;

          // Cancel active unbanked combo only on heavy barrier slam
          if (outwardSpeed > 260 && state.activeDriftPoints > 0) {
            state.activeDriftPoints = 0;
            state.activeDriftBoostEarned = 0;
            state.driftTime = 0;
            state.driftMult = 1;
            particles.spawnPopup(car.x, car.y - 28, "COMBO LOST", "#ff3b5c");
          }

          if (outwardSpeed > 95 && car.wallScrapeCooldown <= 0) {
            car.wallScrapeCooldown = isHardSlam ? 0.18 : 0.24;
            const sparkX = car.x - inNx * C.collisionRadius;
            const sparkY = car.y - inNy * C.collisionRadius;
            if (typeof particles.spawnDirectionalBurst === "function") {
              particles.spawnDirectionalBurst(
                sparkX, sparkY, inNx, inNy,
                isHardSlam ? 14 : 7, 90, isHardSlam ? 310 : 210,
                isHardSlam ? "#ffb800" : "#00f0ff", 0.14, 0.34, 1.8, 3.6
              );
            } else {
              particles.spawnBurst(sparkX, sparkY, 10, 80, 260, "#00f0ff", 0.14, 0.32, 1.8, 3.5);
            }
            audio.playWallScrape();
            state.camera.shake = Math.max(state.camera.shake, Math.min(0.5, outwardSpeed / 480));
            if (isHardSlam) {
              state.impactVignette = Math.max(state.impactVignette || 0, 0.38);
            }
          }
        }
      }
      return proj;
    },

    _bankDrift(state, particles, audio, callbacks) {
      const car = state.car;
      const banked = Math.round(state.activeDriftPoints);
      const dTime = state.driftTime;
      if (banked >= 25) {
        state.score += banked;
        if (banked > state.maxDriftBank) state.maxDriftBank = banked;
        if (callbacks.onDriftBanked) callbacks.onDriftBanked(banked);

        // Tiered Drift-Release Mini-Turbo bonus rewards sustained clean slides!
        let bonusBoost = 0;
        let turboDur = 0;
        let tierColor = "#00f0ff";
        let tierLabel = "";
        if (dTime >= 2.6) {
          bonusBoost = 20;
          turboDur = 0.55;
          tierColor = "#ff2a85";
          tierLabel = "APEX TURBO!";
        } else if (dTime >= 1.6) {
          bonusBoost = 12;
          turboDur = 0.38;
          tierColor = "#ffb800";
          tierLabel = "SUPER TURBO!";
        } else if (dTime >= 0.75) {
          bonusBoost = 6;
          turboDur = 0.22;
          tierColor = "#00f0ff";
          tierLabel = "MINI-TURBO!";
        }

        if (bonusBoost > 0) {
          car.boost = Math.min(CONFIG.CAR.maxBoost, car.boost + bonusBoost);
          car.speedPadBoostTimer = Math.max(car.speedPadBoostTimer, turboDur);
          car.vx += Math.cos(car.angle) * (turboDur * 195);
          car.vy += Math.sin(car.angle) * (turboDur * 195);
          particles.spawnRing(car.x, car.y, 12, 64, tierColor);
          particles.spawnPopup(car.x, car.y - 36, `+${banked} ${tierLabel}`, tierColor);
          callbacks.showToast(`${tierLabel} +${bonusBoost}% N2O`, "info");
        } else {
          particles.spawnPopup(car.x, car.y - 32, `+${banked} DRIFT`, "#00f0ff");
          callbacks.showToast(`+${banked} DRIFT`, "info");
        }
        audio.playDriftBank(state.driftMult);
      }
      state.activeDriftPoints = 0;
      state.activeDriftBoostEarned = 0;
      state.driftTime = 0;
      state.driftMult = 1.0;
      state.driftGraceTimer = 0;
    },

    _emitCarEffects(car, particles, palette) {
      const cos = Math.cos(car.angle);
      const sin = Math.sin(car.angle);
      const rearDist = -19;
      const trackW = 10;

      const rlx = car.x + cos * rearDist - sin * trackW;
      const rly = car.y + sin * rearDist + cos * trackW;
      const rrx = car.x + cos * rearDist + sin * trackW;
      const rry = car.y + sin * rearDist - cos * trackW;

      if ((car.drifting || car.slipAngle > 0.28) && car.speed > 115) {
        const heat = Math.max(car.driftHeat, MathUtil.clamp((car.slipAngle - 0.2) / 0.65, 0, 1));
        const skidColor = heat > 0.65 ? "#ff2a85" : heat > 0.34 ? "#ffb800" : palette.primary;
        if (car.prevRearLeft && car.prevRearRight) {
          particles.addSkid(car.prevRearLeft.x, car.prevRearLeft.y, rlx, rly, skidColor, 0.38 + heat * 0.26);
          particles.addSkid(car.prevRearRight.x, car.prevRearRight.y, rrx, rry, skidColor, 0.38 + heat * 0.26);
        }
        // Soft tire smoke plumes grow denser as tire heat climbs
        if (Math.random() < 0.32 + heat * 0.38) {
          particles.spawnExhaust(rlx, rly, car.angle + (Math.random() - 0.5) * 0.55, "#b7c9e6", 3.6 + heat * 2.8, 52 + Math.random() * 44);
          particles.spawnExhaust(rrx, rry, car.angle + (Math.random() - 0.5) * 0.55, "#b7c9e6", 3.6 + heat * 2.8, 52 + Math.random() * 44);
        }
        if (Math.random() < 0.65) {
          particles.spawnExhaust(rlx, rly, car.angle + (Math.random() - 0.5) * 0.5, skidColor, 2.3, 120 + Math.random() * 90);
          particles.spawnExhaust(rrx, rry, car.angle + (Math.random() - 0.5) * 0.5, skidColor, 2.3, 120 + Math.random() * 90);
        }
      }

      if (car.boosting) {
        const ex = car.x - cos * 24;
        const ey = car.y - sin * 24;
        particles.spawnExhaust(ex, ey, car.angle, "#ffb800", 5.2, 220 + Math.random() * 140);
        particles.spawnExhaust(ex, ey, car.angle, "#00f0ff", 3.4, 160 + Math.random() * 110);
        if (car.boostTrail) {
          car.boostTrail.push({ x: ex, y: ey, life: 0.34 });
          if (car.boostTrail.length > 22) car.boostTrail.shift();
        }
      }
      if (car.boostTrail && car.boostTrail.length) {
        for (let i = car.boostTrail.length - 1; i >= 0; i--) {
          car.boostTrail[i].life -= CONFIG.FIXED_DT;
          if (car.boostTrail[i].life <= 0) car.boostTrail.splice(i, 1);
        }
      }

      car.prevRearLeft = { x: rlx, y: rly };
      car.prevRearRight = { x: rrx, y: rry };
    },

    _updateLapProgress(state, newFrac, particles, audio, callbacks) {
      const car = state.car;
      const oldFrac = car.trackFraction;
      car.trackFraction = newFrac;

      // Mark 3 mid-track checkpoints so laps cannot be cheated (+50 objective bonus each)
      if (newFrac > 0.2 && newFrac < 0.35 && !(state.checkpointMask & 1)) {
        state.checkpointMask |= 1;
        state.score += 50;
      }
      if (newFrac > 0.45 && newFrac < 0.6 && !(state.checkpointMask & 2)) {
        state.checkpointMask |= 2;
        state.score += 50;
      }
      if (newFrac > 0.72 && newFrac < 0.88 && !(state.checkpointMask & 4)) {
        state.checkpointMask |= 4;
        state.score += 50;
      }

      // Detect forward crossing of start/finish line (0.9 -> 0.1 wrap)
      if (oldFrac > 0.8 && newFrac < 0.2 && state.checkpointMask === 7) {
        state.checkpointMask = 0;
        if (state.activeDriftPoints > 0) this._bankDrift(state, particles, audio, callbacks);

        if (state.lap >= state.track.def.laps) {
          callbacks.onLevelComplete();
        } else {
          state.lap += 1;
          const isFinal = state.lap === state.track.def.laps;
          audio.playLap(isFinal);
          state.score += 500;
          callbacks.showToast(isFinal ? "FINAL LAP" : `LAP ${state.lap}`, isFinal ? "danger" : "info");
        }
      }
    },

    _checkPickups(state, particles, audio, callbacks, dt) {
      const car = state.car;
      const pickups = state.track.pickups;
      const hitDistSq = Math.pow(CONFIG.CAR.collisionRadius + CONFIG.PICKUPS.radius + 8, 2);

      for (let i = 0; i < pickups.length; i++) {
        const p = pickups[i];
        if (!p.active) {
          p.respawnTimer -= dt;
          if (p.respawnTimer <= 0) p.active = true;
          continue;
        }
        if (MathUtil.distSq(car.x, car.y, p.x, p.y) <= hitDistSq) {
          p.active = false;
          p.respawnTimer = CONFIG.PICKUPS.respawnTime;
          car.boost = Math.min(CONFIG.CAR.maxBoost, car.boost + CONFIG.CAR.boostPickupGain);
          if (state.academy && !state.academy.boosted) {
            state.academy.boosted = true;
          }
          state.score += 150;
          if (callbacks.onBoostCollected) callbacks.onBoostCollected();
          audio.playPickup();
          particles.spawnRing(p.x, p.y, 8, 56, "#00f0ff");
          particles.spawnBurst(p.x, p.y, 16, 70, 230, "#00f0ff", 0.2, 0.45, 2.2, 4.2);
          particles.spawnPopup(p.x, p.y - 20, `+${CONFIG.CAR.boostPickupGain}% N2O`, "#39ff9f");
          callbacks.showToast(`BOOST +${CONFIG.CAR.boostPickupGain}%`, "info");
        }
      }
    },

    _checkSpeedPads(state, particles, audio, dt) {
      const car = state.car;
      for (const pad of state.track.speedPads) {
        if (pad.cooldown > 0) pad.cooldown -= dt;
        const dSq = MathUtil.distSq(car.x, car.y, pad.x, pad.y);
        if (dSq < 42 * 42 && pad.cooldown <= 0) {
          pad.cooldown = 1.0;
          car.speedPadBoostTimer = 0.72;
          car.boost = Math.min(CONFIG.CAR.maxBoost, car.boost + 14);
          car.vx += Math.cos(pad.angle) * 180;
          car.vy += Math.sin(pad.angle) * 180;
          audio.playSpeedPad();
          particles.spawnRing(pad.x, pad.y, 12, 68, "#39ff9f");
          particles.spawnPopup(pad.x, pad.y - 24, "SPEED PAD!", "#39ff9f");
        }
      }
    },

    _checkObstacleCollisions(state, particles, audio, callbacks) {
      const car = state.car;
      const C = CONFIG.CAR;
      const fx = Math.cos(car.angle);
      const fy = Math.sin(car.angle);

      // 3-circle solid chassis capsule (front, center, rear) prevents mid-body clipping
      const carCircles = [
        { x: car.x + fx * C.bumperOffset, y: car.y + fy * C.bumperOffset, r: C.collisionRadius },
        { x: car.x, y: car.y, r: C.collisionRadius },
        { x: car.x - fx * C.bumperOffset, y: car.y - fy * C.bumperOffset, r: C.collisionRadius },
      ];

      for (let i = 0; i < state.track.obstacles.length; i++) {
        const obs = state.track.obstacles[i];
        let collided = false;
        let hitX = car.x;
        let hitY = car.y;
        let sepNx = 0;
        let sepNy = 0;
        let pen = 0;

        if (obs.type === "pylon" || obs.type === "pulse") {
          for (const cc of carCircles) {
            const dx = cc.x - obs.x;
            const dy = cc.y - obs.y;
            const dist = Math.hypot(dx, dy) || 0.001;
            const minDist = cc.r + obs.currentRadius;
            if (dist < minDist) {
              collided = true;
              const overlap = minDist - dist;
              if (overlap > pen) {
                pen = overlap;
                sepNx = dx / dist;
                sepNy = dy / dist;
                hitX = obs.x + sepNx * obs.currentRadius;
                hitY = obs.y + sepNy * obs.currentRadius;
              }
            }
          }
        } else {
          const segs = this.getObstacleSegments(obs);
          for (const seg of segs) {
            for (const cc of carCircles) {
              const res = MathUtil.closestPointOnSegment(cc.x, cc.y, seg.x1, seg.y1, seg.x2, seg.y2);
              const dist = Math.sqrt(res.distSq) || 0.001;
              const minDist = cc.r + seg.radius;
              if (dist < minDist) {
                collided = true;
                const overlap = minDist - dist;
                if (overlap > pen) {
                  pen = overlap;
                  sepNx = res.dx / dist;
                  sepNy = res.dy / dist;
                  hitX = res.cx;
                  hitY = res.cy;
                }
              }
            }
          }
        }

        if (collided) {
          // Physical push-out & bounce always apply so car never passes through solid obstacles
          car.x += sepNx * (pen + 2.5);
          car.y += sepNy * (pen + 2.5);
          const vn = car.vx * sepNx + car.vy * sepNy;
          if (vn < 0) {
            car.vx -= sepNx * vn * 1.68;
            car.vy -= sepNy * vn * 1.68;
          } else {
            car.vx += sepNx * 185;
            car.vy += sepNy * 185;
          }
          // Speed penalty + mild heading recovery nudge so car stays controllable
          car.vx *= 0.68;
          car.vy *= 0.68;
          car.angularVel *= 0.35;
          obs.hitFlash = 1;

          // Apply damage only when not invulnerable
          if (car.invulnTimer <= 0) {
            car.invulnTimer = C.invulnDuration;
            car.shield = Math.max(0, car.shield - 1);
            state.activeDriftPoints = 0;
            state.activeDriftBoostEarned = 0;
            state.driftTime = 0;
            state.driftMult = 1;
            state.camera.shake = 0.88;
            state.impactVignette = 0.78;
            audio.playHit();
            particles.spawnRing(hitX, hitY, 10, 82, "#ff3b5c");
            if (typeof particles.spawnDirectionalBurst === "function") {
              particles.spawnDirectionalBurst(hitX, hitY, sepNx, sepNy, 24, 95, 340, "#ff3b5c", 0.22, 0.52, 2.5, 5.2);
              particles.spawnDirectionalBurst(hitX, hitY, sepNx, sepNy, 12, 65, 260, "#ffb800", 0.16, 0.36, 2, 3.8);
            } else {
              particles.spawnBurst(hitX, hitY, 26, 90, 340, "#ff3b5c", 0.22, 0.55, 2.5, 5.2);
            }
            particles.spawnPopup(car.x, car.y - 34, "-1 SHIELD", "#ff3b5c");

            if (car.shield <= 0) {
              callbacks.onGameOver();
              return true;
            } else {
              callbacks.showToast("SHIELD HIT!", "danger");
            }
          }
        }
      }
      return false;
    },
  };

  /* --------------------------------------------------------------------------
     11. Renderer — High-DPI Neon Canvas 2D Engine
     -------------------------------------------------------------------------- */
  class Renderer {
    constructor(canvas) {
      this.canvas = canvas;
      this.ctx = canvas.getContext("2d", { alpha: false });
      this.width = 1280;
      this.height = 720;
      this.dpr = 1;
      this.stars = this._createStars(90);
      this.embers = this._createEmbers(38);
      this.asphaltPattern = this._createAsphaltPattern();
    }

    _createAsphaltPattern() {
      try {
        const off = document.createElement("canvas");
        off.width = 128;
        off.height = 128;
        const octx = off.getContext("2d");
        if (!octx) return null;

        octx.fillStyle = "rgba(0, 0, 0, 0)";
        octx.fillRect(0, 0, 128, 128);
        // Subtle tactile micro-aggregate speckle (zero runtime cost once cached)
        for (let i = 0; i < 650; i++) {
          const x = Math.random() * 128;
          const y = Math.random() * 128;
          const bright = Math.random() > 0.5;
          octx.fillStyle = bright ? "rgba(255, 255, 255, 0.032)" : "rgba(0, 0, 0, 0.16)";
          octx.fillRect(x, y, 1.5, 1.5);
        }
        return this.ctx.createPattern(off, "repeat");
      } catch {
        return null;
      }
    }

    _createEmbers(count) {
      const arr = [];
      for (let i = 0; i < count; i++) {
        arr.push({
          x: Math.random(),
          y: Math.random(),
          vx: 0.015 + Math.random() * 0.035,
          vy: 0.006 + Math.random() * 0.018,
          len: 6 + Math.random() * 14,
          alpha: 0.12 + Math.random() * 0.25,
          colorPick: i % 3,
        });
      }
      return arr;
    }

    _createStars(count) {
      const arr = [];
      for (let i = 0; i < count; i++) {
        arr.push({
          x: Math.random(),
          y: Math.random(),
          r: 0.7 + Math.random() * 1.8,
          phase: Math.random() * Math.PI * 2,
          depth: 0.15 + Math.random() * 0.45,
        });
      }
      return arr;
    }

    resize() {
      const rect = this.canvas.getBoundingClientRect();
      this.dpr = Math.min(window.devicePixelRatio || 1, CONFIG.MAX_DPR);
      this.width = Math.max(320, Math.floor(rect.width));
      this.height = Math.max(240, Math.floor(rect.height));
      this.canvas.width = Math.floor(this.width * this.dpr);
      this.canvas.height = Math.floor(this.height * this.dpr);
      this.ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    }

    render(state, particles) {
      const ctx = this.ctx;
      const track = state.track;
      const pal = track.def.palette;

      // 1. Deep neon void backdrop
      const grad = ctx.createRadialGradient(
        this.width * 0.5, this.height * 0.46, 40,
        this.width * 0.5, this.height * 0.5, Math.max(this.width, this.height) * 0.85
      );
      grad.addColorStop(0, pal.bgTop);
      grad.addColorStop(1, pal.bgBot);
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, this.width, this.height);

      // Camera transform with subtle screen shake
      const shakeAmt = state.camera.shake * state.camera.shake * 14;
      const sx = (Math.random() - 0.5) * shakeAmt;
      const sy = (Math.random() - 0.5) * shakeAmt;

      // 2. Parallax ambient grid & starlight dust
      this._drawBackdropGrid(state, pal);

      // Compute visible world bounds for efficient offscreen culling
      const halfViewW = (this.width * 0.5) / state.camera.zoom + 160;
      const halfViewH = (this.height * 0.5) / state.camera.zoom + 160;
      const viewBounds = {
        minX: state.camera.x - halfViewW,
        maxX: state.camera.x + halfViewW,
        minY: state.camera.y - halfViewH,
        maxY: state.camera.y + halfViewH,
      };

      ctx.save();
      ctx.translate(this.width * 0.5 + sx, this.height * 0.5 + sy);
      ctx.scale(state.camera.zoom, state.camera.zoom);
      ctx.translate(-state.camera.x, -state.camera.y);

      // 2b. Futuristic city rooftops below the elevated cyber viaduct
      this._drawCityscape(track, state.worldTime, pal, viewBounds);

      // 3. Track asphalt, texture, depth shadow, neon rails, road markings, sector strips, gantry
      this._drawTrack(track, state.worldTime, pal, viewBounds);

      // 4. Tire skid marks under car
      this._drawSkids(particles);

      // 5. Boost orbs
      this._drawPickups(track, state.worldTime, pal);

      // 6. Active hazards (exact 2 per level) with clear telegraph visuals
      this._drawObstacles(track, state.worldTime, pal);

      // 7. Car + boost ribbon trail + grounded shadow + diegetic drift arc
      if (state.car) {
        this._drawBoostTrail(state.car, pal);
        this._drawCar(state.car, state.worldTime, pal);
      }

      // 8. Roadside light pylon heads & subtle additive road glow pools
      this._drawLightPosts(track, state.worldTime, pal, viewBounds);

      // 9. Shockwave rings & spark/flame particles
      this._drawEffects(particles);

      ctx.restore();

      // 10. Subtle atmospheric embers drifting in viewport space
      this._drawAmbientEmbers(state.worldTime, pal);

      // 11. Boost speed-lines & subtle edge energy glow around viewport
      if (state.car && state.car.boosting && state.mode === "playing") {
        this._drawSpeedLines(state.worldTime, pal.accent);
        const boostVig = ctx.createRadialGradient(
          this.width * 0.5, this.height * 0.5, Math.min(this.width, this.height) * 0.34,
          this.width * 0.5, this.height * 0.5, Math.hypot(this.width, this.height) * 0.56
        );
        boostVig.addColorStop(0, "rgba(0, 0, 0, 0)");
        boostVig.addColorStop(1, MathUtil.hexToRgba(pal.accent, 0.14));
        ctx.fillStyle = boostVig;
        ctx.fillRect(0, 0, this.width, this.height);
      }

      // 11c. Smooth scene transition fade on level load / restart
      if (state.sceneFade > 0.01) {
        ctx.fillStyle = `rgba(4, 6, 16, ${Math.min(1, state.sceneFade)})`;
        ctx.fillRect(0, 0, this.width, this.height);
      }

      // 11b. Subtle crimson edge flash on heavy wall or hazard collision
      if (state.impactVignette > 0.01) {
        const vig = ctx.createRadialGradient(
          this.width * 0.5, this.height * 0.5, Math.min(this.width, this.height) * 0.28,
          this.width * 0.5, this.height * 0.5, Math.hypot(this.width, this.height) * 0.55
        );
        vig.addColorStop(0, "rgba(255, 59, 92, 0)");
        vig.addColorStop(1, `rgba(255, 42, 95, ${state.impactVignette * 0.55})`);
        ctx.fillStyle = vig;
        ctx.fillRect(0, 0, this.width, this.height);
      }

      // 12. Crisp corner minimap during play
      if (state.mode === "playing" || state.mode === "countdown" || state.mode === "paused") {
        this._drawMinimap(state, pal);
      }
    }

    _drawBackdropGrid(state, pal) {
      const ctx = this.ctx;
      const spacing = 84 * state.camera.zoom;
      const offX = ((-state.camera.x * 0.45 * state.camera.zoom) % spacing + spacing) % spacing;
      const offY = ((-state.camera.y * 0.45 * state.camera.zoom) % spacing + spacing) % spacing;

      ctx.save();
      ctx.strokeStyle = MathUtil.hexToRgba(pal.primary, 0.08);
      ctx.lineWidth = 1;
      ctx.beginPath();
      for (let x = offX; x < this.width; x += spacing) {
        ctx.moveTo(x, 0);
        ctx.lineTo(x, this.height);
      }
      for (let y = offY; y < this.height; y += spacing) {
        ctx.moveTo(0, y);
        ctx.lineTo(this.width, y);
      }
      ctx.stroke();

      // Ambient drifting neon motes
      for (const st of this.stars) {
        const px = ((st.x * this.width - state.camera.x * st.depth * 0.14) % this.width + this.width) % this.width;
        const py = ((st.y * this.height - state.camera.y * st.depth * 0.14) % this.height + this.height) % this.height;
        const alpha = 0.25 + 0.35 * Math.sin(state.worldTime * 1.8 + st.phase);
        ctx.fillStyle = MathUtil.hexToRgba(pal.primary, alpha);
        ctx.beginPath();
        ctx.arc(px, py, st.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _traceTrackCenter(ctx, track) {
      const pts = track.points;
      ctx.beginPath();
      ctx.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) {
        ctx.lineTo(pts[i].x, pts[i].y);
      }
      ctx.closePath();
    }

    _drawCityscape(track, worldTime, pal, view) {
      const ctx = this.ctx;
      const list = track.buildings;
      if (!list) return;

      ctx.save();
      for (let i = 0; i < list.length; i++) {
        const b = list[i];
        if (
          b.x + b.radius < view.minX || b.x - b.radius > view.maxX ||
          b.y + b.radius < view.minY || b.y - b.radius > view.maxY
        ) {
          continue;
        }

        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(b.angle);

        const hw = b.w * 0.5;
        const hh = b.h * 0.5;
        const depth = 10 + b.heightTier * 8;

        // Grounded building shadow offset for crisp isometric depth
        ctx.fillStyle = "rgba(0, 0, 0, 0.42)";
        ctx.fillRect(-hw + depth, -hh + depth, b.w, b.h);

        // Dark skyscraper body shell
        ctx.fillStyle = "#080c1c";
        ctx.fillRect(-hw, -hh, b.w, b.h);

        // Subtle recessed rooftop deck
        ctx.fillStyle = "#0e152c";
        ctx.fillRect(-hw + 8, -hh + 8, b.w - 16, b.h - 16);

        // Neon architectural trim
        ctx.strokeStyle = MathUtil.hexToRgba(b.color, 0.42);
        ctx.lineWidth = 2;
        ctx.strokeRect(-hw, -hh, b.w, b.h);

        // Lit interior window grid strip along edges
        ctx.fillStyle = MathUtil.hexToRgba(b.color, 0.16);
        const stripW = Math.max(10, b.w - 28);
        ctx.fillRect(-stripW * 0.5, -hh + 14, stripW, 4);
        ctx.fillRect(-stripW * 0.5, hh - 18, stripW, 4);

        if (b.hasHelipad) {
          ctx.strokeStyle = MathUtil.hexToRgba(pal.accent, 0.28);
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.arc(0, 0, Math.min(hw, hh) * 0.44, 0, Math.PI * 2);
          ctx.stroke();
        }

        // Pulsing aviation/cyber rooftop beacon
        const pulse = 0.35 + 0.65 * Math.pow((Math.sin(worldTime * 2.1 + b.beaconPhase) + 1) * 0.5, 2);
        ctx.fillStyle = MathUtil.hexToRgba(b.color, pulse);
        ctx.beginPath();
        ctx.arc(-hw + 8, -hh + 8, 3.2, 0, Math.PI * 2);
        ctx.fill();

        ctx.restore();
      }
      ctx.restore();
    }

    _drawTrack(track, worldTime, pal, view) {
      const ctx = this.ctx;
      const fullWidth = track.halfWidth * 2;

      ctx.save();
      ctx.lineJoin = "round";
      ctx.lineCap = "round";

      // 1. Elevated viaduct drop shadow for floating highway depth
      ctx.save();
      ctx.translate(22, 26);
      this._traceTrackCenter(ctx, track);
      ctx.strokeStyle = "rgba(0, 0, 0, 0.54)";
      ctx.lineWidth = fullWidth + 46;
      ctx.stroke();
      ctx.restore();

      // 2. Wide atmospheric outer neon floor bloom
      this._traceTrackCenter(ctx, track);
      ctx.strokeStyle = MathUtil.hexToRgba(pal.primary, 0.14);
      ctx.lineWidth = fullWidth + 78;
      ctx.stroke();

      // 3. Outer concrete/carbon barrier apron
      this._traceTrackCenter(ctx, track);
      ctx.strokeStyle = pal.curbB;
      ctx.lineWidth = fullWidth + 28;
      ctx.stroke();

      // 4. Alternating high-contrast neon rumble curbs
      this._traceTrackCenter(ctx, track);
      ctx.strokeStyle = pal.curbA;
      ctx.lineWidth = fullWidth + 15;
      ctx.setLineDash([34, 34]);
      ctx.stroke();
      ctx.setLineDash([]);

      // 5. Asphalt base deck + cached procedural surface grain pattern
      this._traceTrackCenter(ctx, track);
      ctx.strokeStyle = pal.road;
      ctx.lineWidth = fullWidth;
      ctx.stroke();

      if (this.asphaltPattern) {
        this._traceTrackCenter(ctx, track);
        ctx.strokeStyle = this.asphaltPattern;
        ctx.lineWidth = fullWidth;
        ctx.stroke();
      }

      // 6. Subtle inner racing groove & shoulder depth shading
      this._traceTrackCenter(ctx, track);
      ctx.strokeStyle = "rgba(0, 0, 0, 0.16)";
      ctx.lineWidth = fullWidth * 0.92;
      ctx.stroke();

      this._traceTrackCenter(ctx, track);
      ctx.strokeStyle = "rgba(255, 255, 255, 0.045)";
      ctx.lineWidth = fullWidth * 0.56;
      ctx.stroke();

      // 7. Crisp inner shoulder guide lines
      const traceSide = (sign, offset) => {
        ctx.beginPath();
        const pts = track.points;
        for (let i = 0; i < pts.length; i++) {
          const p = pts[i];
          const x = p.x + p.nx * (track.halfWidth + offset) * sign;
          const y = p.y + p.ny * (track.halfWidth + offset) * sign;
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.closePath();
      };

      ctx.strokeStyle = MathUtil.hexToRgba(pal.primary, 0.22);
      ctx.lineWidth = 2;
      traceSide(1, -14);
      ctx.stroke();
      traceSide(-1, -14);
      ctx.stroke();

      // 8. Painted directional chevron arrows for clear forward sightlines
      if (track.chevrons) {
        ctx.save();
        ctx.strokeStyle = MathUtil.hexToRgba(pal.primary, 0.2);
        ctx.lineWidth = 3.5;
        for (let i = 0; i < track.chevrons.length; i++) {
          const ch = track.chevrons[i];
          if (ch.x < view.minX || ch.x > view.maxX || ch.y < view.minY || ch.y > view.maxY) continue;
          ctx.save();
          ctx.translate(ch.x, ch.y);
          ctx.rotate(ch.angle);
          ctx.beginPath();
          ctx.moveTo(-12, -22);
          ctx.lineTo(10, 0);
          ctx.lineTo(-12, 22);
          ctx.stroke();
          ctx.restore();
        }
        ctx.restore();
      }

      // 9. Glowing boundary rails (left + right edge) + outer glow pass
      ctx.strokeStyle = pal.roadEdge;
      ctx.lineWidth = 4.2;
      ctx.shadowColor = pal.roadEdge;
      ctx.shadowBlur = 14;
      traceSide(1, 0);
      ctx.stroke();
      traceSide(-1, 0);
      ctx.stroke();
      ctx.shadowBlur = 0;

      // Crisp bright inner filament core on rails for razor-sharp night visibility
      ctx.strokeStyle = "rgba(255, 255, 255, 0.52)";
      ctx.lineWidth = 1.2;
      traceSide(1, 0);
      ctx.stroke();
      traceSide(-1, 0);
      ctx.stroke();

      // 10. Dashed neon centerline
      this._traceTrackCenter(ctx, track);
      ctx.strokeStyle = MathUtil.hexToRgba(pal.primary, 0.34);
      ctx.lineWidth = 3;
      ctx.setLineDash([24, 34]);
      ctx.stroke();
      ctx.setLineDash([]);

      // 11. Sector checkpoint line strips (visually matches HUD S1/S2/S3 dots)
      if (track.sectorLines) {
        for (const sec of track.sectorLines) {
          if (sec.x < view.minX || sec.x > view.maxX || sec.y < view.minY || sec.y > view.maxY) continue;
          ctx.save();
          ctx.translate(sec.x, sec.y);
          ctx.rotate(sec.angle);
          ctx.strokeStyle = MathUtil.hexToRgba(pal.accent, 0.42);
          ctx.lineWidth = 3;
          ctx.setLineDash([12, 10]);
          ctx.beginPath();
          ctx.moveTo(0, -track.halfWidth + 6);
          ctx.lineTo(0, track.halfWidth - 6);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.fillStyle = MathUtil.hexToRgba(pal.accent, 0.58);
          ctx.font = "800 12px monospace";
          ctx.textAlign = "center";
          ctx.fillText(sec.label, 0, -track.halfWidth - 10);
          ctx.restore();
        }
      }

      // 12. Animated neon speed pads
      for (const pad of track.speedPads) {
        ctx.save();
        ctx.translate(pad.x, pad.y);
        ctx.rotate(pad.angle);
        ctx.fillStyle = MathUtil.hexToRgba("#39ff9f", 0.16);
        ctx.strokeStyle = MathUtil.hexToRgba("#39ff9f", 0.72);
        ctx.lineWidth = 2.2;
        ctx.fillRect(-pad.halfLen, -pad.halfWid, pad.halfLen * 2, pad.halfWid * 2);
        ctx.strokeRect(-pad.halfLen, -pad.halfWid, pad.halfLen * 2, pad.halfWid * 2);

        const scroll = (worldTime * 4) % 1;
        for (let c = -1; c <= 1; c++) {
          const xOff = (c + scroll - 0.5) * 24;
          const alpha = 1 - Math.abs(xOff) / 42;
          ctx.strokeStyle = MathUtil.hexToRgba("#39ff9f", Math.max(0.18, alpha));
          ctx.lineWidth = 4;
          ctx.beginPath();
          ctx.moveTo(xOff - 8, -16);
          ctx.lineTo(xOff + 8, 0);
          ctx.lineTo(xOff - 8, 16);
          ctx.stroke();
        }
        ctx.restore();
      }

      // 13. Checkered Start / Finish Line & Twin Illuminated Gantry Arch
      const st = track.start;
      ctx.save();
      ctx.translate(st.x, st.y);
      ctx.rotate(st.angle);
      const rows = 2;
      const cols = 10;
      const cellW = 12;
      const cellH = fullWidth / cols;
      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          ctx.fillStyle = (r + c) % 2 === 0 ? "#ffffff" : "#0b1022";
          ctx.fillRect(-cellW + r * cellW, -track.halfWidth + c * cellH, cellW, cellH);
        }
      }
      // Subtle overhead gantry crossbeam glow across start line
      const archGrad = ctx.createLinearGradient(0, -track.halfWidth, 0, track.halfWidth);
      archGrad.addColorStop(0, MathUtil.hexToRgba(pal.primary, 0.36));
      archGrad.addColorStop(0.5, "rgba(255, 255, 255, 0.14)");
      archGrad.addColorStop(1, MathUtil.hexToRgba(pal.secondary, 0.36));
      ctx.fillStyle = archGrad;
      ctx.fillRect(-3, -track.halfWidth - 4, 6, fullWidth + 8);

      // Glowing gantry pillars
      ctx.shadowColor = pal.primary;
      ctx.shadowBlur = 18;
      ctx.fillStyle = pal.primary;
      ctx.fillRect(-8, -track.halfWidth - 22, 16, 22);
      ctx.fillStyle = pal.secondary;
      ctx.shadowColor = pal.secondary;
      ctx.fillRect(-8, track.halfWidth, 16, 22);
      ctx.shadowBlur = 0;
      ctx.restore();

      ctx.restore();
    }

    _drawLightPosts(track, worldTime, pal, view) {
      const ctx = this.ctx;
      const posts = track.lightPosts;
      if (!posts) return;

      ctx.save();
      for (let i = 0; i < posts.length; i++) {
        const lp = posts[i];
        if (lp.x < view.minX || lp.x > view.maxX || lp.y < view.minY || lp.y > view.maxY) continue;

        // Soft pool of neon light cast across the road shoulder
        const pool = ctx.createRadialGradient(lp.roadX, lp.roadY, 2, lp.roadX, lp.roadY, 68);
        pool.addColorStop(0, MathUtil.hexToRgba(lp.color, 0.16));
        pool.addColorStop(1, MathUtil.hexToRgba(lp.color, 0));
        ctx.fillStyle = pool;
        ctx.beginPath();
        ctx.arc(lp.roadX, lp.roadY, 68, 0, Math.PI * 2);
        ctx.fill();

        // Pylon housing base + luminous cap
        ctx.fillStyle = "#10172b";
        ctx.beginPath();
        ctx.arc(lp.x, lp.y, 7.5, 0, Math.PI * 2);
        ctx.fill();

        const shimmer = 0.72 + 0.28 * Math.sin(worldTime * 2.5 + i);
        ctx.fillStyle = MathUtil.hexToRgba(lp.color, shimmer);
        ctx.beginPath();
        ctx.arc(lp.x, lp.y, 3.6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    _drawAmbientEmbers(worldTime, pal) {
      const ctx = this.ctx;
      const colors = [pal.primary, pal.secondary, pal.accent];
      ctx.save();
      ctx.lineWidth = 1.4;
      ctx.lineCap = "round";
      for (const em of this.embers) {
        const px = ((em.x + worldTime * em.vx) % 1) * this.width;
        const py = ((em.y + worldTime * em.vy) % 1) * this.height;
        ctx.strokeStyle = MathUtil.hexToRgba(colors[em.colorPick], em.alpha);
        ctx.beginPath();
        ctx.moveTo(px, py);
        ctx.lineTo(px - em.len, py - em.len * 0.42);
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawSkids(particles) {
      const ctx = this.ctx;
      ctx.save();
      ctx.lineWidth = 4.2;
      ctx.lineCap = "round";
      for (const s of particles.skids) {
        ctx.strokeStyle = MathUtil.hexToRgba(s.color, s.alpha * s.life);
        ctx.beginPath();
        ctx.moveTo(s.x1, s.y1);
        ctx.lineTo(s.x2, s.y2);
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawPickups(track, worldTime, pal) {
      const ctx = this.ctx;
      for (const p of track.pickups) {
        if (!p.active) continue;
        const bob = Math.sin(worldTime * 3.8 + p.id) * 4;
        const spin = worldTime * 2.4 + p.id;
        ctx.save();
        ctx.translate(p.x, p.y + bob);

        // Outer pulse halo
        const haloR = p.radius + 7 + Math.sin(worldTime * 5 + p.id) * 3;
        ctx.strokeStyle = MathUtil.hexToRgba(pal.accent, 0.45);
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(0, 0, haloR, 0, Math.PI * 2);
        ctx.stroke();

        // Spinning diamond energy core
        ctx.rotate(spin);
        ctx.shadowColor = pal.accent;
        ctx.shadowBlur = 16;
        ctx.fillStyle = pal.accent;
        ctx.beginPath();
        ctx.moveTo(0, -13);
        ctx.lineTo(10, 0);
        ctx.lineTo(0, 13);
        ctx.lineTo(-10, 0);
        ctx.closePath();
        ctx.fill();

        ctx.fillStyle = "#ffffff";
        ctx.beginPath();
        ctx.moveTo(0, -6);
        ctx.lineTo(5, 0);
        ctx.lineTo(0, 6);
        ctx.lineTo(-5, 0);
        ctx.closePath();
        ctx.fill();
        ctx.restore();
      }
    }

    _drawObstacles(track, worldTime, pal) {
      const ctx = this.ctx;
      const danger = "#ff2a5f";
      const dangerGlow = "#ff4d7d";

      for (const obs of track.obstacles) {
        ctx.save();
        const flash = obs.hitFlash > 0;
        const color = flash ? "#ffffff" : danger;

        if (obs.type === "pylon") {
          ctx.translate(obs.x, obs.y);
          ctx.shadowColor = dangerGlow;
          ctx.shadowBlur = 20;

          // Octagonal armored pylon
          ctx.fillStyle = "#220a18";
          ctx.strokeStyle = color;
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          for (let i = 0; i < 8; i++) {
            const a = (i / 8) * Math.PI * 2 + worldTime * 0.4;
            const px = Math.cos(a) * obs.currentRadius;
            const py = Math.sin(a) * obs.currentRadius;
            if (i === 0) ctx.moveTo(px, py);
            else ctx.lineTo(px, py);
          }
          ctx.closePath();
          ctx.fill();
          ctx.stroke();

          ctx.fillStyle = flash ? "#fff" : "#ff85a2";
          ctx.beginPath();
          ctx.arc(0, 0, obs.currentRadius * 0.38, 0, Math.PI * 2);
          ctx.fill();
        } else if (obs.type === "pulse") {
          ctx.translate(obs.x, obs.y);

          // Telegraph outer max radius ring
          ctx.strokeStyle = MathUtil.hexToRgba(danger, 0.35);
          ctx.lineWidth = 2;
          ctx.setLineDash([8, 8]);
          ctx.beginPath();
          ctx.arc(0, 0, obs.maxRadius, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);

          // Pulsing plasma field
          const rGrad = ctx.createRadialGradient(0, 0, 4, 0, 0, obs.currentRadius);
          rGrad.addColorStop(0, "rgba(255, 255, 255, 0.92)");
          rGrad.addColorStop(0.45, MathUtil.hexToRgba(danger, 0.72));
          rGrad.addColorStop(1, MathUtil.hexToRgba(danger, 0.16));
          ctx.fillStyle = rGrad;
          ctx.beginPath();
          ctx.arc(0, 0, obs.currentRadius, 0, Math.PI * 2);
          ctx.fill();

          ctx.shadowColor = dangerGlow;
          ctx.shadowBlur = 18;
          ctx.strokeStyle = color;
          ctx.lineWidth = 3;
          ctx.stroke();
        } else if (obs.type === "barrier" || obs.type === "sweeper") {
          // Draw sweeper rail track so motion path is crystal clear
          if (obs.type === "sweeper") {
            ctx.strokeStyle = MathUtil.hexToRgba(danger, 0.28);
            ctx.lineWidth = 4;
            ctx.setLineDash([10, 10]);
            ctx.beginPath();
            ctx.moveTo(obs.baseX - obs.nx * obs.amplitude, obs.baseY - obs.ny * obs.amplitude);
            ctx.lineTo(obs.baseX + obs.nx * obs.amplitude, obs.baseY + obs.ny * obs.amplitude);
            ctx.stroke();
            ctx.setLineDash([]);
          }

          ctx.translate(obs.x, obs.y);
          ctx.rotate(obs.angle);
          ctx.shadowColor = dangerGlow;
          ctx.shadowBlur = 20;

          const w = obs.halfLength * 2;
          const h = obs.thickness * 2;
          ctx.fillStyle = "#2b0918";
          ctx.strokeStyle = color;
          ctx.lineWidth = 3.2;
          ctx.beginPath();
          ctx.roundRect(-obs.halfLength, -obs.thickness, w, h, obs.thickness);
          ctx.fill();
          ctx.stroke();

          // Glowing warning core beam
          ctx.fillStyle = flash ? "#fff" : "#ff96b2";
          ctx.fillRect(-obs.halfLength + 12, -3, w - 24, 6);
        } else if (obs.type === "rotator") {
          ctx.translate(obs.x, obs.y);

          // Sweep circle telegraph
          ctx.strokeStyle = MathUtil.hexToRgba(danger, 0.22);
          ctx.lineWidth = 1.8;
          ctx.setLineDash([6, 10]);
          ctx.beginPath();
          ctx.arc(0, 0, obs.armLength, 0, Math.PI * 2);
          ctx.stroke();
          ctx.setLineDash([]);

          ctx.rotate(obs.angle);
          ctx.shadowColor = dangerGlow;
          ctx.shadowBlur = 22;

          const xStart = obs.doubleEnded ? -obs.armLength : 0;
          const xLen = obs.doubleEnded ? obs.armLength * 2 : obs.armLength;

          ctx.fillStyle = flash ? "#ffffff" : danger;
          ctx.beginPath();
          ctx.roundRect(xStart, -obs.thickness * 0.72, xLen, obs.thickness * 1.44, 6);
          ctx.fill();

          ctx.fillStyle = "#ffe5ec";
          ctx.fillRect(xStart + 6, -2.5, xLen - 12, 5);

          // Central armored hub
          ctx.fillStyle = "#190814";
          ctx.strokeStyle = pal.secondary;
          ctx.lineWidth = 3.5;
          ctx.beginPath();
          ctx.arc(0, 0, 17, 0, Math.PI * 2);
          ctx.fill();
          ctx.stroke();
        }

        ctx.restore();
      }
    }

    _drawBoostTrail(car, pal) {
      const trail = car.boostTrail;
      if (!trail || trail.length < 2) return;
      const ctx = this.ctx;
      ctx.save();
      ctx.lineCap = "round";
      for (let i = 1; i < trail.length; i++) {
        const a = trail[i - 1];
        const b = trail[i];
        const ratio = i / trail.length;
        ctx.strokeStyle = MathUtil.hexToRgba(i > trail.length * 0.55 ? "#ffb800" : pal.accent, ratio * 0.42);
        ctx.lineWidth = 4 + ratio * 10;
        ctx.beginPath();
        ctx.moveTo(a.x, a.y);
        ctx.lineTo(b.x, b.y);
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawCar(car, worldTime, pal) {
      const ctx = this.ctx;
      const blink = car.invulnTimer > 0 && Math.floor(worldTime * 16) % 2 === 0;

      ctx.save();
      ctx.translate(car.x, car.y);

      // Full-tank radiant aura ring around chassis when Nitro hits 100%
      if (car.boost >= CONFIG.CAR.maxBoost - 0.5 && !car.boosting) {
        ctx.save();
        const auraR = 31 + Math.sin(worldTime * 7) * 3;
        ctx.strokeStyle = MathUtil.hexToRgba("#39ff9f", 0.42);
        ctx.lineWidth = 2;
        ctx.setLineDash([7, 7]);
        ctx.beginPath();
        ctx.arc(0, 0, auraR, 0, Math.PI * 2);
        ctx.stroke();
        ctx.restore();
      }

      // Diegetic drift-angle arc underneath chassis during active drift
      if (car.drifting && car.speed > 130) {
        ctx.save();
        ctx.strokeStyle = car.slipAngle > 0.55 ? "#ff2a85" : "#ffb800";
        ctx.lineWidth = 3.5;
        ctx.beginPath();
        const velAngle = Math.atan2(car.vy, car.vx);
        const start = Math.min(car.angle, velAngle);
        const end = Math.max(car.angle, velAngle);
        if (end - start < Math.PI) {
          ctx.arc(0, 0, 36, start, end);
          ctx.stroke();
        }
        ctx.restore();
      }

      ctx.rotate(car.angle);
      if (blink) ctx.globalAlpha = 0.45;

      // Grounded ambient occlusion drop shadow (shifts subtly with lateral roll)
      const shadowRoll = (car.bodyRoll || 0) * 2.2;
      ctx.fillStyle = "rgba(0, 0, 0, 0.56)";
      ctx.beginPath();
      ctx.roundRect(-25, -11 + shadowRoll, 54, 30, 9);
      ctx.fill();

      // Volumetric headlight cones
      const beam = ctx.createLinearGradient(20, 0, 160, 0);
      beam.addColorStop(0, "rgba(215, 250, 255, 0.38)");
      beam.addColorStop(0.65, "rgba(180, 240, 255, 0.12)");
      beam.addColorStop(1, "rgba(210, 250, 255, 0)");
      ctx.fillStyle = beam;
      ctx.beginPath();
      ctx.moveTo(21, -10);
      ctx.lineTo(160, -48);
      ctx.lineTo(160, 48);
      ctx.lineTo(21, 10);
      ctx.closePath();
      ctx.fill();

      // Dynamic chassis neon underglow (shifts cyan -> magenta on hot drift, amber on boost)
      const glowColor = car.boosting
        ? "#ffb800"
        : (car.driftHeat || 0) > 0.58
          ? "#ff2a85"
          : pal.primary;
      ctx.shadowColor = glowColor;
      ctx.shadowBlur = car.boosting ? 30 : 18 + (car.driftHeat || 0) * 10;
      ctx.fillStyle = MathUtil.hexToRgba(glowColor, 0.30);
      ctx.beginPath();
      ctx.roundRect(-27, -15, 55, 30, 8);
      ctx.fill();
      ctx.shadowBlur = 0;

      // Detailed wheels with alloy rim highlight (front pair pivots with steering!)
      const drawWheel = (wx, wy, ang, rearHot) => {
        ctx.save();
        ctx.translate(wx, wy);
        ctx.rotate(ang);
        ctx.fillStyle = "#060912";
        ctx.strokeStyle = rearHot ? "#ff4d7d" : "#526a92";
        ctx.lineWidth = rearHot ? 1.5 : 1;
        ctx.beginPath();
        ctx.roundRect(-6.5, -3.2, 13, 6.4, 1.8);
        ctx.fill();
        ctx.stroke();
        // Alloy rim center accent
        ctx.fillStyle = rearHot ? "#ffb800" : "#8fa9d1";
        ctx.fillRect(-3.5, -1.2, 7, 2.4);
        ctx.restore();
      };
      const hotBrakes = car.braking || (car.driftHeat || 0) > 0.35;
      drawWheel(-14, -12.8, 0, hotBrakes);
      drawWheel(-14, 12.8, 0, hotBrakes);
      drawWheel(13, -12.4, car.steerVisual, false);
      drawWheel(13, 12.4, car.steerVisual, false);

      // Dual adaptive nitro exhaust plasma cones (outer amber/cyan + white-hot core)
      if (car.boosting) {
        const flicker = 16 + Math.random() * 18;
        ctx.fillStyle = "#ffb800";
        ctx.beginPath();
        ctx.moveTo(-25, -8);
        ctx.lineTo(-25 - flicker, -5);
        ctx.lineTo(-25, -2);
        ctx.moveTo(-25, 2);
        ctx.lineTo(-25 - flicker, 5);
        ctx.lineTo(-25, 8);
        ctx.fill();

        ctx.fillStyle = "#e8ffff";
        ctx.beginPath();
        ctx.moveTo(-25, -6.5);
        ctx.lineTo(-25 - flicker * 0.56, -5);
        ctx.lineTo(-25, -3.5);
        ctx.moveTo(-25, 3.5);
        ctx.lineTo(-25 - flicker * 0.56, 5);
        ctx.lineTo(-25, 6.5);
        ctx.fill();
      } else if (car.forwardSpeed > 80) {
        const idleFlame = 4 + Math.random() * 5;
        ctx.fillStyle = MathUtil.hexToRgba(pal.primary, 0.72);
        ctx.beginPath();
        ctx.moveTo(-25, -6.5);
        ctx.lineTo(-25 - idleFlame, -5);
        ctx.lineTo(-25, -3.5);
        ctx.moveTo(-25, 3.5);
        ctx.lineTo(-25 - idleFlame, 5);
        ctx.lineTo(-25, 6.5);
        ctx.fill();
      }

      // Main sculpted wide-body shell (subtle front splitter + rear fender flares)
      const bodyGrad = ctx.createLinearGradient(-25, -12, 26, 12);
      bodyGrad.addColorStop(0, "#12172f");
      bodyGrad.addColorStop(0.5, "#23305e");
      bodyGrad.addColorStop(1, "#395294");
      ctx.fillStyle = bodyGrad;
      ctx.strokeStyle = glowColor;
      ctx.lineWidth = 2.1;
      ctx.beginPath();
      ctx.moveTo(27, -6);
      ctx.lineTo(22, -11);
      ctx.lineTo(8, -12);
      ctx.lineTo(-8, -13);
      ctx.lineTo(-22, -13);
      ctx.lineTo(-26, -8);
      ctx.lineTo(-26, 8);
      ctx.lineTo(-22, 13);
      ctx.lineTo(-8, 13);
      ctx.lineTo(8, 12);
      ctx.lineTo(22, 11);
      ctx.lineTo(27, 6);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();

      // Side air intakes
      ctx.fillStyle = "rgba(4, 7, 18, 0.72)";
      ctx.fillRect(-5, -12, 9, 2.5);
      ctx.fillRect(-5, 9.5, 9, 2.5);

      // Dual-tone hood racing stripe & louver vents
      ctx.fillStyle = MathUtil.hexToRgba(pal.secondary, 0.9);
      ctx.fillRect(-10, -2.6, 33, 5.2);
      ctx.fillStyle = "rgba(255, 255, 255, 0.4)";
      ctx.fillRect(-10, -0.7, 33, 1.4);

      ctx.fillStyle = "rgba(5, 8, 20, 0.75)";
      ctx.fillRect(10, -7, 5, 2);
      ctx.fillRect(10, 5, 5, 2);

      // Reflective panoramic cockpit canopy glass
      const glassGrad = ctx.createLinearGradient(-8, -8, 10, 8);
      glassGrad.addColorStop(0, "#041628");
      glassGrad.addColorStop(0.45, MathUtil.hexToRgba(pal.primary, 0.72));
      glassGrad.addColorStop(1, "#071022");
      ctx.fillStyle = glassGrad;
      ctx.beginPath();
      ctx.roundRect(-9, -8.5, 19, 17, 4.5);
      ctx.fill();

      // Diagonal windshield specular reflection glint
      ctx.strokeStyle = "rgba(255, 255, 255, 0.42)";
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.moveTo(2, -7);
      ctx.lineTo(8, 2);
      ctx.stroke();

      // Rear carbon GT wing spoiler with endplate glow
      ctx.fillStyle = "#0a0e1d";
      ctx.strokeStyle = pal.secondary;
      ctx.lineWidth = 1.5;
      ctx.fillRect(-26, -14, 5.5, 28);
      ctx.strokeRect(-26, -14, 5.5, 28);
      ctx.fillStyle = pal.primary;
      ctx.fillRect(-25, -14, 3.5, 2.5);
      ctx.fillRect(-25, 11.5, 3.5, 2.5);

      // Front LED headlights
      ctx.fillStyle = "#e8ffff";
      ctx.fillRect(23.5, -9, 3, 4.5);
      ctx.fillRect(23.5, 4.5, 3, 4.5);

      // Tail / Brake / Reverse LED light bar
      const tailBright = car.braking || car.drifting;
      if (car.reversing) {
        ctx.shadowColor = "#ffffff";
        ctx.shadowBlur = 12;
        ctx.fillStyle = "#f2f8ff";
        ctx.fillRect(-26.2, -9, 2.6, 5);
        ctx.fillRect(-26.2, 4, 2.6, 5);
      } else {
        ctx.shadowColor = "#ff2a5f";
        ctx.shadowBlur = tailBright ? 18 : 7;
        ctx.fillStyle = tailBright ? "#ff4d7d" : "#a81b44";
        ctx.fillRect(-26.2, -10, 2.6, 20);
      }
      ctx.shadowBlur = 0;

      ctx.restore();
    }

    _drawEffects(particles) {
      const ctx = this.ctx;
      ctx.save();
      for (const r of particles.rings) {
        const a = Math.max(0, r.life / r.maxLife);
        ctx.strokeStyle = MathUtil.hexToRgba(r.color, a * 0.85);
        ctx.lineWidth = 3 * a + 1;
        ctx.beginPath();
        ctx.arc(r.x, r.y, r.r, 0, Math.PI * 2);
        ctx.stroke();
      }
      for (const p of particles.particles) {
        const a = Math.max(0, p.life / p.maxLife);
        ctx.fillStyle = MathUtil.hexToRgba(p.color, a);
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.size * (0.4 + 0.6 * a), 0, Math.PI * 2);
        ctx.fill();
      }
      if (particles.popups && particles.popups.length) {
        ctx.font = "900 14px monospace";
        ctx.textAlign = "center";
        for (const pop of particles.popups) {
          const a = Math.max(0, pop.life / pop.maxLife);
          ctx.fillStyle = `rgba(4, 7, 18, ${a * 0.72})`;
          ctx.fillText(pop.text, pop.x + 1.5, pop.y + 1.5);
          ctx.fillStyle = MathUtil.hexToRgba(pop.color, a);
          ctx.fillText(pop.text, pop.x, pop.y);
        }
      }
      ctx.restore();
    }

    _drawSpeedLines(worldTime, color) {
      const ctx = this.ctx;
      const cx = this.width * 0.5;
      const cy = this.height * 0.5;
      const maxR = Math.hypot(cx, cy);
      ctx.save();
      ctx.strokeStyle = MathUtil.hexToRgba(color, 0.24);
      ctx.lineWidth = 2;
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2 + Math.sin(worldTime * 8 + i) * 0.04;
        const r1 = maxR * (0.58 + ((worldTime * 3.2 + i * 0.17) % 0.28));
        const r2 = r1 + 65;
        ctx.beginPath();
        ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
        ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
        ctx.stroke();
      }
      ctx.restore();
    }

    _drawMinimap(state, pal) {
      const ctx = this.ctx;
      const track = state.track;
      const b = track.bounds;
      const size = this.width < 640 ? 86 : 138;
      const pad = this.width < 640 ? 10 : 18;
      const x0 = this.width - size - pad;
      const y0 = this.width < 640 ? 88 : this.height - size - pad;

      const worldW = b.maxX - b.minX;
      const worldH = b.maxY - b.minY;
      const scale = (size - 20) / Math.max(worldW, worldH);
      const offX = x0 + size * 0.5 - (b.minX + worldW * 0.5) * scale;
      const offY = y0 + size * 0.5 - (b.minY + worldH * 0.5) * scale;

      ctx.save();
      ctx.fillStyle = "rgba(8, 12, 28, 0.72)";
      ctx.strokeStyle = MathUtil.hexToRgba(pal.primary, 0.45);
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.roundRect(x0, y0, size, size, 10);
      ctx.fill();
      ctx.stroke();

      // Track outline
      ctx.beginPath();
      track.points.forEach((p, idx) => {
        const mx = offX + p.x * scale;
        const my = offY + p.y * scale;
        if (idx === 0) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      });
      ctx.closePath();
      ctx.strokeStyle = MathUtil.hexToRgba(pal.primary, 0.72);
      ctx.lineWidth = 3.5;
      ctx.stroke();

      // Start marker
      ctx.fillStyle = "#fff";
      ctx.beginPath();
      ctx.arc(offX + track.start.x * scale, offY + track.start.y * scale, 2.8, 0, Math.PI * 2);
      ctx.fill();

      // Live obstacle markers (2 red dots)
      ctx.fillStyle = "#ff2a5f";
      for (const obs of track.obstacles) {
        ctx.beginPath();
        ctx.arc(offX + obs.x * scale, offY + obs.y * scale, 3.2, 0, Math.PI * 2);
        ctx.fill();
      }

      // Player marker
      if (state.car) {
        ctx.fillStyle = "#39ff9f";
        ctx.shadowColor = "#39ff9f";
        ctx.shadowBlur = 8;
        ctx.beginPath();
        ctx.arc(offX + state.car.x * scale, offY + state.car.y * scale, 4, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.restore();
    }
  }

  /* --------------------------------------------------------------------------
     12. UIManager — DOM Overlays, Level Selector & Live Telemetry Binding
     -------------------------------------------------------------------------- */
  class UIManager {
    constructor() {
      this.el = {
        hud: document.getElementById("hud"),
        telemetryBar: document.getElementById("telemetryBar"),
        hudLevelIndex: document.getElementById("hudLevelIndex"),
        hudLevelDiff: document.getElementById("hudLevelDiff"),
        hudLevelName: document.getElementById("hudLevelName"),
        hudLap: document.getElementById("hudLap"),
        hudLapTotal: document.getElementById("hudLapTotal"),
        hudSectors: document.getElementById("hudSectors"),
        hudTime: document.getElementById("hudTime"),
        hudScore: document.getElementById("hudScore"),
        hudShield: document.getElementById("hudShield"),
        hudStatusPill: document.getElementById("hudStatusPill"),
        hudStatusText: document.getElementById("hudStatusText"),
        hudSpeed: document.getElementById("hudSpeed"),
        hudSpeedArc: document.getElementById("hudSpeedArc"),
        hudBoostLabel: document.getElementById("hudBoostLabel"),
        hudBoostPct: document.getElementById("hudBoostPct"),
        hudBoostFill: document.getElementById("hudBoostFill"),
        hudObstacles: document.getElementById("hudObstacles"),
        hudBestTime: document.getElementById("hudBestTime"),
        driftBadge: document.getElementById("driftBadge"),
        driftPoints: document.getElementById("driftPoints"),
        driftMultiplier: document.getElementById("driftMultiplier"),
        toastBanner: document.getElementById("toastBanner"),
        achievementToast: document.getElementById("achievementToast"),
        achToastTitle: document.getElementById("achToastTitle"),
        achToastDesc: document.getElementById("achToastDesc"),
        progUnlocked: document.getElementById("progUnlocked"),
        progCompleted: document.getElementById("progCompleted"),
        progAchievements: document.getElementById("progAchievements"),
        progBestScore: document.getElementById("progBestScore"),
        achievementsGrid: document.getElementById("achievementsGrid"),
        academyGuide: document.getElementById("academyGuide"),
        acadSteer: document.getElementById("acadSteer"),
        acadDrift: document.getElementById("acadDrift"),
        acadBoost: document.getElementById("acadBoost"),

        countdownOverlay: document.getElementById("countdownOverlay"),
        countdownText: document.getElementById("countdownText"),

        menuOverlay: document.getElementById("menuOverlay"),
        homeScroll: document.getElementById("homeScroll"),
        heroSelectedName: document.getElementById("heroSelectedName"),
        heroSelectedDiff: document.getElementById("heroSelectedDiff"),
        heroSelectedLaps: document.getElementById("heroSelectedLaps"),
        heroSelectedBpm: document.getElementById("heroSelectedBpm"),
        levelGrid: document.getElementById("levelGrid"),
        btnStart: document.getElementById("btnStart"),
        btnNavPlay: document.getElementById("btnNavPlay"),
        btnFooterPlay: document.getElementById("btnFooterPlay"),
        btnToggleMusic: document.getElementById("btnToggleMusic"),
        btnToggleSfx: document.getElementById("btnToggleSfx"),

        pauseOverlay: document.getElementById("pauseOverlay"),
        pauseLevelInfo: document.getElementById("pauseLevelInfo"),
        btnPauseMusic: document.getElementById("btnPauseMusic"),
        btnPauseSfx: document.getElementById("btnPauseSfx"),
        btnResume: document.getElementById("btnResume"),
        btnRestartPause: document.getElementById("btnRestartPause"),
        btnMenuPause: document.getElementById("btnMenuPause"),

        completeOverlay: document.getElementById("completeOverlay"),
        completeEyebrow: document.getElementById("completeEyebrow"),
        completeTitle: document.getElementById("completeTitle"),
        statTime: document.getElementById("statTime"),
        statBestTime: document.getElementById("statBestTime"),
        statScore: document.getElementById("statScore"),
        statMaxDrift: document.getElementById("statMaxDrift"),
        recordBadge: document.getElementById("recordBadge"),
        btnNextLevel: document.getElementById("btnNextLevel"),
        btnReplayComplete: document.getElementById("btnReplayComplete"),
        btnMenuComplete: document.getElementById("btnMenuComplete"),

        gameOverOverlay: document.getElementById("gameOverOverlay"),
        gameOverMeta: document.getElementById("gameOverMeta"),
        overScore: document.getElementById("overScore"),
        overLap: document.getElementById("overLap"),
        btnRetry: document.getElementById("btnRetry"),
        btnMenuOver: document.getElementById("btnMenuOver"),

        btnMute: document.getElementById("btnMute"),
        muteIcon: document.getElementById("muteIcon"),
        btnRestartHud: document.getElementById("btnRestartHud"),
        btnPause: document.getElementById("btnPause"),
        touchControls: document.getElementById("touchControls"),
      };

      this._initShieldPips();
      this.isTouch = InputManager.isTouchDevice();
    }

    _initShieldPips() {
      this.el.hudShield.innerHTML = "";
      for (let i = 0; i < CONFIG.CAR.maxShield; i++) {
        const pip = document.createElement("span");
        pip.className = "shield-pip";
        this.el.hudShield.appendChild(pip);
      }
    }

    _drawMiniTrack(canvas, def) {
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const w = canvas.width;
      const h = canvas.height;
      const built = TrackBuilder.build(def);
      const b = built.bounds;
      const worldW = b.maxX - b.minX;
      const worldH = b.maxY - b.minY;
      const scale = Math.min((w - 20) / worldW, (h - 14) / worldH);
      const offX = w * 0.5 - (b.minX + worldW * 0.5) * scale;
      const offY = h * 0.5 - (b.minY + worldH * 0.5) * scale;

      ctx.clearRect(0, 0, w, h);

      // Soft neon track ribbon glow
      ctx.beginPath();
      built.points.forEach((p, idx) => {
        const mx = offX + p.x * scale;
        const my = offY + p.y * scale;
        if (idx === 0) ctx.moveTo(mx, my);
        else ctx.lineTo(mx, my);
      });
      ctx.closePath();
      ctx.strokeStyle = MathUtil.hexToRgba(def.palette.primary, 0.25);
      ctx.lineWidth = 7;
      ctx.stroke();

      ctx.strokeStyle = def.palette.primary;
      ctx.lineWidth = 2.4;
      ctx.stroke();

      // Start marker
      ctx.fillStyle = "#ffffff";
      ctx.beginPath();
      ctx.arc(offX + built.start.x * scale, offY + built.start.y * scale, 2.8, 0, Math.PI * 2);
      ctx.fill();

      // Exact 2 obstacle markers
      ctx.fillStyle = "#ff2a5f";
      built.obstacles.forEach((obs) => {
        ctx.beginPath();
        ctx.arc(offX + obs.x * scale, offY + obs.y * scale, 3, 0, Math.PI * 2);
        ctx.fill();
      });
    }

    renderProgress(save) {
      if (!this.el.achievementsGrid) return;
      const earned = new Set(save.achievements || []);
      const unlockedCount = Math.min(LEVEL_DEFS.length, (save.unlockedLevel || 0) + 1);
      const completedCount = (save.completedLevels || []).length;
      if (this.el.progUnlocked) this.el.progUnlocked.textContent = `${unlockedCount} / ${LEVEL_DEFS.length}`;
      if (this.el.progCompleted) this.el.progCompleted.textContent = `${completedCount} / ${LEVEL_DEFS.length}`;
      if (this.el.progAchievements) this.el.progAchievements.textContent = `${earned.size} / ${ACHIEVEMENTS.length}`;
      if (this.el.progBestScore) this.el.progBestScore.textContent = Math.round(save.stats?.bestSingleScore || 0).toLocaleString();

      this.el.achievementsGrid.innerHTML = "";
      ACHIEVEMENTS.forEach((ach) => {
        const isEarned = earned.has(ach.id);
        const card = document.createElement("div");
        card.className = "ach-card" + (isEarned ? " earned" : "");
        card.setAttribute("role", "listitem");
        card.innerHTML = `
          <span class="ach-status">${isEarned ? "★ UNLOCKED" : "LOCKED"}</span>
          <span class="ach-title">${ach.title}</span>
          <span class="ach-desc">${ach.desc}</span>
        `;
        this.el.achievementsGrid.appendChild(card);
      });
    }

    showAchievementToast(ach) {
      if (!this.el.achievementToast) return;
      if (this.el.achToastTitle) this.el.achToastTitle.textContent = ach.title;
      if (this.el.achToastDesc) this.el.achToastDesc.textContent = ach.desc;
      this.el.achievementToast.classList.remove("hidden");
      clearTimeout(this._achTimer);
      this._achTimer = window.setTimeout(() => {
        this.el.achievementToast.classList.add("hidden");
      }, 3400);
    }

    syncHeroSelected(levelId) {
      const lvl = LEVEL_DEFS[levelId] || LEVEL_DEFS[0];
      if (this.el.heroSelectedName) {
        this.el.heroSelectedName.textContent = `${lvl.code} · ${lvl.name}`;
        this.el.heroSelectedName.style.color = lvl.palette.primary;
      }
      if (this.el.heroSelectedDiff) this.el.heroSelectedDiff.textContent = lvl.difficulty;
      if (this.el.heroSelectedLaps) this.el.heroSelectedLaps.textContent = `${lvl.laps} LAPS`;
      if (this.el.heroSelectedBpm) this.el.heroSelectedBpm.textContent = `${lvl.bpm} BPM`;
    }

    renderLevelGrid(state, onSelect, onLaunch) {
      this.el.levelGrid.innerHTML = "";
      const unlockedMax = state.save.unlockedLevel || 0;
      const completed = new Set(state.save.completedLevels || []);

      LEVEL_DEFS.forEach((lvl) => {
        const isLocked = lvl.id > unlockedMax;
        const isCompleted = completed.has(lvl.id);
        const isSelected = lvl.id === state.selectedLevel && !isLocked;
        const card = document.createElement("button");
        card.type = "button";
        card.setAttribute("role", "listitem");
        card.setAttribute("aria-disabled", String(isLocked));
        card.className =
          "level-card" +
          (isSelected ? " selected" : "") +
          (isCompleted ? " completed" : "") +
          (isLocked ? " locked" : "");
        card.style.setProperty("--card-accent", lvl.palette.primary);

        const diffLevel = lvl.id + 1;
        const diffBars = Array.from({ length: 5 }, (_, idx) =>
          `<span class="diff-bar${idx < diffLevel ? " on" : ""}"></span>`
        ).join("");

        const best = state.save.bestTimes[lvl.id];
        const hazardText = lvl.obstacles.map((o) => o.label).join(" · ");
        const statusText = isLocked ? "LOCKED" : isCompleted ? "✓ DONE" : isSelected ? "READY" : "SELECT";

        card.innerHTML = `
          <div class="level-card-top">
            <span class="level-num">CIRCUIT ${lvl.code}</span>
            <span class="level-diff-pill">${isLocked ? "LOCKED" : lvl.difficulty}</span>
          </div>
          <div class="level-preview-wrap">
            <canvas class="level-preview-canvas" width="220" height="84" aria-hidden="true"></canvas>
            ${isLocked ? '<span class="lock-overlay" aria-hidden="true">LOCKED</span>' : ""}
          </div>
          <span class="level-name">${lvl.name}</span>
          <div class="diff-meter" role="img" aria-label="Difficulty ${diffLevel} of 5">${diffBars}</div>
          <div class="level-meta-row">
            <span>${lvl.laps} ${lvl.laps === 1 ? "LAP" : "LAPS"}</span>
            <span>${lvl.bpm} BPM</span>
          </div>
          <span class="level-hazards">2 HAZARDS: ${hazardText}</span>
          <div class="level-best">
            <span>${best ? "BEST " + MathUtil.formatTime(best) : isLocked ? "CLEAR PREV" : "NO RECORD"}</span>
            <span class="level-action-tag">${statusText}</span>
          </div>
        `;

        const mini = card.querySelector(".level-preview-canvas");
        if (mini) this._drawMiniTrack(mini, lvl);

        card.addEventListener("click", () => {
          if (isLocked) {
            card.classList.remove("shake-locked");
            void card.offsetWidth;
            card.classList.add("shake-locked");
            return;
          }
          if (lvl.id === state.selectedLevel && onLaunch) {
            onLaunch();
          } else {
            onSelect(lvl.id);
          }
        });
        this.el.levelGrid.appendChild(card);
      });
      this.syncHeroSelected(state.selectedLevel);
    }

    syncAudioButtons(musicOn, sfxOn) {
      const mLabel = `MUSIC: ${musicOn ? "ON" : "OFF"}`;
      const sLabel = `SFX: ${sfxOn ? "ON" : "OFF"}`;
      this.el.btnToggleMusic.textContent = mLabel;
      this.el.btnPauseMusic.textContent = mLabel;
      this.el.btnToggleMusic.classList.toggle("off", !musicOn);
      this.el.btnPauseMusic.classList.toggle("off", !musicOn);

      this.el.btnToggleSfx.textContent = sLabel;
      this.el.btnPauseSfx.textContent = sLabel;
      this.el.btnToggleSfx.classList.toggle("off", !sfxOn);
      this.el.btnPauseSfx.classList.toggle("off", !sfxOn);

      const allMuted = !musicOn && !sfxOn;
      this.el.btnMute.classList.toggle("muted", allMuted);
      this.el.btnMute.setAttribute("aria-pressed", String(allMuted));
      this.el.muteIcon.textContent = allMuted ? "OFF" : "SFX";
    }

    syncMode(state) {
      const m = state.mode;
      const inRace = m === "countdown" || m === "playing" || m === "paused";
      this.el.menuOverlay.classList.toggle("hidden", m !== "menu");
      this.el.pauseOverlay.classList.toggle("hidden", m !== "paused");
      this.el.completeOverlay.classList.toggle("hidden", m !== "levelComplete");
      this.el.gameOverOverlay.classList.toggle("hidden", m !== "gameOver");
      this.el.countdownOverlay.classList.toggle("hidden", m !== "countdown");
      this.el.hud.classList.toggle("hidden", !inRace);
      this.el.telemetryBar.classList.toggle("hidden", !inRace);

      const showTouch = this.isTouch && (m === "playing" || m === "countdown");
      this.el.touchControls.classList.toggle("hidden", !showTouch);

      if (m === "paused" && state.track) {
        this.el.pauseLevelInfo.textContent = `${state.track.def.name} · LAP ${state.lap}/${state.track.def.laps}`;
      }

      if (m === "levelComplete" && state.track) {
        const isLast = state.selectedLevel >= LEVEL_DEFS.length - 1;
        const isAcademy = Boolean(state.track.def.noTimePressure);
        this.el.completeEyebrow.textContent = isLast
          ? "ALL 5 CIRCUITS CONQUERED"
          : isAcademy
            ? "ACADEMY GRADUATED"
            : "CIRCUIT CLEARED";
        this.el.completeTitle.textContent = state.track.def.name;
        this.el.statTime.textContent = MathUtil.formatTime(state.raceTime);
        const best = state.save.bestTimes[state.selectedLevel];
        this.el.statBestTime.textContent = best ? MathUtil.formatTime(best) : "--:--.-";
        this.el.statScore.textContent = Math.round(state.score).toLocaleString();
        this.el.statMaxDrift.textContent = Math.round(state.maxDriftBank).toLocaleString();
        this.el.recordBadge.classList.toggle("hidden", !state.newRecord);
        this.el.btnNextLevel.textContent = isLast ? "RETURN HOME" : "NEXT CIRCUIT";
      }

      if (m === "gameOver" && state.track) {
        this.el.gameOverMeta.textContent = `Eliminated on ${state.track.def.name}`;
        this.el.overScore.textContent = Math.round(state.score).toLocaleString();
        this.el.overLap.textContent = `${state.lap - 1} / ${state.track.def.laps}`;
      }
    }

    setCountdownLabel(text) {
      this.el.countdownText.textContent = text;
      // Trigger pop animation cleanly
      this.el.countdownText.style.animation = "none";
      void this.el.countdownText.offsetWidth;
      this.el.countdownText.style.animation = "";
    }

    updateHud(state) {
      if (!state.track || !state.car) return;
      const lvl = state.track.def;
      const car = state.car;

      this.el.hudLevelIndex.textContent = `LVL ${lvl.code} / 05`;
      if (this.el.hudLevelDiff) this.el.hudLevelDiff.textContent = lvl.difficulty;
      this.el.hudLevelName.textContent = lvl.name;
      this.el.hudLevelName.style.color = lvl.palette.primary;
      this.el.hudLap.textContent = String(state.lap);
      this.el.hudLapTotal.textContent = String(lvl.laps);
      if (lvl.timeLimit) {
        const remaining = Math.max(0, lvl.timeLimit - state.raceTime);
        this.el.hudTime.textContent = MathUtil.formatTime(remaining);
        this.el.hudTime.style.color = remaining <= 15 ? "#ff3b5c" : "";
      } else {
        this.el.hudTime.textContent = MathUtil.formatTime(state.raceTime);
        this.el.hudTime.style.color = "";
      }
      this.el.hudScore.textContent = Math.round(state.score).toLocaleString();
      this.el.hudObstacles.textContent = `${state.track.obstacles.length} ACTIVE`;

      // Best time for current circuit
      if (this.el.hudBestTime) {
        const best = state.save.bestTimes[lvl.id];
        this.el.hudBestTime.textContent = best ? MathUtil.formatTime(best) : "--:--.-";
      }

      // Live 3-sector checkpoint lights
      if (this.el.hudSectors) {
        const dots = this.el.hudSectors.children;
        for (let i = 0; i < dots.length; i++) {
          dots[i].classList.toggle("cleared", Boolean(state.checkpointMask & (1 << i)));
        }
      }

      // Live Game Status Indicator
      if (this.el.hudStatusPill && this.el.hudStatusText) {
        let label = "RACING";
        let cls = "status-racing";
        if (state.mode === "countdown") {
          label = "READY";
          cls = "status-ready";
        } else if (state.mode === "paused") {
          label = "PAUSED";
          cls = "status-paused";
        } else if (car.invulnTimer > 0.35) {
          label = "SHIELD HIT";
          cls = "status-hit";
        } else if (car.boosting) {
          label = "BOOSTING";
          cls = "status-boosting";
        } else if (car.drifting) {
          label = "DRIFTING";
          cls = "status-drifting";
        }
        this.el.hudStatusText.textContent = label;
        this.el.hudStatusPill.className = `status-pill ${cls}`;
      }

      // Shield pips
      const pips = this.el.hudShield.children;
      for (let i = 0; i < pips.length; i++) {
        pips[i].classList.toggle("damaged", i >= car.shield);
        pips[i].classList.toggle("critical", car.shield === 1 && i === 0);
      }

      // Speed digital readout + SVG arc gauge (max arc dash length = 107)
      const kmh = Math.round(car.speed * 0.42);
      const maxVisualSpeed = CONFIG.CAR.maxSpeed * CONFIG.CAR.boostSpeedMult;
      const speedRatio = MathUtil.clamp(car.speed / maxVisualSpeed, 0, 1);
      this.el.hudSpeed.textContent = String(kmh);
      if (this.el.hudSpeedArc) {
        const dashOffset = Math.round((1 - speedRatio) * 107);
        this.el.hudSpeedArc.setAttribute("stroke-dashoffset", String(dashOffset));
        this.el.hudSpeedArc.classList.toggle("boost-color", car.boosting);
      }

      // Boost gauge + live ready/full/low state feedback
      const boostPct = Math.round((car.boost / CONFIG.CAR.maxBoost) * 100);
      const isFull = boostPct >= 100;
      const isReady = boostPct >= CONFIG.CAR.minBoostToStart;
      this.el.hudBoostPct.textContent = `${boostPct}%`;
      this.el.hudBoostFill.style.width = `${boostPct}%`;
      this.el.hudBoostFill.classList.toggle("active", car.boosting);
      this.el.hudBoostFill.classList.toggle("full", !car.boosting && isFull);
      this.el.hudBoostFill.classList.toggle("ready", !car.boosting && isReady && !isFull);
      this.el.hudBoostFill.classList.toggle("low", !car.boosting && !isReady);
      if (this.el.hudBoostLabel) {
        this.el.hudBoostLabel.textContent = car.boosting
          ? "NITRO IGNITED"
          : isFull
            ? "NITRO FULL · SHIFT"
            : car.drifting
              ? `CHARGING +${Math.round(state.activeDriftBoostEarned)}%`
              : isReady
                ? "NITRO READY"
                : "LOW NITRO";
      }

      // Drift combo badge
      const showDrift = state.activeDriftPoints >= 10;
      this.el.driftBadge.classList.toggle("hidden", !showDrift);
      if (showDrift) {
        this.el.driftPoints.textContent = `+${Math.round(state.activeDriftPoints)}`;
        this.el.driftMultiplier.textContent = `x${state.driftMult.toFixed(1)}`;
      }

      // Toast banner
      const showToast = state.toastTimer > 0 && state.toastText;
      this.el.toastBanner.classList.toggle("hidden", !showToast);
      if (showToast) {
        this.el.toastBanner.textContent = state.toastText;
        this.el.toastBanner.classList.toggle("danger", state.toastType === "danger");
      }

      // Neon Academy live training guide (shown only on Level 01)
      if (this.el.academyGuide) {
        const showGuide = Boolean(lvl.noTimePressure) && state.mode === "playing";
        this.el.academyGuide.classList.toggle("hidden", !showGuide);
        if (showGuide && state.academy) {
          if (this.el.acadSteer) {
            this.el.acadSteer.classList.toggle("done", state.academy.steered);
            this.el.acadSteer.textContent = state.academy.steered ? "✓ STEER" : "1. STEER";
          }
          if (this.el.acadDrift) {
            this.el.acadDrift.classList.toggle("done", state.academy.drifted);
            this.el.acadDrift.textContent = state.academy.drifted ? "✓ DRIFT" : "2. DRIFT (SPACE)";
          }
          if (this.el.acadBoost) {
            this.el.acadBoost.classList.toggle("done", state.academy.boosted);
            this.el.acadBoost.textContent = state.academy.boosted ? "✓ BOOST" : "3. BOOST (ORB / SHIFT)";
          }
        }
      }
    }
  }

  /* --------------------------------------------------------------------------
     13. GameApp — Main Lifecycle, Fixed-Timestep Loop & Event Orchestration
     -------------------------------------------------------------------------- */
  class GameApp {
    constructor() {
      this.canvas = document.getElementById("gameCanvas");
      this.renderer = new Renderer(this.canvas);
      this.ui = new UIManager();
      this.particles = new ParticleSystem();
      this.saveData = Storage.load();
      this.state = createGameState(this.saveData);
      this.input = new InputManager(this.ui.el.touchControls);
      this.audio = new AudioEngine(this.saveData.musicOn, this.saveData.sfxOn);

      this.rafId = 0;
      this.lastFrameTime = 0;
      this.accumulator = 0;
      this._transitionTimer = 0;
      this._isTransitioning = false;

      this._onResize = this._onResize.bind(this);
      this._loop = this._loop.bind(this);
    }

    init() {
      this._loadLevel(this.state.selectedLevel, true);
      this._bindUI();
      this._bindHomeNav();
      this.input.attach();

      window.addEventListener("resize", this._onResize);
      window.addEventListener("orientationchange", this._onResize);
      const appShell = document.getElementById("app");
      if (typeof ResizeObserver !== "undefined" && appShell) {
        this._resizeObserver = new ResizeObserver(() => this._onResize());
        this._resizeObserver.observe(appShell);
      }
      this._onResize();

      this.ui.syncAudioButtons(this.saveData.musicOn, this.saveData.sfxOn);
      this.ui.renderLevelGrid(this.state, (id) => this.selectLevel(id), () => this.launchFromHome());
      this.ui.renderProgress(this.saveData);
      this.ui.syncMode(this.state);

      this.lastFrameTime = performance.now();
      this.rafId = requestAnimationFrame(this._loop);
    }

    _bindHomeNav() {
      const scroller = this.ui.el.homeScroll;
      if (!scroller) return;
      const links = document.querySelectorAll("[data-nav-link]");
      const sectionIds = ["home", "profile", "circuits", "progress", "controls"];

      links.forEach((link) => {
        link.addEventListener("click", (e) => {
          const targetId = link.getAttribute("data-nav-link");
          const target = targetId ? document.getElementById(targetId) : null;
          if (target) {
            e.preventDefault();
            target.scrollIntoView({ behavior: "smooth", block: "start" });
          }
        });
      });

      const updateActiveNav = () => {
        const scrollTop = scroller.scrollTop + 140;
        let current = "home";
        for (const id of sectionIds) {
          const sec = document.getElementById(id);
          if (sec && sec.offsetTop <= scrollTop) current = id;
        }
        document.querySelectorAll(".nav-link").forEach((a) => {
          a.classList.toggle("active", a.getAttribute("data-nav-link") === current);
        });
      };

      scroller.addEventListener("scroll", updateActiveNav, { passive: true });
    }

    _onResize() {
      this.renderer.resize();
      this.ui.isTouch = InputManager.isTouchDevice();
      const targetZoom = this.renderer.width < 680 ? CONFIG.CAMERA.baseZoomMobile : CONFIG.CAMERA.baseZoomDesktop;
      this.state.camera.zoom = targetZoom;
      this.ui.syncMode(this.state);
    }

    _bindUI() {
      const unlockAudio = () => this.audio.unlock();

      const handlePlayNow = () => {
        unlockAudio();
        this.audio.playUiClick();
        this.launchFromHome();
      };

      this.ui.el.btnStart.addEventListener("click", handlePlayNow);
      if (this.ui.el.btnNavPlay) this.ui.el.btnNavPlay.addEventListener("click", handlePlayNow);
      if (this.ui.el.btnFooterPlay) this.ui.el.btnFooterPlay.addEventListener("click", handlePlayNow);

      const toggleMusic = () => {
        unlockAudio();
        this.saveData.musicOn = !this.saveData.musicOn;
        this.audio.setMusicEnabled(this.saveData.musicOn);
        Storage.save(this.saveData);
        this.ui.syncAudioButtons(this.saveData.musicOn, this.saveData.sfxOn);
        this.audio.playUiClick();
      };

      const toggleSfx = () => {
        unlockAudio();
        this.saveData.sfxOn = !this.saveData.sfxOn;
        this.audio.setSfxEnabled(this.saveData.sfxOn);
        Storage.save(this.saveData);
        this.ui.syncAudioButtons(this.saveData.musicOn, this.saveData.sfxOn);
        if (this.saveData.sfxOn) this.audio.playUiClick();
      };

      const toggleAllMute = () => {
        unlockAudio();
        const shouldMute = this.saveData.musicOn || this.saveData.sfxOn;
        this.saveData.musicOn = !shouldMute;
        this.saveData.sfxOn = !shouldMute;
        this.audio.setMusicEnabled(this.saveData.musicOn);
        this.audio.setSfxEnabled(this.saveData.sfxOn);
        Storage.save(this.saveData);
        this.ui.syncAudioButtons(this.saveData.musicOn, this.saveData.sfxOn);
      };

      this.ui.el.btnToggleMusic.addEventListener("click", toggleMusic);
      this.ui.el.btnPauseMusic.addEventListener("click", toggleMusic);
      this.ui.el.btnToggleSfx.addEventListener("click", toggleSfx);
      this.ui.el.btnPauseSfx.addEventListener("click", toggleSfx);
      this.ui.el.btnMute.addEventListener("click", (e) => {
        toggleAllMute();
        e.currentTarget.blur();
      });

      if (this.ui.el.btnRestartHud) {
        this.ui.el.btnRestartHud.addEventListener("click", (e) => {
          unlockAudio();
          this.startRace();
          e.currentTarget.blur();
        });
      }

      this.ui.el.btnPause.addEventListener("click", (e) => {
        this.togglePause();
        e.currentTarget.blur();
      });
      this.ui.el.btnResume.addEventListener("click", () => this.togglePause());
      this.ui.el.btnRestartPause.addEventListener("click", () => this.startRace());
      this.ui.el.btnMenuPause.addEventListener("click", () => this.returnToMenu());

      this.ui.el.btnNextLevel.addEventListener("click", () => {
        unlockAudio();
        if (this.state.mode === "win" || this.state.selectedLevel >= LEVEL_DEFS.length - 1) {
          this.returnToMenu();
          return;
        }
        const nextId = this.state.selectedLevel + 1;
        this.state.selectedLevel = nextId;
        this.startRace();
      });
      this.ui.el.btnReplayComplete.addEventListener("click", () => this.startRace());
      this.ui.el.btnMenuComplete.addEventListener("click", () => this.returnToMenu());

      this.ui.el.btnRetry.addEventListener("click", () => this.startRace());
      this.ui.el.btnMenuOver.addEventListener("click", () => this.returnToMenu());

      // Keyboard shortcut hooks
      this.input.handlers.pause = () => {
        if (this.state.mode === "playing" || this.state.mode === "paused" || this.state.mode === "countdown") {
          this.togglePause();
        }
      };
      this.input.handlers.restart = () => {
        if (this.state.mode !== "menu") {
          unlockAudio();
          this.startRace();
        }
      };
      this.input.handlers.mute = toggleAllMute;
      this.input.handlers.start = () => {
        if (this.state.mode === "menu" && !this._isTransitioning) {
          unlockAudio();
          this.launchFromHome();
        }
      };

      // Unlock audio on any first interaction
      window.addEventListener("pointerdown", unlockAudio, { once: true });
      window.addEventListener("keydown", unlockAudio, { once: true });
    }

    selectLevel(levelId) {
      if (levelId > (this.saveData.unlockedLevel || 0)) return;
      this.audio.unlock();
      this.audio.playUiClick();
      this.state.selectedLevel = levelId;
      this._loadLevel(levelId, true);
      this.ui.renderLevelGrid(this.state, (id) => this.selectLevel(id), () => this.launchFromHome());
    }

    /** Smoothly fades/zooms out the homepage into the active race countdown. */
    launchFromHome() {
      if (this._isTransitioning || this.state.mode !== "menu") return;
      if (this.state.selectedLevel > (this.saveData.unlockedLevel || 0)) {
        this.state.selectedLevel = this.saveData.unlockedLevel || 0;
      }
      this._isTransitioning = true;
      const overlay = this.ui.el.menuOverlay;
      overlay.classList.add("is-leaving");

      // Pre-load the selected track immediately so canvas zooms right into the grid
      this._loadLevel(this.state.selectedLevel, false);

      clearTimeout(this._transitionTimer);
      this._transitionTimer = window.setTimeout(() => {
        overlay.classList.remove("is-leaving");
        this._isTransitioning = false;
        this.startRace();
      }, 420);
    }

    _loadLevel(levelId, previewMode = false) {
      const def = LEVEL_DEFS[levelId] || LEVEL_DEFS[0];
      this.state.track = TrackBuilder.build(def);
      this.state.car = createCarState(this.state.track.start);
      this.particles.clear();
      this.state.raceTime = 0;
      this.state.lap = 1;
      this.state.checkpointMask = 0;
      this.state.score = 0;
      this.state.activeDriftPoints = 0;
      this.state.activeDriftBoostEarned = 0;
      this.state.driftTime = 0;
      this.state.driftGraceTimer = 0;
      this.state.driftMult = 1.0;
      this.state.maxDriftBank = 0;
      this.state.newRecord = false;
      this.state.impactVignette = 0;
      this.state.sceneFade = previewMode ? 0 : 0.42;
      this.state.academy = { steered: false, drifted: false, boosted: false };
      this.state.toastTimer = 0;
      this.state.camera.x = this.state.car.x;
      this.state.camera.y = this.state.car.y;
      this.state.camera.shake = 0;

      this.audio.setBpm(def.bpm);
      PhysicsEngine.updateObstacles(this.state.track, this.state.worldTime);

      if (!previewMode) {
        this.input.reset();
      }
    }

    startRace() {
      this._loadLevel(this.state.selectedLevel, false);
      this.state.mode = "countdown";
      this.state.countdownTimer = 2.95;
      this.state.lastCountdownInt = 4;
      this.audio.setMusicPlaying(true);
      this.ui.syncMode(this.state);
      this.ui.updateHud(this.state);
    }

    togglePause() {
      if (this.state.mode === "playing" || this.state.mode === "countdown") {
        this._prevActiveMode = this.state.mode;
        this.state.mode = "paused";
        this.input.reset();
        this.audio.setMusicPlaying(false);
        this.ui.syncMode(this.state);
        this.ui.updateHud(this.state);
      } else if (this.state.mode === "paused") {
        this.state.mode = this._prevActiveMode || "playing";
        this.audio.setMusicPlaying(true);
        this.ui.syncMode(this.state);
        this.ui.updateHud(this.state);
      }
    }

    returnToMenu() {
      clearTimeout(this._transitionTimer);
      this._isTransitioning = false;
      this.ui.el.menuOverlay.classList.remove("is-leaving");
      this.state.mode = "menu";
      this.input.reset();
      this.audio.setMusicPlaying(false);
      this._loadLevel(this.state.selectedLevel, true);
      this.ui.renderLevelGrid(this.state, (id) => this.selectLevel(id), () => this.launchFromHome());
      this.ui.renderProgress(this.saveData);
      this.ui.syncMode(this.state);
      if (this.ui.el.homeScroll) {
        this.ui.el.homeScroll.scrollTop = 0;
      }
    }

    _unlockAchievement(id) {
      if (!Array.isArray(this.saveData.achievements)) this.saveData.achievements = [];
      if (this.saveData.achievements.includes(id)) return;
      const ach = ACHIEVEMENTS.find((a) => a.id === id);
      if (!ach) return;
      this.saveData.achievements.push(id);
      Storage.save(this.saveData);
      this.audio.playLap(false);
      this.ui.showAchievementToast(ach);
    }

    _showToast(text, type = "info") {
      this.state.toastText = text;
      this.state.toastType = type;
      this.state.toastTimer = 1.45;
    }

    _handleLevelComplete() {
      const id = this.state.selectedLevel;
      // Circuit completion bonus scaled by circuit difficulty tier
      this.state.score += 1000 * (id + 1);
      const prevBest = this.saveData.bestTimes[id];
      this.state.newRecord = !prevBest || this.state.raceTime < prevBest;
      if (this.state.newRecord) {
        this.saveData.bestTimes[id] = this.state.raceTime;
      }
      if (!this.saveData.bestScores[id] || this.state.score > this.saveData.bestScores[id]) {
        this.saveData.bestScores[id] = Math.round(this.state.score);
      }
      if (!Array.isArray(this.saveData.completedLevels)) {
        this.saveData.completedLevels = [];
      }
      if (!this.saveData.completedLevels.includes(id)) {
        this.saveData.completedLevels.push(id);
      }
      const nextUnlock = Math.min(LEVEL_DEFS.length - 1, id + 1);
      if (nextUnlock > (this.saveData.unlockedLevel || 0)) {
        this.saveData.unlockedLevel = nextUnlock;
      }
      if (!this.saveData.stats) this.saveData.stats = { totalDrifts: 0, totalBoosts: 0, bestSingleScore: 0 };
      if (this.state.score > this.saveData.stats.bestSingleScore) {
        this.saveData.stats.bestSingleScore = Math.round(this.state.score);
      }
      if (id === 0) this._unlockAchievement("first_clear");
      if (this.state.score >= 2500) this._unlockAchievement("high_scorer");
      if (this.saveData.completedLevels.length >= LEVEL_DEFS.length) this._unlockAchievement("champion");
      Storage.save(this.saveData);

      this.state.mode = "levelComplete";
      this.input.reset();
      this.audio.setMusicPlaying(false);
      this.audio.playVictory();
      this.ui.updateHud(this.state);
      this.ui.syncMode(this.state);
    }

    _handleGameOver() {
      this.state.mode = "gameOver";
      this.input.reset();
      this.audio.setMusicPlaying(false);
      this.audio.playGameOver();
      this.ui.updateHud(this.state);
      this.ui.syncMode(this.state);
    }

    _stepSimulation(dt) {
      const st = this.state;
      st.worldTime += dt;

      if (st.toastTimer > 0) {
        st.toastTimer = Math.max(0, st.toastTimer - dt);
      }

      if (st.camera.shake > 0) {
        st.camera.shake = Math.max(0, st.camera.shake - CONFIG.CAMERA.shakeDecay * dt);
      }

      if (st.impactVignette > 0) {
        st.impactVignette = Math.max(0, st.impactVignette - dt * 2.2);
      }

      if (st.sceneFade > 0) {
        st.sceneFade = Math.max(0, st.sceneFade - dt * 1.6);
      }

      if (st.mode === "menu") {
        // Live animated circuit flyover behind menu panel
        PhysicsEngine.updateObstacles(st.track, st.worldTime);
        st.camera.menuOrbitPhase = (st.camera.menuOrbitPhase + dt * 0.04) % 1;
        const sample = st.track.sampleAtFraction(st.camera.menuOrbitPhase);
        st.camera.x = MathUtil.lerp(st.camera.x, sample.x, dt * 2.2);
        st.camera.y = MathUtil.lerp(st.camera.y, sample.y, dt * 2.2);
        this.audio.updateContinuous(dt, false, 0, 0, false);
        return;
      }

      if (st.mode === "countdown") {
        PhysicsEngine.updateObstacles(st.track, st.worldTime);
        st.countdownTimer -= dt;
        const ceilVal = Math.ceil(st.countdownTimer);
        if (ceilVal < st.lastCountdownInt && ceilVal >= 1) {
          st.lastCountdownInt = ceilVal;
          this.ui.setCountdownLabel(String(ceilVal));
          this.audio.playCountdown(false);
        }
        if (st.countdownTimer <= 0) {
          st.mode = "playing";
          this.audio.playCountdown(true);
          this._showToast("GO!", "info");
          this.ui.syncMode(st);
        }
        this.audio.updateContinuous(dt, false, 0, 0, false);
        return;
      }

      if (st.mode === "playing") {
        const input = this.input.read();
        PhysicsEngine.step(
          st,
          input,
          this.particles,
          this.audio,
          {
            showToast: (txt, type) => this._showToast(txt, type),
            onDriftBanked: (pts) => {
              if (!this.saveData.stats) this.saveData.stats = { totalDrifts: 0, totalBoosts: 0, bestSingleScore: 0 };
              this.saveData.stats.totalDrifts += 1;
              this._unlockAchievement("first_drift");
              if (pts >= 400) this._unlockAchievement("drift_king");
              if (st.score > this.saveData.stats.bestSingleScore) {
                this.saveData.stats.bestSingleScore = Math.round(st.score);
              }
              if (st.score >= 2500) this._unlockAchievement("high_scorer");
              Storage.save(this.saveData);
            },
            onBoostCollected: () => {
              if (!this.saveData.stats) this.saveData.stats = { totalDrifts: 0, totalBoosts: 0, bestSingleScore: 0 };
              this.saveData.stats.totalBoosts += 1;
              if (this.saveData.stats.totalBoosts >= 5) this._unlockAchievement("boost_collector");
              Storage.save(this.saveData);
            },
            onLevelComplete: () => this._handleLevelComplete(),
            onGameOver: () => this._handleGameOver(),
          },
          dt
        );
        this.particles.update(dt);

        // Smooth camera with forward look-ahead & velocity zoom
        const car = st.car;
        const targetX = car.x + car.vx * CONFIG.CAMERA.lookAheadFactor;
        const targetY = car.y + car.vy * CONFIG.CAMERA.lookAheadFactor;
        st.camera.x = MathUtil.lerp(st.camera.x, targetX, Math.min(1, CONFIG.CAMERA.followLerp * dt));
        st.camera.y = MathUtil.lerp(st.camera.y, targetY, Math.min(1, CONFIG.CAMERA.followLerp * dt));

        const baseZoom = this.renderer.width < 680 ? CONFIG.CAMERA.baseZoomMobile : CONFIG.CAMERA.baseZoomDesktop;
        const speedRatio = MathUtil.clamp(car.speed / CONFIG.CAR.maxSpeed, 0, 1.4);
        const targetZoom = baseZoom - speedRatio * CONFIG.CAMERA.speedZoomOut;
        st.camera.zoom = MathUtil.lerp(st.camera.zoom, targetZoom, dt * 3.5);

        const driftInt = car.drifting ? MathUtil.clamp(car.slipAngle / 0.72, 0.1, 1) : 0;
        this.audio.updateContinuous(dt, true, speedRatio, driftInt, car.boosting);
        return;
      }

      // Paused / Complete / GameOver
      this.particles.update(dt * 0.4);
      this.audio.updateContinuous(dt, false, 0, 0, false);
    }

    _loop(now) {
      const frameDt = Math.min(CONFIG.MAX_FRAME_DT, Math.max(0, (now - this.lastFrameTime) / 1000));
      this.lastFrameTime = now;

      this.accumulator += frameDt;
      while (this.accumulator >= CONFIG.FIXED_DT) {
        this._stepSimulation(CONFIG.FIXED_DT);
        this.accumulator -= CONFIG.FIXED_DT;
      }

      this.renderer.render(this.state, this.particles);

      if (this.state.mode === "playing" || this.state.mode === "countdown") {
        this.ui.updateHud(this.state);
      }

      this.rafId = requestAnimationFrame(this._loop);
    }
  }

  // Bootstrap cleanly once DOM is ready
  window.addEventListener("DOMContentLoaded", () => {
    const app = new GameApp();
    app.init();
    // Expose safe read-only handle for diagnostics if needed
    window.__NEON_DRIFT__ = app;
  });
})();
