# Conveyor Lookahead Sim

An interactive 3D simulation of a three-zone accumulation conveyor with a lookahead camera gate. It compares three zone-control modes, **Always on**, **Timeout** and **Vision lookahead**, on energy use, restarts and package delay.

Live site: https://conveyor-lookahead-sim.vercel.app

## Features

- Warehouse scene rendered with Three.js: PBR materials, HDRI lighting, soft shadows, ambient occlusion, bloom and anti-aliasing.
- Belts scroll at belt speed and stop when their zone sleeps. Rollers spin, and LED strips and beacons show each zone's state.
- The camera gate scans each package and wakes the downstream zones just in time.
- Controller panel with mode, arrival pattern, energy, kJ per package, restarts and delays.
- Play / reset / step and Rec controls in the controller panel, a compare-all-modes table, camera presets and a **Rec** button that records the view and controller readout to a .webm video.
- Low / Medium / High quality toggle. Phones start on Low.

## Simulation model

The simulation logic is in `src/reference_sim.js`, the reference conveyor engine (fixed 0.05 s steps, 1200 steps = 60 s, CPython-compatible MT19937 random generator, seed 42 by default). `src/sim.js` wraps it without changing its behaviour and exposes the values the 3D scene, controller panel, timeline and compare table use.

## Run locally

The site is static and has no build step. Serve the folder with any static server:

```
python3 -m http.server 8080
```

Then open http://localhost:8080.

## Tests

The tests check the model against the reference engine's results step by step. They use Node's built-in test runner (Node 18+):

```
npm test
```

## Assets and licenses

- Three.js r187 (MIT), vendored in `lib/three/` (see `lib/three/LICENSE`).
- PBR textures from ambientCG (CC0), downscaled to 512 px JPG; 1K/2K versions in `assets/tex-hi/` load on demand at High quality (includes Concrete047A and SurfaceImperfections003).
- three-gpu-pathtracer 0.0.28 and three-mesh-bvh 0.9.18 (MIT), bundled in `lib/pathtracer/` for the experimental Photo mode (see `lib/pathtracer/LICENSE`).
- HDRI from Poly Haven (CC0), desaturated and downscaled to 512×256.
