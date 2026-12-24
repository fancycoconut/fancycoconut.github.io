import * as THREE from 'three';

// What a surface is made of; the wreck's fragment shader draws the detail.
export const MATERIAL = { wood: 0, iron: 1, gold: 2, cloth: 3, plain: 4, gem: 5 };

const V = THREE.Vector3;
const X = new V(1, 0, 0);
const Y = new V(0, 1, 0);
const AXES = ['x', 'y', 'z'];

export function seededRandom(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

export const place = (x, y, z, rx = 0, ry = 0, rz = 0) => new THREE.Matrix4()
  .makeRotationFromEuler(new THREE.Euler(rx, ry, rz, 'YXZ')).setPosition(x, y, z);

// Collects every part of the wreck into one mesh. Vertices carry a colour, the direction
// of the grain in metres, and aSurf: x a random number per part, y occlusion, z sway, w MATERIAL.
export class Kit {
  constructor(rnd) {
    this.rnd = rnd;
    this.frame = new THREE.Matrix4(); // where parts added from now on are measured from
    this.position = [];
    this.normal = [];
    this.color = [];
    this.surf = [];
    this.grain = [];
    this.index = [];
  }

  between(a, b) { return a + this.rnd() * (b - a); }

  // along: the axis the grain runs in. grain: explicit grain coordinates, if the axis is not enough.
  add(geo, { matrix, color, material = MATERIAL.wood, along = 'x', grain, sway = () => 0, shade = 0.12 }) {
    const m = matrix ? this.frame.clone().multiply(matrix) : this.frame;
    const nm = new THREE.Matrix3().getNormalMatrix(m);
    const tint = new THREE.Color(color).multiplyScalar(1 + (this.rnd() - 0.5) * 2 * shade);
    const id = this.rnd();
    const first = this.position.length / 3;
    const [u, w] = AXES.filter((axis) => axis !== along);
    const local = new V();
    const p = new V();
    const n = new V();
    for (let i = 0; i < geo.attributes.position.count; i++) {
      local.fromBufferAttribute(geo.attributes.position, i);
      this.position.push(...p.copy(local).applyMatrix4(m).toArray());
      this.normal.push(...n.fromBufferAttribute(geo.attributes.normal, i).applyMatrix3(nm).normalize().toArray());
      this.color.push(tint.r, tint.g, tint.b);
      this.surf.push(id, 1, sway(local), material);
      this.grain.push(...(grain ? grain[i] : [local[along] + id * 37, local[u] + local[w] + id * 11]));
    }
    const index = geo.index?.array ?? Array.from({ length: geo.attributes.position.count }, (_, i) => i);
    for (const i of index) this.index.push(first + i);
    geo.dispose();
  }

  box(size, options) {
    const longest = size.indexOf(Math.max(...size));
    const cuts = size.map((s, i) => (i === longest ? Math.max(1, Math.round(s / 0.6)) : 1));
    this.add(new THREE.BoxGeometry(...size, ...cuts), { along: AXES[longest], ...options });
  }

  // A square timber from a to b.
  beam(a, b, width, height, options) {
    this.box([a.distanceTo(b), height, width], { ...options, matrix: this.between3(a, b, X) });
  }

  // A round spar from a to b, tapering from r0 to r1.
  spar(a, b, r0, r1, options, sides = 10) {
    const length = a.distanceTo(b);
    const geo = new THREE.CylinderGeometry(r1, r0, length, sides, Math.max(1, Math.round(length / 0.6)));
    this.add(geo, { ...options, along: 'y', matrix: this.between3(a, b, Y) });
  }

  between3(a, b, axis) {
    const turn = new THREE.Quaternion().setFromUnitVectors(axis, b.clone().sub(a).normalize());
    return new THREE.Matrix4().compose(a.clone().lerp(b, 0.5), turn, new V(1, 1, 1));
  }

  lathe(profile, options, sides = 14) {
    this.add(new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), sides), { along: 'y', ...options });
  }

  // Rope or chainless line hanging between two points.
  rope(a, b, sag, radius, options) {
    const mid = a.clone().lerp(b, 0.5);
    mid.y -= sag;
    const curve = new THREE.QuadraticBezierCurve3(a, mid, b);
    this.add(new THREE.TubeGeometry(curve, 10, radius, 5), { material: MATERIAL.plain, ...options });
  }

  // A thick board between two edges, lower[i]..upper[i], pushed out along normals[i].
  board(lower, upper, normals, thickness, options) {
    const out = (row) => row.map((p, i) => p.clone().addScaledVector(normals[i], thickness));
    const lowerOut = out(lower);
    const upperOut = out(upper);
    const rise = upper[0].clone().sub(lower[0]);
    const last = lower.length - 1;
    const run = lower[last].clone().sub(lower[0]);
    const id = this.rnd() * 40;
    const face = (a, b, facing) => this.face(a, b, facing, id, options);
    face(lowerOut, upperOut, normals[0]);
    face(lower, upper, normals[0].clone().negate());
    face(upper, upperOut, rise);
    face(lower, lowerOut, rise.clone().negate());
    face([lower[0], lowerOut[0]], [upper[0], upperOut[0]], run.clone().negate());
    face([lower[last], lowerOut[last]], [upper[last], upperOut[last]], run);
  }

  // A strip of quads between two rows of points, its normals turned to the facing side.
  face(rowA, rowB, facing, id, options) {
    const normal = rowA[1].clone().sub(rowA[0]).cross(rowB[0].clone().sub(rowA[0]));
    const [a, b] = normal.dot(facing) < 0 ? [rowB, rowA] : [rowA, rowB];
    const n = a.length;
    const geo = new THREE.BufferGeometry().setFromPoints([...a, ...b]);
    const index = [];
    for (let i = 0; i < n - 1; i++) index.push(i, i + 1, n + i, n + i, i + 1, n + i + 1);
    geo.setIndex(index);
    geo.computeVertexNormals();
    const grain = [a, b].flatMap((row, side) => row.map((p) => [p.distanceTo(row[0]) + id, side * a[0].distanceTo(b[0]) + id]));
    this.add(geo, { ...options, grain });
  }

  // Darkens whatever has little open water above it, using a height map of the whole wreck.
  bakeOcclusion() {
    const heights = new HeightMap();
    const p = (i) => new V().fromArray(this.position, i * 3);
    for (let i = 0; i < this.index.length; i += 3) {
      const [a, b, c] = [p(this.index[i]), p(this.index[i + 1]), p(this.index[i + 2])];
      for (const [u, w] of [[0, 0], [1, 0], [0, 1], [0.5, 0], [0, 0.5], [0.5, 0.5], [0.33, 0.33]]) {
        heights.raise(a.x + (b.x - a.x) * u + (c.x - a.x) * w, a.y + (b.y - a.y) * u + (c.y - a.y) * w, a.z + (b.z - a.z) * u + (c.z - a.z) * w);
      }
    }
    for (let i = 0; i < this.position.length / 3; i++) {
      const at = p(i).addScaledVector(new V().fromArray(this.normal, i * 3), 0.4);
      this.surf[i * 4 + 1] = heights.openness(at);
    }
  }

  build() {
    this.bakeOcclusion();
    const geo = new THREE.BufferGeometry();
    const attributes = { position: [this.position, 3], normal: [this.normal, 3], color: [this.color, 3], aSurf: [this.surf, 4], aGrain: [this.grain, 2] };
    for (const [name, [data, size]] of Object.entries(attributes)) geo.setAttribute(name, new THREE.Float32BufferAttribute(data, size));
    geo.setIndex(this.index);
    geo.computeBoundingSphere();
    return geo;
  }
}

