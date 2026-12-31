import * as THREE from 'three';
import { WebGPURenderer } from 'three/webgpu';
import { Sky } from 'three/addons/objects/Sky.js';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { RGBELoader } from 'three/addons/loaders/RGBELoader.js';
import { KTX2Loader } from 'three/addons/loaders/KTX2Loader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import { PostProcessing } from 'three/webgpu';
import { godrays } from 'three/addons/tsl/display/GodraysNode.js';
import { mrt, output, pass } from 'three/tsl';
import './style.css';

type TileMessage = { type: 'tile'; key: string; x: number; z: number; cols: number; rows: number; heights: ArrayBuffer; spacingX: number; spacingZ: number; originElevation: number };
type WorkerMessage = TileMessage | { type: 'remove'; keys: string[] } | { type: 'ready'; source: string; originElevation: number } | { type: 'error'; message: string };
type TerrainTile = TileMessage & { samples: Float32Array };

const root = document.querySelector<HTMLDivElement>('#app')!;
root.innerHTML = `<canvas id="view"></canvas>
  <div class="hud top"><div class="brand"><span>FICTIONAL MOUNTAIN VALLEY</span><b>RIDGELINE DRIVE</b><small>RIVER CITY · FREE ROAM</small></div><div class="status-stack"><div id="status" class="status">GENERATING CUSTOM MOUNTAIN CITY…</div><div id="cameraMode" class="status mode">CHASE CAMERA · C TO CHANGE</div></div></div>
  <div class="hud vehicle-hud"><div class="speed"><strong id="speed">000</strong><span>KM/H</span></div><div class="gear"><b id="gear">N</b><small>GEAR</small></div><div class="rpm"><div>ENGINE RPM <span id="rpm">850</span></div><div class="rpm-track"><i id="rpmBar"></i></div><small>TRIP <span id="trip">0.0 km</span></small></div><label class="vehicle-name">DRIVE VEHICLE
    <select id="vehicleSelect" class="vehicle-select" aria-label="Choose a vehicle">
      <option value="offroad-4x4">TRAIL 4×4</option>
      <option value="dune-buggy">DUNE BUGGY</option>
      <option value="pickup-truck">PICKUP TRUCK</option>
      <option value="armoured-scrap-truck">ARMOURED SCRAP TRUCK</option>
      <option value="military-utility-vehicle">MILITARY UTILITY 4×4</option>
    </select><small id="vehicleLoadState">LOADING MODELS</small>
  </label></div>
  <div class="hud bottom"><div class="location">RIVER BRIDGE · MAIN STREET<div>CUSTOM CITY · MOUNTAIN VALLEY</div></div><div class="help"><b>↑ / W</b> accelerate &nbsp; <b>↓ / S</b> brake/reverse &nbsp; <b>← / →</b> steer<br><b>1</b> chase &nbsp; <b>2</b> hood &nbsp; <b>3</b> side &nbsp; <b>4</b> overhead &nbsp; <b>C</b> cycle &nbsp; <b>V</b> vehicle &nbsp; <b>R</b> reset</div><div id="renderMode" class="render-mode">STARTING RENDERER</div></div>
  <button id="mapToggle" class="map-toggle" type="button" aria-label="Expand local driving map"><canvas id="miniMap" width="440" height="280"></canvas><span>CITY MAP · CLICK TO EXPAND</span></button>
  <div id="mapOverlay" class="map-overlay" hidden><section class="map-panel"><header><b>CUSTOM CITY ROAD MAP</b><div><button id="mapZoomOut" type="button">−</button><button id="mapZoomIn" type="button">+</button><button id="mapClose" type="button">CLOSE</button></div></header><canvas id="largeMap" width="1000" height="700"></canvas><small>Main Street · centered on jeep · heading shown in gold</small></section></div>`;

const status = document.querySelector<HTMLDivElement>('#status')!;
const cameraMode = document.querySelector<HTMLDivElement>('#cameraMode')!;
const speedReadout = document.querySelector<HTMLSpanElement>('#speed')!;
const gearReadout = document.querySelector<HTMLSpanElement>('#gear')!;
const rpmReadout = document.querySelector<HTMLSpanElement>('#rpm')!;
const rpmBar = document.querySelector<HTMLElement>('#rpmBar')!;
const tripReadout = document.querySelector<HTMLElement>('#trip')!;
const vehicleSelect = document.querySelector<HTMLSelectElement>('#vehicleSelect')!;
const vehicleLoadState = document.querySelector<HTMLElement>('#vehicleLoadState')!;
const mode = document.querySelector<HTMLDivElement>('#renderMode')!;
const minimap = document.querySelector<HTMLCanvasElement>('#miniMap')!;
const largeMap = document.querySelector<HTMLCanvasElement>('#largeMap')!;
const mapOverlay = document.querySelector<HTMLDivElement>('#mapOverlay')!;
let mapRange = 1800;
function showFatalError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error);
  console.error('Thar Trail startup/render error:', error);
  status.textContent = 'GAME ERROR · ' + message.slice(0, 90);
  status.classList.add('error');
  mode.textContent = 'RELOAD AFTER ERROR';
}
window.addEventListener('error', event => showFatalError(event.error || event.message));
window.addEventListener('unhandledrejection', event => showFatalError(event.reason));
const scene = new THREE.Scene();
scene.background = new THREE.Color('#c5b8a7');
scene.fog = new THREE.FogExp2('#d5d1c7', 0.000028);
const sky = new Sky();
sky.scale.setScalar(120000);
sky.material.uniforms.turbidity.value = 4.8;
sky.material.uniforms.rayleigh.value = 1.35;
sky.material.uniforms.mieCoefficient.value = 0.012;
sky.material.uniforms.mieDirectionalG.value = 0.86;
const sunVector = new THREE.Vector3();
sunVector.setFromSphericalCoords(1, THREE.MathUtils.degToRad(36), THREE.MathUtils.degToRad(205));
sky.material.uniforms.sunPosition.value.copy(sunVector);
scene.add(sky);
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 0.5, 35000);
scene.add(new THREE.HemisphereLight(0xf2f5f7, 0x625b4f, 1.05));
const sun = new THREE.DirectionalLight(0xfff2df, 2.0);
sun.position.copy(sunVector.clone().multiplyScalar(5000));
sun.castShadow = true;
sun.shadow.mapSize.set(1536, 1536);
sun.shadow.camera.left = -50; sun.shadow.camera.right = 50; sun.shadow.camera.top = 50; sun.shadow.camera.bottom = -50;
sun.shadow.bias = -0.0002;
scene.add(sun);



const cloudCanvas = document.createElement('canvas'); cloudCanvas.width = 1024; cloudCanvas.height = 512;
const cloudCtx = cloudCanvas.getContext('2d')!;
let cloudSeed = 41827;
const cloudRandom = () => { cloudSeed = (cloudSeed * 1664525 + 1013904223) >>> 0; return cloudSeed / 4294967296; };
for (let layer = 0; layer < 42; layer++) {
  const x = 115 + cloudRandom() * 800, y = 175 + cloudRandom() * 190;
  const radius = 65 + cloudRandom() * 110;
  cloudCtx.save(); cloudCtx.translate(x, y); cloudCtx.scale(1.25, .72);
  const gradient = cloudCtx.createRadialGradient(0, 0, radius * .06, 0, 0, radius);
  if (layer < 14) {
    gradient.addColorStop(0, 'rgba(127,143,154,.22)'); gradient.addColorStop(.72, 'rgba(152,165,173,.11)'); gradient.addColorStop(1, 'rgba(170,180,186,0)');
  } else {
    gradient.addColorStop(0, 'rgba(220,150,119,.38)'); gradient.addColorStop(.58, 'rgba(194,119,94,.24)'); gradient.addColorStop(1, 'rgba(161,92,78,0)');
  }
  cloudCtx.fillStyle = gradient; cloudCtx.fillRect(-radius, -radius, radius * 2, radius * 2); cloudCtx.restore();
}
const cloudTexture = new THREE.CanvasTexture(cloudCanvas); cloudTexture.colorSpace = THREE.SRGBColorSpace;
const cloudMaterial = new THREE.SpriteMaterial({ map: cloudTexture, transparent: true, opacity: .92, depthWrite: false, fog: false });
const clouds: THREE.Sprite[] = [];
const cloudOffsets: THREE.Vector3[] = [];
for (let i = 0; i < 34; i++) {
  const angle = i * 2.399963;
  const radius = 850 + (i % 7) * 390;
  const cloud = new THREE.Sprite(cloudMaterial);
  cloud.position.set(0, 2600 + (i % 5) * 280, 0);
  cloud.scale.set(750 + (i % 4) * 210, 260 + (i % 3) * 90, 1);
  scene.add(cloud);
  clouds.push(cloud);
  cloudOffsets.push(new THREE.Vector3(Math.cos(angle) * radius, 0, Math.sin(angle) * radius));
}

const meshes = new Map<string, THREE.Mesh>();
const terrainTiles = new Map<string, TerrainTile>();
const csmMaterials = new WeakSet<THREE.Material>();
let terrainReady = false;

