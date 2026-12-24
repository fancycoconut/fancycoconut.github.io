// Special guests that come aboard the raft itself. Even rarer than landmarks.
// Each one exports:
//   id         unique name
//   weight     relative chance of being picked
//   canAppear  (env) => boolean
//   create     (ctx, raft, env) => { root, update(dt, env) -> stillHere, dispose() }
// root is the guest's Object3D; its materials get the sky light (src/skylight.js).
import gull from './gull.js';
import mermaid from './mermaid.js';
import tiger from './tiger.js';
import { rand } from './util.js';
import { SavedWait } from '../savedWait.js';
import { SkyLight } from '../skylight.js';

const GUESTS = [gull, mermaid, tiger];
const LOOKAHEAD = 12; // seconds before a guest is due to start building it
export const GUEST_NAMES = GUESTS.map((g) => g.id);

export class Guests {
  // Timers count in scene days, like landmarks. force: always pick this guest (?guest=tiger).
  constructor(ctx, raft, config, dayLength, overrideSeconds, force) {
    this.ctx = ctx;
    this.raft = raft;
    this.force = GUESTS.find((g) => g.id === force);
    const days = (range) => range.map((d) => d * dayLength);
    this.gap = overrideSeconds ? [overrideSeconds, overrideSeconds] : days(config.gapDays);
    this.savedWait = overrideSeconds ? null : new SavedWait('guests', dayLength);
    this.wait = overrideSeconds || (this.savedWait.load() ?? rand(...days(config.firstDelayDays)));
    this.active = null;
    this.lastId = null;
    this.sky = ctx.renderer ? new SkyLight(ctx.renderer, ctx.scene) : null;
  }

  // Cheat: bring a guest now (as soon as it is built), replacing any current one.
  summon(id, env) {
    const kind = GUESTS.find((g) => g.id === id);
    if (!kind) return;
    this.clear();
    this.choose(kind);
    this.summoned = true;
    this.wait = 0;
  }

  // Cheat: send the current guest away at once and restart the long wait.
  clear() {
    this.next = null;
    if (!this.active) return;
    if (this.active.root) this.sky?.detach(this.active.root);
    this.active.dispose();
    this.active = null;
    this.wait = rand(...this.gap);
  }

  start(kind, env) {
    this.lastId = kind.id;
    this.savedWait?.clear();
    this.next = null;
    this.summoned = false;
    this.active = kind.create(this.ctx, this.raft, env);
    if (this.active.root) this.sky?.attach(this.active.root, kind.skyLight ?? 0.7);
  }

  pick(env) {
    if (this.force) return this.force;
    const options = GUESTS.filter((g) => g.canAppear(env));
    if (!options.length) return null;
    const weights = options.map((g) => g.weight * (g.id === this.lastId ? 0.3 : 1));
    let r = Math.random() * weights.reduce((a, b) => a + b, 0);
    for (let i = 0; i < options.length; i++) {
      r -= weights[i];
      if (r <= 0) return options[i];
    }
    return options[0];
  }

  // Choose the next guest and build its model in the background, a few frames at a time.
  choose(kind) {
    this.next = kind;
    this.nextReady = !kind?.prepare;
    if (!kind?.prepare) return;
    // If building in the background fails, create() builds it on the spot instead.
    kind.prepare().catch((err) => console.warn(err)).then(() => { if (this.next === kind) this.nextReady = true; });
  }

  update(dt, env) {
    if (this.active) {
      this.sky?.update(dt);
      if (!this.active.update(dt, env)) this.clear();
      return;
    }
    this.wait -= dt;
    this.savedWait?.track(dt, this.wait);
    // Decide who is coming a little early, so their model is built in time.
    if (!this.next && this.wait < LOOKAHEAD) {
      const kind = this.pick(env);
      if (!kind) { if (this.wait <= 0) this.wait = 60; return; } // nobody suits this weather
      this.choose(kind);
    }
    if (this.wait > 0 || !this.next || !this.nextReady) return;
    // The weather may have turned while they were getting ready: pick again.
    if (!this.summoned && !this.force && !this.next.canAppear(env)) { this.next = null; return; }
    this.start(this.next, env);
  }
}
