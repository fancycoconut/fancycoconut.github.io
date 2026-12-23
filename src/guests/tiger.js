import * as THREE from 'three';
import { sampleWater } from '../waves.js';
import { ease, lerp, lerpAngle, mix, bezier, window01, raftToWorld, disposeTree, canvasTexture } from './util.js';
import { Sculpt, furCoat } from './sculpt.js';

const DECK = 0.14;
// Raft-local spots: in the water off the front edge, standing on deck, lying along the raft.
const BOARD = new THREE.Vector3(0.55, -0.62, 1.75);
const STEP_ON = new THREE.Vector3(0.55, DECK, 0.55);
const LIE_AT = new THREE.Vector3(0.12, DECK, 0.47);
const LIE_YAW = -0.25; // head toward +x, turned a little to the viewer
const REST_SECONDS = 45;
const SWIM_SPEED = 1.2;

// ---------- skeleton ----------
// Bind pose: standing square, head toward +x, origin at the middle of the body (0.6 m off the ground).
// Each leg has four bones: upper, lower, foot (metacarpus / metatarsus with the hock behind) and toes.
const LEG_JOINTS = {
  front: [[0.34, -0.02], [0.29, -0.29], [0.31, -0.53], [0.33, -0.575]],
  hind: [[-0.47, 0.0], [-0.33, -0.27], [-0.53, -0.45], [-0.5, -0.575]],
};
const LEG_Z = 0.125;
const LEGS = [['FL', 'front', 1], ['FR', 'front', -1], ['RL', 'hind', 1], ['RR', 'hind', -1]];
const TAIL_ROOT = [-0.62, 0.09];
const TAIL_SEGS = 8;
const TAIL_LEN = 0.1;
const NECK_AT = [0.42, 0.08];
const NOSE_C = [0.935, 0.097, 0];
const NOSE_R = [0.02, 0.022, 0.031];
const HEAD_AT = [0.62, 0.13];
const EYE = [0.822, 0.143, 0.058];

function skeleton() {
  const bones = [];
  const index = {};
  const bone = (name, parent, x, y, z = 0) => {
    const b = new THREE.Bone();
    b.name = name;
    // Positions are given in body space; store them relative to the parent.
    const world = new THREE.Vector3(x, y, z);
    b.userData.bind = world;
    if (parent) { b.position.copy(world).sub(parent.userData.bind); parent.add(b); } else b.position.copy(world);
    index[name] = bones.length;
    bones.push(b);
    return b;
  };
  const body = bone('body', null, 0, 0);
  const neck = bone('neck', body, ...NECK_AT);
  const head = bone('head', neck, ...HEAD_AT);
  const legs = LEGS.map(([id, kind, side]) => {
    const j = LEG_JOINTS[kind];
    let parent = body;
    return j.map(([x, y], i) => (parent = bone(`${id}${i}`, parent, x, y, side * LEG_Z)));
  });
  const tail = [];
  let parent = body;
  for (let i = 0; i < TAIL_SEGS; i++) {
    parent = bone(`tail${i}`, parent, TAIL_ROOT[0] - i * TAIL_LEN, TAIL_ROOT[1]);
    tail.push(parent);
  }
  body.updateMatrixWorld(true);
  return { bones, index, body, neck, head, legs, tail, skeleton: new THREE.Skeleton(bones) };
}

// ---------- the sculpt ----------
const R_BODY = [1, 0, 0, 0], R_HEAD = [0, 1, 0, 0], R_LEG = [0, 0, 1, 0], R_TAIL = [0, 0, 0, 1];

