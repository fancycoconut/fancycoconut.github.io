import * as THREE from 'three';
import { sampleWater } from '../waves.js';
import { rand, ease, lerp, bezier, window01, raftToWorld, disposeTree, canvasTexture } from './util.js';
import { Sculpt, furCoat } from './sculpt.js';

// Hip joint when sitting on the front edge of the raft, tail over the side (raft-local).
const SEAT = new THREE.Vector3(-0.1, 0.25, 0.8);
const SIT_SECONDS = 30;
const UP = new THREE.Vector3(0, 1, 0);

// ---------- skeleton ----------
// Bind pose: upright, arms hanging at her sides, facing +z; the origin is the hip joint.
// +x is her left. Tail: hip (tail0), "knee" (tail1), fluke (tail2).
const EYE = [0.032, 0.617, 0.071];
// The arms are sculpted and bound held out from her sides by this angle, so they do not melt into
// the torso; poses are still written as if from arms hanging straight down (see pose()).
const A_POSE = 0.42;
const SHOULDER = [0.153, 0.39, -0.012];
// A point given for the hanging left arm, swung out into the bind pose (side -1 for the right arm).
function armPoint([x, y, z], side = 1) {
  const dx = x - SHOULDER[0], dy = y - SHOULDER[1];
  const c = Math.cos(A_POSE), s = Math.sin(A_POSE);
  return [side * (SHOULDER[0] + dx * c - dy * s), SHOULDER[1] + dx * s + dy * c, z];
}
const BONES = [
  ['hips', null, 0, 0, 0], ['spine', 'hips', 0, 0.13, 0], ['chest', 'spine', 0, 0.27, 0],
  ['neck', 'chest', 0, 0.455, -0.012], ['head', 'neck', 0, 0.54, -0.004],
  ['shoulderL', 'chest', ...SHOULDER], ['elbowL', 'shoulderL', ...armPoint([0.157, 0.145, -0.024])], ['wristL', 'elbowL', ...armPoint([0.157, -0.098, -0.01])],
  ['shoulderR', 'chest', ...armPoint(SHOULDER, -1)], ['elbowR', 'shoulderR', ...armPoint([0.157, 0.145, -0.024], -1)], ['wristR', 'elbowR', ...armPoint([0.157, -0.098, -0.01], -1)],
  ['tail0', 'hips', 0, -0.06, 0], ['tail1', 'tail0', 0, -0.52, 0], ['tail2', 'tail1', 0, -0.94, 0],
];
const BONE_INDEX = Object.fromEntries(BONES.map(([n], i) => [n, i]));

function skeleton() {
  const bones = {};
  const list = BONES.map(([name, parent, x, y, z]) => {
    const b = new THREE.Bone();
    b.name = name;
    b.userData.bind = new THREE.Vector3(x, y, z);
    if (parent) { b.position.copy(b.userData.bind).sub(bones[parent].userData.bind); bones[parent].add(b); } else b.position.set(x, y, z);
    bones[name] = b;
    return b;
  });
  bones.hips.updateMatrixWorld(true);
  return { bones, skeleton: new THREE.Skeleton(list) };
}

// ---------- sculpts ----------
const R_BODY = [1, 0, 0, 0], R_FACE = [0, 1, 0, 0], R_HAIR = [0, 0, 1, 0], R_ARM = [0, 0, 0, 1];

