import * as THREE from 'three';
import { canvasTex, clamp01, lerp, puffTex, rand, rideWaves, smooth, WaterSheet } from './util.js';

// Everything the ships share: a lofted hull, its painted plating, and how a ship behaves at sea.
// Ships are modelled in real metres, bow towards +x, waterline at y = 0, then scaled down as a whole.

// spec: { L, B, draft, freeboard, sheer, rake, entry: [keel, deck], bowPower, run, transom }
//   sheer     how much the deck rises towards the bow
//   rake      how far the foot of the stem sits behind its top
//   entry     length over which the bow opens to full beam, low down and at deck level (their
//             difference is the flare); bowPower: roundness of the bow, 2 is a blunt tanker
//   run       length over which the stern narrows, to `transom` of the beam at deck level
export function createHull(spec) {
  const { L, B, draft, freeboard, sheer, rake, entry, bowPower, run, transom } = spec;
  const yMin = -draft, yMax = freeboard + sheer;
  const deckY = (x) => freeboard + sheer * Math.pow(clamp01((x - L * 0.18) / (L * 0.32)), 2);
  const stemX = (v) => L / 2 - rake * Math.pow(1 - v, 1.4);
  const sternX = (v) => -L / 2 + L * 0.03 * Math.pow(1 - v, 2);
  const half = (x, y) => {
    const v = clamp01((y + draft) / (deckY(x) + draft));
    const a = clamp01((stemX(v) - x) / lerp(entry[0], entry[1], v * v));
    const s = clamp01((x - sternX(v)) / run);
    const bow = Math.pow(1 - Math.pow(1 - a, 2), 1 / bowPower);
    const stern = lerp(lerp(0.3, transom, smooth(v, 0.15, 0.6)), 1, 1 - (1 - s) * (1 - s));
    const bilge = Math.pow(1 - Math.pow(1 - clamp01(v / 0.3), 2.5), 0.4);
    return (B / 2) * bow * stern * lerp(0.55, 1, bilge);
  };

  const N = 72, M = 14;
  const pos = [], uv = [], idx = [];
  for (const side of [1, -1]) {
    const base = pos.length / 3;
    for (let i = 0; i <= N; i++) for (let j = 0; j <= M; j++) {
      const v = j / M;
      const x = lerp(sternX(v), stemX(v), 0.5 - 0.5 * Math.cos((Math.PI * i) / N));
      const y = lerp(yMin, deckY(x), v);
      pos.push(x, y, side * half(x, y));
      uv.push((x + L / 2) / L, ((y - yMin) / (yMax - yMin)) * 0.498 + (side > 0 ? 0.5 : 0));
    }
    for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
      const a = base + i * (M + 1) + j, b = a + M + 1;
      if (side > 0) idx.push(a, b, a + 1, b, b + 1, a + 1);
      else idx.push(a, a + 1, b, b, a + 1, b + 1);
    }
  }
  // Transom: join the two sides across the stern, with its own vertices for a crisp edge.
  const t0 = pos.length / 3;
  for (let j = 0; j <= M; j++) for (const side of [1, -1]) {
    const k = ((side > 0 ? 0 : (N + 1) * (M + 1)) + j);
    pos.push(pos[k * 3], pos[k * 3 + 1], pos[k * 3 + 2]);
    uv.push(uv[k * 2], uv[k * 2 + 1] - (side < 0 ? 0 : 0.5));
  }
  for (let j = 0; j < M; j++) { const a = t0 + j * 2; idx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geometry.setIndex(idx);
  geometry.computeVertexNormals();

  // The deck, set a little below the top of the plating so that reads as a bulwark.
  const deckPos = [], deckIdx = [];
  for (let i = 0; i <= N; i++) {
    const x = lerp(-L / 2, L / 2, 0.5 - 0.5 * Math.cos((Math.PI * i) / N));
    const y = deckY(x) - 1.1, z = Math.max(0, half(x, deckY(x)) - 0.2);
    deckPos.push(x, y, z, x, y, -z);
    if (i < N) { const a = i * 2; deckIdx.push(a, a + 2, a + 1, a + 1, a + 2, a + 3); }
  }
  const deck = new THREE.BufferGeometry();
  deck.setAttribute('position', new THREE.Float32BufferAttribute(deckPos, 3));
  deck.setIndex(deckIdx);
  deck.computeVertexNormals();
  return { ...spec, geometry, deck, deckY, half, yMin, yMax };
}

