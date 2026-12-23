import * as THREE from 'three';
import { sampleWater } from './waves.js';

// Big things far out on the water that drift into view and out again:
// islands, icebergs, a garbage patch, a sea volcano, cruise ships and tankers.
// One at a time, independent of the small visitors near the raft.
//
// Each kind: { id, weight, canAppear(env), build() -> { group, size, speed?, bob?, update?(t, env, pos, dt) } }
// size is the half-length along x (to know when it is fully off screen),
// speed (m/s, signed) is its own motion on top of the water's drift.

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const std = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, ...extra });
const smooth = THREE.MathUtils.smoothstep;

// ---------- shared helpers ----------

function canvasTex(w, h, draw, repeat = false) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  draw(c.getContext('2d'), w, h);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

// Cheap smooth 3D value-ish noise from sines; good enough for rocks and ice.
function noise3(x, y, z, seed) {
  return (Math.sin(x * 1.7 + seed) * Math.cos(z * 1.3 + seed * 2.1)
    + Math.sin(y * 2.3 + x * 0.7 + seed * 3.7) * 0.6
    + Math.sin(z * 3.1 - y * 1.9 + seed * 5.3) * 0.35
    + Math.sin(x * 5.3 + z * 4.1 + seed) * 0.15) / 2.1;
}

function displace(geo, amount, seed = 1, freq = 1) {
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i);
    const n = noise3(v.x * freq, v.y * freq, v.z * freq, seed);
    v.multiplyScalar(1 + n * amount);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  geo.computeVertexNormals();
  return geo;
}

// Paint vertex colours with fn(x, y, z, normal, out).
function paint(geo, fn) {
  const p = geo.attributes.position;
  const n = geo.attributes.normal;
  const out = new THREE.Color();
  const nv = new THREE.Vector3();
  const cols = new Float32Array(p.count * 3);
  for (let i = 0; i < p.count; i++) {
    nv.fromBufferAttribute(n, i);
    fn(p.getX(i), p.getY(i), p.getZ(i), nv, out);
    cols[i * 3] = out.r; cols[i * 3 + 1] = out.g; cols[i * 3 + 2] = out.b;
  }
  geo.setAttribute('color', new THREE.BufferAttribute(cols, 3));
  return geo;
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

const foamTex = canvasTex(256, 64, (x, w, h) => {
  for (let i = 0; i < 900; i++) {
    const px = Math.random() * w, py = Math.random() * h;
    const edge = Math.sin((py / h) * Math.PI);
    x.fillStyle = `rgba(255,255,255,${0.5 * edge * Math.random()})`;
    x.beginPath(); x.arc(px, py, rand(0.5, 2.5), 0, Math.PI * 2); x.fill();
  }
}, true);

// Night-only point lights (windows, deck strings, nav lights) as soft glowing dots.
function lightDots(points, color, size) {
  const geo = new THREE.BufferGeometry().setFromPoints(points);
  const mat = new THREE.PointsMaterial({
    color, size, map: softDot, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  return new THREE.Points(geo, mat);
}

// A ring of surf where the water breaks around a shoreline.
function surfRing(rx, rz, width = 2.5) {
  const geo = new THREE.RingGeometry(1, 1 + width / rx, 48, 1);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getY(i), p.getX(i));
    const r = Math.hypot(p.getX(i), p.getY(i)) * (1 + Math.sin(a * 7) * 0.04);
    p.setXY(i, Math.cos(a) * r, Math.sin(a) * r);
  }
  const tex = foamTex.clone();
  tex.needsUpdate = true;
  tex.repeat.set(6, 1);
  const m = new THREE.Mesh(geo, new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.85, depthWrite: false }));
  m.rotation.x = -Math.PI / 2;
  m.scale.set(rx, rz, 1);
  m.position.y = 0.25;
  m.userData.tex = tex;
  return m;
}

// ---------- island ----------

