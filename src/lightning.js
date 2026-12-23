import * as THREE from 'three';

// Lightning: strikes at random intervals while the weather's lightning amount
// is up. Each strike flickers a few times, lights the clouds from inside
// (uFlash / uFlashDir in the sky functions, so the water reflects it too),
// briefly lights the raft, and sometimes shows a forked bolt on the horizon.
const BOLT_COLOR = new THREE.Color(1.6, 1.7, 2.2); // over 1 so it blooms through tone mapping

function jagged(from, to, roughness, depth, out, rnd) {
  if (depth === 0) {
    out.push([from, to]);
    return;
  }
  const mid = from.clone().lerp(to, 0.4 + rnd() * 0.2);
  const len = from.distanceTo(to);
  mid.x += (rnd() - 0.5) * len * roughness;
  mid.z += (rnd() - 0.5) * len * roughness * 0.3;
  jagged(from, mid, roughness, depth - 1, out, rnd);
  jagged(mid, to, roughness, depth - 1, out, rnd);
  // Occasional side branch that fizzles out.
  if (depth >= 3 && rnd() < 0.35) {
    const end = mid.clone().add(new THREE.Vector3((rnd() - 0.5) * len * 0.8, -len * (0.3 + rnd() * 0.3), 0));
    const branch = [];
    jagged(mid, end, roughness * 1.2, depth - 2, branch, rnd);
    for (const seg of branch) seg.thin = true;
    out.push(...branch);
  }
}

// A ribbon of quads facing the camera (which looks down -z), one per segment.
function boltGeometry(segments, width) {
  const pos = [];
  for (const [a, b] of segments) {
    const w = (b.thin ? 0.45 : 1) * width;
    const dir = b.clone().sub(a);
    const side = new THREE.Vector3(-dir.y, dir.x, 0).normalize().multiplyScalar(w / 2);
    const p = [a.clone().add(side), a.clone().sub(side), b.clone().add(side), b.clone().sub(side)];
    pos.push(...p[0].toArray(), ...p[1].toArray(), ...p[2].toArray());
    pos.push(...p[2].toArray(), ...p[1].toArray(), ...p[3].toArray());
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  return geo;
}

export class Lightning {
  constructor(scene, shared) {
    this.shared = shared;
    this.scene = scene;
    this.wait = 3;
    this.pulses = [];
    this.flash = 0;
    this.light = new THREE.DirectionalLight('#cfd8ff', 0);
    scene.add(this.light, this.light.target);
    this.material = new THREE.MeshBasicMaterial({ color: BOLT_COLOR, transparent: true, depthWrite: false, fog: false, toneMapped: false, side: THREE.DoubleSide });
    this.bolt = null;
  }

  strike() {
    // Somewhere across the horizon in front of the raft.
    const angle = (Math.random() - 0.5) * 1.6;
    const dist = 350 + Math.random() * 400;
    const dir = new THREE.Vector3(Math.sin(angle), 0.18 + Math.random() * 0.15, -Math.cos(angle)).normalize();
    this.shared.uFlashDir.value.copy(dir);
    this.light.position.copy(dir).multiplyScalar(100);

    // 1-3 flickers within about half a second.
    const n = 1 + Math.floor(Math.random() * 3);
    let t = 0;
    this.pulses = [];
    for (let i = 0; i < n; i++) {
      this.pulses.push({ at: t, power: i === 0 ? 1 : 0.5 + Math.random() * 0.5 });
      t += 0.06 + Math.random() * 0.16;
    }
    this.clock = 0;

    // About 60% of strikes show a bolt; the rest flash inside the clouds.
    this.clearBolt();
    if (Math.random() < 0.6) {
      const x = Math.sin(angle) * dist;
      const z = -Math.cos(angle) * dist;
      const top = new THREE.Vector3(x, 140 + Math.random() * 80, z);
      const bottom = new THREE.Vector3(x + (Math.random() - 0.5) * 60, 0, z);
      const segs = [];
      let s = Math.random() * 1e6;
      const rnd = () => ((s = (s * 16807 + 11) % 2147483647) / 2147483647);
      jagged(top, bottom, 0.35, 6, segs, rnd);
      this.bolt = new THREE.Mesh(boltGeometry(segs, dist * 0.0035), this.material);
      this.bolt.frustumCulled = false;
      this.scene.add(this.bolt);
      this.boltLife = t + 0.12;
    }
  }

  clearBolt() {
    if (!this.bolt) return;
    this.scene.remove(this.bolt);
    this.bolt.geometry.dispose();
    this.bolt = null;
  }

  // amount: the weather's lightning level, 0..1.
  update(dt, amount) {
    if (amount > 0.3 && (this.wait -= dt * amount) <= 0) {
      this.strike();
      this.wait = 4 + Math.random() * 12;
    }

    // Flash rises instantly on each pulse and decays quickly.
    this.flash *= Math.exp(-dt * 9);
    if (this.pulses.length) {
      this.clock += dt;
      while (this.pulses.length && this.pulses[0].at <= this.clock) {
        this.flash = Math.max(this.flash, this.pulses.shift().power);
      }
    }
    if (this.bolt) {
      this.boltLife -= dt;
      // The bolt flickers with the flash and disappears after the last pulse.
      this.material.opacity = Math.min(1, this.flash * 1.6);
      if (this.boltLife <= 0) this.clearBolt();
    }
    this.shared.uFlash.value = this.flash;
    this.light.intensity = this.flash * 3.5;
  }
}
