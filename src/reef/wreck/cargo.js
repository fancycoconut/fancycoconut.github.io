import * as THREE from 'three';
import { MATERIAL, place } from './kit.js';
import { buildCannon } from './ship.js';

// Everything strewn round the hull, in wreck space: y is 0 on the sand, z towards the viewer.
const V = THREE.Vector3;
const { smoothstep } = THREE.MathUtils;
const OAK = '#6b5138';
const DARK_OAK = '#4c3a2a';
const IRON = '#4a3a30';
const GOLD = '#e0a336';
const BONE = '#c9c0a4';
const JEWELS = ['#c0203a', '#1f9a5a', '#2f5fd0', '#b03ac0'];

// Gold heaped against the breach and fanning out over the sand.
const HEAP = { x: 1.5, z: 3.0, rx: 1.75, rz: 1.35, height: 0.62 };
const heapY = (x, z) => HEAP.height * (1 - smoothstep(Math.hypot((x - HEAP.x) / HEAP.rx, (z - HEAP.z) / HEAP.rz), 0, 1));

function scatterCoin(kit, x, y, z, tilt = 0.9) {
  const r = kit.between(0.05, 0.075);
  const matrix = place(x, y, z, kit.between(-tilt, tilt), kit.rnd() * 6.28, kit.between(-tilt, tilt));
  const silver = kit.rnd() < 0.1;
  kit.add(new THREE.LatheGeometry([[r, -0.009], [r, 0.009], [0, 0.009]].map(([a, b]) => new THREE.Vector2(a, b)), 9), { matrix, color: silver ? '#b9bcb8' : GOLD, material: MATERIAL.gold, shade: 0.18 });
}

function heapGold(kit, density) {
  const mound = new THREE.PlaneGeometry(HEAP.rx * 2, HEAP.rz * 2, 30, 24).rotateX(-Math.PI / 2);
  const p = mound.attributes.position;
  for (let i = 0; i < p.count; i++) p.setY(i, heapY(p.getX(i) + HEAP.x, p.getZ(i) + HEAP.z) + kit.between(-0.03, 0.03) - 0.04);
  mound.computeVertexNormals();
  kit.add(mound, { matrix: place(HEAP.x, 0, HEAP.z), color: '#a87420', material: MATERIAL.gold });
  for (let i = 0; i < 620 * density; i++) {
    const a = kit.rnd() * Math.PI * 2;
    const d = kit.rnd() ** 0.6 * 1.35; // a few roll well clear of the heap
    const x = HEAP.x + Math.cos(a) * d * HEAP.rx;
    const z = HEAP.z + Math.sin(a) * d * HEAP.rz;
    scatterCoin(kit, x, heapY(x, z) + 0.012, z, d > 1 ? 0.25 : 0.7);
  }
}

function strewValuables(kit) {
  const onHeap = (reach) => {
    const a = kit.rnd() * Math.PI * 2;
    const d = Math.sqrt(kit.rnd()) * reach;
    const x = HEAP.x + Math.cos(a) * d * HEAP.rx;
    const z = HEAP.z + Math.abs(Math.sin(a)) * d * HEAP.rz;
    return [x, heapY(x, z), z];
  };
  for (let i = 0; i < 34; i++) {
    const [x, y, z] = onHeap(0.95);
    kit.add(new THREE.OctahedronGeometry(kit.between(0.045, 0.085)), { matrix: place(x, y + 0.04, z, kit.rnd() * 3, kit.rnd() * 3), color: JEWELS[i % JEWELS.length], material: MATERIAL.gem });
  }
  for (let i = 0; i < 9; i++) {
    const [x, y, z] = onHeap(0.8);
    kit.box([0.34, 0.08, 0.13], { matrix: place(x, y + 0.05, z, kit.between(-0.3, 0.3), kit.rnd() * 6, kit.between(-0.3, 0.3)), color: GOLD, material: MATERIAL.gold });
  }
  const goblet = [[0, 0], [0.09, 0], [0.085, 0.02], [0.02, 0.05], [0.02, 0.14], [0.07, 0.18], [0.095, 0.26], [0.09, 0.33], [0.08, 0.33], [0.075, 0.24], [0, 0.18]];
  for (const [x, z, tip] of [[0.7, 3.75, 1.4], [2.35, 3.5, 0.2], [1.75, 4.15, 1.6]]) {
    kit.lathe(goblet, { matrix: place(x, heapY(x, z) + 0.05, z, tip, x * 3), color: GOLD, material: MATERIAL.gold }, 14);
  }
  // A crown, half sunk in the coins.
  const frame = kit.frame;
  kit.frame = frame.clone().multiply(place(1.25, heapY(1.25, 3.5) + 0.05, 3.5, 0.35, 0.3, 0.2));
  const gold = { color: GOLD, material: MATERIAL.gold };
  kit.add(new THREE.CylinderGeometry(0.19, 0.17, 0.1, 20, 1, true), { ...gold, matrix: place(0, 0.05, 0) });
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    kit.add(new THREE.ConeGeometry(0.06, 0.18, 4), { ...gold, matrix: place(Math.cos(a) * 0.185, 0.18, Math.sin(a) * 0.185) });
    kit.add(new THREE.SphereGeometry(0.026, 6, 5), { matrix: place(Math.cos(a) * 0.19, 0.28, Math.sin(a) * 0.19), color: JEWELS[i % 2], material: MATERIAL.gem });
  }
  kit.frame = frame;
}

