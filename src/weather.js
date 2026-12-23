import * as THREE from 'three';

// The weather director. Fair weather is the norm: holds are long, transitions
// favour fair and clear, bad weather escalates one step at a time and a storm
// can only grow out of rain, so storms are rare (about once an hour or less).
//
// Each weather sets: sea (weighted sea states), cloud cover range, cloud wind
// multiplier, gloom (darkens and greys the light), fog, and rain / lightning
// amounts (used by the rain and storm steps).
export const WEATHER = {
  clear: { sea: { glassy: 0.3, calm: 0.4, shallow: 0.3 }, cloud: [0.08, 0.25], wind: 0.6, gloom: 0, fog: 0, rain: 0, lightning: 0, hold: [240, 600] },
  fair: { sea: { calm: 0.35, normal: 0.5, shallow: 0.1, choppy: 0.05 }, cloud: [0.3, 0.5], wind: 1, gloom: 0, fog: 0, rain: 0, lightning: 0, hold: [300, 600] },
  breezy: { sea: { choppy: 0.8, normal: 0.2 }, cloud: [0.4, 0.6], wind: 2.2, gloom: 0.1, fog: 0, rain: 0, lightning: 0, hold: [180, 420] },
  overcast: { sea: { calm: 0.4, normal: 0.6 }, cloud: [0.85, 1], wind: 1, gloom: 0.5, fog: 0, rain: 0, lightning: 0, hold: [180, 420] },
  fog: { sea: { glassy: 0.4, calm: 0.6 }, cloud: [0.7, 0.9], wind: 0.3, gloom: 0.35, fog: 1, rain: 0, lightning: 0, hold: [150, 360] },
  rain: { sea: { choppy: 0.7, normal: 0.3 }, cloud: [0.92, 1], wind: 1.6, gloom: 0.7, fog: 0.15, rain: 0.65, lightning: 0, hold: [150, 360] },
  storm: { sea: { rough: 0.55, storm: 0.45 }, cloud: [1, 1], wind: 3, gloom: 0.9, fog: 0.25, rain: 1, lightning: 1, hold: [120, 240] },
};
export const WEATHER_NAMES = Object.keys(WEATHER);

// Where each weather can go next, with weights.
const NEXT = {
  clear: { fair: 70, breezy: 15, fog: 10, overcast: 5 },
  fair: { clear: 40, overcast: 22, breezy: 20, fog: 12, rain: 6 },
  breezy: { fair: 70, clear: 15, overcast: 10, rain: 5 },
  overcast: { fair: 50, rain: 30, fog: 10, breezy: 10 },
  fog: { fair: 60, clear: 30, overcast: 10 },
  rain: { fair: 40, overcast: 20, breezy: 5, storm: 35 },
  storm: { rain: 100 },
};

const BLEND_TIME = 10; // a change is mostly done after ~30 s
const FORCED_BLEND_TIME = 2.5;
const between = ([a, b]) => a + Math.random() * (b - a);
function pick(weights) {
  const entries = Object.entries(weights);
  let r = Math.random() * entries.reduce((s, [, w]) => s + w, 0);
  for (const [k, w] of entries) if ((r -= w) <= 0) return k;
  return entries[0][0];
}

const grey = new THREE.Color();
const fogColor = new THREE.Color();

export class Weather {
  constructor({ sea, shared, water, initial }) {
    this.sea = sea;
    this.shared = shared;
    this.water = water;
    this.forced = WEATHER[initial] ? initial : null;
    this.current = { cloud: shared.uCloudCover.value, wind: 1, gloom: 0, fog: 0, rain: 0, lightning: 0 };
    this.enter(this.forced ?? 'fair', BLEND_TIME);
    // Start already settled into the first weather.
    Object.assign(this.current, this.goal);
    sea.snap();
  }

  enter(name, tau) {
    const w = WEATHER[name];
    this.name = name;
    this.tau = tau;
    this.hold = between(w.hold);
    this.goal = { cloud: between(w.cloud), wind: w.wind, gloom: w.gloom, fog: w.fog, rain: w.rain, lightning: w.lightning };
    this.sea.drive(pick(w.sea), tau);
  }

  // name: a WEATHER key to force, or null to go back to automatic.
  force(name) {
    this.forced = name;
    if (name) this.enter(name, FORCED_BLEND_TIME);
    else this.hold = between(WEATHER[this.name].hold);
  }

  update(dt, env) {
    if (!this.forced && (this.hold -= dt) <= 0) {
      const weights = { ...NEXT[this.name] };
      // Fog likes dawn.
      if (weights.fog && env.sunElevation > -0.1 && env.sunElevation < 0.25 && env.rising) weights.fog *= 3;
      this.enter(pick(weights), BLEND_TIME);
    }
    const k = 1 - Math.exp(-dt / this.tau);
    for (const key in this.goal) this.current[key] += (this.goal[key] - this.current[key]) * k;

    // Gusts: the wind surges now and then, much more in storms.
    this.t = (this.t ?? 0) + dt;
    const t = this.t;
    const gustiness = this.current.lightning * 0.9 + Math.max(0, this.current.wind - 1.5) * 0.25;
    const surge = Math.max(0, Math.sin(t * 0.37) + 0.6 * Math.sin(t * 0.91 + 1) + 0.25 * Math.sin(t * 2.3) - 0.4);
    this.gust = 1 + gustiness * surge;
    this.windNow = this.current.wind * this.gust;
  }

  // Applied after the day cycle has set its colours for this frame.
  apply(day, scene) {
    const s = this.shared;
    const { gloom, cloud } = this.current;
    let fog = this.current.fog;
    s.uCloudCover.value = cloud;
    // Fog breathes: now and then it thins and the horizon opens up a little.
    const t = this.t ?? 0;
    const breathe = 0.78 + 0.22 * Math.sin(t * 0.05) * Math.sin(t * 0.13 + 2);
    fog *= breathe;
    this.fogNow = fog;
    s.uFog.value = fog;
    // Grey and darken the light under heavy cloud.
    for (const c of [s.uZenith.value, s.uHorizon.value, s.uCloudLight.value, s.uCloudDark.value]) {
      const l = c.r * 0.3 + c.g * 0.59 + c.b * 0.11;
      grey.setRGB(l, l, l);
      c.lerp(grey, gloom * 0.7).multiplyScalar(1 - gloom * gloom * 0.7);
    }
    // Water loses its turquoise under a dark sky.
    for (const c of [this.water.uShallow.value, this.water.uDeep.value]) {
      const l = c.r * 0.3 + c.g * 0.59 + c.b * 0.11;
      grey.setRGB(l * 0.8, l * 0.9, l);
      c.lerp(grey, gloom * 0.6).multiplyScalar(1 - gloom * 0.45);
    }
    s.uSunVis.value *= Math.max(0, 1 - Math.max(gloom * 1.1, fog * 1.05));
    day.sunLight.intensity *= 1 - gloom * 0.7;
    day.hemi.intensity *= 1 - gloom * 0.3;

    // Fog: the horizon closes in on everything, including the raft and visitors.
    // The scene fog always exists (adding/removing it recompiles materials); clear weather pushes it far away.
    fogColor.copy(s.uHorizon.value).lerp(s.uCloudLight.value, 0.3);
    s.uHorizon.value.lerp(fogColor, fog);
    scene.fog ??= new THREE.Fog(fogColor, 400, 2000);
    scene.fog.color.copy(s.uHorizon.value);
    scene.fog.near = THREE.MathUtils.lerp(400, 12, fog);
    scene.fog.far = THREE.MathUtils.lerp(2000, 150, fog);
  }
}
