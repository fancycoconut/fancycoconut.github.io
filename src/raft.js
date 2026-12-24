import * as THREE from 'three';
import { sampleWater } from './waves.js';
import { barkTexture, endGrainTexture, sailTexture, posterTexture, crateTexture } from './textures.js';

const LOGS = 7;
const LOG_R = 0.13;
const LENGTH = 2.7;
const WIDTH = LOGS * LOG_R * 2;
const MAST_X = 0.25;
// The square sail: width at the yard, height, how much narrower the foot is, and how far the foot arches up.
const SAIL = { w: 1.25, h: 1.45, footWidth: 0.88, footArch: 0.07, belly: 0.28 };
const CLOTH_GLOW = 0.4; // share of the light that passes through the sail
const MAX_SAIL_WIND = 5; // storm gusts blow harder, but the cloth is already full
const YARD = { y: LOG_R + 2.0, z: 0.06, r: 0.025, length: 1.4, tilt: 0.06 };
// The wind blows toward +z, so the stays brace the mast from behind and to the side, clear of the sail.
const STAYS = [[-1.2, 0.15, -0.7], [1.2, 0.15, -0.7], [1.25, 0.15, 0]];
const BEAM = { x: 0.95, y: LOG_R + 0.03, r: 0.06 };
// The CV poster, pinned to the sail: size and centre in the sail's own coordinates.
const POSTER = { w: 0.27, h: 0.35, x: 0.3, y: -0.22, gap: 0.008, tapSize: 0.5 };

