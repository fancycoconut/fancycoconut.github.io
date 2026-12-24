import * as THREE from 'three';
import { Kit, canvasTex, clamp01, lerp, lightDots, pick, rand, smooth } from './util.js';

// An airliner passing overhead, trailing contrails when the sky is clear enough.
// Nose towards +x, in metres, roughly an A320.

const R = 2.05;
const NOSE = 19, TAIL = -19;

const LIVERIES = [
  { main: '#17365f', accent: '#d9a441', name: 'PACIFICA' },
  { main: '#b3262e', accent: '#e8e6e0', name: 'REDWING' },
  { main: '#0f6f6a', accent: '#f2a93b', name: 'LAGOON AIR' },
];

// Fuselage radius and centre height along x: rounded nose, long tail sweeping up.
function section(x) {
  const n = clamp01((NOSE - x) / 6), t = clamp01((x - TAIL) / 13);
  const r = R * Math.pow(1 - Math.pow(1 - n, 2.2), 0.62) * lerp(0.1, 1, Math.pow(1 - Math.pow(1 - t, 2), 0.8));
  return { r, y: -0.55 * Math.pow(1 - n, 2) + (R * 0.72) * Math.pow(1 - t, 1.8) };
}

function fuselage(livery) {
  const N = 56, M = 28, pos = [], uv = [], idx = [];
  for (let i = 0; i <= N; i++) {
    const x = lerp(TAIL, NOSE, 0.5 - 0.5 * Math.cos((Math.PI * i) / N));
    const { r, y } = section(x);
    for (let j = 0; j <= M; j++) {
      const a = (j / M) * Math.PI * 2; // from the belly, up the +z side, over and down the other
      pos.push(x, y - Math.cos(a) * r, Math.sin(a) * r);
      uv.push((x - TAIL) / (NOSE - TAIL), j / M);
    }
  }
  for (let i = 0; i < N; i++) for (let j = 0; j < M; j++) {
    const a = i * (M + 1) + j, b = a + M + 1;
    idx.push(a, b, a + 1, b, b + 1, a + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();

  const W = 2048, H = 512;
  let night;
  const X = (x) => ((x - TAIL) / (NOSE - TAIL)) * W;
  const emissiveMap = canvasTex(W, H, (n) => { n.fillStyle = '#000'; n.fillRect(0, 0, W, H); night = n; });
  const map = canvasTex(W, H, (c) => {
    c.fillStyle = '#f5f6f6'; c.fillRect(0, 0, W, H);
    // v = 0 (canvas bottom) and v = 1 are the belly.
    for (const [y, h] of [[0, H * 0.13], [H * 0.87, H * 0.13]]) { c.fillStyle = '#b4bcc4'; c.fillRect(0, y, W, h); }
    // Tail colour sweeping down over the rear body.
    for (const [shift, color] of [[60, livery.accent], [0, livery.main]]) {
      c.fillStyle = color;
      c.beginPath(); c.moveTo(0, 0); c.lineTo(X(-15.5) + shift, 0);
      c.quadraticCurveTo(X(-9) + shift, H / 2, X(-15.5) + shift, H); c.lineTo(0, H); c.fill();
    }
    c.fillStyle = 'rgba(60,70,80,0.16)';
    for (let x = TAIL; x < NOSE; x += 3.2) c.fillRect(X(x), 0, 1, H);
    for (const side of [0, 1]) {
      const Y = (v) => (side ? v : 1 - v) * H; // side 0 is +z
      for (let x = -12.5; x < 13.4; x += 0.62) {
        c.fillStyle = '#27323c'; c.beginPath(); c.ellipse(X(x), Y(0.292), 6.5, 8, 0, 0, 6.3); c.fill();
        if (Math.random() < 0.7) { night.fillStyle = '#ffe6b4'; night.beginPath(); night.ellipse(X(x), Y(0.292), 5.5, 7, 0, 0, 6.3); night.fill(); }
      }
      c.strokeStyle = 'rgba(50,60,70,0.7)'; c.lineWidth = 2;
      for (const x of [-13.8, 13.8]) c.strokeRect(X(x) - 20, Y(0.27) - 32, 40, 64);
      c.save();
      c.translate(X(7), Y(0.355));
      if (side) c.rotate(Math.PI); // the far side is wrapped upside down
      c.fillStyle = livery.main; c.font = 'bold 54px sans-serif'; c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(livery.name, 0, 0);
      c.restore();
      // Cockpit glass.
      c.fillStyle = '#141c24';
      c.beginPath(); c.moveTo(X(16.1), Y(0.33)); c.lineTo(X(17.5), Y(0.345)); c.lineTo(X(17.1), Y(0.44)); c.lineTo(X(16.3), Y(0.42)); c.fill();
    }
  });
  return new THREE.Mesh(g, new THREE.MeshStandardMaterial({ map, emissiveMap, emissive: '#ffffff', emissiveIntensity: 0, roughness: 0.28, metalness: 0.1 }));
}

// A tapered wing or fin between two aerofoil sections: { p: leading edge point, c: chord, t: thickness }.
// up: which way the thickness goes.
function foil(kit, root, tip, up, color) {
  const profile = [[0, 0], [0.04, 0.55], [0.2, 1], [0.45, 0.9], [0.75, 0.42], [1, 0]];
  const ring = ({ p, c, t }) => [
    ...profile.map(([u, h]) => new THREE.Vector3(...p).add(new THREE.Vector3(-u * c, 0, 0)).addScaledVector(up, h * t)),
    ...profile.slice(1, -1).reverse().map(([u, h]) => new THREE.Vector3(...p).add(new THREE.Vector3(-u * c, 0, 0)).addScaledVector(up, -h * t * 0.55)),
  ];
  const a = ring(root), b = ring(tip), n = a.length;
  // Wind the faces outward whichever way this foil points.
  const span = new THREE.Vector3(...tip.p).sub(new THREE.Vector3(...root.p));
  const flip = new THREE.Vector3(-1, 0, 0).cross(span).dot(up) < 0;
  const quad = (p, q, r, s) => (flip ? kit.quad(s, r, q, p, color) : kit.quad(p, q, r, s, color));
  for (let i = 0; i < n; i++) {
    const j = (i + 1) % n;
    quad(a[i].toArray(), a[j].toArray(), b[j].toArray(), b[i].toArray());
  }
  for (let i = 1; i < n - 1; i++) {
    const cap = [b[0].toArray(), b[i].toArray(), b[i + 1].toArray()];
    kit.tri(...(flip ? cap.reverse() : cap), color);
  }
}

// Streaky vapour, denser along the middle; white on black, used as an alphaMap.
const vapour = () => canvasTex(512, 64, (x, w, h) => {
  x.fillStyle = '#000'; x.fillRect(0, 0, w, h);
  for (let i = 0; i < 260; i++) {
    const r = rand(5, 15), cx = Math.random() * w, cy = h / 2 + (rand(-1, 1) + rand(-1, 1)) * h * 0.13;
    for (const ox of [-w, 0, w]) {
      const g = x.createRadialGradient(cx + ox, cy, 0, cx + ox, cy, r);
      g.addColorStop(0, 'rgba(255,255,255,0.32)'); g.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = g; x.fillRect(cx + ox - r, cy - r, r * 2, r * 2);
    }
  }
}, true);

const TRAIL = 300;
function contrail(alphaMap, y, z) {
  const N = 40, pos = [], col = [], uv = [], idx = [];
  // Two crossed ribbons so it has body from any angle.
  for (const plane of [0, 1]) {
    const base = pos.length / 3;
    for (let i = 0; i <= N; i++) {
      const u = i / N, w = 0.8 + 4.2 * Math.pow(u, 0.7);
      const a = smooth(u, 0.015, 0.06) * Math.pow(1 - u, 1.2);
      for (const s of [-1, 1]) {
        pos.push(-u * TRAIL, y + (plane ? 0 : s * w), z + (plane ? s * w : 0));
        col.push(1, 1, 1, a); uv.push(u * 9, s * 0.5 + 0.5);
      }
      if (i < N) { const k = base + i * 2; idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3); }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 4));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return new THREE.Mesh(g, new THREE.MeshBasicMaterial({ alphaMap, vertexColors: true, transparent: true, depthWrite: false, side: THREE.DoubleSide }));
}

export function plane() {
  const livery = pick(LIVERIES);
  const model = new THREE.Group();
  const kit = new Kit();
  const grey = '#c3cad0', up = new THREE.Vector3(0, 1, 0), side = new THREE.Vector3(0, 0, 1);
  const body = fuselage(livery);

  kit.ball(0.5, -1.55, 0, 1, '#b4bcc4', [6, 0.95, 1.9]); // wing box fairing
  for (const s of [1, -1]) {
    // Wing in two parts with the kink at the engine, dihedral, and a winglet in the airline's colour.
    const kink = { p: [1.7, -0.75, s * 6.2], c: 4.3, t: 0.3 };
    const tip = { p: [-4.6, 0.35, s * 17], c: 1.6, t: 0.11 };
    foil(kit, { p: [5.2, -1.35, s * 1.2], c: 7.6, t: 0.55 }, kink, up, grey);
    foil(kit, kink, tip, up, grey);
    foil(kit, { p: [-4.6, 0.35, s * 17], c: 1.6, t: 0.08 }, { p: [-5.7, 2, s * 17.4], c: 0.7, t: 0.05 }, side, livery.main);
    for (const z of [4, 8.5, 12]) kit.ball(lerp(-2.6, -5.2, (z - 4) / 8), lerp(-1.25, -0.3, (z - 4) / 8), s * z, 1, grey, [1.5, 0.2, 0.18]); // flap fairings
    // Engine: nacelle, dark intake, bright lip, exhaust cone, pylon.
    const ez = s * 5.8, ey = -2.25;
    const nacelle = new THREE.LatheGeometry([[0.9, 2.1], [1.12, 1.95], [1.2, 1.2], [1.16, -0.2], [0.86, -1.9], [0.8, -1.9]].map(([r, y]) => new THREE.Vector2(r, y)).reverse(), 22);
    kit.put(nacelle, livery.main, 3.4, ey, ez, [0, 0, -Math.PI / 2]);
    kit.put(new THREE.TorusGeometry(1.01, 0.12, 8, 24), '#e4e8ea', 5.45, ey, ez, [0, Math.PI / 2, 0]);
    kit.cyl(4.9, ey, ez, 0.95, 0.95, 0.1, '#15191d', 20, [0, 0, -Math.PI / 2]);
    kit.put(new THREE.ConeGeometry(0.3, 0.7, 12), '#8b9298', 5.2, ey, ez, [0, 0, -Math.PI / 2]);
    kit.put(new THREE.ConeGeometry(0.62, 2.2, 14), '#5d6469', 1, ey, ez, [0, 0, Math.PI / 2]);
    kit.cyl(1.7, ey, ez, 0.86, 0.86, 0.1, '#20262b', 20, [0, 0, -Math.PI / 2]);
    kit.box(2.3, ey + 1.15, ez, 3.6, 0.7, 0.28, grey);
    // Tailplane.
    foil(kit, { p: [-13.6, 0.95, s * 0.6], c: 3.7, t: 0.22 }, { p: [-17.2, 1.55, s * 6.3], c: 1.4, t: 0.08 }, up, grey);
  }
  foil(kit, { p: [-11.4, 1.6, 0], c: 5.8, t: 0.28 }, { p: [-17, 7.9, 0], c: 2.2, t: 0.1 }, side, livery.main);
  foil(kit, { p: [-14.2, 4.7, 0], c: 4.05, t: 0.21 }, { p: [-15.2, 5.85, 0], c: 3.5, t: 0.18 }, side, livery.accent);
  model.add(body, kit.mesh({ roughness: 0.32, metalness: 0.15 }));

  const port = lightDots([[-4.7, 0.5, -17.3]], '#ff2a2a', 2.6);
  const starboard = lightDots([[-4.7, 0.5, 17.3]], '#2aff6a', 2.6);
  const strobe = lightDots([[-5.6, 0.4, -17.3], [-5.6, 0.4, 17.3], [-19.2, 1.4, 0]], '#ffffff', 6);
  const beacon = lightDots([[0, -2.7, 0], [0, 2.2, 0]], '#ff3a2a', 4);
  const landing = lightDots([[4.6, -1, 2.2], [4.6, -1, -2.2]], '#fff6dc', 5);
  model.add(port, starboard, strobe, beacon, landing);

  const streaks = vapour();
  streaks.colorSpace = THREE.NoColorSpace; // opacity, not colour
  const trails = [1, -1].map((s) => contrail(streaks, -2.1, s * 5.8));
  model.add(...trails);

  const dir = Math.random() < 0.5 ? 1 : -1;
  const scale = 1.35;
  const yaw = rand(-0.16, 0.16);
  const group = new THREE.Group();
  const heading = new THREE.Group();
  heading.rotation.y = dir > 0 ? yaw : Math.PI + yaw;
  heading.scale.setScalar(scale);
  heading.add(model);
  group.add(heading);
  let shown = null;
  const speed = 24;
  return {
    group,
    size: 32,
    tail: TRAIL * scale,
    distance: [230, 290],
    speed: dir * speed,
    ownSpeed: true,
    altitude: rand(36, 44),
    update(t, env, pos, dt) {
      pos.z -= Math.tan(yaw) * dir * speed * dt; // it flies where it points
      model.rotation.x = Math.sin(t * 0.3) * 0.03;
      model.rotation.z = 0.02 + Math.sin(t * 0.23) * 0.008;
      const dusk = smooth(env.night, 0.02, 0.4);
      body.material.emissiveIntensity = dusk * 1.4;
      port.material.opacity = starboard.material.opacity = 0.15 + dusk * 0.85;
      landing.material.opacity = dusk * 0.8;
      const beat = t % 1.3;
      strobe.material.opacity = (beat < 0.06 || (beat > 0.16 && beat < 0.22) ? 1 : 0) * (0.5 + dusk * 0.5);
      beacon.material.opacity = Math.pow(Math.max(0, Math.sin(t * 4.2)), 8) * (0.4 + dusk * 0.6);
      // Contrails belong to dry, open skies.
      const goal = env.weather === 'clear' || env.weather === 'fair' ? 0.85 : env.weather === 'breezy' ? 0.45 : 0;
      shown = shown === null ? goal : lerp(shown, goal, Math.min(1, dt * 0.3));
      for (const c of trails) { c.material.color.setScalar(lerp(1, 0.05, env.night)); c.material.opacity = shown; c.visible = shown > 0.01; }
    },
  };
}
