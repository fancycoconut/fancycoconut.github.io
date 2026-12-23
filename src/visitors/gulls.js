import * as THREE from 'three';

function wingGeometry(side) {
  // Simple swept wing in the xz plane; side = +1 or -1 (z direction).
  const pts = [
    [0.12, 0, 0], [-0.12, 0, 0], [-0.22, 0, 0.5], [-0.32, 0, 0.85], [-0.12, 0, 0.6], [0.02, 0, 0.35],
  ];
  const tris = [0, 1, 5, 1, 4, 5, 1, 2, 4, 2, 3, 4];
  const pos = [];
  const col = [];
  const white = new THREE.Color('#f4f4f0');
  const grey = new THREE.Color('#9aa2ab');
  const black = new THREE.Color('#1b1d20');
  for (const i of tris) {
    const [x, y, z] = pts[i];
    pos.push(x, y, z * side);
    const c = z > 0.7 ? black : z > 0.3 ? grey : white;
    col.push(c.r, c.g, c.b);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  return g;
}

function buildGull() {
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8 });
  const bodyMat = new THREE.MeshStandardMaterial({ color: '#f2f2ee', roughness: 0.8 });
  const g = new THREE.Group();
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.1, 10, 8), bodyMat);
  body.scale.set(2.4, 0.9, 0.9);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.065, 8, 8), bodyMat);
  head.position.set(0.22, 0.03, 0);
  const beak = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.08, 6), new THREE.MeshStandardMaterial({ color: '#e0a02a' }));
  beak.rotation.z = -Math.PI / 2;
  beak.position.set(0.3, 0.02, 0);
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.06, 0.14, 4), bodyMat);
  tail.rotation.z = Math.PI / 2;
  tail.scale.set(1, 1, 0.3);
  tail.position.set(-0.27, 0, 0);
  const left = new THREE.Mesh(wingGeometry(1), mat);
  const right = new THREE.Mesh(wingGeometry(-1), mat);
  g.add(body, head, beak, tail, left, right);
  g.scale.setScalar(1.6);
  return { group: g, left, right };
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
      // Flap for a while, then glide.
      const flapping = Math.sin(t * 0.7) > -0.2;
      const flap = flapping ? Math.sin(t * 9) * 0.55 : 0.12 + Math.sin(t * 1.5) * 0.05;
      b.left.rotation.x = -flap;
      b.right.rotation.x = flap;
      b.x += this.dir * b.speed * dt;
      b.y += Math.sin(t * 0.9) * 0.3 * dt + (flapping ? 0.05 : -0.12) * dt;
      b.group.position.set(b.x, b.y, b.z + Math.sin(t * 0.4) * 1.5);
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
