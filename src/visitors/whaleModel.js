import * as THREE from 'three';
import { furCoat, runOverFrames } from '../guests/sculpt.js';
import { foil } from './foil.js';

// A humpback whale: one skinned mesh, head towards +x, origin mid-body, modelled 2.7 units long and
// shown at WHALE_SCALE (13.5 m). The body is lofted through measured cross-sections; the fins are foils.

export const WHALE_SCALE = 5;
const { smoothstep, clamp, lerp } = THREE.MathUtils;
const bell = (d, width) => Math.exp(-((d / width) ** 2));

// ---------- skeleton ----------
// Spine joints from the head back, along x. The skull is one rigid piece.
const SPINE = [0.74, 0.5, 0.25, 0, -0.22, -0.42, -0.6, -0.76, -0.9, -1.03, -1.15, -1.26];
const ROOT = 3;
const PEC = [0.46, -0.13, 0.225];
const PEC_OUT = new THREE.Vector3(0, -0.3, 0.954);
const PEC_LENGTH = 0.8;
const PEC_BURIED = 0.13; // how much more of it starts inside the body
const PEC_JOINTS = [0, 0.36, 0.68]; // along the flipper: shoulder, wrist, fingers
const pecBone = (side, i) => SPINE.length + (side > 0 ? 0 : PEC_JOINTS.length) + i;

// ---------- body ----------
// x, top, bottom, half-width, height of the widest point, squareness of the section (below 1 boxy, above 1 keeled)
const SECTIONS = [
  [1.33, -0.05, -0.05, 0, -0.05, 0.85],
  [1.32, -0.026, -0.078, 0.036, -0.05, 0.85],
  [1.29, -0.008, -0.108, 0.071, -0.05, 0.82],
  [1.22, 0.012, -0.145, 0.112, -0.05, 0.8],
  [1.1, 0.032, -0.183, 0.154, -0.055, 0.8],
  [0.97, 0.056, -0.214, 0.186, -0.06, 0.82],
  [0.84, 0.093, -0.248, 0.214, -0.055, 0.87],
  [0.7, 0.13, -0.278, 0.24, -0.045, 0.94],
  [0.5, 0.174, -0.305, 0.27, -0.035, 0.98],
  [0.27, 0.206, -0.312, 0.288, -0.03, 1],
  [0, 0.219, -0.29, 0.277, -0.025, 1],
  [-0.25, 0.212, -0.242, 0.234, -0.015, 1.02],
  [-0.48, 0.184, -0.187, 0.18, 0, 1.06],
  [-0.7, 0.136, -0.131, 0.12, 0.004, 1.14],
  [-0.9, 0.1, -0.093, 0.078, 0.006, 1.22],
  [-1.08, 0.07, -0.06, 0.046, 0.006, 1.25],
  [-1.19, 0.044, -0.032, 0.03, 0.006, 1.1],
  [-1.25, 0.024, -0.012, 0.018, 0.006, 1],
  [-1.28, 0.006, 0.006, 0, 0.006, 1],
];

// Smooth curve through the sections (cubic Hermite with finite-difference slopes).
function sectionAt(x) {
  let i = 0;
  while (i < SECTIONS.length - 2 && x < SECTIONS[i + 1][0]) i++;
  const a = SECTIONS[i], b = SECTIONS[i + 1];
  const before = SECTIONS[Math.max(i - 1, 0)], after = SECTIONS[Math.min(i + 2, SECTIONS.length - 1)];
  const h = b[0] - a[0], t = clamp((x - a[0]) / h, 0, 1), t2 = t * t, t3 = t2 * t;
  return [1, 2, 3, 4, 5].map((c) => {
    const ma = (b[c] - before[c]) / (b[0] - before[0]) * h, mb = (after[c] - a[c]) / (after[0] - a[0]) * h;
    return (2 * t3 - 3 * t2 + 1) * a[c] + (t3 - 2 * t2 + t) * ma + (3 * t2 - 2 * t3) * b[c] + (t3 - t2) * mb;
  });
}

const EYE_X = 0.735;
const EYE_Y = -0.07;
// The mouth: nearly straight along the jaw, then sweeping down in front of the eye.
const mouthY = (x) => -0.044 + 0.028 * bell(x - 1.02, 0.17) - 0.095 * smoothstep(-x, -0.9, -0.76);
const mouthMask = (x, girth) => smoothstep(x, 0.75, 0.79) * smoothstep(girth, 0.27, 0.36);

