import * as THREE from 'three';

// Sculpt a creature as one seamless skinned mesh from blended primitives (a signed distance field),
// so limbs grow out of the body the way muscle and fur do instead of being separate tubes.
//
//   const s = new Sculpt();
//   s.ellipsoid([x, y, z], [rx, ry, rz], { bone: 'body', k: 0.05, mirror: true, region: [1, 0, 0, 0], fur: 0.012 });
//   s.cone([ax, ay, az], [bx, by, bz], r1, r2, { ... });
//   const { geometry } = s.build({ min: [...], max: [...], cell: 0.008, bones: { body: 0, head: 1, ... } });
//
// Each primitive carries:
//   k       blend radius into what came before (bigger is softer)
//   mirror  also placed at -z (bodies are symmetric); 'x' mirrors across x instead
//   sub     carve it out instead (eye sockets, mouth corners)
//   bone    'name' or [['a', 0.6], ['b', 0.4]]: which bones move this part
//   region  vec4 the shader can use to tell parts apart (body, head, leg, tail...)
//   fur     fur length on this part, in metres
//   aux     vec2 of extra per-part data for the shader
// The geometry gets: position/normal (the bind pose), skinIndex/skinWeight, region (vec4),
// and aux (vec4: aux.x, aux.y, ambient occlusion, fur length). furScale(x, y, z) can shorten the fur
// in places (bare skin round the eyes and nose).

const v3 = (a) => new THREE.Vector3(...a);

function smin(a, b, k) {
  if (k <= 0) return Math.min(a, b);
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
}
function smax(a, b, k) { return -smin(-a, -b, k); }

// Run a generator to its end, a few milliseconds per animation frame; resolves to what it returns.
export function runOverFrames(steps, budgetMs = 5) {
  return new Promise((resolve, reject) => {
    const run = () => {
      try {
        const t0 = performance.now();
        while (performance.now() - t0 < budgetMs) {
          const r = steps.next();
          if (r.done) { resolve(r.value); return; }
        }
        requestAnimationFrame(run);
      } catch (err) { reject(err); }
    };
    requestAnimationFrame(run);
  });
}

class Prim {
  constructor(opts) {
    this.k = opts.k ?? 0.03;
    this.mirror = opts.mirror === 'x' ? 2 : opts.mirror ? 1 : 0;
    this.sub = !!opts.sub;
    const b = opts.bone ?? 'body';
    this.bones = typeof b === 'string' ? [[b, 1]] : b;
    this.region = opts.region ?? [1, 0, 0, 0];
    this.fur = opts.fur ?? 0.01;
    this.aux = opts.aux ?? [0, 0];
    this.inv = null; // inverse rotation, for rotated ellipsoids
  }
}

export class Sculpt {
  constructor() { this.prims = []; }

