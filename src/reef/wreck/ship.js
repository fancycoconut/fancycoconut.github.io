import * as THREE from 'three';
import { MATERIAL, place } from './kit.js';

// The broken hull of a small pirate sloop, in ship space: x towards the bow, y up from the
// keel, z towards the viewer's side. t runs 0 (stern) .. 1 (bow), v 0 (keel) .. 1 (gunwale).
const V = THREE.Vector3;
const { smoothstep, lerp } = THREE.MathUtils;

const LENGTH = 14;
const STRAKES = 14;
const SEGMENTS = 46;
const QUARTERDECK_END = 0.27;
const DECK_BELOW_RAIL = 0.7;
const OAK = '#6b5138';
const DARK_OAK = '#4c3a2a';
const PALE_OAK = '#86694a';
const IRON = '#4a3a30';
const GUN_X = [-2.2, -0.6, 4.1];

const tAt = (x) => x / LENGTH + 0.5;
const keelY = (t) => 1.5 * smoothstep(t, 0.82, 1) ** 2 + 0.5 * smoothstep(-t, -0.2, 0);
const railY = (t) => 3 + 0.6 * (2 * t - 1) ** 2;
const halfBeam = (t) => (t < 0.5 ? lerp(1.75, 2.4, Math.sin(t * Math.PI)) : 2.4 * Math.sqrt(Math.max(0, 1 - ((t - 0.5) / 0.5) ** 2.6)));

function hullPoint(t, v, side) {
  const full = (1 - Math.max(1 - v, 0) ** 2.4) ** 0.6 * (1 - 0.1 * smoothstep(v, 0.65, 1.1));
  const breadth = lerp(full, Math.min(v, 1) ** 0.85, smoothstep(t, 0.7, 1));
  const y = keelY(t) + (railY(t) - keelY(t)) * v;
  return new V((t - 0.5) * LENGTH + smoothstep(t, 0.8, 1) * v, y, side * halfBeam(t) * breadth);
}

function hullNormal(t, v, side) {
  const along = hullPoint(Math.min(t + 0.01, 0.995), v, side).sub(hullPoint(t - 0.01, v, side));
  const up = hullPoint(t, v + 0.02, side).sub(hullPoint(t, Math.max(v - 0.02, 0.001), side));
  const n = along.cross(up).normalize();
  return n.z * side < 0 ? n.negate() : n;
}

// Where the planking is gone. Each is an ellipse in t and v on one side.
const HOLES = [
  { side: 1, t: 0.6, v: 0.62, rt: 0.115, rv: 0.27 },   // the breach the treasure spilled from
  { side: 1, t: 0.2, v: 0.6, rt: 0.03, rv: 0.1 },
  { side: 1, t: 0.86, v: 1, rt: 0.06, rv: 0.2 },
  { side: -1, t: 0.44, v: 0.95, rt: 0.09, rv: 0.36 },
  { side: -1, t: 0.8, v: 1, rt: 0.06, rv: 0.22 },
];
const PORTS = GUN_X.flatMap((x) => [1, -1].map((side) => ({ side, t: tAt(x), v: 0.9, rt: 0.026, rv: 0.045 })));

const inside = (hole, t, v, side, slack = 0) => hole.side === side
  && ((t - hole.t) / (hole.rt + slack)) ** 2 + ((v - hole.v) / hole.rv) ** 2 < 1;

// Runs of consecutive steps where isWhole holds, each cut into boards of a believable length.
function boards(kit, steps, isWhole, maxSteps) {
  const runs = [];
  let start = null;
  let limit = 0;
  for (let i = 0; i <= steps; i++) {
    const whole = i < steps && isWhole(i);
    if (whole && start === null) { start = i; limit = Math.round(kit.between(0.5, 1) * maxSteps); }
    if (start === null || (whole && i - start < limit)) continue;
    if (i > start) runs.push([start, i]);
    start = whole ? i : null;
    limit = maxSteps;
  }
  return runs;
}

