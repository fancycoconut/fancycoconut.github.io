import * as THREE from 'three';
import { sampleWater } from '../waves.js';
import { SkyLight } from '../skylight.js';
import { createWhale, prepareWhale } from './whaleModel.js';
import { breathe, flukeUp, breach, BREACH_LANDS } from './whaleMoves.js';

// A lone humpback passing through: a few breaths, then its tail goes up and it dives. Sometimes it
// comes back in one leap, and breathes and dives once more.

const DROP = 0, MIST = 1; // kinds of spray, see splash.js
const BREACH_CHANCE = 0.7;
const BLOW_SECONDS = 1.05;
const rand = (a, b) => a + Math.random() * (b - a);
const { smoothstep, lerp, clamp, degToRad } = THREE.MathUtils;
const tmp = new THREE.Vector3();

const place = ({ bone, local }) => tmp.copy(local).applyMatrix4(bone.matrixWorld);

// A run of moves along a gently curving course. turn: how far it faces away from the viewer at the
// start and the end, in radians; the course is laid out so that it ends at (endX, endZ).
class Passage {
  constructor(moves, { dir, turn, endX, endZ }) {
    this.moves = moves;
    this.dir = dir;
    this.turn = turn;
    this.seconds = moves.reduce((sum, m) => sum + m.seconds, 0);
    this.x = 0;
    this.z = 0;
    for (let t = 0; t < this.seconds; t += 1 / 30) this.advance(t, 1 / 30);
    this.x = endX - this.x;
    this.z = endZ - this.z;
  }

  away(t) { return lerp(...this.turn, smoothstep(t / this.seconds, 0.3, 0.85)); }

  poseAt(t) {
    let start = 0, i = 0;
    while (i < this.moves.length - 1 && t >= start + this.moves[i].seconds) start += this.moves[i++].seconds;
    return this.moves[i].at(t - start);
  }

  advance(t, dt) {
    const pose = this.poseAt(t), away = this.away(t);
    this.x += this.dir * Math.cos(away) * pose.speed * dt;
    this.z -= Math.sin(away) * pose.speed * dt;
    return pose;
  }

  // Model rotation that points its nose along the course.
  yaw(t) { return this.dir > 0 ? this.away(t) : Math.PI - this.away(t); }
}

class Whale {
  constructor(ctx) {
    this.ctx = ctx;
    this.gone = false;
    this.failed = false;
    this.arrive().catch((err) => { console.warn(err); this.failed = true; });
  }

  async arrive() {
    const { ctx } = this;
    await prepareWhale();
    if (this.gone) return;
    this.model = createWhale();
    this.model.group.rotation.order = 'YZX';
    this.sky = new SkyLight(ctx.renderer, ctx.scene, 4);
    this.sky.attach(this.model.group, 0.8);
    // The skin's shader takes seconds to compile the first time: let that happen off to the side.
    await ctx.renderer.compileAsync(this.model.group, ctx.camera, ctx.scene);
    if (this.gone) {
      this.release();
      return;
    }
    ctx.scene.add(this.model.group);
    this.itinerary = this.plan();
    this.carry = {}; // fractions of a particle owed, by source
    this.startPassage();
  }

  plan() {
    const dir = Math.random() < 0.5 ? 1 : -1;
    // Far enough to fit across a narrow screen, near enough to fill a wide one.
    const distance = clamp(26 / this.ctx.viewHalfWidth(1), rand(42, 50), 78);
    const half = this.ctx.viewHalfWidth(distance);
    const surfacing = (breaths) => ({
      moves: [...Array.from({ length: breaths }, breathe), flukeUp()],
      dir, turn: [degToRad(rand(0, 8)), degToRad(rand(52, 68))], endX: dir * rand(0.1, 0.45) * half, endZ: -distance, rest: rand(4, 7),
    });
    const first = surfacing(Math.random() < 0.5 ? 2 : 3);
    if (Math.random() > BREACH_CHANCE) return [first];
    const leap = { moves: [breach()], leap: true, dir, turn: [degToRad(rand(-12, 22)), degToRad(8)], endX: dir * rand(0, 0.4) * half, endZ: -distance * rand(0.88, 1), rest: 1 };
    return [first, leap, surfacing(1)];
  }

