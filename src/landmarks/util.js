import * as THREE from 'three';
import { sampleWater } from '../waves.js';

// Building blocks shared by the landmarks.

export const rand = (a, b) => a + Math.random() * (b - a);
export const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
export const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra });
export const smooth = THREE.MathUtils.smoothstep;
export const lerp = THREE.MathUtils.lerp;
export const clamp01 = (x) => Math.min(Math.max(x, 0), 1);

// ---------- textures ----------

export function canvasTex(w, h, draw, repeat = false) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

const softDot = canvasTex(64, 64, (x, w) => {
  const g = x.createRadialGradient(w / 2, w / 2, 0, w / 2, w / 2, w / 2);
  g.addColorStop(0, 'rgba(255,255,255,1)');
  g.addColorStop(0.35, 'rgba(255,255,255,0.6)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g; x.fillRect(0, 0, w, w);
});

const puffTex = canvasTex(128, 128, (x, w) => {
  for (let i = 0; i < 14; i++) {
    const cx = w / 2 + rand(-22, 22), cy = w / 2 + rand(-22, 22), r = rand(18, 40);
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, r);
    g.addColorStop(0, 'rgba(255,255,255,0.35)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = g; x.fillRect(0, 0, w, w);
  }
});

// Tileable foam: clumps of bubbles with gaps between. White on black, for use as an alphaMap
// (see-through pixels in a colour map would bleed dark fringes into the foam).
const foamTex = canvasTex(256, 256, (x, w) => {
  x.fillStyle = '#000'; x.fillRect(0, 0, w, w);
  for (let i = 0; i < 260; i++) {
    const cx = Math.random() * w, cy = Math.random() * w, n = rand(6, 26);
    for (let k = 0; k < n; k++) {
      const px = cx + rand(-22, 22), py = cy + rand(-9, 9), r = rand(0.6, 3.2);
      x.fillStyle = `rgba(255,255,255,${rand(0.15, 0.7)})`;
      for (const ox of [-w, 0, w]) for (const oy of [-w, 0, w]) {
        x.beginPath(); x.arc(px + ox, py + oy, r, 0, 6.3); x.fill();
      }
    }
  }
}, true);
foamTex.colorSpace = THREE.NoColorSpace; // opacity, not colour

// Textures that outlive any one landmark, so removing one must not dispose them.
export const SHARED_TEXTURES = new Set([softDot, puffTex, foamTex]);
export { puffTex };

// ---------- noise ----------

// Cheap smooth 3D noise from sines, about -1..1.
export function noise3(x, y, z, seed) {
  return (Math.sin(x * 1.7 + seed) * Math.cos(z * 1.3 + seed * 2.1)
    + Math.sin(y * 2.3 + x * 0.7 + seed * 3.7) * 0.6
    + Math.sin(z * 3.1 - y * 1.9 + seed * 5.3) * 0.35
    + Math.sin(x * 5.3 + z * 4.1 + seed) * 0.15) / 2.1;
}

const hash = (x, y, z) => {
  const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453;
  return s - Math.floor(s);
};
// Value noise, 0..1.
function vnoise3(x, y, z) {
  const ix = Math.floor(x), iy = Math.floor(y), iz = Math.floor(z);
  const s = (f) => f * f * (3 - 2 * f);
  const fx = s(x - ix), fy = s(y - iy), fz = s(z - iz);
  const row = (j, k) => lerp(hash(ix, iy + j, iz + k), hash(ix + 1, iy + j, iz + k), fx);
  return lerp(lerp(row(0, 0), row(1, 0), fy), lerp(row(0, 1), row(1, 1), fy), fz);
}
// Fractal noise, about 0..1.
export function fbm3(x, y, z, octaves = 4) {
  let v = 0, a = 0.5, total = 0;
  for (let i = 0; i < octaves; i++) {
    v += a * vnoise3(x, y, z);
    total += a;
    x = x * 2.03 + 11.3; y = y * 2.03 + 5.7; z = z * 2.03 + 7.9;
    a *= 0.5;
  }
  return v / total;
}

// ---------- geometry ----------

export function displace(geo, amount, seed = 1, freq = 1) {
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    v.multiplyScalar(1 + noise3(v.x * freq, v.y * freq, v.z * freq, seed) * amount);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

// Paint vertex colours with fn(x, y, z, normal, out).
export function paint(geo, fn) {
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const out = new THREE.Color();
  const nv = new THREE.Vector3();
  const cols = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    nv.fromBufferAttribute(n, i);
    fn(p.getX(i), p.getY(i), p.getZ(i), nv, out);
    out.toArray(cols, i * 3);
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
}

// Merges many coloured parts into one mesh, so a detailed model is still one draw call.
export class Kit {
  constructor() { this.pos = []; this.nor = []; this.col = []; }

  add(geo, color, matrix) {
    const g = geo.index ? geo.toNonIndexed() : geo.clone();
    if (matrix) g.applyMatrix4(matrix);
    const c = new THREE.Color(color);
    const p = g.attributes.position.array, n = g.attributes.normal.array;
    for (let i = 0; i < p.length; i++) { this.pos.push(p[i]); this.nor.push(n[i]); }
    for (let i = 0; i < p.length; i += 3) this.col.push(c.r, c.g, c.b);
    return this;
  }

  // Position, optional rotation [x, y, z] and scale.
  put(geo, color, x, y, z, rot = [0, 0, 0], scale = [1, 1, 1]) {
    const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(...rot));
    return this.add(geo, color, new THREE.Matrix4().compose(new THREE.Vector3(x, y, z), q, new THREE.Vector3(...scale)));
  }

  box(x, y, z, w, h, d, color, rot) { return this.put(new THREE.BoxGeometry(w, h, d), color, x, y, z, rot); }

  // Upright cylinder; r1 is the top radius.
  cyl(x, y, z, r1, r2, h, color, seg = 10, rot) { return this.put(new THREE.CylinderGeometry(r1, r2, h, seg), color, x, y, z, rot); }

  ball(x, y, z, r, color, scale) { return this.put(new THREE.SphereGeometry(r, 14, 10), color, x, y, z, undefined, scale); }

  // A round bar between two points.
  rod(a, b, r, color, seg = 6) {
    const va = new THREE.Vector3(...a), d = new THREE.Vector3(...b).sub(va);
    const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize());
    const m = new THREE.Matrix4().compose(va.addScaledVector(d, 0.5), q, new THREE.Vector3(1, 1, 1));
    return this.add(new THREE.CylinderGeometry(r, r, d.length(), seg), color, m);
  }

  tri(a, b, c, color) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute([...a, ...b, ...c], 3));
    g.computeVertexNormals();
    return this.add(g, color);
  }

  quad(a, b, c, d, color) { return this.tri(a, b, c, color).tri(a, c, d, color); }

  // A convex outline [[x, z], ...] pulled up from y0 to y1, with a top (and an underside).
  slab(outline, y0, y1, color, top = color) {
    const n = outline.length;
    const cx = outline.reduce((a, p) => a + p[0], 0) / n, cz = outline.reduce((a, p) => a + p[1], 0) / n;
    for (let i = 0; i < n; i++) {
      const [ax, az] = outline[i], [bx, bz] = outline[(i + 1) % n];
      this.quad([ax, y0, az], [bx, y0, bz], [bx, y1, bz], [ax, y1, az], color);
      this.tri([cx, y1, cz], [ax, y1, az], [bx, y1, bz], top);
      this.tri([cx, y0, cz], [bx, y0, bz], [ax, y0, az], color);
    }
    return this;
  }

  mesh(extra = {}) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(this.col, 3));
    return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, ...extra }));
  }
}

