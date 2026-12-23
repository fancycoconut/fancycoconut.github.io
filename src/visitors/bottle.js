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
  // Thick glass at the base and lip.
  const thick = new THREE.MeshPhysicalMaterial({ color: '#2f7a4c', roughness: 0.1, transparent: true, opacity: 0.75, clearcoat: 1 });
  const punt = new THREE.Mesh(new THREE.CylinderGeometry(0.064, 0.066, 0.012, 20), thick);
  punt.position.y = -0.124;
  const lip = new THREE.Mesh(new THREE.TorusGeometry(0.027, 0.006, 6, 16), thick);
  lip.rotation.x = Math.PI / 2;
  lip.position.y = 0.195;
  // The rolled-up letter: a scroll with a visible curl at its top edge.
  const curl = new THREE.Mesh(new THREE.TorusGeometry(0.03, 0.006, 4, 12, Math.PI * 1.5),
    new THREE.MeshStandardMaterial({ color: '#e4d3a8', roughness: 1 }));
  curl.rotation.x = Math.PI / 2;
  curl.position.y = 0.06;
  // A faded paper label wrapped around the bottle.
  const label = new THREE.Mesh(
    new THREE.CylinderGeometry(0.0715, 0.0715, 0.07, 20, 1, true, -0.9, 1.8),
    new THREE.MeshStandardMaterial({ color: '#d9c48f', roughness: 1, side: THREE.DoubleSide }),
  );
  label.position.y = -0.05;
  // String tied around the neck, with a loose end.
  const twine = new THREE.MeshStandardMaterial({ color: '#8c6f45', roughness: 1 });
  const knot = new THREE.Mesh(new THREE.TorusGeometry(0.026, 0.004, 4, 14), twine);
  knot.rotation.x = Math.PI / 2;
  knot.position.y = 0.15;
  const end = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.026, 0.15, 0), new THREE.Vector3(0.05, 0.12, 0.01), new THREE.Vector3(0.06, 0.07, -0.01),
  ]), 6, 0.003, 4), twine);
  // A few barnacles and a strand of seaweed from long at sea.
  const barnacleMat = new THREE.MeshStandardMaterial({ color: '#cfc8b8', roughness: 1 });
  const barnacleGeo = new THREE.ConeGeometry(0.012, 0.012, 6);
  for (let i = 0; i < 6; i++) {
    const a = -1.2 + Math.random() * 0.9;
    const b = new THREE.Mesh(barnacleGeo, barnacleMat);
    const y = -0.12 + Math.random() * 0.08;
    b.position.set(Math.cos(a) * 0.07, y, Math.sin(a) * 0.07);
    b.lookAt(b.position.x * 2, y, b.position.z * 2);
    b.rotateX(Math.PI / 2);
    g.add(b);
  }
  const weed = new THREE.Mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3([
    new THREE.Vector3(0.07, -0.1, 0), new THREE.Vector3(0.1, -0.16, 0.03), new THREE.Vector3(0.09, -0.24, -0.02), new THREE.Vector3(0.12, -0.32, 0.02),
  ]), 10, 0.006, 4), new THREE.MeshStandardMaterial({ color: '#4d6b2a', roughness: 0.8 }));
  g.add(glass, paper, ribbon, cork, punt, lip, curl, label, knot, end, weed);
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
    this.mesh.traverse((o) => { o.geometry?.dispose(); o.material?.dispose(); });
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
