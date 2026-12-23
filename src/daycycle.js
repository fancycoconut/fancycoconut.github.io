import * as THREE from 'three';

// Palette keyed by sun elevation (sin of the sun angle, -1..1).
const KEYS = [
  { e: -1.0, zenith: '#050a1c', horizon: '#0f1b33', sun: '#000000', cloudLight: '#161e2e', cloudDark: '#05080f', shallow: '#072230', deep: '#020a14', hemi: 0.25 },
  { e: -0.22, zenith: '#060c22', horizon: '#121f3a', sun: '#000000', cloudLight: '#1c2436', cloudDark: '#070b14', shallow: '#082431', deep: '#020b15', hemi: 0.28 },
  { e: -0.08, zenith: '#131a3a', horizon: '#3e3352', sun: '#000000', cloudLight: '#4a3f5e', cloudDark: '#18162b', shallow: '#0a2833', deep: '#030c17', hemi: 0.3 },
  { e: 0.0, zenith: '#283d72', horizon: '#e07a52', sun: '#ff5e22', cloudLight: '#ff9566', cloudDark: '#4a3858', shallow: '#0f4651', deep: '#05182d', hemi: 0.5 },
  { e: 0.1, zenith: '#3b68a6', horizon: '#efb58a', sun: '#ffab68', cloudLight: '#ffcfa6', cloudDark: '#6a6888', shallow: '#13737f', deep: '#092c4c', hemi: 0.8 },
  { e: 0.3, zenith: '#4784ca', horizon: '#cdd9e5', sun: '#fff0d6', cloudLight: '#f2f4f8', cloudDark: '#7b88a4', shallow: '#189aa2', deep: '#0a385f', hemi: 1.0 },
  { e: 1.0, zenith: '#2d70c2', horizon: '#bbd5eb', sun: '#fff8ee', cloudLight: '#ffffff', cloudDark: '#8896b2', shallow: '#1eaeae', deep: '#0b426d', hemi: 1.1 },
].map((k) => ({
  ...k,
  zenith: new THREE.Color(k.zenith),
  horizon: new THREE.Color(k.horizon),
  sun: new THREE.Color(k.sun),
  cloudLight: new THREE.Color(k.cloudLight),
  cloudDark: new THREE.Color(k.cloudDark),
  shallow: new THREE.Color(k.shallow),
  deep: new THREE.Color(k.deep),
}));

const smooth = (a, b, x) => {
  const t = Math.min(Math.max((x - a) / (b - a), 0), 1);
  return t * t * (3 - 2 * t);
};

export class DayCycle {
  constructor(scene, shared, water) {
    this.shared = shared;
    this.water = water;
    this.sunLight = new THREE.DirectionalLight('#ffffff', 3);
    this.moonLight = new THREE.DirectionalLight('#9fb4ff', 0.3);
    this.hemi = new THREE.HemisphereLight('#bcd6ff', '#0b3a5a', 1);
    scene.add(this.sunLight, this.sunLight.target, this.moonLight, this.moonLight.target, this.hemi);
    this.sunElevation = 0;
    this.night = 0;
  }

  // timeOfDay: 0 sunrise, 0.25 noon, 0.5 sunset, 0.75 midnight.
  update(timeOfDay) {
    const s = this.shared;
    const a = timeOfDay * Math.PI * 2;
    // Rises front-right, sets front-left, so sunrises and sunsets are in view.
    s.uSunDir.value.set(Math.cos(a) * 0.78, Math.sin(a) * 0.9, -1.4).normalize();
    s.uMoonDir.value.set(-Math.cos(a) * 0.6, -Math.sin(a) * 0.8, -0.7).normalize();
    const e = s.uSunDir.value.y;
    this.sunElevation = e;

    let i = 0;
    while (i < KEYS.length - 2 && e > KEYS[i + 1].e) i++;
    const k0 = KEYS[i];
    const k1 = KEYS[i + 1];
    const t = Math.min(Math.max((e - k0.e) / (k1.e - k0.e), 0), 1);
    s.uZenith.value.lerpColors(k0.zenith, k1.zenith, t);
    s.uHorizon.value.lerpColors(k0.horizon, k1.horizon, t);
    s.uSunColor.value.lerpColors(k0.sun, k1.sun, t);
    s.uCloudLight.value.lerpColors(k0.cloudLight, k1.cloudLight, t);
    s.uCloudDark.value.lerpColors(k0.cloudDark, k1.cloudDark, t);
    this.water.uShallow.value.lerpColors(k0.shallow, k1.shallow, t);
    this.water.uDeep.value.lerpColors(k0.deep, k1.deep, t);
    const hemi = k0.hemi + (k1.hemi - k0.hemi) * t;

    s.uSunVis.value = smooth(-0.06, 0.02, e);
    this.night = smooth(0.0, -0.2, e);
    s.uNight.value = this.night;

    this.sunLight.position.copy(s.uSunDir.value).multiplyScalar(100);
    this.sunLight.color.copy(s.uSunColor.value);
    this.sunLight.intensity = 3.2 * smooth(-0.04, 0.2, e);
    this.moonLight.position.copy(s.uMoonDir.value).multiplyScalar(100);
    this.moonLight.intensity = 0.45 * this.night * smooth(0, 0.2, s.uMoonDir.value.y);
    this.hemi.color.copy(s.uZenith.value).lerp(s.uHorizon.value, 0.4);
    this.hemi.groundColor.copy(this.water.uDeep.value);
    this.hemi.intensity = hemi * 1.4;
  }
}