// Tubercles: the knobs on the rostrum and jaws, each a single hair follicle. [x, height, side offset, size]
const jitter = (n) => (Math.sin(n * 127.1) * 43758.5453) % 1; // fixed "random" -1..1
const TUBERCLES = [
  ...Array.from({ length: 9 }, (_, i) => ({ x: 1.26 - i * 0.046, row: 'crest', r: 0.0125 })),
  ...[1, -1].flatMap((s) => [
    ...Array.from({ length: 10 }, (_, i) => ({ x: 1.27 - i * 0.05 + jitter(i + s) * 0.01, row: 'lip', s, r: 0.0125 })),
    ...Array.from({ length: 7 }, (_, i) => ({ x: 1.21 - i * 0.055 + jitter(i * 3 + s) * 0.014, row: 'brow', s, r: 0.0115 })),
    ...Array.from({ length: 11 }, (_, i) => ({ x: 1.285 - i * 0.043 + jitter(i * 5 + s) * 0.012, row: 'jaw', s, r: 0.013 })),
  ]),
];

const girthPoint = (section, angle) => {
  const [top, bottom, width, mid, square] = section;
  const c = Math.cos(angle), s = Math.sin(angle);
  const y = mid - Math.sign(c) * Math.abs(c) ** Math.min(square, 1) * (c > 0 ? mid - bottom : top - mid);
  return [y, Math.sign(s) * Math.abs(s) ** square * width];
};

// Angle round the body (0 belly, PI back) where the surface reaches a height, on the +z side.
function angleAtHeight(section, y) {
  let lo = 0, hi = Math.PI;
  for (let i = 0; i < 24; i++) {
    const m = (lo + hi) / 2;
    if (girthPoint(section, m)[0] < y) lo = m; else hi = m;
  }
  return (lo + hi) / 2;
}

function tubercleCentres() {
  return TUBERCLES.map(({ x, row, s = 1, r }) => {
    const section = sectionAt(x);
    const lip = angleAtHeight(section, mouthY(x));
    const angle = { crest: Math.PI, lip: lip + 0.24, brow: lerp(lip, Math.PI, 0.55), jaw: lip - 0.3 }[row];
    const [y, z] = girthPoint(section, angle);
    return { x, y, z: row === 'crest' ? 0 : s * z, r };
  });
}

// How far a point on the body stands proud of the smooth loft.
function relief(x, y, z, girth, knobs) {
  let h = 0;
  const m = mouthMask(x, girth), lip = y - mouthY(x);
  if (m > 0) {
    h -= 0.0085 * bell(lip, 0.0055) * m; // the gape
    h += 0.013 * smoothstep(lip, -0.045, -0.006) * (1 - smoothstep(lip, -0.004, 0)) * m; // full lower lip
    h -= 0.011 * smoothstep(lip, 0, 0.012) * (1 - smoothstep(lip, 0.02, 0.09)) * (1 - smoothstep(girth, 0.55, 0.8)) * m; // the upper jaw sits inside it
  }
  // Rostrum keel, splash guard, and the two blowholes behind it.
  h += 0.009 * bell(z, 0.022) * smoothstep(x, 0.92, 1.0) * smoothstep(-x, -1.32, -1.2) * smoothstep(girth, 0.8, 0.95);
  if (girth > 0.7) {
    const guard = Math.hypot((x - 0.885 + Math.abs(z) * 0.7) / 0.03, z / 0.055);
    h += 0.014 * Math.exp(-guard * guard);
    h += 0.008 * bell(x - 0.835, 0.04) * bell(Math.abs(z) - 0.026, 0.016);
    h -= 0.013 * bell(x - 0.84, 0.024) * bell(Math.abs(z) - 0.007 - (0.86 - x) * 0.18, 0.0055);
  }
  // Brow over the eye, and knuckles of the spine showing behind the dorsal fin.
  h += 0.009 * bell(Math.hypot((x - EYE_X) * 0.7, y - EYE_Y), 0.034) * smoothstep(Math.abs(z), 0.05, 0.1);
  if (girth > 0.85 && x < -0.62) h += 0.007 * (0.5 + 0.5 * Math.cos(x * 92)) * smoothstep(-x, 0.62, 0.72) * smoothstep(x, -1.2, -1.05) * smoothstep(girth, 0.88, 1);
  if (x < 0.75) return h;
  for (const k of knobs) {
    const d2 = (x - k.x) ** 2 + (y - k.y) ** 2 + (z - k.z) ** 2;
    if (d2 < k.r * k.r * 6) h += 0.0095 * Math.exp(-d2 / (k.r * k.r * 0.75));
  }
  return h;
}