// lid: how far it is thrown open, in radians.
function buildChest(kit, matrix, { lid, coins }) {
  const frame = kit.frame;
  kit.frame = frame.clone().multiply(matrix);
  const [w, h, d] = [1.15, 0.52, 0.66];
  const iron = { color: IRON, material: MATERIAL.iron };
  for (const z of [-d / 2, d / 2]) {
    for (let i = 0; i < 3; i++) kit.box([w, h / 3 - 0.008, 0.05], { matrix: place(0, h * (i + 0.5) / 3, z), color: OAK, shade: 0.2 });
  }
  for (const x of [-w / 2, w / 2]) {
    for (let i = 0; i < 3; i++) kit.box([0.05, h / 3 - 0.008, d], { matrix: place(x, h * (i + 0.5) / 3, 0), color: OAK, shade: 0.2 });
  }
  kit.box([w, 0.05, d], { matrix: place(0, 0.03, 0), color: DARK_OAK });
  for (const x of [-0.36, 0.36]) for (const z of [-1, 1]) kit.box([0.09, h + 0.02, 0.02], { ...iron, matrix: place(x, h / 2, z * (d / 2 + 0.032)) });
  for (const x of [-1, 1]) for (const z of [-1, 1]) kit.box([0.08, h + 0.02, 0.08], { ...iron, matrix: place(x * w / 2, h / 2, z * d / 2) });
  kit.box([0.17, 0.2, 0.04], { matrix: place(0, h - 0.1, d / 2 + 0.05), color: '#9a7a3a', material: MATERIAL.iron });
  if (coins) {
    const fill = new THREE.SphereGeometry(0.5, 18, 8, 0, Math.PI * 2, 0, Math.PI / 2).scale(1.02, 0.42, 0.58);
    kit.add(fill, { matrix: place(0, h - 0.1, 0), color: '#a87420', material: MATERIAL.gold });
    for (let i = 0; i < coins; i++) {
      const [x, z] = [kit.between(-0.48, 0.48), kit.between(-0.27, 0.27)];
      scatterCoin(kit, x, h - 0.09 + 0.21 * Math.sqrt(Math.max(0, 1 - (x / 0.51) ** 2 - (z / 0.29) ** 2)), z, 0.6);
    }
  }
  // Barrel lid, hinged along the back edge.
  kit.frame = kit.frame.clone().multiply(place(0, h + 0.01, -d / 2, -lid));
  const half = (r, length, options) => kit.add(new THREE.CylinderGeometry(r, r, length, 14, 1, false, 0, Math.PI), { along: 'y', ...options });
  const arch = (x) => place(x, 0, d / 2).multiply(new THREE.Matrix4().makeRotationZ(Math.PI / 2));
  half(d / 2 + 0.02, w + 0.04, { matrix: arch(0), color: OAK });
  for (const x of [-0.5, -0.18, 0.18, 0.5]) half(d / 2 + 0.045, 0.08, { ...iron, matrix: arch(x) });
  kit.frame = frame;
}