function sculpt() {
  const s = new Sculpt();
  const body = (c, r, o = {}) => s.ellipsoid(c, r, { region: R_BODY, fur: 0.014, k: 0.06, ...o });
  // Torso: deep ribcage and chest, a lighter waist with the loose belly skin, then the rump.
  body([0.14, -0.03, 0], [0.34, 0.215, 0.17], { k: 0 });
  body([0.3, -0.12, 0], [0.16, 0.15, 0.125]);
  body([-0.22, -0.03, 0], [0.3, 0.17, 0.155], { k: 0.08 });
  body([-0.28, -0.13, 0], [0.2, 0.07, 0.115], { fur: 0.024 });
  body([-0.5, 0.045, 0], [0.17, 0.145, 0.14]);
  body([0.3, 0.135, 0], [0.18, 0.075, 0.105]);                                     // withers
  body([0.31, 0.03, 0.1], [0.15, 0.17, 0.07], { rot: [0, 0, -0.35], mirror: true, bone: [['body', 0.6], ['FL0', 0.4]] }); // shoulder blades
  // Neck and the thick ruff under it.
  s.cone([0.36, 0.05, 0], [0.62, 0.125, 0], 0.15, 0.12, { region: R_BODY, fur: 0.022, k: 0.07, bone: [['body', 0.35], ['neck', 0.65]] });
  s.ellipsoid([0.52, -0.04, 0], [0.12, 0.1, 0.1], { region: R_BODY, fur: 0.03, k: 0.07, bone: 'neck' });

  // Forelegs: heavy upper arm and forearm, a big round paw with four toes.
  const leg = (o) => ({ region: R_LEG, fur: 0.01, mirror: true, ...o });
  const z = LEG_Z;
  s.cone([0.355, -0.01, z - 0.01], [0.29, -0.27, z], 0.085, 0.064, leg({ bone: 'FL0', k: 0.06, aux: [1, 0.15] }));
  s.ellipsoid([0.3, -0.12, z], [0.075, 0.12, 0.065], leg({ bone: 'FL0', k: 0.04, aux: [1, 0.2] }));
  s.ellipsoid([0.262, -0.282, z], [0.04, 0.042, 0.045], leg({ bone: 'FL1', k: 0.03, aux: [1, 0.4] }));
  s.cone([0.29, -0.29, z], [0.312, -0.5, z], 0.062, 0.046, leg({ bone: 'FL1', k: 0.03, aux: [1, 0.55] }));
  s.ellipsoid([0.31, -0.35, z], [0.055, 0.08, 0.052], leg({ bone: 'FL1', k: 0.03, aux: [1, 0.5] }));
  s.cone([0.312, -0.5, z], [0.33, -0.56, z], 0.046, 0.046, leg({ bone: 'FL2', k: 0.02, aux: [1, 0.8] }));
  s.ellipsoid([0.36, -0.578, z], [0.075, 0.032, 0.062], leg({ bone: 'FL3', k: 0.025, fur: 0.006, aux: [1, 1] }));
  for (let i = 0; i < 4; i++) s.ellipsoid([0.42, -0.583, z + (i - 1.5) * 0.03], [0.03, 0.025, 0.022], leg({ bone: 'FL3', k: 0.012, fur: 0.005, aux: [1, 1] }));
  // Hind legs: broad flat thigh, the gaskin and calf, the hock, a long foot.
  s.ellipsoid([-0.42, -0.1, z - 0.01], [0.17, 0.2, 0.075], leg({ rot: [0, 0, 0.4], bone: [['RL0', 0.8], ['body', 0.2]], k: 0.06, aux: [0, 0.1], region: [0.5, 0, 0.5, 0] }));
  s.cone([-0.45, -0.05, z], [-0.33, -0.27, z], 0.1, 0.06, leg({ bone: 'RL0', k: 0.05, aux: [0, 0.25] }));
  s.cone([-0.33, -0.27, z], [-0.53, -0.45, z], 0.058, 0.036, leg({ bone: 'RL1', k: 0.03, aux: [0, 0.55] }));
  s.ellipsoid([-0.42, -0.34, z], [0.075, 0.048, 0.05], leg({ rot: [0, 0, 0.75], bone: 'RL1', k: 0.03, aux: [0, 0.5] }));
  s.ellipsoid([-0.555, -0.44, z], [0.03, 0.035, 0.03], leg({ bone: 'RL2', k: 0.02, aux: [0, 0.7] }));
  s.cone([-0.53, -0.45, z], [-0.5, -0.56, z], 0.035, 0.036, leg({ bone: 'RL2', k: 0.02, aux: [0, 0.85] }));
  s.ellipsoid([-0.47, -0.58, z], [0.065, 0.028, 0.052], leg({ bone: 'RL3', k: 0.025, fur: 0.006, aux: [0, 1] }));
  for (let i = 0; i < 4; i++) s.ellipsoid([-0.42, -0.585, z + (i - 1.5) * 0.026], [0.026, 0.022, 0.02], leg({ bone: 'RL3', k: 0.012, fur: 0.005, aux: [0, 1] }));

  // Tail: tapering, with a thicker brush of black fur at the tip.
  s.cone([-0.56, 0.08, 0], [TAIL_ROOT[0], TAIL_ROOT[1], 0], 0.06, 0.05, { region: R_TAIL, fur: 0.014, k: 0.06, bone: [['body', 0.6], ['tail0', 0.4]], aux: [0, 0] });
  for (let i = 0; i < TAIL_SEGS; i++) {
    const x0 = TAIL_ROOT[0] - i * TAIL_LEN;
    const r0 = 0.05 - 0.0032 * i;
    s.cone([x0, TAIL_ROOT[1], 0], [x0 - TAIL_LEN, TAIL_ROOT[1], 0], r0, r0 - 0.0032, {
      region: R_TAIL, fur: i >= 6 ? 0.022 : 0.014, k: 0.02, bone: `tail${i}`, aux: [0, (i + 0.5) / TAIL_SEGS],
    });
  }
  s.ellipsoid([TAIL_ROOT[0] - TAIL_SEGS * TAIL_LEN, TAIL_ROOT[1], 0], [0.035, 0.026, 0.026], { region: R_TAIL, fur: 0.025, k: 0.02, bone: `tail${TAIL_SEGS - 1}`, aux: [0, 1] });

  // Head: a big round skull, broad cheeks with a ruff of long fur, short wide muzzle.
  const head = (c, r, o = {}) => s.ellipsoid(c, r, { region: R_HEAD, fur: 0.008, k: 0.04, bone: 'head', ...o });
  head([0.71, 0.16, 0], [0.135, 0.125, 0.12]);                                       // domed skull
  head([0.63, 0.13, 0], [0.08, 0.11, 0.11], { k: 0.06, bone: [['head', 0.6], ['neck', 0.4]], fur: 0.012 });
  head([0.78, 0.085, 0.078], [0.09, 0.08, 0.07], { mirror: true });                    // cheekbones
  head([0.7, 0.05, 0.115], [0.09, 0.1, 0.055], { mirror: true, rot: [0, 0.3, 0], k: 0.05, fur: 0.04, aux: [1, 0] }); // cheek ruff
  head([0.855, 0.06, 0], [0.085, 0.075, 0.085]);                                      // muzzle
  s.cone([0.77, 0.17, 0], [0.915, 0.105, 0], 0.058, 0.04, { region: R_HEAD, fur: 0.005, k: 0.04, bone: 'head' }); // broad nose bridge
  head([0.895, 0.05, 0.04], [0.05, 0.045, 0.045], { mirror: true, k: 0.025, fur: 0.005 }); // whisker pads
  head(NOSE_C, NOSE_R, { k: 0.015, fur: 0 });                                          // nose leather
  head([0.84, -0.015, 0], [0.07, 0.035, 0.055], { k: 0.03 });                          // chin
  head([0.79, 0.177, 0.056], [0.04, 0.022, 0.035], { mirror: true, k: 0.03 });         // brows
  s.ellipsoid(EYE, [0.025, 0.023, 0.025], { sub: true, mirror: true, k: 0.012 });      // eye sockets
  head([0.665, 0.262, 0.088], [0.017, 0.042, 0.042], { mirror: true, rot: [-0.35, 0.25, 0], k: 0.02, fur: 0.003, aux: [0, 1] }); // ears
  return s;
}