// Rings along the body, closer together over the head where the detail is.
function stations() {
  const xs = [];
  for (let x = SECTIONS[0][0]; x > SECTIONS.at(-1)[0];) {
    xs.push(x);
    const nose = SECTIONS[0][0] - x;
    x -= nose < 0.04 ? 0.0012 + nose * 0.1 : lerp(0.0058, 0.0125, smoothstep(-x, -0.75, -0.6));
  }
  return [...xs, SECTIONS.at(-1)[0]];
}

function* loft(ringSize = 208) {
  const knobs = tubercleCentres();
  const pos = [], idx = [], region = [], shade = [];
  const xs = stations();
  for (const [i, x] of xs.entries()) {
    if (i % 6 === 0) yield;
    const section = sectionAt(x);
    for (let j = 0; j < ringSize; j++) {
      const angle = (j / ringSize) * Math.PI * 2;
      const girth = 1 - Math.abs(angle / Math.PI - 1); // 0 along the belly, 1 along the back
      const [y, z] = girthPoint(section, angle);
      const h = relief(x, y, z, girth, knobs) * smoothstep(section[2], 0, 0.05);
      // Push out along the section's own radius: close to the normal on so slender a body.
      const ry = y - section[3], r = Math.hypot(ry, z) || 1;
      pos.push(x, y + (ry / r) * h, z + (z / r) * h);
      const lip = y - mouthY(x), m = mouthMask(x, girth);
      region.push(girth, 0, lip, m);
      const socket = Math.hypot(x - PEC[0] + 0.02, (y - PEC[1]) * 1.4, Math.abs(z) - PEC[2]);
      shade.push(1 - 0.6 * bell(lip, 0.006) * m - 0.45 * bell(socket, 0.09));
    }
    if (i === xs.length - 1) break;
    for (let j = 0; j < ringSize; j++) {
      const a = i * ringSize + j, b = i * ringSize + ((j + 1) % ringSize);
      idx.push(a, b, a + ringSize, b, b + ringSize, a + ringSize);
    }
  }
  return { pos, idx, region, shade };
}

// ---------- fins ----------
const FIN = { dorsal: 1, flipper: 2, fluke: 3 };

// Low and hooked, on a fleshy hump.
const dorsal = () => foil((u) => ({
  le: [-0.22 - 0.3 * u ** 0.8, 0.185 + 0.062 * u, 0],
  te: [-0.6 + 0.075 * Math.sin(Math.PI * u ** 0.7) + 0.045 * u, 0.13 + 0.112 * u, 0],
  thick: 0.036 * (1 - u) ** 0.7 + 0.006 * Math.sqrt(1 - u ** 4) + 0.001,
  up: [0, 0, 1],
}), 24);

const flukeHeight = (u) => 0.006 - 0.02 * u * u;
const fluke = (s) => foil((u) => {
  const ragged = 0.0035 * Math.sin(u * 41 + s) + 0.003 * Math.sin(u * 97 + s * 2) + 0.002 * Math.sin(u * 171);
  const tipward = Math.sqrt(Math.max(1 - u ** 7, 0));
  const le = -1.13 - 0.05 * u - 0.27 * u ** 1.9;
  const chord = (0.235 + 0.115 * Math.sin(Math.PI * Math.min(u * 1.2, 1)) - 0.21 * u + 0.03 * u * u - 0.065 * (1 - u) ** 9) * tipward;
  return {
    le: [le, flukeHeight(u), s * 0.47 * u],
    te: [le - chord + ragged * smoothstep(u, 0.04, 0.12) * tipward, flukeHeight(u), s * 0.47 * u],
    thick: 0.026 * (1 - u) ** 0.8 + 0.0035 * tipward,
    up: [0, 1, 0],
  };
}, 90);

