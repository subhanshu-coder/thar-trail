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
- A CC0 open-top off-road 4×4 GLB with embedded PBR textures. Static wheel meshes are filtered before enabling a single four-corner animated wheel set with steering, suspension travel, rotation, and tread blocks.
- 120 Hz fixed-step custom vehicle updates on the main thread, four terrain height samples, spring-damper wheel travel, body pitch/roll, custom house-model collision with a rebound, body kick, and impact sound, plus keyboard driving, four cameras, HUD, and synthesized engine tone.
- Terrain mesh density is kept at DEM resolution to reduce frame cost. Build-time OpenStreetMap import supplies road data to the local map and house placement; road meshes are hidden in the current off-road view. OSM buildings are omitted; a custom settlement uses three textured CC0 house models (Indian house, desert adobe, and haveli) at terrain-checked sizes on level ground near the start. Date palms and acacias add sparse extra tree silhouettes around homes; additional placement is explicitly procedural. OSM tree nodes and rows are also retained. Custom house-model footprints block the vehicle and push the jeep clear on impact. The clickable local map shows nearby OSM roads and jeep heading. Tyres lay shallow ruts and visible overlapping wheel stamps on soil/off-road and mapped unpaved surfaces; mapped paved roads are excluded. Vehicle motion is held until terrain data is available, and the terrain worker loads new tiles before removing old ones.
- CC0 Poly Haven Sand 01 diffuse, OpenGL normal, roughness, and AO maps; CC0 Poly Haven Rogland Overcast HDRI for environment lighting; physical daylight sky; soft shadow maps; ACES tone mapping.
- WebGPU screen-space motion blur and raymarched god rays. The WebGL2 fallback renders without these WebGPU post-processing effects.
- A simple GPU-drawn dust point trail while accelerating.

## Still missing

- Rapier, physics on a Web Worker, complete suspension/contact simulation, tyre slip, surface-dependent grip and rolling resistance, damage, winch, pressure controls, and digging/stuck behaviour.
- OSM coverage varies and does not guarantee every road, building, or tree. The CC0 acacia appears at mapped OSM tree nodes and rows, not as a verified khejri model. Date palms are decorative settlement-yard placements, not mapped vegetation. The custom village mixes CC0 Indian house, adobe and haveli meshes; none are scans of specific Jaisalmer houses. No sea or large river appears because Jaisalmer is inland in the Thar Desert; the fort is on Trikuta Hill. Animal models and detailed photogrammetric Jaisalmer Fort/Kuldhara meshes are still missing. Mapped roads are terrain-following but are not flattened into the DEM.
- Full sand deformation beyond shallow persistent ruts; wind/weather-dependent particle simulation and layered audio.
- Cascaded shadows, screen-space AO, heat haze, bloom, a color-grading LUT, and performance presets.
- Five vehicle handling variants and a garage, landmarks, vegetation, wildlife, checkpoint/rally and dune-climb modes, minimap, gamepad, pause/settings, and optimization.
- Verified 60 FPS at 1080p on a mid-range laptop.

The current result is still a prototype and has not been proven photorealistic or measured at the 60 FPS target. The collision and wheel work improves the driving loop, but the vehicle remains a generic CC0 off-road model, and OSM buildings are footprint-based extrusions rather than surveyed photogrammetry.

## Development

```sh
npm install
npm run dev
```

The build prepares the CC0 vehicle, HDRI, sand maps, and local terrain tiles. Sources and licenses are listed in [CREDITS.md](CREDITS.md).
