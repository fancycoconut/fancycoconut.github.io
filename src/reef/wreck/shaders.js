import { SUNLIGHT, HEADER, UNDERWATER, FOOTER, WRAP_DETAIL } from '../shaders.js';

// The current tugs at flags and torn sails.
const SWAY = /* glsl */ `
attribute vec4 aSurf; // a random number per part, occlusion, sway, material
uniform vec4 uWreck;  // x, z (seabed space), height of the sand, 1 while it is there

vec3 tugged(vec3 p) {
  float phase = uTime * 1.5 + p.x * 2.6 + p.y;
  return p + vec3(0.03 * sin(phase * 0.7), 0.06 * sin(phase * 0.8 + 1.0), 0.17 * sin(phase)) * aSurf.z;
}
`;

export const wreckVertex = /* glsl */ `
${HEADER}
${SWAY}
attribute vec3 color;
attribute vec2 aGrain;
varying vec3 vWorld;
varying vec3 vLocal;
varying vec3 vNormal;
varying vec3 vColor;
varying vec4 vSurf;
varying vec2 vGrain;

void main() {
  vec3 p = tugged(position);
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vNormal = mat3(modelMatrix) * normal;
  vLocal = p;
  vColor = color;
  vSurf = aSurf;
  vSurf.y *= 0.5 + 0.5 * smoothstep(-0.05, 0.5, wp.y - uWreck.z); // darker down where it meets the sand
  vGrain = aGrain;
  vWorld = wp.xyz;
  wp.xz -= refraction(wp.xyz, 2);
  gl_Position = projectionMatrix * viewMatrix * wp;
}
`;

export const wreckFragment = /* glsl */ `
${HEADER}
${UNDERWATER}
varying vec3 vWorld;
varying vec3 vLocal;
varying vec3 vNormal;
varying vec3 vColor;
varying vec4 vSurf;
varying vec2 vGrain;
uniform vec4 uWreck;
${WRAP_DETAIL}

void main() {
  vec3 n = normalize(gl_FrontFacing ? vNormal : -vNormal);
  int material = int(vSurf.w + 0.5);
  float close = 1.0 - smoothstep(16.0, 55.0, length(vWorld.xz - cameraPosition.xz));
  float up = smoothstep(0.1, 0.9, n.y);
  // Sampled once, outside the branches: Direct3D would otherwise run every branch's lookups.
  vec4 broad = wrapDetail(vLocal, n, 0.17);
  vec4 fine = wrapDetail(vLocal, n, 1.3);
  vec4 grain = texture2D(uDetail, vGrain * vec2(0.09, 1.3));
  vec4 fibre = texture2D(uDetail, vGrain * vec2(0.4, 4.5));
  vec3 col = vColor;
  float height = 0.0;
  float glint = 0.0;

  if (material == 0) { // old oak: grain and cracks, then what a century under water adds
    col *= (0.3 + 0.6 * grain.r) * (0.6 + 0.45 * fibre.g);
    col *= 1.0 - 0.55 * smoothstep(0.4, 0.22, fibre.r);
    height = grain.r * 0.02 + fibre.r * 0.012;
    col = mix(col, vec3(0.13, 0.16, 0.06) * (0.6 + 0.8 * fine.g), smoothstep(0.42, 0.7, broad.r + 0.2 * up) * 0.7);
    col = mix(col, vec3(0.34, 0.17, 0.19), smoothstep(0.62, 0.74, broad.g + fine.r * 0.15) * 0.45);
    float barnacles = smoothstep(0.35, 0.7, fine.b) * smoothstep(0.5, 0.62, broad.b * 0.4 + broad.r * 0.6);
    col = mix(col, vec3(0.62, 0.59, 0.5), barnacles * 0.45);
    height += barnacles * 0.02;
    col = mix(col, vec3(0.6, 0.54, 0.41), up * smoothstep(0.55, 0.85, broad.g * 0.6 + fine.r * 0.5) * 0.35); // settled silt
  } else if (material == 1) { // iron, bubbled with rust
    col = mix(col * 0.45, vec3(0.27, 0.13, 0.065), smoothstep(0.45, 0.8, fine.r * 0.6 + broad.r * 0.5));
    col = mix(col, vec3(0.22, 0.25, 0.14), up * smoothstep(0.5, 0.7, broad.g) * 0.5);
    height = fine.r * 0.02;
  } else if (material == 2) { // gold keeps its shine; each coin catches the light in its own time
    col *= 0.95 + 0.6 * fine.g;
    col = mix(col, vec3(0.24, 0.21, 0.12), smoothstep(0.68, 0.85, broad.r) * 0.4);
    height = fine.b * 0.015;
    glint = pow(max(sin(uTime * (0.7 + vSurf.x) + vSurf.x * 90.0 + fine.r * 5.0), 0.0), 30.0);
    glint += 0.6 * pow(max(dot(reflect(-sunUnderwater(), n), normalize(cameraPosition - vWorld)), 0.0), 8.0);
  } else if (material == 3) { // rotten canvas, eaten through
    float weave = 0.75 + 0.4 * fine.g;
    if (broad.r * 0.55 + fine.r * 0.45 < 0.3) discard;
    col *= weave * (0.65 + 0.5 * broad.g);
    col = mix(col, vec3(0.2, 0.23, 0.12) * weave, smoothstep(0.5, 0.75, broad.r) * 0.35);
  } else if (material == 4) { // rope and bone
    col *= 0.6 + 0.55 * fine.r;
  } else { // gems
    glint = 0.6 * pow(max(sin(uTime * (0.9 + vSurf.x) + vSurf.x * 70.0), 0.0), 20.0);
    col *= 1.5;
  }
  if (material < 3) n = bump(n, vWorld, height * close);

  // The sun is always beyond the wreck, so the side we see is lit by what the pale sand throws back.
  float bounce = (1.0 - up) * smoothstep(2.6, 0.0, vWorld.y - uWreck.z);
  col *= vec3(1.6, 1.3, 1.3) * (1.0 + 0.9 * bounce);
  vec3 lit = underwater(col, normalize(n + vec3(0.0, 0.25, 0.0)), vWorld, clamp(vSurf.y, 0.0, 1.0), smoothstep(0.1, 0.55, vSurf.y));
  lit += vColor * glint * (uSunColor * uSunVis * 1.1 + uMoonColor * uNight * 0.12) * close * uReveal * vSurf.y;
  gl_FragColor = vec4(lit, 1.0);
  ${FOOTER}
}
`;

// Flattened onto the sand along the sun's rays, like the shadows of the reef.
export const wreckShadowVertex = /* glsl */ `
uniform float uTime;
uniform vec2 uDrift;
uniform vec3 uSunDir;
uniform vec3 uShadowArea;
${SUNLIGHT}
${SWAY}
void main() {
  vec4 wp = modelMatrix * vec4(tugged(position), 1.0);
  vec3 toSun = sunUnderwater();
  vec2 o = wp.xz + uDrift - toSun.xz / toSun.y * max(wp.y - uWreck.z, 0.0);
  gl_Position = vec4((o - uShadowArea.xy) / uShadowArea.z * 2.0, 0.0, 1.0);
}
`;
