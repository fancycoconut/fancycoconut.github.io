import * as THREE from 'three';

// Rain: streaks falling in a box in front of the camera, animated entirely in
// the shader, plus small splashes on the raft deck. Rings on the water are in
// the water shader (uRain).
const COUNT = 9000;
const BOX = new THREE.Vector3(70, 22, 60); // width, height, depth of the rain volume
const CENTER = new THREE.Vector3(0, 8, -26);

const vertexShader = /* glsl */ `
uniform float uTime;
uniform float uRain;
uniform vec2 uWind;
uniform vec3 uBox;
uniform vec3 uCenter;
attribute vec4 aSeed; // x, y, z in 0..1, w random
varying float vAlpha;
varying float vAlong;

void main() {
  // Only a share of drops is active, so light rain is sparse.
  float isOn = step(aSeed.w, uRain);
  float speed = 15.0 + aSeed.w * 6.0;
  vec3 p = (aSeed.xyz - 0.5) * uBox;
  p.y = (fract(aSeed.y - uTime * speed / uBox.y) - 0.5) * uBox.y;
  // Wind leans the rain; drops drift sideways as they fall.
  vec2 lean = uWind * (p.y / speed);
  p.xz += lean;
  p.x = mod(p.x + uBox.x * 0.5, uBox.x) - uBox.x * 0.5;
  p += uCenter;

  // A thin quad stretched along the fall direction, facing the camera.
  vec3 fall = normalize(vec3(-uWind.x, -speed, -uWind.y));
  vec3 toCam = normalize(cameraPosition - p);
  vec3 side = normalize(cross(fall, toCam));
  float len = 0.55 + aSeed.w * 0.35;
  vec3 world = p + side * position.x * 0.012 + fall * position.y * len;
  vAlong = position.y;
  float dist = length(cameraPosition - p);
  vAlpha = isOn * smoothstep(1.5, 4.0, dist) * (1.0 - smoothstep(30.0, 60.0, dist)) * step(-1.5, p.y);
  gl_Position = projectionMatrix * viewMatrix * vec4(world, 1.0);
}
`;

const fragmentShader = /* glsl */ `
uniform vec3 uColor;
varying float vAlpha;
varying float vAlong;
void main() {
  float a = vAlpha * (0.3 + 0.4 * vAlong);
  if (a < 0.01) discard;
  gl_FragColor = vec4(uColor, a);
  #include <colorspace_fragment>
}
`;

export class Rain {
  constructor(scene, shared) {
    const quad = new THREE.PlaneGeometry(1, 1);
    quad.translate(0, 0.5, 0); // y 0 at the head of the streak, 1 at the tail
    const geo = new THREE.InstancedBufferGeometry();
    geo.index = quad.index;
    geo.setAttribute('position', quad.attributes.position);
    const seeds = new Float32Array(COUNT * 4);
    for (let i = 0; i < seeds.length; i++) seeds[i] = Math.random();
    geo.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4));
    geo.instanceCount = COUNT;

    this.uniforms = {
      uTime: shared.uTime,
      uRain: { value: 0 },
      uWind: { value: new THREE.Vector2() },
      uBox: { value: BOX },
      uCenter: { value: CENTER },
      uColor: { value: new THREE.Color() },
    };
    this.mesh = new THREE.Mesh(geo, new THREE.ShaderMaterial({
      uniforms: this.uniforms,
      vertexShader,
      fragmentShader,
      transparent: true,
      depthWrite: false,
    }));
    this.mesh.frustumCulled = false;
    this.mesh.visible = false;
    scene.add(this.mesh);
    this.shared = shared;
    this.dripTimer = 0;
    this.v = new THREE.Vector3();
  }

  // amount 0..1, wind multiplier from the weather.
  // windDir: unit vector the wind blows towards.
  update(dt, amount, wind, windDir, raft, splash) {
    this.uniforms.uRain.value = amount;
    this.mesh.visible = amount > 0.01;
    if (!this.mesh.visible) return;
    // Drops travel towards -uWind in the shader.
    this.uniforms.uWind.value.copy(windDir).multiplyScalar(-1.4 * wind);
    this.uniforms.uColor.value.copy(this.shared.uCloudLight.value).multiplyScalar(0.9);

    // Drops landing on the raft deck.
    this.dripTimer -= dt * amount * 28;
    while (this.dripTimer <= 0) {
      this.dripTimer += 1;
      this.v.set((Math.random() - 0.5) * 2.4, 0.27, (Math.random() - 0.5) * 1.6);
      raft.root.localToWorld(this.v);
      splash.emit(this.v.x, this.v.y, this.v.z, 2, 0.7, 0.3);
    }
  }
}
