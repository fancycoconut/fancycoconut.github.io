import { VISITORS } from './index.js';

const rand = ([a, b]) => a + Math.random() * (b - a);

// Brings in one visitor at a time, rarely. The timer only runs while the ocean is empty.
export class VisitorDirector {
  // force: always pick this visitor (?visitor=dolphins).
  constructor(ctx, config, overrideSeconds, force) {
    this.ctx = ctx;
    this.gap = overrideSeconds ? [overrideSeconds, overrideSeconds] : config.gap;
    this.wait = overrideSeconds || rand(config.firstDelay);
    this.active = null;
    this.lastId = null;
    this.force = VISITORS.find((v) => v.id === force);
  }

  // Cheat: bring a visitor now, replacing any current one.
  summon(id, env) {
    const kind = VISITORS.find((v) => v.id === id);
    if (!kind) return;
    this.active?.dispose();
    this.lastId = kind.id;
    this.active = kind.create(this.ctx, env);
  }

  update(dt, env) {
    if (this.active) {
      if (!this.active.update(dt, env)) {
        this.active.dispose();
        this.active = null;
        this.wait = rand(this.gap);
      }
      return;
    }
    this.wait -= dt;
    if (this.wait > 0) return;

    const options = this.force ? [this.force] : VISITORS.filter((v) => v.canAppear(env));
    if (!options.length) { this.wait = 10; return; }
    const weights = options.map((v) => v.weight * (v.id === this.lastId ? 0.25 : 1));
    let r = Math.random() * weights.reduce((a, b) => a + b, 0);
    let pick = options[0];
    for (let i = 0; i < options.length; i++) {
      r -= weights[i];
      if (r <= 0) { pick = options[i]; break; }
    }
    this.lastId = pick.id;
    this.active = pick.create(this.ctx, env);
  }
}
