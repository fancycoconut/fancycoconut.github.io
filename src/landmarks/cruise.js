import * as THREE from 'three';
import { Kit, Walls, lightDots, pick, rand, windowAtlas } from './util.js';
import { createHull, hullMaterial, sail, weather } from './hull.js';

// A modern cruise ship: eight decks of balconies over a row of lifeboats, a raked front with
// the bridge across it, pools and slides on top, and terraces stepping down to the stern.

const DECK = 2.9;       // floor to floor
const CABIN = 3.4;      // width of one balcony
const HW = 18.6;        // half the width of the superstructure
const PROM = 12.4;      // promenade floor
const CABINS_Y = 19;    // floor of the lowest balcony deck
const DECKS = 8;
const TOP = CABINS_Y + DECKS * DECK;

const LIVERIES = [
  { main: '#17365f', accent: '#d9a441', funnel: '#17365f' },
  { main: '#0f6f7d', accent: '#f2c14e', funnel: '#0f6f7d' },
  { main: '#9c1f2e', accent: '#e9e4da', funnel: '#9c1f2e' },
];
const LAMPS = ['#ffdf9e', '#fff0cc', '#ffcf80', '#ffe8b8', '#d8e6ff'];

// Superstructure plan: straight sides with a rounded front, from the stern forward on +z and back on -z.
function plan(x0, x1, hw, nose) {
  const side = [];
  for (let i = 0; i <= 10; i++) {
    const a = (i / 10) * Math.PI / 2;
    side.push([x1 - nose + Math.sin(a) * nose, hw * Math.pow(Math.cos(a), 0.55)]);
  }
  side[10][1] = 0;
  const front = [...side, ...side.slice(0, -1).reverse().map(([x, z]) => [x, -z])];
  return { front, outline: [[x0, hw], ...front, [x0, -hw]] };
}

function atlas() {
  // Balcony doors: dark glass, curtains drawn to different widths, some lit at night.
  const cabin = (d, n, x, y, w, h) => {
    d.fillStyle = '#c9ced2'; d.fillRect(x, y, w, h);
    d.fillStyle = pick(['#26323d', '#1d2832', '#33414d', '#2b3946']); d.fillRect(x + 3, y + 10, w - 6, h - 14);
    d.fillStyle = `rgba(236,230,215,${rand(0.3, 0.85)})`; d.fillRect(x + 3, y + 10, rand(2, w * 0.45), h - 14);
    d.fillStyle = 'rgba(20,28,38,0.45)'; d.fillRect(x, y, w, 9); // shade of the deck above
    if (Math.random() < 0.55) {
      n.globalAlpha = rand(0.35, 1);
      n.fillStyle = pick(LAMPS); n.fillRect(x + 3, y + 10, w - 6, h - 14);
      n.globalAlpha = 1;
    }
  };
  const ribbon = (d, n, x, y, w, h) => {
    d.fillStyle = '#f1f2f1'; d.fillRect(x, y, w, h);
    d.fillStyle = '#22303c'; d.fillRect(x + 4, y + 20, w - 8, 24);
    d.fillStyle = 'rgba(60,70,80,0.35)'; d.fillRect(x, y + h - 3, w, 3);
    if (Math.random() < 0.4) { n.fillStyle = pick(LAMPS); n.fillRect(x + 4, y + 20, w - 8, 24); }
  };
  const glass = (d, n, x, y, w, h) => {
    d.fillStyle = '#1b2a36'; d.fillRect(x, y, w, h);
    d.fillStyle = 'rgba(130,165,190,0.25)'; d.fillRect(x, y, w, h * 0.4);
    d.fillStyle = '#dfe4e6'; d.fillRect(x, y, 2, h); d.fillRect(x, y, w, 7); d.fillRect(x, y + h - 9, w, 9);
    n.fillStyle = '#e8b96a'; n.globalAlpha = 0.6; n.fillRect(x + 2, y + 7, w - 2, h - 16); n.globalAlpha = 1;
  };
  const promenade = (d, n, x, y, w, h, i) => {
    d.fillStyle = '#aab2b8'; d.fillRect(x, y, w, h);
    d.fillStyle = '#26333e'; d.fillRect(x + 3, y + 30, w - 6, 20);
    if (i % 8 === 0) d.fillRect(x + 6, y + 26, w - 12, 38);
    d.fillStyle = 'rgba(15,22,32,0.45)'; d.fillRect(x, y, w, 20);
    n.fillStyle = '#8a6a3a'; n.fillRect(x, y, w, h);
    n.fillStyle = '#ffd890'; n.fillRect(x + 3, y + 30, w - 6, 20);
  };
  const bridge = (d, n, x, y, w, h) => {
    d.fillStyle = '#f1f2f1'; d.fillRect(x, y, w, h);
    d.fillStyle = '#101a23'; d.fillRect(x, y + 12, w, 32);
    d.fillStyle = '#d6dadc'; d.fillRect(x, y + 12, 2, 32);
    n.fillStyle = '#1c2a26'; n.fillRect(x + 2, y + 12, w - 2, 32); // bridges stay dark at night
  };
  // Several rows of cabins so the decks don't repeat.
  return windowAtlas([cabin, cabin, cabin, cabin, ribbon, glass, promenade, bridge]);
}
const ROW = { cabin: 0, ribbon: 4, glass: 5, promenade: 6, bridge: 7 };

