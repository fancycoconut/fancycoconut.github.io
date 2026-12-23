import * as THREE from 'three';
import { sampleWater } from '../waves.js';

function buildDolphin() {
  const profile = [
    [0.0, 0.0], [0.035, 0.03], [0.05, 0.12], [0.09, 0.2], [0.17, 0.4], [0.21, 0.7],
    [0.2, 1.0], [0.15, 1.4], [0.08, 1.8], [0.04, 2.05], [0.0, 2.15],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const body = new THREE.LatheGeometry(profile, 18);
  body.rotateZ(Math.PI / 2); // head at x=0, tail toward -x
  body.translate(1.0, 0, 0);
  body.scale(1, 0.9, 0.8);
  // Darker back, lighter belly.
  const pos = body.attributes.position;
  const colors = [];
  const back = new THREE.Color('#3c4a5a');
  const belly = new THREE.Color('#a8b4bd');
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    c.lerpColors(belly, back, THREE.MathUtils.smoothstep(pos.getY(i), -0.08, 0.06));
    colors.push(c.r, c.g, c.b);
  }
  body.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const mat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.3, clearcoat: 0.8, clearcoatRoughness: 0.3 });
  const finMat = new THREE.MeshStandardMaterial({ color: '#36434f', roughness: 0.4, side: THREE.DoubleSide });

  const g = new THREE.Group();
  g.add(new THREE.Mesh(body, mat));

  const finShape = new THREE.Shape();
  finShape.moveTo(0.25, 0);
  finShape.quadraticCurveTo(0.05, 0.12, -0.12, 0.32);
  finShape.quadraticCurveTo(-0.1, 0.12, -0.25, 0);
  const fin = new THREE.Mesh(new THREE.ShapeGeometry(finShape), finMat);
  fin.position.set(0.0, 0.16, 0);
  g.add(fin);

  const flukeShape = new THREE.Shape();
  flukeShape.moveTo(0, 0);
  flukeShape.quadraticCurveTo(-0.1, 0.25, -0.28, 0.32);
  flukeShape.quadraticCurveTo(-0.16, 0.1, -0.2, 0);
  flukeShape.quadraticCurveTo(-0.16, -0.1, -0.28, -0.32);
  flukeShape.quadraticCurveTo(-0.1, -0.25, 0, 0);
  const fluke = new THREE.Mesh(new THREE.ShapeGeometry(flukeShape), finMat);
  fluke.rotation.x = Math.PI / 2;
  fluke.position.set(-1.1, 0, 0);
  g.add(fluke);
  return g;
}

class Pod {
  constructor(ctx) {
    this.ctx = ctx;
    this.dir = Math.random() < 0.5 ? 1 : -1;
    const z = -(22 + Math.random() * 18);
    const halfW = ctx.viewHalfWidth(z);
    this.end = halfW + 6;
    const count = 2 + Math.floor(Math.random() * 3);
    this.dolphins = [];
    for (let i = 0; i < count; i++) {
      const mesh = buildDolphin();
      ctx.scene.add(mesh);
      this.dolphins.push({
        mesh,
        x: -this.dir * (halfW + 4 + i * 2.5 + Math.random() * 2),
        z: z + (Math.random() - 0.5) * 5,
        speed: 6.5 + Math.random(),
        period: 2.2 + Math.random() * 0.6,
        phase: Math.random(),
        wasAbove: false,
      });
    }
    this.t = 0;
  }

  update(dt) {
    this.t += dt;
    let alive = false;
    for (const d of this.dolphins) {
      d.x += this.dir * d.speed * dt;
      const water = sampleWater(d.x, d.z).height;
      const ph = (this.t / d.period + d.phase) % 1;
      // Leap for 40% of the cycle, swim under for the rest.
      let y;
      let slope;
      if (ph < 0.4) {
        const u = ph / 0.4;
        y = water - 0.6 + Math.sin(u * Math.PI) * 1.9;
        slope = Math.cos(u * Math.PI) * 1.9 * Math.PI / (0.4 * d.period);
      } else {
        const u = (ph - 0.4) / 0.6;
        y = water - 0.6 - Math.sin(u * Math.PI) * 1.2;
        slope = -Math.cos(u * Math.PI) * 1.2 * Math.PI / (0.6 * d.period);
      }
      const above = y > water - 0.1;
      if (above !== d.wasAbove && Math.abs(d.x) < this.end) {
        this.ctx.splash.emit(d.x, water, d.z, above ? 25 : 40, above ? 2.2 : 3, 1.4, { x: this.dir * 1.5, z: 0 });
      }
      d.wasAbove = above;
      d.mesh.position.set(d.x, y, d.z);
      d.mesh.rotation.set(0, this.dir > 0 ? 0 : Math.PI, Math.atan2(slope, d.speed));
      if (Math.abs(d.x) < this.end + 2 || Math.sign(d.x) !== this.dir) alive = true;
    }
    return alive;
  }

  dispose() {
    for (const d of this.dolphins) this.ctx.scene.remove(d.mesh);
  }
}

export default {
  id: 'dolphins',
  weight: 1.4,
  canAppear: (env) => env.weather !== 'storm',
  create: (ctx) => new Pod(ctx),
};
