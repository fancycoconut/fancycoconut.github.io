// GLSL shared by the sky and the water (the water reflects the same sky).
export const SKY_UNIFORMS = /* glsl */ `
uniform float uTime;
uniform vec3 uSunDir;
uniform vec3 uMoonDir;
uniform vec3 uZenith;
uniform vec3 uHorizon;
uniform vec3 uSunColor;
uniform vec3 uMoonColor;
uniform float uSunVis;
uniform float uNight;
uniform vec3 uCloudLight;
uniform vec3 uCloudDark;
uniform float uCloudCover;
uniform vec2 uCloudOffset;
uniform float uFog;
uniform vec2 uFogOffset;
uniform float uFlash;
uniform vec3 uFlashDir;
`;

export const NOISE = /* glsl */ `
float hash12(vec2 p) {
  vec3 p3 = fract(vec3(p.xyx) * 0.1031);
  p3 += dot(p3, p3.yzx + 33.33);
  return fract((p3.x + p3.y) * p3.z);
}
float hash13(vec3 p3) {
  p3 = fract(p3 * 0.1031);
  p3 += dot(p3, p3.zyx + 31.32);
  return fract((p3.x + p3.y) * p3.z);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash12(i), hash12(i + vec2(1.0, 0.0)), u.x),
             mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
}
float fbm(vec2 p, int octaves) {
  float v = 0.0;
  float a = 0.5;
  mat2 r = mat2(1.6, 1.2, -1.2, 1.6);
  for (int i = 0; i < 6; i++) {
    if (i >= octaves) break;
    v += a * vnoise(p);
    p = r * p;
    a *= 0.5;
  }
  return v;
}
`;

export const SKY_FUNCS = /* glsl */ `
vec3 skyBase(vec3 d) {
  float h = max(d.y, 0.0);
  vec3 col = mix(uHorizon, uZenith, pow(h, 0.5));
  float sd = max(dot(d, uSunDir), 0.0);
  col += uSunColor * (pow(sd, 6.0) * 0.22 + pow(sd, 48.0) * 0.45) * uSunVis;
  float md = max(dot(d, uMoonDir), 0.0);
  col += uMoonColor * pow(md, 24.0) * 0.06 * uNight;
  // Lightning brightens the whole sky a little.
  col += vec3(0.45, 0.5, 0.65) * uFlash * 0.35;
  return col;
}

vec4 clouds(vec3 d, int octaves) {
  if (d.y <= 0.005) return vec4(0.0);
  vec2 uv = d.xz / (d.y + 0.08) * 0.55 + uCloudOffset;
  float n = fbm(uv, octaves);
  float lo = 1.0 - uCloudCover;
  float c = smoothstep(lo, lo + 0.28, n);
  float n2 = fbm(uv + uSunDir.xz * 0.12, octaves);
  float shade = clamp(0.6 + (n - n2) * 3.5, 0.0, 1.0);
  vec3 lit = mix(uCloudDark, uCloudLight, shade);
  float sd = max(dot(d, uSunDir), 0.0);
  lit += uSunColor * pow(sd, 5.0) * 0.5 * uSunVis * (1.0 - c * 0.5);
  // Lightning lights the clouds from inside, strongest towards the strike.
  float toward = pow(max(dot(d, uFlashDir), 0.0), 6.0);
  lit += vec3(0.75, 0.8, 1.0) * uFlash * (0.3 + 1.4 * toward) * (0.5 + 0.5 * shade);
  c *= smoothstep(0.0, 0.1, d.y);
  // Distant clouds fade into the haze.
  lit = mix(lit, uHorizon, (1.0 - smoothstep(0.0, 0.25, d.y)) * 0.5);
  return vec4(lit, c * 0.95);
}
`;