function frondGeometry(len) {
  // A drooping midrib with leaflets either side, as one mesh.
  const pos = [];
  const steps = 10;
  const rib = [];
  for (let i = 0; i <= steps; i++) {
    const u = i / steps;
    rib.push(new THREE.Vector3(u * len, Math.sin(u * Math.PI * 0.8) * len * 0.22 - u * u * len * 0.45, 0));
  }
  for (let i = 0; i < steps; i++) {
    const a = rib[i], b = rib[i + 1];
    const u = i / steps;
    const w = Math.sin(Math.PI * Math.min(1, u * 1.15 + 0.05)) * len * 0.16;
    for (const side of [1, -1]) {
      // Leaflet: a thin triangle sweeping back and down from the rib.
      const tip = new THREE.Vector3(a.x + len * 0.05, a.y - w * 0.5, side * w);
      pos.push(a.x, a.y, a.z, b.x, b.y, b.z, tip.x, tip.y, tip.z);
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

function palm(height, mats) {
  const g = new THREE.Group();
  const lean = rand(-0.4, 0.4);
  const segs = 9;
  let x = 0, y = 0;
  for (let i = 0; i < segs; i++) {
    const h = height / segs;
    const a = lean * Math.pow(i / segs, 1.5) * 1.6;
    const r = 0.3 - i * 0.017;
    const seg = new THREE.Mesh(mats.trunkGeo, i % 2 ? mats.trunk : mats.trunkDark);
    seg.scale.set(r, h * 1.06, r);
    x += Math.sin(a) * h;
    y += Math.cos(a) * h;
    seg.position.set(x - Math.sin(a) * h / 2, y - Math.cos(a) * h / 2, 0);
    seg.rotation.z = -a;
    g.add(seg);
  }
  const crown = new THREE.Group();
  crown.position.set(x, y, 0);
  g.add(crown);
  const fronds = 10 + Math.floor(Math.random() * 4);
  const swaying = [];
  for (let i = 0; i < fronds; i++) {
    const holder = new THREE.Group();
    holder.rotation.y = (i / fronds) * Math.PI * 2 + rand(-0.2, 0.2);
    const leaf = new THREE.Mesh(mats.frondGeo, Math.random() < 0.15 ? mats.frondDry : mats.frond);
    leaf.rotation.z = rand(-0.1, 0.5) - (i % 3 === 0 ? 0.3 : 0);
    leaf.scale.setScalar(rand(0.8, 1.1));
    holder.add(leaf);
    crown.add(holder);
    swaying.push(leaf);
  }
  const n = 2 + Math.floor(Math.random() * 4);
  for (let i = 0; i < n; i++) {
    const nut = new THREE.Mesh(mats.nutGeo, Math.random() < 0.4 ? mats.nutGreen : mats.nut);
    const a = (i / n) * Math.PI * 2 + rand(-0.3, 0.3);
    nut.position.set(Math.cos(a) * 0.32, -0.35 + rand(-0.1, 0.1), Math.sin(a) * 0.32);
    crown.add(nut);
  }
  return { group: g, swaying, phase: rand(0, 10) };
}

function island() {
  const g = new THREE.Group();
  const r = rand(16, 24);
  const seed = rand(0, 20);

  // Beach: a low dome, wet and dark at the waterline, pale and dry above.
  const sandGeo = displace(new THREE.SphereGeometry(r, 48, 14, 0, Math.PI * 2, 0, Math.PI / 2), 0.06, seed, 0.15);
  sandGeo.scale(1, 0.11, 0.7);
  const wet = new THREE.Color('#b89b68'), dry = new THREE.Color('#f1e2b4'), grass = new THREE.Color('#7f9a4a');
  paint(sandGeo, (x, y, z, n, out) => {
    out.lerpColors(wet, dry, smooth(y, 0.1, 0.8));
    if (y > r * 0.085) out.lerp(grass, smooth(y, r * 0.085, r * 0.105));
  });
  const sand = new THREE.Mesh(sandGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95 }));
  sand.position.y = -0.4;
  g.add(sand);

  // Shallow lagoon tint and breaking surf around the shore.
  const lagoon = new THREE.Mesh(new THREE.CircleGeometry(1, 48),
    new THREE.MeshBasicMaterial({ color: '#5fe0d0', transparent: true, opacity: 0.35, depthWrite: false }));
  lagoon.rotation.x = -Math.PI / 2;
  lagoon.scale.set(r * 1.35, r * 0.95, 1);
  lagoon.position.y = 0.12;
  const surf = surfRing(r * 1.03, r * 0.73, 2.5);
  const reefSurf = surfRing(r * 1.35, r * 0.95, 1.6);
  reefSurf.material.opacity = 0.45;
  g.add(lagoon, surf, reefSurf);

  // Jungle hill: lumpy, darker in the hollows.
  const hillR = r * rand(0.45, 0.6);
  const hillGeo = displace(new THREE.SphereGeometry(hillR, 32, 14, 0, Math.PI * 2, 0, Math.PI / 2), 0.18, seed + 3, 0.3);
  hillGeo.scale(1, rand(0.35, 0.6), 0.75);
  const deep = new THREE.Color('#24522a'), lite = new THREE.Color('#4f8f3e'), rockC = new THREE.Color('#6d6458');
  paint(hillGeo, (x, y, z, n, out) => {
    out.lerpColors(deep, lite, 0.5 + noise3(x * 0.4, y * 0.4, z * 0.4, seed) * 0.8);
    if (n.y < 0.55) out.lerp(rockC, smooth(0.55 - n.y, 0, 0.25));
  });
  const hill = new THREE.Mesh(hillGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, flatShading: true }));
  const hx = rand(-4, 4);
  hill.position.set(hx, 0.8, rand(-4, -1));
  g.add(hill);

  // Bushes along the edge of the jungle.
  const bushGeo = new THREE.IcosahedronGeometry(1, 1);
  const bushMats = ['#2e6b2f', '#3d7d35', '#4a8a3a', '#2a5a2c'].map((c) => std(c, { flatShading: true }));
  for (let i = 0; i < 40; i++) {
    const a = rand(0, Math.PI * 2);
    const d = hillR * rand(0.85, 1.15);
    const b = new THREE.Mesh(bushGeo, pick(bushMats));
    b.scale.set(rand(1, 2.2), rand(0.7, 1.4), rand(1, 2));
    b.position.set(hx + Math.cos(a) * d, r * 0.07, Math.sin(a) * d * 0.7 - 2);
    g.add(b);
  }

  // Rocks on the beach and in the shallows.
  const rockGeo = displace(new THREE.IcosahedronGeometry(1, 1), 0.3, seed, 1.5);
  const rockMat = std('#5d5750', { flatShading: true });
  for (let i = 0; i < 9; i++) {
    const a = rand(0, Math.PI * 2);
    const d = r * rand(0.8, 1.15);
    const rock = new THREE.Mesh(rockGeo, rockMat);
    rock.scale.set(rand(0.6, 1.8), rand(0.5, 1.2), rand(0.6, 1.5));
    rock.position.set(Math.cos(a) * d, 0, Math.sin(a) * d * 0.7);
    rock.rotation.y = rand(0, 6);
    g.add(rock);
  }

  // Palms, mostly near the beach, leaning out to sea.
  const mats = {
    trunkGeo: new THREE.CylinderGeometry(0.9, 1, 1, 7),
    trunk: std('#8d6e4a'),
    trunkDark: std('#6e5236'),
    frondGeo: frondGeometry(5.5),
    frond: std('#2f8a35', { side: THREE.DoubleSide, roughness: 0.7 }),
    frondDry: std('#9a8a3a', { side: THREE.DoubleSide }),
    nutGeo: new THREE.SphereGeometry(0.26, 7, 6),
    nut: std('#5a3d1e'),
    nutGreen: std('#6f8a2a'),
  };
  const palms = [];
  const count = 7 + Math.floor(Math.random() * 6);
  for (let i = 0; i < count; i++) {
    const p = palm(rand(7, 12), mats);
    const a = rand(0, Math.PI * 2);
    const d = rand(0.3, 0.8) * r;
    const px = Math.cos(a) * d, pz = Math.sin(a) * d * 0.65;
    p.group.position.set(px, r * 0.11 * (1 - (d / r) ** 2) - 0.2, pz);
    p.group.rotation.y = -a + rand(-0.4, 0.4); // lean outward
    g.add(p.group);
    palms.push(p);
  }

  // A little thatched hut, sometimes.
  if (Math.random() < 0.6) {
    const hut = new THREE.Group();
    const wood = std('#7a5a38');
    for (const [x, z] of [[-1.5, -1.2], [1.5, -1.2], [-1.5, 1.2], [1.5, 1.2]]) {
      const post = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.12, 2.6, 5), wood);
      post.position.set(x, 1.3, z);
      hut.add(post);
    }
    const floor = new THREE.Mesh(new THREE.BoxGeometry(3.4, 0.2, 2.8), wood);
    floor.position.y = 0.6;
    const roof = new THREE.Mesh(new THREE.ConeGeometry(2.8, 2, 4), std('#c9a55a', { flatShading: true }));
    roof.position.y = 3.4;
    roof.rotation.y = Math.PI / 4;
    roof.scale.z = 0.85;
    hut.add(floor, roof);
    const a = rand(0, Math.PI * 2);
    hut.position.set(Math.cos(a) * r * 0.5, r * 0.07, Math.sin(a) * r * 0.3);
    g.add(hut);
  }

  return {
    group: g,
    size: r * 1.4 + 4,
    update(t) {
      for (const p of palms) {
        const s = Math.sin(t * 1.1 + p.phase) * 0.06;
        for (const leaf of p.swaying) leaf.rotation.x = s;
      }
      surf.userData.tex.offset.x = t * 0.01;
      surf.material.opacity = 0.6 + Math.sin(t * 0.8) * 0.25;
      reefSurf.userData.tex.offset.x = -t * 0.006;
    },
  };
}

// ---------- iceberg ----------