function bodySculpt() {
  const s = new Sculpt();
  const b = (c, r, bone, o = {}) => s.ellipsoid(c, r, { region: R_BODY, fur: 0, k: 0.05, bone, ...o });
  // Torso: pelvis, soft lower belly, a narrow waist, ribcage, chest and shoulder girdle.
  b([0, 0.015, -0.008], [0.13, 0.085, 0.095], 'hips', { k: 0 });
  b([0, 0.07, 0.01], [0.098, 0.068, 0.062], [['hips', 0.6], ['spine', 0.4]]);
  b([0, 0.165, -0.006], [0.092, 0.075, 0.068], 'spine', { k: 0.06 });
  b([0, 0.245, -0.006], [0.104, 0.07, 0.078], [['spine', 0.5], ['chest', 0.5]]);
  b([0, 0.315, -0.01], [0.114, 0.09, 0.084], 'chest');
  b([0, 0.37, -0.006], [0.11, 0.046, 0.064], 'chest', { k: 0.045 });
  b([0.05, 0.312, 0.052], [0.05, 0.046, 0.042], 'chest', { mirror: 'x', k: 0.03 });   // bust
  b([0.065, 0.35, -0.058], [0.062, 0.075, 0.03], 'chest', { mirror: 'x', k: 0.04 });  // shoulder blades
  s.cone([0, 0.445, -0.028], [0.128, 0.4, -0.02], 0.03, 0.022, { region: R_BODY, fur: 0, k: 0.04, bone: 'chest', mirror: 'x' }); // trapezius
  s.cone([0.025, 0.428, 0.035], [0.125, 0.418, 0.012], 0.011, 0.011, { region: R_BODY, fur: 0, k: 0.025, bone: 'chest', mirror: 'x' }); // collarbones
  // Arms, one side at a time so each has its own bones; written hanging, swung out by armPoint.
  for (const [sx, S] of [[1, 'L'], [-1, 'R']]) {
    const P = (pt) => armPoint(pt, sx);
    const ae = (c, r, bone, o = {}) => s.ellipsoid(P(c), r, { region: R_ARM, fur: 0, k: 0.02, bone, rot: [0, 0, sx * A_POSE], ...o });
    const ac = (a2, b2, r1, r2, bone, o = {}) => s.cone(P(a2), P(b2), r1, r2, { region: R_ARM, fur: 0, k: 0.02, bone, ...o });
    ae([0.15, 0.385, -0.01], [0.037, 0.05, 0.038], [['chest', 0.35], [`shoulder${S}`, 0.65]], { k: 0.04 }); // deltoid
    ac([0.155, 0.385, -0.012], [0.157, 0.15, -0.024], 0.034, 0.025, `shoulder${S}`, { k: 0.03 });
    ae([0.156, 0.27, 0.002], [0.026, 0.07, 0.025], `shoulder${S}`);                                     // biceps
    ae([0.158, 0.26, -0.03], [0.025, 0.08, 0.024], `shoulder${S}`);                                    // triceps
    ae([0.157, 0.145, -0.036], [0.02, 0.02, 0.016], [[`shoulder${S}`, 0.3], [`elbow${S}`, 0.7]], { k: 0.015 });
    ac([0.157, 0.145, -0.024], [0.157, -0.09, -0.01], 0.025, 0.017, `elbow${S}`);
    ae([0.157, 0.085, -0.018], [0.027, 0.065, 0.024], `elbow${S}`);                                     // forearm muscles
  }
  // Tail: human hips flowing into a long, strong tail that tapers to the fluke.
  b([0, -0.045, -0.022], [0.132, 0.09, 0.1], [['hips', 0.5], ['tail0', 0.5]], { k: 0.06 });
  b([0, -0.2, 0.0], [0.122, 0.17, 0.092], 'tail0', { k: 0.07 });
  b([0, -0.42, 0.004], [0.094, 0.15, 0.078], [['tail0', 0.5], ['tail1', 0.5]], { k: 0.07 });
  b([0, -0.62, -0.006], [0.074, 0.14, 0.063], 'tail1', { k: 0.07 });
  s.cone([0, -0.7, 0], [0, -0.9, 0], 0.058, 0.034, { region: R_BODY, fur: 0, k: 0.05, bone: 'tail1' });
  s.cone([0, -0.9, 0], [0, -0.975, 0], 0.034, 0.026, { region: R_BODY, fur: 0, k: 0.03, bone: [['tail1', 0.3], ['tail2', 0.7]] });
  return s;
}

function headSculpt() {
  const s = new Sculpt();
  const f = (c, r, o = {}) => s.ellipsoid(c, r, { region: R_FACE, fur: 0, k: 0.02, bone: 'head', ...o });
  // Wet hair over the crown, with the face cut out of it.
  s.ellipsoid([0, 0.668, -0.018], [0.084, 0.097, 0.105], { region: R_HAIR, fur: 0, k: 0, bone: 'head' });
  s.ellipsoid([0, 0.592, 0.088], [0.066, 0.092, 0.07], { sub: true, k: 0.014 });
  s.ellipsoid([0.05, 0.645, 0.07], [0.026, 0.03, 0.04], { sub: true, k: 0.012, mirror: 'x' }); // temples
  // Neck, rising out of the shoulders.
  s.cone([0, 0.395, -0.032], [0, 0.49, -0.012], 0.05, 0.045, { region: R_BODY, fur: 0, k: 0.03, bone: [['chest', 0.5], ['neck', 0.5]] });
  s.cone([0, 0.49, -0.012], [0, 0.565, -0.008], 0.045, 0.042, { region: R_BODY, fur: 0, k: 0.03, bone: [['neck', 0.4], ['head', 0.6]] });
  // Skull and face.
  f([0, 0.645, -0.012], [0.072, 0.087, 0.091], { k: 0.03 });
  f([0, 0.66, 0.035], [0.063, 0.05, 0.05], { k: 0.03 });                              // forehead
  f([0.04, 0.605, 0.05], [0.03, 0.024, 0.03], { mirror: 'x', k: 0.025 });            // cheekbones
  f([0.03, 0.588, 0.05], [0.031, 0.032, 0.034], { mirror: 'x', k: 0.03 });           // cheeks
  s.cone([0.047, 0.582, -0.018], [0.02, 0.53, 0.052], 0.02, 0.013, { region: R_FACE, fur: 0, k: 0.03, bone: 'head', mirror: 'x' }); // jaw
  f([0, 0.525, 0.064], [0.016, 0.015, 0.016], { k: 0.02 });                           // chin
  f([0, 0.558, 0.052], [0.034, 0.026, 0.026], { k: 0.022 });                            // mouth
  s.cone([0, 0.632, 0.086], [0, 0.588, 0.094], 0.0078, 0.0085, { region: R_FACE, fur: 0, k: 0.012, bone: 'head' }); // nose bridge
  f([0, 0.583, 0.096], [0.0095, 0.0085, 0.0088], { k: 0.01 });                        // nose tip
  f([0.0105, 0.58, 0.088], [0.0068, 0.0058, 0.007], { mirror: 'x', k: 0.009 });       // nostril wings
  s.ellipsoid([EYE[0], EYE[1] + 0.001, EYE[2] + 0.01], [0.0158, 0.0118, 0.012], { sub: true, mirror: 'x', k: 0.008 }); // eye sockets
  f([EYE[0], EYE[1] + 0.0107, EYE[2] + 0.0045], [0.015, 0.0046, 0.011], { mirror: 'x', k: 0.004 }); // upper lids
  f([EYE[0], EYE[1] - 0.009, EYE[2] + 0.0062], [0.0135, 0.0034, 0.0098], { mirror: 'x', k: 0.004 }); // lower lids
  f([EYE[0], 0.637, 0.08], [0.021, 0.0065, 0.012], { mirror: 'x', k: 0.014 });       // brow ridge
  f([0, 0.5605, 0.0735], [0.025, 0.0052, 0.0072], { k: 0.008 });                      // upper lip
  f([0, 0.5495, 0.0725], [0.022, 0.0058, 0.0072], { k: 0.008 });                      // lower lip
  s.ellipsoid([0, 0.5548, 0.0805], [0.024, 0.0009, 0.007], { sub: true, k: 0.002 });   // parted lips     // parted lips
  f([0.073, 0.613, -0.004], [0.0075, 0.025, 0.015], { mirror: 'x', k: 0.01 });        // ears
  return s;
}