// The coat, as a function of the bind-pose point and normal. Colours are sRGB.
const COAT_GLSL = /* glsl */ `
const vec3 RUST = vec3(0.74, 0.34, 0.09);
const vec3 ORANGE = vec3(0.87, 0.52, 0.2);
const vec3 PALE = vec3(0.93, 0.74, 0.5);
const vec3 CREAM = vec3(0.96, 0.91, 0.8);
const vec3 BLACK = vec3(0.055, 0.042, 0.035);

// 1 inside the stripe centred on each whole number of phi, half-width w (0..1 of the spacing).
float band(float phi, float w) {
  float d = abs(fract(phi + 0.5) - 0.5) * 2.0;
  float aa = fwidth(phi) * 1.5 + 0.06;
  return 1.0 - smoothstep(w - aa, w + aa, d);
}

vec3 bodyCoat(vec3 p, vec3 n) {
  float belly = smoothstep(-0.2, -0.65, n.y) * smoothstep(0.0, -0.1, p.y);
  vec3 col = mix(ORANGE, RUST, smoothstep(0.25, 0.95, n.y));
  col = mix(col, PALE, smoothstep(0.0, -0.5, n.y) * 0.6);
  col = mix(col, CREAM, belly);
  // Stripes run from the spine down the flanks, sweeping back over the hips and forward over the shoulders.
  float phi = p.x * 11.0 + fbm(p * vec3(2.5, 5.0, 5.0)) * 1.0 + vnoise(p * 19.0) * 0.14;
  float drop = 0.18 - p.y;
  phi += drop * 2.6 * smoothstep(-0.2, -0.55, p.x) - drop * 1.5 * smoothstep(0.12, 0.38, p.x);
  float id = floor(phi + 0.5);
  float w = mix(0.17, 0.36, smoothstep(-0.1, 0.9, n.y)) * (0.6 + 0.7 * (vnoise(vec3(id * 3.7, p.y * 5.0, p.z * 5.0)) * 0.5 + 0.5));
  // Stripes break up and fork on the way down, tapering to points where they break.
  float brk = vnoise(vec3(id * 5.3, p.y * 8.0, p.z * 8.0)) + vnoise(vec3(id * 1.7, p.y * 20.0, p.z * 20.0)) * 0.25;
  w *= smoothstep(-0.45, 0.05, brk);
  float dark = band(phi, w);
  float core = band(phi, w * 0.3) * step(0.25, vnoise(vec3(id * 2.1, 3.0, p.y * 2.0)));
  dark *= 1.0 - core * 0.9;
  dark *= mix(1.0, 0.55, smoothstep(0.42, 0.58, p.x));
  return mix(col, BLACK, dark);
}

vec3 legCoat(vec3 p, vec3 n, float front, float along) {
  float inner = smoothstep(0.1, 0.7, -n.z * sign(p.z));
  vec3 col = mix(ORANGE, PALE, along * 0.7);
  col = mix(col, CREAM, max(inner * 0.85, smoothstep(0.8, 1.0, along) * 0.5));
  float phi = p.y * 12.5 + p.x * mix(3.0, 0.0, front) + fbm(p * 6.0) * 0.6;
  float id = floor(phi + 0.5);
  float w = 0.22 * (0.7 + 0.6 * (vnoise(vec3(id * 2.3, 1.0, p.z)) * 0.5 + 0.5));
  float brk = smoothstep(-0.15, 0.1, vnoise(vec3(id * 4.1, p.x * 14.0, p.z * 14.0)));
  float amt = mix(1.0, 0.7, front) * (1.0 - smoothstep(0.55, 0.8, along));
  amt *= mix(1.0, smoothstep(0.35, -0.45, n.x), front); // forelegs: stripes on the back and inside only
  return mix(col, BLACK, band(phi, w) * brk * amt);
}

vec3 tailCoat(vec3 p, vec3 n, float along) {
  vec3 col = mix(ORANGE, RUST, smoothstep(0.0, 0.9, n.y) * 0.6);
  col = mix(col, CREAM, smoothstep(-0.3, -0.8, n.y) * (1.0 - along) * 0.8);
  float phi = -p.x * 8.0 + vnoise(p * 10.0) * 0.25;
  float dark = band(phi, mix(0.22, 0.5, along)) * smoothstep(0.05, 0.2, along);
  dark = max(dark, smoothstep(0.87, 0.9, along));
  return mix(col, BLACK, dark);
}

vec3 headCoat(vec3 p, vec3 n, float ruff, float ear) {
  vec3 q = vec3(p.x, p.y, abs(p.z)); // faces are symmetric
  vec3 nq = vec3(n.x, n.y, n.z * sign(p.z));
  vec3 col = mix(ORANGE, RUST, smoothstep(0.5, 1.0, n.y) * 0.5);
  float de = distance(q, vec3(${EYE[0]}, ${EYE[1]}, ${EYE[2]}));
  // White: whisker pads and muzzle (not the bridge of the nose), chin, the ruff, around the eyes.
  float bridge = smoothstep(0.035, 0.022, q.z) * smoothstep(0.07, 0.085, q.y);
  float white = smoothstep(0.095, 0.08, q.y) * smoothstep(0.81, 0.845, q.x) * (1.0 - bridge);
  white = max(white, smoothstep(0.035, 0.0, q.y) * smoothstep(0.66, 0.74, q.x));
  white = max(white, ruff * smoothstep(0.14, 0.06, q.y));
  float side = smoothstep(-0.1, 0.4, nq.z) * step(0.03, q.z);
  float wob = vnoise(q * 60.0) * 0.25;
  white = max(white, smoothstep(1.0, 0.6, length((q.xy - vec2(0.805, 0.172)) / vec2(0.026, 0.012)) + wob) * side); // over the eyes
  white = max(white, smoothstep(1.0, 0.55, length((q.xy - vec2(0.81, 0.103)) / vec2(0.045, 0.03)) + wob) * side);  // cheeks under the eyes
  white = max(white, smoothstep(0.012, 0.0, abs(de - 0.033)) * 0.85);                     // pale ring round the eye
  col = mix(col, CREAM, white);
  float dark = 0.0;
  // Rows of small dark spots where the whiskers grow.
  vec2 wq = vec2(q.x * 120.0 + floor(q.y * 120.0) * 0.5, q.y * 120.0);
  float spots = smoothstep(0.26, 0.12, length(fract(wq) - 0.5)) * smoothstep(0.855, 0.875, q.x) * smoothstep(0.07, 0.058, q.y) * step(0.03, q.y) * step(0.035, q.z);
  dark = max(dark, spots * 0.7);
  // Black rim around the eye, and the line from its outer corner.
  dark = max(dark, smoothstep(0.029, 0.025, de));
  dark = max(dark, smoothstep(0.006, 0.002, abs(q.y - 0.135 + (0.8 - q.x) * 0.4)) * smoothstep(0.81, 0.79, q.x) * smoothstep(0.73, 0.77, q.x));
  // Forehead: rows of short marks either side of the midline.
  float fphi = q.x * 38.0 + vnoise(q * 30.0) * 0.3;
  float fw = smoothstep(0.075, 0.02, q.z + vnoise(vec3(floor(fphi + 0.5) * 3.1, 0.0, 0.0)) * 0.02) * smoothstep(0.25, 0.6, n.y) * smoothstep(0.64, 0.68, q.x) * smoothstep(0.8, 0.76, q.x);
  dark = max(dark, band(fphi, 0.32) * fw * step(0.008, q.z));
  // Cheek stripes, slanting back across the ruff.
  float cphi = (q.y + (q.x - 0.7) * 0.9) * 26.0 + vnoise(q * 25.0) * 0.25;
  float cw = smoothstep(0.35, 0.6, abs(nq.z)) * smoothstep(0.6, 0.66, q.x) * smoothstep(0.78, 0.72, q.x) * step(0.0, q.y);
  dark = max(dark, band(cphi, 0.26) * cw);
  // Ears: pale inside, black backs with a white spot, dark rim.
  float back = smoothstep(0.15, -0.25, nq.x);
  vec3 earCol = mix(PALE, BLACK, back);
  earCol = mix(earCol, CREAM, back * smoothstep(0.02, 0.011, distance(q.yz, vec2(0.262, 0.092))));
  earCol = mix(earCol, BLACK, smoothstep(0.3, 0.05, abs(nq.x)) * 0.7);
  col = mix(col, earCol, ear);
  dark *= 1.0 - ear;
  // Nose leather, dark lips, the line down from the nose.
  vec3 nd = (q - vec3(${NOSE_C})) / vec3(${NOSE_R});
  float nose = smoothstep(1.35, 1.1, length(nd)) * smoothstep(0.0, 0.3, n.x);
  col = mix(col, vec3(0.82, 0.54, 0.5), nose);
  dark = max(dark, smoothstep(1.45, 1.3, length(nd)) * (1.0 - nose) * smoothstep(0.0, 0.3, n.x) * 0.7);
  dark = max(dark, smoothstep(0.006, 0.002, abs(q.y - 0.014 - (q.x - 0.88) * 0.25)) * smoothstep(0.8, 0.84, q.x));
  dark = max(dark, smoothstep(0.004, 0.0015, q.z) * smoothstep(0.9, 0.92, q.x) * step(q.y, 0.075) * step(0.015, q.y));
  return mix(col, BLACK, dark);
}

vec3 coat(vec3 p, vec3 n, vec4 region, vec4 aux) {
  vec3 c = bodyCoat(p, n) * region.x;
  c += headCoat(p, n, aux.x, aux.y) * region.y;
  c += legCoat(p, n, aux.x, aux.y) * region.z;
  c += tailCoat(p, n, aux.y) * region.w;
  return c / max(region.x + region.y + region.z + region.w, 1e-3);
}
`;