function iceberg() {
  const g = new THREE.Group();
  const seed = rand(0, 20);
  const snow = new THREE.Color('#f8fbff'), ice = new THREE.Color('#bfe3f2'), deepIce = new THREE.Color('#4fa8cf');
  const iceMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.35, flatShading: true, emissive: '#cfe6f4', emissiveIntensity: 0.38 });
  const colourIce = (geo, top) => paint(geo, (x, y, z, n, out) => {
    // Snow on flat tops, blue in steep faces and low down, deep blue cracks.
    out.lerpColors(ice, snow, smooth(n.y, 0.35, 0.8));
    out.lerp(deepIce, smooth(-y / top, -0.25, 0.4) * 0.35);
    if (noise3(x * 0.6, y * 0.9, z * 0.6, seed) > 0.55) out.lerp(deepIce, 0.5);
  });

  // Tabular-ish main body: a squashed, terraced, faceted lump.
  const w = rand(16, 26), hgt = rand(14, 24);
  const bodyGeo = displace(new THREE.IcosahedronGeometry(1, 2), 0.42, seed, 2.4);
  const p = bodyGeo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    let y = p.getY(i);
    y = Math.round(y * 4) / 4 * 0.6 + y * 0.4; // terraces
    p.setXYZ(i, p.getX(i) * w, Math.max(-0.5, y) * hgt, p.getZ(i) * w * 0.55);
  }
  bodyGeo.computeVertexNormals();
  colourIce(bodyGeo, hgt);
  const body = new THREE.Mesh(bodyGeo, iceMat);
  g.add(body);

  // A spire or two.
  for (let i = 0; i < 1 + Math.floor(Math.random() * 2); i++) {
    const sg = displace(new THREE.ConeGeometry(rand(4, 7), rand(10, 18), 7, 3), 0.25, seed + i, 0.5);
    colourIce(sg, 10);
    const s = new THREE.Mesh(sg, iceMat);
    s.position.set(rand(-w * 0.5, w * 0.5), hgt * rand(0.85, 1.05), rand(-2, 2));
    s.rotation.z = rand(-0.2, 0.2);
    g.add(s);
  }

  // Submerged mass, seen as a pale turquoise glow through the water.
  const under = new THREE.Mesh(new THREE.CircleGeometry(1, 32),
    new THREE.MeshBasicMaterial({ color: '#8fe6ef', transparent: true, opacity: 0.3, depthWrite: false }));
  under.rotation.x = -Math.PI / 2;
  under.scale.set(w * 1.35, w * 0.75, 1);
  under.position.y = 0.1;
  g.add(under, surfRing(w * 1.05, w * 0.6, 1.5));

  // Brash ice and small floes drifting around it.
  const floeGeo = displace(new THREE.IcosahedronGeometry(1, 1), 0.3, seed, 2);
  colourIce(floeGeo, 1);
  const floes = [];
  for (let i = 0; i < 14; i++) {
    const f = new THREE.Mesh(floeGeo, iceMat);
    const s = rand(0.6, 3.5);
    f.scale.set(s * rand(1, 2), s * 0.5, s);
    f.position.set(rand(-w * 1.8, w * 1.8), 0, rand(-w * 0.4, w * 0.8));
    f.rotation.y = rand(0, 6);
    f.userData.phase = rand(0, 10);
    g.add(f);
    floes.push(f);
  }
  // Sometimes a few seals hauled out on a floe.
  if (Math.random() < 0.5) {
    const seal = std('#3d3b3a', { roughness: 0.5 });
    const f = floes[0];
    f.scale.set(5, 1.2, 3.5);
    for (let i = 0; i < 3; i++) {
      const s = new THREE.Mesh(new THREE.SphereGeometry(0.35, 8, 6), seal);
      s.scale.set(2.6, 0.9, 1);
      s.position.set(f.position.x + rand(-2.5, 2.5), 0.9, f.position.z + rand(-1.5, 1.5));
      s.rotation.y = rand(0, 6);
      g.add(s);
      s.userData.floe = f;
    }
  }
  return {
    group: g,
    size: w * 1.9,
    bob: 0.35,
    update(t, env, pos) {
      for (const f of floes) {
        const s = sampleWater(pos.x + f.position.x, pos.z + f.position.z);
        f.position.y = s.height - pos.y - f.scale.y * 0.3;
        f.rotation.x = Math.sin(t * 0.7 + f.userData.phase) * 0.05;
      }
    },
  };
}

// ---------- garbage patch ----------

function garbagePatch() {
  const g = new THREE.Group();
  const lathe = (pts, seg = 8) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
  const geos = {
    bottle: lathe([[0, -0.6], [0.2, -0.6], [0.22, -0.5], [0.22, 0.2], [0.12, 0.42], [0.07, 0.5], [0.07, 0.6], [0, 0.6]]),
    jug: lathe([[0, -0.5], [0.35, -0.5], [0.38, 0.1], [0.2, 0.4], [0.12, 0.5], [0, 0.5]]),
    crate: new THREE.BoxGeometry(1.2, 0.7, 0.9),
    buoy: new THREE.SphereGeometry(0.5, 10, 8),
    tire: new THREE.TorusGeometry(0.55, 0.22, 6, 14),
    bag: displace(new THREE.SphereGeometry(0.6, 8, 6), 0.5, 3, 2).scale(1.3, 0.25, 1),
    net: new THREE.TorusKnotGeometry(0.8, 0.12, 40, 5, 2, 5),
    drum: new THREE.CylinderGeometry(0.4, 0.4, 1.2, 10),
    plank: new THREE.BoxGeometry(2.4, 0.12, 0.3),
    foam: new THREE.BoxGeometry(0.9, 0.4, 0.6),
  };
  const palette = {
    bottle: ['#bfe3e8', '#7ec2a0', '#e8e8e8', '#5fa0d8'],
    jug: ['#f4f2e8', '#ffd84a', '#3a7ad0'],
    crate: ['#3a76c4', '#e2492f', '#f0c419', '#2f9a4f'],
    buoy: ['#ff6a1a', '#ffffff', '#ffcc00'],
    tire: ['#1a1a1c'],
    bag: ['#f4f4f0', '#2a2a2e', '#3a76c4', '#e8e0d0'],
    net: ['#2f8a6a', '#3a6ad0', '#d04a3a'],
    drum: ['#2f5ea8', '#c8322a', '#4a4a4a'],
    plank: ['#8a6a44', '#6a5236'],
    foam: ['#f4f2ea', '#e8e2d0'],
  };
  const weights = { bottle: 6, jug: 3, crate: 2, buoy: 2, tire: 1.5, bag: 5, net: 1.2, drum: 1, plank: 1.5, foam: 3 };
  const kinds = Object.keys(weights);
  const total = Object.values(weights).reduce((a, b) => a + b, 0);
  const matCache = new Map();
  const matFor = (kind, color) => {
    const key = kind + color;
    if (!matCache.has(key)) {
      const glassy = kind === 'bottle';
      matCache.set(key, new THREE.MeshStandardMaterial({
        color, roughness: glassy ? 0.2 : kind === 'tire' ? 0.9 : 0.55,
        transparent: glassy, opacity: glassy ? 0.75 : 1, side: kind === 'net' || kind === 'bag' ? THREE.DoubleSide : THREE.FrontSide,
      }));
    }
    return matCache.get(key);
  };

  const items = [];
  const R = 38;
  for (let i = 0; i < 320; i++) {
    let r = Math.random() * total;
    let kind = kinds[0];
    for (const k of kinds) { r -= weights[k]; if (r <= 0) { kind = k; break; } }
    const m = new THREE.Mesh(geos[kind], matFor(kind, pick(palette[kind])));
    // Denser in long windrows, like real convergence lines.
    const a = rand(0, Math.PI * 2);
    const d = Math.pow(Math.random(), 0.7) * R;
    const row = Math.sin(a * 3 + d * 0.15) * 3;
    m.position.set(Math.cos(a) * d, 0, Math.sin(a) * d * 0.45 + row);
    m.rotation.set(rand(-0.6, 0.6) + (kind === 'tire' ? Math.PI / 2 : 0), rand(0, 6), rand(-0.6, 0.6) + (kind === 'bottle' || kind === 'drum' ? Math.PI / 2 : 0));
    m.scale.setScalar(rand(0.7, 1.4));
    if (kind === 'net') m.scale.y *= 0.25; // tangles lie flat in the water
    m.userData = { phase: rand(0, 10), sink: kind === 'net' || kind === 'bag' ? 0.1 : rand(-0.1, 0.15) };
    g.add(m);
    items.push(m);
  }
  // Grubby scum and microplastic sheen on the water.
  const scumTex = canvasTex(256, 256, (x, w) => {
    for (let i = 0; i < 2500; i++) {
      const c = pick(['#8b8a6a', '#a09a7a', '#6a6a5a', '#c0b8a0', '#5a7aa0', '#c06050']);
      x.fillStyle = c;
      x.globalAlpha = rand(0.1, 0.5);
      const px = Math.random() * w, py = Math.random() * w;
      const edge = 1 - Math.hypot(px - w / 2, py - w / 2) / (w / 2);
      if (edge < Math.random() * 0.8) continue;
      x.fillRect(px, py, rand(1, 4), rand(1, 4));
    }
  });
  const film = new THREE.Mesh(new THREE.CircleGeometry(1, 32), new THREE.MeshBasicMaterial({ map: scumTex, transparent: true, depthWrite: false }));
  film.rotation.x = -Math.PI / 2;
  film.scale.set(R * 1.1, R * 0.6, 1);
  film.position.y = 0.08;
  g.add(film);

  // A couple of gulls picking over it.
  const gulls = [];
  const gullMat = std('#f2f2ee');
  for (let i = 0; i < 4; i++) {
    const bird = new THREE.Group();
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.25, 8, 6), gullMat);
    body.scale.set(2.2, 0.9, 0.9);
    const wing = new THREE.Mesh(new THREE.PlaneGeometry(0.5, 2.2), std('#9aa2ab', { side: THREE.DoubleSide }));
    wing.rotation.x = Math.PI / 2;
    bird.add(body, wing);
    bird.userData = { r: rand(8, 25), h: rand(4, 9), sp: rand(0.15, 0.3) * (Math.random() < 0.5 ? 1 : -1), phase: rand(0, 6), wing };
    g.add(bird);
    gulls.push(bird);
  }
  return {
    group: g,
    size: R + 6,
    update(t, env, pos) {
      for (const m of items) {
        const s = sampleWater(pos.x + m.position.x, pos.z + m.position.z);
        m.position.y = s.height - m.userData.sink + Math.sin(t + m.userData.phase) * 0.04;
      }
      for (const b of gulls) {
        const u = b.userData;
        const a = t * u.sp + u.phase;
        b.position.set(Math.cos(a) * u.r, u.h + Math.sin(t * 0.7 + u.phase), Math.sin(a) * u.r * 0.5);
        b.rotation.y = -a - Math.sign(u.sp) * Math.PI / 2;
        u.wing.rotation.y = Math.sin(t * 6 + u.phase) * 0.4;
      }
    },
  };
}

