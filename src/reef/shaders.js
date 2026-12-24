import { SKY_UNIFORMS, NOISE } from '../glsl.js';
import { RIPPLES } from '../water.js';
import { SEABED_DEPTH } from './bed.js';

export const SUNLIGHT = /* glsl */ `
// Refraction steepens sunlight. Kept above the horizon so night has no endless shadows.
vec3 sunUnderwater() {
  return normalize(vec3(uSunDir.x, max(uSunDir.y, 0.0) + 0.55, uSunDir.z));
}
`;

const COMMON = /* glsl */ `
uniform vec2 uDrift;
uniform float uRipple;

// Looking down through the ripples bends the line of sight. Returns how far the point
// seen at world position w is shifted, using the same ripples the water surface shows.
vec2 refraction(vec3 w, int octaves) {
  float depth = max(-w.y, 0.0);
  vec2 surface = mix(w.xz, cameraPosition.xz, depth / (cameraPosition.y + depth)) + uDrift;
  float near = 1.0 - smoothstep(25.0, 70.0, length(w.xz - cameraPosition.xz));
  if (near <= 0.0) return vec2(0.0);
  return chop(surface, 0.0, octaves).xy * uRipple * depth * 0.055 * near;
}
`;

// Lighting under water: sun, sky, caustics, then colour lost along the way to the eye.
export const UNDERWATER = /* glsl */ `
uniform vec3 uShallow;
uniform vec3 uDeep;
uniform float uReveal;
uniform sampler2D uDetail;
uniform sampler2D uCaustics;
uniform vec4 uRaft;       // x, z, cos(yaw), sin(yaw)
uniform vec2 uRaftHalf;   // half length, half width

// Two layers sliding over each other; mostly the darker one wins, so the net of light keeps shifting.
float caustics(vec3 world) {
  vec2 p = world.xz + uDrift - uSunDir.xz / max(uSunDir.y, 0.35) * world.y;
  p += (texture2D(uDetail, p * 0.021 + uTime * 0.004).rg - 0.5) * 1.6;
  float a = texture2D(uCaustics, p * 0.17 + uTime * vec2(0.021, 0.013)).r;
  float b = texture2D(uCaustics, mat2(0.8, 0.6, -0.6, 0.8) * p * 0.23 - uTime * vec2(0.017, -0.019)).r;
  return (min(a, b) * 0.6 + (a + b) * 0.2) * 4.0;
}

// Tilts a normal by a height value, using screen-space derivatives.
vec3 bump(vec3 n, vec3 pos, float h) {
  vec3 dx = dFdx(pos);
  vec3 dy = dFdy(pos);
  vec3 rx = cross(dy, n);
  vec3 ry = cross(n, dx);
  float det = dot(dx, rx);
  vec3 grad = sign(det) * (dFdx(h) * rx + dFdy(h) * ry);
  return normalize(abs(det) * n - grad);
}

// The raft blocks the sun too; its shadow is soft after falling through the water.
float raftShadow(vec3 world) {
  vec3 toSun = sunUnderwater();
  vec2 d = world.xz - toSun.xz / toSun.y * world.y - uRaft.xy;
  vec2 l = abs(vec2(d.x * uRaft.z - d.y * uRaft.w, d.x * uRaft.w + d.y * uRaft.z)) - uRaftHalf;
  return smoothstep(-0.45, 0.4, length(max(l, 0.0)) + min(max(l.x, l.y), 0.0));
}

vec3 underwater(vec3 albedo, vec3 n, vec3 world, float ao, float shade) {
  float dist = length(cameraPosition.xz - world.xz);
  vec3 sun = uSunColor * uSunVis;
  vec3 toSun = sunUnderwater();
  float diff = max(dot(n, toSun), 0.0);
  shade *= mix(0.15, 1.0, raftShadow(world));
  vec3 ambient = (uCloudLight * 0.32 + uShallow * 0.12) * (0.55 + 0.45 * n.y) * ao;
  float net = mix(0.62, 0.5 + 0.62 * caustics(world), 1.0 - smoothstep(45.0, 110.0, dist));
  vec3 light = ambient + sun * diff * net * shade * (0.35 + 0.65 * ao) * 0.95;
  light = mix(light, light * 0.25 + vec3(0.02, 0.04, 0.08) * ao, uNight);

  // Water swallows red first, then green. Refraction keeps the path short even far away.
  float depth = max(-world.y, 0.0);
  float sinT = dist / length(cameraPosition - world) * 0.75;
  float path = depth * (1.0 + 1.0 / sqrt(1.0 - sinT * sinT)) + dist * 0.05;
  vec3 through = exp(-path * vec3(0.095, 0.02, 0.019));
  vec3 veil = uShallow * mix(0.78, 0.15, uNight);
  vec3 col = albedo * light * through + veil * (1.0 - exp(-path * 0.04));

  // Far away it melts into deep water, and it fades in with the shallow state.
  float far = smoothstep(60.0, 165.0, dist);
  return mix(col, uDeep, max(far, 1.0 - uReveal));
}
`;

