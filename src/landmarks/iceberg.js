import * as THREE from 'three';
import { sampleWater } from '../waves.js';
import { displace, fbm3, paint, rand, rideWaves, ringSheet, smooth, std } from './util.js';

// An iceberg: sheer cleaved faces, a snow-covered top, melt bands near the waterline,
// and floes of broken ice around it.

// A lump of ice cut by random planes, as a radius function of direction. Real bergs break
// along flat faces, so this reads better than noise alone. slope: how far the faces tip skyward.
function cleaved(cuts, slope, [ox, oy, oz], [sx, sy, sz]) {
  const planes = Array.from({ length: cuts }, () => {
    const n = new THREE.Vector3(rand(-1, 1), rand(...slope), rand(-1, 1)).normalize();
    return { n, d: rand(0.72, 1) };
  });
  planes.push({ n: new THREE.Vector3(rand(-0.25, 0.25), 1, rand(-0.1, 0.2)).normalize(), d: rand(0.7, 0.95) });
  // Distance along direction v (from the berg's middle) at which it leaves this lump.
  return (v) => {
    let r = Math.hypot(sx, sz) * 0.9; // in case no cut faces this way
    for (const { n, d } of planes) {
      const nx = n.x / sx, ny = n.y / sy, nz = n.z / sz;
      const along = nx * v.x + ny * v.y + nz * v.z;
      const room = d + nx * ox + ny * oy + nz * oz;
      if (along > 1e-4) r = Math.min(r, room / along);
    }
    return r;
  };
}

