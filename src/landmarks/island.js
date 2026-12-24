import * as THREE from 'three';
import { Kit, displace, fbm3, lerp, noise3, paint, pick, rand, rideWaves, ringSheet, smooth } from './util.js';

// A small tropical island: a jungle-covered hill with bare rock showing, a beach with palms
// leaning out over it, and surf breaking on the reef around it.

// One palm frond: a drooping rib with rows of narrow leaflets either side.
function frond(kit, len, yaw, pitch, color) {
  const m = new THREE.Matrix4().makeRotationY(yaw).multiply(new THREE.Matrix4().makeRotationZ(pitch));
  const steps = 13;
  const rib = (u) => new THREE.Vector3(u * len, Math.sin(u * Math.PI * 0.8) * len * 0.2 - u * u * len * 0.5, 0);
  const pos = [];
  for (let i = 1; i < steps; i++) {
    const u = i / steps, a = rib(u), b = rib(u + 0.055);
    const w = Math.sin(Math.PI * Math.min(1, u * 0.95 + 0.08)) * len * 0.24;
    // Each leaflet faces both ways with the same normals, so its two sides light alike.
    const leaf = (p, q, r) => pos.push(...p, ...q, ...r, ...p, ...r, ...q);
    for (const s of [1, -1]) leaf(a.toArray(), b.toArray(), [a.x + len * 0.11, a.y - w * 0.55, s * w]);
    const c = rib(u - 1 / steps);
    leaf([c.x, c.y, -0.05], [a.x, a.y, 0.05], [a.x, a.y, -0.05]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  // Light the leaves as a soft crown rather than as flat slivers.
  const n = [];
  for (let i = 0; i < pos.length; i += 3) { const v = new THREE.Vector3(pos[i] * 0.12, 1, pos[i + 2] * 0.5).normalize(); n.push(v.x, v.y, v.z); }
  g.setAttribute('normal', new THREE.Float32BufferAttribute(n, 3));
  kit.add(g, color, m);
}

function palm(height, trunks, leafMat) {
  // Trunk: a curve that leans out (+x) and straightens up towards the crown.
  const reach = rand(0.15, 0.5) * height;
  const at = (u) => new THREE.Vector3(reach * Math.sin(u * Math.PI * 0.5), height * u, 0);
  const crown = new Kit();
  const greens = ['#2f7429', '#3a812e', '#28662a', '#478d36'];
  for (let i = 0; i < 17; i++) frond(crown, rand(4, 5.4), (i / 17) * Math.PI * 2 * 2 + rand(-0.2, 0.2), i < 9 ? rand(0.25, 0.7) : rand(-0.25, 0.2), Math.random() < 0.1 ? '#a08a42' : pick(greens));
  for (let i = 0; i < 5; i++) crown.ball(Math.cos(i * 1.3) * 0.4, -0.4, Math.sin(i * 1.3) * 0.4, 0.27, i % 2 ? '#5a3d1e' : '#7d9132');
  const top = crown.mesh();
  top.material.dispose();
  top.material = leafMat;
  const group = new THREE.Group();
  top.position.copy(at(1));
  group.add(top);
  for (let i = 0; i < 10; i++) {
    const a = at(i / 10), b = at((i + 1.05) / 10);
    trunks.push([group, a, b, lerp(0.34, 0.17, i / 10), i % 2 ? '#8f7454' : '#7a6146']);
  }
  return { group, top, phase: rand(0, 10) };
}

export function island() {
  const g = new THREE.Group();
  const R = rand(24, 32), DEPTH = 0.68;
  const seed = rand(0, 50);
  const peak = rand(9, 13), px = rand(-0.22, 0.22), pz = -0.12;

  // Shoreline and height field. (x, z) are in units of the island's radius, before flattening by DEPTH.
  const shore = (a) => 0.8 + (fbm3(Math.cos(a) * 1.4 + seed, Math.sin(a) * 1.4, 0, 3) - 0.5) * 0.45;
  const height = (x, z) => {
    const d = Math.hypot(x, z), edge = shore(Math.atan2(z, x));
    const beach = lerp(1.9, -3.5, smooth(d / edge, 0.55, 1.45));
    const hill = Math.exp(-(((x - px) ** 2) * 6.5 + ((z - pz) ** 2) * 9));
    const second = Math.exp(-(((x + px * 1.6 + 0.2) ** 2) * 12 + ((z + 0.05) ** 2) * 14)) * 0.5;
    const rough = fbm3(x * 4 + seed, z * 4, 3.3, 5);
    const ridges = 1 - Math.abs(fbm3(x * 3 + seed, z * 3, 9.1, 3) - 0.5) * 2;
    return beach + peak * Math.max(hill, second) * (0.45 + rough * 0.6 + ridges * 0.25) * smooth(edge - d, 0.02, 0.3);
  };
  const NA = 150, NR = 56;
  const geo = new THREE.PlaneGeometry(1, 1, NA, NR);
  const p = geo.attributes.position;
  for (let i = 0; i < p.count; i++) {
    const a = (i % (NA + 1)) / NA * Math.PI * 2, r = (Math.floor(i / (NA + 1)) / NR) * 1.25;
    const x = Math.cos(a) * r, z = Math.sin(a) * r;
    p.setXYZ(i, x * R, height(x, z), z * R * DEPTH);
  }
  geo.computeVertexNormals();
  const wet = new THREE.Color('#a98a5a'), dry = new THREE.Color('#ecdcb0'), grass = new THREE.Color('#6d8f3e'), jungle = new THREE.Color('#2c5a2b'), rock = new THREE.Color('#75695c');
  paint(geo, (x, y, z, n, out) => {
    const m = fbm3(x * 0.25, z * 0.25, seed, 3);
    out.copy(wet).lerp(dry, smooth(y, 0.3, 1.2));
    out.lerp(grass, smooth(y + (m - 0.5) * 1.6, 1.7, 2.3));
    out.lerp(jungle, smooth(y + (m - 0.5) * 2, 2.4, 3.6));
    out.lerp(rock, smooth(Math.abs(n.y) < 0.99 ? 1 - Math.abs(n.y) : 0, 0.34, 0.5));
  });
  g.add(new THREE.Mesh(geo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.95, side: THREE.DoubleSide })));

  // Jungle: overlapping leafy crowns, light on top and dark beneath, thickest away from the beach and the crags.
  const crownGeo = displace(new THREE.SphereGeometry(1, 16, 10), 0.32, seed, 3.2);
  paint(crownGeo, (x, y, z, n, out) => out.setScalar(lerp(0.3, 1.15, smooth(y + noise3(x * 5, y * 5, z * 5, seed) * 0.35, -0.7, 0.9))));
  const crowns = new THREE.InstancedMesh(crownGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9 }), 420);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), yAxis = new THREE.Vector3(0, 1, 0), c = new THREE.Color();
  let n = 0;
  for (let tries = 0; tries < 6000 && n < crowns.count; tries++) {
    const x = rand(-0.9, 0.9), z = rand(-0.9, 0.9), y = height(x, z);
    if (y < 2.1) continue;
    const slope = Math.hypot(height(x + 0.03, z) - y, height(x, z + 0.03) - y) / (0.03 * R);
    if (slope > 1.15 && Math.random() < 0.85) continue;
    const s = rand(0.7, 1.5) * lerp(0.75, 1.35, smooth(y, 2, 6));
    m4.compose(new THREE.Vector3(x * R, y + s * 0.25, z * R * DEPTH), q.setFromAxisAngle(yAxis, rand(0, 6.3)), new THREE.Vector3(s * rand(0.9, 1.3), s * rand(0.7, 1.1), s * rand(0.9, 1.3)));
    crowns.setMatrixAt(n, m4);
    crowns.setColorAt(n, c.set(pick(['#4c8a38', '#3b7a33', '#5d9a40', '#336b30', '#6fa348', '#457f3f'])));
    n++;
  }
  crowns.count = n;
  g.add(crowns);

  // Boulders along the shore.
  const kit = new Kit();
  const boulder = displace(new THREE.IcosahedronGeometry(1, 3), 0.45, seed, 1.6);
  for (let i = 0; i < 26; i++) {
    const cluster = Math.floor(i / 7) * 1.7 + seed, a = cluster + rand(-0.25, 0.25), d = shore(a) * rand(0.8, 1.05);
    const s = rand(0.4, 1.7), x = Math.cos(a) * d, z = Math.sin(a) * d;
    kit.put(boulder, pick(['#5f5850', '#6c645a', '#4f4a45']), x * R, height(x, z) + s * 0.15, z * R * DEPTH, [rand(0, 6), rand(0, 6), 0], [s * 1.2, s * 0.8, s]);
  }

  // Palms round the beach, leaning out to sea.
  const leafMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.9, color: '#86b35c' });
  const palms = [], trunks = [];
  const count = 11 + Math.floor(Math.random() * 6);
  for (let i = 0; i < count; i++) {
    const a = (i / count) * Math.PI * 2 + rand(-0.3, 0.3), d = shore(a) * rand(0.55, 0.78);
    const x = Math.cos(a) * d, z = Math.sin(a) * d;
    const t = palm(rand(6, 10), trunks, leafMat);
    t.group.position.set(x * R, height(x, z) - 0.3, z * R * DEPTH);
    t.group.rotation.y = -a + rand(-0.5, 0.5);
    g.add(t.group);
    palms.push(t);
  }
  for (const [holder, a, b, r, color] of trunks) {
    holder.updateMatrix();
    kit.rod(a.clone().applyMatrix4(holder.matrix).toArray(), b.clone().applyMatrix4(holder.matrix).toArray(), r, color, 8);
  }

  // A thatched hut on the beach facing the viewer, sometimes.
  if (Math.random() < 0.6) {
    const a = Math.PI / 2 + rand(-0.7, 0.7), d = shore(a) * 0.62;
    const x = Math.cos(a) * d, z = Math.sin(a) * d, hx = x * R, hy = height(x, z), hz = z * R * DEPTH;
    for (const [dx, dz] of [[-1.6, -1.2], [1.6, -1.2], [-1.6, 1.2], [1.6, 1.2]]) kit.cyl(hx + dx, hy + 1.3, hz + dz, 0.1, 0.13, 3, '#7a5a38', 6);
    kit.box(hx, hy + 0.8, hz, 3.8, 0.18, 3, '#8a6a45');
    kit.box(hx, hy + 1.7, hz - 1.2, 3.2, 1.8, 0.1, '#a5814f');
    for (let k = 0; k < 4; k++) kit.put(new THREE.ConeGeometry(2.9 - k * 0.6, 1.1, 4), pick(['#b8975a', '#a88850', '#c4a466']), hx, hy + 3 + k * 0.42, hz, [0, Math.PI / 4, 0]);
  }
  g.add(kit.mesh({ roughness: 0.9 }));

  // Shallow lagoon, waves washing up the beach, and surf on the reef further out.
  const lagoon = ringSheet(R, R * DEPTH, 0.6, 1.5, (k) => 1 - smooth(k, 0.55, 1), { color: '#4fd6c8', opacity: 0.55, lift: 0.12 }, 0.05);
  const wash = ringSheet(R, R * DEPTH, 0.86, 1.14, (k) => Math.sin(Math.PI * k), { foam: true }, 0.06);
  const reef = ringSheet(R, R * DEPTH, 1.34, 1.5, (k) => Math.sin(Math.PI * k), { foam: true, opacity: 0.8 }, 0.05);
  wash.mesh.renderOrder = reef.mesh.renderOrder = 1.1;
  g.add(lagoon.mesh, wash.mesh, reef.mesh);
  const ride = rideWaves([lagoon, wash, reef], g);

  return {
    group: g,
    size: R * 1.5 + 4,
    update(t) {
      for (const { top, phase } of palms) top.rotation.set(Math.sin(t * 1.1 + phase) * 0.05, 0, Math.sin(t * 0.8 + phase * 2) * 0.04);
      ride();
      wash.material.alphaMap.offset.x = t * 0.01;
      wash.material.opacity = 0.65 + Math.sin(t * 0.8) * 0.25;
      reef.material.alphaMap.offset.x = -t * 0.008;
      reef.material.opacity = 0.6 + Math.sin(t * 0.55 + 1) * 0.3;
    },
  };
}
