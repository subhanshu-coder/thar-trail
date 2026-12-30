import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';

const bbox = { south: 26.82, west: 70.49, north: 26.92, east: 70.93 };
const query = `[out:json][timeout:180];
(
  way["highway"](${bbox.south},${bbox.west},${bbox.north},${bbox.east});
  way["building"](${bbox.south},${bbox.west},${bbox.north},${bbox.east});
  way["natural"~"tree_row|wood|scrub"](${bbox.south},${bbox.west},${bbox.north},${bbox.east});
  way["landuse"~"forest|orchard"](${bbox.south},${bbox.west},${bbox.north},${bbox.east});
  way["tourism"~"camp_site|caravan_site|attraction"](${bbox.south},${bbox.west},${bbox.north},${bbox.east});
  way["historic"~"ruins|castle"](${bbox.south},${bbox.west},${bbox.north},${bbox.east});
  way["man_made"="windmill"](${bbox.south},${bbox.west},${bbox.north},${bbox.east});
  node["natural"="tree"](${bbox.south},${bbox.west},${bbox.north},${bbox.east});
  node["tourism"~"camp_site|caravan_site|attraction"](${bbox.south},${bbox.west},${bbox.north},${bbox.east});
  node["historic"~"ruins|castle"](${bbox.south},${bbox.west},${bbox.north},${bbox.east});
  node["man_made"="windmill"](${bbox.south},${bbox.west},${bbox.north},${bbox.east});
);
out body center geom; `;
const outDir = path.resolve('public/map');
await mkdir(outDir, { recursive: true });
const endpoints = [
  'https://overpass.private.coffee/api/interpreter',
  'https://overpass-api.de/api/interpreter',
  'https://overpass.kumi.systems/api/interpreter',
  'https://overpass.openstreetmap.fr/api/interpreter'
];
let source = '';
let data;
for (const endpoint of endpoints) {
  try {
    const response = await fetch(endpoint, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ data: query }),
      signal: AbortSignal.timeout(210000)
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    data = await response.json();
    if (!Array.isArray(data.elements)) throw new Error('Overpass response has no elements');
    source = endpoint;
    break;
  } catch (error) {
    console.warn(`OSM endpoint unavailable (${endpoint}): ${error instanceof Error ? error.message : String(error)}`);
  }
}
if (!data) {
  console.warn('OSM preparation unavailable; writing an explicit empty map manifest.');
  data = { elements: [] };
}
const origin = { lat: 26.912936, lon: 70.912508 };
const world = point => [
  (point.lon - origin.lon) * 111320 * Math.cos(origin.lat * Math.PI / 180),
  (origin.lat - point.lat) * 111320
];
const features = [];
for (const element of data.elements) {
  const tags = element.tags || {};
  if (element.type === 'node') {
    if (Number.isFinite(element.lat) && Number.isFinite(element.lon)) {
      const [x, z] = world(element);
      const kind = tags.natural === 'tree' ? 'tree' :
        tags.historic ? 'historic' : tags.man_made === 'windmill' ? 'windmill' : tags.tourism ? 'tourism' : '';
      if (kind) features.push({ type: kind, id: element.id, x, z, name: tags.name || '', tags });
    }
    continue;
  }
  const points = (element.geometry || []).filter(p => Number.isFinite(p.lat) && Number.isFinite(p.lon)).map(world);
  if (points.length < 2) continue;
  if (tags.highway) {
    const width = Number(tags.width) || (tags.highway === 'motorway' ? 9 : tags.highway === 'primary' ? 7 : tags.highway === 'secondary' ? 6 : tags.highway === 'track' ? 3.2 : tags.highway === 'path' ? 1.8 : 4.5);
    features.push({ type: 'road', id: element.id, highway: tags.highway, surface: (tags.surface || '').toLowerCase(), width, name: tags.name || '', points });
  } else if (tags.building) {
    const height = Number.parseFloat(tags.height) || (Number.parseFloat(tags['building:levels']) || 1) * 3.2;
    features.push({ type: 'building', id: element.id, building: tags.building, height: Math.max(2.6, Math.min(50, height)), name: tags.name || '', points });
  } else {
    const kind = tags.natural || tags.landuse || tags.tourism || tags.historic || tags.man_made || '';
    features.push({ type: 'area', id: element.id, kind, name: tags.name || '', points });
  }
}
const map = { source: source || 'unavailable', attribution: '© OpenStreetMap contributors, ODbL', bbox, features };
await writeFile(path.join(outDir, 'osm.json'), JSON.stringify(map));
console.log(`Prepared OSM map from ${source || 'no endpoint'}: ${features.length} features (${features.filter(f => f.type === 'road').length} roads, ${features.filter(f => f.type === 'building').length} buildings).`);
