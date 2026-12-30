import { fromUrl } from 'geotiff';
import { mkdir, writeFile, access } from 'node:fs/promises';
import path from 'node:path';

const tileName = 'Copernicus_DSM_COG_10_N26_00_E070_00_DEM';
const url = `https://copernicus-dem-30m.s3.amazonaws.com/${tileName}/${tileName}.tif`;
const outDir = path.resolve('public/terrain');
const fort = { lat: 26.912936, lon: 70.912508 };
const anchors = [fort, { lat: 26.87, lon: 70.785 }, { lat: 26.82972, lon: 70.50694 }];
const marginM = 1200;
const tileCells = 128;

try { await access(path.join(outDir, 'manifest.json')); console.log('Copernicus terrain already prepared.'); process.exit(0); } catch {}
await mkdir(outDir, { recursive: true });
console.log('Reading Copernicus GLO-30 COG metadata and extracting the Jaisalmer corridor...');
const tiff = await fromUrl(url, { allowFullFile: false, cacheSize: 16 });
const image = await tiff.getImage();
const [west, south, east, north] = image.getBoundingBox();
const width = image.getWidth(), height = image.getHeight();
const mppX = (east - west) * 111320 * Math.cos(fort.lat * Math.PI / 180) / width;
const mppZ = (north - south) * 111320 / height;
const originPx = (fort.lon - west) / (east - west) * width;
const originPy = (north - fort.lat) / (north - south) * height;
const points = anchors.map(p => ({
  x: (p.lon - fort.lon) * 111320 * Math.cos(fort.lat * Math.PI / 180),
  z: (fort.lat - p.lat) * 111320
}));
const minX = Math.min(...points.map(p => p.x)) - marginM;
const maxX = Math.max(...points.map(p => p.x)) + marginM;
const minZ = Math.min(...points.map(p => p.z)) - marginM;
const maxZ = Math.max(...points.map(p => p.z)) + marginM;
const px0 = Math.max(0, Math.floor(originPx + minX / mppX));
const px1 = Math.min(width, Math.ceil(originPx + maxX / mppX) + 1);
const py0 = Math.max(0, Math.floor(originPy + minZ / mppZ));
const py1 = Math.min(height, Math.ceil(originPy + maxZ / mppZ) + 1);
const raster = await image.readRasters({ window: [px0, py0, px1, py1], interleave: true });
const source = ArrayBuffer.isView(raster) ? raster : raster[0];
const cols = px1 - px0, rows = py1 - py0;
const sample = (x, y) => Number(source[y * cols + x]);
const ox = Math.max(0, Math.min(cols - 1, Math.round(originPx - px0)));
const oy = Math.max(0, Math.min(rows - 1, Math.round(originPy - py0)));
const originElevation = sample(ox, oy);
const tiles = [];
for (let y0 = 0; y0 < rows - 1; y0 += tileCells) {
  for (let x0 = 0; x0 < cols - 1; x0 += tileCells) {
    const tileCols = Math.min(tileCells + 1, cols - x0);
    const tileRows = Math.min(tileCells + 1, rows - y0);
    const values = new Float32Array(tileCols * tileRows);
    for (let y = 0; y < tileRows; y++) for (let x = 0; x < tileCols; x++) values[y * tileCols + x] = sample(x0 + x, y0 + y);
    const file = `tile_${String(Math.floor(y0 / tileCells)).padStart(3, '0')}_${String(Math.floor(x0 / tileCells)).padStart(3, '0')}.f32`;
    await writeFile(path.join(outDir, file), Buffer.from(values.buffer));
    tiles.push({
      file,
      x: (px0 + x0 - originPx) * mppX,
      z: (py0 + y0 - originPy) * mppZ,
      cols: tileCols,
      rows: tileRows
    });
  }
}
const manifest = { source: 'Copernicus DEM GLO-30 COG', sampleSpacingX: mppX, sampleSpacingZ: mppZ, originElevation, tiles };
await writeFile(path.join(outDir, 'manifest.json'), JSON.stringify(manifest));
console.log(`Prepared ${tiles.length} seam-sharing Copernicus terrain tiles (${cols} × ${rows} samples).`);