// Textured walls (window rows and so on) merged into one mesh.
export class Walls {
  constructor() { this.pos = []; this.nor = []; this.uv = []; }

  // a, b along the bottom, c, d back along the top; uv runs u0..u1, v0..v1.
  quad(a, b, c, d, [u0, u1], [v0, v1]) {
    const va = new THREE.Vector3(...a);
    const n = new THREE.Vector3(...b).sub(va).cross(new THREE.Vector3(...d).sub(va)).normalize();
    const corners = [[a, u0, v0], [b, u1, v0], [c, u1, v1], [a, u0, v0], [c, u1, v1], [d, u0, v1]];
    for (const [p, u, v] of corners) { this.pos.push(...p); this.nor.push(n.x, n.y, n.z); this.uv.push(u, v); }
  }

  // Walls along a path of [x, z] points. cell: metres per texture cell, cells: cells across the texture.
  // lean pushes the top outward along the wall (a raked bridge front).
  run(path, y0, y1, v, { cell, cells, start = 0, lean = 0 }) {
    let s = start * cell;
    for (let i = 0; i < path.length - 1; i++) {
      const [ax, az] = path[i], [bx, bz] = path[i + 1];
      const len = Math.hypot(bx - ax, bz - az);
      const k = 1 / (cell * cells);
      this.quad([ax, y0, az], [bx, y0, bz], [bx + lean, y1, bz], [ax + lean, y1, az], [s * k, (s + len) * k], v);
      s += len;
    }
  }

  mesh(material) {
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
    return new THREE.Mesh(g, material);
  }
}

// Rows of windows on one canvas, plus a matching glow map for the night.
// Each row is fn(day, night, x, y, w, h, column); row(i) gives that row's v range.
export function windowAtlas(rows, { cells = 64, cw = 32, rh = 64 } = {}) {
  const W = cells * cw, H = THREE.MathUtils.ceilPowerOfTwo(rows.length * rh);
  let night;
  const emissiveMap = canvasTex(W, H, (n) => { n.fillStyle = '#000'; n.fillRect(0, 0, W, H); night = n; }, true);
  const map = canvasTex(W, H, (d) => {
    d.fillStyle = '#eef0ef'; d.fillRect(0, 0, W, H);
    rows.forEach((fn, r) => { for (let i = 0; i < cells; i++) fn(d, night, i * cw, r * rh, cw, rh, i); });
  }, true);
  return {
    cells,
    row: (i) => [1 - ((i + 1) * rh) / H, 1 - (i * rh) / H],
    material: new THREE.MeshStandardMaterial({ map, emissiveMap, emissive: '#ffffff', emissiveIntensity: 0, roughness: 0.35, metalness: 0.1 }),
  };
}

