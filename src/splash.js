import * as THREE from 'three';

const MAX = 5000; // a breaching whale throws up over 2000 at once
const DROP = 0;
const MIST = 1;
const JETS = 6;

// Pooled spray particles, used for waves hitting the raft and creatures entering the water.
// Drops are small and fall fast, drawn stretched along their motion; mist is large,
// soft and slows down in the air, then drifts off with the wind.
export class Splash {
  constructor(scene) {
    this.pos = new Float32Array(MAX * 3);
    this.vel = new Float32Array(MAX * 3);
    this.life = new Float32Array(MAX);
    this.decay = new Float32Array(MAX);
    this.size = new Float32Array(MAX);
    this.kind = new Float32Array(MAX);
    this.cursor = 0;
    this.surges = []; // waves still breaking against something
    this.wind = new THREE.Vector2();
    for (let i = 0; i < MAX; i++) this.pos[i * 3 + 1] = -1000;

    const geo = new THREE.BufferGeometry();
    const attr = (array, n) => new THREE.BufferAttribute(array, n).setUsage(THREE.DynamicDrawUsage);
    geo.setAttribute('position', attr(this.pos, 3));
    geo.setAttribute('aVel', attr(this.vel, 3));
    geo.setAttribute('aLife', attr(this.life, 1));
    geo.setAttribute('aSize', attr(this.size, 1));
    geo.setAttribute('aKind', attr(this.kind, 1));
    this.geo = geo;

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: new THREE.Color('#ffffff') },
        uScale: { value: 800 },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aVel;
        attribute float aLife;
        attribute float aSize;
        attribute float aKind;
        uniform float uScale;
        varying float vLife;
        varying float vKind;
        varying float vSeed;
        varying vec2 vDir;
        varying float vStretch;
        void main() {
          vLife = aLife;
          vKind = aKind;
          vSeed = fract(aSize * 971.0) * 50.0;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vec2 sv = (modelViewMatrix * vec4(aVel, 0.0)).xy;
          float speed = length(sv);
          vDir = speed > 1e-3 ? sv / speed : vec2(0.0, 1.0);
          // A drop smears over about a fiftieth of a second of travel.
          vStretch = aKind < 0.5 ? clamp(1.0 + speed * 0.02 / aSize, 1.0, 4.0) : 1.0;
          float grow = aKind < 0.5 ? 0.6 + 0.4 * aLife : 1.9 - 0.9 * aLife;
          gl_PointSize = max(aSize * vStretch * grow * uScale / -mv.z, 1.0);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying float vLife;
        varying float vKind;
        varying float vSeed;
        varying vec2 vDir;
        varying float vStretch;
        float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float noise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          return mix(mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
                     mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x), f.y);
        }
        void main() {
          vec2 c = vec2(gl_PointCoord.x - 0.5, 0.5 - gl_PointCoord.y);
          float a;
          if (vKind < 0.5) {
            vec2 q = vec2(dot(c, vDir), dot(c, vec2(-vDir.y, vDir.x)) * vStretch);
            a = smoothstep(0.5, 0.2, length(q)) * smoothstep(0.0, 0.35, vLife) * 0.85;
          } else {
            float n = noise(c * 5.0 + vSeed) * 0.6 + noise(c * 12.0 + vSeed) * 0.4;
            a = smoothstep(0.5, 0.05, length(c)) * smoothstep(0.2, 0.75, n + vLife * 0.25) * vLife * 0.55;
          }
          if (a < 0.01) discard;
          gl_FragColor = vec4(uColor, a);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`,
      transparent: true,
      depthWrite: false,
    });
    this.points = new THREE.Points(geo, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 1; // after the water
    scene.add(this.points);
  }

  setViewport(heightPx, fovDeg) {
    this.material.uniforms.uScale.value = heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(fovDeg) / 2));
  }

  spawn(kind, x, y, z, vx, vy, vz, size, seconds) {
    const i = this.cursor;
    this.cursor = (this.cursor + 1) % MAX;
    this.pos[i * 3] = x;
    this.pos[i * 3 + 1] = y;
    this.pos[i * 3 + 2] = z;
    this.vel[i * 3] = vx;
    this.vel[i * 3 + 1] = vy;
    this.vel[i * 3 + 2] = vz;
    this.kind[i] = kind;
    this.size[i] = size;
    this.life[i] = 1;
    this.decay[i] = 1 / seconds;
  }

  // A round splash, thrown up from a point.
  emit(x, y, z, count, power = 2, spread = 1, dir = null) {
    for (let n = 0; n < count; n++) {
      const ang = Math.random() * Math.PI * 2;
      const r = Math.random() * spread;
      const cx = Math.cos(ang) * r;
      const cz = Math.sin(ang) * r;
      this.spawn(
        DROP, x + cx * 0.3, y, z + cz * 0.3,
        cx * 1.2 + (dir?.x ?? 0), power * (0.5 + Math.random() * 0.7), cz * 1.2 + (dir?.z ?? 0),
        0.03 + Math.random() * 0.07, 0.6 + Math.random() * 0.65,
      );
    }
  }

  // A wave breaking against a wall, like surf on a rock: a ragged curtain of water
  // along the wall for a moment, with fingers shooting higher than the rest.
  // (x, y, z) is the middle of the contact, (nx, nz) points away from the wall,
  // width is half the length of the curtain, strength is 0..1, and lift is how fast
  // the water surface is rising there, which carries the spray up with it.
  surge({ x, y, z, nx, nz, strength, width, lift = 0 }) {
    const jets = Array.from({ length: JETS }, () => ({
      at: (Math.random() * 2 - 1) * width,
      power: 0.45 + Math.random() * 0.55,
      lean: (Math.random() - 0.5) * 0.7,
    }));
    this.surges.push({
      x, y, z, nx, nz, strength, lift, jets, age: 0,
      seconds: 0.14 + 0.2 * strength,
      drops: 40 + 420 * strength,
      mist: 4 + 34 * strength,
      emitted: 0, misted: 0,
    });
  }

  updateSurge(s, dt) {
    s.age += dt;
    s.y += s.lift * dt;
    const done = Math.min(s.age / s.seconds, 1);
    const fade = 1 - 0.5 * done; // the first water goes highest
    const launch = (1.9 + 3.9 * s.strength) * fade;
    const throwFrom = (kind) => {
      const jet = s.jets[Math.floor(Math.random() * JETS)];
      const mist = kind === MIST;
      const loose = (Math.random() + Math.random() - 1) * (mist ? 0.35 : 0.22);
      const along = jet.at + loose;
      // Along the wall is the outward direction turned a quarter.
      const tx = -s.nz;
      const tz = s.nx;
      const up = launch * jet.power * (0.35 + 0.65 * Math.sqrt(Math.random())) * (mist ? 0.75 : 1);
      // Most water is thrown back off the wall; some carries over it.
      const out = (Math.random() < 0.3 ? -0.7 : 1) * Math.random() * (0.35 + 0.9 * s.strength);
      const side = up * jet.lean * 0.5 + loose * 1.5;
      this.spawn(
        kind, s.x + tx * along, s.y + Math.random() * 0.05, s.z + tz * along,
        s.nx * out + tx * side, up + s.lift, s.nz * out + tz * side,
        mist ? 0.14 + Math.random() * (0.12 + 0.3 * s.strength) : 0.009 + Math.random() ** 3 * 0.035,
        mist ? 0.5 + Math.random() * 0.6 : 0.7 + Math.random() * 0.6,
      );
    };
    for (; s.emitted < s.drops * done; s.emitted++) throwFrom(DROP);
    for (; s.misted < s.mist * done; s.misted++) throwFrom(MIST);
    return done < 1;
  }

  update(dt, lightColor) {
    this.material.uniforms.uColor.value.copy(lightColor);
    this.surges = this.surges.filter((s) => this.updateSurge(s, dt));
    const drag = Math.exp(-2.6 * dt);
    for (let i = 0; i < MAX; i++) {
      if (this.life[i] <= 0) continue;
      this.life[i] -= dt * this.decay[i];
      if (this.life[i] <= 0) {
        this.life[i] = 0;
        this.pos[i * 3 + 1] = -1000;
        continue;
      }
      if (this.kind[i] === MIST) {
        this.vel[i * 3] = this.wind.x + (this.vel[i * 3] - this.wind.x) * drag;
        this.vel[i * 3 + 1] = this.vel[i * 3 + 1] * drag - 2.2 * dt;
        this.vel[i * 3 + 2] = this.wind.y + (this.vel[i * 3 + 2] - this.wind.y) * drag;
      } else {
        this.vel[i * 3 + 1] -= 9.81 * dt;
      }
      this.pos[i * 3] += this.vel[i * 3] * dt;
      this.pos[i * 3 + 1] += this.vel[i * 3 + 1] * dt;
      this.pos[i * 3 + 2] += this.vel[i * 3 + 2] * dt;
    }
    for (const name in this.geo.attributes) this.geo.attributes[name].needsUpdate = true;
  }
}