  startPassage() {
    const next = this.itinerary.shift();
    this.t = 0;
    this.level = null;
    this.rest = next?.rest;
    this.leap = !!next?.leap;
    this.landed = false;
    this.blowing = 0;
    this.headOut = false;
    this.tailOut = 0;
    this.previous = [];
    this.passage = next ? new Passage(next.moves, next) : null;
  }

  update(dt, env) {
    if (this.failed) return false;
    if (!this.itinerary) return true; // still being modelled
    if (!this.passage) return false;
    this.sky.update(dt);
    this.model.sheen.value = 1 - env.night;
    this.t += dt;
    if (this.t > this.passage.seconds) {
      this.model.group.visible = false;
      if (this.t > this.passage.seconds + this.rest) this.startPassage();
      return true;
    }
    this.model.group.visible = true;
    const pose = this.passage.advance(this.t, dt);
    this.applyPose(pose, dt);
    this.disturbWater(dt);
    return true;
  }

  applyPose(pose, dt) {
    const { group, spine, rootIndex, flippers } = this.model;
    const { passage, t } = this;
    // So long a body rides the swell and ignores the chop.
    const surface = sampleWater(passage.x, passage.z).height;
    this.level = this.level === null ? surface : lerp(this.level, surface, 1 - Math.exp(-dt * 2));
    group.position.set(passage.x, this.level + pose.y, passage.z);
    const middle = pose.pitch(0);
    group.rotation.set(pose.roll, passage.yaw(t), middle);

    // Each joint turns by the difference in pitch from the one nearer mid-body.
    const bend = (from, to, step) => {
      let last = middle;
      for (let i = from; i !== to; i += step) {
        const beat = step > 0 ? Math.sin(t * 1.5 - i * 0.5) * 0.008 * (i - rootIndex) : 0;
        const pitch = pose.pitch(spine[i].x + step * -0.4) + beat;
        spine[i].bone.rotation.z = pitch - last;
        last = pitch;
      }
    };
    bend(rootIndex - 1, -1, -1);
    bend(rootIndex + 1, spine.length, 1);

    flippers.forEach((bones, i) => {
      const s = i ? -1 : 1;
      const paddle = Math.sin(t * 0.9 + i * 0.4) * 0.07;
      bones[0].rotation.set(-s * (pose.raise + paddle), -s * pose.sweep * 1.15, 0);
      bones[1].rotation.set(-s * (pose.raise * 0.4 + paddle), -s * 0.12, 0);
      bones[2].rotation.set(-s * (pose.raise * 0.35 + paddle * 1.3), -s * 0.1, 0);
    });
    group.updateMatrixWorld(true);
  }

  // How many particles to throw this frame, at a steady rate whatever the frame time.
  due(source, perSecond, dt) {
    const owed = (this.carry[source] ?? 0) + perSecond * dt;
    this.carry[source] = owed % 1;
    return Math.floor(owed);
  }

  disturbWater(dt) {
    this.churn(dt);
    this.breath(dt);
    this.pourOffFlukes(dt);
    if (this.leap) this.leapSpray(dt);
  }

