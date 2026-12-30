# Thar Trail

A browser driving prototype set on the real Jaisalmer–Kuldhara–Sam corridor.

## Play

Open the [live Render build](https://thar-trail-phase1.onrender.com/).

- **W / S** throttle, brake, and reverse
- **A / D** steer
- **Space** handbrake
- **C** switch chase and hood cameras
- **R** reset at the Jaisalmer Fort start

Click the game canvas before driving so it receives keyboard input. The HUD reports speed, gear, engine RPM, terrain source, and renderer.

## Current implementation

- Vite + TypeScript, Three.js WebGPU renderer with WebGL2 fallback.
- Local streamed Copernicus GLO-30 elevation tiles, converted at build time into metre-scaled terrain. The worker loads and unloads terrain around the jeep.
- One original, unbranded open-top jeep with visible wheels and steering, terrain height sampling at the four wheels, body pitch/roll, keyboard driving, chase/hood views, HUD, and synthesized engine tone.
- Subdivided terrain mesh with wind-aligned procedural dune ridges that continue into the terrain height sampler, Poly Haven Sand 01 diffuse/normal/roughness/AO maps, Poly Haven Rogland Overcast HDRI for environment lighting, a procedural daylight sky, cloud sprites, soft shadows, and ACES tone mapping.
- WebGPU motion blur on the WebGPU renderer. WebGL2 fallback renders without the WebGPU post-processing pass.
- A low-visibility dust wake from the rear wheels while accelerating, smaller HUD, and slower acceleration/steering response.

This is an early driving prototype. The current vehicle motion is still a lightweight custom approximation. It does not yet use Rapier or a dedicated 120 Hz physics worker. Wheel samples provide a spring-like body response, but the GLB's wheels do not steer or articulate and there is no proper tyre-slip model, surface grip model, or vehicle damage. Terrain still uses Copernicus's 30 m source and the fine dune relief is procedural; tyre ruts and persistent deformation are not implemented. GPU-style dust points are a simple prototype, not a full particle simulation. Volumetric light shafts and camera/object motion blur are not implemented; the current motion blur is a WebGPU screen-space pass. The lighting is an early pass and has not been measured or validated at 60 FPS on a mid-range laptop.

## Not implemented yet

- OpenStreetMap roads, buildings, and land use; road surface classification.
- Fine procedural dunes, rocks, gravel, tyre deformation, dust/roost particles, winch, and tyre pressure.
- HDRI environment, full time-of-day cycle, cascaded shadows, SSAO, volumetric shafts, heat haze, motion blur, bloom, and LUT controls.
- Five-vehicle garage, distinct vehicle setups, layered engine/tyre/wind audio, landmarks, vegetation, wildlife, rally/checkpoint and dune-climb modes, minimap, gamepad, pause/settings, and graphics presets.
- Performance profiling or a verified 60 FPS at 1080p.

These are remaining production tasks, not features represented by the current build. The game should be tested in phases as they are implemented.

## Development

```sh
npm install
npm run dev
```

The build-time terrain preparation script creates the local corridor tiles from Copernicus GLO-30 data. See the repository scripts and [CREDITS.md](CREDITS.md) for the data source and attribution.