// ---------- volcano ----------

function volcano() {
  const g = new THREE.Group();
  const seed = rand(0, 20);
  const h = rand(34, 48);
  const base = rand(40, 52);
  const rim = rand(6, 9);

  // Cone from a profile: concave flanks, a lip at the rim, a dip into the crater.
  const prof = [];
  for (let i = 0; i <= 24; i++) {
    const u = i / 24;
    const r = rim + (base - rim) * Math.pow(1 - u, 1.8);
    prof.push(new THREE.Vector2(r, u * h - 2));
  }
  prof.push(new THREE.Vector2(rim * 0.85, h - 0.5), new THREE.Vector2(rim * 0.6, h - 4));
  const coneGeo = new THREE.LatheGeometry(prof, 64);
  // Ridges and gullies running down the flanks.
  const p = coneGeo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const x = p.getX(i), y = p.getY(i), z = p.getZ(i);
    const a = Math.atan2(z, x);
    const gully = Math.sin(a * 13 + seed) * 0.05 + Math.sin(a * 29 + seed * 2) * 0.025 + noise3(x * 0.15, y * 0.15, z * 0.15, seed) * 0.06;
    const k = 1 + gully * smooth(y, 2, h * 0.9);
    p.setXYZ(i, x * k, y, z * k);
  }
  coneGeo.computeVertexNormals();
  const basalt = new THREE.Color('#2a2422'), ash = new THREE.Color('#6a625c'), ochre = new THREE.Color('#8a5a32'), green = new THREE.Color('#3f5a2a'), scorch = new THREE.Color('#3a1a12');
  paint(coneGeo, (x, y, z, n, out) => {
    const u = y / h;
    out.lerpColors(basalt, ash, smooth(u, 0.3, 0.8) * 0.7 + noise3(x * 0.3, y * 0.3, z * 0.3, seed) * 0.2);
    out.lerp(green, smooth(0.35 - u, 0, 0.25) * 0.6 * (noise3(x * 0.2, y, z * 0.2, seed + 1) > 0 ? 1 : 0.3));
    out.lerp(ochre, smooth(u, 0.85, 0.97) * 0.6);
    if (u > 0.97) out.lerp(scorch, 0.7);
  });
  const cone = new THREE.Mesh(coneGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true }));
  g.add(cone, surfRing(base * 1.02, base * 1.02, 3));

  // Glowing crater lake.
  const lavaMat = new THREE.MeshBasicMaterial({ color: '#ff5a1a' });
  const crater = new THREE.Mesh(new THREE.CircleGeometry(rim * 0.7, 24), lavaMat);
  crater.rotation.x = -Math.PI / 2;
  crater.position.y = h - 3.5;
  g.add(crater);

  // Lava rivers: tubes that follow the flank down to the sea, glowing brighter at night.
  const radiusAt = (y) => { const u = THREE.MathUtils.clamp((y + 2) / h, 0, 1); return rim + (base - rim) * Math.pow(1 - u, 1.8); };
  const lavaFlows = [];
  const flows = 2 + Math.floor(Math.random() * 2);
  for (let i = 0; i < flows; i++) {
    const a0 = Math.PI / 2 + rand(-0.7, 0.7); // towards the viewer (+z)
    const pts = [];
    for (let j = 0; j <= 20; j++) {
      const u = j / 20;
      const y = (h - 1) * (1 - u) + 0.2;
      const a = a0 + Math.sin(u * 5 + i) * 0.08;
      const rr = radiusAt(y) + 0.6;
      pts.push(new THREE.Vector3(Math.cos(a) * rr, y, Math.sin(a) * rr));
    }
    const curve = new THREE.CatmullRomCurve3(pts);
    const mat = new THREE.MeshBasicMaterial({ color: '#ff6a20', transparent: true, opacity: 0.5 });
    const tube = new THREE.Mesh(new THREE.TubeGeometry(curve, 40, rand(0.6, 1.1), 5), mat);
    g.add(tube);
    lavaFlows.push({ mat, end: pts[pts.length - 1] });
  }

  const glow = new THREE.PointLight('#ff6020', 0, 160, 1.4);
  glow.position.y = h + 4;
  g.add(glow);

  // Ash plume and steam where lava meets the sea, from soft billboards.
  const puffs = [];
  const mkPuff = (color, kind, i, n) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, color, transparent: true, depthWrite: false }));
    s.userData = { age: i / n, kind, spin: rand(-0.3, 0.3), off: rand(0, 6) };
    s.material.rotation = rand(0, 6);
    g.add(s);
    puffs.push(s);
  };
  for (let i = 0; i < 40; i++) mkPuff('#5a5450', 'ash', i, 40);
  for (const f of lavaFlows) for (let i = 0; i < 8; i++) { mkPuff('#f4f4f4', 'steam', i, 8); puffs[puffs.length - 1].userData.at = f.end; }

  // Lava bombs flung out of the crater now and then.
  const bombMat = new THREE.MeshBasicMaterial({ color: '#ffb040' });
  const bombs = [];
  for (let i = 0; i < 10; i++) {
    const b = new THREE.Mesh(new THREE.SphereGeometry(0.5, 6, 5), bombMat);
    b.visible = false;
    b.userData = { t: -rand(0, 8) };
    g.add(b);
    bombs.push(b);
  }

  return {
    group: g,
    size: base + 30,
    update(t, env, pos, dt) {
      const pulse = 0.8 + Math.sin(t * 1.3) * 0.12 + Math.sin(t * 3.7) * 0.08;
      glow.intensity = (800 + 3500 * env.night) * pulse;
      lavaMat.color.setHSL(0.05, 1, 0.45 + 0.12 * pulse);
      for (const f of lavaFlows) f.mat.opacity = 0.45 + 0.5 * env.night;
      const wind = 0.55;
      for (const s of puffs) {
        const u = s.userData;
        u.age = (u.age + dt / (u.kind === 'ash' ? 45 : 9)) % 1;
        const a = u.age;
        if (u.kind === 'ash') {
          s.position.set(a * a * 60 * wind + Math.sin(a * 9 + u.off) * 3, h + a * 70, Math.cos(a * 7 + u.off) * 4);
          s.scale.setScalar(8 + a * 34);
          s.material.opacity = 0.9 * Math.sin(Math.PI * Math.min(1, a * 1.15));
          // Underlit orange near the crater at night.
          s.material.color.setRGB(0.36, 0.33, 0.31).lerp(new THREE.Color(1, 0.4, 0.15), env.night * Math.max(0, 1 - a * 3) * 0.8);
        } else {
          s.position.set(u.at.x + Math.sin(u.off) * 2, 1 + a * 14, u.at.z + Math.cos(u.off) * 2);
          s.scale.setScalar(3 + a * 10);
          s.material.opacity = 0.55 * Math.sin(Math.PI * a);
        }
        s.material.rotation += u.spin * dt;
      }
      for (const b of bombs) {
        const u = b.userData;
        u.t += dt;
        if (u.t < 0) { b.visible = false; continue; }
        if (!u.v) u.v = new THREE.Vector3(rand(-6, 6), rand(14, 22), rand(-6, 6));
        b.visible = true;
        b.position.set(u.v.x * u.t, h + u.v.y * u.t - 4.9 * u.t * u.t, u.v.z * u.t);
        if (b.position.y < h * 0.6 && u.t > 1) { u.t = -rand(3, 10); u.v = null; }
      }
    },
  };
}

