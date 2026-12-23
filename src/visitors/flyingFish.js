import * as THREE from 'three';
import { sampleWater } from '../waves.js';

function buildFish() {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.SphereGeometry(0.05, 10, 8),
    new THREE.MeshStandardMaterial({ color: '#9fb6c8', metalness: 0.7, roughness: 0.25 }),
  );
  body.scale.set(3.2, 1, 0.9);
  const finMat = new THREE.MeshStandardMaterial({ color: '#c7d6e2', transparent: true, opacity: 0.75, side: THREE.DoubleSide });
  const finGeo = new THREE.PlaneGeometry(0.14, 0.2);
  finGeo.translate(0, 0, 0.1);
  finGeo.rotateX(-Math.PI / 2);
  const left = new THREE.Mesh(finGeo, finMat);
  left.position.x = 0.03;
  const right = left.clone();
  right.scale.z = -1;
  const tail = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.09, 4), finMat);
  tail.rotation.z = -Math.PI / 2;
  tail.position.x = -0.19;
  g.add(body, left, right, tail);
  g.scale.setScalar(1.6);
  return { g, left, right };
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
      const flutter = Math.sin(this.t * 40) * 0.25;
      f.left.rotation.x = flutter;
      f.right.rotation.x = -flutter;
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