// A third as long as the whale, knobbed along the leading edge.
function flipper(s) {
  const out = PEC_OUT.clone().setZ(PEC_OUT.z * s);
  const up = new THREE.Vector3(1, 0, 0).cross(out).normalize().toArray();
  const KNOBS = [0.2, 0.32, 0.41, 0.5, 0.585, 0.665, 0.74, 0.81, 0.87, 0.93];
  return foil((u) => {
    const tip = Math.sqrt(Math.max(1 - u ** 9, 0));
    const knob = KNOBS.reduce((sum, k, i) => sum + bell(u - k, 0.017) * (i === 1 || i === 4 ? 0.021 : 0.013), 0);
    const front = 0.085 + 0.012 * Math.sin(Math.PI * Math.min(u * 2.4, 1)) - 0.05 * u - 0.125 * u ** 3;
    const chord = (0.185 + 0.02 * Math.sin(Math.PI * Math.min(u * 2, 1)) - 0.1 * u + 0.03 * (1 - u) ** 12) * tip;
    const along = -PEC_BURIED + u * (PEC_LENGTH + PEC_BURIED);
    const at = (x) => [PEC[0] + x, PEC[1] + out.y * along, s * PEC[2] + out.z * along];
    return {
      le: at(front + knob * tip),
      te: at(front - chord + 0.005 * Math.sin(u * 61 + s) * smoothstep(u, 0.2, 0.4) * tip),
      thick: 0.03 * (1 - u) ** 0.65 + 0.022 * (1 - u) ** 8 + 0.005 * tip,
      up,
    };
  }, 110);
}

// ---------- joining it all ----------
// Middle of the stretch each spine bone carries; vertices blend between neighbours.
const CARRIES = SPINE.map((x, i) => {
  if (i === ROOT) return (SPINE[ROOT - 1] + SPINE[ROOT + 1]) / 2;
  if (i === 0) return x + 0.08;
  return i < ROOT ? (x + SPINE[i - 1]) / 2 : (x + (SPINE[i + 1] ?? x - 0.1)) / 2;
});

// The two bones that share a point, and the second one's weight.
function blendAlong(centres, at, falling) {
  const past = (i) => (falling ? at < centres[i] : at > centres[i]);
  let i = 0;
  while (i < centres.length - 1 && past(i + 1)) i++;
  if (i === centres.length - 1) return [i, i, 0];
  return [i, i + 1, clamp((at - centres[i]) / (centres[i + 1] - centres[i]), 0, 1)];
}

function flipperSkin(side, u) {
  const [a, b, w] = blendAlong([0.28, 0.6, 0.87], u, false);
  const attached = smoothstep(u, 0.09, 0.24);
  const [chest, chest2, cw] = blendAlong(CARRIES, PEC[0], true);
  const body = cw > 0.5 ? chest2 : chest;
  return { bones: [body, pecBone(side, a), pecBone(side, b), 0], weights: [1 - attached, attached * (1 - w), attached * w, 0] };
}

function spineSkin(x) {
  const [a, b, w] = blendAlong(CARRIES, x, true);
  return { bones: [a, b, 0, 0], weights: [1 - w, w, 0, 0] };
}

function* buildGeometry() {
  const out = { position: [], normal: [], region: [], aux: [], skinIndex: [], skinWeight: [], index: [] };
  const add = function* ({ pos, idx }, attributesOf) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    yield;
    g.computeVertexNormals();
    yield;
    const base = out.position.length / 3;
    const append = (list, values) => { for (const v of values) list.push(v); };
    append(out.position, pos);
    append(out.normal, g.attributes.normal.array);
    for (const i of idx) out.index.push(i + base);
    for (let i = 0; i < pos.length / 3; i++) {
      if (i % 1000 === 0) yield;
      const { region, shade, skin } = attributesOf(i);
      append(out.region, region);
      out.aux.push(0, 0, shade, 0);
      append(out.skinIndex, skin.bones);
      append(out.skinWeight, skin.weights);
    }
  };
  const addFin = (kind, fin, skinOf) => add(fin, (i) => ({ region: [0, kind, ...fin.coords[i]], shade: 1, skin: skinOf(i, fin) }));

  const body = yield* loft();
  yield* add(body, (i) => ({ region: body.region.slice(i * 4, i * 4 + 4), shade: body.shade[i], skin: spineSkin(body.pos[i * 3]) }));
  const withSpine = (i, fin) => spineSkin(fin.pos[i * 3]);
  yield* addFin(FIN.dorsal, dorsal(), withSpine);
  for (const s of [1, -1]) {
    yield* addFin(FIN.fluke, fluke(s), withSpine);
    yield* addFin(FIN.flipper, flipper(s), (i, fin) => flipperSkin(s, fin.coords[i][0]));
  }

  const g = new THREE.BufferGeometry();
  for (const [name, n] of [['position', 3], ['normal', 3], ['region', 4], ['aux', 4], ['skinWeight', 4]]) {
    g.setAttribute(name, new THREE.Float32BufferAttribute(out[name], n));
    yield;
  }
  g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(out.skinIndex, 4));
  g.setIndex(out.index);
  return g;
}