const terrainMaterial = new THREE.MeshStandardMaterial({ color: '#c7bdad', roughness: 0.96, metalness: 0 });
async function loadSeabedSandMaps(loader: KTX2Loader, renderer: THREE.WebGLRenderer | WebGPURenderer) {
  if (renderer instanceof WebGPURenderer) await loader.detectSupportAsync(renderer);
  const [color, normal, orm] = await Promise.all([
    loader.loadAsync('https://tevy.dev/materials/seabed-sand/v1/color-2k.ktx2'),
    loader.loadAsync('https://tevy.dev/materials/seabed-sand/v1/normal-2k.ktx2'),
    loader.loadAsync('https://tevy.dev/materials/seabed-sand/v1/orm-2k.ktx2')
  ]);
  for (const texture of [color, normal, orm]) {
    texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
    texture.anisotropy = 8;
  }
  color.colorSpace = THREE.SRGBColorSpace;
  terrainMaterial.map = color;
  terrainMaterial.normalMap = normal;
  // Tevy ORM stores ambient occlusion in R and roughness in G.
  terrainMaterial.aoMap = orm;
  terrainMaterial.roughnessMap = orm;
  terrainMaterial.aoMapIntensity = 1.05;
  terrainMaterial.color.set('#ffffff');
  terrainMaterial.needsUpdate = true;
  console.info('Loaded CC0 Rippled Seabed Sand 2K material maps.');
}
const worker = new Worker(new URL('./terrain.worker.ts', import.meta.url), { type: 'module' });
function surfaceDetail(x: number, z: number): number {
  const warped = x + Math.sin(z * 0.0017) * 31;
  const rock = Math.sin(warped * 0.008 + Math.sin(z * 0.006) * 1.3) * 1.05;
  const shoulder = Math.sin(x * 0.021 + z * 0.014) * 0.32;
  // Keep one bank high and lower the open downstream bank as the water moves east.
  const downstream = THREE.MathUtils.smoothstep(x, 90, 980);
  const bankEdge = riverCenterAt(x) + riverHalfWidthAt(x) - 8;
  const outletCut = downstream * THREE.MathUtils.smoothstep(z - bankEdge, 0, 260) * 24;
  return rock + shoulder - outletCut;
}
type OSMRoad = { points: [number, number][]; width: number; surface: string; highway: string; minX: number; maxX: number; minZ: number; maxZ: number };
const worldRoads: OSMRoad[] = [];
const roadCells = new Map<string, number[]>();
const roadCellSize = 80;
const roadCellKey = (x: number, z: number) => Math.floor(x / roadCellSize) + ':' + Math.floor(z / roadCellSize);
const worldRoadMeshes: { mesh: THREE.Mesh; points: [number, number][]; width: number }[] = [];
type BuildingSolid = { points: [number, number][]; minX: number; maxX: number; minZ: number; maxZ: number };
const buildingSolids: BuildingSolid[] = [];
const collisionCellSize = 32;
const collisionCellKey = (x: number, z: number) => Math.floor(x / collisionCellSize) + ':' + Math.floor(z / collisionCellSize);
const collisionCells = new Map<string, number[]>();
const mappedTreeLocations: [number, number][] = [];
const placedTreeKeys = new Set<string>();
let treePrototype: THREE.Object3D | undefined, datePalmPrototype: THREE.Object3D | undefined, housePrototype: THREE.Object3D | undefined, adobeHousePrototype: THREE.Object3D | undefined, haveliPrototype: THREE.Object3D | undefined, apartmentPrototype: THREE.Object3D | undefined, castleKeepPrototype: THREE.Object3D | undefined, bridgePrototype: THREE.Object3D | undefined, hillFortPrototype: THREE.Object3D | undefined, redFortPrototype: THREE.Object3D | undefined;
let expressRoadPrototype: THREE.Object3D | undefined, guardrailPrototype: THREE.Object3D | undefined, graniteBoulderPrototype: THREE.Object3D | undefined, saguaroPrototype: THREE.Object3D | undefined, redSandstoneArchPrototype: THREE.Object3D | undefined, redSandstoneMesaPrototype: THREE.Object3D | undefined, horseChestnutPrototype: THREE.Object3D | undefined, mintRedMesaPrototype: THREE.Object3D | undefined, cactusDesertPrototype: THREE.Object3D | undefined;
type RepeatedModelBatch = { mesh: THREE.InstancedMesh; sourceMatrix: THREE.Matrix4; count: number };
let cityRoadFallback: THREE.Mesh | undefined, bridgeSupportsBuilt = false, roadFurnitureBuilt = false, guardrailBuildCenter = Number.NaN;
let highwayGroup: THREE.Group | undefined, hillLoopGroup: THREE.Group | undefined, cityStreetGroup: THREE.Group | undefined, highwayBuildCenter = Number.NaN;
const placedCityLandmarks = new Set<string>();
const roadSectionKeys = new Set<number>(), guardrailSectionKeys = new Set<string>();
const roadSectionBatches: RepeatedModelBatch[] = [], guardrailBatches: RepeatedModelBatch[] = [];
const linkedLandscapeKeys = new Set<string>();
let cattailStripPrototype: THREE.Object3D | undefined, cattailClumpPrototype: THREE.Object3D | undefined;
const riverPlantKeys = new Set<string>(); let customSettlementBuilt = false, settlementPalmsPlaced = false, settlementAcaciasPlaced = false, cityInfrastructureBuilt = false, cityBridgeBuilt = false, fortsPlaced = false, bridgeDeckY = 0; const settlementSites: { x: number; z: number; angle: number }[] = [];
let customWorldReady = false;
function vehicleCollisionPush(x: number, z: number, heading: number): { x: number; z: number } | undefined {
  const forward: [number, number] = [-Math.sin(heading), -Math.cos(heading)];
  const right: [number, number] = [-forward[1], forward[0]];
  const halfWidth = vehicleHalfWidth, halfLength = vehicleHalfLength;
  const car: [number, number][] = [
    [x + forward[0] * halfLength - right[0] * halfWidth, z + forward[1] * halfLength - right[1] * halfWidth],
    [x + forward[0] * halfLength + right[0] * halfWidth, z + forward[1] * halfLength + right[1] * halfWidth],
    [x - forward[0] * halfLength + right[0] * halfWidth, z - forward[1] * halfLength + right[1] * halfWidth],
    [x - forward[0] * halfLength - right[0] * halfWidth, z - forward[1] * halfLength - right[1] * halfWidth]
  ];
  const carMinX = Math.min(...car.map(point => point[0])) - .5, carMaxX = Math.max(...car.map(point => point[0])) + .5;
  const carMinZ = Math.min(...car.map(point => point[1])) - .5, carMaxZ = Math.max(...car.map(point => point[1])) + .5;
  const candidates = new Set<number>();
  for (let cz = Math.floor(carMinZ / collisionCellSize); cz <= Math.floor(carMaxZ / collisionCellSize); cz++)
    for (let cx = Math.floor(carMinX / collisionCellSize); cx <= Math.floor(carMaxX / collisionCellSize); cx++)
      for (const index of collisionCells.get((cx) + ':' + (cz)) ?? []) candidates.add(index);
  let best: { x: number; z: number } | undefined, bestOverlap = Infinity;
  for (const index of candidates) {
    const building = buildingSolids[index];
    if (building.maxX < x - vehicleHalfLength - 0.5 || building.minX > x + vehicleHalfLength + 0.5 || building.maxZ < z - vehicleHalfLength - 0.5 || building.minZ > z + vehicleHalfLength + 0.5) continue;
    const axes: [number, number][] = [forward, right];
    for (let i = 0; i < building.points.length; i++) {
      const a = building.points[i], b = building.points[(i + 1) % building.points.length], dx = b[0] - a[0], dz = b[1] - a[1], len = Math.hypot(dx, dz);
      if (len > .001) axes.push([-dz / len, dx / len]);
    }
    let separated = false, smallest = Infinity, pushAxis: [number, number] = right, pushSign = 1;
    for (const axis of axes) {
      let carMin = Infinity, carMax = -Infinity, buildingMin = Infinity, buildingMax = -Infinity;
      for (const p of car) { const d = p[0] * axis[0] + p[1] * axis[1]; carMin = Math.min(carMin, d); carMax = Math.max(carMax, d); }
      for (const p of building.points) { const d = p[0] * axis[0] + p[1] * axis[1]; buildingMin = Math.min(buildingMin, d); buildingMax = Math.max(buildingMax, d); }
      if (carMax < buildingMin || buildingMax < carMin) { separated = true; break; }
      const overlap = Math.min(carMax, buildingMax) - Math.max(carMin, buildingMin);
      if (overlap < smallest) { smallest = overlap; pushAxis = axis; pushSign = (carMin + carMax) >= (buildingMin + buildingMax) ? 1 : -1; }
    }
    if (!separated && smallest < bestOverlap) { bestOverlap = smallest; best = { x: pushAxis[0] * pushSign * (smallest + .08), z: pushAxis[1] * pushSign * (smallest + .08) }; }
  }
  return best;
}
function vehicleHitsBuilding(x: number, z: number, heading: number) { return vehicleCollisionPush(x, z, heading) !== undefined; }
function placeMappedTrees() {
  if (!treePrototype) return;
  for (let i = 0; i < mappedTreeLocations.length; i++) {
    const [x, z] = mappedTreeLocations[i], key = Math.round(x) + ':' + Math.round(z);
    if (placedTreeKeys.has(key)) continue;
    const ground = terrainHeight(x, z); if (ground === undefined) continue;
    const tree = treePrototype.clone(true), bounds = new THREE.Box3().setFromObject(tree), size = bounds.getSize(new THREE.Vector3());
    const scale = 4.6 / Math.max(.1, size.y);
    tree.scale.setScalar(scale); tree.position.set(x, ground - bounds.min.y * scale, z);
    tree.rotation.y = (i * 2.399963) % (Math.PI * 2);
    applyLeafTranslucency(tree);
    tree.traverse(object => { if (object instanceof THREE.Mesh) { object.castShadow = true; object.receiveShadow = true; } });
    scene.add(tree); placedTreeKeys.add(key);
  }
}
function nearRoad(x: number, z: number, extra = 5) {
  const near = new Set<number>(), cx = Math.floor(x / roadCellSize), cz = Math.floor(z / roadCellSize);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) for (const i of roadCells.get((cx + dx) + ':' + (cz + dz)) || []) near.add(i);
  for (const i of near) {
    const road = worldRoads[i];
    for (let j = 1; j < road.points.length; j++) {
      const a = road.points[j - 1], b = road.points[j], vx = b[0] - a[0], vz = b[1] - a[1], len2 = vx * vx + vz * vz;
      const t = len2 ? THREE.MathUtils.clamp(((x - a[0]) * vx + (z - a[1]) * vz) / len2, 0, 1) : 0;
      if (Math.hypot(x - a[0] - vx * t, z - a[1] - vz * t) < road.width / 2 + extra) return true;
    }
  }
  return false;
}
function addHouseCollision(x: number, z: number, halfW: number, halfD: number, angle: number) {
  const c = Math.cos(angle), sn = Math.sin(angle), points: [number, number][] = [];
  for (const [lx, lz] of [[-halfW, -halfD], [halfW, -halfD], [halfW, halfD], [-halfW, halfD]]) points.push([x + lx * c - lz * sn, z + lx * sn + lz * c]);
  const solid: BuildingSolid = { points, minX: Math.min(...points.map(p => p[0])), maxX: Math.max(...points.map(p => p[0])), minZ: Math.min(...points.map(p => p[1])), maxZ: Math.max(...points.map(p => p[1])) };
  const index = buildingSolids.length;
  buildingSolids.push(solid);
  for (let cz = Math.floor(solid.minZ / collisionCellSize); cz <= Math.floor(solid.maxZ / collisionCellSize); cz++)
    for (let cx = Math.floor(solid.minX / collisionCellSize); cx <= Math.floor(solid.maxX / collisionCellSize); cx++) {
      const key = collisionCellKey(cx * collisionCellSize, cz * collisionCellSize), cell = collisionCells.get(key) ?? [];
      cell.push(index); collisionCells.set(key, cell);
    }
}
function placeSettlementPalms() {
  if (!customSettlementBuilt) return;
  if (datePalmPrototype && !settlementPalmsPlaced) {
    const palmBox = new THREE.Box3().setFromObject(datePalmPrototype), palmSize = palmBox.getSize(new THREE.Vector3());
    const scale = 5.8 / Math.max(.1, palmSize.y);
    for (let i = 1; i < settlementSites.length; i += 2) {
      const home = settlementSites[i], angle = home.angle + Math.PI / 2;
      const x = home.x + Math.cos(angle) * 8, z = home.z + Math.sin(angle) * 8;
      if (nearRoad(x, z, 4)) continue;
      const ground = terrainHeight(x, z); if (ground === undefined) continue;
      const palm = datePalmPrototype.clone(true);
      palm.scale.setScalar(scale * (.92 + (i % 3) * .06));
      palm.position.set(x, ground - palmBox.min.y * palm.scale.y, z);
      palm.rotation.y = (i * 1.71) % (Math.PI * 2);
      applyLeafTranslucency(palm);
      palm.traverse(object => { if (object instanceof THREE.Mesh) { object.castShadow = true; object.receiveShadow = true; } });
      scene.add(palm);
    }
    settlementPalmsPlaced = true;
  }
  if (treePrototype && !settlementAcaciasPlaced) {
    const treeBox = new THREE.Box3().setFromObject(treePrototype), treeSize = treeBox.getSize(new THREE.Vector3());
    const baseScale = 3.7 / Math.max(.1, treeSize.y);
    for (let i = 0; i < settlementSites.length; i += 3) {
      const home = settlementSites[i], angle = home.angle - Math.PI / 2;
      const x = home.x + Math.cos(angle) * 11, z = home.z + Math.sin(angle) * 11;
      if (nearRoad(x, z, 4)) continue;
      const ground = terrainHeight(x, z); if (ground === undefined) continue;
      const tree = treePrototype.clone(true), scale = baseScale * (.88 + (i % 4) * .07);
      tree.scale.setScalar(scale);
      tree.position.set(x, ground - treeBox.min.y * scale, z);
      tree.rotation.y = (i * 2.399963) % (Math.PI * 2);
      applyLeafTranslucency(tree);
      tree.traverse(object => { if (object instanceof THREE.Mesh) { object.castShadow = true; object.receiveShadow = true; } });
      scene.add(tree);
    }
    settlementAcaciasPlaced = true;
  }
}
function registerCityRoad(points: [number, number][], width: number, highway: string) {
  const index = worldRoads.length, xs = points.map(point => point[0]), zs = points.map(point => point[1]);
  worldRoads.push({ points, width, surface: 'asphalt', highway, minX: Math.min(...xs) - width / 2, maxX: Math.max(...xs) + width / 2, minZ: Math.min(...zs) - width / 2, maxZ: Math.max(...zs) + width / 2 });
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / roadCellSize));
    for (let step = 0; step <= steps; step++) {
      const u = step / steps, key = roadCellKey(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u), cell = roadCells.get(key) || [];
      if (!cell.includes(index)) { cell.push(index); roadCells.set(key, cell); }
    }
  }
}
function buildCityStreetNetwork() {
  if (!cityInfrastructureBuilt || cityStreetGroup) return;
  const group = new THREE.Group(), material = makeRoadSurfaceMaterial();
  const spine: THREE.Vector3[] = [];
  for (let z = 100; z <= 660; z += 5) spine.push(new THREE.Vector3(-150, 0, z));
  addRoadRibbon(group, spine, 6.5, .16, material); addRoadMarkings(group, spine, 3.25);
  registerCityRoad(spine.map(point => [point.x, point.z]), 6.5, 'secondary');
  for (const z of [160, 280, 400, 520, 640]) {
    const street: THREE.Vector3[] = [];
    for (let x = -150; x <= -3; x += 5) street.push(new THREE.Vector3(x, 0, z));
    addRoadRibbon(group, street, 6.5, .16, material); addRoadMarkings(group, street, 3.25);
    registerCityRoad(street.map(point => [point.x, point.z]), 6.5, 'tertiary');
  }
  scene.add(group); cityStreetGroup = group;
  buildGuardrails();
}
function placeCityLandmark(prototype: THREE.Object3D | undefined, key: string, x: number, z: number, targetHeight: number, yaw = 0) {
  if (!prototype || !terrainReady || placedCityLandmarks.has(key)) return;
  const box = new THREE.Box3().setFromObject(prototype), size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
  const ground = terrainHeight(x, z); if (ground === undefined) return;
  const scale = targetHeight / Math.max(.1, size.y), root = new THREE.Group();
  root.position.set(x, ground + .12, z); root.rotation.y = yaw;
  const model = prototype.clone(true); model.scale.setScalar(scale);
  model.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
  markLinkedModel(model); root.add(model); scene.add(root);
  addHouseCollision(x, z, size.x * scale * .55, size.z * scale * .55, yaw);
  placedCityLandmarks.add(key);
}
function placeCityLandmarks() {
  if (!terrainReady) return;
  placeCityLandmark(apartmentPrototype, 'apartment:1', -218, 190, 20, 0);
  placeCityLandmark(apartmentPrototype, 'apartment:2', -218, 420, 20, 0);
  placeCityLandmark(apartmentPrototype, 'apartment:3', -218, 610, 20, 0);
  placeCityLandmark(apartmentPrototype, 'apartment:4', -310, 160, 18, 0);
  placeCityLandmark(apartmentPrototype, 'apartment:5', -310, 580, 18, 0);
  placeCityLandmark(castleKeepPrototype, 'castle-keep', -360, 370, 28, -.2);
}
function buildCustomSettlement() {
  if (customSettlementBuilt || !customWorldReady || !terrainReady || !housePrototype || !adobeHousePrototype || !haveliPrototype) return;
  const houseBox = new THREE.Box3().setFromObject(housePrototype), adobeBox = new THREE.Box3().setFromObject(adobeHousePrototype), haveliBox = new THREE.Box3().setFromObject(haveliPrototype);
  const models = [{ template: housePrototype, box: houseBox }, { template: adobeHousePrototype, box: adobeBox }, { template: haveliPrototype, box: haveliBox }];
  const built = [];
  for (let row = 0; row < 12; row++) {
    const z = 100 + row * 48;
    for (const side of [-1, 1]) for (let column = 0; column < 2; column++) {
      const x = side * (20 + column * 23), modelIndex = (row + column + (side > 0 ? 1 : 0)) % models.length, item = models[modelIndex];
      const size = item.box.getSize(new THREE.Vector3()), targetHeight = modelIndex === 2 ? 10 : modelIndex === 1 ? 7.5 : 8.5;
      const scale = targetHeight / Math.max(.1, size.y), width = size.x * scale, depth = size.z * scale;
      const heights = [[0,0],[-width*.48,-depth*.48],[width*.48,-depth*.48],[width*.48,depth*.48],[-width*.48,depth*.48]]
        .map(([dx,dz]) => terrainHeight(x + dx, z + dz)).filter((v): v is number => v !== undefined);
      if (heights.length < 3 || Math.max(...heights) - Math.min(...heights) > 3.2) continue;
      const y = Math.max(...heights) + .12, angle = side > 0 ? Math.PI : 0, root = new THREE.Group();
      root.position.set(x, y, z); root.rotation.y = angle;
      const model = item.template.clone(true), center = item.box.getCenter(new THREE.Vector3());
      model.scale.setScalar(scale); model.position.set(-center.x * scale, -item.box.min.y * scale, -center.z * scale);
      model.traverse(o => { if (o instanceof THREE.Mesh) { o.castShadow = true; o.receiveShadow = true; } });
      root.add(model); scene.add(root);
      addHouseCollision(x, z, width * .56, depth * .56, angle);
      settlementSites.push({ x, z, angle }); built.push(root);
    }
  }
  customSettlementBuilt = true;
  placeSettlementPalms(); buildCityStreetNetwork(); placeCityLandmarks();
  status.textContent = built.length ? `CUSTOM CITY · ${built.length} HOMES · APARTMENTS · KEEP` : 'CITY MAIN STREET READY';
  console.info('Fictional city built:', built.length, 'houses plus apartments, castle, and connected streets');
  placeCityForts();
}
function placeCityForts() {
  if (fortsPlaced || !terrainReady || !hillFortPrototype || !redFortPrototype) return;
  const place = (prototype: THREE.Object3D, x: number, z: number, targetWidth: number, yaw: number) => {
    const bounds = new THREE.Box3().setFromObject(prototype), size = bounds.getSize(new THREE.Vector3()), center = bounds.getCenter(new THREE.Vector3());
    const scale = targetWidth / Math.max(size.x, size.z), ground = terrainHeight(x, z);
    if (ground === undefined) return;
    const root = new THREE.Group(); root.position.set(x, ground + .2, z); root.rotation.y = yaw;
    const model = prototype.clone(true); model.scale.setScalar(scale); model.position.set(-center.x * scale, -bounds.min.y * scale, -center.z * scale);
    model.traverse(o => { if (o instanceof THREE.Mesh) { o.castShadow = true; o.receiveShadow = true; } });
    root.add(model); scene.add(root);
  };
  place(hillFortPrototype, 320, 1260, 145, -.25);
  place(redFortPrototype, 760, 170, 82, Math.PI / 2);
  addHouseCollision(320, 1260, 84, 84, -.25);
  addHouseCollision(760, 170, 48, 48, Math.PI / 2);
  fortsPlaced = true;
  console.info('Fictional city landmarks placed: mountain fort and sandstone fort gate.');
}
function hardRoad(surface: string, highway: string) {
  if (/asphalt|concrete|paved|paving_stones|cobblestone|metal|wood/.test(surface)) return true;
  if (/sand|dirt|earth|mud|ground|unpaved|compacted|gravel/.test(surface)) return false;
  return /primary|secondary|tertiary|residential|living_street/.test(highway);
}
function softGroundAt(x: number, z: number) {
  const nearby = new Set<number>();
  const cx = Math.floor(x / roadCellSize), cz = Math.floor(z / roadCellSize);
  for (let dz = -1; dz <= 1; dz++) for (let dx = -1; dx <= 1; dx++) for (const i of roadCells.get((cx + dx) + ':' + (cz + dz)) || []) nearby.add(i);
  for (const i of nearby) {
    const road = worldRoads[i];
    for (let j = 1; j < road.points.length; j++) {
      const [ax, az] = road.points[j - 1], [bx, bz] = road.points[j];
      const vx = bx - ax, vz = bz - az, len2 = vx * vx + vz * vz;
      const t = len2 ? THREE.MathUtils.clamp(((x - ax) * vx + (z - az) * vz) / len2, 0, 1) : 0;
      if (Math.hypot(x - (ax + vx * t), z - (az + vz * t)) < road.width * 0.5 + 0.25) return !hardRoad(road.surface, road.highway);
    }
  }
  return true;
}
function updateRoadElevations() {
  for (const roadMesh of worldRoadMeshes) {
    const pos = roadMesh.mesh.geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let i = 0; i < roadMesh.points.length; i++) {
      const [x, z] = roadMesh.points[i], prev = roadMesh.points[Math.max(0, i - 1)], next = roadMesh.points[Math.min(roadMesh.points.length - 1, i + 1)];
      const dx = next[0] - prev[0], dz = next[1] - prev[1], len = Math.hypot(dx, dz) || 1, nx = -dz / len * roadMesh.width / 2, nz = dx / len * roadMesh.width / 2;
      const centerY = terrainHeight(x, z);
      if (centerY === undefined) continue;
      const leftY = terrainHeight(x + nx, z + nz) ?? centerY;
      const rightY = terrainHeight(x - nx, z - nz) ?? centerY;
      pos.setXYZ(i * 2, x + nx, leftY + .055, z + nz); pos.setXYZ(i * 2 + 1, x - nx, rightY + .055, z - nz);
    }
    pos.needsUpdate = true;
    roadMesh.mesh.geometry.computeVertexNormals();
  }
}
function drawLocalMap(target: HTMLCanvasElement, range: number) {
  const ctx = target.getContext('2d'); if (!ctx) return;
  const w = target.width, h = target.height, scale = Math.min(w, h) / (range * 2);
  ctx.clearRect(0, 0, w, h); ctx.fillStyle = '#171b19'; ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = 'rgba(218,202,169,.09)'; ctx.lineWidth = 1;
  for (let x = w / 2 % 48; x < w; x += 48) { ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); }
  for (let y = h / 2 % 48; y < h; y += 48) { ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
  ctx.save(); ctx.translate(w / 2 - jeep.position.x * scale, h / 2 - jeep.position.z * scale); ctx.scale(scale, scale);
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  for (const road of worldRoads) {
    if (!road.points.length) continue;
    if (road.maxX < jeep.position.x - range || road.minX > jeep.position.x + range || road.maxZ < jeep.position.z - range || road.minZ > jeep.position.z + range) continue;
    ctx.beginPath(); road.points.forEach((p, i) => i ? ctx.lineTo(p[0], p[1]) : ctx.moveTo(p[0], p[1]));
    ctx.strokeStyle = hardRoad(road.surface, road.highway) ? '#777b78' : '#b69a6b';
    ctx.lineWidth = Math.max(12, road.width * 1.5); ctx.stroke();
  }
  ctx.restore();
  ctx.save(); ctx.translate(w / 2, h / 2); ctx.rotate(-yaw);
  ctx.fillStyle = '#f2bd74'; ctx.strokeStyle = '#fff1d8'; ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(0, -13); ctx.lineTo(9, 10); ctx.lineTo(0, 6); ctx.lineTo(-9, 10); ctx.closePath(); ctx.fill(); ctx.stroke();
  ctx.restore();
  ctx.fillStyle = '#e6dac6'; ctx.font = 'bold 16px ui-monospace,monospace'; ctx.fillText('N', w - 27, 24);
}
document.querySelector<HTMLButtonElement>('#mapToggle')!.addEventListener('click', () => { mapOverlay.hidden = false; drawLocalMap(largeMap, mapRange); });
document.querySelector<HTMLButtonElement>('#mapClose')!.addEventListener('click', () => { mapOverlay.hidden = true; });
document.querySelector<HTMLButtonElement>('#mapZoomIn')!.addEventListener('click', () => { mapRange = Math.max(400, mapRange / 1.5); drawLocalMap(largeMap, mapRange); });
document.querySelector<HTMLButtonElement>('#mapZoomOut')!.addEventListener('click', () => { mapRange = Math.min(12000, mapRange * 1.5); drawLocalMap(largeMap, mapRange); });
function loadOsmMap() {
  void fetch('/map/osm.json').then(response => { if (!response.ok) throw new Error('OSM map fetch failed'); return response.json(); }).then((map: { source?: string; features?: any[] }) => {
    for (const f of map.features || []) if (f.type === 'tree' && Number.isFinite(f.x) && Number.isFinite(f.z)) mappedTreeLocations.push([Number(f.x), Number(f.z)]);
    for (const f of map.features || []) if (f.type === 'area' && f.kind === 'tree_row' && Array.isArray(f.points)) {
      for (let i = 1; i < f.points.length; i++) { const a = f.points[i - 1] as [number, number], b = f.points[i] as [number, number], length = Math.hypot(b[0] - a[0], b[1] - a[1]), count = Math.max(1, Math.floor(length / 7)); for (let n = 0; n <= count; n++) mappedTreeLocations.push([a[0] + (b[0] - a[0]) * n / count, a[1] + (b[1] - a[1]) * n / count]); }
    }
    for (const f of map.features || []) if (f.type === 'road' && Array.isArray(f.points) && f.points.length > 1) {
      const xs = f.points.map((p: [number, number]) => p[0]), zs = f.points.map((p: [number, number]) => p[1]);
      const road: OSMRoad = { points: f.points, width: Number(f.width) || 4, surface: String(f.surface || ''), highway: String(f.highway || ''), minX: Math.min(...xs), maxX: Math.max(...xs), minZ: Math.min(...zs), maxZ: Math.max(...zs) };
      const index = worldRoads.push(road) - 1;
      for (let j = 1; j < road.points.length; j++) {
        const a = road.points[j - 1], b = road.points[j];
        const minX = Math.floor(Math.min(a[0], b[0]) / roadCellSize), maxX = Math.floor(Math.max(a[0], b[0]) / roadCellSize);
        const minZ = Math.floor(Math.min(a[1], b[1]) / roadCellSize), maxZ = Math.floor(Math.max(a[1], b[1]) / roadCellSize);
        for (let cz = minZ; cz <= maxZ; cz++) for (let cx = minX; cx <= maxX; cx++) { const key = cx + ':' + cz, list = roadCells.get(key) || []; list.push(index); roadCells.set(key, list); }
      }

    }
    const roadCount = (map.features || []).filter(f => f.type === 'road').length;
    status.textContent = roadCount ? `COPERNICUS · OFF-ROAD · ${roadCount} MAP ROADS` : 'COPERNICUS TERRAIN · OSM DATA UNAVAILABLE';
    status.classList.add('ready'); customWorldReady = true;
    buildCityInfrastructure(); buildCustomSettlement();
    drawLocalMap(minimap, 1800); drawLocalMap(largeMap, mapRange);
    console.info('OSM map loaded:', map.source, (map.features || []).length, 'features');
  }).catch(error => console.warn('OSM map unavailable; off-road ground remains deformable:', error));
}
const rutDepths = new Map<string, number>();
const rutCellSize = 1;
const rutStampCapacity = 12000;
const rutStampGeometry = new THREE.PlaneGeometry(.78, .92); rutStampGeometry.rotateX(-Math.PI / 2);
const rutStampMaterial = new THREE.MeshStandardMaterial({ color: '#55402c', roughness: 1, transparent: true, opacity: .58, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 });
const rutStamps = new THREE.InstancedMesh(rutStampGeometry, rutStampMaterial, rutStampCapacity);
rutStamps.count = 0; rutStamps.frustumCulled = false; scene.add(rutStamps);
const rutStampTransform = new THREE.Object3D();
let rutStampIndex = 0;
function stampRut(x: number, z: number, heading: number) {
  const y = terrainHeight(x, z) ?? jeep.position.y;
  rutStampTransform.position.set(x, y + .055, z);
  rutStampTransform.rotation.set(0, heading, 0);
  rutStampTransform.updateMatrix();
  rutStamps.setMatrixAt(rutStampIndex, rutStampTransform.matrix);
  rutStampIndex = (rutStampIndex + 1) % rutStampCapacity;
  rutStamps.count = Math.min(rutStampCapacity, rutStamps.count + 1);
  rutStamps.instanceMatrix.needsUpdate = true;
}
function rutKey(x: number, z: number) { return Math.floor(x / rutCellSize) + ':' + Math.floor(z / rutCellSize); }
function rutDepthAt(x: number, z: number): number {
  const gx = x / rutCellSize - 0.5, gz = z / rutCellSize - 0.5;
  const ix = Math.floor(gx), iz = Math.floor(gz), fx = gx - ix, fz = gz - iz;
  const d = (dx: number, dz: number) => rutDepths.get((ix + dx) + ':' + (iz + dz)) ?? 0;
  return THREE.MathUtils.lerp(THREE.MathUtils.lerp(d(0, 0), d(1, 0), fx), THREE.MathUtils.lerp(d(0, 1), d(1, 1), fx), fz);
}
function pressRut(x: number, z: number) {
  const radius = 1;
  for (let dz = -radius; dz <= radius; dz++) for (let dx = -radius; dx <= radius; dx++) {
    const wx = x + dx * rutCellSize, wz = z + dz * rutCellSize;
    const depth = 0.055 * Math.exp(-(dx * dx + dz * dz) * 0.7);
    const key = rutKey(wx, wz), old = rutDepths.get(key) ?? 0;
    if (depth > old) rutDepths.set(key, depth);
  }
  if (rutDepths.size > 18000) rutDepths.delete(rutDepths.keys().next().value!);
}
function terrainHeight(x: number, z: number): number | undefined {
  for (const tile of terrainTiles.values()) {
    const gx = (x - tile.x) / tile.spacingX, gz = (z - tile.z) / tile.spacingZ;
    if (gx < 0 || gz < 0 || gx > tile.cols - 1 || gz > tile.rows - 1) continue;
    const x0 = Math.min(tile.cols - 2, Math.floor(gx)), z0 = Math.min(tile.rows - 2, Math.floor(gz));
    const fx = gx - x0, fz = gz - z0;
    const a = tile.samples[z0 * tile.cols + x0] - tile.originElevation + surfaceDetail(tile.x + x0 * tile.spacingX, tile.z + z0 * tile.spacingZ);
    const b = tile.samples[z0 * tile.cols + x0 + 1] - tile.originElevation + surfaceDetail(tile.x + (x0 + 1) * tile.spacingX, tile.z + z0 * tile.spacingZ);
    const c = tile.samples[(z0 + 1) * tile.cols + x0] - tile.originElevation + surfaceDetail(tile.x + x0 * tile.spacingX, tile.z + (z0 + 1) * tile.spacingZ);
    const d = tile.samples[(z0 + 1) * tile.cols + x0 + 1] - tile.originElevation + surfaceDetail(tile.x + (x0 + 1) * tile.spacingX, tile.z + (z0 + 1) * tile.spacingZ);
    return (fx + fz <= 1 ? a * (1 - fx - fz) + b * fx + c * fz : b * (1 - fz) + c * (1 - fx) + d * (fx + fz - 1)) - rutDepthAt(x, z);
  }
  return undefined;
}
function bridgeSurfaceHeight(x: number, z: number): number | undefined {
  const ground = terrainHeight(x, z);
  if (ground === undefined) return undefined;
  if (bridgeDeckY <= 0 || Math.abs(x) > 4.2) return ground;
  const distance = Math.abs(z), halfSpan = 34, rampEnd = 110;
  if (distance <= halfSpan) return Math.max(bridgeDeckY, ground + .24);
  if (distance >= rampEnd) return ground + .24;
  const u = (distance - halfSpan) / (rampEnd - halfSpan), smooth = u * u * (3 - 2 * u);
  return Math.max(THREE.MathUtils.lerp(bridgeDeckY, ground, smooth), ground + .24);
}
function riverCenterAt(x: number) { return 5 * Math.sin((x - 10) * .0015) + 1.8 * Math.sin((x - 10) * .005); }
function riverHalfWidthAt(x: number) { return 52 + 3.2 * Math.sin(x * .003) + 110 * THREE.MathUtils.smoothstep(x, 90, 980); }
function riverSurfaceAt(x: number, z: number) {
  const centerZ = riverCenterAt(x), centerGround = terrainHeight(x, centerZ) ?? terrainHeight(x, 0) ?? 28;
  const bank = terrainHeight(x, z), channelLevel = centerGround + .48;
  if (Math.abs(z - centerZ) <= 5.5) return channelLevel;
  return bank === undefined ? channelLevel : Math.min(channelLevel, bank + .06);
}
function riverSurfaceYAt(x: number, z: number) { return riverSurfaceAt(x, z); }
function placeRiverCattails() {
  if (!cattailStripPrototype && !cattailClumpPrototype) return;
  for (let x = -940; x <= 980; x += 14) {
    if (Math.abs(x) < 30) continue;
    const centerZ = riverCenterAt(x), halfWidth = riverHalfWidthAt(x);
    for (const side of [-1, 1]) {
      const jitter = stableRiverNoise(x, side, 81), plantX = x + (jitter - .5) * 15;
      const z = centerZ + side * (halfWidth + 1.6 + stableRiverNoise(x, side, 82) * 28);
      const key = Math.round(plantX / 3) + ':' + Math.round(z / 3);
      if (riverPlantKeys.has(key)) continue;
      const ground = terrainHeight(plantX, z); if (ground === undefined) continue;
      const useStrip = cattailStripPrototype && (jitter > .9 || (!cattailClumpPrototype && Math.abs(x) % 70 < 14));
      const prototype = useStrip ? cattailStripPrototype : cattailClumpPrototype; if (!prototype) continue;
      const plant = prototype.clone(true), bounds = new THREE.Box3().setFromObject(plant), size = bounds.getSize(new THREE.Vector3());
      const scale = (useStrip ? 2.1 : 1.7) / Math.max(.1, size.y);
      plant.scale.setScalar(scale);
      plant.rotation.y = useStrip ? Math.PI / 2 + (side < 0 ? Math.PI : 0) : (x * .17 + jitter * 3.1 + side) % (Math.PI * 2);
      plant.position.set(plantX, ground - bounds.min.y * scale, z);
      plant.traverse(node => { if (node instanceof THREE.Mesh) { node.castShadow = true; node.receiveShadow = true; } });
      scene.add(plant); riverPlantKeys.add(key);
    }
  }
}
let riverRockInstances: THREE.InstancedMesh | undefined;
let riverGrassInstances: THREE.InstancedMesh | undefined;
let riverRockCount = 0, riverGrassCount = 0;
const riverDetailKeys = new Set<string>();
function stableRiverNoise(a: number, b: number, c: number) {
  const value = Math.sin(a * 12.9898 + b * 78.233 + c * 37.719) * 43758.5453;
  return value - Math.floor(value);
}
function createRiverGrassGeometry() {
  const vertices: number[] = [];
  for (let i = 0; i < 9; i++) {
    const angle = i * 2.399963, radius = .055 + (i % 3) * .025;
    const height = .62 + (i % 4) * .15, width = .035 + (i % 2) * .012;
    const bx = Math.cos(angle) * radius, bz = Math.sin(angle) * radius;
    const sx = -Math.sin(angle) * width, sz = Math.cos(angle) * width;
    vertices.push(bx - sx, 0, bz - sz, bx + sx, 0, bz + sz, bx + Math.cos(angle) * .12, height, bz + Math.sin(angle) * .12);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3));
  geometry.computeVertexNormals();
  return geometry;
}
function ensureRiverEdgeInstances() {
  if (!riverRockInstances) {
    const geometry = new THREE.IcosahedronGeometry(1, 1), pos = geometry.getAttribute('position');
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const irregularity = .88 + .12 * Math.sin(i * 7.31 + x * 4.7 + z * 2.2);
      pos.setXYZ(i, x * irregularity, y * (.78 + .13 * Math.sin(i * 3.17 + z * 8)), z * irregularity);
    }
    geometry.computeVertexNormals();
    riverRockInstances = new THREE.InstancedMesh(geometry, new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: .97, metalness: 0 }), 700);
    riverRockInstances.count = 0; riverRockInstances.frustumCulled = false; scene.add(riverRockInstances);
  }
  if (!riverGrassInstances) {
    riverGrassInstances = new THREE.InstancedMesh(createRiverGrassGeometry(), new THREE.MeshStandardMaterial({ color: '#ffffff', roughness: 1, side: THREE.DoubleSide }), 1800);
    riverGrassInstances.count = 0; riverGrassInstances.frustumCulled = false; scene.add(riverGrassInstances);
  }
}
function placeRiverEdgeDetails() {
  ensureRiverEdgeInstances();
  const transform = new THREE.Object3D();
  for (let along = -980; along <= 980; along += 20) {
    if (Math.abs(along) < 54) continue;
    const centerZ = riverCenterAt(along), halfWidth = riverHalfWidthAt(along);
    for (const side of [-1, 1]) {
      const rockSlots = side < 0 ? 2 : 3;
      for (let i = 0; i < rockSlots; i++) {
        const noise = stableRiverNoise(along, side, i), drift = (noise - .5) * 13;
        const offset = side < 0 ? 4 + noise * 19 : 7 + noise * 48;
        const x = along + drift, z = centerZ + side * (halfWidth + offset);
        const key = 'rock:' + side + ':' + Math.round(x / 7) + ':' + i;
        if (riverDetailKeys.has(key)) continue;
        const ground = terrainHeight(x, z);
        if (ground === undefined || riverRockCount >= 700) continue;
        const size = .52 + stableRiverNoise(along, side, i + 11) * 1.25;
        transform.position.set(x, ground + size * .32, z);
        transform.rotation.set((noise - .5) * .24, noise * Math.PI * 2, (noise - .5) * .2);
        transform.scale.set(size * (.8 + noise * .34), size * (.38 + noise * .3), size * (.72 + noise * .5));
        transform.updateMatrix(); riverRockInstances!.setMatrixAt(riverRockCount, transform.matrix);
        riverRockInstances!.setColorAt(riverRockCount, new THREE.Color().setHSL(.095 + noise * .025, .24 + noise * .12, .39 + noise * .16));
        riverRockCount++; riverDetailKeys.add(key);
      }
      for (let i = 0; i < 5; i++) {
        const noise = stableRiverNoise(along, side, i + 23), drift = (noise - .5) * 27;
        const offset = side < 0 ? 2 + noise * 24 : 2 + noise * 42;
        const x = along + drift, z = centerZ + side * (halfWidth + offset);
        const key = 'grass:' + side + ':' + Math.round(x / 5) + ':' + i;
        if (riverDetailKeys.has(key)) continue;
        const ground = terrainHeight(x, z);
        if (ground === undefined || riverGrassCount >= 1800) continue;
        const scale = .8 + stableRiverNoise(along, side, i + 37) * .9;
        transform.position.set(x, ground - .015, z);
        transform.rotation.set(0, noise * Math.PI * 2, 0);
        transform.scale.set(scale, scale * (.8 + noise * .5), scale);
        transform.updateMatrix(); riverGrassInstances!.setMatrixAt(riverGrassCount, transform.matrix);
        riverGrassInstances!.setColorAt(riverGrassCount, new THREE.Color().setHSL(.19 + noise * .035, .32 + noise * .19, .29 + noise * .15));
        riverGrassCount++; riverDetailKeys.add(key);
      }
    }
  }
  riverRockInstances!.count = riverRockCount; riverRockInstances!.instanceMatrix.needsUpdate = true; if (riverRockInstances!.instanceColor) riverRockInstances!.instanceColor.needsUpdate = true; riverRockInstances!.computeBoundingSphere();
  riverGrassInstances!.count = riverGrassCount; riverGrassInstances!.instanceMatrix.needsUpdate = true; if (riverGrassInstances!.instanceColor) riverGrassInstances!.instanceColor.needsUpdate = true; riverGrassInstances!.computeBoundingSphere();
}
function createRiverFlowTexture() {
  const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  const base = ctx.createLinearGradient(0, 0, 512, 512);
  base.addColorStop(0, '#397f91'); base.addColorStop(.48, '#5599a3'); base.addColorStop(1, '#326f82');
  ctx.fillStyle = base; ctx.fillRect(0, 0, 512, 512);
  let seed = 71039;
  const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 190; i++) {
    const x = random() * 512, y = random() * 512, length = 14 + random() * 84;
    ctx.beginPath(); ctx.moveTo(x, y);
    ctx.bezierCurveTo(x + (random() - .5) * 13, y + length * .3, x + (random() - .5) * 18, y + length * .72, x + (random() - .5) * 11, y + length);
    ctx.strokeStyle = random() > .58 ? 'rgba(218,244,238,.52)' : 'rgba(17,55,73,.38)';
    ctx.lineWidth = .7 + random() * 2.4; ctx.lineCap = 'round'; ctx.stroke();
  }
  // Repeated chevrons all point downstream so the current reads as one-way flow.
  ctx.strokeStyle = 'rgba(230,250,247,.5)'; ctx.lineWidth = 2.2; ctx.lineCap = 'round';
  for (let i = 0; i < 22; i++) {
    const x = 14 + (i % 5) * 121 + (random() - .5) * 36, y = (i * 67) % 480;
    ctx.beginPath(); ctx.moveTo(x - 7, y - 6); ctx.lineTo(x, y + 5); ctx.lineTo(x + 7, y - 6); ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.repeat.set(2.6, 14);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = 8;
  return texture;
}
function createWaterNormalTexture() {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = 'rgb(128,128,255)'; ctx.fillRect(0, 0, 512, 512);
  let seed = 918273;
  const random = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
  for (let i = 0; i < 520; i++) {
    const x = random() * 512, y = random() * 512, length = 10 + random() * 70;
    const lean = (random() - .5) * 12;
    const nx = Math.round(128 + lean * 2), ny = Math.round(128 + (random() - .5) * 38);
    ctx.beginPath(); ctx.moveTo(x, y);
    ctx.bezierCurveTo(x + lean, y + length * .28, x - lean * .45, y + length * .68, x + lean * .2, y + length);
    ctx.strokeStyle = 'rgb(' + nx + ',' + ny + ',246)';
    ctx.lineWidth = .7 + random() * 2.4; ctx.lineCap = 'round'; ctx.stroke();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.colorSpace = THREE.NoColorSpace;
  texture.anisotropy = 8;
  return texture;
}
function addCityMainRoad() {
  if (worldRoads.length) return;
  const points: [number, number][] = [[0, -20000], [0, 20000]], width = 12;
  worldRoads.push({ points, width, surface: 'asphalt', highway: 'primary', minX: -6, maxX: 6, minZ: -20000, maxZ: 20000 });
  for (let cell = -250; cell <= 250; cell++) roadCells.set('0:' + cell, [0]);
  customWorldReady = true;
}
function buildCityInfrastructure() {
  if (!terrainReady || terrainHeight(-1000, riverCenterAt(-1000)) === undefined || terrainHeight(1000, riverCenterAt(1000)) === undefined) return;
  if (!cityInfrastructureBuilt) {
    const bridgeBase = terrainHeight(0, 0) ?? 20;
    const bankNear = terrainHeight(0, -38) ?? bridgeBase, bankFar = terrainHeight(0, 38) ?? bridgeBase;
    bridgeDeckY = Math.max(bridgeBase + 3.2, riverSurfaceAt(0, 0) + 3.2, bankNear + 1.2, bankFar + 1.2);
    const roadSegments = 2000, roadPositions = new Float32Array((roadSegments + 1) * 2 * 3), roadIndices: number[] = [];
    for (let i = 0; i <= roadSegments; i++) {
      const z = -1000 + i, groundAtRoad = terrainHeight(0, z) ?? bridgeBase;
      const roadY = bridgeSurfaceHeight(0, z) ?? groundAtRoad + .24;
      roadPositions.set([-4, roadY + .08, z, 4, roadY + .08, z], i * 6);
      if (i) { const k = i * 2; roadIndices.push(k - 2, k, k - 1, k - 1, k, k + 1); }
    }
    const roadGeometry = new THREE.BufferGeometry(); roadGeometry.setAttribute('position', new THREE.BufferAttribute(roadPositions, 3)); roadGeometry.setIndex(roadIndices); roadGeometry.computeVertexNormals();
    const road = new THREE.Mesh(roadGeometry, new THREE.MeshStandardMaterial({ color: '#343a3b', roughness: .88, metalness: .02 }));
    road.receiveShadow = true; road.frustumCulled = true; scene.add(road); cityRoadFallback = road;
    const fillPositions: number[] = [], fillUvs: number[] = [], fillColors: number[] = [], fillIndices: number[] = [];
    const fillStations = 112, fillAcross = 24, fillWidth = 12.5;
    for (const side of [-1, 1]) {
      const baseVertex = fillPositions.length / 3;
      for (let i = 0; i <= fillStations; i++) {
        const distance = 31 + i * 82 / fillStations, z = side * distance;
        const roadY = bridgeSurfaceHeight(0, z) ?? bridgeBase + .24, u = THREE.MathUtils.clamp((distance - 31) / 82, 0, 1);
        const rampBlend = 1 - u * u * (3 - 2 * u);
        for (let j = 0; j <= fillAcross; j++) {
          const x = -fillWidth + 2 * fillWidth * j / fillAcross, ground = terrainHeight(x, z) ?? terrainHeight(0, z) ?? bridgeBase;
          const lateral = THREE.MathUtils.clamp((Math.abs(x) - 3.9) / (fillWidth - 3.9), 0, 1), roadBlend = 1 - lateral * lateral * (3 - 2 * lateral);
          const target = THREE.MathUtils.lerp(ground - .035, roadY - .17, roadBlend * rampBlend);
          const y = Math.max(ground - .035, target) + Math.sin(x * .19 + z * .071) * .012;
          fillPositions.push(x, y, z); fillUvs.push(x / 16, z / 16);
          const grain = (Math.sin(x * .19 + z * .071) + Math.sin(z * .13 - x * .024)) * .012;
          fillColors.push(.53 + grain, .43 + grain * .7, .34 + grain * .45);
          if (i < fillStations && j < fillAcross) {
            const a = baseVertex + i * (fillAcross + 1) + j, b = a + fillAcross + 1;
            fillIndices.push(a, b, a + 1, b, b + 1, a + 1);
          }
        }
      }
    }
    const fillGeometry = new THREE.BufferGeometry();
    fillGeometry.setAttribute('position', new THREE.Float32BufferAttribute(fillPositions, 3));
    fillGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(fillUvs, 2));
    fillGeometry.setAttribute('uv2', new THREE.Float32BufferAttribute(fillUvs.slice(), 2));
    fillGeometry.setAttribute('color', new THREE.Float32BufferAttribute(fillColors, 3)); fillGeometry.setIndex(fillIndices); fillGeometry.computeVertexNormals();
    const sandFillMaterial = terrainMaterial.clone(); sandFillMaterial.side = THREE.DoubleSide;
    const sandFill = new THREE.Mesh(fillGeometry, sandFillMaterial); sandFill.receiveShadow = true; scene.add(sandFill);
    riverFlowTexture = createRiverFlowTexture();
    waterNormalTexture = createWaterNormalTexture();
    const waterPositions: number[] = [], waterUvs: number[] = [], waterIndices: number[] = [];
    const waterRows = 550, waterColumns = 12, startX = -1000, endX = 1000;
    for (let row = 0; row <= waterRows; row++) {
      const x = startX + (endX - startX) * row / waterRows, centerZ = riverCenterAt(x), halfWidth = riverHalfWidthAt(x);
      for (let column = 0; column <= waterColumns; column++) {
        const across = column / waterColumns, z = centerZ - halfWidth + across * 2 * halfWidth;
        waterPositions.push(x, riverSurfaceYAt(x, z), z); waterUvs.push(across * 2.6, row / waterRows * 14);
        if (row < waterRows && column < waterColumns) {
          const a = row * (waterColumns + 1) + column, b = a + waterColumns + 1;
          waterIndices.push(a, a + 1, b, a + 1, b + 1, b);
        }
      }
    }
    const waterGeometry = new THREE.BufferGeometry(); waterGeometry.userData.rippleBasePositions = new Float32Array(waterPositions); waterGeometry.setAttribute('position', new THREE.Float32BufferAttribute(waterPositions, 3)); waterGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(waterUvs, 2)); waterGeometry.setIndex(waterIndices); waterGeometry.computeVertexNormals();
    riverSurfaceGeometry = waterGeometry;
    const water = new THREE.Mesh(waterGeometry, new THREE.MeshPhysicalMaterial({ color: '#4f8c91', map: riverFlowTexture, normalMap: waterNormalTexture, normalScale: new THREE.Vector2(.55, .32), envMap: dynamicReflectionTarget?.texture, envMapIntensity: .42, roughness: .19, metalness: .04, transmission: .12, thickness: .55, ior: 1.333, transparent: true, opacity: .86, depthWrite: false, side: THREE.DoubleSide, clearcoat: .72, clearcoatRoughness: .12 }));
    water.receiveShadow = true; water.frustumCulled = true; scene.add(water); riverSurfaceMesh = water;
    // A wide ocean basin feeds the west/upstream mouth of the river.
    const oceanStartX = -3200, oceanMouthX = -1000, oceanRows = 96, oceanColumns = 72;
    const oceanPositions: number[] = [], oceanUvs: number[] = [], oceanIndices: number[] = [];
    for (let row = 0; row <= oceanRows; row++) {
      const x = oceanStartX + (oceanMouthX - oceanStartX) * row / oceanRows;
      const u = row / oceanRows;
      const width = THREE.MathUtils.lerp(1120, riverHalfWidthAt(oceanMouthX), THREE.MathUtils.smoothstep(u, .34, 1));
      const centerZ = riverCenterAt(x);
      for (let column = 0; column <= oceanColumns; column++) {
        const across = column / oceanColumns, z = centerZ - width + across * 2 * width;
        oceanPositions.push(x, riverSurfaceYAt(x, z) + .012, z);
        oceanUvs.push((x - oceanStartX) / 150, across * 4);
        if (row < oceanRows && column < oceanColumns) {
          const a = row * (oceanColumns + 1) + column, b = a + oceanColumns + 1;
          oceanIndices.push(a, a + 1, b, a + 1, b + 1, b);
        }
      }
    }
    const oceanGeometry = new THREE.BufferGeometry();
    oceanGeometry.userData.rippleBasePositions = new Float32Array(oceanPositions);
    oceanGeometry.setAttribute('position', new THREE.Float32BufferAttribute(oceanPositions, 3));
    oceanGeometry.setAttribute('uv', new THREE.Float32BufferAttribute(oceanUvs, 2));
    oceanGeometry.setIndex(oceanIndices); oceanGeometry.computeVertexNormals();
    oceanSurfaceGeometry = oceanGeometry;
    const ocean = new THREE.Mesh(oceanGeometry, new THREE.MeshPhysicalMaterial({ color: '#477f91', map: riverFlowTexture, normalMap: waterNormalTexture, normalScale: new THREE.Vector2(.68, .4), envMap: dynamicReflectionTarget?.texture, envMapIntensity: .58, roughness: .2, metalness: .08, transmission: .18, thickness: 1.1, ior: 1.333, transparent: true, opacity: .9, depthWrite: false, side: THREE.DoubleSide, clearcoat: .8, clearcoatRoughness: .1 }));
    ocean.receiveShadow = true; ocean.frustumCulled = true; ocean.renderOrder = water.renderOrder - 1; scene.add(ocean); oceanSurfaceMesh = ocean;
    cityInfrastructureBuilt = true;
    buildHillLoopRoad(); buildCityStreetNetwork();
  }
  if (bridgePrototype && !cityBridgeBuilt) {
    const box = new THREE.Box3().setFromObject(bridgePrototype), size = box.getSize(new THREE.Vector3()), center = box.getCenter(new THREE.Vector3());
    const scale = 68 / Math.max(.1, Math.max(size.x, size.z)), root = new THREE.Group(), oriented = new THREE.Group();
    root.position.set(0, bridgeDeckY - box.max.y * scale, 0); oriented.rotation.y = size.x >= size.z ? Math.PI / 2 : 0;
    const model = bridgePrototype.clone(true); model.scale.setScalar(scale); model.position.set(-center.x * scale, -box.min.y * scale, -center.z * scale);
    markLinkedModel(model); oriented.add(model); root.add(oriented); scene.add(root); cityBridgeBuilt = true;
  }
  buildBridgeGroundSupports(); buildExpressRoadSections(); buildGuardrails(); buildHighwayFurniture(); placeLinkedLandscapeModels();
}
function markLinkedModel(model: THREE.Object3D) {
  model.traverse(node => { if (node instanceof THREE.Mesh) { node.castShadow = true; node.receiveShadow = true; } });
}
function buildBridgeGroundSupports() {
  if (!cityInfrastructureBuilt || bridgeSupportsBuilt || bridgeDeckY <= 0) return;
  const material = new THREE.MeshStandardMaterial({ color: '#756b5e', roughness: .96, metalness: 0 });
  const footingMaterial = new THREE.MeshStandardMaterial({ color: '#625a50', roughness: .98, metalness: 0 });
  const pierGeometry = new THREE.BoxGeometry(2.8, 1, 2.6), capGeometry = new THREE.BoxGeometry(14.8, .7, 3.3);
  for (const side of [-1, 1]) {
    const bridgeZ = side * 33.5;
    let minGround = Infinity;
    for (const x of [-5.1, 5.1]) minGround = Math.min(minGround, terrainHeight(x, bridgeZ) ?? terrainHeight(0, bridgeZ) ?? bridgeDeckY - 2);
    const cap = new THREE.Mesh(capGeometry, footingMaterial);
    cap.position.set(0, bridgeDeckY - .38, bridgeZ); cap.castShadow = true; cap.receiveShadow = true; scene.add(cap);
    for (const x of [-5.1, 5.1]) {
      const ground = terrainHeight(x, bridgeZ) ?? minGround, height = Math.max(.8, bridgeDeckY - ground - .72);
      const pier = new THREE.Mesh(pierGeometry, material);
      pier.scale.y = height; pier.position.set(x, ground + height * .5, bridgeZ);
      pier.castShadow = true; pier.receiveShadow = true; scene.add(pier);
    }
    const apron = new THREE.Mesh(new THREE.BoxGeometry(17, .45, 5.5), material);
    apron.position.set(0, bridgeDeckY - .23, side * 36.25); apron.castShadow = true; apron.receiveShadow = true; scene.add(apron);
  }
  bridgeSupportsBuilt = true;
}
function createRepeatedBatches(prototype: THREE.Object3D, capacity: number, centered: boolean, target: RepeatedModelBatch[]) {
  if (target.length) return;
  prototype.updateMatrixWorld(true);
  const bounds = new THREE.Box3().setFromObject(prototype), center = bounds.getCenter(new THREE.Vector3());
  const shift = centered ? new THREE.Matrix4().makeTranslation(-center.x, -bounds.min.y, -center.z) : new THREE.Matrix4();
  prototype.traverse(node => {
    if (!(node instanceof THREE.Mesh)) return;
    const mesh = new THREE.InstancedMesh(node.geometry, node.material, capacity);
    mesh.count = 0; mesh.frustumCulled = false; mesh.castShadow = true; mesh.receiveShadow = true; scene.add(mesh);
    target.push({ mesh, sourceMatrix: shift.clone().multiply(node.matrixWorld), count: 0 });
  });
}
function appendRepeatedModel(batches: RepeatedModelBatch[], transform: THREE.Matrix4) {
  const matrix = new THREE.Matrix4();
  for (const item of batches) {
    if (item.count >= item.mesh.instanceMatrix.count) continue;
    matrix.multiplyMatrices(transform, item.sourceMatrix);
    item.mesh.setMatrixAt(item.count, matrix);
    item.count++; item.mesh.count = item.count; item.mesh.instanceMatrix.needsUpdate = true;
  }
}
function disposeRoadGroup(group: THREE.Group | undefined) {
  if (!group) return;
  scene.remove(group);
  group.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    object.geometry.dispose();
    const materials = Array.isArray(object.material) ? object.material : [object.material];
    materials.forEach(material => { if (material.map && material.map !== terrainMaterial.map) material.map.dispose(); material.dispose(); });
  });
}
function makeRoadSurfaceMaterial() {
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d')!; ctx.fillStyle = '#454849'; ctx.fillRect(0, 0, 512, 512);
  let seed = 27491;
  for (let i = 0; i < 10000; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0; const x = seed / 4294967296 * 512;
    seed = (seed * 1664525 + 1013904223) >>> 0; const y = seed / 4294967296 * 512;
    const shade = 55 + (seed & 35);
    ctx.fillStyle = 'rgba(' + shade + ',' + (shade + 1) + ',' + (shade + 2) + ',.2)';
    ctx.fillRect(x, y, 1.3, 1.3);
  }
  const map = new THREE.CanvasTexture(canvas); map.wrapS = map.wrapT = THREE.RepeatWrapping; map.anisotropy = 8;
  return new THREE.MeshStandardMaterial({ map, color: '#d5d5d1', roughness: .94, metalness: .01, side: THREE.DoubleSide });
}
function addRoadRibbon(group: THREE.Group, samples: THREE.Vector3[], width: number, yOffset: number, material: THREE.Material, line = false) {
  const positions: number[] = [], uvs: number[] = [], indices: number[] = [];
  let distance = 0;
  for (let i = 0; i < samples.length; i++) {
    const point = samples[i], before = samples[Math.max(0, i - 1)], after = samples[Math.min(samples.length - 1, i + 1)];
    const dx = after.x - before.x, dz = after.z - before.z, length = Math.max(.001, Math.hypot(dx, dz));
    const rightX = -dz / length, rightZ = dx / length;
    if (i) distance += point.distanceTo(samples[i - 1]);
    const ground = (side: number) => terrainHeight(point.x + rightX * side, point.z + rightZ * side) ?? terrainHeight(point.x, point.z) ?? 0;
    const leftY = ground(-width / 2) + yOffset, rightY = ground(width / 2) + yOffset;
    positions.push(point.x - rightX * width / 2, leftY, point.z - rightZ * width / 2, point.x + rightX * width / 2, rightY, point.z + rightZ * width / 2);
    uvs.push(0, distance / 9, 1, distance / 9);
    if (i < samples.length - 1) { const a = i * 2, b = a + 2; indices.push(a, b, a + 1, a + 1, b, b + 1); }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3)); geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
  geometry.setIndex(indices); geometry.computeVertexNormals();
  const mesh = new THREE.Mesh(geometry, material); mesh.receiveShadow = true; mesh.frustumCulled = false; group.add(mesh);
}
function makeStraightSamples(centerZ: number, length: number, step: number) {
  const points: THREE.Vector3[] = [];
  for (let z = centerZ - length / 2; z <= centerZ + length / 2 + .001; z += step) points.push(new THREE.Vector3(0, 0, z));
  return points;
}
function addRoadMarkings(group: THREE.Group, samples: THREE.Vector3[], halfWidth: number) {
  const yellow = new THREE.MeshStandardMaterial({ color: '#f0c52f', roughness: .75, metalness: .01, side: THREE.DoubleSide });
  const white = new THREE.MeshStandardMaterial({ color: '#e4e3de', roughness: .78, metalness: .01, side: THREE.DoubleSide });
  const offset = (distance: number) => samples.map((point, index) => {
    const before = samples[Math.max(0, index - 1)], after = samples[Math.min(samples.length - 1, index + 1)];
    const dx = after.x - before.x, dz = after.z - before.z, length = Math.max(.001, Math.hypot(dx, dz));
    return point.clone().add(new THREE.Vector3(-dz / length * distance, 0, dx / length * distance));
  });
  addRoadRibbon(group, offset(-.17), .09, .205, yellow); addRoadRibbon(group, offset(.17), .09, .205, yellow);
  addRoadRibbon(group, offset(-halfWidth + .25), .12, .21, white);
  addRoadRibbon(group, offset(halfWidth - .25), .12, .21, white);
}
function buildExpressRoadSections() {
  if (!cityInfrastructureBuilt) return;
  const center = Math.round(jeep.position.z / 300) * 300;
  if (highwayGroup && center === highwayBuildCenter) return;
  disposeRoadGroup(highwayGroup);
  const group = new THREE.Group(), length = 3600, samples = makeStraightSamples(center, length, 4);
  addRoadRibbon(group, samples, 7.6, .15, makeRoadSurfaceMaterial());
  addRoadMarkings(group, samples, 3.8);
  scene.add(group); highwayGroup = group; highwayBuildCenter = center;
  buildGuardrails();
}
function buildHillLoopRoad() {
  if (!cityInfrastructureBuilt || hillLoopGroup) return;
  const control = [
    [0, 560], [0, 450], [90, 360], [200, 220], [300, 40],
    [340, -100], [330, -240], [250, -360], [130, -480], [40, -550], [0, -590], [0, -640]
  ].map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(control, false, 'centripetal', .45);
  const samples = curve.getSpacedPoints(340), group = new THREE.Group();
  addRoadRibbon(group, samples, 7.6, .18, makeRoadSurfaceMaterial());
  addRoadMarkings(group, samples, 3.8);
  const points: [number, number][] = samples.map(point => [point.x, point.z]);
  const loopIndex = worldRoads.length, xs = points.map(point => point[0]), zs = points.map(point => point[1]);
  worldRoads.push({ points, width: 7.6, surface: 'asphalt', highway: 'secondary', minX: Math.min(...xs) - 3.8, maxX: Math.max(...xs) + 3.8, minZ: Math.min(...zs) - 3.8, maxZ: Math.max(...zs) + 3.8 });
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1], b = points[i], steps = Math.max(1, Math.ceil(Math.hypot(b[0] - a[0], b[1] - a[1]) / roadCellSize));
    for (let step = 0; step <= steps; step++) {
      const u = step / steps, key = roadCellKey(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u), cell = roadCells.get(key) || [];
      if (!cell.includes(loopIndex)) { cell.push(loopIndex); roadCells.set(key, cell); }
    }
  }
  scene.add(group); hillLoopGroup = group;
  buildGuardrails();
}
function buildGuardrails() {
  if (!cityInfrastructureBuilt || !guardrailPrototype) return;
  const center = Math.round(jeep.position.z / 300) * 300;
  const bounds = new THREE.Box3().setFromObject(guardrailPrototype), modelSize = bounds.getSize(new THREE.Vector3());
  const longAxisIsX = modelSize.x >= modelSize.z;
  createRepeatedBatches(guardrailPrototype, 22000, true, guardrailBatches);
  const transform = new THREE.Object3D();
  const up = new THREE.Vector3(0, 1, 0);
  const setSection = (x: number, y: number, z: number, tangent: THREE.Vector3) => {
    const longitudinal = tangent.clone().normalize();
    const right = new THREE.Vector3().crossVectors(up, longitudinal).normalize();
    const localUp = new THREE.Vector3().crossVectors(longitudinal, right).normalize();
    const basis = longAxisIsX
      ? new THREE.Matrix4().makeBasis(longitudinal.clone().negate(), localUp, right)
      : new THREE.Matrix4().makeBasis(right, localUp, longitudinal);
    transform.position.set(x, y, z);
    transform.quaternion.setFromRotationMatrix(basis);
    transform.scale.set(1, 1, 1);
    if (longAxisIsX) transform.scale.x = 4 / Math.max(.01, modelSize.x);
    else transform.scale.z = 4 / Math.max(.01, modelSize.z);
    transform.updateMatrix();
  };
  const railHeight = (x: number, z: number) => {
    const centerY = bridgeSurfaceHeight(0, z) ?? terrainHeight(0, z);
    const sideGround = terrainHeight(x, z);
    if (centerY === undefined || sideGround === undefined) return undefined;
    const blend = 1 - THREE.MathUtils.smoothstep(Math.abs(z), 34, 110);
    return THREE.MathUtils.lerp(sideGround + .12, centerY + .12, blend);
  };
  const start = center - 1800, end = center + 1800;
  for (let z = start; z <= end; z += 4) for (const side of [-1, 1]) {
    const key = Math.round(z / 4) + ':' + side;
    if (!guardrailSectionKeys.has(key)) {
      const loopJoin = Math.abs(z - 560) < 34 || Math.abs(z + 640) < 34;
      const cityJoin = side < 0 && [160, 280, 400, 520, 640].some(joinZ => Math.abs(z - joinZ) < 18);
      guardrailSectionKeys.add(key);
      if (!loopJoin && !cityJoin) {
        const x = side * 6.8, y = railHeight(x, z);
        const before = railHeight(x, z - 2), after = railHeight(x, z + 2);
        if (y !== undefined && before !== undefined && after !== undefined) {
          setSection(x, y, z, new THREE.Vector3(0, after - before, 4));
          appendRepeatedModel(guardrailBatches, transform.matrix);
          addHouseCollision(x, z, .38, 2.2, 0);
        }
      }
    }
  }
  for (let roadIndex = 1; roadIndex < worldRoads.length; roadIndex++) {
    const road = worldRoads[roadIndex];
    let along = 0, nextStation = 0;
    for (let segment = 1; segment < road.points.length; segment++) {
      const a = road.points[segment - 1], b = road.points[segment], dx = b[0] - a[0], dz = b[1] - a[1], length = Math.hypot(dx, dz);
      if (length < .01) continue;
      while (nextStation <= along + length) {
        const t = (nextStation - along) / length;
        if (t >= 0 && t < 1) {
          const x0 = a[0] + dx * t, z0 = a[1] + dz * t;
          const stationKey = Math.round(nextStation / 4);
          const alreadyBuilt = guardrailSectionKeys.has('road:' + roadIndex + ':' + stationKey + ':-1') && guardrailSectionKeys.has('road:' + roadIndex + ':' + stationKey + ':1');
          if (alreadyBuilt) { nextStation += 4; continue; }
          let nearJunction = false;
          for (let otherIndex = 0; otherIndex < worldRoads.length && !nearJunction; otherIndex++) {
            if (otherIndex === roadIndex) continue;
            const other = worldRoads[otherIndex];
            if (x0 < other.minX - 14 || x0 > other.maxX + 14 || z0 < other.minZ - 14 || z0 > other.maxZ + 14) continue;
            for (let j = 1; j < other.points.length; j++) {
              const p = other.points[j - 1], q = other.points[j], vx = q[0] - p[0], vz = q[1] - p[1], len2 = vx * vx + vz * vz;
              const u = len2 ? THREE.MathUtils.clamp(((x0 - p[0]) * vx + (z0 - p[1]) * vz) / len2, 0, 1) : 0;
              if (Math.hypot(x0 - p[0] - vx * u, z0 - p[1] - vz * u) < (road.width + other.width) * .5 + 8) { nearJunction = true; break; }
            }
          }
          if (nearJunction) {
            guardrailSectionKeys.add('road:' + roadIndex + ':' + stationKey + ':-1');
            guardrailSectionKeys.add('road:' + roadIndex + ':' + stationKey + ':1');
          } else {
            const tangent2 = new THREE.Vector2(dx / length, dz / length), heading = Math.atan2(tangent2.x, tangent2.y);
            const sideOffset = road.width * .5 + 1.8;
            for (const side of [-1, 1]) {
              const key = 'road:' + roadIndex + ':' + Math.round(nextStation / 4) + ':' + side;
              if (guardrailSectionKeys.has(key)) continue;
              guardrailSectionKeys.add(key);
              const x = x0 + Math.cos(heading) * sideOffset * side, z = z0 - Math.sin(heading) * sideOffset * side;
              const y = terrainHeight(x, z) ?? terrainHeight(x0, z0);
              const yBefore = terrainHeight(x - tangent2.x * 2, z - tangent2.y * 2) ?? y;
              const yAfter = terrainHeight(x + tangent2.x * 2, z + tangent2.y * 2) ?? y;
              if (y === undefined || yBefore === undefined || yAfter === undefined) continue;
              setSection(x, y + .12, z, new THREE.Vector3(tangent2.x * 4, yAfter - yBefore, tangent2.y * 4));
              appendRepeatedModel(guardrailBatches, transform.matrix);
              addHouseCollision(x, z, .38, 2.2, -heading);
            }
          }
        }
        nextStation += 4;
      }
      along += length;
    }
  }
  guardrailBuildCenter = center;
}
function buildHighwayFurniture() {
  if (!cityInfrastructureBuilt || roadFurnitureBuilt) return;
  const poleGeometry = new THREE.CylinderGeometry(.09, .16, 6.5, 8);
  const poleMaterial = new THREE.MeshStandardMaterial({ color: '#77736a', roughness: .85, metalness: .3 });
  const armGeometry = new THREE.BoxGeometry(1.45, .12, .12);
  const armMaterial = new THREE.MeshStandardMaterial({ color: '#77736a', roughness: .85, metalness: .25 });
  const lampGeometry = new THREE.BoxGeometry(.72, .16, .42);
  const lampMaterial = new THREE.MeshStandardMaterial({ color: '#f8e6b6', emissive: '#d8ac65', emissiveIntensity: .7, roughness: .55 });
  const poleBatch = new THREE.InstancedMesh(poleGeometry, poleMaterial, 24), armBatch = new THREE.InstancedMesh(armGeometry, armMaterial, 24), lampBatch = new THREE.InstancedMesh(lampGeometry, lampMaterial, 24);
  const helper = new THREE.Object3D(); let count = 0;
  for (let roadZ = -900; roadZ <= 900; roadZ += 180) for (const side of [-1, 1]) {
    const x = side * 10.2, ground = terrainHeight(x, roadZ);
    if (ground === undefined || count >= 24) continue;
    helper.position.set(x, ground + 3.25, roadZ); helper.rotation.set(0, 0, 0); helper.scale.set(1, 1, 1); helper.updateMatrix(); poleBatch.setMatrixAt(count, helper.matrix);
    helper.position.set(side * 9.5, ground + 6.22, roadZ); helper.rotation.set(0, 0, 0); helper.updateMatrix(); armBatch.setMatrixAt(count, helper.matrix);
    helper.position.set(side * 8.75, ground + 6.36, roadZ); helper.rotation.set(0, 0, 0); helper.updateMatrix(); lampBatch.setMatrixAt(count, helper.matrix);
    count++;
  }
  poleBatch.count = armBatch.count = lampBatch.count = count;
  poleBatch.instanceMatrix.needsUpdate = armBatch.instanceMatrix.needsUpdate = lampBatch.instanceMatrix.needsUpdate = true;
  scene.add(poleBatch, armBatch, lampBatch);
  const signTexture = (() => {
    const canvas = document.createElement('canvas'); canvas.width = 512; canvas.height = 256;
    const ctx = canvas.getContext('2d')!; ctx.fillStyle = '#17372e'; ctx.fillRect(0, 0, 512, 256);
    ctx.strokeStyle = '#e8dfbd'; ctx.lineWidth = 10; ctx.strokeRect(8, 8, 496, 240);
    ctx.fillStyle = '#fff4d2'; ctx.textAlign = 'center'; ctx.font = 'bold 40px sans-serif'; ctx.fillText('RIVER CROSSING', 256, 94);
    ctx.font = 'bold 32px sans-serif'; ctx.fillText('SLOW · KEEP LEFT', 256, 158); ctx.font = '22px sans-serif'; ctx.fillText('THAR TRAIL HIGHWAY', 256, 207);
    const map = new THREE.CanvasTexture(canvas); map.colorSpace = THREE.SRGBColorSpace; return map;
  })();
  for (const roadZ of [-270, 270]) for (const side of [-1, 1]) {
    const group = new THREE.Group(), x = side * 12.2, ground = terrainHeight(x, roadZ);
    if (ground === undefined) continue;
    const post = new THREE.Mesh(new THREE.BoxGeometry(.28, 5.4, .28), new THREE.MeshStandardMaterial({ color: '#5d5549', roughness: .9 }));
    post.position.set(x, ground + 2.7, roadZ); group.add(post);
    const board = new THREE.Mesh(new THREE.BoxGeometry(9, 3.6, .18), new THREE.MeshStandardMaterial({ map: signTexture, roughness: .8, side: THREE.DoubleSide }));
    board.position.set(x, ground + 6.2, roadZ); group.add(board);
    group.traverse(node => { if (node instanceof THREE.Mesh) { node.castShadow = true; node.receiveShadow = true; } });
    scene.add(group);
  }
  for (const roadZ of [-155, 155]) {
    const x = 9.5, ground = terrainHeight(x, roadZ); if (ground === undefined) continue;
    const signal = new THREE.Group(), housing = new THREE.Mesh(new THREE.BoxGeometry(.62, 1.8, .48), new THREE.MeshStandardMaterial({ color: '#242726', roughness: .72 }));
    housing.position.set(x, ground + 4.7, roadZ); signal.add(housing);
    for (let i = 0; i < 3; i++) {
      const color = [0xc64032, 0xe6b548, 0x67a66c][i], bulb = new THREE.Mesh(new THREE.SphereGeometry(.19, 10, 8), new THREE.MeshBasicMaterial({ color }));
      bulb.position.set(x, ground + 5.25 - i * .52, roadZ - .25); signal.add(bulb);
    }
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(.11, .15, 4.0, 8), poleMaterial); mast.position.set(x, ground + 2, roadZ); signal.add(mast); scene.add(signal);
  }
  roadFurnitureBuilt = true;
}
function placeLinkedModel(prototype: THREE.Object3D, key: string, x: number, z: number, scale: number, rotationY = 0) {
  if (linkedLandscapeKeys.has(key)) return;
  const ground = terrainHeight(x, z); if (ground === undefined) return;
  const bounds = new THREE.Box3().setFromObject(prototype), center = bounds.getCenter(new THREE.Vector3());
  const model = prototype.clone(true); model.scale.setScalar(scale); model.rotation.y = rotationY;
  const horizontalCenter = new THREE.Vector3(center.x * scale, 0, center.z * scale).applyEuler(model.rotation);
  model.position.set(x - horizontalCenter.x, ground - bounds.min.y * scale, z - horizontalCenter.z);
  markLinkedModel(model); scene.add(model); linkedLandscapeKeys.add(key);
}
function placeLinkedLandscapeModels() {
  if (!terrainReady) return;
  if (graniteBoulderPrototype) for (let x = -860; x <= 800; x += 78) {
    if (Math.abs(x) < 80) continue;
    const centerZ = riverCenterAt(x), half = riverHalfWidthAt(x);
    for (const side of [-1, 1]) {
      const noise = stableRiverNoise(x, side, 57), z = centerZ + side * (half + 6 + noise * 15);
      placeLinkedModel(graniteBoulderPrototype, 'granite:' + side + ':' + x, x + (noise - .5) * 10, z, .75 + noise * .55, noise * Math.PI * 2);
    }
  }
  if (saguaroPrototype) for (let x = -760; x <= 760; x += 190) {
    if (Math.abs(x) < 120) continue;
    const z = riverCenterAt(x) + riverHalfWidthAt(x) + 44 + stableRiverNoise(x, 1, 19) * 24;
    placeLinkedModel(saguaroPrototype, 'saguaro:' + x, x, z, .72 + stableRiverNoise(x, 1, 29) * .18, .3 * x);
  }
  if (redSandstoneArchPrototype) placeLinkedModel(redSandstoneArchPrototype, 'sandstone-arch', 240, -610, .94, 0);
  if (redSandstoneMesaPrototype) {
    placeLinkedModel(redSandstoneMesaPrototype, 'sandstone-mesa-west', -480, -510, 1, -.18);
    placeLinkedModel(redSandstoneMesaPrototype, 'sandstone-mesa-east', 470, -520, .88, .14);
  }
  if (mintRedMesaPrototype) {
    const mesas: [number, number, number, number][] = [
      [-1320, -1320, 80, -.16], [1310, -1280, 72, .2], [-1480, -300, 68, .1],
      [1480, 250, 70, -.14], [-1270, 1120, 78, .18], [1280, 1290, 74, -.2]
    ];
    for (let i = 0; i < mesas.length; i++) {
      const [x, z, scale, angle] = mesas[i];
      placeLinkedModel(mintRedMesaPrototype, 'mint-red-mesa:' + i, x, z, scale, angle);
    }
  }
  if (cactusDesertPrototype) {
    const cactusBounds = new THREE.Box3().setFromObject(cactusDesertPrototype), cactusCenter = cactusBounds.getCenter(new THREE.Vector3());
    for (let i = 0; i < 14; i++) {
      const x = -1460 + i * 218 + (stableRiverNoise(i, 1, 44) - .5) * 92;
      const side = i % 2 ? 1 : -1;
      const z = riverCenterAt(x) + side * (riverHalfWidthAt(x) + 125 + stableRiverNoise(i, 2, 51) * 210);
      const key = 'mint-cactus-cluster:' + i;
      if (linkedLandscapeKeys.has(key) || nearRoad(x, z, 38)) continue;
      const ground = terrainHeight(x, z); if (ground === undefined) continue;
      const cluster = cactusDesertPrototype.clone(true), scale = 8.5 + stableRiverNoise(i, 3, 17) * 3.2;
      cluster.scale.setScalar(scale);
      cluster.rotation.y = stableRiverNoise(i, 4, 29) * Math.PI * 2;
      cluster.position.set(x - cactusCenter.x * scale, ground - cactusBounds.min.y * scale - scale * .12, z - cactusCenter.z * scale);
      cluster.traverse(node => { if (node instanceof THREE.Mesh) { node.castShadow = false; node.receiveShadow = false; } });
      scene.add(cluster); linkedLandscapeKeys.add(key);
    }
  }
  if (horseChestnutPrototype) for (const roadZ of [-830, -560, -290, 290, 560, 830]) for (const side of [-1, 1]) {
    placeLinkedModel(horseChestnutPrototype, 'horse-chestnut:' + roadZ + ':' + side, side * 15.5, roadZ, .42 + (Math.abs(roadZ) % 200) / 1200, (roadZ + side * 113) * .01);
  }
}
worker.onmessage = ({ data }: MessageEvent<WorkerMessage>) => {
  if (data.type === 'ready') {
    status.textContent = `CUSTOM MOUNTAIN VALLEY · STREAMED TERRAIN`; customWorldReady = true; addCityMainRoad();
    status.classList.add('ready');
    worker.postMessage({ type: 'camera', x: jeep.position.x, z: jeep.position.z });
    return;
  }
  if (data.type === 'error') {
    status.textContent = `TERRAIN LOAD FAILED · ${data.message}`;
    status.classList.add('error');
    return;
  }
  if (data.type === 'remove') {
    for (const key of data.keys) {
      terrainTiles.delete(key);
      const mesh = meshes.get(key);
      if (mesh) { scene.remove(mesh); mesh.geometry.dispose(); meshes.delete(key); }
    }
    return;
  }
  const heights = new Float32Array(data.heights);
  terrainTiles.set(data.key, { ...data, samples: heights });
  placeRiverCattails();
  placeRiverEdgeDetails();
  const spawnGround = terrainHeight(spawnX, spawnZ);
  if (!terrainReady && spawnGround !== undefined) {
    jeep.position.set(spawnX, spawnGround, spawnZ);
    yaw = 0; velocity = 0; steering = 0;
    wheels.forEach(wheel => { wheel.travel = 0; wheel.travelVelocity = 0; wheel.pivot.position.y = wheel.baseY; });
    terrainReady = true; status.textContent = 'MOUNTAIN CITY READY · DRIVE'; customWorldReady = true;
  }
  updateRoadElevations(); placeMappedTrees(); buildCityInfrastructure(); placeLinkedLandscapeModels(); buildCustomSettlement(); placeCityLandmarks();
  const subdivisions = 1;
  const cols = (data.cols - 1) * subdivisions + 1;
  const rows = (data.rows - 1) * subdivisions + 1;
  const positions = new Float32Array(cols * rows * 3);
  const uvs = new Float32Array(cols * rows * 2);
  for (let j = 0; j < rows; j++) for (let i = 0; i < cols; i++) {
    const gx = i / subdivisions, gz = j / subdivisions;
    const x0 = Math.min(data.cols - 2, Math.floor(gx)), z0 = Math.min(data.rows - 2, Math.floor(gz));
    const fx = gx - x0, fz = gz - z0;
    const a = heights[z0 * data.cols + x0], b = heights[z0 * data.cols + x0 + 1];
    const d0 = heights[(z0 + 1) * data.cols + x0], e = heights[(z0 + 1) * data.cols + x0 + 1];
    const k = j * cols + i, wx = data.x + gx * data.spacingX, wz = data.z + gz * data.spacingZ;
    positions[k * 3] = wx;
    positions[k * 3 + 1] = THREE.MathUtils.lerp(THREE.MathUtils.lerp(a, b, fx), THREE.MathUtils.lerp(d0, e, fx), fz) - data.originElevation + surfaceDetail(wx, wz);
    positions[k * 3 + 2] = wz;
    uvs[k * 2] = wx / 4; uvs[k * 2 + 1] = wz / 4;
  }
  const indices = new Uint32Array((cols - 1) * (rows - 1) * 6);
  let at = 0;
  for (let j = 0; j < rows - 1; j++) for (let i = 0; i < cols - 1; i++) {
    const a = j * cols + i, b = a + 1, d0 = a + cols, e = d0 + 1;
    indices.set([a, d0, b, b, d0, e], at); at += 6;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setAttribute('uv2', new THREE.BufferAttribute(uvs.slice(), 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  const normals = geometry.getAttribute('normal');
  const mesh = new THREE.Mesh(geometry, terrainMaterial);
  mesh.receiveShadow = true;
  mesh.frustumCulled = true;
  meshes.set(data.key, mesh); scene.add(mesh);
};
worker.postMessage({ type: 'init', mode: 'custom-city', localBase: '', remoteUrl: '', origin: { lat: 0, lon: 0 } });


const shadowCanvas = document.createElement('canvas'); shadowCanvas.width = shadowCanvas.height = 128;
const shadowCtx = shadowCanvas.getContext('2d')!;
const shadowGradient = shadowCtx.createRadialGradient(64, 64, 8, 64, 64, 62);
shadowGradient.addColorStop(0, 'rgba(27,19,12,.42)'); shadowGradient.addColorStop(.5, 'rgba(27,19,12,.2)'); shadowGradient.addColorStop(1, 'rgba(27,19,12,0)');
shadowCtx.fillStyle = shadowGradient; shadowCtx.fillRect(0, 0, 128, 128);
const contactShadow = new THREE.Mesh(new THREE.PlaneGeometry(5.4, 4.2), new THREE.MeshBasicMaterial({ map: new THREE.CanvasTexture(shadowCanvas), transparent: true, depthWrite: false }));
contactShadow.rotation.x = -Math.PI / 2; contactShadow.position.y = .025; contactShadow.renderOrder = 2; scene.add(contactShadow);
const jeep = new THREE.Group();
scene.add(jeep);
const body = new THREE.Group();
jeep.add(body);
const paint = new THREE.MeshStandardMaterial({ color: '#79745c', roughness: 0.82, metalness: 0.03 });
const darkPaint = new THREE.MeshStandardMaterial({ color: '#252729', roughness: 0.72, metalness: 0.14 });
const rubber = new THREE.MeshStandardMaterial({ color: '#171818', roughness: 0.96 });
const glass = new THREE.MeshStandardMaterial({ color: '#8babb6', roughness: 0.13, metalness: 0.12, transparent: true, opacity: 0.42, side: THREE.DoubleSide });
const chrome = new THREE.MeshStandardMaterial({ color: '#a8a398', roughness: 0.26, metalness: 0.75 });
const lamp = new THREE.MeshStandardMaterial({ color: '#fff0ca', emissive: '#eabf79', emissiveIntensity: 0.7, roughness: 0.28 });
const flakeCanvas = document.createElement('canvas'); flakeCanvas.width = flakeCanvas.height = 128;
const flakeContext = flakeCanvas.getContext('2d')!;
flakeContext.fillStyle = 'rgb(128,128,255)'; flakeContext.fillRect(0, 0, 128, 128);
let flakeSeed = 51731;
for (let i = 0; i < 1100; i++) {
  flakeSeed = (flakeSeed * 1664525 + 1013904223) >>> 0; const x = flakeSeed / 4294967296 * 128;
  flakeSeed = (flakeSeed * 1664525 + 1013904223) >>> 0; const y = flakeSeed / 4294967296 * 128;
  flakeContext.fillStyle = i % 2 ? 'rgb(168,104,250)' : 'rgb(91,151,250)';
  flakeContext.fillRect(x, y, 1, 1);
}
const vehicleFlakeNormal = new THREE.CanvasTexture(flakeCanvas);
vehicleFlakeNormal.wrapS = vehicleFlakeNormal.wrapT = THREE.RepeatWrapping;
vehicleFlakeNormal.colorSpace = THREE.NoColorSpace;
function upgradeVehiclePaint(model: THREE.Object3D) {
  model.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const sources = Array.isArray(object.material) ? object.material : [object.material];
    const upgraded = sources.map(source => {
      const label = (object.name + ' ' + source.name).toLowerCase();
      if (!(source instanceof THREE.MeshStandardMaterial) || !/body|paint|hood|door|fender|exterior|shell/.test(label)) return source;
      const paint = new THREE.MeshPhysicalMaterial().copy(source);
      paint.clearcoat = 0.62;
      paint.clearcoatRoughness = 0.18;
      paint.clearcoatNormalMap = vehicleFlakeNormal;
      paint.clearcoatNormalScale.set(0.18, 0.18);
      paint.envMap = dynamicReflectionTarget?.texture ?? null;
      paint.envMapIntensity = 0.72;
      return paint;
    });
    object.material = Array.isArray(object.material) ? upgraded : upgraded[0];
  });
}
function applyLeafTranslucency(model: THREE.Object3D) {
  model.traverse(object => {
    if (!(object instanceof THREE.Mesh)) return;
    const sources = Array.isArray(object.material) ? object.material : [object.material];
    const foliage = /leaf|foliage|canopy|crown|frond/i.test(object.name + ' ' + sources.map(m => m.name).join(' '));
    if (!foliage) return;
    object.material = sources.map(source => {
      if (!(source instanceof THREE.MeshStandardMaterial)) return source;
      const leaf = new THREE.MeshPhysicalMaterial().copy(source);
      leaf.side = THREE.DoubleSide; leaf.transmission = 0.18; leaf.thickness = 0.12; leaf.ior = 1.25;
      return leaf;
    });
    if (!Array.isArray(object.material)) object.material = object.material[0];
  });
}
function box(parent: THREE.Object3D, name: string, size: [number, number, number], pos: [number, number, number], material: THREE.Material) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
  mesh.name = name; mesh.position.set(...pos); mesh.castShadow = true; mesh.receiveShadow = true; parent.add(mesh);
  return mesh;
}
box(body, 'ladder-frame chassis', [1.8, 0.22, 3.2], [0, 0.63, 0], darkPaint);
box(body, 'desert jeep body', [1.92, 0.55, 3.45], [0, 1.08, 0], paint);
box(body, 'flat hood', [1.83, 0.2, 1.25], [0, 1.42, -1.25], paint);
box(body, 'front grille', [0.7, 0.42, 0.08], [0, 1.18, -1.76], darkPaint);
box(body, 'front bumper', [2.15, 0.16, 0.2], [0, 0.77, -1.84], chrome);
box(body, 'rear bumper', [2.05, 0.15, 0.18], [0, 0.76, 1.79], darkPaint);
box(body, 'left side step', [0.12, 0.11, 1.7], [-1.03, 0.68, 0.02], chrome);
box(body, 'right side step', [0.12, 0.11, 1.7], [1.03, 0.68, 0.02], chrome);
box(body, 'left door skin', [0.07, 0.46, 1.25], [-0.96, 1.12, 0.02], paint);
box(body, 'right door skin', [0.07, 0.46, 1.25], [0.96, 1.12, 0.02], paint);
for (let i = 0; i < 7; i++) box(body, 'grille bar', [0.08, 0.035, 0.04], [-0.25 + i * .083, 1.18, -1.82], chrome);
const archMaterial = new THREE.MeshStandardMaterial({ color: '#373832', roughness: .94 });
for (const x of [-1.02, 1.02]) for (const z of [-1.15, 1.15]) {
  const arch = new THREE.Mesh(new THREE.TorusGeometry(.57, .075, 8, 24, Math.PI), archMaterial);
  arch.rotation.y = Math.PI / 2; arch.position.set(x * .98, .54, z); arch.castShadow = true; body.add(arch);
}
for (const x of [-.72, .72]) {
  const tail = new THREE.Mesh(new THREE.BoxGeometry(.18, .2, .06), new THREE.MeshStandardMaterial({ color: '#8c3624', emissive: '#35130e' }));
  tail.position.set(x, 1.27, 1.76); body.add(tail);
}
box(body, 'dashboard', [1.68, 0.18, 0.25], [0, 1.45, -0.2], darkPaint);
box(body, 'windscreen', [1.72, 0.83, 0.035], [0, 1.91, -0.58], glass).rotation.x = -0.16;
for (const x of [-0.88, 0.88]) {
  box(body, 'windshield pillar', [0.07, 0.92, 0.08], [x, 1.91, -0.58], darkPaint).rotation.x = -0.16;
  box(body, 'roll cage rear post', [0.08, 1.12, 0.08], [x, 1.78, 1.05], darkPaint).rotation.x = -0.08;
  box(body, 'roll cage roof rail', [0.08, 0.08, 1.65], [x, 2.34, 0.25], darkPaint);
  box(body, 'seat back', [0.66, 0.62, 0.16], [x * 0.43, 1.46, 0.47], darkPaint);
  box(body, 'seat cushion', [0.68, 0.14, 0.58], [x * 0.43, 1.2, 0.2], darkPaint);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.16, 16, 12), lamp);
  head.position.set(x * 0.8, 1.33, -1.81); body.add(head);
}
box(body, 'roll cage crossbar', [1.75, 0.08, 0.08], [0, 2.34, 1.05], darkPaint);
box(body, 'spare tyre', [0.78, 0.2, 0.78], [0, 1.35, 1.85], rubber).rotation.x = Math.PI / 2;
const wheels: { pivot: THREE.Group; spin: THREE.Group; tire: THREE.Mesh; front: boolean; x: number; z: number; baseY: number; travel: number; travelVelocity: number }[] = [];
const animatedModelWheels: { object: THREE.Object3D; baseRotation: number; basePosition: THREE.Vector3; index: number; radius: number; spin: number; scaleY: number; suspensionPivot: boolean }[] = [];
const animatedModelSteering: { object: THREE.Object3D; baseRotation: number }[] = [];
let riverFlowTexture: THREE.CanvasTexture | undefined;
let waterNormalTexture: THREE.CanvasTexture | undefined;
let riverSurfaceGeometry: THREE.BufferGeometry | undefined;
let oceanSurfaceGeometry: THREE.BufferGeometry | undefined;
let riverSurfaceMesh: THREE.Mesh | undefined;
let oceanSurfaceMesh: THREE.Mesh | undefined;
let riverRippleAccumulator = 0;
let dynamicReflectionTarget: THREE.WebGLCubeRenderTarget | undefined;
let dynamicReflectionCamera: THREE.CubeCamera | undefined;
let reflectionFrame = 0;
const lastReflectionPosition = new THREE.Vector3(Number.POSITIVE_INFINITY, 0, 0);
let chassisVerticalVelocity = 0, bodyPitchVelocity = 0, bodyRollVelocity = 0;
type VehicleId = 'offroad-4x4' | 'dune-buggy' | 'pickup-truck' | 'armoured-scrap-truck' | 'military-utility-vehicle';
type VehicleSpec = { id: VehicleId; label: string; file: string; length: number; acceleration: number; maxSpeed: number; reverseSpeed: number; steering: number; suspensionSpring: number; suspensionDamping: number; suspensionTravel: number };
const vehicleSpecs: VehicleSpec[] = [
  { id: 'offroad-4x4', label: 'RIGGED OFF-ROAD 4×4', file: 'offroad-4x4-rigged.glb', length: 4.2, acceleration: 4.6, maxSpeed: 29, reverseSpeed: 5.5, steering: 1, suspensionSpring: 46, suspensionDamping: 9.5, suspensionTravel: .44 },
  { id: 'dune-buggy', label: 'DUNE BUGGY', file: 'dune-buggy-rigged.glb', length: 3.8, acceleration: 6.6, maxSpeed: 32, reverseSpeed: 6, steering: 1.15, suspensionSpring: 34, suspensionDamping: 7.5, suspensionTravel: .62 },
  { id: 'pickup-truck', label: 'CREW CAB PICKUP', file: 'crew-cab-pickup.glb', length: 5.3, acceleration: 3.8, maxSpeed: 26, reverseSpeed: 4.8, steering: .78, suspensionSpring: 50, suspensionDamping: 11.5, suspensionTravel: .38 },
  { id: 'armoured-scrap-truck', label: 'ARMOURED SCRAP TRUCK', file: 'armoured-scrap-truck.glb', length: 6.65, acceleration: 2.8, maxSpeed: 22, reverseSpeed: 4.5, steering: .62, suspensionSpring: 58, suspensionDamping: 14.5, suspensionTravel: .30 },
  { id: 'military-utility-vehicle', label: 'MILITARY UTILITY 4×4', file: 'military-utility-vehicle.glb', length: 5.42, acceleration: 3.5, maxSpeed: 26, reverseSpeed: 5, steering: .8, suspensionSpring: 48, suspensionDamping: 11, suspensionTravel: .42 }
];
function vehicleWheelCode(name: string): 'fl' | 'fr' | 'rl' | 'rr' | undefined {
  const compact = name.toLowerCase().replace(/[^a-z0-9]/g, '');
  const front = /front/.test(compact), rear = /rear|back/.test(compact);
  const left = /left/.test(compact), right = /right/.test(compact);
  if (front && left) return 'fl';
  if (front && right) return 'fr';
  if (rear && left) return 'rl';
  if (rear && right) return 'rr';
  const short = compact.match(/(?:wheel|tyre|tire)\d*(fl|fr|rl|rr|lf|rf|lr)\d*/);
  if (!short) return undefined;
  return ({ fl: 'fl', fr: 'fr', rl: 'rl', rr: 'rr', lf: 'fl', rf: 'fr', lr: 'rl' } as const)[short[1] as 'fl' | 'fr' | 'rl' | 'rr' | 'lf' | 'rf' | 'lr'];
}
type VehicleModelAsset = { prototype: THREE.Object3D; size: THREE.Vector3; center: THREE.Vector3; minY: number; wheelNames: string[]; steerNames: string[] };
const vehicleModelAssets = new Map<VehicleId, VehicleModelAsset>();
const settledVehicleIds = new Set<VehicleId>();
let requestedVehicleId: VehicleId = 'offroad-4x4';
let currentVehicleNode: THREE.Object3D | undefined;
let activeVehicleSpec = vehicleSpecs[0];
let vehicleHalfWidth = .98, vehicleHalfLength = 1.65;
let vehicleWheelRadius = .48;
for (const z of [-1.16, 1.16]) for (const x of [-.84, .84]) {
  const pivot = new THREE.Group(); pivot.position.set(x, 0.54, z); body.add(pivot);
  const spin = new THREE.Group(); pivot.add(spin);
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.42, 0.30, 28), rubber);
  tire.rotation.z = Math.PI / 2; tire.castShadow = true; spin.add(tire);
  const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.205, 0.205, 0.32, 18), chrome);
  hub.rotation.z = Math.PI / 2; spin.add(hub);
  const tread = new THREE.MeshStandardMaterial({ color: '#20211f', roughness: .98 });
  for (let i = 0; i < 20; i++) {
    const a = i / 20 * Math.PI * 2, lug = new THREE.Mesh(new THREE.BoxGeometry(.30, .065, .11), tread);
    lug.position.set(0, .472 * Math.cos(a), .472 * Math.sin(a)); lug.rotation.x = a; spin.add(lug);
  }
  wheels.push({ pivot, spin, tire, front: z < 0, x, z, baseY: 0.54, travel: 0, travelVelocity: 0 });
}
const blockoutParts = [...body.children];
blockoutParts.forEach(part => part.traverse(object => object.layers.set(0)));
let fallbackVariantNode: THREE.Group | undefined;

