import * as THREE from 'three';
import { rand, ease, lerp, lerpAngle, bezier, window01, disposeTree, canvasTexture } from './util.js';
import { Sculpt, furCoat } from './sculpt.js';

// A herring gull: white head and body, pale silver-grey back and wings, black wingtips with white spots,
// a yellow bill with a red spot, pale eyes with an orange ring, pink legs.
const WHITE = '#f4f4f1';
const MANTLE = '#a8b4bf';
const BLACK = '#17181b';

// Bind pose: head toward +x, origin in the middle of the body. Units before SCALE.
const EYE = [0.284, 0.077, 0.035];
const NECK_AT = [0.13, 0.03];
const HEAD_AT = [0.235, 0.055];
const TAIL_AT = [-0.15, 0.01];

const R_FEATHER = [1, 0, 0, 0], R_BILL = [0, 1, 0, 0];

function bodySculpt() {
  const s = new Sculpt();
  const f = (c, r, o = {}) => s.ellipsoid(c, r, { region: R_FEATHER, fur: 0, k: 0.04, ...o });
  f([0, 0, 0], [0.16, 0.078, 0.078], { k: 0 });
  f([0.085, -0.008, 0], [0.1, 0.082, 0.076]);                          // full breast
  f([-0.1, -0.015, 0], [0.12, 0.058, 0.064], { k: 0.05 });             // belly and vent
  f([-0.02, 0.032, 0], [0.15, 0.05, 0.07]);                            // back
  f([-0.2, 0.012, 0], [0.09, 0.02, 0.048], { bone: [['body', 0.5], ['tail', 0.5]] });
  f([-0.275, 0.012, 0], [0.065, 0.008, 0.046], { k: 0.02, bone: 'tail' }); // tail fan
  s.cone([0.11, 0.02, 0], [0.225, 0.052, 0], 0.06, 0.044, { region: R_FEATHER, fur: 0, k: 0.04, bone: [['body', 0.3], ['neck', 0.7]] });
  // Head: rounded crown sloping to the bill, flat cheeks.
  const h = (c, r, o = {}) => f(c, r, { bone: 'head', k: 0.03, ...o });
  h([0.262, 0.068, 0], [0.052, 0.046, 0.039]);
  h([0.284, 0.087, 0], [0.04, 0.024, 0.029]);
  h([0.3, 0.06, 0], [0.03, 0.028, 0.026], { k: 0.02 });
  s.ellipsoid(EYE, [0.0085, 0.0085, 0.0085], { sub: true, mirror: true, k: 0.004 });
  // Bill: deep and narrow, hooked at the tip, with the bulge (gonys) on the lower mandible.
  const b = (c, r, o = {}) => s.ellipsoid(c, r, { region: R_BILL, fur: 0, bone: 'head', k: 0.008, ...o });
  b([0.322, 0.055, 0], [0.03, 0.016, 0.0115], { k: 0.012 });
  b([0.352, 0.051, 0], [0.028, 0.0105, 0.0075]);
  b([0.377, 0.046, 0], [0.01, 0.0085, 0.0055], { k: 0.006 });          // hook
  b([0.335, 0.039, 0], [0.038, 0.008, 0.009]);                         // lower mandible
  b([0.36, 0.037, 0], [0.013, 0.0075, 0.0065], { k: 0.006 });          // gonys
  return s;
}

// Folded wings: lying along the flanks and back, the black primaries crossing over the tail.
function wingSculpt() {
  const s = new Sculpt();
  const w = (c, r, o = {}) => s.ellipsoid(c, r, { region: R_FEATHER, fur: 0, k: 0.02, mirror: true, ...o });
  w([-0.02, 0.038, 0.05], [0.15, 0.056, 0.026], { rot: [0.35, -0.1, 0.04] });    // coverts, tucked into the flank
  w([-0.13, 0.045, 0.04], [0.08, 0.036, 0.02], { rot: [0.15, -0.12, 0] });      // tertials
  w([-0.22, 0.043, 0.03], [0.1, 0.008, 0.021], { rot: [0, -0.1, 0.02], k: 0.012 }); // primaries, tapering
  w([-0.32, 0.045, 0.019], [0.07, 0.006, 0.013], { rot: [0, -0.12, 0.02], k: 0.012 });
  return s;
}

