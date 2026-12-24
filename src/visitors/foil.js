import * as THREE from 'three';

// Half of a fin's cross-section: [how far from leading to trailing edge, thickness].
const HALF = [[0, 0], [0.025, 0.42], [0.1, 0.8], [0.25, 1], [0.45, 0.88], [0.7, 0.46], [0.9, 0.12], [1, 0]];
const RING = [...HALF, ...HALF.slice(1, -1).reverse().map(([c, t]) => [c, -t])];

// Make the faces point outward whichever way the mesh was laid out: a closed mesh has positive volume.
export function faceOutward(pos, idx) {
  const v = (i) => new THREE.Vector3().fromArray(pos, i * 3);
  const o = v(0);
  let vol = 0;
  for (let i = 0; i < idx.length; i += 3) vol += v(idx[i]).sub(o).dot(v(idx[i + 1]).sub(o).cross(v(idx[i + 2]).sub(o)));
  if (vol < 0) idx.reverse();
}

// A fin: at(u) gives the leading and trailing edge, thickness, and which way the thickness points.
// Returns { pos, idx, coords }, coords holding each vertex's [u, chord] (root to tip, front to back).
export function foil(at, stations = 18) {
  const pos = [], idx = [], coords = [], n = RING.length;
  for (let i = 0; i <= stations; i++) {
    const { le, te, thick, up } = at(i / stations);
    for (const [c, t] of RING) {
      coords.push([i / stations, c]);
      for (let k = 0; k < 3; k++) pos.push(le[k] + (te[k] - le[k]) * c + up[k] * t * thick);
    }
    if (i === stations) break;
    for (let j = 0; j < n; j++) {
      const a = i * n + j, b = i * n + ((j + 1) % n);
      idx.push(a, b, a + n, b, b + n, a + n);
    }
  }
  faceOutward(pos, idx);
  return { pos, idx, coords };
}