  // Foam and spray wherever the skin cuts the surface.
  churn(dt) {
    const { splash, wakes } = this.ctx;
    const markWake = this.due('wake', 2.2, dt) > 0;
    const violence = this.leap ? 3 : 1;
    let marked = 0;
    this.model.spine.forEach(({ bone, radius }, i) => {
      const { x, y, z } = tmp.setFromMatrixPosition(bone.matrixWorld);
      const before = this.previous[i] ?? { x, y, z };
      this.previous[i] = { x, y, z };
      const over = y - sampleWater(x, z).height;
      if (Math.abs(over) > radius) return;
      const vx = (x - before.x) / dt, vy = (y - before.y) / dt, vz = (z - before.z) / dt;
      const speed = Math.hypot(vx, vy, vz);
      const surface = y - over;
      const waist = Math.sqrt(radius * radius - over * over);
      for (let n = this.due('cut' + i, violence * (14 * speed * waist + 20 * Math.abs(vy)), dt); n > 0; n--) {
        const a = rand(0, Math.PI * 2), out = rand(0.2, 1.1);
        splash.spawn(DROP, x + Math.cos(a) * waist, surface, z + Math.sin(a) * waist,
          vx * 0.5 + Math.cos(a) * out, rand(0.3, 0.8 + speed * 0.45), vz * 0.5 + Math.sin(a) * out,
          rand(0.04, 0.12), rand(0.4, 0.9));
      }
      for (let n = this.due('froth' + i, violence * 1.6 * speed, dt); n > 0; n--) {
        const a = rand(0, Math.PI * 2);
        splash.spawn(MIST, x + Math.cos(a) * waist, surface + 0.1, z + Math.sin(a) * waist, vx * 0.6 + Math.cos(a), rand(0.4, 0.5 + speed * 0.4), vz * 0.6 + Math.sin(a), rand(0.35, 0.9), rand(0.5, 1.1));
      }
      wakes.collar(x, z, waist + 0.45 + 0.1 * speed * violence, 0.9);
      if (markWake && i % 3 === 0 && marked++ < 2) wakes.add({ x, z, from: waist * 0.9, to: waist * 1.5 + 1, density: 0.8, seconds: 4 });
    });
  }

  // The blow: a bushy plume, twice a person's height, shot out as the nostrils clear the water.
  breath(dt) {
    const { x, y, z } = place(this.model.blowhole);
    const out = y > sampleWater(x, z).height + 0.05;
    if (out && !this.headOut) this.blowing = BLOW_SECONDS * (this.leap ? 0.4 : 1);
    this.headOut = out;
    if (this.blowing <= 0) return;
    const force = smoothstep(this.blowing, 0, BLOW_SECONDS * 0.8);
    this.blowing -= dt;
    const { splash } = this.ctx;
    for (let n = this.due('blow', 260 * force + 40, dt); n > 0; n--) {
      const up = rand(4, 13) * (0.35 + 0.65 * force);
      splash.spawn(MIST, x + rand(-0.1, 0.1), y + rand(0, 0.3), z + rand(-0.1, 0.1),
        this.passage.dir * 1.6 + rand(-1, 1), up, rand(-1, 1), rand(0.5, 1.15), rand(1.3, 2.8));
    }
    for (let n = this.due('spit', 90 * force, dt); n > 0; n--) {
      splash.spawn(DROP, x, y + 0.1, z, this.passage.dir * 1.6 + rand(-1.2, 1.2), rand(2.5, 7), rand(-1.2, 1.2), rand(0.03, 0.07), rand(0.5, 1.1));
    }
  }

  // Curtains of water running off the raised tail, thinning as it drains.
  pourOffFlukes(dt) {
    const { splash, wakes } = this.ctx;
    const points = this.model.flukeEdge.map((p) => place(p).clone());
    const middle = points[points.length >> 1];
    const up = middle.y - sampleWater(middle.x, middle.z).height;
    if (up < 0.4) {
      if (this.tailOut > 1 && !this.leap) wakes.add({ x: middle.x, z: middle.z, from: 1.6, to: 5, density: -0.95, seconds: 22 });
      this.tailOut = 0;
      return;
    }
    this.tailOut += dt;
    const flow = 190 * Math.exp(-this.tailOut * 0.55);
    for (let n = this.due('pour', flow * points.length / 4, dt); n > 0; n--) {
      const i = Math.floor(rand(0, points.length - 1));
      tmp.lerpVectors(points[i], points[i + 1], Math.random());
      splash.spawn(DROP, tmp.x, tmp.y, tmp.z, rand(-0.25, 0.25), rand(-1, 0.2), rand(-0.25, 0.25), rand(0.03, 0.07), rand(0.5, 1));
    }
  }