const FEATHER_GLSL = /* glsl */ `
const vec3 WHITE = vec3(0.95, 0.95, 0.94);
const vec3 MANTLE = vec3(0.6, 0.655, 0.7);
const vec3 BLACK = vec3(0.09, 0.09, 0.1);
// Overlapping feathers: each a soft scale, a touch darker where the next one covers it.
float feathers(vec3 p, float size) {
  vec3 q = p / size;
  vec3 i = floor(q), f = fract(q);
  float d1 = 9.0, d2 = 9.0;
  for (int z = -1; z <= 1; z++) for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec3 o = vec3(x, y, z);
    vec3 r = o + hash33(i + o) * 0.8 + 0.1 - f;
    float d = dot(r, r);
    if (d < d1) { d2 = d1; d1 = d; } else if (d < d2) d2 = d;
  }
  return smoothstep(0.0, 0.35, sqrt(d2) - sqrt(d1));
}
`;

const BODY_GLSL = FEATHER_GLSL + /* glsl */ `
vec3 coat(vec3 p, vec3 n, vec4 region, vec4 aux) {
  // Grey upperparts: the back between the nape and the rump, down the sides to the folded wing.
  float mantle = smoothstep(0.0, 0.012, p.y - 0.012 + abs(p.x + 0.02) * 0.08) * smoothstep(0.17, 0.11, p.x) * smoothstep(-0.22, -0.14, p.x);
  mantle = max(mantle, smoothstep(0.35, 0.65, n.y) * smoothstep(0.19, 0.14, p.x) * smoothstep(-0.2, -0.12, p.x));
  vec3 col = mix(WHITE, MANTLE, mantle);
  col *= 0.97 + 0.05 * vnoise(p * vec3(30.0, 60.0, 60.0));
  // Bill: yellow, paler at the tip, red spot on the gonys, a dark line where the mandibles meet.
  vec3 bill = mix(vec3(0.96, 0.78, 0.2), vec3(0.95, 0.85, 0.55), smoothstep(0.365, 0.385, p.x));
  bill = mix(bill, vec3(0.85, 0.2, 0.1), smoothstep(0.012, 0.006, distance(p.xy, vec2(0.362, 0.033))) * step(abs(p.z), 0.009));
  bill = mix(bill, vec3(0.35, 0.25, 0.1), smoothstep(0.0025, 0.0008, abs(p.y - 0.046 + (p.x - 0.31) * 0.12)) * smoothstep(0.3, 0.31, p.x));
  col = mix(col, bill, region.y);
  // Orange ring round the eye.
  float de = distance(vec3(p.x, p.y, abs(p.z)), vec3(${EYE}));
  col = mix(col, vec3(0.95, 0.55, 0.18), smoothstep(0.0125, 0.0105, de) * smoothstep(0.0075, 0.009, de));
  return col;
}
float coatRoughness(vec3 p, vec4 region) { return mix(0.78, 0.35, region.y); }
`;

