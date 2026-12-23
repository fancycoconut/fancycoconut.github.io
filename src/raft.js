import * as THREE from 'three';
import { sampleWater } from './waves.js';
import { barkTexture, endGrainTexture, sailTexture, crateTexture } from './textures.js';

const LOGS = 7;
const LOG_R = 0.13;
const LENGTH = 2.7;
const WIDTH = LOGS * LOG_R * 2;
const MAST_X = 0.25;

// Log centres float this far above the mean water surface (logs have radius LOG_R).
const FLOAT_HEIGHT = 0.04;
// How far water may rise above a log centre before the hull is pushed up.
const MAX_SUBMERGE = 0.07;
const SAMPLE_GRID = [];
for (const v of [-1, 0, 1]) for (const u of [-1, -0.5, 0, 0.5, 1]) SAMPLE_GRID.push([u, v]);
// Indices of the four corners in SAMPLE_GRID: (-1,-1) (1,-1) (-1,1) (1,1).
const CORNER_IDX = [0, 4, 10, 14];

export class Raft {
  constructor(ctx) {
    this.ctx = ctx;
    this.root = new THREE.Group();
    this.root.rotation.order = 'YXZ';
    ctx.scene.add(this.root);

    this.y = 0; this.vy = 0;
    this.pitch = 0; this.vpitch = 0;
    this.roll = 0; this.vroll = 0;
    this.baseYaw = 0.32;
    this.time = 0;
    this.prevRel = [0, 0, 0, 0];
    this.splashCooldown = [0, 0, 0, 0];

    this.buildLogs();
    this.buildMast();
    this.buildSail();
    this.buildProps();
  }

