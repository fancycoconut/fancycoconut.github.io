import * as THREE from 'three';
import { sampleWater } from '../waves.js';
import { WaterSheet, canvasTex, displace, pick, rand, std } from './util.js';

// A garbage patch: hundreds of bits of plastic riding the swell in long windrows.

export function garbagePatch() {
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
  const film = new WaterSheet(40, 6, (u, v) => {
    const a = u * Math.PI * 2, x = Math.cos(a) * v, z = Math.sin(a) * v;
    return [x * R * 1.1, z * R * 0.6, 1, x * 0.5 + 0.5, z * 0.5 + 0.5];
  }, { map: scumTex, lift: 0.1 });
  scumTex.dispose(); // the sheet keeps its own copy
  g.add(film.mesh);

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
      film.update(g);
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