function plankHull(kit) {
  for (const side of [1, -1]) {
    for (let s = 1; s < STRAKES + 4; s++) {
      const v0 = s / STRAKES + 0.004;
      const v1 = (s + 1) / STRAKES - 0.004;
      const mid = (v0 + v1) / 2;
      const steps = s < STRAKES ? SEGMENTS : Math.round(SEGMENTS * QUARTERDECK_END);
      const ragged = kit.between(-0.022, 0.022); // every plank snapped off somewhere else
      const isWhole = (i) => {
        const t = (i + 0.5) / SEGMENTS;
        return !HOLES.some((h) => inside(h, t, mid, side, ragged)) && !PORTS.some((h) => inside(h, t, mid, side));
      };
      for (const [from, to] of boards(kit, steps, isWhole, 12)) {
        const slack = kit.rnd() < 0.14 ? kit.between(0.02, 0.07) : 0; // sprung loose at one end
        const row = (v) => Array.from({ length: to - from + 1 }, (_, i) => {
          const t = (from + i) / SEGMENTS;
          return hullPoint(t, v, side).addScaledVector(hullNormal(t, v, side), (slack * i) / (to - from));
        });
        const normals = Array.from({ length: to - from + 1 }, (_, i) => hullNormal((from + i) / SEGMENTS, mid, side));
        const wale = s === 9 || s === 11; // the thick dark strakes that stiffen a hull
        kit.board(row(v0), row(v1), normals, wale ? 0.11 : 0.055, { color: wale ? DARK_OAK : OAK, shade: 0.2 });
      }
    }
  }
}

function frameHull(kit) {
  for (let x = -6.7; x < 6.5; x += 0.58) {
    const t = tAt(x);
    for (const side of [1, -1]) {
      const breach = HOLES.find((h) => h.side === side && Math.abs(t - h.t) < h.rt * 0.8);
      const snapped = breach && kit.rnd() < 0.45 ? kit.between(breach.v - 0.12, breach.v + 0.2) : 9;
      const top = Math.min(t < QUARTERDECK_END ? 1.25 : 1.02, snapped);
      const points = [];
      for (let v = 0.06; v < top; v += 0.1) points.push(hullPoint(t, v, side).addScaledVector(hullNormal(t, v, side), -0.09));
      for (let i = 1; i < points.length; i++) kit.beam(points[i - 1], points[i], 0.15, 0.17, { color: DARK_OAK });
    }
  }
  const spine = [...Array.from({ length: 12 }, (_, i) => hullPoint(i / 12, 0, 1)), ...[0, 0.35, 0.7, 1, 1.16].map((v) => hullPoint(1, v, 1))];
  for (let i = 1; i < spine.length; i++) kit.beam(spine[i - 1], spine[i], 0.24, 0.3, { color: DARK_OAK });
}

const deckY = (t) => railY(t) - DECK_BELOW_RAIL;
const deckHalfWidth = (t, y) => Math.abs(hullPoint(t, (y - keelY(t)) / (railY(t) - keelY(t)), 1).z) - 0.1;

function deckIsGone(x, z, ragged) {
  const hatch = Math.abs(x + 1.1) < 0.75 && Math.abs(z) < 0.62;
  const caved = ((x - 2.1) / (1.7 + ragged)) ** 2 + ((z - 1.2) / 1.5) ** 2 < 1;
  const rotted = ((x - 4.9) / (0.7 + ragged)) ** 2 + ((z + 0.7) / 0.5) ** 2 < 1;
  return hatch || caved || rotted;
}

function layDeck(kit, { from, to, height, isGone, color }) {
  const width = 0.23;
  const step = 0.3;
  const steps = Math.round((to - from) / step);
  for (let z = -2.3; z < 2.3; z += width + 0.014) {
    const ragged = kit.between(-0.35, 0.35);
    const isWhole = (i) => {
      const x = from + (i + 0.5) * step;
      const t = tAt(x);
      return Math.abs(z + width / 2) + width / 2 < deckHalfWidth(t, height(t)) && !isGone(x, z + width / 2, ragged);
    };
    for (const [a, b] of boards(kit, steps, isWhole, 13)) {
      const row = (at) => Array.from({ length: b - a + 1 }, (_, i) => {
        const x = from + (a + i) * step;
        return new V(x, height(tAt(x)), at);
      });
      const lift = kit.between(0.045, 0.06);
      kit.board(row(z), row(z + width), row(z).map(() => new V(0, 1, 0)), lift, { color, shade: 0.22 });
    }
  }
}

