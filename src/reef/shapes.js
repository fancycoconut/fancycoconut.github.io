import * as THREE from 'three';

// Reef life, sculpted in code. Every vertex carries aSurf:
//   x: tip (0 old growth .. 1 fresh pale edge), y: occlusion (0 buried .. 1 open),
//   z: sway, w: surface pattern (see PATTERN; the fragment shader draws the detail).
export const PATTERN = { rock: 0, branch: 1, brain: 2, boulder: 3, fan: 4, sponge: 5, grass: 6, fish: 7 };

const V = THREE.Vector3;
const UP = new V(0, 1, 0);

function random(seed) {
  let s = seed;
  return () => ((s = (s * 16807) % 2147483647) / 2147483647);
}

class Sculpt {
  constructor(pattern) {
    this.pattern = pattern;
    this.pos = [];
    this.surf = [];
    this.index = [];
  }

  vertex(x, y, z, tip, ao, sway = 0) {
    this.pos.push(x, y, z);
    this.surf.push(tip, ao, sway, this.pattern);
    return this.pos.length / 3 - 1;
  }

  // Joins two rows of n vertices; closed rows wrap round.
  strip(a, b, n, closed = true) {
    for (let i = 0; i < (closed ? n : n - 1); i++) {
      const j = (i + 1) % n;
      this.index.push(a + i, b + i, a + j, a + j, b + i, b + j);
    }
  }

  // A tube through points [{ p, r, tip, ao }], rounded off at the end.
  tube(points, sides, cap = true) {
    const dir = new V().subVectors(points[points.length - 1].p, points[0].p).normalize();
    const u = new V().crossVectors(dir, Math.abs(dir.y) > 0.95 ? new V(1, 0, 0) : UP).normalize();
    const w = new V().crossVectors(dir, u);
    let prev = -1;
    for (const { p, r, tip, ao } of points) {
      const row = this.pos.length / 3;
      for (let i = 0; i < sides; i++) {
        const a = (i / sides) * Math.PI * 2;
        const c = Math.cos(a) * r, s = Math.sin(a) * r;
        this.vertex(p.x + u.x * c + w.x * s, p.y + u.y * c + w.y * s, p.z + u.z * c + w.z * s, tip, ao);
      }
      if (prev >= 0) this.strip(prev, row, sides);
      prev = row;
    }
    if (!cap) return;
    const end = points[points.length - 1];
    const top = end.p.clone().addScaledVector(dir, end.r * 0.9);
    const t = this.vertex(top.x, top.y, top.z, end.tip, end.ao);
    for (let i = 0; i < sides; i++) this.index.push(prev + i, t, prev + ((i + 1) % sides));
  }

  build() {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    geo.setAttribute('aSurf', new THREE.Float32BufferAttribute(this.surf, 4));
    geo.setIndex(this.index);
    geo.computeVertexNormals();
    return geo;
  }
}

// Smooth 3D lumps, enough to break up a sphere.
function lumps(x, y, z, seed) {
  return Math.sin(x * 2.3 + seed) * Math.sin(y * 2.9 + seed * 1.7) * Math.sin(z * 2.6 + seed * 0.6)
    + 0.5 * Math.sin(x * 5.3 + seed * 2.1 + y * 2) * Math.sin(z * 4.7 - seed + y * 3.1)
    + 0.25 * Math.sin(x * 10.7 + y * 6 + seed) * Math.sin(z * 11.9 + y * 8.3);
}

// A unit sphere pushed in and out by shape(x, y, z) -> radius.
function blob(pattern, detail, shape) {
  const ball = new THREE.IcosahedronGeometry(1, detail).attributes.position;
  const s = new Sculpt(pattern);
  const seen = new Map(); // the icosahedron repeats corners; weld them for smooth normals
  for (let i = 0; i < ball.count; i++) {
    const x = ball.getX(i), y = ball.getY(i), z = ball.getZ(i);
    const key = `${Math.round(x * 1e4)},${Math.round(y * 1e4)},${Math.round(z * 1e4)}`;
    if (!seen.has(key)) {
      const r = shape(x, y, z);
      seen.set(key, s.vertex(x * r, y * r, z * r, THREE.MathUtils.clamp(y, 0, 1), THREE.MathUtils.smoothstep(y, -0.35, 0.6)));
    }
    s.index.push(seen.get(key));
  }
  return s.build();
}

// Limestone outcrop that the corals grow on: ledges, knobs and hollows.
function rock(seed, far) {
  return blob(PATTERN.rock, far ? 4 : 8, (x, y, z) => {
    const ledge = Math.sin(y * 9 + lumps(x, y, z, seed + 3) * 2) * 0.05;
    return 0.86 + lumps(x, y, z, seed) * 0.24 + ledge;
  });
}

const brain = (far) => blob(PATTERN.brain, far ? 3 : 6, (x, y, z) => 0.6 * (1 + lumps(x * 0.7, y * 0.7, z * 0.7, 2) * 0.09));

