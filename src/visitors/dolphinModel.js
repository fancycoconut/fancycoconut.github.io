import * as THREE from 'three';
import { Sculpt, furCoat } from '../guests/sculpt.js';

// The dolphin itself: one skinned mesh, head towards +x, about 2.3 m long, origin mid-body.
// The body is sculpted; the fins are thin foils with crisp edges, joined into the same mesh.

// Spine joints from the head back, in metres along x.
const SPINE = [['head', 0.6], ['chest', 0.3], ['body', 0], ['aft', -0.25], ['loin', -0.5], ['stock', -0.74], ['tail', -0.93], ['fluke', -1.07]];
const ROOT = 2; // 'body'
const PEC = [0.42, -0.1, 0.135];
const BONES = Object.fromEntries([...SPINE.map(([n]) => n), 'pecL', 'pecR'].map((n, i) => [n, i]));
const EYE = [0.735, 0.0];

function sculpt() {
  const s = new Sculpt();
  const o = (k) => ({ k, fur: 0, region: [1, 0, 0, 0] });
  s.ellipsoid([0.2, 0, 0], [0.62, 0.215, 0.195], o(0));                 // ribcage
  s.ellipsoid([-0.25, 0.012, 0], [0.62, 0.17, 0.13], o(0.1));           // loins
  s.ellipsoid([-0.66, 0.025, 0], [0.4, 0.09, 0.05], o(0.08));         // tail stock, a tall narrow keel
  s.cone([-0.7, 0.025, 0], [-1.1, 0.03, 0], 0.05, 0.026, o(0.05));
  s.ellipsoid([0.66, -0.01, 0], [0.22, 0.15, 0.135], o(0.1));           // head
  s.ellipsoid([0.765, 0.045, 0], [0.115, 0.098, 0.1], o(0.05));         // melon
  s.cone([0.84, -0.012, 0], [1.035, -0.016, 0], 0.046, 0.027, o(0.022)); // upper beak
  s.cone([0.8, -0.05, 0], [1.05, -0.046, 0], 0.043, 0.021, o(0.022));    // lower jaw, a little longer
  s.ellipsoid([-0.03, 0.19, 0], [0.22, 0.05, 0.028], o(0.07));          // the dorsal fin grows out of the back
  s.ellipsoid([0.43, -0.1, 0.12], [0.1, 0.04, 0.05], { ...o(0.05), mirror: true }); // flipper roots
  s.ellipsoid([0.6, 0.158, 0], [0.018, 0.012, 0.02], { sub: true, k: 0.012 }); // blowhole
  return s;
}

// A fin: at(u) gives the leading and trailing edge, thickness, and which way the thickness points.
function foil(at, stations = 18) {
  const HALF = [[0, 0], [0.025, 0.42], [0.1, 0.8], [0.25, 1], [0.45, 0.88], [0.7, 0.46], [0.9, 0.12], [1, 0]];
  const ring = [...HALF.map(([c, t]) => [c, t]), ...HALF.slice(1, -1).reverse().map(([c, t]) => [c, -t])];
  const pos = [], idx = [], n = ring.length;
  for (let i = 0; i <= stations; i++) {
    const { le, te, thick, up } = at(i / stations);
    for (const [c, t] of ring) for (let k = 0; k < 3; k++) pos.push(le[k] + (te[k] - le[k]) * c + up[k] * t * thick);
    if (i < stations) for (let j = 0; j < n; j++) {
      const a = i * n + j, b = i * n + ((j + 1) % n);
      idx.push(a, b, a + n, b, b + n, a + n);
    }
  }
  // Make the faces point outward whichever way this fin was laid out: a closed fin has positive volume.
  let vol = 0;
  const v = (i) => new THREE.Vector3().fromArray(pos, i * 3);
  const o = v(0);
  for (let i = 0; i < idx.length; i += 3) vol += v(idx[i]).sub(o).dot(v(idx[i + 1]).sub(o).cross(v(idx[i + 2]).sub(o)));
  if (vol < 0) idx.reverse();
  return { pos, idx };
}

