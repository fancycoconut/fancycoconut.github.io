import { updateWaves, waterState } from './waves.js';

// Sea state presets. swell/wind scale the two wave groups, spread is how much
// off-wind waves survive (0 narrow, 1 all directions), groups is how much wave
// sets breathe, ripple and foam feed the water shader, shallow reveals the reef.
export const SEA_STATES = {
  glassy: { swell: 0.4, wind: 0.04, spread: 0.2, groups: 0.25, ripple: 0.12, foam: 0, shallow: 0 },
  calm: { swell: 0.75, wind: 0.3, spread: 0.3, groups: 0.3, ripple: 0.5, foam: 0.25, shallow: 0 },
  normal: { swell: 0.95, wind: 0.62, spread: 0.45, groups: 0.35, ripple: 1, foam: 1, shallow: 0 },
  choppy: { swell: 0.8, wind: 1.05, spread: 0.8, groups: 0.3, ripple: 1.7, foam: 1.8, shallow: 0 },
  rough: { swell: 1.8, wind: 1.0, spread: 0.55, groups: 0.4, ripple: 1.9, foam: 2.4, shallow: 0 },
  storm: { swell: 2.4, wind: 1.3, spread: 0.8, groups: 0.45, ripple: 2.4, foam: 3.2, shallow: 0 },
  // Drifting over a reef: small waves, clear water, seabed and coral visible.
  shallow: { swell: 0.3, wind: 0.22, spread: 0.4, groups: 0.25, ripple: 0.55, foam: 0.1, shallow: 1 },
};
export const SEA_NAMES = Object.keys(SEA_STATES);

// Until the weather system drives it, the sea wanders between gentle states.
const AUTO_WEIGHTS = { glassy: 0.1, calm: 0.3, normal: 0.42, choppy: 0.12, shallow: 0.06 };
const AUTO_HOLD = [180, 480]; // seconds
const BLEND_TIME = 9; // time constant; a change is mostly done after ~25 s
const FORCED_BLEND_TIME = 2.5;

const between = ([a, b]) => a + Math.random() * (b - a);
function pick(weights, avoid) {
  const entries = Object.entries(weights).filter(([k]) => k !== avoid);
  let r = Math.random() * entries.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of entries) if ((r -= w) <= 0) return k;
  return entries[0][0];
}

export class SeaState {
  constructor(initial) {
    this.forced = SEA_STATES[initial] ? initial : null;
    this.target = this.forced ?? 'normal';
    this.current = { ...SEA_STATES[this.target], windAngle: 0 };
    this.hold = between(AUTO_HOLD);
    this.tau = BLEND_TIME;
  }

  // name: a SEA_STATES key to force, or null to go back to automatic.
  force(name) {
    this.forced = name;
    if (name) {
      this.target = name;
      this.tau = FORCED_BLEND_TIME;
    } else {
      this.hold = between(AUTO_HOLD);
      this.tau = BLEND_TIME;
    }
  }

  update(dt) {
    if (!this.forced && (this.hold -= dt) <= 0) {
      this.target = pick(AUTO_WEIGHTS, this.target);
      this.hold = between(AUTO_HOLD);
      this.tau = BLEND_TIME;
    }
    const goal = SEA_STATES[this.target];
    const k = 1 - Math.exp(-dt / this.tau);
    for (const key in goal) this.current[key] += (goal[key] - this.current[key]) * k;

    // The wind slowly swings, so the dominant wave direction shifts over minutes.
    const t = waterState.time;
    this.current.windAngle = 0.4 * Math.sin(t / 170) + 0.22 * Math.sin(t / 67 + 1.3);
    updateWaves(this.current);
  }
}
