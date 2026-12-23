import * as THREE from 'three';
import { sampleWater } from '../waves.js';

function buildDolphin() {
  // Body along x: rostrum (beak) at x=0, melon behind it, tail stock toward -x.
  const profile = [
    [0.0, 0.0], [0.03, 0.02], [0.04, 0.1], [0.05, 0.16], [0.11, 0.22], [0.16, 0.3], [0.2, 0.45],
    [0.215, 0.7], [0.2, 1.0], [0.15, 1.4], [0.09, 1.75], [0.05, 2.0], [0.035, 2.1], [0.0, 2.16],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const body = new THREE.LatheGeometry(profile, 20);
  body.rotateZ(Math.PI / 2); // head at x=0, tail toward -x
  body.translate(1.0, 0, 0);
  body.scale(1, 0.92, 0.78);
  // Melon bulge on the forehead and a slightly flatter belly.
  const pos = body.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const melon = Math.exp(-((x - 0.72) ** 2) / 0.01) * 0.03;
    pos.setY(i, y > 0 ? y + melon : y * 0.92);
  }
  body.computeVertexNormals();
  // Countershading: dark back, a grey cape, pale belly.
  const colors = [];
  const back = new THREE.Color('#2f3c4b');
  const cape = new THREE.Color('#6d7c8a');
  const belly = new THREE.Color('#c9d1d6');
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    const y = pos.getY(i);
    const x = pos.getX(i);
    const capeLine = -0.02 + Math.sin(x * 2.2 + 0.4) * 0.04;
    c.lerpColors(belly, cape, THREE.MathUtils.smoothstep(y, capeLine - 0.06, capeLine));
    c.lerp(back, THREE.MathUtils.smoothstep(y, 0.05, 0.14));
    colors.push(c.r, c.g, c.b);
  }
  body.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  const mat = new THREE.MeshPhysicalMaterial({ vertexColors: true, roughness: 0.22, clearcoat: 1, clearcoatRoughness: 0.15 });
  const finMat = new THREE.MeshPhysicalMaterial({ color: '#2c3845', roughness: 0.3, clearcoat: 0.8 });

  const g = new THREE.Group();
  g.add(new THREE.Mesh(body, mat));

  const extrude = (shape, depth) => {
    const geo = new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelThickness: depth * 0.6, bevelSize: depth * 0.5, bevelSegments: 2, curveSegments: 8 });
    geo.translate(0, 0, -depth / 2);
    return geo;
  };

  // Curved, swept-back dorsal fin with some thickness.
  const finShape = new THREE.Shape();
  finShape.moveTo(0.28, 0);
  finShape.bezierCurveTo(0.12, 0.1, 0.0, 0.26, -0.2, 0.36);
  finShape.quadraticCurveTo(-0.12, 0.16, -0.26, 0);
  const fin = new THREE.Mesh(extrude(finShape, 0.02), finMat);
  fin.position.set(0.0, 0.15, 0);
  g.add(fin);

  // Pectoral flippers angled down and back.
  const flipShape = new THREE.Shape();
  flipShape.moveTo(0, 0);
  flipShape.quadraticCurveTo(-0.05, -0.18, -0.24, -0.26);
  flipShape.quadraticCurveTo(-0.12, -0.08, -0.12, 0);
  const flipGeo = extrude(flipShape, 0.015);
  for (const side of [1, -1]) {
    const flip = new THREE.Mesh(flipGeo, finMat);
    flip.position.set(0.55, -0.1, side * 0.13);
    flip.rotation.x = side * 0.6;
    g.add(flip);
  }

  // Eyes and blowhole.
  const eyeMat = new THREE.MeshStandardMaterial({ color: '#0b0d10', roughness: 0.1 });
  const eyeGeo = new THREE.SphereGeometry(0.018, 8, 6);
  for (const side of [1, -1]) {
    const eye = new THREE.Mesh(eyeGeo, eyeMat);
    eye.position.set(0.8, 0.02, side * 0.115);
    g.add(eye);
  }
  const blowhole = new THREE.Mesh(new THREE.TorusGeometry(0.02, 0.006, 4, 10), eyeMat);
  blowhole.rotation.x = Math.PI / 2;
  blowhole.position.set(0.55, 0.2, 0);
  g.add(blowhole);

  // Tail fluke on a pivot at the tail stock, so it can beat up and down.
  const flukeShape = new THREE.Shape();
  flukeShape.moveTo(0, 0);
  flukeShape.quadraticCurveTo(-0.08, 0.22, -0.3, 0.34);
  flukeShape.quadraticCurveTo(-0.2, 0.14, -0.22, 0.03);
  flukeShape.quadraticCurveTo(-0.19, 0, -0.22, -0.03);
  flukeShape.quadraticCurveTo(-0.2, -0.14, -0.3, -0.34);
  flukeShape.quadraticCurveTo(-0.08, -0.22, 0, 0);
  const fluke = new THREE.Mesh(extrude(flukeShape, 0.012), finMat);
  fluke.rotation.x = Math.PI / 2;
  const tail = new THREE.Group();
  tail.position.set(-1.08, 0, 0);
  tail.add(fluke);
  g.add(tail);
  g.userData.tail = tail;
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
      // A puff from the blowhole just after surfacing.
      if (above && !d.wasAbove && Math.abs(d.x) < this.end) {
        d.blowAt = this.t + 0.12;
      }
      if (d.blowAt && this.t >= d.blowAt) {
        d.blowAt = 0;
        this.ctx.splash.emit(d.x + this.dir * 0.45, y + 0.25, d.z, 10, 1.4, 0.25, { x: 0, z: 0 });
      }
      d.wasAbove = above;
      // Fluke beats while swimming, held still in the air.
      d.mesh.userData.tail.rotation.z = above ? 0.1 : Math.sin(this.t * 9 + d.phase * 6) * 0.35;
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
