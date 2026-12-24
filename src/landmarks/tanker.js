import * as THREE from 'three';
import { Kit, Walls, lightDots, pick, rand, windowAtlas } from './util.js';
import { createHull, hullMaterial, sail, weather } from './hull.js';

// A laden-ish crude carrier: a long low hull, a deck full of pipes, the cargo manifold and its
// cranes amidships, and the accommodation block, bridge and funnel right aft.

const LIVERIES = [
  { hull: '#1d2126', funnel: '#1c4a86', band: '#f2f2ee' },
  { hull: '#1c3553', funnel: '#c9502a', band: '#f2f2ee' },
  { hull: '#4d1f1d', funnel: '#20242a', band: '#d9a441' },
  { hull: '#24483f', funnel: '#24483f', band: '#e9e4d6' },
];

function atlas() {
  const base = (d, x, y, w, h) => {
    d.fillStyle = '#eceae1'; d.fillRect(x, y, w, h);
    d.fillStyle = 'rgba(60,60,55,0.4)'; d.fillRect(x, y + h - 2, w, 2);
    if (Math.random() < 0.12) { d.fillStyle = 'rgba(130,75,40,0.25)'; d.fillRect(x + rand(4, 26), y + 40, 2, 24); }
  };
  const cabin = (d, n, x, y, w, h) => {
    base(d, x, y, w, h);
    d.fillStyle = '#1f2a34'; d.fillRect(x + 9, y + 18, 14, 22);
    if (Math.random() < 0.5) { n.fillStyle = pick(['#ffe2a8', '#fff0cc', '#ffd080']); n.fillRect(x + 9, y + 18, 14, 22); }
  };
  const plain = (d, n, x, y, w, h) => {
    base(d, x, y, w, h);
    if (Math.random() < 0.15) { d.fillStyle = '#8d9290'; d.fillRect(x + 10, y + 16, 12, 44); }
  };
  const bridge = (d, n, x, y, w, h) => {
    d.fillStyle = '#eceae1'; d.fillRect(x, y, w, h);
    d.fillStyle = '#0f1820'; d.fillRect(x, y + 8, w, 34);
    d.fillStyle = '#d8d8d0'; d.fillRect(x, y + 8, 3, 34);
    n.fillStyle = '#16241f'; n.fillRect(x + 3, y + 8, w - 3, 34);
  };
  return windowAtlas([cabin, cabin, plain, bridge], { cells: 32 });
}

