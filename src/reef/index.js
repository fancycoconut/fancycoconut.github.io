import * as THREE from 'three';
import { waterState } from '../waves.js';
import { SHAPES } from './shapes.js';
import { detailTexture, causticTexture } from './textures.js';
import { bedVertex, bedFragment, lifeVertex, lifeFragment, shadowVertex, shadowFragment } from './shaders.js';
import { bedHeight, SEABED_DEPTH } from './bed.js';
import { Wreck } from './wreck/index.js';

// A coral reef on a sandy seabed, seen through clear water in the shallow sea state.
// Life grows in patches: rock outcrops covered in coral, and seagrass meadows. Everything
// is placed in "seabed space" (world position + drift), so it stays put while the raft
// drifts over it; only a patch that falls out of view moves, to the far side.
const TILE = 130;         // patches live in a square this wide around the view
const CENTER_Z = -40;     // middle of the visible patch of water
const GRID = 6;           // patches per side of the tile
const BED_CELL = 1.5;     // seabed mesh resolution, metres
const FAR = 32;           // metres beyond which patches use lighter meshes
const SHADOW_AREA = 90;   // metres covered by the shadow texture
const SHADOW_SIZE = 1024;

const CORAL = ['#a8835a', '#8a7d48', '#b8954a', '#c4ae84', '#8f6f94', '#7b86b8', '#c27f86', '#6f9a68'];

// What grows on a reef patch: how many, size range, share growing on rock, colours, squash.
const GROWTH = [
  { shape: 'staghorn', count: [3, 6], size: [0.7, 1.4], onRock: 0.45, colors: ['#a8835a', '#c4a46a', '#7b86b8', '#8f7a4c'] },
  { shape: 'bush', count: [6, 11], size: [0.45, 0.95], onRock: 0.85, colors: ['#c27f86', '#9a6f9c', '#b8954a', '#7f9a62', '#c9b48c'] },
  { shape: 'table', count: [2, 4], size: [0.7, 1.35], onRock: 0.75, colors: ['#94805a', '#7d7a4c', '#8d7a86', '#a08a5c'] },
  { shape: 'brain', count: [2, 4], size: [0.5, 1.3], onRock: 0.35, colors: ['#b0954e', '#8f9a55', '#a8805a'], squash: 0.75 },
  { shape: 'boulder', count: [3, 6], size: [0.4, 1.4], onRock: 0.45, colors: CORAL, squash: 0.75 },
  { shape: 'fan', count: [1, 4], size: [0.6, 1.2], onRock: 0.8, colors: ['#8a4a8c', '#b5533f', '#b88a3a'] },
  { shape: 'sponge', count: [1, 3], size: [0.5, 1.1], onRock: 0.6, colors: ['#c08a3a', '#8a6ab0', '#b0603a'] },
  { shape: 'grass', count: [2, 6], size: [0.5, 0.9], onRock: 0, colors: ['#5c7a34', '#6f8438'] },
];
const FISH_COLORS = ['#3f7fc0', '#d8b23a', '#4f8f8a', '#c98a4a'];
const FAR_SHAPES = ['rockA', 'rockB', 'staghorn', 'bush', 'brain', 'boulder'];
const UP = new THREE.Vector3(0, 1, 0);

const wrap = (v, centre) => THREE.MathUtils.euclideanModulo(v - centre + TILE / 2, TILE) - TILE / 2 + centre;