// The left hand (its mirror is the right): palm, four fingers curled a little toward the thigh, a thumb.
function handSculpt() {
  const s = new Sculpt();
  const o = (bone = 'wristL') => ({ region: R_ARM, fur: 0, k: 0.006, bone });
  const c = (a, b, r1, r2, opts) => s.cone(armPoint(a), armPoint(b), r1, r2, opts);
  c([0.157, -0.07, -0.01], [0.157, -0.112, -0.008], 0.0195, 0.017, { ...o([['elbowL', 0.4], ['wristL', 0.6]]), k: 0.01 });
  s.ellipsoid(armPoint([0.158, -0.14, -0.004]), [0.0125, 0.043, 0.036], { ...o(), k: 0.012, rot: [0, 0, A_POSE] });
  for (let i = 0; i < 4; i++) {
    const z = -0.032 + i * 0.0195;
    const len = [0.068, 0.08, 0.076, 0.06][i];
    c([0.158, -0.176, z], [0.158 - 0.008, -0.176 - len * 0.55, z], 0.0085, 0.0076, o());
    c([0.158 - 0.008, -0.176 - len * 0.55, z], [0.158 - 0.018, -0.176 - len, z + 0.002], 0.0076, 0.0064, o());
  }
  c([0.152, -0.118, 0.028], [0.143, -0.172, 0.042], 0.0098, 0.0074, o());        // thumb
  return s;
}

// Mirror a left-side geometry to the right: flip x and the winding, and swap L bones for R.
function mirrorGeometry(g) {
  const m = g.clone();
  const p = m.attributes.position;
  for (let i = 0; i < p.count; i++) p.setX(i, -p.getX(i));
  const idx = m.index.array;
  for (let i = 0; i < idx.length; i += 3) { const t = idx[i + 1]; idx[i + 1] = idx[i + 2]; idx[i + 2] = t; }
  const si = m.attributes.skinIndex;
  const swap = {};
  for (const [n] of BONES) if (n.endsWith('L')) swap[BONE_INDEX[n]] = BONE_INDEX[n.slice(0, -1) + 'R'];
  for (let i = 0; i < si.array.length; i++) si.array[i] = swap[si.array[i]] ?? si.array[i];
  m.computeVertexNormals();
  return m;
}

const SCULPTS = {
  // Upper body and tail share the sculpt and the cell lattice and overlap a little, so they meet seamlessly.
  body: [bodySculpt, { min: [-0.46, -0.128, -0.13], max: [0.46, 0.472, 0.134], cell: 0.004, bones: BONE_INDEX, ao: 0.015, skinBlur: 0.015 }],
  tail: [bodySculpt, { min: [-0.172, -1.0, -0.13], max: [0.172, -0.1, 0.134], cell: 0.004, bones: BONE_INDEX, ao: 0.015, skinBlur: 0.015 }],
  head: [headSculpt, { min: [-0.1, 0.4, -0.13], max: [0.1, 0.765, 0.13], cell: 0.0025, bones: BONE_INDEX, ao: 0.008, regionBlur: 0.004 }],
  hand: [handSculpt, { min: [0.28, -0.2, -0.07], max: [0.48, 0.05, 0.07], cell: 0.0021, bones: BONE_INDEX, ao: 0.005, skinBlur: 0.01 }],
};
const shapes = {};
let preparing = null;
// Build the sculpts in the background, a few milliseconds per frame.
function prepare() {
  preparing ??= (async () => {
    for (const [name, [make, opts]] of Object.entries(SCULPTS)) shapes[name] ??= await make().buildAsync(opts);
    shapes.handR ??= mirrorGeometry(shapes.hand);
  })();
  return preparing;
}
function shapesNow() {
  for (const [name, [make, opts]] of Object.entries(SCULPTS)) shapes[name] ??= make().build(opts);
  shapes.handR ??= mirrorGeometry(shapes.hand);
  return shapes;
}

