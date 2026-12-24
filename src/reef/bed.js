export const SEABED_DEPTH = 5.2; // where the seabed noise is zero; the sand rises up to 2.4 m above

// CPU copy of the seabed height (same hash and noise as NOISE in glsl.js) so life sits on the sand.
function fract(x) { return x - Math.floor(x); }
function hash12(x, y) {
  let a = fract(x * 0.1031), b = fract(y * 0.1031), c = fract(x * 0.1031);
  const d = a * (b + 33.33) + b * (c + 33.33) + c * (a + 33.33);
  a += d; b += d; c += d;
  return fract((a + b) * c);
}
function vnoise(x, y) {
  const ix = Math.floor(x), iy = Math.floor(y);
  const fx = x - ix, fy = y - iy;
  const ux = fx * fx * (3 - 2 * fx), uy = fy * fy * (3 - 2 * fy);
  const a = hash12(ix, iy), b = hash12(ix + 1, iy), c = hash12(ix, iy + 1), d = hash12(ix + 1, iy + 1);
  return (a + (b - a) * ux) + ((c + (d - c) * ux) - (a + (b - a) * ux)) * uy;
}
function fbm(x, y, octaves) {
  let v = 0, a = 0.5;
  for (let i = 0; i < octaves; i++) {
    v += a * vnoise(x, y);
    [x, y] = [1.6 * x - 1.2 * y, 1.2 * x + 1.6 * y];
    a *= 0.5;
  }
  return v;
}
export function bedHeight(ox, oz) {
  return fbm(ox * 0.04, oz * 0.04, 3) * 2.2 + vnoise(ox * 0.35, oz * 0.35) * 0.25;
}
