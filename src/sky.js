import * as THREE from 'three';
import { SKY_UNIFORMS, NOISE, SKY_FUNCS } from './glsl.js';

export function createSharedUniforms(config) {
  return {
    uTime: { value: 0 },
    uSunDir: { value: new THREE.Vector3(0, 1, 0) },
    uMoonDir: { value: new THREE.Vector3(0, -1, 0) },
    uZenith: { value: new THREE.Color() },
    uHorizon: { value: new THREE.Color() },
    uSunColor: { value: new THREE.Color() },
    uMoonColor: { value: new THREE.Color('#c9d6ff') },
    uSunVis: { value: 1 },
    uNight: { value: 0 },
    uCloudLight: { value: new THREE.Color() },
    uCloudDark: { value: new THREE.Color() },
    uCloudCover: { value: config.cloudCover },
    uCloudOffset: { value: new THREE.Vector2() },
    uFog: { value: 0 },
    uFogOffset: { value: new THREE.Vector2() },
    uFlash: { value: 0 },
    uFlashDir: { value: new THREE.Vector3(0, 0.2, -1).normalize() },
  };
}

const vertexShader = /* glsl */ `
varying vec3 vDir;
void main() {
  vec4 wp = modelMatrix * vec4(position, 1.0);
  vDir = wp.xyz - cameraPosition;
  vec4 clip = projectionMatrix * viewMatrix * wp;
  gl_Position = clip.xyww; // always on the far plane
}
`;

const fragmentShader = /* glsl */ `
${SKY_UNIFORMS}
${NOISE}
${SKY_FUNCS}
varying vec3 vDir;
void main() {
  vec3 d = normalize(vDir);
  vec3 col = skyBase(d);

  // Stars
  if (uNight > 0.001) {
    vec3 sp = d * 320.0;
    vec3 cell = floor(sp);
    float h = hash13(cell);
    if (h > 0.9955) {
      vec3 f = fract(sp) - 0.5;
      float s = smoothstep(0.32, 0.0, length(f));
      float tw = 0.55 + 0.45 * sin(uTime * (1.5 + h * 4.0) + h * 91.0);
      col += vec3(0.85, 0.9, 1.0) * s * tw * uNight * smoothstep(0.02, 0.2, d.y) * 1.6;
    }
  }

  // Moon
  float md = dot(d, uMoonDir);
  float moon = smoothstep(0.99955, 0.99975, md);
  float craters = 0.82 + 0.18 * vnoise(d.xy * 900.0);
  col = mix(col, uMoonColor * 1.4 * craters, moon * uNight);

  // Sun disc
  float sd = dot(d, uSunDir);
  col += uSunColor * smoothstep(0.99935, 0.9997, sd) * 6.0 * uSunVis;

  vec4 cl = clouds(d, 5);
  col = mix(col, cl.rgb, cl.a);

  // Fog swallows the lower sky.
  // Fog banks: how high the fog climbs varies around the horizon and drifts.
  float bank = fbm(vec2(atan(d.x, -d.z) * 2.2, 0.0) + uFogOffset * 0.004, 3);
  float top = mix(0.12, 0.55, smoothstep(0.3, 0.7, bank));
  col = mix(col, uHorizon, uFog * (1.0 - smoothstep(0.0, top, d.y)));

  if (d.y < 0.0) col = uHorizon * mix(0.85, 1.0, uFog);

  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

export function createSky(shared) {
  const material = new THREE.ShaderMaterial({
    uniforms: shared,
    vertexShader,
    fragmentShader,
    side: THREE.BackSide,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), material);
  mesh.frustumCulled = false;
  mesh.renderOrder = -1;
  return mesh;
}