// Skin with a wet sheen, a painted face, wet auburn hair, and below the hips, fish scales.
const COAT_GLSL = /* glsl */ `
const vec3 SKIN = vec3(1.0, 0.8, 0.68);
const vec3 HAIR = vec3(0.42, 0.14, 0.07);

vec3 hue(float h) { return clamp(abs(fract(h + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0) - 1.0, 0.0, 1.0); }

// Overlapping scales, free edges pointing down the tail. Returns height 0..1; id identifies the scale.
float fishScales(vec3 p, out float d, out float id) {
  float r = max(length(p.xz), 0.02);
  float size = mix(0.011, 0.021, smoothstep(-0.95, -0.15, p.y));
  vec2 uv = vec2(atan(p.x, p.z) * r, p.y) / size;
  float v0 = floor(uv.y);
  d = 2.0; id = 0.0;
  // Upper rows overlap lower ones, so the first disc found from the top wins.
  for (int k = 1; k >= 0; k--) {
    float row = v0 + float(k);
    float off = mod(row, 2.0) * 0.5;
    float col = floor(uv.x - off + 0.5);
    for (int c = -1; c <= 1; c++) {
      vec2 centre = vec2(col + float(c) + off, row);
      float dd = length((uv - centre) * vec2(1.0, 1.25)) / 0.74;
      if (dd < 1.0 && d > 1.0) { d = dd; id = hash13(vec3(centre, 1.0)); }
    }
    if (d < 1.0) break;
  }
  return d < 1.0 ? 1.0 - d * d : 0.0;
}

float scaleMask(vec3 p) { return smoothstep(0.012, -0.03, p.y + vnoise(p * 45.0) * 0.012) * step(length(p.xz), 0.2); }

vec3 coat(vec3 p, vec3 n, vec4 region, vec4 aux) {
  // Skin: slight variation, warmer where it is thin (cheeks, knuckles), lips and brows on the face.
  vec3 skin = SKIN * (0.985 + 0.025 * fbm(p * 9.0));
  float ax = abs(p.x);
  if (region.y > 0.01) {
    vec2 c = vec2(ax - 0.034, p.y - 0.585);
    skin = mix(skin, vec3(0.93, 0.62, 0.58), smoothstep(0.03, 0.0, length(c)) * 0.35 * step(0.06, p.z)); // blush
    float upper = smoothstep(1.0, 0.75, length(vec2(p.x / 0.0245, (p.y - 0.5605) / 0.0064)));
    float lower = smoothstep(1.0, 0.75, length(vec2(p.x / 0.0215, (p.y - 0.5495) / 0.007)));
    skin = mix(skin, vec3(0.76, 0.4, 0.4), max(upper, lower) * step(0.074, p.z) * region.y);
    skin *= 1.0 - 0.35 * smoothstep(0.004, 0.0, length(vec2(ax - 0.0245, p.y - 0.5565))) * region.y; // mouth corners
    // Brows: soft auburn arcs.
    float bx = ax - 0.033;
    float brow = smoothstep(0.0026, 0.0008, abs(p.y - 0.6415 + bx * bx * 11.0 - bx * 0.06)) * smoothstep(0.02, 0.012, abs(bx + 0.002)) * step(0.07, p.z);
    skin = mix(skin, vec3(0.45, 0.22, 0.14), brow * 0.75);
    // Lash line along the upper lid, a little shadow in the crease above it.
    vec2 e = vec2(ax - ${EYE[0]}, p.y - ${EYE[1]});
    float lid = abs(e.y - 0.0064 + e.x * e.x * 18.0);
    skin = mix(skin, vec3(0.12, 0.07, 0.05), smoothstep(0.0013, 0.0004, lid) * step(abs(e.x), 0.0145) * step(0.075, p.z));
    skin = mix(skin, skin * vec3(0.8, 0.7, 0.68), smoothstep(0.004, 0.0, abs(e.y - 0.0115 + e.x * e.x * 12.0)) * step(abs(e.x), 0.016) * step(0.07, p.z) * 0.6);
    // Nostrils.
    skin = mix(skin, vec3(0.5, 0.3, 0.27), smoothstep(0.0022, 0.0008, length(vec2((ax - 0.0062) * 0.7, p.y - 0.5765))) * smoothstep(-0.4, -0.7, n.y) * 0.8);
  }
  // Wet hair: dark auburn, combed lines running back from the face.
  vec3 hair = HAIR * (0.75 + 0.35 * vnoise(vec3(atan(p.x, p.z) * 55.0, p.y * 6.0, 0.0)) + 0.08 * vnoise(p * 60.0));
  // Scales: teal at the hips, blue then violet toward the fluke, darker on the back, iridescent.
  float d, id;
  float h = fishScales(p, d, id);
  float along = smoothstep(-0.05, -0.95, p.y);
  vec3 scale = mix(vec3(0.15, 0.62, 0.55), vec3(0.32, 0.3, 0.72), along);
  scale = mix(scale, hue(0.48 + along * 0.25 + (id - 0.5) * 0.04) * 0.65, 0.35);
  scale *= mix(0.78, 1.08, h) * (0.9 + 0.2 * id) * mix(0.72, 1.0, smoothstep(-0.6, 0.4, n.z));
  scale = mix(scale, vec3(0.75, 0.95, 0.9), smoothstep(0.1, 0.04, abs(d - 0.93)) * 0.25); // bright rim on each scale
  float m = scaleMask(p) * region.x;
  coatMask = m;
  vec3 col = mix(skin, scale, m);
  return mix(col, hair, region.z);
}
float coatRoughness(vec3 p, vec4 region) {
  float d, id;
  float h = fishScales(p, d, id);
  return mix(mix(0.42, 0.38, region.z), mix(0.32, 0.18, h), scaleMask(p) * region.x);
}
float coatHeight(vec3 p, vec4 region) {
  float d, id;
  float strands = vnoise(vec3(atan(p.x, p.z + 0.02) * 70.0, p.y * 4.0, 0.0));
  return fishScales(p, d, id) * 0.0012 * scaleMask(p) * region.x + strands * 0.0003 * region.z;
}
`;

