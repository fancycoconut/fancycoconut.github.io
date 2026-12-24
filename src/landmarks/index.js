import { SkyLight } from '../skylight.js';
import { SavedWait } from '../savedWait.js';
import { SHARED_TEXTURES, rand } from './util.js';
import { island } from './island.js';
import { iceberg } from './iceberg.js';
import { garbagePatch } from './garbage.js';
import { cruiseShip } from './cruise.js';
import { tanker } from './tanker.js';
import { plane } from './plane.js';
import { ufo } from './ufo.js';

// Big things far out that come into view and leave again: islands, icebergs, a garbage patch,
// ships, an airliner, and once in a long while a UFO.
// One at a time, independent of the small visitors near the raft.
//
// Each kind: { id, weight, canAppear(env), build() -> item }, where item is
//   { group, size, tail?, speed?, ownSpeed?, bob?, altitude?, distance?, far?, fly?(dt, halfWidth), update?(t, env, pos, dt) }
//   size       half-length along x, tail: extra length trailing behind (to know when it is fully off screen)
//   speed      m/s, signed: its own motion on top of the water's drift, or instead of it with ownSpeed
//   distance   [near, far] in metres, if not the usual range; far: multiplier on the usual range
//   fly        takes over the movement entirely; returns false once it has gone

const KINDS = [
  { id: 'island', weight: 3, canAppear: (env) => env.weather !== 'storm', build: island },
  { id: 'iceberg', weight: 1.5, canAppear: () => true, build: iceberg },
  { id: 'garbage', weight: 1, canAppear: () => true, build: garbagePatch },
  { id: 'cruise', weight: 2, canAppear: (env) => env.weather !== 'storm', build: cruiseShip },
  { id: 'tanker', weight: 2, canAppear: () => true, build: tanker },
  { id: 'plane', weight: 2, canAppear: (env) => env.weather !== 'storm' && env.weather !== 'fog', build: plane },
  { id: 'ufo', weight: 0.8, canAppear: (env) => env.night > 0.5 && env.weather !== 'fog', build: ufo },
];
const SKY_FILL = 0.8;
export const LANDMARK_NAMES = KINDS.map((k) => k.id);

export class Landmarks {
  // force: optional landmark id to always pick (for testing, ?landmark=iceberg).
  // Timers count in scene days (dayLength seconds each): landmarks are rare, about once a month.
  constructor(ctx, config, dayLength, overrideSeconds, force) {
    this.ctx = ctx;
    this.config = config;
    this.force = KINDS.find((k) => k.id === force);
    const days = (range) => range.map((d) => d * dayLength);
    this.gap = overrideSeconds ? [overrideSeconds, overrideSeconds] : days(config.gapDays);
    this.savedWait = overrideSeconds ? null : new SavedWait('landmarks', dayLength);
    this.wait = overrideSeconds || (this.savedWait.load() ?? rand(...days(config.firstDelayDays)));
    this.active = null;
    this.lastId = null;
    // Soft light from the whole sky: the sun is always behind these, so the side we see is in shade.
    this.sky = new SkyLight(ctx.renderer, ctx.scene, 4);
  }

  // Cheat: bring in a landmark now (it scrolls in from the edge), replacing any current one.
  summon(id, env) {
    const kind = KINDS.find((k) => k.id === id);
    if (!kind) return;
    if (this.active) this.remove();
    this.spawn(env, kind);
  }

  // Cheat: send the current landmark away and restart the long wait.
  clear() {
    if (this.active) this.remove();
  }

  spawn(env, chosen) {
    let kind = chosen ?? this.force;
    if (!kind) {
      const options = KINDS.filter((k) => k.canAppear(env) && k.id !== this.lastId);
      let r = Math.random() * options.reduce((a, k) => a + k.weight, 0);
      kind = options[0];
      for (const k of options) { r -= k.weight; if (r <= 0) { kind = k; break; } }
    }
    this.lastId = kind.id;
    this.savedWait?.clear();

    const item = kind.build();
    const z = -rand(...(item.distance ?? this.config.distance)) * (item.far ?? 1);
    const halfW = this.ctx.viewHalfWidth(z);
    // Drifting things scroll in from either side, crossing the view in a few minutes.
    const drift = (Math.random() < 0.5 ? -1 : 1) * (2 * halfW) / rand(...this.config.crossSeconds);
    // Ships go their own way, a little faster than the drift.
    const vx = item.ownSpeed ? item.speed : item.speed ? Math.sign(item.speed) * (Math.abs(drift) * 0.6 + Math.abs(item.speed)) : drift;
    // Start fully off screen on the side it is coming from, so it scrolls in.
    const from = vx < 0 ? 1 : -1;
    item.x = from * (halfW + item.size);
    item.end = -item.x - from * (item.tail ?? 0);
    item.vx = vx;
    item.z = z;
    item.t = 0;
    item.group.position.set(item.x, item.altitude ?? 0, z);
    if (!item.fly) item.group.rotation.y = rand(-0.15, 0.15);
    this.ctx.scene.add(item.group);
    this.sky.attach(item.group, SKY_FILL);
    this.active = item;
  }

  update(dt, env) {
    const a = this.active;
    if (!a) {
      this.wait -= dt;
      this.savedWait?.track(dt, this.wait);
      if (this.wait <= 0) this.spawn(env);
      return;
    }
    a.t += dt;
    this.sky.update(dt);
    if (a.fly) {
      if (!a.fly(dt, this.ctx.viewHalfWidth)) { this.remove(); return; }
    } else {
      a.x += a.vx * dt;
      a.group.position.x = a.x;
    }
    if (a.bob) a.group.position.y = Math.sin(a.t * 0.2) * a.bob;
    a.update?.(a.t, env, a.group.position, dt);
    if (a.fly) return;
    if ((a.vx < 0 && a.x < a.end) || (a.vx > 0 && a.x > a.end)) this.remove();
  }

  remove() {
    const { group } = this.active;
    this.sky.detach(group);
    this.ctx.scene.remove(group);
    group.traverse((o) => {
      o.geometry?.dispose();
      if (o.isInstancedMesh) o.dispose();
      for (const m of [o.material].flat()) {
        for (const map of [m?.map, m?.alphaMap, m?.emissiveMap]) if (map && !SHARED_TEXTURES.has(map)) map.dispose();
        m?.dispose();
      }
    });
    this.active = null;
    this.wait = rand(...this.gap);
  }
}
