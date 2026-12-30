import { fromUrl, type GeoTIFF, type GeoTIFFImage } from 'geotiff';

type Tile = { file: string; x: number; z: number; cols: number; rows: number };
type Manifest = { source: string; sampleSpacingX: number; sampleSpacingZ: number; originElevation: number; tiles: Tile[] };
type Init = { type: 'init'; localBase: string; remoteUrl: string; origin: { lat: number; lon: number } };
type Camera = { type: 'camera'; x: number; z: number };
let localBase = '', manifest: Manifest | null = null, tiff: GeoTIFF | null = null, image: GeoTIFFImage | null = null;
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
  if (manifest) {
    const range = 3800;
    const wanted = manifest.tiles.filter(tile => tile.x <= worldX + range && tile.x + (tile.cols - 1) * manifest!.sampleSpacingX >= worldX - range && tile.z <= worldZ + range && tile.z + (tile.rows - 1) * manifest!.sampleSpacingZ >= worldZ - range);
    const visible = new Set(wanted.map(tile => tile.file));
    const remove = [...loaded].filter(key => !visible.has(key));
    if (remove.length) { for (const key of remove) loaded.delete(key); self.postMessage({ type: 'remove', keys: remove }); }
    for (const tile of wanted) if (!loaded.has(tile.file) && !queued.has(tile.file)) {
      queued.add(tile.file);
      const response = await fetch(`${localBase}/${tile.file}`);
      if (!response.ok) throw new Error(`cannot load local tile ${tile.file} (${response.status})`);
      const heights = await response.arrayBuffer(); queued.delete(tile.file); loaded.add(tile.file);
      self.postMessage({ type: 'tile', key: tile.file, x: tile.x, z: tile.z, cols: tile.cols, rows: tile.rows, heights, spacingX: manifest.sampleSpacingX, spacingZ: manifest.sampleSpacingZ, originElevation: manifest.originElevation }, [heights]);
    }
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
  if (remove.length) { for (const key of remove) loaded.delete(key); self.postMessage({ type: 'remove', keys: remove }); }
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
}