// Fin: translucent, with rays fanning from the base (v = 1) to the edge, teal to violet.
function finTexture() {
  return canvasTexture(256, (g, s) => {
    const grad = g.createLinearGradient(0, 0, 0, s);
    grad.addColorStop(0, 'rgba(160,140,230,0.45)');
    grad.addColorStop(0.5, 'rgba(70,150,190,0.7)');
    grad.addColorStop(1, 'rgba(30,120,130,0.95)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
    for (let i = 0; i <= 40; i++) {
      g.strokeStyle = `rgba(${20 + Math.random() * 30},${70 + Math.random() * 40},${100 + Math.random() * 40},${0.5 + Math.random() * 0.3})`;
      g.lineWidth = 0.8 + Math.random() * 1.2;
      g.beginPath();
      g.moveTo(s / 2 + (i / 40 - 0.5) * s * 0.2, s);
      g.quadraticCurveTo(s / 2 + (i / 40 - 0.5) * s * 0.7, s * 0.5, (i / 40) * s + (Math.random() - 0.5) * 6, 0);
      g.stroke();
    }
    // Lighter, frayed edge.
    g.globalCompositeOperation = 'destination-out';
    for (let i = 0; i < 60; i++) {
      g.fillStyle = `rgba(0,0,0,${Math.random() * 0.6})`;
      g.fillRect(Math.random() * s, 0, 2 + Math.random() * 4, Math.random() * s * 0.12);
    }
  }, { srgb: true });
}

// Ridged scallop shell (rays run from the apex, along the sphere's u).
function shellTexture() {
  return canvasTexture(128, (g, s) => {
    for (let i = 0; i < 16; i++) {
      g.fillStyle = i % 2 ? '#e8c4cf' : '#c993b1';
      g.fillRect((i / 16) * s, 0, s / 16, s);
    }
    const grad = g.createLinearGradient(0, 0, 0, s);
    grad.addColorStop(0, 'rgba(255,240,235,0.5)');
    grad.addColorStop(1, 'rgba(120,60,90,0.2)');
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
    for (let y = 0; y < s; y += 9) { g.fillStyle = 'rgba(255,255,255,0.12)'; g.fillRect(0, y, s, 2); }
  });
}

// Hair cards: many fine wet strands, clumped, darker at the roots, sun-bleached ends.
function strandTexture() {
  return canvasTexture(128, (g, s) => {
    g.clearRect(0, 0, s, s);
    for (let i = 0; i < 70; i++) {
      const x0 = s * (0.1 + 0.8 * Math.random());
      const len = s * (0.7 + 0.3 * Math.random());
      const l = 18 + Math.random() * 22;
      g.strokeStyle = `hsla(${12 + Math.random() * 10}, 70%, ${l}%, ${0.7 + Math.random() * 0.3})`;
      g.lineWidth = 0.7 + Math.random() * 1.1;
      g.beginPath();
      g.moveTo(x0, 0);
      for (let y = 0; y <= len; y += 8) g.lineTo(x0 + Math.sin(y * 0.05 + i) * 2 + (y / s) * (s / 2 - x0) * 0.35, y);
      g.stroke();
    }
  }, { srgb: true });
}

// Shape with its UVs mapped to 0..1 over its bounding box.
function fin(shape, mat) {
  const geo = new THREE.ShapeGeometry(shape, 16);
  geo.computeBoundingBox();
  const { min, max } = geo.boundingBox;
  const p = geo.attributes.position;
  const uv = geo.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - min.x) / (max.x - min.x), (p.getY(i) - min.y) / (max.y - min.y));
  return new THREE.Mesh(geo, mat);
}

function eyeTexture() {
  return canvasTexture(128, (g, s) => {
    const c = s / 2;
    g.fillStyle = '#f1ece6';
    g.fillRect(0, 0, s, s);
    const iris = g.createRadialGradient(c, c, s * 0.06, c, c, s * 0.3);
    iris.addColorStop(0, '#3d5d3a');
    iris.addColorStop(0.45, '#4f8a6c');
    iris.addColorStop(0.85, '#3f6f63');
    iris.addColorStop(1, '#1e2b28');
    g.fillStyle = iris;
    g.beginPath(); g.arc(c, c, s * 0.3, 0, Math.PI * 2); g.fill();
    g.globalAlpha = 0.35;
    for (let i = 0; i < 70; i++) {
      const a = Math.random() * Math.PI * 2;
      g.strokeStyle = Math.random() < 0.5 ? '#9cc7a2' : '#22382f';
      g.beginPath(); g.moveTo(c + Math.cos(a) * s * 0.1, c + Math.sin(a) * s * 0.1); g.lineTo(c + Math.cos(a) * s * 0.28, c + Math.sin(a) * s * 0.28); g.stroke();
    }
    g.globalAlpha = 1;
    g.fillStyle = '#080808';
    g.beginPath(); g.arc(c, c, s * 0.11, 0, Math.PI * 2); g.fill();
  });
}

