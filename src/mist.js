import * as THREE from 'three';
import { NOISE } from './glsl.js';

// Low mist: soft wisps drifting just above the water with the wind, shown in
// fog (and a little in rain). Plus a glowing halo around the raft's lantern
// when it is lit at night in fog or rain.
const COUNT = 70;
const BOX = new THREE.Vector3(110, 0, 95); // wrap area (x, -, z)
const CENTER_Z = -48;

const vertexShader = /* glsl */ `
uniform vec2 uOffset;
uniform vec3 uBox;
uniform float uCenterZ;
attribute vec4 aSeed; // x, z in 0..1, height 0..1, random
varying vec2 vUv;
varying float vFade;
varying float vSeed;
varying vec3 vWorld;

void main() {
  vec2 xz = mod(aSeed.xy * uBox.xz + uOffset, uBox.xz) - uBox.xz * 0.5;
  // Fade out near the wrap edges so wisps never pop.
  vec2 edge = 1.0 - smoothstep(0.35, 0.5, abs(xz / uBox.xz));
  vec3 centre = vec3(xz.x, 0.35 + aSeed.z * 1.8, xz.y + uCenterZ);
  float w = 7.0 + aSeed.w * 10.0;
  float h = 1.6 + aSeed.z * 2.2;
  // Billboard: offsets in view space so each wisp faces the camera.
  vec4 mv = viewMatrix * vec4(centre, 1.0);
  mv.xy += vec2(position.x * w, (position.y + 0.5) * h);
  vWorld = (inverse(viewMatrix) * mv).xyz;
  float dist = -mv.z;
  vFade = edge.x * edge.y * smoothstep(2.0, 9.0, dist);
  vUv = position.xy + 0.5;
  vSeed = aSeed.w * 37.0;
  gl_Position = projectionMatrix * mv;
}
`;

const fragmentShader = /* glsl */ `
${NOISE}
uniform float uTime;
uniform float uAmount;
uniform vec3 uColor;
uniform vec3 uLantern;
uniform float uLanternGlow;
varying vec2 vUv;
varying float vFade;
varying float vSeed;
varying vec3 vWorld;

void main() {
  vec2 c = vUv - 0.5;
  float shape = 1.0 - smoothstep(0.15, 0.5, length(c * vec2(1.0, 1.6)));
  float n = fbm(vUv * vec2(2.5, 1.5) + vec2(uTime * 0.03, 0.0) + vSeed, 4);
  // Thinner at the bottom (where waves cut through) and wispy on top.
  float a = shape * smoothstep(0.25, 0.62, n) * smoothstep(0.0, 0.35, vUv.y) * vFade * uAmount * 0.7;
  // Mist near the raft glows with the lantern at night.
  float d = length(vWorld - uLantern);
  float glow = uLanternGlow * exp(-d * d / 18.0);
  a = max(a, a * 0.6 + glow * shape * smoothstep(0.2, 0.6, n) * 0.5);
  if (a < 0.004) discard;
  gl_FragColor = vec4(uColor + vec3(1.0, 0.62, 0.3) * glow * 1.5, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}
`;

function haloTexture() {
  const size = 128;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const g = canvas.getContext('2d');
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, 'rgba(255,255,255,1)');
  grad.addColorStop(0.15, 'rgba(255,255,255,0.55)');
  grad.addColorStop(0.45, 'rgba(255,255,255,0.15)');
  grad.addColorStop(1, 'rgba(255,255,255,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

export class Mist {
  constructor(scene, shared) {
    const quad = new THREE.PlaneGeometry(1, 1);
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute('position', quad.attributes.position);
    const seeds = new Float32Array(COUNT * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    geo.instanceCount = COUNT;

    this.uniforms = {
      uTime: shared.uTime,
      uOffset: { value: new THREE.Vector2() },
      uBox: { value: BOX },
      uCenterZ: { value: CENTER_Z },
      uAmount: { value: 0 },
      uColor: { value: new THREE.Color() },
      uLantern: { value: new THREE.Vector3() },
      uLanternGlow: { value: 0 },
    };
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: this.uniforms, vertexShader, fragmentShader, transparent: true, depthWrite: false,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);

    // Lantern halo: an inner glow and a wide soft scatter.
    const tex = haloTexture();
    const make = (size) => {
      const s = new THREE.Sprite(new THREE.SpriteMaterial({
        map: tex, color: '#ffb066', blending: THREE.AdditiveBlending, transparent: true, depthWrite: false, fog: false,
      }));
      s.scale.setScalar(size);
      s.visible = false;
      scene.add(s);
      return s;
    };
    this.halo = [make(2.2), make(8)];
    this.shared = shared;
    this.v = new THREE.Vector3();
  }

  // fog: current fog amount, rain: rain amount, windDir/wind: the weather's wind.
  update(dt, { fog, rain, windDir, wind, drift, raft }) {
    const amount = Math.min(1, fog * 1.1 + rain * 0.25);
    this.uniforms.uAmount.value = amount;
    this.mesh.visible = amount > 0.01;
    if (this.mesh.visible) {
      // Mist drifts with the wind (and against the raft's drift, like the water).
      const speed = 0.6 + wind * 0.5;
      this.uniforms.uOffset.value.x += (windDir.x * speed - drift.x) * dt;
      this.uniforms.uOffset.value.y += (windDir.y * speed - drift.z) * dt;
      this.uniforms.uColor.value.copy(this.shared.uHorizon.value).lerp(this.shared.uCloudLight.value, 0.25);
    }

    // The lantern's light scatters in wet, misty air.
    const lit = raft.lanternLight.intensity / 3.2; // 0..1 with flicker
    const scatter = Math.min(1, fog + rain * 0.5) * lit;
    raft.lanternLight.getWorldPosition(this.v);
    const [inner, outer] = this.halo;
    for (const s of this.halo) {
      s.visible = scatter > 0.01;
      s.position.copy(this.v);
    }
    inner.material.opacity = scatter;
    outer.material.opacity = scatter * 0.6;
    this.uniforms.uLantern.value.copy(this.v);
    this.uniforms.uLanternGlow.value = scatter;
  }
}