  // rot: Euler angles [x, y, z] of the ellipsoid's axes.
  ellipsoid(c, r, opts = {}) {
    const p = new Prim(opts);
    p.type = 0;
    p.c = v3(c);
    p.r = v3(r);
    if (opts.rot) p.inv = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(...opts.rot)).invert();
    p.R = Math.max(...r);
    this.prims.push(p);
    return this;
  }

  // Round cone: a capsule from a (radius r1) to b (radius r2).
  cone(a, b, r1, r2 = r1, opts = {}) {
    const p = new Prim(opts);
    p.type = 1;
    p.a = v3(a);
    p.b = v3(b);
    p.r1 = r1;
    p.r2 = r2;
    p.c = p.a.clone().add(p.b).multiplyScalar(0.5);
    p.R = p.a.distanceTo(p.b) / 2 + Math.max(r1, r2);
    this.prims.push(p);
    return this;
  }

  // Distance from (x, y, z) to one primitive, ignoring blending.
  static dist(p, x, y, z) {
    if (p.mirror === 1) z = Math.abs(z);
    else if (p.mirror === 2) x = Math.abs(x);
    if (p.type === 0) {
      let qx = x - p.c.x, qy = y - p.c.y, qz = z - p.c.z;
      if (p.inv) {
        const e = p.inv.elements;
        const tx = e[0] * qx + e[4] * qy + e[8] * qz;
        const ty = e[1] * qx + e[5] * qy + e[9] * qz;
        const tz = e[2] * qx + e[6] * qy + e[10] * qz;
        qx = tx; qy = ty; qz = tz;
      }
      const ax = qx / p.r.x, ay = qy / p.r.y, az = qz / p.r.z;
      const k0 = Math.hypot(ax, ay, az);
      const k1 = Math.hypot(ax / p.r.x, ay / p.r.y, az / p.r.z);
      return k1 === 0 ? -Math.min(p.r.x, p.r.y, p.r.z) : (k0 * (k0 - 1)) / k1;
    }
    // Inigo Quilez's round cone.
    const bax = p.b.x - p.a.x, bay = p.b.y - p.a.y, baz = p.b.z - p.a.z;
    const l2 = bax * bax + bay * bay + baz * baz;
    const rr = p.r1 - p.r2;
    const a2 = l2 - rr * rr;
    const il2 = 1 / l2;
    const pax = x - p.a.x, pay = y - p.a.y, paz = z - p.a.z;
    const yv = pax * bax + pay * bay + paz * baz;
    const zv = yv - l2;
    const cx = pax * l2 - bax * yv, cy = pay * l2 - bay * yv, cz = paz * l2 - baz * yv;
    const x2 = cx * cx + cy * cy + cz * cz;
    const y2 = yv * yv * l2;
    const z2 = zv * zv * l2;
    const kk = Math.sign(rr) * rr * rr * x2;
    if (Math.sign(zv) * a2 * z2 > kk) return Math.sqrt(x2 + z2) * il2 - p.r2;
    if (Math.sign(yv) * a2 * y2 < kk) return Math.sqrt(x2 + y2) * il2 - p.r1;
    return (Math.sqrt(x2 * a2 * il2) + yv * rr) * il2 - p.r1;
  }

  // Blended field at a point, over a list of primitives (in order).
  static field(list, x, y, z) {
    let f = 1e9;
    for (const p of list) {
      const d = Sculpt.dist(p, x, y, z);
      f = p.sub ? smax(f, -d, p.k) : smin(f, d, p.k);
    }
    return f;
  }

  // Lower bound on the distance from a point to a primitive (and its mirror image).
  static near(p, x, y, z) {
    const d = Math.hypot((p.mirror === 2 ? Math.abs(x) : x) - p.c.x, y - p.c.y, (p.mirror === 1 ? Math.abs(z) : z) - p.c.z);
    return d - p.R;
  }

  // Build the geometry at once (blocks the page for a few hundred ms on a big model)...
  build(opts) {
    const steps = this.steps(opts);
    let r;
    do r = steps.next(); while (!r.done);
    return r.value;
  }

  // ...or a few milliseconds per animation frame, so the scene keeps moving.
  buildAsync(opts, budgetMs = 5) {
    return runOverFrames(this.steps(opts), budgetMs);
  }

  *steps({ min, max, cell, bones, ao = 0.02, skinBlur = 0.03, regionBlur = 0.012, furScale }) {
    const prims = this.prims;
    const nx = Math.ceil((max[0] - min[0]) / cell) + 1;
    const ny = Math.ceil((max[1] - min[1]) / cell) + 1;
    const nz = Math.ceil((max[2] - min[2]) / cell) + 1;
    const grid = new Float32Array(nx * ny * nz);
    const at = (i, j, k) => i + nx * (j + ny * k);
    const B = 6; // block size in cells for the narrow band
    const blockR = (B * cell * Math.sqrt(3)) / 2;

    // Fill the grid block by block: far from the surface one sample covers the whole block,
    // near it every point is evaluated against only the primitives that can reach it.
    for (let bk = 0; bk < nz; bk += B) {
      for (let bj = 0; bj < ny; bj += B) {
        yield;
        for (let bi = 0; bi < nx; bi += B) {
          const cx = min[0] + (bi + B / 2) * cell, cy = min[1] + (bj + B / 2) * cell, cz = min[2] + (bk + B / 2) * cell;
          const list = prims.filter((p) => Sculpt.near(p, cx, cy, cz) < blockR + p.k + cell * 3 + 0.02);
          const adds = list.filter((p) => !p.sub);
          const d0 = adds.length ? Sculpt.field(list, cx, cy, cz) : 1;
          const far = !adds.length || Math.abs(d0) > blockR * 1.6 + cell * 2;
          for (let k = bk; k < Math.min(bk + B, nz); k++) {
            for (let j = bj; j < Math.min(bj + B, ny); j++) {
              for (let i = bi; i < Math.min(bi + B, nx); i++) {
                grid[at(i, j, k)] = far ? (adds.length ? d0 : 1) : Sculpt.field(list, min[0] + i * cell, min[1] + j * cell, min[2] + k * cell);
              }
            }
          }
        }
      }
    }

    // Naive surface nets: one vertex per cell the surface passes through, quads across sign changes.
    const pos = [];
    const cellVert = new Int32Array(nx * ny * nz).fill(-1);
    const corner = new Float32Array(8);
    const EDGES = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
    for (let k = 0; k < nz - 1; k++) {
      for (let j = 0; j < ny - 1; j++) {
        if (!(j & 15)) yield;
        for (let i = 0; i < nx - 1; i++) {
          let mask = 0;
          for (let c = 0; c < 8; c++) {
            const v = grid[at(i + (c & 1), j + ((c >> 1) & 1), k + ((c >> 2) & 1))];
            corner[c] = v;
            if (v < 0) mask |= 1 << c;
          }
          if (mask === 0 || mask === 255) continue;
          let sx = 0, sy = 0, sz = 0, n = 0;
          for (const [a, b] of EDGES) {
            const va = corner[a], vb = corner[b];
            if ((va < 0) === (vb < 0)) continue;
            const t = va / (va - vb);
            sx += (a & 1) + ((b & 1) - (a & 1)) * t;
            sy += ((a >> 1) & 1) + (((b >> 1) & 1) - ((a >> 1) & 1)) * t;
            sz += ((a >> 2) & 1) + (((b >> 2) & 1) - ((a >> 2) & 1)) * t;
            n++;
          }
          cellVert[at(i, j, k)] = pos.length / 3;
          pos.push(min[0] + (i + sx / n) * cell, min[1] + (j + sy / n) * cell, min[2] + (k + sz / n) * cell);
        }
      }
    }
    const idx = [];
    for (let k = 1; k < nz - 1; k++) {
      yield;
      for (let j = 1; j < ny - 1; j++) {
        for (let i = 1; i < nx - 1; i++) {
          const inside = grid[at(i, j, k)] < 0;
          // Edges from this grid point along +x, +y, +z; the four cells around each edge form a quad.
          const tryQuad = (ni, nj, nk, c0, c1, c2, c3) => {
            if ((grid[at(ni, nj, nk)] < 0) === inside) return;
            const a = cellVert[c0], b = cellVert[c1], c = cellVert[c2], d = cellVert[c3];
            if (a < 0 || b < 0 || c < 0 || d < 0) return;
            if (inside) idx.push(a, b, c, a, c, d);
            else idx.push(a, c, b, a, d, c);
          };
          tryQuad(i + 1, j, k, at(i, j, k), at(i, j - 1, k), at(i, j - 1, k - 1), at(i, j, k - 1));
          tryQuad(i, j + 1, k, at(i, j, k), at(i, j, k - 1), at(i - 1, j, k - 1), at(i - 1, j, k));
          tryQuad(i, j, k + 1, at(i, j, k), at(i - 1, j, k), at(i - 1, j - 1, k), at(i, j - 1, k));
        }
      }
    }

    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
    g.setIndex(idx);
    g.computeVertexNormals();

    // Per-vertex data from the primitives around each vertex.
    const count = pos.length / 3;
    const nrm = g.attributes.normal.array;
    const skinIndex = new Uint16Array(count * 4);
    const skinWeight = new Float32Array(count * 4);
    const region = new Float32Array(count * 4);
    const aux = new Float32Array(count * 4);
    const boneW = new Float32Array(Object.keys(bones).length);
    for (let v = 0; v < count; v++) {
      if (!(v & 511)) yield;
      const x = pos[v * 3], y = pos[v * 3 + 1], z = pos[v * 3 + 2];
      boneW.fill(0);
      let rs = 0, r0 = 0, r1 = 0, r2 = 0, r3 = 0, fur = 0, a0 = 0, a1 = 0;
      const local = prims.filter((p) => Sculpt.near(p, x, y, z) < ao * 4 + p.k + 0.02);
      for (const p of local) {
        if (p.sub) continue;
        const d = Math.max(Sculpt.dist(p, x, y, z), 0);
        const ws = Math.exp(-d / skinBlur);
        for (const [name, w] of p.bones) boneW[bones[name]] += ws * w;
        const wr = Math.exp(-d / regionBlur);
        rs += wr;
        r0 += p.region[0] * wr; r1 += p.region[1] * wr; r2 += p.region[2] * wr; r3 += p.region[3] * wr;
        fur += p.fur * wr;
        a0 += p.aux[0] * wr; a1 += p.aux[1] * wr;
      }
      // Four strongest bones.
      const order = [...boneW.keys()].sort((a, b) => boneW[b] - boneW[a]).slice(0, 4);
      const tot = order.reduce((s, b) => s + boneW[b], 0) || 1;
      order.forEach((b, q) => { skinIndex[v * 4 + q] = b; skinWeight[v * 4 + q] = boneW[b] / tot; });
      rs = rs || 1;
      region.set([r0 / rs, r1 / rs, r2 / rs, r3 / rs], v * 4);
      // Ambient occlusion: how much of the field closes in along the normal.
      let occ = 0;
      for (let s = 1; s <= 4; s++) {
        const h = ao * s;
        const f = Sculpt.field(local, x + nrm[v * 3] * h, y + nrm[v * 3 + 1] * h, z + nrm[v * 3 + 2] * h);
        occ += Math.max(h - f, 0) / h / (1 << s);
      }
      aux.set([a0 / rs, a1 / rs, Math.max(0, 1 - occ * 1.6), (fur / rs) * (furScale ? furScale(x, y, z) : 1)], v * 4);
    }
    g.setAttribute('skinIndex', new THREE.Uint16BufferAttribute(skinIndex, 4));
    g.setAttribute('skinWeight', new THREE.Float32BufferAttribute(skinWeight, 4));
    g.setAttribute('region', new THREE.Float32BufferAttribute(region, 4));
    g.setAttribute('aux', new THREE.Float32BufferAttribute(aux, 4));
    g.computeBoundingSphere();
    g.boundingSphere.radius += 0.3; // room for posing
    return g;
  }
}

