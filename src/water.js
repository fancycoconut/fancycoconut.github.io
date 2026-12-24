import * as THREE from 'three';
import { SKY_UNIFORMS, NOISE, SKY_FUNCS } from './glsl.js';
import { WAVE_COUNT, waveUniformValue, waterState } from './waves.js';
import { MAX_FOAM_PATCHES } from './hullFoam.js';
import { MAX_WAKES } from './wakes.js';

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
varying float vFold;
varying float vDist;

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec2 p = wp.xz;
  float dist = length(p - cameraPosition.xz);
  float atten = 1.0 - smoothstep(160.0, 900.0, dist);

  vec3 disp = vec3(0.0);
  float fold = 0.0;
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
    fold += s * sf;
    T += vec3(-d.x * d.x * s * sf, d.x * s * cf, -d.x * d.y * s * sf);
    B += vec3(-d.x * d.y * s * sf, d.y * s * cf, -d.y * d.y * s * sf);
  }
  disp *= atten;
  wp.xyz += disp;
  vNormal = normalize(mix(vec3(0.0, 1.0, 0.0), normalize(cross(B, T)), atten));
  vHeight = disp.y;
  vFold = fold * atten; // how pinched the crest is; waves break where this is high
  vWorld = wp.xyz;
  vDist = dist;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

