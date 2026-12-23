import { waterState } from './waves.js';

export const MAX_FOAM_PATCHES = 10;
const PATCH_LIFE = 5.5; // seconds until a patch has dissolved

// Foam the raft leaves on the water: tells the water shader where the hull is
// and keeps a pool of patches that spread and dissolve where waves struck it.
export class HullFoam {
  constructor(uniforms, raft) {
    this.uniforms = uniforms;
    this.raft = raft;
    this.cursor = 0;
    uniforms.uRaftHalf.value.copy(raft.halfSize);
  }

  // x, z in world space; stored in water space so patches drift away with the water.
  add(x, z, strength) {
    this.uniforms.uFoamPatches.value[this.cursor].set(x + waterState.drift.x, z + waterState.drift.y, 0, strength);
    this.cursor = (this.cursor + 1) % MAX_FOAM_PATCHES;
  }

  update(dt) {
    for (const hit of this.raft.impacts) this.add(hit.x, hit.z, Math.min(1, 0.55 + hit.strength * 0.45));
    for (const p of this.uniforms.uFoamPatches.value) {
      if (p.w <= 0) continue;
      p.z += dt / PATCH_LIFE;
      if (p.z >= 1) p.w = 0;
    }
    const { position, rotation } = this.raft.root;
    this.uniforms.uRaft.value.set(position.x, position.z, Math.cos(rotation.y), Math.sin(rotation.y));
    this.uniforms.uRaftSurge.value = this.raft.surge;
  }
}