const dorsal = () => foil((u) => ({
  le: [0.15 - 0.42 * Math.pow(u, 1.55), 0.17 + 0.27 * u, 0],
  te: [-0.21 + 0.1 * Math.sin(Math.PI * u) - 0.06 * u - 0.004, 0.17 + 0.27 * u - 0.012 * Math.sin(Math.PI * u), 0],
  thick: 0.024 * Math.pow(1 - u, 0.7) + 0.003,
  up: [0, 0, 1],
}));

const fluke = (s) => foil((u) => ({
  le: [-1.0 - 0.3 * Math.pow(u, 1.6), 0.03 - 0.02 * u * u, s * 0.31 * u],
  te: [-1.2 + 0.055 * Math.sin(Math.PI * u) - 0.105 * u + 0.05 * Math.pow(1 - u, 7), 0.03 - 0.02 * u * u, s * 0.31 * u], // notch in the middle
  thick: 0.02 * Math.pow(1 - u, 0.8) + 0.0025,
  up: [0, 1, 0],
}));

function flipper(s) {
  const out = new THREE.Vector3(0, -0.62, s * 0.78);
  const up = new THREE.Vector3(1, 0, 0).cross(out).normalize().toArray();
  return foil((u) => {
    const at = (x) => [PEC[0] + x, PEC[1] + 0.015 + out.y * 0.3 * u, s * (PEC[2] - 0.025) + out.z * 0.3 * u];
    return { le: at(0.085 - 0.27 * Math.pow(u, 1.8)), te: at(-0.085 + 0.045 * Math.sin(Math.PI * u) - 0.103 * u), thick: 0.017 * Math.pow(1 - u, 0.7) + 0.003, up };
  });
}

// Join the fins to the sculpted body and give every vertex its bones.
function assemble(body) {
  const pos = [...body.attributes.position.array], nor = [...body.attributes.normal.array], idx = [...body.index.array];
  const region = [...body.attributes.region.array], aux = [...body.attributes.aux.array];
  const pecOf = new Map(); // vertex -> [bone, weight]
  const add = ({ pos: p, idx: ix }, bone) => {
    const base = pos.length / 3;
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(p, 3));
    g.setIndex(ix);
    g.computeVertexNormals();
    pos.push(...p); nor.push(...g.attributes.normal.array); idx.push(...ix.map((i) => i + base));
    for (let i = 0; i < p.length / 3; i++) {
      region.push(0, 1, 0, 0); aux.push(0, 0, 1, 0);
      if (bone) pecOf.set(base + i, [BONES[bone], THREE.MathUtils.smoothstep(Math.abs(p[i * 3 + 2]), 0.12, 0.17)]);
    }
  };
  add(dorsal()); add(fluke(1)); add(fluke(-1)); add(flipper(1), 'pecL'); add(flipper(-1), 'pecR');

  const count = pos.length / 3, skinIndex = [], skinWeight = [];
  // Middle of the stretch each spine bone carries; vertices blend between neighbours.
  const mid = SPINE.map(([, x], i) => (i < ROOT ? x + 0.13 : i === ROOT ? 0.02 : x - 0.09));
  for (let v = 0; v < count; v++) {
    const x = pos[v * 3];
    let i = 0;
    while (i < mid.length - 1 && x < mid[i + 1]) i++;
    const j = Math.min(i + 1, mid.length - 1);
    const w = i === j ? 0 : THREE.MathUtils.clamp((mid[i] - x) / (mid[i] - mid[j]), 0, 1);
    const [pec, pw] = pecOf.get(v) ?? [0, 0];
    skinIndex.push(i, j, pec, 0);
    skinWeight.push((1 - w) * (1 - pw), w * (1 - pw), pw, 0);
  }
  const g = new THREE.BufferGeometry();
  const f32 = (name, a, n) => g.setAttribute(name, new THREE.Float32BufferAttribute(a, n));
  f32('position', pos, 3); f32('normal', nor, 3); f32('region', region, 4); f32('aux', aux, 4); f32('skinWeight', skinWeight, 4);
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
  g.setIndex(idx);
  body.dispose();
  return g;
}