function eyeTexture() {
  return canvasTexture(128, (g, s) => {
    const c = s / 2;
    const iris = g.createRadialGradient(c, c, s * 0.08, c, c, s * 0.5);
    iris.addColorStop(0, '#6b5a16');
    iris.addColorStop(0.3, '#c99a2a');
    iris.addColorStop(0.75, '#d9a535');
    iris.addColorStop(0.92, '#7d5a14');
    iris.addColorStop(1, '#1b1206');
    g.fillStyle = iris;
    g.fillRect(0, 0, s, s);
    // Fibres radiating out from the pupil.
    g.globalAlpha = 0.25;
    for (let i = 0; i < 90; i++) {
      const a = Math.random() * Math.PI * 2;
      g.strokeStyle = Math.random() < 0.5 ? '#f2d070' : '#5a3a0a';
      g.beginPath();
      g.moveTo(c + Math.cos(a) * s * 0.14, c + Math.sin(a) * s * 0.14);
      g.lineTo(c + Math.cos(a) * s * 0.44, c + Math.sin(a) * s * 0.44);
      g.stroke();
    }
    g.globalAlpha = 1;
    g.fillStyle = '#050403';
    g.beginPath();
    g.arc(c, c, s * 0.16, 0, Math.PI * 2); // tigers have round pupils
    g.fill();
  });
}