const CELL = 0.3;
const CELLS = 96;

class HeightMap {
  constructor() { this.data = new Float32Array(CELLS * CELLS); }

  cell(x, z) {
    const i = Math.floor(x / CELL + CELLS / 2);
    const j = Math.floor(z / CELL + CELLS / 2);
    return i >= 0 && j >= 0 && i < CELLS && j < CELLS ? j * CELLS + i : -1;
  }

  raise(x, y, z) {
    const c = this.cell(x, z);
    if (c >= 0) this.data[c] = Math.max(this.data[c], y);
  }

  at(x, z) { return this.data[this.cell(x, z)] ?? 0; }

  // 0 shut in .. 1 open water all round.
  openness({ x, y, z }) {
    let blocked = 0;
    for (let i = 0; i < 8; i++) {
      const c = Math.cos(i * Math.PI / 4);
      const s = Math.sin(i * Math.PI / 4);
      let slope = 0;
      for (const d of [0.45, 0.95, 1.8]) slope = Math.max(slope, (this.at(x + c * d, z + s * d) - y) / d);
      blocked += slope / Math.hypot(1, slope) / 8;
    }
    const roofed = this.at(x, z) > y + 0.3 ? 0.45 : 1;
    return Math.max(0.12, (1 - blocked * 0.8) * roofed);
  }
}