// Boulder coral: a pile of smooth knobs.
const boulder = (far) => blob(PATTERN.boulder, far ? 4 : 7, (x, y, z) => {
  const knob = Math.abs(Math.sin(x * 5 + 1)) * Math.abs(Math.sin(z * 5.4 + y)) * Math.abs(Math.cos(y * 4.2 + x));
  return 0.52 + knob * 0.2 + lumps(x, y, z, 5) * 0.06;
});

// Staghorn thicket: branches that fork, curve upwards and end in pale tips.
function staghorn(seed, { trunks, spread, forks }, far) {
  const rnd = random(seed);
  const s = new Sculpt(PATTERN.branch);
  const grow = (from, dir, len, r, level) => {
    const mid = from.clone().addScaledVector(dir, len * 0.5);
    const bent = dir.clone().lerp(UP, 0.28).normalize();
    const end = mid.clone().addScaledVector(bent, len * 0.5);
    const last = level === 0;
    const ao = (p) => THREE.MathUtils.smoothstep(p.y, -0.15, 0.75);
    const rings = [
      { p: from, r, tip: 0, ao: ao(from) },
      { p: mid, r: r * 0.85, tip: last ? 0.25 : 0, ao: ao(mid) },
      { p: end, r: r * (last ? 0.5 : 0.7), tip: last ? 1 : 0.1, ao: ao(end) },
    ];
    if (far && last) rings.splice(1, 1); // twigs need no bend from far away
    s.tube(rings, far ? 3 : 4);
    if (last) return;
    for (let i = 0; i < forks; i++) {
      const a = rnd() * Math.PI * 2;
      const out = new V(Math.cos(a), 0.25 + rnd() * 0.5, Math.sin(a));
      const d = bent.clone().multiplyScalar(0.9).add(out.multiplyScalar(0.75)).normalize();
      const start = mid.clone().lerp(end, 0.2 + (i / forks) * 0.8);
      grow(start, d, len * (0.6 + rnd() * 0.25), r * 0.72, level - 1);
    }
  };
  for (let i = 0; i < trunks; i++) {
    const a = ((i + rnd() * 0.6) / trunks) * Math.PI * 2;
    const lean = spread * (0.35 + rnd() * 0.65);
    grow(new V(Math.cos(a) * 0.12, -0.12, Math.sin(a) * 0.12), new V(Math.cos(a) * lean, 1, Math.sin(a) * lean).normalize(), 0.42 + rnd() * 0.15, 0.052, 2);
  }
  return s.build();
}

// Table coral: wide, thin, ruffled plates on a short stalk.
function table() {
  const s = new Sculpt(PATTERN.branch);
  const RAYS = 30;
  const plate = (cx, y, cz, radius, seed) => {
    const edge = (a) => radius * (1 + 0.1 * Math.sin(a * 3 + seed) + 0.06 * Math.sin(a * 7 + seed * 2) + 0.03 * Math.sin(a * 13));
    // From the middle of the top, out to the rim, and back underneath.
    const rings = [[0.02, 0, 0, 1], [0.35, 0.02, 0, 1], [0.65, 0.05, 0.05, 1], [0.88, 0.09, 0.35, 1], [1, 0.12, 1, 1], [0.97, 0.07, 0.6, 0.5], [0.5, -0.04, 0, 0.12], [0.1, -0.16, 0, 0.05]];
    let prev = -1;
    for (const [k, h, tip, ao] of rings) {
      const row = s.pos.length / 3;
      for (let i = 0; i < RAYS; i++) {
        const a = (i / RAYS) * Math.PI * 2;
        const r = edge(a) * k;
        s.vertex(cx + Math.cos(a) * r, y + h + Math.sin(a * 5 + seed) * 0.03 * k, cz + Math.sin(a) * r, tip, ao);
      }
      if (prev >= 0) s.strip(prev, row, RAYS);
      prev = row;
    }
    s.tube([
      { p: new V(cx * 0.3, -0.2, cz * 0.3), r: radius * 0.22, tip: 0, ao: 0.1 },
      { p: new V(cx, y - 0.05, cz), r: radius * 0.16, tip: 0, ao: 0.1 },
    ], 7, false);
  };
  plate(0, 0.5, 0, 0.95, 1);
  plate(0.5, 0.26, 0.42, 0.55, 4);
  return s.build();
}

// Sea fan: one upright, slightly cupped sheet. The shader cuts the mesh of veins out of it.
function fan() {
  const s = new Sculpt(PATTERN.fan);
  const RAYS = 17, RINGS = 8;
  let prev = -1;
  for (let j = 0; j < RINGS; j++) {
    const k = j / (RINGS - 1);
    const row = s.pos.length / 3;
    for (let i = 0; i < RAYS; i++) {
      const a = Math.PI * (0.1 + 0.8 * (i / (RAYS - 1)));
      const r = (0.05 + k) * (0.85 + 0.1 * Math.sin(i * 1.9) + 0.07 * Math.sin(i * 4.1));
      s.vertex(Math.cos(a) * r, Math.sin(a) * r - 0.05, Math.sin(i * 0.45) * 0.14 * k, k, 0.35 + 0.65 * k, k * 0.6);
    }
    if (prev >= 0) s.strip(prev, row, RAYS, false);
    prev = row;
  }
  return s.build();
}

