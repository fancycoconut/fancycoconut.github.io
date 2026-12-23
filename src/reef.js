import * as THREE from 'three';
import { SKY_UNIFORMS, NOISE } from './glsl.js';
import { waterState } from './waves.js';

// A sandy seabed with coral, seen through clear water in the shallow sea state.
// Both scroll with the drift so the reef passes under the raft forever.
export const SEABED_DEPTH = 4.2;
const TILE = 110; // coral layout repeats every TILE metres
const CENTER_Z = -40; // middle of the visible patch of water

// Shared lighting: sun + sky ambient, caustics, absorption towards the water colour.
const UNDERWATER = /* glsl */ `
uniform vec2 uDrift;
uniform vec3 uShallow;
uniform vec3 uDeep;
uniform float uReveal;

float caustics(vec2 p) {
  float a = 1.0 - abs(vnoise(p * 0.9 + uTime * vec2(0.23, 0.11)) * 2.0 - 1.0);
  float b = 1.0 - abs(vnoise(p * 1.3 - uTime * vec2(0.17, -0.2)) * 2.0 - 1.0);
  return pow(a * b, 4.0);
}

vec3 underwater(vec3 albedo, vec3 n, vec3 world) {
  vec3 sun = uSunColor * uSunVis;
  float diff = max(dot(n, normalize(uSunDir + vec3(0.0, 0.6, 0.0))), 0.0);
  vec3 ambient = uCloudLight * 0.35 + uShallow * 0.2;
  vec3 light = ambient + sun * diff * 0.85;
  light += sun * caustics(world.xz + uDrift) * 1.1 * smoothstep(-SEABED - 2.0, 0.0, world.y);
  light = mix(light, light * 0.25 + vec3(0.02, 0.04, 0.08), uNight);
  vec3 col = albedo * light;

  // Light travelling through water: depth below the surface plus distance to the eye.
  float path = -world.y + length(cameraPosition.xz - world.xz) * 0.2;
  float absorb = 1.0 - exp(-path * 0.022);
  col = mix(col, uShallow * mix(0.8, 0.15, uNight), absorb);
  // Far away it melts into deep water, and it fades in with the shallow state.
  float far = smoothstep(70.0, 170.0, length(cameraPosition.xz - world.xz));
  return mix(col, uDeep, max(far, 1.0 - uReveal));
}
`;

const seabedVertex = /* glsl */ `
${NOISE}
uniform vec2 uDrift;
varying vec3 vWorld;
varying vec3 vNormal;

float bed(vec2 o) {
  return fbm(o * 0.04, 3) * 2.2 + vnoise(o * 0.35) * 0.25;
}

void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vec2 o = wp.xz + uDrift;
  float h = bed(o);
  wp.y += h - 1.0;
  float e = 0.3;
  vNormal = normalize(vec3(h - bed(o + vec2(e, 0.0)), e, h - bed(o + vec2(0.0, e))));
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const seabedFragment = /* glsl */ `
#define SEABED ${SEABED_DEPTH.toFixed(2)}
${SKY_UNIFORMS}
${NOISE}
${UNDERWATER}
varying vec3 vWorld;
varying vec3 vNormal;