function buildBarrel(kit, matrix) {
  const frame = kit.frame;
  kit.frame = frame.clone().multiply(matrix);
  const bulge = (y) => 0.25 + 0.07 * (1 - (y / 0.45) ** 2);
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2;
    const row = (turn) => [-0.45, -0.22, 0, 0.22, 0.45].map((y) => new V(Math.cos(a + turn) * bulge(y), y, Math.sin(a + turn) * bulge(y)));
    if (kit.rnd() < 0.06) continue; // a stave has sprung
    kit.board(row(0.015), row(0.43), row(0.22).map((p) => new V(p.x, 0, p.z).normalize()), 0.025, { color: OAK, shade: 0.2 });
  }
  for (const y of [-0.38, -0.15, 0.15, 0.38]) {
    kit.add(new THREE.CylinderGeometry(bulge(y) + 0.032, bulge(y) + 0.032, 0.05, 18, 1, true), { matrix: place(0, y, 0), color: IRON, material: MATERIAL.iron });
  }
  kit.add(new THREE.CylinderGeometry(0.25, 0.25, 0.03, 16), { matrix: place(0, 0.41, 0), color: DARK_OAK });
  kit.frame = frame;
}

function buildAnchor(kit, matrix) {
  const frame = kit.frame;
  kit.frame = frame.clone().multiply(matrix);
  const iron = { color: IRON, material: MATERIAL.iron };
  kit.spar(new V(0, 0, 0), new V(0, 1.9, 0), 0.085, 0.06, iron);
  kit.add(new THREE.TorusGeometry(0.75, 0.075, 8, 18, Math.PI * 0.8), { ...iron, matrix: place(0, 0.72, 0, 0, 0, Math.PI * 1.1) });
  for (const side of [-1, 1]) kit.add(new THREE.ConeGeometry(0.2, 0.4, 4), { ...iron, matrix: place(side * 0.72, 0.56, 0, 0, 0, -side * 0.35) });
  kit.add(new THREE.TorusGeometry(0.15, 0.03, 6, 16), { ...iron, matrix: place(0, 2.05, 0) });
  kit.box([0.13, 0.13, 1.5], { matrix: place(0, 1.7, 0), color: DARK_OAK });
  kit.frame = frame;
}

function layChain(kit, points) {
  const curve = new THREE.CatmullRomCurve3(points.map((p) => new V(...p)));
  const links = Math.round(curve.getLength() / 0.17);
  for (let i = 0; i < links; i++) {
    const at = curve.getPointAt(i / links);
    const turn = new THREE.Quaternion().setFromUnitVectors(new V(1, 0, 0), curve.getTangentAt(i / links));
    turn.multiply(new THREE.Quaternion().setFromAxisAngle(new V(1, 0, 0), i % 2 ? 0.3 : 1.7));
    const matrix = new THREE.Matrix4().compose(at, turn, new V(1.45, 1, 1));
    kit.add(new THREE.TorusGeometry(0.07, 0.022, 5, 9), { matrix, color: IRON, material: MATERIAL.iron });
  }
}