function build() {
  const S = shapesNow();
  const { bones, skeleton: skel } = skeleton();
  const opts = {
    coatGLSL: COAT_GLSL, shells: 0, roughness: 0.4, glossy: true, bump: true, rim: 0.4, rimColor: [1, 0.55, 0.45],
    physical: { iridescence: 1, iridescenceIOR: 1.5, iridescenceThicknessRange: [250, 600], clearcoat: 0.35, clearcoatRoughness: 0.2 },
    physicalGLSL: 'material.iridescence *= coatMask;',
  };
  const body = furCoat(S.body, skel, bones.hips, opts);
  const tail = furCoat(S.tail, skel, null, opts);
  const head = furCoat(S.head, skel, null, { ...opts, ao: 0.5 });
  const handL = furCoat(S.hand, skel, null, opts);
  const handR = furCoat(S.handR, skel, null, opts);

  const root = new THREE.Group();
  root.add(body.group, tail.group, head.group, handL.group, handR.group);

  // Eyes: glossy, green-hazel, looking straight ahead from under the lids.
  const eyeMat = new THREE.MeshPhysicalMaterial({ map: eyeTexture(), roughness: 0.3, clearcoat: 1, clearcoatRoughness: 0.03 });
  const eyeGeo = new THREE.SphereGeometry(0.0115, 24, 16);
  { const p = eyeGeo.attributes.position, uv = eyeGeo.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 0.023 * 0.95 + 0.5, p.getY(i) / 0.023 * 0.95 + 0.5); }
  const hb = bones.head.userData.bind;
  for (const sx of [1, -1]) {
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.set(sx * EYE[0] - hb.x, EYE[1] - hb.y, EYE[2] - hb.z);
    eye.rotation.y = sx * 0.06;
    bones.head.add(eye);
  }

  // Scallop-shell top, a string of pearls at the neck, pearl bracelets at the wrists.
  const shellMat = new THREE.MeshPhysicalMaterial({ map: shellTexture(), roughness: 0.35, iridescence: 0.7, clearcoat: 0.6 });
  const pearl = new THREE.MeshPhysicalMaterial({ color: '#f4ede4', roughness: 0.12, iridescence: 1, clearcoat: 1 });
  const cb = bones.chest.userData.bind;
  for (const sx of [1, -1]) {
    const shell = new THREE.Mesh(new THREE.SphereGeometry(0.05, 24, 10, 0, Math.PI * 2, 0, Math.PI / 2), shellMat);
    shell.position.set(sx * 0.05, 0.312 - cb.y, 0.07);
    shell.rotation.set(Math.PI / 2 - 0.1, sx * 0.3, 0);
    shell.scale.set(1, 0.5, 1.05);
    bones.chest.add(shell);
  }
  const pearlGeo = new THREE.SphereGeometry(0.0065, 10, 8);
  for (let i = 0; i < 17; i++) {
    const a = ((i / 16) - 0.5) * Math.PI * 1.25;
    const m = new THREE.Mesh(pearlGeo, pearl);
    m.position.set(Math.sin(a) * 0.056, 0.452 - cb.y - Math.cos(a) * 0.014, Math.cos(a) * 0.05 - 0.012);
    bones.chest.add(m);
  }
  for (const [S2, side] of [['L', 1], ['R', -1]]) {
    const ring = new THREE.Group();
    ring.rotation.z = side * A_POSE; // square to the forearm
    bones[`wrist${S2}`].add(ring);
    for (let i = 0; i < 14; i++) {
      const a = (i / 14) * Math.PI * 2;
      const m = new THREE.Mesh(pearlGeo, pearl);
      m.scale.setScalar(0.7);
      m.position.set(Math.cos(a) * 0.021, 0.018, Math.sin(a) * 0.019);
      ring.add(m);
    }
  }

  // Hair: wet strands hanging from round the back and sides of the head, a few over the shoulders.
  const hairMat = new THREE.MeshStandardMaterial({ map: strandTexture(), alphaTest: 0.3, side: THREE.DoubleSide, roughness: 0.36 });
  const hairBack = new THREE.Group();
  hairBack.position.set(0, 0.625 - hb.y, -0.01 - hb.z);
  bones.head.add(hairBack);
  const strands = [];
  const STRANDS = 64;
  for (let k = 0; k < STRANDS; k++) {
    // phi: 0 at the back of the head, +-2.2 at the temples, leaving the face clear.
    const phi = ((k / (STRANDS - 1)) - 0.5) * 4.3 + rand(-0.05, 0.05);
    const side = Math.abs(Math.sin(phi));
    const front = Math.abs(phi) > 1.75; // falls over the shoulder onto the chest
    const L = front ? rand(0.34, 0.42) : rand(0.48, 0.6);
    const width = rand(0.04, 0.06);
    const geo = new THREE.PlaneGeometry(width, L, 2, 16).translate(0, -L / 2, 0);
    const p = geo.attributes.position;
    const bulge = lerp(0.032, 0.088, side);
    for (let i = 0; i < p.count; i++) {
      const s = -p.getY(i) / L; // 0 at the root, 1 at the tip
      // Wet hair clings: narrow toward the tip, close to the head, then down the back.
      p.setX(i, p.getX(i) * (1 - s * 0.6) + Math.sin(s * 5 + k) * 0.006);
      p.setZ(i, -(0.012 + bulge * Math.sin(Math.min(s * 2.4, 1) * Math.PI / 2)) + rand(-0.002, 0.002));
    }
    geo.computeVertexNormals();
    const strand = new THREE.Group();
    strand.position.set(Math.sin(phi) * 0.08, 0.055 - side * 0.03, -Math.cos(phi) * 0.088);
    strand.rotation.y = -phi;
    strand.add(new THREE.Mesh(geo, hairMat));
    strand.userData = { k, front, lean: front ? 0.32 : 0.06 };
    hairBack.add(strand);
    strands.push(strand);
  }

  // Fins: frills at the hips where skin turns to scales, a thin fin down the back of the tail, the fluke.
  const finMat = new THREE.MeshPhysicalMaterial({ map: finTexture(), transparent: true, roughness: 0.3, side: THREE.DoubleSide, depthWrite: false, iridescence: 0.8, iridescenceIOR: 1.4 });
  const t0b = bones.tail0.userData.bind;
  for (const sx of [-1, 1]) {
    const s = new THREE.Shape();
    s.moveTo(0, 0);
    s.quadraticCurveTo(0.06, -0.05, 0.075, -0.21);
    s.quadraticCurveTo(0.03, -0.15, 0.0, -0.13);
    const f = fin(s, finMat);
    f.position.set(sx * 0.122, -0.035 - t0b.y, 0.01);
    f.scale.x = sx;
    f.rotation.set(0, sx * 1.2, sx * 0.15);
    bones.tail0.add(f);
  }
  const ds = new THREE.Shape();
  ds.moveTo(0, 0);
  ds.quadraticCurveTo(-0.05, -0.15, 0, -0.32);
  ds.lineTo(0, 0);
  const dorsal = fin(ds, finMat);
  dorsal.rotation.y = Math.PI / 2;
  dorsal.position.set(0, -0.06, -0.05);
  bones.tail1.add(dorsal);
  const s = new THREE.Shape();
  s.moveTo(0, 0.03);
  s.bezierCurveTo(0.1, 0.0, 0.26, -0.08, 0.38, -0.3);
  s.bezierCurveTo(0.3, -0.27, 0.22, -0.3, 0.16, -0.33);
  s.quadraticCurveTo(0.06, -0.24, 0, -0.17);
  s.quadraticCurveTo(-0.06, -0.24, -0.16, -0.33);
  s.bezierCurveTo(-0.22, -0.3, -0.3, -0.27, -0.38, -0.3);
  s.bezierCurveTo(-0.26, -0.08, -0.1, 0.0, 0, 0.03);
  const fluke = fin(s, finMat);
  fluke.position.y = -0.02;
  bones.tail2.add(fluke);

  const arms = [['L', 1], ['R', -1]].map(([S2, side]) => ({ shoulder: bones[`shoulder${S2}`], elbow: bones[`elbow${S2}`], side }));
  return {
    root, head: bones.head, torso: bones.spine, hairBack, strands, arms,
    tail: bones.tail0, mid: bones.tail1, fluke: bones.tail2, coats: [body, tail, head, handL, handR],
  };
}