// The sculpted geometry is built once (in the background, see prepare) and shared by every visit.
const bare = (x, y, z, c, r) => THREE.MathUtils.smoothstep(Math.hypot(x - c[0], y - c[1], Math.abs(z) - c[2]), r, r * 1.6);
const SCULPT_OPTS = {
  min: [-1.5, -0.62, -0.27], max: [1.0, 0.33, 0.27], cell: 0.0085,
  bones: skeleton().index,
  furScale: (x, y, z) => bare(x, y, z, EYE, 0.03) * bare(x, y, z, NOSE_C, 0.035),
};
let geometry = null;
let preparing = null;
function prepare() {
  if (geometry) return Promise.resolve();
  preparing ??= sculpt().buildAsync(SCULPT_OPTS).then((g) => { geometry ??= g; });
  return preparing;
}

function build() {
  const rig = skeleton();
  geometry ??= sculpt().build(SCULPT_OPTS);
  const coat = furCoat(geometry, rig.skeleton, rig.body, { coatGLSL: COAT_GLSL, shells: 10, density: 330 });

  // Eyes: a glossy amber ball in each socket, looking forward and a little out.
  const eyeMat = new THREE.MeshPhysicalMaterial({ map: eyeTexture(), roughness: 0.25, clearcoat: 1, clearcoatRoughness: 0.05, emissive: '#b8c040', emissiveIntensity: 0 });
  const eyeGeo = new THREE.SphereGeometry(0.021, 20, 14);
  { // Map the iris straight onto the front (+z) of the ball.
    const p = eyeGeo.attributes.position, uv = eyeGeo.attributes.uv;
    for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 0.042 + 0.5, p.getY(i) / 0.042 + 0.5);
  }
  for (const side of [1, -1]) {
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.set(EYE[0] - HEAD_AT[0] - 0.004, EYE[1] - HEAD_AT[1], side * EYE[2]);
    eye.rotation.set(-0.1, Math.PI / 2 - side * 0.28, 0);
    rig.head.add(eye);
  }
  // Whiskers: long white curves from the whisker pads.
  const wp = [];
  for (const side of [1, -1]) {
    for (let i = 0; i < 12; i++) {
      const row = i % 4, col = Math.floor(i / 4);
      let x = 0.905 - col * 0.014 - HEAD_AT[0], y = 0.05 - row * 0.009 - HEAD_AT[1], z = side * (0.062 - col * 0.006);
      const len = 0.11 + Math.random() * 0.06;
      const dir = new THREE.Vector3(-0.25 + Math.random() * 0.2, -0.12 + row * 0.07, side * 1).normalize();
      for (let k = 0; k < 6; k++) {
        const nx = x + dir.x * len / 6, ny = y + dir.y * len / 6 - k * 0.002, nz = z + dir.z * len / 6;
        wp.push(x, y, z, nx, ny, nz);
        x = nx; y = ny; z = nz;
      }
    }
  }
  const wg = new THREE.BufferGeometry();
  wg.setAttribute('position', new THREE.Float32BufferAttribute(wp, 3));
  rig.head.add(new THREE.LineSegments(wg, new THREE.LineBasicMaterial({ color: '#f4f1ea', transparent: true, opacity: 0.7 })));

  const root = new THREE.Group();
  root.add(coat.group);
  return { root, coat, eyeMat, rig };
}

