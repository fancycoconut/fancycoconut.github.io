import * as THREE from 'three';

const MAX = 800;

// Pooled spray particles, used for waves hitting the raft and creatures entering the water.
export class Splash {
  constructor(scene) {
    this.pos = new Float32Array(MAX * 3);
    this.vel = new Float32Array(MAX * 3);
    this.life = new Float32Array(MAX);
    this.decay = new Float32Array(MAX);
    this.size = new Float32Array(MAX);
    this.cursor = 0;
    for (let i = 0; i < MAX; i++) this.pos[i * 3 + 1] = -1000;

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(this.pos, 3).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aLife', new THREE.BufferAttribute(this.life, 1).setUsage(THREE.DynamicDrawUsage));
    geo.setAttribute('aSize', new THREE.BufferAttribute(this.size, 1));
    this.geo = geo;

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color('#ffffff') },
        uScale: { value: 800 },
      },
      vertexShader: /* glsl */ `
        attribute float aLife;
        attribute float aSize;
        uniform float uScale;
        varying float vLife;
        void main() {
          vLife = aLife;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          gl_PointSize = aSize * uScale / -mv.z * (0.6 + 0.4 * aLife);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying float vLife;
        void main() {
          float d = length(gl_PointCoord - 0.5);
          float a = smoothstep(0.5, 0.15, d) * vLife * 0.8;
          if (a < 0.01) discard;
          gl_FragColor = vec4(uColor, a);
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    scene.add(this.points);
  }

  setViewport(heightPx, fovDeg) {
    this.material.uniforms.uScale.value = heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2));
  }

  emit(x, y, z, count, power = 2, spread = 1, dir = null) {
    for (let n = 0; n < count; n++) {
      const i = this.cursor;
      this.cursor = (this.cursor + 1) % MAX;
      const ang = Math.random() * Math.PI * 2;
      const r = Math.random() * spread;
      this.pos[i * 3] = x + Math.cos(ang) * r * 0.3;
      this.pos[i * 3 + 1] = y;
      this.pos[i * 3 + 2] = z + Math.sin(ang) * r * 0.3;
      const up = power * (0.5 + Math.random() * 0.7);
      let vx = Math.cos(ang) * r * 1.2;
      let vz = Math.sin(ang) * r * 1.2;
      if (dir) { vx += dir.x; vz += dir.z; }
      this.vel[i * 3] = vx;
      this.vel[i * 3 + 1] = up;
      this.vel[i * 3 + 2] = vz;
      this.life[i] = 1;
      this.decay[i] = 0.8 + Math.random() * 0.9;
      this.size[i] = 0.05 + Math.random() * 0.12;
    }
    this.geo.attributes.aSize.needsUpdate = true;
  }

  update(dt, lightColor) {
    this.material.uniforms.uColor.value.copy(lightColor);
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt * this.decay[i];
      if (this.life[i] <= 0) {
        this.life[i] = 0;
        this.pos[i * 3 + 1] = -1000;
        continue;
      }
      this.vel[i * 3 + 1] -= 9.81 * dt;
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.geo.attributes.aLife.needsUpdate = true;
  }
}
