import * as THREE from 'three';
import { WebGPURenderer } from 'three/webgpu';
import './style.css';

type TileMessage = { type: 'tile'; key: string; x: number; z: number; cols: number; rows: number; heights: ArrayBuffer; spacingX: number; spacingZ: number; originElevation: number };
type WorkerMessage = TileMessage | { type: 'remove'; keys: string[] } | { type: 'ready'; source: string; originElevation: number } | { type: 'error'; message: string };

const root = document.querySelector<HTMLDivElement>('#app')!;
root.innerHTML = `<canvas id="view"></canvas>
  <div class="hud top"><div class="brand"><span>RAJASTHAN · INDIA</span><b>THAR TRAIL</b><small>PHASE 01 · REAL TERRAIN</small></div><div id="status" class="status">CONNECTING TO COPERNICUS GLO-30…</div></div>
  <div class="hud bottom"><div class="location">JAISALMER FORT<div>26°54′46.6″ N · 70°54′45.0″ E</div></div><div class="help"><b>W A S D</b> move &nbsp; <b>SHIFT</b> fast &nbsp; <b>Q / E</b> altitude<br>Click view · mouse look · <b>R</b> return to start · <b>ESC</b> release</div><div id="renderMode" class="render-mode">STARTING RENDERER</div></div>`;

const status = document.querySelector<HTMLDivElement>('#status')!;
const mode = document.querySelector<HTMLDivElement>('#renderMode')!;
const scene = new THREE.Scene();
scene.background = new THREE.Color('#c79462');
scene.fog = new THREE.FogExp2('#c79462', 0.000085);
const camera = new THREE.PerspectiveCamera(62, innerWidth / innerHeight, 1, 50000);
const start = new THREE.Vector3(0, 240, 520);
camera.position.copy(start);
scene.add(new THREE.HemisphereLight(0xffe6c4, 0x594637, 2.1));
const sun = new THREE.DirectionalLight(0xffd2a0, 3.0);
sun.position.set(-1700, 2300, -1000);
scene.add(sun);