// ---------- poses ----------
// legs: per leg [upper, lower, foot, toes, splay]; rotations about z, positive swings forward. Order FL FR RL RR.
// tail: [down, sideways] per segment. neck and head: [yaw, pitch].
const tailCurve = (...z) => z.map((v) => [v, 0]);
const STAND = {
  y: 0.6, pitch: 0, neck: [0, 0], head: [0, 0],
  legs: [[0.06, -0.04, -0.02, 0, 0], [0.06, -0.04, -0.02, 0, 0], [0, 0, 0, 0, 0], [0, 0, 0, 0, 0]],
  tail: tailCurve(0.9, 0.05, -0.08, -0.12, -0.15, -0.18, -0.25, -0.3),
};
const LIE = {
  y: 0.26, pitch: 0.03, neck: [0, -0.1], head: [0, 0.1],
  // Sphinx: forearms flat out in front, hind legs folded under with the thighs against the flanks.
  legs: [[-0.62, 2.1, -1.48, -0.05, 0.05], [-0.62, 2.1, -1.48, -0.05, 0.05], [0.74, -1.03, 1.62, -1.34, 0.3], [0.74, -1.03, 1.62, -1.34, 0.3]],
  // The tail drops over the rump, then lies along the deck curling forward.
  tail: [[1.25, 0], [0.32, 0], [0, 0], [-1.45, 0.45], [0, 0.4], [0, 0.35], [0, 0.3], [-0.1, 0.3]],
};
const LEAP = {
  y: 0.6, pitch: 0, neck: [0, -0.1], head: [0, 0.15],
  legs: [[1.3, 0.2, -0.3, 0, 0], [1.2, 0.3, -0.3, 0, 0], [-1.1, 0.5, 0.4, 0, 0], [-1.0, 0.45, 0.4, 0, 0]],
  tail: tailCurve(0.2, 0.05, 0.05, 0.05, 0.05, 0.05, 0.05, 0.05),
};
const swim = (t) => {
  const s = (o) => Math.sin(t * 4 + o);
  return {
    y: 0.45, pitch: 0, neck: [0, 0.25], head: [0, 0.2],
    legs: [
      [0.5 + s(0) * 0.5, -0.5 - s(0) * 0.3, -0.2, 0, 0], [0.5 + s(Math.PI) * 0.5, -0.5 - s(Math.PI) * 0.3, -0.2, 0, 0],
      [-0.2 + s(Math.PI) * 0.4, 0.4, 0.2, 0, 0], [-0.2 + s(0) * 0.4, 0.4, 0.2, 0, 0],
    ],
    tail: [[-0.05, Math.sin(t * 2) * 0.1], ...Array.from({ length: 7 }, (_, i) => [0, Math.sin(t * 2 - i) * 0.08])],
  };
};
// A slow walk: diagonal legs move together; each foot lifts as it swings forward.
const walk = (t) => {
  const leg = (base, o, front) => {
    const ph = t * 5 + o;
    const swing = Math.sin(ph) * 0.32;
    const lift = Math.max(0, Math.cos(ph)) * (front ? 0.5 : 0.45);
    return front
      ? [base[0] + swing, base[1] - lift * 0.4, base[2] + lift * 0.6, 0, 0]
      : [base[0] + swing, base[1] - lift, base[2] + lift * 0.8, 0, 0];
  };
  return {
    ...STAND,
    neck: [0, Math.sin(t * 10) * 0.03], head: [0, -Math.sin(t * 10) * 0.03],
    legs: [leg(STAND.legs[0], 0, true), leg(STAND.legs[1], Math.PI, true), leg(STAND.legs[2], Math.PI, false), leg(STAND.legs[3], 0, false)],
  };
};

