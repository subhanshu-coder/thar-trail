import { fromUrl, type GeoTIFF, type GeoTIFFImage } from 'geotiff';

type Tile = { file: string; x: number; z: number; cols: number; rows: number };
type Manifest = { source: string; sampleSpacingX: number; sampleSpacingZ: number; originElevation: number; tiles: Tile[] };
type Init = { type: 'init'; mode?: 'custom-city'; localBase: string; remoteUrl: string; origin: { lat: number; lon: number } };
type Camera = { type: 'camera'; x: number; z: number };
let localBase = '', manifest: Manifest | null = null, tiff: GeoTIFF | null = null, image: GeoTIFFImage | null = null, customCity = false;
let remoteOriginPx = 0, remoteOriginPy = 0, remoteMppX = 0, remoteMppY = 0, originElevation = 0;
const loaded = new Set<string>(), queued = new Set<string>();
const cells = 128;

self.onmessage = async ({ data }: MessageEvent<Init | Camera>) => {
  try {
    if (data.type === 'init') { await init(data); return; }
    if (data.type === 'camera') await stream(data.x, data.z);
  } catch (error) {
    self.postMessage({ type: 'error', message: error instanceof Error ? error.message : String(error) });
  }
};

async function init(args: Init) {
  if (args.mode === 'custom-city') { customCity = true; originElevation = 0; self.postMessage({ type: 'ready', source: 'FICTIONAL MOUNTAIN VALLEY CITY', originElevation }); return; }
  localBase = args.localBase;
  const local = await fetch(`${localBase}/manifest.json`);
  if (local.ok) {
    manifest = await local.json() as Manifest;
    if (!manifest.tiles.length || !manifest.sampleSpacingX || !manifest.sampleSpacingZ) throw new Error('local terrain manifest is incomplete');
    originElevation = manifest.originElevation;
    self.postMessage({ type: 'ready', source: 'LOCAL COPERNICUS GLO-30 TILES', originElevation });
    return;
  }
  tiff = await fromUrl(args.remoteUrl, { allowFullFile: false, cacheSize: 8 });
  image = await tiff.getImage();
  const [left, bottom, right, top] = image.getBoundingBox();
  const width = image.getWidth(), height = image.getHeight();
  remoteOriginPx = (args.origin.lon - left) / (right - left) * width;
  remoteOriginPy = (top - args.origin.lat) / (top - bottom) * height;
  const latFactor = Math.cos(args.origin.lat * Math.PI / 180);
  remoteMppX = (right - left) * 111320 * latFactor / width;
  remoteMppY = (top - bottom) * 111320 / height;
  const x = Math.max(0, Math.min(width - 1, Math.floor(remoteOriginPx)));
  const y = Math.max(0, Math.min(height - 1, Math.floor(remoteOriginPy)));
  const origin = await image.readRasters({ window: [x, y, x + 1, y + 1] });
  originElevation = Number(origin[0]);
  if (!Number.isFinite(originElevation)) throw new Error('DEM has no elevation at the Jaisalmer Fort anchor');
  self.postMessage({ type: 'ready', source: 'COPERNICUS GLO-30 AWS COG', originElevation });
}