export class Reef {
  // density: 0..1, how much life to grow (phones get less).
  // wreck: { chance, drift, forced }, see Wreck.
  constructor(scene, shared, waterUniforms, { density = 1, wreck } = {}) {
    let s = 11;
    this.rnd = () => ((s = (s * 16807) % 2147483647) / 2147483647);
    this.density = density;

    this.shadowTarget = new THREE.WebGLRenderTarget(SHADOW_SIZE, SHADOW_SIZE, { depthBuffer: false });
    const own = {
      uDrift: { value: waterState.drift },
      uShallow: waterUniforms.uShallow,
      uDeep: waterUniforms.uDeep,
      uRipple: waterUniforms.uRipple,
      uWindDir: waterUniforms.uWindDir,
      uRaft: waterUniforms.uRaft,
      uRaftHalf: waterUniforms.uRaftHalf,
      uReveal: { value: 0 },
      uCenterZ: { value: CENTER_Z },
      uDetail: { value: detailTexture() },
      uCaustics: { value: causticTexture() },
      uShadow: { value: this.shadowTarget.texture },
      uShadowArea: { value: new THREE.Vector3(0, 0, SHADOW_AREA) },
      uWreck: { value: new THREE.Vector4() },
      uPatches: { value: Array.from({ length: GRID * GRID }, () => new THREE.Vector4()) },
    };
    this.uniforms = own;
    const uniforms = { ...shared, ...own };

    const cells = Math.round(360 / BED_CELL);
    const bedGeo = new THREE.PlaneGeometry(360, 360, cells, cells);
    bedGeo.rotateX(-Math.PI / 2);
    this.bed = new THREE.Mesh(bedGeo, new THREE.ShaderMaterial({ uniforms, vertexShader: bedVertex(GRID * GRID), fragmentShader: bedFragment }));
    this.bed.position.y = 1 - SEABED_DEPTH;
    this.bed.frustumCulled = false;
    this.bed.renderOrder = 1; // after the coral, so hidden sand is never shaded

    this.group = new THREE.Group();
    this.group.add(this.bed);
    scene.add(this.group);

    this.geometries = Object.fromEntries(Object.entries(SHAPES).map(([name, make]) => [name, make(false)]));
    this.wreck = new Wreck(uniforms, { ...wreck, density });
    this.plant();
    this.growOnWreck();
    this.createMeshes(uniforms);
    this.group.add(this.wreck.mesh);
    this.shadowScene.add(this.wreck.shadow);

    this.group.visible = false;
    this.frame = 0;
    this.m = new THREE.Matrix4();
    this.size = new THREE.Vector3();
    this.frustum = new THREE.Frustum();
    this.sphere = new THREE.Sphere();
  }

  between([a, b]) { return a + this.rnd() * (b - a); }

  pick(list) { return list[Math.floor(this.rnd() * list.length)]; }

  // Decide what grows where. Items hold a transform local to their patch.
  plant() {
    this.items = Object.fromEntries(Object.keys(SHAPES).map((name) => [name, []]));
    this.schools = [];
    this.patches = [];
    const cell = TILE / GRID;
    for (let i = 0; i < GRID * GRID; i++) {
      const meadow = this.rnd() < 0.3;
      const patch = {
        x: ((i % GRID) + 0.2 + this.rnd() * 0.6) * cell,
        z: (Math.floor(i / GRID) + 0.2 + this.rnd() * 0.6) * cell,
        r: meadow ? this.between([3, 6.5]) : this.between([3, 7]),
        meadow,
        items: [],
        ox: NaN,
        oz: NaN,
      };
      this.patches.push(patch);
      if (meadow) this.growMeadow(patch);
      else this.growReef(patch);
    }
  }

  // Coral and fish have made the wreck their home. It is a patch of its own that comes and goes.
  growOnWreck() {
    this.wreckPatch = { r: 7, items: [], seen: false, far: false };
    for (const { shape, pos, normal } of this.wreck.footholds(Math.round(42 * this.density))) {
      const { colors, squash } = GROWTH.find((g) => g.shape === shape);
      const m = this.matrix(pos, normal.lerp(UP, 0.6).normalize(), this.between([0.22, 0.6]), squash);
      this.add(this.wreckPatch, shape, this.pick(colors), m, false);
    }
    for (let i = 0; i < 26 * this.density; i++) {
      const spot = new THREE.Vector3(this.between([-8, 8]), 0, this.rnd() < 0.5 ? this.between([-5, -3]) : this.between([5, 7]));
      this.add(this.wreckPatch, 'grass', this.pick(['#5c7a34', '#6f8438']), this.matrix(spot, this.tilted(0.2), this.between([0.4, 0.8])), true);
    }
    this.addSchool(this.wreckPatch);
    this.addSchool(this.wreckPatch);
  }

  // Height of the sand in the world.
  sandAt(ox, oz) {
    return this.wreck.sand(bedHeight(ox, oz) - SEABED_DEPTH, ox, oz);
  }

