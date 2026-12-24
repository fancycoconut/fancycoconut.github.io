import * as THREE from 'three';
import { CONFIG } from './config.js';
import { waterState, windDirection, sampleWater } from './waves.js';
import { createSharedUniforms, createSky } from './sky.js';
import { createWater } from './water.js';
import { DayCycle } from './daycycle.js';
import { Splash } from './splash.js';
import { Raft } from './raft.js';
import { HullFoam } from './hullFoam.js';
import { Wakes } from './wakes.js';
import { Clickables } from './interaction.js';
import { Hints } from './hints.js';
import { VisitorDirector } from './visitors/director.js';
import { SeaState } from './seaState.js';
import { Reef } from './reef/index.js';
import { Weather } from './weather.js';
import { Rain } from './rain.js';
import { Lightning } from './lightning.js';
import { Mist } from './mist.js';
import { Landmarks } from './landmarks/index.js';
import { Guests } from './guests/index.js';
import { installCheats } from './cheats.js';

const params = new URLSearchParams(location.search);
const num = (key, fallback) => (params.has(key) && !Number.isNaN(+params.get(key)) ? +params.get(key) : fallback);
const dayLength = num('day', CONFIG.dayLengthSeconds);
const speed = num('speed', 1);
let timeOfDay = num('t', CONFIG.startTimeOfDay);
const visitorOverride = num('visitors', 0);
const landmarkOverride = num('landmarks', 0);
const guestOverride = num('guests', 0);
const sea = new SeaState(params.get('sea'));

const canvas = document.getElementById('scene');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
} catch (err) {
  document.body.insertAdjacentHTML('beforeend', '<p class="fallback">Your browser could not start WebGL, so the ocean cannot be shown.</p>');
  throw err;
}
const isSmall = Math.min(innerWidth, innerHeight) < 600;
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
const reef = new Reef(scene, shared, water.uniforms, {
  density: isSmall ? 0.55 : 1,
  wreck: { chance: CONFIG.wreckChance, drift: CONFIG.drift, forced: params.has('wreck') },
});
const day = new DayCycle(scene, shared, water.uniforms);
const weather = new Weather({ sea, shared, water: water.uniforms, initial: params.get('weather') });
const splash = new Splash(scene);
const clickables = new Clickables(camera, canvas, document.getElementById('tooltip'), document.getElementById('sr-links'));

const viewHalfWidth = (z) => Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect * Math.abs(z);
const wakes = new Wakes(water.uniforms);
const ctx = { scene, camera, renderer, splash, wakes, clickables, config: CONFIG, viewHalfWidth };

const raft = new Raft(ctx);
const hints = new Hints(clickables, camera, canvas, CONFIG.hints);
const hullFoam = new HullFoam(water.uniforms, raft);
const rain = new Rain(scene, shared);
const lightning = new Lightning(scene, shared);
const mist = new Mist(scene, shared);
const windDir = water.uniforms.uWindDir.value;
let sprayTimer = 0;
const director = new VisitorDirector(ctx, CONFIG.visitors, visitorOverride, params.get('visitor'));
const landmarks = new Landmarks(ctx, CONFIG.landmarks, dayLength, landmarkOverride, params.get('landmark'));
const guests = new Guests(ctx, raft, CONFIG.guests, dayLength, guestOverride, params.get('guest'));
// Cheat view: a close-up on the raft, to see guests in detail.
const view = { close: params.has('closeup') };
installCheats({ sea, weather, lightning, landmarks, guests, director, reef, view, env: () => env });

const PITCH = Math.atan2(CAM_HEIGHT, 28); // camera looks down this much
// Where the raft sits on screen, in normalised coordinates (-1..1, 0 = centre).
const RAFT_SCREEN = { x: -0.5, y: -0.5, portraitX: -0.25, portraitY: -0.45 };

function resize() {
  const w = Math.max(1, canvas.clientWidth);
  const h = Math.max(1, canvas.clientHeight);
  const small = Math.min(w, h) < 600;
  renderer.setPixelRatio(Math.min(devicePixelRatio, small ? 1.5 : CONFIG.maxPixelRatio));
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  // Widen the view on tall screens so the horizon stays in a similar place.
  camera.fov = camera.aspect < 1 ? 62 : 50;
  camera.updateProjectionMatrix();
  splash.setViewport(h * renderer.getPixelRatio(), camera.fov);

  // Keep the raft bottom-left whatever the window shape: find the water
  // distance that lands at the target screen height, then the matching x.
  const portrait = camera.aspect < 1;
  const sy = portrait ? RAFT_SCREEN.portraitY : RAFT_SCREEN.y;
  const sx = portrait ? RAFT_SCREEN.portraitX : RAFT_SCREEN.x;
  const tanHalf = Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const below = PITCH + Math.atan(-sy * tanHalf);
  const z = -THREE.MathUtils.clamp(CAM_HEIGHT / Math.tan(below), 7, 22);
  raft.place(sx * viewHalfWidth(z), z);
}
// ResizeObserver catches every size change (window resize, phone address bar,
// rotation); matchMedia catches moving to a screen with a different pixel density.
new ResizeObserver(resize).observe(canvas);
function watchDpr() {
  matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener('change', () => { resize(); watchDpr(); }, { once: true });
}
watchDpr();
resize();