// The topmast, lying from the deck down to the sand with its yard and a rag of sail.
function dropMast(kit) {
  const [from, to] = [new V(0.9, 3.05, 0.5), new V(8.6, 0.16, 5.4)];
  kit.spar(from, to, 0.2, 0.12, { color: OAK }, 14);
  for (let i = 0; i < 9; i++) {
    const a = i * 2.4;
    const at = from.clone().add(new V(0.05, Math.cos(a) * 0.11, Math.sin(a) * 0.11));
    kit.spar(at, at.clone().add(new V(-kit.between(0.15, 0.5), kit.between(-0.02, 0.2), kit.between(-0.2, 0))), 0.06, 0.004, { color: '#86694a' }, 4);
  }
  for (const f of [0.3, 0.55, 0.8]) {
    const at = from.clone().lerp(to, f);
    const turn = new THREE.Quaternion().setFromUnitVectors(new V(0, 0, 1), to.clone().sub(from).normalize());
    kit.add(new THREE.TorusGeometry(0.19 - f * 0.05, 0.03, 5, 14), { matrix: new THREE.Matrix4().compose(at, turn, new V(1, 1, 1)), color: IRON, material: MATERIAL.iron });
  }
  // Crow's nest, smashed against the sand.
  const nest = from.clone().lerp(to, 0.82);
  const frame = kit.frame;
  kit.frame = frame.clone().multiply(place(nest.x, nest.y, nest.z, 0.5, 0.55, -1.05));
  kit.add(new THREE.CylinderGeometry(0.5, 0.42, 0.06, 16), { color: DARK_OAK });
  for (let i = 0; i < 16; i++) {
    if (i % 7 === 3) continue;
    const a = (i / 16) * Math.PI * 2;
    kit.box([0.04, 0.5, 0.15], { matrix: place(Math.cos(a) * 0.5, 0.25, Math.sin(a) * 0.5, 0, -a), color: OAK, shade: 0.2 });
  }
  kit.add(new THREE.TorusGeometry(0.52, 0.03, 5, 20), { matrix: place(0, 0.47, 0, Math.PI / 2), color: IRON, material: MATERIAL.iron });
  kit.frame = frame;

  kit.spar(new V(4.6, 1.2, 1.9), new V(6.9, 0.14, 6.4), 0.09, 0.06, { color: OAK });
  const sail = new THREE.PlaneGeometry(2.6, 2.4, 22, 20).rotateX(-Math.PI / 2);
  const p = sail.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const [x, z] = [p.getX(i), p.getZ(i)];
    const folds = 0.1 * Math.sin(x * 5 + z * 1.6) + 0.07 * Math.sin(z * 4.3 - x * 2.1);
    p.setY(i, 0.14 + folds + 0.75 * smoothstep(x, 0, 1.3) * smoothstep(-z, -0.6, 1.2));
  }
  sail.computeVertexNormals();
  kit.add(sail, { matrix: place(4.7, 0, 5.0, 0, -0.35), color: '#8f8468', material: MATERIAL.cloth, sway: ({ y }) => 0.25 * smoothstep(y, 0.2, 0.9) });
}

function buildSkeleton(kit, matrix) {
  const frame = kit.frame;
  kit.frame = frame.clone().multiply(matrix);
  const bone = { color: BONE, material: MATERIAL.plain };
  const dark = { color: '#1c1712', material: MATERIAL.plain };
  kit.add(new THREE.SphereGeometry(0.15, 14, 10).scale(0.88, 0.95, 1.08), { ...bone, matrix: place(0, 0.62, 0) });
  kit.box([0.15, 0.1, 0.13], { ...bone, matrix: place(0, 0.5, 0.08) });
  for (const x of [-0.055, 0.055]) kit.add(new THREE.SphereGeometry(0.04, 8, 6), { ...dark, matrix: place(x, 0.61, 0.135) });
  kit.add(new THREE.ConeGeometry(0.02, 0.045, 3), { ...dark, matrix: place(0, 0.555, 0.15) });
  kit.spar(new V(0, 0, -0.16), new V(0, 0.48, -0.03), 0.028, 0.022, bone, 6);
  for (let i = 0; i < 5; i++) {
    kit.add(new THREE.TorusGeometry(0.15 - Math.abs(i - 2) * 0.015, 0.012, 4, 14, Math.PI * 1.7), { ...bone, matrix: place(0, 0.17 + i * 0.062, 0.02, Math.PI / 2 - 0.25, 0, -1.1) });
  }
  const limb = (...points) => {
    for (let i = 1; i < points.length; i++) kit.spar(new V(...points[i - 1]), new V(...points[i]), 0.024, 0.02, bone, 6);
  };
  limb([-0.17, 0.42, 0], [-0.34, 0.18, 0.12], [-0.2, 0.03, 0.36]);
  limb([0.17, 0.42, 0], [0.36, 0.3, 0.16], [0.6, 0.24, 0.26]);
  limb([-0.08, 0.02, -0.1], [-0.16, 0.28, 0.28], [-0.2, 0.02, 0.6]);
  limb([0.08, 0.02, -0.1], [0.14, 0.05, 0.4], [0.22, 0.02, 0.8]);
  kit.frame = frame;
}