function buildDecks(kit) {
  for (let x = -3.1; x < 5.6; x += 0.85) {
    const t = tAt(x);
    const y = deckY(t) - 0.1;
    const w = deckHalfWidth(t, y);
    const end = x > 0.8 && x < 3.4 ? kit.between(-0.4, 0.5) : w; // beams snapped off where the deck caved in
    kit.beam(new V(x, y, -w), new V(x, y - (end < w ? 0.12 : 0), end), 0.16, 0.18, { color: DARK_OAK });
  }
  layDeck(kit, { from: -3.3, to: 6.1, height: deckY, isGone: deckIsGone, color: PALE_OAK });
  layDeck(kit, { from: -6.95, to: -3.2, height: quarterdeckY, isGone: () => false, color: PALE_OAK });
  // Coaming round the main hatch, with its grating slipped aside.
  const y = deckY(0.42) + 0.12;
  for (const z of [-0.68, 0.68]) kit.beam(new V(-1.95, y, z), new V(-0.25, y, z), 0.12, 0.2, { color: OAK });
  for (const x of [-1.9, -0.3]) kit.beam(new V(x, y, -0.68), new V(x, y, 0.68), 0.12, 0.2, { color: OAK });
  const frame = kit.frame;
  kit.frame = frame.clone().multiply(place(-1.3, y + 0.16, -0.55, 0.16, 0.35, 0.05));
  for (let i = -3; i <= 3; i++) {
    kit.box([1.5, 0.06, 0.07], { matrix: place(0, 0, i * 0.19), color: DARK_OAK });
    kit.box([0.07, 0.06, 1.25], { matrix: place(i * 0.23, 0.04, 0), color: DARK_OAK });
  }
  kit.frame = frame;
}

const quarterdeckY = (t) => railY(t) + 0.28;

// The wall of the captain's cabin, facing the main deck: a doorway and two windows.
function buildCabin(kit) {
  const x = -3.25;
  const t = tAt(x);
  const [low, high] = [deckY(t), quarterdeckY(t) + 0.05];
  const half = deckHalfWidth(t, low + 0.4);
  for (let z = -half; z < half; z += 0.21) {
    if (Math.abs(z + 0.1) < 0.36) continue;
    const isWindow = Math.abs(Math.abs(z + 0.1) - 1.15) < 0.24;
    const pieces = isWindow ? [[low, low + 0.32], [high - 0.2, high]] : [[low, high - (kit.rnd() < 0.15 ? 0.3 : 0)]];
    for (const [a, b] of pieces) kit.beam(new V(x, a, z + 0.1), new V(x, b, z + 0.1), 0.2, 0.06, { color: OAK, shade: 0.2 });
  }
  for (const z of [-0.42, 0.42]) kit.beam(new V(x + 0.04, low, z), new V(x + 0.04, high, z), 0.1, 0.12, { color: DARK_OAK });
  kit.box([0.06, high - low - 0.1, 0.72], { matrix: place(x + 0.35, (low + high) / 2, 0.62, 0, 0.9, 0.08), color: PALE_OAK }); // the door, ajar
}

function buildTransom(kit) {
  const windows = [-0.95, 0, 0.95];
  const top = 1.27;
  for (let v = 0.3; v < top; v += 0.07) {
    const y = hullPoint(0, v + 0.035, 1).y;
    const half = hullPoint(0, v, 1).z;
    const glazed = v > 0.78 && v < 1.0;
    const cuts = glazed ? [-half, ...windows.flatMap((w) => [w - 0.27, w + 0.27]), half] : [-half, half];
    for (let i = 0; i < cuts.length; i += 2) {
      if (cuts[i + 1] - cuts[i] > 0.05) kit.beam(new V(-7, y, cuts[i]), new V(-7, y, cuts[i + 1]), 0.06, 0.2, { color: v > 1 ? DARK_OAK : OAK, shade: 0.2 });
    }
  }
  const [low, high] = [hullPoint(0, 0.79, 1).y, hullPoint(0, 1.02, 1).y];
  for (const w of windows) {
    for (const z of [-0.28, 0, 0.28]) kit.beam(new V(-7.06, low, w + z), new V(-7.06, high, w + z), 0.05, 0.06, { color: PALE_OAK });
    for (const y of [low, (low + high) / 2, high]) kit.beam(new V(-7.06, y, w - 0.3), new V(-7.06, y, w + 0.3), 0.05, 0.06, { color: PALE_OAK });
  }
}

