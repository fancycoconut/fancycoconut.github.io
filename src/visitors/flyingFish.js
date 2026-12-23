import * as THREE from 'three';
import { sampleWater } from '../waves.js';

let SHARED = null;
function shared() {
  if (SHARED) return SHARED;
  // Slender body along x, head at +x.
  const profile = [[0, -0.16], [0.012, -0.15], [0.03, -0.1], [0.045, -0.02], [0.048, 0.05], [0.042, 0.1], [0.028, 0.14], [0, 0.16]]
    .map(([r, y]) => new THREE.Vector2(r, y));
  const body = new THREE.LatheGeometry(profile, 12);
  body.rotateZ(-Math.PI / 2);
  body.scale(1, 1, 0.8);
  const pos = body.attributes.position;
  const col = [];
  const blue = new THREE.Color('#1d4f8a');
  const silver = new THREE.Color('#d9e3ea');
  const c = new THREE.Color();
  for (let i = 0; i < pos.count; i++) {
    c.lerpColors(silver, blue, THREE.MathUtils.smoothstep(pos.getY(i), -0.01, 0.025));
    col.push(c.r, c.g, c.b);
  }
  body.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  body.computeVertexNormals();

  // Ribbed, translucent wing texture.
  const cv = document.createElement('canvas');
  cv.width = 64; cv.height = 64;
  const x = cv.getContext('2d');
  x.fillStyle = 'rgba(190,215,235,0.55)';
  x.fillRect(0, 0, 64, 64);
  x.strokeStyle = 'rgba(40,70,110,0.9)';
  x.lineWidth = 1.5;
  for (let i = 0; i < 9; i++) {
    x.beginPath();
    x.moveTo(2, 32);
    x.lineTo(62 - i * 3, 2 + i * 7.5);
    x.stroke();
  }
  const ribs = new THREE.CanvasTexture(cv);
  ribs.colorSpace = THREE.SRGBColorSpace;

  // Big pectoral wing: fan shape in the xz plane, root at the origin, z outward.
  const wingShape = new THREE.Shape();
  wingShape.moveTo(0, 0);
  wingShape.quadraticCurveTo(0.02, 0.18, -0.08, 0.3);
  wingShape.quadraticCurveTo(-0.17, 0.26, -0.2, 0.16);
  wingShape.quadraticCurveTo(-0.12, 0.06, -0.05, 0);
  const wing = new THREE.ShapeGeometry(wingShape, 6);
  // Map uv to the fan texture.
  const wp = wing.attributes.position;
  const uv = wing.attributes.uv;
  for (let i = 0; i < wp.count; i++) uv.setXY(i, 0.5 + wp.getY(i) * 1.8, 0.5 - wp.getX(i) * 2.2);
  wing.rotateX(Math.PI / 2); // shape y -> +z (outward)

  // Forked tail, lower lobe longer.
  const tailShape = new THREE.Shape();
  tailShape.moveTo(0, 0);
  tailShape.lineTo(-0.1, 0.07);
  tailShape.lineTo(-0.06, 0.0);
  tailShape.lineTo(-0.13, -0.1);
  tailShape.lineTo(0, 0);
  const tail = new THREE.ShapeGeometry(tailShape);

  SHARED = {
    body, wing, tail,
    eye: new THREE.SphereGeometry(0.011, 6, 4),
    bodyMat: new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.6, roughness: 0.25 }),
    wingMat: new THREE.MeshStandardMaterial({ map: ribs, transparent: true, side: THREE.DoubleSide, roughness: 0.4, depthWrite: false }),
    finMat: new THREE.MeshStandardMaterial({ color: '#2a5d92', side: THREE.DoubleSide, roughness: 0.5 }),
    eyeMat: new THREE.MeshStandardMaterial({ color: '#0a0a0a', roughness: 0.1 }),
    irisMat: new THREE.MeshStandardMaterial({ color: '#d8c27a', roughness: 0.3 }),
  };
  return SHARED;
}

