# Thar Trail

An early browser driving prototype for the Jaisalmer–Kuldhara–Sam corridor. It uses real OpenStreetMap street tiles, a moving 4×4 marker, a speed/gear/heading HUD, landmark reset buttons, and touch controls. Movement is flat map-based arcade driving, not 3D terrain physics.

## Run locally

```sh
python -m http.server 5173
```

Open `http://localhost:5173`, then use **W/A/S/D** or arrow keys to drive and steer. **Space** is the handbrake, **R** resets at Jaisalmer Fort, and **F** toggles camera follow. Use the landmark buttons to reset at Kuldhara or Sam. Map tiles are served by OpenStreetMap's public map service and require an internet connection. A Render Blueprint is included in `render.yaml` for a static site deploy.

## Verified anchors

- Jaisalmer Fort: `26.912936, 70.912508` (Government of India, National Monuments Authority).
- Kuldhara: `26.87000, 70.78500`.
- Sam: `26.82972, 70.50694`.

## Architecture and next phases

- Current phase preview: Leaflet renders OSM raster tiles; a custom 2D arcade vehicle advances in geographic coordinates and the map camera follows it. No road snapping or collision is implemented.
- Terrain work in progress: a Python converter accepts a local Copernicus GLO-30 GeoTIFF and emits 30 m float32 terrain tiles in UTM 42N with shared edge samples; a TypeScript worker loads tile manifests and prepares meshes. The DEM itself is not included, and this pipeline is not yet wired into the current map preview.
- Planned: WebGPU-first Three.js terrain view with WebGL2 fallback, terrain LOD and detail; then 120 Hz worker-based Rapier raycast-wheel physics; then deformation and particles; then visual polish, vehicles, landmarks, audio, modes, and performance work.

Copernicus DEM data can be acquired through the relevant authorized distribution service. Run the converter as `python scripts/convert_dem.py path/to/copernicus_glo30.tif` after installing Python `rasterio` and `numpy`. The source must cover the corridor and use a valid CRS.

## Current limitations

- No DEM-backed elevation, terrain collision, suspension, minimap, 3D garage, audio, or rally gameplay loop yet.
- The public OSM tile service has a usage policy and is not a bulk tile download service. For production traffic, use an appropriate tile provider or self-hosted tiles while keeping OSM attribution and ODbL obligations.
- 60 FPS performance has not been measured. No target performance claim is made for the current prototype.

See [CREDITS.md](CREDITS.md) for sources and licenses.
