import * as THREE from 'three';

// What a humpback does at the surface, as poses over time. Each move has { seconds, at(t) }, and at(t) gives
//   y        height of mid-body over the water, in metres
//   speed    metres a second over the water
//   pitch    (along) => how steeply the body climbs at a point that far ahead of mid-body, in radians
//   roll     twist about its own length
//   sweep    flippers: 0 held straight out, 1 folded back along the sides
//   raise    flippers: lifted (positive) or lowered
// Moves begin and end with the whale out of sight under water, or where the last one left off.

const { smoothstep, degToRad, lerp } = THREE.MathUtils;

const CRUISE = 2.3;
const DEPTH = -2.7, RISE = 2.55; // mid-body between breaths, and how far it comes up for one
const STRIDE = 22; // metres from one breath to the next
const CREST = STRIDE / 2 / CRUISE; // seconds into a breath when the back is highest

const rollHeight = (d) => DEPTH + RISE * Math.sin((Math.PI * d) / STRIDE) ** 2;
const rollPitch = (d) => Math.atan((RISE * Math.PI / STRIDE) * Math.sin((2 * Math.PI * d) / STRIDE));

// A slow roll through the surface to breathe: head, long back, dorsal fin, gone.
export function breathe() {
  return {
    seconds: STRIDE / CRUISE,
    at: (t) => ({
      y: rollHeight(CRUISE * t),
      speed: CRUISE,
      pitch: (along) => rollPitch(CRUISE * t + along),
      roll: 0, sweep: 0.75, raise: -0.1,
    }),
  };
}

// The deep dive: it arches its back high, then the tail lifts clear and slides under, upright.
const STEEP = degToRad(-80);
const TIP_OVER = 3.6; // seconds from cresting until it points straight down
const SINK = 1.7;
export function flukeUp() {
  const divePitch = (s) => STEEP * smoothstep(s, 0, TIP_OVER);
  const diveSpeed = (s) => lerp(CRUISE, SINK, smoothstep(s, 1, TIP_OVER));
  // Depth follows from swimming along its own nose; summed up once here.
  const STEP = 1 / 30, after = TIP_OVER + 5;
  const depths = [rollHeight(CRUISE * CREST)];
  for (let s = 0; s < after; s += STEP) depths.push(depths.at(-1) + Math.sin(divePitch(s)) * diveSpeed(s) * STEP);
  const depthAt = (s) => {
    const i = Math.min(s / STEP, depths.length - 1.001);
    return lerp(depths[Math.floor(i)], depths[Math.floor(i) + 1], i % 1);
  };
  const pitchAt = (t) => (t < CREST ? rollPitch(CRUISE * t) : divePitch(t - CREST));
  return {
    seconds: CREST + after,
    at(t) {
      const s = Math.max(t - CREST, 0);
      return {
        y: s > 0 ? depthAt(s) : rollHeight(CRUISE * t),
        speed: s > 0 ? diveSpeed(s) * Math.cos(divePitch(s)) : CRUISE,
        // The tail first trails along the same path as the head, then swings up into line; the flukes come last.
        pitch(along) {
          const late = smoothstep(-along, 3.5, 6.5) * 0.9;
          const trailing = 1 - 0.95 * smoothstep(s, 1.1 + late, 3.6 + late);
          return pitchAt(t + (along / CRUISE) * (along < 0 ? trailing : 1));
        },
        roll: 0, sweep: 0.75, raise: -0.1,
      };
    },
  };
}

// The breach: straight up at full speed, a slow twist in the air, and down on its side.
const LAUNCH = 7.2, FALL = 6.2; // still half in the water, it falls slower than a stone
const START_DEPTH = -11, FREE_FROM = -0.8;
const LEAVES = (FREE_FROM - START_DEPTH) / LAUNCH;
const AIRBORNE = (2 * LAUNCH) / FALL;
export const BREACH_LANDS = LEAVES + AIRBORNE;
export function breach() {
  const twist = Math.random() < 0.5 ? 1 : -1;
  const height = (t) => {
    if (t < LEAVES) return START_DEPTH + LAUNCH * t;
    const s = t - LEAVES;
    if (s < AIRBORNE) return FREE_FROM + LAUNCH * s - (FALL / 2) * s * s;
    return FREE_FROM - LAUNCH * 0.6 * (1 - Math.exp(-(s - AIRBORNE) / 0.6)) - 0.7 * (s - AIRBORNE);
  };
  return {
    seconds: BREACH_LANDS + 6,
    at(t) {
      const s = (t - LEAVES) / AIRBORNE; // 0 leaving the water, 1 landing
      const lean = lerp(degToRad(74), degToRad(56), smoothstep(s, -0.3, 0.5));
      const body = lerp(lean, degToRad(-4), smoothstep(s, 0.38, 1.12));
      const arch = 0.035 * smoothstep(s, -0.4, 0.4) * (1 - smoothstep(s, 0.8, 1.3));
      return {
        y: height(t),
        speed: lerp(2.4, 1.2, smoothstep(s, 0.9, 1.4)),
        pitch: (along) => body + arch * along,
        roll: twist * degToRad(125) * smoothstep(s, -0.1, 1.1) * (1 - smoothstep(s, 1.6, 2.6)),
        sweep: lerp(0.8, 0.1, smoothstep(s, -0.2, 0.35)),
        raise: 0.45 * smoothstep(s, -0.1, 0.5),
      };
    },
  };
}