export function tanker() {
  const livery = pick(LIVERIES);
  const name = pick(['PACIFIC DAWN', 'OCEAN TRADER', 'CORAL SPIRIT', 'SEA PIONEER']);
  const hull = createHull({
    L: 330, B: 58, draft: 14, freeboard: 14, sheer: 3.5, rake: 7, entry: [46, 40], bowPower: 2, run: 48, transom: 0.72,
  });
  const model = new THREE.Group();
  const red = '#8e3127', oxide = '#7c3a2c', cream = '#eceae1', steel = '#a3a69d', yellow = '#d9ab2b';

  const plating = hullMaterial(hull, (p) => {
    const { day, X, Y, band, text, mx, my } = p;
    band(hull.yMin, hull.yMax, livery.hull);
    // Sun-faded towards the deck, scuffed and salt-stained lower down.
    const fade = day.createLinearGradient(0, Y(hull.yMax), 0, Y(4));
    fade.addColorStop(0, 'rgba(190,200,205,0.16)'); fade.addColorStop(1, 'rgba(190,200,205,0)');
    day.fillStyle = fade; day.fillRect(0, Y(hull.yMax), 2048, 256);
    band(hull.yMin, 4.4, red);
    weather(p, hull, { seams: 0.1, streaks: 190, rust: '150,78,38', strength: 0.5 });
    for (let i = 0; i < 160; i++) {
      day.fillStyle = `rgba(${pick(['215,215,205', '30,20,18', '165,85,45'])},${rand(0.04, 0.16)})`;
      day.fillRect(X(rand(-165, 160)), Y(rand(0.5, 6)), rand(4, 60), rand(1, 5));
    }
    band(4.3, 4.6, '#e6e3d8');
    // Weed and slime at the waterline.
    band(hull.yMin, 0.8, 'rgba(38,52,30,0.6)');
    text(name, 128, 13, 3.4, '#f0efe8');
    // Draught marks fore, aft and amidships, the load line, tug push points and the anchor.
    for (const x of [148, 0, -148]) for (let y = 1; y < 11; y += 1.4) { day.fillStyle = '#f0efe8'; day.fillRect(X(x), Y(y), 1.4 * mx, 0.6 * my); }
    day.strokeStyle = '#f0efe8'; day.lineWidth = 1.5;
    day.beginPath(); day.ellipse(X(8), Y(8), 2 * mx, 2 * my, 0, 0, 6.3); day.stroke();
    day.fillStyle = '#f0efe8'; day.fillRect(X(4.5), Y(8.2), 7 * mx, 0.4 * my);
    for (const x of [-78, 82]) { day.fillRect(X(x), Y(11), 0.8 * mx, 3 * my); day.fillRect(X(x - 1.6), Y(11), 4 * mx, 0.8 * my); }
    day.fillStyle = '#0d0f11'; day.fillRect(X(140), Y(14), 2.6 * mx, 4 * my);
    day.fillStyle = 'rgba(150,80,40,0.55)'; day.fillRect(X(140.4), Y(10), 1.6 * mx, 7 * my);
  });
  model.add(new THREE.Mesh(hull.geometry, plating));
  model.add(new THREE.Mesh(hull.deck, new THREE.MeshStandardMaterial({ color: oxide, roughness: 0.95, side: THREE.DoubleSide })));

  const kit = new Kit();
  const d = hull.freeboard - 1.1; // the flat main deck
  const rail = (pts, h = 1.2, gap = 6) => {
    for (let i = 0; i < pts.length - 1; i++) {
      const a = pts[i], b = pts[i + 1];
      for (const k of [1, 0.5]) kit.rod([a[0], a[1] + h * k, a[2]], [b[0], b[1] + h * k, b[2]], 0.09, cream, 3);
      const n = Math.max(1, Math.round(Math.hypot(b[0] - a[0], b[2] - a[2]) / gap));
      for (let j = 0; j < n; j++) {
        const u = j / n;
        kit.box(a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u + h / 2, a[2] + (b[2] - a[2]) * u, 0.16, h, 0.16, cream);
      }
    }
  };
  // Railings down both sides, following the hull and climbing with the sheer.
  for (const s of [1, -1]) {
    const pts = [];
    for (let x = -160; x <= 132; x += 14) pts.push([x, hull.deckY(x), s * (hull.half(x, hull.deckY(x)) - 0.5)]);
    rail(pts, 1.3);
  }

  // Cargo lines fore and aft on low trestles, crossing pipes at the manifold.
  for (const [z, r, c] of [[-4.6, 0.75, steel], [-2.4, 0.75, steel], [-0.2, 0.75, '#8d5a3c'], [2, 0.55, steel], [3.6, 0.4, yellow], [-6.6, 0.35, '#7d2f2a']]) {
    kit.rod([-104, d + 2.2, z], [118, d + 2.2, z], r, c, 8);
  }
  for (let x = -100; x < 118; x += 11) {
    kit.box(x, d + 0.9, -1, 0.5, 1.8, 13, oxide);
    // Expansion loops now and then.
    if (Math.round(x) % 3 === 0) for (const z of [-4.6, -2.4]) {
      kit.rod([x, d + 2.2, z], [x, d + 4.4, z], 0.5, steel); kit.rod([x, d + 4.4, z], [x + 4, d + 4.4, z], 0.5, steel); kit.rod([x + 4, d + 4.4, z], [x + 4, d + 2.2, z], 0.5, steel);
    }
  }
  for (let i = 0; i < 6; i++) {
    const x = -7 + i * 2.8;
    kit.rod([x, d + 3.2, -25], [x, d + 3.2, 25], 0.65, steel, 8);
    for (const s of [1, -1]) {
      kit.cyl(x, d + 3.2, s * 25.2, 1, 1, 0.5, '#5c6266', 10, [Math.PI / 2, 0, 0]);
      kit.cyl(x, d + 4.4, s * 20, 0.7, 0.7, 0.2, '#b23a2c', 10); // valve wheel
      kit.box(x, d + 1.5, s * 22, 0.4, 3, 0.4, oxide);
    }
  }
  for (const s of [1, -1]) kit.box(0, d + 0.5, s * 23.5, 22, 1, 6, '#5a4a40'); // drip trays

  // Raised catwalk the length of the deck, with shelters.
  kit.box(6, d + 5, 7, 226, 0.25, 2.2, '#b9bcb2');
  for (let x = -104; x <= 118; x += 9) for (const z of [6, 8]) kit.box(x, d + 2.5, z, 0.3, 5, 0.3, cream);
  rail([[-106, d + 5, 8.1], [119, d + 5, 8.1]], 1.2, 5);
  for (const x of [-60, 52]) { kit.box(x, d + 6.4, 7, 5, 2.6, 3, cream); kit.box(x, d + 6.9, 8.55, 3.4, 0.8, 0.1, '#1f2a34'); }

  // Tank hatches, cleaning domes and pressure vents in rows either side.
  for (let i = 0; i < 13; i++) {
    const x = -96 + i * 17;
    for (const s of [1, -1]) {
      kit.cyl(x, d + 0.8, s * 15, 1.4, 1.6, 1.6, '#93483a', 12);
      kit.cyl(x, d + 1.7, s * 15, 1.6, 1.6, 0.2, steel, 12);
      kit.cyl(x + 7, d + 0.6, s * 21, 0.7, 0.8, 1.2, steel, 8);
      kit.cyl(x + 4, d + 1.8, s * 11, 0.25, 0.25, 3.6, cream, 6);
      kit.cyl(x + 4, d + 3.8, s * 11, 0.55, 0.35, 0.6, '#b23a2c', 8);
    }
  }

  // Hose cranes at the manifold: pedestal, cab, latticed jib resting low, and the hoist wire.
  for (const [x, s] of [[-14, 1], [-14, -1], [15, 1]]) {
    const z = s * 14;
    kit.cyl(x, d + 6, z, 1.3, 1.7, 12, yellow, 12);
    kit.box(x, d + 13, z, 4, 3, 3.4, yellow);
    kit.box(x + 1.6, d + 13.3, z + 1.8, 1.6, 1.6, 0.3, '#1f2a34');
    const tip = [x + 27, d + 20, z];
    for (const [dy, dz] of [[0.9, 0], [-0.7, 0.8], [-0.7, -0.8]]) kit.rod([x + 1, d + 13 + dy, z + dz], tip, 0.24, yellow, 5);
    for (let k = 1; k < 9; k++) {
      const u = k / 9, w = (1 - u) * 0.9;
      const px = x + 1 + 26 * u, py = d + 13 + 7 * u;
      kit.rod([px, py + w, z], [px + 1.4, py - w, z + w], 0.13, yellow, 4);
      kit.rod([px, py + w, z], [px + 1.4, py - w, z - w], 0.13, yellow, 4);
    }
    kit.rod([x - 0.5, d + 18, z], tip, 0.1, '#2a2d30', 4);
    kit.rod([x - 0.5, d + 14, z], [x - 0.5, d + 18, z], 0.35, yellow);
    kit.rod(tip, [tip[0], d + 13, z], 0.09, '#2a2d30', 4);
    kit.box(tip[0], d + 12.6, z, 0.8, 1, 0.8, '#b23a2c');
  }

  // Forecastle: windlasses, breakwater, foremast with its ladder and light platform.
  const f = (x) => hull.deckY(x) - 1.1;
  kit.box(124, f(124) + 1, 0, 0.6, 2.4, 40, oxide);
  for (const s of [1, -1]) {
    kit.cyl(136, f(136) + 1.5, s * 7, 1.6, 1.6, 4.5, '#3f5a4c', 12, [Math.PI / 2, 0, 0]);
    kit.box(133, f(136) + 1, s * 7, 3, 2, 3, '#3f5a4c');
    for (const x of [118, 128, 144]) kit.cyl(x, f(x) + 0.8, s * (hull.half(x, f(x)) - 3), 0.5, 0.5, 1.6, '#23272a', 8);
  }
  const fm = 146, fb = f(fm);
  kit.cyl(fm, fb + 8, 0, 0.45, 0.8, 16, cream);
  for (const s of [1, -1]) kit.rod([fm - 5, fb, s * 3], [fm, fb + 11, 0], 0.28, cream);
  kit.box(fm, fb + 11, 0, 3, 0.3, 4, cream);
  kit.rod([fm, fb + 16, 0], [fm, fb + 20, 0], 0.15, cream);

  // Accommodation block: five decks with galleries, then the bridge spanning the beam.
  const walls = new Walls();
  const tex = atlas();
  const box = (x0, x1, hz, y0, y1, rows, cell = 3) => {
    const path = [[x0, hz], [x1, hz], [x1, -hz], [x0, -hz], [x0, hz]];
    for (let i = 0; i < 4; i++) walls.run([path[i], path[i + 1]], y0, y1, tex.row(rows[i]), { cell, cells: tex.cells, start: i * 7 + Math.round(y0) });
    kit.slab([[x0, hz], [x1, hz], [x1, -hz], [x0, -hz]], y1 - 0.05, y1, cream);
  };
  const ax0 = -136, ax1 = -113, tier = 3.1;
  box(ax0 - 3, ax1 + 2, 25, d, d + tier, [2, 2, 2, 2]);
  let y = d + tier;
  for (let i = 0; i < 5; i++) {
    const hz = i < 1 ? 22 : 19;
    box(ax0, ax1, hz, y, y + tier, [i % 2, 0, (i + 1) % 2, 2]);
    // Gallery round each deck, stairs down the back corner.
    kit.box((ax0 + ax1) / 2 - 1, y, 0, ax1 - ax0 + 4, 0.25, hz * 2 + 4, cream);
    for (const s of [1, -1]) {
      rail([[ax0 - 3, y, s * (hz + 1.9)], [ax1 + 1, y, s * (hz + 1.9)]], 1.1, 4);
      kit.rod([ax0 - 2 + (i % 2) * 8, y, s * (hz + 1.2)], [ax0 + 6 - (i % 2) * 8, y + tier, s * (hz + 1.2)], 0.35, steel, 4);
    }
    y += tier;
  }
  const by = y;
  kit.box(ax1 - 6, by, 0, 13, 0.4, 58, cream);
  for (const s of [1, -1]) {
    rail([[ax1 - 12, by, s * 28.8], [ax1, by, s * 28.8]], 1.3, 3);
    kit.box(ax1 + 0.4, by + 0.7, s * 23, 0.2, 1.4, 12, cream);
    kit.rod([ax1 - 5, by - 5, s * 19], [ax1 - 5, by, s * 27], 0.35, cream); // wing braces
    kit.box(ax1 - 4, by + 1.6, s * 27.5, 3, 3, 2.4, cream);
    kit.box(ax1 - 4, by + 2.1, s * 28.75, 2.4, 1.1, 0.12, '#101a22');
  }
  const wheel = [[ax1 - 13, 17], [ax1 - 1, 17], [ax1 - 1, -17], [ax1 - 13, -17], [ax1 - 13, 17]];
  walls.run(wheel, by + 0.2, by + 3.6, tex.row(3), { cell: 2, cells: tex.cells, lean: 0.5 });
  kit.box(ax1 - 6.4, by + 3.8, 0, 14.5, 0.4, 36, cream);
  rail([[ax1 - 13, by + 4, 17.6], [ax1, by + 4, 17.6], [ax1, by + 4, -17.6]], 1.1, 3);

  // Radar mast and domes on the monkey island.
  const mx = ax1 - 7, my = by + 4;
  for (const [dx, dz] of [[-1.6, -1.6], [-1.6, 1.6], [1.6, 0]]) kit.rod([mx + dx, my, dz], [mx, my + 11, 0], 0.26, cream);
  kit.box(mx + 0.5, my + 5, 0, 3.4, 0.3, 7, cream);
  kit.box(mx, my + 8.5, 0, 1, 0.25, 9, cream);
  kit.rod([mx, my + 11, 0], [mx, my + 15, 0], 0.12, cream);
  for (const [z, r] of [[10, 1.5], [-11, 1.1]]) { kit.cyl(mx - 2, my + 0.8, z, 0.4, 0.6, 1.6, cream); kit.ball(mx - 2, my + 1.6 + r, z, r, '#f8f8f4'); }
  const spin = [[mx + 1.6, my + 5.8, 6.5], [mx, my + 11.3, 4.5]].map(([x, yy, w]) => {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, w), new THREE.MeshStandardMaterial({ color: '#e4e4de' }));
    s.position.set(x, yy, 0);
    model.add(s);
    return s;
  });

  // Engine casing and funnel behind the block.
  box(-156, -140, 12, d, d + 10, [2, 2, 2, 2]);
  const fx = -148, fy = d + 10;
  const oval = (len, wid) => Array.from({ length: 16 }, (_, i) => {
    const a = -(i / 16) * Math.PI * 2;
    return [fx + Math.sign(Math.cos(a)) * Math.pow(Math.abs(Math.cos(a)), 0.6) * len, Math.sign(Math.sin(a)) * Math.pow(Math.abs(Math.sin(a)), 0.6) * wid];
  });
  kit.slab(oval(6, 5), fy, fy + 13, livery.funnel);
  kit.slab(oval(6.1, 5.1), fy + 5.5, fy + 9, livery.band);
  kit.slab(oval(6.1, 5.1), fy + 13, fy + 15, '#15181b');
  for (const [dx, dz] of [[-2.5, -1.5], [-2.5, 1.5], [0.6, 0], [3, 1.4]]) kit.cyl(fx + dx, fy + 16, dz, 0.7, 0.7, 3.4, '#26292c', 10);
  rail([[-156, fy, 11.6], [-140, fy, 11.6]], 1.1, 4);
  for (const s of [1, -1]) for (const x of [-152, -144]) { // engine room ventilators
    kit.cyl(x, fy + 1.4, s * 9, 0.7, 0.7, 2.8, cream, 8);
    kit.cyl(x, fy + 3, s * 9, 1.3, 1.1, 0.9, cream, 10);
  }

  // Free-fall lifeboat nose down on its ramp over the stern.
  for (const s of [1, -1]) {
    kit.rod([-148, d + 12, s * 1.8], [-168, d + 1.5, s * 1.8], 0.35, cream);
    kit.rod([-162, d, s * 1.8], [-162, d + 5, s * 1.8], 0.3, cream);
  }
  const tilt = Math.atan2(10.5, 20);
  kit.put(new THREE.SphereGeometry(1, 16, 12), '#e2591c', -159, d + 8.6, 0, [0, 0, tilt], [6.2, 1.9, 1.9]);
  kit.box(-156.4, d + 11.4, 0, 2.6, 1.2, 1.8, '#e2591c', [0, 0, tilt]);
  // Provision crane by the block, and the ensign staff.
  kit.cyl(-139, d + 8, 19, 0.7, 0.9, 16, yellow);
  kit.rod([-139, d + 15.5, 19], [-154, d + 19, 19], 0.4, yellow);
  kit.rod([-163, d, 0], [-166, d + 8, 0], 0.16, cream);
  model.add(kit.mesh({ roughness: 0.65 }), walls.mesh(tex.material));

  const deckLamps = [];
  for (let x = -100; x <= 118; x += 18) deckLamps.push([x, d + 7, 7]);
  for (let i = 0; i < 6; i++) for (const s of [1, -1]) deckLamps.push([ax0 - 2, d + 5 + i * tier, s * 20]);
  const dots = [
    lightDots(deckLamps, '#ffce86', 1.7),
    lightDots([[ax1, by - 1, 14], [ax1, by - 1, -14], [0, d + 14, 14], [0, d + 14, -14]], '#ffe6b8', 4),
    lightDots([[mx, my + 15, 0], [fm, fb + 20, 0], [-166, d + 8, 0]], '#ffffff', 3),
    lightDots([[ax1 - 3, by + 3.6, 28.5]], '#2aff6a', 3),
    lightDots([[ax1 - 3, by + 3.6, -28.5]], '#ff2a2a', 3),
  ];
  model.add(...dots);
  return sail({
    model, hull, scale: 0.46, speed: 1.9, glow: [tex.material], dots, spin,
    funnel: [fx, fy + 18, 0], reflection: '#33302f', shine: ['#ffb765', 0.03], smoke: '#5c5a58',
  });
}