// Log centres float this far above the mean water surface (logs have radius LOG_R).
const FLOAT_HEIGHT = 0.01;
// How far water may rise above a log centre before the hull is pushed up.
const MAX_SUBMERGE = 0.07;
const SAMPLE_GRID = [];
for (const v of [-1, 0, 1]) for (const u of [-1, -0.5, 0, 0.5, 1]) SAMPLE_GRID.push([u, v]);
// The hull's sides: SAMPLE_GRID indices along each, its outward direction and half length.
const SIDES = [
  { idx: [0, 5, 10], out: [-1, 0], half: WIDTH / 2 },
  { idx: [4, 9, 14], out: [1, 0], half: WIDTH / 2 },
  { idx: [0, 1, 2, 3, 4], out: [0, -1], half: LENGTH / 2 },
  { idx: [10, 11, 12, 13, 14], out: [0, 1], half: LENGTH / 2 },
];
// Closing speed (m/s) between water and hull that starts a splash, and the
// extra speed on top of that which makes a full-strength one.
const IMPACT_MIN = 0.45;
const IMPACT_RANGE = 0.75;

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
    this.halfSize = new THREE.Vector2(LENGTH / 2, WIDTH / 2);
    this.prevRel = SAMPLE_GRID.map(() => 0);
    this.prevHeight = SAMPLE_GRID.map(() => 0);
    this.sideCooldown = SIDES.map(() => 1);
    this.sidePeak = SIDES.map(() => 0);
    this.impacts = []; // waves that struck the hull this frame: { x, z, strength }
    this.sailFill = 0.7; this.vsailFill = 0; // how far the wind fills the sail
    this.flutter = { size: 0, phase: 0 };
    this.surge = 0; // 0..1, how hard the water is working against the hull

    this.buildLogs();
    this.buildMast();
    this.buildSail();
    this.buildPoster();
    this.buildProps();
  }

  buildLogs() {
    const bark = barkTexture();
    const endGrain = endGrainTexture();
    this.ropeMat = new THREE.MeshStandardMaterial({ color: '#c2a56c', roughness: 0.95 });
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
        const ring = new THREE.Mesh(new THREE.TorusGeometry(r + 0.012, 0.018, 6, 16), this.ropeMat);
        ring.rotation.y = Math.PI / 2;
        ring.position.set(bx, 0, z);
        this.root.add(ring);
      }
    }
    // Cross beams on top
    const beamMat = new THREE.MeshStandardMaterial({ map: bark, roughness: 0.9, color: '#8a6a48' });
    for (const bx of [-BEAM.x, BEAM.x]) {
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(BEAM.r, BEAM.r, WIDTH + 0.15, 10), beamMat);
      beam.rotation.x = Math.PI / 2;
      beam.position.set(bx, BEAM.y, 0);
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

    // The yard and the sail hanging from it tilt together.
    this.rig = new THREE.Group();
    this.rig.position.set(MAST_X - 0.02, YARD.y, YARD.z);
    this.rig.rotation.z = YARD.tilt;
    const yard = new THREE.Mesh(new THREE.CylinderGeometry(YARD.r, YARD.r, YARD.length, 8), mat);
    yard.rotation.z = Math.PI / 2;
    this.rig.add(yard);
    this.root.add(this.rig);

    for (const end of STAYS) this.addRope(this.mastTop, new THREE.Vector3(...end));
  }

  addRope(from, to, radius = 0.007) {
    const along = new THREE.Vector3().subVectors(to, from);
    const rope = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, along.length(), 5), this.ropeMat);
    rope.position.copy(from).addScaledVector(along, 0.5);
    rope.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), along.normalize());
    this.root.add(rope);
  }

  buildSail() {
    const geo = new THREE.PlaneGeometry(SAIL.w, SAIL.h, 24, 24);
    const p = geo.attributes.position;
    for (let v = 0; v < p.count; v++) {
      const across = p.getX(v) / (SAIL.w / 2); // -1..1
      const down = 0.5 - p.getY(v) / SAIL.h;
      const arch = SAIL.footArch * (1 - across * across) * down ** 4;
      p.setXY(v, across * sailHalfWidth(down), p.getY(v) + arch);
    }
    this.sailBase = new Float32Array(p.array);
    this.sailGeo = geo;
    const mat = new THREE.MeshStandardMaterial({ map: sailTexture(), roughness: 0.95, side: THREE.DoubleSide });
    letLightThrough(mat);
    this.sail = new THREE.Mesh(geo, mat);
    this.sail.position.set(0, -SAIL.h / 2 - YARD.r, 0.015);
    this.rig.add(this.sail);
    this.lashSailToYard();
    this.tieDownCorners();
  }

  lashSailToYard() {
    const loop = new THREE.TorusGeometry(YARD.r + 0.012, 0.006, 5, 12);
    const count = 9;
    for (let i = 0; i < count; i++) {
      const lashing = new THREE.Mesh(loop, this.ropeMat);
      lashing.rotation.y = Math.PI / 2;
      lashing.position.set((i / (count - 1) - 0.5) * (SAIL.w - 0.04), -0.012, 0.004);
      this.rig.add(lashing);
    }
  }

  // Ropes from the foot of the sail to the cross beams hold it against the wind.
  tieDownCorners() {
    this.rig.updateMatrix();
    this.sail.updateMatrix();
    for (const side of [-1, 1]) {
      const corner = new THREE.Vector3(side * sailHalfWidth(1), -SAIL.h / 2, 0)
        .applyMatrix4(this.sail.matrix)
        .applyMatrix4(this.rig.matrix);
      const knot = new THREE.Mesh(new THREE.TorusGeometry(BEAM.r + 0.006, 0.012, 6, 14), this.ropeMat);
      knot.position.set(side * BEAM.x, BEAM.y, 0);
      this.root.add(knot);
      this.addRope(corner, new THREE.Vector3(side * BEAM.x, BEAM.y + BEAM.r, 0));
    }
  }

  buildPoster() {
    this.posterGeo = new THREE.PlaneGeometry(POSTER.w, POSTER.h, 8, 10);
    // It bends with the sail, so give raycasts a sphere that covers it at full belly.
    this.posterGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(0, 0, 0.15), 0.4);
    const map = posterTexture();
    this.posterMat = new THREE.MeshStandardMaterial({ map, roughness: 0.9, emissive: '#ffffff', emissiveMap: map, emissiveIntensity: 0 });
    letLightThrough(this.posterMat);
    const poster = new THREE.Mesh(this.posterGeo, this.posterMat);
    poster.position.set(POSTER.x, POSTER.y, POSTER.gap);
    this.sail.add(poster);
    // The poster is small on purpose; an unseen pane around it keeps it easy to tap.
    const tapArea = new THREE.Mesh(new THREE.PlaneGeometry(POSTER.tapSize, POSTER.tapSize), new THREE.MeshBasicMaterial({ visible: false }));
    tapArea.position.z = 0.15;
    poster.add(tapArea);
    this.ctx.clickables.add(poster, {
      url: this.ctx.config.cvUrl,
      label: 'My CV',
      onHover: (on) => { this.posterHover = on; },
    });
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
    ctx.clickables.add(lantern, {
      url: ctx.config.githubUrl,
      label: 'GitHub',
      onHover: (on) => { this.lanternHover = on; },
    });
    this.lanternGlow = 0; // 0..1, eases in while the lantern is hovered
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
      const { height, normal } = sampleWater(wx, wz);
      // Uphill slope of the water in raft space: a wave front rises towards where it comes from.
      const ux = -normal.x / normal.y;
      const uz = -normal.z / normal.y;
      return [lx, lz, height, ux * cy - uz * sy, ux * sy + uz * cy];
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
    const step = (val, vel, target, k, c) => spring(val, vel, target, k, c, dt);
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

    this.root.position.y = this.y;
    this.root.rotation.z = this.pitch;
    this.root.rotation.x = this.roll;

    this.strikeHull(dt, samples, cy, sy);

    this.catchWind(dt, env.wind);
    this.updateSail();

    // Lantern
    const flicker = 0.85 + Math.sin(t * 13) * 0.06 + Math.sin(t * 7.3) * 0.05 + Math.random() * 0.04;
    this.lanternLight.intensity = 3.2 * env.night * flicker;
    this.lanternGlow += ((this.lanternHover ? 1 : 0) - this.lanternGlow) * Math.min(dt * 8, 1);
    this.glassMat.emissiveIntensity = 0.05 + 1.6 * env.night * flicker + 0.7 * this.lanternGlow;
    this.flameMat.opacity = Math.min(1, 0.15 + env.night * 1.2);
    this.flame.scale.set(1, 2.2 * flicker, 1);

    const glow = this.crateHover ? 0.35 + Math.sin(t * 6) * 0.1 : 0;
    for (const m of this.crateMats) m.emissiveIntensity += (glow - m.emissiveIntensity) * Math.min(dt * 8, 1);
    const posterGlow = this.posterHover ? 0.16 + Math.sin(t * 6) * 0.04 : 0;
    this.posterMat.emissiveIntensity += (posterGlow - this.posterMat.emissiveIntensity) * Math.min(dt * 8, 1);
  }

  // Find waves running into the sides of the hull and throw up spray there.
  strikeHull(dt, samples, cy, sy) {
    this.impacts.length = 0;
    const closing = samples.map(([lx, lz, wh], i) => {
      const rel = wh - (this.y + Math.sin(this.pitch) * lx - Math.sin(this.roll) * lz);
      const rise = (rel - this.prevRel[i]) / Math.max(dt, 1e-3);
      this.prevRel[i] = rel;
      return rise;
    });
    const lift = samples.map(([, , wh], i) => (wh - this.prevHeight[i]) / Math.max(dt, 1e-3));
    samples.forEach(([, , wh], i) => { this.prevHeight[i] = wh; });
    let peak = 0;
    SIDES.forEach(({ idx, out, half }, s) => {
      this.sideCooldown[s] -= dt;
      let speed = 0;
      let at = idx[0];
      for (const i of idx) {
        const facing = samples[i][3] * out[0] + samples[i][4] * out[1];
        const v = closing[i] + Math.max(facing, 0) * 1.5;
        if (facing > 0 && v > speed) { speed = v; at = i; }
      }
      peak = Math.max(peak, speed);
      if (this.sideCooldown[s] > 0) return;
      // Wait for the hit to pass its peak, so the splash matches its full force.
      const top = this.sidePeak[s];
      if (speed > top) this.sidePeak[s] = speed;
      if (top < IMPACT_MIN || speed > top * 0.92) return;
      this.sidePeak[s] = 0;
      const strength = Math.min((top - IMPACT_MIN) / IMPACT_RANGE, 1) ** 0.8;
      this.sideCooldown[s] = 1.4 + Math.random() * 1.6;

      const [lx, lz, height] = samples[at];
      const px = this.root.position.x + lx * cy + lz * sy;
      const pz = this.root.position.z - lx * sy + lz * cy;
      const nx = out[0] * cy + out[1] * sy;
      const nz = -out[0] * sy + out[1] * cy;
      this.ctx.splash.surge({
        x: px + nx * 0.08, y: height, z: pz + nz * 0.08, nx, nz, strength,
        lift: THREE.MathUtils.clamp(lift[at], 0, 3),
        width: half * (0.35 + 0.5 * strength),
      });
      this.impacts.push({ x: px + nx * 0.25, z: pz + nz * 0.25, strength });
    });
    // Rises at once when a wave hits, drains away slowly.
    const goal = Math.min(peak / (IMPACT_MIN + IMPACT_RANGE), 1);
    this.surge += (goal - this.surge) * Math.min(dt * (goal > this.surge ? 9 : 0.9), 1);
  }

  // Light air barely lifts the cloth, a storm holds it full and makes it flap.
  catchWind(dt, windNow) {
    const wind = Math.min(windNow, MAX_SAIL_WIND);
    const sway = 1 + Math.sin(this.time * 0.4) * 0.15 + Math.sin(this.time * 1.7) * 0.06;
    const fill = 1.15 * (1 - Math.exp(-wind)) * sway;
    // Underdamped, so the sail snaps when a gust hits.
    [this.sailFill, this.vsailFill] = spring(this.sailFill, this.vsailFill, fill, 60, 7, dt);
    this.flutter.size = 0.009 + 0.01 * wind;
    this.flutter.phase += (3.5 + 2 * wind) * dt; // summed up, so a change in wind never makes it jump
  }

  updateSail() {
    const p = this.sailGeo.attributes.position;
    const base = this.sailBase;
    for (let v = 0; v < p.count; v++) {
      const x = base[v * 3];
      const y = base[v * 3 + 1];
      p.setXYZ(v, x, y, this.sailDepth(x, y));
    }
    p.needsUpdate = true;
    this.sailGeo.computeVertexNormals();
    this.updatePoster();
  }

  updatePoster() {
    const p = this.posterGeo.attributes.position;
    for (let v = 0; v < p.count; v++) {
      p.setZ(v, this.sailDepth(p.getX(v) + POSTER.x, p.getY(v) + POSTER.y));
    }
    p.needsUpdate = true;
    this.posterGeo.computeVertexNormals();
  }

  // How far the wind pushes the sail out at a point on it. The top edge is lashed to the yard
  // and the bottom corners are tied down, so none of those move.
  sailDepth(x, y) {
    const down = THREE.MathUtils.clamp(0.5 - y / SAIL.h, 0, 1); // 0 at the yard, 1 at the foot
    const across = THREE.MathUtils.clamp(x / sailHalfWidth(down), -1, 1);
    const middle = Math.cos((Math.PI / 2) * across) * Math.sin(Math.PI * 0.85 * down);
    const sides = 0.2 * Math.sin(Math.PI * down); // the free edges curve out a little too
    const loose = down * (1 - (across * down) ** 4);
    const flap = 0.7 + 0.6 * across * across; // strongest along the free edges
    const ripple = Math.sin(this.flutter.phase + across * 3.5 + down * 4) * this.flutter.size * flap * loose;
    return (middle + sides) * SAIL.belly * this.sailFill + ripple;
  }
}

// One step of a damped spring; returns the new value and velocity.
function spring(value, velocity, target, stiffness, damping, dt) {
  const v = velocity + (stiffness * (target - value) - damping * velocity) * dt;
  return [value + v * dt, v];
}

// Thin cloth and paper glow when the sun or the lantern is behind them.
function letLightThrough(material) {
  const diffuse = 'reflectedLight.directDiffuse += irradiance * BRDF_Lambert( material.diffuseColor );';
  const fromBehind = 'saturate( - dot( geometryNormal, directLight.direction ) ) * directLight.color';
  const lights = THREE.ShaderChunk.lights_physical_pars_fragment.replace(diffuse, `${diffuse}
	reflectedLight.directDiffuse += ${CLOTH_GLOW} * ${fromBehind} * BRDF_Lambert( material.diffuseColor );`);
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_physical_pars_fragment>', lights);
  };
}

function sailHalfWidth(down) {
  return (SAIL.w / 2) * THREE.MathUtils.lerp(1, SAIL.footWidth, down);
}
