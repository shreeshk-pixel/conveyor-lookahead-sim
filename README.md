# Conveyor Lookahead Sim

An interactive 3D simulation of a three-zone accumulation conveyor with a lookahead camera gate. It compares three zone-control modes, **Always on**, **Timeout** and **Vision lookahead**, on energy use, restarts and package delay.

Live site: https://conveyor-lookahead-sim.vercel.app

## Features

- Warehouse scene rendered with Three.js: PBR materials, HDRI lighting, soft shadows, ambient occlusion, bloom and anti-aliasing.
- Belts scroll at belt speed and stop when their zone sleeps. Rollers spin, and LED strips and beacons show each zone's state.
- The camera gate scans each package and wakes the downstream zones just in time.
- Controller panel with mode, arrival pattern, energy, kJ per package, restarts and delays.
- A timeline scrubber, a compare-all-modes table and camera presets.
- Low / Medium / High quality toggle. Phones start on Low.

## Run locally

The site is static and has no build step. Serve the folder with any static server:

```
python3 -m http.server 8080
```

Then open http://localhost:8080.

## Tests

The simulation model lives in `src/sim.js`. The tests use Node's built-in test runner (Node 18+):

```
npm test
```

## Assets and licenses

- Three.js r187 (MIT), vendored in `lib/three/` (see `lib/three/LICENSE`).
- PBR textures from ambientCG (CC0), downscaled to 512 px JPG.
- HDRI from Poly Haven (CC0), desaturated and downscaled to 512×256.