const meshes = new Map<string, THREE.Mesh>();
const terrainMaterial = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 0 });
const worker = new Worker(new URL('./terrain.worker.ts', import.meta.url), { type: 'module' });
worker.onmessage = ({ data }: MessageEvent<WorkerMessage>) => {
  if (data.type === 'ready') {
    status.textContent = `STREAMING ${data.source} · SOURCE TILE N26 E070 · 30 M`;
    worker.postMessage({ type: 'camera', x: camera.position.x, z: camera.position.z });
    return;
  }
  if (data.type === 'error') {
    status.textContent = `TERRAIN LOAD FAILED · ${data.message}`;
    status.classList.add('error');
    return;
  }
  if (data.type === 'remove') {
    for (const key of data.keys) {
      const mesh = meshes.get(key);
      if (mesh) { scene.remove(mesh); mesh.geometry.dispose(); meshes.delete(key); }
    }
    return;
  }
  const heights = new Float32Array(data.heights);
  const positions = new Float32Array(heights.length * 3);
  const uvs = new Float32Array(heights.length * 2);
  for (let j = 0; j < data.rows; j++) for (let i = 0; i < data.cols; i++) {
    const k = j * data.cols + i;
    positions[k * 3] = data.x + i * data.spacingX;
    positions[k * 3 + 1] = heights[k] - data.originElevation;
    positions[k * 3 + 2] = data.z + j * data.spacingZ;
    uvs[k * 2] = i / (data.cols - 1); uvs[k * 2 + 1] = j / (data.rows - 1);
  }
  const indices = new Uint32Array((data.cols - 1) * (data.rows - 1) * 6);
  let at = 0;
  for (let j = 0; j < data.rows - 1; j++) for (let i = 0; i < data.cols - 1; i++) {
    const a = j * data.cols + i, b = a + 1, c = a + data.cols, d = c + 1;
    indices.set([a, c, b, b, c, d], at); at += 6;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
  geometry.setIndex(new THREE.BufferAttribute(indices, 1));
  geometry.computeVertexNormals();
  const normals = geometry.getAttribute('normal');
  const colors = new Float32Array(heights.length * 3);
  for (let i = 0; i < heights.length; i++) {
    const slope = 1 - Math.max(0, normals.getY(i));
    const tone = THREE.MathUtils.clamp((heights[i] - data.originElevation + 180) / 900, 0, 0.18);
    colors[i * 3] = 0.62 + tone + slope * 0.16;
    colors[i * 3 + 1] = 0.47 + tone * 0.7 + slope * 0.1;
    colors[i * 3 + 2] = 0.30 + tone * 0.5 + slope * 0.06;
  }
  geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  const mesh = new THREE.Mesh(geometry, terrainMaterial);
  mesh.frustumCulled = true;
  mesh.userData.tileKey = data.key;
  meshes.set(data.key, mesh); scene.add(mesh);
};
worker.postMessage({ type: 'init', localBase: '/terrain', remoteUrl: 'https://copernicus-dem-30m.s3.amazonaws.com/Copernicus_DSM_COG_10_N26_00_E070_00_DEM/Copernicus_DSM_COG_10_N26_00_E070_00_DEM.tif', origin: { lat: 26.912936, lon: 70.912508 } });

let yaw = 0, pitch = -0.34, locked = false;
const keys = new Set<string>();
const clock = new THREE.Clock();
let renderer: THREE.WebGLRenderer | WebGPURenderer;
const canvas = document.querySelector<HTMLCanvasElement>('#view')!;

canvas.addEventListener('click', () => canvas.requestPointerLock());
document.addEventListener('pointerlockchange', () => { locked = document.pointerLockElement === canvas; });
document.addEventListener('mousemove', event => {
  if (!locked) return;
  yaw -= event.movementX * 0.002;
  pitch = THREE.MathUtils.clamp(pitch - event.movementY * 0.0018, -1.35, 0.3);
});
document.addEventListener('keydown', event => { keys.add(event.code); if (event.code === 'KeyR') camera.position.copy(start); });
document.addEventListener('keyup', event => keys.delete(event.code));
window.addEventListener('blur', () => keys.clear());

async function run() {
  try {
    const gpu = new WebGPURenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    await gpu.init();
    renderer = gpu;
    mode.textContent = 'WEBGPU';
  } catch {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
    mode.textContent = 'WEBGL2 FALLBACK';
  }
  renderer.setPixelRatio(Math.min(devicePixelRatio, 1.5));
  renderer.setSize(innerWidth, innerHeight);
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.05;
  function frame() {
    requestAnimationFrame(frame);
    const dt = Math.min(clock.getDelta(), 0.05), speed = keys.has('ShiftLeft') || keys.has('ShiftRight') ? 700 : 260;
    const forward = new THREE.Vector3(-Math.sin(yaw), 0, -Math.cos(yaw));
    const right = new THREE.Vector3(Math.cos(yaw), 0, -Math.sin(yaw));
    if (keys.has('KeyW')) camera.position.addScaledVector(forward, speed * dt);
    if (keys.has('KeyS')) camera.position.addScaledVector(forward, -speed * dt);
    if (keys.has('KeyA')) camera.position.addScaledVector(right, -speed * dt);
    if (keys.has('KeyD')) camera.position.addScaledVector(right, speed * dt);
    if (keys.has('KeyQ')) camera.position.y -= speed * dt;
    if (keys.has('KeyE')) camera.position.y += speed * dt;
    camera.rotation.order = 'YXZ'; camera.rotation.set(pitch, yaw, 0);
    renderer.render(scene, camera);
  }
  frame();
  addEventListener('resize', () => { camera.aspect = innerWidth / innerHeight; camera.updateProjectionMatrix(); renderer.setSize(innerWidth, innerHeight); });
  setInterval(() => worker.postMessage({ type: 'camera', x: camera.position.x, z: camera.position.z }), 350);
}
void run();