export const HEADER = `${SKY_UNIFORMS}\n${NOISE}\n${RIPPLES}\n${SUNLIGHT}\n${COMMON}`;
export const FOOTER = /* glsl */ `
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
`;

export const WRAP_DETAIL = /* glsl */ `
// The detail texture wrapped round a shape: from above on top, from the sides elsewhere.
vec4 wrapDetail(vec3 p, vec3 n, float scale) {
  vec4 top = texture2D(uDetail, p.xz * scale);
  vec4 side = texture2D(uDetail, vec2(abs(n.x) > abs(n.z) ? p.z : p.x, p.y) * scale + 0.37);
  return mix(side, top, smoothstep(0.35, 0.75, abs(n.y)));
}
`;

export const bedVertex = (patches) => /* glsl */ `
${HEADER}
uniform vec4 uPatches[${patches}]; // x, z (seabed space), radius, 0 reef / 1 seagrass
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vCover; // reef rubble, seagrass
uniform vec4 uWreck; // x, z (seabed space), height of the sand, 1 while it is there

float bed(vec2 o) {
  float h = fbm(o * 0.04, 3) * 2.2 + vnoise(o * 0.35) * 0.25;
  // The hollow round the wreck; same sum as Wreck.sand().
  float rim = uWreck.w < 0.5 ? 1.0 : smoothstep(9.0, 17.0, length(o - uWreck.xy));
  return mix(uWreck.z + ${SEABED_DEPTH.toFixed(2)} + (h - 1.1) * 0.2, h, rim);
}

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec2 o = wp.xz + uDrift;
  float h = bed(o);
  wp.y += h - 1.0;
  float e = 0.3;
  vNormal = normalize(vec3(h - bed(o + vec2(e, 0.0)), e, h - bed(o + vec2(0.0, e))));
  vCover = vec2(0.0);
  for (int i = 0; i < ${patches}; i++) {
    vec4 p = uPatches[i];
    float c = 1.0 - smoothstep(p.z * 0.35, p.z * 1.5, length(o - p.xy));
    vCover = max(vCover, p.w < 0.5 ? vec2(c, 0.0) : vec2(0.0, c));
  }
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const bedFragment = /* glsl */ `
${HEADER}
${UNDERWATER}
uniform sampler2D uShadow;
uniform vec3 uShadowArea; // x, z of the centre (seabed space), size
varying vec3 vWorld;
varying vec3 vNormal;
varying vec2 vCover;

float shadowAt(vec2 o) {
  vec2 uv = (o - uShadowArea.xy) / uShadowArea.z + 0.5;
  vec2 rim = smoothstep(vec2(0.5), vec2(0.45), abs(uv - 0.5));
  float s = 0.0;
  for (int i = 0; i < 4; i++) {
    float a = float(i) * 2.4;
    s += texture2D(uShadow, uv + vec2(cos(a), sin(a)) * (0.04 + 0.05 * float(i)) / uShadowArea.z).r;
  }
  return mix(1.0, s / 4.0, rim.x * rim.y);
}

