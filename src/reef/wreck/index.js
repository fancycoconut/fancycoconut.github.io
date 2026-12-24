import * as THREE from 'three';
import { waterState } from '../../waves.js';
import { Kit, MATERIAL, place, seededRandom } from './kit.js';
import { buildShip } from './ship.js';
import { strewCargo } from './cargo.js';
import { wreckVertex, wreckFragment, wreckShadowVertex } from './shaders.js';
import { shadowFragment } from '../shaders.js';

// A sunken pirate ship and its treasure, which sometimes turns up in the shallows. The raft
// drifts past it once per shallow spell. It lies in a hollow the currents have scoured in the sand.
const REACH = 11;        // metres from its middle to its ends
const HOLLOW_REACH = 17; // metres to the rim of the hollow
const SAND_Y = -5.1;     // the bottom of the hollow
const KEEL_BURIED = 1.0;
const HEEL = 0.19;       // leaning towards the viewer, so both side and deck are seen
const PASS_Z = -23;      // how far out it is as it crosses the middle of the view
const GROWTH = ['bush', 'brain', 'sponge', 'fan', 'staghorn', 'boulder'];

export class Wreck {
  // chance: 0..1 per shallow spell. forced: always there, and already in view (?wreck).
  constructor(uniforms, { chance, drift, density, forced }) {
    this.chance = chance;
    this.drift = drift;
    this.forced = forced;
    this.active = false;
    this.wasShallow = false;
    this.awaitingShallows = false; // called up over deep water, which has yet to clear
    this.hollow = uniforms.uWreck.value; // x, z (seabed space), height of the sand, 1 while it is there
    this.sandY = SAND_Y;

    const kit = new Kit(seededRandom(29));
    const shipFrame = place(0, -KEEL_BURIED, 0, HEEL, 0, 0.035);
    kit.frame = shipFrame;
    buildShip(kit);
    kit.frame = new THREE.Matrix4();
    strewCargo(kit, shipFrame, density);
    this.kit = kit;
    const geometry = kit.build();

    this.mesh = new THREE.Mesh(geometry, new THREE.ShaderMaterial({ uniforms, vertexShader: wreckVertex, fragmentShader: wreckFragment, side: THREE.DoubleSide }));
    this.shadow = new THREE.Mesh(geometry, new THREE.ShaderMaterial({
      uniforms, vertexShader: wreckShadowVertex, fragmentShader: shadowFragment, side: THREE.DoubleSide, depthTest: false, depthWrite: false,
    }));
    this.shadow.frustumCulled = false; // it is drawn flat, from above, by its shader
    this.mesh.visible = this.shadow.visible = false;
  }

  // Spots where coral has taken hold, as { shape, pos, normal }.
  footholds(count) {
    const { position, normal, surf, rnd } = this.kit;
    const spots = [];
    for (let tries = 0; spots.length < count && tries < count * 60; tries++) {
      const i = Math.floor(rnd() * (position.length / 3));
      const material = surf[i * 4 + 3];
      const [x, y] = [position[i * 3], position[i * 3 + 1]];
      const [up, open] = [normal[i * 3 + 1], surf[i * 4 + 1]];
      const onSparTip = Math.abs(x) > 6.8 || (y > 2.7 && x > -3);
      if ((material !== MATERIAL.wood && material !== MATERIAL.iron) || onSparTip || y < 0.25 || up < 0.35 || open < 0.5) continue;
      const pos = new THREE.Vector3().fromArray(position, i * 3);
      if (spots.some((s) => s.pos.distanceTo(pos) < 0.7)) continue;
      spots.push({ shape: GROWTH[spots.length % GROWTH.length], pos, normal: new THREE.Vector3().fromArray(normal, i * 3) });
    }
    return spots;
  }

  // Returns true when the wreck has just come or gone, so the sand and reef need redoing.
  update(reveal, halfWidthAt) {
    const isShallow = reveal > 0.02;
    const begins = isShallow && !this.wasShallow;
    this.wasShallow = isShallow;
    if (isShallow) this.awaitingShallows = false;
    if (this.active) return this.follow(isShallow, halfWidthAt);
    if (!begins) return false;
    if (this.forced) return this.settle(5);
    return Math.random() < this.chance && this.settle(halfWidthAt(PASS_Z) + REACH + 2);
  }

  // Cheat: put it in view now, whatever the sea is doing.
  summon() {
    this.awaitingShallows = true;
    this.settle(5);
  }

  // Put it down x metres to the right of the view's middle; it will cross the middle at PASS_Z.
  settle(x) {
    this.active = true;
    this.yaw = (Math.random() - 0.5) * 0.7;
    const secondsToMiddle = x / this.drift.x;
    const z = PASS_Z + this.drift.z * secondsToMiddle;
    this.hollow.set(x + waterState.drift.x, z + waterState.drift.y, SAND_Y, 1);
    this.follow(true, () => Infinity);
    return true;
  }

  // Slides past with the seabed; gone once it is out of view or the water deepens.
  follow(isShallow, halfWidthAt) {
    const x = this.hollow.x - waterState.drift.x;
    const z = this.hollow.y - waterState.drift.y;
    this.active = (isShallow || this.awaitingShallows) && x > -halfWidthAt(z) - HOLLOW_REACH - 2;
    this.mesh.visible = this.shadow.visible = this.active;
    this.hollow.w = this.active ? 1 : 0;
    for (const mesh of [this.mesh, this.shadow]) {
      mesh.position.set(x, SAND_Y, z);
      mesh.rotation.y = this.yaw;
    }
    return !this.active;
  }

  // Whether a reef patch would grow through the ship.
  covers(patch) {
    return this.active && Math.hypot(patch.ox - this.hollow.x, patch.oz - this.hollow.y) < REACH + patch.r * 0.5;
  }

  // The seabed height with the hollow pressed into it. The same sum as in the seabed's shader.
  sand(height, ox, oz) {
    if (!this.active) return height;
    const rim = THREE.MathUtils.smoothstep(Math.hypot(ox - this.hollow.x, oz - this.hollow.y), 9, HOLLOW_REACH);
    return THREE.MathUtils.lerp(SAND_Y + (height + 4.1) * 0.2, height, rim);
  }
}
