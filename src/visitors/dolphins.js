import * as THREE from 'three';
import { sampleWater } from '../waves.js';
import { SkyLight } from '../skylight.js';
import { createDolphin, prepareDolphins } from './dolphinModel.js';

// A pod passing by: long low leaps, and quiet rolls at the surface to breathe.

const G = 9.81;
const CRUISE = -0.45; // depth of the body's middle just before it breaks the surface
const DROP = 0, MIST = 1; // kinds of spray, see splash.js
const rand = (a, b) => a + Math.random() * (b - a);
const smooth = THREE.MathUtils.smoothstep;

// The dolphin's height against time: arcs through the air (or just breaking the surface) joined by
// dives, meeting at matching speeds so the path never kinks.
class Path {
  constructor() {
    this.arcs = [];
    this.up = 0; // speed it came out of the last arc with
    this.end = -rand(2, 3.2);
    this.leaps = Math.random() < 0.7;
  }

  extend(t) {
    while (this.end < t) {
      // Mostly runs of the same thing, now and then a change.
      if (Math.random() < 0.3) this.leaps = !this.leaps;
      const h = this.leaps ? rand(1.45, 2.25) : rand(0.4, 0.5);
      const T = this.leaps ? Math.sqrt((8 * h) / G) : rand(0.95, 1.15); // free fall in a leap
      const v = (4 * h) / T;
      const dive = this.leaps ? rand(1.1, 1.7) : rand(1.0, 1.5);
      this.arcs.push({ t0: this.end, T: dive, v0: -this.up, v1: v }, { t0: this.end + dive, T, h, v, leap: this.leaps, roll: this.leaps ? rand(-0.45, 0.45) : 0 });
      this.up = v;
      this.end += dive + T;
    }
    while (this.arcs.length && this.arcs[0].t0 + this.arcs[0].T < t - 4) this.arcs.shift();
  }

  piece(t) { return this.arcs.find((a) => t < a.t0 + a.T) ?? this.arcs.at(-1); }

  // Height above the water, and climbing speed.
  at(t) {
    const a = this.piece(t), u = THREE.MathUtils.clamp((t - a.t0) / a.T, 0, 1);
    if (a.h) return [CRUISE + 4 * a.h * u * (1 - u), a.v * (1 - 2 * u)];
    return [
      CRUISE + a.T * (u * (1 - u) * (1 - u) * a.v0 - u * u * (1 - u) * a.v1),
      (1 - 4 * u + 3 * u * u) * a.v0 + (3 * u * u - 2 * u) * a.v1,
    ];
  }
}

class Pod {
  constructor(ctx) {
    this.ctx = ctx;
    this.dir = Math.random() < 0.5 ? 1 : -1;
    this.t = 0;
    this.dolphins = [];
    this.gone = false;
    this.failed = false;
    prepareDolphins().then(() => { if (!this.gone) this.gather(); }).catch((err) => { console.warn(err); this.failed = true; });
  }

  gather() {
    const { ctx, dir } = this;
    this.sky = new SkyLight(ctx.renderer, ctx.scene, 4);
    const common = Math.random() < 0.5;
    const z = -rand(18.5, 30);
    this.end = ctx.viewHalfWidth(z - 2) + 5;
    const count = 3 + Math.floor(Math.random() * 3);
    const speed = rand(6, 7);
    for (let i = 0; i < count; i++) {
      const calf = i === 1 && Math.random() < 0.6; // keeps close beside the first one
      const model = createDolphin(common);
      const size = calf ? 0.62 : rand(0.92, 1.12);
      model.group.scale.setScalar(size);
      model.group.rotation.order = 'YZX';
      ctx.scene.add(model.group);
      this.sky.attach(model.group, 0.8);
      const mother = calf && this.dolphins[0];
      this.dolphins.push({
        model, size, speed,
        path: mother ? mother.path : new Path(),
        lag: mother ? 0.18 : 0,
        x: mother ? mother.x - dir * 0.7 : -dir * (this.end + i * rand(1.4, 2.6)),
        z: mother ? mother.z + 0.85 : z + ((i % 3) - 1) * 1.7 + rand(-0.4, 0.4),
        beat: rand(0, 6), water: null, wasOut: false, spray: 0, drip: 0, roll: 0,
      });
    }
  }

  spray(d, x, y, z, climb, dt) {
    // Where the body cuts the surface: a sheet of fine drops, heavier on the way down.
    const hit = climb < 0 ? 1 : 0.55;
    d.spray += dt * Math.min(Math.abs(climb), 6) * 260 * hit * d.size;
    const s = this.ctx.splash;
    for (; d.spray > 1; d.spray--) {
      const a = Math.random() * Math.PI * 2, out = rand(0.2, 1.7) * hit;
      const up = Math.abs(climb) * rand(0.1, 0.35 + 0.5 * Math.random()) * hit + 0.5;
      const px = x + Math.cos(a) * 0.2 * d.size, pz = z + Math.sin(a) * 0.2 * d.size;
      if (Math.random() < 0.1) s.spawn(MIST, px, y, pz, Math.cos(a) * out + this.dir, up * 0.7, Math.sin(a) * out, rand(0.25, 0.7), rand(0.5, 1));
      else s.spawn(DROP, px, y, pz, Math.cos(a) * out + this.dir * 1.6, up, Math.sin(a) * out, 0.018 + Math.random() ** 2 * 0.07, rand(0.5, 1));
    }
  }