  add(patch, shape, color, matrix, onBed) {
    const list = this.items[shape];
    // No two colonies are quite the same shade.
    const shade = new THREE.Color(color).offsetHSL((this.rnd() - 0.5) * 0.04, (this.rnd() - 0.5) * 0.12, (this.rnd() - 0.5) * 0.1);
    const item = { shape, matrix, onBed, color: shade, world: new THREE.Matrix4(), sand: 0 };
    list.push(item);
    patch.items.push(item);
  }

  // A spot on the sand, more likely near the middle of the patch.
  scatter(patch, reach = 1) {
    const a = this.rnd() * Math.PI * 2;
    const d = this.rnd() ** 0.7 * patch.r * reach;
    return new THREE.Vector3(Math.cos(a) * d, 0, Math.sin(a) * d);
  }

  matrix(pos, normal, size, squash = 1) {
    const q = new THREE.Quaternion().setFromUnitVectors(UP, normal);
    q.multiply(new THREE.Quaternion().setFromAxisAngle(UP, this.rnd() * Math.PI * 2));
    return new THREE.Matrix4().compose(pos, q, new THREE.Vector3(size, size * squash, size));
  }

  tilted(amount) {
    return new THREE.Vector3((this.rnd() - 0.5) * amount, 1, (this.rnd() - 0.5) * amount).normalize();
  }

  growMeadow(patch) {
    const count = Math.round(patch.r * 17 * this.density);
    for (let i = 0; i < count; i++) {
      const m = this.matrix(this.scatter(patch, 1.15), this.tilted(0.2), this.between([0.45, 0.9]));
      this.add(patch, 'grass', this.pick(['#5c7a34', '#6f8438', '#4a6a34']), m, true);
    }
  }

  growReef(patch) {
    // One main outcrop with smaller ones leaning against it.
    const rocks = [];
    const n = 2 + Math.floor(this.rnd() * 4);
    for (let i = 0; i < n; i++) {
      const shape = this.rnd() < 0.5 ? 'rockA' : 'rockB';
      const size = patch.r * (i ? this.between([0.14, 0.32]) : this.between([0.36, 0.5]));
      const at = i ? this.scatter(patch, 0.75) : new THREE.Vector3();
      at.y = -size * 0.12;
      const m = this.matrix(at, this.tilted(0.3), size, Math.min(this.between([0.55, 0.85]), 1.5 / size));
      this.add(patch, shape, this.pick(CORAL), m, false);
      rocks.push({ geo: this.geometries[shape], m, size });
    }
    for (const g of GROWTH) {
      const count = Math.round(this.between(g.count) * (0.55 + patch.r * 0.14) * this.density);
      for (let i = 0; i < count; i++) {
        const spot = this.rnd() < g.onRock ? this.onRock(rocks) : null;
        const size = this.between(g.size) * (spot ? 0.8 : 1);
        const m = spot
          ? this.matrix(spot.pos, spot.normal, size, g.squash)
          : this.matrix(this.scatter(patch, 1.1), this.tilted(0.25), size, g.squash);
        this.add(patch, g.shape, this.pick(g.colors), m, !spot);
      }
    }
    if (this.rnd() < 0.6) this.addSchool(patch);
  }

  // A random upward-facing point on one of the outcrops.
  onRock(rocks) {
    const rock = this.rnd() < 0.6 ? rocks[0] : this.pick(rocks);
    const { position, normal } = rock.geo.attributes;
    const nm = new THREE.Matrix3().getNormalMatrix(rock.m);
    for (let i = 0; i < 20; i++) {
      const k = Math.floor(this.rnd() * position.count);
      const nor = new THREE.Vector3().fromBufferAttribute(normal, k).applyMatrix3(nm).normalize();
      if (nor.y < 0.3) continue;
      const pos = new THREE.Vector3().fromBufferAttribute(position, k).applyMatrix4(rock.m).addScaledVector(nor, -0.04);
      return { pos, normal: nor.lerp(UP, 0.7).normalize() };
    }
    return null;
  }