export function cruiseShip() {
  const livery = pick(LIVERIES);
  const name = pick(['OCEAN REVERIE', 'AZURE HORIZON', 'SOUTHERN LIGHT', 'CORAL EMPRESS']);
  const hull = createHull({
    L: 300, B: 37.6, draft: 9, freeboard: 13, sheer: 6, rake: 20, entry: [95, 62], bowPower: 1.35, run: 26, transom: 0.93,
  });
  const model = new THREE.Group();
  const white = '#f4f5f3', teak = '#b48a5c', shade = '#c4cacf';

  const plating = hullMaterial(hull, (p) => {
    const { day, night, X, Y, band, text, mx, my } = p;
    band(hull.yMin, hull.yMax, white);
    weather(p, hull, { seams: 0.035, streaks: 45, strength: 0.13 });
    band(hull.yMin, 0.7, '#7a2a24');
    band(0.7, 1.5, '#10161e');
    // A swoosh along the waterline that climbs to the bow.
    for (const [lift, color] of [[1.1, livery.accent], [0, livery.main]]) {
      day.fillStyle = color;
      day.beginPath(); day.moveTo(X(-150), Y(1.5));
      day.lineTo(X(-150), Y(4.2 + lift * 0.6));
      day.bezierCurveTo(X(-40), Y(1.8 + lift * 0.6), X(60), Y(2.5 + lift), X(150), Y(19 + lift * 2));
      day.lineTo(X(150), Y(1.5)); day.fill();
    }
    // Portholes low down, square windows above, and the outlines of the loading doors.
    for (let x = -132; x < 90; x += 4) {
      day.fillStyle = '#25313c';
      day.beginPath(); day.ellipse(X(x), Y(6.6), 0.62 * mx, 0.62 * my, 0, 0, 6.3); day.fill();
      day.fillRect(X(x - 0.9), Y(10.6), 1.8 * mx, 1.5 * my);
      for (const y of [6.6, 9.9]) if (Math.random() < 0.45) {
        night.fillStyle = pick(LAMPS);
        night.fillRect(X(x - 0.7), Y(y + 0.6), 1.4 * mx, 1.2 * my);
      }
    }
    day.strokeStyle = 'rgba(70,80,90,0.5)'; day.lineWidth = 1;
    for (const x of [-96, -34, 30, 72]) day.strokeRect(X(x), Y(5.4), 7 * mx, 3.4 * my);
    text(name, 113, 9.6, 3.8, '#f6f5ef');
    day.fillStyle = '#2a333c'; day.fillRect(X(135), Y(13.5), 3 * mx, 3 * my); // anchor pocket
  });
  model.add(new THREE.Mesh(hull.geometry, plating));
  model.add(new THREE.Mesh(hull.deck, new THREE.MeshStandardMaterial({ color: teak, roughness: 0.9, side: THREE.DoubleSide })));

  const kit = new Kit();
  const walls = new Walls();
  const tex = atlas();
  const cells = tex.cells;
  const run = (path, y0, y1, row, cell, extra) => walls.run(path, y0, y1, tex.row(row), { cell, cells, ...extra });
  const back = (path) => path.slice().reverse().map(([x, z]) => [x, -z]);

  // Promenade deck: a shaded gallery with the lifeboats hanging in it.
  const promFwd = 84, promAft = -122;
  run([[promAft, HW - 4], [promFwd, HW - 4]], PROM, CABINS_Y, ROW.promenade, 4);
  run([[promFwd, -HW + 4], [promAft, -HW + 4]], PROM, CABINS_Y, ROW.promenade, 4);
  kit.box((promFwd + promAft) / 2, PROM, 0, promFwd - promAft, 0.4, HW * 2, shade);
  const block = plan(promFwd, 113, HW, 24);
  run(block.front, PROM - 1, PROM + 3.2, ROW.ribbon, 4);
  run(block.front, PROM + 3.2, CABINS_Y, ROW.ribbon, 4, { start: 9 });
  kit.box(promFwd, (PROM + CABINS_Y) / 2, 0, 0.6, CABINS_Y - PROM, HW * 2, white);
  kit.box(-131, (PROM + CABINS_Y) / 2, 0, 18, CABINS_Y - PROM, HW * 2 - 1, white);
  for (const s of [1, -1]) {
    for (let x = promAft + 8; x < promFwd; x += 17) kit.box(x - 8.2, (PROM + CABINS_Y) / 2, s * (HW - 0.4), 0.8, CABINS_Y - PROM, 0.8, white);
    for (let i = 0; i < 12; i++) {
      // Enclosed lifeboat: white hull, orange canopy, dark windows, hung from two davits.
      const x = promAft + 9 + i * 17, z = s * (HW - 0.9);
      kit.ball(x, 15.1, z, 1, '#e9ebe8', [6, 1.5, 2]);
      kit.ball(x, 15.9, z, 1, '#e2641c', [5.7, 1.5, 1.85]);
      kit.box(x, 16.4, z + s * 1.2, 7, 0.5, 0.9, '#1f2a33');
      for (const dx of [-4.6, 4.6]) kit.box(x + dx, 17.7, z - s * 0.6, 0.5, 2.6, 2.4, shade);
    }
  }

  // Balcony decks, terraced at the stern and stepping back at the front.
  const aft = [-141, -141, -138, -133, -128, -121, -114, -107];
  const aftLights = [];
  for (let i = 0; i < DECKS; i++) {
    const y = CABINS_Y + i * DECK;
    const x0 = aft[i], x1 = 112 - i * 3.4, nose = 22;
    const shape = plan(x0, x1, HW, nose);
    const xs = x1 - nose; // where the curved front begins
    kit.slab(shape.outline, y - 0.2, y + 0.25, white, teak);
    run(shape.front, y, y + DECK, ROW.ribbon, 4, { start: i * 7 });
    const wall = [[x0 + 2, HW - 2], [xs, HW - 2]];
    run(wall, y + 0.2, y + DECK, ROW.cabin + (i % 4), CABIN, { start: i * 11 });
    run(back(wall), y + 0.2, y + DECK, ROW.cabin + ((i + 2) % 4), CABIN, { start: i * 5 });
    run([[x0 + 2, -HW + 2], [x0 + 2, HW - 2]], y + 0.2, y + DECK, ROW.glass, 4);
    for (const s of [1, -1]) {
      for (let x = xs; x > x0 + 2; x -= CABIN) kit.box(x, y + DECK / 2, s * (HW - 1), 0.22, DECK, 2, white);
      // Glass balustrade under a white handrail.
      kit.box((x0 + xs) / 2, y + 0.75, s * (HW - 0.05), xs - x0, 1, 0.08, '#8fa7b5');
      kit.box((x0 + xs) / 2, y + 1.3, s * HW, xs - x0, 0.14, 0.2, white);
      // Solid white towers break up the long side.
      for (const tx of [-62, 26]) kit.box(tx, y + DECK / 2, s * (HW - 0.9), 7, DECK, 2.3, white);
    }
    kit.box(x0, y + 0.9, 0, 0.1, 1.1, HW * 2, '#8fa7b5');
    for (let z = -15; z <= 15; z += 7.5) aftLights.push([x0 + 1, y + 2.4, z]);
  }
  for (const s of [1, -1]) for (const tx of [-62, 26]) {
    const strip = [[tx - 1.6, s * (HW + 0.8)], [tx + 1.6, s * (HW + 0.8)]];
    run(s > 0 ? strip : strip.reverse(), CABINS_Y + 1, TOP - 1, ROW.glass, 3.2);
  }

  // Bridge across the front, with wings reaching out past the sides.
  const by = CABINS_Y + 5 * DECK, bx = 112 - 5 * 3.4;
  const bridge = [[bx - 14, HW + 4.5], [bx - 8, HW + 4.5], [bx - 1, HW - 3], [bx + 2.5, 7], [bx + 2.5, -7], [bx - 1, -HW + 3], [bx - 8, -HW - 4.5], [bx - 14, -HW - 4.5]];
  kit.slab(bridge, by - 0.4, by + 0.1, white);
  run(bridge, by + 0.1, by + 3.3, ROW.bridge, 2.5, { lean: 0.8 });
  kit.slab(bridge.map(([x, z]) => [x + 1, z]), by + 3.3, by + 3.8, white);

  // Lido deck: a glass-walled lounge forward, pools in the open middle, a buffet aft.
  kit.slab(plan(-105, 88, HW + 0.4, 22).outline, TOP - 0.1, TOP + 0.4, white, '#a9805a');
  const lounge = (x0, x1, hw, nose, y, h, row = ROW.glass) => {
    const p = plan(x0, x1, hw, nose);
    run(p.outline, y, y + h, row, 4);
    run([[x0, -hw], [x0, hw]], y, y + h, row, 4);
    kit.slab(p.outline.map(([x, z]) => [x, z * 1.03]), y + h, y + h + 0.5, white);
  };
  const t = TOP + 0.4;
  lounge(38, 84, HW - 2, 18, t, 3.6);
  lounge(44, 74, HW - 6, 12, t + 4.1, 3.2);
  lounge(-101, -50, HW - 2.5, 5, t, 3.6);
  lounge(-96, -62, HW - 6, 4, t + 4.1, 3, ROW.ribbon);
  for (const s of [1, -1]) {
    kit.box(-6, t + 1.2, s * (HW - 0.3), 88, 2.2, 0.12, '#9fb9c6');
    for (let x = -50; x <= 38; x += 5.5) kit.box(x, t + 1.3, s * (HW - 0.3), 0.25, 2.6, 0.25, white);
    kit.box(-6, t + 2.6, s * (HW - 0.3), 88, 0.2, 0.3, white);
    for (let i = 0; i < 26; i++) {
      kit.box(-44 + i * 3.1, t + 0.5, s * rand(11, 15), 1.8, 0.4, 0.7, pick(['#2f7fb5', '#f4f1e6', '#e8c04a']));
      if (i % 3 === 0) {
        kit.cyl(-44 + i * 3.1, t + 1.3, s * 12.5, 0.08, 0.08, 2.6, white, 4);
        kit.cyl(-44 + i * 3.1, t + 2.8, s * 12.5, 0.1, 1.7, 0.8, pick([livery.main, '#f4f1e6', livery.accent]), 8);
      }
    }
  }
  for (const px of [-26, 14]) {
    kit.box(px, t + 0.5, 0, 17, 1, 11, '#e6e2d6');
    kit.box(px, t + 1.02, 0, 15, 0.1, 9, '#2fb6d6');
  }
  // Big screen over the pool.
  kit.box(36, t + 7.5, 0, 0.8, 7, 14, '#2a3138');
  // Slide tower with two flumes.
  kit.cyl(-44, t + 6, 2, 0.6, 0.6, 12, white);
  kit.cyl(-44, t + 12, 2, 2.4, 2.4, 0.5, white, 12);
  for (let i = 0; i < 8; i++) kit.box(-44 + Math.cos(i) * 1.6, t + 1 + i * 1.4, 2 + Math.sin(i) * 1.6, 2, 0.2, 1, shade, [0, -i, 0]);
  for (const [color, turn, r] of [['#e8443a', 1, 6], ['#f0b429', -1, 4.4]]) {
    const pts = [];
    for (let i = 0; i <= 14; i++) {
      const a = turn * (i / 14) * Math.PI * 3.4;
      pts.push(new THREE.Vector3(-38 + Math.cos(a + Math.PI) * r + i * 0.3, t + 12 - i * 0.78, 2 + Math.sin(a) * r * 1.3));
    }
    kit.put(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 70, 0.75, 7), color, 0, 0, 0);
  }

  // Funnel: a raked, streamlined casing with exhaust pipes and swept fins.
  const fx = -78, fy = t + 7.5;
  const casing = (y0, y1, grow, color) => {
    const h = 17;
    const ring = (y) => {
      const k = (y - fy) / h, len = (11 - k * 3) * grow, wid = (5.4 - k * 1.2) * grow;
      return Array.from({ length: 20 }, (_, i) => {
        const a = -(i / 20) * Math.PI * 2;
        return [fx - k * 7 + Math.cos(a) * len * (Math.cos(a) < 0 ? 0.8 : 1), y, Math.sin(a) * wid];
      });
    };
    const lo = ring(y0), hi = ring(y1);
    const top = [fx - ((y1 - fy) / h) * 7, y1, 0];
    for (let i = 0; i < 20; i++) {
      const j = (i + 1) % 20;
      kit.quad(lo[i], lo[j], hi[j], hi[i], color);
      kit.tri(top, hi[i], hi[j], color);
    }
  };
  casing(fy, fy + 4, 1, white);
  casing(fy + 4, fy + 14, 1, livery.funnel);
  casing(fy + 8, fy + 9.2, 1.02, livery.accent);
  casing(fy + 14, fy + 16.5, 1.01, '#14181c');
  for (const [dx, dz] of [[-3, -1.6], [-3, 1.6], [0, -1.6], [0, 1.6], [3, 0]]) kit.cyl(fx - 7 + dx, fy + 17.6, dz, 0.75, 0.75, 3.2, '#2b2f33', 10, [0, 0, 0.35]);
  for (const s of [1, -1]) kit.box(fx - 5.5, fy + 12, s * 6.2, 11, 0.5, 5, white, [s * 0.35, 0, 0.12]);

  // Radar mast, satellite domes, jackstaffs.
  const mx = 62, my = t + 7.9;
  for (const [dx, dz] of [[-2, -1.8], [-2, 1.8], [2, 0]]) kit.rod([mx + dx, my, dz], [mx - 3 + dx * 0.25, my + 14, dz * 0.25], 0.3, white);
  for (const h of [4, 8, 11.5]) kit.box(mx - 1 - h * 0.17, my + h, 0, 4 - h * 0.15, 0.3, 9 - h * 0.45, white);
  kit.rod([mx - 3, my + 14, 0], [mx - 3.6, my + 19, 0], 0.14, white);
  for (const [x, z, r] of [[52, 7, 2.1], [52, -7, 2.1], [70, 6, 1.4], [70, -6, 1.4], [-90, 6, 2.1], [-90, -6, 2.1]]) {
    const base = x < 0 ? t + 7.6 : t + 7.8;
    kit.cyl(x, base + 0.5, z, 0.6, 0.9, 1.2, white);
    kit.ball(x, base + 1 + r * 0.8, z, r, '#fbfcfb');
  }
  kit.rod([146, hull.deckY(146) - 1, 0], [147, hull.deckY(146) + 7, 0], 0.18, white);
  kit.rod([-146, 12, 0], [-149, 20, 0], 0.18, white);
  // Winches and breakwater on the foredeck.
  kit.box(118, hull.deckY(118) - 0.2, 0, 0.5, 2, 20, white);
  for (const z of [-4, 4]) kit.cyl(128, hull.deckY(128) - 0.2, z, 1.1, 1.1, 2.6, '#39434c', 10, [Math.PI / 2, 0, 0]);
  model.add(kit.mesh({ roughness: 0.42 }), walls.mesh(tex.material));

  const spin = [[mx + 0.6, my + 5, 7], [mx - 1.2, my + 9, 5]].map(([x, y, w]) => {
    const s = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.6, w), new THREE.MeshStandardMaterial({ color: '#dfe3e5' }));
    s.position.set(x, y, 0);
    model.add(s);
    return s;
  });

  // Strings of lights from the mast to bow and stern, lit galleries, and the navigation lights.
  const mast = new THREE.Vector3(mx - 3.6, my + 19, 0);
  const strings = [];
  for (const [end, n] of [[new THREE.Vector3(147, 25, 0), 34], [new THREE.Vector3(fx - 6, fy + 17, 0), 46], [new THREE.Vector3(-149, 20, 0), 70]]) {
    const from = end.x < -100 ? new THREE.Vector3(fx - 6, fy + 17, 0) : mast;
    for (let k = 0; k <= n; k++) {
      const v = from.clone().lerp(end, k / n);
      v.y -= Math.sin((k / n) * Math.PI) * 5;
      strings.push(v);
    }
  }
  const gallery = [...aftLights];
  for (let x = promAft; x < promFwd; x += 8.5) gallery.push([x, 18, HW], [x, 18, -HW]);
  for (let x = -48; x < 38; x += 6) gallery.push([x, t + 3, HW], [x, t + 3, -HW]);
  const dots = [
    lightDots(strings, '#fff0c4', 1.1),
    lightDots(gallery, '#ffd592', 1.3),
    lightDots([[-26, t + 2, 0], [14, t + 2, 0], [-20, t + 2, 4], [8, t + 2, -4]], '#4fd8ff', 7),
    lightDots([mast, [mx - 1, my + 13, 0]], '#ffffff', 3),
    lightDots([[bx - 10, by + 4.4, HW + 4.5]], '#2aff6a', 3),
    lightDots([[bx - 10, by + 4.4, -HW - 4.5]], '#ff2a2a', 3),
  ];
  model.add(...dots);
  return sail({
    model, hull, scale: 0.44, speed: 2.6, glow: [plating, tex.material], dots, spin,
    funnel: [fx - 8, fy + 19, 0], reflection: '#8b99a6', shine: ['#ffb765', 0.3], smoke: '#77797c',
  });
}