function activateFallbackVehicle(spec: VehicleSpec) {
  if (currentVehicleNode) {
    body.remove(currentVehicleNode);
    currentVehicleNode = undefined;
  }
  if (fallbackVariantNode) body.remove(fallbackVariantNode);
  blockoutParts.forEach(part => { part.visible = true; });
  const variant = new THREE.Group();
  variant.name = 'selectable fallback ' + spec.id;
  const paint = new THREE.MeshStandardMaterial({ color: spec.id === 'dune-buggy' ? '#c36a28' : spec.id === 'pickup-truck' ? '#52605a' : spec.id === 'armoured-scrap-truck' ? '#51483b' : spec.id === 'military-utility-vehicle' ? '#59604a' : '#65734d', roughness: .72, metalness: .08 });
  const trim = new THREE.MeshStandardMaterial({ color: '#202321', roughness: .82, metalness: .18 });
  const addBox = (name: string, size: [number, number, number], position: [number, number, number], material: THREE.Material) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(...size), material);
    mesh.name = name; mesh.position.set(...position); mesh.castShadow = true; mesh.receiveShadow = true; variant.add(mesh);
  };
  if (spec.id === 'dune-buggy') {
    blockoutParts.forEach(part => { if (/door skin|windscreen/i.test(part.name)) part.visible = false; });
    for (const x of [-.85, .85]) {
      addBox('buggy roll cage side', [.075, .85, .075], [x, 1.92, .28], trim);
      addBox('buggy roll cage roof rail', [.075, .075, 1.72], [x, 2.34, .28], trim);
    }
    addBox('buggy rear crossbar', [1.77, .075, .075], [0, 2.34, 1.08], trim);
  } else if (spec.id === 'pickup-truck') {
    addBox('pickup cargo bed', [1.62, .38, 1.48], [0, 1.43, .91], paint);
    addBox('pickup bed floor', [1.42, .07, 1.26], [0, 1.63, .91], trim);
    for (const x of [-.77, .77]) addBox('pickup bed side', [.09, .32, 1.38], [x, 1.72, .91], paint);
    addBox('pickup tailgate', [1.55, .33, .09], [0, 1.7, 1.62], paint);
  } else if (spec.id === 'armoured-scrap-truck') {
    addBox('armoured upper cabin', [1.74, .62, 1.65], [0, 1.75, -.45], paint);
    addBox('armoured roof plate', [1.95, .14, 1.88], [0, 2.13, -.4], trim);
    addBox('armoured cargo shell', [1.9, .78, 1.55], [0, 1.58, .96], paint);
    addBox('armoured front bumper', [2.18, .19, .22], [0, .8, -1.9], trim);
  } else if (spec.id === 'military-utility-vehicle') {
    addBox('utility canvas roof', [1.88, .16, 2.2], [0, 2.08, .05], paint);
    for (const x of [-.88, .88]) addBox('utility roof support', [.07, .78, .07], [x, 1.69, .12], trim);
    addBox('utility rear cargo box', [1.62, .44, 1.12], [0, 1.43, .96], paint);
    addBox('utility front bumper', [2.12, .17, .2], [0, .78, -1.84], trim);
  } else {
    addBox('trail 4x4 roof panel', [1.84, .1, 1.66], [0, 2.3, .15], trim);
  }
  body.add(variant);
  variant.traverse(object => object.layers.set(0));
  blockoutParts.forEach(part => part.traverse(object => object.layers.set(0)));
  fallbackVariantNode = variant;
  activeVehicleSpec = spec;
  requestedVehicleId = spec.id;
  vehicleHalfWidth = spec.id === 'armoured-scrap-truck' ? 1.25 : spec.id === 'pickup-truck' ? 1.08 : .98;
  vehicleHalfLength = spec.length * .5;
  vehicleWheelRadius = .48;
  vehicleSelect.value = spec.id;
  vehicleLoadState.textContent = 'MODEL UNAVAILABLE · ' + spec.label;
  velocity = 0; steering = 0; chassisVerticalVelocity = 0; bodyPitchVelocity = 0; bodyRollVelocity = 0;
  return true;
}

