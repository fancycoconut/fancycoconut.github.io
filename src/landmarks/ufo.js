import * as THREE from 'three';
import { Kit, WaterSheet, canvasTex, lerp, lightDots, pick, rand, smooth } from './util.js';

// Something that should not be there. It drops out of the sky, hangs over the water, shines a
// beam into the sea, slides sideways far too quickly, does it again, and is gone in a second.

const RIM = 11;
const LAMPS = 18;

function hullTexture() {
  return canvasTex(1024, 256, (x, w, h) => {
    x.fillStyle = '#a9b0b6'; x.fillRect(0, 0, w, h);
    for (let i = 0; i < 500; i++) { // brushed metal
      x.fillStyle = `rgba(${pick(['255,255,255', '40,50,60'])},${rand(0.02, 0.09)})`;
      x.fillRect(0, rand(0, h), w, rand(0.5, 2));
    }
    for (let ring = 0; ring < 7; ring++) {
      const y = (ring / 7) * h, n = [24, 36, 18, 36, 24, 18, 12][ring];
      x.fillStyle = 'rgba(20,28,36,0.55)'; x.fillRect(0, y, w, 1.5);
      for (let k = 0; k < n; k++) {
        const px = ((k + (ring % 2) * 0.5) / n) * w;
        x.fillStyle = 'rgba(20,28,36,0.45)'; x.fillRect(px, y, 1.5, h / 7);
        if (Math.random() < 0.3) { x.fillStyle = `rgba(${pick(['20,30,40', '225,235,240'])},0.16)`; x.fillRect(px, y, w / n, h / 7); }
      }
    }
  });
}

const lathe = (pts, seg = 72) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);

// A cone of light, brightest at the top and towards its middle.
function beamCone(rTop, rBottom, strength) {
  const g = new THREE.CylinderGeometry(rTop, rBottom, 1, 48, 12, true).translate(0, -0.5, 0);
  return new THREE.Mesh(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending,
    uniforms: { uOn: { value: 0 }, uTime: { value: 0 }, uColor: { value: new THREE.Color('#8fffe0') } },
    vertexShader: `
      varying vec2 vUv; varying float vFace;
      void main() {
        vUv = uv;
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        vFace = abs(dot(normalize(normalMatrix * normal), normalize(-mv.xyz)));
        gl_Position = projectionMatrix * mv;
      }`,
    fragmentShader: `
      uniform float uOn, uTime; uniform vec3 uColor;
      varying vec2 vUv; varying float vFace;
      void main() {
        float down = 1.0 - vUv.y;
        float reach = smoothstep(0.0, 0.08, uOn * 1.1 - down);      // the beam extends downwards
        float bands = 0.8 + 0.2 * sin(down * 46.0 + uTime * 7.0);   // faint pulses climbing it
        float a = pow(vFace, 1.6) * mix(1.0, 0.45, down) * bands * reach * ${strength.toFixed(2)};
        gl_FragColor = vec4(uColor * a, a);
        #include <colorspace_fragment>
      }`,
  }));
}

