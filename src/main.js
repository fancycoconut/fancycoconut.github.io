import * as THREE from 'three';
import { CONFIG } from './config.js';
import { waterState } from './waves.js';
import { createSharedUniforms, createSky } from './sky.js';
import { createWater } from './water.js';
import { DayCycle } from './daycycle.js';
import { Splash } from './splash.js';
import { Raft } from './raft.js';
import { Clickables } from './interaction.js';
import { VisitorDirector } from './visitors/director.js';

const params = new URLSearchParams(location.search);
const num = (key, fallback) => (params.has(key) && !Number.isNaN(+params.get(key)) ? +params.get(key) : fallback);
const dayLength = num('day', CONFIG.dayLengthSeconds);
const speed = num('speed', 1);
let timeOfDay = num('t', CONFIG.startTimeOfDay);
const visitorOverride = num('visitors', 0);

const canvas = document.getElementById('scene');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
} catch (err) {
  document.body.insertAdjacentHTML('beforeend', '<p class="fallback">Your browser could not start WebGL, so the ocean cannot be shown.</p>');
  throw err;
}
const isSmall = Math.min(innerWidth, innerHeight) < 600;
renderer.setPixelRatio(Math.min(devicePixelRatio, isSmall ? 1.5 : CONFIG.maxPixelRatio));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 0.95;

const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(50, innerWidth / innerHeight, 0.1, 4000);
const CAM_HEIGHT = 6;
camera.position.set(0, CAM_HEIGHT, 0);
camera.lookAt(0, 0, -28);
const baseQuat = camera.quaternion.clone();

const shared = createSharedUniforms(CONFIG);
scene.add(createSky(shared));
const water = createWater(shared, { segments: isSmall ? 260 : 400 });
scene.add(water.mesh);
const day = new DayCycle(scene, shared, water.uniforms);
const splash = new Splash(scene);
const clickables = new Clickables(camera, canvas, document.getElementById('tooltip'), document.getElementById('sr-links'));

const viewHalfWidth = (z) => Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect * Math.abs(z);
const ctx = { scene, camera, splash, clickables, config: CONFIG, viewHalfWidth };

const RAFT_Z = -12;
const raft = new Raft(ctx);
const director = new VisitorDirector(ctx, CONFIG.visitors, visitorOverride);

function resize() {
  const w = innerWidth;
  const h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // Keep the horizon in a similar place on tall screens by widening the view.
  camera.fov = camera.aspect < 1 ? 62 : 50;
  camera.updateProjectionMatrix();
  splash.setViewport(h * renderer.getPixelRatio(), camera.fov);
  // Bottom-left of the screen.
  raft.place(-viewHalfWidth(RAFT_Z) * (camera.aspect < 1 ? 0.25 : 0.5), RAFT_Z);
}
addEventListener('resize', resize);
resize();

const clock = new THREE.Clock();
const env = { sunElevation: 0, night: 0 };
const sway = new THREE.Quaternion();
const swayEuler = new THREE.Euler();

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  timeOfDay = (timeOfDay + (dt * speed) / dayLength) % 1;

  waterState.time += dt;
  waterState.drift.x += CONFIG.drift.x * dt;
  waterState.drift.y += CONFIG.drift.z * dt;
  shared.uTime.value = waterState.time;
  shared.uCloudOffset.value.x += CONFIG.cloudWind.x * dt;
  shared.uCloudOffset.value.y += CONFIG.cloudWind.z * dt;

  day.update(timeOfDay);
  env.sunElevation = day.sunElevation;
  env.night = day.night;

  raft.update(dt, env);
  director.update(dt, env);
  splash.update(dt, shared.uCloudLight.value);

  // A gentle sway, as if the viewer is floating too.
  const t = waterState.time;
  camera.position.y = CAM_HEIGHT + Math.sin(t * 0.35) * 0.06;
  swayEuler.set(Math.sin(t * 0.27) * 0.004, 0, Math.sin(t * 0.21) * 0.006);
  camera.quaternion.copy(baseQuat).multiply(sway.setFromEuler(swayEuler));

  renderer.render(scene, camera);
});