function activateVehicle(id: VehicleId) {
  requestedVehicleId = id;
  const spec = vehicleSpecs.find(item => item.id === id)!;
  const asset = vehicleModelAssets.get(id);
  if (!asset) {
    vehicleLoadState.textContent = 'LOADING ' + spec.label;
    return false;
  }
  if (fallbackVariantNode) {
    body.remove(fallbackVariantNode);
    fallbackVariantNode = undefined;
  }
  const { prototype, size, center, minY } = asset;
  const model = prototype.clone(true);
  try { upgradeVehiclePaint(model); }
  catch (error) { console.warn('Vehicle paint enhancement skipped; keeping the downloaded GLB material.', error); }
  const horizontalLength = Math.max(size.x, size.z);
  const scale = spec.length / Math.max(.1, horizontalLength);
  model.scale.setScalar(scale);
  model.position.set(-center.x * scale, -minY * scale, -center.z * scale);
  model.rotation.y = Math.PI;
  model.updateMatrixWorld(true);
  model.traverse(object => object.layers.set(0));
  if (currentVehicleNode) body.remove(currentVehicleNode);
  blockoutParts.forEach(part => { part.visible = false; });
  body.add(model);
  body.updateMatrixWorld(true);
  currentVehicleNode = model;
  activeVehicleSpec = spec;
  vehicleHalfWidth = Math.max(.9, size.x * scale * .5);
  vehicleHalfLength = Math.max(1.6, size.z * scale * .5);
  vehicleWheelRadius = animatedModelWheels.length ? animatedModelWheels.reduce((sum, wheel) => sum + wheel.radius, 0) / animatedModelWheels.length : .48;
  animatedModelWheels.length = 0;
  animatedModelSteering.length = 0;
  const pivotPositions = new Map<string, THREE.Vector3>();
  const wheelCandidates = new Map<string, THREE.Object3D[]>();
  model.traverse(object => {
    const name = object.name.toLowerCase(), code = vehicleWheelCode(name);
    if (code) { const list = wheelCandidates.get(code) || []; list.push(object); wheelCandidates.set(code, list); }
    const steer = name.match(/steer[_\s-]*(fl|fr)/i);
    if (steer) animatedModelSteering.push({ object, baseRotation: object.rotation.y });
  });
  const order = ['fl', 'fr', 'rl', 'rr'];
  for (const code of order) {
    const candidates = wheelCandidates.get(code) || [];
    if (!candidates.length) continue;
    const bounded = candidates.map(candidate => {
      const bounds = new THREE.Box3().setFromObject(candidate), size = bounds.getSize(new THREE.Vector3());
      return { candidate, bounds, size, maxSize: Math.max(size.x, size.y, size.z) };
    }).filter(item => item.candidate !== model && item.maxSize >= .35 && item.maxSize < 1.8);
    // Keep independent wheel nodes, including extra rear axles; skip nested duplicates.
    const roots = bounded.filter(item => {
      let parent = item.candidate.parent;
      while (parent && parent !== model) {
        if (bounded.some(other => other.candidate === parent)) return false;
        parent = parent.parent;
      }
      return true;
    });
    const wheelNodes = roots.length ? roots : bounded.sort((a, b) =>
      Number(!(a.candidate instanceof THREE.Mesh)) - Number(!(b.candidate instanceof THREE.Mesh)) ||
      Math.abs(a.maxSize - 1) - Math.abs(b.maxSize - 1)
    ).slice(0, 1);
    for (const item of wheelNodes) {
      const object = item.candidate, wheelSize = item.bounds.getSize(new THREE.Vector3());
      const point = item.bounds.getCenter(new THREE.Vector3());
      body.worldToLocal(point);
      const index = point.z < 0 ? (point.x < 0 ? 0 : 1) : (point.x < 0 ? 2 : 3);
      if (!pivotPositions.has(order[index])) pivotPositions.set(order[index], point.clone());
      const wheelRadius = Math.max(.32, Math.min(.72, Math.max(wheelSize.y, wheelSize.z) * .5));
      const suspensionPivot = !(object instanceof THREE.Mesh);
      animatedModelWheels.push({ object, baseRotation: object.rotation.x, basePosition: object.position.clone(), index, radius: wheelRadius, spin: 0, scaleY: Math.max(.01, object.parent?.getWorldScale(new THREE.Vector3()).y ?? 1), suspensionPivot });
    }
  }
  order.forEach((key, index) => {
    const point = pivotPositions.get(key);
    if (!point || !wheels[index]) return;
    wheels[index].x = point.x; wheels[index].z = point.z; wheels[index].baseY = point.y;
    wheels[index].pivot.position.set(point.x, point.y, point.z);
    wheels[index].travel = 0; wheels[index].travelVelocity = 0;
  });
  if (animatedModelWheels.length) vehicleWheelRadius = animatedModelWheels.reduce((sum, wheel) => sum + wheel.radius, 0) / animatedModelWheels.length;
  vehicleSelect.value = id;
  if (animatedModelWheels.length < 4) {
    vehicleLoadState.textContent = 'RIG CHECK ' + animatedModelWheels.length + ' WHEELS';
    console.warn('Downloaded vehicle has fewer than four recognized wheel nodes', id, animatedModelWheels.map(w => w.object.name));
  } else {
    vehicleLoadState.textContent = animatedModelWheels.length + ' WHEELS ANIMATED';
    console.info('Active 3D vehicle:', spec.label, animatedModelWheels.map(w => w.object.name));
  }
  velocity = 0; steering = 0;
  return true;
}
function activateDownloadedVehicleVisual(id: VehicleId) {
  const spec = vehicleSpecs.find(item => item.id === id);
  const asset = vehicleModelAssets.get(id);
  if (!spec || !asset) return false;
  try {
    if (currentVehicleNode) body.remove(currentVehicleNode);
    if (fallbackVariantNode) { body.remove(fallbackVariantNode); fallbackVariantNode = undefined; }
    blockoutParts.forEach(part => { part.visible = false; });
    animatedModelWheels.length = 0; animatedModelSteering.length = 0;
    const model = asset.prototype.clone(true);
    const horizontalLength = Math.max(asset.size.x, asset.size.z);
    const scale = spec.length / Math.max(.1, horizontalLength);
    model.scale.setScalar(scale);
    model.position.set(-asset.center.x * scale, -asset.minY * scale, -asset.center.z * scale);
    model.rotation.y = Math.PI;
    model.traverse(object => {
      object.layers.set(0);
      if (object instanceof THREE.Mesh) { object.visible = true; object.castShadow = true; object.receiveShadow = true; }
    });
    body.add(model); body.updateMatrixWorld(true);
    currentVehicleNode = model; activeVehicleSpec = spec; requestedVehicleId = id;
    vehicleHalfWidth = Math.max(.9, asset.size.x * scale * .5);
    vehicleHalfLength = Math.max(1.6, asset.size.z * scale * .5);
    vehicleWheelRadius = .48;
    vehicleSelect.value = id;
    vehicleLoadState.textContent = 'DOWNLOADED 3D MODEL · ' + spec.label;
    velocity = 0; steering = 0; chassisVerticalVelocity = 0; bodyPitchVelocity = 0; bodyRollVelocity = 0;
    return true;
  } catch (error) {
    console.error('Could not display downloaded vehicle model:', spec.label, error);
    vehicleLoadState.textContent = 'MODEL DISPLAY ERROR · ' + (error instanceof Error ? error.message : String(error)).slice(0, 24);
    return false;
  }
}
function selectVehicleSafely(id: VehicleId) {
  requestedVehicleId = id;
  try {
    if (!activateVehicle(id)) activateDownloadedVehicleVisual(id);
  } catch (error) {
    console.error('Vehicle rig setup failed; showing the downloaded model without rig animation:', id, error);
    activateDownloadedVehicleVisual(id);
  }
}
vehicleSelect.addEventListener('change', () => selectVehicleSafely(vehicleSelect.value as VehicleId));
document.addEventListener('keydown', event => {
  if (event.code === 'KeyV' && !event.repeat) {
    const index = vehicleSpecs.findIndex(spec => spec.id === requestedVehicleId);
    selectVehicleSafely(vehicleSpecs[(index + 1 + vehicleSpecs.length) % vehicleSpecs.length].id);
  }
});