// ---------- skin ----------
// region on the body: girth (0 belly, 1 back), 0, height above the mouth line, how far into the mouth's stretch.
// region on a fin: 0, FIN kind, root to tip, front to back.
const SKIN_GLSL = /* glsl */ `
const vec3 SLATE = vec3(0.150, 0.170, 0.190);
const vec3 CHALK = vec3(0.80, 0.81, 0.79);

bool isFin(vec4 region, float kind) { return abs(region.y - kind) < 0.5; }

// Fades detail out before it gets finer than a pixel.
float resolved(float coord) { return 1.0 - smoothstep(0.35, 0.9, fwidth(coord)); }

// The grooves from chin to navel that let the throat balloon: which groove (whole numbers lie in
// the middle of one), and how deep they are here.
float pleatStripe(vec3 p, vec4 region) {
  float wander = vnoise(vec3(p.x * 2.2, region.x * 3.0, sign(p.z) * 4.0)) * 0.012;
  return (region.x + wander) * 27.0;
}
float pleatDepth(vec3 p, vec4 region, float stripe) {
  float reach = 0.42 - 0.1 * smoothstep(0.35, -0.1, p.x);
  float ends = smoothstep(-0.32, -0.05, p.x + 0.12 * vnoise(vec3(floor(stripe + 0.5) * 3.1, sign(p.z), 2.0))) * smoothstep(1.28, 1.18, p.x);
  float belowLip = mix(1.0, smoothstep(-0.02, -0.045, region.z), region.w);
  return ends * smoothstep(reach, reach - 0.05, region.x) * belowLip;
}

// Barnacles settle where water strikes first: chin, jaw, and the leading edges of the fins.
float barnacles(vec3 p, vec4 region, out float crater) {
  float where = smoothstep(1.12, 1.3, p.x) * smoothstep(0.62, 0.4, region.x);
  if (isFin(region, 2.0)) where = smoothstep(0.2, 0.0, region.w) * smoothstep(0.1, 0.3, region.z);
  if (isFin(region, 3.0)) where = smoothstep(0.75, 0.95, region.z) * 0.8;
  crater = 0.0;
  where *= smoothstep(-0.1, 0.35, vnoise(p * 9.0 + 5.0));
  if (where < 0.02) return 0.0;
  vec3 q = p * 46.0;
  vec3 cell = floor(q);
  vec3 h = hash33(cell);
  float d = length(fract(q) - 0.5 - (h - 0.5) * 0.4) / (0.26 + 0.2 * h.x);
  float here = step(1.0 - where * 0.75, h.y);
  crater = here * smoothstep(0.45, 0.2, d);
  return here * smoothstep(1.0, 0.7, d);
}

// Pale rings where barnacles let go, and long healed scratches.
float scars(vec3 p) {
  vec3 q = p * 13.0;
  vec3 h = hash33(floor(q));
  float r = length(fract(q) - 0.5 - (h - 0.5) * 0.3);
  float ring = smoothstep(0.045, 0.015, abs(r - 0.1 - 0.13 * h.x)) * step(0.86, h.y) * 0.7;
  float bundle = smoothstep(0.2, 0.55, vnoise(p * vec3(3.0, 5.0, 5.0) + 11.0));
  float scratch = smoothstep(0.62, 0.8, vnoise(vec3(p.x * 7.0 + p.y * 9.0, (p.y - p.x * 0.35) * 85.0, p.z * 11.0)));
  return max(ring, scratch * bundle * 0.55);
}

vec2 coatSlope(vec3 p, vec4 region) {
  float crater;
  float shell = barnacles(p, region, crater);
  float grain = length(fwidth(p));
  float fine = 1.0 - smoothstep(0.0015, 0.005, grain); // too small to shade steadily from far away
  float h = 0.0035 * vnoise(p * 7.0) + fine * (0.0012 * vnoise(p * 19.0) + 0.0004 * vnoise(p * 60.0) + 0.005 * (shell - 0.7 * crater));
  vec2 slope = vec2(dFdx(h), dFdy(h));
  if (region.y < 0.5) {
    float stripe = pleatStripe(p, region);
    // Depth goes as cos^4(PI * stripe), so its slope is exact however thin the grooves get.
    float c = cos(PI * stripe);
    float steep = 4.0 * PI * c * c * c * sin(PI * stripe) * 0.0065 * pleatDepth(p, region, stripe) * resolved(stripe);
    slope += steep * vec2(dFdx(region.x), dFdy(region.x)) * 27.0;
  }
  return slope * ${WHALE_SCALE.toFixed(1)};
}

vec3 bodyColour(vec3 p, vec4 region) {
  float blotch = fbm(p * vec3(3.2, 4.5, 4.5) + 2.0);
  vec3 col = SLATE * (1.0 + 0.38 * fbm(p * vec3(4.0, 6.0, 6.0)) + 0.16 * fbm(p * 21.0));
  col = mix(col, col * 1.45, smoothstep(0.55, 0.3, region.x) * 0.5); // paler flanks
  float white = smoothstep(0.02, 0.2, blotch * 0.55 + 0.23 - region.x) * smoothstep(-0.75, -0.3, p.x + blotch * 0.2);
  col = mix(col, CHALK * (0.9 + 0.14 * fbm(p * 14.0)), white * 0.92);
  float stripe = pleatStripe(p, region);
  float groove = mix(0.3, pow(cos(PI * stripe), 4.0), resolved(stripe)) * pleatDepth(p, region, stripe);
  col = mix(col, mix(SLATE * 0.6, vec3(0.44, 0.35, 0.33), white * 0.5), groove * 0.8); // pinkish down in the folds
  // Mouth, blowholes, and the dark rim of the eye.
  col = mix(col, vec3(0.025), smoothstep(0.007, 0.002, abs(region.z)) * smoothstep(0.5, 1.0, region.w));
  float nostril = smoothstep(0.022, 0.012, abs(p.x - 0.84)) * smoothstep(0.0055, 0.002, abs(abs(p.z) - 0.007 - (0.86 - p.x) * 0.18));
  col = mix(col, vec3(0.02), nostril * step(0.8, region.x));
  float eye = length((p.xy - vec2(${EYE_X.toFixed(3)}, ${EYE_Y.toFixed(3)})) * vec2(0.8, 1.0));
  col = mix(col, SLATE * 0.45, smoothstep(0.024, 0.012, eye) * step(0.05, abs(p.z)));
  return col;
}

vec3 flipperColour(vec3 p, vec3 n, vec4 region) {
  float mottle = fbm(p * vec3(7.0, 5.0, 5.0) + 1.5);
  // White below; above, dark at the shoulder breaking up into white towards the tip.
  float white = mix(smoothstep(-0.15, 0.12, mottle + region.z * 0.75 - 0.28), 1.0, smoothstep(0.15, -0.15, n.y));
  return mix(SLATE * (1.0 + 0.2 * mottle), CHALK * (0.92 + 0.1 * mottle), white);
}

vec3 flukeColour(vec3 p, vec3 n, vec4 region) {
  vec3 above = SLATE * (0.95 + 0.25 * fbm(p * 8.0));
  float mottle = fbm(p * vec3(6.0, 1.0, 9.0) + 8.0);
  // Underneath, the black and white pattern that is each whale's fingerprint.
  float edge = smoothstep(0.0, 0.16, region.w) * smoothstep(1.0, 0.82, region.w + mottle * 0.1);
  float white = edge * smoothstep(0.1, 0.24, region.z + mottle * 0.16) * smoothstep(0.98, 0.8, region.z) * smoothstep(-0.42, -0.22, mottle);
  float streaks = smoothstep(0.35, 0.7, vnoise(vec3(p.x * 9.0, 0.0, p.z * 55.0)));
  vec3 below = mix(above, CHALK * (1.0 - 0.45 * streaks), white * 0.95);
  return mix(above, below, smoothstep(0.1, -0.2, n.y));
}

vec3 coat(vec3 p, vec3 n, vec4 region, vec4 aux) {
  vec3 col;
  if (isFin(region, 2.0)) col = flipperColour(p, n, region);
  else if (isFin(region, 3.0)) col = flukeColour(p, n, region);
  else if (isFin(region, 1.0)) col = SLATE * (0.95 + 0.22 * fbm(p * 11.0));
  else col = bodyColour(p, region);
  col = mix(col, col * 0.6 + vec3(0.27), scars(p) * 0.85);
  col = mix(col, col * vec3(1.12, 1.03, 0.8), smoothstep(0.0, 0.6, fbm(p * 2.4 + 20.0)) * 0.45); // a film of diatoms
  float crater;
  float shell = barnacles(p, region, crater);
  return mix(col, mix(vec3(0.70, 0.68, 0.61), vec3(0.2, 0.18, 0.16), crater), shell);
}
`;