export function ufo() {
  const group = new THREE.Group();
  const craft = new THREE.Group();
  const tilt = new THREE.Group();
  craft.add(tilt);
  group.add(craft);

  const metal = new THREE.MeshStandardMaterial({ map: hullTexture(), metalness: 0.85, roughness: 0.3, side: THREE.DoubleSide, emissive: '#2f7f70', emissiveIntensity: 0 });
  const disc = new THREE.Mesh(lathe([
    [2.6, -2.1], [4.4, -1.95], [7.4, -1.25], [9.8, -0.55], [10.8, -0.22], [RIM, 0], [10.75, 0.2], [9.4, 0.55], [7, 1.1], [5.2, 1.65], [4.3, 2.15], [4.1, 2.4],
  ]), metal);
  tilt.add(disc);

  // Raised ribs, a collar under the dome, landing-gear pods.
  const kit = new Kit();
  for (let i = 0; i < 12; i++) {
    const a = (i / 12) * Math.PI * 2, c = Math.cos(a), s = Math.sin(a);
    kit.rod([c * 4.6, 2, s * 4.6], [c * 9.6, 0.58, s * 9.6], 0.12, '#7d868d');
    kit.rod([c * 4.6, -1.98, s * 4.6], [c * 9.6, -0.68, s * 9.6], 0.14, '#6a7279');
  }
  kit.put(new THREE.TorusGeometry(4.15, 0.22, 8, 60), '#5c656c', 0, 2.4, 0, [Math.PI / 2, 0, 0]);
  kit.put(new THREE.TorusGeometry(RIM - 0.05, 0.16, 8, 90), '#59626a', 0, 0, 0, [Math.PI / 2, 0, 0]);
  kit.put(new THREE.TorusGeometry(3.1, 0.3, 8, 48), '#4c545a', 0, -2.1, 0, [Math.PI / 2, 0, 0]);
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + 0.5;
    kit.ball(Math.cos(a) * 6.3, -1.6, Math.sin(a) * 6.3, 1.05, '#8c959b', [1, 0.7, 1]);
  }
  tilt.add(kit.mesh({ metalness: 0.8, roughness: 0.35 }));

  // Glass dome, lit from within, with somebody in it.
  const inside = new Kit();
  inside.cyl(0, 2.5, 0, 3.9, 3.9, 0.2, '#2c4a48', 24);
  for (const [x, z, s] of [[-1.1, 0.4, 1], [1.2, -0.2, 0.9]]) {
    inside.ball(x, 3.2 * s, z, 0.45, '#7f9a86', [0.9, 1.3, 0.8]);
    inside.ball(x, 4.1 * s, z, 0.55, '#93ae98', [0.95, 1.15, 0.95]);
    for (const e of [-0.24, 0.24]) inside.ball(x + e, 4.1 * s, z + 0.46, 0.17, '#080a0a', [0.9, 1.4, 0.6]);
  }
  const cabin = inside.mesh();
  cabin.material.dispose();
  cabin.material = new THREE.MeshBasicMaterial({ vertexColors: true }); // lit by the cabin itself
  const dome = new THREE.Mesh(new THREE.SphereGeometry(4, 40, 16, 0, Math.PI * 2, 0, Math.PI / 2), new THREE.MeshStandardMaterial({
    color: '#bff5e6', transparent: true, opacity: 0.34, roughness: 0.05, metalness: 0.2, emissive: '#4fd8b6', emissiveIntensity: 0.3, depthWrite: false,
  }));
  dome.scale.y = 0.8;
  dome.position.y = 2.4;
  dome.renderOrder = 1;
  tilt.add(cabin, dome);

  // The drive: a glowing well underneath.
  const core = new THREE.Mesh(new THREE.CircleGeometry(2.9, 40).rotateX(Math.PI / 2).translate(0, -2.15, 0), new THREE.MeshBasicMaterial({ color: '#c8fff0' }));
  tilt.add(core);

  // Rim lamps chasing round the edge.
  const at = Array.from({ length: LAMPS }, (_, i) => {
    const a = (i / LAMPS) * Math.PI * 2;
    return [Math.cos(a) * 10.2, -0.62, Math.sin(a) * 10.2];
  });
  const bulbs = new Kit();
  for (const p of at) bulbs.ball(...p, 0.34, '#6d787d');
  const bulbMesh = bulbs.mesh({ emissive: '#ffffff', emissiveIntensity: 0.05 });
  const lamps = lightDots(at, '#ffffff', 3.4);
  lamps.material.vertexColors = true;
  const lampColors = new THREE.BufferAttribute(new Float32Array(LAMPS * 3), 3);
  lamps.geometry.setAttribute('color', lampColors);
  const hues = [new THREE.Color('#49ffd0'), new THREE.Color('#ffb545'), new THREE.Color('#ff4f7a')];
  const halo = lightDots([[0, -2.6, 0]], '#7dffe0', 26);
  tilt.add(bulbMesh, lamps, halo);

  // Beam, the pool of light where it lands, and the sea stirring under it.
  const beam = new THREE.Group();
  beam.position.y = -2.1;
  const cones = [beamCone(2.8, 8, 0.42), beamCone(1.4, 4, 0.4)];
  for (const c of cones) { c.renderOrder = 2; beam.add(c); }
  craft.add(beam);
  const circle = (r, alpha, wrap) => (u, v) => {
    const a = u * Math.PI * 2, d = v * r;
    return [Math.cos(a) * d, Math.sin(a) * d, alpha(v), (Math.cos(a) * d) / wrap, (Math.sin(a) * d) / wrap];
  };
  const pool = new WaterSheet(40, 8, circle(24, (v) => 0.9 * Math.pow(1 - v, 1.8) + 0.5 * (v < 0.36 ? 1 : 0), 1), { color: '#5fffd8', lit: false, additive: true, bias: 800 });
  const churn = new WaterSheet(40, 8, circle(13, (v) => Math.sin(Math.PI * Math.min(1, v * 1.05)), 9), { foam: true, color: '#dffff6', lit: false, lift: 0.4, bias: 800 });
  group.add(pool.mesh, churn.mesh);

  // Droplets drawn up the beam.
  const drops = Array.from({ length: 90 }, () => ({ a: rand(0, 6.3), r: Math.sqrt(Math.random()), h: Math.random(), v: rand(0.08, 0.2) }));
  const mist = lightDots(drops.map(() => [0, 0, 0]), '#d8fff4', 0.7);
  mist.frustumCulled = false;
  group.add(mist);

  let clock = 0, next = 0, seg = null, beamOn = 0, spin = 0;
  const from = new THREE.Vector3(), prev = new THREE.Vector3(), vel = new THREE.Vector3();
  let steps = null;

  // Its own flight plan, in place of the drift the other landmarks follow.
  // Each step: seconds, where to, how it moves there, and whether the beam is lit.
  function plan(halfWidth) {
    const side = Math.random() < 0.5 ? 1 : -1;
    const spot = (f) => {
      const z = -rand(95, 135);
      return new THREE.Vector3(f * halfWidth(z), rand(15, 20) * (z / -115), z);
    };
    const a = spot(side * rand(0.35, 0.6)), b = spot(-side * rand(0.1, 0.45)), c = spot(side * rand(0, 0.3));
    const start = new THREE.Vector3(side * 500, 330, -1100);
    const rush = (u) => 1 - Math.pow(1 - u, 5), snap = (u) => smooth(u, 0, 1), flee = (u) => Math.pow(u, 4);
    from.copy(start); prev.copy(start);
    return [
      { time: 2.6, to: a, ease: rush }, { time: 5, to: a },
      { time: rand(11, 15), to: a, beam: true }, { time: 2.5, to: a },
      { time: 0.7, to: b, ease: snap }, { time: 3.5, to: b },
      { time: rand(9, 13), to: b, beam: true }, { time: 2, to: b },
      { time: 0.6, to: c, ease: snap }, { time: 2.2, to: c },
      { time: 1.5, to: new THREE.Vector3(-side * 700, 620, -1300), ease: flee },
    ];
  }

  return {
    group,
    size: RIM,
    // Returns false once it has left.
    fly(dt, halfWidth) {
      steps ??= plan(halfWidth);
      clock += dt;
      while (!seg || clock >= seg.time) {
        if (seg) { clock -= seg.time; from.copy(seg.to); }
        seg = steps[next++];
        if (!seg) return false;
      }
      const u = seg.ease ? seg.ease(clock / seg.time) : 1;
      const p = group.position;
      p.lerpVectors(from, seg.to, u);
      craft.position.y = p.y; // the group itself stays at sea level, for the light on the water
      p.y = 0;
      vel.set(p.x, craft.position.y, p.z).sub(prev).divideScalar(Math.max(dt, 1e-3));
      prev.set(p.x, craft.position.y, p.z);
      return true;
    },
    update(t, env, pos, dt) {
      // Hanging in the air, never quite still; leaning into its dashes.
      const hover = 1 - smooth(vel.length(), 2, 30);
      craft.position.y += (Math.sin(t * 1.3) * 0.5 + Math.sin(t * 2.9) * 0.15) * hover;
      craft.position.x = Math.sin(t * 0.7) * 1.1 * hover;
      const lean = THREE.MathUtils.clamp(-vel.x * 0.004, -0.45, 0.45);
      const k = 1 - Math.exp(-dt * 7);
      craft.rotation.z = lerp(craft.rotation.z, lean + Math.sin(t * 0.9) * 0.05, k);
      craft.rotation.x = lerp(craft.rotation.x, 0.06 + Math.cos(t * 1.1) * 0.05, k);
      spin += dt * 0.5;
      disc.rotation.y = spin;

      beamOn = THREE.MathUtils.clamp(beamOn + (seg?.beam ? dt / 1.2 : -dt / 0.5), 0, 1);
      const flicker = 0.93 + 0.07 * Math.sin(t * 31) * Math.sin(t * 17);
      const glow = lerp(0.4, 1, env.night);
      const drop = Math.max(craft.position.y - 2, 1);
      beam.visible = beamOn > 0.001;
      beam.rotation.set(-craft.rotation.x, 0, -craft.rotation.z); // the beam hangs plumb
      beam.scale.y = drop;
      for (const c of cones) {
        c.material.uniforms.uOn.value = beamOn;
        c.material.uniforms.uTime.value = t;
        c.material.uniforms.uColor.value.set('#8fffe0').multiplyScalar(lerp(0.4, 1, env.night) * flicker);
      }
      const landed = smooth(beamOn, 0.85, 1);
      pool.mesh.visible = churn.mesh.visible = mist.visible = landed > 0;
      if (landed > 0) {
        pool.mesh.position.x = churn.mesh.position.x = mist.position.x = craft.position.x;
        pool.update(group); churn.update(group);
        pool.material.opacity = landed * glow * flicker * 0.75;
        churn.material.opacity = landed * 0.55 * lerp(1, 0.6, env.night);
        churn.mesh.rotation.y = -t * 0.35;
        const p = mist.geometry.attributes.position;
        drops.forEach((d, i) => {
          d.h += d.v * dt * (0.5 + d.h);
          if (d.h > 1) d.h -= 1;
          d.a += dt * 0.8;
          const r = d.r * lerp(7, 2, d.h);
          p.setXYZ(i, Math.cos(d.a) * r, d.h * drop, Math.sin(d.a) * r);
        });
        p.needsUpdate = true;
        mist.material.opacity = landed * lerp(0.5, 0.9, env.night);
      }

      core.material.color.set('#c8fff0').multiplyScalar(0.7 + 0.3 * Math.sin(t * 3) + beamOn);
      halo.material.opacity = (0.22 + beamOn * 0.4) * glow;
      cabin.material.color.set('#c8fff0').multiplyScalar(lerp(0.9, 0.6, env.night));
      metal.emissiveIntensity = 0.04 * env.night + 0.05 * beamOn;
      lamps.material.opacity = lerp(0.65, 1, env.night);
      const chase = t * (seg?.beam ? 16 : 7);
      const hue = hues[Math.floor(t / 5) % hues.length];
      for (let i = 0; i < LAMPS; i++) {
        const b = 0.18 + 0.82 * Math.pow(0.5 + 0.5 * Math.cos(((i * 3) / LAMPS) * Math.PI * 2 - chase), 3);
        lampColors.setXYZ(i, hue.r * b, hue.g * b, hue.b * b);
      }
      lampColors.needsUpdate = true;
    },
  };
}