export function iceberg() {
  const g = new THREE.Group();
  const seed = rand(0, 20);
  const w = rand(22, 30), top = rand(14, 19);
  const lean = Math.random() < 0.5 ? 1 : -1;
  // A broad shoulder with a taller peak off to one side. Each must contain the middle of the berg.
  const lumps = [
    cleaved(18, [-0.2, 0.8], [0, 0, 0], [w, top * 0.72, w * 0.62]),
    cleaved(15, [0.15, 0.9], [lean * w * 0.25, top * 0.3, 0], [w * 0.62, top * 1.25, w * 0.5]),
  ];
  const geo = new THREE.SphereGeometry(1, 220, 130);
  const p = geo.attributes.position;
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    let r = Math.max(...lumps.map((f) => f(v)));
    const x = v.x * r, y = v.y * r, z = v.z * r;
    // Roughness: broad hollows, vertical flutes down the walls, fine crumble.
    const flutes = Math.abs(fbm3(x * 0.45, y * 0.05, z * 0.45 + seed, 3) - 0.5);
    r *= 1 + (fbm3(x * 0.14 + seed, y * 0.14, z * 0.14, 4) - 0.5) * 0.3 - flutes * 0.16 * (1 - Math.max(0, v.y)) + (fbm3(x * 0.9, y * 0.9 + seed, z * 0.9, 3) - 0.5) * 0.07;
    // A notch worn by the waves.
    const wy = v.y * r;
    r *= 1 - 0.07 * smooth(wy, -1.5, 0.2) * (1 - smooth(wy, 1, 2.4));
    p.setXYZ(i, v.x * r, Math.max(-7, v.y * r), v.z * r);
  }
  geo.computeVertexNormals();
  const snow = new THREE.Color('#fbfdff'), ice = new THREE.Color('#cfe6f1'), blue = new THREE.Color('#6fb7d6'), deep = new THREE.Color('#2f8fb8');
  const tilt = rand(-0.12, 0.12);
  paint(geo, (x, y, z, n, out) => {
    const patch = fbm3(x * 0.3, y * 0.3, z * 0.3 + seed, 3);
    out.copy(ice).lerp(blue, smooth(patch, 0.5, 0.75) * 0.55);
    // Old layers of snowfall, tipped as the berg rolled.
    const layer = y + x * tilt * 1.5 + (patch - 0.5) * 1.5;
    out.lerp(blue, 0.28 * smooth(Math.sin(layer * 2.6), 0.55, 1));
    // One seam of clear refrozen melt.
    out.lerp(deep, 0.75 * (1 - smooth(Math.abs(y * 0.5 - x * lean * 0.55 + 2 + (patch - 0.5) * 4), 0.1, 0.5)));
    out.lerp(snow, smooth(n.y + (patch - 0.5) * 0.5, 0.45, 0.75));
    out.lerp(deep, 0.65 * (1 - smooth(y, 0.2, 2.2))); // wet, dark blue foot
  });
  // A little of its own glow stands in for light passing through the ice.
  const iceMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.5, emissive: '#a9d4ea', emissiveIntensity: 0.2 });
  g.add(new THREE.Mesh(geo, iceMat));

  // Submerged mass, seen as a pale turquoise glow through the water, and surf at the foot.
  const under = ringSheet(w * 1.3, w * 0.85, 0.3, 1, (k) => Math.pow(1 - k, 0.8), { color: '#7fe3ee', opacity: 0.5, lift: 0.15 }, 0.08);
  const surf = ringSheet(w * 0.95, w * 0.62, 0.82, 1.2, (k) => Math.sin(Math.PI * k) * 0.9, { foam: true }, 0.06);
  g.add(under.mesh, surf.mesh);
  const ride = rideWaves([under, surf], g);

  // Brash ice and small floes drifting around it.
  const floeGeo = displace(new THREE.IcosahedronGeometry(1, 3), 0.35, seed, 2);
  paint(floeGeo, (x, y, z, n, out) => out.copy(blue).lerp(snow, smooth(y, -0.3, 0.35)));
  const floes = [];
  for (let i = 0; i < 26; i++) {
    const f = new THREE.Mesh(floeGeo, iceMat);
    const s = i < 8 ? rand(1.5, 3.5) : rand(0.4, 1.3);
    const a = rand(0, Math.PI * 2), d = rand(1.05, 1.9);
    f.scale.set(s * rand(1, 2), s * 0.45, s);
    f.position.set(Math.cos(a) * w * d, 0, Math.sin(a) * w * 0.75 * d);
    f.rotation.y = rand(0, 6);
    f.userData.phase = rand(0, 10);
    g.add(f);
    floes.push(f);
  }
  // Sometimes a few seals hauled out on a floe.
  const seals = new THREE.Group();
  if (Math.random() < 0.5) {
    const f = floes[0];
    f.scale.set(5, 1.1, 3.4);
    f.position.z = Math.abs(f.position.z) + 6;
    const hide = std('#4a4643', { roughness: 0.4 });
    const bodyGeo = new THREE.SphereGeometry(0.42, 14, 10), headGeo = new THREE.SphereGeometry(0.24, 10, 8);
    for (let i = 0; i < 3; i++) {
      const s = new THREE.Group();
      const body = new THREE.Mesh(bodyGeo, hide), head = new THREE.Mesh(headGeo, hide), tail = new THREE.Mesh(headGeo, hide);
      body.scale.set(2.5, 0.85, 1);
      head.position.set(1.05, 0.28, 0); head.scale.set(1.3, 1, 1);
      tail.position.set(-1.15, -0.08, 0); tail.scale.set(1.5, 0.4, 1.3);
      s.add(body, head, tail);
      s.position.set((i - 1) * 2.2, 1.15, rand(-1, 1));
      s.rotation.y = rand(0, 6);
      seals.add(s);
    }
    seals.userData.floe = f;
    g.add(seals);
  }
  return {
    group: g,
    size: w * 1.9,
    bob: 0.35,
    update(t, env, pos) {
      iceMat.emissiveIntensity = 0.2 * (1 - env.night * 0.85);
      ride();
      surf.material.alphaMap.offset.x = t * 0.008;
      for (const f of floes) {
        const s = sampleWater(pos.x + f.position.x, pos.z + f.position.z);
        f.position.y = s.height - pos.y - f.scale.y * 0.2;
        f.rotation.x = Math.sin(t * 0.7 + f.userData.phase) * 0.05;
      }
      if (seals.userData.floe) seals.position.copy(seals.userData.floe.position);
    },
  };
}
