# Thar Trail

A browser driving prototype on the real Jaisalmer–Kuldhara–Sam corridor.

## Play

Open the [live Render build](https://thar-trail-phase1.onrender.com/).

- **W / ↑, S / ↓** throttle, brake, and reverse
- **A / ←, D / →** steer
- **Space** handbrake
- **1 / 2 / 3 / 4** chase, hood, side, overhead cameras; **C** cycle views
- **R** reset

Click the game canvas before driving so it receives keyboard input. Click the corner map to enlarge it; use + / − to zoom.

## Current implementation

- Vite + TypeScript, Three.js WebGL2 default renderer, with WebGPU available using `?renderer=webgpu`.
- Local streamed Copernicus GLO-30 elevation tiles, converted at build time into metre-scaled terrain. The terrain worker loads and unloads tiles around the jeep.
- A CC0 open-top off-road 4×4 GLB with embedded PBR textures, with visible procedural wheel assemblies that steer, articulate, spin, and show tread blocks.
- 120 Hz fixed-step custom vehicle updates on the main thread, four terrain height samples, spring-damper wheel travel, body pitch/roll, basic keyboard driving, chase/hood views, HUD, and synthesized engine tone.
- Terrain mesh density is kept at DEM resolution to reduce frame cost. Build-time OpenStreetMap import draws mapped roads and building footprints. The clickable local map shows nearby OSM roads and the jeep heading. Tyres lay persistent ruts and visible wheel stamps on soil/off-road and mapped unpaved surfaces; mapped paved roads are excluded.
- CC0 Poly Haven Sand 01 diffuse, OpenGL normal, roughness, and AO maps; CC0 Poly Haven Rogland Overcast HDRI for environment lighting; physical daylight sky; soft shadow maps; ACES tone mapping.
- WebGPU screen-space motion blur and raymarched god rays. The WebGL2 fallback renders without these WebGPU post-processing effects.
- A simple GPU-drawn dust point trail while accelerating.

## Still missing

- Rapier, physics on a Web Worker, complete suspension/contact simulation, tyre slip, surface-dependent grip and rolling resistance, damage, winch, pressure controls, and digging/stuck behaviour.
- OSM coverage varies and does not guarantee every road, building, tree, or animal. OSM landuse/camp/historic/windmill features are imported but not yet rendered as detailed landmarks; mapped tree nodes and animals are not yet represented. Roads are terrain-following but are not flattened into the DEM.
- Full sand deformation beyond shallow persistent ruts; wind/weather-dependent particle simulation and layered audio.
- Cascaded shadows, screen-space AO, heat haze, bloom, a color-grading LUT, and performance presets.
- Five vehicle handling variants and a garage, landmarks, vegetation, wildlife, checkpoint/rally and dune-climb modes, minimap, gamepad, pause/settings, and optimization.
- Verified 60 FPS at 1080p on a mid-range laptop.

The current result is still a prototype and has not been proven photorealistic. The HDRI and terrain maps are real CC0 assets, but not every visual effect from the request is present. The car's visual model and physics model are not yet integrated at the wheel level.

## Development

```sh
npm install
npm run dev
```

The build prepares the CC0 vehicle, HDRI, sand maps, and local terrain tiles. Sources and licenses are listed in [CREDITS.md](CREDITS.md).