// Paint the plating, once per side. draw(p) gets p = { day, night, X, Y, m, text } where X and Y turn
// metres into canvas pixels and text() reads the right way round on both sides.
export function hullMaterial(hull, draw) {
  const W = 2048, H = 512, h2 = H / 2;
  let night;
  const emissiveMap = canvasTex(W, H, (n) => { n.fillStyle = '#000'; n.fillRect(0, 0, W, H); night = n; });
  const map = canvasTex(W, H, (day) => {
    const X = (x) => ((x + hull.L / 2) / hull.L) * W;
    const sy = (h2 * 0.996) / (hull.yMax - hull.yMin);
    for (const top of [0, h2]) {
      const Y = (y) => top + h2 - (y - hull.yMin) * sy;
      for (const c of [day, night]) { c.save(); c.beginPath(); c.rect(0, top, W, h2); c.clip(); }
      const text = (str, x, y, size, color, font = 'bold') => {
        day.save();
        day.translate(X(x), Y(y));
        day.scale((top ? -1 : 1) * (W / hull.L), sy);
        day.fillStyle = color;
        day.font = `${font} ${size}px sans-serif`;
        day.textAlign = 'center'; day.textBaseline = 'middle';
        day.fillText(str, 0, 0);
        day.restore();
      };
      const band = (y0, y1, color) => { day.fillStyle = color; day.fillRect(0, Y(y1), W, Y(y0) - Y(y1)); };
      draw({ day, night, X, Y, W, band, text, mx: W / hull.L, my: sy });
      day.restore(); night.restore();
    }
  });
  return new THREE.MeshStandardMaterial({ map, emissiveMap, emissive: '#ffffff', emissiveIntensity: 0, roughness: 0.5, side: THREE.DoubleSide });
}

// Weathering: faint plate seams, and streaks running down from the deck edge.
export function weather({ day, X, Y, my }, hull, { seams = 0.06, streaks = 60, rust = '120,62,30', strength = 0.25 }) {
  day.fillStyle = `rgba(0,0,0,${seams})`;
  for (let x = -hull.L / 2; x < hull.L / 2; x += 12) day.fillRect(X(x), 0, 1, 512);
  for (let y = 3; y < hull.yMax; y += 3.2) day.fillRect(0, Y(y), 2048, 1);
  for (let i = 0; i < streaks; i++) {
    const x = rand(-hull.L / 2, hull.L / 2), y = rand(0.3, 1) * hull.deckY(x), len = rand(1.5, 9);
    const g = day.createLinearGradient(0, Y(y), 0, Y(y - len));
    g.addColorStop(0, `rgba(${rust},${rand(0.3, 1) * strength})`);
    g.addColorStop(1, `rgba(${rust},0)`);
    day.fillStyle = g;
    day.fillRect(X(x), Y(y), rand(1, 4), len * my);
  }
}

