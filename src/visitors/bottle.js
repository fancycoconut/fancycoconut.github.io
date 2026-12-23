import * as THREE from 'three';
import { sampleWater } from '../waves.js';

const UP = new THREE.Vector3(0, 1, 0);

function buildBottle() {
  const g = new THREE.Group();
  const profile = [
    [0.0, -0.13], [0.065, -0.13], [0.07, -0.11], [0.07, 0.05], [0.055, 0.09],
    [0.026, 0.12], [0.024, 0.19], [0.03, 0.2], [0.0, 0.2],
  ].map(([r, y]) => new THREE.Vector2(r, y));
  const glass = new THREE.Mesh(
    new THREE.LatheGeometry(profile, 20),
    new THREE.MeshPhysicalMaterial({ color: '#4f9a6a', roughness: 0.05, transparent: true, opacity: 0.5, clearcoat: 1, side: THREE.DoubleSide }),
  );
  const paper = new THREE.Mesh(
    new THREE.CylinderGeometry(0.035, 0.035, 0.16, 10),
    new THREE.MeshStandardMaterial({ color: '#efe3c2', roughness: 1 }),
  );
  paper.position.y = -0.02;
  const ribbon = new THREE.Mesh(
    new THREE.CylinderGeometry(0.037, 0.037, 0.02, 10),
    new THREE.MeshStandardMaterial({ color: '#b23a2a' }),
  );
  ribbon.position.y = -0.02;
  const cork = new THREE.Mesh(
    new THREE.CylinderGeometry(0.027, 0.022, 0.05, 10),
    new THREE.MeshStandardMaterial({ color: '#a07a4a', roughness: 1 }),
  );
  cork.position.y = 0.215;
  g.add(glass, paper, ribbon, cork);
  g.rotation.z = Math.PI / 2;
  const outer = new THREE.Group();
  outer.add(g);
  outer.scale.setScalar(1.8);
  return outer;
}

class Bottle {
  constructor(ctx) {
    this.ctx = ctx;
    this.mesh = buildBottle();
    this.z = -(9 + Math.random() * 6);
    this.halfW = ctx.viewHalfWidth(this.z);
    this.x = this.halfW + 3;
    this.vx = -ctx.config.drift.x * (0.9 + Math.random() * 0.3);
    this.vz = (Math.random() - 0.5) * 0.04;
    this.t = Math.random() * 10;
    this.q = new THREE.Quaternion();
    this.spin = new THREE.Quaternion();
    ctx.scene.add(this.mesh);
    const msgs = ctx.config.bottleMessages;
    const msg = msgs[Math.floor(Math.random() * msgs.length)];
    ctx.clickables.add(this.mesh, { url: msg.url, label: msg.label });
  }

  update(dt) {
    this.t += dt;
    this.x += this.vx * dt;
    this.z += this.vz * dt;
    const s = sampleWater(this.x, this.z);
    this.mesh.position.set(this.x, s.height - 0.02, this.z);
    this.q.setFromUnitVectors(UP, s.normal);
    this.spin.setFromAxisAngle(UP, 0.6 + Math.sin(this.t * 0.3) * 0.4);
    this.mesh.quaternion.copy(this.q).multiply(this.spin);
    return this.x > -this.halfW - 3;
  }

  dispose() {
    this.ctx.clickables.remove(this.mesh);
    this.ctx.scene.remove(this.mesh);
  }
}

export default {
  id: 'bottle',
  weight: 2,
  canAppear: () => true,
  create: (ctx) => new Bottle(ctx),
};
