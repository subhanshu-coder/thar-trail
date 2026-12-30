# Ridgeline Drive

A fictional mountain valley city built for off-road driving. It has streamed procedural terrain, a straight main street, rows of larger 3D homes, two fort landmarks on the reduced mountain ridges, a mountain river, dam, waterfall, and a raised steel truss bridge.

## Play

Open the [live Render build](https://thar-trail-phase1.onrender.com/).

- **W / ↑, S / ↓** throttle, brake, and reverse
- **A / ←, D / →** steer
- **Space** handbrake
- **1 / 2 / 3 / 4** chase, hood, side, overhead cameras; **C** cycle views
- **R** reset

Choose a vehicle from the DRIVE VEHICLE menu or press V to cycle models. Click the game canvas before driving so it receives keyboard input. Click the corner map to enlarge it; use + / − to zoom.

## Current implementation

- Fictional mountain and valley terrain is generated in a Web Worker and streamed in seamless tiles around the jeep. No Jaisalmer, Rajasthan, Copernicus or OSM map data is used for the shipped world.
- The straight main street, dam, river and waterfall use original 3D scene geometry; a CC0 55 m steel truss bridge is enlarged to a 92 m crossing above the river surface.
- Thirty or more larger 3D house instances are arranged in rows beside the main street, using three licensed house models scaled to 7.5–10 m building heights for a more proportional streetscape. Smaller acacias and date palms are placed around the city. Five licensed CC0 GLB vehicles are selectable from the driving HUD: an off-road 4×4, dune buggy, crew-cab pickup, armoured scrap truck, and military utility vehicle. Each model's own wheel pivots animate; models with front steering pivots steer independently.
- The selected vehicle's named wheel pivots spin continuously from vehicle speed and its front steering pivots follow input; the same setup includes suspension travel, 120 Hz vehicle updates, cameras, HUD, map, impacts, persistent ruts, dust, and synthesized engine tone.
- CC0 Poly Haven sand maps and Rogland Overcast HDRI. WebGPU motion blur and god rays are optional; WebGL2 remains the default.

## Still missing

- Rapier, a physics worker, full tyre-slip simulation, damage, winch, vehicle selection, game modes, wildlife, and verified 60 FPS at 1080p.
- The city is fictional. House and bridge models are licensed general assets, not scans of a specific real city. River and dam are invented scenery, not surveyed hydrology.
- The widened river and waterfall are 3D meshes with scrolling flow detail and animated surface waves; the dam remains original 3D geometry, and the bridge is a CC0 GLB. The house and plant models are 3D GLBs.

## Development

```sh
npm install
npm run dev
```

The build prepares the CC0 vehicle, HDRI, sand maps, and local terrain tiles. Sources and licenses are listed in [CREDITS.md](CREDITS.md).

Dune Field's feature page was used as a visual reference for persistent tracks, sand spray, and water flow. Its game assets were not copied or downloaded.