void main() {
  float dist = length(vWorld.xz - cameraPosition.xz);
  vec3 col = uDeep;
  if (dist < 165.0) {
    vec3 seen = vWorld;
    seen.xz += refraction(vWorld, 2);
    vec2 o = seen.xz + uDrift;
    vec4 broad = texture2D(uDetail, o * 0.023);
    vec4 mid = texture2D(uDetail, o * 0.13);
    vec4 fine = texture2D(uDetail, o * 0.61);

    // Sand: wave-built ripples that wander and fork, coarse shell grit in the troughs.
    float bend = broad.r * 9.0 + mid.r * 1.6;
    float wave = sin(dot(o, vec2(5.2, 2.1)) + bend * 2.0);
    float crest = 0.5 + 0.5 * wave;
    crest *= crest;
    float ripples = smoothstep(0.25, 0.6, broad.g + 0.25 * broad.r) * (1.0 - smoothstep(18.0, 55.0, dist));
    vec3 sand = mix(vec3(0.62, 0.54, 0.4), vec3(0.8, 0.73, 0.58), 0.25 + 0.75 * broad.r);
    sand *= 0.86 + 0.28 * fine.g;
    sand *= 1.0 - 0.17 * (1.0 - crest) * ripples;
    float height = crest * 0.05 * ripples + mid.r * 0.1;

    // Rubble: broken coral and pebbles spilling out from the outcrops, some of it pink.
    float rubble = smoothstep(0.35, 0.75, vCover.x * 1.15 + (mid.r - 0.5) * 0.9);
    float stones = smoothstep(0.25, 0.8, fine.b);
    vec3 debris = mix(vec3(0.2, 0.18, 0.13), mix(vec3(0.5, 0.45, 0.35), vec3(0.52, 0.36, 0.36), mid.g), stones * (0.5 + 0.5 * fine.g));
    col = mix(sand, debris, rubble * 0.85);

    // Low algae turf and the dark litter under seagrass.
    float turf = smoothstep(0.62, 0.85, broad.r + (mid.g - 0.5) * 0.4) * 0.45;
    float meadow = smoothstep(0.3, 0.7, vCover.y * 1.1 + (mid.r - 0.5) * 0.8);
    col = mix(col, vec3(0.2, 0.23, 0.1) * (0.6 + 0.8 * fine.g), max(turf, meadow * 0.8));

    vec3 n = bump(normalize(vNormal), seen, height);
    float shade = mix(0.15, 1.0, shadowAt(o));
    float ao = mix(0.6, 1.0, shade) * (1.0 - 0.2 * rubble);
    col = underwater(col, n, seen, ao, shade);
  }
  gl_FragColor = vec4(col, 1.0);
  ${FOOTER}
}
`;

export const FADE = { start: 50, end: 58 }; // metres from the tile centre where life shrinks away

const PLACE = /* glsl */ `
attribute vec4 aSurf;
attribute float aBed; // height of the sand under this instance