const dustCanvas = document.createElement('canvas'); dustCanvas.width = dustCanvas.height = 64;
const dustCtx = dustCanvas.getContext('2d')!;
const dustFade = dustCtx.createRadialGradient(32, 32, 2, 32, 32, 31);
dustFade.addColorStop(0, 'rgba(255,255,255,.85)'); dustFade.addColorStop(.35, 'rgba(255,255,255,.42)'); dustFade.addColorStop(1, 'rgba(255,255,255,0)');
dustCtx.fillStyle = dustFade; dustCtx.fillRect(0, 0, 64, 64);
const dustTexture = new THREE.CanvasTexture(dustCanvas);
const dustMaterial = new THREE.PointsMaterial({ map: dustTexture, transparent: true, opacity: .68, depthWrite: false, size: 3.25, sizeAttenuation: true, vertexColors: true });
const dustCount = 360;
const dustPositions = new Float32Array(dustCount * 3);
const dustColors = new Float32Array(dustCount * 3);
const dustAge = new Float32Array(dustCount).fill(-1);
const dustVelocity: THREE.Vector3[] = Array.from({ length: dustCount }, () => new THREE.Vector3());
for (let i = 0; i < dustCount; i++) { dustPositions[i * 3 + 1] = -10000; dustColors.set([0.72, 0.52, 0.31], i * 3); }
const dustGeometry = new THREE.BufferGeometry();
dustGeometry.setAttribute('position', new THREE.BufferAttribute(dustPositions, 3).setUsage(THREE.DynamicDrawUsage));
dustGeometry.setAttribute('color', new THREE.BufferAttribute(dustColors, 3).setUsage(THREE.DynamicDrawUsage));
const dust = new THREE.Points(dustGeometry, dustMaterial); dust.frustumCulled = false; scene.add(dust);
const splashCount = 160;
const splashPositions = new Float32Array(splashCount * 3);
const splashColors = new Float32Array(splashCount * 3);
const splashAge = new Float32Array(splashCount).fill(-1);
const splashVelocity: THREE.Vector3[] = Array.from({ length: splashCount }, () => new THREE.Vector3());
for (let i = 0; i < splashCount; i++) { splashPositions[i * 3 + 1] = -10000; splashColors.set([.62, .82, .9], i * 3); }
const splashGeometry = new THREE.BufferGeometry();
splashGeometry.setAttribute('position', new THREE.BufferAttribute(splashPositions, 3).setUsage(THREE.DynamicDrawUsage));
splashGeometry.setAttribute('color', new THREE.BufferAttribute(splashColors, 3).setUsage(THREE.DynamicDrawUsage));
const splashMaterial = new THREE.PointsMaterial({ map: dustTexture, transparent: true, opacity: .88, depthWrite: false, size: 1.05, sizeAttenuation: true, vertexColors: true });
const splashes = new THREE.Points(splashGeometry, splashMaterial); splashes.frustumCulled = false; scene.add(splashes);
let nextSplashParticle = 0;
const riverRippleEvents: { x: number; z: number; born: number; strength: number }[] = [];
let nextDustParticle = 0;
let yaw = 0, velocity = 0, steering = 0, spawnX = 0, spawnZ = 650, impactKick = 0, impactCooldown = 0, cameraStyle: 'chase' | 'hood' | 'side' | 'overhead' = 'chase';
const keys = new Set<string>();
let audioContext: AudioContext | undefined, engineOsc: OscillatorNode | undefined, engineWhine: OscillatorNode | undefined, engineGain: GainNode | undefined;
function playImpactAudio(strength: number) {
  if (!audioContext || strength < .04) return;
  const now = audioContext.currentTime, osc = audioContext.createOscillator(), gain = audioContext.createGain();
  osc.type = 'triangle'; osc.frequency.setValueAtTime(150 + strength * 80, now); osc.frequency.exponentialRampToValueAtTime(38, now + .18);
  gain.gain.setValueAtTime(.0001, now); gain.gain.exponentialRampToValueAtTime(.10 * strength, now + .008); gain.gain.exponentialRampToValueAtTime(.0001, now + .22);
  osc.connect(gain); gain.connect(audioContext.destination); osc.start(now); osc.stop(now + .23);
}
function startEngineAudio() {
  if (audioContext) { void audioContext.resume(); return; }
  audioContext = new AudioContext();
  engineGain = audioContext.createGain(); engineGain.gain.value = .025;
  const filter = audioContext.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 420;
  engineOsc = audioContext.createOscillator(); engineOsc.type = 'sawtooth'; engineOsc.frequency.value = 48;
  engineWhine = audioContext.createOscillator(); engineWhine.type = 'sine'; engineWhine.frequency.value = 90;
  const whineGain = audioContext.createGain(); whineGain.gain.value = .14;
  engineOsc.connect(filter); engineWhine.connect(whineGain); whineGain.connect(filter); filter.connect(engineGain); engineGain.connect(audioContext.destination);
  engineOsc.start(); engineWhine.start();
}