  addSchool(patch) {
    const count = Math.round((5 + this.rnd() * 9) * this.density);
    const color = new THREE.Color(this.pick(FISH_COLORS));
    const school = { patch, color, fish: [], phase: this.rnd() * 100, pace: 0.1 + this.rnd() * 0.08, dir: this.rnd() < 0.5 ? 1 : -1 };
    for (let i = 0; i < count; i++) {
      const list = this.items.fish;
      const fish = {
        lag: this.rnd() * 1.1, side: (this.rnd() - 0.5) * 1.5, up: (this.rnd() - 0.5) * 0.7, size: this.between([0.22, 0.38]), wobble: this.rnd() * 6.28,
      };
      list.push(fish);
      school.fish.push(fish);
    }
    this.schools.push(school);
  }

  createMeshes(uniforms) {
    const material = new THREE.ShaderMaterial({ uniforms, vertexShader: lifeVertex, fragmentShader: lifeFragment, side: THREE.DoubleSide });
    const shadowMaterial = new THREE.ShaderMaterial({
      uniforms, vertexShader: shadowVertex, fragmentShader: shadowFragment, side: THREE.DoubleSide, depthTest: false, depthWrite: false,
    });
    this.shadowScene = new THREE.Scene();
    this.shadowScene.background = new THREE.Color(1, 1, 1);
    this.shadowCamera = new THREE.Camera();
    this.meshes = {};
    const kinds = Object.entries(this.items).filter(([, list]) => list.length);
    const all = kinds.flatMap(([name, list]) => [
      [name, this.geometries[name], list],
      ...(FAR_SHAPES.includes(name) ? [[`${name}Far`, SHAPES[name](true), list]] : []),
    ]);
    for (const [name, geo, list] of all) {
      geo.setAttribute('aBed', new THREE.InstancedBufferAttribute(new Float32Array(list.length), 1));
      const mesh = new THREE.InstancedMesh(geo, material, list.length);
      const shadow = new THREE.InstancedMesh(geo, shadowMaterial, list.length);
      shadow.instanceMatrix = mesh.instanceMatrix;
      mesh.frustumCulled = shadow.frustumCulled = false;
      mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(list.length * 3), 3);
      this.meshes[name] = { mesh, shadow };
      this.group.add(mesh);
      this.shadowScene.add(shadow);
    }
  }

  // Put a patch down at its new place, turned a new way so the reef never looks repeated.
  settle(patch, ox, oz, angle = (Math.sin(ox * 12.99 + oz * 78.23) * 43758.5) % (Math.PI * 2)) {
    patch.ox = ox;
    patch.oz = oz;
    const turn = new THREE.Matrix4().makeRotationY(angle);
    patch.y = this.sandAt(ox, oz);
    for (const item of patch.items) {
      const e = item.world.multiplyMatrices(turn, item.matrix).elements;
      e[12] += ox;
      e[14] += oz;
      item.sand = this.sandAt(e[12], e[14]);
      e[13] += item.onBed ? item.sand : patch.y;
    }
  }

  // Fill the instance buffers with just the patches in view.
  fill() {
    for (const { mesh } of Object.values(this.meshes)) mesh.count = 0;
    for (const patch of [...this.patches, this.wreckPatch]) {
      if (!patch.seen) continue;
      for (const item of patch.items) this.put(patch.far && FAR_SHAPES.includes(item.shape) ? `${item.shape}Far` : item.shape, item.world, item.sand, item.color);
    }
    for (const name of Object.keys(this.meshes)) this.flush(name);
  }

  put(shape, matrix, sand, color) {
    const { mesh } = this.meshes[shape];
    const i = mesh.count++;
    mesh.setMatrixAt(i, matrix);
    mesh.setColorAt(i, color);
    mesh.geometry.attributes.aBed.setX(i, sand);
  }

  flush(shape) {
    const { mesh, shadow } = this.meshes[shape];
    shadow.count = mesh.count;
    mesh.instanceMatrix.needsUpdate = mesh.instanceColor.needsUpdate = true;
    mesh.geometry.attributes.aBed.needsUpdate = true;
  }

  // Schools circle their outcrop, stretching and bunching as they go.
  swim(t) {
    if (!this.meshes.fish) return;
    this.meshes.fish.mesh.count = 0;
    const { m, size } = this;
    for (const { patch, color, fish, phase, pace, dir } of this.schools) {
      if (!patch.seen) continue;
      const at = (time) => {
        const a = (phase + time * pace) * dir;
        const r = patch.r * (0.75 + 0.25 * Math.sin(a * 2.3 + phase));
        return [Math.cos(a) * r, Math.sin(a) * r * 0.8];
      };
      for (const f of fish) {
        const [x, z] = at(t - f.lag / (pace * patch.r));
        const [x2, z2] = at(t - f.lag / (pace * patch.r) + 0.1);
        const yaw = Math.atan2(-(z2 - z), x2 - x) + Math.sin(t * 1.3 + f.wobble) * 0.12;
        const y = patch.y + 1.5 + f.up + Math.sin(t * 0.6 + f.wobble) * 0.12;
        m.makeRotationY(yaw).scale(size.setScalar(f.size));
        m.setPosition(patch.ox + x + Math.sin(yaw) * f.side, Math.min(y, -1), patch.oz + z + Math.cos(yaw) * f.side);
        this.put('fish', m, patch.y, color);
      }
    }
    this.flush('fish');
  }

  // Cheat: bring the wreck into view now.
  summonWreck() {
    this.wreck.summon();
    this.wreckMoved = true;
  }

  // The hollow has appeared or gone: everything has to sit on the new sand.
  resettle() {
    this.wreckMoved = false;
    for (const patch of this.patches) patch.ox = NaN;
    const { active, hollow, yaw, sandY } = this.wreck;
    this.wreckPatch.seen = active;
    if (!active) return;
    this.settle(this.wreckPatch, hollow.x, hollow.y, yaw);
    this.wreckPatch.y = sandY;
  }

  // reveal: 0 deep ocean (reef hidden), 1 fully shallow.
  update(reveal, renderer, camera, halfWidthAt) {
    this.uniforms.uReveal.value = reveal;
    if (this.wreck.update(reveal, halfWidthAt)) this.wreckMoved = true;
    this.group.visible = reveal > 0.01;
    if (!this.group.visible) return;
    const { x: dx, y: dz } = waterState.drift;

    this.frustum.setFromProjectionMatrix(this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    let changed = this.wreckMoved;
    if (this.wreckMoved) this.resettle();
    this.patches.forEach((patch, i) => {
      const ox = wrap(patch.x - dx, 0) + dx;
      const oz = wrap(patch.z - dz, CENTER_Z) + dz;
      if (!(Math.abs(ox - patch.ox) < 1 && Math.abs(oz - patch.oz) < 1)) {
        this.settle(patch, ox, oz);
        patch.covered = this.wreck.covers(patch);
        this.uniforms.uPatches.value[i].set(ox, oz, patch.covered ? 0.01 : patch.r, patch.meadow ? 1 : 0);
        changed = true;
      }
      this.sphere.center.set(ox - dx, patch.y, oz - dz);
      this.sphere.radius = patch.r * 1.2 + 2.5; // room for shadows reaching into view
      const seen = !patch.covered && this.frustum.intersectsSphere(this.sphere);
      const dist = this.sphere.center.distanceTo(camera.position) - patch.r;
      const far = dist > (patch.far ? FAR - 3 : FAR); // a little slack, so it never flickers
      if (seen !== patch.seen || far !== patch.far) changed = true;
      patch.seen = seen;
      patch.far = far;
    });
    if (changed) {
      this.fill();
      this.frame = 0; // redraw the shadows
    }
    this.swim(waterState.time);

    // Move the seabed mesh in whole cells over the sand, so its shape does not swim.
    this.bed.position.x = -(dx % BED_CELL);
    this.bed.position.z = CENTER_Z - (dz % BED_CELL);

    if (this.frame++ % 3 === 0) this.drawShadows(renderer, dx, dz);
  }

  drawShadows(renderer, dx, dz) {
    const texel = SHADOW_AREA / SHADOW_SIZE;
    const snap = (v) => Math.round(v / texel) * texel;
    this.uniforms.uShadowArea.value.set(snap(dx), snap(dz - SHADOW_AREA / 2 + 12), SHADOW_AREA);
    renderer.setRenderTarget(this.shadowTarget);
    renderer.render(this.shadowScene, this.shadowCamera);
    renderer.setRenderTarget(null);
  }
}
