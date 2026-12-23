import * as THREE from 'three';

export const rand = (a, b) => a + Math.random() * (b - a);
export const clamp01 = (x) => Math.min(1, Math.max(0, x));
export const ease = (x) => { x = clamp01(x); return x * x * (3 - 2 * x); };
export const lerp = (a, b, t) => a + (b - a) * t;
// 0 -> 1 -> 0 over [start, end], with soft edges `fade` seconds long.
export const window01 = (t, start, end, fade = 0.4) => ease((t - start) / fade) * ease((end - t) / fade);

export function lerpAngle(a, b, t) {
  let d = (b - a) % (Math.PI * 2);
  if (d > Math.PI) d -= Math.PI * 2;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}

// Blend two poses: numbers, arrays and plain objects of them.
export function mix(a, b, t) {
  if (Array.isArray(a)) return a.map((v, i) => mix(v, b[i], t));
  if (typeof a === 'object') {
    const o = {};
    for (const k in a) o[k] = mix(a[k], b[k], t);
    return o;
  }
  return a + (b - a) * t;
}

export function bezier(a, c, b, t, out = new THREE.Vector3()) {
  const u = 1 - t;
  return out.set(
    u * u * a.x + 2 * u * t * c.x + t * t * b.x,
    u * u * a.y + 2 * u * t * c.y + t * t * b.y,
    u * u * a.z + 2 * u * t * c.z + t * t * b.z,
  );
}

// Raft-local (x, z) to world, ignoring the raft's pitch and roll (same maths as raft.js).
export function raftToWorld(raft, lx, lz, out = new THREE.Vector3()) {
  const yaw = raft.root.rotation.y;
  const c = Math.cos(yaw);
  const s = Math.sin(yaw);
  return out.set(raft.root.position.x + lx * c + lz * s, 0, raft.root.position.z - lx * s + lz * c);
}

// Remove a guest and free what it built. `keep` holds shared geometries/materials not to dispose.
export function disposeTree(root, keep = new Set()) {
  root.parent?.remove(root);
  root.traverse((o) => {
    if (o.geometry && !keep.has(o.geometry)) o.geometry.dispose();
    for (const m of [o.material].flat()) {
      if (!m || keep.has(m)) continue;
      m.map?.dispose();
      m.dispose();
    }
  });
}

const cr = (p0, p1, p2, p3, t) =>
  0.5 * (2 * p1 + (-p0 + p2) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t);

// A smooth tube through elliptical rings, for sculpting bodies and limbs.
//   axis 'x': rings are [x, cy, cz, ry, rz]; u = 0 is the underside, 0.5 the top.
//   axis 'y': rings are [y, cx, cz, rx, rz]; u = 0 is the back (-z), 0.5 the front.
// v runs from the first ring to the last. A ring with zero radii closes the end.
// color(u, v) -> THREE.Color adds vertex colours.
export function loft(rings, { axis = 'x', radial = 24, steps = 4, color } = {}) {
  const pts = [];
  const n = rings.length;
  for (let i = 0; i < n - 1; i++) {
    const p0 = rings[Math.max(i - 1, 0)], p1 = rings[i], p2 = rings[i + 1], p3 = rings[Math.min(i + 2, n - 1)];
    for (let s = 0; s < steps; s++) pts.push(p1.map((_, k) => cr(p0[k], p1[k], p2[k], p3[k], s / steps)));
  }
  pts.push(rings[n - 1]);
  const pos = [], uv = [], col = [], idx = [];
  pts.forEach(([t, c1, c2, r1, r2], i) => {
    const v = i / (pts.length - 1);
    for (let j = 0; j <= radial; j++) {
      const u = j / radial;
      const a = u * Math.PI * 2;
      const ra = Math.max(r1, 0), rb = Math.max(r2, 0);
      if (axis === 'x') pos.push(t, c1 - Math.cos(a) * ra, c2 + Math.sin(a) * rb);
      else pos.push(c1 + Math.sin(a) * ra, t, c2 - Math.cos(a) * rb);
      uv.push(u, v);
      if (color) { const c = color(u, v); col.push(c.r, c.g, c.b); }
    }
  });
  const w = radial + 1;
  for (let i = 0; i < pts.length - 1; i++) {
    for (let j = 0; j < radial; j++) {
      const a = i * w + j, b = a + w, c = a + 1, d = b + 1;
      idx.push(a, b, c, b, d, c);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  if (color) g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function canvasTexture(size, draw, { repeat, srgb = true } = {}) {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  draw(c.getContext('2d'), size);
  const t = new THREE.CanvasTexture(c);
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  if (repeat) { t.wrapS = t.wrapT = THREE.RepeatWrapping; t.repeat.set(...repeat); }
  t.anisotropy = 4;
  return t;
}