const WING_GLSL = FEATHER_GLSL + /* glsl */ `
vec3 coat(vec3 p, vec3 n, vec4 region, vec4 aux) {
  vec3 col = MANTLE * (0.965 + 0.035 * feathers(p * vec3(0.5, 1.0, 1.0), 0.012));
  // White trailing edge of the secondaries along the bottom, the tertial crescent behind.
  col = mix(col, WHITE, smoothstep(0.016, 0.006, p.y + 0.005) * smoothstep(-0.18, -0.14, p.x) * smoothstep(0.11, 0.05, p.x));
  col = mix(col, WHITE, smoothstep(0.012, 0.004, abs(p.x + 0.185 + (p.y - 0.04) * 0.6)) * step(0.02, p.y));
  // Black primaries, each tip with a white spot.
  float prim = smoothstep(-0.185, -0.205, p.x);
  // Feather edges along the stack, and the small white tip of each one, staggered toward the end.
  float edges = 0.85 + 0.15 * smoothstep(0.0, 0.3, abs(fract(p.x * 70.0 + abs(p.z) * 200.0) - 0.5));
  float tips = 0.0;
  for (int i = 0; i < 5; i++) {
    float x = -0.29 - float(i) * (0.026 - float(i) * 0.003);
    tips = max(tips, smoothstep(0.0055, 0.003, length(vec2(p.x - x, (abs(p.z) - 0.022 + float(i) * 0.002) * 1.4))) * step(0.035, p.y));
  }
  col = mix(col, mix(BLACK * edges, WHITE, tips), prim);
  return col;
}
`;

function eyeTexture() {
  return canvasTexture(64, (g, s) => {
    g.fillStyle = '#f2e48a';
    g.fillRect(0, 0, s, s);
    const c = s / 2;
    for (let i = 0; i < 40; i++) {
      g.fillStyle = `rgba(150,120,40,${Math.random() * 0.3})`;
      g.beginPath();
      g.arc(c + (Math.random() - 0.5) * s * 0.6, c + (Math.random() - 0.5) * s * 0.6, 1 + Math.random() * 2, 0, Math.PI * 2);
      g.fill();
    }
    g.fillStyle = '#060606';
    g.beginPath();
    g.arc(c, c, s * 0.14, 0, Math.PI * 2);
    g.fill();
  });
}

// One leg: pink scaly tarsus, a knobbly ankle, three webbed toes and a little hind toe.
// Origin at the top of the visible leg; the foot points +x.
function legGeometry() {
  const s = new Sculpt();
  const o = { region: R_FEATHER, fur: 0, bone: 'leg', k: 0.004 };
  s.cone([0, 0.0, 0], [0.004, -0.07, 0], 0.0055, 0.0045, o);
  s.ellipsoid([0.004, -0.071, 0], [0.006, 0.006, 0.0055], o);
  for (const a of [-0.45, 0, 0.45]) {
    const dx = Math.cos(a), dz = Math.sin(a);
    s.cone([0.006, -0.073, 0], [0.006 + dx * 0.052, -0.076, dz * 0.052], 0.0035, 0.002, o);
  }
  // Webbing between the toes.
  s.ellipsoid([0.03, -0.0755, 0], [0.026, 0.0015, 0.018], { ...o, k: 0.003 });
  s.cone([0.0, -0.072, 0], [-0.014, -0.075, 0], 0.0025, 0.0018, o);
  return s.build({ min: [-0.025, -0.085, -0.045], max: [0.065, 0.01, 0.045], cell: 0.0015, bones: { leg: 0 }, ao: 0.004 });
}

// ---------- spread wings, for flight: feather cards ----------
// Flat shape in the xz plane (shape y becomes z, outward along the wing), UVs normalised to its bounds.
function flat(shape, segments = 12) {
  const g = new THREE.ShapeGeometry(shape, segments).rotateX(Math.PI / 2);
  g.computeBoundingBox();
  const bb = g.boundingBox;
  const p = g.attributes.position, uv = g.attributes.uv;
  for (let i = 0; i < p.count; i++) uv.setXY(i, (p.getX(i) - bb.min.x) / (bb.max.x - bb.min.x), (p.getZ(i) - bb.min.z) / (bb.max.z - bb.min.z));
  g.computeVertexNormals();
  return g;
}