// ---------- skin ----------
// Colours are sRGB, painted in the bind pose. Two kinds: the grey bottlenose, and the common
// dolphin with its tan and grey hourglass crossing under the dorsal fin.
const SKIN_GLSL = (common) => /* glsl */ `
float line(float d, float w) { return 1.0 - smoothstep(w * 0.5, w, abs(d)); }

vec3 coat(vec3 p, vec3 n, vec4 region, vec4 aux) {
  float wob = fbm(p * vec3(4.0, 7.0, 7.0)) * 0.018;
  float y = p.y + wob;
  vec3 col;
  ${common ? `
  vec3 dark = vec3(0.13, 0.15, 0.18);
  float v = max(0.0, 1.0 - abs(p.x + 0.02) / 0.46);
  float cape = 0.085 - 0.15 * v + 0.05 * smoothstep(0.45, 0.75, p.x);
  float under = -0.075 + 0.02 * v + 0.05 * smoothstep(-0.35, -0.8, p.x);
  vec3 panel = mix(vec3(0.52, 0.57, 0.61), vec3(0.8, 0.7, 0.5), smoothstep(-0.07, 0.03, p.x + wob));
  col = mix(vec3(0.93, 0.92, 0.89), panel, smoothstep(under - 0.018, under + 0.018, y));
  col = mix(col, dark, smoothstep(cape - 0.012, cape + 0.012, y));` : `
  vec3 dark = vec3(0.27, 0.32, 0.37);
  float cape = 0.075 - 0.05 * exp(-pow((p.x + 0.05) / 0.35, 2.0));
  col = mix(vec3(0.87, 0.83, 0.81), vec3(0.55, 0.6, 0.64), smoothstep(-0.12, -0.03, y - 0.05 * smoothstep(-0.3, -0.8, p.x) * -1.0));
  col = mix(col, dark, smoothstep(cape - 0.05, cape + 0.04, y));
  // A paler blaze sweeping up over the shoulder.
  float blaze = exp(-pow((p.x - 0.34 + (p.y - 0.05) * 1.6) / 0.09, 2.0)) * smoothstep(-0.05, 0.05, p.y) * smoothstep(0.17, 0.1, p.y);
  col = mix(col, vec3(0.6, 0.65, 0.69), blaze * 0.5);`}
  // Head: dark lips, the line of the smile, a patch round the eye and stripes from it.
  float side = smoothstep(0.02, 0.05, abs(p.z));
  vec2 e = p.xy - vec2(${EYE[0]}, ${EYE[1].toFixed(3)});
  float smile = -0.031 + 0.022 * smoothstep(0.86, 0.77, p.x);
  float lips = smoothstep(0.765, 0.785, p.x);
  col = mix(col, dark, smoothstep(0.86, 0.9, p.x) * smoothstep(-0.034, -0.02, p.y) * ${common ? '0.95' : '0.6'});
  col = mix(col, dark * 0.9, line(p.y - smile, 0.012) * lips * 0.6);
  col = mix(col, vec3(0.05), line(p.y - smile, 0.0045) * lips);
  col = mix(col, dark * 0.75, smoothstep(0.046, 0.024, length(e * vec2(0.75, 1.0))) * side * ${common ? '1.0' : '0.6'});
  col = mix(col, dark, line(p.y - 0.004 - e.x * 0.06, 0.011) * step(0.0, e.x) * smoothstep(0.17, 0.11, e.x) * side * ${common ? '0.85' : '0.45'});
  float toFin = line(p.y - mix(-0.1, ${common ? '-0.045' : '-0.01'}, smoothstep(0.45, 0.72, p.x)), ${common ? '0.024' : '0.03'}) * smoothstep(0.42, 0.47, p.x) * smoothstep(0.8, 0.72, p.x) * side;
  col = mix(col, dark, toFin * ${common ? '0.9' : '0.35'});
  // Blowhole: a dark crescent.
  float bh = length((p.xz - vec2(0.602, 0.0)) / vec2(0.013, 0.021));
  col = mix(col, vec3(0.04), smoothstep(1.2, 0.75, bh) * smoothstep(0.3, 0.7, n.y));
  // Old tooth rakes: bundles of fine pale scratches here and there.
  float patchy = smoothstep(0.25, 0.5, vnoise(p * vec3(5.0, 7.0, 7.0) + 4.0));
  float rake = smoothstep(0.55, 0.75, vnoise(vec3(p.x * 14.0, (p.y + p.x * 0.3) * 150.0, p.z * 20.0)));
  col = mix(col, col + 0.16, rake * patchy * smoothstep(-0.08, 0.05, p.y) * 0.6);
  col *= 1.0 + 0.07 * fbm(p * 16.0);
  // Fins: dark, with paler middles and thin worn trailing edges.
  vec3 fin = dark * (0.88 + 0.16 * fbm(p * 14.0));
  if (p.y > 0.15) fin = mix(fin, dark * 1.5, 0.45 * exp(-pow((p.x + 0.07) / 0.06, 2.0)) * smoothstep(0.42, 0.28, p.y));
  if (p.x < -0.95 && n.y < 0.0) fin = mix(fin, vec3(0.62, 0.66, 0.69), ${common ? '0.35' : '0.5'} * smoothstep(0.3, 0.1, abs(p.z)));
  return mix(col, fin, region.y);
}
`;