// GLSL value noise, shared by the coat shaders.
export const NOISE_GLSL = /* glsl */ `
float hash13(vec3 p) { p = fract(p * 0.1031); p += dot(p, p.zyx + 31.32); return fract((p.x + p.y) * p.z); }
float vnoise(vec3 p) {
  vec3 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash13(i), hash13(i + vec3(1,0,0)), f.x), mix(hash13(i + vec3(0,1,0)), hash13(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash13(i + vec3(0,0,1)), hash13(i + vec3(1,0,1)), f.x), mix(hash13(i + vec3(0,1,1)), hash13(i + vec3(1,1,1)), f.x), f.y), f.z) * 2.0 - 1.0;
}
vec3 hash33(vec3 p) { p = fract(p * vec3(0.1031, 0.103, 0.0973)); p += dot(p, p.yxz + 33.33); return fract((p.xxy + p.yxx) * p.zyx); }
// A tilted lattice for fur strands, so they do not line up with the axes.
const mat3 FUR_ROT = mat3(0.8660, 0.3536, -0.3536, -0.5, 0.6124, -0.6124, 0.0, 0.7071, 0.7071);
float fbm(vec3 p) { return vnoise(p) * 0.55 + vnoise(p * 2.03 + 7.1) * 0.3 + vnoise(p * 4.1 + 3.3) * 0.15; }
vec3 srgb(vec3 c) { return pow(c, vec3(2.2)); }
`;