const clock = new THREE.Clock();
let physicsAccumulator = 0, distanceDrivenKm = 0;
let renderer: THREE.WebGLRenderer | WebGPURenderer;
let postProcessing: PostProcessing | undefined;
let canvas = document.querySelector<HTMLCanvasElement>('#view')!;
const cameraGoal = new THREE.Vector3();
const cameraLook = new THREE.Vector3();
const lastCamera = new THREE.Vector3();
document.addEventListener('keydown', event => {
  keys.add(event.code);
  if (event.code.startsWith('Arrow') || event.code === 'Space') event.preventDefault();
  if (event.code === 'KeyW' || event.code === 'KeyS' || event.code === 'ArrowUp' || event.code === 'ArrowDown') startEngineAudio();
  if (!event.repeat && ['Digit1', 'Digit2', 'Digit3', 'Digit4'].includes(event.code)) {
    cameraStyle = ({ Digit1: 'chase', Digit2: 'hood', Digit3: 'side', Digit4: 'overhead' } as const)[event.code as 'Digit1' | 'Digit2' | 'Digit3' | 'Digit4'];
    cameraMode.textContent = cameraStyle.toUpperCase() + ' CAMERA · C TO CYCLE';
  }
  if (event.code === 'KeyC' && !event.repeat) {
    const modes = ['chase', 'hood', 'side', 'overhead'] as const;
    cameraStyle = modes[(modes.indexOf(cameraStyle) + 1) % modes.length];
    cameraMode.textContent = cameraStyle.toUpperCase() + ' CAMERA · 1–4';
  }
  if (event.code === 'KeyR') { jeep.position.set(spawnX, terrainHeight(spawnX, spawnZ) ?? jeep.position.y, spawnZ); yaw = 0; velocity = 0; steering = 0; chassisVerticalVelocity = 0; bodyPitchVelocity = 0; bodyRollVelocity = 0; body.rotation.set(0, 0, 0); wheels.forEach(wheel => { wheel.travel = 0; wheel.travelVelocity = 0; wheel.pivot.position.y = wheel.baseY; }); }
});
document.addEventListener('keyup', event => keys.delete(event.code));
window.addEventListener('blur', () => keys.clear());

