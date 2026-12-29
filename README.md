# NEON DRIFT

A vanilla HTML5 Canvas 2D arcade drift racer built strictly with **4 files** — zero frameworks, zero external asset dependencies, and full desktop/mobile responsiveness.

## Project Structure

```text
NEON_DRIFT_/
├── index.html   # Futuristic homepage (nav, hero, profile, circuits, controls) + game HUD shell
├── style.css    # Animated neon background FX, responsive homepage & mobile HUD styling
├── game.js      # Modular vanilla JS engine, mini track previews, 5 circuits, physics, audio
└── README.md    # Architecture overview, circuits, controls, and run instructions
```

## Architecture (`game.js`)

| Module | Responsibility |
| --- | --- |
| `CONFIG` | Centralized constants for physics, drift scoring, camera, particles, and pickups |
| `MathUtil` | Angle wrapping, clamping, segment closest-point projection, and time formatting |
| `LEVEL_DEFS` | Exactly **5 uniquely named circuits**, each with **exactly 2 obstacles** |
| `Storage` | Safe `localStorage` persistence for best lap times, scores, and audio settings |
| `InputManager` | Unified keyboard + multi-touch pointer control system with focus-loss reset |
| `AudioEngine` | Procedural Web Audio API SFX (engine, tire screech, boost, impacts, fanfare) + synthwave sequencer |
| `TrackBuilder` | Closed Catmull-Rom spline builder, outward normals, speed pads, pickups, and boundary projection |
| `ParticleSystem` | Persistent fading skid marks, drift sparks, nitro flames, and impact rings |
| `GameState` | Organized state machine (`menu`, `countdown`, `playing`, `paused`, `levelComplete`, `gameOver`) |
| `PhysicsEngine` | Fixed-timestep (`1/60s`) drift physics, boost energy, checkpointed laps, and exact capsule collisions |
| `Renderer` | High-DPI DPR-aware Canvas 2D renderer, layered neon tracks, detailed car chassis, speed lines, and minimap |
| `UIManager` | Live HUD telemetry, level cards, countdown, pause/complete/wrecked overlays, and responsive touch UI |
| `GameApp` | Main `requestAnimationFrame` loop, resize handling, and lifecycle orchestration |

## Circuits & Obstacles (5 Levels · 2 Hazards Each)

| # | Circuit Name | Difficulty | Laps | BPM | Obstacle 1 | Obstacle 2 |
| --- | --- | --- | --- | --- | --- | --- |
| 01 | **NEON ACADEMY** | ACADEMY | 1 (No timer) | 118 | Static Barrier | Energy Gate |
| 02 | **PULSE CIRCUIT** | STREET | 2 (75s timer) | 121 | Moving Barrier | Laser Gate |
| 03 | **SHADOW RUSH** | PRO | 3 | 126 | Rotating Blocker | Moving Lasers |
| 04 | **VELOCITY STORM** | ELITE | 3 | 128 | Sliding Barrier | Pulse Hazard |
| 05 | **HYPERNOVA FINAL** | APEX | 3 | 134 | Rotating Laser Barrier | Moving Energy Wall |

## Achievements & Progress (`localStorage`)

- **Sideways Rookie:** Bank your first drift combo
- **Drift Sovereign:** Bank a single drift of 400+ points
- **Nitro Hunter:** Collect 5 boost energy orbs
- **Academy Graduate:** Complete Level 01 (`NEON ACADEMY`)
- **Neon Legend:** Score 2,500+ points in a single run
- **Hypernova Champion:** Complete all 5 neon circuits

Levels unlock sequentially after completing the previous circuit, with best times, best scores, earned awards, and audio preferences saved automatically in your browser.

## Controls

### Windows / Desktop
- **Drive / Steer:** `W` `A` `S` `D` or Arrow Keys
- **Drift (Handbrake):** `Space`
- **Nitro Boost:** `Shift` or `B`
- **Pause:** `P` or `Esc`
- **Restart Circuit:** `R`
- **Mute / Unmute All Audio:** `M`
- **Launch from Menu:** `Enter`

### Mobile / Touch
- On touch-capable devices, responsive left steering (`◀` / `▶`) and right pedal (`GAS`, `BRK`, `DRFT`, `N2O`) buttons appear automatically during gameplay.

## Running Locally

Open `index.html` directly in any modern browser, or serve the folder over HTTP:

```bash
python -m http.server 8080
```

Then visit `http://localhost:8080`.