// ---------- ships ----------

// A lofted hull: stations along x, U-shaped sections, a raked bow and a squared stern.
// Returns geometry with vertex colours: antifouling below the waterline, a boot
// stripe at it, the hull colour above, and an optional band.
function hullGeometry({ L, B, D, draft, bowFrac = 0.18, sternFrac = 0.05, rake = 6, colors }) {
  const N = 40, M = 14;
  const pos = [], col = [], idx = [];
  const c = new THREE.Color();
  const halfB = (u) => {
    if (u > 1 - bowFrac) { const k = (1 - u) / bowFrac; return B / 2 * Math.sqrt(Math.max(0, 1 - (1 - k) * (1 - k))); }
    if (u < sternFrac) return B / 2 * (0.88 + 0.12 * (u / sternFrac));
    return B / 2;
  };
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    const hb = halfB(u);
    for (let j = 0; j <= M; j++) {
      const phi = (j / M) * Math.PI;
      const s = Math.sin(phi);
      const y = D - draft - (D) * Math.pow(s, 0.8) * (u > 1 - bowFrac ? 1 - 0.2 * ((u - (1 - bowFrac)) / bowFrac) : 1);
      const z = Math.cos(phi) * Math.max(0.05, hb) * (1 - 0.3 * Math.pow(s, 5));
      let x = -L / 2 + u * L;
      // Raked bow: the top of the stem reaches further forward than the keel.
      if (u > 1 - bowFrac) x += rake * (1 - s) * ((u - (1 - bowFrac)) / bowFrac);
      pos.push(x, y, z);
      if (y < -0.2) c.set(colors.bottom);
      else if (y < 0.4) c.set(colors.boot ?? '#222');
      else if (colors.band && y > colors.band[0] && y < colors.band[1]) c.set(colors.band[2]);
      else c.set(colors.top);
      col.push(c.r, c.g, c.b);
    }
  }
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
    const a = i * (M + 1) + j, b = a + M + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  // Transom: fan across the stern section.
  const sternCenter = pos.length / 3;
  pos.push(-L / 2, D - draft - D * 0.4, 0);
  c.set(colors.top); col.push(c.r, c.g, c.b);
  for (let j = 0; j < M; j++) idx.push(sternCenter, j + 1, j);

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();

  // Deck outline for a flat deck cap.
  const shape = new THREE.Shape();
  for (let i = 0; i <= N; i++) {
    const u = i / N;
    let x = -L / 2 + u * L;
    if (u > 1 - bowFrac) x += rake * ((u - (1 - bowFrac)) / bowFrac);
    const z = Math.max(0.05, halfB(u));
    if (i === 0) shape.moveTo(x, z); else shape.lineTo(x, z);
  }
  for (let i = N; i >= 0; i--) {
    const u = i / N;
    let x = -L / 2 + u * L;
    if (u > 1 - bowFrac) x += rake * ((u - (1 - bowFrac)) / bowFrac);
    shape.lineTo(x, -Math.max(0.05, halfB(u)));
  }
  const deckGeo = new THREE.ShapeGeometry(shape);
  deckGeo.rotateX(Math.PI / 2);
  deckGeo.translate(0, D - draft, 0);
  return { geo, deckGeo, deckY: D - draft, halfB };
}

// Rows of windows/balconies on a canvas: dark glass by day, the night layer lit separately.
function windowRows(rows, cols, { frame = '#f4f4f2', glass = '#2a3a4a', balcony = false } = {}) {
  return canvasTex(512, 64 * rows, (x, w, hgt) => {
    x.fillStyle = frame; x.fillRect(0, 0, w, hgt);
    const rh = hgt / rows, cw = w / cols;
    for (let r = 0; r < rows; r++) for (let i = 0; i < cols; i++) {
      x.fillStyle = glass;
      x.fillRect(i * cw + cw * 0.12, r * rh + rh * 0.18, cw * 0.76, rh * 0.55);
      if (balcony) { x.fillStyle = '#c8ccd0'; x.fillRect(i * cw, r * rh + rh * 0.74, cw, rh * 0.08); }
    }
  });
}

function wakeMeshes(L, B, dir) {
  const tex = foamTex.clone();
  tex.needsUpdate = true;
  tex.repeat.set(4, 1);
  const mat = new THREE.MeshBasicMaterial({ map: tex, transparent: true, opacity: 0.8, depthWrite: false });
  const group = new THREE.Group();
  // Long trailing wake behind the stern, widening and fading.
  const geo = new THREE.PlaneGeometry(1, 1, 20, 1);
  const p = geo.attributes.position;
  const fade = [];
  for (let i = 0; i < p.count; i++) {
    const u = p.getX(i) + 0.5; // 0 at stern, 1 far behind
    p.setXY(i, -u * L * 1.6, p.getY(i) * B * (1 + u * 2.5));
    fade.push(1, 1, 1, 1 - u);
  }
  geo.setAttribute('color', new THREE.Float32BufferAttribute(fade, 4));
  mat.vertexColors = true;
  const trail = new THREE.Mesh(geo, mat);
  trail.rotation.x = -Math.PI / 2;
  trail.position.set(-L / 2, 0.2, 0);
  // Bow waves curling off either side.
  const bowMat = mat.clone();
  bowMat.map = tex;
  const bow = new THREE.Mesh(new THREE.RingGeometry(B * 0.55, B * 0.85, 20, 1, Math.PI * 0.55, Math.PI * 0.9), bowMat);
  bow.rotation.x = -Math.PI / 2;
  bow.position.set(L / 2 - B * 0.3, 0.25, 0);
  group.add(trail, bow);
  return { group, tex, dir };
}