function apply(m, p) {
  const r = m.rig;
  r.body.position.y = p.y;
  r.body.rotation.set(0, 0, p.pitch);
  r.neck.rotation.set(0, p.neck[0], p.neck[1]);
  r.head.rotation.set(0, p.head[0], p.head[1]);
  p.legs.forEach((l, i) => {
    const side = LEGS[i][2];
    const bones = r.legs[i];
    bones[0].rotation.set(-l[4] * side, 0, l[0]);
    bones[1].rotation.set(0, 0, l[1]);
    bones[2].rotation.set(0, 0, l[2]);
    bones[3].rotation.set(0, 0, l[3]);
  });
  p.tail.forEach(([z, y], i) => r.tail[i].rotation.set(0, y, z));
}

// Inspired by a certain Bengal tiger: swims up, hauls himself aboard, lies down for a while,
// then leaps off the far end and swims away.
class Tiger {
  constructor(ctx, raft) {
    this.ctx = ctx;
    this.raft = raft;
    this.m = build();
    this.root = this.m.root;
    ctx.scene.add(this.m.root);
    const rz = raft.root.position.z - 4;
    this.from = new THREE.Vector3(ctx.viewHalfWidth(rz) + 3, 0, rz);
    this.to = raftToWorld(raft, BOARD.x, BOARD.z);
    this.swimDur = this.from.distanceTo(this.to) / SWIM_SPEED;
    this.phase = 'swimIn';
    this.pt = 0;
    this.t = 0;
    this.wake = 0;
    this.tmp = new THREE.Vector3();
  }

  swimAt(dt, x, z, yaw, sink = 0) {
    const wh = sampleWater(x, z).height;
    this.m.root.position.set(x, wh - 0.62 - sink, z);
    this.m.root.rotation.set(0, yaw, 0);
    apply(this.m, swim(this.t));
    this.wake -= dt;
    if (this.wake <= 0) {
      this.wake = 0.6;
      this.m.rig.head.getWorldPosition(this.tmp);
      this.ctx.splash.emit(this.tmp.x, wh, this.tmp.z, 6, 0.8, 0.6);
    }
  }

  next(phase) { this.phase = phase; this.pt = 0; }

  // Fur shells only when close enough to see them; sheen follows the daylight.
  shade(env) {
    this.m.root.getWorldPosition(this.tmp);
    const d = this.tmp.distanceTo(this.ctx.camera.position);
    this.m.coat.setShells(THREE.MathUtils.clamp((7 - d) / 3.5, 0, 1));
    this.m.coat.light.value = 1 - env.night * 0.85;
    this.m.eyeMat.emissiveIntensity = env.night * 0.6; // eyeshine in the lantern light
  }