// ---------- the whale ----------
let geometry = null;
let preparing = null;

// Built once, a few milliseconds a frame, and kept for the next visit.
export function prepareWhale() {
  preparing ??= runOverFrames(buildGeometry()).then((built) => { geometry = built; });
  return preparing;
}

function createSpine() {
  const bones = SPINE.map(() => new THREE.Bone());
  const link = (i, parent) => { bones[i].position.x = SPINE[i] - SPINE[parent]; bones[parent].add(bones[i]); };
  for (let i = ROOT - 1; i >= 0; i--) link(i, i + 1);
  for (let i = ROOT + 1; i < SPINE.length; i++) link(i, i - 1);
  return bones;
}

function createFlipperBones(side, spine) {
  const shoulder = spine.reduce((best, _, i) => (i < ROOT && Math.abs(SPINE[i] - PEC[0]) < Math.abs(SPINE[best] - PEC[0]) ? i : best), 0);
  const bones = PEC_JOINTS.map(() => new THREE.Bone());
  bones[0].position.set(PEC[0] - SPINE[shoulder], PEC[1], side * PEC[2]);
  spine[shoulder].add(bones[0]);
  for (let i = 1; i < bones.length; i++) {
    bones[i].position.copy(PEC_OUT).multiplyScalar((PEC_JOINTS[i] - PEC_JOINTS[i - 1]) * PEC_LENGTH);
    bones[i].position.z *= side;
    bones[i - 1].add(bones[i]);
  }
  return bones;
}

