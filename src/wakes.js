import { waterState } from './waves.js';

const MAX_MARKS = 24;
const MAX_COLLARS = 10;
export const MAX_WAKES = MAX_MARKS + MAX_COLLARS;

// Marks that big animals leave on the water: churned foam, and the smooth "footprint" left where a
// tail stroke wells up. They spread and fade by themselves, long after the animal has gone.
export class Wakes {
  constructor(uniforms) {
    this.uniforms = uniforms;
    this.marks = [];
    this.collars = [];
  }

  // Foam held against a body for this frame only; call again every frame it lasts.
  collar(x, z, radius, density) {
    if (this.collars.length < MAX_COLLARS) this.collars.push([x + waterState.drift.x, z + waterState.drift.y, radius, density]);
  }

  // x, z in world space, kept in water space so marks drift away with the water.
  // from, to: radius at the start and the end; density: 0..1 for foam, below 0 for a slick.
  add({ x, z, from, to, density, seconds }) {
    if (this.marks.length === MAX_MARKS) this.marks.shift();
    this.marks.push({ x: x + waterState.drift.x, z: z + waterState.drift.y, from, to, density, seconds, age: 0 });
  }

  update(dt) {
    for (const m of this.marks) m.age += dt / m.seconds;
    this.marks = this.marks.filter((m) => m.age < 1);
    const spreading = this.marks.map((m) => {
      const radius = m.from + (m.to - m.from) * Math.sqrt(m.age);
      const fade = Math.min(m.age * m.seconds * 4, 1) * (1 - m.age * m.age);
      return [m.x, m.z, radius, m.density * fade];
    });
    const wakes = [...this.collars, ...spreading];
    this.uniforms.uWakeCount.value = wakes.length;
    wakes.forEach((w, i) => this.uniforms.uWakes.value[i].fromArray(w));
    this.collars = [];
  }
}