function cruiseShip() {
  const g = new THREE.Group();
  const L = 90, B = 14, D = 12, draft = 4;
  const hull = hullGeometry({ L, B, D, draft, bowFrac: 0.2, rake: 7, colors: { top: '#f6f6f4', bottom: '#2a3a6a', boot: '#1a1a1a', band: [5.2, 6, '#1f4e8c'] } });
  const white = std('#f8f8f6', { roughness: 0.45, emissive: '#5a5e64' });
  g.add(new THREE.Mesh(hull.geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45, side: THREE.DoubleSide, emissive: '#2a2c30' })));
  const deck = new THREE.Mesh(hull.deckGeo, std('#b08a5a'));
  g.add(deck);

  // Portholes along the hull.
  const port = new THREE.Mesh(new THREE.PlaneGeometry(L * 0.7, 1.2), new THREE.MeshBasicMaterial({
    map: canvasTex(512, 16, (x, w, h) => { x.fillStyle = '#f6f6f4'; x.fillRect(0, 0, w, h); x.fillStyle = '#2a3442'; for (let i = 0; i < 60; i++) { x.beginPath(); x.arc(i * (w / 60) + 4, h / 2, 2.5, 0, 6.3); x.fill(); } }),
  }));
  port.position.set(-3, 3.2, B / 2 + 0.05);
  g.add(port);

  const nightMats = [];
  const lightPts = [];
  const decks = 7;
  const dy = hull.deckY;
  for (let i = 0; i < decks; i++) {
    const len = L * (0.78 - i * 0.06);
    const x0 = -6 - i * 1.2;
    const wdt = B - 1.2 - i * 0.5;
    const y = dy + 1.25 + i * 2.6;
    const blk = new THREE.Mesh(new THREE.BoxGeometry(len, 2.5, wdt), white);
    blk.position.set(x0, y, 0);
    g.add(blk);
    // Day: balcony windows. Night: an additive layer with random lit cabins.
    const dayTex = windowRows(1, 48, { balcony: i < 5 });
    const nightTex = canvasTex(512, 64, (x, w, h) => {
      x.fillStyle = '#000'; x.fillRect(0, 0, w, h);
      for (let k = 0; k < 48; k++) if (Math.random() < 0.6) { x.fillStyle = pick(['#ffe0a0', '#fff2d0', '#ffd080', '#cfe6ff']); x.fillRect(k * (w / 48) + 1, h * 0.18, w / 48 - 2, h * 0.55); }
    });
    for (const side of [1, -1]) {
      const day = new THREE.Mesh(new THREE.PlaneGeometry(len * 0.96, 2.3), new THREE.MeshStandardMaterial({ map: dayTex, roughness: 0.3 }));
      day.position.set(x0, y, side * (wdt / 2 + 0.03));
      if (side < 0) day.rotation.y = Math.PI;
      const nm = new THREE.MeshBasicMaterial({ map: nightTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      const night = new THREE.Mesh(day.geometry, nm);
      night.position.copy(day.position);
      night.position.z += side * 0.02;
      night.rotation.y = day.rotation.y;
      g.add(day, night);
      nightMats.push(nm);
    }
    // Deck railing line.
    const rail = new THREE.Mesh(new THREE.BoxGeometry(len, 0.15, wdt + 0.3), std('#d8dce0'));
    rail.position.set(x0, y + 1.3, 0);
    g.add(rail);
  }
  const topY = dy + 1.25 + decks * 2.6;

  // Bridge with wings at the front of the upper decks.
  const bi = 4;
  const bridgeX = -6 - bi * 1.2 + (L * (0.78 - bi * 0.06)) / 2 - 2.5;
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(5, 2.4, B + 2), white);
  bridge.position.set(bridgeX, dy + 1.25 + (bi + 1) * 2.6, 0);
  const bridgeGlass = new THREE.Mesh(new THREE.BoxGeometry(0.2, 1, B + 1.8), std('#1a2633', { roughness: 0.1, metalness: 0.5 }));
  bridgeGlass.position.set(bridgeX + 2.55, bridge.position.y + 0.3, 0);
  g.add(bridge, bridgeGlass);
  // Lifeboats hung along both sides.
  const boatGeo = new THREE.CapsuleGeometry(0.9, 4, 3, 8);
  boatGeo.rotateZ(Math.PI / 2);
  const boatMat = std('#ff7a1a', { roughness: 0.5 });
  for (const side of [1, -1]) for (let i = 0; i < 7; i++) {
    const b = new THREE.Mesh(boatGeo, boatMat);
    b.scale.y = 0.8;
    b.position.set(-L * 0.3 + i * 6.5, dy + 4.6, side * (B / 2 + 0.6));
    g.add(b);
  }

  // Funnel with company-style band, and a radar mast.
  const funnel = new THREE.Mesh(new THREE.CylinderGeometry(2.4, 3.2, 8, 16), std('#f6f6f4', { roughness: 0.4 }));
  funnel.scale.z = 0.55;
  funnel.rotation.z = 0.12;
  funnel.position.set(-L * 0.3, topY + 3.6, 0);
  const band = new THREE.Mesh(new THREE.CylinderGeometry(2.5, 2.7, 2, 16), std('#1f4e8c'));
  band.scale.z = 0.56;
  band.rotation.z = 0.12;
  band.position.set(-L * 0.3 - 0.4, topY + 5.6, 0);
  const cap = new THREE.Mesh(new THREE.CylinderGeometry(2.3, 2.4, 0.6, 16), std('#1a1a1a'));
  cap.scale.z = 0.55;
  cap.rotation.z = 0.12;
  cap.position.set(-L * 0.3 - 0.9, topY + 7.7, 0);
  g.add(funnel, band, cap);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 6, 6), std('#e8e8e8'));
  mast.position.set(bridgeX - 4, topY + 3, 0);
  const radar = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.3, 3), std('#333'));
  radar.position.set(bridgeX - 4, topY + 5, 0);
  g.add(mast, radar);

  // Pool deck: blue pools, a water slide, sun loungers.
  for (const px of [-L * 0.05, L * 0.1]) {
    const pool = new THREE.Mesh(new THREE.BoxGeometry(6, 0.1, 4), std('#3ac8e8', { roughness: 0.1 }));
    pool.position.set(px, topY + 0.05, 0);
    g.add(pool);
  }
  const slide = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
    new THREE.Vector3(-L * 0.18, topY + 6, -3), new THREE.Vector3(-L * 0.14, topY + 4, 3), new THREE.Vector3(-L * 0.1, topY + 2.5, -3), new THREE.Vector3(-L * 0.06, topY + 0.5, 2),
  ]), 30, 0.45, 6), std('#ffcc22', { roughness: 0.4 }));
  g.add(slide);

  // Strings of deck lights from mast to bow and stern, plus the nav lights.
  const mastTop = new THREE.Vector3(bridgeX - 4, topY + 6, 0);
  for (const end of [new THREE.Vector3(L / 2 + 6, dy + 1, 0), new THREE.Vector3(-L / 2, dy + 1, 0)]) {
    for (let k = 0; k <= 24; k++) {
      const v = mastTop.clone().lerp(end, k / 24);
      v.y -= Math.sin((k / 24) * Math.PI) * 2;
      lightPts.push(v);
    }
  }
  for (let i = 0; i < decks; i++) for (let k = 0; k < 20; k++) {
    lightPts.push(new THREE.Vector3(-L * 0.35 + k * (L * 0.7 / 20), dy + 2.6 + i * 2.6, (B / 2) * (k % 2 ? 1 : -1)));
  }
  const dots = lightDots(lightPts, '#fff2c8', 0.9);
  const red = lightDots([new THREE.Vector3(bridgeX, bridge.position.y + 1, -(B / 2 + 1))], '#ff2a2a', 2.2);
  const greenL = lightDots([new THREE.Vector3(bridgeX, bridge.position.y + 1, B / 2 + 1)], '#2aff6a', 2.2);
  g.add(dots, red, greenL);
  return shipBehaviour(g, L, B, nightMats, [dots.material, red.material, greenL.material], 2.6, { x: -L * 0.3, y: topY + 8 });
}