// Tube sponges: a clump of hollow chimneys with a visible dark inside.
function sponge() {
  const rnd = random(19);
  const s = new Sculpt(PATTERN.sponge);
  for (let i = 0; i < 6; i++) {
    const a = i * 2.4, d = i ? 0.2 + rnd() * 0.08 : 0;
    const h = 0.95 - i * 0.1 + rnd() * 0.12, r = 0.1 + rnd() * 0.03;
    const at = (k, y) => new V(Math.cos(a) * (d + k * 0.12), y, Math.sin(a) * (d + k * 0.12));
    s.tube([
      { p: at(0, -0.15), r: r * 0.7, tip: 0, ao: 0.15 },
      { p: at(0.5, h * 0.5), r, tip: 0.1, ao: 0.7 },
      { p: at(0.9, h * 0.93), r: r * 1.12, tip: 0.6, ao: 1 },
      { p: at(1, h), r: r * 0.95, tip: 1, ao: 1 },
      { p: at(0.95, h * 0.94), r: r * 0.7, tip: 0, ao: 0.25 },
      { p: at(0.7, h * 0.6), r: r * 0.55, tip: 0, ao: 0 },
    ], 9);
  }
  return s.build();
}

// A tuft of seagrass: narrow tapering blades that arch over.
function grass() {
  const rnd = random(31);
  const s = new Sculpt(PATTERN.grass);
  for (let i = 0; i < 16; i++) {
    const a = rnd() * Math.PI * 2, d = Math.sqrt(rnd()) * 0.42;
    const face = rnd() * Math.PI * 2, h = 0.45 + rnd() * 0.5, lean = 0.12 + rnd() * 0.35;
    let prev = -1;
    for (let j = 0; j <= 4; j++) {
      const k = j / 4;
      const w = 0.022 * (1 - k * k * 0.85);
      const x = Math.cos(a) * d + Math.cos(face) * lean * k * k;
      const z = Math.sin(a) * d + Math.sin(face) * lean * k * k;
      const row = s.vertex(x - Math.sin(face) * w, h * k - 0.03, z + Math.cos(face) * w, k, 0.25 + 0.75 * k, k * k);
      s.vertex(x + Math.sin(face) * w, h * k - 0.03, z - Math.cos(face) * w, k, 0.25 + 0.75 * k, k * k);
      if (prev >= 0) s.strip(prev, row, 2, false);
      prev = row;
    }
  }
  return s.build();
}

// A small reef fish, nose towards +x, one unit long. tip marks the belly-to-back height.
function fish() {
  const s = new Sculpt(PATTERN.fish);
  const SIDES = 8;
  const rows = [[0.5, 0.01, 0.01], [0.4, 0.09, 0.05], [0.2, 0.17, 0.08], [-0.05, 0.17, 0.07], [-0.25, 0.08, 0.035], [-0.33, 0.045, 0.015]];
  let prev = -1;
  for (const [x, h, w] of rows) {
    const row = s.pos.length / 3;
    for (let i = 0; i < SIDES; i++) {
      const a = (i / SIDES) * Math.PI * 2;
      s.vertex(x, Math.sin(a) * h, Math.cos(a) * w, 0.5 + 0.5 * Math.sin(a), 1);
    }
    if (prev >= 0) s.strip(prev, row, SIDES);
    prev = row;
  }
  const fin = (pts) => {
    const base = s.pos.length / 3;
    for (const [x, y] of pts) s.vertex(x, y, 0, 0.7, 1);
    for (let i = 1; i < pts.length - 1; i++) s.index.push(base, base + i, base + i + 1);
  };
  fin([[-0.3, 0], [-0.52, 0.17], [-0.43, 0], [-0.52, -0.17]]); // tail
  fin([[0.22, 0.15], [0.02, 0.26], [-0.22, 0.17], [-0.24, 0.07]]); // back
  fin([[0.0, -0.15], [-0.16, -0.23], [-0.25, -0.07]]); // belly
  return s.build();
}

// Each takes far: true for a lighter mesh of the same thing, used in the distance.
export const SHAPES = {
  rockA: (far) => rock(1, far),
  rockB: (far) => rock(4.2, far),
  staghorn: (far) => staghorn(7, { trunks: 6, spread: 1.1, forks: 3 }, far),
  bush: (far) => staghorn(23, { trunks: 8, spread: 0.7, forks: 2 }, far),
  table,
  brain,
  boulder,
  fan,
  sponge,
  grass,
  fish,
};