function buildRails(kit) {
  for (const side of [1, -1]) {
    for (let i = 0; i < SEGMENTS; i++) {
      const [t0, t1] = [i / SEGMENTS, (i + 1) / SEGMENTS];
      if (HOLES.some((h) => inside(h, (t0 + t1) / 2, 0.97, side))) continue;
      const v = t0 < QUARTERDECK_END ? 1.29 : 1.02;
      kit.beam(hullPoint(t0, v, side), hullPoint(t1, v, side), 0.2, 0.08, { color: PALE_OAK });
    }
  }
  // Balustrade between the quarterdeck and the main deck, some of it kicked out.
  const t = QUARTERDECK_END - 0.01;
  const y = quarterdeckY(t);
  const x = -3.25;
  for (let z = -1.9; z <= 1.9; z += 0.27) {
    if (Math.abs(z + 1.1) < 0.4 || kit.rnd() < 0.12) continue;
    kit.lathe([[0.03, 0], [0.06, 0.12], [0.03, 0.26], [0.045, 0.42], [0.03, 0.5]], { matrix: place(x, y, z, kit.between(-0.06, 0.06)), color: PALE_OAK }, 7);
  }
  kit.beam(new V(x, y + 0.53, -0.75), new V(x, y + 0.53, 2), 0.12, 0.08, { color: DARK_OAK });
}

function buildWheel(kit) {
  const y = quarterdeckY(0.12);
  const frame = kit.frame;
  kit.box([0.34, 0.75, 0.26], { matrix: place(-4.9, y + 0.37, 0), color: DARK_OAK });
  kit.frame = frame.clone().multiply(place(-4.66, y + 0.68, 0, 0.3, Math.PI / 2));
  kit.add(new THREE.TorusGeometry(0.42, 0.04, 7, 24), { color: PALE_OAK });
  for (let i = 0; i < 4; i++) kit.box([1.16, 0.045, 0.045], { matrix: place(0, 0, 0, 0, 0, (i * Math.PI) / 4), color: PALE_OAK });
  kit.spar(new V(0, 0, -0.1), new V(0, 0, 0.08), 0.09, 0.09, { color: IRON, material: MATERIAL.iron });
  kit.frame = frame;
}

// A mast snapped off above the deck, its broken end all splinters.
function buildStump(kit, x, height, lean) {
  const base = new V(x, 0.4, 0);
  const top = new V(x + lean, deckY(tAt(x)) + height, 0);
  kit.spar(base, top, 0.24, 0.21, { color: OAK }, 14);
  for (let i = 0; i < 11; i++) {
    const a = i * 2.4;
    const at = top.clone().add(new V(Math.cos(a) * 0.13, -0.08, Math.sin(a) * 0.13));
    kit.spar(at, at.clone().add(new V(kit.between(-0.06, 0.06), kit.between(0.18, 0.5), kit.between(-0.06, 0.06))), 0.065, 0.005, { color: PALE_OAK }, 4);
  }
  for (const y of [0.35, 0.8]) {
    kit.add(new THREE.TorusGeometry(0.235, 0.025, 5, 16), { matrix: place(x, deckY(tAt(x)) + y, 0, Math.PI / 2), color: IRON, material: MATERIAL.iron });
  }
  return top;
}