  leapSpray(dt) {
    if (this.t >= BREACH_LANDS && !this.landed) {
      this.landed = true;
      this.crash();
    }
    if (this.landed) {
      this.collapse(dt);
      return;
    }
    // Water streaming off the body on the way up.
    const { spine } = this.model;
    for (let n = this.due('stream', 420, dt); n > 0; n--) {
      const { bone, radius } = spine[Math.floor(rand(0, spine.length))];
      const { x, y, z } = tmp.setFromMatrixPosition(bone.matrixWorld);
      if (y < this.level) continue;
      const a = rand(0, Math.PI * 2);
      this.ctx.splash.spawn(DROP, x + Math.cos(a) * radius, y + rand(-0.5, 0.5), z + Math.sin(a) * radius,
        Math.cos(a) * rand(0.2, 1.4) + this.passage.dir, rand(-1, 2.2), Math.sin(a) * rand(0.2, 1.4), rand(0.03, 0.09), rand(0.6, 1.2));
    }
  }

  // Thirty tonnes landing: walls of water thrown out to both sides along its whole length.
  crash() {
    const { splash, wakes } = this.ctx;
    const yaw = this.passage.yaw(this.t);
    const ahead = { x: Math.cos(yaw), z: -Math.sin(yaw) }, aside = { x: Math.sin(yaw), z: Math.cos(yaw) };
    const { x: cx, z: cz } = this.passage;
    const throwFrom = (kind, size, seconds, power) => {
      const along = (Math.random() + Math.random() - 1) * 7.5, side = Math.random() < 0.5 ? 1 : -1;
      const strength = power * (1 - 0.055 * Math.abs(along)) * (0.75 + 0.25 * Math.sin(along * 2.6 + side));
      const reach = side * rand(0.9, 1.7), out = side * rand(0.2, 0.75) * strength;
      splash.spawn(kind, cx + ahead.x * along + aside.x * reach, this.level + rand(0, 0.4), cz + ahead.z * along + aside.z * reach,
        aside.x * out + ahead.x * rand(-0.5, 1.8), strength * rand(0.25, 1), aside.z * out + ahead.z * rand(-0.5, 1.8), size, seconds);
    };
    for (let n = 0; n < 2300; n++) throwFrom(DROP, 0.05 + Math.random() ** 2 * 0.2, rand(1, 2.1), 11);
    for (let n = 0; n < 230; n++) throwFrom(MIST, rand(0.8, 2.2), rand(1.2, 3), 14);
    for (const along of [-5, -1.5, 2, 5.5]) {
      wakes.add({ x: cx + ahead.x * along, z: cz + ahead.z * along, from: 2, to: 6.5, density: 1, seconds: rand(11, 15) });
    }
  }

  // The hole it made closes, and a second, narrower column jumps up.
  collapse(dt) {
    const since = this.t - BREACH_LANDS;
    if (since < 0.45 || since > 1.2) return;
    const { x, z } = this.passage;
    for (let n = this.due('column', 520, dt); n > 0; n--) {
      const mist = Math.random() < 0.18;
      this.ctx.splash.spawn(mist ? MIST : DROP, x + rand(-2.5, 2.5), this.level, z + rand(-1, 1),
        rand(-1, 1), rand(2, 7), rand(-1, 1), mist ? rand(0.6, 1.5) : rand(0.04, 0.13), rand(0.8, 1.6));
    }
  }

  dispose() {
    this.gone = true;
    if (this.itinerary) this.release(); // otherwise arrive() does, once the compiler has let go
  }

  release() {
    this.ctx.scene.remove(this.model.group);
    this.model.dispose();
    this.sky.dispose();
  }
}

export default {
  id: 'whale',
  weight: 0.6,
  // Too big for the reef's shallows, and lost in fog.
  canAppear: (env) => env.shallow < 0.1 && env.weather !== 'storm' && env.weather !== 'fog',
  create: (ctx) => new Whale(ctx),
};
