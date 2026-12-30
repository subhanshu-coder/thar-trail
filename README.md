# Ridgeline Drive

A fictional mountain valley city built for off-road driving. It has streamed procedural terrain, a straight main street, rows of larger 3D homes, two fort landmarks on the reduced mountain ridges, a mountain river, dam, waterfall, and a stone arch bridge.

## Play

Open the [live Render build](https://thar-trail-phase1.onrender.com/).

- **W / ↑, S / ↓** throttle, brake, and reverse
- **A / ←, D / →** steer
- **Space** handbrake
- **1 / 2 / 3 / 4** chase, hood, side, overhead cameras; **C** cycle views
- **R** reset

Click the game canvas before driving so it receives keyboard input. Click the corner map to enlarge it; use + / − to zoom.

## Current implementation

- Fictional mountain and valley terrain is generated in a Web Worker and streamed in seamless tiles around the jeep. No Jaisalmer, Rajasthan, Copernicus or OSM map data is used for the shipped world.
- The straight main street, dam, river and waterfall use original 3D scene geometry; a CC0 stone arch bridge model sits at the crossing.
- Thirty or more larger 3D house instances are arranged in rows beside the main street, using three licensed house models scaled by target building height. Smaller acacias and date palms are placed around the city. A separate open-top CC0 4×4 GLB sits over four animated wheels.
- A different unbranded open-top 4×4 model, with static wheel patches removed where needed and four animated wheels, suspension travel, a fixed 120 Hz update loop, vehicle cameras, HUD, map, impact response, ruts, dust, and synthesized engine tone.
- CC0 Poly Haven sand maps and Rogland Overcast HDRI. WebGPU motion blur and god rays are optional; WebGL2 remains the default.

## Still missing

- Rapier, a physics worker, full tyre-slip simulation, damage, winch, vehicle selection, game modes, wildlife, and verified 60 FPS at 1080p.
- The city is fictional. House and bridge models are licensed general assets, not scans of a specific real city. River and dam are invented scenery, not surveyed hydrology.
- The rendered water, waterfall, and dam are 3D meshes; the bridge is a CC0 GLB. The house and plant models are 3D GLBs.

## Development

```sh
npm install
npm run dev
```

The build prepares the CC0 vehicle, HDRI, sand maps, and local terrain tiles. Sources and licenses are listed in [CREDITS.md](CREDITS.md).