  update(dt, env) {
    this.t += dt;
    this.pt += dt;
    const m = this.m;
    const p = this.pt;
    this.shade(env);
    const yawOnRaft = (local) => local + this.raft.root.rotation.y;

    if (this.phase === 'swimIn') {
      const u = Math.min(p / this.swimDur, 1);
      const x = lerp(this.from.x, this.to.x, u);
      const z = lerp(this.from.z, this.to.z, u);
      const heading = Math.atan2(-(this.to.z - this.from.z), this.to.x - this.from.x);
      // Turn to face the raft just before climbing on.
      const yaw = lerpAngle(heading, yawOnRaft(Math.PI / 2), ease((p - (this.swimDur - 2)) / 2));
      this.swimAt(dt, x, z, yaw);
      if (u >= 1) {
        this.raft.root.add(m.root);
        this.next('climb');
      }
      return true;
    }

    if (this.phase === 'climb') {
      const u = ease(p / 2);
      bezier(BOARD, new THREE.Vector3(BOARD.x, 0.45, 1.25), STEP_ON, u, m.root.position);
      m.root.rotation.set(0, Math.PI / 2, 0);
      const pose = mix(swim(this.t), STAND, u);
      pose.pitch = Math.sin(u * Math.PI) * 0.35;
      apply(m, pose);
      if (!this.splashed && p > 0.3) {
        this.splashed = true;
        m.rig.body.getWorldPosition(this.tmp);
        this.ctx.splash.emit(this.tmp.x, sampleWater(this.tmp.x, this.tmp.z).height, this.tmp.z, 45, 2.6, 1.4);
      }
      if (p >= 2) this.next('turn');
      return true;
    }

    if (this.phase === 'turn') {
      const u = ease(p / 1.6);
      m.root.position.lerpVectors(STEP_ON, LIE_AT, u);
      m.root.rotation.set(0, lerp(Math.PI / 2, LIE_YAW, u), 0);
      apply(m, walk(this.t));
      if (p >= 1.6) this.next('lieDown');
      return true;
    }

    if (this.phase === 'lieDown') {
      apply(m, mix(STAND, LIE, ease(p / 1.4)));
      if (p >= 1.4) this.next('rest');
      return true;
    }

    if (this.phase === 'rest') {
      const pose = mix(LIE, LIE, 0); // a copy to tweak
      // Look around, yawn once, flick the tail tip, breathe.
      const yawn = window01(p, 14, 17, 0.6);
      const look = Math.sin(p * 0.25) * 0.5 * (1 - yawn);
      pose.neck = [look * 0.4, LIE.neck[1] + yawn * 0.15];
      pose.head = [look * 0.6, LIE.head[1] + yawn * 0.35];
      for (let i = 5; i < 8; i++) pose.tail[i][1] += Math.sin(p * 1.7 - (i - 5) * 0.5) * 0.35;
      apply(m, pose);
      m.rig.body.scale.y = 1 + Math.sin(p * 1.6) * 0.012;
      if (p >= REST_SECONDS) { m.rig.body.scale.y = 1; this.next('getUp'); }
      return true;
    }

    if (this.phase === 'getUp') {
      apply(m, mix(LIE, STAND, ease(p / 1.2)));
      if (p >= 1.2) this.next('walk');
      return true;
    }

    if (this.phase === 'walk') {
      // A couple of steps toward the end of the raft, then leap off it.
      const u = ease(p / 0.8);
      m.root.position.set(LIE_AT.x + u * 0.25 * Math.cos(LIE_YAW), DECK, LIE_AT.z - u * 0.25 * Math.sin(LIE_YAW));
      apply(m, walk(this.t));
      if (p >= 0.8) {
        this.ctx.scene.attach(m.root);
        this.yaw = yawOnRaft(LIE_YAW);
        this.from.copy(m.root.position);
        this.to.set(this.from.x + Math.cos(this.yaw) * 2.6, 0, this.from.z - Math.sin(this.yaw) * 2.6);
        this.splashed = false;
        this.next('leap');
      }
      return true;
    }

    if (this.phase === 'leap') {
      const u = Math.min(p / 1.1, 1);
      const x = lerp(this.from.x, this.to.x, u);
      const z = lerp(this.from.z, this.to.z, u);
      const wh = sampleWater(x, z).height;
      m.root.position.set(x, lerp(this.from.y, wh - 0.5, u) + Math.sin(u * Math.PI) * 0.9, z);
      m.root.rotation.set(0, this.yaw, 0);
      const pose = mix(LEAP, swim(this.t), ease((u - 0.6) / 0.4));
      pose.pitch = lerp(0.35, -0.4, u) * (1 - ease((u - 0.8) / 0.2));
      apply(m, pose);
      if (!this.splashed && m.root.position.y + 0.5 < wh) {
        this.splashed = true;
        this.ctx.splash.emit(x, wh, z, 70, 3.8, 1.8);
      }
      if (u >= 1) this.next('swimAway');
      return true;
    }

    // Swim off, sinking slowly out of sight among the waves.
    const x = this.to.x + Math.cos(this.yaw) * SWIM_SPEED * p;
    const z = this.to.z - Math.sin(this.yaw) * SWIM_SPEED * p;
    this.swimAt(dt, x, z, this.yaw, Math.max(0, p - 9) * 0.15);
    return p < 14;
  }

  dispose() {
    disposeTree(this.m.root, new Set([geometry]));
  }
}

export default {
  id: 'tiger',
  weight: 1,
  canAppear: (env) => env.weather !== 'storm',
  prepare,
  create: (ctx, raft) => new Tiger(ctx, raft),
};

// For the dev studio: the bare model and its poses.
export const _dev = { build, apply, poses: { STAND, LIE, LEAP, swim, walk } };