function buildFish() {
  const s = shared();
  const g = new THREE.Group();
  g.add(new THREE.Mesh(s.body, s.bodyMat));
  const left = new THREE.Mesh(s.wing, s.wingMat);
  left.position.set(0.06, 0.012, 0.02);
  const right = new THREE.Mesh(s.wing, s.wingMat);
  right.position.set(0.06, 0.012, -0.02);
  right.scale.z = -1;
  const tail = new THREE.Mesh(s.tail, s.finMat);
  tail.position.x = -0.15;
  // Small pelvic "hind wings" too.
  const hindL = new THREE.Mesh(s.wing, s.wingMat);
  hindL.scale.setScalar(0.4);
  hindL.position.set(-0.06, -0.01, 0.015);
  const hindR = hindL.clone();
  hindR.scale.z = -0.4;
  hindR.position.z = -0.015;
  g.add(left, right, tail, hindL, hindR);
  for (const side of [1, -1]) {
    const iris = new THREE.Mesh(s.eye, s.irisMat);
    iris.position.set(0.12, 0.008, side * 0.03);
    const pupil = new THREE.Mesh(s.eye, s.eyeMat);
    pupil.scale.setScalar(0.6);
    pupil.position.set(0.124, 0.008, side * 0.037);
    g.add(iris, pupil);
  }
  g.scale.setScalar(1.6);
  return { g, left, right, tail };
}

class School {
  constructor(ctx) {
    this.ctx = ctx;
    const dir = Math.random() < 0.5 ? 1 : -1;
    const z = -(13 + Math.random() * 12);
    const halfW = ctx.viewHalfWidth(z) * 0.8;
    const cx = (Math.random() - 0.5) * halfW;
    this.fish = [];
    const count = 4 + Math.floor(Math.random() * 6);
    for (let i = 0; i < count; i++) {
      const f = buildFish();
      f.g.visible = false;
      ctx.scene.add(f.g);
      f.delay = i * (0.2 + Math.random() * 0.4);
      f.duration = 1.4 + Math.random() * 1.2;
      f.length = 7 + Math.random() * 7;
      f.height = 0.6 + Math.random() * 0.6;
      f.x0 = cx - dir * f.length / 2 + (Math.random() - 0.5) * 4;
      f.z = z + (Math.random() - 0.5) * 4;
      f.dir = dir;
      f.state = 'wait';
      this.fish.push(f);
    }
    this.t = 0;
  }

  update(dt) {
    this.t += dt;
    let alive = false;
    for (const f of this.fish) {
      const u = (this.t - f.delay) / f.duration;
      if (u < 0) { alive = true; continue; }
      if (u > 1) {
        if (f.state === 'air') {
          const w = sampleWater(f.g.position.x, f.z).height;
          this.ctx.splash.emit(f.g.position.x, w, f.z, 10, 1.2, 0.5);
          f.state = 'done';
          f.g.visible = false;
        }
        continue;
      }
      alive = true;
      const x = f.x0 + f.dir * f.length * u;
      const w = sampleWater(x, f.z).height;
      if (f.state === 'wait') {
        this.ctx.splash.emit(x, w, f.z, 8, 1, 0.4);
        f.state = 'air';
        f.g.visible = true;
      }
      const y = w + Math.sin(u * Math.PI) * f.height;
      f.g.position.set(x, y, f.z);
      const slope = Math.cos(u * Math.PI) * f.height * Math.PI / f.length;
      f.g.rotation.set(0, f.dir > 0 ? 0 : Math.PI, Math.atan(slope));
      // Wings held out stiff with a fast flutter; the tail sculls near the water.
      const flutter = Math.sin(this.t * 40) * 0.12;
      f.left.rotation.x = flutter;
      f.right.rotation.x = -flutter;
      const low = y - w < 0.25;
      f.tail.rotation.y = low ? Math.sin(this.t * 50) * 0.5 : 0;
      // Skimming: the tail flicks a trail of droplets off the surface.
      f.trail = (f.trail ?? 0) - dt;
      if (low && f.trail <= 0) {
        f.trail = 0.06;
        this.ctx.splash.emit(x - f.dir * 0.25, w, f.z, 2, 0.6, 0.15);
      }
    }
    return alive;
  }

  dispose() {
    for (const f of this.fish) this.ctx.scene.remove(f.g);
  }
}

export default {
  id: 'flying-fish',
  weight: 1.6,
  canAppear: (env) => env.sunElevation > -0.05 && env.weather !== 'storm',
  create: (ctx) => new School(ctx),
};