vec4 place() {
  vec3 p = position;
  float phase = uTime * 1.2 + instanceMatrix[3].x * 0.5 + instanceMatrix[3].z * 0.3;
  if (aSurf.w > 6.5) {
    p.z += sin(uTime * 9.0 + instanceMatrix[3].y * 40.0 - p.x * 5.0) * 0.07 * (0.5 - p.x); // tail beat
  }
  vec4 wp = instanceMatrix * vec4(p, 1.0);
  // Soft things lean back and forth together as the swell passes over.
  wp.xz += (vec2(0.8, 0.45) * sin(phase) + vec2(-0.2, 0.3) * sin(phase * 1.7 + 1.0)) * 0.2 * aSurf.z;
  vec2 origin = abs(instanceMatrix[3].xz - uDrift - vec2(0.0, uCenterZ));
  float shown = 1.0 - smoothstep(${FADE.start.toFixed(1)}, ${FADE.end.toFixed(1)}, max(origin.x, origin.y));
  wp.xyz = mix(vec3(instanceMatrix[3].x, aBed - 0.5, instanceMatrix[3].z), wp.xyz, shown);
  return wp;
}
`;

export const lifeVertex = /* glsl */ `
${HEADER}
uniform float uCenterZ;
varying vec3 vWorld;
varying vec3 vLocal;
varying vec3 vNormal;
varying vec3 vColor;
varying vec4 vSurf;
${PLACE}
void main() {
  vec4 wp = place();
  wp.xz -= uDrift;
  mat3 m = mat3(instanceMatrix);
  vNormal = normalize(m * normal);
  // Local position in metres, so surface detail keeps its real size on big and small corals.
  vLocal = position * length(m[0]);
  vColor = instanceColor;
  vSurf = aSurf;
  // Creases where life meets the sand stay dark.
  vSurf.y *= 0.45 + 0.55 * smoothstep(-0.05, 0.4, wp.y - aBed);
  vWorld = wp.xyz;
  wp.xz -= refraction(wp.xyz, 2);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const lifeFragment = /* glsl */ `
${HEADER}
${UNDERWATER}
varying vec3 vWorld;
varying vec3 vLocal;
varying vec3 vNormal;
varying vec3 vColor;
varying vec4 vSurf;

${WRAP_DETAIL}

void main() {
  vec3 n = normalize(gl_FrontFacing ? vNormal : -vNormal);
  float tip = vSurf.x;
  float ao = vSurf.y;
  int pattern = int(vSurf.w + 0.5);
  float close = 1.0 - smoothstep(14.0, 50.0, length(vWorld.xz - cameraPosition.xz));
  vec3 col = vColor;
  float height = 0.0;
  // Sampled once, outside the branches: Direct3D would otherwise run every branch's lookups.
  vec4 a = wrapDetail(vLocal, n, pattern == 0 ? 0.22 : pattern == 1 ? 1.5 : pattern == 2 ? 0.75 : pattern == 3 ? 0.35 : 1.1);
  vec4 b = wrapDetail(vLocal, n, pattern == 0 ? 0.9 : 2.2);

  if (pattern == 0) { // limestone crusted with algae, pink coralline and small growth
    col = mix(vec3(0.24, 0.21, 0.16), vec3(0.47, 0.42, 0.32), b.g);
    col = mix(col, vec3(0.22, 0.24, 0.1), smoothstep(0.4, 0.65, a.r) * (0.35 + 0.65 * smoothstep(0.0, 0.7, n.y)));
    col = mix(col, vec3(0.5, 0.27, 0.32), smoothstep(0.6, 0.72, a.g + b.r * 0.2) * 0.7);
    col = mix(col, vColor, smoothstep(0.6, 0.75, a.r * 0.6 + b.r * 0.5) * 0.75);
    height = b.r * 0.07;
    ao *= 0.5 + 0.7 * b.r;
  } else if (pattern == 1) { // branching coral: polyp bumps and pale growing tips
    col *= 0.7 + 0.45 * a.b;
    col = mix(col, vColor * 0.5 + vec3(0.42, 0.42, 0.4), smoothstep(0.3, 1.0, tip) * 0.75);
  } else if (pattern == 2) { // brain coral: winding ridges, darker green valleys
    float ridge = smoothstep(0.25, 0.75, a.a);
    col = mix(vColor * vec3(0.38, 0.46, 0.34), vColor * 1.15, ridge);
    height = ridge * 0.012;
  } else if (pattern == 3) { // boulder coral: fine pores, blotchy growth
    col *= (0.65 + 0.6 * a.r) * (0.8 + 0.3 * b.b);
    height = a.r * 0.06;
  } else if (pattern == 4) { // sea fan: a lace of veins, thicker towards the base
    float web = a.a;
    if (web < mix(0.1, 0.36, tip) * close) discard;
    col *= 0.55 + 0.6 * web;
  } else if (pattern == 5) { // sponge: ribbed and pitted
    col *= 0.65 + 0.5 * a.r;
    col = mix(col, col * 1.35, tip);
    height = a.r * 0.04;
  } else if (pattern == 6) { // seagrass: brown at the root, bright at the bend
    col *= mix(0.55, 1.25, tip);
    n = normalize(n + vec3(0.0, 1.2, 0.0));
  } else { // fish: dark back, silver belly, a stripe along the side
    col = mix(vec3(0.75, 0.78, 0.76), vColor, smoothstep(0.25, 0.6, tip));
    col *= mix(1.0, 0.4, smoothstep(0.75, 1.0, tip));
  }
  if (pattern < 4 || pattern == 5) n = bump(n, vWorld, height * close);

  col *= vec3(1.6, 1.3, 1.3); // livelier than nature, to survive the trip up through the water
  gl_FragColor = vec4(underwater(col, n, vWorld, clamp(ao, 0.0, 1.0), 1.0), 1.0);
  ${FOOTER}
}
`;

// Flattens everything onto the sand along the sun's rays, seen from straight above.
export const shadowVertex = /* glsl */ `
uniform float uTime;
uniform vec2 uDrift;
uniform vec3 uSunDir;
uniform vec3 uShadowArea;
uniform float uCenterZ;
${SUNLIGHT}
${PLACE}
void main() {
  vec4 wp = place();
  vec3 toSun = sunUnderwater();
  vec2 o = wp.xz - toSun.xz / toSun.y * max(wp.y - aBed, 0.0);
  gl_Position = vec4((o - uShadowArea.xy) / uShadowArea.z * 2.0, 0.0, 1.0);
}
`;

export const shadowFragment = 'void main() { gl_FragColor = vec4(0.0, 0.0, 0.0, 1.0); }';