// A long feather: rounded tip, narrow quill end, laid along +z from the origin.
function featherShape(len, width) {
  const s = new THREE.Shape();
  s.moveTo(-width * 0.3, 0);
  s.quadraticCurveTo(-width * 0.6, len * 0.6, -width * 0.15, len);
  s.quadraticCurveTo(width * 0.4, len * 0.98, width * 0.5, len * 0.75);
  s.quadraticCurveTo(width * 0.55, len * 0.3, width * 0.3, 0);
  return s;
}

// Textures for the wing parts. u runs across (x), v along the feather or wing (outward).
function featherTexture(kind) {
  return canvasTexture(128, (g, s) => {
    const grad = g.createLinearGradient(0, 0, 0, s);
    if (kind === 'secondary') {
      grad.addColorStop(0, MANTLE); grad.addColorStop(1, MANTLE);
    } else {
      grad.addColorStop(0, MANTLE); grad.addColorStop(0.3, MANTLE); grad.addColorStop(0.42, BLACK); grad.addColorStop(1, BLACK);
    }
    g.fillStyle = grad;
    g.fillRect(0, 0, s, s);
    if (kind === 'mirror') { g.fillStyle = WHITE; g.fillRect(0, s * 0.74, s, s * 0.14); }
    if (kind !== 'secondary') { g.fillStyle = WHITE; g.beginPath(); g.ellipse(s / 2, s, s * 0.4, s * 0.07, 0, 0, Math.PI * 2); g.fill(); }
    // Vane barbs and the shaft.
    g.globalAlpha = 0.12;
    g.strokeStyle = '#000';
    for (let y = 0; y < s; y += 3) { g.beginPath(); g.moveTo(s * 0.45, y); g.lineTo(0, y + 6); g.moveTo(s * 0.45, y); g.lineTo(s, y + 6); g.stroke(); }
    g.globalAlpha = 0.5;
    g.strokeStyle = '#e8e8e8';
    g.lineWidth = 2;
    g.beginPath(); g.moveTo(s * 0.45, 0); g.lineTo(s * 0.45, s); g.stroke();
    g.globalAlpha = 1;
  });
}

function innerWingTexture() {
  return canvasTexture(256, (g, s) => {
    // u: 0 trailing edge .. 1 leading edge; v: body .. elbow.
    g.fillStyle = MANTLE;
    g.fillRect(0, 0, s, s);
    // Rows of coverts.
    for (let row = 0; row < 3; row++) {
      const u = 0.45 + row * 0.17;
      for (let v = 0; v < s; v += 14) {
        g.fillStyle = `rgba(${row === 2 ? '255,255,255' : '90,100,110'},0.12)`;
        g.beginPath(); g.ellipse(u * s, v, s * 0.08, 9, 0, 0, Math.PI * 2); g.fill();
      }
    }
    // Secondaries with white tips: the white trailing edge.
    for (let v = 0; v < s; v += 22) {
      g.fillStyle = 'rgba(70,80,90,0.25)';
      g.fillRect(0, v, s * 0.32, 1.5);
    }
    g.fillStyle = WHITE;
    g.fillRect(0, 0, s * 0.11, s);
  });
}

