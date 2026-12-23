import * as THREE from 'three';

// Gerstner waves. Shared by the GPU water shader and CPU buoyancy so the raft
// and floating objects sit exactly on the rendered surface.
//
// Wavelengths and directions are fixed (so phases never jump); only each wave's
// steepness changes over time, driven by the sea state (see seaState.js).
const G = 9.81;
const deg = (d) => [Math.cos((d * Math.PI) / 180), Math.sin((d * Math.PI) / 180)];

// Swell: long waves from far away, steady direction.
// Wind sea: shorter waves spread around the wind; `angle` is relative to the wind.
const SWELL = [
  { angle: 12, steepness: 0.10, length: 58 },
  { angle: 24, steepness: 0.09, length: 41 },
  { angle: 4, steepness: 0.09, length: 29 },
];
const WIND = [
  { angle: 0, steepness: 0.12, length: 17 },
  { angle: 35, steepness: 0.11, length: 12.5 },
  { angle: -30, steepness: 0.10, length: 9.5 },
  { angle: 70, steepness: 0.09, length: 7.1 },
  { angle: -60, steepness: 0.08, length: 5.3 },
  { angle: 15, steepness: 0.07, length: 3.9 },
  { angle: 110, steepness: 0.06, length: 3.1 },
  { angle: -100, steepness: 0.05, length: 1.9 },
];
const SWELL_HEADING = 14; // degrees, world space

// World direction the wind (and wind sea) is blowing towards.
export function windDirection(windAngle, out) {
  const a = (SWELL_HEADING * Math.PI) / 180 + windAngle;
  return out.set(Math.cos(a), Math.sin(a));
}
const MAX_STEEPNESS = 0.85; // sum cap so crests never loop over

let seed = 7;
const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);

function make(w, group, heading) {
  const [dx, dz] = deg(heading + w.angle);
  const k = (2 * Math.PI) / w.length;
  return {
    group,
    rel: (w.angle * Math.PI) / 180,
    base: w.steepness,
    dx,
    dz,
    k,
    c: Math.sqrt(G / k),
    s: w.steepness,
    a: w.steepness / k,
    // Wave groups: each wave's amplitude breathes on its own slow period.
    period: 45 + rand() * 65,
    phase: rand() * Math.PI * 2,
  };
}
const waves = [
  ...SWELL.map((w) => make(w, 'swell', SWELL_HEADING)),
  ...WIND.map((w) => make(w, 'wind', SWELL_HEADING)),
];

export const WAVE_COUNT = waves.length;

export const waterState = {
  time: 0,
  drift: new THREE.Vector2(0, 0),
  amplitude: 1, // sum of current wave amplitudes, for crest shading
};

const uniformValue = waves.map((w) => new THREE.Vector4(w.dx, w.dz, w.s, (2 * Math.PI) / w.k));
export function waveUniformValue() {
  return uniformValue;
}

// Recompute every wave's steepness from the current sea parameters.
// sea: { swell, wind, spread, windAngle (radians, relative to swell heading), groups }
export function updateWaves(sea) {
  const t = waterState.time;
  let total = 0;
  for (const w of waves) {
    const breathe = 1 + sea.groups * Math.sin((2 * Math.PI * t) / w.period + w.phase);
    let s = w.base * breathe;
    if (w.group === 'swell') {
      s *= sea.swell;
    } else {
      // Waves aligned with the wind are strongest; spread keeps off-wind ones alive.
      const align = Math.max(Math.cos(w.rel - sea.windAngle), 0.1);
      s *= sea.wind * (sea.spread + (1 - sea.spread) * align);
    }
    w.s = s;
    total += s;
  }
  const scale = total > MAX_STEEPNESS ? MAX_STEEPNESS / total : 1;
  let amp = 0;
  waves.forEach((w, i) => {
    w.s *= scale;
    w.a = w.s / w.k;
    amp += w.a;
    uniformValue[i].z = w.s;
  });
  waterState.amplitude = Math.max(amp, 0.05);
}

const tmp = { x: 0, y: 0, z: 0 };
function displace(px, pz) {
  const t = waterState.time;
  const ox = px + waterState.drift.x;
  const oz = pz + waterState.drift.y;
  tmp.x = 0; tmp.y = 0; tmp.z = 0;
  for (const w of waves) {
    const f = w.k * (w.dx * ox + w.dz * oz - w.c * t);
    const cf = Math.cos(f);
    tmp.x += w.dx * w.a * cf;
    tmp.y += w.a * Math.sin(f);
    tmp.z += w.dz * w.a * cf;
  }
  return tmp;
}

const result = { height: 0, normal: new THREE.Vector3(0, 1, 0) };

// Water height and normal at world position (x, z).
export function sampleWater(x, z) {
  // Gerstner moves points sideways, so invert the horizontal offset iteratively.
  let px = x;
  let pz = z;
  for (let i = 0; i < 3; i++) {
    const d = displace(px, pz);
    px = x - d.x;
    pz = z - d.z;
  }
  const t = waterState.time;
  const ox = px + waterState.drift.x;
  const oz = pz + waterState.drift.y;
  let h = 0;
  let nx = 0, ny = 1, nz = 0;
  for (const w of waves) {
    const f = w.k * (w.dx * ox + w.dz * oz - w.c * t);
    const sf = Math.sin(f);
    const cf = Math.cos(f);
    h += w.a * sf;
    const wa = w.k * w.a;
    nx -= w.dx * wa * cf;
    nz -= w.dz * wa * cf;
    ny -= w.s * sf;
  }
  result.height = h;
  result.normal.set(nx, ny, nz).normalize();
  return result;
}