  // The breath: a quick plume of vapour that hangs and drifts.
  blow(d, x, y, z) {
    for (let i = 0; i < 16; i++) {
      this.ctx.splash.spawn(MIST, x + rand(-0.04, 0.04), y + i * 0.02, z + rand(-0.04, 0.04),
        this.dir * d.speed * 0.35 + rand(-0.3, 0.3), rand(1.6, 4.2) * d.size, rand(-0.3, 0.3), rand(0.12, 0.34), rand(0.6, 1.3));
    }
  }

  update(dt, env) {
    if (!this.dolphins.length) return !this.failed; // still being modelled
    this.t += dt;
    this.sky.update(dt);
    let alive = false;
    for (const d of this.dolphins) {
      const { model, path, size, speed } = d;
      d.x += this.dir * speed * dt;
      const t = this.t - d.lag;
      path.extend(this.t + 1);
      const [rel, climb] = path.at(t);
      const level = sampleWater(d.x, d.z).height;
      // Follow the swell, but not every ripple.
      d.water = d.water === null ? level : THREE.MathUtils.lerp(d.water, level, 1 - Math.exp(-dt * 5));
      const y = d.water + (rel - CRUISE) * (size < 0.8 ? 0.8 : 1) + CRUISE * Math.min(size, 1);

      // Every part of the body passes through the same path, so the spine bends along the arc.
      const pitch = (x) => Math.atan2(path.at(t + (x * size) / speed)[1], speed);
      const airborne = smooth(rel, -0.1, 0.5);
      const piece = path.piece(t);
      // Tail strokes run back along the spine as a wave, hardest while driving up to a leap, still in the air.
      const effort = (1 - 0.92 * airborne) * (0.65 + 0.6 * smooth(climb, 0, 5));
      d.beat += dt * (9 + 6 * effort);
      const here = pitch(0);
      const { joints, rootIndex } = model;
      const stroke = (i) => Math.sin(d.beat - i * 0.75) * effort * [0, 0, 0, 0.03, 0.07, 0.12, 0.17, 0.3][i];
      let prev = here;
      for (let i = rootIndex + 1; i < joints.length; i++) {
        const a = pitch(joints[i].x - 0.09);
        // Bones here point backwards, so a tail that lags the path hangs the right way.
        joints[i].bone.rotation.z = (a - prev) * 0.85 + stroke(i);
        prev = a;
      }
      prev = here;
      for (let i = rootIndex - 1; i >= 0; i--) {
        const a = pitch(joints[i].x + 0.13);
        joints[i].bone.rotation.z = (a - prev) * 0.55 - Math.sin(d.beat) * effort * 0.02;
        prev = a;
      }
      d.roll = THREE.MathUtils.lerp(d.roll, piece.h ? piece.roll : 0, 1 - Math.exp(-dt * 4));
      model.pecs.forEach((p, i) => {
        const s = i ? -1 : 1;
        p.rotation.set(s * (0.25 - 0.4 * airborne + Math.sin(d.beat * 0.5) * 0.05), s * -0.2 * airborne, 0.15 * airborne);
      });
      model.group.position.set(d.x, y, d.z);
      model.group.rotation.set(d.roll * this.dir, this.dir > 0 ? 0 : Math.PI, here);
      model.sheen.value = 1 - env.night;

      if (Math.abs(d.x) < this.end) {
        // Find where the body meets the surface, if it does.
        const point = (s) => [d.x + this.dir * s * size * Math.cos(here), y + path.at(t + (s * size) / speed)[0] - rel];
        let last = null, cut = null;
        for (let s = 1; s >= -1.15; s -= 0.215) {
          const [px, py] = point(s);
          const over = py - level;
          if (last && (over > 0) !== (last.over > 0)) cut = { x: (px + last.x) / 2 };
          last = { x: px, over };
        }
        if (cut && Math.abs(climb) > 1.2) this.spray(d, cut.x, level, d.z, climb, dt);
        else if (cut) this.spray(d, cut.x, level, d.z, 0.7, dt);
        // Water streaming off the flukes and belly on the way up.
        if (piece.leap && climb > -1 && rel > 0) {
          d.drip += dt * 90;
          for (; d.drip > 1; d.drip--) {
            const [px, py] = point(rand(-1.1, 0.5));
            this.ctx.splash.spawn(DROP, px, py - 0.12 * size, d.z + rand(-0.12, 0.12), this.dir * speed * 0.7 + rand(-0.4, 0.4), climb * 0.6 + rand(-0.6, 0.2), rand(-0.3, 0.3), 0.01 + Math.random() ** 2 * 0.025, rand(0.4, 0.8));
          }
        }
        const [hx, hy] = point(0.6);
        const out = hy + 0.15 * size > level;
        if (out && !d.wasOut) this.blow(d, hx, hy + 0.17 * size, d.z);
        d.wasOut = out;
      }
      if (d.x * this.dir < this.end + 2) alive = true;
    }
    return alive;
  }

  dispose() {
    this.gone = true;
    for (const d of this.dolphins) {
      this.ctx.scene.remove(d.model.group);
      d.model.dispose();
    }
    this.sky?.dispose();
  }
}

export default {
  id: 'dolphins',
  weight: 1.4,
  canAppear: (env) => env.weather !== 'storm',
  create: (ctx) => new Pod(ctx),
};
