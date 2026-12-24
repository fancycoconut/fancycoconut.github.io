import * as THREE from 'three';

// Small tiling textures baked once at start-up. Sampling them is much cheaper than
// noise in the shader, and their mipmaps keep distant detail from sparkling.
const SIZE = 256;

function lattice(period, seed) {
  let s = seed;
  const v = Float32Array.from({ length: period * period }, () => ((s = (s * 16807) % 2147483647) / 2147483647));
  return (x, y) => v[(((y % period) + period) % period) * period + (((x % period) + period) % period)];
}

// Tiling value noise; octaves double the frequency so every octave tiles too.
function fbmLayer(period, octaves, seed) {
  const out = new Float32Array(SIZE * SIZE);
  let amp = 0.5;
  let total = 0;
  for (let o = 0; o < octaves; o++, period *= 2, amp *= 0.55) {
    const at = lattice(period, seed + o * 101);
    total += amp;
    for (let y = 0; y < SIZE; y++) {
      const v = (y / SIZE) * period, iy = Math.floor(v), fy = v - iy, uy = fy * fy * (3 - 2 * fy);
      for (let x = 0; x < SIZE; x++) {
        const u = (x / SIZE) * period, ix = Math.floor(u), fx = u - ix, ux = fx * fx * (3 - 2 * fx);
        const a = at(ix, iy) * (1 - ux) + at(ix + 1, iy) * ux;
        const b = at(ix, iy + 1) * (1 - ux) + at(ix + 1, iy + 1) * ux;
        out[y * SIZE + x] += amp * (a * (1 - uy) + b * uy);
      }
    }
  }
  return stretch(out.map((v) => v / total));
}

function stretch(data) {
  let lo = Infinity, hi = -Infinity;
  for (const v of data) { lo = Math.min(lo, v); hi = Math.max(hi, v); }
  return data.map((v) => (v - lo) / (hi - lo));
}

// Rounded bumps (polyps, pebbles): 1 at each cell centre, 0 at the gaps.
function cellLayer(period, seed) {
  const jx = lattice(period, seed), jy = lattice(period, seed + 7);
  const out = new Float32Array(SIZE * SIZE);
  for (let y = 0; y < SIZE; y++) {
    for (let x = 0; x < SIZE; x++) {
      const u = (x / SIZE) * period, v = (y / SIZE) * period;
      const ix = Math.floor(u), iy = Math.floor(v);
      let best = 9;
      for (let j = -1; j <= 1; j++) {
        for (let i = -1; i <= 1; i++) {
          const dx = ix + i + 0.2 + 0.6 * jx(ix + i, iy + j) - u;
          const dy = iy + j + 0.2 + 0.6 * jy(ix + i, iy + j) - v;
          best = Math.min(best, dx * dx + dy * dy);
        }
      }
      out[y * SIZE + x] = Math.max(0, 1 - best * 1.6);
    }
  }
  return out;
}

// Wrapping box blur, one axis at a time.
function blur(src, r) {
  const mask = SIZE - 1;
  const pass = (input, step, line) => {
    const out = new Float32Array(input.length);
    for (let l = 0; l < SIZE; l++) {
      let sum = 0;
      for (let i = -r; i <= r; i++) sum += input[l * line + (i & mask) * step];
      for (let i = 0; i < SIZE; i++) {
        out[l * line + i * step] = sum / (2 * r + 1);
        sum += input[l * line + ((i + r + 1) & mask) * step] - input[l * line + ((i - r) & mask) * step];
      }
    }
    return out;
  };
  return pass(pass(src, 1, SIZE), SIZE, 1);
}

// Turing pattern: short-range growth against longer-range inhibition settles into
// the winding ridges of a brain coral.
function mazeLayer(seed) {
  let s = seed;
  let v = Float32Array.from({ length: SIZE * SIZE }, () => ((s = (s * 16807) % 2147483647) / 2147483647));
  for (let i = 0; i < 14; i++) {
    const near = blur(blur(v, 2), 1);
    const wide = blur(blur(v, 5), 4);
    v = v.map((_, k) => Math.min(1, Math.max(0, 0.5 + (near[k] - wide[k]) * 9)));
  }
  return blur(v, 1);
}

function finish(tex) {
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.magFilter = THREE.LinearFilter;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

// R: soft blotches, G: fine grain, B: rounded cells, A: brain coral maze.
export function detailTexture() {
  const layers = [fbmLayer(6, 5, 11), fbmLayer(32, 3, 23), cellLayer(22, 37), mazeLayer(51)];
  const data = new Uint8Array(SIZE * SIZE * 4);
  layers.forEach((layer, c) => layer.forEach((v, i) => { data[i * 4 + c] = v * 255; }));
  return finish(new THREE.DataTexture(data, SIZE, SIZE, THREE.RGBAFormat));
}

// Caustics: send a grid of sun rays through a tiling wave surface and count where
// they land. Stored so that the average brightness is 0.25.
export function causticTexture() {
  let s = 77;
  const rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
  const waves = Array.from({ length: 9 }, (_, i) => {
    const a = i * 2.4 + rnd();
    const f = 2 + i * 0.55;
    const kx = Math.round(Math.cos(a) * f), ky = Math.round(Math.sin(a) * f);
    return { kx, ky, phase: rnd() * 6.283, amp: 0.02 / Math.max(1, Math.hypot(kx, ky)) };
  });
  const sum = new Float32Array(SIZE * SIZE);
  const RAYS = SIZE * 1.5;
  const mask = SIZE - 1;
  for (let j = 0; j < RAYS; j++) {
    for (let i = 0; i < RAYS; i++) {
      const u = i / RAYS, v = j / RAYS;
      let x = u, y = v;
      for (const w of waves) {
        const c = Math.cos(6.28318 * (w.kx * u + w.ky * v) + w.phase) * w.amp;
        x += c * w.kx;
        y += c * w.ky;
      }
      x = (x + 2) * SIZE; y = (y + 2) * SIZE;
      const ix = Math.floor(x), iy = Math.floor(y), fx = x - ix, fy = y - iy;
      const a = (iy & mask) * SIZE, b = ((iy + 1) & mask) * SIZE;
      sum[a + (ix & mask)] += (1 - fx) * (1 - fy);
      sum[a + ((ix + 1) & mask)] += fx * (1 - fy);
      sum[b + (ix & mask)] += (1 - fx) * fy;
      sum[b + ((ix + 1) & mask)] += fx * fy;
    }
  }
  const mean = (RAYS * RAYS) / (SIZE * SIZE);
  const soft = blur(sum, 1);
  const data = new Uint8Array(SIZE * SIZE);
  soft.forEach((v, i) => { data[i] = Math.min(255, (v / mean) * 64); });
  const tex = new THREE.DataTexture(data, SIZE, SIZE, THREE.RedFormat);
  return finish(tex);
}