void main() {
  vec2 o = vWorld.xz + uDrift;
  // Sand with ripples, darker rocky patches and pinkish rubble near the coral.
  float ripple = 0.5 + 0.5 * sin(dot(o, vec2(1.7, 0.6)) + vnoise(o * 0.3) * 4.0);
  vec3 sand = mix(vec3(0.86, 0.79, 0.62), vec3(0.95, 0.9, 0.76), ripple * 0.6 + vnoise(o * 2.0) * 0.4);
  float rock = smoothstep(0.58, 0.7, fbm(o * 0.07 + 13.0, 3));
  vec3 col = mix(sand, vec3(0.38, 0.36, 0.33) * (0.7 + 0.6 * vnoise(o * 1.5)), rock);
  float rubble = smoothstep(0.55, 0.75, vnoise(o * 0.18 + 4.0)) * (1.0 - rock);
  col = mix(col, vec3(0.78, 0.55, 0.52), rubble * 0.45);
  float grass = smoothstep(0.62, 0.8, vnoise(o * 0.11 - 7.0)) * (1.0 - rock);
  col = mix(col, vec3(0.32, 0.46, 0.22), grass * (0.5 + 0.5 * vnoise(o * 6.0)));

  gl_FragColor = vec4(underwater(col, vNormal, vWorld), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

const coralVertex = /* glsl */ `
uniform float uTime;
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vColor;
attribute float aSway;

void main() {
  vec3 p = position;
  // Soft things (fans, weed) sway with the swell; hard coral has aSway 0.
  float bend = max(p.y, 0.0);
  p.x += sin(uTime * 1.3 + instanceMatrix[3].x * 0.7) * 0.12 * bend * aSway;
  p.z += cos(uTime * 1.1 + instanceMatrix[3].z * 0.9) * 0.08 * bend * aSway;
  vec4 wp = modelMatrix * instanceMatrix * vec4(p, 1.0);
  vNormal = normalize(mat3(modelMatrix * instanceMatrix) * normal);
  vColor = instanceColor;
  vWorld = wp.xyz;
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

const coralFragment = /* glsl */ `
#define SEABED ${SEABED_DEPTH.toFixed(2)}
${SKY_UNIFORMS}
${NOISE}
${UNDERWATER}
varying vec3 vWorld;
varying vec3 vNormal;
varying vec3 vColor;

void main() {
  vec3 n = normalize(gl_FrontFacing ? vNormal : -vNormal);
  vec2 o = vWorld.xz + uDrift;
  vec3 albedo = vColor * (0.75 + 0.5 * vnoise(o * 5.0 + vWorld.y * 4.0));
  gl_FragColor = vec4(underwater(albedo, n, vWorld), 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

// --- Coral shapes -----------------------------------------------------------

function lumpy(geo, amount, seed) {
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const k = 1 + amount * Math.sin(x * 5.1 + seed) * Math.sin(y * 4.3 + seed * 2) * Math.sin(z * 6.7);
    p.setXYZ(i, x * k, y * k, z * k);
  }
  geo.computeVertexNormals();
  return geo;
}

function merge(parts) {
  const out = [];
  let index = [];
  let offset = 0;
  const pos = [], nor = [];
  for (const g of parts) {
    const gi = g.index ? g.index.array : [...Array(g.attributes.position.count).keys()];
    pos.push(...g.attributes.position.array);
    nor.push(...g.attributes.normal.array);
    index = index.concat(Array.from(gi, (v) => v + offset));
    offset += g.attributes.position.count;
    out.push(g);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  geo.setIndex(index);
  out.forEach((g) => g.dispose());
  return geo;
}

function branching() {
  const parts = [];
  const branch = (x, z, h, lean, r) => {
    const g = new THREE.CylinderGeometry(r * 0.55, r, h, 6, 3);
    g.translate(0, h / 2, 0);
    g.rotateZ(lean);
    g.rotateY(Math.atan2(z, x));
    g.translate(x, 0, z);
    parts.push(g);
    const tip = new THREE.SphereGeometry(r * 0.6, 6, 4);
    tip.translate(0, h, 0);
    tip.rotateZ(lean);
    tip.rotateY(Math.atan2(z, x));
    tip.translate(x, 0, z);
    parts.push(tip);
  };
  for (let i = 0; i < 7; i++) {
    const a = (i / 7) * Math.PI * 2;
    branch(Math.cos(a) * 0.15, Math.sin(a) * 0.15, 0.7 + (i % 3) * 0.25, 0.25 + (i % 2) * 0.2, 0.07);
  }
  branch(0, 0, 1.1, 0, 0.08);
  return merge(parts);
}

function fan() {
  const g = new THREE.CircleGeometry(0.9, 18, 0, Math.PI);
  const p = g.attributes.position;
  for (let i = 0; i < p.count; i++) p.setZ(i, Math.sin(p.getX(i) * 3) * 0.08);
  g.computeVertexNormals();
  return g;
}

function weed() {
  const parts = [];
  for (let i = 0; i < 5; i++) {
    const g = new THREE.PlaneGeometry(0.12, 1.4, 1, 6);
    g.translate(0, 0.7, 0);
    g.rotateY((i / 5) * Math.PI);
    g.translate((i - 2) * 0.12, 0, ((i * 7) % 5 - 2) * 0.1);
    parts.push(g);
  }
  return merge(parts);
}

// Each kind: geometry, how many per tile, size range, colours, sway.
const KINDS = [
  { geo: () => lumpy(new THREE.IcosahedronGeometry(0.6, 3), 0.12, 1), count: 70, size: [0.6, 1.5], squash: 0.6, sway: 0,
    colors: ['#c98a4a', '#b6a25a', '#a77a9a', '#d9b27a'] },
  { geo: branching, count: 80, size: [0.7, 1.6], squash: 1, sway: 0,
    colors: ['#ff7a8a', '#ff9f5a', '#c86bd6', '#f2e4c8', '#5fd0c0'] },
  { geo: fan, count: 45, size: [0.8, 1.8], squash: 1, sway: 1,
    colors: ['#b34aa8', '#e0503f', '#f0a030'] },
  { geo: () => lumpy(new THREE.CylinderGeometry(0.25, 0.32, 0.9, 10, 3, true), 0.08, 3), count: 50, size: [0.6, 1.4], squash: 1, sway: 0,
    colors: ['#e07a3a', '#d4c04a', '#7a5ad8'] },
  { geo: weed, count: 110, size: [0.7, 1.5], squash: 1, sway: 1.6,
    colors: ['#3f7a35', '#6a8f2a', '#2f6a4a'] },
];

// Coral grows in clusters, so scatter around a few cluster centres per tile.
function layout(count, rnd, clusters) {
  const out = [];
  for (let i = 0; i < count; i++) {
    const c = clusters[Math.floor(rnd() * clusters.length)];
    const a = rnd() * Math.PI * 2;
    const r = Math.sqrt(rnd()) * c.r;
    out.push({ x: c.x + Math.cos(a) * r, z: c.z + Math.sin(a) * r });
  }
  return out;
}

export class Reef {
  constructor(scene, shared, waterUniforms) {
    let s = 11;
    const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    const own = {
      uDrift: { value: waterState.drift },
      uShallow: waterUniforms.uShallow,
      uDeep: waterUniforms.uDeep,
      uReveal: { value: 0 },
    };
    this.uniforms = own;
    const uniforms = { ...shared, ...own };

    const bedGeo = new THREE.PlaneGeometry(360, 360, 240, 240);
    bedGeo.rotateX(-Math.PI / 2);
    this.bed = new THREE.Mesh(bedGeo, new THREE.ShaderMaterial({ uniforms, vertexShader: seabedVertex, fragmentShader: seabedFragment }));
    this.bed.position.set(0, -SEABED_DEPTH, CENTER_Z);
    this.bed.frustumCulled = false;
    scene.add(this.bed);

    const clusters = Array.from({ length: 14 }, () => ({ x: rnd() * TILE, z: rnd() * TILE, r: 3 + rnd() * 7 }));
    const coralMat = new THREE.ShaderMaterial({ uniforms, vertexShader: coralVertex, fragmentShader: coralFragment, side: THREE.DoubleSide });
    this.groups = KINDS.map((kind) => {
      const geo = kind.geo();
      geo.setAttribute('aSway', new THREE.Float32BufferAttribute(new Float32Array(geo.attributes.position.count).fill(kind.sway), 1));
      const mesh = new THREE.InstancedMesh(geo, coralMat, kind.count);
      mesh.frustumCulled = false;
      const color = new THREE.Color();
      const items = layout(kind.count, rnd, clusters).map((p, i) => {
        mesh.setColorAt(i, color.set(kind.colors[Math.floor(rnd() * kind.colors.length)]));
        const size = kind.size[0] + rnd() * (kind.size[1] - kind.size[0]);
        return { ...p, size, squash: kind.squash, rot: rnd() * Math.PI * 2, tilt: (rnd() - 0.5) * 0.3 };
      });
      scene.add(mesh);
      return { mesh, items };
    });
    this.m = new THREE.Matrix4();
    this.q = new THREE.Quaternion();
    this.e = new THREE.Euler();
    this.v = new THREE.Vector3();
    this.sc = new THREE.Vector3();
    this.setVisible(false);
  }

  setVisible(on) {
    if (this.visible === on) return;
    this.visible = on;
    this.bed.visible = on;
    for (const g of this.groups) g.mesh.visible = on;
  }

  // reveal: 0 deep ocean (reef hidden), 1 fully shallow.
  update(reveal) {
    this.uniforms.uReveal.value = reveal;
    this.setVisible(reveal > 0.01);
    if (!this.visible) return;
    const { x: dx, y: dz } = waterState.drift;
    for (const { mesh, items } of this.groups) {
      items.forEach((it, i) => {
        // World position of a fixed point on the moving seabed, wrapped into the visible tile.
        const x = THREE.MathUtils.euclideanModulo(it.x - dx + TILE / 2, TILE) - TILE / 2;
        const z = THREE.MathUtils.euclideanModulo(it.z - dz - CENTER_Z + TILE / 2, TILE) - TILE / 2 + CENTER_Z;
        // Sit on the seabed: match the bed shader's height roughly (sunk a little to hide gaps).
        this.v.set(x, -SEABED_DEPTH - 1.0 + bedHeight(x + dx, z + dz) - 0.15, z);
        this.q.setFromEuler(this.e.set(it.tilt, it.rot, it.tilt * 0.5));
        this.sc.set(it.size, it.size * it.squash, it.size);
        mesh.setMatrixAt(i, this.m.compose(this.v, this.q, this.sc));
      });
      mesh.instanceMatrix.needsUpdate = true;
    }
  }
}

// CPU copy of the seabed height (same hash and noise as NOISE in glsl.js) so coral sits on the sand.
function fract(x) { return x - Math.floor(x); }
function hash12(x, y) {
  let a = fract(x * 0.1031), b = fract(y * 0.1031), c = fract(x * 0.1031);
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  a += d; b += d; c += d;
  return fract((a + b) * c);
}
function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash12(ix, iy), b = hash12(ix + 1, iy), c = hash12(ix, iy + 1), d = hash12(ix + 1, iy + 1);
  return (a + (b - a) * ux) + ((c + (d - c) * ux) - (a + (b - a) * ux)) * uy;
}
function fbm(x, y, octaves) {
  let v = 0, a = 0.5;
  for (let i = 0; i < octaves; i++) {
    v += a * vnoise(x, y);
    [x, y] = [1.6 * x - 1.2 * y, 1.2 * x + 1.6 * y];
    a *= 0.5;
  }
  return v;
}
function bedHeight(ox, oz) {
  return fbm(ox * 0.04, oz * 0.04, 3) * 2.2 + vnoise(ox * 0.35, oz * 0.35) * 0.25;
}
