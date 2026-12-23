import * as THREE from 'three';

// Shared between all gulls in a flock.
let SHARED = null;
function shared() {
  if (SHARED) return SHARED;
  const white = new THREE.Color('#f6f6f2');
  const grey = new THREE.Color('#9aa3ad');
  const black = new THREE.Color('#17191c');

  // Body: lathe profile along x (beak end +x), two-tone grey back / white belly.
  const profile = [
    [0, -0.3], [0.03, -0.27], [0.06, -0.18], [0.085, -0.05], [0.09, 0.05], [0.08, 0.14],
    [0.06, 0.2], [0.065, 0.24], [0.06, 0.29], [0.04, 0.33], [0, 0.345],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const body = new THREE.LatheGeometry(profile, 12);
  body.rotateZ(-Math.PI / 2);
  body.scale(1, 0.95, 0.85);
  const p = body.attributes.position;
  const col = [];
  const c = new THREE.Color();
  for (let i = 0; i < p.count; i++) {
    c.lerpColors(white, grey, THREE.MathUtils.smoothstep(p.getY(i), 0.02, 0.07) * (p.getX(i) < 0.18 ? 1 : 0));
    col.push(c.r, c.g, c.b);
  }
  body.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  body.computeVertexNormals();

  // A wing segment in the xz plane, z outward; colours by span.
  const wing = (pts, colorAt) => {
    const pos = [];
    const cols = [];
    const tris = [];
    for (let i = 1; i < pts.length - 1; i++) tris.push(0, i, i + 1);
    for (const i of tris) {
      const [x, z] = pts[i];
      pos.push(x, 0, z);
      const cc = colorAt(x, z);
      cols.push(cc.r, cc.g, cc.b);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute('color', new THREE.Float32BufferAttribute(cols, 3));
    g.computeVertexNormals();
    return g;
  };
  // Inner wing: shoulder to elbow (z 0..0.38). Trailing edge white.
  const inner = wing([[0.0, 0.19], [0.11, 0], [-0.1, 0], [-0.14, 0.38], [0.05, 0.38]],
    (x) => (x < -0.08 ? white : grey));
  // Outer wing: elbow to tip (z 0..0.5) with black primaries and white mirrors.
  const outer = wing([[0, 0.2], [0.05, 0], [-0.14, 0], [-0.2, 0.22], [-0.28, 0.42], [-0.2, 0.5], [-0.06, 0.4]],
    (x, z) => (z > 0.3 ? (z > 0.46 ? white : black) : x < -0.1 ? white : grey));
  // Primary feather fingers at the tip.
  const feathers = new THREE.BufferGeometry();
  const fp = [];
  for (let i = 0; i < 4; i++) {
    const x0 = -0.2 - i * 0.025;
    fp.push(x0 + 0.02, 0, 0.42, x0 - 0.02, 0, 0.42, x0 - 0.06, 0, 0.58 - i * 0.025);
  }
  feathers.setAttribute('position', new THREE.Float32BufferAttribute(fp, 3));
  feathers.computeVertexNormals();

  const tail = new THREE.BufferGeometry();
  tail.setAttribute('position', new THREE.Float32BufferAttribute([
    0, 0, 0, -0.17, 0, 0.08, -0.19, 0, 0, 0, 0, 0, -0.19, 0, 0, -0.17, 0, -0.08,
  ], 3));
  tail.computeVertexNormals();

  SHARED = {
    body, inner, outer, feathers, tail,
    eye: new THREE.SphereGeometry(0.012, 6, 4),
    beak: new THREE.ConeGeometry(0.016, 0.085, 6),
    leg: new THREE.CylinderGeometry(0.006, 0.006, 0.07, 4),
    bodyMat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.75 }),
    wingMat: new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8, side: THREE.DoubleSide }),
    blackMat: new THREE.MeshStandardMaterial({ color: black, roughness: 0.7, side: THREE.DoubleSide }),
    whiteMat: new THREE.MeshStandardMaterial({ color: white, roughness: 0.8, side: THREE.DoubleSide }),
    beakMat: new THREE.MeshStandardMaterial({ color: '#e8b23a', roughness: 0.5 }),
    spotMat: new THREE.MeshStandardMaterial({ color: '#c8321e' }),
    legMat: new THREE.MeshStandardMaterial({ color: '#e5a27a', roughness: 0.8 }),
  };
  return SHARED;
}