function createEyes(skull) {
  const geo = new THREE.SphereGeometry(0.0135, 16, 12);
  const mat = new THREE.MeshPhysicalMaterial({ color: '#0d0a08', roughness: 0.08, clearcoat: 1 });
  const section = sectionAt(EYE_X);
  const [, z] = girthPoint(section, angleAtHeight(section, EYE_Y));
  for (const s of [1, -1]) {
    const eye = new THREE.Mesh(geo, mat);
    eye.position.set(EYE_X - SPINE[0], EYE_Y, s * (z + 0.001));
    skull.add(eye);
  }
  return { dispose() { geo.dispose(); mat.dispose(); } };
}

export function createWhale() {
  const spine = createSpine();
  const flippers = [1, -1].map((s) => createFlipperBones(s, spine));
  spine[ROOT].updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton([...spine, ...flippers.flat()]);
  const coat = furCoat(geometry, skeleton, spine[ROOT], {
    coatGLSL: SKIN_GLSL, shells: 0, roughness: 0.5, rim: 0.1, ao: 1, bump: 'slope',
    physical: { clearcoat: 0.7, clearcoatRoughness: 0.2 }, // wet
  });
  coat.group.scale.setScalar(WHALE_SCALE);
  const eyes = createEyes(spine[0]);

  // A point fixed to a spine joint, in the model's own coordinates.
  const anchor = (joint, x, y, z) => ({ bone: spine[joint], local: new THREE.Vector3(x - SPINE[joint], y, z) });
  const tail = SPINE.length - 1;
  return {
    group: coat.group,
    spine: spine.map((bone, i) => ({ bone, x: SPINE[i] * WHALE_SCALE, radius: ((sectionAt(SPINE[i])[0] - sectionAt(SPINE[i])[1]) / 2) * WHALE_SCALE })),
    rootIndex: ROOT,
    flippers,
    blowhole: anchor(0, 0.84, 0.11, 0),
    snout: anchor(0, 1.3, -0.05, 0),
    // Points along the trailing edge of the flukes, where water pours off.
    flukeEdge: [-0.9, -0.65, -0.4, -0.15, 0.15, 0.4, 0.65, 0.9].map((u) => anchor(tail, -1.38, 0, u * 0.47)),
    sheen: coat.light,
    dispose() {
      eyes.dispose();
      skeleton.dispose();
      for (const m of coat.meshes) m.material.dispose();
    },
  };
}