const clock = new THREE.Clock();
const env = { sunElevation: 0, night: 0, rising: false, shallow: 0, weather: weather.name, wind: 1 };
const sway = new THREE.Quaternion();
const swayEuler = new THREE.Euler();

renderer.setAnimationLoop(() => {
  const dt = Math.min(clock.getDelta(), 0.05);
  timeOfDay = (timeOfDay + (dt * speed) / dayLength) % 1;

  waterState.time += dt;
  waterState.drift.x += CONFIG.drift.x * dt;
  waterState.drift.y += CONFIG.drift.z * dt;
  shared.uTime.value = waterState.time;
  shared.uCloudOffset.value.x += CONFIG.cloudWind.x * (weather.windNow ?? 1) * dt;
  shared.uCloudOffset.value.y += CONFIG.cloudWind.z * (weather.windNow ?? 1) * dt;

  day.update(timeOfDay);
  env.sunElevation = day.sunElevation;
  env.night = day.night;
  env.rising = timeOfDay > 0.92 || timeOfDay < 0.15;
  weather.update(dt, env);
  weather.apply(day, scene);
  env.weather = weather.name;
  env.wind = weather.windNow;
  sea.update(dt);
  env.shallow = sea.current.shallow;
  water.uniforms.uAmp.value = waterState.amplitude;
  water.uniforms.uRipple.value = sea.current.ripple;
  water.uniforms.uFoam.value = sea.current.foam;
  water.uniforms.uClear.value = sea.current.shallow;
  reef.update(sea.current.shallow, renderer, camera, viewHalfWidth);
  windDirection(sea.current.windAngle, windDir);
  const storminess = THREE.MathUtils.clamp((sea.current.foam - 1.6) / 1.6, 0, 1);
  water.uniforms.uStreak.value = storminess;
  lightning.update(dt, weather.current.lightning);

  splash.wind.copy(windDir).multiplyScalar(0.4 + (weather.windNow ?? 1) * 0.5);
  raft.update(dt, env);
  hullFoam.update(dt);
  rain.update(dt, weather.current.rain, weather.windNow, windDir, raft, splash);
  mist.update(dt, { fog: weather.fogNow, rain: weather.current.rain, windDir, wind: weather.windNow, drift: CONFIG.drift, raft });
  // Fog banks move with the wind over the water (the water itself scrolls by uDrift).
  shared.uFogOffset.value.addScaledVector(windDir, (0.6 + weather.windNow * 0.5) * dt);

  // Spray torn off wave crests in strong wind, more during gusts.
  sprayTimer -= dt * storminess * weather.gust * 14;
  while (sprayTimer <= 0) {
    sprayTimer += 1;
    const x = raft.root.position.x + (Math.random() - 0.3) * 30;
    const z = -8 - Math.random() * 30;
    const h = sampleWater(x, z).height;
    if (h > waterState.amplitude * 0.35) {
      splash.emit(x, h, z, 10, 1.4, 1.2, { x: windDir.x * 5 * weather.gust, z: windDir.y * 5 * weather.gust });
    }
  }
  water.uniforms.uRain.value = weather.current.rain;
  director.update(dt, env);
  wakes.update(dt);
  landmarks.update(dt, env);
  guests.update(dt, env);
  splash.update(dt, shared.uCloudLight.value);

  // A gentle sway, as if the viewer is floating too.
  const t = waterState.time;
  if (view.close) {
    const r = raft.root.position;
    camera.position.set(r.x + 0.9, r.y + 1.15 + Math.sin(t * 0.35) * 0.03, r.z + 2.6);
    camera.lookAt(r.x + 0.25, r.y + 0.5, r.z + 0.4);
  } else {
    camera.position.set(0, CAM_HEIGHT + Math.sin(t * 0.35) * 0.06, 0);
    swayEuler.set(Math.sin(t * 0.27) * 0.004, 0, Math.sin(t * 0.21) * 0.006);
    camera.quaternion.copy(baseQuat).multiply(sway.setFromEuler(swayEuler));
  }

  hints.update(dt);

  renderer.render(scene, camera);
});