// Small ripples, shared with the reef so what is seen through them bends to match.
// Needs uTime.
export const RIPPLES = /* glsl */ `
uniform vec2 uWindDir;
vec2 hash22(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * vec3(0.1031, 0.1030, 0.0973));
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.xx + p3.yz) * p3.zy);
}

// Slope (analytic derivative) of gradient noise.
vec2 noiseSlope(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * f * (f * (f * 6.0 - 15.0) + 10.0);
  vec2 du = 30.0 * f * f * (f * (f - 2.0) + 1.0);
  vec2 ga = hash22(i) * 2.0 - 1.0;
  vec2 gb = hash22(i + vec2(1.0, 0.0)) * 2.0 - 1.0;
  vec2 gc = hash22(i + vec2(0.0, 1.0)) * 2.0 - 1.0;
  vec2 gd = hash22(i + vec2(1.0, 1.0)) * 2.0 - 1.0;
  float va = dot(ga, f);
  float vb = dot(gb, f - vec2(1.0, 0.0));
  float vc = dot(gc, f - vec2(0.0, 1.0));
  float vd = dot(gd, f - vec2(1.0, 1.0));
  return ga + u.x * (gb - ga) + u.y * (gc - ga) + u.x * u.y * (ga - gb - gc + gd)
       + du * (u.yx * (va - vb - vc + vd) + vec2(vb, vc) - va);
}

// Wind chop: octaves of small waves running roughly downwind at their natural
// speed, with crests stretched across the wind. Octaves too fine for the pixel
// fade out; z returns how much was lost, so highlights can widen instead of sparkle.
vec3 chop(vec2 p, float px, int octaves) {
  vec2 slope = vec2(0.0);
  float lost = 0.0;
  float f = 0.42;
  for (int i = 0; i < 6; i++) {
    if (i >= octaves) break;
    float turn = (mod(float(i), 2.0) < 0.5 ? 1.0 : -1.0) * (0.3 + 0.17 * float(i));
    vec2 along = mat2(cos(turn), sin(turn), -sin(turn), cos(turn)) * uWindDir;
    vec2 across = vec2(-along.y, along.x);
    float keep = 1.0 - smoothstep(0.2, 0.6, px * f);
    lost += (1.0 - keep) / 6.0;
    if (keep > 0.0) {
      vec2 q = vec2(dot(p, along) - uTime * 1.25 / sqrt(f), dot(p, across) * 0.75) * f;
      vec2 d = noiseSlope(q + float(i) * 17.3);
      slope += (along * d.x + across * d.y * 0.75) * keep;
    }
    f *= 2.07;
  }
  return vec3(slope, lost);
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
uniform vec4 uRaft;      // x, z, cos(yaw), sin(yaw)
uniform vec2 uRaftHalf;  // half length, half width
uniform float uRaftSurge; // how hard water is working against the hull
uniform vec4 uFoamPatches[${MAX_FOAM_PATCHES}]; // x, z (water space), age 0..1, strength
uniform int uWakeCount;
uniform vec4 uWakes[${MAX_WAKES}]; // x, z (water space), radius, foam density (below 0: a slick)
varying vec3 vWorld;
varying vec3 vNormal;
varying float vHeight;
varying float vFold;
varying float vDist;

${RIPPLES}
// What big animals leave on the water: x is foam, y how far a slick has smoothed the ripples.
vec2 wakesAt(vec2 p) {
  vec2 wake = vec2(0.0);
  if (uWakeCount == 0) return wake;
  float holes = 0.62 + 0.45 * vnoise(p * 1.7) + 0.3 * vnoise(p * 4.3); // it opens up as it thins
  float ragged = 0.55 + 0.5 * vnoise(p * 0.9 + uTime * 0.15) + 0.45 * vnoise(p * 2.7 - uTime * 0.2);
  for (int i = 0; i < uWakeCount; i++) {
    vec4 w = uWakes[i];
    float r = length(p - w.xy) / (w.z * ragged);
    if (r > 1.0) continue;
    wake = max(wake, w.w > 0.0 ? vec2(w.w * holes * smoothstep(1.0, 0.4, r), 0.0) : vec2(0.0, -w.w * smoothstep(1.0, 0.7, r)));
  }
  return wake;
}

// Foam lace: bubbles gather along the edges of cells, leaving open holes.
float cellEdge(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  float d1 = 8.0;
  float d2 = 8.0;
  for (int y = -1; y <= 1; y++) {
    for (int x = -1; x <= 1; x++) {
      vec2 c = vec2(float(x), float(y));
      vec2 h = hash22(i + c);
      vec2 r = c + 0.5 + 0.42 * sin(uTime * 0.5 + 6.2831 * h) - f;
      float d = dot(r, r);
      if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) { d2 = d; }
    }
  }
  return 1.0 - clamp(sqrt(d2) - sqrt(d1), 0.0, 1.0);
}

// Coverage of foam for a density of 0..1: thin filaments first, solid white last.
float foamCover(vec2 p, float density, float px) {
  float tex = 0.62; // the average, used where the lace is too far away to resolve
  float blur = smoothstep(0.06, 0.25, px);
  if (blur < 1.0) {
    vec2 warp = vec2(vnoise(p * 1.3), vnoise(p * 1.3 + 9.0)) - 0.5;
    vec2 q = p + warp * 0.9;
    float lace = cellEdge(q * 2.6) * 0.45 + cellEdge(q * 7.0 + 5.0) * 0.35 + vnoise(p * 34.0) * 0.2;
    tex = mix(lace, tex, blur);
  }
  float edge = mix(0.92, 0.3, density);
  return smoothstep(edge, edge + 0.38, tex) * smoothstep(0.08, 0.25, density);
}

// Distance from a world position to the raft's hull (negative underneath it).
float hullDistance(vec2 w) {
  vec2 d = w - uRaft.xy;
  vec2 l = abs(vec2(d.x * uRaft.z - d.y * uRaft.w, d.x * uRaft.w + d.y * uRaft.z)) - uRaftHalf;
  return length(max(l, 0.0)) + min(max(l.x, l.y), 0.0);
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
  float px = length(fwidth(p));
  float aa = 1.0 / (1.0 + px * 6.0);

  // Small wind waves on top of the big ones, rougher in gusty patches.
  vec3 ch = chop(p, px, 6);
  float gusts = 0.65 + 0.7 * vnoise(p * 0.045 + uTime * 0.05);
  vec2 wake = wakesAt(p);
  gusts *= 1.0 - 0.75 * wake.y;
  vec3 n = normalize(normalize(vNormal) - vec3(ch.x, 0.0, ch.y) * 0.105 * uRipple * gusts);

  if (uRain > 0.01) {
    float rainNear = 1.0 - smoothstep(8.0, 60.0, vDist);
    vec2 rs = rainRings(p, 1.3, 0.0) + rainRings(p + 17.0, 2.1, 5.0) * 0.7;
    n = normalize(n + vec3(rs.x, 0.0, rs.y) * 0.35 * rainNear * aa);
  }

  vec3 view = normalize(cameraPosition - vWorld);
  float ndv = max(dot(n, view), 0.0);
  // Rough water shows many tilted facets, so it mirrors the sky less at grazing angles.
  float sigma = clamp(0.03 + 0.1 * uRipple * gusts, 0.0, 0.26);
  float fresnel = 0.02 + 0.98 * pow(1.0 - ndv, 5.0 * exp(-2.69 * sigma)) / (1.0 + 22.7 * pow(sigma, 1.5));

  vec3 r = reflect(-view, n);
  r.y = abs(r.y);
  vec3 refl = skyBase(r);
  vec4 cl = clouds(r, 3);
  refl = mix(refl, cl.rgb, cl.a);

  // Water body: deep blue, a little greener when looking straight down into it.
  float down = clamp(view.y, 0.0, 1.0);
  vec3 body = mix(uDeep * 0.8, uShallow, 0.03 + 0.2 * smoothstep(0.1, 0.9, down));
  float crest = clamp(vHeight / uAmp, -1.0, 1.0);
  // Sunlight shining through thin crests between the viewer and the sun.
  float through = pow(max(dot(-view, uSunDir) * 0.5 + 0.5, 0.0), 3.0) * uSunVis;
  body += uShallow * smoothstep(0.0, 0.9, crest) * (0.05 + 0.3 * through) * (0.5 + 0.5 * (1.0 - n.y) * 6.0);
  body *= 1.0 + 0.4 * (gusts - 1.0);

  // Shallow water: brighter and see-through near the raft, so the reef shows.
  float clear = uClear * (1.0 - smoothstep(40.0, 170.0, vDist));
  body = mix(body, uShallow, clear * 0.4);
  vec3 col = mix(body, refl, fresnel);

  // Sun and moon glitter.
  vec3 hs = normalize(uSunDir + view);
  col += uSunColor * pow(max(dot(n, hs), 0.0), mix(700.0, 90.0, ch.z)) * mix(7.0, 0.9, ch.z) * uSunVis;
  col += uSunColor * pow(max(dot(n, hs), 0.0), 60.0) * 0.12 * uSunVis;
  vec3 hm = normalize(uMoonDir + view);
  col += uMoonColor * (pow(max(dot(n, hm), 0.0), 300.0) * 0.7 + pow(max(dot(n, hm), 0.0), 30.0) * 0.06) * uNight;

  // Whitecaps where crests pinch, and thin lace left behind by older ones.
  float patches = vnoise(p * 0.22 + uTime * 0.03) * 0.65 + vnoise(p * 0.9) * 0.35;
  float breaking = smoothstep(0.0, 0.22, vFold - mix(0.44, 0.2, clamp(uFoam / 3.2, 0.0, 1.0)) + (patches - 0.5) * 0.35);
  float density = breaking * 0.85 * min(uFoam, 1.0);
  density = max(density, smoothstep(0.55, 0.85, patches) * 0.16 * uFoam * (0.7 + 0.3 * crest));

  // Storm winds tear foam into long streaks along the wind.
  if (uStreak > 0.01) {
    vec2 a = vec2(dot(p, uWindDir), dot(p, vec2(-uWindDir.y, uWindDir.x)));
    float s = vnoise(a * vec2(0.12, 1.8)) * vnoise(a * vec2(0.05, 0.7) + 3.0);
    density = max(density, smoothstep(0.3, 0.65, s) * (0.4 + 0.6 * max(crest + 0.4, 0.0)) * uStreak * 0.55);
  }

  // Around the raft: a collar of foam lapping at the hull, and patches where waves struck it.
  float hull = hullDistance(vWorld.xz);
  float hullFoam = 0.0;
  if (hull < 6.0) {
    float lap = vnoise(p * 2.2 + uTime * 0.35);
    float reach = (0.12 + 0.55 * uRaftSurge) * (0.3 + 1.2 * lap);
    float collar = 1.0 - clamp(hull / reach, 0.0, 1.0);
    hullFoam = (0.38 + 0.3 * uRaftSurge) * collar * (0.6 + 0.6 * lap);
    for (int i = 0; i < ${MAX_FOAM_PATCHES}; i++) {
      vec4 fp = uFoamPatches[i];
      if (fp.w <= 0.0) continue;
      float r = length(p - fp.xy) / ((0.3 + 1.1 * sqrt(fp.z)) * (0.6 + 0.4 * fp.w));
      hullFoam = max(hullFoam, 0.75 * fp.w * (1.0 - fp.z) * (1.0 - smoothstep(0.1, 1.0, r)));
    }
    // The hull blocks sky light, which seats the raft in the water.
    col *= 1.0 - 0.5 * exp(-max(hull, 0.0) * 5.0);
  }
  density = clamp(max(max(density * (1.0 - wake.y), hullFoam), wake.x), 0.0, 1.0);

  float foam = 0.0;
  if (density > 0.08) {
    foam = foamCover(p, density, px) * (0.35 + 0.65 * near);
    // Bubbles under the surface tint the water around the foam.
    col = mix(col, uShallow * 0.8, density * 0.25 * near);
    col = mix(col, uCloudLight * (0.78 + 0.2 * n.y), foam * 0.88);
  }

  // Haze toward the horizon so the water meets the sky.
  // Fog banks drift over the water, so it thickens and thins in patches.
  float bank = uFog > 0.001 ? smoothstep(0.28, 0.72, fbm((p + uFogOffset) * 0.011, 3)) : 0.0;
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
    uRaft: { value: new THREE.Vector4(0, 0, 1, 0) },
    uRaftHalf: { value: new THREE.Vector2(1, 1) },
    uRaftSurge: { value: 0 },
    uWakeCount: { value: 0 },
    uWakes: { value: Array.from({ length: MAX_WAKES }, () => new THREE.Vector4()) },
    uFoamPatches: { value: Array.from({ length: MAX_FOAM_PATCHES }, () => new THREE.Vector4()) },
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