const _e = new THREE.Euler(), _q = new THREE.Quaternion(), _qa = new THREE.Quaternion(), _z = new THREE.Vector3(0, 0, 1);

// sit: 0 = straight (swimming, leaping), 1 = sitting with the tail over the edge.
// wave: 0..1, how far her right arm is raised in a wave.
function pose(m, t, sit, wave = 0) {
  m.tail.rotation.x = lerp(0, -1.45, sit);
  m.mid.rotation.x = lerp(Math.sin(t * 5) * 0.15, 1.2 + Math.sin(t * 1.3) * 0.1, sit);
  m.fluke.rotation.x = lerp(Math.sin(t * 5 - 1) * 0.45, Math.sin(t * 2.4) * 0.3, sit);
  m.torso.rotation.x = lerp(0, -0.12, sit) + Math.sin(t * 1.6) * 0.01 * sit;
  // Angles below are for an arm hanging straight down; the bind pose has it out by A_POSE.
  for (const a of m.arms) {
    // Straight: arms overhead, like diving. Sitting: leaning back on her hands.
    let sx = lerp(-2.95, 0.5, sit), sz = a.side * lerp(0.12, 0.28, sit), ez = 0;
    if (a.side < 0) { // her right arm waves
      sx = lerp(sx, -0.25, wave);
      sz = lerp(sz, -2.5, wave);
      ez = lerp(0, -0.5 + Math.sin(t * 9) * 0.45, wave);
    }
    a.shoulder.rotation.set(sx, 0, sz - a.side * A_POSE);
    _e.set(lerp(0, -0.1, sit), 0, ez);
    _qa.setFromAxisAngle(_z, a.side * A_POSE);
    a.elbow.quaternion.copy(_qa).multiply(_q.setFromEuler(_e)).multiply(_qa.invert());
  }
  // Each strand sways on its own; out of the water the hair hangs, in a leap it streams back.
  m.hairBack.rotation.x = (1 - sit) * 0.15;
  for (const st of m.strands) {
    const { k, lean } = st.userData;
    st.rotation.x = lean * sit + 0.05 + Math.sin(t * 0.9 + k * 0.37) * 0.03;
    st.rotation.z = Math.sin(t * 0.7 + k * 0.61) * 0.025;
  }
}

