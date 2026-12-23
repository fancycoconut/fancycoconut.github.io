import * as THREE from 'three';
import { SKY_UNIFORMS, NOISE, SKY_FUNCS } from './glsl.js';
import { WAVE_COUNT, waveUniformValue, waterState } from './waves.js';

// A grid that is dense near the raft and sparse toward the horizon.
function buildGrid(segments, radius) {
  const n = segments + 1;
  const positions = new Float32Array(n * n * 3);
  const map = (t) => Math.sign(t) * radius * (0.02 * Math.abs(t) + 0.98 * Math.pow(Math.abs(t), 4));
  let i = 0;
  for (let iz = 0; iz < n; iz++) {
    const z = map((iz / segments) * 2 - 1);
    for (let ix = 0; ix < n; ix++) {
      positions[i++] = map((ix / segments) * 2 - 1);
      positions[i++] = 0;
      positions[i++] = z;
    }
  }
  const indices = new Uint32Array(segments * segments * 6);
  let j = 0;
  for (let iz = 0; iz < segments; iz++) {
    for (let ix = 0; ix < segments; ix++) {
      const a = iz * n + ix;
      const b = a + 1;
      const c = a + n;
      const d = c + 1;
      indices[j++] = a; indices[j++] = c; indices[j++] = b;
      indices[j++] = b; indices[j++] = c; indices[j++] = d;
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setIndex(new THREE.BufferAttribute(indices, 1));
  return geo;
}

const vertexShader = /* glsl */ `
#define WAVE_COUNT ${WAVE_COUNT}
uniform vec4 uWaves[WAVE_COUNT];
uniform float uTime;
uniform vec2 uDrift;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vHeight;
varying float vDist;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec2 p = wp.xz;
  float dist = length(p - cameraPosition.xz);
  float atten = 1.0 - smoothstep(160.0, 900.0, dist);

  vec3 disp = vec3(0.0);
  vec3 T = vec3(1.0, 0.0, 0.0);
  vec3 B = vec3(0.0, 0.0, 1.0);
  vec2 o = p + uDrift;
  for (int i = 0; i < WAVE_COUNT; i++) {
    vec4 w = uWaves[i];
    vec2 d = w.xy;
    float s = w.z;
    float k = 6.28318530718 / w.w;
    float c = sqrt(9.81 / k);
    float a = s / k;
    float f = k * (dot(d, o) - c * uTime);
    float sf = sin(f);
    float cf = cos(f);
    disp += vec3(d.x * a * cf, a * sf, d.y * a * cf);
    T += vec3(-d.x * d.x * s * sf, d.x * s * cf, -d.x * d.y * s * sf);
    B += vec3(-d.x * d.y * s * sf, d.y * s * cf, -d.y * d.y * s * sf);
  }
  disp *= atten;
  wp.xyz += disp;
  vNormal = normalize(mix(vec3(0.0, 1.0, 0.0), normalize(cross(B, T)), atten));
  vHeight = disp.y;
  vWorld = wp.xyz;
  vDist = dist;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const fragmentShader = /* glsl */ `
${SKY_UNIFORMS}
${NOISE}
${SKY_FUNCS}
uniform vec2 uDrift;
uniform vec3 uShallow;
uniform vec3 uDeep;
uniform float uAmp;
uniform float uRipple;
uniform float uFoam;
uniform float uClear;
uniform float uRain;
uniform float uStreak;
uniform vec2 uWindDir;
varying vec3 vWorld;
varying vec3 vNormal;
varying float vHeight;
varying float vDist;

float ripples(vec2 p) {
  return vnoise(p * 0.55 + uTime * vec2(0.11, 0.05)) * 0.55
       + vnoise(p * 1.6 + uTime * vec2(-0.09, 0.17)) * 0.3
       + vnoise(p * 4.1 - uTime * vec2(0.21, 0.12)) * 0.12
       + vnoise(p * 9.3 + uTime * vec2(0.3, -0.25)) * 0.05;
}

// Expanding rings where raindrops hit; returns a slope to tilt the normal by.
vec2 rainRings(vec2 p, float scale, float seed) {
  vec2 q = p * scale;
  vec2 cell = floor(q);
  vec2 slope = vec2(0.0);
  for (int j = -1; j <= 1; j++) {
    for (int i = -1; i <= 1; i++) {
      vec2 c = cell + vec2(float(i), float(j));
      float h = hash12(c + seed);
      if (h > uRain) continue; // fewer drops in light rain
      vec2 centre = c + vec2(hash12(c + seed + 3.1), hash12(c + seed + 7.7));
      float t = fract(uTime * (0.9 + h * 0.6) + h * 13.0);
      vec2 d = q - centre;
      float r = length(d);
      float wave = r - t * 1.1;
      float ring = sin(wave * 28.0) * exp(-wave * wave * 60.0) * (1.0 - t) * (1.0 - t);
      slope += d / max(r, 1e-3) * ring;
    }
  }
  return slope;
}

void main() {
  vec2 p = vWorld.xz + uDrift;
  float near = 1.0 - smoothstep(10.0, 140.0, vDist);
  float aa = 1.0 / (1.0 + length(fwidth(p)) * 6.0);

  // Small ripples on top of the big waves.
  float e = 0.05;
  float h0 = ripples(p);
  vec2 g = vec2(ripples(p + vec2(e, 0.0)) - h0, ripples(p + vec2(0.0, e)) - h0) / e;
  vec3 n = normalize(vNormal + vec3(-g.x, 0.0, -g.y) * 0.3 * uRipple * (0.08 + 0.92 * near) * aa);

  if (uRain > 0.01) {
    float rainNear = 1.0 - smoothstep(8.0, 60.0, vDist);
    vec2 rs = rainRings(p, 1.3, 0.0) + rainRings(p + 17.0, 2.1, 5.0) * 0.7;
    n = normalize(n + vec3(rs.x, 0.0, rs.y) * 0.35 * rainNear * aa);
  }

  vec3 view = normalize(cameraPosition - vWorld);
  float ndv = max(dot(n, view), 0.0);
  float fresnel = 0.02 + 0.98 * pow(1.0 - ndv, 5.0);

  vec3 r = reflect(-view, n);
  r.y = abs(r.y);
  vec3 refl = skyBase(r);
  vec4 cl = clouds(r, 3);
  refl = mix(refl, cl.rgb, cl.a);

  // Water body: turquoise when looking down into it, deep blue at grazing angles.
  float down = clamp(view.y, 0.0, 1.0);
  vec3 body = mix(uDeep, uShallow, smoothstep(0.18, 0.85, down));
  float crest = clamp(vHeight / uAmp, -1.0, 1.0);
  body += uShallow * 0.35 * max(crest, 0.0);
  body *= 0.85 + 0.3 * vnoise(p * 0.08 + uTime * 0.01);

  // Shallow water: brighter and see-through near the raft, so the reef shows.
  float clear = uClear * (1.0 - smoothstep(40.0, 170.0, vDist));
  body = mix(body, uShallow, clear * 0.4);
  vec3 col = mix(body, refl, fresnel);

  // Sun and moon glitter.
  vec3 hs = normalize(uSunDir + view);
  col += uSunColor * pow(max(dot(n, hs), 0.0), 600.0) * 7.0 * uSunVis;
  col += uSunColor * pow(max(dot(n, hs), 0.0), 60.0) * 0.12 * uSunVis;
  vec3 hm = normalize(uMoonDir + view);
  col += uMoonColor * (pow(max(dot(n, hm), 0.0), 300.0) * 0.7 + pow(max(dot(n, hm), 0.0), 30.0) * 0.06) * uNight;

  // Foam on crests.
  float foam = smoothstep(0.62 - 0.12 * max(uFoam - 1.0, 0.0), 1.0, crest + (vnoise(p * 1.7 + uTime * 0.2) - 0.5) * 0.7);
  foam *= vnoise(p * 6.0 - uTime * 0.3) * near;
  col = mix(col, uCloudLight * 0.9, clamp(foam * 0.55 * uFoam, 0.0, 0.9));

  // Storm winds tear foam into long streaks along the wind.
  if (uStreak > 0.01) {
    vec2 a = vec2(dot(p, uWindDir), dot(p, vec2(-uWindDir.y, uWindDir.x)));
    float s = vnoise(a * vec2(0.12, 1.8)) * vnoise(a * vec2(0.05, 0.7) + 3.0);
    float streak = smoothstep(0.32, 0.6, s) * (0.4 + 0.6 * max(crest + 0.4, 0.0));
    col = mix(col, uCloudLight * 0.85, streak * uStreak * 0.6 * (0.2 + 0.8 * near) * aa);
  }

  // Haze toward the horizon so the water meets the sky.
  // Fog banks drift over the water, so it thickens and thins in patches.
  float bank = smoothstep(0.28, 0.72, fbm((p + uFogOffset) * 0.011, 3));
  float fogHere = uFog * mix(0.4, 1.15, bank);
  float haze = pow(smoothstep(mix(60.0, 4.0, fogHere), mix(1100.0, 140.0, min(fogHere, 1.0)), vDist), 0.8);
  haze = max(haze, uFog * smoothstep(250.0, 600.0, vDist)); // always closed at the far horizon
  col = mix(col, uHorizon, haze * mix(0.9, 1.0, uFog));

  gl_FragColor = vec4(col, 1.0 - clear * (1.0 - fresnel) * 0.86 * (1.0 - foam * 0.5));
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createWater(shared, { segments = 400 } = {}) {
  const own = {
    uWaves: { value: waveUniformValue() },
    uDrift: { value: waterState.drift },
    uShallow: { value: new THREE.Color() },
    uDeep: { value: new THREE.Color() },
    uAmp: { value: 1 },
    uRipple: { value: 1 },
    uFoam: { value: 1 },
    uClear: { value: 0 },
    uRain: { value: 0 },
    uStreak: { value: 0 },
    uWindDir: { value: new THREE.Vector2(1, 0) },
  };
  const material = new THREE.ShaderMaterial({
    uniforms: { ...shared, ...own },
    vertexShader,
    fragmentShader,
    transparent: true,
  });
  const mesh = new THREE.Mesh(buildGrid(segments, 1500), material);
  mesh.position.set(0, 0, -20);
  mesh.frustumCulled = false;
  return { mesh, uniforms: own };
}
