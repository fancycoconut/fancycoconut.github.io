import * as THREE from 'three';

// Gerstner waves. Shared by the GPU water shader and CPU buoyancy so the raft
// and floating objects sit exactly on the rendered surface.
export const WAVES = [
  { dir: [1.0, 0.25], steepness: 0.17, length: 30 },
  { dir: [0.75, 0.6], steepness: 0.15, length: 17 },
  { dir: [0.25, 1.0], steepness: 0.12, length: 9.5 },
  { dir: [-0.45, 0.9], steepness: 0.10, length: 5.3 },
  { dir: [0.95, -0.35], steepness: 0.08, length: 3.1 },
  { dir: [0.1, -1.0], steepness: 0.06, length: 1.9 },
];

const G = 9.81;
const prepared = WAVES.map((w) => {
  const len = Math.hypot(w.dir[0], w.dir[1]);
  const k = (2 * Math.PI) / w.length;
  w = { ...w, steepness: w.steepness * 0.8 };
  return {
    dx: w.dir[0] / len,
    dz: w.dir[1] / len,
    k,
    c: Math.sqrt(G / k),
    a: w.steepness / k,
    s: w.steepness,
  };
});

export const AMPLITUDE = prepared.reduce((sum, w) => sum + w.a, 0);
export const WAVE_COUNT = WAVES.length;

export const waterState = {
  time: 0,
  drift: new THREE.Vector2(0, 0),
};

export function waveUniformValue() {
  return prepared.map((w) => new THREE.Vector4(w.dx, w.dz, w.s, (2 * Math.PI) / w.k));
}

const tmp = { x: 0, y: 0, z: 0 };
function displace(px, pz) {
  const t = waterState.time;
  const ox = px + waterState.drift.x;
  const oz = pz + waterState.drift.y;
  tmp.x = 0; tmp.y = 0; tmp.z = 0;
  for (const w of prepared) {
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
  for (const w of prepared) {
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