// Leaps out of the water near the raft, then climbs up to sit on the edge for a while, waves, and dives back in.
class Mermaid {
  constructor(ctx, raft) {
    this.ctx = ctx;
    this.raft = raft;
    this.m = build();
    this.root = this.m.root;
    ctx.scene.add(this.m.root);
    this.phase = 'leap';
    this.pt = 0;
    this.t = 0;
    this.s = raftToWorld(raft, 5.4, -2.6);
    this.e = raftToWorld(raft, 2.6, -1.3);
    this.wasUnder = true;
    this.nextFlick = rand(2, 4);
    this.waves = [rand(3, 6), rand(16, 22)];
    this.tmp = new THREE.Vector3();
    this.dir = new THREE.Vector3();
  }

  // Splash where a point crosses the surface (world space), once per crossing.
  surface(worldPos, count, power) {
    const wh = sampleWater(worldPos.x, worldPos.z).height;
    const under = worldPos.y < wh;
    if (under !== this.wasUnder) this.ctx.splash.emit(worldPos.x, wh, worldPos.z, count, power, 1.4);
    this.wasUnder = under;
  }

  update(dt) {
    this.t += dt;
    this.pt += dt;
    const m = this.m;
    const t = this.t;

    if (this.phase === 'leap') {
      const dur = 1.9;
      const H = 1.7;
      const u = Math.min(this.pt / dur, 1);
      const x = lerp(this.s.x, this.e.x, u);
      const z = lerp(this.s.z, this.e.z, u);
      const wh = sampleWater(x, z).height;
      m.root.position.set(x, wh - 0.9 + 4 * (H + 0.9) * u * (1 - u), z);
      this.dir.set((this.e.x - this.s.x) / dur, (4 * (H + 0.9) * (1 - 2 * u)) / dur, (this.e.z - this.s.z) / dur).normalize();
      m.root.quaternion.setFromUnitVectors(UP, this.dir);
      pose(m, t, 0);
      this.surface(m.root.position, 45, 3);
      if (u >= 1) { this.phase = 'under'; this.pt = 0; m.root.visible = false; }
      return true;
    }

    if (this.phase === 'under') {
      if (this.pt > 1.8) {
        this.raft.root.add(m.root);
        m.root.quaternion.identity();
        m.root.visible = true;
        this.wasUnder = true;
        this.phase = 'climb';
        this.pt = 0;
      }
      return true;
    }

    if (this.phase === 'climb') {
      const u = ease(this.pt / 2.4);
      bezier(new THREE.Vector3(SEAT.x, -1.0, 1.75), new THREE.Vector3(SEAT.x, 0.55, 1.3), SEAT, u, m.root.position);
      pose(m, t, ease((u - 0.5) / 0.5));
      m.head.getWorldPosition(this.tmp);
      this.surface(this.tmp, 50, 3.2);
      if (this.pt >= 2.4) { this.phase = 'sit'; this.pt = 0; }
      return true;
    }

    if (this.phase === 'sit') {
      const p = this.pt;
      const wave = Math.max(...this.waves.map((w) => window01(p, w, w + 2.6, 0.5)));
      pose(m, t, 1, wave);
      m.head.rotation.y = Math.sin(p * 0.3) * 0.4 * (1 - wave);
      m.head.rotation.z = Math.sin(p * 0.5) * 0.06;
      // Flick the tail now and then, splashing.
      if (p > this.nextFlick) {
        this.nextFlick = p + rand(3, 6);
        this.flick = 0.6;
        m.fluke.getWorldPosition(this.tmp);
        this.ctx.splash.emit(this.tmp.x, sampleWater(this.tmp.x, this.tmp.z).height, this.tmp.z, 12, 1.6, 0.8);
      }
      if (this.flick > 0) {
        this.flick -= dt;
        m.mid.rotation.x -= Math.sin((this.flick / 0.6) * Math.PI) * 0.35;
      }
      if (p > SIT_SECONDS) { this.phase = 'leave'; this.pt = 0; this.wasUnder = false; }
      return true;
    }

    if (this.phase === 'leave') {
      const dur = 1.9;
      const u = Math.min(this.pt / dur, 1);
      bezier(SEAT, new THREE.Vector3(SEAT.x, 0.85, 1.35), new THREE.Vector3(SEAT.x, -1.1, 2.4), ease(u), m.root.position);
      m.root.rotation.set(lerp(0, 2.5, ease(u)), 0, 0); // tip forward into a dive
      pose(m, t, 1 - ease(u / 0.45));
      m.head.getWorldPosition(this.tmp);
      this.surface(this.tmp, 50, 3);
      if (u >= 1) { this.phase = 'gone'; this.pt = 0; m.root.visible = false; }
      return true;
    }

    return this.pt < 0.8;
  }

  dispose() {
    disposeTree(this.m.root, new Set(Object.values(shapes)));
  }
}

export default {
  id: 'mermaid',
  weight: 1,
  canAppear: (env) => env.weather !== 'storm',
  prepare,
  create: (ctx, raft) => new Mermaid(ctx, raft),
};

// For the dev studio: the bare model and its poses.
export const _dev = { build, apply: (m, p) => pose(m, p.t ?? 0, p.sit ?? 0, p.wave ?? 0), poses: { SIT: { sit: 1 }, STRAIGHT: { sit: 0 }, WAVE: { sit: 1, wave: 1, t: 0.2 } } };
