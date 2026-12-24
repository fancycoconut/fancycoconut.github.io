import * as THREE from 'three';

// Image-based light for the guests and landmarks: a little sky dome (zenith, bright horizon, dark sea, a sun glow)
// rendered into a prefiltered environment map, so fur, feathers and skin pick up soft light from the
// whole sky and glossy eyes and noses reflect it. Rebuilt every few seconds from the scene's own
// lights while one of them is around. The rest of the scene is lit as before.
export class SkyLight {
  constructor(renderer, scene, interval = 2) {
    this.interval = interval; // seconds between rebuilds
    this.scene = scene;
    this.pmrem = new THREE.PMREMGenerator(renderer);
    this.envScene = new THREE.Scene();
    this.uniforms = {
      zenith: { value: new THREE.Color() },
      horizon: { value: new THREE.Color() },
      ground: { value: new THREE.Color() },
      sunDir: { value: new THREE.Vector3(0, 1, 0) },
      sunColor: { value: new THREE.Color() },
    };
    const dome = new THREE.Mesh(new THREE.SphereGeometry(10, 48, 24), new THREE.ShaderMaterial({
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: this.uniforms,
      vertexShader: 'varying vec3 vDir; void main() { vDir = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `
        uniform vec3 zenith, horizon, ground, sunDir, sunColor;
        varying vec3 vDir;
        void main() {
          vec3 d = normalize(vDir);
          vec3 sky = mix(horizon, zenith, pow(max(d.y, 0.0), 0.6));
          vec3 sea = mix(horizon * 0.55, ground, smoothstep(0.0, 0.35, -d.y));
          vec3 c = d.y > 0.0 ? sky : sea;
          c += sunColor * (pow(max(dot(d, sunDir), 0.0), 40.0) * 3.0 + pow(max(dot(d, sunDir), 0.0), 4.0) * 0.25);
          gl_FragColor = vec4(c, 1.0);
        }`,
    }));
    this.envScene.add(dome);
    this.dome = dome;
    this.target = null;
    this.timer = 0;
    this.roots = new Map(); // root -> intensity
  }

  get texture() { return this.target?.texture ?? null; }

  update(dt) {
    this.timer -= dt;
    if (this.target && this.timer > 0) return;
    this.timer = this.interval;
    const hemi = this.scene.children.find((o) => o.isHemisphereLight);
    const sun = this.scene.children.find((o) => o.isDirectionalLight);
    const u = this.uniforms;
    if (hemi) {
      // The hemisphere sky colour is a zenith/horizon mix; lift it toward white for the horizon band.
      u.zenith.value.copy(hemi.color).multiplyScalar(hemi.intensity * 0.55);
      u.horizon.value.copy(hemi.color).lerp(new THREE.Color(1, 1, 1), 0.45).multiplyScalar(hemi.intensity * 0.6);
      u.ground.value.copy(hemi.groundColor).multiplyScalar(hemi.intensity * 0.5);
    }
    if (sun) {
      u.sunDir.value.copy(sun.position).normalize();
      u.sunColor.value.copy(sun.color).multiplyScalar(sun.intensity * 0.3);
    }
    const old = this.target;
    this.target = this.pmrem.fromScene(this.envScene, 0, 0.1, 100);
    for (const [root, intensity] of this.roots) this.apply(root, intensity);
    old?.dispose();
  }

  // Light every standard material under root with the sky, now and whenever it is rebuilt.
  attach(root, intensity = 1) {
    this.roots.set(root, intensity);
    if (!this.target) this.update(0);
    this.apply(root, intensity);
  }

  detach(root) { this.roots.delete(root); }

  apply(root, intensity) {
    root.traverse((o) => {
      for (const m of [o.material].flat()) {
        if (!m?.isMeshStandardMaterial) continue;
        m.envMap = this.texture;
        m.envMapIntensity = intensity;
      }
    });
  }

  dispose() {
    this.target?.dispose();
    this.pmrem.dispose();
    this.dome.geometry.dispose();
    this.dome.material.dispose();
  }
}