// Night-only point lights (windows, deck strings, nav lights) as soft glowing dots.
export function lightDots(points, color, size) {
  const geo = new THREE.BufferGeometry().setFromPoints(points.map((p) => (Array.isArray(p) ? new THREE.Vector3(...p) : p)));
  const mat = new THREE.PointsMaterial({
    color, size, map: softDot, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, fog: false,
  });
  const dots = new THREE.Points(geo, mat);
  dots.renderOrder = 2;
  return dots;
}

// ---------- things lying on the water ----------

// The water draws after most transparent things (it is nearer the camera), so anything
// lying on it has to come later still or it is painted over.
const ON_WATER = 1;

// A sheet that rides the waves: foam, wakes, shallows, light on the surface.
// point(u, v) returns [x, z, alpha, texU, texV, height] in the landmark's own space, for u, v in 0..1.
// bias pulls it towards the camera in depth: the far water mesh is coarse and its facets would cut through.
export class WaterSheet {
  constructor(nu, nv, point, { map = null, foam = false, color = '#ffffff', opacity = 1, lit = true, additive = false, lift = 0.3, bias = 400 } = {}) {
    const pos = [], col = [], uv = [], nor = [], idx = [];
    this.heights = [];
    for (let i = 0; i <= nu; i++) for (let j = 0; j <= nv; j++) {
      const [x, z, a, tu = 0, tv = 0, h = 0] = point(i / nu, j / nv);
      this.heights.push(h + lift);
      pos.push(x, 0, z); nor.push(0, 1, 0); col.push(1, 1, 1, a); uv.push(tu, tv);
    }
    for (let i = 0; i < nu; i++) for (let j = 0; j < nv; j++) {
      const a = i * (nv + 1) + j, b = a + nv + 1;
      idx.push(a, b, a + 1, b, b + 1, a + 1);
    }
    // Face upwards whichever way point() runs, or the sheet is lit from below.
    let area = 0;
    for (let i = 0; i < idx.length; i += 3) {
      const [a, b, c] = [idx[i] * 3, idx[i + 1] * 3, idx[i + 2] * 3];
      area += (pos[b + 2] - pos[a + 2]) * (pos[c] - pos[a]) - (pos[b] - pos[a]) * (pos[c + 2] - pos[a + 2]);
    }
    if (area < 0) idx.reverse();
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
    g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
    g.setIndex(idx);
    const Mat = lit ? THREE.MeshLambertMaterial : THREE.MeshBasicMaterial;
    this.mesh = new THREE.Mesh(g, new Mat({
      map: map && map.clone(), alphaMap: foam ? foamTex.clone() : null, color, opacity, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      polygonOffset: true, polygonOffsetFactor: 0, polygonOffsetUnits: -bias,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.renderOrder = ON_WATER;
  }

  get material() { return this.mesh.material; }

  // at: the landmark's group (only moved and turned about y).
  update(at) {
    const p = this.mesh.geometry.attributes.position;
    const c = Math.cos(at.rotation.y), s = Math.sin(at.rotation.y);
    // Same flattening with distance as the water shader.
    const calm = 1 - smooth(Math.hypot(at.position.x, at.position.z), 160, 900);
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i), z = p.getZ(i);
      p.setY(i, sampleWater(at.position.x + x * c + z * s, at.position.z - x * s + z * c).height * calm + this.heights[i] - at.position.y);
    }
    p.needsUpdate = true;
  }
}

// Moves a landmark's sheets with the sea, one per frame in turn: sampling the waves is the costly
// part, and this far away a few frames' lag doesn't show.
export function rideWaves(sheets, at) {
  let turn = -1;
  return () => {
    if (turn < 0) for (const s of sheets) s.update(at);
    turn = (turn + 1) % sheets.length;
    sheets[turn].update(at);
  };
}

// An oval ring (inner, outer as multiples of the shoreline) with alpha(k) across it, k in 0..1.
export function ringSheet(rx, rz, inner, outer, alpha, opts, wobble = 0) {
  return new WaterSheet(64, 4, (u, v) => {
    const a = u * Math.PI * 2;
    const r = lerp(inner, outer, v) * (1 + (Math.sin(a * 5) + Math.sin(a * 8 + 2)) * 0.5 * wobble);
    return [Math.cos(a) * r * rx, Math.sin(a) * r * rz, alpha(v), u * 14, v * 0.6];
  }, opts);
}
