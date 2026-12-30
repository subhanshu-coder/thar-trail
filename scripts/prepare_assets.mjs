import { mkdir, writeFile, stat, copyFile } from 'node:fs/promises';
import path from 'node:path';

const outDir = path.resolve('public/assets');
await mkdir(outDir, { recursive: true });
const basisDir = path.resolve('node_modules/three/examples/jsm/libs/basis');
const basisOutDir = path.join(outDir, 'basis');
await mkdir(basisOutDir, { recursive: true });
for (const file of ['basis_transcoder.js', 'basis_transcoder.wasm']) {
  await copyFile(path.join(basisDir, file), path.join(basisOutDir, file));
}
console.log('Prepared KTX2 Basis texture decoders');

const files = [
  {
    name: 'rogland_overcast_2k.hdr',
    url: 'https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/rogland_overcast_2k.hdr',
    signature: Buffer.from('#?RADIANCE')
  },
  {
    name: 'offroad-4x4-rigged.glb',
    url: 'https://tevy.dev/models/offroad-4x4/v1/lod0.glb',
    signature: Buffer.from('glTF')
  },
  {
    name: 'crew-cab-pickup.glb',
    url: 'https://tevy.dev/models/pickup-truck/v1/lod0.glb',
    signature: Buffer.from('glTF')
  },
  {
    name: 'armoured-scrap-truck.glb',
    url: 'https://tevy.dev/models/armoured-scrap-truck/v1/lod0.glb',
    signature: Buffer.from('glTF')
  },
  {
    name: 'military-utility-vehicle.glb',
    url: 'https://tevy.dev/models/military-utility-vehicle/v1/lod0.glb',
    signature: Buffer.from('glTF')
  },
  {
    name: 'dune-buggy-rigged.glb',
    url: 'https://tevy.dev/models/dune-buggy/v1/lod0.glb',
    signature: Buffer.from('glTF')
  },
  {
    name: 'savanna-acacia-tree.glb',
    url: 'https://mint.gg/free-3d-models/download/savanna-acacia-tree.glb',
    signature: Buffer.from('glTF')
  },
  {
    name: 'date-palm-tree.glb',
    url: 'https://mint.gg/free-3d-models/download/date-palm-tree.glb',
    signature: Buffer.from('glTF')
  },
  {
    name: 'maratha-hill-fort.glb',
    url: 'https://mint.gg/free-3d-models/download/maratha-hill-fort.glb',
    signature: Buffer.from('glTF')
  },
  {
    name: 'red-fort.glb',
    url: 'https://mint.gg/free-3d-models/download/red-fort.glb',
    signature: Buffer.from('glTF')
  },
  {
    name: 'stone-arch-bridge.glb',
    url: 'https://tevy.dev/models/stone-arch-bridge/v1/lod0.glb',
    signature: Buffer.from('glTF')
  },
  {
    name: 'desert-adobe-house.glb',
    url: 'https://mint.gg/free-3d-models/download/desert-adobe-house.glb',
    signature: Buffer.from('glTF')
  },
  {
    name: 'indian-house.glb',
    url: 'https://mint.gg/free-3d-models/download/indian-house.glb',
    signature: Buffer.from('glTF')
  },
  {
    name: 'indian-haveli-mansion.glb',
    url: 'https://mint.gg/free-3d-models/download/indian-haveli-mansion.glb',
    signature: Buffer.from('glTF')
  },
  {
    name: 'cattail-shoreline-strip.glb',
    url: 'https://tevy.dev/models/cattail-shoreline-strip/v1/lod1.glb',
    signature: Buffer.from('glTF')
  },
  {
    name: 'cattail-clump.glb',
    url: 'https://tevy.dev/models/cattail-clump/v1/lod1.glb',
    signature: Buffer.from('glTF')
  },
  {
    name: 'sand_01_diff_1k.jpg',
    url: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/sand_01/sand_01_diff_1k.jpg',
    signature: Buffer.from([0xff, 0xd8, 0xff])
  },
  {
    name: 'sand_01_nor_gl_1k.jpg',
    url: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/sand_01/sand_01_nor_gl_1k.jpg',
    signature: Buffer.from([0xff, 0xd8, 0xff])
  },
  {
    name: 'sand_01_rough_1k.jpg',
    url: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/sand_01/sand_01_rough_1k.jpg',
    signature: Buffer.from([0xff, 0xd8, 0xff])
  },
  {
    name: 'sand_01_ao_1k.jpg',
    url: 'https://dl.polyhaven.org/file/ph-assets/Textures/jpg/1k/sand_01/sand_01_ao_1k.jpg',
    signature: Buffer.from([0xff, 0xd8, 0xff])
  }
];

for (const asset of files) {
  const target = path.join(outDir, asset.name);
  try {
    const response = await fetch(asset.url, { redirect: 'follow' });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.length < 12 || !bytes.subarray(0, asset.signature.length).equals(asset.signature)) {
      throw new Error(`unexpected file returned (${response.headers.get('content-type') || 'unknown content type'})`);
    }
    await writeFile(target, bytes);
    console.log(`Prepared ${asset.name} (${(bytes.length / 1024 / 1024).toFixed(1)} MiB)`);
  } catch (error) {
    console.warn(`Asset unavailable: ${asset.name}: ${error instanceof Error ? error.message : String(error)}`);
  }
}