function buildRigging(kit, mast) {
  const rope = { color: '#75664a' };
  for (const [x, side] of [[-1.1, -1], [-0.3, -1], [0.7, 1], [-2.6, 1]]) {
    kit.rope(mast.clone().add(new V(0, -0.15, 0)), hullPoint(tAt(x), 1.03, side), kit.between(0.15, 0.4), 0.022, rope);
  }
  kit.rope(hullPoint(0.3, 1.03, 1), new V(-1.5, 1.2, 3.1), 0.5, 0.022, rope); // trailing over the side
  const y = deckY(0.7) + 0.09;
  for (let i = 0; i < 3; i++) kit.add(new THREE.TorusGeometry(0.3 - i * 0.05, 0.035, 5, 18), { matrix: place(3.9, y + i * 0.05, -1.1, Math.PI / 2), color: '#75664a', material: MATERIAL.plain });
}

function buildBowsprit(kit) {
  const from = new V(5.6, deckY(0.9) + 0.15, 0);
  const tip = new V(9.4, 4.35, 0.1);
  kit.spar(from, tip, 0.17, 0.12, { color: OAK }, 12);
  for (let i = 0; i < 6; i++) kit.spar(tip, tip.clone().add(new V(kit.between(0.15, 0.4), kit.between(-0.08, 0.16), kit.between(-0.1, 0.1))), 0.05, 0.004, { color: PALE_OAK }, 4);
  kit.rope(tip.clone().lerp(from, 0.12), hullPoint(1, 0.45, 1), 0.1, 0.025, { color: '#75664a' });
  // Gilded scrollwork under the bowsprit.
  for (const side of [1, -1]) {
    const curl = new THREE.CatmullRomCurve3([[6.3, 3.0, 0.42], [7.3, 3.05, 0.24], [8.1, 3.35, 0.1], [8.35, 3.65, 0.08], [8.15, 3.8, 0.08], [8.02, 3.62, 0.08]].map(([x, y, z]) => new V(x, y, z * side)));
    kit.add(new THREE.TubeGeometry(curl, 24, 0.065, 6), { color: '#8a6a34' });
  }
}

export function buildCannon(kit, matrix) {
  const frame = kit.frame;
  kit.frame = frame.clone().multiply(matrix);
  const iron = { color: IRON, material: MATERIAL.iron };
  const barrel = [[0, -0.12], [0.05, -0.1], [0.05, -0.03], [0.16, 0], [0.17, 0.08], [0.15, 0.12], [0.145, 0.55], [0.155, 0.57], [0.155, 0.62], [0.12, 0.65], [0.1, 1.3], [0.135, 1.36], [0.13, 1.45], [0.07, 1.46], [0.06, 1.1]];
  kit.lathe(barrel, { ...iron, matrix: place(-0.6, 0.42, 0, 0, 0, -Math.PI / 2 + 0.03) }, 16);
  for (const z of [-0.19, 0.19]) {
    kit.box([0.85, 0.24, 0.07], { matrix: place(-0.2, 0.26, z), color: DARK_OAK });
    kit.box([0.45, 0.14, 0.07], { matrix: place(0, 0.42, z), color: DARK_OAK });
    for (const x of [-0.5, 0.1]) kit.spar(new V(x, 0.12, z - 0.04), new V(x, 0.12, z + 0.09 * Math.sign(z)), 0.12, 0.12, { color: OAK }, 12);
  }
  kit.box([0.7, 0.07, 0.34], { matrix: place(-0.2, 0.18, 0), color: DARK_OAK });
  kit.frame = frame;
}

function mountCannons(kit) {
  for (const x of GUN_X) {
    const t = tAt(x);
    const z = deckHalfWidth(t, deckY(t)) - 0.65;
    buildCannon(kit, place(x, deckY(t) + 0.06, z, 0, -Math.PI / 2 + kit.between(-0.08, 0.08)));
    if (x < 4) buildCannon(kit, place(x, deckY(t) + 0.06, -z, 0, Math.PI / 2 + kit.between(-0.25, 0.25)));
  }
}

export function buildShip(kit) {
  plankHull(kit);
  frameHull(kit);
  buildDecks(kit);
  buildCabin(kit);
  buildTransom(kit);
  buildRails(kit);
  buildWheel(kit);
  buildRigging(kit, buildStump(kit, 0.4, 1.15, 0.1));
  buildStump(kit, 4.6, 0.7, 0.2);
  buildBowsprit(kit);
  mountCannons(kit);
}