async function stream(worldX: number, worldZ: number) {
  if (customCity) { await streamCustomCity(worldX, worldZ); return; }
  if (manifest) {
    const range = 3800;
    const wanted = manifest.tiles.filter(tile => tile.x <= worldX + range && tile.x + (tile.cols - 1) * manifest!.sampleSpacingX >= worldX - range && tile.z <= worldZ + range && tile.z + (tile.rows - 1) * manifest!.sampleSpacingZ >= worldZ - range);
    const visible = new Set(wanted.map(tile => tile.file));
    const remove = [...loaded].filter(key => !visible.has(key));
    for (const tile of wanted) if (!loaded.has(tile.file) && !queued.has(tile.file)) {
      queued.add(tile.file);
      const response = await fetch(`${localBase}/${tile.file}`);
      if (!response.ok) throw new Error(`cannot load local tile ${tile.file} (${response.status})`);
      const heights = await response.arrayBuffer(); queued.delete(tile.file); loaded.add(tile.file);
      self.postMessage({ type: 'tile', key: tile.file, x: tile.x, z: tile.z, cols: tile.cols, rows: tile.rows, heights, spacingX: manifest.sampleSpacingX, spacingZ: manifest.sampleSpacingZ, originElevation: manifest.originElevation }, [heights]);
    }
    if (remove.length) { for (const key of remove) loaded.delete(key); self.postMessage({ type: 'remove', keys: remove }); }
    return;
  }
  if (!image) return;
  const width = image.getWidth(), height = image.getHeight();
  const px = remoteOriginPx + worldX / remoteMppX, py = remoteOriginPy + worldZ / remoteMppY;
  const tx = Math.floor(px / cells), ty = Math.floor(py / cells);
  const maxTx = Math.floor((width - 1) / cells), maxTy = Math.floor((height - 1) / cells);
  const wanted = new Set<string>();
  for (let y = ty - 1; y <= ty + 1; y++) for (let x = tx - 1; x <= tx + 1; x++) if (x >= 0 && y >= 0 && x <= maxTx && y <= maxTy) wanted.add(`${x},${y}`);
  const remove = [...loaded].filter(key => !wanted.has(key));
  for (const key of wanted) if (!loaded.has(key) && !queued.has(key)) {
    queued.add(key);
    const [x, y] = key.split(',').map(Number), left = x * cells, top = y * cells;
    const right = Math.min(left + cells + 1, width), bottom = Math.min(top + cells + 1, height);
    const raster = await image.readRasters({ window: [left, top, right, bottom], interleave: true });
    const heights = raster[0] as Float32Array;
    queued.delete(key); loaded.add(key);
    const colCount = right - left, rowCount = bottom - top;
    const startX = (left - remoteOriginPx) * remoteMppX, startZ = (top - remoteOriginPy) * remoteMppY;
    self.postMessage({ type: 'tile', key, x: startX, z: startZ, cols: colCount, rows: rowCount, heights: heights.buffer, spacingX: remoteMppX, spacingZ: remoteMppY, originElevation }, [heights.buffer]);
  }
  if (remove.length) { for (const key of remove) loaded.delete(key); self.postMessage({ type: 'remove', keys: remove }); }
}

function fictionalElevation(x: number, z: number) {
  // One low mountain wall borders the river on its north side; the highway runs through the open plain.
  const northBankRidge = 48 * Math.exp(-Math.pow((z + 430) / 300, 2)) * (0.9 + 0.1 * Math.sin(x * 0.0015)) * (1 - Math.exp(-Math.pow(x / 145, 2)));
  const sourceRidge = 28 * Math.exp(-Math.pow((x + 900) / 360, 2)) * Math.exp(-Math.pow(z / 620, 2));
  const lowRollingGround = 6 * Math.exp(-Math.pow((x - 820) / 650, 2)) * (0.75 + 0.25 * Math.sin(z * 0.002));
  const fortMesa = 42 * Math.exp(-Math.pow((x - 320) / 190, 2) - Math.pow((z - 1260) / 210, 2));
  const ridgeVariation = 1 + 0.05 * Math.sin(z * 0.0042) + 0.025 * Math.sin(z * 0.009 + x * 0.003);
  const highwayHill = 4 * Math.exp(-Math.pow((x - 275) / 300, 2) - Math.pow((z + 95) / 360, 2));
  const riverChannel = 24 * Math.exp(-Math.pow(z / 62, 2));
  const windDunes = 3.8 * Math.sin(x * 0.0034 + Math.sin(z * 0.0013) * 1.5) + 1.2 * Math.sin(x * 0.018 + z * 0.006);
  const rockDetail = Math.sin(z * 0.013 + Math.sin(x * 0.004) * 2) * .55 + Math.sin(x * 0.019 + z * 0.007) * .35;
  return 50 + z * .018 + (northBankRidge + sourceRidge + lowRollingGround + fortMesa) * ridgeVariation + highwayHill - riverChannel + windDunes + rockDetail;
}
async function streamCustomCity(worldX: number, worldZ: number) {
  const spacing = 20, cols = cells + 1, rows = cells + 1, tileSize = cells * spacing;
  const tx = Math.floor(worldX / tileSize), tz = Math.floor(worldZ / tileSize), wanted = new Set<string>();
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) wanted.add((tx + dx) + ',' + (tz + dz));
  const remove = [...loaded].filter(key => !wanted.has(key));
  for (const key of wanted) if (!loaded.has(key) && !queued.has(key)) {
    queued.add(key);
    const [ix, iz] = key.split(',').map(Number), x = ix * tileSize, z = iz * tileSize;
    const heights = new Float32Array(cols * rows);
    for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) heights[j * cols + i] = fictionalElevation(x + i * spacing, z + j * spacing);
    queued.delete(key); loaded.add(key);
    self.postMessage({ type: 'tile', key: 'city:' + key, x, z, cols, rows, heights: heights.buffer, spacingX: spacing, spacingZ: spacing, originElevation: 0 }, [heights.buffer]);
  }
  if (remove.length) { for (const key of remove) loaded.delete(key); self.postMessage({ type: 'remove', keys: remove.map(key => 'city:' + key) }); }
}