function stripStaticWheelPatches(mesh: THREE.Mesh, wheelCenters: THREE.Vector3[]) {
  const geometry = mesh.geometry, position = geometry.getAttribute('position'), source = geometry.index;
  if (!position || position.count < 3) return 0;
  const count = source ? source.count : position.count, kept: number[] = [];
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), center = new THREE.Vector3();
  let removed = 0;
  for (let i = 0; i + 2 < count; i += 3) {
    const ia = source ? source.getX(i) : i, ib = source ? source.getX(i + 1) : i + 1, ic = source ? source.getX(i + 2) : i + 2;
    a.fromBufferAttribute(position, ia).applyMatrix4(mesh.matrixWorld);
    b.fromBufferAttribute(position, ib).applyMatrix4(mesh.matrixWorld);
    c.fromBufferAttribute(position, ic).applyMatrix4(mesh.matrixWorld);
    center.copy(a).add(b).add(c).multiplyScalar(1 / 3);
    const tirePatch = wheelCenters.some(w => Math.hypot(center.x - w.x, center.z - w.z) < .56 && Math.abs(center.y - w.y) < .61);
    if (tirePatch) { removed++; continue; }
    kept.push(ia, ib, ic);
  }
  if (removed) { geometry.setIndex(kept); geometry.computeVertexNormals(); geometry.computeBoundingSphere(); }
  return removed;
}
function wheelWorldPosition(wheel: typeof wheels[number]) {
  const c = Math.cos(yaw), s = Math.sin(yaw);
  return { x: jeep.position.x + wheel.x * c + wheel.z * s, z: jeep.position.z - wheel.x * s + wheel.z * c };
}
async function run() {
  if (new URLSearchParams(location.search).get('renderer') === 'webgpu') {
    try {
      const gpu = new WebGPURenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
      await gpu.init();
      renderer = gpu;
      mode.textContent = 'WEBGPU TEST';
    } catch (gpuError) {
      console.warn('WebGPU initialization failed; replacing the canvas before WebGL2 fallback.', gpuError);
      const fallbackCanvas = canvas.cloneNode(false) as HTMLCanvasElement;
      canvas.parentElement?.replaceChild(fallbackCanvas, canvas);
      canvas = fallbackCanvas;
      renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
      mode.textContent = 'WEBGL2 FALLBACK';
    }
  } else {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    mode.textContent = 'WEBGL2';
  }
  const gltfLoader = new GLTFLoader().setMeshoptDecoder(MeshoptDecoder);
  let ktx2Loader: KTX2Loader | undefined;
  if (renderer instanceof THREE.WebGLRenderer) {
    ktx2Loader = new KTX2Loader().setTranscoderPath('/assets/basis/').detectSupport(renderer);
    gltfLoader.setKTX2Loader(ktx2Loader);
    dynamicReflectionTarget = new THREE.WebGLCubeRenderTarget(128, { generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter });
    dynamicReflectionCamera = new THREE.CubeCamera(.1, 2200, dynamicReflectionTarget);
    scene.add(dynamicReflectionCamera);
  }
  const terrainKtxLoader = ktx2Loader ?? new KTX2Loader().setTranscoderPath('/assets/basis/');
  void loadSeabedSandMaps(terrainKtxLoader, renderer).catch(error => {
    console.error('CC0 Rippled Seabed Sand maps failed to load:', error);
    status.textContent = 'SEABED SAND MAP FAILED · CHECK NETWORK';
    status.classList.add('error');
  });
  addCityMainRoad();
  let sceneryAssetsStarted = false;
  const startSceneryAssets = () => {
    if (sceneryAssetsStarted) return;
    sceneryAssetsStarted = true;
    void new RGBELoader().loadAsync('https://dl.polyhaven.org/file/ph-assets/HDRIs/hdr/2k/kloppenheim_03_puresky_2k.hdr').then(environment => {
      environment.mapping = THREE.EquirectangularReflectionMapping;
      scene.environment = environment;
      scene.background = environment;
      scene.environmentIntensity = 0.42;
      scene.remove(sky);
      clouds.forEach(cloud => { cloud.visible = false; });
    }).catch(error => console.warn('CC0 partly cloudy afternoon HDRI unavailable; retaining the local afternoon sky:', error));
    void gltfLoader.loadAsync('/assets/cattail-shoreline-strip.glb').then(gltf => { cattailStripPrototype = gltf.scene; placeRiverCattails(); }).catch(error => console.warn('CC0 shoreline plants unavailable:', error));
    void gltfLoader.loadAsync('/assets/cattail-clump.glb').then(gltf => { cattailClumpPrototype = gltf.scene; placeRiverCattails(); }).catch(error => console.warn('CC0 cattail clumps unavailable:', error));
    void gltfLoader.loadAsync('/assets/savanna-acacia-tree.glb').then(gltf => { treePrototype = gltf.scene; placeMappedTrees(); placeSettlementPalms(); }).catch(error => console.warn('CC0 tree model unavailable; only exact OSM tree locations remain visible:', error));
    void gltfLoader.loadAsync('/assets/date-palm-tree.glb').then(gltf => { datePalmPrototype = gltf.scene; placeSettlementPalms(); }).catch(error => console.warn('CC0 date-palm model unavailable; mapped acacia trees remain:', error));
    void gltfLoader.loadAsync('/assets/indian-house.glb').then(gltf => { housePrototype = gltf.scene; buildCustomSettlement(); }).catch(error => console.warn('CC0 Indian house model unavailable:', error));
    void gltfLoader.loadAsync('/assets/desert-adobe-house.glb').then(gltf => { adobeHousePrototype = gltf.scene; buildCustomSettlement(); }).catch(error => console.warn('CC0 desert adobe house model unavailable:', error));
    void gltfLoader.loadAsync('/assets/indian-haveli-mansion.glb').then(gltf => { haveliPrototype = gltf.scene; buildCustomSettlement(); }).catch(error => console.warn('CC0 haveli model unavailable:', error));
    void gltfLoader.loadAsync('https://tevy.dev/models/apartment-block/v2/lod2.glb').then(gltf => { apartmentPrototype = gltf.scene; placeCityLandmarks(); }).catch(error => console.warn('CC0 apartment block model unavailable:', error));
    void gltfLoader.loadAsync('https://tevy.dev/models/castle-keep/v2/lod2.glb').then(gltf => { castleKeepPrototype = gltf.scene; placeCityLandmarks(); }).catch(error => console.warn('CC0 castle keep model unavailable:', error));
    void gltfLoader.loadAsync('/assets/maratha-hill-fort.glb').then(gltf => { hillFortPrototype = gltf.scene; placeCityForts(); }).catch(error => console.warn('CC0 hill fort model unavailable:', error));
    void gltfLoader.loadAsync('/assets/red-fort.glb').then(gltf => { redFortPrototype = gltf.scene; placeCityForts(); }).catch(error => console.warn('CC0 sandstone fort model unavailable:', error));
    void gltfLoader.loadAsync('/assets/stone-arch-bridge.glb').then(gltf => { bridgePrototype = gltf.scene; buildCityInfrastructure(); }).catch(error => console.warn('CC0 steel truss bridge unavailable; the raised road deck remains:', error));
    void gltfLoader.loadAsync('https://tevy.dev/models/guardrail-section/v1/lod2.glb').then(gltf => { guardrailPrototype = gltf.scene; buildGuardrails(); }).catch(error => console.warn('CC0 guardrail GLB unavailable:', error));
    void gltfLoader.loadAsync('https://tevy.dev/models/granite-boulder/v1/lod2.glb').then(gltf => { graniteBoulderPrototype = gltf.scene; placeLinkedLandscapeModels(); }).catch(error => console.warn('CC0 granite boulder GLB unavailable; retaining procedural river rocks:', error));
    void gltfLoader.loadAsync('https://tevy.dev/models/saguaro-cactus-giant/v1/lod2.glb').then(gltf => { saguaroPrototype = gltf.scene; placeLinkedLandscapeModels(); }).catch(error => console.warn('CC0 saguaro GLB unavailable; no cactus fallback is placed:', error));
    void gltfLoader.loadAsync('https://tevy.dev/models/red-sandstone-arch/v1/lod1.glb').then(gltf => { redSandstoneArchPrototype = gltf.scene; placeLinkedLandscapeModels(); }).catch(error => console.warn('CC0 sandstone arch GLB unavailable; no arch fallback is placed:', error));
    void gltfLoader.loadAsync('https://tevy.dev/models/red-sandstone-mesa/v1/lod1.glb').then(gltf => { redSandstoneMesaPrototype = gltf.scene; placeLinkedLandscapeModels(); }).catch(error => console.warn('CC0 sandstone mesa GLB unavailable; no mesa fallback is placed:', error));
    void gltfLoader.loadAsync('https://tevy.dev/models/horse-chestnut/v1/lod2.glb').then(gltf => { horseChestnutPrototype = gltf.scene; placeLinkedLandscapeModels(); }).catch(error => console.warn('CC0 horse chestnut GLB unavailable; existing desert trees remain:', error));
    void gltfLoader.loadAsync('https://mint.gg/free-3d-models/download/red-desert-mesa.glb').then(gltf => { mintRedMesaPrototype = gltf.scene; mintRedMesaPrototype.traverse(node => { if (node.name.toLowerCase().includes('plant')) node.visible = false; }); placeLinkedLandscapeModels(); }).catch(error => console.warn('CC0 Mint Red Desert Mesa unavailable; existing sandstone mesas remain:', error));
    void gltfLoader.loadAsync('https://mint.gg/free-3d-models/download/cactus-desert-landscape.glb').then(gltf => {
      cactusDesertPrototype = gltf.scene;
      cactusDesertPrototype.traverse(node => { const name = node.name.toLowerCase(); if (name.includes('terrain') || name === 'side') node.visible = false; });
      placeLinkedLandscapeModels();
    }).catch(error => console.warn('CC0 Mint cactus desert landscape unavailable; existing sparse cactus models remain:', error));
  };
  // Display only downloaded vehicle assets. Keep the old blockout hidden.
  blockoutParts.forEach(part => { part.visible = false; });
  vehicleLoadState.textContent = 'LOADING DOWNLOADED 3D VEHICLES';
  vehicleSpecs.forEach(spec => {
    void gltfLoader.loadAsync('/assets/' + spec.file).then(gltf => {
      const bounds = new THREE.Box3().setFromObject(gltf.scene);
      const wheelNames: string[] = [], steerNames: string[] = [];
      gltf.scene.traverse(object => {
        if (object instanceof THREE.Mesh) {
          object.castShadow = true; object.receiveShadow = true;
          if (object.geometry.attributes.uv && !object.geometry.attributes.uv2) object.geometry.setAttribute('uv2', object.geometry.attributes.uv.clone());
        }
        const name = object.name.toLowerCase();
        if (vehicleWheelCode(name)) wheelNames.push(object.name);
        if (/steer[_\s-]*(fl|fr)/i.test(name)) steerNames.push(object.name);
      });
      vehicleModelAssets.set(spec.id, { prototype: gltf.scene, size: bounds.getSize(new THREE.Vector3()), center: bounds.getCenter(new THREE.Vector3()), minY: bounds.min.y, wheelNames, steerNames });
      settledVehicleIds.add(spec.id);
      const option = vehicleSelect.querySelector<HTMLOptionElement>('option[value="' + spec.id + '"]');
      if (option) option.disabled = false;
      console.info('Preloaded playable vehicle:', spec.label, 'with', wheelNames.length, 'wheel pivots');
      if (requestedVehicleId === spec.id || !currentVehicleNode) {
        try { activateVehicle(spec.id); }
        catch (error) {
          console.error('Wheel-rig setup failed; displaying downloaded GLB without rig enhancement:', spec.label, error);
          activateDownloadedVehicleVisual(spec.id);
        }
      }
      if (!currentVehicleNode) vehicleLoadState.textContent = settledVehicleIds.size === vehicleSpecs.length ? 'NO VEHICLE MODEL LOADED' : 'LOADING DOWNLOADED MODEL ' + settledVehicleIds.size + '/' + vehicleSpecs.length;
      startSceneryAssets();
    }).catch(error => {
      const message = error instanceof Error ? error.message : String(error);
      console.error('Playable vehicle model failed to load:', spec.label, error);
      const option = vehicleSelect.querySelector<HTMLOptionElement>('option[value="' + spec.id + '"]');
      if (option) option.disabled = true;
      settledVehicleIds.add(spec.id);
      if (!currentVehicleNode) {
        const failed = settledVehicleIds.size === vehicleSpecs.length;
        vehicleLoadState.textContent = failed
          ? '3D MODEL LOAD FAILED · ' + message.slice(0, 26)
          : 'LOADING DOWNLOADED MODEL ' + settledVehicleIds.size + '/' + vehicleSpecs.length;
        if (failed) console.error('All downloaded vehicle GLBs failed to load. First error:', message);
      }
      startSceneryAssets();
    });
  });
  let adaptivePixelRatio = Math.min(devicePixelRatio, 1.0);
  let frameTimeAverage = 1 / 60, resolutionCheckTime = 0;
  renderer.setPixelRatio(adaptivePixelRatio);
  renderer.setSize(innerWidth, innerHeight);
  if (renderer instanceof WebGPURenderer) {
    try {
      const scenePass = pass(scene, camera);
      scenePass.setMRT(mrt({ output }));
      const rayPass = godrays(scenePass.getTextureNode('depth'), camera, sun);
      rayPass.raymarchSteps.value = 16;
      rayPass.density.value = 0.18;
      rayPass.maxDensity.value = 0.22;
      rayPass.distanceAttenuation.value = 1.6;
      const litScene = scenePass.getTextureNode('output').add(rayPass.getTextureNode());
      postProcessing = new PostProcessing(renderer);
      postProcessing.outputNode = litScene;
    } catch (error) {
      console.warn('WebGPU effects setup failed; rendering the scene without post-processing.', error);
      postProcessing = undefined;
      mode.textContent = 'WEBGPU · EFFECTS OFF';
    }
  }
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.04;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  function frame() {
    requestAnimationFrame(frame);
    const dt = Math.min(clock.getDelta(), 0.04);
    frameTimeAverage += (dt - frameTimeAverage) * 0.06;
    resolutionCheckTime += dt;
    if (resolutionCheckTime >= 1.25) {
      resolutionCheckTime = 0;
      const targetPixelRatio = Math.min(devicePixelRatio, frameTimeAverage > 1 / 40 ? .70 : frameTimeAverage > 1 / 48 ? .78 : frameTimeAverage > 1 / 55 ? .88 : 1);
      if (Math.abs(targetPixelRatio - adaptivePixelRatio) > .04) {
        adaptivePixelRatio = targetPixelRatio;
        renderer.setPixelRatio(adaptivePixelRatio);
        renderer.setSize(innerWidth, innerHeight, false);
      }
    }
    const requestedThrottle = (keys.has('KeyW') || keys.has('ArrowUp') ? 1 : 0) - (keys.has('KeyS') || keys.has('ArrowDown') ? 1 : 0);
    const throttle = terrainReady ? requestedThrottle : 0;
    if (requestedThrottle && !terrainReady) status.textContent = 'LOADING TERRAIN · HOLD POSITION';
    const handbrake = keys.has('Space');
    const steerInput = (keys.has('KeyA') || keys.has('ArrowLeft') ? 1 : 0) - (keys.has('KeyD') || keys.has('ArrowRight') ? 1 : 0);
    impactCooldown = Math.max(0, impactCooldown - dt);
    impactKick = THREE.MathUtils.damp(impactKick, 0, 5, dt);
    const fixedStep = 1 / 120;
    physicsAccumulator += dt;
    while (physicsAccumulator >= fixedStep) {
      if (throttle !== 0) velocity += throttle * (throttle > 0 || velocity < 0 ? activeVehicleSpec.acceleration : 9.5) * fixedStep;
      else velocity *= Math.exp(-(handbrake ? 5.5 : 1.0) * fixedStep);
      if (handbrake && throttle === 0) velocity *= Math.exp(-5 * fixedStep);
      velocity = THREE.MathUtils.clamp(velocity, -activeVehicleSpec.reverseSpeed, activeVehicleSpec.maxSpeed);
      const inRiver = Math.abs(jeep.position.z - riverCenterAt(jeep.position.x)) < riverHalfWidthAt(jeep.position.x);
      if (inRiver) velocity *= Math.exp(-.22 * fixedStep);
      steering = THREE.MathUtils.damp(steering, steerInput, 8, fixedStep);
      yaw += steering * activeVehicleSpec.steering * THREE.MathUtils.clamp(Math.abs(velocity) / 5, 0, 0.78) * Math.sign(velocity || 1) * fixedStep;
      const nextX = jeep.position.x - Math.sin(yaw) * velocity * fixedStep;
      const nextZ = jeep.position.z - Math.cos(yaw) * velocity * fixedStep;
      if (bridgeSurfaceHeight(nextX, nextZ) === undefined) { velocity *= .72; }
      else {
        const push = vehicleCollisionPush(nextX, nextZ, yaw);
        if (push) {
          const hitSpeed = Math.abs(velocity);
          jeep.position.x = nextX + push.x; jeep.position.z = nextZ + push.z;
          velocity = -Math.sign(velocity) * Math.max(.9, hitSpeed * .22);
          impactKick = Math.max(impactKick, Math.min(.34, hitSpeed * .013));
          if (impactCooldown <= 0) { playImpactAudio(Math.min(1, hitSpeed / 18)); impactCooldown = .28; }
        } else { jeep.position.x = nextX; jeep.position.z = nextZ; }
      }
      physicsAccumulator -= fixedStep;
    }
    jeep.rotation.set(0, yaw, 0);

    const groundHeights = wheels.map(wheel => {
      const p = wheelWorldPosition(wheel);
      return bridgeSurfaceHeight(p.x, p.z) ?? bridgeSurfaceHeight(jeep.position.x, jeep.position.z) ?? jeep.position.y;
    });    const ground = groundHeights.reduce((sum, height) => sum + height, 0) / groundHeights.length;

    const left = (groundHeights[0] + groundHeights[2]) * 0.5;
    const right = (groundHeights[1] + groundHeights[3]) * 0.5;
    const front = (groundHeights[0] + groundHeights[1]) * 0.5;
    const rear = (groundHeights[2] + groundHeights[3]) * 0.5;
    const hillRoll = Math.atan2(right - left, 1.68);
    const hillPitch = Math.atan2(front - rear, 2.32);
    const rollTarget = THREE.MathUtils.clamp(hillRoll + steering * Math.min(0.05, Math.abs(velocity) * .0014) + impactKick, -.42, .42);
    const pitchTarget = THREE.MathUtils.clamp(hillPitch + throttle * -.012 - impactKick * .16, -.34, .34);
    const rollSubsteps = Math.max(1, Math.min(5, Math.ceil(dt * 120))), angleStep = dt / rollSubsteps;
    for (let step = 0; step < rollSubsteps; step++) {
      bodyRollVelocity += ((rollTarget - body.rotation.z) * 30 - bodyRollVelocity * 8.4) * angleStep;
      bodyPitchVelocity += ((pitchTarget - body.rotation.x) * 27 - bodyPitchVelocity * 7.8) * angleStep;
      body.rotation.z = THREE.MathUtils.clamp(body.rotation.z + bodyRollVelocity * angleStep, -.45, .45);
      body.rotation.x = THREE.MathUtils.clamp(body.rotation.x + bodyPitchVelocity * angleStep, -.38, .38);
    }
    const suspensionSteps = Math.max(1, Math.min(5, Math.ceil(dt * 120)));
    const suspensionStep = dt / suspensionSteps;
    const travelLimit = activeVehicleSpec.suspensionTravel;
    for (let step = 0; step < suspensionSteps; step++) {
      let supportCount = 0, rideTargetSum = 0;
      for (let i = 0; i < wheels.length; i++) {
        const wheel = wheels[i], rotation = body.rotation;
        const horizontalOffset = new THREE.Vector3(wheel.x, 0, wheel.z).applyEuler(rotation).y;
        const verticalScale = Math.max(.78, new THREE.Vector3(0, 1, 0).applyEuler(rotation).y);
        const radius = animatedModelWheels.find(item => item.index === i)?.radius ?? vehicleWheelRadius;
        const requiredTravel = (groundHeights[i] + radius + .035 - jeep.position.y - horizontalOffset) / verticalScale - wheel.baseY;
        const inContactRange = requiredTravel >= -travelLimit && requiredTravel <= travelLimit;
        if (inContactRange) { supportCount++; rideTargetSum += groundHeights[i] + radius + .035 - (horizontalOffset + wheel.baseY * verticalScale); }
        const targetTravel = THREE.MathUtils.clamp(requiredTravel, -travelLimit, travelLimit);
        const spring = activeVehicleSpec.suspensionSpring * 2.6;
        const damper = activeVehicleSpec.suspensionDamping * 2.2;
        const springAcceleration = (targetTravel - wheel.travel) * spring - wheel.travelVelocity * damper;
        wheel.travelVelocity += springAcceleration * suspensionStep;
        wheel.travel = THREE.MathUtils.clamp(wheel.travel + wheel.travelVelocity * suspensionStep, -travelLimit, travelLimit);
        wheel.pivot.position.y = wheel.baseY + wheel.travel;
        wheel.pivot.rotation.y = wheel.front ? steering * 0.43 : 0;
        wheel.spin.rotation.x -= velocity * suspensionStep / 0.49;
      }
      const chassisAcceleration = supportCount
        ? (rideTargetSum / supportCount - jeep.position.y) * activeVehicleSpec.suspensionSpring - chassisVerticalVelocity * activeVehicleSpec.suspensionDamping
        : -9.81;
      chassisVerticalVelocity = THREE.MathUtils.clamp(chassisVerticalVelocity + chassisAcceleration * suspensionStep, -30, 22);
      jeep.position.y += chassisVerticalVelocity * suspensionStep;
    }
    for (const wheel of animatedModelWheels) {
      wheel.spin -= velocity * dt / wheel.radius;
      wheel.object.rotation.x = wheel.baseRotation + wheel.spin;
      const suspensionWheel = wheels[wheel.index];
      if (suspensionWheel && wheel.suspensionPivot) {
        // Keep the imported tire assembly close to its fender; the chassis still
        // reacts to full spring travel, while the visible tire mount is limited to 5 cm.
        const parentRotation = wheel.object.parent?.getWorldQuaternion(new THREE.Quaternion()) ?? new THREE.Quaternion();
        const localUp = new THREE.Vector3(0, 1, 0).applyQuaternion(parentRotation.invert()).normalize();
        const visibleTravel = THREE.MathUtils.clamp(suspensionWheel.travel, -.05, .05);
        wheel.object.position.copy(wheel.basePosition).addScaledVector(localUp, visibleTravel / wheel.scaleY);
      }
    }
    for (const steer of animatedModelSteering) steer.object.rotation.y = steer.baseRotation + steering * .42;
    if (riverFlowTexture) riverFlowTexture.offset.y = -(clock.elapsedTime * 3.1 % 1);
    if (waterNormalTexture) {
      waterNormalTexture.offset.y = -(clock.elapsedTime * .19 % 1);
      waterNormalTexture.offset.x = Math.sin(clock.elapsedTime * .13) * .035;
    }
    if (riverSurfaceGeometry) {
      riverRippleAccumulator += dt;
      if (riverRippleAccumulator >= 1 / 30) {
        riverRippleAccumulator = 0;
        for (const surface of [riverSurfaceGeometry, oceanSurfaceGeometry]) {
          if (!surface) continue;
          const position = surface.getAttribute('position') as THREE.BufferAttribute;
          const base = surface.userData.rippleBasePositions as Float32Array | undefined;
          if (base) for (let i = 0; i < position.count; i++) {
            const x = position.getX(i), z = position.getZ(i), phase = x * .013 + z * .019 - clock.elapsedTime * 3.0;
            let wheelRipple = 0;
            for (let eventIndex = riverRippleEvents.length - 1; eventIndex >= Math.max(0, riverRippleEvents.length - 8); eventIndex--) {
              const event = riverRippleEvents[eventIndex], age = clock.elapsedTime - event.born;
              if (age < 0 || age > 2.1) continue;
              const distance = Math.hypot(x - event.x, z - event.z);
              if (distance < 28) wheelRipple += Math.sin(distance * 1.45 - age * 8.4) * Math.exp(-distance * .055) * (1 - age / 2.1) * event.strength * .2;
            }
            position.setY(i, base[i * 3 + 1] + Math.sin(phase) * .11 + Math.sin(phase * 1.73 + z * .007) * .045 + wheelRipple);
          }
          position.needsUpdate = true; surface.computeVertexNormals();
        }
      }
    }
    let safeChassisY = -Infinity;
    wheels.forEach((wheel, i) => {
      const wheelCenterOffset = new THREE.Vector3(wheel.x, wheel.pivot.position.y, wheel.z).applyEuler(body.rotation).y;
      const rigged = animatedModelWheels.find(item => item.index === i);
      const contactRadius = rigged?.radius ?? vehicleWheelRadius;
      safeChassisY = Math.max(safeChassisY, groundHeights[i] + contactRadius + .025 - wheelCenterOffset);
    });
    if (!Number.isFinite(safeChassisY)) safeChassisY = ground;
    if (jeep.position.y < safeChassisY) {
      jeep.position.y = safeChassisY;
      if (chassisVerticalVelocity < 0) chassisVerticalVelocity = Math.max(0, -chassisVerticalVelocity * .16);
    }
    if (Math.abs(velocity) > 2) {
      wheels.forEach(wheel => {
        const p = wheelWorldPosition(wheel), previous = wheel.pivot.userData.lastRutPosition as THREE.Vector2 | undefined;
        if (!previous || previous.distanceTo(new THREE.Vector2(p.x, p.z)) > 0.75) {
          if (softGroundAt(p.x, p.z)) { pressRut(p.x, p.z); stampRut(p.x, p.z, yaw); }
          wheel.pivot.userData.lastRutPosition = new THREE.Vector2(p.x, p.z);
        }
      });

    }
    if (Math.abs(velocity) > 2 && Math.abs(throttle) > 0) {
      for (let n = 0; n < 6; n++) {
        const rear = wheels[2 + (n % 2)], p = wheelWorldPosition(rear);
        if (!softGroundAt(p.x, p.z)) continue;
        const i = nextDustParticle++ % dustCount;
        dustAge[i] = 0.02 + Math.random() * 0.2;
        dustPositions[i * 3] = p.x; dustPositions[i * 3 + 1] = (terrainHeight(p.x, p.z) ?? jeep.position.y) + 0.18; dustPositions[i * 3 + 2] = p.z;
        dustVelocity[i].set(-Math.sin(yaw) * -velocity * 0.12 + (Math.random() - 0.5) * 2.2, 0.7 + Math.random() * 1.45, -Math.cos(yaw) * -velocity * 0.12 + (Math.random() - 0.5) * 2.2);
      }
    }
    if (Math.abs(velocity) > 1.6) {
      for (const wheel of wheels) {
        const p = wheelWorldPosition(wheel);
        if (Math.abs(p.z - riverCenterAt(p.x)) > riverHalfWidthAt(p.x) - 1) continue;
        if (riverRippleEvents.length > 30) riverRippleEvents.shift();
        riverRippleEvents.push({ x: p.x, z: p.z, born: clock.elapsedTime, strength: THREE.MathUtils.clamp(Math.abs(velocity) / 14, .25, 1) });
        for (let burst = 0; burst < 2; burst++) {
          const i = nextSplashParticle++ % splashCount, surfaceY = riverSurfaceYAt(p.x, p.z);
          splashAge[i] = 0;
          splashPositions[i * 3] = p.x + (Math.random() - .5) * .24;
          splashPositions[i * 3 + 1] = surfaceY + .08;
          splashPositions[i * 3 + 2] = p.z + (Math.random() - .5) * .24;
          splashVelocity[i].set(-Math.sin(yaw) * -velocity * .12 + (Math.random() - .5) * 1.3, .7 + Math.random() * 1.25, -Math.cos(yaw) * -velocity * .12 + (Math.random() - .5) * 1.3);
        }
      }
    }
    while (riverRippleEvents.length && clock.elapsedTime - riverRippleEvents[0].born > 2.2) riverRippleEvents.shift();
    for (let i = 0; i < splashCount; i++) {
      if (splashAge[i] < 0) continue;
      splashAge[i] += dt;
      if (splashAge[i] > .72) { splashAge[i] = -1; splashPositions[i * 3 + 1] = -10000; continue; }
      const fade = 1 - splashAge[i] / .72, v = splashVelocity[i];
      splashPositions[i * 3] += v.x * dt; splashPositions[i * 3 + 1] += v.y * dt; splashPositions[i * 3 + 2] += v.z * dt;
      v.y -= 4.8 * dt;
      splashColors[i * 3] = .62 * fade; splashColors[i * 3 + 1] = .84 * fade; splashColors[i * 3 + 2] = .92 * fade;
    }
    (splashGeometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (splashGeometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;
    for (let i = 0; i < dustCount; i++) {
      if (dustAge[i] < 0) continue;
      dustAge[i] += dt;
      if (dustAge[i] > 1.6) { dustAge[i] = -1; dustPositions[i * 3 + 1] = -10000; continue; }
      const fade = 1 - dustAge[i] / 1.6, v = dustVelocity[i];
      dustPositions[i * 3] += v.x * dt; dustPositions[i * 3 + 1] += v.y * dt; dustPositions[i * 3 + 2] += v.z * dt;
      v.y -= 0.22 * dt;
      const sunlit = .78 + Math.max(0, sunVector.y) * .22;
      dustColors[i * 3] = 0.83 * fade * sunlit; dustColors[i * 3 + 1] = 0.63 * fade * sunlit; dustColors[i * 3 + 2] = 0.42 * fade * sunlit;
    }
    (dustGeometry.attributes.position as THREE.BufferAttribute).needsUpdate = true;
    (dustGeometry.attributes.color as THREE.BufferAttribute).needsUpdate = true;

    const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const cameraRight = new THREE.Vector3(-forward.z, 0, forward.x);
    cameraLook.copy(jeep.position).add(new THREE.Vector3(0, cameraStyle === 'hood' ? 1.85 : 1.15, 0));
    if (cameraStyle === 'chase') cameraGoal.copy(jeep.position).addScaledVector(forward, -6.6).addScaledVector(cameraRight, 2.5).add(new THREE.Vector3(0, 2.65, 0));
    else if (cameraStyle === 'hood') cameraGoal.copy(jeep.position).addScaledVector(forward, .55).add(new THREE.Vector3(0, 1.95, 0));
    else if (cameraStyle === 'side') cameraGoal.copy(jeep.position).addScaledVector(cameraRight, 7.5).add(new THREE.Vector3(0, 2.4, 0));
    else cameraGoal.copy(jeep.position).add(new THREE.Vector3(0, 13.5, .02));
    camera.up.set(0, cameraStyle === 'overhead' ? 0 : 1, cameraStyle === 'overhead' ? -1 : 0);
    camera.position.lerp(cameraGoal, 1 - Math.exp(-(cameraStyle === 'overhead' ? 2.7 : 5.8) * dt));
    camera.lookAt(cameraLook.clone().addScaledVector(forward, cameraStyle === 'hood' ? 18 : cameraStyle === 'overhead' ? 0 : 2.7));
    camera.position.lerp(lastCamera, 0); lastCamera.copy(camera.position);
    contactShadow.position.set(jeep.position.x, (groundHeights.reduce((a,b)=>a+b,0)/groundHeights.length) + .025, jeep.position.z);
    contactShadow.scale.setScalar(THREE.MathUtils.clamp(1.35 - Math.max(0, jeep.position.y - groundHeights.reduce((a,b)=>a+b,0)/groundHeights.length) * .12, .55, 1.35));
    clouds.forEach((cloud, i) => cloud.position.set(jeep.position.x + cloudOffsets[i].x, cloudOffsets[i].y + 680 + (i % 5) * 145, jeep.position.z + cloudOffsets[i].z));

    if (audioContext && engineOsc && engineWhine && engineGain) {
      const rpmNow = 850 + Math.abs(velocity) * 150 + (throttle ? 650 : 0);
      engineOsc.frequency.setTargetAtTime(34 + rpmNow / 58, audioContext.currentTime, .04);
      engineWhine.frequency.setTargetAtTime(65 + rpmNow / 13, audioContext.currentTime, .04);
      engineGain.gain.setTargetAtTime(.012 + Math.abs(throttle) * .045, audioContext.currentTime, .08);
    }
    distanceDrivenKm += Math.abs(velocity) * dt / 1000;
    tripReadout.textContent = distanceDrivenKm.toFixed(1) + ' km';
    const kmh = Math.round(Math.abs(velocity) * 3.6);
    speedReadout.textContent = String(kmh).padStart(3, '0');
    gearReadout.textContent = throttle < 0 && velocity < 0 ? 'R' : kmh < 2 ? 'N' : String(Math.min(4, Math.max(1, Math.ceil(kmh / 24))));
    const rpm = Math.round(850 + kmh * 58 + (throttle ? 500 : 0));
    rpmReadout.textContent = String(Math.min(6200, rpm));
    rpmBar.style.width = `${Math.min(100, rpm / 62)}%`;
    if (Math.abs(jeep.position.z - highwayBuildCenter) > 220) { buildExpressRoadSections(); }
    if (Math.abs(jeep.position.x - lastCamera.x) > 80 || Math.abs(jeep.position.z - lastCamera.z) > 80) {
      worker.postMessage({ type: 'camera', x: jeep.position.x, z: jeep.position.z });
    }
    if (postProcessing) {
      try { postProcessing.render(); }
      catch (error) {
        console.warn('WebGPU post-processing failed; disabling effects and continuing to render.', error);
        postProcessing = undefined;
        mode.textContent = renderer instanceof WebGPURenderer ? 'WEBGPU · EFFECTS OFF' : 'WEBGL2 FALLBACK';
        renderer.render(scene, camera);
      }
    } else renderer.render(scene, camera);
    if (dynamicReflectionCamera && renderer instanceof THREE.WebGLRenderer && Math.abs(velocity) > 5) {
      reflectionFrame++;
      if (reflectionFrame % 30 === 0 && jeep.position.distanceTo(lastReflectionPosition) > 3) {
        body.visible = false;
        const riverWasVisible = riverSurfaceMesh?.visible ?? false, oceanWasVisible = oceanSurfaceMesh?.visible ?? false;
        if (riverSurfaceMesh) riverSurfaceMesh.visible = false;
        if (oceanSurfaceMesh) oceanSurfaceMesh.visible = false;
        dynamicReflectionCamera.position.copy(jeep.position).add(new THREE.Vector3(0, 1.0, 0));
        dynamicReflectionCamera.update(renderer, scene);
        if (riverSurfaceMesh) riverSurfaceMesh.visible = riverWasVisible;
        if (oceanSurfaceMesh) oceanSurfaceMesh.visible = oceanWasVisible;
        body.visible = true;
        lastReflectionPosition.copy(jeep.position);
      }
    }
  }
  camera.position.set(0, 4, 8);
  camera.lookAt(0, 1, -5);
  frame();
  addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
  setInterval(() => worker.postMessage({ type: 'camera', x: jeep.position.x, z: jeep.position.z }), 350);
  setInterval(() => { drawLocalMap(minimap, 1800); if (!mapOverlay.hidden) drawLocalMap(largeMap, mapRange); }, 250);
}
void run().catch(showFatalError);