function tanker() {
  const g = new THREE.Group();
  const L = 130, B = 20, D = 11, draft = 6;
  const hull = hullGeometry({ L, B, D, draft, bowFrac: 0.14, sternFrac: 0.04, rake: 3, colors: { top: pick(['#2b2f36', '#1f3a5a', '#3a2a2a']), bottom: '#8c2a22', boot: '#1a1a1a' } });
  g.add(new THREE.Mesh(hull.geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, side: THREE.DoubleSide })));
  const dy = hull.deckY;
  g.add(new THREE.Mesh(hull.deckGeo, std('#7a2e26', { roughness: 0.9 })));

  // Draft marks and a (fictional) name on the bow.
  const nameTex = canvasTex(512, 64, (x, w, h) => {
    x.clearRect(0, 0, w, h);
    x.fillStyle = '#f4f4f0'; x.font = 'bold 44px sans-serif'; x.textBaseline = 'middle';
    x.fillText(pick(['PACIFIC DAWN', 'OCEAN TRADER', 'CORAL SPIRIT', 'SEA PIONEER']), 8, h / 2);
  });
  for (const side of [1, -1]) {
    const name = new THREE.Mesh(new THREE.PlaneGeometry(12, 1.5), new THREE.MeshBasicMaterial({ map: nameTex, transparent: true }));
    name.position.set(L * 0.36, dy - 1.5, side * (hull.halfB(0.86) + 0.08));
    if (side < 0) name.rotation.y = Math.PI;
    g.add(name);
  }

  // Deck pipework, catwalk and manifold.
  const pipeMat = std('#6f7a3a', { roughness: 0.6 });
  for (let i = -2; i <= 2; i++) {
    const pipe = new THREE.Mesh(new THREE.CylinderGeometry(0.35, 0.35, L * 0.68, 6), pipeMat);
    pipe.rotation.z = Math.PI / 2;
    pipe.position.set(6, dy + 0.8, i * 1.6);
    g.add(pipe);
  }
  const catwalk = new THREE.Mesh(new THREE.BoxGeometry(L * 0.7, 0.2, 1.4), std('#cfcfc8'));
  catwalk.position.set(6, dy + 2.4, 3.8);
  g.add(catwalk);
  for (let i = 0; i < 14; i++) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.2, 2.4, 0.2), std('#cfcfc8'));
    leg.position.set(-L * 0.28 + i * (L * 0.68 / 13), dy + 1.2, 3.8);
    g.add(leg);
  }
  // Tank hatches/domes in a row.
  const domeMat = std('#8a8a80');
  for (let i = 0; i < 10; i++) {
    const dome = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 1.1, 0.8, 10), domeMat);
    dome.position.set(-L * 0.25 + i * (L * 0.6 / 9), dy + 0.4, -5);
    g.add(dome);
  }
  // Midship manifold cranes.
  const craneMat = std('#e8c22a');
  for (const side of [1, -1]) {
    const post = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.6, 7, 8), craneMat);
    post.position.set(0, dy + 3.5, side * 6.5);
    const jib = new THREE.Mesh(new THREE.BoxGeometry(12, 0.6, 0.6), craneMat);
    jib.position.set(4, dy + 7.5, side * 6.5);
    jib.rotation.z = 0.35;
    g.add(post, jib);
  }
  // Forecastle and bow mast.
  const fc = new THREE.Mesh(new THREE.BoxGeometry(10, 2.5, B * 0.7), std('#7a2e26'));
  fc.position.set(L * 0.42, dy + 1.25, 0);
  const foremast = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.35, 9, 6), std('#e8c22a'));
  foremast.position.set(L * 0.44, dy + 6.5, 0);
  g.add(fc, foremast);

  // Accommodation block aft: several tiers with windows, bridge wings.
  const white = std('#f0efe8', { roughness: 0.6, emissive: '#4a4a48' });
  const nightMats = [];
  const ax = -L / 2 + 12;
  const tiers = [[16, 3, 18], [14, 3, 16], [12, 3, 15], [11, 3, 22]];
  let y = dy;
  for (let i = 0; i < tiers.length; i++) {
    const [lx, ly, lz] = tiers[i];
    const tier = new THREE.Mesh(new THREE.BoxGeometry(lx, ly, lz), white);
    tier.position.set(ax, y + ly / 2, 0);
    g.add(tier);
    const dayTex = windowRows(1, 10, { frame: '#f0efe8', glass: '#2a3644' });
    const nightTex = canvasTex(512, 64, (x, w, h) => {
      x.fillStyle = '#000'; x.fillRect(0, 0, w, h);
      for (let k = 0; k < 10; k++) if (Math.random() < 0.55) { x.fillStyle = '#ffe2a8'; x.fillRect(k * (w / 10) + 6, h * 0.18, w / 10 - 12, h * 0.55); }
    });
    // Windows face forward (+x) and to both sides.
    for (const [px, pz, ry, wdt] of [[ax + lx / 2 + 0.03, 0, Math.PI / 2, lz], [ax, lz / 2 + 0.03, 0, lx], [ax, -lz / 2 - 0.03, Math.PI, lx]]) {
      const geo = new THREE.PlaneGeometry(wdt * 0.92, ly * 0.8);
      const day = new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ map: dayTex, roughness: 0.3 }));
      day.position.set(px, y + ly / 2, pz);
      day.rotation.y = ry;
      const nm = new THREE.MeshBasicMaterial({ map: nightTex, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
      const night = new THREE.Mesh(geo, nm);
      night.position.copy(day.position).add(new THREE.Vector3(Math.sin(ry) * 0.02, 0, Math.cos(ry) * 0.02));
      night.rotation.y = ry;
      g.add(day, night);
      nightMats.push(nm);
    }
    y += ly;
  }
  // Funnel with a coloured band and a black top, radar mast on top of the bridge.
  const funnel = new THREE.Mesh(new THREE.BoxGeometry(5, 8, 5), std('#c9a227'));
  funnel.position.set(ax - 6, y + 2, 0);
  const fband = new THREE.Mesh(new THREE.BoxGeometry(5.1, 1.5, 5.1), std('#1f4e8c'));
  fband.position.set(ax - 6, y + 3.5, 0);
  const ftop = new THREE.Mesh(new THREE.BoxGeometry(5.1, 1, 5.1), std('#1a1a1a'));
  ftop.position.set(ax - 6, y + 6.4, 0);
  const rmast = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.3, 6, 6), std('#e8e8e8'));
  rmast.position.set(ax + 2, y + 3, 0);
  const radar = new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.3, 3.5), std('#333'));
  radar.position.set(ax + 2, y + 5, 0);
  // Lifeboat on a davit at the stern.
  const lb = new THREE.Mesh(new THREE.CapsuleGeometry(1, 4, 3, 8), std('#ff7a1a'));
  lb.rotation.z = Math.PI / 2 + 0.3;
  lb.position.set(-L / 2 - 1, dy + 3, 0);
  g.add(funnel, fband, ftop, rmast, radar, lb);

  const masthead = lightDots([new THREE.Vector3(ax + 2, y + 6.5, 0), new THREE.Vector3(L * 0.44, dy + 11, 0), new THREE.Vector3(-L / 2, dy + 2, 0)], '#fff8e0', 2.4);
  const red = lightDots([new THREE.Vector3(ax + 5, y - 1, -(tiers[3][2] / 2))], '#ff2a2a', 2.4);
  const greenL = lightDots([new THREE.Vector3(ax + 5, y - 1, tiers[3][2] / 2)], '#2aff6a', 2.4);
  const deckLights = lightDots(Array.from({ length: 14 }, (_, i) => new THREE.Vector3(-L * 0.28 + i * (L * 0.68 / 13), dy + 3, 3.8)), '#ffd890', 1.2);
  g.add(masthead, red, greenL, deckLights);
  return shipBehaviour(g, L, B, nightMats, [masthead.material, red.material, greenL.material, deckLights.material], 1.9, { x: ax - 6, y: y + 7 });
}