function buildWing(s, side) {
  // Shoulder pivot -> inner wing -> elbow pivot -> outer wing + feathers.
  const shoulder = new THREE.Group();
  shoulder.position.set(0.04, 0.03, side * 0.06);
  const innerMesh = new THREE.Mesh(s.inner, s.wingMat);
  const elbow = new THREE.Group();
  elbow.position.set(-0.02, 0, 0.36);
  const outerMesh = new THREE.Mesh(s.outer, s.wingMat);
  const tips = new THREE.Mesh(s.feathers, s.blackMat);
  elbow.add(outerMesh, tips);
  shoulder.add(innerMesh, elbow);
  shoulder.scale.z = side;
  return { shoulder, elbow, side };
}

function buildGull() {
  const s = shared();
  const g = new THREE.Group();
  g.add(new THREE.Mesh(s.body, s.bodyMat));
  const beak = new THREE.Mesh(s.beak, s.beakMat);
  beak.rotation.z = -Math.PI / 2;
  beak.position.set(0.37, 0.0, 0);
  const spot = new THREE.Mesh(s.eye, s.spotMat);
  spot.scale.setScalar(0.6);
  spot.position.set(0.37, -0.012, 0);
  g.add(beak, spot);
  for (const side of [1, -1]) {
    const eye = new THREE.Mesh(s.eye, s.blackMat);
    eye.position.set(0.3, 0.025, side * 0.045);
    g.add(eye);
    const leg = new THREE.Mesh(s.leg, s.legMat);
    leg.rotation.z = Math.PI / 2 - 0.2; // tucked back under the tail
    leg.position.set(-0.16, -0.06, side * 0.025);
    g.add(leg);
  }
  const tail = new THREE.Mesh(s.tail, s.whiteMat);
  tail.position.set(-0.27, 0.01, 0);
  g.add(tail);
  const left = buildWing(s, 1);
  const right = buildWing(s, -1);
  g.add(left.shoulder, right.shoulder);
  g.scale.setScalar(1.6);
  return { group: g, left, right, tail };
}

class Gulls {
  constructor(ctx) {
    this.ctx = ctx;
    const count = 1 + Math.floor(Math.random() * 3);
    this.dir = Math.random() < 0.5 ? 1 : -1;
    const z = -(28 + Math.random() * 25);
    const halfW = ctx.viewHalfWidth(z) + 4;
    this.limit = halfW + 8;
    this.birds = [];
    for (let i = 0; i < count; i++) {
      const b = buildGull();
      b.x = -this.dir * (halfW + i * (2 + Math.random() * 3));
      b.y = 7 + Math.random() * 4;
      b.z = z - i * 2 + Math.random() * 2;
      b.speed = 5 + Math.random() * 1.5;
      b.phase = Math.random() * 10;
      b.group.rotation.y = this.dir > 0 ? 0 : Math.PI;
      ctx.scene.add(b.group);
      this.birds.push(b);
    }
    this.t = 0;
  }

  update(dt) {
    this.t += dt;
    let alive = false;
    for (const b of this.birds) {
      const t = this.t + b.phase;
      // Flap for a while, then glide with wings held slightly up and swept.
      const flapping = Math.sin(t * 0.7) > -0.2;
      const ph = t * 9;
      const flap = flapping ? Math.sin(ph) * 0.55 : 0.12 + Math.sin(t * 1.5) * 0.05;
      // The outer wing lags the inner and folds on the upstroke.
      const bend = flapping ? Math.sin(ph - 0.9) * 0.45 - 0.1 : -0.08;
      const sweep = flapping ? Math.max(0, -Math.sin(ph)) * 0.25 : 0.1;
      for (const w of [b.left, b.right]) {
        // Scale is applied before rotation, so mirror the angles for the right wing.
        w.shoulder.rotation.x = -flap * w.side;
        w.elbow.rotation.x = -bend * w.side;
        w.elbow.rotation.y = sweep * w.side;
      }
      b.tail.rotation.z = Math.sin(t * 1.1) * 0.08;
      b.x += this.dir * b.speed * dt;
      b.y += Math.sin(t * 0.9) * 0.3 * dt + (flapping ? 0.05 : -0.12) * dt;
      b.group.position.set(b.x, b.y + (flapping ? Math.sin(ph) * 0.03 : 0), b.z + Math.sin(t * 0.4) * 1.5);
      b.group.rotation.x = Math.sin(t * 0.5) * 0.15;
      if (Math.abs(b.x) < this.limit || Math.sign(b.x) !== this.dir) alive = true;
    }
    return alive;
  }

  dispose() {
    for (const b of this.birds) this.ctx.scene.remove(b.group);
  }
}

export default {
  id: 'gulls',
  weight: 2,
  canAppear: (env) => env.sunElevation > 0.06 && !['rain', 'storm', 'fog'].includes(env.weather),
  create: (ctx) => new Gulls(ctx),
};