// Foam washing up the plating, the bow wave spreading off the side, the churned wake, and the
// broken reflection the ship throws towards the viewer. The viewer is always on the +z side, a few
// metres above the sea, so only that side is drawn and the foam needs some height to be seen at all.
function seaTraces(hull, scale, dir, reflection) {
  const { L, B } = hull;
  const wl = (x) => hull.half(x, 0.3);
  const bowX = L / 2 - hull.rake * 0.6;
  const at = (x, z, a, u = 0, v = 0, h = 0) => [x * scale * dir, z * scale, a, u, v, h * scale];
  const foam = { foam: true, bias: 1200, lift: 0.1 };
  const wash = new WaterSheet(60, 3, (u, v) => {
    const x = lerp(-L / 2, bowX, u);
    const bow = smooth(u, 0.84, 0.97), stern = 1 - smooth(u, 0, 0.12);
    const width = 3 + 10 * bow + 3 * stern;
    const crest = (1.3 + 3.2 * bow + 0.8 * stern) * (0.75 + 0.25 * Math.sin(x * 0.21) * Math.sin(x * 0.083));
    const a = [0.55, 0.95, 0.6, 0][Math.round(v * 3)] * (0.5 + 0.5 * Math.max(bow, stern));
    return at(x, wl(x) + 0.3 + v * width, a, (x * dir) / 26, v * 0.35, crest * Math.pow(1 - v, 1.5));
  }, foam);
  const bowWave = new WaterSheet(36, 4, (u, v) => {
    const x = bowX - 6 - u * L * 1.15;
    const z = Math.max(B * 0.36 + (bowX - x) * 0.2, x > -L / 2 ? wl(x) + 4 : 0) + (v - 0.5) * (4 + u * 16);
    const ridge = Math.sin(Math.PI * v);
    return at(x, z, ridge * 0.7 * Math.pow(1 - u, 1.3) * smooth(u, 0, 0.08), (x * dir) / 40, v * 0.5, ridge * 2 * (1 - u));
  }, foam);
  const wake = new WaterSheet(36, 6, (u, v) => {
    const x = -L / 2 - 1 - u * L * 1.5;
    const k = v * 2 - 1, edge = 1 - Math.pow(Math.abs(k), 6);
    const a = Math.pow(1 - u, 1.4) * edge * (0.6 + 0.4 * Math.abs(k));
    return at(x, k * B * 0.42 * (1 + u * 1.3), a, (x * dir) / 34, v * 0.9, 2.2 * Math.pow(1 - u, 3) * edge);
  }, foam);
  const mirror = new WaterSheet(28, 8, (u, v) => {
    const x = lerp(-L / 2, L / 2, u);
    const ends = smooth(u, 0, 0.06) * (1 - smooth(u, 0.94, 1));
    return at(x, wl(x) * 0.9 + v * v * L * 0.42, Math.pow(1 - v, 1.6) * ends);
  }, { color: reflection, opacity: 0.45, lift: 0.2, bias: 1200 });
  mirror.mesh.renderOrder = 0.9;
  return { sheets: [mirror, wash, bowWave, wake], mirror };
}

// Ships steam along under their own power, rocking slowly on the swell, with a wake,
// a haze of exhaust, turning radars, and lights that come on at dusk.
//   glow: materials whose windows light up; dots: light points; spin: radar scanners;
//   shine: [colour, strength] of the ship's lights on the water at night
export function sail({ model, hull, scale, speed, glow, dots, spin = [], funnel, reflection, shine, smoke: smokeColor }) {
  const dir = Math.random() < 0.5 ? 1 : -1; // bow points the way it travels
  const group = new THREE.Group();
  const ship = new THREE.Group();
  ship.rotation.y = dir > 0 ? 0 : Math.PI;
  ship.scale.setScalar(scale);
  ship.add(model);
  group.add(ship);
  const { sheets, mirror } = seaTraces(hull, scale, dir, reflection);
  for (const s of sheets) group.add(s.mesh);
  mirror.material.emissive.set(shine[0]);
  const ride = rideWaves(sheets, group);

  const smoke = Array.from({ length: 30 }, (_, i) => {
    const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: puffTex, color: smokeColor, transparent: true, depthWrite: false }));
    s.userData = { age: i / 30, sway: rand(0, 6), turn: rand(0, 6) };
    model.add(s);
    return s;
  });
  const L = hull.L * scale;
  return {
    group,
    size: L / 2 + 8,
    tail: L * 1.5,
    far: 1.6,
    speed: dir * speed,
    update(t, env, pos, dt) {
      const lit = smooth(env.night, 0.05, 0.6);
      for (const m of glow) m.emissiveIntensity = lit * 1.3;
      for (const d of dots) d.material.opacity = lit;
      mirror.material.emissiveIntensity = lit * shine[1];
      model.rotation.x = Math.sin(t * 0.45) * 0.012;
      model.rotation.z = Math.sin(t * 0.32) * 0.005;
      model.position.y = Math.sin(t * 0.4) * 0.5;
      for (const s of spin) s.rotation.y += dt * 2.2;
      ride();
      for (const s of smoke) {
        const u = s.userData;
        u.age = (u.age + dt / 16) % 1;
        // Exhaust trails behind the ship and rises, thinning out.
        s.position.set(funnel[0] - u.age * 90, funnel[1] + 26 * Math.sqrt(u.age), funnel[2] + Math.sin(u.age * 5 + u.sway) * 4 * u.age);
        s.scale.setScalar(7 + u.age * 30);
        s.material.rotation = u.turn;
        s.material.opacity = 0.2 * (1 - u.age) * smooth(u.age, 0, 0.05) * (1 - env.night * 0.6);
      }
    },
  };
}