function buildWing(mats, side) {
  // Shoulder pivot -> inner wing -> elbow pivot -> hand with primary feathers.
  const shoulder = new THREE.Group();
  shoulder.position.set(0.04, 0.03, side * 0.06);
  const inner = new THREE.Shape();
  inner.moveTo(0.1, 0);
  inner.bezierCurveTo(0.12, 0.12, 0.08, 0.3, 0.05, 0.38);
  inner.lineTo(-0.13, 0.38);
  for (let i = 0; i < 6; i++) {
    const z = 0.38 - (i + 1) * 0.063;
    inner.quadraticCurveTo(-0.165, z + 0.03, -0.14 + (i === 5 ? 0.04 : 0), z);
  }
  inner.lineTo(-0.1, 0);
  shoulder.add(new THREE.Mesh(flat(inner), mats.inner));
  const elbow = new THREE.Group();
  elbow.position.set(-0.02, 0, 0.36);
  const hand = new THREE.Shape();
  hand.moveTo(0.05, 0);
  hand.bezierCurveTo(0.04, 0.1, 0.0, 0.18, -0.06, 0.22);
  hand.lineTo(-0.15, 0.12);
  hand.lineTo(-0.14, 0);
  elbow.add(new THREE.Mesh(flat(hand), mats.hand));
  for (let i = 0; i < 9; i++) {
    const len = 0.19 + i * 0.019;
    const f = new THREE.Mesh(flat(featherShape(len, 0.048), 6), i >= 7 ? mats.mirror : mats.primary);
    f.position.set(-0.025 - i * 0.014, 0.0015 * i, 0.04 + i * 0.011);
    f.rotation.y = -0.1 - i * 0.075; // fan back toward the trailing edge
    elbow.add(f);
  }
  shoulder.add(elbow);
  shoulder.scale.z = side;
  return { shoulder, elbow, side };
}