const OPTS = { min: [-1.18, -0.26, -0.24], max: [1.1, 0.28, 0.24], cell: 0.0115, bones: BONES, ao: 0.012 };
let geometry = null;
let preparing = null;
let eyeZ = 0.12;

// Built once, a few milliseconds a frame, and shared by every dolphin after that.
export function prepareDolphins() {
  preparing ??= (async () => {
    const s = sculpt();
    const body = await s.buildAsync(OPTS);
    for (eyeZ = 0; Sculpt.field(s.prims, ...EYE, eyeZ) < 0;) eyeZ += 0.001; // where the eye meets the skin
    geometry = assemble(body);
  })();
  return preparing;
}

// One dolphin. pose.bend holds each spine joint's pitch relative to the one before it.
export function createDolphin(common) {
  const bones = SPINE.map(([name]) => Object.assign(new THREE.Bone(), { name }));
  const root = bones[ROOT];
  for (let i = ROOT - 1; i >= 0; i--) { bones[i].position.x = SPINE[i][1] - SPINE[i + 1][1]; bones[i + 1].add(bones[i]); }
  for (let i = ROOT + 1; i < bones.length; i++) { bones[i].position.x = SPINE[i][1] - SPINE[i - 1][1]; bones[i - 1].add(bones[i]); }
  const pecs = [1, -1].map((s) => {
    const b = new THREE.Bone();
    b.position.set(PEC[0] - SPINE[1][1], PEC[1], s * PEC[2]);
    bones[1].add(b);
    return b;
  });
  root.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton([...bones, ...pecs]);
  const coat = furCoat(geometry, skeleton, root, {
    coatGLSL: SKIN_GLSL(common), shells: 0, roughness: 0.38, rim: 0.12, ao: 0.6,
    physical: { clearcoat: 1, clearcoatRoughness: 0.1 }, // wet
  });

  const eyeGeo = new THREE.SphereGeometry(0.0135, 14, 10);
  const eyeMat = new THREE.MeshPhysicalMaterial({ color: '#120d0a', roughness: 0.08, clearcoat: 1 });
  for (const s of [1, -1]) {
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.set(EYE[0] - SPINE[0][1], EYE[1], s * (eyeZ - 0.006));
    bones[0].add(eye);
  }
  return {
    group: coat.group,
    joints: SPINE.map(([, x], i) => ({ bone: bones[i], x })),
    rootIndex: ROOT,
    pecs,
    sheen: coat.light,
    dispose() {
      eyeGeo.dispose(); eyeMat.dispose(); skeleton.dispose();
      for (const m of coat.meshes) m.material.dispose(); // the geometry is kept for the next pod
    },
  };
}