// The Jolly Roger, streaming in the current from a staff over the stern.
function hoistFlag(kit) {
  kit.spar(new V(0, 0, 0), new V(-0.75, 1.0, 0), 0.05, 0.035, { color: OAK }, 8);
  const [w, h] = [1.35, 0.85];
  const sway = ({ x }) => 0.9 * Math.min(-x / w, 1);
  const lay = (geo, color, lift) => {
    const p = geo.attributes.position;
    for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) + lift + 0.09 * Math.sin(p.getX(i) * 5));
    kit.add(geo, { matrix: place(-0.68, 0.52, 0, 0, 0, 0.12), color, material: lift ? MATERIAL.plain : MATERIAL.cloth, sway, shade: 0 });
  };
  lay(new THREE.PlaneGeometry(w, h, 24, 14).translate(-w / 2, 0, 0), '#17161a', 0);
  for (const lift of [0.014, -0.014]) {
    for (const turn of [0.5, -0.5]) lay(new THREE.PlaneGeometry(0.72, 0.055, 12, 1).rotateZ(turn).translate(-0.62, -0.1, 0), BONE, lift);
    lay(new THREE.CircleGeometry(0.17, 20).translate(-0.62, 0.1, 0), BONE, lift * 1.4);
    lay(new THREE.PlaneGeometry(0.17, 0.13, 3, 2).translate(-0.62, -0.08, 0), BONE, lift * 1.4);
    for (const x of [-0.69, -0.55]) lay(new THREE.CircleGeometry(0.045, 10).translate(x, 0.08, 0), '#17161a', lift * 1.9);
  }
}

export function strewCargo(kit, shipFrame, density) {
  const inWreck = kit.frame;
  heapGold(kit, density);
  strewValuables(kit);
  buildChest(kit, place(-0.35, -0.06, 4.0, 0.06, 0.35, -0.07), { lid: 1.9, coins: Math.round(90 * density) });
  buildChest(kit, place(3.15, 0.12, 3.75, 0.95, -0.5, 0.12), { lid: 1.2, coins: 0 }); // tipped out on its face
  buildSkeleton(kit, place(-1.45, 0, 3.75, -0.12, 0.25));
  buildBarrel(kit, place(-2.7, 0.2, 3.5, Math.PI / 2, 0.8, 0));
  buildBarrel(kit, place(-3.5, 0.3, 3.0, 0.2, 0.3, 0.1));
  buildBarrel(kit, place(5.2, 0.1, 3.1, 1.3, -0.4, 0.3));
  buildCannon(kit, place(-3.9, -0.12, 4.6, 0.35, -0.7, 0.1));
  for (const [x, y, z] of [[-2.9, 0.06, 4.6], [-2.7, 0.06, 4.75], [-2.65, 0.05, 4.5], [-2.76, 0.2, 4.62], [-2.2, 0.03, 4.9]]) {
    kit.add(new THREE.SphereGeometry(0.1, 10, 8), { matrix: place(x, y, z), color: IRON, material: MATERIAL.iron });
  }
  buildAnchor(kit, place(8.0, 0.2, 2.3, -1.15, 0.5, 0.25));
  layChain(kit, [[7.55, 0.5, 0.5], [7.9, 0.05, 0.2], [8.7, 0.04, 0.0], [9.2, 0.04, -0.7], [8.3, 0.04, -1.3], [7.3, 0.05, -0.8], [6.9, 1.9, -0.3]]);
  dropMast(kit);
  // Planks torn off the hull, half buried.
  for (let i = 0; i < 16; i++) {
    const [x, z] = [kit.between(-7, 8), kit.between(3, 6.4)];
    if (Math.abs(x - HEAP.x) < 2.2 && z < 5) continue;
    kit.box([kit.between(0.8, 2.4), 0.06, 0.24], { matrix: place(x, kit.between(0, 0.07), z, kit.between(-0.12, 0.12), kit.rnd() * 6.28, kit.between(-0.08, 0.08)), color: OAK, shade: 0.25 });
  }
  kit.frame = shipFrame.clone().multiply(place(-7, 4.15, 0.6));
  hoistFlag(kit);
  kit.frame = shipFrame;
  buildChest(kit, place(-2.5, 2.42, -0.9, 0, 0.3), { lid: 0, coins: 0 });
  buildBarrel(kit, place(3.4, 2.8, -1.3));
  buildBarrel(kit, place(2.85, 2.78, -1.45, 0, 1));
  kit.frame = inWreck;
}
