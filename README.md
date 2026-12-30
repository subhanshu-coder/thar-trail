# Thar Trail

Open-world driving game prototype for the Jaisalmer Fort–Kuldhara–Sam corridor.

## Architecture

- Vite + TypeScript browser app.
- Three.js WebGPU renderer, with WebGL2 fallback.
- A Web Worker streams real Copernicus GLO-30 COG height windows directly from the public AWS registry. If the browser or provider blocks remote range requests, the same worker reads local converted `.f32` terrain tiles.
- The converter reprojects the corridor into UTM 42N metres, keeps shared border samples between 1.2 km terrain tiles, and writes a manifest used by the stream worker.
- Phase 1 is the terrain view and free camera. Phase 2 adds the first jeep and raycast-wheel physics after terrain is tested.

## Run

```sh
npm install
npm run dev
```

Click the view for mouse look. Use W/A/S/D to move, Shift to move faster, Q/E to change altitude, R to return to the Fort start, and Esc to release the mouse. The browser needs internet access to stream the public COG unless local terrain files exist under `public/terrain/`.

The precise source tile for the corridor is `Copernicus_DSM_COG_10_N26_00_E070_00_DEM`. To make local stream tiles:

```sh
python scripts/download_dem.py
python scripts/convert_dem.py work/Copernicus_DSM_COG_10_N26_00_E070_00_DEM.tif
```

The scripts require Python, rasterio, and numpy. `public/terrain/` is gitignored because a full corridor tile set can be large; the browser uses the public COG by default.

## Verified corridor anchors

- Jaisalmer Fort: `26.912936, 70.912508` (Government of India, National Monuments Authority).
- Kuldhara: `26.87000, 70.78500`.
- Sam: `26.82972, 70.50694`.

## Phase 1 status and risks

The first 3D terrain view is implemented. It uses a real Copernicus DSM; it will not invent elevations if the source is unavailable. Browser access to the S3 COG depends on range-request/CORS support. The local conversion path is the fallback. Roads, 3D landmarks, vehicle physics, texture assets, and optimization are still pending. 60 FPS at 1080p has not been verified on a mid-range laptop.

See [CREDITS.md](CREDITS.md) for source attribution and licenses.