const hashString = (str) => { let h = 0; for (let i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) | 0; return h; };

// A skinned coat, with layered fur shells if shells > 0. coatGLSL defines
// `vec3 coat(vec3 p, vec3 n, vec4 region, vec4 aux)` returning the base colour (sRGB) at bind-pose point p
// with bind-pose normal n, and, with glossy: true, `float coatRoughness(vec3 p, vec4 region)` too.
// Returns { group, meshes, setShells(n), light } where light.value scales the grazing-light sheen.
// skeleton may be null for a plain mesh (then rootBone is ignored).
//   physical  extra MeshPhysicalMaterial settings (iridescence, clearcoat...) instead of a standard material
//   bump      coatGLSL also defines `float coatHeight(vec3 p, vec4 region)`, a bump map in metres
//             bump: 'slope' takes `vec2 coatSlope(vec3 p, vec4 region)` instead, the height's change per
//             pixel across and up the screen: smoother for fine patterns whose slope is known
//   rimColor  tint of the grazing light (warm for skin)
//   physicalGLSL  code run once the physical material is set up; coat() may set the global coatMask for it
export function furCoat(geometry, skeleton, rootBone, {
  coatGLSL, shells = 10, density = 320, roughness = 0.85, comb = [-0.4, -0.7, 0], rim = 0.35, glossy = false,
  physical = null, bump = false, rimColor = [1, 1, 1], physicalGLSL = '', ao = 0.85,
}) {
  const group = new THREE.Group();
  const meshes = [];
  const light = { value: 1 };
  const baseShade = { value: shells ? 0.55 : 1 };
  const key = 'coat' + hashString(coatGLSL) + (glossy ? 'g' : '') + (bump ? 'b' : '') + (physical ? 'p' : '') + rim + rimColor + hashString(physicalGLSL) + 'a' + ao;
  for (let s = 0; s <= shells; s++) {
    const layer = shells ? s / shells : 0;
    const mat = physical ? new THREE.MeshPhysicalMaterial({ roughness, metalness: 0, ...physical }) : new THREE.MeshStandardMaterial({ roughness, metalness: 0 });
    mat.onBeforeCompile = (sh) => {
      sh.uniforms.uLayer = { value: layer };
      sh.uniforms.uDensity = { value: density };
      sh.uniforms.uComb = { value: new THREE.Vector3(...comb) };
      sh.uniforms.uSheen = light;
      sh.uniforms.uBaseShade = baseShade;
      sh.vertexShader = sh.vertexShader
        .replace('#include <common>', `#include <common>
          attribute vec4 region; attribute vec4 aux;
          uniform float uLayer; uniform vec3 uComb;
          varying vec3 vRest; varying vec3 vRestN; varying vec4 vRegion; varying vec4 vAux;`)
        .replace('#include <begin_vertex>', `#include <begin_vertex>
          vRest = position; vRestN = normal; vRegion = region; vAux = aux;
          transformed += objectNormal * aux.w * uLayer + uComb * aux.w * uLayer * uLayer;`);
      sh.fragmentShader = sh.fragmentShader
        .replace('#include <common>', `#include <common>
          uniform float uLayer; uniform float uDensity; uniform float uSheen; uniform float uBaseShade; uniform vec3 uComb;
          varying vec3 vRest; varying vec3 vRestN; varying vec4 vRegion; varying vec4 vAux;
          float coatMask = 0.0;
          ${NOISE_GLSL}
          ${coatGLSL}`)
        .replace('#include <clipping_planes_fragment>', `#include <clipping_planes_fragment>
          if (uLayer > 0.0) {
            // Strands: columns through a fine 3D lattice, thinning toward their tips.
            vec3 q = FUR_ROT * (vRest + uComb * vAux.w * uLayer * 0.8) * uDensity;
            vec3 cell = floor(q);
            float h = hash13(cell);
            float r = length(fract(q) - 0.5 - (hash33(cell) - 0.5) * 0.45);
            float lod = clamp(length(fwidth(q)) * 1.2 - 0.6, 0.0, 1.0);
            float strand = step(r, 0.62 * (1.0 - uLayer) * (0.55 + 0.6 * h)) * step(uLayer, 0.35 + 0.75 * h);
            float keep = mix(strand, step(uLayer, 0.4), lod);
            if (keep < 0.5 || vAux.w < 0.0015) discard;
          }`)
        .replace('#include <color_fragment>', `#include <color_fragment>
          vec3 base = srgb(coat(vRest, normalize(vRestN), vRegion, vAux));
          float fluff = ${shells ? '0.9 + 0.2 * hash13(floor(vRest * uDensity * 0.5))' : '1.0'};
          diffuseColor.rgb = base * (uLayer > 0.0 ? mix(0.55, 1.05, uLayer) : uBaseShade) * mix(1.0, vAux.z, ${ao.toFixed(3)}) * fluff;`)
        .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
          // Light caught in the fur at grazing angles.
          float rim = pow(1.0 - abs(dot(normalize(vNormal), normalize(vViewPosition))), 3.0);
          totalEmissiveRadiance += diffuseColor.rgb * vec3(${rimColor.map((c) => c.toFixed(3)).join(', ')}) * rim * ${rim.toFixed(3)} * uSheen * vAux.z;`);
      if (bump) {
        sh.fragmentShader = sh.fragmentShader.replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
          {
            ${bump === 'slope' ? 'vec2 slope = coatSlope(vRest, vRegion);' : 'float hgt = coatHeight(vRest, vRegion); vec2 slope = vec2(dFdx(hgt), dFdy(hgt));'}
            vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
            vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
            float det = dot(sx, r1);
            vec3 grad = sign(det) * (slope.x * r1 + slope.y * r2);
            normal = normalize(abs(det) * normal - grad);
          }`);
      }
      if (physicalGLSL) {
        sh.fragmentShader = sh.fragmentShader.replace('#include <lights_physical_fragment>', `#include <lights_physical_fragment>
          ${physicalGLSL}`);
      }
      if (glossy) {
        sh.fragmentShader = sh.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
          roughnessFactor = coatRoughness(vRest, vRegion);`);
      }
    };
    mat.customProgramCacheKey = () => key;
    let mesh;
    if (skeleton) {
      mesh = new THREE.SkinnedMesh(geometry, mat);
      if (s === 0 && rootBone) mesh.add(rootBone); // several coats can share one skeleton
      mesh.bind(skeleton);
    } else {
      mesh = new THREE.Mesh(geometry, mat);
    }
    mesh.frustumCulled = false;
    group.add(mesh);
    meshes.push(mesh);
  }
  // Fewer shells when it is small on screen.
  // The skin under the fur is shaded darker only while shells cover it.
  const setShells = (n) => {
    meshes.forEach((m, i) => { m.visible = i === 0 || i <= n * (meshes.length - 1); });
    baseShade.value = !shells ? 1 : n > 0.05 ? 0.55 : 0.92;
  };
  return { group, meshes, setShells, light };
}