// Ships steam along under their own power, rocking slowly on the swell, with
// a wake, funnel smoke, and lights that come on at dusk.
function shipBehaviour(g, L, B, nightMats, dotMats, speed, funnel) {
  const dir = Math.random() < 0.5 ? 1 : -1;
  const inner = new THREE.Group();
  inner.add(g);
  g.rotation.y = dir > 0 ? 0 : Math.PI; // bow points the way it travels
  const wake = wakeMeshes(L, B, dir);
  g.add(wake.group);

  const smoke = [];
  for (let i = 0; i < 12; i++) {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, color: '#8a8a8a', transparent: true, depthWrite: false }));
    s.userData = { age: i / 12 };
    g.add(s);
    smoke.push(s);
  }
  return {
    group: inner,
    size: L / 2 + L * 1.6,
    far: 1.6,
    speed: dir * speed,
    update(t, env, pos, dt) {
      const lit = smooth(env.night, 0.05, 0.6);
      for (const m of nightMats) m.opacity = lit;
      for (const m of dotMats) m.opacity = lit;
      g.rotation.x = Math.sin(t * 0.25) * 0.012;
      g.rotation.z = Math.sin(t * 0.18) * 0.008;
      g.position.y = Math.sin(t * 0.3) * 0.25;
      wake.tex.offset.x -= dt * 0.05;
      for (const s of smoke) {
        const u = s.userData;
        u.age = (u.age + dt / 14) % 1;
        // Smoke trails behind the ship (local -x) and drifts up.
        s.position.set(funnel.x - u.age * 25, funnel.y + u.age * 10, Math.sin(u.age * 6) * 1.5);
        s.scale.setScalar(2 + u.age * 10);
        s.material.opacity = 0.5 * (1 - u.age);
      }
    },
  };
}

const KINDS = [
  { id: 'island', weight: 3, canAppear: (env) => env.weather !== 'storm', build: island },
  { id: 'iceberg', weight: 1.5, canAppear: () => true, build: iceberg },
  { id: 'garbage', weight: 1, canAppear: () => true, build: garbagePatch },
  { id: 'volcano', weight: 1, canAppear: () => true, build: volcano },
  { id: 'cruise', weight: 2, canAppear: (env) => env.weather !== 'storm', build: cruiseShip },
  { id: 'tanker', weight: 2, canAppear: () => true, build: tanker },
];
export const LANDMARK_NAMES = KINDS.map((k) => k.id);

export class Landmarks {
  // force: optional landmark id to always pick (for testing, ?landmark=volcano).
  // Timers count in scene days (dayLength seconds each): landmarks are rare, about once a month.
  constructor(ctx, config, dayLength, overrideSeconds, force) {
    this.ctx = ctx;
    this.config = config;
    this.force = KINDS.find((k) => k.id === force);
    const days = (range) => range.map((d) => d * dayLength);
    this.gap = overrideSeconds ? [overrideSeconds, overrideSeconds] : days(config.gapDays);
    this.wait = overrideSeconds || rand(...days(config.firstDelayDays));
    this.active = null;
    this.lastId = null;
  }

  // Cheat: bring in a landmark now (it scrolls in from the edge), replacing any current one.
  summon(id, env) {
    const kind = KINDS.find((k) => k.id === id);
    if (!kind) return;
    if (this.active) this.remove();
    this.spawn(env, kind);
  }

  // Cheat: send the current landmark away and restart the long wait.
  clear() {
    if (this.active) this.remove();
  }

  spawn(env, chosen) {
    let kind = chosen ?? this.force;
    if (!kind) {
      const options = KINDS.filter((k) => k.canAppear(env) && k.id !== this.lastId);
      let r = Math.random() * options.reduce((a, k) => a + k.weight, 0);
      kind = options[0];
      for (const k of options) { r -= k.weight; if (r <= 0) { kind = k; break; } }
    }
    this.lastId = kind.id;

    const item = kind.build();
    const z = -rand(...this.config.distance) * (item.far ?? 1);
    const halfW = this.ctx.viewHalfWidth(z);
    // Drifting things scroll in from either side, crossing the view in a few minutes.
    const drift = (Math.random() < 0.5 ? -1 : 1) * (2 * halfW) / rand(...this.config.crossSeconds);
    // Ships go their own way, a little faster than the drift.
    const vx = item.speed ? Math.sign(item.speed) * (Math.abs(drift) * 0.6 + Math.abs(item.speed)) : drift;
    // Start fully off screen on the side it is coming from, so it scrolls in.
    const from = vx < 0 ? 1 : -1;
    item.x = from * (halfW + item.size);
    item.end = -item.x;
    item.vx = vx;
    item.z = z;
    item.t = 0;
    item.group.position.set(item.x, 0, z);
    item.group.rotation.y = rand(-0.15, 0.15);
    this.ctx.scene.add(item.group);
    this.active = item;
  }

  update(dt, env) {
    const a = this.active;
    if (!a) {
      this.wait -= dt;
      if (this.wait <= 0) this.spawn(env);
      return;
    }
    a.t += dt;
    a.x += a.vx * dt;
    a.group.position.x = a.x;
    if (a.bob) a.group.position.y = Math.sin(a.t * 0.2) * a.bob;
    a.update?.(a.t, env, a.group.position, dt);
    if ((a.vx < 0 && a.x < a.end) || (a.vx > 0 && a.x > a.end)) this.remove();
  }

  remove() {
    const a = this.active;
    {
      this.ctx.scene.remove(a.group);
      const shared = new Set([softDot, puffTex, foamTex]);
      a.group.traverse((o) => {
        o.geometry?.dispose();
        for (const m of [o.material].flat()) {
          if (m?.map && !shared.has(m.map)) m.map.dispose();
          m?.dispose();
        }
      });
      this.active = null;
      this.wait = rand(...this.gap);
    }
  }
}