// Wing card material: the texture on top, paler underneath (white underwing, grey flight feathers).
function cardMaterial(map) {
  const m = new THREE.MeshStandardMaterial({ map, roughness: 0.75, side: THREE.DoubleSide });
  m.onBeforeCompile = (sh) => {
    sh.fragmentShader = sh.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      if (gl_FrontFacing) { // the underside (cards face down)
        float dark = 1.0 - smoothstep(0.1, 0.3, diffuseColor.r);
        diffuseColor.rgb = mix(mix(diffuseColor.rgb, vec3(0.86, 0.88, 0.9), 0.75), diffuseColor.rgb, dark);
      }`);
  };
  return m;
}

// Sculpted geometry, built once in the background (prepare) and shared by every visit.
const BODY_OPTS = { min: [-0.36, -0.1, -0.1], max: [0.4, 0.125, 0.1], cell: 0.004, bones: { body: 0, neck: 1, head: 2, tail: 3 }, ao: 0.012 };
const WING_OPTS = { min: [-0.42, -0.03, -0.11], max: [0.15, 0.1, 0.11], cell: 0.004, bones: { body: 0 }, ao: 0.012 };
const shapes = {};
let preparing = null;
function prepare() {
  preparing ??= (async () => {
    shapes.body ??= await bodySculpt().buildAsync(BODY_OPTS);
    shapes.wings ??= await wingSculpt().buildAsync(WING_OPTS);
    shapes.leg ??= legGeometry();
  })();
  return preparing;
}

function buildDetailedGull() {
  // Skeleton: body, neck, head, tail.
  const bones = {};
  const mk = (name, parent, x, y) => {
    const b = new THREE.Bone();
    b.userData.bind = new THREE.Vector3(x, y, 0);
    if (parent) { b.position.copy(b.userData.bind).sub(parent.userData.bind); parent.add(b); } else b.position.set(x, y, 0);
    bones[name] = b;
    return b;
  };
  const body = mk('body', null, 0, 0);
  const neck = mk('neck', body, ...NECK_AT);
  const head = mk('head', neck, ...HEAD_AT);
  const tail = mk('tail', body, ...TAIL_AT);
  body.updateMatrixWorld(true);
  const skeleton = new THREE.Skeleton([body, neck, head, tail]);

  const geo = shapes.body ?? (shapes.body = bodySculpt().build(BODY_OPTS));
  const coat = furCoat(geo, skeleton, body, { coatGLSL: BODY_GLSL, shells: 0, roughness: 0.78, rim: 0.25, glossy: true });
  const wingGeo = shapes.wings ?? (shapes.wings = wingSculpt().build(WING_OPTS));
  const folded = furCoat(wingGeo, null, null, { coatGLSL: WING_GLSL, shells: 0, roughness: 0.75, rim: 0.25 });
  body.add(folded.group); // rides on the body bone

  // Eyes: pale yellow with a black pupil, set in the orange ring.
  const eyeMat = new THREE.MeshPhysicalMaterial({ map: eyeTexture(), roughness: 0.2, clearcoat: 1, clearcoatRoughness: 0.05 });
  const eyeGeo = new THREE.SphereGeometry(0.0078, 14, 10);
  { const p = eyeGeo.attributes.position, uv = eyeGeo.attributes.uv; for (let i = 0; i < p.count; i++) uv.setXY(i, p.getX(i) / 0.0156 + 0.5, p.getY(i) / 0.0156 + 0.5); }
  for (const side of [1, -1]) {
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.set(EYE[0] - HEAD_AT[0], EYE[1] - HEAD_AT[1], side * (EYE[2] - 0.0015));
    eye.rotation.y = side > 0 ? 0.25 : Math.PI - 0.25;
    head.add(eye);
  }

  // Legs: pink, hung from the body; each group's origin is the top of the leg (see setLegs).
  const legMat = new THREE.MeshStandardMaterial({ color: '#e8a294', roughness: 0.55 });
  const legGeo = shapes.leg ?? (shapes.leg = legGeometry());
  const legs = [1, -1].map((side) => {
    const leg = new THREE.Mesh(legGeo, legMat);
    leg.position.set(-0.02, -0.065, side * 0.025);
    leg.rotation.y = -side * 0.12;
    body.add(leg);
    return leg;
  });

  const mats = {
    inner: cardMaterial(innerWingTexture()),
    hand: cardMaterial(innerWingTexture()),
    primary: cardMaterial(featherTexture('primary')),
    mirror: cardMaterial(featherTexture('mirror')),
  };
  const left = buildWing(mats, 1);
  const right = buildWing(mats, -1);
  body.add(left.shoulder, right.shoulder);

  const g = new THREE.Group();
  g.add(coat.group);
  return { group: g, left, right, tail, legs, folded: folded.group, neck, head, coat };
}

// Standing on top of the LinkedIn crate (raft-local; crate top is y 0.40), toward its outer front corner,
// the side away from the sail.
const PERCH = new THREE.Vector3(-0.96, 0.51, 0.44);
// Flight paths are raft-local and keep the bird and its wingspan clear of the sail (x -0.4..0.86, z 0.09):
// it glides in from the left and in front, and takes off up and toward the camera before turning away.
const IN_CTRL = new THREE.Vector3(-4, 4.5, 2);
const OUT = {
  [1]: { ctrl: new THREE.Vector3(-1.5, 2.5, 3.5), end: new THREE.Vector3(26, 10, -4) },
  [-1]: { ctrl: new THREE.Vector3(-5, 0.6, -2), end: new THREE.Vector3(-26, 9, -12) },
};
// Perched, it faces along the raft (yaw near 0 or PI), so a stretched wing never reaches into the sail.
const PERCH_YAW = 0.45;
const SCALE = 0.8;

function setWings(b, flap, bend, sweep, fold) {
  // Folding: the spread wings sweep back and shrink, then the sculpted folded wings take over.
  b.folded.visible = fold > 0.4;
  b.folded.scale.x = lerp(0.7, 1, ease((fold - 0.4) / 0.6));
  for (const w of [b.left, b.right]) {
    w.shoulder.visible = fold < 0.85;
    // Scale is applied before rotation, so mirror the angles for the right wing.
    w.shoulder.rotation.x = -flap * w.side * (1 - fold);
    w.shoulder.rotation.y = -1.45 * w.side * fold; // sweep back along the body
    w.shoulder.scale.x = 1 - 0.55 * fold;
    w.shoulder.position.y = 0.03 + 0.035 * fold;   // lie on top of the back
    w.elbow.rotation.x = -bend * w.side * (1 - fold);
    w.elbow.rotation.y = sweep * w.side * (1 - fold);
    w.elbow.scale.setScalar(1 - 0.5 * fold); // black wingtips cross past the tail when folded
  }
}

// down 0: tucked back under the tail for flight; 1: standing.
function setLegs(b, down) {
  for (const leg of b.legs) {
    leg.rotation.z = lerp(-(Math.PI / 2 - 0.2), 0, down);
    leg.position.x = lerp(-0.1, -0.02, down);
  }
}

// The nearest yaw to `yaw` that faces along the raft, within PERCH_YAW of 0 or PI.
function facingAlong(yaw) {
  const a = THREE.MathUtils.euclideanModulo(yaw + Math.PI / 2, Math.PI * 2) - Math.PI / 2; // -PI/2 .. 3PI/2
  const base = a < Math.PI / 2 ? 0 : Math.PI;
  return base + THREE.MathUtils.clamp(a - base, -PERCH_YAW, PERCH_YAW);
}

// One gull glides in, lands on the crate, looks around, then flies off.
class GullGuest {
  constructor(ctx, raft) {
    this.ctx = ctx;
    this.raft = raft;
    this.b = buildDetailedGull();
    this.g = this.b.group;
    this.root = this.g;
    this.g.scale.setScalar(SCALE);
    this.g.rotation.order = 'YXZ';
    ctx.scene.add(this.g);

    const rz = raft.root.position.z - 6;
    this.from = new THREE.Vector3(ctx.viewHalfWidth(rz) + 4, 9, rz);
    this.g.position.copy(this.from);
    this.prev = this.from.clone();
    this.phase = 'in';
    this.pt = 0;
    this.t = 0;
    this.stay = rand(18, 30);
    this.stretchAt = rand(5, this.stay - 6);
    this.nextTurn = rand(2, 4);
    this.yaw = 0;
    this.targetYaw = 0;
    this.hop = 0;
    this.v = new THREE.Vector3();
    this.target = new THREE.Vector3();
    this.ctrl = new THREE.Vector3();
  }

  // Face along the flight path, nose following the climb or descent.
  faceVelocity(extraPitch = 0) {
    this.v.subVectors(this.g.position, this.prev);
    const horiz = Math.hypot(this.v.x, this.v.z);
    if (horiz > 1e-4) this.worldYaw = Math.atan2(-this.v.z, this.v.x);
    const pitch = THREE.MathUtils.clamp(Math.atan2(this.v.y, horiz), -0.5, 0.5) + extraPitch;
    this.g.rotation.set(0, this.worldYaw ?? 0, pitch);
    this.prev.copy(this.g.position);
  }

  update(dt) {
    this.t += dt;
    this.pt += dt;
    const b = this.b;
    const t = this.t;
    b.tail.rotation.z = Math.sin(t * 1.1) * 0.08;

    if (this.phase === 'in') {
      const dur = 7;
      const u = Math.min(this.pt / dur, 1);
      const e = 1 - (1 - u) * (1 - u);
      this.raft.root.localToWorld(this.target.copy(PERCH));
      this.raft.root.localToWorld(this.ctrl.copy(PERCH).add(IN_CTRL));
      bezier(this.from, this.ctrl, this.target, e, this.g.position);
      const flare = ease((u - 0.82) / 0.18);
      this.faceVelocity(flare * 0.7);
      if (u < 0.5) setWings(b, Math.sin(t * 9) * 0.55, Math.sin(t * 9 - 0.9) * 0.45 - 0.1, Math.max(0, -Math.sin(t * 9)) * 0.25, 0);
      else if (flare <= 0) setWings(b, 0.12 + Math.sin(t * 1.5) * 0.05, -0.08, 0.1, 0);
      else setWings(b, 0.35 + Math.sin(t * 15) * 0.7, Math.sin(t * 15 - 0.9) * 0.4, 0.15, 0);
      setLegs(b, ease((u - 0.7) / 0.25));
      if (u >= 1) {
        this.raft.root.add(this.g);
        this.g.position.copy(PERCH);
        this.yaw = (this.worldYaw ?? 0) - this.raft.root.rotation.y;
        this.targetYaw = facingAlong(this.yaw);
        this.phase = 'perch';
        this.pt = 0;
      }
      return true;
    }

    if (this.phase === 'perch') {
      const p = this.pt;
      // Fold the wings once down; one big stretch partway through.
      const stretch = window01(p, this.stretchAt, this.stretchAt + 1.6, 0.4);
      const fold = ease(p / 0.6) * (1 - stretch * 0.8);
      setWings(b, 0.4 + Math.sin(t * 3) * 0.1, 0, 0, fold);
      setLegs(b, 1);
      // Shuffle round to face somewhere new now and then, with a little hop.
      if (p > this.nextTurn) {
        this.targetYaw = facingAlong(this.targetYaw + rand(-1.4, 1.4));
        this.nextTurn = p + rand(2.5, 6);
        this.hop = 0.3;
      }
      this.hop = Math.max(0, this.hop - dt);
      this.yaw = lerpAngle(this.yaw, this.targetYaw, Math.min(1, dt * 6));
      const look = Math.sin(p * 0.7) * 0.12 - window01((p * 0.37) % 7, 2, 3, 0.25) * 0.18; // look down now and then
      this.g.rotation.set(0, this.yaw, look * 0.5);
      // Gulls turn their heads in quick little jerks.
      if (p > (this.nextGlance ?? 0)) { this.glance = rand(-0.9, 0.9); this.nextGlance = p + rand(0.6, 2.2); }
      this.headYaw = lerp(this.headYaw ?? 0, this.glance ?? 0, Math.min(1, dt * 14));
      b.head.rotation.set(0, this.headYaw, look * 0.8);
      b.neck.rotation.set(0, this.headYaw * 0.3, 0);
      this.g.position.set(PERCH.x, PERCH.y + Math.sin((this.hop / 0.3) * Math.PI) * 0.06, PERCH.z);
      if (p > this.stay) {
        const dir = Math.random() < 0.5 ? -1 : 1;
        this.raft.root.localToWorld(this.ctrl.copy(PERCH).add(OUT[dir].ctrl));
        this.end = this.raft.root.localToWorld(PERCH.clone().add(OUT[dir].end));
        this.ctx.scene.attach(this.g);
        this.from.copy(this.g.position);
        this.prev.copy(this.from);
        const c = OUT[dir].ctrl;
        this.worldYaw = this.raft.root.rotation.y + Math.atan2(-c.z, c.x); // already facing the way it leaves
        this.phase = 'out';
        this.pt = 0;
      }
      return true;
    }

    // Take off and fly away, head straight again.
    b.head.rotation.y = lerp(b.head.rotation.y, 0, Math.min(1, dt * 5));
    const dur = 6;
    const u = Math.min(this.pt / dur, 1);
    bezier(this.from, this.ctrl, this.end, u * u, this.g.position);
    this.faceVelocity();
    const hard = this.pt < 2 ? 1.25 : 1;
    setWings(b, Math.sin(t * 11 * hard) * 0.6 * hard, Math.sin(t * 11 * hard - 0.9) * 0.45 - 0.1, Math.max(0, -Math.sin(t * 11)) * 0.25, 1 - ease((this.pt - 0.05) / 0.35));
    setLegs(b, 1 - ease((this.pt - 0.3) / 0.5));
    return u < 1;
  }

  dispose() {
    disposeTree(this.g, new Set(Object.values(shapes)));
  }
}

export default {
  id: 'gull',
  weight: 4,
  canAppear: (env) => env.sunElevation > 0.06 && !['rain', 'storm', 'fog'].includes(env.weather),
  prepare,
  create: (ctx, raft) => new GullGuest(ctx, raft),
};