  buildLogs() {
    const bark = barkTexture();
    const endGrain = endGrainTexture();
    const ropeMat = new THREE.MeshStandardMaterial({ color: '#c2a56c', roughness: 0.95 });
    for (let i = 0; i < LOGS; i++) {
      const r = LOG_R * (0.9 + Math.random() * 0.18);
      const len = LENGTH * (0.92 + Math.random() * 0.12);
      const geo = new THREE.CylinderGeometry(r, r * 0.95, len, 14, 1);
      // Make each log slightly irregular.
      const p = geo.attributes.position;
      for (let v = 0; v < p.count; v++) {
        const y = p.getY(v);
        const wob = 1 + Math.sin(y * 3.1 + i * 2) * 0.04;
        p.setX(v, p.getX(v) * wob);
        p.setZ(v, p.getZ(v) * wob);
      }
      geo.computeVertexNormals();
      geo.rotateZ(Math.PI / 2);
      const map = bark.clone();
      map.needsUpdate = true;
      map.offset.set(Math.random(), Math.random());
      const mats = [
        new THREE.MeshStandardMaterial({ map, roughness: 0.92, color: new THREE.Color().setHSL(0.07, 0.35, 0.42 + Math.random() * 0.1) }),
        new THREE.MeshStandardMaterial({ map: endGrain, roughness: 0.9 }),
        new THREE.MeshStandardMaterial({ map: endGrain, roughness: 0.9 }),
      ];
      const log = new THREE.Mesh(geo, mats);
      const z = -WIDTH / 2 + LOG_R + i * LOG_R * 2;
      log.position.set((Math.random() - 0.5) * 0.12, 0, z);
      this.root.add(log);

      for (const bx of [-0.95, 0.95]) {
        const ring = new THREE.Mesh(new THREE.TorusGeometry(r + 0.012, 0.018, 6, 16), ropeMat);
        ring.rotation.y = Math.PI / 2;
        ring.position.set(bx, 0, z);
        this.root.add(ring);
      }
    }
    // Cross beams on top
    const beamMat = new THREE.MeshStandardMaterial({ map: bark, roughness: 0.9, color: '#8a6a48' });
    for (const bx of [-0.95, 0.95]) {
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, WIDTH + 0.15, 10), beamMat);
      beam.rotation.x = Math.PI / 2;
      beam.position.set(bx, LOG_R + 0.03, 0);
      this.root.add(beam);
    }
  }

  buildMast() {
    const mat = new THREE.MeshStandardMaterial({ color: '#6b4a2b', roughness: 0.85 });
    const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.05, 2.2, 10), mat);
    mast.position.set(MAST_X, LOG_R + 1.1, 0);
    mast.rotation.z = 0.04;
    this.root.add(mast);
    this.mastTop = new THREE.Vector3(MAST_X - 0.04, LOG_R + 2.15, 0);

    const yard = new THREE.Mesh(new THREE.CylinderGeometry(0.025, 0.025, 1.4, 8), mat);
    yard.rotation.z = Math.PI / 2 + 0.06;
    yard.position.set(MAST_X - 0.02, LOG_R + 2.0, 0.05);
    this.root.add(yard);

    // Guy ropes
    const ropeMat = new THREE.LineBasicMaterial({ color: '#8f7a55' });
    const top = new THREE.Vector3(MAST_X - 0.04, LOG_R + 2.1, 0);
    for (const end of [[-1.2, 0.15, 0.7], [-1.2, 0.15, -0.7], [1.25, 0.15, 0.0]]) {
      const g = new THREE.BufferGeometry().setFromPoints([top, new THREE.Vector3(...end)]);
      this.root.add(new THREE.Line(g, ropeMat));
    }
  }

  buildSail() {
    const w = 1.25;
    const h = 1.45;
    const geo = new THREE.PlaneGeometry(w, h, 14, 14);
    const p = geo.attributes.position;
    this.sailBase = new Float32Array(p.array);
    // Taper the bottom slightly, like a lug sail.
    for (let v = 0; v < p.count; v++) {
      const y = p.getY(v);
      const t = (y + h / 2) / h;
      this.sailBase[v * 3] = p.getX(v) * (0.88 + 0.12 * t);
    }
    this.sailGeo = geo;
    const mat = new THREE.MeshStandardMaterial({ map: sailTexture(), roughness: 0.95, side: THREE.DoubleSide });
    this.sail = new THREE.Mesh(geo, mat);
    this.sail.position.set(MAST_X - 0.02, LOG_R + 2.0 - h / 2 - 0.03, 0.09);
    this.root.add(this.sail);
    this.sailH = h;
    this.sailW = w;
  }

  buildProps() {
    const ctx = this.ctx;
    // LinkedIn crate
    const plain = crateTexture(false);
    const logo = crateTexture(true);
    const m = (map) => new THREE.MeshStandardMaterial({ map, roughness: 0.85, emissive: '#3b7fd0', emissiveIntensity: 0 });
    this.crateMats = [m(logo), m(plain), m(logo), m(plain), m(logo), m(plain)];
    const crate = new THREE.Mesh(new THREE.BoxGeometry(0.26, 0.24, 0.26), this.crateMats);
    crate.position.set(-0.9, LOG_R + 0.15, 0.42);
    crate.rotation.y = -0.2;
    this.root.add(crate);
    this.crate = crate;
    ctx.clickables.add(crate, {
      url: ctx.config.linkedinUrl,
      label: 'LinkedIn',
      onHover: (on) => { this.crateHover = on; },
    });

    // Coiled rope
    const coil = new THREE.Mesh(
      new THREE.TorusGeometry(0.14, 0.04, 8, 20),
      new THREE.MeshStandardMaterial({ color: '#b59a62', roughness: 1 }),
    );
    coil.rotation.x = Math.PI / 2;
    coil.position.set(0.95, LOG_R + 0.06, -0.35);
    this.root.add(coil);

    // Oil (hurricane) lantern standing on the deck; lit at night.
    const lantern = new THREE.Group();
    const tin = new THREE.MeshStandardMaterial({ color: '#7a1f1a', roughness: 0.45, metalness: 0.5 });
    const brass = new THREE.MeshStandardMaterial({ color: '#b8893a', roughness: 0.35, metalness: 0.85 });
    const wire = new THREE.MeshStandardMaterial({ color: '#3a3330', roughness: 0.5, metalness: 0.7 });
    // Fuel fount
    const fount = new THREE.Mesh(new THREE.LatheGeometry(
      [[0, 0], [0.09, 0], [0.1, 0.03], [0.095, 0.07], [0.05, 0.09], [0, 0.09]].map(([r, y]) => new THREE.Vector2(r, y)), 16), tin);
    // Glass globe
    this.glassMat = new THREE.MeshPhysicalMaterial({
      color: '#fff1d6', emissive: '#ff9a3c', emissiveIntensity: 0, roughness: 0.08,
      transparent: true, opacity: 0.45, side: THREE.DoubleSide, depthWrite: false,
    });
    const globe = new THREE.Mesh(new THREE.LatheGeometry(
      [[0.035, 0], [0.07, 0.04], [0.078, 0.1], [0.065, 0.16], [0.035, 0.19]].map(([r, y]) => new THREE.Vector2(r, y)), 18), this.glassMat);
    globe.position.y = 0.09;
    // Flame
    this.flameMat = new THREE.MeshBasicMaterial({ color: '#ffd27a', transparent: true, opacity: 0 });
    this.flame = new THREE.Mesh(new THREE.SphereGeometry(0.018, 8, 8), this.flameMat);
    this.flame.scale.set(1, 2.2, 1);
    this.flame.position.y = 0.16;
    const burner = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.035, 0.03, 10), brass);
    burner.position.y = 0.11;
    // Top cap, chimney and bail handle
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.08, 0.04, 14), tin);
    cap.position.y = 0.3;
    const chimney = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, 0.05, 10), tin);
    chimney.position.y = 0.345;
    const handle = new THREE.Mesh(new THREE.TorusGeometry(0.075, 0.006, 6, 20, Math.PI), wire);
    handle.position.y = 0.32;
    // Side tubes and a wire guard around the globe
    for (const sx of [-1, 1]) {
      const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.008, 0.008, 0.24, 6), tin);
      tube.position.set(sx * 0.095, 0.19, 0);
      lantern.add(tube);
    }
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.004, 0.004, 0.19, 4), wire);
      bar.position.set(Math.cos(a) * 0.083, 0.185, Math.sin(a) * 0.083);
      lantern.add(bar);
    }
    const ring = new THREE.Mesh(new THREE.TorusGeometry(0.082, 0.005, 6, 20), wire);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = 0.19;
    lantern.add(fount, globe, burner, this.flame, cap, chimney, handle, ring);
    lantern.scale.setScalar(1.25);
    lantern.position.set(-0.45, LOG_R + 0.02, -0.3);
    lantern.rotation.y = 0.4;
    this.root.add(lantern);
    this.lanternLight = new THREE.PointLight('#ffa040', 0, 9, 1.6);
    this.lanternLight.position.set(-0.45, LOG_R + 0.22, -0.3);
    this.root.add(this.lanternLight);
  }

  place(x, z) {
    this.root.position.x = x;
    this.root.position.z = z;
  }

  update(dt, env) {
    this.time += dt;
    const t = this.time;
    const yaw = this.baseYaw + Math.sin(t * 0.05) * 0.18 + Math.sin(t * 0.13) * 0.05;
    this.root.rotation.y = yaw;

    // Sample the water over a 5x3 grid covering the whole hull, so short waves
    // passing between the corners are still felt.
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const hx = LENGTH * 0.48;
    const hz = WIDTH * 0.48;
    const samples = SAMPLE_GRID.map(([u, v]) => {
      const lx = u * hx;
      const lz = v * hz;
      const wx = this.root.position.x + lx * cy + lz * sy;
      const wz = this.root.position.z - lx * sy + lz * cy;
      return [lx, lz, sampleWater(wx, wz).height];
    });
    // Least-squares plane through the samples gives height, pitch and roll.
    let sumH = 0, sumHx = 0, sumHz = 0, sumXX = 0, sumZZ = 0;
    for (const [lx, lz, wh] of samples) {
      sumH += wh; sumHx += wh * lx; sumHz += wh * lz; sumXX += lx * lx; sumZZ += lz * lz;
    }
    const avg = sumH / samples.length;
    const targetPitch = Math.atan(sumHx / sumXX);
    const targetRoll = -Math.atan(sumHz / sumZZ);

    // Springs make the raft lag a little behind the water, so waves visibly hit it.
    const step = (val, vel, target, k, c) => {
      vel += (k * (target - val) - c * vel) * dt;
      return [val + vel * dt, vel];
    };
    [this.y, this.vy] = step(this.y, this.vy, avg + FLOAT_HEIGHT, 40, 7);
    [this.pitch, this.vpitch] = step(this.pitch, this.vpitch, targetPitch, 34, 6);
    [this.roll, this.vroll] = step(this.roll, this.vroll, targetRoll, 34, 6);

    // Solid hull: water may wash a little over the logs, never swallow the raft.
    let push = 0;
    for (const [lx, lz, wh] of samples) {
      const deckY = this.y + Math.sin(this.pitch) * lx - Math.sin(this.roll) * lz;
      push = Math.max(push, wh - deckY - MAX_SUBMERGE);
    }
    if (push > 0) {
      this.y += push;
      this.vy = Math.max(this.vy, push / Math.max(dt, 1e-3) * 0.5);
    }

    const h = CORNER_IDX.map((i) => samples[i][2]);
    const corners = CORNER_IDX.map((i) => [samples[i][0], samples[i][1]]);

    this.root.position.y = this.y;
    this.root.rotation.z = this.pitch;
    this.root.rotation.x = this.roll;

    // Splash when water climbs a corner quickly.
    for (let i = 0; i < 4; i++) {
      const [lx, lz] = corners[i];
      const cornerY = this.y + Math.sin(this.pitch) * lx - Math.sin(this.roll) * lz;
      const rel = h[i] - cornerY;
      const rise = (rel - this.prevRel[i]) / Math.max(dt, 1e-3);
      this.prevRel[i] = rel;
      this.splashCooldown[i] -= dt;
      if (rel > 0.05 && rise > 0.35 && this.splashCooldown[i] <= 0) {
        const wx = this.root.position.x + lx * 1.1 * cy + lz * 1.1 * sy;
        const wz = this.root.position.z - lx * 1.1 * sy + lz * 1.1 * cy;
        this.ctx.splash.emit(wx, h[i], wz, 14 + Math.floor(rise * 18), 1.6 + rise * 1.2, 1.2);
        this.splashCooldown[i] = 0.6;
      }
    }

    this.updateSail(t);

    // Lantern
    const flicker = 0.85 + Math.sin(t * 13) * 0.06 + Math.sin(t * 7.3) * 0.05 + Math.random() * 0.04;
    this.lanternLight.intensity = 3.2 * env.night * flicker;
    this.glassMat.emissiveIntensity = 0.05 + 1.6 * env.night * flicker;
    this.flameMat.opacity = Math.min(1, 0.15 + env.night * 1.2);
    this.flame.scale.set(1, 2.2 * flicker, 1);

    const glow = this.crateHover ? 0.35 + Math.sin(t * 6) * 0.1 : 0;
    for (const m of this.crateMats) m.emissiveIntensity += (glow - m.emissiveIntensity) * Math.min(dt * 8, 1);
  }

  updateSail(t) {
    const p = this.sailGeo.attributes.position;
    const base = this.sailBase;
    const gust = 0.75 + Math.sin(t * 0.4) * 0.15 + Math.sin(t * 1.7) * 0.06;
    for (let v = 0; v < p.count; v++) {
      const x = base[v * 3];
      const y = base[v * 3 + 1];
      const u = x / this.sailW + 0.5;
      const w = 1 - (y / this.sailH + 0.5); // 0 at the yard, 1 at the foot
      const belly = Math.sin(Math.PI * Math.min(Math.max(u, 0), 1)) * Math.sin(Math.PI * (0.15 + w * 0.7));
      const ripple = Math.sin(t * 5.5 + u * 7 + w * 4) * 0.025 * w;
      p.setXYZ(v, x, y, belly * 0.28 * gust + ripple);
    }
    p.needsUpdate = true;
    this.sailGeo.computeVertexNormals();
  }
}
